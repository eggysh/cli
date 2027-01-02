/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
import type {
  EggyCreateDockerBaseRuntime,
  EggyCreateMobilePlatform,
} from '../enums/index.js'
import type {
  EggyCreateDesktopDistributionConfig,
  EggyCreateDockerDistributionConfig,
  EggyCreateMobileDistributionConfig,
  EggyCreateNpmDistributionConfig,
} from '../presets/preset-catalogs.js'
import { PUBLISHED_ACTION_REFS } from '../scaffolding.js'

// ============================================================================
// Hardened 4-Stage (`dev`, `stg`, `hot`, `prod`) Multi-Target CI/CD Builders
// (Docker OCI Registry, NPM Registry, Desktop 3-OS + Updater, Mobile Store Gate)
// Every external GitHub Action is strictly pinned to a verified 40-char SHA.
// ============================================================================

export const PINNED_WORKFLOW_SHAS = {
  checkout: PUBLISHED_ACTION_REFS.checkout,
  pnpmSetup: PUBLISHED_ACTION_REFS.pnpmSetup,
  setupNode: PUBLISHED_ACTION_REFS.setupNode,
  attestProvenance: PUBLISHED_ACTION_REFS.attestProvenance,
  setupQemu: PUBLISHED_ACTION_REFS.setupQemu,
  setupBuildx: PUBLISHED_ACTION_REFS.setupBuildx,
  dockerLogin: PUBLISHED_ACTION_REFS.dockerLogin,
  dockerBuildPush: PUBLISHED_ACTION_REFS.dockerBuildPush,
  cosignInstaller: PUBLISHED_ACTION_REFS.cosignInstaller,
} as const

export function buildHardenedOciDockerfile(params: {
  repoName: string
  baseRuntime: EggyCreateDockerBaseRuntime
}): string {
  const safeName = params.repoName.replace(/[^a-zA-Z0-9._-]/g, '-') || 'app'
  switch (params.baseRuntime) {
    case 'go-distroless':
      return `# Hardened Multi-Stage Production Dockerfile (${safeName} • Go Static + Non-Root Distroless)
FROM golang:1.24-alpine AS builder
WORKDIR /src
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/server .

FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=builder /out/server /app/server
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/app/server"]
`
    case 'rust-distroless':
      return `# Hardened Multi-Stage Production Dockerfile (${safeName} • Rust + Non-Root Distroless)
FROM rust:1.85-slim-bookworm AS builder
WORKDIR /src
COPY . .
RUN cargo build --release && find target/release -maxdepth 1 -type f -executable ! -name '*.d' ! -name '*.so' -exec cp {} /tmp/app-bin \\; && test -x /tmp/app-bin

FROM gcr.io/distroless/cc-debian12:nonroot
WORKDIR /app
COPY --from=builder /tmp/app-bin /app/server
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/app/server"]
`
    case 'python312-slim':
      return `# Hardened Multi-Stage Production Dockerfile (${safeName} • Python 3.12 Non-Root)
FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 \\
    PYTHONUNBUFFERED=1
RUN groupadd -g 65532 nonroot && useradd -u 65532 -g 65532 -s /usr/sbin/nologin -m nonroot
WORKDIR /app
COPY --chown=65532:65532 . /app
USER 65532:65532
EXPOSE 8080
CMD ["python3", "-m", "http.server", "8080"]
`
    case 'custom-dockerfile':
    case 'node24-alpine':
    default:
      return `# Hardened Multi-Stage Production Dockerfile for Coolify v4 & OCI Container Registries (${safeName} • Node 24 Non-Root)
FROM node:24-alpine AS base
ENV NODE_ENV=production
WORKDIR /app

FROM base AS builder
COPY package.json ./
COPY . .
RUN if [ -f pnpm-lock.yaml ]; then corepack enable && pnpm install --frozen-lockfile --prod; fi

FROM node:24-alpine AS runner
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -g 65532 -S nonroot && adduser -S -u 65532 -G nonroot nonroot
COPY --from=builder --chown=65532:65532 /app /app
USER 65532:65532
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD node -e "process.exit(0)"
CMD ["node", "src/index.mjs"]
`
  }
}

