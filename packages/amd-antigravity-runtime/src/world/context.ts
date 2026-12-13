import type { PluginContext, PluginSettingsSchema, PluginStorage } from "@bettergravity/plugin-api";
import type { PluginRecord } from "../protocol.js";
import { SETTING_PREFIX } from "../protocol.js";
import { createAccountTools } from "./account.js";
import { createBrowserTools } from "./browser.js";
import { createDomUtilities } from "./dom.js";
import { createGeminiTools } from "./gemini.js";
import { desugarHas } from "./has.js";
import { createNetworkTools } from "./hooks/net.js";
import { createPatcher } from "./hooks/patcher.js";
import { createReactTools } from "./hooks/react.js";
import { createOverlayTools } from "./overlay.js";
import { createPresenceTools } from "./presence.js";
import { createPetTools } from "./pets.js";
import { createSwarmTools } from "./swarm.js";
import { createTelemetryTools } from "./telemetry.js";
import { createUiTools } from "./ui/index.js";

export const PLUGIN_STYLE_ATTRIBUTE = "data-bettergravity-plugin-style";

export { SETTING_PREFIX };

export interface ContextDependencies {
  /** Values loaded before the plugin started, so reads can stay synchronous. */
  readonly initialStorage: Readonly<Record<string, unknown>>;
  readonly persist: (pluginId: string, key: string, value: unknown) => void;
  readonly report: (message: string) => void;
}

export interface RegisteredPlugin {
  readonly record: PluginRecord;
  readonly context: PluginContext;
  schema: PluginSettingsSchema;
  readSetting(key: string): unknown;
  writeSetting(key: string, value: unknown): void;
  syncExternalStorage(bucket: Readonly<Record<string, unknown>>): void;
  dispose(): void;
}

