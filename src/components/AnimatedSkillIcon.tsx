import React from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  CalendarClock,
  Code2,
  Compass,
  Gamepad2,
  HeartPulse,
  MessageCircle,
  Music,
  ShoppingBag,
  Sparkles,
  Wallet,
  Wrench,
} from 'lucide-react';
import type { BuildStatus, SkillIconTheme } from '../types/studio';

interface AnimatedSkillIconProps {
  theme: SkillIconTheme;
  buildStatus: BuildStatus;
  size?: 'sm' | 'md' | 'lg';
}

const THEME_CONFIG: Record<
  SkillIconTheme,
  {
    gradient: string;
    ring: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  finance: {
    gradient: 'from-emerald-500 to-teal-600',
    ring: 'ring-emerald-400/30',
    icon: Wallet,
  },
  health: {
    gradient: 'from-rose-500 to-pink-600',
    ring: 'ring-rose-400/30',
    icon: HeartPulse,
  },
  calendar: {
    gradient: 'from-blue-500 to-indigo-600',
    ring: 'ring-blue-400/30',
    icon: CalendarClock,
  },
  game: {
    gradient: 'from-amber-500 to-orange-600',
    ring: 'ring-amber-400/30',
    icon: Gamepad2,
  },
  chat: {
    gradient: 'from-sky-500 to-cyan-600',
    ring: 'ring-sky-400/30',
    icon: MessageCircle,
  },
  analytics: {
    gradient: 'from-indigo-500 to-blue-600',
    ring: 'ring-indigo-400/30',
    icon: BarChart3,
  },
  code: {
    gradient: 'from-slate-700 to-slate-900',
    ring: 'ring-slate-400/30',
    icon: Code2,
  },
  shopping: {
    gradient: 'from-orange-500 to-amber-600',
    ring: 'ring-orange-400/30',
    icon: ShoppingBag,
  },
  music: {
    gradient: 'from-fuchsia-500 to-rose-600',
    ring: 'ring-fuchsia-400/30',
    icon: Music,
  },
  travel: {
    gradient: 'from-cyan-500 to-teal-600',
    ring: 'ring-cyan-400/30',
    icon: Compass,
  },
  utility: {
    gradient: 'from-teal-500 to-emerald-600',
    ring: 'ring-teal-400/30',
    icon: Wrench,
  },
  general: {
    gradient: 'from-blue-600 to-cyan-600',
    ring: 'ring-blue-400/30',
    icon: Sparkles,
  },
};

export const AnimatedSkillIcon: React.FC<AnimatedSkillIconProps> = ({
  theme,
  buildStatus,
  size = 'md',
}) => {
  const cfg = THEME_CONFIG[theme] || THEME_CONFIG.general;
  const Icon = cfg.icon;
  const isBuilt = buildStatus === 'built';

  const boxSize =
    size === 'sm' ? 'w-10 h-10 rounded-xl' : size === 'lg' ? 'w-20 h-20 rounded-3xl' : 'w-16 h-16 rounded-2xl';
  const iconSize = size === 'sm' ? 'w-5 h-5' : size === 'lg' ? 'w-9 h-9' : 'w-7 h-7';

  if (!isBuilt) {
    // Ongoing (in_progress): unhighlighted, dimmed, muted app icon (not launchable)
    return (
      <div
        className={`relative ${boxSize} flex items-center justify-center shrink-0 select-none bg-slate-200/70 dark:bg-slate-800/60 border border-dashed border-slate-400/70 dark:border-slate-600/80 text-slate-400 dark:text-slate-500 opacity-75`}
      >
        <motion.div
          animate={{ opacity: [0.55, 0.9, 0.55], scale: [0.96, 1.02, 0.96] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        >
          <Icon className={iconSize} />
        </motion.div>
      </div>
    );
  }

  // Developed (built): highlighted, vibrant, animated app icon based on its use
  return (
    <motion.div
      whileHover={{ scale: 1.06, y: -2 }}
      whileTap={{ scale: 0.96 }}
      className={`relative ${boxSize} flex items-center justify-center shrink-0 select-none bg-gradient-to-br ${cfg.gradient} text-white shadow-md ring-2 ${cfg.ring}`}
    >
      <motion.div
        animate={{ y: [0, -2.5, 0], rotate: [0, 3, -3, 0] }}
        transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
      >
        <Icon className={iconSize} />
      </motion.div>
    </motion.div>
  );
};
