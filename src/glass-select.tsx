// GlassSelect — a select whose list is one body of liquid glass with its trigger: it swells out
// of the whole button, holds on by a neck that thins and snaps, and closes by the same motion
// played backwards (GlassPopup, `glass-popup.tsx`).
//
//   <GlassSelect label="Role" placeholder="Pick a role" options={[{ value: 'admin', label: 'Admin' }]} />
//
// The list opens in the layer over the app: put a GlassRoot around the app. It is as wide as its
// button, shows the chosen option as it opens, and scrolls past seven of them.
// (The web kit's `name`, the field it fills in a form, has no meaning here: read `onValueChange`.)
//
// Ported from Liquid Glass UI by Bilal Abdullah Gürşen (MIT, https://github.com/bilalgursen/liquid-glass).
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import type { GlassBackdropHandle } from './backdrop';
import type { GlassTempo } from './engine';
import type { GlassOptics } from './glass-layer';
import {
  GlassChevron,
  GlassPopupAnchor,
  GlassPopupItem,
  GlassPopupSurface,
  useControlInk,
  useGlassPopup,
  useGlassPopupInk,
  useGlassPopupPick,
  usePopupOpen,
  wordsOf,
  type GlassPopupReason,
} from './glass-popup';

export type GlassSelectOption = { value: string; label: ReactNode; disabled?: boolean };

export type GlassSelectProps = {
  /** Names the select, above its button. */
  label?: ReactNode;
  options: readonly GlassSelectOption[];
  /** The chosen value, when you hold it yourself (with `onValueChange`). */
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string | null) => void;
  placeholder?: string;
  disabled?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: { reason: GlassPopupReason }) => void;
  /** `quick`: it opens in 250 ms and shuts in 200 (Emil Kowalski's timings for a list that opens), the same motion played faster. Default: the page's tempo (`setGlassTempo`), else `default`, the time it was made with. */
  tempo?: GlassTempo;
  /** Paints the button, and the list with it, in a colour of your own. Left out, both are clear glass. */
  color?: string;
  /** The button's words. Default: what reads on its glass (dark on light glass, white on dark). */
  textColor?: string;
  /** Clear glass: how much tint covers what is behind the button (0–1). */
  tint?: number;
  /** Fine-tuning of the button's glass, and of the list's. */
  optics?: GlassOptics;
  surfaceOptics?: GlassOptics;
  backdrop?: GlassBackdropHandle | null;
  accessibilityLabel?: string;
  /** The whole select: its label and its button (256 wide unless you say otherwise). */
  style?: StyleProp<ViewStyle>;
  labelStyle?: StyleProp<TextStyle>;
  textStyle?: StyleProp<TextStyle>;
};

/** An option's height, and the tallest the list gets before it scrolls (with the room around it). */
const ROW = 40;
const TALLEST = 288;
const PAD = 6;

const plain = (label: ReactNode) => (typeof label === 'string' || typeof label === 'number' ? String(label) : undefined);

export function GlassSelect({
  label,
  options,
  value,
  defaultValue = null,
  onValueChange,
  placeholder,
  disabled = false,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  tempo,
  color,
  textColor,
  tint,
  optics,
  surfaceOptics,
  backdrop,
  accessibilityLabel,
  style,
  labelStyle,
  textStyle,
}: GlassSelectProps) {
  const popup = useGlassPopup({ matchWidth: true, tempo });
  const [open, change] = usePopupOpen(openProp, defaultOpen, onOpenChange);
  const [own, setOwn] = useState<string | null>(defaultValue);
  const chosen = value !== undefined ? value : own;
  const at = options.findIndex((o) => o.value === chosen);
  const shown = at < 0 ? placeholder : options[at].label;
  const page = useGlassPopupInk();
  const read = useControlInk(color, tint, optics);
  const ink = textColor ?? read.ink;
  const name = accessibilityLabel ?? plain(label);
  // (The queue begins at the first option that shows: a list that opens further down does not keep it waiting.)
  const first = at < 0 ? 0 : Math.max(0, Math.min(at - 3, options.length - Math.ceil(TALLEST / ROW)));
  const pick = (next: string) => {
    if (next !== chosen) {
      if (value === undefined) setOwn(next);
      onValueChange?.(next);
    }
    change(false, 'item-press');
  };
  return (
    <View style={[styles.field, style]}>
      {label !== undefined && label !== null ? <View>{wordsOf(label, page.ink, 16, [styles.label, { color: page.ink }, labelStyle])}</View> : null}
      <Pressable
        accessibilityRole="combobox"
        accessibilityLabel={name}
        accessibilityValue={{ text: at < 0 ? placeholder : plain(shown) }}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => change(!open, 'trigger-press')}
        style={disabled ? styles.off : null}>
        <GlassPopupAnchor popup={popup} color={color} tint={tint} optics={optics} backdrop={backdrop} disabled={disabled} style={styles.trigger}>
          <View style={styles.value}>{wordsOf(shown, ink, 16, [styles.text, { color: ink }, textStyle])}</View>
          <GlassChevron to="down" color={ink} size={16} opacity={0.6} />
        </GlassPopupAnchor>
      </Pressable>
      <GlassPopupSurface
        popup={popup}
        open={open}
        onClose={(reason) => change(false, reason)}
        count={options.length - first}
        sideOffset={12}
        pad={PAD}
        maxHeight={TALLEST + 2 * PAD}
        scrollTo={at < 0 ? undefined : (at + 0.5) * ROW}
        optics={surfaceOptics}
        backdrop={backdrop}
        role="list"
        accessibilityLabel={name}>
        {options.map((option, i) => (
          <GlassPopupItem key={option.value} index={i - first}>
            <Option option={option} selected={i === at} onPick={pick} textStyle={textStyle} />
          </GlassPopupItem>
        ))}
      </GlassPopupSurface>
    </View>
  );
}

function Option({ option, selected, onPick, textStyle }: { option: GlassSelectOption; selected: boolean; onPick: (value: string) => void; textStyle?: StyleProp<TextStyle> }) {
  const { ink, onDark } = useGlassPopupInk();
  const light = useGlassPopupPick();
  return (
    <Pressable
      role="option"
      accessibilityLabel={plain(option.label)}
      accessibilityState={{ selected, disabled: !!option.disabled }}
      disabled={option.disabled}
      onPressIn={(event) => light(event, ROW)}
      onPress={() => onPick(option.value)}
      style={({ pressed }) => [styles.option, pressed ? { backgroundColor: onDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)' } : null, option.disabled ? styles.off : null]}>
      {wordsOf(option.label, ink, 16, [styles.text, { color: ink }, textStyle, selected ? styles.selected : null])}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { width: 256, maxWidth: '100%', gap: 8 },
  label: { fontSize: 14, fontWeight: '500' },
  off: { opacity: 0.4 },
  trigger: { height: 48, paddingLeft: 20, paddingRight: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  value: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  text: { fontSize: 15, fontWeight: '500' },
  selected: { fontWeight: '600' },
  option: { height: ROW, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16, paddingHorizontal: 14 },
});

export default GlassSelect;
