# Quicksort, random input: the comparisons depend on the data, so they are close to coin flips.
# Checks itself: the output must be in order and have the same sum as the input.
.text
    la   sp, stack_top
    la   s1, array
    li   s2, 1500
    li   s0, 2463534242
    li   s3, 0               # sum of the input
    li   t1, 0
fill:
    slli t0, s0, 13          # xorshift32
    xor  s0, s0, t0
    srli t0, s0, 17
    xor  s0, s0, t0
    slli t0, s0, 5
    xor  s0, s0, t0
    srai t3, s0, 8
    slli t2, t1, 2
    add  t2, t2, s1
    sw   t3, 0(t2)
    add  s3, s3, t3
    addi t1, t1, 1
    blt  t1, s2, fill

    mv   a0, s1
    slli t0, s2, 2
    add  a1, s1, t0
    addi a1, a1, -4
    call sort

    li   a0, 0               # number of problems found
    mv   t0, s1
    lw   t2, 0(t0)
    sub  s3, s3, t2
    addi t1, s2, -1
verify:
    lw   t3, 4(t0)
    sub  s3, s3, t3
    bge  t3, t2, in_order
    addi a0, a0, 1
in_order:
    mv   t2, t3
    addi t0, t0, 4
    addi t1, t1, -1
    bnez t1, verify
    snez s3, s3
    add  a0, a0, s3
    li   a1, 0
    j    check

# sort(a0 = first, a1 = last), both addresses. Hoare partition around the middle element.
sort:
    bgeu a0, a1, sorted
    addi sp, sp, -16
    sw   ra, 0(sp)
    sw   s4, 4(sp)
    sw   s5, 8(sp)
    sub  t0, a1, a0
    srli t0, t0, 3
    slli t0, t0, 2
    add  t0, t0, a0
    lw   t0, 0(t0)           # pivot
    mv   t1, a0              # left
    mv   t2, a1              # right
partition:
    lw   t3, 0(t1)
    bge  t3, t0, left_stops
    addi t1, t1, 4
    j    partition
left_stops:
    lw   t4, 0(t2)
    ble  t4, t0, right_stops
    addi t2, t2, -4
    j    left_stops
right_stops:
    bgtu t1, t2, split
    sw   t4, 0(t1)
    sw   t3, 0(t2)
    addi t1, t1, 4
    addi t2, t2, -4
    bleu t1, t2, partition
split:
    mv   s4, t1
    mv   s5, a1
    mv   a1, t2
    call sort
    mv   a0, s4
    mv   a1, s5
    call sort
    lw   ra, 0(sp)
    lw   s4, 4(sp)
    lw   s5, 8(sp)
    addi sp, sp, 16
sorted:
    ret

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall

.data
array: .space 6000
.space 65536
stack_top:
