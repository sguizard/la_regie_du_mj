// La Régie du MJ — Copyright (C) 2026 Sébastien Guizard — GPL-3.0-or-later
// @ts-check
// ===== Moteur de règles COF 1re édition (fiches de personnage) =====
//
// Porté de l'outil local « fiche_persos_CO » de Seb : fonctions pures, sans DOM.
// On ne stocke que les SAISIES du joueur (carac. de base, race, profil, jets de
// Dé de vie, capacités prises…) ; tout le reste est recalculé ici.
//
// Aucune donnée de jeu dans ce fichier : les races, profils, Voies et capacités
// (texte et noms sous droits Black Book Éditions) viennent d'un « pack de règles »
// JSON importé localement par l'utilisateur. Le moteur ne lit que les champs
// numériques de ce pack (mods raciaux, Dé de vie, carac. de magie, effets).

/** @typedef {'FOR'|'DEX'|'CON'|'INT'|'SAG'|'CHA'} Carac */
/** @typedef {Record<Carac, number>} Caracs */

/**
 * Effet numérique toujours actif d'une capacité ou d'une race.
 * - `valeur` fixe, ou `paliers` (PV : { "1": 3, "3": 3 } selon le rang max dans la Voie),
 *   ou `parRang` (N × rang max possédé dans la Voie) ;
 * - `modCarac` ajoute le Mod. de cette carac. (recalculé).
 * @typedef {object} Effet
 * @property {'initiative'|'pv'|'def'|'caracValeur'|'attaqueContact'|'attaqueDistance'|'attaqueMagique'} type
 * @property {number} [valeur]
 * @property {Record<string, number>} [paliers]
 * @property {number} [parRang]
 * @property {Carac} [carac]
 * @property {Carac} [modCarac]
 */

/**
 * @typedef {object} Capacite
 * @property {number} rang
 * @property {string} [nom]
 * @property {string} [texte]
 * @property {boolean} [limitee]
 * @property {boolean} [sort]
 * @property {boolean} [autonome]  prise sans les rangs inférieurs
 * @property {Effet[]} [effets]
 */
/** @typedef {{ id: string, nom?: string, note?: string|null, capacites: Capacite[] }} Voie */
/**
 * @typedef {object} Profil
 * @property {string} id
 * @property {string} [nom]
 * @property {number} deVie
 * @property {Carac|null} [caracMagie]
 * @property {Voie[]} voies
 */
/**
 * @typedef {object} Race
 * @property {string} id
 * @property {string} [nom]
 * @property {Partial<Caracs>} mods
 * @property {{ nom?: string, texte?: string, effets?: Effet[] }} [capaciteRaciale]
 */

/** @typedef {'niv1'|'progression'|'racial'|'externe'|'mj'} SourceCapacite */
/** @typedef {{ voieId: string, rang: number, source: SourceCapacite, niveauPris?: number }} CapacitePrise */
/** @typedef {{ niveau: number, deVieJet: number, capacitesAjoutees: { voieId: string, rang: number }[], note?: string }} Palier */
/** @typedef {{ defBonus?: number }} Protection */
/** @typedef {{ nom?: string, des: string, carac: 'FOR'|'DEX', finesse?: boolean, bonusAtt?: number, bonusDM?: number }} Arme */

/**
 * Saisies d'un personnage COF1.
 * @typedef {object} Perso
 * @property {number} niveau
 * @property {Partial<Caracs>} caracBase   AVANT mods raciaux
 * @property {Partial<Caracs>} [caracAjust] ajustements ponctuels du MJ
 * @property {CapacitePrise[]} [capacites]
 * @property {Palier[]} [progression]      niveaux 2..N
 * @property {Protection} [armure]
 * @property {Protection} [bouclier]
 * @property {number} [defDivers]
 * @property {number|null} [pvMaxOverride]
 */

