// Thời khoá biểu: tổ trưởng / thư ký nhập (tay hoặc từ Excel); dùng để điền sẵn form "Đổi giờ giảng" của GV.
// Mỗi dòng = một buổi dạy lặp hằng tuần: GV, thứ, tiết, học phần, lớp, phòng, áp dụng từ ngày – đến ngày.
import { collection, doc, writeBatch, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db, S, $, esc, toast, ask, TO_SHORT, isFaculty, manageTos, allScope } from "./core.js";

export const THU = { 2: "Thứ 2", 3: "Thứ 3", 4: "Thứ 4", 5: "Thứ 5", 6: "Thứ 6", 7: "Thứ 7", 8: "Chủ nhật" };
export const thuOf = (iso) => { const d = new Date(iso + "T00:00:00").getDay(); return d === 0 ? 8 : d + 1; };
const dmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
export const tkbKey = (t) => `${THU[t.thu]} · tiết ${t.tiet} · ${t.hocPhan} · ${t.lop} · ${t.phong || "—"}`;

/** Các buổi dạy của tôi đúng thứ của ngày iso và còn hiệu lực ngày đó. */
export const myTkbOn = (iso) => (S.tkbMine || []).filter((t) => t.thu === thuOf(iso) && (!t.tuNgay || t.tuNgay <= iso) && (!t.denNgay || iso <= t.denNgay))
  .sort((a, b) => parseInt(a.tiet) - parseInt(b.tiet));

const teachersMine = () => S.roster.filter((r) => allScope() || manageTos().includes(Number(r.to))).sort((a, b) => String(a.name).localeCompare(String(b.name), "vi"));
let pickGv = "", importRows = [];

export function tkbHtml() {
  const gvs = teachersMine();
  if (!gvs.some((g) => g.email === pickGv)) pickGv = gvs[0]?.email || "";
  const rows = (S.tkbAll || []).filter((t) => t.email === pickGv).sort((a, b) => a.thu - b.thu || parseInt(a.tiet) - parseInt(b.tiet));
  const last = rows.at(-1) || {};
  return `<div class="card"><h2>Thời khoá biểu của giảng viên</h2>
      <p class="small">Khi GV ghi nhận đổi giờ giảng, app dựa vào thời khoá biểu này để điền sẵn học phần, lớp, tiết, phòng theo ngày họ chọn.</p>
      <label for="tkbGv">Giảng viên</label>
      <select class="sel field" id="tkbGv">${gvs.map((g) => `<option value="${esc(g.email)}" ${g.email === pickGv ? "selected" : ""}>${esc(g.name)} (${esc(TO_SHORT[g.to] || "")})</option>`).join("")}</select>
      <div class="tkb-list">${rows.map((t) => `<div class="tkb-row"><b>${esc(THU[t.thu])}</b><span>tiết ${esc(t.tiet)}</span><span>${esc(t.hocPhan)}</span><span>${esc(t.lop)}</span><span>${esc(t.phong || "—")}</span>
        <span class="small">${t.tuNgay || t.denNgay ? `${dmy(t.tuNgay)} → ${dmy(t.denNgay)}` : "cả học kỳ"}</span><button class="danger" data-tkbdel="${esc(t.id)}" aria-label="Xoá">✕</button></div>`).join("") || `<p class="muted">Chưa có buổi dạy nào.</p>`}</div>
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
      <div id="tkbImp"></div></div>`;
}

async function addRows(list) {
  for (let i = 0; i < list.length; i += 400) {
    const b = writeBatch(db);
    list.slice(i, i + 400).forEach((r) => b.set(doc(collection(db, "tkb")), { ...r, namHoc: S.cfg.namHoc || "", createdBy: S.me.email, createdAt: serverTimestamp() }));
    await b.commit();
  }
}
const gvRow = (email) => S.roster.find((r) => r.email === email) || {};

async function addOne() {
  const g = gvRow(pickGv), r = { email: pickGv, name: g.name || pickGv, to: Number(g.to) || 0, thu: Number($("tThu").value), tiet: $("tTiet").value.trim(),
    hocPhan: $("tHp").value.trim(), lop: $("tLop").value.trim(), phong: $("tPhong").value.trim(), tuNgay: $("tTu").value, denNgay: $("tDen").value };
  if (!r.tiet || !r.hocPhan || !r.lop) { $("tErr").textContent = "Nhập tiết, học phần và lớp."; return; }
  if (r.tuNgay && r.denNgay && r.denNgay < r.tuNgay) { $("tErr").textContent = "\"Đến ngày\" phải sau \"Từ ngày\"."; return; }
  try { await addRows([r]); toast("Đã thêm buổi dạy."); $("tTiet").value = ""; $("tPhong").value = ""; }
  catch (e) { $("tErr").textContent = "Không lưu được (" + (e.code || e.message) + ")."; }
}

