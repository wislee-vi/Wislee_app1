export type AssistantModelId =
  | 'gemini-4-hydrogen'
  | 'gemini-3.1-flash-lite'
  | 'gemini-4-neon'
  | 'gemini-4-carbon'
  | 'gemini-4-argon';

export type ModelSelectionMode = 'auto' | AssistantModelId;

export type GenieVoiceName = 'Charon' | 'Zephyr' | 'Puck' | 'Kore' | 'Fenrir';

export type QuotaMode = 'session' | 'daily' | 'monthly';

export type BuildStatus = 'in_progress' | 'built';

export type PetSpecies = 'fox' | 'owl' | 'cat' | 'turtle' | 'pup' | 'dragon';

export type SkillIconTheme =
  | 'finance'
  | 'health'
  | 'calendar'
  | 'game'
  | 'chat'
  | 'analytics'
  | 'code'
  | 'shopping'
  | 'music'
  | 'travel'
  | 'utility'
  | 'general';

export type UserApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface AuthUserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  isAdmin: boolean;
  approvalStatus: UserApprovalStatus;
}

export interface UserAccessRecord {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: 'admin' | 'user';
  status: UserApprovalStatus;
  note: string;
  reviewedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type PermissionKey =
  | 'workspace_code_write'
  | 'github_sync'
  | 'kurohost_vps_deploy'
  | 'google_calendar'
  | 'google_tasks'
  | 'web_search'
  | 'mobile_app_sync';

export interface RememberedPermission {
  key: PermissionKey;
  label: string;
  description: string;
  scope: string;
  granted: boolean;
  grantedBy?: string;
  grantedAt?: string;
  note?: string;
}

export interface PermissionRequestPrompt {
  id?: string;
  permissionKey: PermissionKey;
  label: string;
  reason: string;
  status: 'pending' | 'allowed' | 'denied';
  childProjectId?: string;
}

export interface YesNoMasterPrompt {
  id?: string;
  question: string;
  yesLabel?: string;
  noLabel?: string;
  status: 'pending' | 'yes' | 'no';
  childProjectId?: string;
}

export interface DailyAppTimerSnapshot {
  dayKey: string;
  usedSecondsToday: number;
  usedHoursToday: number;
  resetsAt: string;
  lastHeartbeatAt: string;
}

export interface NetworkUsageSnapshot {
  dayKey: string;
  serverBytesIn: number;
  serverBytesOut: number;
  serverTotalBytes: number;
  requestCount: number;
  lastUpdatedAt: string;
}

export type MobilePlatform = 'android' | 'ios' | 'both';

export type MobileSyncProtocol = 'oauth2' | 'rest_api' | 'webhook' | 'deep_link' | 'health_connect' | 'blocked';

export interface MobileSyncCatalogEntry {
  id: string;
  appName: string;
  platform: MobilePlatform;
  category: string;
  packageOrScheme: string;
  protocol: MobileSyncProtocol;
  syncAllowed: boolean;
  description: string;
  learnedCapabilities: string[];
  integrationPattern: string;
  blockedReason?: string;
}

export interface MobileAppSyncRecord {
  id: string;
  appName: string;
  platform: MobilePlatform;
  packageOrScheme: string;
  protocol: MobileSyncProtocol;
  syncAllowed: boolean;
  status: 'synced' | 'error';
  learnedCapabilities: string[];
  integrationPattern: string;
  endpointUrl?: string;
  connectedAt: string;
  lastSyncedAt: string;
  usageCount: number;
}

export interface ChatGptVerificationResult {
  configured: boolean;
  connected: boolean;
  latencyMs?: number;
  modelCount?: number;
  availableModels?: string[];
  statusCode?: number;
  message: string;
  checkedAt: string;
}

export type ConnectionState = 'connected' | 'degraded' | 'offline' | 'unconfigured';

export interface ConnectionCheckItem {
  id: string;
  label: string;
  group: 'core' | 'app';
  state: ConnectionState;
  stateLabel: string;
  latencyMs?: number;
  message: string;
  checkedAt: string;
}

export interface ConnectionsStatusSnapshot {
  checkedAt: string;
  restartedAt?: string;
  services: ConnectionCheckItem[];
  chatgpt: ChatGptVerificationResult;
}

export interface TokenUsageSnapshot {
  dayKey: string;
  quotaMode: QuotaMode;
  dailyBudget: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalTokens: number;
  requestCount: number;
  windowRequests: number;
  rpmLimit: number;
  rpmWindowResetAt: string | null;
  dailyResetAt: string;
  resetAt: string;
  lastUpdatedAt: string;
  byModel: Record<string, { tokens: number; requests: number }>;
  higherModelId: AssistantModelId;
  lowerModelId: AssistantModelId;
  higherModelLimit: number;
  higherModelTokens: number;
  higherModelPct: number;
  higherModelMaxed: boolean;
  higherModelCooldownUntil: string | null;
  recommendedLowerModel: AssistantModelId | null;
  preferredModel: ModelSelectionMode;
}

export interface ModelLimitPrompt {
  exhaustedModel: AssistantModelId;
  suggestedModel: AssistantModelId;
  reason: string;
  utilizationPct: number;
  retryPrompt?: string;
  source?: 'genie' | 'builder' | 'quota';
}

export interface VpsResourceMetrics {
  hostAlias: string;
  host: string;
  sshUser: string;
  sshPort: number;
  source: 'vps-live' | 'vps-synced' | 'host-runtime';
  tcpReachable: boolean | null;
  tcpLatencyMs: number | null;
  storage: {
    usedBytes: number;
    totalBytes: number;
    freeBytes: number;
    usedPercent: number;
    mountPath: string;
    workspaceBytes: number;
  };
  memory: {
    usedBytes: number;
    totalBytes: number;
    freeBytes: number;
    usedPercent: number;
  };
  cpuCores: number;
  loadAvg1m: number;
  uptimeSeconds: number;
  updatedAt: string;
  syncCommand: string;
}

export interface DetectedAiPlan {
  provider: 'gemini' | 'chatgpt';
  planName: string;
  shortLabel: string;
  status: 'active' | 'cancelled' | 'free' | 'unknown';
  emailSubject?: string;
  emailDate?: string;
  emailFrom?: string;
  snippet?: string;
}

export interface AccountPlansSnapshot {
  gmailAddress: string;
  checkedAt: string;
  gemini: DetectedAiPlan;
  chatgpt: DetectedAiPlan;
}

export type ThinkingDepth = 'LOW' | 'MEDIUM' | 'HIGH' | 'XHIGH';

export type ProcessManager = 'pm2' | 'systemd' | 'docker';

export type DeployMethod = 'webhook' | 'ssh-rsync' | 'github-actions';

export type SkillCategory = 'Operations' | 'Growth' | 'Productivity' | 'Data' | 'Utility' | 'Custom';

export type AppAvatarVariant =
  | 'bot'
  | 'orb'
  | 'shield'
  | 'cube'
  | 'prism'
  | 'compass'
  | 'pulse'
  | 'spark';

export interface AppAvatar {
  variant: AppAvatarVariant;
  bgFrom: string;
  bgTo: string;
  accent: string;
  initials: string;
  seed: string;
}

export interface ChildSkillMetadata {
  slug: string;
  category: SkillCategory;
  summary: string;
  capabilities: string[];
  triggers: string[];
  endpoints: string[];
  enabled: boolean;
  pinned: boolean;
  usageCount: number;
  buildStatus: BuildStatus;
  petSpecies: PetSpecies;
  petName: string;
  iconTheme: SkillIconTheme;
  isSystemHidden: boolean;
  userHidden?: boolean;
  adminEmail: string;
  lastChatSnippet?: string;
  lastAccessedAt?: string;
  lastAnalyzedAt?: string;
  externalUrl?: string;
  avatar?: AppAvatar;
}

export interface GithubConfigPublic {
  owner: string;
  repo: string;
  branch: string;
  hasToken: boolean;
  lastSyncedAt?: string;
  lastRemoteSha?: string;
}

export interface KurohostConfigPublic {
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
  hasDeploySecret: boolean;
  lastProbedAt?: string;
  lastProbeStatus?: 'reachable' | 'unreachable';
  lastProbeLatencyMs?: number;
  lastProbeMessage?: string;
}

export interface DeployRecord {
  id: string;
  timestamp: string;
  commitSha: string;
  commitMessage: string;
  targetHost: string;
  method: DeployMethod;
  status: 'success' | 'failed' | 'bundled';
  durationMs: number;
  summary: string;
  httpStatus?: number;
}

export interface ProjectVersionItem {
  label: string;
  shortSha: string;
  message: string;
  date: string;
}

export interface ProjectVersionSummary {
  progressPercent: number;
  versionCount: number;
  latestVersion: string;
  availableVersions: ProjectVersionItem[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  framework: string;
  entryFile: string;
  createdAt: string;
  updatedAt: string;
  skill: ChildSkillMetadata;
  github: GithubConfigPublic;
  kurohost: KurohostConfigPublic;
  deployments: DeployRecord[];
  versionInfo: ProjectVersionSummary;
}

export interface ProjectFileEntry {
  path: string;
  size: number;
  updatedAt: string;
}

export interface GitCommit {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string;
}

export interface GitChangedFile {
  status: string;
  path: string;
}

export interface GitStatusInfo {
  branch: string;
  branches: string[];
  changes: GitChangedFile[];
  commits: GitCommit[];
}

export interface ToolStep {
  id: string;
  name: string;
  args?: Record<string, unknown>;
  result?: string;
  status: 'running' | 'completed' | 'error';
}

export interface GroundingLink {
  title: string;
  uri: string;
}

export interface SkillLaunchAction {
  projectId: string;
  projectName: string;
  route: string;
  reason?: string;
  params?: Record<string, string>;
}

export interface ChatInputAttachment {
  id: string;
  kind: 'image' | 'audio' | 'document' | 'text';
  name: string;
  mimeType: string;
  sizeBytes: number;
  base64Data?: string;
  textContent?: string;
  previewUrl?: string;
}

export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatInputAttachment[];
  childProjectId?: string;
  model?: AssistantModelId;
  requestedModel?: ModelSelectionMode;
  routingNote?: string;
  limitPrompt?: ModelLimitPrompt;
  permissionRequest?: PermissionRequestPrompt;
  yesNoPrompt?: YesNoMasterPrompt;
  steps?: ToolStep[];
  thoughts?: string[];
  groundingLinks?: GroundingLink[];
  launchedSkill?: SkillLaunchAction;
  error?: string;
  createdAt: string;
}

export interface KurohostProbeResult {
  tcpReachable: boolean;
  tcpLatencyMs: number | null;
  tcpMessage: string;
  httpStatus: number | null;
  httpLatencyMs: number | null;
  httpMessage: string;
  checkedAt: string;
}

export interface GithubVerifyResult {
  ok: boolean;
  fullName?: string;
  private?: boolean;
  defaultBranch?: string;
  latestSha?: string;
  htmlUrl?: string;
  error?: string;
}

export type GenieMode = 'chat' | 'build';

// ============================================================================
// QA Testers (Integrated, Stress, Scenario & Rough Data)
// ============================================================================

export type TesterType = 'integrated' | 'stress' | 'scenario';

export type TestCaseStatus = 'pass' | 'warn' | 'fail';

export interface IntegratedCheckResult {
  id: string;
  name: string;
  endpoint: string;
  status: TestCaseStatus;
  httpStatus?: number | null;
  latencyMs: number;
  detail: string;
}

export interface StressTestMetrics {
  endpoint: string;
  concurrency: number;
  totalRequests: number;
  succeeded: number;
  failed: number;
  successRatePct: number;
  durationMs: number;
  requestsPerSec: number;
  bytesTransferred: number;
  minLatencyMs: number;
  avgLatencyMs: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
  maxLatencyMs: number;
  statusCounts: Record<string, number>;
  memoryDeltaMb: number;
}

export interface ScenarioTestCase {
  id: string;
  title: string;
  category:
    | 'boundary'
    | 'malformed'
    | 'injection'
    | 'unicode'
    | 'ssrf_path'
    | 'empty_null'
    | 'workflow'
    | 'ai_generated';
  roughInput: string;
  expectedBehavior: string;
  actualBehavior: string;
  httpStatus?: number | null;
  latencyMs: number;
  status: TestCaseStatus;
  recommendation?: string;
}

export interface QaTesterRunReport {
  id: string;
  testerType: TesterType;
  targetId: string;
  targetName: string;
  targetKind: 'parent' | 'child';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  summary: {
    total: number;
    passed: number;
    warned: number;
    failed: number;
    overallStatus: TestCaseStatus;
  };
  integratedChecks?: IntegratedCheckResult[];
  stressMetrics?: StressTestMetrics;
  scenarioCases?: ScenarioTestCase[];
}

// ============================================================================
// Bob the Genie DNS Server
// ============================================================================

export type DnsRecordType = 'A' | 'AAAA' | 'CNAME' | 'TXT' | 'MX' | 'NS' | 'SRV';

export interface DnsRecord {
  id: string;
  name: string;
  type: DnsRecordType;
  value: string;
  ttl: number;
  priority?: number;
  autoManaged?: boolean;
  appId?: string;
  comment?: string;
  createdAt: string;
}

export interface DnsQueryLogEntry {
  id: string;
  timestamp: string;
  clientAddress: string;
  protocol: 'udp' | 'doh' | 'api';
  qname: string;
  qtype: string;
  rcode: string;
  source: 'authoritative' | 'cache' | 'upstream' | 'error';
  answers: string[];
  latencyMs: number;
}

export interface DnsServerStatus {
  running: boolean;
  bindAddress: string;
  udpPort: number;
  dohPath: string;
  zoneDomain: string;
  defaultTargetIp: string;
  upstreamResolver: string;
  startedAt: string | null;
  uptimeSeconds: number;
  stats: {
    totalQueries: number;
    authoritativeHits: number;
    cacheHits: number;
    upstreamForwards: number;
    nxdomainCount: number;
    errorCount: number;
  };
  recordCount: number;
  cacheSize: number;
  lastError?: string | null;
}

export interface DnsResolveResult {
  qname: string;
  qtype: DnsRecordType;
  rcode: string;
  source: 'authoritative' | 'cache' | 'upstream' | 'udp-loopback' | 'error';
  latencyMs: number;
  answers: Array<{
    name: string;
    type: string;
    ttl: number;
    data: string;
  }>;
  resolvedAt: string;
}

// ============================================================================
// Audit Logs, Cache & Auto-Checkpoints
// ============================================================================

export type AuditCategory =
  | 'app'
  | 'chat'
  | 'tester'
  | 'dns'
  | 'checkpoint'
  | 'connection'
  | 'cache'
  | 'security'
  | 'system';

export type AuditSeverity = 'info' | 'success' | 'warn' | 'error';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  category: AuditCategory;
  severity: AuditSeverity;
  action: string;
  actor: string;
  targetId?: string;
  targetName?: string;
  detail: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface CheckpointRecord {
  id: string;
  timestamp: string;
  trigger: 'auto' | 'manual';
  projectId: string;
  projectName: string;
  commitSha: string;
  shortSha: string;
  message: string;
  filesChanged: number;
}

export interface CheckpointSchedulerState {
  enabled: boolean;
  intervalMinutes: number;
  lastRunAt: string | null;
  nextRunAt: string | null;
  totalCheckpoints: number;
  lastResult: string;
}

export interface ServerCacheSummary {
  enabled: boolean;
  entries: number;
  hits: number;
  misses: number;
  hitRatePct: number;
  lastClearedAt: string | null;
}

// ============================================================================
// The Kidney (Unified 3-Tester Token-Efficient Suite)
// ============================================================================

export interface KidneyUnifiedReport {
  id: string;
  targetId: string;
  targetName: string;
  targetKind: 'parent' | 'child';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  tokensConsumed: number;
  aiScenariosEnabled: boolean;
  overallStatus: TestCaseStatus;
  summary: {
    totalChecks: number;
    passed: number;
    warned: number;
    failed: number;
  };
  integrated: QaTesterRunReport;
  stress: QaTesterRunReport;
  scenario: QaTesterRunReport;
}

// ============================================================================
// The Heart GitHub Repo (main), Child App Subbranches & Admin-Approved Exports
// ============================================================================

export type ExportDeployTarget =
  | 'vercel-netlify'
  | 'docker-cloudrun'
  | 'kurohost-vps'
  | 'standalone-node'
  | 'github-subbranch';

export type ExportApprovalStatus = 'pending' | 'approved' | 'rejected' | 'revoked';

export interface HeartRepoConfigPublic {
  owner: string;
  repo: string;
  mainBranch: string;
  childBranchPrefix: string;
  hasToken: boolean;
  lastVerifiedAt?: string;
  lastSyncedAt?: string;
  lastRemoteSha?: string;
  remoteHtmlUrl?: string;
  remoteBranches?: string[];
}

export interface ChildSubbranchStatus {
  projectId: string;
  projectName: string;
  subbranchName: string;
  localBranchExists: boolean;
  remoteBranchExists: boolean;
  latestLocalSha?: string;
  lastSyncedAt?: string;
  progressPercent: number;
  latestVersion: string;
}

export interface ChildExportApprovalRequest {
  id: string;
  projectId: string;
  projectName: string;
  subbranchName: string;
  requesterEmail: string;
  requesterName: string;
  targetPlatform: ExportDeployTarget;
  note: string;
  status: ExportApprovalStatus;
  reviewedBy?: string;
  reviewNote?: string;
  createdAt: string;
  updatedAt: string;
  downloadCount: number;
  lastDownloadedAt?: string;
}

// ============================================================================
// DhanHQ v2 Trading Account Integration
// ============================================================================

export interface DhanFundLimit {
  dhanClientId: string;
  availabelBalance: number;
  sodLimit: number;
  collateralAmount: number;
  receiveableAmount: number;
  utilizedAmount: number;
  blockedPayoutAmount: number;
  withdrawableBalance: number;
}

export interface DhanHolding {
  exchange: string;
  tradingSymbol: string;
  securityId: string;
  isin: string;
  totalQty: number;
  dpQty: number;
  t1Qty: number;
  availableQty: number;
  collateralQty: number;
  avgCostPrice: number;
}

export interface DhanPosition {
  tradingSymbol: string;
  securityId: string;
  positionType: string;
  exchangeSegment: string;
  productType: string;
  netQty: number;
  buyAvg: number;
  sellAvg: number;
  costPrice: number;
  realizedProfit: number;
  unrealizedProfit: number;
}

export interface DhanOrder {
  orderId: string;
  orderStatus: string;
  transactionType: string;
  exchangeSegment: string;
  productType: string;
  orderType: string;
  tradingSymbol: string;
  quantity: number;
  filledQty: number;
  price: number;
  createTime: string;
  updateTime: string;
}

export interface DhanAccountSnapshot {
  configured: boolean;
  connected: boolean;
  maskedClientId: string;
  latencyMs?: number;
  checkedAt: string;
  message: string;
  fundLimit: DhanFundLimit | null;
  holdings: DhanHolding[];
  positions: DhanPosition[];
  orders: DhanOrder[];
}

