/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import { validateBackendConfiguration } from '../backend-preset.js'
import {
  validateTesterFeatureConfiguration,
} from '../features-preset.js'
import {
  DEFAULT_COMMIT_TYPES,
  extractVersionedBranchStem,
  GitOpsError,
  parseAllowedTypes,
  parseAuthorAssociations,
  validateBranchName,
} from '../gitops.js'
import { normalizeBrokerUrl } from '../oidc-client.js'
import {
  projectHasBackend,
  projectHasWebFrontend,
  projectPublishesGitHubMarketplace,
  projectPublishesNpmPackage,
  validateProjectType,
  validateShadcnConfiguration,
} from '../shadcn-preset.js'
import {
  PUBLISHED_ACTION_REFS,
  resolveEffectiveScaffoldingDependabotConfig,
  validateGitHubOwnerHandle,
  validateRequiredCheckName,
  type EggyUserConfiguration,
  type GeneratedConfigFile,
} from './action-pins-and-config.js'

const SAFE_AUDIENCE_RE = /^[\x21-\x7e]{1,512}$/

export function normalizeSafeBranches(cfg: EggyUserConfiguration): {
  mainBranch: string
  devBranch: string
  hotfixBranch: string | null
} {
  const mainBranch = validateBranchName(cfg.mainBranch || 'main', 'main-branch')
  const devBranch = validateBranchName(cfg.devBranch || 'dev', 'dev-branch')
  const rawHotfix = String(cfg.hotfixBranch ?? '').trim()
  const hotfixBranch =
    !rawHotfix || rawHotfix.toLowerCase() === 'none'
      ? null
      : extractVersionedBranchStem(rawHotfix, 'hotfix-branch')
  return { mainBranch, devBranch, hotfixBranch }
}

function renderActionBranchInputs(cfg: EggyUserConfiguration, indent = '          '): string {
  const { mainBranch, devBranch, hotfixBranch } = normalizeSafeBranches(cfg)
  const validTypes = parseAllowedTypes(cfg.allowedTypes)
  const validChecks = cfg.requiredChecks.map(validateRequiredCheckName)
  const safeTimeout = Math.min(120_000, Math.max(1000, Math.floor(Number(cfg.timeoutMs) || 15_000)))

  const lines: string[] = []
  if (mainBranch !== 'main') lines.push(`${indent}main-branch: ${JSON.stringify(mainBranch)}`)
  if (devBranch !== 'dev') lines.push(`${indent}dev-branch: ${JSON.stringify(devBranch)}`)
  if ((hotfixBranch ?? 'none') !== 'hotfix') {
    lines.push(`${indent}hotfix-branch: ${JSON.stringify(hotfixBranch ?? 'none')}`)
  }
  if (validTypes.join(',') !== DEFAULT_COMMIT_TYPES.join(',')) {
    lines.push(`${indent}allowed-types: ${JSON.stringify(validTypes.join(','))}`)
  }
  if (!cfg.syncFloatingTags) {
    lines.push(`${indent}sync-floating-tags: "false"`)
  }
  if (validChecks.length > 0) {
    lines.push(`${indent}required-checks: ${JSON.stringify(validChecks.join(','))}`)
  }
  if (safeTimeout !== 15000) {
    lines.push(`${indent}timeout-ms: "${safeTimeout}"`)
  }
  return lines.join('\n')
}

function renderTokenSetupWithBlock(cfg: EggyUserConfiguration, defaultBroker: string, indent = '        '): string {
  const inputs: string[] = []
  const rawBroker = cfg.brokerUrl.trim()
  if (rawBroker) {
    const validBroker = normalizeBrokerUrl(rawBroker)
    if (validBroker !== defaultBroker) {
      inputs.push(`${indent}  broker-url: ${JSON.stringify(validBroker)}`)
    }
  }
  const rawAudience = cfg.audience.trim()
  if (rawAudience) {
    if (!SAFE_AUDIENCE_RE.test(rawAudience)) {
      throw new GitOpsError('Invalid OIDC audience input.')
    }
    inputs.push(`${indent}  audience: ${JSON.stringify(rawAudience)}`)
  }
  if (!cfg.revokeOnPost) {
    inputs.push(`${indent}  revoke: "false"`)
  }
  const safeTimeout = Math.min(120_000, Math.max(1000, Math.floor(Number(cfg.timeoutMs) || 15_000)))
  if (safeTimeout !== 15000) {
    inputs.push(`${indent}  timeout-ms: "${safeTimeout}"`)
  }
  return inputs.length > 0 ? `\n${indent}with:\n${inputs.join('\n')}` : ''
}

