<script lang="ts">
	import { onMount } from "svelte";
	import { Plus } from "@lucide/svelte";
	import { customersApi, type Customer } from "$lib/api";
	import Button from "$lib/components/ui/Button.svelte";
	import ConfirmDialog from "$lib/components/ui/ConfirmDialog.svelte";
	import Notice from "$lib/components/ui/Notice.svelte";
	import SearchInput from "$lib/components/ui/SearchInput.svelte";
	import Table from "$lib/components/ui/Table.svelte";
	import { hasRole, MANAGER_ROLES } from "$lib/components/layout/nav";
	import Badge from "$lib/components/ui/Badge.svelte";
	import { dueStatus, errorMessage, formatCOP } from "$lib/format";
	import { authStore } from "$lib/stores/auth.store";
	import CustomerAccount from "$features/customers/CustomerAccount.svelte";
	import CustomerForm from "$features/customers/CustomerForm.svelte";

	let customers = $state<Customer[]>([]);
	let loading = $state(true);
	let error = $state<string | null>(null);
	let notice = $state<string | null>(null);
	let search = $state("");

	let formOpen = $state(false);
	let editing = $state<Customer | null>(null);
	let removing = $state<Customer | null>(null);
	let viewing = $state<Customer | null>(null);
	let onlyDebtors = $state(false);
	const totalOwed = $derived(customers.reduce((sum, c) => sum + Math.max(0, c.balance ?? 0), 0));

	const canDelete = $derived(hasRole(MANAGER_ROLES, $authStore.user?.role));
	const filtered = $derived.by(() => {
		const term = search.trim().toLowerCase();
		const pool = onlyDebtors ? customers.filter((c) => (c.balance ?? 0) > 0) : customers;
		if (!term) return pool;
		return pool.filter((c) => [c.name, c.idNumber, c.phone, c.email].some((field) => field?.toLowerCase().includes(term)));
	});

	async function load() {
		loading = true;
		error = null;
		try {
			customers = await customersApi.list();
		} catch (err) {
			error = errorMessage(err, "No se pudieron cargar los clientes");
		} finally {
			loading = false;
		}
	}

	onMount(load);

	function openForm(customer: Customer | null) {
		editing = customer;
		formOpen = true;
	}

	function saved(customer: Customer) {
		const previous = customers.find((c) => c.id === customer.id);
		const next = { ...customer, _count: previous?._count ?? { sales: 0 }, balance: previous?.balance ?? 0 };
		customers = (previous ? customers.map((c) => (c.id === customer.id ? next : c)) : [...customers, next]).sort((a, b) =>
			a.name.localeCompare(b.name, "es"),
		);
		notice = previous ? `Se actualizaron los datos de ${customer.name}` : `${customer.name} quedó registrado como cliente`;
	}

	async function remove(customer: Customer) {
		await customersApi.remove(customer.id);
		customers = customers.filter((c) => c.id !== customer.id);
		notice = `${customer.name} fue eliminado`;
	}
</script>

<div class="flex h-full min-h-0 flex-col gap-4">
	<div class="flex flex-wrap items-center justify-between gap-3">
		<SearchInput bind:value={search} label="Buscar por nombre, documento, teléfono o correo" class="w-full max-w-sm" />
		<div class="flex flex-wrap items-center gap-4">
			<label class="flex items-center gap-2 text-sm text-fg-muted">
				<input type="checkbox" bind:checked={onlyDebtors} class="size-4" />
				Solo los que deben
				{#if totalOwed > 0}<span class="font-medium text-warning tabular-nums">({formatCOP(totalOwed)} por cobrar)</span>{/if}
			</label>
			<p class="text-sm text-fg-muted tabular-nums">{filtered.length} de {customers.length} clientes</p>
			<Button variant="primary" onclick={() => openForm(null)}>
				<Plus size={18} aria-hidden="true" />
				Nuevo cliente
			</Button>
		</div>
	</div>

	{#if notice}
		<Notice tone="success">{notice}</Notice>
	{/if}

	<Table
		label="Clientes"
		rows={filtered.length}
		{loading}
		{error}
		onretry={load}
		empty={search
			? `Ningún cliente coincide con "${search}"`
			: "Aún no hay clientes. Agrégalos aquí o desde el cobro en el punto de venta."}
	>
		{#snippet head()}
			<th>Nombre</th>
			<th>Cédula / NIT</th>
			<th>Teléfono</th>
			<th>Correo</th>
			<th class="text-right">Compras</th>
			<th class="text-right">Debe</th>
			<th><span class="sr-only">Acciones</span></th>
		{/snippet}
		{#each filtered as customer (customer.id)}
			<tr>
				<td class="font-medium">{customer.name}</td>
				<td>{customer.idNumber || "—"}</td>
				<td>{customer.phone || "—"}</td>
				<td class="max-w-56 truncate">{customer.email || "—"}</td>
				<td class="text-right tabular-nums">{customer._count?.sales ?? 0}</td>
				<td class="text-right tabular-nums {(customer.balance ?? 0) > 0 ? 'font-medium text-warning' : 'text-fg-muted'}">
					{(customer.balance ?? 0) > 0 ? formatCOP(customer.balance ?? 0) : "—"}
					{#if (customer.balance ?? 0) > 0 && dueStatus(customer.paymentDueDate)}
						{@const due = dueStatus(customer.paymentDueDate)!}
						<span class="mt-1 block"><Badge tone={due.tone}>{due.label}</Badge></span>
					{/if}
				</td>
				<td class="py-1.5 text-right whitespace-nowrap">
					<Button variant="ghost" onclick={() => (viewing = customer)}>Cuenta</Button>
					<Button variant="ghost" onclick={() => openForm(customer)}>Editar</Button>
					{#if canDelete && !customer._count?.sales}
						<Button variant="ghost" onclick={() => (removing = customer)}>Eliminar</Button>
					{/if}
				</td>
			</tr>
		{/each}
	</Table>
</div>

<CustomerForm bind:open={formOpen} customer={editing} onsaved={saved} />

{#if viewing}
	{@const customer = viewing}
	<CustomerAccount
		{customer}
		onchange={(balance, paymentDueDate) =>
			(customers = customers.map((c) => (c.id === customer.id ? { ...c, balance, paymentDueDate } : c)))}
		onclose={() => (viewing = null)}
	/>
{/if}

{#if removing}
	{@const customer = removing}
	<ConfirmDialog
		title="Eliminar cliente"
		confirmLabel="Eliminar"
		onconfirm={() => remove(customer)}
		onclose={() => (removing = null)}
	>
		Se elimina <strong>{customer.name}</strong>. Solo se puede hacer con clientes que aún no tienen compras.
	</ConfirmDialog>
{/if}
