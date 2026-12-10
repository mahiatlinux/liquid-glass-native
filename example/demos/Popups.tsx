// The gallery's page for what opens out of a control: Select, Dropdown Menu, Popover and Menu.
import { useState, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useGlassTheme } from '../../src/backdrop';
import { GlassButtonGroup, GlassButtonGroupItem } from '../../src/glass-button-group';
import { GlassDropdownMenu, GlassDropdownMenuContent, GlassDropdownMenuItem, GlassDropdownMenuSeparator, GlassDropdownMenuTrigger } from '../../src/glass-dropdown-menu';
import {
  GlassMenu,
  GlassMenuCheckboxItem,
  GlassMenuContent,
  GlassMenuGroup,
  GlassMenuItem,
  GlassMenuLabel,
  GlassMenuRadioGroup,
  GlassMenuRadioItem,
  GlassMenuSeparator,
  GlassMenuShortcut,
  GlassMenuSub,
  GlassMenuSubContent,
  GlassMenuSubTrigger,
  GlassMenuTrigger,
} from '../../src/glass-menu';
import { GlassPopover, GlassPopoverClose, GlassPopoverContent, GlassPopoverDescription, GlassPopoverTitle, GlassPopoverTrigger } from '../../src/glass-popover';
import { GlassSelect } from '../../src/glass-select';

/** Three dots, and an arrow that points at a side: the icons of the buttons below. */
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
const TURN = { top: '0deg', right: '90deg', bottom: '180deg', left: '270deg' } as const;
function Arrow({ color, size, to }: { color: string; size: number; to: keyof typeof TURN }) {
  const arm = size * 0.45;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: TURN[to] }] }}>
      <View style={{ position: 'absolute', width: 2, height: size * 0.8, borderRadius: 1, backgroundColor: color }} />
      <View style={{ position: 'absolute', top: size * 0.16, width: arm, height: arm, borderLeftWidth: 2, borderTopWidth: 2, borderColor: color, borderRadius: 1, transform: [{ rotate: '45deg' }] }} />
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

const roles = [
  { value: 'viewer', label: 'Viewer' },
  { value: 'editor', label: 'Editor' },
  { value: 'admin', label: 'Admin' },
  { value: 'owner', label: 'Owner', disabled: true },
];
const minutes = Array.from({ length: 30 }, (_, i) => ({ value: String(i + 1), label: i ? `${i + 1} minutes` : '1 minute' }));

/** The rows of a message's menu, shared by the three ways it opens. */
const actions = [
  <GlassDropdownMenuItem key="read">Mark as read</GlassDropdownMenuItem>,
  <GlassDropdownMenuItem key="label">Add label</GlassDropdownMenuItem>,
  <GlassDropdownMenuItem key="mute">Mute thread</GlassDropdownMenuItem>,
  <GlassDropdownMenuSeparator key="rule" />,
  <GlassDropdownMenuItem key="delete" destructive>
    Delete
  </GlassDropdownMenuItem>,
];

function ViewMenu() {
  const [sidebar, setSidebar] = useState(true);
  const [preview, setPreview] = useState(false);
  const [sort, setSort] = useState('name');
  return (
    <GlassMenu>
      <GlassMenuTrigger>View</GlassMenuTrigger>
      <GlassMenuContent minWidth={224}>
        <GlassMenuGroup>
          <GlassMenuLabel>Show</GlassMenuLabel>
          <GlassMenuCheckboxItem checked={sidebar} onCheckedChange={setSidebar}>
            Sidebar
          </GlassMenuCheckboxItem>
          <GlassMenuCheckboxItem checked={preview} onCheckedChange={setPreview}>
            Preview
          </GlassMenuCheckboxItem>
        </GlassMenuGroup>
        <GlassMenuSeparator />
        <GlassMenuGroup>
          <GlassMenuLabel>Sort by</GlassMenuLabel>
          <GlassMenuRadioGroup value={sort} onValueChange={setSort}>
            <GlassMenuRadioItem value="name">Name</GlassMenuRadioItem>
            <GlassMenuRadioItem value="date">Date modified</GlassMenuRadioItem>
            <GlassMenuRadioItem value="size">Size</GlassMenuRadioItem>
          </GlassMenuRadioGroup>
        </GlassMenuGroup>
        <GlassMenuSeparator />
        <GlassMenuItem>
          Refresh
          <GlassMenuShortcut>Ctrl R</GlassMenuShortcut>
        </GlassMenuItem>
      </GlassMenuContent>
    </GlassMenu>
  );
}

