import fs from "node:fs";
import path from "node:path";
import { BrowserWindow, app, ipcMain, session, shell, webContents } from "electron";
import {
  CHANNEL,
  SETTING_PREFIX,
  type CatalogEntry,
  type ContentKind,
  type ContentResult,
  type DirectoryKey,
  type GeminiConfig,
  type GeminiStatus,
  type OverlayStatus,
  type OverlaySurface,
  type PresenceActivity,
  type PresenceStatus,
  type RuntimeContext,
  type RuntimeState,
  type SettingsPatch
} from "../protocol.js";
import { readAccountProfile } from "./account.js";
import { readGeminiPlugins, readPluginPatches, readPlugins, readThemes } from "./catalog.js";
import { importPlugin, importThemeFolder, importThemes, installThemeText, removeItem, revealItem } from "./content.js";
import { GeminiTranslator } from "./gemini/index.js";
import { fetchCatalog, installEntry, provisionBuiltinSync } from "./marketplace.js";
import { logger } from "./logger.js";
import { directoryFor, ensureDirectories, migrateLegacyContent, runtimePaths, type RuntimePaths } from "./paths.js";
import { applyPatch, getLastSelfSettingsPayload, readSettings, writeSettings } from "./settings.js";
import { attachPreload, disableSpellChecker, relaxContentSecurityPolicy, trustLoopbackCertificates } from "./session.js";
import { PluginStorageStore } from "./storage.js";
import { spawnGuardian } from "./guardian.js";
import { installSourceInterceptor } from "./intercept.js";
import {
  attachRendererBodyPreview,
  disposeHttpToolkitTap,
  initHttpToolkitTap,
  isHttpToolkitTapEnabled
} from "./http-toolkit-tap.js";
import { OverlayWindow } from "./overlay.js";
import { PresenceConnection } from "./presence.js";
import { PetLibrary } from "./pets.js";
import { ComputerUseService } from "./computer-use.js";
import { InBuiltBrowserService, registerBrowserChannels } from "./browser/index.js";
import { AmdTelemetryService } from "./telemetry.js";
import { AmdSwarmService } from "./swarm.js";
import { registerLangpackAndWallpaperChannels } from "./langpack-wallpaper.js";

const AMD_RUNTIME_VERSION = "2.0.0";
const WATCH_DEBOUNCE_MS = 80;

