// Lịch dạy của tôi: xem theo tuần / tháng từ thời khoá biểu, kèm ca coi thi và các lần đổi lịch đã ghi; xuất .ics để đưa vào Google / Apple Calendar.
import { S, esc, todayIso, caInfo, isoOf, manageTos, TO_SHORT, ask, findSlot, khoaTxt, nganhTxt, coSoTxt, fmtLong, byTen } from "./core.js";
import { THU, thuOf, tkbOn, tkbEnd, tkbInHk } from "./tkb.js";
import { myHops, hopDetail, hopForm, hopName } from "./hop.js";

// Giờ học theo Bảng 1 của Trường (mỗi giờ học 50 phút; giải lao 20 phút sau giờ 2, 6; 10 phút sau giờ 10).
export const TIET = { 1: "07:30", 2: "08:20", 3: "09:30", 4: "10:20", 5: "13:30", 6: "14:20", 7: "15:30", 8: "16:20", 9: "18:00", 10: "18:50", 11: "19:50", 12: "20:40" };
const TIET_END = (n) => addMin(TIET[n], 50);
const addMin = (hm, m) => { const [h, mm] = hm.split(":").map(Number), t = h * 60 + mm + m; return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
/** "1-3", "1,2,3", "7 - 9" → [đầu, cuối] */
export const tietRange = (s) => { const n = String(s || "").match(/\d+/g)?.map(Number).filter((x) => TIET[x]) || []; return n.length ? [Math.min(...n), Math.max(...n)] : null; };
export const tietTime = (s) => { const r = tietRange(s); return r ? `${TIET[r[0]]}–${TIET_END(r[1])}` : ""; };


const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return isoOf(d); };
const monday = (iso) => addDays(iso, -((new Date(iso + "T00:00:00").getDay() + 6) % 7));
const dm = (iso) => { const [, m, d] = iso.split("-").map(Number); return `${d}/${m}`; };

// ---- Số tiết dạy: tiết/buổi × số buổi trong khoảng từ ngày – đến ngày (không ghi ngày thì tính 15 tuần)
export const tietCount = (t) => { const r = tietRange(t.tiet); return r ? r[1] - r[0] + 1 : 0; };
export function sessionsOf(t) {
  if (!t.tuNgay || !t.denNgay) return 15;
  let n = 0;
  for (let d = t.tuNgay; d <= t.denNgay; d = addDays(d, 1)) if (thuOf(d) === t.thu) n++;
  return n;
}
export const tietOf = (rows) => rows.reduce((a, t) => a + tietCount(t) * sessionsOf(t), 0);

