import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
export async function initDb() {
  const db = new PGlite();

  await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key,email text,email_confirmed_at timestamptz,created_at timestamptz,updated_at timestamptz,is_anonymous boolean,deleted_at timestamptz,banned_until timestamptz);
  create table auth.sessions (id uuid primary key,user_id uuid,aal text,factor_id uuid,not_after timestamptz,created_at timestamptz,updated_at timestamptz);
  create table auth.mfa_factors(id uuid primary key,user_id uuid,created_at timestamptz,updated_at timestamptz,factor_type text,status text);
  create function auth.jwt() returns jsonb stable language sql as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
  create function auth.uid() returns uuid stable language sql as $$ select (auth.jwt()->>'sub')::uuid $$;
  grant usage on schema auth to authenticated,anon;
  alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
 `);
  for (const file of readdirSync("supabase/migrations")
    .filter((x) => x.endsWith(".sql"))
    .sort()) {
    await db.exec(readFileSync("supabase/migrations/" + file, "utf8"));
  }

  return db;
}
export async function seed() {
  const db = await initDb();
  await db.exec(`
insert into auth.users (id,email,email_confirmed_at,is_anonymous)
select ('10000000-0000-4000-8000-00000000000'||n)::uuid,'synthetic'||n||'@example.invalid',now(),false from generate_series(1,6) n;
insert into auth.sessions(id,user_id,aal,factor_id,created_at) select gen_random_uuid(),id,'aal2',gen_random_uuid(),now() from auth.users;
insert into auth.mfa_factors(id,user_id,factor_type,status) select factor_id,user_id,'totp','verified' from auth.sessions;
insert into account_security(user_id,state,approved_factor) select user_id,'active',factor_id from auth.sessions where right(user_id::text,1)!='6';
insert into branch_access(user_id,branch_id,role_code)
select user_id,b.id,case right(user_id::text,1) when '1' then 'owner' when '2' then 'doctor' when '3' then 'receptionist' when '4' then 'accountant' else 'doctor' end from account_security cross join branches b where b.code='surjani' and right(user_id::text,1)!='5' or b.code='liaquatabad' and right(user_id::text,1) in ('1','5');
`);
  const sessions = (
    await db.query("select * from auth.sessions order by user_id")
  ).rows;
  async function act(user, op, x = {}, location = "surjani", aal = "aal2") {
    let s = sessions[user - 1];
    try {
      return await db.transaction(async (t) => {
        await t.exec("set local role authenticated");
        await t.query("select set_config('request.jwt.claims',$1,true)", [
          JSON.stringify({ sub: s.user_id, session_id: s.id, aal }),
        ]);
        return (
          await t.query(
            "select public.clinic_action($1,$2,$3::jsonb) as data",
            [location, op, JSON.stringify(x)],
          )
        ).rows[0].data;
      });
    } catch (e) {
      e.message += " " + (e.where || "");
      throw e;
    }
  }
  return { db, act, sessions };
}
