import { CODEX_PELICAN_DEFAULT_PROMPT } from '../../../types/codexPelican.ts';
import { SCORED_BENCHMARKS, SELECTABLE_SCORED_BENCHMARKS } from './benchmarks/benchmarkCases.ts';
import type { ScoredBenchmark } from './benchmarks/benchmarkTypes.ts';

// Fixed benchmark data: keep the same language and wording across accounts and UI locales.
// Reference answers are UI-only and must never be appended to the request.
export const CANDY_REASONING_PROMPT = `Không tìm kiếm tài liệu, hãy tự suy nghĩ:

Trong túi có ba vị kẹo — táo, đào, dưa hấu. Mỗi vị lại có hai hình dạng: hình tròn và ngôi sao năm cánh. Khi sờ kẹo, có thể phân biệt hình dạng bằng cảm giác tay, nhưng không phân biệt được vị.

Số lượng từng vị và hình dạng như sau:
Hình dạng | Táo | Đào | Dưa hấu
Hình tròn | 7 | 9 | 8
Ngôi sao năm cánh | 7 | 6 | 4

Câu hỏi là: cần lấy ít nhất bao nhiêu viên để chắc chắn trong tay có đồng thời một cặp «táo hình tròn + đào ngôi sao năm cánh» hoặc «táo ngôi sao năm cánh + đào hình tròn»?

Được phép chọn lấy theo hình dạng, mỗi viên lấy ra không hoàn lại, không thể chọn theo vị và cũng không thể biết vị sau khi lấy ra. Hãy nêu số lượng ít nhất, cách lấy đảm bảo thành công và lý do vì sao số lượng ít hơn không thể đảm bảo thành công. Trả lời bằng văn bản thuần, không tạo HTML.`;

export const PELICAN_BENCHMARKS: Readonly<Record<string, string>> = {
  animation: CODEX_PELICAN_DEFAULT_PROMPT,
  candy: CANDY_REASONING_PROMPT,
  ...Object.fromEntries(SCORED_BENCHMARKS.map((entry) => [entry.id, entry.prompt])),
  custom: '',
};

// Selection and lookup are separate: retiring a case never rewrites saved prompts.
export const PELICAN_BENCHMARK_IDS = ['animation', 'candy', ...SELECTABLE_SCORED_BENCHMARKS.map((entry) => entry.id), 'custom'];

export type PelicanBenchmark = keyof typeof PELICAN_BENCHMARKS;

export function pelicanBenchmark(prompt: string): PelicanBenchmark {
  return Object.keys(PELICAN_BENCHMARKS).find((id) => id !== 'custom' && PELICAN_BENCHMARKS[id] === prompt) ?? 'custom';
}

export function scoredPelicanBenchmark(prompt: string): ScoredBenchmark | undefined {
  return SCORED_BENCHMARKS.find((entry) => entry.prompt === prompt);
}

export function pelicanBenchmarkLabel(id: string, t: (key: string, options?: { number?: number }) => string): string {
  const benchmark = SCORED_BENCHMARKS.find((entry) => entry.id === id) as ScoredBenchmark | undefined;
  return benchmark ? `${benchmark.suite} · ${t(benchmark.labelKey, { number: benchmark.labelNumber })}` : t(`pelican.benchmarks.${id}`);
}
