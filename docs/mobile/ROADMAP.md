# SplitIT app: the roadmap

**Status: started on 7 November 2026, on the `feat/app` branch.** The website got Liquid Glass first, and the app now brings the same design to the phone. Phase 0's code is written: the app's frame, its glass engine on the GPU, the theme and the first screens (section 9). You asked for code first and testing on a phone after a phase or two, so the first phone test is the end of Phase 1.

**13 November:** Phase 1 is under way, and the app ran on a real phone for the first time: your Galaxy S23 Ultra over USB, in Expo Go.

**14 November: Phase 1 is done.** Every screen is built on made-up data, the glass engine scrolls Home at 9 ms a frame on the S23 Ultra, and the app installs as an ordinary APK built on GitHub (see `apps/mobile/README.md`), with no laptop or Expo Go needed. One exit test waits on you: 60 fps on a cheaper phone. Phase 2 starts when you say so.
**Design boards:** [SplitIT Liquid Glass canvas](https://claude.ai/artifact/XSFNfEYYXmoVufit1w6w9B) (private to you).

## 1. The brief, as you decided it

| Question | Your decision |
|---|---|
| Launch | **Build it launch-ready, do not launch now.** It runs at production quality on your computer. |
| Spending | **No server bills now.** Every paid item waits for launch day (section 10). |
| Scope | **The full vision:** full redesign, 3D, auto-capture, offline, push, gamification. |
| Order | **Android first, then iPhone.** |
| Website | **Redesigned alongside the app**, not after it. |
| Money | **Free for now.** A clean place for a Pro plan is left in the design, nothing more. |

I assumed three more things. Tell me if any is wrong:
- **India first:** UPI, rupees, and English at launch. Text is built so Hindi can be added without rework.
- **18 and over:** this avoids the parental consent duty in India's data law.
- **You test on real phones:** no emulator, because of the laptop's cooling.

## 2. What exists, and what has to change

The web app is a strong base. The money engine, tests and decision log are worth keeping. The gaps are nearly all about being a phone app rather than a website.

**Keep:**
- **The money logic.** About 1,500 lines in 11 modules have no framework imports, so they can move into a shared package unchanged: `settlementPlanner`, `groupFinance`, `splits`, `expenseSplits`, `receiptSplit`, `transactionParser`, `upi`, `categoryInference`, `indiaTime`, `settlementStatus`, `utils`.
- **The settlement state machine** (`src/lib/settlementTransitions.ts`), with its race protection and audit log.
- **Integer paise, soft deletes, idempotent expense saves, the rate limiter, and 1,566 tests.**
- **The signed 81 MB container image.** It already runs on Kubernetes, so the backend isn't tied to one host.

**Change:**

| Found in the code | Why it matters for an app | Fix |
|---|---|---|
| 34 API files read a browser cookie session through NextAuth, most then look the user up by email | A phone app has no cookie jar, and placeholder members have no email | One `requireUser()` that accepts cookies and tokens, returning a user ID |
| Only 2 of 49 API routes use the shared response helper; 45 build their own JSON | Old app versions live for years, so the API needs one stable shape | `/api/v1` with a single error format and a written contract |
| Notifications are polled every 30 s and chat every 5 s; there is no push at all | Drains battery, and nothing arrives when the app is closed | Push through Firebase Cloud Messaging |
| The service worker deliberately caches nothing | No offline use, and trips often have poor signal | On-device database and a sync protocol |
| `GroupMember.userId` is required | Everyone must have an account before you can split with them | Placeholder members, claimed later |
| `Transaction.payerId` is a single person | Two people can't both pay for one bill | A payers table |
| Currency lives on the trip, and non-rupee receipts only get a warning | Foreign trips don't work properly | Currency and rate on each expense |
| No recurring expenses | Rent and Wi-Fi are retyped every month | Recurring rules run by a worker |
| The production database is in `us-east-1`, and the first request today took 4.6 s | Fine for a demo, slow for Indian phones | Moved to Mumbai on launch day only |
| Privacy, Terms and Contact footer links go to `#` | Both stores require real ones | Real pages in Phase 7 |
| No restore drill has ever been run; errors reach no one (B-032) | A backup you haven't restored isn't proven | Drill in Phase 2, Sentry's free plan |

**Also found:**
- **The name.** The old name, SplitX, was taken several times on both stores, so the app is now SplitIT (D-123). Splitit is also an existing instalment-payments company. That doesn't matter while nothing is listed, but the name needs a proper check before any store listing or trademark filing.
- **CI is green** since 4 November. Five accepted findings in the load-testing tool's image expire on 15 December 2026, when the gate refuses them again unless a fixed k6 exists.
- **Your tools are nearly ready.** Android Studio, Android SDK platforms 33 to 36 and Node 24 are installed. `java` on your PATH is version 8 and `adb` isn't on PATH, so Phase 0 points both at the right versions. Build-tools 36 needs adding.
- **You've used Expo before** (`AudioApp`, Expo 51). Flutter is installed, but I found no Flutter project in your Projects folder.

## 3. Languages and stack

| Layer | Language | Tools |
|---|---|---|
| App screens and logic | **TypeScript** (strict) | React Native 0.88 with Expo SDK 58, Expo Router 58 |
| Animation and effects | TypeScript, plus **SkSL** shaders | Reanimated 4, Gesture Handler, React Native Skia 2 |
| Liquid Glass | **SkSL**, from the website's own shaders | Skia on the GPU: the liquid, every glass surface and the coins |
| 3D | Shaders first; **glTF** only if needed | The coins are already 3D in shaders. Filament stays an option for a later moment that needs a real model |
| Vector stickers and characters | Rive files | The same files on phone and web |
| Android-only code | **Kotlin** | Notification listener, UPI result handling, quick tile |
| iPhone-only code | **Swift** | Share extension, App Intents |
| Website | TypeScript | The existing Next.js 16, rebuilt screen by screen |
| Backend | TypeScript on Node 24 | The existing Next.js API, Prisma, plus a worker process |
| Database | **SQL** | PostgreSQL on the server, SQLite (encrypted) with Drizzle on the phone |
| Tests | TypeScript, **YAML** | Vitest, fast-check, Playwright, Maestro for phone flows |

**Why React Native with Expo:**
1. **One language across phone, web and server.** The money rules stay in one place with their tests, instead of being rewritten and drifting apart.
2. **iPhone builds without a Mac.** You're on Windows.
3. **It suits your laptop.** Once a development build is on the phone, most changes reload over USB with no native compile, and heavy builds run in the cloud.
4. **Native-quality motion.** Animations run on the UI thread, so a busy app doesn't drop frames during a swipe.

**Why not the others:**
- **Flutter:** excellent for custom visuals, but Dart means rewriting the money logic, and iPhone builds need a Mac or a cloud service. Reasonable, but the wrong trade for this project.
- **Wrapping the website (Capacitor):** fastest, but it can't reach this design's feel on budget phones, and Apple asks for apps to be more than a repackaged website.
- **Separate Kotlin and Swift apps:** the best possible feel, but two full codebases for one person.
- **Rewriting the backend in Go or Java:** throws away 1,566 tests and 124 recorded decisions, and buys nothing this app needs. A backend is strong because it is correct and well operated, not because of its language.

**The honest trade-off:** real-time graphics are React Native's weakest area. The answer here is Skia: the glass and the coins are GPU shaders, which React Native drives without touching the JavaScript thread on every frame. Their cost on a budget phone is measured at the end of Phase 1, with a calmer tier as the planned fallback.

## 4. Architecture

```mermaid
flowchart TB
    subgraph phone["Phone"]
        ui["Screens<br/>Skia, Reanimated, Filament"]
        local[("Encrypted SQLite<br/>the app reads from here")]
        queue["Write queue<br/>with idempotency keys"]
        cap["Kotlin capture module<br/>reads alerts, on-device only"]
        ui --> local
        ui --> queue
        cap -->|"candidates, local only"| local
    end
    subgraph web["Browser"]
        site["Next.js pages<br/>Three.js, Framer Motion"]
    end
    subgraph server["Server: one container image"]
        api["/api/v1<br/>tokens and cookies"]
        svc["Services<br/>ledger, settlements, sync"]
        worker["Worker<br/>outbox, recurring, reminders"]
        api --> svc
    end
    core["src/lib<br/>money rules, shared and tested once"]
    pg[("PostgreSQL")]
    fcm["Firebase Cloud Messaging<br/>free"]

    queue -->|"writes"| api
    api -->|"changes since cursor"| local
    site --> api
    svc --> pg
    worker --> pg
    worker --> fcm
    fcm -->|"push, and 'look now' pokes"| phone
    core -.-> ui
    core -.-> svc
    core -.-> site
```

**Repository:** this one. `apps/mobile` is the app, an Expo project with its own packages, deliberately not an npm workspace yet: the website and the app need different builds of React, and keeping them apart leaves the website's build untouched. Shared code is read straight from where it lives, through a path alias, so there is one copy of each rule. Today that is `src/lib/glass`: the colours, the liquid's motion, the coins and the kinds of glass, which import nothing. The money modules are shared the same way, from where they are: the app imports `src/lib` through its `@/` alias (Phase 1), so the website's tests cover the very code the app runs, and nothing had to move. A `packages/core` folder waits until something else needs them. `modules/` will hold the Kotlin and Swift code.

**Branch:** all work happens on a long-lived `feat/app` branch, and reaches `main` only when you approve a phase. Vercel deploys `main`, so the live site and its data stay untouched. This replaces the current push-straight-to-main habit for this project only. You started Phase 0 on 7 November, so I took this as agreed; say if you'd rather have it otherwise.

**Three environments, all free until launch:**

| Environment | What runs | How the phone reaches it | Cost |
|---|---|---|---|
| **Laptop** (default) | Production build of the API, the worker, and Postgres on its own port with fake users | USB with `adb reverse`, so no public address and no Wi-Fi setup | ₹0 |
| **Live site** (optional) | Today's site, stays as it is | Over the internet | ₹0 |
| **Production** | Written, scripted and rehearsed, not bought | | Paid from launch day |

No Kubernetes or Docker cluster runs on the laptop. The EKS, Jenkins and Nexus platform stays in the repo as your portfolio piece, with no role in this app's path to launch. If the laptop is off, the app keeps working offline and syncs later. Push needs the laptop on.

## 5. The backend plan

**Design rules:**
- **A modular monolith:** one image, two roles (API and worker), with one service layer. Business logic moves out of route handlers; `transactions/[id]/route.ts` is 427 lines today.
- **The server owns money.** The phone can queue new and edited expenses offline, but settlement moves always need the server, because they re-check balances.
- **Sync is the truth, and a push is only a hint.** Push says "look now", and the phone then asks for changes since its cursor. A lost push costs a delay, never wrong data. This avoids paying for a real-time vendor.
- **Nothing is tied to one host.** Plain Postgres, S3-style file storage and a Postgres-backed job queue, so the launch-day host stays a free choice.

**What gets added:**
- **Mobile sign-in:** a 15-minute access token and a rotating refresh token with reuse detection, kept in the phone's secure storage and tied to the existing `tokenVersion`. Native Google sign-in. Sign in with Apple is written but stays off until there's an Apple account, because Apple requires an equivalent option on iPhone.
- **Push and jobs:** a device table, Firebase, and a transactional outbox, so a notification is saved in the same database transaction as the money change. Retries, per-category preferences, quiet hours, and a "hide amounts" setting.
- **Sync:** client-generated IDs, a `syncSeq` on each synced table, tombstones from the existing soft deletes, and `GET /v1/sync?cursor=`. A version check turns a clash into a clear choice for the user, not a silent overwrite.
- **Control:** remote config, kill switches for capture and heavy visuals, and a minimum-app-version gate.
- **Operations:** Sentry's free plan on phone, web and server (closes B-032), a backup and restore drill, and `ledger:audit` run after every migration.

**Schema changes:** all additive, so the current web app keeps working during the move. `Device`, `RefreshToken`, `OutboxEvent`, `TransactionPayer`, `RecurringRule`, `XpEvent`, `UserBadge`, `QuestProgress`, `ConsentRecord`; `User.isPlaceholder`; `Group.kind` (a private "personal" group keeps uncaptured-by-group spending out of every balance); `Transaction.currency`, `fxRate`, `baseAmount`; `syncSeq` where needed.

**Failing gracefully, as a rule for every screen:**
- An entered expense is saved on the phone first, and is never lost.
- Each screen is designed in four states: loading, empty, offline and error.
- Errors say what happened and what to do next, with a request ID for support.
- Every feature that can fail has a fallback: no capture means manual entry, no UPI app means a QR code and a copyable ID, no AI means the on-device parser (this one exists already).

## 6. Design: Liquid Glass, on the phone

**The idea:** the website's design, made native. The same liquid floats behind every screen, the same glass bends it at its edges, and the same coins carry the money. Your rules from the web hold here too: Apple-style glass, everything on one centre axis, one theme colour at a time, the liquid always moving, and maximalism left out.

**What carries over exactly, from the same source files:**
- **16 colours**, each one hue at different depths, in light and dark (`src/lib/glass/palette.ts`).
- **Five kinds of glass:** Liquid, Frosted, Crystal, Tinted and Pearl (`styles.ts`), chosen in Appearance.
- **The coins** (`coins.ts` and the web's coin shader): the balance on a coin that turns right round, and on Welcome a coin that splits into shares and comes back whole.
- **The liquid's motion** (`liquid.ts`), so a phone and the website show the same drift.
- **Plus Jakarta Sans**, with the same type scale; money told apart by brightness and sign, red only for errors.
- **Calm motion**, which also follows the phone's Reduce Motion setting.

**How it is drawn.** On the web, one WebGL engine paints the liquid into a texture and the glass reads it back. On a phone the liquid is a function of the screen point and the time, so every piece of glass draws the same liquid at its own place, bent by its own edge. Nothing is read back from the GPU, and the wall and the glass agree to the pixel. One clock drives them all; scrolling is followed on the UI thread, so nothing is measured while a list moves.

**What only the phone has:**
- **Touch:** controls give a little under the thumb, with a light haptic tick.
- **The thumb zone:** one floating bar of glass, with adding an expense in its centre.
- **A keypad of glass** for amounts, instead of a keyboard.
- **iOS 26's own glass** stays possible for system parts later. The app's own glass is kept everywhere for one look on every phone.

**Performance tiers,** the website's governor, ported in Phase 1. On the phone it runs the website's own rules over the phone's levels, and paces the liquid at 60, 40, 30 or 20 frames a second while the glass keeps following every scroll. It never stills the liquid by itself; Calm stays the person's choice. Finer detail tiers come with the measurements on a budget phone:

| Tier | Phones | Gets |
|---|---|---|
| Full | Recent mid-range and up | Liquid, glass and coins at full rate |
| Balanced | Most phones | The same, with the finest engraving and frost detail dropped |
| Calm | Budget phones, Reduce Motion, or by choice | A still picture of the same design; nothing moves, everything works |

**Budgets, tested rather than hoped for:**
- 60 fps on your cheapest test phone, with a cold start under 2.5 s.
- App download under 40 MB (a target, refined in Phase 1).
- Well under Play's memory lines, which can affect store visibility from February 2027: 2 GB in the foreground on a 4 GB phone, 200 MB of bitmaps in the background.

**Gamification, in Phase 6, stays quiet:** it celebrates good habits only, such as the fastest settler. No public ranking of debtors and no cash prizes, it is computed on the server so it can't be farmed, and it can be turned off.

## 7. Payment auto-capture

### Android

Android's `NotificationListenerService` lets an app read notifications after you turn it on in system settings. This is how it works here:

```mermaid
flowchart LR
    alert["Payment alert posted<br/>GPay, PhonePe, bank SMS"] --> allow{"On the<br/>allowlist?"}
    allow -->|no| drop["Dropped at once<br/>never read or stored"]
    allow -->|yes| parse["Rule pack<br/>amount, merchant, direction, UTR"]
    parse --> junk{"Real payment?"}
    junk -->|"offer, reminder, OTP"| drop
    junk -->|yes| dedupe["Merge duplicates<br/>UTR, or amount and time"]
    dedupe --> match{"Matches an open<br/>settlement?"}
    match -->|yes| settle["Suggest: mark paid, or approve"]
    match -->|no| inbox["Inbox card and notification<br/>Goa Trip, Personal, Ignore"]
    inbox -->|"you tap Add"| saved["Saved as a normal expense<br/>only now does it reach the server"]
    settle -->|"you tap"| saved
```

The details that make this good rather than annoying:
- **One payment can fire three alerts:** the UPI app, the bank's SMS and the bank's app. Merging them is the core of the feature, by UTR when present, otherwise by amount, direction and a time window.
- **False alarms are the real enemy.** "Pay ₹500 to get cashback" and "your bill of ₹500 is due" look like payments. The test corpus includes many such traps, and a false capture counts as a bug.
- **It closes the settle-up loop.** A debit matching your open settlement suggests "mark paid", with the UTR filled in. A credit from the right person suggests "approve". A person always taps to confirm money moves.
- **It learns on the phone:** "Swiggy goes to Flat 402", and "₹649 every month looks recurring".
- **Rule packs are signed data files,** so a bank changing its wording doesn't need a new app release.
- **It tells you when it's broken.** Phones from Xiaomi, Oppo, Vivo and others often kill background services, so a health screen shows the last capture time and the brand-specific fix.

**Privacy, by construction:**
- Raw alert text never leaves the phone, and an automated test proves it.
- Nothing is read until you pass a clear in-app explanation and turn it on yourself.
- One switch turns it off and deletes all candidates.
- Candidates are kept in the encrypted local database and expire.
- It stays optional, so the app is complete without it.

**What the rules say:**
- I found no Play policy that names notification access. The User Data policy applies, so it needs an in-app disclosure, an active "agree", and limited use. Financial data counts as sensitive. Treat Play's response as unknown until a real submission.
- Android 15 hides one-time passwords from ordinary listeners, which helps: the app can't see them even by accident.
- Sideloaded builds may need "Allow restricted settings" in App Info, because that is what you'll be installing until launch.
- **Reading SMS directly** (`READ_SMS`) has a Play exception for apps "that track and manage budget", but it needs a declaration and must be core to the app. Not at launch. It's the fallback, and would also allow importing history.
- **The Accessibility API will never be used.** Play tells apps to prefer narrower APIs, and it's the wrong tool for this.

### iPhone

iOS gives apps no way to read other apps' notifications or messages, so this can't be matched there. The nearest options:
- **Share sheet:** share a payment screenshot or text from any app to SplitIT.
- **Shortcuts automation:** a guided setup where the person's own automation fires on messages containing "debited" and passes them to a SplitIT App Intent. Apple's Shortcuts supports a message trigger with sender and text filters. Whether every bank's sender works needs testing on a real iPhone.
- **Quick add** from a widget, or the Action Button on supported phones.

The store listing and app must say plainly that automatic capture is Android-only.

## 8. Features

**Everything on the web today moves over:** groups and trips; four split types; receipts (OCR and AI); voice entry; the AI assistant; settle-up, UPI and approvals; Balance Journey with export; group chat; budgets and analytics; search; contacts and invites; data export; account deletion; sign out everywhere.

**New, all included before "launch-ready":**

| Feature | Why it's worth it | Phase |
|---|---|---|
| Payment auto-capture with a review inbox | What you asked for, and the main reason to choose this app | 4 |
| Settle-up auto-matching with UTR | Removes the awkward "did you pay me?" | 4 |
| Push with actions, such as approve from the notification | The app stops needing to be opened for small things | 2, 3 |
| Offline-first | Trips have bad signal | 2, 3 |
| Scan a UPI QR: pay and split in one flow | Log the expense at the moment of paying | 4 |
| Share to the app, native OCR with ML Kit, native voice | Better and lighter than Tesseract in a browser | 4 |
| Placeholder members, claimed later | The largest onboarding wall today | 5 |
| Multi-payer expenses, split by shares | Common real-life cases the data model can't express | 5 |
| Recurring expenses, spotted from captures | Rent, Wi-Fi, subscriptions | 5 |
| Multi-currency with stored rates | Foreign trips | 5 |
| Personal spending bucket | Most captured payments aren't shared, and need somewhere to go | 5 |
| Scheduled reminders, and a WhatsApp card with a UPI QR | How money actually gets chased in India | 5 |
| Comments on expenses, visible edit history, undo | Disputes get settled in the app; `AuditLog` already exists | 5 |
| Trip budget and daily burn | Keeps a trip honest | 5 |
| Import from a CSV, starting with Splitwise's format | Reported daily limits and ads on Splitwise's free plan make switching attractive. Your `SplitX-Spreetail` folder has CSV import work to build on | 5 |
| App lock with biometrics, hide amounts, blur in the app switcher | Expected of a money app | 5 |
| XP, streaks, quests, stickers, unlockable skins | Your gamification trend | 6 |
| Trip recap collage to share | Free marketing, and the best use of Collage | 6 |
| Home-screen widget, Android quick tile | Add an expense in two taps | 6 |

**Later, after launch:** phone number sign-in and contact matching (SMS costs money), SMS history import, emailing invoices to the app, more languages, Pro plan.

## 9. The phases

I stop and report at the end of each phase, and start the next only when you say so. You asked for code first and testing after a phase or two, so the first test on your phone is the end of Phase 1. The proofs that need your phone and real money (capture and UPI payments) move to the start of Phase 4, where their answers are needed.

| Phase | Name | Ends with |
|---|---|---|
| 0 | Foundation | ✅ Code written: the app's frame, the glass engine and the first screens |
| 1 | Design kit and every screen | ✅ All screens built on made-up data; installed on your phone as an APK |
| 2 | Accounts and real data | ✅ You use the real app, with real friends, on the live site (live 15 November) |
| 3 | Notifications and reliability | ✅ A push reached your phone; the restore drill passed (15 November) |
| 4 | The full app: every website screen, the core loop | Code done 19 November: settle-up map and every web screen on the phone; the pretend trip passes as a test. Left: the trip by hand on your phone |
| 5 | Smart input and auto-capture | Started 21 November: receipt scans work again (Gemini) on the website and the phone, item-by-item splits, voice, share and paste, UPI QR pay-and-split, reading on the phone, payment capture with its inbox (27 November). Left: tuning from your test week |
| 6 | Missing money features | Steps 1 to 4 done (placeholders, several payers, personal, recurring, 27 November to 7 December). Steps 5 to 11 skipped by you on 8 December; step 12, the Balance Journey made clear, done 8 December |
| 7 | The delight layer | Gamification and the last moments, inside budget |
| 8 | Hardening | Security, privacy, accessibility reports with no high issues (the signing key came early, in Phase 6) |
| 9 | iPhone | All flows pass on the simulator. Until Apple's membership, the website on the home screen is the iPhone app |
| 10 | Launch kit and rehearsal | **Launch-ready. Stop here.** |

**The order from 8 December, as you chose:**

1. **The Balance Journey made clear** (Phase 6's last piece, below). Done 8 December.
2. **Loose ends.** Done 8 December. You use the website on your iPhone; your friends use the Android app. So: the phone's own "₹450 sent" notification now refuses exactly what the app's reader refuses (gift-card refunds were the gap), and a test reads the Kotlin file and fails if the two lists ever part; it ships in the next APK, which the app offers to friends by itself. OnePlus's older SMS app joined the apps capture reads (Xiaomi, Redmi, POCO, Oppo and Realme already share `com.android.mms`), over the air. Dropped, as they needed your own Android phone: tuning from your test week and checking HDFC's app before HDFC stops UPI SMS alerts on 1 January 2027 (HDFC's app stays on the list; if a friend's bank words its alerts in a way capture misses, the masked copy shared from Payment capture shows it, marked "worded like one").
3. **Phase 7, the delight layer,** then **Phase 8, hardening** (the app's size, 77 MB, and the website's error tracking move there).
4. **Later:** Phase 9 (the native iPhone app, after Apple's membership) and Phase 10 (the launch kit).

**Skipped on 8 December** (any can come back): scheduled reminders and the WhatsApp card, comments and edit history with undo, trip budgets, other currencies, the Splitwise import, app lock, and the Balance Journey as a PDF on the phone (the website's Print already saves one). Already done in the meantime: the Liquid and Static looks (1 December, Calm removed), the iPhone home-screen app with notifications and UPI app buttons, and recurring expenses (7 December).

**Replanned on 14 November, at your request:** a real, usable app with real accounts comes first (Phase 2), then notifications (3), then every website screen built on real data (4), so no screen is built twice. Phone-number sign-in is out: SMS codes need a billing account on Firebase since September 2024. Free sign-in codes by email take its place. Phases 3 onward keep their old content under new numbers.

**Total: still about 6 to 7 months**, re-estimated at the end of Phase 1 from the real pace.

### Phase 0: foundation (done in code, 7 November)

- **`apps/mobile`:** Expo SDK 58, React Native 0.88, Expo Router with its routes in `src/app`, TypeScript strict.
- **The glass engine in Skia:** the liquid wall, glass surfaces with the five kinds of glass, and the coins, with the coin shader converted from the website's at start-up.
- **The theme:** 16 colours, light and dark, Plus Jakarta Sans, calm motion, saved on the phone.
- **Screens on made-up data:** Welcome, Home, Groups, Activity, Settle up, Appearance and Add expense with a keypad, under one floating tab bar.
- **Checked:** the website's 1,566 tests, types, lint and unused-code checks still pass; the app type-checks, bundles for Android, and draws correctly in a browser preview.
- **Not yet checked:** anything on a real phone.

### Phase 1: design kit and every screen

- **Shared money rules:** the app runs the website's own modules in place through the `@/` alias, so every website test still covers them.
- **The kit:** sheets, toasts, inputs, segmented choices, the rolling amount, empty and loading states, avatars, and the touch ripple from the web.
- **Every screen, on made-up data:** group detail (balances, expenses, members, chat), expense detail, the full add-expense flow (four ways to split, payers, category, receipt), settle-up with the UPI sheet, Balance Journey, Insights, profile and settings, sign-in and onboarding.
- **The governor:** quality levels and frame-time measuring, ported from the web.
- **Exit test, on your phone:** you install Expo Go, scan a code, and use every screen. 60 fps measured on your cheapest phone; Calm works on every screen.
- **Your part:** a phone, about an hour, and your taste.

**Progress on 13 November:**

- **Done:**
    - **The ledger** works on the website's money engine: splits by `resolveSplits`, balances, and the settlement planner's fewest payments.
    - **Screens:**
        - Home, Groups, Activity and Settle up, rebuilt on the ledger.
        - Group detail, with its chat (messages, with expenses and payments in the same timeline).
        - Expense detail: shares, what it meant for you, a receipt photo (camera or photos, kept on the phone), and delete.
        - Add expense: keypad, a category guessed from the title, group, payer, and four ways to split (equally among chosen people, exact amounts, percentages, shares).
        - The pay sheet: it marks a payment paid, and never opens a UPI app for the made-up people.
        - Balance Journey, Insights, Profile, Sign-in and onboarding.
    - **Kit:**
        - Sheets (drag down to close) and toasts.
        - Fields, segmented choices, chips and the glass keypad.
        - The rolling amount, headers, empty states, and loading placeholders.
        - The touch ripple from the website.
    - **The governor**, as described in section 6.
    - **Checks:** the app's own lint rules (Expo's).
    - **On a real phone:** your Galaxy S23 Ultra (SM-S918B, Android 17), over USB.
- **The glass engine, rebuilt for speed:**
    - Every screen, the tab bar, a sheet and the toast now have one glass layer each.
    - Each frame, a layer records all its glass and coins into one Skia picture on the UI thread, handing each shader its numbers directly.
    - A layer whose screen isn't showing does nothing.
- **Measured on the S23 Ultra** (Expo Go, production mode, scrolling Home):
    - **Before:** 34 ms a frame, 63% janky.
    - **After:** 9 ms a frame (about 110 fps on its 120 Hz screen), 31% janky, with the GPU at 2 ms.
    - **What did it:**
        - One canvas per layer alone only got to 31 ms.
        - Recording each layer's glass as one picture, and skipping hidden screens, got to 9 ms.
- **Done on 14 November:**
    - **The theme ripple:** a new colour or mode spreads through the liquid from where it was chosen.
    - **Calm on every screen:** every animation is off in Calm or only follows a finger, and the system's Reduce Motion turns Calm on. At rest in Calm the app draws nothing.
    - **Installed as an app:** GitHub Actions builds an APK on every push to `feat/app`.
    - **Kept on the phone:** what you add is saved there, Profile can start the preview over, and a failing screen offers Try again instead of closing.
- **Still open:** 60 fps on a cheaper phone. It needs a second phone; the S23 Ultra is the only one tested.

### Phase 2: backend for apps

- Service layer, `/api/v1`, contract, typed client, tokens and refresh, native Google sign-in, device table, Firebase, outbox and worker, sync, remote config, Sentry, a local production stack, and the additive schema.
- **Exit test:**
  - Contract tests pass; a matrix proves no user can read another's data.
  - A property test shows any order of offline writes converges, and every group still nets to zero.
  - Backup, restore, then `ledger:audit` shows identical balances.
  - A push reaches your phone from the laptop.
  - All existing tests still pass.
- **Your part:** create a free Firebase project.

**In steps** (started 14 November, replanned the same day; each step is committed and reported on its own):

1. ✅ **Phone sign-in on the server:** `Device` and `RefreshToken`, 15-minute access tokens, rotating refresh tokens with copy detection, password and Google sign-in by the website's rules.
2. ✅ **Reads and the app's client:** groups, balances and activity from the website's own ledger; a typed client that refreshes itself and words every failure.
3. ✅ **Writes through one service layer:**
    - ✅ **3a:** adding and deleting expenses (the website's routes call the same service).
    - ✅ **3b:** settling up (every safeguard kept) and group chat.
4. ✅ **Sign-in like real apps** (server 6582b7b, app f8c1a9c; to be tried on your phone against the laptop's server):
    - Sign-up with email confirmation, and sign-in with email and password.
    - **A 6-digit code by email** instead of a password: free, and it replaces phone-number codes.
    - **Forgot password**, with the new password set in the app.
    - Sign-out, and sign-out of all devices.
    - **Google and GitHub** through the website's own sign-in page in a secure in-app browser that hands the session back to the app.
    - "Try the demo" keeps the made-up data.
    - Before step 6 the installed APK talked to the live site, which didn't have these calls yet: its sign-in screens said "Accounts aren't open yet. Try the demo for now."
5. **The app on real data:**
    - ✅ **5a:** your groups, balances and activity from the server's sync (`POST /api/v1/sync`), kept on the phone per account and opened offline.
    - ✅ **5b:** expenses, cash payments, chat and reminders saved on the phone first and sent in order (sent once, even after a retry); UPI payments, confirming payments, new groups, joining by link and inviting, online.
    - ✅ **5c:** a note when changes wait (and when you're offline), a refused change kept with the reason for you to try again or let go, and chats kept on the phone.
6. ✅ **Go live (15 November):**
    - The two additive migrations (Device, RefreshToken, AuthCode) through the production-database workflow (report #7, apply #9; production matches the schema exactly).
    - `MOBILE_TOKEN_SECRET` added to Vercel (by you), as a Production secret.
    - main fast-forwarded to 2d31be9 and deployed; the live phone API checked without making accounts; APK build 15 installed.
    - Sonar now counts the database tests' coverage too (the phone API is proven against a real Postgres). The unused native Google route was removed: Google signs in through the website.

**Where it runs:** since step 6, the installed app uses splitsj.vercel.app and its database. Development still uses the website's dev server and a throwaway Postgres on the laptop, reached from your phone over USB. Push notifications, remote config, Sentry and the backup drill (the old Phase 2's rest) are Phase 3 now.

### Phase 3: notifications and reliability (done 15 November)

1. ✅ **Live checks** (4ae69c0): the phone API is checked every 15 minutes, and storage every hour, which also keeps the free Supabase project from pausing. A failing check opens an issue and closes it when it recovers.
2. ✅ **Restore drill** (e16deaa, fixed in 42467b2 and 258fa99): a manual workflow behind the production-database approval dumps production read-only, restores it into an empty Postgres of the same version, and compares every table and every balance. Run #4 passed: 22 tables restored whole, every balance the same, no group out of balance. Its logs print only same or different, because this repository's logs are public.
3. ✅ **Crash and error reports** (f8475ee): the installed app reports errors to Sentry's free plan (project splitit-app). Errors only, no personal data: an account is known by its id. The website's Sentry waits for Phase 8, because its OpenTelemetry setup clashes with Sentry's.
4. ✅ **Push notifications** (94cd404, b3b2012): Firebase Cloud Messaging, sent straight from the server with the project's service account (FIREBASE_SERVICE_ACCOUNT in Vercel, entered by you). Every in-app notification also goes to the phones of the people it's for, but only phones still signed in. A Home card offers notifications once, and Profile shows On, Off or Blocked. A tap opens the right screen. The first time a phone turns them on, that phone alone gets "Notifications are on". It reached your phone at 6:38 pm.
5. ✅ **A layout fix found on the way** (de0b46b): when the notifications card left Home, the coin, the totals and the four buttons stayed 236 points low under their glass. Reanimated's entering animations had kept the native views from moving. In-flow content now fades in with an opacity-only `<Appear>`, a lint rule keeps layout animations out, and the APK build type-checks and lints the app first, in a job of its own (b8b2dd4). APK build 20 has it, installed and checked on your phone.

**Your part, done:** the Firebase project (splitit-4e694) and its Android app, the service account key in Vercel, `google-services.json` as a GitHub secret, the Sentry project, and approving the drill.

### Phase 4: the full app, every website screen (started 19 November)

**Exit test:** the settle-up mind map and every website screen work on the phone on real data; a pretend trip (30 expenses added offline, then back online) leaves the phone, the website and the server agreeing to the paisa.

**What's on the website and not yet on the phone** (checked 19 November, page by page): the money flow map and settled history on Settle; the full list of expenses with search and filters, and editing an expense; a group's members, settings, receipts and Balance Journey; contacts; your profile, data export, signed-in devices and account deletion; the notifications list; search. Admin pages (health, ops) and the design labs stay web only. Receipt scanning and voice belong to Phase 5.

The phone already keeps every group whole (people, expenses, settlements), so lists, maps, analytics and the journey are worked out on the phone and work offline. Only writes and server-only data (contacts, notifications, devices, receipts' photos) need new `/api/v1` calls.

**In steps** (each committed, pushed and reported on its own; the phone check comes when you connect it):

1. ✅ **Settle up, complete:** the money flow map (the website's layout code, moved to `src/lib/settleMap.ts` so both draw it the same way; on the phone its amounts are moved off each other and the people, and arrows stop short of names), a chip per group, To settle and Settled, and every answer the receiver has: confirm, send back ("Not yet"), and cash handed over ("Got cash"), all saved on the phone first like the rest.
2. ✅ **Every expense:** Activity finds by name, group, person or category, shows the newest or the biggest first, and filters by category, as the website's list does. An expense can be edited (not who paid, or its group, which the server keeps): saved on the phone first, and an edit made elsewhere in the meantime is refused, not overwritten. The website's edit rules moved into the shared service (`updateExpense`), which the new `PATCH /api/v1/expenses/:id` calls too.
3. ✅ **A group, complete:** its admin removes someone who is square, and deletes the group once everyone is (the website's rules moved into the shared service, `removeMember` and `deleteGroup`, which new `/api/v1` routes call too); its receipts, with server photos opening through links signed for an hour (`GET /api/v1/groups/:id/receipts`, sharing the website's query); and its Balance Journey by period (all time, 30 or 7 days) and kind (expenses or payments), as the website's has. Not on the website, so not here: renaming a group, or leaving one. Kept for later: starting a new trip in a group, and the journey's edit history (the server's audit log).
4. ✅ **Contacts:** a Contacts screen (from Profile) with All, On SplitIT and To invite, a search, and adding someone by email; for each person, inviting them into one of your groups (if they're on SplitIT), a link to send them (to sign up, or to join a group), or removing them. Invitations to you wait at the top of Groups, to join or turn down, and their notifications open there. The website's contacts and invitations routes moved into one shared service (`src/lib/services/contacts.ts`), which the new `/api/v1/contacts` and `/api/v1/invitations` routes call too; on the way, accepting an invitation to a group deleted since is refused, and such invitations aren't listed.
5. ✅ **You:** name and UPI ID (already there); Privacy and data, with your data as one file to keep or send (the website's export, now shared in `src/lib/services/account.ts`) and closing your account (type DELETE, refused while you owe or are owed, every phone signed out); Your phones, this one first, signing another out. Fixed on the way: the website's "sign out of all devices" now also ends the phone app's sessions and stops their pushes (`endPhoneSessions`), and deleting an account removes its phones and their tokens.
6. ✅ **Notifications and search:** a bell on every main screen with the unread count, and its list (today's first, tap to open and mark read, mark all read), kept up to date as screens open and pushes arrive (the website's list moved into `src/lib/services/notificationsList.ts`, behind the new `/api/v1/notifications`); and one search across groups, people and every expense and payment, with the website's quick actions, worked out on the phone so it works offline. The top bar now holds you and search on the left, notifications and the look on the right.
7. ✅ **The pretend trip** (`tests/database/pretendTrip.test.ts`): the app's own client, outbox and ledger against the server's own routes and a real Postgres. 30 expenses of every split kind added with no signal, one deleted before it was sent, then back online on a line that loses answers after the server has acted, and an edit sent the same way. The phone (from sync), the server (the website's ledger) and an independent sum agree on every balance to the paisa, nothing is saved twice, and what the phone showed offline is share for share what the server saved. It found two real bugs, both fixed: an edit whose answer was lost was refused on retry as a conflict with itself (now an edit already in place is answered as done); and the phone could give an equal split's leftover paise to a different person than the server (it now splits by the server's ids). **Still to do by hand:** the same trip on your phone in airplane mode.

### Phase 5: smart input and auto-capture (started 21 November)

**Exit test:** a real bill scans to the right total on the phone and the website; real payment alerts become correct expenses, each payment once, against a corpus built from your masked alerts (at least 95% of amounts right, at most 2% false captures); no raw alert text leaves the phone.

**Why the scans failed (13 November):** the AI scan's OpenAI account had run out of credit, and the website called that a "rate limit". The Gemini key the chat already uses works: on a sample bill every Gemini model read all six items, the GST, the service charge and the printed total right, the lite models in 2.6 to 3.8 seconds and the bigger Flash models in 36 to 45 seconds.

**In steps** (each committed and pushed on its own; checked on your phone as they land):

1. ✅ **Receipt scans that work** (03e9422): one scan service for the website and the phone (`src/lib/services/receiptScan.ts`), reading with Gemini's quick model and, only when that finds nothing to add up, its careful one; OpenAI stays as the fallback when it's the only key. Out of credit is no longer called "busy". On the phone, a Scan screen (Home's Scan): a photo from the camera or your photos, shrunk on the phone, read by `POST /api/v1/receipts/scan`, shown back item by item, then added as an expense with the photo kept as its receipt. **Your part:** scan the real bill that failed.
2. ✅ **Item by item** (7f9cd47): splitting a scanned bill by who had what, with the website's own rules (`splitReceipt`): each item shared by those who had it, taxes and charges in proportion, adding up to the printed total. The demo has a sample bill to try it on.
3. ✅ **Voice:** the mic on New expense records a few seconds of you (mono AAC, about 4 KB a second), and the server's Gemini hears and reads it in one step (`POST /api/v1/voice/parse`, the website's voice rules, moved to `src/lib/services/voiceParse.ts`), filling the amount, what it was for, who paid and who shares it. Tested on spoken clips: right in 2.9 and 5.6 seconds. New rule for both: "split **with** Ravi and Meera" includes the speaker; "between" lists everyone who shares.
4. ✅ **Share and paste:** a payment reader on the phone (`src/lib/payments/alert.ts`; the text never leaves it, and auto-capture will reuse it) refuses what only looks like a payment (offers, OTPs, bills due, upcoming debits, failures, requests), then reads the amount (never the balance), the direction, who was paid, the UPI ID, the reference and the account's last digits: 15 formats right, 11 traps refused. **Paste a payment message** on New expense fills it in; sharing a message to SplitIT from any app does the same (an in-app Android module, `modules/share-intent`), money received opens Settle up, and a shared screenshot or bill opens Scan.
5. ✅ **Scan a UPI QR, pay and split** (Scan, then "Pay with a UPI QR"): the camera reads the QR (`readUpiQr` in `src/lib/upi.ts`; a website, a Wi-Fi code or another currency is refused), you type the amount when the QR doesn't fix it, and your UPI app opens with the QR's own link (a shop's bank checks what it printed; a signed QR is never changed). SplitIT can't see the UPI app's answer, so it asks "did it go through?" before the expense opens, filled in.
6. ✅ **Reading on the phone:** with no signal, or the AI busy or used up for the day, the phone reads the bill itself: Google ML Kit inside the app (`modules/text-reader`, the Latin model bundled, about 4 MB), the bill's columns put back into printed rows by where each line sits on the photo (`src/lib/receiptRows.ts`), then the website's own parser. The rows matter: read as blocks, a bill whose total has no ₹ sign gave no total and no items; as rows, the right total and every item. Very likely why the website's on-device scan missed your bill, which still reads blocks.
7. **Payment auto-capture (Android):** first the two proofs (a week of masked alerts captured on your phone, and ₹1 UPI test payments between your own accounts), then everything in section 7: the allowlist, rule packs, merging duplicates, the review inbox, settle-up matching, the kill switch, and a test that no raw text leaves the phone. In parts:
   1. **The test week (code done 27 November):** Profile, Payment capture. It says what it reads before you agree, then takes you to Android's Notification access. A listener inside the app (`modules/payment-alerts`) drops every notification from an app not on the list (`src/capture/sources.ts`: UPI apps, banks' apps, SMS apps) before reading it, and keeps only alerts about money, never a code, in the app's own storage on the phone for 14 days. The screen shows that it's alive (and the battery fix when it goes quiet), what it read from each alert, a masked copy to share (`src/capture/mask.ts`: amounts stay; names, UPI IDs, account digits, references, phone numbers and balances hidden), and "turn off and delete". Nothing becomes an expense yet. **Your part:** turn it on, use your phone as usual for a week, make the ₹1 payments between your own accounts, then share the masked copy.
   2. **The inbox (code done 27 November, during the week):** one payment's alerts merged into one (`src/capture/payments.ts`: by UPI reference, else same amount, way, account and person within ten minutes); each payment once in "To review" on the Payment capture screen: **Split it** (New expense, filled in), **Tell them it's paid** when it is exactly what you owe someone (Pay, already paid, with the UPI reference), **Open Settle up** when someone who owes you paid you that, or **Ignore**; what you decided remembered on the phone. The test that no alert text leaves the phone (`tests/unit/mobileCapturePrivacy.test.ts`): capture's code never calls the server, kept alerts are read by one screen, Add and Pay get an amount, a title and a reference, and only the masked copy can be shared, by you.
   3. **Done 27 November:** a notification when a payment is noticed (one per payment, on/off on the screen), and "Paused by Android" with a Wake button when the phone stops the listener. **After the week, from your masked copy:** the reader tuned to your banks' and apps' wording (the 95% / 2% exit test), and rule packs as data (designed against the wording that actually changes).

### Phase 6: missing money features (started 27 November, during Phase 5's test week)

**Exit test:** the ledger's property tests hold for placeholders, several payers and currencies; existing groups' balances are unchanged by every migration; a placeholder claimed by a real person moves all their history to them.

**In steps** (each on the website and the phone, from the shared services; checked in Expo Go, then a build):

1. ✅ **Friends who aren't on SplitIT yet (placeholders):** add someone to a group by name only; they're in expenses and balances like anyone. Each placeholder gets a link of their own; whoever opens it and signs in becomes them, with all their history (expenses, splits, settlements). Its database columns went live through the Production database workflow.
2. ✅ **Several payers, and split by shares everywhere** (live 29 November): "Ravi paid ₹2,000 and I paid ₹1,000" in one expense, on the website and the phone; the website gained Percent and Shares. A TransactionPayer row per part (none for one payer, so every older expense is untouched: the live balances' fingerprint was identical before and after the migration), one balance rule for both (`src/lib/payers.ts`), 5,000 random groups in the property test, and edits that can change who paid.
    - ✅ **Add expense made simple** (29 November, from friends' testing: "too many options"): one "Who's in" list on the website and the phone. Tick who's in, type an amount for anyone and it stays, and the rest is shared equally among the others; a one-tap fix when money is left over. Percent, Shares (and Method on the website) sit under "More options". One shared rule (`src/lib/splitModel.ts`), property-tested against the server's own split rules; no database change.
    - ✅ **Updates without the Play Store** (29 November): code reaches installed apps over the air (EAS Update, project @sayandip-sjs-team/splitit, channel production; free plan), and a change to the native parts is built as an APK only when the runtime fingerprint changes, published as a GitHub release with `latest.json`, and offered in the app, which downloads it and opens Android's installer. Friends install by hand once more, then never again.
    - ✅ **A real signing key, brought forward from Phase 8** (29 November, at your request): release APKs are signed with SplitIT's own key (RSA 4096, valid to 2054) instead of React Native's public debug key, through a config plugin (`apps/mobile/plugins/withReleaseSigning.js`); CI refuses to build a release without it and checks the APK's certificate (SHA-256 `00:FD:6F:…:72:A8`) before publishing. The key lives in two GitHub secrets and in one private folder on your laptop, to be backed up by you. Changing keys meant one uninstall per phone.
3. ✅ **A personal bucket** (live 1 December): payments that are only yours, kept apart from groups and every balance, seen by no one else. A `PersonalExpense` table (additive migration, applied by your approval; the live balances' fingerprint was identical before and after), one service for both (`src/lib/services/personal.ts`), saves safe to repeat by key or by a captured payment's UPI reference; in your data export, deleted with the account. Phone: Personal as the first choice of group on Add expense, a Personal screen (from Groups), Insights as All / Groups / Personal, and Personal on a captured payment in one tap; saved on the phone first, like everything else. Website: Personal in the composer's group picker, a Personal page with change and delete, and a Personal chip in Insights.
4. ✅ **Recurring expenses** (7 December): rent, Wi-Fi and subscriptions added on their day. Repeat (weekly, monthly, yearly) on a new expense, on the website and the phone, added again as that one was paid and split; a group's is added as whoever set it up, and pauses itself, saying why, if someone in it leaves the group (it resumes shared equally). Suggestions from your own spending: the same name and amount a week, a month or a year apart ("Netflix, ₹649, seen 3 times"), taken up in one tap. A `RecurringExpense` table (one additive migration with the website notifications' table); days counted in India time, months from the first day so a 31st comes back after a short month (`src/lib/recurring.ts`, property-tested); each day added once however many runs overlap (a conditional advance and a key per occurrence). Added by a daily Vercel cron at 06:00 IST, and caught up whenever the list or the phone's sync is read. Website: `/recurring` (total a month, suggestions, pause, resume, a new amount that keeps everyone's share in proportion, delete). Phone: Repeat on Add, a Recurring screen from Groups and Personal; pushes "🔁 Rent added" open it.
    - ✅ **The iPhone, without an App Store build** (7 December, after you moved to an iPhone): the website installed from Safari's Share menu (Add to Home Screen) is the iPhone app for now. Its pay sheet shows GPay, PhonePe and Paytm buttons on Apple devices, where `upi://` opens nothing, and it gets notifications: Web Push (RFC 8291 encryption and VAPID on Node's own crypto, checked against the RFC's worked example), turned on from Settings with a tap (iOS 16.4 and later, home-screen app only), sent alongside the phone pushes, and cleared by signing out everywhere or deleting the account. Phase 8's native iPhone build waits for an Apple membership.
5. ~~Reminders that work in India: scheduled reminders, and a WhatsApp card with your UPI QR.~~ Skipped (8 December): Settle's Remind already sends a push, a notification and a chat message.
6. ~~Comments on an expense, its edit history, and undo.~~ Skipped (8 December).
7. ~~Trip budget and daily burn.~~ Skipped (8 December).
8. ~~Other currencies, with the rate kept on each expense.~~ Skipped (8 December).
9. ~~Import from Splitwise (its CSV export).~~ Skipped (8 December).
10. ~~App lock with fingerprint or face, hide amounts, and a blurred app switcher.~~ Skipped (8 December).
11. ~~The Balance Journey as a PDF on the phone.~~ Skipped (8 December): the website's Print already saves a PDF, and the website is the iPhone app.
12. **The Balance Journey made clear** (instead of 11, on the website and the phone, no database change): it opens on **Since square**, the steps that add up exactly to what you owe now (if you're square now, the stretch that ended in settling); every expense says how its change was worked out ("Ravi paid ₹1,200 · your share ₹300"); the graph is green while you're owed and red while you owe, with "All square" on the zero line and dates at its ends; and the website gets the same graph above its list. All time, 30 days and 7 days stay as choices. A 7-day default was weighed and turned down: a debt from three weeks ago still counts, and a quiet group would open empty. **Done 8 December:** the rules are shared (src/lib/journey.ts), the server sends each change's sum and the chart's line (`dateRange=square`, `series`), and the phone gets it over the air. The line uses each look's own money colours, as you asked for money on 3 November: green and red on Static, the bright accent and a dimmer white on Liquid.

### The old plan's Phase 3: core loop (now part of Phase 4)

- Sign-in, onboarding, groups and trips, add expense, settle-up with UPI, approvals, feed, chat, notifications, search, contacts, invites with deep links, offline, the Dial and Deck with classic fallback. Web pages rebuilt in the same slices.
- **Exit test:**
  - 20 or more Maestro flows on your phone; Playwright updated and green; CSP still enforced.
  - Pretend trip: add 30 expenses in airplane mode, reconnect, and the phone, web and server agree to the paisa.
- **Your part:** run a real expense week with someone on it.

### The old plan's Phase 4: auto-capture and smart input (now Phase 5)

- **First, the two proofs moved here from the old Phase 0:** a tiny capture app on your phone for a week, which masks each alert before storing it, and ₹1 UPI test payments between your own accounts. Their answers shape the rest of this phase. Please don't paste raw bank messages into chat.
- Everything in section 7, plus QR pay-and-split, share target, ML Kit OCR, native voice, clipboard.
- **Exit test, against a corpus built from your masked real alerts plus public bank formats:**
  - At least 95% correct amounts, at most 2% false captures (starting targets, refined by the capture proof).
  - Each payment shows once.
  - A test proves no raw text leaves the phone.
  - Kill switch works; no battery or wake-lock flags over a week.

### The old plan's Phase 5: missing money features (now Phase 6)

- The Phase 5 rows in section 8.
- **Exit test:** property tests cover multi-payer, placeholders and currency; existing data audits unchanged; a placeholder claim moves history correctly.

### Phase 7: the delight layer

- Real-time 3D on capable phones and fallbacks elsewhere; full transition set; XP, streaks, quests, stickers, skins; trip recap; widget and tile.
- On the website too, since the website is the iPhone app for now (the widget and the quick tile are Android only).
- **Exit test:** budgets hold on the low tier; every effect has a Static (and reduced-motion) version; server tests show XP can't be farmed by adding and deleting expenses.

**In steps** (planned and approved 8 December; each on the website and the phone unless it says otherwise):

1. ✅ **Moments and transitions** (no database change, over the air): one small set of moments, celebrated in proportion so the rare ones stay special. *Done*: the plain pill and its check. *Money* (an expense added, a payment recorded): a small coin turns over from ₹ to ✓ and you feel a success tap. *Square* (a settlement that closes everything between you and someone): the coin turns, a ring of sparks bursts once, a double tap. The burst's shape and the timings are shared, so both apps move alike. Static shows a flat medallion; Reduce Motion shows the ✓ at once. Haptics reach the iPhone's home-screen app for the first time (iOS 18 and later).
    - The coin is the logo's own: gold rim and rupee on the palette's face, turning over to a tick on the accent. Its paths and gold now live in `src/lib/brand.ts`, so the website's logo, its moments and the phone's moments draw the same coin; the moments' rules (`settlementMoment`, the spark ring, the timings) are in `src/lib/moments.ts`.
    - Money: an expense or a personal expense added (by hand, or from a payment the phone noticed), a payment marked as paid or sent for approval. Square: a payment approved or cash taken that clears what that person owed you in the group (a part payment stays money), and, in the demo, paying a debt off.
    - The website's page entrance takes 360 ms instead of 520, about the phone's screen fade; the phone keeps its fade (a slide would move the glass out of line).
    - Still to try by you: the iPhone's haptics, which no browser here can feel.
    - Alongside (your ask, 8 December): Repeat on Add expense moves under "More options" on both, since most expenses happen once. The button names what it holds ("More options: repeat" for Personal; in a group "percent, shares, repeat" on the phone and "More: method, percent, shares, repeat" on the website, which fits one line on a phone); a voice entry no longer folds it shut, so a Repeat you chose is never hidden. "Add a repeating expense" on Recurring opens it with More options open and Monthly chosen. In passing: the website stopped showing "₹X each · N people" under a personal expense's amount.
2. **Trip recap** (no database change): when a trip ends, or any time from the trip, a story of it (days, total, your share, top categories, the biggest bill, who paid most often, how fast it was settled) and one portrait picture to share, drawn on the server, with "hide amounts". The iPhone shares it from the Share sheet; Android's picture share comes with step 5's APK. **Built 12 December:**
    - Where: "Trip recap" on a group's page, under Your balance journey (website), and "Recap" beside How you got here (phone). With several trips, chips choose one. It turns "Ready" when the trip's last day has passed or everyone is square: there is no End trip button.
    - The story: seven pages at your own pace (swipe, arrow keys, Back and Next; it never moves on by itself), one fact a page. The rules and the words are one file for both (`src/lib/recap.ts`); the phone works it out from its own copy, so it opens at once and offline, and a database test checks the two agree to the paisa.
    - The picture: 1080 × 1440, drawn by the server in your palette, with the gold coin and the trip's own symbol. Your share is left off it, since others see it, and people go by first names. "Hide amounts" leaves every sum out, not just out of sight: the server never draws them. A name in a script our font lacks becomes "Our trip", the category or "A friend", so no text is ever sent to Google for a font.
    - On the iPhone, Share picture opens the Share sheet; where a browser can't share a file it saves the picture instead. The Android app shares the same picture since step 5's APK, and the words as a message in the demo or with no connection.
    - The sync now says which trip an expense is in, the trips' dates and when a payment was confirmed (additions only: older apps ignore them, and an app holding an older copy tells the whole group as one trip).
    - In passing: in Static, the website's switches (the group's tabs, the journey's periods) show the chosen one as a raised pill, as the phone's do; it was only slightly darker text.
    - Still to try by you: sharing the picture from your iPhone, which no browser here can do.
3. **Good habits, counted on the server** (one additive database change, approved by you in the Production database workflow): points only for what helps everyone: settling up, settling quickly, logging an expense on its day, adding a receipt, a friend joining from your invite. Each award is tied once to what earned it, deleting that takes it back, and there are daily caps, so adding and deleting expenses earns nothing. A weekly streak (weeks with nothing overdue), never a daily one. **Built 13 December:**
    - Where: "Good habits", in the account menu, Settings and search on the website, and in Profile on the phone. It shows your points, your weekly streak, what you have to pay back and by when, how points work, and what earned each one. Only you see it, it sends no notifications, and a switch at the end turns it off.
    - Points: paying back within a week 15, later 10, a friend joining by your invite 20, a receipt 3, a shared expense added on its day 2. Each day counts at most three payments, three expenses, three receipts and five friends. The rules and words are in `src/lib/habits.ts`, for both apps.
    - Nothing is stored but the facts: the points and the streak are worked out from the records each time (`src/lib/habitCount.ts`), so deleting what earned a point takes it back by itself. What you owe is replayed group by group, the oldest first; a payment earns only by finishing something you owed, once your friend confirms it, and from the day you paid. Paying in parts, paying what was never owed, a friend who isn't on SplitIT, a repeat added by itself and a group made and deleted within a week all earn nothing.
    - Overdue means owed for more than 14 days. A week counts when you shared money and nothing was overdue; a quiet week neither adds nor breaks.
    - The database change: who added an expense, when a payment was paid, whose invite brought someone, and the switch. Past expenses and payments are filled in from the audit log, so history counts too; past invites were never recorded, so friends count from now on.
    - Invite links now end in `?by=` and your membership of that group, which says who sent them only to the server. An old link, or a code typed by hand, joins just the same.
    - A friend with no account keeps the invite all the way (13 December): through the top bar's Sign up and Log in, and through the email that confirms their address, even opened in another browser. The rule is `src/lib/returnTo.ts`; an email carries an invite and nothing else.
    - In passing: the website's buttons no longer cut the tails off g, p and y.
4. **Your progress:** level, weekly streak, three small quests a month and badges. Badges are medallions drawn in code like the coin (the Rive stickers are dropped: a new native library would grow the 77 MB APK that Phase 8 shrinks). The skins are coin finishes you unlock (Gold, Rose gold, Black and gold, Pearl), in both looks; reaching a level turns the coin to show its new finish, the one new 3D moment. Private by default; you may show your badges in your groups; never a ranking of who owes; one switch turns it all off. **Built 13 December** (no database change beyond step 3's, over the air):
    - Where: Good habits became "Your progress", in the same places (its address is still `/habits`). Two tabs: Progress (quests, what to pay back, badges, finishes) and Points (how points work, what earned each one).
    - Levels: ten, from your points: 25, 60, 120, 200, 320, 480, 700, 1,000 and 1,400 begin levels 2 to 10. A level can go down if you delete what earned its points; a finish you already wear stays yours.
    - Quests: three a month, the same for everyone, in four sets that take turns from December 2026. Each earns 10 points. Every one is something anybody can do whatever they owe: adding on the day, keeping receipts, weeks with nothing overdue. The rules and words are in `src/lib/progress.ts`, for both apps.
    - Badges: nine, gold-rimmed medals with the palette's face, and a ring that fills until each is earned. Off by default, "Show my badges in my groups" puts them under your name in each group's Members, names only: never your points, level or streak.
    - Finishes: Gold at level 2, Rose gold at 4, Black and gold at 6, Pearl at 8 (`src/lib/finishes.ts`). Home's coin, the level coin and the toast's coin all wear the one you choose, on every device; the logo and the shared recap picture keep their own gold. A new level turns the coin over once to show its new finish, with a ring of sparks; you wear it only when you choose "Use it".
    - Nothing new is stored but your choices (off, finish, show badges, the last level you saw), in the column step 3 added. Levels, quests and badges are counted from the records each time (`src/lib/progressCount.ts`), so adding and deleting earns nothing here either. The server refuses a finish your level hasn't opened.
    - Off means off: nothing is counted, the coin is the classic one, and nobody sees your badges. Turning it on brings everything back.
    - In passing: the website's glass panels no longer show square corners for a moment as they scroll into view.
    - Still to try by you: the coin on your iPhone, and on a friend's Android.
5. **Android widget and quick tile** (one APK, for friends on Android): a home-screen widget with your balance (it can be hidden) and Add expense, and a Quick Settings tile that opens Add expense, written in Kotlin inside the app with no new library; this APK also carries step 2's picture share. The iPhone can't have it: home-screen web apps get no widgets. **Built 13 December** (no database change; a new APK, which the app offers to friends by itself):
    - The widget is Home's card: "You are owed" or "You owe", the amount, when it was last checked, and Add expense, in the colours you chose. Tapping the card opens SplitIT. It can be resized, from one row up. The code is `apps/mobile/modules/home-widget`; its words are written by the app (`src/widget/snapshot.ts`), so they change over the air.
    - The eye on the widget hides the amount without opening the app; Profile, Widget and tile does the same. Hidden, the amount isn't given to the home screen at all. Signing out clears it at once, and the demo never shows its made-up money there.
    - It's brought up to date whenever SplitIT is open, not behind your back: a friend's new bill shows on it the next time you open the app. Checking in the background would cost battery and data, and can come later if friends ask for it.
    - The tile opens a new expense from the top of any app. It shows no balance, and a locked phone asks to be unlocked first.
    - Profile, Widget and tile shows the widget as it will look, and adds both: with one tap where the phone allows it (the widget from Android 8, the tile from Android 13), and in words where it doesn't.
    - A trip's recap is now shared as the picture, drawn by the server from the same code as the website's (`src/lib/services/recapPicture.ts`), in your colours, with or without amounts.
    - In passing: the masked copy Payment capture shares now hides your own name word by word; before, a first name on its own ("Dear Asha") could get through.
    - Still to try on a friend's Android: adding both, the eye, resizing, and sharing a recap to WhatsApp.
6. **Proof:** the exit test, with server tests that points can't be farmed, a check that every effect has its Static and still versions, frame time on a real Android phone over USB, and Sonar at 80% or more on new code. **Done in part, 18 December** (no database change, over the air):
    - Points can't be farmed: besides adding and deleting, the server tests now try six adds sent at the same moment, the same add sent again after a lost answer, expenses said to have happened on other days, an expense made bigger and smaller between payments, money sent round in a circle, an expense deleted before its group is tidied away, and a level's coin turn asked for early. None earns anything extra (`tests/database/habits.test.ts`).
    - Every effect has its Static and still versions, checked by reading the code (`tests/unit/effectVariants.test.ts`), so a new animation is checked the day it's written. Still: on the website, reduced motion stops every CSS animation, framer's moving parts and every frame-by-frame animation; on the phone, everything that moves asks first. Static: glass and 3D turn flat, and only work under way may loop (spinners, shimmers, listening, "Drawing…").
    - Found and fixed by that check: five decorations still moved in Static. On the website, the "all settled" coin and the welcome page's floating money and orbit; on the phone, the empty-page icon and the settle map's flowing dashes. They rest in Static now; Liquid is unchanged.
    - In passing: a test of the weekly streak expected two dates to fall in one week, which depends on the weekday it runs on; it now works the weeks out.
    - Still to measure (postponed by you, 18 December): frame time on a real Android phone over USB (one script, a few minutes, once a phone is plugged in), and the website on your iPhone in the glass lab (splitsj.vercel.app/glass-lab: tap the speed pill, Run speed test, on Auto and then on Low).

### Phase 8: hardening

**The order, agreed 18 December:** 1 security updates, 2 privacy pages, 3 a smaller Android app, 4 website error reports, 5 accessibility, 6 failure drills, 7 two weeks of real use (with the postponed frame-time measuring).

1. **Security updates. Built 18 December** (no database change; over the air, the app's native parts are unchanged):
    - The website's libraries have no known problem left (22 flagged before). Only `nodemailer`, which sends the emails, runs on the live site; the rest are tools that build and test. Prisma 6's command-line tool keeps two helpers at fixed versions through `overrides` until Prisma 7.
    - The phone app's are down from 21 to 4, all one CSS helper (`css-what`, through `react-native-svg`) that the app never loads. Its fix doesn't fit the version `react-native-svg` uses.
    - Found by the review and fixed: the phone's own sign-in addresses had the general limit (120 a minute) instead of the sign-in one (10 a minute for each phone, 240 for a network, and counted even while the shared limiter is down).
    - Found and fixed: payment capture stayed on after signing out, and what it kept stayed on the phone for the next person to sign in. Signing out now turns it off and deletes it, and the sign-out sheet says so when it's on.
    - Read and found sound: the sign-in is in the phone's secure storage and left out of Android's backup, as are groups, spending and captured payments; access tokens last 15 minutes; a refresh token works once, is kept by the server only as a hash, and a copied one ends the session; sign-in with Google and GitHub uses PKCE and returns only to the app; other apps can open SplitIT and share to it, and reach nothing else in it without Android's own permission.
    - npm now always uses https with certificate checks in both projects, whatever the laptop's own settings say.

2. **Privacy pages. Built 20 December** (no database change; over the air):
    - Four public pages, open without an account: [Privacy](https://splitsj.vercel.app/privacy), [Terms](https://splitsj.vercel.app/terms), [Contact](https://splitsj.vercel.app/contact) and [Delete account](https://splitsj.vercel.app/delete-account). The phone app opens the same pages. The owner's name, email, reply time (30 days) and the least age (18) are in one file, `src/lib/legal.ts`.
    - Written from the code, not from a template, and to the text of India's DPDP Rules 2025 (rules 3, 9 and 14): what is kept and why, who else handles it, how to withdraw, download, delete, name someone to act for you, and complain.
    - Found while listing the data, and fixed. Deleting an account left recurring expenses and emailed codes behind, and the person's name in the activity log. The download left out recurring expenses, messages, assistant chats, phones, invitations and the activity log.
    - Assistant chats are no longer saved: nothing ever read them back. Older ones are in the download, and go with the account.
    - Scan, voice and the assistant now say that they send what you give them to Google. Its terms let it use what free-plan keys send to improve its products, and let people read it.
    - The welcome page no longer claims SMS access, edge networking or row-level security, none of which SplitIT has.
    - A test reads the database's own list of tables and fails when a new one about a person is missing from the deletion or the download (`tests/unit/personalData.test.ts`).
    - **To settle before 13 May 2027**, when these rules apply: rule 8(3) asks for personal data and logs to be kept for at least a year, even after an account is deleted, while SplitIT erases at once; the notice for people who already have accounts; and a stored record of each person's consent, which SplitIT doesn't keep. Have a lawyer read the pages then.

3. **A smaller Android app. Built 21 December** (no database change; a new APK, offered in the app):
    - **The download: 77.2 MB → 36.6 MB.** 55 MB of it was native code stored unpacked inside the APK. It is packed now, and the phone unpacks it once, at install. The cost: the app takes more room on the phone, 104 MB measured on an emulator against 90 for build 79, because the unpacked code sits beside the packed APK. (The Play Store packs downloads itself, so a Play build would turn this off.)
    - **The JavaScript: 8.9 MB → 6.5 MB**, and every over-the-air update with it. It held all 2,000 Lucide icons for the 76 the app shows (1.9 MB), all 14 font files for 5, Sentry's browser replay and feedback form and its server code, and zod's error messages in 60 languages. Icons now come one by one through `src/ui/icons.ts`, and lint refuses the short way. Found on the way: Sentry's own rule for leaving its parts out of a phone app looks for forward slashes, so on Windows it left out half, and the app crashed as it opened. `leftOut.js` holds the rule now, tested with both kinds of path.
    - Also gone: pictures and texts nothing uses (mostly from Google's libraries), their translations into 80 languages (the app is in English), and support for moving GIFs and for WebP on Android versions older than the app runs on. Both scanners, Google's text reader and QR reader, stay inside the app, so a bill can still be read with no signal the first time.
    - **Checks before a build is published:** `scripts/checkApk.mjs` holds the APK under 40 MB and the JavaScript under 7.5 MB, and stops a build that has lost any of its 40 pictures and fonts. Then `scripts/tryApk.sh` opens it on an Android 14 emulator on GitHub's machines, taps into the demo and checks eight screens, keeping a picture of each. A build that doesn't open is never offered.
    - **Found on the emulator:** build 79 crashes there ("couldn't find libreactnative.so"), because an emulator that translates ARM code can't load code stored unpacked in the APK. Phones load it normally, so build 79 itself is fine. For the same reason, updating from build 79 to this one couldn't be tried there.
    - Not tried: a real phone. The emulator is Android 14 on Intel, translating ARM.
    - Trial builds: run the APK workflow by hand with **publish** off. Nobody is offered the result.

4. **Error reports for the website and the server. Built 22 December** (no database change; nothing new in the app). Until now an error on the site was a line in Vercel's logs, which the free plan soon drops. Now it is reported to Sentry's free plan, which emails about a new one. This covers the server's side of the phone app too.
    - **What is reported:** every error a route catches and logs (nearly all of them: 160 places), whatever nothing caught, any request that answered 500 without saying why, and any page that breaks in the browser. Each names the source file and line, the route or kind of page, and the version.
    - **What is not:** no name, account, IP address, request body, link query or cookie. Error messages can quote data, so emails, UPI IDs, phone numbers, amounts, ids and tokens are taken out, and from a database error everything but the call and the reason. The tests hold real examples. The privacy page says so.
    - **Pages tell SplitIT's own server** (`/api/error-report`), which cleans the report again and passes it on. So a visitor's browser never contacts Sentry, the Content-Security-Policy stays as it was, and ad blockers don't matter. It adds about 2 KB to a page.
    - **Without Sentry's own library** (`src/lib/errorReports`, about 450 lines): it doesn't see errors that routes catch, brings a second tracing setup beside the request log's (the clash noted in Phase 3), and sends IP addresses, bodies and queries unless told not to.
    - **The free plan's 5,000 a month are protected:** the same error goes once in ten minutes with a count, at most 20 an hour from one server process, and 5 from one page.
    - **Source maps** are public for the pages, as the source on GitHub is, and Sentry reads them from the site: no upload and no new secret. The server's go with its functions, without their copies of the source (7 MB instead of 34; `scripts/lib/serverMaps.mjs`).
    - **The browser tests** now fail when any page sends an error report, even if the flow got through.
    - **Connected 23 December:** the reports go to the Sentry project `splitit-web`, and a real server error and a real page error from the live site arrived with the right file and line and nothing personal. Sentry's one free outage check opens `/api/health/live` every minute and reports the site as down after three failures in a row. It uses neither the database nor the request limiter.
    - Not covered: a function Vercel stops for running too long. No code of ours runs then.
    - Found by the test: a join link with an invisible null character in it answered 500 (the database refuses the character). Fixed in step 5: such an address gets 400 before anything reads it.
5. **Accessibility. Built 23 and 24 December** (no database change; over the air, the app's native parts are unchanged):
    - **Screen readers, on both:** every page and screen says what it is (each web page has its own title, and one main heading), every control has a name, headings are marked, and a ticked box says it's ticked. Cards no longer hide their amounts from a screen reader, and the settle map reads out its payments. A toast, a new chat message and the amount being typed are read out by themselves.
    - **Panels take the keyboard, keep it, and give it back** to the button that opened them, on the website; on the phone, what's behind an open sheet is hidden from the screen reader and its title is read first.
    - **The keyboard on the website** reaches every control, nothing it lands on is hidden, and every field shows an outline while it's typed in. Four fields on New expense showed nothing before.
    - **Text at twice the size, on the phone:** in a list, the amount moves under the words instead of squeezing them to a few letters; choices side by side stack; buttons grow. Big titles and the tab bar's names grow less than the rest, or they wouldn't fit.
    - **Contrast:** in Static, every word is at least 4.5 to 1 against what's behind it, in light and dark and in all 30 colours. In Liquid the page moves: words that sit straight on it reach 4.5 to 1 on each colour it's made of, but its bright edge passing under small words can dip to about 3 to 1 for a moment. For the strongest contrast, use Static.
    - **Colour is never the only sign:** what you owe and are owed carry a word or a sign, and the spending ring's data is listed under it.
    - **A real bug, found this way:** the phone's voice sheet opened almost zero wide above the screen, so the microphone on New expense seemed to do nothing. It's a full sheet again, and waits for you to press start when a screen reader is on.
    - **Kept by tests:** `tests/e2e/10-accessibility.spec.ts` checks 23 pages in light and dark with axe, the panels and the fields; `tests/unit/mobileTokens.test.ts` measures the app's words in every colour.
    - Not tried: TalkBack on a real Android phone, VoiceOver on your iPhone, and recording by voice on a phone. The home-screen widget's own text wasn't changed.
6. **Failure drills. Built 24 December** (no database change; over the air, the app's native parts are unchanged). Each failure was caused on purpose, on made-up data, and what broke was fixed:
    - **An answer that gets lost no longer means a second copy.** The server could save something while its answer never arrived; sending it again then added it twice. Every expense, payment, chat message, new group and friend added by name now carries a key made on the phone or the page, and the server gives back the one it already has. Older app versions, which send no key, work as before.
    - **The app killed while sending:** what was waiting is still there when it opens again and is sent once. Signing out with something unsent says how much would be lost.
    - **An ended session:** the website goes to sign-in, and from there back to the same page. On the phone, a lost answer while the session is being renewed no longer signs you out.
    - **A Wi-Fi's own sign-in page** answers everything with a web page and calls it a success. Both now say the network is in the way: the website used to show "No groups yet" or an empty profile, and on the phone your changes wait until it's gone.
    - **A slow or silent network:** the website used to wait for ever. It now stops after 20 seconds (longer for a scan, the assistant and email) and offers to try again. A chat message that couldn't be sent stays in the box.
    - **The database down or silent:** a request gets its answer within about 10 seconds instead of hanging, and the site works again within 9 seconds of the database coming back. Pages still open and say what's wrong.
    - **Redis down:** the site carries on, a third of a second slower at most, and still limits requests from memory.
    - **A part of a page that couldn't be downloaded** (the bell, search, the assistant, a chart) is left out, instead of replacing the whole page with "Something went wrong". Being offline is no longer called "a newer version is available".
    - **Signing out with no connection** says you're still signed in, instead of looking as if it had worked.
    - **Kept by tests:** `tests/database/failureDrills.test.ts` runs the app's own client and outbox against the server's own routes through a network that fails in six ways; `tests/e2e/11-failures.spec.ts` does it in a browser; `tests/unit/webFetch.test.ts` refuses a page that asks the server without a time limit.
    - Not tried: any of it on a real phone, or against the live database. The Android app wasn't killed by hand; the drill rebuilds the app from what it had saved.

**Fixed between steps 2 and 3, 20 December,** after a bill failed to scan in a restaurant and the website kept distorting on an iPhone (no database change; over the air):

- **Why the bill failed.** "The AI is busy": a scan asked two Gemini models one after the other, and Google's queue for the second was full (measured that day: errors, or no answer for 60 seconds). Then "no rupee symbol": reading on the phone has no ₹ in its alphabet, so it came back as ¥, %, F, 7, 2 or 3; SplitIT took the ¥ for Japanese money and threw the total away.
- **Scanning now.** Four quick Gemini models, each with its own free allowance and its own queue: the next one starts after 6 seconds without an answer, or at once after an error, and the first reading that adds up wins; 25 seconds at most. If none can, the same photo is read on the phone by itself, on the website too. A bill is in rupees unless it plainly says otherwise. "Try again" keeps the photo, and so does typing the amount in by hand. Each person has 25 scans a day (10 before).
- Checked on five made-up Indian bills: the live AI read all five with every item and charge adding up, in 1.2 to 3.2 seconds; reading on the phone got four totals right, and none from a deliberately blurred photo.
- **Why the website distorted on an iPhone.** iOS zooms in when a text field under 16 px is tapped, and stays zoomed on every page after it; every field for a share's amount was 15 px, left out of an older fix. And iOS shrinks a page to fit anything that sticks out past the screen's edge.
- **The layout now.** Every text field is at least 16 px, a page can't be shrunk below its own size (zooming in still works), and long names and large amounts no longer run under their neighbours or get cut off. `tests/unit/textFields.test.ts` reads every field's size from the code, and `tests/e2e/09-phone-layout.spec.ts` measures every page and the main sheets at 320 and 393 px with long names and ₹9,87,654.32. It runs in Chromium: only a real iPhone proves Safari itself.
- **The welcome page** lost its made-up user numbers, its testimonials and the claim that the website works offline.

- **Security:** OWASP's mobile checklist as the review guide, token handling, dependency and secret scans.
- **Privacy:** what's left is under step 2 above: retention, a notice to existing accounts and consent records, for India's DPDP rules, whose main duties start on 13 May 2027.
- **Accessibility:** done in step 5, except trying TalkBack and VoiceOver on real phones.
- **Failure drills:** done in step 6, except on a real phone.
- **Moved here from the loose ends:** the APK's size (done in step 3: 36.6 MB), and error tracking for the website (done in step 4).
- **Also:** English text finalised for translation.
- **Exit test:** written reports with no high issues open; two weeks of real use with at least 99.5% crash-free sessions; memory under Play's lines.
- **Advice:** have a lawyer read the privacy text before real launch. I can draft it, but it isn't legal advice.

### Phase 9: iPhone

- **Until then (decided 7 December):** the website added to the home screen is the iPhone app, with notifications (Web Push) and GPay, PhonePe and Paytm buttons.
- Swift share extension, App Intents, Shortcuts recipe, widgets, Sign in with Apple, push.
- CI runs all flows on an iOS simulator. macOS runners are free while the repo stays public.
- **Exit test:** flow suite green on the simulator, with screenshots reviewed.
- **Can't be proven until you buy Apple's membership:** push on a real device, Sign in with Apple, TestFlight.

### Phase 10: launch kit and rehearsal

- Signed Android App Bundle from CI, with safe custody of the upload key.
- Store listing text, screenshots and video; Data Safety answers; capture disclosure and review demo video; `LAUNCH.md`.
- Production as code, with a brand-new list of secrets. Nothing from this repo's history or the current environment is reused.
- **Exit test:** the full runbook executed once on a throwaway free environment: export, import, audit, switch the app over. The release bundle installs on your phone. Every item is ticked except those needing payment.
- **Then I stop. The app is launch-ready.**

## 10. When you decide to launch

Allow about six weeks. Google's closed test can't be done in advance, because it needs the Play account.

| When | What |
|---|---|
| 6 weeks before | Pay for accounts, final name and trademark check, buy the domain |
| 5 weeks before | Create production, migrate data, verify with `ledger:audit` |
| 4 weeks before | Closed test starts: at least 12 people, opted in continuously for 14 days. This applies to personal Play accounts created after 13 November 2023 |
| 2 weeks before | Apply for production access. Google's review usually takes up to 7 days, and it checks how testers really used the app |
| Launch | Staged rollout at 5%, 20%, 50%, 100%, watching crash rate under 1.09% and ANR under 0.47% (Play's limits) |
| iPhone | Apple membership, TestFlight on a real iPhone, App Store review |

**Costs from that day (prices checked November 2026; check again then):**

| Item | Cost |
|---|---|
| Google Play | $25, once |
| Apple Developer | $99 a year |
| Vercel Pro in Mumbai | $20 a month |
| Supabase Pro in Mumbai (Postgres, file storage, 7-day backups) | $25 a month |
| Domain | About ₹1,000 a year (estimate) |
| AI calls | Pay per use, held by the existing daily limits |
| Firebase push, Sentry free plan | ₹0 |

That is about ₹4,000 a month for servers. This is the default, not a commitment: Neon has no India region, Fly.io has no India region, and Vercel's worker product (Daemons) is still in beta. Hobby is non-commercial only, so a free app with no ads could stay on it for a while, but its limits and the distance from India make it a poor base. We pick the host at launch with prices of the day.

**Ready doesn't stay ready.** Play raises its required Android version roughly yearly (API 36 is required now), and libraries move on. So a short freshness pass every three months keeps it launchable: Expo SDK, target API, dependencies, CI.

## 11. Risks

| Risk | Likelihood | Impact | What we do |
|---|---|---|---|
| Some apps or banks don't post usable alerts. HDFC, for one, announced no SMS for small UPI payments | High | Capture misses payments | Measured in Phase 0. The app never claims to catch everything; manual entry stays one tap away |
| Play pushes back on notification access | Unknown | Could delay launch | Disclosure, on-device processing, optional, kill switch, review video. Can only be tested at submission |
| UPI apps refuse link payments to personal IDs | Unknown | Settle-up flow changes | Measured in Phase 0. Fallback is QR plus copy ID, with capture confirming afterwards |
| 3D is too heavy on budget phones | Medium | Feels slow | Tiers; real-time 3D limited to a few moments |
| The glass costs too much on budget phones | Medium | Feels slow | Tiers and the governor; Calm keeps every screen usable; measured in Phase 1 |
| Gamification feels like shaming | Low | Trust damage | Rules in section 6 |
| Laptop overheats | High without care | Lost work | No emulator, no cluster, cloud builds, phone over USB |
| Name dispute later | High if unchanged | Rebrand under pressure | Decide before the logo in Phase 1 |
| One-person project, with usage limits | High | Delays | Small phases, everything recorded in the repo and memory |
| A secret leaks | Medium | Real data exposed | Fresh production secrets, gitleaks stays on, nothing from today's environment reused |

## 12. What I need from you

**For the first phone test (end of Phase 1):**
1. ✅ Given on 7 November. The `feat/app` branch rule is taken as agreed unless you say otherwise.
2. Your phones: a Samsung Galaxy S23 Ultra on Android 17 (read over USB, 13 November). A second, cheaper phone of another brand helps a lot, for the 60 fps test. Do you have an iPhone or a Mac?
3. Which UPI apps and banks you use, for the capture test.
4. Has the laptop's second fan been replaced? It changes how much can run locally.

**Settled since:**
5. **The name** is SplitIT (D-123). Splitit, an instalment-payments company, needs a proper check before any listing.

**Later, each with step-by-step directions when we get there:** a free Firebase project (Phase 2), and at least 12 testers (launch).

## 13. Sources

Checked on 3 November 2026.

- **Google Play:** [closed test requirement](https://support.google.com/googleplay/android-developer/answer/14151465), [target API](https://support.google.com/googleplay/android-developer/answer/11926878), [SMS permissions](https://support.google.com/googleplay/android-developer/answer/10208820), [User Data](https://support.google.com/googleplay/android-developer/answer/10144311), [sensitive permissions](https://support.google.com/googleplay/android-developer/answer/16558241), [Android vitals](https://developer.android.com/topic/performance/vitals).
- **Android:** [Android 15 OTP redaction](https://www.androidauthority.com/android-15-sensitive-notifications-3416414), [AOSP change](https://gerrit.omnirom.org/plugins/gitiles/android_frameworks_base/+/9752502c0e863c613e22690a3969ede161f7814e%5E%21).
- **Apple:** [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/), [Shortcuts message trigger](https://support.apple.com/guide/shortcuts/apdd711f9dff/ios).
- **Stack:** [Expo changelog](https://expo.dev/changelog), [Expo SDK 58](https://expo.dev/changelog/sdk-58), [Expo pricing](https://expo.dev/pricing), [react-native-filament](https://npmjs.com/package/react-native-filament).
- **Hosting:** [Vercel fair use](https://vercel.com/docs/limits/fair-use-guidelines), [Vercel regions](https://vercel.com/docs/regions), [Vercel Daemons](https://vercel.com/kb/guide/vercel-daemons), [Neon regions](https://neon.com/docs/introduction/regions), [Neon pricing](https://neon.com/pricing), [Supabase pricing](https://supabase.com/pricing), [Supabase regions](https://supabase.com/docs/guides/platform/regions), [Fly.io regions](https://docs.fly.io/reference/regions).
- **India:** [DPDP Rules notified (Bar and Bench)](https://www.barandbench.com/amp/story/view-point/meity-notifies-final-digital-personal-data-protection-rules-2025), a law-firm summary rather than the gazette; [HDFC SMS change (Business Standard)](https://www.business-standard.com/amp/finance/personal-finance/hdfc-bank-to-stop-sms-alerts-for-upi-payments-up-to-rs-100-check-details-124052901252_1.html); [UPI Collect phase-out (PayU)](https://docs.payu.in/docs/upi-collect-disablement-information); [link payments to personal IDs (a developer's write-up, unofficial)](https://dev.to/srvmhptr/how-upi-deep-links-work-upipay-build-a-payment-link-and-qr-code-without-a-payment-gateway-g8m).
- **Market and names:** [Figma trends](https://www.figma.com/resource-library/web-design-trends/), [Splitwise free plan limits (a competitor's blog, treat with care)](https://getfinny.app/blog/splitwise-pricing-2026), [SplitIT on the App Store](https://apps.apple.com/in/app/splitx-bill-expense-split/id6746949423), [Play search for "splitx"](https://play.google.com/store/search?q=splitx&c=apps&hl=en_IN&gl=IN).
