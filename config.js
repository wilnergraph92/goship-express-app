// Réglages de l'application GoShip Express.
//
// La clé « publiable » est prévue pour être lue par les clients : elle ne donne accès
// qu'à ce que les règles de sécurité de Supabase autorisent (comme sur le site).
// Aucun autre secret ne doit jamais apparaître ici : ni clé « service_role », ni mot de
// passe, ni clé d'un service de paiement, d'e-mail ou de WhatsApp. Tout ce fichier part
// dans l'application publiée, lisible par n'importe qui.
//
// Environnements (choisis au moment de construire l'application, jamais par l'utilisateur) :
//   production  la vraie base — par défaut, et dans tout build des boutiques (eas.json)
//   essai       une base jetable sur la machine d'essai (essais automatiques seulement) :
//               son adresse vient de EXPO_PUBLIC_SUPABASE_URL, fixée au moment du build,
//               si bien qu'aucune adresse locale n'entre dans l'application de production.
// Il n'existe pas (encore) de base de préproduction : le profil « preview » d'eas.json
// utilise la production. Voir README.md, « Environnements ».

const PRODUCTION = {
  supabaseUrl: 'https://gpfdyslysqjmojgzggib.supabase.co',
  supabaseKey: 'sb_publishable_zdlM4FPqlwq-145lrVeYpw_rHqB7Drt',
};

// Expo remplace process.env.EXPO_PUBLIC_… par sa valeur au moment du build
const environnement = process.env.EXPO_PUBLIC_GOSHIP_ENV || 'production';
if (environnement !== 'production' && environnement !== 'essai') {
  throw new Error('Environnement inconnu : ' + environnement);
}
const serveur = environnement === 'essai'
  ? { supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL, supabaseKey: 'cle-publique-essai' }
  : PRODUCTION;

export default {
  environnement,
  ...serveur,

  // Le site : pages de réinitialisation du mot de passe et de fermeture du compte
  siteUrl: 'https://goshipexpress.net/',

  // Coordonnées affichées dans l'application
  telephone: '+18495386262',
  telephoneAffiche: '+1 849 538-6262',
  whatsapp: '18495386262',
  email: 'infos@goshipexpress.net',
  horaires: 'Lun–Sam · 8h–18h',

  // Pages de l'entreprise sur les réseaux sociaux (écran Compte, « Suivez-nous »),
  // les mêmes que dans le bas de page du site. Adresses sans paramètres de partage.
  reseaux: {
    facebook: 'https://www.facebook.com/goshipexpress',
    instagram: 'https://www.instagram.com/goshipexpressllc',
    tiktok: 'https://www.tiktok.com/@goshipexpress.net',
  },

  // Adresse de réception en Floride : la même pour tous les clients, exactement comme
  // Goship Express l'a fournie (les mêmes valeurs que « Votre adresse en Floride » du site).
  // Seuls le nom et le code client changent : ils viennent du compte connecté (lib/adresse.js).
  // Les noms des champs restent en anglais : ce sont ceux des formulaires des magasins.
  adresseMiami: {
    ligne1: '8140 NW 74th Ave Unit 3',
    ligne2: 'ABX-46780',
    ville: 'Medley',
    etat: 'Florida',
    zip: '33166',
    pays: 'United States',
    telephone: '786 525-2944',
  },

  // Mesure de l'usage (App Intelligence) : de courts signaux d'usage envoyés à la base,
  // jamais le contenu d'un écran (lib/usage.js). Le client l'éteint dans Compte > Mesure
  // de l'usage. Rien ne part tant que la base n'a pas reçu outils/supabase-app-intelligence.sql
  // (dépôt du site) : le premier envoi le découvre et l'application n'insiste pas. À
  // construire pour les boutiques seulement après la mise à jour de leurs formulaires de
  // confidentialité (docs/app-intelligence/D9-CONFIDENTIALITE.md du dépôt du site, § 5).
  // Mettez false pour ne rien envoyer et cacher l'interrupteur.
  mesureUsage: true,

  // Ce que voient les clients. Les factures, leurs paiements et le solde viennent de la
  // base (mes_factures, mon_resume), comme dans l'espace client du site. Mettez
  // « factures: false » pour cacher l'onglet Factures et l'écran de paiement.
  modules: {
    factures: true,
    // GoShip AI, l'assistant des clients (app/assistant.jsx) : la même fonction que la fenêtre
    // « Une question ? » du site (assistantClient: true dans son config.js). Il répond avec les
    // fiches approuvées et n'écrit rien d'autre que les demandes d'aide. Mettez « assistant:
    // false » pour cacher le bouton de l'accueil et la ligne de Compte.
    assistant: true,
  },

  // Moyens de paiement des factures.
  // Les valeurs entre crochets restent à compléter : l'application les montre
  // « à compléter » et ne les propose pas à la copie.
  paiement: {
    // Paiement par carte (Visa, Mastercard).
    // Le jour où Azul est prêt : collez son lien dans « carteLien » et remplacez
    // « fournisseur » par 'azul'. Rien d'autre à changer dans l'application.
    fournisseur: 'paypal',                       // 'paypal' ou 'azul'
    carteLien: '',                               // lien de paiement d'Azul
    carteEmail: 'goshipexpressllc@gmail.com',    // compte PayPal qui encaisse
    carteDevise: 'USD',
    moyens: [
      { id: 'banque', nom: 'Compte bancaire', valeur: '[BANQUE ET NUMÉRO DE COMPTE]', icone: 'home' },
      { id: 'azul', nom: 'Azul', valeur: '[LIEN OU NUMÉRO AZUL]', icone: 'credit-card' },
      { id: 'moncash', nom: 'MonCash', valeur: '[NUMÉRO MONCASH]', icone: 'smartphone' },
      { id: 'natcash', nom: 'NatCash', valeur: '[NUMÉRO NATCASH]', icone: 'smartphone' },
    ],
  },

  // Agences. Une adresse entre crochets n'est pas encore connue : l'application écrit
  // « adresse communiquée sur demande » et ne propose pas d'itinéraire.
  agences: [
    {
      id: 'miami',
      ville: 'Miami — Medley',
      adresse: '8140 NW 74th Ave Unit 3\nMedley, Florida 33166',
      horaires: 'Lun–Sam · 8h–18h',
      telephone: '+18495386262',
      carte: '8140 NW 74th Ave Unit 3, Medley, FL 33166',
    },
    {
      id: 'pap',
      ville: 'Port-au-Prince',
      adresse: '[ADRESSE DE L’AGENCE]',
      horaires: '[HORAIRES]',
      telephone: '+18495386262',
      carte: 'Port-au-Prince, Haïti',
    },
    {
      id: 'sdq',
      ville: 'Santo Domingo',
      adresse: '[ADRESSE DE L’AGENCE]',
      horaires: '[HORAIRES]',
      telephone: '+18495386262',
      carte: 'Santo Domingo, République dominicaine',
    },
  ],
};

// Une valeur « [À COMPLÉTER] » laissée dans ce fichier
export function aCompleter(valeur) {
  return !valeur || /^\[.*\]$/.test(String(valeur).trim());
}
