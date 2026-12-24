# Findings

Six experiments on <!-- =programs -->13<!-- = --> small programs. The predictions come from [bench/PREDICTIONS.md](../bench/PREDICTIONS.md), committed before the first full run. They were not fully blind: that file says what had been seen.

Unless stated otherwise, every predictor has 4 KiB of storage and the pipeline has F = <!-- =stages -->7<!-- = --> extra fetch stages, so a mispredict costs <!-- =penalty -->9<!-- = --> cycles. Caches and the branch target buffer are ideal, so that only the direction predictor differs. MPKI means mispredicts per 1,000 instructions.

The tables and the measured figures in the text are written from `bench/results/` by `npm run bench`. Explanations marked "probably" were not tested on their own.

| Experiment | Prediction | Verdict |
|---|---|---|
| 1. Accuracy | Order of all nine predictors; three programs where nothing helps; who learns the correlated branch | Right, except for the perceptron on the correlated branch |
| 2. Budget | Under 15% better from 1 to 64 KiB; TAGE-lite gains least | First part right, second part wrong |
| 3. Depth | The gap at least doubles from F = 0 to F = 15 | Right |
| 4. Speedup over always not-taken | 1.6 for TAGE-lite, 2.0 for perfect | Both too low |
| 5. Where cycles go | Linked list over 90% cache misses; mispredicts lead on three programs | Right, but they lead on more programs than those three |
| 6. BTB and return stack | Four effects | Three right; the BTB does harm to one jump rather than little good |

## 1. Accuracy

**Predicted:** from best to worst, TAGE-lite, tournament, perceptron, gshare, local, 2-bit, 1-bit, backward taken, not taken. On `lfsr`, `binary-search` and `quicksort-random`, nothing beats 2-bit by more than 10%. On `correlated`, gshare, perceptron and TAGE-lite learn the third branch, the perceptron only in part.

**Result, MPKI:**

<!-- table:accuracy -->

| Kernel | Always not taken | Backward taken | 1-bit | 2-bit bimodal | Two-level local | Gshare | Tournament | Perceptron | TAGE-lite | Perfect (upper bound) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| binary-search | 71.3 | 57.9 | 57.9 | 48.9 | 49.8 | 53.1 | 49.7 | 44.7 | 51.1 | 0.0 |
| correlated | 150.8 | 90.3 | 89.8 | 90.0 | 91.0 | 64.7 | 63.1 | 90.7 | 61.7 | 0.0 |
| crc32 | 240.8 | 100.7 | 119.6 | 99.7 | 90.4 | 116.1 | 90.6 | 80.3 | 105.1 | 0.0 |
| fibonacci | 50.0 | 50.0 | 38.2 | 50.0 | 13.2 | 5.3 | 5.6 | 9.7 | 1.5 | 0.0 |
| interpreter | 15.7 | 12.4 | 6.1 | 3.0 | 4.6 | 3.9 | 3.9 | 3.3 | 3.8 | 0.0 |
| lfsr | 251.9 | 84.9 | 83.1 | 83.7 | 87.4 | 84.8 | 83.4 | 82.4 | 83.7 | 0.0 |
| linked-list | 161.3 | 0.0 | 0.0 | 0.0 | 0.1 | 0.3 | 0.1 | 0.0 | 0.0 | 0.0 |
| matmul | 120.5 | 5.2 | 10.5 | 5.3 | 5.7 | 5.7 | 5.5 | 0.8 | 0.3 | 0.0 |
| quicksort-random | 119.7 | 85.7 | 74.3 | 66.1 | 74.2 | 71.7 | 66.0 | 66.9 | 64.5 | 0.0 |
| quicksort-sorted | 68.8 | 50.3 | 37.1 | 31.5 | 16.9 | 6.4 | 7.3 | 5.4 | 2.7 | 0.0 |
| short-loops | 260.0 | 60.0 | 120.0 | 60.0 | 20.4 | 0.2 | 0.2 | 0.2 | 0.1 | 0.0 |
| sieve | 298.8 | 73.2 | 19.7 | 9.9 | 11.7 | 11.8 | 11.1 | 10.0 | 12.1 | 0.0 |
| string-search | 142.6 | 43.0 | 21.2 | 17.5 | 22.8 | 16.9 | 17.2 | 14.5 | 15.9 | 0.0 |
| **Mean** | **150.2** | **54.9** | **52.1** | **43.5** | **37.5** | **33.9** | **31.0** | **31.4** | **31.0** | **0.0** |