export function buildWorkflowFiles(cfg: EggyUserConfiguration): GeneratedConfigFile[] {
  const files: GeneratedConfigFile[] = []
  const { mainBranch, devBranch } = normalizeSafeBranches(cfg)
  const validOwner = validateGitHubOwnerHandle(cfg.owner || 'eggysh')
  const projectType = validateProjectType(cfg.projectType ?? 'general')
  const hasFrontend = projectHasWebFrontend(projectType)
  const validShadcn = hasFrontend ? validateShadcnConfiguration(cfg.shadcn ?? {}) : null
  const hasNextJs = Boolean(validShadcn && validShadcn.template === 'next')
  const hasBackend = projectHasBackend(projectType)
  const validBackend = hasBackend ? validateBackendConfiguration(cfg.backend ?? {}) : null
  const presetVerifySteps = [
    '      - run: node scripts/verify-production-readiness.mjs',
    ...(projectPublishesGitHubMarketplace(projectType)
      ? ['      - run: node scripts/verify-marketplace-readiness.mjs']
      : []),
    ...(hasFrontend ? ['      - run: node scripts/verify-design-system.mjs'] : []),
    ...(hasNextJs ? ['      - run: node scripts/verify-nextjs-best-practices.mjs'] : []),
    ...(hasBackend ? ['      - run: node scripts/verify-backend-architecture.mjs'] : []),
    ...(validBackend && validBackend.database !== 'none' && validBackend.orm === 'prisma'
      ? [
          validBackend.monorepo
            ? '      - run: pnpm --filter api exec prisma generate'
            : '      - run: pnpm exec prisma generate'
        ]
      : [])
  ]
  const extraVerifyBlock = presetVerifySteps.length > 0 ? `${presetVerifySteps.join('\n')}\n` : ''
  const validTester = validateTesterFeatureConfiguration(cfg.tester)
  const codecovJobPerms =
    validTester.provider === 'codecov' && validTester.useOidc
      ? `    permissions:\n      contents: read\n      id-token: write\n`
      : ''
  const codecovUploadStep =
    validTester.provider === 'codecov'
      ? `\n      - name: Upload coverage to Codecov (${validTester.plan} plan)\n        if: always()\n        uses: ${PUBLISHED_ACTION_REFS.codecov}\n        with:\n          use_oidc: ${validTester.useOidc ? 'true' : 'false'}\n          fail_ci_if_error: false`
      : ''

  const effectiveDependabot = resolveEffectiveScaffoldingDependabotConfig(cfg)
  const ciBranchesIgnore = [
    mainBranch,
    ...(effectiveDependabot.dependabotMode === 'branch-pool' &&
    effectiveDependabot.dependabotPoolBranch
      ? [effectiveDependabot.dependabotPoolBranch]
      : []),
  ]
    .map((b) => JSON.stringify(b))
    .join(', ')

  const ciYml = `name: CI

on:
  push:
    branches-ignore: [${ciBranchesIgnore}]
  pull_request:

permissions:
  contents: read

concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
${codecovJobPerms}    steps:
      - uses: ${PUBLISHED_ACTION_REFS.checkout}
        with:
          persist-credentials: false
      - uses: ${PUBLISHED_ACTION_REFS.pnpmSetup}
      - uses: ${PUBLISHED_ACTION_REFS.setupNode}
        with:
          node-version: "24"
          cache: pnpm
      - run: pnpm install --frozen-lockfile
${extraVerifyBlock}      - run: pnpm test${codecovUploadStep}

  dependency-review:
    if: github.event_name == 'pull_request' && (github.event.repository.private == false || vars.ENABLE_DEPENDENCY_REVIEW == 'true')
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
      pull-requests: read
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.checkout}
        with:
          persist-credentials: false
      - uses: ${PUBLISHED_ACTION_REFS.dependencyReview}
`
  files.push({
    path: '.github/workflows/ci.yml',
    category: 'workflow',
    description: 'Continuous integration check (`test` + `dependency-review`) pinned to 40-char commit SHAs.',
    content: ciYml
  })

  const codeqlBranches = [...new Set([mainBranch, devBranch])].map((b) => JSON.stringify(b)).join(', ')
  const codeqlYml = `name: CodeQL

on:
  push:
    branches: [${codeqlBranches}]
  pull_request:
    branches: [${codeqlBranches}]
  schedule:
    - cron: "30 2 * * 1"

permissions:
  contents: read

concurrency:
  group: codeql-\${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true

jobs:
  analyze:
    name: Analyze (javascript-typescript)
    if: github.event.repository.private == false || vars.ENABLE_CODEQL == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 15
    permissions:
      actions: read
      contents: read
      security-events: write
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.checkout}
        with:
          persist-credentials: false
      - uses: ${PUBLISHED_ACTION_REFS.codeqlInit}
        with:
          languages: javascript-typescript
          build-mode: none
      - uses: ${PUBLISHED_ACTION_REFS.codeqlAnalyze}
        with:
          category: "/language:javascript-typescript"
`
  files.push({
    path: '.github/workflows/codeql.yml',
    category: 'workflow',
    description: 'Automated CodeQL SAST security scanning pinned to Node 24 40-char commit SHAs.',
    content: codeqlYml
  })

  const shouldPublishPkg =
    typeof cfg.publishPackage === 'boolean'
      ? cfg.publishPackage
      : projectPublishesNpmPackage(projectType)
  const configuredNpmRegistry = cfg.npmRegistry ?? 'npmjs'
  const publishesToNpmJs = shouldPublishPkg && configuredNpmRegistry !== 'github'
  const publishesToGitHubPackages = cfg.publishGithubPackages && cfg.publishPackage !== false

  if (cfg.workflowMode === 'app') {
    const appNpmRegistryJob =
      publishesToNpmJs
        ? `
  publish-npmjs:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
      id-token: write
      attestations: write
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.checkout}
        with:
          persist-credentials: false
      - id: detect-npm
        name: Check if repository publishes to npmjs.com
        run: |
          node -e '
            const fs = require("node:fs");
            let publishOverride = null;
            let npmRegistry = ${JSON.stringify(configuredNpmRegistry)};
            if (fs.existsSync(".github/eggy.json")) {
              try {
                const cfg = JSON.parse(fs.readFileSync(".github/eggy.json", "utf8"));
                if (typeof cfg.publishPackage === "boolean") publishOverride = cfg.publishPackage;
                if (typeof cfg.npmRegistry === "string" && cfg.npmRegistry.trim()) npmRegistry = cfg.npmRegistry.trim().toLowerCase();
              } catch {}
            }
            if (publishOverride === false || npmRegistry === "github" || !fs.existsSync("package.json")) {
              fs.appendFileSync(process.env.GITHUB_OUTPUT, "should_publish=false\\n");
              process.exit(0);
            }
            const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
            const should = pkg.private !== true && (publishOverride === true || Boolean(pkg.name));
            fs.appendFileSync(process.env.GITHUB_OUTPUT, \`should_publish=\${should ? "true" : "false"}\\n\`);
          '
      - uses: ${PUBLISHED_ACTION_REFS.pnpmSetup}
        if: steps.detect-npm.outputs.should_publish == 'true'
      - uses: ${PUBLISHED_ACTION_REFS.setupNode}
        if: steps.detect-npm.outputs.should_publish == 'true'
        with:
          node-version: "24"
      - id: pack-npm
        name: Stamp release SemVer, build, and pack npmjs.com tarball
        if: steps.detect-npm.outputs.should_publish == 'true'
        env:
          RELEASE_TAG: \${{ github.event.release.tag_name }}
        run: |
          if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; elif [ -f package.json ]; then pnpm install; fi
          CLEAN_VER="\${RELEASE_TAG#v}"
          npm version "$CLEAN_VER" --no-git-tag-version --allow-same-version
          pnpm run --if-present build
          TARBALL=\$(pnpm pack --out "%s-%v.tgz" | tail -n 1)
          printf 'tarball=%s\\n' "$TARBALL" >> "$GITHUB_OUTPUT"
      - name: Attest SLSA Sigstore provenance
        if: steps.detect-npm.outputs.should_publish == 'true' && (github.event.repository.private == false || vars.ENABLE_ATTESTATIONS == 'true')
        uses: ${PUBLISHED_ACTION_REFS.attest}
        with:
          subject-path: \${{ steps.pack-npm.outputs.tarball }}
      - name: Publish signed & attested package to npmjs.com (Signed Provenance Badge)
        if: steps.detect-npm.outputs.should_publish == 'true'
        env:
          NODE_AUTH_TOKEN: \${{ secrets.NPM_TOKEN }}
          TARBALL_PATH: \${{ steps.pack-npm.outputs.tarball }}
          IS_PRIVATE_REPO: \${{ github.event.repository.private }}
        run: |
          HAS_NPM_TOKEN="false"
          TMP_NPMRC=""
          cleanup_npmjs() { rm -f "$TMP_NPMRC" 2>/dev/null || true; }
          trap cleanup_npmjs EXIT
          if [ -n "\${NODE_AUTH_TOKEN:-}" ]; then
            HAS_NPM_TOKEN="true"
            TMP_NPMRC="$(mktemp "\${RUNNER_TEMP:-/tmp}/npmrc.npmjs.XXXXXX")"
            chmod 600 "$TMP_NPMRC"
            printf '//registry.npmjs.org/:_%s=\${NODE_AUTH_TOKEN}\\n' "authToken" > "$TMP_NPMRC"
            export NPM_CONFIG_USERCONFIG="$TMP_NPMRC"
          else
            unset NODE_AUTH_TOKEN
            unset NPM_CONFIG_USERCONFIG
          fi
          if [ "$IS_PRIVATE_REPO" = "false" ]; then
            if [ "$HAS_NPM_TOKEN" = "true" ]; then
              npm publish "$TARBALL_PATH" --provenance --access public
            else
              node -e 'const [maj,min]=process.argv[1].split(".").map(Number); process.exit(maj>11||(maj===11&&min>=15)?0:1)' "$(npm --version)" || npm install -g --ignore-scripts npm@11.15.0
              set +e
              NPM_PUB_OUT="$(npm publish "$TARBALL_PATH" --provenance --access public 2>&1)"
              NPM_PUB_STATUS=$?
              set -e
              printf '%s\\n' "$NPM_PUB_OUT"
              if [ "$NPM_PUB_STATUS" -ne 0 ]; then
                if printf '%s\\n' "$NPM_PUB_OUT" | grep -Eiq 'OIDC permission denied for this action'; then
                  echo "::notice::npmjs.com Trusted Publisher allows 'npm stage publish' only; staging release via 'npm stage publish'. Approve with 'eggy npm approve' (or run 'eggy npm trust' once to enable hands-free direct OIDC publishing forever)."
                  npm stage publish "$TARBALL_PATH" --access public
                else
                  echo "::error::npmjs.com publish failed (exit $NPM_PUB_STATUS). Run 'eggy npm trust' once locally to configure tokenless GitHub Actions OIDC Trusted Publishing or set NPM_TOKEN."
                  exit "$NPM_PUB_STATUS"
                fi
              fi
            fi
          elif [ "$HAS_NPM_TOKEN" = "true" ]; then
            echo "::warning::Sigstore public provenance badge on npmjs.com requires a public GitHub repository; publishing without --provenance."
            npm publish "$TARBALL_PATH"
          else
            echo "::notice::Configure NPM_TOKEN (or npmjs OIDC Trusted Publishing on a public repository) to publish to npmjs.com."
          fi
`
        : ''
    files.push({
      path: '.github/workflows/package.yml',
      category: 'workflow',
      description: 'Signed & attested GitHub Packages / npmjs.com publishing via Sigstore build provenance.',
      content: `name: Package

on:
  release:
    types: [published]

permissions:
  contents: read

concurrency:
  group: package-\${{ github.ref }}
  cancel-in-progress: false

jobs:
  publish-github-package:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.checkout}
        with:
          persist-credentials: false
      - id: detect
        name: Check if repository publishes a non-private package
        run: |
          node -e '
            const fs = require("node:fs");
            let publishOverride = null;
            let npmRegistry = "both";
            if (fs.existsSync(".github/eggy.json")) {
              try {
                const cfg = JSON.parse(fs.readFileSync(".github/eggy.json", "utf8"));
                if (typeof cfg.publishPackage === "boolean") publishOverride = cfg.publishPackage;
                if (typeof cfg.npmRegistry === "string" && cfg.npmRegistry.trim()) npmRegistry = cfg.npmRegistry.trim().toLowerCase();
              } catch {}
            }
            if (publishOverride === false || npmRegistry === "npmjs" || !fs.existsSync("package.json")) {
              fs.appendFileSync(process.env.GITHUB_OUTPUT, "should_publish=false\\n");
              process.exit(0);
            }
            const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
            const should = pkg.private !== true && (publishOverride === true || Boolean(pkg.name));
            fs.appendFileSync(process.env.GITHUB_OUTPUT, \`should_publish=\${should ? "true" : "false"}\\n\`);
          '
      - uses: ${PUBLISHED_ACTION_REFS.pnpmSetup}
        if: steps.detect.outputs.should_publish == 'true'
      - uses: ${PUBLISHED_ACTION_REFS.setupNode}
        if: steps.detect.outputs.should_publish == 'true'
        with:
          node-version: "24"
          registry-url: "https://npm.pkg.github.com"
          scope: "@${validOwner}"
      - id: pack
        name: Stamp release SemVer, build, and pack artifact
        if: steps.detect.outputs.should_publish == 'true'
        env:
          RELEASE_TAG: \${{ github.event.release.tag_name }}
        run: |
          if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile; elif [ -f package.json ]; then pnpm install; fi
          CLEAN_VER="\${RELEASE_TAG#v}"
          npm version "$CLEAN_VER" --no-git-tag-version --allow-same-version
          pnpm run --if-present build
          TARBALL=\$(pnpm pack --out "%s-%v.tgz" | tail -n 1)
          printf 'tarball=%s\\n' "$TARBALL" >> "$GITHUB_OUTPUT"
      - name: Attest signed build provenance (Sigstore / GitHub Attestations)
        if: steps.detect.outputs.should_publish == 'true' && (github.event.repository.private == false || vars.ENABLE_ATTESTATIONS == 'true')
        uses: ${PUBLISHED_ACTION_REFS.attest}
        with:
          subject-path: \${{ steps.pack.outputs.tarball }}
      - name: Publish signed & attested package to GitHub Packages
        if: steps.detect.outputs.should_publish == 'true'
        env:
          NODE_AUTH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          TARBALL_PATH: \${{ steps.pack.outputs.tarball }}
        run: npm publish "$TARBALL_PATH" --registry "https://npm.pkg.github.com"
${appNpmRegistryJob}`
    })
    return files
  }

  const branchInputs = renderActionBranchInputs(cfg)
  const branchBlock = branchInputs ? `\n${branchInputs}` : ''
  const parsedAssocSet = parseAuthorAssociations(cfg.branchAuthorAssociations)
  const assocJson = JSON.stringify(
    parsedAssocSet.has('*')
      ? ['OWNER', 'MEMBER', 'COLLABORATOR', 'CONTRIBUTOR', 'FIRST_TIME_CONTRIBUTOR', 'FIRST_TIMER', 'NONE']
      : [...parsedAssocSet]
  )

  if (cfg.workflowMode === 'unified-action') {
    let appAction: string = PUBLISHED_ACTION_REFS.eggyshGitops
    if (cfg.unifiedActionRef && cfg.unifiedActionRef.trim()) {
      const candidateRef = cfg.unifiedActionRef.trim()
      const hashIdx = candidateRef.indexOf('#')
      const refToken = (hashIdx >= 0 ? candidateRef.slice(0, hashIdx) : candidateRef).trim()
      if (
        !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+@[0-9a-f]{40}$/.test(refToken) ||
        /@0{40}$/.test(refToken)
      ) {
        throw new GitOpsError(
          `Invalid unifiedActionRef '${candidateRef}'. Expected 'owner/repo@<non-zero-40-hex-sha>'.`
        )
      }
      appAction = candidateRef.replace(/[\r\n]+/g, ' ')
    }
    const normalizedUnifiedBroker = cfg.brokerUrl.trim()
      ? normalizeBrokerUrl(cfg.brokerUrl.trim())
      : 'https://api.eggy.sh'
    const brokerLine =
      normalizedUnifiedBroker !== 'https://api.eggy.sh'
        ? `\n          broker-url: ${JSON.stringify(normalizedUnifiedBroker)}`
        : ''

    files.push({
      path: '.github/workflows/issue.yml',
      category: 'workflow',
      description: 'Single-step unified Eggy App Action for Issue validation & branch creation.',
      content: `name: Issue

on:
  issues:
    types: [opened, edited, reopened]

permissions:
  contents: read
  issues: write
  id-token: write

concurrency:
  group: issue-\${{ github.event.issue.number }}
  cancel-in-progress: false

jobs:
  issue:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: write
      issues: write
      id-token: write
    steps:
      - uses: ${appAction}
        with:
          mode: issue
          use-oidc: \${{ contains(fromJSON('${assocJson}'), github.event.issue.author_association) && 'true' || 'false' }}
          github-token: \${{ github.token }}${brokerLine}${branchBlock}
`
    })

    files.push({
      path: '.github/workflows/pr.yml',
      category: 'workflow',
      description: 'Single-step unified Eggy App Action for PR governance, `/release`, and issue auto-close.',
      content: `name: Pull Request

on:
  pull_request:
    types: [opened, edited, synchronize, reopened, ready_for_review, converted_to_draft]
  pull_request_target:
    types: [closed]
  issue_comment:
    types: [created]

permissions:
  contents: read

jobs:
  validate:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-validate-\${{ github.event.pull_request.number }}
      cancel-in-progress: true
    permissions:
      checks: write
      contents: read
      issues: write
      pull-requests: write
    steps:
      - uses: ${appAction}
        with:
          mode: pr-validate
          use-oidc: "false"
          github-token: \${{ github.token }}${branchBlock}

  merge-release:
    if: >-
      github.event_name == 'issue_comment' &&
      github.event.issue.pull_request != null &&
      github.event.issue.state == 'open' &&
      (github.event.comment.body == '/production' || startsWith(github.event.comment.body, '/production ') || github.event.comment.body == '/release' || startsWith(github.event.comment.body, '/release ') || github.event.comment.body == '/sync-dev' || startsWith(github.event.comment.body, '/sync-dev ')) &&
      contains(fromJSON('${assocJson}'), github.event.comment.author_association)
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-merge-\${{ github.event.issue.number }}
      cancel-in-progress: false
    permissions:
      checks: read
      contents: write
      issues: write
      pull-requests: write
      statuses: read
      id-token: write
    steps:
      - uses: ${appAction}
        with:
          mode: pr-merge
          use-oidc: "true"${brokerLine}${branchBlock}

  close-linked-issue:
    if: github.event_name == 'pull_request_target' && github.event.action == 'closed'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-close-\${{ github.event.pull_request.number }}
      cancel-in-progress: false
    permissions:
      checks: write
      contents: write
      issues: write
      pull-requests: write
    steps:
      - uses: ${appAction}
        with:
          mode: pr-close
          use-oidc: "false"
          github-token: \${{ github.token }}${branchBlock}
`
    })

    const npmJsPkgJob = publishesToNpmJs
      ? `
  publish-npmjs:
    needs: [release]
    if: needs.release.outputs.version != ''
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
      id-token: write
      attestations: write
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.checkout}
        with:
          persist-credentials: false
      - uses: ${PUBLISHED_ACTION_REFS.pnpmSetup}
      - uses: ${PUBLISHED_ACTION_REFS.setupNode}
        with:
          node-version: "24"
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - name: Stamp release version, build, & pack tarball
        id: pack
        env:
          RELEASE_VERSION: \${{ needs.release.outputs.version }}
        run: |
          pnpm pkg set version="$RELEASE_VERSION"
          pnpm run --if-present build
          TARBALL="$(pnpm pack --out "%s-%v.tgz" | tail -n 1)"
          echo "tarball=$TARBALL" >> "$GITHUB_OUTPUT"
      - name: Attest SLSA build provenance (Sigstore)
        if: github.event.repository.private == false || vars.ENABLE_ATTESTATIONS == 'true'
        uses: ${PUBLISHED_ACTION_REFS.attest}
        with:
          subject-path: \${{ steps.pack.outputs.tarball }}
      - name: Publish to npmjs.com with Signed Provenance badge
        env:
          NODE_AUTH_TOKEN: \${{ secrets.NPM_TOKEN }}
          TARBALL: \${{ steps.pack.outputs.tarball }}
          IS_PRIVATE_REPO: \${{ github.event.repository.private }}
        run: |
          HAS_NPM_TOKEN="false"
          TMP_NPMRC=""
          cleanup_npmjs() { rm -f "$TMP_NPMRC" 2>/dev/null || true; }
          trap cleanup_npmjs EXIT
          if [ -n "\${NODE_AUTH_TOKEN:-}" ]; then
            HAS_NPM_TOKEN="true"
            TMP_NPMRC="$(mktemp "\${RUNNER_TEMP:-/tmp}/npmrc.npmjs.XXXXXX")"
            chmod 600 "$TMP_NPMRC"
            printf '//registry.npmjs.org/:_%s=\${NODE_AUTH_TOKEN}\\n' "authToken" > "$TMP_NPMRC"
            export NPM_CONFIG_USERCONFIG="$TMP_NPMRC"
          else
            unset NODE_AUTH_TOKEN
            unset NPM_CONFIG_USERCONFIG
          fi
          if [ "$IS_PRIVATE_REPO" = "false" ]; then
            if [ "$HAS_NPM_TOKEN" = "true" ]; then
              npm publish "$TARBALL" --provenance --access public
            else
              node -e 'const [maj,min]=process.argv[1].split(".").map(Number); process.exit(maj>11||(maj===11&&min>=15)?0:1)' "$(npm --version)" || npm install -g --ignore-scripts npm@11.15.0
              set +e
              NPM_PUB_OUT="$(npm publish "$TARBALL" --provenance --access public 2>&1)"
              NPM_PUB_STATUS=$?
              set -e
              printf '%s\\n' "$NPM_PUB_OUT"
              if [ "$NPM_PUB_STATUS" -ne 0 ]; then
                if printf '%s\\n' "$NPM_PUB_OUT" | grep -Eiq 'OIDC permission denied for this action'; then
                  echo "::notice::npmjs.com Trusted Publisher allows 'npm stage publish' only; staging release via 'npm stage publish'. Approve with 'eggy npm approve' (or run 'eggy npm trust' once to enable hands-free direct OIDC publishing forever)."
                  npm stage publish "$TARBALL" --access public
                elif printf '%s\\n' "$NPM_PUB_OUT" | grep -Eiq 'ENEEDAUTH|E401|Unable to authenticate|need auth|requires authentication|Access token expired|trusted publisher|oidc|404 Not Found - PUT https://registry\\.npmjs\\.org/'; then
                  echo "::warning::npmjs.com OIDC Trusted Publishing is not linked yet for this workflow (and NPM_TOKEN is unset). Run 'eggy npm trust' once locally (zero browser /access setup) or configure NPM_TOKEN."
                else
                  exit "$NPM_PUB_STATUS"
                fi
              fi
            fi
          elif [ "$HAS_NPM_TOKEN" = "true" ]; then
            echo "::warning::Sigstore public provenance badge on npmjs.com requires a public GitHub repository; publishing without --provenance."
            npm publish "$TARBALL"
          else
            echo "::notice::Configure NPM_TOKEN (or npmjs OIDC Trusted Publishing on a public repository) to publish to npmjs.com."
          fi
`
      : ''
    const pkgJob = publishesToGitHubPackages
      ? `
  package:
    needs: [release]
    if: needs.release.outputs.version != ''
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.checkout}
        with:
          persist-credentials: false
      - uses: ${PUBLISHED_ACTION_REFS.pnpmSetup}
      - uses: ${PUBLISHED_ACTION_REFS.setupNode}
        with:
          node-version: "24"
          cache: pnpm
          registry-url: "https://npm.pkg.github.com"
          scope: "@${validOwner}"
      - run: pnpm install --frozen-lockfile
      - name: Pack release tarball
        id: pack
        env:
          RELEASE_VERSION: \${{ needs.release.outputs.version }}
        run: |
          pnpm pkg set version="$RELEASE_VERSION"
          pnpm run --if-present build
          TARBALL="$(pnpm pack --out "%s-%v.tgz" | tail -n 1)"
          echo "tarball=$TARBALL" >> "$GITHUB_OUTPUT"
      - name: Attest package provenance
        if: github.event.repository.private == false || vars.ENABLE_ATTESTATIONS == 'true'
        uses: ${PUBLISHED_ACTION_REFS.attest}
        with:
          subject-path: \${{ steps.pack.outputs.tarball }}
      - name: Publish to GitHub Packages
        env:
          NODE_AUTH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          TARBALL: \${{ steps.pack.outputs.tarball }}
        run: npm publish "$TARBALL" --registry "https://npm.pkg.github.com"
      - id: token
        uses: ${appAction}
        with:
          mode: token${brokerLine}
      - name: Upload attested package to GitHub Release
        env:
          GH_TOKEN: \${{ steps.token.outputs.token }}
          RELEASE_TAG: \${{ needs.release.outputs.tag }}
          TARBALL: \${{ steps.pack.outputs.tarball }}
        run: gh release upload "$RELEASE_TAG" "$TARBALL" --clobber
`
      : ''

    files.push({
      path: '.github/workflows/release.yml',
      category: 'workflow',
      description: 'Single-step unified Eggy App Action for Verified tags, GitHub Releases, & Packages.',
      content: `name: Release

on:
  push:
    branches: [${JSON.stringify(mainBranch)}]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: release-\${{ github.ref }}
  cancel-in-progress: false

jobs:
  verify:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.checkout}
        with:
          persist-credentials: false
      - uses: ${PUBLISHED_ACTION_REFS.pnpmSetup}
      - uses: ${PUBLISHED_ACTION_REFS.setupNode}
        with:
          node-version: "24"
          cache: pnpm
      - run: pnpm install --frozen-lockfile
${extraVerifyBlock}      - run: pnpm test

  release:
    needs: [verify]
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write
      issues: write
      pull-requests: write
      id-token: write
    outputs:
      version: \${{ steps.gitops.outputs.version }}
      tag: \${{ steps.gitops.outputs.tag }}
    steps:
      - id: gitops
        uses: ${appAction}
        with:
          mode: release
          use-oidc: "true"${brokerLine}${branchBlock}
${npmJsPkgJob}${pkgJob}`
    })

    return files
  }

  // `split-actions` mode (`mnrendra/eggy-token-setup` + `mnrendra/eggy-gitops`)
  // Always emit explicit `broker-url` because `mnrendra/eggy-token-setup@v0.1.0` predates `https://api.eggy.sh`.
  const effectiveSplitCfg: EggyUserConfiguration = {
    ...cfg,
    brokerUrl: cfg.brokerUrl.trim() || 'https://api.eggy.sh'
  }
  const tokenWith = renderTokenSetupWithBlock(effectiveSplitCfg, '')

  files.push({
    path: '.github/workflows/issue.yml',
    category: 'workflow',
    description: 'Issue validation & linked branch provisioning with published Marketplace Actions.',
    content: `name: Issue

on:
  issues:
    types: [opened, edited, reopened]

permissions:
  contents: read
  issues: write
  id-token: write

concurrency:
  group: issue-\${{ github.event.issue.number }}
  cancel-in-progress: false

jobs:
  issue:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - id: token
        if: contains(fromJSON('${assocJson}'), github.event.issue.author_association)
        uses: ${PUBLISHED_ACTION_REFS.tokenSetup}${tokenWith}
      - uses: ${PUBLISHED_ACTION_REFS.gitops}
        with:
          mode: issue
          github-token: \${{ steps.token.outputs.token || github.token }}${branchBlock}
`
  })

  files.push({
    path: '.github/workflows/pr.yml',
    category: 'workflow',
    description: 'Pull Request validation, `/release` merge, and issue auto-close workflows.',
    content: `name: Pull Request

on:
  pull_request:
    types: [opened, edited, synchronize, reopened, ready_for_review, converted_to_draft]
  pull_request_target:
    types: [closed]
  issue_comment:
    types: [created]

permissions:
  contents: read

jobs:
  validate:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-validate-\${{ github.event.pull_request.number }}
      cancel-in-progress: true
    permissions:
      checks: write
      contents: read
      issues: write
      pull-requests: write
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.gitops}
        with:
          mode: pr-validate${branchBlock}

  merge-release:
    if: >-
      github.event_name == 'issue_comment' &&
      github.event.issue.pull_request != null &&
      github.event.issue.state == 'open' &&
      (github.event.comment.body == '/production' || startsWith(github.event.comment.body, '/production ') || github.event.comment.body == '/release' || startsWith(github.event.comment.body, '/release ') || github.event.comment.body == '/sync-dev' || startsWith(github.event.comment.body, '/sync-dev ')) &&
      contains(fromJSON('${assocJson}'), github.event.comment.author_association)
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-merge-\${{ github.event.issue.number }}
      cancel-in-progress: false
    permissions:
      checks: read
      contents: write
      issues: write
      pull-requests: write
      statuses: read
      id-token: write
    steps:
      - id: token
        uses: ${PUBLISHED_ACTION_REFS.tokenSetup}${tokenWith}
      - uses: ${PUBLISHED_ACTION_REFS.eggyshGitops}
        with:
          mode: pr-merge
          use-oidc: "false"
          github-token: \${{ steps.token.outputs.token }}${branchBlock}

  close-linked-issue:
    if: github.event_name == 'pull_request_target' && github.event.action == 'closed'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    concurrency:
      group: pr-close-\${{ github.event.pull_request.number }}
      cancel-in-progress: false
    permissions:
      checks: write
      contents: write
      issues: write
      pull-requests: write
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.gitops}
        with:
          mode: pr-close${branchBlock}
`
  })

  const splitNpmJsJob = publishesToNpmJs
    ? `
  publish-npmjs:
    needs: [release]
    if: needs.release.outputs.version != ''
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
      id-token: write
      attestations: write
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.checkout}
        with:
          persist-credentials: false
      - uses: ${PUBLISHED_ACTION_REFS.pnpmSetup}
      - uses: ${PUBLISHED_ACTION_REFS.setupNode}
        with:
          node-version: "24"
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - name: Stamp release version, build, & pack tarball
        id: pack
        env:
          RELEASE_VERSION: \${{ needs.release.outputs.version }}
        run: |
          pnpm pkg set version="$RELEASE_VERSION"
          pnpm run --if-present build
          TARBALL="$(pnpm pack --out "%s-%v.tgz" | tail -n 1)"
          echo "tarball=$TARBALL" >> "$GITHUB_OUTPUT"
      - name: Attest SLSA build provenance (Sigstore)
        if: github.event.repository.private == false || vars.ENABLE_ATTESTATIONS == 'true'
        uses: ${PUBLISHED_ACTION_REFS.attest}
        with:
          subject-path: \${{ steps.pack.outputs.tarball }}
      - name: Publish to npmjs.com with Signed Provenance badge
        env:
          NODE_AUTH_TOKEN: \${{ secrets.NPM_TOKEN }}
          TARBALL: \${{ steps.pack.outputs.tarball }}
          IS_PRIVATE_REPO: \${{ github.event.repository.private }}
        run: |
          HAS_NPM_TOKEN="false"
          TMP_NPMRC=""
          cleanup_npmjs() { rm -f "$TMP_NPMRC" 2>/dev/null || true; }
          trap cleanup_npmjs EXIT
          if [ -n "\${NODE_AUTH_TOKEN:-}" ]; then
            HAS_NPM_TOKEN="true"
            TMP_NPMRC="$(mktemp "\${RUNNER_TEMP:-/tmp}/npmrc.npmjs.XXXXXX")"
            chmod 600 "$TMP_NPMRC"
            printf '//registry.npmjs.org/:_%s=\${NODE_AUTH_TOKEN}\\n' "authToken" > "$TMP_NPMRC"
            export NPM_CONFIG_USERCONFIG="$TMP_NPMRC"
          else
            unset NODE_AUTH_TOKEN
            unset NPM_CONFIG_USERCONFIG
          fi
          if [ "$IS_PRIVATE_REPO" = "false" ]; then
            if [ "$HAS_NPM_TOKEN" = "true" ]; then
              npm publish "$TARBALL" --provenance --access public
            else
              node -e 'const [maj,min]=process.argv[1].split(".").map(Number); process.exit(maj>11||(maj===11&&min>=15)?0:1)' "$(npm --version)" || npm install -g --ignore-scripts npm@11.15.0
              set +e
              NPM_PUB_OUT="$(npm publish "$TARBALL" --provenance --access public 2>&1)"
              NPM_PUB_STATUS=$?
              set -e
              printf '%s\\n' "$NPM_PUB_OUT"
              if [ "$NPM_PUB_STATUS" -ne 0 ]; then
                if printf '%s\\n' "$NPM_PUB_OUT" | grep -Eiq 'OIDC permission denied for this action'; then
                  echo "::notice::npmjs.com Trusted Publisher allows 'npm stage publish' only; staging release via 'npm stage publish'. Approve with 'eggy npm approve' (or run 'eggy npm trust' once to enable hands-free direct OIDC publishing forever)."
                  npm stage publish "$TARBALL" --access public
                elif printf '%s\\n' "$NPM_PUB_OUT" | grep -Eiq 'ENEEDAUTH|E401|Unable to authenticate|need auth|requires authentication|Access token expired|trusted publisher|oidc|404 Not Found - PUT https://registry\\.npmjs\\.org/'; then
                  echo "::warning::npmjs.com OIDC Trusted Publishing is not linked yet for this workflow (and NPM_TOKEN is unset). Run 'eggy npm trust' once locally (zero browser /access setup) or configure NPM_TOKEN."
                else
                  exit "$NPM_PUB_STATUS"
                fi
              fi
            fi
          elif [ "$HAS_NPM_TOKEN" = "true" ]; then
            echo "::warning::Sigstore public provenance badge on npmjs.com requires a public GitHub repository; publishing without --provenance."
            npm publish "$TARBALL"
          else
            echo "::notice::Configure NPM_TOKEN (or npmjs OIDC Trusted Publishing on a public repository) to publish to npmjs.com."
          fi
`
    : ''
  const splitPkgJob = publishesToGitHubPackages
    ? `
  package:
    needs: [release]
    if: needs.release.outputs.version != ''
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.checkout}
        with:
          persist-credentials: false
      - uses: ${PUBLISHED_ACTION_REFS.pnpmSetup}
      - uses: ${PUBLISHED_ACTION_REFS.setupNode}
        with:
          node-version: "24"
          cache: pnpm
          registry-url: "https://npm.pkg.github.com"
          scope: "@${validOwner}"
      - run: pnpm install --frozen-lockfile
      - name: Pack release tarball
        id: pack
        env:
          RELEASE_VERSION: \${{ needs.release.outputs.version }}
        run: |
          pnpm pkg set version="$RELEASE_VERSION"
          pnpm run --if-present build
          TARBALL="$(pnpm pack --out "%s-%v.tgz" | tail -n 1)"
          echo "tarball=$TARBALL" >> "$GITHUB_OUTPUT"
      - name: Attest package provenance
        if: github.event.repository.private == false || vars.ENABLE_ATTESTATIONS == 'true'
        uses: ${PUBLISHED_ACTION_REFS.attest}
        with:
          subject-path: \${{ steps.pack.outputs.tarball }}
      - name: Publish to GitHub Packages
        env:
          NODE_AUTH_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          TARBALL: \${{ steps.pack.outputs.tarball }}
        run: npm publish "$TARBALL" --registry "https://npm.pkg.github.com"
      - id: token
        uses: ${PUBLISHED_ACTION_REFS.tokenSetup}${tokenWith}
      - name: Upload attested package to GitHub Release
        env:
          GH_TOKEN: \${{ steps.token.outputs.token }}
          RELEASE_TAG: \${{ needs.release.outputs.tag }}
          TARBALL: \${{ steps.pack.outputs.tarball }}
        run: gh release upload "$RELEASE_TAG" "$TARBALL" --clobber
`
    : ''

  files.push({
    path: '.github/workflows/release.yml',
    category: 'workflow',
    description: 'Verified SemVer tag, GitHub Release, and attested GitHub Packages publishing.',
    content: `name: Release

on:
  push:
    branches: [${JSON.stringify(mainBranch)}]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: release-\${{ github.ref }}
  cancel-in-progress: false

jobs:
  verify:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: ${PUBLISHED_ACTION_REFS.checkout}
        with:
          persist-credentials: false
      - uses: ${PUBLISHED_ACTION_REFS.pnpmSetup}
      - uses: ${PUBLISHED_ACTION_REFS.setupNode}
        with:
          node-version: "24"
          cache: pnpm
      - run: pnpm install --frozen-lockfile
${extraVerifyBlock}      - run: pnpm test

  release:
    needs: [verify]
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
      id-token: write
    outputs:
      version: \${{ steps.gitops.outputs.version }}
      tag: \${{ steps.gitops.outputs.tag }}
    steps:
      - id: token
        uses: ${PUBLISHED_ACTION_REFS.tokenSetup}${tokenWith}
      - id: gitops
        uses: ${PUBLISHED_ACTION_REFS.gitops}
        with:
          mode: release
          github-token: \${{ steps.token.outputs.token }}${branchBlock}
${splitNpmJsJob}${splitPkgJob}`
  })

  return files
}

