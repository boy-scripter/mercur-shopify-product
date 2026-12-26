import type { CSSProperties } from "react"

type Props = {
  text: string | null | undefined
  /** When set, the text becomes a button that opens the full content. */
  onOpen?: () => void
}

// Inline styles: the host dashboard may not generate this plugin's custom Tailwind classes.
const ONE_LINE: CSSProperties = {
  display: "block",
  width: "100%",
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  textAlign: "left",
}

/** One line of text cut with "…". Hover shows the full text. Needs a fixed-layout table around it. */
export const TruncatedText = ({ text, onOpen }: Props) => {
  if (!text) return <>-</>

  if (!onOpen) {
    return (
      <span style={ONE_LINE} title={text}>
        {text}
      </span>
    )
  }

  return (
    <button type="button" className="text-ui-fg-interactive" style={ONE_LINE} title={text} onClick={onOpen}>
      {text}
    </button>
  )
}
