// La mesure de l'usage (App Intelligence, Phase C), de bout en bout, sur une base d'essai.
//
// La version web de l'application (même code que sur le téléphone ; sur la base d'essai
// seulement, elle se déclare « web ») tourne dans Chromium contre la base jetable du
// dépôt du site :
//   python3 outils/essais-services/essai-mobile.py --serveur   (dans Goship-express-site)
// Ce banc lit dans la base ce qu'elle a vraiment reçu (app_evenements, app_installations,
// app_attributions) : avant la connexion, après, l'interrupteur de Compte, la
// déconnexion, un compte de l'équipe, une base sans la fonction. La base d'essai doit
// avoir reçu outils/supabase-app-intelligence.sql (branche du site du même nom).
//
//   npm run essai:usage        (après « npm run essai:web », qui construit dist-essai/)
//
// Toute requête vers *.supabase.co est bloquée et fait échouer l'essai.
// Variables : CHROMIUM (chemin du navigateur), GOSHIP_CAPTURES=1 (captures d'écran).

import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { demarrer } from './serveur-web.mjs';

const ICI = path.dirname(new URL(import.meta.url).pathname);
const BASE = 'http://localhost:54321';
const WEB = 'http://127.0.0.1:8083';
const MARIE = '11111111-1111-1111-1111-111111111111';
const CAPTURES = process.env.GOSHIP_CAPTURES ? path.join(ICI, 'captures') : null;
if (CAPTURES) fs.mkdirSync(CAPTURES, { recursive: true });
const RPC = '/rest/v1/rpc/enregistrer_evenements_app';

const resultats = [];
function verifier(titre, obtenu, attendu) {
  const bon = JSON.stringify(obtenu) === JSON.stringify(attendu);
  console.log(`  ${bon ? 'OK  ' : 'RATÉ'} ${titre}${bon ? '' : `\n       obtenu : ${JSON.stringify(obtenu)}\n       attendu : ${JSON.stringify(attendu)}`}`);
  resultats.push(bon);
  return bon;
}
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function sql(requete) {
  const r = await fetch(`${BASE}/essai/sql`, { method: 'POST', body: JSON.stringify({ requete }) });
  const { sortie } = await r.json();
  const lignes = String(sortie || '').split('\n').filter(Boolean);
  return lignes[lignes.length - 1] || '';
}
// Les événements reçus pour une installation : « nom:compte » (compte = « anonyme » ou l'uuid)
async function recus(installation) {
  if (!installation) return [];
  const s = await sql(`select coalesce(json_agg(nom || ':' || coalesce(client_id::text, 'anonyme') order by survenu_le, nom), '[]')::text
    from app_evenements where installation_id = '${installation}';`);
  return JSON.parse(s || '[]');
}
// Attend que la base ait reçu au moins n événements pour cette installation
async function attendreRecus(installation, n, ms = 12000) {
  const fin = Date.now() + ms;
  let r = [];
  while (Date.now() < fin) { r = await recus(installation); if (r.length >= n) return r; await attendre(300); }
  return r;
}
const compter = (liste, quoi) => liste.filter((x) => x === quoi).length;

