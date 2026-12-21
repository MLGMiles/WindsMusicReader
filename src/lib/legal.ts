/**
 * The app's copyright notice and privacy policy, shown in Settings → About → Legal & Privacy and
 * on the website at /legal. Keep it in step with what the app really does.
 */

export const CONTACT_URL = "https://github.com/MLGMiles/WindsMusicReader/issues";

/** The short notice shown before an account is created and before a setlist is shared. */
export const COPYRIGHT_NOTICE =
  "Winds Music Reader doesn’t provide, sell or look for sheet music. Only add, sync, share and export scores you have the right to use: your own, works in the public domain, or music you have bought or been given permission to copy.\n\n" +
  "Don’t use this app to store or distribute pirated or otherwise illegally obtained sheet music. You are responsible for the files you add and share. The developer doesn’t review them and isn’t responsible for them.";

export type LegalSection = { title: string; paragraphs: string[] };

export const LEGAL_UPDATED = "December 2026";

export const LEGAL_SECTIONS: LegalSection[] = [
  {
    title: "Sheet music and copyright",
    paragraphs: [
      "Winds Music Reader is a reader and a practice tool. It doesn’t include, sell, search for or recommend any sheet music. Every score in the app is a file you chose to add.",
      "Most published sheet music is protected by copyright. Copying, uploading, sharing or distributing it without the copyright owner’s permission can be illegal. Only add, sync, share and export scores that you have the right to use: your own work, works in the public domain, music you have bought and are allowed to copy, or music you have permission for.",
      "Do not use this app to store or distribute pirated or otherwise illegally obtained sheet music. That includes the sync feature (which stores your files on a server) and Share with Bandmates (which gives other people a download link for 30 days).",
      "You alone are responsible for the files you add, sync, share and export, and for following the copyright laws and licences that apply to you. The developer does not monitor, review, host for the public, or endorse the files users add, and is not responsible for them or for any copyright infringement by users, to the fullest extent the law allows. The app is provided “as is”, without any warranty.",
      "If you are a copyright owner and believe a file has been stored or shared through a Winds Music Reader account without permission, please tell us (see Contact below). We may remove the file or the account.",
    ],
  },
  {
    title: "Privacy: what stays on your device",
    paragraphs: [
      "You don’t need an account to use the app. Without one, your scores, markings, setlists, settings, practice log and recordings stay on your device and are never sent anywhere.",
      "Recordings you make with Record Yourself are only ever saved on your device. The tuner and the recorder use the microphone only while they are on. The camera and photo library are used only when you scan or pick a picture.",
    ],
  },
  {
    title: "Privacy: sync and your account",
    paragraphs: [
      "If you create an account to sync, the app stores in the Supabase project it is connected to: your email address, your password (kept as a one-way hash, which nobody can read back), your score files (PDFs), score titles, composers and tags, your markings and page edits, setlists, account-wide settings, and your practice log with its notes.",
      "Each account can only read and change its own rows and files. The person who runs the Supabase project can technically reach the database and file storage, so only use an account on a project you trust.",
      "When you share a setlist, a code and time-limited download links to its scores (and your markings, if you choose) are stored for 30 days. Anyone who has the code can download those scores.",
      "The app has no advertising, no analytics and no tracking, and your data is not sold.",
    ],
  },
  {
    title: "Privacy: crash reports",
    paragraphs: [
      "When the app hits an error, it can send a short report: the error message and technical details, the app version, and your device’s system and version. Reports contain no email address, account ID, score or file name by design, though an error message can occasionally mention one. You can turn this off in Settings → About → Send Crash Reports.",
    ],
  },
  {
    title: "Deleting your data",
    paragraphs: [
      "Settings → Sync → Delete Account permanently deletes your account and everything stored for it on the server: score files, markings, setlists, settings, practice log, notes and shared setlists. Scores already on your device stay there until you delete them or the app.",
      "Signing out keeps your data on the device. If a different account signs in on the same device, the previous account’s data on the device is removed first.",
    ],
  },
  {
    title: "Contact",
    paragraphs: [
      `Questions, copyright notices and requests: ${CONTACT_URL}`,
      "This text describes how the app works; it is not legal advice.",
    ],
  },
];
