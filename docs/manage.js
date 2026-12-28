// Trang của tổ trưởng: Thống kê giảng viên trong tổ + Thêm ca thi mới.
// Tổ trưởng (tt1/tt2/tt3) chỉ thấy và chỉ sửa được phần của tổ mình; quản trị (x) thấy cả 3 tổ. Luật Firestore cũng ép như vậy.
import { doc, serverTimestamp, getDocs, collection, query, where } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { writeBatch, updateDoc } from "./fsw.js";   // ghi kèm dấu thời gian "u"
import { scriptUrl } from "./firebase-config.js";
import { exportExamXlsx } from "./xlsx-export.js";
import { icon } from "./icons.js";
import { tietOf } from "./mytkb.js";
import { teachOf, fmtT } from "./pcgd.js";
import { detectKN, slotKeys, knOf, knText, knPicker, readPicker, brush, setBrush, brushBar, brushBtns, KHOA_OPTS, NGANH_GROUPS } from "./kn.js";
import {
  auth, db, S, $, esc, toast, ask, NGANH, TO_LABEL, TO_SHORT, caInfo, dowOf, dmOf, fmtLong, todayIso, isoOf, parseDates, manageTos,
  statusOf, canEditCa, notOpenYet, isFaculty, allScope, COSO, coSoTxt, STATUS_LABEL, needOf, slotId, slotWho, khoaTxt, nganhTxt, isOther, otherCode, visibleSlots, findSlot, khoaList, khoaNam,
  byTen, staffList,
} from "./core.js";
import { tkbInHk } from "./tkb.js";

const dmy = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
function sampleDates() { const a = new Date(); a.setDate(a.getDate() + 14); const b = new Date(a); b.setDate(b.getDate() + 4); return `${dmy(a)}\n${dmy(a)}-${dmy(b)}`; }
const dotName = (id) => (S.dotsAll || S.dots).find((d) => d.id === id)?.name || "";
const scopeLabel = () => (allScope() ? "Toàn khoa (cả 3 tổ)" : `Tổ ${TO_LABEL[manageTos()[0]]}`);

// =====================================================================  1. Thống kê giảng viên
export function peopleStats(tos = manageTos()) {
  const min = S.cfg.minCa || 20, today = todayIso();
  const by = {};
  S.dots.flatMap((d) => S.regsBy[d.id] || []).forEach((r) => (by[r.email] ||= []).push(r));
  return S.teachersAll.filter((t) => tos.includes(t.to)).map((t) => {
    const list = [...(by[t.email] || [])].sort((a, b) => a.date.localeCompare(b.date) || a.ca - b.ca);
    const prior = Number(t.prior || 0), total = prior + list.length, past = list.filter((r) => r.date < today).length;
    return { email: t.email, name: t.name, to: t.to, prior, list, total, done: prior + past, upcoming: list.length - past, short: Math.max(0, min - total) };
  }).sort((a, b) => b.short - a.short || byTen(a.name, b.name));
}

function detailHtml(p, cols) {
  const today = todayIso();
  const rows = p.list.map((r) => {
    const s = findSlot(r.slotId), ci = caInfo(r.ca);
    return `<tr><td>${esc(fmtLong(r.date))}</td><td>Ca ${r.ca} · ${ci.start} <span class="small">(có mặt ${ci.arrive})</span></td><td>${s ? esc(khoaTxt(s)) : "—"}</td><td>${s ? esc(nganhTxt(s)) : "—"}</td>
      <td>${esc(s?.mon || "")}</td><td>${esc(dotName(r.dotId))}</td><td><span class="pill ${r.date < today ? "ok" : "warn"}">${r.date < today ? "Đã coi thi" : "Sắp tới"}</span></td></tr>`;
  }).join("");
  return `<tr class="gv-detail"><td colspan="${cols}"><div class="detail">
    <div class="small">${p.prior} ca đã coi thi trước khi dùng app (chỉ có số lượng, không có chi tiết)</div>
    <table class="list"><thead><tr><th>Ngày</th><th>Ca</th><th>Khoá</th><th>Ngành</th><th>Môn</th><th>Đợt</th><th></th></tr></thead>
    <tbody>${rows || `<tr><td colspan="7" class="muted">Chưa đăng ký ca nào trên app.</td></tr>`}</tbody></table></div></td></tr>`;
}

/** Ô "Đã đăng ký": số người; bấm để xem tên. Tổ trưởng / thư ký / quản trị: xoá tên người không đi coi thi,
 *  ghi thêm người coi thay (cả khi ca đã qua, đợt đã đóng). Tổ trưởng chỉ sửa GV tổ mình (máy chủ cũng kiểm tra). */
