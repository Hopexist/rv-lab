# rv-lab project plan

## 1. Goal and scope

Build a RISC-V CPU simulator that answers one question with evidence: **how much does branch prediction matter, and when?** Visitors write or load a program, watch it move through the pipeline, and compare predictors on the same workload.

**In scope**
- RV32I and M, plus the few CSRs and trap instructions the official tests use
- Classic 5-stage in-order pipeline with forwarding, stalls and an adjustable front-end depth
- L1I, L1D and unified L2 caches
- Nine direction predictors, a branch target buffer (BTB) and a return address stack (RAS)
- Predictor benchmark study, reproducible with one command
- Website with a pipeline diagram, cache view, predictor inspector and benchmark lab

**Out of scope for v1:** out-of-order or superscalar execution, virtual memory, floating point, compressed instructions, multicore, interrupts.

**Why front-end depth is adjustable:** a 5-stage pipeline loses only 2 cycles per mispredict, so good and bad predictors end up with similar IPC. Adding fetch stages raises that penalty toward what deeper CPUs pay. Plotting IPC against depth is the project's most interesting chart.

## 2. Timing contract

This section defines "correct". Code and tests follow it.

### 2.1 Pipeline

Stages: `IF -> [F extra fetch stages] -> ID -> EX -> MEM -> WB`. `F` defaults to 0 and ranges from 0 to 15.

| Event | Cost in bubbles |
|---|---|
| ALU result used by the next instruction | 0 (forwarded from EX/MEM or MEM/WB) |
| Load used by the next instruction, including as store data | 1 |
| Conditional branch or `JALR` mispredicted (resolved in EX) | 2 + F |
| `JAL` that misses the BTB (target computed in ID) | 1 + F |
| Branch that misses the BTB but is predicted taken (redirect from ID) | 1 + F |
| Correct prediction with a BTB hit, taken or not | 0 |
| `MUL*` occupies EX for 3 cycles | 2 |
| `DIV*`, `REM*` occupy EX for 32 cycles | 31 |
| CSR instructions, trapping `ECALL`, `MRET`, `FENCE.I` (take effect in WB, squash everything younger) | 4 + F |
| `FENCE` | 0 (treated as a NOP) |

The register file writes in the first half of a cycle and reads in the second, so WB to ID needs no stall.

**Total cycles** run from the first fetch to the last commit. With ideal caches: `cycles = N + T + 4 + F + bubbles`, where `N` is the number of retired instructions and `T` the number that trapped to a handler.

Penalties add up. A stall freezes every stage behind it, and an instruction resolves (redirects fetch, updates predictors) in the cycle it leaves ID or EX, so a stall and a redirect never overlap.

`cycle` reads the number of the cycle in which the reading instruction is in WB, counting the first fetch as cycle 1.

### 2.2 Ending a program

- If `mtvec` was never written, `ECALL` with `a7 = 93` halts at commit, with no serialization cost.
- If `mtvec` was written, `ECALL` traps normally.
- An instruction that traps to a handler (including `ECALL` and `EBREAK`) writes nothing and is not retired, as in the RISC-V definition of `minstret`. It still passes through WB, so it takes one cycle, charged to `serialize`, on top of the 4 + F bubbles behind it. Traps are counted separately, and CPI is cycles divided by retired instructions.
- Any other trap while `mtvec` was never written (`EBREAK`, an illegal instruction, a taken jump or branch to an address that is not 4-byte aligned, `ECALL` with another `a7`) stops the run with an error giving the PC and the reason. The trapping instruction does not commit.
- If the ELF has a `tohost` symbol, a nonzero store to it halts. A value of 1 is a pass; anything else is a failure.
- Every run has a cycle limit, so an infinite loop reports instead of hanging.

### 2.3 Caches

| | L1I | L1D | L2 |
|---|---|---|---|
| Size | 16 KiB | 16 KiB | 128 KiB |
| Ways | 2 | 4 | 8 |
| Line | 64 B | 64 B | 64 B |
| Hit | included in the stage | included in the stage | +10 cycles |
| Miss | go to L2 | go to L2 | +100 more |

- Defaults only; sizes, ways, line size and latencies are configurable.
- Write-back with write-allocate by default, write-through with no-allocate as an option.
- Replacement: LRU, tree-PLRU, FIFO, seeded random.
- Blocking caches. A D-miss stalls MEM and everything behind it. An I-miss stalls fetch while older instructions drain.
- One L2 port, one request at a time. First come, first served; a tie goes to the D-cache.
- A wrong-path I-miss still completes and fills the cache. The redirected fetch waits only if it also misses.
- With write-through, every store goes to the write buffer: a store never stalls, and a store miss leaves the caches alone. L2 is always write-back.
- With ideal caches there are no lines, so a misaligned access costs nothing extra.
- Misaligned loads and stores work. One that crosses a line does two lookups in sequence and costs 1 extra cycle on top of any misses.
- **Simplification:** dirty evictions go to an unlimited write buffer. They are counted but cost no cycles. State this in the README.

