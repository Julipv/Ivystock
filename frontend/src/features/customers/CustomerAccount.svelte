<script lang="ts">
	import { onMount } from "svelte";
	import { customersApi, type Customer, type CustomerAccount, type CustomerPayment } from "$lib/api";
	import Button from "$lib/components/ui/Button.svelte";
	import Field from "$lib/components/ui/Field.svelte";
	import Modal from "$lib/components/ui/Modal.svelte";
	import Notice from "$lib/components/ui/Notice.svelte";
	import Badge from "$lib/components/ui/Badge.svelte";
	import { dueStatus, errorMessage, formatCOP, formatDateTime, localDay, PAYMENT_LABEL, saleNumber } from "$lib/format";

	// Estado de cuenta de un cliente que compra fiado: saldo, ventas a crédito y abonos.
	let { customer, onchange, onclose }: { customer: Customer; onchange: (balance: number, paymentDueDate: string | null) => void; onclose: () => void } =
		$props();

	const formId = $props.id();
	const METHODS: CustomerPayment["method"][] = ["CASH", "TRANSFER", "CARD", "OTHER"];

	let open = $state(true);
	let account = $state<CustomerAccount | null>(null);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let amount = $state<number | null>(null);
	let method = $state<CustomerPayment["method"]>("CASH");
	let notes = $state("");
	let saving = $state(false);
	let payError = $state<string | null>(null);
	let dueDay = $state("");
	let savingDue = $state(false);
	let dueError = $state<string | null>(null);
	const savedDue = $derived(account?.customer.paymentDueDate?.slice(0, 10) ?? "");
	const due = $derived(dueStatus(savedDue));

	async function load() {
		try {
			account = await customersApi.account(customer.id);
			dueDay = account.customer.paymentDueDate?.slice(0, 10) ?? "";
			onchange(account.balance, account.customer.paymentDueDate ?? null);
		} catch (err) {
			error = errorMessage(err, "No se pudo cargar la cuenta del cliente");
		}
	}

	onMount(load);

	async function pay(event: SubmitEvent) {
		event.preventDefault();
		if (!amount || amount <= 0) {
			payError = "Ingresa el valor del abono";
			return;
		}
		saving = true;
		payError = null;
		try {
			const payment = await customersApi.pay(customer.id, {
				amount,
				method,
				notes: notes.trim() || undefined,
			});
			notice = `Abono de ${formatCOP(payment.amount)} registrado`;
			amount = null;
			notes = "";
			await load();
		} catch (err) {
			payError = errorMessage(err, "No se pudo registrar el abono");
		} finally {
			saving = false;
		}
	}

	// Fecha acordada para pagar: se puede poner, cambiar o quitar. Se borra sola al pagar todo.
	async function saveDue(day: string | null) {
		if (!account) return;
		savingDue = true;
		dueError = null;
		try {
			const updated = await customersApi.setPaymentDueDate(customer.id, day);
			account.customer = { ...account.customer, paymentDueDate: updated.paymentDueDate ?? null };
			dueDay = day ?? "";
			onchange(account.balance, account.customer.paymentDueDate ?? null);
			notice = day ? "Fecha de pago guardada" : "Se quitó la fecha de pago";
		} catch (err) {
			dueError = errorMessage(err, "No se pudo guardar la fecha de pago");
		} finally {
			savingDue = false;
		}
	}

	const returned = (sale: CustomerAccount["sales"][number]) => sale.returns.reduce((sum, r) => sum + Number(r.total), 0);
</script>

