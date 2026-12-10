// Phân công ra đề & chấm thi. Môn lấy từ thời khoá biểu (học phần × lớp); quản lý chọn GV ra đề, giám khảo 1, 2 và hạn nộp đề.
// Lưu ở collection "rade" (một tài liệu / môn / lớp / học kỳ); Apps Script gửi mail khi có người mới được phân công và nhắc trước hạn nộp.
import { doc, setDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db, S, $, esc, toast, manageTos, allScope, todayIso, dmOf, TO_SHORT } from "./core.js";
import { post } from "./manage.js";

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const dmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
export const HK = { 1: "Học kì I", 2: "Học kì II", 3: "Học kì hè" };
const store = { get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* bỏ qua */ } } };

/** Khoảng ngày của học kỳ trong năm học "2026-2027": HK I 1/8–31/1, HK II 1/2–30/6, hè 1/7–31/8. */
function hkRange(namHoc, hk) {
  const [y1, y2] = String(namHoc || "").split("-").map(Number);
  return { 1: [`${y1}-08-01`, `${y2}-01-31`], 2: [`${y2}-02-01`, `${y2}-06-30`], 3: [`${y2}-07-01`, `${y2}-08-31`] }[hk];
}
const hkNow = () => { const m = new Date().getMonth() + 1; return m >= 8 || m === 1 ? 1 : m <= 6 ? 2 : 3; };
let hk = hkNow();

/** Môn cần phân công = các cặp (học phần, lớp) trong TKB của tổ, còn dạy trong học kỳ đang chọn. */
function subjects() {
  const [a, b] = hkRange(S.cfg.namHoc, hk) || ["", "9999"];
  const tos = manageTos(), seen = new Map();
  (S.tkbAll || []).filter((t) => tos.includes(Number(t.to)) && t.hocPhan && t.lop && (!t.denNgay || t.denNgay >= a) && (!t.tuNgay || t.tuNgay <= b)).forEach((t) => {
    const id = `${S.cfg.namHoc}_hk${hk}_${slug(t.lop)}_${slug(t.hocPhan)}`;
    if (!seen.has(id)) seen.set(id, { id, hocPhan: t.hocPhan.trim(), lop: t.lop.trim(), to: Number(t.to), day: new Set() });
    if (t.name || t.email) seen.get(id).day.add(t.name || nameOf(t.email));
  });
  const saved = new Map((S.rade || []).map((r) => [r.id, r]));
  (S.rade || []).filter((r) => r.hk === hk && tos.includes(Number(r.to)) && !seen.has(r.id)).forEach((r) => seen.set(r.id, r));   // đã phân công nhưng TKB đã đổi: vẫn giữ
  return [...seen.values()].map((s) => { const r = { ...s, ...(saved.get(s.id) || {}) };
    r.gvDay = s.day?.size ? [...s.day].join(", ") : r.gvDay || "";
    r.gks = [...new Set([...(r.gks || []), r.gk1, r.gk2].filter(Boolean))];   // dữ liệu cũ: gk1, gk2
    if (r.vanDap === undefined) r.vanDap = isVanDap(r.hocPhan);
    return r; })
    .sort((x, y) => khoaOf(x.lop) - khoaOf(y.lop) || x.lop.localeCompare(y.lop, "vi") || x.hocPhan.localeCompare(y.hocPhan, "vi"));
}

/** Ngày thi: các ca thi trong năm có tên môn khớp học phần. */
function examDays(hocPhan) {
  const k = norm(hocPhan);
  const days = new Set(Object.values(S.slotsBy).flat().filter((s) => s.mon && (norm(s.mon).includes(k) || k.includes(norm(s.mon)))).map((s) => s.date));
  return [...days].sort().map(dmOf).join(", ");
}

