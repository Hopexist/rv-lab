# Short fixed-trip loops: inner loops of 3, 5 and 7 iterations. Local history learns each exit exactly.
# The answer is the number of inner iterations, 2500 x (3 + 5 + 7).
.text
    li   s0, 2500
    li   a0, 0
outer:
    li   t0, 3
three:
    addi a0, a0, 1
    addi t0, t0, -1
    bnez t0, three
    li   t0, 5
five:
    addi a0, a0, 1
    addi t0, t0, -1
    bnez t0, five
    li   t0, 7
seven:
    addi a0, a0, 1
    addi t0, t0, -1
    bnez t0, seven
    addi s0, s0, -1
    bnez s0, outer
    li   a1, 37500

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall
