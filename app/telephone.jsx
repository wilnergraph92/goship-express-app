// Confirmer son numéro de téléphone, ou en changer, par un code reçu par SMS.
//
// Même chemin que « Mon compte » du site (outils/supabase-comptes-uniques.sql) : la base dit si le
// numéro est lisible et libre (preparer_telephone, qui compte chaque demande), Supabase Auth envoie
// et vérifie le code (fournisseur SMS : Twilio Verify, réglé dans Supabase), puis la base recopie le
// numéro dans le profil, marqué vérifié. L'application ne décide de rien : un numéro peut-être déjà
// pris reçoit la réponse neutre, et aucun SMS ne part.

import { useEffect, useRef, useState } from 'react';
import { View, ScrollView, KeyboardAvoidingView, Platform, Pressable } from 'react-native';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import EnTete from '../components/EnTete';
import { Texte, Bouton, Champ } from '../components/ui';
import { couleurs } from '../lib/theme';
import { useLangue } from '../lib/i18n';
import { useSession } from '../lib/session';
import { preparerTelephone, envoyerCodeTelephone, verifierCodeTelephone, reconnecter } from '../lib/api';
import { classer, messageErreur } from '../lib/erreurs';
import { normaliserTelephone, afficherTelephone, telephoneValide } from '../lib/identite';

// Les refus de Supabase Auth, déjà nommés par lib/api.js (erreurTelephone)
const CLE_ERREUR_SMS = {
  'code-invalide': 'tel.code_invalide',
  'sms-echec': 'tel.sms_echec',
  'sms-ferme': 'tel.sms_ferme',
  'telephone-indisponible': 'err.PHONE_ALREADY_USED',
};

