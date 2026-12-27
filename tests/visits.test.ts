import test from "node:test"
import assert from "node:assert/strict"
import { startVisitCounter } from "../src/visits.ts"

const endpoint = "https://visits.example.workers.dev/"

function browser() {
  const requests: Request[] = []
  const storage = new Map<string, string>()
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" })
  const page = Object.assign(new EventTarget(), {
    location: new URL("https://en1gm-a.github.io/?private=123#contact"),
    history: { replaceState() {} },
    navigator: { doNotTrack: "0", globalPrivacyControl: false },
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
    document,
    alert() {},
    fetch(url: string, options: RequestInit) {
      requests.push(new Request(url, options))
      return Promise.resolve(new Response())
    },
  })
  return { page, requests, load: (url = endpoint) => startVisitCounter(page as unknown as Window, url) }
}

test("visits count without contact, omit identifiers and roll forward on refresh", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1800000000000 })
  const { load, requests } = browser()
  load()
  assert.equal(requests.length, 1)
  const [request] = requests
  assert.equal(request.url, endpoint)
  assert.equal(request.method, "POST")
  assert.equal(request.referrerPolicy, "no-referrer")
  assert.equal(request.credentials, "omit")
  assert.equal(await request.text(), "visit")
  t.mock.timers.tick(20 * 60000)
  load()
  t.mock.timers.tick(20 * 60000)
  load()
  assert.equal(requests.length, 1)
  t.mock.timers.tick(30 * 60000)
  load()
  assert.equal(requests.length, 2)
})

test("exclude this browser immediately and across visits until explicitly restored", () => {
  const { page, requests, load } = browser()
  page.location.hash = "#exclude-me"
  load()
  page.location.hash = ""
  load()
  assert.equal(requests.length, 0)
  page.location.hash = "#count-me"
  load()
  page.location.hash = ""
  load()
  assert.equal(requests.length, 1)
})

test("changing the fragment on an open page can exclude the browser before the next session", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1800000000000 })
  const { page, requests, load } = browser()
  load()
  page.location.hash = "#exclude-me"
  page.dispatchEvent(new Event("hashchange"))
  page.location.hash = ""
  t.mock.timers.tick(31 * 60000)
  load()
  assert.equal(requests.length, 1)
})

test("only a visible tab counts, once, and a background tab respects newly enabled exclusion", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1800000000000 })
  const { page, requests, load } = browser()
  page.document.visibilityState = "hidden"
  load()
  assert.equal(requests.length, 0)
  page.document.visibilityState = "visible"
  page.document.dispatchEvent(new Event("visibilitychange"))
  assert.equal(requests.length, 1)
  t.mock.timers.tick(31 * 60000)
  page.document.visibilityState = "hidden"
  load()
  page.location.hash = "#exclude-me"
  load()
  page.document.visibilityState = "visible"
  page.document.dispatchEvent(new Event("visibilitychange"))
  assert.equal(requests.length, 1)
})

test("ignore previews, missing or invalid endpoints, privacy signals and unavailable storage", () => {
  const { page, requests, load } = browser()
  load("")
  load("https://example.com/exec")
  load("https://visits.example.workers.dev.example.com/")
  page.location.hostname = "localhost"
  load()
  page.location.hostname = "en1gm-a.github.io"
  page.navigator.doNotTrack = "1"
  load()
  page.navigator.doNotTrack = "0"
  page.navigator.globalPrivacyControl = true
  load()
  page.navigator.globalPrivacyControl = false
  Object.defineProperty(page, "localStorage", { get() { throw new Error("denied") } })
  load()
  assert.equal(requests.length, 0)
})
