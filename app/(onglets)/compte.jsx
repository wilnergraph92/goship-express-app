// Mon compte : code client, historicité (les colis livrés), réglages, langue, notifications,
// aide, réseaux sociaux et déconnexion.

import { useEffect, useRef, useState } from 'react';
import { View, ScrollView, Pressable, Linking, ActivityIndicator, Switch, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Feather, FontAwesome5 } from '@expo/vector-icons';
import config from '../../config';
import { couleurs, rayons, ombres, polices } from '../../lib/theme';
import { Titre, Texte, Mono, Etiquette } from '../../components/ui';
import { useLangue, LANGUES } from '../../lib/i18n';
import { useSession, poserAvisConnexion } from '../../lib/session';
import { majProfil, supprimerMonCompte } from '../../lib/api';
import { messageErreur } from '../../lib/erreurs';
import { pageDuSite } from '../../lib/format';
import { activerNotifications, etatNotifications, surEtatNotifications } from '../../lib/notifications';
import { mesureDisponible, choixMesure, choisirMesure, surChoixMesure } from '../../lib/usage';
import { assistantActif } from '../../lib/assistant';

// « 1.0.0 (3) » : la version affichée dans les boutiques, et le numéro de build
function version() {
  const e = Constants.expoConfig || {};
  const build = (e.ios && e.ios.buildNumber) || (e.android && e.android.versionCode);
  return (e.version || '') + (build ? ` (${build})` : '');
}

// « 30/09 17:40 » : la date de la mise à jour reçue (EAS Update) que le téléphone
// fait tourner, pour savoir d'un coup d'œil si la dernière est arrivée. Rien quand
// l'application tourne sur le code de sa construction (ou dans un navigateur).
function dateMiseAJour() {
  if (Updates.isEmbeddedLaunch || !Updates.createdAt) return '';
  const d = new Date(Updates.createdAt);
  const deux = (n) => String(n).padStart(2, '0');
  return `${deux(d.getDate())}/${deux(d.getMonth() + 1)} ${deux(d.getHours())}:${deux(d.getMinutes())}`;
}

// Les réseaux sociaux, dans l'ordre du bas de page du site. Les logos sont ceux de
// Font Awesome (marques), fournis avec @expo/vector-icons : rien à installer.
const RESEAUX = [
  { cle: 'facebook', nom: 'Facebook' },
  { cle: 'instagram', nom: 'Instagram' },
  { cle: 'tiktok', nom: 'TikTok' },
];

