import React, { memo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Line, Rect, Text as SvgText, TSpan } from 'react-native-svg';
import { colors as c, font } from './theme';
import { tickLabel, ticks, type Range } from './overview';
import { NUMBER_RUN, numeralStyle, Text } from './Text';

type Detail = { title: string; amount: string; count: string };
type Props = {
  days: number[]; values: (number | null)[]; range: Range; monthShort: string;
  selected: number | null; onSelect: (day: number | null) => void; describe: (day: number) => string;
  /** What the box over the tapped bar says. */
  detail: Detail | null;
  /** Called when a touch starts inside the chart, so the screen knows not to close the box for it. */
  onTouchInside: () => void;
};

const HEIGHT = 160, LEFT = 36, TOP = 8, BOTTOM = 22;
const BOX_WIDTH = 140, GAP = 10, AXIS_LABEL = 40;
const svgNumber = numeralStyle(font.regular);

/** Chart labels: words in DM Sans, numbers in the system face, same as the rest of the app. */
function label(text: string) {
  return text.split(NUMBER_RUN).filter(Boolean).map((part, i) => NUMBER_RUN.test(part)
    ? <TSpan key={i} fontFamily={svgNumber.fontFamily} fontWeight={svgNumber.fontWeight}>{part}</TSpan>
    : <TSpan key={i}>{part}</TSpan>);
}

