import { getSetting } from '@/server/modules/settings/service';
import { effectiveModel } from '@/lib/llm-models';

/**
 * Cấu hình AI dùng chung cho mọi nơi gọi AI (trợ lý Zalo, chat 3D, dựng hình 3D, màn Tích hợp).
 * Quy tắc duy nhất: giá trị lưu trong Cài đặt → Tích hợp thắng; trống (hoặc không giải mã được) mới dùng biến môi trường.
 * Không import server-only: trợ lý Zalo còn chạy trong job dưới tsx.
 */
export async function getAiApiKey(): Promise<string> {
  return ((await getSetting<string>('ai.geminiApiKey', '')) || process.env.GEMINI_API_KEY || '').trim();
}

export async function getAiBaseUrl(): Promise<string> {
  return ((await getSetting<string>('ai.baseUrl', '')) || process.env.AI_BASE_URL || '').trim();
}

/** Model cho trợ lý: trống hoặc đã bị Google ngừng (vd. gemini-1.5-flash) thì dùng model mặc định. */
export async function getAiModel(): Promise<string> {
  return effectiveModel((await getSetting<string>('ai.model', '')) || process.env.GEMINI_MODEL);
}
