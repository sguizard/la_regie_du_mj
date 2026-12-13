// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
use base64::Engine;
use regie_store::fog::{self, FogTile, TILE};
use regie_store::*;
use serde_json::{json, Value};

fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// PNG opaque w×h (sert de « carte »).
fn map_png(w: u32, h: u32) -> Vec<u8> {
    fog::encode_png_alpha(w, h, &vec![255; (w * h) as usize]).unwrap()
}

fn count(c: &Campaign, sql: &str) -> i64 {
    c.conn().query_row(sql, [], |r| r.get(0)).unwrap()
}

fn new_scene(c: &Campaign, id: &str) {
    c.insert_scene(&NewScene { id: id.into(), name: id.into(), ..Default::default() }).unwrap();
}

#[test]
fn create_and_reopen() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("Camp.regie");
    {
        let c = Campaign::create(&root, "Les Terres d'Osgild").unwrap();
        c.put_deck(&Deck { id: "d1".into(), name: "Acte I".into(), ord: 1.0 }).unwrap();
    }
    assert!(matches!(Campaign::create(&root, "x"), Err(Error::AlreadyExists(_))));
    let c = Campaign::open(&root).unwrap();
    assert_eq!(c.get_meta("name").unwrap(), Some(json!("Les Terres d'Osgild")));
    assert_eq!(c.list_decks().unwrap().len(), 1);
    assert!(matches!(Campaign::open(dir.path()), Err(Error::NotACampaign(_))));
}

#[test]
fn tokens_are_saved_one_by_one() {
    let dir = tempfile::tempdir().unwrap();
    let c = Campaign::create(dir.path().join("c"), "c").unwrap();
    new_scene(&c, "s1");
    let a = json!({"id": "t1", "label": "Gobelin", "pos": {"x": 1, "y": 2}});
    let b = json!({"id": "t2", "label": "Orc", "pos": {"x": 5, "y": 5}});
    c.put_tokens("s1", &[a.clone(), b.clone()]).unwrap();

    // on déplace seulement t1 : t2 n'est pas touché et l'ordre reste le même
    let a2 = json!({"id": "t1", "label": "Gobelin", "pos": {"x": 9, "y": 9}});
    c.put_tokens("s1", std::slice::from_ref(&a2)).unwrap();
    assert_eq!(c.get_scene("s1").unwrap().tokens, vec![a2.clone(), b.clone()]);

    c.reorder_tokens("s1", &["t2", "t1"]).unwrap();
    assert_eq!(c.get_scene("s1").unwrap().tokens, vec![b.clone(), a2.clone()]);

    c.delete_tokens("s1", &["t2"]).unwrap();
    assert_eq!(c.get_scene("s1").unwrap().tokens, vec![a2]);
    assert!(c.put_tokens("s1", &[json!({"label": "sans id"})]).is_err());
}

#[test]
fn scene_patch_and_notes() {
    let dir = tempfile::tempdir().unwrap();
    let c = Campaign::create(dir.path().join("c"), "c").unwrap();
    new_scene(&c, "s1");
    let patch: ScenePatch = serde_json::from_value(json!({
        "name": "Crypte", "grid": {"cellPx": 70}, "combat": {"on": true, "round": 2}
    }))
    .unwrap();
    c.patch_scene("s1", &patch).unwrap();
    // `combat: null` efface le champ, les champs absents ne bougent pas
    let patch: ScenePatch = serde_json::from_value(json!({ "combat": null })).unwrap();
    c.patch_scene("s1", &patch).unwrap();
    let s = c.get_scene("s1").unwrap();
    assert_eq!(s.summary.name, "Crypte");
    assert_eq!(s.grid, Some(json!({"cellPx": 70})));
    assert_eq!(s.combat, None);

    for id in ["n1", "n2", "n3"] {
        c.put_note("s1", &Note { id: id.into(), title: id.into(), body: String::new() }).unwrap();
    }
    c.put_note("s1", &Note { id: "n1".into(), title: "Piège".into(), body: "DD 15".into() }).unwrap();
    c.reorder_notes("s1", &["n3", "n1", "n2"]).unwrap();
    let ids: Vec<_> = c.get_scene("s1").unwrap().notes.into_iter().map(|n| n.title).collect();
    assert_eq!(ids, ["n3", "Piège", "n2"]);
    assert!(c.patch_scene("absente", &ScenePatch::default()).is_err());
}