<Modal bind:open title="Cuenta de {customer.name}" size="lg" {onclose}>
	{#if account}
		<div class="grid gap-6">
			<div class="flex flex-wrap items-baseline justify-between gap-4 rounded-lg bg-surface-2 px-5 py-4">
				<span class="text-fg-muted">{account.balance > 0 ? "Debe" : "Saldo"}</span>
				<span class="figure text-3xl font-semibold tabular-nums {account.balance > 0 ? 'text-warning' : ''}">
					{formatCOP(account.balance)}
				</span>
			</div>

			{#if account.balance > 0 || savedDue}
				<form
					class="flex flex-wrap items-end gap-3"
					onsubmit={(event) => {
						event.preventDefault();
						if (dueDay) saveDue(dueDay);
					}}
				>
					<Field label="Fecha de pago acordada (opcional)">
						<input bind:value={dueDay} type="date" min={savedDue && savedDue < localDay(new Date()) ? savedDue : localDay(new Date())} class="input" />
					</Field>
					<Button type="submit" disabled={savingDue || !dueDay || dueDay === savedDue}>Guardar fecha</Button>
					{#if savedDue}
						<Button variant="ghost" disabled={savingDue} onclick={() => saveDue(null)}>Quitar fecha</Button>
					{/if}
					{#if due}
						<span class="flex min-h-11 items-center"><Badge tone={due.tone}>{due.label}</Badge></span>
					{/if}
				</form>
				{#if dueError}<Notice>{dueError}</Notice>{/if}
			{/if}

			{#if notice}
				<Notice tone="success">{notice}</Notice>
			{/if}

			{#if account.balance > 0}
				<form id={formId} onsubmit={pay} class="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
					<Field label="Valor del abono">
						<input
							bind:value={amount}
							type="number"
							min="1"
							max={account.balance}
							step="any"
							inputmode="numeric"
							required
							class="input tabular-nums"
						/>
					</Field>
					<Field label="Medio de pago">
						<select bind:value={method} class="input">
							{#each METHODS as value (value)}
								<option {value}>{PAYMENT_LABEL[value]}</option>
							{/each}
						</select>
					</Field>
					<div class="flex gap-2">
						<Button onclick={() => (amount = account?.balance ?? null)}>Todo</Button>
						<Button type="submit" variant="primary" disabled={saving}>{saving ? "Guardando…" : "Registrar abono"}</Button>
					</div>
					<Field label="Nota (opcional)" class="sm:col-span-3">
						<input bind:value={notes} maxlength="300" class="input" />
					</Field>
					{#if payError}
						<div class="sm:col-span-3"><Notice>{payError}</Notice></div>
					{/if}
				</form>
			{/if}

			<div class="grid gap-6 md:grid-cols-2">
				<section class="grid content-start gap-2">
					<h3 class="font-semibold">Compras a crédito</h3>
					<ul class="divide-y divide-border">
						{#each account.sales as sale (sale.id)}
							{@const back = returned(sale)}
							<li class="flex justify-between gap-4 py-2 tabular-nums">
								<span>
									<span class="font-medium">{saleNumber(sale)}</span>
									<span class="block text-sm text-fg-muted">{formatDateTime(sale.createdAt)}</span>
								</span>
								<span class="text-right">
									{formatCOP(sale.total)}
									{#if back > 0}<span class="block text-sm text-fg-muted">Devuelto −{formatCOP(back)}</span>{/if}
								</span>
							</li>
						{:else}
							<li class="py-2 text-fg-muted">No tiene compras a crédito</li>
						{/each}
					</ul>
				</section>
				<section class="grid content-start gap-2">
					<h3 class="font-semibold">Abonos</h3>
					<ul class="divide-y divide-border">
						{#each account.payments as payment (payment.id)}
							<li class="flex justify-between gap-4 py-2 tabular-nums">
								<span>
									<span class="font-medium">{PAYMENT_LABEL[payment.method]}</span>
									<span class="block text-sm text-fg-muted">{formatDateTime(payment.createdAt)} · {payment.createdBy.name}</span>
									{#if payment.notes}<span class="block text-sm">{payment.notes}</span>{/if}
								</span>
								<span class="text-success">−{formatCOP(payment.amount)}</span>
							</li>
						{:else}
							<li class="py-2 text-fg-muted">Aún no hay abonos</li>
						{/each}
					</ul>
				</section>
			</div>
		</div>
	{:else if error}
		<Notice>{error}</Notice>
	{:else}
		<p role="status" class="py-8 text-center text-fg-muted">Cargando…</p>
	{/if}
	{#snippet footer()}
		<Button variant="ghost" onclick={() => (open = false)}>Cerrar</Button>
	{/snippet}
</Modal>
