import { Button, Container, Heading, Input, Label, StatusBadge, Text, toast, usePrompt } from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { client } from "../lib/client"
import { toMessage } from "../lib/format-error"
import type { WebhookSubscription } from "../lib/routes"
import { toastError } from "../lib/toast-error"
import { TruncatedText } from "./truncated-text"

const QUERY_KEY = ["shopify-sync", "settings", "webhooks"]

/** PRODUCTS_CREATE -> products/create */
const topicLabel = (topic: string) => topic.toLowerCase().replace("_", "/")

type Props = {
  baseUrl: string
  /** The form has changes that are not saved yet: actions would still use the old URL. */
  hasUnsavedChanges: boolean
  onBaseUrlChange: (value: string) => void
}

/** Public URL, live webhook status from Shopify, and create / remove actions. */
export const WebhooksCard = ({ baseUrl, hasUnsavedChanges, onBaseUrlChange }: Props) => {
  const queryClient = useQueryClient()
  const prompt = usePrompt()

  const { data, error, isFetching, refetch } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => client.admin.shopifySync.settings.webhooks.query(),
    retry: false,
    refetchOnWindowFocus: false,
  })

  const refresh = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY })
  const create = useMutation({
    mutationFn: () => client.admin.shopifySync.settings.webhooks.mutate({}),
    onSuccess: ({ message }) => {
      refresh()
      toast.success(message)
    },
    onError: toastError,
  })
  const remove = useMutation({
    mutationFn: (id: string) => client.admin.shopifySync.settings.webhooks.remove.mutate({ id }),
    onSuccess: () => {
      refresh()
      toast.success("Webhook removed from Shopify")
    },
    onError: toastError,
  })

  const confirmRemove = async (webhook: WebhookSubscription) => {
    const isConfirmed = await prompt({
      title: "Remove this webhook from Shopify?",
      description: `${webhook.uri} will stop receiving ${topicLabel(webhook.topic)}. Check first that no other server, such as production, still uses it.`,
      confirmText: "Remove",
      cancelText: "Cancel",
    })
    if (isConfirmed) remove.mutate(webhook.id)
  }

  const canCreate = !!data?.url && !hasUnsavedChanges

  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between gap-3 px-6 py-4">
        <div>
          <Heading level="h2">Shopify webhooks</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Created automatically after the server starts, and checked again on the schedule below.
          </Text>
        </div>
        <div className="flex gap-2">
          <Button size="small" variant="secondary" isLoading={isFetching} onClick={() => refetch()}>
            Test connection
          </Button>
          <Button size="small" disabled={!canCreate} isLoading={create.isPending} onClick={() => create.mutate()}>
            Create now
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2 px-6 py-4">
        <Label size="small" htmlFor="shopify-public-url">
          Public API URL
        </Label>
        <Input
          id="shopify-public-url"
          placeholder="https://api.your-domain.com"
          value={baseUrl}
          onChange={(event) => onBaseUrlChange(event.target.value)}
        />
        <Text size="small" className="text-ui-fg-subtle">
          The address of this server on the internet. Shopify cannot reach localhost, so use a tunnel
          URL while developing.
        </Text>
        {hasUnsavedChanges && (
          <Text size="small" className="text-ui-fg-subtle">
            Save your changes before creating webhooks.
          </Text>
        )}
      </div>

      <div className="flex flex-col gap-3 px-6 py-4">
        {error && (
          <Text size="small" className="text-ui-fg-error" style={{ overflowWrap: "anywhere" }}>
            Shopify connection failed: {toMessage(error)}
          </Text>
        )}
        {!error && data && (
          <>
            <Text size="small">Connected to Shopify</Text>
            {data.topics.map(({ topic, active }) => (
              <div key={topic} className="flex items-center justify-between gap-3">
                <Text size="small">{topicLabel(topic)}</Text>
                <StatusBadge color={active ? "green" : "orange"}>{active ? "Active" : "Missing"}</StatusBadge>
              </div>
            ))}
          </>
        )}
        {!error && !!data?.others.length && (
          <>
            <Text size="small" weight="plus">
              Webhooks pointing to another address
            </Text>
            {data.others.map((webhook) => (
              <div key={webhook.id} className="flex items-center justify-between gap-3">
                <div className="flex-1" style={{ minWidth: 0 }}>
                  <TruncatedText text={`${topicLabel(webhook.topic)} → ${webhook.uri}`} />
                </div>
                <Button
                  size="small"
                  variant="secondary"
                  disabled={remove.isPending}
                  onClick={() => confirmRemove(webhook)}
                >
                  Remove
                </Button>
              </div>
            ))}
          </>
        )}
      </div>
    </Container>
  )
}
