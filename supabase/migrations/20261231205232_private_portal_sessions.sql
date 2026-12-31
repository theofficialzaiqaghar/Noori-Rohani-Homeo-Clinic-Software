-- Opaque ciphertext and short-lived throttle counters only. No application role
-- can read these tables. The server supplies a separate 256-bit capability.
create schema clinic_runtime;
revoke all on schema clinic_runtime from public, anon, authenticated, service_role;
grant usage on schema clinic_runtime to anon;

create table clinic_runtime.credentials (
  singleton boolean primary key default true check (singleton),
  fingerprint bytea not null check (octet_length(fingerprint)=32)
);
create table clinic_runtime.sessions (
  handle text primary key, payload text not null, expires timestamptz not null
);
create index session_expiry on clinic_runtime.sessions(expires);
create table clinic_runtime.throttles (
  handle text primary key, hits bigint not null, expires timestamptz not null
);
create index throttle_expiry on clinic_runtime.throttles(expires);

alter table clinic_runtime.credentials enable row level security;
alter table clinic_runtime.sessions enable row level security;
alter table clinic_runtime.throttles enable row level security;
revoke all on all tables in schema clinic_runtime from public, anon, authenticated, service_role;

create function clinic_runtime.run(operation text, handle_key text, ttl_ms int, expected text, replacement text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  supplied text:=nullif(current_setting('request.headers',true),'')::jsonb->>'x-clinic-store';
  stamp timestamptz:=clock_timestamp();
  expiry timestamptz;
  total bigint;
  payload_value text;
begin
  if supplied is null or length(supplied)<>64 or not exists(
    select from clinic_runtime.credentials where fingerprint=sha256(convert_to(supplied,'UTF8'))
  ) then raise insufficient_privilege; end if;
  if operation='ready' then return 'true'::jsonb;end if;
  if handle_key is null or handle_key !~ '^[0-9a-f]{64}$' then raise insufficient_privilege;end if;
  if operation='read' then
    select payload into payload_value from clinic_runtime.sessions where handle=handle_key and expires>stamp;
    return jsonb_build_object('value',payload_value);
  elsif operation='remove' then
    delete from clinic_runtime.sessions where handle=handle_key;
    return 'true'::jsonb;
  elsif operation='decrement' then
    update clinic_runtime.throttles set hits=greatest(0,hits-1) where handle=handle_key and expires>stamp;
    return 'true'::jsonb;
  elsif operation='reset' then
    delete from clinic_runtime.throttles where handle=handle_key;
    return 'true'::jsonb;
  end if;
  if ttl_ms is null or ttl_ms not between 1 and 28800000 then raise insufficient_privilege;end if;
  expiry:=stamp+ttl_ms*interval '1 millisecond';
  if operation='cas' then
    if replacement is null or length(replacement) not between 32 and 65536 then raise insufficient_privilege;end if;
    if expected is null then
      insert into clinic_runtime.sessions(handle,payload,expires) values(handle_key,replacement,expiry)
      on conflict(handle) do nothing;
    else
      update clinic_runtime.sessions set payload=replacement,expires=expiry
      where handle=handle_key and payload=expected and expires>clock_timestamp();
    end if;
    return to_jsonb(found);
  elsif operation='increment' then
    -- Reclaim expired rows in bounded batches. Concurrent requests skip locked rows.
    delete from clinic_runtime.sessions where handle in (
      select handle from clinic_runtime.sessions where expires<=stamp order by expires limit 32 for update skip locked
    );
    delete from clinic_runtime.throttles where handle in (
      select handle from clinic_runtime.throttles where expires<=stamp order by expires limit 32 for update skip locked
    );
    insert into clinic_runtime.throttles as t(handle,hits,expires) values(handle_key,1,expiry)
      on conflict(handle) do update set
        hits=case when t.expires<=stamp then 1 else t.hits+1 end,
        expires=case when t.expires<=stamp then excluded.expires else t.expires end
      returning hits,expires into total,expiry;
    return jsonb_build_object('totalHits',total,'until',expiry);
  end if;
  raise insufficient_privilege;
end $$;
revoke all on function clinic_runtime.run(text,text,int,text,text) from public,anon,authenticated,service_role;
grant execute on function clinic_runtime.run(text,text,int,text,text) to anon;
create function public.clinic_runtime_op(operation text, handle_key text, ttl_ms int, expected text, replacement text)
returns jsonb language sql security invoker set search_path='' as $$
  select clinic_runtime.run(operation,handle_key,ttl_ms,expected,replacement)
$$;
revoke all on function public.clinic_runtime_op(text,text,int,text,text) from public,anon,authenticated,service_role;
grant execute on function public.clinic_runtime_op(text,text,int,text,text) to anon;
notify pgrst, 'reload schema';
