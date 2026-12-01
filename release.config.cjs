const base = require("@camunda8/sdk-infra/configs/release.config.base.cjs");

// Until the SDK reaches 1.0 there is no stable/N branch, so the shared branch model (main
// = alpha prerelease, stable/N = latest) has no release branch at all. Publish from main
// as `latest` instead. Once a stable/N branch is cut, drop this override.
const [commitAnalyzer, ...restBasePlugins] = base.plugins;
if (
  !Array.isArray(commitAnalyzer) ||
  commitAnalyzer[0] !== "@semantic-release/commit-analyzer"
) {
  throw new Error(
    "release.config.cjs: expected commit-analyzer as the first base plugin",
  );
}
const preOneZero =
  !base._helpers.stableMajor && !base._helpers.currentStableMajor;

module.exports = {
  ...base,
  branches: preOneZero ? ["main"] : base.branches,
  plugins: [
    // Pre-1.0: a breaking change bumps the minor (0.1.x -> 0.2.0), never to 1.0.0.
    // Going 1.0 is a deliberate change to this file, not a side effect of a commit.
    preOneZero
      ? [
          commitAnalyzer[0],
          {
            ...commitAnalyzer[1],
            releaseRules: commitAnalyzer[1].releaseRules.map((r) =>
              r.breaking ? { ...r, release: "minor" } : r,
            ),
          },
        ]
      : commitAnalyzer,
    ...restBasePlugins,
    ["@semantic-release/npm", { npmPublish: true }],
    [
      "@semantic-release/git",
      {
        assets: ["CHANGELOG.md", "package.json", "package-lock.json"],
        message:
          "chore(release): ${nextRelease.version} [skip ci]\n\n${nextRelease.notes}",
      },
    ],
    [
      "@semantic-release/github",
      {
        // GitHub release assets must have unique names. Uploading folders directly (e.g. `src/gen/**`)
        // causes collisions (multiple `index.ts`, etc). The release workflow generates a single,
        // versioned tarball under `release-assets/` for upload.
        assets: ["release-assets/*.tgz"],

        // Leave a trace on referenced issues/PRs when a release succeeds.
        // NOTE: automatic issue closing still depends on merges into the default branch.
        successComment:
          "Released in `${nextRelease.gitTag}` (npm: `@camunda8/hub-api@${nextRelease.version}`).",
      },
    ],
  ],
};
