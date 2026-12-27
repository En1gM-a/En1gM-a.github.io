const storageKey = "portfolio-visit"
const sessionGap = 30 * 60 * 1000

export function startVisitCounter(page: Window, endpoint?: string) {
  const { document, location, navigator } = page
  if (location.origin !== "https://en1gm-a.github.io") return

  const updatePreference = () => {
    if (location.hash !== "#exclude-me" && location.hash !== "#count-me") return false
    const exclude = location.hash === "#exclude-me"
    try {
      if (exclude) page.localStorage.setItem(storageKey, "excluded")
      else page.localStorage.removeItem(storageKey)
      page.history.replaceState(null, "", location.pathname + location.search)
    } catch {
      page.alert("Couldn’t save this browser’s visit preference. Check your site storage settings.")
      return true
    }
    page.alert(exclude ? "This browser is excluded from visit totals." : "Future visits from this browser will count.")
    return true
  }
  page.addEventListener("hashchange", updatePreference)
  if (updatePreference()) return

  if (!endpoint || !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/?$/i.test(endpoint)) return
  if (navigator.doNotTrack === "1" || ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)) return

  const count = () => {
    if (document.visibilityState !== "visible") return
    document.removeEventListener("visibilitychange", count)
    try {
      const last = page.localStorage.getItem(storageKey)
      if (last === "excluded") return
      const now = Date.now()
      page.localStorage.setItem(storageKey, String(now))
      if (last && now - Number(last) < sessionGap) return
    } catch {
      // Skip counting if we cannot check the browser's exclusion setting.
      return
    }

    void page.fetch(endpoint, {
      method: "POST",
      body: "visit",
      mode: "no-cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      keepalive: true,
    }).catch(() => {})
  }

  if (document.visibilityState === "visible") count()
  else document.addEventListener("visibilitychange", count)
}
