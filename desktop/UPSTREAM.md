# Upstream integration

The fork tracks WPS/egon.io through the upstream remote. Fork additions live in AGENTS.md and desktop/. The only upstream edit is an opt-in desktop build configuration in angular.json. It selects a desktop entry point, TypeScript project and output directory. Default web builds remain unchanged.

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

Expect only angular.json. Check any other changes reported by the last command. Confirm the bundled application still opens and edits a diagram. Once verified, fast-forward tauri to the tested sync branch. Keep desktop commits out of main.

## Integration points

- The development hook uses the root start script on localhost port 4200 with the egon:build:desktop target.
- The packaging hook combines production,desktop and expects desktop/dist/index.html. Keep the desktop configuration last so it overrides the output path.
- The editor relies on HTML drag events. Keep the Tauri window's native drag/drop interception disabled.
- Local checks call upstream's format:check, archlint and test scripts. Recheck these after dependency or build tooling changes.
