//! macOS: Orbit owns the view video is drawn in, and mpv only renders into it, through its
//! render API (`vo=libmpv`), as on Linux (surface/linux.rs).
//!
//! The view is a plain `NSView` hosting a Core Animation OpenGL layer (a subclass of
//! `CAOpenGLLayer` made at run time, below). It's put beneath the WebView once, at setup, and
//! never moved again; the WebView, transparent while the player is open, composites over it.
//!
//! Before, mpv drew in a view of its own (`wid`): its `MpvVideoView`, an `NSOpenGLView` of mpv's
//! old, deprecated OpenGL backend for macOS. That view drew into a missing graphics context on
//! every play ("invalid context 0x0", from `-[MpvVideoView drawRect:]`), and roughly one play in
//! twenty the app died a few milliseconds later (a double free or a bad access on another
//! thread), as the player opened or closed. With the render API that view never exists.
//!
//! Threads: the layer draws on the main thread (it isn't asynchronous), where mpv's render
//! context is created, used and kept; mpv's update callback only flips an atomic and, once per
//! burst, asks the main queue to mark the layer for display. AppKit and Core Animation are only
//! touched on the main thread, through the Objective-C runtime itself: libobjc is part of every
//! Mac, and Tauri already links AppKit and QuartzCore.

use std::cell::RefCell;
use std::ffi::{CStr, c_char, c_int, c_void};
use std::ptr::NonNull;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use tauri::WebviewWindow;

use crate::player::mpv::{Handle, Mpv};

type Id = *mut c_void;
type Sel = *mut c_void;
type Class = *mut c_void;
type Imp = *const c_void;

#[link(name = "objc", kind = "dylib")]
unsafe extern "C" {
    fn sel_registerName(name: *const c_char) -> Sel;
    fn objc_getClass(name: *const c_char) -> Id;
    fn objc_allocateClassPair(superclass: Class, name: *const c_char, extra: usize) -> Class;
    fn objc_registerClassPair(class: Class);
    fn class_addMethod(class: Class, name: Sel, imp: Imp, types: *const c_char) -> i8;
    fn objc_msgSend();
}

#[link(name = "OpenGL", kind = "framework")]
unsafe extern "C" {
    fn CGLChoosePixelFormat(attributes: *const c_int, pixel_format: *mut *mut c_void, count: *mut c_int) -> c_int;
    fn CGLCreateContext(pixel_format: *mut c_void, share: *mut c_void, context: *mut *mut c_void) -> c_int;
    fn CGLRetainContext(context: *mut c_void) -> *mut c_void;
    fn glGetIntegerv(name: u32, value: *mut c_int);
    fn glFlush();
}

#[link(name = "QuartzCore", kind = "framework")]
unsafe extern "C" {}

unsafe extern "C" {
    // libdispatch: the main queue (`dispatch_get_main_queue()` is this symbol's address).
    static _dispatch_main_q: u8;
    fn dispatch_async_f(queue: *const c_void, context: *mut c_void, work: unsafe extern "C" fn(*mut c_void));
}

macro_rules! msg {
    ($ty:ty) => {
        std::mem::transmute::<unsafe extern "C" fn(), $ty>(objc_msgSend)
    };
}

fn sel(name: &CStr) -> Sel {
    // SAFETY: a NUL-terminated selector name; registering one is thread-safe.
    unsafe { sel_registerName(name.as_ptr()) }
}

/// `[receiver name]` for a getter returning an object. Main thread only for AppKit receivers.
unsafe fn object(receiver: Id, name: &CStr) -> Id {
    // SAFETY: forwarded to the caller: a live receiver and a getter returning an object.
    unsafe { msg!(unsafe extern "C" fn(Id, Sel) -> Id)(receiver, sel(name)) }
}

/// `NSRect`, as AppKit passes it (four `CGFloat`s, which are `double` on 64-bit).
#[repr(C)]
#[derive(Clone, Copy)]
struct Rect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

/// `[view bounds]`. A struct this size comes back through `objc_msgSend_stret` on Intel.
unsafe fn bounds(view: Id) -> Rect {
    #[cfg(target_arch = "x86_64")]
    {
        unsafe extern "C" {
            fn objc_msgSend_stret();
        }
        let mut rect = Rect { x: 0.0, y: 0.0, width: 0.0, height: 0.0 };
        // SAFETY: `bounds` returns an NSRect; on x86_64 the result is written through the first argument.
        unsafe { std::mem::transmute::<unsafe extern "C" fn(), unsafe extern "C" fn(*mut Rect, Id, Sel)>(objc_msgSend_stret)(&mut rect, view, sel(c"bounds")) };
        rect
    }
    #[cfg(not(target_arch = "x86_64"))]
    // SAFETY: `bounds` returns an NSRect, in registers on arm64.
    unsafe {
        msg!(unsafe extern "C" fn(Id, Sel) -> Rect)(view, sel(c"bounds"))
    }
}

