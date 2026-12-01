# Rules for coding agents

## Releasing

Releases are automatic. Pushing a version tag (`v*`) runs [`.github/workflows/release.yml`](.github/workflows/release.yml), which checks, builds, publishes to npm with provenance, and creates the GitHub Release.

To release:

1. Rename `## Unreleased` in `CHANGELOG.md` to `## <version>` (the workflow fails without it).
2. Run `npm version <version> --no-git-tag-version`. This syncs the version into the skill, plugin and README, and rebuilds.
3. Commit as `Release <version>`, tag `v<version>`, and push both: `git push origin main v<version>`.
4. Watch the **Release** workflow run on GitHub until it passes.

Never do these by hand; the workflow does them, and doing them twice breaks the release:

- `npm publish`. A version can only be published once, and a hand publish has no provenance.
- `gh release create`. If the release already exists, the workflow's last step fails.

Prereleases (`1.0.0-beta.1`) go out under their label (`beta`), so `latest` doesn't move. Moving `latest` (`npm dist-tag add chromagentic@<version> latest`) is the maintainer's decision; ask first.
