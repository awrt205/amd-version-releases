import type { PluginSetting } from "@bettergravity/plugin-api";
import type { CatalogEntry, ContentResult, RuntimeState } from "../../protocol.js";
import type { BetterGravityApi, PluginSummary } from "../api.js";
import { el } from "../el.js";
import {
  ICON,
  NATIVE,
  controlGroup,
  emptyState,
  expandedOptions,
  iconButton,
  nativeButton,
  nativeNote,
  nativeNumberInput,
  nativePalette,
  nativeSecretInput,
  nativeSelect,
  nativeSwitch,
  nativeTextInput,
  optionRow,
  screenShell,
  settingGroup,
  settingRow
} from "./native.js";
import type { CatalogStore } from "./catalog-store.js";

export interface SectionCallbacks {
  readonly refresh: () => void;
  readonly notify: (message: string) => void;
  readonly isExpanded: (pluginId: string) => boolean;
  readonly toggleExpanded: (pluginId: string) => void;
  readonly query: string;
  readonly setQuery: (value: string) => void;
  readonly catalog: CatalogStore;
}

const VI_PLUGIN_COPY: Record<string, { readonly name: string; readonly description: string }> = {
  "gemini-app": {
    name: "Giao diện Gemini App",
    description:
      "Tái thiết kế khung chat Antigravity theo phong cách Gemini App (Willow UI): hộp nhập bo tròn nổi, dải gradient và khoảng thở tinh gọn."
  },
  pets: {
    name: "Thú cưng tương tác (Pets)",
    description:
      "Thú cưng Pixel Art đồng hành kèm bảng theo dõi trực tiếp các bước Antigravity đang làm, Giới hạn Context và Mức sử dụng."
  },
  "in-built-browser": {
    name: "Trình duyệt Chromium tích hợp",
    description:
      "Nhúng trình duyệt Chromium đa tab ngay trong thanh bên phải Antigravity — xem trước localhost và chia sẻ tab với AI."
  },
  "computer-use": {
    name: "Điều khiển máy tính (Computer Use)",
    description: "Cho phép AI quan sát và thao tác trực tiếp ứng dụng trên Windows với hiệu ứng con trỏ mượt mà."
  },
  "discord-rich-presence": {
    name: "Trạng thái Discord (Rich Presence)",
    description: "Hiển thị trạng thái đang làm việc trên Antigravity lên hồ sơ Discord cá nhân."
  },
  "ai-providers": {
    name: "Nhà cung cấp AI (Đa nhà cung cấp BYOK)",
    description:
      "Kết nối Groq, OpenAI, xAI, Mistral AI, DeepSeek, OpenRouter, Cerebras và OpenAI-Compatible tùy chỉnh — mã hóa khóa DPAPI, logo chính thức, đổi model giữ nguyên phiên chat và Trung tâm tài liệu."
  },
  "gemini-api-key": {
    name: "Khóa API Đa Nhà Cung Cấp (Groq / Gemini / OpenAI)",
    description:
      "Chạy khung chat Antigravity bằng khóa Groq, Google Gemini hoặc API OpenAI-Compatible cá nhân — tự lọc mô hình hỗ trợ, đổi mô hình trong cùng phiên chat và đếm token tiêu hao."
  },
  "gemini-live": {
    name: "Gemini Live (Giọng nói trực tiếp)",
    description: "Bật chế độ đối thoại giọng nói và đa phương thức Gemini Live thời gian thực."
  },
  "fork-chat": {
    name: "Nhân bản hội thoại (Fork Chat)",
    description: "Tách nhánh bất kỳ phản hồi nào thành cuộc hội thoại mới để thử nghiệm mà không mất ngữ cảnh gốc."
  },
  "team-swarm": {
    name: "Team 3 Khung (Chia khung trực tiếp)",
    description: "Chia 3 khung trò chuyện ngay trong giao diện gốc Antigravity — 3 ô chat riêng, lịch sử hiển thị sạch độc lập, mỗi khung chạy đúng model/module đã chọn và liên kết chung 1 phiên."
  },
  compact: {
    name: "Thu gọn ngữ cảnh (/compact)",
    description: "Bổ sung lệnh /compact trực tiếp trong khung chat để nén ngữ cảnh gọn gàng."
  },
  timeslip: {
    name: "Dấu thời gian hội thoại (Timeslip)",
    description: "Hiển thị mốc thời gian chi tiết và thời gian tương đối trên từng lượt hội thoại."
  },
  "catppuccin-accent": {
    name: "Màu nhấn Catppuccin",
    description: "Chuyển nhanh 14 bảng màu nhấn Catppuccin (Mauve, Peach, Teal, Sapphire...) khi dùng giao diện Catppuccin."
  },
  yolo: {
    name: "Tự động chấp thuận (YOLO)",
    description: "Tự động phê duyệt các bước an toàn giúp luồng xử lý của agent chạy liền mạch."
  },
  "catppuccin-turbo": {
    name: "Catppuccin Turbo",
    description: "Bảng màu Catppuccin Mocha rực rỡ kết hợp hiệu ứng nhấn mượt mà cho toàn bộ Antigravity."
  },
  midnight: {
    name: "Đêm sâu (Midnight)",
    description: "Giao diện tối sâu tương phản tinh tế, dịu mắt cho các phiên làm việc kéo dài."
  }
};

