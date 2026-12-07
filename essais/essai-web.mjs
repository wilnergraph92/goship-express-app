// L'application, de bout en bout, sur une base d'essai (jamais la vraie base).
//
// La version web de l'application (même code que sur le téléphone, rendu par
// react-native-web) tourne dans Chromium contre la base jetable du dépôt du site :
//   python3 outils/essais-services/essai-mobile.py --serveur   (dans Goship-express-site)
// qui sert un vrai PostgREST (vraies règles de sécurité) et une doublure de
// l'authentification sur http://localhost:54321.
//
//   npm run essai:web        (construit dist-essai/ puis lance cet essai)
//
// Toute requête vers *.supabase.co est bloquée et fait échouer l'essai.
// Variables : CHROMIUM (chemin du navigateur), GOSHIP_CAPTURES=1 (captures d'écran).

import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { demarrer } from './serveur-web.mjs';

const ICI = path.dirname(new URL(import.meta.url).pathname);
const BASE = 'http://localhost:54321';
const WEB = 'http://127.0.0.1:8082';
const MARIE = '11111111-1111-1111-1111-111111111111';
const JEAN = '22222222-2222-2222-2222-222222222222';
const CAPTURES = process.env.GOSHIP_CAPTURES ? path.join(ICI, 'captures') : null;
if (CAPTURES) fs.mkdirSync(CAPTURES, { recursive: true });

const resultats = [];
function verifier(titre, obtenu, attendu) {
  const bon = JSON.stringify(obtenu) === JSON.stringify(attendu);
  console.log(`  ${bon ? 'OK  ' : 'RATÉ'} ${titre}${bon ? '' : `\n       obtenu : ${JSON.stringify(obtenu)}\n       attendu : ${JSON.stringify(attendu)}`}`);
  resultats.push(bon);
  return bon;
}

async function controle(action, corps = {}) {
  const r = await fetch(`${BASE}/essai/${action}`, { method: 'POST', body: JSON.stringify(corps) });
  return r.json();
}
async function sql(requete) {
  const { sortie } = await controle('sql', { requete });
  const lignes = String(sortie || '').split('\n').filter(Boolean);
  return lignes[lignes.length - 1] || '';
}
async function commeClient(uid, requete) {
  return sql(`select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', false); ${requete}`);
}
const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));
const argent = (n) => Number(n).toFixed(2).replace('.', ',') + ' $';

