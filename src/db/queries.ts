import { and, desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { appProjects, genieInteractions, releaseLogs, users } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName = '') {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName,
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database query failed (getOrCreateUser):', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}

export async function upsertAppProjectRecord(params: {
  uid: string;
  email: string;
  displayName?: string;
  slug: string;
  name: string;
  description: string;
  githubRepo: string;
  kurohostHost: string;
}) {
  try {
    const userRow = await getOrCreateUser(params.uid, params.email, params.displayName || '');
    const existing = await db
      .select()
      .from(appProjects)
      .where(and(eq(appProjects.userId, userRow.id), eq(appProjects.slug, params.slug)))
      .limit(1);

    if (existing.length > 0) {
      const updated = await db
        .update(appProjects)
        .set({
          name: params.name,
          description: params.description,
          githubRepo: params.githubRepo,
          kurohostHost: params.kurohostHost,
          updatedAt: new Date(),
        })
        .where(eq(appProjects.id, existing[0].id))
        .returning();
      return updated[0];
    }

    const inserted = await db
      .insert(appProjects)
      .values({
        userId: userRow.id,
        slug: params.slug,
        name: params.name,
        description: params.description,
        githubRepo: params.githubRepo,
        kurohostHost: params.kurohostHost,
      })
      .returning();
    return inserted[0];
  } catch (error) {
    console.error('Database query failed (upsertAppProjectRecord):', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}

export async function saveGenieInteractionRecord(params: {
  uid: string;
  email: string;
  displayName?: string;
  projectSlug: string;
  role: 'user' | 'assistant';
  engine: string;
  content: string;
}) {
  try {
    const userRow = await getOrCreateUser(params.uid, params.email, params.displayName || '');
    const inserted = await db
      .insert(genieInteractions)
      .values({
        userId: userRow.id,
        projectSlug: params.projectSlug,
        role: params.role,
        engine: params.engine,
        content: params.content.slice(0, 20000),
      })
      .returning();
    return inserted[0];
  } catch (error) {
    console.error('Database query failed (saveGenieInteractionRecord):', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}

export async function listGenieInteractionsByProject(uid: string, projectSlug: string) {
  try {
    return await db
      .select({
        id: genieInteractions.id,
        projectSlug: genieInteractions.projectSlug,
        role: genieInteractions.role,
        engine: genieInteractions.engine,
        content: genieInteractions.content,
        createdAt: genieInteractions.createdAt,
      })
      .from(genieInteractions)
      .innerJoin(users, eq(genieInteractions.userId, users.id))
      .where(and(eq(users.uid, uid), eq(genieInteractions.projectSlug, projectSlug)))
      .orderBy(genieInteractions.createdAt)
      .limit(100);
  } catch (error) {
    console.error('Database query failed (listGenieInteractionsByProject):', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}

export async function saveReleaseLogRecord(params: {
  uid: string;
  email: string;
  displayName?: string;
  projectSlug: string;
  commitSha: string;
  targetHost: string;
  status: string;
  summary: string;
}) {
  try {
    const userRow = await getOrCreateUser(params.uid, params.email, params.displayName || '');
    const inserted = await db
      .insert(releaseLogs)
      .values({
        userId: userRow.id,
        projectSlug: params.projectSlug,
        commitSha: params.commitSha,
        targetHost: params.targetHost,
        status: params.status,
        summary: params.summary.slice(0, 500),
      })
      .returning();
    return inserted[0];
  } catch (error) {
    console.error('Database query failed (saveReleaseLogRecord):', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}

export async function listReleaseLogsByProject(uid: string, projectSlug: string) {
  try {
    return await db
      .select({
        id: releaseLogs.id,
        projectSlug: releaseLogs.projectSlug,
        commitSha: releaseLogs.commitSha,
        targetHost: releaseLogs.targetHost,
        status: releaseLogs.status,
        summary: releaseLogs.summary,
        createdAt: releaseLogs.createdAt,
      })
      .from(releaseLogs)
      .innerJoin(users, eq(releaseLogs.userId, users.id))
      .where(and(eq(users.uid, uid), eq(releaseLogs.projectSlug, projectSlug)))
      .orderBy(desc(releaseLogs.createdAt))
      .limit(50);
  } catch (error) {
    console.error('Database query failed (listReleaseLogsByProject):', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}
