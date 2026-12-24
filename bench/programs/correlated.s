# Correlated branches: two random branches, then a third that depends on both. Only a predictor that
# sees other branches can get the third one right.
# The answer adds 1 for each first, 3 for each second and 5 for each third branch that is not taken.
.text
    li   s0, 2463534242
    li   s3, 6000
    li   a0, 0
again:
    slli t0, s0, 13          # xorshift32
    xor  s0, s0, t0
    srli t0, s0, 17
    xor  s0, s0, t0
    slli t0, s0, 5
    xor  s0, s0, t0
    srli t1, s0, 4
    andi t1, t1, 1
    srli t2, s0, 19
    andi t2, t2, 1
    beqz t1, first
    addi a0, a0, 1
first:
    beqz t2, second
    addi a0, a0, 3
second:
    beq  t1, t2, third
    addi a0, a0, 5
third:
    addi s3, s3, -1
    bnez s3, again
    li   a1, 27232

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall
