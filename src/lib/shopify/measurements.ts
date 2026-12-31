import type { ShopifyProduct, VariantMeasurements } from "../types"
import type { ShopifyClient } from "./client"

/** Shopify's WeightUnit enum. */
const GRAMS_PER_UNIT = {
  GRAMS: 1,
  KILOGRAMS: 1000,
  OUNCES: 28.349523125,
  POUNDS: 453.59237,
} as const

/** Shopify's InventoryItemPackedDimensionsUnit enum. */
const CM_PER_UNIT = { CENTIMETERS: 1, INCHES: 2.54 } as const

export type ShopifyMeasurement = {
  weight: { value: number; unit: keyof typeof GRAMS_PER_UNIT } | null
  packedDimensions: {
    length: number
    width: number
    height: number
    unit: keyof typeof CM_PER_UNIT
  }
}

/** Whole grams, at least 1 so a tiny weight does not become "no weight". */
const toGrams = (value: number, unit: keyof typeof GRAMS_PER_UNIT) =>
  Math.max(1, Math.round(value * GRAMS_PER_UNIT[unit]))

/** Centimetres with at most 2 decimals. */
const toCm = (value: number, unit: keyof typeof CM_PER_UNIT) =>
  Math.round(value * CM_PER_UNIT[unit] * 100) / 100

/** Shopify reports unset values as 0; those are left out so values entered in Mercur are kept. */
export function toMeasurements({ weight, packedDimensions }: ShopifyMeasurement): VariantMeasurements {
  const { length, width, height, unit } = packedDimensions
  return {
    ...(weight && weight.value > 0 && { weight: toGrams(weight.value, weight.unit) }),
    ...(length > 0 && { length: toCm(length, unit) }),
    ...(width > 0 && { width: toCm(width, unit) }),
    ...(height > 0 && { height: toCm(height, unit) }),
  }
}

/** Adds the live Shopify weight and packed size to a stored product. */
export async function withMeasurements(
  client: Pick<ShopifyClient, "getVariantMeasurements">,
  shopify: ShopifyProduct
): Promise<ShopifyProduct> {
  const measurements = await client.getVariantMeasurements(shopify.id)
  return {
    ...shopify,
    variants: shopify.variants.map((variant) => ({
      ...variant,
      measurements: measurements.get(variant.id),
    })),
  }
}
