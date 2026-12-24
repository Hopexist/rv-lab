# rv-lab: cycle-accurate RISC-V CPU simulator

A browser-based RV32IM simulator with a real 5-stage pipeline, a two-level cache hierarchy and swappable branch predictors, plus a reproducible benchmark study of those predictors. Static site on GitHub Pages. Nothing for a visitor to install.
Read `PLAN.md` before starting work. Section 2 is the timing contract; section 4 has the phases and their gates.

## What "cycle-accurate" means here

Accurate to the microarchitecture defined in the timing contract, not to any real chip. Never claim in the README or UI that results match real silicon.
## Stack

* TypeScript (strict), Vite, React for the UI shell, Canvas 2D for the pipeline and cache views
* Vitest for tests, Node for the headless benchmark CLI
* Simulation runs in a Web Worker, never on the main thread
* No backend, no WebAssembly, no runtime CDN requests

## Layout

```
src/core/        Pure simulator. No DOM, no React, no Node APIs.
  isa/           decode, ALU, CSR, disassembler
  asm/           two-pass assembler, ELF32 loader
  iss/           functional simulator (the golden reference)
  pipeline/      stages, latches, hazards, forwarding, CPI accounting
  cache/         set-associative cache, replacement policies, L1I/L1D/L2
  predictor/     direction predictors, BTB, return address stack
  config.ts      machine configuration, defaults, validation
src/worker/      Worker entry point and typed message protocol
src/ui/          React components, canvas renderers, design tokens
bench/programs/  assembly benchmark kernels
bench/cli.ts     headless benchmark runner
bench/results/   generated JSON and CSV (committed)
tests/           unit, golden-cycle, lockstep, fuzz
tests/elf/       prebuilt riscv-tests binaries (committed, built in CI)
```

## Commands

Create these scripts in Phase 0 and keep this list current.

```
npm run dev          local site
npm test             full test suite
npm run test:fast    unit and golden-cycle tests only
npm run typecheck    tsc --noEmit
npm run lint         eslint
npm run bench        run every benchmark, rewrite bench/results/ and the tables in README.md and docs/
npm run build        production build
```

Before saying a task is done, run `npm run typecheck && npm run lint && npm test` and report the actual result.

## Rules that must hold

### Correctness

1. The pipeline computes its own values through latches and forwarding. It must never read results from the ISS to get the right answer.
2. In tests, the pipeline runs in lockstep with the ISS. Compare PC, destination register, value and memory write at every commit. The first mismatch fails with the cycle number and a disassembly.
3. The one lockstep exception is reads of the `cycle` CSR: copy the pipeline's value into the ISS.
4. Predictors and caches change timing only. Any configuration must produce identical architectural state.
5. Wrong-path instructions never write registers, memory or CSRs. They may touch the I-cache.

### Timing

6. Every cycle is charged to exactly one CPI-stack cause. The causes must sum to total cycles; assert this at the end of every run.
7. Changing timing behavior means updating three things together: the contract in `PLAN.md`, the golden-cycle tests, and the code.
8. Never edit an expected cycle count just to make a test pass. Work it out by hand from the contract first, and show the derivation in a comment.
### Determinism

9. The same program and config give the same cycle count every time. No `Math.random()` or `Date.now()` in `src/core/`; use the seeded PRNG.
10. Benchmark numbers in the README and UI come from `bench/results/`. Never type one by hand or invent one.
## Implementation notes

* Registers are an `Int32Array(32)`. Use `>>> 0` for unsigned compares and `Math.imul` for the low 32 bits of a product. `MULH*` needs a 16-bit split or BigInt; cover it with edge-case tests.
* `x0` is never written and never forwarded.
* Division never traps: divide by zero returns -1 (`DIV`, `DIVU`), and the remainder is the dividend. `INT_MIN / -1` returns `INT_MIN` with remainder 0.
* `JALR` clears bit 0 of the target.
* Evaluate stages from WB back to IF, or use separate current and next latches. Pick one, document it in `pipeline/`, and don't mix them.
* Hot loops: no per-cycle allocation, no closures, typed arrays for predictor tables and cache tags.
* Memory is paged and sparse. ELF test binaries load at `0x80000000`.
* The cache model stores tags and state only. Data always lives in main memory, so `fence.i` only has to squash younger fetches.

## Working style

* One phase at a time. Stop at the gate, report what passed with numbers, and wait for my go-ahead.
* Write the test before the feature for anything in `src/core/`.
* Small commits with conventional messages (`feat(cache): add tree-PLRU`). Work on a branch per phase.
* If something in the plan looks wrong or ambiguous, say so instead of picking silently.
* Don't add a dependency without asking first.
* Don't ask me to install a RISC-V toolchain. Anything that needs one runs in GitHub Actions and commits its output.

## UI

* Until Phase 7, UI work is plain and functional. Don't spend time on styling.
* In Phase 7, use the `frontend-design` plugin for direction and `playwright` to look at the result. Judge the UI from screenshots, never from code alone.
* All colors, spacing, type and motion come from `src/ui/tokens.css`.
* Meaning is never carried by color alone, every control works from the keyboard, and `prefers-reduced-motion` is respected.
