import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Mọi API và server action phải gọi một hàm kiểm tra quyền, trực tiếp hoặc qua hàm cùng file,
 * hoặc nằm trong danh sách công khai đã duyệt dưới đây. Test này chỉ phát hiện nơi QUÊN kiểm tra;
 * kiểm tra đúng quyền và đúng phạm vi dữ liệu là việc của các test hành vi.
 */
const GUARDS = new Set([
  'requireAuth', 'requirePermission', 'getAuthContext', 'requireAuthForPasswordChange', 'loadPendingLogin', 'authenticateMcp',
]);

/** Cố ý công khai hoặc có cách xác thực riêng. Thêm dòng mới phải ghi lý do. */
const PUBLIC: Record<string, string> = {
  'src/app/api/health/route.ts#GET': 'kiểm tra trạng thái, không có dữ liệu',
  'src/app/api/csp-report/route.ts#POST': 'trình duyệt gửi báo cáo, chỉ ghi log rút gọn',
  'src/app/api/openapi.json/route.ts#GET': 'mô tả API, middleware yêu cầu có cookie',
  'src/app/api/auth/google/route.ts#GET': 'bắt đầu đăng nhập Google',
  'src/app/api/mcp/oauth/token/route.ts#POST': 'xác thực bằng mã một lần và PKCE',
  'src/app/api/mcp/oauth/register/route.ts#POST': 'đăng ký client OAuth, có giới hạn',
  'src/app/api/cron/[job]/route.ts#GET': 'xác thực bằng CRON_SECRET',
  'src/app/api/pwa-icon/route.tsx#GET': 'chỉ trả logo của ứng dụng',
  'src/app/api/zalo/route.ts#GET': 'Zalo xác minh địa chỉ, không có dữ liệu nghiệp vụ',
  'src/app/api/zalo/route.ts#POST': 'xác thực bằng webhook secret, thiếu secret thì từ chối',
  'src/app/api/zalo/webhook/route.ts#GET': 'dùng chung với /api/zalo',
  'src/app/api/zalo/webhook/route.ts#POST': 'dùng chung với /api/zalo',
  'src/server/modules/space3d/actions.ts#getGuestChatHandleAction': 'khách 3D, chỉ mã hóa khóa do chính khách gửi',
  'src/server/modules/space3d/actions.ts#listGuestMessagesAction': 'khách 3D đọc bằng khóa bí mật của mình',
  'src/server/modules/space3d/actions.ts#sendGuestMessageAction': 'khách 3D gửi tin, có giới hạn tần suất',
  'src/server/modules/auth/actions.ts#loginAction': 'đăng nhập, có giới hạn lượt thử',
  'src/server/modules/auth/two-factor-actions.ts#cancelPendingLoginAction': 'chỉ kết thúc phiên của chính cookie',
  'src/server/modules/setup/actions.ts#checkInstallStatus': 'trình cài đặt lần đầu',
  'src/server/modules/setup/actions.ts#runInstallAction': 'từ chối khi đã có tài khoản',
};

const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? walk(path) : [path];
});

/** Tên mọi hàm trong file nghiệp vụ nội bộ có kiểm tra quyền (dùng khi action chỉ chuyển tiếp `internal.ten()`). */
function guardedNames(file: string): Set<string> {
  return new Set(scan(file, false, true));
}

function scan(file: string, isRoute: boolean, wantGuarded = false): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const bodies = new Map<string, ts.Node>();
  const exported = new Set<string>();
  const internal = new Map<string, Set<string>>();
  for (const st of source.statements) {
    if (ts.isImportDeclaration(st) && st.importClause?.namedBindings && ts.isNamespaceImport(st.importClause.namedBindings)
      && ts.isStringLiteral(st.moduleSpecifier) && st.moduleSpecifier.text.startsWith('./')) {
      internal.set(st.importClause.namedBindings.name.text, guardedNames(join(dirname(file), `${st.moduleSpecifier.text}.ts`)));
    }
    // `export { GET } from` cũng tạo ra một endpoint
    if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) {
      for (const el of st.exportClause.elements) if (!st.isTypeOnly && !el.isTypeOnly) exported.add(el.name.text);
    }
    const isExported = ts.canHaveModifiers(st) && Boolean(ts.getModifiers(st)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
    if (ts.isFunctionDeclaration(st) && st.name) {
      bodies.set(st.name.text, st);
      if (isExported) exported.add(st.name.text);
    } else if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer) continue;
        bodies.set(d.name.text, d.initializer);
        if (isExported && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer) || (isRoute && ts.isIdentifier(d.initializer)))) exported.add(d.name.text);
      }
    }
  }
  const guarded = (name: string, seen = new Set<string>()): boolean => {
    if (GUARDS.has(name)) return true;
    const body = bodies.get(name);
    if (!body || seen.has(name)) return false;
    seen.add(name);
    let found = false;
    const visit = (node: ts.Node) => {
      if (found) return;
      if (ts.isCallExpression(node)) {
        const fn = node.expression;
        if (ts.isIdentifier(fn) && guarded(fn.text, seen)) { found = true; return; }
        if (ts.isPropertyAccessExpression(fn) && internal.get(fn.expression.getText())?.has(fn.name.text)) { found = true; return; }
      } else if (ts.isIdentifier(node) && node === body && guarded(node.text, seen)) { found = true; return; }
      ts.forEachChild(node, visit);
    };
    visit(body);
    return found;
  };
  return [...exported]
    .filter((name) => (isRoute ? /^(GET|POST|PUT|PATCH|DELETE)$/.test(name) : true))
    .filter((name) => guarded(name) === wantGuarded);
}

const root = process.cwd();
const files = walk(join(root, 'src')).filter((f) => /\.tsx?$/.test(f));
const isAction = (f: string) => /^\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*['"]use server['"]/.test(readFileSync(f, 'utf8'));

describe('Mọi API và server action đều kiểm tra quyền', () => {
  const missing: string[] = [];
  let checked = 0;
  for (const file of files) {
    const route = /\/api\/.*\/route\.tsx?$/.test(file);
    if (!route && !isAction(file)) continue;
    checked += 1;
    for (const name of scan(file, route)) missing.push(`${relative(root, file)}#${name}`);
  }

  it('quét đủ file', () => expect(checked).toBeGreaterThan(40));
  it('không có nơi nào ngoài danh sách đã duyệt', () => {
    expect(missing.filter((m) => !(m in PUBLIC)).sort()).toEqual([]);
  });
  it('danh sách công khai không có mục thừa', () => {
    expect(Object.keys(PUBLIC).filter((key) => !missing.includes(key))).toEqual([]);
  });
});
