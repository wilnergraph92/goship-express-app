// GoShip AI, l'assistant des clients (app/assistant.jsx), de bout en bout, sur une base d'essai.
//
// La version web de l'application (même code que sur le téléphone) tourne dans Chromium contre
// la base jetable du dépôt du site :
//   python3 outils/essais-services/essai-mobile.py --serveur   (dans Goship-express-site)
// La fonction Edge assistant-client n'existe pas sur cette base : ce banc la remplace par une
// doublure qui répond comme elle (formes de outils/goship-ai/supabase/functions/_shared/noyau.mjs
// du site : une fiche, des choix, le suivi d'un numéro, aucune réponse, une panne, une demande
// d'aide) et note ce que l'application lui envoie. mes_dossiers_support aussi (la base d'essai n'a
// pas goship-ai-client.sql). Le reste (connexion, colis, suivi) est la vraie base d'essai.
//
//   npm run essai:assistant        (après « npm run essai:web », qui construit dist-essai/)
//
// Toute requête vers *.supabase.co est bloquée et fait échouer l'essai.
// Variables : CHROMIUM (chemin du navigateur), GOSHIP_CAPTURES=1 (captures d'écran).

import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { demarrer } from './serveur-web.mjs';

const ICI = path.dirname(new URL(import.meta.url).pathname);
const BASE = 'http://localhost:54321';
const WEB = 'http://127.0.0.1:8084';
const CAPTURES = process.env.GOSHIP_CAPTURES ? path.join(ICI, 'captures') : null;
if (CAPTURES) fs.mkdirSync(CAPTURES, { recursive: true });
const CONVERSATION = '0b9a4c1e-2f3d-4a5b-8c6d-7e8f9a0b1c2d';

const resultats = [];
function verifier(titre, obtenu, attendu) {
  const bon = JSON.stringify(obtenu) === JSON.stringify(attendu);
  console.log(`  ${bon ? 'OK  ' : 'RATÉ'} ${titre}${bon ? '' : `\n       obtenu : ${JSON.stringify(obtenu)}\n       attendu : ${JSON.stringify(attendu)}`}`);
  resultats.push(bon);
  return bon;
}
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

// La doublure de la fonction : une réponse selon la question, comme le répondeur sans IA
function repondre(corps) {
  const m = String(corps.message || '');
  const base = { conversation: CONVERSATION, message: 'a1', langue: corps.langue || 'fr', outils: [], sources: [] };
  if (corps.action === 'dossier') {
    return [200, { dossier: { numero: 'AIDE-000123', statut: 'ouvert' }, deja: false, langue: base.langue, conversation: corps.conversation || null }];
  }
  if (/livre|tarif/i.test(m)) {
    return [200, { ...base, reponse: 'Le transport aérien se facture au poids exact.', repondeur: { genre: 'reponse', titre: 'Tarifs du transport', fiche: 'f1' } }];
  }
  if (/domicile/i.test(m)) {
    return [200, { ...base, reponse: 'Nous livrons à domicile une fois le colis disponible.', repondeur: { genre: 'reponse', titre: 'Livraison à domicile', fiche: 'f2' } }];
  }
  if (/livraison/i.test(m)) {
    return [200, { ...base, reponse: 'Votre question peut correspondre à plusieurs sujets. Lequel vous intéresse ?\n1. Livraison à domicile\n2. Retrait en agence',
      repondeur: { genre: 'choix', choix: [{ id: 'f2', titre: 'Livraison à domicile' }, { id: 'f3', titre: 'Retrait en agence' }] } }];
  }
  if (/GSE-1001-HT/.test(m)) {
    return [200, { ...base, reponse: 'Ce numéro ressemble à un numéro de colis GoShip.', repondeur: { genre: 'suivi', numero: 'GSE-1001-HT' } }];
  }
  if (/panne/i.test(m)) {
    return [503, { erreur: { code: 'MODEL_UNAVAILABLE', message: 'indisponible' }, conversation: CONVERSATION }];
  }
  return [200, { ...base, reponse: "Je n'ai pas encore de réponse à cette question.", repondeur: { genre: 'aucune' } }];
}

