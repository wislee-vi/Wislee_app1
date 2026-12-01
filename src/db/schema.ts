import { relations } from 'drizzle-orm';
import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const appProjects = pgTable('app_projects', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  description: text('description').default('').notNull(),
  githubRepo: text('github_repo').default('').notNull(),
  kurohostHost: text('kurohost_host').default('').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const genieInteractions = pgTable('genie_interactions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  projectSlug: text('project_slug').notNull(),
  role: text('role').notNull(),
  engine: text('engine').default('gemini-4-hydrogen').notNull(),
  content: text('content').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const releaseLogs = pgTable('release_logs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  projectSlug: text('project_slug').notNull(),
  commitSha: text('commit_sha').notNull(),
  targetHost: text('target_host').notNull(),
  status: text('status').notNull(),
  summary: text('summary').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  projects: many(appProjects),
  interactions: many(genieInteractions),
  releases: many(releaseLogs),
}));

export const appProjectsRelations = relations(appProjects, ({ one }) => ({
  owner: one(users, {
    fields: [appProjects.userId],
    references: [users.id],
  }),
}));

export const genieInteractionsRelations = relations(genieInteractions, ({ one }) => ({
  owner: one(users, {
    fields: [genieInteractions.userId],
    references: [users.id],
  }),
}));

export const releaseLogsRelations = relations(releaseLogs, ({ one }) => ({
  owner: one(users, {
    fields: [releaseLogs.userId],
    references: [users.id],
  }),
}));