export function buildPreCommitHookContent(protectedBranches: string[]): string {
  const validatedBranches = protectedBranches
    .map((b) => String(b ?? '').trim())
    .filter((b) => Boolean(b) && b.toLowerCase() !== 'none')
    .map((b) => extractVersionedBranchStem(b, 'protected branch'))
    .filter((b): b is string => Boolean(b))
  const uniqueProtected = [...new Set(validatedBranches)].join(' ')
  return `#!/bin/sh
# Eggy pre-commit guard (blocks direct commits on protected branches, staged secrets, and Trojan Source characters).
set -eu

branch=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || echo "")
case "$branch" in
  release|release/*)
    echo "eggy: direct commits to '$branch' are blocked. For a bugfix on this release branch run: eggy task fix \"<bug>\" --release; for any non-fix task run: eggy task <type> \"<title>\" (auto-branches from dev)." >&2
    exit 1
    ;;
  hotfix|hotfix/*)
    echo "eggy: direct commits to '$branch' are blocked. For an urgent production fix run: eggy hotfix \"<bug>\" (or eggy task fix \"<bug>\" --hotfix); for any non-fix task run: eggy task <type> \"<title>\" (auto-branches from dev)." >&2
    exit 1
    ;;
esac
for protected in ${uniqueProtected}; do
  case "$branch" in
    "$protected"|"$protected"/*)
      echo "eggy: direct commits to '$branch' are blocked. Work on a governed task branch created via 'eggy task <type> \"<title>\"' (never manual 'git checkout -b')." >&2
      exit 1
      ;;
  esac
done

eggy_base=$(git config --get "branch.\${branch}.eggyBase" 2>/dev/null || true)
case "$eggy_base" in
  release/*|hotfix|hotfix/*)
    case "$branch" in
      fix/*) ;;
      *)
        echo "eggy: branch '$branch' targets '$eggy_base', which strictly accepts non-breaking 'fix/*' branches only. Run 'eggy task <type> \"<title>\" --carry' to create a GitHub Issue and switch onto a branch from dev." >&2
        exit 1
        ;;
    esac
    ;;
esac

added_lines=$(git -c core.quotePath=false diff --cached --no-ext-diff --no-color -U0 --diff-filter=ACMRT | awk '/^@@ /{h=1;next} /^diff --git /{h=0} h && /^\\+/{print substr($0,2)}' || true)

secret_pattern='(-----BEGIN [A-Z0-9 ]*PRIVATE KEY( BLOCK)?-----|"private_key"[[:space:]]*:[[:space:]]*"-----BEGIN|gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}|eggy_cli_[A-Za-z0-9_-]{20,}|tskey-(auth|client)-[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|https://hooks\\.slack\\.com/services/T[A-Z0-9]{8,}/B[A-Z0-9]{8,}/[A-Za-z0-9]{16,}|(sk|rk)_live_[A-Za-z0-9]{20,}|(^|[^[:alnum:]_])re_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20}T3BlbkFJ[A-Za-z0-9]{20}|sk-(proj|svcacct)-[A-Za-z0-9_-]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36}|sbp_[a-f0-9]{40}|_authToken[[:space:]]*=[[:space:]]*[^$<{[:space:]][^[:space:]]*)'
if [ -n "$added_lines" ] && printf '%s\\n' "$added_lines" | grep -Eq "$secret_pattern"; then
  echo "eggy: potential secret or credential detected in staged changes. Remove it before committing." >&2
  exit 1
fi

if [ -n "$added_lines" ] && command -v node >/dev/null 2>&1; then
  if ! printf '%s\\n' "$added_lines" | node -e 'let d="";process.stdin.on("data",c=>d+=c);process.stdin.on("end",()=>{if(/[\\u202A-\\u202E\\u2066-\\u2069]/.test(d))process.exit(1)})'; then
    echo "eggy: bidirectional Unicode control characters (Trojan Source CVE-2021-42574) detected in staged changes." >&2
    exit 1
  fi
fi

git_diff_rc=0
git diff --cached --quiet --diff-filter=ACMRT -- || git_diff_rc=$?
if [ "$git_diff_rc" -gt 1 ]; then
  echo "eggy: unable to inspect staged files." >&2
  exit 1
fi
if [ "$git_diff_rc" -eq 1 ]; then
  if command -v node >/dev/null 2>&1; then
    if ! git diff --cached -z --name-only --diff-filter=ACMRT | node -e 'const fs=require("node:fs"),path=require("node:path");const normSep=(p)=>process.platform==="win32"?p.replace(/\\\\/g,"/"):p;const parseVal=(raw)=>{const s=String(raw||"").trim();if(!s)return"";const q=s[0];if(q==="\\""||q==="\\x27"){let end=-1;for(let i=1;i<s.length;i+=1){if(q==="\\""&&s[i]==="\\\\"){i+=1;continue;}if(s[i]===q){end=i;break;}}if(end>0){const rest=s.slice(end+1).trim();if(!rest||rest.startsWith("#"))return s.slice(1,end).trim();}return s.replace(/^["\\x27]|["\\x27]$/g,"").trim();}for(let i=1;i<s.length;i+=1){if(s[i]==="#"&&/\\s/.test(s[i-1]))return s.slice(0,i-1).trim();}return s;};const resolveReal=(p)=>{let cur=path.resolve(p);const tail=[];while(!fs.existsSync(cur)){const parent=path.dirname(cur);if(parent===cur)break;tail.unshift(path.basename(cur));cur=parent;}const realBase=fs.existsSync(cur)?fs.realpathSync(cur):cur;return tail.length?path.join(realBase,...tail):realBase;};const staged=fs.readFileSync(0,"utf8").split("\\0").filter(Boolean);if(!staged.length){console.error("eggy: unable to read staged file list.");process.exit(1);}const sensRe=/^(\\.env[^/]*|[^/]+\\.env|\\.dev\\.vars|master\\.key|\\.netrc|\\.pypirc|\\.git-credentials|\\.htpasswd|kubeconfig|\\.eggy-local-session\\.enc|\\.eggy-backoffice-staff\\.json(\\.[^/]+)?|\\.eggy-platform-telemetry\\.json|(credentials|auth)\\.json|[^/]*(service-account|firebase-adminsdk)[^/]*\\.json|[^/]*\\.(pem|key|p8|p12|pfx|keystore|jks|kdbx|ovpn|ppk|tfstate)|[^/]*\\.tfstate\\.backup|id_(rsa|dsa|ed25519|ed25519_sk|ecdsa|ecdsa_sk))$/i;const allowRe=/^(?:\\.env(?:[._-][A-Za-z0-9._-]+)?|[^/]+\\.env)\\.(example|sample|template)$/i;const badSens=staged.filter((f)=>{const n=normSep(f);const base=n.slice(n.lastIndexOf("/")+1);return sensRe.test(base)&&!allowRe.test(base);});if(badSens.length){process.stderr.write("eggy: refusing to commit sensitive files:\\n"+badSens.join("\\n")+"\\n");process.exit(1);}const root=process.cwd(),realRoot=resolveReal(root),rels=new Set();const addLiteral=(v)=>{const t=String(v||"").trim();if(!t)return;const absLex=path.resolve(root,t);const cands=[path.join(resolveReal(path.dirname(absLex)),path.basename(absLex)),resolveReal(absLex)];for(const cand of cands){const r=normSep(path.relative(realRoot,cand));if(r===""||r==="."){console.error("eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH resolves to repository root.");process.exit(1);}if(r!==".."&&!r.startsWith("../")&&!path.isAbsolute(r))rels.add(r);}};addLiteral(process.env.BACKOFFICE_STAFF_STORE_PATH);for(const f of [".env",".env.local",".env.development",".env.development.local",".env.production",".env.production.local","apps/backoffice/.env","apps/backoffice/.env.local","apps/backoffice/.env.development","apps/backoffice/.env.development.local","apps/backoffice/.env.production","apps/backoffice/.env.production.local"]){const p=path.join(root,f);if(!fs.existsSync(p))continue;for(const line of fs.readFileSync(p,"utf8").split(/\\r?\\n/)){const s=line.trim();if(!s||s.startsWith("#"))continue;const m=/^(?:export\\s+)?BACKOFFICE_STAFF_STORE_PATH\\s*=\\s*(.*)$/.exec(s);if(m)addLiteral(parseVal(m[1]));}}if(rels.size===0)process.exit(0);const hits=staged.filter((f)=>{const n=normSep(f);for(const c of rels){if(n===c||(n.startsWith(c+".")&&!n.slice(c.length+1).includes("/")))return true;}return false;});if(hits.length){process.stderr.write("eggy: refusing to commit configured BACKOFFICE_STAFF_STORE_PATH or sidecar files:\\n"+hits.join("\\n")+"\\n");process.exit(1);}'; then
      exit 1
    fi
  else
    if [ -z "$(git diff --cached -z --name-only --diff-filter=ACMRT | tr -d '\\000' | head -c 1)" ]; then
      echo "eggy: unable to read staged file list." >&2
      exit 1
    fi
    if ! git diff --cached -z --name-only --diff-filter=ACMRT | xargs -0 sh -c '
      bad=""
      for sf in "$@"; do
        [ -z "$sf" ] && continue
        base_sf="\${sf##*/}"
        flat_base=$(printf "%s" "$base_sf" | tr "\\r\\n" "__")
        if printf "%s\\n" "$flat_base" | grep -Eiq "^(\\.env[^/]*|[^/]+\\.env|\\.dev\\.vars|master\\.key|\\.netrc|\\.pypirc|\\.git-credentials|\\.htpasswd|kubeconfig|\\.eggy-local-session\\.enc|\\.eggy-backoffice-staff\\.json(\\.[^/]+)?|\\.eggy-platform-telemetry\\.json|(credentials|auth)\\.json|[^/]*(service-account|firebase-adminsdk)[^/]*\\.json|[^/]*\\.(pem|key|p8|p12|pfx|keystore|jks|kdbx|ovpn|ppk|tfstate)|[^/]*\\.tfstate\\.backup|id_(rsa|dsa|ed25519|ed25519_sk|ecdsa|ecdsa_sk))$" && ! printf "%s\\n" "$flat_base" | grep -Eiq "^(\\.env([._-][A-Za-z0-9._-]+)?|[^/]+\\.env)\\.(example|sample|template)$"; then
          bad="\${bad}\${bad:+
}\${sf}"
        fi
      done
      if [ -n "$bad" ]; then
        echo "eggy: refusing to commit sensitive files:" >&2
        printf "%s\\n" "$bad" >&2
        exit 255
      fi
    ' sh; then
      exit 1
    fi
    repo_logical=$(pwd -L 2>/dev/null || pwd)
    repo_physical=$(pwd -P 2>/dev/null || pwd)
    git_top=$(git rev-parse --show-toplevel 2>/dev/null || printf '%s' "$repo_physical")
    if [ -z "$repo_physical" ]; then
      echo "eggy: unable to resolve repository root while checking BACKOFFICE_STAFF_STORE_PATH." >&2
      exit 1
    fi
    parse_bo_env_val() {
      parsed_v=$(printf '%s\\n' "$1" | tr -d '\\r' | awk -v sq="'" '
        function trim(v) { sub(/^[[:space:]]+/, "", v); sub(/[[:space:]]+$/, "", v); return v }
        function strip_edge_quotes(v,   fc, lc) { fc = substr(v, 1, 1); if (fc == "\\"" || fc == sq) v = substr(v, 2); lc = (length(v) > 0) ? substr(v, length(v), 1) : ""; if (lc == "\\"" || lc == sq) v = substr(v, 1, length(v) - 1); return trim(v) }
        {
          s = trim($0);
          if (s == "") { printf ""; exit 0 }
          q = substr(s, 1, 1);
          if (q == "\\140") { exit 4 }
          if (q == "\\"") {
            endq = 0; n = length(s);
            for (i = 2; i <= n; i++) {
              c = substr(s, i, 1);
              if (c == "\\\\") { i++; continue }
              if (c == "\\"") { endq = i; break }
            }
            if (endq > 0) {
              rest = trim(substr(s, endq + 1));
              if (rest == "" || substr(rest, 1, 1) == "#") {
                inner = substr(s, 2, endq - 2);
                out = ""; m = length(inner);
                for (i = 1; i <= m; i++) {
                  c = substr(inner, i, 1);
                  if (c == "$") { exit 2 }
                  if (c == "\\\\" && i < m) {
                    nx = substr(inner, i + 1, 1);
                    if (nx == "$") { out = out "$"; i++; continue }
                    if (nx == "n" || nx == "r") { exit 3 }
                    out = out "\\\\" nx;
                    i++;
                    continue;
                  }
                  out = out c;
                }
                printf "%s", trim(out);
                exit 0;
              }
            }
          }
          plain = s;
          if (q == sq) {
            rest_s = substr(s, 2);
            idx = index(rest_s, sq);
            if (idx > 0) {
              after = trim(substr(rest_s, idx + 1));
              plain = (after == "" || substr(after, 1, 1) == "#") ? trim(substr(rest_s, 1, idx - 1)) : strip_edge_quotes(s);
            } else {
              plain = strip_edge_quotes(s);
            }
          } else if (q == "\\"") {
            plain = strip_edge_quotes(s);
          } else {
            h = index(s, "#");
            plain = (h > 0) ? trim(substr(s, 1, h - 1)) : s;
          }
          out = ""; m = length(plain);
          for (i = 1; i <= m; i++) {
            c = substr(plain, i, 1);
            if (c == "$") {
              bs = 0; j = i - 1;
              while (j >= 1 && substr(plain, j, 1) == "\\\\") { bs++; j-- }
              if (bs % 2 == 0) { exit 2 }
              out = substr(out, 1, length(out) - 1) "$";
            } else {
              out = out c;
            }
          }
          printf "%s", out;
        }
      ') || {
        awk_rc=$?
        if [ "$awk_rc" -eq 3 ]; then
          echo "eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH in .env* must not contain line-break escape sequences." >&2
        elif [ "$awk_rc" -eq 4 ]; then
          echo "eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH in .env* must not use backtick quotes." >&2
        else
          echo "eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH in .env* contains unescaped '$' variable expansion; escape '\\\\$'." >&2
        fi
        return 1
      }
      printf '%s' "$parsed_v"
    }
    normalize_phys_abs() {
      np_in="$1"
      np_norm=""
      np_old_ifs="$IFS"
      IFS='/'
      set -f
      for np_seg in $np_in; do
        case "$np_seg" in
          ""|".") continue ;;
          "..")
            case "$np_norm" in
              ""|"/") np_norm="" ;;
              */*) np_norm="\${np_norm%/*}" ;;
              *) np_norm="" ;;
            esac
            ;;
          *) np_norm="$np_norm/$np_seg" ;;
        esac
      done
      set +f
      IFS="$np_old_ifs"
      [ -z "$np_norm" ] && np_norm="/"
      np_probe="$np_norm"
      np_tail=""
      while [ -n "$np_probe" ] && [ "$np_probe" != "/" ] && [ ! -d "$np_probe" ]; do
        np_base="\${np_probe##*/}"
        if [ -n "$np_tail" ]; then
          np_tail="$np_base/$np_tail"
        else
          np_tail="$np_base"
        fi
        np_probe="\${np_probe%/*}"
        [ -z "$np_probe" ] && np_probe="/"
      done
      if [ -d "$np_probe" ]; then
        np_phys=$(cd "$np_probe" 2>/dev/null && pwd -P || echo "")
        if [ -z "$np_phys" ]; then
          return 1
        fi
        if [ -n "$np_tail" ]; then
          np_norm="\${np_phys%/}/$np_tail"
        else
          np_norm="$np_phys"
        fi
      fi
      printf '%s' "$np_norm"
    }
    check_abs_against_staged() {
      chk_abs="$1"
      if [ "$chk_abs" = "$repo_physical" ]; then
        echo "eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH resolves to repository root." >&2
        exit 1
      fi
      case "$chk_abs" in
        "$repo_physical"/*)
          rel_cfg="\${chk_abs#"$repo_physical/"}"
          if ! git diff --cached -z --name-only --diff-filter=ACMRT | REL_CFG="$rel_cfg" xargs -0 sh -c '
            rcfg="$REL_CFG"
            for sf in "$@"; do
              [ -z "$sf" ] && continue
              case "$sf" in
                "$rcfg"|"$rcfg".*)
                  suffix="\${sf#"$rcfg".}"
                  if [ "$sf" = "$rcfg" ] || [ "\${suffix#*/}" = "$suffix" ]; then
                    echo "eggy: refusing to commit configured BACKOFFICE_STAFF_STORE_PATH or sidecar files:" >&2
                    printf "%s\\n" "$sf" >&2
                    exit 255
                  fi
                  ;;
              esac
            done
          ' sh; then
            exit 1
          fi
          ;;
      esac
    }
    cfg_paths=""
    case "\${BACKOFFICE_STAFF_STORE_PATH:-}" in
      *'
'*|*"$(printf '\\r')"*)
        echo "eggy: refusing commit because BACKOFFICE_STAFF_STORE_PATH contains a line break." >&2
        exit 1
        ;;
    esac
    env_cfg_val=$(printf '%s' "\${BACKOFFICE_STAFF_STORE_PATH:-}" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
    [ -n "$env_cfg_val" ] && cfg_paths="$env_cfg_val"
    for envf in .env .env.local .env.development .env.development.local .env.production .env.production.local apps/backoffice/.env apps/backoffice/.env.local apps/backoffice/.env.development apps/backoffice/.env.development.local apps/backoffice/.env.production apps/backoffice/.env.production.local; do
      if [ -e "$envf" ] && [ ! -r "$envf" ]; then
        echo "eggy: unable to read '$envf' while verifying BACKOFFICE_STAFF_STORE_PATH." >&2
        exit 1
      fi
      if [ -f "$envf" ]; then
        matched_lines=$(grep -E '^[[:space:]]*(export[[:space:]]+)?BACKOFFICE_STAFF_STORE_PATH[[:space:]]*=' "$envf" || true)
        if [ -n "$matched_lines" ]; then
          while IFS= read -r env_line; do
            [ -z "$env_line" ] && continue
            val=$(parse_bo_env_val "\${env_line#*=}") || exit 1
            [ -n "$val" ] && cfg_paths="$cfg_paths
$val"
          done <<EOF
$matched_lines
EOF
        fi
      fi
    done
    while IFS= read -r cfg_p; do
      cfg_p=$(printf '%s' "$cfg_p" | sed -E 's/^[[:space:]]+//; s/[[:space:]]+$//')
      [ -z "$cfg_p" ] && continue
      case "$cfg_p" in
        "$repo_logical"/*) abs_p="$repo_physical/\${cfg_p#"$repo_logical/"}" ;;
        "$git_top"/*) abs_p="$repo_physical/\${cfg_p#"$git_top/"}" ;;
        /*) abs_p="$cfg_p" ;;
        *) abs_p="$repo_physical/$cfg_p" ;;
      esac
      link_norm_abs=$(normalize_phys_abs "$abs_p") || {
        echo "eggy: unable to resolve configured BACKOFFICE_STAFF_STORE_PATH '$cfg_p' safely." >&2
        exit 1
      }
      check_abs_against_staged "$link_norm_abs"
      cur_sym="$link_norm_abs"
      sym_hop=0
      while [ -L "$cur_sym" ]; do
        sym_hop=$((sym_hop + 1))
        if [ "$sym_hop" -gt 40 ]; then
          echo "eggy: unable to resolve symlinked BACKOFFICE_STAFF_STORE_PATH '$cfg_p' (too many symlink levels)." >&2
          exit 1
        fi
        link_dest=$(readlink "$cur_sym" 2>/dev/null || echo "")
        if [ -z "$link_dest" ]; then
          echo "eggy: unable to resolve symlinked BACKOFFICE_STAFF_STORE_PATH '$cfg_p' safely." >&2
          exit 1
        fi
        case "$link_dest" in
          /*) next_sym="$link_dest" ;;
          *)
            sym_parent="\${cur_sym%/*}"
            [ -z "$sym_parent" ] && sym_parent="/"
            phys_sym_parent=$(cd "$sym_parent" 2>/dev/null && pwd -P || echo "")
            if [ -z "$phys_sym_parent" ]; then
              echo "eggy: unable to resolve symlinked BACKOFFICE_STAFF_STORE_PATH '$cfg_p' safely." >&2
              exit 1
            fi
            next_sym="\${phys_sym_parent%/}/$link_dest"
            ;;
        esac
        cur_sym=$(normalize_phys_abs "$next_sym") || {
          echo "eggy: unable to resolve symlinked BACKOFFICE_STAFF_STORE_PATH '$cfg_p' safely." >&2
          exit 1
        }
      done
      if [ "$cur_sym" != "$link_norm_abs" ]; then
        check_abs_against_staged "$cur_sym"
      fi
    done <<EOF
$cfg_paths
EOF
  fi
fi

if [ "\${EGGY_VERIFIERS_ALREADY_RAN:-0}" != "1" ]; then
  if [ -f "scripts/verify-design-system.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-design-system.mjs
  fi

  if [ -f "scripts/verify-nextjs-best-practices.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-nextjs-best-practices.mjs
  fi

  if [ -f "scripts/verify-backend-architecture.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-backend-architecture.mjs
  fi

  if [ -f "scripts/verify-security.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-security.mjs
  fi

  if [ -f "scripts/verify-production-readiness.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-production-readiness.mjs
  fi

  if [ -f "scripts/verify-marketplace-readiness.mjs" ] && command -v node >/dev/null 2>&1; then
    node scripts/verify-marketplace-readiness.mjs
  fi
fi

exit 0
`
}

