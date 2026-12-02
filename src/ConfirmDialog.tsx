import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { colors as c, font, type } from './theme';

type Props = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
};

/**
 * A small box in the middle of the screen that asks before something is deleted. Tapping outside
 * it or pressing Back counts as No. Built in place of Alert.alert, which does nothing on the web.
 */
export function ConfirmDialog({ visible, title, message, confirmLabel, onConfirm, onCancel, busy = false }: Props) {
  return <Modal visible={visible} transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onCancel}>
    <View style={s.backdrop}>
      <Pressable accessibilityLabel="Cancel" style={StyleSheet.absoluteFill} onPress={onCancel}/>
      <View accessibilityRole="alert" accessibilityViewIsModal style={s.box}>
        <Text accessibilityRole="header" style={s.title}>{title}</Text>
        <Text style={s.message}>{message}</Text>
        <View style={s.buttons}>
          <Pressable accessibilityRole="button" onPress={onCancel} style={({ pressed }) => [s.button, s.no, pressed && s.pressed]}><Text style={s.noText}>No</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={onConfirm} style={({ pressed }) => [s.button, s.yes, pressed && s.pressed, busy && s.disabled]}><Text style={s.yesText}>{confirmLabel}</Text></Pressable>
        </View>
      </View>
    </View>
  </Modal>;
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  box: { width: '100%', maxWidth: 320, backgroundColor: c.raised, borderColor: c.outline, borderWidth: 1, borderRadius: 16, padding: 20, gap: 6 },
  title: { ...type.section, color: c.ink },
  message: { ...type.body, color: c.muted },
  buttons: { flexDirection: 'row', gap: 12, paddingTop: 14 },
  button: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  no: { borderWidth: 1, borderColor: c.outline },
  yes: { backgroundColor: c.danger },
  noText: { ...type.bodyStrong, color: c.ink },
  yesText: { ...type.bodyStrong, fontFamily: font.medium, color: c.onDanger },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.4 },
});
