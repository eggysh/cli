# Security Policy

## Supported Versions

Security updates are applied to the latest stable release (`main`). Always update `@eggysh/cli` to the latest version.

| Version | Supported |
| --- | --- |
| Latest release | ✅ |
| Older releases | ❌ |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues, discussions, or pull requests.

Report vulnerabilities privately via GitHub's **[Private Vulnerability Reporting](https://github.com/eggysh/cli/security/advisories/new)** ("Report a vulnerability" under the repository's **Security** tab) or via the **[Eggy Support Security Portal](https://support.eggy.sh/?tab=ticket&category=security)**.

- **Acknowledgement**: within **5 working days**
- **Remediation & coordinated advisory**: targeted within **14 days** for confirmed vulnerabilities

> Never include real GitHub Personal Access Tokens (`ghp_...`, `github_pat_...`) or installation tokens (`ghs_...`) in a report.

## Security Design

- Zero npm runtime dependencies (`node >= 24` built-in ESM + `fetch`).
- Resolves credentials strictly from `GH_TOKEN` / `GITHUB_TOKEN` or `gh auth token` (`execFileSync` with fixed arguments, never `shell: true`, and never via CLI `--token` flags exposed in `ps`).
- Enforces HTTPS on API endpoints, `redirect: "error"` so `Authorization` headers never follow HTTP redirects, and bounded `AbortSignal.timeout` on every request.
