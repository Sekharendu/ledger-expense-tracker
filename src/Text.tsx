import React, { createContext, useContext, type ReactNode } from 'react';
import { Platform, StyleSheet, Text as NativeText, type TextProps, type TextStyle } from 'react-native';
import { font } from './theme';

/** A run of digits with its sign, currency (and the space after it), separators and percent: −₹ 1,234.50, −12.5%, 27, 10:30. */
export const NUMBER_RUN = /((?:[−+-]?₹ ?|[−+-])?\d[\d,.:]*%?)/;

const weights: Record<string, '300' | '400' | '500' | '700'> = { [font.light]: '300', [font.regular]: '400', [font.medium]: '500', [font.bold]: '700' };

/** Numbers use the phone's own face (Roboto on Android, San Francisco on iOS) at the weight of the DM Sans around them. */
export function numeralStyle(family?: string): { fontFamily: string; fontWeight?: TextStyle['fontWeight'] } {
  const weight = (family && weights[family]) || '400';
  if (Platform.OS === 'android') return weight === '300' ? { fontFamily: 'sans-serif-light' } : weight === '500' ? { fontFamily: 'sans-serif-medium' } : { fontFamily: 'sans-serif', fontWeight: weight };
  if (Platform.OS === 'ios') return { fontFamily: 'System', fontWeight: weight };
  return { fontFamily: 'Roboto, system-ui, sans-serif', fontWeight: weight };
}

// Nested <Text> without its own fontFamily inherits the parent's, so the numbers inside it should match that weight.
const Family = createContext<string | undefined>(undefined);

function splitNumbers(children: ReactNode, family: string | undefined): ReactNode {
  return React.Children.map(children, child => {
    if (typeof child !== 'string' && typeof child !== 'number') return child;
    const parts = String(child).split(NUMBER_RUN);
    if (parts.length === 1) return child;
    return parts.map((part, i) => i % 2 ? <NativeText key={i} style={numeralStyle(family)}>{part}</NativeText> : part).filter(part => part !== '');
  });
}

/** Drop-in for React Native's Text: words stay in DM Sans, every number is drawn in the system face. */
export function Text({ style, children, ...props }: TextProps) {
  const inherited = useContext(Family);
  const own = StyleSheet.flatten(style)?.fontFamily;
  const family = typeof own === 'string' ? own : inherited;
  return <NativeText style={style} {...props}>
    <Family.Provider value={family}>{splitNumbers(children, family)}</Family.Provider>
  </NativeText>;
}