function readRawText(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function sendToAllRenderers(channel: string, ...args: unknown[]): void {
  const seen = new Set<number>();
  for (const wc of webContents.getAllWebContents()) {
    if (wc.isDestroyed()) continue;
    const type = wc.getType();
    if (type === "devtools") continue;
    seen.add(wc.id);
    try {
      wc.send(channel, ...args);
    } catch {
      // Ignore disposed or detached webContents.
    }
  }
  for (const window of BrowserWindow.getAllWindows()) {
    const contents = window.webContents;
    if (!contents.isDestroyed() && !seen.has(contents.id)) {
      try {
        contents.send(channel, ...args);
      } catch {
        // Ignore disposed webContents.
      }
    }
  }
}

function ensureEnabledBuiltinsProvisioned(paths: RuntimePaths, settings: ReturnType<typeof readSettings>): void {
  for (const pluginId of settings.plugins.enabled) {
    if (!pluginId) continue;
    if (!fs.existsSync(path.join(paths.plugins, pluginId, "plugin.json"))) {
      provisionBuiltinSync(paths, "plugin", pluginId);
    }
  }
  for (const themeId of settings.themes.enabled) {
    if (!themeId) continue;
    const cssName = themeId.toLowerCase().endsWith(".css") ? themeId : `${themeId}.css`;
    if (!fs.existsSync(path.join(paths.themes, themeId)) && !fs.existsSync(path.join(paths.themes, cssName))) {
      provisionBuiltinSync(paths, "theme", themeId);
    }
  }
}

function buildState(
  paths: RuntimePaths,
  context: RuntimeContext,
  pets: PetLibrary,
  overlay: OverlayWindow,
  computerUse?: ComputerUseService,
  browser?: InBuiltBrowserService
): RuntimeState {
  const settings = readSettings(paths.settings);
  ensureEnabledBuiltinsProvisioned(paths, settings);
  overlay.syncForSettings(settings);
  pets.sync(settings);
  computerUse?.sync(settings);
  browser?.sync(settings);
  const themes = readThemes(paths.themes, settings);
  const plugins = readPlugins(paths.plugins, settings);
  return {
    version: AMD_RUNTIME_VERSION,
    hostVersion: context.hostVersion,
    directories: { root: paths.root, themes: paths.themes, plugins: paths.plugins },
    settings,
    themes: themes.entries,
    plugins: plugins.entries,
    diagnostics: [...themes.diagnostics, ...plugins.diagnostics, ...(browser?.lastProblem ? [{ source: "in-built-browser", message: browser.lastProblem }] : [])]
  };
}

function broadcast(state: RuntimeState): void {
  sendToAllRenderers(CHANNEL.stateChanged, state);
}

function broadcastStorage(snapshot: unknown): void {
  sendToAllRenderers(CHANNEL.storageChanged, snapshot);
}

function watchForChanges(paths: RuntimePaths, onSettingsOrContent: () => void, onStorageChanged: () => void): void {
  let timer: NodeJS.Timeout | undefined;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(onSettingsOrContent, WATCH_DEBOUNCE_MS);
  };

  for (const directory of [paths.themes, paths.plugins]) {
    try {
      fs.watch(directory, { persistent: false, recursive: true }, schedule);
    } catch {
      try {
        fs.watch(directory, { persistent: false }, schedule);
        logger.info(`Watching ${directory} without recursion; edits inside a plugin folder need a restart.`);
      } catch (error) {
        logger.error(`Could not watch ${directory}. Live reload is unavailable for it.`, error);
      }
    }
  }

  const statStamp = (file: string): string => {
    try {
      const st = fs.statSync(file);
      return `${st.mtimeMs}:${st.size}`;
    } catch {
      return "";
    }
  };

  let lastSettingsStamp = statStamp(paths.settings);
  let lastStorageStamp = statStamp(paths.storage);
  let lastSettingsRaw = readRawText(paths.settings);
  let lastStorageRaw = readRawText(paths.storage);
  const checkFiles = () => {
    const nextSettingsStamp = statStamp(paths.settings);
    if (nextSettingsStamp !== lastSettingsStamp) {
      lastSettingsStamp = nextSettingsStamp;
      const curSettings = readRawText(paths.settings);
      if (curSettings && curSettings !== lastSettingsRaw) {
        lastSettingsRaw = curSettings;
        if (curSettings !== getLastSelfSettingsPayload()) {
          logger.info("AMD+ sync: detected external settings.json update; syncing immediately.");
          schedule();
        }
      }
    }
    const nextStorageStamp = statStamp(paths.storage);
    if (nextStorageStamp !== lastStorageStamp) {
      lastStorageStamp = nextStorageStamp;
      const curStorage = readRawText(paths.storage);
      if (curStorage && curStorage !== lastStorageRaw) {
        lastStorageRaw = curStorage;
        onStorageChanged();
      }
    }
  };

  let watching = false;
  try {
    fs.watch(paths.root, { persistent: false }, (_event, filename) => {
      const name = String(filename ?? "").toLowerCase();
      if (!name || name === "settings.json" || name === "storage.json" || name.endsWith(".tmp")) {
        setTimeout(checkFiles, 60);
      }
    });
    watching = true;
  } catch {
    // Polling fallback below guarantees sync even if fs.watch is unavailable.
  }

  // fs.watch delivers changes right away; the poll only backstops missed events.
  // Without a watcher, keep the original fast cadence.
  const poller = setInterval(checkFiles, watching ? 5000 : 1500);
  poller.unref?.();
}

function registerPresenceChannels(presence: PresenceConnection): void {
  const push = (status: PresenceStatus) => {
    sendToAllRenderers(CHANNEL.presenceStatus, status);
  };
  presence.onStatusChanged(push);

  ipcMain.handle(CHANNEL.presenceOpen, (_event, clientId: string) => presence.open(clientId));
  ipcMain.handle(CHANNEL.presenceUpdate, (_event, activity: PresenceActivity | undefined) =>
    presence.update(activity ?? undefined)
  );
  ipcMain.handle(CHANNEL.presenceClose, () => presence.close());
}

/**
 * The overlay is a single window shared by every plugin, so which one owns it is
 * checked on the way in: a plugin can only close or draw into an overlay it
 * opened itself, and cannot take over one already on screen.
 */
function registerOverlayChannels(overlay: OverlayWindow): void {
  overlay.onStatusChanged((status: OverlayStatus) => {
    sendToAllRenderers(CHANNEL.overlayStatus, status);
  });

  ipcMain.handle(CHANNEL.overlayOpen, (event, owner: string, surface: OverlaySurface) =>
    overlay.open(event.sender, String(owner ?? ""), surface)
  );
  ipcMain.handle(CHANNEL.overlayClose, (_event, owner: string) => {
    if (!overlay.ownedBy(String(owner ?? ""))) return overlay.status();
    return overlay.close();
  });
  ipcMain.on(CHANNEL.overlayInteractive, (event, interactive: boolean) => {
    if (overlay.isOverlay(event.sender)) overlay.setInteractive(interactive === true);
  });
  ipcMain.on(CHANNEL.overlayFocusable, (event, focusable: boolean) => {
    if (overlay.isOverlay(event.sender)) overlay.setFocusable(focusable === true);
  });
  ipcMain.on(CHANNEL.overlaySend, (event, message: unknown) => {
    // Direction is taken from the sender rather than the payload, so neither
    // side can address the other's listeners by claiming to be it.
    if (overlay.isOverlay(event.sender)) overlay.toPage(message);
    else overlay.toOverlay(message);
  });
  ipcMain.on(CHANNEL.overlayAttached, (event) => {
    if (overlay.isOverlay(event.sender)) overlay.attached(event.sender);
  });
}

function registerGeminiChannels(gemini: GeminiTranslator): void {
  gemini.onStatusChanged((status: GeminiStatus) => {
    sendToAllRenderers(CHANNEL.geminiStatus, status);
  });

  ipcMain.handle(CHANNEL.geminiConfigure, (_event, config: GeminiConfig | undefined) => gemini.configure(config));
  ipcMain.handle(CHANNEL.geminiRead, () => gemini.status());
  ipcMain.handle(CHANNEL.geminiTest, () => gemini.test());
  ipcMain.handle(
    CHANNEL.geminiSelectModel,
    (_event, providerId: string, modelId: string, reasoningEffort?: string, sessionId?: string) =>
      gemini.selectExternalModel(
        String(providerId ?? "groq"),
        String(modelId ?? ""),
        typeof reasoningEffort === "string" ? reasoningEffort : undefined,
        typeof sessionId === "string" ? sessionId : undefined
      )
  );
  ipcMain.handle(CHANNEL.geminiRefreshModels, (_event, force: boolean) => gemini.refreshModels(force === true));
  ipcMain.handle(
    CHANNEL.providersRequest,
    (_event, action: string, args?: Record<string, unknown>) =>
      gemini.handleProvidersRequest(String(action ?? ""), args && typeof args === "object" ? args : {})
  );
}

/**
 * The settings a Gemini plugin saved last time, read out of its own storage
 * bucket. The panel writes them there behind {@link SETTING_PREFIX}, and this is
 * the only way the main process can know the user's key before the page — and
 * with it the plugin — has loaded.
 */
