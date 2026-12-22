<div align="center">

<img src="assets/images/icon.png" alt="Winds Music Reader icon" width="128" height="128">

<h1>Winds Music Reader</h1>

<p>An iPhone and iPad app for reading, marking and practicing sheet music. Load your scores, draw on them, track your practice, and sync everything between your devices and a computer web page.</p>

<a href="LICENSE"><img src="https://img.shields.io/github/license/MLGMiles/WindsMusicReader?style=flat-square" alt="License"></a>
<a href="https://github.com/MLGMiles/WindsMusicReader/releases/latest"><img src="https://img.shields.io/github/v/release/MLGMiles/WindsMusicReader?style=flat-square" alt="Latest release"></a>
<img src="https://img.shields.io/badge/platform-iPhone%20%7C%20iPad-lightgrey?style=flat-square" alt="Platform: iPhone and iPad">

<br><br>

<b><a href="#features">Features</a></b> |
<b><a href="#install-just-use-the-app">Install</a></b> |
<b><a href="#use-it-in-a-browser">Browser</a></b> |
<b><a href="#host-your-own-optional">Host your own</a></b> |
<b><a href="#reporting-issues">Report an issue</a></b> |
<b><a href="#develop">Develop</a></b> |
<b><a href="#copyright-and-sheet-music">Copyright</a></b>

</div>

> [!TIP]
> You don't need to set anything up. The released app is already connected to the author's sync server.

## Features

### Reading and marking

- PDF sheet music reader with page-by-page or continuous scroll, half-page turns and two-page spreads
- Markup tools: pencil, text, links, hairpins and stamps, in several colors — synced across devices
- Marking layers: keep different ink on separate layers, hide or show them; exports skip hidden layers
- Bookmarks: name a page, jump back to it any time (on the app and on the computer page)
- Crop white margins: scanned scores show only the music, bigger
- Performance lock: hides the controls and blocks accidental page turns and drawings while you play (hold the 🔒 badge to unlock)
- Page-turn pedal / keyboard setting: forward, reversed or off
- Page bar: a strip of every page at the bottom of the reader; tap one to jump to it
- Menu color: pick the accent color of the tab bar and buttons (Settings → Appearance)
- Accessibility settings: follow the device's Reduce Motion, VoiceOver page announcements in the reader, color-blind friendly practice colors

### Practice

- Practice log: every day you open the app, timed per piece
- Practice notes per day
- Record yourself per score: listen back, share the recording or delete it
- Tools: metronome, tuner, timer and drone, in their own windows
- Practice colors: each day of the month gets its own color (with a color-blind friendly yellow-to-blue option)
- Practice streaks (current and longest) in the app and on the website, plus an optional daily reminder notification (Settings → Practice Log)

### Library

- Your scores with composer, tags and full-text search, plus filter menus
- Setlists: ordered lists of your scores to play through, one after the other
- Share a setlist with bandmates: a 30-day code they open from their own app; they get the pieces and your markings
- Scan new scores from the camera, with straightening and margin cleanup
- Open a PDF from Files, Mail or Safari with “Open in Winds Music Reader” (or the share sheet) to add it
- “Find Free Scores…” in the Add menu opens IMSLP (public-domain music) in the app; download a PDF there and open it in the app
- Backup everything to a .zip (scores, markings, setlists, practice log) and restore it on any device

### Sync and computer access

- Your library, markings, practice log and composers/tags sync through Supabase, so a second device picks up where the other left off
- A computer web page (hosted on EAS Hosting) shows your scores, your markings, bookmarks, the practice log, and lets you download scores
- Export a score to PDF, with your markings drawn on it

## Install (just use the app)

