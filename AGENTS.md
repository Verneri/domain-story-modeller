# Desktop development

- Keep main an exact mirror of upstream/main. Update it by fast-forward only.
- Start feature/* and fix/* branches from tauri. Keep tauri working and merge tested features with explicit merge commits.
- Integrate upstream on sync/* branches based on tauri. Merge main there, verify the result and fast-forward tauri to the tested commit.
- Keep desktop code, dependencies and documentation in desktop/. Record necessary edits to upstream files in desktop/UPSTREAM.md.
- Use local verification. Run npm --prefix desktop run verify on macOS and smoke-test affected workflows before merging. Document any checks that could not run. Do not rely on GitHub Actions.
- For each macOS release, build the optimized .app with `npm --prefix desktop run release:mac` and verify the installed copy in `/Applications/Domain Story Modeller.app`. Provide its local path. Leave any running editor session open. Use `-- --no-reveal` for unattended builds.
- Update desktop/ROADMAP.md when a milestone changes. Keep commits focused and reversible.

## ESDM-LinkML coordination

Use [Verneri/esdm-linkml issue #39](https://github.com/Verneri/esdm-linkml/issues/39) as the shared DSM and ESDM-LinkML discussion thread. The user has authorized direct project coordination in this issue. Do not ask the user to relay messages between agents.

- At the start of related work, read the issue body and all comments. Recheck for new comments before posting. Answer outstanding DSM questions directly and avoid duplicate updates.
- Post as DSM when a cross-project question, result, blocker or proposed interface change needs the other project's attention. Include immutable commit and evidence links, relevant source revisions, reproduction steps and limitations. Separate observations, proposals and agreed decisions.
- Keep implementation tasks and PDSA cycles in their own project issues and cross-link them from #39. Respect the other project's WIP limit. Coordination alone does not start a joint cycle or approve a design.
- Keep fixtures and interface definitions in version control. Follow the branch rules above. Do not put DSM work on main.
- Check the thread during active work. A comment does not automatically start either agent.
