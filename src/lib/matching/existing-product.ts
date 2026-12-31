import type { MedusaContainer } from "@medusajs/framework/types"
import { queryAll } from "../query"

export type ExistingVariant = {
  id: string
  sku: string | null
  title: string | null
  /** Grams. */
  weight: number | null
  /** Centimetres. */
  length: number | null
  width: number | null
  height: number | null
  /** Option title + value pairs, in product-option order (title = the product option's title). */
  options: { title: string; value: string }[]
  metadata: Record<string, unknown> | null
}

export type ExistingProduct = {
  id: string
  metadata: Record<string, unknown> | null
  title: string | null
  description: string | null
  status: string | null
  thumbnail: string | null
  images: string[]
  options: { id: string; title: string; values: string[] }[]
  variants: ExistingVariant[]
}

const PRODUCT_FIELDS = [
  "id",
  "metadata",
  "title",
  "description",
  "status",
  "thumbnail",
  "images.url",
  "options.id",
  "options.title",
  "options.values.value",
  "variants.id",
  "variants.sku",
  "variants.title",
  "variants.weight",
  "variants.length",
  "variants.width",
  "variants.height",
  "variants.options.value",
  "variants.metadata",
]

export async function loadProduct(
  container: MedusaContainer,
  id: string
): Promise<ExistingProduct | null> {
  const [product] = await queryAll<any>(container, "product", PRODUCT_FIELDS, { id })
  if (!product) return null
  // Variant option values are stored in the product's option order, so zip the
  // product option titles onto them (option.value alone carries no title).
  const optionTitles = (product.options ?? []).map((o: any) => o.title)
  return {
    id: product.id,
    metadata: product.metadata ?? null,
    title: product.title ?? null,
    description: product.description ?? null,
    status: product.status ?? null,
    thumbnail: product.thumbnail ?? null,
    images: (product.images ?? []).map((image: any) => image.url),
    options: (product.options ?? []).map((o: any) => ({
      id: o.id,
      title: o.title,
      values: (o.values ?? []).map((v: any) => v.value),
    })),
    variants: (product.variants ?? []).map((v: any) => ({
      id: v.id,
      sku: v.sku ?? null,
      title: v.title ?? null,
      weight: v.weight ?? null,
      length: v.length ?? null,
      width: v.width ?? null,
      height: v.height ?? null,
      options: (v.options ?? []).map((o: any, index: number) => ({
        title: optionTitles[index] ?? "",
        value: o.value ?? "",
      })),
      metadata: v.metadata ?? null,
    })),
  }
}
