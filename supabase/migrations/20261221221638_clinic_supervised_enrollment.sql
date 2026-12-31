-- Operator only: called from a trusted SQL session following in-person identity verification.
-- Issue the code once, never persist the plaintext. Cannot elevate existing memberships.
create function clinic_private.approve_first_login(target uuid, branch_code text, desired_role text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  location uuid; approval uuid:=gen_random_uuid(); current_profile public.staff_profiles%rowtype;
begin
  if auth.uid() is not null then raise exception 'operator session required'; end if;
  select b.id into strict location from public.branches b where b.code=branch_code and b.active;
  if not exists(select from auth.users u where u.id=target and u.email_confirmed_at is not null
     and u.is_anonymous is false and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
    or exists(select from auth.mfa_factors f where f.user_id=target and f.status::text='verified')
    then raise exception 'not eligible for initial enrollment'; end if;
  insert into public.staff_profiles(user_id) values(target) on conflict do nothing;
  select * into strict current_profile from public.staff_profiles where user_id=target for update;
  if current_profile.state<>'pending' or current_profile.approval_expires>clock_timestamp() then
    raise exception 'already authorized or unavailable'; end if;
  insert into public.staff_branch_roles(user_id,branch_id,role_code) values(target,location,desired_role)
    on conflict do nothing;
  if exists(select from public.staff_branch_roles g where g.user_id=target
     and (g.role_code is distinct from desired_role or g.branch_id<>location or g.revoked_at is not null))
    then raise exception 'membership conflict'; end if;
  update public.staff_profiles set approval_digest=sha256(convert_to(approval::text,'UTF8')),
    approval_expires=clock_timestamp()+interval '10 minutes', enrollment_session=null, claimed_at=null
    where user_id=target;
  return approval;
end $$;
revoke all on function clinic_private.approve_first_login(uuid,text,text) from public, anon, authenticated, service_role;

-- Only the signed-in, pre-approved identity can consume a code, once, on its live session.
create function clinic_private.begin_login(approval text) returns text
language plpgsql security definer set search_path = '' as $$
declare who uuid:=auth.uid(); sid uuid:=clinic_private.live_session(); p public.staff_profiles%rowtype;
begin
  if who is null or sid is null then return null; end if;
  select * into p from public.staff_profiles where user_id=who for update;
  if not found or p.state='suspended' or not exists (
    select from public.staff_branch_roles g join public.branches b on b.id=g.branch_id
    where g.user_id=who and g.revoked_at is null and b.active)
    or not exists(select from auth.sessions where id=sid and created_at>p.revoked_before)
    then return null; end if;
  if p.state='active' then
    return (select f.id::text from auth.mfa_factors f where f.user_id=who and f.id=p.approved_factor
      and f.factor_type::text='totp' and f.status::text='verified');
  end if;
  if p.state='pending' and p.approval_expires>clock_timestamp()
    and auth.jwt()->>'aal'='aal1' and length(approval)=36
    and p.approval_digest=sha256(convert_to(approval,'UTF8'))
    and not exists(select from auth.mfa_factors where user_id=who and status::text='verified') then
      update public.staff_profiles set approval_digest=null, enrollment_session=sid,
        approval_expires=least(approval_expires,clock_timestamp()+interval '5 minutes'),
        claimed_at=clock_timestamp() where user_id=who;
      return 'enroll';
  end if;
  return null;
end $$;
revoke all on function clinic_private.begin_login(text) from public, anon, authenticated, service_role;
grant execute on function clinic_private.begin_login(text) to authenticated;

create function clinic_private.finish_login(factor uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare who uuid:=auth.uid(); sid uuid:=clinic_private.live_session();
begin
  if who is null or sid is null or (auth.jwt()->>'aal') is distinct from 'aal2' then return false; end if;
  update public.staff_profiles p set state='active', approved_factor=factor, approval_expires=null,
    enrollment_session=null, claimed_at=null
    where p.user_id=who and p.state='pending' and p.enrollment_session=sid
      and p.approval_expires>clock_timestamp() and p.approval_digest is null
      and exists (select from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
        where s.id=sid and s.user_id=who and s.aal::text='aal2' and s.created_at>p.revoked_before
          and f.id=factor and f.status::text='verified' and f.factor_type::text='totp'
          and f.created_at >= p.claimed_at)
      and exists(select from public.staff_branch_roles g join public.branches b on b.id=g.branch_id
          where g.user_id=who and g.revoked_at is null and b.active);
  return found;
end $$;
revoke all on function clinic_private.finish_login(uuid) from public, anon, authenticated, service_role;
grant execute on function clinic_private.finish_login(uuid) to authenticated;

-- Data API wrappers run as the user. No caller can supply user ID, role or branch here.
create function public.clinic_begin_login(approval text) returns text
  language sql security invoker set search_path='' as $$ select clinic_private.begin_login(approval) $$;
create function public.clinic_finish_login(factor uuid) returns boolean
  language sql security invoker set search_path='' as $$ select clinic_private.finish_login(factor) $$;
revoke all on function public.clinic_begin_login(text),public.clinic_finish_login(uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.clinic_begin_login(text),public.clinic_finish_login(uuid) to authenticated;
