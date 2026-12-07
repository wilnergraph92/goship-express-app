// Sexe et document d'identité demandés à l'inscription, comme sur le site.
//
// Ces vérifications devancent la base (lire_sexe, lire_type_document et lire_numero_document,
// outils/supabase-identite.sql) : c'est elle qui décide, et elle ignore sans refuser tout ce
// qu'elle ne comprend pas. Seul le TYPE (passeport, cedula) et le numéro sont envoyés.

export const SEXES = ['M', 'F'];
export const DOCUMENTS = ['passeport', 'cedula'];

// Le numéro tel que la base le range : sans espaces, points ni tirets, en majuscules.
// Un passeport : lettres et chiffres, 5 à 20 signes. Une cédula : chiffres seulement, 6 à 15.
// Vide si le numéro est illisible pour ce document.
export function numeroDocument(type, texte) {
  const n = String(texte == null ? '' : texte).replace(/[\s.\-]/g, '').toUpperCase();
  if (type === 'passeport') return /^[A-Z0-9]{5,20}$/.test(n) ? n : '';
  if (type === 'cedula') return /^[0-9]{6,15}$/.test(n) ? n : '';
  return '';
}

// Le numéro de téléphone d'exemple de chaque pays, comme sur le site
export const TELEPHONE_EXEMPLE = { HT: '+509 3712 3456', DO: '+1 809 555 0147', US: '+1 305 555 0147' };

// Un nom et un prénom au moins, comme le formulaire du site
export function nomComplet(texte) {
  return String(texte || '').trim().split(/\s+/).filter(Boolean).length >= 2;
}

// Le numéro au format international (« +50937123456 »), ou null s'il n'est pas lisible.
// Copie de normaliser_telephone (outils/supabase-comptes-uniques.sql du site) et de
// normaliserTelephone (assets/js/api.js) : un numéro et un seul par compte, comparé sous cette
// forme. Sans indicatif, le pays du profil le donne (HT : 8 chiffres, DO et US : 10).
// La base refait ce calcul et décide : ceci ne sert qu'à prévenir le client avant l'envoi.
export function normaliserTelephone(telephone, pays) {
  const v = String(telephone == null ? '' : telephone).trim();
  const p = String(pays == null ? '' : pays).trim().toUpperCase();
  if (!v || !/^[0-9+()./\s-]+$/.test(v) || v.length > 40) return null;
  let c = v.replace(/\D/g, '');
  const international = v.charAt(0) === '+' || c.slice(0, 2) === '00';
  if (c.slice(0, 2) === '00') c = c.slice(2);
  if (!international) {
    if (p === 'HT' && c.length === 8) c = '509' + c;
    else if ((p === 'DO' || p === 'US') && c.length === 10) c = '1' + c;
    else if (c.length === 11 && c.slice(0, 3) === '509') { /* « 509 3000 0000 » sans le + */ }
    else if (c.length === 11 && c.charAt(0) === '1') { /* « 1 809 555 0100 » */ }
    else if (!p && c.length === 8) c = '509' + c; // les anciens profils sans pays sont haïtiens
    else return null;
  }
  if (c.slice(0, 3) === '509') return /^509[2-9][0-9]{7}$/.test(c) ? '+' + c : null;
  if (c.charAt(0) === '1') return /^1[2-9][0-9]{2}[2-9][0-9]{6}$/.test(c) ? '+' + c : null;
  return /^[2-9][0-9]{7,14}$/.test(c) ? '+' + c : null;
}

// Un numéro lisible pour la base, avec le pays choisi (comme le formulaire du site)
export function telephoneValide(texte, pays) {
  return normaliserTelephone(texte, pays) !== null;
}

// « +509 3712 3456 », « +1 809 555 0147 » : un numéro rangé au format international, lisible
// à l'écran (copie d'afficherTelephone du site) ; ce qui n'en a pas la forme reste tel quel
export function afficherTelephone(v) {
  const t = String(v || '');
  let m;
  if ((m = /^\+509(\d{4})(\d{4})$/.exec(t))) return '+509 ' + m[1] + ' ' + m[2];
  if ((m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(t))) return '+1 ' + m[1] + ' ' + m[2] + ' ' + m[3];
  return t;
}
