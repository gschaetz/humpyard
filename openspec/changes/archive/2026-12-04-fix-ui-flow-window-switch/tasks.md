# Tasks

## 1. The fix

- [x] 1.1 Pin the route being shown when the window or key changes (only a name the address reads back); verify with `flow-view.test.tsx` (`keeps the route you were looking at ...`, `keeps the route when the key filter changes too`, `does not write a route name into the address ...`)
- [x] 1.2 Record the window and key on `FlowData`, name the figures with them, and say what a pending read is waiting for; verify with `flow-view.test.tsx` (`does not label the old figures with the new window ...`) and `flow-data.test.ts`
- [x] 1.3 `docs/admin-gui.md`: the route stays when the window or key changes, and the figures are named for their read; verify the Flow view section reads correctly
- [x] 1.4 Run the gates: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, `npm run check:generated`, and `openspec validate fix-ui-flow-window-switch`

## 2. Finish

- [x] 2.1 Archive with `openspec archive fix-ui-flow-window-switch --yes` in this PR
