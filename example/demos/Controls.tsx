// The gallery's page for the controls: Slide to Confirm, Switch, Checkbox, Range Slider and the icons.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useGlassTheme } from '../../src/backdrop';
import { Checkbox } from '../../src/controls/Checkbox';
import { Icon, iconNames } from '../../src/controls/Icon';
import { RangeSlider } from '../../src/controls/RangeSlider';
import { Switch } from '../../src/controls/Switch';
import { GlassButton } from '../../src/glass-button';
import { GlassSlideToConfirm } from '../../src/glass-slide-to-confirm';

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { dark } = useGlassTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.title, { color: dark ? '#a3a3a3' : '#525252' }]}>{title}</Text>
      {children}
    </View>
  );
}

/** A line of a settings list: its name, and a switch with no label of its own. */
function Row({ name, color, first = false }: { name: string; color?: string; first?: boolean }) {
  const { dark } = useGlassTheme();
  const [on, setOn] = useState(first);
  return (
    <View style={styles.setting}>
      <Text style={[styles.name, { color: dark ? '#fafafa' : '#171717' }]}>{name}</Text>
      <Switch checked={on} onChange={setOn} color={color} surface={dark ? '#1c1c1e' : '#f4f4f5'} accessibilityLabel={name} />
    </View>
  );
}

export default function Controls() {
  const { dark } = useGlassTheme();
  const [round, setRound] = useState(0);
  const [volume, setVolume] = useState(40);
  const [weight, setWeight] = useState(22.5);
  const ink = dark ? '#fafafa' : '#171717';
  return (
    <View style={styles.page}>
      <Section title="Slide to confirm">
        <GlassSlideToConfirm resetKey={round} pendingLabel="Sending" successLabel="Sent" onConfirm={() => wait(1600)}>
          Slide to send $240
        </GlassSlideToConfirm>
        {/* Beside a button it shares the row, and the short label takes over where the whole one does not fit. */}
        <View style={styles.row}>
          <GlassButton size="lg" style={styles.beside} onPress={() => setRound((n) => n + 1)}>
            Start over
          </GlassButton>
          <GlassSlideToConfirm size={52} color="#2563EB" shortLabel="Start" resetAfter={900} style={styles.grow} onConfirm={() => {}}>
            Slide to start the timer
          </GlassSlideToConfirm>
        </View>
        <GlassSlideToConfirm
          size="sm"
          color="#DC2626"
          errorLabel="Failed, slide again"
          icon={(color, size) => <Icon name="close" color={color} size={size} />}
          onConfirm={async () => {
            await wait(900);
            throw new Error('offline');
          }}
          onConfirmError={() => {}}>
          Slide to delete
        </GlassSlideToConfirm>
        <GlassSlideToConfirm size="xl" fill={false} mirror resetAfter={1200} onConfirm={() => wait(600)}>
          Slide to open
        </GlassSlideToConfirm>
        <GlassSlideToConfirm size="lg" accessibilityLabel="Unlock" resetAfter={900} onConfirm={() => {}} />
        <GlassSlideToConfirm disabled onConfirm={() => {}}>
          Unavailable
        </GlassSlideToConfirm>
      </Section>

      <Section title="Switch">
        <View style={[styles.card, { backgroundColor: dark ? '#1c1c1e' : '#f4f4f5' }]}>
          <Row name="Rest timer sound" first />
          <Row name="Keep the screen on" color="#22C55E" />
        </View>
        <Switch label="Notifications" description="Push and email" checked />
        <View style={styles.row}>
          <Switch size="sm" accessibilityLabel="Small" />
          <Switch size="lg" accessibilityLabel="Large" checked />
          <Switch disabled accessibilityLabel="Unavailable" checked />
        </View>
      </Section>

      <Section title="Checkbox">
        <Checkbox label="Remember this device" description="For 30 days" />
        <Checkbox label="Warm-up done" shape="circle" size="lg" color="#22C55E" checked={false} />
        <View style={styles.row}>
          <Checkbox size="sm" accessibilityLabel="Small" />
          <Checkbox disabled accessibilityLabel="Unavailable" />
        </View>
      </Section>

      <Section title="Range slider">
        <RangeSlider label="Volume" value={volume} onChange={setVolume} startIcon="volume" />
        <RangeSlider label={`${weight} kg`} accessibilityLabel="Weight" value={weight} onChange={setWeight} max={50} step={2.5} showValue={false} color="#22C55E" size="lg" />
        <RangeSlider size="sm" showValue={false} accessibilityLabel="Brightness" startIcon="moon" endIcon="sun" restFrost={0} lensScale={0.7} />
      </Section>

      <Section title="Icons">
        <View style={styles.icons}>
          {iconNames.map((name) => (
            <Icon key={name} name={name} size={24} color={ink} />
          ))}
        </View>
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 32, padding: 20 },
  section: { gap: 16, alignItems: 'flex-start' },
  title: { fontSize: 13, fontWeight: '600' },
  row: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 16 },
  grow: { flex: 1 },
  beside: { alignSelf: 'center' },
  card: { alignSelf: 'stretch', borderRadius: 20, paddingHorizontal: 20, paddingVertical: 8 },
  setting: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, paddingVertical: 12 },
  name: { flexShrink: 1, fontSize: 15, fontWeight: '500' },
  icons: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
});
