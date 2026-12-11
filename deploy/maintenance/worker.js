// A Cloudflare Worker in front of the blog: it passes every request on to the Pi, and when
// the Pi can't answer (a power cut, the tunnel or the app down) it shows a maintenance page
// in place of Cloudflare's error page. deploy/README.md says how to set it up.
//
// It's one file with no imports, so it can be pasted into the dashboard's editor as is.

// What Cloudflare answers when it can't reach the app: 530 (error 1033) while cloudflared is
// gone, 502 or 504 when cloudflared is up but the app isn't, and 520–526 for other origin
// failures. The app's own errors (404, 500) pass through.
const UNREACHABLE = new Set([ 502, 504, 520, 521, 522, 523, 524, 525, 526, 530 ])

// The Pi is usually back a few minutes after the power.
const RETRY_AFTER_SECONDS = 600

export default {
  async fetch(request) {
    try {
      const response = await fetch(request)
      if (!UNREACHABLE.has(response.status)) return response
    } catch {
      // Network errors fall through to the maintenance page too.
    }
    return maintenance(request)
  },
}

function maintenance(request) {
  // 503 with Retry-After tells crawlers the outage is temporary, so pages stay indexed.
  return new Response(request.method === "HEAD" ? null : PAGE, {
    status: 503,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "retry-after": String(RETRY_AFTER_SECONDS),
    },
  })
}

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>Under maintenance | takuminmin-m</title>
  <style>
    body {
      margin: 0;
      background: #fff;
      color: #111827;
      font-family: ui-sans-serif, system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .container { max-width: 42rem; margin: 0 auto; padding: 0 1rem; }
    header { padding: 2rem 0; font-size: 1.25rem; font-weight: 700; letter-spacing: -0.025em; }
    main { padding-bottom: 4rem; line-height: 1.75; }
    h1 { font-size: 1.5rem; margin: 0 0 1rem; }
    p { margin: 0 0 1rem; color: #374151; }
  </style>
</head>
<body>
  <div class="container">
    <header>takuminmin-m</header>
    <main>
      <h1>Under maintenance</h1>
      <p>The server is offline for a moment. Please come back in a little while.</p>
    </main>
  </div>
</body>
</html>
`
