// Lịch họp: quản trị / thư ký khoa tạo họp Khoa (cả khoa), tổ trưởng tạo họp Tổ (GV trong tổ). Hiện trong "Lịch làm việc"; Apps Script gửi mail nhắc 2 tiếng trước giờ họp.
import { collection, doc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { addDoc, updateDoc } from "./fsw.js";   // ghi kèm dấu thời gian "u"
import { db, S, esc, toast, fmtLong, TO_LABEL } from "./core.js";

/** Các loại họp người này được tạo: 0 = họp Khoa, 1..3 = họp Tổ. */
export const hopTos = () => [...(S.me?.admin || S.me?.mod ? [0] : []), ...(S.me?.leadTo ? [Number(S.me.leadTo)] : [])];
export const canHop = () => hopTos().length > 0;
const canEdit = (h) => h.by === S.me?.email || !!(S.me?.admin || S.me?.mod);
export const hopName = (to) => (Number(to) ? `Họp Tổ ${TO_LABEL[to] || to}` : "Họp Khoa");

/** Cuộc họp tôi cần dự: họp Khoa, họp tổ mình, hoặc họp do tôi tạo. */
export const myHops = () => (S.hop || []).filter((h) => !Number(h.to) || Number(h.to) === Number(S.me?.to) || h.by === S.me?.email);

const bg = () => { const b = document.createElement("div"); b.className = "aw-od-bg"; document.body.appendChild(b); b.onclick = (e) => { if (e.target === b) b.remove(); }; return b; };
const lines = (s) => String(s || "").split("\n").map((x) => x.replace(/^\s*[-•*\d.)]+\s*/, "").trim()).filter(Boolean);
const url = (s) => (/^https?:\/\//i.test(String(s || "").trim()) ? String(s).trim() : "");

/** Xem chi tiết cuộc họp. */
export function hopDetail(id) {
  const h = (S.hop || []).find((x) => x.id === id); if (!h) return;
  const b = bg(), ag = lines(h.agenda), lk = url(h.link), tl = url(h.docs);
  b.innerHTML = `<div class="aw-od hop-od" role="dialog" aria-modal="true"><button type="button" class="aw-od-x" data-x aria-label="Đóng">✕</button>
    <div class="hop-kind">${esc(hopName(h.to))}</div><h2>${esc(h.title)}</h2>
    <dl class="aw-od-rows"><dt>Ngày</dt><dd>${esc(fmtLong(h.date))}</dd><dt>Giờ</dt><dd>${esc(h.start)}${h.end ? ` – ${esc(h.end)}` : ""}</dd>
      ${h.place ? `<dt>Địa điểm</dt><dd>${esc(h.place)}</dd>` : ""}${lk ? `<dt>Họp online</dt><dd><a href="${esc(lk)}" target="_blank" rel="noopener">Mở link họp</a></dd>` : ""}
      ${h.chuTri ? `<dt>Chủ trì</dt><dd>${esc(h.chuTri)}</dd>` : ""}</dl>
    ${ag.length ? `<div class="hop-sec"><b>Chương trình họp</b><ol>${ag.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></div>` : ""}
    ${h.prep ? `<div class="hop-sec"><b>Cần chuẩn bị</b><p>${esc(h.prep).replace(/\n/g, "<br>")}</p></div>` : ""}
    ${tl ? `<div class="hop-sec"><b>Tài liệu</b><p><a href="${esc(tl)}" target="_blank" rel="noopener">Mở tài liệu họp</a></p></div>` : ""}
    <p class="small muted" style="text-align:left">Người tạo: ${esc(h.byName || h.by)}${h.remind !== false ? " · Mail nhắc gửi 2 tiếng trước giờ họp" : ""}</p>
    ${canEdit(h) ? `<div class="hop-foot"><button type="button" data-del class="danger">Xoá</button><button type="button" class="primary" data-edit>Sửa</button></div>` : ""}</div>`;
  b.querySelector("[data-x]").onclick = () => b.remove();
  b.querySelector("[data-edit]")?.addEventListener("click", () => { b.remove(); hopForm(h); });
  b.querySelector("[data-del]")?.addEventListener("click", async () => {
    if (!confirm(`Xoá cuộc họp "${h.title}"?`)) return;
    try { await deleteDoc(doc(db, "hop", h.id)); b.remove(); toast("Đã xoá cuộc họp."); } catch (e) { toast("Không xoá được: " + e.message); }
  });
}

/** Form tạo / sửa cuộc họp. */
export function hopForm(h = null) {
  const tos = hopTos(); if (!tos.length) return;
  const v = h || { title: "", to: tos[0], date: "", start: "14:00", end: "16:00", place: "", link: "", chuTri: "", agenda: "", prep: "", docs: "", remind: true };
  if (h && !tos.includes(Number(h.to))) tos.push(Number(h.to));   // quản trị sửa họp tổ
  const b = bg();
  b.innerHTML = `<form class="aw-od hop-od hop-form" role="dialog" aria-modal="true"><button type="button" class="aw-od-x" data-x aria-label="Đóng">✕</button>
    <h2>${h ? "Sửa lịch họp" : "Tạo lịch họp"}</h2>
    ${tos.length > 1 ? `<label>Loại họp<select class="field" name="to">${tos.map((t) => `<option value="${t}" ${Number(v.to) === t ? "selected" : ""}>${esc(hopName(t))}${t ? " (GV trong tổ)" : " (toàn khoa)"}</option>`).join("")}</select></label>`
      : `<p class="hop-kind">${esc(hopName(tos[0]))}${tos[0] ? " · GV trong tổ" : " · toàn khoa"}</p><input type="hidden" name="to" value="${tos[0]}">`}
    <label>Tên cuộc họp *<input class="field" name="title" required maxlength="150" value="${esc(v.title)}" placeholder="VD: Họp khoa tháng 12"></label>
    <div class="hop-row"><label>Ngày *<input class="field" type="date" name="date" required value="${esc(v.date)}"></label>
      <label>Bắt đầu *<input class="field" type="time" name="start" required value="${esc(v.start)}"></label>
      <label>Kết thúc<input class="field" type="time" name="end" value="${esc(v.end || "")}"></label></div>
    <label>Địa điểm<input class="field" name="place" maxlength="150" value="${esc(v.place)}" placeholder="VD: Phòng họp khoa, Cơ sở 1"></label>
    <label>Link họp online (nếu có)<input class="field" name="link" maxlength="400" value="${esc(v.link)}" placeholder="https://meet.google.com/..."></label>
    <label>Chủ trì<input class="field" name="chuTri" maxlength="120" value="${esc(v.chuTri || "")}"></label>
    <label>Chương trình họp (mỗi dòng một nội dung)<textarea class="field" name="agenda" rows="5" maxlength="3000" placeholder="1. Tổng kết công tác coi thi HK I&#10;2. Phân công ra đề HK II&#10;3. Ý kiến giảng viên">${esc(v.agenda)}</textarea></label>
    <label>Giảng viên cần chuẩn bị<textarea class="field" name="prep" rows="3" maxlength="2000" placeholder="VD: Mang theo kế hoạch giảng dạy HK II">${esc(v.prep)}</textarea></label>
    <label>Link tài liệu (Google Drive…)<input class="field" name="docs" maxlength="400" value="${esc(v.docs)}"></label>
    <label class="check"><input type="checkbox" name="remind" ${v.remind !== false ? "checked" : ""}> Gửi mail nhắc giảng viên 2 tiếng trước giờ họp</label>
    <div class="hop-foot"><button type="button" data-x>Huỷ</button><button class="primary" type="submit">${h ? "Lưu" : "Tạo lịch họp"}</button></div></form>`;
  const f = b.querySelector("form");
  b.querySelectorAll("[data-x]").forEach((x) => (x.onclick = () => b.remove()));
  f.onsubmit = async (e) => {
    e.preventDefault();
    const g = (n) => String(f.elements[n].value || "").trim();
    const d = { namHoc: S.cfg.namHoc || "", to: Number(g("to")), title: g("title"), date: g("date"), start: g("start"), end: g("end"), place: g("place"), link: g("link"),
      chuTri: g("chuTri"), agenda: g("agenda"), prep: g("prep"), docs: g("docs"), remind: f.elements.remind.checked };
    if (d.end && d.end <= d.start) { toast("Giờ kết thúc phải sau giờ bắt đầu."); return; }
    const btn = f.querySelector("[type=submit]"); btn.disabled = true;
    try {
      if (h) await updateDoc(doc(db, "hop", h.id), d);
      else await addDoc(collection(db, "hop"), { ...d, by: S.me.email, byName: S.me.name || "", at: serverTimestamp() });
      b.remove(); toast(h ? "Đã lưu cuộc họp." : `Đã tạo lịch họp. Giảng viên ${d.to ? "trong tổ" : "toàn khoa"} sẽ thấy trong lịch${d.remind ? " và nhận mail nhắc 2 tiếng trước giờ họp" : ""}.`);
    } catch (err) { btn.disabled = false; toast("Không lưu được: " + err.message); }
  };
  f.elements.title.focus();
}
