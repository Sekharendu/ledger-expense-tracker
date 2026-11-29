import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';

/** Whether the phone asks for less motion, kept current so an animation can read it at the moment it starts. */
export function useReduceMotion() {
  const reduce = useRef(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (live) reduce.current = value; }, () => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reduce.current = value; });
    return () => { live = false; sub.remove(); };
  }, []);
  return reduce;
}
