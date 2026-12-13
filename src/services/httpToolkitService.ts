import { invoke } from '@tauri-apps/api/core';

export interface HttpCapturedEntry {
  id: string;
  source: string;
  startedAtMs: number;
  ttfbMs: number;
  durationMs: number;
  method: string;
  protocol: string;
  url: string;
  host: string;
  path: string;
  rpcMethod: string;
  statusCode: number;
  statusText: string;
  ok: boolean;
  errorMessage: string;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBodyPreview: string;
  responseBodyPreview: string;
  requestBytes: number;
  responseBytes: number;
  isStreaming: boolean;
}

export interface HttpEntrySummary {
  id: string;
  source: string;
  startedAtMs: number;
  ttfbMs: number;
  durationMs: number;
  method: string;
  protocol: string;
  url: string;
  host: string;
  path: string;
  rpcMethod: string;
  statusCode: number;
  statusText: string;
  ok: boolean;
  errorMessage: string;
  requestBytes: number;
  responseBytes: number;
  isStreaming: boolean;
  contentType: string;
}

export interface HttpToolkitStatus {
  tapEnabled: boolean;
  ingestUrl: string;
  ingestRunning: boolean;
  bridgePath: string;
  proxyEnabled: boolean;
  proxyRunning: boolean;
  proxyPort: number;
  proxyAddress: string;
  deepMitm: boolean;
  caInstalled: boolean;
  caCertPath: string;
  caSubject: string;
  bypassedHosts: string[];
  totalCaptured: number;
  lastEventAtMs: number;
}

export interface HttpToolkitStats {
  totalRequests: number;
  okCount: number;
  warnCount: number;
  errorCount: number;
  streamingCount: number;
  successRate: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  avgTtfbMs: number;
  totalReqBytes: number;
  totalResBytes: number;
}

export interface HttpTimeBucket {
  label: string;
  okCount: number;
  warnCount: number;
  errorCount: number;
  avgLatencyMs: number;
  totalBytes: number;
}

export interface HttpEndpointMetric {
  endpoint: string;
  host: string;
  protocol: string;
  count: number;
  okCount: number;
  errorCount: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  totalBytes: number;
}

export interface HttpToolkitQueryFilter {
  search?: string;
  method?: string;
  statusFilter?: string;
  sourceFilter?: string;
  limit?: number;
}

export interface HttpToolkitQueryResponse {
  status: HttpToolkitStatus;
  stats: HttpToolkitStats;
  timeSeries: HttpTimeBucket[];
  topEndpoints: HttpEndpointMetric[];
  entries: HttpEntrySummary[];
  totalMatched: number;
}

export interface HttpEntryDetailResponse {
  entry: HttpCapturedEntry;
  curlMasked: string;
  curlRaw: string;
}

export interface HttpCaActionResult {
  ok: boolean;
  caInstalled: boolean;
  caCertPath: string;
  message: string;
}

export async function getHttpToolkitStatus(forceCaCheck = false): Promise<HttpToolkitStatus> {
  return invoke<HttpToolkitStatus>('http_toolkit_get_status', { forceCaCheck });
}

export async function setHttpToolkitCapture(params: {
  tapEnabled: boolean;
  proxyEnabled: boolean;
  deepMitm: boolean;
  proxyPort?: number;
}): Promise<HttpToolkitStatus> {
  return invoke<HttpToolkitStatus>('http_toolkit_set_capture', {
    tapEnabled: params.tapEnabled,
    proxyEnabled: params.proxyEnabled,
    deepMitm: params.deepMitm,
    proxyPort: params.proxyPort ?? null,
  });
}

export async function queryHttpToolkitEntries(
  filter: HttpToolkitQueryFilter = {},
): Promise<HttpToolkitQueryResponse> {
  return invoke<HttpToolkitQueryResponse>('http_toolkit_query_entries', { filter });
}

export async function getHttpToolkitEntryDetail(id: string): Promise<HttpEntryDetailResponse> {
  return invoke<HttpEntryDetailResponse>('http_toolkit_get_entry_detail', { id });
}

export async function clearHttpToolkitEntries(): Promise<HttpToolkitStatus> {
  return invoke<HttpToolkitStatus>('http_toolkit_clear_entries');
}

export async function exportHttpToolkitHar(savePath: string): Promise<string> {
  return invoke<string>('http_toolkit_export_har', { savePath });
}

export async function installHttpToolkitCaCert(): Promise<HttpCaActionResult> {
  return invoke<HttpCaActionResult>('http_toolkit_install_ca_cert');
}

export async function uninstallHttpToolkitCaCert(): Promise<HttpCaActionResult> {
  return invoke<HttpCaActionResult>('http_toolkit_uninstall_ca_cert');
}