<!-- end -->

The order was right, but the top three are so close that their order means little. The 10% limit held on all three programs.

**Wrong:** the perceptron learned nothing from the correlated branches and did as badly as the 2-bit predictor. The third branch depends on whether the first two differ. A perceptron adds up weighted evidence, and no set of weights can express "differ". It was expected to get part of it, and got none.

**Where the leader loses:** TAGE-lite has the best mean, but the perceptron beats it clearly on `crc32` and `binary-search`, and even the 2-bit predictor beats it on `crc32`, `binary-search`, `sieve` and `interpreter`. When a branch follows random data, history is noise. TAGE-lite probably spends entries on patterns that never return, while a perceptron can learn to ignore them.

**A caution about `short-loops`:** TAGE-lite was changed after a run of this program showed two branches evicting each other for ever. The fix is a general one, but it was made after seeing this program, so its score there is not a fair test.

## 2. Storage budget

**Predicted:** every predictor improves by less than 15% from 1 to 64 KiB, because these programs have only a few dozen branches. TAGE-lite gains least.

**Result, mean MPKI:**

<!-- table:budget -->

| Mean | 1 KiB | 4 KiB | 16 KiB | 64 KiB |
| --- | ---: | ---: | ---: | ---: |
| 1-bit | 52.11 | 52.11 | 52.11 | 52.11 |
| 2-bit bimodal | 43.51 | 43.51 | 43.51 | 43.51 |
| Two-level local | 37.22 | 37.55 | 38.29 | 38.56 |
| Gshare | 33.61 | 33.91 | 34.89 | 36.22 |
| Tournament | 32.98 | 31.04 | 31.23 | 31.60 |
| Perceptron | 32.51 | 31.45 | 31.50 | 31.56 |
| TAGE-lite | 30.86 | 30.97 | 30.67 | 30.49 |

<!-- end -->

The first part held: the largest gain is <!-- =largest-gain -->4%<!-- = -->.

**Wrong:** TAGE-lite did not gain least. The 1-bit and 2-bit predictors gained nothing at all, since 1 KiB already gives every branch its own counter. Gshare and local got worse. In gshare a bigger table comes with a longer history, so each branch is spread over more counters. When the outcomes are random (`crc32`, `lfsr`, `correlated`), that probably means more counters to train and nothing to learn. It does help where a long pattern exists: `quicksort-sorted` improves.

<details>
<summary>Per program, 1 KiB to 64 KiB</summary>

<!-- table:budget-kernels -->

