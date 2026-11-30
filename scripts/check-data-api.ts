/**
 * Kiểm tra bảng nào còn mở cho Supabase Data API. CHỈ ĐỌC danh mục hệ thống, không đọc dữ liệu.
 *   npx tsx --env-file=.env scripts/check-data-api.ts
 * Thoát với mã 1 nếu còn bảng hở, dùng được làm bước chặn khi build.
 */
import { PrismaClient } from '@prisma/client';

interface Exposed { name: string; kind: string; role: string; rls: boolean; privileges: string }

async function main() {
  const prisma = new PrismaClient();
  try {
    const { identity, total, rlsOff, forced, exposed } = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const [identity] = await tx.$queryRaw<{ role: string; bypass: boolean }[]>`
        SELECT current_user::text AS role, rolbypassrls AS bypass FROM pg_roles WHERE rolname = current_user`;
      const tables = await tx.$queryRaw<{ name: string; rls: boolean; forced: boolean }[]>`
        SELECT c.relname::text AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
          FROM pg_class c
         WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
           AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e')`;
      // Gồm cả view (có thể bỏ qua RLS), quyền theo cột, và quyền kế thừa từ PUBLIC
      const exposed = await tx.$queryRaw<Exposed[]>`
        SELECT c.relname::text AS name, c.relkind::text AS kind, r.rolname::text AS role, c.relrowsecurity AS rls,
               concat_ws(', ',
                 CASE WHEN has_table_privilege(r.oid, c.oid, 'SELECT') OR has_any_column_privilege(r.oid, c.oid, 'SELECT') THEN 'đọc' END,
                 CASE WHEN has_table_privilege(r.oid, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')
                        OR has_any_column_privilege(r.oid, c.oid, 'INSERT, UPDATE') THEN 'ghi' END) AS privileges
          FROM pg_class c CROSS JOIN pg_roles r
         WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
           AND r.rolname IN ('anon', 'authenticated')
           AND (has_table_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
                OR has_any_column_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE'))
         ORDER BY 1, 3`;
      return {
        identity, total: tables.length, exposed,
        rlsOff: tables.filter((t) => !t.rls).map((t) => t.name), forced: tables.filter((t) => t.forced).map((t) => t.name),
      };
    }, { timeout: 20_000 });

    console.log(`Kết nối bằng role "${identity.role}"${identity.bypass ? ' (có BYPASSRLS)' : ''}. ${total} bảng trong schema public.`);
    console.log(`Bảng chưa bật RLS: ${rlsOff.length}${rlsOff.length ? ` (${rlsOff.slice(0, 8).join(', ')}${rlsOff.length > 8 ? '…' : ''})` : ''}`);
    if (forced.length) console.log(`Bảng bật FORCE RLS (có thể chặn cả ứng dụng): ${forced.join(', ')}`);
    console.log(`Quyền còn cấp cho anon/authenticated: ${exposed.length}`);
    for (const e of exposed.slice(0, 20)) console.log(`  - ${e.name} [${e.kind}] ← ${e.role}: ${e.privileges}${e.rls ? ' (có RLS)' : ''}`);
    if (exposed.length > 20) console.log(`  … và ${exposed.length - 20} dòng khác`);

    if (rlsOff.length || forced.length || exposed.length) {
      console.error('CHƯA AN TOÀN: hãy chạy prisma/sql/lockdown-public-schema.sql và xử lý các mục còn lại.');
      process.exitCode = 1;
    } else {
      console.log('OK: không còn bảng nào mở cho Data API.');
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error('Không kiểm tra được:', e instanceof Error ? e.message.split('\n').filter(Boolean).pop() : e);
  process.exit(2);
});