export default function Popups() {
  const { dark } = useGlassTheme();
  const [remind, setRemind] = useState('No reminder');
  return (
    <View style={styles.page}>
      <Section title="Select">
        <GlassSelect label="Role" placeholder="Pick a role" options={roles} />
        <GlassSelect label="Rest, a long list" options={minutes} defaultValue="12" />
        <GlassSelect accessibilityLabel="Role" options={roles} defaultValue="editor" color="#2563EB" tempo="quick" />
      </Section>

      <Section title="Dropdown menu">
        <View style={styles.row}>
          <GlassDropdownMenu>
            <GlassDropdownMenuTrigger>Options</GlassDropdownMenuTrigger>
            <GlassDropdownMenuContent>{actions}</GlassDropdownMenuContent>
          </GlassDropdownMenu>
          <GlassDropdownMenu>
            <GlassDropdownMenuTrigger accessibilityLabel="More" style={styles.round}>
              {(color, size) => <More color={color} size={size} />}
            </GlassDropdownMenuTrigger>
            <GlassDropdownMenuContent side="top">{actions}</GlassDropdownMenuContent>
          </GlassDropdownMenu>
        </View>
        <View style={styles.row}>
          <GlassDropdownMenu over="center">
            <GlassDropdownMenuTrigger>Around it</GlassDropdownMenuTrigger>
            <GlassDropdownMenuContent>{actions}</GlassDropdownMenuContent>
          </GlassDropdownMenu>
          <GlassDropdownMenu over="edge" from="bottom">
            <GlassDropdownMenuTrigger color={dark ? '#fafafa' : '#171717'}>From its edge</GlassDropdownMenuTrigger>
            <GlassDropdownMenuContent>{actions}</GlassDropdownMenuContent>
          </GlassDropdownMenu>
        </View>
      </Section>

      <Section title="Out of a button group">
        <GlassDropdownMenu>
          <GlassButtonGroup accessibilityLabel="Message">
            <GlassButtonGroupItem>Snooze</GlassButtonGroupItem>
            <GlassDropdownMenuTrigger asChild>
              <GlassButtonGroupItem accessibilityLabel="More">{(color, size) => <More color={color} size={size} />}</GlassButtonGroupItem>
            </GlassDropdownMenuTrigger>
          </GlassButtonGroup>
          <GlassDropdownMenuContent>{actions}</GlassDropdownMenuContent>
        </GlassDropdownMenu>
      </Section>

      <Section title="Popover">
        <GlassPopover>
          <GlassPopoverTrigger>Remind me</GlassPopoverTrigger>
          <GlassPopoverContent>
            <GlassPopoverTitle>Remind me</GlassPopoverTitle>
            <GlassPopoverDescription>{remind}. It comes back to the top of the list then.</GlassPopoverDescription>
            <GlassPopoverClose onPress={() => setRemind('In an hour')}>In an hour</GlassPopoverClose>
            <GlassPopoverClose onPress={() => setRemind('Tomorrow morning')}>Tomorrow morning</GlassPopoverClose>
            <GlassPopoverClose variant="solid">Done</GlassPopoverClose>
          </GlassPopoverContent>
        </GlassPopover>
        <GlassPopover from="top">
          <GlassPopoverTrigger color="#16A34A">From its edge</GlassPopoverTrigger>
          <GlassPopoverContent over="edge">
            <GlassPopoverTitle>Saved</GlassPopoverTitle>
            <GlassPopoverDescription>The surface keeps the colour of its button.</GlassPopoverDescription>
          </GlassPopoverContent>
        </GlassPopover>
      </Section>

      <Section title="Menu">
        <View style={styles.row}>
          <ViewMenu />
          <GlassMenu>
            <GlassMenuTrigger accessibilityLabel="More" style={styles.disc}>
              {(color, size) => <More color={color} size={size} />}
            </GlassMenuTrigger>
            <GlassMenuContent align="end">
              <GlassMenuItem>Save to library</GlassMenuItem>
              <GlassMenuItem disabled>Rename</GlassMenuItem>
              <GlassMenuSub>
                <GlassMenuSubTrigger>Move to</GlassMenuSubTrigger>
                <GlassMenuSubContent>
                  <GlassMenuItem>Archive</GlassMenuItem>
                  <GlassMenuItem>Drafts</GlassMenuItem>
                  <GlassMenuSub>
                    <GlassMenuSubTrigger>Folder</GlassMenuSubTrigger>
                    <GlassMenuSubContent>
                      <GlassMenuItem>Work</GlassMenuItem>
                      <GlassMenuItem>Home</GlassMenuItem>
                    </GlassMenuSubContent>
                  </GlassMenuSub>
                </GlassMenuSubContent>
              </GlassMenuSub>
              <GlassMenuSeparator />
              <GlassMenuItem destructive>Delete</GlassMenuItem>
            </GlassMenuContent>
          </GlassMenu>
        </View>
        {/* `side` says where the menu lies, and the glass finds its own way there. */}
        <View style={styles.row}>
          {(['top', 'left', 'right', 'bottom'] as const).map((side) => (
            <GlassMenu key={side}>
              <GlassMenuTrigger accessibilityLabel={`Open to the ${side}`} style={styles.disc}>
                {(color, size) => <Arrow color={color} size={size} to={side} />}
              </GlassMenuTrigger>
              <GlassMenuContent side={side} align="center">
                <GlassMenuItem>Rename</GlassMenuItem>
                <GlassMenuItem>Duplicate</GlassMenuItem>
                <GlassMenuItem>Archive</GlassMenuItem>
              </GlassMenuContent>
            </GlassMenu>
          ))}
        </View>
      </Section>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: 32, padding: 20 },
  section: { gap: 14, alignItems: 'flex-start' },
  title: { fontSize: 13, fontWeight: '600' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  round: { width: 40, paddingHorizontal: 0 },
  disc: { width: 48, paddingHorizontal: 0 },
});
