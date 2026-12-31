import test from "node:test";
import assert from "node:assert/strict";
import { seed } from "./pg.js";

test("password login requires explicit opt-in, signed password proof and a live owner grant per branch", async (t) => {
  const { db, sessions } = await seed();
  t.after(() => db.close());
  const s = sessions[0];
  await db.exec("update auth.sessions set aal='aal1',factor_id=null");
  const inspect = (u = s, method = "password") =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claims',$1,true)", [
        JSON.stringify({
          sub: u.user_id,
          session_id: u.id,
          aal: "aal1",
          amr: method ? [{ method }] : [],
        }),
      ]);
      return (
        await tx.query(
          "select clinic_begin_login(null) as gate,(select count(*)::int from branches) as n",
        )
      ).rows[0];
    });
  assert.equal((await inspect()).n, 0);
  await db.query(
    "update account_security set password_owner=true where user_id=$1",
    [s.user_id],
  );
  assert.deepEqual(await inspect(), { gate: "owner_password", n: 2 });
  for (const m of ["recovery", "magiclink", "otp", null])
    assert.equal((await inspect(s, m)).n, 0);
  assert.equal((await inspect(sessions[1])).n, 0);
  await db.query(
    "update account_security set approved_factor=null where user_id=$1",
    [s.user_id],
  );
  assert.deepEqual(await inspect(), { gate: "owner_password", n: 2 });
  await db.query(
    "update branch_access set role_code='doctor' where user_id=$1 and branch_id=(select id from branches where code='liaquatabad')",
    [s.user_id],
  );
  assert.equal((await inspect()).n, 1);
  await db.query(
    "update account_security set revoked_before=clock_timestamp() where user_id=$1",
    [s.user_id],
  );
  assert.equal((await inspect()).n, 0);
  await db.query(
    "update account_security set state='suspended' where user_id=$1",
    [s.user_id],
  );
  assert.equal(
    (
      await db.query(
        "select password_owner from account_security where user_id=$1",
        [s.user_id],
      )
    ).rows[0].password_owner,
    false,
  );
});
