# Diagrams

| Source | Rendered | Shows |
|---|---|---|
| [system-architecture.mmd](system-architecture.mmd) | [svg](system-architecture.svg) | Components, process boundary, external services |
| [scan-lifecycle.mmd](scan-lifecycle.mmd) | [svg](scan-lifecycle.svg) | From scope authorization to persisted, scored findings, incl. failure paths |
| [network-security-flow.mmd](network-security-flow.mmd) | [svg](network-security-flow.svg) | Outbound request guard (SSRF / DNS rebinding / redirects) |
| [deployment-architecture.mmd](deployment-architecture.mmd) | [svg](deployment-architecture.svg) | Native vs Docker Compose, ports, networks, volumes |
| [data-flow.mmd](data-flow.mmd) | [svg](data-flow.svg) | Inputs, stores, outputs and trust boundaries |

The `.mmd` files are the source of truth and render directly on GitHub. The SVGs are standalone
(no HTML labels, intrinsic size, opaque background) and were produced with Mermaid 12.3 in
headless Chrome with `htmlLabels: false`, `theme: "dark"`, `flowchart.wrappingWidth: 280`.
Any Mermaid renderer works, for example:

```bash
npx -y @mermaid-js/mermaid-cli -i system-architecture.mmd -o system-architecture.svg -t dark -b "#0d0f13"
```

When code changes affect a diagram (new stage, port, network or control), update the `.mmd`
in the same commit and re-render.
