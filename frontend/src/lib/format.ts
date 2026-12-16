import type { AuthUser } from "$lib/api/auth";
import type { MovementType } from "$lib/api/inventory";
import type { ProductUnit, TaxRate } from "$lib/api/products";
import type { PaymentMethod, SaleItem } from "$lib/api/sales";

const cop = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const copShort = new Intl.NumberFormat("es-CO", { notation: "compact", maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium", timeStyle: "short" });
const time = new Intl.DateTimeFormat("es-CO", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const date = new Intl.DateTimeFormat("es-CO", { dateStyle: "medium" });
const weekday = new Intl.DateTimeFormat("es-CO", { weekday: "short", day: "numeric" });

export const LOW_STOCK_THRESHOLD = 5;

export const formatCOP = (value: number | string) => cop.format(Number(value));
export const formatCOPShort = (value: number) => "$" + copShort.format(value);
export const formatDateTime = (value: string) => dateTime.format(new Date(value));
export const formatTime = (value: string) => time.format(new Date(value));
export const formatDate = (value: string) => date.format(new Date(value));
export const formatWeekday = (value: Date) => weekday.format(value);
export const localDay = (value: Date) => value.toLocaleDateString("en-CA");

// Fechas de solo día (AAAA-MM-DD): se leen en hora local para que no se corran un día por la zona horaria.
const parseDay = (value: string) => {
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const formatDay = (value: string) => date.format(parseDay(value));
/** Días desde hoy hasta ese día (negativo si ya pasó). */
export const daysFromToday = (value: string) => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((parseDay(value).getTime() - today.getTime()) / 86_400_000);
};
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** Días antes de la fecha de pago en que se empieza a avisar. */
export const DUE_SOON_DAYS = 3;
/** Aviso de la fecha de pago de un fiado: vencido, vence pronto o fecha lejana. */
export function dueStatus(value: string | null | undefined): { label: string; tone: Tone; rank: number } | null {
  if (!value) return null;
  const days = daysFromToday(value);
  if (days < 0) return { label: `Vencido hace ${plural(-days, "día", "días")}`, tone: "danger", rank: 0 };
  if (days === 0) return { label: "Vence hoy", tone: "danger", rank: 1 };
  if (days === 1) return { label: "Vence mañana", tone: "warning", rank: 2 };
  if (days <= DUE_SOON_DAYS) return { label: `Vence en ${plural(days, "día", "días")}`, tone: "warning", rank: 2 };
  return { label: `Paga el ${formatDay(value)}`, tone: "neutral", rank: 3 };
}
/** "hace 12 días", "hoy", "ayer". */
export const sinceLabel = (value: string) => {
  const days = -daysFromToday(localDay(new Date(value)));
  return days <= 0 ? "hoy" : days === 1 ? "ayer" : `hace ${plural(days, "día", "días")}`;
};

// Los filtros usan dias locales: se envian como instantes para incluir completo el dia "hasta".
export const localDayRange = (from: string, to: string) => ({
  from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
  to: to ? new Date(`${to}T23:59:59.999`).toISOString() : undefined,
});

export const UNIT_LABEL: Record<ProductUnit, string> = {
  UNIT: "und",
  KG: "kg",
  BOX: "caja",
  PACK: "paq",
  BUNDLE: "bulto",
};

export const TAX_RATE_LABEL: Record<TaxRate, string> = {
  0: "Excluido 0 %",
  5: "5 %",
  19: "19 %",
};

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
  CASH: "Efectivo",
  CARD: "Tarjeta",
  TRANSFER: "Transferencia",
  MIXED: "Mixto",
  OTHER: "Otro",
  CREDIT: "Crédito",
};

/** Número que se muestra de una venta: "V-12", o los primeros caracteres del id si es anterior a la numeración. */
export const saleNumber = (sale: { id: string; number?: number | null; numberPrefix?: string | null }) =>
  sale.number != null ? `${sale.numberPrefix ?? "V"}-${sale.number}` : sale.id.slice(0, 8).toUpperCase();

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  PURCHASE: "Compra",
  RETURN: "Devolución",
  LOSS: "Perdida",
  DAMAGE: "Avería",
  ADJUSTMENT_IN: "Entrada por ajuste",
  ADJUSTMENT_OUT: "Salida por ajuste",
  SALE: "Venta",
  ADJUSTMENT: "Ajuste",
};

export const ROLE_LABEL: Record<AuthUser["role"], string> = {
  ADMIN: "Administrador",
  SUPERVISOR: "Supervisor",
  CASHIER: "Cajero",
  BILLETERA: "Billetera",
  WORKER: "Operario",
};

export const SYNC_EVENT_LABEL: Record<string, string> = {
  CREATE: "Creación",
  UPDATE: "Actualización",
  DELETE: "Eliminación",
  SALE: "Venta",
};

export const SYNC_ENTITY_LABEL: Record<string, string> = {
  PRODUCT: "Producto",
  SALE: "Venta",
};

export type Tone = "neutral" | "success" | "warning" | "danger";

export const STATUS_BADGE: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: "Pendiente", tone: "warning" },
  APPROVED: { label: "Aprobado", tone: "success" },
  REJECTED: { label: "Rechazado", tone: "danger" },
  COMPLETED: { label: "Completada", tone: "success" },
  VOIDED: { label: "Anulada", tone: "danger" },
  PARTIAL_RETURN: { label: "Devolución parcial", tone: "warning" },
  PROCESSING: { label: "Procesando", tone: "neutral" },
  FAILED: { label: "Fallida", tone: "danger" },
  ONLINE: { label: "En línea", tone: "success" },
  OFFLINE: { label: "Sin conexión", tone: "danger" },
  PAUSED: { label: "En pausa", tone: "neutral" },
  SENT: { label: "Enviado", tone: "success" },
};

export function taxBreakdown(items: Pick<SaleItem, "taxRate" | "baseAmount" | "taxAmount">[]) {
  const byRate = new Map<TaxRate, { rate: TaxRate; base: number; tax: number }>();
  for (const { taxRate, baseAmount, taxAmount } of items) {
    const row = byRate.get(taxRate) ?? { rate: taxRate, base: 0, tax: 0 };
    row.base += Number(baseAmount);
    row.tax += Number(taxAmount);
    byRate.set(taxRate, row);
  }
  return [...byRate.values()].sort((a, b) => a.rate - b.rate);
}

// Renglones del desglose de IVA del comprobante: lo excluido va como base sin un IVA en $0.
export const taxSummary = (items: Parameters<typeof taxBreakdown>[0]) =>
  taxBreakdown(items).flatMap(({ rate, base, tax }) =>
    rate === 0
      ? [{ label: "Excluido de IVA", amount: base }]
      : [
          { label: `Base gravada ${rate} %`, amount: base },
          { label: `IVA ${rate} %`, amount: tax },
        ],
  );

// Mensaje legible de un error capturado, con texto de respaldo.
export const errorMessage = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);