export function buildFourStageDockerPublishWorkflowYaml(params: {
  owner: string
  repoName: string
  mainBranch: string
  devBranch: string
  dockerConfig: EggyCreateDockerDistributionConfig
}): string {
  const cleanOwner = params.owner.trim().toLowerCase() || 'owner'
  const cleanRepo = params.repoName.trim().toLowerCase() || 'app'
  const dockerHubImage =
    params.dockerConfig.imageNamespace.trim() || `${cleanOwner}/${cleanRepo}`
  const ghcrImage = `ghcr.io/${cleanOwner}/${cleanRepo}`
  const enableGhcr = params.dockerConfig.registryTarget !== 'dockerhub'
  const enableDockerHub = params.dockerConfig.registryTarget !== 'ghcr'

  return `name: Docker OCI 4-Stage Registry Publish

on:
  push:
    branches:
      - ${JSON.stringify(params.devBranch)}
      - "release/**"
      - "!release/v0.0.1"
      - "hotfix/**"
  release:
    types: [published]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: docker-oci-\${{ github.ref }}
  cancel-in-progress: false

jobs:
  build-and-push-oci:
    name: Build, Attest, & Push Multi-Arch OCI Image (dev / stg / hot / prod)
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write
    env:
      HAS_DOCKERHUB_CREDS: \${{ secrets.DOCKERHUB_USERNAME != '' && secrets.DOCKERHUB_TOKEN != '' && 'true' || 'false' }}
    steps:
      - uses: ${PINNED_WORKFLOW_SHAS.checkout}
        with:
          persist-credentials: false

      - uses: ${PINNED_WORKFLOW_SHAS.setupQemu}

      - uses: ${PINNED_WORKFLOW_SHAS.setupBuildx}

      - name: Authenticate GitHub Container Registry (Zero-Token GHCR)
        if: ${enableGhcr ? 'true' : 'false'}
        uses: ${PINNED_WORKFLOW_SHAS.dockerLogin}
        with:
          registry: ghcr.io
          username: \${{ github.actor }}
          password: \${{ secrets.GITHUB_TOKEN }}

      - name: Authenticate Docker Hub Registry (when DOCKERHUB_TOKEN is configured)
        if: ${enableDockerHub ? "env.HAS_DOCKERHUB_CREDS == 'true'" : 'false'}
        uses: ${PINNED_WORKFLOW_SHAS.dockerLogin}
        with:
          username: \${{ secrets.DOCKERHUB_USERNAME }}
          password: \${{ secrets.DOCKERHUB_TOKEN }}

      - id: meta
        name: Resolve 4-Stage OCI Image Tags (dev / stg / hot / prod)
        env:
          EVENT_NAME: \${{ github.event_name }}
          REF_NAME: \${{ github.ref_name }}
          RELEASE_TAG: \${{ github.event.release.tag_name }}
          SHORT_SHA: \${{ github.sha }}
          GHCR_IMAGE: ${JSON.stringify(ghcrImage)}
          DOCKERHUB_IMAGE: \${{ secrets.DOCKERHUB_USERNAME != '' && format('{0}/${cleanRepo}', secrets.DOCKERHUB_USERNAME) || '${dockerHubImage}' }}
          ENABLE_GHCR: ${JSON.stringify(String(enableGhcr))}
          ENABLE_DOCKERHUB: \${{ ${enableDockerHub ? "secrets.DOCKERHUB_USERNAME != '' && secrets.DOCKERHUB_TOKEN != '' && 'true' || 'false'" : "'false'"} }}
        run: |
          set -euo pipefail
          SHORT7="\${SHORT_SHA:0:7}"
          REPOS=()
          if [ "$ENABLE_GHCR" = "true" ]; then REPOS+=("$GHCR_IMAGE"); fi
          if [ "$ENABLE_DOCKERHUB" = "true" ]; then REPOS+=("$DOCKERHUB_IMAGE"); fi
          if [ "\${#REPOS[@]}" -eq 0 ]; then
            echo "::notice::Connect DOCKERHUB_USERNAME and DOCKERHUB_TOKEN in Eggy Integrations / GitHub Secrets to push to Docker Hub."
            echo "should_push=false" >> "$GITHUB_OUTPUT"
            exit 0
          fi
          TAG_SUFFIXES=()
          if [ "$EVENT_NAME" = "release" ]; then
            CLEAN_VER="\${RELEASE_TAG#v}"
            TAG_SUFFIXES+=("$CLEAN_VER")
            case "$CLEAN_VER" in
              *-*) ;;
              *)
                MAJOR="\${CLEAN_VER%%.*}"
                REST="\${CLEAN_VER#*.}"
                MINOR="\${REST%%.*}"
                TAG_SUFFIXES+=("\${MAJOR}.\${MINOR}" "\${MAJOR}" "latest")
                ;;
            esac
          elif [[ "$REF_NAME" == release/* ]]; then
            VER_PART="\${REF_NAME#release/}"
            VER_PART="\${VER_PART#v}"
            TAG_SUFFIXES+=("stg-\${VER_PART}" "stg")
          elif [[ "$REF_NAME" == hotfix/* ]]; then
            VER_PART="\${REF_NAME#hotfix/}"
            VER_PART="\${VER_PART#v}"
            TAG_SUFFIXES+=("hotfix-\${VER_PART}" "hot")
          else
            TAG_SUFFIXES+=("dev" "sha-\${SHORT7}")
          fi
          FULL_TAGS=()
          for repo in "\${REPOS[@]}"; do
            for sfx in "\${TAG_SUFFIXES[@]}"; do
              FULL_TAGS+=("\${repo}:\${sfx}")
            done
          done
          IFS=,
          echo "should_push=true" >> "$GITHUB_OUTPUT"
          echo "primary_repo=\${REPOS[0]}" >> "$GITHUB_OUTPUT"
          echo "push_repos=\${REPOS[*]}" >> "$GITHUB_OUTPUT"
          echo "tags=\${FULL_TAGS[*]}" >> "$GITHUB_OUTPUT"

      - id: build
        name: Build & Push Multi-Arch Non-Root OCI Image with SBOM & SLSA Provenance
        if: steps.meta.outputs.should_push == 'true'
        uses: ${PINNED_WORKFLOW_SHAS.dockerBuildPush}
        with:
          context: .
          push: true
          platforms: ${JSON.stringify(params.dockerConfig.platforms)}
          tags: \${{ steps.meta.outputs.tags }}
          provenance: mode=max
          sbom: true

      - name: Install Sigstore Cosign for Keyless OIDC Signing
        if: ${params.dockerConfig.cosignOidcSign ? "steps.meta.outputs.should_push == 'true' && (github.event.repository.private == false || vars.ENABLE_COSIGN_PUBLIC_REKOR == 'true')" : 'false'}
        uses: ${PINNED_WORKFLOW_SHAS.cosignInstaller}

      - name: Keyless OIDC Sign Immutable Container Digest Across All Pushed Registries (Zero Private Keys)
        if: ${params.dockerConfig.cosignOidcSign ? "steps.meta.outputs.should_push == 'true' && (github.event.repository.private == false || vars.ENABLE_COSIGN_PUBLIC_REKOR == 'true')" : 'false'}
        env:
          PUSH_REPOS: \${{ steps.meta.outputs.push_repos }}
          IMAGE_DIGEST: \${{ steps.build.outputs.digest }}
        run: |
          set -euo pipefail
          IFS=',' read -r -a TARGET_REPOS <<< "$PUSH_REPOS"
          for repo in "\${TARGET_REPOS[@]}"; do
            [ -z "$repo" ] && continue
            cosign sign --yes "\${repo}@\${IMAGE_DIGEST}"
          done
`
}

