import { Module } from "@medusajs/framework/utils"
import { SHOPIFY_SYNC_MODULE } from "../../lib/constants"
import ShopifySyncModuleService from "./service"

export default Module(SHOPIFY_SYNC_MODULE, { service: ShopifySyncModuleService })
export { ShopifySyncModuleService }