function localizedMeta(id: string, fallbackName: string, fallbackDesc: string): { name: string; description: string } {
  const stem = id.replace(/\.css$/i, "");
  const vi = VI_PLUGIN_COPY[id] ?? VI_PLUGIN_COPY[stem];
  return {
    name: vi?.name ?? fallbackName,
    description: vi?.description ?? fallbackDesc
  };
}

function run(action: Promise<ContentResult>, callbacks: SectionCallbacks): void {
  void action.then((result) => {
    if (result.message) callbacks.notify(result.message);
    callbacks.refresh();
  });
}

const credit = (version: string) => `AMD+ · V${version || "1.0.0"}`;

const matches = (query: string, ...fields: readonly string[]): boolean => {
  if (query === "") return true;
  const haystack = fields.join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
};

const centred = (label: string): HTMLElement =>
  el("div", { class: "py-6 px-3 w-full flex justify-center text-center" }, [
    el("span", { class: NATIVE.emptyNote, text: label })
  ]);

function searchField(callbacks: SectionCallbacks, label: string): HTMLInputElement {
  const input = el("input", {
    type: "search",
    class: NATIVE.input,
    placeholder: label,
    value: callbacks.query,
    "aria-label": label
  });
  input.addEventListener("input", () => callbacks.setQuery(input.value));
  return input;
}

// ---------------------------------------------------------------------------
// Giao diện màu (Themes) — 100% Tiếng Việt, công tắc Bật/Tắt trực tiếp
// ---------------------------------------------------------------------------

