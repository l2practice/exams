// Trang "Quản trị" — chỉ quản trị toàn khoa (role x) thấy. Bố cục theo trang Tổng quan của My Department:
// lời chào · thẻ module · so sánh 3 tổ · 7 ngày tới · việc cần làm (to-do riêng của quản trị, lưu ở collection "tasks").
import { collection, doc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { addDoc, updateDoc } from "./fsw.js";   // ghi kèm dấu thời gian "u"
import { db, S, $, esc, toast, ask, TO_LABEL, caInfo, dowOf, dmOf, fmtLong, todayIso, isoOf, statusOf, totalNeed, slotWho, visibleSlots, manageTos, needOf, byTen } from "./core.js";
import { teachOf, fmtT } from "./pcgd.js";
import { peopleStats, post } from "./manage.js";
import { tkbOn } from "./tkb.js";
import { icon } from "./icons.js";
import { agendaHtml } from "./agenda.js";
import { pcGapLine } from "./pccheck.js";

const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return isoOf(d); };
const changeDate = (c) => c.createdAt?.toDate ? c.createdAt.toDate() : new Date();
let day = "";                                                 // ngày đang xem ở khung việc cần làm

const card = (go, tone, ic, title, sub, main, foot, pct, sc = "all") => `<button class="mod ${tone}" data-go="${go}" data-scope="${sc}">
  <span class="mod-h">${icon(ic)}${title}</span><span class="small">${sub}</span><b>${main}</b>
  ${pct === undefined ? "" : `<span class="bar"><i style="width:${Math.min(100, pct)}%"></i></span>`}<span class="small">${foot}</span></button>`;

