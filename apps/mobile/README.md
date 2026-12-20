# SplitIT for Android and iPhone

The phone app: the website's Liquid Glass, drawn on the phone's GPU with Skia. The plan and its
phases are in [docs/mobile/ROADMAP.md](../../docs/mobile/ROADMAP.md).

## Install it on your phone

SplitIT installs as an ordinary Android app; it needs no laptop, server or Expo Go once
installed, and what you add is kept on the phone.

1. **Get the APK** from the newest [release](https://github.com/Sayandip-Jana-1018/SplitIT/releases/latest).
   GitHub's machines build one (the workflow `.github/workflows/app-apk.yml`) whenever a push to
   `feat/app` changes the app's native parts.
2. **Install it.**
   - **Over USB:** `adb install -r` and the file's name.
   - **On the phone:** open the APK from Files. Android asks once to allow installs from that app.
3. **Updates come to the app.** Changes to its code arrive over the air when it opens. A new build
   is offered inside the app, and installs over the old one with your data kept.

Every release is signed with SplitIT's own key. Building on the laptop isn't used, because a native
build holds the CPU at full load for 15-25 minutes and the laptop runs with one fan. To try a native
change first, run the workflow by hand on your branch with **publish** off: the APK is kept with the
run for 30 days, and nobody is offered it.

## Run it while building

The live preview, for seeing changes as they're made:

```bash
cd apps/mobile
npm install
npm start
```

- **On your phone:** install **Expo Go** from the Play Store, keep the phone on the same Wi-Fi as
  the laptop, and scan the QR code the terminal shows.
- **In a browser,** for a quick look while designing: `npm run web`. Skia runs there as WebAssembly,
  which `npm install` copies to `public/canvaskit.wasm`.

## Check it

```bash
npm run typecheck
npx expo export --platform android
```

The second one bundles the app for Android without a phone, which catches missing imports and
broken transforms.

## Keep it small

- **Icons** come from `src/ui/icons.ts`, one line for each; lint refuses `lucide-react-native` itself,
  which would bring all 2,000 of its icons. Font weights are imported one by one in the same way.
- **Code nothing calls** is left out of the phone's bundle by `leftOut.js`, which says what and why.
- **The APK** is packed by `plugins/withSmallerApk.js`. Before a build is published,
  `scripts/checkApk.mjs` lists what it holds, and stops it when it is over its limit or has lost a
  picture or a font. Then `scripts/tryApk.sh` opens it on an Android emulator and walks through the
  demo; the run keeps a picture of each screen (**splitit-screens**).

## How it is laid out

| Folder | What it holds |
|---|---|
| `src/app` | The screens, one file per route (Expo Router). `(tabs)` is the four main places. |
| `src/glass` | The glass engine: the liquid wall, glass surfaces, coins, and the Skia shaders. |
| `src/theme` | Colours from the palettes, the person's look, fonts and the type scale. |
| `src/ui` | Text, buttons of glass, avatars, money formatting, the screen frame. |
| `src/nav` | The floating tab bar. |
| `src/data` | Made-up people and money for building screens. Phase 2 replaces it with the API. |

## Shared with the website

`@shared/*` points at the website's `src/lib`. Today the app reads `src/lib/glass`: the palettes,
the kinds of glass, the liquid's motion, and the coins and their shader. Those files import nothing,
and the functions the phone runs on its UI thread are marked `'worklet'`, which the website ignores.
Change them once and both apps follow. The coin shader is converted at start-up
(`src/glass/sksl.ts`), and it stops with a clear error if the website's shader changes shape.

The website's own checks (`npm test`, `npm run lint`, `npm run lint:unused` at the repository's root)
leave this folder alone; it has its own.
