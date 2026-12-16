<script lang="ts" module>
	export type ReceiptLayout = "ticket" | "letter";
</script>

<script lang="ts">
	import type { ReceiptHeader } from "$lib/api";
	import type { Sale } from "$lib/api/sales";
	import { formatCOP, formatDateTime, PAYMENT_LABEL, saleNumber, taxSummary, TAX_RATE_LABEL } from "$lib/format";

	let {
		sale,
		company,
		layout = "ticket",
	}: {
		sale: Sale;
		company: ReceiptHeader | null;
		/** ticket: papel térmico de 80 mm. letter: hoja carta, para PDF o impresora normal. */
		layout?: ReceiptLayout;
	} = $props();

	const items = $derived(sale.items ?? []);
	const taxes = $derived(taxSummary(items));
	const number = $derived(saleNumber(sale));
	const customer = $derived(sale.customer ?? null);
	const showTax = $derived(company?.ivaResponsible !== false);
	const discountTotal = $derived(Number(sale.discountTotal ?? 0));
	const isCredit = $derived(sale.paymentMethod === "CREDIT");
	// En fiado, paidAmount es lo que abonó al fiar.
	const downPaid = $derived(isCredit ? Number(sale.paidAmount ?? 0) : 0);
</script>

{#if layout === "ticket"}
	<!-- Se ve como papel (blanco y negro) también en tema oscuro: igual a lo impreso. -->
	<article class="print-receipt grid gap-4 rounded-md bg-white p-3 text-sm text-black tabular-nums">
		{#if company}
			<header class="grid justify-items-center gap-0.5 text-center">
				{#if company.logo}<img src={company.logo} alt="" class="mb-1 max-h-16 max-w-40 object-contain" />{/if}
				<h3 class="text-base font-semibold">{company.name}</h3>
				{#if company.nit}<p class="text-neutral-600">NIT {company.nit}</p>{/if}
				{#if company.address}<p class="text-neutral-600">{company.address}</p>{/if}
				{#if company.phone}<p class="text-neutral-600">Tel. {company.phone}</p>{/if}
			</header>
		{/if}

		<div class="grid gap-0.5">
			<p class="font-semibold whitespace-nowrap">Venta {number}</p>
			<p class="whitespace-nowrap text-neutral-600">{formatDateTime(sale.createdAt)}</p>
			<p class="text-neutral-600">Pago: {PAYMENT_LABEL[sale.paymentMethod]}</p>
			{#if customer}
				<p>
					Cliente: {customer.name}{#if customer.idNumber}<span class="text-neutral-600">{` · CC/NIT ${customer.idNumber}`}</span>{/if}
				</p>
			{/if}
			{#if sale.status === "VOIDED"}
				<p class="font-semibold">VENTA ANULADA</p>
			{/if}
		</div>

		<ul class="grid gap-1.5 border-y border-neutral-300 py-3">
			{#each items as item (item.id)}
				<li class="flex justify-between gap-4">
					<span class="min-w-0">
						{item.product?.name ?? "Producto"}
						<span class="text-neutral-600">× {Number(item.quantity)}</span>
						{#if Number(item.discount ?? 0) > 0}
							<span class="block text-xs text-neutral-600">Descuento −{formatCOP(item.discount ?? 0)}</span>
						{/if}
					</span>
					<span class="whitespace-nowrap">{formatCOP(item.lineTotal)}</span>
				</li>
			{/each}
		</ul>

		<dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
			{#if !showTax}
				<dt class="col-span-2 text-neutral-600">No responsable de IVA</dt>
			{:else}
				{#each taxes as { label, amount } (label)}
					<dt class="text-neutral-600">{label}</dt>
					<dd class="text-right whitespace-nowrap">{formatCOP(amount)}</dd>
				{/each}
			{/if}
			{#if discountTotal > 0}
				<dt class="text-neutral-600">Descuentos</dt>
				<dd class="text-right whitespace-nowrap">−{formatCOP(discountTotal)}</dd>
			{/if}
			<dt class="pt-1 text-base font-semibold">Total</dt>
			<dd class="pt-1 text-right text-2xl font-semibold tracking-tight whitespace-nowrap">{formatCOP(sale.total)}</dd>
			{#if isCredit}
				{#if downPaid > 0}
					<dt class="text-neutral-600">Abonó</dt>
					<dd class="text-right whitespace-nowrap">{formatCOP(downPaid)}</dd>
				{/if}
				<dt class="col-span-2 font-semibold">Venta a crédito: saldo pendiente {formatCOP(Number(sale.total) - downPaid)}</dt>
			{/if}
			{#if sale.paidAmount != null && !isCredit}
				<dt class="text-neutral-600">Recibido</dt>
				<dd class="text-right whitespace-nowrap">{formatCOP(sale.paidAmount)}</dd>
			{/if}
			{#if sale.changeAmount != null && !isCredit}
				<dt class="text-neutral-600">Cambio</dt>
				<dd class="text-right text-lg font-semibold whitespace-nowrap">{formatCOP(sale.changeAmount)}</dd>
			{/if}
		</dl>

		<footer class="grid gap-1 text-center">
			<p class="text-xs text-neutral-600">Comprobante de venta — no es factura electrónica</p>
		</footer>
	</article>
{:else}
	<article class="print-receipt print-letter grid gap-6 rounded-lg border border-neutral-300 bg-white p-8 text-sm text-black tabular-nums">
		<header class="flex flex-wrap items-start justify-between gap-6">
			<div class="grid gap-0.5">
				{#if company?.logo}<img src={company.logo} alt="" class="mb-2 max-h-20 max-w-48 object-contain" />{/if}
				<h3 class="text-xl font-semibold">{company?.name ?? "Comprobante de venta"}</h3>
				{#if company?.nit}<p>NIT {company.nit}</p>{/if}
				{#if company?.address}<p>{company.address}</p>{/if}
				{#if company?.phone}<p>Tel. {company.phone}</p>{/if}
				{#if company && !showTax}<p>No responsable de IVA</p>{/if}
			</div>
			<div class="grid gap-0.5 text-right">
				<p class="text-xs tracking-wide uppercase">Comprobante de venta</p>
				<p class="text-lg font-semibold">N.º {number}</p>
				<p>{formatDateTime(sale.createdAt)}</p>
				{#if sale.status === "VOIDED"}<p class="font-semibold">ANULADA</p>{/if}
			</div>
		</header>

		<section class="grid gap-1 rounded-md border border-neutral-300 px-4 py-3 sm:grid-cols-2">
			<p><span class="text-neutral-600">Cliente:</span> {customer?.name ?? "Consumidor final"}</p>
			{#if customer?.idNumber}<p><span class="text-neutral-600">Cédula / NIT:</span> {customer.idNumber}</p>{/if}
			{#if customer?.phone}<p><span class="text-neutral-600">Teléfono:</span> {customer.phone}</p>{/if}
			{#if customer?.email}<p><span class="text-neutral-600">Correo:</span> {customer.email}</p>{/if}
			<p><span class="text-neutral-600">Pago:</span> {PAYMENT_LABEL[sale.paymentMethod]}</p>
			{#if sale.createdBy}<p><span class="text-neutral-600">Atendió:</span> {sale.createdBy.name}</p>{/if}
		</section>

		<table class="w-full border-collapse">
			<thead>
				<tr class="border-b border-neutral-400 text-left">
					<th class="py-2 font-semibold">Producto</th>
					<th class="py-2 text-right font-semibold">Cant.</th>
					<th class="py-2 text-right font-semibold">Precio</th>
					{#if discountTotal > 0}<th class="py-2 text-right font-semibold">Desc.</th>{/if}
					{#if showTax}<th class="py-2 text-right font-semibold">IVA</th>{/if}
					<th class="py-2 text-right font-semibold">Total</th>
				</tr>
			</thead>
			<tbody>
				{#each items as item (item.id)}
					<tr class="border-b border-neutral-200">
						<td class="py-1.5">
							{item.product?.name ?? "Producto"}
							{#if item.product?.code}<span class="text-neutral-500"> · {item.product.code}</span>{/if}
						</td>
						<td class="py-1.5 text-right">{Number(item.quantity)}</td>
						<td class="py-1.5 text-right">{formatCOP(item.unitPrice)}</td>
						{#if discountTotal > 0}<td class="py-1.5 text-right">{Number(item.discount ?? 0) > 0 ? `−${formatCOP(item.discount ?? 0)}` : "—"}</td>{/if}
						{#if showTax}<td class="py-1.5 text-right whitespace-nowrap">{item.taxRate === 0 ? "Excluido" : TAX_RATE_LABEL[item.taxRate]}</td>{/if}
						<td class="py-1.5 text-right">{formatCOP(item.lineTotal)}</td>
					</tr>
				{/each}
			</tbody>
		</table>

		<dl class="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1">
			{#if showTax}
				{#each taxes as { label, amount } (label)}
					<dt>{label}</dt>
					<dd class="text-right whitespace-nowrap">{formatCOP(amount)}</dd>
				{/each}
			{/if}
			{#if discountTotal > 0}
				<dt>Descuentos</dt>
				<dd class="text-right">−{formatCOP(discountTotal)}</dd>
			{/if}
			<dt class="border-t border-neutral-400 pt-1 text-base font-semibold">Total</dt>
			<dd class="border-t border-neutral-400 pt-1 text-right text-base font-semibold">{formatCOP(sale.total)}</dd>
			{#if isCredit}
				{#if downPaid > 0}
					<dt class="col-span-2 pt-1">Abonó {formatCOP(downPaid)}</dt>
				{/if}
				<dt class="col-span-2 pt-1 font-semibold">Venta a crédito: saldo pendiente {formatCOP(Number(sale.total) - downPaid)}</dt>
			{/if}
		</dl>

		<footer class="text-center text-xs text-neutral-600">Comprobante de venta — no es factura electrónica</footer>
	</article>
{/if}
