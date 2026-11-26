-- MaamulTech Phase 7 migration.
-- Run AFTER student_subscriptions.sql, once, in the Neon SQL Editor (or psql):
--   psql "$DATABASE_URL" -f database/phase7.sql
-- Safe to run twice: every statement is IF NOT EXISTS / guarded.

-- ---------------------------------------------------------------------------
-- 1. Username login (item 14a): login is username + password only.
--    Email is still collected at first school registration, but sign-in no
--    longer uses it. Existing users get a username from their email
--    local-part (the part before @), made unique with a -2, -3 suffix.
-- ---------------------------------------------------------------------------
alter table app_users add column if not exists username text;

update app_users u
   set username = sub.username
  from (
    select id,
           case when rn = 1 then base else base || '-' || rn end as username
      from (
        select id,
               row_number() over (partition by base order by created_at, id) as rn,
               base
          from (
            select id, created_at,
                   coalesce(
                     nullif(regexp_replace(lower(split_part(email, '@', 1)), '[^a-z0-9._-]', '', 'g'), ''),
                     'user'
                   ) as base
              from app_users
             where username is null or username = ''
          ) b
      ) r
  ) sub
 where u.id = sub.id;

create unique index if not exists app_users_username_unique
  on app_users (lower(username));

-- ---------------------------------------------------------------------------
-- 2. School lock (item 14b): a locked school's users cannot sign in until
--    the super admin unlocks it again. Separate from status (pending/active/
--    suspended), which is about approval and subscription.
-- ---------------------------------------------------------------------------
alter table schools add column if not exists is_locked boolean not null default false;

-- ---------------------------------------------------------------------------
-- 3. Real file uploads (item 6): metadata for files stored on the server disk
--    under UPLOADS_DIR. The file bytes are NOT in the database and NOT in the
--    synced school JSON — only this row describes them. `stored_name` is the
--    random file name on disk inside the school's folder; `name` is the
--    original name shown to the user.
-- ---------------------------------------------------------------------------
create table if not exists uploaded_files (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  name text not null,
  mime text not null default 'application/octet-stream',
  size bigint not null default 0,
  category text not null default 'Documents',
  student_id text,
  uploaded_by text not null default '',
  stored_name text not null,
  created_at timestamptz not null default now()
);

create index if not exists uploaded_files_school_idx
  on uploaded_files (school_id, created_at desc);
create index if not exists uploaded_files_student_idx
  on uploaded_files (school_id, student_id);
