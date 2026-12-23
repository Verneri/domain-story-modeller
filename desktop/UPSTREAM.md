# Upstream integration

The fork tracks WPS/egon.io through the upstream remote. The only fork additions are AGENTS.md and desktop/. There are no edits to upstream files.

## Sync

Start from a clean working tree with the local tauri branch up to date.

```sh
git fetch upstream
git switch main
git merge --ff-only upstream/main
git switch tauri
git switch -c "sync/upstream-$(git rev-parse --short main)"
git merge main
npm ci
npm --prefix desktop run verify
git diff --stat main...HEAD -- . ':(exclude)desktop/**' ':(exclude)AGENTS.md'
```

Check any changes reported by the last command. Confirm the bundled application still opens and edits a diagram. Once verified, fast-forward tauri to the tested sync branch. Keep desktop commits out of main.

## Integration points

- The development hook uses the root start script on localhost port 4200.
- The production hook uses build-prod. The Angular browser builder writes index.html directly to dist_build/egon. Update frontendDist if that changes.
- The editor relies on HTML drag events. Keep the Tauri window's native drag/drop interception disabled.
- Local checks call upstream's format:check, archlint and test scripts. Recheck these after dependency or build tooling changes.
