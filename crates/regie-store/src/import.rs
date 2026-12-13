// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
//! Import d'une sauvegarde JSON de la v1.4 (`regie-du-mj/backup`, version 1, produite par
//! js/backup.js) vers un nouveau dossier de campagne.
//!
//! Le dossier est construit à côté sous un nom temporaire puis renommé : un fichier
//! corrompu ou une coupure en cours d'import ne laisse pas de campagne à moitié faite.

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{Error, Result};
use crate::fog;
use crate::store::{Campaign, Deck, LibraryToken, NewScene, Note};

pub const BACKUP_FORMAT: &str = "regie-du-mj/backup";
pub const BACKUP_VERSION: u64 = 1;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Backup {
    format: String,
    version: Option<u64>,
    #[serde(default)]
    decks: Vec<BDeck>,
    scenes: Vec<BScene>,
    #[serde(default)]
    token_library: Vec<BToken>,
    #[serde(default)]
    templates: Vec<Value>,
    /// Fiches de PJ (ajout prévu après la v1.4.1 ; absent = aucune fiche).
    #[serde(default)]
    sheets: Vec<Value>,
}

#[derive(Debug, Deserialize)]
struct BDeck {
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    order: Option<f64>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BScene {
    id: String,
    kind: Option<String>,
    #[serde(default)]
    name: String,
    deck_id: Option<String>,
    order: Option<f64>,
    grid: Option<Value>,
    #[serde(default)]
    tokens: Option<Vec<Value>>,
    combat: Option<Value>,
    player_frame: Option<Value>,
    #[serde(default)]
    notes: Option<Value>,
    image: Option<String>,
    thumb: Option<String>,
    fog: Option<String>,
}

#[derive(Debug, Deserialize)]
struct BToken {
    id: String,
    #[serde(default)]
    name: String,
    image: Option<String>,
    thumb: Option<String>,
    /// Ajouts de l'outil de création de tokens (js/backup.js : `source`, `frame`).
    #[serde(default, alias = "sourceImage")]
    source: Option<String>,
    #[serde(default)]
    frame: Option<Value>,
}

#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub decks: usize,
    pub scenes: usize,
    pub tokens: usize,
    pub notes: usize,
    pub fog_masks: usize,
    pub library_tokens: usize,
    pub templates: usize,
    pub sheets: usize,
    pub images: usize,
    /// Problèmes non bloquants (donnée ignorée ou corrigée).
    pub warnings: Vec<String>,
}

/// Décode une data URL (`data:<mime>;base64,<…>`) en octets.
pub fn decode_data_url(url: &str) -> Result<Vec<u8>> {
    let rest = url
        .strip_prefix("data:")
        .ok_or_else(|| Error::BadBackup("data URL attendue".into()))?;
    let (head, payload) = rest
        .split_once(',')
        .ok_or_else(|| Error::BadBackup("data URL sans virgule".into()))?;
    if head.ends_with(";base64") {
        base64::engine::general_purpose::STANDARD
            .decode(payload.trim())
            .map_err(|e| Error::BadBackup(format!("base64 : {e}")))
    } else {
        // data URL non base64 (jamais produite par FileReader, mais valide)
        Ok(percent_decode(payload))
    }
}

