<script lang="ts">
	import { endpoints, API_BASE, type Endpoint } from '#lib/endpoints';

	let selected = $state<Endpoint>(endpoints[0]);
	let values = $state<Record<string, string>>(defaults(endpoints[0]));
	let status = $state<number | null>(null);
	let body = $state('');
	let loading = $state(false);

	function defaults(endpoint: Endpoint) {
		return Object.fromEntries(endpoint.params.map((p) => [p.name, p.value ?? '']));
	}

	function pick(endpoint: Endpoint) {
		selected = endpoint;
		values = defaults(endpoint);
		status = null;
		body = '';
	}

	async function run(event: SubmitEvent) {
		event.preventDefault();
		const qs = new URLSearchParams();
		for (const param of selected.params) {
			const value = (values[param.name] ?? '').trim();
			if (value) qs.set(param.name, value);
		}
		const target = `${API_BASE}${selected.path}?${qs}`;

		loading = true;
		status = null;
		body = '';
		try {
			const res = await fetch(`/api?url=${encodeURIComponent(target)}`);
			const text = await res.text();
			status = res.status;
			try {
				body = JSON.stringify(JSON.parse(text), null, 2);
			} catch {
				body = text;
			}
		} catch (err) {
			body = String(err);
		} finally {
			loading = false;
		}
	}
</script>

<main class="mx-auto max-w-5xl px-5 py-10">
	<header class="mb-8">
		<h1 class="text-lg font-semibold tracking-tight">jreast</h1>
		<p class="mt-1 text-sm text-neutral-500">エンドポイントを叩いて返り値を見る。</p>
	</header>

	<div class="grid gap-8 md:grid-cols-[220px_1fr]">
		<nav class="flex flex-wrap gap-1 md:flex-col">
			{#each endpoints as endpoint (endpoint.path)}
				<button
					type="button"
					onclick={() => pick(endpoint)}
					class="rounded px-3 py-2 text-left text-sm transition-colors {endpoint.path === selected.path
						? 'bg-neutral-200 font-medium dark:bg-neutral-800'
						: 'hover:bg-neutral-100 dark:hover:bg-neutral-900'}"
				>
					{endpoint.name}
				</button>
			{/each}
		</nav>

		<section>
			<div class="mb-4">
				<div class="flex items-center gap-2">
					<span class="rounded bg-neutral-200 px-1.5 py-0.5 font-mono text-[11px] dark:bg-neutral-800"
						>GET</span
					>
					<code class="font-mono text-sm">{selected.path}</code>
					{#if !selected.verified}
						<span
							class="rounded border border-amber-300 px-1.5 py-0.5 text-[11px] text-amber-700 dark:border-amber-700 dark:text-amber-400"
							>未確定</span
						>
					{/if}
				</div>
				<p class="mt-1 text-sm text-neutral-500">{selected.summary}</p>
			</div>

			<form onsubmit={run} class="flex flex-wrap items-end gap-3">
				{#each selected.params as param (param.name)}
					<label class="flex flex-col gap-1 text-xs text-neutral-500">
						{param.label}
						<span class="font-mono text-[11px] text-neutral-400">{param.name}</span>
						<input
							bind:value={values[param.name]}
							required={param.required}
							class="w-40 rounded border border-neutral-300 bg-transparent px-2 py-1.5 text-sm text-neutral-900 dark:border-neutral-700 dark:text-neutral-100"
						/>
					</label>
				{/each}
				<button
					type="submit"
					disabled={loading}
					class="rounded bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-neutral-100 dark:text-neutral-900"
				>
					{loading ? '送信中' : '送信'}
				</button>
			</form>

			{#if status !== null || body}
				<div class="mt-5">
					{#if status !== null}
						<span
							class="font-mono text-xs {status < 300
								? 'text-emerald-600 dark:text-emerald-400'
								: status < 500
									? 'text-amber-600 dark:text-amber-400'
									: 'text-red-600 dark:text-red-400'}">HTTP {status}</span
						>
					{/if}
					<pre
						class="mt-2 max-h-96 overflow-auto rounded border border-neutral-200 bg-white p-3 font-mono text-xs leading-relaxed dark:border-neutral-800 dark:bg-neutral-900">{body}</pre>
				</div>
			{/if}
		</section>
	</div>
</main>
