import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import type { MedusaContainer } from "@medusajs/framework/types"

const PAGE_SIZE = 500

/** query.graph with explicit pagination so large catalogs are never truncated. */
export async function queryAll<T = Record<string, any>>(
  container: MedusaContainer,
  entity: string,
  fields: string[],
  filters: Record<string, unknown> = {}
): Promise<T[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const rows: T[] = []
  for (let skip = 0; ; skip += PAGE_SIZE) {
    const { data } = await query.graph({
      entity,
      fields,
      filters,
      // A fixed order, or a page could repeat some rows and miss others.
      pagination: { skip, take: PAGE_SIZE, order: { id: "ASC" } },
    })
    rows.push(...(data as T[]))
    if (data.length < PAGE_SIZE) return rows
  }
}
