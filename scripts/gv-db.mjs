import { readFile } from "node:fs/promises";
import { Pool } from "pg";

if (!process.env.GV_MIGRATION_DATABASE_URL) throw new Error("Set GV_MIGRATION_DATABASE_URL for the intended environment.");
const [command, ...args] = process.argv.slice(2);
const pool = new Pool({ connectionString: process.env.GV_MIGRATION_DATABASE_URL });
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(3967102)");
  if (command === "migrate") {
    await client.query(await readFile(new URL("../db/001-platform.sql", import.meta.url), "utf8"));
    await client.query(await readFile(new URL("../db/002-operations.sql", import.meta.url), "utf8"));
  } else if (command === "seed-content") {
    const {seedContent}=await import("./gv-seed-content.mjs");
    console.log(JSON.stringify(await seedContent(client)));
  } else if (command === "bootstrap") {
    const email = process.env.GV_BOOTSTRAP_EMAIL?.trim().toLowerCase();
    const name = args.join(" ").trim();
    if (!email?.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/) || !name || name.length > 120) throw new Error("Provide an authorized bootstrap email through the environment and the account name as arguments.");
    const used = await client.query("SELECT 1 FROM gv.settings WHERE key = 'bootstrap-completed'");
    if (used.rowCount) throw new Error("Technical bootstrap has already been performed.");
    const row = await client.query("INSERT INTO gv.account(email,display_name,status,invitation_expires) VALUES ($1,$2,'invited',now()+interval '72 hours') RETURNING id", [email,name]);
    await client.query("INSERT INTO gv.assignment(account_id,bundle) VALUES ($1,'technical')", [row.rows[0].id]);
    await client.query("INSERT INTO gv.settings(key,value) VALUES ('bootstrap-completed','true')");
    await client.query("INSERT INTO gv.audit(action,subject) VALUES ('technical-bootstrap',$1)", [row.rows[0].id]);
  } else {
    throw new Error("Use migrate, seed-content or bootstrap.");
  }
  await client.query("COMMIT");
  console.log(`GV database ${command} complete.`);
} catch (error) {
  await client.query("ROLLBACK");
  console.error(error instanceof Error ? error.message : "Database operation failed.");
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
