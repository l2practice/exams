// Tổng quan GV: thống kê năm học theo học kỳ (coi thi viết, vấn đáp, ra đề, GK1, GK2). Bấm một dòng để xem chi tiết từng ca / môn.
import { S, esc, caInfo, dowOf, dmOf, todayIso, slotWho, findSlot, dotHk } from "./core.js";
import { radePubOn, isVanDap } from "./rade.js";

const HKN = { 1: "HK I", 2: "HK II", 3: "HK hè" };
const TO_CHIP = { 1: "SPA", 2: "NNA", 3: "NNCB" };
const open = new Set();   // dòng đang mở: giữ nguyên khi trang vẽ lại
document.addEventListener("toggle", (e) => { const d = e.target; if (d.classList?.contains("st-row")) d.open ? open.add(d.dataset.k) : open.delete(d.dataset.k); }, true);

// Học kỳ của ca thi: theo tên đợt; đợt không ghi học kỳ thì đoán theo tháng (8–1: HK I, 2–6: HK II, 7: hè)
const hkByDate = (iso) => { const m = Number(String(iso).slice(5, 7)); return m >= 8 || m === 1 ? 1 : m === 7 ? 3 : 2; };
const dmy = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

export function statsCardHtml() {
  if (!S.me?.to) return "";
  const e = S.me.email, today = todayIso();
  const dots = S.dotsAll || S.dots || [];
  const regs = (S.myYear || []).map((r) => {
    const s = findSlot(r.slotId), d = dots.find((x) => x.id === r.dotId);
    return { ...r, s, vd: !!s?.vanDap, hk: (d && dotHk(d)) || hkByDate(r.date), dotName: d?.name || "" };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.ca - b.ca);
  if (!S.allSlots && (S.radeMine || []).some((r) => r.vanDap === undefined)) S.loadVdSlots?.();   // môn chưa ghi "vấn đáp": suy từ các ca vấn đáp của khoa
  const rade = (S.radeMine || []).filter((r) => r.namHoc === S.cfg.namHoc && radePubOn(r.to, r.hk)).map((r) => ({ ...r, hk: Number(r.hk) || 0, vd: r.vanDap ?? isVanDap(r.hocPhan) }))
    .sort((a, b) => a.hk - b.hk || (a.ngayThi || "9").localeCompare(b.ngayThi || "9") || String(a.hocPhan).localeCompare(String(b.hocPhan), "vi"));
  const has = (r, a, b) => r[b] === e || (r[a] || []).includes(e);

  const caLine = (r) => `<li class="${r.date < today ? "st-past" : ""}"><b>${esc(dowOf(r.date))} ${dmOf(r.date)}</b> · Ca ${r.ca} (${caInfo(r.ca).start})${r.vd ? ` <span class="vd-tag">Vấn đáp</span>` : ""}${r.s?.mon ? ` · <b>${esc(r.s.mon)}</b>` : ""}${r.s ? ` · ${esc(slotWho(r.s))}` : ""}
    <div class="small">${esc(r.dotName)}${r.date < today ? " · đã coi thi" : " · sắp tới"}</div></li>`;
  const monLine = (r) => `<li><b>${esc(r.hocPhan)}</b> · ${esc(TO_CHIP[r.to] || "")}${r.khoa ? ` ${esc(r.khoa)}` : ""}${r.lop ? ` · ${esc(r.lop)}` : ""}
    <div class="small">${r.ngayThi ? `Thi ${esc(dowOf(r.ngayThi))} ${dmy(r.ngayThi)}${r.thiNote ? ` (${esc(r.thiNote)})` : ""}` : r.thiNote ? esc(r.thiNote) : "Chưa có ngày thi"}${r.hanNop ? ` · Hạn nộp đề ${dmy(r.hanNop)}` : ""}${has(r, "raDes", "raDe") ? (r.daNop ? " · ✓ đã nộp đề" : " · chưa nộp đề") : ""}</div></li>`;

  const rows = [
    { k: "viet", l: "Ca coi thi viết", list: regs.filter((r) => !r.vd), line: caLine, unit: "ca" },
    { k: "vd", l: "Ca coi thi vấn đáp", list: regs.filter((r) => r.vd), line: caLine, unit: "ca" },
    { k: "tong", l: "Tổng số lần đi coi thi", sub: "viết + vấn đáp", list: regs, line: caLine, unit: "ca", total: true },
    { k: "ra", l: "Môn ra đề", list: rade.filter((r) => has(r, "raDes", "raDe")), line: monLine, unit: "môn" },
    { k: "gk1g", l: "Giám khảo 1 – bài thi giấy", list: rade.filter((r) => !r.vd && has(r, "gk1s", "gk1")), line: monLine, unit: "môn" },
    { k: "gk2g", l: "Giám khảo 2 – bài thi giấy", list: rade.filter((r) => !r.vd && has(r, "gk2s", "gk2")), line: monLine, unit: "môn" },
    { k: "gk1v", l: "Giám khảo 1 – vấn đáp", list: rade.filter((r) => r.vd && has(r, "gk1s", "gk1")), line: monLine, unit: "môn" },
    { k: "gk2v", l: "Giám khảo 2 – vấn đáp", list: rade.filter((r) => r.vd && has(r, "gk2s", "gk2")), line: monLine, unit: "môn" },
  ];
  const hks = [1, 2, ...(rows.some((x) => x.list.some((r) => r.hk === 3)) ? [3] : [])];
  const cnt = (list, h) => list.filter((r) => r.hk === h).length;
  const body = rows.map((x) => {
    const groups = [...hks, 0].map((h) => [h, x.list.filter((r) => r.hk === h)]).filter(([, l]) => l.length);
    const detail = !x.list.length ? `<p class="muted small">Chưa có ${x.unit} nào.</p>`
      : groups.map(([h, l]) => `<div class="st-g"><div class="st-gh">${h ? HKN[h] : "Chưa rõ học kỳ"} · ${l.length} ${x.unit}</div><ol>${l.map(x.line).join("")}</ol></div>`).join("");
    return `<details class="st-row${x.total ? " st-total" : ""}" data-k="${x.k}" ${open.has(x.k) ? "open" : ""}>
      <summary><span class="st-l">${x.l}${x.sub ? ` <span class="small muted">(${x.sub})</span>` : ""}</span>${hks.map((h) => `<span class="st-n">${cnt(x.list, h)}</span>`).join("")}<span class="st-n st-all">${x.list.length}</span><span class="st-more" aria-hidden="true">▾</span></summary>
      <div class="st-d">${detail}</div></details>`;
  }).join("");
  const prior = Number(S.me.prior || 0);
  return `<div class="card st-card" style="--st-cols:${hks.length + 1}"><div class="card-h"><h2>Thống kê năm học ${esc(S.cfg.namHoc || "")}</h2></div>
    <p class="small muted" style="margin:0 0 8px">Bấm vào từng dòng để xem chi tiết môn, ngày, giờ.${prior ? ` Chưa tính ${prior} ca đã coi thi trước khi dùng app.` : ""} Ra đề – chấm thi chỉ tính các học kỳ, các tổ Khoa đã công bố.</p>
    <div class="st-head"><span class="st-l"></span>${hks.map((h) => `<span class="st-n">${HKN[h]}</span>`).join("")}<span class="st-n">Cả năm</span><span class="st-more"></span></div>
    ${body}</div>`;
}
