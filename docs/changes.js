// Đổi giờ giảng: GV tự ghi lại đổi phòng / nghỉ / về sớm / học online / đổi lịch để khoa làm báo cáo (không cần duyệt).
// Ghi thẳng Firestore (collection "changes"); thư ký khoa (mod) và quản trị xem tất cả và xuất Excel theo mẫu của khoa.
import { collection, doc, deleteDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { addDoc } from "./fsw.js";   // ghi kèm dấu thời gian "u"
import { db, S, $, esc, toast, ask, todayIso, fmtLong, isFaculty, isManager, TO_LABEL, allScope, manageTos, byTen } from "./core.js";
import { myTkbOn, thuOf, THU } from "./tkb.js";
import { icon } from "./icons.js";
import { exportChangesXlsx } from "./xlsx-export.js";

export const TYPES = {
  PHONG: { label: "Đổi phòng", ic: "door", detail: "Phòng mới", ph: "Ví dụ: D104" },
  NGHI: { label: "Nghỉ, dạy bù sau", ic: "pause", detail: "", makeup: true },
  VESOM: { label: "Về sớm / lùi giờ", ic: "clock", detail: "Về sớm bao nhiêu / dạy giờ nào", ph: "Ví dụ: về sớm 30 phút" },
  ONLINE: { label: "Học online", ic: "monitor", detail: "Link phòng học online", ph: "https://meet.google.com/…" },
  DOILICH: { label: "Đổi lịch / dạy bù", ic: "repeat", detail: "Nội dung đổi", ph: "Ví dụ: hoán đổi với GV tiếng Trung", makeup: true },
  KHAC: { label: "Khác", ic: "pencil", detail: "Nội dung", ph: "" },
};
const dmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const whenOf = (c) => (c.denNgay ? `${dmy(c.ngay)} → ${dmy(c.denNgay)}` : dmy(c.ngay));
const atOf = (c) => (c.createdAt?.toDate ? c.createdAt.toDate() : new Date());
const kindText = (c) => `${TYPES[c.type]?.label || c.type}${c.chiTiet ? `: ${c.chiTiet}` : ""}`;
const makeupText = (c) => (c.buBaoSau ? "Báo sau" : dmy(c.buNgay));

let form = { type: "" };                  // loại đang chọn (giữ khi realtime vẽ lại)

const field = (id, label, attrs = "", hint = "") => `<div><label for="${id}">${label}${hint ? ` <span class="small">${hint}</span>` : ""}</label><input class="field" id="${id}" ${attrs}></div>`;

// ---- Điền sẵn từ thời khoá biểu (và các lần đã ghi): theo ngày, và đồng bộ khi sửa một ô
const FIELDS = { cHocPhan: "hocPhan", cLop: "lop", cTiet: "tiet", cPhong: "phong" };
const sources = () => [...(S.tkbMine || []), ...(S.changesMine || [])];
const n = (s) => String(s || "").normalize("NFC").toLowerCase().replace(/\s+/g, "");
const uniq = (k) => [...new Set(sources().map((x) => x[k]).filter(Boolean))];
const datalists = () => [["dlHp", "hocPhan"], ["dlLop", "lop"], ["dlTiet", "tiet"], ["dlPhong", "phong"]]
  .map(([id, k]) => `<datalist id="${id}">${uniq(k).map((v) => `<option value="${esc(v)}">`).join("")}</datalist>`).join("");
function fill(x) { for (const [id, k] of Object.entries(FIELDS)) if ($(id)) $(id).value = x[k] || ""; }
let slotsOfDay = [];
/** Chọn ngày: tìm các buổi dạy của tôi trong thời khoá biểu đúng thứ đó; một buổi thì điền luôn, nhiều buổi thì cho chọn. */
function fillFromDate() {
  const box = $("cSlots"), iso = $("cNgay")?.value; if (!box || !iso) return;
  slotsOfDay = myTkbOn(iso);
  if (!(S.tkbMine || []).length) { box.innerHTML = ""; return; }
  if (!slotsOfDay.length) { box.innerHTML = `<p class="small">${THU[thuOf(iso)]} ${iso.split("-").reverse().join("/")}: thời khoá biểu không có buổi dạy nào của bạn. Hãy nhập tay.</p>`; return; }
  const cur = slotsOfDay.findIndex((x) => Object.entries(FIELDS).every(([id, k]) => n($(id).value) === n(x[k])));
  const pick = cur >= 0 ? cur : 0;
  if (cur < 0) fill(slotsOfDay[0]);
  box.innerHTML = slotsOfDay.length > 1 ? `<p class="small" style="margin:4px 0">Ngày này bạn có ${slotsOfDay.length} buổi dạy, chọn buổi cần ghi:</p><div class="chips">${slotsOfDay.map((x, i) =>
    `<button type="button" class="chip ${i === pick ? "on" : ""}" data-slot="${i}">Tiết ${esc(x.tiet)} · ${esc(x.hocPhan)} · ${esc(x.lop)}</button>`).join("")}</div>`
    : `<p class="small" style="margin:4px 0">✔ Đã điền sẵn theo thời khoá biểu. Sai thì sửa một ô, các ô còn lại tự đổi theo.</p>`;
}
/** Sửa một ô (học phần / lớp / tiết / phòng): tìm buổi dạy khớp, ưu tiên đúng thứ của ngày đã chọn, rồi điền các ô còn lại. */
function syncFrom(id) {
  const k = FIELDS[id], v = n($(id).value); if (!v) return;
  const thu = $("cNgay")?.value ? thuOf($("cNgay").value) : 0;
  const hit = sources().filter((x) => n(x[k]) === v).sort((a, b) => (b.thu === thu) - (a.thu === thu))[0];
  if (hit) for (const [oid, ok] of Object.entries(FIELDS)) if (oid !== id && hit[ok]) $(oid).value = hit[ok];
}
/** Thay đổi trong form Đổi giờ giảng. */
export function changesChange(e) {
  const id = e.target.id;
  if (id === "cNgay") { fillFromDate(); return true; }
  if (FIELDS[id]) { syncFrom(id); return true; }
  return false;
}

function formHtml() {
  const t = TYPES[form.type];
  const recent = [...new Map((S.changesMine || []).map((c) => [`${c.hocPhan}|${c.lop}|${c.tiet}|${c.phong}`, c])).values()].slice(0, 5);
  const types = `<div class="ctypes-w"><div class="ctypes">${Object.entries(TYPES).map(([k, v]) => `<button type="button" class="${form.type === k ? "on" : ""}" data-ctype="${k}"><span class="ctype-ic">${icon(v.ic)}</span>${v.label}</button>`).join("")}</div></div>`;
  if (!t) return `<div class="card"><h2>Bạn muốn ghi lại thay đổi gì?</h2><p class="small">Chỉ để khoa tổng hợp báo cáo, không cần chờ duyệt.</p>${types}</div>`;
  return `<div class="card" id="cform"><h2>Bạn muốn ghi lại thay đổi gì?</h2>${types}
    ${recent.length && !(S.tkbMine || []).length ? `<p class="small" style="margin:14px 0 6px">Dùng lại lớp đã khai:</p><div class="chips">${recent.map((c, i) => `<button type="button" class="chip" data-reuse="${i}">${esc(c.hocPhan)} · ${esc(c.lop)} · tiết ${esc(c.tiet)}</button>`).join("")}</div>` : ""}
    <div class="cgrid">
      ${field("cNgay", "Ngày áp dụng", `type="date" value="${todayIso()}"`)}
      ${field("cDenNgay", "Đến ngày", 'type="date"', "(nếu nhiều buổi)")}
      <div class="span2" id="cSlots"></div>
      ${field("cHocPhan", "Học phần", 'maxlength="120" placeholder="Ví dụ: Viết 3" list="dlHp"')}
      ${field("cLop", "Lớp", 'maxlength="80" placeholder="Ví dụ: DH15NNA-B" list="dlLop"')}
      ${field("cTiet", "Tiết", 'maxlength="20" placeholder="Ví dụ: 1-3" list="dlTiet"')}
      ${field("cPhong", "Phòng đang học", 'maxlength="60" placeholder="Ví dụ: B501" list="dlPhong"')}
      ${datalists()}
      ${t.detail ? `<div class="span2">${field("cChiTiet", t.detail, `maxlength="300" placeholder="${esc(t.ph)}"`)}</div>` : ""}
      <div class="span2">${field("cLyDo", "Lý do", 'maxlength="300" placeholder="Ví dụ: GV có việc, phòng không có máy chiếu…"')}</div>
      ${t.makeup ? `<div class="span2 makeup"><b>Dạy bù</b>
        <label class="check"><input type="checkbox" id="cBaoSau"> Chưa có lịch, báo sau</label>
        <div class="cgrid">${field("cBuNgay", "Ngày dạy bù", 'type="date"')}
          <div><label for="cBuHT">Hình thức</label><select class="sel field" id="cBuHT"><option>Trực tiếp</option><option>Online</option></select></div>
          ${field("cBuPhong", "Phòng dạy bù", 'maxlength="60" placeholder="Ví dụ: C201 hoặc cập nhật sau"')}</div></div>` : ""}
      <div class="span2">${field("cGhiChu", "Ghi chú", 'maxlength="300"', "(tuỳ chọn)")}</div>
    </div>
    <div class="err" id="cErr" role="alert"></div>
    <div class="two"><button type="button" data-ctype="">Huỷ</button><button type="button" class="primary" id="cSend">Ghi nhận</button></div></div>`;
}

const rowHtml = (c, admin) => {
  return `<div class="creq">
    <div class="creq-h"><b class="ic-line"><span class="ic-inline">${icon(TYPES[c.type]?.ic || "pencil")}</span>${esc(kindText(c))}</b></div>
    <div>${admin ? `<b>${esc(c.name)}</b> · ` : ""}${esc(c.hocPhan)} · ${esc(c.lop)} · tiết ${esc(c.tiet)} · phòng ${esc(c.phong || "—")}</div>
    <div class="small">Ngày: <b>${esc(whenOf(c))}</b>${c.lyDo ? ` · Lý do: ${esc(c.lyDo)}` : ""}${TYPES[c.type]?.makeup ? ` · Dạy bù: ${esc(makeupText(c) || "—")}${c.buHinhThuc ? ` (${esc(c.buHinhThuc)}${c.buPhong ? `, ${esc(c.buPhong)}` : ""})` : ""}` : ""}${c.ghiChu ? ` · ${esc(c.ghiChu)}` : ""}</div>
    <div class="creq-a"><span class="small">Ghi lúc ${atOf(c).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" })}</span>
      ${!admin ? `<button class="danger" data-cdel="${esc(c.id)}">Xoá (ghi nhầm)</button>` : ""}</div></div>`;
};

/** Thống kê theo GV: số lần mỗi loại thay đổi (tổ trưởng: tổ mình; thư ký / quản trị: toàn khoa). */
function statsCard(all, scope) {
  if (!all.length) return "";
  const by = new Map();
  for (const c of all) { const g = by.get(c.email) || { name: c.name, total: 0 }; g[c.type] = (g[c.type] || 0) + 1; g.total++; by.set(c.email, g); }
  const keys = Object.keys(TYPES), rows = [...by.values()].sort((a, b) => b.total - a.total || byTen(a.name, b.name));
  const sum = (k) => rows.reduce((a, g) => a + (g[k] || 0), 0);
  return `<div class="card"><h2>Thống kê đổi giờ giảng · ${esc(scope)}</h2>
    <div class="tbl-wrap"><table class="list"><thead><tr><th>Giảng viên</th>${keys.map((k) => `<th>${esc(TYPES[k].label)}</th>`).join("")}<th>Tổng</th></tr></thead>
    <tbody>${rows.map((g) => `<tr><td>${esc(g.name)}</td>${keys.map((k) => `<td>${g[k] || ""}</td>`).join("")}<td><b>${g.total}</b></td></tr>`).join("")}</tbody>
    <tfoot><tr><th>Cộng</th>${keys.map((k) => `<th>${sum(k) || ""}</th>`).join("")}<th>${all.length}</th></tr></tfoot></table></div></div>`;
}

export function changesHtml() {
  const mine = [...(S.changesMine || [])].sort((a, b) => atOf(b) - atOf(a));
  return formHtml() + `<h2 style="margin:18px 0 10px">Tôi đã ghi</h2>` + (mine.map((c) => rowHtml(c, false)).join("") || `<div class="card center muted">Bạn chưa ghi thay đổi nào.</div>`);
}

const val = (id) => ($(id)?.value || "").trim();
async function send() {
  const t = TYPES[form.type];
  const d = { hocPhan: val("cHocPhan"), lop: val("cLop"), tiet: val("cTiet"), phong: val("cPhong"), ngay: val("cNgay"), denNgay: val("cDenNgay"),
    chiTiet: val("cChiTiet"), lyDo: val("cLyDo"), ghiChu: val("cGhiChu"),
    buBaoSau: !!$("cBaoSau")?.checked, buNgay: $("cBaoSau")?.checked ? "" : val("cBuNgay"), buHinhThuc: t.makeup ? val("cBuHT") : "", buPhong: val("cBuPhong") };
  const miss = [["hocPhan", "Học phần"], ["lop", "Lớp"], ["tiet", "Tiết"], ["ngay", "Ngày áp dụng"]].filter(([k]) => !d[k]).map(([, l]) => l);
  if (t.detail && form.type !== "KHAC" && !d.chiTiet) miss.push(t.detail);
  if (miss.length) { $("cErr").textContent = "Còn thiếu: " + miss.join(", ") + "."; return; }
  if (d.denNgay && d.denNgay < d.ngay) { $("cErr").textContent = "\"Đến ngày\" phải sau ngày áp dụng."; return; }
  const btn = $("cSend"); btn.disabled = true;
  try {
    await addDoc(collection(db, "changes"), { ...d, type: form.type, email: S.me.email, name: S.me.name || S.me.email, to: S.me.to || 0, namHoc: S.cfg.namHoc || "", createdAt: serverTimestamp() });
    form = { type: "" }; toast("Đã ghi nhận."); S.render();
  } catch (e) { $("cErr").textContent = "Chưa ghi được (" + (e.code || e.message) + "). Thử lại."; btn.disabled = false; }
}

// Cột "ĐỔI PHÒNG / NGHỈ / VỀ SỚM" viết như trong file của khoa
const colH = (c) => ({ PHONG: `Đổi qua ${c.chiTiet}`, NGHI: "Nghỉ", VESOM: c.chiTiet || "Về sớm", ONLINE: "Học online", DOILICH: c.chiTiet || "Đổi lịch dạy", KHAC: c.chiTiet || "" })[c.type] ?? kindText(c);
async function exportXlsx() {
  const rows = tracked().sort((a, b) => atOf(a) - atOf(b)).map((c, i) => [i + 1, atOf(c).toLocaleDateString("vi-VN"), c.name, c.hocPhan, c.lop, c.tiet, c.phong, colH(c), whenOf(c), c.lyDo,
    TYPES[c.type]?.makeup ? makeupText(c) : "", c.buHinhThuc || "", c.buPhong || "", [c.type === "ONLINE" ? c.chiTiet : "", c.ghiChu].filter(Boolean).join(" · ")]);
  try { await exportChangesXlsx({ namHoc: S.cfg.namHoc || "", rows, scope: allScope() ? "" : `Tổ ${TO_LABEL[manageTos()[0]]}` }); }
  catch { toast("Không tải được thư viện Excel. Kiểm tra mạng rồi thử lại."); }
}

// ---------------------------------------------------------------- Theo dõi đổi lịch dạy (quản trị, thư ký, tổ trưởng)
const normS = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
const tf = { q: "", type: "", from: "", to: "", sort: "at", dir: -1 };
const COLS = [["at", "Ghi lúc"], ["name", "Giảng viên"], ["type", "Loại"], ["hocPhan", "Học phần"], ["lop", "Lớp"], ["tiet", "Tiết"], ["phong", "Phòng"], ["ngay", "Ngày áp dụng"], ["chiTiet", "Nội dung"], ["lyDo", "Lý do"], ["bu", "Dạy bù"]];
const scopeAll = () => (S.changesAll || []).filter((c) => allScope() || manageTos().includes(c.to));
function tracked() {
  const words = normS(tf.q).split(/\s+/).filter(Boolean);
  const key = (c) => (tf.sort === "at" ? atOf(c).getTime() : tf.sort === "type" ? TYPES[c.type]?.label || "" : tf.sort === "bu" ? c.buNgay || "" : String(c[tf.sort] || ""));
  return scopeAll().filter((c) => (!tf.type || c.type === tf.type) && (!tf.from || (c.denNgay || c.ngay) >= tf.from) && (!tf.to || c.ngay <= tf.to)
      && words.every((w) => normS([c.name, c.hocPhan, c.lop, c.tiet, c.phong, c.chiTiet, c.lyDo, c.ghiChu, c.buPhong, TYPES[c.type]?.label, whenOf(c)].join(" ")).includes(w)))
    .sort((a, b) => { const x = key(a), y = key(b); return (typeof x === "number" ? x - y : String(x).localeCompare(String(y), "vi", { numeric: true })) * tf.dir; });
}
function trackRows() {
  const list = tracked();
  return `<p class="small">${list.length} / ${scopeAll().length} ghi nhận</p><div class="tbl-wrap"><table class="list ctrack"><thead><tr>${COLS.map(([k, l]) => `<th><button class="th-sort" data-csort="${k}">${l}${tf.sort === k ? (tf.dir > 0 ? " ▲" : " ▼") : ""}</button></th>`).join("")}</tr></thead><tbody>
    ${list.slice(0, 500).map((c) => `<tr><td class="small">${atOf(c).toLocaleDateString("vi-VN")}</td><td><b>${esc(c.name)}</b></td><td>${esc(TYPES[c.type]?.label || c.type)}</td><td>${esc(c.hocPhan)}</td><td>${esc(c.lop)}</td><td>${esc(c.tiet)}</td><td>${esc(c.phong || "")}</td>
      <td>${esc(whenOf(c))}</td><td>${esc(c.chiTiet || "")}${c.ghiChu ? `<div class="small">${esc(c.ghiChu)}</div>` : ""}</td><td>${esc(c.lyDo || "")}</td>
      <td>${TYPES[c.type]?.makeup ? esc([makeupText(c), c.buHinhThuc, c.buPhong].filter(Boolean).join(" · ") || "—") : ""}</td></tr>`).join("") || `<tr><td colspan="${COLS.length}" class="muted">Không có ghi nhận nào khớp.</td></tr>`}
  </tbody></table></div>`;
}
export function trackHtml() {
  const all = scopeAll(), scope = allScope() ? "Toàn khoa" : `Tổ ${TO_LABEL[manageTos()[0]]}`;
  return statsCard(all, scope) + `<div class="card" id="ctPage"><h2>Theo dõi đổi lịch dạy · ${esc(scope)}</h2>
    <p class="small">Tìm theo tên GV, học phần, lớp, phòng, nội dung, lý do… Bấm tiêu đề cột để sắp xếp.</p>
    <div class="ct-filter">
      <input class="field" id="ctQ" type="search" placeholder="Ví dụ: Diệp D104, Nói 3, ốm…" value="${esc(tf.q)}">
      <select class="sel field" id="ctType"><option value="">Mọi loại</option>${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${tf.type === k ? "selected" : ""}>${esc(t.label)}</option>`).join("")}</select>
      <label class="small">Từ <input class="field" id="ctFrom" type="date" value="${tf.from}"></label><label class="small">Đến <input class="field" id="ctTo" type="date" value="${tf.to}"></label>
      <button id="cXlsx">${icon("download")} Tải Excel (theo bộ lọc)</button></div>
    <div id="ctRows">${trackRows()}</div></div>`;
}
const redrawRows = () => { if ($("ctRows")) $("ctRows").innerHTML = trackRows(); };
export function trackInput(e) {
  const t = e.target, k = { ctQ: "q", ctType: "type", ctFrom: "from", ctTo: "to" }[t.id];
  if (!k) return false;
  tf[k] = t.value; redrawRows(); return true;
}
export const trackBusy = () => !!document.activeElement?.closest?.("#ctPage .ct-filter");

/** Cú bấm trong trang Đổi giờ giảng; trả true nếu đã xử lý. */
export function changesClick(e) {
  let el;
  if ((el = e.target.closest("[data-ctype]"))) {
    const keep = $("cNgay") ? Object.fromEntries(["cNgay", "cDenNgay", ...Object.keys(FIELDS)].map((id) => [id, $(id).value])) : null;   // đổi loại: giữ thông tin đã điền
    form = { type: el.dataset.ctype }; S.render();
    if (form.type) { if (keep) for (const [id, v] of Object.entries(keep)) $(id).value = v; fillFromDate(); }
    return true;
  }
  if ((el = e.target.closest("[data-slot]"))) { fill(slotsOfDay[Number(el.dataset.slot)] || {}); fillFromDate(); return true; }
  if ((el = e.target.closest("[data-reuse]"))) {
    const recent = [...new Map((S.changesMine || []).map((c) => [`${c.hocPhan}|${c.lop}|${c.tiet}|${c.phong}`, c])).values()];
    const c = recent[Number(el.dataset.reuse)]; if (c) { $("cHocPhan").value = c.hocPhan; $("cLop").value = c.lop; $("cTiet").value = c.tiet; $("cPhong").value = c.phong; }
    return true;
  }
  if (e.target.closest("#cSend")) { send(); return true; }
  if ((el = e.target.closest("[data-cdel]"))) {
    const id = el.dataset.cdel;
    ask({ title: "Xoá ghi nhận này?", text: "Chỉ xoá khi bạn ghi nhầm.", ok: "Xoá", cancel: "Giữ lại", danger: true }).then((ok) => ok && deleteDoc(doc(db, "changes", id)).then(() => toast("Đã xoá.")).catch((er) => toast("Không xoá được (" + er.code + ").")));
    return true;
  }
  if ((el = e.target.closest("[data-csort]"))) { const k = el.dataset.csort; tf.dir = tf.sort === k ? -tf.dir : k === "at" ? -1 : 1; tf.sort = k; redrawRows(); return true; }
  if (e.target.closest("#cXlsx")) { exportXlsx(); return true; }
  return false;
}
export const changesBusy = () => !!document.activeElement?.matches?.("#cform input, #cform select, #cform textarea");   // đang gõ form: không vẽ lại trang
