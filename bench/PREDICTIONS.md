# Predictions

Written before the experiments were run, as `PLAN.md` 3.3 asks. `docs/FINDINGS.md` compares them with the results.

Not entirely blind: while sizing the kernels I had seen one TAGE run of each (4 KiB, F = 6, real caches), and a comparison of all predictors on `short-loops`.

1. **Accuracy.** Mean MPKI at 4 KiB, best to worst: TAGE, tournament, perceptron, gshare, local, bimodal, 1-bit, BTFN, not-taken. On `lfsr`, `binary-search` and `quicksort-random` no predictor beats bimodal by more than 10%. On `correlated`, gshare, perceptron and TAGE get the third branch right and local does not. The perceptron fails on part of it, because "the two branches differ" is not linearly separable.
2. **Budget.** Going from 1 to 64 KiB cuts mean MPKI by less than 15% for every predictor. The kernels have a few dozen branches, so tables are never full. TAGE gains the least.
3. **Depth.** The IPC gap between not-taken and TAGE at F = 15 is at least twice the gap at F = 0.
4. **Speedup.** At F = 7, TAGE's geometric mean speedup over not-taken is about 1.6, and perfect prediction's about 2.0.
5. **Where cycles go.** `linked-list` spends more than 90% of its cycles on data cache misses. Mispredicts are the largest loss on `lfsr`, `binary-search` and `quicksort-random`.
6. **BTB and RAS.** Turning the RAS off slows `fibonacci` by more than 20% and leaves `interpreter` unchanged. Turning the BTB off slows both. The BTB does little for the interpreter's indirect jump, which keeps changing target.
