# Zero-Cost CLI & Repository QA Setup — `@eggysh/cli`

1. **GitHub CLI Authentication (`$0`):**
   - Run `gh auth login` (or export `GH_TOKEN` / `GITHUB_TOKEN` in CI — never pass tokens via CLI arguments).
2. **Eggy GitHub App (`https://github.com/apps/eggysh`), CodeRabbit (`Free`), & Codecov (`Free`):**
   - `eggy create` automatically checks installation status via GitHub REST API, enables tokenless OIDC coverage upload in `.github/workflows/ci.yml`, and opens one-click installation links when `--auto-install-apps` is active.
3. **Package Distribution (`cli` — No Web Deployment Domain):**
   - `@eggysh/cli` ships the `eggy` binary (`./dist/cli.js`) via `.github/workflows/release.yml`, requesting cloud-signed annotated SemVer tags via `api.eggy.sh` (`@eggyshbot` Ed25519 `SSHSIG`, zero local user GPG), packing with `pnpm pack --out "%s-%v.tgz"`, attesting the tarball (`actions/attest`), publishing to GitHub Packages (`https://npm.pkg.github.com` via `--registry`) and `npmjs.com` (`https://registry.npmjs.org` via tokenless OIDC Trusted Publishing in `publish-npmjs`), and uploading the attested tarball to GitHub Releases.
   - **Tokenless `npmjs.com` OIDC Direct Publishing (1-Time CLI Setup, Forever Automated):** Run `eggy npm trust` once on Day 0 (automatically handles `npm login`, initial `0.0.1` bootstrap if `404`, and `npm trust github @eggysh/cli --repo eggysh/cli --file release.yml --allow-publish --allow-stage-publish -y` — zero manual `npmjs.com/.../access` browser steps). Direct `--allow-publish` is protected by Eggy's 0-bypass signed `main` Ruleset and 40-char SHA-pinned workflows; if `--staged-only` is intentionally chosen, `publish-npmjs` automatically falls back to `npm stage publish` and can be approved via `eggy npm approve`.
