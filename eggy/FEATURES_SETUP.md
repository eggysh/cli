# Zero-Cost CLI & Repository QA Setup — `@eggysh/cli`

1. **GitHub CLI Authentication (`$0`):**
   - Run `gh auth login` (or export `GH_TOKEN` / `GITHUB_TOKEN` in CI — never pass tokens via CLI arguments).
2. **Eggy GitHub App (`https://github.com/apps/eggysh`), CodeRabbit (`Free`), & Codecov (`Free`):**
   - `eggy create` automatically checks installation status via GitHub REST API, enables tokenless OIDC coverage upload in `.github/workflows/ci.yml`, and opens one-click installation links when `--auto-install-apps` is active.
3. **Package Distribution (`cli` — No Web Deployment Domain):**
   - `@eggysh/cli` ships the `eggy` binary (`./dist/cli.js`) via `.github/workflows/release.yml`, packing with `pnpm pack --out "%s-%v.tgz"`, attesting the tarball (`actions/attest`), publishing to GitHub Packages (`https://npm.pkg.github.com` via `--registry`) and `npmjs.com` (`https://registry.npmjs.org` via OIDC Trusted Publishing / `NPM_TOKEN` in `publish-npmjs`), and uploading the attested tarball to GitHub Releases.