export function buildThemesScreen(api: BetterGravityApi, callbacks: SectionCallbacks, notice?: string): HTMLElement {
  const state = api.state();
  if (!state) return screenShell("Giao diện màu", "Đang khởi động AMD+…", []);

  callbacks.catalog.ensure();
  const builtinEntries = callbacks.catalog.available("theme");
  const builtinStems = new Set(builtinEntries.map((e) => e.id.replace(/\.css$/i, "")));

  interface UnifiedThemeItem {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly version: string;
    readonly enabled: boolean;
    readonly isCustom: boolean;
  }

  const byStem = new Map<string, UnifiedThemeItem>();

  for (const entry of builtinEntries) {
    const stem = entry.id.replace(/\.css$/i, "");
    const meta = localizedMeta(entry.id, entry.name, entry.description);
    const enabled = state.settings.themes.enabled.some(
      (id) => id === entry.id || id.replace(/\.css$/i, "") === stem
    );
    byStem.set(stem, {
      id: entry.id,
      name: meta.name,
      description: meta.description,
      version: entry.version,
      enabled,
      isCustom: false
    });
  }

  for (const theme of state.themes) {
    const stem = theme.id.replace(/\.css$/i, "");
    const meta = localizedMeta(theme.id, theme.name, theme.description);
    byStem.set(stem, {
      id: theme.id,
      name: meta.name,
      description: meta.description,
      version: theme.version,
      enabled: theme.enabled,
      isCustom: !builtinStems.has(stem)
    });
  }

  const allThemes = [...byStem.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
  const visible = allThemes.filter((t) => matches(callbacks.query, t.name, t.description, t.id));

  const rows: Node[] =
    allThemes.length === 0
      ? [
          emptyState("Chưa có giao diện màu nào. Bạn có thể kéo thả tệp .css trực tiếp vào đây.", "Thêm tệp .css", () =>
            run(api.content.addThemes(), callbacks)
          )
        ]
      : visible.length === 0
        ? [centred("Không tìm thấy giao diện màu phù hợp.")]
        : visible.map((theme) => {
            const controls: Node[] = [];
            if (theme.isCustom) {
              controls.push(
                iconButton(ICON.trash, `Xóa ${theme.name}`, () =>
                  run(api.content.remove("theme", theme.id, theme.name), callbacks)
                )
              );
            }
            controls.push(
              nativeSwitch(theme.enabled, `${theme.enabled ? "Tắt" : "Bật"} ${theme.name}`, () => {
                void api.toggleBuiltin("theme", theme.id, !theme.enabled);
              })
            );
            return settingRow(
              theme.name,
              [theme.description, credit(theme.version)].filter(Boolean).join("\n"),
              controlGroup(controls)
            );
          });

  return screenShell(
    "Giao diện màu",
    "Bật hoặc tắt trực tiếp các giao diện tích hợp sẵn của AMD+ — tự động đồng bộ 2 chiều với ứng dụng AMD+.",
    [
      settingGroup("Giao diện tích hợp AMD+", rows, [
        nativeButton("Thêm tệp .css", () => run(api.content.addThemes(), callbacks), "Thêm tệp giao diện .css cá nhân")
      ]),
      el("div", { class: "w-full pt-1" }, [
        el("span", {
          class: NATIVE.emptyNote,
          text: "Mẹo: Bạn có thể kéo thả trực tiếp tệp .css vào trang này để thêm giao diện màu cá nhân."
        })
      ])
    ],
    notice,
    [searchField(callbacks, "Tìm giao diện màu…")]
  );
}

// ---------------------------------------------------------------------------
// Tiện ích (Plugin) — 100% Tiếng Việt, công tắc Bật/Tắt thay Install, bỏ nút đường dẫn
// ---------------------------------------------------------------------------

function optionControl(
  api: BetterGravityApi,
  pluginId: string,
  key: string,
  setting: PluginSetting,
  callbacks: SectionCallbacks
): Node {
  const onChanged = callbacks.refresh;

  if (setting.type === "note") {
    try {
      return nativeNote(setting.read());
    } catch (error) {
      return nativeNote(error instanceof Error ? error.message : "Không khả dụng.");
    }
  }

  if (setting.type === "action") {
    const button = nativeButton(setting.action, () => {
      button.disabled = true;
      void Promise.resolve()
        .then(() => setting.onSelect())
        .then((message) => {
          if (typeof message === "string" && message !== "") callbacks.notify(message);
        })
        .catch((error: unknown) => callbacks.notify(error instanceof Error ? error.message : String(error)))
        .finally(() => {
          button.disabled = false;
          onChanged();
        });
    });
    return button;
  }

  const current = api.plugins.getSetting(pluginId, key);
  const commit = (value: unknown) => {
    api.plugins.setSetting(pluginId, key, value);
    onChanged();
  };

  if (setting.type === "boolean") return nativeSwitch(current === true, setting.label, () => commit(current !== true));
  if (setting.type === "select") return nativeSelect(setting.options, current, commit);
  if (setting.type === "palette") {
    return nativePalette(setting.options, typeof current === "string" ? current : setting.default, commit);
  }
  if (setting.type === "number") {
    return nativeNumberInput(typeof current === "number" ? current : setting.default, setting.min, setting.max, commit);
  }

  const text = typeof current === "string" ? current : setting.default;
  return setting.secret === true
    ? nativeSecretInput(text, setting.placeholder, commit)
    : nativeTextInput(text, setting.placeholder, commit);
}

interface UnifiedPluginRow {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly version: string;
  readonly enabled: boolean;
  readonly running: boolean;
  readonly isCustom: boolean;
  readonly liveSummary?: PluginSummary;
}

function renderPluginRow(
  item: UnifiedPluginRow,
  api: BetterGravityApi,
  callbacks: SectionCallbacks
): readonly Node[] {
  const options = item.liveSummary ? Object.entries(item.liveSummary.schema) : [];
  const configurable = item.running && options.length > 0;
  const expanded = configurable && callbacks.isExpanded(item.id);

  const controls: Node[] = [];
  if (configurable) {
    controls.push(
      iconButton(
        ICON.gear,
        `${expanded ? "Ẩn" : "Mở"} tùy chọn ${item.name}`,
        () => callbacks.toggleExpanded(item.id),
        expanded
      )
    );
  }
  if (item.isCustom) {
    controls.push(
      iconButton(ICON.trash, `Xóa ${item.name}`, () =>
        run(api.content.remove("plugin", item.id, item.name), callbacks)
      )
    );
  }
  controls.push(
    nativeSwitch(item.enabled, `${item.enabled ? "Tắt" : "Bật"} ${item.name}`, () => {
      void api.toggleBuiltin("plugin", item.id, !item.enabled);
    })
  );

  const row = settingRow(
    item.name,
    [item.description, credit(item.version)].filter(Boolean).join("\n"),
    controlGroup(controls)
  );

  if (!expanded) return [row];

  return [
    row,
    expandedOptions(
      options.map(([key, setting]) =>
        optionRow(setting.label, setting.description, optionControl(api, item.id, key, setting, callbacks))
      )
    )
  ];
}

export function buildPluginsScreen(api: BetterGravityApi, callbacks: SectionCallbacks, notice?: string): HTMLElement {
  const state = api.state();
  if (!state) return screenShell("Tiện ích (Plugin)", "Đang khởi động AMD+…", []);

  callbacks.catalog.ensure();
  const installedList = api.plugins.list();
  const installedById = new Map(installedList.map((p) => [p.id, p]));
  const builtinEntries: readonly CatalogEntry[] = callbacks.catalog.available("plugin");
  const builtinIds = new Set(builtinEntries.map((e) => e.id));
  const developerMode = state.settings.plugins.developerMode;

  const unified: UnifiedPluginRow[] = [];
  const seen = new Set<string>();

  // 1. All AMD+ built-in plugins (always visible with direct Bật/Tắt toggle — no Install!)
  for (const entry of builtinEntries) {
    seen.add(entry.id);
    const live = installedById.get(entry.id);
    const meta = localizedMeta(entry.id, entry.name, entry.description);
    const enabled = developerMode && state.settings.plugins.enabled.includes(entry.id);
    unified.push({
      id: entry.id,
      name: meta.name,
      description: meta.description,
      version: live?.version ?? entry.version,
      enabled,
      running: live?.running ?? false,
      isCustom: false,
      liveSummary: live
    });
  }

  // 2. Any extra user-created custom plugins
  for (const live of installedList) {
    if (seen.has(live.id)) continue;
    const meta = localizedMeta(live.id, live.name, live.description);
    unified.push({
      id: live.id,
      name: meta.name,
      description: meta.description,
      version: live.version,
      enabled: developerMode && live.enabled,
      running: live.running,
      isCustom: !builtinIds.has(live.id),
      liveSummary: live
    });
  }

  // Sort: enabled first, then alphabetical Vietnamese
  unified.sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name, "vi"));

  const visible = unified.filter((p) => matches(callbacks.query, p.name, p.description, p.id));

  const gate = settingGroup("Chế độ chạy tiện ích", [
    settingRow(
      "Chế độ nhà phát triển",
      "Cho phép chạy các tiện ích mở rộng tích hợp trực tiếp bên trong giao diện Antigravity và đồng bộ tức thì với ứng dụng AMD+.",
      nativeSwitch(developerMode, "Bật chế độ nhà phát triển", () => {
        void api.setSettings({ plugins: { developerMode: !developerMode } });
      })
    )
  ]);

  const pluginRows: Node[] =
    visible.length === 0
      ? [centred("Không tìm thấy tiện ích nào khớp với từ khóa tìm kiếm.")]
      : visible.flatMap((item) => renderPluginRow(item, api, callbacks));

  const groups: Node[] = [
    gate,
    settingGroup("Tiện ích tích hợp AMD+", pluginRows, [
      nativeButton("Thêm tiện ích riêng", () => run(api.content.addPlugin(), callbacks))
    ])
  ];

  return screenShell(
    "Tiện ích (Plugin)",
    "Toàn bộ tiện ích được tích hợp sẵn trong AMD+. Gạt công tắc Bật/Tắt để sử dụng ngay và đồng bộ 2 chiều với ứng dụng AMD+.",
    groups,
    notice,
    [searchField(callbacks, "Tìm kiếm tiện ích…")]
  );
}

