import { Agent } from "undici";
import createClient from "openapi-fetch";
import type { paths } from "@/types/chatterbox-api";
import { env } from "./env";

// Node's default HTTP client times out before a long, segmented speech response.
const dispatcher = new Agent({ headersTimeout: 30 * 60_000, bodyTimeout: 30 * 60_000 });

export const chatterbox = createClient<paths>({
  fetch: async (request) => {
    const options: RequestInit & { dispatcher: Agent } = { dispatcher, redirect: "manual" };
    let response = await fetch(request, options);
    // Modal returns a 303 with a result URL for long-running requests.
    // Preserve the overall deadline and never forward the API key to another origin.
    for (let redirects = 0; response.status === 303; redirects++) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      const target = location && new URL(location, response.url);
      if (!target || target.origin !== new URL(request.url).origin || redirects >= 20) {
        throw new Error("Unexpected inference redirect");
      }
      response = await fetch(target, {
        ...options,
        signal: request.signal,
        headers: { "x-api-key": env.CHATTERBOX_API_KEY },
      });
    }
    return response;
  },
  baseUrl: env.CHATTERBOX_API_URL,
  headers: {
    "x-api-key": env.CHATTERBOX_API_KEY,
  },
});
