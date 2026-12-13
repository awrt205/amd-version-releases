import type { AmdSwarmGitCheckResult, AmdSwarmReadOptions, AmdSwarmSnapshot } from "../protocol.js";
import { resolveBridge } from "./bridge.js";

export interface PluginSwarm {
  read(conversationId: string, options?: AmdSwarmReadOptions): Promise<AmdSwarmSnapshot | undefined>;
  checkGit(workspacePath: string): Promise<AmdSwarmGitCheckResult>;
}

export function createSwarmTools(): PluginSwarm {
  return {
    read: async (conversationId: string, options?: AmdSwarmReadOptions) => {
      const bridge = resolveBridge();
      if (!bridge?.swarmRead) return undefined;
      return bridge.swarmRead(conversationId, options).catch(() => undefined);
    },
    checkGit: async (workspacePath: string) => {
      const bridge = resolveBridge();
      if (!bridge?.swarmCheckGit) return { isGit: false };
      return bridge.swarmCheckGit(workspacePath).catch(() => ({ isGit: false }));
    }
  };
}