fn percent_decode(s: &str) -> Vec<u8> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Some(v) = std::str::from_utf8(&b[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    out
}

/// Importe un fichier de sauvegarde v1.4 dans un nouveau dossier `dest`.
pub fn import_backup_file(src: impl AsRef<Path>, dest: impl AsRef<Path>, name: &str) -> Result<ImportReport> {
    let f = fs::File::open(src)?;
    import_backup(std::io::BufReader::new(f), dest, name)
}

/// Importe une sauvegarde v1.4 lue depuis `reader` dans un nouveau dossier `dest`.
pub fn import_backup(reader: impl Read, dest: impl AsRef<Path>, name: &str) -> Result<ImportReport> {
    let dest = dest.as_ref().to_path_buf();
    if dest.exists() {
        return Err(Error::AlreadyExists(dest));
    }
    let backup: Backup = serde_json::from_reader(reader)?;
    if backup.format != BACKUP_FORMAT {
        return Err(Error::BadBackup(format!("format « {} » inconnu", backup.format)));
    }
    if backup.version.unwrap_or(1) > BACKUP_VERSION {
        return Err(Error::BadBackup(format!("version {} non gérée", backup.version.unwrap_or(0))));
    }

    let partial = partial_path(&dest);
    if partial.exists() {
        fs::remove_dir_all(&partial)?; // reste d'un import interrompu
    }
    let result = fill(&backup, &partial, name);
    match result {
        Ok(report) => {
            fs::rename(&partial, &dest)?;
            Ok(report)
        }
        Err(e) => {
            let _ = fs::remove_dir_all(&partial);
            Err(e)
        }
    }
}

fn partial_path(dest: &Path) -> PathBuf {
    let mut n = dest.file_name().map(|s| s.to_os_string()).unwrap_or_default();
    n.push(".import-partiel");
    dest.with_file_name(n)
}

fn fill(b: &Backup, root: &Path, name: &str) -> Result<ImportReport> {
    let mut rep = ImportReport::default();
    let c = Campaign::create(root, name)?;
    // dossier temporaire : la durabilité vient du renommage final, pas de fsync à chaque ligne
    c.conn().pragma_update(None, "synchronous", "OFF")?;
    c.set_meta("importedFrom", &serde_json::json!({ "format": b.format, "version": b.version }))?;

    let image = |url: &Option<String>, what: &str, rep: &mut ImportReport| -> Result<Option<String>> {
        let Some(url) = url.as_deref().filter(|u| !u.is_empty()) else { return Ok(None) };
        match decode_data_url(url) {
            Ok(bytes) => Ok(Some(c.add_image(&bytes)?.hash)),
            Err(e) => {
                rep.warnings.push(format!("{what} : image illisible, ignorée ({e})"));
                Ok(None)
            }
        }
    };

    let mut deck_ids = std::collections::HashSet::new();
    for d in &b.decks {
        c.put_deck(&Deck { id: d.id.clone(), name: d.name.clone(), ord: d.order.unwrap_or(0.0) })?;
        deck_ids.insert(d.id.as_str());
        rep.decks += 1;
    }

    for s in &b.scenes {
        let label = format!("scène « {} »", s.name);
        let img = image(&s.image, &label, &mut rep)?;
        let thumb = image(&s.thumb, &label, &mut rep)?;
        let deck_id = match &s.deck_id {
            Some(d) if !deck_ids.contains(d.as_str()) => {
                rep.warnings.push(format!("{label} : deck {d} absent, scène placée hors deck"));
                None
            }
            other => other.clone(),
        };
        c.insert_scene(&NewScene {
            id: s.id.clone(),
            kind: s.kind.clone(),
            name: s.name.clone(),
            deck_id,
            ord: s.order.unwrap_or(0.0),
            image: img.clone(),
            thumb,
            grid: s.grid.clone(),
            combat: s.combat.clone(),
            player_frame: s.player_frame.clone(),
        })?;
        rep.scenes += 1;

        // tokens : on garde l'ordre du tableau (= ordre d'affichage)
        let mut seen = std::collections::HashSet::new();
        let tokens: Vec<Value> = s
            .tokens
            .iter()
            .flatten()
            .filter(|t| match t.get("id").and_then(Value::as_str) {
                Some(id) if seen.insert(id.to_owned()) => true,
                _ => {
                    rep.warnings.push(format!("{label} : token sans id ou en double, ignoré"));
                    false
                }
            })
            .cloned()
            .collect();
        c.put_tokens(&s.id, &tokens)?;
        rep.tokens += tokens.len();

        if let Some(Value::Array(notes)) = &s.notes {
            for n in notes {
                let Some(id) = n.get("id").and_then(Value::as_str) else {
                    rep.warnings.push(format!("{label} : note sans id, ignorée"));
                    continue;
                };
                let txt = |k: &str| n.get(k).and_then(Value::as_str).unwrap_or("").to_owned();
                c.put_note(&s.id, &Note { id: id.to_owned(), title: txt("title"), body: txt("body") })?;
                rep.notes += 1;
            }
        }

        // brouillard : PNG du masque -> tuiles
        let mut fog_done = false;
        if let Some(url) = s.fog.as_deref().filter(|u| !u.is_empty()) {
            match decode_data_url(url).and_then(|b| fog::decode_png_alpha(&b)) {
                Ok((w, h, alpha)) => {
                    c.set_fog_full(&s.id, w, h, &alpha)?;
                    rep.fog_masks += 1;
                    fog_done = true;
                }
                Err(e) => rep.warnings.push(format!("{label} : brouillard illisible, remis à « tout caché » ({e})")),
            }
        }
        if !fog_done {
            // taille connue seulement si la carte est un PNG ; sinon la régie la fixera
            if let Some(h) = &img {
                let r = c.image(h)?;
                if let (Some(iw), Some(ih)) = (r.width, r.height) {
                    let (w, h) = fog::mask_size(iw, ih);
                    c.set_fog_size(&s.id, w, h)?;
                }
            }
        }
    }

    for t in &b.token_library {
        let label = format!("token « {} »", t.name);
        let image_h = image(&t.image, &label, &mut rep)?;
        let thumb_h = image(&t.thumb, &label, &mut rep)?;
        let source_h = image(&t.source, &label, &mut rep)?;
        c.put_library_token(&LibraryToken {
            id: t.id.clone(),
            name: t.name.clone(),
            image: image_h,
            thumb: thumb_h,
            source: source_h,
            frame: t.frame.clone(),
        })?;
        rep.library_tokens += 1;
    }

    for tpl in &b.templates {
        if tpl.get("id").and_then(Value::as_str).is_none_or(str::is_empty) {
            rep.warnings.push("modèle de créature sans id, ignoré".into());
            continue;
        }
        c.put_template(tpl)?;
        rep.templates += 1;
    }

    for sh in &b.sheets {
        if sh.get("id").and_then(Value::as_str).is_none_or(str::is_empty) {
            rep.warnings.push("fiche de personnage sans id, ignorée".into());
            continue;
        }
        c.put_sheet(sh)?;
        rep.sheets += 1;
    }

    rep.images = c.conn().query_row("SELECT COUNT(*) FROM images", [], |r| r.get::<_, i64>(0))? as usize;
    c.conn().pragma_update(None, "synchronous", "FULL")?;
    c.conn().execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")?;
    drop(c);
    Ok(rep)
}
