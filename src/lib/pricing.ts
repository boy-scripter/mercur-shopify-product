export type OfferPrice = {
  id?: string
  amount: number
  currency_code: string
  min_quantity?: number | null
  max_quantity?: number | null
}

/**
 * Sets the Shopify price on an offer without touching its other prices.
 * `updateOffersWorkflow` deletes owned prices that are left out, so every
 * existing row is sent back and only the base price in our currency changes.
 */
export function withShopifyPrice(
  existing: OfferPrice[],
  currencyCode: string,
  amount: number
): OfferPrice[] {
  const isBase = (p: OfferPrice) =>
    p.currency_code === currencyCode && p.min_quantity == null && p.max_quantity == null

  const kept = existing.map((p) => {
    const row: OfferPrice = { id: p.id, amount: p.amount, currency_code: p.currency_code }
    if (p.min_quantity != null) row.min_quantity = p.min_quantity
    if (p.max_quantity != null) row.max_quantity = p.max_quantity
    return isBase(p) ? { ...row, amount } : row
  })
  return existing.some(isBase) ? kept : [...kept, { amount, currency_code: currencyCode }]
}