async function main() {
  try { await fetch(`${BASE}/essai/panne`, { method: 'POST', body: JSON.stringify({ mode: null }) }); } catch (e) {
    console.error('Base d\'essai absente : lancez « python3 outils/essais-services/essai-mobile.py --serveur » dans Goship-express-site.');
    process.exit(2);
  }
  const serveur = await demarrer(path.join(ICI, '..', 'dist-essai'), 8084);
  const navigateur = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--no-proxy-server'] });
  const contexte = await navigateur.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR', timezoneId: 'America/Santo_Domingo' });
  const page = await contexte.newPage();

  const production = [];
  const envois = [];
  const erreursPage = [];
  let dossiers = [];
  let dossiersAbsents = true;
  await contexte.route(/supabase\.co/, (r) => { production.push(r.request().url()); return r.abort(); });
  await contexte.route(BASE + '/functions/v1/assistant-client', async (r) => {
    const req = r.request();
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    const corps = JSON.parse(req.postData() || '{}');
    envois.push({ corps, entetes: req.headers() });
    const [statut, reponse] = repondre(corps);
    if (corps.action === 'dossier' && statut === 200) dossiers = [{ numero: 'AIDE-000123', motif: corps.motif, statut: 'ouvert', cree_le: new Date().toISOString() }];
    await attendre(150);
    return r.fulfill({ status: statut, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(reponse) });
  });
  await contexte.route(BASE + '/rest/v1/rpc/mes_dossiers_support*', (r) => (dossiersAbsents
    ? r.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }) })
    : r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(dossiers) })));
  page.on('pageerror', (e) => erreursPage.push(e.message));

  const id = (t) => page.getByTestId(t);
  const visible = async (t, ms = 10000) => { try { await id(t).first().waitFor({ state: 'visible', timeout: ms }); return true; } catch (e) { return false; } };
  const texte = async (t) => ((await id(t).last().textContent()) || '').replace(/[\uE000-\uF8FF]/g, '').trim();
  const capture = async (nom) => { if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, nom + '.png') }); };
  const nombre = (t) => id(t).count();
  async function poser(q) {
    const avant = await nombre('assistant-message');
    await id('assistant-question').fill(q);
    await id('assistant-envoyer').click();
    const fin = Date.now() + 10000;
    while (Date.now() < fin && (await nombre('assistant-message')) <= avant) await attendre(100);
  }

  console.log('A. Accès : l\'accueil et Compte');
  await page.goto(WEB + '/assistant');
  verifier('sans session, le lien de l\'assistant mène à la connexion', await visible('connexion-email'), true);
  await id('connexion-email').fill('marie@exemple.com');
  await id('connexion-mdp').fill('marie-essai-1');
  await id('connexion-entrer').click();
  verifier('après connexion, le lien mène à l\'assistant', await visible('assistant-intro', 15000), true);
  verifier('introduction : la phrase de la fenêtre du site', await texte('assistant-intro'),
    "Posez votre question sur nos services, vos colis ou vos factures. L'assistant ne répond qu'avec des informations vérifiées et ne modifie rien dans votre compte.");
  verifier('base sans goship-ai-client.sql : pas de liste « Mes demandes d\'aide »', await nombre('assistant-demandes'), 0);
  await id('retour').click();
  verifier('accueil : le bouton de l\'assistant', await visible('accueil-assistant', 15000), true);
  await id('onglet-compte').click();
  verifier('Compte : la ligne « Assistant GoShip »', await visible('compte-assistant', 8000) && (await texte('compte-assistant')).includes('Assistant GoShip'), true);
  await id('onglet-index').click();
  dossiersAbsents = false;
  await id('accueil-assistant').click();
  verifier('l\'écran s\'ouvre depuis l\'accueil', await visible('assistant-intro', 8000), true);
  verifier('aucune demande encore : la liste le dit', await visible('assistant-aucune-demande', 8000), true);
  await capture('20-assistant');

  console.log('B. Une question, une fiche');
  await id('assistant-envoyer').click();
  await attendre(300);
  verifier('question vide : message, aucun envoi', [await texte('assistant-message'), envois.length], ['AssistantÉcrivez votre question.', 0]);
  await poser('Combien coûte une livre ?');
  const premier = envois[0] || { corps: {}, entetes: {} };
  verifier('la question part avec la langue et une clé ; ni visiteur ni anti-robot',
    [premier.corps.message, premier.corps.langue, /^app-[0-9a-f]{24}$/.test(premier.corps.cle || ''), Object.keys(premier.corps).sort()],
    ['Combien coûte une livre ?', 'fr', true, ['cle', 'langue', 'message']]);
  verifier('le jeton de la session du client, pas la clé publiable',
    [/^Bearer eyJ/.test(premier.entetes.authorization || ''), !!premier.entetes.apikey, (premier.entetes.authorization || '').slice(7) !== premier.entetes.apikey],
    [true, true, true]);
  verifier('la réponse : le titre de la fiche puis son texte', [await texte('assistant-fiche'), (await texte('assistant-message')).endsWith('Le transport aérien se facture au poids exact.')],
    ['Tarifs du transport', true]);

  console.log('C. Des choix, la suite de la conversation');
  await poser('Et pour la livraison ?');
  verifier('la conversation suit (son identifiant renvoyé)', envois[1] && envois[1].corps.conversation, CONVERSATION);
  verifier('deux fiches proposées : deux boutons, la phrase seule', [await nombre('assistant-choix'), (await texte('assistant-message')).includes('1.')], [2, false]);
  await capture('21-assistant-choix');
  const avantChoix = await nombre('assistant-message');
  await id('assistant-choix').first().click();
  const fin = Date.now() + 8000;
  while (Date.now() < fin && (await nombre('assistant-message')) <= avantChoix) await attendre(100);
  verifier('un appui pose le titre de la fiche comme question', [envois[2] && envois[2].corps.message, await texte('assistant-fiche')],
    ['Livraison à domicile', 'Livraison à domicile']);

  console.log('D. Le suivi d\'un numéro de colis');
  await poser('Où est GSE-1001-HT ?');
  verifier('le bouton du suivi porte le numéro', (await texte('assistant-voir-suivi')).includes('GSE-1001-HT'), true);
  await id('assistant-voir-suivi').click();
  verifier('le bouton ouvre le colis (le sien : son détail)', await visible('detail-statut', 15000) && (await texte('detail-numero')), 'GSE-1001-HT');
  await id('retour').last().click();
  verifier('retour : la conversation est toujours là', await visible('assistant-voir-suivi', 8000), true);

  console.log('E. Pas de réponse, une panne');
  await poser('Question sans fiche');
  verifier('pas de réponse : la phrase de la fonction', (await texte('assistant-message')).endsWith("Je n'ai pas encore de réponse à cette question."), true);
  await poser('panne');
  verifier('panne du modèle : la phrase du site, rien d\'inventé', (await texte('assistant-message')).endsWith(
    "L'assistant ne répond pas encore aux questions : aucun modèle d'IA n'est branché. Vous pouvez parler à une personne."), true);

  console.log('F. Parler à une personne');
  await id('assistant-humain').click();
  verifier('le formulaire s\'ouvre, la demande reprend la dernière question',
    [await visible('assistant-formulaire-dossier', 5000), await id('assistant-resume').inputValue()], [true, 'panne']);
  const nbAvant = envois.length;
  await id('assistant-resume').fill('abc');
  await id('assistant-transmettre').click();
  await attendre(300);
  verifier('demande trop courte : message, aucun envoi', [await texte('assistant-dossier-erreur'), envois.length - nbAvant],
    ['Décrivez votre demande en 5 à 1 000 caractères.', 0]);
  await id('assistant-motif').click();
  await id('assistant-motif-option-livraison').click();
  await id('assistant-reference').fill('GSE-1001-HT');
  await id('assistant-resume').fill('Mon colis devait arriver hier.');
  await capture('22-assistant-humain');
  await id('assistant-transmettre').click();
  verifier('la base l\'a enregistrée : numéro et statut « ouverte » dits tels quels', await visible('assistant-dossier-enregistre', 8000) && (await texte('assistant-dossier-enregistre')),
    'Demande AIDE-000123 enregistrée. Statut : ouverte — personne ne l\'a encore prise en charge ; l\'équipe vous répondra.');
  const d = envois[envois.length - 1].corps;
  verifier('la demande envoyée : action, sujet, référence, clé, conversation',
    [d.action, d.motif, d.reference, d.message, /^aide-[0-9a-f]{24}$/.test(d.cle || ''), d.conversation],
    ['dossier', 'livraison', 'GSE-1001-HT', 'Mon colis devait arriver hier.', true, CONVERSATION]);
  verifier('« Mes demandes d\'aide » relue : la demande et son statut',
    [await visible('assistant-dossier', 8000), (await texte('assistant-dossier')).includes('AIDE-000123'), await texte('assistant-statut-ouvert')],
    [true, true, 'Ouverte — en attente de l\'équipe']);
  await capture('23-assistant-dossier');

  console.log('G. Langue, accessibilité, sécurité');
  const sansNom = await page.evaluate(() => [...document.querySelectorAll('[role="button"],button')]
    .filter((b) => b.offsetParent && !(b.getAttribute('aria-label') || b.textContent.trim())).length);
  verifier('tout bouton visible a un nom lisible par un lecteur d\'écran', sansNom, 0);
  await id('retour').last().click();
  await id('onglet-compte').click();
  await page.getByText('Langue').first().click();
  await id('langue-ht').click();
  await attendre(500);
  await id('compte-assistant').click();
  verifier('en créole : l\'introduction traduite comme sur le site', await visible('assistant-intro', 8000) && (await texte('assistant-intro')).startsWith('Poze kesyon w'), true);
  await poser('Konbyen pou yon liv ?');
  verifier('la question part avec la langue choisie', envois[envois.length - 1].corps.langue, 'ht');
  verifier('aucune erreur de page', erreursPage, []);
  verifier('aucune requête vers la vraie base', production, []);

  await navigateur.close();
  serveur.close();
  console.log(`${resultats.length} vérifications, ${resultats.filter(Boolean).length} réussies.`);
  process.exit(resultats.every(Boolean) ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
