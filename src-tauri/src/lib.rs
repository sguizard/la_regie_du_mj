// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
//! Cœur natif de La Régie du MJ.
//!
//! Pour l'instant il se contente d'héberger l'app web existante :
//! - fenêtre « main » = page d'accueil puis régie (déclarée dans tauri.conf.json) ;
//! - fenêtres « player » (vue joueurs) et « tokens » (atelier de tokens),
//!   créées à la demande par le frontend (src/desktop/windows.ts) ;
//! - la synchro entre les deux passe par les événements Tauri
//!   (src/desktop/transport.ts), relayés par ce cœur.
//!
//! Les commandes natives (stockage sur disque, etc.) viendront ici.

mod dropped;

use tauri::{Manager, WindowEvent};

const MAIN_LABEL: &str = "main";
/// Fenêtres qui ne servent à rien sans la régie.
const SECONDARY_LABELS: &[&str] = &["player", "tokens"];

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(dropped::DroppedFiles::default())
        .invoke_handler(tauri::generate_handler![dropped::read_dropped_file])
        .on_window_event(|window, event| {
            dropped::on_window_event(window, event);
            // Fermer la régie ferme aussi les fenêtres secondaires : sans la
            // régie, elles ne reçoivent plus rien.
            if window.label() == MAIN_LABEL && matches!(event, WindowEvent::Destroyed) {
                for label in SECONDARY_LABELS {
                    if let Some(w) = window.app_handle().get_webview_window(label) {
                        let _ = w.close();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("impossible de démarrer La Régie du MJ");
}
