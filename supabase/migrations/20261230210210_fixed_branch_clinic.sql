-- Apply as a single transaction. Keep authentication, RLS, clinical and expense history.
-- Refuse to remove populated tables, including records created during the cutover.
do $$
begin
 lock table public.branches, public.appointments, public.invoices, public.payments, public.staff_directory in access exclusive mode;
 if exists(select from public.appointments) or exists(select from public.invoices)
    or exists(select from public.payments) or exists(select from public.staff_directory) then
    raise exception 'Archive populated records before retiring these modules';
 end if;
 if (select count(*) from public.branches)<>2 or
    (select count(*) from public.branches where active and
      (code,name) in (('surjani','Surjani Town Branch'),('liaquatabad','Liaquatabad Town Branch')))<>2 then
   raise exception 'Expected the two active clinic branches';
 end if;
end $$;

drop trigger audit_branch on public.branches;
create function clinic_private.fixed_branches() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 raise insufficient_privilege using message='Clinic branches are permanent';
end $$;
revoke all on function clinic_private.fixed_branches() from public, anon, authenticated, service_role;
create trigger fixed_branches before insert or update or delete or truncate on public.branches
for each statement execute function clinic_private.fixed_branches();

-- Preserve the actual account/session bindings and each branch grant in place.
alter table public.staff_profiles rename to account_security;
alter table public.staff_branch_roles rename to branch_access;
-- Rebind stored function bodies. Existing EXECUTE restrictions, FKs and policies remain.
create or replace function clinic_private.record_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare action text; subject uuid; location uuid;
begin
  if tg_table_name = 'branch_access' then
    if tg_op='DELETE' then
      location:=old.branch_id; subject:=old.user_id; action:='revoke';
    else
      if tg_op='UPDATE' and (old.branch_id<>new.branch_id or old.user_id<>new.user_id) then
        raise exception 'revoke and grant separately';
      end if;
      location:=new.branch_id; subject:=new.user_id;
      action:=case when new.revoked_at is not null then 'revoke' when tg_op='INSERT' then 'grant' else 'change' end;
    end if;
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
        from public.branch_access g where g.user_id=subject and g.revoked_at is null;
  end if;
  return null;
end $$;
create or replace function clinic_private.approve_first_login(target uuid, branch_code text, desired_role text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  location uuid; approval uuid:=gen_random_uuid(); current_profile public.account_security%rowtype;
begin
  if auth.uid() is not null then raise exception 'operator session required'; end if;
  select b.id into strict location from public.branches b where b.code=branch_code and b.active;
  if not exists(select from auth.users u where u.id=target and u.email_confirmed_at is not null
     and u.is_anonymous is false and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now()))
    or exists(select from auth.mfa_factors f where f.user_id=target and f.status::text='verified')
    then raise exception 'not eligible for initial enrollment'; end if;
  insert into public.account_security(user_id) values(target) on conflict do nothing;
  select * into strict current_profile from public.account_security where user_id=target for update;
  if current_profile.state<>'pending' or current_profile.approval_expires>clock_timestamp() then
    raise exception 'already authorized or unavailable'; end if;
  insert into public.branch_access(user_id,branch_id,role_code) values(target,location,desired_role)
    on conflict do nothing;
  if exists(select from public.branch_access g where g.user_id=target
     and (g.role_code is distinct from desired_role or g.branch_id<>location or g.revoked_at is not null))
    then raise exception 'membership conflict'; end if;
  update public.account_security set approval_digest=sha256(convert_to(approval::text,'UTF8')),
    approval_expires=clock_timestamp()+interval '10 minutes', enrollment_session=null, claimed_at=null
    where user_id=target;
  return approval;
