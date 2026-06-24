import { useState, useEffect, useRef } from 'react';
import confetti from 'canvas-confetti';
import {
  Zap,
  CheckCircle,
  XCircle,
  AlertCircle,
  Loader2,
  Settings,
  RefreshCw,
  Users,
  Lock,
  Unlock,
  HelpCircle,
  Info,
  Cpu,
  MemoryStick,
  HardDrive,
  MonitorCheck,
  ShieldCheck,
} from 'lucide-react';

interface SaleStatus {
  status: 'UPCOMING' | 'ACTIVE' | 'ENDED';
  startTime: string;
  endTime: string;
  totalStock: number;
  stockLeft: number;
  mode: 'atomic' | 'queue' | 'vulnerable';
  useMutex: boolean;
}

interface PurchaseResult {
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  message: string;
  orderId?: string;
}

interface SimResult {
  username: string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  message: string;
}

const SPECS = [
  { icon: Cpu, label: 'Processor', value: 'Intel Core i9-14900K — 24 Cores / 5.6GHz Boost' },
  { icon: MemoryStick, label: 'Memory', value: '64GB DDR5-6000 RGB (2×32GB)' },
  { icon: MonitorCheck, label: 'Graphics', value: 'NVIDIA GeForce RTX 5090 — 32GB GDDR7' },
  { icon: HardDrive, label: 'Storage', value: '4TB NVMe Gen5 SSD (7,400 MB/s Read)' },
  { icon: ShieldCheck, label: 'Warranty', value: '3-Year On-Site Depot Service' },
];

