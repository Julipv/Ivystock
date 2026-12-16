import type { SyncResult } from "$lib/api/network";

export interface QueuedSale {
  idempotencyKey: string;
  type: "SALE";
  createdAt: string;
  attempts: number;
  lastStatus: "PENDING" | "ERROR" | "CONFLICT";
  lastReason?: string;
  data: {
    userId: string;
    // unitPrice: precio cobrado en la caja; soldAt: hora real de la venta.
    items: { productId: string; quantity: number; unitPrice?: number; discount?: number }[];
    soldAt?: string;
    paymentMethod: string;
    paidAmount?: number;
    downPaymentMethod?: string;
    customerId?: string | null;
  };
}

type Submit = (operations: Pick<QueuedSale, "idempotencyKey" | "type" | "data">[]) => Promise<SyncResult>;

const STORAGE_KEY = "ivystock.offlineQueue";
const MAX_OPERATIONS_PER_CALL = 200;

function read(): QueuedSale[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(sales: QueuedSale[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(sales));
}

function applyResults(sales: QueuedSale[], { results }: SyncResult): QueuedSale[] {
  const byKey = new Map(results.map((r) => [r.idempotencyKey, r]));
  return sales.flatMap((sale) => {
    const result = byKey.get(sale.idempotencyKey);
    if (!result) return [sale];
    if (result.status === "OK") return [];
    if (result.status === "ERROR") {
      return [{ ...sale, lastStatus: "ERROR", lastReason: result.reason, attempts: sale.attempts + 1 }];
    }
    return [{ ...sale, lastStatus: "CONFLICT", lastReason: result.reason }];
  });
}

let inFlight: Promise<boolean> | null = null;

async function sendPending(submit: Submit): Promise<boolean> {
  const toSend = read()
    .filter((sale) => sale.lastStatus !== "CONFLICT")
    .map(({ idempotencyKey, type, data }) => ({ idempotencyKey, type, data }));
  try {
    for (let i = 0; i < toSend.length; i += MAX_OPERATIONS_PER_CALL) {
      const result = await submit(toSend.slice(i, i + MAX_OPERATIONS_PER_CALL));
      write(applyResults(read(), result));
    }
    return true;
  } catch {
    // Master inalcanzable: la cola queda intacta y se reintenta en el proximo ciclo.
    return false;
  }
}

export const offlineQueue = {
  list: read,

  enqueue(data: QueuedSale["data"], idempotencyKey: string = crypto.randomUUID()): QueuedSale {
    const sale: QueuedSale = {
      idempotencyKey,
      type: "SALE",
      createdAt: new Date().toISOString(),
      attempts: 0,
      lastStatus: "PENDING",
      data,
    };
    try {
      write([...read(), sale]);
    } catch {
      throw new Error("No se pudo guardar la venta sin conexión");
    }
    return sale;
  },

  flush(submit: Submit): Promise<boolean> {
    inFlight ??= sendPending(submit).finally(() => (inFlight = null));
    return inFlight;
  },

  retry(idempotencyKey: string) {
    write(
      read().map((sale) =>
        sale.idempotencyKey === idempotencyKey ? { ...sale, lastStatus: "PENDING", lastReason: undefined } : sale,
      ),
    );
  },

  discard(idempotencyKey: string) {
    write(read().filter((sale) => sale.idempotencyKey !== idempotencyKey));
  },
};
