// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
//! Fichiers image de la campagne, adressés par contenu (SHA-256).
//! Deux imports de la même image ne prennent qu'une place ; un fichier n'est jamais
//! réécrit une fois posé (écriture dans un fichier temporaire puis renommage).

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use crate::error::Result;

pub const IMAGES_DIR: &str = "images";

/// Type d'image reconnu à ses premiers octets : (mime, extension).
pub fn sniff(bytes: &[u8]) -> (&'static str, &'static str) {
    match bytes {
        [0x89, b'P', b'N', b'G', ..] => ("image/png", "png"),
        [0xFF, 0xD8, 0xFF, ..] => ("image/jpeg", "jpg"),
        [b'G', b'I', b'F', b'8', ..] => ("image/gif", "gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => ("image/webp", "webp"),
        [b'<', ..] => ("image/svg+xml", "svg"),
        _ => ("application/octet-stream", "bin"),
    }
}

pub fn hash_hex(bytes: &[u8]) -> String {
    let d = Sha256::digest(bytes);
    let mut s = String::with_capacity(64);
    for b in d.iter() {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

/// Largeur/hauteur lues dans l'en-tête IHDR d'un PNG, sans le décoder.
pub fn png_size(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() < 24 || &bytes[0..8] != b"\x89PNG\r\n\x1a\n" || &bytes[12..16] != b"IHDR" {
        return None;
    }
    let w = u32::from_be_bytes(bytes[16..20].try_into().ok()?);
    let h = u32::from_be_bytes(bytes[20..24].try_into().ok()?);
    Some((w, h))
}

pub fn rel_path(hash: &str, ext: &str) -> PathBuf {
    Path::new(IMAGES_DIR).join(&hash[0..2]).join(format!("{hash}.{ext}"))
}

/// Écrit `bytes` sous `root/rel` s'il n'y est pas déjà (écriture atomique).
pub fn write_if_absent(root: &Path, rel: &Path, bytes: &[u8]) -> Result<()> {
    let dest = root.join(rel);
    if dest.exists() {
        return Ok(());
    }
    let dir = dest.parent().expect("chemin d'image sans dossier");
    fs::create_dir_all(dir)?;
    let tmp = dir.join(format!(
        ".{}.tmp",
        dest.file_name().unwrap().to_string_lossy()
    ));
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(bytes)?;
        f.sync_all()?;
    }
    fs::rename(&tmp, &dest)?;
    Ok(())
}
