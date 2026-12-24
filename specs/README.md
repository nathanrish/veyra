# Specs

Each phase starts here. The order is: write the spec, write the code, prove every criterion, then release.

1. A phase has one file, `phase-N-name.md`, saying what it is for, what it leaves out, and its acceptance criteria.
2. A criterion has an ID, such as `P2-07`, and describes something a person or a test can observe. It never describes code.
3. Every criterion marked `auto` is named in the title of at least one test. `npm run spec` fails if one is not, or if a test names a criterion that does not exist.
4. Criteria marked `person` need a human. They are listed as open until someone has done them.
5. Criteria marked `later` belong to work that is not built yet. They need a test before that work is released.
6. From phase 9 on, criteria are grouped under user stories, such as `S9-1`, and each spec lists its test cases, such as `T9-01`, before the code is written. `npm run spec` fails if a criterion there has no test case. A case says its level: `unit`, `browser`, `server`, `trial` for an experiment, or `person`. When a slice is built, its criteria change from `later` to `auto` or `person`.
7. When behaviour changes, the spec changes in the same commit.

Phase 15 brings in [the engine](engine.md). The plan for phases 9 to 14, with the research behind it, is in [the six features](the-six-features.md).

`npm run verify` runs everything a release needs: types, specs, unit tests, builds, the player's size budget and the browser suites. The same steps run on GitHub for every push. Work goes to `staging`, and `main` moves to it only when they pass.

Phases 0 and 1 were built before this process. Their behaviour is covered by the tests, not by a spec. Known limits are in the main README.
