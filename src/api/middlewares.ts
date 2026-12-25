import { defineMiddlewares } from "@medusajs/framework/http"

export default defineMiddlewares({
  routes: [
    {
      // Shopify signs the raw body, so it must be kept next to the parsed JSON.
      matcher: "/hooks/shopify",
      method: ["POST"],
      bodyParser: { preserveRawBody: true },
    },
  ],
})
