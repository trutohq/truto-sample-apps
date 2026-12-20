// Sends edits one at a time; edits made while one is on its way merge into the next. So quick clicks can't overwrite each other.
export function makeSaver<T>() {
  let next: Partial<T> | null = null, last: Promise<unknown> = Promise.resolve();
  return {
    idle: () => last,
    // saved(result) runs only when nothing newer is waiting, so an old answer never undoes a newer click.
    push<R>(edit: Partial<T>, send: (e: Partial<T>) => Promise<R>, saved: (r: R) => void) {
      next = { ...next, ...edit } as Partial<T>;
      const p = last.then(async () => {
        const e = next;
        if (!e) return;
        next = null;
        const r = await send(e);
        if (!next) saved(r);
      });
      last = p.catch(() => {});
      return p;
    },
  };
}
