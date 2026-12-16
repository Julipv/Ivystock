import { invoke, isTauri } from "@tauri-apps/api/core";
import { jsPDF } from "jspdf";
import type { ReceiptHeader } from "$lib/api";
import type { Sale } from "$lib/api/sales";
import { formatCOP, formatDateTime, PAYMENT_LABEL, saleNumber, taxSummary, TAX_RATE_LABEL } from "$lib/format";

export type PdfLayout = "ticket" | "letter";

// Las fuentes base del PDF solo traen Latin-1: el signo menos tipográfico (U+2212) no existe ahí.
const money = (value: number | string) => formatCOP(value).replace("−", "-");

export const receiptFileName = (sale: Sale) => `Comprobante-${saleNumber(sale).replace(/[\\/:*?"<>|\s]+/g, "-")}.pdf`;

// Dibuja el comprobante igual que la vista previa (Receipt.svelte) y devuelve dónde terminó.
function draw(doc: jsPDF, sale: Sale, company: ReceiptHeader | null, layout: PdfLayout): number {
  const ticket = layout === "ticket";
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const m = ticket ? 4 : 18;
  const inner = W - 2 * m;
  const items = sale.items ?? [];
  const customer = sale.customer ?? null;
  const showTax = company?.ivaResponsible !== false;
  const discountTotal = Number(sale.discountTotal ?? 0);
  const isCredit = sale.paymentMethod === "CREDIT";
  let y = m;

  const font = (pt: number, bold = false, gray = false) => {
    doc.setFontSize(pt);
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setTextColor(gray ? 85 : 0);
  };
  const lineHeight = () => doc.getFontSize() * 0.3528 * 1.3; // pt → mm
  const room = (needed: number) => {
    if (y + needed <= H - m) return;
    doc.addPage();
    y = m;
  };
  const put = (text: string, x: number, align: "left" | "center" | "right" = "left") =>
    doc.text(text, x, y, { align, baseline: "top" });
  // Texto que ocupa todo el ancho, con salto de línea si no cabe.
  const para = (text: string, align: "left" | "center" = "left", width = inner, x0 = m) => {
    for (const part of doc.splitTextToSize(text, width) as string[]) {
      room(lineHeight());
      put(part, align === "center" ? x0 + width / 2 : x0, align);
      y += lineHeight();
    }
  };
  // Concepto a la izquierda (puede partirse) y valor a la derecha, en la primera línea.
  const row = (label: string, value: string, x0 = m, width = inner) => {
    const parts = doc.splitTextToSize(label, width - doc.getTextWidth(value) - 3) as string[];
    room(lineHeight() * parts.length);
    put(value, x0 + width, "right");
    for (const part of parts) {
      put(part, x0);
      y += lineHeight();
    }
  };
  const rule = (x0 = m, width = inner) => {
    doc.setDrawColor(150);
    doc.setLineWidth(0.2);
    doc.line(x0, y, x0 + width, y);
    y += 2;
  };
  const logo = (x: number, align: "left" | "center") => {
    if (!company?.logo) return;
    try {
      const props = doc.getImageProperties(company.logo);
      const h = Math.min(ticket ? 14 : 18, ((ticket ? 40 : 50) * props.height) / props.width);
      const w = (h * props.width) / props.height;
      doc.addImage(company.logo, props.fileType, align === "center" ? x - w / 2 : x, y, w, h);
      y += h + 2;
    } catch {
      // Un logo en formato que el PDF no admite (p. ej. SVG) no impide guardar el comprobante.
    }
  };

  if (ticket) {
    if (company) {
      logo(W / 2, "center");
      font(10, true);
      para(company.name, "center");
      font(8, false, true);
      if (company.nit) para(`NIT ${company.nit}`, "center");
      if (company.address) para(company.address, "center");
      if (company.phone) para(`Tel. ${company.phone}`, "center");
      y += 2;
    }
    font(9, true);
    para(`Venta ${saleNumber(sale)}`);
    font(8, false, true);
    para(formatDateTime(sale.createdAt));
    para(`Pago: ${PAYMENT_LABEL[sale.paymentMethod]}`);
    font(8);
    if (customer) para(`Cliente: ${customer.name}${customer.idNumber ? ` · CC/NIT ${customer.idNumber}` : ""}`);
    if (sale.status === "VOIDED") {
      font(9, true);
      para("VENTA ANULADA");
    }
    y += 1;
    rule();
    for (const item of items) {
      font(8);
      row(`${item.product?.name ?? "Producto"} × ${Number(item.quantity)}`, money(item.lineTotal));
      if (Number(item.discount ?? 0) > 0) {
        font(7, false, true);
        para(`Descuento -${money(item.discount ?? 0)}`);
      }
    }
    rule();
  } else {
    const top = y;
    logo(m, "left");
    font(14, true);
    para(company?.name ?? "Comprobante de venta", "left", inner * 0.6);
    font(9);
    if (company?.nit) para(`NIT ${company.nit}`, "left", inner * 0.6);
    if (company?.address) para(company.address, "left", inner * 0.6);
    if (company?.phone) para(`Tel. ${company.phone}`, "left", inner * 0.6);
    if (company && !showTax) para("No responsable de IVA", "left", inner * 0.6);
    const leftEnd = y;
    y = top;
    font(8, false, true);
    put("COMPROBANTE DE VENTA", W - m, "right");
    y += lineHeight();
    font(12, true);
    put(`N.º ${saleNumber(sale)}`, W - m, "right");
    y += lineHeight();
    font(9);
    put(formatDateTime(sale.createdAt), W - m, "right");
    y += lineHeight();
    if (sale.status === "VOIDED") {
      font(9, true);
      put("ANULADA", W - m, "right");
      y += lineHeight();
    }
    y = Math.max(y, leftEnd) + 5;

    font(9);
    const details = [
      `Cliente: ${customer?.name ?? "Consumidor final"}`,
      customer?.idNumber && `Cédula / NIT: ${customer.idNumber}`,
      customer?.phone && `Teléfono: ${customer.phone}`,
      customer?.email && `Correo: ${customer.email}`,
      `Pago: ${PAYMENT_LABEL[sale.paymentMethod]}`,
      sale.createdBy && `Atendió: ${sale.createdBy.name}`,
    ].filter((d): d is string => Boolean(d));
    rule();
    for (const detail of details) para(detail);
    y += 3;

    // Columnas: producto a la izquierda; cantidad, precio, IVA y total alineados a la derecha.
    const cols = { qty: m + inner * 0.56, price: m + inner * 0.72, tax: m + inner * 0.83, total: W - m };
    const header = () => {
      font(9, true);
      put("Producto", m);
      put("Cant.", cols.qty, "right");
      put("Precio", cols.price, "right");
      if (showTax) put("IVA", cols.tax, "right");
      put("Total", cols.total, "right");
      y += lineHeight() + 1;
      rule();
    };
    header();
    for (const item of items) {
      font(9);
      const name = item.product?.code ? `${item.product.name} · ${item.product.code}` : (item.product?.name ?? "Producto");
      const parts = doc.splitTextToSize(name, inner * 0.46) as string[];
      const discount = Number(item.discount ?? 0) > 0;
      if (y + lineHeight() * (parts.length + (discount ? 1 : 0)) > H - m) {
        doc.addPage();
        y = m;
        header();
        font(9);
      }
      put(String(Number(item.quantity)), cols.qty, "right");
      put(money(item.unitPrice), cols.price, "right");
      if (showTax) put(item.taxRate === 0 ? "Excluido" : TAX_RATE_LABEL[item.taxRate], cols.tax, "right");
      put(money(item.lineTotal), cols.total, "right");
      for (const part of parts) {
        put(part, m);
        y += lineHeight();
      }
      if (discount) {
        font(8, false, true);
        put(`Descuento -${money(item.discount ?? 0)}`, m);
        y += lineHeight();
      }
      y += 0.8;
    }
    rule();
    y += 2;
  }

  // Totales: en hoja carta van en un bloque a la derecha.
  const tx = ticket ? m : W - m - 75;
  const tw = ticket ? inner : 75;
  font(ticket ? 8 : 9, false, true);
  if (!showTax) {
    if (ticket) para("No responsable de IVA");
  } else {
    for (const { label, amount } of taxSummary(items)) row(label, money(amount), tx, tw);
  }
  if (discountTotal > 0) row("Descuentos", `-${money(discountTotal)}`, tx, tw);
  y += 1;
  font(ticket ? 11 : 11, true);
  row("Total", money(sale.total), tx, tw);
  if (isCredit) {
    const downPaid = Number(sale.paidAmount ?? 0);
    if (downPaid > 0) {
      font(9, false);
      row("Abonó", money(downPaid), tx, tw);
    }
    font(9, true);
    para(`Venta a crédito: saldo pendiente ${money(Number(sale.total) - downPaid)}`, "left", tw, tx);
  }
  if (ticket && !isCredit) {
    font(8, false, true);
    if (sale.paidAmount != null) row("Recibido", money(sale.paidAmount));
    if (sale.changeAmount != null) {
      font(9, true);
      row("Cambio", money(sale.changeAmount));
    }
  }
  y += 4;
  font(7, false, true);
  para("Comprobante de venta — no es factura electrónica", "center");
  return y;
}