/**
 * Contexte de calcul : le personnage et les données de jeu qui le concernent.
 * @typedef {object} Ctx
 * @property {Perso} perso
 * @property {Race|null} [race]
 * @property {Profil|null} [profil]
 * @property {Voie[]} [voiesExternes]  Voies d'autres profils débloquées (gnome, Touche à tout…)
 */

/** @type {Carac[]} */
export const CARACS = ['FOR', 'DEX', 'CON', 'INT', 'SAG', 'CHA'];

// ---------------------------------------------------------------- Mod.
// Table du livre (p.15) : 1-3 → −4, 4-5 → −3, 6-7 → −2 … 20-21 → +5.
// Ce n'est PAS floor((v−10)/2), qui donne −5 pour 1.
/** @param {number} valeur */
export function mod(valeur) {
  const v = Math.round(valeur);
  if (v <= 3) return -4;
  return Math.floor((v - 10) / 2);
}

// ---------------------------------------------------------------- effets
/** @param {Ctx} ctx @param {string} voieId */
function rangMaxDansVoie(ctx, voieId) {
  return (ctx.perso.capacites ?? [])
    .filter((c) => c.voieId === voieId)
    .reduce((m, c) => Math.max(m, c.rang), 0);
}

/** Définition (dans les données) d'une capacité prise. @param {Ctx} ctx @param {CapacitePrise} c */
function definition(ctx, c) {
  const voies = [...(ctx.profil?.voies ?? []), ...(ctx.voiesExternes ?? [])];
  return voies.find((v) => v.id === c.voieId)?.capacites.find((x) => x.rang === c.rang) ?? null;
}

/**
 * Effets toujours actifs, résolus en valeurs simples.
 * @param {Ctx} ctx
 * @returns {Effet[]}
 */
export function effetsActifs(ctx) {
  /** @type {Effet[]} */
  const out = [];
  for (const c of ctx.perso.capacites ?? []) {
    for (const e of definition(ctx, c)?.effets ?? []) {
      if (e.type === 'pv' && e.paliers) {
        const rmax = rangMaxDansVoie(ctx, c.voieId);
        let somme = 0;
        for (const [seuil, val] of Object.entries(e.paliers)) if (rmax >= Number(seuil)) somme += val;
        if (somme) out.push({ type: 'pv', valeur: somme });
      } else if (e.parRang != null) {
        const rmax = rangMaxDansVoie(ctx, c.voieId);
        if (rmax) out.push({ type: e.type, valeur: e.parRang * rmax });
      } else {
        out.push(e);
      }
    }
  }
  for (const e of ctx.race?.capaciteRaciale?.effets ?? []) out.push(e);
  return out;
}

/** @param {Ctx} ctx @param {Effet['type']} type @param {(e: Effet) => boolean} [filtre] @returns {number} */
function sommeEffets(ctx, type, filtre = () => true) {
  // `modCarac` n'est jamais utilisé sur un effet `caracValeur` : pas de récursion.
  return effetsActifs(ctx)
    .filter((e) => e.type === type && filtre(e))
    .reduce((/** @type {number} */ s, e) => s + (e.valeur ?? 0) + (e.modCarac ? mod(caracFinale(ctx, e.modCarac)) : 0), 0);
}

// ---------------------------------------------------------------- valeurs dérivées
/** Base + mods raciaux + effets + ajustement MJ. @param {Ctx} ctx @param {Carac} carac @returns {number} */
export function caracFinale(ctx, carac) {
  const { perso, race } = ctx;
  return (perso.caracBase[carac] ?? 10)
    + (race?.mods?.[carac] ?? 0)
    + sommeEffets(ctx, 'caracValeur', (e) => e.carac === carac)
    + (perso.caracAjust?.[carac] ?? 0);
}

/** @param {Ctx} ctx @returns {Caracs} */
export function modsFinaux(ctx) {
  return /** @type {Caracs} */ (Object.fromEntries(CARACS.map((c) => [c, mod(caracFinale(ctx, c))])));
}