// `NSWindowBelow`, `NSViewWidthSizable | NSViewHeightSizable`.
const BELOW: isize = -1;
const FILL: usize = 2 | 16;
// GL_FRAMEBUFFER_BINDING, GL_VIEWPORT.
const FRAMEBUFFER_BINDING: u32 = 0x8CA6;
const VIEWPORT: u32 = 0x0BA2;
// CGLPixelFormatAttribute values.
const PFA_DOUBLE_BUFFER: c_int = 5;
const PFA_ACCELERATED: c_int = 73;
const PFA_ALLOW_OFFLINE_RENDERERS: c_int = 96;
const PFA_OPENGL_PROFILE: c_int = 99;
const OPENGL_3_2_CORE: c_int = 0x3200;

/// The layer and its view (their addresses): mpv's update callback marks the layer for display.
static LAYER: AtomicUsize = AtomicUsize::new(0);
static VIEW: AtomicUsize = AtomicUsize::new(0);
/// The one GL context the layer ever draws with (see `gl_context`).
static GL: AtomicUsize = AtomicUsize::new(0);
/// A redraw is already on its way to the main queue.
static QUEUED: AtomicBool = AtomicBool::new(false);
/// mpv, once the player has started it (any thread sets it; the layer reads it on the main thread).
static MPV: Mutex<Option<Arc<Mpv>>> = Mutex::new(None);

thread_local! {
    // mpv's render context never leaves the main thread, nor the GL context it was made in.
    static RENDERER: RefCell<Option<Renderer>> = const { RefCell::new(None) };
}

/// Thread-safe: only the window (whose `ns_window` is read on the main thread).
pub struct Surface {
    _window: WebviewWindow,
}

impl Surface {
    /// Called during setup, on the main thread, after the WebView is in the window.
    pub fn new_macos(window: &WebviewWindow) -> Result<Self, String> {
        let ns_window = window.ns_window().map_err(|_| "err.player.output")? as Id;
        // SAFETY: on the main thread, with the live NSWindow; every message is AppKit's or Core
        // Animation's own, with the argument types it takes.
        unsafe {
            let content = object(ns_window, c"contentView");
            if content.is_null() {
                return Err("err.player.output".into());
            }
            // The window is transparent so the video beneath the page can show (tauri.conf.json),
            // but on a Mac that let the desktop show through while a video was still loading.
            // Black behind everything instead; the video draws above this, beneath the page.
            let black = object(objc_getClass(c"NSColor".as_ptr()), c"blackColor");
            msg!(unsafe extern "C" fn(Id, Sel, Id))(ns_window, sel(c"setBackgroundColor:"), black);
            msg!(unsafe extern "C" fn(Id, Sel, i8))(ns_window, sel(c"setOpaque:"), 1);

            let layer_class = video_layer_class().ok_or("err.player.output")?;
            let layer = object(layer_class, c"layer");
            if layer.is_null() {
                return Err("err.player.output".into());
            }
            msg!(unsafe extern "C" fn(Id, Sel, i8))(layer, sel(c"setAsynchronous:"), 0);
            msg!(unsafe extern "C" fn(Id, Sel, i8))(layer, sel(c"setNeedsDisplayOnBoundsChange:"), 1);
            msg!(unsafe extern "C" fn(Id, Sel, i8))(layer, sel(c"setOpaque:"), 1);
            let scale = msg!(unsafe extern "C" fn(Id, Sel) -> f64)(ns_window, sel(c"backingScaleFactor"));
            msg!(unsafe extern "C" fn(Id, Sel, f64))(layer, sel(c"setContentsScale:"), scale);

            let view = object(objc_getClass(c"NSView".as_ptr()), c"alloc");
            let view = msg!(unsafe extern "C" fn(Id, Sel, Rect) -> Id)(view, sel(c"initWithFrame:"), bounds(content));
            if view.is_null() {
                return Err("err.player.output".into());
            }
            msg!(unsafe extern "C" fn(Id, Sel, usize))(view, sel(c"setAutoresizingMask:"), FILL);
            // Layer-hosting: the layer is set before the view wants one.
            msg!(unsafe extern "C" fn(Id, Sel, Id))(view, sel(c"setLayer:"), layer);
            msg!(unsafe extern "C" fn(Id, Sel, i8))(view, sel(c"setWantsLayer:"), 1);
            // Beneath every other view of the window's (the WebView among them), for good.
            msg!(unsafe extern "C" fn(Id, Sel, Id, isize, Id))(content, sel(c"addSubview:positioned:relativeTo:"), view, BELOW, std::ptr::null_mut());
            // The content view holds the view now.
            msg!(unsafe extern "C" fn(Id, Sel))(view, sel(c"release"));
            VIEW.store(view as usize, Ordering::Release);
            LAYER.store(layer as usize, Ordering::Release);
        }
        Ok(Self { _window: window.clone() })
    }

