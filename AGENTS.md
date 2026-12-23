# Desktop development

- Keep main an exact mirror of upstream/main. Update it by fast-forward only.
- Start feature/* and fix/* branches from tauri. Keep tauri working and merge tested features with explicit merge commits.
- Integrate upstream on sync/* branches based on tauri. Merge main there, verify the result and fast-forward tauri to the tested commit.
- Keep desktop code, dependencies and documentation in desktop/. Record necessary edits to upstream files in desktop/UPSTREAM.md.
- Use local verification. Run npm --prefix desktop run verify on macOS and smoke-test affected workflows before merging. Document any checks that could not run. Do not rely on GitHub Actions.
- Update desktop/ROADMAP.md when a milestone changes. Keep commits focused and reversible.
