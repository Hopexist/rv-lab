const PAGE_BITS = 16
const PAGE_SIZE = 1 << PAGE_BITS
const OFFSET = PAGE_SIZE - 1

/** Sparse 4 GiB little-endian memory. Unwritten bytes read as 0; misaligned accesses work. */
export class Memory {
  private readonly pages = new Array<Uint8Array | undefined>(1 << (32 - PAGE_BITS))
  /** Indexes of the pages that exist. */
  private readonly used: number[] = []

  load8(addr: number): number {
    const page = this.pages[addr >>> PAGE_BITS]
    return page ? (page[addr & OFFSET] as number) : 0
  }

  /** Zero-extended. */
  load16(addr: number): number {
    return this.load8(addr) | (this.load8(addr + 1) << 8)
  }

  load32(addr: number): number {
    return this.load16(addr) | (this.load16(addr + 2) << 16)
  }

  store8(addr: number, value: number): void {
    const index = addr >>> PAGE_BITS
    let page = this.pages[index]
    if (!page) {
      page = this.pages[index] = new Uint8Array(PAGE_SIZE)
      this.used.push(index)
    }
    page[addr & OFFSET] = value
  }

  store16(addr: number, value: number): void {
    this.store8(addr, value)
    this.store8(addr + 1, value >> 8)
  }

  store32(addr: number, value: number): void {
    this.store16(addr, value)
    this.store16(addr + 2, value >> 16)
  }

  /** Address of the lowest word where the two memories differ, for comparing final states. */
  firstDifference(other: Memory): number | undefined {
    const words = (page: Uint8Array | undefined) => new Uint32Array(page?.buffer ?? new ArrayBuffer(PAGE_SIZE))
    for (const index of [...new Set([...this.used, ...other.used])].sort((x, y) => x - y)) {
      const a = words(this.pages[index])
      const b = words(other.pages[index])
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return index * PAGE_SIZE + i * 4
    }
    return undefined
  }

  write(addr: number, bytes: Uint8Array): void {
    for (let i = 0; i < bytes.length; i++) this.store8(addr + i, bytes[i] as number)
  }
}