### 2.4 Prediction

- IF looks up the BTB. On a hit it uses the stored type: the direction predictor for conditional branches, the RAS for returns, the stored target otherwise.
- On a BTB miss, fetch continues at PC + 4. ID can redirect once it has decoded the instruction: to a `JAL` target, to a branch target if the direction predictor says taken, or to the RAS address for a return. Each costs 1 + F.
- The BTB stores branches when they are taken, and all jumps.
- Predictor tables update when the branch resolves in EX.
- Global history updates speculatively, in IF on a BTB hit and in ID on a miss. Each branch carries a checkpoint; a redirect restores it and shifts in the real outcome. The RAS is repaired the same way.
- **Ideal BTB** mode removes target misses, so direction predictors can be compared on their own. Targets of register jumps come from an ISS trace.
- **Perfect** prediction takes both directions and targets from an ISS trace, so it never mispredicts and never redirects.

### 2.5 CPI stack

Each bubble carries the cause that created it. Each cycle, look at the WB slot: a retired instruction counts as `base`, a trapping one as `serialize`, a bubble counts toward its cause. A stalled MEM sends `dcache` bubbles. A squash turns the instructions it removes into bubbles with its own cause; bubbles already in the squashed stages keep theirs.

Causes: `base`, `startup`, `load-use`, `muldiv`, `mispredict`, `id-redirect`, `icache`, `dcache`, `serialize`. They must sum to total cycles.

### 2.6 First golden-cycle tests

Ideal caches, always-not-taken predictor, no BTB. `ecall` is the halting kind; the test harness presets `a7 = 93` so no extra instruction is counted.

| Program | F | Derivation | Cycles |
|---|---|---|---|
| 7 independent `addi`, `ecall` | 0 | 8 + 4 | 12 |
| `lw`, dependent `add`, `ecall` | 0 | 3 + 4 + 1 | 8 |
| `beq x0,x0,L`, one skipped instruction, `L: ecall` | 0 | 2 + 4 + 2 | 8 |
| Same program | 3 | 2 + 4 + 3 + 5 | 14 |
| `jal` over one instruction, `ecall` | 0 | 2 + 4 + 1 | 7 |
| `mul`, `ecall` | 0 | 2 + 4 + 2 | 8 |
| `div`, `ecall` | 0 | 2 + 4 + 31 | 37 |
| First row, default caches, cold, code aligned to 64 B | 0 | 12 + 10 + 100 | 122 |

## 3. Predictors and benchmarks

### 3.1 Predictors

| Predictor | What it shows |
|---|---|
| Always not taken | Baseline |
| Backward taken, forward not (BTFN) | How far static rules get |
| 1-bit | Two mispredicts per loop visit |
| 2-bit bimodal | Hysteresis |
| Two-level local | Repeating per-branch patterns |
| Gshare | Correlation between branches |
| Tournament | Choosing between local and global |
| Perceptron | Long histories, linearly separable patterns |
| TAGE-lite (base plus 4 tagged tables) | Geometric history lengths |
| Perfect (from an ISS trace) | Upper bound, not a real design |