    /// mpv renders through this view from now on (`vo=libmpv`). Any thread.
    pub fn attach(&self, mpv: Arc<Mpv>) -> Result<(), String> {
        *MPV.lock().unwrap_or_else(PoisonError::into_inner) = Some(mpv);
        redraw_soon();
        Ok(())
    }

    /// Nothing to move: the view was put beneath the page once, at setup. But the video just started or
    /// stopped (mpv's video output was set up again): drawn again now, so the last frame of the video
    /// before never shows under the next one's first.
    pub fn push_video_behind(&self) -> bool {
        redraw_soon();
        true
    }
}

/// The run-time subclass of `CAOpenGLLayer` that draws mpv's frames. Main thread only.
unsafe fn video_layer_class() -> Option<Id> {
    const NAME: &CStr = c"OrbitVideoLayer";
    // SAFETY: on the main thread; the class is made and registered once, with methods whose
    // C signatures match the selectors' (BOOL is one byte; `CVTimeStamp*` and CGL objects are pointers).
    unsafe {
        let existing = objc_getClass(NAME.as_ptr());
        if !existing.is_null() {
            return Some(existing);
        }
        let superclass = objc_getClass(c"CAOpenGLLayer".as_ptr());
        if superclass.is_null() {
            return None;
        }
        let class = objc_allocateClassPair(superclass, NAME.as_ptr(), 0);
        if class.is_null() {
            return None;
        }
        let can_draw: unsafe extern "C" fn(Id, Sel, *mut c_void, *mut c_void, f64, *const c_void) -> i8 = can_draw;
        let draw: unsafe extern "C" fn(Id, Sel, *mut c_void, *mut c_void, f64, *const c_void) = draw;
        let pixel_format: unsafe extern "C" fn(Id, Sel, u32) -> *mut c_void = pixel_format;
        let gl_context: unsafe extern "C" fn(Id, Sel, *mut c_void) -> *mut c_void = gl_context;
        class_addMethod(class, sel(c"canDrawInCGLContext:pixelFormat:forLayerTime:displayTime:"), can_draw as Imp, c"c@:^v^vd^v".as_ptr());
        class_addMethod(class, sel(c"drawInCGLContext:pixelFormat:forLayerTime:displayTime:"), draw as Imp, c"v@:^v^vd^v".as_ptr());
        class_addMethod(class, sel(c"copyCGLPixelFormatForDisplayMask:"), pixel_format as Imp, c"^v@:I".as_ptr());
        class_addMethod(class, sel(c"copyCGLContextForPixelFormat:"), gl_context as Imp, c"^v@:^v".as_ptr());
        objc_registerClassPair(class);
        Some(class)
    }
}

/// OpenGL 3.2 core, as mpv prefers, else any double-buffered format (software in a virtual Mac).
unsafe extern "C" fn pixel_format(_layer: Id, _cmd: Sel, _mask: u32) -> *mut c_void {
    let choices: [&[c_int]; 3] = [
        &[PFA_OPENGL_PROFILE, OPENGL_3_2_CORE, PFA_ACCELERATED, PFA_DOUBLE_BUFFER, PFA_ALLOW_OFFLINE_RENDERERS, 0],
        &[PFA_OPENGL_PROFILE, OPENGL_3_2_CORE, PFA_DOUBLE_BUFFER, PFA_ALLOW_OFFLINE_RENDERERS, 0],
        &[PFA_DOUBLE_BUFFER, 0],
    ];
    for attributes in choices {
        let (mut format, mut count) = (std::ptr::null_mut(), 0);
        // SAFETY: a zero-terminated attribute list and two writable out-parameters; the caller
        // (Core Animation) releases the format, as the method's "copy" says.
        if unsafe { CGLChoosePixelFormat(attributes.as_ptr(), &mut format, &mut count) } == 0 && !format.is_null() {
            return format;
        }
    }
    std::ptr::null_mut()
}

