//! The player's way out to an addon's stream: from the same address as Orbit's
//! request for it.
//!
//! Some stream links only play on the connection that asked for them
//! (ElfHosted's "Opened on a different connection"). On a home network with
//! both IPv4 and IPv6, the addon was asked over one and the player, racing
//! the two on its own, could fetch the stream over the other. mpv is pointed
//! at this relay as its HTTP proxy for such a stream; libavformat tunnels each
//! connection through it with CONNECT, so TLS stays between mpv and the
//! server and nothing here sees the stream. The relay only picks the address
//! the way Orbit's own requests do (`addons::net::one_family`) and passes the
//! bytes through. A plain `http://` address on the way (an https link that
//! redirects to one, or an https playlist with http segments) comes as a
//! proxy request instead (`GET http://host/path`): that one request is passed
//! on to its server the same way, without the relay's password.
//!
//! It listens on 127.0.0.1 only, and a connection must give the relay's
//! random password, so no other program can use it.

use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, LazyLock};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{OnceCell, Semaphore};

const USER: &str = "orbit";
const MAX_HEAD: usize = 8192;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

struct Relay {
    port: u16,
    token: String,
}

static RELAY: OnceCell<Option<Relay>> = OnceCell::const_new();
/// mpv opens a few connections per file (seeks, a playlist's segments); this
/// only stops a runaway.
static CONNECTIONS: LazyLock<Arc<Semaphore>> = LazyLock::new(|| Arc::new(Semaphore::new(32)));

/// The proxy address for mpv's `http-proxy`, or None when the relay can't run
/// (mpv then goes direct, as before).
pub async fn proxy() -> Option<String> {
    let relay = RELAY.get_or_init(|| async { start().await.ok() }).await.as_ref()?;
    Some(format!("http://{USER}:{}@127.0.0.1:{}", relay.token, relay.port))
}

/// Whether a stream at `url` goes through the relay: https only (an http one
/// gets no tunnel, and there's no TLS to keep from the relay), and never an
/// address on this machine or the LAN, which has just the one route anyway.
pub fn wanted(url: &str) -> bool {
    tauri::Url::parse(url).is_ok_and(|u| u.scheme() == "https" && !crate::addons::net::is_private_host(&u))
}

async fn start() -> std::io::Result<Relay> {
    let mut bytes = [0u8; 24];
    getrandom::fill(&mut bytes).map_err(|_| std::io::Error::other("no randomness"))?;
    let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    let port = listen(token.clone()).await?;
    Ok(Relay { port, token })
}

async fn listen(token: String) -> std::io::Result<u16> {
    let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).await?;
    let port = listener.local_addr()?.port();
    let expected = STANDARD.encode(format!("{USER}:{token}"));
    tauri::async_runtime::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            let Ok(permit) = CONNECTIONS.clone().try_acquire_owned() else { continue };
            let expected = expected.clone();
            tauri::async_runtime::spawn(async move {
                let _permit = permit;
                let _ = serve(socket, &expected).await;
            });
        }
    });
    Ok(port)
}

/// Reads one request head (up to the blank line), byte by byte so nothing
/// after it is taken from the tunnel.
async fn read_head(socket: &mut TcpStream) -> Option<String> {
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        let mut b = [0u8; 1];
        if socket.read(&mut b).await.ok()? == 0 || head.len() >= MAX_HEAD {
            return None;
        }
        head.push(b[0]);
    }
    String::from_utf8(head).ok()
}

/// `host:port` or `[v6]:port` from a CONNECT line.
fn target(authority: &str) -> Option<(String, u16)> {
    let (host, port) = match authority.strip_prefix('[') {
        Some(rest) => {
            let (host, port) = rest.split_once("]:")?;
            host.parse::<std::net::Ipv6Addr>().ok()?;
            (host, port)
        }
        None => authority.rsplit_once(':')?,
    };
    let port = port.parse::<u16>().ok().filter(|p| *p != 0)?;
    let fine = !host.is_empty() && host.len() <= 253 && host.bytes().all(|b| b.is_ascii_alphanumeric() || b"-._:".contains(&b));
    fine.then(|| (host.to_string(), port))
}

/// (host, port, path) from a plain proxy request's `http://host[:port]/path?query`,
/// the path as sent (a signed link's query is passed on byte for byte).
fn plain_target(uri: &str) -> Option<(String, u16, String)> {
    let rest = uri.get(..7).filter(|s| s.eq_ignore_ascii_case("http://")).map(|_| &uri[7..])?;
    let (authority, path) = rest.split_at(rest.find(['/', '?']).unwrap_or(rest.len()));
    let has_port = if authority.starts_with('[') { authority.contains("]:") } else { authority.contains(':') };
    let (host, port) = if has_port { target(authority)? } else { target(&format!("{authority}:80"))? };
    if path.bytes().any(|b| b.is_ascii_control()) {
        return None;
    }
    let path = if path.starts_with('/') { path.to_string() } else { format!("/{path}") };
    Some((host, port, path))
}

/// Headers only for the relay, or for one hop: not passed on.
fn hop_only(name: &str) -> bool {
    ["proxy-authorization", "proxy-connection", "connection", "keep-alive"].iter().any(|h| name.trim().eq_ignore_ascii_case(h))
}

fn authorized(lines: &[&str], expected: &str) -> bool {
    lines.iter().filter_map(|l| l.split_once(':')).any(|(name, value)| {
        let value = value.trim();
        name.eq_ignore_ascii_case("proxy-authorization")
            && value.get(..6).is_some_and(|s| s.eq_ignore_ascii_case("basic "))
            && crate::remote::guard::same(value[6..].trim(), expected)
    })
}

async fn connect(host: &str, port: u16) -> Option<TcpStream> {
    let addrs = match host.parse::<IpAddr>() {
        Ok(ip) => vec![SocketAddr::new(ip, port)],
        Err(_) => crate::addons::net::lookup_one_family(host, port).await.ok()?,
    };
    for addr in addrs {
        if let Ok(Ok(stream)) = tokio::time::timeout(CONNECT_TIMEOUT, TcpStream::connect(addr)).await {
            return Some(stream);
        }
    }
    None
}

async fn serve(mut socket: TcpStream, expected: &str) -> Result<(), ()> {
    let head = tokio::time::timeout(Duration::from_secs(10), read_head(&mut socket)).await.ok().flatten().ok_or(())?;
    let mut lines = head.split("\r\n");
    let mut first = lines.next().ok_or(())?.split(' ');
    let (method, authority, version) = (first.next().ok_or(())?, first.next().ok_or(())?, first.next().unwrap_or_default());
    let lines: Vec<&str> = lines.collect();
    let reply = |status: &str| format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    if !["CONNECT", "GET", "HEAD"].contains(&method) {
        let _ = socket.write_all(reply("405 Method Not Allowed").as_bytes()).await;
        return Err(());
    }
    if !authorized(&lines, expected) {
        // libavformat sends its password once it's asked for one.
        let ask = "HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm=\"Orbit\"\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        let _ = socket.write_all(ask.as_bytes()).await;
        return Err(());
    }
    if method != "CONNECT" {
        return pass_on(socket, method, authority, version, &lines).await;
    }
    let Some((host, port)) = target(authority) else {
        let _ = socket.write_all(reply("400 Bad Request").as_bytes()).await;
        return Err(());
    };
    let Some(mut upstream) = connect(&host, port).await else {
        let _ = socket.write_all(reply("502 Bad Gateway").as_bytes()).await;
        return Err(());
    };
    socket.write_all(b"HTTP/1.1 200 Connection established\r\n\r\n").await.map_err(|_| ())?;
    let _ = tokio::io::copy_bidirectional(&mut socket, &mut upstream).await;
    Ok(())
}