| 1 KiB → 64 KiB | 1-bit | 2-bit bimodal | Two-level local | Gshare | Tournament | Perceptron | TAGE-lite |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| binary-search | 57.9 → 57.9 | 48.9 → 48.9 | 49.5 → 50.1 | 53.1 → 53.2 | 49.5 → 50.7 | 49.2 → 44.4 | 53.5 → 50.8 |
| correlated | 89.8 → 89.8 | 90.0 → 90.0 | 91.7 → 90.3 | 62.6 → 76.8 | 62.3 → 65.3 | 91.0 → 91.2 | 60.5 → 61.2 |
| crc32 | 119.6 → 119.6 | 99.7 → 99.7 | 91.4 → 90.9 | 113.3 → 119.9 | 90.5 → 88.6 | 80.3 → 80.3 | 103.7 → 103.3 |
| fibonacci | 38.2 → 38.2 | 50.0 → 50.0 | 15.9 → 13.5 | 5.2 → 5.5 | 8.7 → 5.8 | 12.9 → 9.3 | 1.5 → 1.5 |
| interpreter | 6.1 → 6.1 | 3.0 → 3.0 | 4.1 → 6.6 | 3.8 → 4.2 | 3.8 → 4.2 | 3.3 → 3.3 | 3.6 → 3.5 |
| lfsr | 83.1 → 83.1 | 83.7 → 83.7 | 85.1 → 85.0 | 83.4 → 89.8 | 83.5 → 85.8 | 82.8 → 83.1 | 82.4 → 83.6 |
| linked-list | 0.0 → 0.0 | 0.0 → 0.0 | 0.1 → 0.2 | 0.2 → 0.3 | 0.1 → 0.1 | 0.0 → 0.0 | 0.0 → 0.0 |
| matmul | 10.5 → 10.5 | 5.3 → 5.3 | 5.6 → 5.7 | 5.6 → 5.8 | 5.4 → 5.5 | 5.2 → 0.8 | 0.3 → 0.3 |
| quicksort-random | 74.3 → 74.3 | 66.1 → 66.1 | 72.7 → 78.5 | 71.6 → 78.1 | 67.4 → 68.8 | 66.4 → 68.4 | 63.5 → 62.0 |
| quicksort-sorted | 37.1 → 37.1 | 31.5 → 31.5 | 16.8 → 14.5 | 10.3 → 5.8 | 9.6 → 5.8 | 6.8 → 4.7 | 3.7 → 2.7 |
| short-loops | 120.0 → 120.0 | 60.0 → 60.0 | 20.3 → 20.4 | 0.2 → 0.2 | 20.2 → 0.2 | 0.2 → 0.2 | 0.1 → 0.1 |
| sieve | 19.7 → 19.7 | 9.9 → 9.9 | 11.3 → 12.8 | 11.0 → 12.3 | 11.3 → 11.4 | 10.0 → 10.0 | 11.8 → 11.8 |
| string-search | 21.2 → 21.2 | 17.5 → 17.5 | 19.4 → 32.8 | 16.6 → 18.8 | 16.6 → 18.5 | 14.4 → 14.6 | 16.4 → 15.6 |

<!-- end -->

</details>

Large programs have thousands of branches that compete for entries. This experiment cannot show that, and its result should not be used to argue for small tables in general.

## 3. Pipeline depth

**Predicted:** the gap in instructions per cycle between not-taken and TAGE-lite at F = 15 is at least twice the gap at F = 0.

**Result, instructions per cycle:**

<!-- table:depth -->

| Geometric mean | F = 0 | F = 3 | F = 7 | F = 11 | F = 15 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Always not taken | 0.726 | 0.558 | 0.431 | 0.353 | 0.299 |
| Backward taken | 0.838 | 0.739 | 0.641 | 0.569 | 0.513 |
| 1-bit | 0.843 | 0.749 | 0.657 | 0.589 | 0.535 |
| 2-bit bimodal | 0.855 | 0.772 | 0.688 | 0.624 | 0.572 |
| Two-level local | 0.869 | 0.802 | 0.716 | 0.650 | 0.597 |
| Gshare | 0.870 | 0.805 | 0.737 | 0.684 | 0.640 |
| Tournament | 0.875 | 0.814 | 0.747 | 0.693 | 0.651 |
| Perceptron | 0.873 | 0.811 | 0.746 | 0.695 | 0.652 |
| TAGE-lite | 0.874 | 0.813 | 0.750 | 0.699 | 0.658 |
| Perfect (upper bound) | 0.924 | 0.924 | 0.924 | 0.924 | 0.924 |

<!-- end -->

Right: the gap grows from <!-- =gap-0 -->0.15<!-- = --> to <!-- =gap-15 -->0.36<!-- = -->, about <!-- =gap-ratio -->2.4<!-- = --> times. A mispredict costs 2 + F cycles, so a deeper front end multiplies every wrong guess. Perfect prediction stays flat, which shows that wrong guesses are the only cost of depth in this model. A real designer deepens a pipeline to raise the clock speed. That benefit is not modelled here, so these numbers do not say that shallow is better.

