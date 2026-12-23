# Releasing

A release is two pull requests: one publishes a new fmrl-mcp to npm, the next points the plugin at it. `plugins/fmrl/.mcp.json` and `plugins/fmrl/mcp.json` pin one exact version, so merging the pin before the publish would leave new installs unable to start the server.

1. Make the change, and run `npm version <x.y.z> --no-git-tag-version` in `packages/mcp`. Set the same version in both places in `packages/mcp/server.json`. Merge it, and a maintainer approves the publish.
2. Once npm has that version, move the pin in both `mcp.json` files to it and bump `plugins/fmrl/.claude-plugin/plugin.json` and `plugins/fmrl/.cursor-plugin/plugin.json`. The Claude manifest tracks the pinned server on major.minor, the Cursor manifest matches the Claude one exactly, and the test suite checks that they agree.

The `release` workflow runs on merges to `main` that touch `packages/mcp`. It publishes a version npm doesn't have yet, lists it in the MCP Registry, tags it and writes its GitHub Release. When the version hasn't changed, it does nothing.

- If npm has the version but the registry doesn't, re-run the workflow.
- If the packed tarball has expired by the time the publish is approved (after 30 days), re-run all jobs, not only the failed one.
- To tag a version that's already on npm, run the `tag release` workflow by hand with that version.
