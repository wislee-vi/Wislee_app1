import type {
  DhanAccountSnapshot,
  DhanFundLimit,
  DhanHolding,
  DhanOrder,
  DhanPosition,
} from '../src/types/studio.ts';
import { recordAuditLog } from './auditAndCheckpoints.ts';

const DHAN_API_BASE = 'https://api.dhan.co/v2';

function getDhanCredentials(): { clientId: string; accessToken: string; configured: boolean } {
  const clientId = (process.env.DHAN_CLIENT_ID || '').trim();
  const accessToken = (process.env.DHAN_ACCESS_TOKEN || '').trim();
  return {
    clientId,
    accessToken,
    configured: Boolean(clientId && accessToken),
  };
}

function maskClientId(clientId: string): string {
  if (!clientId) return '';
  if (clientId.length <= 4) return '••••';
  return `${clientId.slice(0, 2)}${'•'.repeat(Math.max(2, clientId.length - 4))}${clientId.slice(-2)}`;
}

async function dhanGet<T>(
  endpoint: string,
  creds: { clientId: string; accessToken: string }
): Promise<{ ok: boolean; status: number; data: T | null; error?: string; latencyMs: number }> {
  const start = performance.now();
  try {
    const res = await fetch(`${DHAN_API_BASE}${endpoint}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'access-token': creds.accessToken,
        'client-id': creds.clientId,
        'User-Agent': 'Bob-de-Genie-DhanHQ',
      },
      signal: AbortSignal.timeout(9000),
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const errObj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
      const msg =
        String(
          errObj.errorMessage ||
            errObj.internalErrorMessage ||
            errObj.message ||
            errObj.remarks ||
            `DhanHQ API HTTP ${res.status}`
        );
      return { ok: false, status: res.status, data: null, error: msg, latencyMs };
    }
    return { ok: true, status: res.status, data: parsed as T, latencyMs };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round(performance.now() - start));
    return {
      ok: false,
      status: 0,
      data: null,
      error: err instanceof Error ? err.message : 'Unable to reach DhanHQ API.',
      latencyMs,
    };
  }
}

function toNum(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function verifyDhanConnection(): Promise<{
  configured: boolean;
  connected: boolean;
  maskedClientId: string;
  latencyMs?: number;
  message: string;
  checkedAt: string;
}> {
  const creds = getDhanCredentials();
  const checkedAt = new Date().toISOString();
  if (!creds.configured) {
    return {
      configured: false,
      connected: false,
      maskedClientId: '',
      message: 'Set DHAN_CLIENT_ID and DHAN_ACCESS_TOKEN in Settings -> Secrets to connect Dhan.',
      checkedAt,
    };
  }

  const res = await dhanGet<Record<string, unknown>>('/fundlimit', creds);
  if (!res.ok) {
    return {
      configured: true,
      connected: false,
      maskedClientId: maskClientId(creds.clientId),
      latencyMs: res.latencyMs,
      message: res.error || `DhanHQ verification failed (HTTP ${res.status}).`,
      checkedAt,
    };
  }

  return {
    configured: true,
    connected: true,
    maskedClientId: maskClientId(creds.clientId),
    latencyMs: res.latencyMs,
    message: `Connected to DhanHQ v2 (${res.latencyMs}ms).`,
    checkedAt,
  };
}

export async function fetchDhanAccountSnapshot(actor?: string): Promise<DhanAccountSnapshot> {
  const creds = getDhanCredentials();
  const checkedAt = new Date().toISOString();

  if (!creds.configured) {
    return {
      configured: false,
      connected: false,
      maskedClientId: '',
      checkedAt,
      message:
        'DhanHQ credentials are not configured yet. Add DHAN_CLIENT_ID and DHAN_ACCESS_TOKEN in Settings -> Secrets.',
      fundLimit: null,
      holdings: [],
      positions: [],
      orders: [],
    };
  }

  const [fundRes, holdingsRes, positionsRes, ordersRes] = await Promise.all([
    dhanGet<Record<string, unknown>>('/fundlimit', creds),
    dhanGet<Array<Record<string, unknown>>>('/holdings', creds),
    dhanGet<Array<Record<string, unknown>>>('/positions', creds),
    dhanGet<Array<Record<string, unknown>>>('/orders', creds),
  ]);

  const connected = fundRes.ok;
  const fundRaw = fundRes.data || {};
  const fundLimit: DhanFundLimit | null = fundRes.ok
    ? {
        dhanClientId: maskClientId(String(fundRaw.dhanClientId || creds.clientId)),
        availabelBalance: toNum(fundRaw.availabelBalance ?? fundRaw.availableBalance),
        sodLimit: toNum(fundRaw.sodLimit),
        collateralAmount: toNum(fundRaw.collateralAmount),
        receiveableAmount: toNum(fundRaw.receiveableAmount),
        utilizedAmount: toNum(fundRaw.utilizedAmount),
        blockedPayoutAmount: toNum(fundRaw.blockedPayoutAmount),
        withdrawableBalance: toNum(fundRaw.withdrawableBalance),
      }
    : null;

  const holdings: DhanHolding[] = Array.isArray(holdingsRes.data)
    ? holdingsRes.data.map((h) => ({
        exchange: String(h.exchange || 'NSE'),
        tradingSymbol: String(h.tradingSymbol || ''),
        securityId: String(h.securityId || ''),
        isin: String(h.isin || ''),
        totalQty: toNum(h.totalQty),
        dpQty: toNum(h.dpQty),
        t1Qty: toNum(h.t1Qty),
        availableQty: toNum(h.availableQty),
        collateralQty: toNum(h.collateralQty),
        avgCostPrice: toNum(h.avgCostPrice),
      }))
    : [];

  const positions: DhanPosition[] = Array.isArray(positionsRes.data)
    ? positionsRes.data.map((p) => ({
        tradingSymbol: String(p.tradingSymbol || ''),
        securityId: String(p.securityId || ''),
        positionType: String(p.positionType || ''),
        exchangeSegment: String(p.exchangeSegment || ''),
        productType: String(p.productType || ''),
        netQty: toNum(p.netQty),
        buyAvg: toNum(p.buyAvg),
        sellAvg: toNum(p.sellAvg),
        costPrice: toNum(p.costPrice),
        realizedProfit: toNum(p.realizedProfit),
        unrealizedProfit: toNum(p.unrealizedProfit),
      }))
    : [];

  const orders: DhanOrder[] = Array.isArray(ordersRes.data)
    ? ordersRes.data.slice(0, 50).map((o) => ({
        orderId: String(o.orderId || ''),
        orderStatus: String(o.orderStatus || ''),
        transactionType: String(o.transactionType || ''),
        exchangeSegment: String(o.exchangeSegment || ''),
        productType: String(o.productType || ''),
        orderType: String(o.orderType || ''),
        tradingSymbol: String(o.tradingSymbol || ''),
        quantity: toNum(o.quantity),
        filledQty: toNum(o.filledQty),
        price: toNum(o.price),
        createTime: String(o.createTime || ''),
        updateTime: String(o.updateTime || ''),
      }))
    : [];

  recordAuditLog({
    category: 'connection',
    severity: connected ? 'success' : 'warn',
    action: 'dhan.snapshot_fetched',
    actor: actor || 'Admin',
    detail: connected
      ? `Synced DhanHQ account (${holdings.length} holdings, ${positions.length} positions, ${orders.length} orders, ${fundRes.latencyMs}ms).`
      : `DhanHQ API error: ${fundRes.error || 'Authentication failed'}`,
  });

  return {
    configured: true,
    connected,
    maskedClientId: maskClientId(creds.clientId),
    latencyMs: fundRes.latencyMs,
    checkedAt,
    message: connected
      ? `Connected to DhanHQ v2 (${fundRes.latencyMs}ms)`
      : fundRes.error || 'DhanHQ token invalid or expired. Dhan access tokens expire every 24 hours.',
    fundLimit,
    holdings,
    positions,
    orders,
  };
}
