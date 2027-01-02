// Thời khoá biểu: tổ trưởng / thư ký nhập (tay hoặc từ Excel); dùng để điền sẵn form "Đổi giờ giảng" của GV.
// Mỗi dòng = một buổi dạy lặp hằng tuần: GV, thứ, tiết, học phần, lớp, phòng, áp dụng từ ngày – đến ngày.
import { collection, doc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { writeBatch } from "./fsw.js";   // ghi kèm dấu thời gian "u"
import { db, S, $, esc, toast, ask, TO_SHORT, isFaculty, manageTos, allScope, byTen } from "./core.js";
import { pcGapHtml } from "./pccheck.js";

export const THU = { 2: "Thứ 2", 3: "Thứ 3", 4: "Thứ 4", 5: "Thứ 5", 6: "Thứ 6", 7: "Thứ 7", 8: "Chủ nhật" };
export const thuOf = (iso) => { const d = new Date(iso + "T00:00:00").getDay(); return d === 0 ? 8 : d + 1; };
const dmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
export const tkbKey = (t) => `${THU[t.thu]} · tiết ${t.tiet} · ${t.hocPhan} · ${t.lop} · ${t.phong || "—"}`;

/** Các buổi dạy của tôi đúng thứ của ngày iso và còn hiệu lực ngày đó. */
/** Học kỳ của một buổi, theo tháng BẮT ĐẦU dạy ("Từ ngày", chưa ghi thì ngày nhập vào app):
 *  tháng 8–11 → HK I; tháng 12–6 → HK II (HK II có thể bắt đầu từ cuối tháng 12, khi HK I còn đang thi); tháng 7 → hè. */
export function tkbHk(t) {
  const d = t.tuNgay || (t.createdAt?.toDate ? t.createdAt.toDate().toISOString().slice(0, 10) : "");
  if (!d) return 0;
  const m = Number(d.slice(5, 7));
  return m === 7 ? 3 : m >= 8 && m <= 11 ? 1 : 2;
}
/** Buổi có thuộc học kỳ đang xem trên thanh trên cùng không (cả năm: luôn có). */
export const tkbInHk = (t) => !S.hk || tkbHk(t) === S.hk;
/** Ngày cuối của buổi dạy: "Đến ngày"; không ghi thì dừng trước ngày GV đó bắt đầu học kỳ sau (TKB học kỳ mới đã nhập). */
export function tkbEnd(t, all) {
  if (t.denNgay) return t.denNgay;
  const h = tkbHk(t), next = (all || []).filter((x) => x.email === t.email && x.tuNgay && x.tuNgay > (t.tuNgay || "") && tkbHk(x) !== h).map((x) => x.tuNgay).sort()[0];
  if (!next) return "";
  const d = new Date(next + "T00:00:00"); d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** Buổi t có dạy vào ngày iso không (all: các buổi cùng danh sách, để biết khi nào học kỳ sau bắt đầu). */
export const tkbOn = (t, iso, all) => { if (t.thu !== thuOf(iso) || (t.tuNgay && t.tuNgay > iso)) return false; const e = tkbEnd(t, all); return !e || iso <= e; };
export const myTkbOn = (iso) => (S.tkbMine || []).filter((t) => tkbOn(t, iso, S.tkbMine))
  .sort((a, b) => parseInt(a.tiet) - parseInt(b.tiet));

const teachersMine = () => S.roster.filter((r) => allScope() || manageTos().includes(Number(r.to))).sort((a, b) => byTen(a.name, b.name));
let pickGv = "", importRows = [];

export function tkbHtml() {
  const gvs = teachersMine();
  if (!gvs.some((g) => g.email === pickGv)) pickGv = gvs[0]?.email || "";
  const rows = (S.tkbAll || []).filter((t) => t.email === pickGv && tkbInHk(t)).sort((a, b) => a.thu - b.thu || parseInt(a.tiet) - parseInt(b.tiet));
  const last = rows.at(-1) || {};
  return `${pcGapHtml()}<div class="card"><h2>Thời khoá biểu của giảng viên</h2>
      <p class="small">Khi GV ghi nhận đổi giờ giảng, app dựa vào thời khoá biểu này để điền sẵn học phần, lớp, tiết, phòng theo ngày họ chọn.</p>
      <label for="tkbGv">Giảng viên</label>
      <select class="sel field" id="tkbGv">${gvs.map((g) => `<option value="${esc(g.email)}" ${g.email === pickGv ? "selected" : ""}>${esc(g.name)} (${esc(TO_SHORT[g.to] || "")})</option>`).join("")}</select>
      ${rows.length ? `<div class="tkb-bulk"><b>Đặt ngày cho cả ${rows.length} buổi của GV này:</b>
        <label>Từ ngày <input class="field" type="date" id="tkbAllTu"></label><label>Đến ngày <input class="field" type="date" id="tkbAllDen"></label>
        <button id="tkbAllGo">Áp dụng</button><span class="small muted">Hoặc sửa ngày từng buổi ngay trong danh sách. Để trống ngày = áp dụng cả học kỳ.</span></div>` : ""}
      ${rows.length ? `<div class="tkb-selbar"><button data-tkbselall>${rows.every((t) => sel.has(t.id)) ? "Bỏ chọn tất cả" : `Chọn tất cả ${rows.length} buổi`}</button>
        <button class="danger" id="tkbDelSel" ${rows.some((t) => sel.has(t.id)) ? "" : "disabled"}>Xoá ${rows.filter((t) => sel.has(t.id)).length || ""} buổi đã chọn</button></div>` : ""}
      <div class="tkb-list">${rows.map((t) => `<div class="tkb-row"><label class="tkb-ck"><input type="checkbox" data-tkbsel="${esc(t.id)}" ${sel.has(t.id) ? "checked" : ""} aria-label="Chọn buổi này"><b>${esc(THU[t.thu])}</b></label><span>tiết ${esc(t.tiet)}</span><span>${esc(t.hocPhan)}</span><span>${esc(t.lop)}</span><span>${esc(t.phong || "—")}</span>
        <span class="tkb-dates"><input class="field" type="date" data-tkbd="${esc(t.id)}" data-k="tuNgay" value="${esc(t.tuNgay || "")}" aria-label="Từ ngày" title="Từ ngày (để trống = cả học kỳ)"><span>→</span><input class="field" type="date" data-tkbd="${esc(t.id)}" data-k="denNgay" value="${esc(t.denNgay || "")}" aria-label="Đến ngày" title="Đến ngày"></span><button class="danger" data-tkbdel="${esc(t.id)}" aria-label="Xoá">✕</button></div>`).join("") || `<p class="muted">Chưa có buổi dạy nào.</p>`}</div>
      <h3>Thêm buổi dạy</h3>
      <div class="tkb-add">
        <div><label for="tThu">Thứ</label><select class="sel field" id="tThu">${Object.entries(THU).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></div>
        <div><label for="tTiet">Tiết</label><input class="field" id="tTiet" placeholder="1-3" maxlength="20"></div>
        <div><label for="tHp">Học phần</label><input class="field" id="tHp" maxlength="120" value="${esc(last.hocPhan || "")}"></div>
        <div><label for="tLop">Lớp</label><input class="field" id="tLop" maxlength="80" value="${esc(last.lop || "")}"></div>
        <div><label for="tPhong">Phòng</label><input class="field" id="tPhong" maxlength="60"></div>
        <div><label for="tTu">Từ ngày</label><input class="field" id="tTu" type="date" value="${esc(last.tuNgay || "")}"></div>
        <div><label for="tDen">Đến ngày</label><input class="field" id="tDen" type="date" value="${esc(last.denNgay || "")}"></div>
      </div>
      <div class="err" id="tErr" role="alert"></div>
      <button class="primary" id="tAdd">Thêm buổi dạy</button></div>
    <div class="card"><h2>Nhập nhiều buổi từ Excel</h2>
      <p class="small">File cần dòng tiêu đề có các cột: <b>Giảng viên</b> (họ tên hoặc email), <b>Thứ</b>, <b>Tiết</b>, <b>Học phần</b>, <b>Lớp</b>, <b>Phòng</b>; tuỳ chọn <b>Từ ngày</b>, <b>Đến ngày</b>. Mỗi dòng một buổi dạy trong tuần.</p>
      <label class="filebtn" for="tkbFile">Chọn file Excel (.xlsx, .xls, .csv)</label><input type="file" id="tkbFile" accept=".xlsx,.xls,.csv" hidden>
      <div id="tkbImp"></div>${batchHtml()}</div>`;
}

const sel = new Set();   // các buổi đang tick để xoá
/** Các lần thêm TKB (theo ngày thêm + người thêm), để xoá cả lần nhập bị sai. */
const dayOf = (t) => { const d = t.createdAt?.toDate?.(); return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : ""; };
function batches() {
  const m = new Map();
  (S.tkbAll || []).filter((t) => isFaculty() || manageTos().includes(Number(t.to))).forEach((t) => {
    const k = `${dayOf(t)}|${t.createdBy || ""}`; if (!m.has(k)) m.set(k, { k, day: dayOf(t), by: t.createdBy || "", ids: [], gv: new Set() });
    m.get(k).ids.push(t.id); m.get(k).gv.add(t.email);
  });
  return [...m.values()].sort((a, b) => b.day.localeCompare(a.day));
}
function batchHtml() {
  const bs = batches(); if (!bs.length) return "";
  const who = (e) => S.roster.find((r) => r.email === e)?.name || e || "không rõ";
  return `<h3>Xoá hàng loạt theo lần thêm</h3><p class="small">Thêm / nhập sai: xoá cả lần đó rồi nhập lại file đúng.</p>
    <div class="tkb-batches">${bs.map((b) => `<div class="tkb-batch"><span><b>${b.day ? dmy(b.day) : "Không rõ ngày"}</b> · ${esc(who(b.by))}</span><span class="small">${b.ids.length} buổi · ${b.gv.size} GV</span>
      <button class="danger" data-tkbbatch="${esc(b.k)}">Xoá ${b.ids.length} buổi</button></div>`).join("")}</div>`;
}
async function delIds(ids) {
  try {
    for (let i = 0; i < ids.length; i += 400) { const b = writeBatch(db); ids.slice(i, i + 400).forEach((id) => b.delete(doc(db, "tkb", id))); await b.commit(); }
    ids.forEach((id) => sel.delete(id)); toast(`Đã xoá ${ids.length} buổi dạy.`); S.render();
  } catch (er) { toast("Không xoá được (" + (er.code || er.message) + ")."); }
}

async function addRows(list) {
  for (let i = 0; i < list.length; i += 400) {
    const b = writeBatch(db);
    list.slice(i, i + 400).forEach((r) => b.set(doc(collection(db, "tkb")), { ...r, namHoc: S.cfg.namHoc || "", createdBy: S.me.email, createdAt: serverTimestamp() }));
    await b.commit();
  }
}
async function setDates(ids, d) {
  const cur = new Map((S.tkbAll || []).map((t) => [t.id, t]));
  ids = ids.filter((id) => { const t = cur.get(id); return !t || Object.keys(d).some((k) => (t[k] || "") !== (d[k] || "")); });   // buổi đã đúng ngày: khỏi ghi
  if (!ids.length) { toast("Ngày đã đúng, không cần lưu."); return; }
  try {
    for (let i = 0; i < ids.length; i += 400) { const b = writeBatch(db); ids.slice(i, i + 400).forEach((id) => b.update(doc(db, "tkb", id), d)); await b.commit(); }
    toast(ids.length > 1 ? `Đã đặt ngày cho ${ids.length} buổi dạy.` : "Đã lưu ngày.");
  } catch (er) { toast("Chưa lưu được (" + (er.code || er.message) + "). Kiểm tra đã Publish luật Firestore mới chưa."); }
}
/** GV khác đã dạy cùng học phần + cùng lớp trong cùng học kỳ (buổi còn hiệu lực): tên các GV đó. */
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
function clashOf(r, extra = []) {
  const all = S.tkbAll || [], start = r.tuNgay || todayIso(), hk = tkbHk({ tuNgay: start });
  const names = new Set();
  all.concat(extra).forEach((x) => {
    if (x === r || x.email === r.email || norm(x.hocPhan) !== norm(r.hocPhan) || norm(x.lop) !== norm(r.lop)) return;
    if (tkbHk(x) !== hk) return;
    const end = x.id ? tkbEnd(x, all) : x.denNgay;
    if (end && end < start) return;                       // buổi cũ đã kết thúc trước ngày bắt đầu
    if (r.denNgay && x.tuNgay && x.tuNgay > r.denNgay) return;
    names.add(x.name || x.email);
  });
  return [...names];
}
const gvRow = (email) => S.roster.find((r) => r.email === email) || {};

async function addOne() {
  const g = gvRow(pickGv), r = { email: pickGv, name: g.name || pickGv, to: Number(g.to) || 0, thu: Number($("tThu").value), tiet: $("tTiet").value.trim(),
    hocPhan: $("tHp").value.trim(), lop: $("tLop").value.trim(), phong: $("tPhong").value.trim(), tuNgay: $("tTu").value, denNgay: $("tDen").value };
  if (!r.tiet || !r.hocPhan || !r.lop) { $("tErr").textContent = "Nhập tiết, học phần và lớp."; return; }
  if (r.tuNgay && r.denNgay && r.denNgay < r.tuNgay) { $("tErr").textContent = "\"Đến ngày\" phải sau \"Từ ngày\"."; return; }
  if (!r.tuNgay && !(await ask({ title: "Chưa nhập \"Từ ngày\"", text: "Buổi dạy sẽ áp dụng ngay từ tuần này (cả học kỳ). Nếu là TKB học kỳ sau, bấm \"Nhập ngày\" rồi chọn ngày bắt đầu.", ok: "Vẫn thêm", cancel: "Nhập ngày" }))) { $("tTu").focus(); return; }
  const who = clashOf(r);
  if (who.length && !(await ask({ title: "Học phần này đã có GV khác dạy", danger: true,
    text: `"${r.hocPhan}" lớp "${r.lop}" trong học kỳ này đã có trong thời khoá biểu của: ${who.join(", ")}. Nếu đổi GV dạy thay, hãy xoá (hoặc đặt "Đến ngày") buổi dạy của GV cũ trước. Chỉ bấm "Vẫn thêm" khi hai GV cùng dạy lớp này.`,
    ok: "Vẫn thêm", cancel: "Xem lại" }))) return;
  try { await addRows([r]); toast("Đã thêm buổi dạy."); $("tTiet").value = ""; $("tPhong").value = ""; }
  catch (e) { $("tErr").textContent = "Không lưu được (" + (e.code || e.message) + ")."; }
}

/** Đọc bảng TKB: tìm dòng tiêu đề, ghép GV theo email hoặc họ tên trong danh sách. */
export function parseTkb(table, roster) {
  // Dòng tiêu đề: có ô đúng là "Thứ" và ô "Tiết" (không lấy nhầm dòng ghi chú kiểu "Môn 30 tiết… kết thúc…")
  const h = table.findIndex((r) => r.some((c) => /^thu\b/.test(norm(c)) && norm(c).length <= 12) && r.some((c) => /^tiet\b/.test(norm(c)) && norm(c).length <= 12));
  if (h < 0) return { rows: [], bad: ["Không thấy dòng tiêu đề có cột Thứ và Tiết."] };
  const col = (re) => table[h].findIndex((c) => re.test(norm(c)));
  const c = { gv: col(/giang vien|ho ten|email|gv/), thu: col(/^thu/), tiet: col(/tiet/), hp: col(/hoc phan|mon/), lop: col(/lop/), phong: col(/phong/), tu: col(/tu ngay|bat dau/), den: col(/den ngay|ket thuc/) };
  const byName = new Map(roster.map((r) => [norm(r.name), r])), byEmail = new Map(roster.map((r) => [r.email, r]));
  // 28/12/2026 hoặc 28/12/26 (Excel hay hiện năm 2 chữ số)
  const iso = (v) => {
    const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (v instanceof Date) return isNaN(v) ? "" : ymd(new Date(v.getTime() + 12 * 3600e3));        // ô kiểu ngày của Excel
    if (typeof v === "number" || /^\d{5}$/.test(String(v).trim())) { const n = Number(v); return n > 30000 && n < 80000 ? ymd(new Date(Date.UTC(1899, 11, 30 + n, 12))) : ""; }   // số ngày Excel
    const m = String(v || "").match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})(?!\d)/); return m ? `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : "";
  };
  const rows = [], bad = [];
  table.slice(h + 1).forEach((r, i) => {
    const g = (k) => (c[k] < 0 ? "" : String(r[c[k]] ?? "").trim()), raw = (k) => (c[k] < 0 ? "" : r[c[k]]);
    if (!g("tiet") && !g("hp")) return;
    const who = byEmail.get(g("gv").toLowerCase()) || byName.get(norm(g("gv")));
    const t = norm(g("thu")), thu = /cn|chu nhat/.test(t) ? 8 : Number((t.match(/[2-7]/) || [])[0]);
    if (!who || !thu || !g("tiet") || !g("hp")) { bad.push(`Dòng ${h + i + 2}: ${!who ? `không thấy GV "${g("gv")}" trong danh sách` : !thu ? "thiếu thứ" : "thiếu tiết hoặc học phần"}`); return; }
    if (!isFaculty() && !manageTos().includes(Number(who.to))) { bad.push(`Dòng ${h + i + 2}: ${who.name} không thuộc tổ của bạn`); return; }
    rows.push({ email: who.email, name: who.name, to: Number(who.to) || 0, thu, tiet: g("tiet"), hocPhan: g("hp"), lop: g("lop"), phong: g("phong"), tuNgay: iso(raw("tu")), denNgay: iso(raw("den")) });
  });
  return { rows, bad };
}

async function importFile(f) {
  try {
    const XLSX = await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
    const wb = /\.csv$/i.test(f.name) ? XLSX.read(await f.text(), { type: "string", raw: true }) : XLSX.read(await f.arrayBuffer(), { cellDates: true });
    // raw: ô ngày giữ nguyên kiểu Date (chữ hiển thị có thể là tháng/ngày kiểu Mỹ, đọc nhầm)
    const { rows, bad } = parseTkb(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" }), S.roster);
    // Buổi đã có trong TKB (cùng GV, thứ, tiết, lớp, ngày bắt đầu): không thêm lần nữa
    const key = (r) => [r.email, r.thu, String(r.tiet).replace(/\s/g, ""), norm(r.lop), r.tuNgay || ""].join("|");
    const have = new Set((S.tkbAll || []).map(key));
    rows.forEach((r) => { r.dup = have.has(key(r)); r.lech = r.tuNgay && thuOf(r.tuNgay) !== r.thu; });
    rows.forEach((r) => { r.trung = r.dup ? [] : clashOf(r, rows.filter((x) => !x.dup)); });   // cùng học phần + lớp đã có GV khác (trong TKB hoặc trong file)
    importRows = rows;
    const nNew = rows.filter((r) => !r.dup).length, nDup = rows.length - nNew, nLech = rows.filter((r) => r.lech).length;
    $("tkbImp").innerHTML = `<p><b>Đọc được ${rows.length} buổi dạy</b> của ${new Set(rows.map((r) => r.email)).size} giảng viên. Xem lại bảng dưới rồi bấm <b>Lưu</b>; chưa bấm thì chưa lưu gì.</p>
      ${bad.length ? `<div class="warnbox">Bỏ qua ${bad.length} dòng:<br>${bad.slice(0, 8).map(esc).join("<br>")}${bad.length > 8 ? "<br>…" : ""}</div>` : ""}
      ${nDup ? `<div class="warnbox">${nDup} buổi <b>đã có</b> trong thời khoá biểu (dòng mờ): sẽ không thêm lại.</div>` : ""}
      ${rows.some((r) => r.trung?.length) ? `<div class="warnbox"><b>${rows.filter((r) => r.trung?.length).length} buổi trùng học phần + lớp với GV khác</b> (đánh dấu "Trùng"):<br>${[...new Set(rows.filter((r) => r.trung?.length).map((r) => `${r.hocPhan} · ${r.lop}: ${r.name} và ${r.trung.join(", ")}`))].slice(0, 8).map(esc).join("<br>")}<br>Nếu đổi GV dạy thay, xoá buổi của GV cũ trước rồi nhập lại. Hai GV cùng dạy một lớp thì cứ lưu.</div>` : ""}
      ${nLech ? `<div class="warnbox">${nLech} buổi có <b>Thứ không khớp ngày bắt đầu</b> (đánh dấu ⚠): buổi dạy tính từ thứ đó đầu tiên sau ngày bắt đầu. Kiểm tra lại file nếu ghi nhầm.</div>` : ""}
      ${rows.some((r) => !r.tuNgay && !r.dup) ? `<div class="warnbox"><b>${rows.filter((r) => !r.tuNgay && !r.dup).length} buổi chưa có ngày bắt đầu</b> (sẽ áp dụng ngay tuần này).
        <label class="tkb-impday">Ngày bắt đầu cho các buổi này <input class="field" type="date" id="tkbImpTu"></label></div>` : ""}
      ${rows.length ? `<div class="tbl-wrap tkb-prev"><table class="list"><thead><tr><th>#</th><th>Giảng viên</th><th>Thứ</th><th>Tiết</th><th>Học phần</th><th>Lớp</th><th>Phòng</th><th>Từ ngày</th><th>Đến ngày</th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr class="${r.dup ? "muted" : ""}"><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc(THU[r.thu])}</td><td>${esc(r.tiet)}</td><td>${esc(r.hocPhan)}</td><td>${esc(r.lop)}</td><td>${esc(r.phong)}</td>
          <td>${r.tuNgay ? dmy(r.tuNgay) : "—"}${r.lech ? ` <span class="pill warn" title="${esc(dmy(r.tuNgay))} là ${esc(THU[thuOf(r.tuNgay)])}">⚠ ${esc(THU[thuOf(r.tuNgay)])}</span>` : ""}${r.dup ? ` <span class="pill">Đã có</span>` : ""}${r.trung?.length ? ` <span class="pill warn" title="${esc(r.trung.join(", "))}">Trùng</span>` : ""}</td><td>${r.denNgay ? dmy(r.denNgay) : "—"}</td></tr>`).join("")}</tbody></table></div>
        <div class="row">${nNew ? `<button class="primary" id="tkbImpGo">Lưu ${nNew} buổi dạy</button>` : `<span class="muted">Không có buổi mới để thêm.</span>`}<button id="tkbImpNo">Huỷ</button></div>` : ""}`;
  } catch { $("tkbImp").innerHTML = `<p class="err">Không đọc được file. Kiểm tra định dạng rồi thử lại.</p>`; }
}

