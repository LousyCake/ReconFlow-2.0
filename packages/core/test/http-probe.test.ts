import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizeScope, probeHttp, type ResolvedAddress } from "../src/index.js";

const loop: ResolvedAddress = { address: "127.0.0.1", family: 4 };
const resolver = async () => [loop];

function startServer(handler: (path: string, res: ServerResponse) => void): Promise<Server> {
  const s = createServer((req, res) => handler(req.url ?? "/", res));
  return new Promise((r) => s.listen(0, "127.0.0.1", () => r(s)));
}
const portOf = (s: Server) => (s.address() as AddressInfo).port;
const closedPort = async () => {
  const s = await startServer(() => undefined);
  const p = portOf(s);
  await new Promise((r) => s.close(r));
  return p;
};

let vulnerable: Server;
let spa: Server;
let deadPort: number;

beforeAll(async () => {
  vulnerable = await startServer((path, res) => {
    switch (path) {
      case "/":
        res.writeHead(200, {
          "content-type": "text/html",
          server: "nginx/1.18.0",
          "x-powered-by": "PHP/7.4.3",
          "set-cookie": "PHPSESSID=abc123; path=/",
        });
        return res.end('<html><title>Shop</title><link href="/wp-content/x.css"></html>');
      case "/.env":
        res.writeHead(200, { "content-type": "text/plain" });
        return res.end("APP_KEY=base64:supersecretvalue\nDB_PASSWORD=hunter2\nDB_HOST=db\n");
      case "/.git/HEAD":
        res.writeHead(200, { "content-type": "text/plain" });
        return res.end("ref: refs/heads/main\n");
      case "/phpinfo.php":
        // Redirects to a login page are not exposures.
        res.writeHead(302, { location: "/login" });
        return res.end();
      case "/backup.zip":
        // 200 with HTML is a soft-404, not an archive.
        res.writeHead(200, { "content-type": "text/html" });
        return res.end("<html>Not found</html>");
      default:
        if (path.startsWith("/rf-missing-")) {
          res.writeHead(500, { "content-type": "text/html" });
          return res.end("<b>Fatal error</b>: Uncaught Exception in <b>/var/www/index.php</b> on line <b>12</b>");
        }
        res.writeHead(404);
        return res.end();
    }
  });
  // Single-page app: every path returns the same 200 body that *looks* like an env file.
  spa = await startServer((_p, res) => {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("APP_NAME=demo\nAPI_URL=/api\n");
  });
  deadPort = await closedPort();
});

afterAll(async () => {
  for (const s of [vulnerable, spa]) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});

const probe = (server: Server) => {
  const port = portOf(server);
  return probeHttp("app.lab.example.com", {
    scope: normalizeScope({ rootDomains: ["lab.example.com"], allowedCidrs: ["127.0.0.1/32"], allowedPorts: [port, deadPort] }),
    resolver,
    ports: { http: port, https: deadPort },
    timeoutMs: 3000,
  });
};

describe("probeHttp", () => {
  it("finds validated exposures, header gaps and technologies on a vulnerable host", async () => {
    const p = await probe(vulnerable);
    const ids = p.findings.map((f) => `${f.checkId}${f.location ? `@${f.location}` : ""}`);
    expect(ids).toEqual(
      expect.arrayContaining([
        "http.no-https",
        "http.csp-missing",
        "http.clickjacking-protection-missing",
        "http.nosniff-missing",
        "http.version-disclosure@server",
        "http.version-disclosure@x-powered-by",
        "http.error-disclosure@" + p.findings.find((f) => f.checkId === "http.error-disclosure")!.location,
        "exposure.env-file@/.env",
        "exposure.git@/.git/HEAD",
      ]),
    );
    expect(ids).not.toContain("exposure.phpinfo@/phpinfo.php");
    expect(ids).not.toContain("exposure.backup-archive@/backup.zip");
    expect(p.http?.title).toBe("Shop");
    expect(p.technologies.map((t) => t.name)).toEqual(expect.arrayContaining(["nginx", "PHP", "WordPress"]));
    expect(p.technologies.find((t) => t.name === "nginx")?.version).toBe("1.18.0");
  });

  it("never stores secret values from an exposed .env file", async () => {
    const p = await probe(vulnerable);
    const env = p.findings.find((f) => f.checkId === "exposure.env-file")!;
    const serialized = JSON.stringify(env);
    expect(serialized).toContain("DB_PASSWORD");
    expect(serialized).not.toContain("hunter2");
    expect(serialized).not.toContain("supersecretvalue");
  });

  it("reports no exposures on a catch-all server even when content looks valid", async () => {
    const p = await probe(spa);
    expect(p.catchAll).toBe(true);
    expect(p.findings.filter((f) => f.checkId.startsWith("exposure."))).toEqual([]);
  });

  it("returns an empty profile for an unreachable host", async () => {
    const p = await probeHttp("down.lab.example.com", {
      scope: normalizeScope({ rootDomains: ["lab.example.com"], allowedCidrs: ["127.0.0.1/32"], allowedPorts: [deadPort] }),
      resolver,
      ports: { http: deadPort, https: deadPort },
      timeoutMs: 2000,
    });
    expect(p.http).toBeNull();
    expect(p.https).toBeNull();
    expect(p.findings).toEqual([]);
    expect(p.errors.length).toBe(2);
  });
});
