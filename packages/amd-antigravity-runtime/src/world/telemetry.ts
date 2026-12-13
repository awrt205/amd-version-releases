import type { AmdLivePublishPayload, AmdLiveTelemetry } from "../protocol.js";
import { resolveBridge } from "./bridge.js";

export interface PluginTelemetry {
  read(conversationId?: string): Promise<AmdLiveTelemetry | undefined>;
  publishLive(payload: AmdLivePublishPayload): Promise<{ todayTokens: number; todayTurns: number } | undefined>;
  onChanged(listener: (snapshot: AmdLiveTelemetry) => void): () => void;
}

const listeners = new Set<(snapshot: AmdLiveTelemetry) => void>();
let subscribed = false;

function subscribeOnce(): void {
  if (subscribed) return;
  subscribed = true;
  resolveBridge()?.onTelemetryChanged?.((snapshot) => {
    for (const listener of [...listeners]) {
      try {
        listener(snapshot);
      } catch {
        // Keep other listeners running.
      }
    }
  });
}

export function createTelemetryTools(track: (cleanup: () => void) => void): PluginTelemetry {
  subscribeOnce();
  return {
    read: async (conversationId?: string) => {
      const bridge = resolveBridge();
      if (!bridge?.telemetryRead) return undefined;
      return bridge.telemetryRead(conversationId).catch(() => undefined);
    },
    publishLive: async (payload: AmdLivePublishPayload) => {
      const bridge = resolveBridge();
      if (!bridge?.telemetryPublishLive) return undefined;
      return bridge.telemetryPublishLive(payload).catch(() => undefined);
    },
    onChanged: (listener) => {
      listeners.add(listener);
      const remove = () => void listeners.delete(listener);
      track(remove);
      return remove;
    }
  };
}
