// Lời chào + việc hôm nay / ngày mai của chính người đang đăng nhập: dạy, coi thi, hạn nộp đề, ngày thi mình chấm,
// hạn đăng ký coi thi; và nhắc việc chưa làm (chưa nộp đề, còn thiếu ca coi thi). Hôm nay in đậm, ngày mai nhạt hơn.
import { S, esc, todayIso, isoOf, fmtLong, isRegOpen } from "./core.js";
import { upcomingItems } from "./mytkb.js";

const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00"); d.setDate(d.getDate() + n); return isoOf(d); };
const dm = (iso) => iso.slice(8).replace(/^0/, "") + "/" + iso.slice(5, 7).replace(/^0/, "");
const greet = () => { const h = new Date().getHours(); return h < 11 ? "Chào buổi sáng" : h < 14 ? "Chào buổi trưa" : h < 18 ? "Chào buổi chiều" : "Chào buổi tối"; };
const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

/** Môn ra đề / chấm thi của tôi trong năm học hiện tại. Chỉ tính khi tổ trưởng / quản trị đã gửi mail báo phân công cho mình
 *  (phân công còn đang soạn, vd HK II chưa xong, thì không nhắc). */
function myRade() {
  const me = S.me.email;
  return (S.radeMine || []).filter((r) => r.namHoc === S.cfg.namHoc).map((r) => { const n = r.notified || {};
    return { ...r,
      isRa: (r.raDes || [r.raDe]).includes(me) && [...(n.raDes || []), n.raDe].includes(me),
      isGk: [...(r.gk1s || []), ...(r.gk2s || []), ...(r.gks || []), r.gk1, r.gk2].includes(me) && [...(n.gks || []), n.gk1, n.gk2].includes(me) }; });
}

function itemsOn(d, ups, rade) {
  const out = [];
  ups.filter((x) => x.date === d).forEach((x) => out.push(x.kind === "thi"
    ? { go: "me:mine", k: "thi", t: `Coi thi${x.vanDap ? " vấn đáp" : ""} ca ${x.ca} · ${x.time}`, s: `có mặt ${x.arrive}${x.title && !x.title.startsWith("Coi thi") ? ` · ${x.title}` : ""}${x.where ? ` · ${x.where}` : ""}` }
    : { go: "me:tkb", k: "day", t: `Dạy ${x.title} · ${x.time}`, s: [x.sub, x.where].filter(Boolean).join(" · ") }));
  rade.filter((r) => r.isRa && !r.daNop && r.hanNop === d).forEach((r) => out.push({ go: "me:rade", k: "warn", t: `Hạn nộp đề ${r.hocPhan}`, s: r.lop || "" }));
  rade.filter((r) => r.isGk && r.ngayThi === d).forEach((r) => out.push({ go: "me:rade", k: "rade", t: `Thi ${r.hocPhan} (bạn chấm thi)`, s: r.lop || "" }));
  if (S.me.to) (S.dotsAll || S.dots || []).filter((x) => isRegOpen(x) && x.deadline && isoOf(new Date(x.deadline.toMillis())) === d)
    .forEach((x) => out.push({ go: "me:register", k: "warn", t: `Hạn chót đăng ký coi thi ${hm(x.deadline.toMillis())}`, s: x.name || "" }));
  return out;
}

/** Việc chưa làm (không gắn ngày): đề chưa nộp, còn thiếu ca coi thi khi có đợt đang mở. */
function todos(rade, today) {
  const out = [], chua = rade.filter((r) => r.isRa && !r.daNop && !(r.ngayThi && r.ngayThi < today));
  const late = chua.filter((r) => r.hanNop && r.hanNop < today), rest = chua.filter((r) => !(r.hanNop && r.hanNop <= addDays(today, 1)) && !late.includes(r));
  if (late.length) out.push({ go: "me:rade", k: "warn", t: `Quá hạn nộp đề: ${late.map((r) => r.hocPhan).join(", ")}` });
  if (rest.length) out.push({ go: "me:rade", k: "todo", t: `Chưa nộp đề: ${rest.map((r) => r.hocPhan).join(", ")}`, s: rest.some((r) => r.hanNop) ? `hạn sớm nhất ${dm(rest.map((r) => r.hanNop).filter(Boolean).sort()[0])}` : "" });
  if (S.me.to) {
    const min = S.cfg.minCa || 20, have = Number(S.me.prior || 0) + (S.myYear || []).length, open = (S.dotsAll || S.dots || []).filter(isRegOpen);
    if (have < min && open.length) out.push({ go: "me:register", k: "todo", t: `Còn thiếu ${min - have} ca coi thi`, s: `${open.length} đợt đang mở đăng ký` });
  }
  return out;
}

const li = (x) => `<li><button type="button" class="ag-it ag-k-${x.k}" data-go="${x.go}"><b>${esc(x.t)}</b>${x.s ? `<span>${esc(x.s)}</span>` : ""}</button></li>`;

export function agendaHtml(extra = "") {
  const today = todayIso(), tmr = addDays(today, 1), ups = upcomingItems(60), rade = myRade();
  const a = itemsOn(today, ups, rade), b = itemsOn(tmr, ups, rade), td = todos(rade, today);
  return `<div class="ad-hero ag"><p>${greet()}, ${esc(S.me.name || "")} · ${esc(fmtLong(today))}${extra}</p>
    <div class="ag-days">
      <div class="ag-day ag-today"><h3>Hôm nay</h3>${a.length || td.length ? `<ul>${a.map(li).join("")}${td.map(li).join("")}</ul>` : `<p class="ag-none">Không có lịch dạy hay coi thi.</p>`}</div>
      <div class="ag-day ag-tmr"><h3>Ngày mai · ${esc(fmtLong(tmr))}</h3>${b.length ? `<ul>${b.map(li).join("")}</ul>` : `<p class="ag-none">Chưa có việc gì.</p>`}</div>
    </div></div>`;
}
