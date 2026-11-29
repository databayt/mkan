/**
 * The Worker's WhatsApp bridge gate (cf/worker.js waAllowed): mkan's own instance may send text and media, nothing
 * else on the shared bridge. Driven through the Worker's fetch with the bridge binding stubbed.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@cloudflare/containers", () => ({ Container: class {}, getContainer: () => ({}) }));
vi.mock("../../cf/crons.json", () => ({ default: [] }));

const worker = (await import("../../cf/worker.js")).default as { fetch: (req: Request, env: Record<string, unknown>) => Promise<Response> };
const SECRET = "s3cret-value";

async function call(path: string, method = "POST", secret = SECRET) {
  const bridge = vi.fn(async () => new Response("ok"));
  const env = { WHATSAPP: { fetch: bridge }, MKAN_WA_BRIDGE_SECRET: SECRET, MKAN_EVOLUTION_INSTANCE: "mkan" };
  const res = await worker.fetch(new Request(`https://www.mkan.sd/__wa${path}`, { method, headers: { "x-mkan-wa": secret } }), env);
  return { status: res.status, forwarded: bridge.mock.calls.length > 0 };
}

describe("waAllowed", () => {
  it("lets message/sendMedia through for the mkan instance, like sendText", async () => {
    expect(await call("/message/sendMedia/mkan")).toEqual({ status: 200, forwarded: true });
    expect(await call("/message/sendText/mkan")).toEqual({ status: 200, forwarded: true });
  });
  it("never for another instance on the shared bridge", async () => {
    expect(await call("/message/sendMedia/hogwarts")).toEqual({ status: 404, forwarded: false });
    expect(await call("/message/sendMedia/mkan2")).toEqual({ status: 404, forwarded: false });
    expect(await call("/message/sendMedia/mkan/extra")).toEqual({ status: 404, forwarded: false });
  });
  it("and no other message call, or a wrong secret", async () => {
    expect(await call("/message/sendReaction/mkan")).toEqual({ status: 404, forwarded: false });
    expect(await call("/message/sendMedia/mkan", "POST", "wrong")).toEqual({ status: 404, forwarded: false });
  });
});
