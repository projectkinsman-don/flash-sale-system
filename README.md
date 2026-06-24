# ⚡ High-Throughput Flash Sale System

A robust, scalable backend + frontend demonstration of how to handle **massive concurrent purchase requests** for a limited-inventory flash sale — without overselling.

---

## System Architecture Diagram

```
┌────────────────────────────────────────────────────────────────────┐
│                          CLIENT LAYER                              │
│                                                                    │
│   ┌──────────────────────────────────────────────────────────┐    │
│   │   React Frontend  (Vite, Vanilla CSS, Port 5173)         │    │
│   │   • Countdown timer  • Real-time stock bar               │    │
│   │   • Purchase form    • Admin Control Center              │    │
│   │   • 50-User Concurrency Blitz (browser-native)           │    │
│   └─────────────────────────┬────────────────────────────────┘    │
└─────────────────────────────┼──────────────────────────────────────┘
                              │  HTTP (Proxied /api/* → :3001)
                              ▼
┌─────────────────────────────────────────────────────────────────────┐
│                          API LAYER                                  │
│                                                                     │
│   ┌─────────────────────────────────────────────────────────────┐  │
│   │   Fastify Server  (TypeScript, Port 3001)                   │  │
│   │                                                             │  │
│   │   GET  /api/status                → Sale phase & stock      │  │
│   │   POST /api/purchase              → Attempt to buy          │  │
│   │   GET  /api/purchase/status/:user → Poll PENDING orders     │  │
│   │   POST /api/admin/reset           → Configure for demo/test │  │
│   └─────────────────────────┬───────────────────────────────────┘  │
└─────────────────────────────┼───────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────┐
│                       CORE STORE ENGINE                             │
│                                                                     │
│           ┌───────────────────────────────────┐                    │
│           │         InMemoryStore              │                    │
│           │                                   │                    │
│  ┌────────┴─────┐  ┌──────────────┐  ┌───────┴───────────────┐    │
│  │  ATOMIC MODE │  │  QUEUE MODE  │  │   VULNERABLE MODE      │    │
│  │              │  │              │  │                         │    │
│  │  Synchronous │  │ Enqueue req  │  │  Async read + write    │    │
│  │  check-and-  │  │ Background   │  │  (40ms db roundtrip)   │    │
│  │  decrement   │  │ worker loop  │  │  ┌─── No Mutex ──────┐ │    │
│  │              │  │              │  │  │  Race condition!   │ │    │
│  │  Node.js     │  │  Equivalent  │  │  │  Overselling!      │ │    │
│  │  event loop  │  │  to RabbitMQ │  │  └───────────────────┘ │    │
│  │  guarantees  │  │  / SQS queue │  │  ┌─── With Mutex ────┐ │    │
│  │  atomicity   │  │              │  │  │  Serialized reads  │ │    │
│  └──────────────┘  └──────────────┘  │  │  Zero overselling  │ │    │
│                                      │  └───────────────────┘ │    │
│                                      └───────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      TESTING LAYER                                  │
│                                                                     │
│   Unit Tests (Vitest)                Stress Tests (undici)          │
│   • 12 tests across 3 suites         • 200 concurrent users         │
│   • Sale phases, stock, rules        • 4 scenarios compared         │
│   • Atomic + Queue modes             • undici connection pool       │
└─────────────────────────────────────────────────────────────────────┘
```

---

## Project Structure

```
Bookipi/
├── backend/                  # Fastify API Server (TypeScript)
│   ├── src/
│   │   ├── server.ts         # Fastify server + route definitions
│   │   └── store/
│   │       ├── types.ts      # Shared TypeScript interfaces
│   │       ├── InMemoryStore.ts         # Core concurrency engine (3 modes)
│   │       └── InMemoryStore.test.ts    # Unit + integration tests (Vitest)
│   ├── package.json
│   └── tsconfig.json
│
├── frontend/                 # React Web Client (Vite)
│   ├── src/
│   │   ├── main.tsx          # React entry point
│   │   ├── App.tsx           # Main component (all features)
│   │   └── index.css         # Premium glassmorphism styling
│   ├── index.html
│   ├── vite.config.ts
│   ├── package.json
│   └── tsconfig.json
│
├── stress-test/              # Stress Testing Scripts
│   ├── stress.ts             # 4-scenario concurrency benchmark
│   ├── package.json
│   └── tsconfig.json
│
└── README.md                 # This file
```

