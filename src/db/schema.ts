import { pgTable, uuid, text, integer, jsonb, timestamp, boolean, index } from "drizzle-orm/pg-core";

export const resumes = pgTable("resumes", {
  id: uuid("id").defaultRandom().primaryKey(),
  // The hash of a browser-held random session token, never the token itself.
  // Nullable so existing unscoped records remain inaccessible after upgrading.
  ownerId: text("owner_id"),
  fileName: text("file_name"),
  rawText: text("raw_text").notNull(),
  parsed: jsonb("parsed"),
  atsScore: integer("ats_score"),
  jobDescription: text("job_description"),
  targetRole: text("target_role"),
  optimizedText: text("optimized_text"),
  optimizedScore: integer("optimized_score"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [index("resumes_owner_id_idx").on(table.ownerId)]);

export const mercorJobs = pgTable("mercor_jobs", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  department: text("department").notNull(),
  location: text("location"),
  employmentType: text("employment_type"),
  isRemote: boolean("is_remote").default(false),
  jobUrl: text("job_url"),
  applyUrl: text("apply_url"),
  description: text("description"),
  source: text("source").notNull(),
  payRange: text("pay_range"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
});

export type Resume = typeof resumes.$inferSelect;
export type NewResume = typeof resumes.$inferInsert;
export type MercorJobRow = typeof mercorJobs.$inferSelect;
