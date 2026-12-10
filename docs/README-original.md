# Lead Manager with Supabase login (Admin and Staff)

## 1. Create the database
1. Go to supabase.com, create a project.
2. Open **SQL Editor > New query**, paste all of `supabase-setup.sql`, press **Run**.

## 2. Turn off public sign-up
**Authentication > Sign In / Providers > Email**: switch **off** "Allow new users to sign up".
(Even if left on, new accounts stay inactive until an admin approves them.)

## 3. Create your admin
1. **Authentication > Users > Add user > Create new user**. Enter your email and a password, tick "Auto Confirm User".
2. In SQL Editor run (with your email and name):
   `update public.profiles set role = 'admin', active = true, full_name = 'Your Name' where email = 'you@example.com';`

## 4. Connect the app
1. **Project Settings > API**: copy the **Project URL** and the **anon public** key.
   Never use the `service_role` key in the app.
2. Open `index.html`, find `SUPABASE_URL` and `SUPABASE_ANON_KEY` near the top of the script, paste both.
3. Upload to GitHub and redeploy on Vercel (or just replace the file).

## 5. Add staff
1. Supabase: **Authentication > Users > Add user** (email, password, Auto Confirm).
2. In the app, sign in as admin, open **Team**, tick **Active**, set the name and role, press **Save**.
