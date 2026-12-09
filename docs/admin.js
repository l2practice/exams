// Trang "Quản trị" — chỉ quản trị toàn khoa (role x) thấy. Bố cục theo trang Tổng quan của My Department:
// lời chào · thẻ module · so sánh 3 tổ · 7 ngày tới · việc cần làm (to-do riêng của quản trị, lưu ở collection "tasks").
import { collection, doc, addDoc, updateDoc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db, S, $, esc, toast, TO_LABEL, caInfo, dowOf, dmOf, fmtLong, todayIso, isoOf, statusOf, totalNeed, slotWho, visibleSlots } from "./core.js";
import { peopleStats } from "./manage.js";
import { thuOf } from "./tkb.js";
import { icon } from "./icons.js";

const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return isoOf(d); };
const greet = () => { const h = new Date().getHours(); return h < 11 ? "Chào buổi sáng" : h < 14 ? "Chào buổi trưa" : h < 18 ? "Chào buổi chiều" : "Chào buổi tối"; };
const changeDate = (c) => c.createdAt?.toDate ? c.createdAt.toDate() : new Date();
let day = "";                                                 // ngày đang xem ở khung việc cần làm

const card = (go, tone, ic, title, sub, main, foot, pct) => `<button class="mod ${tone}" data-go="${go}" data-scope="all">
  <span class="mod-h">${icon(ic)}${title}</span><span class="small">${sub}</span><b>${main}</b>
  ${pct === undefined ? "" : `<span class="bar"><i style="width:${Math.min(100, pct)}%"></i></span>`}<span class="small">${foot}</span></button>`;

