import type { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"
import type { CreateOfferDTO, UpdateOfferDTO } from "@mercurjs/types"
import { OFFER_SKU_METADATA_KEY, SHOPIFY_SYNC_MODULE, SYNC_ACTOR, VARIANT_METADATA_KEY } from "./constants"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"
import { OfferPrice, withShopifyPrice } from "./pricing"
import { queryAll } from "./query"

export type VariantMapping = {
  variant_id: string
  shopify_variant_id: string
  sku: string | null
  title: string
  price: string
}

export type CreateOfferInput = CreateOfferDTO
export type UpdateOfferInput = UpdateOfferDTO

export type OfferPlan = { create: CreateOfferInput[]; update: UpdateOfferInput[] }

export type OfferPlanResult = {
  plan: OfferPlan
  changes: { create: number; update: number; price_changes: number }
}

type ExistingOffer = {
  id: string
  seller_id: string
  variant_id: string
  sku: string | null
  manage_inventory: boolean
  allow_backorder: boolean
  metadata: Record<string, unknown> | null
  prices: (OfferPrice & { id: string })[]
}

/**
 * One master variant, one offer per vendor. Every vendor gets the Shopify price
 * and the single configured shipping profile. New offers start with inventory
 * unmanaged and backorders allowed, so they are orderable straight away. Updates
 * send back each offer's current settings, so whatever is set in Mercur is kept.
 * An offer is found by variant, never by SKU. Its SKU follows Shopify only while
 * it is still the one the sync gave it, and the new one is free for that vendor.
 *
 * Returns the plan (for the workflow) plus a change summary (for previews):
 * `price_changes` counts offers whose base price actually differs, so a preview
 * can tell "nothing to do" from "would reprice N offers".
 */
export async function buildOfferPlan(args: {
  container: MedusaContainer
  variants: VariantMapping[]
}): Promise<OfferPlanResult> {
  const { container, variants } = args
  const { shippingProfileId, currencyCode } = container
    .resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    .getOptions()

  const profiles = await queryAll(container, "shipping_profile", ["id"], {
    id: shippingProfileId,
  })
  if (!profiles.length) {
    throw new MedusaError(
      MedusaError.Types.NOT_FOUND,
      `Shipping profile ${shippingProfileId} (plugin option shippingProfileId) does not exist`
    )
  }

  if (!variants.length) {
    return { plan: { create: [], update: [] }, changes: { create: 0, update: 0, price_changes: 0 } }
  }

  const sellers = await queryAll<{ id: string }>(container, "seller", ["id"])
  const existingOffers = await queryAll<ExistingOffer>(
    container,
    "offer",
    [
      "id",
      "seller_id",
      "variant_id",
      "sku",
      "manage_inventory",
      "allow_backorder",
      "metadata",
      "prices.id",
      "prices.amount",
      "prices.currency_code",
      "prices.min_quantity",
      "prices.max_quantity",
    ],
    { variant_id: variants.map((v) => v.variant_id) }
  )
  const offerByKey = new Map(existingOffers.map((o) => [`${o.seller_id}:${o.variant_id}`, o]))

  const skuOf = (v: VariantMapping) => v.sku ?? `shopify-${v.shopify_variant_id}`
  const sameSku = await queryAll<{ id: string; seller_id: string; sku: string }>(
    container, "offer", ["id", "seller_id", "sku"], { sku: variants.map(skuOf) }
  )
  const takenSkus = new Set(sameSku.map((o) => `${o.seller_id}:${o.sku}`))

  const plan: OfferPlan = { create: [], update: [] }
  let priceChanges = 0
  for (const seller of sellers) {
    for (const variant of variants) {
      const amount = Number(variant.price)
      const existing = offerByKey.get(`${seller.id}:${variant.variant_id}`)
      const sku = skuOf(variant)
      const metadata = { [VARIANT_METADATA_KEY]: variant.shopify_variant_id }

      if (existing) {
        const prices = withShopifyPrice(existing.prices, currencyCode, amount)
        const base = existing.prices.find(
          (p) =>
            p.currency_code === currencyCode &&
            p.min_quantity == null &&
            p.max_quantity == null
        )
        if (!base || Number(base.amount) !== amount) priceChanges++
        const followsShopify = existing.metadata?.[OFFER_SKU_METADATA_KEY] === existing.sku
        const renames = followsShopify && existing.sku !== sku && !takenSkus.has(`${seller.id}:${sku}`)
        if (renames) takenSkus.add(`${seller.id}:${sku}`)
        const syncedSku = renames || existing.sku === sku ? { [OFFER_SKU_METADATA_KEY]: sku } : {}
        plan.update.push({
          id: existing.id,
          ...(renames && { sku }),
          shipping_profile_id: shippingProfileId,
          manage_inventory: existing.manage_inventory,
          allow_backorder: existing.allow_backorder,
          metadata: { ...(existing.metadata ?? {}), ...metadata, ...syncedSku },
          prices,
        })
      } else {
        plan.create.push({
          seller_id: seller.id,
          created_by: SYNC_ACTOR,
          variant_id: variant.variant_id,
          shipping_profile_id: shippingProfileId,
          sku,
          manage_inventory: false,
          allow_backorder: true,
          metadata: { ...metadata, [OFFER_SKU_METADATA_KEY]: sku },
          prices: [{ amount, currency_code: currencyCode }],
          // Required by createOffersWorkflow. No SKU: inventory item SKUs are global.
          inventory_items: [{ title: variant.title }],
        })
      }
    }
  }
  return {
    plan,
    changes: {
      create: plan.create.length,
      update: plan.update.length,
      price_changes: priceChanges,
    },
  }
}
