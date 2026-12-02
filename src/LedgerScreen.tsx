import React, { memo, startTransition, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, Animated, Easing, Linking, Platform, Pressable, ScrollView, Share, StatusBar, StyleSheet, TextInput, View, KeyboardAvoidingView, useWindowDimensions } from 'react-native';
import { numeralStyle, Text } from './Text';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { categories, Expense, mergeExpenses, possibleDuplicates, parseAmount, sampleExpenses, summarize, toCsv, validDate } from './expenses';
import { colors as c, font, type } from './theme';
import { Icon, IconName } from './Icon';
import { GmailConnection } from './email/GmailConnection';
import { useAccount } from './auth/AccountProvider';
import { AccountSignIn } from './auth/AccountSignIn';
import { useCloudExpenses } from './auth/useCloudExpenses';
import { daily, monthLong, monthShort, ordinal, overview, shiftMonth as shiftMonthKey, shortDate, weekday, type Range } from './overview';
import { SpendChart } from './SpendChart';
import { useReduceMotion } from './useReduceMotion';
import { FlipSheet, type FlipHandle } from './FlipSheet';

const money = (amount: number) => `${amount < 0 ? '−' : ''}₹${(Math.abs(amount) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const percent = (fraction: number, digits = 1) => `${fraction > 0 ? '+' : fraction < 0 ? '−' : ''}${Math.abs(fraction * 100).toFixed(digits)}%`;
// Android draws the caret in selectionColor unless cursorColor is set; the pale highlight colour made it invisible.
const inputColors = { cursorColor: c.primary, selectionColor: c.primaryContainer } as const;
const today = () => { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; };
type Tab = 'Overview' | 'Inbox' | 'Upcoming' | 'Settings';
const destinations: { label: Tab; icon: IconName }[] = [
  { label: 'Overview', icon: 'overview' }, { label: 'Inbox', icon: 'inbox' },
  { label: 'Upcoming', icon: 'clock' }, { label: 'Settings', icon: 'settings' },
];
const DOCK_HEIGHT = 64, DOCK_INSET = 12;
// The + spin's length, and the share of that time after which the turn is 60% of the way round.
// The spin eases out (1 − (1 − t)³), so 60% of the turn is reached at t = 1 − ∛0.4, about 26% of the time.
const SPIN_MS = 380, SPIN_OPEN_AT = 1 - Math.cbrt(0.4);
// Sample invoices are a testing aid: shown in development builds only, never in the app people download.
const SHOW_SAMPLES = __DEV__;
function ActionButton({ label, onPress, secondary = false, destructive = false, disabled }: { label: string; onPress: () => void; secondary?: boolean; destructive?: boolean; disabled: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [s.button, secondary && s.secondary, destructive && s.destructive, pressed && (secondary ? s.rowPressed : s.buttonPressed), disabled && s.disabled]}><Text style={[s.buttonText, secondary && s.secondaryText, destructive && s.destructiveText]}>{label}</Text></Pressable>;
}
function Pill({ item }: { item: Expense }) {
  const [label, tone] = item.status === 'review' ? ['Needs review', s.pillWarning] : item.status === 'unpaid' ? ['Unpaid', s.pillUnpaid] : item.kind === 'refund' ? ['Refund', s.pillNeutral] : ['Paid', s.pillNeutral];
  const ink = item.status === 'review' ? s.onPillWarning : item.status === 'unpaid' ? s.onPillUnpaid : s.onPillNeutral;
  return <View style={[s.pill, tone]}><Text style={[s.pillText, ink]}>{label}</Text></View>;
}

// One record in a list. Memoised: it redraws only when its own record or layout changes.
const ExpenseRow = memo(function ExpenseRow({ item, last, stacked, overdue = false, duplicate = false, onOpen }: { item: Expense; last: boolean; stacked: boolean; overdue?: boolean; duplicate?: boolean; onOpen: (item: Expense) => void }) {
  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={`Edit ${item.merchant}, ${money(item.amount)}, ${overdue ? 'overdue' : item.status}${duplicate ? ', possible duplicate' : ''}`}
    onPress={() => onOpen(item)}
    style={({ pressed }) => [s.row, last && s.rowLast, stacked && s.rowStacked, pressed && s.rowPressed]}>
    <View style={s.rowDescription}>
      <Text numberOfLines={1} style={s.rowTitle}>{item.merchant}</Text>
      <Text style={s.muted}>{overdue && <Text style={s.overdue}>Overdue · </Text>}{duplicate && <Text style={s.duplicate}>Possible duplicate · </Text>}{item.category} · {item.status === 'unpaid' ? 'due ' : ''}{shortDate(item.date)}</Text>
    </View>
    <View style={[s.rowFigures, stacked && s.rowFiguresStacked]}>
      <Text style={s.amount}>{item.kind === 'refund' ? '−' : ''}{money(item.amount)}</Text>
      <Pill item={item} />
    </View>
  </Pressable>;
});

// The tab bar (dock on phones, side rail on wide screens). Memoised, so it redraws only when the tab,
// the layout or the busy state changes, not on every change elsewhere on the dashboard.
// It moves its highlight the moment a tab is tapped and hands the page switch to React as a transition,
// so building the next page never holds up the tap; a run of quick taps only finishes the last one.
const Dock = memo(function Dock({ tab, expanded, busy, rotate, onSelect, onAdd }: {
  tab: Tab; expanded: boolean; busy: boolean; rotate: Animated.AnimatedInterpolation<string>; onSelect: (tab: Tab) => void; onAdd: () => void;
}) {
  const [shown, setShown] = useState(tab);
  // A switch from elsewhere (a "View upcoming" link) moves the highlight too.
  const [lastTab, setLastTab] = useState(tab);
  if (tab !== lastTab) { setLastTab(tab); setShown(tab); }
  const select = (value: Tab) => { setShown(value); startTransition(() => onSelect(value)); };
  // Add lives in the dock between Inbox and Upcoming; on the wide side rail it sits under the tabs.
  // No pressed background here: the shared light pressed fill used to paint the whole dock slot and flash white behind the circle.
  const addButton = <Pressable key="add" accessibilityRole="button" accessibilityLabel="Add an expense" accessibilityState={{ disabled: busy }} disabled={busy} onPress={onAdd}
    style={[expanded ? s.railAdd : s.dockAddSlot, busy && s.disabled]}>
    <View style={expanded ? s.railAddInner : s.dockAdd}>
      <Animated.View style={{ transform: [{ rotate }] }}><Icon name="plus" size={expanded ? 20 : 24} color={c.onButton}/></Animated.View>
      {expanded && <Text style={s.railAddText}>Add</Text>}
    </View>
  </Pressable>;
  return <View accessibilityRole="tablist" style={expanded ? s.rail : s.dock}>
    {expanded && <Text style={s.railBrand}>ledger.</Text>}
    {/* The dock shows icons only (the label stays for screen readers); the wide rail keeps its names. */}
    {destinations.flatMap(({ label, icon }) => [<Pressable key={label}
      accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: shown === label }} onPress={() => select(label)}
      style={({ pressed }) => [s.navItem, expanded && s.railItem, shown === label && s.navItemActive, pressed && shown !== label && s.navPressed]}>
      <Icon name={icon} size={expanded ? 20 : 24} color={shown === label ? c.onButton : c.mutedOnDark}/>
      {expanded && <Text numberOfLines={1} style={[s.navText, shown === label && s.navActive]}>{label}</Text>}
    </Pressable>, ...(label === 'Inbox' && !expanded ? [addButton] : [])])}
    {expanded && addButton}
  </View>;
});

const INBOX_PAGE = 50;

// A new id for a record typed in by hand.
const manualId = () => `manual-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export default function App() {
  const account = useAccount();
  return account.session ? <LedgerDashboard key={account.session.user.id} /> : <AccountSignIn />;
}

function LedgerDashboard() {
  const account = useAccount();
  const params = useLocalSearchParams<{ tab?: string }>();
  // Google sign-in stores the account's name in user_metadata (full_name, or name as a fallback).
  const metadata = account.session?.user.user_metadata ?? {};
  const displayName = [metadata.full_name, metadata.name].find(value => typeof value === 'string' && value.trim())?.trim() ?? account.session?.user.email ?? 'Your account';
  // The tab lives in screen state, so a switch is one state change instead of a trip through the router.
  // A ?tab= link still picks the first tab shown.
  const [tab, setTabState] = useState<Tab>(() => ['Inbox', 'Upcoming', 'Settings'].includes(params.tab ?? '') ? params.tab as Tab : 'Overview');
  // Pages are built on first visit and then kept, so going back to one doesn't rebuild it (the chart above all).
  const [seen, setSeen] = useState<ReadonlySet<Tab>>(() => new Set([tab]));
  const setTab = useCallback((value: Tab) => {
    setTabState(value);
    setSeen(prev => prev.has(value) ? prev : new Set(prev).add(value));
  }, []);
  const pages = useRef<Partial<Record<Tab, React.ComponentRef<typeof ScrollView> | null>>>({});
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const expanded = width >= 760;
  const stacked = width / fontScale < 350;
  const { items, loaded, storageError, busy, commit, refresh } = useCloudExpenses();
  const [filter, setFilter] = useState<'All' | 'Review'>('All');
  // The inbox builds rows in pages, so a long Gmail import doesn't build hundreds of rows at once.
  const [inboxRows, setInboxRows] = useState(INBOX_PAGE);
  // The record the form opens on (null for a new one). The form keeps its own field state, so typing redraws only the form.
  const [editing, setEditing] = useState<Expense | null>(null);
  const [visible, setVisible] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [month, setMonth] = useState(today().slice(0, 7));
  const [range, setRange] = useState<Range>('month');
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [spin] = useState(() => new Animated.Value(0));
  const [rotate] = useState(() => spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }));
  // Set the moment + is tapped, before the form is visible, so a quick second tap can't open it again.
  const launching = useRef(false);
  const reduceMotion = useReduceMotion();
  // Only a new expense from + flips the page in; editing a record opens the form instantly.
  const [flip, setFlip] = useState(false);
  // Each tab eases in: the new page fades up from slightly below instead of swapping in at once.
  const [tabIn] = useState(() => new Animated.Value(1));
  const [tabRise] = useState(() => tabIn.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }));
  // Before paint, so the new page never shows for a frame at full strength before the fade starts.
  useLayoutEffect(() => {
    pages.current[tab]?.scrollTo({ y: 0, animated: false });
    tabIn.setValue(0);
    Animated.timing(tabIn, { toValue: 1, duration: reduceMotion.current ? 0 : 300, easing: Easing.bezier(0.25, 0.1, 0.25, 1), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [tab, tabIn, reduceMotion]);
  const sheet = useRef<FlipHandle>(null);

  const stats = useMemo(() => summarize(items, month), [items, month]);
  const view = useMemo(() => overview(items, month, today()), [items, month]);
  const thisMonth = monthLong(month);
  const lastMonth = monthLong(view.previous);
  const monthName = `${thisMonth} ${month.slice(0, 4)}`;
  const duplicates = useMemo(() => possibleDuplicates(items), [items]);
  const review = useMemo(() => items.filter(item => item.status === 'review' || duplicates.has(item.id)), [items, duplicates]);
  const latestReview = useMemo(() => review.reduce<Expense | null>((latest, item) => !latest || item.date > latest.date ? item : latest, null), [review]);
  const upcoming = useMemo(() => items.filter(item => item.status === 'unpaid').sort((a, b) => a.date.localeCompare(b.date)), [items]);
  const recent = useMemo(() => [...items].sort((a, b) => b.date.localeCompare(a.date)), [items]);
  const inboxLine = recent.length === 0 ? 'No records yet' : `${recent.length} ${recent.length === 1 ? 'record' : 'records'} · ${review.length} to review`;
  const upcomingLine = useMemo(() => {
    if (upcoming.length === 0) return 'No bills waiting';
    const now = today();
    const overdue = upcoming.filter(item => item.date < now).length;
    const next = upcoming.find(item => item.date >= now);
    return [`${upcoming.length} ${upcoming.length === 1 ? 'bill' : 'bills'}`, overdue > 0 && `${overdue} overdue`, next && `next due: ${next.merchant}, ${shortDate(next.date)}`].filter(Boolean).join(' · ');
  }, [upcoming]);
  const sameDay = view.running ? ` by the ${ordinal(view.cutoff)}` : '';
  const changeLine = view.change === null
    ? (view.total > 0 ? `Nothing recorded in ${lastMonth} to compare` : '')
    : Math.abs(view.change) < 0.0005 ? `Same as ${lastMonth}${sameDay}` : `${view.change > 0 ? '▲' : '▼'} ${percent(view.change)} vs ${lastMonth}${sameDay}`;
  const perDay = useMemo(() => daily(items, month, today(), range), [items, month, range]);
  // Only a tapped day that is still on screen is highlighted; with nothing tapped, no bar is.
  const shownIndex = selectedDay === null ? -1 : perDay.days.indexOf(selectedDay);
  const shownDay = shownIndex >= 0 && perDay.values[shownIndex] !== null ? selectedDay : null;
  const shownCount = shownIndex >= 0 ? perDay.counts[shownIndex] : 0;
  const dayDetail = useMemo(() => shownDay === null ? null : {
    title: `${weekday(month, shownDay)}, ${shownDay} ${monthShort(month)}`,
    amount: money(perDay.values[shownIndex] ?? 0),
    count: shownCount === 0 ? 'Nothing paid' : `${shownCount} paid record${shownCount === 1 ? '' : 's'}`,
  }, [shownDay, shownIndex, shownCount, month, perDay]);
  const describeDay = useCallback((d: number) => { const i = perDay.days.indexOf(d); return `${weekday(month, d)} ${d} ${monthShort(month)}, ${money(perDay.values[i] ?? 0)}`; }, [perDay, month]);
  // A touch anywhere closes the day box, except one that starts inside the chart (the chart handles those itself).
  const touchInChart = useRef(false);
  const touchInsideChart = useCallback(() => { touchInChart.current = true; }, []);
  const closeDayBox = () => { if (!touchInChart.current && selectedDay !== null) setSelectedDay(null); touchInChart.current = false; };
  const outsideTouch = Platform.OS === 'web' ? { onPointerDown: closeDayBox } : { onTouchStart: closeDayBox };
  const busyOrLoading = !loaded || busy;

  // Stable, so memoised rows don't redraw when the dashboard does.
  const open = useCallback((item: Expense) => { setEditing(item); setFlip(false); setVisible(true); }, []);
  const close = () => sheet.current ? sheet.current.close(() => setVisible(false)) : setVisible(false);
  // The + turns one full circle clockwise, and the form starts flipping up from the bottom edge once the
  // turn is 60% of the way round, so the two overlap instead of the form waiting for the spin to stop.
  // The turn starts at full speed and glides to a stop (no slow wind-up after the tap) and runs on the
  // native driver so a busy JS thread can't stutter it.
  // reduceMotion is a ref read at tap time, so it is a stable dependency; the compiler rule flags the .current read.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const addExpense = useCallback(() => {
    // While the form is open it covers the dock and the page, so only a second quick tap needs guarding.
    if (launching.current) return;
    launching.current = true;
    const duration = reduceMotion.current ? 0 : SPIN_MS;
    spin.setValue(0);
    Animated.timing(spin, { toValue: 1, duration, easing: Easing.out(Easing.cubic), useNativeDriver: Platform.OS !== 'web', isInteraction: false }).start();
    setTimeout(() => { launching.current = false; setVisible(true); }, duration * SPIN_OPEN_AT);
    setEditing(null);
    setFlip(true);
  }, [spin, reduceMotion]);
  const shiftMonth = (offset: number) => { setMonth(shiftMonthKey(month, offset)); setSelectedDay(null); };
  async function loadSamples() { await commit(mergeExpenses(items, sampleExpenses())); }
  function confirmDeleteAll() {
    const title = 'Delete all expenses?';
    const message = 'This permanently deletes your loaded expenses from your account. Gmail remains connected until you disconnect it.';
    // Alert.alert with buttons is a no-op on react-native-web, and embedded browsers may suppress window.confirm, so web confirms in place.
    if (Platform.OS === 'web') { setConfirmingDelete(true); return; }
    Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { void commit([]); } }]);
  }
  async function exportRecords() {
    try { await Share.share({ title: 'Ledger expense CSV', message: toCsv(items) }); }
    catch { Alert.alert('Sharing unavailable', 'Please try again in a moment.'); }
  }
  const row = (item: Expense, last = false, overdue = false) => <ExpenseRow key={item.id} item={item} last={last} stacked={stacked} overdue={overdue} duplicate={duplicates.has(item.id)} onOpen={open}/>;
  const inboxList = filter === 'Review' ? review : recent;
  const list = (records: Expense[]) => records.length > 0 && <View style={s.card}>{records.map((item, i) => row(item, i === records.length - 1))}</View>;
  const empty = (title: string, body: string, framed = false) => <View style={[s.empty, framed && s.card]}>
    <Text style={s.emptyTitle}>{title}</Text><Text style={s.emptyBody}>{body}</Text>
  </View>;
  const link = (label: string) => <View style={s.inlineAction}><Text style={s.link}>{label}</Text><Icon name="arrow" size={16} color={c.primaryText}/></View>;
  const navigation = <Dock tab={tab} expanded={expanded} busy={busyOrLoading} rotate={rotate} onSelect={setTab} onAdd={addExpense}/>;
  const status = <>
    {!!storageError && <Text accessibilityRole="alert" style={s.error}>{storageError}</Text>}
    {!loaded && !storageError && <Text accessibilityLiveRegion="polite" style={s.intro}>Opening your ledger…</Text>}
  </>;
  // Each page has its own scroll view; pages not on screen are hidden, not thrown away, and still update with the data.
  const page = (name: Tab, body: ReactNode) => seen.has(name) && <ScrollView key={name} ref={view => { pages.current[name] = view; }}
    style={[s.page, tab !== name && s.hidden]} contentContainerStyle={[s.content, expanded ? s.contentExpanded : { paddingBottom: DOCK_HEIGHT + DOCK_INSET + 32 }]} keyboardShouldPersistTaps="handled">
    {status}{body}
  </ScrollView>;

  return <View {...outsideTouch} style={[s.app, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]}>
    <StatusBar barStyle="light-content" />
    <View style={[s.shell, expanded && s.shellExpanded]}>
      {expanded && navigation}
      <View style={s.workspace}>
        <View style={s.header}>
          <View style={s.headerInner}>
            {!expanded && <Text style={s.logo}>ledger.</Text>}
            <Text numberOfLines={1} style={s.account}>{displayName}</Text>
          </View>
        </View>
        <Animated.View style={[s.tabPage, { opacity: tabIn, transform: [{ translateY: tabRise }] }]}>
          {page('Overview', <>
            <View style={s.statement}>
              <View style={s.monthRow}>
                <Text accessibilityRole="header" style={s.statementMonth}>{monthName}</Text>
                <View style={s.monthControls}>
                  <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => shiftMonth(-1)} style={({ pressed }) => [s.monthArrow, pressed && s.darkPressed]}><Icon name="left" size={18} color={c.onDark}/></Pressable>
                  <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => shiftMonth(1)} style={({ pressed }) => [s.monthArrow, pressed && s.darkPressed]}><Icon name="right" size={18} color={c.onDark}/></Pressable>
                </View>
              </View>

              <View style={s.answer}>
                <Text style={s.labelOnDark}>{view.running ? 'Spent this month' : `Spent in ${thisMonth}`}</Text>
                <Text adjustsFontSizeToFit numberOfLines={1} style={s.figure}>{money(stats.total)}</Text>
                <Text style={s.labelOnDark}>{stats.count === 0 ? 'No paid records yet' : `${stats.count} paid record${stats.count === 1 ? '' : 's'} · refunds deducted`}</Text>
                {!!changeLine && <Text style={[s.change, view.change !== null && view.change >= 0.0005 && s.changeUp, view.change !== null && view.change <= -0.0005 && s.changeDown]}>{changeLine}</Text>}
              </View>

              <View style={s.statementRule}/>
              {perDay.values.every(value => !value)
                ? <Text style={[s.labelOnDark, s.chartEmpty]}>Nothing paid in {thisMonth} yet.</Text>
                : <>
                  <SpendChart days={perDay.days} values={perDay.values} range={range} monthShort={monthShort(month)} selected={shownDay} onSelect={setSelectedDay} detail={dayDetail} onTouchInside={touchInsideChart} describe={describeDay}/>
                </>}
              <View accessibilityRole="tablist" style={s.range}>
                {([[7, '7 days'], [15, '15 days'], ['month', 'Month']] as const).map(([value, name]) =>
                  <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: range === value }} onPress={() => setRange(value)}
                    style={({ pressed }) => [s.rangeOption, range === value && s.rangeSelected, pressed && range !== value && s.darkPressed]}>
                    <Text style={range === value ? s.rangeTextSelected : s.rangeText}>{name}</Text>
                  </Pressable>)}
              </View>
            </View>

            {/* Section headings sit above their cards, like Recent activity, so every section starts the same way. */}
            <View>
              <Text accessibilityRole="header" style={s.cardTitle}>Waiting on you</Text>
              <View style={s.card}>
              <View style={[s.split, stacked && s.splitStacked]}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Unpaid bills ${money(stats.unpaid)}. View upcoming`} onPress={() => setTab('Upcoming')} style={({ pressed }) => [s.cell, pressed && s.rowPressed]}>
                  <Text style={s.label}>Unpaid bills</Text>
                  <Text adjustsFontSizeToFit numberOfLines={1} style={s.cellValue}>{money(stats.unpaid)}</Text>
                  <Text numberOfLines={1} style={s.muted}>{upcoming.length === 0 ? 'No bills waiting' : `${upcoming.length} bill${upcoming.length === 1 ? '' : 's'} · ${upcoming[0].merchant} due ${shortDate(upcoming[0].date)}`}</Text>
                  {link('View upcoming')}
                </Pressable>
                <View style={stacked ? s.dividerStacked : s.divider}/>
                <Pressable accessibilityRole="button" accessibilityLabel={`${review.length} to review. Review now`} onPress={() => { setFilter('Review'); setTab('Inbox'); }} style={({ pressed }) => [s.cell, pressed && s.rowPressed]}>
                  <Text style={s.label}>To review</Text>
                  <Text style={s.cellValue}>{review.length}</Text>
                  {/* The newest record waiting for review, on one line like the bills beside it. */}
                  <Text numberOfLines={1} style={s.muted}>{latestReview ? `${latestReview.merchant} · ${money(latestReview.amount)}${review.length > 1 ? ` · +${review.length - 1} more` : ''}` : 'Nothing to review'}</Text>
                  {link(review.length === 0 ? 'Open inbox' : 'Review now')}
                </Pressable>
              </View>
              </View>
            </View>

            <View style={[s.details, expanded && s.detailsExpanded]}>
              <View style={s.detailColumn}>
                <Text accessibilityRole="header" style={s.cardTitle}>Where it went</Text>
                <View style={s.card}>
                {view.categories.length > 0 ? <>
                  <View style={[s.tableRow, s.tableHead]}><Text style={[s.th, s.tableName]}>Category</Text><Text style={[s.th, s.tableNum]}>{thisMonth}</Text><Text style={[s.th, s.tableNum]}>vs {monthShort(view.previous)}</Text></View>
                  {view.categories.map((item, i) => <View key={item.category} style={[s.tableRow, i === view.categories.length - 1 && s.rowLast]}>
                    <Text style={[s.td, s.tableName]}>{item.category}</Text>
                    <Text style={[s.td, s.tableNum]}>{money(item.amount)}</Text>
                    <Text style={[s.td, s.tableNum, s.mutedNum, item.change !== null && item.change > 0 && s.tableUp]}>{item.change === null ? (item.amount > 0 ? 'new' : '—') : Math.abs(item.change) < 0.005 ? 'no change' : percent(item.change, 0)}</Text>
                  </View>)}
                </> : empty('A fresh start', 'Add an expense or connect Gmail in Settings to see where your money goes.')}
                </View>
              </View>
              <View style={s.detailColumn}>
                <View style={s.sectionRow}><Text accessibilityRole="header" style={s.sectionTitle}>Recent activity</Text><Pressable accessibilityRole="button" onPress={() => { setFilter('All'); setTab('Inbox'); }} style={({ pressed }) => [s.textButton, pressed && s.rowPressed]}>{link('View all')}</Pressable></View>
                {list(recent.slice(0, 4))}
                {items.length === 0 && loaded && <View style={s.card}><Text style={s.intro}>Your next expense starts the story.</Text><ActionButton label="Add an expense" onPress={addExpense} secondary disabled={busyOrLoading}/>{SHOW_SAMPLES && <><ActionButton label="Explore sample invoices" onPress={loadSamples} secondary disabled={busyOrLoading}/><Text style={s.caption}>Five fictional records to explore the review workflow.</Text></>}</View>}
              </View>
            </View>
          </>)}

          {page('Inbox', <>
            <Text accessibilityRole="header" style={s.title}>Expense inbox</Text>
            <Text style={s.intro}>{inboxLine}</Text>
            <View style={s.chips}>{(['All', 'Review'] as const).map(value => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: filter === value }} onPress={() => { setFilter(value); setInboxRows(INBOX_PAGE); }} style={({ pressed }) => [s.chip, filter === value && s.chipActive, pressed && s.pressed]}><Text style={filter === value ? s.chipSelected : s.chipText}>{value === 'Review' ? `Needs review (${review.length})` : 'All records'}</Text></Pressable>)}</View>
            {list(inboxList.slice(0, inboxRows))}
            {inboxList.length > inboxRows && <ActionButton label={`Show ${Math.min(INBOX_PAGE, inboxList.length - inboxRows)} more`} onPress={() => setInboxRows(rows => rows + INBOX_PAGE)} secondary disabled={false}/>}
            {(filter === 'Review' ? review : recent).length === 0 && empty(filter === 'Review' ? 'All caught up' : 'Your inbox is ready', filter === 'Review' ? 'There are no records waiting for review or possible duplicates.' : 'Add an expense with + or connect Gmail in Settings to import invoices.', true)}
          </>)}

          {page('Upcoming', <>
            <Text accessibilityRole="header" style={s.title}>Coming up</Text>
            <Text style={s.intro}>{upcomingLine}</Text>
            <View style={s.answer}><Text style={s.label}>Total outstanding · all dates</Text><Text adjustsFontSizeToFit numberOfLines={1} style={s.figure}>{money(stats.unpaid)}</Text></View>
            {upcoming.length > 0 && <View style={s.card}>{upcoming.map((item, i) => row(item, i === upcoming.length - 1, item.date < today()))}</View>}
            {upcoming.length === 0 && empty('Nothing outstanding', 'Unpaid invoices will appear here, separate from your spending.', true)}
            <Text style={s.caption}>When paying an invoice, open it, change the status to Paid, and set the date to the payment date.</Text>
          </>)}

          {page('Settings', <>
            <Text accessibilityRole="header" style={s.title}>Make it yours</Text>
            <GmailConnection onImport={refresh} disabled={busyOrLoading} Button={ActionButton} styles={s} />
            <View style={s.settingSection}><View style={s.settingHeading}><Icon name="device" color={c.ink}/><Text accessibilityRole="header" style={s.settingTitle}>Your Ledger account</Text></View><Text style={s.intro}>{account.session?.user.email}</Text><Text style={s.intro}>Expenses are saved in your account and available across your devices. Signing out of this app keeps your expenses and any connected Gmail tracking.</Text><Text style={s.muted}>Currency: INR · Indian rupees</Text><ActionButton label="Sign out" onPress={() => { void account.signOut().catch(reason => Alert.alert('Could not sign out', reason instanceof Error ? reason.message : 'Please try again.')); }} secondary disabled={busy}/></View>
            <View style={s.settingSection}>
              <Text accessibilityRole="header" style={s.settingTitle}>Your data</Text>
              <Text style={s.intro}>Share every record as CSV text to keep a copy or open it in a spreadsheet.</Text>
              <ActionButton label="Share records as CSV text" onPress={exportRecords} secondary disabled={busyOrLoading}/>
            </View>
            <View style={s.deleteSection}>
              <Text accessibilityRole="header" style={s.settingTitle}>Delete</Text>
              {!confirmingDelete && <Text style={s.intro}>Removes every expense from your account. Gmail stays connected. This can’t be undone.</Text>}
              {confirmingDelete
              ? <><Text style={s.intro}>Delete all expenses? This permanently deletes your loaded expenses from your account. Gmail remains connected until you disconnect it.</Text><ActionButton label="Yes, delete all expenses" onPress={() => { setConfirmingDelete(false); void commit([]); }} destructive disabled={busyOrLoading}/><ActionButton label="Cancel" onPress={() => setConfirmingDelete(false)} secondary disabled={false}/></>
              : <ActionButton label="Delete all expenses" onPress={confirmDeleteAll} secondary destructive disabled={busyOrLoading}/>}
            </View>
          </>)}
        </Animated.View>
        {!expanded && navigation}
      </View>
    </View>

    <FlipSheet ref={sheet} visible={visible} flip={flip} onRequestClose={close}>
      <ExpenseForm editing={editing} items={items} duplicateOf={editing ? duplicates.get(editing.id) ?? [] : []} commit={commit} busy={busy} loaded={loaded} storageError={storageError} onClose={close}/>
    </FlipSheet>
  </View>;
}

type FormProps = { editing: Expense | null; items: Expense[]; duplicateOf: Expense[]; commit: (next: Expense[]) => Promise<boolean>; busy: boolean; loaded: boolean; storageError: string; onClose: () => void };

/** The new / review record form. It mounts each time the sheet opens, starting from the record it was opened on. */
function ExpenseForm({ editing, items, duplicateOf, commit, busy, loaded, storageError, onClose }: FormProps) {
  const insets = useSafeAreaInsets();
  const [merchant, setMerchant] = useState(editing?.merchant ?? '');
  const [amount, setAmount] = useState(editing ? (editing.amount / 100).toFixed(2) : '');
  const [date, setDate] = useState(editing?.date ?? today());
  const [category, setCategory] = useState<Expense['category']>(editing?.category ?? 'Other');
  const [status, setStatus] = useState<Expense['status']>(editing?.status ?? 'paid');
  const [kind, setKind] = useState<Expense['kind']>(editing?.kind ?? 'expense');
  const [formError, setFormError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const busyOrLoading = !loaded || busy;
  // "Keep both" remembers the pair so it isn't flagged again.
  async function keepBoth() {
    if (!editing) return;
    const kept = { ...editing, notDuplicateOf: [...new Set([...(editing.notDuplicateOf ?? []), ...duplicateOf.map(other => other.id)])] };
    if (await commit(items.map(old => old.id === editing.id ? kept : old))) onClose();
  }
  async function remove() {
    if (editing && await commit(items.filter(old => old.id !== editing.id))) onClose();
  }
  async function save() {
    const parsed = parseAmount(amount);
    if (!merchant.trim() || !parsed || !validDate(date)) { setFormError('Enter a merchant, a positive amount with up to 2 decimals, and a valid YYYY-MM-DD date.'); return; }
    if (kind === 'refund' && status === 'unpaid') { setFormError('A refund must be received (paid) or awaiting review.'); return; }
    const item: Expense = { id: editing?.id ?? manualId(), merchant: merchant.trim(), amount: parsed, date, category, status, kind, source: editing?.source ?? 'Manual entry', note: editing?.note ?? '', ...(editing?.email ? { email: editing.email } : {}), ...(editing?.notDuplicateOf ? { notDuplicateOf: editing.notDuplicateOf } : {}) };
    if (await commit(editing ? items.map(old => old.id === editing.id ? item : old) : [...items, item])) onClose();
  }
  return <KeyboardAvoidingView style={[s.modal, { paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.formHeader}><Text accessibilityRole="header" style={s.formTitle}>{editing ? 'Review record' : 'New expense'}</Text><Pressable accessibilityRole="button" accessibilityLabel="Close expense form" onPress={onClose} style={({ pressed }) => [s.closeButton, pressed && s.rowPressed]}><Icon name="close" color={c.ink}/></Pressable></View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.formContent}>
        {editing && duplicateOf.length > 0 && <View style={s.duplicateBox}>
          <Text style={s.rowTitle}>Possible duplicate</Text>
          <Text style={s.intro}>{duplicateOf.length === 1 ? 'Another record looks like the same payment:' : `${duplicateOf.length} other records look like the same payment:`}</Text>
          {duplicateOf.slice(0, 3).map(other => <Text key={other.id} style={s.muted}>{other.merchant} · {money(other.amount)} · {shortDate(other.date)} · {other.source}</Text>)}
          {confirmingDelete
            ? <><Text style={s.intro}>Delete this record? The other one stays. This can’t be undone.</Text><ActionButton label="Yes, delete this record" onPress={remove} destructive disabled={busyOrLoading}/><ActionButton label="Cancel" onPress={() => setConfirmingDelete(false)} secondary disabled={false}/></>
            : <><ActionButton label="Keep both" onPress={keepBoth} secondary disabled={busyOrLoading}/><ActionButton label="Delete this record" onPress={() => setConfirmingDelete(true)} secondary destructive disabled={busyOrLoading}/></>}
        </View>}
        <Text style={s.fieldLabel}>Merchant</Text><TextInput accessibilityLabel="Merchant" value={merchant} onChangeText={setMerchant} placeholder="e.g. Adobe" placeholderTextColor={c.muted} {...inputColors} style={s.input}/>
        <Text style={s.fieldLabel}>Amount · INR</Text><TextInput accessibilityLabel="Amount in rupees" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" placeholderTextColor={c.muted} {...inputColors} style={[s.input, s.amountInput]}/>
        <Text style={s.fieldLabel}>{status === 'unpaid' ? 'Due date' : 'Transaction date'} · YYYY-MM-DD</Text><TextInput accessibilityLabel="Date in YYYY-MM-DD format" value={date} onChangeText={setDate} autoCapitalize="none" {...inputColors} style={s.input}/>
        <Text style={s.fieldLabel}>Category</Text><View style={s.chips}>{categories.map(value => <Pressable accessibilityRole="button" accessibilityState={{ selected: category === value }} key={value} onPress={() => setCategory(value)} style={({ pressed }) => [s.chip, category === value && s.chipActive, pressed && s.pressed]}><Text style={category === value ? s.chipSelected : s.chipText}>{value}</Text></Pressable>)}</View>
        <Text style={s.fieldLabel}>Type</Text><View style={s.chips}>{(['expense', 'refund'] as const).map(value => <Pressable accessibilityRole="button" accessibilityState={{ selected: kind === value }} key={value} onPress={() => setKind(value)} style={({ pressed }) => [s.chip, kind === value && s.chipActive, pressed && s.pressed]}><Text style={kind === value ? s.chipSelected : s.chipText}>{value === 'refund' ? 'Refund' : 'Expense'}</Text></Pressable>)}</View>
        <Text style={s.fieldLabel}>Payment status</Text><View style={s.chips}>{(['paid', 'unpaid', 'review'] as const).map(value => <Pressable accessibilityRole="button" accessibilityState={{ selected: status === value }} key={value} onPress={() => setStatus(value)} style={({ pressed }) => [s.chip, status === value && s.chipActive, pressed && s.pressed]}><Text style={status === value ? s.chipSelected : s.chipText}>{value === 'review' ? 'Needs review' : value === 'paid' ? 'Paid / received' : 'Unpaid'}</Text></Pressable>)}</View>
        {editing && <View style={s.source}><Text style={s.fieldLabel}>Source</Text><Text style={s.rowTitle}>{editing.source}</Text><Text style={s.intro}>{editing.note}</Text>{editing.email && <ActionButton label="Open source in Gmail" onPress={() => { void Linking.openURL(editing.email!.sourceUrl).catch(() => Alert.alert('Could not open Gmail', 'Open Gmail and search for the subject shown above.')); }} secondary disabled={false} />}</View>}
        {!!formError && <Text accessibilityRole="alert" style={s.error}>{formError}</Text>}
        {!!storageError && <Text accessibilityRole="alert" style={s.error}>{storageError}</Text>}
        <ActionButton label={busy ? 'Saving…' : 'Save record'} onPress={save} disabled={busyOrLoading}/>
        {editing && duplicateOf.length === 0 && <View style={s.deleteSection}>
          {confirmingDelete
            ? <><Text accessibilityRole="alert" style={s.intro}>Delete this record? This can’t be undone.</Text><ActionButton label="Yes, delete this record" onPress={remove} destructive disabled={busyOrLoading}/><ActionButton label="Cancel" onPress={() => setConfirmingDelete(false)} secondary disabled={false}/></>
            : <ActionButton label="Delete record" onPress={() => setConfirmingDelete(true)} secondary destructive disabled={busyOrLoading}/>}
        </View>}
      </ScrollView>
    </KeyboardAvoidingView>;
}

const tabular = { fontVariant: ['tabular-nums'] } as const;
const s = StyleSheet.create({
  app: { flex: 1, backgroundColor: c.background },
  shell: { flex: 1 }, tabPage: { flex: 1 }, page: { flex: 1 }, hidden: { display: 'none' }, shellExpanded: { flexDirection: 'row' }, workspace: { flex: 1, minWidth: 0 },
  header: { height: 56, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: c.border, paddingHorizontal: 16 },
  headerInner: { flexDirection: 'row', alignItems: 'center', gap: 12, width: '100%', maxWidth: 1080, alignSelf: 'center' },
  logo: { fontFamily: font.regular, fontSize: 20, lineHeight: 28, color: c.ink, letterSpacing: -0.4 },
  account: { ...type.label, color: c.muted, flex: 1, textAlign: 'right' },
  content: { paddingHorizontal: 16, paddingTop: 24, gap: 16, width: '100%', maxWidth: 1080, alignSelf: 'center' },
  contentExpanded: { paddingHorizontal: 40, paddingTop: 32, paddingBottom: 48 },
  title: { ...type.headline, color: c.ink, flexShrink: 1 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  monthControls: { flexDirection: 'row', gap: 8 },
  monthArrow: { width: 40, height: 40, borderRadius: 999, borderWidth: 1, borderColor: c.outlineOnDark, alignItems: 'center', justifyContent: 'center' },
  // The statement box: the one grey panel on the page, so the month's total is what the eye lands on.
  statement: { backgroundColor: c.panel, borderRadius: 16, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 20 },
  statementMonth: { ...type.title, color: c.onDark, flexShrink: 1 },
  answer: { gap: 4, paddingTop: 12 },
  labelOnDark: { ...type.label, color: c.mutedOnDark },
  figure: { ...type.figure, color: c.onDark, ...tabular },
  change: { ...type.label, color: c.mutedOnDark }, changeUp: { color: c.increaseOnDark }, changeDown: { color: c.decreaseOnDark },
  statementRule: { height: 1, backgroundColor: c.outlineOnDark, marginVertical: 16 },
  chartEmpty: { paddingVertical: 24, textAlign: 'center' },
  range: { flexDirection: 'row', gap: 2, padding: 3, borderWidth: 1, borderColor: c.outlineOnDark, borderRadius: 999, marginTop: 16 },
  rangeOption: { flex: 1, minHeight: 40, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  rangeSelected: { backgroundColor: c.onDark },
  rangeText: { ...type.label, color: c.mutedOnDark }, rangeTextSelected: { fontFamily: font.medium, fontSize: 13, lineHeight: 18, color: c.onButton },
  darkPressed: { backgroundColor: c.outlineOnDark },
  label: { ...type.label, color: c.muted, flexShrink: 1 },
  muted: { ...type.label, color: c.muted },
  tableUp: { color: c.negative },
  card: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 16, padding: 16 },
  cardTitle: { ...type.section, color: c.ink, marginBottom: 12 },
  split: { flexDirection: 'row', alignItems: 'stretch' }, splitStacked: { flexDirection: 'column' },
  cell: { flex: 1, minWidth: 0, gap: 4, borderRadius: 8, paddingVertical: 4, paddingHorizontal: 4 },
  divider: { width: 1, backgroundColor: c.border, marginHorizontal: 12 }, dividerStacked: { height: 1, backgroundColor: c.border, marginVertical: 12 },
  cellValue: { fontFamily: font.regular, fontSize: 22, lineHeight: 30, color: c.ink, ...tabular },
  inlineAction: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  link: { fontFamily: font.regular, fontSize: 13, lineHeight: 18, color: c.primaryText },
  details: { gap: 16 }, detailsExpanded: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 }, detailColumn: { flex: 1, minWidth: 0 },
  tableRow: { flexDirection: 'row', alignItems: 'center', minHeight: 36, borderBottomWidth: 1, borderColor: c.rule, gap: 8 },
  tableHead: { minHeight: 28 },
  th: { ...type.label, color: c.muted }, td: { fontFamily: font.light, fontSize: 14, lineHeight: 20, color: c.ink, ...tabular },
  tableName: { flex: 1.2 }, tableNum: { flex: 1, textAlign: 'right' }, mutedNum: { color: c.muted },
  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 },
  sectionTitle: { ...type.section, color: c.ink, flexShrink: 1 },
  textButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4, borderRadius: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderColor: c.rule, paddingVertical: 12, minHeight: 64 },
  rowLast: { borderBottomWidth: 0 }, rowStacked: { flexDirection: 'column', alignItems: 'stretch', gap: 8 }, rowPressed: { backgroundColor: c.raised },
  rowDescription: { flex: 1, minWidth: 0, gap: 2 }, rowFigures: { alignItems: 'flex-end', gap: 4, flexShrink: 0 }, rowFiguresStacked: { alignItems: 'flex-start' },
  rowTitle: { ...type.bodyStrong, color: c.ink }, amount: { ...type.bodyStrong, color: c.ink, ...tabular },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }, pillText: { ...type.pill },
  pillNeutral: { backgroundColor: c.pillNeutral }, onPillNeutral: { color: c.onPillNeutral },
  pillWarning: { backgroundColor: c.pillWarning, borderWidth: 1, borderColor: c.pillWarningBorder, paddingVertical: 1, paddingHorizontal: 7 }, onPillWarning: { color: c.onPillWarning },
  pillUnpaid: { backgroundColor: c.pillUnpaid, borderWidth: 1, borderColor: c.pillUnpaidBorder, paddingVertical: 1, paddingHorizontal: 7 }, onPillUnpaid: { color: c.onPillUnpaid },
  button: { minHeight: 48, borderRadius: 999, backgroundColor: c.button, alignItems: 'center', justifyContent: 'center', padding: 14, marginTop: 16 }, buttonPressed: { backgroundColor: c.buttonPressed },
  secondary: { backgroundColor: c.surface, borderColor: c.outline, borderWidth: 1 },
  buttonText: { ...type.bodyStrong, color: c.onButton }, secondaryText: { color: c.ink }, destructive: { backgroundColor: 'transparent', borderColor: c.danger, borderWidth: 1 }, destructiveText: { color: c.danger }, pressed: { opacity: 0.72 }, disabled: { opacity: 0.4 },
  dock: { position: 'absolute', left: DOCK_INSET, right: DOCK_INSET, bottom: DOCK_INSET, height: DOCK_HEIGHT, borderRadius: DOCK_HEIGHT / 2, backgroundColor: c.bar, borderWidth: 1, borderColor: c.border, flexDirection: 'row', padding: 6, gap: 4 },
  rail: { width: 112, backgroundColor: c.bar, borderRightWidth: 1, borderRightColor: c.border, paddingTop: 20, paddingHorizontal: 10, gap: 8 },
  railBrand: { fontFamily: font.regular, fontSize: 20, lineHeight: 28, color: c.onDark, textAlign: 'center', marginBottom: 20 },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: (DOCK_HEIGHT - 12) / 2 }, railItem: { flex: 0, minHeight: 64, borderRadius: 12 },
  dockAddSlot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dockAdd: { width: 48, height: 48, borderRadius: 24, backgroundColor: c.button, alignItems: 'center', justifyContent: 'center' },
  railAdd: { minHeight: 48, marginTop: 8, borderRadius: 24, backgroundColor: c.button, justifyContent: 'center' },
  railAddInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  railAddText: { fontFamily: font.medium, fontSize: 14, lineHeight: 20, color: c.onButton },
  navItemActive: { backgroundColor: c.button }, navPressed: { opacity: 0.7 },
  navText: { fontFamily: font.regular, fontSize: 12, lineHeight: 16, color: c.mutedOnDark }, navActive: { color: c.onButton, fontFamily: font.medium },
  intro: { ...type.body, color: c.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4, marginBottom: 4 }, chip: { borderRadius: 999, backgroundColor: c.surface, borderWidth: 1, borderColor: c.outline, paddingHorizontal: 14, paddingVertical: 10, minHeight: 44, justifyContent: 'center' }, chipActive: { backgroundColor: c.button, borderColor: c.button }, chipSelected: { ...type.bodyStrong, color: c.onButton }, chipText: { ...type.body, color: c.muted },
  empty: { paddingVertical: 8, gap: 4 }, emptyTitle: { ...type.title, color: c.ink }, emptyBody: { ...type.body, color: c.muted }, caption: { ...type.label, color: c.muted, marginVertical: 8 },
  overdue: { color: c.danger }, duplicate: { color: c.ink },
  settingSection: { borderBottomWidth: 1, borderColor: c.border, paddingTop: 8, paddingBottom: 24, gap: 8 }, settingHeading: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 4 }, settingTitle: { ...type.section, color: c.ink, flexShrink: 1 }, deleteSection: { paddingTop: 8, gap: 8 },
  modal: { flex: 1, backgroundColor: c.background }, formHeader: { paddingHorizontal: 16, height: 56, borderBottomWidth: 1, borderColor: c.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 16 }, formTitle: { ...type.title, color: c.ink, flexShrink: 1 }, closeButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  formContent: { padding: 16, paddingBottom: 48, width: '100%', maxWidth: 620, alignSelf: 'center' }, fieldLabel: { ...type.label, color: c.ink, marginTop: 20, marginBottom: 8 }, input: { ...type.body, color: c.ink, backgroundColor: c.surface, borderColor: c.outline, borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 48 }, amountInput: { ...numeralStyle(font.light), fontSize: 26, lineHeight: 34, ...tabular }, source: { borderTopWidth: 1, borderColor: c.border, marginTop: 24 }, duplicateBox: { borderWidth: 1, borderColor: c.pillUnpaidBorder, borderRadius: 16, padding: 16, gap: 8, marginBottom: 8 }, error: { ...type.body, color: c.error, backgroundColor: c.errorContainer, padding: 14, borderRadius: 16 },
});