#[test]
fn fog_only_dirty_tiles_are_written() {
    let dir = tempfile::tempdir().unwrap();
    let c = Campaign::create(dir.path().join("c"), "c").unwrap();
    new_scene(&c, "s1");
    let (w, h) = (600, 300); // 3×2 tuiles, celles du bord plus petites
    c.set_fog_size("s1", w, h).unwrap();
    assert!(c.fog_state("s1").unwrap().tiles.is_empty());

    // un coup de pinceau dans la tuile (1, 0)
    let (_, _, tw, th) = fog::tile_rect(w, h, 1, 0);
    let mut alpha = vec![0u8; (tw * th) as usize];
    alpha[..1000].fill(255);
    c.put_fog_tiles("s1", &[FogTile { tx: 1, ty: 0, alpha: alpha.clone() }]).unwrap();
    assert_eq!(count(&c, "SELECT COUNT(*) FROM fog_tiles"), 1);

    // tuile du bord (2, 1) : 88×44 px
    let (_, _, tw2, th2) = fog::tile_rect(w, h, 2, 1);
    assert_eq!((tw2, th2), (600 - 2 * TILE, 300 - TILE));
    c.put_fog_tiles("s1", &[FogTile { tx: 2, ty: 1, alpha: vec![255; (tw2 * th2) as usize] }]).unwrap();
    assert_eq!(count(&c, "SELECT COUNT(*) FROM fog_tiles WHERE fill = 255"), 1);

    // mauvaise taille / hors masque : refusé
    assert!(c.put_fog_tiles("s1", &[FogTile { tx: 0, ty: 0, alpha: vec![0; 10] }]).is_err());
    assert!(c.put_fog_tiles("s1", &[FogTile { tx: 3, ty: 0, alpha: vec![] }]).is_err());

    // le PNG complet reflète les tuiles
    let (pw, ph, full) = fog::decode_png_alpha(&c.fog_png("s1").unwrap()).unwrap();
    assert_eq!((pw, ph), (w, h));
    assert_eq!(full[TILE as usize], 255);
    assert_eq!(full[0], 0);
    assert_eq!(full[(h * w - 1) as usize], 255);

    // effacer le coup de pinceau ramène la tuile au fond : la ligne disparaît
    c.put_fog_tiles("s1", &[FogTile { tx: 1, ty: 0, alpha: vec![0; alpha.len()] }]).unwrap();
    assert_eq!(count(&c, "SELECT COUNT(*) FROM fog_tiles"), 1);

    // tout révéler : plus aucune tuile, fond à 255
    c.fog_fill("s1", 255).unwrap();
    let st = c.fog_state("s1").unwrap();
    assert_eq!((st.base, st.tiles.len()), (255, 0));
}

#[test]
fn images_dedup_duplicate_and_gc() {
    let dir = tempfile::tempdir().unwrap();
    let c = Campaign::create(dir.path().join("c"), "c").unwrap();
    let png = map_png(40, 30);
    let r1 = c.add_image(&png).unwrap();
    let r2 = c.add_image(&png).unwrap();
    assert_eq!(r1, r2);
    assert_eq!((r1.mime.as_str(), r1.width, r1.height), ("image/png", Some(40), Some(30)));
    assert!(c.image_path(&r1.hash).unwrap().is_file());

    c.insert_scene(&NewScene { id: "s1".into(), name: "A".into(), image: Some(r1.hash.clone()), ..Default::default() })
        .unwrap();
    c.put_tokens("s1", &[json!({"id": "t1"})]).unwrap();
    c.set_fog_size("s1", 40, 30).unwrap();
    c.put_fog_tiles("s1", &[FogTile { tx: 0, ty: 0, alpha: (0..1200).map(|i| i as u8).collect() }]).unwrap();
    c.duplicate_scene("s1", "s2", "A (copie)", 2.0).unwrap();
    let s2 = c.get_scene("s2").unwrap();
    assert_eq!(s2.tokens.len(), 1);
    assert_eq!(c.fog_state("s2").unwrap(), c.fog_state("s1").unwrap());

    let orphan = c.add_image(&map_png(5, 5)).unwrap();
    assert_eq!(c.gc_images().unwrap(), 1);
    assert!(!c.root().join(&orphan.path).exists());
    assert!(c.image_path(&r1.hash).unwrap().is_file());
}

