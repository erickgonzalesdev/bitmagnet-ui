<script lang="ts">
  import { Button } from "$lib/components/ui/button";
  import {
    fetchConfig,
    fetchQueue,
    fetchStatus,
    formatDateTime,
    type Config,
    type QueueJobsResult,
    type StatusData,
  } from "$lib/api";

  let config = $state<Config | null>(null);
  let status = $state<StatusData | null>(null);
  let queue = $state<QueueJobsResult | null>(null);
  let error = $state<string | null>(null);
  let loading = $state(false);
  let refresh = $state(0);

  $effect(() => {
    void refresh;
    let active = true;
    loading = true;
    error = null;
    Promise.all([fetchConfig(), fetchStatus(), fetchQueue()])
      .then(([nextConfig, nextStatus, nextQueue]) => {
        if (!active) return;
        config = nextConfig;
        status = nextStatus;
        queue = nextQueue;
        loading = false;
      })
      .catch((err) => {
        if (!active) return;
        error = err instanceof Error ? err.message : String(err);
        loading = false;
      });
    return () => {
      active = false;
    };
  });

  function retry() {
    refresh++;
  }
</script>

<div class="page-head">
  <h1>status</h1>
  <Button variant="outline" size="sm" onclick={retry} disabled={loading}>
    {loading ? "refreshing…" : "refresh"}
  </Button>
</div>

{#if error}
  <div class="notice" role="alert">
    <p>{error}</p>
    <button class="inline-btn" onclick={retry}>retry</button>
  </div>
{:else if !config || !status || !queue}
  <p class="muted">loading…</p>
{:else}
  <div class="dash-grid">
    <section class="dash-block">
      <h2 class="dash-head">instance</h2>
      <div class="dash-row"><span>ui version</span><span>v{config.version}</span></div>
      <div class="dash-row"><span>bitmagnet</span><span>{status.version}</span></div>
      <div class="dash-row"><span>upstream</span><span>{config.upstream}</span></div>
    </section>

    <section class="dash-block">
      <h2 class="dash-head">health · {status.health.status}</h2>
      {#each status.health.checks as check (check.key)}
        <div class="dash-row">
          <span>{check.key} · {check.status}</span>
          <span>{formatDateTime(check.timestamp)}</span>
        </div>
        {#if check.error}
          <p class="check-error">{check.error}</p>
        {/if}
      {/each}
    </section>

    <section class="dash-block">
      <h2 class="dash-head">
        workers · {status.workers.listAll.workers.filter((worker) => worker.started).length}/{status.workers.listAll.workers.length}
      </h2>
      {#each status.workers.listAll.workers as worker (worker.key)}
        <div class="dash-row">
          <span>{worker.key}</span>
          <span>{worker.started ? "started" : "stopped"}</span>
        </div>
      {/each}
      {#if status.workers.listAll.workers.length === 0}
        <p class="muted">no workers reported</p>
      {/if}
    </section>

    <section class="dash-block">
      <h2 class="dash-head">queue · {queue.totalCount} jobs</h2>
      {#each queue.aggregations.status ?? [] as agg (agg.value)}
        <div class="dash-row">
          <span>{agg.label || agg.value}</span>
          <span>{agg.count}</span>
        </div>
      {/each}
      {#each queue.aggregations.queue ?? [] as agg (agg.value)}
        <div class="dash-row">
          <span>{agg.label || agg.value}</span>
          <span>{agg.count}</span>
        </div>
      {/each}
    </section>

    <section class="dash-block span-all">
      <h2 class="dash-head">recent jobs</h2>
      {#if queue.items.length === 0}
        <p class="muted">no queue jobs</p>
      {:else}
        <ul class="job-list">
          {#each queue.items as job (job.id)}
            <li class="job-row">
              <span class="chip strong">{job.status}</span>
              <span class="job-queue">{job.queue}</span>
              <span class="muted">
                attempts {job.retries}/{job.maxRetries} · priority {job.priority}
              </span>
              <span class="muted">{formatDateTime(job.createdAt)}</span>
              {#if job.error}
                <span class="job-error">{job.error}</span>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
{/if}
