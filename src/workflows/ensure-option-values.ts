import { createRemoteLinkStep } from "@medusajs/medusa/core-flows"
import {
  addProductAttributesToProductWorkflow,
  createProductAttributesStep,
  createProductAttributeValuesStep,
} from "@mercurjs/core/workflows"
import {
  createWorkflow,
  createStep,
  StepResponse,
  transform,
  when,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk"
import { MedusaError, Modules } from "@medusajs/framework/utils"
import type { IProductModuleService } from "@medusajs/framework/types"
import { AttributeType, MercurModules } from "@mercurjs/types"
import { queryAll } from "../lib/query"
import { SHOPIFY_SYNC_MODULE, STEP_MAX_RETRIES } from "../lib/constants"
import { loadProduct } from "../lib/matching/existing-product"
import type { ShopifyProduct } from "../lib/types"
import type { ShopifySyncModuleService } from "../modules/shopify-sync"

export type OptionAdditions = {
  product_id: string
  /** New options to create and link (option missing entirely). */
  add: { title: string; values: string[] }[]
  /** Values to add to an existing product option (exact title match only). */
  add_values: { option_id: string; values: string[] }[]
}

export type AttributeMirrorPlan = {
  product_id: string
  /** Product options that do not yet have a Mercur product_attribute mirror. */
  create_attrs: {
    option_id: string
    name: string
    type: AttributeType
    is_variant_axis: boolean
    is_filterable: boolean
    is_internal: boolean
    is_required: boolean
    product_id: string
    product_option_id: string
  }[]
  /** Option values belonging to newly created mirror attributes, grouped by option_id. */
  new_attr_values_by_option: {
    option_id: string
    values: { id: string; value: string }[]
  }[]
  /** Attribute values to create for existing mirror attributes that lack an option value. */
  create_values_for_existing: {
    name: string
    attribute_id: string
    product_option_value_id: string
  }[]
  /** Existing product_attribute_value ids not yet linked to this product. */
  link_existing_value_ids: string[]
}

const DEFAULT_OPTION_TITLE = "__default__"

/**
 * Computes what native option / value additions a sync needs before any variant is written:
 * - option with an EXACT (case-sensitive) title match is reused;
 * - otherwise the option is created new (case-lookalikes like "Color"/"COLOR"
 *   are treated as different options, never merged);
 * - for existing options, only the values not yet linked are added.
 */
export const findOptionAdditionsStep = createStep(
  { name: "find-shopify-option-additions", maxRetries: STEP_MAX_RETRIES },
  async (input: { product_id: string; shopify_product_id: string }, { container }) => {
    const service = container.resolve<ShopifySyncModuleService>(SHOPIFY_SYNC_MODULE)
    const row = await service.findByShopifyId(input.shopify_product_id)
    const product = await loadProduct(container, input.product_id)
    if (!row || !product) {
      throw new MedusaError(MedusaError.Types.NOT_FOUND, "Product or sync row disappeared mid-sync")
    }

    const shopify = row.payload as unknown as ShopifyProduct
    const plan: OptionAdditions = { product_id: input.product_id, add: [], add_values: [] }
    if (!shopify.options.length) return new StepResponse(plan)

    for (const option of shopify.options) {
      const existing = product.options.find((o) => o.title === option.name)
      if (!existing) {
        plan.add.push({ title: option.name, values: option.values })
        continue
      }
      const linked = new Set(existing.values)
      const missing = option.values.filter((value) => !linked.has(value))
      if (missing.length) {
        plan.add_values.push({ option_id: existing.id, values: missing })
      }
    }
    return new StepResponse(plan)
  }
)

/**
 * Adds missing option values to existing ProductOptions and attaches them to the
 * product's per-product option-value subset (`product_product_option_value`).
 */
export const addProductOptionValuesStep = createStep(
  { name: "add-shopify-product-option-values", maxRetries: STEP_MAX_RETRIES },
  async (
    input: { product_id: string; additions: { option_id: string; values: string[] }[] },
    { container }
  ) => {
    if (!input.additions.length) {
      return new StepResponse({ updated: 0 }, { prevOptions: [], addedPivots: [] })
    }

    const productService = container.resolve<IProductModuleService>(Modules.PRODUCT)
    const optionIds = input.additions.map((a) => a.option_id)
    const prevOptions = await productService.listProductOptions(
      { id: optionIds },
      { relations: ["values"] }
    )
    const prevById = new Map(prevOptions.map((o) => [o.id, o]))
    const addedPivots: { product_id: string; product_option_id: string; remove: string[] }[] = []

    for (const addition of input.additions) {
      const prev = prevById.get(addition.option_id)
      if (!prev) continue

      const existingValues = (prev.values ?? []).map((v) => v.value)
      const missingOnOption = addition.values.filter((v) => !existingValues.includes(v))

      let currentValues = prev.values ?? []
      if (missingOnOption.length > 0) {
        const [updatedOption] = await productService.updateProductOptions(
          { id: addition.option_id },
          { values: [...new Set([...existingValues, ...missingOnOption])] }
        )
        if (updatedOption?.values?.length) {
          currentValues = updatedOption.values
        } else {
          const [refetched] = await productService.listProductOptions(
            { id: addition.option_id },
            { relations: ["values"] }
          )
          currentValues = refetched?.values ?? currentValues
        }
      }

      const wantSet = new Set(addition.values)
      const valueIds = currentValues.filter((v) => wantSet.has(v.value)).map((v) => v.id)
      if (valueIds.length > 0) {
        await productService.updateProductOptionValuesOnProduct([
          {
            product_id: input.product_id,
            product_option_id: addition.option_id,
            add: valueIds,
          },
        ])
        addedPivots.push({
          product_id: input.product_id,
          product_option_id: addition.option_id,
          remove: valueIds,
        })
      }
    }

    return new StepResponse({ updated: addedPivots.length }, { prevOptions, addedPivots })
  },
  async (compensation, { container }) => {
    if (!compensation) return
    const productService = container.resolve<IProductModuleService>(Modules.PRODUCT)
    if (compensation.addedPivots.length) {
      await productService.updateProductOptionValuesOnProduct(compensation.addedPivots)
    }
    if (compensation.prevOptions.length) {
      await productService.upsertProductOptions(
        compensation.prevOptions.map((o) => ({
          ...o,
          values: (o.values ?? []).map((v) => v.value),
        }))
      )
    }
  }
)

/**
 * Inspects the product's current native options & values and plans whatever
 * Mercur product_attribute / product_attribute_value / pivot links are missing
 * so the Admin product page Attributes section matches the variants.
 */
export const planAttributeMirrorStep = createStep(
  { name: "plan-shopify-attribute-mirror", maxRetries: STEP_MAX_RETRIES },
  async (input: { product_id: string }, { container }) => {
    // Query options and product_attribute_values in separate calls to avoid
    // triggering MikroORM expandDotPaths on combined product.options + link queries.
    const [productWithOptions] = await queryAll<{
      id: string
      options?: { id: string; title: string; values?: { id: string; value: string }[] }[]
    }>(
      container,
      "product",
      ["id", "options.id", "options.title", "options.values.id", "options.values.value"],
      { id: input.product_id }
    )
    const [productWithLinks] = await queryAll<{
      id: string
      product_attribute_values?: ({ id: string } | null)[]
    }>(container, "product", ["id", "product_attribute_values.id"], { id: input.product_id })

    const plan: AttributeMirrorPlan = {
      product_id: input.product_id,
      create_attrs: [],
      new_attr_values_by_option: [],
      create_values_for_existing: [],
      link_existing_value_ids: [],
    }

    const options = (productWithOptions?.options ?? []).filter(
      (o) => o.title !== DEFAULT_OPTION_TITLE
    )
    if (!options.length) return new StepResponse(plan)

    type AttrRow = {
      id: string
      name: string
      product_id: string | null
      product_option_id: string | null
      values?: { id: string; name: string; product_option_value_id: string | null }[]
    }
    const attrFields = [
      "id",
      "name",
      "product_id",
      "product_option_id",
      "values.id",
      "values.name",
      "values.product_option_value_id",
    ]
    const optionIds = options.map((o) => o.id)
    const [byProduct, byOption] = await Promise.all([
      queryAll<AttrRow>(container, "product_attribute", attrFields, { product_id: input.product_id }),
      queryAll<AttrRow>(container, "product_attribute", attrFields, { product_option_id: optionIds }),
    ])
    const attrsByOptionId = new Map<string, AttrRow>()
    for (const attr of [...byProduct, ...byOption]) {
      if (attr.product_option_id && !attrsByOptionId.has(attr.product_option_id)) {
        attrsByOptionId.set(attr.product_option_id, attr)
      }
    }

    const linkedValueIds = new Set(
      (productWithLinks?.product_attribute_values ?? [])
        .map((v) => v?.id)
        .filter((id): id is string => Boolean(id))
    )

    for (const option of options) {
      const optValues = option.values ?? []
      const attr = attrsByOptionId.get(option.id)

      if (!attr) {
        plan.create_attrs.push({
          option_id: option.id,
          name: option.title,
          type: AttributeType.MULTI_SELECT,
          is_variant_axis: true,
          is_filterable: false,
          is_internal: false,
          is_required: false,
          product_id: input.product_id,
          product_option_id: option.id,
        })
        if (optValues.length) {
          plan.new_attr_values_by_option.push({
            option_id: option.id,
            values: optValues.map((ov) => ({ id: ov.id, value: ov.value })),
          })
        }
        continue
      }

      const existingValues = attr.values ?? []
      for (const ov of optValues) {
        const match =
          existingValues.find((v) => v.product_option_value_id === ov.id) ??
          existingValues.find((v) => v.name === ov.value)
        if (!match) {
          plan.create_values_for_existing.push({
            name: ov.value,
            attribute_id: attr.id,
            product_option_value_id: ov.id,
          })
        } else if (!linkedValueIds.has(match.id)) {
          plan.link_existing_value_ids.push(match.id)
        }
      }
    }

    return new StepResponse(plan)
  }
)

/**
 * Guarantees every Shopify option (with all its values) exists on the master
 * product and is mirrored into Mercur's product_attribute tables before any
 * variant is created or updated. Runs after the master product step.
 */
export const ensureOptionValuesWorkflow = createWorkflow(
  "ensure-option-values",
  (input: { product_id: string; shopify_product_id: string }) => {
    const plan = findOptionAdditionsStep(input)

    const addedOptions = when("add-options", { plan }, ({ plan }) => plan.add.length > 0).then(
      () =>
        addProductAttributesToProductWorkflow.runAsStep({
          input: transform({ plan }, ({ plan }) => ({
            product_id: plan.product_id,
            add: plan.add.map((o) => ({
              title: o.title,
              values: o.values,
              is_variant_axis: true,
            })),
          })),
        })
    )

    const addedValues = when(
      "add-option-values",
      { plan },
      ({ plan }) => plan.add_values.length > 0
    ).then(() =>
      addProductOptionValuesStep(
        transform({ plan }, ({ plan }) => ({
          product_id: plan.product_id,
          additions: plan.add_values,
        }))
      )
    )

    // Ensure every native option & option value (including ones created directly
    // by createProductsWorkflow or left unmirrored on prior syncs) has a Mercur
    // product_attribute, product_attribute_value, and product_attribute_value_link.
    const mirrorPlan = planAttributeMirrorStep(
      transform({ plan, addedOptions, addedValues }, ({ plan }) => ({
        product_id: plan.product_id,
      }))
    )

    const createdMirrorAttrs = when(
      "create-mirror-attributes",
      { mirrorPlan },
      ({ mirrorPlan }) => mirrorPlan.create_attrs.length > 0
    ).then(() =>
      createProductAttributesStep(
        transform({ mirrorPlan }, ({ mirrorPlan }) =>
          mirrorPlan.create_attrs.map(({ option_id: _optionId, ...dto }) => dto)
        )
      )
    )

    const createdMirrorValues = when(
      "create-mirror-attribute-values",
      { mirrorPlan, createdMirrorAttrs },
      ({ mirrorPlan }) =>
        mirrorPlan.new_attr_values_by_option.some((g) => g.values.length > 0) ||
        mirrorPlan.create_values_for_existing.length > 0
    ).then(() =>
      createProductAttributeValuesStep(
        transform({ mirrorPlan, createdMirrorAttrs }, ({ mirrorPlan, createdMirrorAttrs }) => {
          const attrs = (createdMirrorAttrs ?? []) as {
            id: string
            product_option_id?: string | null
          }[]
          const attrIdByOptionId = new Map<string, string>()
          attrs.forEach((attr, index) => {
            const optionId =
              attr.product_option_id ?? mirrorPlan.create_attrs[index]?.option_id
            if (optionId) attrIdByOptionId.set(optionId, attr.id)
          })

          const rows: {
            name: string
            attribute_id: string
            product_option_value_id: string
          }[] = []

          for (const group of mirrorPlan.new_attr_values_by_option) {
            const attributeId = attrIdByOptionId.get(group.option_id)
            if (!attributeId) continue
            for (const ov of group.values) {
              rows.push({
                name: ov.value,
                attribute_id: attributeId,
                product_option_value_id: ov.id,
              })
            }
          }

          rows.push(...mirrorPlan.create_values_for_existing)
          return rows
        })
      )
    )

    when(
      "link-mirror-attribute-values",
      { mirrorPlan, createdMirrorValues },
      ({ mirrorPlan, createdMirrorValues }) =>
        ((createdMirrorValues as { id: string }[] | undefined)?.length ?? 0) +
          mirrorPlan.link_existing_value_ids.length >
        0
    ).then(() =>
      createRemoteLinkStep(
        transform({ mirrorPlan, createdMirrorValues }, ({ mirrorPlan, createdMirrorValues }) => {
          const createdIds = ((createdMirrorValues ?? []) as { id: string }[]).map((v) => v.id)
          const valueIds = [...new Set([...createdIds, ...mirrorPlan.link_existing_value_ids])]
          return valueIds.map((valueId) => ({
            [Modules.PRODUCT]: { product_id: mirrorPlan.product_id },
            [MercurModules.PRODUCT_ATTRIBUTE]: { product_attribute_value_id: valueId },
          }))
        })
      ).config({ name: "shopify-mirror-pa-value-links" })
    )

    return new WorkflowResponse({ done: true })
  }
)
