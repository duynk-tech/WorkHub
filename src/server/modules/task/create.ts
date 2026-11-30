import 'server-only';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { taskState } from '@/lib/task-state';
import type { AuthContext } from '@/server/auth/context';
import { dispatchOutboundWebhook } from '@/server/modules/webhook/dispatcher';
import { generateTaskCode, logActivity } from './service';

export interface NewTaskInput {
  data: Omit<Prisma.TaskUncheckedCreateInput, 'code' | 'creatorId' | 'source' | 'status' | 'progress'>;
  status: string;
  progress: number;
  watcherIds?: number[];
  checklist?: string[];
  reminderOffsetMinutes?: number | null;
}

/**
 * Tạo một công việc (sinh mã duy nhất, checklist, nhật ký, webhook). Dùng chung cho form và
 * nhập Excel. Người gọi tự kiểm tra quyền và tự gửi thông báo (form: từng việc, Excel: gộp).
 */
export async function createTaskRecord(ctx: AuthContext, input: NewTaskInput) {
  const checklist = (input.checklist ?? []).filter(Boolean);
  for (let attempt = 0; ; attempt++) {
    const code = await generateTaskCode(attempt);
    try {
      const task = await prisma.task.create({
        data: {
          ...input.data,
          ...taskState(input.status, input.progress, { status: 'TODO', progress: 0 }),
          code,
          creatorId: ctx.employeeId,
          departmentId: input.data.departmentId ?? ctx.departmentId,
          source: 'WEB',
          watchers: input.watcherIds?.length ? { create: input.watcherIds.map((employeeId) => ({ employeeId })) } : undefined,
          checklist: checklist.length ? { create: checklist.map((content, i) => ({ content, sortOrder: i })) } : undefined,
          reminders: input.reminderOffsetMinutes ? { create: { offsetMinutesBeforeDue: input.reminderOffsetMinutes } } : undefined,
        },
      });
      await logActivity(task.id, ctx.employeeId, 'CREATE');
      dispatchOutboundWebhook('task.created', {
        id: task.id, code: task.code, title: task.title, status: task.status, priority: task.priority,
        assigneeId: task.assigneeId, creatorId: task.creatorId, departmentId: task.departmentId,
        dueDate: task.dueDate?.toISOString() ?? null,
      }).catch((err) => console.error('[Webhook task.created Error]:', err));
      return task;
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002' && attempt < 4) continue;
      throw err;
    }
  }
}
