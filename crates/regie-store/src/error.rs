// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
use std::path::PathBuf;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("E/S : {0}")]
    Io(#[from] std::io::Error),
    #[error("SQLite : {0}")]
    Sql(#[from] rusqlite::Error),
    #[error("JSON : {0}")]
    Json(#[from] serde_json::Error),
    #[error("le dossier existe déjà : {0}")]
    AlreadyExists(PathBuf),
    #[error("ce dossier n'est pas une campagne : {0}")]
    NotACampaign(PathBuf),
    #[error("campagne créée par une version plus récente (schéma {0})")]
    SchemaTooNew(i64),
    #[error("introuvable : {0}")]
    NotFound(String),
    #[error("sauvegarde invalide : {0}")]
    BadBackup(String),
    #[error("brouillard : {0}")]
    Fog(String),
}

pub type Result<T> = std::result::Result<T, Error>;
