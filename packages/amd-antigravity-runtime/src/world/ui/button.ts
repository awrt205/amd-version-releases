import type { ButtonHandle, ButtonSpec } from "@bettergravity/plugin-api";
import { el } from "../el.js";
import { CHROME, TOOLBAR, renderIcon } from "./chrome.js";

const OURS = "data-bettergravity-button";
const TIP_ATTR = "data-bg-tooltip";

interface Registration {
  readonly spec: ButtonSpec;
  label: string;
  active: boolean;
  element: HTMLElement | undefined;
}

const registrations = new Set<Registration>();
let observer: MutationObserver | undefined;
let tipCtrl: AbortController | undefined;
let tipEl: HTMLDivElement | undefined;
let tipTimer: ReturnType<typeof setTimeout> | undefined;
let tipAnchor: HTMLElement | undefined;

function hideButtonTooltip(): void {
  if (tipTimer !== undefined) {
    clearTimeout(tipTimer);
    tipTimer = undefined;
  }
  tipAnchor = undefined;
  if (tipEl) {
    tipEl.style.opacity = "0";
    tipEl.style.transform = "translateY(2px)";
  }
}

function showButtonTooltip(anchor: HTMLElement): void {
  if (!anchor.isConnected) return;
  const text = anchor.getAttribute(TIP_ATTR) ?? "";
  if (!text) return;
  if (!tipEl || !tipEl.isConnected) {
    const node = document.createElement("div");
    node.className = "compact-tooltip surface-glass";
    node.setAttribute("data-amd-tooltip", "1");
    node.style.cssText = [
      "position:fixed",
      "z-index:9950",
      "pointer-events:none",
      "padding:4px 10px",
      "border-radius:var(--nux-radius-lg, 9999px)",
      "border:1px solid color-mix(in srgb, var(--border, rgba(255,255,255,0.14)) 95%, transparent)",
      "background:color-mix(in srgb, var(--card, #161618) 96%, #000)",
      "backdrop-filter:blur(16px)",
      "-webkit-backdrop-filter:blur(16px)",
      "box-shadow:inset 0 1px 0 var(--glass-highlight, rgba(255,255,255,0.08)), var(--nux-chip-shadow, 0 6px 20px rgba(0,0,0,0.42))",
      "color:var(--foreground, #ececef)",
      "font-family:var(--font-sans, var(--sdk-font-family, inherit))",
      "font-size:12.5px",
      "font-weight:500",
      "line-height:1.4",
      "white-space:nowrap",
      "max-width:340px",
      "overflow:hidden",
      "text-overflow:ellipsis",
      "user-select:none",
      "opacity:0",
      "transform:translateY(2px)",
      "transition:opacity 110ms ease, transform 110ms ease"
    ].join(";");
    document.body.append(node);
    tipEl = node;
  }
  tipEl.textContent = text;
  tipEl.style.left = "-9999px";
  tipEl.style.top = "-9999px";
  tipEl.style.visibility = "visible";

  const r = anchor.getBoundingClientRect();
  const tr = tipEl.getBoundingClientRect();
  const pad = 8;
  const left = Math.max(pad, Math.min(r.left + (r.width - tr.width) / 2, window.innerWidth - tr.width - pad));
  const top = r.top - tr.height - 6 >= pad ? r.top - tr.height - 6 : r.bottom + 6;
  tipEl.style.left = `${Math.round(left)}px`;
  tipEl.style.top = `${Math.round(top)}px`;
  tipEl.style.opacity = "1";
  tipEl.style.transform = "translateY(0)";
}

function ensureButtonTooltipGuards(): void {
  if (tipCtrl || typeof document === "undefined") return;
  tipCtrl = new AbortController();
  const { signal } = tipCtrl;

  document.addEventListener(
    "pointerover",
    (ev) => {
      const target = ev.target instanceof Element ? ev.target.closest<HTMLElement>(`[${TIP_ATTR}]`) : null;
      if (!target) {
        if (tipAnchor) hideButtonTooltip();
        return;
      }
      if (tipAnchor === target) return;
      hideButtonTooltip();
      tipAnchor = target;
      tipTimer = setTimeout(() => {
        tipTimer = undefined;
        if (tipAnchor === target) showButtonTooltip(target);
      }, 320);
    },
    { passive: true, signal }
  );

  document.addEventListener(
    "pointerout",
    (ev) => {
      if (!tipAnchor) return;
      const related = ev.relatedTarget instanceof Element ? ev.relatedTarget : null;
      if (related && tipAnchor.contains(related)) return;
      hideButtonTooltip();
    },
    { passive: true, signal }
  );

  document.addEventListener("pointerdown", () => hideButtonTooltip(), { capture: true, signal });
  document.addEventListener("scroll", () => hideButtonTooltip(), { capture: true, passive: true, signal });
  window.addEventListener("keydown", () => hideButtonTooltip(), { capture: true, signal });
  window.addEventListener("blur", () => hideButtonTooltip(), { signal });
}

