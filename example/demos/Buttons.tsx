// The gallery's page for the buttons: Action Button, Badge and Button Group.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useGlassTheme } from '../../src/backdrop';
import { GlassActionButton } from '../../src/glass-action-button';
import { GlassBadge } from '../../src/glass-badge';
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassButtonGroupText } from '../../src/glass-button-group';

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** A chevron that points left, and three dots: the icons of the groups below. */
function Back({ color, size }: { color: string; size: number }) {
  const arm = size * 0.42;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: arm, height: arm, marginLeft: arm / 2, borderLeftWidth: 2, borderBottomWidth: 2, borderColor: color, borderRadius: 1, transform: [{ rotate: '45deg' }] }} />
    </View>
  );
}
function More({ color, size }: { color: string; size: number }) {
  const dot = size / 5.5;
  return (
    <View style={{ width: size, height: size, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: color }} />
      ))}
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { dark } = useGlassTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.title, { color: dark ? '#a3a3a3' : '#525252' }]}>{title}</Text>
      {children}
    </View>
  );
}

export default function Buttons() {
  const { dark } = useGlassTheme();
  const [round, setRound] = useState(0);
  const [count, setCount] = useState(3);
  const ink = dark ? '#fafafa' : '#171717';
  return (
    <View style={styles.page}>
      <Section title="Action button">
        <GlassActionButton resetKey={round} material="tinted" color={dark ? '#fafafa' : '#171717'} pendingLabel="Deploying" successLabel="Deployed" onAction={() => wait(1600)}>
          Deploy
        </GlassActionButton>
        <GlassActionButton size="lg" pendingLabel="Saving" successLabel="Saved" resetAfter={2400} onAction={() => wait(1200)}>
          Save changes
        </GlassActionButton>
        <GlassActionButton
          size="sm"
          material="tinted"
          color="#2563EB"
          pendingLabel="Sending"
          errorLabel="Failed, try again"
          resetKey={round}
          onAction={async () => {
            await wait(1000);
            throw new Error('offline');
          }}
          onActionError={() => {}}>
          Send
        </GlassActionButton>
        <GlassButtonGroup material="clear">
          <GlassButtonGroupItem onPress={() => setRound((n) => n + 1)}>Start over</GlassButtonGroupItem>
        </GlassButtonGroup>
      </Section>

      <Section title="Badge">
        <View style={styles.cardWrap}>
          <View style={[styles.card, { backgroundColor: dark ? '#1c1c1e' : '#f4f4f5' }]}>
            <Text style={{ color: ink, fontSize: 15, fontWeight: '600' }}>Weekly plans</Text>
            <Text style={{ color: dark ? '#a3a3a3' : '#737373', fontSize: 13 }}>Sort out the week ahead</Text>
          </View>
          <GlassBadge style={styles.badge}>New</GlassBadge>
        </View>
        <View style={styles.row}>
          <GlassBadge color="#16A34A">Live</GlassBadge>
          <GlassBadge color="#171717" dotColor="#FACC15" speed={0.25} style={{ width: 112 }}>
            Limited offer
          </GlassBadge>
        </View>
      </Section>

      <Section title="Button group">
        <GlassButtonGroup accessibilityLabel="Message">
          <GlassButtonGroupItem onPress={() => {}}>Archive</GlassButtonGroupItem>
          <GlassButtonGroupItem onPress={() => {}}>Report</GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem accessibilityLabel="More" onPress={() => {}}>
            {(color, size) => <More color={color} size={size} />}
          </GlassButtonGroupItem>
        </GlassButtonGroup>

        {/* Some actions together and some apart: the outer group only spaces them. */}
        <GlassButtonGroup accessibilityLabel="Message" material="clear">
          <GlassButtonGroup material="clear">
            <GlassButtonGroupItem reveal="Back" onPress={() => {}}>
              {(color, size) => <Back color={color} size={size} />}
            </GlassButtonGroupItem>
          </GlassButtonGroup>
          <GlassButtonGroup material="clear">
            <GlassButtonGroupItem onPress={() => setCount((n) => Math.max(0, n - 1))}>Less</GlassButtonGroupItem>
            <GlassButtonGroupText>{count}</GlassButtonGroupText>
            <GlassButtonGroupItem onPress={() => setCount((n) => n + 1)}>More</GlassButtonGroupItem>
          </GlassButtonGroup>
        </GlassButtonGroup>

        <View style={styles.row}>
          <GlassButtonGroup orientation="vertical" size="sm" color="#2563EB" accessibilityLabel="Text">
            <GlassButtonGroupItem onPress={() => {}}>Copy</GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem onPress={() => {}}>Paste</GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem disabled onPress={() => {}}>
              Delete
            </GlassButtonGroupItem>
          </GlassButtonGroup>
          <GlassButtonGroup size="lg" disabled accessibilityLabel="Unavailable">
            <GlassButtonGroupItem>Undo</GlassButtonGroupItem>
            <GlassButtonGroupItem>Redo</GlassButtonGroupItem>
          </GlassButtonGroup>
        </View>
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 32, padding: 20 },
  section: { gap: 16, alignItems: 'flex-start' },
  title: { fontSize: 13, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  cardWrap: { alignSelf: 'stretch', marginTop: 8 },
  card: { borderRadius: 20, padding: 20, gap: 4 },
  badge: { position: 'absolute', top: -8, right: -8 },
});