All implement one interface and report their exact storage in bits. **Compare predictors at equal storage budgets** (1, 4, 16 and 64 KiB), counting histories, tags and counters. Registers that do not grow with the budget (a global history of at most 64 bits, TAGE's 18-bit timer) may sit on top of a full table. Otherwise the comparison only shows that bigger tables win.

### 3.2 Workloads

Write these in assembly so everything runs with the in-browser assembler.

| Kernel | Branch behavior |
|---|---|
| Nested loops, matrix multiply | Highly predictable |
| Short fixed-trip loops | Favors local history |
| Sieve of Eratosthenes | Mixed |
| Quicksort, random and sorted input | Data-dependent, then predictable |
| Binary search | Close to 50/50 |
| Correlated branches | Favors global history |
| LFSR coin flips | Unpredictable in practice at short histories |
| Recursive Fibonacci | Returns, exercises the RAS |
| Bytecode interpreter | Indirect jumps, exercises the BTB |
| Linked-list traversal | Cache-bound, prediction barely matters |
| CRC-32, string search | Typical integer code |

Each kernel checks its own answer and exits with a pass or fail code.

### 3.3 Experiments

1. **Accuracy:** MPKI (mispredicts per 1,000 instructions) for each predictor and kernel at 4 KiB, ideal BTB.
2. **Budget:** mean MPKI against storage size.
3. **Depth:** IPC against F for each predictor. Expected to show the gap widening.
4. **Speedup:** IPC relative to always-not-taken, summarized with the geometric mean.
5. **Where cycles go:** CPI stacks with real caches on.
6. **BTB and RAS ablation:** interpreter and Fibonacci with each turned off.

Rules: report misses as well as wins, give per-kernel results beside every average, and record the config and git commit in each result file. The commit recorded is the last one that touched `src/core/`, `bench/cli.ts` or `bench/programs/`, so a fresh clone reproduces the same file. Write down a prediction for each experiment before running it; the README's best material will be where the prediction was wrong.

## 4. Phases

Start each phase in a fresh Claude Code session with:

> Read CLAUDE.md and PLAN.md. Do Phase N only. Start in plan mode and show me the plan. Stop at the gate and report the results.

### Phase 0: Setup
- Vite, React, TypeScript strict, ESLint, Vitest, npm scripts from `CLAUDE.md`
- CI workflow: typecheck, lint, test, build
- Pages workflow, with Vite `base` set to `/rv-lab/` (match the repo name)

**Gate:** CI is green and a placeholder page is live on GitHub Pages.

### Phase 1: ISA, assembler, functional simulator
- Decoder, ALU, disassembler, sparse memory
- Two-pass assembler: labels, `.word`, `.byte`, `.space`, `.align`, `.text`, `.data`, `%hi`, `%lo`, common pseudo-instructions, errors with line and column
- ISS that commits one instruction per step
- Assembled programs start at `0x80000000` (`.text`, up to 1 MiB) with `.data` at `0x80100000`; every register starts at 0
- CSR instructions, `MRET` and `FENCE.I` are not part of RV32IM and arrive in Phase 2

**Gate:** every RV32IM instruction has unit tests, including edge cases. Disassembling then reassembling any supported instruction gives the same word. `FENCE` encodings with no standard assembly syntax disassemble as `.word`.

### Phase 2: Official tests
- CI job `build-riscv-tests.yml`, run by hand, which installs `gcc-riscv64-unknown-elf`, builds the binaries and commits them to `tests/elf/` with the upstream license
- ELF32 loader, `tohost` handling, machine-mode trap basics

Build recipe, run from a `riscv-software-src/riscv-tests` checkout with submodules:

```
riscv64-unknown-elf-gcc -march=rv32im_zicsr_zifencei -mabi=ilp32 -static \
  -mcmodel=medany -fvisibility=hidden -nostdlib -nostartfiles \
  -Ienv/p -Iisa/macros/scalar -Tenv/p/link.ld isa/rv32ui/add.S -o rv32ui-add.elf
```

This recipe builds all 51 files (43 in `rv32ui`, 8 in `rv32um`) with GCC 13.2 at commit `d11abcf`; pin that commit. The startup code needs:
- Working `mtvec`, `mepc`, `mcause`, `mret`, and `mhartid` reading 0
- Writes accepted and ignored: `mstatus`, `mie`, `medeleg`, `mideleg`, `satp`, `stvec`, `pmpcfg0`, `pmpaddr0` and `0x744`
- All `FENCE` variants, including reserved encodings, treated as NOPs

**Gate:** 51 of 51 pass on the ISS. Break one ALU operation on purpose and confirm the suite catches it.

### Phase 3: Pipeline
- Latches, forwarding, hazard detection, squashing, front-end depth, CPI accounting
- Lockstep checker against the ISS
- Seeded random program generator for fuzzing: hazards, branches, loads and stores, always terminating

**Gate:** every golden-cycle test in 2.6 that uses ideal caches passes, 51 of 51 pass in lockstep, and 10,000 random programs run with no mismatch at F = 0, 3 and 10.

### Phase 4: Caches
- Generic set-associative cache, four replacement policies, L1I, L1D, L2, port arbitration
- Statistics: hits, misses, evictions, writebacks, and misses split into compulsory, capacity and conflict

**Gate:** hand-worked access traces match for each policy. The cold-cache test in 2.6 passes. Lockstep still passes with caches on, and with tiny caches that miss constantly.

### Phase 5: Predictors
- One interface, all the predictors above, BTB, RAS, speculative history with repair
- Storage-bit accounting tested against hand calculations

**Gate:** known patterns behave as theory says. For a loop with 10 iterations, revisited many times, 1-bit settles at 2 mispredicts per visit and 2-bit at 1. Local history of 10 or more bits learns it fully. Perfect prediction gives zero mispredicts. Architectural state is identical for every predictor.

### Phase 6: Benchmarks and a plain working UI
- Kernels, headless runner, JSON and CSV output, all six experiments
- Worker protocol: load, step, step back, run, pause, reset. Step back replays from the nearest snapshot.
- Unstyled screens: editor, registers and memory, pipeline diagram, cache and predictor views, benchmark charts

**Gate:** `npm run bench` run twice gives identical results. The site can assemble, step and run every kernel, and its cycle counts match the CLI exactly.

### Phase 7: UI/UX with plugins

Install these in Claude Code (in the VS Code panel, type `/plugins` and search for the names):

```
/plugin install frontend-design@claude-plugins-official
/plugin install playwright@claude-plugins-official
/plugin install chrome-devtools-mcp@claude-plugins-official
/reload-plugins
```

| Plugin | Job here |
|---|---|
| `frontend-design` | Visual direction, layout, type, motion |
| `playwright` | Open the site, click through it, take screenshots |
| `chrome-devtools-mcp` | Performance traces and console errors |

**The four screens**
1. **Pipeline (home):** editor on the left; a scrolling instruction-by-cycle diagram as the centerpiece; registers and CPI stack beside it. A finished example is already loaded, so the first screen is never empty.
2. **Caches:** a grid of sets and ways, with hits, misses and evictions shown as they happen. Click a line for its tag, state and history.
3. **Predictors:** live counter tables, global history bits, and an explanation of each prediction ("gshare index 0x2A3, counter 2, predicted taken, was not taken").
4. **Benchmark lab:** choose predictors, budget and depth; see MPKI, IPC and CPI stacks update; export CSV.

**Interactions that matter most**
- Hover an instruction to highlight its row, source line and forwarding paths
- Scrub the timeline in both directions
- Click any bubble to see why it happened, in one plain sentence
- Shortcuts: `Space` run or pause, `Right` step, `Left` step back, `R` reset, `?` help
- Share link that stores the program and config in the URL fragment

**Do it in four passes, one session each**

*Pass 1, direction:*
> Use the frontend-design plugin. The subject is a CPU pipeline instrument for people who care about hardware. Propose three distinct visual directions for the Pipeline screen, each with palette, typefaces and layout. Avoid generic dark dashboards with neon accents and card grids. Build each as a static mockup at /design/a, /design/b and /design/c, screenshot them with Playwright, and let me choose. Change nothing else.

*Pass 2, system:*
> Apply the direction I chose. Put its colors, type, spacing and motion in src/ui/tokens.css, in light and dark. Give each pipeline stage and CPI-stack cause one color used everywhere, paired with a letter or pattern. Restyle the Pipeline screen only, then show me screenshots at 1440, 1024 and 390 px wide.

*Pass 3, rollout:*
> Restyle the other three screens with the same tokens and add the interactions listed in Phase 7. Remove the /design routes.

*Pass 4, critique:*
> Act as a first-time visitor. With Playwright, load the site, run the example, find a mispredict and learn why it happened, then compare two predictors. Screenshot each step. List the ten worst problems by severity, fix them, and repeat the walkthrough. Then use Chrome DevTools to trace scrolling through a 100,000-cycle run and fix any long tasks.

**Gate**
- A new visitor can run the example and see why a mispredict happened within 60 seconds
- Pipeline diagram scrolls smoothly on a 100,000-cycle run (draw only the visible rows)
- Works from the keyboard, text contrast meets WCAG AA, reduced motion respected
- No horizontal page scroll at 390 px, no console errors

### Phase 8: Ship
- README: one-paragraph summary, GIF, live link, headline finding, how correctness was tested, simplifications, how to reproduce the results
- `docs/FINDINGS.md`: six experiments, each with the prediction, the result and the reason
- Repo description, topics, license, social preview image

**Gate:** a fresh clone reproduces the committed results with `npm ci && npm run bench`.

## 5. Risks

| Risk | Response |
|---|---|
| ISS and pipeline share a decoder, so both could be wrong together | The official tests check results independently. Phase 2 must pass before Phase 3 starts |
| Speculative history repair has subtle bugs that only lower accuracy | Test it alone: after any squash, history must equal the committed outcomes plus surviving in-flight branches |
| Plausible benchmark numbers that are wrong | Golden-cycle tests, the CPI sum check, and perfect prediction as an upper bound |
| TAGE takes over the schedule | Build it last. The study still works without it |
| Long runs use too much memory in the browser | Keep a ring buffer of recent cycles plus periodic snapshots |
| UI polish starts too early | Styling waits for Phase 7 |

If time runs short, cut in this order: TAGE-lite, step back, 3C miss classification, extra replacement policies. Don't cut lockstep testing or equal-budget comparisons.

## 6. Later ideas

2-wide superscalar issue, non-blocking caches, prefetching, C kernels compiled in CI, SystemVerilog version of the best predictor.