/**
 * `titleBar` is a container in its own right; the sidebar's actions are
 * siblings, so the button belongs next to the one we can find rather than
 * inside it.
 */
function container(spec: ButtonSpec): HTMLElement | undefined {
  const target = TOOLBAR[spec.area];
  const anchor = document.querySelector<HTMLElement>(target.anchor);
  if (!anchor) return undefined;
  return target.within === "parent" ? (anchor.parentElement ?? undefined) : anchor;
}

function build(registration: Registration): HTMLElement {
  const { spec } = registration;
  const shape = TOOLBAR[spec.area].shape;
  const iconOnly = spec.area === "titleBar";

  const button = el("button", {
    type: "button",
    [OURS]: spec.label,
    [TIP_ATTR]: spec.tooltip ?? spec.label,
    class: shape,
    "aria-label": spec.label,
    "aria-pressed": registration.active,
    // Antigravity's title bar is a window drag region; without this the button
    // moves the window instead of receiving the click.
    "data-no-drag": ""
  });

  if (spec.icon) button.append(renderIcon(spec.icon, 16));
  if (!iconOnly) button.append(el("span", { class: "truncate", text: registration.label }));

  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      spec.onClick(event);
    } catch {
      // A plugin's handler must not break the host's toolbar.
    }
  });

  return button;
}

function place(registration: Registration): void {
  if (registration.element?.isConnected) return;
  const parent = container(registration.spec);
  if (!parent) return;
  if (parent.querySelector(`[${OURS}="${CSS.escape(registration.spec.label)}"]`)) return;

  const element = build(registration);
  registration.element = element;
  parent.append(element);
}

function sync(): void {
  for (const registration of registrations) place(registration);
}

function start(): void {
  ensureButtonTooltipGuards();
  if (observer) return;
  observer = new MutationObserver(() => sync());
  const attach = () => {
    observer?.observe(document.body ?? document.documentElement, { childList: true, subtree: true });
    sync();
  };
  if (document.body) attach();
  else document.addEventListener("DOMContentLoaded", attach, { once: true });
}

export function addToolbarButton(spec: ButtonSpec): ButtonHandle {
  const registration: Registration = { spec, label: spec.label, active: false, element: undefined };
  registrations.add(registration);
  start();
  place(registration);

  return {
    get element() {
      return registration.element;
    },
    setLabel: (label) => {
      registration.label = label;
      const text = registration.element?.querySelector("span");
      if (text) text.textContent = label;
      registration.element?.setAttribute("aria-label", label);
    },
    setActive: (active) => {
      registration.active = active;
      if (active && spec.area === "sidebar") {
        for (const other of registrations) {
          if (other !== registration && other.spec.area === "sidebar" && other.active) {
            other.active = false;
            if (other.element) {
              other.element.setAttribute("aria-pressed", "false");
              other.element.removeAttribute("data-bettergravity-active");
              other.element.className = TOOLBAR[other.spec.area].shape;
            }
          }
        }
      }
      const element = registration.element;
      if (!element) return;
      element.setAttribute("aria-pressed", String(active));
      if (active) {
        element.setAttribute("data-bettergravity-active", "true");
      } else {
        element.removeAttribute("data-bettergravity-active");
      }
      element.className = active ? `${TOOLBAR[spec.area].shape} ${CHROME.accent.success}` : TOOLBAR[spec.area].shape;
    },
    remove: () => {
      registrations.delete(registration);
      registration.element?.remove();
      registration.element = undefined;
    }
  };
}

/** Test seam: the observer is process-wide otherwise. */
export function resetToolbarButtons(): void {
  for (const registration of registrations) registration.element?.remove();
  registrations.clear();
  observer?.disconnect();
  observer = undefined;
  hideButtonTooltip();
  tipCtrl?.abort();
  tipCtrl = undefined;
  tipEl?.remove();
  tipEl = undefined;
}
