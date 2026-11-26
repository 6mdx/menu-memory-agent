import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type * as schema from "./schema";

/** Works for node-postgres (app, evals) and PGlite (tests). */
export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;