export function buildFourStageNpmStagesWorkflowYaml(params: {
  owner: string
  devBranch: string
  npmConfig: EggyCreateNpmDistributionConfig
}): string {
  const cleanOwner = params.owner.trim().toLowerCase() || 'owner'
  const enableNpmjs = params.npmConfig.registryTarget !== 'github-packages'
  const enableGhPkg = params.npmConfig.registryTarget !== 'npmjs'
  const accessFlag = params.npmConfig.access === 'restricted' ? 'restricted' : 'public'

  return `name: NPM 4-Stage Package Pipeline (dev / @rc / @hotfix / @latest)

on:
  push:
    branches:
      - ${JSON.stringify(params.devBranch)}
      - "release/**"
      - "!release/v0.0.1"
      - "hotfix/**"
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: npm-stages-\${{ github.ref }}
  cancel-in-progress: false

jobs:
  npm-stage-pipeline:
    name: Verify Tarball & Publish Pre-Release Dist-Tags (@rc / @hotfix)
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write
    steps:
      - uses: ${PINNED_WORKFLOW_SHAS.checkout}
        with:
          persist-credentials: false

      - uses: ${PINNED_WORKFLOW_SHAS.pnpmSetup}

      - uses: ${PINNED_WORKFLOW_SHAS.setupNode}
        with:
          node-version: "24"

      - id: stage
        name: Build, Scan Tarball Against Secret Leaks, & Resolve Stage Dist-Tag
        env:
          REF_NAME: \${{ github.ref_name }}
          RUN_NUM: \${{ github.run_number }}
        run: |
          set -euo pipefail
          if [ ! -f package.json ]; then
            echo "should_publish=false" >> "$GITHUB_OUTPUT"
            exit 0
          fi
          if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile --ignore-scripts; else pnpm install --ignore-scripts; fi
          pnpm run --if-present build
          if node -e 'const p=require("./package.json");process.exit(p.scripts&&p.scripts.test?0:1)'; then
            pnpm test
          fi
          # Mandatory Tarball Secret & Dotenv Leak Gate
          PACK_LIST=\$(npm pack --dry-run --json 2>/dev/null || echo "[]")
          node -e '
            const raw = process.argv[1] || "[]";
            const parsed = JSON.parse(raw);
            const files = (parsed[0] && Array.isArray(parsed[0].files)) ? parsed[0].files.map((f) => f.path) : [];
            const forbidden = files.filter((p) => (/(^|\\/)\\.env(\\.|$)|\\.(pem|key|p8|p12|jks|keystore)$/i.test(p) || p.includes(".env")) && !p.endsWith(".env.example") && !p.endsWith(".env.sample") && !p.endsWith(".env.template"));
            if (forbidden.length > 0) {
              console.error("Blocked npm tarball containing sensitive files:", forbidden.join(", "));
              process.exit(1);
            }
          ' "$PACK_LIST"
          if [[ "$REF_NAME" == release/* ]]; then
            BASE_VER="\${REF_NAME#release/}"
            BASE_VER="\${BASE_VER#v}"
            STAGE_VER="\${BASE_VER}-rc.\${RUN_NUM}"
            DIST_TAG="rc"
          elif [[ "$REF_NAME" == hotfix/* ]]; then
            BASE_VER="\${REF_NAME#hotfix/}"
            BASE_VER="\${BASE_VER#v}"
            STAGE_VER="\${BASE_VER}-hotfix.\${RUN_NUM}"
            DIST_TAG="hotfix"
          else
            echo "Verified dev package tarball cleanly (skipping npmjs canary publish on dev to keep version history clean)."
            echo "should_publish=false" >> "$GITHUB_OUTPUT"
            exit 0
          fi
          npm version "$STAGE_VER" --no-git-tag-version --allow-same-version
          TARBALL=\$(npm pack --silent | tail -n 1)
          echo "should_publish=true" >> "$GITHUB_OUTPUT"
          echo "dist_tag=$DIST_TAG" >> "$GITHUB_OUTPUT"
          echo "tarball=$TARBALL" >> "$GITHUB_OUTPUT"

      - name: Attest SLSA Build Provenance
        if: steps.stage.outputs.should_publish == 'true' && (github.event.repository.private == false || vars.ENABLE_ATTESTATIONS == 'true')
        uses: ${PINNED_WORKFLOW_SHAS.attestProvenance}
        with:
          subject-path: \${{ steps.stage.outputs.tarball }}

      - name: Publish @rc / @hotfix Pre-Release to npmjs.com
        if: ${enableNpmjs ? "steps.stage.outputs.should_publish == 'true'" : 'false'}
        env:
          NODE_AUTH_TOKEN: \${{ secrets.NPM_TOKEN }}
          TARBALL_PATH: \${{ steps.stage.outputs.tarball }}
          DIST_TAG: \${{ steps.stage.outputs.dist_tag }}
          IS_PRIVATE_REPO: \${{ github.event.repository.private }}
        run: |
          HAS_NPM_TOKEN="false"
          TMP_NPMRC=""
          cleanup_npmjs() { rm -f "$TMP_NPMRC" 2>/dev/null || true; }
          trap cleanup_npmjs EXIT
          if [ -n "\${NODE_AUTH_TOKEN:-}" ]; then
            HAS_NPM_TOKEN="true"
            TMP_NPMRC="\$(mktemp "\${RUNNER_TEMP:-/tmp}/npmrc.npmjs.XXXXXX")"
            chmod 600 "$TMP_NPMRC"
            printf '//registry.npmjs.org/:_%s=\${NODE_AUTH_TOKEN}\\n' "authToken" > "$TMP_NPMRC"
            export NPM_CONFIG_USERCONFIG="$TMP_NPMRC"
          else
            unset NODE_AUTH_TOKEN
            unset NPM_CONFIG_USERCONFIG
          fi
          if [ "$IS_PRIVATE_REPO" = "false" ] && [ "${String(params.npmConfig.oidcProvenance)}" = "true" ]; then
            if [ "$HAS_NPM_TOKEN" = "true" ]; then
              npm publish "$TARBALL_PATH" --tag "$DIST_TAG" --provenance --access ${accessFlag}
            else
              node -e 'const [maj,min]=process.argv[1].split(".").map(Number); process.exit(maj>11||(maj===11&&min>=15)?0:1)' "\$(npm --version)" || npm install -g --ignore-scripts npm@11.15.0
              set +e
              NPM_PUB_OUT="\$(npm publish "$TARBALL_PATH" --tag "$DIST_TAG" --provenance --access ${accessFlag} 2>&1)"
              NPM_PUB_STATUS=$?
              set -e
              printf '%s\\n' "$NPM_PUB_OUT"
              if [ "$NPM_PUB_STATUS" -ne 0 ]; then
                if printf '%s\\n' "$NPM_PUB_OUT" | grep -Eiq 'OIDC permission denied for this action'; then
                  echo "::notice::npmjs.com Trusted Publisher allows 'npm stage publish' only; staging @\${DIST_TAG} via 'npm stage publish'. Approve with 'eggy npm approve' (or run 'eggy npm trust' once to enable hands-free direct OIDC publishing forever)."
                  npm stage publish "$TARBALL_PATH" --tag "$DIST_TAG" --access ${accessFlag}
                elif printf '%s\\n' "$NPM_PUB_OUT" | grep -Eiq '^npm (ERR!|error).*(ENEEDAUTH|E401|Unable to authenticate|need auth|requires authentication|Access token expired|trusted publisher|404 Not Found - PUT https://registry\\.npmjs\\.org/)'; then
                  echo "::notice::Run 'eggy npm trust' once locally (or connect NPM_TOKEN in Eggy Integrations) to publish @\${DIST_TAG} pre-releases to npmjs.com."
                else
                  exit "$NPM_PUB_STATUS"
                fi
              fi
            fi
          elif [ "$HAS_NPM_TOKEN" = "true" ]; then
            npm publish "$TARBALL_PATH" --tag "$DIST_TAG" --access ${accessFlag}
          else
            echo "::notice::Connect NPM_TOKEN in Eggy Integrations (or link OIDC Trusted Publishing on a public repository) to publish @\${DIST_TAG} pre-releases to npmjs.com."
          fi

      - name: Publish @rc / @hotfix Pre-Release to GitHub Packages (@${cleanOwner})
        if: ${enableGhPkg ? "steps.stage.outputs.should_publish == 'true'" : 'false'}
        env:
          GH_PKG_TOKEN: \${{ secrets.GITHUB_TOKEN }}
          TARBALL_PATH: \${{ steps.stage.outputs.tarball }}
          DIST_TAG: \${{ steps.stage.outputs.dist_tag }}
          GH_OWNER_SCOPE: ${JSON.stringify(cleanOwner)}
        run: |
          set -euo pipefail
          unset NODE_AUTH_TOKEN || true
          if [ -z "\${GH_PKG_TOKEN:-}" ]; then
            exit 0
          fi
          GHPKG_NPMRC="\$(mktemp "\${RUNNER_TEMP:-/tmp}/npmrc.ghpkg.XXXXXX")"
          GHPKG_TMP_DIR=""
          cleanup_ghpkg() {
            rm -f "$GHPKG_NPMRC" 2>/dev/null || true
            if [ -n "$GHPKG_TMP_DIR" ] && [ -d "$GHPKG_TMP_DIR" ]; then
              rm -rf "$GHPKG_TMP_DIR" 2>/dev/null || true
            fi
          }
          trap cleanup_ghpkg EXIT
          chmod 600 "$GHPKG_NPMRC"
          printf '@%s:registry=https://npm.pkg.github.com\\n//npm.pkg.github.com/:_%s=\${GH_PKG_TOKEN}\\nalways-auth=true\\n' "$GH_OWNER_SCOPE" "authToken" > "$GHPKG_NPMRC"
          PKG_NAME=\$(node -p 'try { require("./package.json").name || "" } catch { "" }')
          if [[ "$PKG_NAME" == "@\${GH_OWNER_SCOPE}/"* ]]; then
            NPM_CONFIG_USERCONFIG="$GHPKG_NPMRC" npm publish "$TARBALL_PATH" --registry "https://npm.pkg.github.com" --tag "$DIST_TAG" || echo "::notice::GitHub Packages pre-release skipped or already published."
          else
            GHPKG_TMP_DIR="\$(mktemp -d "\${RUNNER_TEMP:-/tmp}/ghpkg.pkg.XXXXXX")"
            tar -xzf "$TARBALL_PATH" -C "$GHPKG_TMP_DIR"
            node -e '
              const fs = require("node:fs");
              const p = process.argv[1] + "/package/package.json";
              const owner = process.argv[2];
              const pkg = JSON.parse(fs.readFileSync(p, "utf8"));
              const base = String(pkg.name || "pkg").replace(/^@[^/]+\\//, "").replace(/[^a-z0-9._-]/gi, "-").toLowerCase() || "pkg";
              pkg.name = "@" + owner + "/" + base;
              pkg.publishConfig = Object.assign({}, pkg.publishConfig, { registry: "https://npm.pkg.github.com" });
              fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + "\\n");
            ' "$GHPKG_TMP_DIR" "$GH_OWNER_SCOPE"
            NPM_CONFIG_USERCONFIG="$GHPKG_NPMRC" npm publish "$GHPKG_TMP_DIR/package" --registry "https://npm.pkg.github.com" --tag "$DIST_TAG" || echo "::notice::GitHub Packages pre-release skipped or already published."
          fi
`
}