const regOpen = new Set(), regBusy = new Set(), regSel = new Map();   // ô tên đang mở / đang gửi / GV đã chọn (giữ khi bảng vẽ lại)
const canFix = (r) => isFaculty() || Number(r.homeTo ?? r.to) === Number(S.me.leadTo) || r.addedBy === S.me.email;
function regCell(dotId, id) {
  const rs = (S.regsBy[dotId] || []).filter((r) => r.slotId === id);
  const nm = (e) => S.roster.find((x) => x.email === e)?.name;
  const has = new Set(rs.map((r) => r.email));
  const pool = S.roster.concat(staffList()).filter((g) => !has.has(g.email) && (isFaculty() || Number(g.to) === Number(S.me.leadTo))).sort((a, b) => byTen(a.name, b.name));
  const li = (r) => { const k = id + "|" + r.email;
    return `<li><span>${esc(nm(r.email) || r.name)}</span>${regBusy.has(k) ? `<span class="small muted">…</span>` : canFix(r) ? `<button class="linkbtn bad-t" data-regrm="${esc(id)}" data-email="${esc(r.email)}" data-name="${esc(nm(r.email) || r.name)}" aria-label="Xoá ${esc(nm(r.email) || r.name)} khỏi ca này">Xoá</button>` : ""}</li>`; };
  const add = pool.length ? `<div class="reg-add"><select class="field" data-regaddsel="${esc(id)}" aria-label="Chọn giảng viên để ghi thêm"><option value="">+ Ghi thêm người coi thi…</option>${pool.map((g) => `<option value="${esc(g.email)}" ${regSel.get(id) === g.email ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select><button class="mini" data-regadd="${esc(id)}">Ghi</button></div>` : "";
  return `<details class="reg-who" ${regOpen.has(id) ? "open" : ""}><summary data-regwho="${esc(id)}"><b>${rs.length}</b> người · Xem tên</summary><ol>${rs.map(li).join("")}</ol>${add}</details>`;
}
async function regFix(slotId, email, name, mode) {
  const s = findSlot(slotId); if (!s || !email) return;
  const add = mode === "add";
  if (!(await ask({ title: add ? `Ghi ${name} vào ca này?` : `Xoá ${name} khỏi ca này?`, ok: add ? "Ghi tên" : "Xoá tên", cancel: "Thôi", danger: !add,
    rows: [["Ngày", fmtLong(s.date)], ["Ca", `Ca ${s.ca} · ${caInfo(s.ca).start}`], ["Khoá - Ngành", slotWho(s)]],
    text: add ? "Dùng khi người này đã coi thi thay." : "Dùng khi người này không đi coi thi. Ca bị bỏ khỏi lịch và số ca của người này." }))) return;
  const k = slotId + "|" + email; regBusy.add(k); S.render();
  try {
    const j = await post("assign", { mode, items: [{ slotId, email }] }), why = j.skipped?.[0]?.why;
    toast(j.ok && j.done ? (add ? `Đã ghi ${name}.` : `Đã xoá ${name}.`) : "Chưa làm được: " + ({ full: "ca đã đủ người, xoá tên người không coi trước", overlap: "người này đã có ca trùng giờ", already: "đã có trong ca", forbidden: "ngoài quyền của bạn (chỉ sửa GV tổ mình)", registration: "không tìm thấy đăng ký", teacher: "GV chưa thuộc tổ nào", slot: "không tìm thấy ca" }[why] || j.error || "lỗi"));
  } catch { toast("Lỗi mạng, thử lại."); }
  regBusy.delete(k); if (add) regSel.delete(slotId); S.render();
}
function missingHtml() {
  const tos = manageTos(), rows = [];
  for (const d of S.dots) {
    if (statusOf(d) === "DONG") continue;
    const regs = S.regsBy[d.id] || [];
    for (const s of visibleSlots(d.id)) {
      if (!tos.some((t) => needOf(s, t) > 0)) continue;                          // ca do tổ mình nhập; thiếu người tính chung cả ca
      const n = needOf(s, 1) + needOf(s, 2) + needOf(s, 3), c = regs.filter((r) => r.slotId === s.id).length;
      if (c < n) rows.push({ d, s, miss: [`thiếu ${n - c}/${n}`] });
    }
  }
  rows.sort((a, b) => a.s.date.localeCompare(b.s.date) || a.s.ca - b.s.ca);
  const body = rows.map(({ d, s, miss }) => `<tr><td>${esc(d.name)}</td><td>${esc(dowOf(s.date))} ${dmOf(s.date)}</td><td>Ca ${s.ca} (${caInfo(s.ca).start})</td><td>${esc(slotWho(s))}</td><td>${esc(s.mon || "")}</td><td>${miss.map(esc).join(", ")}</td></tr>`).join("");
  const mineN = rows.length, allN = S.dots.filter((d) => statusOf(d) !== "DONG").reduce((a, d) => a + visibleSlots(d.id).length, 0);
  return `<details class="card more"><summary><b>Ca còn thiếu người</b> <span class="small">(${mineN} ca của ${esc(scopeLabel())} · ${allN} ca đang mở toàn khoa)</span></summary>
    <div class="tbl-wrap"><table class="list"><thead><tr><th>Đợt</th><th>Ngày</th><th>Ca</th><th>Khoá - Ngành</th><th>Môn</th><th>Còn thiếu</th></tr></thead>
    <tbody>${body || `<tr><td colspan="6" class="okc">Mọi ca đều đủ người.</td></tr>`}</tbody></table></div></details>`;
}

const skeleton = () => `<div class="kpis4">${[1, 2, 3, 4].map(() => `<div class="kpi skel"><span class="kicon"></span><div><div class="kv">&nbsp;</div><div class="kl">&nbsp;</div></div></div>`).join("")}</div>
  <div class="card skel-rows" aria-busy="true" aria-live="polite"><p class="small">Đang tải danh sách giảng viên…</p>${[1, 2, 3, 4].map(() => `<div class="skel-row"></div>`).join("")}</div>`;

// 2 thẻ con: giờ coi thi / giờ dạy
const statTabs = () => `<div class="seg stat-tabs"><button class="${S.statTab !== "day" ? "on" : ""}" data-stattab="thi">Giờ coi thi</button><button class="${S.statTab === "day" ? "on" : ""}" data-stattab="day">Giờ dạy</button></div>`;
function dayStatsHtml() {
  // Số tiết, định mức, vượt / thiếu: theo bảng Phân công giảng dạy (như trang Phân công và Tổng quan); số buổi/tuần theo TKB.
  // GV chưa có phân công: ghi số tiết theo TKB, đánh dấu "tạm", không so định mức.
  const tos = manageTos(), by = {};
  (S.tkbAll || []).filter((t) => tos.includes(Number(t.to)) && tkbInHk(t)).forEach((t) => (by[t.email] ||= []).push(t));
  const rows = S.teachersAll.filter((t) => tos.includes(t.to)).map((t) => { const list = by[t.email] || [], pc = teachOf(t.email, t.to);
    return pc ? { name: t.name, to: t.to, buoi: list.length, tiet: pc.tiet, chuan: pc.chuan, thieu: pc.thieu, thua: Math.max(0, pc.over), pt: pc.phuTroi, hd: pc.hopDong, tam: false }
      : { name: t.name, to: t.to, buoi: list.length, tiet: tietOf(list), chuan: 0, thieu: 0, thua: 0, tam: true }; });
  const gs = S.daySort || { k: "tiet", dir: -1 };
  rows.sort((a, b) => gs.dir * (gs.k === "name" ? byTen(a.name, b.name) : (a[gs.k] - b[gs.k]) || byTen(a.name, b.name)));
  const th = (k, l, cls = "") => `<th${cls ? ` class="${cls}"` : ""}><button class="th-sort" data-daysort="${k}">${l}${gs.k === k ? (gs.dir > 0 ? " ▲" : " ▼") : ""}</button></th>`;
  const pcRows = rows.filter((r) => !r.tam), sum = pcRows.reduce((a, r) => a + r.tiet, 0), nThua = pcRows.filter((r) => r.thua).length, nThieu = pcRows.filter((r) => r.thieu).length, nTam = rows.length - pcRows.length;
  const kpi = (cls, ic, v, l) => `<div class="kpi"><span class="kicon ${cls}">${icon(ic)}</span><div><div class="kv">${v}</div><div class="kl">${l}</div></div></div>`;
  return `<div class="kpis4">${kpi("violet", "users", rows.length, "Giảng viên")}${kpi("blue", "calendar", fmtT(sum), "Tổng số tiết (theo phân công)")}${kpi("green", "hourglass", nThieu, "GV còn thiếu tiết")}${kpi("orange", "checkCircle", nThua, "GV vượt định mức")}</div>
    <div class="toolbar">${statTabs()}</div>
    <p class="small muted">Số tiết cả năm theo <b>Phân công giảng dạy</b> (đã quy đổi, gồm miễn giảm, NCKH, công tác khác), so với định mức năm của từng GV.${nTam ? ` ${nTam} GV chưa có phân công: hiện số tiết theo thời khoá biểu (<i>tạm</i>).` : ""}</p>
    <div class="tbl-wrap"><table class="list"><thead><tr><th class="m-hide">#</th>${th("name", "Giảng viên")}${allScope() ? th("to", "Tổ", "m-hide") : ""}${th("buoi", "Buổi / tuần", "m-hide")}${th("tiet", "Tổng số tiết / định mức")}${th("thieu", "Còn thiếu")}${th("thua", "Vượt định mức")}</tr></thead>
    <tbody>${rows.map((r, i) => `<tr><td class="m-hide">${i + 1}</td><td>${esc(r.name)}</td>${allScope() ? `<td class="m-hide">${esc(TO_SHORT[r.to] || "")}</td>` : ""}<td class="m-hide">${r.buoi}</td><td>${r.tam ? `<b>${fmtT(r.tiet)}</b> <span class="small muted">tạm (TKB)</span>` : `<b>${fmtT(r.tiet)}</b> / ${fmtT(r.chuan)}`}</td><td>${r.thieu ? fmtT(r.thieu) : ""}</td><td>${r.thua ? `<span class="pill ok">+${fmtT(r.thua)}</span>${r.hd ? `<div class="small muted">PT ${fmtT(r.pt)} · HĐ ${fmtT(r.hd)}</div>` : ""}` : ""}</td></tr>`).join("") || `<tr><td colspan="7" class="muted">Chưa có giảng viên.</td></tr>`}</tbody></table></div>`;
}

export function statsHtml() {
  if (!S.teachersLoaded || !S.dotsLoaded) return skeleton();
  if (S.statTab === "day") return dayStatsHtml();
  const min = S.cfg.minCa || 20, all = peopleStats();
  const nShort = all.filter((p) => p.short > 0).length, nOk = all.length - nShort, sumDone = all.reduce((a, p) => a + p.total, 0);
  const shown = all.filter((p) => S.gvFilter === "all" || (S.gvFilter === "short" ? p.short > 0 : p.short === 0));
  const gs = S.gvSort;                                      // bấm tiêu đề cột để sắp xếp; bấm lại để đảo chiều
  if (gs) shown.sort((a, b) => gs.dir * (gs.k === "name" ? byTen(a.name, b.name) : (a[gs.k] - b[gs.k]) || byTen(a.name, b.name)));
  const th = (k, l, cls = "") => `<th${cls ? ` class="${cls}"` : ""}><button class="th-sort" data-gvsort="${k}">${l}${gs?.k === k ? (gs.dir > 0 ? " ▲" : " ▼") : ""}</button></th>`;
  const cols = allScope() ? 7 : 6;
  const rows = shown.map((p, i) => `
    <tr class="gv-row ${S.openGv === p.email ? "open" : ""}" data-gv="${esc(p.email)}">
      <td class="m-hide">${i + 1}</td>
      <td><button class="link">${S.openGv === p.email ? "▾" : "▸"} ${esc(p.name)}</button></td>
      ${allScope() ? `<td class="m-hide">${esc(TO_SHORT[p.to] || "")}</td>` : ""}
      <td><b>${p.total}</b> / ${min}</td><td class="m-hide">${p.done}</td><td class="m-hide">${p.upcoming}</td>
      <td>${p.short}</td>
      <td><span class="pill ${p.short ? "bad" : "ok"}">${p.short ? "Chưa đủ" : "Đủ"}</span></td></tr>
    ${S.openGv === p.email ? detailHtml(p, cols + 1) : ""}`).join("");
  const kpi = (cls, ic, v, l) => `<div class="kpi"><span class="kicon ${cls}">${icon(ic)}</span><div><div class="kv">${v}</div><div class="kl">${l}</div></div></div>`;
  return `<div class="kpis4">${kpi("violet", "users", all.length, "Giảng viên")}${kpi("green", "checkCircle", nOk, `Đủ ${min} ca`)}${kpi("orange", "hourglass", nShort, "Chưa đủ")}${kpi("blue", "calendarCheck", sumDone, "Tổng số ca đã coi thi")}</div>
    <div class="toolbar">${statTabs()}<span class="grow"></span>
      <select class="sel" data-sel="gvf" aria-label="Trạng thái">${[["all", "Tất cả trạng thái"], ["short", "Chưa đủ"], ["ok", "Đã đủ"]].map(([v, l]) => `<option value="${v}" ${S.gvFilter === v ? "selected" : ""}>${l}</option>`).join("")}</select>
      <button class="primary nowrap" id="btnCsv">${icon("list")} Tải CSV</button></div>
    <div class="tbl-wrap"><table class="list stats-tbl"><thead><tr><th class="m-hide">#</th>${th("name", "Giảng viên")}${allScope() ? th("to", "Tổ", "m-hide") : ""}${th("total", "Tổng ca")}${th("done", "Đã coi thi", "m-hide")}${th("upcoming", "Sắp tới", "m-hide")}${th("short", "Còn thiếu")}<th>Tình trạng</th></tr></thead>
      <tbody>${rows || `<tr><td colspan="${cols + 1}" class="muted">Không có giảng viên nào.</td></tr>`}</tbody></table></div>
    ${staffStatsHtml()}${missingHtml()}`;
}

/** Văn phòng khoa (thư ký không thuộc tổ): không có định mức, không tính vào số liệu của tổ. Chỉ quản trị / thư ký khoa thấy. */
function staffStatsHtml() {
  if (!allScope() || !staffList().length) return "";
  const ppl = peopleStats([0]).filter((p) => staffList().some((t) => t.email === p.email)).sort((a, b) => byTen(a.name, b.name));
  const rows = ppl.map((p) => `
    <tr class="gv-row ${S.openGv === p.email ? "open" : ""}" data-gv="${esc(p.email)}">
      <td><button class="link">${S.openGv === p.email ? "▾" : "▸"} ${esc(p.name)}</button></td>
      <td><b>${p.total}</b></td><td>${p.done}</td><td>${p.upcoming}</td></tr>
    ${S.openGv === p.email ? detailHtml(p, 4) : ""}`).join("");
  return `<div class="card staff-stats"><h2>Văn phòng khoa</h2><p class="small muted">Thư ký khoa coi thi khi cần; không có định mức và không tính vào số liệu của tổ. Chỉ quản trị khoa thấy phần này.</p>
    <div class="tbl-wrap"><table class="list stats-tbl"><thead><tr><th>Họ tên</th><th>Tổng ca</th><th>Đã coi thi</th><th>Sắp tới</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}

// =====================================================================  Hoạt động: ai đăng ký / huỷ / đổi ca (Apps Script ghi, mới nhất trước)
// Lượt truy cập app (chỉ quản trị / thư ký khoa): nút nhỏ ở trang Hoạt động, bấm mới tải
const visits = { open: false, day: "", list: null, err: "" };
function loadVisits() {
  visits.list = null; visits.err = "";
  getDocs(query(collection(db, "logins"), where("day", "==", visits.day)))
    .then((qs) => { visits.list = qs.docs.map((d) => d.data()).sort((a, b) => (b.at?.toMillis?.() || 0) - (a.at?.toMillis?.() || 0)); S.render(); })
    .catch((e) => { visits.err = "Chưa tải được (" + (e.code || e.message) + "). Kiểm tra đã Publish luật Firestore mới chưa."; S.render(); });
}
function visitsHtml() {
  if (!isFaculty() || !allScope()) return "";
  const btn = `<button class="ghost mini visits-btn" data-visits title="Lượt truy cập app">${icon("eye")} Lượt truy cập</button>`;
  if (!visits.open) return `<div class="row" style="justify-content:flex-end">${btn}</div>`;
  const L = visits.list, ppl = L ? [...new Set(L.map((v) => v.email))].length : 0;
  const tm = (v) => (v.at?.toDate ? v.at.toDate().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" }) : "");
  return `<div class="card visits"><div class="card-h"><h2>${icon("eye")} Lượt truy cập</h2><button class="link" data-visits>Đóng</button></div>
    <div class="toolbar"><label for="visitDay" style="margin:0"><b>Ngày</b></label><input class="field" type="date" id="visitDay" value="${esc(visits.day)}" style="max-width:200px"></div>
    ${visits.err ? `<div class="err">${esc(visits.err)}</div>` : !L ? `<p class="muted">Đang tải…</p>` : `<p><b>${L.length}</b> lượt mở app · <b>${ppl}</b> người</p>
      ${L.length ? `<div class="tbl-wrap"><table class="list"><thead><tr><th>Giờ</th><th>Giảng viên</th><th>Email</th></tr></thead><tbody>${L.map((v) => `<tr><td>${tm(v)}</td><td>${esc(v.name)}</td><td class="small">${esc(v.email)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">Không có ai mở app trong ngày này.</p>`}`}</div>`;
}

export function newsHtml() {
  const tos = manageTos(), today = todayIso();
  if (!S.news) return visitsHtml() + `<div class="card center muted">Đang tải hoạt động…</div>`;
  const items = (S.news || []).filter((n) => n.namHoc === S.cfg.namHoc && (allScope() || tos.includes(n.bucket) || tos.includes(n.homeTo)));
  if (!items.length) return visitsHtml() + `<div class="card center muted">Chưa có hoạt động nào. Khi giảng viên đăng ký, huỷ hoặc đổi ca, thông tin sẽ hiện ở đây.</div>`;
  const verb = { register: ["ok", "đã đăng ký"], cancel: ["bad", "đã huỷ"], exchange: ["warn", "đã đổi ca cho"] };
  const hm = (at) => at.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  // Gom các thao tác liền nhau của cùng một người, cùng loại, cùng phút thành 1 dòng gọn; bấm vào mới bung chi tiết
  const groups = [];
  for (const n of items) {
    const at = n.at?.toDate ? n.at.toDate() : new Date(n.at), m = String(n.name || "").match(/^(.*) \(do (.+) ghi\)$/);
    const it = { ...n, at, who: m ? m[1] : n.name, actor: m ? m[2] : n.name, byMgr: !!m };
    const g = groups[groups.length - 1], key = `${it.actor}|${n.type}|${isoOf(at)} ${hm(at)}|${it.byMgr}`;
    if (g && g.key === key) g.list.push(it); else groups.push({ key, list: [it] });
  }
  let last = "", html = "";
  for (const { list } of groups) {
    const f = list[0], day = isoOf(f.at), [cls, v] = verb[f.type] || ["", f.type];
    if (day !== last) { last = day; html += `<div class="dayhead2"><b>${day === today ? "Hôm nay" : esc(fmtLong(day))}</b></div>`; }
    const days = [...new Set(list.map((x) => dmOf(x.date)))], gv = new Set(list.map((x) => x.who)).size;
    const what = f.byMgr ? `<b>${esc(f.actor)}</b> <span class="pill ${cls}">${f.type === "register" ? "ghi tên" : v}</span> ${list.length === 1 ? `<b>${esc(f.who)}</b>` : `${gv} GV · ${list.length} lượt`}`
      : `<b>${esc(f.actor)}</b> <span class="pill ${cls}">${v}</span>${f.type === "exchange" ? ` <b>${esc(f.toName)}</b>` : ""}${list.length > 1 ? ` ${list.length} ca` : ""}`;
    html += `<details class="news"><summary><span class="small">${hm(f.at)}</span><div>${what} <span class="small">· ${days.slice(0, 4).join(", ")}${days.length > 4 ? "…" : ""}</span></div></summary>
      <div class="news-d">${list.map((n) => `<div class="small">${f.byMgr || list.length > 1 ? `<b>${esc(n.who)}</b> · ` : ""}${esc(dowOf(n.date))} ${dmOf(n.date)} · Ca ${n.ca} (${caInfo(n.ca).start}) · ${esc(n.what || "")} · ${n.homeTo ? `GV tổ ${esc(TO_SHORT[n.homeTo] || "")}` : "Văn phòng khoa"}</div>`).join("")}</div></details>`;
  }
  return visitsHtml() + html;
}

function downloadCsv() {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [["Họ tên", "Email", "Tổ", "Số ca trước đó", "Số ca đăng ký", "Tổng", "Đã coi thi", "Sắp tới", "Còn thiếu"].map(q).join(",")]
    .concat(peopleStats().map((p) => [p.name, p.email, TO_LABEL[p.to] || p.to, p.prior, p.list.length, p.total, p.done, p.upcoming, p.short].map(q).join(",")))
    .concat(allScope() ? peopleStats([0]).filter((p) => staffList().some((t) => t.email === p.email)).map((p) => [p.name, p.email, "Văn phòng khoa", p.prior, p.list.length, p.total, p.done, p.upcoming, ""].map(q).join(",")) : []);
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = `thong-ke-gac-thi-${S.cfg.namHoc || ""}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
}

// =====================================================================  2. Thêm ca thi mới
export function addHtml() {
  const dots = [...S.dots].sort((a, b) => (b.order || 0) - (a.order || 0));   // cả đợt đã đóng: để ghi thêm tên GV theo file
  const tos = manageTos();
  const createPeriod = `<details class="card more" ${dots.length ? "" : "open"}>
      <summary><b>+ Tạo đợt thi mới</b></summary>
      <label for="newDotName">Tên đợt thi</label>
      <input class="field" id="newDotName" maxlength="100" placeholder="Ví dụ: Thi học kỳ 1 năm học 2026–2027">
      <label class="check"><input type="checkbox" id="newDotRemind"> Lịch đã phân công xong (chỉ nhắc lịch)</label>
      <div id="newDotDlBox" class="dl-pair">
        <label>Bắt đầu đăng ký <span class="small">(trống = ngay)</span><input class="field" id="newDotOpen" type="datetime-local"></label>
        <label>Hạn chót đăng ký<input class="field" id="newDotDeadline" type="datetime-local"></label>
      </div>
      <div class="create-dot-row"><button type="button" class="primary" id="btnCreateDot">Tạo đợt</button></div>
      <div class="err" id="dotErr" role="alert"></div><div class="okmsg" id="dotMsg" role="status"></div>
    </details>`;
  if (!dots.length) return `<div id="addForm">${createPeriod}<div class="card center muted">Tạo đợt thi để bắt đầu nhập lịch.</div></div>`;
  return `<div id="addForm">
    ${createPeriod}
    <div class="card">
      <h2>Đợt thi và số giảng viên cần</h2>
      <label for="addDot">Đợt thi</label>
      <select class="sel field" id="addDot">${dots.map((d) => `<option value="${esc(d.id)}">${esc(d.name)} (${esc(STATUS_LABEL[statusOf(d)])})</option>`).join("")}</select>
      <label>Số giảng viên cần mỗi ca</label>
      <div class="row">${tos.map((t) => `<div class="need-in"><span>${esc(TO_LABEL[t])}</span><input class="field" id="addNeed${t}" type="number" min="0" max="20" value="1" inputmode="numeric"></div>`).join("")}</div>
    </div>

    <div class="seg" style="margin-bottom:14px"><button class="on" data-at="file">${icon("download")} Từ file Excel / Google Sheet</button><button data-at="manual">Nhập tay</button><button data-at="scan"><span style="display:inline-grid;width:16px">${icon("sparkle")}</span> Quét AI</button></div>

    <div class="card" id="secManual" hidden>
      <h2>Nhập tay</h2>
      <label for="addDates">Ngày thi</label>
      <textarea class="field" id="addDates" rows="3" placeholder="${esc(sampleDates())}"></textarea>
      <label class="check"><input type="checkbox" id="addSkipSun" checked> Bỏ Chủ nhật</label>
      <label>Ca</label>
      <div class="row">${[1, 2, 3, 4].map((c) => `<label class="check"><input type="checkbox" name="addCa" value="${c}"> Ca ${c} (${caInfo(c).start})</label>`).join("")}</div>
      <div id="ownBox">
      <label>Khoá – Ngành dự thi</label>
      <div id="addKn">${knPicker("m", { khoas: [], nganhs: [] }).replace('<details class="knp"', '<details class="knp" open')}</div>
      <button type="button" class="chip-add" id="btnAddOther">+ Coi thi cho khoa khác</button>
      <div id="otherBox" hidden>
        <label for="addDonVi">Tên khoa khác</label>
        <input class="field" id="addDonVi" type="text" maxlength="60" placeholder="Ví dụ: Khoa Kinh tế">
      </div>
      </div>
      <label for="addCoSo">Địa điểm thi</label>
      <select class="sel field" id="addCoSo"><option value="0">Chưa rõ</option>${COSO.map((c) => `<option value="${c}">Cơ sở ${c}</option>`).join("")}</select>
      <label for="addMon">Môn thi <span class="small">(tuỳ chọn)</span></label>
      <input class="field" id="addMon" type="text">
      <label class="check vd-check"><input type="checkbox" id="addVanDap"> <b>Thi vấn đáp</b></label>
      <div class="err" id="addErr" role="alert"></div>
      <div id="addMsg" class="okmsg"></div>
      <div class="two"><button type="button" id="btnAddPrev">Xem trước</button><button type="button" class="primary" id="btnAddGo">Thêm các ca đã chọn</button></div>
    </div>

    <div class="card scanbox" id="secScan" hidden>
      <h2><span class="ic-inline">${icon("sparkle")}</span> Quét lịch thi từ ảnh (AI)</h2>
      <p class="small">Chụp bảng lịch thi hoặc chọn ảnh có sẵn (kể cả ảnh chụp màn hình). AI điền sẵn ngày, ca, khoá, ngành, môn; <b>bạn kiểm tra và sửa</b> trước khi thêm. AI có thể đọc sai nên không có gì được lưu cho tới khi bạn bấm Thêm.</p>
      <div id="aiKeyBox" class="aikey" ${aiKey() ? "hidden" : ""}>
        <label for="aiKeyIn"><b>Khoá Gemini API của bạn</b></label>
        <p class="small">Mỗi tổ trưởng dùng khoá riêng. Khoá chỉ lưu trên trình duyệt của máy này, không lưu lên hệ thống. Lấy khoá miễn phí tại <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>.</p>
        <div class="create-dot-row"><input class="field" id="aiKeyIn" type="password" autocomplete="off" spellcheck="false" placeholder="AIza…"><button type="button" class="primary" id="btnAiKeySave">Lưu khoá</button></div>
      </div>
      <p id="aiKeyOk" class="small" ${aiKey() ? "" : "hidden"}>✔ Đã có khoá Gemini trên máy này. <button type="button" class="link" id="btnAiKeyDel">Xoá / đổi khoá</button></p>
      <div class="scanpick" id="scanPick" ${aiKey() ? "" : "hidden"}>
        <label class="filebtn" for="scanCam">${icon("camera")} Chụp bằng camera</label>
        <span class="or">hoặc</span>
        <label class="filebtn" for="scanFile">${icon("image")} Chọn ảnh từ máy</label>
      </div>
      <input type="file" id="scanCam" accept="image/*" capture="environment" hidden>
      <input type="file" id="scanFile" accept="image/*" hidden>
    </div>

    <div class="card" id="secFile">
      <h2>Nhập lịch thi từ file</h2>
      <ol class="steps"><li><b>Chọn file</b> Excel hoặc dán link Google Sheet.</li><li><b>Kiểm tra</b> bảng hiện ra bên dưới.</li><li>Bấm nút xanh <b>Lưu ca và ghi tên GV</b>. Ô "x" của từng giảng viên trong file sẽ được ghi thành ca của họ.</li></ol>
      <p class="small">Bảng cần có một dòng tiêu đề với cột <b>Ngày</b>, và nên có <b>Ca</b> hoặc <b>Giờ</b>, <b>Khoá</b> hoặc <b>Lớp</b>, <b>Ngành</b>, <b>Môn</b>. Ứng dụng điền sẵn; <b>bạn kiểm tra và sửa</b> ô đỏ trước khi thêm.</p>
      <label class="filebtn" for="impFile">${icon("image")} Chọn file Excel (.xlsx, .xls, .csv)</label>
      <input type="file" id="impFile" accept=".xlsx,.xls,.csv" hidden>
      <label for="impUrl">Hoặc dán link Google Sheet <span class="small">(chia sẻ "Bất kỳ ai có đường liên kết" đều xem được)</span></label>
      <div class="create-dot-row"><input class="field" id="impUrl" type="url" placeholder="https://docs.google.com/spreadsheets/d/…"><button type="button" class="primary" id="btnImpUrl">Đọc</button></div>
    </div>

    <div id="scanOut">
      <div class="err" id="scanErr" role="alert"></div>
      <div class="okmsg" id="scanMsg" role="status"></div>
      <div id="scanPreview"></div>
      <div id="assignBox"></div>
    </div>
  </div>`;
}

/** Trang "Danh sách ca thi": ca của tổ mình trong một đợt, sửa số lượng hoặc xoá. */
export function slotsHtml() {
  const dots = [...S.dots].sort((a, b) => (b.order || 0) - (a.order || 0));
  if (!dots.length) return `<div class="card center muted">Chưa có đợt thi nào.</div>`;
  return `<div id="slotsPage"><div class="toolbar"><label for="slotDot" style="margin:0">Đợt thi</label>
    <select class="sel" id="slotDot">${dots.map((d) => `<option value="${esc(d.id)}">${esc(d.name)} (${esc(STATUS_LABEL[statusOf(d)])})</option>`).join("")}</select><button id="btnDotName" class="mini" title="Đổi tên đợt thi đang chọn">${icon("pencil")} Đổi tên</button><span id="dotAct"></span><button id="btnXlsx">${icon("download")} Tải Excel (mẫu phân công)</button></div>
    <div id="addList"></div></div>`;
}

const readNeed = () => { const n = {}; manageTos().forEach((t) => (n[t] = Number($("addNeed" + t).value || 0))); return n; };
const readForm = () => {
  const checked = (name) => [...document.querySelectorAll(`#addForm input[name=${name}]:checked`)].map((e) => e.value);
  return { dotId: $("addDot").value, dates: $("addDates").value, skipSun: $("addSkipSun").checked,
    cas: checked("addCa").map(Number), ...readPicker(document.querySelector('#addKn [data-knp-done]')), vanDap: $("addVanDap").checked, coSo: Number($("addCoSo").value) || 0, donVi: $("addDonVi").value.trim().replace(/\s+/g, " "), mon: $("addMon").value.trim(), need: readNeed() };
};

// số người đang giữ chỗ thuộc phần số lượng tổ t nhập (dùng để không giảm số cần xuống dưới số chỗ đã có người)
const takenOf = (dotId, id, t) => (S.regsBy[dotId] || []).filter((r) => r.slotId === id && r.to === t).length;

/** Từ danh sách ca {date,ca,khoa,nganh,mon} tính trước sẽ tạo mới / cập nhật những ca nào. Dùng chung cho nhập tay và quét ảnh. */
function planCombos(dotId, combos, need, allowPast = false) {
  const tos = manageTos();
  if (tos.some((t) => !Number.isInteger(need[t]) || need[t] < 0 || need[t] > 20)) throw new Error("Số giảng viên cần phải là số nguyên từ 0 đến 20.");
  if (combos.some((c) => !(c.need > 0)) && tos.every((t) => !(need[t] > 0))) throw new Error("Nhập số giảng viên cần (từ 1 trở lên) cho tổ của bạn.");
  const dot = (S.dotsAll || S.dots).find((d) => d.id === dotId);
  if (!dot) throw new Error("Chọn đợt thi.");
  const pastDays = allowPast ? [] : [...new Set(combos.map((c) => c.date).filter((d) => d < todayIso()))];   // nhập tay / quét AI; file có sẵn dấu "x" thì được ghi lại ca đã coi thi
  if (pastDays.length) throw new Error("Không thêm được ca vào ngày đã qua: " + pastDays.slice(0, 3).map((d) => fmtLong(d)).join("; ") + ". Hãy chọn ngày từ hôm nay trở đi.");
  const have = new Map((S.slotsBy[dotId] || []).map((s) => [s.id, s]));
  const creates = [], updates = [], seen = new Set();
  let same = 0, blocked = 0;
  const tgt = tos.length === 1 ? tos[0] : (tos.includes(S.me.to) ? S.me.to : tos[0]);   // số theo từng ca (từ file) ghi vào tổ của người nhập
  const sameTime = (c) => [...have.values()].filter((s) => s.date === c.date && Number(s.ca) === Number(c.ca) && !isOther(s));
  for (const c of combos) {
    let id = slotId(dotId, c.date, c.ca, c.khoa, c.nganh);
    // Khoá / ngành vừa nhận dạng khác mã ca cũ (vd. ca cũ "Các khoá"): cùng ngày, cùng ca và chỉ có 1 ca thì coi là ca đó
    if (!have.has(id) && !isOther(c) && sameTime(c).length === 1) id = sameTime(c)[0].id;
    c._id = id;
    const nd = c.need > 0 ? Object.fromEntries(tos.map((t) => [t, t === tgt ? c.need : 0])) : need;
    if (seen.has(id)) continue;                           // quét ảnh có thể ra trùng dòng
    seen.add(id);
    const ex = have.get(id);
    if (!ex) {
      const n = { t1: 0, t2: 0, t3: 0 };
      tos.forEach((t) => (n["t" + t] = nd[t]));
      creates.push({ id, date: c.date, ca: c.ca, khoa: c.khoa, nganh: c.nganh, donVi: c.donVi || "", need: n, mon: c.mon || "", note: c.note || "", vanDap: !!c.vanDap, ...(c.khoas ? { khoas: c.khoas } : {}), ...(c.nganhs ? { nganhs: c.nganhs } : {}), ...(c.coSo ? { coSo: c.coSo } : {}) });
      continue;
    }
    const upd = {};
    for (const t of tos) {                               // ca đã có (do tổ khác tạo): chỉ cập nhật phần của tổ mình
      const v = nd[t];
      if (!v || v === needOf(ex, t)) continue;
      if (v < takenOf(dotId, id, t)) { blocked++; continue; }
      upd["need.t" + t] = v;
    }
    if (c.mon && !ex.mon) upd.mon = c.mon;
    if (c.note && c.note !== (ex.note || "")) upd.note = c.note;
    if (c.vanDap && !ex.vanDap) upd.vanDap = true;   // số phòng thi từ file
    if (c.khoas?.length && String(c.khoas) !== String(knOf(ex).khoas)) upd.khoas = c.khoas;
    if (c.nganhs?.length && String(c.nganhs) !== String(knOf(ex).nganhs)) upd.nganhs = c.nganhs;
    if (c.coSo && c.coSo !== Number(ex.coSo || 0)) upd.coSo = c.coSo;
    if (Object.keys(upd).length) updates.push({ id, upd }); else same++;
  }
  let skippedNew = [];
  if (!canEditCa(dot) && !isFaculty()) {                // quản trị / thư ký khoa sửa được cả đợt đã đóng. Đợt đã đóng: không sửa số lượng / môn; ca mới chỉ thêm khi nhập file có sẵn dấu "x" (bổ sung ca đã coi thi)
    if (!allowPast) skippedNew = creates.splice(0);
    const ALLOW = ["khoas", "nganhs", "coSo"];          // đợt đóng vẫn được ghi rõ khoá, ngành, địa điểm
    for (const u of updates.splice(0)) {
      const keep = Object.fromEntries(Object.entries(u.upd).filter(([k]) => ALLOW.includes(k)));
      if (Object.keys(keep).length) updates.push({ id: u.id, upd: keep }); else same++;
    }
  }
  return { dot, creates, updates, same, blocked, skippedNew };
}

/** Nhập tay: ngày × ca × khoá × ngành. */
function plan(f) {
  const { dates, bad } = parseDates(f.dates);
  if (bad.length) throw new Error("Không hiểu ngày: " + bad.join(", ") + ". Dạng đúng: 27/07/2026 hoặc 27/07/2026-31/07/2026.");
  const days = dates.filter((d) => !(f.skipSun && d.getDay() === 0)).map(isoOf);
  const combos = [];
  if (f.donVi) {
    if (!otherCode(f.donVi)) throw new Error("Tên khoa cần có chữ cái hoặc chữ số.");
    if (!days.length || !f.cas.length) throw new Error("Chọn ít nhất 1 ngày và 1 ca.");
    const ks = f.khoas.filter((k) => /^K\d+$/.test(k)).map((k) => Number(k.slice(1)));
    if (!ks.length) ks.push(0);
    for (const date of days) for (const ca of f.cas) for (const khoa of ks) combos.push({ date, ca, khoa, nganh: otherCode(f.donVi), donVi: f.donVi, vanDap: f.vanDap, mon: f.mon, coSo: f.coSo });
    return planCombos(f.dotId, combos, f.need);
  }
  if (!days.length || !f.cas.length) throw new Error("Chọn ít nhất 1 ngày và 1 ca.");
  const k = slotKeys(f.khoas, f.nganhs);            // một ca / ngày × ca; nhiều khoá, ngành thi chung thì ghi cả danh sách
  for (const date of days) for (const ca of f.cas) combos.push({ date, ca, ...k, vanDap: f.vanDap, mon: f.mon, coSo: f.coSo });
  return planCombos(f.dotId, combos, f.need);
}

const summary = (p) => `${p.creates.length} ca mới · ${p.updates.length} ca cập nhật · ${p.same} ca đã có sẵn, giữ nguyên` + (p.blocked ? ` · ${p.blocked} ca bỏ qua vì đã có nhiều người đăng ký hơn số mới` : "");

/** Ghi kế hoạch lên Firestore (chia lô ≤ 400). Trả true nếu xong. */
async function commit(p, dotId, errId, msgId) {
  const ops = [
    ...p.creates.map((c) => ({ id: c.id, set: { dotId, namHoc: p.dot.namHoc, date: c.date, ca: c.ca, khoa: c.khoa, nganh: c.nganh, ...(isOther(c) ? { donVi: c.donVi } : {}), mon: c.mon, note: c.note || "", vanDap: !!c.vanDap, ...(c.khoas ? { khoas: c.khoas } : {}), ...(c.nganhs ? { nganhs: c.nganhs } : {}), ...(c.coSo ? { coSo: c.coSo } : {}), need: c.need, active: true, createdBy: S.me.email, createdAt: serverTimestamp() } })),
    ...p.updates.map((u) => ({ id: u.id, upd: u.upd })),
  ];
  try {
    for (let i = 0; i < ops.length; i += 400) {
      const b = writeBatch(db);
      ops.slice(i, i + 400).forEach((o) => (o.set ? b.set(doc(db, "slots", o.id), o.set) : b.update(doc(db, "slots", o.id), o.upd)));
      await b.commit();
    }
    $(msgId).textContent = "Đã lưu: " + summary(p);
    toast("Đã thêm ca thi.");
    return true;
  } catch (e) {
    $(errId).textContent = e.code === "permission-denied"
      ? "Không lưu được: đợt đã đóng, hoặc ca vừa được tổ khác tạo cùng lúc. Hãy thử lại."
      : "Lỗi mạng, thử lại. (" + (e.code || e.message) + ")";
    return false;
  }
}

async function runAdd(dry) {
  $("addErr").textContent = ""; $("addMsg").textContent = "";
  let f, p;
  try { f = readForm(); p = plan(f); } catch (e) { $("addErr").textContent = e.message; return; }
  if (dry) { $("addMsg").textContent = "Sẽ thực hiện: " + summary(p); return; }
  if (!p.creates.length && !p.updates.length) { $("addMsg").textContent = "Không có gì để thêm: " + summary(p); return; }
  await commit(p, f.dotId, "addErr", "addMsg");
}

// ---------------------------------------------------------------------  Quét lịch thi từ ảnh (AI)
let scanRows = [];
const AI_KEY = "gacthi.geminiKey";   // giữ lại khi hết phiên 90 phút (xem KEEP trong app.js)
const aiKey = () => { try { return localStorage.getItem(AI_KEY) || ""; } catch { return ""; } };
function showAiKey(has) { $("aiKeyBox").hidden = has; $("aiKeyOk").hidden = !has; $("scanPick").hidden = !has; if (!has) $("aiKeyIn").focus(); }                                           // các dòng AI đọc được; tổ trưởng sửa trực tiếp ở bản xem trước

const isoOk = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ""); return !!m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDate() === +m[3]; };
const rowErr = (r) => ({ date: !isoOk(r.date), ca: ![1, 2, 3, 4].includes(Number(r.ca)), need: r.need !== "" && r.need != null && !(Number.isInteger(Number(r.need)) && r.need >= 1 && r.need <= 20) });   // khoá / ngành trống = thi chung
const rowOk = (r) => !Object.values(rowErr(r)).some(Boolean);

const SCAN_ERR = {
  auth: "Phiên đăng nhập không hợp lệ, hãy đăng nhập lại.",
  forbidden: "Chỉ tổ trưởng mới dùng được chức năng này.",
  no_key: "Chưa có khoá Gemini. Hãy dán khoá API của bạn vào ô bên trên.",
  bad_key: "Khoá Gemini không đúng hoặc đã bị khoá. Hãy kiểm tra và dán lại.",
  limit: "Hôm nay bạn đã quét quá nhiều lần. Hãy nhập tay hoặc thử lại vào ngày mai.",
  bad_image: "Ảnh không hợp lệ hoặc quá lớn.",
  gemini: "AI đang bận hoặc gặp lỗi. Thử lại sau ít phút.",
  parse: "AI trả về kết quả không đọc được. Thử chụp rõ hơn.",
  no_url: "Chưa cấu hình địa chỉ Apps Script.",
};

/** Thu nhỏ ảnh (cạnh dài ≤ 1800px, JPEG) để gửi nhanh trên mạng điện thoại. */
async function compress(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error("bad_image");
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas");
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
  let q = 0.85, blob;
  do { blob = await new Promise((r) => cv.toBlob(r, "image/jpeg", q)); q -= 0.15; } while (blob && blob.size > 2.5 * 1024 * 1024 && q > 0.3);
  if (!blob) throw new Error("bad_image");
  const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
  return { b64, mime: "image/jpeg" };
}

async function runScan(file) {
  $("scanErr").textContent = ""; $("scanMsg").textContent = "Đang xử lý ảnh…"; $("scanPreview").innerHTML = ""; scanRows = [];
  fileAssign = []; $("assignBox").innerHTML = "";   // ảnh không có dấu "x": bỏ phân công của file đọc trước đó (số dòng khác nhau → ghi nhầm ca)
  const dot = (S.dotsAll || S.dots).find((d) => d.id === $("addDot").value);
  try {
    if (!scriptUrl) throw new Error("no_url");
    const { b64, mime } = await compress(file);
    $("scanMsg").textContent = "AI đang đọc lịch thi (có thể mất 10–30 giây)…";
    const idToken = await auth.currentUser.getIdToken();
    const res = await fetch(scriptUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "scan", idToken, geminiKey: aiKey(), image: b64, mime, namHoc: dot?.namHoc || S.cfg.namHoc }) });
    const j = await res.json();
    if (!j.ok) throw new Error(j.error || "fail");
    scanRows = (j.rows || []).map((r, i) => ({ ...r, ca: r.ca || "", on: true, src: i, ...fileKn(r) }));   // src: dòng gốc, để dấu "x" theo đúng ca kể cả khi sửa ngày
    scanRows.forEach((r) => (r.on = rowOk(r)));                        // dòng thiếu thông tin: mặc định bỏ tick, chờ sửa
    if (!scanRows.length) { $("scanMsg").textContent = ""; $("scanErr").textContent = "AI không tìm thấy ca thi nào trong ảnh. Hãy chụp rõ hơn (đủ sáng, không bị nghiêng) hoặc nhập tay."; return; }
    $("scanMsg").textContent = `AI đọc được ${scanRows.length} dòng. Ô màu đỏ là chỗ AI chưa chắc: hãy sửa, hoặc bỏ tick dòng không cần.`;
    renderScan();
  } catch (e) {
    $("scanMsg").textContent = "";
    if (e.message === "no_key" || e.message === "bad_key") showAiKey(false);
    $("scanErr").textContent = SCAN_ERR[e.message] || "Không quét được lúc này. Kiểm tra mạng rồi thử lại, hoặc nhập tay.";
  }
}