/** Khoá của lớp: "SPA K13A" → 13; không rõ → 99 (xếp cuối). */
const khoaOf = (lop) => Number(String(lop).match(/k\s*(\d{2})/i)?.[1] || 99);
/** Môn vấn đáp: có ca thi cùng tên môn được đánh dấu vấn đáp, hoặc tên môn có "nói / speaking / vấn đáp". */
function isVanDap(hocPhan) {
  const k = norm(hocPhan);
  return /\b(noi|speaking|van dap)\b/.test(k) || Object.values(S.slotsBy).flat().some((s) => s.vanDap && s.mon && (norm(s.mon).includes(k) || k.includes(norm(s.mon))));
}
const phoneOf = (email) => (S.teachersAll || []).find((t) => t.email === email)?.phone || "";
const nameOf = (email) => S.roster.find((r) => r.email === email)?.name || email || "";
const gvs = () => S.roster.filter((r) => allScope() || manageTos().includes(Number(r.to))).sort((a, b) => String(a.name).localeCompare(String(b.name), "vi"));

export const radeBusy = () => !!document.activeElement?.closest?.("#radePage input[type=text]");

const emailOf = (name) => { const k = norm(name); return k ? S.roster.find((r) => norm(r.name) === k)?.email || "" : ""; };
const gkPatch = (gks) => ({ gks, gk1: gks[0] || "", gk2: gks[1] || "" });   // gk1, gk2: giữ cho bản Word và dữ liệu cũ

