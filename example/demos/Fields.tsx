// The gallery's page for the fields: Input, Search and Dialog.
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useGlassTheme } from '../../src/backdrop';
import { GlassButton } from '../../src/glass-button';
import {
  createConfirm,
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogFooter,
  GlassDialogIcon,
  GlassDialogTitle,
  GlassDialogTrigger,
} from '../../src/glass-dialog';
import { GlassInput, GlassInputError, GlassInputField, type GlassInputRef } from '../../src/glass-input';
import { GlassSearch, type GlassSearchItem, type GlassSearchLayer } from '../../src/glass-search';

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Four squares, a page, a head and shoulders: the icons of the layers below. */
function Grid({ color, size }: { color: string; size: number }) {
  const cell = size * 0.36;
  return (
    <View style={{ width: size, height: size, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignContent: 'space-between', padding: size * 0.08 }}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ width: cell, height: cell, borderRadius: cell * 0.3, borderWidth: 1.5, borderColor: color }} />
      ))}
    </View>
  );
}
function Page({ color, size }: { color: string; size: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size * 0.66, height: size * 0.84, borderRadius: 3, borderWidth: 1.5, borderColor: color, justifyContent: 'center', gap: size * 0.1, paddingHorizontal: size * 0.1 }}>
        <View style={{ height: 1.5, backgroundColor: color }} />
        <View style={{ height: 1.5, width: '60%', backgroundColor: color }} />
      </View>
    </View>
  );
}
function Person({ color, size }: { color: string; size: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', gap: size * 0.08 }}>
      <View style={{ width: size * 0.38, height: size * 0.38, borderRadius: size, borderWidth: 1.5, borderColor: color }} />
      <View style={{ width: size * 0.74, height: size * 0.34, borderTopLeftRadius: size, borderTopRightRadius: size, borderWidth: 1.5, borderColor: color }} />
    </View>
  );
}

const FILES: GlassSearchItem[] = [
  { value: 'notes', label: 'Notes from Monday', description: 'Edited yesterday' },
  { value: 'plan', label: 'Plan for spring', description: 'Edited last week' },
  { value: 'photos', label: 'Photos, March', description: '48 pictures' },
];

const LAYERS: GlassSearchLayer[] = [
  {
    value: 'apps',
    label: 'Apps',
    icon: (color, size) => <Grid color={color} size={size} />,
    items: [
      { value: 'notes', label: 'Notes' },
      { value: 'photos', label: 'Photos', keywords: ['camera', 'pictures'] },
      { value: 'music', label: 'Music' },
      { value: 'maps', label: 'Maps', disabled: true },
    ],
  },
  {
    value: 'files',
    label: 'Files',
    icon: (color, size) => <Page color={color} size={size} />,
    // Answers a moment later than the others.
    search: async (query, signal) => {
      await wait(500);
      return signal.aborted ? [] : FILES.filter((file) => file.label.toLowerCase().includes(query.trim().toLowerCase()));
    },
  },
  {
    value: 'people',
    label: 'People',
    icon: (color, size) => <Person color={color} size={size} />,
    items: [
      { value: 'nora', label: 'Nora Lind', description: 'Design' },
      { value: 'paul', label: 'Paul Ochs', description: 'Finance' },
      { value: 'mina', label: 'Mina Sato', description: 'Research' },
    ],
  },
];

const ask = createConfirm();

function Section({ title, above = false, children }: { title: string; above?: boolean; children: ReactNode }) {
  const { dark } = useGlassTheme();
  return (
    <View style={[styles.section, above ? styles.above : null]}>
      <Text style={[styles.title, { color: dark ? '#a3a3a3' : '#525252' }]}>{title}</Text>
      {children}
    </View>
  );
}

