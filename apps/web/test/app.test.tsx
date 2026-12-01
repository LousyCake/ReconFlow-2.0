// @vitest-environment happy-dom
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App, makeQueryClient } from "../src/App";
import { AuthProvider } from "../src/auth";

const scope = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Corp web",
  rootDomains: ["example.com"],
  excludedHosts: [],
  allowedCidrs: [],
  httpPorts: [80, 443],
  authorizationNote: "Approved by CISO, ticket SEC-42",
  authorizedAt: "2026-11-01T10:00:00Z",
  createdAt: "2026-11-01T10:00:00Z",
  updatedAt: "2026-11-01T10:00:00Z",
};
const scan = {
  id: "22222222-2222-4222-8222-222222222222",
  scopeId: scope.id,
  scopeName: "Corp web",
  status: "completed",
  config: { modules: { passive: true, bruteforce: true, http: true, tls: true, ports: false }, ports: [443], concurrency: 5, timeoutMs: 10000, maxHosts: 500 },
  progress: 100,
  stage: "completed",
  stats: { hosts: 7, liveHosts: 5, findings: 3, newFindings: 1, bySeverity: { critical: 0, high: 1, medium: 1, low: 1, info: 0 }, exposureScore: 30 },
  error: null,
  cancelRequested: false,
  retryOf: null,
  createdAt: "2026-11-30T10:00:00Z",
  startedAt: "2026-11-30T10:00:00Z",
  finishedAt: "2026-11-30T10:02:00Z",
  job: { attempts: 1, status: "done", lastError: null },
};
const finding = {
  id: "33333333-3333-4333-8333-333333333333",
  scopeId: scope.id,
  checkId: "exposure.env-file",
  title: "Environment file (.env) exposed",
  severity: "high",
  confidence: "confirmed",
  asset: "www.example.com",
  location: "/.env",
  detectionMethod: "GET /.env returned 200",
  description: "A .env file is publicly readable.",
  remediation: "Remove it and rotate credentials.",
  evidence: { summary: "Variable names (values not stored): DB_PASSWORD" },
  references: [],
  status: "open",
  statusNote: null,
  firstSeen: "2026-11-30T10:01:00Z",
  lastSeen: "2026-11-30T10:01:00Z",
  resolvedAt: null,
  occurrences: 1,
};

type Call = { url: string; method: string; body: unknown };
let calls: Call[];

function mockFetch(auth = { setupRequired: false, authenticated: true }) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = String(input);
      const method = init.method ?? "GET";
      calls.push({ url, method, body: init.body ? JSON.parse(String(init.body)) : undefined });
      const path = url.split("?")[0];
      const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
      if (path === "/api/auth/status") return json({ ...auth, user: auth.authenticated ? { id: "u1", username: "operator" } : null, csrfToken: auth.authenticated ? "csrf-1" : null });
      if (path === "/api/overview")
        return json({
          openBySeverity: { critical: 0, high: 1, medium: 1, low: 1, info: 0 },
          findingsByStatus: { open: 3 },
          assets: { total: 7, byKind: { subdomain: 6, domain: 1 }, byStatus: { verified: 5 } },
          scopes: [{ id: scope.id, name: scope.name, rootDomains: scope.rootDomains }],
          recentScans: [scan],
          topFindings: [finding],
          trend: [{ scanId: scan.id, finishedAt: scan.finishedAt, findings: 3, exposureScore: 30 }],
        });
      if (path === "/api/overview/intel")
        return json({ hostRisk: [{ host: "www.example.com", counts: { critical: 0, high: 1, medium: 0, low: 0, info: 0 } }], topChecks: [{ checkId: finding.checkId, title: finding.title, severity: "high", count: 1, hosts: 1 }], certificates: [], activity: [] });
      if (path === "/api/findings/facets") return json({ byStatus: { open: 1 }, openBySeverity: { critical: 0, high: 1, medium: 0, low: 0, info: 0 } });
      if (path === "/api/scopes" && method === "GET") return json([scope]);
      if (path === "/api/scopes" && method === "POST") return json(scope, 201);
      if (path === "/api/scans" && method === "GET") return json([scan]);
      if (path === "/api/scans" && method === "POST") return json({ ...scan, id: "44444444-4444-4444-8444-444444444444", status: "queued" }, 201);
      if (path?.startsWith("/api/scans/") && path.endsWith("/diff")) return json({ scanId: scan.id, baseScanId: null, newAssets: [], disappearedAssets: [], newFindings: [], fixedFindings: [] });
      if (path?.startsWith("/api/scans/")) return json(scan);
      if (path === "/api/findings") return json({ total: 1, items: [finding] });
      if (path === `/api/findings/${finding.id}`) return method === "PATCH" ? json({ ...finding, status: "accepted_risk" }) : json(finding);
      if (path === "/api/assets") return json({ total: 1, items: [{ id: "a1", scopeId: scope.id, kind: "subdomain", value: "www.example.com", status: "verified", sources: ["crt.sh"], data: { addresses: ["93.184.215.14"], technologies: [{ name: "nginx", category: "Web server", version: "1.25.3", confidence: "confirmed", evidence: "header server" }] }, firstSeen: scan.createdAt, lastSeen: scan.finishedAt, openFindings: 1 }] });
      if (path === "/api/settings") return json({ defaultModules: scan.config.modules, defaultConcurrency: 5, defaultTimeoutMs: 10000, reportAuthor: "" });
      if (path === "/api/audit") return json({ total: 1, items: [{ id: "x", at: scan.createdAt, userId: "u1", action: "scan.create", target: scan.id, ip: "127.0.0.1", details: {} }] });
      return json({ error: "not_found", message: "Not found" }, 404);
    }),
  );
}

