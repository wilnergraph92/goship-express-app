// Mesure de l'usage (App Intelligence, Phase C) : les règles, sans téléphone ni réseau.
//
// Ce fichier n'importe rien : il se charge tel quel dans essais/essai-logique.mjs. Le
// branchement sur le téléphone (stockage, premier plan, envoi) est dans lib/usage.js.
//
// Le contrat est celui de la base (enregistrer_evenements_app,
// outils/supabase-app-intelligence.sql du dépôt du site, conception :
// docs/app-intelligence/CONCEPTION.md §5 et §6) : la base revérifie tout et ignore ce
// qu'elle ne reconnaît pas. Les règles d'ici ne font que n'envoyer que le nécessaire —
// jamais un texte libre, jamais le contenu d'un écran.

// Une session commence au démarrage, ou au retour après plus de 30 minutes en
// arrière-plan ; une ouverture n'est comptée qu'une fois toutes les 30 secondes.
export const SESSION_MS = 30 * 60 * 1000;
export const OUVERTURE_MS = 30 * 1000;
// La base refuse un événement de plus de 7 jours : on ne garde pas plus vieux (un peu moins,
// pour qu'un événement envoyé à la limite ne soit pas refusé en route)
export const GARDE_MS = 7 * 24 * 3600 * 1000 - 10 * 60 * 1000;
// Au plus 50 événements en attente, et 50 par lot (limite de la base)
export const FILE_MAX = 50;
export const LOT_MAX = 50;
// Un même événement, avec les mêmes propriétés, n'est pas noté deux fois en 30 secondes
// (écran qui se redessine, onglet revisité) : la base n'en a pas besoin, et une boucle ne
// peut pas user le plafond d'une installation.
export const DOUBLON_MS = 30 * 1000;
// Une connexion Google sur un compte créé il y a moins de 10 minutes est une inscription
export const NOUVEAU_COMPTE_MS = 10 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Les événements et leurs propriétés permises : la copie de app_proprietes_permises (base).
// 'booleen', 'uuid', 'type' (un type de notification : des lettres et des _), ou une liste.
export const CATALOGUE = {
  app_opened: { froid: 'booleen' },
  session_started: {},
  registration_started: { methode: ['email', 'google'] },
  registration_completed: { methode: ['email', 'google'] },
  login_completed: { methode: ['email', 'google'] },
  prealert_created: { prealerte_id: 'uuid' },
  tracking_viewed: { ecran: ['colis', 'suivi'] },
  invoice_viewed: { ecran: ['liste', 'detail'] },
  scanner_opened: {},
  notification_opened: { type: 'type' },
};

// Sans compte, la base n'accepte que ceux-ci (elle ignore les autres)
export const ANONYMES = ['app_opened', 'session_started', 'registration_started'];

// Ne garde que les propriétés permises, avec une valeur permise ; null si l'événement est inconnu
export function proprietesPermises(nom, proprietes) {
  const permis = CATALOGUE[nom];
  if (!permis) return null;
  const sortie = {};
  const p = proprietes && typeof proprietes === 'object' ? proprietes : {};
  Object.keys(permis).forEach((cle) => {
    const regle = permis[cle];
    const v = p[cle];
    if (v === undefined || v === null) return;
    if (regle === 'booleen' && typeof v === 'boolean') sortie[cle] = v;
    else if (regle === 'uuid' && typeof v === 'string' && UUID.test(v)) sortie[cle] = v.toLowerCase();
    else if (regle === 'type' && typeof v === 'string' && /^[a-z][a-z0-9_]{0,59}$/.test(v)) sortie[cle] = v;
    else if (Array.isArray(regle) && regle.indexOf(v) >= 0) sortie[cle] = v;
  });
  return sortie;
}