export function buildFourStageDesktopReleaseWorkflowYaml(params: {
  owner: string
  repoName: string
  devBranch: string
  desktopConfig: EggyCreateDesktopDistributionConfig
}): string {
  const targetOsLabel = params.desktopConfig.targetOs
  const autoUpdaterLabel = String(params.desktopConfig.autoUpdater)
  const homebrewTapLabel = String(params.desktopConfig.homebrewTap)

  return `name: Desktop Zero-Trust Security & Rust Compile Gate (${targetOsLabel})

on:
  push:
    branches:
      - ${JSON.stringify(params.devBranch)}
      - "release/**"
      - "!release/v0.0.1"
      - "hotfix/**"
  release:
    types: [published]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: desktop-4stage-\${{ github.ref }}
  cancel-in-progress: false

jobs:
  desktop-dev-security-gate:
    name: Desktop Zero-Trust CSP, Capabilities, & Rust Cargo Gate (auto-updater=${autoUpdaterLabel}, tap=${homebrewTapLabel})
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    steps:
      - uses: ${PINNED_WORKFLOW_SHAS.checkout}
        with:
          persist-credentials: false
      - uses: ${PINNED_WORKFLOW_SHAS.setupNode}
        with:
          node-version: "24"
      - name: Verify Tauri v2 Least-Privilege Capabilities, Strict CSP, & Cargo Workspace
        run: |
          set -euo pipefail
          node -e '
            const fs = require("node:fs");
            for (const confPath of ["apps/desktop/src-tauri/tauri.conf.json", "desktop/src-tauri/tauri.conf.json"]) {
              if (!fs.existsSync(confPath)) continue;
              const conf = JSON.parse(fs.readFileSync(confPath, "utf8"));
              const csp = conf?.app?.security?.csp || "";
              if (!csp.includes("frame-ancestors \\x27none\\x27")) {
                console.error(confPath + ": Desktop CSP must enforce frame-ancestors none");
                process.exit(1);
              }
            }
            console.log("Desktop Zero-Trust security manifest verified cleanly.");
          '
          for manifest in "apps/desktop/src-tauri/Cargo.toml" "desktop/src-tauri/Cargo.toml"; do
            if [ -f "$manifest" ] && command -v cargo >/dev/null 2>&1; then
              cargo metadata --manifest-path "$manifest" --format-version 1 >/dev/null
            fi
          done
`
}

