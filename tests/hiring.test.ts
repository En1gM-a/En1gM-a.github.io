import test from "node:test"
import assert from "node:assert/strict"
import { hiringDraft } from "../src/hiring.ts"

test("a hiring inquiry preserves the message without letting form fields change mail headers", () => {
  const fields = new FormData()
  fields.set("name", "  Ana Peña  ")
  fields.set("company", "A&B")
  fields.set("role", "C++ engineer")
  fields.set("note", "Hybrid?\n&bcc=someone@example.com")
  const draft = new URL(hiringDraft("contact@example.com", fields))
  assert.equal(draft.protocol, "mailto:")
  assert.equal(draft.pathname, "contact@example.com")
  assert.deepEqual([...draft.searchParams.keys()], ["subject", "body"])
  assert.match(draft.searchParams.get("subject")!, /hiring/i)
  assert.match(draft.searchParams.get("body")!, /Ana Peña from A&B/)
  assert.match(draft.searchParams.get("body")!, /C\+\+ engineer/)
  assert.match(draft.searchParams.get("body")!, /Hybrid\?\r\n&bcc=someone@example.com/)
})
