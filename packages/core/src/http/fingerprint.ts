import type { Confidence } from "../model/types.js";
import type { SafeFetchResult } from "../net/safe-fetch.js";
import { header } from "./headers.js";

export interface Technology {
  name: string;
  category: string;
  version?: string;
  confidence: Confidence;
  /** What was observed, e.g. "header server: nginx/1.24.0". */
  evidence: string;
}

interface Rule {
  name: string;
  category: string;
  header?: [string, RegExp];
  cookie?: RegExp;
  body?: RegExp;
  confidence: Confidence;
}

/** Version is captured from group 1 when present. Only observable evidence; no guessing. */
const RULES: Rule[] = [
  { name: "nginx", category: "Web server", header: ["server", /nginx(?:\/([\d.]+))?/i], confidence: "confirmed" },
  { name: "Apache HTTP Server", category: "Web server", header: ["server", /apache(?:\/([\d.]+))?/i], confidence: "confirmed" },
  { name: "Microsoft IIS", category: "Web server", header: ["server", /microsoft-iis(?:\/([\d.]+))?/i], confidence: "confirmed" },
  { name: "LiteSpeed", category: "Web server", header: ["server", /litespeed/i], confidence: "confirmed" },
  { name: "Caddy", category: "Web server", header: ["server", /caddy/i], confidence: "confirmed" },
  { name: "Cloudflare", category: "CDN", header: ["cf-ray", /./], confidence: "confirmed" },
  { name: "Amazon CloudFront", category: "CDN", header: ["x-amz-cf-id", /./], confidence: "confirmed" },
  { name: "Fastly", category: "CDN", header: ["x-served-by", /cache-/i], confidence: "firm" },
  { name: "Akamai", category: "CDN", header: ["server", /akamai/i], confidence: "confirmed" },
  { name: "Vercel", category: "PaaS", header: ["x-vercel-id", /./], confidence: "confirmed" },
  { name: "Netlify", category: "PaaS", header: ["x-nf-request-id", /./], confidence: "confirmed" },
  { name: "PHP", category: "Language", header: ["x-powered-by", /php(?:\/([\d.]+))?/i], confidence: "confirmed" },
  { name: "PHP", category: "Language", cookie: /^PHPSESSID=/i, confidence: "firm" },
  { name: "ASP.NET", category: "Framework", header: ["x-powered-by", /asp\.net/i], confidence: "confirmed" },
  { name: "ASP.NET", category: "Framework", cookie: /^ASP\.NET_SessionId=/i, confidence: "firm" },
  { name: "Express", category: "Framework", header: ["x-powered-by", /express/i], confidence: "confirmed" },
  { name: "Java servlet container", category: "Language", cookie: /^JSESSIONID=/i, confidence: "firm" },
  { name: "Laravel", category: "Framework", cookie: /^laravel_session=/i, confidence: "firm" },
  { name: "Django", category: "Framework", cookie: /^csrftoken=/i, confidence: "tentative" },
  { name: "WordPress", category: "CMS", body: /<meta name="generator" content="WordPress ?([\d.]+)?/i, confidence: "confirmed" },
  { name: "WordPress", category: "CMS", body: /\/wp-(?:content|includes)\//i, confidence: "firm" },
  { name: "Drupal", category: "CMS", header: ["x-generator", /drupal ?([\d.]+)?/i], confidence: "confirmed" },
  { name: "Joomla", category: "CMS", body: /<meta name="generator" content="Joomla/i, confidence: "confirmed" },
  { name: "Next.js", category: "Framework", body: /<script id="__NEXT_DATA__"/i, confidence: "confirmed" },
  { name: "Next.js", category: "Framework", header: ["x-powered-by", /next\.js/i], confidence: "confirmed" },
  { name: "Nuxt", category: "Framework", body: /window\.__NUXT__/i, confidence: "firm" },
  { name: "Angular", category: "Framework", body: /ng-version="([\d.]+)"/i, confidence: "confirmed" },
  { name: "Grafana", category: "Application", body: /<title>Grafana<\/title>/i, confidence: "firm" },
  { name: "Jenkins", category: "Application", header: ["x-jenkins", /([\d.]+)/], confidence: "confirmed" },
  { name: "Kibana", category: "Application", header: ["kbn-name", /./], confidence: "confirmed" },
];

export function fingerprint(res: SafeFetchResult): Technology[] {
  const found = new Map<string, Technology>();
  const body = res.body.toString("utf8");
  const rawCookies = res.headers["set-cookie"];
  const cookies = rawCookies === undefined ? [] : Array.isArray(rawCookies) ? rawCookies : [rawCookies];

  for (const rule of RULES) {
    let match: RegExpExecArray | null = null;
    let evidence = "";
    if (rule.header) {
      const v = header(res.headers, rule.header[0]);
      if (v) match = rule.header[1].exec(v);
      if (match) evidence = `header ${rule.header[0]}: ${v!.slice(0, 80)}`;
    } else if (rule.cookie) {
      const c = cookies.find((x) => rule.cookie!.test(x));
      if (c) {
        match = [c] as unknown as RegExpExecArray;
        evidence = `cookie ${c.split("=")[0]}`;
      }
    } else if (rule.body) {
      match = rule.body.exec(body);
      if (match) evidence = `body: ${match[0].slice(0, 80)}`;
    }
    if (!match) continue;

    const version = match[1];
    const existing = found.get(rule.name);
    const rank = { confirmed: 3, firm: 2, tentative: 1 };
    if (!existing || rank[rule.confidence] > rank[existing.confidence] || (!existing.version && version)) {
      found.set(rule.name, {
        name: rule.name,
        category: rule.category,
        ...(version ?? existing?.version ? { version: version ?? existing!.version! } : {}),
        confidence: existing && rank[existing.confidence] > rank[rule.confidence] ? existing.confidence : rule.confidence,
        evidence,
      });
    }
  }
  return [...found.values()];
}