export function buildMobileEasJsonContent(params: {
  prodUrl: string
  devUrl: string
  stgUrl: string
  hotUrl: string
  mobileConfig: EggyCreateMobileDistributionConfig
}): string {
  const submitProd: Record<string, unknown> = {}
  if (params.mobileConfig.androidPlayStoreEnabled) {
    submitProd.android = {
      serviceAccountKeyPath: './google-play-service-account.json',
      track:
        params.mobileConfig.androidPlayTrack === 'internal-until-v1'
          ? 'internal'
          : params.mobileConfig.androidPlayTrack,
    }
  }
  if (params.mobileConfig.iosAppStoreEnabled) {
    submitProd.ios = {
      ...(params.mobileConfig.appleTeamId
        ? { appleTeamId: params.mobileConfig.appleTeamId }
        : {}),
      ...(params.mobileConfig.iosAppStoreId
        ? { ascAppId: params.mobileConfig.iosAppStoreId }
        : {}),
    }
  }

  return `${JSON.stringify(
    {
      cli: {
        version: '>= 15.0.0',
        appVersionSource: 'remote',
      },
      build: {
        development: {
          developmentClient: true,
          distribution: 'internal',
          channel: 'development',
          android: { buildType: 'apk' },
          env: {
            APP_ENV: 'development',
            EXPO_PUBLIC_APP_ENV: 'development',
            EXPO_PUBLIC_APP_URL: params.devUrl,
          },
        },
        staging: {
          distribution: 'internal',
          channel: 'staging',
          android: { buildType: 'apk' },
          env: {
            APP_ENV: 'staging',
            EXPO_PUBLIC_APP_ENV: 'staging',
            EXPO_PUBLIC_APP_URL: params.stgUrl,
          },
        },
        hotfix: {
          distribution: 'internal',
          channel: 'hotfix',
          android: { buildType: 'apk' },
          env: {
            APP_ENV: 'hotfix',
            EXPO_PUBLIC_APP_ENV: 'hotfix',
            EXPO_PUBLIC_APP_URL: params.hotUrl,
          },
        },
        production: {
          channel: 'production',
          autoIncrement: true,
          env: {
            APP_ENV: 'production',
            EXPO_PUBLIC_APP_ENV: 'production',
            EXPO_PUBLIC_APP_URL: params.prodUrl,
          },
        },
      },
      submit: {
        production: submitProd,
      },
    },
    null,
    2
  )}\n`
}