export async function post(action, payload) {
  if (!scriptUrl) throw new Error("no_url");
  const res = await fetch(scriptUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, idToken: await auth.currentUser.getIdToken(), ...payload }) });
  return res.json();
}

/** Nhập từ Excel (đọc trong trình duyệt bằng SheetJS) hoặc link Google Sheet (Apps Script mở); kết quả vào cùng bảng xem trước với quét AI. */
/** Khoá / ngành của một dòng file: chữ trong file (tiêu đề, cột, môn, ghi chú) + khoá/ngành server đã đọc. */
function fileKn(r) {
  const d = detectKN([r.txt, r.mon, r.note].join(" | ")), o = knOf({ khoa: r.khoa, nganh: r.nganh });
  return { khoas: [...new Set([...o.khoas, ...d.khoas])], nganhs: [...new Set([...o.nganhs, ...d.nganhs])] };
}
async function runImport(src) {
  $("scanErr").textContent = ""; $("scanMsg").textContent = "Đang đọc bảng…"; $("scanPreview").innerHTML = ""; scanRows = [];
  try {
    let payload = { url: src };
    if (src instanceof File) {
      const XLSX = await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
      // CSV: tự giải mã UTF-8 và giữ nguyên chữ (raw), nếu không tiếng Việt vỡ và 05/12 bị hiểu thành ngày 12 tháng 5
      const wb = /\.csv$/i.test(src.name) ? XLSX.read(await src.text(), { type: "string", raw: true }) : XLSX.read(await src.arrayBuffer(), { dateNF: "dd/mm/yyyy", cellStyles: true });   // cellStyles: biết cột / dòng bị ẩn   // ô ngày kiểu mặc định của Excel (m/d/yy) -> dd/mm/yyyy
      const ws = wb.Sheets[wb.SheetNames[0]], rg = XLSX.utils.decode_range(ws["!ref"] || "A1");
      const table = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "", blankrows: true }).slice(0, 2000);
      // Cột / dòng bị ẩn (thường là lịch cũ còn sót trong file): xoá trắng để không thành ca thi
      const hc = ws["!cols"] || [], hr = ws["!rows"] || [];
      table.forEach((row, i) => { if (hr[rg.s.r + i]?.hidden) row.fill(""); else row.forEach((_, j) => { if (hc[rg.s.c + j]?.hidden) row[j] = ""; }); });
      payload = { table, name: `${src.name} ${wb.SheetNames[0]}` };   // tên file / trang tính thường ghi ngành, khoá, cơ sở
    }
    const j = await post("importTable", payload);
    if (!j.ok) throw Object.assign(new Error(j.error || "fail"), { owner: j.owner });
    scanRows = (j.rows || []).map((r, i) => ({ ...r, ca: r.ca || "", on: true, src: i, ...fileKn(r) }));   // src: dòng gốc, để dấu "x" theo đúng ca kể cả khi sửa ngày
    scanRows.forEach((r) => (r.on = rowOk(r)));
    fileAssign = j.assign || []; $("assignBox").innerHTML = "";
    if (!scanRows.length) throw new Error("empty");
    $("scanMsg").textContent = `Đọc được ${scanRows.length} dòng${fileAssign.length ? ` và ${fileAssign.length} ô "x" phân công GV` : ""}. Ô màu đỏ là chỗ chưa rõ: hãy sửa, hoặc bỏ tick dòng không cần.`;
    renderScan();
  } catch (e) {
    $("scanMsg").textContent = "";
    $("scanErr").textContent = ({ auth: SCAN_ERR.auth, forbidden: SCAN_ERR.forbidden, no_url: SCAN_ERR.no_url,
      no_header: 'Không thấy dòng tiêu đề có cột "Ngày". Hãy thêm dòng tiêu đề: Ngày, Ca (hoặc Giờ), Khoá (hoặc Lớp), Ngành, Môn.',
      empty: "Không có dòng nào có ngày thi trong bảng.", bad_table: "File quá lớn hoặc không đọc được.",
      sheet_access: `Không mở được Google Sheet. Hãy chia sẻ file cho "Bất kỳ ai có đường liên kết"${e.owner ? ` hoặc cho ${e.owner}` : ""} rồi thử lại.` })[e.message]
      || "Không đọc được file. Kiểm tra mạng và định dạng file rồi thử lại.";
  }
}

