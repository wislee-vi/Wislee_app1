import dgram from 'node:dgram';
import dns from 'node:dns';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import type {
  DnsQueryLogEntry,
  DnsRecord,
  DnsRecordType,
  DnsResolveResult,
  DnsServerStatus,
} from '../src/types/studio.ts';
import { getSyncedMobileApps } from './wisleeStore.ts';
import { listProjects, WORKSPACES_ROOT } from './workspace.ts';

const DNS_CONFIG_FILE = path.join(WORKSPACES_ROOT, '_dns_zone.json');

const ALLOWED_RECORD_TYPES: DnsRecordType[] = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'NS', 'SRV'];
const ALLOWED_UPSTREAMS = new Set(['1.1.1.1', '8.8.8.8', '9.9.9.9', '208.67.222.222']);

const QTYPE_TO_CODE: Record<DnsRecordType, number> = {
  A: 1,
  NS: 2,
  CNAME: 5,
  MX: 15,
  TXT: 16,
  AAAA: 28,
  SRV: 33,
};

const CODE_TO_QTYPE: Record<number, DnsRecordType | string> = {
  1: 'A',
  2: 'NS',
  5: 'CNAME',
  15: 'MX',
  16: 'TXT',
  28: 'AAAA',
  33: 'SRV',
  255: 'ANY',
};

const RCODE_NAME: Record<number, string> = {
  0: 'NOERROR',
  1: 'FORMERR',
  2: 'SERVFAIL',
  3: 'NXDOMAIN',
  4: 'NOTIMP',
  5: 'REFUSED',
};

interface StoredDnsZone {
  zoneDomain: string;
  bindAddress: string;
  udpPort: number;
  defaultTargetIp: string;
  upstreamResolver: string;
  records: DnsRecord[];
}

interface CacheEntry {
  answers: Array<{ name: string; type: string; ttl: number; data: string }>;
  rcode: string;
  expiresAt: number;
}

let udpSocket: dgram.Socket | null = null;
let serverRunning = false;
let startedAtIso: string | null = null;
let startedAtMs = 0;
let lastError: string | null = null;
let activeBindAddress = '127.0.0.1';
let activeUdpPort = Number(process.env.DNS_PORT || 5353);

const stats = {
  totalQueries: 0,
  authoritativeHits: 0,
  cacheHits: 0,
  upstreamForwards: 0,
  nxdomainCount: 0,
  errorCount: 0,
};

const queryLog: DnsQueryLogEntry[] = [];
const dnsCache = new Map<string, CacheEntry>();

function ensureRoot(): void {
  if (!fs.existsSync(WORKSPACES_ROOT)) {
    fs.mkdirSync(WORKSPACES_ROOT, { recursive: true });
  }
}

function normalizeDomain(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.+$/, '');
}

export function isValidDomainName(name: string): boolean {
  const clean = normalizeDomain(name);
  if (!clean || clean.length > 253) return false;
  return /^[a-z0-9]([a-z0-9._-]{0,251}[a-z0-9])?$/.test(clean);
}

function buildDefaultRecords(zoneDomain: string, defaultTargetIp: string): DnsRecord[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'sys-apex-a',
      name: zoneDomain,
      type: 'A',
      value: defaultTargetIp,
      ttl: 300,
      autoManaged: true,
      comment: 'Bob the Genie primary zone apex',
      createdAt: now,
    },
    {
      id: 'sys-ns1-a',
      name: `ns1.${zoneDomain}`,
      type: 'A',
      value: defaultTargetIp,
      ttl: 600,
      autoManaged: true,
      comment: 'Authoritative Genie DNS nameserver',
      createdAt: now,
    },
    {
      id: 'sys-ns-record',
      name: zoneDomain,
      type: 'NS',
      value: `ns1.${zoneDomain}`,
      ttl: 600,
      autoManaged: true,
      comment: 'Primary NS record',
      createdAt: now,
    },
    {
      id: 'sys-api-a',
      name: `api.${zoneDomain}`,
      type: 'A',
      value: defaultTargetIp,
      ttl: 300,
      autoManaged: true,
      comment: 'Bob the Genie API gateway',
      createdAt: now,
    },
    {
      id: 'sys-bob-cname',
      name: `bob.${zoneDomain}`,
      type: 'CNAME',
      value: zoneDomain,
      ttl: 300,
      autoManaged: true,
      comment: 'Bob assistant alias',
      createdAt: now,
    },
    {
      id: 'sys-txt-meta',
      name: zoneDomain,
      type: 'TXT',
      value: 'v=genie1; app=bob-de-genie; doh=/dns-query',
      ttl: 300,
      autoManaged: true,
      comment: 'Bob the Genie discovery TXT record',
      createdAt: now,
    },
  ];
}

function readZoneConfig(): StoredDnsZone {
  ensureRoot();
  const fallbackZone = 'bob.genie';
  const fallbackIp = '103.207.183.21';
  if (!fs.existsSync(DNS_CONFIG_FILE)) {
    const initial: StoredDnsZone = {
      zoneDomain: fallbackZone,
      bindAddress: '127.0.0.1',
      udpPort: Number(process.env.DNS_PORT || 5353),
      defaultTargetIp: fallbackIp,
      upstreamResolver: '1.1.1.1',
      records: buildDefaultRecords(fallbackZone, fallbackIp),
    };
    writeZoneConfig(initial);
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DNS_CONFIG_FILE, 'utf-8')) as Partial<StoredDnsZone>;
    const zoneDomain = parsed.zoneDomain && isValidDomainName(parsed.zoneDomain)
      ? normalizeDomain(parsed.zoneDomain)
      : fallbackZone;
    const defaultTargetIp =
      parsed.defaultTargetIp && net.isIPv4(parsed.defaultTargetIp)
        ? parsed.defaultTargetIp
        : fallbackIp;
    const upstreamResolver =
      parsed.upstreamResolver && ALLOWED_UPSTREAMS.has(parsed.upstreamResolver)
        ? parsed.upstreamResolver
        : '1.1.1.1';
    const udpPort =
      typeof parsed.udpPort === 'number' && parsed.udpPort >= 1024 && parsed.udpPort <= 65535
        ? parsed.udpPort
        : Number(process.env.DNS_PORT || 5353);
    const records =
      Array.isArray(parsed.records) && parsed.records.length > 0
        ? parsed.records
        : buildDefaultRecords(zoneDomain, defaultTargetIp);
    return {
      zoneDomain,
      bindAddress: parsed.bindAddress === '0.0.0.0' ? '0.0.0.0' : '127.0.0.1',
      udpPort,
      defaultTargetIp,
      upstreamResolver,
      records,
    };
  } catch {
    const initial: StoredDnsZone = {
      zoneDomain: fallbackZone,
      bindAddress: '127.0.0.1',
      udpPort: Number(process.env.DNS_PORT || 5353),
      defaultTargetIp: fallbackIp,
      upstreamResolver: '1.1.1.1',
      records: buildDefaultRecords(fallbackZone, fallbackIp),
    };
    writeZoneConfig(initial);
    return initial;
  }
}

