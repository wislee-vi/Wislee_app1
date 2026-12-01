import React, { useState } from 'react';
import { X, Check, Sparkles } from 'lucide-react';
import type { AppAvatar, AppAvatarVariant, ProjectSummary } from '../types/studio';

export const AVATAR_PALETTES = [
  { bgFrom: '#0f766e', bgTo: '#115e59', accent: '#5eead4', name: 'Teal' },
  { bgFrom: '#1d4ed8', bgTo: '#1e3a8a', accent: '#93c5fd', name: 'Cobalt' },
  { bgFrom: '#6d28d9', bgTo: '#4c1d95', accent: '#c4b5fd', name: 'Violet' },
  { bgFrom: '#b45309', bgTo: '#78350f', accent: '#fcd34d', name: 'Amber' },
  { bgFrom: '#be123c', bgTo: '#881337', accent: '#fda4af', name: 'Crimson' },
  { bgFrom: '#15803d', bgTo: '#14532d', accent: '#86efac', name: 'Emerald' },
  { bgFrom: '#0369a1', bgTo: '#0c4a6e', accent: '#7dd3fc', name: 'Sky' },
  { bgFrom: '#334155', bgTo: '#0f172a', accent: '#cbd5e1', name: 'Slate' },
];

export const AVATAR_VARIANTS: { id: AppAvatarVariant; label: string }[] = [
  { id: 'bot', label: 'Bot' },
  { id: 'orb', label: 'Orb' },
  { id: 'shield', label: 'Shield' },
  { id: 'cube', label: 'Cube' },
  { id: 'prism', label: 'Prism' },
  { id: 'compass', label: 'Compass' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'spark', label: 'Spark' },
];

export function deriveDefaultAvatar(name: string, id = ''): AppAvatar {
  const seed = `${id || name || 'bob'}`;
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const palette = AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
  const variant = AVATAR_VARIANTS[(hash >> 3) % AVATAR_VARIANTS.length].id;
  const words = (name || 'BG').trim().split(/\s+/).filter(Boolean);
  const initials =
    words.length >= 2
      ? `${words[0][0]}${words[1][0]}`.toUpperCase()
      : (name || 'BG').slice(0, 2).toUpperCase();
  return {
    variant,
    bgFrom: palette.bgFrom,
    bgTo: palette.bgTo,
    accent: palette.accent,
    initials,
    seed,
  };
}

interface AppAvatarBadgeProps {
  name: string;
  id?: string;
  avatar?: AppAvatar;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-6 h-6 rounded-md',
  sm: 'w-8 h-8 rounded-lg',
  md: 'w-10 h-10 rounded-xl',
  lg: 'w-14 h-14 rounded-2xl',
};

