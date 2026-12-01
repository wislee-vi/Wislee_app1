import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AppAvatar,
  AppAvatarVariant,
  BuildStatus,
  ChildSkillMetadata,
  DeployMethod,
  DeployRecord,
  GitChangedFile,
  GitCommit,
  GitStatusInfo,
  GithubConfigPublic,
  KurohostConfigPublic,
  PetSpecies,
  ProcessManager,
  ProjectFileEntry,
  ProjectSummary,
  ProjectVersionItem,
  ProjectVersionSummary,
  SkillCategory,
  SkillIconTheme,
} from '../src/types/studio.ts';

const execFileAsync = promisify(execFile);

export const WORKSPACES_ROOT = path.resolve(process.cwd(), '.workspaces');
const REGISTRY_FILE = path.join(WORKSPACES_ROOT, '.registry.json');

export interface GithubConfigInternal {
  owner: string;
  repo: string;
  branch: string;
  token?: string;
  lastSyncedAt?: string;
  lastRemoteSha?: string;
}

export interface KurohostConfigInternal {
  hostAlias: string;
  host: string;
  sshPort: number;
  sshUser: string;
  identityFilePath: string;
  appDir: string;
  domain: string;
  appPort: number;
  processManager: ProcessManager;
  deployMethod: DeployMethod;
  deployWebhookUrl: string;
  deploySecret?: string;
  lastProbedAt?: string;
  lastProbeStatus?: 'reachable' | 'unreachable';
  lastProbeLatencyMs?: number;
  lastProbeMessage?: string;
}

export interface ProjectRecordInternal {
  id: string;
  name: string;
  description: string;
  framework: string;
  entryFile: string;
  createdAt: string;
  updatedAt: string;
  skill?: ChildSkillMetadata;
  github: GithubConfigInternal;
  kurohost: KurohostConfigInternal;
  deployments: DeployRecord[];
}

interface RegistryData {
  projects: ProjectRecordInternal[];
}

function ensureWorkspacesRoot(): void {
  if (!fs.existsSync(WORKSPACES_ROOT)) {
    fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
  }
}

export function sanitizeProjectId(id: string): string {
  const cleaned = id
    .toLowerCase()
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (!cleaned) {
    throw new Error('Invalid project identifier.');
  }
  return cleaned;
}

export function getProjectDir(projectId: string): string {
  const safeId = sanitizeProjectId(projectId);
  const resolved = path.resolve(WORKSPACES_ROOT, safeId);
  if (!resolved.startsWith(WORKSPACES_ROOT + path.sep)) {
    throw new Error('Invalid project directory path.');
  }
  return resolved;
}

export function safeResolveProjectFile(projectId: string, relPath: string): string {
  const projectDir = getProjectDir(projectId);
  const normalized = relPath.replace(/^\/+/, '').replace(/\\/g, '/');
  if (!normalized || normalized === '.' || normalized.split('/').includes('..')) {
    throw new Error(`Invalid file path: ${relPath}`);
  }
  if (normalized === '.git' || normalized.startsWith('.git/')) {
    throw new Error('Direct edits to .git internals are not allowed.');
  }
  const resolved = path.resolve(projectDir, normalized);
  if (!resolved.startsWith(projectDir + path.sep)) {
    throw new Error(`Path escapes project workspace: ${relPath}`);
  }
  return resolved;
}

