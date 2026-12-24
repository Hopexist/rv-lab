/**
 * Deep copy that keeps classes, shared references and typed-array views intact, which structuredClone
 * does not. `shared` objects are not copied. Private `#fields` and closures over state are not supported;
 * the simulator has neither.
 */
export function deepClone<T>(value: T, shared: readonly object[] = []): T {
  const copies = new Map<object, object>(shared.map((o) => [o, o]))

  const copy = (x: unknown): unknown => {
    if (typeof x !== 'object' || x === null) return x
    const known = copies.get(x)
    if (known) return known
    const remember = <O extends object>(y: O): O => {
      copies.set(x, y)
      return y
    }
    if (x instanceof ArrayBuffer) return remember(x.slice(0))
    if (ArrayBuffer.isView(x)) {
      const view = x as Uint8Array
      const View = view.constructor as new (buffer: unknown, offset: number, length: number) => Uint8Array
      return remember(new View(copy(view.buffer), view.byteOffset, view.length))
    }
    if (x instanceof Map) {
      const y = remember(new Map())
      for (const [k, v] of x) y.set(copy(k), copy(v))
      return y
    }
    if (x instanceof Set) {
      const y = remember(new Set())
      for (const v of x) y.add(copy(v))
      return y
    }
    const y = remember((Array.isArray(x) ? new Array(x.length) : Object.create(Object.getPrototypeOf(x))) as Record<string, unknown>)
    for (const key of Object.keys(x)) y[key] = copy((x as Record<string, unknown>)[key])
    return y
  }
  return copy(value) as T
}
