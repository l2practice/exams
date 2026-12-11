// Lịch dạy của tôi: xem theo tuần / tháng từ thời khoá biểu, kèm ca gác thi và các lần đổi lịch đã ghi; xuất .ics để đưa vào Google / Apple Calendar.
import { S, esc, todayIso, caInfo, isoOf, manageTos, TO_SHORT, ask, findSlot, khoaTxt, nganhTxt, coSoTxt, fmtLong } from "./core.js";
import { THU, thuOf } from "./tkb.js";

// Giờ bắt đầu từng tiết (45 phút/tiết). Sửa ở đây nếu trường đổi giờ học.
export const TIET = { 1: "07:00", 2: "07:50", 3: "08:40", 4: "09:35", 5: "10:25", 6: "13:00", 7: "13:50", 8: "14:40", 9: "15:35", 10: "16:25", 11: "17:30", 12: "18:20", 13: "19:10", 14: "20:00" };
const addMin = (hm, m) => { const [h, mm] = hm.split(":").map(Number), t = h * 60 + mm + m; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
/** "1-3", "1,2,3", "7 - 9" → [đầu, cuối] */
export const tietRange = (s) => { const n = String(s || "").match(/\d+/g)?.map(Number).filter((x) => TIET[x]) || []; return n.length ? [Math.min(...n), Math.max(...n)] : null; };
export const tietTime = (s) => { const r = tietRange(s); return r ? `${TIET[r[0]]}–${addMin(TIET[r[1]], 45)}` : ""; };

const active = (t, iso) => t.thu === thuOf(iso) && (!t.tuNgay || t.tuNgay <= iso) && (!t.denNgay || iso <= t.denNgay);
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return isoOf(d); };
const monday = (iso) => addDays(iso, -((new Date(iso + "T00:00:00").getDay() + 6) % 7));
const dm = (iso) => { const [, m, d] = iso.split("-").map(Number); return `${d}/${m}`; };

// ---- Số tiết dạy: tiết/buổi × số buổi trong khoảng từ ngày – đến ngày (không ghi ngày thì tính 15 tuần)
export const TIET_CHUAN = () => Number(S.cfg?.tietChuan) || 270;
export const tietCount = (t) => { const r = tietRange(t.tiet); return r ? r[1] - r[0] + 1 : 0; };
export function sessionsOf(t) {
  if (!t.tuNgay || !t.denNgay) return 15;
  let n = 0;
  for (let d = t.tuNgay; d <= t.denNgay; d = addDays(d, 1)) if (thuOf(d) === t.thu) n++;
  return n;
}
export const tietOf = (rows) => rows.reduce((a, t) => a + tietCount(t) * sessionsOf(t), 0);

