// Neon Realtime live-query demo for the `live_pings` table (Alembic migration b4283275e615).
//
// Run from the repo root, against a branch with Realtime on and the migration applied:
//   node --env-file=.env.local realtime/live-demo.mjs
//
// Two roles, as in a real app:
//   1. Trusted server: seals the query with NEON_REALTIME_SECRET (the secret never leaves it).
//   2. Client: knows only NEON_REALTIME_URL and the sealed query; it subscribes and prints changes.
// Then it inserts one row and waits until the subscriber receives it. Prints no secrets.
import { randomUUID } from "node:crypto"

import { createRealtimeClient } from "@neon/realtime/client"
import { createRealtime, rawSql } from "@neon/realtime/server"
import pg from "pg"

const { DATABASE_URL, NEON_REALTIME_SECRET, NEON_REALTIME_URL } = process.env
if (!DATABASE_URL || !NEON_REALTIME_SECRET || !NEON_REALTIME_URL) {
  throw new Error("Run `neon env pull --service postgres --service realtime` first (.env.local).")
}
const database = new URL(DATABASE_URL).pathname.slice(1)

// --- 1. Trusted server: define and seal the live query -----------------------------
const realtime = createRealtime({ secret: NEON_REALTIME_SECRET, db: database })
// Read-only and deterministic; keyed by the primary key.
const recentPings = () =>
  rawSql(`SELECT id, message, created_at FROM live_pings ORDER BY created_at DESC LIMIT 20`)
const sealed = await realtime.seal({ query: recentPings() })
console.log(`server: sealed the query (expires in ${Math.round((sealed.expiresAt - Date.now()) / 1000)} s)`)

// --- 2. Client: subscribe with the sealed query only -------------------------------
const client = createRealtimeClient({ url: NEON_REALTIME_URL })
const subscription = client.subscribe(sealed)
let latest = []
subscription.onChange((snapshot) => {
  if (snapshot.status === "error") return
  latest = snapshot.data ?? []
  const rows = latest.map((row) => `"${row.message}"`).join(", ") || "(no rows)"
  console.log(`client: ${snapshot.status.padEnd(10)} ${latest.length} row(s): ${rows}`)
})
const live = new Promise((resolve, reject) => {
  subscription.onStateChange((state) => {
    if (state.status === "live") resolve()
    if (state.status === "error") reject(state.error)
  })
})
await withTimeout(live, 15_000, "subscription to become live")

// --- 3. A real change: insert a row, as the app's API would ----------------------------
const pool = new pg.Pool({ connectionString: DATABASE_URL.replace("sslmode=require", "sslmode=verify-full") })
const id = randomUUID()
const message = `hello from Remi at ${new Date().toISOString()}`
const { rows } = await pool.query(
  `INSERT INTO live_pings (id, message, created_at) VALUES ($1, $2, now())
   RETURNING pg_current_xact_id()::text AS txid`,
  [id, message],
)
console.log(`server: inserted row ${id} in transaction ${rows[0].txid}`)

// The subscriber must see that exact transaction, then that exact row.
await subscription.awaitTxId(rows[0].txid, 10_000)
const received = latest.find((row) => row.id === id)
console.log(received ? `PASS: the subscriber received "${received.message}"` : "FAIL: row not in the live result")

subscription.unsubscribe()
client.close()
await pool.end()
process.exit(received ? 0 : 1)

function withTimeout(promise, ms, what) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), ms)),
  ])
}
