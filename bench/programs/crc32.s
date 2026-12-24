# CRC-32, one bit at a time: the branch in the inner loop follows the data, the loop itself is regular.
# The message is 2000 bytes, byte i = (7 i + 3) mod 256. The answer is the standard CRC-32 of it.
.text
    li   a0, -1
    li   s1, 0xEDB88320
    li   s2, 2000
    li   s3, 3               # message byte
byte:
    andi t0, s3, 255
    xor  a0, a0, t0
    li   t1, 8
bit:
    andi t0, a0, 1
    srli a0, a0, 1
    beqz t0, no_xor
    xor  a0, a0, s1
no_xor:
    addi t1, t1, -1
    bnez t1, bit
    addi s3, s3, 7
    addi s2, s2, -1
    bnez s2, byte
    not  a0, a0
    li   a1, 2672107149

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall
