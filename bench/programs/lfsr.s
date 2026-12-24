# LFSR coin flips: a 16-bit shift register decides each branch. The sequence is deterministic, but it
# looks random to any predictor with a short history.
# The answer is the number of ones in 16000 steps.
.text
    li   s0, 0xACE1
    li   s1, 0xB400          # feedback taps
    li   s3, 16000
    li   a0, 0
step:
    andi t0, s0, 1
    srli s0, s0, 1
    beqz t0, zero_bit
    xor  s0, s0, s1
    addi a0, a0, 1
zero_bit:
    addi s3, s3, -1
    bnez s3, step
    li   a1, 7875

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall
