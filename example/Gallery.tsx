// The gallery: every piece of the kit, over a picture that shows the glass at work.
import { useState } from 'react';
import { ScrollView, StatusBar, StyleSheet, View } from 'react-native';

import { GlassStage } from '../src/backdrop';
import { GlassTabs } from '../src/glass-tabs';
import { GlassRoot } from '../src/portal';
import Basics from './demos/Basics';
import Buttons from './demos/Buttons';
import Controls from './demos/Controls';
import Fields from './demos/Fields';
import Page from './demos/Page';
import Popups from './demos/Popups';
import Surfaces from './demos/Surfaces';

const PAGES = ['Basics', 'Buttons', 'Popups', 'Fields', 'Controls', 'Surfaces', 'Page'] as const;
type Name = (typeof PAGES)[number];

/** Soft pools of colour and a few hard edges: something for glass to bend. */
function Wallpaper({ dark }: { dark: boolean }) {
  const pool = (color: string, x: string, y: string, size: number) => (
    <View key={color} style={{ position: 'absolute', left: x as `${number}%`, top: y as `${number}%`, width: 2, height: 2, borderRadius: 1, backgroundColor: color, boxShadow: `0 0 ${size}px ${size * 0.55}px ${color}` }} />
  );
  const tone = dark ? 0.34 : 0.3;
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? '#0b0b0f' : '#f5f6f8', overflow: 'hidden' }]}>
      {pool(`rgba(37, 99, 235, ${tone})`, '12%', '14%', 190)}
      {pool(`rgba(236, 72, 153, ${tone * 0.8})`, '88%', '34%', 170)}
      {pool(`rgba(20, 184, 166, ${tone * 0.8})`, '22%', '62%', 190)}
      {pool(`rgba(249, 115, 22, ${tone * 0.8})`, '84%', '86%', 180)}
      {Array.from({ length: 18 }, (_, i) => (
        <View key={i} style={{ position: 'absolute', left: 0, right: 0, top: 60 + i * 56, height: StyleSheet.hairlineWidth * 2, backgroundColor: dark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(0, 0, 0, 0.08)' }} />
      ))}
    </View>
  );
}

export default function Gallery({ topInset = 48, page: first = 'Basics' }: { topInset?: number; page?: string }) {
  const [dark, setDark] = useState(false);
  const [page, setPage] = useState<Name>(PAGES.find((name) => name.toLowerCase() === first.toLowerCase()) ?? 'Basics');
  return (
    <GlassRoot dark={dark} surface={dark ? '#0b0b0f' : '#f5f6f8'}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <GlassStage style={styles.fill} behind={<Wallpaper dark={dark} />}>
        <ScrollView style={styles.fill} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: topInset + 64, paddingBottom: 120 }}>
          {page === 'Basics' ? <Basics /> : null}
          {page === 'Buttons' ? <Buttons /> : null}
          {page === 'Popups' ? <Popups /> : null}
          {page === 'Fields' ? <Fields /> : null}
          {page === 'Controls' ? <Controls /> : null}
          {page === 'Surfaces' ? <Surfaces /> : null}
          {page === 'Page' ? <Page onTurn={() => setDark((on) => !on)} /> : null}
        </ScrollView>
        <View style={[styles.bar, { top: topInset }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
            <GlassTabs options={PAGES.map((name) => ({ value: name, label: name }))} value={page} onValueChange={(next) => setPage(next as Name)} />
          </ScrollView>
        </View>
      </GlassStage>
    </GlassRoot>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { position: 'absolute', left: 0, right: 0 },
  tabs: { paddingHorizontal: 20 },
});