export default function Fields() {
  const { dark } = useGlassTheme();
  const ink = dark ? '#fafafa' : '#171717';
  const quiet = dark ? '#a3a3a3' : '#737373';

  const field = useRef<GlassInputRef>(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<'missing' | 'format' | null>(null);
  const [opened, setOpened] = useState('');

  const [name, setName] = useState('Spring board');
  const [draft, setDraft] = useState(name);
  const [answer, setAnswer] = useState('');

  const send = () => {
    const wrong = !email ? 'missing' : !/^\S+@\S+\.\S+$/.test(email) ? 'format' : null;
    setError(wrong);
    if (wrong) field.current?.fail();
  };

  return (
    <View style={styles.page}>
      {/* (It opens over what comes after it: its section lies above the others.) */}
      <Section title="Search" above>
        <GlassSearch label="Search" placeholder="Search apps, files and people" layers={LAYERS} layersAfter={1200} onAction={(item, layer) => setOpened(`${layer.label}: ${item.label}`)} style={styles.wide} />
        <Text style={{ color: quiet, fontSize: 13 }}>{opened || 'Wait in the empty field, or type "no"'}</Text>
      </Section>

      <Section title="Input">
        <GlassInput placeholder="Name" clearLabel="Clear name" />
        <GlassInput start="https://" defaultValue="example.com" accessibilityLabel="Website" autoCapitalize="none" keyboardType="url" />
        <GlassInput size="sm" placeholder="Weight" end="kg" keyboardType="decimal-pad" clearable={false} style={{ width: 120 }} />
        <GlassInput size="lg" material="tinted" color="#2563EB" placeholder="Tinted" style={styles.wide} />
        <GlassInput defaultValue="Not yours to change" disabled />
      </Section>

      <Section title="A value that fails its check">
        <GlassInputField invalid={error !== null} style={styles.field}>
          <Text style={{ color: ink, fontSize: 14, fontWeight: '600' }}>Email</Text>
          <GlassInput
            ref={field}
            accessibilityLabel="Email"
            placeholder="you@example.com"
            keyboardType="email-address"
            autoCapitalize="none"
            value={email}
            onChangeText={(next) => {
              setEmail(next);
              setError(null);
            }}
            onSubmitEditing={send}
            style={styles.wide}
          />
          <GlassInputError match={error === 'missing'}>Enter your email</GlassInputError>
          <GlassInputError match={error === 'format'}>That is not an email address</GlassInputError>
        </GlassInputField>
        <GlassButton onPress={send} style={styles.send}>
          Send
        </GlassButton>
      </Section>

      <Section title="Dialog">
        <Text style={{ color: ink, fontSize: 15 }}>{name}</Text>
        <View style={styles.row}>
          {/* With a field inside: the pane stays above the keyboard. */}
          <GlassDialog onOpenChange={(open) => open && setDraft(name)}>
            <GlassDialogTrigger>Rename</GlassDialogTrigger>
            <GlassDialogContent>
              <GlassDialogTitle>Rename board</GlassDialogTitle>
              <GlassDialogDescription>Everyone on the team will see the new name.</GlassDialogDescription>
              <GlassInput autoFocus accessibilityLabel="Name" clearLabel="Clear name" value={draft} onChangeText={setDraft} style={styles.wide} />
              <GlassDialogFooter>
                <GlassDialogClose>Cancel</GlassDialogClose>
                <GlassDialogClose variant="solid" disabled={!draft.trim()} onPress={() => setName(draft.trim())}>
                  Save
                </GlassDialogClose>
              </GlassDialogFooter>
            </GlassDialogContent>
          </GlassDialog>

          {/* A question asked from code. */}
          <GlassButton onPress={() => void ask().then((yes) => setAnswer(yes ? 'Emptied' : 'Kept'))}>Empty trash</GlassButton>
          <GlassDialog alert controller={ask.controller}>
            <GlassDialogContent>
              <GlassDialogTitle>Empty the trash?</GlassDialogTitle>
              <GlassDialogDescription>You cannot undo this.</GlassDialogDescription>
              <GlassDialogFooter>
                <GlassDialogClose>Cancel</GlassDialogClose>
                <GlassDialogClose variant="solid" value="confirm" action={() => wait(800)}>
                  Empty
                </GlassDialogClose>
              </GlassDialogFooter>
            </GlassDialogContent>
          </GlassDialog>

          {/* Three answers stack. */}
          <GlassDialog alert onOpenChange={(open, { returnValue }) => !open && setAnswer(returnValue ?? 'Cancelled')}>
            <GlassDialogTrigger>Close file</GlassDialogTrigger>
            <GlassDialogContent>
              <GlassDialogIcon>{(color, size) => <Page color={color} size={size} />}</GlassDialogIcon>
              <GlassDialogTitle>Save the changes?</GlassDialogTitle>
              <GlassDialogFooter>
                <GlassDialogClose>Cancel</GlassDialogClose>
                <GlassDialogClose variant="destructive" value="Not saved">
                  {"Don't save"}
                </GlassDialogClose>
                <GlassDialogClose variant="solid" value="Saved">
                  Save
                </GlassDialogClose>
              </GlassDialogFooter>
            </GlassDialogContent>
          </GlassDialog>
        </View>
        {answer ? <Text style={{ color: quiet, fontSize: 13 }}>{answer}</Text> : null}
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 32, padding: 20 },
  section: { gap: 16, alignItems: 'flex-start' },
  above: { zIndex: 1 },
  title: { fontSize: 13, fontWeight: '600' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  wide: { width: '100%' },
  field: { alignSelf: 'stretch', gap: 8 },
  send: { marginTop: 24 },
});