export default function Compte() {
  const { t, langue, changerLangue } = useLangue();
  const { profil, deconnexion, rafraichirProfil } = useSession();
  const marges = useSafeAreaInsets();
  const [choixLangue, setChoixLangue] = useState(false);
  const [confirmer, setConfirmer] = useState(false);
  const [notif, setNotif] = useState(etatNotifications());
  const [details, setDetails] = useState(false);
  // Supprimer mon compte : la question, l'envoi en cours, le refus de la base
  const [supprimer, setSupprimer] = useState(false);
  const [suppression, setSuppression] = useState(false);
  const [refusSuppression, setRefusSuppression] = useState('');
  const defilement = useRef(null);
  // Mesure de l'usage (D9-a) : allumée d'office, éteinte d'un geste ; rien ne part plus de ce téléphone
  const [mesure, setMesure] = useState(null);

  useEffect(() => surEtatNotifications(setNotif), []);
  useEffect(() => {
    if (!mesureDisponible()) return undefined;
    let vivant = true;
    choixMesure().then((v) => { if (vivant) setMesure(v); });
    const fin = surChoixMesure((v) => { if (vivant) setMesure(v); });
    return () => { vivant = false; fin(); };
  }, []);
  // La question « Se déconnecter ? » s'ouvre à la place du bouton, en bas de la page : sur
  // un petit écran elle tomberait sous la barre d'onglets, on la fait venir sous les yeux
  useEffect(() => {
    if (confirmer || supprimer) setTimeout(() => defilement.current?.scrollToEnd({ animated: true }), 0);
  }, [confirmer, supprimer]);

  const initiales = (profil?.nom_complet || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((m) => m[0].toUpperCase())
    .join('');

  async function poserLangue(code) {
    changerLangue(code);
    setChoixLangue(false);
    if (profil?.id) {
      try { await majProfil(profil.id, { langue: code }); await rafraichirProfil(); } catch (e) { /* sans effet sur l'affichage */ }
    }
  }

  // Refusées : seul le réglage du téléphone peut les rouvrir ; sinon, on (re)demande
  function notifications() {
    if (notif === 'refusee') Linking.openSettings().catch(() => {});
    else if (notif === 'inconnue' || notif === 'erreur') activerNotifications(langue).catch(() => {});
  }

  async function seDeconnecter() {
    await deconnexion();
    router.replace('/connexion');
  }

  // La base supprime (ou refuse, avec la raison) ; rien n'est annoncé sans sa réponse.
  // Supprimé : la session de ce téléphone est fermée, l'écran de connexion le dit.
  async function supprimerLeCompte() {
    if (suppression) return;
    setSuppression(true);
    setRefusSuppression('');
    try {
      await supprimerMonCompte();
      poserAvisConnexion('cp.supprime');
      await deconnexion().catch(() => {});
      router.replace('/connexion');
    } catch (e) {
      setRefusSuppression(messageErreur(e, t));
      setSuppression(false);
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: couleurs.fond }}>
      <View style={[styles.entete, { paddingTop: marges.top + 16 }]}>
        <View style={styles.halo} pointerEvents="none" />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={styles.avatar}>
            <Texte style={{ fontFamily: polices.titre, fontSize: 21, color: '#ffffff' }}>{initiales || '·'}</Texte>
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Titre taille={20} couleur="#ffffff" numberOfLines={1}>{profil?.nom_complet || ''}</Titre>
            <Texte taille={12.5} style={{ color: couleurs.surNuit }} numberOfLines={1} testID="compte-email">{profil?.email || ''}</Texte>
          </View>
        </View>

        {profil?.code ? (
          <View style={styles.boiteCode}>
            <View style={{ gap: 3 }}>
              <Etiquette couleur={couleurs.surNuit}>{t('cp.code')}</Etiquette>
              <Mono taille={15} couleur="#ffffff">{profil.code}</Mono>
            </View>
            <Pressable
              onPress={() => Clipboard.setStringAsync(profil.code)}
              style={styles.rondClair}
              accessibilityRole="button"
              accessibilityLabel={t('gen.copier') + ' ' + t('cp.code')}
            >
              <Feather name="copy" size={18} color="#ffffff" />
            </Pressable>
          </View>
        ) : null}
      </View>

      <ScrollView ref={defilement} contentContainerStyle={{ padding: 18, paddingBottom: 30 }}>
        <View style={[styles.liste, ombres.carte]}>
          <Ligne icone="user" titre={t('cp.infos')} onPress={() => setDetails((v) => !v)} ouvert={details} />
          {details ? (
            <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 4 }}>
              {[profil?.nom_complet, profil?.email, profil?.telephone, [profil?.adresse, profil?.ville, profil?.pays].filter(Boolean).join(', ')]
                .filter(Boolean).map((l, i) => <Texte key={i} doux taille={13.5}>{l}</Texte>)}
              <Pressable onPress={() => router.push('/profil')} accessibilityRole="button" testID="compte-modifier"
                style={{ alignSelf: 'flex-start', paddingVertical: 8 }}>
                <Texte gras taille={13.5} style={{ color: couleurs.accent }}>{t('cp.modifier')}</Texte>
              </Pressable>
            </View>
          ) : null}
          <Ligne icone="map-pin" titre={t('ad.titre')} onPress={() => router.push('/adresse')} id="compte-adresse" />
          <Ligne icone="gift" titre={t('av.ligne')} onPress={() => router.push('/avantages')} id="compte-avantages" />
          <Ligne icone="clock" titre={t('hi.titre')} onPress={() => router.push('/historicite')} id="compte-historicite" />
          <Ligne icone="bell" titre={t('cp.notifications')} valeur={t('cp.notif.' + notif)} onPress={notifications} id="compte-notifications" />
          <Ligne icone="globe" titre={t('cp.langue')} valeur={LANGUES.find((l) => l.code === langue)?.nom} onPress={() => setChoixLangue((v) => !v)} ouvert={choixLangue} />
          {choixLangue ? (
            <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 8 }}>
              {LANGUES.map((l) => (
                <Pressable
                  key={l.code}
                  onPress={() => poserLangue(l.code)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: langue === l.code }}
                  style={[styles.choix, langue === l.code && { backgroundColor: couleurs.accentDoux, borderColor: couleurs.accent }]}
                  testID={'langue-' + l.code}
                >
                  <Texte gras taille={14}>{l.nom}</Texte>
                  {langue === l.code ? <Feather name="check" size={17} color={couleurs.accent} /> : null}
                </Pressable>
              ))}
            </View>
          ) : null}
          <Ligne icone="home" titre={t('cp.agences')} onPress={() => router.push('/agences')} />
          {assistantActif() ? (
            <Ligne icone="message-square" titre={t('ai.titre')} onPress={() => router.push('/assistant')} id="compte-assistant" />
          ) : null}
          <Ligne
            icone="message-circle"
            titre={t('cp.aide')}
            onPress={() => Linking.openURL(`https://wa.me/${config.whatsapp}`).catch(() => {})}
          />
          <Ligne icone="shield" titre={t('cp.confidentialite')} onPress={() => Linking.openURL(config.siteUrl + 'confidentialite.html').catch(() => {})} />
          {/* Informations légales et certificats de la société : page publique du site, dans la
              langue choisie ici (demande du propriétaire du 07/12/2026). */}
          <Ligne icone="file-text" titre={t('cp.legal')} id="compte-legal"
            onPress={() => Linking.openURL(pageDuSite(config.siteUrl, 'legal-information', langue)).catch(() => {})} />
          <Ligne icone="user-x" titre={t('cp.supprimer')} danger ouvert={supprimer} id="compte-supprimer" dernier
            onPress={() => { setSupprimer((v) => !v); setRefusSuppression(''); setConfirmer(false); }} />
        </View>

        {mesure !== null ? (
          <View style={[styles.liste, ombres.carte, { marginTop: 14, padding: 16, gap: 10 }]} testID="compte-usage">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
              <View style={styles.ligneRond}><Feather name="bar-chart-2" size={18} color={couleurs.texte} /></View>
              <Texte gras taille={14.5} style={{ flex: 1 }}>{t('cp.usage')}</Texte>
              <Switch
                value={mesure}
                onValueChange={(v) => { setMesure(v); choisirMesure(v); }}
                trackColor={{ true: couleurs.accent }}
                accessibilityLabel={t('cp.usage_choix')}
                testID="compte-usage-choix"
              />
            </View>
            <Texte doux taille={13} style={{ lineHeight: 19 }}>{t('cp.usage_texte')}</Texte>
            <Texte taille={12.5} style={{ color: mesure ? couleurs.vert : couleurs.texteFaible }} testID="compte-usage-etat">
              {t(mesure ? 'cp.usage_allume' : 'cp.usage_eteint')}
            </Texte>
            <Pressable onPress={() => Linking.openURL(pageDuSite(config.siteUrl, 'confidentialite', langue) + '#usage').catch(() => {})}
              accessibilityRole="link" style={{ alignSelf: 'flex-start', paddingVertical: 4 }} testID="compte-usage-plus">
              <Texte gras taille={13.5} style={{ color: couleurs.accent }}>{t('cp.usage_plus')}</Texte>
            </Pressable>
          </View>
        ) : null}

        {supprimer ? (
          <View style={[styles.confirmer, styles.confirmerDanger, ombres.carte]} testID="compte-supprimer-question">
            <Texte gras taille={15} style={{ textAlign: 'center' }}>{t('cp.supprimer_titre')}</Texte>
            <Texte doux taille={13} style={{ textAlign: 'center', marginTop: 8, lineHeight: 19 }}>{t('cp.supprimer_texte')}</Texte>
            {refusSuppression ? (
              <View style={styles.refus} testID="compte-supprimer-refus">
                <Feather name="alert-circle" size={17} color={couleurs.rouge} />
                <Texte taille={13} style={{ flex: 1, lineHeight: 19 }}>{refusSuppression}</Texte>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <Pressable onPress={() => { setSupprimer(false); setRefusSuppression(''); }} disabled={suppression}
                style={[styles.bouton, { borderColor: couleurs.bordFort }]} accessibilityRole="button">
                <Texte gras taille={14}>{t('gen.annuler')}</Texte>
              </Pressable>
              <Pressable onPress={supprimerLeCompte} disabled={suppression}
                style={[styles.bouton, { borderColor: couleurs.rouge, backgroundColor: couleurs.rouge, opacity: suppression ? 0.6 : 1 }]}
                accessibilityRole="button" accessibilityState={{ busy: suppression }} testID="compte-supprimer-oui">
                {suppression
                  ? <ActivityIndicator color="#ffffff" />
                  : <Texte gras taille={14} style={{ color: '#ffffff', textAlign: 'center' }}>{t('cp.supprimer_oui')}</Texte>}
              </Pressable>
            </View>
          </View>
        ) : null}

        {confirmer ? (
          <View style={[styles.confirmer, ombres.carte]}>
            <Texte gras taille={14.5} style={{ textAlign: 'center' }}>{t('cp.deconnexion')} ?</Texte>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <Pressable onPress={() => setConfirmer(false)} style={[styles.bouton, { borderColor: couleurs.bordFort }]} accessibilityRole="button">
                <Texte gras taille={14}>{t('gen.annuler')}</Texte>
              </Pressable>
              <Pressable onPress={seDeconnecter} style={[styles.bouton, { borderColor: '#f3d3cb', backgroundColor: 'rgba(192,57,43,0.08)' }]}
                accessibilityRole="button" testID="compte-deconnexion-oui">
                <Texte gras taille={14} style={{ color: couleurs.rouge }}>{t('cp.deconnexion')}</Texte>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable onPress={() => { setConfirmer(true); setSupprimer(false); }} style={styles.deconnexion} accessibilityRole="button" testID="compte-deconnexion">
            <Feather name="log-out" size={18} color={couleurs.rouge} />
            <Texte gras taille={14.5} style={{ color: couleurs.rouge }}>{t('cp.deconnexion')}</Texte>
          </Pressable>
        )}

        <Etiquette style={{ textAlign: 'center', marginTop: 24 }}>{t('cp.suivez_nous')}</Etiquette>
        <View style={styles.reseaux}>
          {RESEAUX.map((r) => (
            <Pressable
              key={r.cle}
              onPress={() => Linking.openURL(config.reseaux[r.cle]).catch(() => {})}
              accessibilityRole="link"
              accessibilityLabel={r.nom}
              style={({ pressed }) => [styles.reseau, ombres.carte, pressed && { opacity: 0.7 }]}
              testID={'reseau-' + r.cle}
            >
              <FontAwesome5 name={r.cle} brand size={19} color={couleurs.texte} />
            </Pressable>
          ))}
        </View>

        <Texte doux taille={11.5} style={{ textAlign: 'center', marginTop: 14 }} testID="compte-version">
          GoShip Express · {t('cp.version')} {version()}{dateMiseAJour() ? ` · ${t('cp.mise_a_jour')} ${dateMiseAJour()}` : ''}{config.environnement !== 'production' ? ` · ${config.environnement}` : ''}
        </Texte>
      </ScrollView>
    </View>
  );
}

