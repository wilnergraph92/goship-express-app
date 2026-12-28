// Le cadre d'un écran à formulaire : ses champs restent au-dessus du clavier.
// Sur iPhone, KeyboardAvoidingView, comme avant ; sur Android, le décalage mesuré par useClavier (lib/clavier.js).
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { ANDROID, useClavier } from '../lib/clavier';

export default function EcranClavier({ style, children, ...reste }) {
  const clavier = useClavier();
  if (!ANDROID) {
    return (
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={style} {...reste}>
        {children}
      </KeyboardAvoidingView>
    );
  }
  return (
    <View ref={clavier.vue} collapsable={false} style={[style, { paddingBottom: clavier.decalage }]} {...reste}>
      {children}
    </View>
  );
}
