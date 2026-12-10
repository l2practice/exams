// Lịch dạy của tôi: xem theo tuần / tháng từ thời khoá biểu, kèm ca gác thi và các lần đổi lịch đã ghi; xuất .ics để đưa vào Google / Apple Calendar.
import { S, esc, todayIso, caInfo, isoOf } from "./core.js";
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

/** Mọi việc của tôi trong một ngày: buổi dạy, ghi nhận đổi lịch, ca gác thi. */
function dayItems(iso) {
  const teach = (S.tkbMine || []).filter((t) => active(t, iso)).sort((a, b) => (tietRange(a.tiet)?.[0] || 0) - (tietRange(b.tiet)?.[0] || 0))
    .map((t) => ({ k: "day", t, ch: (S.changesMine || []).filter((c) => c.ngay <= iso && iso <= (c.denNgay || c.ngay) && c.hocPhan === t.hocPhan && c.lop === t.lop) }));
  const exams = (S.myYear || []).filter((r) => r.date === iso).map((r) => ({ k: "thi", r }));
  return [...teach, ...exams];
}
const CH = { PHONG: "Đổi phòng", NGHI: "Nghỉ", VESOM: "Về sớm", ONLINE: "Online", DOILICH: "Đổi lịch", KHAC: "Khác" };
const itemHtml = (x, small) => x.k === "thi"
  ? `<div class="ev ev-thi"><b>Gác thi · Ca ${x.r.ca}</b>${small ? "" : ` <span class="small">${caInfo(x.r.ca).start}</span>`}</div>`
  : `<div class="ev${x.ch.some((c) => c.type === "NGHI") ? " ev-off" : ""}"><b>${esc(small ? x.t.hocPhan : x.t.hocPhan)}</b>${small ? ` <span class="small">T${esc(x.t.tiet)}</span>` : `
      <div class="small">Tiết ${esc(x.t.tiet)}${tietTime(x.t.tiet) ? ` (${tietTime(x.t.tiet)})` : ""} · ${esc(x.t.lop)}${x.t.phong ? ` · P. ${esc(x.t.phong)}` : ""}</div>`}
      ${x.ch.map((c) => `<div class="ev-ch">${esc(CH[c.type] || c.type)}${c.chiTiet && !small ? `: ${esc(c.chiTiet)}` : ""}</div>`).join("")}</div>`;

let view = "week", anchor = "";

export function myTkbHtml() {
  const today = todayIso();
  if (!anchor) anchor = today;
  const nav = `<div class="cal-nav"><button data-cal="-1" aria-label="Trước">‹</button><button data-cal="0">Hôm nay</button><button data-cal="1" aria-label="Sau">›</button>
    <div class="seg"><button class="${view === "week" ? "on" : ""}" data-calv="week">Tuần</button><button class="${view === "month" ? "on" : ""}" data-calv="month">Tháng</button></div></div>`;
  let body;
  if (view === "week") {
    const m = monday(anchor), days = [...Array(7)].map((_, i) => addDays(m, i));
    body = `<h3>Tuần ${dm(days[0])} – ${dm(days[6])}/${days[6].slice(0, 4)}</h3><div class="cal-week">${days.map((d) => { const it = dayItems(d);
      return `<div class="cal-day ${d === today ? "today" : ""}"><div class="cal-h">${THU[thuOf(d)]} <span>${dm(d)}</span></div>${it.map((x) => itemHtml(x, false)).join("") || `<div class="small muted">—</div>`}</div>`; }).join("")}</div>`;
  } else {
    const first = anchor.slice(0, 8) + "01", start = monday(first), month = Number(anchor.slice(5, 7));
    const cells = [...Array(42)].map((_, i) => addDays(start, i));
    body = `<h3>Tháng ${month}/${anchor.slice(0, 4)}</h3><div class="cal-month">${["T2", "T3", "T4", "T5", "T6", "T7", "CN"].map((x) => `<div class="cal-mh">${x}</div>`).join("")}
      ${cells.map((d) => `<div class="cal-cell ${Number(d.slice(5, 7)) !== month ? "out" : ""} ${d === today ? "today" : ""}"><div class="cal-n">${Number(d.slice(8))}</div>${dayItems(d).map((x) => itemHtml(x, true)).join("")}</div>`).join("")}</div>`;
  }
  const n = (S.tkbMine || []).length;
  return `<div class="card"><h2>Lịch dạy của tôi</h2>
    <p class="small">Theo thời khoá biểu tổ trưởng / khoa đã nhập (${n} buổi mỗi tuần), kèm ca gác thi và các lần bạn ghi đổi lịch. Giờ học tính theo tiết: tiết 1 bắt đầu ${TIET[1]}, tiết 6 bắt đầu ${TIET[6]}.</p>
    ${nav}${n || (S.myYear || []).length ? body : `<p class="muted">Chưa có thời khoá biểu của bạn. Báo tổ trưởng nhập ở trang Thời khoá biểu.</p>`}</div>
    <div class="card"><h2>Đưa vào lịch điện thoại / Google Calendar</h2>
      <p class="small">Tải file lịch (.ics) gồm các buổi dạy lặp hằng tuần và các ca gác thi sắp tới.</p>
      <ol class="steps"><li><b>iPhone:</b> mở file vừa tải → <b>Thêm tất cả</b>.</li><li><b>Google Calendar (máy tính):</b> Cài đặt → Nhập và xuất → Nhập → chọn file.</li><li>Khi TKB thay đổi, tải lại file và nhập lại (nên xoá lịch cũ trước để khỏi trùng).</li></ol>
      <button class="primary" id="calIcs">Tải file lịch (.ics)</button></div>`;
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
      `SUMMARY:${txt(`Gác thi Ca ${r.ca} (bắt đầu ${ci.start})`)}`, "BEGIN:VALARM", "TRIGGER:-PT60M", "ACTION:DISPLAY", "DESCRIPTION:Gác thi", "END:VALARM", "END:VEVENT");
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
  if ((el = e.target.closest("[data-calv]"))) { view = el.dataset.calv; S.render(); return true; }
  if (e.target.closest("#calIcs")) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buildIcs()], { type: "text/calendar;charset=utf-8" })); a.download = "lich-day-gac-thi.ics"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000); return true;
  }
  return false;
}