const renderAt = (path: string) =>
  render(
    <QueryClientProvider client={makeQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => mockFetch());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("auth gate", () => {
  it("shows first-run setup when no account exists", async () => {
    mockFetch({ setupRequired: true, authenticated: false });
    renderAt("/");
    expect(await screen.findByText("Create operator account")).toBeTruthy();
  });
  it("shows sign-in when unauthenticated", async () => {
    mockFetch({ setupRequired: false, authenticated: false });
    renderAt("/findings");
    expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
  });
});

describe("pages render real API data", () => {
  it.each([
    ["/", "Open findings"],
    ["/assets", "www.example.com"],
    ["/findings", "Environment file (.env) exposed"],
    ["/scans", "Corp web"],
    [`/scans/${scan.id}`, "Changes since previous scan"],
    ["/scopes", "Approved by CISO, ticket SEC-42"],
    ["/reports", "Download PDF"],
    ["/settings", "scan.create"],
  ])("%s", async (path, text) => {
    renderAt(path);
    expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
  });
});

describe("interactions", () => {
  it("severity filter is sent to the API", async () => {
    renderAt("/findings");
    await screen.findByText("Environment file (.env) exposed");
    fireEvent.click(screen.getByRole("button", { name: /^critical/i }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("/api/findings") && c.url.includes("severity=critical"))).toBe(true));
  });

  it("triage requires a justification and sends the CSRF token", async () => {
    renderAt(`/findings?id=${finding.id}`);
    const update = await screen.findByRole("button", { name: "Update finding" });
    fireEvent.click(screen.getByRole("radio", { name: "Accepted Risk" }));
    expect((update as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Justification/), { target: { value: "Compensating control in place" } });
    expect((update as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(update);
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ status: "accepted_risk", note: "Compensating control in place" }));
    const patch = (fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls.find(([, i]) => i?.method === "PATCH")!;
    expect((patch[1].headers as Record<string, string>)["x-csrf-token"]).toBe("csrf-1");
  });

  it("scope creation is blocked until authorization is confirmed", async () => {
    renderAt("/scopes?new=1");
    const dialog = await screen.findByRole("dialog");
    const create = within(dialog).getByRole("button", { name: "Create scope" }) as HTMLButtonElement;
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Lab" } });
    fireEvent.change(within(dialog).getByLabelText(/Root domains/), { target: { value: "lab.example.com" } });
    fireEvent.change(within(dialog).getByLabelText(/Authorization statement/), { target: { value: "My own lab domain" } });
    expect(create.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("checkbox"));
    expect(create.disabled).toBe(false);
    fireEvent.click(create);
    await waitFor(() => expect(calls.find((c) => c.method === "POST" && c.url === "/api/scopes")?.body).toMatchObject({ rootDomains: ["lab.example.com"], authorizationConfirmed: true }));
  });

  it("new scan posts the selected modules and validates ports", async () => {
    renderAt("/scans?new=1");
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText(/Authorization on record/);
    fireEvent.click(within(dialog).getByLabelText(/TCP port scan/));
    fireEvent.change(within(dialog).getByLabelText(/Ports/), { target: { value: "22, 99999" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Start scan" }));
    expect(await within(dialog).findByText(/between 1 and 65535/)).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/Ports/), { target: { value: "22, 443" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Start scan" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST" && c.url === "/api/scans")?.body).toMatchObject({ scopeId: scope.id, config: { modules: { ports: true }, ports: [22, 443] } }),
    );
  });
});
