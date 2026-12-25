# dr-color-engine

## Stack

TypeScript (strict), Node.js, pnpm, Vitest, tsdown, ESLint + Prettier.
Single package. No Turborepo.

## Architecture rules

- Three separate responsibilities: color analysis, shade positioning, shade generation.
- src/core = pure color utilities. src/adaptive-harmony = engine logic.
- No runtime dependencies. Reference color libraries (culori / colorjs.io) are devDependencies, used only in tests.
- All functions pure and deterministic. No silent correction of invalid input.

## Workflow rules

- Work on one stage at a time. Do not touch files outside the stage scope.
- Write tests first, then implementation.
- Do not invent behavior: if the spec is ambiguous, stop and ask.
- A stage is done only when these pass: pnpm test, pnpm typecheck, pnpm lint.
