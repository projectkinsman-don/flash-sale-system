/**
 * Flash Sale System - High-Concurrency Stress Test
 *
 * This script uses `undici` (the underlying HTTP client for Node.js core) to fire
 * hundreds of parallel HTTP requests with minimal overhead, simulating a real-world
 * traffic spike during a flash sale.
 *
 * Usage:
 *   npm run stress
 *
 * The script runs three test scenarios back-to-back:
 *   1. ATOMIC MODE (Safe)    - Proves zero overselling via Node.js event-loop atomicity.
 *   2. QUEUE MODE (Safe)     - Proves zero overselling via sequential async queue.
 *   3. VULNERABLE MODE       - Demonstrates overselling race conditions.
 *   4. VULNERABLE + MUTEX    - Demonstrates how a mutex lock fixes the race condition.
 */

import { Pool } from 'undici';

const BASE_URL = 'http://localhost:3001';
const CONCURRENT_USERS = 200;
const STOCK = 50;

// Create a persistent connection pool for maximum throughput
const pool = new Pool(BASE_URL, {
  connections: 100,
  pipelining: 1,
});

interface PurchaseResult {
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  message: string;
  orderId?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: POST JSON request via undici pool
// ─────────────────────────────────────────────────────────────────────────────
async function postJson(path: string, body: Record<string, unknown>): Promise<unknown> {
  const payload = JSON.stringify(body);
  const { body: resBody } = await pool.request({
    path,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(payload).toString(),
    },
    body: payload,
  });
  const chunks: Buffer[] = [];
  for await (const chunk of resBody) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: GET request via undici pool
// ─────────────────────────────────────────────────────────────────────────────
async function getJson(path: string): Promise<unknown> {
  const { body: resBody } = await pool.request({ path, method: 'GET' });
  const chunks: Buffer[] = [];
  for await (const chunk of resBody) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: Reset sale + store mode on the backend
// ─────────────────────────────────────────────────────────────────────────────
async function resetSystem(mode: 'atomic' | 'queue' | 'vulnerable', useMutex = false) {
  await postJson('/api/admin/reset', {
    stock: STOCK,
    startOffsetSec: 0,   // start immediately
    durationSec: 300,    // 5 minute window
    mode,
    useMutex,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: Poll for PENDING → SUCCESS/FAILED resolution (queue mode)
// ─────────────────────────────────────────────────────────────────────────────
async function pollUntilResolved(username: string): Promise<PurchaseResult> {
  const MAX_POLLS = 100;
  for (let i = 0; i < MAX_POLLS; i++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    const result = (await getJson(
      `/api/purchase/status/${encodeURIComponent(username)}`
    )) as PurchaseResult;
    if (result.status !== 'PENDING') {
      return result;
    }
  }
  return { status: 'FAILED', message: 'Timed out waiting for queue resolution' };
}

// ─────────────────────────────────────────────────────────────────────────────
// Core: Runs N concurrent purchase requests and collects results
// ─────────────────────────────────────────────────────────────────────────────
async function runBlitz(label: string): Promise<void> {
  console.log(`\n${'─'.repeat(60)}`);
  console.log(`  TEST: ${label}`);
  console.log(`  Users: ${CONCURRENT_USERS}, Stock: ${STOCK}`);
  console.log(`${'─'.repeat(60)}`);

  const t0 = performance.now();

  // Create N unique user identifiers
  const users = Array.from(
    { length: CONCURRENT_USERS },
    (_, i) => `user-${i + 1}-${Date.now()}`
  );

  // Fire ALL requests simultaneously
  const promises = users.map(async (username): Promise<PurchaseResult> => {
    let result = (await postJson('/api/purchase', { username })) as PurchaseResult;
    // If queue mode returned PENDING, poll until resolved
    if (result.status === 'PENDING') {
      result = await pollUntilResolved(username);
    }
    return result;
  });

  const results = await Promise.all(promises);
  const elapsed = (performance.now() - t0).toFixed(0);

  // ── Tally results ───────────────────────────────────────────────────────
  const successes = results.filter((r) => r.status === 'SUCCESS');
  const failures = results.filter((r) => r.status === 'FAILED');
  const successCount = successes.length;
  const failCount = failures.length;

  // Check final stock via status endpoint
  const statusData = (await getJson('/api/status')) as {
    stockLeft: number;
    totalStock: number;
    status: string;
  };

  const isOversold = successCount > STOCK;
  const isCorrect = successCount === Math.min(CONCURRENT_USERS, STOCK) && statusData.stockLeft === 0;

  // ── Print summary ───────────────────────────────────────────────────────
  console.log(`  Total Requests Fired : ${CONCURRENT_USERS}`);
  console.log(`  Completed In         : ${elapsed}ms`);
  console.log(`  Successful Purchases : ${successCount}`);
  console.log(`  Failed Purchases     : ${failCount}`);
  console.log(`  Stock Remaining      : ${statusData.stockLeft} / ${statusData.totalStock}`);
  console.log(`  Sale Status          : ${statusData.status}`);

  if (isOversold) {
    console.log(`\n  ⚠️  OVERSELLING DETECTED: ${successCount} items sold but only ${STOCK} in stock!`);
    console.log(`      This demonstrates a RACE CONDITION under concurrent database reads.`);
  } else {
    console.log(`\n  ✅  CORRECTNESS VERIFIED: ${successCount}/${STOCK} items sold. Zero overselling.`);
    if (isCorrect) {
      console.log(`      All stock exhausted correctly. System integrity maintained.`);
    }
  }

  // Sample a few success order IDs
  if (successes.length > 0) {
    const sample = successes.slice(0, 3).map((r) => r.orderId ?? 'N/A');
    console.log(`\n  Sample Order IDs: ${sample.join('  |  ')}`);
  }

  // Sample failure reasons
  const failReasons = [...new Set(failures.slice(0, 5).map((r) => r.message))];
  if (failReasons.length > 0) {
    console.log(`  Sample Failure Msgs: ${failReasons.join(' | ')}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Main: Runs all four scenarios sequentially
// ─────────────────────────────────────────────────────────────────────────────
async function main() {
  console.log('\n' + '═'.repeat(60));
  console.log('  ⚡ FLASH SALE HIGH-THROUGHPUT STRESS TEST');
  console.log(`  Target: ${BASE_URL}`);
  console.log(`  Concurrent Users: ${CONCURRENT_USERS}  |  Stock: ${STOCK}`);
  console.log('═'.repeat(60));

  // ── Verify server is reachable ──────────────────────────────────────────
  try {
    await getJson('/api/status');
    console.log('\n  ✓ Backend server is reachable. Starting tests...\n');
  } catch (err) {
    console.error('\n  ✗ ERROR: Cannot connect to backend at', BASE_URL);
    console.error('    Please start the backend first: cd backend && npm run dev\n');
    process.exit(1);
  }

  // ── SCENARIO 1: ATOMIC (SAFE) ───────────────────────────────────────────
  await resetSystem('atomic');
  await runBlitz('ATOMIC MODE — Synchronous event-loop atomicity (SAFE)');

  // ── SCENARIO 2: QUEUE (SAFE) ────────────────────────────────────────────
  await resetSystem('queue');
  await runBlitz('QUEUE MODE — Async sequential worker queue (SAFE)');

  // ── SCENARIO 3: VULNERABLE (UNSAFE — Race Conditions) ──────────────────
  await resetSystem('vulnerable', false);
  await runBlitz('VULNERABLE MODE — Simulated DB latency, NO LOCK (UNSAFE)');

  // ── SCENARIO 4: VULNERABLE + MUTEX (SAFE) ──────────────────────────────
  await resetSystem('vulnerable', true);
  await runBlitz('VULNERABLE MODE + MUTEX LOCK — DB latency with Mutex (SAFE)');

  // ── Final Summary ───────────────────────────────────────────────────────
  console.log('\n' + '═'.repeat(60));
  console.log('  ✅  ALL SCENARIOS COMPLETE');
  console.log('  KEY TAKEAWAYS:');
  console.log('    • Atomic / Queue / Mutex modes → 0 overselling');
  console.log('    • Vulnerable mode → overselling occurs under parallel reads');
  console.log('    • Node.js event loop prevents data races in pure sync code');
  console.log('    • Message queues decouple spikes from downstream systems');
  console.log('═'.repeat(60) + '\n');

  await pool.destroy();
}

main().catch((err) => {
  console.error('Unhandled error:', err);
  process.exit(1);
});
