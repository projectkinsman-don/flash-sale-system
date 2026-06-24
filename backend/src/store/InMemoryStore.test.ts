import { describe, it, expect, beforeEach } from 'vitest';
import { InMemoryStore } from './InMemoryStore.js';

describe('InMemoryStore - Flash Sale Business Logic', () => {
  let store: InMemoryStore;

  beforeEach(() => {
    // Standard setup: 5 items, active immediately (offset -10s), lasting 10 minutes
    store = new InMemoryStore(5, -10, 600);
  });

  describe('Sale Status Phases', () => {
    it('should be UPCOMING if current time is before start time', async () => {
      // Stock=5, start in 10 seconds, last 60s
      const upcomingStore = new InMemoryStore(5, 10, 60);
      const status = await upcomingStore.getSaleStatus();
      expect(status.status).toBe('UPCOMING');
    });

    it('should be ACTIVE if current time is within start and end time', async () => {
      const status = await store.getSaleStatus();
      expect(status.status).toBe('ACTIVE');
      expect(status.stockLeft).toBe(5);
    });

    it('should be ENDED if current time is past end time', async () => {
      // Stock=5, started 20 seconds ago, duration 10 seconds (so it ended 10s ago)
      const endedStore = new InMemoryStore(5, -20, 10);
      const status = await endedStore.getSaleStatus();
      expect(status.status).toBe('ENDED');
    });

    it('should be ENDED if stock is sold out', async () => {
      // Reset store to 0 stock
      const now = new Date();
      await store.resetStore(0, new Date(now.getTime() - 10000), new Date(now.getTime() + 10000));
      const status = await store.getSaleStatus();
      expect(status.status).toBe('ENDED');
    });
  });

  describe('Purchase Rules (Atomic Mode)', () => {
    beforeEach(() => {
      store.setMode('atomic');
    });

    it('should fail purchase if sale is UPCOMING', async () => {
      const upcomingStore = new InMemoryStore(5, 10, 60);
      upcomingStore.setMode('atomic');
      const result = await upcomingStore.attemptPurchase('alice');
      expect(result.status).toBe('FAILED');
      expect(result.message).toContain('not started');
    });

    it('should fail purchase if sale is ENDED', async () => {
      const endedStore = new InMemoryStore(5, -20, 10);
      endedStore.setMode('atomic');
      const result = await endedStore.attemptPurchase('alice');
      expect(result.status).toBe('FAILED');
      expect(result.message).toContain('ended');
    });

    it('should succeed purchase if ACTIVE and stock available', async () => {
      const result = await store.attemptPurchase('alice');
      expect(result.status).toBe('SUCCESS');
      expect(result.orderId).toBeDefined();
      expect(result.orderId).toMatch(/^ORD-/);

      const status = await store.getSaleStatus();
      expect(status.stockLeft).toBe(4);
    });

    it('should prevent the same user from purchasing twice', async () => {
      const firstResult = await store.attemptPurchase('alice');
      expect(firstResult.status).toBe('SUCCESS');

      const secondResult = await store.attemptPurchase('alice');
      expect(secondResult.status).toBe('FAILED');
      expect(secondResult.message).toContain('already purchased');

      // Stock should only decrement by 1
      const status = await store.getSaleStatus();
      expect(status.stockLeft).toBe(4);
    });

    it('should prevent purchase if stock is depleted', async () => {
      // Stock = 5, buy them all
      await store.attemptPurchase('user1');
      await store.attemptPurchase('user2');
      await store.attemptPurchase('user3');
      await store.attemptPurchase('user4');
      const res5 = await store.attemptPurchase('user5');
      expect(res5.status).toBe('SUCCESS');

      const res6 = await store.attemptPurchase('user6');
      expect(res6.status).toBe('FAILED');
      expect(res6.message).toContain('sold out');

      const status = await store.getSaleStatus();
      expect(status.stockLeft).toBe(0);
      expect(status.status).toBe('ENDED');
    });
  });

  describe('Purchase Rules (Queue Mode)', () => {
    beforeEach(() => {
      store.setMode('queue');
    });

    it('should return PENDING and enqueue purchase request', async () => {
      const result = await store.attemptPurchase('bob');
      expect(result.status).toBe('PENDING');
      expect(result.message).toContain('queue');

      // Wait a moment for background worker to process
      await new Promise(resolve => setTimeout(resolve, 200));

      const pollResult = await store.getPurchaseStatus('bob');
      expect(pollResult.status).toBe('SUCCESS');
      expect(pollResult.orderId).toBeDefined();

      const status = await store.getSaleStatus();
      expect(status.stockLeft).toBe(4);
    });

    it('should handle duplicate enqueuing properly', async () => {
      const r1 = await store.attemptPurchase('bob');
      expect(r1.status).toBe('PENDING');

      // Try enqueuing again while first is pending
      const r2 = await store.attemptPurchase('bob');
      expect(r2.status).toBe('PENDING');
      expect(r2.message).toContain('already being processed');

      // Wait for process
      await new Promise(resolve => setTimeout(resolve, 200));

      // After processed
      const r3 = await store.attemptPurchase('bob');
      expect(r3.status).toBe('FAILED');
      expect(r3.message).toContain('already purchased');
    });

    it('should exhaust stock correctly in queue mode', async () => {
      await store.attemptPurchase('q1');
      await store.attemptPurchase('q2');
      await store.attemptPurchase('q3');
      await store.attemptPurchase('q4');
      await store.attemptPurchase('q5');
      await store.attemptPurchase('q6'); // Beyond stock of 5

      // Wait for processing
      await new Promise(resolve => setTimeout(resolve, 200));

      expect((await store.getPurchaseStatus('q1')).status).toBe('SUCCESS');
      expect((await store.getPurchaseStatus('q5')).status).toBe('SUCCESS');
      expect((await store.getPurchaseStatus('q6')).status).toBe('FAILED');
      
      const status = await store.getSaleStatus();
      expect(status.stockLeft).toBe(0);
    });
  });
});
