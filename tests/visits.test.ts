import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { startVisitCounter } from "../src/visits.ts"

const endpoint = "https://visits.example.workers.dev/"

test("the launch screen allows native scrolling to privacy controls while Lenis is paused", () => {
  const html = readFileSync("index.html", "utf8")
  const boot = html.match(/<div\b[^>]*id="boot"[^>]*>/)?.[0] ?? ""
  assert.match(boot, /\bdata-lenis-prevent\b/)
})

function browser() {
  const requests: Request[] = []
  const storage = new Map<string, string>()
  const choice = { checked: false, disabled: false, parentElement: { hidden: true } }
  const document = Object.assign(new EventTarget(), {
    visibilityState: "visible",
    querySelector: (selector: string) => selector === "#visit-opt-in" ? choice : null,
  })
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
  const prepare = (url = endpoint) => startVisitCounter(page as unknown as Window, url)
  const load = (url = endpoint) => {
    const launch = prepare(url)
    choice.checked = true
    launch?.()
  }
  return { page, requests, storage, choice, prepare, load }
}

test("browsing without opting in never sends a visit or writes a timestamp, even after a past consent", () => {
  const { requests, storage, choice, prepare, load } = browser()
  choice.checked = true
  const launch = prepare()
  assert.equal(requests.length, 0)
  assert.equal(choice.checked, false)
  assert.equal(choice.parentElement.hidden, false)
  launch?.()
  assert.equal(requests.length, 0)
  assert.equal(storage.size, 0)
  load()
  assert.equal(requests.length, 1)
  const next = prepare()
  assert.equal(choice.checked, false)
  next?.()
  assert.equal(requests.length, 1)
})

test("unchecking before launch cancels the one-time count and an absent control fails closed", () => {
  const { choice, prepare, requests, page } = browser()
  const launch = prepare()
  choice.checked = true
  choice.checked = false
  launch?.()
  page.document.querySelector = () => null
  prepare()?.()
  assert.equal(requests.length, 0)
})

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
  const { page, requests, load, prepare, choice } = browser()
  page.location.hash = "#exclude-me"
  load()
  page.location.hash = ""
  load()
  assert.equal(requests.length, 0)
  page.location.hash = "#count-me"
  load()
  page.location.hash = ""
  prepare()?.()
  assert.equal(choice.checked, false)
  assert.equal(requests.length, 0)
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
