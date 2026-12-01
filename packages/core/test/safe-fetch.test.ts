import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  GuardError,
  normalizeScope,
  resolveAndValidate,
  safeFetch,
  type ResolvedAddress,
  type Resolver,
} from "../src/index.js";

/**
 * A real HTTP server on 127.0.0.1 stands in for an authorized lab target.
 * Loopback is blocked by default, so tests explicitly allowlist 127.0.0.1/32,
 * exactly as an operator would allowlist their own lab network.
 */
let server: Server;
let port: number;
const hits: string[] = [];

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
const routes: Record<string, Handler> = {
  "/ok": (_req, res) => res.end("hello"),
  "/big": (_req, res) => res.end("A".repeat(1024 * 1024)),
  "/hang": () => undefined,
  "/to-metadata": (_req, res) => redirect(res, "http://169.254.169.254/latest/meta-data/"),
  "/to-outscope": (_req, res) => redirect(res, `http://attacker.net:${port}/ok`),
  "/to-inscope": (_req, res) => redirect(res, `http://www.lab.example.com:${port}/ok`),
  "/to-file": (_req, res) => redirect(res, "file:///etc/passwd"),
  "/to-creds": (_req, res) => redirect(res, `http://user:pass@lab.example.com:${port}/ok`),
  "/to-bad-port": (_req, res) => redirect(res, "http://lab.example.com:22/"),
  "/to-decimal-ip": (_req, res) => redirect(res, `http://2852039166:${port}/`), // = 169.254.169.254
  "/loop": (_req, res) => redirect(res, "/loop"),
};

function redirect(res: ServerResponse, location: string) {
  res.writeHead(302, { location });
  res.end();
}