/** Mọi việc trong một ngày: buổi dạy, ghi nhận đổi lịch, ca coi thi. src: nguồn dữ liệu (của tôi hoặc của tổ). */
let showDay = true, showThi = true, showHop = true;                        // 2 ô tick ở trang Lịch làm việc (mặc định xem cả hai)
const mine = () => ({ tkb: showDay ? S.tkbMine || [] : [], changes: S.changesMine || [], regs: showThi ? S.myYear || [] : [], hop: showHop ? myHops() : [], team: false });
function dayItems(iso, src = mine()) {
  const teach = src.tkb.filter((t) => tkbOn(t, iso, src.tkb)).sort((a, b) => (tietRange(a.tiet)?.[0] || 0) - (tietRange(b.tiet)?.[0] || 0))
    .map((t) => ({ k: "day", t, team: src.team, ch: src.changes.filter((c) => (!src.team || c.email === t.email) && c.ngay <= iso && iso <= (c.denNgay || c.ngay) && c.hocPhan === t.hocPhan && c.lop === t.lop) }));
  const exams = src.regs.filter((r) => r.date === iso).map((r) => ({ k: "thi", r }));
  const hops = (src.hop || []).filter((h) => h.date === iso).map((h) => ({ k: "hop", h }));
  const out = [...teach, ...exams, ...hops].sort((a, b) => (spanOf(a)?.[0] ?? 0) - (spanOf(b)?.[0] ?? 0));
  // Trùng lịch (chỉ lịch của tôi): hai việc giao nhau thật sự a.start < b.end && b.start < a.end; nối tiếp nhau không tính; buổi đã báo nghỉ bỏ qua
  if (!src.team) { const sp = out.map((x) => (x.k === "day" && x.ch.some((c) => c.type === "NGHI") ? null : spanOf(x)));
    sp.forEach((a, i) => { if (a) sp.forEach((b, j) => { if (j !== i && b && a[0] < b[1] && b[0] < a[1]) out[i].clash = true; }); }); }
  return out;
}
/** n mục sắp tới (dạy + coi thi) trong 21 ngày, cho trang Tổng quan. */
export function upcomingItems(n) {
  const src = { tkb: S.tkbMine || [], changes: S.changesMine || [], regs: S.myYear || [], hop: myHops(), team: false }, out = [];
  for (let i = 0, d = todayIso(); i < 21 && out.length < n; i++, d = addDays(d, 1)) {
    for (const x of dayItems(d, src)) {
      if (x.k === "hop") { if (d > todayIso() || (x.h.end || x.h.start) > new Date().toTimeString().slice(0, 5)) out.push({ date: d, kind: "hop", title: x.h.title, time: x.h.end ? `${x.h.start}–${x.h.end}` : x.h.start, where: x.h.place || (x.h.link ? "Họp online" : ""), sub: hopName(x.h.to), hopId: x.h.id }); }
      else if (x.k === "thi") { const s = findSlot(x.r.slotId), ci = caInfo(x.r.ca);
        out.push({ date: d, kind: "thi", title: s?.mon || `Coi thi ca ${x.r.ca}`, time: ci.start, ca: x.r.ca, arrive: ci.arrive, where: s ? coSoTxt(s) : "", sub: s ? `${khoaTxt(s)} · ${nganhTxt(s)}` : "", vanDap: !!s?.vanDap, id: x.r.id });
      } else if (!x.ch.some((c) => c.type === "NGHI")) {
        out.push({ date: d, kind: "day", title: x.t.hocPhan, time: tietTime(x.t.tiet) || `Tiết ${x.t.tiet}`, tiet: x.t.tiet, where: x.t.phong ? `Phòng ${x.t.phong}` : "", sub: x.t.lop || "" });
      }
    }
  }
  return out.slice(0, n);
}
const lastName = (n) => String(n || "").trim().split(/\s+/).slice(-2).join(" ");
const CH = { PHONG: "Đổi phòng", NGHI: "Nghỉ", VESOM: "Về sớm", ONLINE: "Online", DOILICH: "Đổi lịch", KHAC: "Khác" };
/** Ô lịch: buổi dạy (xanh dương), ca coi thi (xanh lá), đổi lịch (cam). small = ô tháng. */
const itemHtml = (x, small) => (x.k === "hop" ? hopHtml(x.h, small) : x.k === "thi" ? thiHtml(x.r, small) : dayHtml(x, small) + x.ch.map((c) => chHtml(c, x.t, small)).join(""));
function dayHtml(x, small) {
  const t = x.t, tm = tietTime(t.tiet), off = x.ch.some((c) => c.type === "NGHI") ? " ev-off" : "", who = x.team ? `<div class="ev-gv">${esc(small ? lastName(t.name) : t.name)}</div>` : "";
  if (small) return `<div class="ev ev-day${off}" title="${esc([tm, `Tiết ${t.tiet}`, t.hocPhan, t.lop, t.phong ? `Phòng ${t.phong}` : "", x.team ? t.name : ""].filter(Boolean).join(" · "))}">${who}${tm ? `${tm.slice(0, 5)} · ` : ""}${esc(t.hocPhan)}</div>`;
  return `<div class="ev ev-day${off}">${who}<div class="ev-t">${tm ? `${tm.slice(0, 5)} · ` : ""}Tiết ${esc(t.tiet)}</div><b>${esc(t.hocPhan)}</b><div class="ev-s">${esc(t.lop)}${t.phong ? ` · ${esc(t.phong)}` : ""}</div></div>`;
}
const chHtml = (c, t, small) => small
  ? `<div class="ev ev-chg">${esc(CH[c.type] || c.type)}${c.chiTiet ? ` · ${esc(c.chiTiet)}` : ""}</div>`
  : `<div class="ev ev-chg"><div class="ev-t">${esc(CH[c.type] || c.type)}</div>${c.chiTiet ? `<b>${esc(c.chiTiet)}</b>` : ""}<div class="ev-s">${esc(t.hocPhan)}</div></div>`;

