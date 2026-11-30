# Two design engines: Liquid and Static

**Status:** planned 1 December 2026, and the owner settled the main decisions the same day (section 5). Phone first, then the website.

**Progress (1 December 2026), first milestone built:**
- Steps 1–3 are done:
    - the setting and tokens (`src/lib/static/look.ts`, contrast test `tests/unit/staticLook.test.ts`);
    - Calm removed, and Calm users moved to Static;
    - every building block engine-aware;
    - Appearance with live previews and the switch moment.
- From step 4, the Home hero (idea 3) and a neutral zero (₹0 is neither green nor red).
- Second milestone, built the same day:
    - money typography (idea 4) for Static's big amounts;
    - the category colour system and group covers (idea 5), in `CategoryTile`/`GroupBadge` (`ui/Tile.tsx`);
    - Insights as a ring in category colours with coloured bars (idea 10, `ui/Donut.tsx`).
- Step 5: the owner tested the phone app and found it fine (1 December).
- Step 6, the website, built the same day:
    - `useTheme` keeps the engine and accent (`SplitX-engine`, `SplitX-accent`);
    - `app/layout.tsx` sets `data-engine`/`data-accent` before the first paint, moving Calm users to Static;
    - `GlassRoot` never starts the WebGL engine in Static;
    - `src/styles/themes/static.css` turns every `data-glass` element solid (nested ones inset) in the phone's colours, kept in step by `tests/unit/staticLook.test.ts`;
    - Home's coin becomes the accent hero card;
    - Appearance has the Look cards and the 8 accents, and the Calm switch is gone.
- Still open: the e2e appearance test for the engine switch.

**Why:** friends said the liquid glass is hard to read and to tap ("everything looks like glass"). The owner loves the glass, so it stays, and a second engine sits beside it in Appearance.

**The owner's reference screenshots:** two Dribbble-style app sets.
- A white sports-journal app:
  - big black titles with one orange word ("From Moment to **Journal**");
  - soft grey pill buttons and white cards with a thin outline;
  - a 2-column grid of colourful photo tiles;
  - list rows with an "Add" or "Join" pill.
- A cream food app:
  - a warm off-white background;
  - solid orange buttons and price text;
  - cards tinted with the accent;
  - a bold centred title.

## 1. The idea

| | **Liquid** (today) | **Static** (new) |
|---|---|---|
| Feel | Liquid glass over moving colour | Clean, bright and editorial: solid cards on a calm background |
| Background | The liquid wall (Skia shader) | One flat colour (warm white, or near-black), with no motion |
| Surfaces | Glass panes (refraction, blur, rim light) | Solid cards: white (light) or graphite (dark), with a soft shadow or a hairline |
| Text | On the liquid, with an ink shadow | On solid colour: maximum contrast, no shadows |
| Colour | 16 palettes tint the whole liquid | One of 8 hand-picked accents for actions and one accent word per title; money in green and red |
| Touch | Glass ripple | Press-scale and a soft highlight: crisp and immediate |
| Cost | GPU every frame while visible | Almost none: no Skia layer at all, so it runs smoother on cheaper phones and is lighter on battery |

**Names:** the owner chose **Liquid** and **Static**.

**Calm is removed** (owner, 1 December). Static is now the calm choice, so Appearance offers only the two engines.
- After the update, anyone who had Calm turned on opens in Static, since that's what they were asking for.
- Anyone who turned off animations in Android's own settings gets still motion in both engines automatically, so reduced motion still works without a switch of its own.

## 2. Static: the design language

**Light**
- Background `#FAF7F2` (warm white).
- Cards `#FFFFFF`, with a `0 8 24 rgba(20,15,10,0.06)` shadow and a `rgba(20,15,10,0.06)` hairline.
- Chips and quiet buttons `#F2EEE9`.
- Text `#16130F`, secondary `#6F6862`, muted `#A39C95`.

**Dark**
- Background `#0E0E10`.
- Cards `#18181B`, raised cards `#202024`, hairline `rgba(255,255,255,0.07)`, no shadows.
- Chips `#26262A`.
- Text `#F6F3EF`, secondary `#A8A29C`, muted `#6E6964`.

**Accents:** 8 hand-picked accents, each chosen for contrast in both modes.
- The accents are Tangerine `#FF5B1F` (the default, from the references), Coral, Cobalt, Emerald, Violet, Rose, Champagne Gold (in place of Amber, idea 7) and Graphite.
- Each accent has a light value, a dark value, and a 10% tint for soft backgrounds.
- A unit test checks every pair against WCAG AA: 4.5:1 for text, and 3:1 for large text and icons.
- **The chosen accent is remembered:** it is saved on the phone (`splitit:accent`) and stays until the person picks another.
- Liquid keeps its own 16 palettes, saved separately as today (`splitit:palette`). Switching engines back and forth brings back each engine's own colour.

**Money:** the same everywhere.
- Owed to you: green, `#1F9D55` in light mode and `#3DD68C` in dark mode.
- You owe: red, `#E5484D` in light mode and `#FF6369` in dark mode.

