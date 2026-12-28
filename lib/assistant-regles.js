// GoShip AI, l'assistant des clients : les règles, sans téléphone ni réseau.
//
// Ce fichier n'importe rien : il se charge tel quel dans essais/essai-logique.mjs. L'appel à
// la fonction Edge et la lecture des demandes d'aide sont dans lib/assistant.js ; l'écran est
// app/assistant.jsx.
//
// Le contrat est celui de la fenêtre de l'assistant du site (assets/js/assistant-client.js et
// API.assistantClient d'assets/js/api.js, dépôt Goship-express-site) et de la fonction
// assistant-client (outils/goship-ai/supabase/functions/_shared/noyau.mjs) : la fonction
// revérifie chaque champ, et la base revérifie tout le reste. Rien n'est décidé ni calculé ici :
// ces règles ne font que ne pas envoyer une demande que la fonction refuserait à coup sûr, et
// lire sa réponse sans rien y ajouter.

// Les champs que la fonction accepte de l'application (un client connecté : ni « visiteur »,
// ni « verification », qui sont ceux du canal des visiteurs du site)
export const CHAMPS = ['message', 'conversation', 'langue', 'cle', 'action', 'motif', 'reference'];
export const LANGUES = ['fr', 'en', 'es', 'ht'];
// Les sujets d'une demande d'aide humaine : les mêmes que la base (support_dossiers.motif)
export const MOTIFS = ['colis', 'livraison', 'facture', 'paiement', 'compte', 'pre_alerte', 'reclamation', 'autre'];
// Les statuts d'une demande d'aide, tels que la base les rend
export const STATUTS = ['ouvert', 'pris_en_charge', 'resolu', 'ferme'];
// Les codes d'erreur que l'écran sait dire ; les autres deviennent « inconnu »
export const ERREURS = ['MODEL_UNAVAILABLE', 'RATE_LIMITED', 'ASSISTANT_DISABLED', 'MESSAGE_REQUIRED',
  'MESSAGE_TOO_LONG', 'REFERENCE_NOT_FOUND', 'INVALID_SUMMARY', 'SUPPORT_LIMIT', 'PERMISSION_DENIED',
  'NOT_AUTHENTICATED', 'reseau'];

// Bornes de la fonction (noyau.mjs) et de la fenêtre du site
export const MESSAGE_MAX = 1000;
export const REFERENCE_MAX = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLE = /^[A-Za-z0-9_-]{8,80}$/;
const REFERENCE = /^[A-Za-z0-9-]{3,60}$/;
const NUMERO_COLIS = /^GSE-\d{4,12}-(HT|DO|US)$/;

// Une clé de requête par demande : rejouée (double appui, réseau qui revient), la base rend la
// même réponse ou le même dossier, au lieu d'en ouvrir un second
export function nouvelleCle(prefixe = 'app') {
  const c = globalThis.crypto;
  const octets = new Uint8Array(12);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(octets);
  else for (let i = 0; i < 12; i += 1) octets[i] = Math.floor(Math.random() * 256);
  return prefixe + '-' + Array.from(octets, (x) => (x < 16 ? '0' : '') + x.toString(16)).join('');
}

// Le corps envoyé à la fonction : seulement les champs connus, et lisibles. Une valeur que la
// fonction refuserait (conversation illisible, langue inconnue…) n'est pas envoyée du tout.
export function corpsDemande(c = {}) {
  const sortie = { message: String(c.message == null ? '' : c.message) };
  if (typeof c.conversation === 'string' && UUID.test(c.conversation)) sortie.conversation = c.conversation;
  if (LANGUES.indexOf(c.langue) >= 0) sortie.langue = c.langue;
  if (typeof c.cle === 'string' && CLE.test(c.cle)) sortie.cle = c.cle;
  if (c.action === 'dossier') {
    sortie.action = 'dossier';
    sortie.motif = MOTIFS.indexOf(c.motif) >= 0 ? c.motif : 'autre';
    const ref = String(c.reference == null ? '' : c.reference).trim();
    if (ref) sortie.reference = ref;
  }
  return sortie;
}

// Ce que l'écran peut vérifier avant d'envoyer, avec les codes de la fonction et de la base
export function verifierQuestion(texte) {
  const t = String(texte == null ? '' : texte).trim();
  if (!t) return 'MESSAGE_REQUIRED';
  if (t.length > MESSAGE_MAX) return 'MESSAGE_TOO_LONG';
  return null;
}
export function verifierDossier({ resume, reference } = {}) {
  const r = String(resume == null ? '' : resume).trim();
  if (r.length < 5 || r.length > MESSAGE_MAX) return 'INVALID_SUMMARY';
  const ref = String(reference == null ? '' : reference).trim();
  if (ref && !REFERENCE.test(ref)) return 'REFERENCE_NOT_FOUND';
  return null;
}

// Le code d'une erreur que l'écran sait dire (sinon « inconnu »)
export function codeErreur(e) {
  const code = e && typeof e.code === 'string' ? e.code : '';
  return ERREURS.indexOf(code) >= 0 ? code : 'inconnu';
}

// La réponse de la fonction, lue sans rien y ajouter :
//   { genre, texte, titre?, choix?, numero? }
//   genre : 'reponse' (une fiche, son titre au-dessus), 'choix' (des fiches proposées : la phrase,
//   puis un bouton par fiche), 'suivi' (un numéro de colis GoShip : le bouton du suivi),
//   'aucune' (pas de réponse : « Parler à une personne » est mis en avant), 'libre' (une réponse
//   d'un modèle, ou d'une version de la fonction sans répondeur)
export function lireReponse(r) {
  const texte = r && typeof r.reponse === 'string' ? r.reponse : '';
  const rep = r && r.repondeur && typeof r.repondeur === 'object' ? r.repondeur : null;
  if (!rep || typeof rep.genre !== 'string') return { genre: 'libre', texte };
  if (rep.genre === 'reponse') {
    return { genre: 'reponse', texte, titre: typeof rep.titre === 'string' ? rep.titre : '' };
  }
  if (rep.genre === 'choix') {
    const choix = (Array.isArray(rep.choix) ? rep.choix : [])
      .filter((c) => c && typeof c.titre === 'string' && c.titre.trim())
      .slice(0, 3)
      .map((c) => ({ id: String(c.id == null ? '' : c.id), titre: c.titre }));
    // La phrase seulement (première ligne) : les fiches deviennent des boutons, pas une liste numérotée
    return { genre: 'choix', texte: texte.split('\n')[0], choix };
  }
  if (rep.genre === 'suivi') {
    const numero = String(rep.numero == null ? '' : rep.numero);
    return NUMERO_COLIS.test(numero) ? { genre: 'suivi', texte, numero } : { genre: 'libre', texte };
  }
  if (rep.genre === 'aucune') return { genre: 'aucune', texte };
  return { genre: 'libre', texte };
}

// La liste des demandes d'aide rendue par la base (mes_dossiers_support), sans ligne illisible
export function lireDossiers(liste) {
  return (Array.isArray(liste) ? liste : [])
    .filter((d) => d && typeof d.numero === 'string' && d.numero)
    .map((d) => ({
      numero: d.numero,
      motif: MOTIFS.indexOf(d.motif) >= 0 ? d.motif : 'autre',
      statut: STATUTS.indexOf(d.statut) >= 0 ? d.statut : null,
      statutBrut: String(d.statut == null ? '' : d.statut),
      cree_le: d.cree_le || null,
    }));
}
