'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Plus, Sparkles, Trash2, AlertTriangle, Repeat } from 'lucide-react';
import { AsyncState, Badge, Button, Card, CardBody, CardHeader, CardTitle, Checkbox, EmptyState, Field, Input, Select } from '@/components/ui';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';
import {
  listHolidaysAction, previewHolidayPlanAction, applyHolidayPlanAction, saveHolidayDayAction, deleteHolidayDayAction,
  type HolidayRow,
} from '@/server/modules/settings/holiday-actions';

const KIND: Record<string, { label: string; tone: 'success' | 'info' | 'warning' }> = {
  HOLIDAY: { label: 'Nghỉ lễ', tone: 'success' },
  COMPENSATORY: { label: 'Nghỉ bù', tone: 'info' },
  MAKEUP_WORKDAY: { label: 'Đi làm bù', tone: 'warning' },
};
const WD = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const fmt = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${WD[d.getUTCDay()]}, ${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
};

type Planned = Awaited<ReturnType<typeof previewHolidayPlanAction>>['plan'][number];
const emptyForm = { date: '', name: '', kind: 'HOLIDAY', isPaid: true, recurring: false, note: '' };

/**
 * Lịch nghỉ theo năm. Ngày lễ đổi mỗi năm (Tết, Giỗ Tổ theo âm lịch; nghỉ bù; làm bù)
 * nên không lặp tự động: mỗi năm bấm "Tạo lịch năm …" để hệ thống gợi ý, đối chiếu
 * thông báo của Chính phủ rồi xác nhận. Ngày riêng công ty đánh dấu "lặp hằng năm".
 */
