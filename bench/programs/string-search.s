# String search: looks for a 4-letter word at every position of a random text over 4 letters.
# The first comparison usually fails, but often enough does not.
# The text is 8000 letters. The answer is the number of matches.
.text
    la   s1, text
    li   s2, 8000
    li   s0, 88172645
    mv   t1, s1
    mv   t2, s2
fill:
    slli t0, s0, 13          # xorshift32
    xor  s0, s0, t0
    srli t0, s0, 17
    xor  s0, s0, t0
    slli t0, s0, 5
    xor  s0, s0, t0
    srli t0, s0, 9
    andi t0, t0, 3
    sb   t0, 0(t1)
    addi t1, t1, 1
    addi t2, t2, -1
    bnez t2, fill

    li   a0, 0
    addi s2, s2, -3          # positions to try
    la   s3, word
position:
    mv   t0, s1
    mv   t1, s3
    li   t2, 4
compare:
    lbu  t3, 0(t0)
    lbu  t4, 0(t1)
    bne  t3, t4, mismatch
    addi t0, t0, 1
    addi t1, t1, 1
    addi t2, t2, -1
    bnez t2, compare
    addi a0, a0, 1
mismatch:
    addi s1, s1, 1
    addi s2, s2, -1
    bnez s2, position
    li   a1, 23

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall

.data
word: .byte 1, 2, 1, 3
text: .space 8000
