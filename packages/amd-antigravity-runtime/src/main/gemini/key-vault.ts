/**
 * DPAPI-backed KeyVault (`electron.safeStorage`) for Multi-Provider AI API keys.
 *
 * Security invariants:
 * - Raw API keys travel one-way only (renderer -> main via IPC).
 * - Persisted at `%APPDATA%\BetterGravity\gemini\key-vault.json` with `enc:v1:<base64>`
 *   when OS DPAPI encryption is available (falls back to `plain:v1:<base64>` with an
 *   explicit `encrypted: false` warning flag if `safeStorage.isEncryptionAvailable()` is false).
 * - Renderer only ever receives `{ hasKey, last4, updatedAt, encrypted }` metadata.
 * - Legacy plaintext keys from `storage.json` are migrated atomically and only cleared
 *   from legacy storage AFTER the vault file is successfully persisted.
 */

import fs from "node:fs";
import path from "node:path";

export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export interface StoredKeyMeta {
  readonly hasKey: boolean;
  readonly last4: string;
  readonly updatedAt: number;
  readonly encrypted: boolean;
}

interface VaultDiskEntry {
  readonly secret: string;
  readonly last4: string;
  readonly updatedAt: number;
  readonly encrypted: boolean;
}

interface VaultDiskFile {
  readonly schemaVersion: 1;
  readonly entries: Record<string, VaultDiskEntry>;
}

const ENC_PREFIX = "enc:v1:";
const PLAIN_PREFIX = "plain:v1:";

function resolveDefaultSafeStorage(): SafeStorageLike | undefined {
  try {
    // Dynamic require avoids hard crashes in plain Node test environments without Electron.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require("electron") as { safeStorage?: SafeStorageLike } | undefined;
    if (electron?.safeStorage && typeof electron.safeStorage.isEncryptionAvailable === "function") {
      return electron.safeStorage;
    }
  } catch {
    // Running outside Electron (e.g. unit tests)
  }
  return undefined;
}

function computeLast4(raw: string): string {
  const clean = raw.trim();
  if (clean.length <= 4) return clean;
  return clean.slice(-4);
}

export class KeyVault {
  private readonly file: string;
  private readonly entries = new Map<string, VaultDiskEntry>();
  private readonly safeStorage: SafeStorageLike | undefined;

  constructor(directory: string, safeStorage?: SafeStorageLike) {
    this.file = path.join(directory, "key-vault.json");
    this.safeStorage = safeStorage ?? resolveDefaultSafeStorage();
    this.loadFromDisk();
  }

  isEncryptionAvailable(): boolean {
    try {
      return this.safeStorage?.isEncryptionAvailable() === true;
    } catch {
      return false;
    }
  }

  /** Sets or clears a key. Throws if persistence fails so callers never drop legacy keys prematurely. */
  setKey(instanceId: string, rawKey: string): StoredKeyMeta {
    const id = instanceId.trim();
    const clean = rawKey.trim();
    if (!id) {
      return { hasKey: false, last4: "", updatedAt: 0, encrypted: this.isEncryptionAvailable() };
    }
    if (!clean) {
      this.entries.delete(id);
      this.persistToDisk();
      return { hasKey: false, last4: "", updatedAt: 0, encrypted: this.isEncryptionAvailable() };
    }

    let secret: string;
    let encrypted = false;
    if (this.isEncryptionAvailable() && this.safeStorage) {
      const buf = this.safeStorage.encryptString(clean);
      secret = `${ENC_PREFIX}${buf.toString("base64")}`;
      encrypted = true;
    } else {
      secret = `${PLAIN_PREFIX}${Buffer.from(clean, "utf8").toString("base64")}`;
      encrypted = false;
    }

    const entry: VaultDiskEntry = {
      secret,
      last4: computeLast4(clean),
      updatedAt: Date.now(),
      encrypted
    };
    this.entries.set(id, entry);
    this.persistToDisk();
    return {
      hasKey: true,
      last4: entry.last4,
      updatedAt: entry.updatedAt,
      encrypted: entry.encrypted
    };
  }