export function HolidayManager({ initialYear }: { initialYear: number }) {
  const toast = useToast();
  const [year, setYear] = useState(initialYear);
  const [rows, setRows] = useState<HolidayRow[] | null>(null);
  const [pending, startTransition] = useTransition();
  const [plan, setPlan] = useState<Planned[] | null>(null);
  const [planSource, setPlanSource] = useState<'official' | 'computed'>('computed');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<{ id: number | null } | null>(null);
  const [form, setForm] = useState(emptyForm);

  const [loadError, setLoadError] = useState(false);
  const requestId = useRef(0);
  // Chỉ nhận kết quả của lần tải mới nhất, để đổi năm nhanh không hiện nhầm lịch năm cũ
  const load = useCallback(() => {
    const id = ++requestId.current;
    setRows(null);
    setLoadError(false);
    listHolidaysAction(year)
      .then((r) => { if (id === requestId.current) setRows(r); })
      .catch(() => { if (id === requestId.current) setLoadError(true); });
  }, [year]);
  useEffect(load, [load]);

  const stats = useMemo(() => {
    const r = rows ?? [];
    return { off: r.filter((x) => x.kind !== 'MAKEUP_WORKDAY').length, makeup: r.filter((x) => x.kind === 'MAKEUP_WORKDAY').length };
  }, [rows]);

  const openPlan = () => startTransition(async () => {
    const r = await previewHolidayPlanAction(year);
    if (!r.ok) { toast.error(r.message ?? 'Không tạo được gợi ý'); return; }
    setPlan(r.plan);
    setPlanSource(r.source ?? 'computed');
    setPicked(new Set(r.plan.filter((p) => !p.exists).map((p) => p.date)));
  });

  const applyPlan = () => startTransition(async () => {
    const days = (plan ?? []).filter((p) => picked.has(p.date) && !p.exists).map(({ date, name, kind, source, note }) => ({ date, name, kind, source, note }));
    const r = await applyHolidayPlanAction(year, days);
    if (r.ok) { toast.success(r.message); setPlan(null); load(); } else toast.error(r.message);
  });

  const openEdit = (h?: HolidayRow) => {
    setForm(h ? { date: h.date, name: h.name, kind: h.kind, isPaid: h.isPaid, recurring: h.source === 'COMPANY', note: h.note ?? '' } : { ...emptyForm, date: `${year}-` });
    setEdit({ id: h?.id ?? null });
  };
  const saveEdit = () => startTransition(async () => {
    const r = await saveHolidayDayAction(edit?.id ?? null, {
      date: form.date, name: form.name, kind: form.kind, isPaid: form.isPaid, note: form.note || null,
      source: form.recurring ? 'COMPANY' : 'LAW',
    });
    if (r.ok) { toast.success(r.message); setEdit(null); load(); } else toast.error(r.message);
  });
  const remove = (h: HolidayRow) => startTransition(async () => {
    const r = await deleteHolidayDayAction(h.id);
    if (r.ok) { toast.success(r.message); load(); } else toast.error(r.message);
  });

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Lịch nghỉ lễ năm {year}</CardTitle>
          <div className="card-subtitle">
            {rows ? `${stats.off} ngày nghỉ${stats.makeup ? ` · ${stats.makeup} ngày đi làm bù` : ''}` : loadError ? 'Chưa tải được' : 'Đang tải…'} — loại khỏi ngày phép và bảng công
          </div>
        </div>
        <div className="toolbar">
          <div className="row" style={{ gap: 4 }}>
            <Button size="sm" variant="ghost" iconOnly aria-label="Năm trước" onClick={() => setYear((y) => y - 1)}><ChevronLeft /></Button>
            <strong className="tnum" style={{ minWidth: 44, textAlign: 'center' }}>{year}</strong>
            <Button size="sm" variant="ghost" iconOnly aria-label="Năm sau" onClick={() => setYear((y) => y + 1)}><ChevronRight /></Button>
          </div>
          <Button size="sm" variant="secondary" onClick={() => openEdit()}><Plus /> Thêm ngày</Button>
          <Button size="sm" variant="primary" onClick={openPlan} loading={pending && !plan}><Sparkles /> Tạo lịch năm {year}</Button>
        </div>
      </CardHeader>
      <CardBody style={{ padding: rows && rows.length ? 0 : undefined }}>
        <AsyncState
          loading={rows === null}
          error={loadError ? `Không tải được lịch nghỉ năm ${year}` : null}
          onRetry={load}
          empty={rows?.length === 0}
          emptyState={<EmptyState
            icon={<CalendarDays size={20} />}
            title={`Chưa có lịch nghỉ năm ${year}`}
            description="Bấm “Tạo lịch năm” — hệ thống tự tính Tết, Giỗ Tổ theo âm lịch, ngày nghỉ bù và chép ngày riêng của công ty để bạn xác nhận."
          />}
        >
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Ngày</th><th>Tên</th><th>Loại</th><th>Lương</th><th style={{ width: 80 }} /></tr></thead>
            <tbody>
              {rows?.map((h) => (
                <tr key={h.id}>
                  <td className="tnum" style={{ whiteSpace: 'nowrap' }}>{fmt(h.date)}</td>
                  <td>
                    <button type="button" onClick={() => openEdit(h)} style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 500, color: 'var(--text-strong)', textAlign: 'left' }}>
                      {h.name}
                    </button>
                    {h.source === 'COMPANY' && <Badge tone="outline" style={{ marginLeft: 6 }}><Repeat size={10} /> Hằng năm</Badge>}
                    {h.note && <div className="hint">{h.note}</div>}
                  </td>
                  <td><Badge tone={(KIND[h.kind] ?? KIND.HOLIDAY).tone}>{(KIND[h.kind] ?? KIND.HOLIDAY).label}</Badge></td>
                  <td className="hint">{h.kind === 'MAKEUP_WORKDAY' ? '—' : h.isPaid ? 'Có lương' : 'Không lương'}</td>
                  <td><Button size="sm" variant="ghost" iconOnly aria-label="Xoá" onClick={() => remove(h)} disabled={pending}><Trash2 /></Button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </AsyncState>
      </CardBody>

      {/* Bản gợi ý lịch nghỉ cả năm */}
      <Modal
        open={plan !== null}
        onClose={() => setPlan(null)}
        title={`Gợi ý lịch nghỉ năm ${year}`}
        description={planSource === 'official'
          ? 'Lấy từ lịch ngày lễ Việt Nam (Google) — đã gồm ngày nghỉ Tết, nghỉ bù và đi làm bù theo thông báo của Chính phủ. Kiểm tra lại rồi lưu.'
          : 'Chưa có lịch chính thức cho năm này: Tết, Giỗ Tổ được tính theo âm lịch, lễ trùng ngày nghỉ tuần được nghỉ bù. Ngày có dấu ⚠ cần đối chiếu thông báo của Chính phủ.'}
        size="lg"
        footer={
          <>
            <span className="hint" style={{ marginRight: 'auto' }}>Đã chọn {(plan ?? []).filter((p) => picked.has(p.date) && !p.exists).length} ngày</span>
            <Button variant="secondary" onClick={() => setPlan(null)}>Hủy</Button>
            <Button variant="primary" onClick={applyPlan} loading={pending}>Thêm vào lịch</Button>
          </>
        }
      >
        <div className="table-wrap">
          <table className="table table-compact">
            <tbody>
              {(plan ?? []).map((p) => (
                <tr key={p.date} style={{ opacity: p.exists ? 0.5 : 1 }}>
                  <td style={{ width: 32 }}>
                    <Checkbox
                      checked={p.exists || picked.has(p.date)}
                      disabled={p.exists}
                      onChange={() => setPicked((cur) => { const n = new Set(cur); if (n.has(p.date)) n.delete(p.date); else n.add(p.date); return n; })}
                      aria-label={p.name}
                    />
                  </td>
                  <td className="tnum" style={{ whiteSpace: 'nowrap' }}>{fmt(p.date)}</td>
                  <td>
                    {p.name}
                    {p.needsConfirm && <span title={p.note ?? 'Cần xác nhận'} style={{ color: 'var(--warning)', marginLeft: 6 }}><AlertTriangle size={12} style={{ verticalAlign: -1 }} /></span>}
                    {p.exists && <span className="hint"> · đã có</span>}
                  </td>
                  <td><Badge tone={KIND[p.kind].tone}>{p.source === 'COMPANY' ? 'Riêng công ty' : KIND[p.kind].label}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint" style={{ margin: '10px 0 0' }}>
          Chính phủ đổi ngày làm việc (đi làm bù thứ Bảy) thì thêm bằng nút “Thêm ngày” → loại “Đi làm bù”.
        </p>
      </Modal>

      {/* Thêm / sửa một ngày */}
      <Modal
        open={edit !== null}
        onClose={() => setEdit(null)}
        title={edit?.id ? 'Sửa ngày' : 'Thêm ngày vào lịch'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(null)}>Hủy</Button>
            <Button variant="primary" onClick={saveEdit} loading={pending}>Lưu</Button>
          </>
        }
      >
        <div className="grid-collapse" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Field label="Ngày" required>
            <Input type="date" value={form.date.length === 10 ? form.date : ''} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
          <Field label="Loại">
            <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
              <option value="HOLIDAY">Nghỉ lễ</option>
              <option value="COMPENSATORY">Nghỉ bù</option>
              <option value="MAKEUP_WORKDAY">Đi làm bù (ngày nghỉ tuần thành ngày làm)</option>
            </Select>
          </Field>
          <Field label="Tên" required className="span-2">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={form.kind === 'MAKEUP_WORKDAY' ? 'vd: Làm bù cho ngày 16/2' : 'vd: Mùng 1 Tết Nguyên Đán'} />
          </Field>
          <Field label="Ghi chú" className="span-2">
            <Input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="vd: Theo Thông báo số …/TB-BLĐTBXH" />
          </Field>
          {form.kind !== 'MAKEUP_WORKDAY' && (
            <label className="row" style={{ gap: 9, fontSize: 13 }}>
              <Checkbox checked={form.isPaid} onChange={(e) => setForm({ ...form, isPaid: e.target.checked })} /> Có hưởng lương
            </label>
          )}
          {form.kind === 'HOLIDAY' && (
            <label className="row" style={{ gap: 9, fontSize: 13 }}>
              <Checkbox checked={form.recurring} onChange={(e) => setForm({ ...form, recurring: e.target.checked })} />
              Ngày riêng công ty — tự gợi ý lại các năm sau
            </label>
          )}
        </div>
      </Modal>
    </Card>
  );
}