function readRegistry(): RegistryData {
  ensureWorkspacesRoot();
  if (!fs.existsSync(REGISTRY_FILE)) {
    return { projects: [] };
  }
  try {
    const raw = fs.readFileSync(REGISTRY_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as RegistryData;
    return { projects: Array.isArray(parsed.projects) ? parsed.projects : [] };
  } catch {
    return { projects: [] };
  }
}

function writeRegistry(data: RegistryData): void {
  ensureWorkspacesRoot();
  fs.writeFileSync(REGISTRY_FILE, JSON.stringify(data, null, 2), 'utf-8');
}

const DEFAULT_ADMIN_EMAIL = 'veteran.wislee@gmail.com';
const SYSTEM_HIDDEN_SKILL_IDS = new Set(['pulse-api-monitor', 'launchpad-waitlist']);
const PET_SPECIES_POOL: PetSpecies[] = ['fox', 'owl', 'cat', 'turtle', 'pup', 'dragon'];
const PET_PREFIXES: Record<PetSpecies, string[]> = {
  fox: ['Ember', 'Spark', 'Amber'],
  owl: ['Pulse', 'Lumen', 'Nova'],
  cat: ['Volt', 'Pixel', 'Nimbus'],
  turtle: ['Sprout', 'Shell', 'Moss'],
  pup: ['Orbit', 'Bolt', 'Comet'],
  dragon: ['Aqua', 'Aether', 'Draco'],
};

const VALID_ICON_THEMES: SkillIconTheme[] = [
  'finance',
  'health',
  'calendar',
  'game',
  'chat',
  'analytics',
  'code',
  'shopping',
  'music',
  'travel',
  'utility',
  'general',
];

export function inferIconTheme(name: string, description: string, category?: SkillCategory): SkillIconTheme {
  const hay = `${name} ${description}`.toLowerCase();
  if (/(expense|budget|invoice|money|pay|split|finance|bank|crypto|stock|wallet|tax|loan)/.test(hay)) return 'finance';
  if (/(habit|workout|fitness|health|sleep|water|diet|gym|run|meditat|step|calorie)/.test(hay)) return 'health';
  if (/(calendar|schedule|task|todo|remind|note|agenda|plan|timer|pomodoro|clock)/.test(hay)) return 'calendar';
  if (/(game|poker|hold|card|chess|quiz|trivia|arcade|puzzle|dice|score|play)/.test(hay)) return 'game';
  if (/(chat|message|mail|social|community|forum|bot|support|contact)/.test(hay)) return 'chat';
  if (/(monitor|analytic|metric|chart|dashboard|report|uptime|latency|stats|kpi|track)/.test(hay)) return 'analytics';
  if (/(code|dev|api|git|deploy|server|vps|terminal|json|regex|build|sql)/.test(hay)) return 'code';
  if (/(shop|store|cart|product|order|inventory|ecommerce|price|catalog|waitlist)/.test(hay)) return 'shopping';
  if (/(music|audio|song|podcast|beat|synth|radio|playlist|sound|video)/.test(hay)) return 'music';
  if (/(travel|trip|flight|hotel|map|weather|route|location|itinerary)/.test(hay)) return 'travel';
  if (/(convert|calc|unit|qr|pdf|tool|scan|generator|utility|password)/.test(hay)) return 'utility';
  if (category === 'Operations' || category === 'Data') return 'analytics';
  if (category === 'Productivity') return 'calendar';
  if (category === 'Growth') return 'shopping';
  if (category === 'Utility') return 'utility';
  return 'general';
}

export function pickPetForId(id: string): { petSpecies: PetSpecies; petName: string } {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  const petSpecies = PET_SPECIES_POOL[hash % PET_SPECIES_POOL.length];
  const prefixes = PET_PREFIXES[petSpecies];
  const prefix = prefixes[(hash >>> 3) % prefixes.length];
  const speciesLabel = petSpecies.charAt(0).toUpperCase() + petSpecies.slice(1);
  return { petSpecies, petName: `${prefix} ${speciesLabel}` };
}

export function buildDefaultSkillMetadata(
  id: string,
  name: string,
  description: string,
  template?: string
): ChildSkillMetadata {
  const defaultPet = pickPetForId(id);
  const isSystemHidden = SYSTEM_HIDDEN_SKILL_IDS.has(id);

  if (template === 'api-monitor' || id.includes('monitor') || id.includes('api')) {
    return {
      slug: id,
      category: 'Operations',
      summary: description || `Monitors service uptime, latency metrics, and health endpoints via ${name}.`,
      capabilities: [
        'Run live service endpoint health checks',
        'Track edge gateway, auth, and webhook latency',
        'Expose /health JSON status endpoint for Kurohost VPS',
      ],
      triggers: ['check api health', 'monitor uptime', 'latency report', name.toLowerCase()],
      endpoints: ['/health'],
      enabled: true,
      pinned: false,
      usageCount: 0,
      buildStatus: 'built',
      petSpecies: 'owl',
      petName: 'Pulse Owl',
      iconTheme: 'analytics',
      isSystemHidden,
      adminEmail: DEFAULT_ADMIN_EMAIL,
    };
  }
  if (template === 'saas-waitlist' || id.includes('waitlist') || id.includes('launchpad')) {
    return {
      slug: id,
      category: 'Growth',
      summary: description || `Product launch portal with interactive VPS capacity estimator and cohort waitlist.`,
      capabilities: [
        'Estimate Kurohost VPS CPU & RAM capacity by traffic volume',
        'Capture early-access cohort waitlist reservations',
        'Serve responsive product launch landing page',
      ],
      triggers: ['estimate vps capacity', 'open waitlist', 'size server', name.toLowerCase()],
      endpoints: ['/'],
      enabled: true,
      pinned: false,
      usageCount: 0,
      buildStatus: 'built',
      petSpecies: 'fox',
      petName: 'Ember Fox',
      iconTheme: 'shopping',
      isSystemHidden,
      adminEmail: DEFAULT_ADMIN_EMAIL,
    };
  }
  return {
    slug: id,
    category: 'Custom',
    summary: description || `Child application skill providing ${name} functionality inside Bob the Genie.`,
    capabilities: [`Launch and interact with ${name}`, 'Deploy standalone or access via Bob the Genie stage'],
    triggers: [name.toLowerCase(), id.replace(/-/g, ' ')],
    endpoints: ['/'],
    enabled: true,
    pinned: false,
    usageCount: 0,
    buildStatus: template === 'chat-child' ? 'in_progress' : 'built',
    petSpecies: defaultPet.petSpecies,
    petName: defaultPet.petName,
    iconTheme: inferIconTheme(name, description, 'Custom'),
    isSystemHidden,
    adminEmail: DEFAULT_ADMIN_EMAIL,
    avatar: buildDefaultAppAvatar(id, name),
  };
}

const AVATAR_VARIANTS: AppAvatarVariant[] = [
  'bot',
  'orb',
  'shield',
  'cube',
  'prism',
  'compass',
  'pulse',
  'spark',
];

const AVATAR_PALETTES: Array<{ bgFrom: string; bgTo: string; accent: string }> = [
  { bgFrom: '#1d4ed8', bgTo: '#0f172a', accent: '#60a5fa' },
  { bgFrom: '#047857', bgTo: '#064e3b', accent: '#34d399' },
  { bgFrom: '#b45309', bgTo: '#451a03', accent: '#fbbf24' },
  { bgFrom: '#0e7490', bgTo: '#083344', accent: '#22d3ee' },
  { bgFrom: '#be123c', bgTo: '#4c0519', accent: '#fb7185' },
  { bgFrom: '#4338ca', bgTo: '#1e1b4b', accent: '#818cf8' },
  { bgFrom: '#0f766e', bgTo: '#134e4a', accent: '#2dd4bf' },
  { bgFrom: '#334155', bgTo: '#0f172a', accent: '#94a3b8' },
];

export function computeAppInitials(name: string): string {
  const words = name
    .trim()
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  const clean = (words[0] || 'AP').replace(/[^a-zA-Z0-9]/g, '');
  return clean.slice(0, 2).toUpperCase() || 'AP';
}

export function buildDefaultAppAvatar(seedRaw: string, name: string): AppAvatar {
  const seed = (seedRaw || name || 'app').trim();
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const variant = AVATAR_VARIANTS[hash % AVATAR_VARIANTS.length];
  const palette = AVATAR_PALETTES[(hash >>> 3) % AVATAR_PALETTES.length];
  return {
    variant,
    bgFrom: palette.bgFrom,
    bgTo: palette.bgTo,
    accent: palette.accent,
    initials: computeAppInitials(name),
    seed,
  };
}

export function ensureProjectSkill(p: ProjectRecordInternal): ChildSkillMetadata {
  const defaults = buildDefaultSkillMetadata(p.id, p.name, p.description);
  const forceSystemHidden = SYSTEM_HIDDEN_SKILL_IDS.has(p.id);
  const defaultAvatar = buildDefaultAppAvatar(p.id, p.name);
  if (!p.skill) return { ...defaults, avatar: defaultAvatar };
  return {
    ...defaults,
    ...p.skill,
    buildStatus: p.skill.buildStatus === 'in_progress' || p.skill.buildStatus === 'built'
      ? p.skill.buildStatus
      : defaults.buildStatus,
    petSpecies: p.skill.petSpecies || defaults.petSpecies,
    petName: p.skill.petName || defaults.petName,
    iconTheme:
      p.skill.iconTheme && VALID_ICON_THEMES.includes(p.skill.iconTheme)
        ? p.skill.iconTheme
        : inferIconTheme(p.name, p.description, p.skill.category),
    isSystemHidden: forceSystemHidden ? true : Boolean(p.skill.isSystemHidden),
    userHidden: Boolean(p.skill.userHidden),
    adminEmail: p.skill.adminEmail || DEFAULT_ADMIN_EMAIL,
    avatar: p.skill.avatar?.variant
      ? {
          ...defaultAvatar,
          ...p.skill.avatar,
          initials: p.skill.avatar.initials || computeAppInitials(p.name),
        }
      : defaultAvatar,
  };
}

export function buildSkillManifestFile(project: ProjectRecordInternal): string {
  const skill = ensureProjectSkill(project);
  return JSON.stringify(
    {
      parent: 'Bob the Genie',
      adminEmail: skill.adminEmail || DEFAULT_ADMIN_EMAIL,
      childAppId: project.id,
      name: project.name,
      avatar: skill.avatar,
      framework: project.framework,
      entryFile: project.entryFile,
      accessRoute: `/preview/${project.id}/`,
      externalUrl: skill.externalUrl,
      kurohostHost: project.kurohost.domain || project.kurohost.host || undefined,
      skill,
    },
    null,
    2
  );
}

const projectVersionCache = new Map<string, { updatedAt: string; info: ProjectVersionSummary }>();

function formatVersionTag(indexFromOne: number): string {
  const safe = Math.max(1, indexFromOne);
  return `v1.${safe - 1}`;
}

export function computeFallbackVersionInfo(p: ProjectRecordInternal, skill: ChildSkillMetadata): ProjectVersionSummary {
  const cached = projectVersionCache.get(p.id);
  if (cached && cached.updatedAt === p.updatedAt) {
    return {
      ...cached.info,
      progressPercent: skill.buildStatus === 'built' ? 100 : cached.info.progressPercent,
    };
  }
  const deployCount = Array.isArray(p.deployments) ? p.deployments.length : 0;
  const baseVersions = Math.max(1, deployCount + 1);
  let progressPercent = skill.buildStatus === 'built' ? 100 : 30;
  if (skill.buildStatus !== 'built') {
    try {
      const files = listProjectFiles(p.id);
      const htmlFile = files.find((f) => f.path === 'index.html');
      let score = 20;
      if (htmlFile && htmlFile.size > 400) score += 25;
      if (files.length >= 4) score += 15;
      if (files.length >= 6) score += 10;
      if (deployCount > 0) score += 15;
      if (p.github.owner && p.github.repo) score += 5;
      progressPercent = Math.min(95, score);
    } catch {
      progressPercent = 25;
    }
  }
  return {
    progressPercent,
    versionCount: baseVersions,
    latestVersion: formatVersionTag(baseVersions),
    availableVersions: [
      {
        label: formatVersionTag(baseVersions),
        shortSha: p.github.lastRemoteSha?.slice(0, 7) || 'initial',
        message: skill.buildStatus === 'built' ? 'Latest ready build' : 'Active workspace draft',
        date: p.updatedAt,
      },
    ],
  };
}

export async function computeProjectVersionInfo(p: ProjectRecordInternal): Promise<ProjectVersionSummary> {
  const skill = ensureProjectSkill(p);
  const cached = projectVersionCache.get(p.id);
  if (cached && cached.updatedAt === p.updatedAt) {
    return {
      ...cached.info,
      progressPercent: skill.buildStatus === 'built' ? 100 : cached.info.progressPercent,
    };
  }

  let totalCommits = 0;
  let availableVersions: ProjectVersionItem[] = [];
  try {
    const countRaw = await runGit(p.id, ['rev-list', '--count', 'HEAD']).catch(() => '0');
    totalCommits = Math.max(0, Number.parseInt(countRaw, 10) || 0);
    const logRaw = await runGit(p.id, [
      'log',
      '-n',
      '8',
      '--pretty=format:%h%x1f%s%x1f%cI',
    ]).catch(() => '');

    if (logRaw) {
      const rows = logRaw.split('\n').filter(Boolean);
      const effectiveTotal = Math.max(totalCommits, rows.length);
      totalCommits = effectiveTotal;
      availableVersions = rows.map((row, idx) => {
        const [shortSha, message, date] = row.split('\x1f');
        return {
          label: formatVersionTag(effectiveTotal - idx),
          shortSha: shortSha || 'head',
          message: message || 'Workspace snapshot',
          date: date || p.updatedAt,
        };
      });
    }
  } catch {
    // Fallback if git repo not yet initialized
  }

  const versionCount = Math.max(1, totalCommits);
  if (availableVersions.length === 0) {
    availableVersions = [
      {
        label: formatVersionTag(versionCount),
        shortSha: 'initial',
        message: 'Initial scaffold',
        date: p.createdAt,
      },
    ];
  }

  let progressPercent = 100;
  if (skill.buildStatus !== 'built') {
    let score = 20;
    try {
      const files = listProjectFiles(p.id);
      const htmlFile = files.find((f) => f.path === 'index.html');
      if (htmlFile && htmlFile.size > 400) score += 25;
      if (files.length >= 4) score += 15;
      if (files.length >= 6) score += 10;
    } catch {
      // ignore fs error
    }
    if (totalCommits >= 2) score += 15;
    if (p.deployments.length > 0) score += 10;
    progressPercent = Math.min(95, score);
  }

  const info: ProjectVersionSummary = {
    progressPercent,
    versionCount,
    latestVersion: formatVersionTag(versionCount),
    availableVersions,
  };
  projectVersionCache.set(p.id, { updatedAt: p.updatedAt, info });
  return info;
}

export function toPublicProject(p: ProjectRecordInternal, versionInfoOverride?: ProjectVersionSummary): ProjectSummary {
  const skill = ensureProjectSkill(p);
  const github: GithubConfigPublic = {
    owner: p.github.owner,
    repo: p.github.repo,
    branch: p.github.branch,
    hasToken: Boolean(p.github.token && p.github.token.trim().length > 0),
    lastSyncedAt: p.github.lastSyncedAt,
    lastRemoteSha: p.github.lastRemoteSha,
  };
  const kurohost: KurohostConfigPublic = {
    hostAlias: p.kurohost.hostAlias || 'wizzgames-server',
    host: p.kurohost.host,
    sshPort: p.kurohost.sshPort,
    sshUser: p.kurohost.sshUser,
    identityFilePath: p.kurohost.identityFilePath || '',
    appDir: p.kurohost.appDir,
    domain: p.kurohost.domain,
    appPort: p.kurohost.appPort,
    processManager: p.kurohost.processManager,
    deployMethod: p.kurohost.deployMethod,
    deployWebhookUrl: p.kurohost.deployWebhookUrl,
    hasDeploySecret: Boolean(p.kurohost.deploySecret && p.kurohost.deploySecret.trim().length > 0),
    lastProbedAt: p.kurohost.lastProbedAt,
    lastProbeStatus: p.kurohost.lastProbeStatus,
    lastProbeLatencyMs: p.kurohost.lastProbeLatencyMs,
    lastProbeMessage: p.kurohost.lastProbeMessage,
  };
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    framework: p.framework,
    entryFile: p.entryFile,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    skill,
    github,
    kurohost,
    deployments: p.deployments,
    versionInfo: versionInfoOverride || computeFallbackVersionInfo(p, skill),
  };
}

