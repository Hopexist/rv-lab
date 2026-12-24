# Progress log

Newest phase last. Each entry records the gate result as measured, and the choices made where PLAN.md left room.

## Phase 3: Pipeline

**Gate**
- All 7 golden-cycle tests in 2.6 that use ideal caches pass, plus 17 more derived by hand from table 2.1.
- 51 of 51 official tests pass in lockstep with the ISS, at F = 0, 1 and 15.
- 10,000 random programs match the ISS with no mismatch at each of F = 0, 3 and 10.
- 11 bugs planted one at a time (forwarding, hazards, squashing, latencies, accounting) were all caught.

**Decisions**
- Traps: a trapping instruction is not retired. It still occupies WB for one cycle, charged to `serialize`, and the 4 + F bubbles behind it are unchanged. So `cycles = N + T + 4 + F + bubbles`. CPI uses retired instructions.
- `cycle` CSR: returns the number of the cycle in which the reading instruction is in WB. The ISS on its own counts one cycle per step; in lockstep it is given the pipeline's value.
- Penalties add up instead of overlapping: a branch redirects fetch in the cycle it leaves its stage, not while it is stalled. This is what the table's fixed costs imply, and it is now stated in PLAN.md 2.1.
- Bubbles already in a squashed stage keep their original cause ("each bubble carries the cause that created it").
- `cycleh`, `instret` and `instreth` are not implemented; nothing in the plan needs them.

## Phase 4: Caches

**Gate**
- Hand-worked traces match for LRU, FIFO and tree-PLRU; random replacement is repeatable and only evicts lines that are present.
- The cold-cache test in 2.6 passes (122 cycles), plus 13 more hand-derived cache timings, including both orders of an I-miss and a D-miss competing for the L2 port.
- 51 of 51 official tests pass in lockstep at F = 0, 1 and 15, each with ideal, default and tiny caches (8-byte L1s with 4-byte lines).
- 8,000 more random programs match the ISS across all four policies, both write policies, default and tiny sizes, and F = 0, 3 and 10.
- 12 planted bugs were all caught.

**Decisions**
- Write-through: stores go to the same unlimited write buffer as dirty evictions, so they never stall. A store miss leaves the caches alone.
- One line size is shared by all levels.
- L2 is neither inclusive nor exclusive: an L2 eviction leaves L1 alone, and a dirty L1 line that is no longer in L2 goes straight to the write buffer.
- With ideal caches there are no lines, so line-crossing accesses cost nothing extra.
- When a D-miss is stalling the pipeline, cycles are charged to `dcache` even if an I-miss is also waiting.

## Phase 5: Predictors

