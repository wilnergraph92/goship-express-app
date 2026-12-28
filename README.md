# GoShip Express — application mobile (Android, iOS)

L'espace client de GoShip Express sur téléphone : adresse de réception à Miami, colis et
leurs étapes, suivi, pré-alertes, factures, paiements et solde, agences, compte.

C'est **un client de la plateforme**, pas une copie : mêmes comptes, mêmes permissions,
même base Supabase, mêmes règles que le site (dépôt `Goship-express-site`) et que
l'application de bureau. Aucune règle métier ne vit ici : prix, statuts, événements,
soldes, doublons et permissions sont décidés par la base.

```
Utilisateur → Authentification (Supabase) → Permissions (base, RLS) → API (PostgREST) → Données
Colis       → événements (colis_historique) → statut → historique → notification → téléphone
Facture     → paiements (enregistrés par l'équipe) → solde (calculé par la base) → téléphone
```

## Sommaire

1. [Architecture](#architecture)
2. [Installer et développer](#installer-et-développer)
3. [Environnements et variables](#environnements-et-variables)
4. [Ce que l'application lit et écrit](#ce-que-lapplication-lit-et-écrit)
5. [Authentification et session](#authentification-et-session)
6. [Permissions et comptes de l'équipe](#permissions-et-comptes-de-léquipe)
7. [Scanner](#scanner)
8. [Notifications](#notifications)
9. [Liens profonds](#liens-profonds)
10. [Réseau, erreurs, hors ligne](#réseau-erreurs-hors-ligne)
11. [Permissions du téléphone](#permissions-du-téléphone)
12. [L'assistant GoShip](#lassistant-goship)
13. [Essais](#essais)
14. [Construire : Android et iOS](#construire--android-et-ios)
15. [Publier, mettre à jour, revenir en arrière](#publier-mettre-à-jour-revenir-en-arrière)
16. [Données personnelles](#données-personnelles)
    - [Mesure de l'usage](#mesure-de-lusage)
17. [Ce qui manque avant la publication](#ce-qui-manque-avant-la-publication)
18. [Dépannage](#dépannage)

## Architecture

Expo SDK 57, React Native 0.86 (nouvelle architecture, Hermes), expo-router (navigation
par fichiers), supabase-js. Pas de Redux ni de Zustand : deux contextes React (langue,
session) et l'état local des écrans. Aucune base locale.

| Dossier / fichier | Rôle |
|---|---|
| `app/_layout.jsx` | Démarrage, polices, aiguillage selon la session, liens après connexion |
| `app/(onglets)/` | Accueil, Mes colis, Pré-alerte (bouton orange), Factures, Compte. L'accueil suit le téléphone du site (`outils/ecrans-app/ecrans.py` du dépôt du site) : adresse de Miami, compteurs, deux derniers colis **non livrés** (avec le suivi du vendeur) ; la pré-alerte par le « + » orange |
| `app/historicite.jsx` | Compte > Historicité : tous les colis livrés du client, les plus récents d'abord, avec la date de livraison, une recherche et des pages de 20 |
| `app/colis/[id].jsx` | Détail d'un colis et ses étapes (événements réels), disposé comme le téléphone du site |
| `app/(onglets)/prealerte.jsx` | Onglet « Mes colis en route » (le « + » orange) : « Annoncer un achat » (le formulaire, vue par défaut) et « Mes achats » (`?vue=liste`) — les achats annoncés et ce qu'en dit leur transporteur, recherche et filtres |
| `app/achat/[id].jsx` | Un achat annoncé : statut du transporteur en clair, transporteur, dernier lieu, date prévue s'il la donne, fraîcheur, chronologie et sa source ; « Supprimer cet achat » |
| `app/messages.jsx` | Les derniers messages reçus (e-mail, WhatsApp, notification), ouverts par la cloche de l'accueil |
| `app/assistant.jsx` | GoShip AI, l'assistant des clients (bulle de l'accueil, Compte > Assistant GoShip) : une question, « Parler à une personne », « Mes demandes d'aide » — voir [L'assistant GoShip](#lassistant-goship) |
| `app/facture/[id].jsx` | Une facture : lignes, paiements reçus, total, payé, solde |
| `app/suivi.jsx` | Suivre un numéro (scanner, lien) : son colis, sinon le suivi public du site |
| `app/scanner.jsx` | Appareil photo : suivi du vendeur (pré-alerte) ou étiquette GoShip |
| `app/paiement.jsx`, `app/agences.jsx`, `app/connexion.jsx`, `app/inscription.jsx` | |
| `lib/api.js` | **Toutes** les requêtes (tables et fonctions de la base) |
| `lib/session.js` | Connexion, inscription, mot de passe oublié, session expirée, permissions |
| `lib/coffre.js` | Session rangée dans le coffre-fort du téléphone (Keychain, Keystore) |
| `lib/supabase.js` | Client Supabase, délai maximal de 20 s par requête |
| `lib/erreurs.js` | Classe les erreurs (réseau, délai, session, refus, métier…), journal sans secret |
| `lib/useDonnees.js` | Chargement d'un écran : chargement, erreur, données périmées, session |
| `lib/validation.js` | Vérifications de la pré-alerte avant l'envoi (la base revérifie) |
| `lib/suivi-externe.js` | Mes colis en route : traduire les codes de la base en phrases, l'état d'une carte, filtres et recherche, numéro de commande (aucune décision, aucune requête) |
| `lib/scan-parser.js` | **Copie à l'identique** du lecteur de codes du site (`assets/js/scan-parser.js`) |
| `lib/assistant.js`, `lib/assistant-regles.js` | L'assistant : l'appel à la fonction `assistant-client` et les demandes d'aide ; les règles (champs, bornes, lecture de la réponse), sans téléphone ni réseau |
| `lib/usage.js`, `lib/usage-regles.js` | Mesure de l'usage (App Intelligence) : file d'attente, numéro d'installation, envoi par lots ; les règles, sans téléphone ni réseau |
| `lib/notifications.js` | Jeton du téléphone, état réel des notifications, ouverture d'une notification |
| `lib/i18n.js` | Textes en français, anglais, espagnol et créole (tous les écrans) |
| `config.js` | Adresse de la base (par environnement), coordonnées, moyens de paiement, agences |
| `essais/` | Essais : logique, navigateur, parcours natifs Maestro, contrôle des paquets |

## Installer et développer

Node.js 22.

```bash
npm install
npx expo start          # QR code pour Expo Go (Android, iPhone), ou « Voir l'application.command »
npx expo start --web    # aperçu dans le navigateur (demarrer-web.sh)
```

Attention : en développement, l'application parle à la **vraie base** (environnement
`production`, par défaut), comme l'espace client du site. Utilisez un compte de test.
Pour travailler sur une base jetable, voir [Essais](#essais).

Expo Go ne reçoit pas les notifications (depuis le SDK 53) : il faut une vraie
application construite (build de développement ou de préversion).

## Environnements et variables

| Variable (au moment du build) | Valeurs | Effet |
|---|---|---|
| `EXPO_PUBLIC_GOSHIP_ENV` | `production` (défaut), `essai` | Quelle base |
| `EXPO_PUBLIC_SUPABASE_URL` | ex. `http://localhost:54321` | Adresse de la base d'**essai** seulement |

- `production` : `https://gpfdyslysqjmojgzggib.supabase.co` et la clé **publiable**
  (`sb_publishable_…`). Elle est faite pour être publique : elle ne donne que ce que les
  règles de sécurité (RLS) autorisent, exactement comme sur le site.
- `essai` : la base jetable des essais automatiques. Son adresse n'entre **jamais** dans
  l'application de production (`essais/controle-paquet.mjs` le vérifie à chaque build).
- **Il n'existe pas de base de préproduction.** Le profil `preview` d'`eas.json` utilise
  la production. Pour en créer une : un second projet Supabase, les migrations du site
  dans l'ordre, un environnement `preproduction` dans `config.js` et `eas.json`.

**Jamais dans ce dépôt ni dans l'application** : clé `service_role` ou `sb_secret_…`,
mot de passe, clé PayPal/Azul, clé d'e-mail ou de WhatsApp, identifiants d'administrateur.
Ces secrets restent dans Supabase (Vault) ; `npm run essai` fouille le dépôt.

Toujours construire avec `--clear` (les scripts npm le font) : Metro garde le code
compilé en cache, et un build sans `--clear` a déjà embarqué l'environnement du build
précédent.

## Ce que l'application lit et écrit

Tout passe par `lib/api.js`, avec la session du client. Les règles de sécurité de la
base s'appliquent à chaque requête ; en plus, l'application filtre toujours sur son
propre compte (`client_id`).

| Écran | Source (dans la base) |
|---|---|
| Accueil (chiffres), messages de la cloche | `mon_resume()` — la même fonction que l'espace client du site |
| Mes colis | table `colis` : pages de 20, filtres et recherche faits par la base |
| Accueil (derniers mouvements) | table `colis`, filtre `actifs` (tous les statuts sauf `livre`), deux colis au plus : un colis livré n'y paraît jamais |
| Compte > Historicité | table `colis` filtrée sur `livre`, avec l'étape « livré » (`colis_historique`, filtrée sur la table liée) pour la date de livraison ; pages de 20, recherche par la base |
| Détail, étapes | `colis` + `colis_historique` (étapes publiques ; une étape corrigée disparaît) |
| Suivi d'un numéro | son colis, sinon `suivre_colis()` (suivi public du site) |
| Pré-alerte | `creer_prealerte()` (validation, doublons, clé d'envoi) ; suppression : table `prealertes` |
| Mes colis en route (achats annoncés, suivi du transporteur) | `mes_suivis_externes()` — la même lecture que l'espace client du site : les pré-alertes du compte, et rien d'un fournisseur de suivi pas encore vérifié. « Livré » par le transporteur n'est jamais « reçu ». Les notifications des transporteurs (`carrier_*`) ouvrent la liste |
| Factures, paiements, solde | `mes_factures()` (total, payé, solde, état, lignes, paiements) et `mon_resume()` |
| Rôle | `mes_permissions()` (affichage seulement) |
| Téléphone | `enregistrer_appareil()` ; à la déconnexion, suppression de son jeton |
| Assistant GoShip (question, demande d'aide) | fonction Edge `assistant-client`, avec la session du client — la même que la fenêtre « Une question ? » du site |
| Mes demandes d'aide | `mes_dossiers_support()` |
| Mesure de l'usage | `enregistrer_evenements_app()` : de courts signaux d'usage, par lots (voir [Mesure de l'usage](#mesure-de-lusage)) |
| Supprimer mon compte (Compte) | `supprimer_mon_compte('SUPPRIMER')` : la base vide le profil, bloque la connexion, ferme les sessions ; refusé tant qu'un colis n'est pas livré ou qu'une facture reste à payer |

Statuts : les huit statuts officiels du site (`recu`, `emballe`, `embarque`,
`distribution`, `succursale`, `disponible`, `livre`, `incident`), rien d'autre. Un
numéro GoShip (`GSE-1001-HT`) désigne le même colis sur le site, le bureau et le téléphone.

La base doit avoir reçu `outils/supabase-mobile.sql` (dépôt du site). Sans lui, la
pré-alerte passe encore par l'ancien chemin (insert direct), sans ses garanties.
« Supprimer mon compte » demande `outils/supabase-compte.sql` (le dernier de la chaîne) :
sans lui, l'application le dit (« pas encore disponible ») et propose WhatsApp.

## Authentification et session

Connexion, inscription, mot de passe oublié (le lien ouvre la page
`nouveau-mot-de-passe.html` du site), déconnexion : Supabase Auth, les mêmes comptes que
le site. La session (jetons) est rangée dans le **coffre-fort du téléphone**
(`expo-secure-store` : Keychain sur iPhone, Keystore sur Android), jamais le mot de
passe. Elle se renouvelle seule ; si le serveur la refuse et qu'elle ne peut pas être
renouvelée, l'application revient à la connexion avec « Votre session a expiré ».
Après une déconnexion, aucun écran privé ne reste accessible (même avec « retour »).

**Continuer avec Google** (écrans *Connexion* et *Inscription*) : le navigateur du
téléphone s'ouvre sur Google (`expo-web-browser`, `signInWithOAuth`), puis Google rend la
main à l'application par `goshipexpress://connexion` ; la session s'ouvre avec les jetons
reçus (`lib/session.js`, `connexionAvec`). Le bouton n'apparaît que si Supabase a activé
Google (réglages publics `/auth/v1/settings`, `lib/connexion-sociale.js`), et jamais dans
la version navigateur (elle ne sert qu'aux essais). Réglages à faire une fois : guide
« Continuer avec Google » du README du site (client OAuth Google, fournisseur dans
Supabase, `goshipexpress://**`, `goshipexpress://connexion` et `goshipexpress:///connexion` dans
*Authentication > URL Configuration > Redirect URLs* — sans elles, Google renvoie sur le site,
migration `outils/supabase-connexion.sql`). Un compte Google n'a ni pays, ni ville, ni
téléphone : *Mes informations* (`app/profil.jsx`) s'ouvre de lui-même, une fois par
compte et par lancement ; refermé, l'accueil et la pré-alerte gardent la carte « Complétez
votre profil ». La base refuse toute nouvelle pré-alerte tant que le nom, le téléphone, le
pays ou la ville manquent (`PROFILE_INCOMPLETE`, migration `outils/supabase-profil-complet.sql`
du site) : l'écran le dit et mène au profil. *Mes informations* s'atteint aussi depuis
*Compte > Mes informations > Modifier*.

## Permissions et comptes de l'équipe

L'application est l'**espace client**. Les permissions sont celles de la Phase 6 (base) :
un client ne lit que ses colis, factures, paiements, pré-alertes, profil (vérifié par
`essai-mobile.py` et `essai-web.mjs`, y compris par des appels directs à l'API).
Aucune règle ne teste un nom de rôle dans l'application.

Un compte de l'équipe (employé, gérant, administrateur) peut se connecter : il voit
*ses* colis (aucun, en général) et un avertissement « cette application est l'espace
client ». Le tableau de bord de l'équipe est sur le site et dans l'application de bureau.

## Scanner

L'appareil photo lit : le **suivi du vendeur** (carton, bon de commande) pour remplir une
pré-alerte ; une **étiquette GoShip** (Code128 = numéro, QR = lien
`index.html?suivi=…`) ou un suivi de vendeur pour retrouver un colis. La lecture est celle
du poste de scan du site (`lib/scan-parser.js`, copie identique). Ce n'est pas le poste
de scan de l'équipe : rien ici ne change le statut d'un colis. Les étiquettes ne changent
pas.

Permission refusée : explication et bouton « Autoriser » ; refusée définitivement :
bouton « Ouvrir les réglages » ; caméra indisponible : message. Le même code lu plusieurs
fois de suite n'est traité qu'une fois.

## Notifications

La base envoie elle-même les notifications à chaque changement de statut d'un colis
(`pousser_colis`, service d'Expo), avec l'identifiant du colis. L'application enregistre le
jeton du téléphone après la connexion, le renouvelle s'il change, et le détache à la
déconnexion. Toucher une notification ouvre le colis (application fermée, en arrière-plan
ou ouverte).

**Pour qu'une notification arrive vraiment, il faut** :

1. un projet EAS : fait, `extra.eas.projectId` dans `app.json` (projet créé sur expo.dev) ;
2. Android : un projet Firebase (fait : `goship-express-93df1`, `google-services.json` à la
   racine, déclaré par `android.googleServicesFile` ; ce fichier n'est pas secret, Google le
   prévoit dans l'application) et sa clé FCM v1 (compte de service, **secrète**), déposée
   par le propriétaire sur expo.dev > Credentials > Android, jamais dans ce dépôt. Une
   construction d'avant `google-services.json` affiche « Pas encore en service » : seule une
   nouvelle construction Android l'active, pas une mise à jour EAS Update ;
3. iOS : une clé APNs (compte Apple Developer), gérée par `eas credentials` ;
4. un vrai téléphone (un simulateur ne reçoit rien).

Tant que ce n'est pas fait, l'écran Compte dit « Pas encore en service » : l'application
n'annonce jamais des notifications qui ne peuvent pas arriver. États affichés : activées,
refusées (réglages), indisponibles (navigateur, simulateur, Expo Go), pas encore en
service, momentanément indisponibles.

## Liens profonds

Schéma `goshipexpress://` :

| Lien | Écran |
|---|---|
| `goshipexpress://colis/<id>` | un de ses colis (sinon « introuvable ») |
| `goshipexpress://suivi?numero=GSE-1001-HT` | suivi d'un numéro |
| `goshipexpress://facture/<id>` | une de ses factures |
| `goshipexpress://prealerte`, `…/colis`, `…/factures`, `…/compte`, `…/agences`, `…/historicite` | onglets et écrans |

Sans session, le lien mène à la connexion, puis à son écran. Les liens `https://` du site
(Universal Links, App Links) ne sont **pas** branchés. Depuis le 26/10/2026, le site a son
propre domaine (`goshipexpress.net`) : c'est devenu possible, avec un fichier à la racine
du site (`/.well-known/`, dépôt `Goship-express-site`) et une nouvelle construction de
l'application.

## Réseau, erreurs, hors ligne

- Chaque requête est abandonnée après 20 s (« le serveur ne répond pas »).
- Les lectures sont réessayées par supabase-js (nombre limité, sur coupure ou 503) ; une
  écriture n'est jamais répétée automatiquement.
- Chaque écran distingue chargement, vide, erreur, accès refusé, introuvable et hors
  ligne. Des données déjà affichées restent à l'écran si la mise à jour échoue, avec
  « Connexion indisponible. Certaines données peuvent ne pas être à jour. »
- **Tirer l'écran vers le bas** le recharge depuis la base : accueil, Mes colis, détail
  d'un colis, messages, Factures, détail d'une facture, suivi d'un numéro.
- Aucune donnée métier n'est gardée sur le téléphone : pas de mode hors ligne, et rien
  n'est annoncé « enregistré » sans la réponse du serveur.
- Jamais « undefined », « null », « Error 500 » ni trace technique à l'écran ; le détail
  technique ne va que dans le journal de développement (`__DEV__`), nettoyé des jetons,
  e-mails et clés.
- Pré-alerte : une **clé d'envoi** accompagne chaque pré-alerte et reste la même pour un
  nouvel essai ; la base ne crée qu'une pré-alerte par clé (double appui, délai dépassé,
  réponse perdue). Un double appui ne part d'ailleurs qu'une fois (verrou).

Pas d'outil de suivi des plantages ni d'analytics : aucun n'existait, et aucun n'a été
ajouté. Les plantages en production se lisent dans la Play Console (Android vitals) et
App Store Connect (Xcode Organizer), sans SDK de plus.

## Permissions du téléphone

| Permission | Pourquoi | |
|---|---|---|
| Appareil photo | scanner un code-barres ou un QR code | demandée à l'ouverture du scanner |
| Notifications | colis reçu, disponible, livré… | demandée après la connexion |
| Internet | la base | |

Refusées et retirées de l'application : micro (enregistrement vidéo d'expo-camera),
superposition d'écran, lecture/écriture du stockage, photos (l'ancienne « photo de
facture » n'était jamais envoyée : retirée), Face ID (aucune biométrie). Ni localisation,
ni contacts. Aucune tâche en arrière-plan. Sauvegarde Android désactivée.
Textes des autorisations iOS en français, anglais et espagnol (`langues/`), rangés sous la clé `ios` : Android ne les reçoit pas (sans valeur par défaut, son lint de publication les refuse).

## L'assistant GoShip

GoShip AI, l'assistant des clients (`app/assistant.jsx`, demande du propriétaire du 28/12/2026) : le même
assistant que la fenêtre « Une question ? » du site (`assets/js/assistant-client.js` du dépôt du site), ouvert
par la bulle de l'accueil et par *Compte > Assistant GoShip*.

- Une question part à la fonction Edge `assistant-client` avec le **jeton de la session du client** (jamais une
  autre clé que la clé publiable). La fonction et la base vérifient tout : compte, permissions, quotas, fiches
  approuvées. La réponse est montrée telle quelle : une fiche (son titre au-dessus), des fiches proposées (un
  bouton chacune), le bouton du suivi d'un numéro de colis GoShip, ou « pas de réponse ». Sans fournisseur d'IA ni
  répondeur, la fonction répond `MODEL_UNAVAILABLE` et l'écran le dit : rien n'est inventé.
- « Parler à une personne » : sujet, numéro de colis ou de facture (facultatif), demande. La base enregistre un
  dossier « ouvert » et l'écran le dit tel quel. « Mes demandes d'aide » : `mes_dossiers_support()`.
- L'application n'a que des clients connectés : le canal des visiteurs du site et son anti-robot (Cloudflare
  Turnstile) n'y sont jamais utilisés. Rien de la conversation n'est gardé sur le téléphone.
- Les phrases sont celles de la fenêtre du site, dans les quatre langues (`npm run essai` les compare au site).
- `modules.assistant` dans `config.js` : `false` cache la bulle et la ligne de Compte.
- La base doit avoir reçu `outils/goship-ai/sql/goship-ai-client.sql` (dépôt du site) et la fonction
  `assistant-client` être déployée ; sans la première, la liste « Mes demandes d'aide » ne s'affiche pas.

## Essais

Aucun essai ne touche la vraie base.

| Commande | Ce qu'elle prouve |
|---|---|
| `npm run essai` | lecteur de codes identique au site, validation, erreurs, journal sans secret, 4 langues complètes, configuration, aucun secret dans le dépôt |
| `python3 outils/essais-services/essai-mobile.py` (dépôt du site) | les requêtes exactes de l'application sur un vrai PostgREST : isolation client A / B par l'API directe, visiteur, pré-alertes (validation, doublon, double appui, clé d'envoi), factures et solde, téléphones, 10 000 colis |
| `npm run essai:web` | l'application de bout en bout (navigateur) sur la base d'essai : connexion, liens, accueil, pages, filtres, recherche, étapes, suivi, pré-alerte (double appui, réponse perdue, hors ligne), factures, isolation, hors ligne, panne, lenteur, session expirée, déconnexion, inscription, langue, accessibilité |
| `npm run essai:usage` | la mesure de l'usage dans le navigateur, d'après ce que la base a reçu : avant et après la connexion, l'interrupteur de Compte, la déconnexion, un compte de l'équipe, une base sans la fonction, rien du contenu des écrans |
| `npm run essai:assistant` | l'assistant GoShip dans le navigateur (doublure de la fonction `assistant-client`, vraie base d'essai pour le reste) : accès, ce qui part (session du client, langue, clé ; jamais le canal des visiteurs), fiche, choix, suivi d'un numéro, pas de réponse, panne, demande d'aide et sa liste, créole |
| `npm run controle:production` | les paquets Android et iOS de production : vraie base, aucune adresse d'essai, aucun secret |
| `essais/maestro/` (CI) | la **vraie application construite** sur émulateur Android et simulateur iOS : parcours client, session gardée après fermeture, liens profonds, pré-alerte, factures, déconnexion, caméra et notifications refusées |

Base d'essai sur votre machine (PostgREST 12 et `pip install pgserver`) :

```bash
# dans Goship-express-site
python3 outils/essais-services/essai-mobile.py --serveur
# dans ce dépôt
npm run essai:web          # CHROMIUM=/chemin/de/chrome si besoin
```

Comptes d'essai (base jetable uniquement) : `marie@exemple.com` / `marie-essai-1`,
`jean@exemple.com` / `jean-essai-1`, `employe@goship.test` / `employe-essai-1`,
`lea@exemple.com` / `lea-essai-1` (sans colis : `essai:web` lui donne 22 colis livrés, vérifie l'accueil et
l'historique, puis la supprime).

GitHub Actions (`.github/workflows/mobile.yml`) lance tout cela à chaque changement et
dépose les APK/AAB et l'application iOS dans l'onglet Actions (« Artifacts »).

## Construire : Android et iOS

Identifiants (ne pas les changer une fois publiés) : `com.goshipexpress.app` (Android et
iOS), schéma `goshipexpress`, nom « GoShip Express ».

Compatibilité (configuration actuelle) : Android 7.0 (API 24) et plus, cible API 36 ;
iOS 15.1 et plus ; iPhone (et iPad en mode iPhone).
Construction iOS : **Xcode 27** (Expo 57.1 ; Xcode 26 refuse `expo-modules-jsi`), d'où `macos-26` en CI.

### Avec EAS (builds des boutiques, signés)

```bash
npm install -g eas-cli
eas login                      # compte Expo de GoShip Express
# eas init : déjà fait, le projet EAS est dans app.json (extra.eas.projectId)
eas build --profile preview --platform android     # APK à installer pour tester
eas build --profile production --platform all      # AAB (Play) et IPA (App Store)
eas submit --profile production --platform all
```

Sans ordinateur, depuis GitHub : **Actions > « Construction EAS » > Run workflow**
(`.github/workflows/eas.yml`), en choisissant la plateforme et le profil. Il faut le
secret `EXPO_TOKEN` du dépôt (jeton d'accès du compte Expo, expo.dev > Account settings >
Access tokens). Le lien du fichier construit s'écrit dans le résumé du run. La première
construction iOS se fait depuis un ordinateur (`eas build -p ios`, connexion Apple) ; les
suivantes peuvent passer par le workflow. Le profil `production` ne se construit que
depuis `main`.

Profils (`eas.json`) : `development` (APK de débogage, simulateur), `preview`
(distribution interne), `production` (boutiques). Tous sur la base de production.
Les numéros de build sont tenus par EAS (`appVersionSource: remote`,
`autoIncrement`) : jamais deux fois le même. La version affichée (`1.0.2`) se change dans
`app.json` (`expo.version`) à chaque version publiée.

Signature : EAS crée et garde la clé Android (keystore) et les certificats Apple. Il faut
le compte Google Play Console (25 $ une fois) et le compte Apple Developer (99 $/an).

### Sans EAS (ce que fait la CI)

```bash
EXPO_PUBLIC_GOSHIP_ENV=production npx expo prebuild --platform android --clean
cd android && ./gradlew :app:assembleRelease :app:bundleRelease
```

Ces APK/AAB sont signés avec la clé de **débogage** du modèle Expo : bons pour essayer,
pas pour le Play Store. L'application iOS de la CI n'est **pas signée** (il faut le compte
Apple) : elle prouve que le projet compile pour iPhone, elle ne s'installe pas.

## Publier, mettre à jour, revenir en arrière

- **Mise à jour à distance (EAS Update, `expo-updates`)** : chaque fusion dans `main`
  qui touche l'application publie son code sur le canal `preview`
  (`.github/workflows/mise-a-jour.yml`, secret `EXPO_TOKEN`). Les téléphones qui ont une
  construction `preview` le téléchargent à l'ouverture et l'appliquent à l'ouverture
  suivante (au plus deux ouvertures, application fermée entre les deux). L'écran Compte
  affiche alors « mise à jour du 30/09 17:40 » à côté de la version. Le canal
  `production` (Google Play) ne reçoit rien automatiquement : on l'y publie à la main,
  depuis `main`, après l'essai sur l'APK (même workflow, Run workflow, canal production).
- **Ce qui passe par une mise à jour** : écrans, textes, couleurs, traductions, images,
  corrections dans le code JavaScript. **Ce qui demande une construction** : un module
  natif ajouté, une permission, l'icône, l'écran de démarrage, le nom, une version
  d'Expo. Dans ce cas, augmenter d'abord `version` dans `app.json` (1.0.1 → 1.0.2) :
  `runtimeVersion` suit la version (politique `appVersion`), si bien qu'une mise à jour
  ne va qu'aux constructions de la même version et n'atteint jamais un téléphone qui
  n'a pas le code natif qu'elle attend.
- **Nouvelle version des boutiques** : nouvelle version dans `app.json`,
  `eas build --profile production`, `eas submit`.
- **Google Play** : la marche à suivre complète (fiche, images, formulaires, test fermé)
  est dans [`boutique/play/README.md`](boutique/play/README.md).
- **Base d'abord** : une migration nécessaire à la nouvelle version s'exécute avant de
  publier l'application ; elle doit rester compatible avec la version précédente (les
  migrations du site n'ajoutent jamais rien de destructif ; `supabase-mobile.sql` garde
  l'ancien chemin de la pré-alerte ouvert).
- **Revenir en arrière** : Play Console → arrêter le déploiement progressif (« Halt
  rollout ») ou publier à nouveau le build précédent avec un numéro de build supérieur ;
  App Store Connect → retirer la version de la vente / publier le build précédent. Aucune
  donnée n'est sur le téléphone : rien à migrer.
- Déployer progressivement (Play : 10 %, 50 %, 100 % ; App Store : publication progressive
  sur 7 jours).

## Données personnelles

Traitées par l'application (toutes dans Supabase, jamais ailleurs) : nom, e-mail,
téléphone, pays, ville, adresse de livraison, code client, colis (description, poids,
magasin, suivi, étapes), pré-alertes (magasin, contenu, suivi, valeur), factures et
paiements, jeton de notification du téléphone (et sa plateforme, sa langue), langue.
Sur le téléphone : la session et le numéro d'installation (coffre-fort), la langue choisie, le choix
« Mesure de l'usage » et les signaux d'usage pas encore envoyés ; rien d'autre.
Transmission : HTTPS vers Supabase ; notifications par le service d'Expo (Apple, Google).
Aucune publicité, aucun pistage publicitaire, aucune localisation, aucun contact, aucun outil de
mesure tiers ; la mesure de l'usage va dans notre propre base (ci-dessous).
Suppression : **Compte > Supprimer mon compte**, dans l'application (exigé par l'App
Store et Google Play). La base efface nom, e-mail, téléphone et adresse, bloque la
connexion pour toujours, ferme les sessions, efface les téléphones et les pré-alertes en
attente ; les factures et l'historique des colis restent, sans coordonnées (obligation
comptable). La page « Fermer un compte » du site reste l'adresse web à déclarer aux
boutiques pour une demande faite hors de l'application. Le jeton du téléphone est aussi
effacé à chaque déconnexion. La politique de confidentialité (`confidentialite.html`) doit mentionner le
jeton de notification et la caméra (scan, aucune image gardée) — à vérifier par GoShip
Express. Pour les boutiques : « Data safety » (Play) et « App Privacy » (Apple) à remplir
avec cette liste.

### Mesure de l'usage

App Intelligence (dépôt du site : `docs/app-intelligence/`, migration
`outils/supabase-app-intelligence.sql`). L'application envoie à la base de courts signaux
d'usage, par lots de 50 au plus, deux secondes après le dernier et dès qu'elle passe en
arrière-plan : `app_opened` (premier plan, au plus un toutes les 30 s ; `froid` au
démarrage), `session_started` (démarrage, ou retour après plus de 30 min), `registration_started`
(écran d'inscription), `registration_completed` et `login_completed` (`email` ; `google` : un
compte créé il y a moins de 10 min est une inscription), `prealert_created` (l'identifiant
rendu par `creer_prealerte`), `tracking_viewed` (`colis` : un colis ouvert ; `suivi` : l'écran
de suivi ou un achat annoncé), `invoice_viewed` (`liste`, `detail`), `scanner_opened`,
`notification_opened` (son `type`). Rien du contenu des écrans : ni numéro, ni montant, ni
texte saisi ; une propriété hors de la liste n'est jamais envoyée (`lib/usage-regles.js`, copie
du catalogue de la base, comparée par `npm run essai`).

- Numéro d'installation : un UUID v4 tiré au premier lancement, rangé dans le coffre-fort ;
  aucun identifiant du téléphone ni publicitaire. Réinstaller en tire un nouveau.
- Sans compte, seuls `app_opened`, `session_started` et `registration_started` partent. Un
  événement ne part qu'avec la session qui l'a noté (sinon il est jeté) ; la file est vidée à
  la déconnexion. Un compte de l'équipe n'est pas mesuré.
- **Compte > Mesure de l'usage** : allumée d'office, éteinte d'un geste (décision D9-a du
  propriétaire) ; éteinte, la file est vidée et plus rien ne part de ce téléphone.
- `mesureUsage` dans `config.js` : `false` coupe tout et cache l'interrupteur. Une base qui n'a
  pas encore la migration répond « fonction absente » au premier envoi : la file est jetée et
  plus rien ne part jusqu'au prochain lancement, sans rien montrer au client.
- Version **1.0.2** (décision D10 du propriétaire : la mesure arrive par une nouvelle version des
  boutiques) : `runtimeVersion` suit la version, si bien qu'aucune mise à jour à distance ne la
  porte aux téléphones en 1.0.1.
- Avant de soumettre aux boutiques la version qui mesure : formulaires « Data safety » et
  « App Privacy » mis à jour (`docs/app-intelligence/D9-CONFIDENTIALITE.md` § 5 du dépôt du
  site), migration en production, section « Mesure de l'usage » de la politique de
  confidentialité publiée le même jour (`mesureUsage` du site).

## Ce qui manque avant la publication

- Compte Apple Developer et clé APNs (le compte Google Play existe, la clé FCM est posée).
- Essais sur un vrai iPhone ; sur Android, la version installée depuis le Play Store
  (caméra sur de vrais codes, notifications, Google).
- Contenu : adresses et horaires des agences de Port-au-Prince et Santo Domingo, moyens
  de paiement (banque, Azul, MonCash, NatCash) dans `config.js`. La fiche Google Play
  (textes, captures, bannière, formulaires) est prête dans `boutique/play/`.
- `outils/supabase-mobile.sql` et `outils/supabase-compte.sql` exécutés dans Supabase.

## Dépannage

| Symptôme | Cause probable |
|---|---|
| L'application de test parle à la vraie base | build sans `--clear` : utilisez les scripts npm ; `essais/controle-paquet.mjs` le détecte |
| « Pas encore en service » (notifications) | build sans projet EAS (`extra.eas.projectId` retiré d'`app.json`) |
| Rien ne s'affiche après la connexion (Expo Go) | vérifiez le réseau ; Expo Go ne gère pas les notifications, c'est normal |
| Pré-alerte : « déjà annoncé » | même numéro de suivi déjà en attente : c'est la base qui refuse le doublon |
| `essai:web` : « Base d'essai absente » | lancez `essai-mobile.py --serveur` dans le dépôt du site |
| Android : « cleartext HTTP not permitted » | seul l'APK d'essai de la CI autorise HTTP vers la base d'essai ; c'est voulu |
