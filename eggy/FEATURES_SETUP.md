# Zero-Cost CLI & Repository QA Setup — `@eggysh/cli`

1. **GitHub CLI Authentication (`$0`):**
   - Run `gh auth login` (or export `GH_TOKEN` / `GITHUB_TOKEN` in CI — never pass tokens via CLI arguments).
2. **Eggy GitHub App (`https://github.com/apps/eggysh`), CodeRabbit (`Free`), & Codecov (`Free`):**
   - `eggy create` automatically checks installation status via GitHub REST API, enables tokenless OIDC coverage upload in `.github/workflows/ci.yml`, and opens one-click installation links when `--auto-install-apps` is active.
3. **Package Distribution (`cli` — No Web Deployment Domain):**
   - `@eggysh/cli` ships the `eggy` binary (`./dist/cli.js`) via `.github/workflows/release.yml`, requesting cloud-signed annotated SemVer tags via `api.eggy.sh` (`@eggyshbot` Ed25519 `SSHSIG`, zero local user GPG), packing with `pnpm pack --out "%s-%v.tgz"`, attesting the tarball (`actions/attest`), publishing to GitHub Packages (`https://npm.pkg.github.com` via `--registry`) and `npmjs.com` (`https://registry.npmjs.org` via tokenless OIDC Trusted Publishing in `publish-npmjs`), and uploading the attested tarball to GitHub Releases.
   - **Tokenless `npmjs.com` OIDC Direct Publishing & Stage Fallback:** Enable **Allowed actions -> `Allow npm publish` (Direct publishing)** on `https://www.npmjs.com/package/@eggysh/cli/access` (or `npm trust github @eggysh/cli --repo eggysh/cli --file release.yml --allow-publish --allow-stage-publish -y`) for hands-free direct publishing with the green Sigstore Provenance badge; if a repository keeps npm's default `npm stage publish`-only policy, `publish-npmjs` automatically falls back to `npm stage publish` instead of failing on `403 OIDC permission denied for this action`.
