export interface SaleStatus {
  status: 'UPCOMING' | 'ACTIVE' | 'ENDED';
  startTime: Date;
  endTime: Date;
  totalStock: number;
  stockLeft: number;
}

export type PurchaseStatus = 'PENDING' | 'SUCCESS' | 'FAILED';

export interface PurchaseResult {
  status: PurchaseStatus;
  message: string;
  orderId?: string;
}

export interface IInventoryStore {
  getSaleStatus(): Promise<SaleStatus>;
  attemptPurchase(username: string): Promise<PurchaseResult>;
  getPurchaseStatus(username: string): Promise<PurchaseResult>;
  resetStore(stock: number, startTime: Date, endTime: Date): Promise<void>;
  setMode(mode: 'atomic' | 'queue' | 'vulnerable'): void;
}
