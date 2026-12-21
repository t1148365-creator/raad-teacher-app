import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const plans = sqliteTable("plans", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  grade: integer("grade").notNull(),
  chapter: text("chapter").notNull(),
  title: text("title").notNull(),
  lessonDate: text("lesson_date").notNull().default(""),
  data: text("data").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const annualFiles = sqliteTable("annual_files", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  grade: integer("grade").notNull(),
  name: text("name").notNull(),
  blobKey: text("blob_key").notNull(),
  contentType: text("content_type").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().$defaultFn(() => new Date()),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
