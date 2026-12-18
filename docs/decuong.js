// Đề cương chi tiết: PDF trên Google Drive, gắn link vào từng học phần của CTĐT.
// Mọi GV xem được; mỗi lần mở ghi nhật ký (ai, học phần nào, lúc nào, xem bao lâu) để quản trị / thư ký khoa theo dõi.
import { collection, doc, addDoc, updateDoc, setDoc, getDocs, query, orderBy, limit, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db, S, esc, toast, isFaculty } from "./core.js";

/** Link Drive bất kỳ (…/file/d/ID/view, open?id=ID) → link xem nhúng /preview. */
export const dcPreview = (u) => { const id = String(u || "").match(/\/d\/([\w-]{20,})|[?&]id=([\w-]{20,})/); return id ? `https://drive.google.com/file/d/${id[1] || id[2]}/preview` : /^https:\/\//.test(u || "") ? u : ""; };

let cur = null;   // { ref, sec, t0 } của lần xem đang mở
const tick = () => { if (cur && cur.t0) { cur.sec += (Date.now() - cur.t0) / 1000; cur.t0 = document.visibilityState === "visible" ? Date.now() : 0; } };
const flush = () => { if (!cur?.ref) return; tick(); updateDoc(cur.ref, { sec: Math.round(cur.sec), last: serverTimestamp() }).catch(() => {}); };
document.addEventListener("visibilitychange", () => { if (!cur) return; if (document.visibilityState === "visible") cur.t0 = Date.now(); else flush(); });
addEventListener("pagehide", flush);
setInterval(() => { if (cur && document.visibilityState === "visible") flush(); }, 30000);

function close() {
  flush(); cur = null;
  document.getElementById("dcOv")?.remove();
  document.removeEventListener("keydown", esc_);
}
const esc_ = (e) => { if (e.key === "Escape") close(); };

/** Mở đề cương trong lớp phủ toàn màn hình và ghi một dòng nhật ký. */
export function openDc(m, khoa) {
  const src = dcPreview(m.dc); if (!src) { toast("Link đề cương không hợp lệ."); return; }
  close();
  const ov = document.createElement("div");
  ov.id = "dcOv"; ov.className = "help-ov dc-ov"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true");
  ov.innerHTML = `<div class="dc-bar"><div class="dc-t"><b>Đề cương: ${esc(m.ten)}</b><span class="small muted">${esc([m.ma, String(khoa).replace("_", " ")].filter(Boolean).join(" · "))}</span></div>
    <a class="mini" href="${esc(m.dc)}" target="_blank" rel="noopener">Mở trong Drive</a><button type="button" class="help-x dc-x" aria-label="Đóng đề cương">✕</button></div>
    <iframe src="${esc(src)}" title="Đề cương ${esc(m.ten)}" allow="autoplay"></iframe>`;
  document.body.appendChild(ov);
  ov.querySelector(".dc-x").onclick = close;
  document.addEventListener("keydown", esc_);
  cur = { ref: null, sec: 0, t0: Date.now() };
  const me = cur;
  addDoc(collection(db, "dcLog"), { email: S.me.email, name: String(S.me.name || "").slice(0, 120), key: khoa, ma: String(m.ma || "").slice(0, 40), ten: String(m.ten).slice(0, 200), at: serverTimestamp(), sec: 0 })
    .then((r) => { me.ref = r; }).catch(() => {});
}

/** Quản lý gắn / sửa link đề cương cho một học phần (ghi lại cả danh sách môn của khoá – ngành đó). */
export function setDcLink(key, i) {
  const c = (S.ctdt || []).find((x) => x.id === key), m = c?.mon?.[i]; if (!m) return;
  const v = prompt(`Link Google Drive của đề cương "${m.ten}" (${key.replace("_", " ")}).\nĐể trống để gỡ link.`, m.dc || "");
  if (v === null) return;
  const u = v.trim(); if (u && !dcPreview(u)) { toast("Link phải là link Google Drive (https://drive.google.com/…)."); return; }
  const mon = c.mon.map((x, j) => (j === i ? { ...x, dc: u } : x));
  const { id, ...rest } = c;
  setDoc(doc(db, "ctdt", key), { ...rest, mon, by: S.me.email, at: serverTimestamp() }).then(() => toast(u ? "Đã gắn link đề cương." : "Đã gỡ link đề cương.")).catch((e) => toast("Không lưu được: " + e.message));
}

/** Nhập lại CTĐT từ Excel không có cột link: giữ link cũ theo mã / tên học phần. */
export const keepDc = (key, mon) => {
  const old = (S.ctdt || []).find((x) => x.id === key)?.mon || [];
  const n = (s) => String(s || "").trim().toLowerCase();
  return mon.map((m) => (m.dc ? m : { ...m, dc: old.find((o) => o.dc && ((m.ma && n(o.ma) === n(m.ma)) || n(o.ten) === n(m.ten)))?.dc || "" }));
};

// ---- Nhật ký xem (chỉ quản trị / thư ký khoa) ----
let logs = null, logQ = "";
const dur = (s) => (s < 60 ? `${s} giây` : `${Math.floor(s / 60)} phút${s % 60 ? ` ${s % 60} giây` : ""}`);
const when = (t) => { const d = t?.toDate?.(); return d ? `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}` : ""; };
export function dcLogHtml() {
  if (!isFaculty()) return "";
  const q = logQ.trim().toLowerCase();
  const rs = (logs || []).filter((r) => !q || [r.name, r.email, r.ten, r.ma, r.key].join(" ").toLowerCase().includes(q));
  const body = logs === null ? `<button class="mini" data-dclog="1">Tải nhật ký</button>`
    : !logs.length ? `<p class="muted small">Chưa có ai mở đề cương.</p>`
    : `<div class="pc-ct-f"><input class="field" type="search" id="dcLogQ" value="${esc(logQ)}" placeholder="Lọc theo tên GV, học phần…"><span class="small muted" id="dcLogN">${rs.length} lượt xem</span><button class="mini" data-dclog="1">Tải lại</button></div>
      <div class="tbl-wrap dc-log"><table class="list"><thead><tr><th>Lúc mở</th><th class="l">Giảng viên</th><th class="l">Học phần</th><th>Khoá – ngành</th><th>Thời gian xem</th></tr></thead>
      <tbody>${rs.map((r) => `<tr data-s="${esc([r.name, r.email, r.ten, r.ma, r.key].join(" ").toLowerCase())}"><td class="c small">${when(r.at)}</td><td>${esc(r.name || r.email)}</td><td>${esc(r.ten)}${r.ma ? ` <span class="small muted">${esc(r.ma)}</span>` : ""}</td><td class="c small">${esc(String(r.key || "").replace("_", " "))}</td><td class="c">${dur(r.sec || 0)}</td></tr>`).join("")}</tbody></table></div>`;
  return `<section class="card rd-add"><h3 style="margin:0 0 4px">Nhật ký xem đề cương</h3><p class="small muted" style="margin:0 0 10px">Ai mở đề cương nào, lúc nào, xem bao lâu (chỉ tính lúc cửa sổ đang mở trên màn hình). Hiện 500 lượt gần nhất.</p>${body}</section>`;
}
export function dcLogLoad(render) {
  getDocs(query(collection(db, "dcLog"), orderBy("at", "desc"), limit(500))).then((qs) => { logs = qs.docs.map((d) => d.data()); render(); }).catch((e) => toast("Không tải được nhật ký: " + e.message));
}
export function dcLogInput(t) {
  if (t.id !== "dcLogQ") return false;
  logQ = t.value; const q = logQ.trim().toLowerCase(); let n = 0;   // lọc ngay trên bảng, không vẽ lại trang (giữ con trỏ)
  document.querySelectorAll(".dc-log tbody tr").forEach((tr) => { tr.hidden = !!q && !tr.dataset.s.includes(q); if (!tr.hidden) n++; });
  const el = document.getElementById("dcLogN"); if (el) el.textContent = `${n} lượt xem`;
  return true;
}