---

## How to Build & Run

### Prerequisites
- Node.js ≥ v18
- npm ≥ v9

### 1. Install Dependencies

```bash
# Backend
cd backend && npm install

# Frontend
cd ../frontend && npm install

# Stress Tests
cd ../stress-test && npm install
```

### 2. Start the Backend (API Server)

```bash
cd backend
npm run dev
# → Server listening at http://localhost:3001
```

### 3. Start the Frontend (Web Client)

```bash
cd frontend
npm run dev
# → http://localhost:5173
```

### 4. Run Unit & Integration Tests

```bash
cd backend
npm run test
```

Expected output:
```
✓ src/store/InMemoryStore.test.ts (12 tests)

Test Files  1 passed (1)
    Tests  12 passed (12)
```

---

## How to Run Stress Tests

> **Prerequisite:** The backend server must be running (`npm run dev` in `backend/`).

```bash
cd stress-test
npm run stress
```

### What the Stress Test Does

Fires **200 parallel HTTP requests** (via `undici` connection pool) against the backend across **4 scenarios**:

| Scenario | Mode | Mutex | Result |
|---|---|---|---|
| 1 | Atomic | — | ✅ Exactly 50 sold |
| 2 | Queue Worker | — | ✅ Exactly 50 sold |
| 3 | Vulnerable | ❌ Off | ⚠️ **200 sold** (overselling!) |
| 4 | Vulnerable | ✅ On | ✅ Exactly 50 sold |

### Actual Stress Test Results

```
════════════════════════════════════════════════════════════
  ⚡ FLASH SALE HIGH-THROUGHPUT STRESS TEST
  Concurrent Users: 200  |  Stock: 50
════════════════════════════════════════════════════════════

  TEST: ATOMIC MODE — Synchronous event-loop atomicity (SAFE)
  ─────────────────────────────────────────────────────────
  Total Requests Fired : 200
  Completed In         : 94ms
  Successful Purchases : 50
  Failed Purchases     : 150
  Stock Remaining      : 0 / 50
  ✅  CORRECTNESS VERIFIED: 50/50 items sold. Zero overselling.

  TEST: QUEUE MODE — Async sequential worker queue (SAFE)
  ─────────────────────────────────────────────────────────
  Total Requests Fired : 200
  Completed In         : 1588ms
  Successful Purchases : 50
  Failed Purchases     : 150
  Stock Remaining      : 0 / 50
  ✅  CORRECTNESS VERIFIED: 50/50 items sold. Zero overselling.

  TEST: VULNERABLE MODE — Simulated DB latency, NO LOCK (UNSAFE)
  ─────────────────────────────────────────────────────────────
  Total Requests Fired : 200
  Completed In         : 311ms
  Successful Purchases : 200   ← ALL users "succeeded"
  Stock Remaining      : 48 / 50
  ⚠️  OVERSELLING DETECTED: 200 items sold but only 50 in stock!

  TEST: VULNERABLE MODE + MUTEX LOCK — DB latency with Mutex (SAFE)
  ─────────────────────────────────────────────────────────────────
  Total Requests Fired : 200
  Completed In         : 16156ms
  Successful Purchases : 50
  Failed Purchases     : 150
  Stock Remaining      : 0 / 50
  ✅  CORRECTNESS VERIFIED: 50/50 items sold. Zero overselling.
```

---

## Design Choices & Trade-offs

### Why Fastify over Express?

Fastify is benchmarked at ~3x higher throughput than Express for JSON-heavy API routes. It has a built-in schema validation pipeline, structured logging out-of-the-box, and minimal overhead — making it the natural choice for a high-throughput flash sale where every millisecond matters.