**Type:** Plus Jakarta Sans, as now, heavier at the top.
- Screen title: 30/36 bold, with the accent on one word ("Hi, **Riya**", "Your **groups**").
- Section title: 18 semibold, with an accent "See all" on the right, and count pills ("3 new", "32").
- Amounts: tabular and bold.

**Shape:**
- Radius: 24 for cards, 18 for rows; pills are fully rounded.
- 20 px screen margins.
- Touch targets of at least 44 pt.

**Imagery:** SplitIT has no product photos, so colour does the work.
- Category tiles are in their own tinted colour, with the emoji large.
- Group cards get a cover colour from the group's emoji, plus avatars.
- In Static the coin becomes a flat, bold balance card in the same place; the 3D coin stays in Liquid.

**Motion:** short and physical: press scale 0.97, fades of 180–220 ms, list items easing in. It's skipped when Android's "Remove animations" setting is on.

## 3. How it's built: switch the building blocks, then polish the screens

Every screen is made of a few shared pieces. Making each piece engine-aware turns all 40-plus screens Static at once, before any screen-by-screen work. **Screens keep today's layout and order;** Static restyles them. Any bigger layout change is shown to the owner first.

1. **The setting.**
    - `engine: 'liquid' | 'static'` in `ThemeProvider`, saved like the other settings (`splitit:engine`), so the choice stays until the person switches.
    - `accent` goes alongside it (`splitit:accent`).
    - `tokens` are built from the engine, the mode and the colour.
    - New people start on **Liquid**.
    - **Calm comes out.** Today 19 files read `motion`/`calm`; they read `reduceMotion` instead, which comes only from the phone's own setting (Reanimated `useReducedMotion`).
    - The old saved `splitit:motion` is read once: anyone who had Calm on is moved to Static, and then the old setting is deleted.
2. **The building blocks**, by engine:
    - `LiquidWall` becomes a flat background.
    - In Static, `GlassProvider`, `GlassLayer` and `GlassScrollView` draw nothing and register nothing: the Skia layer is never mounted.
    - `GlassSurface` becomes a solid card. Its `kind` maps as: thin = chip surface, reg = card, thick = raised card.
    - `GlassButton` becomes solid: accent-filled, a soft chip, or an outline.
    - `Text onLiquid` becomes plain text on solid colour, with no ink shadow.
    - `Sheet`, `Toast`, `Segmented`, `Chips`, `Field`, `Keypad`, `Avatar`, `SyncNote`, `EmptyState`, `Header` and `TopBar` get Static styles.
    - **Bottom bar: the same as today.** The same shape, place, icons, labels and glide; only its look changes. It becomes a solid surface (white, or graphite in dark mode) with the active tab and its indicator in the chosen accent. No new "+" button.
    - `Coin` becomes a flat balance card.
3. **Appearance.**
    - At the top: two large live preview cards side by side, **Liquid** and **Static**, each a tiny Home in the current mode.
    - Under Liquid: the 16 palettes and the kinds of glass, as now.
    - Under Static: the 8 accents.
    - Light/Dark/System stays for both engines. The Calm switch goes.
    - Switching keeps everything else (see section 6, idea 1, for the switch moment).
4. **Signature screens in Static** (Liquid unchanged), same layouts:
    - **Home:** a big greeting with the accent word; a flat balance card where the coin is ("you're owed / you owe", "Settle up" pill); quick actions as tinted tiles; recent activity rows.
    - **Groups:** rows with a cover tile, member avatars and a balance pill; the Personal card.
    - **Group detail:** a header card with the cover colour; the existing tabs as a pill segmented control.
    - **Add expense:** a big amount, solid keypad keys, and "Who's in" as clean rows with amount pills.
    - **Activity and Settle:** day sections and rows with category tiles; settle suggestions as cards with "Pay" and "Remind" pills.
    - **Insights and Personal:** coloured category tiles, with bars in the accent.
    - **Profile, Appearance, Welcome and sign-in:** bold centred titles and a solid accent button.
5. **Website (after the phone is done):** the same two engines, driven by CSS variables.
    - `data-engine="static"` on `<html>` turns every `data-glass` element into a solid card.
    - It uses the same tokens from a shared file (`src/lib/static/tokens.ts`), so phone and website match.
    - Appearance on the website gets the same two cards, and the website remembers the chosen accent too.

## 4. Steps, each checked and reported on its own

