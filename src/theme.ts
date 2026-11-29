// Dark monochrome on 60-30-10: black ground (60), greys for structure (30), solid white only for
// actions and selection (10). Text is off-white so it doesn't glare; status is shown by shape and words, not hue.
export const colors = {
  background: '#0A0A0A',
  surface: '#0A0A0A', // cards sit on the ground and are drawn by their outline
  raised: '#171717',
  panel: '#262626', // the one summary panel per screen
  bar: '#171717', // tab bar and side rail
  border: '#2E2E2E',
  rule: '#262626',
  ink: '#FAFAFA',
  muted: '#A3A3A3',
  outline: '#3A3A3A',
  primary: '#FFFFFF',
  primaryText: '#FAFAFA',
  primaryPressed: '#D4D4D4',
  onPrimary: '#0A0A0A',
  primaryContainer: '#404040',
  onPrimaryContainer: '#FAFAFA',
  button: '#FFFFFF',
  buttonPressed: '#D4D4D4',
  onButton: '#0A0A0A',
  onDark: '#FAFAFA',
  mutedOnDark: '#A3A3A3',
  outlineOnDark: '#404040',
  barOnDark: '#5C5C5C',
  baselineOnDark: '#4A4A4A',
  // The one place hue carries meaning: the month-on-month line. Spending more is red, spending less is green.
  increaseOnDark: '#F87171',
  decreaseOnDark: '#4ADE80',
  negative: '#FAFAFA',
  // Red as a signal only: an overdue bill and the actions that delete data.
  danger: '#F87171', onDanger: '#0A0A0A',
  compare: '#525252',
  grid: '#262626',
  pillNeutral: '#262626', onPillNeutral: '#D4D4D4',
  pillWarning: 'transparent', pillWarningBorder: '#525252', onPillWarning: '#D4D4D4',
  // Unpaid is an outline like Needs review, with a brighter edge so the two stay apart.
  pillUnpaid: 'transparent', pillUnpaidBorder: '#A3A3A3', onPillUnpaid: '#FAFAFA',
  error: '#FAFAFA',
  errorContainer: '#262626',
} as const;

// DM Sans is loaded per weight in src/app/_layout.tsx. Use the family, not fontWeight:
// Android ignores fontWeight for custom fonts and would fall back to the system face.
export const font = {
  light: 'DMSans_300Light',
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  bold: 'DMSans_700Bold',
} as const;

export const type = {
  // Headline money: one size and weight everywhere it appears.
  figure: { fontFamily: font.bold, fontSize: 36, lineHeight: 44, letterSpacing: -0.8 },
  display: { fontFamily: font.light, fontSize: 36, lineHeight: 44, letterSpacing: -0.8 },
  headline: { fontFamily: font.light, fontSize: 24, lineHeight: 32, letterSpacing: -0.3 },
  title: { fontFamily: font.regular, fontSize: 16, lineHeight: 24 },
  // Section headers: a step heavier than the rows under them, so they read as labels without shouting.
  section: { fontFamily: font.medium, fontSize: 17, lineHeight: 24, letterSpacing: -0.1 },
  body: { fontFamily: font.light, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: font.regular, fontSize: 15, lineHeight: 22 },
  label: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  pill: { fontFamily: font.medium, fontSize: 12, lineHeight: 16 },
} as const;
