# Linked-list traversal: 4096 nodes of 64 bytes in scattered order, 256 KiB in all, twice the L2.
# With real caches almost every step waits for memory, so branch prediction barely matters.
# Node i links to (1365 i + 1237) mod 4096, which visits every node once per lap.
# The answer is 4 laps of 0 + 1 + ... + 4095.
.text
    la   s1, nodes
    li   s2, 4096
    li   s3, 1365
    li   t0, 0
build:
    mul  t1, t0, s3
    addi t1, t1, 1237
    slli t1, t1, 20          # mod 4096
    srli t1, t1, 14          # times 64
    add  t1, t1, s1
    slli t2, t0, 6
    add  t2, t2, s1
    sw   t1, 0(t2)           # next
    sw   t0, 4(t2)           # value
    addi t0, t0, 1
    blt  t0, s2, build

    li   a0, 0
    mv   t0, s1
    li   t1, 16384
walk:
    lw   t2, 4(t0)
    lw   t0, 0(t0)
    add  a0, a0, t2
    addi t1, t1, -1
    bnez t1, walk
    li   a1, 33546240

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall

.data
.align 6
nodes: .space 262144