export function radeHtml() {
  const list = subjects(), people = gvs(), tos = manageTos();
  // Ô gõ tên: gõ vài chữ là trình duyệt gợi ý tên GV (datalist)
  const pick = (r, k, ph) => `<input class="field gvpick" type="text" list="rdGvList" data-rade="${esc(r.id)}" data-k="${k}" value="${k === "raDe" && r.raDe ? esc(nameOf(r.raDe)) : ""}" placeholder="${ph}" autocomplete="off">`;
  const gkCell = (r) => `<div class="gks">${r.gks.map((e) => `<span class="gkchip">${esc(nameOf(e))}<button type="button" data-rdgkdel="${esc(r.id)}" data-e="${esc(e)}" aria-label="Bỏ ${esc(nameOf(e))}">×</button></span>`).join("")}
    ${r.vanDap || r.gks.length < 2 ? pick(r, "gkAdd", r.vanDap ? "+ Thêm giám khảo" : r.gks.length ? "+ Giám khảo 2" : "+ Giám khảo 1") : ""}</div>`;
  const N = 11;
  let tt = 0, lastK = null;
  const done = list.filter((r) => r.raDe && r.gks.length).length, waiting = list.filter((r) => (r.raDe && (r.notified || {}).raDe !== r.raDe) || r.gks.some((e) => !((r.notified || {}).gks || [r.notified?.gk1, r.notified?.gk2]).includes(e))).length;
  const body = list.map((r) => {
    const k = khoaOf(r.lop), head = k !== lastK ? `<tr class="grp"><td colspan="${N}"><b>${k === 99 ? "Khác" : "Khoá " + k}</b></td></tr>` : "";
    lastK = k;
    return head + `<tr>
      <td>${++tt}</td><td><b>${esc(r.hocPhan)}</b></td><td>${esc(r.lop)}</td><td class="small">${esc(r.gvDay) || "—"}</td>
      <td>${pick(r, "raDe", "Gõ tên…")}</td><td>${gkCell(r)}</td>
      <td class="center"><input type="checkbox" data-rade="${esc(r.id)}" data-k="vanDap" ${r.vanDap ? "checked" : ""} aria-label="Vấn đáp"></td>
      <td class="small">${esc(examDays(r.hocPhan)) || "—"}</td>
      <td><input class="field" type="date" data-rade="${esc(r.id)}" data-k="hanNop" value="${esc(r.hanNop || "")}"></td>
      <td>${r.daNop ? "✔" : ""}</td>
      <td><input class="field" type="text" maxlength="200" data-rade="${esc(r.id)}" data-k="ghiChu" value="${esc(r.ghiChu || "")}" placeholder="${esc(phoneOf(r.raDe))}"></td></tr>`;
  }).join("");
  return `<div class="card" id="radePage"><h2>Phân công ra đề & chấm thi</h2>
    <p class="small">Môn lấy từ <b>Thời khoá biểu</b> của tổ, xếp theo khoá. Ở cột <b>GV ra đề</b> và <b>Giám khảo</b>: gõ vài chữ của tên rồi chọn; app tự lưu. Môn <b>vấn đáp</b> (tick cột Vấn đáp) thêm được nhiều giám khảo.
      Mail báo phân công tự gửi trong vòng 1 giờ (hoặc bấm nút gửi ngay); GV ra đề được nhắc 3 ngày và 1 ngày trước hạn nộp.</p>
    <datalist id="rdGvList">${people.map((g) => `<option value="${esc(g.name)}">${esc(TO_SHORT[g.to] || "")}</option>`).join("")}</datalist>
    <div class="rade-bar">
      <div><label for="rdHk">Học kỳ</label><select class="sel field" id="rdHk">${Object.entries(HK).map(([k, v]) => `<option value="${k}" ${Number(k) === hk ? "selected" : ""}>${v} – ${esc(S.cfg.namHoc || "")}</option>`).join("")}</select></div>
      <div><label for="rdDl">Hạn nộp đề (cho mọi môn)</label><div class="rade-dl"><input class="field" type="date" id="rdDl"><button class="ghost" id="rdDlAll">Áp dụng</button></div></div>
      <div><label for="rdSign">Người ký (cuối bảng)</label><input class="field" type="text" id="rdSign" value="${esc(store.get("gacthi.radeSign") || "")}" placeholder="VD: Lê Tiến"></div>
    </div>
    <p class="small">${list.length} môn · ${done} môn đã có người ra đề và giám khảo${waiting ? ` · <b>${waiting} môn chưa gửi mail</b>` : ""}</p>
    <div class="row"><button class="primary" id="rdMail">Gửi mail báo phân công ngay</button><button class="ghost" id="rdDocx">Xuất Word (.docx)</button></div>
    <div class="err" id="rdErr" role="alert"></div>
    ${list.length ? `<div class="tbl-wrap"><table class="tbl rade-tbl"><thead><tr><th>TT</th><th>Môn</th><th>Lớp</th><th>GV dạy</th><th>GV ra đề</th><th>Giám khảo</th><th>Vấn đáp</th><th>Ngày thi</th><th>Hạn nộp đề</th><th>Đã nộp</th><th>Ghi chú</th></tr></thead><tbody>${body}</tbody></table></div>`
      : `<p class="muted">Chưa có môn nào cho ${esc(HK[hk])}. Môn tự hiện khi có <b>Thời khoá biểu</b> của học kỳ này (trang Thời khoá biểu → nhập file). Hoặc thêm từng môn ở dưới.</p>`}
    <details class="more rade-add"${list.length ? "" : " open"}><summary><b>+ Thêm môn</b> <span class="small">(môn chưa có trong thời khoá biểu)</span></summary>
      <div class="rade-bar">
        <div><label for="rdAddLop">Lớp</label><input class="field" type="text" id="rdAddLop" placeholder="VD: SPA K13A" maxlength="80"></div>
        <div><label for="rdAddMon">Môn</label><input class="field" type="text" id="rdAddMon" placeholder="VD: Nói 3" maxlength="120"></div>
        <div><label for="rdAddGv">GV dạy</label><input class="field" type="text" id="rdAddGv" list="rdGvList" placeholder="Gõ tên…" autocomplete="off"></div>
        ${tos.length > 1 ? `<div><label for="rdAddTo">Tổ</label><select class="sel field" id="rdAddTo">${tos.map((t) => `<option value="${t}" ${t === S.me.to ? "selected" : ""}>${esc(TO_SHORT[t] || t)}</option>`).join("")}</select></div>` : ""}
      </div>
      <button class="primary" id="rdAdd">Thêm môn</button></details></div>`;
}

async function save(id, patch, row) {
  const r = row || subjects().find((x) => x.id === id);
  if (!r) return;
  const base = { namHoc: S.cfg.namHoc, hk, to: r.to, hocPhan: r.hocPhan, lop: r.lop, gvDay: r.gvDay || "", raDe: r.raDe || "", ...gkPatch(r.gks || []), vanDap: !!r.vanDap, hanNop: r.hanNop || "", ghiChu: r.ghiChu || "", daNop: !!r.daNop };
  await setDoc(doc(db, "rade", id), { ...base, ...patch, by: S.me.email, at: serverTimestamp() }, { merge: true });
}