/** DEF = 10 + Mod. DEX + armure + bouclier + divers + effets. @param {Ctx} ctx */
export function defense(ctx) {
  const modDex = mod(caracFinale(ctx, 'DEX'));
  const armure = ctx.perso.armure?.defBonus ?? 0;
  const bouclier = ctx.perso.bouclier?.defBonus ?? 0;
  const divers = ctx.perso.defDivers ?? 0;
  const effets = sommeEffets(ctx, 'def');
  return { total: 10 + modDex + armure + bouclier + divers + effets, modDex, armure, bouclier, divers, effets };
}

/** Initiative = valeur de DEX (pas le Mod.) + effets. @param {Ctx} ctx */
export const initiative = (ctx) => caracFinale(ctx, 'DEX') + sommeEffets(ctx, 'initiative');

/** @param {Ctx} ctx */
export const attaqueContact = (ctx) =>
  ctx.perso.niveau + mod(caracFinale(ctx, 'FOR')) + sommeEffets(ctx, 'attaqueContact');
/** @param {Ctx} ctx */
export const attaqueDistance = (ctx) =>
  ctx.perso.niveau + mod(caracFinale(ctx, 'DEX')) + sommeEffets(ctx, 'attaqueDistance');
/** null si le profil n'a pas de carac. de magie. @param {Ctx} ctx */
export function attaqueMagique(ctx) {
  const cm = ctx.profil?.caracMagie;
  if (!cm) return null;
  return ctx.perso.niveau + mod(caracFinale(ctx, cm)) + sommeEffets(ctx, 'attaqueMagique');
}

/**
 * PV max = Dé de vie max (niv. 1) + jets des niveaux 2..N + niveau × Mod. CON + effets.
 * `pvMaxOverride` (saisie du MJ) l'emporte s'il est renseigné.
 * @param {Ctx} ctx
 */
export function pvMax(ctx) {
  const deVie1 = ctx.profil?.deVie ?? 0;
  const jets = (ctx.perso.progression ?? [])
    .filter((p) => p.niveau >= 2 && p.niveau <= ctx.perso.niveau)
    .reduce((s, p) => s + (p.deVieJet ?? 0), 0);
  const bonusCon = ctx.perso.niveau * mod(caracFinale(ctx, 'CON'));
  const effets = sommeEffets(ctx, 'pv');
  const calcule = deVie1 + jets + bonusCon + effets;
  const force = ctx.perso.pvMaxOverride != null;
  return { total: force ? /** @type {number} */ (ctx.perso.pvMaxOverride) : calcule, deVie1, jets, bonusCon, effets, calcule, force };
}

/**
 * Score d'attaque et DM d'une arme. Mod. de FOR aux DM au contact seulement.
 * `finesse` : l'attaque utilise le score à distance, les DM restent pilotés par `carac`.
 * @param {Ctx} ctx @param {Arme} arme
 */
export function scoreArme(ctx, arme) {
  const base = arme.carac === 'DEX' || arme.finesse ? attaqueDistance(ctx) : attaqueContact(ctx);
  const score = base + (arme.bonusAtt ?? 0);
  const bonusDM = (arme.carac === 'FOR' ? mod(caracFinale(ctx, 'FOR')) : 0) + (arme.bonusDM ?? 0);
  const dm = bonusDM > 0 ? `${arme.des} +${bonusDM}` : bonusDM < 0 ? `${arme.des} ${bonusDM}` : arme.des;
  return { score, dm };
}

// ---------------------------------------------------------------- points de capacité
/** Rangs 1-2 : 1 point ; rangs 3-5 : 2 points. @param {number} rang */
export const coutCapacite = (rang) => (rang <= 2 ? 1 : 2);
/** 2 points par niveau après le 1er (les 2 rangs 1 du niveau 1 sont gratuits). @param {number} niveau */
export const budgetPoints = (niveau) => 2 * (niveau - 1);

