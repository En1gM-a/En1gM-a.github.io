export function hiringDraft(recipient: string, fields: FormData) {
  const field = (key: string) => String(fields.get(key) ?? "").trim()
  const body = [
    "Hi Karl,",
    `I'm ${field("name")} from ${field("company")}. We're hiring for ${field("role")}.`,
    field("note"),
  ].filter(Boolean).join("\n\n").replace(/\r?\n/g, "\r\n")

  return `mailto:${recipient}?subject=Portfolio%20hiring%20inquiry&body=${encodeURIComponent(body)}`
}
