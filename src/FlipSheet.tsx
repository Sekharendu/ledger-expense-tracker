import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Keyboard, Modal, Platform, StyleSheet } from 'react-native';
import { useReduceMotion } from './useReduceMotion';

export type FlipHandle = { close: (done: () => void) => void };
// `flip` turns the page animation on; without it the sheet opens and closes instantly (editing a record).
type Props = { visible: boolean; flip: boolean; onRequestClose: () => void; children: ReactNode };

const native = Platform.OS !== 'web';

/**
 * A full-screen sheet hinged at its bottom edge, like a flap folding up: it opens by swinging up from
 * lying flat behind the hinge to standing in front of you, and closes by folding back down.
 * Rotation, depth and shading all run on the native driver, so a busy JS thread can't stutter it.
 */
export const FlipSheet = forwardRef<FlipHandle, Props>(function FlipSheet({ visible, flip, onRequestClose, children }, ref) {
  const [turn] = useState(() => new Animated.Value(0));
  // The form takes touches only once the page has landed, and not while it folds back down.
  const [ready, setReady] = useState(false);
  const closingNow = useRef(false);
  const reduce = useReduceMotion();
  const duration = (ms: number) => (flip && !reduce.current ? ms : 0);

  useEffect(() => {
    if (!visible) return;
    turn.setValue(0);
    // A soft start and a long, gentle settle (ease-in-out weighted to the end), so the page rises
    // rather than snapping up: it gathers speed over the first part and glides into place.
    Animated.timing(turn, { toValue: 1, duration: duration(640), easing: Easing.bezier(0.33, 0, 0.15, 1), useNativeDriver: native })
      .start(({ finished }) => { if (finished) setReady(true); });
    // Only a change in visibility starts a flip; `flip` is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, turn]);

  useImperativeHandle(ref, () => ({
    close: done => {
      // One close at a time: a second tap on close or back mustn't cut the first one short.
      if (closingNow.current) return;
      closingNow.current = true;
      setReady(false);
      // Mirrors the opening: it eases off the mark instead of dropping, then picks up and settles as it folds away.
      const fold = () => Animated.timing(turn, { toValue: 0, duration: duration(520), easing: Easing.bezier(0.45, 0, 0.55, 1), useNativeDriver: native })
        .start(({ finished }) => { closingNow.current = false; if (finished) done(); });
      // Let the keyboard slide away first, so it isn't moving through the dock while the page folds there.
      if (!Keyboard.isVisible()) { fold(); return; }
      let started = false;
      const go = () => { if (started) return; started = true; sub.remove(); clearTimeout(timer); fold(); };
      const sub = Keyboard.addListener('keyboardDidHide', go);
      const timer = setTimeout(go, 300);
      Keyboard.dismiss();
    },
  }));

  const page = {
    // The page fades out over the last third of the fold, so it never ends as a thin dark band lying over the dock.
    opacity: turn.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 1, 1] }),
    transformOrigin: 'bottom' as const,
    transform: [
      { perspective: 1400 },
      { rotateX: turn.interpolate({ inputRange: [0, 1], outputRange: ['90deg', '0deg'] }) },
    ],
  };
  return <Modal visible={visible} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onRequestClose}>
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.backdrop, { opacity: turn.interpolate({ inputRange: [0, 1], outputRange: [0, 0.6] }) }]}/>
    {/* While it moves, the page is drawn once as an image and that image is turned, instead of redrawing every field each frame. */}
    <Animated.View pointerEvents={ready ? 'auto' : 'none'} renderToHardwareTextureAndroid={!ready} shouldRasterizeIOS={!ready} style={[s.page, page]}>
      {children}
      {/* The page is in shadow while it's tilted away and catches the light as it lands. */}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.shade, { opacity: turn.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }) }]}/>
    </Animated.View>
  </Modal>;
});

const s = StyleSheet.create({
  backdrop: { backgroundColor: '#000' },
  page: { flex: 1 },
  shade: { backgroundColor: '#000' },
});