function normalizeLockedLocalMergeBranches(
  devBranch = 'dev',
  extraBranches: Array<string | null | undefined> = ['hotfix']
): string[] {
  const safeDev = validateBranchName(devBranch, 'dev branch')
  const extras = extraBranches
    .map((b) => String(b ?? '').trim())
    .filter((b) => Boolean(b) && b.toLowerCase() !== 'none')
    .map((b) => extractVersionedBranchStem(b, 'locked branch'))
    .filter((b): b is string => Boolean(b))
  return [...new Set([safeDev, ...extras])]
}

export function buildPrePushHookContent(protectedBranches: string[]): string {
  const validatedBranches = protectedBranches
    .map((b) => String(b ?? '').trim())
    .filter((b) => Boolean(b) && b.toLowerCase() !== 'none')
    .map((b) => extractVersionedBranchStem(b, 'protected branch'))
    .filter((b): b is string => Boolean(b))
  const uniqueProtected = [...new Set(validatedBranches)].join(' ')
  return `#!/bin/sh
# Eggy pre-push guard (protects '${uniqueProtected}', 'release/*', 'hotfix/*', and SemVer release tags 'v*.*.*' from direct pushes, including on GitHub Free private repositories).
set -eu

while read -r local_ref local_sha remote_ref remote_sha; do
  [ -z "$remote_ref" ] && continue
  case "$remote_ref" in
    refs/tags/v[0-9]*.[0-9]*.[0-9]*|refs/tags/v[0-9]*.[0-9]*|refs/tags/v[0-9]*)
      echo "eggy: direct push or overwrite of release or floating tag '$remote_ref' is blocked. Release tags are published exclusively via 'eggy production' / GitHub Release CI." >&2
      exit 1
      ;;
  esac
  for protected in ${uniqueProtected}; do
    if [ "$remote_ref" = "refs/heads/$protected" ]; then
      echo "eggy: direct push to protected branch '$protected' is blocked. Push a work branch (<type>/<slug>) via 'eggy push' or cut releases via 'eggy release'." >&2
      exit 1
    fi
  done
  case "$local_sha" in
    *[!0]*) ;;
    *) continue ;;
  esac
  case "$remote_ref" in
    refs/heads/release/*)
      echo "eggy: direct push to ephemeral release branch '\${remote_ref#refs/heads/}' is blocked. Run 'eggy task fix \\"<title>\\" --release' or 'eggy release' instead." >&2
      exit 1
      ;;
    refs/heads/hotfix/*)
      echo "eggy: direct push to ephemeral hotfix branch '\${remote_ref#refs/heads/}' is blocked. Run 'eggy hotfix \\"<title>\\"' or 'eggy task fix \\"<title>\\" --hotfix' instead." >&2
      exit 1
      ;;
  esac
done

exit 0
`
}

