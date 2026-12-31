-- Dedicated new project only. No anonymous data access, no direct application writes.
create schema clinic_private;
revoke all on schema clinic_private from public, anon, authenticated, service_role;
grant usage on schema clinic_private to authenticated;

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code in ('surjani','liaquatabad')),
  name text not null,
  timezone text not null default 'Asia/Karachi',
  active boolean not null default true
);
create table public.roles (
  code text primary key check (code in ('owner','doctor','receptionist','accountant')),
  name text not null
);
create table public.staff_profiles (
  user_id uuid primary key references auth.users(id) on delete restrict,
  state text not null default 'pending' check (state in ('pending','active','suspended')),
  approved_factor uuid,
  revoked_before timestamptz not null default '-infinity',
  approval_digest bytea,
  approval_expires timestamptz,
  enrollment_session uuid,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((state = 'active') = (approved_factor is not null)),
  check (state = 'pending' or (approval_digest is null and enrollment_session is null
    and approval_expires is null and claimed_at is null)),
  check ((enrollment_session is null) = (claimed_at is null)),
  check (approval_digest is null or enrollment_session is null)
);
create table public.staff_branch_roles (
  user_id uuid not null references public.staff_profiles(user_id) on delete restrict,
  branch_id uuid not null references public.branches(id) on delete restrict,
  role_code text not null references public.roles(code) on delete restrict,
  granted_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (user_id, branch_id)
);
create index memberships_by_branch on public.staff_branch_roles(branch_id);
create index memberships_by_role on public.staff_branch_roles(role_code);
create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete restrict,
  subject_id uuid,
  actor_id uuid,
  source text not null,
  event text not null check (event in ('grant','change','revoke','approval','claim','activation','suspension','session_cutoff','branch_change')),
  occurred_at timestamptz not null default clock_timestamp()
);
create index audit_by_branch_time on public.audit_events(branch_id,occurred_at desc);

alter table public.branches enable row level security;
alter table public.roles enable row level security;
alter table public.staff_profiles enable row level security;
alter table public.staff_branch_roles enable row level security;
alter table public.audit_events enable row level security;

revoke all on public.branches, public.roles, public.staff_profiles, public.staff_branch_roles,
  public.audit_events from public, anon, authenticated, service_role;
grant select on public.branches, public.roles, public.staff_branch_roles, public.audit_events to authenticated;
grant select (user_id,state,created_at) on public.staff_profiles to authenticated;

insert into public.branches (code,name) values
  ('surjani','Surjani Town Branch'),('liaquatabad','Liaquatabad Town Branch');
insert into public.roles (code,name) values
  ('owner','Owner'),('doctor','Doctor'),('receptionist','Receptionist'),('accountant','Accountant');

-- All definer functions live outside exposed schemas. Never accept a caller-supplied user.
create function clinic_private.live_session() returns uuid
language sql stable security definer set search_path = '' as $$
  select s.id from auth.sessions s join auth.users u on u.id=s.user_id
  where u.id=auth.uid() and u.email_confirmed_at is not null and u.is_anonymous is false
    and u.deleted_at is null and (u.banned_until is null or u.banned_until <= now())
    and s.id=nullif(auth.jwt()->>'session_id','')::uuid
    and (s.not_after is null or s.not_after>now())
    and s.created_at > now()-interval '8 hours'
$$;
revoke all on function clinic_private.live_session() from public, anon, authenticated, service_role;

create function clinic_private.my_grants() returns table (branch_id uuid, role_code text)
language sql stable security definer set search_path = '' as $$
  select g.branch_id,g.role_code
  from public.staff_profiles p
  join public.staff_branch_roles g on g.user_id=p.user_id
  join public.branches b on b.id=g.branch_id
  join auth.sessions s on s.user_id=p.user_id and s.id=clinic_private.live_session()
  join auth.mfa_factors f on f.user_id=p.user_id and f.id=p.approved_factor and f.id=s.factor_id
  where p.user_id=auth.uid() and p.state='active' and b.active and g.revoked_at is null
    and auth.jwt()->>'aal'='aal2' and s.aal::text='aal2' and s.created_at>p.revoked_before
    and f.factor_type::text='totp' and f.status::text='verified'
$$;
revoke all on function clinic_private.my_grants() from public, anon, authenticated, service_role;
grant execute on function clinic_private.my_grants() to authenticated;

create policy my_branches on public.branches for select to authenticated
  using (id in (select g.branch_id from clinic_private.my_grants() g));
create policy my_roles on public.roles for select to authenticated
  using (code in (select g.role_code from clinic_private.my_grants() g));
create policy my_profile on public.staff_profiles for select to authenticated
  using (user_id=(select auth.uid()) and exists (select from clinic_private.my_grants()));
create policy my_memberships on public.staff_branch_roles for select to authenticated
  using (user_id=(select auth.uid()) and branch_id in (select g.branch_id from clinic_private.my_grants() g));
create policy branch_owner_audit on public.audit_events for select to authenticated
  using (branch_id in (select g.branch_id from clinic_private.my_grants() g where g.role_code='owner'));

-- Audit only security transitions. No credentials, factor secrets, tokens, or request payloads.
create function clinic_private.record_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare action text; subject uuid; location uuid;
begin
  if tg_table_name = 'staff_branch_roles' then
    if tg_op='DELETE' then
      location:=old.branch_id; subject:=old.user_id; action:='revoke';
    else
      if tg_op='UPDATE' and (old.branch_id<>new.branch_id or old.user_id<>new.user_id) then
        raise exception 'revoke and grant separately';
      end if;
      location:=new.branch_id; subject:=new.user_id;
      action:=case when new.revoked_at is not null then 'revoke' when tg_op='INSERT' then 'grant' else 'change' end;
    end if;
  elsif tg_table_name='branches' then
    location:=new.id; action:='branch_change';
  else
    subject:=new.user_id;
    action:=case when new.state='suspended' then 'suspension'
      when new.state='active' and old.state='pending' then 'activation'
      when new.state='pending' and new.enrollment_session is not null then 'claim'
      when new.state='pending' then 'approval' else 'session_cutoff' end;
  end if;
  if location is not null then
    insert into public.audit_events(branch_id,subject_id,actor_id,source,event)
      values(location,subject,auth.uid(),session_user,action);
  else
    insert into public.audit_events(branch_id,subject_id,actor_id,source,event)
      select g.branch_id,subject,auth.uid(),session_user,action
        from public.staff_branch_roles g where g.user_id=subject and g.revoked_at is null;
  end if;
  return null;
end $$;
revoke all on function clinic_private.record_change() from public, anon, authenticated, service_role;
create trigger audit_membership after insert or update or delete on public.staff_branch_roles
  for each row execute function clinic_private.record_change();
create trigger audit_profile after update on public.staff_profiles
  for each row execute function clinic_private.record_change();
create trigger audit_branch after update on public.branches
  for each row execute function clinic_private.record_change();
