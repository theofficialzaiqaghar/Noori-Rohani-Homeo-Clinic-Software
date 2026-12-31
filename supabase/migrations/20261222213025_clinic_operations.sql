-- Additive migration. All mutations go through one transaction and a fixed action list.
alter table public.branches add column address text, add column phone text;
create table public.staff_directory(
 branch_id uuid references public.branches not null, user_id uuid references public.staff_profiles not null,
 name text not null check(length(trim(name)) between 2 and 100), phone text,
 primary key(branch_id,user_id)
);
create table public.patients(
 id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches,
 number text unique not null default ('NR-'||upper(left(replace(gen_random_uuid()::text,'-',''),12))),
 name text not null check(length(trim(name)) between 2 and 120), guardian text,
 gender text not null check(gender in ('Female','Male','Other','Unspecified')),
 dob date, age integer check(age between 0 and 130), mobile text not null check(mobile ~ '^[+]?[0-9]{7,15}$'),
 whatsapp text check(whatsapp ~ '^[+]?[0-9]{7,15}$'), address text,city text,notes text,
 registered date not null default (now() at time zone 'Asia/Karachi')::date,version int default 1 not null,
 unique(branch_id,id),check(num_nonnulls(dob,age)=1 and (dob is null or dob between registered-interval '130 years' and registered))
);
create unique index patient_match on public.patients(branch_id, lower(regexp_replace(trim(name),'[[:space:]]+',' ','g')),right(mobile,10));
create index patient_phone on public.patients(branch_id,mobile);
create table public.appointments(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null,patient uuid not null,doctor uuid not null references public.staff_profiles,
 day date not null, slot time not null check(extract(second from slot)=0 and extract(minute from slot)::int%15=0 and slot<'24:00'),reason text not null check(length(trim(reason))>0),
 status text not null check(status in ('Scheduled','Confirmed','Completed','Cancelled','No-show')),version int not null default 1,
 foreign key(branch_id,patient) references public.patients(branch_id,id)
);
-- Fixed fifteen-minute slots, including across branch calendars.
create unique index appointment_slot on public.appointments(doctor,day,slot) where status not in ('Cancelled','No-show');
create index calendar_day on public.appointments(branch_id,day);
create table public.visits(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null,patient uuid not null,doctor uuid not null references public.staff_profiles,
 seen timestamp not null,complaint text not null check(length(trim(complaint))>0),symptoms text,history text,exam text,observations text,
 diagnosis text,plan text,followup date,notes text,version int not null default 1,
 foreign key(branch_id,patient) references public.patients(branch_id,id),unique(branch_id,id,patient),
 check(followup is null or followup>=seen::date)
);
create table public.visit_versions(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null,visit uuid not null,patient uuid not null,
 previous jsonb not null,actor uuid not null,changed timestamptz default now() not null,
 foreign key(branch_id,visit,patient) references public.visits(branch_id,id,patient)
);
create table public.prescriptions(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null,patient uuid not null,visit uuid not null,
 doctor uuid not null references public.staff_profiles,day date not null,medicines jsonb not null, notes text,
 foreign key(branch_id,visit,patient) references public.visits(branch_id,id,patient),
 check(jsonb_typeof(medicines)='array' and jsonb_array_length(medicines) between 1 and 40)
);
create table public.invoices(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null,patient uuid not null,visit uuid,
 number text unique not null default ('INV-'||upper(left(replace(gen_random_uuid()::text,'-',''),12))),
 day date not null,consultation numeric(12,2) not null,medicine numeric(12,2) not null,other numeric(12,2) not null,
 discount numeric(12,2) not null,total numeric(12,2) generated always as (consultation+medicine+other-discount) stored,
 foreign key(branch_id,patient) references public.patients(branch_id,id),
 foreign key(branch_id,visit,patient) references public.visits(branch_id,id,patient),unique(branch_id,id),
 check(least(consultation,medicine,other,discount)>=0 and discount<consultation+medicine+other and greatest(consultation,medicine,other,discount)<10000000000)
);
create table public.payments(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null,invoice uuid not null,
 day date not null,kind text not null check(kind in ('Payment','Reversal','Adjustment')),
 amount numeric(12,2) not null check(amount<>0 and abs(amount)<10000000000),method text,reference text,
 reversal uuid unique references public.payments,actor uuid not null,created timestamptz default now() not null,
 foreign key(branch_id,invoice) references public.invoices(branch_id,id)
);
create index invoice_ledger on public.payments(branch_id,invoice);
create table public.preferences(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null references public.branches,
 kind text not null check(kind in ('Category','Method')),name text not null check(length(trim(name)) between 2 and 60),
 unique(branch_id,kind,name)
);
insert into public.preferences(branch_id,kind,name)
select b.id,q.* from public.branches b cross join (values ('Method','Cash'),('Method','Bank transfer'),('Category','Supplies'),('Category','Rent'),('Category','Utilities'),('Category','Payroll'),('Category','Other')) q;
create table public.expenses(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null references public.branches,
 category text not null,description text not null check(trim(description)<>''),amount numeric(12,2) not null check(abs(amount)>0 and abs(amount)<10000000000),
 day date not null,method text not null,actor uuid not null,notes text,reversal uuid unique references public.expenses,
 unique(branch_id,id)
);
create table public.receipts(
 branch_id uuid not null, expense uuid primary key, jpeg bytea not null check(octet_length(jpeg) between 4 and 524288 and substring(jpeg,1,3)=decode('ffd8ff','hex') and substring(jpeg,octet_length(jpeg)-1)=decode('ffd9','hex')),
 foreign key(branch_id,expense) references public.expenses(branch_id,id)
);
create table public.inventory(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null references public.branches,
 name text not null,category text not null,brand text not null,supplier text not null,batch text not null,unit text not null,
 purchase numeric(12,2) not null,sale numeric(12,2) not null,quantity int not null default 0,minimum int not null,
 expiry date not null, unique(branch_id,id),unique(branch_id,name,brand,batch),
 check(least(purchase,sale,minimum,quantity)>=0 and greatest(purchase,sale)<10000000000 and trim(name)<>'' and trim(batch)<>'')
);
create table public.movements(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null,item uuid not null,
 kind text not null check(kind in ('Purchase','Usage','Adjustment')),delta int not null check(delta<>0),balance int not null check(balance>=0),
 cost numeric(12,2) not null,reason text not null check(trim(reason)<>''), actor uuid not null,created timestamptz default now() not null,
 foreign key(branch_id,item) references public.inventory(branch_id,id)
);
create table public.activity_log(
 id uuid primary key default gen_random_uuid(),branch_id uuid not null references public.branches,
 actor uuid not null,action text not null,record uuid,created timestamptz default now() not null
);
create index operational_audit on public.activity_log(branch_id,created desc);
create index visit_history on public.visits(branch_id,patient,seen);
create index rx_history on public.prescriptions(branch_id,patient,day);
create index visit_changes on public.visit_versions(branch_id,visit);
create index bill_history on public.invoices(branch_id,patient,day);
create index expense_history on public.expenses(branch_id,day);
create index movement_history on public.movements(branch_id,item,created);
alter table public.patients enable row level security;
revoke all on public.patients from public,anon,authenticated,service_role;
grant select on public.patients to authenticated;
create policy scoped_patients on public.patients for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner','doctor','receptionist')));
alter table public.appointments enable row level security;
revoke all on public.appointments from public,anon,authenticated,service_role;
grant select on public.appointments to authenticated;
create policy scoped_appointments on public.appointments for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner','doctor','receptionist')));
alter table public.visits enable row level security;
revoke all on public.visits from public,anon,authenticated,service_role;
grant select on public.visits to authenticated;
create policy scoped_visits on public.visits for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('doctor')));
alter table public.visit_versions enable row level security;
revoke all on public.visit_versions from public,anon,authenticated,service_role;
grant select on public.visit_versions to authenticated;
create policy scoped_visit_versions on public.visit_versions for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('doctor')));
alter table public.prescriptions enable row level security;
revoke all on public.prescriptions from public,anon,authenticated,service_role;
grant select on public.prescriptions to authenticated;
create policy scoped_prescriptions on public.prescriptions for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('doctor')));
alter table public.invoices enable row level security;
revoke all on public.invoices from public,anon,authenticated,service_role;
grant select on public.invoices to authenticated;
create policy scoped_invoices on public.invoices for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner','receptionist','accountant')));
alter table public.payments enable row level security;
revoke all on public.payments from public,anon,authenticated,service_role;
grant select on public.payments to authenticated;
create policy scoped_payments on public.payments for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner','receptionist','accountant')));
alter table public.preferences enable row level security;
revoke all on public.preferences from public,anon,authenticated,service_role;
grant select on public.preferences to authenticated;
create policy scoped_preferences on public.preferences for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner','receptionist','accountant')));
alter table public.expenses enable row level security;
revoke all on public.expenses from public,anon,authenticated,service_role;
grant select on public.expenses to authenticated;
create policy scoped_expenses on public.expenses for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner','accountant')));
alter table public.receipts enable row level security;
revoke all on public.receipts from public,anon,authenticated,service_role;
grant select on public.receipts to authenticated;
create policy scoped_receipts on public.receipts for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner','accountant')));
alter table public.inventory enable row level security;
revoke all on public.inventory from public,anon,authenticated,service_role;
grant select on public.inventory to authenticated;
create policy scoped_inventory on public.inventory for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner','doctor','accountant')));
alter table public.movements enable row level security;
revoke all on public.movements from public,anon,authenticated,service_role;
grant select on public.movements to authenticated;
create policy scoped_movements on public.movements for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner','accountant')));
alter table public.staff_directory enable row level security;
revoke all on public.staff_directory from public,anon,authenticated,service_role;
grant select on public.staff_directory to authenticated;
create policy scoped_staff_directory on public.staff_directory for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner')));
alter table public.activity_log enable row level security;
revoke all on public.activity_log from public,anon,authenticated,service_role;
grant select on public.activity_log to authenticated;
create policy scoped_activity_log on public.activity_log for select to authenticated using
 (branch_id in (select branch_id from clinic_private.my_grants() where role_code in ('owner')));

