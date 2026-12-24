/** The benchmark kernels, plus a short example to start with. */
const kernels = import.meta.glob<string>('../../bench/programs/*.s', { query: '?raw', import: 'default', eager: true })

const example = `# Adds up the numbers in a list that are 10 or more.
# Run it, then click a crossed-out row to see why it was thrown away.
.text
    la   s0, numbers
    li   s1, 8              # how many are left
    li   a0, 0              # sum
next:
    lw   t0, 0(s0)
    slti t1, t0, 10         # needs t0 straight away: a load-use stall
    bnez t1, skip           # depends on the data, so it is hard to predict
    add  a0, a0, t0
skip:
    addi s0, s0, 4
    addi s1, s1, -1
    bnez s1, next           # taken 7 times, then not

    addi a0, a0, -100       # the sum should be 100, so this gives exit code 0
    li   a7, 93
    ecall

.data
numbers: .word 40, 3, 25, 7, 12, 1, 23, 9
`

export const EXAMPLE = 'example'

export const PROGRAMS: ReadonlyMap<string, string> = new Map([
  [EXAMPLE, example],
  ...Object.entries(kernels).map(([path, source]) => [path.replace(/^.*\/|\.s$/g, ''), source] as const),
])
