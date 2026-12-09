//! More checks of the sealed-value format and its failure modes (see the parent module).

use super::*;
use aes_gcm::aead::{AeadInOut, Tag};

fn cipher_of(byte: u8) -> Aes256Gcm {
    Aes256Gcm::new_from_slice(&[byte; KEY_LEN]).unwrap()
}

fn hex(text: &str) -> Vec<u8> {
    (0..text.len()).step_by(2).map(|i| u8::from_str_radix(&text[i..i + 2], 16).unwrap()).collect()
}

/// A small deterministic generator, so the "never panics" loops are the same every run.
struct Lcg(u64);
impl Lcg {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        self.0 >> 33
    }
    fn bytes(&mut self, len: usize) -> Vec<u8> {
        (0..len).map(|_| (self.next() & 0xff) as u8).collect()
    }
}

#[test]
fn only_a_32_byte_key_makes_a_cipher() {
    // `cipher()` builds from the keychain's bytes; a truncated or padded entry must not quietly make a weaker key.
    for len in [0, 16, 24, 31, 33, 64] {
        assert!(Aes256Gcm::new_from_slice(&vec![1u8; len]).is_err(), "{len}-byte key");
    }
    assert!(Aes256Gcm::new_from_slice(&[1u8; KEY_LEN]).is_ok());
}

#[test]
fn opens_the_published_aes_256_gcm_test_vectors() {
    // McGrew & Viega's GCM test cases 13 and 14 (all-zero 256-bit key and 96-bit IV): a value sealed
    // as `nonce || ciphertext || tag` by any standard AES-256-GCM opens here, so stored values outlive
    // a change of crate or version.
    let cipher = cipher_of(0);
    let nonce = [0u8; NONCE_LEN];

    let empty = [&nonce[..], &hex("530f8afbc74536b9a963b4f1c4cb738b")].concat();
    assert_eq!(open(&cipher, b"", &empty).unwrap(), b"");

    let block = [&nonce[..], &hex("cea7403d4d606b6e074ec5d3baf39d18"), &hex("d0d1c8a799996bf0265b98b5d48ab919")].concat();
    assert_eq!(open(&cipher, b"", &block).unwrap(), [0u8; 16]);
    // The same bytes under any associated data, or with the tag cut short, don't open.
    assert_eq!(open(&cipher, b"row", &block), Err(VaultError::Undecryptable));
    assert_eq!(open(&cipher, b"", &block[..block.len() - 1]), Err(VaultError::Undecryptable));
}

#[test]
fn seal_writes_what_a_standard_decrypt_reads() {
    // Taken apart by hand (nonce first, tag last) and opened with the crate's detached API.
    let cipher = cipher_of(9);
    let secret = b"xtream login: user / pass";
    let sealed = seal(&cipher, b"iptv-source:v2:ab:main", secret).unwrap();
    let (nonce, rest) = sealed.split_at(NONCE_LEN);
    let (body, tag) = rest.split_at(rest.len() - 16);
    let mut buffer = body.to_vec();
    let nonce = Nonce::<Aes256Gcm>::try_from(nonce).unwrap();
    let tag = Tag::<Aes256Gcm>::try_from(tag).unwrap();
    cipher.decrypt_inout_detached(&nonce, b"iptv-source:v2:ab:main", buffer.as_mut_slice().into(), &tag).unwrap();
    assert_eq!(buffer, secret);
}

#[test]
fn every_length_short_of_the_whole_value_is_refused() {
    let cipher = cipher_of(4);
    let sealed = seal(&cipher, b"row", b"https://debrid.example/key/manifest.json").unwrap();
    for len in 0..sealed.len() {
        assert_eq!(open(&cipher, b"row", &sealed[..len]), Err(VaultError::Undecryptable), "cut to {len} bytes");
    }
    // Extra bytes after the tag are tampering too, not padding to ignore.
    let mut longer = sealed.clone();
    longer.push(0);
    assert_eq!(open(&cipher, b"row", &longer), Err(VaultError::Undecryptable));
    assert!(open(&cipher, b"row", &sealed).is_ok());
}

#[test]
fn every_single_bit_flip_is_caught() {
    let cipher = cipher_of(5);
    let sealed = seal(&cipher, b"row", b"token=abcdef").unwrap();
    for byte in 0..sealed.len() {
        for bit in 0..8 {
            let mut tampered = sealed.clone();
            tampered[byte] ^= 1 << bit;
            assert_eq!(open(&cipher, b"row", &tampered), Err(VaultError::Undecryptable), "byte {byte} bit {bit}");
        }
    }
}

#[test]
fn associated_data_is_compared_byte_for_byte() {
    let cipher = cipher_of(6);
    let aad = b"addon-url:v2:0a1b:main";
    let sealed = seal(&cipher, aad, b"https://a.example/manifest.json").unwrap();
    for other in [&b"addon-url:v2:0a1b:Main"[..], b"addon-url:v2:0a1b:main ", b"addon-url:v2:0a1b:mai", b"Addon-url:v2:0a1b:main", b"addon-url:v2:0a1b:main\0"] {
        assert_eq!(open(&cipher, other, &sealed), Err(VaultError::Undecryptable), "{}", String::from_utf8_lossy(other));
    }
}

#[test]
fn large_and_binary_values_round_trip() {
    let cipher = cipher_of(7);
    let mut rng = Lcg(1);
    for len in [1, 15, 16, 17, 4096, 1 << 20] {
        let value = rng.bytes(len);
        let sealed = seal(&cipher, b"row", &value).unwrap();
        assert_eq!(sealed.len(), NONCE_LEN + len + 16);
        assert_eq!(open(&cipher, b"row", &sealed).unwrap(), value, "{len} bytes");
    }
}

#[test]
fn the_same_value_never_seals_to_the_same_bytes() {
    // Duplicate detection (see `addons::store`) has to decrypt, because equal values never look equal sealed.
    let cipher = cipher_of(8);
    let a = seal(&cipher, b"row", b"same").unwrap();
    let b = seal(&cipher, b"row", b"same").unwrap();
    assert_ne!(a, b);
    assert_ne!(a[NONCE_LEN..], b[NONCE_LEN..], "a fresh nonce changes the ciphertext and tag too");
}

#[test]
fn opening_random_bytes_never_panics_or_succeeds() {
    let cipher = cipher_of(2);
    let mut rng = Lcg(42);
    for _ in 0..2000 {
        let len = (rng.next() % 96) as usize;
        let junk = rng.bytes(len);
        assert_eq!(open(&cipher, b"row", &junk), Err(VaultError::Undecryptable));
    }
}

#[test]
fn a_value_moved_between_keys_needs_the_old_key() {
    // A lost or replaced data key: everything sealed under the old one reports Undecryptable
    // (which the addon list turns into "reinstall"), never garbage.
    let old = cipher_of(10);
    let new = cipher_of(11);
    let sealed = seal(&old, b"row", b"secret").unwrap();
    assert_eq!(open(&new, b"row", &sealed), Err(VaultError::Undecryptable));
    let resealed = seal(&new, b"row", &open(&old, b"row", &sealed).unwrap()).unwrap();
    assert_eq!(open(&new, b"row", &resealed).unwrap(), b"secret");
    assert_eq!(open(&old, b"row", &resealed), Err(VaultError::Undecryptable));
}
