/**
 * Copyright (c) 2026 Eggy
 * @author Muhammad Rendra <https://github.com/mnrendra>
 * @license MIT
 */
/**
 * Canonical Public 4-Stage Distribution, Mobile/Desktop Stores, NPM/OCI Registries,
 * & GitHub Marketplace Enums.
 *
 * Single Source of Truth (`@eggysh/core/enums`) — index order preserved for preset-token codec.
 */

export const RUNTIME_STAGE_IDS = ['dev', 'stg', 'hot', 'prod'] as const
export type RuntimeStageId = (typeof RUNTIME_STAGE_IDS)[number]

export const CREATE_MOBILE_BUILD_ENGINES = [
  'eas-cloud',
  'github-actions-fastlane',
] as const
export type EggyCreateMobileBuildEngine =
  (typeof CREATE_MOBILE_BUILD_ENGINES)[number]

export const CREATE_ANDROID_PLAY_TRACKS = [
  'internal-until-v1',
  'internal',
  'closed-alpha',
  'open-beta',
  'production',
] as const
export type EggyCreateAndroidPlayTrack =
  (typeof CREATE_ANDROID_PLAY_TRACKS)[number]

export const CREATE_IOS_RELEASE_TRACKS = [
  'testflight-until-v1',
  'testflight-only',
  'app-store-production',
] as const
export type EggyCreateIosReleaseTrack =
  (typeof CREATE_IOS_RELEASE_TRACKS)[number]

export const CREATE_DESKTOP_TARGET_OS = [
  'all',
  'macos-windows',
  'macos',
  'windows',
  'linux',
] as const
export type EggyCreateDesktopTargetOs =
  (typeof CREATE_DESKTOP_TARGET_OS)[number]

export const CREATE_DESKTOP_LINUX_STORES = [
  'appimage-deb',
  'snapcraft',
  'flathub',
  'all-linux',
] as const
export type EggyCreateDesktopLinuxStores =
  (typeof CREATE_DESKTOP_LINUX_STORES)[number]

export const CREATE_NPM_REGISTRY_TARGETS = [
  'npmjs-and-github',
  'npmjs',
  'github-packages',
] as const
export type EggyCreateNpmRegistryTarget =
  (typeof CREATE_NPM_REGISTRY_TARGETS)[number]

export const NPM_PACKAGE_ACCESS_MODES = ['public', 'restricted'] as const
export type NpmPackageAccessMode = (typeof NPM_PACKAGE_ACCESS_MODES)[number]

export const CREATE_DOCKER_REGISTRY_TARGETS = [
  'dockerhub-and-ghcr',
  'dockerhub',
  'ghcr',
] as const
export type EggyCreateDockerRegistryTarget =
  (typeof CREATE_DOCKER_REGISTRY_TARGETS)[number]

export const CREATE_DOCKER_BASE_RUNTIMES = [
  'node24-alpine',
  'go-distroless',
  'rust-distroless',
  'python312-slim',
  'custom-dockerfile',
] as const
export type EggyCreateDockerBaseRuntime =
  (typeof CREATE_DOCKER_BASE_RUNTIMES)[number]

export const CREATE_DOCKER_PLATFORMS = [
  'linux/amd64,linux/arm64',
  'linux/amd64',
  'linux/arm64',
] as const
export type EggyCreateDockerPlatform = (typeof CREATE_DOCKER_PLATFORMS)[number]

export const CREATE_GITHUB_MARKETPLACE_CATEGORIES = [
  'continuous-integration',
  'code-quality',
  'code-review',
  'deployment',
  'security',
  'testing',
  'ai-assisted',
  'dependency-management',
  'monitoring',
  'project-management',
  'publishing',
  'utilities',
  'api-management',
  'chat',
  'id-and-access-management',
  'mobile',
  'localization',
  'support',
  'learning',
] as const
export type EggyCreateGitHubMarketplaceCategory =
  (typeof CREATE_GITHUB_MARKETPLACE_CATEGORIES)[number]

export const CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES = [
  'none',
  ...CREATE_GITHUB_MARKETPLACE_CATEGORIES,
] as const
export type EggyCreateGitHubMarketplaceSecondaryCategory =
  (typeof CREATE_GITHUB_MARKETPLACE_SECONDARY_CATEGORIES)[number]

export const CREATE_GITHUB_ACTION_BRANDING_ICONS = [
  'shield',
  'zap',
  'check-circle',
  'git-branch',
  'git-pull-request',
  'git-commit',
  'git-merge',
  'package',
  'lock',
  'terminal',
  'cpu',
  'layers',
  'box',
  'cloud',
  'code',
  'play-circle',
  'refresh-cw',
  'send',
  'sliders',
  'star',
  'award',
  'activity',
] as const
export type EggyCreateGitHubActionBrandingIcon =
  (typeof CREATE_GITHUB_ACTION_BRANDING_ICONS)[number]

export const CREATE_GITHUB_ACTION_BRANDING_COLORS = [
  'purple',
  'blue',
  'green',
  'orange',
  'red',
  'yellow',
  'gray-dark',
  'white',
] as const
export type EggyCreateGitHubActionBrandingColor =
  (typeof CREATE_GITHUB_ACTION_BRANDING_COLORS)[number]

export const CREATE_GITHUB_APP_PERMISSION_PRESETS = [
  'checks-and-prs',
  'gitops-release',
  'read-only-auditor',
] as const
export type EggyCreateGitHubAppPermissionPreset =
  (typeof CREATE_GITHUB_APP_PERMISSION_PRESETS)[number]

export const MARKETPLACE_ICON_MIME_TYPES = [
  'image/svg+xml',
  'image/png',
  'image/webp',
] as const
export type MarketplaceIconMimeType =
  (typeof MARKETPLACE_ICON_MIME_TYPES)[number]
