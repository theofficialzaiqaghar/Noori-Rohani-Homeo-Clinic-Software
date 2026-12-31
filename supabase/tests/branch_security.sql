-- Synthetic, transactional RLS test. Run as DB operator on the dedicated test project only.
begin;
set local statement_timeout='15s';
create function pg_temp.check_true(condition boolean, label text) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if condition is not true then raise exception 'Assertion failed: %',label; end if;
end $$;
create function pg_temp.denied(cmd text) returns void
language plpgsql security invoker set search_path='' as $$
begin
  begin execute cmd;
  exception when insufficient_privilege then return;
  end;
  raise exception 'Expected permission denial: %',cmd;
end $$;

-- No emails, passwords, live identities or usable secrets. Never commit these rows.
insert into auth.users(id,email_confirmed_at,created_at,updated_at,is_anonymous)
select ('13579ace-0000-4000-8000-00000000000'||n)::uuid, now(),now(),now(),false
from generate_series(1,3) n;
insert into auth.sessions(id,user_id,created_at,updated_at,aal)
select ('23579ace-0000-4000-8000-00000000000'||n)::uuid,
  ('13579ace-0000-4000-8000-00000000000'||n)::uuid,now(),now(),'aal1'
from generate_series(1,3) n;
do $$
begin
  perform set_config('test.ticket',clinic_private.approve_first_login(
    '13579ace-0000-4000-8000-000000000001','surjani','owner')::text,true);
  perform set_config('test.second',clinic_private.approve_first_login(
    '13579ace-0000-4000-8000-000000000002','liaquatabad','doctor')::text,true);
end $$;
set local role authenticated;
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000003","session_id":"23579ace-0000-4000-8000-000000000003","aal":"aal1"}';
select pg_temp.check_true(public.clinic_begin_login(current_setting('test.ticket')) is null,'unassigned identity is denied');
reset role;
set local request.jwt.claims='{}';
do $$
begin
  perform set_config('test.expired',clinic_private.approve_first_login(
    '13579ace-0000-4000-8000-000000000003','surjani','accountant')::text,true);