export default function Telephone() {
  const { t } = useLangue();
  const { profil, rafraichirProfil } = useSession();

  const [numero, setNumero] = useState(() => afficherTelephone(profil?.telephone || ''));
  const [motDePasse, setMotDePasse] = useState('');
  const [avecMotDePasse, setAvecMotDePasse] = useState(false);
  const [code, setCode] = useState('');
  const [envoye, setEnvoye] = useState(''); // le numéro (E.164) qui a reçu le code
  const [erreur, setErreur] = useState('');
  const [confirme, setConfirme] = useState(false);
  const [occupe, setOccupe] = useState(false);
  // « Renvoyer le code » après une minute (la base compte aussi chaque demande)
  const [reste, setReste] = useState(0);
  const minuterie = useRef(null);

  useEffect(() => () => clearInterval(minuterie.current), []);

  function phrase(err) {
    if (err && CLE_ERREUR_SMS[err.code]) return t(CLE_ERREUR_SMS[err.code]);
    return messageErreur(err, t);
  }

  function attendreRenvoi() {
    clearInterval(minuterie.current);
    setReste(60);
    minuterie.current = setInterval(() => {
      setReste((r) => {
        if (r <= 1) { clearInterval(minuterie.current); return 0; }
        return r - 1;
      });
    }, 1000);
  }

  // Préparer (lisible, libre, pas trop de demandes), puis faire partir le SMS
  async function preparerEtEnvoyer(texte) {
    const r = await preparerTelephone(texte);
    // Numéro peut-être pris : la même réponse neutre qu'à l'inscription, et aucun SMS ne part
    if (r === undefined || r === null) { const e = new Error('sms-ferme'); e.code = 'sms-ferme'; throw e; }
    if (!r.ok) { const e = new Error('telephone-indisponible'); e.code = 'telephone-indisponible'; throw e; }
    await envoyerCodeTelephone(r.telephone);
    setEnvoye(r.telephone);
    setCode('');
    attendreRenvoi();
  }

  async function envoyer() {
    if (occupe) return;
    setErreur('');
    if (!telephoneValide(numero, profil?.pays)) { setErreur(t('tel.champ')); return; }
    setOccupe(true);
    try {
      if (avecMotDePasse) await reconnecter(motDePasse);
      await preparerEtEnvoyer(normaliserTelephone(numero, profil?.pays));
    } catch (err) {
      // Changer de numéro demande une connexion récente : le mot de passe, retapé
      if (classer(err).code === 'REAUTH_REQUIRED') setAvecMotDePasse(true);
      setErreur(phrase(err));
    } finally {
      setOccupe(false);
    }
  }

  async function renvoyer() {
    if (occupe || reste > 0 || !envoye) return;
    setErreur('');
    setOccupe(true);
    try {
      await preparerEtEnvoyer(envoye);
    } catch (err) {
      setErreur(phrase(err));
    } finally {
      setOccupe(false);
    }
  }

  async function confirmer() {
    if (occupe) return;
    setErreur('');
    if (!/^[0-9]{4,8}$/.test(code.replace(/\s/g, ''))) { setErreur(t('tel.code_invalide')); return; }
    setOccupe(true);
    try {
      await verifierCodeTelephone(envoye, code);
      clearInterval(minuterie.current);
      await rafraichirProfil();
      setConfirme(true);
    } catch (err) {
      setErreur(phrase(err));
    } finally {
      setOccupe(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: couleurs.fond }}>
      <EnTete titre={t('tel.verifier')} retour />

      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        {confirme ? (
          <>
            <View accessibilityLiveRegion="polite" testID="tel-ok"
              style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 13, borderRadius: 14, backgroundColor: 'rgba(14,159,110,0.08)' }}>
              <Feather name="check-circle" size={18} color={couleurs.vert} />
              <Texte taille={13.5} style={{ flex: 1, lineHeight: 19 }}>{t('tel.ok')}</Texte>
            </View>
            <Bouton titre={t('gen.fermer')} icone="check" onPress={() => router.back()} testID="tel-fermer" />
          </>
        ) : !envoye ? (
          <>
            <Champ etiquette={t('in.telephone')} value={numero} onChangeText={(v) => { setNumero(v); setErreur(''); }}
              keyboardType="phone-pad" autoComplete="tel" maxLength={40} testID="tel-numero" />
            {avecMotDePasse ? (
              <Champ etiquette={t('tel.mdp')} value={motDePasse} onChangeText={(v) => { setMotDePasse(v); setErreur(''); }}
                secureTextEntry autoCapitalize="none" autoComplete="current-password" maxLength={72} testID="tel-mdp" />
            ) : null}
            {erreur ? <Erreur texte={erreur} /> : null}
            <Bouton titre={t('tel.envoyer')} icone="send" onPress={envoyer} occupe={occupe} testID="tel-envoyer" />
          </>
        ) : (
          <>
            <Texte taille={13.5} style={{ lineHeight: 19 }} testID="tel-envoye">
              {t('tel.code_envoye', { numero: afficherTelephone(envoye) })}
            </Texte>
            <Champ etiquette={t('tel.code')} value={code} onChangeText={(v) => { setCode(v); setErreur(''); }}
              keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" maxLength={8} testID="tel-code" />
            {erreur ? <Erreur texte={erreur} /> : null}
            <Bouton titre={t('tel.confirmer')} icone="check" onPress={confirmer} occupe={occupe} testID="tel-confirmer" />
            <Pressable onPress={renvoyer} disabled={reste > 0 || occupe} accessibilityRole="button"
              accessibilityState={{ disabled: reste > 0 || occupe }} style={{ alignItems: 'center', paddingVertical: 10 }}
              testID="tel-renvoyer">
              <Texte gras doux taille={13.5} style={{ opacity: reste > 0 ? 0.5 : 1 }}>
                {t('tel.renvoyer') + (reste > 0 ? ' (' + reste + ')' : '')}
              </Texte>
            </Pressable>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Erreur({ texte }) {
  return (
    <View accessibilityLiveRegion="polite" testID="tel-erreur"
      style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 13, borderRadius: 14, backgroundColor: 'rgba(192,57,43,0.07)' }}>
      <Feather name="alert-circle" size={18} color={couleurs.rouge} />
      <Texte taille={13.5} style={{ flex: 1, lineHeight: 19 }}>{texte}</Texte>
    </View>
  );
}
