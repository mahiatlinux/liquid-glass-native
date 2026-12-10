// The gallery's page for what opens and arrives: Accordion, Toast and Date reel.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useGlassTheme } from '../../src/backdrop';
import {
  GlassAccordion,
  GlassAccordionClose,
  GlassAccordionContent,
  GlassAccordionItem,
  GlassAccordionList,
  GlassAccordionNext,
  GlassAccordionPrevious,
  GlassAccordionTrigger,
} from '../../src/glass-accordion';
import { GlassButton } from '../../src/glass-button';
import { createDateReelController, GlassDateReel } from '../../src/glass-date-reel';
import { createToaster, GlassToast, GlassToastAction, GlassToastDescription, GlassToaster, GlassToastTitle, toast } from '../../src/glass-toast';

function Section({ title, children }: { title: string; children: ReactNode }) {
  const { dark } = useGlassTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.title, { color: dark ? '#a3a3a3' : '#525252' }]}>{title}</Text>
      {children}
    </View>
  );
}

// ── Accordion ──

const DAYS = [
  { value: 'push', title: 'Push', text: 'Bench press, overhead press and dips, then lateral raises to finish.' },
  { value: 'pull', title: 'Pull', text: 'Pull-ups, barbell rows and face pulls, then curls to finish.' },
  { value: 'legs', title: 'Legs', text: 'Squats, Romanian deadlifts and lunges, then calf raises to finish.' },
  { value: 'rest', title: 'Rest', text: 'A walk, some stretching and an early night.' },
];
const QUESTIONS = [
  { value: 'rest', question: 'How long should I rest?', answer: 'Two to three minutes between heavy sets, and about a minute between light ones.' },
  { value: 'deload', question: 'What is a deload?', answer: 'An easier week with less weight or fewer sets, so that the body catches up with the work.' },
  { value: 'form', question: 'When do I add weight?', answer: 'Once every set reaches the top of its range with good form.' },
];

// ── Toast ──

const NEWS = [
  { title: 'Recording saved', description: 'Interview, 52 minutes', action: 'Undo' },
  { title: 'Exercise removed', description: 'Bench press is no longer in Push', action: 'Undo' },
  { title: 'Split duplicated', description: 'Upper and lower, copy', action: 'Open' },
  { title: 'Rest day added', description: 'Sunday is free again', action: 'View' },
];
type Sender = { initials: string; color: string };
const MESSAGES = [
  { title: 'Hollis Grant', description: 'Same time at the gym tomorrow?', data: { initials: 'HG', color: '#2563eb' } },
  { title: 'Inès Moreau', description: 'New deadlift record this morning.', data: { initials: 'IM', color: '#db2777' } },
  { title: 'Tomás Rey', description: 'Can you send me your leg day?', data: { initials: 'TR', color: '#059669' } },
];

/** An upload that takes two seconds, and fails every second time. */
let uploads = 0;
const upload = () => new Promise<void>((resolve, reject) => setTimeout(() => (++uploads % 2 ? resolve() : reject(new Error('Network error'))), 2000));
function send() {
  toast.promise(upload, {
    loading: 'Uploading photos…',
    success: { title: 'Photos uploaded', description: '12 photos added to Progress' },
    error: { title: 'Upload failed', description: 'Check your connection and try again.', action: { label: 'Retry', onAction: send } },
  });
}

