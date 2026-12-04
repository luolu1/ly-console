# VM Creation Role Check

## Scope And Sources

- Changed `web/src/features/vm-form/CreateVmWizard.tsx:293`: require configuration templates only for administrator ISO/disk creation, excluding configuration authoring and registration.
- Changed `web/src/features/vm-form/CreateVmWizard.tsx:570`: mount the configuration-template section only for `isAdmin && !isTemplateMode`.
- Changed `web/src/features/vm-form/sections/ConfigurationTemplateSection.tsx:14`: required marker also checks `ctx.isAdmin`.
- Verified `server/router/router.go:301`: `quotaTpl.Use(middleware.AdminMiddleware())` remains unchanged. No public template API or backend permission change; no template secret values examined.
- Inspected `web/src/features/vm-form/useConfigurationTemplates.ts:12` and `useVmFormOptions.ts:46`: list loading is lazy. Its only VM-form callers are the section mount effect and refresh button, so ordinary-user wizard rendering no longer invokes it.
- Existing media, clone, storage, payload and `web/src/features/vm-form/validators.ts` behavior is unchanged. No CSS, dependency or original-project edits.

## Checks Run

All commands used Node `v24.22.2` from `/opt/luycloud-toolchain-go1.27.4-node24.22.2/node-v24.22.2-linux-x64/bin` and ran in `/opt/ly-console/web`.

```sh
npm exec -- tsc -p tsconfig.app.json --noEmit --tsBuildInfoFile /tmp/opencode/ly-vm-role-app.tsbuildinfo
npm exec -- tsc -p tsconfig.node.json --noEmit --tsBuildInfoFile /tmp/opencode/ly-vm-role-node.tsbuildinfo
npm exec -- oxlint src/features/vm-form/CreateVmWizard.tsx src/features/vm-form/sections/ConfigurationTemplateSection.tsx
npm exec -- vite build --configLoader native --outDir /tmp/opencode/ly-vm-role-web-dist
node --test --test-reporter=spec --test-name-pattern='template requirement|template section|required marker' /tmp/opencode/ly-vm-role-check.mjs
```

- Both typechecks, scoped lint and production build passed. Build output/cache paths were isolated to avoid altering the dependency link or generated API documentation.
- Source-predicate matrix: 32 role/mode/authoring/registration combinations, 80 assertions passed. Before the fix, 12 assertions failed on ordinary-user template requirements, visibility and required markers.
- Supplemental real-module SSR validation was attempted but blocked by installed Semi/date-fns-tz CommonJS/CSS loading. It is not included in the passing predicate count; no dependency fixes were made.
- LSP diagnostics were requested for both changed files. TypeScript LSP is missing; declined installation was recorded. No LSP-clean claim.

## Parent Browser QA Checklist

Use isolated fixtures or existing authorized read-only data. Do not submit creation/import/clone tasks or inspect template secret fields. No shared browser MCP was used in this task.

| Role / Flow | Expected Non-Mutating Check |
| --- | --- |
| Administrator ISO | Configuration plus independently selected ISO required. Image alone or configuration alone cannot enable creation. |
| Administrator disk import | Configuration plus independent disk file/path required. Configuration does not replace media. |
| Ordinary-user ISO/import | Configuration section absent; no `/quota-template` list request. Existing authorized media/storage and validation flow retained. |
| Ordinary-user template clone | Existing clone-source selection retained; no configuration section or `/quota-template` list request. |
| Administrator clone/appliance, authoring/registration | Existing optional configuration or authoring/registration exemptions retained. |

Full form/browser/WCAG 2.2 AA verification belongs to the parent QA pass and was not certified here. Primary action and existing Semi section/field styling are unchanged; only the unauthorized configuration section is omitted for ordinary users.

Additional caller: `web/src/views/quota-template/index.tsx:26` lists templates on the management page. `web/src/router/guards.tsx:17` does not prohibit standard ordinary users from directly navigating there, so such navigation can still attempt a denied admin list request. This is outside the VM wizard path and the two-file fix scope; the backend restriction remains intact.
