# Dependency inventory and review

**Reviewed:** 19 December 2026  
**Scope:** Direct npm dependencies used by Increment A and the locked transitive dependency graph.  
**Review owner:** Bunsen Honeydew; independent security assurance by Worf.

## Direct dependencies

| Package | Locked version | Licence | Role | Source and review |
|---|---:|---|---|---|
| three | 0.180.0 | MIT | Runtime 3D renderer and math primitives | [npm package](https://www.npmjs.com/package/three/v/0.180.0); [upstream repository](https://github.com/mrdoob/three.js). Registry metadata and upstream package metadata identify the same project and MIT licence. The package has no runtime dependencies. |
| vite | 7.3.8 | MIT | Build-time bundler and static preview server | [npm package](https://www.npmjs.com/package/vite/v/7.3.8); [upstream repository](https://github.com/vitejs/vite). Registry metadata and upstream repository match. This version replaces 7.1.12 after npm audit identified Critical advisories in the earlier version. Vite is development-only and is not shipped as a runtime server. |
| playwright | 1.66.1 | Apache-2.0 | CI-only Chromium browser smoke tests | [npm package](https://www.npmjs.com/package/playwright/v/1.66.1); [upstream repository](https://github.com/microsoft/playwright). The package has one direct dependency, playwright-core, and is not included in either browser build. A verified SLSA provenance attestation is recorded for this release in [Open Source Insights](https://deps.dev/npm/playwright/1.66.1). |

## Supply-chain controls

- Direct dependency versions are exact in package.json; package-lock.json records the complete resolved graph, registry URLs and integrity hashes.
- CI uses npm ci from the committed lockfile and runs npm audit with Critical/High blocking.
- scripts/verify-licenses.mjs checks that every locked package has licence metadata and reports the licence distribution. The lockfile is the source of truth for transitive versions and licence declarations.
- No dependency is loaded from a runtime CDN. The browser application uses the locally bundled Three.js output.
- Playwright and its browser binaries are used only by CI; neither is shipped to players.
- Three.js and Vite are established upstream projects with matching npm registry and source-repository metadata. No separate SLSA attestation is asserted for the exact pinned releases in this inventory; their provenance is assessed through registry metadata, source repository identity, exact version pinning, lockfile integrity and CI auditing.
- Review the inventory and re-run the audit whenever a direct dependency or lockfile changes. A new dependency requires explicit licence and provenance review before adoption.

## Known limitations

npm audit is a vulnerability check, not a licence opinion or proof of package provenance. Licence metadata is supplied by package publishers and must be reviewed when a package introduces a non-permissive, dual or otherwise unfamiliar licence. This inventory records technical review evidence; it is not legal advice.
