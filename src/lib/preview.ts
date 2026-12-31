import type { MedusaContainer } from "@medusajs/framework/types"
import { formatError } from "./errors"
import { findExistingProduct } from "./matching/product-matchers"
import { matchVariant } from "./matching/variant-matchers"
import { buildOfferPlan, VariantMapping } from "./offer-plan"
import { buildSyncPlan } from "./product-mapper"
import { ShopifyClient } from "./shopify/client"
import { withMeasurements } from "./shopify/measurements"
import { queryAll } from "./query"
import type { ShopifyProduct, ShopifySyncOptions } from "./types"

const MEASUREMENT_FIELDS = ["weight", "length", "width", "height"] as const

type UpdateFields = {
  title?: string
  description?: string | null
  status?: string
  thumbnail?: string
  images?: { url: string }[]
  /** Options without an `id` are new options the sync would add. */
  options?: { id?: string; title: string; values: string[] }[]
}

export type PreviewRow = {
  id: string
  shopify_product_id: string
  product_id: string | null
  title: string
  handle: string | null
  payload: Record<string, unknown>
}

export type PreviewVariant = {
  title: string
  sku: string | null
  price: string
  options: Record<string, string>
  action: "create" | "update" | "remove"
}

export type PreviewOutput = {
  row_id: string
  shopify_product_id: string
  handle: string | null
  title: string
  action: "create" | "update" | "noop"
  product_id: string | null
  changed_fields: string[]
  variants: PreviewVariant[]
  offers: { create: number; update: number; price_changes: number; estimated: boolean } | null
  offers_error: string | null
}

const sameText = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase()

const priceOf = (shopify: ShopifyProduct, v: { sku?: string | null; title: string }) =>
  shopify.variants.find((sv) => v.sku && sv.sku === v.sku)?.price ??
  shopify.variants.find((sv) => sameText(sv.title, v.title))?.price ??
  "-"

/**
 * Dry run of what `sync-shopify-product` would do, without writing anything:
 * master product create/update, variant create/update/remove, and vendor-offer
 * create/price-change counts. `action` is "noop" when nothing would change.
 */
export async function buildPreview(
  container: MedusaContainer,
  row: PreviewRow,
  options: ShopifySyncOptions
): Promise<PreviewOutput> {
  const shopify = await withMeasurements(
    new ShopifyClient(options),
    row.payload as unknown as ShopifyProduct
  )
  const existing = await findExistingProduct({ container, shopify, trackedProductId: row.product_id })
  const plan = buildSyncPlan({ rowId: row.id, shopify, existing, options })

  const base = {
    row_id: row.id,
    shopify_product_id: shopify.id,
    handle: row.handle ?? null,
    title: shopify.title,
    product_id: existing?.id ?? null,
  }

  // No master product yet: the sync would create one (and one offer per vendor per variant).
  if (!existing) {
    const sellers = await queryAll<{ id: string }>(container, "seller", ["id"])
    return {
      ...base,
      action: "create",
      changed_fields: ["master product"],
      variants: shopify.variants.map((v) => ({
        title: v.title,
        sku: v.sku,
        price: v.price,
        options: v.options,
        action: "create" as const,
      })),
      offers: {
        create: sellers.length * shopify.variants.length,
        update: 0,
        price_changes: 0,
        estimated: true,
      },
      offers_error: null,
    }
  }

  const update = plan.update_input as unknown as UpdateFields
  const changedFields: string[] = []
  if (!sameText(existing.title, update.title ?? null)) changedFields.push("title")
  if ((existing.description ?? null) !== (update.description ?? null)) changedFields.push("description")
  if (existing.status !== (update.status ?? null)) changedFields.push("status")
  const oldThumb = existing.thumbnail ?? existing.images[0]
  if (oldThumb !== (update.thumbnail ?? null)) changedFields.push("thumbnail")
  if (existing.images.length !== (update.images ?? []).length) changedFields.push("images")

  const mergedOptions = update.options ?? []
  // New options carry no id (existing options keep theirs in the merge).
  const addedOptions = mergedOptions.filter((o) => !o.id)
  if (addedOptions.length) changedFields.push(`option${addedOptions.length > 1 ? "s" : ""} +${addedOptions.map((o) => o.title).join(", ")}`)

  // Variants: only the ones that would actually change are listed.
  const variants: PreviewVariant[] = []
  for (const u of plan.variants_update) {
    const existingVariant = existing.variants.find((v) => v.id === u.id)
    const signature = (pairs: { title: string; value: string }[]) =>
      pairs.map((o) => `${o.title}=${o.value}`).sort().join("|")
    const changed =
      !existingVariant ||
      !sameText(u.title, existingVariant.title) ||
      (u.sku ?? null) !== existingVariant.sku ||
      MEASUREMENT_FIELDS.some((field) => u[field] !== undefined && u[field] !== existingVariant[field]) ||
      Object.entries(u.options ?? {}).map(([name, value]) => `${name}=${value}`).sort().join("|") !==
        signature(existingVariant.options ?? [])
    if (changed) {
      variants.push({ title: u.title, sku: u.sku ?? null, price: priceOf(shopify, u), options: u.options ?? {}, action: "update" })
    }
  }
  for (const c of plan.variants_create) {
    variants.push({ title: c.title, sku: c.sku ?? null, price: priceOf(shopify, c), options: c.options ?? {}, action: "create" })
  }
  const claimedIds = new Set(plan.variants_update.map((u) => u.id))
  for (const v of existing.variants) {
    if (!claimedIds.has(v.id)) {
      variants.push({ title: v.title ?? v.id, sku: v.sku, price: "-", options: {}, action: "remove" })
    }
  }

  // Vendor offers: exact counts for matched variants (+ estimate for variants that would be created).
  let offers: PreviewOutput["offers"] = null
  let offersError: string | null = null
  const claimed = new Set<string>()
  const mappings: VariantMapping[] = []
  for (const variant of shopify.variants) {
    const match = matchVariant(existing.variants, variant, claimed)
    if (match) {
      mappings.push({
        variant_id: match.id,
        shopify_variant_id: variant.id,
        sku: variant.sku,
        title: variant.title,
        price: variant.price,
      })
    }
  }
  try {
    const result = await buildOfferPlan({ container, variants: mappings })
    let create = result.changes.create
    let estimated = false
    if (plan.variants_create.length) {
      const sellers = await queryAll<{ id: string }>(container, "seller", ["id"])
      create += sellers.length * plan.variants_create.length
      estimated = true
    }
    offers = { create, update: result.changes.update, price_changes: result.changes.price_changes, estimated }
  } catch (error) {
    offersError = formatError(error)
  }

  // When the offer plan errors (e.g. shipping profile missing) we cannot tell whether
  // offers would change, so the preview stays actionable and surfaces the error.
  const offersUncertain = offers === null && offersError !== null
  const nothingToDo =
    changedFields.length === 0 &&
    variants.length === 0 &&
    !offersUncertain &&
    (offers ? offers.create === 0 && offers.price_changes === 0 : true)

  if (!nothingToDo && offers && (offers.create > 0 || offers.price_changes > 0)) {
    changedFields.push("vendor offers")
  }

  return {
    ...base,
    action: nothingToDo ? "noop" : "update",
    changed_fields: nothingToDo ? [] : changedFields,
    variants: nothingToDo ? [] : variants,
    offers,
    offers_error: offersError,
  }
}
