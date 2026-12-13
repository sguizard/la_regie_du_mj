// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
//! Stockage d'une campagne de La Régie du MJ dans un dossier sur disque :
//! une base SQLite (`campaign.sqlite`) et des fichiers image adressés par contenu.
//! Remplace IndexedDB. Indépendant de Tauri : la coque appelle ces fonctions
//! depuis ses commandes.

pub mod error;
pub mod fog;
pub mod images;
pub mod import;
pub mod schema;
pub mod store;

pub use error::{Error, Result};
pub use fog::FogTile;
pub use import::{import_backup, import_backup_file, ImportReport};
pub use store::{Campaign, Deck, FogState, ImageRef, LibraryToken, NewScene, Note, Scene, ScenePatch, SceneSummary};
