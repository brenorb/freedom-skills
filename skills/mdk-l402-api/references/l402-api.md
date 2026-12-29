# L402 API Reference

Use the canonical docs at https://docs.moneydevkit.com/l402.md if anything here looks stale.

## Next.js Route

```ts
// app/api/premium/route.ts
import { withPayment } from "@moneydevkit/nextjs/server";

const handler = async (req: Request) => {
  return Response.json({ content: "Premium data" });
};

export const GET = withPayment(
  { amount: 100, currency: "SAT" },
  handler,
);
```

## Express GET route

Use this with your existing Express app and a configured Money Dev Kit server.
The payment handler expects a Fetch request and returns a Fetch response.
Forward the status, challenge headers and bytes even on a 402. This example
buffers small responses and handles GET only. A POST adapter must explicitly
handle and test request bodies.

```ts
import type { RequestHandler } from "express";
import { withPayment } from "@moneydevkit/replit/server/express";

function paidGet(handler: (request: Request) => Promise<Response>): RequestHandler {
  return async (req, res, next) => {
    try {
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (Array.isArray(value)) {
          for (const part of value) headers.append(key, part);
        } else if (value !== undefined) {
          headers.set(key, value);
        }
      }
      const url = `${req.protocol}://${req.get("host")}${req.originalUrl}`;
      const response = await handler(new Request(url, { method: req.method, headers }));
      const bytes = Buffer.from(await response.arrayBuffer());
      response.headers.forEach((value, key) => {
        if (key !== "set-cookie") res.setHeader(key, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) res.setHeader("Set-Cookie", cookies);
      res.status(response.status).end(bytes);
    } catch (error) {
      next(error);
    }
  };
}

const paidHandler = withPayment(
  { amount: 100, currency: "SAT" },
  async () => Response.json({ content: "Premium data" }),
);
app.get("/api/premium", paidGet(paidHandler));
```

Use Node.js 22 or later for the built-in Fetch APIs in this example.

## Dynamic Pricing

```ts
export const POST = withPayment(
  {
    amount: (req: Request) => {
      const url = new URL(req.url);
      return url.searchParams.get("tier") === "pro" ? 500 : 100;
    },
    currency: "SAT",
  },
  handler,
);
```

The pricing function is evaluated during invoice creation and verification. Keep it deterministic.

## Client Flow

```bash
curl -s https://example.com/api/premium
```

The first response should be HTTP 402 with an invoice and token.

```bash
curl -s https://example.com/api/premium \
  -H "Authorization: L402 <token>:<preimage>"
```

## Agent-Readable Docs

When the API is meant for agents, add an `llms.txt` entry that includes:

- Endpoint URL and method.
- JSON request and response examples.
- Price in sats or US cents.
- Statement that unauthenticated requests return HTTP 402.
- Instruction to pay the returned Lightning invoice and retry with `Authorization: L402 <token>:<preimage>`.
- Agent wallet command examples when applicable.