/** Mọi việc trong một ngày: buổi dạy, ghi nhận đổi lịch, ca gác thi. src: nguồn dữ liệu (của tôi hoặc của tổ). */
let showDay = true, showThi = true;                        // 2 ô tick ở trang Lịch dạy + gác thi (mặc định xem cả hai)
const mine = () => ({ tkb: showDay ? S.tkbMine || [] : [], changes: S.changesMine || [], regs: showThi ? S.myYear || [] : [], team: false });
function dayItems(iso, src = mine()) {
  const teach = src.tkb.filter((t) => active(t, iso)).sort((a, b) => (tietRange(a.tiet)?.[0] || 0) - (tietRange(b.tiet)?.[0] || 0))
    .map((t) => ({ k: "day", t, team: src.team, ch: src.changes.filter((c) => (!src.team || c.email === t.email) && c.ngay <= iso && iso <= (c.denNgay || c.ngay) && c.hocPhan === t.hocPhan && c.lop === t.lop) }));
  const exams = src.regs.filter((r) => r.date === iso).map((r) => ({ k: "thi", r }));
  return [...teach, ...exams];
}
/** n mục sắp tới (dạy + gác thi) trong 21 ngày, cho trang Tổng quan. */
export function upcomingItems(n) {
  const src = { tkb: S.tkbMine || [], changes: S.changesMine || [], regs: S.myYear || [], team: false }, out = [];
  for (let i = 0, d = todayIso(); i < 21 && out.length < n; i++, d = addDays(d, 1)) {
    for (const x of dayItems(d, src)) {
      if (x.k === "thi") { const s = findSlot(x.r.slotId), ci = caInfo(x.r.ca);
        out.push({ date: d, kind: "thi", title: s?.mon || `Gác thi ca ${x.r.ca}`, time: ci.start, ca: x.r.ca, arrive: ci.arrive, where: s ? coSoTxt(s) : "", sub: s ? `${khoaTxt(s)} · ${nganhTxt(s)}` : "", vanDap: !!s?.vanDap, id: x.r.id });
      } else if (!x.ch.some((c) => c.type === "NGHI")) {
        out.push({ date: d, kind: "day", title: x.t.hocPhan, time: tietTime(x.t.tiet) || `Tiết ${x.t.tiet}`, tiet: x.t.tiet, where: x.t.phong ? `Phòng ${x.t.phong}` : "", sub: x.t.lop || "" });
      }
    }
  }
  return out.slice(0, n);
}
const lastName = (n) => String(n || "").trim().split(/\s+/).slice(-2).join(" ");
const CH = { PHONG: "Đổi phòng", NGHI: "Nghỉ", VESOM: "Về sớm", ONLINE: "Online", DOILICH: "Đổi lịch", KHAC: "Khác" };
const itemHtml = (x, small) => x.k === "thi"
  ? thiHtml(x.r, small)
  : `<div class="ev${x.ch.some((c) => c.type === "NGHI") ? " ev-off" : ""}">${x.team ? `<div class="ev-gv">${esc(small ? lastName(x.t.name) : x.t.name)}</div>` : ""}<b>${esc(x.t.hocPhan)}</b>${small ? ` <span class="small">T${esc(x.t.tiet)}</span>` : `
      <div class="small">Tiết ${esc(x.t.tiet)}${tietTime(x.t.tiet) ? ` (${tietTime(x.t.tiet)})` : ""} · ${esc(x.t.lop)}${x.t.phong ? ` · P. ${esc(x.t.phong)}` : ""}</div>`}
      ${x.ch.map((c) => `<div class="ev-ch">${esc(CH[c.type] || c.type)}${c.chiTiet && !small ? `: ${esc(c.chiTiet)}` : ""}</div>`).join("")}</div>`;

/** Ô gác thi: ca, giờ, ngành, cơ sở; bấm để xem đầy đủ. */
function thiHtml(r, small) {
  const s = findSlot(r.slotId), cs = s && Number(s.coSo) ? `CS${s.coSo}` : "";
  return small ? `<button type="button" class="ev ev-thi" data-thi="${esc(r.id)}"><b>Thi · Ca ${r.ca}</b>${s?.vanDap ? ` <span class="vd-tag">VĐ</span>` : ""}${cs ? ` <span class="small">${cs}</span>` : ""}</button>`
    : `<button type="button" class="ev ev-thi" data-thi="${esc(r.id)}"><b>Gác thi · Ca ${r.ca}</b> ${s?.vanDap ? `<span class="vd-tag">Vấn đáp</span>` : `<span class="small">${caInfo(r.ca).start}</span>`}
      ${s ? `<div class="small">${esc(nganhTxt(s))}${cs ? ` · <b>Cơ sở ${s.coSo}</b>` : ""}</div>` : ""}</button>`;
}
/** Chi tiết ca gác: ca thứ mấy trong năm (n/20), ngày giờ, khoá ngành, cơ sở, và GV toàn khoa gác cùng ngày. */
function thiDetail(id) {
  const r = (S.myYear || []).find((x) => x.id === id); if (!r) return;
  const s = findSlot(r.slotId), ci = caInfo(r.ca), min = S.cfg.minCa || 20;
  const mineSorted = [...S.myYear].sort((a, b) => a.date.localeCompare(b.date) || a.ca - b.ca), k = Number(S.me.prior || 0) + mineSorted.findIndex((x) => x.id === id) + 1;
  const nameOf = (e) => S.roster.find((x) => x.email === e)?.name || e;
  const same = Object.values(S.regsBy).flat().filter((x) => x.slotId === r.slotId && x.email !== S.me.email)
    .map((x) => nameOf(x.email)).sort((a, b) => a.localeCompare(b, "vi"));
  const dot = S.dots.find((d) => d.id === r.dotId)?.name || "";
  ask({ title: `Gác thi${s?.vanDap ? " vấn đáp" : ""} · Ca ${r.ca} · ca thứ ${k}/${min}`, ic: "calendarCheck", ok: "Đóng", cancel: null,
    rows: [["Ngày", fmtLong(r.date)], ["Giờ", `Bắt đầu ${ci.start} · có mặt lúc ${ci.arrive}`], ["Khoá", s ? khoaTxt(s) : ""], ["Ngành", s ? nganhTxt(s) : ""], ["Địa điểm", s ? coSoTxt(s) : ""], ["Môn", s?.mon || ""], ["Hình thức", s?.vanDap ? "Vấn đáp" : ""], ["Đợt", dot]],
    chips: same.length ? { label: `Gác cùng ca ${r.ca} (${same.length})`, names: same } : null });
}