function writeZoneConfig(zone: StoredDnsZone): void {
  ensureRoot();
  fs.writeFileSync(DNS_CONFIG_FILE, JSON.stringify(zone, null, 2), 'utf-8');
}

function pushQueryLog(entry: Omit<DnsQueryLogEntry, 'id' | 'timestamp'>): void {
  queryLog.unshift({
    ...entry,
    id: `dnsq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
  });
  if (queryLog.length > 80) {
    queryLog.length = 80;
  }
}

// ============================================================================
// RFC 1035 Wire Packet Encoding / Decoding
// ============================================================================

function decodeDomainName(buf: Buffer, offset: number): { name: string; nextOffset: number } {
  const labels: string[] = [];
  let pos = offset;
  let jumped = false;
  let nextOffset = offset;
  let safety = 0;

  while (pos < buf.length && safety < 64) {
    safety++;
    const len = buf[pos];
    if (len === 0) {
      if (!jumped) nextOffset = pos + 1;
      break;
    }
    if ((len & 0xc0) === 0xc0) {
      if (pos + 1 >= buf.length) break;
      const pointer = ((len & 0x3f) << 8) | buf[pos + 1];
      if (!jumped) nextOffset = pos + 2;
      pos = pointer;
      jumped = true;
      continue;
    }
    pos++;
    if (pos + len > buf.length) break;
    labels.push(buf.subarray(pos, pos + len).toString('ascii'));
    pos += len;
    if (!jumped) nextOffset = pos;
  }

  return { name: normalizeDomain(labels.join('.')), nextOffset };
}

function encodeDomainName(domain: string): Buffer {
  const clean = normalizeDomain(domain);
  if (!clean) return Buffer.from([0]);
  const parts = clean.split('.').filter(Boolean);
  const chunks: Buffer[] = [];
  for (const label of parts) {
    const labelBuf = Buffer.from(label.slice(0, 63), 'ascii');
    chunks.push(Buffer.from([labelBuf.length]), labelBuf);
  }
  chunks.push(Buffer.from([0]));
  return Buffer.concat(chunks);
}

function encodeRdata(type: DnsRecordType, value: string, priority = 10): Buffer | null {
  if (type === 'A') {
    const octets = value.split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return null;
    }
    return Buffer.from(octets);
  }
  if (type === 'AAAA') {
    const expanded = expandIpv6(value);
    if (!expanded) return null;
    return expanded;
  }
  if (type === 'CNAME' || type === 'NS') {
    return encodeDomainName(value);
  }
  if (type === 'MX') {
    const pref = Buffer.alloc(2);
    pref.writeUInt16BE(Math.max(0, Math.min(65535, priority)), 0);
    return Buffer.concat([pref, encodeDomainName(value)]);
  }
  if (type === 'TXT') {
    const raw = Buffer.from(value, 'utf-8');
    const chunks: Buffer[] = [];
    for (let i = 0; i < raw.length; i += 255) {
      const slice = raw.subarray(i, Math.min(raw.length, i + 255));
      chunks.push(Buffer.from([slice.length]), slice);
    }
    if (chunks.length === 0) chunks.push(Buffer.from([0]));
    return Buffer.concat(chunks);
  }
  if (type === 'SRV') {
    // Format: "priority weight port target" or target string
    const parts = value.trim().split(/\s+/);
    const prio = Number(parts[0]) || priority || 10;
    const weight = Number(parts[1]) || 5;
    const port = Number(parts[2]) || 3000;
    const target = parts[3] || parts[0] || 'bob.genie';
    const head = Buffer.alloc(6);
    head.writeUInt16BE(prio & 0xffff, 0);
    head.writeUInt16BE(weight & 0xffff, 2);
    head.writeUInt16BE(port & 0xffff, 4);
    return Buffer.concat([head, encodeDomainName(target)]);
  }
  return null;
}

function expandIpv6(ip: string): Buffer | null {
  if (!net.isIPv6(ip)) return null;
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves[1] ? halves[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;
  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8) return null;
  const buf = Buffer.alloc(16);
  for (let i = 0; i < 8; i++) {
    const val = parseInt(groups[i] || '0', 16);
    if (Number.isNaN(val)) return null;
    buf.writeUInt16BE(val, i * 2);
  }
  return buf;
}

function buildDnsQueryPacket(qname: string, qtype: DnsRecordType, txId?: number): Buffer {
  const id = txId ?? Math.floor(Math.random() * 65535);
  const header = Buffer.alloc(12);
  header.writeUInt16BE(id, 0);
  header.writeUInt16BE(0x0100, 2); // Standard query, RD=1
  header.writeUInt16BE(1, 4); // QDCOUNT = 1
  const qnameBuf = encodeDomainName(qname);
  const tail = Buffer.alloc(4);
  tail.writeUInt16BE(QTYPE_TO_CODE[qtype] || 1, 0);
  tail.writeUInt16BE(1, 2); // QCLASS IN
  return Buffer.concat([header, qnameBuf, tail]);
}

function parseDnsResponseAnswers(
  buf: Buffer
): { rcode: string; answers: Array<{ name: string; type: string; ttl: number; data: string }> } {
  if (buf.length < 12) return { rcode: 'FORMERR', answers: [] };
  const flags = buf.readUInt16BE(2);
  const rcodeNum = flags & 0x0f;
  const qdcount = buf.readUInt16BE(4);
  const ancount = buf.readUInt16BE(6);

  let offset = 12;
  for (let i = 0; i < qdcount; i++) {
    const q = decodeDomainName(buf, offset);
    offset = q.nextOffset + 4;
  }

  const answers: Array<{ name: string; type: string; ttl: number; data: string }> = [];
  for (let i = 0; i < ancount && offset + 12 <= buf.length; i++) {
    const nm = decodeDomainName(buf, offset);
    offset = nm.nextOffset;
    if (offset + 10 > buf.length) break;
    const typeCode = buf.readUInt16BE(offset);
    const ttl = buf.readUInt32BE(offset + 4);
    const rdlen = buf.readUInt16BE(offset + 8);
    offset += 10;
    if (offset + rdlen > buf.length) break;
    const rdataStart = offset;
    const rdata = buf.subarray(rdataStart, rdataStart + rdlen);
    const typeStr = CODE_TO_QTYPE[typeCode] || `TYPE${typeCode}`;
    let dataStr = '';

    if (typeCode === 1 && rdata.length === 4) {
      dataStr = `${rdata[0]}.${rdata[1]}.${rdata[2]}.${rdata[3]}`;
    } else if (typeCode === 28 && rdata.length === 16) {
      const groups: string[] = [];
      for (let g = 0; g < 16; g += 2) groups.push(rdata.readUInt16BE(g).toString(16));
      dataStr = groups.join(':');
    } else if (typeCode === 5 || typeCode === 2) {
      dataStr = decodeDomainName(buf, rdataStart).name;
    } else if (typeCode === 15 && rdata.length >= 3) {
      const pref = rdata.readUInt16BE(0);
      const exch = decodeDomainName(buf, rdataStart + 2).name;
      dataStr = `${pref} ${exch}`;
    } else if (typeCode === 16) {
      const parts: string[] = [];
      let p = 0;
      while (p < rdata.length) {
        const l = rdata[p];
        p++;
        parts.push(rdata.subarray(p, Math.min(rdata.length, p + l)).toString('utf-8'));
        p += l;
      }
      dataStr = parts.join('');
    } else if (typeCode === 33 && rdata.length >= 7) {
      const prio = rdata.readUInt16BE(0);
      const wt = rdata.readUInt16BE(2);
      const pt = rdata.readUInt16BE(4);
      const tgt = decodeDomainName(buf, rdataStart + 6).name;
      dataStr = `${prio} ${wt} ${pt} ${tgt}`;
    } else {
      dataStr = rdata.toString('hex');
    }

    answers.push({ name: nm.name, type: typeStr, ttl, data: dataStr });
    offset += rdlen;
  }

  return { rcode: RCODE_NAME[rcodeNum] || `RCODE${rcodeNum}`, answers };
}

function buildDnsResponsePacket(
  queryBuf: Buffer,
  qname: string,
  qtypeCode: number,
  rcodeNum: number,
  records: Array<{ name: string; type: DnsRecordType; ttl: number; data: string; priority?: number }>,
  authoritative: boolean
): Buffer {
  const txId = queryBuf.readUInt16BE(0);
  const reqFlags = queryBuf.readUInt16BE(2);
  const rd = reqFlags & 0x0100;
  const aa = authoritative ? 0x0400 : 0x0000;
  const ra = 0x0080;
  const respFlags = 0x8000 | aa | rd | ra | (rcodeNum & 0x0f);

  const encodedAnswers: Buffer[] = [];
  for (const rec of records) {
    const rdata = encodeRdata(rec.type, rec.data, rec.priority);
    if (!rdata) continue;
    const nameBuf = encodeDomainName(rec.name);
    const rrHead = Buffer.alloc(10);
    rrHead.writeUInt16BE(QTYPE_TO_CODE[rec.type] || 1, 0);
    rrHead.writeUInt16BE(1, 2); // IN
    rrHead.writeUInt32BE(Math.max(30, Math.min(86400, rec.ttl)), 4);
    rrHead.writeUInt16BE(rdata.length, 8);
    encodedAnswers.push(Buffer.concat([nameBuf, rrHead, rdata]));
  }

  const header = Buffer.alloc(12);
  header.writeUInt16BE(txId, 0);
  header.writeUInt16BE(respFlags, 2);
  header.writeUInt16BE(1, 4); // QDCOUNT
  header.writeUInt16BE(encodedAnswers.length, 6); // ANCOUNT
  header.writeUInt16BE(0, 8);
  header.writeUInt16BE(0, 10);

  const question = Buffer.concat([
    encodeDomainName(qname),
    Buffer.from([(qtypeCode >> 8) & 0xff, qtypeCode & 0xff, 0, 1]),
  ]);

  return Buffer.concat([header, question, ...encodedAnswers]);
}

// ============================================================================
// Authoritative + Cache + Upstream Resolution Core
// ============================================================================

async function resolveUpstreamViaNodeDns(
  qname: string,
  qtype: DnsRecordType,
  upstreamIp: string
): Promise<{ rcode: string; answers: Array<{ name: string; type: string; ttl: number; data: string }> }> {
  const resolver = new dns.promises.Resolver();
  resolver.setServers([upstreamIp]);

  try {
    if (qtype === 'A') {
      const rows = await resolver.resolve4(qname, { ttl: true });
      return {
        rcode: 'NOERROR',
        answers: rows.map((r) => ({ name: qname, type: 'A', ttl: r.ttl || 300, data: r.address })),
      };
    }
    if (qtype === 'AAAA') {
      const rows = await resolver.resolve6(qname, { ttl: true });
      return {
        rcode: 'NOERROR',
        answers: rows.map((r) => ({ name: qname, type: 'AAAA', ttl: r.ttl || 300, data: r.address })),
      };
    }
    if (qtype === 'CNAME') {
      const rows = await resolver.resolveCname(qname);
      return {
        rcode: 'NOERROR',
        answers: rows.map((r) => ({ name: qname, type: 'CNAME', ttl: 300, data: r })),
      };
    }
    if (qtype === 'TXT') {
      const rows = await resolver.resolveTxt(qname);
      return {
        rcode: 'NOERROR',
        answers: rows.map((chunks) => ({ name: qname, type: 'TXT', ttl: 300, data: chunks.join('') })),
      };
    }
    if (qtype === 'MX') {
      const rows = await resolver.resolveMx(qname);
      return {
        rcode: 'NOERROR',
        answers: rows.map((r) => ({
          name: qname,
          type: 'MX',
          ttl: 300,
          data: `${r.priority} ${r.exchange}`,
        })),
      };
    }
    if (qtype === 'NS') {
      const rows = await resolver.resolveNs(qname);
      return {
        rcode: 'NOERROR',
        answers: rows.map((r) => ({ name: qname, type: 'NS', ttl: 600, data: r })),
      };
    }
    if (qtype === 'SRV') {
      const rows = await resolver.resolveSrv(qname);
      return {
        rcode: 'NOERROR',
        answers: rows.map((r) => ({
          name: qname,
          type: 'SRV',
          ttl: 300,
          data: `${r.priority} ${r.weight} ${r.port} ${r.name}`,
        })),
      };
    }
    return { rcode: 'NOTIMP', answers: [] };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'NXDOMAIN') {
      return { rcode: code === 'ENODATA' ? 'NOERROR' : 'NXDOMAIN', answers: [] };
    }
    return { rcode: 'SERVFAIL', answers: [] };
  }
}

async function resolveInternal(
  qnameRaw: string,
  qtype: DnsRecordType,
  protocol: 'udp' | 'doh' | 'api',
  clientAddress: string
): Promise<DnsResolveResult> {
  const started = performance.now();
  const qname = normalizeDomain(qnameRaw);
  const zone = readZoneConfig();
  stats.totalQueries++;

  if (!isValidDomainName(qname)) {
    stats.errorCount++;
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    pushQueryLog({
      clientAddress,
      protocol,
      qname: qnameRaw,
      qtype,
      rcode: 'FORMERR',
      source: 'error',
      answers: [],
      latencyMs,
    });
    return {
      qname: qnameRaw,
      qtype,
      rcode: 'FORMERR',
      source: 'error',
      latencyMs,
      answers: [],
      resolvedAt: new Date().toISOString(),
    };
  }

  // 1. Check authoritative records first (exact match + wildcard support)
  const exactMatches = zone.records.filter(
    (r) => normalizeDomain(r.name) === qname && r.type === qtype
  );
  const cnameMatches =
    exactMatches.length === 0 && qtype !== 'CNAME'
      ? zone.records.filter((r) => normalizeDomain(r.name) === qname && r.type === 'CNAME')
      : [];

  const matched = [...exactMatches, ...cnameMatches];
  if (matched.length > 0) {
    // Follow CNAME target within the same authoritative zone if present
    const answers = matched.map((r) => ({
      name: normalizeDomain(r.name),
      type: r.type,
      ttl: r.ttl,
      data: r.type === 'MX' && r.priority !== undefined ? `${r.priority} ${r.value}` : r.value,
    }));
    if (cnameMatches.length > 0) {
      const cnameTarget = normalizeDomain(cnameMatches[0].value);
      const targetRecs = zone.records.filter(
        (r) => normalizeDomain(r.name) === cnameTarget && r.type === qtype
      );
      for (const tr of targetRecs) {
        answers.push({
          name: normalizeDomain(tr.name),
          type: tr.type,
          ttl: tr.ttl,
          data: tr.value,
        });
      }
    }

    stats.authoritativeHits++;
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    pushQueryLog({
      clientAddress,
      protocol,
      qname,
      qtype,
      rcode: 'NOERROR',
      source: 'authoritative',
      answers: answers.map((a) => `${a.type} ${a.data}`),
      latencyMs,
    });
    return {
      qname,
      qtype,
      rcode: 'NOERROR',
      source: 'authoritative',
      latencyMs,
      answers,
      resolvedAt: new Date().toISOString(),
    };
  }

  // If the name is inside our authoritative zone but has no matching record -> NXDOMAIN / NODATA
  const isInsideZone = qname === zone.zoneDomain || qname.endsWith(`.${zone.zoneDomain}`);
  if (isInsideZone) {
    const anyRecordForName = zone.records.some((r) => normalizeDomain(r.name) === qname);
    const rcode = anyRecordForName ? 'NOERROR' : 'NXDOMAIN';
    stats.authoritativeHits++;
    if (rcode === 'NXDOMAIN') stats.nxdomainCount++;
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    pushQueryLog({
      clientAddress,
      protocol,
      qname,
      qtype,
      rcode,
      source: 'authoritative',
      answers: [],
      latencyMs,
    });
    return {
      qname,
      qtype,
      rcode,
      source: 'authoritative',
      latencyMs,
      answers: [],
      resolvedAt: new Date().toISOString(),
    };
  }

  // 2. Check TTL cache
  const cacheKey = `${qname}|${qtype}`;
  const cached = dnsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    stats.cacheHits++;
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    pushQueryLog({
      clientAddress,
      protocol,
      qname,
      qtype,
      rcode: cached.rcode,
      source: 'cache',
      answers: cached.answers.map((a) => `${a.type} ${a.data}`),
      latencyMs,
    });
    return {
      qname,
      qtype,
      rcode: cached.rcode,
      source: 'cache',
      latencyMs,
      answers: cached.answers,
      resolvedAt: new Date().toISOString(),
    };
  }

  // 3. Forward to upstream resolver
  stats.upstreamForwards++;
  const upstream = await resolveUpstreamViaNodeDns(qname, qtype, zone.upstreamResolver);
  if (upstream.rcode === 'NXDOMAIN') stats.nxdomainCount++;
  if (upstream.rcode === 'SERVFAIL') stats.errorCount++;

  if (upstream.rcode === 'NOERROR' && upstream.answers.length > 0) {
    const minTtl = Math.max(30, Math.min(...upstream.answers.map((a) => a.ttl || 120)));
    dnsCache.set(cacheKey, {
      answers: upstream.answers,
      rcode: upstream.rcode,
      expiresAt: Date.now() + minTtl * 1000,
    });
    if (dnsCache.size > 400) {
      const oldestKey = dnsCache.keys().next().value;
      if (oldestKey) dnsCache.delete(oldestKey);
    }
  }

  const latencyMs = Math.max(1, Math.round(performance.now() - started));
  pushQueryLog({
    clientAddress,
    protocol,
    qname,
    qtype,
    rcode: upstream.rcode,
    source: 'upstream',
    answers: upstream.answers.map((a) => `${a.type} ${a.data}`),
    latencyMs,
  });

  return {
    qname,
    qtype,
    rcode: upstream.rcode,
    source: 'upstream',
    latencyMs,
    answers: upstream.answers,
    resolvedAt: new Date().toISOString(),
  };
}

// ============================================================================
// Real UDP DNS Server Lifecycle
// ============================================================================

export async function startDnsServer(portOverride?: number): Promise<DnsServerStatus> {
  if (serverRunning && udpSocket) {
    return getDnsServerStatus();
  }

  const zone = readZoneConfig();
  const bindAddr = zone.bindAddress || '127.0.0.1';
  const targetPort = portOverride ?? zone.udpPort ?? 5353;

  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');

    sock.on('error', (err) => {
      lastError = err.message;
      if (!serverRunning) {
        try {
          sock.close();
        } catch {
          // ignore
        }
        // Fallback to an ephemeral port if default port is already bound
        if (targetPort !== 0 && portOverride === undefined) {
          void startDnsServer(0).then(resolve);
          return;
        }
        resolve(getDnsServerStatus());
      }
    });

    sock.on('message', async (msg, rinfo) => {
      if (msg.length < 12) return;
      try {
        const q = decodeDomainName(msg, 12);
        if (q.nextOffset + 4 > msg.length) return;
        const qtypeCode = msg.readUInt16BE(q.nextOffset);
        const qtypeStr = CODE_TO_QTYPE[qtypeCode];
        const qtype: DnsRecordType =
          typeof qtypeStr === 'string' && ALLOWED_RECORD_TYPES.includes(qtypeStr as DnsRecordType)
            ? (qtypeStr as DnsRecordType)
            : 'A';

        const resolved = await resolveInternal(q.name, qtype, 'udp', `${rinfo.address}:${rinfo.port}`);
        const rcodeNum = Object.entries(RCODE_NAME).find(([, v]) => v === resolved.rcode)?.[0];
        const wireRecords = resolved.answers
          .filter((a) => ALLOWED_RECORD_TYPES.includes(a.type as DnsRecordType))
          .map((a) => {
            if (a.type === 'MX') {
              const parts = a.data.trim().split(/\s+/);
              return {
                name: a.name,
                type: 'MX' as DnsRecordType,
                ttl: a.ttl,
                priority: Number(parts[0]) || 10,
                data: parts.slice(1).join(' ') || a.data,
              };
            }
            return {
              name: a.name,
              type: a.type as DnsRecordType,
              ttl: a.ttl,
              data: a.data,
            };
          });

        const respBuf = buildDnsResponsePacket(
          msg,
          q.name,
          qtypeCode,
          rcodeNum ? Number(rcodeNum) : 0,
          wireRecords,
          resolved.source === 'authoritative'
        );
        sock.send(respBuf, rinfo.port, rinfo.address);
      } catch {
        stats.errorCount++;
      }
    });

    sock.bind(targetPort, bindAddr, () => {
      const addr = sock.address();
      udpSocket = sock;
      serverRunning = true;
      startedAtIso = new Date().toISOString();
      startedAtMs = Date.now();
      lastError = null;
      activeBindAddress = addr.address;
      activeUdpPort = addr.port;
      void syncAppDnsRecords().catch(() => {});
      resolve(getDnsServerStatus());
    });
  });
}

export async function stopDnsServer(): Promise<DnsServerStatus> {
  if (!udpSocket) {
    serverRunning = false;
    return getDnsServerStatus();
  }
  const sock = udpSocket;
  udpSocket = null;
  serverRunning = false;
  startedAtIso = null;
  startedAtMs = 0;

  await new Promise<void>((resolve) => {
    try {
      sock.close(() => resolve());
    } catch {
      resolve();
    }
  });
  return getDnsServerStatus();
}

export async function restartDnsServer(): Promise<DnsServerStatus> {
  dnsCache.clear();
  await stopDnsServer();
  return startDnsServer();
}

export function getDnsServerStatus(): DnsServerStatus {
  const zone = readZoneConfig();
  return {
    running: serverRunning,
    bindAddress: serverRunning ? activeBindAddress : zone.bindAddress,
    udpPort: serverRunning ? activeUdpPort : zone.udpPort,
    dohPath: '/dns-query',
    zoneDomain: zone.zoneDomain,
    defaultTargetIp: zone.defaultTargetIp,
    upstreamResolver: zone.upstreamResolver,
    startedAt: startedAtIso,
    uptimeSeconds: serverRunning && startedAtMs ? Math.floor((Date.now() - startedAtMs) / 1000) : 0,
    stats: { ...stats },
    recordCount: zone.records.length,
    cacheSize: dnsCache.size,
    lastError,
  };
}

export function getDnsRecords(): DnsRecord[] {
  return readZoneConfig().records;
}

export function getDnsQueryLogs(): DnsQueryLogEntry[] {
  return [...queryLog];
}

export async function syncAppDnsRecords(): Promise<DnsRecord[]> {
  const zone = readZoneConfig();
  const projects = await listProjects().catch(() => []);
  const linkedApps = getSyncedMobileApps();
  const now = new Date().toISOString();

  // Keep user-created custom records and system core records
  const preserved = zone.records.filter((r) => !r.autoManaged || r.id.startsWith('sys-'));

  // Ensure system apex records reflect current zoneDomain & defaultTargetIp
  const hasApex = preserved.some((r) => r.id === 'sys-apex-a');
  if (!hasApex) {
    preserved.unshift(...buildDefaultRecords(zone.zoneDomain, zone.defaultTargetIp));
  }

  const autoRecords: DnsRecord[] = [];
  for (const proj of projects) {
    if (proj.skill.isSystemHidden) continue;
    const slug = (proj.skill.slug || proj.id)
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    if (!slug) continue;

    const fqdn = `${slug}.${zone.zoneDomain}`;
    const vpsIp = proj.kurohost.host && net.isIPv4(proj.kurohost.host) ? proj.kurohost.host : zone.defaultTargetIp;

    if (proj.skill.externalUrl) {
      try {
        const extHost = new URL(proj.skill.externalUrl).hostname;
        autoRecords.push({
          id: `app-${proj.id}-cname`,
          name: fqdn,
          type: 'CNAME',
          value: extHost,
          ttl: 300,
          autoManaged: true,
          appId: proj.id,
          comment: `Linked external app: ${proj.name}`,
          createdAt: now,
        });
      } catch {
        // skip invalid
      }
    } else {
      autoRecords.push({
        id: `app-${proj.id}-a`,
        name: fqdn,
        type: 'A',
        value: vpsIp,
        ttl: 300,
        autoManaged: true,
        appId: proj.id,
        comment: `Child app: ${proj.name} (${proj.versionInfo?.latestVersion || 'v1.0'})`,
        createdAt: now,
      });
    }

    autoRecords.push({
      id: `app-${proj.id}-txt`,
      name: fqdn,
      type: 'TXT',
      value: `app=${proj.id}; status=${proj.skill.buildStatus}; route=/preview/${proj.id}/`,
      ttl: 300,
      autoManaged: true,
      appId: proj.id,
      comment: `Metadata for ${proj.name}`,
      createdAt: now,
    });
  }

  for (const linked of linkedApps) {
    if (!linked.endpointUrl) continue;
    try {
      const extHost = new URL(linked.endpointUrl).hostname;
      const slug = linked.id
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 42);
      if (!slug) continue;
      autoRecords.push({
        id: `linked-${linked.id}-cname`,
        name: `ext-${slug}.${zone.zoneDomain}`,
        type: 'CNAME',
        value: extHost,
        ttl: 300,
        autoManaged: true,
        comment: `Linked URL app: ${linked.appName}`,
        createdAt: now,
      });
    } catch {
      // ignore invalid endpoint URLs
    }
  }

  zone.records = [...preserved, ...autoRecords];
  writeZoneConfig(zone);
  dnsCache.clear();
  return zone.records;
}

export function addDnsRecord(input: {
  name: string;
  type: DnsRecordType;
  value: string;
  ttl?: number;
  priority?: number;
  comment?: string;
}): DnsRecord {
  const zone = readZoneConfig();
  const type = String(input.type || '').toUpperCase() as DnsRecordType;
  if (!ALLOWED_RECORD_TYPES.includes(type)) {
    throw new Error(`Unsupported DNS record type: ${input.type}`);
  }

  let cleanName = normalizeDomain(input.name || '');
  if (cleanName === '@') {
    cleanName = zone.zoneDomain;
  } else if (cleanName && !cleanName.includes('.')) {
    cleanName = `${cleanName}.${zone.zoneDomain}`;
  }
  if (!isValidDomainName(cleanName)) {
    throw new Error('Invalid DNS hostname. Use letters, digits, hyphens, and dots.');
  }

  const value = String(input.value || '').trim();
  if (!value || value.length > 512) {
    throw new Error('DNS record value is required and must be under 512 characters.');
  }
  if (type === 'A' && !net.isIPv4(value)) {
    throw new Error('A records require a valid IPv4 address (e.g. 103.207.183.21).');
  }
  if (type === 'AAAA' && !net.isIPv6(value)) {
    throw new Error('AAAA records require a valid IPv6 address (e.g. 2001:db8::1).');
  }
  if ((type === 'CNAME' || type === 'NS' || type === 'MX') && !isValidDomainName(value)) {
    throw new Error(`${type} records require a valid target domain name.`);
  }

  const ttl = Math.max(30, Math.min(86400, Math.round(Number(input.ttl) || 300)));
  const record: DnsRecord = {
    id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    type,
    value: type === 'CNAME' || type === 'NS' || type === 'MX' ? normalizeDomain(value) : value,
    ttl,
    ...(type === 'MX' ? { priority: Math.max(0, Math.min(65535, Number(input.priority) || 10)) } : {}),
    autoManaged: false,
    comment: input.comment?.trim().slice(0, 140) || undefined,
    createdAt: new Date().toISOString(),
  };

  zone.records.push(record);
  writeZoneConfig(zone);
  dnsCache.delete(`${cleanName}|${type}`);
  return record;
}

export function deleteDnsRecord(id: string): DnsRecord[] {
  const zone = readZoneConfig();
  const existing = zone.records.find((r) => r.id === id);
  if (!existing) {
    throw new Error('DNS record not found.');
  }
  if (existing.id.startsWith('sys-')) {
    throw new Error('Core system zone records cannot be deleted; update zone settings instead.');
  }
  zone.records = zone.records.filter((r) => r.id !== id);
  writeZoneConfig(zone);
  dnsCache.clear();
  return zone.records;
}

export async function updateDnsZoneConfig(input: {
  zoneDomain?: string;
  defaultTargetIp?: string;
  upstreamResolver?: string;
}): Promise<DnsServerStatus> {
  const zone = readZoneConfig();
  if (input.zoneDomain !== undefined) {
    const clean = normalizeDomain(input.zoneDomain);
    if (!isValidDomainName(clean) || !clean.includes('.')) {
      throw new Error('Zone domain must be a valid domain like bob.genie or genie.local.');
    }
    zone.zoneDomain = clean;
  }
  if (input.defaultTargetIp !== undefined) {
    if (!net.isIPv4(input.defaultTargetIp.trim())) {
      throw new Error('Default Target IP must be a valid IPv4 address.');
    }
    zone.defaultTargetIp = input.defaultTargetIp.trim();
  }
  if (input.upstreamResolver !== undefined) {
    const up = input.upstreamResolver.trim();
    if (!ALLOWED_UPSTREAMS.has(up)) {
      throw new Error('Upstream resolver must be 1.1.1.1, 8.8.8.8, 9.9.9.9, or 208.67.222.222.');
    }
    zone.upstreamResolver = up;
  }

  // Refresh system records for updated zone / IP
  const customOnly = zone.records.filter((r) => !r.autoManaged);
  zone.records = [...buildDefaultRecords(zone.zoneDomain, zone.defaultTargetIp), ...customOnly];
  writeZoneConfig(zone);
  dnsCache.clear();
  await syncAppDnsRecords();
  return getDnsServerStatus();
}

export async function resolveDnsQuery(
  qname: string,
  qtypeInput: string = 'A',
  options?: { viaUdpLoopback?: boolean; protocol?: 'doh' | 'api'; clientAddress?: string }
): Promise<DnsResolveResult> {
  const upper = String(qtypeInput || 'A').toUpperCase();
  const qtype: DnsRecordType = ALLOWED_RECORD_TYPES.includes(upper as DnsRecordType)
    ? (upper as DnsRecordType)
    : 'A';

  if (options?.viaUdpLoopback && serverRunning && activeUdpPort > 0) {
    return queryLocalUdpSocket(qname, qtype);
  }

  return resolveInternal(
    qname,
    qtype,
    options?.protocol || 'api',
    options?.clientAddress || '127.0.0.1'
  );
}

async function queryLocalUdpSocket(qname: string, qtype: DnsRecordType): Promise<DnsResolveResult> {
  const started = performance.now();
  const packet = buildDnsQueryPacket(qname, qtype);

  return new Promise((resolve) => {
    const client = dgram.createSocket('udp4');
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        client.close();
      } catch {
        // ignore
      }
      resolve({
        qname: normalizeDomain(qname),
        qtype,
        rcode: 'SERVFAIL',
        source: 'error',
        latencyMs: Math.round(performance.now() - started),
        answers: [],
        resolvedAt: new Date().toISOString(),
      });
    }, 3500);

    client.on('message', (resp) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        client.close();
      } catch {
        // ignore
      }
      const parsed = parseDnsResponseAnswers(resp);
      resolve({
        qname: normalizeDomain(qname),
        qtype,
        rcode: parsed.rcode,
        source: 'udp-loopback',
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
        answers: parsed.answers,
        resolvedAt: new Date().toISOString(),
      });
    });

    client.on('error', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        client.close();
      } catch {
        // ignore
      }
      resolve({
        qname: normalizeDomain(qname),
        qtype,
        rcode: 'SERVFAIL',
        source: 'error',
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
        answers: [],
        resolvedAt: new Date().toISOString(),
      });
    });

    client.send(packet, activeUdpPort, '127.0.0.1');
  });
}

export function exportBindZoneFile(): string {
  const zone = readZoneConfig();
  const serial = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 10);
  const lines: string[] = [
    `; Bob the Genie Authoritative DNS Zone File`,
    `; Generated ${new Date().toISOString()}`,
    `$ORIGIN ${zone.zoneDomain}.`,
    `$TTL 300`,
    `@   IN  SOA ns1.${zone.zoneDomain}. hostmaster.${zone.zoneDomain}. (`,
    `        ${serial} ; Serial`,
    `        3600       ; Refresh`,
    `        900        ; Retry`,
    `        604800     ; Expire`,
    `        300 )      ; Minimum TTL`,
    '',
  ];

  for (const rec of zone.records) {
    const fqdn = `${normalizeDomain(rec.name)}.`;
    let rdata = rec.value;
    if (rec.type === 'TXT') {
      rdata = `"${rec.value.replace(/"/g, '\\"')}"`;
    } else if (rec.type === 'CNAME' || rec.type === 'NS') {
      rdata = `${normalizeDomain(rec.value)}.`;
    } else if (rec.type === 'MX') {
      rdata = `${rec.priority ?? 10} ${normalizeDomain(rec.value)}.`;
    }
    const comment = rec.comment ? ` ; ${rec.comment}` : '';
    lines.push(`${fqdn.padEnd(36)} ${String(rec.ttl).padStart(5)} IN ${rec.type.padEnd(5)} ${rdata}${comment}`);
  }

  return lines.join('\n') + '\n';
}