function storedGeminiConfig(storage: PluginStorageStore, pluginId: string): GeminiConfig {
  const values = storage.namespace(pluginId);
  const read = (key: string): unknown => values[`${SETTING_PREFIX}${key}`];
  const text = (key: string): string | undefined => {
    const value = read(key);
    return typeof value === "string" ? value : undefined;
  };
  const flag = (key: string): boolean | undefined => {
    const value = read(key);
    return typeof value === "boolean" ? value : undefined;
  };

  const apiKey = text("apiKey");
  const baseUrl = text("baseUrl");
  const groqApiKey = text("groqApiKey");
  const groqBaseUrl = text("groqBaseUrl");
  const groqEnabled = flag("groqEnabled");
  const openaiApiKey = text("openaiApiKey");
  const openaiBaseUrl = text("openaiBaseUrl");
  const openaiEnabled = flag("openaiEnabled");
  const openaiLabel = text("openaiLabel");
  const rawCatalogMode = text("catalogMode");
  const catalogMode = rawCatalogMode === "only_external" || rawCatalogMode === "append" ? rawCatalogMode : undefined;
  const stream = flag("stream");
  const thoughts = flag("thoughts");
  const audit = flag("audit");
  return {
    ...(apiKey === undefined ? {} : { apiKey }),
    ...(baseUrl === undefined ? {} : { baseUrl }),
    ...(groqApiKey === undefined ? {} : { groqApiKey }),
    ...(groqBaseUrl === undefined ? {} : { groqBaseUrl }),
    ...(groqEnabled === undefined ? {} : { groqEnabled }),
    ...(openaiApiKey === undefined ? {} : { openaiApiKey }),
    ...(openaiBaseUrl === undefined ? {} : { openaiBaseUrl }),
    ...(openaiEnabled === undefined ? {} : { openaiEnabled }),
    ...(openaiLabel === undefined ? {} : { openaiLabel }),
    ...(catalogMode === undefined ? {} : { catalogMode }),
    ...(stream === undefined ? {} : { stream }),
    ...(thoughts === undefined ? {} : { thoughts }),
    ...(audit === undefined ? {} : { audit })
  };
}

