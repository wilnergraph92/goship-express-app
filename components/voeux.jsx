// Les vœux de l'équipe pour 2027, sur l'accueil (demandes du propriétaire du 31/12/2026) :
// une image de la vidéo des vœux (la même que la grande image du site) avec un bouton de
// lecture, une phrase, « Regarder la vidéo » et une croix pour la refermer.
//
// L'application n'a pas de lecteur vidéo à elle (en ajouter un demande une nouvelle version
// sur les boutiques, pas une mise à jour à distance) : la vidéo, publiée sur le site au format
// vertical, s'ouvre dans le lecteur du téléphone.
//
// La carte ne vit que du 1er au 15 janvier 2027, jours de Santo Domingo. Le reste du temps,
// elle ne rend rien : l'accueil reste celui de tous les jours, sans qu'il faille publier une
// nouvelle mise à jour pour la retirer. Refermée, elle ne revient plus sur ce téléphone
// (gse-voeux-2027 dans le stockage de l'application).
//
// Aucune donnée, aucun appel réseau tant qu'on ne touche pas la vidéo : l'image est livrée
// avec l'application.
// Dans l'aperçu web, l'adresse accepte ?voeux=1 (ou ?voeux=0) pour la voir hors saison.

import { useEffect, useState } from 'react';
import { View, Image, Pressable, Platform, StyleSheet, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Feather } from '@expo/vector-icons';
import { couleurs, rayons, ombres } from '../lib/theme';
import { Titre, Texte } from './ui';
import { useLangue } from '../lib/i18n';
import config from '../config';

const CLE = 'gse-voeux-2027';
const DU = '2027-01-01';
const AU = '2027-01-15';
const RAPPORT = 562 / 1000;   // hauteur sur largeur de l'image (assets/voeux-2027.jpg)
const VIDEO = 'assets/video/voeux-2027-vertical.mp4';   // sur le site

// Le jour à Santo Domingo, au format 2027-01-15. La République dominicaine vit à UTC−4 toute
// l'année (pas d'heure d'été) : un calcul simple, juste sur tous les téléphones, même sans
// les fuseaux horaires complets.
export function jourSantoDomingo(maintenant = Date.now()) {
  return new Date(maintenant - 4 * 3600 * 1000).toISOString().slice(0, 10);
}

export function voeuxEnSaison(maintenant = Date.now()) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const force = /[?&]voeux=([01])(?:&|$)/.exec(window.location.search || '');
    if (force) return force[1] === '1';
  }
  const jour = jourSantoDomingo(maintenant);
  return jour >= DU && jour <= AU;
}

export function CarteVoeux() {
  const { t } = useLangue();
  const [ouverte, setOuverte] = useState(false);
  // La hauteur de l'affiche suit la largeur de la carte (aspectRatio n'est pas tenu partout,
  // l'aperçu web l'ignore sur une image) : l'affiche entière, jamais rognée
  const [largeur, setLargeur] = useState(0);

  useEffect(() => {
    if (!voeuxEnSaison()) return undefined;
    let actif = true;
    AsyncStorage.getItem(CLE)
      .then((v) => { if (actif) setOuverte(v !== 'ferme'); })
      .catch(() => { if (actif) setOuverte(true); });
    return () => { actif = false; };
  }, []);

  if (!ouverte) return null;

  function regarder() {
    Linking.openURL(config.siteUrl + VIDEO).catch(() => { /* aucun lecteur : rien ne se passe */ });
  }

  function fermer() {
    setOuverte(false);
    AsyncStorage.setItem(CLE, 'ferme').catch(() => { /* le choix vaut pour cette ouverture */ });
  }

  return (
    <View style={[styles.carte, ombres.carte]} testID="accueil-voeux">
      <View onLayout={(e) => setLargeur(e.nativeEvent.layout.width)}>
        <Pressable onPress={regarder} accessibilityRole="button" accessibilityLabel={t('vx.video')} testID="accueil-voeux-video">
          <Image
            source={require('../assets/voeux-2027.jpg')}
            style={{ width: '100%', height: largeur ? Math.round(largeur * RAPPORT) : 0 }}
            resizeMode="cover"
            accessibilityLabel={t('vx.affiche')}
          />
          <View style={styles.lecture} pointerEvents="none">
            <Feather name="play" size={26} color="#ffffff" style={{ marginLeft: 4 }} />
          </View>
        </Pressable>
        <Pressable
          onPress={fermer}
          style={styles.fermer}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('vx.fermer')}
          testID="accueil-voeux-fermer"
        >
          <Feather name="x" size={17} color="#ffffff" />
        </Pressable>
      </View>
      <View style={{ padding: 16, paddingTop: 13 }}>
        <Titre taille={17} style={{ color: couleurs.texte }}>{t('vx.titre')}</Titre>
        <Texte doux taille={13} style={{ marginTop: 4, lineHeight: 19 }}>{t('vx.texte')}</Texte>
        <Pressable onPress={regarder} style={styles.bouton} accessibilityRole="button" testID="accueil-voeux-regarder">
          <Feather name="play-circle" size={17} color={couleurs.accent} />
          <Texte taille={14} style={{ color: couleurs.accent, fontWeight: '700', marginLeft: 7 }}>{t('vx.video')}</Texte>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  carte: {
    marginHorizontal: 18,
    marginTop: 14,
    backgroundColor: couleurs.carte,
    borderRadius: rayons.carte,
    borderWidth: 1,
    borderColor: 'rgba(214,170,60,0.55)',
    overflow: 'hidden',
  },
  lecture: {
    position: 'absolute', top: '50%', left: '50%', width: 60, height: 60, marginTop: -30, marginLeft: -30, borderRadius: 30,
    alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(6,26,63,0.62)',
    borderWidth: 2, borderColor: 'rgba(255,214,120,0.9)',
  },
  bouton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: 12, paddingVertical: 4 },
  fermer: {
    position: 'absolute', top: 10, right: 10, width: 34, height: 34, borderRadius: 17,
    alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(6,26,63,0.72)',
  },
});