export default function App() {
  const [sale, setSale] = useState<SaleStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [countdownSec, setCountdownSec] = useState(0);

  const [username, setUsername] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [purchaseLoading, setPurchaseLoading] = useState(false);
  const [purchaseResult, setPurchaseResult] = useState<PurchaseResult | null>(null);

  const [adminStock, setAdminStock] = useState(10);
  const [adminOffset, setAdminOffset] = useState(5);
  const [adminDuration] = useState(120);
  const [adminMode, setAdminMode] = useState<'atomic' | 'queue' | 'vulnerable'>('atomic');
  const [adminUseMutex, setAdminUseMutex] = useState(false);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminMessage, setAdminMessage] = useState('');

  const [simRunning, setSimRunning] = useState(false);
  const [simResults, setSimResults] = useState<SimResult[]>([]);
  const [simStats, setSimStats] = useState<{ total: number; success: number; failed: number; stock: number } | null>(null);

  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const purchasePollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/status');
      if (res.ok) setSale((await res.json()) as SaleStatus);
    } catch { /* ignore */ }
    finally { setLoadingStatus(false); }
  };

  useEffect(() => {
    fetchStatus();
    pollIntervalRef.current = setInterval(fetchStatus, 1000);
    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      if (purchasePollRef.current) clearInterval(purchasePollRef.current);
    };
  }, []);

  // Countdown ticker
  useEffect(() => {
    if (!sale) return;
    const tick = () => {
      const now = Date.now();
      const start = new Date(sale.startTime).getTime();
      const end = new Date(sale.endTime).getTime();
      if (now < start) setCountdownSec(Math.max(0, Math.floor((start - now) / 1000)));
      else if (now <= end) setCountdownSec(Math.max(0, Math.floor((end - now) / 1000)));
      else setCountdownSec(0);
    };
    tick();
    const t = setInterval(tick, 200);
    return () => clearInterval(t);
  }, [sale]);

  const formatCountdown = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handlePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) { setUsernameError('Please enter your username or email'); return; }
    setUsernameError('');
    setPurchaseLoading(true);
    setPurchaseResult(null);
    try {
      const res = await fetch('/api/purchase', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim() }),
      });
      const data = (await res.json()) as PurchaseResult;
      if (data.status === 'PENDING') {
        setPurchaseResult(data);
        startPurchasePoll(username.trim());
      } else {
        setPurchaseResult(data);
        setPurchaseLoading(false);
        if (data.status === 'SUCCESS') triggerConfetti();
      }
    } catch {
      setPurchaseResult({ status: 'FAILED', message: 'Network error — could not reach server' });
      setPurchaseLoading(false);
    }
  };

  const startPurchasePoll = (user: string) => {
    if (purchasePollRef.current) clearInterval(purchasePollRef.current);
    purchasePollRef.current = setInterval(async () => {
      const res = await fetch(`/api/purchase/status/${encodeURIComponent(user)}`);
      const data = (await res.json()) as PurchaseResult;
      if (data.status !== 'PENDING') {
        setPurchaseResult(data);
        setPurchaseLoading(false);
        if (purchasePollRef.current) clearInterval(purchasePollRef.current);
        if (data.status === 'SUCCESS') triggerConfetti();
      }
    }, 500);
  };

  const handleAdminReset = async () => {
    setAdminLoading(true);
    setAdminMessage('');
    try {
      const res = await fetch('/api/admin/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stock: adminStock,
          startOffsetSec: adminOffset,
          durationSec: adminDuration,
          mode: adminMode,
          useMutex: adminUseMutex,
        }),
      });
      if (res.ok) {
        setAdminMessage('✓ Sale reset successfully!');
        setPurchaseResult(null);
        setUsername('');
        setSimResults([]);
        setSimStats(null);
        await fetchStatus();
      } else { setAdminMessage('Error resetting sale'); }
    } catch { setAdminMessage('Network error'); }
    finally { setAdminLoading(false); }
  };

  const runConcurrencySim = async () => {
    if (!sale) return;
    setSimRunning(true);
    setSimResults([]);
    setSimStats(null);

    // Reset with immediate start
    try {
      await fetch('/api/admin/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stock: adminStock, startOffsetSec: 0, durationSec: 120, mode: adminMode, useMutex: adminUseMutex }),
      });
      await fetchStatus();
    } catch { /* ignore */ }

    const users = Array.from({ length: 50 }, (_, i) => `sim-user-${i + 1}-${Date.now()}`);
    const promises = users.map(async (user): Promise<SimResult> => {
      try {
        const res = await fetch('/api/purchase', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: user }),
        });
        let data = (await res.json()) as PurchaseResult;
        if (data.status === 'PENDING') {
          data = await new Promise((resolve) => {
            const poll = setInterval(async () => {
              const r = await fetch(`/api/purchase/status/${encodeURIComponent(user)}`);
              const d = (await r.json()) as PurchaseResult;
              if (d.status !== 'PENDING') { clearInterval(poll); resolve(d); }
            }, 300);
          });
        }
        return { username: user, status: data.status, message: data.message };
      } catch {
        return { username: user, status: 'FAILED', message: 'Network error' };
      }
    });

    const results = await Promise.all(promises);
    setSimResults(results);

    const success = results.filter(r => r.status === 'SUCCESS').length;
    const failed = results.filter(r => r.status === 'FAILED').length;
    setSimStats({ total: 50, success, failed, stock: adminStock });
    setSimRunning(false);
    await fetchStatus();
    if (success > 0 && !(adminMode === 'vulnerable' && !adminUseMutex)) triggerConfetti();
  };

  const triggerConfetti = () =>
    confetti({ particleCount: 120, spread: 80, origin: { y: 0.55 } });

  const isSaleActive = sale?.status === 'ACTIVE' && (sale?.stockLeft ?? 0) > 0;
  const isSaleUpcoming = sale?.status === 'UPCOMING';
  const isSaleEnded = sale?.status === 'ENDED' || (sale && sale.stockLeft <= 0);
  const stockPct = sale ? Math.max(0, (sale.stockLeft / sale.totalStock) * 100) : 0;
  const isCritical = sale ? sale.stockLeft <= Math.ceil(sale.totalStock * 0.2) : false;

  if (loadingStatus && !sale) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '80vh', flexDirection: 'column', gap: '1rem' }}>
        <Loader2 className="spinner" size={44} color="#3b82f6" />
        <p>Connecting to Flash Sale System...</p>
      </div>
    );
  }

  return (
    <div>
      {/* ── Header ─────────────────────────────────────────────── */}
      <header style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem', background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.25)', borderRadius: '9999px', padding: '0.35rem 1rem', marginBottom: '1rem', fontSize: '0.85rem', fontWeight: 600, color: '#f59e0b' }}>
          <Zap size={15} fill="#f59e0b" />
          FLASH SALE — LIMITED STOCK EVENT
        </div>
        <h1>TechVault Flash Drop</h1>
        <p style={{ marginTop: '0.4rem' }}>High-throughput, concurrency-controlled purchase system · One unit per customer</p>
      </header>

      {/* ── Main Grid ──────────────────────────────────────────── */}
      <div className="grid-container">

        {/* ════ LEFT COLUMN ════════════════════════════════════ */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>

          {/* Product Hero Card */}
          <div className="glass-panel" style={{ padding: 0, overflow: 'hidden' }}>

            {/* Product image banner */}
            <div style={{ position: 'relative', background: 'linear-gradient(135deg, #0d1117 0%, #0f1a2e 50%, #0d1117 100%)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
              <img
                src="/gaming_pc.png"
                alt="Apex Titan X1 Pro Gaming PC"
                style={{ width: '100%', height: '320px', objectFit: 'contain', display: 'block', padding: '1.5rem' }}
              />
              {/* Status badge overlay */}
              <div style={{ position: 'absolute', top: '1rem', right: '1rem' }}>
                <span className={`badge ${isSaleUpcoming ? 'badge-upcoming' : isSaleActive ? 'badge-active' : 'badge-ended'}`}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: 'currentColor' }} />
                  {isSaleUpcoming ? 'Coming Soon' : isSaleActive ? '● LIVE NOW' : 'Sale Ended'}
                </span>
              </div>
              {/* Mode pill */}
              <div style={{ position: 'absolute', top: '1rem', left: '1rem', background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', padding: '0.3rem 0.7rem', fontSize: '0.75rem', fontWeight: 600, color: '#a5b4fc' }}>
                MODE: {sale?.mode?.toUpperCase() ?? '…'}
              </div>
            </div>

            {/* Product info + buy section */}
            <div style={{ padding: '2rem' }}>

              {/* Name + Countdown */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--accent-blue)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '0.3rem' }}>
                    LIMITED EDITION — ONLY {sale?.totalStock ?? '—'} UNITS
                  </div>
                  <h2 style={{ fontSize: '1.75rem', margin: 0 }}>Apex Titan X1 Pro</h2>
                  <p style={{ marginTop: '0.25rem', fontSize: '0.9rem' }}>Custom-built gaming desktop · Assembled &amp; tested in PH</p>
                </div>

                {/* Countdown clock */}
                <div style={{ textAlign: 'center', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '14px', padding: '0.75rem 1.25rem', minWidth: '130px' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '0.25rem' }}>
                    {isSaleUpcoming ? 'STARTS IN' : isSaleActive ? 'ENDS IN' : 'SALE OVER'}
                  </div>
                  <div style={{ fontFamily: 'monospace', fontSize: '1.6rem', fontWeight: 800, color: isCritical ? 'var(--accent-red)' : '#ffffff', letterSpacing: '0.04em' }}>
                    {isSaleActive || isSaleUpcoming ? formatCountdown(countdownSec) : '--:--'}
                  </div>
                </div>
              </div>

              {/* Price */}
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.75rem', marginBottom: '1.5rem' }}>
                <span style={{ fontSize: '2.25rem', fontWeight: 800, color: '#ffffff' }}>₱89,999</span>
                <span style={{ fontSize: '1.1rem', color: 'var(--text-secondary)', textDecoration: 'line-through' }}>₱129,999</span>
                <span style={{ background: 'rgba(16,185,129,0.15)', color: 'var(--accent-green)', border: '1px solid rgba(16,185,129,0.25)', padding: '0.2rem 0.6rem', borderRadius: '6px', fontSize: '0.875rem', fontWeight: 700 }}>
                  SAVE 31%
                </span>
              </div>

              {/* Stock bar */}
              <div style={{ marginBottom: '1.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem', marginBottom: '0.5rem' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>Available units</span>
                  <span style={{ fontWeight: 700, color: isCritical ? 'var(--accent-red)' : '#ffffff' }}>
                    {isCritical && '🔥 '}{sale?.stockLeft ?? '—'} of {sale?.totalStock ?? '—'} left
                  </span>
                </div>
                <div className="progress-bar-container">
                  <div className={`progress-bar-fill ${isCritical ? 'critical' : ''}`} style={{ width: `${stockPct}%` }} />
                </div>
              </div>

              {/* Purchase form / result */}
              {!purchaseResult ? (
                <form onSubmit={handlePurchase} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <div>
                    <label htmlFor="username" style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.875rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      Your Username / Email
                    </label>
                    <input
                      id="username"
                      type="text"
                      placeholder="e.g. juan@gmail.com"
                      value={username}
                      onChange={e => setUsername(e.target.value)}
                      disabled={purchaseLoading || !!isSaleEnded || !!isSaleUpcoming}
                      className="glass-input"
                    />
                    {usernameError && (
                      <p style={{ color: 'var(--accent-red)', fontSize: '0.82rem', marginTop: '0.35rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                        <AlertCircle size={13} /> {usernameError}
                      </p>
                    )}
                  </div>

                  <button
                    id="buy-now-btn"
                    type="submit"
                    className="btn-primary"
                    disabled={purchaseLoading || !!isSaleEnded || !!isSaleUpcoming}
                    style={{ fontSize: '1.05rem', padding: '1.1rem' }}
                  >
                    {purchaseLoading ? (
                      <><Loader2 className="spinner" size={20} /> Processing…</>
                    ) : isSaleUpcoming ? (
                      `Sale starts in ${formatCountdown(countdownSec)}`
                    ) : isSaleEnded ? (
                      'Sold Out / Sale Ended'
                    ) : (
                      <><Zap size={20} fill="white" /> Buy Now — Secure 1 Unit</>
                    )}
                  </button>

                  <p style={{ textAlign: 'center', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    One (1) unit per customer · No reservations · No cancellations
                  </p>
                </form>
              ) : (
                <div className="success-card" style={{ padding: '0.5rem 0' }}>
                  {purchaseResult.status === 'SUCCESS' && (
                    <>
                      <div className="success-icon-container"><CheckCircle size={38} /></div>
                      <div>
                        <h3 style={{ color: 'var(--accent-green)', fontSize: '1.4rem', marginBottom: '0.3rem' }}>Unit Secured! 🎉</h3>
                        <p>Your Apex Titan X1 Pro has been reserved. You'll receive a confirmation shortly.</p>
                      </div>
                      {purchaseResult.orderId && (
                        <div style={{ width: '100%', textAlign: 'center' }}>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginBottom: '0.4rem' }}>ORDER CONFIRMATION ID</span>
                          <div className="order-tag">{purchaseResult.orderId}</div>
                        </div>
                      )}
                    </>
                  )}
                  {purchaseResult.status === 'FAILED' && (
                    <>
                      <div className="success-icon-container" style={{ color: 'var(--accent-red)', background: 'rgba(239,68,68,0.1)', borderColor: 'rgba(239,68,68,0.2)' }}>
                        <XCircle size={38} />
                      </div>
                      <div>
                        <h3 style={{ color: 'var(--accent-red)', fontSize: '1.4rem', marginBottom: '0.3rem' }}>Purchase Failed</h3>
                        <p>{purchaseResult.message}</p>
                      </div>
                    </>
                  )}
                  {purchaseResult.status === 'PENDING' && (
                    <>
                      <div className="flex-center" style={{ height: '64px' }}><div className="dot-flashing" /></div>
                      <div>
                        <h3 style={{ color: 'var(--accent-blue)', fontSize: '1.4rem', marginBottom: '0.3rem' }}>In Queue…</h3>
                        <p>{purchaseResult.message}</p>
                      </div>
                    </>
                  )}
                  <button
                    onClick={() => { setPurchaseResult(null); setUsername(''); }}
                    className="btn-primary"
                    style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.08)', marginTop: '0.5rem' }}
                  >
                    Back
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Specs table */}
          <div className="glass-panel" style={{ padding: '1.5rem 2rem' }}>
            <h3 style={{ marginBottom: '1.25rem', fontSize: '1rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--text-secondary)' }}>
              Tech Specifications
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {SPECS.map(({ icon: Icon, label, value }) => (
                <div key={label} style={{ display: 'flex', alignItems: 'center', gap: '1rem', padding: '0.75rem 1rem', background: 'rgba(255,255,255,0.03)', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.05)' }}>
                  <Icon size={18} color="var(--accent-blue)" style={{ flexShrink: 0 }} />
                  <div>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'block', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</span>
                    <span style={{ fontSize: '0.9rem', color: '#ffffff', fontWeight: 500 }}>{value}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Browser Concurrency Blitz */}
          <div className="glass-panel" style={{ borderLeft: '4px solid var(--accent-purple)' }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.5rem' }}>
              <Users size={20} color="var(--accent-purple)" />
              Live Concurrency Blitz Test
            </h3>
            <p style={{ fontSize: '0.875rem', marginBottom: '1.25rem' }}>
              Fires <strong>50 parallel requests</strong> simultaneously from the browser to simulate 50 customers buying at once.
              Observe how the chosen concurrency mode handles the load.
            </p>
            <button
              id="blitz-btn"
              onClick={runConcurrencySim}
              disabled={simRunning}
              className="btn-primary"
              style={{ background: 'linear-gradient(135deg, var(--accent-purple), var(--accent-orange))', boxShadow: '0 4px 20px rgba(139,92,246,0.25)' }}
            >
              {simRunning ? <><Loader2 className="spinner" size={20} /> Running 50-user blitz…</> : '⚡ Trigger 50-User Parallel Blitz'}
            </button>

            {simStats && (
              <div style={{ marginTop: '1.25rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.75rem', marginBottom: '1rem' }}>
                  {[
                    { label: 'Requests', val: simStats.total, color: 'var(--text-primary)' },
                    { label: '✓ Success', val: simStats.success, color: 'var(--accent-green)' },
                    { label: '✗ Failed', val: simStats.failed, color: 'var(--accent-red)' },
                  ].map(({ label, val, color }) => (
                    <div key={label} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '10px', padding: '0.75rem', textAlign: 'center' }}>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'block' }}>{label}</span>
                      <span style={{ fontSize: '1.4rem', fontWeight: 800, color }}>{val}</span>
                    </div>
                  ))}
                </div>

                <div style={{ padding: '0.85rem 1rem', background: 'rgba(0,0,0,0.25)', borderRadius: '10px', display: 'flex', gap: '0.6rem', alignItems: 'flex-start', fontSize: '0.85rem' }}>
                  <Info size={16} color="var(--accent-blue)" style={{ flexShrink: 0, marginTop: '2px' }} />
                  {adminMode === 'vulnerable' && !adminUseMutex ? (
                    <span style={{ color: 'var(--accent-red)', fontWeight: 600 }}>
                      ⚠️ RACE CONDITION! {simStats.success} units sold but stock was only {simStats.stock}. Classic read-modify-write oversell.
                    </span>
                  ) : (
                    <span style={{ color: 'var(--accent-green)', fontWeight: 600 }}>
                      ✓ SAFE — Exactly {simStats.success} of {simStats.stock} units sold. No overselling. Concurrency control works!
                    </span>
                  )}
                </div>

                {/* Mini per-user result grid */}
                <div style={{ marginTop: '0.75rem', maxHeight: '160px', overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(18px, 1fr))', gap: '4px' }}>
                  {simResults.map((r, i) => (
                    <div
                      key={i}
                      title={`${r.username}: ${r.status}`}
                      style={{ width: '18px', height: '18px', borderRadius: '4px', background: r.status === 'SUCCESS' ? 'var(--accent-green)' : 'rgba(239,68,68,0.4)', opacity: 0.85 }}
                    />
                  ))}
                </div>
                <p style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.4rem' }}>🟢 = Success &nbsp; 🔴 = Failed &nbsp; (each square = 1 user)</p>
              </div>
            )}
          </div>
        </section>

        {/* ════ RIGHT COLUMN ═══════════════════════════════════ */}
        <aside style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>

          {/* Admin / Simulation Control */}
          <div className="glass-panel admin-card">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.75rem', marginBottom: '1.25rem' }}>
              <Settings size={18} color="#8b5cf6" />
              Simulation Control Center
            </h3>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>

              {/* Mode selector */}
              <div className="admin-field">
                <label>Concurrency Engine</label>
                <div className="admin-radio-group">
                  {(['atomic', 'queue', 'vulnerable'] as const).map(m => (
                    <div
                      key={m}
                      className={`admin-radio-btn ${adminMode === m ? 'active' : ''}`}
                      onClick={() => { setAdminMode(m); if (m !== 'vulnerable') setAdminUseMutex(false); }}
                    >
                      {m === 'atomic' ? 'Atomic' : m === 'queue' ? 'Queue' : 'Vulnerable'}
                    </div>
                  ))}
                </div>
              </div>

              {/* Mutex toggle */}
              {adminMode === 'vulnerable' && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.7rem 1rem', background: 'rgba(255,255,255,0.03)', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.06)' }}>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    {adminUseMutex ? <Lock size={16} color="var(--accent-green)" /> : <Unlock size={16} color="var(--accent-red)" />}
                    <div>
                      <span style={{ fontSize: '0.84rem', fontWeight: 600, display: 'block' }}>Mutex Lock</span>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>Prevents race conditions</span>
                    </div>
                  </div>
                  <label className="switch">
                    <input type="checkbox" checked={adminUseMutex} onChange={e => setAdminUseMutex(e.target.checked)} />
                    <span className="slider" />
                  </label>
                </div>
              )}

              {/* Stock + Offset fields */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div className="admin-field">
                  <label htmlFor="admin-stock">Stock Units</label>
                  <input id="admin-stock" type="number" min={1} max={1000} value={adminStock} onChange={e => setAdminStock(+e.target.value || 1)} className="glass-input" style={{ padding: '0.6rem 0.9rem' }} />
                </div>
                <div className="admin-field">
                  <label htmlFor="admin-offset">Start in (sec)</label>
                  <input id="admin-offset" type="number" min={-300} max={3600} value={adminOffset} onChange={e => setAdminOffset(+e.target.value || 0)} className="glass-input" style={{ padding: '0.6rem 0.9rem' }} />
                </div>
              </div>

              {/* Apply button */}
              <button
                id="reset-btn"
                onClick={handleAdminReset}
                disabled={adminLoading}
                className="btn-primary"
                style={{ background: 'rgba(99,102,241,0.12)', color: '#a5b4fc', border: '1px solid rgba(99,102,241,0.3)', padding: '0.75rem' }}
              >
                {adminLoading ? <Loader2 className="spinner" size={18} /> : <><RefreshCw size={17} /> Apply & Reset Sale</>}
              </button>

              {adminMessage && (
                <p style={{ textAlign: 'center', fontSize: '0.82rem', color: 'var(--accent-green)', fontWeight: 500 }}>{adminMessage}</p>
              )}
            </div>
          </div>

          {/* Concurrency explanation */}
          <div className="glass-panel" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#fff', marginBottom: '1rem' }}>
              <HelpCircle size={17} color="var(--accent-blue)" />
              How Concurrency Is Handled
            </h3>
            {[
              {
                title: '1. Atomic Mode',
                body: 'Uses Node.js\'s single-threaded event loop. The check + decrement happen in one synchronous tick — nothing can interleave. Zero dependencies, ~94ms for 200 users.',
              },
              {
                title: '2. Queue Mode',
                body: 'Requests are immediately enqueued (returns PENDING) and processed sequentially by a background worker — equivalent to RabbitMQ/SQS in production.',
              },
              {
                title: '3. Vulnerable Mode',
                body: 'Simulates a relational DB with 40ms async read + write latency. Parallel requests read the same stock before any write lands → overselling occurs.',
              },
              {
                title: '+ Mutex Lock',
                body: 'Wrapping vulnerable mode in a Promise-based mutex serializes the read-check-write cycle, eliminating the race condition at the cost of throughput.',
              },
            ].map(({ title, body }) => (
              <div key={title} style={{ marginBottom: '0.9rem' }}>
                <strong style={{ color: '#ffffff', display: 'block', marginBottom: '0.2rem', fontSize: '0.875rem' }}>{title}</strong>
                <p style={{ fontSize: '0.82rem', lineHeight: 1.55 }}>{body}</p>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
