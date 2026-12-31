import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { seed } from "./pg.js";

test("Lost phone with zero staff sessions requires a fresh supervised TOTP binding", async (t) => {
  const { db, act, sessions } = await seed();
  t.after(() => db.close());
  const person = sessions[1].user_id,
    old = sessions[1].factor_id;
  // The test-only Auth schema simulates provider effects. Production recovery uses the Auth dashboard.
  await db.query("delete from auth.sessions where user_id=$1", [person]);
  await db.query(
    "update account_security set state='suspended',approved_factor=null,revoked_before=clock_timestamp() where user_id=$1",
    [person],
  );
  await assert.rejects(act(2, "read"));
  const approve = () =>
    db.query(
      "select clinic_private.approve_first_login($1::uuid,'surjani','doctor') code",
      [person],
    );
  await assert.rejects(approve());
  await db.query("delete from auth.mfa_factors where user_id=$1", [person]);
  await assert.rejects(approve());
  await db.query(
    "update account_security set state='pending', revoked_before=clock_timestamp() where user_id=$1",
    [person],
  );
  const approval = (await approve()).rows[0].code,
    sid = randomUUID(),
    replacement = randomUUID();
  await db.query(
    "insert into auth.sessions(id,user_id,aal,created_at) values($1,$2,'aal1',clock_timestamp())",
    [sid, person],
  );
  async function asStaff(sql, args, aal) {
    return db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify({ sub: person, session_id: sid, aal }),
      ]);
      return (await tx.query(sql, args)).rows[0].decision;
    });
  }
  const begin = (code) =>
    asStaff("select clinic_begin_login($1) decision", [code], "aal1");
  assert.equal(await begin(null), null);
  assert.equal(await begin(approval), "enroll");
  assert.equal(await begin(approval), null);
  await db.query(
    "insert into auth.mfa_factors(id,user_id,factor_type,status,created_at) values($1,$2,'totp','verified',clock_timestamp())",
    [replacement, person],
  );
  await db.query(
    "update auth.sessions set aal='aal2',factor_id=$1 where id=$2",
    [replacement, sid],
  );
  const finish = (f) =>
    asStaff("select clinic_finish_login($1) decision", [f], "aal2");
  assert.equal(await finish(old), false);
  assert.equal(await finish(replacement), true);
  sessions[1].id = sid;
  assert.equal((await act(2, "read")).role, "doctor");
  await assert.rejects(act(2, "read", {}, "liaquatabad"));
});
test("All operational tables enforce RLS with no direct writes for users or guests", async (t) => {
  const { db } = await seed();
  t.after(() => db.close());
  let r = await db.query(
    `select relname,relrowsecurity,has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE') guest,has_table_privilege('authenticated',oid,'INSERT,UPDATE,DELETE') writes from pg_class where relnamespace='public'::regnamespace and relkind='r'`,
  );
  assert.deepEqual(
    r.rows.map((x) => x.relname).sort(),
    "account_security activity_log audit_events branch_access branches expenses inventory movements patients preferences prescriptions receipts roles visit_versions visits"
      .split(" ")
      .sort(),
  );
  for (const row of r.rows) {
    assert.equal(row.relrowsecurity, true, row.relname);
    assert.equal(row.guest, false, row.relname);
    assert.equal(row.writes, false, row.relname);
  }
  await db.exec("set role anon");
  await assert.rejects(
    db.query("select public.clinic_action('surjani','read','{}')"),
    { code: "42501" },
  );
});