end $$;
update public.account_security set approval_expires=now()-interval '1 minute' where user_id='13579ace-0000-4000-8000-000000000003';
set local role authenticated;
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000003","session_id":"23579ace-0000-4000-8000-000000000003","aal":"aal1"}';
select pg_temp.check_true(public.clinic_begin_login(current_setting('test.expired')) is null,'expired supervisor approval');
reset role;
set local request.jwt.claims='{}';
set local role anon;
select pg_temp.denied('select * from public.branches');
select pg_temp.denied('select user_id from public.account_security');
select pg_temp.denied('select * from public.branch_access');
select pg_temp.denied('select * from public.roles');
select pg_temp.denied('select * from public.audit_events');
select pg_temp.denied('select public.clinic_begin_login(null)');
reset role;
set local role authenticated;
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000003","session_id":"23579ace-0000-4000-8000-000000000003","aal":"aal2","user_metadata":{"role":"owner"}}';
select pg_temp.check_true(not exists(select from public.branches),'pending user without approved MFA');
select pg_temp.check_true(public.clinic_begin_login(current_setting('test.ticket')) is null,'wrong account');
select pg_temp.denied('select clinic_private.approve_first_login(auth.uid(),''surjani'',''owner'')');
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000001","session_id":"23579ace-0000-4000-8000-000000000001","aal":"aal1"}';
select pg_temp.check_true(not exists(select from public.branch_access),'password only');
select pg_temp.check_true(public.clinic_begin_login(null) is null,'password cannot enroll');
select pg_temp.check_true(public.clinic_begin_login('00000000-0000-4000-8000-000000000000') is null,'wrong approval');
select pg_temp.check_true(public.clinic_begin_login(current_setting('test.ticket'))='enroll','approved identity');
select pg_temp.check_true(public.clinic_begin_login(current_setting('test.ticket')) is null,'no replay');
select pg_temp.check_true(not public.clinic_finish_login('33579ace-0000-4000-8000-000000000001'),'aal1 cannot activate');
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000002","session_id":"23579ace-0000-4000-8000-000000000002","aal":"aal1"}';
select pg_temp.check_true(public.clinic_begin_login(current_setting('test.second'))='enroll','second enrollment');
reset role;
-- Simulate Auth's successful verification. Only operator test fixtures touch Auth tables.
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at)
select ('33579ace-0000-4000-8000-00000000000'||n)::uuid,
('13579ace-0000-4000-8000-00000000000'||n)::uuid,'totp','verified',clock_timestamp(),clock_timestamp()
from generate_series(1,2) n;
update auth.sessions s set aal='aal2',factor_id=f.id from auth.mfa_factors f
where s.user_id=f.user_id and s.id in ('23579ace-0000-4000-8000-000000000001','23579ace-0000-4000-8000-000000000002');
set local role authenticated;
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000001","session_id":"23579ace-0000-4000-8000-000000000001","aal":"aal2"}';
select pg_temp.check_true(not exists(select from public.branches),'unapproved factor blocked');
select pg_temp.check_true(not public.clinic_finish_login('33579ace-0000-4000-8000-000000000002'),'wrong factor');
select pg_temp.check_true(public.clinic_finish_login('33579ace-0000-4000-8000-000000000001'),'activate first');
select pg_temp.check_true(not public.clinic_finish_login('33579ace-0000-4000-8000-000000000001'),'single activation');
select pg_temp.check_true((select count(*)=1 and min(code)='surjani' from public.branches),'Surjani only');
select pg_temp.check_true((select count(*)=1 and min(code)='owner' from public.roles),'only assigned role');
select pg_temp.check_true((select count(user_id)=1 from public.account_security),'own profile only');
select pg_temp.check_true((select count(*)=1 and min(role_code)='owner' from public.branch_access),'only own grant');
select pg_temp.check_true((select count(*) filter(where subject_id='13579ace-0000-4000-8000-000000000001')=4 and bool_and(branch_id=(select id from public.branches)) from public.audit_events),'owner sees own audit only');
select pg_temp.check_true((public.clinic_action('surjani','read','{}') ->> 'role')='owner','owner workspace');
select pg_temp.check_true(not (public.clinic_action('surjani','read','{}') ?| array['people','appointments','invoices','payments','security','activity']),'removed fields');
select pg_temp.denied('select public.clinic_action(''liaquatabad'',''read'',''{}'')');
select pg_temp.denied('select public.clinic_action(''surjani'',''staff'',''{}'')');
select pg_temp.denied('select public.clinic_action(''surjani'',''suspend'',''{}'')');
select pg_temp.denied('select public.clinic_action(''surjani'',''restore'',''{}'')');
select pg_temp.denied('select public.clinic_action(''surjani'',''revoke'',''{}'')');
select pg_temp.denied('select public.clinic_action(''surjani'',''branch'',''{}'')');
select pg_temp.denied('select public.clinic_action(''surjani'',''appointment'',''{}'')');
select pg_temp.denied('select public.clinic_action(''surjani'',''invoice'',''{}'')');
select pg_temp.denied('select public.clinic_action(''surjani'',''payment'',''{}'')');
select pg_temp.denied('select public.clinic_action(''surjani'',''reverse'',''{}'')');
select pg_temp.denied('select public.clinic_action(''surjani'',''adjust'',''{}'')');
select pg_temp.denied('select approval_digest from public.account_security');
select pg_temp.denied('update public.branches set active=false');
select pg_temp.denied('delete from public.roles');
select pg_temp.denied('update public.account_security set state=''active''');
select pg_temp.denied('delete from public.audit_events');
select pg_temp.denied('insert into public.audit_events default values');
select pg_temp.denied('insert into public.branch_access default values');
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000002","session_id":"23579ace-0000-4000-8000-000000000002","aal":"aal2","app_metadata":{"noori_branch_roles":{"surjani":"owner"}}}';
select pg_temp.check_true(public.clinic_finish_login('33579ace-0000-4000-8000-000000000002'),'activate second');
select pg_temp.check_true((select count(*)=1 and min(code)='liaquatabad' from public.branches),'Liaquatabad only');
select pg_temp.check_true((select count(*)=1 and min(role_code)='doctor' from public.branch_access),'ignore metadata');
select pg_temp.check_true(not exists(select from public.audit_events),'doctor cannot read audit');
select pg_temp.denied('update public.branch_access set role_code=''owner''');
select pg_temp.denied('update public.branch_access set branch_id=gen_random_uuid()');
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000001","session_id":"23579ace-0000-4000-8000-000000000002","aal":"aal2"}';
select pg_temp.check_true(not exists(select from public.branches),'mismatched session');
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000001","session_id":"23579ace-0000-4000-8000-000000000001","aal":"aal1"}';
select pg_temp.check_true(not exists(select from public.branches),'aal1 token even after activation');
select pg_temp.check_true(public.clinic_begin_login(null)='33579ace-0000-4000-8000-000000000001','returning factor');
reset role;
set local request.jwt.claims='{}';
savepoint disabled;
select pg_temp.denied('update public.branches set active=false where code=''liaquatabad''');
rollback to savepoint disabled;
update public.account_security set state='suspended',approved_factor=null where user_id='13579ace-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000002","session_id":"23579ace-0000-4000-8000-000000000002","aal":"aal2"}';
select pg_temp.check_true(not exists(select from public.branch_access),'suspended user');
rollback to savepoint disabled;
delete from auth.sessions where id='23579ace-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000002","session_id":"23579ace-0000-4000-8000-000000000002","aal":"aal2"}';
select pg_temp.check_true(not exists(select from public.branches),'deleted session');
rollback to savepoint disabled;
update auth.mfa_factors set status='unverified' where id='33579ace-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000002","session_id":"23579ace-0000-4000-8000-000000000002","aal":"aal2"}';
select pg_temp.check_true(not exists(select from public.branches),'removed factor');
rollback to savepoint disabled;
update public.branch_access set revoked_at=now() where user_id='13579ace-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000002","session_id":"23579ace-0000-4000-8000-000000000002","aal":"aal2"}';
select pg_temp.check_true(not exists(select from public.branches),'grant revoked');
reset role;
set local request.jwt.claims='{}';
update public.account_security set revoked_before=clock_timestamp() where user_id='13579ace-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claims='{"sub":"13579ace-0000-4000-8000-000000000001","session_id":"23579ace-0000-4000-8000-000000000001","aal":"aal2"}';
select pg_temp.check_true(not exists(select from public.branch_access),'session cutoff');
select pg_temp.check_true(not exists(select from public.audit_events),'no audit after cutoff');
reset role;
select 'branch security test reached final assertion' as database_test;
rollback;
