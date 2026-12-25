import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError, Modules } from "@medusajs/framework/utils"
import {
  DEFAULT_AUTO_RESUME_MAX,
  DEFAULT_BATCH_SIZE,
  DEFAULT_STUCK_MINUTES,
  EVENT_ATTEMPTS,
  MAX_RUN_FAILURES,
  SHOPIFY_SYNC_MODULE,
  ShopifySyncEvents,
} from "./constants"
import { formatError } from "./errors"
import { runExclusive, yieldToEventLoop } from "./queue"
import { createLog, updateLog } from "./sync-log"
import type { RunFailure, RunItem, RunRecord, RunType } from "./types"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"
import { deleteShopifyProductWorkflow, syncShopifyProductWorkflow } from "../workflows"

/**
 * Tracked runs: Sync Unsynced / Sync All.
 *
 * - The product list is stored on the run; only ONE batch (SHOPIFY_SYNC_BATCH_SIZE, default 20)
 *   is queued at a time. The next batch is queued when the current one finishes.
 * - Products inside a batch run strictly one after another.
 * - `current_seq` is a fencing token: every batch and every resume gets a new one. A job that
 *   wakes up late with an old seq stops, so a resumed batch is never processed twice.
 * - `last_progress_at` moves after every product. No movement for SHOPIFY_SYNC_STUCK_MINUTES
 *   = stuck -> Resume (manual, or the optional auto-resume job).
 */

const svc = (container: MedusaContainer) =>
  container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)

const envInt = (name: string, fallback: number) => {
  const n = Number(process.env[name])
  return Number.isInteger(n) && n > 0 ? n : fallback
}

export const stuckAfterMs = () => envInt("SHOPIFY_SYNC_STUCK_MINUTES", DEFAULT_STUCK_MINUTES) * 60_000
export const autoResumeEnabled = () => process.env.SHOPIFY_SYNC_AUTO_RESUME === "true"
export const autoResumeMax = () => envInt("SHOPIFY_SYNC_AUTO_RESUME_MAX", DEFAULT_AUTO_RESUME_MAX)

export const idleMs = (run: Pick<RunRecord, "last_progress_at">) =>
  Date.now() - new Date(run.last_progress_at).getTime()
export const isStuck = (run: RunRecord) => run.status === "running" && idleMs(run) > stuckAfterMs()

const isUniqueViolation = (error: unknown) =>
  /duplicate key|unique constraint|23505/i.test(
    `${(error as { code?: string })?.code ?? ""} ${(error as Error)?.message ?? ""}`
  )

/** Marks the batch's rows `queued` and emits ONE event for it. */
async function dispatchBatch(
  container: MedusaContainer,
  runId: string,
  seq: number,
  items: RunItem[],
  from: number,
  to: number
) {
  await svc(container).queueByShopifyIds(items.slice(from, to).map((item) => item.s))
  await container
    .resolve(Modules.EVENT_BUS)
    .emit(
      { name: ShopifySyncEvents.RUN_BATCH, data: { run_id: runId, seq } },
      { attempts: EVENT_ATTEMPTS }
    )
}

