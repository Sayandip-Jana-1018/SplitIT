<div align="center">

# 💸 SplitIT

### Split expenses with friends, on the web and on your phone.

*Mobile-first, in Liquid Glass. 16 colours, 5 kinds of glass, dark and light.*

[![CI](https://github.com/Sayandip-Jana-1018/SplitX/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Sayandip-Jana-1018/SplitX/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Sayandip-Jana-1018/SplitX/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/Sayandip-Jana-1018/SplitX/actions/workflows/codeql.yml)
[![Quality gate](https://sonarcloud.io/api/project_badges/measure?project=Sayandip-Jana-1018_SplitX&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=Sayandip-Jana-1018_SplitX)
[![Vercel](https://img.shields.io/github/deployments/Sayandip-Jana-1018/SplitX/Production?label=vercel&logo=vercel)](https://splitsj.vercel.app)
[![Production checks](https://github.com/Sayandip-Jana-1018/SplitX/actions/workflows/uptime.yml/badge.svg?branch=main)](https://github.com/Sayandip-Jana-1018/SplitX/actions/workflows/uptime.yml)

[**🌐 Live app**](https://splitsj.vercel.app) &nbsp;·&nbsp; [**📱 Phone app roadmap**](docs/mobile/ROADMAP.md) &nbsp;·&nbsp; [**🧭 Every decision**](docs/DECISIONS.md)

<br/>

<table>
  <tr>
    <td><img src="public/screenshots/landing-amethyst.webp" alt="The landing page in Amethyst, its coin split into shares" width="180" /></td>
    <td><img src="public/screenshots/home-emerald.webp" alt="Home in Emerald, the balance on a turning 3D coin" width="180" /></td>
    <td><img src="public/screenshots/home-rose.webp" alt="Home in Quantum Rose, light mode" width="180" /></td>
    <td><img src="public/screenshots/settle-ocean.webp" alt="Settle up in Ocean Breeze, with the money flow map" width="180" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Landing · Amethyst</sub></td>
    <td align="center"><sub>Home · Emerald</sub></td>
    <td align="center"><sub>Home · Quantum Rose</sub></td>
    <td align="center"><sub>Settle up · Ocean Breeze</sub></td>
  </tr>
  <tr>
    <td><img src="public/screenshots/group-amber.webp" alt="A group in Amber" width="180" /></td>
    <td><img src="public/screenshots/add-cherry.webp" alt="Adding an expense in Cherry Blossom" width="180" /></td>
    <td><img src="public/screenshots/scan-perpetuity.webp" alt="Scanning a bill in Perpetuity" width="180" /></td>
    <td><img src="public/screenshots/groups-lime.webp" alt="Groups in Lime Fusion, light mode" width="180" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Group · Amber</sub></td>
    <td align="center"><sub>Add expense · Cherry Blossom</sub></td>
    <td align="center"><sub>Scan a bill · Perpetuity</sub></td>
    <td align="center"><sub>Groups · Lime Fusion</sub></td>
  </tr>
</table>

Install it from your browser today. Play Store and App Store apps are on the way.

</div>

---

## 📑 Contents

1. [What SplitIT is](#-what-splitit-is)
2. [Features](#-features)
3. [The settlement engine](#-the-settlement-engine)
4. [Tech stack](#-tech-stack)
5. [Run it](#-run-it)
6. [Where things are](#-where-things-are)
7. [How it began](#-how-it-began)

---

## ✨ What SplitIT is

**A mobile-first expense-splitting app**, designed for your phone and installable from the browser
today, with Play Store and App Store apps [on the way](docs/mobile/ROADMAP.md). You record who paid
for what in groups and trips, and it settles everyone up in the fewest payments, with UPI links.

Its Liquid Glass design is drawn by a WebGL engine of its own, with coins that turn and split.
It is live on Vercel for real users.

**A phone app** (`apps/mobile`, Expo and React Native) uses the same accounts and data through
`/api/v1`. It works offline, sends what you changed once it is back online, and draws its glass with Skia.

> 📘 Every decision, what was rejected, and the measurement behind each claim is in
> **[docs/DECISIONS.md](docs/DECISIONS.md)**: 126 decisions, with the open problems at the end.

---

## 🚀 Features

| | Feature | Details |
|:-:|---|---|
| 👥 | **Groups and trips** | Expenses split equally, by percentage, by custom amounts, or item by item from a scanned receipt. |
| 🤝 | **Settle up** | The fewest payments, with UPI links, and a per-group Balance Journey that explains every change. |
| 🤖 | **AI, optional** | A Gemini chat assistant that answers from the ledger, and voice entry of expenses. |
| 🧾 | **Receipts** | Itemised by AI (Gemini), or read on the device (Tesseract) when the AI can't. Stored in Supabase Storage, uploaded with signed URLs. |
| 🔐 | **Accounts** | Email and password, Google, or GitHub. Rate limits are per device, under a ceiling per network, so a classroom behind one address isn't refused as one person ([D-045](docs/DECISIONS.md), [D-076](docs/DECISIONS.md)). |
| 📲 | **Everywhere** | Installable as a PWA, in solid colours and blends, light and dark, built for phones first. |

---

## 🧮 The settlement engine

```mermaid
flowchart TB
    bal["Each member's net balance"] --> opp["1. Exact opposites pay each other"]
    opp --> small{"16 people or fewer left?"}
    small -->|yes| dp["2. Dynamic programming over subsets:<br/>provably the fewest payments"]
    small -->|no| trip["3. Triples that cancel,<br/>then largest first"]
    dp --> keep["4. Keep the classic plan,<br/>unless it needs more payments"]
    trip --> keep
    keep --> plan["The settle-up plan"]

    classDef step fill:#eaf1ff,stroke:#3b6fd8,color:#0f2a5c
    classDef out fill:#e8f7ef,stroke:#1f9d63,color:#0b3a24
    class bal,opp,small,dp,trip,keep step
    class plan out
```

A group of *k* people whose balances add up to zero settles in *k − 1* payments, so the fewest
payments means the most such sets.

| Simulated 2,000-person event | Payments |
|---|--:|
| Repaying each expense directly | 23,602 |
| One set for everyone (*k − 1*) | 1,999 |
| **SplitIT's plan** | **1,818** |

<sub>Source: [D-023](docs/DECISIONS.md).</sub>

---

## 🛠️ Tech stack

| Layer | Built with |
|---|---|
| **Website** | Next.js 16, NextAuth v5, a WebGL Liquid Glass engine |
| **Phone app** | Expo, React Native, Skia |
| **Data** | Prisma on Neon Postgres |
| **Rate limits** | Upstash Redis |
| **Photos** | Supabase Storage |
| **Hosting** | Vercel |
| **Quality** | CI on every push: types, lint, unit tests, a real Postgres and Redis, browser tests on a production build, a secret scan, CodeQL and SonarQube Cloud. The live site is checked every 15 minutes. |

---

## ▶️ Run it

### The app, locally

> Requires **Node 24**.

```bash
npm ci
cp .env.example .env      # then fill in .env
docker compose up -d postgres redis
npm run dev
```

### Tests

| Command | What it runs |
|---|---|
| `npm test` | Unit and property tests |
| `npm run test:integration` | Against a real Redis |
| `npm run test:db` | Against a real Postgres |
| `npx playwright test` | Browser tests, against a running production build (CI's e2e job) |

### The phone app

```bash
cd apps/mobile
npm ci
npm run phone
```

Its APK is built by the **app-apk** workflow on every push to `feat/app`.

---

## 🗂️ Where things are

| Path | What |
|---|---|
| `src/` | The website: pages, API routes (`/api/v1` is the phone app's), and `src/lib` (the settlement planner, services, rate limiting) |
| `apps/mobile/` | The phone app (Expo, React Native, Skia) |
| `prisma/` | The database schema and its migrations |
| `tests/` | Unit, integration, database and browser tests |
| `scripts/` | The production checks, the database migration and its restore drill, the ledger audit |
| `docs/` | [DECISIONS](docs/DECISIONS.md), the phone app's [roadmap](docs/mobile/ROADMAP.md), and the DevOps project's [runbook](docs/DEMO_DAY.md) and [evidence](docs/evidence/), kept as records |

---

## 📜 How it began

SplitIT began as a DevOps course project, with the same app on Kubernetes (Kind, and AWS EKS on demo
days), delivered by Jenkins from signed releases, watched by Prometheus and Grafana, with a control room
at `/ops`. It was submitted and signed off in October 2026. That platform is kept exactly as submitted at
the tag [`devops-submission`](https://github.com/Sayandip-Jana-1018/SplitIT/tree/devops-submission), and
what it measured is in [docs/evidence](docs/evidence/).

---

<div align="center">
<sub>This project is private and not open-source.</sub>
</div>
