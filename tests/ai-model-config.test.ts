import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ settings: {} as Record<string, unknown> }));
vi.mock('@/server/modules/settings/service', () => ({
  getSetting: async (key: string, fallback: unknown) => (key in h.settings ? h.settings[key] : fallback),
}));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { DEFAULT_LLM_MODEL, PRESET_LLM_MODELS, effectiveModel, isRetiredModel } from '@/lib/llm-models';
import { getAiApiKey, getAiModel } from '@/server/modules/settings/ai-config';
import { isModelNotFound, nextFallbackModel } from '@/server/modules/zalo/ai-agent';

describe('model AI đã bị Google ngừng hỗ trợ', () => {
  it('nhận ra Gemini 1.x và tên cũ gemini-pro', () => {
    for (const m of ['gemini-1.5-flash', 'gemini-1.5-pro', 'gemini-1.5-flash-8b', 'models/gemini-1.0-pro', 'gemini-pro']) {
      expect(isRetiredModel(m)).toBe(true);
    }
    for (const m of ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-flash-lite-latest', 'gpt-4o', 'claude-3-5-sonnet']) {
      expect(isRetiredModel(m)).toBe(false);
    }
  });

  it('trống hoặc đã ngừng thì dùng model mặc định, còn lại giữ nguyên', () => {
    expect(effectiveModel('')).toBe(DEFAULT_LLM_MODEL);
    expect(effectiveModel(undefined)).toBe(DEFAULT_LLM_MODEL);
    expect(effectiveModel('gemini-1.5-flash')).toBe(DEFAULT_LLM_MODEL);
    expect(effectiveModel('gpt-4o-mini')).toBe('gpt-4o-mini');
    expect(isRetiredModel(DEFAULT_LLM_MODEL)).toBe(false);
  });

  it('danh sách gợi ý không còn model đã ngừng', () => {
    expect(PRESET_LLM_MODELS.filter((m) => isRetiredModel(m.id))).toEqual([]);
  });
});

describe('cấu hình AI dùng chung', () => {
  beforeEach(() => {
    h.settings = {};
    vi.unstubAllEnvs();
  });

  it('khoá trong Cài đặt thắng biến môi trường; trống mới dùng biến môi trường', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'env-key');
    h.settings['ai.geminiApiKey'] = 'ui-key';
    expect(await getAiApiKey()).toBe('ui-key');
    h.settings['ai.geminiApiKey'] = '';
    expect(await getAiApiKey()).toBe('env-key');
  });

  it('model đã lưu là gemini-1.5-flash thì trợ lý chạy bằng model mặc định', async () => {
    h.settings['ai.model'] = 'gemini-1.5-flash';
    expect(await getAiModel()).toBe(DEFAULT_LLM_MODEL);
    h.settings['ai.model'] = 'gemini-2.0-flash';
    expect(await getAiModel()).toBe('gemini-2.0-flash');
  });
});

describe('trợ lý Zalo tự chuyển model khi model không còn', () => {
  it('chỉ coi 404 về model là "model không còn"', () => {
    expect(isModelNotFound(404, 'models/gemini-1.5-flash is not found for API version v1main')).toBe(true);
    expect(isModelNotFound(404, '<html>Page missing</html>')).toBe(false);
    expect(isModelNotFound(400, 'model not found')).toBe(false);
  });

  it('chọn model Gemini dự phòng khác model đang lỗi; nhà cung cấp khác thì không đổi', () => {
    expect(DEFAULT_LLM_MODEL).toBe('gemini-flash-lite-latest');
    expect(nextFallbackModel('gemini-1.5-flash')).toBe('gemini-flash-lite-latest');
    expect(nextFallbackModel('gemini-flash-lite-latest')).toBe('gemini-flash-latest');
    expect(nextFallbackModel('gpt-4o')).toBeNull();
    expect(nextFallbackModel('claude-3-5-sonnet')).toBeNull();
  });
});