<details>
<summary>Per program, F = 0 to F = 15</summary>

<!-- table:depth-kernels -->

| F = 0 → F = 15 | Always not taken | Backward taken | 1-bit | 2-bit bimodal | Two-level local | Gshare | Tournament | Perceptron | TAGE-lite | Perfect (upper bound) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| binary-search | 0.81 → 0.44 | 0.83 → 0.48 | 0.83 → 0.48 | 0.85 → 0.52 | 0.84 → 0.52 | 0.84 → 0.50 | 0.84 → 0.51 | 0.85 → 0.54 | 0.84 → 0.51 | 0.92 → 0.92 |
| correlated | 0.77 → 0.28 | 0.85 → 0.39 | 0.85 → 0.40 | 0.85 → 0.40 | 0.85 → 0.39 | 0.89 → 0.48 | 0.89 → 0.48 | 0.85 → 0.39 | 0.89 → 0.49 | 1.00 → 1.00 |
| crc32 | 0.67 → 0.20 | 0.83 → 0.37 | 0.81 → 0.33 | 0.83 → 0.37 | 0.86 → 0.38 | 0.81 → 0.34 | 0.86 → 0.38 | 0.86 → 0.42 | 0.83 → 0.36 | 1.00 → 1.00 |
| fibonacci | 0.87 → 0.53 | 0.87 → 0.53 | 0.89 → 0.59 | 0.87 → 0.53 | 0.94 → 0.81 | 0.94 → 0.88 | 0.94 → 0.88 | 0.94 → 0.82 | 0.95 → 0.93 | 0.95 → 0.95 |
| interpreter | 0.87 → 0.72 | 0.87 → 0.75 | 0.88 → 0.82 | 0.89 → 0.85 | 0.89 → 0.84 | 0.89 → 0.84 | 0.89 → 0.84 | 0.89 → 0.85 | 0.89 → 0.84 | 0.89 → 0.89 |
| lfsr | 0.67 → 0.19 | 0.85 → 0.41 | 0.86 → 0.41 | 0.86 → 0.41 | 0.85 → 0.40 | 0.85 → 0.41 | 0.85 → 0.41 | 0.86 → 0.42 | 0.86 → 0.41 | 1.00 → 1.00 |
| linked-list | 0.72 → 0.26 | 0.94 → 0.94 | 0.94 → 0.94 | 0.94 → 0.94 | 0.94 → 0.94 | 0.94 → 0.94 | 0.94 → 0.94 | 0.94 → 0.94 | 0.94 → 0.94 | 0.94 → 0.94 |
| matmul | 0.63 → 0.29 | 0.73 → 0.69 | 0.73 → 0.65 | 0.73 → 0.69 | 0.73 → 0.69 | 0.73 → 0.69 | 0.73 → 0.69 | 0.74 → 0.73 | 0.74 → 0.73 | 0.74 → 0.74 |
| quicksort-random | 0.72 → 0.31 | 0.76 → 0.38 | 0.77 → 0.42 | 0.78 → 0.44 | 0.77 → 0.42 | 0.78 → 0.42 | 0.78 → 0.44 | 0.78 → 0.44 | 0.79 → 0.45 | 0.87 → 0.87 |
| quicksort-sorted | 0.78 → 0.43 | 0.80 → 0.50 | 0.82 → 0.56 | 0.82 → 0.59 | 0.86 → 0.68 | 0.86 → 0.79 | 0.86 → 0.78 | 0.86 → 0.80 | 0.86 → 0.83 | 0.87 → 0.87 |
| short-loops | 0.66 → 0.18 | 0.89 → 0.49 | 0.81 → 0.33 | 0.89 → 0.49 | 1.00 → 0.59 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 | 1.00 → 1.00 |
| sieve | 0.59 → 0.16 | 0.81 → 0.43 | 0.89 → 0.70 | 0.91 → 0.80 | 0.90 → 0.78 | 0.90 → 0.78 | 0.90 → 0.79 | 0.91 → 0.80 | 0.90 → 0.78 | 0.92 → 0.92 |
| string-search | 0.75 → 0.29 | 0.88 → 0.56 | 0.91 → 0.71 | 0.92 → 0.74 | 0.91 → 0.69 | 0.92 → 0.74 | 0.92 → 0.74 | 0.92 → 0.77 | 0.92 → 0.75 | 0.95 → 0.95 |

<!-- end -->

</details>

## 4. Speedup over always not-taken

**Predicted:** over always-not-taken, a geometric mean of about 1.6 for TAGE-lite and 2.0 for perfect prediction.

**Result.** Each number is a program's cycles with the always-not-taken predictor divided by its cycles with this one, both with <!-- =stages -->7<!-- = --> extra fetch stages. The last row is the geometric mean over the <!-- =programs -->13<!-- = --> programs.

<!-- table:speedup -->

| Kernel | Always not taken | Backward taken | 1-bit | 2-bit bimodal | Two-level local | Gshare | Tournament | Perceptron | TAGE-lite | Perfect (upper bound) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| binary-search | 1.00 | 1.08 | 1.07 | 1.13 | 1.13 | 1.10 | 1.13 | 1.16 | 1.12 | 1.59 |
| correlated | 1.00 | 1.30 | 1.30 | 1.30 | 1.30 | 1.49 | 1.50 | 1.30 | 1.52 | 2.36 |
| crc32 | 1.00 | 1.66 | 1.53 | 1.67 | 1.75 | 1.55 | 1.74 | 1.84 | 1.63 | 3.17 |
| fibonacci | 1.00 | 1.00 | 1.08 | 1.00 | 1.28 | 1.37 | 1.36 | 1.32 | 1.41 | 1.43 |
| interpreter | 1.00 | 1.02 | 1.07 | 1.10 | 1.09 | 1.09 | 1.09 | 1.10 | 1.09 | 1.13 |
| lfsr | 1.00 | 1.85 | 1.87 | 1.86 | 1.83 | 1.85 | 1.87 | 1.88 | 1.86 | 3.27 |
| linked-list | 1.00 | 2.36 | 2.36 | 2.36 | 2.36 | 2.36 | 2.36 | 2.36 | 2.36 | 2.36 |
| matmul | 1.00 | 1.74 | 1.68 | 1.74 | 1.73 | 1.73 | 1.74 | 1.79 | 1.80 | 1.80 |
| quicksort-random | 1.00 | 1.16 | 1.23 | 1.28 | 1.23 | 1.24 | 1.28 | 1.27 | 1.29 | 1.94 |
| quicksort-sorted | 1.00 | 1.10 | 1.19 | 1.23 | 1.36 | 1.46 | 1.45 | 1.48 | 1.51 | 1.54 |
| short-loops | 1.00 | 2.17 | 1.61 | 2.17 | 2.82 | 3.33 | 3.33 | 3.33 | 3.34 | 3.34 |
| sieve | 1.00 | 2.16 | 2.99 | 3.22 | 3.17 | 3.17 | 3.19 | 3.22 | 3.16 | 3.48 |
| string-search | 1.00 | 1.62 | 1.88 | 1.93 | 1.85 | 1.94 | 1.93 | 1.97 | 1.95 | 2.21 |
| **Geometric mean** | **1.00** | **1.49** | **1.53** | **1.60** | **1.66** | **1.71** | **1.73** | **1.73** | **1.74** | **2.15** |

<!-- end -->

**Too low, both times.** Not-taken is probably a weaker baseline than expected, because most branches here close loops and are taken.

