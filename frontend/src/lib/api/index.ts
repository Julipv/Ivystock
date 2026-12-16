import { normalizeApiUrl } from "$lib/services/config";
import { api, unwrap } from "./client";
import { customersApi, providersApi } from "./company";

export { customersApi, providersApi };
export type { Customer, CustomerAccount, CustomerInput, CustomerPayment, Debtor, Provider, ProviderInput } from "./company";

export interface ReceiptHeader {
  name: string;
  nit: string | null;
  address: string | null;
  phone: string | null;
  ivaResponsible: boolean;
  /** Logo como data URL; null si la empresa no ha subido uno. */
  logo?: string | null;
}

export interface Company extends ReceiptHeader {
  id: string;
  salePrefix: string;
  requireMovementApproval: boolean;
  createdAt: string;
}

export type CompanyInput = Pick<Company, "name"> &
  Partial<Record<"nit" | "address" | "phone" | "salePrefix", string>> &
  Partial<Record<"logo", string | null>> &
  Partial<Pick<Company, "ivaResponsible" | "requireMovementApproval">>;

export const companiesApi = {
  get: async (): Promise<Company> => {
    const res = await api.get("/companies/me");
    return unwrap<Company>(res);
  },
  receiptHeader: async (): Promise<ReceiptHeader> => {
    const res = await api.get("/companies/me/receipt");
    return unwrap<ReceiptHeader>(res);
  },
  // Solo oculta IVA en pantalla: si falla la consulta se asume responsable en vez de bloquear la página.
  ivaResponsible: (): Promise<boolean> =>
    companiesApi.receiptHeader().then(
      (company) => company.ivaResponsible,
      () => true,
    ),
  policy: async (): Promise<{ requireMovementApproval: boolean }> => {
    const res = await api.get("/companies/me/policy");
    return unwrap<{ requireMovementApproval: boolean }>(res);
  },
  update: async (data: CompanyInput): Promise<Company> => {
    const res = await api.patch("/companies/me", data);
    return unwrap<Company>(res);
  },
};

export interface HealthResponse {
  status: string;
  database: string;
}

export const healthApi = {
  check: async (baseURL?: string): Promise<HealthResponse> => {
    const res = await api.get("/health", { baseURL, timeout: 5000 });
    return res.data;
  },
};

// Una dirección solo se guarda si el servidor responde: devuelve la URL normalizada o falla con el motivo.
export async function reachServer(rawUrl: string): Promise<string> {
  const url = normalizeApiUrl(rawUrl);
  if (!url) throw new Error("Ingresa la dirección del servidor");
  try {
    await healthApi.check(url);
  } catch {
    throw new Error(`No se puede conectar con el servidor en ${url}`);
  }
  return url;
}
