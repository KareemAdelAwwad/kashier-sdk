## Summary

Brief description of the changes in this pull request.

## Related Issue / ADR

Closes #

## Verification Checklist

- [ ] `npm run lint` passes
- [ ] `npm run typecheck:build && npm run typecheck` passes
- [ ] `npm test` (Node) and `bunx --bun vitest run` (Bun) pass
- [ ] `npm run build && npm run audit:dist && npm run verify:pack` passes
- [ ] `npm run test:runtime` (Miniflare `workerd`) passes
- [ ] No secrets, live MIDs, or merchant PII added to code or fixtures