// The first two rows show on the shared `toast`, at the top; the messages have a queue and a place
// of their own, and are drawn by the demo.
function Toasts() {
  const { dark } = useGlassTheme();
  const [messages] = useState(() => createToaster({ duration: 8000 }));
  const [note, setNote] = useState('');
  const count = useRef(0);
  // The toasts leave with the page.
  useEffect(
    () => () => {
      toast.dismiss();
      messages.dismiss();
    },
    [messages],
  );
  const notify = () => {
    const news = NEWS[count.current++ % NEWS.length];
    toast(news.title, { description: news.description, action: { label: news.action, onAction: () => setNote(`${news.action}: ${news.title}`) } });
  };
  const receive = () => {
    const message = MESSAGES[count.current++ % MESSAGES.length];
    messages({ ...message, action: { label: 'Reply', onAction: () => setNote(`Replying to ${message.title}`) } });
  };
  return (
    <Section title="Toast">
      <View style={styles.row}>
        <GlassButton onPress={notify}>Notify</GlassButton>
        <GlassButton onPress={() => void toast('Set deleted', { action: { label: 'Undo', onAction: () => setNote('Set restored') } })}>Short, with undo</GlassButton>
      </View>
      <View style={styles.row}>
        <GlassButton size="sm" onPress={() => void toast.success('Changes saved')}>
          Success
        </GlassButton>
        <GlassButton size="sm" onPress={() => void toast.info('A new version is ready', { description: 'Restart the app to use it.' })}>
          Info
        </GlassButton>
        <GlassButton size="sm" onPress={() => void toast.warning('Storage is almost full')}>
          Warning
        </GlassButton>
        <GlassButton size="sm" onPress={() => void toast.error('Changes not saved', { description: 'You are offline. Reconnect, then try again.' })}>
          Error
        </GlassButton>
        <GlassButton size="sm" onPress={send}>
          Promise
        </GlassButton>
      </View>
      <GlassButton onPress={receive}>New message</GlassButton>
      <Text style={[styles.note, { color: dark ? '#a3a3a3' : '#737373' }]}>{note}</Text>
      <GlassToaster title="Notifications" />
      <GlassToaster toaster={messages} side="bottom" align="center">
        {(item) => {
          const sender = item.data as Sender;
          return (
            <GlassToast
              icon={
                <View style={[styles.face, { backgroundColor: sender.color }]}>
                  <Text style={styles.initials}>{sender.initials}</Text>
                </View>
              }>
              <View style={styles.text}>
                <GlassToastTitle />
                <GlassToastDescription />
              </View>
              <GlassToastAction />
            </GlassToast>
          );
        }}
      </GlassToaster>
    </Section>
  );
}

// ── Date reel ──

const pad = (n: number) => String(n).padStart(2, '0');
/** Nine in the morning, so many days from now. */
const nine = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`;
};
const nextMonday = () => (8 - new Date().getDay()) % 7 || 7;

function Reels() {
  const { dark } = useGlassTheme();
  const [when] = useState(createDateReelController);
  const [start] = useState(() => nine(1));
  const [value, setValue] = useState<string | null>(start);
  return (
    <Section title="Date reel">
      <View style={styles.middle}>
        <GlassDateReel accessibilityLabel="Remind me at" controller={when} defaultValue={start} minuteStep={5} onValueChange={setValue} />
      </View>
      <View style={styles.row}>
        <GlassButton size="sm" material="tinted" color="#2563EB" onPress={() => void when.setValue(nine(1))}>
          Tomorrow, 9:00
        </GlassButton>
        <GlassButton size="sm" onPress={() => void when.setValue(nine(nextMonday()))}>
          Monday, 9:00
        </GlassButton>
      </View>
      <Text style={[styles.note, { color: dark ? '#a3a3a3' : '#737373' }]}>{value?.replace('T', ' ') ?? ''}</Text>
      <View style={styles.middle}>
        <GlassDateReel accessibilityLabel="Rest until" mode="time" hourCycle={24} minuteStep={15} defaultValue="07:30" />
      </View>
    </Section>
  );
}

export default function Surfaces() {
  return (
    <View style={styles.page}>
      <Toasts />
      <Reels />
      <Section title="Accordion, pills">
        <GlassAccordion style={styles.pills}>
          <View style={styles.steps}>
            <GlassAccordionPrevious accessibilityLabel="Previous day" />
            <GlassAccordionNext accessibilityLabel="Next day" />
          </View>
          <GlassAccordionList>
            {DAYS.map((day) => (
              <GlassAccordionItem key={day.value} value={day.value}>
                <GlassAccordionTrigger>{day.title}</GlassAccordionTrigger>
                <GlassAccordionContent>{day.text}</GlassAccordionContent>
              </GlassAccordionItem>
            ))}
          </GlassAccordionList>
          <GlassAccordionClose style={styles.close} />
        </GlassAccordion>
      </Section>
      <Section title="Accordion, tiles">
        <GlassAccordion variant="tiles" defaultValue={['rest']} style={styles.tiles}>
          {QUESTIONS.map((item) => (
            <GlassAccordionItem key={item.value} value={item.value}>
              <GlassAccordionTrigger>{item.question}</GlassAccordionTrigger>
              <GlassAccordionContent>{item.answer}</GlassAccordionContent>
            </GlassAccordionItem>
          ))}
        </GlassAccordion>
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 32, padding: 20 },
  section: { gap: 16, alignItems: 'flex-start' },
  title: { fontSize: 13, fontWeight: '600' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  middle: { alignSelf: 'stretch', alignItems: 'center' },
  note: { fontSize: 13, minHeight: 18 },
  text: { flex: 1, minWidth: 0, gap: 2 },
  face: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  initials: { color: '#ffffff', fontSize: 12, fontWeight: '600' },
  pills: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 420 },
  steps: { gap: 20 },
  close: { position: 'absolute', right: 0, top: 0 },
  tiles: { alignSelf: 'stretch' },
});