1. Download the latest **Winds Music Reader** IPA from the [releases page](https://github.com/MLGMiles/WindsMusicReader/releases).
2. Install it on your iPhone or iPad with [Sideloadly](https://sideloadly.com) (or AltStore) using your Apple ID. It's an unsigned build, so iOS removes it after 7 days; install the newest release to renew it.
3. Open the app. It works right away, with everything stored on your device.
4. Optional: to sync between devices and use the computer page, create an account in Settings → Sync and sign in with it on each device.

### Updates without reinstalling

From the next release on, the app updates itself. Each time it opens it checks for an update, downloads it in the background and asks to restart (or uses it the next time you open the app). You can also check by hand in Settings → About → Check for Updates. Your scores, markings and settings stay as they are.

> [!NOTE]
> Bigger updates that change the app's native code still come as a new IPA on the releases page, and you install that one as before. The 7-day limit of a free Apple ID still applies: updates don't renew the app's signature.

<details>
<summary><b>For the maintainer: publishing an update</b></summary>
<br>

Commit and push the change, then run `npm run publish:update -- "What changed"` (needs `npx eas-cli login` once). The script refuses if anything native changed since the last release tag; make a new release then instead.

</details>

### Optional: sign the IPA with your own certificate

Sideloading with a free Apple ID works, but the app expires after 7 days. Signing the IPA with your own certificate can last longer. You can buy a certificate from [NEOSTORE.CC](https://neostore.cc/purchase?ref=mlgmiles):

<details>
<summary><b>Show the signing steps</b></summary>
<br>

1. On your iPhone or iPad, turn on **Developer Mode** (Settings → Privacy & Security → Developer Mode), then restart when asked.
2. Get your device's **UDID** with the UDID tool on the NEOSTORE site; the certificate is made for your device.
3. [Buy a certificate](https://neostore.cc/purchase?ref=mlgmiles) and choose a plan.
4. Download your certificate files (the `.p12` and its password, and the provisioning profile).
5. Download the Winds Music Reader IPA from the releases page.
6. Open the IPA in the signer on the NEOSTORE site (or any signing tool), choose your `.p12` (and enter its password) and your provisioning profile, and sign it.
7. Install the signed app on your device.

The site's own [Paid Sideloading Guide](https://neosign.dev/tools/paid-sideloading) walks through each step with screenshots of its tools.

</details>

> [!WARNING]
> The profile's app ID has to match the app's bundle identifier (`com.mlgmiles.windsmusicreader`), or your signing tool has to change the bundle identifier when it signs. Keep your `.p12` and its password private, and never commit them to a repository.

### Who runs what

| | Where it lives | Who runs it |
| --- | --- | --- |
| Your scores, markings, setlists, practice log | On your device | You |
| The sign-in database, synced PDFs and settings (only if you create an account) | The author's [Supabase](https://supabase.com) project | The author |
| The computer web page (scores, practice log, upload) | The author's EAS Hosting site | The author |

Without an account nothing leaves your device. See Settings → About → Legal, Copyright & Privacy for what is stored when you sync, and Settings → Sync → Delete Account to remove it.

## Use it in a browser

Sign in at the website with the same account as the app (the web address is the one the author gives you). It works in recent versions of Chrome, Edge, Firefox and Safari, on a computer, phone or tablet; an out-of-date browser shows a warning.

| Page | What you can do |
| --- | --- |
| **Scores** | Search, open any synced score in the reader (your markings, bookmarks and page edits show; arrow keys turn pages; it remembers your page), rename it, set its composer and tags, delete it, or download it as a PDF, with or without your markings. |
| **Setlists** | Make, rename, reorder and delete setlists, add scores and open them. |
| **Practice Log** | Your time per day and your notes. |
| **Upload** | Drop PDFs to send them to your devices. |
| **Account** | Change your password, delete your account, get the app. |

Changes made on the website reach your iPhone and iPad on their next sync, and the other way round. Marking up scores, recording, the metronome and tuner, backups and scanning are in the iPhone and iPad app only; the app keeps working without the website.

## Host your own (optional)

> [!NOTE]
> Only needed if you want your own sync server instead of the author's: you fork this repository and build your own copy of the app. A released IPA can't be pointed at a different server, because the server address is built into it.

1. Create a free [Supabase](https://supabase.com) project and run [supabase/setup.sql](supabase/setup.sql) in its SQL editor (it creates the tables, the private `scores` storage bucket, the limits and account deletion). Follow [SYNC_SETUP.md](SYNC_SETUP.md) for the rest, including the password-reset email.
2. Fork this repository. Under Settings → Secrets and variables → Actions add `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_KEY` (the publishable key, never the secret one).
3. Push a version tag (for example `v1.2.0`). The [workflow](.github/workflows/ios-unsigned.yml) builds your IPA and attaches it to a release in your fork; install it as above.
4. Optional, updates without reinstalling: create an EAS project (`npx eas-cli init`), then add the repository variables `STICKERSMASH_OTA` = `1`, `STICKERSMASH_EAS_PROJECT_ID` and `STICKERSMASH_EAS_OWNER` (your Expo account) before building. Set the same two `STICKERSMASH_EAS_*` values in your shell when you run `npm run publish:update`.
5. Optional, for the computer page: `npm run deploy:web` publishes it to your own EAS Hosting account (edit the project link in [app.config.js](app.config.js) first).
6. Optional but recommended: turn on a CAPTCHA against bots (hCaptcha or Cloudflare Turnstile, both free) before sign-in and sign-up; see "CAPTCHA against bots" in [SYNC_SETUP.md](SYNC_SETUP.md). Turn it on in Supabase only after your users have updated, because older versions of the app can't sign in once it's required.

> [!IMPORTANT]
> If you host it, you are the operator of your users' accounts and files: update the contact address in [src/lib/legal.ts](src/lib/legal.ts) and review the copyright notice and privacy policy there.

## Reporting issues

[Open an issue](https://github.com/MLGMiles/WindsMusicReader/issues/new/choose) and pick a template: **Bug report**, **Feature request** or **Copyright notice**. They're in [.github/ISSUE_TEMPLATE](.github/ISSUE_TEMPLATE).

> [!CAUTION]
> Issues are public, so don't post your email, password, sync or share codes, or sheet music files.

<details>
<summary><b>What a good bug report answers</b> (the Bug report template asks for each)</summary>
<br>

```markdown
**App version** (Settings → About → Version):
**Device and iOS version:**

**What did you do?** (step by step)
1.
2.
3.

**What did you expect to happen?**

**What happened instead?** (a screenshot helps; hide anything private)

**Where:** Reader / Markup / Library / Sync or account / Practice and tools / Backup, export, sharing / Computer web page
**How often:** every time / sometimes / once
**Newest release?** yes / no     **Signed in to sync?** yes / no
```

</details>

## Develop

```bash
npm install            # install the dependencies
npm run build:viewer   # rebuild the embedded PDF viewer (after changing src/viewer/web/)
npx expo start         # start the dev server (tunnel) and connect a device
npx tsc --noEmit       # type-check
npx expo lint          # lint
npm test               # unit tests (title cleanup, sync merge rules, PDF writer)
```

For development, the app's Supabase settings live in `.env.local` (`EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_KEY`); never commit it.

The computer web page is the web export of the same app:

```bash
npm run deploy:web     # rebuild and redeploy it to EAS Hosting
```

<details>
<summary><b>Project layout</b></summary>
<br>

| Path | What's in it |
| --- | --- |
| `src/app` | Screens (Expo Router): reader, library, setlists, practice, settings, web pages |
| `src/viewer/web` | The embedded PDF.js reader (a web view inside the app; `npm run build:viewer` bundles it) |
| `src/components` | Shared UI (reader controls, page bar, tools, practice, …) |
| `src/lib` | Storage, sync, practice, recordings, backups, sharing |
| `supabase/setup.sql` | The database schema (run it in your Supabase project) |
| `release-notes` | The notes attached to each GitHub release |
| `.github/workflows/ios-unsigned.yml` | Builds the unsigned IPA and publishes a release on version tags |

</details>

---

## Copyright and sheet music

Winds Music Reader is a reader. It doesn't include, sell or search for sheet music; every score is a file you add yourself. **Only add, sync, share and export scores you have the right to use** — your own, public-domain works, or music you have bought or have permission to copy. Don't use it to store or distribute pirated or otherwise illegally obtained sheet music. You are responsible for the files you add and share; the developer doesn't review them and isn't responsible for them. The full notice and privacy policy are in the app (Settings → About → Legal, Copyright & Privacy) and in [src/lib/legal.ts](src/lib/legal.ts); copyright owners can report a file through [GitHub issues](https://github.com/MLGMiles/WindsMusicReader/issues).
