import type { ProductTypes } from "@medusajs/framework/types"
import { PRODUCT_METADATA_KEY, VARIANT_METADATA_KEY } from "./constants"
import type { ExistingProduct } from "./matching/existing-product"
import { matchVariant } from "./matching/variant-matchers"
import type { ShopifyProduct, ShopifySyncOptions, ShopifyVariant } from "./types"

type VariantFields = Omit<ProductTypes.CreateProductVariantDTO, "product_id">

export type SyncPlan = {
  row_id: string
  shopify_product_id: string
  product_id: string | null
  action: "create" | "update"
  create_input: (ProductTypes.CreateProductDTO & { shipping_profile_id: string }) | null
  update_input: Record<string, unknown> | null
  variants_create: VariantFields[]
  variants_update: (VariantFields & { id: string })[]
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const unique = (values: string[]) => [...new Set(values)]

const toProductStatus = (status: ShopifyProduct["status"]): ProductTypes.ProductStatus =>
  status === "active" ? "published" : "draft"

/** Variant option keys must match the product's option titles exactly. */
const alignOptions = (variant: ShopifyVariant, optionTitles: string[]) =>
  Object.fromEntries(
    Object.entries(variant.options).map(([name, value]) => [
      optionTitles.find((title) => same(title, name)) ?? name,
      value,
    ])
  )

/** Defaults for new variants only: updates must keep the settings made in Mercur. */
const NEW_VARIANT_INVENTORY = { manage_inventory: false, allow_backorder: true }

const variantFields = (variant: ShopifyVariant, optionTitles: string[]): VariantFields => ({
  title: variant.title,
  sku: variant.sku ?? undefined,
  options: alignOptions(variant, optionTitles),
  ...variant.measurements,
})

const productFields = (shopify: ShopifyProduct, shippingProfileId: string) => ({
  title: shopify.title,
  description: shopify.body_html ?? undefined,
  status: toProductStatus(shopify.status),
  thumbnail: shopify.image_urls[0],
  images: shopify.image_urls.map((url) => ({ url })),
  shipping_profile_id: shippingProfileId,
})

/**
 * Existing options keep their id; Shopify values are added, nothing is removed.
 * Titles match EXACTLY (case-sensitive): a stray "COLOR" option never absorbs
 * Shopify's "Color" values — if no exact title exists the option is added new.
 */
export const mergeOptions = (existing: ExistingProduct["options"], shopify: ShopifyProduct["options"]) => {
  const merged: { id?: string; title: string; values: string[] }[] = existing.map((option) => {
    const incoming = shopify.find((o) => o.name === option.title)
    return {
      id: option.id,
      title: option.title,
      values: unique([...option.values, ...(incoming?.values ?? [])]),
    }
  })
  for (const option of shopify) {
    if (!existing.some((o) => o.title === option.name)) {
      merged.push({ title: option.name, values: option.values })
    }
  }
  return merged
}

export function buildSyncPlan(args: {
  rowId: string
  shopify: ShopifyProduct
  existing: ExistingProduct | null
  options: ShopifySyncOptions
}): SyncPlan {
  const { rowId, shopify, existing, options } = args
  const base = {
    row_id: rowId,
    shopify_product_id: shopify.id,
    variants_create: [] as VariantFields[],
    variants_update: [] as (VariantFields & { id: string })[],
  }

  if (!existing) {
    const optionTitles = shopify.options.map((o) => o.name)
    return {
      ...base,
      product_id: null,
      action: "create",
      update_input: null,
      create_input: {
        ...productFields(shopify, options.shippingProfileId),
        handle: shopify.handle,
        metadata: { [PRODUCT_METADATA_KEY]: shopify.id },
        options: shopify.options.map((o) => ({ title: o.name, values: o.values })),
        variants: shopify.variants.map((variant) => ({
          ...variantFields(variant, optionTitles),
          ...NEW_VARIANT_INVENTORY,
          metadata: { [VARIANT_METADATA_KEY]: variant.id },
        })),
      },
    }
  }

  const mergedOptions = mergeOptions(existing.options, shopify.options)
  const optionTitles = mergedOptions.map((o) => o.title)
  const claimed = new Set<string>()

  for (const variant of shopify.variants) {
    const match = matchVariant(existing.variants, variant, claimed)
    if (match) {
      base.variants_update.push({
        ...variantFields(variant, optionTitles),
        id: match.id,
        metadata: { ...(match.metadata ?? {}), [VARIANT_METADATA_KEY]: variant.id },
      })
    } else {
      base.variants_create.push({
        ...variantFields(variant, optionTitles),
        ...NEW_VARIANT_INVENTORY,
        metadata: { [VARIANT_METADATA_KEY]: variant.id },
      })
    }
  }

  return {
    ...base,
    product_id: existing.id,
    action: "update",
    create_input: null,
    update_input: {
      ...productFields(shopify, options.shippingProfileId),
      options: mergedOptions,
      metadata: { ...(existing.metadata ?? {}), [PRODUCT_METADATA_KEY]: shopify.id },
    },
  }
}