function registerChannels(
  paths: RuntimePaths,
  context: RuntimeContext,
  storage: PluginStorageStore,
  gemini: GeminiTranslator,
  pets: PetLibrary,
  overlay: OverlayWindow,
  computerUse: ComputerUseService,
  browser: InBuiltBrowserService,
  telemetry: AmdTelemetryService
): void {
  ipcMain.handle(CHANNEL.getState, () => buildState(paths, context, pets, overlay, computerUse, browser));

  ipcMain.handle(CHANNEL.telemetryRead, (_event, conversationId?: string) => telemetry.read(conversationId));
  ipcMain.handle(CHANNEL.telemetryPublishLive, (_event, payload) => telemetry.publishLive(payload ?? {}));
  telemetry.onChanged((snapshot) => {
    sendToAllRenderers(CHANNEL.telemetryChanged, snapshot);
  });

  const petOwner = (owner: string) => {
    if (owner !== "pets") throw new Error("The pet library belongs to the Pets plugin.");
  };
  ipcMain.handle(CHANNEL.petsRead, (_event, owner: string) => { petOwner(owner); return pets.read(); });
  ipcMain.handle(CHANNEL.petsLoad, (_event, owner: string, id: string) => { petOwner(owner); return pets.load(id); });
  ipcMain.handle(CHANNEL.petsPrepare, (_event, owner: string) => { petOwner(owner); return pets.prepareCreation(); });
  ipcMain.handle(CHANNEL.petsOpenFolder, async (_event, owner: string) => {
    petOwner(owner);
    const { directory } = pets.prepareCreation();
    const problem = await shell.openPath(directory);
    if (problem) throw new Error(problem);
  });
  pets.onChanged(() => {
    sendToAllRenderers(CHANNEL.petsChanged);
  });

  ipcMain.handle(CHANNEL.readStorage, () => storage.snapshot());

  ipcMain.on(CHANNEL.writeStorage, (_event, pluginId: string, key: string, value: unknown) => {
    storage.write(pluginId, key, value);
    if (pluginId === "in-built-browser" && key === `${SETTING_PREFIX}sharedTabsAcrossConversations`) browser.setSharedTabsAcrossConversations(value !== false);
  });

  ipcMain.handle(CHANNEL.setSettings, (_event, patch: SettingsPatch) => {
    const prev = readSettings(paths.settings);
    const next = applyPatch(prev, patch ?? {});
    const wasPetsOn = prev.plugins.developerMode && prev.plugins.enabled.includes("pets");
    const isPetsOn = next.plugins.developerMode && next.plugins.enabled.includes("pets");
    if (!wasPetsOn && isPetsOn && storage.namespace("pets")["shown"] === false) {
      storage.write("pets", "shown", true);
      storage.flush();
      broadcastStorage(storage.snapshot());
    }
    writeSettings(paths.settings, next);
    overlay.syncForSettings(next);
    computerUse.sync(next);
    browser.sync(next);
    const owner = readGeminiPlugins(paths.plugins, next)[0];
    if (owner === undefined) gemini.suspend();
    else gemini.resume(() => storedGeminiConfig(storage, owner));
    const state = buildState(paths, context, pets, overlay, computerUse, browser);
    broadcast(state);
    return state;
  });

  ipcMain.handle(CHANNEL.toggleBuiltin, (_event, kind: ContentKind, id: string, enable: boolean) => {
    const cleanId = String(id ?? "").trim();
    if (!cleanId) return buildState(paths, context, pets, overlay, computerUse, browser);

    if (enable) {
      const targetRoot = kind === "theme" ? paths.themes : paths.plugins;
      const targetName = kind === "theme" && !cleanId.toLowerCase().endsWith(".css") ? `${cleanId}.css` : cleanId;
      const exists = fs.existsSync(path.join(targetRoot, cleanId)) || fs.existsSync(path.join(targetRoot, targetName));
      if (!exists) {
        provisionBuiltinSync(paths, kind, cleanId);
      }
    }

    const prev = readSettings(paths.settings);
    let nextPatch: SettingsPatch;
    if (kind === "theme") {
      const stem = cleanId.replace(/\.css$/i, "");
      const cssName = cleanId.toLowerCase().endsWith(".css") ? cleanId : `${cleanId}.css`;
      const actualId = fs.existsSync(path.join(paths.themes, cssName)) ? cssName : cleanId;
      const filtered = prev.themes.enabled.filter((t) => t !== cleanId && t !== cssName && t.replace(/\.css$/i, "") !== stem);
      nextPatch = { themes: { enabled: enable ? [...filtered, actualId] : filtered } };
    } else {
      const filtered = prev.plugins.enabled.filter((p) => p !== cleanId);
      const nextPlugins = enable ? [...filtered, cleanId] : filtered;
      nextPatch = {
        plugins: {
          developerMode: enable ? true : prev.plugins.developerMode,
          enabled: nextPlugins
        }
      };
    }

    const next = applyPatch(prev, nextPatch);
    if (kind === "plugin" && cleanId === "pets" && enable && storage.namespace("pets")["shown"] === false) {
      storage.write("pets", "shown", true);
      storage.flush();
      broadcastStorage(storage.snapshot());
    }
    writeSettings(paths.settings, next);
    overlay.syncForSettings(next);
    computerUse.sync(next);
    browser.sync(next);
    const owner = readGeminiPlugins(paths.plugins, next)[0];
    if (owner === undefined) gemini.suspend();
    else gemini.resume(() => storedGeminiConfig(storage, owner));
    const state = buildState(paths, context, pets, overlay, computerUse, browser);
    broadcast(state);
    return state;
  });

  ipcMain.handle(CHANNEL.openDirectory, async (_event, key: DirectoryKey) => {
    const target = directoryFor(paths, key);
    fs.mkdirSync(target, { recursive: true });
    return shell.openPath(target);
  });

  ipcMain.on(CHANNEL.log, (_event, message: string) => logger.info(`renderer: ${message}`));

  // Read on demand rather than cached: signing into a different Google account
  // rewrites the profile while Antigravity is running, and the read is one small
  // file.
  ipcMain.handle(CHANNEL.readAccount, () => readAccountProfile(app.getPath("home")));

  // Adding or deleting content changes what is on disk, so each one answers with
  // the rebuilt state; the watcher would otherwise race the reply.
  const afterChange = (result: ContentResult): ContentResult => {
    if (result.ok) broadcast(buildState(paths, context, pets, overlay, computerUse, browser));
    return result;
  };

  ipcMain.handle(CHANNEL.importThemes, async () => afterChange(await importThemes(paths)));
  ipcMain.handle(CHANNEL.importThemeFolder, async () => afterChange(await importThemeFolder(paths)));
  ipcMain.handle(CHANNEL.importPlugin, async () => afterChange(await importPlugin(paths)));
  ipcMain.handle(CHANNEL.installThemeText, (_event, fileName: string, css: string) =>
    afterChange(installThemeText(paths, fileName, css))
  );
  ipcMain.handle(CHANNEL.removeItem, async (_event, kind: ContentKind, id: string, label: string) =>
    afterChange(await removeItem(paths, kind, id, label))
  );
  ipcMain.handle(CHANNEL.revealItem, (_event, kind: ContentKind, id: string) => revealItem(paths, kind, id));

  ipcMain.handle(CHANNEL.fetchCatalog, async (_event, force: boolean) => fetchCatalog(paths, force === true));
  ipcMain.handle(CHANNEL.installFromCatalog, async (_event, entry: CatalogEntry) =>
    afterChange(await installEntry(paths, entry))
  );
}