export async function runGit(projectId: string, args: string[], envExtra?: Record<string, string>): Promise<string> {
  const cwd = getProjectDir(projectId);
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    env: { ...process.env, ...envExtra },
    maxBuffer: 4 * 1024 * 1024,
  });
  return stdout.trim();
}

async function initGitRepo(projectId: string, initialMessage = 'Initial commit from Wislee de Genie'): Promise<void> {
  const cwd = getProjectDir(projectId);
  if (!fs.existsSync(path.join(cwd, '.git'))) {
    try {
      await runGit(projectId, ['init', '-b', 'main']);
    } catch {
      await runGit(projectId, ['init']);
      await runGit(projectId, ['checkout', '-B', 'main']);
    }
    await runGit(projectId, ['config', 'user.name', 'Wislee de Genie Builder']);
    await runGit(projectId, ['config', 'user.email', 'builder@wislee.local']);
    await runGit(projectId, ['add', '-A']);
    await runGit(projectId, ['commit', '-m', initialMessage]);
  }
}

export function generateKurohostConfigs(project: ProjectRecordInternal): Record<string, string> {
  const kh = project.kurohost;
  const safeName = sanitizeProjectId(project.id);
  const domain = kh.domain || `${safeName}.kurohost.app`;
  const appPort = kh.appPort || 3000;
  const appDir = kh.appDir || `/var/www/${safeName}`;
  const branch = project.github.branch || 'main';
  const repoSlug = project.github.owner && project.github.repo
    ? `${project.github.owner}/${project.github.repo}`
    : `your-org/${safeName}`;

  const nginxConf = `server {
    listen 80;
    server_name ${domain};

    location / {
        proxy_pass http://127.0.0.1:${appPort};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
`;

  const ecosystemConfig = `module.exports = {
  apps: [
    {
      name: '${safeName}',
      script: 'server.js',
      cwd: '${appDir}',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: ${appPort}
      }
    }
  ]
};
`;

  const dockerfile = `FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev || true
COPY . .
EXPOSE ${appPort}
ENV PORT=${appPort}
ENV NODE_ENV=production
CMD ["node", "server.js"]
`;

  const setupScript = `#!/usr/bin/env bash
set -euo pipefail

APP_NAME="${safeName}"
APP_DIR="${appDir}"
DOMAIN="${domain}"
APP_PORT="${appPort}"

echo "Provisioning $APP_NAME on Kurohost VPS (${kh.host || '103.207.183.21'})..."
SUDO=""
if [ "$(id -u)" -ne 0 ]; then
  SUDO="sudo"
fi

$SUDO mkdir -p "$APP_DIR"
$SUDO chown -R "$USER":"$USER" "$APP_DIR"

cd "$APP_DIR"
if [ -f package.json ]; then
  npm install --omit=dev
fi

${
  kh.processManager === 'docker'
    ? `docker build -t "$APP_NAME:latest" .
docker rm -f "$APP_NAME" || true
docker run -d --name "$APP_NAME" --restart unless-stopped -p "127.0.0.1:${appPort}:${appPort}" "$APP_NAME:latest"`
    : kh.processManager === 'systemd'
      ? `$SUDO tee "/etc/systemd/system/$APP_NAME.service" >/dev/null <<EOF
[Unit]
Description=$APP_NAME
After=network.target

[Service]
Type=simple
WorkingDirectory=$APP_DIR
ExecStart=/usr/bin/node $APP_DIR/server.js
Restart=on-failure
Environment=PORT=$APP_PORT
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF
$SUDO systemctl daemon-reload
$SUDO systemctl enable --now "$APP_NAME"`
      : `pm2 startOrReload ecosystem.config.cjs --env production
pm2 save`
}

if command -v nginx >/dev/null 2>&1; then
  $SUDO cp nginx.conf "/etc/nginx/sites-available/$APP_NAME"
  $SUDO ln -sf "/etc/nginx/sites-available/$APP_NAME" "/etc/nginx/sites-enabled/$APP_NAME"
  $SUDO nginx -t && $SUDO systemctl reload nginx
fi

echo "Deployment complete for https://$DOMAIN"
`;

  const githubWorkflow = `name: Deploy to Kurohost VPS

on:
  push:
    branches:
      - ${branch}

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository (${repoSlug})
        uses: actions/checkout@v4

      - name: Sync application to Kurohost VPS
        uses: appleboy/scp-action@v0.1.7
        with:
          host: \${{ secrets.KUROHOST_HOST }}
          username: \${{ secrets.KUROHOST_USER }}
          key: \${{ secrets.KUROHOST_SSH_KEY }}
          port: \${{ secrets.KUROHOST_SSH_PORT || '${kh.sshPort || 22}' }}
          source: "."
          target: "${appDir}"

      - name: Restart service on Kurohost VPS
        uses: appleboy/ssh-action@v1.0.3
        with:
          host: \${{ secrets.KUROHOST_HOST }}
          username: \${{ secrets.KUROHOST_USER }}
          key: \${{ secrets.KUROHOST_SSH_KEY }}
          port: \${{ secrets.KUROHOST_SSH_PORT || '${kh.sshPort || 22}' }}
          script: |
            cd ${appDir}
            bash setup-kurohost.sh
`;

  return {
    'nginx.conf': nginxConf,
    'ecosystem.config.cjs': ecosystemConfig,
    Dockerfile: dockerfile,
    'setup-kurohost.sh': setupScript,
    '.github/workflows/deploy-kurohost.yml': githubWorkflow,
  };
}