Where the section 6 ideas land:
- **Step 2:** 6 (depth), 8 (bottom bar), 9 (sheets and keypad), 12–14 (Liquid's reading frost, resting liquid, certain taps) and 15 (haptics).
- **Step 3:** 1 (the switch moment) and 2 (colour carry-over).
- **Step 4:** 3 (one hero), 4 (money typography), 5 (colour system), 7 (premium dark), 10 (Insights charts) and 11 (empty states).

**Phone:**
1. **Tokens and setting:**
    - Static light and dark tokens and the 8 accents;
    - the contrast test;
    - `engine` and `accent` in `ThemeProvider`, saved and restored;
    - a test that both survive a restart;
    - Calm removed, with the move of Calm users to Static.
2. **Building blocks:**
    - every shared piece above, by engine, including the bottom bar;
    - every screen usable in Static;
    - in Static, glass is never mounted, which a test checks by counting Skia canvases.
3. **Appearance:** the two engines with live previews, the accents, and the switch moment.
4. **Signature screens in Static:** Home, Groups, Group, Add expense, Activity, Settle, Insights, Personal, Profile and Welcome. Light and dark screenshots of each, on the phone.
5. **Proof:**
    - frame time on the phone, Liquid against Static;
    - a contrast report (every text/background pair AA or better);
    - a TalkBack and 200% font pass on Static.

**Website:**

6. **Website engines**, then the e2e appearance test extended to the engine switch.

No native change is expected, because Skia, Reanimated and the fonts are already in the app. Every phone step ships as an over-the-air update: no new APK, and friends get it the next time they open the app.

## 5. Decisions

Made by the owner on 1 December 2026:
1. **Names:** Liquid (the glass, today) and Static (new).
2. **Colours:** the 8 hand-picked accents. The chosen one is remembered until the person switches.
3. **Bottom bar:** today's layout and design kept as is; only its colours come from the accent.
4. **Order:** phone first, then the website.
5. **New people start on Liquid.** There's no first-launch chooser; the switch lives in Appearance.
6. **Calm is removed.** Static is the calm option, and the phone's own reduce-motion setting is still respected.

## 6. Ideas to make both engines feel premium (all 15 approved by the owner, 1 December)

Each idea is JavaScript only, using what the app already has (Skia, Reanimated, expo-haptics, react-native-svg, `RollingAmount`), so it ships over the air. ★ marks the ones with the biggest effect for the effort.

**The switch itself**
1. ★ **The switch moment.** Tapping the other engine in Appearance takes a Skia snapshot of the screen (`makeImageFromView`). The new look then opens in a circle growing from the tapped card.
    - From Liquid to Static, the glass "sets" into solid.
    - From Static to Liquid, the liquid "flows back" with a ripple from the finger.
2. **First-time colour carry-over.** The first time someone opens Static, it preselects the accent closest to their Liquid palette (Ocean → Cobalt, Noir Gold → Gold), so it still feels like their app. After that, their own pick is remembered.

**Static**

3. ★ **One hero per screen.** Everything else stays quiet (white or graphite), but each screen gets one statement piece.
    - On Home, it's the balance card: filled with the accent, a soft two-tone gradient with one highlight drawn once by Skia (it doesn't move), and big white numbers.
    - This is the Apple Card/CRED feel: wow without noise.
4. ★ **Money typography.**
    - The ₹ is smaller and raised, and paise are lighter (₹1,245·50), with tabular digits.
    - Balances roll to their new value (`RollingAmount` exists already).
5. ★ **A colour system instead of photos.**
    - Each category gets its own pastel tile with a two-tone icon in light mode, and a deep tinted tile in dark mode.
    - Group covers get a gradient taken from the group emoji's colour.
    - This is where the colour of the reference apps comes from.
6. **Depth done properly.**
    - Light mode: two-layer shadows, a crisp 1 px contact shadow plus a wide soft ambient one.
    - Dark mode: no shadows. Instead, a 1 px top highlight and slightly lighter raised cards, as Apple does it.
7. ★ **Premium dark.**
    - A faint glow of the accent (8–10%) behind each screen's hero.
    - Swap Amber for **Champagne Gold**, so black-and-gold, the owner's favourite pairing, is one tap away.
8. **Bottom bar touches (same layout).** The active tab gets an accent pill that slides with today's glide, and its icon turns from outline to filled.
9. **Sheets and keypad.**
    - Sheets get a 32-radius top, a clear grabber, a dimmed backdrop and a springy rise.
    - Keypad keys press down with depth.
10. **Insights charts.**
    - Bars: rounded, in an accent gradient, with the biggest one labelled.
    - Categories: a donut in the category colours.
    - Numbers count up.
11. **Empty states.** A big emoji composition on a tinted circle, one line of copy and an accent button; no illustrations needed.

**Liquid (keep the glass, fix what friends found)**

12. ★ **Reading frost.** Panes that hold text (lists, forms, sheets) automatically get thicker frost and a stronger tint behind the words. Decorative glass stays clear.
13. **The liquid rests while you read.** It slows almost to still while you scroll, type or have a sheet open, then flows again. Text stays steady and the battery lasts longer (the governor already paces frames).
14. **Certain taps.**
    - Hit areas grow to 48 pt.
    - Glass buttons get a visible press state (brighten and scale), so a tap never feels unsure.

**Both**

15. ★ **A haptics language** (expo-haptics is already in the app):
    - a light tick on chips and tabs;
    - a medium one on main buttons;
    - "success" on save and settle;
    - "warning" on delete.
