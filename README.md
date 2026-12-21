# Winds Music Reader

An iPhone and iPad app for reading, marking and practicing sheet music. Load your scores, draw on them, track your practice, and sync everything between your devices and a computer web page.

## Features

**Reading and marking**

- PDF sheet music reader with page-by-page or continuous scroll, half-page turns and two-page spreads
- Markup tools: pencil, text, links, hairpins and stamps, in several colors — synced across devices
- Marking layers: keep different ink on separate layers, hide or show them; exports skip hidden layers
- Bookmarks: name a page, jump back to it any time (on the app and on the computer page)
- Crop white margins: scanned scores show only the music, bigger
- Performance lock: hides the controls and blocks accidental page turns and drawings while you play (hold the 🔒 badge to unlock)
- Page-turn pedal / keyboard setting: forward, reversed or off
- Page bar: a strip of every page at the bottom of the reader; tap one to jump to it

**Practice**

- Practice log: every day you open the app, timed per piece
- Practice notes per day
- Record yourself per score: listen back, share the recording or delete it
- Tools: metronome, tuner, timer and drone, in their own windows
- Practice colors: each day of the month gets its own color

**Library**

- Your scores with composer, tags and full-text search, plus filter menus
- Setlists: ordered lists of your scores to play through, one after the other
- Share a setlist with bandmates: a 30-day code they open from their own app; they get the pieces and your markings
- Scan new scores from the camera, with straightening and margin cleanup
- Backup everything to a .zip (scores, markings, setlists, practice log) and restore it on any device

**Sync and computer access**

- Your library, markings, practice log and composers/tags sync through Supabase, so a second device picks up where the other left off
- A computer web page (hosted on EAS Hosting) shows your scores, your markings, bookmarks, the practice log, and lets you download scores
- Export a score to PDF, with your markings drawn on it

## Copyright and sheet music

Winds Music Reader is a reader. It doesn't include, sell or search for sheet music; every score is a file you add yourself. **Only add, sync, share and export scores you have the right to use** — your own, public-domain works, or music you have bought or have permission to copy. Don't use it to store or distribute pirated or otherwise illegally obtained sheet music. You are responsible for the files you add and share; the developer doesn't review them and isn't responsible for them. The full notice and privacy policy are in the app (Settings → About → Legal, Copyright & Privacy) and in [src/lib/legal.ts](src/lib/legal.ts); copyright owners can report a file through [GitHub issues](https://github.com/MLGMiles/WindsMusicReader/issues).

## Install

1. Get the app
   - Download the latest **Winds Music Reader** [release](https://github.com/MLGMiles/WindsMusicReader/releases) — the IPA is attached to it.
   - Install it on your iPhone or iPad with [Sideloadly](https://sideloadly.com) (or AltStore) using your Apple ID. It's an unsigned build, so iOS removes it after 7 days; install the newest release to renew it.
2. Set up Supabase (for sync and the computer page — the app works without it, just locally)
   - Create a free account at [supabase.com](https://supabase.com) and a new project.
   - Open the project's SQL editor and run `supabase/setup.sql` from this repo.
   - Create a private storage bucket called `scores`.
   - Open [supabase/setup.sql](supabase/setup.sql) and [SYNC_SETUP.md](SYNC_SETUP.md) for the full setup.
3. Sign in in the app with the Supabase email login, and your scores, markings and practice log start syncing.

## Develop

```bash
npm install            # install the dependencies
npm run build:viewer   # rebuild the embedded PDF viewer (after changing src/viewer/web/)
npx expo start         # start the dev server (tunnel) and connect a device
npx tsc --noEmit       # type-check
npx expo lint          # lint
npm test               # unit tests (title cleanup, sync merge rules, PDF writer)
```

The app's Supabase settings live in `.env.local` (`EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_KEY`); never commit it.

The computer web page is the web export of the same app:

```bash
npm run deploy:web     # rebuild and redeploy it to EAS Hosting
```

### Project layout

- `src/app` — screens (Expo Router): reader, library, setlists, practice, settings, web pages
- `src/viewer/web` — the embedded PDF.js reader (a web view inside the app; `npm run build:viewer` bundles it)
- `src/components` — shared UI (reader controls, page bar, tools, practice, …)
- `src/lib` — storage, sync, practice, recordings, backups, sharing
- `supabase/setup.sql` — the database schema (run it in your Supabase project)
- `release-notes` — the notes attached to each GitHub release
- `.github/workflows/ios-unsigned.yml` — builds the unsigned IPA and publishes a release on version tags