// Un UUID v4 tiré au hasard (numéro d'installation, identifiant d'un événement)
export function uuid() {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const octets = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(octets);
  else for (let i = 0; i < 16; i += 1) octets[i] = Math.floor(Math.random() * 256);
  octets[6] = (octets[6] & 0x0f) | 0x40;
  octets[8] = (octets[8] & 0x3f) | 0x80;
  const h = Array.from(octets, (o) => o.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function uuidValide(v) {
  return typeof v === 'string' && UUID.test(v);
}

// La plateforme déclarée à la base. La version navigateur de l'application ne sert qu'aux
// essais : elle ne mesure que sur la base d'essai, sous « web » ; jamais en production.
export function plateforme(os, environnement) {
  if (os === 'android' || os === 'ios') return os;
  if (os === 'web' && environnement === 'essai') return 'web';
  return null;
}

// Un événement en attente : { id, nom, survenu_le, proprietes, compte }. « compte » est
// le compte connecté quand il a été noté (null : sans compte) ; il ne part jamais à la
// base, il sert à n'envoyer un événement qu'avec la session qui l'a vu naître.
export function evenementValide(e, maintenant) {
  if (!e || typeof e !== 'object') return false;
  if (!uuidValide(e.id) || !CATALOGUE[e.nom]) return false;
  const t = Date.parse(e.survenu_le);
  if (!Number.isFinite(t) || maintenant - t > GARDE_MS || t - maintenant > 5 * 60 * 1000) return false;
  return e.compte === null || uuidValide(e.compte);
}

// La file relue du stockage : sans les entrées abîmées ou trop vieilles, 50 au plus (les plus récentes)
export function nettoyerFile(file, maintenant) {
  const propre = (Array.isArray(file) ? file : []).filter((e) => evenementValide(e, maintenant));
  return propre.slice(-FILE_MAX);
}

// Ce qui part maintenant, pour la session en cours (compte, ou null sans compte) :
// les événements notés par ce même compte (50 au plus, les plus anciens d'abord).
// Ceux d'un autre compte, ou d'avant la connexion, ne partent pas avec cette session :
// la base les rattacherait au mauvais compte. Ils sont jetés : un événement perdu ne
// se devine pas (CONCEPTION §3.2).
export function lotPour(file, compte) {
  const miens = file.filter((e) => e.compte === compte);
  const lot = miens.slice(0, LOT_MAX);
  return { lot, reste: miens.slice(LOT_MAX), jetes: file.length - miens.length };
}

// Le lot tel que la base l'attend (rien d'autre : pas de compte, pas de texte libre)
export function corpsDuLot(installationId, plat, version, lot) {
  return {
    installation_id: installationId,
    plateforme: plat,
    version_app: String(version || '').slice(0, 20),
    evenements: lot.map((e) => ({ id: e.id, nom: e.nom, survenu_le: e.survenu_le, proprietes: e.proprietes || {} })),
  };
}

// Que faire du lot après la réponse de la base, d'après l'erreur classée par lib/erreurs.js
// ({ type, code }) ou son code brut :
//   'envoye'        reçu (même en partie ignoré) : retiré de la file
//   'garder'        réseau coupé, délai, serveur indisponible : on réessaiera
//   'absente'       la base n'a pas encore la fonction (migration pas en production) :
//                   on jette et on n'envoie plus rien jusqu'au prochain lancement
//   'installation'  le numéro d'installation est connu sous une autre plateforme : on en
//                   tire un nouveau et on jette le lot
//   'jeter'         tout autre refus (lot illisible, trop grand…) : réessayer ne changerait rien
export function issueEnvoi(erreur, codeBrut) {
  if (!erreur) return 'envoye';
  if (codeBrut === 'PGRST202' || codeBrut === '42883') return 'absente';
  const c = erreur.code || '';
  if (c === 'INSTALLATION_PLATFORM_MISMATCH') return 'installation';
  if (erreur.type === 'reseau' || erreur.type === 'delai' || erreur.type === 'serveur') return 'garder';
  return 'jeter';
}

// Le même événement (nom et propriétés) noté il y a moins de 30 secondes ?
export function cleDoublon(nom, proprietes) {
  return nom + ' ' + JSON.stringify(proprietes || {});
}
export function estDoublon(derniers, cle, maintenant) {
  const t = derniers[cle];
  return typeof t === 'number' && maintenant - t < DOUBLON_MS;
}

// Retour au premier plan : une nouvelle session après plus de 30 minutes dehors
export function nouvelleSession(quitteLe, maintenant) {
  return !quitteLe || maintenant - quitteLe > SESSION_MS;
}

// Une ouverture à compter (au plus une toutes les 30 secondes)
export function ouvertureACompter(derniereOuverture, maintenant) {
  return !derniereOuverture || maintenant - derniereOuverture >= OUVERTURE_MS;
}

// Après « Continuer avec Google » : un compte tout neuf est une inscription, un ancien une connexion
export function evenementGoogle(creeLe, maintenant) {
  const t = Date.parse(creeLe || '');
  return Number.isFinite(t) && maintenant - t < NOUVEAU_COMPTE_MS ? 'registration_completed' : 'login_completed';
}
