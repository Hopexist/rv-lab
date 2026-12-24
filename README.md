# rv-lab

![The pipeline diagram filling in cycle by cycle, with mispredicted instructions crossed out](docs/demo.gif)

**[Open the simulator](https://hopexist.github.io/rv-lab/)**

rv-lab is a RISC-V processor (RV32IM) that runs in your browser. Write a small assembly program, run it, and see where every cycle went. Click a lost cycle and it tells you why in a sentence. It models a 5-stage pipeline with caches and nine branch predictors, and comes with a study that compares those predictors at equal storage. A tenth, perfect predictor marks the upper bound.

"Cycle-accurate" means accurate to the [timing contract](PLAN.md#2-timing-contract) of this project. It does not mean that the numbers match any real chip.

## What the study found

With a good branch predictor (TAGE-lite), this pipeline runs about <!-- =speedup -->1.7<!-- = --> times as fast as it does when it always guesses "not taken". A simple 2-bit predictor already reaches <!-- =speedup-bimodal -->1.6<!-- = --> times. Both figures are for a pipeline with <!-- =stages -->7<!-- = --> extra fetch stages, averaged over <!-- =programs -->13<!-- = --> small programs. With fewer stages a wrong guess costs less, so the gain is smaller.

In the table, speedup and instructions per cycle are geometric means, and mispredicts are plain means:

<!-- table:headline -->

| Predictor, 4 KiB | Mispredicts per 1,000 instructions | Instructions per cycle | Speedup over always not taken |
| --- | ---: | ---: | ---: |
| Always not taken | 150.2 | 0.43 | 1.00× |
| Backward taken | 54.9 | 0.64 | 1.49× |
| 1-bit | 52.1 | 0.66 | 1.53× |
| 2-bit bimodal | 43.5 | 0.69 | 1.60× |
| Two-level local | 37.5 | 0.72 | 1.66× |
| Gshare | 33.9 | 0.74 | 1.71× |
| Tournament | 31.0 | 0.75 | 1.73× |
| Perceptron | 31.4 | 0.75 | 1.73× |
| TAGE-lite | 31.0 | 0.75 | 1.74× |
| Perfect (upper bound) | 0.0 | 0.92 | 2.15× |

<!-- end -->

Every experiment had a written prediction. These were wrong:

- **Prediction pays more than expected.** Both estimates of the speedup over always guessing "not taken", for TAGE-lite and for perfect prediction, were too low.
- **The perceptron learned nothing from the correlated branch.** It was expected to get part of it.
- **A branch target buffer made the interpreter's main jump worse.** It was expected to do little for it. The program as a whole still got faster.

Two more things to know before choosing a predictor from this table. Going from 1 to 64 KiB improved no average by more than <!-- =largest-gain -->4%<!-- = -->, and made gshare worse. And the leader does not lead everywhere: the perceptron beats TAGE-lite on CRC-32 and binary search, and the plain 2-bit predictor beats both on the bytecode interpreter.

[docs/FINDINGS.md](docs/FINDINGS.md) has all six experiments, each with the prediction written down beforehand. These are small programs with few branches, so do not expect the same numbers from large software.

## How it is tested

- **Official tests.** All 51 `rv32ui` and `rv32um` programs from [riscv-tests](https://github.com/riscv-software-src/riscv-tests) pass.
- **Lockstep.** A second, much simpler simulator runs beside the pipeline and is compared after every instruction, on the official tests and on thousands of random programs, across predictors, cache settings and pipeline depths.
- **Timing worked out by hand.** Short programs must take exactly the number of cycles derived on paper from the timing contract.
- **Every cycle has one cause.** The causes must add up to the total, and perfect prediction must show no mispredicts.
- **Planted bugs.** In each phase, bugs were put in on purpose to see if the tests noticed. [PROGRESS.md](PROGRESS.md) lists the results, including the ones that were missed at first.

The two simulators share an instruction decoder, so the official tests are the only independent check on that part.

## What is simplified

- One instruction per cycle, in order. No superscalar issue, no out-of-order execution.
- Caches handle one miss at a time, and there is no prefetching.
- Writing back a dirty cache line costs no cycles. Evictions are counted, but go to a write buffer that never fills.
- Memory always takes the same time. There is no virtual memory and there are no interrupts.
- Predictor tables are read and written instantly, at any size. Real large tables are slower.
- Extra fetch stages do nothing but add delay, so depth has a cost here and no benefit.

## Run it yourself

You need Node 22.18 or later.

```
npm ci
npm run dev      # the site, on your machine
npm test         # all tests
npm run bench    # every benchmark, about 10 seconds
```

`npm run bench` rewrites `bench/results/` and the numbers on this page. Results do not depend on the machine, so on a fresh clone `git status` should show no change afterwards.

## Where things are

| Folder | Contents |
|---|---|
| `src/core` | The simulator. Plain TypeScript with no dependencies |
| `src/worker`, `src/ui` | The site. The simulator runs in a web worker |
| `bench` | Benchmark programs, runner and results |
| `tests` | Unit, hand-timed, lockstep and random tests |

[PLAN.md](PLAN.md) has the design, [PROGRESS.md](PROGRESS.md) the decisions made on the way.

## License

[MIT](LICENSE). The test programs in `tests/elf` come from the RISC-V project and keep [their](tests/elf/LICENSE.riscv-tests) [licenses](tests/elf/LICENSE.riscv-test-env). The bundled fonts have [their own open license](src/ui/fonts/README.md).