/// mpv allows one render context per player, made in one GL context: so the layer always gets
/// the same GL context, made the first time it's asked for. Main thread.
unsafe extern "C" fn gl_context(_layer: Id, _cmd: Sel, format: *mut c_void) -> *mut c_void {
    let mut context = GL.load(Ordering::Acquire) as *mut c_void;
    if context.is_null() {
        // SAFETY: a pixel format Core Animation got from `pixel_format`; a writable out-parameter.
        if unsafe { CGLCreateContext(format, std::ptr::null_mut(), &mut context) } != 0 || context.is_null() {
            return std::ptr::null_mut();
        }
        // Kept for good: this reference is Orbit's.
        GL.store(context as usize, Ordering::Release);
    }
    // SAFETY: a live context; the caller releases this reference, as the method's "copy" says.
    unsafe { CGLRetainContext(context) }
}

/// Core Animation asks before each display: only once mpv is there to draw.
unsafe extern "C" fn can_draw(_layer: Id, _cmd: Sel, _context: *mut c_void, _format: *mut c_void, _time: f64, _stamp: *const c_void) -> i8 {
    i8::from(MPV.lock().unwrap_or_else(PoisonError::into_inner).is_some())
}

/// Draws mpv's current frame into the layer's framebuffer, with the layer's GL context current.
unsafe extern "C" fn draw(_layer: Id, _cmd: Sel, _context: *mut c_void, _format: *mut c_void, _time: f64, _stamp: *const c_void) {
    let mpv = MPV.lock().unwrap_or_else(PoisonError::into_inner).clone();
    if let Some(mpv) = mpv {
        RENDERER.with(|slot| {
            let mut slot = slot.borrow_mut();
            // Made once, in the layer's one GL context (current now: Core Animation made it so).
            if slot.is_none() {
                match Renderer::new(&mpv) {
                    Ok(renderer) => *slot = Some(renderer),
                    Err(error) => crate::diagnostics::warn(&format!("Mac video surface: {error}")),
                }
            }
            if let Some(renderer) = slot.as_ref() {
                // SAFETY: the context is current; the render context was made in it.
                unsafe { renderer.render() };
            }
        });
    }
    // What `-[CAOpenGLLayer drawInCGLContext:…]` itself does.
    // SAFETY: a GL context is current.
    unsafe { glFlush() };
}

/// Marks the layer for display on the main thread, once per burst of mpv updates. Any thread.
fn redraw_soon() {
    if QUEUED.swap(true, Ordering::AcqRel) {
        return;
    }
    // SAFETY: the main queue lives as long as the process; `redraw` takes no context.
    unsafe { dispatch_async_f((&raw const _dispatch_main_q).cast(), std::ptr::null_mut(), redraw) };
}

unsafe extern "C" fn redraw(_context: *mut c_void) {
    QUEUED.store(false, Ordering::Release);
    let layer = LAYER.load(Ordering::Acquire) as Id;
    if layer.is_null() {
        return;
    }
    // SAFETY: on the main thread (the main queue); the layer lives as long as the window's view.
    unsafe {
        // A window moved to a screen of another scale: sharp again at once.
        let view = VIEW.load(Ordering::Acquire) as Id;
        let window = if view.is_null() { std::ptr::null_mut() } else { object(view, c"window") };
        if !window.is_null() {
            let scale = msg!(unsafe extern "C" fn(Id, Sel) -> f64)(window, sel(c"backingScaleFactor"));
            if scale > 0.0 && scale != msg!(unsafe extern "C" fn(Id, Sel) -> f64)(layer, sel(c"contentsScale")) {
                msg!(unsafe extern "C" fn(Id, Sel, f64))(layer, sel(c"setContentsScale:"), scale);
            }
        }
        msg!(unsafe extern "C" fn(Id, Sel))(layer, sel(c"setNeedsDisplay"));
    }
}

unsafe extern "C" fn update(_data: *mut c_void) {
    redraw_soon();
}

unsafe extern "C" fn get_proc_address(_: *mut c_void, name: *const c_char) -> *mut c_void {
    // OpenGL's functions are the OpenGL framework's own exports (linked above).
    // SAFETY: mpv supplies a NUL-terminated GL function name.
    unsafe { libc::dlsym(libc::RTLD_DEFAULT, name) }
}

