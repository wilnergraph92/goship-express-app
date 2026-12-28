// GoShip AI : l'assistant des clients, dans l'application (demande du propriétaire du 28/12/2026).
//
// Le même assistant que la fenêtre « Une question ? » du site (assets/js/assistant-client.js du
// dépôt Goship-express-site), pour le client connecté :
//   - une question libre, envoyée à la fonction assistant-client avec la session du client
//     (lib/assistant.js). La réponse est montrée telle quelle : une fiche (son titre au-dessus du
//     texte), des fiches proposées (un bouton par fiche : l'appui pose son titre comme question),
//     le bouton du suivi d'un numéro de colis GoShip, ou « pas de réponse », qui met en avant
//     « Parler à une personne ». Sans fournisseur d'IA ni répondeur, la fonction répond
//     MODEL_UNAVAILABLE et l'écran le dit : rien n'est inventé ici ;
//   - « Parler à une personne » : le sujet, un numéro de colis ou de facture s'il veut, sa demande.
//     La base enregistre un dossier « ouvert » et l'écran le dit tel quel : personne ne l'a pris tant
//     que la base ne dit pas « pris en charge » ;
//   - « Mes demandes d'aide » : la liste et le statut que la base rend (mes_dossiers_support).
// L'assistant n'écrit rien d'autre : ni colis, ni facture, ni compte. Aucun chiffre n'est calculé ici.
// La conversation ne vit que le temps de l'écran : rien n'est gardé sur le téléphone.

import { useCallback, useEffect, useRef, useState } from 'react';
import { View, ScrollView, Pressable, TextInput, Keyboard, KeyboardAvoidingView, Platform, StyleSheet, ActivityIndicator } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import EnTete from '../components/EnTete';
import { couleurs, ombres, polices, rayons } from '../lib/theme';
import { Texte, Mono, Bouton, Champ, ChampChoix, Etiquette, Vide } from '../components/ui';
import { useLangue } from '../lib/i18n';
import { assistantActif, demanderAssistant, mesDossiersSupport } from '../lib/assistant';
import {
  MOTIFS, MESSAGE_MAX, REFERENCE_MAX, nouvelleCle, verifierQuestion, verifierDossier, codeErreur,
  lireReponse, lireDossiers,
} from '../lib/assistant-regles';

