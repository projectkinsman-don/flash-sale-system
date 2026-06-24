import { IInventoryStore, SaleStatus, PurchaseResult } from './types.js';

// Simple Mutex helper to demonstrate locking
class Mutex {
  private queue: (() => void)[] = [];
  private locked = false;

  async acquire(): Promise<() => void> {
    return new Promise((resolve) => {
      const release = () => {
        if (this.queue.length > 0) {
          const next = this.queue.shift();
          if (next) next();
        } else {
          this.locked = false;
        }
      };

      if (this.locked) {
        this.queue.push(() => resolve(release));
      } else {
        this.locked = true;
        resolve(release);
      }
    });
  }
}

export class InMemoryStore implements IInventoryStore {
  private mode: 'atomic' | 'queue' | 'vulnerable' = 'atomic';
  public useMutexInVulnerableMode = false;
  private mutex = new Mutex();

  // State
  private startTime: Date;
  private endTime: Date;
  private totalStock = 0;
  private stockLeft = 0;

  // Trackers
  private purchasedUsers = new Set<string>();
  private purchaseResults = new Map<string, PurchaseResult>();
  private queue: { username: string; orderId: string }[] = [];
  private isProcessingQueue = false;
  private orderIdCounter = 0;

  constructor(stock = 100, startOffsetSec = -10, durationSec = 300) {
    const now = new Date();
    this.startTime = new Date(now.getTime() + startOffsetSec * 1000);
    this.endTime = new Date(this.startTime.getTime() + durationSec * 1000);
    this.totalStock = stock;
    this.stockLeft = stock;
  }

  setMode(mode: 'atomic' | 'queue' | 'vulnerable'): void {
    this.mode = mode;
  }

  getMode(): 'atomic' | 'queue' | 'vulnerable' {
    return this.mode;
  }

  async resetStore(stock: number, startTime: Date, endTime: Date): Promise<void> {
    this.totalStock = stock;
    this.stockLeft = stock;
    this.startTime = startTime;
    this.endTime = endTime;
    this.purchasedUsers.clear();
    this.purchaseResults.clear();
    this.queue = [];
    this.isProcessingQueue = false;
    this.orderIdCounter = 0;
  }

  async getSaleStatus(): Promise<SaleStatus> {
    const now = new Date();
    let status: 'UPCOMING' | 'ACTIVE' | 'ENDED' = 'ACTIVE';

    if (now < this.startTime) {
      status = 'UPCOMING';
    } else if (now > this.endTime) {
      status = 'ENDED';
    } else if (this.stockLeft <= 0) {
      status = 'ENDED'; // Out of stock essentially ends the sale functionality
    }

    return {
      status,
      startTime: this.startTime,
      endTime: this.endTime,
      totalStock: this.totalStock,
      stockLeft: this.stockLeft,
    };
  }

  async getPurchaseStatus(username: string): Promise<PurchaseResult> {
    const normalizedUser = username.trim().toLowerCase();
    
    // Check if we have a direct result
    const result = this.purchaseResults.get(normalizedUser);
    if (result) {
      return result;
    }

    // If queue mode and user is in the queue, return PENDING
    if (this.mode === 'queue') {
      const inQueue = this.queue.some(q => q.username === normalizedUser);
      if (inQueue) {
        return { status: 'PENDING', message: 'Your order is in the queue' };
      }
    }

    return { status: 'FAILED', message: 'No purchase request found for this user' };
  }

  async attemptPurchase(username: string): Promise<PurchaseResult> {
    const normalizedUser = username.trim().toLowerCase();
    if (!normalizedUser) {
      return { status: 'FAILED', message: 'Invalid username' };
    }

    // Perform immediate check on phase
    const status = await this.getSaleStatus();
    if (status.status === 'UPCOMING') {
      return { status: 'FAILED', message: 'Flash sale has not started yet' };
    }
    if (status.status === 'ENDED') {
      return { status: 'FAILED', message: 'Flash sale has ended or is sold out' };
    }

    if (this.mode === 'atomic') {
      return this.attemptPurchaseAtomic(normalizedUser);
    } else if (this.mode === 'queue') {
      return this.attemptPurchaseQueue(normalizedUser);
    } else {
      // vulnerable mode
      if (this.useMutexInVulnerableMode) {
        const release = await this.mutex.acquire();
        try {
          return await this.attemptPurchaseVulnerable(normalizedUser);
        } finally {
          release();
        }
      } else {
        return this.attemptPurchaseVulnerable(normalizedUser);
      }
    }
  }