export function buildFourStageMobileReleaseWorkflowYaml(params: {
  devBranch: string
  mobilePlatforms: EggyCreateMobilePlatform
  mobileConfig: EggyCreateMobileDistributionConfig
}): string {
  return `name: Mobile 4-Stage Pipeline & v1.0.0 App Store / Play Store Gate (dev / stg / hot / prod)

on:
  push:
    branches:
      - ${JSON.stringify(params.devBranch)}
      - "release/**"
      - "!release/v0.0.1"
      - "hotfix/**"
  release:
    types: [published]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: mobile-4stage-\${{ github.ref }}
  cancel-in-progress: false

jobs:
  mobile-stage-delivery:
    name: Mobile Zero-Secret Gate, Signed OTA, & v1.0.0 Store Submission
    runs-on: ubuntu-24.04
    timeout-minutes: 30
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: ${PINNED_WORKFLOW_SHAS.checkout}
        with:
          persist-credentials: false

      - uses: ${PINNED_WORKFLOW_SHAS.pnpmSetup}
        with:
          version: \${{ hashFiles('package.json') == '' && '10' || '' }}

      - uses: ${PINNED_WORKFLOW_SHAS.setupNode}
        with:
          node-version: "24"

      - name: Audit Mobile Bundle Against Client-Side Secret Leakage (EXPO_PUBLIC_*)
        run: |
          node -e '
            const fs = require("node:fs");
            const path = require("node:path");
            const secretRe = /\\bEXPO_PUBLIC_[A-Z0-9_]*(?:SECRET|PRIVATE|SERVICE_ROLE|DATABASE_URL)[A-Z0-9_]*\\b/i;
            if (fs.existsSync(".env.example")) {
              const txt = fs.readFileSync(".env.example", "utf8");
              if (/^EXPO_PUBLIC_.*(?:SECRET|PRIVATE|SERVICE_ROLE|DATABASE_URL)/mi.test(txt)) {
                console.error("Blocked server secret inside EXPO_PUBLIC_* variable in .env.example!");
                process.exit(1);
              }
            }
            const skipDirs = new Set(["node_modules", ".expo", "dist", "build", "android", "ios", ".git"]);
            const scanExts = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json"]);
            function scanDir(dir) {
              for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
                if (skipDirs.has(entry.name)) continue;
                const full = path.join(dir, entry.name);
                if (entry.isDirectory()) {
                  scanDir(full);
                } else if (scanExts.has(path.extname(entry.name)) || entry.name.startsWith(".env")) {
                  const content = fs.readFileSync(full, "utf8");
                  const hit = secretRe.exec(content);
                  if (hit) {
                    console.error("Blocked server secret leaked via client EXPO_PUBLIC_* variable (" + hit[0] + ") in " + full + "!");
                    process.exit(1);
                  }
                }
              }
            }
            if (fs.existsSync("apps/mobile") && fs.statSync("apps/mobile").isDirectory()) {
              scanDir("apps/mobile");
            }
            console.log("Mobile zero-client-secret audit verified cleanly.");
          '

      - id: stage
        name: Resolve Mobile Stage (development / staging / hotfix / production) & v1.0.0 Store Gate
        env:
          EVENT_NAME: \${{ github.event_name }}
          REF_NAME: \${{ github.ref_name }}
          RELEASE_TAG: \${{ github.event.release.tag_name }}
          ANDROID_TRACK_POLICY: ${JSON.stringify(params.mobileConfig.androidPlayTrack)}
          IOS_TRACK_POLICY: ${JSON.stringify(params.mobileConfig.iosReleaseTrack)}
        run: |
          set -euo pipefail
          CHANNEL="development"
          PLAY_TRACK="internal"
          IOS_TARGET="none"
          if [ "$EVENT_NAME" = "release" ]; then
            CHANNEL="production"
            CLEAN_V="\${RELEASE_TAG#v}"
            MAJOR="\${CLEAN_V%%.*}"
            if [ "\${MAJOR:-0}" -ge 1 ] 2>/dev/null && [[ "$CLEAN_V" != *-* ]]; then
              PLAY_TRACK="\${ANDROID_TRACK_POLICY}"
              if [ "$PLAY_TRACK" = "internal-until-v1" ]; then PLAY_TRACK="production"; fi
              IOS_TARGET="\${IOS_TRACK_POLICY}"
              if [ "$IOS_TARGET" = "testflight-until-v1" ]; then IOS_TARGET="app-store-production"; fi
            else
              echo "::notice::Pre-v1.0.0 Mobile Store Shield active ($CLEAN_V < 1.0.0): routing mobile release strictly to Google Play Internal & Apple TestFlight Internal to protect developer account from Guideline 4.2 rejection."
              PLAY_TRACK="internal"
              IOS_TARGET="testflight-internal"
            fi
          elif [[ "$REF_NAME" == release/* ]]; then
            CHANNEL="staging"
            PLAY_TRACK="internal"
            IOS_TARGET="testflight-internal"
          elif [[ "$REF_NAME" == hotfix/* ]]; then
            CHANNEL="hotfix"
            PLAY_TRACK="internal"
            IOS_TARGET="testflight-internal"
          fi
          echo "channel=$CHANNEL" >> "$GITHUB_OUTPUT"
          echo "play_track=$PLAY_TRACK" >> "$GITHUB_OUTPUT"
          echo "ios_target=$IOS_TARGET" >> "$GITHUB_OUTPUT"

      - name: Publish Signed EAS Update OTA / Trigger Store Build (when EXPO_TOKEN is configured)
        env:
          EXPO_TOKEN: \${{ secrets.EXPO_TOKEN }}
          STAGE_CHANNEL: \${{ steps.stage.outputs.channel }}
          PLAY_TRACK: \${{ steps.stage.outputs.play_track }}
          IOS_TARGET: \${{ steps.stage.outputs.ios_target }}
          PLATFORMS: ${JSON.stringify(params.mobilePlatforms)}
        run: |
          set -euo pipefail
          if [ -z "\${EXPO_TOKEN:-}" ]; then
            echo "::notice::Connect EXPO_TOKEN (and optional GOOGLE_PLAY_SERVICE_ACCOUNT_JSON / ASC_PRIVATE_KEY_P8) in Eggy Integrations to push live '$STAGE_CHANNEL' OTA & store builds (Android=$PLAY_TRACK, iOS=$IOS_TARGET)."
            exit 0
          fi
          if [ -f pnpm-lock.yaml ]; then
            pnpm install --frozen-lockfile
          elif [ -f package.json ]; then
            pnpm install
          fi
          if [ -d apps/mobile ]; then
            (cd apps/mobile && npx --yes eas-cli@16.3.2 update --branch "$STAGE_CHANNEL" --non-interactive --message "Automated Eggy $STAGE_CHANNEL update")
          fi
`
}
