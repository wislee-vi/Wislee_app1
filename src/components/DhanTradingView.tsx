import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { DhanAccountSnapshot } from '../types/studio';

interface DhanTradingViewProps {
  getIdToken: () => Promise<string | null>;
}

function formatInr(value: number | undefined | null): string {
  const num = Number.isFinite(Number(value)) ? Number(value) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(num);
}

export const DhanTradingView: React.FC<DhanTradingViewProps> = ({ getIdToken }) => {
  const [snapshot, setSnapshot] = useState<DhanAccountSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'holdings' | 'positions' | 'orders'>('holdings');

  const fetchSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getIdToken();
      if (!token) {
        throw new Error('Admin Firebase session required to connect to DhanHQ.');
      }
      const res = await fetch('/api/dhan/snapshot', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { snapshot?: DhanAccountSnapshot; error?: string };
      if (!res.ok || !data.snapshot) {
        throw new Error(data.error || 'Failed to reach DhanHQ v2 endpoint.');
      }
      setSnapshot(data.snapshot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch Dhan trading account.');
    } finally {
      setLoading(false);
    }
  }, [getIdToken]);

  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  const totalDayPnl = useMemo(() => {
    if (!snapshot?.positions) return 0;
    return snapshot.positions.reduce(
      (sum, p) => sum + Number(p.realizedProfit || 0) + Number(p.unrealizedProfit || 0),
      0
    );
  }, [snapshot]);

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-[#0B1120]">
      <div className="max-w-7xl mx-auto p-5 sm:p-6 space-y-6">
        {/* Header */}
        <section className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-emerald-600 dark:text-emerald-400 text-xs font-semibold uppercase tracking-wider">
              <TrendingUp className="w-4 h-4" />
              <span>DhanHQ Trading API v2 · Admin Private Connection</span>
            </div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Dhan Trading Account
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {snapshot?.connected
                ? `Connected to DhanHQ (${snapshot.maskedClientId}) · ${snapshot.latencyMs ?? 0}ms · Credentials secured server-side.`
                : snapshot?.message || 'Live server-side portfolio, margins, positions, and orders via DhanHQ v2.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {snapshot?.connected ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-emerald-600 dark:text-emerald-400 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Live Connected</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-amber-600 dark:text-amber-400 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900">
                <AlertCircle className="w-3.5 h-3.5" />
                <span>{snapshot?.configured ? 'Token Check Needed' : 'Credentials Needed'}</span>
              </span>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchSnapshot()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? 'Syncing...' : 'Refresh Dhan'}</span>
            </button>
          </div>
        </section>

        {error && (
          <div className="p-3.5 rounded-xl border border-rose-300 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {/* Setup Instructions when not yet configured or token expired */}
        {snapshot && !snapshot.connected && (
          <section className="p-5 rounded-2xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/20 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200">
              <KeyRound className="w-4 h-4" />
              <span>Connect Your DhanHQ v2 Credentials (Server-Side Secrets)</span>
            </div>
            <p className="text-xs text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
              For security, your Dhan trading credentials are never stored in the browser or typed into client forms. Add these two environment secrets in AI Studio Settings &rarr; Secrets (or your VPS <code className="font-mono">.env</code>) and click <strong>Refresh Dhan</strong>:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
              <div className="p-3 rounded-lg bg-white dark:bg-slate-950 border border-amber-200 dark:border-amber-900">
                <div className="font-semibold text-slate-900 dark:text-white">DHAN_CLIENT_ID</div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Your Dhan 10-digit Client ID from web.dhan.co &rarr; My Profile
                </div>
              </div>
              <div className="p-3 rounded-lg bg-white dark:bg-slate-950 border border-amber-200 dark:border-amber-900">
                <div className="font-semibold text-slate-900 dark:text-white">DHAN_ACCESS_TOKEN</div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Generate a 24h Access Token from web.dhan.co &rarr; My Profile &rarr; DhanHQ Trading APIs
                </div>
              </div>
            </div>
            {snapshot.message && (
              <div className="text-[11px] font-mono text-amber-800 dark:text-amber-300">
                Last server check: {snapshot.message}
              </div>
            )}
          </section>
        )}

        {/* Fund Limit KPI Strip */}
        {snapshot?.connected && snapshot.fundLimit && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: 'Available Cash', value: formatInr(snapshot.fundLimit.availabelBalance) },
              { label: 'Utilized Margin', value: formatInr(snapshot.fundLimit.utilizedAmount) },
              { label: 'Collateral', value: formatInr(snapshot.fundLimit.collateralAmount) },
              { label: 'Withdrawable', value: formatInr(snapshot.fundLimit.withdrawableBalance) },
              {
                label: 'Day P&L',
                value: formatInr(totalDayPnl),
                tone: totalDayPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400',
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]"
              >
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <Wallet className="w-3.5 h-3.5" />
                  <span>{kpi.label}</span>
                </div>
                <div
                  className={`text-base font-mono tabular-nums font-semibold mt-1 ${
                    kpi.tone || 'text-slate-900 dark:text-white'
                  }`}
                >
                  {kpi.value}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Portfolio Data Tabs */}
        {snapshot?.connected && (
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              {(['holdings', 'positions', 'orders'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSubTab(t)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                    subTab === t
                      ? 'bg-slate-900 dark:bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {t} (
                  {t === 'holdings'
                    ? snapshot.holdings.length
                    : t === 'positions'
                      ? snapshot.positions.length
                      : snapshot.orders.length}
                  )
                </button>
              ))}
            </div>

            <div className="overflow-x-auto">
              {subTab === 'holdings' && (
                snapshot.holdings.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">No equity holdings returned by DhanHQ.</div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] font-mono uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2">Symbol</th>
                        <th className="px-4 py-2">Exchange</th>
                        <th className="px-4 py-2 text-right">Qty</th>
                        <th className="px-4 py-2 text-right">Available</th>
                        <th className="px-4 py-2 text-right">Avg Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                      {snapshot.holdings.map((h) => (
                        <tr key={`${h.securityId}-${h.isin}`}>
                          <td className="px-4 py-2.5 font-sans font-semibold text-slate-900 dark:text-white">
                            {h.tradingSymbol}
                          </td>
                          <td className="px-4 py-2.5 text-slate-500">{h.exchange}</td>
                          <td className="px-4 py-2.5 text-right">{h.totalQty}</td>
                          <td className="px-4 py-2.5 text-right">{h.availableQty}</td>
                          <td className="px-4 py-2.5 text-right">{formatInr(h.avgCostPrice)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}

              {subTab === 'positions' && (
                snapshot.positions.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">No open intraday or F&amp;O positions today.</div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] font-mono uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2">Symbol</th>
                        <th className="px-4 py-2">Segment</th>
                        <th className="px-4 py-2 text-right">Net Qty</th>
                        <th className="px-4 py-2 text-right">Realized</th>
                        <th className="px-4 py-2 text-right">Unrealized</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                      {snapshot.positions.map((p, idx) => (
                        <tr key={`${p.securityId}-${idx}`}>
                          <td className="px-4 py-2.5 font-sans font-semibold text-slate-900 dark:text-white">
                            {p.tradingSymbol}
                          </td>
                          <td className="px-4 py-2.5 text-slate-500">{p.exchangeSegment}</td>
                          <td className="px-4 py-2.5 text-right">{p.netQty}</td>
                          <td className={`px-4 py-2.5 text-right ${p.realizedProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {formatInr(p.realizedProfit)}
                          </td>
                          <td className={`px-4 py-2.5 text-right ${p.unrealizedProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {formatInr(p.unrealizedProfit)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}

              {subTab === 'orders' && (
                snapshot.orders.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500">No orders placed today.</div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] font-mono uppercase text-slate-500">
                      <tr>
                        <th className="px-4 py-2">Order ID</th>
                        <th className="px-4 py-2">Symbol</th>
                        <th className="px-4 py-2">Side</th>
                        <th className="px-4 py-2 text-right">Qty</th>
                        <th className="px-4 py-2 text-right">Price</th>
                        <th className="px-4 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                      {snapshot.orders.map((o) => (
                        <tr key={o.orderId}>
                          <td className="px-4 py-2.5 text-slate-500">{o.orderId}</td>
                          <td className="px-4 py-2.5 font-sans font-semibold text-slate-900 dark:text-white">
                            {o.tradingSymbol}
                          </td>
                          <td className="px-4 py-2.5">{o.transactionType}</td>
                          <td className="px-4 py-2.5 text-right">
                            {o.filledQty}/{o.quantity}
                          </td>
                          <td className="px-4 py-2.5 text-right">{formatInr(o.price)}</td>
                          <td className="px-4 py-2.5 uppercase">{o.orderStatus}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