export function radeChange(e) {
  const t = e.target;
  if (t.id === "rdHk") { hk = Number(t.value); S.render(); return true; }
  if (t.id === "rdSign") { store.set("gacthi.radeSign", t.value.trim()); return true; }
  if (t.dataset.radeMine) { updateDoc(doc(db, "rade", t.dataset.radeMine), { daNop: t.checked }).then(() => toast(t.checked ? "Đã báo nộp đề." : "Đã bỏ đánh dấu.")).catch((er) => toast("Chưa lưu được: " + er.message)); return true; }
  if (!t.dataset.rade) return false;
  const id = t.dataset.rade, k = t.dataset.k, r = subjects().find((x) => x.id === id);
  let patch = { [k]: t.value };
  if (k === "vanDap") patch = { vanDap: t.checked };
  if (k === "raDe" || k === "gkAdd") {
    const em = emailOf(t.value);
    if (t.value.trim() && !em) { toast(`Không có giảng viên tên "${t.value.trim()}". Gõ vài chữ rồi chọn tên trong danh sách gợi ý.`); t.value = k === "raDe" && r?.raDe ? nameOf(r.raDe) : ""; return true; }
    if (k === "gkAdd") { if (!em || r.gks.includes(em)) { t.value = ""; return true; } patch = gkPatch([...r.gks, em]); t.value = ""; }
    else patch = { raDe: em };
    t.blur();
  }
  save(id, patch).then(() => toast("Đã lưu.")).catch((er) => { $("rdErr").textContent = "Chưa lưu được: " + er.message; });
  return true;
}

export function radeClick(e) {
  const t = e.target.closest("button");
  if (!t) return false;
  if (t.dataset.rdgkdel) {
    const r = subjects().find((x) => x.id === t.dataset.rdgkdel);
    if (r) save(r.id, gkPatch(r.gks.filter((x) => x !== t.dataset.e))).then(() => toast("Đã bỏ giám khảo.")).catch((er) => { $("rdErr").textContent = "Chưa lưu được: " + er.message; });
    return true;
  }
  if (t.id === "rdAdd") {
    const lop = $("rdAddLop").value.trim(), hocPhan = $("rdAddMon").value.trim(), gv = $("rdAddGv").value.trim(), to = Number($("rdAddTo")?.value || manageTos()[0]);
    if (!lop || !hocPhan) { $("rdErr").textContent = "Nhập lớp và tên môn."; return true; }
    if (gv && !emailOf(gv)) { $("rdErr").textContent = `Không có giảng viên tên "${gv}".`; return true; }
    const id = `${S.cfg.namHoc}_hk${hk}_${slug(lop)}_${slug(hocPhan)}`;
    save(id, {}, { id, to, lop, hocPhan, gvDay: gv, gks: [], vanDap: isVanDap(hocPhan) }).then(() => { toast(`Đã thêm ${hocPhan} – ${lop}.`); ["rdAddLop", "rdAddMon", "rdAddGv"].forEach((x) => ($(x).value = "")); })
      .catch((er) => { $("rdErr").textContent = "Chưa thêm được: " + er.message; });
    return true;
  }
  if (t.id === "rdDlAll") {
    const v = $("rdDl").value;
    if (!v) { $("rdErr").textContent = "Chọn ngày hạn nộp trước."; return true; }
    Promise.all(subjects().map((r) => save(r.id, { hanNop: v }))).then(() => toast(`Đã đặt hạn nộp ${dmy(v)} cho mọi môn.`)).catch((er) => { $("rdErr").textContent = er.message; });
    return true;
  }
  if (t.id === "rdMail") {
    t.disabled = true; t.textContent = "Đang gửi…";
    post("radeNotify", {}).then((j) => { if (!j.ok) throw new Error(j.error); toast(j.sent ? `Đã gửi ${j.sent} mail.` : "Không có phân công mới cần báo."); })
      .catch((er) => { $("rdErr").textContent = "Chưa gửi được (" + er.message + "). Mail vẫn tự gửi trong vòng 1 giờ."; })
      .finally(() => { t.disabled = false; t.textContent = "Gửi mail báo phân công ngay"; });
    return true;
  }
  if (t.id === "rdDocx") { exportDocx().catch((er) => { $("rdErr").textContent = "Chưa xuất được: " + er.message; }); return true; }
  return false;
}