// Hạn chót mặc định của đợt tạo trên web là 1 năm: coi như "chưa đặt"
const toLocal = (ms) => { if (!ms) return ""; const x = new Date(ms - new Date(ms).getTimezoneOffset() * 6e4); return x.toISOString().slice(0, 16); };
const dlLocal = (d) => { const ms = d.deadline?.toMillis?.(); if (!ms) return ""; const x = new Date(ms - new Date(ms).getTimezoneOffset() * 6e4); return x.toISOString().slice(0, 16); };
const dlDefault = (d) => (d.deadline?.toMillis?.() || 0) - Date.now() > 300 * 864e5;   // hạn mặc định 1 năm khi tạo đợt: coi như chưa đặt
const deadlineHtml = (d) => `<label class="dl"><span>Bắt đầu đăng ký</span><input type="datetime-local" id="dotOpenAt" value="${toLocal(d.openAt?.toMillis?.())}"></label><button data-dotopen>Lưu</button>${notOpenYet(d) ? `<span class="pill warn">GV chưa thấy đợt này</span>` : ""}<label class="dl"><span>Hạn chót đăng ký</span><input type="datetime-local" id="dotDeadline" value="${dlLocal(d)}"></label><button data-dotdl>Lưu</button>${dlDefault(d) ? `<span class="pill warn">⚠ Chưa đặt hạn chót (đang mặc định 1 năm)</span>` : ""}`;

