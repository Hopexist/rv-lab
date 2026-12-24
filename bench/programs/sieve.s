# Sieve of Eratosthenes: long predictable marking loops, then a scan whose branch follows the primes.
# The answer is the number of primes below 16000.
.text
    la   s0, composite
    li   s1, 16000
    li   s2, 2               # candidate
    li   s3, 1
next:
    mul  t0, s2, s2
    bge  t0, s1, count
    add  t1, s0, s2
    lbu  t1, 0(t1)
    bnez t1, skip
mark:
    add  t1, s0, t0
    sb   s3, 0(t1)
    add  t0, t0, s2
    blt  t0, s1, mark
skip:
    addi s2, s2, 1
    j    next
count:
    li   a0, 0
    li   t0, 2
scan:
    add  t1, s0, t0
    lbu  t1, 0(t1)
    bnez t1, not_prime
    addi a0, a0, 1
not_prime:
    addi t0, t0, 1
    blt  t0, s1, scan
    li   a1, 1862

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall

.data
composite: .space 16008
