/**
 * Accepts a bare handle ("my-product") or any product URL
 * ("https://shop.com/products/my-product?variant=1", "/en/products/my-product").
 * Returns null when nothing usable is found.
 */
export function parseHandle(input: string): string | null {
  const value = input.trim()
  if (!value) return null

  const fromUrl = value.match(/\/products\/([^/?#\s]+)/i)?.[1]
  const raw = fromUrl ?? (/[/:?#\s]/.test(value) ? null : value)
  if (!raw) return null

  try {
    return decodeURIComponent(raw).toLowerCase()
  } catch {
    return raw.toLowerCase()
  }
}