/** Ca coi thi sắp tới của GV đã xoá khỏi tab GiaoVien (nghỉ việc): chỗ vẫn bị giữ, cần gỡ để tổ khác đăng ký. */
function goneRegs() {
  if (!S.teachersLoaded || !S.roster?.length) return [];
  const known = new Set([...S.roster, ...(S.teachersAll || [])].map((t) => String(t.email || "").toLowerCase())), today = todayIso();
  return (S.dotsAll || S.dots).flatMap((d) => S.regsBy[d.id] || []).filter((r) => r.date >= today && !known.has(String(r.email || "").toLowerCase()));
}
function goneHtml() {
  const rs = goneRegs(); if (!rs.length) return "";
  const by = {}; rs.forEach((r) => (by[r.email] ||= { name: r.name || r.email, list: [] }).list.push(r));
  return `<div class="warnbox gone-box"><b>GV đã xoá khỏi danh sách nhưng còn ${rs.length} ca coi thi sắp tới</b> — chỗ vẫn bị giữ, ca sẽ thiếu người. Gỡ để GV khác đăng ký thay:
    <ul>${Object.entries(by).map(([e, p]) => `<li><b>${esc(p.name)}</b>: ${p.list.sort((a, b) => a.date.localeCompare(b.date) || a.ca - b.ca).map((r) => `${dmOf(r.date)} Ca ${r.ca}`).join(", ")}
      <button class="danger" data-gone="${esc(e)}">Gỡ ${p.list.length} ca</button></li>`).join("")}</ul></div>`;
}
async function goneRemove(email) {
  const list = goneRegs().filter((r) => r.email === email); if (!list.length) return;
  const ok = await ask({ title: `Gỡ ${list.length} ca coi thi của ${list[0].name || email}?`, danger: true, ok: "Gỡ ca", cancel: "Giữ lại",
    text: "GV này đã bị xoá khỏi danh sách giảng viên. Sau khi gỡ, các ca này trống chỗ để GV khác đăng ký. Không gửi email cho ai." });
  if (!ok) return;
  try {
    const res = await post("assign", { mode: "remove", items: list.map((r) => ({ slotId: r.slotId, email: r.email })) });
    if (!res?.ok) throw new Error(res?.error || "lỗi");
    const bad = (res.skipped || []).length;
    toast(bad ? `Đã gỡ ${res.done} ca; ${bad} ca chưa gỡ được. Kiểm tra đã triển khai Code.gs mới chưa.` : `Đã gỡ ${res.done} ca coi thi.`);
  } catch (e) { toast("Chưa gỡ được (" + e.message + ")."); }
}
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
  const teachToday = (S.tkbAll || []).filter((t) => tkbOn(t, today, S.tkbAll));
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

  return `${agendaHtml(S.cfg.namHoc ? ` · Năm học ${esc(S.cfg.namHoc)}` : "")}${goneHtml()}${pcGapLine([1, 2, 3])}
  <div class="mods">
    ${card("mg:slots", "pink", "calendarCheck", "Coi thi", "Ca thi & phân công", `${soon.length} ca thi (14 ngày tới)`, `Còn trống ${open} lượt coi thi`)}
    ${card("mg:slots", "blue", "hourglass", "Đợt đăng ký", "Mở / đóng, hạn chót", `${openDots.length} đợt đang mở`, dl ? `Hạn gần nhất ${dl.toLocaleDateString("vi-VN")}` : "Không có hạn chót")}
    ${card("mg:stats", "violet", "users", "Giảng viên", `Chỉ tiêu ${min} ca/năm`, `${ppl.length} giảng viên`, `${short} GV chưa đủ chỉ tiêu`, ppl.length ? ((ppl.length - short) / ppl.length) * 100 : 0)}
    ${card("me:changes", "green", "building", "Giờ giảng", "Sổ thay đổi giờ giảng", `${ch.length} ghi nhận`, `${ch7} trong 7 ngày qua`)}
    ${card("mg:tkb", "cream", "calendar", "Thời khoá biểu", "Buổi dạy hằng tuần", `${teachToday.length} buổi dạy hôm nay`, `${(S.tkbAll || []).length} buổi trong TKB`)}
    ${card("ad:home", "peach", "listCheck", "Việc cần làm", "To-do của quản trị", `${done} / ${tasks.length} đã xong`, `${late} quá hạn`, tasks.length ? (done / tasks.length) * 100 : 0)}
  </div>
  <div class="card"><div class="card-h"><h2>So sánh 3 tổ</h2><button class="link" data-go="mg:stats" data-scope="all">Xem chi tiết GV</button></div>
    <div class="tbl-wrap"><table class="list"><thead><tr><th>Tổ</th><th>Số GV</th><th>Tổng ca coi thi</th><th>TB ca/GV</th><th>Chưa đủ ${min} ca</th><th>Đổi giờ giảng</th><th>Buổi TKB</th></tr></thead><tbody>${tos}</tbody></table></div></div>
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
  if ((el = e.target.closest("[data-gone]"))) { el.disabled = true; goneRemove(el.dataset.gone).finally(() => (el.disabled = false)); return true; }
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

// =====================================================================  Tổng quan tổ: như Tổng quan khoa nhưng chỉ số liệu của tổ mình
export function teamHomeHtml() {
  const tos = manageTos(), today = todayIso(), min = S.cfg.minCa || 20;
  const inTo = (s) => tos.some((t) => needOf(s, t) > 0);
  const slots = S.dots.flatMap((d) => visibleSlots(d.id).filter(inTo).map((s) => ({ ...s, taken: (S.regsBy[d.id] || []).filter((r) => r.slotId === s.id && tos.includes(r.to)).length, need: tos.reduce((a, t) => a + needOf(s, t), 0) })));
  const soon = slots.filter((s) => s.date >= today && s.date <= addDays(today, 14)), open = soon.reduce((a, s) => a + Math.max(0, s.need - s.taken), 0);
  const ppl = peopleStats(tos), short = ppl.filter((p) => p.short > 0).length;
  const tkb = (S.tkbAll || []).filter((t) => tos.includes(Number(t.to)));
  const pcOf = (p) => teachOf(p.email, p.to), thua = ppl.filter((p) => pcOf(p)?.over > 0).length;   // theo Phân công giảng dạy
  const ch = (S.changesAll || []).filter((c) => tos.includes(c.to)), ch7 = ch.filter((c) => Date.now() - changeDate(c) < 7 * 864e5).length;
  const teachToday = tkb.filter((t) => tkbOn(t, today, tkb));
  const radeN = (S.rade || []).filter((r) => tos.includes(Number(r.to))), radeOk = radeN.filter((r) => r.raDe).length;
  const sc = tos.length === 3 ? "all" : "to";
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d) => {
    const ss = slots.filter((s) => s.date === d).sort((a, b) => a.ca - b.ca), cs = ch.filter((c) => c.ngay <= d && d <= (c.denNgay || c.ngay));
    if (!ss.length && !cs.length) return "";
    return `<div class="ad-day"><div class="ad-date">${esc(dowOf(d))}<b>${dmOf(d)}</b></div><div>
      ${ss.map((s) => `<div class="ad-ev ${s.taken < s.need ? "warn" : "ok"}">Ca ${s.ca} · ${caInfo(s.ca).start} · ${esc(slotWho(s))}${s.mon ? ` · ${esc(s.mon)}` : ""} <span class="small">${s.taken}/${s.need} GV tổ</span></div>`).join("")}
      ${cs.map((c) => `<div class="ad-ev info">${esc(c.name)} · ${esc(c.hocPhan || "")} ${esc(c.lop || "")} <span class="small">đổi giờ giảng</span></div>`).join("")}</div></div>`;
  }).join("");
  const rows = ppl.slice().sort((a, b) => byTen(a.name, b.name)).map((p) => { const pc = pcOf(p);
    return `<tr><td>${esc(p.name)}</td><td><b>${p.total}</b> / ${min}</td><td>${p.short ? `<span class="pill warn">thiếu ${p.short}</span>` : `<span class="pill ok">Đủ</span>`}</td>
      <td>${pc ? `<b>${fmtT(pc.tiet)}</b> / ${fmtT(pc.chuan)}` : `<span class="muted">Chưa có phân công</span>`}</td><td>${pc && pc.over > 0 ? `<span class="pill ok">+${fmtT(pc.over)}</span>` : pc && pc.thieu ? `<span class="pill warn">thiếu ${fmtT(pc.thieu)}</span>` : ""}</td></tr>`; }).join("");
  return `${agendaHtml(` · Tổ ${esc(tos.map((t) => TO_LABEL[t]).join(", "))}`)}${pcGapLine(tos)}
  <div class="mods">
    ${card("mg:stats", "violet", "users", "Giảng viên", `Chỉ tiêu ${min} ca/năm`, `${ppl.length} giảng viên`, `${short} GV chưa đủ ca coi thi`, ppl.length ? ((ppl.length - short) / ppl.length) * 100 : 0, sc)}
    ${card("mg:team", "cream", "calendar", "Lịch dạy", "Định mức theo Phân công giảng dạy", `${teachToday.length} buổi dạy hôm nay`, `${thua} GV vượt định mức · ${tkb.length} buổi/tuần`, undefined, sc)}
    ${card("mg:changes", "green", "building", "Đổi giờ giảng", "Ghi nhận của GV trong tổ", `${ch.length} ghi nhận`, `${ch7} trong 7 ngày qua`, undefined, sc)}
    ${card("mg:slots", "pink", "calendarCheck", "Coi thi", "Ca thi có GV của tổ", `${soon.length} ca thi (14 ngày tới)`, `Còn trống ${open} lượt coi thi`, undefined, sc)}
    ${card("mg:rade", "blue", "pencil", "Ra đề & chấm thi", "Phân công môn của tổ", `${radeOk} / ${radeN.length} môn có người ra đề`, `${radeN.filter((r) => r.raDe && !r.daNop).length} môn chưa nộp đề`, radeN.length ? (radeOk / radeN.length) * 100 : 0, sc)}
  </div>
  <div class="card"><div class="card-h"><h2>Giảng viên trong tổ</h2><button class="link" data-go="mg:stats" data-scope="${sc}">Xem chi tiết</button></div>
    <div class="tbl-wrap"><table class="list"><thead><tr><th>Giảng viên</th><th>Ca coi thi</th><th>Tình trạng</th><th>Tổng số tiết / định mức</th><th>Vượt / thiếu</th></tr></thead><tbody>${rows || `<tr><td colspan="5" class="muted">Chưa có giảng viên.</td></tr>`}</tbody></table></div></div>
  <div class="card"><div class="card-h"><h2>7 ngày tới</h2><span class="small">ca thi · đổi giờ giảng</span></div>${days || `<p class="muted">Không có gì trong 7 ngày tới.</p>`}</div>`;
}
