// Ghi Firestore kèm dấu thời gian sửa "u" (giờ máy chủ). App dựa vào "u" để mỗi lần mở chỉ tải các tài liệu đã đổi
// (app.js, deltaSnap). Mọi chỗ ghi vào bộ sưu tập app đang theo dõi phải import từ đây thay cho firebase-firestore.js.
import { setDoc as _set, updateDoc as _upd, addDoc as _add, writeBatch as _wb, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const U = (d) => ({ ...d, u: serverTimestamp() });
export const setDoc = (r, d, o) => (o ? _set(r, U(d), o) : _set(r, U(d)));
export const updateDoc = (r, d) => _upd(r, U(d));
export const addDoc = (c, d) => _add(c, U(d));
export const writeBatch = (db) => {
  const b = _wb(db);
  return { set: (r, d, o) => (o ? b.set(r, U(d), o) : b.set(r, U(d))), update: (r, d) => b.update(r, U(d)), delete: (r) => b.delete(r), commit: () => b.commit() };
};
