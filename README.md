# liquid-glass-native

Liquid glass components for React Native on Android. The glass is a real lens: a native AGSL shader
bends, frosts and lights whatever is live behind it, so a list keeps scrolling and a video keeps
playing under a button that refracts them.

This is an unofficial port of [Liquid Glass UI](https://liquidglass.onemorethink.dev/) by Bilal
Abdullah Gürşen ([source](https://github.com/bilalgursen/liquid-glass), MIT), which does this for the
web with WebGL2. The look, the numbers and the motion are that kit's. The drawing is new: there is no
picture of the page here, the lens reads the live views themselves.

## What's in it

- **Controls:** Button, Action button, Button group, Tabs, Switch, Checkbox, Range slider, Slide to confirm
- **Fields:** Input, Search, Date reel
- **What opens:** Select, Dropdown menu, Menu (with submenus), Popover, Dialog, Toast, Accordion
- **Surfaces:** Card, Badge, Layer, Lens, Edge
- **The page itself:** Gather (the page leans in towards a point) and Sweep (a page turns behind a wave of light)

## Requirements

- Android only. There is no iOS version yet; components fall back to flat shapes there.
- The lens needs Android 13 (API 33) or newer. Older versions get the same layout with flat, tinted shapes.
- Expo SDK 57 and React Native 0.86, the versions it is built and tested with.
- A development or release build. It has native code, so it does not run in Expo Go.

## Install

It is not on npm. Add it from git (or copy the folder into your app's `modules/`), then rebuild:

```sh
npm install github:mahiatlinux/liquid-glass-native
npx expo install react-native-safe-area-context
npx expo run:android
```

## Use

Put `GlassRoot` around the app, and the page that glass should bend inside a `GlassStage`:

```tsx
import { GlassButton, GlassRoot, GlassStage, GlassTabs } from 'liquid-glass-native';

export default function App() {
  return (
    <GlassRoot dark>
      <GlassStage style={{ flex: 1 }} behind={<Photo />}>
        <GlassButton onPress={save}>Save</GlassButton>
        <GlassTabs options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]} value={tab} onValueChange={setTab} />
      </GlassStage>
    </GlassRoot>
  );
}
```

Three rules save a lot of trouble:

1. **Glass never sits inside the backdrop it reads.** `behind` is the backdrop; the children float over it.
2. **What opens over the page goes through `GlassPortal`**, never React Native's `Modal`, which is a window of its own with nothing behind it to bend. The kit's dialogs, menus and toasts do this already.
3. **Give glass something to bend, or no backdrop.** On a plain page use `<GlassScope backdrop={null}>`: the glass is then drawn once and costs nothing while the page scrolls.

The components are written up as they are in the original's docs, and each file starts with how to use it.

## Example

```sh
cd example
npm install
npx expo run:android
```

## How it works

`GlassBackdropView` records its children into a `RenderNode`. A `GlassView` elsewhere in the tree
draws that node again through a `RuntimeShader`: the same signed distance field, bevel, refraction and
rim light as the web kit's fragment shader, ported to AGSL. Springs for presses, pulls and the tab
lens run natively; shapes that a component animates (popups, the accordion, a slide) are sent as
frames from JS.

## Differences from the web kit

Every component is ported, with these changes:

- Hover, arrow-key navigation, typeahead and form `name`s are gone. Roles, labels and states go to TalkBack instead.
- Submenus open on a press. The date reel moves one wheel at a time.
- Text can't be blurred by itself, so some letters and placeholders fade where the web blurs them in.
- The toast list's header is a soft patch instead of a masked blur, and an input's error pill does not frost the page.
- The slide's track swells approximately, and its shimmer moves in steps.
- A popup and its control are one lens, without the mirror of their surroundings on the rim.

## Buttons that stand close

Buttons near each other melt together. They also swell under a press, by up to 6 px a side, so a tight row can
end up touching. `<GlassRoot melt={false} swell={0.5}>` keeps them apart across the app and halves the swell.
`GlassProvider` takes the same props for one part of it.

## Performance

On a Galaxy S24 FE (120 Hz) a select opens at 120 fps over a frosted sheet. What costs time is large glass over
something that moves all the time. If you need more room: a smaller `blur`, `optics={{ mirror: 0 }}`, and
no CSS-style inset shadows under moving glass (use `GlassEdge` for a line of light on a still pane).

## Credits

- [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) by Bilal Abdullah Gürşen: the design, the shader and every component this is ported from
- [Distortion Waves](https://libraries.dev/waves) by Jakub Antalik: the wave of Sweep
- [glimm](https://glimm.dev) by Noman Ijaz: the lean, the ripple and the band
- [Glisse](https://github.com/0kzh/glisse) by Kelvin Zhang: the bezel optics and the dark card's values

All four are MIT licensed. So is this port, see [LICENSE](LICENSE).