export default function Assistant() {
  const { t, langue } = useLangue();
  const marges = useSafeAreaInsets();
  const actif = assistantActif();
  const defilement = useRef(null);
  const clavier = useClavier();
  useEffect(() => {
    if (clavier.ouvert) setTimeout(() => defilement.current && defilement.current.scrollToEnd({ animated: true }), 80);
  }, [clavier.ouvert]);

  // Le fil : { qui: 'vous' | 'assistant', texte, genre?, titre?, choix?, numero?, erreur? }
  const [fil, setFil] = useState([]);
  const [question, setQuestion] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [conversation, setConversation] = useState(null);
  const [derniere, setDerniere] = useState('');
  const [enAvant, setEnAvant] = useState(false);

  // Parler à une personne
  const [humain, setHumain] = useState(false);
  const [motif, setMotif] = useState('colis');
  const [reference, setReference] = useState('');
  const [resume, setResume] = useState('');
  const [retourDossier, setRetourDossier] = useState(null); // { ok, texte }
  const cleDossier = useRef(nouvelleCle('aide'));

  // Mes demandes d'aide : undefined = la base ne les connaît pas (la liste ne se montre pas)
  const [dossiers, setDossiers] = useState(null);

  const texteErreur = (e) => t('ai.erreur_' + codeErreur(e));

  const lireDemandes = useCallback(() => {
    mesDossiersSupport().then((l) => setDossiers(l === undefined ? undefined : lireDossiers(l)), () => setDossiers(undefined));
  }, []);
  useEffect(() => { if (actif) lireDemandes(); }, [actif, lireDemandes]);

  const ajouter = (m) => {
    setFil((f) => f.concat(m));
    setTimeout(() => defilement.current && defilement.current.scrollToEnd({ animated: true }), 60);
  };

  async function poser(texte) {
    if (envoi) return;
    const message = String(texte == null ? '' : texte).trim();
    const refus = verifierQuestion(message);
    if (refus) { ajouter({ qui: 'assistant', texte: t('ai.erreur_' + refus), erreur: true }); return; }
    setEnvoi(true);
    setDerniere(message);
    setQuestion('');
    ajouter({ qui: 'vous', texte: message });
    try {
      const r = await demanderAssistant({ message, langue, cle: nouvelleCle(), conversation });
      if (r && r.conversation) setConversation(r.conversation);
      const lu = lireReponse(r);
      setEnAvant(lu.genre === 'aucune');
      ajouter({ qui: 'assistant', ...lu, texte: lu.texte || t('ai.erreur_inconnu') });
    } catch (e) {
      ajouter({ qui: 'assistant', texte: texteErreur(e), erreur: true });
    } finally {
      setEnvoi(false);
    }
  }

  function ouvrirHumain() {
    setRetourDossier(null);
    setResume((r) => r || derniere);
    setHumain(true);
    setTimeout(() => defilement.current && defilement.current.scrollToEnd({ animated: true }), 80);
  }

  async function transmettre() {
    if (envoi) return;
    const refus = verifierDossier({ resume, reference });
    if (refus) { setRetourDossier({ ok: false, texte: t('ai.erreur_' + refus) }); return; }
    setEnvoi(true);
    setRetourDossier(null);
    try {
      const r = await demanderAssistant({
        message: resume.trim(), action: 'dossier', motif, reference, langue, cle: cleDossier.current, conversation,
      });
      const numero = r && r.dossier ? r.dossier.numero : '';
      setRetourDossier({ ok: true, texte: t(r && r.deja ? 'ai.dossier_deja' : 'ai.dossier_ouvert', { numero }) });
      setHumain(false);
      setReference('');
      setResume('');
      cleDossier.current = nouvelleCle('aide');
      lireDemandes();
    } catch (e) {
      setRetourDossier({ ok: false, texte: texteErreur(e) });
      // Le texte corrigé est une autre demande : une autre clé
      if (['INVALID_SUMMARY', 'REFERENCE_NOT_FOUND', 'inconnu'].indexOf(codeErreur(e)) >= 0) cleDossier.current = nouvelleCle('aide');
    } finally {
      setEnvoi(false);
    }
  }

  if (!actif) {
    return (
      <View style={{ flex: 1, backgroundColor: couleurs.fond }}>
        <EnTete titre={t('ai.titre')} retour arrondi={false} bas={18} />
        <Vide icone="message-circle" titre={t('ai.titre')} texte={t('ai.erreur_ASSISTANT_DISABLED')} testID="assistant-eteint" />
      </View>
    );
  }

  return (
    // Sur iPhone, KeyboardAvoidingView comme avant (éprouvé sur simulateur) ; sur Android, le décalage de useClavier
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} onLayout={ANDROID ? clavier.surMesure : undefined}
      style={[{ flex: 1, backgroundColor: couleurs.fond }, ANDROID && { paddingBottom: clavier.decalage }]}>
      <EnTete titre={t('ai.titre')} retour arrondi={false} bas={18} />

      <ScrollView
        ref={defilement}
        contentContainerStyle={{ padding: 18, paddingBottom: 24, gap: 12 }}
        keyboardShouldPersistTaps="handled"
        testID="assistant"
      >
        <View style={[styles.intro, ombres.carte]}>
          <View style={styles.introIcone}><Feather name="message-circle" size={18} color={couleurs.accent} /></View>
          <Texte doux taille={13.5} style={{ flex: 1, lineHeight: 20 }} testID="assistant-intro">{t('ai.intro')}</Texte>
        </View>

        <View accessibilityLiveRegion="polite" style={{ gap: 10 }} testID="assistant-fil">
          {fil.map((m, i) => (
            <Bulle key={i} m={m} t={t} onChoix={poser} occupe={envoi} />
          ))}
          {envoi && !humain ? (
            <View style={[styles.bulle, styles.bulleAssistant, { flexDirection: 'row', gap: 8, alignItems: 'center' }]}>
              <ActivityIndicator size="small" color={couleurs.accent} />
            </View>
          ) : null}
        </View>

        {/* Parler à une personne */}
        <Pressable
          onPress={ouvrirHumain}
          style={[styles.humain, enAvant && styles.humainAvant]}
          accessibilityRole="button"
          testID="assistant-humain"
        >
          <Feather name="user" size={16} color={enAvant ? '#ffffff' : couleurs.nuit} />
          <Texte gras taille={14} style={{ color: enAvant ? '#ffffff' : couleurs.nuit }}>{t('ai.humain')}</Texte>
        </Pressable>

        {retourDossier && !humain ? (
          <Texte taille={13.5} style={{ color: retourDossier.ok ? couleurs.vert : couleurs.rouge, lineHeight: 20 }}
            accessibilityLiveRegion="polite" testID={retourDossier.ok ? 'assistant-dossier-enregistre' : 'assistant-dossier-erreur'}>
            {retourDossier.texte}
          </Texte>
        ) : null}

        {humain ? (
          <View style={[styles.carte, ombres.carte, { gap: 14 }]} testID="assistant-formulaire-dossier">
            <Texte doux taille={13.5} style={{ lineHeight: 20 }}>{t('ai.humain_intro')}</Texte>
            <ChampChoix
              etiquette={t('ai.motif')}
              options={MOTIFS.map((m) => ({ valeur: m, libelle: t('ai.motif_' + m) }))}
              valeur={motif}
              onChange={setMotif}
              testID="assistant-motif"
            />
            <Champ
              etiquette={t('ai.reference')}
              value={reference}
              onChangeText={setReference}
              maxLength={REFERENCE_MAX}
              autoCapitalize="characters"
              autoCorrect={false}
              testID="assistant-reference"
            />
            <Champ
              etiquette={t('ai.resume')}
              value={resume}
              onChangeText={setResume}
              maxLength={MESSAGE_MAX}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              testID="assistant-resume"
            />
            {retourDossier && !retourDossier.ok ? (
              <Texte taille={13} style={{ color: couleurs.rouge }} accessibilityLiveRegion="polite" testID="assistant-dossier-erreur">
                {retourDossier.texte}
              </Texte>
            ) : null}
            <Bouton titre={t('ai.transmettre')} icone="send" onPress={transmettre} occupe={envoi} testID="assistant-transmettre" />
            <Bouton titre={t('ai.annuler')} variante="secondaire" onPress={() => { setHumain(false); setRetourDossier(null); }} testID="assistant-annuler" />
          </View>
        ) : null}

        {/* Mes demandes d'aide */}
        {dossiers ? (
          <View style={[styles.carte, ombres.carte]} testID="assistant-demandes">
            <Etiquette>{t('ai.mes_demandes')}</Etiquette>
            {dossiers.length === 0 ? (
              <Texte doux taille={13.5} style={{ marginTop: 8 }} testID="assistant-aucune-demande">{t('ai.aucune_demande')}</Texte>
            ) : dossiers.map((d, i) => (
              <View key={d.numero} style={[styles.dossier, i > 0 && styles.dossierBord]} testID="assistant-dossier">
                <View style={{ flex: 1, gap: 2 }}>
                  <Mono taille={12.5}>{d.numero}</Mono>
                  <Texte doux taille={12.5}>{t('ai.motif_' + d.motif)}</Texte>
                </View>
                <Texte gras taille={12} style={[styles.statut, d.statut === 'resolu' || d.statut === 'ferme' ? styles.statutFini : null]}
                  testID={'assistant-statut-' + (d.statut || 'inconnu')}>
                  {d.statut ? t('ai.statut_' + d.statut) : d.statutBrut}
                </Texte>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>

      {/* La question */}
      {/* Sur Android, la hauteur du clavier que donne React Native ne compte pas la barre de navigation, qu'il
          recouvre aussi : la marge du bas reste, clavier ouvert ou non. */}
      <View style={[styles.saisie, { paddingBottom: Math.max(marges.bottom, 10) }]}>
        <TextInput
          value={question}
          onChangeText={setQuestion}
          placeholder={t('ai.question')}
          placeholderTextColor={couleurs.texteFaible}
          accessibilityLabel={t('ai.question')}
          maxLength={MESSAGE_MAX}
          multiline
          style={styles.zone}
          testID="assistant-question"
        />
        <Pressable
          onPress={() => poser(question)}
          disabled={envoi}
          style={({ pressed }) => [styles.envoyer, { opacity: envoi ? 0.5 : pressed ? 0.85 : 1 }]}
          accessibilityRole="button"
          accessibilityLabel={t('ai.envoyer')}
          accessibilityState={{ disabled: envoi, busy: envoi }}
          testID="assistant-envoyer"
        >
          <Feather name="send" size={18} color="#ffffff" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

// Le clavier ouvert : de combien remonter la zone de saisie pour qu'il ne la cache pas.
// Sur Android, l'affichage « bord à bord » (obligatoire depuis Expo 54) ne réduit plus la fenêtre quand le
// clavier s'ouvre : sans rien faire, le clavier recouvre le champ « Votre question », fixé en bas de l'écran.
// On remonte donc l'écran de la hauteur du clavier, moins ce dont la fenêtre aurait déjà rétréci (un
// téléphone qui la réduit encore : rien à ajouter), comme KeyboardAvoidingView le fait sur iPhone.
// Android seulement : sur iPhone et sur le web, rien n'est écouté et le décalage reste nul.
const ANDROID = Platform.OS === 'android';
function useClavier() {
  const [hauteurClavier, setHauteurClavier] = useState(0);
  const repos = useRef(0);
  const [hauteur, setHauteur] = useState(0);
  useEffect(() => {
    if (!ANDROID) return undefined;
    const montre = Keyboard.addListener('keyboardDidShow',
      (e) => setHauteurClavier(e && e.endCoordinates ? Math.max(0, e.endCoordinates.height || 0) : 0));
    const cache = Keyboard.addListener('keyboardDidHide', () => setHauteurClavier(0));
    return () => { montre.remove(); cache.remove(); };
  }, []);
  const surMesure = useCallback((e) => {
    const h = e.nativeEvent.layout.height;
    setHauteur(h);
    // La hauteur de l'écran clavier fermé : la plus grande vue (un clavier ne fait que la réduire)
    if (h > repos.current) repos.current = h;
  }, []);
  const dejaRetreci = hauteurClavier > 0 && repos.current > 0 ? Math.max(0, repos.current - hauteur) : 0;
  return {
    ouvert: hauteurClavier > 0,
    decalage: ANDROID ? Math.max(0, hauteurClavier - dejaRetreci) : 0,
    surMesure,
  };
}

// Un message du fil : la question du client, ou la réponse de l'assistant telle que la fonction l'a rendue
function Bulle({ m, t, onChoix, occupe }) {
  const vous = m.qui === 'vous';
  return (
    <View
      style={[styles.bulle, vous ? styles.bulleVous : styles.bulleAssistant, m.erreur && styles.bulleErreur]}
      testID={vous ? 'assistant-message-vous' : 'assistant-message'}
    >
      <Texte gras taille={11.5} style={{ color: vous ? couleurs.surNuit : couleurs.texteFaible, marginBottom: 3 }}>
        {vous ? t('ai.vous') : t('ai.reponse')}
      </Texte>
      {!vous && m.genre === 'reponse' && m.titre ? (
        <Texte gras taille={14} style={{ marginBottom: 4 }} testID="assistant-fiche">{m.titre}</Texte>
      ) : null}
      <Texte taille={14} style={{ color: vous ? '#ffffff' : m.erreur ? couleurs.rouge : couleurs.texte, lineHeight: 21 }}
        selectable>
        {m.texte}
      </Texte>
      {!vous && m.genre === 'choix' && m.choix && m.choix.length ? (
        <View style={{ gap: 8, marginTop: 10 }}>
          {m.choix.map((c) => (
            <Pressable key={c.id || c.titre} onPress={() => onChoix(c.titre)} disabled={occupe}
              style={({ pressed }) => [styles.choix, { opacity: pressed ? 0.8 : 1 }]}
              accessibilityRole="button" testID="assistant-choix">
              <Texte gras taille={13.5} style={{ flex: 1, color: couleurs.nuit }}>{c.titre}</Texte>
              <Feather name="chevron-right" size={16} color={couleurs.texteFaible} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {!vous && m.genre === 'suivi' && m.numero ? (
        <Pressable onPress={() => router.push({ pathname: '/suivi', params: { numero: m.numero } })}
          style={({ pressed }) => [styles.choix, { marginTop: 10, opacity: pressed ? 0.8 : 1 }]}
          accessibilityRole="button" testID="assistant-voir-suivi">
          <Feather name="map-pin" size={15} color={couleurs.accent} />
          <Texte gras taille={13.5} style={{ flex: 1, color: couleurs.nuit }}>{t('ai.voir_suivi')}</Texte>
          <Mono taille={12}>{m.numero}</Mono>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  intro: {
    flexDirection: 'row', gap: 12, alignItems: 'flex-start', padding: 15,
    backgroundColor: couleurs.carte, borderRadius: 18, borderWidth: 1, borderColor: couleurs.bord,
  },
  introIcone: {
    width: 34, height: 34, borderRadius: 11, backgroundColor: couleurs.accentDoux,
    alignItems: 'center', justifyContent: 'center',
  },
  carte: {
    padding: 16, backgroundColor: couleurs.carte, borderRadius: 18, borderWidth: 1, borderColor: couleurs.bord,
  },
  bulle: { maxWidth: '88%', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 18 },
  bulleVous: { alignSelf: 'flex-end', backgroundColor: couleurs.nuit, borderBottomRightRadius: 6 },
  bulleAssistant: {
    alignSelf: 'flex-start', backgroundColor: couleurs.carte, borderWidth: 1, borderColor: couleurs.bord, borderBottomLeftRadius: 6,
  },
  bulleErreur: { borderColor: 'rgba(192,57,43,0.35)', backgroundColor: '#fff6f5' },
  choix: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 12,
    borderRadius: 12, borderWidth: 1, borderColor: couleurs.bordFort, backgroundColor: couleurs.fond,
  },
  humain: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingVertical: 10, paddingHorizontal: 14, borderRadius: rayons.pastille,
    borderWidth: 1.5, borderColor: couleurs.bordFort, backgroundColor: couleurs.carte,
  },
  humainAvant: { backgroundColor: couleurs.accent, borderColor: couleurs.accent },
  dossier: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  dossierBord: { borderTopWidth: 1, borderTopColor: '#f1f4fa' },
  statut: {
    color: couleurs.ambre, backgroundColor: 'rgba(180,83,9,0.10)', paddingVertical: 4, paddingHorizontal: 9,
    borderRadius: rayons.pastille, overflow: 'hidden', maxWidth: 170, textAlign: 'center',
  },
  statutFini: { color: couleurs.vert, backgroundColor: 'rgba(14,159,110,0.12)' },
  saisie: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 10, paddingTop: 10, paddingHorizontal: 14,
    backgroundColor: couleurs.carte, borderTopWidth: 1, borderTopColor: couleurs.bord,
  },
  zone: {
    flex: 1, minHeight: 46, maxHeight: 120, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12,
    borderRadius: rayons.champ, borderWidth: 1.5, borderColor: couleurs.bordFort, backgroundColor: couleurs.fond,
    fontFamily: polices.corps, fontSize: 15, color: couleurs.texte,
  },
  envoyer: {
    width: 46, height: 46, borderRadius: 15, backgroundColor: couleurs.accent,
    alignItems: 'center', justifyContent: 'center', ...ombres.bouton,
  },
});
