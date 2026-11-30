/**
 * Loại tệp đính kèm được phép. MIME do máy chủ quyết định theo đuôi tệp và nội dung tệp phải khớp;
 * không tin loại tệp trình duyệt gửi lên (có thể khai "text/html" cho tệp .txt).
 */
const OFFICE = 'application/vnd.openxmlformats-officedocument.';

const TYPES: Record<string, { mime: string; matches: (b: Buffer) => boolean }> = {};
const starts = (...bytes: number[]) => (b: Buffer) => bytes.every((v, i) => b[i] === v);
const zip = starts(0x50, 0x4b);
const oldOffice = starts(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
const plainText = (b: Buffer) => !b.includes(0);

const add = (ext: string, mime: string, matches: (b: Buffer) => boolean) => { TYPES[ext] = { mime, matches }; };
add('.png', 'image/png', starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a));
add('.jpg', 'image/jpeg', starts(0xff, 0xd8, 0xff));
add('.jpeg', 'image/jpeg', starts(0xff, 0xd8, 0xff));
add('.gif', 'image/gif', starts(0x47, 0x49, 0x46, 0x38));
add('.webp', 'image/webp', (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP');
add('.pdf', 'application/pdf', (b) => b.toString('latin1', 0, 5) === '%PDF-');
add('.docx', `${OFFICE}wordprocessingml.document`, zip);
add('.xlsx', `${OFFICE}spreadsheetml.sheet`, zip);
add('.pptx', `${OFFICE}presentationml.presentation`, zip);
add('.doc', 'application/msword', oldOffice);
add('.xls', 'application/vnd.ms-excel', oldOffice);
add('.ppt', 'application/vnd.ms-powerpoint', oldOffice);
add('.zip', 'application/zip', zip);
add('.txt', 'text/plain', plainText);
add('.csv', 'text/csv', plainText);

/** MIME an toàn cho tệp, hoặc null khi đuôi không hỗ trợ / nội dung không khớp đuôi. */
export function detectAttachmentMime(ext: string, content: Buffer): string | null {
  const key = ext.toLowerCase();
  const type = Object.hasOwn(TYPES, key) ? TYPES[key] : null;
  return type && content.length > 0 && type.matches(content) ? type.mime : null;
}

export const isAllowedAttachmentExt = (ext: string) => Object.hasOwn(TYPES, ext.toLowerCase());
