-- CORA Supabase Schema & Row Level Security (RLS)
-- Run this in your Supabase SQL Editor.

create extension if not exists "pgcrypto";

-- 1. Chat Sessions
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Untitled Chat',
  messages jsonb not null default '[]'::jsonb,
  resume_json jsonb not null default '{}'::jsonb,
  verified_facts jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_sessions_user_updated
  on public.sessions (user_id, updated_at desc);

alter table public.sessions enable row level security;

create policy "sessions_select_own"
  on public.sessions for select
  using (auth.uid() = user_id);

create policy "sessions_insert_own"
  on public.sessions for insert
  with check (auth.uid() = user_id);

create policy "sessions_update_own"
  on public.sessions for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "sessions_delete_own"
  on public.sessions for delete
  using (auth.uid() = user_id);

-- 2. Saved Library Resumes & Uploaded PDFs
create table if not exists public.library_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Untitled Resume',
  subtitle text not null default '',
  resume_json jsonb not null default '{}'::jsonb,
  verified_facts jsonb not null default '[]'::jsonb,
  source text not null default 'generated'
    check (source in ('generated', 'uploaded_pdf')),
  updated_at timestamptz not null default now()
);

create index if not exists idx_library_items_user_updated
  on public.library_items (user_id, updated_at desc);

alter table public.library_items enable row level security;

create policy "library_items_select_own"
  on public.library_items for select
  using (auth.uid() = user_id);

create policy "library_items_insert_own"
  on public.library_items for insert
  with check (auth.uid() = user_id);

create policy "library_items_update_own"
  on public.library_items for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "library_items_delete_own"
  on public.library_items for delete
  using (auth.uid() = user_id);

-- 3. Personalized Career Roadmaps & Checklist Progress
create table if not exists public.career_roadmaps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  target_role text not null default '',
  roadmap_data jsonb not null default '{}'::jsonb,
  completed_task_ids jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists idx_career_roadmaps_user_updated
  on public.career_roadmaps (user_id, updated_at desc);

alter table public.career_roadmaps enable row level security;

create policy "career_roadmaps_select_own"
  on public.career_roadmaps for select
  using (auth.uid() = user_id);

create policy "career_roadmaps_insert_own"
  on public.career_roadmaps for insert
  with check (auth.uid() = user_id);

create policy "career_roadmaps_update_own"
  on public.career_roadmaps for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "career_roadmaps_delete_own"
  on public.career_roadmaps for delete
  using (auth.uid() = user_id);

-- 4. Job Application Tracker
create table if not exists public.job_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company text not null,
  role text not null,
  location text not null default '',
  job_url text not null default '',
  status text not null default 'Saved'
    check (status in ('Saved', 'Applied', 'Interview', 'Offer', 'Rejected')),
  applied_date date,
  salary text not null default '',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_job_applications_user_created
  on public.job_applications (user_id, created_at desc);

alter table public.job_applications enable row level security;

create policy "job_applications_select_own"
  on public.job_applications for select
  using (auth.uid() = user_id);

create policy "job_applications_insert_own"
  on public.job_applications for insert
  with check (auth.uid() = user_id);

create policy "job_applications_update_own"
  on public.job_applications for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "job_applications_delete_own"
  on public.job_applications for delete
  using (auth.uid() = user_id);