/** Ô họp (tím): giờ, tên cuộc họp, địa điểm; bấm để xem chương trình họp. */
function hopHtml(h, small) {
  if (small) return `<button type="button" class="ev ev-hop" data-hop="${esc(h.id)}" title="${esc([`${h.start}${h.end ? `–${h.end}` : ""}`, h.title, h.place || (h.link ? "Họp online" : "")].filter(Boolean).join(" · "))}">${esc(h.start)} · ${esc(h.title)}</button>`;
  return `<button type="button" class="ev ev-hop" data-hop="${esc(h.id)}"><div class="ev-t">${esc(h.start)}${h.end ? `–${esc(h.end)}` : ""} · ${esc(hopName(h.to))}</div><b>${esc(h.title)}</b>
    <div class="ev-s">${esc(h.place || (h.link ? "Họp online" : ""))}</div></button>`;
}
/** Ô coi thi: ca, giờ, ngành, cơ sở; bấm để xem đầy đủ. */
function thiHtml(r, small) {
  const s = findSlot(r.slotId), ci = caInfo(r.ca), vd = s?.vanDap ? ` <span class="vd-tag">${small ? "VĐ" : "Vấn đáp"}</span>` : "";
  if (small) return `<button type="button" class="ev ev-thi" data-thi="${esc(r.id)}" title="${esc([`${ci.start} · Coi thi ca ${r.ca}`, s?.mon || (s ? nganhTxt(s) : ""), s && Number(s.coSo) ? `Cơ sở ${s.coSo}` : ""].filter(Boolean).join(" · "))}">${ci.start} · Coi thi Ca ${r.ca}${vd}</button>`;
  return `<button type="button" class="ev ev-thi" data-thi="${esc(r.id)}"><div class="ev-t">${ci.start} · Ca ${r.ca}${vd}</div><b>${esc(s?.mon || (s ? nganhTxt(s) : "Coi thi"))}</b>
    <div class="ev-s">Coi thi${s && Number(s.coSo) ? ` · Cơ sở ${s.coSo}` : ""}</div></button>`;
}
/** Chi tiết ca coi thi: ca thứ mấy trong năm (n/20), ngày giờ, khoá ngành, cơ sở, và GV toàn khoa coi thi cùng ngày. */
async function thiDetail(id) {
  const r = (S.myYear || []).find((x) => x.id === id); if (!r) return;
  if (!S.allRegs) await S.loadAllRegs?.();                     // cần danh sách người coi cùng ca
  const s = findSlot(r.slotId), ci = caInfo(r.ca), min = S.cfg.minCa || 20;
  const mineSorted = [...S.myYear].sort((a, b) => a.date.localeCompare(b.date) || a.ca - b.ca), k = Number(S.me.prior || 0) + mineSorted.findIndex((x) => x.id === id) + 1;
  const nameOf = (e) => S.roster.find((x) => x.email === e)?.name || e;
  const same = Object.values(S.regsBy).flat().filter((x) => x.slotId === r.slotId && x.email !== S.me.email)
    .map((x) => nameOf(x.email)).sort(byTen);
  const dot = (S.dotsAll || S.dots).find((d) => d.id === r.dotId)?.name || "";
  ask({ title: `Coi thi${s?.vanDap ? " vấn đáp" : ""} · Ca ${r.ca} · ca thứ ${k}/${min}`, ic: "calendarCheck", ok: "Đóng", cancel: null,
    rows: [["Ngày", fmtLong(r.date)], ["Giờ", `Bắt đầu ${ci.start} · có mặt lúc ${ci.arrive}`], ["Khoá", s ? khoaTxt(s) : ""], ["Ngành", s ? nganhTxt(s) : ""], ["Địa điểm", s ? coSoTxt(s) : ""], ["Môn", s?.mon || ""], ["Hình thức", s?.vanDap ? "Vấn đáp" : ""], ["Đợt", dot]],
    chips: same.length ? { label: `Coi thi cùng ca ${r.ca} (${same.length})`, names: same } : null });
}

