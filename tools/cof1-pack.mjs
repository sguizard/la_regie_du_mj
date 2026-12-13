#!/usr/bin/env node
// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// ===== Génère le pack de règles COF1 à partir d'un dossier « fiche_persos_CO » =====
//
// Les données de jeu (races, profils, Voies, capacités, dieux, équipement) sont
// sous droits Black Book Éditions : elles ne sont PAS dans ce dépôt. Ce script
// lit celles de votre copie locale et écrit un JSON que la régie importe.
// Le fichier produit est pour votre usage personnel : ne le publiez pas.
//
// Usage : node tools/cof1-pack.mjs <dossier fiche_persos_CO> [sortie.json] [--objets objets.json]
//         (sortie par défaut : cof1-regles.json dans le dossier courant)
//   --objets : catalogue complémentaire { format:'regie-du-mj/cof1-objets', version:1,
//              prix: { <id d'arme/armure/bouclier>: '3 pa' }, objets: [{ id, nom, categorie, prix, note }] }
//              (matériel, montures… et prix), lui aussi tiré de votre livre, hors dépôt.

import { writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PACK_FORMAT, PACK_VERSION, validatePack } from '../js/model/cof1-pack.js';

const args = process.argv.slice(2);
const iObj = args.indexOf('--objets');
const objetsFile = iObj >= 0 ? args.splice(iObj, 2)[1] : null;
const [dir, out = 'cof1-regles.json'] = args;
if (!dir) {
  console.error('Usage : node tools/cof1-pack.mjs <dossier fiche_persos_CO> [sortie.json]');
  process.exit(2);
}
const data = (f) => import(pathToFileURL(join(resolve(dir), 'src', 'data', f)).href);

const [{ LISTE_RACES }, { LISTE_PROFILS }, { LISTE_DIEUX }, { ARMES, ARMURES, BOUCLIERS }] = await Promise.all([
  data('races.js'), data('profils/index.js'), data('dieux.js'), data('equipment.js'),
]);

// JSON.parse(JSON.stringify()) : ne garde que les données (pas de fonctions).
const pack = JSON.parse(JSON.stringify({
  format: PACK_FORMAT,
  version: PACK_VERSION,
  genereLe: new Date().toISOString(),
  races: LISTE_RACES,
  profils: LISTE_PROFILS,
  dieux: LISTE_DIEUX,
  equipement: { armes: ARMES, armures: ARMURES, boucliers: BOUCLIERS },
}));

if (objetsFile) {
  const extra = JSON.parse(await readFile(objetsFile, 'utf8'));
  if (extra?.format !== 'regie-du-mj/cof1-objets') {
    console.error(`${objetsFile} : format inattendu (attendu regie-du-mj/cof1-objets).`);
    process.exit(1);
  }
  const prix = extra.prix || {};
  for (const list of Object.values(pack.equipement)) for (const it of list) if (prix[it.id]) it.prix = prix[it.id];
  pack.objets = Array.isArray(extra.objets) ? extra.objets : [];
}

const { ok, erreurs } = validatePack(pack);
if (!ok) {
  console.error('Pack invalide :\n- ' + erreurs.join('\n- '));
  process.exit(1);
}
await writeFile(out, JSON.stringify(pack));
const nbCap = pack.profils.reduce((n, p) => n + p.voies.reduce((m, v) => m + v.capacites.length, 0), 0);
const nbObj = Object.values(pack.equipement).reduce((n, l) => n + l.length, 0) + (pack.objets?.length ?? 0);
console.log(`${out} : ${pack.races.length} races, ${pack.profils.length} profils, ${nbCap} capacités, ${pack.dieux.length} dieux, ${nbObj} objets.`);
