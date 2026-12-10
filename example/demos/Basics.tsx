// The gallery's page for the building blocks: Button, Card, Tabs and the layer under them.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useGlassTheme } from '../../src/backdrop';
import { GlassButton } from '../../src/glass-button';
import { GlassCard } from '../../src/glass-card';
import { GlassDrop, GlassLayer } from '../../src/glass-layer';
import { GlassTabs } from '../../src/glass-tabs';

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { dark } = useGlassTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.title, { color: dark ? '#a3a3a3' : '#525252' }]}>{title}</Text>
      {children}
    </View>
  );
}

export default function Basics() {
  const { dark } = useGlassTheme();
  const [view, setView] = useState('week');
  const [apart, setApart] = useState(true);
  const [pulse, setPulse] = useState(0);
  const ink = dark ? '#fafafa' : '#171717';
  return (
    <View style={styles.page}>
      <Section title="Button">
        <View style={styles.row}>
          <GlassButton size="lg" onPress={() => {}}>Clear</GlassButton>
          <GlassButton size="lg" onPress={() => {}}>Near</GlassButton>
        </View>
        <View style={styles.row}>
          <GlassButton material="tinted" color="#2563EB">Tinted</GlassButton>
          <GlassButton size="sm">Small</GlassButton>
          <GlassButton disabled>Disabled</GlassButton>
        </View>
      </Section>

      <Section title="Card">
        <GlassCard style={styles.card}>
          <Text style={{ color: ink, fontSize: 18, fontWeight: '700' }}>Frosted glass</Text>
          <Text style={{ color: dark ? '#d4d4d4' : '#525252', fontSize: 14 }}>Its face frosts and tints whatever lies behind it, so the text stays readable.</Text>
        </GlassCard>
        <GlassCard blur={0} tint={0.25} style={styles.card}>
          <Text style={{ color: ink, fontSize: 18, fontWeight: '700' }}>Clearer glass</Text>
        </GlassCard>
      </Section>

      <Section title="Tabs">
        <GlassTabs options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} value={view} onValueChange={setView} />
        <GlassTabs size="lg" highlightColor="#2563EB" selectedTextColor="#ffffff" options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }]} value={view} onValueChange={setView} />
      </Section>

      <Section title="Layer">
        <GlassLayer droplet={apart ? 'apart' : 'merged'} pulse={pulse} style={styles.layer}>
          <Text style={{ color: ink, fontSize: 16, fontWeight: '600' }}>One body</Text>
          <GlassDrop style={styles.drop}>
            <Text style={{ color: ink, fontSize: 18 }}>+</Text>
          </GlassDrop>
        </GlassLayer>
        <View style={styles.row}>
          <GlassButton size="sm" onPress={() => setApart((on) => !on)}>{apart ? 'Merge' : 'Split'}</GlassButton>
          <GlassButton size="sm" onPress={() => setPulse((n) => n + 1)}>Pulse</GlassButton>
        </View>
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 32, padding: 20 },
  section: { gap: 16, alignItems: 'flex-start' },
  title: { fontSize: 13, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  card: { alignSelf: 'stretch', padding: 20, gap: 6 },
  layer: { height: 52, paddingLeft: 24, flexDirection: 'row', alignItems: 'center', gap: 24 },
  drop: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center' },
});
