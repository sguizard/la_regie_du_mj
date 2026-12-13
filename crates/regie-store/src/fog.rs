// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
//! Brouillard de guerre stocké en tuiles.
//!
//! Le masque garde la convention de la v1.4 : alpha 255 = révélé, 0 = caché, taille
//! plafonnée à 2048 px de côté. Il est découpé en tuiles de `TILE`×`TILE` px. Un coup de
//! pinceau ne touche que quelques tuiles : seules celles-ci sont envoyées et réécrites,
//! sans réencoder le PNG du masque entier comme le faisait `fog.toBlob()` à chaque trait.
//! Une tuile uniforme (toute cachée / toute révélée) ne coûte qu'un octet, et
//! « tout révéler » / « tout cacher » ne fait que vider la table et changer `fog_base`.

use std::io::{Cursor, Read, Write};

use flate2::{read::ZlibDecoder, write::ZlibEncoder, Compression};

use crate::error::{Error, Result};

/// Côté d'une tuile en pixels de masque.
pub const TILE: u32 = 256;
/// Côté maximal du masque (identique à `MAX_SIDE` de js/fog.js).
pub const MAX_SIDE: u32 = 2048;

/// Taille du masque pour une carte de `img_w`×`img_h` (même calcul que js/fog.js).
pub fn mask_size(img_w: u32, img_h: u32) -> (u32, u32) {
    let scale = f64::min(1.0, MAX_SIDE as f64 / img_w.max(img_h).max(1) as f64);
    let w = ((img_w as f64 * scale).round() as u32).max(1);
    let h = ((img_h as f64 * scale).round() as u32).max(1);
    (w, h)
}

pub fn tiles_count(w: u32, h: u32) -> (u32, u32) {
    (w.div_ceil(TILE), h.div_ceil(TILE))
}

/// Rectangle (x, y, largeur, hauteur) de la tuile (tx, ty) dans un masque w×h.
pub fn tile_rect(w: u32, h: u32, tx: u32, ty: u32) -> (u32, u32, u32, u32) {
    let x = tx * TILE;
    let y = ty * TILE;
    (x, y, TILE.min(w - x), TILE.min(h - y))
}

/// Une tuile telle que l'échange l'interface : alpha brut, ligne par ligne,
/// de la taille exacte de `tile_rect` (les tuiles du bord droit / bas sont plus petites).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct FogTile {
    pub tx: u32,
    pub ty: u32,
    pub alpha: Vec<u8>,
}

/// Forme stockée d'une tuile.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Stored {
    Fill(u8),
    Data(Vec<u8>),
}

pub fn pack(alpha: &[u8]) -> Result<Stored> {
    if let Some(&first) = alpha.first() {
        if alpha.iter().all(|&a| a == first) {
            return Ok(Stored::Fill(first));
        }
    }
    let mut enc = ZlibEncoder::new(Vec::new(), Compression::fast());
    enc.write_all(alpha)?;
    Ok(Stored::Data(enc.finish()?))
}

pub fn unpack(stored: &Stored, len: usize) -> Result<Vec<u8>> {
    match stored {
        Stored::Fill(v) => Ok(vec![*v; len]),
        Stored::Data(z) => {
            let mut out = Vec::with_capacity(len);
            ZlibDecoder::new(&z[..]).read_to_end(&mut out)?;
            if out.len() != len {
                return Err(Error::Fog(format!("tuile de {} octets, {} attendus", out.len(), len)));
            }
            Ok(out)
        }
    }
}

/// Découpe un masque complet en tuiles.
pub fn split(w: u32, h: u32, alpha: &[u8]) -> Vec<FogTile> {
    let (nx, ny) = tiles_count(w, h);
    let mut out = Vec::with_capacity((nx * ny) as usize);
    for ty in 0..ny {
        for tx in 0..nx {
            let (x, y, tw, th) = tile_rect(w, h, tx, ty);
            let mut a = Vec::with_capacity((tw * th) as usize);
            for row in y..y + th {
                let start = (row * w + x) as usize;
                a.extend_from_slice(&alpha[start..start + tw as usize]);
            }
            out.push(FogTile { tx, ty, alpha: a });
        }
    }
    out
}