beforeAll(async () => {
  server = createServer((req, res) => {
    hits.push(req.url ?? "");
    const handler = routes[req.url ?? ""];
    if (handler) handler(req, res);
    else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const loopback: ResolvedAddress = { address: "127.0.0.1", family: 4 };

/** Resolver returning a scripted sequence of answers and counting calls. */
function scriptedResolver(answers: ResolvedAddress[][]): Resolver & { calls: string[] } {
  const calls: string[] = [];
  const fn = (async (host: string) => {
    calls.push(host);
    return answers[Math.min(calls.length - 1, answers.length - 1)] ?? [];
  }) as Resolver & { calls: string[] };
  fn.calls = calls;
  return fn;
}

const labScope = () =>
  normalizeScope({
    rootDomains: ["lab.example.com"],
    allowedCidrs: ["127.0.0.1/32"],
    allowedPorts: [port],
  });

const expectGuard = async (p: Promise<unknown>, code: string) => {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(GuardError);
  expect((err as GuardError).code).toBe(code);
};

describe("safeFetch basics", () => {
  it("fetches an in-scope, allowlisted target", async () => {
    const res = await safeFetch(`http://lab.example.com:${port}/ok`, {
      scope: labScope(),
      resolver: scriptedResolver([[loopback]]),
    });
    expect(res.status).toBe(200);
    expect(res.body.toString()).toBe("hello");
    expect(res.remoteAddress).toBe("127.0.0.1");
  });

  it("caps the retained body and never buffers the full response", async () => {
    const res = await safeFetch(`http://lab.example.com:${port}/big`, {
      scope: labScope(),
      resolver: scriptedResolver([[loopback]]),
      maxBodyBytes: 1024,
    });
    expect(res.body.length).toBe(1024);
    expect(res.bodyTruncated).toBe(true);
  });

  it("times out on a hanging server", async () => {
    await expectGuard(
      safeFetch(`http://lab.example.com:${port}/hang`, {
        scope: labScope(),
        resolver: scriptedResolver([[loopback]]),
        timeoutMs: 300,
      }),
      "TIMEOUT",
    );
  });
});

describe("SSRF protections", () => {
  it("blocks loopback when it is not allowlisted", async () => {
    const scope = normalizeScope({ rootDomains: ["lab.example.com"], allowedPorts: [port] });
    await expectGuard(
      safeFetch(`http://lab.example.com:${port}/ok`, { scope, resolver: scriptedResolver([[loopback]]) }),
      "BLOCKED_ADDRESS",
    );
  });

  it("blocks hosts outside the scope before resolving them", async () => {
    const resolver = scriptedResolver([[loopback]]);
    await expectGuard(safeFetch(`http://attacker.net:${port}/ok`, { scope: labScope(), resolver }), "OUT_OF_SCOPE");
    expect(resolver.calls).toHaveLength(0);
  });

  it.each([
    "http://127.0.0.1/",
    "http://0x7f.1/",
    "http://2130706433/",
    "http://[::1]/",
    "http://[::ffff:169.254.169.254]/",
    "http://169.254.169.254/latest/meta-data/",
  ])("blocks IP-literal URL %s without an allowlist", async (url) => {
    const scope = normalizeScope({ rootDomains: ["lab.example.com"] });
    const err = await safeFetch(url, { scope }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GuardError);
    expect(["BLOCKED_ADDRESS", "OUT_OF_SCOPE"]).toContain((err as GuardError).code);
  });

  it("blocks a public IP literal that is outside the allowlist", async () => {
    await expectGuard(safeFetch(`http://8.8.8.8:${port}/`, { scope: labScope() }), "OUT_OF_SCOPE");
  });

  it.each(["file:///etc/passwd", "ftp://lab.example.com/", "gopher://lab.example.com/"])(
    "blocks scheme %s",
    async (url) => {
      await expectGuard(safeFetch(url, { scope: labScope() }), "BLOCKED_SCHEME");
    },
  );

  it("blocks non-authorized ports", async () => {
    await expectGuard(safeFetch("http://lab.example.com:6379/", { scope: labScope() }), "BLOCKED_PORT");
  });

  it("blocks URLs with embedded credentials", async () => {
    await expectGuard(
      safeFetch(`http://a:b@lab.example.com:${port}/ok`, { scope: labScope() }),
      "INVALID_TARGET",
    );
  });

  it("rejects mixed DNS answers containing any disallowed address", async () => {
    const resolver = scriptedResolver([[{ address: "8.8.8.8", family: 4 }, { address: "10.0.0.5", family: 4 }]]);
    await expectGuard(resolveAndValidate("lab.example.com", {}, resolver), "BLOCKED_ADDRESS");
  });

  it("reports hosts with no DNS records", async () => {
    await expectGuard(resolveAndValidate("lab.example.com", {}, scriptedResolver([[]])), "DNS_NO_RECORDS");
  });
});

describe("DNS rebinding", () => {
  it("connects to the validated address and never re-resolves", async () => {
    // First answer passes validation; a rebinding attacker would flip the second answer
    // to an internal address (and here, to an address nothing listens on).
    const resolver = scriptedResolver([[loopback], [{ address: "10.0.0.1", family: 4 }]]);
    const res = await safeFetch(`http://lab.example.com:${port}/ok`, { scope: labScope(), resolver });
    expect(res.status).toBe(200);
    expect(res.remoteAddress).toBe("127.0.0.1");
    expect(resolver.calls).toEqual(["lab.example.com"]);
  });

  it("ignores the OS resolver for the connection (pinned lookup)", async () => {
    // lab.example.com does not resolve to 127.0.0.1 in public DNS; success proves the pin is used.
    const res = await safeFetch(`http://lab.example.com:${port}/ok`, {
      scope: labScope(),
      resolver: scriptedResolver([[loopback]]),
    });
    expect(res.body.toString()).toBe("hello");
  });
});

describe("redirect validation", () => {
  const fetchPath = (path: string, resolver = scriptedResolver([[loopback]])) =>
    safeFetch(`http://lab.example.com:${port}${path}`, { scope: labScope(), resolver });

  it("follows an in-scope redirect and records the chain", async () => {
    const resolver = scriptedResolver([[loopback]]);
    const res = await fetchPath("/to-inscope", resolver);
    expect(res.status).toBe(200);
    expect(res.finalUrl).toBe(`http://www.lab.example.com:${port}/ok`);
    expect(res.redirects).toHaveLength(1);
    expect(resolver.calls).toEqual(["lab.example.com", "www.lab.example.com"]);
  });

  it.each([
    ["/to-metadata", "cloud metadata"],
    ["/to-outscope", "out-of-scope host"],
    ["/to-file", "file scheme"],
    ["/to-creds", "embedded credentials"],
    ["/to-bad-port", "unauthorized port"],
    ["/to-decimal-ip", "decimal IP encoding"],
  ])("refuses redirect %s (%s)", async (path) => {
    await expectGuard(fetchPath(path), "REDIRECT_BLOCKED");
  });

  it("stops redirect loops", async () => {
    await expectGuard(
      safeFetch(`http://lab.example.com:${port}/loop`, {
        scope: labScope(),
        resolver: scriptedResolver([[loopback]]),
        maxRedirects: 3,
      }),
      "TOO_MANY_REDIRECTS",
    );
  });

  it("never requests the blocked redirect target", async () => {
    hits.length = 0;
    await fetchPath("/to-metadata").catch(() => undefined);
    expect(hits).toEqual(["/to-metadata"]);
  });
});
