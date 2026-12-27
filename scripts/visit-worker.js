// Cloudflare Worker. Set REPORT_URL to the Apps Script web app URL as a Worker secret.
export default {
  async fetch(request, env) {
    if (request.method !== "POST") return new Response(null, { status: 405 })
    if (Number(request.headers.get("content-length")) > 5 || await request.text() !== "visit") {
      return new Response(null, { status: 400 })
    }
    if (!env.REPORT_URL) return new Response(null, { status: 503 })

    // Start a new request so the visitor's IP, headers and URL never go to the counter.
    const { city, region, country } = request.cf ?? {}
    const response = await fetch(env.REPORT_URL, {
      method: "POST",
      body: JSON.stringify({ city, region, country }),
    })
    return new Response(null, { status: response.ok ? 204 : 502 })
  },
}
