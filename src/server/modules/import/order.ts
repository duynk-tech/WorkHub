/**
 * Sắp nhân viên sao cho quản lý (nếu nằm cùng file) được ghi trước cấp dưới.
 * Các dòng tạo thành vòng lặp quản lý được trả riêng để báo lỗi.
 */
export function orderByManager<R extends { data: { code: string; managerCode?: string } }>(rows: R[]): { ordered: R[]; cyclic: R[] } {
  const left = new Map(rows.map((r) => [r.data.code.toLowerCase(), r]));
  const ordered: R[] = [];
  for (let progressed = true; progressed && left.size; ) {
    progressed = false;
    for (const [code, r] of left) {
      const manager = r.data.managerCode?.toLowerCase();
      if (manager && left.has(manager)) continue;
      ordered.push(r);
      left.delete(code);
      progressed = true;
    }
  }
  return { ordered, cyclic: [...left.values()] };
}

/** Dò theo mã hoặc tên (không phân biệt hoa thường); trùng tên thì yêu cầu dùng mã. */
export function findByCodeOrName<T extends { id: number; code: string; name: string }>(
  items: T[], value: string, label: string,
): { item: T } | { error: string } {
  const v = value.trim().toLowerCase();
  const byCode = items.find((i) => i.code.toLowerCase() === v);
  if (byCode) return { item: byCode };
  const byName = items.filter((i) => i.name.trim().toLowerCase() === v);
  if (byName.length === 1) return { item: byName[0] };
  return { error: byName.length ? `${label} "${value}" có nhiều kết quả trùng tên — hãy dùng mã` : `Không tìm thấy ${label.toLowerCase()} "${value}"` };
}
