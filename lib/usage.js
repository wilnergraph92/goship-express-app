// Mesure de l'usage de l'application (App Intelligence, Phase C).
//
// L'application envoie à la base de courts signaux d'usage — ouverture, session,
// inscription, connexion, pré-alerte créée, suivi ou factures consultés, scanner ouvert,
// notification touchée — pour que le propriétaire sache si elle rend service
// (docs/app-intelligence/ du dépôt du site). Jamais le contenu d'un écran, jamais ce que
// le client saisit, jamais un identifiant du téléphone ni publicitaire : le numéro
// d'installation est tiré au hasard au premier lancement, gardé dans le coffre-fort du
// téléphone, et une réinstallation en tire un nouveau.
//
// Ce qui ne part jamais :
//   - quand config.mesureUsage n'est pas true ;
//   - quand le client a éteint « Mesure de l'usage » (Compte) : la file est vidée ;
//   - depuis un compte de l'équipe (la base l'ignorerait de toute façon) ;
//   - depuis la version navigateur, sauf sur la base d'essai (lib/usage-regles.js, plateforme) ;
//   - un événement noté avec un autre compte que la session qui envoie.
//
// La base décide de tout le reste (enregistrer_evenements_app) : liste blanche, plafonds,
// attribution, effacement avec le compte. Une base qui n'a pas encore la fonction (migration
// pas en production) : le premier envoi le découvre, la file est jetée et plus rien ne part
// jusqu'au prochain lancement. Aucune erreur n'est jamais montrée au client : la mesure ne
// doit gêner aucun écran.

import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import config from '../config';
import { supabase } from './supabase';
import { envoyerUsage } from './api';
import { classer, journal } from './erreurs';
import {
  proprietesPermises, uuid, uuidValide, plateforme, nettoyerFile, lotPour, corpsDuLot,
  issueEnvoi, cleDoublon, estDoublon, nouvelleSession, ouvertureACompter, evenementGoogle,
} from './usage-regles';

const CLE_INSTALLATION = 'goship.usage.installation';
const CLE_FILE = 'goship.usage.file';
const CLE_CHOIX = 'goship.usage.choix'; // 'non' : le client a éteint la mesure
const DELAI_ENVOI = 2000;

const PLATEFORME = plateforme(Platform.OS, config.environnement);
const COFFRE = Platform.OS === 'ios' || Platform.OS === 'android';

// État du module (une seule mesure par application)
let file = [];
let compte = null; // compte connecté (uuid) ou null
let equipe = false;
let choix = true;
let absente = false; // la base n'a pas la fonction : plus rien jusqu'au prochain lancement
let installation = null;
let derniers = {}; // doublons récents : clé → instant
let minuteur = null;
let envoiEnCours = null;
let quitteLe = null; // passage en arrière-plan
let derniereOuverture = 0;
let demarre = false;
const abonnes = new Set();
let pret = null;

// La mesure est-elle prévue sur cette application ? (l'interrupteur de Compte n'est montré que si oui)
export function mesureDisponible() {
  return config.mesureUsage === true && !!PLATEFORME;
}

function active() {
  return mesureDisponible() && choix && !equipe && !absente;
}

async function lireInstallation() {
  let id = null;
  try {
    id = COFFRE ? await SecureStore.getItemAsync(CLE_INSTALLATION) : await AsyncStorage.getItem(CLE_INSTALLATION);
  } catch (e) { id = null; }
  if (uuidValide(id)) return id;
  return nouvelleInstallation();
}

async function nouvelleInstallation() {
  const id = uuid();
  try {
    if (COFFRE) await SecureStore.setItemAsync(CLE_INSTALLATION, id);
    else await AsyncStorage.setItem(CLE_INSTALLATION, id);
  } catch (e) { /* coffre refusé : le numéro vit le temps de ce lancement */ }
  return id;
}

async function sauverFile() {
  try {
    if (file.length) await AsyncStorage.setItem(CLE_FILE, JSON.stringify(file));
    else await AsyncStorage.removeItem(CLE_FILE);
  } catch (e) { /* la file reste en mémoire */ }
}

// Prête au premier usage : choix du client, file d'attente, session en cours
function preparer() {
  if (!pret) {
    pret = (async () => {
      try {
        choix = (await AsyncStorage.getItem(CLE_CHOIX)) !== 'non';
        const brute = await AsyncStorage.getItem(CLE_FILE);
        file = nettoyerFile(brute ? JSON.parse(brute) : [], Date.now());
      } catch (e) { file = []; }
      try {
        const { data } = await supabase.auth.getSession();
        compte = data && data.session && data.session.user ? data.session.user.id : null;
      } catch (e) { compte = null; }
      // La session change : les événements de l'ancien compte ne partiront pas avec le nouveau
      supabase.auth.onAuthStateChange((evenement, s) => {
        const avant = compte;
        compte = s && s.user ? s.user.id : null;
        if (evenement === 'SIGNED_OUT' || (avant && compte && avant !== compte)) oublier();
        else if (compte !== avant) planifier();
      });
    })();
  }
  return pret;
}