export function adminHtml() {
  const today = todayIso(), wk = addDays(today, 7), min = S.cfg.minCa || 20;
  day ||= today;
  const slots = S.dots.flatMap((d) => visibleSlots(d.id).map((s) => ({ ...s, dot: d, taken: (S.regsBy[d.id] || []).filter((r) => r.slotId === s.id).length })));
  const soon = slots.filter((s) => s.date >= today && s.date <= addDays(today, 14));
  const open = soon.reduce((a, s) => a + Math.max(0, totalNeed(s) - s.taken), 0);
  const openDots = S.dots.filter((d) => statusOf(d) === "MO");
  const dl = openDots.map((d) => d.deadline?.toDate?.()).filter(Boolean).sort((a, b) => a - b)[0];
  const ppl = peopleStats([1, 2, 3]), short = ppl.filter((p) => p.short > 0).length;
  const ch = S.changesAll || [], ch7 = ch.filter((c) => Date.now() - changeDate(c) < 7 * 864e5).length;
  const teachToday = (S.tkbAll || []).filter((t) => t.thu === thuOf(today) && (!t.tuNgay || t.tuNgay <= today) && (!t.denNgay || today <= t.denNgay));
  const tasks = S.tasks || [], done = tasks.filter((t) => t.done).length, late = tasks.filter((t) => !t.done && t.due && t.due < today).length;

  const tos = [1, 2, 3].map((to) => {
    const p = ppl.filter((x) => x.to === to), sum = p.reduce((a, x) => a + x.total, 0);
    return `<tr><td><b>Tổ ${esc(TO_LABEL[to])}</b></td><td>${p.length}</td><td>${sum}</td><td>${p.length ? (sum / p.length).toFixed(1) : "—"}</td>
      <td>${p.filter((x) => x.short > 0).length ? `<span class="pill warn">${p.filter((x) => x.short > 0).length} GV</span>` : `<span class="pill ok">Đủ</span>`}</td>
      <td>${ch.filter((c) => c.to === to).length}</td><td>${(S.tkbAll || []).filter((t) => t.to === to).length}</td></tr>`;
  }).join("");

  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d) => {
    const ss = slots.filter((s) => s.date === d).sort((a, b) => a.ca - b.ca);
    const cs = ch.filter((c) => c.ngay <= d && d <= (c.denNgay || c.ngay));
    const ts = tasks.filter((t) => t.due === d && !t.done);
    if (!ss.length && !cs.length && !ts.length) return "";
    return `<div class="ad-day"><div class="ad-date">${esc(dowOf(d))}<b>${dmOf(d)}</b></div><div>
      ${ss.map((s) => `<div class="ad-ev ${s.taken < totalNeed(s) ? "warn" : "ok"}">Ca ${s.ca} · ${caInfo(s.ca).start} · ${esc(slotWho(s))}${s.mon ? ` · ${esc(s.mon)}` : ""} <span class="small">${s.taken}/${totalNeed(s)} GV</span></div>`).join("")}
      ${cs.map((c) => `<div class="ad-ev info">${esc(c.name)} · ${esc(c.hocPhan || "")} ${esc(c.lop || "")} <span class="small">đổi giờ giảng</span></div>`).join("")}
      ${ts.map((t) => `<div class="ad-ev p">${esc(t.title)} <span class="small">việc cần làm</span></div>`).join("")}</div></div>`;
  }).join("");

  const dayTasks = tasks.filter((t) => t.due === day).sort((a, b) => a.done - b.done);
  const undated = tasks.filter((t) => !t.due && !t.done);
  const tRow = (t) => `<li><label class="check"><input type="checkbox" data-tdone="${esc(t.id)}" ${t.done ? "checked" : ""}><span class="${t.done ? "muted strike" : ""}">${esc(t.title)}</span></label>
    <button class="link" data-tdel="${esc(t.id)}" aria-label="Xoá việc">✕</button></li>`;

  return `<div class="ad-hero"><p>${greet()}, ${esc(S.me.name || "")} · ${esc(fmtLong(today))}${S.cfg.namHoc ? ` · Năm học ${esc(S.cfg.namHoc)}` : ""}</p></div>
  <div class="mods">
    ${card("mg:slots", "pink", "calendarCheck", "Gác thi", "Ca thi & phân công", `${soon.length} ca thi (14 ngày tới)`, `Còn trống ${open} lượt gác`)}
    ${card("mg:slots", "blue", "hourglass", "Đợt đăng ký", "Mở / đóng, hạn chót", `${openDots.length} đợt đang mở`, dl ? `Hạn gần nhất ${dl.toLocaleDateString("vi-VN")}` : "Không có hạn chót")}
    ${card("mg:stats", "violet", "users", "Giảng viên", `Chỉ tiêu ${min} ca/năm`, `${ppl.length} giảng viên`, `${short} GV chưa đủ chỉ tiêu`, ppl.length ? ((ppl.length - short) / ppl.length) * 100 : 0)}
    ${card("me:changes", "green", "building", "Giờ giảng", "Sổ thay đổi giờ giảng", `${ch.length} ghi nhận`, `${ch7} trong 7 ngày qua`)}
    ${card("mg:tkb", "cream", "calendar", "Thời khoá biểu", "Buổi dạy hằng tuần", `${teachToday.length} buổi dạy hôm nay`, `${(S.tkbAll || []).length} buổi trong TKB`)}
    ${card("ad:home", "peach", "listCheck", "Việc cần làm", "To-do của quản trị", `${done} / ${tasks.length} đã xong`, `${late} quá hạn`, tasks.length ? (done / tasks.length) * 100 : 0)}
  </div>
  <div class="card"><div class="card-h"><h2>So sánh 3 tổ</h2><button class="link" data-go="mg:stats" data-scope="all">Xem chi tiết GV</button></div>
    <div class="tbl-wrap"><table class="list"><thead><tr><th>Tổ</th><th>Số GV</th><th>Tổng ca gác</th><th>TB ca/GV</th><th>Chưa đủ ${min} ca</th><th>Đổi giờ giảng</th><th>Buổi TKB</th></tr></thead><tbody>${tos}</tbody></table></div></div>
  <div class="ad-grid">
    <div class="card"><div class="card-h"><h2>7 ngày tới</h2><span class="small">ca thi · đổi giờ giảng · việc</span></div>${days || `<p class="muted">Không có gì trong 7 ngày tới.</p>`}</div>
    <div class="card ad-todo"><div class="card-h"><h2>Việc cần làm</h2>
      <span class="ad-nav"><button class="link" data-tday="-1" aria-label="Ngày trước">‹</button><button class="link" data-tday="0">${day === today ? "Hôm nay" : dmOf(day)}</button><button class="link" data-tday="1" aria-label="Ngày sau">›</button></span></div>
      <ul class="ad-tasks">${dayTasks.map(tRow).join("") || `<li class="muted">Không có việc trong ngày.</li>`}</ul>
      ${undated.length ? `<p class="small">Chưa đặt ngày</p><ul class="ad-tasks">${undated.map(tRow).join("")}</ul>` : ""}
      <form id="tForm" class="ad-add"><input class="field" id="tTitle" maxlength="300" placeholder="Thêm việc cho ngày này…" aria-label="Thêm việc"><button class="primary" type="submit">Thêm</button></form>
      ${late ? `<p class="small warnc">${late} việc quá hạn chưa xong.</p>` : ""}</div>
  </div>`;
}

export function adminClick(e) {
  let el;
  if ((el = e.target.closest("[data-tday]"))) { const n = Number(el.dataset.tday); day = n ? addDays(day || todayIso(), n) : todayIso(); S.render(); return true; }
  if ((el = e.target.closest("[data-tdel]"))) { deleteDoc(doc(db, "tasks", el.dataset.tdel)).catch((er) => toast("Không xoá được (" + er.code + ").")); return true; }
  return false;
}
export function adminChange(e) {
  const id = e.target.dataset?.tdone;
  if (!id) return false;
  updateDoc(doc(db, "tasks", id), { done: e.target.checked }).catch((er) => toast("Không lưu được (" + er.code + ")."));
  return true;
}
document.addEventListener("submit", (e) => {
  if (e.target.id !== "tForm") return;
  e.preventDefault();
  const title = $("tTitle").value.trim();
  if (!title) return;
  $("tTitle").value = "";                                    // xoá trước để trang được vẽ lại khi việc mới về
  addDoc(collection(db, "tasks"), { title, due: day || todayIso(), done: false, by: S.me.email, at: serverTimestamp() })
    .catch((er) => { if ($("tTitle")) $("tTitle").value = title; toast("Không lưu được (" + er.code + ")."); });
});
export const adminBusy = () => document.activeElement?.id === "tTitle" && !!$("tTitle").value;
