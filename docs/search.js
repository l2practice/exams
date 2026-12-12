// Tra cứu nhanh trên thanh trên cùng: "15/12 nói 3", "ca 3 16/12", "Lê Ngọc Diệp"... → ca thi khớp + ai coi thi.
import { S, $, esc, caInfo, dowOf, dmOf, slotWho, totalNeed, visibleSlots, manageTos, allScope, notOpenYet, isManager } from "./core.js";
import { THU, thuOf } from "./tkb.js";
import { tietTime } from "./mytkb.js";

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
// khớp đầu từ: "hà" không lẫn vào "nhâm", "thanh"
const hasWords = (text, words) => { const toks = norm(text).split(/[^a-z0-9]+/); return words.flatMap((w) => w.split(/[^a-z0-9]+/)).filter(Boolean).every((w) => toks.some((t) => t.startsWith(w))); };

/** Hàm thuần (thử được): trả các ca khớp câu tra cứu, mỗi ca kèm danh sách người coi thi. */
export function searchSlots(q, slots, regs, nameOf) {
  let t = norm(q);
  const dates = [...t.matchAll(/(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{2,4}))?/g)].map((m) => [Number(m[1]), Number(m[2])]);
  t = t.replace(/(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{2,4}))?/g, " ");
  const caM = t.match(/\bca\s*([1-4])\b/);
  if (caM) t = t.replace(caM[0], " ");
  const words = t.split(/\s+/).filter((w) => w.length > 0);
  if (!dates.length && !caM && !words.length) return [];
  const bySlot = {};
  regs.forEach((r) => (bySlot[r.slotId] ||= []).push(r));
  const whoOf = (s) => (bySlot[s.id] || []).map((r) => nameOf(r.email) || r.name || r.email);
  // Gõ họ tên đầy đủ: chỉ lấy ca có đúng người đó (không ghép chữ của nhiều người khác nhau, vd. "Hồng" của người này + "Khanh" của người kia)
  const isName = (n) => words.length > 0 && words.every((w) => norm(n).split(/\s+/).includes(w));
  const byName = words.length > 1 && slots.some((s) => whoOf(s).some(isName));
  return slots.map((s) => {
    const who = whoOf(s);
    const [, m, d] = s.date.split("-").map(Number);
    if (dates.length && !dates.some(([dd, mm]) => dd === d && mm === m)) return null;
    if (caM && Number(s.ca) !== Number(caM[1])) return null;
    if (byName ? !who.some(isName) : !hasWords([s.mon, s.note, slotWho(s), s.dotName, ...who].join(" "), words)) return null;
    return { s, who, hit: who.filter(isName) };
  }).filter(Boolean).sort((a, b) => a.s.date.localeCompare(b.s.date) || a.s.ca - b.s.ca);
}

