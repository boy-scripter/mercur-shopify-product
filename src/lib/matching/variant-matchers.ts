import { VARIANT_METADATA_KEY } from "../constants"
import type { ShopifyVariant } from "../types"
import type { ExistingVariant } from "./existing-product"

/** One way of pairing a Shopify variant with an existing Medusa variant. */
export interface VariantMatchStrategy {
  readonly name: string
  find(candidates: ExistingVariant[], target: ShopifyVariant): ExistingVariant | undefined
}

class VariantMetadataStrategy implements VariantMatchStrategy {
  readonly name = "variant-metadata"
  find(candidates: ExistingVariant[], target: ShopifyVariant) {
    return candidates.find((v) => String(v.metadata?.[VARIANT_METADATA_KEY]) === target.id)
  }
}

/** Option-value signature (Color=Black, Capacity=4GB) with exact option titles. */
class VariantOptionSignatureStrategy implements VariantMatchStrategy {
  readonly name = "variant-option-signature"
  find(candidates: ExistingVariant[], target: ShopifyVariant) {
    const targetPairs = Object.entries(target.options ?? {})
      .map(([name, value]) => `${name}=${value}`)
      .sort()
    if (!targetPairs.length) return undefined
    return candidates.find((v) => {
      const pairs = (v.options ?? [])
        .map((o) => `${o.title}=${o.value}`)
        .sort()
      return pairs.length === targetPairs.length && pairs.every((pair, i) => pair === targetPairs[i])
    })
  }
}

class VariantSkuStrategy implements VariantMatchStrategy {
  readonly name = "variant-sku"
  find(candidates: ExistingVariant[], target: ShopifyVariant) {
    if (!target.sku) return undefined
    return candidates.find((v) => v.sku === target.sku)
  }
}

class VariantTitleStrategy implements VariantMatchStrategy {
  readonly name = "variant-title"
  find(candidates: ExistingVariant[], target: ShopifyVariant) {
    const want = target.title.trim().toLowerCase()
    if (!want) return undefined
    return candidates.find((v) => (v.title ?? "").trim().toLowerCase() === want)
  }
}

const strategies: VariantMatchStrategy[] = [
  new VariantMetadataStrategy(),
  new VariantOptionSignatureStrategy(),
  new VariantSkuStrategy(),
  new VariantTitleStrategy(),
]

/** Each existing variant can be claimed by one Shopify variant only. */
export function matchVariant(
  existing: ExistingVariant[],
  target: ShopifyVariant,
  claimed: Set<string>
): ExistingVariant | undefined {
  const free = existing.filter((v) => !claimed.has(v.id))
  for (const strategy of strategies) {
    const hit = strategy.find(free, target)
    if (hit) {
      claimed.add(hit.id)
      return hit
    }
  }
  return undefined
}
