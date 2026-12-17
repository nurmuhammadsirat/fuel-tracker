'use strict';

const appUrl = new URL(self.registration.scope);
const indexUrl = new URL('index.html', appUrl);
const reconnectPage = `<!doctype html>
<html lang="en-NZ">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#f5f6f2">
  <title>Fuel Tracker</title>
  <style>
    body { display: grid; place-items: center; min-height: 100dvh; margin: 0; background: #f5f6f2; color: #18231e; font: 1rem system-ui, sans-serif; }
    main { box-sizing: border-box; width: min(25rem, calc(100% - 2rem)); padding: 1.5rem; border: 1px solid #e4e9e1; border-radius: 1rem; background: #fff; }
    h1 { margin: 0; font-size: 1.5rem; letter-spacing: -.025em; }
    p { margin: .5rem 0 1rem; line-height: 1.5; }
    a { display: inline-flex; align-items: center; min-height: 44px; padding: 0 1rem; border-radius: .5rem; background: #1b4937; color: #fff; font-weight: 650; text-decoration: none; }
  </style>
</head>
<body>
  <main>
    <h1>Fuel Tracker is offline</h1>
    <p>Connect to the network where your Fuel Tracker server is running, then try again.</p>
    <a href="./">Try again</a>
  </main>
</body>
</html>`;

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode !== 'navigate' || request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== appUrl.origin || ![appUrl.pathname, indexUrl.pathname].includes(url.pathname)) return;

  event.respondWith(openApp(request));
});

async function openApp(request) {
  try {
    const response = await fetch(request);
    if (![502, 503, 504].includes(response.status)) return response;
  } catch {
    // A failed navigation can still show the reconnect page.
  }
  return new Response(reconnectPage, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}
