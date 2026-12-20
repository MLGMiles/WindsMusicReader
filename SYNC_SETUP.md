# Setting up sync

The app syncs scores (PDFs), setlists, markings and your place in each score through
[Supabase](https://supabase.com). The free plan is enough for a personal library
(1 GB of file storage, PDFs up to 50 MB each).

## 1. Create a Supabase project

1. Sign up at https://supabase.com and click **New project**. Any name and region will do.
2. Wait for the project to finish starting (a minute or two).

## 2. Create the tables and file storage

1. In the project, open **SQL Editor** → **New query**.
2. Paste the contents of [`supabase/setup.sql`](supabase/setup.sql) and click **Run**.
   It should report "Success. No rows returned".

## 3. (Optional) Skip email confirmation

By default Supabase emails a confirmation link when you create an account. To sign in
straight away instead: **Authentication** → **Sign In / Providers** → **Email** → turn off
**Confirm email** → **Save**.

## 4. Connect the app

1. In Supabase, copy:
   - the **Project URL** (`https://xxxx.supabase.co`): click **Connect** at the top of the
     dashboard, or open **Project Settings** → **Data API**. You can also build it yourself: the
     dashboard's address is `supabase.com/dashboard/project/<ref>`, and the URL is
     `https://<ref>.supabase.co`.
   - from **Project Settings** → **API Keys**, the **publishable** key (`sb_publishable_...`; older projects call it the `anon` key).
     Never use the secret / `service_role` key in the app.
2. Create a file named `.env.local` in the project folder (next to `package.json`):

   ```
   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
   EXPO_PUBLIC_SUPABASE_KEY=sb_publishable_xxxxxxxx
   ```

3. Stop the development server and start it again (`npx expo start`), so it reads the file.

## 5. Sign in on each device

Open **Settings** (gear button, top right of the Library), choose **Create Account** once,
then **Sign In** with the same email and password on your iPhone and your iPad.

Sync runs when the app opens, when you come back to it, and a few seconds after any change.
**Sync Now** in Settings runs it immediately. When the same score is changed on two devices,
the most recent change wins.
