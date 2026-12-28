/** Tarayıcı demosunda `node:events`: sunucunun kullandığı kadar EventEmitter */
type Listener = (...args: never[]) => void;
/** `once`ın sarmalı: `listeners` asıl dinleyiciyi verir, `rawListeners` sarmalı */
type Sarmal = Listener & { listener?: Listener };

export class EventEmitter {
  private kayitli = new Map<string | symbol, Sarmal[]>();

  on(name: string | symbol, fn: Listener): this {
    this.kayitli.set(name, [...(this.kayitli.get(name) ?? []), fn]);
    return this;
  }

  addListener(name: string | symbol, fn: Listener): this {
    return this.on(name, fn);
  }

  once(name: string | symbol, fn: Listener): this {
    const wrapped = ((...args: never[]) => {
      this.off(name, wrapped);
      fn(...args);
    }) as Sarmal;
    wrapped.listener = fn;
    return this.on(name, wrapped);
  }

  off(name: string | symbol, fn: Listener): this {
    const list = this.kayitli.get(name);
    if (!list) return this;
    const i = list.findLastIndex((x) => x === fn || x.listener === fn);
    if (i >= 0) this.kayitli.set(name, [...list.slice(0, i), ...list.slice(i + 1)]);
    return this;
  }

  removeListener(name: string | symbol, fn: Listener): this {
    return this.off(name, fn);
  }

  removeAllListeners(name?: string | symbol): this {
    if (name === undefined) this.kayitli.clear();
    else this.kayitli.delete(name);
    return this;
  }

  emit(name: string | symbol, ...args: unknown[]): boolean {
    const list = this.kayitli.get(name);
    if (!list?.length) return false;
    for (const fn of list) (fn as (...a: unknown[]) => void)(...args);
    return true;
  }

  listeners(name: string | symbol): Listener[] {
    return (this.kayitli.get(name) ?? []).map((x) => x.listener ?? x);
  }

  rawListeners(name: string | symbol): Listener[] {
    return [...(this.kayitli.get(name) ?? [])];
  }

  listenerCount(name: string | symbol): number {
    return this.kayitli.get(name)?.length ?? 0;
  }

  setMaxListeners(_n: number): this {
    return this;
  }
}

export default { EventEmitter };
