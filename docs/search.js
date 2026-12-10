// Tra cứu nhanh trên thanh trên cùng: "15/12 nói 3", "ca 3 16/12", "Lê Ngọc Diệp"... → ca thi khớp + ai gác.
import { S, $, esc, caInfo, dowOf, dmOf, slotWho, totalNeed, visibleSlots } from "./core.js";

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase();

/** Hàm thuần (thử được): trả các ca khớp câu tra cứu, mỗi ca kèm danh sách người gác. */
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
  return slots.map((s) => {
    const who = (bySlot[s.id] || []).map((r) => nameOf(r.email) || r.name || r.email);
    const [, m, d] = s.date.split("-").map(Number);
    if (dates.length && !dates.some(([dd, mm]) => dd === d && mm === m)) return null;
    if (caM && Number(s.ca) !== Number(caM[1])) return null;
    const hay = norm([s.mon, s.note, slotWho(s), s.dotName, ...who].join(" "));
    if (!words.every((w) => hay.includes(w))) return null;
    return { s, who };
  }).filter(Boolean).sort((a, b) => a.s.date.localeCompare(b.s.date) || a.s.ca - b.s.ca);
}

function results(q) {
  const slots = S.dots.flatMap((d) => visibleSlots(d.id).map((s) => ({ ...s, dotName: d.name })));
  const regs = S.dots.flatMap((d) => S.regsBy[d.id] || []);
  const names = new Map(S.roster.map((r) => [r.email, r.name]));
  return searchSlots(q, slots, regs, (e) => names.get(e));
}

function render() {
  const q = $("qSearch").value.trim(), box = $("qResults");
  if (!q) { box.hidden = true; return; }
  const list = results(q);
  box.innerHTML = list.length
    ? `<div class="small qr-h">${list.length} ca khớp${list.length > 30 ? " (hiện 30 ca đầu)" : ""}</div>` + list.slice(0, 30).map(({ s, who }) => `<div class="qr">
        <div><b>${esc(dowOf(s.date))} ${dmOf(s.date)}</b> · Ca ${s.ca} (${caInfo(s.ca).start}) · ${esc(slotWho(s))}${s.mon ? ` · <b>${esc(s.mon)}</b>` : ""}</div>
        <div class="small">${esc(s.dotName)} · ${who.length}/${totalNeed(s)} GV</div>
        <div class="qr-who">${who.length ? who.map(esc).join(", ") : `<span class="muted">Chưa có ai gác</span>`}</div></div>`).join("")
    : `<div class="qr muted">Không thấy ca nào. Thử: <b>15/12</b>, <b>15/12 ca 4</b>, <b>Nói 3</b>, hoặc tên giảng viên.</div>`;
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
  document.addEventListener("click", (e) => { if (!e.target.closest(".qsearch")) $("qResults").hidden = true; });
}