async function main() {
  try { await sql('select 1;'); } catch (e) {
    console.error('Base d\'essai absente : lancez « python3 outils/essais-services/essai-mobile.py --serveur » dans Goship-express-site.');
    process.exit(2);
  }
  if ((await sql("select count(*) from pg_proc where proname = 'enregistrer_evenements_app';")) !== '1') {
    console.error('La base d\'essai n\'a pas outils/supabase-app-intelligence.sql : rien à éprouver.');
    process.exit(2);
  }
  const colisMarie = await sql("select id from colis where numero = 'GSE-1001-HT';");
  const factureMarie = await sql(`select id from factures where client_id = '${MARIE}' and statut <> 'annulee' order by cree_le limit 1;`);

  const serveur = await demarrer(path.join(ICI, '..', 'dist-essai'), 8083);
  const navigateur = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--no-proxy-server'] });
  const production = [];
  const erreursPage = [];
  const corps = [];

  async function nouveauContexte() {
    const contexte = await navigateur.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR', timezoneId: 'America/Santo_Domingo' });
    await contexte.route(/supabase\.co/, (r) => { production.push(r.request().url()); return r.abort(); });
    const page = await contexte.newPage();
    page.on('pageerror', (e) => erreursPage.push(e.message));
    page.on('request', (r) => { if (r.url().startsWith(BASE + RPC)) corps.push(r.postData() || ''); });
    const id = (t) => page.getByTestId(t);
    const visible = async (t, ms = 10000) => { try { await id(t).first().waitFor({ state: 'visible', timeout: ms }); return true; } catch (e) { return false; } };
    const installation = () => page.evaluate(() => localStorage.getItem('goship.usage.installation'));
    const stocke = (cle) => page.evaluate((c) => localStorage.getItem(c), cle);
    async function seConnecter(email, mdp) {
      await page.goto(WEB + '/');
      await visible('connexion-email');
      await id('connexion-email').fill(email);
      await id('connexion-mdp').fill(mdp);
      await id('connexion-entrer').click();
    }
    return { contexte, page, id, visible, installation, stocke, seConnecter };
  }

  console.log('A. Avant la connexion : ouverture, session, début d\'inscription — sans compte');
  const a = await nouveauContexte();
  await a.page.goto(WEB + '/');
  await a.visible('connexion-email');
  let inst = null;
  for (let i = 0; i < 30 && !inst; i++) { inst = await a.installation(); if (!inst) await attendre(200); }
  verifier('un numéro d\'installation tiré au hasard (UUID v4)', /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(inst || ''), true);
  let r = await attendreRecus(inst, 2);
  verifier('démarrage : session et ouverture, sans compte', [compter(r, 'session_started:anonyme'), compter(r, 'app_opened:anonyme')], [1, 1]);
  verifier('ouverture « à froid »', await sql(`select bool_and((proprietes->>'froid')::boolean)::text from app_evenements where installation_id = '${inst}' and nom = 'app_opened';`), 'true');
  verifier('installation déclarée « web », sans compte', await sql(`select plateforme || ':' || coalesce(client_id::text, 'anonyme') from app_installations where id = '${inst}';`), 'web:anonyme');
  await a.id('connexion-creer').click();
  await a.visible('in-creer');
  r = await attendreRecus(inst, 3);
  verifier('écran d\'inscription : registration_started, sans compte', compter(r, 'registration_started:anonyme'), 1);

  console.log('B. Connecté : connexion, colis, factures, scanner — rattachés au compte');
  await a.seConnecter('marie@exemple.com', 'marie-essai-1');
  await a.visible('stat-en-cours-nombre', 15000);
  r = await attendreRecus(inst, 4);
  verifier('connexion : login_completed, rattaché à Marie', compter(r, 'login_completed:' + MARIE), 1);
  verifier('même installation, maintenant rattachée au compte', [await a.installation(), await sql(`select client_id from app_installations where id = '${inst}';`)], [inst, MARIE]);
  const avant = (await recus(inst)).length;
  await a.page.goto(WEB + '/colis/' + colisMarie);
  await a.visible('detail-statut', 15000);
  await a.page.goto(WEB + '/facture/' + factureMarie);
  await a.visible('facture-etat', 15000);
  await a.page.goto(WEB + '/factures');
  await a.visible('factures-solde', 15000);
  // Le solde s'affiche « — » tant que la base n'a pas répondu : la liste n'est pas encore à l'écran
  await a.page.waitForFunction(() => !/^—$/.test(((document.querySelector('[data-testid="factures-solde"]') || {}).textContent || '').trim()), null, { timeout: 15000 });
  await attendre(500);
  await a.page.goto(WEB + '/scanner');
  await attendre(2500);
  r = await attendreRecus(inst, avant + 4 + 4 * 2); // chaque page ouverte est un démarrage (session + ouverture)
  verifier('colis ouvert : tracking_viewed « colis »', compter(r, 'tracking_viewed:' + MARIE), 1);
  verifier('facture et liste : invoice_viewed « detail » et « liste »',
    await sql(`select string_agg(proprietes->>'ecran', ',' order by proprietes->>'ecran') from app_evenements where installation_id = '${inst}' and nom = 'invoice_viewed';`), 'detail,liste');
  verifier('scanner ouvert : scanner_opened', compter(r, 'scanner_opened:' + MARIE), 1);

  console.log('C. Ce qui part : la forme de la base, rien du contenu des écrans');
  const lots = corps.map((c) => { try { return JSON.parse(c).p_lot; } catch (e) { return null; } }).filter(Boolean);
  verifier('lots envoyés', lots.length > 0, true);
  verifier('clés du lot et des événements, seulement celles du contrat',
    [...new Set(lots.flatMap((l) => Object.keys(l)))].sort().join(',') + ' / ' + [...new Set(lots.flatMap((l) => l.evenements.flatMap((e) => Object.keys(e))))].sort().join(','),
    'evenements,installation_id,plateforme,version_app / id,nom,proprietes,survenu_le');
  verifier('aucun numéro de colis, e-mail, montant ni compte dans un lot',
    corps.filter((c) => /GSE-|@|\$|11111111-1111-1111-1111-111111111111/.test(c)).length, 0);
  verifier('rien n\'a été ignoré par la base (ni propriété ni événement hors liste)',
    await sql("select coalesce(sum(nombre), 0) from app_ignores_jour where raison not in ('equipe');"), '0');

  console.log('D. L\'interrupteur « Mesure de l\'usage » (Compte)');
  await a.page.goto(WEB + '/compte');
  verifier('l\'interrupteur est dans Compte, allumé', [await a.visible('compte-usage', 15000), (await a.id('compte-usage-etat').textContent()).trim()],
    [true, 'Mesure de l\'usage allumée sur ce téléphone.']);
  await a.page.locator('[data-testid="compte-usage-choix"] input').first().click();
  await attendre(300);
  verifier('éteint : il le dit, et le choix est gardé', [(await a.id('compte-usage-etat').textContent()).trim(), await a.stocke('goship.usage.choix')],
    ['Mesure de l\'usage éteinte : plus rien n\'est envoyé depuis ce téléphone.', 'non']);
  if (CAPTURES) await a.id('compte-usage').screenshot({ path: path.join(CAPTURES, 'usage-eteint.png') });
  await attendre(2500);
  const eteint = (await recus(inst)).length;
  await a.page.goto(WEB + '/colis/' + colisMarie);
  await a.visible('detail-statut', 15000);
  await attendre(3500);
  verifier('éteint : plus rien n\'arrive à la base (même après un redémarrage)', (await recus(inst)).length, eteint);
  verifier('éteint : la file est vide', await a.stocke('goship.usage.file'), null);
  await a.page.goto(WEB + '/compte');
  await a.visible('compte-usage', 15000);
  await a.page.locator('[data-testid="compte-usage-choix"] input').first().click();
  await attendre(300);
  verifier('rallumé', [(await a.id('compte-usage-etat').textContent()).trim(), await a.stocke('goship.usage.choix')], ['Mesure de l\'usage allumée sur ce téléphone.', null]);
  if (CAPTURES) await a.id('compte-usage').screenshot({ path: path.join(CAPTURES, 'usage-allume.png') });

  console.log('E. Déconnexion : rien ne part avec le compte suivant');
  await a.page.evaluate(() => localStorage.setItem('goship.usage.file', JSON.stringify([{ id: '0f0f0f0f-0f0f-4f0f-8f0f-0f0f0f0f0f0f', nom: 'scanner_opened',
    survenu_le: new Date().toISOString(), proprietes: {}, compte: '11111111-1111-1111-1111-111111111111' }])));
  await a.id('compte-deconnexion').click();
  await a.id('compte-deconnexion-oui').click();
  await a.visible('connexion-email', 15000);
  await attendre(500);
  verifier('file vidée à la déconnexion', await a.stocke('goship.usage.file'), null);
  await a.contexte.close();

  console.log('F. Un compte de l\'équipe n\'est pas mesuré');
  const e = await nouveauContexte();
  await e.seConnecter('employe@goship.test', 'employe-essai-1');
  await e.visible('accueil-equipe', 15000);
  await e.page.goto(WEB + '/compte');
  await attendre(4000);
  const employe = await sql("select id from clients where email = 'employe@goship.test';");
  verifier('aucun événement rattaché à l\'employée', await sql(`select count(*) from app_evenements where client_id = '${employe}';`), '0');
  verifier('l\'interrupteur reste montré (choix du téléphone), rien ne part pour autant', await e.visible('compte-usage', 3000), true);
  await e.contexte.close();

  console.log('G. Une base sans la fonction (migration pas encore en production)');
  const g = await nouveauContexte();
  let appels = 0;
  await g.page.route('**' + RPC, (route) => { appels += 1;
    return route.fulfill({ status: 404, contentType: 'application/json',
      body: JSON.stringify({ code: 'PGRST202', message: 'Could not find the function public.enregistrer_evenements_app', details: null, hint: null }) }); });
  await g.seConnecter('marie@exemple.com', 'marie-essai-1');
  await g.visible('stat-en-cours-nombre', 15000);
  await attendre(3000);
  await g.page.getByTestId('onglet-factures').click();
  await attendre(3000);
  verifier('un seul essai, puis plus rien jusqu\'au prochain lancement', appels, 1);
  verifier('aucune erreur montrée : l\'accueil et les factures s\'affichent', await g.visible('factures-solde', 5000), true);
  verifier('file jetée', await g.stocke('goship.usage.file'), null);
  await g.contexte.close();

  verifier('aucune erreur JavaScript dans la page', erreursPage, []);
  verifier('aucune requête vers la vraie base', production, []);

  await navigateur.close();
  serveur.close();
  console.log(`${resultats.length} vérifications, ${resultats.filter(Boolean).length} réussies.`);
  process.exit(resultats.every(Boolean) ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
