import React from 'react';
import { motion } from 'motion/react';
import type { BuildStatus, PetSpecies } from '../types/studio';

interface AnimatedSkillPetProps {
  species: PetSpecies;
  buildStatus: BuildStatus;
  size?: 'sm' | 'md' | 'lg';
}

const PALETTE: Record<PetSpecies, { primary: string; secondary: string; accent: string }> = {
  fox: { primary: '#F97316', secondary: '#FFEDD5', accent: '#EA580C' },
  owl: { primary: '#6366F1', secondary: '#E0E7FF', accent: '#4338CA' },
  cat: { primary: '#0EA5E9', secondary: '#E0F2FE', accent: '#0284C7' },
  turtle: { primary: '#10B981', secondary: '#D1FAE5', accent: '#059669' },
  pup: { primary: '#F59E0B', secondary: '#FEF3C7', accent: '#D97706' },
  dragon: { primary: '#14B8A6', secondary: '#CCFBF1', accent: '#0D9488' },
};

export const AnimatedSkillPet: React.FC<AnimatedSkillPetProps> = ({
  species,
  buildStatus,
  size = 'md',
}) => {
  const colors = PALETTE[species] || PALETTE.fox;
  const isBuilt = buildStatus === 'built';
  const dim = size === 'sm' ? 'w-11 h-11' : size === 'lg' ? 'w-20 h-20' : 'w-16 h-16';

  return (
    <div className={`relative ${dim} flex items-center justify-center shrink-0 select-none`}>
      {/* Ambient Aura / Build Ring */}
      {isBuilt ? (
        <motion.div
          aria-hidden="true"
          className="absolute inset-0 rounded-2xl bg-emerald-500/10 dark:bg-emerald-400/12 border border-emerald-500/30"
          animate={{ scale: [1, 1.04, 1] }}
          transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut' }}
        />
      ) : (
        <motion.div
          aria-hidden="true"
          className="absolute inset-0 rounded-2xl bg-amber-500/10 dark:bg-amber-400/10 border border-dashed border-amber-500/60"
          animate={{ rotate: [0, 3, -3, 0] }}
          transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}

      {/* Animated Creature SVG */}
      <motion.svg
        viewBox="0 0 64 64"
        className="relative z-10 w-[82%] h-[82%] drop-shadow-xs"
        animate={
          isBuilt
            ? { y: [0, -3.5, 0], rotate: [0, 1.5, -1.5, 0] }
            : { y: [0, -1.5, 0], scale: [1, 0.96, 1.03, 1] }
        }
        transition={{
          duration: isBuilt ? 2.6 : 1.5,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      >
        {species === 'fox' && (
          <g>
            {/* Ears */}
            <polygon points="14,24 19,8 29,20" fill={colors.primary} />
            <polygon points="50,24 45,8 35,20" fill={colors.primary} />
            <polygon points="17,21 20,12 26,20" fill={colors.secondary} />
            <polygon points="47,21 44,12 38,20" fill={colors.secondary} />
            {/* Head & Body */}
            <ellipse cx="32" cy="37" rx="19" ry="16" fill={colors.primary} />
            <ellipse cx="32" cy="43" rx="13" ry="9" fill={colors.secondary} />
            {/* Eyes */}
            <circle cx="24.5" cy="34" r="2.7" fill="#0F172A" />
            <circle cx="39.5" cy="34" r="2.7" fill="#0F172A" />
            <circle cx="25.3" cy="33.2" r="0.9" fill="#FFFFFF" />
            <circle cx="40.3" cy="33.2" r="0.9" fill="#FFFFFF" />
            {/* Nose */}
            <polygon points="29.5,39 34.5,39 32,42" fill="#0F172A" />
          </g>
        )}

        {species === 'owl' && (
          <g>
            {/* Body */}
            <ellipse cx="32" cy="36" rx="18" ry="19" fill={colors.primary} />
            {/* Tuft ears */}
            <polygon points="16,22 14,12 24,18" fill={colors.accent} />
            <polygon points="48,22 50,12 40,18" fill={colors.accent} />
            {/* Belly */}
            <ellipse cx="32" cy="45" rx="11" ry="8" fill={colors.secondary} />
            {/* Big Owl Eyes */}
            <circle cx="24" cy="30" r="7" fill="#FFFFFF" />
            <circle cx="40" cy="30" r="7" fill="#FFFFFF" />
            <circle cx="24.5" cy="30" r="3.2" fill="#0F172A" />
            <circle cx="39.5" cy="30" r="3.2" fill="#0F172A" />
            <circle cx="25.5" cy="29" r="1" fill="#FFFFFF" />
            <circle cx="40.5" cy="29" r="1" fill="#FFFFFF" />
            {/* Beak */}
            <polygon points="29.5,34 34.5,34 32,39" fill="#F59E0B" />
          </g>
        )}

        {species === 'cat' && (
          <g>
            <polygon points="15,25 18,10 29,21" fill={colors.primary} />
            <polygon points="49,25 46,10 35,21" fill={colors.primary} />
            <circle cx="32" cy="36" r="18" fill={colors.primary} />
            <ellipse cx="32" cy="42" rx="11" ry="8" fill={colors.secondary} />
            <circle cx="24.5" cy="34" r="2.7" fill="#0F172A" />
            <circle cx="39.5" cy="34" r="2.7" fill="#0F172A" />
            <circle cx="25.3" cy="33.2" r="0.9" fill="#FFFFFF" />
            <circle cx="40.3" cy="33.2" r="0.9" fill="#FFFFFF" />
            <path d="M29 40 Q32 43 35 40" stroke="#0F172A" strokeWidth="2" fill="none" strokeLinecap="round" />
            <line x1="12" y1="36" x2="19" y2="37" stroke={colors.secondary} strokeWidth="1.8" strokeLinecap="round" />
            <line x1="52" y1="36" x2="45" y2="37" stroke={colors.secondary} strokeWidth="1.8" strokeLinecap="round" />
          </g>
        )}

        {species === 'turtle' && (
          <g>
            {/* Shell */}
            <ellipse cx="32" cy="38" rx="20" ry="15" fill={colors.accent} />
            <ellipse cx="32" cy="36" rx="15" ry="11" fill={colors.primary} />
            <polygon points="32,27 38,33 35,41 29,41 26,33" fill={colors.secondary} opacity="0.55" />
            {/* Head peeking */}
            <circle cx="32" cy="20" r="9.5" fill="#34D399" />
            <circle cx="28.5" cy="19" r="2.1" fill="#0F172A" />
            <circle cx="35.5" cy="19" r="2.1" fill="#0F172A" />
            <circle cx="29.1" cy="18.3" r="0.7" fill="#FFFFFF" />
            <circle cx="36.1" cy="18.3" r="0.7" fill="#FFFFFF" />
            {/* Feet */}
            <circle cx="16" cy="48" r="4" fill="#34D399" />
            <circle cx="48" cy="48" r="4" fill="#34D399" />
          </g>
        )}

        {species === 'pup' && (
          <g>
            {/* Floppy ears */}
            <ellipse cx="14" cy="34" rx="6" ry="11" fill={colors.accent} />
            <ellipse cx="50" cy="34" rx="6" ry="11" fill={colors.accent} />
            {/* Head */}
            <circle cx="32" cy="35" r="17.5" fill={colors.primary} />
            <ellipse cx="32" cy="41" rx="10.5" ry="8" fill={colors.secondary} />
            <circle cx="25" cy="32" r="2.7" fill="#0F172A" />
            <circle cx="39" cy="32" r="2.7" fill="#0F172A" />
            <circle cx="25.8" cy="31.2" r="0.9" fill="#FFFFFF" />
            <circle cx="39.8" cy="31.2" r="0.9" fill="#FFFFFF" />
            <ellipse cx="32" cy="38" rx="3.4" ry="2.4" fill="#0F172A" />
          </g>
        )}

        {species === 'dragon' && (
          <g>
            {/* Wings */}
            <polygon points="14,34 4,22 14,44" fill={colors.accent} />
            <polygon points="50,34 60,22 50,44" fill={colors.accent} />
            {/* Horns */}
            <polygon points="21,21 17,9 26,18" fill="#FBBF24" />
            <polygon points="43,21 47,9 38,18" fill="#FBBF24" />
            {/* Head */}
            <ellipse cx="32" cy="36" rx="17" ry="16" fill={colors.primary} />
            <ellipse cx="32" cy="42" rx="11" ry="7" fill={colors.secondary} />
            <circle cx="25" cy="33" r="2.8" fill="#0F172A" />
            <circle cx="39" cy="33" r="2.8" fill="#0F172A" />
            <circle cx="25.8" cy="32.2" r="0.9" fill="#FFFFFF" />
            <circle cx="39.8" cy="32.2" r="0.9" fill="#FFFFFF" />
            <circle cx="29" cy="41" r="1.2" fill="#0F172A" />
            <circle cx="35" cy="41" r="1.2" fill="#0F172A" />
          </g>
        )}
      </motion.svg>

      {/* Subtle status corner emblem: spinning build spark for In Progress, check star for Built */}
      {isBuilt ? (
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 z-20 w-4 h-4 rounded-md bg-emerald-600 text-white flex items-center justify-center text-[9px] font-bold shadow-xs"
        >
          ✓
        </span>
      ) : (
        <motion.span
          aria-hidden="true"
          animate={{ rotate: 360 }}
          transition={{ duration: 4, repeat: Infinity, ease: 'linear' }}
          className="absolute -bottom-1 -right-1 z-20 w-4 h-4 rounded-md bg-amber-500 text-slate-950 flex items-center justify-center text-[9px] font-bold shadow-xs"
        >
          ⚙
        </motion.span>
      )}
    </div>
  );
};
