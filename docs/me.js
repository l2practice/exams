// Các trang của giảng viên: Tổng quan · Đăng ký ca thi · Ca của tôi · Lịch sử coi thi.
import {
  auth, db, S, $, esc, toast, ask, TO_LABEL, TO_SHORT, caInfo, dowOf, dmOf, dmyOf, fmtLong, todayIso, isoOf, khoaNam,
  statusOf, isRegOpen, notOpenYet, isManager, roleLabel, slotWho, khoaTxt, nganhTxt, coSoTxt, isOther, STATUS_LABEL, needOf, totalNeed, totalTaken, visibleSlots, findSlot,
  byTen,
} from "./core.js";
import { icon } from "./icons.js";
import { agendaHtml } from "./agenda.js";
import { statsCardHtml } from "./ovstats.js";
import { tietOf, upcomingItems } from "./mytkb.js";
import { sumOf } from "./pcgd.js";
import { scriptUrl } from "./firebase-config.js";

const dotOf = (s) => (S.dotsAll || S.dots).find((d) => d.id === s.dotId);
const dotName = (id) => (S.dotsAll || S.dots).find((d) => d.id === id)?.name || "";
const openFirst = (a, b) => (isRegOpen(b) - isRegOpen(a)) || (b.order || 0) - (a.order || 0);
const slotKey = (a, b) => a.date.localeCompare(b.date) || a.ca - b.ca || a.khoa - b.khoa || String(a.nganh).localeCompare(String(b.nganh));
const myIds = () => new Set(S.myYear.map((r) => r.slotId));
const dayLabel = (iso) => `${dowOf(iso)}, ${dmyOf(iso)}`;
const slotLabel = (s) => slotWho(s);
const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

/** Số người đã đăng ký theo từng ca và tổ của một đợt. */
export function countsOf(dotId) {
  const c = {};
  for (const r of S.regsBy[dotId] || []) (c[r.slotId] ||= { t1: 0, t2: 0, t3: 0 })["t" + r.to]++;
  return c;
}
const allCounts = () => Object.fromEntries(S.dots.map((d) => [d.id, countsOf(d.id)]));

/** Trạng thái của một ca với tổ của tôi: mine | open | full | na, kèm số liệu. */
function stateOf(s, cnts, mine) {
  const need = totalNeed(s), taken = totalTaken(S.regsBy[s.dotId], s.id);
  if (mine.has(s.id)) return { k: "mine", need, taken };
  if (!need) return { k: "na", need, taken };
  return taken >= need ? { k: "full", need, taken } : { k: "open", need, taken };
}
/** Lý do không đăng ký được (null = được). */
function reason(s, cnts) {
  if (s.vanDap) return "Vấn đáp: tổ trưởng phân công";
  if (!isRegOpen(dotOf(s))) return "Đã đóng";
  if (hoursToStart(s) <= 0) return "Đã bắt đầu";                                 // máy chủ cũng từ chối ca đã bắt đầu
  if (stateOf(s, cnts, new Set()).k === "full") return "Đã đủ";
  if (S.myYear.find((r) => r.date === s.date && r.ca === s.ca)) return "Trùng giờ";
  return null;
}

// =====================================================================  Tổng quan
/** Giảng dạy so với định mức (nguồn chính thức: bảng Phân công giảng dạy, như trang Phân công).
 *  Thanh 2 đoạn khi vượt (định mức + phần vượt), có %, Phụ trội · Hợp đồng; số buổi/tuần lấy từ thời khoá biểu. */
const f1 = (x) => String(Math.round((Number(x) || 0) * 100) / 100).replace(".", ",");
function teachCard() {
  const tkb = S.tkbMine || [], nBuoi = tkb.length;
  const d = (S.pcgd || []).find((x) => Number(x.to) === Number(S.me.to) && x.state && x.state !== "soan");
  const s = d ? sumOf(d, S.me.email) : null;
  if (!s || s.ext || !(s.rows.length || s.U)) {   // tổ chưa gửi phân công: chỉ báo số tiết theo TKB, không so với định mức
    const t = tietOf(tkb);
    return t ? `<div class="ov-big"><b>${f1(t)}</b> tiết theo thời khoá biểu</div>${nBuoi ? `<p class="small">${nBuoi} buổi/tuần</p>` : ""}<p class="small ov-st">Số tạm tính: chưa quy đổi hệ số, chưa gồm NCKH, kiêm nhiệm. Định mức và phụ trội tính khi tổ gửi <b>Phân công giảng dạy</b>.</p>`
      : `<div class="ov-big"><b>0</b> tiết</div><p class="small">Chưa có phân công giảng dạy và thời khoá biểu.</p>`;
  }
  const tiet = s.U, chuan = Number(s.m.dmNam) || 0, over = Math.round((tiet - chuan) * 100) / 100;
  const sub = `<p class="small ov-st">${s.rows.length} lớp học phần${nBuoi ? ` · ${nBuoi} buổi/tuần` : ""}</p>`;
  if (!(chuan > 0)) return `<div class="ov-big"><b>${f1(tiet)}</b> tiết</div><p class="small">Chưa thiết lập định mức năm</p>${sub}`;
  const pct = Math.round((tiet / chuan) * 1000) / 10;
  const head = `<div class="ov-big ov-big-pct"><span><b>${f1(tiet)}</b> / ${f1(chuan)} tiết chuẩn</span><span class="ov-pct ${over > 0 ? "over" : over === 0 ? "ok" : ""}">${f1(pct)}%</span></div>`;
  if (over > 0) {
    const a = (chuan / tiet) * 100;   // phần định mức trên tổng chiều dài thanh
    return head + `<div class="bar teach seg2" role="img" aria-label="Định mức ${f1(chuan)} tiết, vượt ${f1(over)} tiết"><span class="base" style="width:${a.toFixed(1)}%"></span><span class="over" style="width:${(100 - a).toFixed(1)}%"></span></div>
      <div class="ov-bar-l small"><span>Định mức ${f1(chuan)} tiết</span><span>Vượt ${f1(over)} tiết</span></div><p class="small ov-st ok">${icon("checkCircle")} Phụ trội ${f1(s.phuTroi)}${s.hopDong ? ` · Hợp đồng ${f1(s.hopDong)}` : ""}</p>${sub}`;
  }
  return head + `<div class="bar teach" role="img" aria-label="${f1(pct)}% định mức"><span style="width:${Math.min(100, pct)}%"></span></div>
    <p class="small ov-st ${over === 0 ? "ok" : ""}">${over === 0 ? `${icon("checkCircle")} Đã đạt định mức` : `Còn thiếu ${f1(-over)} tiết`}</p>${sub}`;
}

