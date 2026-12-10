import { describe, expect, it } from "vitest";
import { handle } from "../src/app.js";

// Requests that must be answered before any network call: input errors and headers.
async function call(path: string) {
  const out: { code: number; headers: Record<string, string>; body: string } = { code: 0, headers: {}, body: "" };
  const res: any = {
    writeHead(code: number, h: Record<string, string>) { out.code = code; out.headers = h; },
    end(b: unknown) { out.body = String(b ?? ""); },
  };
  await handle({ url: path, headers: {} } as any, res);
  return out;
}
const JUP = "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN";

describe("http handler", () => {
  it("rejects unknown failure drills, including Object.prototype keys", async () => {
    for (const s of ["constructor", "toString", "__proto__", "bogus"]) {
      const r = await call(`/api/haircut/${JUP}?simulate=${s}&preview=1`);
      expect(r.code).toBe(400);
      expect(JSON.parse(r.body).error).toContain("simulate");
    }
  });

  it("answers a malformed percent escape with 400, not an upstream failure", async () => {
    expect((await call("/api/haircut/%E0%A4%A")).code).toBe(400);
    expect((await call("/api/bag/%E0%A4%A")).code).toBe(400);
  });

  it("routes through the Vercel __p rewrite and sets security headers", async () => {
    const r = await call("/api/index?__p=/api/health");
    expect(r.code).toBe(200);
    expect(r.headers["x-content-type-options"]).toBe("nosniff");
    expect(r.headers["cache-control"]).toBe("no-store");
  });

  it("keeps errors out of the CDN cache", async () => {
    const r = await call("/api/leaderboard?position=5");
    expect(r.code).toBe(400);
    expect(r.headers["cache-control"]).toBe("no-store");
  });
});
