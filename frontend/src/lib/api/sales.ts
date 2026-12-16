import { api, unwrap } from "./client";
import type { TaxRate } from "./products";

export type PaymentMethod = "CASH" | "CARD" | "TRANSFER" | "MIXED" | "OTHER" | "CREDIT";

export interface SaleItemInput {
  productId: string;
  quantity: number;
  /** Descuento de la línea en pesos. */
  discount?: number;
}

export interface CreateSalePayload {
  idempotency_key: string;
  customer_id?: string;
  payment_method: PaymentMethod;
  items: SaleItemInput[];
  /** Efectivo: lo recibido. Fiado: lo que abona al fiar. */
  paid_amount?: number;
  down_payment_method?: "CASH" | "CARD" | "TRANSFER" | "OTHER";
  notes?: string;
}

export interface SaleItem {
  id: string;
  productId: string;
  product?: { name: string; code: string };
  quantity: string | number;
  unitPrice: string | number;
  discount?: string | number;
  taxRate: TaxRate;
  baseAmount: string | number;
  taxAmount: string | number;
  lineTotal: string | number;
}

export interface Sale {
  id: string;
  companyId: string;
  total: string | number;
  subtotal: string | number;
  taxTotal: string | number;
  discountTotal?: string | number;
  number?: number | null;
  numberPrefix?: string | null;
  paidAmount?: string | number | null;
  changeAmount?: string | number | null;
  paymentMethod: PaymentMethod;
  status: "COMPLETED" | "VOIDED";
  createdAt: string;
  customer?: { id: string; name: string; idNumber?: string | null; phone?: string | null; email?: string | null } | null;
  createdBy?: { id: string; name: string; role: string };
  items?: SaleItem[];
  voidedAt: string | null;
  voidReason: string | null;
  _count: { returns: number };
}

export interface ReturnedItem extends SaleItem {
  returnedQuantity: number;
  returnedAmount: number;
  returnedTaxAmount: number;
}

export interface SaleReturn {
  id: string;
  createdAt: string;
  refundMethod: PaymentMethod;
  total: string | number;
  reason: string | null;
  createdBy: { name: string };
  items: { id: string; saleItemId: string; quantity: string | number }[];
}

export interface SaleDetail extends Sale {
  items: ReturnedItem[];
  returns: SaleReturn[];
  voidedBy: { name: string } | null;
}

export interface CreateReturnPayload {
  items: { saleItemId: string; quantity: number }[];
  refundMethod: "CASH" | "ORIGINAL";
  reason?: string;
}

export interface SalePage {
  items: Sale[];
  nextCursor: string | null;
}

export const salesApi = {
  create: async (payload: CreateSalePayload): Promise<Sale> => {
    const res = await api.post("/sales", payload);
    return unwrap<Sale>(res);
  },
  list: async (params: { limit?: number; cursor?: string; from?: string; to?: string } = {}): Promise<SalePage> => {
    const res = await api.get("/sales", { params });
    return unwrap<SalePage>(res);
  },
  get: async (id: string): Promise<SaleDetail> => unwrap<SaleDetail>(await api.get(`/sales/${id}`)),
  void: async (id: string, reason: string): Promise<SaleDetail> =>
    unwrap<SaleDetail>(await api.post(`/sales/${id}/void`, { reason })),
  createReturn: async (id: string, payload: CreateReturnPayload): Promise<SaleReturn> =>
    unwrap<SaleReturn>(await api.post(`/sales/${id}/returns`, payload)),
};
