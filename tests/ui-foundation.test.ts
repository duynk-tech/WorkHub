import { createElement as h } from 'react';
import { renderToStaticMarkup as render } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AsyncState, Field, Input, PriceInput, SearchableSelect, StatusBadge } from '@/components/ui';
import { EQUIPMENT_STATUSES } from '@/server/modules/equipment/types';

const attr = (html: string, name: string) => html.match(new RegExp(` ${name}="([^"]*)"`))?.[1];
const field = (props: Record<string, unknown>, ...children: React.ReactNode[]) =>
  render(h(Field, props as never, ...children));

describe('Field', () => {
  it('nối nhãn, lỗi và trạng thái bắt buộc với ô nhập', () => {
    const html = field({ label: 'Tên', required: true, error: 'Chưa nhập tên' }, h(Input));
    const input = html.match(/<input[^>]*>/)![0];
    expect(attr(input, 'id')).toBe(attr(html, 'for'));
    expect(attr(input, 'aria-invalid')).toBe('true');
    expect(attr(input, 'aria-required')).toBe('true');
    expect(html).toContain(`<span id="${attr(input, 'aria-describedby')}" role="alert"`);
  });

  it('giữ id và tên riêng đã khai báo', () => {
    const html = field({ label: 'Tên' }, h(Input, { id: 'ten', 'aria-label': 'Tên khách' }));
    expect(attr(html, 'for')).toBe('ten');
    expect(html.match(/<input[^>]*>/)![0]).not.toContain('aria-labelledby');
  });

  it('dùng được với ô giá và ô chọn có tìm kiếm', () => {
    const price = field({ label: 'Giá' }, h(PriceInput, { value: 1000 }));
    expect(attr(price.match(/<input[^>]*>/)![0], 'id')).toBe(attr(price, 'for'));
    const select = field({ label: 'Kho', error: 'Chọn kho' }, h(SearchableSelect, { value: '', onChange: () => {}, options: [] }));
    const box = select.match(/<div[^>]*role="combobox"[^>]*>/)![0];
    expect(attr(box, 'id')).toBe(attr(select, 'for'));
    expect(attr(box, 'aria-invalid')).toBe('true');
    expect(attr(box, 'aria-labelledby')).toBeTruthy();
  });

  it('nhiều ô thì đặt tên cho cả nhóm, không gắn nhãn nhầm ô', () => {
    const html = field({ label: 'Khoảng ngày' }, h(Input, { key: 1 }), h(Input, { key: 2 }));
    expect(html).toContain('role="group"');
    expect(html).not.toContain('<label');
  });
});

describe('StatusBadge', () => {
  it.each([['IN_STOCK', 'Lưu kho (Sẵn sàng)'], ['LIQUIDATED', 'Đã thanh lý'], ['MA_LA', 'MA_LA'], ['toString', 'toString']])(
    '%s hiện đúng là "%s"', (value, label) => {
      expect(render(h(StatusBadge, { map: EQUIPMENT_STATUSES, value }))).toContain(`>${label}<`);
    });
});

describe('AsyncState', () => {
  it('lỗi không bao giờ hiện thành "không có dữ liệu"', () => {
    const html = render(h(AsyncState, { loading: false, error: 'Không tải được', onRetry: () => {}, empty: true, emptyState: 'Trống', children: 'Dữ liệu' }));
    expect(html).toContain('Không tải được');
    expect(html).toContain('Thử lại');
    expect(html).not.toContain('Trống');
  });
});
