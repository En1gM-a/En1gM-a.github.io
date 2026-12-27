import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { runInNewContext } from "node:vm"
import worker from "../scripts/visit-worker.js"

function script() {
  const messages: string[][] = []
  const triggers: string[] = []
  const properties = new Map<string, string>()
  let locked = false
  let offline = false
  const services = {
    ScriptApp: {
      getProjectTriggers: () => triggers.map(name => ({ getHandlerFunction: () => name })),
      newTrigger: (name: string) => ({
        timeBased() { return this },
        everyDays(days: number) { assert.equal(days, 1); return this },
        atHour(hour: number) { assert.equal(hour, 8); return this },
        inTimezone(zone: string) { assert.equal(zone, "Asia/Manila"); return this },
        create() { triggers.push(name) },
      }),
    },
    LockService: { getScriptLock: () => ({
      waitLock() { assert.equal(locked, false); locked = true },
      releaseLock() { locked = false },
    }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (key: string) => properties.get(key) ?? null,
      setProperty(key: string, value: string) { assert.ok(locked); properties.set(key, value) },
    }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => "owner@example.com" }) },
    MailApp: { sendEmail(...args: string[]) {
      if (offline) throw new Error("mail unavailable")
      messages.push(args)
    } },
    ContentService: { createTextOutput: (body: string) => body },
  }
  const api = runInNewContext(readFileSync("scripts/visits.gs", "utf8") + "\n;({doPost, sendSummary, setup})", services)
  return {
    post: (contents: string) => api.doPost({ postData: { contents }, parameter: { to: "stranger@example.com" } }),
    setup: api.setup, triggers,
    send: api.sendSummary, messages, setOffline(value: boolean) { offline = value },
  }
}

test("the worker forwards only Cloudflare's place names and the digest groups them by reporting period", async (t) => {
  const { post, send, messages } = script()
  const url = "https://script.google.com/macros/s/fixture/exec"
  const cf = { city: "Cebu City", region: "Central Visayas", country: "PH", latitude: "10.3", postalCode: "6000" }
  t.mock.method(globalThis, "fetch", async (target: string, options: RequestInit) => {
    const forwarded = new Request(target, options)
    assert.equal(forwarded.url, url)
    assert.equal(forwarded.headers.has("cf-connecting-ip"), false)
    const body = await forwarded.text()
    assert.deepEqual(JSON.parse(body), { city: "Cebu City", region: "Central Visayas", country: "PH" })
    return new Response(post(body))
  })
  for (let i = 0; i < 2; i++) {
    const request = new Request("https://visits.example.workers.dev/?extra=private", {
      method: "POST", body: "visit", headers: { "cf-connecting-ip": "192.0.2.1" },
    })
    const response = await worker.fetch(Object.assign(request, { cf }), { REPORT_URL: url })
    assert.equal(response.status, 204)
  }
  post(JSON.stringify({ city: "evil\nexample.com", country: "GB" }))
  send()
  assert.match(messages[0][2], /Cebu City, Central Visayas, PH\s+2/)
  assert.doesNotMatch(messages[0][2], /example.com|192\.0\.2\.1/)
  post("visit")
  send()
  assert.doesNotMatch(messages[1][2], /Cebu City/)
  assert.match(messages[1][2], /Unknown\s+1/)
})

test("visitors cannot supply a location to the worker or access reports", async () => {
  const url = "https://visits.example.workers.dev/"
  const env = { REPORT_URL: "https://script.google.com/macros/s/fixture/exec" }
  assert.equal((await worker.fetch(new Request(url), env)).status, 405)
  const fake = new Request(url, { method: "POST", body: '{"city":"Cebu"}' })
  assert.equal((await worker.fetch(fake, env)).status, 400)
})

test("rerunning setup schedules only one daily report for the owner", () => {
  const { setup, triggers } = script()
  setup()
  setup()
  assert.deepEqual(triggers, ["sendSummary"])
})

test("the public endpoint only increments a fixed signal and never exposes counts or sends emails", () => {
  const { post, send, messages } = script()
  assert.equal(post("sendSummary"), "")
  assert.equal(messages.length, 0)
  assert.equal(post("visit"), "")
  assert.equal(post("visit"), "")
  assert.equal(messages.length, 0)
  send()
  assert.equal(messages.length, 1)
  assert.equal(messages[0][0], "owner@example.com")
  assert.match(messages[0][2], /New visits\s+2/)
  assert.match(messages[0][2], /Total visits\s+2/)
})

test("quiet days are silent before the first visit and after a successful report", () => {
  const { post, send, messages } = script()
  send()
  assert.equal(messages.length, 0)
  post("visit")
  send()
  send()
  assert.equal(messages.length, 1)
})

test("failed delivery keeps the pending increase and the running total", () => {
  const { post, send, messages, setOffline } = script()
  post("visit")
  send()
  post("visit")
  setOffline(true)
  assert.throws(() => send(), /unavailable/)
  setOffline(false)
  post("visit")
  send()
  assert.match(messages[1][2], /New visits\s+2/)
  assert.match(messages[1][2], /Total visits\s+3/)
})