  // --- 1. ATOMIC SYNC MODE ---
  private attemptPurchaseAtomic(username: string): PurchaseResult {
    // Check if user already purchased (synchronous check)
    if (this.purchasedUsers.has(username)) {
      const result: PurchaseResult = { status: 'FAILED', message: 'You have already purchased an item' };
      this.purchaseResults.set(username, result);
      return result;
    }

    // Check stock (synchronous check)
    if (this.stockLeft <= 0) {
      const result: PurchaseResult = { status: 'FAILED', message: 'Product sold out' };
      this.purchaseResults.set(username, result);
      return result;
    }

    // Atomic update
    this.stockLeft--;
    this.purchasedUsers.add(username);
    
    this.orderIdCounter++;
    const orderId = `ORD-${Date.now()}-${this.orderIdCounter.toString().padStart(4, '0')}`;
    const result: PurchaseResult = {
      status: 'SUCCESS',
      message: 'Successfully secured an item!',
      orderId,
    };
    this.purchaseResults.set(username, result);
    return result;
  }

  // --- 2. ASYNC QUEUE MODE ---
  private attemptPurchaseQueue(username: string): PurchaseResult {
    // Check if user already processed or queued
    if (this.purchasedUsers.has(username)) {
      return { status: 'FAILED', message: 'You have already purchased an item' };
    }
    const alreadyQueued = this.queue.some(q => q.username === username);
    if (alreadyQueued) {
      return { status: 'PENDING', message: 'Your purchase request is already being processed' };
    }

    // Enqueue
    this.orderIdCounter++;
    const orderId = `ORD-${Date.now()}-${this.orderIdCounter.toString().padStart(4, '0')}`;
    this.queue.push({ username, orderId });

    // Start background processing loop if not already running
    this.triggerQueueProcessor();

    return {
      status: 'PENDING',
      message: 'Purchase request received, processing in queue...',
      orderId,
    };
  }

  private async triggerQueueProcessor() {
    if (this.isProcessingQueue) return;
    this.isProcessingQueue = true;

    // Process in background asynchronously
    setImmediate(async () => {
      while (this.queue.length > 0) {
        const item = this.queue.shift();
        if (!item) continue;

        const { username, orderId } = item;

        // Process item using atomic logic
        if (this.purchasedUsers.has(username)) {
          this.purchaseResults.set(username, {
            status: 'FAILED',
            message: 'You have already purchased an item',
          });
        } else if (this.stockLeft <= 0) {
          this.purchaseResults.set(username, {
            status: 'FAILED',
            message: 'Product sold out',
          });
        } else {
          // Success
          this.stockLeft--;
          this.purchasedUsers.add(username);
          this.purchaseResults.set(username, {
            status: 'SUCCESS',
            message: 'Successfully secured an item!',
            orderId,
          });
        }

        // Simulate some processing overhead (e.g. database write delay)
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
      this.isProcessingQueue = false;
    });
  }

  // --- 3. VULNERABLE SIMULATION MODE ---
  // Demonstrates race conditions by separating the read and write phases with async timeouts
  private async attemptPurchaseVulnerable(username: string): Promise<PurchaseResult> {
    // 1. Simulate reading user history from database with network delay
    await new Promise((resolve) => setTimeout(resolve, 40));
    const alreadyPurchased = this.purchasedUsers.has(username);

    // 2. Simulate reading stock from database with network delay
    await new Promise((resolve) => setTimeout(resolve, 40));
    const currentStock = this.stockLeft;

    if (alreadyPurchased) {
      const result: PurchaseResult = { status: 'FAILED', message: 'Already purchased (Simulated DB)' };
      this.purchaseResults.set(username, result);
      return result;
    }

    if (currentStock <= 0) {
      const result: PurchaseResult = { status: 'FAILED', message: 'Sold out (Simulated DB)' };
      this.purchaseResults.set(username, result);
      return result;
    }

    // 3. Simulate writing order & decrementing stock to database with network delay
    await new Promise((resolve) => setTimeout(resolve, 40));
    this.stockLeft = currentStock - 1;
    this.purchasedUsers.add(username);

    this.orderIdCounter++;
    const orderId = `ORD-${Date.now()}-${this.orderIdCounter.toString().padStart(4, '0')}`;
    const result: PurchaseResult = {
      status: 'SUCCESS',
      message: 'Successfully secured an item! (Simulated DB)',
      orderId,
    };
    this.purchaseResults.set(username, result);
    return result;
  }
}
