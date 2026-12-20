// Phân công giảng dạy (kế hoạch năm học, mẫu "Kê khai giờ GV"). Mỗi tổ một bảng / năm học, lưu ở "pcgd/<năm>_t<tổ>".
// Tổ trưởng lập cả năm → gửi dự kiến (có hạn góp ý) → GV đồng ý / có ý kiến ("pcgdFb") → chỉnh, gửi lại → lưu chính thức → xuất Excel in.
// GV thấy bảng của cả tổ mình (để tự trao đổi đổi môn); các tổ không thấy nhau; quản trị / thư ký khoa thấy cả 3 tổ.
import { doc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { setDoc } from "./fsw.js";   // ghi kèm dấu thời gian "u"
import { db, S, $, esc, toast, khoaList, manageTos, setHk, isManager, byTen } from "./core.js";
import { post } from "./manage.js";
import { openDc, keepDc, dcLogHtml, dcLogLoad, dcLogInput } from "./decuong.js";
import { icon } from "./icons.js";
import { loadExcelJS, exportPcgdXlsx } from "./xlsx-export.js";

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
const dmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const num = (v) => (v === "" || v == null ? 0 : Number(String(v).replace(",", ".")) || 0);
const fmt = (x) => String(r2(x)).replace(".", ",");
export const TO_CHIP = { 1: "SPA", 2: "NNA", 3: "NNCB" };
const TO_NAME = { 1: "Tổ Tiếng Anh Chuyên 1 (Sư phạm)", 2: "Tổ Tiếng Anh Chuyên 2 (Ngôn ngữ Anh)", 3: "Tổ Tiếng Anh Cơ bản" };
const HKL = { 0: "Cả năm", 1: "HK I", 2: "HK II" };
const STATE = { soan: ["Đang soạn", ""], dukien: ["Đã gửi dự kiến", "warn"], chinhthuc: ["Chính thức", "ok"] };

// ---------------------------------------------------------------- Tính tiết (đúng công thức trong file mẫu của khoa)
const hsLT = (n) => (n > 80 ? 1.5 : n > 60 ? 1.3 : n > 40 ? 1.2 : 1);
const hsTH = (n) => (n > 60 ? 1.2 : n > 40 ? 1.1 : n > 20 ? 1 : 0.8);
const hsBT = (n) => (n > 100 ? 1 : n > 80 ? 0.9 : n > 60 ? 0.8 : n > 40 ? 0.7 : 0.6);
export const coefOf = (r) => { const n = num(r.siSo); return { lt: num(r.lt) ? hsLT(n) : 0, th: num(r.th) ? hsTH(n) : 0, bt: num(r.bt) ? hsBT(n) : 0 }; };
export const tietOf = (r) => { const c = coefOf(r); return r2(num(r.lt) * c.lt + num(r.th) * c.th + num(r.bt) * c.bt); };
// Kiêm nhiệm / chức vụ: danh sách nhiều việc [{ten, tiet}]; dữ liệu cũ chỉ có 1 số chucVu
export const knOf = (m) => (Array.isArray(m.kn) ? m.kn : num(m.chucVu) ? [{ ten: "Chức vụ / kiêm nhiệm", tiet: num(m.chucVu) }] : []);
const knSum = (m) => knOf(m).reduce((a, x) => a + num(x.tiet), 0);
export const DM0 = { dmGd: 200, nckh: 300, ctk: 87, dmNam: 587, cvht: "", cvhtTiet: 0, chucVu: 0, thaiSan: 0, conNho: 0, khac: 0, khacNote: "", hocVi: "", chucDanh: "" };
export const dmOf = (d, e) => ({ ...DM0, ...((d.gvs || {})[keyOf(e)] || {}) });
/** Khoá trong map "gvs": email có dấu "." không làm khoá lồng của Firestore được → thay bằng "|". */
const keyOf = (e) => String(e).replace(/\./g, "|");
/** Tổng kết một GV: giảng dạy theo HK, miễn giảm, tổng, so định mức năm → còn thiếu / phụ trội (≤ 200) / hợp đồng. */
/** Sĩ số GV tự sửa (lưu ở pcgdNote của GV) được dùng thay sĩ số tổ nhập → hệ số lớp đông tự tính lại. */
const effRow = (d, r) => { const x = (((S.pcgdNote || []).find((n) => n.email === r.gv) || {}).rows || {})[r.id];
  return x && num(x.siSo) && num(x.siSo) !== num(r.siSo) ? { ...r, siSo: num(x.siSo), siSo0: r.siSo } : r; };
/** Tổ gốc của GV (theo danh sách GV); 0 = GV ngoài khoa. */
const homeTo = (e) => Number(S.roster.find((r) => r.email === e)?.to) || 0;
const canMg = (to) => !!(S.me?.admin || S.me?.mod || Number(S.me?.leadTo) === Number(to));
/** Môn tổ KHÁC giao cho GV e (tổ gốc = home): lấy từ bảng tổ đó nếu xem được, không thì từ bản chia sẻ pcgdShare. */
function crossRows(e, home) {
  const seen = new Set((S.pcgd || []).map((x) => Number(x.to)));
  const src = [...(S.pcgd || []).filter((x) => Number(x.to) !== Number(home)), ...(S.pcgdShare || []).filter((x) => Number(x.dest) === Number(home) && !seen.has(Number(x.to)))];
  return src.filter((x) => x.state !== "soan" || canMg(x.to) || canMg(home)).flatMap((x) => (x.rows || []).filter((r) => r.gv === e).map((r) => ({ ...r, xTo: Number(x.to), xSoan: x.state === "soan" })));
}
export function sumOf(d, e) {
  const other = homeTo(e) && homeTo(e) !== Number(d.to) ? homeTo(e) : 0;   // GV tổ khác được tổ này giao môn
  const own = (d.rows || []).filter((r) => r.gv === e), xs = other || String(e).startsWith("ext:") ? [] : crossRows(e, d.to);
  const rs = [...own, ...xs].map((r) => effRow(d, r)), m0 = dmOf(d, e);
  // Định mức năm = tiết GD định mức + NCKH + công tác khác (200+300+87, 270+200+117 … đều = 587): tính ra, không nhập riêng
  const m = { ...m0, dmNam: r2(num(m0.dmGd) + num(m0.nckh) + num(m0.ctk)) };
  const gd1 = r2(rs.filter((r) => Number(r.hk) === 1).reduce((a, r) => a + tietOf(r), 0));
  const gd2 = r2(rs.filter((r) => Number(r.hk) === 2).reduce((a, r) => a + tietOf(r), 0));
  const gd = r2(rs.reduce((a, r) => a + tietOf(r), 0));
  const mien = r2(num(m.cvhtTiet) + knSum(m) + num(m.thaiSan) + num(m.conNho) + num(m.khac));
  const U = r2(gd + mien + num(m.nckh) + num(m.ctk)), diff = r2(U - num(m.dmNam));
  const kiem = r2(num(m.cvhtTiet) + knSum(m) + num(m.khac));   // kiêm nhiệm: CVHT + chức vụ + khác
  return { ext: String(e).startsWith("ext:") || !!other, other, kiem, rows: rs, m, gd1, gd2, gd0: r2(gd - gd1 - gd2), gd, mien, U, diff, phuTroi: diff > 0 ? Math.min(diff, 200) : 0, hopDong: diff > 200 ? r2(diff - 200) : 0, thieu: diff < 0 ? -diff : 0, gdThieu: gd < num(m.dmGd) };
}

/** Giờ dạy của một GV theo nguồn chính thức (bảng Phân công giảng dạy của tổ, đã gửi dự kiến / chính thức).
 *  Không có phân công thì null — nơi gọi tự hiện số theo thời khoá biểu và ghi là số tạm. */
export function teachOf(e, to) {
  const d = (S.pcgd || []).find((x) => Number(x.to) === Number(to) && x.state && x.state !== "soan");
  const s = d ? sumOf(d, e) : null;
  if (!s || s.ext || !(s.rows.length || s.U)) return null;
  const chuan = num(s.m.dmNam);
  return { tiet: s.U, chuan, over: r2(s.U - chuan), thieu: s.thieu, phuTroi: s.phuTroi, hopDong: s.hopDong, nLop: s.rows.length };
}
export const fmtT = fmt;

// ---------------------------------------------------------------- Trạng thái trang
let lopOff = new Set(), lopHkOff = new Set(), pickOther = null, dateOpen = "", pickTo = 0, hkF = 0, view = "", adding = "", draft = {}, panel = "", pasteText = "", pasteParsed = "", pastePrev = null, imp = null, ctKey = "", ctText = "", ctPrev = null, ctX = null, fbOpen = false, ctQ = "", ctF = "", ctKh = "", ctSort = "", ctDir = 1;
const mgView = () => S.route === "mg:pcgd";
const tosVisible = () => (mgView() ? manageTos() : S.me?.to ? [Number(S.me.to)] : []);
const curTo = () => { const ts = tosVisible(); if (!ts.includes(pickTo)) pickTo = ts[0] || 0; return pickTo; };
const docId = (to) => `${S.cfg.namHoc}_t${to}`;
const docOf = (to) => (S.pcgd || []).find((d) => Number(d.to) === Number(to)) || { to, rows: [], gvs: {}, state: "soan", vong: 0, _new: true };
const canEdit = (to) => mgView() && !!(S.me?.admin || S.me?.mod || Number(S.me?.leadTo) === Number(to));
const nameOf = (e) => (String(e).startsWith("ext:") ? String(e).slice(4) : S.roster.find((r) => r.email === e)?.name || e);
/** Người của tổ: GV trong danh sách (roster) thuộc tổ + ai đang có dòng phân công (GV khoa khác / ngoài khoa). */
function peopleOf(d) {
  const inTo = S.roster.filter((r) => Number(r.to) === Number(d.to)).map((r) => r.email);
  const extra = [...new Set([...(d.rows || []).map((r) => r.gv), ...(pickOther && Number(pickOther[0]) === Number(d.to) ? [pickOther[1]] : [])])].filter((e) => e && !inTo.includes(e));
  return [...inTo, ...extra];
}
const fbOf = (to, e) => (S.pcgdFb || []).find((f) => Number(f.to) === Number(to) && f.email === e);
const fbCur = (d, e) => { const f = fbOf(d.to, e); return f && Number(f.vong) === Number(d.vong || 0) ? f : null; };

export const pcgdBusy = () => !!document.activeElement?.closest?.("#pcPage input[type=text], #pcPage input[type=search], #pcPage input[type=number], #pcPage textarea, #pcPage input[type=date]");

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
async function saveDoc(to, patch, force) {
  const d = docOf(to);
  if (!force && !d._new && Object.keys(patch).every((k) => same(patch[k], d[k]))) return;   // không có gì thay đổi: khỏi ghi
  const base = d._new ? { rows: [], gvs: {}, state: "soan", vong: 0 } : {};
  await setDoc(doc(db, "pcgd", docId(to)), { ...base, ...patch, namHoc: S.cfg.namHoc, to: Number(to), by: S.me.email, at: serverTimestamp() }, { merge: true });
  if (patch.rows || patch.state) shareCross(to, patch.rows || d.rows || [], patch.state || d.state || "soan");
}
const shareSent = {};
/** Môn giao cho GV tổ khác: chép sang pcgdShare để GV / tổ trưởng tổ đó thấy (không lộ cả bảng của tổ này). */
function shareCross(to, rows, state) {
  for (const dest of [1, 2, 3].filter((t) => t !== Number(to))) {
    const xs = rows.filter((r) => homeTo(r.gv) === dest).map(({ id, gv, hp, lop, siSo, lt, th, bt, hk }) => ({ id, gv, hp, lop, siSo: siSo || 0, lt: lt || 0, th: th || 0, bt: bt || 0, hk: hk || 0 }));
    const sk = `${S.cfg.namHoc}_t${to}_d${dest}`, sig = JSON.stringify([xs, state]);
    if (shareSent[sk] === sig) continue;   // giống hệt lần ghi trước trong phiên này: khỏi ghi
    shareSent[sk] = sig;
    setDoc(doc(db, "pcgdShare", `${S.cfg.namHoc}_t${to}_d${dest}`), { namHoc: S.cfg.namHoc, to: Number(to), dest, rows: xs, state, at: serverTimestamp() })
      .catch((er) => { delete shareSent[sk]; console.warn("pcgdShare", er.message); });
  }
}
// Lỗi lưu: báo bằng hộp thoại (không bị vẽ lại trang xoá mất như dòng chữ đỏ)
const fail = (er) => { const m = "Chưa lưu được: " + (er.message || er); const e = $("pcErr"); if (e) e.textContent = m; alert(m + (/permission/i.test(m) ? "\n\n(Không có quyền ghi: kiểm tra đã publish firestore.rules mới chưa.)" : "")); };
const newId = () => Math.random().toString(36).slice(2, 9);

// ---------------------------------------------------------------- Lớp, học kỳ, chương trình đào tạo
/** "DH14NNA A", "DH13NNAA", "DH13STA -AB" → "DH14NNA-A", "DH13NNA-A", "DH13STA-AB"; lớp khác (SPTH K15, Anh-Trung…) giữ nguyên. */
export function normLop(s) {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  const m = t.match(/^DH\s*(\d{2})\s*([A-Z]{3})\s*[-_ ]?\s*([A-H]{1,2}|N\d)$/i);
  return m ? `DH${m[1]}${m[2].toUpperCase()}-${m[3].toUpperCase()}` : t;
}
export const lopKey = (s) => { const m = normLop(s).match(/^DH(\d{2})([A-Z]{3})/); return m ? `K${m[1]}_${m[2]}` : ""; };
const hkOf = (s) => { const t = norm(s).replace(/\s+/g, ""); return /^hk(1|i)$/.test(t) ? 1 : /^hk(2|ii)$/.test(t) ? 2 : 0; };
export const ctOf = (k) => (S.ctdt || []).find((c) => c.id === k)?.mon || [];

// ---------------------------------------------------------------- Vẽ trang
export const pcgdSubtitle = () => (mgView() ? "Lập phân công cả năm, gửi dự kiến để GV góp ý, rồi lưu chính thức và xuất Excel."
  : [curTo() ? TO_NAME[curTo()] : "", S.cfg.namHoc ? `Năm học ${S.cfg.namHoc}` : ""].filter(Boolean).join(" · "));
export const pcgdActs = () => {
  const to = curTo(); if (!to) return "";
  if (!canEdit(to)) { const d = docOf(to), [stl, stc] = STATE[d.state] || STATE.soan;
    const help = d.state === "soan" ? "" : `<details class="rd-more pc-help"><summary>${icon("book")} Hướng dẫn</summary><div class="rd-more-m pc-help-m">
      <p>${d.state === "dukien" ? "Xem phần của mình ở thẻ <b>Của tôi</b> rồi bấm <b>Đồng ý</b> hoặc <b>Có ý kiến</b> trước hạn góp ý." : "Đây là phân công <b>chính thức</b>. Mọi thay đổi xin liên hệ tổ trưởng."}</p>
      <p>Ghi ngày bắt đầu – kết thúc từng môn ở cột <b>Từ ngày</b>, <b>Đến ngày</b>. Sĩ số sửa được nếu lớp thực tế khác; hệ số lớp đông tự tính lại.</p></div></details>`;
    return `<span class="pill ${stc} pc-st">${stl}${d.state === "dukien" && d.han ? ` · hạn góp ý ${dmy(d.han)}` : ""}</span>${help}`; }   // GV xem CTĐT ở trang riêng (Cá nhân → Chương trình đào tạo)
  const b = (k, ic, l) => `<button class="${panel === k ? "primary" : ""}" aria-pressed="${panel === k}" data-pcpanel="${k}">${icon(ic)} ${l}</button>`;
  return `${b("paste", "listCheck", "Dán nhanh")}${b("ct", "listCheck", "Chương trình đào tạo")}${b("imp", "download", "Nhập từ Excel")}<button id="pcXlsx">${icon("download")} Xuất Excel</button>`;
};

export function pcgdHtml() {
  const to = curTo();
  if (!to) return `<div class="card"><p class="muted">Bạn chưa thuộc tổ nào nên không có phân công giảng dạy.</p></div>`;
  const d = docOf(to), ed = canEdit(to), lock = d.state === "chinhthuc";
  const tos = tosVisible();
  const toSel = tos.length > 1 ? `<div class="seg">${tos.map((t) => `<button class="${t === to ? "on" : ""}" data-pcto="${t}">${TO_CHIP[t]}</button>`).join("")}</div>` : `<b>${esc(TO_NAME[to])}</b>`;
  // Lọc HK chỉ cho admin / tổ trưởng (trang quản trị) để xem thống kê; GV chỉ xem tổng cả năm
  hkF = mgView() && S.hk <= 2 ? S.hk : 0;   // theo học kỳ trên thanh trên cùng (GV luôn xem tổng cả năm)
  const hkSel = mgView() ? `<div class="seg">${[0, 1, 2].map((h) => `<button class="${h === hkF ? "on" : ""}" data-pchk="${h}">${HKL[h]}</button>`).join("")}</div>` : "";
  const [stl, stc] = STATE[d.state] || STATE.soan;
  const top0 = `<div class="card pc-top"><div class="pc-row">${toSel}${hkSel}<span class="grow"></span><span class="pill ${stc}">${stl}${d.state === "dukien" && d.han ? ` · hạn góp ý ${dmy(d.han)}` : ""}</span></div>${ed ? stateBar(d) : ""}<div class="err" id="pcErr" role="alert"></div></div>`;
  const top = ed ? top0 : `<div class="err" id="pcErr" role="alert"></div>`;
  if (!ed && d.state === "soan") return `<div id="pcPage">${top}<div class="card"><p class="muted">Tổ trưởng đang soạn phân công giảng dạy năm học ${esc(S.cfg.namHoc || "")}. Khi gửi dự kiến, bảng sẽ hiện ở đây.</p></div></div>`;
  if (!ed && !["mine", "sum", "detail", "lop"].includes(view)) view = "mine";
  if (ed && !["sum", "detail", "lop"].includes(view)) view = "sum";
  const tabs = `<div class="rd-tabs" role="tablist">${(ed ? [["sum", "Bảng tổng kết"], ["detail", "Chi tiết từng GV"], ["lop", "Theo lớp"]] : [["mine", "Của tôi"], ["sum", "Cả tổ"], ["detail", "Chi tiết cả tổ"], ["lop", "Theo lớp"]]).map(([k, l]) => `<button role="tab" class="${view === k ? "on" : ""}" data-pcview="${k}">${l}</button>`).join("")}</div>`;
  const body = view === "mine" ? mineHtml(d) : view === "detail" ? peopleOf(d).map((e) => gvCard(d, e, ed && !lock)).join("") + (ed && !lock ? otherPick(d) : "") : view === "lop" ? lopHtml(d) : sumHtml(d, ed);
  return `<div id="pcPage">${top}${ed && (panel === "paste" || panel === "imp") && lock ? `<section class="card rd-add"><div class="rd-add-h"><h3>Bảng đang khoá</h3><button class="mini" data-pcpanel="">Đóng</button></div><p>Phân công đã <b>lưu chính thức</b> nên không thêm được. Bấm <b>Mở lại để sửa</b> ở trên, nhập xong thì bấm Lưu chính thức lại.</p></section>` : ""}${ed && !lock && panel === "paste" ? pasteHtml(to) : ""}${ed && !lock && panel === "imp" ? impHtml(to) : ""}${panel === "ct" ? (ed ? ctHtml() : ctView()) : ""}${tabs}${body}
    <datalist id="pcLopList">${[...new Set((d.rows || []).map((r) => r.lop).filter(Boolean))].sort().map((l) => `<option value="${esc(l)}">`).join("")}</datalist>
    <datalist id="pcGvList">${S.roster.map((g) => `<option value="${esc(g.name)}">`).join("")}</datalist></div>`;
}

/** Giao môn cho GV tổ khác: chọn người → hiện thẻ của họ để thêm môn (chỉ tính giờ ở tổ gốc của họ). */
function otherPick(d) {
  const opts = S.roster.filter((r) => Number(r.to) && Number(r.to) !== Number(d.to)).sort((a, b) => Number(a.to) - Number(b.to) || byTen(a.name, b.name));
  return `<section class="card pc-pad"><b>Giao môn cho GV tổ khác</b> <span class="small muted">(giờ dạy được cộng vào bảng của tổ gốc GV đó)</span>
    <div class="row" style="margin-top:8px"><select class="field" id="pcOther"><option value="">— Chọn giảng viên —</option>${opts.map((r) => `<option value="${esc(r.email)}">${esc(r.name)} (tổ ${esc(TO_CHIP[r.to] || r.to)})</option>`).join("")}</select></div></section>`;
}
/** Thống kê theo lớp: lớp nào học môn nào, bao nhiêu tiết, GV nào dạy. */
function lopHtml(d) {
  const rs = (d.rows || []).map((r) => effRow(d, r)).filter((r) => !hkF || Number(r.hk) === hkF);
  if (!rs.length) return `<div class="card"><p class="muted">Chưa có môn nào${hkF ? ` trong ${HKL[hkF]}` : ""}.</p></div>`;
  // Lọc theo ngành (mã trong tên lớp: DH13STA → STA, DH13NNA → NNA): tick để hiện / ẩn
  const ngOf = (l) => (/^DH\d{2}([A-Z]{3})/.exec(normLop(l)) || [])[1] || "Khác";
  const NG = { STA: "Sư phạm Anh (STA)", NNA: "Ngôn ngữ Anh (NNA)" };
  const ngs = [...new Set(rs.map((r) => ngOf(r.lop)))].sort();
  const hks = [...new Set(rs.map((r) => Number(r.hk) || 0))].sort((a, b) => (a || 9) - (b || 9));
  const chk = `<div class="pc-ng">${ngs.length > 1 ? ngs.map((g) => `<label><input type="checkbox" data-pcng="${esc(g)}" ${lopOff.has(g) ? "" : "checked"}> ${esc(NG[g] || g)}</label>`).join("") : ""}
    ${hks.length > 1 ? `<span class="pc-ng-sep"></span>${hks.map((h) => `<label><input type="checkbox" data-pclhk="${h}" ${lopHkOff.has(h) ? "" : "checked"}> ${h ? HKL[h] : "Chưa rõ HK"}</label>`).join("")}` : ""}</div>`;
  const by = {}; rs.filter((r) => !lopOff.has(ngOf(r.lop)) && !lopHkOff.has(Number(r.hk) || 0)).forEach((r) => (by[normLop(r.lop) || "(chưa ghi lớp)"] ||= []).push(r));
  const keys = Object.keys(by).sort((a, b) => a.localeCompare(b, "vi", { numeric: true }));
  const body = keys.map((k) => { const list = by[k].sort((a, b) => (Number(a.hk) || 9) - (Number(b.hk) || 9) || String(a.hp).localeCompare(String(b.hp), "vi"));
    const tot = r2(list.reduce((a, r) => a + tietOf(r), 0)), ss = Math.max(...list.map((r) => num(r.siSo)));
    return `<tr class="xl-grp"><td colspan="8" class="l"><b>${esc(k)}</b> <span class="small muted">· ${list.length} môn${ss ? ` · ${ss} SV` : ""} · ${fmt(tot)} tiết quy đổi</span></td></tr>`
      + list.map((r) => `<tr><td class="l">${esc(r.hp)}</td><td>${Number(r.hk) ? HKL[r.hk] : `<span class="warn-t">?</span>`}</td><td>${esc(r.siSo || "")}</td><td>${num(r.lt) || ""}</td><td>${num(r.th) || ""}</td><td>${num(r.bt) || ""}</td><td><b>${fmt(tietOf(r))}</b></td><td class="l">${esc(nameOf(r.gv))}${homeTo(r.gv) && homeTo(r.gv) !== Number(d.to) ? ` <span class="small muted">(tổ ${esc(TO_CHIP[homeTo(r.gv)])})</span>` : ""}</td></tr>`).join(""); }).join("");
  return `<div class="card flush"><div class="pc-pad"><b>Theo lớp</b> <span class="small muted">· ${keys.length} lớp · ${keys.reduce((a, k) => a + by[k].length, 0)} lớp học phần${hkF ? ` · ${HKL[hkF]}` : ""}</span>${chk}</div><div class="tbl-wrap"><table class="xl pc-lop"><thead><tr><th class="l">Học phần</th><th>Học kỳ</th><th>Sĩ số</th><th>LT</th><th>TH</th><th>BT</th><th>Tiết QĐ</th><th class="l">Giảng viên</th></tr></thead><tbody>${body}</tbody></table></div></div>`;
}
function stateBar(d) {
  const ppl = peopleOf(d).filter((e) => (d.rows || []).some((r) => r.gv === e) && !String(e).startsWith("ext:"));
  const ok = ppl.filter((e) => fbCur(d, e)?.ok).length, yk = ppl.filter((e) => fbCur(d, e) && !fbCur(d, e).ok).length;
  const mail = `<button id="pcMail">${icon("mail")} Gửi mail báo GV</button>`;
  if (d.state === "chinhthuc") return `<div class="pc-bar"><span>Đã lưu chính thức${d.doneAt?.toDate ? ` ngày ${d.doneAt.toDate().toLocaleDateString("vi-VN")}` : ""}. Bảng đã khoá.</span><span class="grow"></span>${mail}<button class="mini" id="pcReopen">Mở lại để sửa</button></div>`;
  const han = `<label class="small">Hạn góp ý <input class="field" type="date" id="pcHan" value="${esc(d.han || "")}"></label>`;
  if (d.state === "dukien") return `<div class="pc-bar"><span>Dự kiến lần ${d.vong || 1}: <b>${ok}</b>/${ppl.length} GV đồng ý${yk ? `, <b class="bad-t">${yk}</b> có ý kiến` : ""}.</span><span class="grow"></span>${han}<button class="mini" id="pcResend">Gửi lại bản đã chỉnh</button>${mail}<button class="primary" id="pcFinal">${icon("checkCircle")} Lưu chính thức</button></div>`;
  return `<div class="pc-bar"><span>GV chưa thấy bảng này. Soạn xong thì đặt hạn góp ý rồi gửi dự kiến.</span><span class="grow"></span>${han}<button class="primary" id="pcSend">Gửi dự kiến cho GV</button><button id="pcFinal" title="Bỏ qua bước góp ý: lưu và khoá luôn, không gửi mail">${icon("checkCircle")} Lưu chính thức luôn</button></div>`;
}

const statusTxt = (s) => (s.other ? `<span class="pill">GV tổ ${esc(TO_CHIP[s.other] || s.other)}</span>` : s.ext ? `<span class="pill">GV ngoài khoa</span>` : s.thieu ? `<span class="pill bad">Thiếu ${fmt(s.thieu)}</span>` : s.hopDong ? `<span class="pill info">Phụ trội 200 · HĐ ${fmt(s.hopDong)}</span>` : s.phuTroi ? `<span class="pill ok">Đủ · phụ trội ${fmt(s.phuTroi)}</span>` : `<span class="pill ok">Đủ</span>`);
const fbTxt = (d, e) => { if (d.state === "soan" || String(e).startsWith("ext:")) return ""; const f = fbCur(d, e);
  if (!f && d.state === "chinhthuc") return "";
  return !f ? `<span class="pill">Chưa phản hồi</span>` : f.ok ? `<span class="pill ok">Đồng ý</span>` : `<span class="pill bad">Có ý kiến</span>${f.note ? `<div class="small pc-note">${esc(f.note)}</div>` : ""}`; };

// Sắp xếp bảng tổng kết: bấm tiêu đề cột; cột tên xếp theo TÊN (chữ cuối), rồi đệm, rồi họ — như sổ điểm
let sortK = "", sortDir = 1;
const nameKey = (n) => String(n || "").trim().split(/\s+/).reverse().join(" ");
const SORTS = { name: null, gd: (s) => (hkF ? s["gd" + hkF] : s.gd), kiem: (s) => s.kiem, thaiSan: (s) => num(s.m.thaiSan), conNho: (s) => num(s.m.conNho), nckh: (s) => num(s.m.nckh), ctk: (s) => num(s.m.ctk), dmGd: (s) => num(s.m.dmGd), U: (s) => s.U, pt: (s) => (s.ext ? 1e9 : s.diff), hd: (s) => s.hopDong };
/** Các dòng cùng học phần + cùng lớp (phân cho 2 dòng, cùng GV hoặc khác GV): key → [dòng]. */
export function dupsOf(rows) {
  const by = {};
  (rows || []).forEach((r) => { if (r.hp && r.lop) (by[norm(r.hp) + "|" + normLop(r.lop)] ||= []).push(r); });
  return Object.fromEntries(Object.entries(by).filter(([, a]) => a.length > 1));
}
const dupKey = (r) => norm(r.hp) + "|" + normLop(r.lop);
/** Dòng của cùng một GV bị nhập lặp (cùng môn + lớp với một dòng phía trên): trả về id các dòng thừa. */
const selfDups = (rows, e) => { const seen = new Set(); return rows.filter((r) => r.gv === e).filter((r) => { const k = dupKey(r); if (seen.has(k)) return true; seen.add(k); return false; }).map((r) => r.id); };

function sumHtml(d, ed) {
  const ppl = peopleOf(d);
  let all = ppl.map((e) => [e, sumOf(d, e)]);
  if (sortK) {
    const f = SORTS[sortK], cmp = (a, b) => (f ? f(a[1]) - f(b[1]) : nameKey(nameOf(a[0])).localeCompare(nameKey(nameOf(b[0])), "vi"));
    all = [...all].sort((a, b) => cmp(a, b) * sortDir || nameKey(nameOf(a[0])).localeCompare(nameKey(nameOf(b[0])), "vi"));
  }
  const n = all.filter(([, s]) => s.rows.length), thieu = all.filter(([, s]) => s.thieu && !s.ext).length;
  const nd = Object.keys(dupsOf(d.rows)).length;
  const head = `<div class="rd-sec"><h3>Bảng tổng kết năm học ${esc(S.cfg.namHoc || "")}</h3><span class="small muted">${n.length} GV có phân công · ${thieu ? `<b class="bad-t">${thieu} GV còn thiếu tiết</b>` : "mọi GV đã đủ định mức"}${nd ? ` · <b class="warn-t">⚠ ${nd} lớp học phần bị phân trùng</b> (xem ở Chi tiết từng GV)` : ""}</span></div>`;
  const dash = `<span class="muted">—</span>`;
  const canE = ed && d.state !== "chinhthuc";
  const ce = (e, k, val) => (canE ? `<input class="pc-cell" type="number" step="any" min="0" inputmode="decimal" data-pcgv="${esc(e)}" data-k="${k}" value="${esc(val ?? "")}" aria-label="${k} của ${esc(nameOf(e))}">` : fmt(val));
  const fbCol = d.state !== "soan";
  const rows = all.map(([e, s], i) => {
    const m = s.m, nm = `<td class="c">${i + 1}</td><td><button class="linkbtn pc-name" data-pcgo="${esc(e)}">${esc(nameOf(e))}</button></td>`;
    const gdCell = `<td class="c pc-tip" data-l="Tổng GD" data-tip="HK I: ${fmt(s.gd1)} tiết · HK II: ${fmt(s.gd2)} tiết${s.gd0 ? ` · chưa rõ HK: ${fmt(s.gd0)}` : ""}"><b>${fmt(hkF ? s["gd" + hkF] : s.gd)}</b></td>`;
    if (s.ext) return `<tr>${nm}${gdCell}${`<td class="c">${dash}</td>`.repeat(9)}<td>${statusTxt(s)}</td>${fbCol ? "<td></td>" : ""}</tr>`;
    const kTip = [num(m.cvhtTiet) ? `CVHT${m.cvht ? " " + m.cvht : ""}: ${fmt(m.cvhtTiet)}` : "", ...knOf(m).map((x) => `${x.ten || "Kiêm nhiệm"}: ${fmt(x.tiet)}`), num(m.khac) ? `${m.khacNote || "Khác"}: ${fmt(m.khac)}` : ""].filter(Boolean).join(" · ");
    const pt = s.thieu ? `<span class="pill bad" title="Còn thiếu ${fmt(s.thieu)} tiết so với định mức năm ${fmt(m.dmNam)}">−${fmt(s.thieu)}</span>` : s.phuTroi ? `<b>${fmt(s.phuTroi)}</b>` : "0";
    return `<tr class="${e === S.me.email ? "pc-me" : ""}">${nm}${gdCell}
      <td class="c${knSum(m) + num(m.khac) ? " pc-tip" : ""}" data-l="Kiêm nhiệm" data-tip="${esc(kTip)}">${ce(e, "cvhtTiet", num(m.cvhtTiet))}${m.cvht ? `<div class="pc-hk">CVHT ${esc(m.cvht)}</div>` : ""}${knOf(m).map((x) => `<div class="pc-hk">+ ${esc(x.ten || "Kiêm nhiệm")} ${fmt(x.tiet)}</div>`).join("")}${num(m.khac) ? `<div class="pc-hk">+ ${esc(m.khacNote || "Khác")} ${fmt(m.khac)}</div>` : ""}</td>
      <td class="c" data-l="Thai sản">${ce(e, "thaiSan", num(m.thaiSan))}</td><td class="c" data-l="Con nhỏ">${ce(e, "conNho", num(m.conNho))}</td>
      <td class="c" data-l="NCKH">${ce(e, "nckh", m.nckh)}</td><td class="c" data-l="Công tác khác">${ce(e, "ctk", m.ctk)}</td><td class="c" data-l="Tiết GD định mức">${ce(e, "dmGd", m.dmGd)}</td>
      <td class="c" data-l="Tổng thực hiện" title="Định mức năm ${fmt(m.dmNam)} = ${fmt(m.dmGd)} + ${fmt(m.nckh)} + ${fmt(m.ctk)}"><b>${fmt(s.U)}</b></td>
      <td class="c" data-l="Phụ trội">${pt}</td><td class="c" data-l="Hợp đồng">${s.hopDong ? `<b>${fmt(s.hopDong)}</b>` : "0"}</td>
      <td data-l="Ghi chú" class="pc-note-c">${noteTxt(d.to, e) || `<span class="muted small">—</span>`}</td>${fbCol ? `<td data-l="Phản hồi">${fbTxt(d, e)}</td>` : ""}</tr>`;
  }).join("");
  const th = (k, l, cls = "") => `<th class="${cls}"><button class="pc-sort ${sortK === k ? "on" : ""}" data-pcsort="${k}" title="Bấm để sắp xếp">${l}<span aria-hidden="true">${sortK === k ? (sortDir > 0 ? " ▲" : " ▼") : " ↕"}</span></button></th>`;
  return head + `<div class="card flush"><div class="tbl-wrap"><table class="list pc-sum"><thead><tr><th>TT</th>${th("name", "Giảng viên", "l")}${th("gd", hkF ? `GD ${HKL[hkF]}` : "Tổng GD")}${th("kiem", "Kiêm nhiệm<br>(CVHT)")}${th("thaiSan", "Thai sản")}${th("conNho", "Con nhỏ")}${th("nckh", "NCKH")}${th("ctk", "Công tác<br>khác")}${th("dmGd", "Tiết GD<br>định mức")}${th("U", "Tổng<br>thực hiện")}${th("pt", "Phụ trội")}${th("hd", "Hợp đồng")}<th class="l">Ghi chú<br><span class="small muted">(thời gian HK)</span></th>${fbCol ? "<th>Phản hồi</th>" : ""}</tr></thead><tbody>${rows}</tbody></table></div></div>
    <p class="small muted">Tổng thực hiện = Tổng GD + kiêm nhiệm + thai sản + con nhỏ + NCKH + công tác khác. Phụ trội = tổng thực hiện − định mức năm (định mức năm = tiết GD định mức + NCKH + công tác khác), tối đa 200; vượt nữa tính hợp đồng; số đỏ là còn thiếu. Rê chuột vào Tổng GD để xem HK I, HK II.${canE ? " Ô có khung gõ sửa trực tiếp (rời ô là lưu); CVHT, chức vụ sửa ở Chi tiết từng GV." : ""} Bấm tiêu đề cột để sắp xếp; cột Giảng viên xếp theo tên.</p>`;
}
/** Ghi chú của GV: thời gian thực hiện HK I, HK II (GV tự điền ở tab Của tôi). */
const noteOf = (to, e) => (S.pcgdNote || []).find((x) => Number(x.to) === Number(to) && x.email === e);
const dm2 = (iso) => (iso ? iso.split("-").reverse().slice(0, 2).join("/") + "/" + iso.slice(2, 4) : "…");
/** Ngày dạy từng môn do GV tự ghi: pcgdNote.rows = { [id dòng]: { tu, den } } */
const dateOf = (to, e, id) => ((noteOf(to, e) || {}).rows || {})[id] || {};
function noteTxt(to, e) {
  const n = noteOf(to, e); if (!n) return "";
  const d = docOf(to), rs = (d.rows || []).filter((r) => r.gv === e);
  // Mỗi HK: ngày bắt đầu sớm nhất – ngày kết thúc muộn nhất trong các môn đã ghi
  const hk = (h, l) => { const ds = rs.filter((r) => Number(r.hk) === h).map((r) => dateOf(to, e, r.id)).filter((x) => x.tu || x.den);
    if (!ds.length) return ""; const tu = ds.map((x) => x.tu).filter(Boolean).sort()[0], den = ds.map((x) => x.den).filter(Boolean).sort().pop();
    return `<div>${l}: ${dm2(tu)} – ${dm2(den)}</div>`; };
  return `<div class="small">${hk(1, "HK I")}${hk(2, "HK II")}${n.note ? `<div class="muted">${esc(n.note)}</div>` : ""}</div>`;
}

/** Thẻ một GV giống sheet "Kê khai giờ GV" trong Excel: khung kẻ ô, hàng tiêu đề 2 tầng, dòng CVHT / NCKH / công tác khác, dòng TỔNG CỘNG.
 *  Tổ trưởng: các ô là ô nhập (gõ thẳng như Excel). Dòng trùng học phần + lớp tô vàng và ghi trùng với ai. */
function gvCard(d, e, ed, own = false) {
  const s = sumOf(d, e), m = s.m, rs = sortRows(s.rows.filter((r) => !hkF || Number(r.hk) === hkF));
  const dups = dupsOf(d.rows);
  const cell = (r, k, t = "text") => `<input class="xl-in ${t === "number" ? "xl-num" : ""}" type="${t}" ${t === "number" ? 'step="any" min="0" inputmode="decimal"' : ""} data-pcrow="${esc(r.id)}" data-k="${k}" value="${esc(r[k] || r[k] === 0 && t !== "number" ? r[k] : r[k] || "")}" ${k === "lop" ? 'list="pcLopList"' : ""} aria-label="${k}">`;
  const hkS = (r) => `<select class="xl-in" data-pcrow="${esc(r.id)}" data-k="hk" aria-label="Học kỳ">${[[0, "?"], [1, "HK I"], [2, "HK II"]].map(([v, l]) => `<option value="${v}" ${Number(r.hk) === v ? "selected" : ""}>${l}</option>`).join("")}</select>`;
  const hs = (x) => (x ? String(x).replace(".", ",") : "");
  const v = (x) => (Number(x) ? fmt(x) : "");
  // Ngày bắt đầu – kết thúc từng môn: GV tự ghi ở thẻ của mình (sau khi tổ gửi phân công), người khác chỉ xem
  const canDate = own && d.state !== "soan";
  const dateCell = (r) => { const x = dateOf(d.to, e, r.id), txt = x.tu || x.den ? `${dm2(x.tu).slice(0, 5)} – ${dm2(x.den).slice(0, 5)}` : "";
    if (!canDate) return txt ? `<div class="pc-hk" title="${dm2(x.tu)} – ${dm2(x.den)}">${txt}</div>` : "";
    const btn = `<button class="xl-cal ${txt ? "has" : ""}" data-pccal="${esc(r.id)}" title="${txt ? `Dạy ${dm2(x.tu)} – ${dm2(x.den)} (bấm để sửa)` : "Ghi ngày bắt đầu – kết thúc"}" aria-label="Ngày dạy ${esc(r.hp)} ${esc(r.lop)}">${icon("calendar")}${txt ? `<span>${txt}</span>` : ""}</button>`;
    return btn + (dateOpen === r.id ? `<div class="xl-date"><label>Từ<input type="date" data-pcdate="${esc(r.id)}" data-k="tu" value="${esc(x.tu || "")}"></label><label>Đến<input type="date" data-pcdate="${esc(r.id)}" data-k="den" value="${esc(x.den || "")}"></label></div>` : ""); };
  // Bảng (máy tính): 2 cột con Từ ngày / Đến ngày; GV chủ thẻ gõ trực tiếp, người khác chỉ xem
  const dCell = (r, k) => { const v = dateOf(d.to, e, r.id)[k] || "";
    return canDate ? `<input class="xl-dt" type="date" data-pcdate="${esc(r.id)}" data-k="${k}" value="${esc(v)}" aria-label="${k === "tu" ? "Từ ngày" : "Đến ngày"} ${esc(r.hp)} ${esc(r.lop)}">` : v ? dmy(v) : ""; };
  const row = (r, i) => { const edR = ed && !r.xTo;
    const c = coefOf(r), dk = dups[dupKey(r)], others = dk ? dk.filter((x) => x.id !== r.id) : [];
    const dupNote = others.length ? `<div class="xl-dup">⚠ Trùng ${others.map((x) => x.gv === r.gv ? "chính dòng khác của GV này" : esc(nameOf(x.gv))).join(", ")}</div>` : "";
    return `<tr class="${others.length ? "dup" : ""}"><td class="xl-n">${i + 1}</td>
      <td class="l">${edR ? cell(r, "hp") : `<b>${esc(r.hp)}</b>`}${r.xTo ? `<div class="pc-hk">Tổ ${esc(TO_CHIP[r.xTo] || r.xTo)} giao${r.xSoan ? " (đang soạn)" : ""}</div>` : ""}${dupNote}</td><td>${edR ? cell(r, "lop") : esc(r.lop)}</td><td>${edR ? cell(r, "siSo", "number") + (r.siSo0 != null ? `<div class="pc-hk" title="Tổ nhập ${esc(r.siSo0)}, GV sửa thành ${esc(r.siSo)}">GV sửa</div>` : "") : canDate ? `<input class="xl-in xl-num" type="number" min="0" step="1" inputmode="numeric" data-pcsiso="${esc(r.id)}" value="${esc(r.siSo || "")}" title="Sửa sĩ số thực tế, hệ số lớp đông tự tính lại" aria-label="Sĩ số ${esc(r.hp)} ${esc(r.lop)}">` : esc(r.siSo || "")}</td>
      <td>${edR ? cell(r, "lt", "number") : v(r.lt)}</td><td>${edR ? cell(r, "th", "number") : v(r.th)}</td><td>${edR ? cell(r, "bt", "number") : v(r.bt)}</td>
      <td class="xl-f">${hs(c.lt)}</td><td class="xl-f">${hs(c.th)}</td><td class="xl-f">${hs(c.bt)}</td><td class="xl-f"><b>${fmt(tietOf(r))}</b></td><td></td><td></td><td></td>
      <td class="xl-hk">${edR ? hkS(r) : Number(r.hk) ? HKL[r.hk] : `<span class="warn-t">?</span>`}</td><td class="xl-d">${dCell(r, "tu")}</td><td class="xl-d">${dCell(r, "den")}</td>${ed ? (edR ? `<td><button class="linkbtn bad-t" data-pcdel="${esc(r.id)}" aria-label="Xoá dòng">Xoá</button></td>` : "<td></td>") : ""}</tr>`;
  };
  const gi = (k, t = "number") => `<input class="xl-in ${t === "number" ? "xl-num" : ""}" type="${t}" ${t === "number" ? 'step="any" min="0" inputmode="decimal"' : ""} data-pcgv="${esc(e)}" data-k="${k}" value="${esc(m[k] || "")}" aria-label="${k}">`;
  // Dòng nhiệm vụ khác: [nhãn, ô lớp/ghi chú, cột (mg|nckh|ctk), khoá số tiết]
  const extra = [["CVHT", "cvht", "mg", "cvhtTiet"], ["Thai sản", "", "mg", "thaiSan"], ["Con nhỏ", "", "mg", "conNho"], ["Khác", "khacNote", "mg", "khac"], ["NCKH", "", "nckh", "nckh"], ["Công tác khác", "", "ctk", "ctk"]]
    .filter(([, , , k]) => ed || num(m[k]) || k === "nckh" || k === "ctk");
  const nCourse = rs.length, kns = knOf(m);
  let no = nCourse;
  const exRow = ([l, lk, col, k]) => {
    const val = ed ? gi(k) : v(m[k]);
    const lop = lk ? (ed ? gi(lk, "text") : esc(m[lk] || "")) : "";
    return `<tr class="xl-x"><td class="xl-n">${++no}</td><td class="l"><b>${l}</b></td><td ${lk === "khacNote" ? 'colspan="9" class="l"' : ""}>${lop}</td>${lk === "khacNote" ? "" : "<td></td>".repeat(8)}
      <td>${col === "mg" ? val : ""}</td><td>${col === "nckh" ? val : ""}</td><td>${col === "ctk" ? val : ""}</td><td></td><td></td><td></td><td></td><td></td>${ed ? "<td></td>" : ""}</tr>`;
  };
  // Mỗi việc kiêm nhiệm / chức vụ một dòng (tên việc + số tiết miễn giảm), đặt ngay sau CVHT
  const knRow = (x, j) => `<tr class="xl-x"><td class="xl-n">${++no}</td><td class="l" colspan="10">${ed ? `<input class="xl-in" type="text" data-pcgv="${esc(e)}" data-pckn="${j}" data-k="ten" value="${esc(x.ten || "")}" placeholder="Tên việc, vd: Trưởng ban Nhân dân" aria-label="Tên việc kiêm nhiệm">` : `<b>${esc(x.ten || "Kiêm nhiệm")}</b>`}</td>
      <td>${ed ? `<input class="xl-in xl-num" type="number" step="any" min="0" inputmode="decimal" data-pcgv="${esc(e)}" data-pckn="${j}" data-k="tiet" value="${esc(x.tiet || "")}" aria-label="Số tiết kiêm nhiệm">` : v(x.tiet)}</td><td></td><td></td><td></td>${ed ? `<td><button class="linkbtn bad-t" data-pckndel="${j}" data-pcgv="${esc(e)}" aria-label="Xoá việc kiêm nhiệm">Xoá</button></td>` : ""}</tr>`;
  // Một hàng nút thêm nhiệm vụ: môn dạy (form mở ngay dưới các môn) hoặc kiêm nhiệm / chức vụ
  const knAdd = ed ? `<tr class="xl-x"><td></td><td class="l" colspan="17"><div class="pc-addbtns">${adding === e ? "" : `<button class="mini" data-pcadd="${esc(e)}">+ Thêm môn dạy</button>`}${s.ext ? "" : `<button class="mini" data-pcknadd="${esc(e)}">+ Thêm kiêm nhiệm / chức vụ</button>`}</div></td></tr>` : "";
  const cv = extra.filter((x) => x[3] === "cvhtTiet"), rest = extra.filter((x) => x[3] !== "cvhtTiet");
  const exRows = s.ext ? knAdd : cv.map(exRow).join("") + kns.map(knRow).join("") + knAdd + rest.map(exRow).join("");
  const kq = s.ext ? "GV khoa khác: chỉ ghi môn dạy, không tính định mức ở đây." : s.thieu ? `<b class="bad-t">Còn thiếu ${fmt(s.thieu)} tiết</b>` : s.hopDong ? `Phụ trội <b>200</b> · Hợp đồng <b>${fmt(s.hopDong)}</b>` : s.phuTroi ? `<b class="ok-t">Đủ</b> · Phụ trội <b>${fmt(s.phuTroi)}</b>` : `<b class="ok-t">Đủ định mức</b>`;
  const total = `<tr class="xl-tot"><td colspan="10" class="c">TỔNG CỘNG${hkF ? ` (cả năm)` : ""}</td><td><b>${fmt(s.gd)}</b></td><td>${s.ext ? "" : fmt(s.mien)}</td><td>${s.ext ? "" : fmt(m.nckh)}</td><td>${s.ext ? "" : fmt(m.ctk)}</td><td colspan="${ed ? 4 : 3}"></td></tr>`;
  const foot = s.ext ? `<div class="xl-foot muted">${kq}</div>` : `<div class="xl-foot"><span>Tổng số tiết: <b>${fmt(s.U)}</b></span>
      <span>Định mức giảng dạy: ${ed ? gi("dmGd") : `<b>${fmt(m.dmGd)}</b>`}</span><span>Định mức năm: <b>${fmt(m.dmNam)}</b> <span class="small muted">(= ${fmt(m.dmGd)} + NCKH ${fmt(m.nckh)} + CT khác ${fmt(m.ctk)})</span></span><span>${kq}</span>
      ${s.gdThieu && s.rows.length ? `<span class="warn-t">Giảng dạy ${fmt(s.gd)} chưa đủ định mức giảng dạy ${fmt(m.dmGd)}</span>` : ""}</div>`;
  // Thêm môn dạy cho riêng GV này: nút / form ngay dưới dòng môn cuối của bảng
  const addTr = ed && adding === e ? `<tr class="xl-x pc-addtr"><td></td><td class="l" colspan="17">${addRowHtml(e)}</td></tr>` : "";
  // Điện thoại (chỉ xem): mỗi môn một thẻ nhỏ thay cho bảng rộng
  const tiets = (r) => [r.lt ? `${r.lt} LT` : "", r.th ? `${r.th} TH` : "", r.bt ? `${r.bt} BT` : ""].filter(Boolean).join(" · ");
  const hsTxt = (r) => { const c = coefOf(r); return [c.lt && c.lt !== 1 ? `LT ×${hs(c.lt)}` : "", c.th && c.th !== 1 ? `TH ×${hs(c.th)}` : "", c.bt && c.bt !== 1 ? `BT ×${hs(c.bt)}` : ""].filter(Boolean).join(", "); };
  const mob = ed ? "" : `<div class="xl-mob">${rs.map((r, i) => { const dk = dups[dupKey(r)], others = dk ? dk.filter((x) => x.id !== r.id) : [];
      return `<div class="xm ${others.length ? "dup" : ""}"><div class="xm-top"><span class="xm-n">${i + 1}</span><b class="xm-hp">${esc(r.hp)}</b><span class="xm-t">${fmt(tietOf(r))}<small> tiết</small></span></div>
        <div class="xm-sub">${esc(r.lop)}${r.siSo ? ` · ${esc(r.siSo)} SV` : ""} · ${Number(r.hk) ? HKL[r.hk] : `<span class="warn-t">chưa rõ HK</span>`}</div>${dateCell(r)}
        <div class="xm-sub muted">${tiets(r)}${hsTxt(r) ? ` · hệ số ${hsTxt(r)}` : ""}</div>${others.length ? `<div class="xl-dup">⚠ Trùng ${others.map((x) => esc(nameOf(x.gv))).join(", ")}</div>` : ""}</div>`; }).join("") || `<div class="xm muted">Chưa có môn${hkF ? ` trong ${HKL[hkF]}` : ""}.</div>`}
    ${s.ext ? "" : `<div class="xm xm-x">${extra.map(([l, lk, , k]) => `<div><span>${l}${lk && m[lk] ? ` <span class="muted">(${esc(m[lk])})</span>` : ""}</span><b>${v(m[k]) || "0"}</b></div>`).join("")}${kns.map((x) => `<div><span>${esc(x.ten || "Kiêm nhiệm")}</span><b>${v(x.tiet) || "0"}</b></div>`).join("")}</div>`}
    <div class="xm xm-tot"><div><span>Giảng dạy${hkF ? " (cả năm)" : ""}</span><b>${fmt(s.gd)}</b></div>${s.ext ? "" : `<div><span>Miễn giảm</span><b>${fmt(s.mien)}</b></div><div><span>NCKH + CT khác</span><b>${fmt(num(m.nckh) + num(m.ctk))}</b></div><div class="xm-big"><span>Tổng số tiết</span><b>${fmt(s.U)}</b></div>`}</div></div>`;
  return `<section class="card flush pc-gv ${e === S.me.email ? "pc-me" : ""}" id="pc-${esc(keyOf(e))}">
    <div class="xl-head"><div><div class="xl-t">Họ và tên GV: <b>${esc(nameOf(e).toUpperCase())}</b></div>
      <div class="small muted">${m.hocVi ? `Học vị: ${esc(m.hocVi)} · ` : ""}${m.chucDanh ? `Chức danh: ${esc(m.chucDanh)} · ` : ""}${s.rows.length} lớp học phần${hkF ? ` · đang lọc ${HKL[hkF]}` : ""}</div></div>
      <span class="grow"></span>${ed && selfDups(d.rows || [], e).length ? `<button class="mini bad-t" data-pcdedup="${esc(e)}">Xoá ${selfDups(d.rows || [], e).length} dòng nhập lặp</button>` : ""}${s.rows.length || s.U ? statusTxt(s) : ""}${fbTxt(d, e)}</div>
    ${mob}<div class="tbl-wrap ${ed ? "" : "xl-desk"}"><table class="xl"><thead>
      <tr><th rowspan="2">STT</th><th rowspan="2" class="l w-hp">Nhiệm vụ được giao<br><span>(giảng dạy, chức vụ, công tác khác)</span></th><th rowspan="2" class="w-lop">Lớp</th><th rowspan="2">Sĩ số</th><th colspan="3">Số tiết</th><th colspan="3">Hệ số lớp đông</th><th colspan="4">Số tiết thực hiện</th><th colspan="3">Thời gian thực hiện</th>${ed ? '<th rowspan="2"></th>' : ""}</tr>
      <tr><th>LT</th><th>TH</th><th>BT</th><th>LT</th><th>TH</th><th>BT</th><th>Giảng dạy</th><th>Miễn giảm</th><th>NCKH</th><th>CT khác</th><th>Học kỳ</th><th class="w-d">Từ ngày</th><th class="w-d">Đến ngày</th></tr></thead>
      <tbody>${rs.map(row).join("") || `<tr><td class="xl-n">·</td><td colspan="${ed ? 17 : 16}" class="l muted">Chưa có môn${hkF ? ` trong ${HKL[hkF]}` : ""}.</td></tr>`}${addTr}${exRows}${total}</tbody></table></div>
    ${foot}</section>`;
}

/** Thứ tự môn trong bảng GV: theo học kỳ; cùng học kỳ thì các lớp của một môn đứng liền nhau (môn giữ thứ tự xuất hiện đầu tiên), lớp A trên B. */
function sortRows(list) {
  const first = new Map();
  list.forEach((r, i) => { const k = `${Number(r.hk) || 9}|${norm(r.hp)}`; if (!first.has(k)) first.set(k, i); });
  const key = (r) => first.get(`${Number(r.hk) || 9}|${norm(r.hp)}`);
  return list.slice().sort((a, b) => (Number(a.hk) || 9) - (Number(b.hk) || 9) || key(a) - key(b) || String(a.lop).localeCompare(String(b.lop), "vi", { numeric: true }));
}

function addRowHtml(e) {
  const v = (k) => esc(draft[k] ?? "");
  const hps = ctOf(lopKey(draft.lop || ""));
  return `<div class="pc-add"><b>Thêm môn cho ${esc(nameOf(e))}</b>
    <div class="pc-add-g"><label>Lớp<input class="field" type="text" id="pcA_lop" list="pcLopList" value="${v("lop")}" placeholder="DH15STA-A"></label>
    <label>Học phần<input class="field" type="text" id="pcA_hp" list="pcHpList" value="${v("hp")}" placeholder="${hps.length ? "Chọn trong chương trình đào tạo" : "Tên học phần"}"></label>
    <label>Sĩ số<input class="field w4" type="number" min="0" id="pcA_siSo" value="${v("siSo")}"></label>
    <label>LT<input class="field w4" type="number" min="0" id="pcA_lt" value="${v("lt")}"></label><label>TH<input class="field w4" type="number" min="0" id="pcA_th" value="${v("th")}"></label><label>BT<input class="field w4" type="number" min="0" id="pcA_bt" value="${v("bt")}"></label>
    <label>Học kỳ<select class="field" id="pcA_hk">${[[1, "HK I"], [2, "HK II"]].map(([h, l]) => `<option value="${h}" ${Number(draft.hk || hkF || 1) === h ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
    <datalist id="pcHpList">${hps.map((x) => `<option value="${esc(x.ten)}">${x.lt || 0} LT · ${x.th || 0} TH${x.hk ? ` · HK${x.hk} CTĐT` : ""}</option>`).join("")}</datalist>
    <div class="row"><button class="primary" id="pcA_save">Lưu môn</button><button class="mini" id="pcA_cancel">Đóng</button><span class="small muted">Lưu xong vẫn giữ lớp và học kỳ để thêm tiếp.</span></div></div>`;
}

function mineHtml(d) {
  const e = S.me.email, s = sumOf(d, e), f = fbCur(d, e);
  let fb = "";
  if (d.state === "dukien") fb = `<div class="card pc-fb"><div><b>Góp ý phân công</b>${d.han ? ` · hạn <b>${dmy(d.han)}</b>` : ""}</div>
    ${f ? `<p>Bạn đã ${f.ok ? `<b class="ok-t">đồng ý</b>` : `<b class="bad-t">gửi ý kiến</b>: ${esc(f.note || "")}`}. Có thể đổi lại trước hạn.</p>` : `<p>Xem phần của bạn bên dưới rồi chọn:</p>`}
    <div class="row"><button class="primary" id="pcOk">${icon("checkCircle")} Đồng ý</button><button id="pcNo">Có ý kiến</button></div>
    ${fbOpen ? `<textarea class="field" id="pcNote" rows="3" maxlength="1000" placeholder="VD: Xin đổi lớp DH15STA-B sang HK II; đã trao đổi với cô Hà dạy thay.">${esc(f && !f.ok ? f.note || "" : "")}</textarea><div class="row"><button class="primary" id="pcNoSend">Gửi ý kiến</button></div>` : ""}</div>`;
  const kpi = s.ext ? "" : `<div class="rd-kpis pc-kpis"><div class="rd-kpi"><span>Tổng số tiết</span><b>${fmt(s.U)}</b></div><div class="rd-kpi"><span>Định mức năm</span><b>${fmt(s.m.dmNam)}</b></div>
    <div class="rd-kpi ${s.thieu ? "warn" : "ok"}"><span>${s.thieu ? "Còn thiếu" : s.diff > 0 ? "Vượt định mức" : "Đã đủ định mức"}</span><b>${s.thieu ? fmt(s.thieu) : s.diff > 0 ? fmt(s.diff) : icon("checkCircle")}</b></div></div>`;
  return kpi + fb + gvCard(d, e, false, true);
}

// ---------------------------------------------------------------- Nhập file Excel kê khai (mỗi GV một sheet)
// ---------------------------------------------------------------- Dán nhanh từ Excel / Word: mỗi dòng một môn, một dòng được nhiều lớp
const PASTE_FMT = "Giảng viên | Học phần | Lớp | Sĩ số | LT | TH | BT | Học kỳ";
function pasteHtml(to) {
  const P = pastePrev;
  const prev = !P ? "" : `<div class="tbl-wrap"><table class="list rd-prev"><thead><tr><th>Dòng</th><th class="l">Giảng viên</th><th class="l">Học phần</th><th>Lớp</th><th>Sĩ số</th><th>LT</th><th>TH</th><th>BT</th><th>HK</th><th>Tiết QĐ</th><th class="l">Ghi chú</th></tr></thead><tbody>
    ${P.map((x) => `<tr class="${x.err ? "bad" : ""}"><td class="c">${x.line}</td><td>${x.gv ? esc(nameOf(x.gv)) : esc(x.gvName || "")}</td><td>${esc(x.hp || "")}</td><td class="c">${esc(x.lop || "")}</td><td class="c">${x.siSo || ""}</td><td class="c">${x.lt || ""}</td><td class="c">${x.th || ""}</td><td class="c">${x.bt || ""}</td><td class="c">${Number(x.hk) ? HKL[x.hk] : `<span class="warn-t">?</span>`}</td><td class="c"><b>${x.err ? "" : fmt(tietOf(x))}</b></td>
      <td class="small" style="white-space:normal">${x.err ? `<b class="bad-t">${esc(x.err)}</b>` : x.note.map(esc).join("; ")}</td></tr>`).join("")}</tbody></table></div>`;
  const ok = (P || []).filter((x) => !x.err && !x.dup).length, bad = (P || []).filter((x) => x.err).length;
  return `<section class="card rd-add"><div class="rd-add-h"><h3>Dán nhanh phân công</h3><button class="mini" data-pcpanel="">Đóng</button></div>
    <p class="rd-fmt">Chép các cột từ Excel rồi dán vào ô dưới, mỗi dòng một môn: <b>${PASTE_FMT}</b>.</p>
    <ul class="small muted" style="margin:0 0 10px;padding-left:20px;line-height:1.7">
      <li>Một dòng nhiều lớp: <b>DH15STA-A, B, C</b> → 3 lớp (cùng sĩ số; sĩ số khác nhau thì ghi <b>45, 41, 40</b>).</li>
      <li>Bỏ trống tên GV = cùng GV dòng trên. Tên ngắn được: <b>Tú</b>, <b>T.Tú</b>, <b>Lan Anh</b>.</li>
      <li>Bỏ trống LT/TH/BT: lấy theo chương trình đào tạo của khoá. Học kỳ ghi <b>1</b>, <b>2</b>, <b>HK1</b>, <b>HKII</b>${hkF ? `; bỏ trống = ${HKL[hkF]} (đang lọc)` : ""}.</li>
      <li>Môn đã có (cùng GV, môn, lớp) thì bỏ qua, không thêm trùng.</li></ul>
    <textarea class="field" id="pcPaste" rows="8" placeholder="Dán dữ liệu vào đây. Ví dụ:&#10;Dương Thanh Tú | Nói 5 | DH14NNA-A, B | 51, 50 | 30 | | | 1&#10; | Viết 3 | DH15NNA-A, B, C | 45 | 30 | | | HK1&#10;Lê Ngọc Diệp | Nghe 3 | DH15STA-A | 36 | | | | 1">${esc(pasteText)}</textarea>
    <div class="row" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px"><button class="primary" id="pcPasteParse">Đọc thử</button>${P ? `${ok ? `<button class="primary" id="pcPasteSave">Thêm ${ok} lớp học phần vào ${esc(TO_CHIP[to])}</button>` : ""}<span class="small">${ok} dòng hợp lệ${bad ? `, <b class="bad-t">${bad} dòng lỗi</b> (sửa rồi bấm Đọc thử lại; dòng lỗi không được thêm)` : ""}</span>` : ""}</div>
    ${prev}</section>`;
}
/** Tên GV gõ tắt → email: ưu tiên GV trong tổ; "T.Tú", "Cô Hà" bỏ danh xưng; khớp đúng họ tên hoặc phần cuối của tên. */
function gvByName(raw, to) {
  const k = norm(String(raw).replace(/^\s*(thầy|thay|cô|co|t\.|c\.|ts\.?|ths\.?)\s*/i, ""));
  if (!k) return { err: "Thiếu tên giảng viên" };
  const pools = [S.roster.filter((r) => Number(r.to) === Number(to)), S.roster];
  for (const pool of pools) {
    const ex = pool.filter((r) => norm(r.name) === k);
    if (ex.length === 1) return { gv: ex[0].email };
    const end = pool.filter((r) => norm(r.name).endsWith(" " + k));
    if (end.length === 1) return { gv: end[0].email };
    if (end.length > 1) return { err: `"${raw}" trùng ${end.map((r) => r.name).join(", ")}: ghi đủ họ tên` };
  }
  if (k.split(" ").length >= 2) return { gv: "ext:" + String(raw).trim().replace(/\s+/g, " "), note: "GV ngoài khoa (không có trong danh sách)" };
  return { err: `Không thấy GV "${raw}": ghi đủ họ tên` };
}
/** "DH15STA-A, B, C" → 3 lớp; "DH13STA-AB" giữ nguyên (lớp ghép). */
function expandLop(s) {
  const out = [];
  String(s || "").split(/\s*[,;+]\s*|\s+và\s+/).map((x) => x.trim()).filter(Boolean).forEach((x) => {
    const prev = out[out.length - 1], m = prev && prev.match(/^(DH\d{2}[A-Z]{3}-)/);
    out.push(m && /^([A-H]{1,2}|N\d)$/i.test(x) ? m[1] + x.toUpperCase() : normLop(x));
  });
  return out;
}
export function parsePaste(text, to, existing = [], hkDefault = 0) {
  const out = []; let lastGv = "";
  String(text || "").split(/\r?\n/).forEach((l, i) => {
    if (!l.trim()) return;
    const c = (l.includes("|") ? l.split("|") : l.split("\t")).map((x) => x.trim());
    if (/^(giang vien|ten gv|ho (va )?ten|gv)$/.test(norm(c[0])) && /hoc phan|mon/.test(norm(c[1]))) return;   // dòng tiêu đề
    const [gvN, hpRaw, lopRaw, ssRaw, ltR, thR, btR, hkR] = c;
    const gvName = gvN || lastGv; if (gvN) lastGv = gvN;
    const hp = String(hpRaw || "").replace(/[·]/g, "").replace(/\s+/g, " ").trim();
    const base = { line: i + 1, gvName, hp, note: [] };
    const g = gvByName(gvName, to);
    if (g.err) { out.push({ ...base, err: g.err }); return; }
    if (g.note) base.note.push(g.note);
    if (!hp) { out.push({ ...base, gv: g.gv, err: "Thiếu tên học phần" }); return; }
    const lops = expandLop(lopRaw);
    if (!lops.length) { out.push({ ...base, gv: g.gv, err: "Thiếu lớp" }); return; }
    const ss = String(ssRaw || "").split(/\s*[,;+]\s*/).map(num);
    const hk = hkOf(hkR) || (/^[12]$/.test(String(hkR || "").trim()) ? Number(hkR) : 0) || hkDefault;
    lops.forEach((lop, j) => {
      const r = { ...base, note: [...base.note], id: newId(), gv: g.gv, lop, siSo: ss.length > 1 ? ss[j] || 0 : ss[0] || 0, lt: num(ltR), th: num(thR), bt: num(btR), hk };
      if (ss.length > 1 && ss.length !== lops.length) r.note.push(`có ${lops.length} lớp nhưng ${ss.length} sĩ số`);
      if (!(r.lt || r.th || r.bt)) {
        const ct = ctOf(lopKey(lop)).find((x) => norm(x.ten) === norm(hp));
        if (ct) { r.lt = ct.lt || 0; r.th = ct.th || 0; r.bt = ct.bt || 0; r.note.push("số tiết lấy theo CTĐT"); }
        else { out.push({ ...r, err: "Thiếu số tiết LT/TH/BT (CTĐT chưa có môn này)" }); return; }
      }
      if (!r.siSo) r.note.push("chưa có sĩ số");
      if (!r.hk) r.note.push("chưa có học kỳ");
      if (!/^DH\d{2}[A-Z]{3}-/.test(lop)) r.note.push("lớp không theo dạng DH15STA-A");
      const same = (x) => x.gv === r.gv && norm(x.hp) === norm(hp) && normLop(x.lop) === lop;
      if (existing.some(same) || out.some((x) => !x.err && same(x))) { r.dup = true; r.note.unshift("đã có, bỏ qua"); }
      out.push(r);
    });
  });
  return out;
}

function impHtml(to) {
  return `<section class="card rd-add"><div class="rd-add-h"><h3>Nhập từ file Excel kê khai giờ</h3><button class="mini" data-pcpanel="">Đóng</button></div>
    <p class="small muted">Chọn file Excel theo mẫu "Kê khai giờ GV" (mỗi GV một sheet). App đọc môn, lớp, sĩ số, số tiết, học kỳ, định mức, CVHT, NCKH, công tác khác, rồi cho xem trước. Bấm <b>Lưu</b> thì thay phần phân công của những GV có trong file (GV khác giữ nguyên).</p>
    <input type="file" id="pcFile" accept=".xlsx"><div id="pcImpPrev">${imp ? impPrevHtml(to) : ""}</div></section>`;
}
async function readXlsx(file) {
  const ExcelJS = await loadExcelJS(), wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const val = (c) => { const v = c.value; return v && typeof v === "object" ? (v.result ?? v.text ?? (v.richText ? v.richText.map((x) => x.text).join("") : "")) : v; };
  const out = [];
  wb.eachSheet((ws) => {
    if (ws.state && ws.state !== "visible") return;
    let name = "", hocVi = "", chucDanh = "", start = 0;
    for (let r = 1; r <= Math.min(ws.rowCount, 15); r++) for (let c = 1; c <= 27; c++) {
      const t = String(val(ws.getCell(r, c)) ?? "");
      if (/^họ và tên gv/i.test(t)) name = t.split(":").slice(1).join(":").trim();
      if (/^học vị/i.test(t)) hocVi = t.split(":").slice(1).join(":").trim();
      if (/^chức danh/i.test(t)) chucDanh = t.split(":").slice(1).join(":").trim();
      if (c === 1 && Number(val(ws.getCell(r, 1))) === 1 && Number(val(ws.getCell(r, 2))) === 2) start = r + 1;
    }
    if (!name || /^\.+$/.test(name) || !start) return;
    const g = { sheet: ws.name, name, hocVi, chucDanh, rows: [], dm: { ...DM0, hocVi, chucDanh, nckh: 0, ctk: 0 }, warn: [], fileTiet: 0 };
    for (let r = start; r <= ws.rowCount; r++) {
      const A = String(val(ws.getCell(r, 1)) ?? ""), B = String(val(ws.getCell(r, 2)) ?? "").replace(/[·]/g, "").replace(/\s+/g, " ").trim();
      const cell = (c) => val(ws.getCell(r, c)), n = (c) => num(cell(c));
      if (/^tổng/i.test(A.trim())) { g.dm.dmGd = n(22) || 200; g.dm.dmNam = n(23) || 587; if (!g.dm.nckh) g.dm.nckh = n(19); if (!g.dm.ctk) g.dm.ctk = n(20); break; }
      if (!B) continue;
      if (/^cvht/i.test(B)) { g.dm.cvht = normLop(cell(3) || ""); g.dm.cvhtTiet = n(15) || 40.5; continue; }
      if (/^nckh/i.test(B)) { g.dm.nckh = n(19); continue; }
      if (/công tác khác/i.test(B)) { g.dm.ctk = n(20); continue; }
      if (n(15)) (g.dm.kn ||= []).push({ ten: B, tiet: n(15) }); g.dm.thaiSan += n(16); g.dm.conNho += n(17); g.dm.khac += n(18);
      if (!(n(6) || n(7) || n(8))) { if (n(18)) g.dm.khacNote = [g.dm.khacNote, B].filter(Boolean).join("; "); continue; }
      const row = { id: newId(), hp: B, lop: normLop(cell(3) || ""), siSo: n(5), lt: n(6), th: n(7), bt: n(8), hk: hkOf(cell(26)) };
      g.fileTiet += n(12);
      if (!row.hk) g.warn.push(`${row.hp} ${row.lop}: chưa ghi học kỳ ("${cell(26) ?? ""}")`);
      if (row.lop && !/^DH\d{2}[A-Z]{3}-/.test(row.lop)) g.warn.push(`${row.hp}: lớp "${row.lop}" không theo dạng DH15STA-A (vẫn lưu được)`);
      g.rows.push(row);
    }
    out.push(g);
  });
  // Cùng một lớp mà sĩ số khác nhau ở các sheet: chỉ báo, vì mỗi môn có thể có số SV khác (học lại, chọn học phần khác)
  const by = {}; out.forEach((g) => g.rows.forEach((r) => { if (/^DH\d{2}[A-Z]{3}-/.test(r.lop)) (by[r.lop] ||= []).push([r.siSo, g, r]); }));
  out.cross = Object.entries(by).filter(([, a]) => new Set(a.map((x) => x[0])).size > 1)
    .map(([lop, a]) => `${lop}: ${[...new Set(a.map((x) => x[0]))].map((n) => `${n} SV (${[...new Set(a.filter((x) => x[0] === n).map((x) => x[1].name.split(" ").pop() + " – " + x[2].hp))].join(", ")})`).join(" · ")}`);
  return out;
}
function matchGv(name) {
  const k = norm(name), hit = S.roster.filter((r) => norm(r.name) === k);
  return hit.length === 1 ? hit[0].email : "ext:" + String(name).toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
}
function impPrevHtml(to) {
  if (imp.err) return `<p class="bad-t">${esc(imp.err)}</p>`;
  const list = imp.list;
  return `<div class="tbl-wrap"><table class="list"><thead><tr><th>Sheet</th><th class="l">Giảng viên</th><th>Số lớp HP</th><th>Tiết giảng dạy</th><th>Định mức</th><th class="l">Cần xem lại</th></tr></thead><tbody>
    ${list.map((g) => { const e = matchGv(g.name), gd = r2(g.rows.reduce((a, r) => a + tietOf(r), 0));
      return `<tr><td>${esc(g.sheet)}</td><td><b>${esc(nameOf(e))}</b>${String(e).startsWith("ext:") ? ` <span class="pill warn">không có trong danh sách GV</span>` : ""}</td><td class="c">${g.rows.length}</td>
      <td class="c">${fmt(gd)}${Math.abs(gd - g.fileTiet) > 0.01 ? `<div class="small warn-t">file ghi ${fmt(g.fileTiet)}</div>` : ""}</td><td class="c small">${fmt(g.dm.dmGd)} / ${fmt(g.dm.dmNam)}</td>
      <td class="small">${g.warn.map(esc).join("<br>") || `<span class="ok-t">✓</span>`}</td></tr>`; }).join("")}</tbody></table></div>
    ${list.cross.length ? `<p class="small rd-ext"><b>Cùng lớp nhưng sĩ số khác nhau</b> (kiểm tra lại, nhất là quanh ngưỡng 40 SV vì đổi hệ số):<br>${list.cross.map(esc).join("<br>")}</p>` : ""}
    <div class="row"><button class="primary" id="pcImpSave">Lưu ${list.length} GV vào phân công ${esc(TO_CHIP[to])}</button></div>`;
}

// ---------------------------------------------------------------- Chương trình đào tạo (mỗi khoá – ngành một danh sách học phần)
/** Bảng xem CTĐT: mọi khoá – ngành gộp một bảng; tìm (gõ là lọc ngay, không vẽ lại trang), lọc khoá / khối, bấm tiêu đề cột để sắp xếp. */
const CT_COLS = [["khoa", "Khoá"], ["ma", "Mã HP"], ["ten", "Tên học phần", "l"], ["khoi", "Khối kiến thức", "l"], ["tc", "TC"], ["lt", "LT"], ["th", "TH"], ["bt", "BT"], ["tiet", "Tổng tiết"], ["hk", "HK"], ["loai", "Loại"], ["dv", "Đơn vị"]];
// "Khối kiến thức chung" và "Kiến thức chung" là một khối: bỏ chữ "Khối" để gộp; xếp chung → cơ sở ngành → chuyên ngành → thực tập → khoá luận
const khoiN = (s) => String(s || "").trim().replace(/^khối\s+/i, "").replace(/^\p{L}/u, (c) => c.toUpperCase());
const khoiR = (s) => { const k = norm(s), i = ["chung", "co so nganh", "chuyen nganh", "thuc tap", "khoa luan"].findIndex((x) => k.includes(x)); return i < 0 ? 9 : i; };
const ctAll = () => (S.ctdt || []).flatMap((c) => (c.mon || []).map((m, i) => ({ ...m, i, khoi: khoiN(m.khoi), khoa: c.id.replace("_", " "), kNum: Number(String(c.khoa || c.id).replace(/\D/g, "")) || 0, key: c.id, tiet: num(m.lt) + num(m.th) + num(m.bt) })));
// Trang CTĐT: cột ẩn / hiện lưu trên máy (localStorage); Mã HP + Tên luôn hiện
const CT_OPT = ["khoi", "tc", "lt", "th", "bt", "tiet", "hk", "loai", "dv"], CT_HID0 = ["lt", "th", "bt", "dv"], CT_KEY = "gacthi.ctCols";
const ctHid = () => { try { const v = JSON.parse(localStorage.getItem(CT_KEY)); return Array.isArray(v) ? v.filter((k) => CT_OPT.includes(k)) : CT_HID0; } catch { return CT_HID0; } };
const ctHidSave = (v) => { try { localStorage.setItem(CT_KEY, JSON.stringify(v)); } catch {} };
const ctHidApply = (v) => { const t = document.querySelector(".pc-ct-tbl table.ct-page"); if (t) t.className = "list ct-page " + v.map((k) => "ct-h-" + k).join(" "); };
const ctMatch = (m, q) => !q || norm([m.khoa, m.ma, m.ten, m.khoi, m.loai, m.dv, m.nhom].join(" ")).includes(q);
function ctTable(page = false) {
  const all = ctAll();
  if (!all.length) return "";
  const keys = [...new Set(all.map((m) => m.key))].sort((a, b) => a.localeCompare(b, "vi", { numeric: true }));
  if (page && !keys.includes(ctF)) ctF = keys[keys.length - 1];
  const cols = page ? CT_COLS.filter(([k]) => k !== "khoa") : CT_COLS, khois = [...new Set(all.filter((m) => !ctF || m.key === ctF).map((m) => m.khoi).filter(Boolean))].sort((a, b) => khoiR(a) - khoiR(b));
  const q = norm(ctQ);
  let rs = all.filter((m) => (!ctF || m.key === ctF) && (!ctKh || m.khoi === ctKh));
  const numK = ["tc", "lt", "th", "bt", "tiet", "hk"];
  if (ctSort) rs = rs.slice().sort((a, b) => (ctSort === "khoa" ? a.kNum - b.kNum || a.khoa.localeCompare(b.khoa) : ctSort === "khoi" ? khoiR(a.khoi) - khoiR(b.khoi) : numK.includes(ctSort) ? num(a[ctSort]) - num(b[ctSort]) : String(a[ctSort] || "").localeCompare(String(b[ctSort] || ""), "vi", { numeric: true })) * ctDir);
  const shown = rs.filter((m) => ctMatch(m, q));
  const th = ([k, l, c]) => `<th class="${c || ""}" data-c="${k}"><button class="pc-sort ${ctSort === k ? "on" : ""}" data-pcctsort="${k}" title="Bấm để sắp xếp">${l}<span aria-hidden="true">${ctSort === k ? (ctDir > 0 ? " ▲" : " ▼") : " ↕"}</span></button></th>`;
  const v = (x) => (num(x) ? fmt(num(x)) : "");
  const dcCol = page && rs.some((m) => m.dc);   // link gắn hàng loạt bằng menu Apps Script "Gắn đề cương từ thư mục Drive…"   // cột Đề cương ngay sau Tên học phần
  const nCol = cols.length + (dcCol ? 1 : 0);
  // Trang CTĐT: mỗi dòng mở được phần chi tiết (đủ mọi cột, kể cả cột đang ẩn)
  const det = (m) => !page ? "" : `<tr class="ct-det" hidden><td colspan="${nCol}"><dl>${[["Khối kiến thức", m.khoi], ["Nhóm", m.nhom], ["Tín chỉ", v(m.tc)], ["LT / TH / BT", [m.lt, m.th, m.bt].map((x) => v(x) || "0").join(" / ")], ["Tổng tiết", v(m.tiet)], ["Học kỳ", m.hk], ["Loại", m.loai], ["Đơn vị", m.dv]].filter(([, x]) => x).map(([l, x]) => `<div><dt>${l}</dt><dd>${esc(x)}</dd></div>`).join("")}</dl></td></tr>`;
  const tenC = (m) => page ? `<button class="ct-x" data-ctx aria-expanded="false" title="Xem chi tiết">${icon("chevron")}<span>${esc(m.ten)}</span></button>` : esc(m.ten);
  const row = (m) => `<tr data-s="${esc(norm([m.khoa, m.ma, m.ten, m.khoi, m.loai, m.dv, m.nhom].join(" ")))}" data-tc="${num(m.tc)}" ${ctMatch(m, q) ? "" : "hidden"}>${page ? "" : `<td class="c">${esc(m.khoa)}</td>`}<td class="c small" data-c="ma">${esc(m.ma || "")}</td><td data-c="ten">${tenC(m)}${m.nhom ? `<div class="small muted">${esc(m.nhom)}</div>` : ""}</td>${dcCol ? `<td class="dc-td">${m.dc ? `<button class="mini dc-btn" data-dcopen="${m.key}|${m.i}">${icon("book")} Đề cương</button>` : ""}</td>` : ""}<td class="small" data-c="khoi">${esc(m.khoi || "")}</td>
    <td class="num" data-c="tc">${v(m.tc)}</td><td class="num" data-c="lt">${v(m.lt)}</td><td class="num" data-c="th">${v(m.th)}</td><td class="num" data-c="bt">${v(m.bt)}</td><td class="num" data-c="tiet"><b>${v(m.tiet)}</b></td><td class="c" data-c="hk">${m.hk || ""}</td><td class="c small" data-c="loai">${esc(m.loai || "")}</td><td class="c small" data-c="dv">${esc(m.dv || "")}</td></tr>${det(m)}`;
  const hid = page ? ctHid() : [];
  const colPick = !page ? "" : `<details class="rd-more ct-cols"><summary>${icon("settings")} Tùy chỉnh cột</summary><div class="rd-more-m">
      ${CT_OPT.map((k) => `<label class="ct-cb"><input type="checkbox" data-ctcol="${k}" ${hid.includes(k) ? "" : "checked"}> ${CT_COLS.find((c) => c[0] === k)[1]}</label>`).join("")}
      <button class="mini" data-ctcolreset>Về mặc định</button></div></details>`;
  return `<div class="pc-ct-view"><div class="pc-ct-f">
      <input class="field" type="search" id="pcCtQ" value="${esc(ctQ)}" placeholder="Tìm học phần, mã, khối, đơn vị…" aria-label="Tìm trong CTĐT">
      ${page ? "" : `<select class="field" id="pcCtF" aria-label="Lọc khoá – ngành"><option value="">Tất cả khoá – ngành</option>${keys.map((k) => `<option value="${k}" ${k === ctF ? "selected" : ""}>${k.replace("_", " ")}</option>`).join("")}</select>`}
      ${khois.length ? `<select class="field" id="pcCtKh" aria-label="Lọc khối kiến thức"><option value="">Tất cả khối</option>${khois.map((k) => `<option ${k === ctKh ? "selected" : ""}>${esc(k)}</option>`).join("")}</select>` : ""}
      ${colPick}<span class="small muted" id="pcCtN">${shown.length} học phần · ${fmt(shown.reduce((a, m) => a + num(m.tc), 0))} tín chỉ</span></div>
    <div class="tbl-wrap pc-ct-tbl"><table class="list${page ? " ct-page " + hid.map((k) => "ct-h-" + k).join(" ") : ""}"><thead><tr>${cols.map((c) => th(c) + (dcCol && c[0] === "ten" ? `<th class="dc-th">Đề cương</th>` : "")).join("")}</tr></thead><tbody>${rs.map(row).join("")}</tbody></table></div></div>`;
}
/** Trang "Chương trình đào tạo" (vùng Cá nhân, ai cũng xem): chọn khoá – ngành, xem bảng học phần. */
export function ctdtPageHtml() {
  if (!S.ctdt) return `<div class="card center muted">Đang tải chương trình đào tạo…</div>`;
  const ids = [...new Set((S.ctdt || []).filter((c) => (c.mon || []).length).map((c) => c.id))].sort((a, b) => a.localeCompare(b, "vi", { numeric: true }));
  if (!ids.length) return `<div class="card"><p class="muted">Khoa chưa nhập chương trình đào tạo.</p></div>`;
  if (!ids.includes(ctF)) ctF = ids[ids.length - 1];
  const c = (S.ctdt || []).find((x) => x.id === ctF) || {};
  const pick = `<div class="pc-ct-pick" role="tablist">${ids.map((k) => `<button role="tab" class="${k === ctF ? "on" : ""}" data-pcctpick="${k}">${esc(k.replace("_", " "))}<span class="small muted"> · ${(S.ctdt.find((x) => x.id === k).mon || []).length} HP</span></button>`).join("")}</div>`;
  return `<div id="pcPage"><section class="card rd-add"><h3 style="margin:0 0 4px">Chương trình đào tạo ${esc(ctF.replace("_", " "))}${c.phienBan ? ` <span class="small muted">· phiên bản ${esc(c.phienBan)}</span>` : ""}</h3>
    <div class="ct-intro"><p class="small muted">Chọn khoá – ngành, tìm học phần, bấm tên học phần để xem chi tiết.</p>
    <details class="rd-more pc-help"><summary>${icon("book")} Hướng dẫn</summary><div class="rd-more-m pc-help-m"><p>Gõ vào ô tìm để lọc; bấm tên cột để sắp xếp. <b>Tùy chỉnh cột</b> để ẩn / hiện cột (lưu trên máy này).</p><p>Bấm <b>Đề cương</b> để đọc đề cương chi tiết ngay trong ứng dụng.</p></div></details></div>
    ${S.ctdt.some((x) => (x.mon || []).some((m) => m.dc)) ? `<p class="small muted ct-log">${icon("eye")} Mỗi lần mở đề cương, hệ thống ghi lại người xem, thời điểm và thời gian xem.</p>` : ""}${pick}${ctTable(true)}</section>${dcLogHtml()}</div>`;
}
const ctView = () => `<section class="card rd-add"><div class="rd-add-h"><h3>Chương trình đào tạo</h3><button class="mini" data-pcpanel="">Đóng</button></div>${ctTable() || `<p class="muted">Khoa chưa nhập chương trình đào tạo.</p>`}</section>`;
/** Gõ ô tìm: ẩn / hiện dòng ngay, không vẽ lại trang (giữ con trỏ trong ô). */
export function pcgdInput(e) {
  const t = e.target; if (dcLogInput(t)) return true;
  if (t.id !== "pcCtQ") return false;
  ctQ = t.value; const q = norm(ctQ); let n = 0, tc = 0;
  document.querySelectorAll(".pc-ct-tbl tr.ct-det").forEach((tr) => { tr.hidden = true; tr.previousElementSibling?.querySelector("[data-ctx]")?.setAttribute("aria-expanded", "false"); });
  document.querySelectorAll(".pc-ct-tbl tbody tr[data-s]").forEach((tr) => { const ok = !q || tr.dataset.s.includes(q); tr.hidden = !ok; if (ok) { n++; tc += Number(tr.dataset.tc) || 0; } });
  const el = $("pcCtN"); if (el) el.textContent = `${n} học phần · ${fmt(tc)} tín chỉ`;
  return true;
}
function ctHtml() {
  const kh = khoaList().map((n) => "K" + Number(n)), ngs = ["STA", "NNA"];
  if (!ctKey) ctKey = `${kh[kh.length - 1]}_STA`;
  const cur = ctOf(ctKey);
  const keys = [...new Set([...kh.flatMap((k) => ngs.map((n) => `${k}_${n}`)), ...(S.ctdt || []).map((c) => c.id)])].sort();
  return `<section class="card rd-add"><div class="rd-add-h"><h3>Chương trình đào tạo</h3><button class="mini" data-pcpanel="">Đóng</button></div>
    <p class="small muted">Mỗi khoá – ngành một danh sách học phần. Khi thêm môn cho lớp DH15STA-A, app gợi ý các học phần của K15 STA và tự điền số tiết.</p>
    ${ctTable()}
    <details class="pc-ct-imp" ${ctX || ctPrev || !(S.ctdt || []).length ? "open" : ""}><summary><b>Nhập / cập nhật CTĐT</b></summary>
    <div class="pc-add"><b>Nhập cả file Excel CTĐT</b> <span class="small muted">(nhiều khoá, nhiều phiên bản trong một sheet)</span>
      <p class="small" style="margin:6px 0">Cần các cột: <b>Áp dụng cho khoá</b> (K14, K15) · <b>Ngành</b> (STA / NNA) · <b>Tên học phần</b> · Số tín chỉ · Tiết LT · Tiết TH/TN · Tiết BT/TL · Học kỳ. Có thêm Mã học phần, Loại, Nhóm tự chọn, Đơn vị giảng dạy thì app giữ lại. Lưu là thay danh sách của các khoá – ngành có trong file.</p>
      <input type="file" id="pcCtFile" accept=".xlsx">${ctX ? ctXHtml() : ""}</div>
    <p class="small" style="margin-top:14px"><b>Hoặc dán tay cho một khoá – ngành:</b></p>
    <div class="pc-row"><label>Khoá – ngành <select class="field" id="pcCtKey">${keys.map((k) => `<option value="${k}" ${k === ctKey ? "selected" : ""}>${k.replace("_", " ")} (${ctOf(k).length} HP)</option>`).join("")}</select></label></div>
    ${cur.length ? `<details><summary class="small">Đang có ${cur.length} học phần</summary><div class="small">${cur.map((x) => `${x.ma ? esc(x.ma) + " " : ""}${esc(x.ten)} (${x.lt || 0}/${x.th || 0}/${x.bt || 0}${x.hk ? `, HK${x.hk}` : ""})`).join(" · ")}</div></details>` : ""}
    <p class="small">Mỗi dòng: <b>Mã HP | Tên học phần | Số TC | Tiết LT | Tiết TH | Tiết BT | Học kỳ trong CTĐT</b> (dán từ Excel thì để nguyên cột; cột STT ở đầu tự bỏ; không có mã thì bắt đầu bằng tên). Lưu là <b>thay cả danh sách</b> của ${esc(ctKey.replace("_", " "))}.</p>
    <textarea class="field" id="pcCtText" rows="6" placeholder="2101021 | Nghe 3 | 2 | 30 | 0 | 0 | 3&#10;2101022 | Nói 4 | 2 | 15 | 30 | 0 | 4">${esc(ctText)}</textarea>
    <div class="row"><button class="primary" id="pcCtParse">Đọc thử</button></div>
    ${ctPrev ? `<p class="small">${ctPrev.ok.length} học phần đọc được${ctPrev.bad.length ? `, <b class="bad-t">${ctPrev.bad.length} dòng lỗi</b>: ${ctPrev.bad.map(esc).join("; ")}` : ""}.</p>${ctPrev.ok.length ? `<button class="primary" id="pcCtSave">Lưu ${ctPrev.ok.length} học phần cho ${esc(ctKey.replace("_", " "))}</button>` : ""}` : ""}</details></section>`;
}
function ctXHtml() {
  if (ctX.err) return `<p class="bad-t">${esc(ctX.err)}</p>`;
  return `<div class="tbl-wrap" style="margin-top:10px"><table class="list"><thead><tr><th>Khoá – ngành</th><th>Phiên bản</th><th>Số học phần</th><th>Môn của Khoa NN</th><th class="l">Cần xem lại</th></tr></thead><tbody>
    ${ctX.groups.map((g) => `<tr><td class="c"><b>${esc(g.key.replace("_", " "))}</b>${ctOf(g.key).length ? `<div class="small warn-t">thay ${ctOf(g.key).length} HP đang có</div>` : ""}</td><td class="c">${esc(g.pb || "")}</td><td class="c">${g.mon.length}</td><td class="c">${g.mon.filter((m) => /knn|ngoai ngu/.test(norm(m.dv))).length || "—"}</td>
      <td class="small" style="white-space:normal">${g.noTiet.length ? `Chưa có số tiết: ${g.noTiet.map(esc).join(", ")}` : `<span class="ok-t">✓</span>`}</td></tr>`).join("")}</tbody></table></div>
    ${ctX.bad.length ? `<p class="small bad-t">${ctX.bad.length} dòng bỏ qua (thiếu khoá, ngành hoặc tên): dòng ${ctX.bad.slice(0, 15).join(", ")}${ctX.bad.length > 15 ? "…" : ""}</p>` : ""}
    <button class="primary" id="pcCtXSave">Lưu CTĐT cho ${ctX.groups.length} khoá – ngành</button>`;
}
/** Đọc file Excel CTĐT: tìm dòng tiêu đề theo tên cột, mỗi dòng một học phần; cột "Áp dụng cho khoá" có thể ghi nhiều khoá ("K14, K15"). */
async function readCtXlsx(file) {
  const ExcelJS = await loadExcelJS(), wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const val = (c) => { const v = c.value; return v && typeof v === "object" ? (v.result ?? v.text ?? (v.richText ? v.richText.map((x) => x.text).join("") : "")) : v; };
  const COL = { khoi: /^khoi\b|kien thuc/, khoa: /ap dung|^khoa$|khoa hoc/, nganh: /^nganh/, ma: /^ma (hoc phan|hp)/, ten: /^ten (hoc phan|hp)|^hoc phan$/, tc: /tin chi|^tc$/, lt: /^(tiet )?lt\b|ly thuyet/, th: /^(tiet )?th\b|thuc hanh|th\/tn/, bt: /^(tiet )?bt\b|bai tap|bt\/tl|thao luan/, hk: /^hoc ky|^hk$/, loai: /^loai/, nhom: /nhom tu chon/, dv: /don vi/, pb: /phien ban/, dc: /de cuong|link/ };
  const map = {}; const by = {}; const bad = [];
  let ws = null, head = 0;
  wb.eachSheet((w) => { if (ws) return; for (let r = 1; r <= Math.min(w.rowCount, 10); r++) { const t = []; for (let c = 1; c <= w.columnCount; c++) t.push(norm(val(w.getCell(r, c)))); if (t.some((x) => COL.ten.test(x)) && t.some((x) => COL.khoa.test(x))) { ws = w; head = r; t.forEach((x, i) => { for (const k in COL) if (!map[k] && x && COL[k].test(x)) { map[k] = i + 1; break; } }); return; } } });
  if (!ws) return { err: "Không thấy dòng tiêu đề có cột \"Áp dụng cho khoá\" và \"Tên học phần\"." };
  for (let r = head + 1; r <= ws.rowCount; r++) {
    const g = (k) => (map[k] ? val(ws.getCell(r, map[k])) : "");
    const ten = String(g("ten") || "").replace(/[·]/g, "").replace(/\s+/g, " ").trim();
    const khoas = String(g("khoa") || "").match(/\d{2}/g) || [], nganh = String(g("nganh") || "").trim().toUpperCase();
    if (!ten && !khoas.length) continue;
    if (!ten || !khoas.length || !/^[A-Z]{3}$/.test(nganh)) { bad.push(r); continue; }
    const m = { ma: String(g("ma") || "").trim(), ten, tc: num(g("tc")), lt: num(g("lt")), th: num(g("th")), bt: num(g("bt")), hk: num(String(g("hk") || "").replace(/\D/g, "")), loai: String(g("loai") || "").trim(), khoi: String(g("khoi") || "").replace(/\s+/g, " ").trim(), nhom: String(g("nhom") || "").trim(), dv: String(g("dv") || "").trim(), dc: String((map.dc && ws.getCell(r, map.dc).value?.hyperlink) || g("dc") || "").trim() };
    khoas.forEach((k) => {
      const key = `K${Number(k)}_${nganh}`, grp = (by[key] ||= { key, pb: String(g("pb") || ""), mon: [], noTiet: [] });
      if (grp.mon.some((x) => norm(x.ten) === norm(ten))) return;   // cùng môn xếp nhiều học kỳ (GDTC, tự chọn): giữ lần đầu
      grp.mon.push(m);
      if (!(m.lt || m.th || m.bt) && /knn|ngoai ngu/.test(norm(m.dv) || "knn")) grp.noTiet.push(ten);
    });
  }
  const groups = Object.values(by).sort((a, b) => a.key.localeCompare(b.key));
  return groups.length ? { groups, bad } : { err: "Không đọc được học phần nào (cần cột khoá, ngành, tên học phần)." };
}
function parseCt(text) {
  const ok = [], bad = [];
  text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).forEach((l) => {
    const c = (l.includes("|") ? l.split("|") : l.split("\t")).map((x) => x.trim());
    if (!c[0] || /^ten hoc phan|^stt$/.test(norm(c[0]))) return;
    if (/^\d{1,3}$/.test(c[0]) && c.length > 6) c.shift();   // bỏ cột STT
    const ma = /^[A-Za-z]{0,5}\d{3,}[A-Za-z0-9.]*$/.test(c[0]) ? c.shift() : "";   // cột Mã HP (tuỳ chọn)
    const [ten, tc, lt, th, bt, hkc] = c;
    if (!ten) { bad.push(l.slice(0, 40)); return; }
    if (![tc, lt, th, bt].every((x) => x === undefined || x === "" || !isNaN(num(x)))) { bad.push(l.slice(0, 40)); return; }
    ok.push({ ma, ten: ten.replace(/\s+/g, " "), tc: num(tc), lt: num(lt), th: num(th), bt: num(bt), hk: num(String(hkc || "").replace(/\D/g, "")) });
  });
  return { ok, bad };
}

// ---------------------------------------------------------------- Sự kiện
function patchRows(to, fn) { const d = docOf(to), rows = fn((d.rows || []).map((r) => ({ ...r }))); if (!d._new && same(rows, d.rows || [])) return Promise.resolve(); d.rows = rows; return saveDoc(to, { rows }, true); }
function patchGv(to, e, p) { const d = docOf(to); if (!d._new && (d.gvs || {})[keyOf(e)] && same({ ...dmOf(d, e), ...p }, d.gvs[keyOf(e)])) return Promise.resolve(); d.gvs = { ...(d.gvs || {}), [keyOf(e)]: { ...dmOf(d, e), ...p } }; return saveDoc(to, { gvs: { [keyOf(e)]: d.gvs[keyOf(e)] } }, true); }

export function pcgdChange(e) {
  const t = e.target; if (!t.closest?.("#pcPage")) return false;
  if (t.id === "pcCtF") { ctF = t.value; S.render(); return true; }
  if (t.id === "pcCtKh") { ctKh = t.value; S.render(); return true; }
  if (t.dataset.ctcol) { const v = [...document.querySelectorAll("[data-ctcol]")].filter((x) => !x.checked).map((x) => x.dataset.ctcol); ctHidSave(v); ctHidApply(v); return true; }
  const to = curTo();
  if (t.id === "pcFile") {
    const f = t.files?.[0]; if (!f) return true;
    $("pcImpPrev").innerHTML = `<p class="small muted">Đang đọc…</p>`;
    readXlsx(f).then((list) => { imp = list.length ? { list } : { err: "Không thấy sheet kê khai nào (cần dòng \"Họ và tên GV: …\" và hàng số thứ tự cột 1, 2, 3…)." }; S.render(); })
      .catch((er) => { imp = { err: "Không đọc được file: " + er.message }; S.render(); });
    return true;
  }
  if (t.id === "pcCtFile") {
    const f = t.files?.[0]; if (!f) return true;
    readCtXlsx(f).then((x) => { ctX = x; S.render(); }).catch((er) => { ctX = { err: "Không đọc được file: " + er.message }; S.render(); });
    return true;
  }
  if (t.id === "pcCtKey") { ctKey = t.value; ctPrev = null; S.render(); return true; }
  if (t.id === "pcCtText") { ctText = t.value; return true; }
  if (t.id === "pcPaste") { pasteText = t.value; return true; }
  if (t.id?.startsWith("pcA_")) {
    const k = t.id.slice(4); draft[k] = t.value;
    if (k === "lop") { draft.lop = normLop(t.value); t.value = draft.lop; const dl = $("pcHpList"); if (dl) dl.innerHTML = ctOf(lopKey(draft.lop)).map((x) => `<option value="${esc(x.ten)}">`).join(""); }
    if (k === "hp") { const x = ctOf(lopKey(draft.lop || "")).find((y) => norm(y.ten) === norm(t.value));
      if (x) ["lt", "th", "bt"].forEach((kk) => { if (!draft[kk]) { draft[kk] = x[kk] || ""; const el = $("pcA_" + kk); if (el) el.value = draft[kk]; } }); }
    return true;
  }
  if (t.dataset.pcdate || t.dataset.pcsiso) {   // GV ghi ngày dạy / sửa sĩ số một môn của mình
    const id = t.dataset.pcdate || t.dataset.pcsiso, x = { ...dateOf(to, S.me.email, id) };
    if (t.dataset.pcsiso) x.siSo = num(t.value); else x[t.dataset.k] = t.value;
    setDoc(doc(db, "pcgdNote", `${S.cfg.namHoc}_t${to}_${S.me.email}`), { namHoc: S.cfg.namHoc, to: Number(to), email: S.me.email, rows: { [id]: { tu: x.tu || "", den: x.den || "", ...(x.siSo ? { siSo: x.siSo } : {}) } }, at: serverTimestamp() }, { merge: true })
      .then(() => { toast(t.dataset.pcsiso ? "Đã lưu sĩ số, hệ số lớp đông đã tính lại." : "Đã lưu."); if (t.dataset.pcsiso) setTimeout(S.render, 0); }).catch(fail);
    return true;
  }
  if (t.dataset.pclhk != null) { const h = Number(t.dataset.pclhk); t.checked ? lopHkOff.delete(h) : lopHkOff.add(h); S.render(); return true; }
  if (t.dataset.pcng) { t.checked ? lopOff.delete(t.dataset.pcng) : lopOff.add(t.dataset.pcng); S.render(); return true; }
  if (t.id === "pcOther") { if (t.value) { pickOther = [to, t.value]; adding = t.value; draft = { hk: hkF || 1 }; S.render(); setTimeout(() => document.getElementById(`pc-${keyOf(t.value)}`)?.scrollIntoView({ block: "start" }), 50); } return true; }
  if (t.id === "pcHan") { saveDoc(to, { han: t.value }).then(() => toast("Đã lưu hạn góp ý.")).catch(fail); return true; }
  if (t.id === "pcNote") return true;
  if (t.dataset.pcrow) {
    const id = t.dataset.pcrow, k = t.dataset.k;
    const v = ["siSo", "lt", "th", "bt", "hk"].includes(k) ? num(t.value) : k === "lop" ? normLop(t.value) : t.value.trim();
    patchRows(to, (rows) => rows.map((r) => (r.id === id ? { ...r, [k]: v } : r))).then(() => {
      const r = (docOf(to).rows || []).find((x) => x.id === id), same = r && (dupsOf(docOf(to).rows)[dupKey(r)] || []).filter((x) => x.id !== id);
      toast(same?.length ? `Đã lưu. ⚠ ${r.hp} – ${r.lop} trùng với ${same.map((x) => nameOf(x.gv)).join(", ")}.` : "Đã lưu.");
    }).catch(fail);
    return true;
  }
  if (t.dataset.pcgv && t.dataset.pckn != null) {   // một việc kiêm nhiệm: lưu cả danh sách, bỏ số chucVu cũ
    const e2 = t.dataset.pcgv, list = knOf(dmOf(docOf(to), e2)).map((x) => ({ ...x })), x = list[Number(t.dataset.pckn)]; if (!x) return true;
    x[t.dataset.k] = t.dataset.k === "tiet" ? num(t.value) : t.value.trim();
    patchGv(to, e2, { kn: list, chucVu: 0 }).then(() => toast("Đã lưu.")).catch(fail);
    return true;
  }
  if (t.dataset.pcgv) {
    const k = t.dataset.k, v = ["cvht", "khacNote"].includes(k) ? (k === "cvht" ? normLop(t.value) : t.value.trim()) : num(t.value);
    const p = { [k]: v }; if (k === "cvht" && v && !num(dmOf(docOf(to), t.dataset.pcgv).cvhtTiet)) p.cvhtTiet = 40.5;
    patchGv(to, t.dataset.pcgv, p).then(() => toast("Đã lưu.")).catch(fail);
    return true;
  }
  return false;
}

export function pcgdClick(e) {
  const t = e.target.closest("button"); if (!t) return false;
  if (!t.closest("#pcPage") && !t.closest("#pageActs")) return false;
  if (t.dataset.ctx !== undefined) { const d = t.closest("tr").nextElementSibling, o = d.hidden; d.hidden = !o; t.setAttribute("aria-expanded", String(o)); return true; }
  if (t.dataset.ctcolreset !== undefined) { ctHidSave(CT_HID0); ctHidApply(CT_HID0); document.querySelectorAll("[data-ctcol]").forEach((x) => { x.checked = !CT_HID0.includes(x.dataset.ctcol); }); return true; }
  if (t.dataset.pcctpick) { ctF = t.dataset.pcctpick; ctKh = ""; ctQ = ""; S.render(); return true; }
  if (t.dataset.dcopen) { const [k, i] = t.dataset.dcopen.split("|"), m = (S.ctdt || []).find((x) => x.id === k)?.mon?.[i]; if (m) openDc(m, k); return true; }
  if (t.dataset.dclog) { dcLogLoad(S.render); return true; }
  if (t.dataset.pcctsort) { const k = t.dataset.pcctsort; ctDir = ctSort === k ? -ctDir : 1; ctSort = k; S.render(); return true; }
  const to = curTo(), d = docOf(to);
  if (t.dataset.pcto) { pickTo = Number(t.dataset.pcto); adding = ""; S.render(); return true; }
  if (t.dataset.pchk !== undefined) { setHk(Number(t.dataset.pchk)); return true; }
  if (t.dataset.pcsort) { const k = t.dataset.pcsort; sortDir = sortK === k ? -sortDir : 1; sortK = k; S.render(); return true; }
  if (t.dataset.pcview) { view = t.dataset.pcview; S.render(); return true; }
  if (t.dataset.pcpanel !== undefined) { panel = panel === t.dataset.pcpanel ? "" : t.dataset.pcpanel; S.render(); window.scrollTo({ top: 0 }); return true; }
  if (t.dataset.pcgo) { view = "detail"; S.render(); setTimeout(() => $("pc-" + keyOf(t.dataset.pcgo))?.scrollIntoView({ behavior: "smooth", block: "start" }), 50); return true; }
  if (t.dataset.pcdedup) {
    const ids = new Set(selfDups(d.rows || [], t.dataset.pcdedup)); if (!ids.size) return true;
    if (!confirm(`${nameOf(t.dataset.pcdedup)} có ${ids.size} dòng trùng hệt môn + lớp với dòng phía trên (thường do dán 2 lần). Xoá các dòng lặp, giữ dòng đầu?`)) return true;
    patchRows(to, (rows) => rows.filter((r) => !ids.has(r.id))).then(() => toast(`Đã xoá ${ids.size} dòng nhập lặp.`)).catch(fail);
    return true;
  }
  if (t.dataset.pccal) { dateOpen = dateOpen === t.dataset.pccal ? "" : t.dataset.pccal; S.render(); if (dateOpen) setTimeout(() => document.querySelector(`.xl-desk [data-pcdate="${CSS.escape(dateOpen)}"][data-k="tu"], .xl-mob [data-pcdate="${CSS.escape(dateOpen)}"][data-k="tu"]`)?.focus(), 30); return true; }
  if (t.dataset.pcknadd || t.dataset.pckndel != null) {
    const e2 = t.dataset.pcknadd || t.dataset.pcgv, list = knOf(dmOf(d, e2)).map((x) => ({ ...x }));
    if (t.dataset.pcknadd) list.push({ ten: "", tiet: 0 });
    else { const x = list[Number(t.dataset.pckndel)]; if (x && (x.ten || num(x.tiet)) && !confirm(`Xoá "${x.ten || "kiêm nhiệm"}" (${fmt(x.tiet)} tiết)?`)) return true; list.splice(Number(t.dataset.pckndel), 1); }
    patchGv(to, e2, { kn: list, chucVu: 0 }).then(() => { S.render(); if (t.dataset.pcknadd) setTimeout(() => [...document.querySelectorAll(`[data-pckn][data-k="ten"]`)].filter((x) => x.dataset.pcgv === e2).pop()?.focus(), 50); }).catch(fail);
    return true;
  }
  if (t.dataset.pcadd) { adding = t.dataset.pcadd; draft = { hk: hkF || 1 }; S.render(); return true; }
  if (t.id === "pcA_cancel") { adding = ""; S.render(); return true; }
  if (t.id === "pcA_save") {
    const r = { id: newId(), gv: adding, hp: String(draft.hp || "").trim(), lop: normLop(draft.lop || ""), siSo: num(draft.siSo), lt: num(draft.lt), th: num(draft.th), bt: num(draft.bt), hk: num(draft.hk || 1) };
    if (!r.hp || !r.lop) { toast("Cần ghi lớp và học phần."); return true; }
    if (!(r.lt || r.th || r.bt)) { toast("Cần số tiết LT, TH hoặc BT."); return true; }
    const same = (d.rows || []).filter((x) => dupKey(x) === dupKey(r));
    if (same.length && !confirm(`${r.hp} – ${r.lop} đã phân cho ${same.map((x) => nameOf(x.gv)).join(", ")}${same[0].hk ? ` (${HKL[same[0].hk]})` : ""}.\n\nVẫn thêm (dạy chung / chia nhóm)?`)) return true;
    patchRows(to, (rows) => [...rows, r]).then(() => { toast(`Đã thêm ${r.hp} – ${r.lop}.`); draft = { lop: r.lop, hk: r.hk, siSo: r.siSo }; S.render(); }).catch(fail);
    return true;
  }
  if (t.dataset.pcdel) { if (!confirm("Xoá dòng này?")) return true; patchRows(to, (rows) => rows.filter((r) => r.id !== t.dataset.pcdel)).then(() => toast("Đã xoá.")).catch(fail); return true; }
  if (t.id === "pcSend" || t.id === "pcResend") {
    const han = $("pcHan")?.value || d.han || "";
    if (!han) { toast("Đặt hạn góp ý trước."); $("pcHan")?.focus(); return true; }
    const vong = (Number(d.vong) || 0) + 1;
    if (!confirm(`${t.id === "pcSend" ? "Gửi" : "Gửi lại"} bản dự kiến (lần ${vong}) cho GV trong tổ xem và góp ý tới ${dmy(han)}?\n\nPhản hồi cũ sẽ được xoá để GV xem lại bản mới.`)) return true;
    saveDoc(to, { state: "dukien", vong, han, sentAt: serverTimestamp() }).then(() => toast("Đã gửi dự kiến. Bấm \"Gửi mail báo GV\" nếu muốn báo qua mail.")).catch(fail);
    return true;
  }
  if (t.id === "pcFinal" && !(d.rows || []).length) { alert("Chưa có dòng phân công nào nên chưa lưu chính thức được.\n\nNhập trước bằng \"Nhập từ Excel\" hoặc \"Dán nhanh\", kiểm tra bảng tổng kết rồi mới lưu."); return true; }
  if (t.id === "pcFinal") { if (!confirm(d.state === "soan" ? "Lưu chính thức luôn, không qua bước góp ý?\n\nBảng sẽ khoá; GV vào app là thấy phân công chính thức. App KHÔNG gửi mail (chỉ gửi nếu thầy/cô bấm \"Gửi mail báo GV\")." : "Lưu chính thức? Bảng sẽ khoá, GV không góp ý nữa.")) return true; saveDoc(to, { state: "chinhthuc", doneAt: serverTimestamp() }).then(() => toast("Đã lưu chính thức.")).catch(fail); return true; }
  if (t.id === "pcReopen") { if (!confirm("Mở lại để sửa? Trạng thái về \"Đã gửi dự kiến\".")) return true; saveDoc(to, { state: d.vong ? "dukien" : "soan" }).catch(fail); return true; }
  if (t.id === "pcMail") {
    const kind = d.state === "chinhthuc" ? "chinhthuc" : "dukien";
    if (!confirm(kind === "chinhthuc" ? "Gửi mail báo phân công CHÍNH THỨC cho GV trong tổ?" : `Gửi mail báo bản dự kiến (lần ${d.vong || 1}) cho GV trong tổ, kèm hạn góp ý ${dmy(d.han)}?`)) return true;
    t.disabled = true; const old = t.innerHTML; t.textContent = "Đang gửi…";
    post("pcgdNotify", { to, kind }).then((j) => { if (!j.ok) throw new Error(j.error); toast(`Đã gửi ${j.sent} mail.`); }).catch((er) => fail({ message: "chưa gửi được mail (" + er.message + ")" })).finally(() => { t.disabled = false; t.innerHTML = old; });
    return true;
  }
  if (t.id === "pcXlsx") {
    const ppl = peopleOf(d).filter((x) => !String(x).startsWith("ext:") && sumOf(d, x).rows.length);   // GV khoa khác kê khai ở khoa họ
    if (!ppl.length) { toast("Chưa có phân công để xuất."); return true; }
    exportPcgdXlsx({ namHoc: S.cfg.namHoc, toName: TO_NAME[to], toChip: TO_CHIP[to], people: ppl.map((x) => ({ email: x, name: nameOf(x), ...sumOf(d, x), rows: sortRows(sumOf(d, x).rows), tietOf, coefOf, dateOf: (id) => dateOf(to, x, id), note: noteTxt(to, x).replace(/<\/div>/g, "\n").replace(/<[^>]+>/g, "").trim() })), state: d.state })
      .catch((er) => toast("Chưa xuất được: " + er.message));
    return true;
  }
  if (t.id === "pcImpSave") {
    const list = imp?.list || [];
    const emails = list.map((g) => matchGv(g.name));
    const rows = [...(d.rows || []).filter((r) => !emails.includes(r.gv)), ...list.flatMap((g, i) => g.rows.map((r) => ({ ...r, gv: emails[i] })))];
    const gvs = {}; list.forEach((g, i) => { gvs[keyOf(emails[i])] = { ...DM0, ...g.dm }; });
    saveDoc(to, { rows, gvs }).then(() => { toast(`Đã nhập ${list.length} GV, ${list.reduce((a, g) => a + g.rows.length, 0)} lớp học phần.`); imp = null; panel = ""; view = "sum"; S.render(); }).catch(fail);
    return true;
  }
  if (t.id === "pcPasteParse") { pasteText = pasteParsed = $("pcPaste").value; pastePrev = parsePaste(pasteText, to, d.rows || [], hkF); S.render(); return true; }
  if (t.id === "pcPasteSave") {
    // Ô dán đã sửa sau lần "Đọc thử" → đọc lại theo nội dung hiện tại, cho xem trước rồi mới thêm (tránh thêm theo bản xem trước cũ)
    const cur = $("pcPaste")?.value ?? pasteText;
    if (cur !== pasteParsed) { pasteText = pasteParsed = cur; pastePrev = parsePaste(pasteText, to, d.rows || [], hkF); S.render(); alert("Nội dung ô dán đã thay đổi sau lần Đọc thử, app vừa đọc lại. Thầy/cô xem lại bảng xem trước rồi bấm Thêm lần nữa."); return true; }
    const add = (pastePrev || []).filter((x) => !x.err && !x.dup).map(({ id, gv, hp, lop, siSo, lt, th, bt, hk }) => ({ id, gv, hp, lop, siSo, lt, th, bt, hk }));
    if (!add.length) return true;
    patchRows(to, (rows) => [...rows, ...add]).then(() => { toast(`Đã thêm ${add.length} lớp học phần.`); pastePrev = null; pasteText = ""; panel = ""; view = "sum"; S.render(); }).catch(fail);
    return true;
  }
  if (t.id === "pcCtParse") { ctText = $("pcCtText").value; ctPrev = parseCt(ctText); S.render(); return true; }
  if (t.id === "pcCtXSave") {
    const gs = ctX?.groups || [];
    if (!confirm(`Lưu CTĐT cho ${gs.map((g) => g.key.replace("_", " ")).join(", ")}?\nDanh sách cũ của các khoá – ngành này sẽ được thay.`)) return true;
    Promise.all(gs.map((g) => { const [khoa, nganh] = g.key.split("_"); return setDoc(doc(db, "ctdt", g.key), { khoa, nganh, phienBan: g.pb, mon: keepDc(g.key, g.mon), by: S.me.email, at: serverTimestamp() }); }))
      .then(() => { toast(`Đã lưu CTĐT ${gs.length} khoá – ngành.`); ctX = null; S.render(); }).catch(fail);
    return true;
  }
  if (t.id === "pcCtSave") {
    const [khoa, nganh] = ctKey.split("_");
    setDoc(doc(db, "ctdt", ctKey), { khoa, nganh, mon: keepDc(ctKey, ctPrev.ok), by: S.me.email, at: serverTimestamp() }).then(() => { toast(`Đã lưu ${ctPrev.ok.length} học phần cho ${khoa} ${nganh}.`); ctPrev = null; ctText = ""; S.render(); }).catch(fail);
    return true;
  }
  if (t.id === "pcOk") { sendFb(d, true, ""); return true; }
  if (t.id === "pcNo") { fbOpen = true; S.render(); setTimeout(() => $("pcNote")?.focus(), 30); return true; }
  if (t.id === "pcNoSend") { const n = $("pcNote").value.trim(); if (!n) { toast("Ghi ý kiến trước khi gửi."); return true; } sendFb(d, false, n); return true; }
  return false;
}
function sendFb(d, ok, note) {
  const id = `${S.cfg.namHoc}_t${d.to}_${S.me.email}`;
  setDoc(doc(db, "pcgdFb", id), { namHoc: S.cfg.namHoc, to: Number(d.to), email: S.me.email, name: S.me.name || "", vong: Number(d.vong) || 0, ok, note, at: serverTimestamp() })
    .then(() => { fbOpen = false; toast(ok ? "Đã gửi: Đồng ý." : "Đã gửi ý kiến cho tổ trưởng."); S.render(); }).catch(fail);
}

/** Cho tra cứu: mọi dòng phân công giảng dạy mình được xem (tổ mình / cả khoa). */
export const pcgdRows = () => (S.pcgd || []).filter((d) => d.state !== "soan" || S.me?.admin || S.me?.mod || Number(S.me?.leadTo) === Number(d.to)).flatMap((d) => (d.rows || []).map((r) => ({ ...effRow(d, r), to: d.to, state: d.state })))
  .concat((S.pcgdShare || []).filter((x) => x.state !== "soan" && !(S.pcgd || []).some((d) => Number(d.to) === Number(x.to))).flatMap((x) => (x.rows || []).map((r) => ({ ...r, to: x.to, state: x.state }))));
export { nameOf as pcNameOf, HKL as PC_HKL };
