export interface LlmModelItem {
  id: string;
  name: string;
  description?: string;
  source?: 'api' | 'preset';
}

/**
 * Model mặc định khi chưa chọn, hoặc khi model đã chọn bị Google ngừng hỗ trợ.
 * Dùng alias `-latest`: Google tự trỏ sang bản Flash-Lite mới nhất, nên không bị "chết" khi một phiên bản bị ngừng.
 */
export const DEFAULT_LLM_MODEL = 'gemini-flash-lite-latest';

/** Gemini 1.x và tên cũ `gemini-pro` đã bị Google tắt: gọi vào chỉ nhận lỗi 404. */
export function isRetiredModel(model: string): boolean {
  const m = model.trim().toLowerCase().replace(/^models\//, '');
  return /^gemini-1(\.|-|$)/.test(m) || /^gemini-pro(-vision)?$/.test(m);
}

/** Model sẽ thực sự dùng: trống hoặc đã ngừng hỗ trợ thì về mặc định. */
export function effectiveModel(model: string | null | undefined): string {
  const m = (model ?? '').trim();
  return !m || isRetiredModel(m) ? DEFAULT_LLM_MODEL : m;
}

export const PRESET_LLM_MODELS: LlmModelItem[] = [
  { id: 'gemini-flash-lite-latest', name: 'gemini-flash-lite-latest (Mặc định — luôn là bản Flash-Lite mới nhất, nhanh & rẻ)', source: 'preset' },
  { id: 'gemini-flash-latest', name: 'gemini-flash-latest (Luôn là bản Flash mới nhất — trả lời kỹ hơn)', source: 'preset' },
  { id: 'gemini-2.5-flash', name: 'gemini-2.5-flash (Thế hệ mới 2025/2026 — Siêu tốc, tối ưu chi phí & Tool call)', source: 'preset' },
  { id: 'gemini-2.5-flash-lite', name: 'gemini-2.5-flash-lite (Siêu nhanh, chi phí thấp)', source: 'preset' },
  { id: 'gemini-2.5-pro', name: 'gemini-2.5-pro (Thế hệ mới 2025/2026 — Lập luận đa phương thức phức tạp)', source: 'preset' },
  { id: 'gemini-2.0-flash', name: 'gemini-2.0-flash (Thế hệ 2.0 — Function calling vượt trội, rất ổn định)', source: 'preset' },
  { id: 'gemini-2.0-flash-lite', name: 'gemini-2.0-flash-lite (Thế hệ 2.0 — Siêu nhẹ, độ trễ tối thiểu)', source: 'preset' },
  { id: 'claude-3-5-sonnet', name: 'claude-3-5-sonnet (Claude 3.5 Sonnet — Đỉnh cao lập luận & Tool calling)', source: 'preset' },
  { id: 'claude-3-5-haiku', name: 'claude-3-5-haiku (Claude 3.5 Haiku — Siêu tốc độ, thông minh)', source: 'preset' },
  { id: 'gpt-4o', name: 'gpt-4o (OpenAI GPT-4o — Đa phương thức thông minh)', source: 'preset' },
  { id: 'gpt-4o-mini', name: 'gpt-4o-mini (OpenAI GPT-4o Mini — Nhanh, nhẹ, tiết kiệm)', source: 'preset' },
];
