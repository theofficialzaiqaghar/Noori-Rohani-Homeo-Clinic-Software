-- Only a trusted operator may opt a named identity in. No implicit change for existing or future owners.
alter table public.staff_profiles add column password_owner boolean not null default false;
alter table public.staff_profiles drop constraint staff_profiles_check;
alter table public.staff_profiles add constraint staff_active_binding check (
 (state='active' and (approved_factor is not null or password_owner))
 or (state<>'active' and approved_factor is null and not password_owner)
);
-- Suspension/recovery always clears the exception, even for older operator scripts.
create function clinic_private.clear_owner_mode() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if new.state<>'active' then new.password_owner:=false;end if;
 return new;
end $$;
revoke all on function clinic_private.clear_owner_mode() from public, anon, authenticated, service_role;
create trigger clear_owner_mode before update on public.staff_profiles
 for each row execute function clinic_private.clear_owner_mode();

create or replace function clinic_private.my_grants() returns table(branch_id uuid,role_code text)
language sql stable security definer set search_path='' as $$
 select g.branch_id,g.role_code
 from public.staff_profiles p
 join public.staff_branch_roles g on g.user_id=p.user_id
 join public.branches b on b.id=g.branch_id
 join auth.sessions s on s.user_id=p.user_id and s.id=clinic_private.live_session()
 left join auth.mfa_factors f on f.user_id=p.user_id and f.id=p.approved_factor and f.id=s.factor_id
 where p.user_id=auth.uid() and p.state='active' and b.active and g.revoked_at is null
 and s.created_at>p.revoked_before and (
    (p.password_owner and g.role_code='owner' and s.aal::text='aal1'
     and auth.jwt()->>'aal'='aal1' and (auth.jwt()->'amr') @> '[{"method":"password"}]'::jsonb)
    or (auth.jwt()->>'aal'='aal2' and s.aal::text='aal2'
      and f.factor_type::text='totp' and f.status::text='verified')
 )
$$;
create or replace function public.clinic_begin_login(approval text) returns text
language sql security invoker set search_path='' as $$
 select case when auth.jwt()->>'aal'='aal1' and exists(
    select 1 from clinic_private.my_grants() where role_code='owner'
 ) then 'owner_password' else clinic_private.begin_login(approval) end
$$;
