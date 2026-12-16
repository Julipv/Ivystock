<script lang="ts" module>
	import type { Sale } from "$lib/api/sales";

	// emailTo: correo pedido en el cobro (se envía después, en segundo plano). saveEmail: guardarlo en el cliente.
	export type CheckoutResult =
		| { kind: "sold"; sale: Sale; emailTo?: string; saveEmail?: boolean }
		| { kind: "queued"; emailSkipped?: boolean };
</script>

<script lang="ts">
	import { discountLocalStock } from "$features/offline/catalog";
	import { tick } from "svelte";
	import { ApiError } from "$lib/api/client";
	import type { Customer } from "$lib/api";
	import { salesApi, type CreateSalePayload, type PaymentMethod } from "$lib/api/sales";
	import { UserPlus, X } from "@lucide/svelte";
	import CustomerForm from "$features/customers/CustomerForm.svelte";
	import Button from "$lib/components/ui/Button.svelte";
	import Modal from "$lib/components/ui/Modal.svelte";
	import Notice from "$lib/components/ui/Notice.svelte";
	import { formatCOP, PAYMENT_LABEL, errorMessage } from "$lib/format";
	import { configService } from "$lib/services/config";
	import { authStore } from "$lib/stores/auth.store";
	import { queueStore } from "$features/offline/queue.store";
	import { markSubmitted, quickCashAmounts, rejectSubmit, totals, type Cart } from "./cart";

	let {
		open = $bindable(false),
		cart = $bindable(),
		customers = $bindable(),
		ondone,
		oncashrequired,
		mailEnabled = false,
	}: {
		open: boolean;
		cart: Cart;
		customers: Customer[];
		ondone: (result: CheckoutResult) => void;
		oncashrequired: () => void;
		/** El negocio configuró el correo: se ofrece enviar el comprobante. */
		mailEnabled?: boolean;
	} = $props();

	const METHODS = Object.entries(PAYMENT_LABEL) as Array<[PaymentMethod, string]>;

	const formId = $props.id();
	let method = $state<PaymentMethod>("CASH");
	let paid = $state<number | null>(null);
	let customerId = $state("");
	let customerQuery = $state("");
	let customerFormOpen = $state(false);
	let submitting = $state(false);
	let error = $state<string | null>(null);
	let paidInput = $state<HTMLInputElement>();
	let downPayment = $state<number | null>(null);
	let downMethod = $state<NonNullable<CreateSalePayload["down_payment_method"]>>("CASH");
	const DOWN_METHODS = ["CASH", "TRANSFER", "CARD", "OTHER"] as const;
	let sendEmail = $state(false);
	let emailTo = $state("");

	// Al elegir cliente: si tiene correo, se propone enviarle el comprobante.
	$effect(() => {
		const email = customers.find((c) => c.id === customerId)?.email;
		if (email) {
			emailTo = email;
			sendEmail = true;
		}
	});

	const total = $derived(totals(cart).subtotal);
	const selectedCustomer = $derived(customers.find((c) => c.id === customerId) ?? null);
	const customerMatches = $derived.by(() => {
		const term = customerQuery.trim().toLowerCase();
		if (!term) return [];
		return customers
			.filter((c) => [c.name, c.idNumber, c.phone].some((field) => field?.toLowerCase().includes(term)))
			.slice(0, 5);
	});

	function pickCustomer(customer: Customer) {
		customerId = customer.id;
		customerQuery = "";
	}

	function customerCreated(customer: Customer) {
		customers = [...customers, customer].sort((a, b) => a.name.localeCompare(b.name, "es"));
		pickCustomer(customer);
	}
	const isCash = $derived(method === "CASH");
	const shortfall = $derived(isCash && paid != null ? total - paid : 0);
	const needsCustomer = $derived(method === "CREDIT" && !customerId);
	// Fiado con abono: paga una parte ahora y el resto queda debiendo.
	const isCredit = $derived(method === "CREDIT");
	const down = $derived(isCredit && downPayment && downPayment > 0 ? downPayment : 0);
	const downTooBig = $derived(isCredit && down > 0 && down >= total);

	$effect(() => {
		if (open && isCash) tick().then(() => paidInput?.select());
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const key = cart.idempotencyKey;
		if (submitting || !key || shortfall > 0 || needsCustomer || downTooBig) return;
		cart = markSubmitted(cart);
		submitting = true;
		error = null;
		const items = cart.lines.map(({ productId, quantity, unitPrice, discount }) => ({
			productId,
			quantity,
			unitPrice,
			...(discount ? { discount } : {}),
		}));
		const paidAmount = isCash && paid != null ? paid : down > 0 ? down : undefined;
		const downPaymentMethod = down > 0 ? downMethod : undefined;
		try {
			const sale = await salesApi.create({
				idempotency_key: key,
				payment_method: method,
				customer_id: customerId || undefined,
				paid_amount: paidAmount,
				down_payment_method: downPaymentMethod,
				items,
			});
			const to = sendEmail ? emailTo.trim() : "";
			finish(to ? { kind: "sold", sale, emailTo: to, saveEmail: Boolean(selectedCustomer && !selectedCustomer.email) } : { kind: "sold", sale });
		} catch (err) {
			if (err instanceof ApiError && err.status === 0 && configService.load().nodeRole === "SECONDARY") {
				queueOffline(key, items, paidAmount, downPaymentMethod);
			} else {
				if (err instanceof ApiError && err.status >= 400 && err.status < 500) cart = rejectSubmit(cart);
				if (err instanceof ApiError && err.code === "CASH_SESSION_REQUIRED") {
					open = false;
					oncashrequired();
				} else {
					error = errorMessage(err, "No se pudo registrar la venta");
				}
			}
		} finally {
			submitting = false;
		}
	}

	function queueOffline(
		key: string,
		items: Array<{ productId: string; quantity: number; unitPrice: number; discount?: number }>,
		paidAmount: number | undefined,
		downPaymentMethod: string | undefined,
	) {
		const userId = authStore.current().user?.id;
		if (!userId) {
			error = "Sesión no válida: inicia sesión de nuevo para guardar la venta";
			return;
		}
		try {
			// Misma clave que el intento en línea: si ese intento si llego al servidor, la sincronización no lo duplica.
			queueStore.enqueue(
				{ userId, items, soldAt: new Date().toISOString(), paymentMethod: method, paidAmount, downPaymentMethod, customerId: customerId || null },
				key,
			);
			discountLocalStock(items);
			finish({ kind: "queued", emailSkipped: sendEmail && Boolean(emailTo.trim()) });
		} catch (err) {
			error = errorMessage(err, "No se pudo guardar la venta sin conexión");
		}
	}

	function finish(result: CheckoutResult) {
		method = "CASH";
		paid = null;
		downPayment = null;
		downMethod = "CASH";
		customerId = "";
		customerQuery = "";
		sendEmail = false;
		emailTo = "";
		open = false;
		ondone(result);
	}
</script>

<Modal bind:open title="Cobrar" size="md" onclose={() => (error = null)}>
	<form id={formId} onsubmit={submit} class="grid gap-6">
		<div class="flex items-baseline justify-between gap-4">
			<span class="text-fg-muted">Total a cobrar</span>
			<span class="figure text-3xl font-semibold tracking-tight tabular-nums">{formatCOP(total)}</span>
		</div>

		<fieldset class="grid gap-2">
			<legend class="mb-2 text-sm text-fg-muted">Método de pago</legend>
			<div class="grid grid-cols-3 gap-2">
				{#each METHODS as [value, label] (value)}
					<label
						class="flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-2 text-sm font-medium transition-colors duration-100 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus {method ===
						value
							? 'border-accent bg-surface-2 text-fg'
							: 'border-border text-fg-muted hover:bg-surface-2 hover:text-fg'}"
					>
						<input type="radio" name="method" {value} bind:group={method} class="sr-only" />
						{label}
					</label>
				{/each}
			</div>
		</fieldset>

		{#if isCash}
			<div class="grid gap-3">
				<label for="{formId}-paid" class="text-sm text-fg-muted">Recibido (vacío = pago exacto)</label>
				<input
					bind:this={paidInput}
					bind:value={paid}
					id="{formId}-paid"
					type="number"
					min="0"
					step="any"
					inputmode="numeric"
					aria-describedby="{formId}-change"
					class="min-h-12 rounded-lg border border-border bg-bg px-4 text-xl tabular-nums"
				/>
				<div class="flex flex-wrap gap-2" role="group" aria-label="Montos rapidos">
					{#each quickCashAmounts(total) as amount, i (amount)}
						<Button class="tabular-nums" onclick={() => (paid = amount)}>
							{i === 0 ? "Exacto" : formatCOP(amount)}
						</Button>
					{/each}
				</div>
				<p id="{formId}-change" class="flex items-baseline justify-between gap-4" aria-live="polite">
					{#if shortfall > 0}
						<span class="text-danger">Faltan</span>
						<span class="text-xl font-semibold text-danger tabular-nums">{formatCOP(shortfall)}</span>
					{:else}
						<span class="text-fg-muted">Cambio</span>
						<span class="text-xl font-semibold tabular-nums">{formatCOP(Math.max(0, -shortfall))}</span>
					{/if}
				</p>
			</div>
		{/if}

		{#if isCredit}
			<div class="grid gap-3">
				<div class="grid gap-3 sm:grid-cols-2">
					<label class="grid gap-1.5">
						<span class="text-sm text-fg-muted">Abona ahora (opcional)</span>
						<input
							bind:value={downPayment}
							type="number"
							min="0"
							max={total}
							step="any"
							inputmode="numeric"
							class="min-h-11 rounded-lg border border-border bg-bg px-3 text-base tabular-nums text-fg"
						/>
					</label>
					{#if down > 0}
						<label class="grid gap-1.5">
							<span class="text-sm text-fg-muted">Medio del abono</span>
							<select bind:value={downMethod} class="min-h-11 rounded-lg border border-border bg-bg px-3 text-base text-fg">
								{#each DOWN_METHODS as value (value)}
									<option {value}>{PAYMENT_LABEL[value]}</option>
								{/each}
							</select>
						</label>
					{/if}
				</div>
				<p class="flex items-baseline justify-between gap-4" aria-live="polite">
					{#if downTooBig}
						<span class="text-danger">Si paga todo, cobra con otro medio en vez de fiar</span>
					{:else}
						<span class="text-fg-muted">Queda debiendo</span>
						<span class="text-xl font-semibold text-warning tabular-nums">{formatCOP(total - down)}</span>
					{/if}
				</p>
			</div>
		{/if}

		<div class="grid gap-1.5">
			<span id="{formId}-customer" class="text-sm {needsCustomer ? 'font-medium text-warning' : 'text-fg-muted'}">
				{method === "CREDIT" ? "Cliente que queda debiendo (obligatorio)" : "Cliente (opcional, sale en el comprobante)"}
			</span>
			{#if selectedCustomer}
				<div class="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-accent bg-surface-2 px-3">
					<span class="min-w-0 truncate">
						<span class="font-medium">{selectedCustomer.name}</span>
						{#if selectedCustomer.idNumber}<span class="text-sm text-fg-muted"> · {selectedCustomer.idNumber}</span>{/if}
					</span>
					<Button variant="ghost" iconOnly aria-label="Quitar cliente" onclick={() => (customerId = "")}>
						<X size={18} aria-hidden="true" />
					</Button>
				</div>
			{:else}
				<div class="flex gap-2">
					<input
						bind:value={customerQuery}
						type="search"
						placeholder="Buscar por nombre, documento o teléfono"
						aria-labelledby="{formId}-customer"
						class="min-h-11 min-w-0 flex-1 rounded-lg border border-border bg-bg px-3 text-base text-fg"
						onkeydown={(e) => {
							// Enter aquí elige cliente; nunca cobra por accidente.
							if (e.key !== "Enter") return;
							e.preventDefault();
							if (customerMatches.length > 0) pickCustomer(customerMatches[0]);
						}}
					/>
					<Button onclick={() => (customerFormOpen = true)}>
						<UserPlus size={18} aria-hidden="true" />
						Nuevo
					</Button>
				</div>
				{#if customerQuery.trim()}
					<ul class="grid gap-1" aria-label="Clientes encontrados">
						{#each customerMatches as customer (customer.id)}
							<li>
								<button
									type="button"
									class="flex min-h-10 w-full items-center justify-between gap-3 rounded-lg px-3 text-left hover:bg-surface-2"
									onclick={() => pickCustomer(customer)}
								>
									<span class="font-medium">{customer.name}</span>
									<span class="text-sm text-fg-muted">{customer.idNumber ?? customer.phone ?? ""}</span>
								</button>
							</li>
						{:else}
							<li class="px-3 py-2 text-sm text-fg-muted">
								No hay clientes con "{customerQuery.trim()}". Usa <b>Nuevo</b> para agregarlo.
							</li>
						{/each}
					</ul>
				{/if}
			{/if}
		</div>

		{#if mailEnabled}
			<div class="grid gap-2">
				<label class="flex items-center gap-3">
					<input bind:checked={sendEmail} type="checkbox" class="size-4" />
					<span class="font-medium">Enviar comprobante por correo</span>
				</label>
				{#if sendEmail}
					<input
						bind:value={emailTo}
						type="email"
						required
						placeholder="correo@ejemplo.com"
						aria-label="Correo para el comprobante"
						autocomplete="email"
						class="min-h-11 rounded-lg border border-border bg-bg px-3 text-base text-fg"
					/>
					{#if selectedCustomer && !selectedCustomer.email && emailTo.trim()}
						<p class="text-xs text-fg-muted">Se guardará en el cliente {selectedCustomer.name}.</p>
					{/if}
				{/if}
			</div>
		{/if}

		{#if error}
			<Notice>{error}</Notice>
		{/if}
	</form>

	{#snippet footer()}
		<Button variant="ghost" onclick={() => (open = false)}>Cancelar</Button>
		<Button type="submit" form={formId} variant="primary" class="min-w-40" disabled={submitting || shortfall > 0 || needsCustomer || downTooBig}>
			{submitting ? "Registrando…" : isCredit ? `Fiar ${formatCOP(total - down)}` : `Cobrar ${formatCOP(total)}`}
		</Button>
	{/snippet}
</Modal>

<CustomerForm bind:open={customerFormOpen} initialName={customerQuery} onsaved={customerCreated} />