end $$;
create or replace function clinic_private.begin_login(approval text) returns text
language plpgsql security definer set search_path = '' as $$
declare who uuid:=auth.uid(); sid uuid:=clinic_private.live_session(); p public.account_security%rowtype;
begin
  if who is null or sid is null then return null; end if;
  select * into p from public.account_security where user_id=who for update;
  if not found or p.state='suspended' or not exists (
    select from public.branch_access g join public.branches b on b.id=g.branch_id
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
      update public.account_security set approval_digest=null, enrollment_session=sid,
        approval_expires=least(approval_expires,clock_timestamp()+interval '5 minutes'),
        claimed_at=clock_timestamp() where user_id=who;
      return 'enroll';
  end if;
  return null;
end $$;
create or replace function clinic_private.finish_login(factor uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare who uuid:=auth.uid(); sid uuid:=clinic_private.live_session();
begin
  if who is null or sid is null or (auth.jwt()->>'aal') is distinct from 'aal2' then return false; end if;
  update public.account_security p set state='active', approved_factor=factor, approval_expires=null,
    enrollment_session=null, claimed_at=null
    where p.user_id=who and p.state='pending' and p.enrollment_session=sid
      and p.approval_expires>clock_timestamp() and p.approval_digest is null
      and exists (select from auth.sessions s join auth.mfa_factors f on f.id=s.factor_id and f.user_id=s.user_id
        where s.id=sid and s.user_id=who and s.aal::text='aal2' and s.created_at>p.revoked_before
          and f.id=factor and f.status::text='verified' and f.factor_type::text='totp'
          and f.created_at >= p.claimed_at)
      and exists(select from public.branch_access g join public.branches b on b.id=g.branch_id
          where g.user_id=who and g.revoked_at is null and b.active);
  return found;
end $$;
create or replace function clinic_private.my_grants() returns table(branch_id uuid,role_code text)
language sql stable security definer set search_path='' as $$
 select g.branch_id,g.role_code
 from public.account_security p
 join public.branch_access g on g.user_id=p.user_id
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

-- Self account and record attribution only. Never return an account directory.
create or replace function clinic_private.workspace(b uuid, r text, me uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
select jsonb_build_object(
'me',me,'role',r,'branch',(select to_jsonb(v) from public.branches v where id=b),
'account',(select jsonb_build_object('name',initcap(r)||' '||left(me::text,6),'email',u.email) from auth.users u where u.id=me),
'attribution',(select jsonb_object_agg(t.actor, t.label) from (
 select distinct doctor as actor,'Doctor '||left(doctor::text,6) as label from public.visits where branch_id=b
 union
 select distinct actor, 'Account '||left(actor::text,6) from public.expenses where branch_id=b and r in ('owner','accountant')
 union
 select distinct actor, 'Account '||left(actor::text,6) from public.movements where branch_id=b and r in ('owner','accountant')
) t),
'patients',(select jsonb_agg(case when r='accountant' then jsonb_build_object('name',p.name,'id',p.id,'number',p.number,'registered',p.registered) else to_jsonb(p) end) from public.patients p where branch_id=b),
'visits',(select jsonb_agg(case when r='doctor' then to_jsonb(v) else jsonb_build_object('id',v.id,'patient',v.patient,'seen',v.seen,'doctor',v.doctor) end) from public.visits v where branch_id=b),
'versions',(select jsonb_agg(v) from public.visit_versions v where branch_id=b and r='doctor'),
'prescriptions',(select jsonb_agg(v) from public.prescriptions v where branch_id=b and r='doctor'),
'preferences',(select jsonb_agg(p) from public.preferences p where branch_id=b and r in ('owner','accountant')),
'expenses',(select jsonb_agg(to_jsonb(e)||jsonb_build_object('attached',exists(select from public.receipts t where t.expense=e.id))) from public.expenses e where branch_id=b and r in ('owner','accountant')),
'inventory',(select jsonb_agg(i) from public.inventory i where branch_id=b and r<>'receptionist'),
'movements',(select jsonb_agg(m) from public.movements m where branch_id=b and r in ('owner','accountant')))
$$;

alter policy scoped_preferences on public.preferences using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner','accountant')));

create or replace function clinic_private.operate(location text, op text, x jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 b uuid; r text; me uuid:=auth.uid(); k uuid:=nullif(x->>'id','')::uuid;
 p uuid:=nullif(x->>'patient','')::uuid;
 v uuid:=nullif(x->>'visit','')::uuid;
 d date:=nullif(x->>'day','')::date; today date:=(now() at time zone 'Asia/Karachi')::date;
 a numeric(12,2):=nullif(x->>'amount','')::numeric; delta int;
 m text:=trim(x->>'method'); kind text:=x->>'kind'; ref text:=trim(x->>'reference');
 stock public.inventory%rowtype; old_visit public.visits%rowtype;
 result jsonb;
begin
 select g.branch_id,g.role_code into b,r from clinic_private.my_grants() g join public.branches t on t.id=g.branch_id where t.code=location;
 if b is null or op is null or x is null or jsonb_typeof(x)<>'object' then raise insufficient_privilege; end if;
 if pg_catalog.octet_length(x::text)>(case when op='expense' then 750000 else 40000 end) then raise exception 'invalid'; end if;
 if op='read' then return clinic_private.workspace(b,r,me); end if;
 if op='receipt' and r in ('owner','accountant') then
  select to_jsonb(encode(jpeg,'base64')) into result from public.receipts where expense=k and branch_id=b;
  if result is null then raise insufficient_privilege; end if; return result;
 end if;
 if op='login' then k:=me;
 elsif op='patient' and r in ('owner','receptionist') then
  if k is null then
   insert into public.patients(branch_id,name,guardian,gender,dob,age,mobile,whatsapp,address,city,notes)
   values (b,trim(x->>'name'),x->>'guardian',x->>'gender',nullif(x->>'dob','')::date,nullif(x->>'age','')::int,x->>'mobile',nullif(x->>'whatsapp',''),x->>'address',x->>'city',x->>'notes') returning id into k;
  else
   update public.patients set name=trim(x->>'name'),guardian=x->>'guardian',gender=x->>'gender',dob=nullif(x->>'dob','')::date,age=nullif(x->>'age','')::int,
    mobile=x->>'mobile',whatsapp=nullif(x->>'whatsapp',''),address=x->>'address',city=x->>'city',notes=x->>'notes',version=version+1
    where branch_id=b and id=k and version=(x->>'version')::int;
   if not found then raise exception 'stale'; end if;
  end if;
 elsif op='visit' and r='doctor' then
  if (x->>'seen')::timestamp>(now() at time zone 'Asia/Karachi')+interval '5 minutes' then raise exception 'invalid';end if;
  if k is null then
   insert into public.visits(branch_id,patient,doctor,seen,complaint,symptoms,history,exam,observations,diagnosis,plan,followup,notes)
    values(b,p,me,(x->>'seen')::timestamp,x->>'complaint',x->>'symptoms',x->>'history',x->>'exam',x->>'observations',x->>'diagnosis',x->>'plan',nullif(x->>'followup','')::date,x->>'notes') returning id into k;
  else
   select * into old_visit from public.visits where id=k and branch_id=b and patient=p and doctor=me and version=(x->>'version')::int for update;
   if not found then raise exception 'stale'; end if;
   insert into public.visit_versions(branch_id,visit,patient,actor,previous) values(b,k,p,me,to_jsonb(old_visit));
   update public.visits set seen=(x->>'seen')::timestamp,complaint=x->>'complaint',symptoms=x->>'symptoms',history=x->>'history',exam=x->>'exam',
    observations=x->>'observations',diagnosis=x->>'diagnosis',plan=x->>'plan',followup=nullif(x->>'followup','')::date,notes=x->>'notes',version=version+1 where id=k;
  end if;
 elsif op='prescription' and r='doctor' then
  if not exists(select from public.visits where branch_id=b and id=v and patient=p and doctor=me and seen::date<=d)
   or d>today or exists(select from jsonb_array_elements(x->'medicines') z cross join unnest(array['name','type','dosage','frequency','duration','instructions']) field
    where jsonb_typeof(z->field) is distinct from 'string' or trim(z->>field)='') then raise exception 'invalid';end if;
  insert into public.prescriptions(branch_id,patient,visit,doctor,day,medicines,notes) values(b,p,v,me,d,x->'medicines',x->>'notes') returning id into k;
 elsif op='expense' and r in ('owner','accountant') then
  if d>today or a<=0 or not exists(select from public.preferences where branch_id=b and preferences.kind='Method' and name=m)
     or not exists(select from public.preferences where branch_id=b and preferences.kind='Category' and name=x->>'category') then raise exception 'invalid'; end if;
  insert into public.expenses(branch_id,category,description,amount,day,method,actor,notes)
   values(b,x->>'category',x->>'description',a,d,m,me,x->>'notes') returning id into k;
  if nullif(x->>'receipt','') is not null then insert into public.receipts values(b,k,decode(x->>'receipt','base64')); end if;
 elsif op='voidExpense' and r in ('owner','accountant') then
  if coalesce(ref,'')='' then raise exception 'invalid';end if;
  insert into public.expenses(branch_id,category,description,amount,day,method,actor,notes,reversal)
    select b,category,description,-amount,today,method,me,ref,id from public.expenses where branch_id=b and id=k and amount>0 returning id into k;
  if not found then raise exception 'invalid';end if;
 elsif op='preference' and r in ('owner','accountant') then
  insert into public.preferences(branch_id,kind,name) values(b,kind,trim(x->>'name')) returning id into k;
 elsif op='item' and r in ('owner','accountant') then
  insert into public.inventory(branch_id,name,category,brand,supplier,batch,unit,purchase,sale,minimum,expiry)
   values(b,trim(x->>'name'),x->>'category',x->>'brand',x->>'supplier',trim(x->>'batch'),x->>'unit',(x->>'purchase')::numeric,(x->>'sale')::numeric,(x->>'minimum')::int,(x->>'expiry')::date) returning id into k;
 elsif op='stock' and r in ('owner','accountant') then
  select * into stock from public.inventory where id=k and branch_id=b for update;
  if not found then raise insufficient_privilege;end if;
  delta:=(x->>'quantity')::int;
  if kind='Usage' and stock.expiry<today then raise exception 'expired_batch';end if;
  if kind<>'Adjustment' and delta<1 then raise exception 'invalid';end if;
  if kind='Usage' then delta:=-delta;end if;
  if stock.quantity+delta<0 then raise exception 'insufficient';end if;
  update public.inventory set quantity=quantity+delta where branch_id=b and id=k;
  insert into public.movements(branch_id,item,kind,delta,balance,cost,reason,actor)
   values(b,k,kind,delta,stock.quantity+delta,stock.purchase,x->>'reason',me);
 else raise insufficient_privilege;
 end if;
 insert into public.activity_log(branch_id,actor,action,record) values(b,me,op,k);
 return jsonb_build_object('id',k);
end $$;

-- Deliberately no CASCADE. Stop on unexpected dependencies.
drop table public.payments;
drop table public.invoices;
drop table public.appointments;
drop table public.staff_directory;
notify pgrst, 'reload schema';
