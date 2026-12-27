// Standalone Google Apps Script. Deploy as the owner and keep the project private.
function setup() {
  if (ScriptApp.getProjectTriggers().some(trigger => trigger.getHandlerFunction() === "sendSummary")) return
  ScriptApp.newTrigger("sendSummary").timeBased().everyDays(1).atHour(8).inTimezone("Asia/Manila").create()
}

function withCounts_(work) {
  const lock = LockService.getScriptLock()
  lock.waitLock(10000)
  try {
    const store = PropertiesService.getScriptProperties()
    const counts = JSON.parse(store.getProperty("visits") || '{"total":0,"places":[]}')
    work(counts)
    store.setProperty("visits", JSON.stringify(counts))
  } finally {
    lock.releaseLock()
  }
}

function doPost(e) {
  const result = ContentService.createTextOutput("")
  const body = e.postData && e.postData.contents
  if (!body || body.length > 512) return result
  let geo
  try {
    geo = body === "visit" ? {} : JSON.parse(body)
  } catch {
    return result
  }
  if (!geo || typeof geo !== "object" || Array.isArray(geo)) return result
  const place = [geo.city, geo.region, geo.country]
    .filter(value => typeof value === "string" && /^[\p{L}\p{M} '’-]{1,60}$/u.test(value))
    .join(", ").slice(0, 64) || "Unknown"

  withCounts_(counts => {
    // Bound the daily breakdown to fit the 9 KB script property limit.
    const places = new Map(counts.places)
    const key = places.size >= 32 && !places.has(place) ? "Other locations" : place
    places.set(key, (places.get(key) || 0) + 1)
    counts.places = Array.from(places)
    counts.total++
  })
  return result
}

function sendSummary() {
  withCounts_(counts => {
    if (!counts.places.length) return
    const increase = counts.places.reduce((sum, entry) => sum + entry[1], 0)
    const places = counts.places.sort((a, b) => b[1] - a[1])
      .map(([place, visits]) => place + "    " + visits).join("\n")
    MailApp.sendEmail(
      Session.getEffectiveUser().getEmail(),
      "Portfolio visits · " + increase + " new",
      "New visits    " + increase + "\nTotal visits    " + counts.total +
      "\n\nApproximate locations for new visits\n" + places +
      "\n\nNew visits are counted since the last report. One person can visit more than once."
    )
    counts.places = []
  })
}