/** Xuất bảng phân công coi thi của một đợt theo mẫu của khoa. */
async function exportDotXlsx(dotId) {
  const dot = (S.dotsAll || S.dots).find((x) => x.id === dotId); if (!dot) return;
  try { await exportExamXlsx({ dot, slots: (S.slotsBy[dotId] || []).filter((s) => s.active !== false && totalNeedOf(s) > 0), regs: S.regsBy[dotId] || [], roster: S.roster, cfg: S.cfg }); }
  catch { toast("Không tải được thư viện Excel. Kiểm tra mạng rồi thử lại."); }
}
const totalNeedOf = (s) => needOf(s, 1) + needOf(s, 2) + needOf(s, 3);

async function saveDeadline(dotId) {
  const v = $("dotDeadline").value;
  if (!v) return toast("Chọn ngày giờ hạn chót trước.");
  const when = new Date(v);
  if (when <= new Date()) return toast("Hạn chót phải ở tương lai.");
  try {
    const j = await post("dotStatus", { dotId, deadline: when.toISOString() });
    if (!j.ok) throw new Error(j.error);
    toast("Đã lưu hạn chót: " + when.toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric", year: "numeric" }));
  } catch (e) { toast(({ deadline_past: "Hạn chót phải ở tương lai.", forbidden: "Chỉ quản lý được đặt hạn chót.", auth: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." })[e.message] || "Chưa lưu được hạn chót. Thử lại."); }
}

async function saveOpenAt(dotId) {
  const v = $("dotOpenAt").value, when = v ? new Date(v) : null;
  try {
    const j = await post("dotStatus", { dotId, openAt: when ? when.toISOString() : "" });
    if (!j.ok) throw new Error(j.error);
    toast(when && when > new Date() ? "GV sẽ thấy đợt này từ " + when.toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" }) : "GV thấy và đăng ký được ngay.");
  } catch (e) { toast(({ openAt: "Giờ bắt đầu phải trước hạn chót.", forbidden: "Chỉ quản lý được đặt giờ.", auth: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." })[e.message] || "Chưa lưu được. Thử lại."); }
}

async function renameDot(dotId) {
  const d = (S.dotsAll || S.dots).find((x) => x.id === dotId); if (!d) return;
  const name = (prompt(`Tên mới cho đợt thi.\nĐặt theo mẫu: Học kỳ_Ngành_Khoá (vd HK1_Sư phạm_K13-14-15)`, d.name) || "").trim().replace(/\s+/g, " ");
  if (!name || name === d.name) return;
  if (name.length > 80) return toast("Tên đợt dài quá (tối đa 80 ký tự).");
  try {
    const j = await post("dotStatus", { dotId, name });
    if (!j.ok) throw new Error(j.error);
    toast("Đã đổi tên đợt thành: " + name);
  } catch (e) { toast(({ forbidden: "Chỉ quản lý được đổi tên đợt.", auth: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." })[e.message] || "Chưa đổi được (" + e.message + "). Thử lại sau ít phút."); }
}

async function setDotStatus(dotId, status) {
  const d = (S.dotsAll || S.dots).find((x) => x.id === dotId); if (!d) return;
  const open = status === "MO", remind = !open && statusOf(d) === "SOAN";   // lịch đã phân công xong ở nơi khác: GV chỉ xem và được nhắc
  if (remind) {
    if (!(await ask({ title: "Chỉ nhắc lịch, không mở đăng ký?", rows: [["Đợt thi", d.name]], ok: "Đồng ý", cancel: "Quay lại",
      text: "Giảng viên thấy các ca đã được phân công và nhận mail nhắc như thường, nhưng không đăng ký thêm được. Muốn thêm ca sau này thì bấm Mở đăng ký." }))) return;
  } else if (!(await ask({ title: open ? "Mở đăng ký đợt này?" : "Đóng đăng ký đợt này?", rows: [["Đợt thi", d.name]], danger: !open, ok: open ? "Mở đăng ký" : "Đóng đăng ký", cancel: "Quay lại",
    text: open ? "Giảng viên sẽ thấy các ca của đợt và đăng ký được ngay." : "Giảng viên không đăng ký thêm được nữa. Các ca đã đăng ký vẫn giữ nguyên, GV vẫn xem được lịch và nhận mail nhắc." }))) return;
  try {
    const j = await post("dotStatus", { dotId, status });
    if (!j.ok) throw new Error(j.error);
    toast(open ? "Đã mở đăng ký." : remind ? "Đã chuyển sang chỉ nhắc lịch." : "Đã đóng đăng ký.");
  } catch (e) { toast(({ deadline: "Hạn chót đăng ký đã qua. Đặt hạn chót mới rồi mở lại.", forbidden: "Chỉ quản lý được mở / đóng đợt.", auth: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." })[e.message] || "Chưa đổi được trạng thái đợt. Thử lại."); }
}

function renderScan() {
  const sel = (i, f, opts, cur, blank = "?") => `<select data-scan="${i}" data-f="${f}"><option value="">${blank}</option>${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(cur) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const rows = scanRows.map((r, i) => {
    const e = rowErr(r);
    return `<tr data-row="${i}" class="${r.on ? "" : "off"}">
      <td><input type="checkbox" data-scan="${i}" data-f="on" ${r.on ? "checked" : ""} aria-label="Thêm dòng ${i + 1}"></td>
      <td class="${e.date ? "bad" : ""}"><input type="date" data-scan="${i}" data-f="date" value="${esc(r.date)}"></td>
      <td class="${e.ca ? "bad" : ""}">${sel(i, "ca", [1, 2, 3, 4].map((c) => [c, `Ca ${c} · ${caInfo(c).start}`]), r.ca)}</td>
      <td class="kncell">${knPicker("s" + i, r)}${brushBtns("s" + i)}</td>
      <td class="${e.need ? "bad" : ""}"><input class="num" type="number" min="1" max="20" data-scan="${i}" data-f="need" value="${esc(r.need ?? "")}" placeholder="${esc(String(readNeed()[manageTos()[0]] || ""))}" aria-label="Số GV cần"></td>
      <td>${sel(i, "coSo", COSO.map((c) => [c, `Cơ sở ${c}`]), r.coSo, "Chưa rõ")}</td>
      <td><input type="text" data-scan="${i}" data-f="mon" value="${esc(r.mon)}" placeholder="Môn thi"></td>
      <td class="small">${esc([r.time, r.note].filter(Boolean).join(" · "))}</td></tr>`;
  }).join("");
  $("scanPreview").innerHTML = brushBar("data-paste-all") + `<div class="toolbar"><label for="bulkCoSo" style="margin:0"><b>Địa điểm thi cho tất cả dòng:</b></label>
    <select class="sel" id="bulkCoSo"><option value="">Chọn cơ sở</option>${COSO.map((c) => `<option value="${c}">Cơ sở ${c}</option>`).join("")}</select></div><p class="small">Khoá – Ngành: app tự đọc từ chữ trong file; bấm vào ô để sửa (chọn nhiều nếu thi chung). Sửa xong 1 dòng, bấm <b>🖌 Chép</b> rồi <b>Dán</b> sang các dòng giống vậy.</p>` + `<div class="tbl-wrap"><table class="list scan"><thead><tr><th><input type="checkbox" id="scanAll" aria-label="Chọn tất cả" ${scanRows.length && scanRows.every((r) => r.on) ? "checked" : ""}></th><th>Ngày</th><th>Ca</th><th>Khoá – Ngành</th><th>Số GV cần</th><th>Địa điểm</th><th>Môn</th><th>Giờ / ca gốc</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="okmsg" id="scanSum"></div><div id="scanWarn"></div>
    <div class="two"><button type="button" id="btnScanClear">Bỏ kết quả</button><button type="button" class="primary" id="btnScanAdd">Thêm</button></div>`;
  updateScanSummary();
}

function updateScanSummary() {
  const on = scanRows.filter((r) => r.on), good = on.filter(rowOk).length, badN = on.length - good;
  if ($("scanSum")) $("scanSum").textContent = `Đã chọn ${on.length} dòng` + (badN ? ` · ${badN} dòng còn thiếu thông tin (ô đỏ), sẽ bị bỏ qua` : "");
  const a = assignStats();
  if ($("scanWarn")) $("scanWarn").innerHTML = a.notes.length ? `<div class="warnbox"><b>Các ô "x" sẽ KHÔNG được ghi — dò lại trước khi lưu:</b><ul>${a.notes.map((x) => `<li>${x}</li>`).join("")}</ul></div>` : "";
  if ($("btnScanAdd")) { $("btnScanAdd").textContent = a.n ? `Lưu ${good} ca và ghi ${a.n} lượt của ${a.ppl} GV` : `Lưu ${good} ca`; $("btnScanAdd").disabled = good === 0; }
}
/** Số ô "x" (lượt coi thi) và số GV sẽ được ghi, chỉ tính các dòng đang chọn và đủ thông tin; unknown: tên không có trong danh sách GV. */
function assignStats() {
  const ok = new Set(scanRows.filter((r) => r.on && rowOk(r)).map((r) => r.src));
  const byName = new Map(S.roster.concat(staffList()).map((r) => [nameKey(r.name), r]));
  const list = fileAssign.filter((x) => (x.row != null ? ok.has(x.row) : scanRows.some((r) => ok.has(r.src) && r.date === x.date && Number(r.ca) === Number(x.ca))));
  const known = list.filter((x) => byName.has(nameKey(x.name)));
  // Ghi chú cho người nhập: tên không có trong danh sách GV; ô "x" nằm ở dòng (ca) đang bỏ tick hoặc thiếu thông tin
  const lbl = (x) => { const r = scanRows.find((q) => (x.row != null ? q.src === x.row : q.date === x.date && Number(q.ca) === Number(x.ca))) || x;
    return r.date ? `${dmOf(r.date)} Ca ${r.ca || "?"}` : `dòng ${(r.src ?? 0) + 1} (chưa có ngày) Ca ${r.ca || "?"}`; };
  const notes = [], byWho = new Map();
  fileAssign.filter((x) => !byName.has(nameKey(x.name))).forEach((x) => (byWho.get(x.name) || byWho.set(x.name, []).get(x.name)).push(lbl(x)));
  byWho.forEach((cells, who) => notes.push(`<b>${esc(who)}</b> chưa có trong danh sách giảng viên (${cells.length} ô: ${esc(cells.join(", "))}). Thêm vào tab GiaoVien, bấm Đồng bộ lên Firebase, rồi nhập lại file.`));
  const off = new Map();
  fileAssign.filter((x) => byName.has(nameKey(x.name)) && !list.includes(x)).forEach((x) => { const k = lbl(x); (off.get(k) || off.set(k, []).get(k)).push(x.name); });
  off.forEach((names, k) => notes.push(`<b>${esc(k)}</b> đang bỏ tick hoặc thiếu thông tin: ${names.length} ô "x" (${esc(names.join(", "))}) chưa được ghi.`));
  return { notes, n: known.length, ppl: new Set(known.map((x) => nameKey(x.name))).size, unknown: [...new Set(list.filter((x) => !byName.has(nameKey(x.name))).map((x) => x.name))] };
}

/** Sửa một ô trong bản xem trước: cập nhật tại chỗ (không vẽ lại bảng để khỏi mất con trỏ khi đang gõ). */
function editScan(el) {
  const i = Number(el.dataset.scan), f = el.dataset.f, r = scanRows[i];
  if (!r) return;
  r[f] = f === "on" ? el.checked : el.value;
  if (f !== "on" && f !== "mon") {
    const e = rowErr(r);
    el.closest("tr").querySelectorAll("[data-f]").forEach((x) => { if (e[x.dataset.f] !== undefined) x.closest("td").classList.toggle("bad", e[x.dataset.f]); });
    if (rowOk(r) && !r.on) { r.on = true; el.closest("tr").querySelector('[data-f="on"]').checked = true; }
  }
  el.closest("tr").classList.toggle("off", !r.on);
  updateScanSummary();
}

// ---- Phân công có sẵn trong file (ô "x" của từng GV): sau khi thêm ca, ghi ca hộ cho cả tổ
let fileAssign = [];
const nameKey = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
function showAssign(dotId, rows) {
  if (!fileAssign.length) return;
  const byName = new Map(S.roster.concat(staffList()).map((r) => [nameKey(r.name), r]));
  const items = [], unknown = new Set();
  for (const a of fileAssign) {
    const who = byName.get(nameKey(a.name)), r = rows.find((x) => (a.row != null ? x.src === a.row : x.date === a.date && Number(x.ca) === Number(a.ca)));
    if (!who) { unknown.add(a.name); continue; }
    if (r) { const k = slotKeys(r.khoas, r.nganhs); items.push({ email: who.email, slotId: r._id || slotId(dotId, r.date, Number(r.ca), k.khoa, k.nganh) }); }
  }
  const people = new Set(items.map((i) => i.email)).size;
  if (!items.length) {                                   // không ghép được ai: báo rõ thay vì treo "Đang ghi…"
    $("assignBox").innerHTML = `<div class="card assignbox"><h2>Chưa ghi được tên GV nào</h2><div class="warnbox">${unknown.size
      ? `Các tên trong file chưa có trong danh sách giảng viên của app: <b>${[...unknown].map(esc).join(", ")}</b>.<br>Kiểm tra tab GiaoVien: đúng họ tên như trong file, có email, có tổ (1/2/3); rồi bấm <b>Đồng bộ lên Firebase</b> và nhập lại file.`
      : "Không khớp được dấu \"x\" nào với ca trong bảng (có thể đã bỏ tick các dòng đó)."}</div></div>`;
    $("assignBox").scrollIntoView({ behavior: "smooth", block: "center" });
    fileAssign = []; return;
  }
  $("assignBox").innerHTML = `<div class="card assignbox"><h2>Đang ghi tên giảng viên…</h2><p>${items.length} ca của ${people} giảng viên theo dấu "x" trong file. Chờ khoảng 10–30 giây.</p>
    ${unknown.size ? `<div class="warnbox">Không có trong danh sách giảng viên (bỏ qua): ${[...unknown].map(esc).join(", ")}. Thêm hoặc sửa tên trong tab GiaoVien, đồng bộ, rồi nhập lại file.</div>` : ""}</div>`;
  $("assignBox").dataset.items = JSON.stringify(items);
  $("assignBox").dataset.unknown = [...unknown].join(", ");
  $("assignBox").scrollIntoView({ behavior: "smooth", block: "center" });
  if (items.length) runAssign();
}
async function runAssign() {
  const items = JSON.parse($("assignBox").dataset.items || "[]"), unknown = $("assignBox").dataset.unknown;
  try {
    const j = await post("assign", { mode: "add", items });
    if (!j.ok) throw new Error(j.error);
    const why = { full: "ca đã đủ người", overlap: "trùng giờ", already: "đã có sẵn", forbidden: "ngoài quyền", slot: "chưa có ca", teacher: "không thuộc tổ nào" };
    const sk = {}; (j.skipped || []).forEach((s) => (sk[s.why] = (sk[s.why] || 0) + 1));
    $("assignBox").innerHTML = `<div class="card assignbox"><h2>✔ Đã ghi ${j.done} ca cho giảng viên</h2>${Object.keys(sk).length ? `<p>Bỏ qua: ${Object.entries(sk).map(([k, v]) => `${v} ca (${why[k] || k})`).join(", ")}.</p>` : ""}
      ${unknown ? `<div class="warnbox">Không có trong danh sách giảng viên: ${esc(unknown)}.</div>` : ""}<p class="small">Xem ở trang <b>Đăng ký ca thi</b>.</p></div>`;
    fileAssign = []; toast(`Đã ghi ${j.done} ca cho giảng viên.`);
  } catch (e) { $("assignBox").innerHTML = `<div class="card assignbox"><div class="err">Chưa ghi được tên GV (${esc(e.message)}).</div><button class="primary" id="btnAssignGo">Thử lại</button></div>`; }
}

async function applyScan() {
  $("scanErr").textContent = "";
  const rows = scanRows.filter((r) => r.on && rowOk(r));
  const dotId = $("addDot").value, sel = rows.map((r) => ({ ...r }));
  let p;
  const combos = rows.map((r) => ({ date: r.date, ca: Number(r.ca), ...slotKeys(r.khoas, r.nganhs), need: Number(r.need) || 0, note: String(r.note || "").trim(), mon: (r.mon || "").trim(), coSo: Number(r.coSo) || 0 }));
  try { p = planCombos($("addDot").value, combos, readNeed(), fileAssign.length > 0); sel.forEach((x, i) => (x._id = combos[i]._id)); }
  catch (e) { $("scanErr").textContent = e.message; $("scanErr").scrollIntoView({ behavior: "smooth", block: "center" }); toast(e.message); return; }   // lỗi hiện ở đầu bảng: cuộn lên cho thấy
  if (p.skippedNew.length) {
    const ok = await ask({ title: `Đợt "${p.dot.name}" đã đóng`, ic: "calendarPlus", ok: fileAssign.length ? "Vẫn ghi tên GV cho ca đã có" : "Đồng ý", cancel: "Xem lại",
      text: `${p.skippedNew.length} dòng chưa có ca trong đợt này nên sẽ bỏ qua (đợt đã đóng không thêm ca mới): ${p.skippedNew.slice(0, 5).map((c) => `${dmOf(c.date)} ca ${c.ca} (${slotWho(c)})`).join("; ")}${p.skippedNew.length > 5 ? "…" : ""}. Nếu chọn nhầm đợt, bấm Xem lại và chọn đúng đợt; muốn thêm ca mới thì mở lại đợt.` });
    if (!ok) return;
  }
  if (!p.creates.length && !p.updates.length) { $("scanMsg").textContent = "Ca đã có sẵn, không cần thêm: " + summary(p); showAssign(dotId, sel); return; }
  const need = readNeed();
  const as = assignStats();
  const ok = await ask({ title: `Lưu ca vào "${p.dot.name}"?`, text: as.n ? "Sau khi lưu ca, app ghi luôn tên giảng viên theo dấu \"x\" trong file." : "", ok: as.n ? "Lưu và ghi tên GV" : "Lưu", cancel: "Xem lại", ic: "calendarPlus",
    rows: [["Ca mới", String(p.creates.length)], ["Cập nhật", String(p.updates.length)], ["Giữ nguyên", String(p.same)],
      ...(fileAssign.length ? [["Lượt coi thi sẽ ghi", `${as.n} lượt của ${as.ppl} giảng viên`]] : []),
      ...(as.unknown.length ? [["Tên không có trong danh sách (bỏ qua)", as.unknown.join(", ")]] : []),
      ["Số GV cần mỗi ca", manageTos().map((t) => `${TO_SHORT[t]}: ${need[t]}`).join(" · ")]] });
  if (!ok) return;
  if (await commit(p, dotId, "scanErr", "scanMsg")) { scanRows = []; $("scanPreview").innerHTML = ""; showAssign(dotId, sel); }
}

/** Các thay đổi (change) trong trang; trả true nếu là của tổ trưởng. */
export function manageChange(e) {
  const t = e.target;
  if (t.id === "visitDay") { visits.day = t.value || todayIso(); loadVisits(); S.render(); return true; }
  if (t.dataset?.regaddsel) { regSel.set(t.dataset.regaddsel, t.value); return true; }
  if (t.id === "slotDot") { knSel.clear(); refreshAddList(); return true; }
  if (t.id === "newDotRemind") { $("newDotDlBox").hidden = t.checked; return true; }
  if (t.dataset && t.dataset.mon) { updateDoc(doc(db, "slots", t.dataset.mon), { mon: t.value.trim().slice(0, 120) }).then(() => toast("Đã lưu tên môn.")).catch(() => toast("Chưa lưu được tên môn. Thử lại.")); return true; }
  if (t.dataset && t.dataset.vd) { updateDoc(doc(db, "slots", t.dataset.vd), { vanDap: t.checked }).then(() => toast(t.checked ? "Đã đặt là ca vấn đáp: GV không tự đăng ký / huỷ, bạn phân công trên Bảng giảng viên." : "Đã bỏ đánh dấu vấn đáp.")).catch(() => { t.checked = !t.checked; toast("Không lưu được (đợt có thể đã đóng)."); }); return true; }
  if (t.dataset && t.dataset.sel === "gvf") { S.gvFilter = t.value; S.render(); return true; }
  if (t.id === "scanAll") { scanRows.forEach((r) => (r.on = t.checked)); renderScan(); return true; }
  if (t.id === "bulkCoSo" && t.value) { scanRows.forEach((r) => (r.coSo = t.value)); renderScan(); return true; }
  if (t.id === "bulkKhoa" && t.value) { scanRows.forEach((r) => { if (!Number(r.khoa)) r.khoa = t.value; }); renderScan(); return true; }
  if (t.id === "impFile") { const f = t.files && t.files[0]; t.value = ""; if (f) runImport(f); return true; }
  if (t.id === "scanCam" || t.id === "scanFile") { const f = t.files && t.files[0]; t.value = ""; if (f) runScan(f); return true; }
  if (t.dataset && t.dataset.scan !== undefined) { editScan(t); return true; }
  return false;
}

/** Danh sách ca của tổ mình trong đợt đang chọn: sửa số lượng hoặc xoá. Không vẽ lại khi người dùng đang gõ trong bảng. */
const isShared = (s) => !isOther(s) && (!Number(s.khoa) || s.nganh === "CHUNG");
const knSel = new Set();   // các ca đang chọn để ghi rõ khoá / ngành hàng loạt (giữ khi vẽ lại)
const knCount = () => { const n = document.querySelectorAll(".kn-pick:checked").length, b = document.querySelector("[data-knapply]"), d = document.querySelector("[data-kndel]");
  if (b) b.textContent = `Áp dụng cho ${n} ca đã chọn`; if (d) d.textContent = `Xoá ${n} ca đã chọn`; };

/** Xoá nhiều ca cùng lúc (tạo nhầm): gỡ tên mọi GV đã ghi trong các ca đó (qua Apps Script, như nút xoá tên), rồi xoá phần ca của phạm vi đang quản lý (số cần = 0, như nút Xoá). */
async function knDelete() {
  const dotId = $("slotDot")?.value, tos = manageTos();
  const list = [...knSel].map(findSlot).filter(Boolean);
  if (!list.length) return toast("Tick chọn các ca ở cột Ngày trước.");
  if (!isFaculty() && !canEditCa((S.dotsAll || S.dots).find((d) => d.id === dotId))) return toast("Đợt này đã đóng, không xoá ca được.");   // quản trị khoa: xoá được cả khi đã đóng
  const ids = new Set(list.map((x) => x.id));
  const regs = (S.regsBy[dotId] || []).filter((r) => ids.has(r.slotId) && tos.includes(Number(r.to)));
  const ppl = new Set(regs.map((r) => r.email)).size;
  if (!(await ask({ title: `Xoá ${list.length} ca đã chọn?`, danger: true, ok: regs.length ? "Xoá ca và gỡ tên GV" : "Xoá ca", cancel: "Giữ lại",
    text: `Chỉ xoá phần của ${scopeLabel()}; tổ khác vẫn giữ nguyên. Không hoàn tác được.`,
    rows: [["Số ca", String(list.length)], ["Lượt đăng ký bị gỡ", regs.length ? `${regs.length} lượt của ${ppl} giảng viên` : "Không có"]] }))) return;
  const bad = new Set();
  try {
    for (let i = 0; i < regs.length; i += 400) {
      const j = await post("assign", { mode: "remove", items: regs.slice(i, i + 400).map((r) => ({ slotId: r.slotId, email: r.email })) });
      if (!j.ok) throw new Error(j.error || "fail");
      (j.skipped || []).forEach((x) => { if (x.why !== "registration") bad.add(x.slotId); });   // chưa gỡ được tên: giữ ca đó lại
    }
    const del = list.filter((x) => !bad.has(x.id));
    for (let i = 0; i < del.length; i += 400) {
      const b = writeBatch(db);
      del.slice(i, i + 400).forEach((x) => { const u = {}; tos.forEach((t) => (u["need.t" + t] = 0)); b.update(doc(db, "slots", x.id), u); });
      await b.commit();
    }
    knSel.clear(); document.activeElement?.blur(); refreshAddList();
    toast(`Đã xoá ${del.length} ca${regs.length ? `, gỡ ${regs.length} lượt đăng ký` : ""}.` + (bad.size ? ` Còn ${bad.size} ca chưa xoá được vì chưa gỡ được tên GV.` : ""));
  } catch (er) { toast("Chưa xoá được (" + (er.code || er.message) + "). Kiểm tra mạng rồi thử lại."); }
}
async function knApply() {
  const { khoas, nganhs } = readPicker(document.querySelector('#knBulk [data-knp-done]'));
  const coSo = Number($("bCoSo")?.value) || 0;
  const list = [...knSel].map(findSlot).filter(Boolean);
  if (!list.length) return toast("Tick chọn các ca ở cột Ngày trước.");
  if (!khoas.length && !nganhs.length && !coSo) return toast("Chọn địa điểm, hoặc tick khoá / ngành cần ghi.");
  try {
    for (let i = 0; i < list.length; i += 400) {
      const b = writeBatch(db);
      list.slice(i, i + 400).forEach((s) => { const u = {}; if (!isOther(s) && khoas.length) u.khoas = khoas; if (!isOther(s) && nganhs.length) u.nganhs = nganhs; if (coSo) u.coSo = coSo; if (Object.keys(u).length) b.update(doc(db, "slots", s.id), u); });
      await b.commit();
    }
    knSel.clear(); document.activeElement?.blur(); toast(`Đã cập nhật ${list.length} ca.`); refreshAddList();
  } catch (er) { toast("Chưa lưu được (" + (er.code || er.message) + "). Kiểm tra đã Publish luật Firestore mới chưa."); }
}

/** Ghi khoá / ngành / địa điểm cho một ca đã có (sửa được cả khi đợt đã đóng). */
const saveKn = (id, u) => updateDoc(doc(db, "slots", id), u).then(() => toast("Đã lưu.")).catch((er) => toast("Chưa lưu được (" + (er.code || er.message) + "). Kiểm tra đã Publish luật Firestore mới chưa."));
const knCell = (s) => (isOther(s) ? esc(slotWho(s)) : `<div class="kncell">${knPicker("l" + s.id, knOf(s))}${brushBtns("l" + s.id)}</div>${s.coSo ? `<div class="small"><b>${esc(coSoTxt(s))}</b></div>` : ""}`);

export function refreshAddList() {
  const box = $("addList"); if (!box) return;
  const cur = (S.dotsAll || S.dots).find((d) => d.id === $("slotDot")?.value);
  for (const o of $("slotDot").options) { const d = (S.dotsAll || S.dots).find((x) => x.id === o.value); if (d) o.textContent = `${d.name} (${STATUS_LABEL[statusOf(d)]})`; }   // trạng thái đổi realtime
  if (!$("dotAct").contains(document.activeElement)) $("dotAct").innerHTML = !cur ? "" : deadlineHtml(cur) + (statusOf(cur) === "MO" ? `<button class="danger" data-dotst="DONG">Đóng đăng ký</button>` : `<button class="primary" data-dotst="MO">Mở đăng ký cho giảng viên</button>` + (statusOf(cur) === "SOAN" ? ` <button data-dotst="DONG">Chỉ nhắc lịch (không mở đăng ký)</button>` : ""));
  if (document.activeElement && box.contains(document.activeElement)) return;
  const dotId = $("slotDot")?.value, tos = manageTos();
  const slots = (S.slotsBy[dotId] || []).filter((s) => tos.some((t) => needOf(s, t) > 0))
    .sort((a, b) => a.date.localeCompare(b.date) || a.ca - b.ca || a.khoa - b.khoa || a.nganh.localeCompare(b.nganh));
  const editable = canEditCa((S.dotsAll || S.dots).find((d) => d.id === dotId));
  const rows = slots.map((s) => `<tr>
    <td><input type="checkbox" class="kn-pick" data-knpick="${esc(s.id)}" ${knSel.has(s.id) ? "checked" : ""} aria-label="Chọn ca này"> ${esc(dowOf(s.date))} ${dmOf(s.date)}</td><td>Ca ${s.ca} · ${caInfo(s.ca).start}</td><td>${knCell(s)}</td><td><input class="field mon-in" data-mon="${esc(s.id)}" value="${esc(s.mon || "")}" maxlength="120" placeholder="Tên môn" aria-label="Môn thi"></td>
    <td><label class="check" style="margin:0"><input type="checkbox" data-vd="${esc(s.id)}" ${s.vanDap ? "checked" : ""}> Vấn đáp</label></td>
    ${tos.map((t) => `<td><input class="num" type="number" min="0" max="20" value="${needOf(s, t)}" data-need="${esc(s.id)}" data-t="${t}" ${editable ? "" : "disabled"}> </td>`).join("")}
    <td>${regCell(dotId, s.id)}</td>
    <td><button data-save="${esc(s.id)}" ${editable ? "" : "disabled"}>Lưu</button> <button class="danger" data-del="${esc(s.id)}" ${editable ? "" : "disabled"}>Xoá</button></td></tr>`).join("");
  const keep = box.querySelector(".tbl-wrap")?.scrollTop || 0, keepY = window.scrollY;   // Dán / sửa xong vẫn ở nguyên chỗ trong bảng
  const bulkOpen = box.querySelector(".kn-bulk")?.open || knSel.size > 0;   // thu gọn, bấm mới bung; đang dùng thì giữ mở
  box.innerHTML = brushBar("") + (slots.length ? `<details class="card more kn-bulk"${bulkOpen ? " open" : ""}><summary><b>✏️ Sửa / xoá nhiều ca cùng lúc: địa điểm, khoá, ngành</b></summary>
      <p class="small">Chọn địa điểm, khoá – ngành → tick ca ở cột Ngày → Áp dụng. Tạo nhầm ca: tick ca rồi bấm Xoá (gỡ luôn tên GV đã ghi trong ca).</p>
      <div class="row"><label for="bCoSo" style="margin:0"><b>Địa điểm thi</b></label><select class="sel" id="bCoSo"><option value="">Giữ nguyên</option>${COSO.map((c) => `<option value="${c}">Cơ sở ${c}</option>`).join("")}</select></div>
      <div id="knBulk">${knPicker("b", { khoas: [], nganhs: [] })}</div>
      <div class="row"><button data-knall>Chọn tất cả ${slots.length} ca</button><button data-knnone>Bỏ chọn</button>
        <button class="primary" data-knapply>Áp dụng cho ${slots.filter((x) => knSel.has(x.id)).length} ca đã chọn</button>
        ${editable || isFaculty() ? `<button class="danger" data-kndel>Xoá ${slots.filter((x) => knSel.has(x.id)).length} ca đã chọn</button>` : ""}</div></details>` : "")
    + `<div class="tbl-wrap"><table class="list"><thead><tr><th>Ngày</th><th>Ca</th><th>Khoá – Ngành · Địa điểm</th><th>Môn</th><th>Hình thức</th>${tos.map((t) => `<th>Cần ${esc(TO_SHORT[t])}</th>`).join("")}<th>Đã đăng ký</th><th></th></tr></thead>
    <tbody>${rows || `<tr><td colspan="${7 + tos.length}" class="muted">Chưa có ca nào của ${esc(scopeLabel())} trong đợt này.</td></tr>`}</tbody></table></div>`;
  const w = box.querySelector(".tbl-wrap"); if (w) w.scrollTop = keep;
  window.scrollTo(0, keepY);
}

/** Refresh the current-year exam-period dropdown after a leader creates a new period. */
export function refreshAddPeriods(preferred = "") {
  const select = $("addDot"); if (!select) return;
  const selected = preferred || select.value;
  const dots = [...S.dots].sort((a, b) => (b.order || 0) - (a.order || 0));   // cả đợt đã đóng: để ghi thêm tên GV theo file
  select.innerHTML = dots.map((d) => `<option value="${esc(d.id)}">${esc(d.name)} (${esc(STATUS_LABEL[statusOf(d)])})</option>`).join("");
  if (dots.some((d) => d.id === selected)) select.value = selected;
}

async function createExamPeriod() {
  const name = $("newDotName")?.value.trim() || "";
  $("dotErr").textContent = ""; $("dotMsg").textContent = "";
  if (!name) { $("dotErr").textContent = "Nhập tên đợt thi trước."; return; }
  const remindOnly = $("newDotRemind").checked;
  const dl = $("newDotDeadline").value ? new Date($("newDotDeadline").value) : null;
  if (!remindOnly && (!dl || dl <= new Date())) { $("dotErr").textContent = "Chọn hạn chót đăng ký (ngày giờ ở tương lai)."; return; }
  const oa = !remindOnly && $("newDotOpen").value ? new Date($("newDotOpen").value) : null;
  if (oa && oa >= dl) { $("dotErr").textContent = "Giờ bắt đầu phải trước hạn chót."; return; }
  const button = $("btnCreateDot"); button.disabled = true; button.textContent = "Đang tạo…";
  try {
    if (!scriptUrl) throw new Error("no_url");
    const idToken = await auth.currentUser.getIdToken();
    const response = await fetch(scriptUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "createDot", idToken, name, remindOnly, ...(remindOnly ? {} : { deadline: dl.toISOString(), openAt: oa ? oa.toISOString() : "" }) }) });
    const result = await response.json();
    if (!result.ok) throw new Error(result.error || "failed");
    $("newDotName").value = ""; $("newDotDeadline").value = ""; $("newDotOpen").value = "";
    $("dotMsg").textContent = `Đã tạo “${result.name}”. ` + (remindOnly ? "Chỉ nhắc lịch." : oa ? `GV thấy và đăng ký từ ${oa.toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" })}.` : "GV đăng ký được ngay.");
    refreshAddPeriods(result.id);
    setTimeout(() => refreshAddPeriods(result.id), 700);
  } catch (e) {
    $("dotErr").textContent = ({ auth: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.", forbidden: "Chỉ quản lý được tạo đợt thi.", duplicate: "Đã có đợt cùng tên trong năm học này.", deadline: "Hạn chót phải ở tương lai.", openAt: "Giờ bắt đầu phải trước hạn chót." })[e.message] || "Chưa tạo được đợt. Kiểm tra kết nối rồi thử lại.";
  } finally { button.disabled = false; button.textContent = "Tạo đợt"; }
}

/** Called from the Settings page. The server independently checks the leader role. */
export async function endYearFromSettings() {
  const year = String(S.cfg.namHoc || "");
  const next = year.replace(/^(\d{4})-(\d{4})$/, (_, a, b) => `${Number(a) + 1}-${Number(b) + 1}`);
  if (next === year) return toast("Năm học trong cấu hình chưa đúng định dạng YYYY-YYYY.");
  const confirmed = await ask({
    title: `Kết thúc năm học ${year}?`,
    text: "Ứng dụng sẽ tạo báo cáo Google Sheets và gửi liên kết cho bạn trước khi chuyển sang năm học mới.",
    rows: [["Năm học tiếp theo", next], ["Email nhận báo cáo", "duongthanhtu.dnu@gmail.com"], ["Sau khi kết thúc", "Reset ca trước app về 0; nâng khóa học lên một khóa; giữ lịch sử năm cũ"]],
    warn: "Đây là thao tác chốt năm. Hãy chắc chắn đã hoàn tất phân công và thống kê của năm học hiện tại.",
    ok: "Xuất báo cáo và kết thúc", cancel: "Quay lại", danger: true, confirmText: year,
  });
  if (!confirmed) return;
  const button = $("btnEndYear"); button.disabled = true; button.textContent = "Đang chốt năm học…";
  $("yearEndErr").textContent = ""; $("yearEndMsg").textContent = "";
  try {
    if (!scriptUrl) throw new Error("no_url");
    const idToken = await auth.currentUser.getIdToken();
    const response = await fetch(scriptUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "endYear", idToken, namHoc: year }) });
    const result = await response.json();
    if (!result.ok) {
      if (result.error === "already_closed" && result.reportUrl) window.open(result.reportUrl, "_blank", "noopener");
      throw new Error(result.error || "failed");
    }
    S.yearClosed = true;   // giữ trang để còn thấy link báo cáo; dữ liệu năm mới cần tải lại
    $("yearEndMsg").innerHTML = `Đã kết thúc ${esc(result.year)}. ${result.mailSent ? "Báo cáo đã gửi qua email." : "Không gửi được email; hãy mở báo cáo tại đây."} <a href="${esc(result.reportUrl)}" target="_blank" rel="noopener">Mở Google Sheets</a> <button type="button" class="primary" onclick="location.reload()">Tải lại để sang năm ${esc(result.nextYear)}</button>`;
    toast(`Đã chuyển sang năm học ${result.nextYear}.`);
  } catch (e) {
    $("yearEndErr").textContent = ({ auth: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.", forbidden: "Chỉ quản trị toàn khoa mới được kết thúc năm học.", already_closed: "Năm học này đã được kết thúc trước đó.", year_changed: "Năm học đã thay đổi. Tải lại trang rồi kiểm tra lại.", "Năm học trong CauHinh phải có dạng 2026-2027.": "Năm học trong cấu hình chưa đúng định dạng YYYY-YYYY." })[e.message] || "Chưa hoàn tất được. Hãy mở tab mới và kiểm tra tab NhatKyDongBo trước khi thử lại.";
  } finally { button.disabled = false; button.textContent = "Xuất thống kê và kết thúc năm học"; }
}

async function saveRow(id) {
  const s = findSlot(id); if (!s) return;
  const upd = {};
  for (const t of manageTos()) {
    const inp = document.querySelector(`#addList input[data-need="${CSS.escape(id)}"][data-t="${t}"]`);
    const v = Number(inp?.value);
    if (!Number.isInteger(v) || v < 0 || v > 20) return toast("Số giảng viên cần phải là số nguyên từ 0 đến 20.");
    if (v === needOf(s, t)) continue;
    const taken = takenOf(s.dotId, id, t);
    if (v < taken) return toast(`Đã có ${taken} người đăng ký, không thể giảm xuống ${v}. Nhờ giảng viên huỷ đăng ký trước.`);
    upd["need.t" + t] = v;
  }
  if (!Object.keys(upd).length) return toast("Chưa có thay đổi.");
  try { await updateDoc(doc(db, "slots", id), upd); toast("Đã lưu."); }
  catch (e) { toast("Không lưu được (đợt có thể đã đóng)."); }
}

async function delRow(id) {
  const s = findSlot(id); if (!s) return;
  const tos = manageTos().filter((t) => needOf(s, t) > 0);
  const busy = tos.map((t) => takenOf(s.dotId, id, t)).reduce((a, b) => a + b, 0);
  if (busy) return toast(`Ca này đã có ${busy} người đăng ký. Hãy nhờ họ huỷ trước khi xoá.`);
  if (!(await ask({ title: "Xoá ca thi này?", text: `Chỉ xoá phần của ${scopeLabel()}; tổ khác vẫn giữ nguyên.`, ok: "Xoá ca", cancel: "Giữ lại", danger: true,
    rows: [["Ngày", fmtLong(s.date)], ["Ca", `Ca ${s.ca} · ${caInfo(s.ca).start}`], ["Khoá - Ngành", slotWho(s)]] }))) return;
  const upd = {}; tos.forEach((t) => (upd["need.t" + t] = 0));
  try { await updateDoc(doc(db, "slots", id), upd); toast("Đã xoá ca."); }
  catch (e) { toast("Không xoá được (đợt có thể đã đóng)."); }
}

/** Gọi từ app.js cho mọi cú bấm trong trang; trả true nếu là thao tác của tổ trưởng. */
export function manageClick(e) {
  { const sm = e.target.closest("[data-regwho]"); if (sm) { const id = sm.dataset.regwho; setTimeout(() => (sm.parentElement.open ? regOpen.add(id) : regOpen.delete(id))); return false; } }
  { const b = e.target.closest("[data-regrm]"); if (b) { regFix(b.dataset.regrm, b.dataset.email, b.dataset.name, "remove"); return true; } }
  { const b = e.target.closest("[data-regadd]"); if (b) { const sel = document.querySelector(`[data-regaddsel="${CSS.escape(b.dataset.regadd)}"]`), em = sel?.value;
    if (!em) { toast("Chọn giảng viên trước."); return true; } regFix(b.dataset.regadd, em, sel.selectedOptions[0].textContent, "add"); return true; } }
  if (e.target.closest("#btnAiKeySave")) {
    const k = $("aiKeyIn").value.replace(/\s+/g, "");   // khoá đúng hay sai do Gemini xác nhận lúc quét
    if (k.length < 20 || k.length > 300) { $("scanErr").textContent = "Khoá quá ngắn hoặc quá dài. Hãy sao chép lại toàn bộ khoá từ AI Studio."; return true; }
    try { localStorage.setItem(AI_KEY, k); } catch { $("scanErr").textContent = "Trình duyệt không cho lưu khoá (chế độ ẩn danh?)."; return true; }
    $("aiKeyIn").value = ""; $("scanErr").textContent = ""; showAiKey(true); toast("Đã lưu khoá trên máy này."); return true;
  }
  if (e.target.closest("#btnAiKeyDel")) { try { localStorage.removeItem(AI_KEY); } catch { /* bỏ qua */ } showAiKey(false); return true; }
  if (e.target.closest("#btnAssignGo")) { runAssign(); return true; }
  if (e.target.closest("#btnImpUrl")) { const u = $("impUrl").value.trim(); if (/^https:\/\/docs\.google\.com\/spreadsheets\//.test(u)) runImport(u); else $("scanErr").textContent = "Dán link Google Sheet (bắt đầu bằng https://docs.google.com/spreadsheets/)."; return true; }
  if (e.target.closest("#btnDotName")) { renameDot($("slotDot").value); return true; }
  if (e.target.closest("#btnXlsx")) { exportDotXlsx($("slotDot").value); return true; }
  if (e.target.closest("[data-dotdl]")) { saveDeadline($("slotDot").value); return true; }
  if (e.target.closest("[data-dotopen]")) { saveOpenAt($("slotDot").value); return true; }
  if (e.target.closest("[data-dotst]")) { setDotStatus($("slotDot").value, e.target.closest("[data-dotst]").dataset.dotst); return true; }
  if (e.target.closest("#btnAddOther")) { const b = $("otherBox"); b.hidden = !b.hidden; if (!b.hidden) $("addDonVi").focus(); else $("addDonVi").value = ""; return true; }
  let el;
  if ((el = e.target.closest("[data-at]"))) {                      // chuyển tab Nhập tay / Quét AI (không vẽ lại trang để khỏi mất dữ liệu đang nhập)
    const at = el.dataset.at;
    $("secManual").hidden = at !== "manual"; $("secScan").hidden = at !== "scan"; $("secFile").hidden = at !== "file"; $("scanOut").hidden = at === "manual";
    el.parentNode.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === el));
    return true;
  }
  if (e.target.closest("[data-visits]")) { visits.open = !visits.open; if (visits.open) { visits.day ||= todayIso(); loadVisits(); } S.render(); return true; }
  if ((el = e.target.closest("[data-stattab]"))) { S.statTab = el.dataset.stattab; S.render(); return true; }
  if ((el = e.target.closest("[data-daysort]"))) { const k = el.dataset.daysort; S.daySort = { k, dir: S.daySort?.k === k ? -S.daySort.dir : k === "name" || k === "to" ? 1 : -1 }; S.render(); return true; }
  if ((el = e.target.closest("[data-gvsort]"))) { const k = el.dataset.gvsort; S.gvSort = { k, dir: S.gvSort?.k === k ? -S.gvSort.dir : k === "name" || k === "to" ? 1 : -1 }; S.render(); return true; }
  if ((el = e.target.closest("[data-gv]"))) { S.openGv = S.openGv === el.dataset.gv ? null : el.dataset.gv; S.render(); return true; }
  if ((el = e.target.closest("[data-gf]"))) { S.gvFilter = el.dataset.gf; S.render(); return true; }
  if (e.target.closest("#btnCsv")) { downloadCsv(); return true; }
  if (e.target.closest("#btnAddPrev")) { runAdd(true); return true; }
  if (e.target.closest("#btnAddGo")) { runAdd(false); return true; }
  if (e.target.closest("#btnCreateDot")) { createExamPeriod(); return true; }
  if (e.target.closest("#btnScanAdd")) { applyScan(); return true; }
  if (e.target.closest("#btnScanClear")) { scanRows = []; $("scanPreview").innerHTML = ""; $("scanMsg").textContent = ""; return true; }
  if ((el = e.target.closest("[data-save]"))) { saveRow(el.dataset.save); return true; }
  if ((el = e.target.closest("[data-knpick]"))) { el.checked ? knSel.add(el.dataset.knpick) : knSel.delete(el.dataset.knpick); knCount(); return true; }
  if (e.target.closest("[data-knall]")) { document.querySelectorAll(".kn-pick").forEach((x) => { x.checked = true; knSel.add(x.dataset.knpick); }); knCount(); return true; }
  if (e.target.closest("[data-knnone]")) { document.querySelectorAll(".kn-pick").forEach((x) => { x.checked = false; }); knSel.clear(); knCount(); return true; }
  if (e.target.closest("[data-knapply]")) { knApply(); return true; }
  if (e.target.closest("[data-kndel]")) { knDelete(); return true; }
  if ((el = e.target.closest("[data-knp-done]"))) {            // "Xong" trong ô chọn khoá – ngành
    const key = el.dataset.knpDone, kn = readPicker(el); el.closest("details").open = false;
    if (key.startsWith("s")) { Object.assign(scanRows[Number(key.slice(1))] || {}, kn); renderScan(); }
    else if (key.startsWith("l")) { document.activeElement?.blur(); saveKn(key.slice(1), kn); }
    else el.closest("details").querySelector("summary").textContent = knText(kn);
    return true;
  }
  if ((el = e.target.closest("[data-brush]"))) {                // 🖌 Chép
    const key = el.dataset.brush;
    if (key.startsWith("s")) { const r0 = scanRows[Number(key.slice(1))]; setBrush({ khoas: [...r0.khoas], nganhs: [...r0.nganhs], coSo: Number(r0.coSo) || 0 }); renderScan(); }
    else { const s0 = findSlot(key.slice(1)); setBrush({ ...knOf(s0), coSo: Number(s0.coSo) || 0 }); document.activeElement?.blur(); refreshAddList(); }
    toast("Đã chép. Bấm Dán ở các dòng cần giống vậy.");
    return true;
  }
  if ((el = e.target.closest("[data-paste]")) && brush) {     // Dán
    const key = el.dataset.paste;
    if (key.startsWith("s")) { Object.assign(scanRows[Number(key.slice(1))], { khoas: [...brush.khoas], nganhs: [...brush.nganhs] }, brush.coSo ? { coSo: brush.coSo } : {}); renderScan(); }
    else { document.activeElement?.blur(); const s0 = findSlot(key.slice(1)); if (s0 && !isOther(s0)) saveKn(s0.id, { khoas: brush.khoas, nganhs: brush.nganhs, ...(brush.coSo ? { coSo: brush.coSo } : {}) }); }
    return true;
  }
  if (e.target.closest("[data-paste-all]") && brush) {
    scanRows.forEach((r0) => { if (r0.on) Object.assign(r0, { khoas: [...brush.khoas], nganhs: [...brush.nganhs] }, brush.coSo ? { coSo: brush.coSo } : {}); });
    renderScan(); return true;
  }
  if (e.target.closest("[data-brush-off]")) { setBrush(null); if ($("scanPreview")?.innerHTML) renderScan(); document.activeElement?.blur(); refreshAddList(); return true; }
  if ((el = e.target.closest("[data-del]"))) { delRow(el.dataset.del); return true; }
  return false;
}