function Ligne({ icone, titre, valeur, onPress, dernier, ouvert, id, danger }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={valeur ? `${titre}, ${valeur}` : titre}
      accessibilityState={ouvert === undefined ? undefined : { expanded: !!ouvert }}
      style={({ pressed }) => [styles.ligne, !dernier && styles.ligneBord, pressed && { backgroundColor: '#f7f9fd' }]}
      testID={id}
    >
      <View style={[styles.ligneRond, danger && { backgroundColor: 'rgba(192,57,43,0.08)' }]}>
        <Feather name={icone} size={18} color={danger ? couleurs.rouge : couleurs.texte} />
      </View>
      <Texte gras taille={14.5} style={[{ flex: 1 }, danger && { color: couleurs.rouge }]}>{titre}</Texte>
      {valeur ? <Texte doux gras taille={13} numberOfLines={2} style={{ maxWidth: 150, textAlign: 'right' }}>{valeur}</Texte> : null}
      <Feather name={ouvert ? 'chevron-down' : 'chevron-right'} size={17} color={couleurs.texteFaible} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  entete: {
    backgroundColor: couleurs.nuit,
    paddingHorizontal: 20,
    paddingBottom: 30,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    overflow: 'hidden',
  },
  halo: { position: 'absolute', top: -80, right: -50, width: 200, height: 200, borderRadius: 100, backgroundColor: 'rgba(244,96,13,0.18)' },
  avatar: { width: 58, height: 58, borderRadius: 20, backgroundColor: couleurs.accent, alignItems: 'center', justifyContent: 'center' },
  boiteCode: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 16,
    padding: 12,
    borderRadius: 16,
    backgroundColor: couleurs.voileClair,
  },
  rondClair: { width: 44, height: 44, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  liste: { backgroundColor: couleurs.carte, borderRadius: rayons.carte, borderWidth: 1, borderColor: couleurs.bord, overflow: 'hidden' },
  ligne: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 16, paddingVertical: 15, minHeight: 56 },
  ligneBord: { borderBottomWidth: 1, borderBottomColor: '#f1f4fa' },
  reseaux: { flexDirection: 'row', justifyContent: 'center', gap: 12, marginTop: 10 },
  reseau: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: couleurs.carte,
    borderWidth: 1,
    borderColor: couleurs.bord,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ligneRond: { width: 38, height: 38, borderRadius: 13, backgroundColor: '#f3f6fc', alignItems: 'center', justifyContent: 'center' },
  choix: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: couleurs.bord,
  },
  deconnexion: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: 52,
    marginTop: 14,
    borderRadius: rayons.bouton,
    borderWidth: 1.5,
    borderColor: '#f3d3cb',
    backgroundColor: couleurs.carte,
  },
  confirmer: { marginTop: 14, padding: 16, borderRadius: rayons.carte, backgroundColor: couleurs.carte, borderWidth: 1, borderColor: couleurs.bord },
  confirmerDanger: { borderColor: '#f3d3cb' },
  refus: { flexDirection: 'row', gap: 9, alignItems: 'flex-start', marginTop: 12, padding: 12, borderRadius: 14, backgroundColor: 'rgba(192,57,43,0.07)' },
  bouton: { flex: 1, minHeight: 48, borderRadius: rayons.bouton, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
});