// ---------------------------------------------------------------- GV: việc của tôi
export function radeMineHtml() {
  const mine = (S.radeMine || []).filter((r) => r.namHoc === S.cfg.namHoc).sort((a, b) => (a.hk - b.hk) || (a.hanNop || "9").localeCompare(b.hanNop || "9"));
  const head = `<div class="card"><h2>Ra đề & chấm thi của tôi</h2><p class="small">Các môn khoa phân công bạn ra đề hoặc chấm thi trong năm học ${esc(S.cfg.namHoc || "")}: môn gì, lớp nào, chấm cùng ai, hạn nộp đề.</p>`;
  if (!mine.length) return head + `<p class="muted">Bạn chưa được phân công ra đề hay chấm thi. Khi tổ trưởng phân công, môn sẽ hiện ở đây và bạn nhận được email.</p></div>`;
  const today = todayIso(), me = S.me.email;
  return head + `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Môn / lớp</th><th>Việc của tôi</th><th>Ra đề</th><th>Giám khảo (chấm cùng)</th><th>Ngày thi</th><th>Hạn nộp đề</th><th>Đã nộp đề</th></tr></thead><tbody>
    ${mine.map((r) => { const gks = [...new Set([...(r.gks || []), r.gk1, r.gk2].filter(Boolean))], isGk = gks.includes(me), isRa = r.raDe === me;
      const roles = [isRa ? "Ra đề" : "", isGk ? (r.vanDap ? "Giám khảo vấn đáp" : "Giám khảo") : ""].filter(Boolean);
      const late = isRa && !r.daNop && r.hanNop && r.hanNop < today;
      return `<tr><td><b>${esc(r.hocPhan)}</b><div class="small">${esc(r.lop)} · ${esc(HK[r.hk] || "")}${r.vanDap ? " · vấn đáp" : ""}</div></td><td><b>${roles.join(", ")}</b></td>
      <td>${isRa ? "<b>Tôi</b>" : esc(nameOf(r.raDe)) || "—"}</td>
      <td>${gks.map((e) => (e === me ? "<b>Tôi</b>" : esc(nameOf(e)))).join(", ") || "—"}</td><td>${esc(examDays(r.hocPhan)) || "—"}</td>
      <td class="${late ? "warnc" : ""}">${r.hanNop ? dmy(r.hanNop) : "—"}</td>
      <td>${isRa ? `<label class="check"><input type="checkbox" data-rade-mine="${esc(r.id)}" ${r.daNop ? "checked" : ""}> Đã nộp</label>` : r.daNop ? "✔" : ""}</td></tr>`; }).join("")}
  </tbody></table></div></div>`;
}