// Note un événement (sans attendre : la mesure ne retarde jamais un écran)
export function noter(nom, proprietes) {
  if (!mesureDisponible()) return;
  preparer().then(() => {
    if (!active()) return;
    const props = proprietesPermises(nom, proprietes);
    if (props === null) return;
    const maintenant = Date.now();
    const cle = cleDoublon(nom, props);
    if (estDoublon(derniers, cle, maintenant)) return;
    derniers[cle] = maintenant;
    file = nettoyerFile(file.concat([{ id: uuid(), nom, survenu_le: new Date(maintenant).toISOString(), proprietes: props, compte }]), maintenant);
    sauverFile();
    planifier();
  }).catch(() => {});
}

function planifier(delai = DELAI_ENVOI) {
  if (minuteur) clearTimeout(minuteur);
  minuteur = setTimeout(() => { minuteur = null; envoyer(); }, delai);
}

async function envoyer() {
  if (envoiEnCours) return envoiEnCours;
  envoiEnCours = (async () => {
    await preparer();
    if (!active()) return;
    file = nettoyerFile(file, Date.now());
    const { lot, reste, jetes } = lotPour(file, compte);
    if (jetes) { file = lot.concat(reste); await sauverFile(); }
    if (!lot.length) return;
    if (!installation) installation = await lireInstallation();
    const version = (Constants.expoConfig && Constants.expoConfig.version) || '';
    const { error } = await envoyerUsage(corpsDuLot(installation, PLATEFORME, version, lot));
    const issue = issueEnvoi(error ? classer(error) : null, error && error.code);
    if (issue === 'garder') return;
    if (issue === 'absente') absente = true;
    if (issue === 'installation') installation = await nouvelleInstallation();
    if (error) journal('usage', 'lot non reçu : ' + issue, error);
    const partis = new Set(lot.map((e) => e.id));
    file = file.filter((e) => !partis.has(e.id));
    if (absente) file = [];
    await sauverFile();
    if (!absente && reste.length) planifier(0);
  })().catch(() => {}).finally(() => { envoiEnCours = null; });
  return envoiEnCours;
}

// Retour au premier plan (ou démarrage) : session et ouverture, selon les règles de 30 min et 30 s
function ouverture(froid) {
  const maintenant = Date.now();
  if (froid || nouvelleSession(quitteLe, maintenant)) noter('session_started');
  if (froid || ouvertureACompter(derniereOuverture, maintenant)) {
    derniereOuverture = maintenant;
    noter('app_opened', { froid: !!froid });
  }
  quitteLe = null;
}

// Une fois, au lancement (app/_layout.jsx)
export function demarrerMesure() {
  if (demarre || !mesureDisponible()) return;
  demarre = true;
  preparer().then(() => {
    ouverture(true);
    if (Platform.OS === 'web') return;
    AppState.addEventListener('change', (etat) => {
      if (etat === 'active') ouverture(false);
      else if (etat === 'background') {
        if (!quitteLe) quitteLe = Date.now();
        // Avant que le système ne fige l'application : ce qui attend part tout de suite
        if (minuteur) { clearTimeout(minuteur); minuteur = null; }
        envoyer();
      }
    });
  }).catch(() => {});
}

// Le rôle du compte connecté, connu après le profil (lib/session.js) : l'équipe n'est pas mesurée
export function definirEquipe(oui) {
  equipe = !!oui;
  if (equipe) { file = []; sauverFile(); }
}

// Après « Continuer avec Google » : inscription si le compte vient d'être créé, sinon connexion
export async function noterRetourGoogle() {
  try {
    const { data } = await supabase.auth.getSession();
    const u = data && data.session ? data.session.user : null;
    if (u) noter(evenementGoogle(u.created_at, Date.now()), { methode: 'google' });
  } catch (e) { /* rien à noter */ }
}

// Vide la file (déconnexion, compte changé, mesure éteinte) : rien ne part avec le compte suivant
export function oublier() {
  if (minuteur) { clearTimeout(minuteur); minuteur = null; }
  file = [];
  derniers = {};
  sauverFile();
}

// L'interrupteur « Mesure de l'usage » (Compte)
export async function choixMesure() {
  await preparer();
  return choix;
}

export async function choisirMesure(oui) {
  await preparer();
  choix = !!oui;
  try {
    if (choix) await AsyncStorage.removeItem(CLE_CHOIX);
    else await AsyncStorage.setItem(CLE_CHOIX, 'non');
  } catch (e) { /* le choix vaut pour ce lancement */ }
  if (!choix) oublier();
  abonnes.forEach((f) => f(choix));
  return choix;
}

export function surChoixMesure(f) { abonnes.add(f); return () => abonnes.delete(f); }
