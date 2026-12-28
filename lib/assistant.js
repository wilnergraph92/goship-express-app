// GoShip AI, l'assistant des clients : l'appel à la fonction Edge et les demandes d'aide.
//
// Même contrat que la fenêtre de l'assistant du site (API.assistantClient d'assets/js/api.js,
// dépôt Goship-express-site) : une question part à la fonction assistant-client avec le jeton
// de la session du client, jamais une autre clé que la clé publiable. La fonction et la base
// vérifient tout (compte, permissions, quotas, fiches approuvées) ; l'application ne décide ni
// ne calcule rien. L'application n'a que des clients connectés : le canal des visiteurs du site
// (et son anti-robot) n'est jamais utilisé ici.
//
// Les règles sans réseau (champs, bornes, lecture de la réponse) sont dans lib/assistant-regles.js.

import config from '../config';
import { supabase, DELAI_MAX_MS } from './supabase';
import { corpsDemande } from './assistant-regles';

// L'assistant se montre-t-il dans l'application ? Réglage de config.js (modules.assistant), comme
// assistantClient dans le config.js du site. Éteint : ni bouton dans l'accueil, ni ligne dans
// Compte, et l'écran le dit s'il est ouvert par un lien.
export function assistantActif() {
  return !!(config.modules && config.modules.assistant === true);
}

function erreur(code, message) {
  const e = new Error(code);
  e.code = code;
  if (message) e.detail = message;
  return e;
}

// Une question, ou une demande d'aide humaine (action « dossier »). Rend la réponse de la fonction
// telle quelle ; lance une erreur portant le code de la fonction (MODEL_UNAVAILABLE, RATE_LIMITED,
// SUPPORT_LIMIT…), « reseau » si le serveur n'a pas pu être joint.
export async function demanderAssistant(c) {
  if (!assistantActif()) throw erreur('ASSISTANT_DISABLED');
  const { data } = await supabase.auth.getSession();
  const session = data && data.session;
  if (!session || !session.access_token) throw erreur('NOT_AUTHENTICATED');

  const controle = new AbortController();
  const minuteur = setTimeout(() => controle.abort(), DELAI_MAX_MS);
  let r;
  try {
    r = await fetch(String(config.supabaseUrl).replace(/\/+$/, '') + '/functions/v1/assistant-client', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + session.access_token,
        apikey: config.supabaseKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify(corpsDemande(c)),
      signal: controle.signal,
    });
  } catch (e) {
    throw erreur('reseau');
  } finally {
    clearTimeout(minuteur);
  }
  let j = null;
  try { j = await r.json(); } catch (e) { j = null; }
  if (r.ok && j) return j;
  const e = j && j.erreur;
  throw erreur(e && /^[A-Z_]+$/.test(String(e.code)) ? e.code : 'inconnu', e && e.message ? String(e.message) : '');
}

// Mes demandes d'aide et leur statut, tel que la base le dit (mes_dossiers_support, la même lecture
// que « Mes demandes d'aide » du site). undefined : la base n'a pas encore goship-ai-client.sql
// (dépôt du site) ; l'écran n'affiche alors pas la liste.
export async function mesDossiersSupport() {
  const { data, error } = await supabase.rpc('mes_dossiers_support', {}, { get: true });
  if (error) {
    if (error.code === 'PGRST202') return undefined;
    throw erreur('inconnu');
  }
  return data || [];
}