export const AppAvatarBadge: React.FC<AppAvatarBadgeProps> = ({
  name,
  id,
  avatar,
  size = 'md',
  className = '',
}) => {
  const resolved = avatar ?? deriveDefaultAvatar(name, id);
  const { variant, bgFrom, bgTo, accent, initials } = resolved;
  const gradId = `av-${variant}-${bgFrom.replace('#', '')}-${bgTo.replace('#', '')}`;

  return (
    <div
      className={`relative shrink-0 overflow-hidden select-none shadow-sm border border-white/15 flex items-center justify-center ${SIZE_MAP[size]} ${className}`}
      style={{ background: `linear-gradient(135deg, ${bgFrom}, ${bgTo})` }}
      title={name}
    >
      <svg
        viewBox="0 0 40 40"
        className="w-full h-full"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="40" y2="40">
            <stop offset="0%" stopColor={bgFrom} />
            <stop offset="100%" stopColor={bgTo} />
          </linearGradient>
        </defs>
        <rect width="40" height="40" fill={`url(#${gradId})`} />

        {variant === 'bot' && (
          <>
            <rect x="9" y="13" width="22" height="17" rx="5" stroke={accent} strokeWidth="2.2" />
            <line x1="20" y1="7" x2="20" y2="13" stroke={accent} strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="20" cy="6" r="2" fill={accent} />
            <circle cx="15.5" cy="20.5" r="2" fill="#ffffff" />
            <circle cx="24.5" cy="20.5" r="2" fill="#ffffff" />
            <path d="M16 25.5H24" stroke={accent} strokeWidth="2" strokeLinecap="round" />
          </>
        )}

        {variant === 'orb' && (
          <>
            <circle cx="20" cy="20" r="12" stroke={accent} strokeWidth="2.2" />
            <ellipse cx="20" cy="20" rx="12" ry="5" stroke={accent} strokeWidth="1.5" strokeOpacity="0.8" />
            <circle cx="20" cy="20" r="3.5" fill="#ffffff" />
          </>
        )}

        {variant === 'shield' && (
          <>
            <path
              d="M20 7L31 11.5V20.5C31 27.2 26.2 31.8 20 34C13.8 31.8 9 27.2 9 20.5V11.5L20 7Z"
              stroke={accent}
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path d="M15.5 20.5L18.5 23.5L25 17" stroke="#ffffff" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}

        {variant === 'cube' && (
          <>
            <path d="M20 8L31 14V26L20 32L9 26V14L20 8Z" stroke={accent} strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M9 14L20 20L31 14" stroke={accent} strokeWidth="1.8" />
            <path d="M20 20V32" stroke="#ffffff" strokeWidth="2" />
          </>
        )}

        {variant === 'prism' && (
          <>
            <path d="M20 7L32 29H8L20 7Z" stroke={accent} strokeWidth="2.2" strokeLinejoin="round" />
            <path d="M20 7V29" stroke="#ffffff" strokeWidth="1.7" strokeOpacity="0.9" />
            <circle cx="20" cy="22" r="2.2" fill="#ffffff" />
          </>
        )}

        {variant === 'compass' && (
          <>
            <circle cx="20" cy="20" r="12" stroke={accent} strokeWidth="2" />
            <polygon points="20,10 23.5,20 20,30 16.5,20" fill={accent} />
            <circle cx="20" cy="20" r="2.3" fill="#ffffff" />
          </>
        )}

        {variant === 'pulse' && (
          <>
            <path
              d="M6 21H12L15.5 12L20.5 28L24.5 17L27.5 21H34"
              stroke="#ffffff"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="20.5" cy="28" r="1.8" fill={accent} />
          </>
        )}

        {variant === 'spark' && (
          <>
            <path
              d="M20 7L23 17L33 20L23 23L20 33L17 23L7 20L17 17L20 7Z"
              stroke={accent}
              strokeWidth="2"
              fill="#ffffff"
              fillOpacity="0.18"
              strokeLinejoin="round"
            />
            <text
              x="20"
              y="22.5"
              textAnchor="middle"
              fill="#ffffff"
              fontSize="8.5"
              fontWeight="700"
              fontFamily="ui-monospace, SFMono-Regular, monospace"
            >
              {initials}
            </text>
          </>
        )}
      </svg>
    </div>
  );
};

interface AppIdentityModalProps {
  project: ProjectSummary;
  onClose: () => void;
  onSaved: (updated: ProjectSummary) => void;
}

export const AppIdentityModal: React.FC<AppIdentityModalProps> = ({
  project,
  onClose,
  onSaved,
}) => {
  const initialAvatar = project.skill.avatar ?? deriveDefaultAvatar(project.name, project.id);
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description || '');
  const [variant, setVariant] = useState<AppAvatarVariant>(initialAvatar.variant);
  const [bgFrom, setBgFrom] = useState(initialAvatar.bgFrom);
  const [bgTo, setBgTo] = useState(initialAvatar.bgTo);
  const [accent, setAccent] = useState(initialAvatar.accent);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const previewAvatar: AppAvatar = {
    variant,
    bgFrom,
    bgTo,
    accent,
    initials: (name.trim().slice(0, 2) || 'BG').toUpperCase(),
    seed: initialAvatar.seed || project.id,
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('App name cannot be empty.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(project.id)}/identity`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: trimmed,
          description: description.trim(),
          avatar: previewAvatar,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to update app identity');
      }
      onSaved(data.project);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save identity');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              App Name &amp; Avatar
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-5">
          <div className="flex items-center gap-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800">
            <AppAvatarBadge name={name || project.name} id={project.id} avatar={previewAvatar} size="lg" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {name.trim() || 'Untitled App'}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {description.trim() || 'Child application managed by Bob the Genie'}
              </div>
              <div className="text-[11px] font-mono text-slate-400 dark:text-slate-500 mt-1">
                ID: {project.id}
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                App Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                placeholder="e.g. Alpha Portfolio Tracker"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Description
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={220}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                placeholder="Short summary of what this app does"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Avatar Emblem
              </label>
              <div className="grid grid-cols-4 gap-2">
                {AVATAR_VARIANTS.map((item) => {
                  const selected = variant === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setVariant(item.id)}
                      className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border text-xs font-medium transition-colors ${
                        selected
                          ? 'border-blue-600 dark:border-blue-400 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <AppAvatarBadge
                        name={name}
                        avatar={{ ...previewAvatar, variant: item.id }}
                        size="xs"
                      />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Color Palette
              </label>
              <div className="flex flex-wrap gap-2">
                {AVATAR_PALETTES.map((pal) => {
                  const active = pal.bgFrom === bgFrom;
                  return (
                    <button
                      key={pal.bgFrom}
                      type="button"
                      onClick={() => {
                        setBgFrom(pal.bgFrom);
                        setBgTo(pal.bgTo);
                        setAccent(pal.accent);
                      }}
                      className={`w-8 h-8 rounded-lg flex items-center justify-center border-2 transition-transform ${
                        active
                          ? 'border-slate-900 dark:border-white scale-105'
                          : 'border-transparent hover:scale-105'
                      }`}
                      style={{ background: `linear-gradient(135deg, ${pal.bgFrom}, ${pal.bgTo})` }}
                      title={pal.name}
                    >
                      {active && <Check className="w-4 h-4 text-white" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {error && (
            <div className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 transition-colors"
            >
              {saving ? 'Saving...' : 'Save Identity'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