/** @param {Perso} perso */
export function pointsDepenses(perso) {
  return (perso.capacites ?? [])
    .filter((c) => c.source === 'progression' || c.source === 'mj')
    .reduce((s, c) => s + coutCapacite(c.rang), 0);
}
/** Négatif = dépassement (alerte, non bloquant). @param {Perso} perso */
export const pointsRestants = (perso) => budgetPoints(perso.niveau) - pointsDepenses(perso);

/** @param {Perso} perso @param {string} voieId @param {number} rang */
export const possede = (perso, voieId, rang) =>
  (perso.capacites ?? []).some((c) => c.voieId === voieId && c.rang === rang);

/**
 * Voies sélectionnables : celles du profil + les Voies externes débloquées par
 * une capacité raciale ou externe déjà possédée.
 * @param {Ctx} ctx
 * @returns {(Voie & { externe?: boolean })[]}
 */
export function voiesDisponibles(ctx) {
  const debloquees = new Set((ctx.perso.capacites ?? [])
    .filter((c) => c.source === 'racial' || c.source === 'externe')
    .map((c) => c.voieId));
  const ext = (ctx.voiesExternes ?? []).filter((v) => debloquees.has(v.id)).map((v) => ({ ...v, externe: true }));
  return [...(ctx.profil?.voies ?? []), ...ext];
}

/**
 * Le personnage peut-il prendre cette capacité ?
 * @param {Ctx} ctx @param {string} voieId @param {number} rang
 * @param {{ gratuit?: boolean }} [opts] gratuit : rangs 1 de création, capacité raciale
 * @returns {{ ok: boolean, raisons: string[] }}
 */
export function peutPrendre(ctx, voieId, rang, opts = {}) {
  /** @type {string[]} */
  const raisons = [];
  const { perso } = ctx;
  const voie = voiesDisponibles(ctx).find((v) => v.id === voieId);
  const def = voie?.capacites.find((c) => c.rang === rang);

  if (!voie) raisons.push('Voie non disponible pour ce personnage.');
  if (rang > perso.niveau) raisons.push(`Capacité de rang ${rang} impossible avant le niveau ${rang}.`);
  if (!def?.autonome) {
    for (let r = 1; r < rang; r++) {
      if (!possede(perso, voieId, r)) { raisons.push(`Il faut d'abord la capacité de rang ${r} de cette Voie.`); break; }
    }
  }
  if (possede(perso, voieId, rang)) raisons.push('Capacité déjà possédée.');
  if (!opts.gratuit && pointsRestants(perso) < coutCapacite(rang)) {
    raisons.push(`Points de capacité insuffisants (coût ${coutCapacite(rang)}).`);
  }
  return { ok: raisons.length === 0, raisons };
}

// ---------------------------------------------------------------- création
/** @param {() => number} rng nombre dans [0, 1[ @param {number} faces */
const de = (rng, faces) => 1 + Math.floor(rng() * faces);

/** Valide une saisie manuelle : six entiers de 1 à 21. @param {Partial<Record<string, unknown>>} obj */
export function caracsManuelles(obj) {
  /** @type {string[]} */
  const erreurs = [];
  for (const c of CARACS) {
    const v = obj?.[c];
    if (!Number.isInteger(v) || /** @type {number} */ (v) < 1 || /** @type {number} */ (v) > 21) {
      erreurs.push(`${c} doit être un entier de 1 à 21.`);
    }
  }
  return erreurs.length ? { ok: false, erreurs } : { ok: true, erreurs };
}

/** 4d6, on garde les 3 meilleurs. @param {() => number} [rng] */
export function lancer4d6(rng = Math.random) {
  const des = [de(rng, 6), de(rng, 6), de(rng, 6), de(rng, 6)];
  const gardes = [...des].sort((a, b) => b - a).slice(0, 3);
  return { des, gardes, total: gardes.reduce((a, b) => a + b, 0) };
}
/** Six tirages 4d6 à répartir. @param {() => number} [rng] */
export const tirage6 = (rng = Math.random) => Array.from({ length: 6 }, () => lancer4d6(rng));

