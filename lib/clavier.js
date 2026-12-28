// Le clavier d'Android et les écrans à formulaire.
//
// Depuis Expo 54, Android affiche l'application « bord à bord » : quand le clavier s'ouvre, la fenêtre
// ne rétrécit plus. Un champ placé dans le bas de l'écran (le mot de passe de la connexion, la question
// de l'assistant) restait alors sous le clavier. useClavier mesure de combien le clavier recouvre une vue
// (le bas de la vue moins le haut du clavier, tous deux dans la fenêtre) : la vue s'en décale par le bas,
// et la liste qu'elle contient, devenue plus courte, fait défiler d'elle-même le champ actif en vue.
// Mesurer plutôt que prendre la hauteur du clavier compte juste dans tous les cas : barre de navigation
// recouverte, barre d'onglets sous l'écran, téléphone qui rétrécit encore la fenêtre (rien à décaler).
//
// Android seulement : sur iPhone, KeyboardAvoidingView fait ce travail (EcranClavier le garde), et sur le
// web il n'y a pas de clavier à l'écran. Ailleurs, rien n'est écouté et le décalage reste nul.

import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

export const ANDROID = Platform.OS === 'android';

export function useClavier() {
  const vue = useRef(null);
  const [etat, setEtat] = useState({ ouvert: false, decalage: 0 });
  useEffect(() => {
    if (!ANDROID) return undefined;
    // keyboardDidShow revient aussi quand la hauteur du clavier change (panneau des émojis, par exemple)
    const montre = Keyboard.addListener('keyboardDidShow', (e) => {
      const fin = (e && e.endCoordinates) || {};
      const hautDuClavier = fin.screenY;
      if (!vue.current || !(hautDuClavier > 0)) {
        setEtat({ ouvert: true, decalage: Math.max(0, fin.height || 0) });
        return;
      }
      vue.current.measureInWindow((x, y, largeur, hauteur) => {
        setEtat({ ouvert: true, decalage: Math.max(0, Math.round(y + hauteur - hautDuClavier)) });
      });
    });
    const cache = Keyboard.addListener('keyboardDidHide', () => setEtat({ ouvert: false, decalage: 0 }));
    return () => { montre.remove(); cache.remove(); };
  }, []);
  return { vue, ouvert: etat.ouvert, decalage: etat.decalage };
}