// ============================================================================
// DuckDNS Dynamic DNS Integration (https://<subdomain>.duckdns.org -> Bob the Genie)
// ============================================================================

const DUCKDNS_CONFIG_FILE = path.join(WORKSPACES_ROOT, '_duckdns.json');

export interface DuckDnsStatusPublic {
  subdomain: string;
  fqdn: string;
  publicUrl: string;
  targetIp: string;
  appTargetUrl: string;
  tokenConfigured: boolean;
  lastSyncedAt?: string;
  lastResult?: 'OK' | 'KO' | 'LOCAL_ONLY';
  lastDetail?: string;
  nginxReverseProxySnippet: string;
}

interface StoredDuckDnsConfig {
  subdomain: string;
  targetIp: string;
  lastSyncedAt?: string;
  lastResult?: 'OK' | 'KO' | 'LOCAL_ONLY';
  lastDetail?: string;
}

function sanitizeDuckSubdomain(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\.duckdns\.org.*$/, '')
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'bob-de-genie';
}

function readDuckDnsConfig(): StoredDuckDnsConfig {
  ensureRoot();
  const zone = readZoneConfig();
  const defaultSub = sanitizeDuckSubdomain(process.env.DUCKDNS_SUBDOMAIN || 'bob-de-genie');
  const fallback: StoredDuckDnsConfig = {
    subdomain: defaultSub,
    targetIp: zone.defaultTargetIp || '103.207.183.21',
  };
  if (!fs.existsSync(DUCKDNS_CONFIG_FILE)) {
    return fallback;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(DUCKDNS_CONFIG_FILE, 'utf-8')) as Partial<StoredDuckDnsConfig>;
    return {
      subdomain: parsed.subdomain ? sanitizeDuckSubdomain(parsed.subdomain) : defaultSub,
      targetIp:
        typeof parsed.targetIp === 'string' && net.isIPv4(parsed.targetIp.trim())
          ? parsed.targetIp.trim()
          : fallback.targetIp,
      lastSyncedAt: parsed.lastSyncedAt,
      lastResult: parsed.lastResult,
      lastDetail: parsed.lastDetail,
    };
  } catch {
    return fallback;
  }
}