-- Restrict read projections for nonclinical and nonfinance roles.
create function clinic_private.workspace(b uuid, r text, me uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
select jsonb_build_object(
'me',me,'role',r,'branch',(select to_jsonb(v) from public.branches v where id=b),
'people',(select jsonb_agg(jsonb_build_object('id',g.user_id,'name',coalesce(d.name,initcap(g.role_code)||' '||left(g.user_id::text,6)),'role',g.role_code,
 'active',g.revoked_at is null and s.state='active') ||
 case when r='owner' or me=g.user_id then jsonb_build_object('email',u.email,'phone',d.phone,'state',s.state,'revoked',g.revoked_at,'enrolled',s.approved_factor is not null,'cutoff',s.revoked_before) else '{}'::jsonb end)
 from public.staff_branch_roles g join public.staff_profiles s using(user_id) join auth.users u on u.id=g.user_id
 left join public.staff_directory d on d.branch_id=g.branch_id and d.user_id=g.user_id where g.branch_id=b and (r in ('owner','accountant') or g.user_id=me or g.role_code='doctor')),
'patients',(select jsonb_agg(case when r='accountant' then jsonb_build_object('name',p.name,'id',p.id,'number',p.number,'registered',p.registered) else to_jsonb(p) end) from public.patients p where branch_id=b),
'appointments',(select jsonb_agg(a) from public.appointments a where branch_id=b and r<>'accountant'),
'visits',(select jsonb_agg(case when r='doctor' then to_jsonb(v) else jsonb_build_object('id',v.id,'patient',v.patient,'seen',v.seen,'doctor',v.doctor) end) from public.visits v where branch_id=b),
'versions',(select jsonb_agg(v) from public.visit_versions v where branch_id=b and r='doctor'),
'prescriptions',(select jsonb_agg(v) from public.prescriptions v where branch_id=b and r='doctor'),
'invoices',(select jsonb_agg(i) from public.invoices i where branch_id=b and r<>'doctor'),
'payments',(select jsonb_agg(p) from public.payments p where branch_id=b and r<>'doctor'),
'preferences',(select jsonb_agg(p) from public.preferences p where branch_id=b and r<>'doctor'),
'expenses',(select jsonb_agg(to_jsonb(e)||jsonb_build_object('attached',exists(select from public.receipts t where t.expense=e.id))) from public.expenses e where branch_id=b and r in ('owner','accountant')),
'inventory',(select jsonb_agg(i) from public.inventory i where branch_id=b and r<>'receptionist'),
'movements',(select jsonb_agg(m) from public.movements m where branch_id=b and r in ('owner','accountant')),
'activity',(select jsonb_agg(a) from public.activity_log a where branch_id=b and r='owner'),
'security',(select jsonb_agg(a) from public.audit_events a where branch_id=b and r='owner'))
$$;
revoke all on function clinic_private.workspace(uuid,text,uuid) from public,anon,authenticated,service_role;

create function clinic_private.operate(location text, op text, x jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 b uuid; r text; me uuid:=auth.uid(); k uuid:=nullif(x->>'id','')::uuid;
 p uuid:=nullif(x->>'patient','')::uuid; doc uuid:=nullif(x->>'doctor','')::uuid;
 v uuid:=nullif(x->>'visit','')::uuid; target uuid; inv uuid;
 d date:=nullif(x->>'day','')::date; today date:=(now() at time zone 'Asia/Karachi')::date;
 a numeric(12,2):=nullif(x->>'amount','')::numeric; bal numeric; delta int;
 m text:=trim(x->>'method'); kind text:=x->>'kind'; ref text:=trim(x->>'reference');
 prev public.payments%rowtype; stock public.inventory%rowtype; old_visit public.visits%rowtype;
 person uuid; result jsonb; old_role text;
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
 elsif op='appointment' and r in ('owner','doctor','receptionist') then
  if (r='doctor' and doc is distinct from me) or not exists(select from public.staff_branch_roles g join public.staff_profiles s using(user_id)
   where g.branch_id=b and g.user_id=doc and role_code='doctor' and revoked_at is null and s.state='active') then raise insufficient_privilege;end if;
  if k is null then
   insert into public.appointments(branch_id,patient,doctor,day,slot,reason,status) values(b,p,doc,d,(x->>'slot')::time,x->>'reason',x->>'status') returning id into k;
  else
   update public.appointments set doctor=doc,day=d,slot=(x->>'slot')::time,reason=x->>'reason',status=x->>'status',version=version+1
    where branch_id=b and id=k and patient=p and (r<>'doctor' or doctor=me) and version=(x->>'version')::int;
   if not found then raise exception 'stale';end if;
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

 elsif op='invoice' and r in ('owner','accountant','receptionist') then
  if d>today then raise exception 'invalid';end if;
  insert into public.invoices(branch_id,patient,visit,day,consultation,medicine,other,discount)
   values(b,p,v,d,(x->>'consultation')::numeric,(x->>'medicine')::numeric,(x->>'other')::numeric,(x->>'discount')::numeric) returning id into k;
 elsif op in ('payment','reverse','adjust') and (r in ('owner','accountant') or (r='receptionist' and op='payment')) then
  inv:=(x->>'invoice')::uuid;
  select total into bal from public.invoices where branch_id=b and id=inv and day<=d for update;
  if not found or d>today then raise exception 'invalid'; end if;
  select bal-coalesce(sum(amount),0) into bal from public.payments where branch_id=b and invoice=inv;
  if op='payment' then
   if a<=0 or not exists(select from public.preferences where branch_id=b and name=m and preferences.kind='Method') then raise exception 'invalid';end if;
   kind:='Payment';
  else
   if coalesce(ref,'')='' then raise exception 'invalid';end if;
   if op='reverse' then
    select * into prev from public.payments where branch_id=b and id=k and invoice=inv and payments.kind='Payment' and day<=d;
    if not found then raise exception 'invalid';end if;
    kind:='Reversal'; a:=-prev.amount;m:=prev.method;
   else
    kind:='Adjustment';m:=null;
   end if;
  end if;
  if a>bal then raise exception 'overpayment'; end if;
  insert into public.payments(branch_id,invoice,day,kind,amount,method,reference,reversal,actor) values(b,inv,d,kind,a,m,ref,prev.id,me) returning id into k;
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
 elsif op='branch' and r='owner' then
  update public.branches set phone=x->>'phone',address=x->>'address' where id=b;k:=b;
 elsif op in ('staff','suspend','restore','revoke') and r='owner' then
  -- Only confirmed Auth identities can be admitted. Owner grants remain operator-only.
  if op='staff' and k is null then
   select id into k from auth.users where lower(email)=lower(trim(x->>'email')) and email_confirmed_at is not null and deleted_at is null and is_anonymous is false;
   if k is null then raise exception 'identity_required';end if;
   if exists(select from public.staff_branch_roles where user_id=k and branch_id=b) then raise exception 'duplicate';end if;
   insert into public.staff_profiles(user_id) values(k) on conflict do nothing;
  elsif not exists(select from public.staff_branch_roles where branch_id=b and user_id=k) then raise insufficient_privilege;
  end if;
  perform 1 from public.staff_profiles where user_id=k for update;
  if k=me or exists(select from public.staff_branch_roles where user_id=k and role_code='owner') then raise insufficient_privilege;end if;
  if op='staff' then
   if (x->>'role') is null or (x->>'role') not in ('doctor','accountant','receptionist') then raise insufficient_privilege;end if;
   if exists(select from public.staff_profiles where user_id=k and state='pending') and exists(select from public.staff_branch_roles where user_id=k and branch_id<>b) then raise exception 'pending';end if;
   insert into public.staff_branch_roles(user_id,branch_id,role_code) values(k,b,x->>'role')
    on conflict(user_id,branch_id) do update set role_code=excluded.role_code;
   insert into public.staff_directory(branch_id,user_id,name,phone) values(b,k,trim(x->>'name'),x->>'phone')
    on conflict(branch_id,user_id) do update set name=excluded.name,phone=excluded.phone;
  elsif op='suspend' then
   update public.staff_branch_roles set revoked_at=clock_timestamp() where user_id=k and branch_id=b;
  elsif op='restore' then
   update public.staff_branch_roles set revoked_at=null where user_id=k and branch_id=b;
  else
   if exists(select from public.staff_branch_roles t where t.user_id=k and t.revoked_at is null and not exists(select from clinic_private.my_grants() g where g.branch_id=t.branch_id and g.role_code='owner')) then raise insufficient_privilege; end if;
   update public.staff_profiles set revoked_before=clock_timestamp() where user_id=k;
  end if;
 else raise insufficient_privilege;
 end if;
 insert into public.activity_log(branch_id,actor,action,record) values(b,me,op,k);
 return jsonb_build_object('id',k);
end $$;
revoke all on function clinic_private.operate(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function clinic_private.operate(text,text,jsonb) to authenticated;
create function public.clinic_action(location text,op text,x jsonb)
 returns jsonb language sql security invoker set search_path=''
 as $$ select clinic_private.operate(location,op,x) $$;
revoke all on function public.clinic_action(text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.clinic_action(text,text,jsonb) to authenticated;