export function overviewHtml() {
  const min = S.cfg.minCa || 20, prior = Number(S.me.prior || 0), today = todayIso();
  const regs = S.myYear || [], up = regs.filter((r) => r.date >= today).length, done = prior + regs.length - up;
  const short = Math.max(0, min - done - up), w = (v) => Math.min(100, (v / min) * 100).toFixed(1);
  const items = upcomingItems(5), next = items[0];
  const DOW = ["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"], dowName = (iso) => DOW[new Date(iso + "T00:00:00").getDay()];
  const hero = next ? `<div class="ov-hero">
      <div class="ov-date"><b>${Number(next.date.slice(8))}</b><span>Tháng ${Number(next.date.slice(5, 7))}</span></div>
      <div class="ov-hero-main"><div class="ov-k">Lịch gần nhất · ${next.date === today ? "Hôm nay" : dowName(next.date)}</div>
        <h2>${next.kind === "thi" ? `Coi thi${next.vanDap ? " vấn đáp" : ""}${next.title.startsWith("Coi thi") ? "" : ` môn ${esc(next.title)}`}` : esc(next.title)}</h2>
        <div class="ov-meta">${next.kind === "thi"
          ? `<span>${icon("clock")} Ca ${next.ca} · ${next.time}</span>${next.where ? `<span>${icon("building")} ${esc(next.where)}</span>` : ""}<span>${icon("calendar")} Có mặt lúc ${next.arrive}</span>`
          : `<span>${icon("clock")} ${esc(next.time)}</span><span>${icon("users")} ${esc(next.sub)}</span>${next.where ? `<span>${icon("building")} ${esc(next.where)}</span>` : ""}`}</div></div>
      <button class="ov-hero-btn" data-go="me:tkb">${icon("calendar")} Xem lịch cá nhân</button></div>` : "";
  const teach = S.me.to ? `<div class="card ov-card"><div class="card-h"><h2><span class="ov-ic">${icon("calendar")}</span>Giảng dạy</h2><button class="link" data-go="me:tkb">Xem lịch ›</button></div>
      ${teachCard()}</div>` : "";
  const exam = S.me.to ? `<div class="card ov-card"><div class="card-h"><h2><span class="ov-ic">${icon("calendarCheck")}</span>Chỉ tiêu coi thi</h2><button class="link" data-go="me:mine">Xem thống kê ›</button></div>
      <div class="ov-big"><b>${done}</b> / ${min} ca theo định mức</div>
      <div class="bar stack"><span class="s1" style="width:${w(done)}%"></span><span class="s2" style="width:${w(up)}%"></span></div>
      <p class="small ov-legend"><i class="s1"></i>${done} đã coi thi <i class="s2"></i>${up} sắp tới <i class="s3"></i>${short} còn thiếu</p></div>` : "";
  const rows = items.map((x) => `<div class="ov-row"${x.hopId ? ` data-hop="${esc(x.hopId)}" role="button" tabindex="0"` : ""}><div class="ov-d"><b>${dmOf(x.date)}</b><span>${dowName(x.date)}</span></div>
      <div class="ov-t"><b>${esc(x.title)}</b><span>${esc(x.kind === "thi" ? [x.time, x.where].filter(Boolean).join(" · ") : [x.time, x.where || x.sub].filter(Boolean).join(" · "))}</span></div>
      <span class="pill ${x.kind === "hop" ? "hop" : x.kind === "thi" ? (x.vanDap ? "warn" : "ok") : "info"}">${x.kind === "hop" ? "Họp" : x.kind === "thi" ? (x.vanDap ? "Vấn đáp" : "Coi thi") : "Giảng dạy"}</span></div>`).join("");
  const dots = S.dots.filter((d) => isRegOpen(d)).sort((a, b) => (b.order || 0) - (a.order || 0));
  const dotBox = S.me.to ? `<div class="card"><h2>Đợt thi đang nhận đăng ký</h2>
      ${dots.map((d) => `<div class="ov-dot"><span class="ov-ic">${icon("clock")}</span><div><b>${esc(d.name)}</b><div class="small">${d.deadline ? `Hạn đăng ký ${esc(d.deadline.toDate().toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit", year: "numeric" }))}` : "Đang mở"}</div></div></div>`).join("") || `<p class="muted">Hiện chưa có đợt đăng ký đang mở. Thầy cô vẫn xem được các ca đã đăng ký ở <b>Thống kê coi thi</b>.</p>`}
      ${dots.length ? `<button class="link ov-go" data-go="me:register">→ Xem ca còn chỗ</button>` : ""}</div>` : "";
  return `${agendaHtml()}${hero}${teach || exam ? `<div class="ov-two">${teach}${exam}</div>` : ""}
    <div class="ov-two ov-bottom"><div class="card"><div class="card-h"><h2>Lịch sắp tới</h2><button class="link" data-go="me:tkb">Xem tất cả ›</button></div>${rows || `<p class="muted">Chưa có lịch nào trong 3 tuần tới.</p>`}</div>${dotBox}</div>${statsCardHtml()}`;
}

// =====================================================================  Ca của tôi / Lịch sử
/** Cảnh báo cho các ca đã đăng ký: nhiều ca trong cùng một ngày; trùng giờ (cùng ngày và cùng ca). */
function warnings(regs) {
  const perDay = {}, perCell = {};
  for (const r of regs) { perDay[r.date] = (perDay[r.date] || 0) + 1; perCell[r.date + "|" + r.ca] = (perCell[r.date + "|" + r.ca] || 0) + 1; }
  return { perDay, perCell, multi: (r) => perDay[r.date] > 1, clash: (r) => perCell[r.date + "|" + r.ca] > 1 };
}