/// Recompose le masque complet à partir des tuiles présentes (les autres valent `base`).
pub fn assemble(w: u32, h: u32, base: u8, tiles: &[FogTile]) -> Result<Vec<u8>> {
    let mut alpha = vec![base; (w * h) as usize];
    for t in tiles {
        check_tile(w, h, t)?;
        let (x, y, tw, _th) = tile_rect(w, h, t.tx, t.ty);
        for (i, row) in t.alpha.chunks_exact(tw as usize).enumerate() {
            let start = ((y + i as u32) * w + x) as usize;
            alpha[start..start + tw as usize].copy_from_slice(row);
        }
    }
    Ok(alpha)
}

pub fn check_tile(w: u32, h: u32, t: &FogTile) -> Result<()> {
    let (nx, ny) = tiles_count(w, h);
    if t.tx >= nx || t.ty >= ny {
        return Err(Error::Fog(format!("tuile ({}, {}) hors du masque {w}×{h}", t.tx, t.ty)));
    }
    let (_, _, tw, th) = tile_rect(w, h, t.tx, t.ty);
    if t.alpha.len() != (tw * th) as usize {
        return Err(Error::Fog(format!(
            "tuile ({}, {}) : {} octets, {} attendus",
            t.tx, t.ty, t.alpha.len(), tw * th
        )));
    }
    Ok(())
}

/// Décode un PNG (celui de `fog.toBlob()` en v1.4) et en extrait le canal alpha.
pub fn decode_png_alpha(bytes: &[u8]) -> Result<(u32, u32, Vec<u8>)> {
    let mut dec = png::Decoder::new(Cursor::new(bytes));
    dec.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = dec.read_info().map_err(|e| Error::Fog(e.to_string()))?;
    let size = reader
        .output_buffer_size()
        .ok_or_else(|| Error::Fog("PNG trop grand".into()))?;
    let mut buf = vec![0; size];
    let info = reader.next_frame(&mut buf).map_err(|e| Error::Fog(e.to_string()))?;
    let (w, h) = (info.width, info.height);
    let channels = info.color_type.samples();
    let has_alpha = matches!(
        info.color_type,
        png::ColorType::Rgba | png::ColorType::GrayscaleAlpha
    );
    let mut alpha = Vec::with_capacity((w * h) as usize);
    for row in buf[..info.buffer_size()].chunks_exact(info.line_size) {
        for px in row[..w as usize * channels].chunks_exact(channels) {
            alpha.push(if has_alpha { px[channels - 1] } else { 255 });
        }
    }
    Ok((w, h, alpha))
}

/// Encode un masque en PNG RGBA blanc + alpha (format lu par js/fog.js `loadBlob`).
pub fn encode_png_alpha(w: u32, h: u32, alpha: &[u8]) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        let mut wr = enc.write_header().map_err(|e| Error::Fog(e.to_string()))?;
        let mut rgba = Vec::with_capacity(alpha.len() * 4);
        for &a in alpha {
            rgba.extend_from_slice(&[255, 255, 255, a]);
        }
        wr.write_image_data(&rgba).map_err(|e| Error::Fog(e.to_string()))?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_assemble_roundtrip() {
        let (w, h) = (600, 300);
        let alpha: Vec<u8> = (0..w * h).map(|i| (i % 251) as u8).collect();
        let tiles = split(w, h, &alpha);
        assert_eq!(tiles.len(), 3 * 2);
        assert_eq!(assemble(w, h, 0, &tiles).unwrap(), alpha);
    }

    #[test]
    fn mask_size_matches_js() {
        assert_eq!(mask_size(2560, 1440), (2048, 1152));
        assert_eq!(mask_size(1000, 800), (1000, 800));
    }

    #[test]
    fn png_roundtrip() {
        let alpha: Vec<u8> = (0..50 * 20).map(|i| if i % 3 == 0 { 255 } else { 0 }).collect();
        let png = encode_png_alpha(50, 20, &alpha).unwrap();
        assert_eq!(decode_png_alpha(&png).unwrap(), (50, 20, alpha));
    }

    #[test]
    fn uniform_tiles_are_one_byte() {
        assert_eq!(pack(&[255; 100]).unwrap(), Stored::Fill(255));
    }
}