/** Lịch dạy khớp câu tra cứu: tên GV, học phần, lớp, phòng, "thứ 3"; có ngày d/m thì lấy buổi dạy đúng thứ và còn hiệu lực ngày đó. */
export function searchTkb(q, rows, year) {
  let t = norm(q);
  const dates = [...t.matchAll(/(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{2,4}))?/g)].map((m) => {
    const [y1, y2] = String(year || "").split("-").map(Number), mm = Number(m[2]);
    const y = m[3] ? Number(m[3].length === 2 ? "20" + m[3] : m[3]) : (mm >= 8 ? y1 : y2) || new Date().getFullYear();
    return `${y}-${String(mm).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
  });
  t = t.replace(/(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{2,4}))?/g, " ");
  const thuM = t.match(/\b(?:thu|t)\s*([2-7])\b|\bchu nhat\b|\bcn\b/);
  if (thuM) t = t.replace(thuM[0], " ");
  const thu = thuM ? (thuM[1] ? Number(thuM[1]) : 8) : 0;
  const words = t.replace(/\bca\s*[1-4]\b/, " ").split(/\s+/).filter(Boolean);
  if (!dates.length && !thu && !words.length) return [];
  return rows.filter((r) => (!thu || r.thu === thu)
      && (!dates.length || dates.some((d) => r.thu === thuOf(d) && (!r.tuNgay || r.tuNgay <= d) && (!r.denNgay || d <= r.denNgay)))
      && hasWords([r.name, r.hocPhan, r.lop, r.phong, r.phong ? "phong " + r.phong : ""].join(" "), words))
    .sort((a, b) => a.thu - b.thu || parseInt(a.tiet) - parseInt(b.tiet));
}

function results(q) {
  const slots = S.dots.filter((d) => isManager() || !notOpenYet(d)).flatMap((d) => visibleSlots(d.id).map((s) => ({ ...s, dotName: d.name })));
  const regs = S.dots.flatMap((d) => S.regsBy[d.id] || []);
  const names = new Map(S.roster.map((r) => [r.email, r.name]));
  return searchSlots(q, slots, regs, (e) => names.get(e));
}

let qMode = "all";
function render() {
  const q = $("qSearch").value.trim(), box = $("qResults");
  if (!q) { box.hidden = true; return; }
  const list = results(q);
  const tkb = searchTkb(q, (S.tkbAll || []).filter((t) => allScope() || manageTos().includes(Number(t.to))), S.cfg.namHoc);
  const tkbHtml = tkb.length ? `<div class="small qr-h"><b>Lịch dạy (thời khoá biểu)</b> · ${tkb.length} buổi${tkb.length > 30 ? " (hiện 30 buổi đầu)" : ""}</div>` + tkb.slice(0, 30).map((t) => `<div class="qr">
      <div><b>${esc(THU[t.thu])}</b> · tiết ${esc(t.tiet)}${tietTime(t.tiet) ? ` (${tietTime(t.tiet)})` : ""} · <b>${esc(t.hocPhan)}</b> · ${esc(t.lop)}${t.phong ? ` · P. ${esc(t.phong)}` : ""}</div>
      <div class="qr-who">${esc(t.name)}</div></div>`).join("") : "";
  // 2 loại tra cứu: lịch coi thi và thời khoá biểu (lịch dạy); bấm nút để chỉ xem một loại
  const mode = qMode === "thi" && !list.length ? "all" : qMode === "day" && !tkb.length ? "all" : qMode;
  const tabs = `<div class="qtabs">${[["all", "Tất cả"], ["thi", `Lịch coi thi (${list.length})`], ["day", `Lịch dạy (${tkb.length})`]].map(([k, l]) => `<button type="button" class="${mode === k ? "on" : ""}" data-qmode="${k}">${l}</button>`).join("")}</div>`;
  const thiHtml = list.length
    ? `<div class="small qr-h"><b>Lịch coi thi</b> · ${list.length} ca${list.length > 30 ? " (hiện 30 ca đầu)" : ""}</div>` + list.slice(0, 30).map(({ s, who, hit }) => `<div class="qr">
        <div><b>${esc(dowOf(s.date))} ${dmOf(s.date)}</b> · Ca ${s.ca} (${caInfo(s.ca).start}) · ${esc(slotWho(s))}${s.mon ? ` · <b>${esc(s.mon)}</b>` : ""}</div>
        <div class="small">${esc(s.dotName)} · ${who.length}/${totalNeed(s)} GV</div>
        <div class="qr-who">${hit.length ? `${hit.map((n) => `<mark>${esc(n)}</mark>`).join(", ")}${who.length > hit.length ? ` <span class="small muted">cùng ${who.length - hit.length} GV khác</span>` : ""}` : who.length ? who.map(esc).join(", ") : `<span class="muted">Chưa có ai coi thi</span>`}</div></div>`).join("") : "";
  box.innerHTML = !list.length && !tkb.length
    ? `<div class="qr muted">Không thấy ca thi hay buổi dạy nào. Thử: <b>15/12</b>, <b>15/12 ca 4</b>, <b>Nói 3</b>, <b>thứ 3 D104</b>, hoặc tên giảng viên.</div>`
    : tabs + (mode !== "day" ? thiHtml : "") + (mode !== "thi" ? tkbHtml : "");
  box.hidden = false;
}

export function initSearch() {
  const inp = $("qSearch");
  if (!inp || inp.dataset.ready) return;
  inp.dataset.ready = "1";
  let t;
  inp.addEventListener("input", () => { clearTimeout(t); t = setTimeout(render, 150); });
  inp.addEventListener("focus", render);
  inp.addEventListener("keydown", (e) => { if (e.key === "Escape") { inp.value = ""; $("qResults").hidden = true; inp.blur(); } });
  // composedPath: nút vừa bấm có thể đã bị vẽ lại (rời khỏi trang) nên không dùng closest
  document.addEventListener("click", (e) => { if (!e.composedPath().includes($("qBox"))) $("qResults").hidden = true; });
  $("qResults").addEventListener("click", (e) => { const b = e.target.closest("[data-qmode]"); if (b) { qMode = b.dataset.qmode; render(); } });
}