export function mineHtml(tab) {
  const today = todayIso(), prior = Number(S.me.prior || 0), min = S.cfg.minCa || 20;
  const regs = [...S.myYear].sort((a, b) => a.date.localeCompare(b.date) || a.ca - b.ca), w = warnings(regs);
  const vis = new Set(S.dots.map((d) => d.id)), inHk = (r) => !S.hk || vis.has(r.dotId) || !(S.dotsAll || []).some((d) => d.id === r.dotId);   // học kỳ đang xem
  const past = tab === "past", list = regs.filter((r) => inHk(r) && (past ? r.date < today : r.date >= today));
  if (past) list.reverse();                                                        // đã coi thi: mới nhất lên đầu
  const nUp = regs.filter((r) => r.date >= today).length, nDone = regs.length - nUp + prior;
  const kpi = (cls, ic, v, l) => `<div class="kpi"><span class="kicon ${cls}">${icon(ic)}</span><div><div class="kv">${v}</div><div class="kl">${l}</div></div></div>`;
  const kpis = `<div class="kpis3">${kpi("green", "checkCircle", nDone, "Ca đã coi thi")}${kpi("blue", "calendarCheck", nUp, "Ca sắp tới")}${kpi("orange", "hourglass", Math.max(0, min - regs.length - prior), "Ca còn thiếu")}</div>`;
  const tabSeg = `<div class="seg"><button class="${past ? "" : "on"}" data-go="me:mine">Sắp tới (${nUp})</button><button class="${past ? "on" : ""}" data-go="me:history">Đã coi thi (${nDone})</button></div>`;
  const bar = `<div class="card-bar">${tabSeg}<span class="grow"></span>${!past && list.length > 1 ? `<button data-calall>${icon("calendarPlus")} Thêm tất cả vào lịch</button>` : ""}</div>`;
  const notes = (past && prior ? `<div class="card-note"><b>${prior} ca</b> đã coi thi trước khi dùng app.</div>` : "")
    + (!past && list.some((r) => w.clash(r)) ? `<div class="warnbox bad" style="margin:0 16px 12px">⚠ Có ca <b>trùng giờ</b>. Hãy đổi hoặc huỷ một trong hai ca.</div>` : "");
  const rows = list.map((r) => {
    const s = findSlot(r.slotId);
    const warn = past ? "" : w.clash(r) ? ` <span class="pill bad">Trùng giờ</span>` : w.multi(r) ? ` <span class="pill warn">${w.perDay[r.date]} ca/ngày</span>` : "";
    const act = past ? `<span class="pill ok">Đã coi thi</span>` : `${s ? `<button data-exchange="${esc(s.id)}">${s.vanDap ? "Đổi người coi thi" : "Đổi / Huỷ"}</button>` : ""} <button data-cal="${esc(r.id)}">${icon("calendarPlus")} Thêm vào lịch</button>`;
    return `<tr class="${w.clash(r) && !past ? "is-clash" : ""}"><td class="rl-date"><b>${dmOf(r.date)}</b><div class="small">${esc(dowOf(r.date))}</div></td>
      <td class="rl-ca"><b>Ca ${r.ca}</b> <span class="small">${caInfo(r.ca).start}</span>${s?.vanDap ? ` <span class="vd-tag">Vấn đáp</span>` : ""}${warn}</td>
      <td class="rl-mon"><b>${esc(s ? khoaTxt(s) : "")} · ${esc(s ? nganhTxt(s) : "")}</b><div class="small">${esc(s ? coSoTxt(s) : "")}</div></td>
      <td class="rl-sub">${s?.mon ? `<b>${esc(s.mon)}</b>` : ""}</td>
      <td class="rl-act">${act}</td></tr>`;
  }).join("");
  const body = rows ? `<div class="tbl-wrap"><table class="list reg-list"><thead><tr><th>Ngày thi</th><th>Ca</th><th>Khoá · Ngành</th><th>Môn thi</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
    : `<div class="center muted">${past ? "Chưa có ca nào đã coi thi trên app." : "Chưa có ca nào sắp tới."}</div>`;
  return (past ? "" : kpis) + `<div class="card flush">${bar}${notes}${body}</div>`;
}

// ---------------------------------------------------------------------  Thêm vào Lịch (Google Calendar hoặc file .ics cho Apple / Outlook)
const utc = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
function calEvent(r) {
  const s = findSlot(r.slotId), ci = caInfo(r.ca);
  const start = new Date(`${r.date}T${ci.arrive}:00+07:00`), end = new Date(new Date(`${r.date}T${ci.start}:00+07:00`).getTime() + 90 * 60000);   // shortcut: ca coi thi tính 90 phút, sửa nếu ca dài hơn
  return { id: r.id, start, end, title: `Coi thi${s?.vanDap ? " VẤN ĐÁP" : ""} Ca ${r.ca} (bắt đầu ${ci.start})`,
    details: `Có mặt tại Hội đồng thi lúc ${ci.arrive}. ${s ? slotWho(s) : ""}${s?.mon ? " · " + s.mon : ""}. ${dotName(r.dotId)}`, where: S.cfg.coSo || "" };
}
const icsText = (v) => String(v).replace(/[\\;,]/g, (c) => "\\" + c).replace(/\n/g, "\\n");
function downloadIcs(rs) {
  const ev = rs.map(calEvent).map((e) => ["BEGIN:VEVENT", `UID:${e.id}@gacthi-dnu`, `DTSTAMP:${utc(new Date())}`, `DTSTART:${utc(e.start)}`, `DTEND:${utc(e.end)}`,
    `SUMMARY:${icsText(e.title)}`, `DESCRIPTION:${icsText(e.details)}`, ...(e.where ? [`LOCATION:${icsText(e.where)}`] : []),
    "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-PT12H", `DESCRIPTION:${icsText(e.title)}`, "END:VALARM", "END:VEVENT"]).flat();
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//DNU//Gac thi//VI", "CALSCALE:GREGORIAN", ...ev, "END:VCALENDAR"].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
  a.download = rs.length > 1 ? "lich-gac-thi.ics" : `gac-thi-${rs[0].date}-ca${rs[0].ca}.ics`;
  document.body.appendChild(a); a.click(); a.remove();
}
const googleCalUrl = (r) => { const e = calEvent(r); return "https://calendar.google.com/calendar/render?" + new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${utc(e.start)}/${utc(e.end)}`, details: e.details, location: e.where }); };
function calDialog(rs) {
  const one = rs.length === 1;
  const bg = document.createElement("div"); bg.className = "aw-od-bg";
  bg.innerHTML = `<div class="aw-od" role="dialog" aria-modal="true" aria-labelledby="calT"><button type="button" class="aw-od-x" id="calX" aria-label="Đóng">✕</button>
    <h2 id="calT">Thêm vào Lịch</h2><p class="aw-od-sub">${one ? `${esc(fmtLong(rs[0].date))} · Ca ${rs[0].ca}` : `${rs.length} ca sắp tới`}. Lịch sẽ nhắc bạn trước 12 giờ.</p>
    <div class="sd-block">${one ? `<a class="btn primary wide" href="${esc(googleCalUrl(rs[0]))}" target="_blank" rel="noopener">Google Calendar</a>` : ""}
      <button type="button" class="${one ? "" : "primary"} wide" id="calIcs">${one ? "Lịch iPhone / Outlook (tải file .ics)" : "Tải file .ics (mở bằng Google, iPhone hoặc Outlook)"}</button></div></div>`;
  document.body.appendChild(bg);
  const done = () => bg.remove();
  bg.onclick = (e) => { if (e.target === bg) done(); };
  bg.querySelector("#calX").onclick = done;
  bg.querySelector("#calIcs").onclick = () => { downloadIcs(rs); done(); };
  bg.querySelector("a")?.addEventListener("click", done);
}