// ---------------------------------------------------------------- Xuất Word theo mẫu "Bảng phân công GV ra đề, chấm thi"
const TITLE = { 1: "SƯ PHẠM", 2: "NGÔN NGỮ ANH", 3: "CƠ BẢN" };
function loadDocx() {
  if (window.docx) return Promise.resolve(window.docx);
  return new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js"; s.onload = () => ok(window.docx); s.onerror = () => no(new Error("không tải được thư viện Word")); document.head.appendChild(s); });
}
async function exportDocx() {
  const D = await loadDocx(), list = subjects(), tos = manageTos();
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, AlignmentType, WidthType, BorderStyle, VerticalMergeType, TableLayoutType } = D;
  const F = "Times New Roman", SZ = 26;
  const p = (text, o = {}) => new Paragraph({ alignment: o.align ?? AlignmentType.CENTER, spacing: { after: o.after ?? 0 }, children: [new TextRun({ text, bold: o.bold, italics: o.italics, font: F, size: o.size || SZ })] });
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, noB = { top: none, bottom: none, left: none, right: none };
  const dxa = (n) => ({ size: n, type: WidthType.DXA });   // khổ A4 trừ lề ≈ 9900 twip
  const head = new Table({ width: dxa(9900), columnWidths: [3700, 6200], layout: TableLayoutType.FIXED, borders: { ...noB, insideHorizontal: none, insideVertical: none }, rows: [new TableRow({ children: [
    new TableCell({ borders: noB, width: dxa(3700), children: [p("TRƯỜNG ĐẠI HỌC ĐỒNG NAI", { size: 24 }), p("KHOA NGOẠI NGỮ", { bold: true, size: 24 })] }),
    new TableCell({ borders: noB, width: dxa(6200), children: [p("CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM", { bold: true, size: 24 }), p("Độc lập - Tự do - Hạnh phúc", { bold: true, size: 24 })] }),
  ] })] });
  const W = [650, 2300, 1100, 1750, 1550, 1550, 1000];   // TT · học phần · ngày thi · ra đề · GK1 · GK2 · ghi chú
  const cell = (text, o = {}) => new TableCell({ columnSpan: o.span, verticalMerge: o.vm, children: [p(text, { bold: o.bold, align: o.align ?? AlignmentType.CENTER })] });
  const rows = [
    new TableRow({ tableHeader: true, children: [cell("TT", { bold: true, vm: VerticalMergeType.RESTART }), cell("Tên học phần/lớp", { bold: true, vm: VerticalMergeType.RESTART }), cell("Ngày thi", { bold: true, vm: VerticalMergeType.RESTART }), cell("Họ tên GV ra đề", { bold: true, vm: VerticalMergeType.RESTART }), cell("Họ tên giám khảo", { bold: true, span: 2 }), cell("Ghi chú", { bold: true, vm: VerticalMergeType.RESTART })] }),
    new TableRow({ tableHeader: true, children: [cell("", { vm: VerticalMergeType.CONTINUE }), cell("", { vm: VerticalMergeType.CONTINUE }), cell("", { vm: VerticalMergeType.CONTINUE }), cell("", { vm: VerticalMergeType.CONTINUE }), cell("GK1", { bold: true }), cell("GK2", { bold: true }), cell("", { vm: VerticalMergeType.CONTINUE })] }),
  ];
  const groups = {}; list.forEach((r) => (groups[r.lop] ||= []).push(r));
  let tt = 0;
  for (const [lop, rs] of Object.entries(groups)) {
    rows.push(new TableRow({ children: [cell(lop, { bold: true, span: 7, align: AlignmentType.LEFT })] }));
    rs.forEach((r) => rows.push(new TableRow({ children: [cell(String(++tt)), cell(r.hocPhan, { align: AlignmentType.LEFT }), cell(examDays(r.hocPhan)), cell(nameOf(r.raDe), { align: AlignmentType.LEFT }), cell(nameOf(r.gks[0]), { align: AlignmentType.LEFT }), cell(r.gks.slice(1).map(nameOf).join(", "), { align: AlignmentType.LEFT }), cell(r.ghiChu || phoneOf(r.raDe))] })));
  }
  const sign = store.get("gacthi.radeSign");
  const docx = new Document({ sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 900 } } }, children: [
    head, p("", { after: 200 }),
    p("BẢNG PHÂN CÔNG" + (tos.length === 1 ? ` – ${TITLE[tos[0]]}` : ""), { bold: true, size: 28 }),
    p("Giảng viên ra đề, chấm thi", { bold: true }),
    p(`${HK[hk]} – ${S.cfg.namHoc || ""}`, { bold: true, after: 200 }),
    new Table({ width: dxa(9900), columnWidths: W, layout: TableLayoutType.FIXED, rows }),
    p("", { after: 200 }),
    new Table({ width: dxa(9900), columnWidths: [4950, 4950], layout: TableLayoutType.FIXED, borders: { ...noB, insideHorizontal: none, insideVertical: none }, rows: [new TableRow({ children: [
      new TableCell({ borders: noB, width: dxa(4950), children: [p("")] }),
      new TableCell({ borders: noB, width: dxa(4950), children: [p("Điều phối Khoa", { bold: true }), p("(Kí, ghi rõ họ tên)", { italics: true, after: 1200 }), p(sign, { bold: true })] }),
    ] })] }),
  ] }] });
  const blob = await Packer.toBlob(docx), a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `Phan-cong-ra-de-cham-thi_HK${hk}_${S.cfg.namHoc || ""}${tos.length === 1 ? "_" + slug(TITLE[tos[0]]) : ""}.docx`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
