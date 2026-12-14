// Phân công ra đề & chấm thi. Mỗi dòng = một học phần của một khoá trong một tổ (gộp các lớp A, B, C…), lấy từ thời khoá biểu.
// Mọi GV xem được phân công toàn khoa; tổ trưởng sửa tổ mình, quản trị / thư ký sửa cả khoa.
// Lưu ở collection "rade"; Apps Script gửi mail khi có người mới được phân công và nhắc trước hạn nộp.
import { doc, setDoc, updateDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db, S, $, esc, toast, todayIso, dmOf, khoaList, caInfo } from "./core.js";
import { post } from "./manage.js";
import { icon } from "./icons.js";

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const dmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
export const HK = { 1: "Học kì I", 2: "Học kì II", 3: "Học kì hè" };
const TO_CHIP = { 1: "SPA", 2: "NNA", 3: "NNCB" };
const TITLE = { 1: "SƯ PHẠM", 2: "NGÔN NGỮ ANH", 3: "CƠ BẢN" };
const store = { get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* bỏ qua */ } } };

/** Khoảng ngày của học kỳ trong năm học "2026-2027": HK I 1/8–31/1, HK II 1/2–30/6, hè 1/7–31/8. */
function hkRange(namHoc, h) {
  const [y1, y2] = String(namHoc || "").split("-").map(Number);
  return { 1: [`${y1}-08-01`, `${y2}-01-31`], 2: [`${y2}-02-01`, `${y2}-06-30`], 3: [`${y2}-07-01`, `${y2}-08-31`] }[h];
}
const hkNow = () => { const m = new Date().getMonth() + 1; return m >= 8 || m === 1 ? 1 : m <= 6 ? 2 : 3; };
let hk = hkNow(), tab = "all";
const editing = new Set();   // các bảng (tổ|khoá) đang mở chế độ sửa

// ---------------------------------------------------------------- Khoá: K13…K16, Cải thiện hè (chỉ HK hè), Lớp mở thêm (HK I, II)
const khoaOf = (lop) => Number(String(lop).match(/k\s*(\d{2})/i)?.[1] || 0);
const khOpts = (h = hk) => (h === 3 ? ["HE"] : [...khoaList().map((n) => "K" + Number(n)), "MT"]);
const khLabel = (k) => (k === "HE" ? "Cải thiện hè" : k === "MT" ? "Lớp mở thêm" : k);
function khoaKey(lop, h) {
  if (h === 3) return "HE";
  if (/mo them|\bmt\b/.test(norm(lop))) return "MT";
  const n = khoaOf(lop);
  return khoaList().map(Number).includes(n) ? "K" + n : "MT";
}
/** "SPA K13A" → "A"; không tách được → "". */
const lopTail = (lop) => String(lop).match(/k\s*\d{2}\s*[-_.]?\s*([a-z]{1,2}\d?)\s*$/i)?.[1]?.toUpperCase() || "";
function lopTxt(lops, kh) {
  const tails = lops.map(lopTail);
  if (kh.startsWith("K") && tails.every(Boolean)) return `${kh} ${[...new Set(tails)].sort().join(", ")}`;
  return lops.join(", ");
}
const tailsOf = (rs, kh) => uniq(rs.flatMap((r) => (r.lop.startsWith(kh + " ") ? r.lop.slice(kh.length + 1).split(", ") : []))).sort();

// ---------------------------------------------------------------- Dữ liệu
const nameOf = (email) => S.roster.find((r) => r.email === email)?.name || email || "";
const emailOf = (name) => { const k = norm(name); return k ? S.roster.find((r) => norm(r.name) === k)?.email || "" : ""; };
const phoneOf = (email) => (S.teachersAll || []).find((t) => t.email === email)?.phone || "";
export const canEditTo = (to) => !!(S.me?.admin || S.me?.mod || (S.me?.leadTo && Number(S.me.leadTo) === Number(to)));
const editTos = () => [1, 2, 3].filter(canEditTo);
const uniq = (a) => [...new Set(a.filter(Boolean))];
const gkLists = (r) => {   // dữ liệu cũ: gks / gk1 / gk2
  if (r.gk1s || r.gk2s) return [r.gk1s || [], r.gk2s || []];
  const all = uniq([...(r.gks || []), r.gk1, r.gk2]);
  return [all.slice(0, 1), all.slice(1)];
};