/** Creates the run and queues its first batch. Returns null when there is nothing to sync. */
export async function startRun(container: MedusaContainer, type: RunType): Promise<RunRecord | null> {
  const service = svc(container)

  const active = await service.findActiveRun()
  if (active) {
    throw new MedusaError(
      MedusaError.Types.CONFLICT,
      `A sync run is already in progress (${active.next_index} / ${active.total}). Wait for it, resume it if it is stuck, or cancel it.`
    )
  }

  // `queued` is included on purpose: rows left on `queued` by a lost job get picked up again.
  const statuses =
    type === "all" ? ["pending", "queued", "synced", "failed"] : ["pending", "queued", "failed"]
  const rows = await service.listShopifyProductSyncs(
    { status: statuses },
    { select: ["id", "shopify_product_id", "pending_action"], take: null }
  )
  if (!rows.length) return null

  const items: RunItem[] = rows.map((row) => ({ s: row.shopify_product_id, a: row.pending_action }))
  const batchSize = service.getOptions().batchSize ?? DEFAULT_BATCH_SIZE
  const batchEnd = Math.min(batchSize, items.length)

  let run: RunRecord
  try {
    run = await service.createRun({
      type,
      status: "running",
      total: items.length,
      next_index: 0,
      batch_end: batchEnd,
      batch_size: batchSize,
      current_seq: 1,
      succeeded: 0,
      failed: 0,
      skipped: 0,
      resumes: 0,
      last_progress_at: new Date(),
      items,
      failures: null,
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new MedusaError(MedusaError.Types.CONFLICT, "A sync run is already in progress")
    }
    throw error
  }

  try {
    await dispatchBatch(container, run.id, 1, items, 0, batchEnd)
  } catch (error) {
    // Nothing is running: close the run and release the rows so the next click can start clean.
    await service.updateRun(run.id, { status: "cancelled", finished_at: new Date() })
    await service.revertQueued(items.slice(0, batchEnd).map((item) => item.s))
    throw error
  }
  return run
}

/** Worker side: processes the products of one batch, then hands over to the next batch. */
export async function processBatch(container: MedusaContainer, runId: string, seq: number) {
  const service = svc(container)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  const run = await service.getRun(runId, true)
  if (!run || run.status !== "running" || run.current_seq !== seq) {
    logger.info(`Shopify sync run ${runId}: ignoring stale batch (seq ${seq})`)
    return
  }

  const items = run.items ?? []
  const from = run.next_index
  const to = run.batch_end
  const started = Date.now()
  let { succeeded, failed, skipped } = run
  const failures: RunFailure[] = [...(run.failures ?? [])]
  let okInBatch = 0
  let failedInBatch = 0

  const log = await createLog(container, {
    source: "bulk",
    status: "processing",
    message: `Run ${run.id}: products ${from + 1}-${to} of ${run.total}`,
    attempts: 1,
    metadata: { run_id: run.id, seq, from, to },
  })

  for (let i = from; i < to; i++) {
    // Cancelled, or a newer batch/resume took over: stop right here.
    const live = await service.getRunState(runId)
    if (!live || live.status !== "running" || live.current_seq !== seq) {
      await updateLog(container, log?.id, {
        status: "ignored",
        message: `Stopped at product ${i + 1}: run was cancelled or resumed`,
        duration_ms: Date.now() - started,
      })
      return
    }

    const item = items[i]
    const row = await service.findByShopifyId(item.s)

    if (!row || row.status !== "queued") {
      // Already handled elsewhere (manual sync, webhook) or removed.
      skipped++
    } else {
      try {
        await runExclusive<unknown>(() =>
          item.a === "delete"
            ? deleteShopifyProductWorkflow(container).run({ input: { shopify_product_id: item.s } })
            : syncShopifyProductWorkflow(container).run({ input: { shopify_product_id: item.s } })
        )
        succeeded++
        okInBatch++
      } catch (error) {
        const message = formatError(error)
        await service.markFailed(item.s, error)
        failed++
        failedInBatch++
        failures.push({ handle: row.handle ?? item.s, error: message.slice(0, 500) })
        logger.error(`Shopify sync failed for product ${item.s}: ${message}`)
      }
    }

    // Absolute values (not increments): a repeated write after a retry cannot drift the index.
    await service.updateRun(runId, {
      next_index: i + 1,
      succeeded,
      failed,
      skipped,
      failures: failures.slice(-MAX_RUN_FAILURES),
      last_progress_at: new Date(),
    })
    await yieldToEventLoop()
  }

  await updateLog(container, log?.id, {
    status: failedInBatch ? "failed" : "success",
    message: `${okInBatch} synced, ${failedInBatch} failed`,
    error: failedInBatch
      ? failures
          .slice(-failedInBatch)
          .map((f) => `${f.handle}: ${f.error}`)
          .join("\n")
          .slice(0, 4000)
      : null,
    duration_ms: Date.now() - started,
  })

  await advanceRun(container, run, seq)
}

/** Batch finished: close the run, or queue the next batch. */
async function advanceRun(container: MedusaContainer, run: RunRecord, seq: number) {
  const service = svc(container)
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)

  const live = await service.getRunState(run.id)
  if (!live || live.status !== "running" || live.current_seq !== seq) return

  if (run.batch_end >= run.total) {
    await service.updateRun(run.id, {
      status: "done",
      finished_at: new Date(),
      last_progress_at: new Date(),
    })
    return
  }

  const from = run.batch_end
  const to = Math.min(run.batch_end + run.batch_size, run.total)
  const nextSeq = seq + 1
  try {
    await service.updateRun(run.id, { batch_end: to, current_seq: nextSeq, last_progress_at: new Date() })
    await dispatchBatch(container, run.id, nextSeq, run.items ?? [], from, to)
  } catch (error) {
    // Not rethrown on purpose: a retry of this job would only see a stale seq.
    // The run stops moving, shows as stuck, and Resume re-queues the batch.
    logger.error(
      `Shopify sync run ${run.id}: could not queue the next batch (${formatError(error)}). Resume the run.`
    )
  }
}

/** Re-queues the unfinished part of the current batch under a new seq. Only for stuck runs. */
export async function resumeRun(container: MedusaContainer, runId: string): Promise<RunRecord> {
  const service = svc(container)
  const run = await service.getRun(runId, true)
  if (!run) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Run not found")
  if (run.status !== "running") {
    throw new MedusaError(MedusaError.Types.CONFLICT, `This run is already ${run.status}`)
  }
  if (!isStuck(run)) {
    throw new MedusaError(
      MedusaError.Types.CONFLICT,
      `This run is still making progress (last product finished ${Math.round(idleMs(run) / 1000)}s ago). Resume is only for stuck runs.`
    )
  }

  const seq = run.current_seq + 1
  await service.updateRun(run.id, {
    current_seq: seq,
    resumes: run.resumes + 1,
    last_progress_at: new Date(),
  })
  await dispatchBatch(container, run.id, seq, run.items ?? [], run.next_index, run.batch_end)
  return { ...run, current_seq: seq, resumes: run.resumes + 1 }
}

/** Stops the run. Rows still waiting in the current batch go back to `pending`. */
export async function cancelRun(container: MedusaContainer, runId: string): Promise<void> {
  const service = svc(container)
  const run = await service.getRun(runId, true)
  if (!run) throw new MedusaError(MedusaError.Types.NOT_FOUND, "Run not found")
  if (run.status !== "running") {
    throw new MedusaError(MedusaError.Types.CONFLICT, `This run is already ${run.status}`)
  }

  await service.updateRun(run.id, { status: "cancelled", finished_at: new Date() })
  const waiting = (run.items ?? []).slice(run.next_index, run.batch_end).map((item) => item.s)
  await service.revertQueued(waiting)
}