/** Net spending per day as bars, drawn for the dark statement box. Refund-heavy days dip below ₹0. */
// Memoised: the dashboard hands it stable props, so it redraws only when its days, values or selection change.
export const SpendChart = memo(function SpendChart({ days, values, range, monthShort, selected, onSelect, describe, detail, onTouchInside }: Props) {
  const [width, setWidth] = useState(0);
  const [boxHeight, setBoxHeight] = useState(80);
  const present = values.filter((value): value is number => value !== null);
  const scale = ticks(Math.max(0, ...present));
  const top = scale[scale.length - 1] * 100;
  const bottom = Math.min(0, ...present);
  const plotWidth = Math.max(width - LEFT, 0), plotHeight = HEIGHT - TOP - BOTTOM;
  const y = (paise: number) => TOP + (top - paise) / (top - bottom) * plotHeight;
  const slot = plotWidth / Math.max(days.length, 1);
  const barWidth = Math.min(slot * 0.62, 22);
  const centre = (i: number) => LEFT + slot * i + slot / 2;
  const end = days[days.length - 1];
  const labelled = range === 7 ? days
    : range === 15 ? days.filter(d => (end - d) % 3 === 0 && d !== days[0])
    : [1, 10, 20, end];
  const edge = (d: number, i: number, all: number[]) => range !== 7 && (i === 0 || i === all.length - 1);

  // The box sits above the tapped bar, pointing at it. A bar too tall for that gets the box beside it instead.
  const index = selected === null ? -1 : days.indexOf(selected);
  const value = index >= 0 ? values[index] : null;
  let box: { left: number; top: number; pointer: number | null } | null = null;
  if (detail && value !== null && value !== undefined && width > 0) {
    const cx = centre(index), barTop = y(Math.max(value, 0));
    const above = barTop - GAP - boxHeight;
    if (above >= 0) {
      const left = Math.min(Math.max(cx - BOX_WIDTH / 2, 0), width - BOX_WIDTH);
      box = { left, top: above, pointer: cx - left };
    } else {
      const left = cx > width / 2 ? cx - barWidth / 2 - GAP - BOX_WIDTH : cx + barWidth / 2 + GAP;
      box = { left: Math.min(Math.max(left, 0), width - BOX_WIDTH), top: 0, pointer: null };
    }
  }
  const touch = Platform.OS === 'web' ? { onPointerDown: onTouchInside } : { onTouchStart: onTouchInside };

  return <View {...touch} onLayout={event => setWidth(event.nativeEvent.layout.width)} style={{ height: HEIGHT }}>
    {width > 0 && <>
      <Svg width={width} height={HEIGHT}>
        {scale.map(tick => <React.Fragment key={tick}>
          <Line x1={LEFT} x2={width} y1={y(tick * 100)} y2={y(tick * 100)} stroke={tick === 0 ? c.baselineOnDark : c.outlineOnDark} strokeWidth={1} />
          <SvgText x={0} y={y(tick * 100) + 4} fontSize={11} fontFamily={font.regular} fill={c.mutedOnDark}>{label(tickLabel(tick))}</SvgText>
        </React.Fragment>)}
        {days.map((d, i) => {
          const amount = values[i];
          if (amount === null) return null;
          const x = centre(i) - barWidth / 2;
          if (amount === 0) return <Rect key={d} x={x} y={y(0) - 1} width={barWidth} height={2} fill={c.baselineOnDark} />;
          const from = y(Math.max(amount, 0)), to = y(Math.min(amount, 0));
          return <Rect key={d} x={x} y={from} width={barWidth} height={Math.max(to - from, 2)} rx={2} fill={d === selected ? c.primary : c.barOnDark} />;
        })}
      </Svg>
      {/* Day labels are plain text, not SVG: Android's SVG text mismeasures the number-plus-month runs and pushed the last one ("30 Nov") past the right edge. */}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: BOTTOM }}>
        {labelled.map((d, i, all) => {
          const at = days.indexOf(d);
          const anchor = edge(d, i, all) ? (i === 0 ? 'start' : 'end') : 'middle';
          const place = anchor === 'start' ? { left: Math.max(LEFT, centre(at) - slot / 2) }
            : anchor === 'end' ? { right: 0, textAlign: 'right' as const }
            : { left: centre(at) - AXIS_LABEL / 2, width: AXIS_LABEL, textAlign: 'center' as const };
          return <Text key={d} numberOfLines={1} style={[s.axis, place, d === selected && s.axisSelected]}>
            {edge(d, i, all) ? `${d} ${monthShort}` : `${d}`}</Text>;
        })}
      </View>
      {/* One tap target per day, over the full plot height, so thin bars and empty days are still easy to hit. Tapping the open day again closes it. */}
      <View style={{ position: 'absolute', left: LEFT, top: 0, right: 0, height: HEIGHT, flexDirection: 'row' }}>
        {days.map((d, i) => <Pressable key={d} disabled={values[i] === null} onPress={() => onSelect(d === selected ? null : d)}
          accessibilityRole="button" accessibilityState={{ selected: d === selected, disabled: values[i] === null }}
          accessibilityLabel={describe(d)} style={{ flex: 1 }} />)}
      </View>
      {box && detail && <View accessibilityLiveRegion="polite" pointerEvents="none" onLayout={event => setBoxHeight(event.nativeEvent.layout.height)}
        style={[s.box, { left: box.left, top: box.top }]}>
        <Text numberOfLines={1} style={s.title}>{detail.title}</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit style={s.amount}>{detail.amount}</Text>
        <Text numberOfLines={1} style={s.count}>{detail.count}</Text>
        {box.pointer !== null && <View style={[s.pointer, { left: Math.min(Math.max(box.pointer, 14), BOX_WIDTH - 14) - 6 }]} />}
      </View>}
    </>}
  </View>;
});

const s = StyleSheet.create({
  box: { position: 'absolute', width: BOX_WIDTH, backgroundColor: c.background, borderWidth: 1, borderColor: '#3A3A3A', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, elevation: 6, shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 12, shadowOffset: { width: 0, height: 8 } },
  title: { fontFamily: font.medium, fontSize: 12, lineHeight: 16, color: c.onDark, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: c.panel },
  amount: { fontFamily: font.bold, fontSize: 19, lineHeight: 24, color: c.onDark, marginTop: 5, fontVariant: ['tabular-nums'] },
  count: { fontFamily: font.regular, fontSize: 12, lineHeight: 16, color: c.mutedOnDark, marginTop: 1 },
  axis: { position: 'absolute', bottom: 0, fontFamily: font.regular, fontSize: 11, lineHeight: 15, color: c.mutedOnDark },
  axisSelected: { color: c.onDark },
  pointer: { position: 'absolute', bottom: -6, width: 11, height: 11, backgroundColor: c.background, borderRightWidth: 1, borderBottomWidth: 1, borderColor: '#3A3A3A', transform: [{ rotate: '45deg' }] },
});
