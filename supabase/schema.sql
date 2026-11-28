create table if not exists public.social_butterfly_workspaces (
  owner uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision > 0),
  posts jsonb not null default '[]'::jsonb check (jsonb_typeof(posts) = 'array')
);

alter table public.social_butterfly_workspaces enable row level security;
revoke all on public.social_butterfly_workspaces from anon, authenticated;
grant select, insert, update on public.social_butterfly_workspaces to service_role;

create table if not exists public.social_butterfly_tiktok (
  owner uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  tokens text not null
);

alter table public.social_butterfly_tiktok enable row level security;
revoke all on public.social_butterfly_tiktok from anon, authenticated;
grant select, insert, update, delete on public.social_butterfly_tiktok to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'social-butterfly-media', 'social-butterfly-media', false, 52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime']
)
on conflict (id) do nothing;
