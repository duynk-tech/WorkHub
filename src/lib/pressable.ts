import type { KeyboardEvent, SyntheticEvent } from 'react';

type Handler = ((e: SyntheticEvent) => void) | undefined;

/** Cho dòng/ô bảng bấm được bằng Enter hoặc Space mà không đổi vai trò của bảng. */
export function pressableRow(onPress: Handler) {
  if (!onPress) return {};
  return {
    tabIndex: 0,
    onClick: (e: SyntheticEvent) => onPress(e),
    onKeyDown: (e: KeyboardEvent) => {
      // Phím gõ trong nút, ô nhập hay liên kết bên trong thuộc về phần tử đó
      if (e.target !== e.currentTarget || e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      onPress(e);
    },
  };
}

/** Như trên, cho khối bấm được không phải bảng: trình đọc màn hình đọc là nút. */
export function pressable(onPress: Handler) {
  return onPress ? { role: 'button', ...pressableRow(onPress) } : {};
}