export function tkbClick(e) {
  let el;
  if (e.target.closest("#tAdd")) { addOne(); return true; }
  if ((el = e.target.closest("[data-tkbdel]"))) {
    const id = el.dataset.tkbdel;
    ask({ title: "Xoá buổi dạy này?", ok: "Xoá", cancel: "Giữ lại", danger: true }).then((ok) => ok && deleteDoc(doc(db, "tkb", id)).catch((er) => toast("Không xoá được (" + er.code + ").")));
    return true;
  }
  if ((el = e.target.closest("[data-tkbselall]"))) {
    const rows = (S.tkbAll || []).filter((t) => t.email === pickGv && tkbInHk(t)), all = rows.every((t) => sel.has(t.id));
    rows.forEach((t) => (all ? sel.delete(t.id) : sel.add(t.id))); S.render(); return true;
  }
  if (e.target.closest("#tkbDelSel")) {
    const ids = (S.tkbAll || []).filter((t) => t.email === pickGv && tkbInHk(t) && sel.has(t.id)).map((t) => t.id);
    if (ids.length) ask({ title: `Xoá ${ids.length} buổi dạy đã chọn?`, ok: "Xoá", cancel: "Giữ lại", danger: true }).then((ok) => ok && delIds(ids));
    return true;
  }
  if ((el = e.target.closest("[data-tkbbatch]"))) {
    const b = batches().find((x) => x.k === el.dataset.tkbbatch); if (!b) return true;
    ask({ title: `Xoá ${b.ids.length} buổi dạy của ${b.gv.size} GV?`, text: `Tất cả buổi dạy thêm ngày ${b.day ? dmy(b.day) : "không rõ"}. Không hoàn tác được.`, ok: "Xoá hết", cancel: "Giữ lại", danger: true, confirmText: "XOA" })
      .then((ok) => ok && delIds(b.ids));
    return true;
  }
  if (e.target.closest("#tkbAllGo")) {
    const tu = $("tkbAllTu").value, den = $("tkbAllDen").value;
    if (tu && den && den < tu) { toast("\"Đến ngày\" phải sau \"Từ ngày\"."); return true; }
    const rows = (S.tkbAll || []).filter((t) => t.email === pickGv && tkbInHk(t));
    ask({ title: `Đặt ngày cho ${rows.length} buổi dạy?`, text: tu || den ? `Áp dụng từ ${tu ? dmy(tu) : "đầu học kỳ"} đến ${den ? dmy(den) : "hết học kỳ"}.` : "Bỏ ngày: các buổi áp dụng cả học kỳ.", ok: "Áp dụng" })
      .then((ok) => ok && setDates(rows.map((t) => t.id), { tuNgay: tu, denNgay: den }));
    return true;
  }
  if (e.target.closest("#tkbImpGo")) {
    const tu = $("tkbImpTu")?.value || "", list = importRows.filter((r) => !r.dup).map(({ dup, lech, trung, ...r }) => (tu && !r.tuNgay ? { ...r, tuNgay: tu } : r)), n = list.length;
    el = e.target.closest("#tkbImpGo"); el.disabled = true; el.textContent = "Đang lưu…";
    addRows(list).then(() => { importRows = []; $("tkbImp").innerHTML = ""; toast(`Đã thêm ${n} buổi dạy.`); }).catch((er) => { el.disabled = false; el.textContent = `Lưu ${n} buổi dạy`; toast("Không lưu được (" + (er.code || er.message) + ")."); });
    return true;
  }
  if (e.target.closest("#tkbImpNo")) { importRows = []; $("tkbImp").innerHTML = ""; return true; }
  return false;
}
export function tkbChange(e) {
  const t = e.target;
  if (t.id === "tkbGv") { pickGv = t.value; S.render(); return true; }
  if (t.dataset.tkbsel) { t.checked ? sel.add(t.dataset.tkbsel) : sel.delete(t.dataset.tkbsel); S.render(); return true; }
  if (t.dataset.tkbd) {
    const r = (S.tkbAll || []).find((x) => x.id === t.dataset.tkbd); if (!r) return true;
    const d = { tuNgay: r.tuNgay || "", denNgay: r.denNgay || "", [t.dataset.k]: t.value };
    if (d.tuNgay && d.denNgay && d.denNgay < d.tuNgay) { toast("\"Đến ngày\" phải sau \"Từ ngày\"."); t.value = r[t.dataset.k] || ""; return true; }
    setDates([r.id], d);
    return true;
  }
  if (t.id === "tkbFile") { const f = t.files?.[0]; t.value = ""; if (f) importFile(f); return true; }
  return false;
}
export const tkbBusy = () => !!document.activeElement?.matches?.(".tkb-add input, .tkb-add select");