export function buildPreMergeCommitHookContent(
  devBranch = 'dev',
  extraBranches: Array<string | null | undefined> = ['hotfix']
): string {
  const lockedList = normalizeLockedLocalMergeBranches(devBranch, extraBranches).join(' ')
  return `#!/bin/sh
# Eggy pre-merge-commit guard (locks local '${lockedList}' branch(es) against merges from anywhere).
set -eu

branch=$(git symbolic-ref --quiet --short HEAD 2>/dev/null || echo "")
for locked in ${lockedList}; do
  case "$branch" in
    "$locked"|"$locked"/v*)
      git reset --merge >/dev/null 2>&1 || true
      echo "eggy: local merges into '$branch' are locked and rejected. Push your work branch and merge via remote Pull Request ('eggy push')." >&2
      exit 1
      ;;
  esac
done

exit 0
`
}

export function buildReferenceTransactionHookContent(
  devBranch = 'dev',
  extraBranches: Array<string | null | undefined> = ['hotfix']
): string {
  const lockedList = normalizeLockedLocalMergeBranches(devBranch, extraBranches).join(' ')
  return `#!/bin/sh
# Eggy reference-transaction guard (locks local '${lockedList}' branch(es) against fast-forward, non-fast-forward, and --no-verify merges from anywhere; allows only atomic/fast-forward sync from 'origin/<branch>').
set -eu

if [ "\${1:-}" != "prepared" ]; then
  exit 0
fi

tx_lines=$(cat)
if [ -z "$tx_lines" ]; then
  exit 0
fi

resolve_expected_origin_sha() {
  target_branch="$1"
  in_tx_sha=$(printf '%s\\n' "$tx_lines" | awk -v r="refs/remotes/origin/$target_branch" '$3 == r { val = $2 } END { if (val != "") print val }')
  if [ -n "$in_tx_sha" ]; then
    case "$in_tx_sha" in
      *[!0]*) printf '%s\\n' "$in_tx_sha"; return 0 ;;
    esac
  fi
  git rev-parse --verify --quiet "refs/remotes/origin/$target_branch" 2>/dev/null || echo ""
}

printf '%s\\n' "$tx_lines" | while read -r old_val new_val ref_name; do
  [ -z "$ref_name" ] && continue
  for locked in ${lockedList}; do
    case "$ref_name" in
      "refs/heads/$locked"|"refs/heads/$locked"/v*)
        locked_short="\${ref_name#refs/heads/}"
        case "$old_val" in
          ""|*[!0]*) ;;
          *) continue ;;
        esac
        case "$new_val" in
          ""|*[!0]*) ;;
          *) continue ;;
        esac
        if [ "$old_val" = "$new_val" ]; then
          continue
        fi
        origin_sha=$(resolve_expected_origin_sha "$locked_short")
        if [ -z "$origin_sha" ] || [ "$new_val" != "$origin_sha" ]; then
          echo "eggy: local branch '$locked_short' is locked — rejecting local merge/update (only fast-forward sync from 'origin/$locked_short' is permitted; merge exclusively via remote Pull Request / 'eggy push')." >&2
          exit 1
        fi
        ;;
    esac
  done
done

exit 0
`
}
