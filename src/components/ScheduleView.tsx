import React, { useCallback, useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Circle,
  ExternalLink,
  ListTodo,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import {
  type CalendarEventItem,
  type GoogleTaskItem,
  type TaskListItem,
  createCalendarEvent,
  createGoogleTask,
  deleteCalendarEvent,
  deleteGoogleTask,
  listGoogleTaskLists,
  listGoogleTasks,
  listUpcomingCalendarEvents,
  updateGoogleTaskStatus,
} from '../services/googleWorkspace';
import type { ProjectSummary } from '../types/studio';
import { GoogleSignInButton } from './GoogleSignInButton';

interface ScheduleViewProps {
  project: ProjectSummary;
}

interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<void>;
}

export const ScheduleView: React.FC<ScheduleViewProps> = ({ project }) => {
  const { user, accessToken, signingIn, ssoSyncing, signInWithGoogle, syncMasterSsoSession } =
    useFirebase();

  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [taskLists, setTaskLists] = useState<TaskListItem[]>([]);
  const [selectedTaskListId, setSelectedTaskListId] = useState<string>('');
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // New event form
  const [eventSummary, setEventSummary] = useState(`Deploy ${project.name} to Kurohost VPS`);
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [eventTime, setEventTime] = useState('15:00');
  const [eventNotes, setEventNotes] = useState('');

  // New task form
  const [taskTitle, setTaskTitle] = useState('');
  const [taskNotes, setTaskNotes] = useState('');

  // Mandatory explicit confirmation modal for any Workspace write/update/delete
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  useEffect(() => {
    setEventSummary(`Deploy ${project.name} to Kurohost VPS`);
  }, [project.name]);

  const loadWorkspaceData = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const [evList, tLists] = await Promise.all([
        listUpcomingCalendarEvents(accessToken),
        listGoogleTaskLists(accessToken),
      ]);
      setEvents(evList);
      setTaskLists(tLists);
      const listId = selectedTaskListId && tLists.some((l) => l.id === selectedTaskListId)
        ? selectedTaskListId
        : tLists[0]?.id || '@default';
      setSelectedTaskListId(listId);
      if (listId) {
        const tItems = await listGoogleTasks(accessToken, listId);
        setTasks(tItems);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Google Calendar & Tasks.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, selectedTaskListId]);

  useEffect(() => {
    if (accessToken) {
      void loadWorkspaceData();
    }
  }, [accessToken, loadWorkspaceData]);

  const handleSelectTaskList = async (listId: string) => {
    setSelectedTaskListId(listId);
    if (!accessToken) return;
    try {
      const tItems = await listGoogleTasks(accessToken, listId);
      setTasks(tItems);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load task list.');
    }
  };

  const requestCreateEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !eventSummary.trim()) return;
    const start = new Date(`${eventDate}T${eventTime}:00`);
    const end = new Date(start.getTime() + 45 * 60 * 1000);

    setPendingConfirm({
      title: 'Create Google Calendar Event?',
      description: `Add "${eventSummary.trim()}" to your primary Google Calendar on ${start.toLocaleString()}?`,
      confirmLabel: 'Create Event',
      onConfirm: async () => {
        await createCalendarEvent(accessToken, {
          summary: eventSummary.trim(),
          description: eventNotes.trim() || `Managed by Bob the Genie for ${project.name} (${project.kurohost.hostAlias || project.kurohost.host})`,
          startIso: start.toISOString(),
          endIso: end.toISOString(),
        });
        setEventNotes('');
        await loadWorkspaceData();
      },
    });
  };

  const requestDeleteEvent = (ev: CalendarEventItem) => {
    if (!accessToken) return;
    setPendingConfirm({
      title: 'Delete Google Calendar Event?',
      description: `Permanently delete "${ev.summary || 'Untitled event'}" from your Google Calendar? This action cannot be undone.`,
      confirmLabel: 'Delete Event',
      destructive: true,
      onConfirm: async () => {
        await deleteCalendarEvent(accessToken, ev.id);
        await loadWorkspaceData();
      },
    });
  };

  const requestCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !taskTitle.trim()) return;
    const targetList = selectedTaskListId || '@default';
    setPendingConfirm({
      title: 'Add Google Task?',
      description: `Create task "${taskTitle.trim()}" in your selected Google Tasks list?`,
      confirmLabel: 'Add Task',
      onConfirm: async () => {
        await createGoogleTask(accessToken, targetList, {
          title: taskTitle.trim(),
          notes: taskNotes.trim() || `Project: ${project.name}`,
        });
        setTaskTitle('');
        setTaskNotes('');
        await loadWorkspaceData();
      },
    });
  };

  const requestToggleTask = (task: GoogleTaskItem) => {
    if (!accessToken) return;
    const nextCompleted = task.status !== 'completed';
    const targetList = selectedTaskListId || '@default';
    setPendingConfirm({
      title: nextCompleted ? 'Mark Task Complete?' : 'Reopen Google Task?',
      description: `${nextCompleted ? 'Mark' : 'Reopen'} "${task.title}" in Google Tasks?`,
      confirmLabel: nextCompleted ? 'Mark Complete' : 'Reopen Task',
      onConfirm: async () => {
        await updateGoogleTaskStatus(accessToken, targetList, task.id, nextCompleted);
        await loadWorkspaceData();
      },
    });
  };

  const requestDeleteTask = (task: GoogleTaskItem) => {
    if (!accessToken) return;
    const targetList = selectedTaskListId || '@default';
    setPendingConfirm({
      title: 'Delete Google Task?',
      description: `Permanently remove "${task.title}" from Google Tasks? This action cannot be undone.`,
      confirmLabel: 'Delete Task',
      destructive: true,
      onConfirm: async () => {
        await deleteGoogleTask(accessToken, targetList, task.id);
        await loadWorkspaceData();
      },
    });
  };

  const executeConfirmedAction = async () => {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    setError(null);
    try {
      await pendingConfirm.onConfirm();
      setPendingConfirm(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Workspace operation failed.');
      setPendingConfirm(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  useEffect(() => {
    if (!accessToken && user) {
      void syncMasterSsoSession(user);
    }
  }, [accessToken, user, syncMasterSsoSession]);

  if (!accessToken) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 bg-slate-50 dark:bg-[#0B1120]">
        <div className="max-w-md w-full p-6 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 space-y-4 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-600/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Calendar className="w-6 h-6" />
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold">
            <span>Master SSO Active: {user?.email || 'Authenticated'}</span>
          </div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {ssoSyncing
              ? 'Restoring Master SSO Workspace Session...'
              : 'Refresh Google Calendar & Tasks OAuth Scope'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            You are already signed in via Bob the Genie Master SSO. If your 1-hour Google Workspace OAuth token expired, click below to refresh Calendar &amp; Tasks access for{' '}
            <span className="font-mono text-slate-800 dark:text-slate-200">
              {user?.email || 'your account'}
            </span>
            .
          </p>
          <div className="pt-2 flex justify-center">
            <GoogleSignInButton
              onClick={() => void signInWithGoogle()}
              disabled={signingIn || ssoSyncing}
              label={
                ssoSyncing
                  ? 'Syncing Master SSO...'
                  : signingIn
                    ? 'Refreshing Scope...'
                    : 'Refresh Master SSO Calendar Scope'
              }
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0B1120]">
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
              Release Calendar & Build Tasks
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
              Schedule Kurohost VPS deployment windows in Google Calendar and track engineering milestones in Google Tasks.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadWorkspaceData()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync Google Workspace</span>
          </button>
        </div>

        {error && (
          <div className="px-4 py-3 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Google Calendar Column */}
          <section className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-blue-500" />
                Google Calendar · Upcoming Events
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {events.length} events
              </span>
            </div>

            <form onSubmit={requestCreateEvent} className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-900/40">
              <input
                type="text"
                required
                value={eventSummary}
                onChange={(e) => setEventSummary(e.target.value)}
                placeholder="Release milestone title"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  type="date"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <input
                  type="time"
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  className="px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={eventNotes}
                  onChange={(e) => setEventNotes(e.target.value)}
                  placeholder="Optional release notes..."
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Schedule</span>
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
              {events.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  No upcoming events found on your primary Google Calendar.
                </div>
              ) : (
                events.map((ev) => {
                  const rawStart = ev.start.dateTime || ev.start.date;
                  return (
                    <div
                      key={ev.id}
                      className="px-5 py-3 flex items-start justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/30"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {ev.summary || '(Untitled event)'}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                          {rawStart ? new Date(rawStart).toLocaleString() : 'All day'}
                        </div>
                        {ev.description && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                            {ev.description}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {ev.htmlLink && (
                          <a
                            href={ev.htmlLink}
                            target="_blank"
                            rel="noreferrer"
                            title="Open in Google Calendar"
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-600"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => requestDeleteEvent(ev)}
                          title="Delete event"
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Google Tasks Column */}
          <section className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ListTodo className="w-4 h-4 text-emerald-500" />
                Google Tasks
              </h2>
              {taskLists.length > 0 && (
                <select
                  aria-label="Select Google Task list"
                  value={selectedTaskListId}
                  onChange={(e) => void handleSelectTaskList(e.target.value)}
                  className="text-xs px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  {taskLists.map((list) => (
                    <option key={list.id} value={list.id}>
                      {list.title}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <form onSubmit={requestCreateTask} className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5 bg-slate-50/70 dark:bg-slate-900/40">
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="New engineering task for Genie or Kurohost..."
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Task</span>
                </button>
              </div>
              <input
                type="text"
                value={taskNotes}
                onChange={(e) => setTaskNotes(e.target.value)}
                placeholder="Optional task details..."
                className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
              {tasks.length === 0 ? (
                <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
                  No tasks in this Google Tasks list yet.
                </div>
              ) : (
                tasks.map((task) => {
                  const done = task.status === 'completed';
                  return (
                    <div
                      key={task.id}
                      className="px-5 py-3 flex items-start justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/30"
                    >
                      <button
                        type="button"
                        onClick={() => requestToggleTask(task)}
                        className="flex items-start gap-2.5 text-left min-w-0 flex-1"
                      >
                        {done ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        ) : (
                          <Circle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <div
                            className={`text-xs font-medium ${
                              done
                                ? 'line-through text-slate-400 dark:text-slate-500'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {task.title}
                          </div>
                          {task.notes && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                              {task.notes}
                            </div>
                          )}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => requestDeleteTask(task)}
                        title="Delete task"
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-red-600 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Explicit User Confirmation Modal for Workspace Mutations */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-md w-full p-5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {pendingConfirm.title}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {pendingConfirm.description}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => setPendingConfirm(null)}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void executeConfirmedAction()}
                className={`px-4 py-2 text-xs font-medium rounded-lg text-white disabled:opacity-50 ${
                  pendingConfirm.destructive
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {confirmBusy ? 'Applying...' : pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
