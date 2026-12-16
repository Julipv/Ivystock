<script lang="ts">
	import { onMount } from "svelte";
	import { resolve } from "$app/paths";
	import { customersApi, type Customer, type Debtor } from "$lib/api";
	import { reportsApi, type InventorySummary, type LowStockItem, type SalesByDayPoint } from "$lib/api/reports";
	import ListState from "$lib/components/ui/ListState.svelte";
	import BackupNotice from "$lib/components/BackupNotice.svelte";
	import Panel from "$lib/components/ui/Panel.svelte";
	import Badge from "$lib/components/ui/Badge.svelte";
	import CustomerAccount from "$features/customers/CustomerAccount.svelte";
	import { ArrowLeftRight, Receipt, ShoppingCart } from "@lucide/svelte";
	import { ADMIN_ROLES, hasRole } from "$lib/components/layout/nav";
	import { dueStatus, formatCOP, formatCOPShort, formatDate, formatWeekday, localDay, sinceLabel, LOW_STOCK_THRESHOLD, UNIT_LABEL, errorMessage } from "$lib/format";
	import { authStore } from "$lib/stores/auth.store";
	import { companyStore } from "$lib/stores/company.store";

	const QUICK = [
		{ href: "/pos" as const, label: "Vender", icon: ShoppingCart },
		{ href: "/inventory" as const, label: "Mover stock", icon: ArrowLeftRight },
		{ href: "/sales" as const, label: "Ver ventas", icon: Receipt },
	];

	let summary = $state<InventorySummary | null>(null);
	let lowStock = $state<LowStockItem[]>([]);
	let salesByDay = $state<SalesByDayPoint[]>([]);
	let debtors = $state<Debtor[]>([]);
	let viewing = $state<Customer | null>(null);
	let loading = $state(true);
	let error = $state<string | null>(null);

	const stats = $derived([
		{ label: "Valor del inventario", value: formatCOP(summary?.totalValue ?? 0), danger: false },
		{ label: "Productos activos", value: String(summary?.totalSkus ?? 0), danger: false },
		{ label: "Sin existencias", value: String(summary?.outOfStock ?? 0), danger: Boolean(summary?.outOfStock) },
	]);

	// El reporte omite los dias sin ventas: la semana se arma completa con ceros.
	const week = $derived.by(() => {
		const byDay = new Map(salesByDay.map((p) => [p.day, p]));
		return Array.from({ length: 7 }, (_, i) => {
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local scratch date, not reactive state
			const date = new Date();
			date.setDate(date.getDate() - 6 + i);
			const point = byDay.get(localDay(date));
			return { label: formatWeekday(date), total: point?.net ?? 0, count: point?.count ?? 0 };
		});
	});
	const today = $derived(week[6]);

	// Fiados: primero los vencidos y los que vencen pronto; luego los que deben hace más tiempo.
	const owing = $derived(
		debtors
			.map((d) => ({ ...d, due: dueStatus(d.paymentDueDate) }))
			.sort((a, b) => (a.due?.rank ?? 4) - (b.due?.rank ?? 4) || (a.since ?? "").localeCompare(b.since ?? "")),
	);
	const owedTotal = $derived(debtors.reduce((sum, d) => sum + d.balance, 0));
	const overdue = $derived(owing.filter((d) => d.due?.rank === 0).length);
	const DEBTORS_SHOWN = 8;

	async function loadDebtors() {
		debtors = await customersApi.debtors();
	}

	function closeAccount() {
		viewing = null;
		loadDebtors().catch(() => {});
	}
	const weekMax = $derived(Math.max(1, ...week.map((d) => d.total)));

	async function load() {
		loading = true;
		error = null;
		try {
			[summary, lowStock, salesByDay] = await Promise.all([
				reportsApi.inventorySummary(),
				reportsApi.lowStock(LOW_STOCK_THRESHOLD),
				reportsApi.salesByDay(),
				loadDebtors(),
				hasRole(ADMIN_ROLES, $authStore.user?.role) && companyStore.load(),
			]);
		} catch (err) {
			error = errorMessage(err, "No se pudieron cargar las métricas");
		} finally {
			loading = false;
		}
	}

	onMount(load);
</script>