let view = "week", anchor = "", teamGv = "";

/** Lịch tuần / tháng dùng chung cho "Lịch dạy" (của tôi) và "Lịch dạy của tổ". */
function calHtml(src, views) {
  const today = todayIso();
  if (!anchor) anchor = today;
  if (!views.includes(view)) view = "week";
  const label = { list: "Danh sách", week: "Tuần", month: "Tháng" };
  const nav = `<div class="cal-nav">${view === "list" ? "" : `<button data-cal="-1" aria-label="Trước">‹</button><button data-cal="0">Hôm nay</button><button data-cal="1" aria-label="Sau">›</button>`}
    <div class="seg">${views.map((v) => `<button class="${view === v ? "on" : ""}" data-calv="${v}">${label[v]}</button>`).join("")}</div></div>`;
  if (view === "list") return nav + listHtml(src.tkb);
  if (view === "week") {
    const m = monday(anchor), days = [...Array(7)].map((_, i) => addDays(m, i));
    return nav + `<h3>Tuần ${dm(days[0])} – ${dm(days[6])}/${days[6].slice(0, 4)}</h3><div class="cal-week">${days.map((d) => { const it = dayItems(d, src);
      return `<div class="cal-day ${d === today ? "today" : ""}"><div class="cal-h">${THU[thuOf(d)]} <span>${dm(d)}</span></div>${it.map((x) => itemHtml(x, false)).join("") || `<div class="small muted">—</div>`}</div>`; }).join("")}</div>`;
  }
  const first = anchor.slice(0, 8) + "01", start = monday(first), month = Number(anchor.slice(5, 7));
  const cells = [...Array(42)].map((_, i) => addDays(start, i));
  return nav + `<h3>Tháng ${month}/${anchor.slice(0, 4)}</h3><div class="cal-month">${["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((x) => `<div class="cal-mh">${x}</div>`).join("")}
    ${cells.map((d) => `<div class="cal-cell ${Number(d.slice(5, 7)) !== month ? "out" : ""} ${d === today ? "today" : ""}"><div class="cal-n">${Number(d.slice(8))}</div>${dayItems(d, src).map((x) => itemHtml(x, true)).join("")}</div>`).join("")}</div>`;
}