#[repr(C)]
struct RenderContext {
    _private: [u8; 0],
}
#[repr(C)]
struct RenderParam {
    kind: c_int,
    data: *mut c_void,
}
const PARAM_END: RenderParam = RenderParam { kind: 0, data: std::ptr::null_mut() };
#[repr(C)]
struct OpenGlInit {
    get_proc_address: unsafe extern "C" fn(*mut c_void, *const c_char) -> *mut c_void,
    context: *mut c_void,
}
#[repr(C)]
struct OpenGlFbo {
    fbo: c_int,
    width: c_int,
    height: c_int,
    internal_format: c_int,
}

/// libmpv's render API (render.h, render_gl.h), from the same library the client API came from.
struct RenderApi {
    create: unsafe extern "C" fn(*mut *mut RenderContext, *mut Handle, *mut RenderParam) -> c_int,
    set_update_callback: unsafe extern "C" fn(*mut RenderContext, Option<unsafe extern "C" fn(*mut c_void)>, *mut c_void),
    update: unsafe extern "C" fn(*mut RenderContext) -> u64,
    render: unsafe extern "C" fn(*mut RenderContext, *mut RenderParam) -> c_int,
}

/// mpv's render context, made in (and only used with) the layer's one GL context.
struct Renderer {
    api: RenderApi,
    context: NonNull<RenderContext>,
    // Keeps the library's render functions mapped: mpv is never unloaded while Orbit runs.
    _mpv: Arc<Mpv>,
}

impl Renderer {
    fn new(mpv: &Arc<Mpv>) -> Result<Self, String> {
        // SAFETY: the types match render.h for client API 2.x.
        let api = unsafe {
            RenderApi {
                create: mpv.symbol(b"mpv_render_context_create\0")?,
                set_update_callback: mpv.symbol(b"mpv_render_context_set_update_callback\0")?,
                update: mpv.symbol(b"mpv_render_context_update\0")?,
                render: mpv.symbol(b"mpv_render_context_render\0")?,
            }
        };
        let mut init = OpenGlInit { get_proc_address, context: std::ptr::null_mut() };
        let mut params = [
            RenderParam { kind: 1, data: c"opengl".as_ptr().cast_mut().cast() },
            RenderParam { kind: 2, data: (&mut init as *mut OpenGlInit).cast() },
            PARAM_END,
        ];
        let mut context = std::ptr::null_mut();
        // SAFETY: an initialized client, the layer's GL context current, terminated params.
        let result = unsafe { (api.create)(&mut context, mpv.handle(), params.as_mut_ptr()) };
        if result < 0 {
            return Err(format!("couldn't initialize mpv OpenGL rendering: {}", mpv.error_text(result)));
        }
        let context = NonNull::new(context).ok_or("mpv returned no render context")?;
        // SAFETY: the callback takes no data and only queues a redraw.
        unsafe { (api.set_update_callback)(context.as_ptr(), Some(update), std::ptr::null_mut()) };
        Ok(Self { api, context, _mpv: mpv.clone() })
    }

    /// Main thread, with the layer's GL context current (inside its draw).
    unsafe fn render(&self) {
        let (mut framebuffer, mut viewport) = (0, [0; 4]);
        // SAFETY: a current GL context; writable ints. Core Animation binds the layer's framebuffer
        // and sets the viewport to the layer's size in pixels.
        unsafe {
            glGetIntegerv(FRAMEBUFFER_BINDING, &mut framebuffer);
            glGetIntegerv(VIEWPORT, viewport.as_mut_ptr());
        }
        let (width, height) = (viewport[2], viewport[3]);
        if width <= 0 || height <= 0 {
            return;
        }
        let mut fbo = OpenGlFbo { fbo: framebuffer, width, height, internal_format: 0 };
        let mut flip_y: c_int = 1;
        let mut params = [
            RenderParam { kind: 3, data: (&mut fbo as *mut OpenGlFbo).cast() },
            RenderParam { kind: 4, data: (&mut flip_y as *mut c_int).cast() },
            PARAM_END,
        ];
        // SAFETY: a live render context, its GL context current, params alive through this synchronous call.
        unsafe {
            (self.api.update)(self.context.as_ptr());
            (self.api.render)(self.context.as_ptr(), params.as_mut_ptr());
        }
    }
}

// Never freed: there's one, for good. At quit mpv simply ends with Orbit (player/mod.rs `shutdown`).
