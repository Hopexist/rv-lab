const PAGE_BITS = 16
const PAGE_SIZE = 1 << PAGE_BITS
const OFFSET = PAGE_SIZE - 1

/** Sparse 4 GiB little-endian memory. Unwritten bytes read as 0; misaligned accesses work. */
export class Memory {
  private readonly pages = new Array<Uint8Array | undefined>(1 << (32 - PAGE_BITS))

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
    const page = (this.pages[index] ??= new Uint8Array(PAGE_SIZE))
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

  write(addr: number, bytes: Uint8Array): void {
    for (let i = 0; i < bytes.length; i++) this.store8(addr + i, bytes[i] as number)
  }
}
