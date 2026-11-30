import { describe, it, expect } from 'vitest';
import { resolveProfileTab } from '@/lib/profile-tabs';

describe('resolveProfileTab', () => {
  it('mặc định là Tổng quan', () => {
    expect(resolveProfileTab({})).toBe('overview');
    expect(resolveProfileTab({ tab: 'khong-co' })).toBe('overview');
  });
  it('nhận ?tab hợp lệ trước mọi thứ khác', () => {
    expect(resolveProfileTab({ tab: 'devices', google: 'linked', hash: '#password' })).toBe('devices');
  });
  it('quay về từ liên kết Google thì mở Bảo mật', () => {
    expect(resolveProfileTab({ google: 'linked' })).toBe('security');
  });
  it('link cũ dạng anchor vẫn mở đúng tab', () => {
    expect(resolveProfileTab({ hash: '#password' })).toBe('security');
    expect(resolveProfileTab({ hash: '#security-section' })).toBe('notifications');
    expect(resolveProfileTab({ hash: '#toString' })).toBe('overview');
  });
});