function getTemplateFiles(template: string, name: string, description: string): Record<string, string> {
  if (template === 'api-monitor') {
    return {
      'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <script src="https://cdn.tailwindcss.com"></script>
  </head>
  <body class="bg-slate-950 text-slate-100 min-h-screen antialiased">
    <div class="max-w-5xl mx-auto px-6 py-10">
      <header class="flex items-center justify-between border-b border-slate-800 pb-6 mb-8">
        <div>
          <h1 class="text-2xl font-semibold tracking-tight">${name}</h1>
          <p class="text-sm text-slate-400 mt-1">${description}</p>
        </div>
        <button id="refreshBtn" class="px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors">
          Run Health Check
        </button>
      </header>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <div class="p-5 rounded-xl bg-slate-900 border border-slate-800">
          <div class="text-xs text-slate-400">Monitored Targets</div>
          <div id="statTotal" class="text-2xl font-semibold mt-2 font-mono tabular-nums">3</div>
        </div>
        <div class="p-5 rounded-xl bg-slate-900 border border-slate-800">
          <div class="text-xs text-slate-400">Healthy Services</div>
          <div id="statHealthy" class="text-2xl font-semibold mt-2 text-emerald-400 font-mono tabular-nums">3</div>
        </div>
        <div class="p-5 rounded-xl bg-slate-900 border border-slate-800">
          <div class="text-xs text-slate-400">Mean Latency</div>
          <div id="statLatency" class="text-2xl font-semibold mt-2 font-mono tabular-nums">42 ms</div>
        </div>
      </div>

      <section class="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 class="text-sm font-semibold">Service Endpoints</h2>
          <span class="text-xs text-slate-400 font-mono" id="lastChecked">Checked just now</span>
        </div>
        <div id="endpointRows" class="divide-y divide-slate-800"></div>
      </section>
    </div>
    <script src="app.js"></script>
  </body>
</html>
`,
      'app.js': `const services = [
  { name: 'Primary Edge Gateway', url: 'https://api.example.com/health', status: 'Healthy', latency: 28, region: 'eu-central' },
  { name: 'Auth Token Issuer', url: 'https://auth.example.com/ready', status: 'Healthy', latency: 44, region: 'us-west' },
  { name: 'Webhook Worker', url: 'https://hooks.example.com/ping', status: 'Healthy', latency: 54, region: 'ap-northeast' },
];

function render() {
  const rows = document.getElementById('endpointRows');
  rows.innerHTML = services
    .map(
      (s) => \`
      <div class="px-5 py-3.5 flex items-center justify-between text-sm hover:bg-slate-800/40 transition-colors">
        <div>
          <div class="font-medium text-slate-100">\${s.name}</div>
          <div class="text-xs text-slate-400 font-mono mt-0.5">\${s.url} · \${s.region}</div>
        </div>
        <div class="flex items-center gap-6 font-mono tabular-nums text-xs">
          <span class="text-slate-300">\${s.latency} ms</span>
          <span class="text-emerald-400 font-medium">\${s.status}</span>
        </div>
      </div>\`
    )
    .join('');

  const avg = Math.round(services.reduce((acc, s) => acc + s.latency, 0) / services.length);
  document.getElementById('statLatency').textContent = \`\${avg} ms\`;
  document.getElementById('lastChecked').textContent = 'Checked ' + new Date().toLocaleTimeString();
}

document.getElementById('refreshBtn').addEventListener('click', () => {
  services.forEach((s) => {
    s.latency = Math.max(18, Math.min(95, s.latency + Math.round((Math.random() - 0.5) * 14)));
  });
  render();
});

render();
`,
      'server.js': `import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = process.env.PORT || 3000;
const MIME = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, service: '${name}', timestamp: new Date().toISOString() }));
    return;
  }
  const reqPath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const filePath = path.join(process.cwd(), reqPath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, () => console.log('Listening on port', PORT));
`,
      'package.json': JSON.stringify(
        {
          name: sanitizeProjectId(name),
          version: '1.0.0',
          type: 'module',
          scripts: { start: 'node server.js' },
        },
        null,
        2
      ),
    };
  }

  if (template === 'saas-waitlist') {
    return {
      'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body class="bg-white text-slate-900 antialiased">
    <header class="max-w-5xl mx-auto px-6 py-6 flex items-center justify-between border-b border-slate-200">
      <a href="#" class="text-lg font-bold tracking-tight">${name}</a>
      <nav class="hidden sm:flex items-center gap-6 text-sm text-slate-600">
        <a href="#features" class="hover:text-slate-900">Architecture</a>
        <a href="#estimator" class="hover:text-slate-900">Capacity</a>
        <a href="#waitlist" class="hover:text-slate-900">Early Access</a>
      </nav>
      <a href="#waitlist" class="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors">
        Request Access
      </a>
    </header>

    <main class="max-w-5xl mx-auto px-6 py-16">
      <section class="max-w-2xl">
        <p class="text-xs font-medium text-blue-600 mb-3">Production Infrastructure · Self-Hosted Ready</p>
        <h1 class="text-4xl sm:text-5xl font-bold tracking-tight text-slate-950 leading-tight">
          Ship deterministic cloud workflows without vendor lock-in.
        </h1>
        <p class="text-base text-slate-600 mt-5 leading-relaxed">
          ${description} Built for engineering teams deploying directly to dedicated VPS nodes with automated Git releases.
        </p>
      </section>

      <section id="features" class="grid grid-cols-1 md:grid-cols-3 gap-6 mt-14 pt-12 border-t border-slate-200">
        <div>
          <h2 class="text-base font-semibold">01. Zero-Downtime Releases</h2>
          <p class="text-sm text-slate-600 mt-2">Atomic artifact deploys over Nginx and PM2 with instant commit rollbacks.</p>
        </div>
        <div>
          <h2 class="text-base font-semibold">02. Git-Native Versioning</h2>
          <p class="text-sm text-slate-600 mt-2">Every workspace change maps cleanly to branchable commits synced with GitHub.</p>
        </div>
        <div>
          <h2 class="text-base font-semibold">03. Predictable Cost</h2>
          <p class="text-sm text-slate-600 mt-2">Run full-stack workloads on your own Kurohost VPS instance without egress surprises.</p>
        </div>
      </section>

      <section id="estimator" class="mt-14 p-8 rounded-xl border border-slate-200 bg-slate-50 grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
        <div>
          <h2 class="text-xl font-semibold">Compute Capacity Estimator</h2>
          <p class="text-sm text-slate-600 mt-2">Slide monthly request volume to size your Kurohost VPS node.</p>
          <input id="reqRange" type="range" min="100" max="5000" step="100" value="1200" class="w-full mt-6 accent-blue-600" />
          <div class="flex justify-between text-xs text-slate-500 mt-2 font-mono tabular-nums">
            <span>100k req/mo</span>
            <span id="reqLabel" class="text-slate-900 font-semibold">1,200k req/mo</span>
            <span>5,000k req/mo</span>
          </div>
        </div>
        <div class="p-6 rounded-lg bg-white border border-slate-200">
          <div class="text-xs text-slate-500">Recommended Node Profile</div>
          <div id="nodeProfile" class="text-2xl font-bold mt-1">4 vCPU · 8 GB RAM</div>
          <div id="nodeNote" class="text-sm text-slate-600 mt-2">Headroom for Node.js cluster + Nginx reverse proxy.</div>
        </div>
      </section>

      <section id="waitlist" class="mt-14 pt-12 border-t border-slate-200">
        <h2 class="text-xl font-semibold">Join the Release Cohort</h2>
        <form id="waitlistForm" class="mt-4 flex flex-col sm:flex-row gap-3 max-w-lg">
          <input id="emailInput" type="email" required placeholder="engineer@company.com" class="flex-1 px-4 py-2.5 text-sm rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-600" />
          <button type="submit" class="px-5 py-2.5 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors">
            Reserve Slot
          </button>
        </form>
        <p id="formFeedback" class="text-sm text-emerald-700 mt-3 hidden"></p>
      </section>
    </main>
    <script src="app.js"></script>
  </body>
</html>
`,
      'styles.css': `html { scroll-behavior: smooth; }`,
      'app.js': `const range = document.getElementById('reqRange');
const reqLabel = document.getElementById('reqLabel');
const nodeProfile = document.getElementById('nodeProfile');
const nodeNote = document.getElementById('nodeNote');

range.addEventListener('input', () => {
  const val = Number(range.value);
  reqLabel.textContent = val.toLocaleString() + 'k req/mo';
  if (val < 1000) {
    nodeProfile.textContent = '2 vCPU · 4 GB RAM';
    nodeNote.textContent = 'Ideal for single-process Express + SQLite or static sites.';
  } else if (val < 3000) {
    nodeProfile.textContent = '4 vCPU · 8 GB RAM';
    nodeNote.textContent = 'Headroom for Node.js cluster + Nginx reverse proxy.';
  } else {
    nodeProfile.textContent = '8 vCPU · 16 GB RAM';
    nodeNote.textContent = 'High-concurrency Docker deployment with Redis cache.';
  }
});

document.getElementById('waitlistForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const email = document.getElementById('emailInput').value;
  const feedback = document.getElementById('formFeedback');
  feedback.textContent = 'Confirmed waitlist reservation for ' + email + '.';
  feedback.classList.remove('hidden');
  e.target.reset();
});
`,
      'server.js': `import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = process.env.PORT || 3000;
const MIME = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
};

const server = http.createServer((req, res) => {
  const reqPath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const filePath = path.join(process.cwd(), reqPath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, () => console.log('Server running on port', PORT));
`,
      'package.json': JSON.stringify(
        {
          name: sanitizeProjectId(name),
          version: '1.0.0',
          type: 'module',
          scripts: { start: 'node server.js' },
        },
        null,
        2
      ),
    };
  }

  // blank-web
  return {
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${name}</title>
    <script src="https://cdn.tailwindcss.com"></script>
  </head>
  <body class="bg-slate-50 text-slate-900 min-h-screen flex items-center justify-center p-6">
    <main class="max-w-xl w-full bg-white border border-slate-200 rounded-xl p-8">
      <h1 class="text-2xl font-bold tracking-tight">${name}</h1>
      <p class="text-slate-600 mt-2 text-sm">${description}</p>
      <div class="mt-6 pt-6 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
        <span>Ready for Gemini Assistant edits</span>
        <span class="font-mono">index.html</span>
      </div>
    </main>
    <script src="app.js"></script>
  </body>
</html>
`,
    'app.js': `console.log('${name} initialized');\n`,
    'server.js': `import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = process.env.PORT || 3000;
const server = http.createServer((req, res) => {
  const reqPath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const filePath = path.join(process.cwd(), reqPath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    res.writeHead(200);
    fs.createReadStream(filePath).pipe(res);
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});
server.listen(PORT, () => console.log('Server listening on', PORT));
`,
    'package.json': JSON.stringify(
      {
        name: sanitizeProjectId(name),
        version: '1.0.0',
        type: 'module',
        scripts: { start: 'node server.js' },
      },
      null,
      2
    ),
  };
}

export async function seedDefaultProjects(): Promise<void> {
  const registry = readRegistry();
  if (registry.projects.length > 0) {
    return;
  }

  await createProject({
    id: 'launchpad-waitlist',
    name: 'LaunchPad Waitlist',
    description: 'Product launch landing page with interactive VPS capacity calculator and waitlist capture.',
    template: 'saas-waitlist',
    framework: 'HTML / Tailwind / Node.js',
  });

  await createProject({
    id: 'pulse-api-monitor',
    name: 'Pulse API Monitor',
    description: 'Service endpoint uptime console with real-time latency sampling and Node health endpoint.',
    template: 'api-monitor',
    framework: 'HTML / Tailwind / Node.js',
  });
}

export async function listProjects(): Promise<ProjectSummary[]> {
  await seedDefaultProjects();
  const registry = readRegistry();
  let needsWrite = false;
  for (const proj of registry.projects) {
    if (!proj.skill) {
      proj.skill = buildDefaultSkillMetadata(proj.id, proj.name, proj.description);
      needsWrite = true;
      try {
        const skillPath = safeResolveProjectFile(proj.id, 'skill.json');
        if (!fs.existsSync(skillPath)) {
          fs.writeFileSync(skillPath, buildSkillManifestFile(proj), 'utf-8');
        }
      } catch {
        // Ignore if workspace dir missing
      }
    }
  }
  if (needsWrite) {
    writeRegistry(registry);
  }
  const enriched = await Promise.all(
    registry.projects.map(async (proj) => {
      const versionInfo = await computeProjectVersionInfo(proj);
      return toPublicProject(proj, versionInfo);
    })
  );
  return enriched;
}

export function updateProjectSkill(
  projectId: string,
  patch: Partial<{
    category: SkillCategory;
    summary: string;
    capabilities: string[];
    triggers: string[];
    endpoints: string[];
    enabled: boolean;
    pinned: boolean;
    buildStatus: BuildStatus;
    petSpecies: PetSpecies;
    petName: string;
    iconTheme: SkillIconTheme;
    isSystemHidden: boolean;
    userHidden: boolean;
    lastChatSnippet: string;
    lastAnalyzedAt: string;
    externalUrl: string;
    avatar: AppAvatar;
  }>
): ProjectSummary {
  const updated = updateProjectInternal(projectId, (p) => {
    const current = ensureProjectSkill(p);
    const nextSkill: ChildSkillMetadata = {
      ...current,
      ...(patch.category ? { category: patch.category } : {}),
      ...(typeof patch.summary === 'string' ? { summary: patch.summary.trim() } : {}),
      ...(Array.isArray(patch.capabilities)
        ? { capabilities: patch.capabilities.map((s) => s.trim()).filter(Boolean) }
        : {}),
      ...(Array.isArray(patch.triggers)
        ? { triggers: patch.triggers.map((s) => s.trim()).filter(Boolean) }
        : {}),
      ...(Array.isArray(patch.endpoints)
        ? { endpoints: patch.endpoints.map((s) => s.trim()).filter(Boolean) }
        : {}),
      ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
      ...(typeof patch.pinned === 'boolean' ? { pinned: patch.pinned } : {}),
      ...(patch.buildStatus === 'in_progress' || patch.buildStatus === 'built'
        ? { buildStatus: patch.buildStatus }
        : {}),
      ...(patch.petSpecies && PET_SPECIES_POOL.includes(patch.petSpecies)
        ? { petSpecies: patch.petSpecies }
        : {}),
      ...(typeof patch.petName === 'string' && patch.petName.trim()
        ? { petName: patch.petName.trim().slice(0, 40) }
        : {}),
      ...(patch.iconTheme && VALID_ICON_THEMES.includes(patch.iconTheme)
        ? { iconTheme: patch.iconTheme }
        : {}),
      ...(typeof patch.isSystemHidden === 'boolean' ? { isSystemHidden: patch.isSystemHidden } : {}),
      ...(typeof patch.userHidden === 'boolean' ? { userHidden: patch.userHidden } : {}),
      ...(typeof patch.lastChatSnippet === 'string'
        ? { lastChatSnippet: patch.lastChatSnippet.trim().slice(0, 160) }
        : {}),
      ...(patch.lastAnalyzedAt ? { lastAnalyzedAt: patch.lastAnalyzedAt } : {}),
      ...(typeof patch.externalUrl === 'string' ? { externalUrl: patch.externalUrl.trim() || undefined } : {}),
      ...(patch.avatar ? { avatar: patch.avatar } : {}),
    };
    return {
      ...p,
      skill: nextSkill,
    };
  });

  try {
    const skillPath = safeResolveProjectFile(updated.id, 'skill.json');
    fs.writeFileSync(skillPath, buildSkillManifestFile(updated), 'utf-8');
  } catch {
    // Non-fatal if workspace not initialized
  }

  return toPublicProject(updated);
}

export function updateProjectIdentity(
  projectId: string,
  input: {
    name?: string;
    description?: string;
    avatar?: Partial<AppAvatar>;
  }
): ProjectSummary {
  const updated = updateProjectInternal(projectId, (p) => {
    const nextName =
      typeof input.name === 'string' && input.name.trim()
        ? input.name.trim().slice(0, 64)
        : p.name;
    const nextDesc =
      typeof input.description === 'string' && input.description.trim()
        ? input.description.trim().slice(0, 260)
        : p.description;
    const currentSkill = ensureProjectSkill(p);
    const baseAvatar = currentSkill.avatar || buildDefaultAppAvatar(p.id, nextName);
    const nextVariant =
      input.avatar?.variant && AVATAR_VARIANTS.includes(input.avatar.variant)
        ? input.avatar.variant
        : baseAvatar.variant;
    const safeColor = (raw: unknown, fallback: string) =>
      typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim()) ? raw.trim() : fallback;

    const nextAvatar: AppAvatar = {
      variant: nextVariant,
      bgFrom: safeColor(input.avatar?.bgFrom, baseAvatar.bgFrom),
      bgTo: safeColor(input.avatar?.bgTo, baseAvatar.bgTo),
      accent: safeColor(input.avatar?.accent, baseAvatar.accent),
      initials:
        typeof input.avatar?.initials === 'string' && input.avatar.initials.trim()
          ? input.avatar.initials.trim().slice(0, 2).toUpperCase()
          : computeAppInitials(nextName),
      seed: typeof input.avatar?.seed === 'string' && input.avatar.seed.trim() ? input.avatar.seed.trim().slice(0, 48) : baseAvatar.seed,
    };

    return {
      ...p,
      name: nextName,
      description: nextDesc,
      skill: {
        ...currentSkill,
        avatar: nextAvatar,
      },
    };
  });

  try {
    const skillPath = safeResolveProjectFile(updated.id, 'skill.json');
    fs.writeFileSync(skillPath, buildSkillManifestFile(updated), 'utf-8');
  } catch {
    // Non-fatal
  }

  return toPublicProject(updated);
}

export function recordSkillUsage(projectId: string): ProjectSummary {
  const updated = updateProjectInternal(projectId, (p) => {
    const current = ensureProjectSkill(p);
    return {
      ...p,
      skill: {
        ...current,
        usageCount: (current.usageCount || 0) + 1,
        lastAccessedAt: new Date().toISOString(),
      },
    };
  });
  return toPublicProject(updated);
}

export function getProjectInternal(projectId: string): ProjectRecordInternal {
  const safeId = sanitizeProjectId(projectId);
  const registry = readRegistry();
  const found = registry.projects.find((p) => p.id === safeId);
  if (!found) {
    throw new Error(`Project "${safeId}" not found.`);
  }
  return found;
}

export function updateProjectInternal(
  projectId: string,
  updater: (current: ProjectRecordInternal) => ProjectRecordInternal
): ProjectRecordInternal {
  const safeId = sanitizeProjectId(projectId);
  const registry = readRegistry();
  const idx = registry.projects.findIndex((p) => p.id === safeId);
  if (idx === -1) {
    throw new Error(`Project "${safeId}" not found.`);
  }
  const updated = updater(registry.projects[idx]);
  updated.updatedAt = new Date().toISOString();
  registry.projects[idx] = updated;
  writeRegistry(registry);
  return updated;
}

export async function createProject(input: {
  id?: string;
  name: string;
  description: string;
  template?: string;
  framework?: string;
  skill?: Partial<{
    category: SkillCategory;
    summary: string;
    capabilities: string[];
    triggers: string[];
    endpoints: string[];
    pinned: boolean;
    buildStatus: BuildStatus;
    petSpecies: PetSpecies;
    petName: string;
    lastChatSnippet: string;
  }>;
}): Promise<ProjectSummary> {
  ensureWorkspacesRoot();
  const registry = readRegistry();
  const rawId = input.id || input.name;
  let safeId = sanitizeProjectId(rawId);
  if (registry.projects.some((p) => p.id === safeId)) {
    safeId = `${safeId}-${crypto.randomBytes(2).toString('hex')}`;
  }

  const now = new Date().toISOString();
  const cleanName = input.name.trim() || safeId;
  const cleanDesc = input.description.trim() || 'Child web application built in Bob the Genie.';
  const baseSkill = buildDefaultSkillMetadata(safeId, cleanName, cleanDesc, input.template);
  const project: ProjectRecordInternal = {
    id: safeId,
    name: cleanName,
    description: cleanDesc,
    framework: input.framework || 'HTML / Tailwind / Node.js',
    entryFile: 'index.html',
    createdAt: now,
    updatedAt: now,
    skill: {
      ...baseSkill,
      ...(input.skill?.category ? { category: input.skill.category } : {}),
      ...(input.skill?.summary ? { summary: input.skill.summary } : {}),
      ...(input.skill?.capabilities?.length ? { capabilities: input.skill.capabilities } : {}),
      ...(input.skill?.triggers?.length ? { triggers: input.skill.triggers } : {}),
      ...(input.skill?.endpoints?.length ? { endpoints: input.skill.endpoints } : {}),
      ...(typeof input.skill?.pinned === 'boolean' ? { pinned: input.skill.pinned } : {}),
      ...(input.skill?.buildStatus ? { buildStatus: input.skill.buildStatus } : {}),
      ...(input.skill?.petSpecies ? { petSpecies: input.skill.petSpecies } : {}),
      ...(input.skill?.petName ? { petName: input.skill.petName } : {}),
      ...(input.skill?.lastChatSnippet ? { lastChatSnippet: input.skill.lastChatSnippet } : {}),
    },
    github: {
      owner: '',
      repo: safeId,
      branch: 'main',
    },
    kurohost: {
      hostAlias: 'wizzgames-server',
      host: '103.207.183.21',
      sshPort: 22,
      sshUser: 'root',
      identityFilePath: 'C:/Users/WELCOME/.ssh/SVC-02896-ssh-key.pem',
      appDir: `/var/www/${safeId}`,
      domain: '',
      appPort: 3000,
      processManager: 'pm2',
      deployMethod: 'ssh-rsync',
      deployWebhookUrl: '',
    },
    deployments: [],
  };

  const dir = getProjectDir(safeId);
  fs.mkdirSync(dir, { recursive: true });

  const starterFiles = getTemplateFiles(input.template || 'blank-web', project.name, project.description);
  const kurohostFiles = generateKurohostConfigs(project);
  const allFiles: Record<string, string> = {
    ...starterFiles,
    ...kurohostFiles,
    'skill.json': buildSkillManifestFile(project),
  };

  for (const [relPath, content] of Object.entries(allFiles)) {
    const absPath = safeResolveProjectFile(safeId, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, content, 'utf-8');
  }

  await initGitRepo(safeId, `Initial scaffold and skill manifest for ${project.name}`);

  registry.projects.unshift(project);
  writeRegistry(registry);
  return toPublicProject(project);
}

export function deleteProject(projectId: string): void {
  const safeId = sanitizeProjectId(projectId);
  const registry = readRegistry();
  const next = registry.projects.filter((p) => p.id !== safeId);
  if (next.length === registry.projects.length) {
    throw new Error(`Project "${safeId}" not found.`);
  }
  writeRegistry({ projects: next });
  const dir = getProjectDir(safeId);
  if (fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function listProjectFiles(projectId: string): ProjectFileEntry[] {
  const dir = getProjectDir(projectId);
  if (!fs.existsSync(dir)) {
    return [];
  }
  const results: ProjectFileEntry[] = [];

  function walk(currentDir: string): void {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const stat = fs.statSync(fullPath);
        const rel = path.relative(dir, fullPath).replace(/\\/g, '/');
        results.push({
          path: rel,
          size: stat.size,
          updatedAt: stat.mtime.toISOString(),
        });
      }
    }
  }

  walk(dir);
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

export function readProjectFile(projectId: string, relPath: string): string {
  const absPath = safeResolveProjectFile(projectId, relPath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`File not found: ${relPath}`);
  }
  return fs.readFileSync(absPath, 'utf-8');
}

export function writeProjectFile(projectId: string, relPath: string, content: string): ProjectFileEntry {
  const absPath = safeResolveProjectFile(projectId, relPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, content, 'utf-8');
  const stat = fs.statSync(absPath);
  updateProjectInternal(projectId, (p) => p);
  return {
    path: relPath.replace(/^\/+/, '').replace(/\\/g, '/'),
    size: stat.size,
    updatedAt: stat.mtime.toISOString(),
  };
}

export function deleteProjectFile(projectId: string, relPath: string): void {
  const absPath = safeResolveProjectFile(projectId, relPath);
  if (fs.existsSync(absPath)) {
    fs.unlinkSync(absPath);
    updateProjectInternal(projectId, (p) => p);
  }
}

export async function getGitStatus(projectId: string): Promise<GitStatusInfo> {
  await initGitRepo(projectId);
  const branchRaw = await runGit(projectId, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => 'main');
  const branchesRaw = await runGit(projectId, ['branch', '--format=%(refname:short)']).catch(() => 'main');
  const statusRaw = await runGit(projectId, ['status', '--porcelain']).catch(() => '');
  const logRaw = await runGit(projectId, [
    'log',
    '-n',
    '30',
    '--pretty=format:%H%x1f%h%x1f%s%x1f%an%x1f%cI',
  ]).catch(() => '');

  const changes: GitChangedFile[] = statusRaw
    ? statusRaw
        .split('\n')
        .filter(Boolean)
        .map((line) => ({
          status: line.slice(0, 2).trim() || 'M',
          path: line.slice(3).trim(),
        }))
    : [];

  const commits: GitCommit[] = logRaw
    ? logRaw
        .split('\n')
        .filter(Boolean)
        .map((row) => {
          const [sha, shortSha, message, author, date] = row.split('\x1f');
          return { sha, shortSha, message, author, date };
        })
    : [];

  return {
    branch: branchRaw || 'main',
    branches: branchesRaw ? branchesRaw.split('\n').filter(Boolean) : ['main'],
    changes,
    commits,
  };
}

export async function getGitDiff(projectId: string, sha?: string): Promise<string> {
  await initGitRepo(projectId);
  if (sha) {
    if (!/^[a-fA-F0-9]{4,40}$/.test(sha)) {
      throw new Error('Invalid commit SHA.');
    }
    return await runGit(projectId, ['show', '--stat', '--patch', sha]);
  }
  const unstaged = await runGit(projectId, ['diff']).catch(() => '');
  const untrackedRaw = await runGit(projectId, ['ls-files', '--others', '--exclude-standard']).catch(() => '');
  const parts: string[] = [];
  if (unstaged) parts.push(unstaged);
  if (untrackedRaw) {
    for (const file of untrackedRaw.split('\n').filter(Boolean)) {
      parts.push(`New untracked file: ${file}`);
    }
  }
  return parts.join('\n\n') || 'Working tree clean — no uncommitted changes.';
}

export async function commitProjectChanges(
  projectId: string,
  message: string
): Promise<{ sha: string; shortSha: string; message: string; committed: boolean }> {
  await initGitRepo(projectId);
  await runGit(projectId, ['add', '-A']);
  const status = await runGit(projectId, ['status', '--porcelain']);
  if (!status) {
    const head = await runGit(projectId, ['rev-parse', 'HEAD']);
    return {
      sha: head,
      shortSha: head.slice(0, 7),
      message: 'Working tree already clean',
      committed: false,
    };
  }
  const cleanMsg = message.trim() || 'Update project files';
  await runGit(projectId, ['commit', '-m', cleanMsg]);
  const head = await runGit(projectId, ['rev-parse', 'HEAD']);
  updateProjectInternal(projectId, (p) => p);
  return {
    sha: head,
    shortSha: head.slice(0, 7),
    message: cleanMsg,
    committed: true,
  };
}

export async function switchGitBranch(projectId: string, branch: string, create = false): Promise<GitStatusInfo> {
  await initGitRepo(projectId);
  const safeBranch = branch.replace(/[^a-zA-Z0-9._/-]/g, '');
  if (!safeBranch) {
    throw new Error('Invalid branch name.');
  }
  if (create) {
    await runGit(projectId, ['checkout', '-B', safeBranch]);
  } else {
    await runGit(projectId, ['checkout', safeBranch]);
  }
  return getGitStatus(projectId);
}

export async function rollbackToCommit(projectId: string, sha: string): Promise<GitStatusInfo> {
  await initGitRepo(projectId);
  if (!/^[a-fA-F0-9]{4,40}$/.test(sha)) {
    throw new Error('Invalid commit SHA.');
  }
  await runGit(projectId, ['checkout', sha, '--', '.']);
  await runGit(projectId, ['add', '-A']);
  const status = await runGit(projectId, ['status', '--porcelain']);
  if (status) {
    await runGit(projectId, ['commit', '-m', `Rollback workspace to ${sha.slice(0, 7)}`]);
  }
  return getGitStatus(projectId);
}
