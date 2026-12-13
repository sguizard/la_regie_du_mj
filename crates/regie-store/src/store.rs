// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
//! Accès à un dossier de campagne :
//!
//! ```text
//! Ma campagne.regie/
//!   campaign.sqlite          base (WAL) : decks, scènes, tokens, notes, brouillard, modèles…
//!   images/ab/ab12….png      cartes, vignettes, images de tokens, nommées par SHA-256
//! ```
//!
//! Chaque méthode est une petite transaction : bouger un token réécrit une ligne,
//! peindre le brouillard réécrit les tuiles touchées. Rien n'est jamais réécrit en bloc.

use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{Error, Result};
use crate::fog::{self, FogTile, Stored};
use crate::images;
use crate::schema;

pub const DB_FILE: &str = "campaign.sqlite";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Deck {
    pub id: String,
    pub name: String,
    pub ord: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageRef {
    pub hash: String,
    pub mime: String,
    /// Chemin relatif au dossier de campagne (`images/ab/…`).
    pub path: PathBuf,
    pub width: Option<u32>,
    pub height: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneSummary {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub deck_id: Option<String>,
    pub ord: f64,
    pub image: Option<String>,
    pub thumb: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub title: String,
    pub body: String,
}

/// Scène complète, telle que la régie la charge à l'ouverture.
/// Le brouillard n'y est pas : il se lit à part (`fog_tiles`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Scene {
    #[serde(flatten)]
    pub summary: SceneSummary,
    pub grid: Option<Value>,
    pub combat: Option<Value>,
    pub player_frame: Option<Value>,
    pub fog_w: Option<u32>,
    pub fog_h: Option<u32>,
    pub tokens: Vec<Value>,
    pub notes: Vec<Note>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewScene {
    pub id: String,
    pub kind: Option<String>,
    pub name: String,
    pub deck_id: Option<String>,
    pub ord: f64,
    pub image: Option<String>,
    pub thumb: Option<String>,
    pub grid: Option<Value>,
    pub combat: Option<Value>,
    pub player_frame: Option<Value>,
}

/// Modification partielle d'une scène : seuls les champs présents sont écrits.
/// `Some(None)` remet le champ à NULL.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScenePatch {
    pub name: Option<String>,
    #[serde(default, with = "double_option")]
    pub deck_id: Option<Option<String>>,
    pub ord: Option<f64>,
    #[serde(default, with = "double_option")]
    pub grid: Option<Option<Value>>,
    #[serde(default, with = "double_option")]
    pub combat: Option<Option<Value>>,
    #[serde(default, with = "double_option")]
    pub player_frame: Option<Option<Value>>,
}

/// Distingue « champ absent » (None) de « champ à null » (Some(None)) en JSON.
mod double_option {
    use serde::{Deserialize, Deserializer, Serialize, Serializer};
    pub fn serialize<T: Serialize, S: Serializer>(v: &Option<Option<T>>, s: S) -> Result<S::Ok, S::Error> {
        match v {
            None => s.serialize_none(),
            Some(inner) => inner.serialize(s),
        }
    }
    pub fn deserialize<'de, T: Deserialize<'de>, D: Deserializer<'de>>(d: D) -> Result<Option<Option<T>>, D::Error> {
        Ok(Some(Option::deserialize(d)?))
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryToken {
    pub id: String,
    pub name: String,
    pub image: Option<String>,
    pub thumb: Option<String>,
    /// Image d'origine avant recadrage (outil de création de tokens).
    #[serde(default)]
    pub source: Option<String>,
    /// Réglages du cadrage `{ x, y, zoom, ring, ringColor, bg }`.
    #[serde(default)]
    pub frame: Option<Value>,
}

/// État du brouillard d'une scène : tuiles présentes, les autres valent `base`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FogState {
    pub w: u32,
    pub h: u32,
    pub tile: u32,
    pub base: u8,
    pub tiles: Vec<FogTile>,
}

pub struct Campaign {
    root: PathBuf,
    conn: Connection,
}

fn to_json(v: &Option<Value>) -> Result<Option<String>> {
    Ok(match v {
        None | Some(Value::Null) => None,
        Some(v) => Some(serde_json::to_string(v)?),
    })
}

fn from_json(s: Option<String>) -> Result<Option<Value>> {
    Ok(match s {
        None => None,
        Some(s) => Some(serde_json::from_str(&s)?),
    })
}

fn token_id(t: &Value) -> Result<&str> {
    t.get("id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| Error::NotFound("token sans champ « id »".into()))
}

impl Campaign {
    /// Crée un nouveau dossier de campagne (qui ne doit pas exister).
    pub fn create(root: impl AsRef<Path>, name: &str) -> Result<Self> {
        let root = root.as_ref().to_path_buf();
        if root.exists() {
            return Err(Error::AlreadyExists(root));
        }
        fs::create_dir_all(root.join(images::IMAGES_DIR))?;
        let c = Self::open_conn(root)?;
        c.set_meta("name", &Value::String(name.to_owned()))?;
        Ok(c)
    }

    /// Ouvre un dossier de campagne existant.
    pub fn open(root: impl AsRef<Path>) -> Result<Self> {
        let root = root.as_ref().to_path_buf();
        if !root.join(DB_FILE).is_file() {
            return Err(Error::NotACampaign(root));
        }
        Self::open_conn(root)
    }

    fn open_conn(root: PathBuf) -> Result<Self> {
        let mut conn = Connection::open(root.join(DB_FILE))?;
        schema::configure(&conn)?;
        schema::migrate(&mut conn)?;
        Ok(Self { root, conn })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Accès direct à la connexion (tests, outils).
    pub fn conn(&self) -> &Connection {
        &self.conn
    }

    // ------------------------------------------------------------------ meta

    pub fn get_meta(&self, key: &str) -> Result<Option<Value>> {
        let s: Option<String> = self
            .conn
            .query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
            .optional()?;
        from_json(s)
    }

    pub fn set_meta(&self, key: &str, value: &Value) -> Result<()> {
        self.conn.execute(
            "INSERT INTO meta(key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, serde_json::to_string(value)?],
        )?;
        Ok(())
    }

    // ---------------------------------------------------------------- images

    /// Range une image dans la campagne et renvoie sa référence. Idempotent.
    pub fn add_image(&self, bytes: &[u8]) -> Result<ImageRef> {
        let hash = images::hash_hex(bytes);
        let (mime, ext) = images::sniff(bytes);
        let rel = images::rel_path(&hash, ext);
        images::write_if_absent(&self.root, &rel, bytes)?;
        let size = images::png_size(bytes);
        self.conn.execute(
            "INSERT OR IGNORE INTO images(hash, mime, ext, bytes, width, height)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![hash, mime, ext, bytes.len() as i64, size.map(|s| s.0), size.map(|s| s.1)],
        )?;
        Ok(ImageRef {
            hash,
            mime: mime.into(),
            path: rel,
            width: size.map(|s| s.0),
            height: size.map(|s| s.1),
        })
    }

    pub fn image(&self, hash: &str) -> Result<ImageRef> {
        self.conn
            .query_row(
                "SELECT mime, ext, width, height FROM images WHERE hash = ?1",
                [hash],
                |r| {
                    let ext: String = r.get(1)?;
                    Ok(ImageRef {
                        hash: hash.to_owned(),
                        mime: r.get(0)?,
                        path: images::rel_path(hash, &ext),
                        width: r.get(2)?,
                        height: r.get(3)?,
                    })
                },
            )
            .optional()?
            .ok_or_else(|| Error::NotFound(format!("image {hash}")))
    }

    /// Chemin absolu du fichier d'une image.
    pub fn image_path(&self, hash: &str) -> Result<PathBuf> {
        Ok(self.root.join(self.image(hash)?.path))
    }

    /// Supprime les images que plus rien ne référence. Renvoie leur nombre.
    pub fn gc_images(&self) -> Result<usize> {
        let mut stmt = self.conn.prepare(
            "SELECT hash, ext FROM images WHERE hash NOT IN (
               SELECT image_hash FROM scenes WHERE image_hash IS NOT NULL
               UNION SELECT thumb_hash FROM scenes WHERE thumb_hash IS NOT NULL
               UNION SELECT image_hash FROM token_library WHERE image_hash IS NOT NULL
               UNION SELECT thumb_hash FROM token_library WHERE thumb_hash IS NOT NULL
               UNION SELECT source_hash FROM token_library WHERE source_hash IS NOT NULL)",
        )?;
        let orphans: Vec<(String, String)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<std::result::Result<_, _>>()?;
        for (hash, ext) in &orphans {
            self.conn.execute("DELETE FROM images WHERE hash = ?1", [hash])?;
            match fs::remove_file(self.root.join(images::rel_path(hash, ext))) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(e.into()),
            }
        }
        Ok(orphans.len())
    }

    // ----------------------------------------------------------------- decks

    pub fn list_decks(&self) -> Result<Vec<Deck>> {
        let mut stmt = self.conn.prepare("SELECT id, name, ord FROM decks ORDER BY ord, name")?;
        let rows = stmt.query_map([], |r| Ok(Deck { id: r.get(0)?, name: r.get(1)?, ord: r.get(2)? }))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    pub fn put_deck(&self, d: &Deck) -> Result<()> {
        self.conn.execute(
            "INSERT INTO decks(id, name, ord) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, ord = excluded.ord",
            params![d.id, d.name, d.ord],
        )?;
        Ok(())
    }

    /// Supprime un deck ; ses scènes passent « hors deck » (comme en v1.4).
    pub fn delete_deck(&self, id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM decks WHERE id = ?1", [id])?;
        Ok(())
    }

    // ---------------------------------------------------------------- scenes

    pub fn list_scenes(&self) -> Result<Vec<SceneSummary>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, kind, name, deck_id, ord, image_hash, thumb_hash
             FROM scenes ORDER BY deck_id, ord, name",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(SceneSummary {
                id: r.get(0)?,
                kind: r.get(1)?,
                name: r.get(2)?,
                deck_id: r.get(3)?,
                ord: r.get(4)?,
                image: r.get(5)?,
                thumb: r.get(6)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    pub fn insert_scene(&self, s: &NewScene) -> Result<()> {
        self.conn.execute(
            "INSERT INTO scenes(id, kind, name, deck_id, ord, image_hash, thumb_hash,
                                grid, combat, player_frame)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                s.id,
                s.kind.as_deref().unwrap_or("battlemap"),
                s.name,
                s.deck_id,
                s.ord,
                s.image,
                s.thumb,
                to_json(&s.grid)?,
                to_json(&s.combat)?,
                to_json(&s.player_frame)?,
            ],
        )?;
        Ok(())
    }

    pub fn get_scene(&self, id: &str) -> Result<Scene> {
        type Row = (SceneSummary, Option<String>, Option<String>, Option<String>, Option<u32>, Option<u32>);
        let row: Option<Row> = self
            .conn
            .query_row(
                "SELECT id, kind, name, deck_id, ord, image_hash, thumb_hash,
                        grid, combat, player_frame, fog_w, fog_h
                 FROM scenes WHERE id = ?1",
                [id],
                |r| {
                    Ok((
                        SceneSummary {
                            id: r.get(0)?,
                            kind: r.get(1)?,
                            name: r.get(2)?,
                            deck_id: r.get(3)?,
                            ord: r.get(4)?,
                            image: r.get(5)?,
                            thumb: r.get(6)?,
                        },
                        r.get(7)?,
                        r.get(8)?,
                        r.get(9)?,
                        r.get(10)?,
                        r.get(11)?,
                    ))
                },
            )
            .optional()?;
        let (summary, grid, combat, frame, fog_w, fog_h) =
            row.ok_or_else(|| Error::NotFound(format!("scène {id}")))?;

        let mut stmt = self.conn.prepare("SELECT data FROM tokens WHERE scene_id = ?1 ORDER BY ord")?;
        let tokens = stmt
            .query_map([id], |r| r.get::<_, String>(0))?
            .map(|s| Ok(serde_json::from_str(&s?)?))
            .collect::<Result<Vec<Value>>>()?;

        let mut stmt = self
            .conn
            .prepare("SELECT id, title, body FROM notes WHERE scene_id = ?1 ORDER BY ord")?;
        let notes = stmt
            .query_map([id], |r| Ok(Note { id: r.get(0)?, title: r.get(1)?, body: r.get(2)? }))?
            .collect::<std::result::Result<_, _>>()?;

        Ok(Scene {
            summary,
            grid: from_json(grid)?,
            combat: from_json(combat)?,
            player_frame: from_json(frame)?,
            fog_w,
            fog_h,
            tokens,
            notes,
        })
    }

    pub fn patch_scene(&self, id: &str, p: &ScenePatch) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        let exists: bool = tx
            .query_row("SELECT 1 FROM scenes WHERE id = ?1", [id], |_| Ok(true))
            .optional()?
            .unwrap_or(false);
        if !exists {
            return Err(Error::NotFound(format!("scène {id}")));
        }
        if let Some(v) = &p.name {
            tx.execute("UPDATE scenes SET name = ?2 WHERE id = ?1", params![id, v])?;
        }
        if let Some(v) = &p.deck_id {
            tx.execute("UPDATE scenes SET deck_id = ?2 WHERE id = ?1", params![id, v])?;
        }
        if let Some(v) = p.ord {
            tx.execute("UPDATE scenes SET ord = ?2 WHERE id = ?1", params![id, v])?;
        }
        if let Some(v) = &p.grid {
            tx.execute("UPDATE scenes SET grid = ?2 WHERE id = ?1", params![id, to_json(v)?])?;
        }
        if let Some(v) = &p.combat {
            tx.execute("UPDATE scenes SET combat = ?2 WHERE id = ?1", params![id, to_json(v)?])?;
        }
        if let Some(v) = &p.player_frame {
            tx.execute("UPDATE scenes SET player_frame = ?2 WHERE id = ?1", params![id, to_json(v)?])?;
        }
        Self::touch(&tx, id)?;
        tx.commit()?;
        Ok(())
    }

    /// Supprime une scène avec ses tokens, notes et brouillard (les images restent
    /// jusqu'au prochain `gc_images`).
    pub fn delete_scene(&self, id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM scenes WHERE id = ?1", [id])?;
        Ok(())
    }

    /// Duplique une scène (tokens, notes, brouillard compris) sans recopier d'image.
    pub fn duplicate_scene(&self, src: &str, new_id: &str, new_name: &str, ord: f64) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        let n = tx.execute(
            "INSERT INTO scenes(id, kind, name, deck_id, ord, image_hash, thumb_hash, grid,
                                combat, player_frame, fog_w, fog_h, fog_base)
             SELECT ?2, kind, ?3, deck_id, ?4, image_hash, thumb_hash, grid,
                    combat, player_frame, fog_w, fog_h, fog_base
             FROM scenes WHERE id = ?1",
            params![src, new_id, new_name, ord],
        )?;
        if n == 0 {
            return Err(Error::NotFound(format!("scène {src}")));
        }
        tx.execute(
            "INSERT INTO tokens(scene_id, id, ord, data) SELECT ?2, id, ord, data FROM tokens WHERE scene_id = ?1",
            params![src, new_id],
        )?;
        tx.execute(
            "INSERT INTO notes(scene_id, id, ord, title, body)
             SELECT ?2, id, ord, title, body FROM notes WHERE scene_id = ?1",
            params![src, new_id],
        )?;
        tx.execute(
            "INSERT INTO fog_tiles(scene_id, tx, ty, fill, data)
             SELECT ?2, tx, ty, fill, data FROM fog_tiles WHERE scene_id = ?1",
            params![src, new_id],
        )?;
        tx.commit()?;
        Ok(())
    }

    fn touch(conn: &Connection, scene_id: &str) -> Result<()> {
        conn.execute("UPDATE scenes SET updated_at = unixepoch() WHERE id = ?1", [scene_id])?;
        Ok(())
    }

    // ---------------------------------------------------------------- tokens

    /// Crée ou remplace des tokens d'une scène. Un token déjà présent garde sa place
    /// dans l'ordre d'affichage ; un nouveau est posé au-dessus des autres.
    pub fn put_tokens(&self, scene_id: &str, tokens: &[Value]) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        {
            let mut next: f64 = tx.query_row(
                "SELECT COALESCE(MAX(ord), 0) FROM tokens WHERE scene_id = ?1",
                [scene_id],
                |r| r.get(0),
            )?;
            let mut stmt = tx.prepare_cached(
                "INSERT INTO tokens(scene_id, id, ord, data) VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(scene_id, id) DO UPDATE SET data = excluded.data",
            )?;
            for t in tokens {
                next += 1.0;
                stmt.execute(params![scene_id, token_id(t)?, next, serde_json::to_string(t)?])?;
            }
        }
        Self::touch(&tx, scene_id)?;
        tx.commit()?;
        Ok(())
    }

    pub fn delete_tokens(&self, scene_id: &str, ids: &[&str]) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        for id in ids {
            tx.execute("DELETE FROM tokens WHERE scene_id = ?1 AND id = ?2", params![scene_id, id])?;
        }
        Self::touch(&tx, scene_id)?;
        tx.commit()?;
        Ok(())
    }

    /// Fixe l'ordre d'affichage des tokens (ids du dessous vers le dessus).
    pub fn reorder_tokens(&self, scene_id: &str, ids: &[&str]) -> Result<()> {
        self.reorder("tokens", scene_id, ids)
    }

    fn reorder(&self, table: &str, scene_id: &str, ids: &[&str]) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        {
            let mut stmt = tx.prepare(&format!("UPDATE {table} SET ord = ?3 WHERE scene_id = ?1 AND id = ?2"))?;
            for (i, id) in ids.iter().enumerate() {
                stmt.execute(params![scene_id, id, i as f64 + 1.0])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    // ----------------------------------------------------------------- notes

    /// Crée ou met à jour une note. Une nouvelle note va en fin de liste.
    pub fn put_note(&self, scene_id: &str, n: &Note) -> Result<()> {
        self.conn.execute(
            "INSERT INTO notes(scene_id, id, ord, title, body)
             VALUES (?1, ?2, (SELECT COALESCE(MAX(ord), 0) + 1 FROM notes WHERE scene_id = ?1), ?3, ?4)
             ON CONFLICT(scene_id, id) DO UPDATE SET title = excluded.title, body = excluded.body",
            params![scene_id, n.id, n.title, n.body],
        )?;
        Ok(())
    }

    pub fn delete_note(&self, scene_id: &str, id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM notes WHERE scene_id = ?1 AND id = ?2", params![scene_id, id])?;
        Ok(())
    }

    pub fn reorder_notes(&self, scene_id: &str, ids: &[&str]) -> Result<()> {
        self.reorder("notes", scene_id, ids)
    }

    // ------------------------------------------------------------------- fog

    /// Fixe la taille du masque d'une scène. Si elle change, le brouillard est remis à
    /// « tout caché » (l'ancien masque ne correspond plus).
    pub fn set_fog_size(&self, scene_id: &str, w: u32, h: u32) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        let cur: Option<(Option<u32>, Option<u32>)> = tx
            .query_row("SELECT fog_w, fog_h FROM scenes WHERE id = ?1", [scene_id], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()?;
        match cur {
            None => return Err(Error::NotFound(format!("scène {scene_id}"))),
            Some((Some(cw), Some(ch))) if cw == w && ch == h => return Ok(()),
            Some(_) => {}
        }
        tx.execute("DELETE FROM fog_tiles WHERE scene_id = ?1", [scene_id])?;
        tx.execute(
            "UPDATE scenes SET fog_w = ?2, fog_h = ?3, fog_base = 0 WHERE id = ?1",
            params![scene_id, w, h],
        )?;
        tx.commit()?;
        Ok(())
    }

    fn fog_dims(&self, scene_id: &str) -> Result<(u32, u32, u8)> {
        let row: Option<(Option<u32>, Option<u32>, u8)> = self
            .conn
            .query_row("SELECT fog_w, fog_h, fog_base FROM scenes WHERE id = ?1", [scene_id], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?))
            })
            .optional()?;
        match row {
            None => Err(Error::NotFound(format!("scène {scene_id}"))),
            Some((Some(w), Some(h), base)) => Ok((w, h, base)),
            Some(_) => Err(Error::Fog(format!("taille du masque inconnue pour {scene_id} (set_fog_size)"))),
        }
    }

    /// Écrit les tuiles modifiées par un coup de pinceau (et seulement elles).
    pub fn put_fog_tiles(&self, scene_id: &str, tiles: &[FogTile]) -> Result<()> {
        let (w, h, base) = self.fog_dims(scene_id)?;
        let tx = self.conn.unchecked_transaction()?;
        {
            let mut up = tx.prepare_cached(
                "INSERT INTO fog_tiles(scene_id, tx, ty, fill, data) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(scene_id, tx, ty) DO UPDATE SET fill = excluded.fill, data = excluded.data",
            )?;
            let mut del = tx.prepare_cached("DELETE FROM fog_tiles WHERE scene_id = ?1 AND tx = ?2 AND ty = ?3")?;
            for t in tiles {
                fog::check_tile(w, h, t)?;
                match fog::pack(&t.alpha)? {
                    // identique au fond : inutile de garder la ligne
                    Stored::Fill(v) if v == base => {
                        del.execute(params![scene_id, t.tx, t.ty])?;
                    }
                    Stored::Fill(v) => {
                        up.execute(params![scene_id, t.tx, t.ty, v, Option::<Vec<u8>>::None])?;
                    }
                    Stored::Data(z) => {
                        up.execute(params![scene_id, t.tx, t.ty, Option::<u8>::None, z])?;
                    }
                }
            }
        }
        Self::touch(&tx, scene_id)?;
        tx.commit()?;
        Ok(())
    }

    /// « Tout révéler » (255) ou « tout cacher » (0) : ne réécrit aucune tuile.
    pub fn fog_fill(&self, scene_id: &str, value: u8) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("DELETE FROM fog_tiles WHERE scene_id = ?1", [scene_id])?;
        let n = tx.execute("UPDATE scenes SET fog_base = ?2 WHERE id = ?1", params![scene_id, value])?;
        if n == 0 {
            return Err(Error::NotFound(format!("scène {scene_id}")));
        }
        Self::touch(&tx, scene_id)?;
        tx.commit()?;
        Ok(())
    }

    /// Brouillard d'une scène : taille, valeur de fond, tuiles présentes.
    pub fn fog_state(&self, scene_id: &str) -> Result<FogState> {
        let (w, h, base) = self.fog_dims(scene_id)?;
        let mut stmt = self
            .conn
            .prepare("SELECT tx, ty, fill, data FROM fog_tiles WHERE scene_id = ?1 ORDER BY ty, tx")?;
        let rows = stmt.query_map([scene_id], |r| {
            Ok((r.get::<_, u32>(0)?, r.get::<_, u32>(1)?, r.get::<_, Option<u8>>(2)?, r.get::<_, Option<Vec<u8>>>(3)?))
        })?;
        let mut tiles = Vec::new();
        for row in rows {
            let (tx, ty, fill, data) = row?;
            if tx >= w.div_ceil(fog::TILE) || ty >= h.div_ceil(fog::TILE) {
                continue; // tuile orpheline (ne devrait pas arriver)
            }
            let (_, _, tw, th) = fog::tile_rect(w, h, tx, ty);
            let stored = match (fill, data) {
                (Some(v), _) => Stored::Fill(v),
                (None, Some(z)) => Stored::Data(z),
                (None, None) => continue,
            };
            tiles.push(FogTile { tx, ty, alpha: fog::unpack(&stored, (tw * th) as usize)? });
        }
        Ok(FogState { w, h, tile: fog::TILE, base, tiles })
    }

    /// Masque complet en PNG (vue joueurs, export).
    pub fn fog_png(&self, scene_id: &str) -> Result<Vec<u8>> {
        let st = self.fog_state(scene_id)?;
        let alpha = fog::assemble(st.w, st.h, st.base, &st.tiles)?;
        fog::encode_png_alpha(st.w, st.h, &alpha)
    }

    /// Remplace tout le brouillard par un masque complet (import d'un PNG v1.4).
    pub fn set_fog_full(&self, scene_id: &str, w: u32, h: u32, alpha: &[u8]) -> Result<()> {
        if alpha.len() != (w * h) as usize {
            return Err(Error::Fog("taille du masque incohérente".into()));
        }
        self.set_fog_size(scene_id, w, h)?;
        self.fog_fill(scene_id, 0)?;
        self.put_fog_tiles(scene_id, &fog::split(w, h, alpha))
    }

    // ---------------------------------------------------- bibliothèque tokens

    pub fn list_library(&self) -> Result<Vec<LibraryToken>> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, name, image_hash, thumb_hash, source_hash, frame FROM token_library ORDER BY name")?;
        let rows = stmt.query_map([], |r| {
            Ok((
                LibraryToken { id: r.get(0)?, name: r.get(1)?, image: r.get(2)?, thumb: r.get(3)?, source: r.get(4)?, frame: None },
                r.get::<_, Option<String>>(5)?,
            ))
        })?;
        rows.map(|row| {
            let (mut t, frame) = row?;
            t.frame = from_json(frame)?;
            Ok(t)
        })
        .collect()
    }

    pub fn put_library_token(&self, t: &LibraryToken) -> Result<()> {
        self.conn.execute(
            "INSERT INTO token_library(id, name, image_hash, thumb_hash, source_hash, frame)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, image_hash = excluded.image_hash,
               thumb_hash = excluded.thumb_hash, source_hash = excluded.source_hash, frame = excluded.frame",
            params![t.id, t.name, t.image, t.thumb, t.source, to_json(&t.frame)?],
        )?;
        Ok(())
    }

    pub fn delete_library_token(&self, id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM token_library WHERE id = ?1", [id])?;
        Ok(())
    }

    // ------------------------------------------------------- modèles créature

    pub fn list_templates(&self) -> Result<Vec<Value>> {
        let mut stmt = self.conn.prepare("SELECT data FROM templates ORDER BY name")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.map(|s| Ok(serde_json::from_str(&s?)?)).collect()
    }

    pub fn put_template(&self, tpl: &Value) -> Result<()> {
        let id = token_id(tpl)?;
        let name = tpl.get("name").and_then(Value::as_str).unwrap_or("");
        self.conn.execute(
            "INSERT INTO templates(id, name, data) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data",
            params![id, name, serde_json::to_string(tpl)?],
        )?;
        Ok(())
    }

    pub fn delete_template(&self, id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM templates WHERE id = ?1", [id])?;
        Ok(())
    }

    // -------------------------------------------------------- fiches de PJ

    pub fn list_sheets(&self) -> Result<Vec<Value>> {
        let mut stmt = self.conn.prepare("SELECT data FROM sheets ORDER BY name")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        rows.map(|s| Ok(serde_json::from_str(&s?)?)).collect()
    }

    pub fn get_sheet(&self, id: &str) -> Result<Value> {
        let s: Option<String> = self
            .conn
            .query_row("SELECT data FROM sheets WHERE id = ?1", [id], |r| r.get(0))
            .optional()?;
        Ok(serde_json::from_str(&s.ok_or_else(|| Error::NotFound(format!("fiche {id}")))?)?)
    }

    pub fn put_sheet(&self, sheet: &Value) -> Result<()> {
        let id = token_id(sheet)?;
        let name = sheet.get("name").and_then(Value::as_str).unwrap_or("");
        self.conn.execute(
            "INSERT INTO sheets(id, name, data) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data,
               updated_at = unixepoch()",
            params![id, name, serde_json::to_string(sheet)?],
        )?;
        Ok(())
    }

    pub fn delete_sheet(&self, id: &str) -> Result<()> {
        self.conn.execute("DELETE FROM sheets WHERE id = ?1", [id])?;
        Ok(())
    }
}
