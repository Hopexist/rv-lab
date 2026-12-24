# Progress log

Newest phase last. Each entry records the gate result as measured, and the choices made where PLAN.md left room.

## Phase 3: Pipeline

**Gate**
- All 7 golden-cycle tests in 2.6 that use ideal caches pass, plus 19 more derived by hand from table 2.1.
- 51 of 51 official tests pass in lockstep with the ISS, at F = 0, 1 and 15.
- 10,000 random programs match the ISS with no mismatch at each of F = 0, 3 and 10.
- 11 bugs planted one at a time (forwarding, hazards, squashing, latencies, accounting) were all caught.

**Decisions**
- Traps: a trapping instruction is not retired. It still occupies WB for one cycle, charged to `serialize`, and the 4 + F bubbles behind it are unchanged. So `cycles = N + T + 4 + F + bubbles`. CPI uses retired instructions.
- `cycle` CSR: returns the number of the cycle in which the reading instruction is in WB. The ISS on its own counts one cycle per step; in lockstep it is given the pipeline's value.
- Penalties add up instead of overlapping: a branch redirects fetch in the cycle it leaves its stage, not while it is stalled. This is what the table's fixed costs imply, and it is now stated in PLAN.md 2.1.
- Bubbles already in a squashed stage keep their original cause ("each bubble carries the cause that created it").
- `cycleh`, `instret` and `instreth` are not implemented; nothing in the plan needs them.