  deleteKey(instanceId: string): boolean {
    const existed = this.entries.delete(instanceId.trim());
    if (existed) this.persistToDisk();
    return existed;
  }

  getKey(instanceId: string): string {
    const entry = this.entries.get(instanceId.trim());
    if (!entry || !entry.secret) return "";
    try {
      if (entry.secret.startsWith(ENC_PREFIX)) {
        if (!this.safeStorage || !this.isEncryptionAvailable()) return "";
        const buf = Buffer.from(entry.secret.slice(ENC_PREFIX.length), "base64");
        return this.safeStorage.decryptString(buf).trim();
      }
      if (entry.secret.startsWith(PLAIN_PREFIX)) {
        return Buffer.from(entry.secret.slice(PLAIN_PREFIX.length), "base64").toString("utf8").trim();
      }
      return entry.secret.trim();
    } catch {
      return "";
    }
  }

  getMeta(instanceId: string): StoredKeyMeta {
    const entry = this.entries.get(instanceId.trim());
    if (!entry || !entry.secret) {
      return { hasKey: false, last4: "", updatedAt: 0, encrypted: this.isEncryptionAvailable() };
    }
    return {
      hasKey: true,
      last4: entry.last4,
      updatedAt: entry.updatedAt,
      encrypted: entry.encrypted
    };
  }

  listMeta(): Record<string, StoredKeyMeta> {
    const out: Record<string, StoredKeyMeta> = {};
    for (const [id, entry] of this.entries.entries()) {
      out[id] = {
        hasKey: Boolean(entry.secret),
        last4: entry.last4,
        updatedAt: entry.updatedAt,
        encrypted: entry.encrypted
      };
    }
    return out;
  }

  /**
   * Migrates legacy plaintext keys into the vault without overwriting any key
   * already present in the vault. Returns the list of instanceIds newly stored.
   */
  migratePlaintextKeys(pairs: ReadonlyArray<{ readonly instanceId: string; readonly rawKey: string }>): readonly string[] {
    const migrated: string[] = [];
    for (const pair of pairs) {
      const id = pair.instanceId.trim();
      const raw = pair.rawKey.trim();
      if (!id || !raw) continue;
      if (this.entries.has(id) && this.getKey(id) !== "") continue;
      this.setKey(id, raw);
      migrated.push(id);
    }
    return migrated;
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.file)) return;
      const raw = fs.readFileSync(this.file, "utf8");
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw) as Partial<VaultDiskFile>;
      if (!parsed || typeof parsed !== "object" || !parsed.entries || typeof parsed.entries !== "object") return;
      for (const [id, entry] of Object.entries(parsed.entries)) {
        if (!entry || typeof entry !== "object" || typeof entry.secret !== "string" || !entry.secret) continue;
        this.entries.set(id, {
          secret: entry.secret,
          last4: typeof entry.last4 === "string" ? entry.last4 : "",
          updatedAt: typeof entry.updatedAt === "number" ? entry.updatedAt : 0,
          encrypted: entry.encrypted === true
        });
      }
    } catch {
      // Corrupt or unreadable vault starts empty without crashing runtime launch
    }
  }

  private persistToDisk(): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const entriesObj: Record<string, VaultDiskEntry> = {};
    for (const [id, entry] of this.entries.entries()) {
      entriesObj[id] = entry;
    }
    const payload: VaultDiskFile = {
      schemaVersion: 1,
      entries: entriesObj
    };
    const text = `${JSON.stringify(payload, null, 2)}\n`;
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, text, { encoding: "utf8", mode: 0o600 });
    try {
      fs.renameSync(tmp, this.file);
    } catch {
      fs.writeFileSync(this.file, text, { encoding: "utf8", mode: 0o600 });
      try {
        fs.unlinkSync(tmp);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}
