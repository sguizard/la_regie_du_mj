// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
//! Schéma SQLite de `campaign.sqlite`. La version est tenue dans `PRAGMA user_version`.
//!
//! Principes :
//! - une ligne par objet que la régie modifie isolément (token, note, tuile de brouillard),
//!   pour qu'un déplacement de token n'écrive qu'une ligne et pas la scène entière ;
//! - les champs « souples » dont la forme évolue souvent côté interface (grille, combat,
//!   cadre joueurs, contenu d'un token ou d'un modèle) sont gardés en JSON texte ;
//! - les images ne sont jamais dans la base : seulement leur empreinte SHA-256, le fichier
//!   est dans `images/`.

use rusqlite::Connection;

use crate::error::{Error, Result};

pub const SCHEMA_VERSION: i64 = 1;

const V1: &str = r#"
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL              -- JSON
);

CREATE TABLE images (
  hash   TEXT PRIMARY KEY,         -- SHA-256 hexadécimal du contenu
  mime   TEXT NOT NULL,
  ext    TEXT NOT NULL,            -- fichier : images/<hash[0..2]>/<hash>.<ext>
  bytes  INTEGER NOT NULL,
  width  INTEGER,                  -- connu pour PNG seulement (sinon NULL, cf. TODO)
  height INTEGER
);

CREATE TABLE decks (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  ord  REAL NOT NULL DEFAULT 0
);

CREATE TABLE scenes (
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL DEFAULT 'battlemap',
  name         TEXT NOT NULL,
  deck_id      TEXT REFERENCES decks(id) ON DELETE SET NULL,
  ord          REAL NOT NULL DEFAULT 0,
  image_hash   TEXT REFERENCES images(hash),
  thumb_hash   TEXT REFERENCES images(hash),
  grid         TEXT,               -- JSON
  combat       TEXT,               -- JSON
  player_frame TEXT,               -- JSON
  fog_w        INTEGER,            -- taille du masque (≤ 2048 de côté), NULL = pas encore connu
  fog_h        INTEGER,
  fog_base     INTEGER NOT NULL DEFAULT 0,  -- valeur alpha des tuiles absentes : 0 caché, 255 révélé
  updated_at   INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE tokens (
  scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  id       TEXT NOT NULL,
  ord      REAL NOT NULL,          -- ordre d'affichage (du dessous vers le dessus)
  data     TEXT NOT NULL,          -- JSON complet du token, tel que l'interface le manipule
  PRIMARY KEY (scene_id, id)
);

CREATE TABLE notes (
  scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  id       TEXT NOT NULL,
  ord      REAL NOT NULL,
  title    TEXT NOT NULL DEFAULT '',
  body     TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (scene_id, id)
);

-- Masque de brouillard découpé en tuiles carrées (TILE px de côté, alpha 8 bits).
-- Une tuile absente vaut scenes.fog_base partout ; `fill` non NULL = tuile uniforme.
CREATE TABLE fog_tiles (
  scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE,
  tx       INTEGER NOT NULL,
  ty       INTEGER NOT NULL,
  fill     INTEGER,                -- 0..255 si uniforme
  data     BLOB,                   -- sinon : alpha brut compressé (deflate/zlib)
  PRIMARY KEY (scene_id, tx, ty)
) WITHOUT ROWID;

CREATE TABLE token_library (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  image_hash  TEXT REFERENCES images(hash),   -- image finale (PNG 512 px)
  thumb_hash  TEXT REFERENCES images(hash),
  source_hash TEXT REFERENCES images(hash),   -- image d'origine, pour recadrer
  frame       TEXT                            -- JSON : réglages du cadrage
);

CREATE TABLE templates (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL DEFAULT '',
  data TEXT NOT NULL               -- JSON complet du modèle de créature
);

-- Fiches de personnage (indépendantes des scènes ; un token peut porter `sheetId`).
CREATE TABLE sheets (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL DEFAULT '',
  data       TEXT NOT NULL,          -- JSON complet de la fiche
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX scenes_deck ON scenes(deck_id, ord);
"#;

pub fn configure(conn: &Connection) -> Result<()> {
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.pragma_update(None, "synchronous", "NORMAL")?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.busy_timeout(std::time::Duration::from_secs(5))?;
    Ok(())
}

/// Crée ou met à niveau le schéma.
pub fn migrate(conn: &mut Connection) -> Result<()> {
    let v: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    if v > SCHEMA_VERSION {
        return Err(Error::SchemaTooNew(v));
    }
    let tx = conn.transaction()?;
    if v < 1 {
        tx.execute_batch(V1)?;
    }
    // futures migrations : if v < 2 { ... }
    tx.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    tx.commit()?;
    Ok(())
}
