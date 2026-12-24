# Binary search: each probe goes left or right with about equal chance.
# table[i] = 2i + 1 for 1024 entries, so a random key from 0 to 2047 is present exactly when it is odd.
# The answer is the number of lookups that got this wrong, which must be 0.
.text
    la   s1, table
    li   s2, 1024
    li   t0, 0
fill:
    slli t1, t0, 1
    addi t1, t1, 1
    slli t2, t0, 2
    add  t2, t2, s1
    sw   t1, 0(t2)
    addi t0, t0, 1
    blt  t0, s2, fill

    li   s0, 88172645
    li   s3, 2000            # lookups
    li   a0, 0
lookup:
    slli t0, s0, 13          # xorshift32
    xor  s0, s0, t0
    srli t0, s0, 17
    xor  s0, s0, t0
    slli t0, s0, 5
    xor  s0, s0, t0
    andi s4, s0, 2047        # key
    li   t1, 0               # low
    mv   t2, s2              # high, exclusive
    li   s5, 0               # found
probe:
    bgeu t1, t2, done
    add  t3, t1, t2
    srli t3, t3, 1
    slli t4, t3, 2
    add  t4, t4, s1
    lw   t4, 0(t4)
    beq  t4, s4, hit
    blt  t4, s4, go_right
    mv   t2, t3
    j    probe
go_right:
    addi t1, t3, 1
    j    probe
hit:
    li   s5, 1
done:
    andi t0, s4, 1
    beq  t0, s5, correct
    addi a0, a0, 1
correct:
    addi s3, s3, -1
    bnez s3, lookup
    li   a1, 0

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall

.data
table: .space 4096