let view = "week", anchor = "", teamGv = "", selDay = "";
const THU_FULL = ["", "", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"];
const thuFull = (iso) => THU_FULL[thuOf(iso)] || THU[thuOf(iso)];

// ---- Tuần dạng lưới giờ (như Google Calendar): mỗi ô đặt đúng giờ, cao theo thời lượng; ô trùng giờ chia cột
const HPX = 56, LPX = 22, L0 = 690, L1 = 810;   // px cho 1 giờ; nghỉ trưa 11:30–13:30 (phút) thu còn LPX px khi không có lịch
const NDAY = { "5day": 5, week: 7 };   // các kiểu xem lưới giờ: số ngày (5 ngày = Thứ Hai – Thứ Sáu)
const toMin = (hm) => { const [h, m] = String(hm || "").split(":").map(Number); return h * 60 + (m || 0); };
function spanOf(x) {
  if (x.k === "hop") { const st = toMin(x.h.start), en = toMin(x.h.end); return isNaN(st) ? null : [st, en > st ? en : st + 90]; }
  if (x.k === "thi") { const st = toMin(caInfo(x.r.ca).start); return isNaN(st) ? null : [st, st + 90]; }
  const r = tietRange(x.t.tiet); return r ? [toMin(TIET[r[0]]), toMin(TIET_END(r[1]))] : null;
}
/** Xếp các ô trùng giờ thành nhiều cột cạnh nhau (như Google Calendar). */
function lanes(items) {
  const xs = items.map((x) => ({ x, sp: spanOf(x) })).filter((o) => o.sp).sort((a, b) => a.sp[0] - b.sp[0] || b.sp[1] - a.sp[1]);
  let group = [], end = -1; const out = [];
  // Bắt đầu gần như cùng lúc (< 20 phút) thì chia cột cạnh nhau; bắt đầu lệch nhau thì xếp chồng so le (ô sau thụt vào, đè lên) như Google Calendar
  const flush = () => {
    const cols = []; group.forEach((o) => { let i = cols.findIndex((e) => e <= o.sp[0]); if (i < 0) { i = cols.length; cols.push(0); } cols[i] = o.sp[1]; o.col = i; });
    const split = group.some((o, i) => i && o.sp[0] - group[i - 1].sp[0] < 20);
    group.forEach((o) => { o.n = cols.length; o.split = split; out.push(o); }); group = [];
  };
  xs.forEach((o) => { if (group.length && o.sp[0] >= end) flush(); group.push(o); end = Math.max(end, o.sp[1]); }); if (group.length) flush();
  return out;
}
function weekGrid(days, src, today) {
  const per = days.map((d) => lanes(dayItems(d, src)));
  const all = per.flat();
  const lo = Math.floor(Math.min(7 * 60, ...all.map((o) => o.sp[0])) / 60), hi = Math.ceil(Math.max(17 * 60, ...all.map((o) => o.sp[1])) / 60);
  // Nghỉ trưa 11:30–13:30 hiếm khi có lịch: thu hẹp còn LPX px (khi có lịch trong giờ này thì giữ nguyên)
  const cut = lo * 60 <= L0 && hi * 60 >= L1 && !all.some((o) => o.sp[0] < L1 && o.sp[1] > L0) ? ((L1 - L0) / 60) * HPX - LPX : 0;
  const y = (m) => ((m - lo * 60) / 60) * HPX - (m <= L0 ? 0 : m >= L1 ? cut : ((m - L0) / (L1 - L0)) * cut), H = y(hi * 60);
  const inLunch = (h) => cut && h * 60 > L0 && h * 60 < L1;
  const hours = [...Array(hi - lo + 1)].map((_, i) => lo + i);
  const now = new Date(), nowM = now.getHours() * 60 + now.getMinutes();
  const axis = `<div class="tg-axis" style="height:${H}px">${hours.slice(0, -1).filter((h) => !inLunch(h)).map((h) => `<span style="top:${y(h * 60)}px">${String(h).padStart(2, "0")}:00</span>`).join("")}${cut ? `<span class="lunch" style="top:${y(L0) + LPX / 2}px">Trưa</span>` : ""}</div>`;
  const col = (d, os) => `<div class="tg-col ${d === today ? "today" : ""}" style="height:${H}px">${hours.slice(1, -1).filter((h) => !inLunch(h)).map((h) => `<i class="tg-line" style="top:${y(h * 60)}px"></i>`).join("")}${cut ? `<i class="tg-lunch" style="top:${y(L0)}px;height:${LPX}px"></i>` : ""}
    ${d === today && nowM >= lo * 60 && nowM <= hi * 60 ? `<i class="tg-now" style="top:${y(nowM)}px"></i>` : ""}
    ${os.map((o, j) => `<div class="tg-ev" data-evd="${d}" data-evi="${j}" title="Bấm để xem đầy đủ" style="top:${y(o.sp[0]) + 1}px;min-height:${y(o.sp[1]) - y(o.sp[0]) - 2}px;${o.split || o.n < 2 ? `left:calc(${(o.col / o.n) * 100}% + 2px);width:calc(${100 / o.n}% - 4px)` : `left:calc(${o.col * 28}% + 2px);width:calc(${100 - o.col * 28}% - 4px);z-index:${o.col + 1}`}">${itemHtml(o.x, false)}</div>`).join("")}</div>`;
  const gc = `style="--n:${days.length}"`;
  return `<div class="cal-wk tg tg-n${days.length}"><div class="tg-head" ${gc}><div></div>${days.map((d) => `<div class="cal-col ${d === today ? "today" : ""}"><div class="cal-hd"><span>${thuFull(d)}</span><b>${Number(d.slice(8))}</b></div></div>`).join("")}</div>
    <div class="tg-body" ${gc}><div class="tg-axis-w">${axis}</div>${days.map((d, i) => col(d, per[i])).join("")}</div></div>`;
}

/** Lịch tuần / tháng dùng chung cho "Lịch làm việc" (của tôi) và "Lịch dạy của tổ". top: phần đầu thẻ (ô tick, chú thích). */
let calSrc = null;   // nguồn của lịch đang vẽ (cho ô xem nhanh một ngày trong tháng)
function calHtml(src, views, top = "") {
  const today = todayIso(); calSrc = src;
  if (!anchor) anchor = today;
  if (!views.includes(view)) view = "week";
  const label = { list: "Danh sách GV", "5day": "5 ngày", week: "Tuần", wlist: "Tuần dạng danh sách", month: "Tháng" };
  const nd = NDAY[view] || 7, d0 = monday(anchor);
  const days = [...Array(nd)].map((_, i) => addDays(d0, i)), y = anchor.slice(0, 4), month = Number(anchor.slice(5, 7)), dz = days[days.length - 1];
  const range = view === "month" ? `Tháng ${month}/${y}` : view === "list" ? ""
    : `${Number(days[0].slice(8))}${days[0].slice(5, 7) !== dz.slice(5, 7) ? `/${Number(days[0].slice(5, 7))}` : ""}–${Number(dz.slice(8))} tháng ${Number(dz.slice(5, 7))}, ${dz.slice(0, 4)}`;
  const nav = `<div class="cal-nav">${view === "list" ? "" : `<button data-cal="-1" aria-label="Trước">‹</button><button data-cal="0">Hôm nay</button><button data-cal="1" aria-label="Sau">›</button><b class="cal-range">${range}</b>`}
    <div class="seg">${views.map((v) => `<button class="${view === v ? "on" : ""}" data-calv="${v}">${label[v]}</button>`).join("")}</div></div>`;
  const start = monday(anchor.slice(0, 8) + "01"), cells = [...Array(42)].map((_, i) => addDays(start, i));
  const rows = cells.slice(35).every((d) => Number(d.slice(5, 7)) !== month) ? cells.slice(0, 35) : cells;
  const vis = view === "month" ? rows.filter((d) => Number(d.slice(5, 7)) === month) : view === "list" ? [] : days;
  const cl = src.team ? [] : vis.filter((d) => dayItems(d, src).some((x) => x.clash));
  const clash = cl.length ? `<div class="cal-clash" role="status"><b>Có lịch trùng giờ</b> ${view === "month" ? "trong tháng" : "trong tuần"} này: ${cl.map((d) => `${["", "", "T2", "T3", "T4", "T5", "T6", "T7", "CN"][thuOf(d)]} ${dm(d)}`).join(", ")}. Bấm vào một việc để xem đầy đủ.</div>` : "";
  const wrap = (body) => `<div class="card flush cal-card">${top}${nav}${clash}${body}</div>`;
  if (view === "list") return wrap(`<div class="cal-pad">${listHtml(src.tkb.filter(tkbInHk))}</div>`);
  if (NDAY[view] || view === "wlist") {
    if (!days.includes(selDay)) selDay = days.includes(today) ? today : days[0];
    const grid = NDAY[view] ? weekGrid(days, src, today) : `<div class="cal-wk">${days.map((d) => `<div class="cal-col ${d === today ? "today" : ""}"><div class="cal-hd"><span>${thuFull(d)}</span><b>${Number(d.slice(8))}</b></div>
      <div class="cal-bd">${dayItems(d, src).map((x) => itemHtml(x, false)).join("")}</div></div>`).join("")}</div>`;
    // điện thoại: dải 7 ngày + danh sách của ngày đang chọn
    const strip = `<div class="cal-strip" style="grid-template-columns:repeat(${nd},1fr)">${days.map((d) => `<button class="${d === selDay ? "on" : ""} ${d === today ? "today" : ""} ${dayItems(d, src).length ? "has" : ""}" data-selday="${d}"><span>${["", "", "T2", "T3", "T4", "T5", "T6", "T7", "CN"][thuOf(d)]}</span><b>${Number(d.slice(8))}</b></button>`).join("")}</div>
      <div class="cal-dl"><div class="cal-dl-h">${thuFull(selDay)}, ${selDay.split("-").reverse().join("/")}</div>${dayItems(selDay, src).map((x) => itemHtml(x, false)).join("") || `<p class="muted">Không có lịch.</p>`}</div>`;
    return wrap(grid + `<div class="cal-mob">${strip}</div>`);
  }
  return wrap(`<div class="cal-mo">${THU_FULL.slice(2).map((x, i) => `<div class="cal-mh"><span class="l">${x}</span><span class="s">${["T2", "T3", "T4", "T5", "T6", "T7", "CN"][i]}</span></div>`).join("")}
    ${rows.map((d) => `<div class="cal-cell ${Number(d.slice(5, 7)) !== month ? "out" : ""} ${d === today ? "today" : ""}" data-pickday="${d}"><div class="cal-n"><span>${Number(d.slice(8))}</span></div>${dayItems(d, src).map((x) => itemHtml(x, true)).join("")}</div>`).join("")}</div>`);
}

/** Danh sách theo giảng viên: mỗi GV một nhóm, các buổi dạy trong tuần và số tiết. */
function listHtml(rows) {
  const by = {}; rows.forEach((t) => (by[t.email] ||= []).push(t));
  const dmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
  const gv = Object.values(by).sort((a, b) => byTen(a[0].name, b[0].name));
  if (!gv.length) return `<p class="muted">Chưa có buổi dạy nào.</p>`;
  return `<div class="tbl-wrap"><table class="list"><thead><tr><th>Thứ</th><th>Tiết (giờ)</th><th>Học phần</th><th>Lớp</th><th>Phòng</th><th>Thời gian</th><th>Số tiết</th></tr></thead><tbody>
    ${gv.map((list) => `<tr class="grp"><td colspan="7"><b>${esc(list[0].name)}</b> <span class="small">· ${esc(TO_SHORT[list[0].to] || "")} · ${list.length} buổi/tuần · ${tietOf(list)} tiết</span></td></tr>`
      + list.sort((a, b) => a.thu - b.thu || (tietRange(a.tiet)?.[0] || 0) - (tietRange(b.tiet)?.[0] || 0)).map((t) => `<tr><td>${esc(THU[t.thu])}</td><td>${esc(t.tiet)}${tietTime(t.tiet) ? ` <span class="small">(${tietTime(t.tiet)})</span>` : ""}</td>
        <td>${esc(t.hocPhan)}</td><td>${esc(t.lop)}</td><td>${esc(t.phong || "")}</td><td class="small">${t.tuNgay || t.denNgay ? `${dmy(t.tuNgay)} – ${dmy(t.denNgay)}` : "—"}</td><td>${tietCount(t) * sessionsOf(t)}</td></tr>`).join("")).join("")}
  </tbody></table></div>`;
}

export function myTkbHtml() {
  const n = (S.tkbMine || []).length;
  const top = `<div class="cal-top"><div class="cal-show"><label class="check"><input type="checkbox" id="calDay" ${showDay ? "checked" : ""}> Lịch dạy</label><label class="check"><input type="checkbox" id="calThi" ${showThi ? "checked" : ""}> Lịch coi thi</label><label class="check"><input type="checkbox" id="calHop" ${showHop ? "checked" : ""}> Lịch họp</label></div>
    <span class="grow"></span><div class="cal-legend"><i class="lg-thi"></i>Coi thi <i class="lg-day"></i>Giảng dạy <i class="lg-ch"></i>Đổi lịch <i class="lg-hop"></i>Họp</div></div>`;
  return n || myHops().length || (S.myYear || []).length ? calHtml(mine(), ["5day", "week", "month"], top) : `<div class="card center muted">Chưa có thời khoá biểu của bạn. Báo tổ trưởng nhập ở trang Tạo TKB.</div>`;
}

/** Lịch dạy của tổ (hoặc cả khoa): xem theo danh sách GV, tuần, tháng; lọc một GV. */
export function teamTkbHtml() {
  const tos = manageTos(), all = (S.tkbAll || []).filter((t) => tos.includes(Number(t.to)));
  const gvs = [...new Map(all.map((t) => [t.email, t.name])).entries()].sort((a, b) => byTen(a[1], b[1]));
  if (teamGv && !gvs.some(([e]) => e === teamGv)) teamGv = "";
  const rows = teamGv ? all.filter((t) => t.email === teamGv) : all;
  const src = { tkb: rows, changes: (S.changesAll || []).filter((c) => !teamGv || c.email === teamGv), regs: [], team: true };
  return `<div class="card"><h2>Lịch dạy ${tos.length === 3 ? "cả khoa" : "của tổ"}</h2>
    <p class="small">${gvs.length} giảng viên · ${all.length} buổi mỗi tuần.</p>
    <div class="toolbar"><label for="teamGv" style="margin:0"><b>Giảng viên</b></label><select class="sel" id="teamGv"><option value="">Tất cả (${gvs.length})</option>${gvs.map(([e, n]) => `<option value="${esc(e)}" ${e === teamGv ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></div>
    </div>${all.length ? calHtml(src, ["list", "week", "wlist", "month"], `<div class="cal-top"><span class="grow"></span><div class="cal-legend"><i class="lg-day"></i>Giảng dạy <i class="lg-ch"></i>Đổi lịch</div></div>`) : `<div class="card muted center">Chưa có thời khoá biểu. Nhập ở trang <b>Tạo TKB</b>.</div>`}`;
}
export function teamTkbChange(e) {
  if (e.target.id === "calDay") { showDay = e.target.checked; S.render(); return true; }
  if (e.target.id === "calThi") { showThi = e.target.checked; S.render(); return true; }
  if (e.target.id === "calHop") { showHop = e.target.checked; S.render(); return true; }
  if (e.target.id !== "teamGv") return false; teamGv = e.target.value; S.render(); return true;
}

// ---- .ics: giờ Việt Nam = UTC+7, không đổi giờ mùa hè, nên ghi giờ UTC cho đơn giản
const utc = (iso, hm) => { const [y, m, d] = iso.split("-").map(Number), [h, mm] = hm.split(":").map(Number); return new Date(Date.UTC(y, m - 1, d, h - 7, mm)).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z"; };
const txt = (s) => String(s || "").replace(/[\\,;]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
function buildIcs() {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DNU Khoa Ngoai ngu//Lich day//VI", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Lịch làm việc"];
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z", today = todayIso();
  (S.tkbMine || []).forEach((t, i) => {
    const r = tietRange(t.tiet); if (!r) return;
    let d = t.tuNgay && t.tuNgay > today ? t.tuNgay : monday(today);
    while (thuOf(d) !== t.thu) d = addDays(d, 1);
    const end = tkbEnd(t, S.tkbMine);
    if (end && d > end) return;
    L.push("BEGIN:VEVENT", `UID:tkb-${t.id || i}@gacthi-dnu`, `DTSTAMP:${stamp}`, `DTSTART:${utc(d, TIET[r[0]])}`, `DTEND:${utc(d, TIET_END(r[1]))}`,
      `RRULE:FREQ=WEEKLY;${end ? `UNTIL=${utc(end, "23:59")}` : "COUNT=16"}`,
      `SUMMARY:${txt(`${t.hocPhan} – ${t.lop}`)}`, `LOCATION:${txt(t.phong ? "Phòng " + t.phong : "")}`, `DESCRIPTION:${txt(`Tiết ${t.tiet}`)}`, "END:VEVENT");
  });
  (S.myYear || []).filter((r) => r.date >= today).forEach((r) => {
    const ci = caInfo(r.ca);
    L.push("BEGIN:VEVENT", `UID:thi-${r.id}@gacthi-dnu`, `DTSTAMP:${stamp}`, `DTSTART:${utc(r.date, ci.arrive || ci.start)}`, `DTEND:${utc(r.date, addMin(ci.start, 90))}`,
      `SUMMARY:${txt(`Coi thi${findSlot(r.slotId)?.vanDap ? " VẤN ĐÁP" : ""} Ca ${r.ca} (bắt đầu ${ci.start})`)}`, "BEGIN:VALARM", "TRIGGER:-PT60M", "ACTION:DISPLAY", "DESCRIPTION:Coi thi", "END:VALARM", "END:VEVENT");
  });
  myHops().filter((h) => h.date >= today).forEach((h) => {
    L.push("BEGIN:VEVENT", `UID:hop-${h.id}@gacthi-dnu`, `DTSTAMP:${stamp}`, `DTSTART:${utc(h.date, h.start)}`, `DTEND:${utc(h.date, h.end || addMin(h.start, 90))}`,
      `SUMMARY:${txt(`${hopName(h.to)}: ${h.title}`)}`, `LOCATION:${txt(h.place || h.link || "")}`, `DESCRIPTION:${txt([h.agenda, h.prep && "Chuẩn bị: " + h.prep, h.link].filter(Boolean).join("\n"))}`,
      "BEGIN:VALARM", "TRIGGER:-PT60M", "ACTION:DISPLAY", "DESCRIPTION:Họp", "END:VALARM", "END:VEVENT");
  });
  L.push("END:VCALENDAR");
  return L.join("\r\n");
}

/** Tháng (máy tính): bấm một ngày → ô nổi ghi đầy đủ mọi việc của ngày đó; Esc / bấm ra ngoài để đóng; luôn nằm trong màn hình. */
function dayPop(cell, only) {
  dayPopClose();
  const d = cell.dataset.pickday || cell.dataset.evd, items = only || dayItems(d, calSrc || mine());
  const p = document.createElement("div"); p.className = "cal-pop"; p.id = "calPop"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", `Lịch ngày ${dm(d)}`); p.tabIndex = -1;
  p.innerHTML = `<div class="cal-pop-h"><b>${thuFull(d)}, ${d.split("-").reverse().join("/")}</b><button class="mini" data-popx aria-label="Đóng">Đóng</button></div>${items.map((x) => itemHtml(x, false)).join("") || `<p class="muted">Không có lịch.</p>`}`;
  document.body.appendChild(p);
  const r = cell.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight, m = 8;
  let x = r.left, y = r.bottom + 4; if (x + w > innerWidth - m) x = innerWidth - m - w; if (y + h > innerHeight - m) y = Math.max(m, r.top - h - 4); if (y + h > innerHeight - m) y = Math.max(m, innerHeight - m - h);
  p.style.left = Math.max(m, x) + "px"; p.style.top = y + "px"; p.focus();
  p.onclick = (e) => { if (e.target.closest("[data-popx]")) { dayPopClose(); cell.focus?.(); return; } myTkbClick(e) && dayPopClose(); };
  setTimeout(() => { document.addEventListener("keydown", popEsc); document.addEventListener("mousedown", popOut); });
}
const popEsc = (e) => { if (e.key === "Escape") dayPopClose(); };
const popOut = (e) => { if (!e.target.closest("#calPop")) dayPopClose(); };
function dayPopClose() { document.getElementById("calPop")?.remove(); document.removeEventListener("keydown", popEsc); document.removeEventListener("mousedown", popOut); }

export function myTkbClick(e) {
  let el;
  // Tuần / 5 ngày: bấm buổi dạy (ô hẹp khi trùng giờ, chữ bị cắt) → ô nổi ghi đầy đủ; ô coi thi / họp vẫn mở chi tiết riêng
  if ((el = e.target.closest(".tg-ev[data-evd]")) && !e.target.closest("[data-thi],[data-hop]")) {
    const all = lanes(dayItems(el.dataset.evd, calSrc || mine())), o = all[Number(el.dataset.evi)];
    // kèm các việc giao giờ với nó (ô bị che khi trùng giờ vẫn bấm được trong ô nổi)
    if (o) { dayPop(el, all.filter((q) => q === o || (q.sp[0] < o.sp[1] && o.sp[0] < q.sp[1])).map((q) => q.x)); return true; }
  }
  if ((el = e.target.closest("[data-cal]"))) {
    const n = Number(el.dataset.cal);
    if (!n) anchor = todayIso();
    else if (view !== "month") anchor = addDays(anchor, 7 * n);
    else { const d = new Date(anchor + "T00:00:00"); d.setDate(1); d.setMonth(d.getMonth() + n); anchor = isoOf(d); }
    S.render(); return true;
  }
  if ((el = e.target.closest("[data-thi]"))) { thiDetail(el.dataset.thi); return true; }
  if ((el = e.target.closest("[data-hop]"))) { hopDetail(el.dataset.hop); return true; }
  if (e.target.closest("#hopNew")) { hopForm(); return true; }
  if ((el = e.target.closest("[data-calv]"))) { view = el.dataset.calv; S.render(); return true; }
  if ((el = e.target.closest("[data-pickday]")) && !matchMedia("(max-width:860px)").matches) { dayPop(el); return true; }
  if ((el = e.target.closest("[data-pickday]")) && matchMedia("(max-width:860px)").matches) { anchor = selDay = el.dataset.pickday; view = "week"; S.render(); return true; }   // điện thoại: bấm ngày trong tháng → xem ngày đó
  if ((el = e.target.closest("[data-selday]"))) { selDay = el.dataset.selday; S.render(); return true; }
  if (e.target.closest("#calIcs")) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([buildIcs()], { type: "text/calendar;charset=utf-8" })); a.download = "lich-day-gac-thi.ics"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000); return true;
  }
  return false;
}
