-- JBS Web Tech / Baba Mungipa TV
-- Run this file in Supabase SQL Editor on a NEW project.
create extension if not exists pgcrypto;

create type public.app_role as enum ('super_admin', 'admin', 'content_writer');
create type public.video_status as enum ('draft', 'pending_admin', 'pending_super_admin', 'published', 'rejected');
create type public.video_type as enum ('live', 'normal');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  role public.app_role not null default 'content_writer',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  slug text not null unique,
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.videos (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  youtube_url text not null,
  youtube_video_id text not null,
  category_id uuid not null references public.categories(id),
  video_type public.video_type not null default 'normal',
  thumbnail_path text,
  status public.video_status not null default 'draft',
  featured boolean not null default false,
  created_by uuid not null references public.profiles(id),
  updated_by uuid references public.profiles(id),
  submitted_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint youtube_id_format check (youtube_video_id ~ '^[A-Za-z0-9_-]{11}$')
);

create index videos_public_feed_idx on public.videos(category_id, published_at desc)
  where status = 'published';
create index videos_creator_idx on public.videos(created_by, created_at desc);

create table public.approval_events (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.videos(id) on delete cascade,
  actor_id uuid not null references public.profiles(id),
  action text not null check (action in ('submitted','approved_by_admin','published','rejected','returned_for_edit')),
  note text not null default '',
  created_at timestamptz not null default now()
);

create table public.enrollments (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  contact_email text,
  phone text,
  purpose text not null default '',
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);

create or replace function public.current_app_role()
returns public.app_role
language sql stable security definer
set search_path = public
as $$
  select role from public.profiles
  where id = auth.uid() and active = true
$$;

create or replace function public.is_staff()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists(select 1 from public.profiles where id = auth.uid() and active = true)
$$;

create or replace function public.guard_video_workflow()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare r public.app_role;
begin
  r := public.current_app_role();
  if tg_op = 'INSERT' then
    if r not in ('content_writer','admin','super_admin') then
      raise exception 'An active staff account is required';
    end if;
    if new.status <> 'draft' then
      raise exception 'New videos must start as draft';
    end if;
    return new;
  end if;

  if r = 'content_writer' then
    if old.created_by <> auth.uid() or new.created_by <> old.created_by then
      raise exception 'You can only edit your own videos';
    end if;
    if old.status not in ('draft','rejected') then
      raise exception 'This video is locked while awaiting review or after publication';
    end if;
    if new.status is distinct from old.status and new.status <> 'pending_admin' then
      raise exception 'Writers may only submit drafts for Admin review';
    end if;
    if new.status = 'pending_admin' then new.submitted_at := now(); end if;
  elsif r = 'admin' then
    if old.status not in ('draft','pending_admin') then
      raise exception 'Admins may only edit drafts or videos awaiting Admin review';
    end if;
    if new.created_by <> old.created_by then
      raise exception 'Video ownership cannot be changed';
    end if;
    if new.status is distinct from old.status
       and new.status not in ('pending_super_admin','rejected','draft') then
      raise exception 'Admins cannot publish videos';
    end if;
  elsif r = 'super_admin' then
    if new.status = 'published' and old.status is distinct from 'published' then
      new.published_at := now();
    end if;
  else
    raise exception 'An active staff account is required';
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

create trigger videos_workflow_guard
before insert or update on public.videos
for each row execute function public.guard_video_workflow();

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.videos enable row level security;
alter table public.approval_events enable row level security;
alter table public.enrollments enable row level security;

-- Profiles are visible only to the signed-in user and privileged staff.
create policy "profile_read_self_or_admin" on public.profiles
for select to authenticated using (
  id = auth.uid() or public.current_app_role() in ('admin','super_admin')
);
-- Profile roles are intentionally not writable from browser clients.
-- Update staff display names and roles only from the trusted project dashboard/server.

create policy "categories_public_read_active" on public.categories
for select to anon, authenticated using (active = true or public.is_staff());
create policy "categories_admin_manage" on public.categories
for all to authenticated using (public.current_app_role() in ('admin','super_admin'))
with check (public.current_app_role() in ('admin','super_admin'));

create policy "published_videos_public_read" on public.videos
for select to anon, authenticated using (
  status = 'published' or (
    public.is_staff() and (
      public.current_app_role() in ('admin','super_admin') or created_by = auth.uid()
    )
  )
);
create policy "staff_create_drafts" on public.videos
for insert to authenticated with check (
  public.is_staff() and created_by = auth.uid() and status = 'draft'
);
create policy "staff_update_allowed_videos" on public.videos
for update to authenticated using (
  public.current_app_role() in ('admin','super_admin') or
  (created_by = auth.uid() and status in ('draft','rejected'))
) with check (public.is_staff());

create policy "approval_events_staff_read" on public.approval_events
for select to authenticated using (public.is_staff());
create policy "approval_events_staff_insert" on public.approval_events
for insert to authenticated with check (
  public.is_staff() and actor_id = auth.uid()
);

create policy "enrollment_submit_public" on public.enrollments
for insert to anon, authenticated with check (status = 'pending');
create policy "enrollment_staff_read" on public.enrollments
for select to authenticated using (public.current_app_role() in ('admin','super_admin'));
create policy "enrollment_admin_update" on public.enrollments
for update to authenticated using (public.current_app_role() in ('admin','super_admin'))
with check (public.current_app_role() in ('admin','super_admin'));

-- Private bucket: thumbnails are not exposed through a public bucket URL.
insert into storage.buckets (id, name, public)
values ('video-thumbnails','video-thumbnails',false)
on conflict (id) do nothing;

create policy "staff_upload_video_thumbnails" on storage.objects
for insert to authenticated with check (
  bucket_id = 'video-thumbnails' and public.is_staff()
);
create policy "staff_read_video_thumbnails" on storage.objects
for select to authenticated using (
  bucket_id = 'video-thumbnails' and public.is_staff()
);

-- Seed the app's existing categories. Safe to run more than once.
insert into public.categories (name, slug, sort_order) values
 ('LIVE TV','live-tv',1),
 ('Baba Mungipa Darshan','darshan',2),
 ('Jagran & Bhandara','jagran-bhandara',3),
 ('Kusti Dangal','kusti-dangal',4),
 ('Fair Views','fair-views',5),
 ('Tracking Videos','tracking-videos',6),
 ('Tosham Views','tosham-views',7),
 ('Tosham Hills','tosham-hills',8),
 ('Nearby','nearby',9)
on conflict (slug) do nothing;

-- IMPORTANT: Create the first Super Admin profile manually from the SQL Editor
-- only after creating that person in Authentication > Users:
-- insert into public.profiles (id, display_name, role)
-- values ('AUTH_USER_UUID_HERE', 'Owner', 'super_admin');
