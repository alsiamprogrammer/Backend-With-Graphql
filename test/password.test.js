import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, verifyPassword } from "../dist/security/password.js";

test("password hashes verify without storing the original password", async () => {
  const password = "a-long-test-password";
  const hash = await hashPassword(password);

  assert.notEqual(hash, password);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword("not-the-password", hash), false);
});

test("malformed password hashes do not verify", async () => {
  assert.equal(await verifyPassword("password", "not-a-hash"), false);
  assert.equal(
    await verifyPassword("password", "scrypt$invalid$invalid$extra"),
    false,
  );
});