fn sample_backup() -> Value {
    let map = map_png(2560, 1440);
    let thumb = map_png(32, 18);
    let jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4];
    // brouillard v1.4 : PNG RGBA du masque 2048×1152, bande gauche révélée
    let (fw, fh) = fog::mask_size(2560, 1440);
    let fog_alpha: Vec<u8> = (0..fw * fh).map(|i| if i % fw < 300 { 255 } else { 0 }).collect();
    let fog_png = fog::encode_png_alpha(fw, fh, &fog_alpha).unwrap();
    json!({
        "format": "regie-du-mj/backup",
        "version": 1,
        "exportedAt": "2026-12-01T20:00:00.000Z",
        "decks": [{"id": "deck_a", "name": "Acte I", "order": 1}],
        "scenes": [
            {
                "id": "scene_1", "kind": "battlemap", "name": "Auberge", "deckId": "deck_a", "order": 1,
                "grid": {"cellPx": 64, "offsetX": 0, "offsetY": 0, "showToPlayers": false, "snap": true,
                         "color": "#8fb3ff", "opacity": 0.55, "width": 1, "subdiv": 1},
                "tokens": [
                    {"id": "t_1", "label": "Gobelin", "type": "pnj", "initiative": 12, "color": "#c0392b",
                     "imageRef": "tok_1", "sizeCells": 1, "visibleToPlayers": true, "hpMax": 7, "hp": 4,
                     "hpShare": "off", "pos": {"x": 100, "y": 200}, "conditions": ["renversé"]},
                    {"id": "t_2", "label": "Aldric", "type": "pj", "pos": {"x": 10, "y": 20}, "sheetId": "sh_1"},
                    {"id": "t_2", "label": "doublon"}
                ],
                "combat": {"on": true, "showPlayers": false, "turnId": "t_1", "round": 3},
                "playerFrame": {"x": 0, "y": 0, "w": 1920, "h": 1080},
                "notes": [{"id": "note_1", "title": "Aubergiste", "body": "Sait où est la crypte."}],
                "image": data_url("image/png", &map),
                "thumb": data_url("image/png", &thumb),
                "fog": data_url("image/png", &fog_png)
            },
            {
                "id": "scene_2", "name": "Forêt", "deckId": "deck_disparu", "order": 2,
                "tokens": [], "notes": [], "image": data_url("image/jpeg", &jpeg), "thumb": null, "fog": null
            },
            {
                "id": "scene_3", "name": "Brouillard cassé", "deckId": null, "order": 3,
                "image": data_url("image/png", &map), "fog": "data:image/png;base64,AAAA"
            }
        ],
        "tokenLibrary": [
            {"id": "tok_1", "name": "Gobelin", "image": data_url("image/png", &thumb), "thumb": data_url("image/png", &thumb)}
        ],
        "templates": [
            {"id": "tpl_1", "name": "Gobelin", "color": "#2e7d32", "type": "pnj", "initiative": 12,
             "def": 14, "atk": "+2", "dm": "1d6", "sizeCells": 1, "hpMax": 7, "hpShare": "off",
             "conditions": [], "imageRef": "tok_1"}
        ],
        "sheets": [{"id": "sh_1", "edition": "cof2", "name": "Aldric", "level": 3}]
    })
}

#[test]
fn import_v14_backup() {
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("Import.regie");
    let json = serde_json::to_vec(&sample_backup()).unwrap();
    let rep = import_backup(&json[..], &dest, "Import").unwrap();

    assert_eq!((rep.decks, rep.scenes, rep.tokens, rep.notes), (1, 3, 2, 1));
    assert_eq!((rep.fog_masks, rep.library_tokens, rep.templates, rep.sheets), (1, 1, 1, 1));
    assert_eq!(rep.images, 3, "carte PNG partagée entre 2 scènes + vignette + JPEG");
    assert_eq!(rep.warnings.len(), 3, "{:#?}", rep.warnings); // doublon, deck disparu, fog cassé
    assert!(!dir.path().join("Import.regie.import-partiel").exists());

    let c = Campaign::open(&dest).unwrap();
    let s1 = c.get_scene("scene_1").unwrap();
    assert_eq!(s1.summary.deck_id.as_deref(), Some("deck_a"));
    assert_eq!(s1.tokens[0]["conditions"], json!(["renversé"]));
    assert_eq!(s1.tokens[1]["sheetId"], json!("sh_1"));
    assert_eq!(s1.combat.as_ref().unwrap()["round"], json!(3));
    assert_eq!((s1.fog_w, s1.fog_h), (Some(2048), Some(1152)));

    // le masque relu est identique à celui de la sauvegarde
    let (fw, fh, alpha) = fog::decode_png_alpha(&c.fog_png("scene_1").unwrap()).unwrap();
    assert_eq!((fw, fh), (2048, 1152));
    assert!(alpha.iter().enumerate().all(|(i, &a)| a == if i as u32 % fw < 300 { 255 } else { 0 }));
    // bande révélée : 2 colonnes de tuiles concernées, les tuiles vides ne sont pas stockées
    let st = c.fog_state("scene_1").unwrap();
    assert_eq!(st.tiles.len(), 2 * 5);

    let s2 = c.get_scene("scene_2").unwrap();
    assert_eq!(s2.summary.deck_id, None);
    assert_eq!(c.image(s2.summary.image.as_ref().unwrap()).unwrap().mime, "image/jpeg");
    assert_eq!((s2.fog_w, s2.fog_h), (None, None)); // JPEG : taille inconnue, fixée par la régie

    // brouillard illisible : taille déduite de la carte, tout caché
    let st3 = c.fog_state("scene_3").unwrap();
    assert_eq!((st3.w, st3.h, st3.base, st3.tiles.len()), (2048, 1152, 0, 0));

    assert_eq!(c.list_templates().unwrap()[0]["atk"], json!("+2"));
    assert_eq!(c.get_sheet("sh_1").unwrap()["level"], json!(3));
    assert_eq!(c.list_library().unwrap()[0].id, "tok_1");
}

#[test]
fn import_refuses_bad_files_without_leftovers() {
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("x");
    let bad = serde_json::to_vec(&json!({"format": "autre", "scenes": []})).unwrap();
    assert!(matches!(import_backup(&bad[..], &dest, "x"), Err(Error::BadBackup(_))));
    assert!(import_backup(&b"{ pas du json"[..], &dest, "x").is_err());
    let mut b = sample_backup();
    b["scenes"][0]["deckId"] = json!(42); // type faux : le JSON ne se lit pas
    assert!(import_backup(&serde_json::to_vec(&b).unwrap()[..], &dest, "x").is_err());
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
}
