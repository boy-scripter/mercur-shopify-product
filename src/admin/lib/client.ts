import { adminAuth, createClient } from "@mercurjs/client"
import type { ShopifySyncClient } from "./routes"

// Replaced by the host dashboard's configured backend URL at build time.
declare const __BACKEND_URL__: string

export const client = createClient({
  baseUrl: typeof __BACKEND_URL__ !== "undefined" ? __BACKEND_URL__ : "",
  auth: adminAuth(),
}) as unknown as ShopifySyncClient