**Gate**
- 10-iteration loop, visited many times: 1-bit settles at 2 mispredicts per visit, 2-bit at 1, local history at 0. Checked on the predictors alone and in the pipeline at F = 0 and 10.
- Perfect prediction gives zero mispredicts and zero redirects on all 51 official tests.
- Architectural state is identical for every predictor: 51 of 51 official tests in lockstep for each of the 10 predictors with 3 BTB setups, and 6,000 more random programs over mixed predictors, BTBs, return stacks, depths and caches.
- Storage in bits matches hand calculations.
- Speculative state: every retired branch was predicted with exactly the outcomes of the branches before it, on a recursive program and on random programs.
- 13 planted bugs: the first version of the tests missed 4. Tests were added for them (dense random branches, the tournament's chooser, when a branch enters the BTB), and all 13 are now caught.

**Fixed during the phase**
- With a deep front end the local predictor trained a different counter from the one it had consulted, because its history had moved on. The consulted index now travels with the branch.

**Decisions**
- Speculative history is not a register that gets repaired. It is computed as retired outcomes plus the branches still in the pipeline, in program order, so it cannot go wrong after a squash.
- Local histories update when branches resolve, as PLAN.md says for tables; only global history is speculative.
- "Perfect" covers `JALR` targets as well as directions. This settles the question left open in Phase 1.
- A return that misses the BTB is redirected from ID with the RAS address, at 1 + F.
- A branch whose target is the next instruction cannot be mispredicted in the timing sense: either guess fetches the right path.
- Budgets: tables fit the budget exactly or stay under it; global history registers sit on top (at most 82 extra bits).
- Found while preparing Phase 6: TAGE-lite always claimed the first free table, so two branches could evict each other from one entry for ever (2 mispredicts per visit on the short-loops kernel, where gshare had almost none). It now passes over the first free table a quarter of the time, chosen by a hash of its timer, in the spirit of published TAGE designs, which also randomise this choice. Storage is unchanged. This was changed after seeing a benchmark kernel, so treat TAGE's result on `short-loops` with that in mind.

## Phase 6: Benchmarks and a plain working UI

**Gate**
- `npm run bench` run twice gives byte-identical results: 983 simulations, six experiments, about 8 seconds.
- On the real page in a browser, all 13 kernels assemble, run and step back and forward, and every cycle count matches the CLI's. A unit test repeats this for the worker's code on every commit.
- Each kernel checks its own answer, and a test confirms that it fails when the answer is wrong. The expected answers were computed separately in Python.
- 13 planted bugs in the worker and UI logic: 12 caught at once. A test was added for the last one (the first cycle of a long stall), and it is now caught.

**Decisions**
- Predictions were committed (`bench/PREDICTIONS.md`) before the first full run. They were not fully blind; the file says what had been seen.
- The studies use F = 7 as the reference depth, with an ideal BTB and ideal caches except in the experiments about them.
- The speedup experiment has no file of its own. It comes from the same runs as `accuracy.json`.
- Results are written with a commit and the full configuration in every CSV row.
- The site stops a program at 20 million cycles, so an endless loop ends. A share link cannot raise that.
- Long waits, such as a 100-cycle miss, are folded into one diagram column marked `+98`, so the picture stays readable.
- The site is about 2 to 5 times slower than the CLI because it records history. The slowest kernel, `linked-list` with real caches, takes about 5 seconds.

## Phase 7: Design

**Gate**
- First visit: the example is already run, and the first screen opens on a mispredict with its reason in a sentence. No click is needed.
- Scrolling a 164,618-cycle run (`matmul`), 300 frames in headless Edge on the development machine: median 9 ms per frame, worst 35 ms, no task over 50 ms, both at wheel speed and dragging from end to end.
- Keyboard: checked with real key presses in headless Edge. Tab reaches every control on the first screen (screens are one stop, then arrow keys), typing in the editor triggers no shortcut, and Space on a button only presses that button. Found and fixed in Phase 8: the letter shortcuts did nothing while the timeline had focus.
- Contrast: a unit test computes it for every text and background pair in `tokens.css`, light and dark, and requires 4.5:1. It also keeps the two copies of the dark theme identical.
- 390 px: no sideways page scroll on any of the four screens. No console errors in a clean browser.
- Reduced motion: transitions run normally and are off when the setting is on, checked in headless Edge.
- 6 planted bugs (contrast, dark theme, rounding) were all caught. Layout and React wiring have no automated tests; they were checked by eye at 1440, 1024 and 390 px.

**Walkthrough: problems found and fixed**
1. Nothing pointed a newcomer at a mispredict. The page now opens on one.
2. After an assembly error the page still said "Finished with exit code 0". It now says that the program did not assemble, and the buttons that act on a program are off.
3. The example used gshare, which mispredicted 11 of its 16 branches while warming up. It now uses the 2-bit predictor, which is easier to follow.
4. A 99.996% hit rate was shown as 100.0%.
5. Cache colors had no key.
6. On a phone the diagram cut off most instruction names.
7. The predictor screen's left column stretched to match the table beside it.
8. "Not known yet, or on a wrong path" was hard to read. It now says "never finished".
9. The cycle breakdown chart grouped bars by predictor, so one kernel's bars were far apart.
10. Tiny slivers in that chart looked like borders. Parts under 0.4% are now only in its table.

**Decisions**
- The plan asks for three directions to choose from. Nobody was there to choose, so one was built: a timing sheet, where blue is progress and any other hue is a lost cycle. The `/design` routes were never made.
- The `frontend-design` and `playwright` plugins were not installed. The app's own browser and a headless Edge were used instead.
- System fonts only, so the site loads nothing from elsewhere.
- The theme follows the system unless the reader picks one.

## Phase 8: Ship

**Done**
- README, `docs/FINDINGS.md`, MIT license, demo GIF, page description and social image.
- Every table and measured figure in the two documents is written from `bench/results/` by `npm run bench`, and a test fails if they differ. A second test checks the claims about which predictor wins where.
- 4 planted errors in the tables were all caught.

**Decisions**
- License: MIT, held by "Hopexist", the GitHub account's name. Change it if you want another license or name.
- `bench/PREDICTIONS.md` stays as it was written. FINDINGS.md says where it was wrong.

**Seen once and not explained**
- While taking screenshots with a headless browser, one uncaught exception was reported from a script with no address, so not from a file of the site. It did not return in six more sessions, five of them on the production build.

**Left for the owner**
- Merge pull requests 2 to 8 in order, each with **Create a merge commit**. Squash and rebase give commits new hashes, and the results record one, so `npm run bench` would no longer reproduce the committed files.
- After each merge, delete the merged branch, so that GitHub points the next pull request at `main`. Check that its base says `main` before merging it.
- The live site is built from `main`, so it stays on the Phase 1 page until then.
- On GitHub, set the repository's description and topics, and upload `public/social.png` as the social preview.