/// A plain proxy request (GET or HEAD of an `http://` address): sent on to its server as an
/// ordinary request, and its answer passed back. One request per connection: anything more the
/// player sends ends it (the next request may be for another server), and libavformat then opens
/// a new one. The player's own headers go along, the relay's password and hop headers don't.
async fn pass_on(mut socket: TcpStream, method: &str, uri: &str, version: &str, lines: &[&str]) -> Result<(), ()> {
    let reply = |status: &str| format!("HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
    // GET and HEAD carry no body; one that says it has one isn't a request from the player.
    let body = lines.iter().filter_map(|l| l.split_once(':')).any(|(name, value)| {
        name.trim().eq_ignore_ascii_case("transfer-encoding") || (name.trim().eq_ignore_ascii_case("content-length") && value.trim() != "0")
    });
    let request = plain_target(uri).filter(|_| !body && ["HTTP/1.0", "HTTP/1.1"].contains(&version));
    let Some((host, port, path)) = request else {
        let _ = socket.write_all(reply("400 Bad Request").as_bytes()).await;
        return Err(());
    };
    let Some(mut upstream) = connect(&host, port).await else {
        let _ = socket.write_all(reply("502 Bad Gateway").as_bytes()).await;
        return Err(());
    };
    let mut head = format!("{method} {path} {version}\r\n");
    for line in lines.iter().filter(|l| l.split_once(':').is_some_and(|(name, _)| !hop_only(name))) {
        head.push_str(line);
        head.push_str("\r\n");
    }
    head.push_str("Connection: close\r\n\r\n");
    upstream.write_all(head.as_bytes()).await.map_err(|_| ())?;
    let (mut from_player, mut to_player) = socket.split();
    let answer = tokio::io::copy(&mut upstream, &mut to_player);
    tokio::pin!(answer);
    let mut more = [0u8; 1];
    tokio::select! {
        _ = &mut answer => {}
        // The player closed only its sending side (it still reads the answer), or sent more: see above.
        read = from_player.read(&mut more) => {
            if read.is_ok_and(|n| n == 0) {
                let _ = answer.await;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn ask(port: u16, request: &str) -> (TcpStream, String) {
        let mut socket = TcpStream::connect((std::net::Ipv4Addr::LOCALHOST, port)).await.unwrap();
        socket.write_all(request.as_bytes()).await.unwrap();
        let head = read_head(&mut socket).await.unwrap_or_default();
        (socket, head)
    }

    fn auth(token: &str) -> String {
        format!("Proxy-Authorization: Basic {}\r\n", STANDARD.encode(format!("{USER}:{token}")))
    }

    #[test]
    fn reads_connect_targets() {
        assert_eq!(target("stream.example:443"), Some(("stream.example".into(), 443)));
        assert_eq!(target("[2600:8805::1]:8443"), Some(("2600:8805::1".into(), 8443)));
        for bad in ["stream.example", "stream.example:0", "stream.example:99999", ":443", "[nope]:443", "a b:443", "a/b:443", "a@b:443"] {
            assert_eq!(target(bad), None, "{bad}");
        }
    }

    #[test]
    fn https_streams_from_the_internet_go_through_it() {
        assert!(wanted("https://aiostreams.elfhosted.com/api/v1/debrid/playback/x"));
        for direct in ["http://stream.example/a.mkv", "https://192.168.1.5/a.mkv", "https://localhost/a.mkv", "https://[::1]/a.mkv", "not a url"] {
            assert!(!wanted(direct), "{direct}");
        }
    }

    #[test]
    fn other_programs_get_nothing_without_the_password() {
        tauri::async_runtime::block_on(async {
            let port = listen("secret".into()).await.unwrap();
            let (_, head) = ask(port, "CONNECT stream.example:443 HTTP/1.1\r\nHost: stream.example:443\r\n\r\n").await;
            assert!(head.starts_with("HTTP/1.1 407"), "{head}");
            assert!(head.contains("Proxy-Authenticate: Basic"), "{head}");
            let (_, head) = ask(port, &format!("CONNECT stream.example:443 HTTP/1.1\r\n{}\r\n", auth("wrong"))).await;
            assert!(head.starts_with("HTTP/1.1 407"), "{head}");
            // A plain proxy request needs it too.
            let (_, head) = ask(port, "GET http://stream.example/ HTTP/1.1\r\nHost: stream.example\r\n\r\n").await;
            assert!(head.starts_with("HTTP/1.1 407"), "{head}");
            // Only what a player asks for.
            let (_, head) = ask(port, &format!("POST http://stream.example/ HTTP/1.1\r\n{}\r\n", auth("secret"))).await;
            assert!(head.starts_with("HTTP/1.1 405"), "{head}");
        });
    }

    /// An https stream that redirects to plain http (or an https playlist with http segments): for an
    /// `http://` address libavformat sends the proxy a plain request, not CONNECT. It reaches the server
    /// as an ordinary request, without the relay's password.
    #[test]
    fn a_plain_http_request_is_passed_on_without_the_password() {
        tauri::async_runtime::block_on(async {
            let origin = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).await.unwrap();
            let upstream = origin.local_addr().unwrap().port();
            let received = tokio::spawn(async move {
                let (mut socket, _) = origin.accept().await.unwrap();
                let head = read_head(&mut socket).await.unwrap();
                socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok").await.unwrap();
                head
            });
            let port = listen("secret".into()).await.unwrap();
            let request = format!(
                "GET http://127.0.0.1:{upstream}/video.mkv?token=a'b HTTP/1.1\r\nHost: 127.0.0.1:{upstream}\r\nRange: bytes=0-\r\nConnection: keep-alive\r\n{}\r\n",
                auth("secret")
            );
            let (mut socket, head) = ask(port, &request).await;
            assert!(head.starts_with("HTTP/1.1 200 OK"), "{head}");
            let mut body = Vec::new();
            socket.read_to_end(&mut body).await.unwrap();
            assert_eq!(body, b"ok");
            let head = received.await.unwrap();
            let lines: Vec<&str> = head.split("\r\n").filter(|l| !l.is_empty()).collect();
            assert_eq!(lines[0], "GET /video.mkv?token=a'b HTTP/1.1");
            assert!(lines.contains(&format!("Host: 127.0.0.1:{upstream}").as_str()), "{head}");
            assert!(lines.contains(&"Range: bytes=0-"), "{head}");
            assert!(lines.contains(&"Connection: close"), "one request per connection: {head}");
            assert!(!head.to_ascii_lowercase().contains("proxy-authorization"), "{head}");
            assert!(!head.contains("keep-alive"), "{head}");
        });
    }

    #[test]
    fn reads_plain_request_targets() {
        assert_eq!(plain_target("http://stream.example/a.mkv?x=1"), Some(("stream.example".into(), 80, "/a.mkv?x=1".into())));
        assert_eq!(plain_target("HTTP://stream.example:8080"), Some(("stream.example".into(), 8080, "/".into())));
        assert_eq!(plain_target("http://[2600:8805::1]:81/a"), Some(("2600:8805::1".into(), 81, "/a".into())));
        assert_eq!(plain_target("http://[2600:8805::1]/a"), Some(("2600:8805::1".into(), 80, "/a".into())));
        assert_eq!(plain_target("http://stream.example?x=1"), Some(("stream.example".into(), 80, "/?x=1".into())));
        for bad in ["https://stream.example/", "/a.mkv", "stream.example:80", "http://user:pw@stream.example/", "http://:80/", "http://a b/", "http://stream.example:0/", "http://stream.example/a\tb"] {
            assert_eq!(plain_target(bad), None, "{bad}");
        }
    }

    /// The symptom: the stream was asked for over IPv6 and played over IPv4.
    /// Through the relay, the player reaches a name with both kinds of
    /// address over IPv4, as Orbit's addon requests do (see
    /// `addons::net::tests::addon_requests_to_a_dual_stack_name_arrive_over_ipv4`).
    #[test]
    fn the_player_reaches_a_dual_stack_name_over_ipv4_like_orbit_does() {
        tauri::async_runtime::block_on(async {
            let v4 = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).await.unwrap();
            let upstream = v4.local_addr().unwrap().port();
            let v6 = TcpListener::bind((std::net::Ipv6Addr::LOCALHOST, upstream)).await.ok();
            let answer = |listener: TcpListener, family: &'static [u8]| async move {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut hello = [0u8; 5];
                socket.read_exact(&mut hello).await.unwrap();
                socket.write_all(family).await.unwrap();
            };
            tokio::spawn(answer(v4, b"ipv4"));
            if let Some(v6) = v6 {
                tokio::spawn(answer(v6, b"ipv6"));
            }
            let port = listen("secret".into()).await.unwrap();
            let request = format!("CONNECT dual-stack.test:{upstream} HTTP/1.1\r\nHost: dual-stack.test:{upstream}\r\n{}\r\n", auth("secret"));
            let (mut socket, head) = ask(port, &request).await;
            assert!(head.starts_with("HTTP/1.1 200"), "{head}");
            socket.write_all(b"hello").await.unwrap();
            let mut family = [0u8; 4];
            socket.read_exact(&mut family).await.unwrap();
            assert_eq!(&family, b"ipv4");
        });
    }

    #[test]
    fn an_unreachable_stream_is_a_bad_gateway() {
        tauri::async_runtime::block_on(async {
            let closed = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).await.unwrap();
            let gone = closed.local_addr().unwrap().port();
            drop(closed);
            let port = listen("secret".into()).await.unwrap();
            let (_, head) = ask(port, &format!("CONNECT 127.0.0.1:{gone} HTTP/1.1\r\n{}\r\n", auth("secret"))).await;
            assert!(head.starts_with("HTTP/1.1 502"), "{head}");
        });
    }
}
