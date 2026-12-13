import fs from "node:fs";
import type { PluginStorageSnapshot } from "../protocol.js";
import { logger } from "./logger.js";

const FLUSH_DELAY_MS = 250;

/**
 * Per-plugin key/value storage in a single JSON file. Writes are debounced
 * because plugins tend to persist on every interaction, and a plugin losing
 * the last quarter second of state is preferable to hammering the disk.
 */
export class PluginStorageStore {
  private data: Record<string, Record<string, unknown>> = {};
  private dirty = new Map<string, Map<string, unknown>>();
  private forgotten = new Set<string>();
  private flushTimer: NodeJS.Timeout | undefined;
  private lastWriteAt = 0;

  constructor(private readonly file: string) {
    this.data = this.load();
  }

  snapshot(): PluginStorageSnapshot {
    return this.data;
  }

  namespace(pluginId: string): Readonly<Record<string, unknown>> {
    return this.data[pluginId] ?? {};
  }

  write(pluginId: string, key: string, value: unknown): void {
    if (typeof pluginId !== "string" || typeof key !== "string") return;
    const bucket = (this.data[pluginId] ??= {});
    if (value === undefined) delete bucket[key];
    else bucket[key] = value;

    let changes = this.dirty.get(pluginId);
    if (!changes) {
      changes = new Map();
      this.dirty.set(pluginId, changes);
    }
    changes.set(key, value);
    this.forgotten.delete(pluginId);
    this.scheduleFlush();
  }

  /** Forgets everything a plugin stored, used when a plugin is removed. */
  forget(pluginId: string): void {
    if (!(pluginId in this.data)) return;
    delete this.data[pluginId];
    this.dirty.delete(pluginId);
    this.forgotten.add(pluginId);
    this.scheduleFlush();
  }

  flush(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }
    if (this.dirty.size === 0 && this.forgotten.size === 0) return;
    try {
      const disk = this.load();
      for (const id of this.forgotten) delete disk[id];
      for (const [id, changes] of this.dirty) {
        const merged = disk[id] && typeof disk[id] === "object" && !Array.isArray(disk[id]) ? { ...disk[id] } : {};
        for (const [k, v] of changes) {
          if (v === undefined) delete merged[k];
          else merged[k] = v;
        }
        disk[id] = merged;
      }
      this.data = disk;
      this.dirty.clear();
      this.forgotten.clear();
      this.lastWriteAt = Date.now();
      const text = `${JSON.stringify(this.data, null, 2)}\n`;
      const tmp = `${this.file}.amd.tmp`;
      try {
        fs.writeFileSync(tmp, text);
        fs.renameSync(tmp, this.file);
      } catch {
        fs.writeFileSync(this.file, text);
      }
    } catch (error) {
      logger.error("Could not persist plugin storage.", error);
    }
  }

  reloadFromDisk(): boolean {
    if (Date.now() - this.lastWriteAt < 400) return false;
    const disk = this.load();
    for (const id of this.forgotten) delete disk[id];
    for (const [id, changes] of this.dirty) {
      const merged = disk[id] && typeof disk[id] === "object" && !Array.isArray(disk[id]) ? { ...disk[id] } : {};
      for (const [k, v] of changes) {
        if (v === undefined) delete merged[k];
        else merged[k] = v;
      }
      disk[id] = merged;
    }
    if (JSON.stringify(this.data) === JSON.stringify(disk)) return false;
    this.data = disk;
    return true;
  }

  private scheduleFlush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.flush(), FLUSH_DELAY_MS);
  }

  private load(): Record<string, Record<string, unknown>> {
    try {
      if (!fs.existsSync(this.file)) return {};
      const raw = fs.readFileSync(this.file, "utf8");
      if (!raw.trim()) return {};
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      const result: Record<string, Record<string, unknown>> = {};
      for (const [pluginId, bucket] of Object.entries(parsed as Record<string, unknown>)) {
        if (bucket && typeof bucket === "object" && !Array.isArray(bucket)) {
          result[pluginId] = { ...(bucket as Record<string, unknown>) };
        }
      }
      return result;
    } catch {
      return {};
    }
  }
}