/** Môn tự sinh từ TKB (quản lý mới tải TKB toàn khoa) + các phân công đã lưu. */
function subjects() {
  const [a, b] = hkRange(S.cfg.namHoc, hk) || ["", "9999"], m = new Map();
  (S.tkbAll || []).filter((t) => [1, 2, 3].includes(Number(t.to)) && t.hocPhan && t.lop && (!t.denNgay || t.denNgay >= a) && (!t.tuNgay || t.tuNgay <= b)).forEach((t) => {
    const to = Number(t.to), kh = khoaKey(t.lop, hk), id = `${S.cfg.namHoc}_hk${hk}_t${to}_${kh.toLowerCase()}_${slug(t.hocPhan)}`;
    if (!m.has(id)) m.set(id, { id, to, khoa: kh, hocPhan: t.hocPhan.trim(), lops: new Set(), day: new Set() });
    m.get(id).lops.add(t.lop.trim());
    if (t.name || t.email) m.get(id).day.add(t.name || nameOf(t.email));
  });
  const saved = new Map((S.rade || []).filter((r) => r.namHoc === S.cfg.namHoc && r.hk === hk).map((r) => [r.id, r]));
  saved.forEach((r, id) => { if (!m.has(id)) m.set(id, { id, to: Number(r.to), khoa: r.khoa || khoaKey(r.lop || "", hk), hocPhan: r.hocPhan, lops: new Set(), day: new Set() }); });
  const order = khOpts();
  return [...m.values()].map((s) => {
    const sv = saved.get(s.id) || {}, r = { ...sv, ...s };
    r.lop = s.lops.size ? lopTxt([...s.lops], s.khoa) : sv.lop || "";
    r.gvDay = s.day.size ? [...s.day].join(", ") : sv.gvDay || "";
    [r.gk1s, r.gk2s] = gkLists(sv);
    if (sv.vanDap === undefined) r.vanDap = isVanDap(r.hocPhan);
    return r;
  }).sort((x, y) => x.to - y.to || order.indexOf(x.khoa) - order.indexOf(y.khoa) || x.hocPhan.localeCompare(y.hocPhan, "vi"));
}

/** Ngày thi tự tìm: các ca thi trong năm có tên môn khớp học phần. */
function examDays(hocPhan) {
  const k = norm(hocPhan);
  const days = new Set(Object.values(S.slotsBy).flat().filter((s) => s.mon && (norm(s.mon).includes(k) || k.includes(norm(s.mon)))).map((s) => s.date));
  return [...days].sort().map(dmOf).join(", ");
}
function isVanDap(hocPhan) {
  const k = norm(hocPhan);
  return /\b(noi|speaking|van dap)\b/.test(k) || Object.values(S.slotsBy).flat().some((s) => s.vanDap && s.mon && (norm(s.mon).includes(k) || k.includes(norm(s.mon))));
}
const notes = () => [1, 2, 3, 4].map((c) => `Ca ${c} – ${caInfo(c).start.replace(":", "h")}`).concat(["Làm bài tiểu luận", "Vấn đáp"]);

// ---------------------------------------------------------------- Bộ lọc (nhớ trên máy): lưu các ô BỎ chọn để tổ / khoá mới mặc định được chọn
const filt = () => { try { const f = JSON.parse(store.get("gacthi.radeOff")); return { to: f?.to || [], kh: f?.kh || [] }; } catch { return { to: [], kh: [] }; } };
const setFilt = (f) => store.set("gacthi.radeOff", JSON.stringify(f));

export const radeBusy = () => !!document.activeElement?.closest?.("#radePage input[type=text]");

export const radeSubtitle = () => (S.me?.admin || S.me?.mod ? "Xem và chỉnh sửa phân công của cả 3 tổ."
  : S.me?.leadTo ? `Xem phân công toàn khoa. Bạn có thể chỉnh sửa phân công của tổ ${TO_CHIP[S.me.leadTo]}.`
  : "Giảng viên trong Khoa có thể xem phân công của tất cả các tổ.");

/** Nút trên đầu trang (cạnh tiêu đề): chỉ người được sửa. */
export const radeActs = () => (editTos().length ? `<button id="rdDocx">${icon("download")} Xuất Word</button><button class="primary" id="rdAddOpen">+ Thêm môn</button>` : "");

export function radeHtml() {
  const tabs = `<div class="rd-tabs" role="tablist"><button role="tab" class="${tab === "all" ? "on" : ""}" data-rdtab="all">Toàn khoa</button><button role="tab" class="${tab === "mine" ? "on" : ""}" data-rdtab="mine">Của tôi</button></div>`;
  const hkSel = `<div class="rd-f-hk"><label for="rdHk">Học kỳ</label><select class="sel field" id="rdHk">${Object.entries(HK).map(([k, v]) => `<option value="${k}" ${Number(k) === hk ? "selected" : ""}>${v} – ${esc(S.cfg.namHoc || "")}</option>`).join("")}</select></div>`;
  return `<div id="radePage">${tabs}${tab === "mine" ? mineHtml(hkSel) : allHtml(hkSel)}</div>`;
}
export const radeMineHtml = radeHtml;