// ---------------------------------------------------------------------------
// Tổng quan AMD+ — 100% Tiếng Việt, bỏ dòng đường dẫn thư mục
// ---------------------------------------------------------------------------

export function buildSettingsScreen(api: BetterGravityApi, callbacks: SectionCallbacks, notice?: string): HTMLElement {
  const state = api.state();
  if (!state) return screenShell("AMD+", "Đang khởi động AMD+…", []);

  callbacks.catalog.ensure();
  const totalBuiltinThemes = Math.max(state.themes.length, callbacks.catalog.available("theme").length);
  const totalBuiltinPlugins = Math.max(state.plugins.length, callbacks.catalog.available("plugin").length);
  const runningPlugins = api.plugins.list().filter((plugin) => plugin.running).length;
  const activeThemes = state.themes.filter((theme) => theme.enabled).length;

  const groups: Node[] = [
    settingGroup("Cài đặt chung", [
      settingRow(
        "Tự động khôi phục sau khi Antigravity cập nhật",
        "Khi Antigravity tự cập nhật phiên bản mới, AMD+ sẽ tự động vá lại để giữ nguyên toàn bộ giao diện và tiện ích của bạn.",
        nativeSwitch(state.settings.reapplyAfterHostUpdate, "Tự động khôi phục sau cập nhật", () => {
          void api.setSettings({ reapplyAfterHostUpdate: !state.settings.reapplyAfterHostUpdate });
        })
      ),
      settingRow(
        "Đồng bộ trực tiếp với ứng dụng AMD+",
        "Mọi thay đổi Bật/Tắt tiện ích và giao diện tại đây đều đồng bộ 2 chiều tức thì với ứng dụng AMD+ trên máy tính.",
        nativeNote("Đang hoạt động")
      )
    ]),
    settingGroup("Trạng thái hiện tại", [
      settingRow("Giao diện màu", `${activeThemes} đang bật · ${totalBuiltinThemes} giao diện sẵn có.`, undefined),
      settingRow("Tiện ích (Plugin)", `${runningPlugins} đang chạy · ${totalBuiltinPlugins} tiện ích tích hợp.`, undefined)
    ])
  ];

  if (state.diagnostics.length > 0) {
    groups.push(
      settingGroup(
        "Cảnh báo hệ thống",
        state.diagnostics.map((diagnostic) => settingRow(diagnostic.source, diagnostic.message, undefined))
      )
    );
  }

  return screenShell(
    "AMD+",
    `Phiên bản V${state.version || "1.0.0"} tích hợp cho Antigravity ${state.hostVersion}.`,
    groups,
    notice
  );
}
