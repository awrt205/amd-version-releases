import { invoke } from '@tauri-apps/api/core';
import { subscribeTauriEvent } from '../utils/tauriEventListener';
import type {
  QwenBenchmarkRecord,
  QwenChatSendResponse,
  QwenConfig,
  QwenConversation,
  QwenDashboardState,
  QwenHardwareInfo,
  QwenLlamaEnginesOverview,
  QwenLlamaInstallStatus,
  QwenLocalModelsOverview,
  QwenMemoryItem,
  QwenMessage,
  QwenModelDownloadStatus,
  QwenProject,
  QwenServerStatus,
  QwenSkillItem,
  QwenStreamEventPayload,
} from '../types/qwen';

export const qwenService = {
  getDashboardState(): Promise<QwenDashboardState> {
    return invoke<QwenDashboardState>('qwen_get_dashboard_state');
  },
  saveConfig(config: QwenConfig): Promise<QwenConfig> {
    return invoke<QwenConfig>('qwen_save_config', { config });
  },
  detectHardware(): Promise<QwenHardwareInfo> {
    return invoke<QwenHardwareInfo>('qwen_detect_hardware');
  },
  getServerStatus(): Promise<QwenServerStatus> {
    return invoke<QwenServerStatus>('qwen_server_status');
  },
  startServer(): Promise<QwenServerStatus> {
    return invoke<QwenServerStatus>('qwen_server_start');
  },
  stopServer(): Promise<QwenServerStatus> {
    return invoke<QwenServerStatus>('qwen_server_stop');
  },
  listProjects(): Promise<QwenProject[]> {
    return invoke<QwenProject[]>('qwen_list_projects');
  },
  saveProject(params: {
    id?: number | null;
    name: string;
    instructions: string;
    folder: string;
  }): Promise<number> {
    return invoke<number>('qwen_save_project', {
      id: params.id ?? null,
      name: params.name,
      instructions: params.instructions,
      folder: params.folder,
    });
  },
  deleteProject(id: number): Promise<void> {
    return invoke<void>('qwen_delete_project', { id });
  },
  listConversations(projectId?: number | null, query?: string): Promise<QwenConversation[]> {
    return invoke<QwenConversation[]>('qwen_list_conversations', {
      projectId: projectId ?? null,
      query: query?.trim() || null,
    });
  },
  createConversation(projectId?: number | null, title?: string): Promise<number> {
    return invoke<number>('qwen_create_conversation', {
      projectId: projectId ?? null,
      title: title ?? null,
    });
  },
  renameConversation(convId: number, title: string): Promise<void> {
    return invoke<void>('qwen_rename_conversation', { convId, title });
  },
  deleteConversation(convId: number): Promise<void> {
    return invoke<void>('qwen_delete_conversation', { convId });
  },
  getMessages(convId: number): Promise<QwenMessage[]> {
    return invoke<QwenMessage[]>('qwen_get_messages', { convId });
  },
  sendChat(request: {
    streamId: string;
    convId?: number | null;
    projectId?: number | null;
    text: string;
    effort?: string;
    images?: Array<{ name: string; dataUrl: string }>;
    files?: Array<{ name: string; content: string }>;
  }): Promise<QwenChatSendResponse> {
    return invoke<QwenChatSendResponse>('qwen_chat_send', {
      request: {
        streamId: request.streamId,
        convId: request.convId ?? null,
        projectId: request.projectId ?? null,
        text: request.text,
        effort: request.effort ?? null,
        images: request.images ?? [],
        files: request.files ?? [],
      },
    });
  },
  stopChat(): Promise<void> {
    return invoke<void>('qwen_chat_stop');
  },
  compactConversation(convId: number): Promise<string> {
    return invoke<string>('qwen_compact_conversation', { convId });
  },
  listMemories(): Promise<QwenMemoryItem[]> {
    return invoke<QwenMemoryItem[]>('qwen_list_memories');
  },
  addMemory(text: string, drawer: string, dueDate?: string | null): Promise<number> {
    return invoke<number>('qwen_add_memory', {
      text,
      drawer,
      dueDate: dueDate || null,
    });
  },
  updateMemory(id: number, status?: string | null, drawer?: string | null): Promise<void> {
    return invoke<void>('qwen_update_memory', {
      id,
      status: status ?? null,
      drawer: drawer ?? null,
    });
  },
  deleteMemory(id: number): Promise<void> {
    return invoke<void>('qwen_delete_memory', { id });
  },
  listSkills(): Promise<QwenSkillItem[]> {
    return invoke<QwenSkillItem[]>('qwen_list_skills');
  },
  saveSkill(params: {
    name: string;
    description: string;
    steps: string;
    oldSlug?: string | null;
  }): Promise<QwenSkillItem> {
    return invoke<QwenSkillItem>('qwen_save_skill', {
      name: params.name,
      description: params.description,
      steps: params.steps,
      oldSlug: params.oldSlug ?? null,
    });
  },
  toggleSkill(slug: string, enabled: boolean): Promise<void> {
    return invoke<void>('qwen_toggle_skill', { slug, enabled });
  },
  deleteSkill(slug: string): Promise<void> {
    return invoke<void>('qwen_delete_skill', { slug });
  },
  runBenchmark(): Promise<QwenBenchmarkRecord> {
    return invoke<QwenBenchmarkRecord>('qwen_run_benchmark');
  },
  listLlamaEngines(): Promise<QwenLlamaEnginesOverview> {
    return invoke<QwenLlamaEnginesOverview>('qwen_list_llama_engines');
  },
  getLlamaInstallStatus(): Promise<QwenLlamaInstallStatus> {
    return invoke<QwenLlamaInstallStatus>('qwen_get_llama_install_status');
  },
  installLlamaServer(variant: string): Promise<QwenLlamaInstallStatus> {
    return invoke<QwenLlamaInstallStatus>('qwen_install_llama_server', { variant });
  },
  cancelLlamaInstall(): Promise<void> {
    return invoke<void>('qwen_cancel_llama_install');
  },
  selectLlamaEngine(variant: string): Promise<QwenConfig> {
    return invoke<QwenConfig>('qwen_select_llama_engine', { variant });
  },
  uninstallLlamaEngine(variant: string): Promise<QwenLlamaEnginesOverview> {
    return invoke<QwenLlamaEnginesOverview>('qwen_uninstall_llama_engine', { variant });
  },
  listLocalModels(): Promise<QwenLocalModelsOverview> {
    return invoke<QwenLocalModelsOverview>('qwen_list_local_models');
  },
  downloadGgufModel(presetId: string): Promise<QwenModelDownloadStatus> {
    return invoke<QwenModelDownloadStatus>('qwen_download_gguf_model', { presetId });
  },
  cancelModelDownload(): Promise<void> {
    return invoke<void>('qwen_cancel_model_download');
  },
  subscribeModelDownloadProgress(
    handler: (payload: QwenModelDownloadStatus) => void,
  ): () => void {
    return subscribeTauriEvent<QwenModelDownloadStatus>(
      'qwen://model-download-progress',
      (event) => {
        if (event.payload) handler(event.payload);
      },
    );
  },
  subscribeStream(handler: (payload: QwenStreamEventPayload) => void): () => void {
    return subscribeTauriEvent<QwenStreamEventPayload>('qwen://stream', (event) => {
      if (event.payload) handler(event.payload);
    });
  },
  subscribeLlamaInstallProgress(
    handler: (payload: QwenLlamaInstallStatus) => void,
  ): () => void {
    return subscribeTauriEvent<QwenLlamaInstallStatus>(
      'qwen://llama-install-progress',
      (event) => {
        if (event.payload) handler(event.payload);
      },
    );
  },
};