function allHtml(hkSel) {
  const f = filt(), opts = khOpts(), list = subjects();
  const chip = (kind, v, label) => { const on = !f[kind].includes(String(v)); return `<label class="fchip ${on ? "on" : ""}"><input type="checkbox" data-rdf="${kind}" value="${esc(String(v))}" ${on ? "checked" : ""}> ${esc(label)}</label>`; };
  const allBtn = (kind, vals) => `<button type="button" class="linkbtn" data-rdall="${kind}">${vals.every((v) => !f[kind].includes(String(v))) ? "Bỏ chọn" : "Chọn tất cả"}</button>`;
  const filters = `<div class="card rd-filter">${hkSel}
    <div class="rd-f-grp"><div class="rd-f-h"><b>Tổ</b>${allBtn("to", [1, 2, 3])}</div><div class="fchips">${[1, 2, 3].map((t) => chip("to", t, TO_CHIP[t])).join("")}</div></div>
    <div class="rd-f-grp"><div class="rd-f-h"><b>Khoá học</b>${allBtn("kh", opts)}</div><div class="fchips">${opts.map((k) => chip("kh", k, khLabel(k))).join("")}</div></div></div>`;
  const shown = list.filter((r) => !f.to.includes(String(r.to)) && !f.kh.includes(r.khoa));
  const groups = new Map();
  shown.forEach((r) => { const g = `${r.to}|${r.khoa}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });
  const mgr = editTos().length;
  const waiting = mgr ? shown.filter((r) => canEditTo(r.to) && ((r.raDe && (r.notified || {}).raDe !== r.raDe) || uniq([...r.gk1s, ...r.gk2s]).some((e) => !((r.notified || {}).gks || []).includes(e)))).length : 0;
  const head = `<div class="rd-sec"><h3>Bảng phân công toàn khoa</h3><span class="small muted">${groups.size} bảng · ${shown.length} học phần</span>
    ${mgr ? `<span class="grow"></span><label class="rd-sign small">Người ký bản Word <input class="field" type="text" id="rdSign" value="${esc(store.get("gacthi.radeSign") || "")}" placeholder="VD: Lê Tiến"></label>
    <button id="rdMail">${icon("mail")} Gửi mail báo phân công${waiting ? ` (${waiting})` : ""}</button>` : ""}</div><div class="err" id="rdErr" role="alert"></div>`;
  const body = groups.size ? [...groups].map(([g, rs]) => tableHtml(g, rs)).join("")
    : `<div class="card"><p class="muted">Chưa có phân công nào cho ${esc(HK[hk])} trong các tổ / khoá đang chọn.${mgr ? " Môn tự hiện khi có <b>Thời khoá biểu</b> của học kỳ này, hoặc bấm <b>+ Thêm môn</b>." : ""}</p></div>`;
  return filters + head + body + (mgr ? addHtml() : "") + `<datalist id="rdGvList">${[...S.roster].sort((a, b) => String(a.name).localeCompare(String(b.name), "vi")).map((g) => `<option value="${esc(g.name)}">${esc(TO_CHIP[g.to] || "")}</option>`).join("")}</datalist>
    <datalist id="rdNoteList">${notes().map((n) => `<option value="${esc(n)}">`).join("")}</datalist>`;
}

function tableHtml(g, rs) {
  const [to, kh] = g.split("|"), can = canEditTo(to), ed = can && editing.has(g), me = S.me.email, tails = tailsOf(rs, kh);
  const nm = (e) => `<span class="${e === me ? "rd-me" : ""}">${esc(nameOf(e))}</span>`;
  const names = (a) => (a.length ? a.map(nm).join("<br>") : `<span class="muted">—</span>`);
  const pick = (r, k, ph, val = "") => `<input class="field gvpick" type="text" list="rdGvList" data-rade="${esc(r.id)}" data-k="${k}" value="${esc(val)}" placeholder="${ph}" autocomplete="off">`;
  const chips = (r, k, a) => `<div class="gks">${a.map((e) => `<span class="gkchip">${esc(nameOf(e))}<button type="button" data-rdgkdel="${esc(r.id)}" data-k="${k}" data-e="${esc(e)}" aria-label="Bỏ ${esc(nameOf(e))}">×</button></span>`).join("")}
    ${pick(r, k + "Add", a.length ? "+ Thêm" : "Gõ tên…")}</div>`;
  const day = (r) => (r.ngayThi ? `<b>${dmy(r.ngayThi)}</b>${r.thiNote ? `<div class="small muted">${esc(r.thiNote)}</div>` : ""}`
    : r.thiNote ? `<span class="small">${esc(r.thiNote)}</span>` : examDays(r.hocPhan) ? `<span class="small">${esc(examDays(r.hocPhan))}</span><div class="small muted">theo lịch thi</div>` : `<span class="muted">—</span>`);
  const row = (r, i) => (ed ? `<tr>
      <td class="c">${i + 1}</td>
      <td class="rd-hp"><b>${esc(r.hocPhan)}</b><div class="small muted">${esc(r.lop)}</div>
        <label class="rd-vd"><input type="checkbox" data-rade="${esc(r.id)}" data-k="vanDap" ${r.vanDap ? "checked" : ""}> Vấn đáp</label></td>
      <td class="rd-day"><input class="field" type="date" data-rade="${esc(r.id)}" data-k="ngayThi" value="${esc(r.ngayThi || "")}" aria-label="Ngày thi">
        <input class="field" type="text" list="rdNoteList" maxlength="60" data-rade="${esc(r.id)}" data-k="thiNote" value="${esc(r.thiNote || "")}" placeholder="Ca / hình thức" aria-label="Ca thi hoặc hình thức"></td>
      <td>${pick(r, "raDe", "Gõ tên…", r.raDe ? nameOf(r.raDe) : "")}</td>
      <td>${chips(r, "gk1", r.gk1s)}</td><td>${chips(r, "gk2", r.gk2s)}</td>
      <td><input class="field" type="text" maxlength="200" data-rade="${esc(r.id)}" data-k="ghiChu" value="${esc(r.ghiChu || "")}" placeholder="${esc(phoneOf(r.raDe)) || "Ghi chú"}" aria-label="Ghi chú"></td></tr>`
    : `<tr>
      <td class="c">${i + 1}</td>
      <td class="rd-hp"><b>${esc(r.hocPhan)}</b>${r.vanDap ? ` <span class="pill warn">Vấn đáp</span>` : ""}<div class="small muted">${esc(r.lop)}</div></td>
      <td class="c" data-l="Ngày thi">${day(r)}</td>
      <td class="c" data-l="Ra đề">${r.raDe ? nm(r.raDe) + (r.daNop ? `<div class="small ok-t">✓ đã nộp đề</div>` : "") : `<span class="muted">—</span>`}</td>
      <td class="c" data-l="GK1">${names(r.gk1s)}</td><td class="c" data-l="GK2">${names(r.gk2s)}</td>
      ${r.ghiChu ? `<td class="small" data-l="Ghi chú">${esc(r.ghiChu)}</td>` : "<td></td>"}</tr>`);
  const dl = uniq(rs.map((r) => r.hanNop))[0] || "";
  const act = !can ? `<span class="pill">Chỉ xem</span>` : `<button class="primary" data-rdedit="${esc(g)}">${icon(ed ? "checkCircle" : "pencil")} ${ed ? "Xong" : "Sửa phân công"}</button>`;
  return `<section class="card flush rd-tb ${ed ? "is-ed" : ""}">
    <div class="rd-tb-h"><h3>${esc(TO_CHIP[to])} ${esc(khLabel(kh))}</h3>${tails.length ? `<span class="small muted">Lớp ${esc(tails.join(", "))}</span>` : ""}<span class="grow"></span><span class="small muted">${rs.length} học phần</span>${act}</div>
    ${ed ? `<div class="rd-tb-bar"><label>Hạn nộp đề cho cả bảng <input class="field" type="date" data-rdgdl="${esc(g)}" value="${esc(dl)}"></label><span class="small muted">Gõ vài chữ tên GV rồi chọn trong danh sách. Tự lưu.</span></div>` : ""}
    <div class="tbl-wrap"><table class="rd-t"><thead><tr><th rowspan="2">TT</th><th rowspan="2" class="l">Tên học phần / lớp</th><th rowspan="2">Ngày thi</th><th rowspan="2">Họ tên GV ra đề</th><th colspan="2">Họ tên giám khảo</th><th rowspan="2">Ghi chú</th></tr><tr><th>GK1</th><th>GK2</th></tr></thead>
    <tbody>${rs.map(row).join("")}</tbody></table></div></section>`;
}

function addHtml() {
  const tos = editTos();
  return `<details class="card rade-add" id="rdAddBox"><summary><b>+ Thêm môn</b> <span class="small">(môn chưa có trong thời khoá biểu)</span></summary>
    <div class="rade-bar">
      ${tos.length > 1 ? `<div><label for="rdAddTo">Tổ</label><select class="sel field" id="rdAddTo">${tos.map((t) => `<option value="${t}" ${t === S.me.to ? "selected" : ""}>${TO_CHIP[t]}</option>`).join("")}</select></div>` : ""}
      <div><label for="rdAddKh">Khoá</label><select class="sel field" id="rdAddKh">${khOpts().map((k) => `<option value="${k}">${esc(khLabel(k))}</option>`).join("")}</select></div>
      <div><label for="rdAddMon">Học phần</label><input class="field" type="text" id="rdAddMon" placeholder="VD: Nói 3" maxlength="120"></div>
      <div><label for="rdAddLop">Lớp</label><input class="field" type="text" id="rdAddLop" placeholder="VD: A, B hoặc tên lớp" maxlength="80"></div>
    </div>
    <button class="primary" id="rdAdd">Thêm môn</button></details>`;
}

// ---------------------------------------------------------------- Lưu
async function save(id, patch, row) {
  const r = row || subjects().find((x) => x.id === id);
  if (!r) return;
  const gk1s = patch.gk1s || r.gk1s || [], gk2s = patch.gk2s || r.gk2s || [];
  const base = { namHoc: S.cfg.namHoc, hk, to: Number(r.to), khoa: r.khoa, hocPhan: r.hocPhan, lop: r.lop || "", gvDay: r.gvDay || "", raDe: r.raDe || "",
    vanDap: !!r.vanDap, ngayThi: r.ngayThi || "", thiNote: r.thiNote || "", hanNop: r.hanNop || "", ghiChu: r.ghiChu || "", daNop: !!r.daNop };
  const sv = (S.rade || []).find((x) => x.id === id), exists = !!sv, gk = { gk1s, gk2s, gks: uniq([...gk1s, ...gk2s]), gk1: gk1s[0] || "", gk2: gk2s[0] || "" };
  // Đã có tài liệu: chỉ ghi trường vừa sửa (không đè thay đổi của người khác); tài liệu mới: ghi đủ
  const data = exists ? { lop: base.lop, gvDay: base.gvDay, khoa: base.khoa, ...patch, ...(patch.gk1s || patch.gk2s || !sv.gk1s ? gk : {}) } : { ...base, ...patch, ...gk };
  await setDoc(doc(db, "rade", id), { ...data, by: S.me.email, at: serverTimestamp() }, { merge: true });
}
const fail = (er) => { const e = $("rdErr"); if (e) e.textContent = "Chưa lưu được: " + er.message; else toast("Chưa lưu được: " + er.message); };

export function radeChange(e) {
  const t = e.target;
  if (t.id === "rdHk") { hk = Number(t.value); S.render(); return true; }
  if (t.id === "rdSign") { store.set("gacthi.radeSign", t.value.trim()); return true; }
  if (t.dataset.rdf) { const f = filt(), k = t.dataset.rdf; f[k] = t.checked ? f[k].filter((x) => x !== t.value) : uniq([...f[k], t.value]); setFilt(f); S.render(); return true; }
  if (t.dataset.radeMine) { updateDoc(doc(db, "rade", t.dataset.radeMine), { daNop: t.checked }).then(() => toast(t.checked ? "Đã báo nộp đề." : "Đã bỏ đánh dấu.")).catch(fail); return true; }
  if (t.dataset.rdgdl) {
    const v = t.value, rs = subjects().filter((r) => `${r.to}|${r.khoa}` === t.dataset.rdgdl);
    Promise.all(rs.map((r) => save(r.id, { hanNop: v }, r))).then(() => toast(v ? `Đã đặt hạn nộp ${dmy(v)} cho ${rs.length} học phần.` : "Đã bỏ hạn nộp.")).catch(fail);
    return true;
  }
  if (!t.dataset.rade) return false;
  const id = t.dataset.rade, k = t.dataset.k, r = subjects().find((x) => x.id === id);
  if (!r) return true;
  let patch = { [k]: t.value.trim() };
  if (k === "vanDap") patch = { vanDap: t.checked };
  if (k === "raDe" || k === "gk1Add" || k === "gk2Add") {
    const em = emailOf(t.value);
    if (t.value.trim() && !em) { toast(`Không có giảng viên tên "${t.value.trim()}". Gõ vài chữ rồi chọn tên trong danh sách gợi ý.`); t.value = k === "raDe" && r.raDe ? nameOf(r.raDe) : ""; return true; }
    if (k === "raDe") patch = { raDe: em };
    else { const lk = k === "gk1Add" ? "gk1s" : "gk2s"; t.value = ""; if (!em || r[lk].includes(em)) return true; patch = { [lk]: [...r[lk], em] }; }
    t.blur();
  }
  save(id, patch, r).then(() => toast("Đã lưu.")).catch(fail);
  return true;
}

export function radeClick(e) {
  const t = e.target.closest("button");
  if (!t) return false;
  if (t.dataset.rdtab) { tab = t.dataset.rdtab; S.render(); return true; }
  if (t.dataset.rdall) {
    const f = filt(), k = t.dataset.rdall, vals = k === "to" ? ["1", "2", "3"] : khOpts();
    f[k] = vals.every((v) => !f[k].includes(v)) ? uniq([...f[k], ...vals]) : f[k].filter((v) => !vals.includes(v));
    setFilt(f); S.render(); return true;
  }
  if (t.dataset.rdedit) { const g = t.dataset.rdedit; if (editing.has(g)) editing.delete(g); else editing.add(g); S.render(); return true; }
  if (t.dataset.rdgkdel) {
    const r = subjects().find((x) => x.id === t.dataset.rdgkdel), lk = t.dataset.k + "s";
    if (r) save(r.id, { [lk]: r[lk].filter((x) => x !== t.dataset.e) }, r).then(() => toast("Đã bỏ giám khảo.")).catch(fail);
    return true;
  }
  if (t.id === "rdAddOpen") {
    if (tab !== "all") { tab = "all"; S.render(); }
    const d = $("rdAddBox"); if (!d) return true;
    d.open = true; d.scrollIntoView({ behavior: "smooth", block: "center" }); $("rdAddMon").focus({ preventScroll: true }); return true;
  }
  if (t.id === "rdAdd") {
    const to = Number($("rdAddTo")?.value || editTos()[0]), kh = $("rdAddKh").value, hocPhan = $("rdAddMon").value.trim(), lopIn = $("rdAddLop").value.trim();
    if (!hocPhan) { $("rdErr").textContent = "Nhập tên học phần."; return true; }
    const id = `${S.cfg.namHoc}_hk${hk}_t${to}_${kh.toLowerCase()}_${slug(hocPhan)}`;
    const letters = /^[a-z]{1,2}\d?(\s*,\s*[a-z]{1,2}\d?)*$/i.test(lopIn);
    const lop = !lopIn ? (kh.startsWith("K") ? kh : "") : kh.startsWith("K") && letters ? `${kh} ${lopIn.toUpperCase().split(/\s*,\s*/).sort().join(", ")}` : lopIn;
    save(id, {}, { id, to, khoa: kh, hocPhan, lop, gk1s: [], gk2s: [], vanDap: isVanDap(hocPhan) })
      .then(() => { toast(`Đã thêm ${hocPhan}.`); editing.add(`${to}|${kh}`); const f = filt(); f.to = f.to.filter((x) => x !== String(to)); f.kh = f.kh.filter((x) => x !== kh); setFilt(f); S.render(); })
      .catch(fail);
    return true;
  }
  if (t.id === "rdMail") {
    t.disabled = true; const old = t.innerHTML; t.textContent = "Đang gửi…";
    post("radeNotify", {}).then((j) => { if (!j.ok) throw new Error(j.error); toast(j.sent ? `Đã gửi ${j.sent} mail.` : "Không có phân công mới cần báo."); })
      .catch((er) => { $("rdErr").textContent = "Chưa gửi được (" + er.message + "). Mail vẫn tự gửi trong vòng 1 giờ."; })
      .finally(() => { t.disabled = false; t.innerHTML = old; });
    return true;
  }
  if (t.id === "rdDocx") { exportAll().catch((er) => toast("Chưa xuất được: " + er.message)); return true; }
  return false;
}

// ---------------------------------------------------------------- GV: việc của tôi
function mineHtml(hkSel) {
  const me = S.me.email, today = todayIso();
  const mine = (S.radeMine || []).filter((r) => r.namHoc === S.cfg.namHoc && r.hk === hk).sort((a, b) => (a.hanNop || "9").localeCompare(b.hanNop || "9"));
  const sel = `<div class="card rd-filter">${hkSel}</div><h3 class="sec-h">Phân công của tôi</h3>`;
  if (!mine.length) return sel + `<div class="card"><p class="muted">Chưa được phân công ra đề hay chấm thi trong ${esc(HK[hk])}.</p></div>`;
  return sel + `<div class="card flush"><div class="tbl-wrap"><table class="list rade-mine"><thead><tr><th>Môn · Lớp</th><th>Vai trò</th><th>Hạn nộp đề</th><th>Ngày thi</th><th>Tình trạng</th></tr></thead><tbody>
    ${mine.map((r) => { const [g1, g2] = gkLists(r), gks = uniq([...g1, ...g2]), isGk = gks.includes(me), isRa = r.raDe === me;
      const late = isRa && !r.daNop && r.hanNop && r.hanNop < today;
      const others = [!isRa && r.raDe ? "Ra đề: " + nameOf(r.raDe) : "", gks.filter((e) => e !== me).length ? (isGk ? "Chấm cùng: " : "Giám khảo: ") + gks.filter((e) => e !== me).map(nameOf).join(", ") : ""].filter(Boolean).join(" · ");
      const st = isRa ? `<span class="pill ${r.daNop ? "ok" : late ? "bad" : "warn"}">${r.daNop ? "Đã nộp" : late ? "Trễ hạn" : "Chưa nộp"}</span>
          <label class="check rm-done"><input type="checkbox" data-rade-mine="${esc(r.id)}" ${r.daNop ? "checked" : ""}> Đã nộp đề</label>`
        : r.vanDap ? `<span class="pill warn">Vấn đáp</span>` : `<span class="pill ${r.daNop ? "ok" : ""}">${r.daNop ? "Đã có đề" : "Chờ đề"}</span>`;
      const day = r.ngayThi ? dmy(r.ngayThi) + (r.thiNote ? ` (${r.thiNote})` : "") : r.thiNote || examDays(r.hocPhan) || "—";
      return `<tr><td class="rm-mon"><b>${esc(r.hocPhan)}</b><div class="small">${esc(TO_CHIP[r.to] || "")} · ${esc(r.lop || "")}</div>${others ? `<div class="small muted">${esc(others)}</div>` : ""}</td>
      <td class="rm-role">${isRa ? `<span class="pill info">Ra đề</span> ` : ""}${isGk ? `<span class="pill">${r.vanDap ? "Giám khảo vấn đáp" : "Giám khảo"}</span>` : ""}</td>
      <td class="rm-dl ${late ? "warnc" : ""}"><span class="rm-lbl">Hạn nộp đề: </span>${r.hanNop ? dmy(r.hanNop) : "—"}</td>
      <td class="rm-day"><span class="rm-lbl">Ngày thi: </span>${esc(day)}</td>
      <td class="rm-st">${st}</td></tr>`; }).join("")}
  </tbody></table></div></div>`;
}

// ---------------------------------------------------------------- Xuất Word theo mẫu "Bảng phân công GV ra đề, chấm thi": mỗi tổ một file, gồm mọi khoá
function loadDocx() {
  if (window.docx) return Promise.resolve(window.docx);
  return new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js"; s.onload = () => ok(window.docx); s.onerror = () => no(new Error("không tải được thư viện Word")); document.head.appendChild(s); });
}
async function exportAll() {
  const off = filt().to, all = subjects(), mine = editTos();
  const tos = mine.filter((t) => (mine.length === 1 || !off.includes(String(t))) && all.some((r) => r.to === t));
  if (!tos.length) { toast(`Chưa có môn nào để xuất trong ${HK[hk]}.`); return; }
  for (const to of tos) await exportDocx(to, all.filter((r) => r.to === to));
  toast(tos.length > 1 ? `Đã tải ${tos.length} file Word (mỗi tổ một file).` : "Đã tải file Word.");
}
async function exportDocx(to, list) {
  const D = await loadDocx();
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, AlignmentType, WidthType, BorderStyle, VerticalMergeType, TableLayoutType, VerticalAlign } = D;
  const F = "Times New Roman", SZ = 26;
  const p = (text, o = {}) => new Paragraph({ alignment: o.align ?? AlignmentType.CENTER, spacing: { after: o.after ?? 0, before: o.before ?? 0 }, children: [new TextRun({ text, bold: o.bold, italics: o.italics, font: F, size: o.size || SZ })] });
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, noB = { top: none, bottom: none, left: none, right: none };
  const dxa = (n) => ({ size: n, type: WidthType.DXA });   // khổ A4 trừ lề ≈ 9900 twip
  const noLine = { ...noB, insideHorizontal: none, insideVertical: none };
  const head = new Table({ width: dxa(9900), columnWidths: [3700, 6200], layout: TableLayoutType.FIXED, borders: noLine, rows: [new TableRow({ children: [
    new TableCell({ borders: noB, width: dxa(3700), children: [p("TRƯỜNG ĐẠI HỌC ĐỒNG NAI", { size: 24 }), p("KHOA NGOẠI NGỮ", { bold: true, size: 24 })] }),
    new TableCell({ borders: noB, width: dxa(6200), children: [p("CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM", { bold: true, size: 24 }), p("Độc lập - Tự do - Hạnh phúc", { bold: true, size: 24 })] }),
  ] })] });
  const W = [650, 2300, 1400, 1650, 1450, 1450, 1000];   // TT · học phần · ngày thi · ra đề · GK1 · GK2 · ghi chú
  const cell = (lines, o = {}) => new TableCell({ columnSpan: o.span, verticalMerge: o.vm, verticalAlign: VerticalAlign.CENTER,
    children: (Array.isArray(lines) ? (lines.length ? lines : [""]) : [lines]).map((t) => p(t, { bold: o.bold, align: o.align ?? AlignmentType.CENTER })) });
  const R = VerticalMergeType.RESTART, C = VerticalMergeType.CONTINUE;
  const headRows = () => [
    new TableRow({ tableHeader: true, children: [cell("TT", { bold: true, vm: R }), cell("Tên học phần/lớp", { bold: true, vm: R }), cell("Ngày thi", { bold: true, vm: R }), cell("Họ tên GV ra đề", { bold: true, vm: R }), cell("Họ tên giám khảo", { bold: true, span: 2 }), cell("Ghi chú", { bold: true, vm: R })] }),
    new TableRow({ tableHeader: true, children: [cell("", { vm: C }), cell("", { vm: C }), cell("", { vm: C }), cell("", { vm: C }), cell("GK1", { bold: true }), cell("GK2", { bold: true }), cell("", { vm: C })] }),
  ];
  const groups = new Map(); list.forEach((r) => { if (!groups.has(r.khoa)) groups.set(r.khoa, []); groups.get(r.khoa).push(r); });
  const body = [];
  for (const [kh, rs] of groups) {
    const tails = tailsOf(rs, kh);
    body.push(p(`${TO_CHIP[to]} ${khLabel(kh)}${tails.length ? ` (${tails.join(", ")})` : ""}`, { bold: true, align: AlignmentType.LEFT, before: 200, after: 80 }));
    body.push(new Table({ width: dxa(9900), columnWidths: W, layout: TableLayoutType.FIXED, rows: [...headRows(), ...rs.map((r, i) => new TableRow({ children: [
      cell(String(i + 1)), cell(kh.startsWith("K") ? r.hocPhan : [r.hocPhan, r.lop].filter(Boolean).join(" – "), { align: AlignmentType.LEFT }),
      cell(r.ngayThi ? [dmy(r.ngayThi), ...(r.thiNote ? [`(${r.thiNote})`] : [])] : r.thiNote ? [`(${r.thiNote})`] : [examDays(r.hocPhan)]),
      cell(nameOf(r.raDe)), cell(r.gk1s.map(nameOf)), cell(r.gk2s.map(nameOf)), cell(r.ghiChu || phoneOf(r.raDe)),
    ] }))] }));
  }
  const sign = store.get("gacthi.radeSign");
  const docx = new Document({ sections: [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1100, right: 900 } } }, children: [
    head, p("", { after: 200 }),
    p(`BẢNG PHÂN CÔNG – ${TITLE[to]}`, { bold: true, size: 28 }),
    p("Giảng viên ra đề, chấm thi", { bold: true }),
    p(`${HK[hk]} – ${String(S.cfg.namHoc || "").replace("-", " - ")}`, { bold: true, after: 120 }),
    ...body,
    p("", { after: 200 }),
    new Table({ width: dxa(9900), columnWidths: [4950, 4950], layout: TableLayoutType.FIXED, borders: noLine, rows: [new TableRow({ children: [
      new TableCell({ borders: noB, width: dxa(4950), children: [p("")] }),
      new TableCell({ borders: noB, width: dxa(4950), children: [p("Điều phối Khoa", { bold: true }), p("(Kí, ghi rõ họ tên)", { italics: true, after: 1200 }), p(sign, { bold: true })] }),
    ] })] }),
  ] }] });
  const blob = await Packer.toBlob(docx), a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${TO_CHIP[to]}_HK${hk}_${S.cfg.namHoc || ""}_Phan-cong-ra-de-cham-thi.docx`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
