# Supabase setup — Baba Mungipa TV

This repository is currently a lightweight HTML/Capacitor app. These files prepare its Supabase data layer; they do **not** create a Supabase project or publish a working backend by themselves.

## 1. Create the Supabase project
1. Sign in at https://supabase.com/dashboard and create a new project.
2. Keep the database password private and save it in a password manager.
3. Open **SQL Editor**, paste and run `supabase/schema.sql`.
4. In **Authentication → Users**, invite/create the owner account.
5. Copy that user's UUID, then run the final commented INSERT in the SQL file with the real UUID and display name to grant the first `super_admin` role.

Do not put the database password, service-role key, or any secret key in this public GitHub repository or browser code. The anon/publishable key is designed for client use only when Row Level Security is enabled.

## 2. Tables and workflow
- `profiles`: staff accounts and roles (`super_admin`, `admin`, `content_writer`).
- `categories`: the app's nine categories.
- `videos`: YouTube metadata and moderation status.
- `approval_events`: review/publish audit trail.
- `enrollments`: public enrollment submissions for staff review.
- `video-thumbnails`: private Supabase Storage bucket.

Workflow: Writer saves a draft and submits it (`pending_admin`) → Admin approves to `pending_super_admin` or rejects → Super Admin publishes or rejects. Public read access is restricted to `published` videos.

## 3. Important security notes
- Never expose the Supabase service-role key in HTML, JavaScript, an APK, or GitHub.
- Create/invite staff through Supabase Auth. Role assignment must be performed by the project owner in the dashboard/SQL Editor or a trusted server-side function, not by a public signup form.
- Enable email confirmation and configure allowed redirect URLs before inviting staff.
- The SQL enables Row Level Security (RLS). Review policies in a test project before adding real staff or production content.
- YouTube links are metadata; this setup does not upload or re-host YouTube video files.
- The public video feed is now wired to Supabase in `src/supabase.js` and `index.html`; it reads only rows with `status = published` and filters videos by the selected category. Staff auth and role-gated workflow helpers are in `src/staff-workflow.js`. A visual staff dashboard is available at `staff.html`, with email/password login, role-aware draft submission, approval queue, publish/reject actions, and My Videos. Video uploads currently store YouTube URL/ID metadata; they do not upload raw video files to Storage. The project owner must run the SQL below before the live app can load data.

## 4. What to send back for integration
Send only:
- Supabase Project URL
- Supabase anon/publishable key

These are client configuration values. **Never send** your database password, service-role key, access token, or personal login password. The project owner should enter any secrets directly in Supabase/Vercel/GitHub environment settings.