// =====================================================================  Đăng ký ca thi
const selHtml = (name, label, opts, cur) =>
  `<select class="sel" data-sel="${name}" aria-label="${esc(label)}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(cur) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;

const hm = (ms) => new Date(ms).toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric" });
let wakeT = 0;
/** Tới giờ mở đăng ký thì vẽ lại để GV thấy đợt mới mà không cần tải lại trang. */
function wakeAtOpen() {
  const next = Math.min(...S.dots.filter(notOpenYet).map((d) => d.openAt.toMillis()));
  clearTimeout(wakeT);
  if (next - Date.now() < 864e5) wakeT = setTimeout(() => S.render(), next - Date.now() + 1000);
}
const myCount = (dotId) => S.myYear.filter((r) => r.dotId === dotId).length;
export function registerHtml() {
  const dots = S.dots.filter((d) => statusOf(d) !== "SOAN" && (isManager() || !notOpenYet(d))).sort(openFirst);   // đợt đang soạn / chưa tới giờ mở: GV chưa thấy
  wakeAtOpen();
  if (!dots.length) {
    const soon = S.dots.filter(notOpenYet).map((d) => d.openAt.toMillis()).sort()[0];
    return `<div class="card center"><b>Chưa có đợt thi nào mở đăng ký.</b>${soon ? `<p class="muted" style="margin:8px 0 0">Đợt mới mở lúc <b>${hm(soon)}</b>.</p>` : ""}</div>`;
  }
  if (!dots.some((d) => d.id === S.fDot)) S.fDot = dots[0].id;                 // mặc định: đợt đang mở gần nhất
  const shown = dots.filter((d) => d.id === S.fDot);
  const dl = (d) => notOpenYet(d) ? `Mở lúc ${hm(d.openAt.toMillis())}` : (isRegOpen(d) && d.deadline ? `Hạn chót ${d.deadline.toDate().toLocaleDateString("vi-VN")}` : statusOf(d) === "MO" && !isRegOpen(d) ? "Đã hết hạn" : STATUS_LABEL[statusOf(d)]);
  const bar = dots.length > 1 ? `<div class="dotpick" role="tablist" aria-label="Chọn đợt thi"><span class="dotpick-h">Chọn đợt thi:</span>${dots.map((d) => `<button role="tab" aria-selected="${d.id === S.fDot}" class="${d.id === S.fDot ? "on" : ""}" data-dot="${esc(d.id)}"><b>${esc(d.name)}</b><small>${esc(dl(d))} · ${myCount(d.id)} ca của bạn</small></button>`).join("")}</div>` : "";
  const today = todayIso(), list = regView === "list";
  const past = !list && isManager() && regPast;   // tổ trưởng / thư ký / quản trị: hiện cả ca đã qua để sửa người coi thi
  const viewSeg = `<div class="toolbar reg-view">${list ? `<label class="check"><input type="checkbox" id="regFree" ${regFree ? "checked" : ""}> Chỉ ca còn chỗ</label>` : isManager() ? `<label class="check"><input type="checkbox" id="regPast" ${regPast ? "checked" : ""}> Hiện cả ca đã qua (để sửa người coi thi)</label>` : ""}<span class="grow"></span>
    <div class="seg" role="tablist" aria-label="Kiểu xem"><button class="${list ? "" : "on"}" data-regview="table">${icon("calendar")} Bảng</button><button class="${list ? "on" : ""}" data-regview="list">${icon("list")} Danh sách</button></div></div>`;
  return bar + viewSeg + (past ? `<div class="warnbox">Đang hiện cả ca đã qua. Bấm <b>X</b> để xoá tên, bấm <b>+</b> để ghi tên người đã coi thi thay. Đổi người: xoá tên người cũ rồi ghi người mới.</div>` : "")
    + shown.map((d) => (list ? listFor : gridFor)(d, myIds(), past ? () => true : (s) => s.date >= today)).join("");
}

// Kiểu xem trang đăng ký: bảng (mặc định) hoặc danh sách; nhớ theo máy
let regPast = false;
let regView = (() => { try { return localStorage.getItem("gacthi.regView") || "table"; } catch { return "table"; } })(), regFree = false;
export function regViewClick(e) {
  const b = e.target.closest("[data-regview]"); if (!b) return false;
  regView = b.dataset.regview; try { localStorage.setItem("gacthi.regView", regView); } catch {}
  S.render(); return true;
}
export function regViewChange(e) { if (e.target.id === "regPast") { regPast = e.target.checked; S.render(); return true; } if (e.target.id !== "regFree") return false; regFree = e.target.checked; S.render(); return true; }

/** Dạng danh sách: mỗi ca một dòng, nút Đăng ký / Đổi – Huỷ rõ ràng. */
function listFor(d, mine, pass) {
  const regs = S.regsBy[d.id] || [], cnts = allCounts();
  const open = isRegOpen(d);
  const stLabel = notOpenYet(d) ? `Mở lúc ${hm(d.openAt.toMillis())}` : statusOf(d) === "MO" && !open ? "Đã hết hạn đăng ký" : STATUS_LABEL[statusOf(d)];
  const head = `<div class="dot-head"><h2>${esc(d.name)}</h2><span class="pill ${open ? "ok" : "bad"}">${esc(stLabel)}</span>
    ${open && d.deadline ? `<span class="small">Hạn chót: ${esc(d.deadline.toDate().toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric", year: "numeric" }))}</span>` : ""}</div>`;
  let slots = visibleSlots(d.id).filter(pass).sort(slotKey);
  const mineOf = (s) => regs.some((r) => r.slotId === s.id && r.email === S.me.email);
  if (regFree) slots = slots.filter((s) => mineOf(s) || !reason(s, cnts));
  if (!slots.length) return `<section class="dot">${head}<div class="card muted center">Không có ca nào.</div></section>`;
  const rows = slots.map((s) => {
    const need = totalNeed(s), taken = totalTaken(regs, s.id), has = mineOf(s), why = reason(s, cnts), pend = S.pending[s.id];
    const st = has ? `<span class="pill ok">Đã đăng ký</span>` : s.vanDap ? `<span class="pill warn">Vấn đáp</span>` : why === "Đã đủ" ? `<span class="pill">Đã đủ</span>`
      : why === "Trùng giờ" ? `<span class="pill bad">Trùng giờ</span>` : why ? `<span class="pill">${esc(why)}</span>` : `<span class="pill ok">Còn ${need - taken} chỗ</span>`;
    const act = pend ? `<span class="small">Đang xử lý…</span>` : has ? `<button data-exchange="${esc(s.id)}">${s.vanDap ? "Đổi người coi thi" : "Đổi / Huỷ"}</button>`
      : s.vanDap ? `<span class="small">Tổ trưởng phân công</span>` : why ? "" : `<button class="primary" data-reg="${esc(s.id)}">Đăng ký</button>`;
    return `<tr class="${has ? "is-mine" : ""}"><td class="rl-date"><b>${esc(dowOf(s.date))}, ${dmOf(s.date)}</b></td>
      <td class="rl-ca"><b>Ca ${s.ca}</b><div class="small">${caInfo(s.ca).start}</div></td>
      <td class="rl-mon"><b>${esc(s.mon || "Chưa ghi môn")}</b><div class="small">${esc(khoaTxt(s))} · ${esc(nganhTxt(s))}</div></td>
      <td class="rl-cs">${esc(coSoTxt(s) || "—")}</td>
      <td class="rl-st">${st}<div class="small">${taken} / ${need} đã đăng ký</div></td>
      <td class="rl-act">${act}</td></tr>`;
  }).join("");
  return `<section class="dot">${head}<div class="card flush"><div class="tbl-wrap"><table class="list reg-list">
    <thead><tr><th>Ngày thi</th><th>Giờ bắt đầu</th><th>Môn thi</th><th>Địa điểm</th><th>Tình trạng</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></div></section>`;
}

/** Ca đã đăng ký gần nhất trước / sau ca p, và các ca đã đăng ký cùng ngày (không tính chính p). */
function neighbors(p) {
  const key = (x) => `${x.date}|${String(x.ca).padStart(2, "0")}`, k0 = key(p);
  const others = S.myYear.filter((r) => r.slotId !== p.id).sort((a, b) => key(a).localeCompare(key(b)));
  return { prev: [...others].reverse().find((r) => key(r) < k0), next: others.find((r) => key(r) > k0), same: others.filter((r) => r.date === p.date), clash: others.find((r) => key(r) === k0), count: others.length };
}
/** Cảnh báo trước khi đăng ký ca s: đã có ca khác cùng ngày (và liền kề nhau), hoặc trùng giờ. */
function warnText(s) {
  const nb = neighbors(s), parts = [];
  if (nb.clash) parts.push(`TRÙNG GIỜ với ca bạn đã đăng ký: ${regText(nb.clash)}.`);
  if (nb.same.length && !nb.clash) {
    parts.push(`Bạn đã có ca khác trong ngày này: ${nb.same.map((r) => `Ca ${r.ca} (${caInfo(r.ca).start}) ${slotLabel(findSlot(r.slotId))}`).join("; ")}.`);
    if (nb.same.some((r) => Math.abs(r.ca - s.ca) === 1)) parts.push("Hai ca liền nhau, hãy chắc chắn kịp thời gian.");
  }
  return parts.join(" ");
}
const regText = (r) => `${dayLabel(r.date)} · Ca ${r.ca}`;
// ---- Bảng giảng viên (giống file mẫu): cột = ca, hàng = GV
function gridFor(d, mine, pass) {
  const regs = S.regsBy[d.id] || [];
  const slots = visibleSlots(d.id).filter(pass).sort(slotKey);
  const open = isRegOpen(d);
  const stLabel = notOpenYet(d) ? `Mở lúc ${hm(d.openAt.toMillis())}` : statusOf(d) === "MO" && !open ? "Đã hết hạn đăng ký" : STATUS_LABEL[statusOf(d)];
  const head = `<div class="dot-head"><h2>${esc(d.name)}</h2><span class="pill ${open ? "ok" : "bad"}">${esc(stLabel)}</span>
    ${open && d.deadline ? `<span class="small">Hạn chót: ${esc(d.deadline.toDate().toLocaleString("vi-VN", { hour: "2-digit", minute: "2-digit", day: "numeric", month: "numeric", year: "numeric" }))}</span>` : ""}</div>`;
  if (!slots.length) return `<section class="dot">${head}<div class="card muted center">${visibleSlots(d.id).length ? "Không có ca nào khớp bộ lọc." : "Chưa có ca nào trong đợt này."}</div></section>`;
  const cnt = countsOf(d.id), who = new Set(), perUser = {};
  for (const r of regs) { who.add(r.slotId + "|" + r.email); perUser[r.email] = (perUser[r.email] || 0) + 1; }
  const cnts = allCounts();
  const days = [];
  for (const s of slots) { const last = days.at(-1); if (last && last.date === s.date) last.n++; else days.push({ date: s.date, n: 1 }); }
  const rowDate = days.map((g) => `<th colspan="${g.n}" class="date"><b>${esc(dowOf(g.date))}</b><br>${dmOf(g.date)}</th>`).join("");
  const rowCa = slots.map((s) => `<th class="${s.vanDap ? "vd" : ""}">Ca ${s.ca}<br><small>${s.vanDap ? "Vấn đáp" : caInfo(s.ca).start}</small></th>`).join("");
  const rowKn = slots.map((s) => `<th title="${esc(s.mon || "")}">${esc(khoaTxt(s))}<br><small>${esc(nganhTxt(s))}</small></th>`).join("");
  const rowLeft = slots.map((s) => { const need = totalNeed(s), taken = totalTaken(regs, s.id), left = need - taken; return `<th class="${!need ? "na" : left > 0 ? "okc" : "bad"}">${!need ? "–" : `${taken}/${need}`}</th>`; }).join("");
  const meRow = S.roster.find((r) => r.email === S.me.email) || { name: S.me.name, to: S.me.to };
  const today = todayIso();
  const myCells = slots.map((s) => {
    const has = who.has(s.id + "|" + S.me.email);
    if (s.date < today && isManager()) { const a = `data-slot-id="${esc(s.id)}" data-email="${esc(S.me.email)}" data-name="${esc(meRow.name || "")}"`;   // ca đã qua: sửa như hàng của người khác
      return S.pending[s.id + "|" + S.me.email] ? `<td><span class="cell na pending">…</span></td>` : `<td class="${has ? "mine" : ""}">${has ? `<button class="cell xbtn" data-unassign ${a} aria-label="Xoá ca của mình">X</button>` : `<button class="cell ghost" data-assign ${a} aria-label="Ghi ca cho mình">+</button>`}</td>`; }
    const pend = S.pending[s.id];
    if ((pend === "reg" && has) || ((pend === "cancel" || pend === "gone") && !has)) delete S.pending[s.id];   // dữ liệu realtime đã khớp
    if (S.pending[s.id] === "gone") return `<td><button class="cell free" data-reg="${esc(s.id)}" aria-label="Đăng ký lại ca ${s.ca} ngày ${dmOf(s.date)}">+</button></td>`;   // đã huỷ xong, dữ liệu realtime chưa kịp về

    if (S.pending[s.id] === "reg") return `<td class="mine"><span class="cell mine pending" title="Đang đăng ký…">✔</span></td>`;
    if (S.pending[s.id] === "cancel") return `<td><span class="cell na pending" title="Đang xử lý…">…</span></td>`;
    if (has) return `<td class="mine"><button class="cell mine" data-exchange="${esc(s.id)}" aria-label="${s.vanDap ? "Đổi người coi thi" : "Đổi hoặc huỷ"} ca ${s.ca} ngày ${dmOf(s.date)}">✔</button></td>`;
    const why = reason(s, cnts);
    return why ? `<td class="na" title="${esc(why)}"><span class="cell na">${why === "Đã đủ" ? "Đủ" : s.vanDap ? "VĐ" : "–"}</span></td>` : `<td><button class="cell free" data-reg="${esc(s.id)}" aria-label="Đăng ký ca ${s.ca} ngày ${dmOf(s.date)}">+</button></td>`;
  }).join("");
  const others = S.roster.filter((r) => r.email !== S.me.email).map((r) =>
    `<tr class="other"><th class="name">${esc(r.name)}<small>${esc(TO_SHORT[r.to] || "")}</small></th>${slots.map((s) => {
      const has = who.has(s.id + "|" + r.email), a = `data-slot-id="${esc(s.id)}" data-email="${esc(r.email)}" data-name="${esc(r.name)}"`;
      if (S.pending[s.id + "|" + r.email]) return `<td><span class="cell na pending">…</span></td>`;
      if (!isManager()) return `<td>${has ? '<span class="x">X</span>' : ""}</td>`;      // tổ trưởng / thư ký: bấm để ghi hoặc xoá ca hộ
      return `<td>${has ? `<button class="cell xbtn" data-unassign ${a} aria-label="Xoá ca của ${esc(r.name)}">X</button>` : `<button class="cell ghost" data-assign ${a} aria-label="Ghi ca hộ ${esc(r.name)}">+</button>`}</td>`;
    }).join("")}<td class="sum">${perUser[r.email] || 0}</td></tr>`).join("");
  const sumReg = slots.map((s) => `<td>${(cnt[s.id]?.t1 || 0) + (cnt[s.id]?.t2 || 0) + (cnt[s.id]?.t3 || 0)}</td>`).join("");
  const sumNeed = slots.map((s) => `<td>${needOf(s, 1) + needOf(s, 2) + needOf(s, 3)}</td>`).join("");
  const totReg = regs.filter((r) => slots.some((s) => s.id === r.slotId)).length, totNeed = slots.reduce((a, s) => a + needOf(s, 1) + needOf(s, 2) + needOf(s, 3), 0);
  const sameKn = new Set(slots.map(slotWho)).size === 1;      // mọi ca cùng khoá-ngành: bỏ hàng đó cho gọn
  // Các hàng đầu bảng dưới hàng Ca (dính khi cuộn): Môn (chỉ khi có ca ghi môn), Khoá – Ngành, số đã đăng ký
  const rowMon = slots.map((s) => `<th class="mon" title="${esc(s.mon || "")}">${s.mon ? `<span>${esc(s.mon)}</span>` : ""}</th>`).join("");
  let top = 98;
  const extra = [slots.some((s) => s.mon) && ["mon", rowMon, 46], !sameKn && ["kn", rowKn, 50], ["left", rowLeft, 38]].filter(Boolean)
    .map(([c, cells, h]) => { const t = top; top += h; return `<tr class="${c}" style="--top:${t}px;--h:${h}px">${cells}</tr>`; }).join("");
  const hr = 2 + (extra.match(/<tr /g) || []).length;
  return `<section class="dot">${head}${sameKn ? `<p class="small">Tất cả ca: ${esc(slotWho(slots[0]))}</p>` : ""}<div class="tbl-wrap"><table class="sheet">
    <thead><tr><th class="name corner" rowspan="${hr}">Họ tên GV</th>${rowDate}<th class="sum corner" rowspan="${hr}">Cộng</th></tr><tr>${rowCa}</tr>${extra}</thead>
    <tbody><tr class="me"><th class="name"><span class="you">Bạn</span><b>${esc(meRow.name)}</b><small>${esc(TO_SHORT[meRow.to] || "")}</small></th>${myCells}<td class="sum">${perUser[S.me.email] || 0}</td></tr>${others}</tbody>
    <tfoot><tr><th class="name">Tổng đăng ký</th>${sumReg}<td class="sum">${totReg}</td></tr><tr><th class="name">SL được giao</th>${sumNeed}<td class="sum">${totNeed}</td></tr></tfoot>
  </table></div></section>`;
}

// =====================================================================  Đăng ký / huỷ (hộp thoại nêu rõ vị trí ca)
const posRows = (s) => {
  const nb = neighbors(s);
  return [["Ca gần nhất trước đó", nb.prev ? `${regText(nb.prev)} (cách ${daysBetween(nb.prev.date, s.date)} ngày)` : "Chưa có"], ["Ca gần nhất sau đó", nb.next ? `${regText(nb.next)} (cách ${daysBetween(s.date, nb.next.date)} ngày)` : "Chưa có"]];
};

async function register(s) {
  const ci = caInfo(s.ca), total = totalNeed(s), taken = totalTaken(S.regsBy[s.dotId], s.id);
  if (!(await ask({ title: "Xác nhận đăng ký", text: "Bạn có chắc chắn muốn đăng ký ca thi sau không?", ok: "Đăng ký", cancel: "Huỷ", ic: "calendarCheck", warn: warnText(s),
    rows: [["Ngày", fmtLong(s.date)], ["Ca", `Ca ${s.ca} · bắt đầu ${ci.start}`], ["Có mặt tại HĐ thi", ci.arrive], ["Khoá - Ngành", slotWho(s)], ["Môn", s.mon || ""], ["Số người", `${taken}/${total}`], ...posRows(s)] }))) return;
  S.pending[s.id] = "reg"; S.render();                                      // hiện ✔ ngay, máy chủ xử lý ngầm
  const result = await shiftRequest({ mode: "register", slotId: s.id });
  if (result.ok) toast("Đã đăng ký ca thi.");
  else { delete S.pending[s.id]; S.render(); toast("Chưa đăng ký được: " + shiftMessage(result.error)); }
}

async function cancel(s, confirmed = false) {
  const ci = caInfo(s.ca);
  const block = cancelBlock(s);
  if (block) { toast(block); return; }
  if (!confirmed && !(await ask({ title: "Huỷ đăng ký ca này?", text: "Ca sẽ được bỏ khỏi lịch của bạn. Bạn có thể đăng ký lại nếu còn chỗ.", ok: "Huỷ ca này", cancel: "Giữ lại", danger: true, ic: "history",
    rows: [["Ngày", fmtLong(s.date)], ["Ca", `Ca ${s.ca} · ${ci.start}`], ["Khoá - Ngành", slotWho(s)]] }))) return;
  const r = S.myYear.find((x) => x.slotId === s.id);
  if (!r) return;
  S.pending[s.id] = "cancel"; S.render();
  const result = await shiftRequest({ mode: "cancel", slotId: s.id });
  if (result.ok) { S.pending[s.id] = "gone"; S.render(); toast("Đã huỷ ca. Ô + đã mở lại nếu bạn muốn đăng ký lại."); }
  else { delete S.pending[s.id]; S.render(); toast("Chưa huỷ được: " + shiftMessage(result.error)); }
}

/** Huỷ được khi: đợt chưa qua hạn chót đăng ký và còn ít nhất 48 giờ trước ca. Trả lý do nếu không huỷ được. */
function cancelBlock(s) {
  if (s.vanDap) return "Đây là môn vấn đáp, bạn cần tham gia để đủ số lượng, hoặc bạn có thể đổi với giảng viên khác.";
  if (!isRegOpen((S.dotsAll || S.dots).find((d) => d.id === s.dotId))) return "Đã qua hạn chót đăng ký nên không thể huỷ. Hãy nhờ người coi thi thay (đổi ca).";
  if (hoursToStart(s) < 48) return "Không thể huỷ trong vòng 48 giờ trước ca thi. Hãy nhờ người coi thi thay (đổi ca).";
  return "";
}
function hoursToStart(s) {
  return (new Date(`${s.date}T${caInfo(s.ca).start}:00+07:00`).getTime() - Date.now()) / 3600000;
}
function shiftMessage(error) {
  return ({ vandap: "Ca vấn đáp do tổ trưởng phân công, không tự đăng ký được.", vandap_cancel: "Ca vấn đáp không huỷ được, chỉ đổi người coi thi.", cancel_closed: "Đã qua hạn chót đăng ký nên không thể huỷ, chỉ có thể đổi ca.", auth: "Phiên đăng nhập hết hạn, hãy đăng nhập lại.", closed: "Đợt thi đã đóng đăng ký.", not_open: "Chưa tới giờ mở đăng ký.", overlap: "Bạn đã có ca khác cùng ngày và cùng giờ.", full: "Ca vừa đủ người.", replacement: "Không tìm thấy giảng viên thay thế.", replacement_overlap: "Giảng viên thay thế đã có ca cùng giờ.", registration: "Không tìm thấy đăng ký của bạn." })[error] || error || "Không thực hiện được thao tác.";
}
async function shiftRequest(payload) {
  if (!scriptUrl) return { ok: false, error: "Chưa cấu hình Apps Script." };
  try {
    const idToken = await auth.currentUser.getIdToken();   // dùng mã còn hạn, không bắt làm mới mỗi lần bấm
    const res = await fetch(scriptUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "shift", idToken, ...payload }) });
    return await res.json();
  } catch { return { ok: false, error: "Lỗi mạng, vui lòng thử lại." }; }
}
/** Hộp thoại cho ca đã đăng ký: nhờ người khác coi thi thay (đổi ca) hoặc huỷ ca. Trả {mode, email} hoặc null. */
function shiftDialog(s) {
  const current = S.myYear.find((r) => r.slotId === s.id), preferredTo = Number(current?.to || S.me.to);
  const busy = new Set(Object.values(S.regsBy).flat().filter((r) => r.date === s.date && Number(r.ca) === Number(s.ca) && r.email !== S.me.email).map((r) => r.email));
  const choices = S.roster.filter((t) => t.email !== S.me.email && !busy.has(t.email)).sort((a, b) => (Number(b.to) === preferredTo) - (Number(a.to) === preferredTo) || byTen(a.name, b.name));
  const block = cancelBlock(s), canCancel = !block, ci = caInfo(s.ca);
  return new Promise((resolve) => {
    const bg = document.createElement("div"); bg.className = "aw-od-bg";
    bg.innerHTML = `<div class="aw-od" role="dialog" aria-modal="true" aria-labelledby="sdTitle">
      <button type="button" class="aw-od-x" id="sdClose" aria-label="Đóng">✕</button>
      <h2 id="sdTitle">Ca coi thi của bạn</h2>
      <p class="aw-od-sub"><b>${esc(fmtLong(s.date))}</b><br>Ca ${s.ca} · bắt đầu ${ci.start} (có mặt ${ci.arrive})</p>
      ${s.vanDap ? `<div class="warnbox">Đây là môn <b>vấn đáp</b>, bạn cần tham gia để đủ số lượng, hoặc bạn có thể đổi với giảng viên khác.</div>` : ""}
      <div class="sd-block"><b>Nhờ người khác coi thi thay</b>
        ${choices.length ? `<select class="sel field" id="sdWho"><option value="">Chọn giảng viên…</option>${choices.map((t) => `<option value="${esc(t.email)}">${esc(t.name)} (${esc(TO_SHORT[t.to] || "")})</option>`).join("")}</select>
        <button type="button" class="primary wide" id="sdSwap" disabled>Đổi ca cho người này</button>` : `<p class="small">Chưa có giảng viên nào rảnh vào giờ này.</p>`}</div>
      ${s.vanDap ? "" : `<div class="sd-block"><b>Không coi thi ca này nữa</b>
        <button type="button" class="danger wide" id="sdCancel" ${canCancel ? "" : "disabled"}>Huỷ ca này</button>
        ${canCancel ? "" : `<p class="small">${esc(block)}</p>`}</div>`}
    </div>`;
    document.body.appendChild(bg);
    const done = (v) => { document.removeEventListener("keydown", onKey); bg.remove(); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape") done(null); };
    document.addEventListener("keydown", onKey);
    bg.onclick = (e) => { if (e.target === bg) done(null); };
    bg.querySelector("#sdClose").onclick = () => done(null);
    const who = bg.querySelector("#sdWho"), swap = bg.querySelector("#sdSwap");
    if (who) { who.onchange = () => (swap.disabled = !who.value); swap.onclick = () => done({ mode: "exchange", email: who.value }); }
    bg.querySelector("#sdCancel")?.addEventListener("click", () => done({ mode: "cancel" }));
    bg.querySelector("#sdClose").focus();
  });
}
async function exchange(s) {
  const pick = await shiftDialog(s);
  if (!pick) return;
  if (pick.mode === "cancel") return cancel(s, true);
  S.pending[s.id] = "cancel"; S.render();
  const result = await shiftRequest({ mode: "exchange", slotId: s.id, replacementEmail: pick.email });
  if (result.ok) { S.pending[s.id] = "gone"; S.render(); toast("Đã đổi ca."); }
  else { delete S.pending[s.id]; S.render(); toast("Chưa đổi được: " + shiftMessage(result.error)); }
}

/** Tổ trưởng / thư ký ghi hoặc xoá ca hộ một GV (bấm ô trên Bảng giảng viên). */
async function assignOne(el, mode) {
  const s = findSlot(el.dataset.slotId); if (!s) return;
  const add = mode === "add", key = s.id + "|" + el.dataset.email;
  if (!(await ask({ title: add ? `Ghi ca hộ ${el.dataset.name}?` : `Xoá ca của ${el.dataset.name}?`, ok: add ? "Ghi ca" : "Xoá ca", cancel: "Thôi", danger: !add,
    rows: [["Ngày", fmtLong(s.date)], ["Ca", `Ca ${s.ca} · ${caInfo(s.ca).start}`], ["Khoá - Ngành", slotWho(s)]],
    text: add ? "Dùng khi giảng viên đăng ký qua Excel / Google Sheet hoặc nhờ bạn ghi." : "Ca sẽ bị bỏ khỏi lịch của giảng viên này." }))) return;
  S.pending[key] = 1; S.render();
  try {
    const res = await fetch(scriptUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "assign", idToken: await auth.currentUser.getIdToken(), mode, items: [{ slotId: s.id, email: el.dataset.email }] }) });
    const j = await res.json(), why = j.skipped?.[0]?.why;
    toast(j.ok && j.done ? (add ? "Đã ghi ca." : "Đã xoá ca.") : "Chưa làm được: " + ({ full: "ca đã đủ người", overlap: "GV đã có ca trùng giờ", already: "GV đã có ca này", forbidden: "ngoài quyền của bạn", registration: "GV không có ca này" }[why] || j.error || "lỗi"));
  } catch { toast("Lỗi mạng, thử lại."); }
  delete S.pending[key]; S.render();
}

/** Cú bấm trong trang của giảng viên; trả true nếu đã xử lý. */
export function meClick(e, { store }) {
  let el;
  if (regViewClick(e)) return true;
  if ((el = e.target.closest("[data-reg],[data-cancel],[data-exchange]"))) {
    const s = findSlot(el.dataset.reg || el.dataset.cancel || el.dataset.exchange);
    if (s) {
      if (el.dataset.reg) register(s); else if (el.dataset.exchange) exchange(s); else cancel(s);
    }
    return true;
  }
  if ((el = e.target.closest("[data-dot]"))) { S.fDot = el.dataset.dot; S.render(); return true; }
  if ((el = e.target.closest("[data-assign]"))) { assignOne(el, "add"); return true; }
  if ((el = e.target.closest("[data-unassign]"))) { assignOne(el, "remove"); return true; }
  if ((el = e.target.closest("[data-cal]"))) { const r = S.myYear.find((x) => x.id === el.dataset.cal); if (r) calDialog([r]); return true; }
  if (e.target.closest("[data-calall]")) { const today = todayIso(); calDialog(S.myYear.filter((r) => r.date >= today).sort((a, b) => a.date.localeCompare(b.date) || a.ca - b.ca)); return true; }
  return false;
}
export function meChange(e) {
  if (regViewChange(e)) return true;
  const sel = e.target.closest("[data-sel]");
  if (!sel) return false;
  ({ dot: () => (S.fDot = sel.value), khoa: () => (S.fKhoa = sel.value), nganh: () => (S.fNganh = sel.value) })[sel.dataset.sel]?.();
  S.render();
  return true;
}