/** PDF del comprobante: tirilla de 80 mm (alto según el contenido) u hoja carta. */
export function receiptPdf(sale: Sale, company: ReceiptHeader | null, layout: PdfLayout): Uint8Array {
  // jsPDF voltea la hoja si el alto queda menor que el ancho: la orientación se fija según el largo.
  const make = (height = 2000) =>
    new jsPDF({
      unit: "mm",
      format: layout === "ticket" ? [80, height] : "letter",
      orientation: layout === "ticket" && height < 80 ? "landscape" : "portrait",
      compress: true,
    });
  let doc = make();
  if (layout === "ticket") {
    // Primero se mide el alto real y luego se dibuja en una tirilla de ese largo.
    const height = draw(doc, sale, company, layout) + 4;
    doc = make(height);
  }
  draw(doc, sale, company, layout);
  doc.setProperties({ title: `Comprobante ${saleNumber(sale)}`, creator: "Ivystock" });
  return new Uint8Array(doc.output("arraybuffer"));
}

/** El PDF en base64, para adjuntarlo en el correo (hoja carta: se lee mejor en pantalla). */
export function receiptPdfBase64(sale: Sale, company: ReceiptHeader | null): string {
  const bytes = receiptPdf(sale, company, "letter");
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Muestra el archivo guardado en el Explorador de Windows. */
export const revealFile = (path: string) => invoke("reveal_file", { path });

/** Pregunta dónde guardar y guarda el PDF. Devuelve la ruta, o null si se canceló. */
export async function saveReceiptPdf(sale: Sale, company: ReceiptHeader | null, layout: PdfLayout): Promise<string | null> {
  const bytes = receiptPdf(sale, company, layout);
  const fileName = receiptFileName(sale);
  if (isTauri()) return invoke<string | null>("save_pdf", { fileName, bytes: Array.from(bytes) });
  // En el navegador (desarrollo) se descarga como cualquier archivo.
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return fileName;
}
