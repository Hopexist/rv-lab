# Recursive Fibonacci: thousands of calls and returns, which a return address stack predicts.
# The answer is fib(18) = 2584.
.text
    la   sp, stack_top
    li   a0, 18
    call fib
    li   a1, 2584
    j    check
fib:
    li   t0, 2
    blt  a0, t0, base
    addi sp, sp, -12
    sw   ra, 0(sp)
    sw   s0, 4(sp)
    sw   a0, 8(sp)
    addi a0, a0, -1
    call fib
    mv   s0, a0
    lw   a0, 8(sp)
    addi a0, a0, -2
    call fib
    add  a0, a0, s0
    lw   ra, 0(sp)
    lw   s0, 4(sp)
    addi sp, sp, 12
base:
    ret

# Exit code 0 means the answer was right.
check:
    sub  a0, a0, a1
    snez a0, a0
    li   a7, 93
    ecall

.data
.space 1024
stack_top:
