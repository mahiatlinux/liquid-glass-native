// The gallery's page for what moves the whole page: the gather, and the sweep a page turns behind.
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useGlassTheme } from '../../src/backdrop';
import { GlassActionButton } from '../../src/glass-action-button';
import { GlassButton } from '../../src/glass-button';
import { gatherPage } from '../../src/glass-gather';
import { sweepFrom, sweepPage, type SWEEP, type SweepFrom } from '../../src/glass-sweep';

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const BLUE = ['#1e3a8a', '#2563eb', '#60a5fa', '#dbeafe'];

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { dark } = useGlassTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.title, { color: dark ? '#a3a3a3' : '#525252' }]}>{title}</Text>
      {children}
    </View>
  );
}

/** A button the page turns from. */
function Sweep({ label, from, tune, colors, onTurn }: { label: string; from: SweepFrom; tune?: Partial<typeof SWEEP>; colors?: readonly string[]; onTurn: () => void }) {
  const host = useRef<View>(null);
  const turn = () => {
    const plays = !!host.current && sweepPage({ ...sweepFrom(host.current, from), tune: { gather: 500, ...tune }, colors, work: wait(400), change: onTurn });
    if (!plays) onTurn();
  };
  return (
    <View ref={host} collapsable={false}>
      <GlassButton onPress={turn}>{label}</GlassButton>
    </View>
  );
}

/** `onTurn`: turns the page (the gallery goes from light to dark and back). */
export default function Page({ onTurn }: { onTurn: () => void }) {
  const [round, setRound] = useState(0);
  return (
    <View style={styles.page}>
      <Section title="Gather: hold a point of the page">
        <GlassButton onPress={(e) => void gatherPage({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY })}>Gather here</GlassButton>
      </Section>
      <Section title="Sweep: the page turns behind a wave">
        <View style={styles.row}>
          <Sweep label="Top" from="top" onTurn={onTurn} />
          <Sweep label="Bottom" from="bottom" onTurn={onTurn} />
          <Sweep label="Left" from="left" onTurn={onTurn} />
        </View>
        <View style={styles.row}>
          <Sweep label="Right" from="right" onTurn={onTurn} />
          <Sweep label="Ring" from="center" onTurn={onTurn} />
          <Sweep label="Blue" from="bottom" colors={BLUE} onTurn={onTurn} />
        </View>
      </Section>
      <Section title="Sweep: glimm's band">
        <View style={styles.row}>
          <Sweep label="Band" from="top" tune={{ look: 'band' }} onTurn={onTurn} />
          <Sweep label="Dissolve" from="left" tune={{ look: 'band', soft: 1.2, hold: 1.8 }} onTurn={onTurn} />
          <Sweep label="Wake" from="center" tune={{ look: 'band' }} colors={BLUE} onTurn={onTurn} />
        </View>
      </Section>
      <Section title="Sweep on an action">
        <GlassActionButton resetKey={round} size="lg" material="tinted" color="#2563EB" pendingLabel="Publishing" successLabel="Published" onAction={() => wait(1500)} sweep={{ change: onTurn, from: 'center', colors: BLUE }}>
          Publish
        </GlassActionButton>
        <GlassButton size="sm" onPress={() => setRound((n) => n + 1)}>Start over</GlassButton>
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 32, padding: 20 },
  section: { gap: 16, alignItems: 'flex-start' },
  title: { fontSize: 13, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
