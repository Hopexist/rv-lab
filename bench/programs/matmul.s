# Matrix multiply: nested loops with fixed trip counts, so almost every branch is predictable.
# A[i][j] = i + j, B[i][j] = i * j + 1, both 24 x 24. The answer is the sum of all elements of A x B.
.text
    la   s0, A
    la   s1, B
    li   s2, 24
    li   t0, 0               # i
init_i:
    li   t1, 0               # j
init_j:
    add  t2, t0, t1
    sw   t2, 0(s0)
    mul  t2, t0, t1
    addi t2, t2, 1
    sw   t2, 0(s1)
    addi s0, s0, 4
    addi s1, s1, 4
    addi t1, t1, 1
    blt  t1, s2, init_j
    addi t0, t0, 1
    blt  t0, s2, init_i

    li   a0, 0               # sum
    la   s0, A               # row i of A
    li   s3, 0               # i
row:
    la   s1, B               # column j of B
    li   s4, 0               # j
column:
    mv   t0, s0
    mv   t1, s1
    li   t2, 24
dot:
    lw   t3, 0(t0)
    lw   t4, 0(t1)
    mul  t3, t3, t4
    add  a0, a0, t3
    addi t0, t0, 4
    addi t1, t1, 96
    addi t2, t2, -1
    bnez t2, dot
    addi s1, s1, 4
    addi s4, s4, 1
    blt  s4, s2, column
    addi s0, s0, 96
    addi s3, s3, 1
    blt  s3, s2, row
    li   a1, 49984704

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall

.data
A:  .space 2304
B:  .space 2304
