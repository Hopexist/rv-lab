# Bytecode interpreter: every bytecode ends in the same indirect jump, whose target keeps changing.
# A BTB that remembers one target per jump is mostly wrong. Runs a 12-instruction bytecode loop 1500 times.
# Bytecodes are (operation, operand) pairs. The answer is the accumulator, worked out separately.
.text
    la   s0, code            # bytecode program counter
    la   s1, handlers
    li   s2, 1500            # loop counter
    li   a0, 1               # accumulator
dispatch:
    lbu  t0, 0(s0)
    lbu  t1, 1(s0)
    addi s0, s0, 2
    slli t0, t0, 2
    add  t0, t0, s1
    lw   t2, 0(t0)
    jr   t2          # not t0, which would look like a return

op_add:
    add  a0, a0, t1
    j    dispatch
op_xor:
    xor  a0, a0, t1
    j    dispatch
op_rotate:
    sll  t2, a0, t1
    neg  t1, t1
    srl  a0, a0, t1
    or   a0, a0, t2
    j    dispatch
op_decrement:
    addi s2, s2, -1
    j    dispatch
op_loop:
    beqz s2, dispatch
    la   s0, code
    slli t1, t1, 1
    add  s0, s0, t1
    j    dispatch
op_skip_if_odd:
    andi t2, a0, 1
    beqz t2, dispatch
    addi s0, s0, 2
    j    dispatch
op_multiply:
    mul  a0, a0, t1
    j    dispatch
op_halt:
    li   a1, 323563662

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall

.data
code:
    .byte 1, 7
    .byte 3, 5
    .byte 6, 0
    .byte 2, 85
    .byte 7, 3
    .byte 1, 1
    .byte 6, 0
    .byte 3, 11
    .byte 2, 60
    .byte 4, 0
    .byte 5, 0
    .byte 0, 0
.align 2
handlers: .word op_halt, op_add, op_xor, op_rotate, op_decrement, op_loop, op_skip_if_odd, op_multiply