The steps are uneven. Going from always guessing "not taken" to 2-bit counters gives most of the gain. Going from 2-bit to TAGE-lite removes <!-- =fewer-mispredicts -->29%<!-- = --> of the mispredicts and makes programs only <!-- =tage-over-bimodal -->9%<!-- = --> faster. Perfect prediction would add another <!-- =perfect-over-tage -->23%<!-- = --> on top of TAGE-lite, much of it on branches that depend on random data.

## 5. Where the cycles go

**Predicted:** `linked-list` spends over 90% of its cycles on data cache misses. Mispredicts are the largest loss on `lfsr`, `binary-search` and `quicksort-random`.

**Result, with 16 KiB L1 caches, a 128 KiB L2, a 512-entry BTB and TAGE-lite.** Shares are of all cycles; small causes are left out.

<!-- table:stacks -->

| Kernel | Cycles per instruction | Useful work | Mispredict | Data cache | Load-use | Multiply, divide |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| binary-search | 1.58 | 63% | 29% | 2% | 5% | 0% |
| correlated | 1.56 | 64% | 36% | 0% | 0% | 0% |
| crc32 | 1.95 | 51% | 49% | 0% | 0% | 0% |
| fibonacci | 1.07 | 93% | 1% | 1% | 5% | 0% |
| interpreter | 2.06 | 49% | 45% | 0% | 5% | 1% |
| lfsr | 1.75 | 57% | 43% | 0% | 0% | 0% |
| linked-list | 18.21 | 5% | 0% | 94% | 0% | 0% |
| matmul | 1.43 | 70% | 0% | 5% | 8% | 17% |
| quicksort-random | 1.80 | 56% | 32% | 4% | 8% | 0% |
| quicksort-sorted | 1.28 | 78% | 2% | 8% | 12% | 0% |
| short-loops | 1.00 | 100% | 0% | 0% | 0% | 0% |
| sieve | 1.33 | 75% | 8% | 11% | 6% | 0% |
| string-search | 1.28 | 78% | 11% | 6% | 4% | 0% |

<!-- end -->

Right on all four. Even with the best predictor, mispredicts are also the largest loss on `crc32`, `interpreter`, `correlated` and `string-search`, which was not predicted. On `linked-list` no predictor can matter: <!-- =list-memory -->94%<!-- = --> of the time goes to memory.

## 6. Branch target buffer and return stack

The BTB remembers where jumps go, so fetch can follow them at once. The return stack remembers where calls came from.

**Predicted:** without the return stack, `fibonacci` slows by more than 20% and `interpreter` does not change. Without the BTB both slow down. The BTB does little for the interpreter's indirect jump.

**Result:**

<!-- table:targets -->

| Kernel | BTB | Return stack | Cycles | Indirect jumps mispredicted |
| --- | ---: | ---: | ---: | ---: |
| fibonacci | on | on | 88,988 | 2 of 8,361 |
| interpreter | on | on | 328,871 | 16,016 of 16,017 |
| fibonacci | on | off | 135,483 | 5,169 of 8,361 |
| interpreter | on | off | 328,871 | 16,016 of 16,017 |
| fibonacci | off | on | 255,988 | 2 of 8,361 |
| interpreter | off | on | 427,856 | 13,017 of 16,017 |
| fibonacci | off | off | 264,347 | 8,361 of 8,361 |
| interpreter | off | off | 427,856 | 13,017 of 16,017 |

<!-- end -->

The first three held. Without the return stack `fibonacci` takes <!-- =no-stack -->52%<!-- = --> more cycles, because one `ret` goes back to different places and the BTB remembers only the last.

**Wrong in an interesting way:** the BTB does not do "little" for the interpreter's jump, it does harm. That jump goes to a different handler almost every time, so the last target is nearly always wrong. Without a BTB, fetch simply carries on to the next instruction, which happens to be the handler for "add". That is right <!-- =lucky-jumps -->3,000<!-- = --> times out of <!-- =jumps -->16,017<!-- = -->, by accident of layout. The program is still faster with the BTB, because all its other jumps are predicted.

Predictors that choose a target by history exist for this kind of jump. None is built here.