/** Danh sách theo giảng viên: mỗi GV một nhóm, các buổi dạy trong tuần và số tiết. */
function listHtml(rows) {
  const by = {}; rows.forEach((t) => (by[t.email] ||= []).push(t));
  const dmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
  const gv = Object.values(by).sort((a, b) => String(a[0].name).localeCompare(String(b[0].name), "vi"));
  if (!gv.length) return `<p class="muted">Chưa có buổi dạy nào.</p>`;
  return `<div class="tbl-wrap"><table class="list"><thead><tr><th>Thứ</th><th>Tiết (giờ)</th><th>Học phần</th><th>Lớp</th><th>Phòng</th><th>Thời gian</th><th>Số tiết</th></tr></thead><tbody>
    ${gv.map((list) => `<tr class="grp"><td colspan="7"><b>${esc(list[0].name)}</b> <span class="small">· ${esc(TO_SHORT[list[0].to] || "")} · ${list.length} buổi/tuần · ${tietOf(list)} tiết</span></td></tr>`
      + list.sort((a, b) => a.thu - b.thu || (tietRange(a.tiet)?.[0] || 0) - (tietRange(b.tiet)?.[0] || 0)).map((t) => `<tr><td>${esc(THU[t.thu])}</td><td>${esc(t.tiet)}${tietTime(t.tiet) ? ` <span class="small">(${tietTime(t.tiet)})</span>` : ""}</td>
        <td>${esc(t.hocPhan)}</td><td>${esc(t.lop)}</td><td>${esc(t.phong || "")}</td><td class="small">${t.tuNgay || t.denNgay ? `${dmy(t.tuNgay)} – ${dmy(t.denNgay)}` : "—"}</td><td>${tietCount(t) * sessionsOf(t)}</td></tr>`).join("")).join("")}
  </tbody></table></div>`;
}

export function myTkbHtml() {
  const n = (S.tkbMine || []).length;
  return `<div class="card">
    <div class="cal-show"><label class="check"><input type="checkbox" id="calDay" ${showDay ? "checked" : ""}> Lịch dạy</label><label class="check"><input type="checkbox" id="calThi" ${showThi ? "checked" : ""}> Lịch gác thi</label></div>
    ${n || (S.myYear || []).length ? calHtml(mine(), ["week", "month"]) : `<p class="muted">Chưa có thời khoá biểu của bạn. Báo tổ trưởng nhập ở trang Tạo TKB.</p>`}</div>
    <details class="card more"><summary><b>Đưa vào lịch điện thoại / Google Calendar</b></summary>
      <ol class="steps"><li><b>iPhone:</b> mở file vừa tải → <b>Thêm tất cả</b>.</li><li><b>Google Calendar (máy tính):</b> Cài đặt → Nhập và xuất → Nhập → chọn file.</li><li>Khi TKB thay đổi, tải lại file và nhập lại (nên xoá lịch cũ trước để khỏi trùng).</li></ol>
      <button class="primary" id="calIcs">Tải file lịch (.ics)</button></details>`;
}

