import Fastify from 'fastify';
import cors from '@fastify/cors';
import { InMemoryStore } from './store/InMemoryStore.js';

const fastify = Fastify({
  logger: true
});

// Configure CORS to allow frontend origin
await fastify.register(cors, {
  origin: true, // Allow all origins for the local project
  methods: ['GET', 'POST', 'OPTIONS'],
});

// Instantiate the single-instance in-memory store
// Defaults: 50 items, starts in 10 seconds, lasts for 10 minutes
const store = new InMemoryStore(50, 10, 600);

// --- ENDPOINTS ---

// 1. Check flash sale status
fastify.get('/api/status', async (request, reply) => {
  const status = await store.getSaleStatus();
  return {
    ...status,
    mode: store.getMode(),
    useMutex: store.useMutexInVulnerableMode,
  };
});

// 2. Attempt to purchase an item
fastify.post('/api/purchase', async (request, reply) => {
  const { username } = request.body as { username?: string };

  if (!username || typeof username !== 'string' || username.trim() === '') {
    reply.status(400);
    return { status: 'FAILED', message: 'Username is required and must be a valid string' };
  }

  try {
    const result = await store.attemptPurchase(username);
    if (result.status === 'FAILED') {
      // Return 200 but status 'FAILED' to represent business logic failure, 
      // or we can use 409 Conflict. Usually returning 200 with status: 'FAILED' is fine for client feedback.
      return result;
    }
    return result;
  } catch (error: any) {
    fastify.log.error(error);
    reply.status(500);
    return { status: 'FAILED', message: error.message || 'An internal error occurred' };
  }
});

// 3. Check purchase status for a specific user
fastify.get('/api/purchase/status/:username', async (request, reply) => {
  const { username } = request.params as { username: string };

  if (!username) {
    reply.status(400);
    return { status: 'FAILED', message: 'Username parameter is required' };
  }

  try {
    const result = await store.getPurchaseStatus(username);
    return result;
  } catch (error: any) {
    reply.status(500);
    return { status: 'FAILED', message: error.message || 'An internal error occurred' };
  }
});

// 4. Admin endpoint to reset / configure the sale configuration (for tests & demo)
fastify.post('/api/admin/reset', async (request, reply) => {
  const {
    stock = 50,
    startOffsetSec = 10,
    durationSec = 600,
    mode = 'atomic',
    useMutex = false,
  } = request.body as {
    stock?: number;
    startOffsetSec?: number;
    durationSec?: number;
    mode?: 'atomic' | 'queue' | 'vulnerable';
    useMutex?: boolean;
  };

  const now = new Date();
  const startTime = new Date(now.getTime() + startOffsetSec * 1000);
  const endTime = new Date(startTime.getTime() + durationSec * 1000);

  // Set the store configurations
  store.setMode(mode);
  store.useMutexInVulnerableMode = useMutex;
  await store.resetStore(stock, startTime, endTime);

  fastify.log.info(`Store reset: stock=${stock}, startOffsetSec=${startOffsetSec}, durationSec=${durationSec}, mode=${mode}, useMutex=${useMutex}`);

  return {
    success: true,
    message: 'Store configuration reset successfully',
    config: {
      stock,
      startTime,
      endTime,
      mode,
      useMutex,
    },
  };
});

// Start the server
const start = async () => {
  try {
    // Listen on 0.0.0.0 to support access from Docker/other devices if needed, but localhost is fine
    const address = await fastify.listen({ port: 3001, host: '0.0.0.0' });
    console.log(`⚡ API Server listening at ${address}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

start();