function safeStringify(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

const describe = (parts: readonly unknown[]) =>
  parts.map((part) => (typeof part === "string" ? part : safeStringify(part))).join(" ");

/**
 * Builds the `plugin` value handed to a plugin's entry script, and holds on to
 * everything it creates so the plugin can be torn down when it is disabled.
 */
export function createPluginContext(record: PluginRecord, dependencies: ContextDependencies): RegisteredPlugin {
  const { initialStorage, persist, report } = dependencies;
  const values: Record<string, unknown> = { ...initialStorage };
  const cleanups: (() => void)[] = [];
  const settingsListeners = new Set<(key: string, value: unknown) => void>();
  const storageListeners = new Set<(key: string, value: unknown) => void>();

  const track = (cleanup: () => void) => void cleanups.push(cleanup);

  const emitStorageChange = (key: string, value: unknown): void => {
    for (const listener of storageListeners) {
      try {
        listener(key, value);
      } catch (error) {
        report(`${record.id}: a storage listener threw: ${safeStringify(error)}`);
      }
    }
  };

  const storage: PluginStorage = {
    get: (<Value>(key: string, fallback?: Value) => (key in values ? (values[key] as Value) : fallback)) as PluginStorage["get"],
    set: (key, value) => {
      values[key] = value;
      persist(record.id, key, value);
      emitStorageChange(key, value);
    },
    delete: (key) => {
      delete values[key];
      persist(record.id, key, undefined);
      emitStorageChange(key, undefined);
    },
    keys: () => Object.keys(values).filter((key) => !key.startsWith(SETTING_PREFIX)),
    onChange: (listener) => {
      storageListeners.add(listener);
      return () => storageListeners.delete(listener);
    }
  };

  const writeSetting = (key: string, value: unknown): void => {
    values[`${SETTING_PREFIX}${key}`] = value;
    persist(record.id, `${SETTING_PREFIX}${key}`, value);
    for (const listener of settingsListeners) {
      try {
        listener(key, value);
      } catch (error) {
        report(`${record.id}: a settings listener threw: ${safeStringify(error)}`);
      }
    }
  };

  const syncExternalStorage = (bucket: Readonly<Record<string, unknown>>): void => {
    const allKeys = new Set([...Object.keys(values), ...Object.keys(bucket)]);
    for (const key of allKeys) {
      const prev = values[key];
      const next = bucket[key];
      const same = prev === next || (prev !== undefined && next !== undefined && safeStringify(prev) === safeStringify(next));
      if (same) continue;
      if (next === undefined) delete values[key];
      else values[key] = next;
      if (key.startsWith(SETTING_PREFIX)) {
        const settingKey = key.slice(SETTING_PREFIX.length);
        for (const listener of settingsListeners) {
          try {
            listener(settingKey, next);
          } catch (error) {
            report(`${record.id}: a settings listener threw: ${safeStringify(error)}`);
          }
        }
      }
      emitStorageChange(key, next);
    }
  };

  const registered: RegisteredPlugin = {
    record,
    schema: {},
    readSetting: (key) => {
      const stored = values[`${SETTING_PREFIX}${key}`];
      if (stored !== undefined) return stored;
      // Action and note rows store nothing, so they have no default to fall
      // back on either.
      const declared = registered.schema[key];
      return declared !== undefined && "default" in declared ? declared.default : undefined;
    },
    writeSetting,
    syncExternalStorage,
    context: {
      manifest: {
        id: record.id,
        name: record.name,
        description: record.description,
        version: record.version,
        author: record.author
      },
      log: {
        info: (...parts) => report(`${record.id}: ${describe(parts)}`),
        warn: (...parts) => report(`${record.id} [warn]: ${describe(parts)}`),
        error: (...parts) => report(`${record.id} [error]: ${describe(parts)}`)
      },
      storage,
      settings: {
        define: (schema) => {
          registered.schema = schema;
          // A live view rather than a snapshot, so a plugin holding the accessor
          // always sees what the settings panel most recently wrote.
          const accessor: Record<string, unknown> = {};
          for (const key of Object.keys(schema)) {
            Object.defineProperty(accessor, key, {
              enumerable: true,
              get: () => registered.readSetting(key),
              set: (value: unknown) => writeSetting(key, value)
            });
          }
          return accessor as never;
        },
        get: <Value = unknown>(key: string) => registered.readSetting(key) as Value,
        set: writeSetting,
        onChange: (listener) => {
          settingsListeners.add(listener);
          return () => settingsListeners.delete(listener);
        }
      },
      styles: {
        add: (css) => {
          // `:has()` is priced per style invalidation across the whole document,
          // so a handful of rules using it slow down every class change the app
          // makes. `desugarHas` swaps each one for an attribute it maintains
          // itself, at the same specificity, which is invisible in the result
          // but takes the cost to zero. See world/has.ts.
          const desugared = desugarHas(css);
          const style = document.createElement("style");
          style.setAttribute(PLUGIN_STYLE_ATTRIBUTE, record.id);
          style.textContent = desugared.css;
          // Plugins now start before the document is parsed, so head may not
          // exist yet.
          const attach = () => (document.head ?? document.documentElement)?.appendChild(style);
          if (document.head ?? document.documentElement) attach();
          else document.addEventListener("DOMContentLoaded", attach, { once: true });
          const remove = () => {
            style.remove();
            desugared.release();
          };
          track(remove);
          return remove;
        }
      },
      dom: createDomUtilities(track),
      patcher: createPatcher(track),
      react: createReactTools(),
      net: createNetworkTools(track),
      ui: createUiTools(record.id, track),
      presence: createPresenceTools(track),
      gemini: createGeminiTools(track),
      account: createAccountTools(),
      overlay: createOverlayTools(record.id, track),
      pets: createPetTools(record.id, track),
      browser: createBrowserTools(record.id, track),
      telemetry: createTelemetryTools(track),
      swarm: createSwarmTools(),
      onDispose: track
    } as PluginContext,
    dispose: () => {
      while (cleanups.length > 0) {
        try {
          cleanups.pop()?.();
        } catch (error) {
          report(`${record.id}: cleanup threw: ${safeStringify(error)}`);
        }
      }
      settingsListeners.clear();
      storageListeners.clear();
      for (const style of document.querySelectorAll(`style[${PLUGIN_STYLE_ATTRIBUTE}="${CSS.escape(record.id)}"]`)) {
        style.remove();
      }
    }
  };

  return registered;
}