async function main() {
  // La base d'essai doit répondre, et pas la vraie
  try { await controle('panne', { mode: null }); } catch (e) {
    console.error('Base d\'essai absente : lancez « python3 outils/essais-services/essai-mobile.py --serveur » dans Goship-express-site.');
    process.exit(2);
  }
  const numeros = JSON.parse(await sql("select json_agg(json_build_object('n', numero, 'id', id, 'c', client_id) order by numero)::text from colis where numero like 'GSE-10%';"));
  const colis = (n) => numeros.find((x) => x.n === n);
  const idJean = numeros.find((x) => x.c === JEAN).id;

  const serveur = await demarrer(path.join(ICI, '..', 'dist-essai'), 8082);
  const navigateur = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--no-proxy-server'] });
  const contexte = await navigateur.newContext({ viewport: { width: 390, height: 844 }, locale: 'fr-FR', timezoneId: 'America/Santo_Domingo',
    permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await contexte.newPage();

  const production = [];
  const requetes = [];
  const erreursPage = [];
  await contexte.route(/supabase\.co/, (r) => { production.push(r.request().url()); return r.abort(); });
  page.on('request', (r) => { if (r.url().startsWith(BASE + '/rest/')) requetes.push(r.method() + ' ' + r.url().slice(BASE.length)); });
  page.on('pageerror', (e) => erreursPage.push(e.message));

  const id = (t) => page.getByTestId(t);
  const visible = async (t, ms = 10000) => { try { await id(t).first().waitFor({ state: 'visible', timeout: ms }); return true; } catch (e) { return false; } };
  // Une valeur chargée (« — » tant que la base n'a pas répondu)
  const valeur = async (t, ms = 15000) => {
    const fin = Date.now() + ms;
    let v = '';
    while (Date.now() < fin) { v = await texte(t).catch(() => ''); if (v && v !== '—') return v; await attendre(200); }
    return v;
  };
  const texte = async (t) => ((await id(t).first().textContent()) || '').replace(/[\uE000-\uF8FF]/g, '').trim();
  const capture = async (nom) => { if (CAPTURES) await page.screenshot({ path: path.join(CAPTURES, nom + '.png') }); };
  async function onglet(nom) { await id('onglet-' + nom).click(); await attendre(400); }
  async function seConnecter(email, mdp) {
    await id('connexion-email').fill(email);
    await id('connexion-mdp').fill(mdp);
    await id('connexion-entrer').click();
  }
  async function aller(chemin) { await page.goto(WEB + chemin); }
  const cartes = () => page.getByTestId('colis-liste').locator('[data-testid^="colis-GSE-"]');
  const nombreCartes = async () => (await id('colis-liste').count()) ? cartes().count() : 0;

  console.log('A. Démarrage, connexion, aiguillage');
  await aller('/');
  verifier('sans session → écran de connexion', await visible('connexion-email'), true);
  verifier('aucune requête de données avant la connexion', requetes.length, 0);
  await capture('01-connexion');
  await id('connexion-entrer').click();
  verifier('champs vides : message, sans requête', [await visible('connexion-erreur', 3000), requetes.length], [true, 0]);
  verifier('version navigateur : pas de bouton Google (il passe par le navigateur du téléphone)', await id('connexion-google').count(), 0);
  await seConnecter('marie@exemple.com', 'mauvais');
  await visible('connexion-erreur');
  verifier('mauvais mot de passe : message clair', await texte('connexion-erreur'), 'E-mail ou mot de passe incorrect.');
  await aller('/colis/' + colis('GSE-1001-HT').id);
  verifier('lien direct vers un colis sans session → connexion', await visible('connexion-email'), true);
  let t0 = Date.now();
  await seConnecter('marie@exemple.com', 'marie-essai-1');
  verifier('après connexion, le lien mène à son colis', await visible('detail-statut', 15000) && (await texte('detail-numero')), 'GSE-1001-HT');
  const tempsConnexion = Date.now() - t0;

  console.log('B. Accueil : les chiffres de la base');
  // Un colis livré, mis à jour à l'instant : il ouvrirait la liste de l'accueil si l'accueil
  // ne filtrait pas sur le statut
  await sql("update colis set maj_le = now() where numero = 'GSE-1001-HT';");
  const avantAccueil = requetes.length;
  await aller('/');
  t0 = Date.now();
  await visible('stat-en-cours-nombre', 15000);
  const tempsAccueil = Date.now() - t0;
  const resume = JSON.parse(await commeClient(MARIE, 'select public.mon_resume()::text;'));
  verifier('en cours = mon_resume', await texte('stat-en-cours-nombre'), String(resume.colis.en_cours));
  verifier('à retirer = mon_resume', await texte('stat-disponibles-nombre'), String(resume.colis.disponibles));
  // La case dit « en cours » : son nombre compte aussi les colis à retirer, ce n'est pas « en route »
  verifier('la case du nombre en cours dit « en cours »', /^\d+ en cours$/.test((await id('stat-en-cours').first().getAttribute('aria-label')) || ''), true);
  verifier('action requise signalée', await visible('stat-action', 2000), resume.colis.action_requise > 0);
  // La disposition des téléphones du site : ni solde, ni suivi d'un numéro, ni messages sur l'accueil
  verifier('accueil : ni solde, ni « Suivre un colis », ni « Derniers messages »',
    [await id('accueil-solde').count(), await id('accueil-suivi').count(),
      await page.getByText('Solde à payer').count(), await page.getByText('Derniers messages').count()], [0, 0, 0, 0]);
  verifier('accueil : les deux derniers colis, sans « Mis à jour »',
    [await page.locator('[data-testid^="colis-GSE-"]').count(), await page.getByText(/^Mis à jour/).count()], [2, 0]);
  verifier('accueil : plus de bande « Annoncer un achat » (le « + » orange y mène)',
    await page.getByText('Annoncer un achat').count(), 0);
  verifier('accueil : aucun colis livré, même mis à jour à l\'instant',
    [await page.locator('[data-testid="colis-GSE-1001-HT"]').count(), await page.getByText('Livré', { exact: true }).count()], [0, 0]);
  verifier('accueil : la base filtre (statuts en cours, deux colis au plus)',
    requetes.slice(avantAccueil).map(decodeURIComponent).some((r) => r.includes('/colis?') && /[?&]limit=2\b/.test(r)
      && /statut=in\.\(recu,emballe,embarque,distribution,succursale,disponible,incident\)/.test(r)), true);
  const suivis = await page.locator('[data-testid^="suivi-GSE-"]').allTextContents();
  verifier('cartes de l\'accueil : le suivi du vendeur de chaque colis',
    suivis.length === 2 && suivis.every((x) => /^Suivi vendeur : TBAMARIE\d{4}$/.test(x.trim())), true);
  // La carte d'un colis garde son fond blanc et sa marge (un <Link asChild> les perdait)
  verifier('carte d\'un colis : fond blanc et marge intérieure', await page.locator('[data-testid^="colis-GSE-"]').first()
    .evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).paddingTop]), ['rgb(255, 255, 255)', '15px']);
  verifier('nom et code du client', [await texte('accueil-nom'), await texte('accueil-code')],
    [await sql(`select nom_complet from clients where id = '${MARIE}';`), await sql(`select code from clients where id = '${MARIE}';`)]);
  await capture('02-accueil');
  await id('accueil-messages').click();
  const nbMessages = (resume.notifications || []).length;
  verifier('la cloche ouvre les messages de mon_resume',
    [await visible(nbMessages ? 'messages-liste' : 'messages-vide', 8000), await page.locator('[data-testid="message"]').count()],
    [true, nbMessages]);
  await capture('02b-messages');
  await id('retour').click();
  await visible('stat-en-cours-nombre', 8000);

  console.log('C. Mes colis : pages, filtres, recherche côté base');
  const avantListe = requetes.length;
  await onglet('colis');
  t0 = Date.now();
  await visible('colis-liste', 15000);
  await cartes().first().waitFor();
  const tempsListe = Date.now() - t0;
  // La liste ne dessine que les cartes proches de l'écran (FlatList) : on vérifie la page
  // demandée à la base (20 colis) et le total, pas le nombre de cartes déjà dessinées, qui
  // dépend de leur hauteur
  // L'accueil, revenu au premier plan juste avant, peut encore recharger ses deux derniers
  // colis (limit=2) après avantListe : sa requête n'est pas celle de la liste
  const premiereListe = requetes.slice(avantListe)
    .find((r) => r.includes('/colis?') && !/[?&]id=eq\./.test(r) && !/[?&]limit=2\b/.test(r));
  verifier('première page : 20 colis demandés, total 25, au moins 8 dessinés',
    [/[?&]offset=0\b/.test(premiereListe || '') && /[?&]limit=20\b/.test(premiereListe || ''),
      await texte('colis-total'), (await nombreCartes()) >= 8], [true, '25', true]);
  const avantPage = requetes.filter((r) => r.includes('/colis?')).length;
  for (let i = 0; i < 6 && (await nombreCartes()) < 25; i += 1) {
    await cartes().last().scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 3000);
    await attendre(700);
  }
  verifier('page suivante au défilement : 25', await nombreCartes(), 25);
  verifier('une requête de plus, pas un rechargement complet', requetes.filter((r) => r.includes('/colis?')).length - avantPage, 1);
  verifier('aucune requête ne demande toutes les étapes de tous les colis',
    requetes.some((r) => r.includes('/colis?') && r.includes('colis_historique') && !r.includes('id=eq.')), false);
  for (const [filtre, attendu] of [['retirer', ['GSE-1002-HT']], ['action', ['GSE-1003-HT']], ['livres', ['GSE-1001-HT']]]) {
    await id('filtre-' + filtre).click();
    await attendre(1200);
    const vus = await cartes().evaluateAll((els) => els.map((e) => e.dataset.testid.slice(6)));
    verifier(`filtre « ${filtre} »`, vus, attendu);
  }
  await id('filtre-tous').click();
  await id('colis-recherche').fill('Marie 07');
  await attendre(1500);
  verifier('recherche « Marie 07 » (par la base)', await nombreCartes(), 1);
  verifier('la recherche est partie au serveur', requetes.some((r) => r.includes('or=') && r.includes('ilike')), true);
  await id('colis-recherche').fill('zzzz');
  await attendre(1500);
  verifier('aucun résultat : message', [await nombreCartes(), await page.getByText('Aucun de vos colis ne correspond.').isVisible()], [0, true]);
  await id('colis-recherche').fill('');
  await attendre(1200);
  verifier('aucun colis de Jean dans la liste', await page.locator('[data-testid="colis-GSE-1026-HT"]').count(), 0);
  await capture('03-colis');

  console.log('C bis. Historicité : les colis livrés, dans Compte');
  const livresVus = () => page.locator('[data-testid="historicite-liste"] [data-testid^="colis-GSE-"]')
    .evaluateAll((els) => els.map((e) => e.dataset.testid.slice(6)));
  const avantHistorique = requetes.length;
  await onglet('compte');
  await visible('compte-historicite', 8000);
  await capture('03a-compte');
  await id('compte-historicite').click();
  await visible('historicite-liste', 15000);
  await attendre(800);
  verifier('historicité : les colis livrés de Marie, et eux seuls', [await livresVus(), await texte('historicite-total')], [['GSE-1001-HT'], '1']);
  const livraisonMarie = await sql("select to_char(cree_le at time zone 'America/Santo_Domingo', 'DD/MM/YYYY') from colis_historique "
    + "where colis_id = (select id from colis where numero = 'GSE-1001-HT') and statut = 'livre' order by cree_le desc limit 1;");
  verifier('la carte dit « Livré le » et la date de la livraison, pas celle de la dernière mise à jour',
    await page.locator('[data-testid="historicite-liste"] [data-testid="date-GSE-1001-HT"]').textContent(), 'Livré le ' + livraisonMarie);
  verifier('la base filtre (livré, et seulement l\'étape « livré » de chaque colis)',
    requetes.slice(avantHistorique).map(decodeURIComponent).some((r) => r.includes('/colis?') && r.includes('statut=in.(livre)')
      && r.includes('colis_historique.statut=eq.livre')), true);
  await capture('03b-historicite');
  await id('historicite-recherche').fill('Marie 02');
  await attendre(1500);
  verifier('recherche d\'un colis pas encore livré : aucun résultat', [await livresVus(), await visible('historicite-aucun-resultat', 3000)], [[], true]);
  await id('historicite-recherche').fill('Marie 01');
  await attendre(1500);
  verifier('recherche d\'un colis livré : il est là', await livresVus(), ['GSE-1001-HT']);
  await id('retour').last().click();
  verifier('retour : on revient à Compte', await visible('compte-historicite', 5000), true);

  console.log('D. Détail et étapes (événements réels)');
  const etapes = async () => page.locator('[data-testid="etape"]').allTextContents();
  await aller('/colis/' + colis('GSE-1001-HT').id);
  await visible('detail-statut');
  t0 = Date.now();
  verifier('livré : statut et 6 étapes, la plus récente en haut', [await texte('detail-statut'), await etapes()],
    ['Livré', ['Livré', 'Disponible', 'Centre de distribution', 'Embarqué', 'Emballé', 'Reçu']]);
  await capture('04-detail');
  await aller('/colis/' + colis('GSE-1002-HT').id);
  await visible('detail-statut');
  verifier('opération interne (inspection) invisible', (await etapes()).length, 5);
  // Le statut n'est plus rogné sous l'en-tête : le point au centre de son titre est bien lui
  verifier('le titre du statut est visible, pas caché sous l\'en-tête', await page.evaluate(() => {
    const e = document.querySelector('[data-testid="detail-statut"]');
    const r = e.getBoundingClientRect();
    const dessus = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!dessus && (e === dessus || e.contains(dessus));
  }), true);
  verifier('destination : ville et pays', await page.getByText('Pétion-Ville, Haïti').count(), 1);
  await aller('/colis/' + colis('GSE-1004-HT').id);
  await visible('detail-statut');
  verifier('étape corrigée invisible, statut corrigé', [await texte('detail-statut'), await etapes()], ['Emballé', ['Emballé', 'Reçu']]);
  const tempsDetail = Date.now() - t0;
  await aller('/colis/' + idJean);
  verifier('lien vers le colis de Jean : introuvable, rien de montré',
    [await page.getByText('Introuvable').first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false), await page.getByText('Colis de Jean').count()], [true, 0]);
  const avantLien = requetes.length;
  await aller('/colis/pas-un-identifiant');
  await page.getByText('Introuvable').first().waitFor({ timeout: 8000 });
  verifier('lien mal formé : refusé sans requête', requetes.slice(avantLien).filter((r) => r.includes('/colis?')).length, 0);

  console.log('E. Suivi (même moteur que le site)');
  await aller('/suivi?numero=GSE-1026-HT');
  verifier('colis d\'un autre : suivi public', await visible('suivi-public'), true);
  verifier('… sans sa description ni son client', [await page.getByText('Colis de Jean').count(), await page.getByText('Jean Pierre').count()], [0, 0]);
  await aller('/suivi?numero=GSE-1002-HT');
  verifier('son propre colis : ouvre son détail', await visible('detail-statut') && (await texte('detail-numero')), 'GSE-1002-HT');
  await aller('/suivi?numero=TBAMARIE0006');
  verifier('par le suivi du vendeur : son colis', await visible('detail-statut') && (await texte('detail-numero')), 'GSE-1006-HT');
  await aller('/suivi?numero=GSE-9999-HT');
  verifier('numéro inconnu : message', await visible('suivi-introuvable'), true);
  // Suivi universel, Phase 5 : rien d'externe sur cet écran, seulement quoi faire
  await aller('/suivi?numero=112-1234567-1234567');
  verifier('numéro de commande Amazon : signalé, sans recherche', await visible('suivi-commande'), true);
  await aller('/suivi?numero=GFUS01000000000777');
  verifier('numéro de transporteur pas encore chez nous : « annoncer cet achat »',
    [await visible('suivi-transporteur'), await visible('suivi-annoncer', 1000)], [true, true]);
  await id('suivi-annoncer').click();
  verifier('… qui ouvre le formulaire, numéro rempli', [await visible('pa-suivi'), await id('pa-suivi').inputValue()],
    [true, 'GFUS01000000000777']);

  console.log('F. Pré-alerte');
  const nbPrealertes = async () => Number(await sql(`select count(*) from prealertes where client_id = '${MARIE}';`));
  const appelsPrealerte = () => requetes.filter((r) => r.includes('creer_prealerte')).length;
  await aller('/prealerte');
  await visible('pa-envoyer');
  let n0 = await nbPrealertes();
  await id('pa-envoyer').click();
  verifier('formulaire vide : erreurs par champ, aucun envoi',
    [await visible('pa-magasin-erreur', 3000), await visible('pa-contenu-erreur', 1000), appelsPrealerte()], [true, true, 0]);
  await id('pa-magasin').fill('Amazon');
  await id('pa-contenu').fill('Écouteurs');
  await id('pa-suivi').fill('ab/cd');
  await id('pa-valeur').fill('12,5x');
  await id('pa-envoyer').click();
  verifier('suivi et valeur illisibles : refusés avant l\'envoi',
    [await visible('pa-suivi-erreur', 3000), await visible('pa-valeur-erreur', 1000), appelsPrealerte()], [true, true, 0]);
  await id('pa-suivi').fill('tba 5555 0001');
  await id('pa-valeur').fill('49,90');
  // Double appui sur une connexion lente : le second appui tombe pendant l'envoi
  await controle('panne', { mode: 'lent', delai: 1500 });
  const envoisAvant = appelsPrealerte();
  await id('pa-envoyer').click();
  await attendre(150);
  await id('pa-envoyer').click({ force: true });
  await id('pa-envoyer').click({ force: true });
  await visible('pa-message-ok', 10000);
  await controle('panne', { mode: null });
  verifier('trois appuis pendant l\'envoi : une seule requête', appelsPrealerte() - envoisAvant, 1);
  verifier('double appui : une seule pré-alerte, confirmée par la base', [await nbPrealertes() - n0, await texte('pa-message-ok')], [1, 'Pré-alerte enregistrée.']);
  verifier('enregistrée telle que la base l\'a mise en forme',
    await sql(`select suivi_transporteur || ':' || valeur_usd from prealertes where client_id = '${MARIE}' order by cree_le desc limit 1;`), 'TBA55550001:49.90');
  await capture('05-prealerte');
  await id('pa-magasin').fill('Amazon');
  await id('pa-contenu').fill('Encore');
  await id('pa-suivi').fill('TBA55550001');
  await id('pa-envoyer').click();
  await visible('pa-suivi-erreur');
  verifier('même suivi : doublon refusé par la base', await texte('pa-suivi-erreur'),
    'Ce numéro de suivi est déjà annoncé : la pré-alerte est dans votre liste.');
  await id('pa-suivi').fill('TBAMARIE0010');
  await id('pa-envoyer').click();
  await visible('pa-suivi-erreur');
  verifier('suivi d\'un colis arrivé : refusé, avec son numéro', await texte('pa-suivi-erreur'), 'Ce colis est déjà arrivé à Miami. (GSE-1010-HT)');
  // La réponse se perd (délai dépassé) alors que la base a bien enregistré : le nouvel
  // essai renvoie la MÊME clé, et la base ne crée rien de plus
  n0 = await nbPrealertes();
  await id('pa-suivi').fill('TBA77770002');
  let coupe = true;
  await page.route('**/rpc/creer_prealerte', async (r) => {
    if (!coupe) return r.continue();
    await r.fetch();
    return r.abort('timedout');
  });
  await id('pa-envoyer').click();
  await visible('pa-message-erreur');
  verifier('réponse perdue : l\'écran ne dit pas « enregistrée »', [await visible('pa-message-ok', 500), await nbPrealertes() - n0], [false, 1]);
  coupe = false;
  await id('pa-envoyer').click();
  await visible('pa-message-ok');
  verifier('nouvel essai : confirmée, toujours UNE pré-alerte', await nbPrealertes() - n0, 1);
  await page.unroute('**/rpc/creer_prealerte');
  await context_offline(contexte, true);
  await id('pa-magasin').fill('eBay');
  await id('pa-contenu').fill('Hors ligne');
  await id('pa-suivi').fill('');
  await id('pa-envoyer').click();
  await visible('pa-message-erreur');
  verifier('hors ligne : message réseau, rien d\'enregistré', [await texte('pa-message-erreur'), await nbPrealertes() - n0],
    ['Vérifiez votre connexion Internet, puis réessayez.', 1]);
  await context_offline(contexte, false);
  n0 = await nbPrealertes();
  // Supprimer : depuis l'écran de l'achat (suivi universel, Phase 5), avec confirmation
  await aller('/prealerte?vue=liste');
  await visible('achat-carte');
  await id('achat-carte').first().click();
  await visible('achat-supprimer');
  await id('achat-supprimer').click();
  await id('achat-supprimer-oui').click();
  await visible('pa-liste');
  await attendre(800);
  verifier('supprimer (avec confirmation, depuis l\'achat)', await nbPrealertes() - n0, -1);
  await aller('/prealerte?suivi=TBA12340000');
  await visible('pa-suivi');
  verifier('code renvoyé par le scanner : prérempli', await id('pa-suivi').inputValue(), 'TBA12340000');

  console.log('F2. Mes colis en route (suivi universel, Phase 5)');
  // Un vrai suivi de transporteur, posé dans la base d'essai comme le moteur le rangerait :
  // 17TRACK VERIFIED et en service, un achat de Marie suivi chez GOFO, deux événements
  await sql(`update fournisseurs_suivi set conformite = 'VERIFIED', actif = true, essai = false where code = '17track';`);
  await commeClient(MARIE, "select public.creer_prealerte(null, 'SHEIN', 'Robe d''été', 'GFUS01000000000888', 24, 'aerien')::text;");
  await sql(`with s as (insert into suivis_externes (numero, transporteur, fournisseur, etat, statut, dernier_lieu,
               dernier_evenement_le, derniere_synchro_le, livraison_estimee_le)
             values ('GFUS01000000000888', 'gofo', '17track', 'actif', 'IN_TRANSIT', 'Doral, FL, US',
                     now() - interval '3 hours', now() - interval '2 hours', (now() + interval '2 days')::date)
             on conflict (numero) do update set statut = excluded.statut returning id),
             e as (insert into suivis_externes_evenements (suivi_id, survenu_le, statut, description, lieu, pays, empreinte)
               select s.id, x.quand, 'IN_TRANSIT', x.texte, x.lieu, 'US', x.cle from s,
                 (values (now() - interval '20 hours', 'Departed facility', 'Ontario, CA, US', 'essai-web-1'),
                         (now() - interval '3 hours', 'Arrived at facility', 'Doral, FL, US', 'essai-web-2')) x(quand, texte, lieu, cle)
               on conflict do nothing returning 1)
             update prealertes set suivi_externe_id = (select id from s) where suivi_transporteur = 'GFUS01000000000888';`);
  const attendus = JSON.parse(await commeClient(MARIE, 'select public.mes_suivis_externes()::text;')).achats;
  await aller('/prealerte?vue=liste');
  await visible('achat-carte');
  verifier('autant de cartes que d\'achats rendus par la base', await id('achat-carte').count(), attendus.length);
  verifier('l\'onglet le dit', await texte('pa-vue-liste'), `Mes achats (${attendus.length})`);
  const carte = id('achat-carte').filter({ hasText: 'SHEIN — Robe d\'été' });
  verifier('la carte : statut en clair, transporteur, dernier lieu, badge',
    ((await carte.textContent()) || '').replace(/\s+/g, ' '),
    'SHEIN — Robe d\'étéEn routeGFUS01000000000888En route vers MiamiGOFO · Doral, FL, US');
  await capture('08-mes-achats');
  await id('pa-chercher').fill('robe d ete');
  await attendre(300);
  verifier('recherche sans accents', await id('achat-carte').count(), 1);
  await id('pa-chercher').fill('');
  await carte.click();
  await visible('achat-statut');
  verifier('détail : statut, transporteur, date prévue, fraîcheur',
    [await texte('achat-statut'), await texte('achat-transporteur'), /^Livraison prévue par le transporteur : \d\d\/\d\d\/\d{4}$/.test(await texte('achat-livraison')),
     await texte('achat-maj')],
    ['En route vers Miami', 'Transporteur : GOFO', true, 'Mis à jour il y a 2 h']);
  verifier('la chronologie, du plus récent au plus ancien, avec sa source',
    [await page.locator('[data-testid="achat-evenement"]').allTextContents(), await texte('achat-source')],
    [['Arrived at facility', 'Departed facility'], 'Informations du transporteur, via 17TRACK. GoShip ne les modifie pas.']);
  await capture('09-achat');
  // Livré par le transporteur : jamais « reçu »
  await sql(`update suivis_externes set statut = 'DELIVERED' where numero = 'GFUS01000000000888';`);
  await page.reload();
  await visible('achat-statut');
  verifier('livré par le transporteur : « en attente de réception », jamais « reçu »', await texte('achat-statut'),
    'Livré par GOFO — en attente de réception à l\'entrepôt GoShip');
  await sql(`update fournisseurs_suivi set actif = false, essai = true, conformite = 'PENDING_VERIFICATION' where code = '17track';`);

  console.log('G. Factures, paiements, solde : les valeurs de la base');
  const factures = JSON.parse(await commeClient(MARIE, 'select public.mes_factures()::text;'));
  await aller('/factures');
  await visible('factures-solde');
  verifier('solde du compte = mon_resume', await valeur('factures-solde'), argent(resume.factures.solde_usd));
  const ouvertes = factures.filter((f) => f.statut !== 'annulee' && Number(f.solde_usd) > 0);
  for (const f of ouvertes) {
    verifier(`${f.numero} : reste dû affiché = solde de la base`, await texte(`facture-${f.numero}-montant`), argent(f.solde_usd));
  }
  await id('factures-onglet-payee').click();
  await attendre(400);
  const payee = factures.find((f) => Number(f.solde_usd) === 0);
  verifier('onglet « Payées »', await visible(`facture-${payee.numero}`, 3000), true);
  await capture('06-factures');
  const partielle = factures.find((f) => f.etat === 'partielle');
  await aller('/facture/' + partielle.id);
  await visible('facture-total');
  verifier('détail : total, payé, solde, état = base',
    [await texte('facture-total'), await texte('facture-paye'), await texte('facture-solde'), await texte('facture-etat')],
    [argent(partielle.montant_usd), argent(partielle.paye_usd), argent(partielle.solde_usd), 'Payée en partie']);
  verifier('paiements reçus listés', await page.locator('[data-testid="facture-paiement"]').count(), partielle.paiements.length);
  await capture('07-facture');
  await id('facture-payer').click();
  await visible('paiement-montant');
  verifier('payer : le montant proposé est le solde', await texte('paiement-montant'), argent(partielle.solde_usd));
  const factureJean = await sql(`select id from factures where client_id = '${JEAN}' limit 1;`);
  await aller('/facture/' + factureJean);
  verifier('lien vers la facture de Jean : introuvable', await page.getByText('Introuvable').first().waitFor({ timeout: 8000 }).then(() => true).catch(() => false), true);

  console.log('H. Isolation depuis la session de l\'application');
  const direct = await page.evaluate(async ({ base, jean, idJean: c }) => {
    const cle = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k));
    const jeton = JSON.parse(localStorage.getItem(cle)).access_token;
    const h = { apikey: 'cle-publique-essai', Authorization: 'Bearer ' + jeton };
    const lire = async (u) => (await fetch(base + '/rest/v1' + u, { headers: h })).json();
    return {
      colis: await lire(`/colis?select=id&client_id=eq.${jean}`),
      unColis: await lire(`/colis?select=id&id=eq.${c}`),
      factures: await lire(`/factures?select=id&client_id=eq.${jean}`),
      paiements: await lire('/paiements?select=id,factures!inner(client_id)&factures.client_id=eq.' + jean),
    };
  }, { base: BASE, jean: JEAN, idJean });
  verifier('avec son propre jeton, Marie n\'obtient rien de Jean', direct, { colis: [], unColis: [], factures: [], paiements: [] });

  console.log('I. Réseau : hors ligne, panne, lenteur');
  await aller('/colis');
  await cartes().first().waitFor();
  await context_offline(contexte, true);
  await onglet('index');
  await onglet('colis');
  verifier('hors ligne : les colis déjà chargés restent, avec un bandeau', [await visible('bandeau-erreur'), (await nombreCartes()) > 0], [true, true]);
  verifier('le bandeau le dit', await texte('bandeau-erreur'), 'Connexion indisponible. Certaines données peuvent ne pas être à jour.');
  await capture('08-hors-ligne');
  await context_offline(contexte, false);
  await id('bandeau-erreur').click();
  await attendre(2000);
  verifier('reconnexion : le bandeau disparaît', await id('bandeau-erreur').count(), 0);
  await controle('panne', { mode: 'serveur' });
  await aller('/factures');
  verifier('serveur en panne : message et « Réessayer »', await visible('reessayer', 30000), true);
  verifier('le message est clair', await page.getByText('Le service est momentanément indisponible. Réessayez dans quelques minutes.').isVisible(), true);
  await controle('panne', { mode: null });
  await id('reessayer').click();
  verifier('service rétabli : « Réessayer » charge les factures', await visible('factures-solde', 15000) && (await valeur('factures-solde')), argent(resume.factures.solde_usd));
  await controle('panne', { mode: 'lent', delai: 25000 });
  t0 = Date.now();
  await aller('/facture/' + partielle.id);
  const delaiVu = await page.getByText('La réponse tarde trop', { exact: false }).first().waitFor({ timeout: 40000 }).then(() => true).catch(() => false);
  verifier(`serveur trop lent : abandon et message après ~${Math.round((Date.now() - t0) / 1000)} s`, delaiVu, true);
  await controle('panne', { mode: null });
  verifier('aucune erreur JavaScript non rattrapée', erreursPage, []);

  console.log('J. Session expirée, déconnexion');
  await aller('/');
  await visible('stat-en-cours-nombre');
  await controle('revoquer', { email: 'marie@exemple.com' });
  await onglet('colis');
  verifier('session révoquée : retour à la connexion, avec un message', await visible('connexion-info', 20000) && (await texte('connexion-info')),
    'Votre session a expiré : reconnectez-vous pour continuer.');
  await controle('retablir', { email: 'marie@exemple.com' });
  await seConnecter('marie@exemple.com', 'marie-essai-1');
  await visible('stat-en-cours-nombre', 15000);
  await onglet('compte');
  await id('compte-deconnexion').click();
  await id('compte-deconnexion-oui').click();
  await visible('connexion-email');
  await page.goBack();
  await attendre(1500);
  verifier('après déconnexion, « retour » ne rouvre aucun écran privé',
    [await visible('connexion-email', 5000), await page.getByText('Marie-Ange Dorvil').count()], [true, 0]);
  verifier('plus de session dans le stockage', await page.evaluate(() => Object.keys(localStorage).filter((k) => /auth-token/.test(k)).length), 0);

  console.log('J bis. Supprimer mon compte (la base décide)');
  await seConnecter('marie@exemple.com', 'marie-essai-1');
  await visible('stat-en-cours-nombre', 15000);
  await onglet('compte');
  await id('compte-supprimer').click();
  await visible('compte-supprimer-question');
  await id('compte-supprimer-oui').click();
  verifier('Marie, colis en route : refusé, avec la raison de la base',
    await visible('compte-supprimer-refus', 15000) && (await texte('compte-supprimer-refus')).startsWith('Vous avez encore des colis'), true);
  verifier('… et rien n\'a changé', await sql("select nom_complet || '|' || (supprime_le is null) from clients where email = 'marie@exemple.com';"),
    'Marie-Ange Dorvil|true');
  await id('compte-deconnexion').click();
  await id('compte-deconnexion-oui').click();
  // Léa n'a que des colis livrés (22 : plus d'une page). Insérés directement, triggers coupés :
  // le statut initial d'un colis est « reçu », seul un événement le fait avancer
  await sql("set session_replication_role = replica; "
    + "insert into colis (client_id, numero, description, poids_lb, service, pays_destination, destination, statut, prix_usd, tarif_lb_usd, "
    + "suivi_transporteur, expediteur, maj_le) select 'eeeeeeee-0000-0000-0000-00000000000e', 'GSE-8' || lpad(g::text, 3, '0') || '-HT', "
    + "'Livré de Léa ' || g, 1, 'aerien', 'HT', 'Pétion-Ville', 'livre', 5, 5, 'TBALEA' || lpad(g::text, 4, '0'), 'Amazon', "
    + "now() - (g || ' hours')::interval from generate_series(1, 22) g; "
    + "insert into colis_historique (colis_id, statut, lieu, note, type_evenement, cree_le) select id, 'livre', '', '', 'COLIS_LIVRE', maj_le "
    + "from colis where client_id = 'eeeeeeee-0000-0000-0000-00000000000e';");
  await seConnecter('lea@exemple.com', 'lea-essai-1');
  await visible('stat-en-cours-nombre', 15000);
  await onglet('index');   // l'onglet Compte de la session d'avant peut rester au premier plan
  verifier('Léa, que des colis livrés : « Aucun colis en cours » (pas « Aucun colis »), aucune carte',
    [await visible('accueil-rien-en-cours', 8000), await page.getByText('Aucun colis pour l’instant').count(),
      await page.locator('[data-testid^="colis-GSE-"]').count()], [true, 0, 0]);
  await capture('10-accueil-sans-colis-en-cours');
  await id('accueil-historicite').click();
  await visible('historicite-liste', 15000);
  await attendre(800);
  verifier('historicité de Léa : 22 colis livrés au total, une page de 20 demandée',
    [await texte('historicite-total'), requetes.filter((r) => /\/colis\?/.test(r) && /[?&]offset=0\b/.test(r) && /[?&]limit=20\b/.test(r)
      && decodeURIComponent(r).includes('colis_historique.statut=eq.livre')).length > 0], ['22', true]);
  for (let i = 0; i < 8 && (await livresVus()).length < 22; i += 1) {
    await page.locator('[data-testid="historicite-liste"] [data-testid^="colis-GSE-"]').last().scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 3000);
    await attendre(700);
  }
  const tousLivres = await livresVus();
  verifier('page suivante au défilement : les 22, tous livrés, sans doublon',
    [tousLivres.length, new Set(tousLivres).size, tousLivres.every((n) => /^GSE-8\d{3}-HT$/.test(n))], [22, 22, true]);
  await id('retour').last().click();
  await onglet('compte');
  await id('compte-supprimer').click();
  await id('compte-supprimer-oui').click();
  verifier('Léa, rien en cours : supprimée, retour à la connexion avec « Votre compte a été supprimé. »',
    await visible('connexion-ok', 20000) && (await texte('connexion-ok')), 'Votre compte a été supprimé.');
  verifier('la base : profil vidé, date de suppression', await sql("select nom_complet || '|' || email || '|' || (supprime_le is not null) "
    + "from clients where id = 'eeeeeeee-0000-0000-0000-00000000000e';"), 'Compte supprimé||true');
  verifier('plus de session dans le stockage', await page.evaluate(() => Object.keys(localStorage).filter((k) => /auth-token/.test(k)).length), 0);
  await id('connexion-email').fill('lea@exemple.com');
  await id('connexion-mdp').fill('lea-essai-1');
  await page.keyboard.press('Enter');
  verifier('Léa ne peut plus se connecter', await visible('connexion-erreur', 15000), true);

  console.log('K. Compte de l\'équipe, inscription, langue');
  await seConnecter('employe@goship.test', 'employe-essai-1');
  verifier('employée : avertissement « espace client », pas d\'adresse de Miami',
    [await visible('accueil-equipe', 15000), await page.getByText('8140 NW 74th Ave Unit 3').count()], [true, 0]);
  await onglet('colis');
  await visible('colis-liste');
  verifier('employée : « Mes colis » ne montre pas les colis des clients', await nombreCartes(), 0);
  await onglet('compte');
  await id('compte-deconnexion').click();
  await id('compte-deconnexion-oui').click();
  await visible('connexion-creer');
  await id('connexion-creer').click();
  await visible('in-creer');
  await id('in-nom').fill('Rose Nouvelle');
  await id('in-email').fill('rose@exemple');
  await id('in-mdp').fill('123');
  await id('in-creer').click();
  verifier('inscription : e-mail et mot de passe invalides refusés', [await visible('in-email-erreur', 3000), await visible('in-mdp-erreur', 1000)], [true, true]);
  verifier('inscription : sans date de naissance, refusée avec son message',
    [await visible('in-naissance-erreur', 1000), await texte('in-naissance-erreur')], [true, 'Indiquez votre date de naissance.']);
  await id('in-naissance-jour').fill('01');
  await id('in-naissance-mois').fill('01');
  await id('in-naissance-annee').fill('2999');
  await id('in-creer').click();
  verifier('inscription : une date future est refusée', await texte('in-naissance-erreur'), 'La date de naissance ne peut pas être dans le futur.');
  await id('in-naissance-jour').fill('30');
  await id('in-naissance-mois').fill('02');
  await id('in-naissance-annee').fill('1990');
  await id('in-creer').click();
  verifier('inscription : le 30 février est refusé', (await texte('in-naissance-erreur')).startsWith('Cette date de naissance n\'est pas valide'), true);
  await id('in-naissance-jour').fill('15');
  await id('in-naissance-mois').fill('03');
  await id('in-naissance-annee').fill('1990');
  // Le formulaire du site : tout est obligatoire (sauf le parrain), rien ne part à moitié rempli
  await id('in-creer').click();
  verifier('inscription : sexe, document, pays, adresse et téléphone obligatoires',
    [await visible('in-sexe-erreur', 1000), await visible('in-document-erreur', 1000), await visible('in-pays-erreur', 1000),
     await visible('in-adresse-erreur', 1000), await visible('in-telephone-erreur', 1000)], [true, true, true, true, true]);
  verifier('le numéro du document attend le choix du document', await id('in-numero').isEditable(), false);
  await id('in-sexe-F').click();
  await id('in-document-passeport').click();
  await id('in-numero').fill('A1');
  await id('in-creer').click();
  verifier('inscription : un numéro de passeport trop court est refusé', await visible('in-numero-erreur', 1000), true);
  await id('in-numero').fill('ab-12 345');
  // Pays, région, ville : des listes qui s'ouvrent au toucher, la région attend le pays
  verifier('la région est fermée tant que le pays n\'est pas choisi', await id('in-region').getAttribute('aria-disabled'), 'true');
  await id('in-pays').click();
  await id('in-pays-option-HT').click();
  await id('in-region').click();
  await id('in-region-option-Ouest').click();
  await id('in-ville').click();
  await id('in-ville-option-Port-au-Prince').click();
  await id('in-adresse').fill('12 rue des Fleurs');
  await id('in-telephone').fill('+509 3712 0000');
  await id('in-email').fill('marie@exemple.com');
  await id('in-mdp').fill('secret-rose-1');
  await id('in-creer').click();
  // Comptes uniques (outils/supabase-comptes-uniques.sql du site) : la réponse neutre, qui ne dit jamais
  // lequel des deux est pris, avec ses trois actions ; aucun compte de plus
  const NEUTRE = 'Ce numéro de téléphone ou cette adresse email est peut-être déjà associé à un compte GoShip Express. '
    + 'Veuillez vous connecter ou récupérer votre compte existant.';
  const comptesAvant = await sql('select count(*) from clients;');
  verifier('adresse déjà inscrite : la réponse neutre, ses trois actions',
    [await visible('in-compte-existe', 8000) && (await texte('in-compte-existe')).includes(NEUTRE),
     await visible('in-existe-connexion', 1000), await visible('in-existe-recuperer', 1000), await visible('in-existe-contact', 1000),
     await visible('in-email-erreur', 500)],
    [true, true, true, true, false]);
  // Le numéro de Marie, tapé autrement (sans indicatif : le pays le donne), avec une adresse libre
  const telMarie = await sql("select telephone from clients where email = 'marie@exemple.com';");
  await id('in-telephone').fill(telMarie.replace('+509', '').replace(/(\d{4})(\d{4})$/, '$1-$2').trim());
  await id('in-email').fill('rose-double@exemple.com');
  await id('in-creer').click();
  verifier('numéro déjà inscrit (écrit autrement) : la même réponse neutre, aucun compte créé',
    [await visible('in-compte-existe', 8000) && (await texte('in-compte-existe')).includes(NEUTRE),
     await sql("select count(*) from clients where email = 'rose-double@exemple.com';"), await sql('select count(*) from clients;')],
    [true, '0', comptesAvant]);
  await id('in-telephone').fill('+509 3712 0000');
  await id('in-email').fill('rose@exemple.com');
  await id('in-creer').click();
  await visible('accueil-code', 15000);
  verifier('la base a créé le client, avec sexe, document, adresse et ville',
    await sql("select concat_ws('|', sexe, type_document, pays, region, ville, adresse, telephone) from clients where email = 'rose@exemple.com';"),
    'F|passeport|HT|Ouest|Port-au-Prince|12 rue des Fleurs|+50937120000');
  verifier('… et le numéro du document, normalisé, dans la table fermée',
    await sql("select p.numero from profils_document p join clients c on c.id = p.client_id where c.email = 'rose@exemple.com';"), 'AB12345');
  verifier('… et sa date de naissance, à part des clients, jour pour jour',
    await sql("select n.date_naissance::text from profils_naissance n join clients c on c.id = n.client_id where c.email = 'rose@exemple.com';"), '1990-03-15');
  // Un compte ouvert avec Google n'a ni téléphone ni ville : on retire les deux à Rose, qui se reconnecte, pour rejouer ce cas
  await sql("update clients set telephone = '', ville = '' where email = 'rose@exemple.com';");
  await onglet('compte');
  await id('compte-deconnexion').click();
  await id('compte-deconnexion-oui').click();
  // L'écran de connexion d'avant la création du compte reste dans la pile, caché : on prend celui qu'on voit
  const visibles = (testid) => page.locator(`[data-testid="${testid}"]:visible`);
  await visibles('connexion-email').fill('rose@exemple.com');
  await visibles('connexion-mdp').fill('secret-rose-1');
  await visibles('connexion-entrer').click();
  verifier('profil incomplet : « Mes informations » s\'ouvre de lui-même, avec le nom',
    [await visible('pf-enregistrer', 20000), await id('pf-nom').inputValue()], [true, 'Rose Nouvelle']);
  // Refermé sans rien remplir : l'accueil, son code, la carte ; et la base refuse les pré-alertes
  await id('retour').last().click();
  await onglet('index');   // l'onglet Compte de la session d'avant peut rester au premier plan
  verifier('nouveau compte : accueil avec son code GSE', await visible('accueil-code', 15000) && /^GSE-\d{4,}$/.test(await texte('accueil-code')), true);
  verifier('refermé : l\'accueil propose « Complétez votre profil »', await visible('accueil-completer', 8000), true);
  await onglet('prealerte');
  verifier('pré-alerte : la carte « Complétez votre profil » en tête', await visible('pa-completer', 8000), true);
  await id('pa-magasin').fill('Amazon');
  await id('pa-contenu').fill('Chaussures');
  await id('pa-envoyer').click();
  verifier('envoyée quand même : la base la refuse, avec la phrase, et mène au profil',
    [await visible('pa-message-erreur', 10000) && (await texte('pa-message-erreur')).startsWith('Complétez votre profil'),
     await visible('pa-completer-profil', 2000),
     await sql("select count(*) from prealertes p join clients c on c.id = p.client_id where c.email = 'rose@exemple.com';")],
    [true, true, '0']);
  await id('pa-completer-profil').click();
  await visible('pf-enregistrer');
  await id('pf-enregistrer').click();
  verifier('téléphone et ville obligatoires', [await visible('pf-telephone-erreur', 3000), await visible('pf-ville-erreur', 1000)], [true, true]);
  // Le numéro d'un autre compte (Marie), sans indicatif : refusé sous le champ, sans dire à qui il est
  const telAutre = await sql("select telephone from clients where email = 'marie@exemple.com';");
  await id('pf-telephone').fill(telAutre.replace('+509', '').trim());
  await id('pf-ville').fill('Santiago');
  await id('pf-enregistrer').click();
  verifier('numéro d\'un autre compte : refusé sous le champ, la phrase neutre, rien d\'enregistré',
    [await visible('pf-telephone-erreur', 8000) && (await texte('pf-telephone-erreur')).startsWith('Ce numéro de téléphone est peut-être déjà associé'),
     (await texte('pf-telephone-erreur')).includes('Marie'),
     await sql("select coalesce(telephone, '') from clients where email = 'rose@exemple.com';")],
    [true, false, '']);
  await id('pf-telephone').fill('+509 3712 0000');
  await id('pf-pays-DO').click();
  await id('pf-ville').fill('Santiago');
  await id('pf-enregistrer').click();
  await visible('pa-envoyer', 10000);
  // Le numéro rangé au format international (comptes uniques : comparé sous cette forme)
  verifier('enregistré dans la base', await sql("select concat_ws('|', nom_complet, telephone, pays, ville) from clients where email = 'rose@exemple.com';"),
    'Rose Nouvelle|+50937120000|DO|Santiago');
  verifier('profil complet : la carte de la pré-alerte disparaît', await visible('pa-completer', 2500), false);
  await id('pa-envoyer').click();
  verifier('la même pré-alerte passe maintenant', [await visible('pa-message-ok', 10000),
    await sql("select count(*) from prealertes p join clients c on c.id = p.client_id where c.email = 'rose@exemple.com';")], [true, '1']);
  await onglet('index');
  verifier('profil complet : la carte de l\'accueil disparaît', await visible('accueil-completer', 2500), false);
  await onglet('compte');
  await id('compte-notifications').waitFor();
  verifier('notifications : état réel (indisponibles dans un navigateur)', (await texte('compte-notifications')).includes('Indisponibles sur cet appareil'), true);
  const reseaux = page.locator('[data-testid^="reseau-"]');
  verifier('suivez-nous : Facebook, Instagram et TikTok, avec leur nom',
    await reseaux.evaluateAll((els) => els.map((e) => e.getAttribute('data-testid') + ' ' + e.getAttribute('aria-label'))),
    ['reseau-facebook Facebook', 'reseau-instagram Instagram', 'reseau-tiktok TikTok']);
  await id('reseau-facebook').scrollIntoViewIfNeeded();
  await attendre(300);
  await capture('09-compte-reseaux');
  const liensReseaux = [];
  await page.exposeFunction('__ouvrir', (u) => liensReseaux.push(u)).catch(() => {});
  await page.evaluate(() => { window.open = (u) => { window.__ouvrir(String(u)); return null; }; });
  for (const r of ['facebook', 'instagram', 'tiktok']) { await id('reseau-' + r).click(); await attendre(150); }
  verifier('suivez-nous : chaque logo ouvre la page de l\'entreprise', liensReseaux,
    ['https://www.facebook.com/goshipexpress', 'https://www.instagram.com/goshipexpressllc', 'https://www.tiktok.com/@goshipexpress.net']);
  verifier('« Informations légales » dans le Profil, avec son nom', await texte('compte-legal'), 'Informations légales');
  liensReseaux.length = 0;
  await id('compte-legal').click();
  await attendre(150);
  verifier('« Informations légales » ouvre la page publique du site, en français', liensReseaux, ['https://goshipexpress.net/legal-information']);
  verifier('version affichée', ((await texte('compte-version')).match(/Version [\d.]+(?: \(\d+\))?/) || [''])[0], 'Version 1.0.1');
  await page.getByText('Langue').click();
  await id('langue-ht').click();
  await attendre(500);
  verifier('langue créole : onglets traduits', await texte('onglet-index'), 'Akèy');
  await page.reload();
  await id('onglet-index').waitFor();
  verifier('la langue choisie reste après relance', await texte('onglet-index'), 'Akèy');
  await onglet('compte');
  await id('compte-legal').waitFor();
  verifier('« Informations légales » traduit en créole', await texte('compte-legal'), 'Enfòmasyon legal ak antrepriz');
  liensReseaux.length = 0;
  await page.evaluate(() => { window.open = (u) => { window.__ouvrir(String(u)); return null; }; });
  await id('compte-legal').click();
  await attendre(150);
  verifier('en créole, la page s\'ouvre dans sa traduction (ht/)', liensReseaux, ['https://goshipexpress.net/ht/legal-information']);

  console.log('M. Mon adresse aux États-Unis, la date de naissance à compléter');
  await aller('/adresse');
  verifier('l\'écran « Mon adresse » s\'ouvre avec ses champs', await visible('adresse-champs', 15000), true);
  // Le profil se lit après l'ouverture de l'écran : « — » tant que le nom n'est pas arrivé
  for (let i = 0; i < 40 && (await texte('adresse-name')) === '—'; i++) await attendre(250);
  const nomRose = await texte('adresse-name');
  verifier('Name = le nom et le code du compte connecté', /^Rose Nouvelle GSE-\d{4,}$/.test(nomRose), true);
  verifier('les sept autres champs sont exactement ceux de Goship Express',
    [await texte('adresse-address1'), await texte('adresse-address2'), await texte('adresse-city'), await texte('adresse-state'),
      await texte('adresse-zip'), await texte('adresse-country'), await texte('adresse-phone')],
    ['8140 NW 74th Ave Unit 3', 'ABX-46780', 'Medley', 'Florida', '33166', 'United States', '786 525-2944']);
  await id('adresse-copier-tout').click();
  verifier('« Copier l\'adresse complète » : confirmation affichée', await visible('adresse-confirmation', 3000), true);
  verifier('le presse-papiers contient l\'adresse complète', await page.evaluate(() => navigator.clipboard.readText()),
    [nomRose, '8140 NW 74th Ave Unit 3', 'ABX-46780', 'Medley, Florida 33166', 'United States', '786 525-2944'].join('\n'));
  await id('adresse-copier-city').click();
  verifier('un champ se copie seul', await page.evaluate(() => navigator.clipboard.readText()), 'Medley');
  await id('adresse-copier-zip').click();
  verifier('… et le suivant aussi', await page.evaluate(() => navigator.clipboard.readText()), '33166');
  await capture('13-adresse');

  await aller('/');
  await visible('accueil-code', 15000);
  await onglet('compte');
  await id('compte-deconnexion').click();
  await id('compte-deconnexion-oui').click();
  await visible('connexion-email');
  await seConnecter('marie@exemple.com', 'marie-essai-1');
  await visible('onglet-index', 15000);
  await onglet('index');   // l'onglet Compte de la session d'avant peut rester au premier plan
  verifier('Marie (compte d\'avant, sans date) : son accueil lui demande sa date de naissance, sans rien bloquer',
    [await visible('accueil-naissance', 15000), await visible('accueil-adresse')], [true, true]);
  verifier('… et son adresse porte SON nom, pas celui de Rose', (await texte('accueil-adresse')).startsWith('Marie-Ange Dorvil · GSE-'), true);
  await id('accueil-naissance').click();
  await id('pf-naissance-jour').fill('31');
  await id('pf-naissance-mois').fill('04');
  await id('pf-naissance-annee').fill('1985');
  await id('pf-enregistrer').click();
  verifier('un 31 avril est refusé, avec son message', await visible('pf-naissance-erreur', 5000)
    && (await texte('pf-naissance-erreur')).startsWith('Dat nesans sa a pa valab'), true);   // la langue choisie plus haut : créole
  await id('pf-naissance-jour').fill('15');
  await id('pf-naissance-mois').fill('03');
  await id('pf-enregistrer').click();
  await visible('accueil-code', 15000);
  verifier('la date est enregistrée par la base, jour pour jour',
    await sql("select date_naissance::text from profils_naissance where client_id = '" + MARIE + "';"), '1985-03-15');
  await page.reload();
  await visible('accueil-code', 15000);
  verifier('plus de carte « date de naissance » après rechargement', await id('accueil-naissance').count(), 0);
  await id('accueil-champs').click();
  verifier('depuis l\'accueil : « Copier champ par champ » mène à l\'écran', await visible('adresse-champs'), true);
  verifier('Marie voit son nom et son code', (await texte('adresse-name')).startsWith('Marie-Ange Dorvil GSE-'), true);
  await id('adresse-copier-phone').click();
  verifier('le téléphone se copie', await page.evaluate(() => navigator.clipboard.readText()), '786 525-2944');

  console.log('N. Mes avantages : GOPOINTS, bienvenue, parrainage (programmes réglés par SQL, comme le ferait l\'équipe)');
  await aller('/avantages');
  verifier('programmes éteints : seule la préférence d\'anniversaire est proposée, rien n\'est promis',
    [await visible('av-anniversaire', 15000), await id('av-points').count(), await id('av-bienvenue').count(), await id('av-parrainage').count()], [true, 0, 0, 0]);
  await sql("update points_reglages set actif = true; "
    + "update points_regles set points = 50, actif = true where evenement = 'campaign'; "
    + "insert into points_offres (nom, cout_points, type, valeur, actif, stock) values ('Crédit d''essai', 30, 'credit_expedition', 5, true, 1); "
    + "select public.points_ecrire('" + MARIE + "', 'gain', 50, 'campaign', 'essai-e2e', 'gain:e2e:1');"
    + "insert into campagnes_bienvenue (nom, description, statut, debut, fin, type_recompense, valeur_recompense, operation, conditions) "
    + "values ('Bienvenue d''essai', 'Un bonus pour votre première opération.', 'active', current_date - 400, current_date + 30, 'bonus_fixe', 7, 'colis_recu', 'Un bonus par client, une seule fois.');"
    + "update parrainage_config set statut = 'active', debut = current_date - 1, fin = current_date + 60, parrain_type = 'bonus_fixe', parrain_valeur = 10, "
    + "filleul_type = 'credit_expedition', filleul_valeur = 5, operation = 'colis_recu', conditions = 'Conditions d''essai de parrainage.', annulation = 'Annulé si l''opération est annulée.';");
  await aller('/avantages');
  verifier('le solde vient de la base : 50 points', await visible('av-solde', 15000) && (await texte('av-solde')).startsWith('50'), true);
  verifier('la carte de bienvenue : l\'avantage décrit (7,00 $), dans la langue du compte', await visible('av-bienvenue') && /7[.,]00/.test(await texte('av-bienvenue')), true);
  verifier('le parrainage : code unique à 8 signes et « ENVITE YON ZANMI » en créole (la langue choisie plus haut)',
    [/^GS[A-HJKMNP-Z2-9]{6}$/.test((await texte('av-code')).trim()), (await texte('av-partager')).trim()], [true, 'ENVITE YON ZANMI']);
  const codeMarie = (await texte('av-code')).trim();
  await id('av-copier-code').click();
  verifier('copier le code : le presse-papiers le contient', await page.evaluate(() => navigator.clipboard.readText()), codeMarie);
  // L'écran note l'invitation après la copie, sans l'attendre : on laisse à la base le temps de l'écrire
  const invitations = () => sql("select count(*) from parrainage_invitations where parrain_id = '" + MARIE + "';");
  for (let i = 0; i < 40 && (await invitations()) === '0'; i++) await attendre(250);
  verifier('la base a compté l\'invitation', await invitations(), '1');
  const offre = await sql("select id from points_offres where nom = 'Crédit d''essai';");
  await id('av-echanger-' + offre.trim()).click();
  await visible('av-message', 10000);
  await page.waitForFunction(() => /^20/.test((document.querySelector('[data-testid="av-solde"]') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
  verifier('échange : 20 points restent, une seule ligne d\'utilisation, un avantage enregistré',
    [(await texte('av-solde')).startsWith('20'), await sql("select count(*) from points_mouvements where client_id = '" + MARIE + "' and type = 'utilisation';"),
     await sql("select count(*) from recompenses where client_id = '" + MARIE + "' and programme = 'points';")], [true, '1', '1']);
  const refus = await controle('sql', { requete: "set role authenticated; set request.jwt.claims = '{\"sub\":\"" + MARIE + "\"}'; select public.utiliser_code_parrainage(upper('" + codeMarie + "'));" });
  verifier('son propre code est refusé par la base (jamais par l\'écran)', /SELF_REFERRAL/.test(String(refus.sortie)), true);
  verifier('aucune écriture directe : les tables des programmes sont fermées au client',
    await sql("set role authenticated; set request.jwt.claims = '{\"sub\":\"" + MARIE + "\"}'; select count(*) from points_mouvements;").then((x) => String(x), (e) => String(e)).then((x) => /permission denied|erreur/i.test(x)), true);
  await capture('14-avantages');

  console.log('L. Accessibilité et chiffres');
  const sansNom = await page.evaluate(() => [...document.querySelectorAll('[role="button"],[role="tab"],button')]
    .filter((b) => b.offsetParent && !(b.getAttribute('aria-label') || b.textContent.trim())).length);
  verifier('tout bouton visible a un nom lisible par un lecteur d\'écran', sansNom, 0);
  const petits = await page.evaluate(() => [...document.querySelectorAll('[role="button"],[role="tab"]')]
    .filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect()).filter((r) => r.width < 40 && r.height < 40).length);
  verifier('zones tactiles d\'au moins 40 px', petits, 0);
  // « Récupérer mon compte » (réponse neutre de l'inscription) : la connexion, l'adresse reprise et l'aide
  // du mot de passe oublié. Dans un navigateur à part, sans session (l'écran que l'inscription ouvre).
  {
    const ctx = await navigateur.newContext({ viewport: { width: 390, height: 844 } });
    const p2 = await ctx.newPage();
    await p2.goto(WEB + '/connexion?email=rose-double%40exemple.com&oubli=1');
    const champ = p2.locator('[data-testid="connexion-email"]:visible');
    await champ.waitFor({ timeout: 15000 });
    verifier('« Récupérer mon compte » : l\'adresse reprise, l\'aide du mot de passe oublié',
      [await champ.inputValue(), await p2.locator('[data-testid="connexion-info"]').isVisible()],
      ['rose-double@exemple.com', true]);
    await ctx.close();
  }
  verifier('aucune requête vers la vraie base', production, []);
  console.log(`  Temps (base locale) : connexion ${tempsConnexion} ms · accueil ${tempsAccueil} ms · liste ${tempsListe} ms · trois détails ${tempsDetail} ms`);

  await navigateur.close();
  serveur.close();
  console.log(`${resultats.length} vérifications, ${resultats.filter(Boolean).length} réussies.`);
  process.exit(resultats.every(Boolean) ? 0 : 1);
}

async function context_offline(contexte, horsLigne) {
  await contexte.setOffline(horsLigne);
  await attendre(200);
}

main().catch((e) => { console.error(e); process.exit(1); });
