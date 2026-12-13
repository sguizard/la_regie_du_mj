// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
//! Fichiers glissés-déposés depuis le bureau.
//!
//! Sous Linux, la webview ne transmet pas les fichiers déposés à la page
//! (`dataTransfer.files` reste vide). On laisse donc Tauri recevoir le dépôt
//! natif, on note les chemins déposés, et la page relit leur contenu par la
//! commande `read_dropped_file` (voir src/desktop/dragdrop.ts).
//!
//! Sécurité : seule une liste des chemins réellement déposés est lisible ;
//! la page ne peut pas lire un fichier quelconque du disque.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;

use tauri::ipc::Response;
use tauri::{DragDropEvent, Manager, State, Window, WindowEvent};

/// Taille maximale d'un fichier relu (une grande carte en PNG reste bien en dessous).
const MAX_BYTES: u64 = 200 * 1024 * 1024;

#[derive(Default)]
pub struct DroppedFiles(Mutex<HashSet<PathBuf>>);

/// À appeler depuis `on_window_event` : mémorise les chemins du dernier dépôt.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
        let state = window.app_handle().state::<DroppedFiles>();
        let mut allowed = state.0.lock().expect("verrou des fichiers déposés");
        allowed.clear();
        allowed.extend(paths.iter().cloned());
    }
}

/// Contenu brut d'un fichier qui vient d'être déposé.
#[tauri::command]
pub fn read_dropped_file(path: PathBuf, state: State<'_, DroppedFiles>) -> Result<Response, String> {
    if !state.0.lock().map_err(|e| e.to_string())?.contains(&path) {
        return Err(format!("fichier non déposé : {}", path.display()));
    }
    let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err(format!("pas un fichier : {}", path.display()));
    }
    if meta.len() > MAX_BYTES {
        return Err(format!("fichier trop gros : {}", path.display()));
    }
    std::fs::read(&path).map(Response::new).map_err(|e| e.to_string())
}