/** Đọc bảng TKB: tìm dòng tiêu đề, ghép GV theo email hoặc họ tên trong danh sách. */
export function parseTkb(table, roster) {
  const h = table.findIndex((r) => r.some((c) => /thứ|thu/i.test(norm(c))) && r.some((c) => /tiet/.test(norm(c))));
  if (h < 0) return { rows: [], bad: ["Không thấy dòng tiêu đề có cột Thứ và Tiết."] };
  const col = (re) => table[h].findIndex((c) => re.test(norm(c)));
  const c = { gv: col(/giang vien|ho ten|email|gv/), thu: col(/^thu/), tiet: col(/tiet/), hp: col(/hoc phan|mon/), lop: col(/lop/), phong: col(/phong/), tu: col(/tu ngay|bat dau/), den: col(/den ngay|ket thuc/) };
  const byName = new Map(roster.map((r) => [norm(r.name), r])), byEmail = new Map(roster.map((r) => [r.email, r]));
  const iso = (v) => { const m = String(v || "").match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/); return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : ""; };
  const rows = [], bad = [];
  table.slice(h + 1).forEach((r, i) => {
    const g = (k) => (c[k] < 0 ? "" : String(r[c[k]] ?? "").trim());
    if (!g("tiet") && !g("hp")) return;
    const who = byEmail.get(g("gv").toLowerCase()) || byName.get(norm(g("gv")));
    const t = norm(g("thu")), thu = /cn|chu nhat/.test(t) ? 8 : Number((t.match(/[2-7]/) || [])[0]);
    if (!who || !thu || !g("tiet") || !g("hp")) { bad.push(`Dòng ${h + i + 2}: ${!who ? `không thấy GV "${g("gv")}" trong danh sách` : !thu ? "thiếu thứ" : "thiếu tiết hoặc học phần"}`); return; }
    if (!isFaculty() && !manageTos().includes(Number(who.to))) { bad.push(`Dòng ${h + i + 2}: ${who.name} không thuộc tổ của bạn`); return; }
    rows.push({ email: who.email, name: who.name, to: Number(who.to) || 0, thu, tiet: g("tiet"), hocPhan: g("hp"), lop: g("lop"), phong: g("phong"), tuNgay: iso(g("tu")), denNgay: iso(g("den")) });
  });
  return { rows, bad };
}

async function importFile(f) {
  try {
    const XLSX = await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
    const wb = /\.csv$/i.test(f.name) ? XLSX.read(await f.text(), { type: "string", raw: true }) : XLSX.read(await f.arrayBuffer(), { dateNF: "dd/mm/yyyy" });
    const { rows, bad } = parseTkb(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" }), S.roster);
    importRows = rows;
    $("tkbImp").innerHTML = `<p><b>Đọc được ${rows.length} buổi dạy</b> của ${new Set(rows.map((r) => r.email)).size} giảng viên.</p>
      ${bad.length ? `<div class="warnbox">Bỏ qua ${bad.length} dòng:<br>${bad.slice(0, 8).map(esc).join("<br>")}${bad.length > 8 ? "<br>…" : ""}</div>` : ""}
      ${rows.length ? `<button class="primary" id="tkbImpGo">Thêm ${rows.length} buổi dạy</button>` : ""}`;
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
  if (e.target.closest("#tkbImpGo")) {
    const n = importRows.length;
    addRows(importRows).then(() => { importRows = []; $("tkbImp").innerHTML = ""; toast(`Đã thêm ${n} buổi dạy.`); }).catch((er) => toast("Không lưu được (" + (er.code || er.message) + ")."));
    return true;
  }
  return false;
}
export function tkbChange(e) {
  const t = e.target;
  if (t.id === "tkbGv") { pickGv = t.value; S.render(); return true; }
  if (t.id === "tkbFile") { const f = t.files?.[0]; t.value = ""; if (f) importFile(f); return true; }
  return false;
}
export const tkbBusy = () => !!document.activeElement?.matches?.(".tkb-add input, .tkb-add select");
