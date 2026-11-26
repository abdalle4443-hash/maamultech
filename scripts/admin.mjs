#!/usr/bin/env node
/**
 * Operator tool for things that cannot be done from the app (no email sending yet).
 *
 *   node --env-file=.env scripts/admin.mjs pending
 *   node --env-file=.env scripts/admin.mjs approve <school-id>
 *   node --env-file=.env scripts/admin.mjs reject <school-id>
 *   node --env-file=.env scripts/admin.mjs reset-password <email> [new-password]
 *   node --env-file=.env scripts/admin.mjs make-super-admin <email>
 *
 * `reset-password` without a password generates a random one and prints it once.
 * `make-super-admin` lets that person approve schools at /admin in the app.
 */
import { randomBytes, scrypt as scryptCb } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";

const scrypt = promisify(scryptCb);
const [command, arg1, arg2] = process.argv.slice(2);

function sslOption() {
  const mode = (process.env.DATABASE_SSL ?? "true").trim().toLowerCase();
  if (["false", "disable", "off"].includes(mode)) return false;
  if (mode === "no-verify") return { rejectUnauthorized: false };
  const ca = process.env.DATABASE_CA?.replace(/\\n/g, "\n");
  return ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true };
}

async function hash(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64);
  return `${salt}:${derived.toString("hex")}`;
}

function usage() {
  console.log(`Usage:
  pending
  approve <school-id>
  reject <school-id>
  reset-password <email> [new-password]
  make-super-admin <email>`);
  process.exit(1);
}

if (!process.env.DATABASE_URL) {
  console.error(
    "DATABASE_URL is missing. Run with: node --env-file=.env scripts/admin.mjs <command>",
  );
  process.exit(1);
}
if (!command) usage();

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: sslOption(), max: 1 });

async function review(schoolId, approve) {
  if (!schoolId) usage();
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select set_config('app.school_id', $1, true)", [schoolId]);
    const school = await client.query(
      "update schools set status = $2, updated_at = now() where id = $1 returning name",
      [schoolId, approve ? "active" : "rejected"],
    );
    if (!school.rowCount) throw new Error("School not found.");
    await client.query(
      "update school_memberships set status = $2 where school_id = $1 and role = 'school_admin'",
      [schoolId, approve ? "active" : "suspended"],
    );
    await client.query(
      "update school_applications set status = $2, reviewed_at = now() where school_id = $1",
      [schoolId, approve ? "approved" : "rejected"],
    );
    await client.query(
      "insert into school_audit_log (school_id, action, entity_type, entity_id, details) values ($1, $2, 'school', $3, $4::jsonb)",
      [
        schoolId,
        approve ? "school.approved" : "school.rejected",
        schoolId,
        JSON.stringify({ via: "cli" }),
      ],
    );
    await client.query("commit");
    console.log(`${approve ? "Approved" : "Rejected"}: ${school.rows[0].name}`);
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

try {
  if (command === "pending") {
    const r = await pool.query(
      `select s.id, s.name, u.email, a.created_at from school_applications a
         join schools s on s.id = a.school_id join app_users u on u.id = a.requested_by
        where a.status = 'pending' order by a.created_at`,
    );
    if (r.rowCount === 0) console.log("No schools are waiting for approval.");
    for (const row of r.rows)
      console.log(
        `${row.id}  ${row.name}  <${row.email}>  ${row.created_at.toISOString().slice(0, 10)}`,
      );
  } else if (command === "approve") {
    await review(arg1, true);
  } else if (command === "reject") {
    await review(arg1, false);
  } else if (command === "reset-password") {
    if (!arg1) usage();
    const password = arg2 ?? randomBytes(9).toString("base64url");
    if (password.length < 8) throw new Error("Password must contain at least 8 characters.");
    const email = arg1.trim().toLowerCase();
    const r = await pool.query(
      "update app_users set password_hash = $1 where email = $2 returning id",
      [await hash(password), email],
    );
    if (!r.rowCount) throw new Error("No account with that email.");
    await pool.query("delete from app_sessions where user_id = $1", [r.rows[0].id]);
    console.log(
      `Password for ${email} is now: ${password}\nAsk them to change it in Settings after signing in.`,
    );
  } else if (command === "make-super-admin") {
    if (!arg1) usage();
    const r = await pool.query(
      "update app_users set platform_role = 'super_admin' where email = $1 returning id",
      [arg1.trim().toLowerCase()],
    );
    if (!r.rowCount) throw new Error("No account with that email.");
    console.log("Done. They can now open /admin after signing in.");
  } else {
    usage();
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