/** Répartition : Mod. de 0 à +4, total 6. @param {Partial<Record<string, unknown>>} mods */
export function repartitionValide(mods) {
  /** @type {string[]} */
  const erreurs = [];
  let somme = 0;
  for (const c of CARACS) {
    const m = mods?.[c];
    if (!Number.isInteger(m) || /** @type {number} */ (m) < 0 || /** @type {number} */ (m) > 4) {
      erreurs.push(`${c} : le Mod. doit être entre 0 et +4.`);
    } else somme += /** @type {number} */ (m);
  }
  if (erreurs.length === 0 && somme !== 6) erreurs.push(`Le total des Mod. doit être 6 (actuel : ${somme}).`);
  return { ok: erreurs.length === 0, erreurs };
}

/** Valeur paire la plus basse de chaque Mod. de la répartition. */
const TRANCHE = /** @type {Record<number, number>} */ ({ 0: 10, 1: 12, 2: 14, 3: 16, 4: 18 });

/**
 * Valeurs proposées pour une répartition : base paire, puis 3 carac. passent en
 * impair (+1), en priorité celles de plus haut Mod. ; jamais au-delà de 18.
 * @param {Record<Carac, number>} mods
 * @returns {Caracs}
 */
export function valeursDepuisRepartition(mods) {
  const eligibles = CARACS
    .filter((c) => (TRANCHE[mods[c]] ?? 10) < 18)
    .sort((a, b) => (mods[b] - mods[a]) || CARACS.indexOf(a) - CARACS.indexOf(b));
  const impaires = new Set(eligibles.slice(0, 3));
  return /** @type {Caracs} */ (Object.fromEntries(CARACS.map((c) => {
    const base = TRANCHE[mods[c]] ?? 10;
    return [c, impaires.has(c) ? base + 1 : base];
  })));
}

// ---------------------------------------------------------------- progression
/** @template T @param {T} o @returns {T} */
const clone = (o) => JSON.parse(JSON.stringify(o));

/** Jet de Dé de vie. @param {number} deVie @param {() => number} [rng] */
export const lancerDeVie = (deVie, rng = Math.random) => de(rng, deVie);

/**
 * Passe au niveau suivant (copie). Les capacités s'ajoutent ensuite avec
 * `ajouteCapaciteProgression`.
 * @param {Perso} perso @param {{ deVieJet?: number, note?: string }} [opts]
 * @returns {Perso}
 */
export function monterNiveau(perso, { deVieJet, note } = {}) {
  const p = clone(perso);
  p.niveau += 1;
  p.progression = [...(p.progression ?? []), { niveau: p.niveau, deVieJet: deVieJet ?? 0, capacitesAjoutees: [], note: note ?? '' }];
  return p;
}

/** @param {Perso} perso @param {{ voieId: string, rang: number }} cap @returns {Perso} */
export function ajouteCapaciteProgression(perso, { voieId, rang }) {
  const p = clone(perso);
  p.capacites = [...(p.capacites ?? []), { voieId, rang, source: 'progression', niveauPris: p.niveau }];
  const dernier = p.progression?.[p.progression.length - 1];
  if (dernier) dernier.capacitesAjoutees.push({ voieId, rang });
  return p;
}

/** Retire le dernier palier et les capacités prises à ce niveau. @param {Perso} perso @returns {Perso} */
export function annulerDernierNiveau(perso) {
  const p = clone(perso);
  const entree = p.progression?.pop();
  if (!entree) return p;
  p.capacites = (p.capacites ?? []).filter((c) => !(c.niveauPris === entree.niveau && c.source === 'progression'));
  p.niveau = Math.max(1, p.niveau - 1);
  return p;
}