/**
 * Entry point invoked by the bootstrap before Antigravity's own main module.
 * Anything that throws here is caught by the bootstrap, which then continues
 * into a stock launch.
 */
export function activate(context: RuntimeContext): void {

  // Deliberately not app.getPath("userData"): the bootstrap restores the host's
  // app name, so that path belongs to Antigravity. BetterGravity keeps its own.
  const paths = runtimePaths(path.join(app.getPath("appData"), "BetterGravity"));
  ensureDirectories(paths);
  logger.open(paths.log);
  logger.info(`Activating AMD+ Engine ${AMD_RUNTIME_VERSION} on Antigravity ${context.hostVersion} (Electron ${process.versions.electron}).`);
  logger.info(`Content directory: ${paths.root}`);

  const migrated = migrateLegacyContent(context.runtimeDirectory, paths);
  if (migrated.length > 0) logger.info(`Moved ${migrated.join(", ")} out of the installation directory.`);

  if (!fs.existsSync(paths.settings)) writeSettings(paths.settings, readSettings(paths.settings));

  const storage = new PluginStorageStore(paths.storage);
  const presence = new PresenceConnection();
  const overlay = new OverlayWindow();
  const telemetry = new AmdTelemetryService(paths.root, app.getPath("home"));
  const swarm = new AmdSwarmService(app.getPath("home"));
  const gemini = new GeminiTranslator(
    paths.gemini,
    process.platform,
    (usage) => {
      telemetry.recordByokUsage(usage.totalTokens, usage.providerId);
    },
    (scrubbedKeys) => {
      // Remove migrated plaintext keys from legacy `gemini-api-key` storage ONLY after DPAPI vault write succeeded
      for (const key of scrubbedKeys) {
        storage.write("gemini-api-key", `${SETTING_PREFIX}${key}`, "");
      }
      storage.flush();
    }
  );
  const pets = new PetLibrary(paths.root, paths.plugins, app.getPath("home"));
  pets.sync(readSettings(paths.settings));
  const computerUse = new ComputerUseService(paths.plugins, app.getPath("home"));
  computerUse.sync(readSettings(paths.settings));
  const browser = new InBuiltBrowserService(paths.root, paths.plugins, app.getPath("home"));
  browser.setSharedTabsAcrossConversations(storage.namespace("in-built-browser")[`${SETTING_PREFIX}sharedTabsAcrossConversations`] !== false);
  browser.sync(readSettings(paths.settings));
  registerChannels(paths, context, storage, gemini, pets, overlay, computerUse, browser, telemetry);
  ipcMain.handle(CHANNEL.swarmRead, (_event, conversationId: string, options?: { sinceSeq?: number; includeEdits?: boolean }) =>
    swarm.read(String(conversationId ?? ""), options && typeof options === "object" ? options : undefined)
  );
  ipcMain.handle(CHANNEL.swarmCheckGit, (_event, workspacePath: string) =>
    swarm.checkGitWorkspace(String(workspacePath ?? ""))
  );
  registerLangpackAndWallpaperChannels(paths, app.getPath("home"));
  registerBrowserChannels(browser);
  registerPresenceChannels(presence);
  registerOverlayChannels(overlay);
  registerGeminiChannels(gemini);
  ipcMain.handle(CHANNEL.httpToolkitGetState, () => isHttpToolkitTapEnabled());
  ipcMain.on(CHANNEL.httpToolkitBody, (_event, report) => {
    try {
      attachRendererBodyPreview(report);
    } catch {
      // Never throw on telemetry IPC
    }
  });

  // Always arm the translator in zero-cost passthrough mode before Electron ready so
  // pasting a Groq / Gemini / OpenAI API key inside Antigravity Settings -> Models -> API Keys
  // takes effect immediately with zero repatching and zero restarts.
  const geminiPlugins = readGeminiPlugins(paths.plugins, readSettings(paths.settings));
  const firstGeminiPlugin = geminiPlugins[0] ?? "gemini-api-key";
  if (geminiPlugins.length > 1) {
    logger.info(`Several plugins asked for the Gemini translator; ${firstGeminiPlugin} is the one it follows.`);
  }
  gemini.arm(storedGeminiConfig(storage, firstGeminiPlugin));

  // Antigravity's own before-quit handler cancels the first quit to run its
  // shutdown, so this fires more than once.
  let shuttingDown = false;
  const shutdownRuntime = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    // Storage writes are debounced, so a quit has to force the last one out.
    storage.flush();
    telemetry.dispose();
    presence.dispose();
    overlay.dispose();
    pets.dispose();
    computerUse.dispose();
    browser.dispose();
    disposeHttpToolkitTap();
    void gemini.dispose();
    if (readSettings(paths.settings).reapplyAfterHostUpdate) {
      spawnGuardian(path.join(context.runtimeDirectory, "runtime"), paths.log);
    }
  };
  app.on("before-quit", shutdownRuntime);
  app.on("will-quit", shutdownRuntime);
  app.on("window-all-closed", () => {
    overlay.close();
  });

  app.whenReady().then(
    () => {
      try {
        const preloadPath = path.join(__dirname, "preload.cjs");
        if (!fs.existsSync(preloadPath)) throw new Error(`The runtime preload is missing at ${preloadPath}.`);
        const target = session.defaultSession;
        disableSpellChecker(target);
        app.on("web-contents-created", (_event, contents) => {
          disableSpellChecker(contents.session);
        });
        relaxContentSecurityPolicy(target);
        trustLoopbackCertificates(target);
        const method = attachPreload(target, preloadPath);

        // Register passive webRequest observer for HTTP ToolKit (zero-interference;
        // listeners are attached only when the user enables Native Tap in AMD+).
        initHttpToolkitTap(paths.root, target, (enabled) => {
          sendToAllRenderers(CHANNEL.httpToolkitState, enabled);
        });
        const currentPatches = () => readPluginPatches(paths.plugins, readSettings(paths.settings));
        installSourceInterceptor(target, currentPatches(), currentPatches);

        watchForChanges(
          paths,
          () => {
            const st = readSettings(paths.settings);
            const owner = readGeminiPlugins(paths.plugins, st)[0];
            if (owner === undefined) void gemini.suspend();
            else gemini.configure(storedGeminiConfig(storage, owner));
            broadcast(buildState(paths, context, pets, overlay, computerUse, browser));
          },
          () => {
            if (storage.reloadFromDisk()) {
              browser.setSharedTabsAcrossConversations(
                storage.namespace("in-built-browser")[`${SETTING_PREFIX}sharedTabsAcrossConversations`] !== false
              );
              const st = readSettings(paths.settings);
              const owner = readGeminiPlugins(paths.plugins, st)[0];
              if (owner !== undefined) gemini.configure(storedGeminiConfig(storage, owner));
              broadcastStorage(storage.snapshot());
            }
          }
        );
        logger.info(`Runtime active. Preload registered via ${method}.`);
      } catch (error) {
        logger.error("Runtime activation failed after app ready. Antigravity continues unmodified.", error);
      }
    },
    (error: unknown) => logger.error("Electron never became ready.", error)
  );
}