/** Lịch dạy của tổ (hoặc cả khoa): xem theo danh sách GV, tuần, tháng; lọc một GV. */
export function teamTkbHtml() {
  const tos = manageTos(), all = (S.tkbAll || []).filter((t) => tos.includes(Number(t.to)));
  const gvs = [...new Map(all.map((t) => [t.email, t.name])).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), "vi"));
  if (teamGv && !gvs.some(([e]) => e === teamGv)) teamGv = "";
  const rows = teamGv ? all.filter((t) => t.email === teamGv) : all;
  const src = { tkb: rows, changes: (S.changesAll || []).filter((c) => !teamGv || c.email === teamGv), regs: [], team: true };
  return `<div class="card"><h2>Lịch dạy ${tos.length === 3 ? "cả khoa" : "của tổ"}</h2>
    <p class="small">${gvs.length} giảng viên · ${all.length} buổi mỗi tuần.</p>
    <div class="toolbar"><label for="teamGv" style="margin:0"><b>Giảng viên</b></label><select class="sel" id="teamGv"><option value="">Tất cả (${gvs.length})</option>${gvs.map(([e, n]) => `<option value="${esc(e)}" ${e === teamGv ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
    ${all.length ? calHtml(src, ["list", "week", "month"]) : `<p class="muted">Chưa có thời khoá biểu. Nhập ở trang <b>Tạo TKB</b>.</p>`}</div>`;
}
export function teamTkbChange(e) {
  if (e.target.id === "calDay") { showDay = e.target.checked; S.render(); return true; }
  if (e.target.id === "calThi") { showThi = e.target.checked; S.render(); return true; }
  if (e.target.id !== "teamGv") return false; teamGv = e.target.value; S.render(); return true;
}

// ---- .ics: giờ Việt Nam = UTC+7, không đổi giờ mùa hè, nên ghi giờ UTC cho đơn giản
const utc = (iso, hm) => { const [y, m, d] = iso.split("-").map(Number), [h, mm] = hm.split(":").map(Number); return new Date(Date.UTC(y, m - 1, d, h - 7, mm)).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z"; };
const txt = (s) => String(s || "").replace(/[\\,;]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
function buildIcs() {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DNU Khoa Ngoai ngu//Lich day//VI", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Lịch dạy & gác thi"];
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z", today = todayIso();
  (S.tkbMine || []).forEach((t, i) => {
    const r = tietRange(t.tiet); if (!r) return;
    let d = t.tuNgay && t.tuNgay > today ? t.tuNgay : monday(today);
    while (thuOf(d) !== t.thu) d = addDays(d, 1);
    if (t.denNgay && d > t.denNgay) return;
    L.push("BEGIN:VEVENT", `UID:tkb-${t.id || i}@gacthi-dnu`, `DTSTAMP:${stamp}`, `DTSTART:${utc(d, TIET[r[0]])}`, `DTEND:${utc(d, addMin(TIET[r[1]], 45))}`,
      `RRULE:FREQ=WEEKLY;${t.denNgay ? `UNTIL=${utc(t.denNgay, "23:59")}` : "COUNT=16"}`,
      `SUMMARY:${txt(`${t.hocPhan} – ${t.lop}`)}`, `LOCATION:${txt(t.phong ? "Phòng " + t.phong : "")}`, `DESCRIPTION:${txt(`Tiết ${t.tiet}`)}`, "END:VEVENT");
  });
  (S.myYear || []).filter((r) => r.date >= today).forEach((r) => {
    const ci = caInfo(r.ca);
    L.push("BEGIN:VEVENT", `UID:thi-${r.id}@gacthi-dnu`, `DTSTAMP:${stamp}`, `DTSTART:${utc(r.date, ci.arrive || ci.start)}`, `DTEND:${utc(r.date, addMin(ci.start, 90))}`,
      `SUMMARY:${txt(`Gác thi${findSlot(r.slotId)?.vanDap ? " VẤN ĐÁP" : ""} Ca ${r.ca} (bắt đầu ${ci.start})`)}`, "BEGIN:VALARM", "TRIGGER:-PT60M", "ACTION:DISPLAY", "DESCRIPTION:Gác thi", "END:VALARM", "END:VEVENT");
  });
  L.push("END:VCALENDAR");
  return L.join("\r\n");
}

export function myTkbClick(e) {
  let el;
  if ((el = e.target.closest("[data-cal]"))) {
    const n = Number(el.dataset.cal);
    if (!n) anchor = todayIso();
    else if (view === "week") anchor = addDays(anchor, 7 * n);
    else { const d = new Date(anchor + "T00:00:00"); d.setDate(1); d.setMonth(d.getMonth() + n); anchor = isoOf(d); }
    S.render(); return true;
  }
  if ((el = e.target.closest("[data-thi]"))) { thiDetail(el.dataset.thi); return true; }
  if ((el = e.target.closest("[data-calv]"))) { view = el.dataset.calv; S.render(); return true; }
  if (e.target.closest("#calIcs")) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buildIcs()], { type: "text/calendar;charset=utf-8" })); a.download = "lich-day-gac-thi.ics"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000); return true;
  }
  return false;
}
