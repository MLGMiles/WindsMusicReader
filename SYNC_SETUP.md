# Setting up sync

The app syncs scores (PDFs), setlists, markings and your place in each score through
[Supabase](https://supabase.com). The free plan is enough for a personal library
(1 GB of file storage, PDFs up to 50 MB each). The per-user limit in `setup.sql` is 100 MB,
so about 10 users fit in the free plan.

## 1. Create a Supabase project

1. Sign up at https://supabase.com and click **New project**. Any name and region will do.
2. Wait for the project to finish starting (a minute or two).

## Shortcut: let a script do steps 2–3c

After step 1 and step 5 (the `.env.local` file), you can skip the dashboard clicking:

1. On supabase.com open **Account** → **Access Tokens** → **Generate new token**.
2. Add it to `.env.local` as `SUPABASE_ACCESS_TOKEN=sbp_...`. This token controls every project on your
   account: never commit it, and revoke it on the same page when you no longer need it.
3. Run `npm run supabase:setup -- --dry-run` to see what would change, then `npm run supabase:setup`.

It runs `setup.sql`, opens or closes sign-ups to match `SIGNUPS_OPEN` in
[`src/lib/signups.ts`](src/lib/signups.ts), and sets the Reset Password email. The comment at the top of
[`scripts/supabase-setup.js`](scripts/supabase-setup.js) lists optional `.env.local` lines for skipping
email confirmation, the CAPTCHA and SMTP. Run it again whenever `setup.sql` changes.

## 2. Create the tables and file storage

1. In the project, open **SQL Editor** → **New query**.
2. Paste the contents of [`supabase/setup.sql`](supabase/setup.sql) and click **Run**.
   It should report "Success. No rows returned".

## 3. (Optional) Skip email confirmation

By default Supabase emails a confirmation link when you create an account. To sign in
straight away instead: **Authentication** → **Sign In / Providers** → **Email** → turn off
**Confirm email** → **Save**.

## 3b. Password reset emails

The app resets a forgotten password with a 6-digit code (no web page needed). In Supabase open
**Authentication** → **Email Templates** → **Reset Password** and put the code in the message, for
example:

```html
<h2>Reset your password</h2>
<p>Your Winds Music Reader code is: <strong>{{ .Token }}</strong></p>
```

On the free plan Supabase won't let you change email templates until you add your own SMTP
server, so password reset needs one. The built-in email service also only sends a few messages an
hour. Add your own SMTP server under **Project Settings** → **Authentication** → **SMTP Settings**.

## 3c. Limits and account deletion

Running `supabase/setup.sql` (again, after updating the app) also adds:

- `delete_my_account()`, which **Settings → Sync → Delete Account…** uses to remove an account and
  all its data;
- a 100 MB limit of PDF storage per user and size limits on text columns (edit the numbers at the
  bottom of the file);
- the `error_reports` table that receives crash reports (see "Crash reports" below).

## 3c-2. Opening or closing sign-ups

The official app has **Create Account** hidden while its Supabase project is on the free plan.
If you host your own, set `SIGNUPS_OPEN` to `true` in [`src/lib/signups.ts`](src/lib/signups.ts).
To close sign-ups on your project, turn off **Allow new users to sign up** under
**Authentication** → **Sign In / Providers** in Supabase (that is what actually blocks new accounts;
the app setting only hides the button).

## 3d. Crash reports

When the app hits an error it can send a short report to your project's `error_reports` table
(no account details, scores or titles; users can turn it off in Settings → About). Read them in
**Table Editor** → `error_reports`. Nobody else can read them. Delete old rows now and then.

## 3e. CAPTCHA against bots (optional)

A CAPTCHA before signing in, creating an account and asking for a password-reset code stops bots
from filling your storage. Supabase supports [hCaptcha](https://www.hcaptcha.com) and
[Cloudflare Turnstile](https://www.cloudflare.com/products/turnstile/) (both free).

1. Create a site with the provider. You get a **site key** (public) and a **secret key**
   (private). Add the hostname you will use as `EXPO_PUBLIC_CAPTCHA_HOST` (below) to the site's
   allowed hostnames, and your website's hostname too.
2. Put the site key into the app's build: add `EXPO_PUBLIC_CAPTCHA_SITE_KEY` (and, for Turnstile,
   `EXPO_PUBLIC_CAPTCHA_PROVIDER=turnstile`; `EXPO_PUBLIC_CAPTCHA_HOST`, default `localhost`) to
   `.env.local`, and to the repository **variables** (not secrets) for the GitHub build.
3. Build and release the app, and let people update.
4. **Only then**, in Supabase open **Authentication** → **Attack Protection** (also called Bot and Abuse
   Protection) → turn on **Enable CAPTCHA protection**, choose the provider, paste the **secret key**
   and save.

Step 4 must come last: once it is on, Supabase refuses sign-ins that carry no CAPTCHA, so older
versions of the app (and the website, until it's rebuilt) can no longer sign in. People who are
already signed in stay signed in.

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