<div class="mx-auto grid max-w-6xl gap-4">
	<BackupNotice />
	<ListState {loading} {error} onretry={load} empty={false} emptyText="">
		<div class="grid gap-4 lg:grid-cols-6">
			<section class="slab hero relative overflow-hidden p-7 lg:col-span-3 lg:row-span-2" aria-label="Ventas de hoy">
				<p class="text-fg-muted">Hoy vendiste{$companyStore.current ? ` en ${$companyStore.current.name}` : ""}</p>
				<p class="figure mt-3 text-6xl font-semibold">{formatCOP(today.total)}</p>
				<p class="mt-2 text-fg-muted tabular-nums">{today.count} {today.count === 1 ? "venta" : "ventas"} hasta ahora</p>
			</section>
			<nav class="grid grid-cols-3 gap-3 lg:col-span-3" aria-label="Accesos rápidos">
				{#each QUICK as q (q.href)}
					<a href={resolve(q.href)} class="slab quick grid content-between gap-6 p-5">
						<span class="grid size-11 place-items-center rounded-full bg-accent text-accent-contrast"><q.icon size={20} aria-hidden="true" /></span>
						<span class="font-display text-lg font-semibold">{q.label}</span>
					</a>
				{/each}
			</nav>
			<dl class="contents">
				{#each stats as st (st.label)}
					<div class="slab grid content-between gap-3 p-5">
						<dt class="text-sm text-fg-muted">{st.label}</dt>
						<dd class="figure truncate text-xl font-semibold {st.danger ? 'text-danger' : ''}">{st.value}</dd>
					</div>
				{/each}
			</dl>
		</div>

		<div class="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
			<Panel title="Ventas de la semana">
				<ol class="grid h-56 grid-cols-7 items-end gap-3">
					{#each week as day, i (day.label)}
						<li class="flex h-full flex-col justify-end gap-2 text-center">
							<span class="sr-only">{day.label}: {formatCOP(day.total)}, {day.count} ventas</span>
							<span class="text-xs text-fg-muted tabular-nums" aria-hidden="true">
								{day.total > 0 ? formatCOPShort(day.total) : ""}
							</span>
							<span
								class="rounded-t-md {i === 6 ? 'bg-accent' : 'bg-[color-mix(in_srgb,var(--accent)_40%,var(--surface-2))]'}"
								style="height: {Math.max(2, (day.total / weekMax) * 100)}%"
								aria-hidden="true"
							></span>
							<span class="text-xs capitalize {i === 6 ? 'font-medium text-fg' : 'text-fg-muted'}" aria-hidden="true">
								{day.label}
							</span>
						</li>
					{/each}
				</ol>
			</Panel>

			<Panel title="Pocas existencias" description="En o por debajo del mínimo de cada producto (o {LOW_STOCK_THRESHOLD} si no tiene)">
				{#snippet actions()}
					<a href={resolve("/inventory")} class="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-accent hover:bg-surface-2">
						Ver inventario
					</a>
				{/snippet}
				{#if lowStock.length === 0}
					<p class="py-8 text-center text-fg-muted">Todos los productos tienen existencias suficientes</p>
				{:else}
					<ul class="-my-2 divide-y divide-border">
						{#each lowStock.slice(0, 8) as item (item.id)}
							<li class="flex items-baseline justify-between gap-4 py-2.5">
								<span class="min-w-0">
									<span class="block truncate font-medium">{item.name}</span>
									<span class="text-xs text-fg-muted">{item.code}</span>
								</span>
								<span class="shrink-0 tabular-nums {item.quantity <= 0 ? 'font-medium text-danger' : ''}">
									{item.quantity <= 0 ? "Sin stock" : `${item.quantity} ${UNIT_LABEL[item.unit]}`}
								</span>
							</li>
						{/each}
					</ul>
				{/if}
			</Panel>
		</div>

		<Panel
			title="Fiados pendientes"
			description={debtors.length === 0
				? "Clientes que deben por compras a crédito"
				: `${debtors.length} ${debtors.length === 1 ? "cliente debe" : "clientes deben"} ${formatCOP(owedTotal)}${overdue ? ` · ${overdue} ${overdue === 1 ? "vencido" : "vencidos"}` : ""}`}
		>
			{#snippet actions()}
				<a href={resolve("/customers")} class="flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-accent hover:bg-surface-2">
					Ver clientes
				</a>
			{/snippet}
			{#if owing.length === 0}
				<p class="py-8 text-center text-fg-muted">Nadie debe por ahora</p>
			{:else}
				<ul class="-my-2 divide-y divide-border">
					{#each owing.slice(0, DEBTORS_SHOWN) as debtor (debtor.id)}
						<li>
							<button
								type="button"
								onclick={() => (viewing = { id: debtor.id, name: debtor.name, phone: debtor.phone, paymentDueDate: debtor.paymentDueDate } as Customer)}
								class="grid w-full gap-x-4 gap-y-1 rounded-lg px-2 py-2.5 text-left hover:bg-surface-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center"
							>
								<span class="min-w-0">
									<span class="block truncate font-medium">{debtor.name}</span>
									<span class="text-xs text-fg-muted">
										{#if debtor.since}Debe desde el {formatDate(debtor.since)} ({sinceLabel(debtor.since)}){/if}
										{#if debtor.lastPaymentAt} · último abono {sinceLabel(debtor.lastPaymentAt)}{/if}
									</span>
								</span>
								<span>
									{#if debtor.due}
										<Badge tone={debtor.due.tone}>{debtor.due.label}</Badge>
									{:else}
										<span class="text-xs text-fg-muted">Sin fecha de pago</span>
									{/if}
								</span>
								<span class="figure font-semibold tabular-nums text-warning sm:text-right">{formatCOP(debtor.balance)}</span>
							</button>
						</li>
					{/each}
				</ul>
				{#if owing.length > DEBTORS_SHOWN}
					<p class="pt-4 text-sm text-fg-muted">Y {owing.length - DEBTORS_SHOWN} más en Clientes (filtro "Solo los que deben").</p>
				{/if}
			{/if}
		</Panel>
	</ListState>
</div>

{#if viewing}
	<CustomerAccount customer={viewing} onchange={() => {}} onclose={closeAccount} />
{/if}

<style>
	/* La aurora entra también en el bloque protagonista. */
	.hero::before {
		content: "";
		position: absolute;
		inset: auto -20% -60% 30%;
		height: 120%;
		z-index: -1;
		background: radial-gradient(closest-side, color-mix(in srgb, var(--accent) 35%, transparent), transparent);
		filter: blur(40px);
	}
	.hero {
		isolation: isolate;
	}
	.quick {
		transition:
			transform 200ms cubic-bezier(0.22, 1, 0.36, 1),
			border-color 200ms ease-out;
	}
	.quick:hover {
		transform: translateY(-2px);
		border-color: var(--accent);
	}
</style>