function writeDuckDnsConfig(cfg: StoredDuckDnsConfig): void {
  ensureRoot();
  fs.writeFileSync(DUCKDNS_CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf-8');
}

export function getDuckDnsStatus(): DuckDnsStatusPublic {
  const cfg = readDuckDnsConfig();
  const fqdn = `${cfg.subdomain}.duckdns.org`;
  const publicUrl = `https://${fqdn}`;
  const appTargetUrl =
    process.env.APP_URL?.trim() ||
    'https://ais-pre-jqfjwytcp44ts7jmvbyzkt-927722885443.asia-northeast1.run.app';
  const tokenConfigured = Boolean(process.env.DUCKDNS_TOKEN?.trim());

  const nginxReverseProxySnippet = `server {
    listen 80;
    server_name ${fqdn};

    location / {
        proxy_pass ${appTargetUrl};
        proxy_ssl_server_name on;
        proxy_set_header Host ${new URL(appTargetUrl).host};
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}`;

  return {
    subdomain: cfg.subdomain,
    fqdn,
    publicUrl,
    targetIp: cfg.targetIp,
    appTargetUrl,
    tokenConfigured,
    lastSyncedAt: cfg.lastSyncedAt,
    lastResult: cfg.lastResult,
    lastDetail: cfg.lastDetail,
    nginxReverseProxySnippet,
  };
}

export async function syncDuckDnsDomain(input: {
  subdomain?: string;
  targetIp?: string;
}): Promise<{
  duckdns: DuckDnsStatusPublic;
  status: DnsServerStatus;
  records: DnsRecord[];
}> {
  const current = readDuckDnsConfig();
  const zone = readZoneConfig();
  const subdomain = input.subdomain ? sanitizeDuckSubdomain(input.subdomain) : current.subdomain;
  const targetIp =
    input.targetIp && net.isIPv4(input.targetIp.trim())
      ? input.targetIp.trim()
      : current.targetIp || zone.defaultTargetIp || '103.207.183.21';
  const fqdn = `${subdomain}.duckdns.org`;
  const now = new Date().toISOString();

  // 1. Register / update authoritative record inside Bob the Genie DNS zone
  const existingIdx = zone.records.findIndex((r) => r.id === 'sys-duckdns-a' || (r.name === fqdn && r.type === 'A'));
  const duckRecord: DnsRecord = {
    id: 'sys-duckdns-a',
    name: fqdn,
    type: 'A',
    value: targetIp,
    ttl: 60,
    autoManaged: true,
    comment: 'Bob the Genie DuckDNS Dynamic DNS URL',
    createdAt: now,
  };
  if (existingIdx >= 0) {
    zone.records[existingIdx] = duckRecord;
  } else {
    zone.records.unshift(duckRecord);
  }
  writeZoneConfig(zone);
  dnsCache.clear();

  // 2. If DUCKDNS_TOKEN is configured in server environment secrets, update www.duckdns.org
  const token = (process.env.DUCKDNS_TOKEN || '').trim();
  let lastResult: 'OK' | 'KO' | 'LOCAL_ONLY' = 'LOCAL_ONLY';
  let lastDetail = `Registered ${fqdn} -> ${targetIp} in Bob the Genie DNS. Add DUCKDNS_TOKEN in AI Studio Settings > Secrets to push live updates to duckdns.org.`;

  if (token) {
    try {
      const url = `https://www.duckdns.org/update?domains=${encodeURIComponent(subdomain)}&token=${encodeURIComponent(token)}&ip=${encodeURIComponent(targetIp)}&verbose=true`;
      const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
      const text = (await res.text()).trim();
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (res.ok && lines[0] === 'OK') {
        lastResult = 'OK';
        lastDetail = `DuckDNS live update succeeded (${fqdn} -> ${lines[1] || targetIp}, ${lines[2] || 'UPDATED'}).`;
      } else {
        lastResult = 'KO';
        lastDetail = `DuckDNS returned "${lines[0] || `HTTP ${res.status}`}". Verify that "${subdomain}" is created under your account at duckdns.org and DUCKDNS_TOKEN matches.`;
      }
    } catch (err) {
      lastResult = 'KO';
      lastDetail = `DuckDNS update request failed: ${err instanceof Error ? err.message : 'Network error'}`;
    }
  }

  writeDuckDnsConfig({
    subdomain,
    targetIp,
    lastSyncedAt: now,
    lastResult,
    lastDetail,
  });

  return {
    duckdns: getDuckDnsStatus(),
    status: getDnsServerStatus(),
    records: getDnsRecords(),
  };
}

