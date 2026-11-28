import {
  type AnyPgColumn, boolean, index, integer, jsonb, pgEnum, pgTable, primaryKey, real, text, timestamp, uuid,
} from "drizzle-orm/pg-core";
import { FACT_TYPES } from "../memory/types";

// ---------- Better Auth ----------
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  username: text("username").unique(),
  displayUsername: text("display_username"),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

// ---------- App ----------
export const conversations = pgTable("conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  turnCount: integer("turn_count").notNull().default(0),
  title: text("title"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("conversations_user_idx").on(t.userId)]);

export const factTypeEnum = pgEnum("fact_type", FACT_TYPES);
export const strengthEnum = pgEnum("fact_strength", ["hard", "soft"]);
export const scopeEnum = pgEnum("fact_scope", ["permanent", "conversation"]);
export const statusEnum = pgEnum("fact_status", ["active", "superseded", "forgotten"]);
export const decidedByEnum = pgEnum("fact_decided_by", ["jev", "claude", "fallback", "rule", "user_edit"]);

export const memoryFacts = pgTable("memory_facts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  type: factTypeEnum("type").notNull(),
  value: jsonb("value").notNull().$type<Record<string, unknown>>(),
  strength: strengthEnum("strength").notNull(),
  scope: scopeEnum("scope").notNull(),
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
  status: statusEnum("status").notNull().default("active"),
  supersedesId: uuid("supersedes_id").references((): AnyPgColumn => memoryFacts.id, { onDelete: "set null" }),
  sourceQuote: text("source_quote").notNull(),
  confidence: real("confidence"),
  decidedBy: decidedByEnum("decided_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("memory_facts_user_status_idx").on(t.userId, t.status)]);

export const userProfileSummary = pgTable("user_profile_summary", {
  userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const allergyRemovalRequests = pgTable("allergy_removal_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  factId: uuid("fact_id").notNull().references(() => memoryFacts.id, { onDelete: "cascade" }),
  requestedAtTurn: integer("requested_at_turn").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const chatEvents = pgTable("chat_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("chat_events_user_time_idx").on(t.userId, t.createdAt)]);

export const messages = pgTable("messages", {
  id: text("id").notNull(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
  role: text("role").notNull().$type<"user" | "assistant">(),
  parts: jsonb("parts").notNull().$type<unknown[]>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.conversationId, t.id] }),
  index("messages_conversation_time_idx").on(t.conversationId, t.createdAt),
]);
