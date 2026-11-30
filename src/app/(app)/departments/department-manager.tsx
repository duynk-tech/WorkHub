'use client';

import { pressable } from '@/lib/pressable';
import { useMemo, useState, useTransition, type ReactNode } from 'react';
import {
  ChevronRight, Plus, Pencil, Trash2, Users, Building2, Layers, UserX,
  Wrench, Hash, Network,
} from 'lucide-react';
import type { DepartmentNode } from '@/server/modules/org/department-service';
import {
  saveDepartmentAction, deleteDepartmentAction, repairTreeAction, type DepartmentFormInput,
} from '@/server/modules/org/department-actions';
import {
  Button, Card, CardBody, CardHeader, CardTitle, Badge, Field, Input, Select, SearchableSelect, Textarea,
  StatCard, EmptyState, SearchInput, Avatar, Switch, Divider,
} from '@/components/ui';
import { Modal, ConfirmDialog } from '@/components/ui/modal';
import { useToast } from '@/components/ui/toast';
import { slugifyCode } from '@/lib/utils';

interface EmployeeLite { id: number; fullName: string; code: string; departmentId: number | null }

interface Props {
  tree: DepartmentNode[];
  employees: EmployeeLite[];
  stats: { total: number; maxLevel: number; employees: number; withoutManager: number };
  canManage: boolean;
  icon: ReactNode;
}

const emptyForm: DepartmentFormInput = {
  code: '', name: '', parentId: null, managerId: null,
  email: '', phone: '', costCenter: '', description: '', sortOrder: 0, isActive: true,
};

function flatten(nodes: DepartmentNode[], out: DepartmentNode[] = []) {
  for (const n of nodes) { out.push(n); flatten(n.children, out); }
  return out;
}

export function DepartmentManager({ tree, employees, stats, canManage }: Props) {
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<DepartmentNode | null>(flatten(tree)[0] ?? null);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set(flatten(tree).filter((n) => n.level <= 2).map((n) => n.id)));
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<{ open: boolean; editing: DepartmentNode | null; parentId: number | null }>({ open: false, editing: null, parentId: null });
  const [form, setForm] = useState<DepartmentFormInput>(emptyForm);
  const [confirmDelete, setConfirmDelete] = useState<DepartmentNode | null>(null);

  const allNodes = useMemo(() => flatten(tree), [tree]);
  const employeesOfSelected = useMemo(
    () => (selected ? employees.filter((e) => e.departmentId === selected.id) : []),
    [employees, selected],
  );

  const matches = useMemo(() => {
    if (!search.trim()) return null;
    const q = search.trim().toLowerCase();
    return new Set(allNodes.filter((n) => n.name.toLowerCase().includes(q) || n.code.toLowerCase().includes(q)).map((n) => n.id));
  }, [search, allNodes]);

  const visibleIds = useMemo(() => {
    if (!matches) return null;
    const ids = new Set<number>();
    for (const node of allNodes) {
      if (!matches.has(node.id)) continue;
      ids.add(node.id);
      node.path.split('/').filter(Boolean).forEach((p) => ids.add(Number(p)));  // hiện cả tổ tiên
      flatten(node.children).forEach((c) => ids.add(c.id));
    }
    return ids;
  }, [matches, allNodes]);

  const toggle = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const openCreate = (parentId: number | null) => {
    setForm({ ...emptyForm, parentId });
    setModal({ open: true, editing: null, parentId });
  };

  const openEdit = (node: DepartmentNode) => {
    setForm({
      code: node.code, name: node.name, parentId: node.parentId, managerId: node.managerId,
      email: '', phone: '', costCenter: '', description: node.description ?? '',
      sortOrder: node.sortOrder, isActive: node.isActive,
    });
    setModal({ open: true, editing: node, parentId: node.parentId });
  };

  const submit = () => {
    startTransition(async () => {
      const res = await saveDepartmentAction(modal.editing?.id ?? null, form);
      if (res.ok) {
        toast.success(res.message);
        setModal({ open: false, editing: null, parentId: null });
      } else {
        toast.error(res.message);
      }
    });
  };

  const doDelete = () => {
    if (!confirmDelete) return;
    startTransition(async () => {
      const res = await deleteDepartmentAction(confirmDelete.id);
      res.ok ? toast.success(res.message) : toast.error(res.message);
      if (res.ok && selected?.id === confirmDelete.id) setSelected(null);
      setConfirmDelete(null);
    });
  };

  const repair = () => {
    startTransition(async () => {
      const res = await repairTreeAction();
      res.ok ? toast.success(res.message) : toast.error(res.message);
    });
  };

  const renderNode = (node: DepartmentNode): ReactNode => {
    if (visibleIds && !visibleIds.has(node.id)) return null;
    const hasChildren = node.children.length > 0;
    const isOpen = expanded.has(node.id) || Boolean(visibleIds);

    return (
      <div key={node.id}>
        <div
          className="tree-row"
          data-selected={selected?.id === node.id}
          {...pressable(() => setSelected(node))}
        >
          {hasChildren ? (
            <span
              className="tree-toggle"
              data-open={isOpen}
              {...pressable((e) => { e.stopPropagation(); toggle(node.id); })}
            >
              <ChevronRight size={14} />
            </span>
          ) : (
            <span style={{ width: 18, flexShrink: 0 }} />
          )}
          <Building2 size={15} style={{ color: node.isActive ? 'var(--brand)' : 'var(--text-faint)', flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {node.name}
          </span>
          {!node.isActive && <Badge tone="outline">Ngừng</Badge>}
          <Badge tone={node.totalEmployeeCount > 0 ? 'brand' : 'neutral'}>{node.totalEmployeeCount}</Badge>
        </div>
        {hasChildren && isOpen && (
          <div className="tree-guide">{node.children.map(renderNode)}</div>
        )}
      </div>
    );
  };

  const parentOptions = allNodes.filter((n) => {
    if (!modal.editing) return true;
    // Không cho chọn chính nó hoặc con cháu của nó làm cấp trên
    return !n.path.startsWith(modal.editing.path);
  });

  return (
    <div className="stack department-manager-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Quản lý phòng ban</h1>
          <p className="page-desc">Cơ cấu tổ chức phân cấp — phạm vi dữ liệu của vai trò bám theo cây này</p>
        </div>
        {canManage && (
          <div className="toolbar">
            <Button variant="secondary" onClick={repair} loading={pending}>
              <Wrench /> Kiểm tra cây
            </Button>
            <Button variant="primary" onClick={() => openCreate(null)}>
              <Plus /> Thêm phòng ban
            </Button>
          </div>
        )}
      </div>

      {stats.total > 0 && (
        <div className="grid-stats">
          <StatCard label="Tổng số đơn vị" value={stats.total} icon={<Building2 size={16} />} />
          <StatCard label="Số cấp phân cấp" value={stats.maxLevel} icon={<Layers size={16} />} hint="Độ sâu lớn nhất của cây" />
          <StatCard label="Nhân sự đã phân bổ" value={stats.employees} icon={<Users size={16} />} />
          <StatCard
            label="Đơn vị chưa có trưởng" value={stats.withoutManager} icon={<UserX size={16} />}
            tone={stats.withoutManager > 0 ? 'var(--warning)' : undefined}
            hint={stats.withoutManager > 0 ? 'Ảnh hưởng tới định tuyến duyệt' : 'Đã gán đủ trưởng đơn vị'}
          />
        </div>
      )}

      {tree.length === 0 ? (
        <Card>
          <CardBody>
            <div style={{ minHeight: 300, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '32px 20px' }}>
              <div style={{ width: 52, height: 52, borderRadius: 14, display: 'grid', placeItems: 'center', color: 'var(--brand)', background: 'var(--brand-soft, #eef2ff)', marginBottom: 14 }}>
                <Network size={23} />
              </div>
              <div style={{ fontSize: 16, fontWeight: 650, color: 'var(--text-strong)', marginBottom: 6 }}>Chưa có phòng ban</div>
              <div className="hint" style={{ maxWidth: 380, marginBottom: canManage ? 18 : 0 }}>
                Tạo phòng ban đầu tiên để bắt đầu xây dựng sơ đồ tổ chức và phân quyền theo đơn vị.
              </div>
              {canManage && <Button variant="primary" onClick={() => openCreate(null)}><Plus /> Tạo phòng ban đầu tiên</Button>}
            </div>
          </CardBody>
        </Card>
      ) : (
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 340px) minmax(0, 1fr)', gap: 16 }} className="dept-layout department-manager-layout grid-collapse">
        <Card className="dept-tree-card">
          <CardHeader>
            <CardTitle>Sơ đồ tổ chức</CardTitle>
          </CardHeader>
          <div style={{ padding: '10px 12px' }}>
            <SearchInput placeholder="Tìm phòng ban…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="dept-tree-list" style={{ padding: '0 10px 14px', overflowY: 'auto' }}>
            {tree.map(renderNode)}
          </div>
        </Card>

        {selected ? (
          <Card>
            <CardHeader>
              <div>
                <CardTitle>{selected.name}</CardTitle>
                <div className="card-subtitle">
                  Mã {selected.code} · Cấp {selected.level} · {selected.children.length} đơn vị trực thuộc
                </div>
              </div>
              {canManage && (
                <div className="toolbar">
                  <Button size="sm" variant="secondary" onClick={() => openCreate(selected.id)}><Plus /> Đơn vị con</Button>
                  <Button size="sm" variant="secondary" onClick={() => openEdit(selected)}><Pencil /> Sửa</Button>
                  <Button aria-label="Xóa đơn vị" size="sm" variant="danger-soft" iconOnly onClick={() => setConfirmDelete(selected)}><Trash2 /></Button>
                </div>
              )}
            </CardHeader>
            <CardBody>
              <div className="grid-3" style={{ marginBottom: 18 }}>
                <InfoItem icon={<Hash size={13} />} label="Mã đơn vị" value={selected.code} />
                <InfoItem icon={<Users size={13} />} label="Nhân sự trực tiếp" value={String(selected.employeeCount)} />
                <InfoItem icon={<Layers size={13} />} label="Tổng cả nhánh" value={String(selected.totalEmployeeCount)} />
                <InfoItem
                  icon={<Avatar name={selected.managerName} size="sm" />}
                  label="Trưởng đơn vị"
                  value={selected.managerName ?? 'Chưa phân công'}
                  warn={!selected.managerName}
                />
              </div>

              {selected.description && (
                <>
                  <div className="label" style={{ marginBottom: 5 }}>Mô tả</div>
                  <p style={{ fontSize: 13, color: 'var(--text-base)', marginBottom: 18 }}>{selected.description}</p>
                </>
              )}

              <Divider style={{ marginBottom: 14 }} />

              <div className="row-between" style={{ marginBottom: 10 }}>
                <span className="card-title">Nhân sự thuộc đơn vị</span>
                <Badge>{employeesOfSelected.length} người</Badge>
              </div>

              {employeesOfSelected.length === 0 ? (
                <EmptyState icon={<Users size={20} />} title="Chưa có nhân sự" description="Gán nhân sự vào đơn vị này ở màn hình Nhân sự." />
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
                  {employeesOfSelected.map((e) => (
                    <div key={e.id} className="list-row" style={{ border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-md)' }}>
                      <Avatar name={e.fullName} size="sm" />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 540, color: 'var(--text-strong)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {e.fullName}
                        </div>
                        <div className="hint">{e.code}{selected.managerId === e.id ? ' · Trưởng đơn vị' : ''}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        ) : (
          <Card><CardBody className="dept-detail-empty-body"><EmptyState icon={<Building2 size={20} />} title="Chọn một phòng ban" description="Chọn đơn vị ở sơ đồ bên trái để xem chi tiết." /></CardBody></Card>
        )}
      </div>
      )}

      <Modal
        open={modal.open}
        onClose={() => setModal({ open: false, editing: null, parentId: null })}
        title={modal.editing ? `Sửa phòng ban: ${modal.editing.name}` : 'Thêm phòng ban'}
        description="Đơn vị cấp trên quyết định vị trí trong cây tổ chức và phạm vi dữ liệu"
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal({ open: false, editing: null, parentId: null })}>Hủy</Button>
            <Button variant="primary" onClick={submit} loading={pending}>{modal.editing ? 'Lưu thay đổi' : 'Tạo phòng ban'}</Button>
          </>
        }
      >
        <div className="grid-collapse" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <Field label="Tên phòng ban" required className="span-2">
            <Input
              value={form.name}
              onChange={(e) => {
                const name = e.target.value;
                setForm((f) => ({ ...f, name, code: modal.editing ? f.code : slugifyCode(name) }));
              }}
              placeholder="vd: Phòng Phát triển phần mềm"
            />
          </Field>
          <Field label="Mã đơn vị" required hint="Dùng cho import và tích hợp">
            <Input value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="P_DEV" />
          </Field>
          <Field label="Đơn vị cấp trên">
            <SearchableSelect
              value={form.parentId ? String(form.parentId) : ''}
              onChange={(val) => setForm((f) => ({ ...f, parentId: val ? Number(val) : null }))}
              options={[
                { value: '', label: '— Cấp cao nhất —' },
                ...parentOptions.map((n) => ({ value: String(n.id), label: `${'　'.repeat(n.level - 1)}${n.name}` })),
              ]}
              placeholder="— Cấp cao nhất —"
              searchPlaceholder="Tìm đơn vị…"
            />
          </Field>
          <Field label="Trưởng đơn vị" hint="Dùng cho bước duyệt 'Trưởng phòng ban'">
            <SearchableSelect
              value={form.managerId ? String(form.managerId) : ''}
              onChange={(val) => setForm((f) => ({ ...f, managerId: val ? Number(val) : null }))}
              options={[
                { value: '', label: '— Chưa phân công —' },
                ...employees.map((e) => ({ value: String(e.id), label: e.fullName, subLabel: e.code })),
              ]}
              placeholder="— Chưa phân công —"
              searchPlaceholder="Tìm nhân sự…"
            />
          </Field>
          <Field label="Thứ tự hiển thị">
            <Input type="number" value={form.sortOrder ?? 0} onChange={(e) => setForm((f) => ({ ...f, sortOrder: Number(e.target.value) }))} />
          </Field>
          <Field label="Email đơn vị">
            <Input type="email" value={form.email ?? ''} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} placeholder="phong.dev@congty.vn" />
          </Field>
          <Field label="Điện thoại">
            <Input value={form.phone ?? ''} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
          </Field>
          <Field label="Mô tả" className="span-2">
            <Textarea value={form.description ?? ''} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} rows={3} />
          </Field>
          <div className="row span-2" style={{ gap: 9 }}>
            <Switch checked={form.isActive ?? true} onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))} />
            <span style={{ fontSize: 13 }}>Đơn vị đang hoạt động</span>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={doDelete}
        loading={pending}
        danger
        title="Xóa phòng ban"
        confirmText="Xóa"
        message={
          <>Bạn chắc chắn muốn xóa <b>{confirmDelete?.name}</b>? Thao tác này không thể hoàn tác.
            {confirmDelete && confirmDelete.employeeCount > 0 && (
              <div className="alert alert-warning" style={{ marginTop: 10 }}>
                Đơn vị còn {confirmDelete.employeeCount} nhân sự — cần chuyển sang đơn vị khác trước.
              </div>
            )}
          </>
        }
      />
    </div>
  );
}

function InfoItem({ icon, label, value, warn }: { icon: ReactNode; label: string; value: string; warn?: boolean }) {
  return (
    <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
      <span style={{ color: 'var(--text-faint)', display: 'flex' }}>{icon}</span>
      <div>
        <div className="hint">{label}</div>
        <div style={{ fontSize: 13.5, fontWeight: 560, color: warn ? 'var(--warning)' : 'var(--text-strong)' }}>{value}</div>
      </div>
    </div>
  );
}