### Why Three Concurrency Modes?

Rather than just implementing a working solution, the three modes make the architectural reasoning *visible and explorable*:

1. **Atomic (Sync)** — exploits Node.js's event-loop guarantee. Because `stockLeft--` and the `purchasedUsers.add()` call both happen synchronously within a single tick, no concurrent request can interleave between them. This is the simplest and fastest approach, with `~94ms` for 200 users.

2. **Queue (Async Worker)** — the real-world pattern for cloud-scale systems. Purchase requests are accepted instantly (cheap, fast), enqueued, and processed by a background loop. This decouples the user-facing request latency from the database write latency and provides natural back-pressure. The trade-off is higher latency (`~1.5s` for 200 users) and the need to poll for results.

3. **Vulnerable + Mutex** — pedagogically shows that *async database I/O breaks atomicity*. When reads and writes are separated by 40ms of simulated network delay, 200 requests all read the same stock value before any write can propagate — resulting in 200 "successful" sales against a stock of 50. Wrapping the entire read-check-write cycle in a `Mutex` serializes access and fixes it, at the cost of throughput (16s for 200 users, because they queue behind each other).

### Why In-Memory instead of Redis?

For this project's purpose (demonstrating concurrency control), an in-memory store provides the same semantic model as Redis without requiring Docker or a running daemon. The `InMemoryStore` is designed as a drop-in against the `IInventoryStore` interface — swapping to a Redis-backed implementation would require only a new class that implements the same interface, using `SETNX` for user de-duplication and `DECR` for atomic stock decrement.

### One-Item-Per-User Enforcement

Enforced at the store level (not just the API), using a `Set<string>` of normalized (lowercased, trimmed) usernames. This check happens **before** stock decrement in all three modes, preventing duplicate purchases even if the user races their own concurrent requests.

### Flash Sale Time Window

The start/end window is stored in the `InMemoryStore` and checked on every `attemptPurchase` call. The admin reset endpoint lets you configure any `startOffsetSec` and `durationSec` — making it easy to test edge cases like "purchase before sale opens" or "purchase after sale closes".

---

## API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/status` | Returns sale phase, stock left, timestamps, and current mode |
| `POST` | `/api/purchase` | Attempts a purchase. Body: `{ "username": "..." }` |
| `GET` | `/api/purchase/status/:username` | Polls result for queue-mode orders |
| `POST` | `/api/admin/reset` | Resets store state. Body: `{ stock, startOffsetSec, durationSec, mode, useMutex }` |

### `/api/status` Response

```json
{
  "status": "ACTIVE",
  "startTime": "2026-06-24T11:00:00.000Z",
  "endTime": "2026-06-24T11:10:00.000Z",
  "totalStock": 50,
  "stockLeft": 23,
  "mode": "atomic",
  "useMutex": false
}
```

### `/api/purchase` Response

```json
{
  "status": "SUCCESS",
  "message": "Successfully secured an item!",
  "orderId": "ORD-1782301443918-0001"
}
```

Status can be `"SUCCESS"`, `"FAILED"`, or `"PENDING"` (queue mode only).

---

## Non-Functional Design Considerations

### High Throughput & Scalability
- Fastify + in-memory store handles hundreds of concurrent requests with sub-100ms response times (atomic mode).
- The IInventoryStore interface allows a horizontal scale-out path: replace the in-memory store with a Redis cluster using `SETNX` + `DECRBY` for distributed atomicity across multiple Node.js instances behind a load balancer.

### Robustness & Fault Tolerance
- The server uses Fastify's built-in structured logger for observability.
- All async routes have try/catch with 500 responses on unexpected errors.
- The admin reset endpoint allows recovering from any bad state without a server restart.

### Concurrency Control
- Three modes demonstrate the full spectrum from maximum safety (atomic) to maximum throughput demonstration (vulnerable), with practical cloud patterns in between (queue).
- The `Mutex` implementation is a lightweight promise-based lock with a FIFO queue — no external dependencies.
