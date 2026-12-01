export interface CalendarEventItem {
  id: string;
  summary: string;
  description?: string;
  htmlLink?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
}

export interface TaskListItem {
  id: string;
  title: string;
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  notes?: string;
  due?: string;
  status: 'needsAction' | 'completed';
}

async function workspaceFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (res.status === 204) {
    return {} as T;
  }

  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } } & T;
  if (!res.ok) {
    throw new Error(data.error?.message || `Google Workspace API error (${res.status})`);
  }
  return data;
}

export async function listUpcomingCalendarEvents(accessToken: string): Promise<CalendarEventItem[]> {
  const timeMin = new Date().toISOString();
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=15&timeMin=${encodeURIComponent(timeMin)}`;
  const data = await workspaceFetch<{ items?: CalendarEventItem[] }>(url, accessToken);
  return data.items || [];
}

export async function createCalendarEvent(
  accessToken: string,
  input: { summary: string; description?: string; startIso: string; endIso: string }
): Promise<CalendarEventItem> {
  const url = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
  return workspaceFetch<CalendarEventItem>(url, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      summary: input.summary,
      description: input.description || '',
      start: { dateTime: input.startIso },
      end: { dateTime: input.endIso },
    }),
  });
}

export async function deleteCalendarEvent(accessToken: string, eventId: string): Promise<void> {
  const url = `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`;
  await workspaceFetch<Record<string, never>>(url, accessToken, { method: 'DELETE' });
}

export async function listGoogleTaskLists(accessToken: string): Promise<TaskListItem[]> {
  const url = 'https://tasks.googleapis.com/tasks/v1/users/@me/lists?maxResults=20';
  const data = await workspaceFetch<{ items?: TaskListItem[] }>(url, accessToken);
  return data.items || [];
}

export async function listGoogleTasks(accessToken: string, taskListId: string): Promise<GoogleTaskItem[]> {
  const url = `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks?showCompleted=true&maxResults=30`;
  const data = await workspaceFetch<{ items?: GoogleTaskItem[] }>(url, accessToken);
  return data.items || [];
}

export async function createGoogleTask(
  accessToken: string,
  taskListId: string,
  input: { title: string; notes?: string; due?: string }
): Promise<GoogleTaskItem> {
  const url = `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks`;
  return workspaceFetch<GoogleTaskItem>(url, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      title: input.title,
      notes: input.notes || undefined,
      due: input.due ? new Date(input.due).toISOString() : undefined,
    }),
  });
}

export async function updateGoogleTaskStatus(
  accessToken: string,
  taskListId: string,
  taskId: string,
  completed: boolean
): Promise<GoogleTaskItem> {
  const url = `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`;
  return workspaceFetch<GoogleTaskItem>(url, accessToken, {
    method: 'PATCH',
    body: JSON.stringify({
      status: completed ? 'completed' : 'needsAction',
    }),
  });
}

export async function deleteGoogleTask(
  accessToken: string,
  taskListId: string,
  taskId: string
): Promise<void> {
  const url = `https://tasks.googleapis.com/tasks/v1/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`;
  await workspaceFetch<Record<string, never>>(url, accessToken, { method: 'DELETE' });
}
