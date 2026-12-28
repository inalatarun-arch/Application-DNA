# Team workspace

Without this, all data stays in one browser. With it, several people work on the same data, each with a role, and the server keeps a history of who changed what. It runs on a Supabase project that you or your company own.

You can set it up from a browser. No terminal is needed.

> Use made-up data until your organisation has agreed to this and chosen where the data may be stored.

## Set it up

1. Sign in at https://supabase.com and create a project. Choose the region where the data should live. Save the database password in a password manager; the app never needs it.
2. Open **SQL Editor**, paste all of [`schema.sql`](schema.sql), and choose **Run**. Running it again later is safe and keeps your data.
3. Open **Authentication > URL Configuration**. Set the Site URL to the address of the app, for example `https://inalatarun-arch.github.io/Application-DNA/`, and add the same address to the redirect list.
4. Open **Project Settings > API Keys**. Copy the project address and the **publishable** (also called anon) key. Never copy the secret or service key: it skips every permission check. The app refuses it.
5. In the app, open **Team**, paste both, create your account, confirm it from the email, and create a workspace. You are its admin.
6. Invite people by email under **Members**. No email is sent, so tell them yourself. They connect with the same address and key, and sign in with the address you invited.

## Roles

| Role | Can do |
|---|---|
| Viewer | Read |
| Editor | Read and edit, but not approve or reject |
| Approver | Edit, approve and reject |
| Admin | Everything, plus members, limits and how long history is kept |

Admins also manage teams and decide who may publish templates at each level (**Templates > Publishing rules**).

The server enforces these. A changed or hacked browser cannot get around them.

If you set up a workspace before templates existed, run `schema.sql` again. Until you do, templates and teams stay in each person's own browser.

## Company sign-in

- **Microsoft**: your IT team registers an app in Microsoft Entra. Paste its client ID and secret under **Authentication > Sign In / Providers > Azure**. "Continue with Microsoft" then works.
- **SAML single sign-on**: available on Supabase's paid plans. Once your domain is registered there, "Use company single sign-on" works.

## How sharing behaves

- The app keeps working offline. Changes are sent when the connection returns, and other people's changes arrive about every 15 seconds.
- If two people change the same record, the first one saved wins. The other person is told, and can put their version back with one click.
- These stay private to each person: AI keys, Assistant conversations, AI usage and time records.
- Before you share, export a backup under Settings.

## Tests

`npm run test:backend` runs `schema.sql` on a real Postgres and checks what each role can and cannot do. `e2e/team.py` does the same through several browsers at once.
