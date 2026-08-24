import fs from "node:fs";
import path from "node:path";
import type { Store, Collection } from "../contracts.ts";

interface StoredDoc { id: string }

/**
 * Local-first JSON storage driver. One file per collection under dataDir.
 * Implements the generic Store contract — swap for Postgres/SQLite later
 * without touching engine/learning/api code.
 */
export class JsonStore implements Store {
  private dir: string;
  private cache = new Map<string, StoredDoc[]>();
  private loaded = new Set<string>();
  private dirty = new Set<string>();
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(dir: string) { this.dir = dir; }

  async init(): Promise<void> {
    fs.mkdirSync(this.dir, { recursive: true });
  }

  collection<T extends StoredDoc>(name: string): Collection<T> {
    const self = this;
    const file = path.join(this.dir, `${name}.json`);

    const load = (): T[] => {
      if (!self.loaded.has(name)) {
        try {
          const raw = fs.readFileSync(file, "utf8");
          self.cache.set(name, JSON.parse(raw));
        } catch {
          self.cache.set(name, []);
        }
        self.loaded.add(name);
      }
      return self.cache.get(name) as T[];
    };

    const scheduleFlush = (delay = 250): void => {
      self.dirty.add(name);
      const t = self.timers.get(name);
      if (t) clearTimeout(t);
      self.timers.set(name, setTimeout(() => { void self.flushCollection(name); }, delay));
    };

    return {
      async list(predicate?: (x: T) => boolean): Promise<T[]> {
        const all = load();
        return predicate ? all.filter(predicate) : [...all];
      },
      async get(id: string): Promise<T | undefined> {
        return load().find((x) => x.id === id);
      },
      async put(doc: T): Promise<void> {
        const all = load();
        const i = all.findIndex((x) => x.id === doc.id);
        if (i >= 0) all[i] = doc; else all.push(doc);
        scheduleFlush();
      },
      async putMany(docs: T[]): Promise<void> {
        const all = load();
        for (const doc of docs) {
          const i = all.findIndex((x) => x.id === doc.id);
          if (i >= 0) all[i] = doc; else all.push(doc);
        }
        scheduleFlush();
      },
      async delete(id: string): Promise<boolean> {
        const all = load();
        const i = all.findIndex((x) => x.id === id);
        if (i < 0) return false;
        all.splice(i, 1);
        scheduleFlush();
        return true;
      },
      async count(predicate?: (x: T) => boolean): Promise<number> {
        const all = load();
        return predicate ? all.filter(predicate).length : all.length;
      },
    };
  }

  async flushCollection(name: string): Promise<void> {
    if (!this.dirty.has(name)) return;
    const file = path.join(this.dir, `${name}.json`);
    const tmp = file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.cache.get(name) ?? []));
    fs.renameSync(tmp, file);
    this.dirty.delete(name);
  }

  async flush(): Promise<void> {
    for (const name of [...this.dirty]) await this.flushCollection(name);
  }

  /** Synchronous shutdown: cancel pending debounces, persist dirty collections. */
  close(): void {
    for (const t of [...this.timers.values()]) clearTimeout(t);
    this.timers.clear();
    for (const name of [...this.dirty]) {
      try {
        const file = path.join(this.dir, `${name}.json`);
        const tmp = file + ".tmp";
        fs.writeFileSync(tmp, JSON.stringify(this.cache.get(name) ?? []));
        fs.renameSync(tmp, file);
      } catch {
        /* storage dir removed during teardown */
      }
      this.dirty.delete(name);
    }
  }
}
