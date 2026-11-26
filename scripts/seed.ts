import { eq } from "drizzle-orm";
import { auth } from "../lib/auth";
import { getDb } from "../lib/db/client";
import { user } from "../lib/db/schema";

/** Public demo accounts for reviewers. Listed in the README. */
export const DEMO_USERS = [
  { username: "demo_sara", password: "spice-route-demo-1" },
  { username: "demo_omar", password: "spice-route-demo-2" },
];

async function main() {
  if (process.env.SEED_DEMO_USERS !== "true") { console.log("seed: skipped"); return; }
  for (const u of DEMO_USERS) {
    const existing = await getDb().select({ id: user.id }).from(user).where(eq(user.username, u.username));
    if (existing.length > 0) continue;
    await auth.api.signUpEmail({ body: { email: `${u.username}@users.local`, name: u.username, username: u.username, password: u.password } });
    console.log(`seed: created ${u.username}`);
  }
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
