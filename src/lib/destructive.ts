/** Câu phải gõ đúng để xác nhận từng thao tác xoá dữ liệu. Dùng chung cho hộp thoại và máy chủ. */
export const DESTRUCTIVE_PHRASES = {
  CLEAR_ALL: 'XOA TOAN BO DU LIEU',
  CLEAR_SALES: 'XOA CHUNG TU',
  DEMO_CLEAN: 'XOA VA NAP DEMO',
  DEMO_ADD: 'NAP DEMO',
} as const;

export type DestructiveKind = keyof typeof DESTRUCTIVE_PHRASES;

export interface DestructiveConfirm {
  password: string;
  phrase: string;
}
