// Tra cứu nhanh trên thanh trên cùng. Gõ tên người ("Diệp", "Lê Ngọc Diệp") → đủ thông tin của người đó: phân công giảng dạy,
// ra đề & chấm thi, lịch coi thi, lịch dạy. Gõ ngày / ca / môn / lớp / phòng ("15/12 nói 3", "ca 3 16/12", "thứ 3 D104") → tra theo nội dung.
import { S, $, esc, caInfo, dowOf, dmOf, slotWho, totalNeed, visibleSlots, manageTos, allScope, notOpenYet, isManager } from "./core.js";
import { THU, tkbOn } from "./tkb.js";
import { tietTime } from "./mytkb.js";
import { pcgdRows, tietOf, PC_HKL } from "./pcgd.js";
import { radeShown } from "./rade.js";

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
      && (!dates.length || dates.some((d) => tkbOn(r, d, rows)))
      && hasWords([r.name, r.hocPhan, r.lop, r.phong, r.phong ? "phong " + r.phong : ""].join(" "), words))
    .sort((a, b) => a.thu - b.thu || parseInt(a.tiet) - parseInt(b.tiet));
}

/** Phân công ra đề & chấm thi khớp câu tra cứu: tên môn, lớp, khoá, tổ, tên GV ra đề / giám khảo; có ngày d/m thì theo ngày thi. */
const TO_CHIP = { 1: "SPA", 2: "NNA", 3: "NNCB" };
const KH_LBL = { HE: "Cải thiện hè", MT: "Lớp mở thêm" };
export function searchRade(q, rows, nameOf) {
  let t = norm(q);
  const dates = [...t.matchAll(/(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{2,4}))?/g)].map((m) => [Number(m[1]), Number(m[2])]);
  t = t.replace(/(\d{1,2})\s*[\/.-]\s*(\d{1,2})(?:\s*[\/.-]\s*(\d{2,4}))?/g, " ").replace(/\bca\s*[1-4]\b/, " ");
  const words = t.split(/\s+/).filter(Boolean);
  if (!dates.length && !words.length) return [];
  const people = (r) => ({ ra: r.raDes || [r.raDe].filter(Boolean), g1: r.gk1s || [r.gk1].filter(Boolean), g2: r.gk2s || [r.gk2].filter(Boolean) });
  const isName = (n) => words.length > 0 && words.every((w) => norm(n).split(/\s+/).includes(w));
  const all = (r) => { const p = people(r); return [...p.ra, ...p.g1, ...p.g2].map(nameOf); };
  const byName = words.length > 1 && rows.some((r) => all(r).some(isName));
  return rows.map((r) => {
    if (dates.length && !(r.ngayThi && dates.some(([d, m]) => r.ngayThi.endsWith(`-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`)))) return null;
    const who = all(r), kh = KH_LBL[r.khoa] || r.khoa || "";
    if (byName ? !who.some(isName) : !hasWords([r.hocPhan, r.lop, kh, TO_CHIP[r.to], r.ghiChu, ...who].join(" "), words)) return null;
    return { r, p: people(r), hit: new Set(who.filter(isName)), kh };
  }).filter(Boolean).sort((a, b) => (a.r.hk - b.r.hk) || (a.r.to - b.r.to) || String(a.r.khoa).localeCompare(String(b.r.khoa)) || String(a.r.hocPhan).localeCompare(String(b.r.hocPhan), "vi"));
}

/** Tên người khớp câu tra cứu: mọi chữ gõ vào trùng nguyên một chữ trong họ tên; không có ai thì thử khớp đầu chữ ("ngọc d" → Lê Ngọc Diệp).
 *  Câu có ngày, "ca 3", số (Nói 3, D104) thì không phải tra tên. people: [{key, name}] */
export function findPeople(q, people) {
  // Gõ có dấu thì so có dấu ("viết" không ra cô "Việt"); gõ không dấu thì bỏ dấu cả hai bên
  const tone = /[^\x00-\x7f]/.test(q), f = (x) => (tone ? String(x || "").normalize("NFC").toLowerCase() : norm(x));
  const t = f(q).trim();
  if (!t || /\d/.test(t)) return [];
  const words = t.split(/\s+/).filter(Boolean);
  const toks = (n) => f(n).split(/\s+/);
  const exact = people.filter((p) => words.every((w) => toks(p.name).includes(w)));
  if (exact.length) return exact;
  return words.join("").length >= 2 ? people.filter((p) => words.every((w) => toks(p.name).some((x) => x.startsWith(w)))) : [];
}

function results(q) {
  const slots = S.dots.filter((d) => isManager() || !notOpenYet(d)).flatMap((d) => visibleSlots(d.id).map((s) => ({ ...s, dotName: d.name })));
  const regs = S.dots.flatMap((d) => S.regsBy[d.id] || []);
  const names = new Map(S.roster.map((r) => [r.email, r.name]));
  return searchSlots(q, slots, regs, (e) => names.get(e));
}

let qMode = "all", qPick = "", lastQ = "", topic = false;
const TO_NM = { 1: "Tổ SPA", 2: "Tổ NNA", 3: "Tổ NNCB" };
/** Mọi người có thể tra: GV trong danh sách + GV ngoài khoa có tên trong phân công ra đề / giảng dạy. */
function allPeople() {
  const ppl = S.roster.map((r) => ({ key: r.email, name: r.name, to: r.to, phone: r.phone }));
  const ext = new Set([...(S.rade || []).flatMap((r) => [...(r.raDes || []), ...(r.gk1s || []), ...(r.gk2s || []), ...(r.gks || [])]), ...pcgdRows().map((r) => r.gv)].filter((e) => String(e).startsWith("ext:")));
  ext.forEach((e) => ppl.push({ key: e, name: e.slice(4), ext: true }));
  return ppl;
}
const dmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
const fmt = (x) => String(Math.round((Number(x) || 0) * 100) / 100).replace(".", ",");
/** Thẻ một người: phân công giảng dạy, ra đề & chấm thi, lịch coi thi, lịch dạy — mỗi phần chỉ hiện khi có. */
function personHtml(p) {
  const e = p.key, today = new Date().toISOString().slice(0, 10);
  const sec = (title, n, body) => `<div class="small qr-h"><b>${title}</b>${n ? ` · ${n}` : ""}</div>${body}`;
  const none = (t) => `<div class="qr small muted">${t}</div>`;
  // 1) Phân công giảng dạy (của tổ mình / cả khoa với quản trị; tổ trưởng đang soạn thì GV chưa thấy)
  const pc = pcgdRows().filter((r) => r.gv === e).sort((a, b) => (Number(a.hk) || 9) - (Number(b.hk) || 9) || String(a.hp).localeCompare(String(b.hp), "vi"));
  const pcTot = pc.reduce((a, r) => a + tietOf(r), 0);
  const pcHtml = pc.length ? sec("Phân công giảng dạy", `${pc.length} lớp học phần · ${fmt(pcTot)} tiết quy đổi${pc[0].state === "chinhthuc" ? "" : " (dự kiến)"}`,
    pc.map((r) => `<div class="qr"><div><b>${esc(r.hp)}</b> · ${esc(r.lop)} · ${PC_HKL[r.hk] && Number(r.hk) ? PC_HKL[r.hk] : "chưa rõ HK"}</div><div class="small">${r.siSo ? `${esc(r.siSo)} SV · ` : ""}${[r.lt ? r.lt + " LT" : "", r.th ? r.th + " TH" : "", r.bt ? r.bt + " BT" : ""].filter(Boolean).join(" · ")} → <b>${fmt(tietOf(r))}</b> tiết</div></div>`).join("")) : "";
  // 2) Ra đề & chấm thi
  const nm = (x) => (String(x).startsWith("ext:") ? x.slice(4) : S.roster.find((y) => y.email === x)?.name || x);
  const rd = (S.rade || []).filter((r) => r.namHoc === S.cfg.namHoc && radeShown(r)).map((r) => {
    const ra = r.raDes || [r.raDe].filter(Boolean), g1 = r.gk1s || [r.gk1].filter(Boolean), g2 = r.gk2s || [r.gk2].filter(Boolean), gk = r.gks || [];
    const roles = [ra.includes(e) && "Ra đề", g1.includes(e) && "Giám khảo 1", g2.includes(e) && "Giám khảo 2", !g1.includes(e) && !g2.includes(e) && gk.includes(e) && "Giám khảo"].filter(Boolean);
    return roles.length ? { r, roles, ra, g1, g2 } : null;
  }).filter(Boolean).sort((a, b) => a.r.hk - b.r.hk || (a.r.ngayThi || "9").localeCompare(b.r.ngayThi || "9"));
  const me = (a) => a.map((x) => (x === e ? `<mark>${esc(nm(x))}</mark>` : esc(nm(x)))).join(", ") || "—";
  const HKR = { 1: "HK I", 2: "HK II", 3: "HK hè" };
  const rdHtml = rd.length ? sec("Ra đề & chấm thi", `${rd.length} học phần`, rd.map(({ r, roles, ra, g1, g2 }) => `<div class="qr"><div><b>${esc(r.hocPhan)}</b> · ${esc(TO_CHIP[r.to] || "")}${r.lop ? ` ${esc(r.lop)}` : ""} · ${HKR[r.hk] || ""} · <mark>${roles.join(", ")}</mark></div>
      <div class="small">${r.ngayThi ? `Thi ${dmy(r.ngayThi)}${r.thiNote ? ` (${esc(r.thiNote)})` : ""}` : r.thiNote ? esc(r.thiNote) : "Chưa có ngày thi"}${r.hanNop ? ` · Hạn nộp đề ${dmy(r.hanNop)}` : ""}${r.daNop ? " · ✓ đã nộp đề" : ""}</div>
      <div class="qr-who small"><b>Ra đề:</b> ${me(ra)}<br><b>GK1:</b> ${me(g1)}<br><b>GK2:</b> ${me(g2)}</div></div>`).join("")) : "";
  // 3) Lịch coi thi (mọi đợt của năm học)
  const slots = new Map(S.dots.flatMap((d) => visibleSlots(d.id).map((s) => [s.id, { ...s, dotName: d.name }])));
  const ct = S.dots.flatMap((d) => S.regsBy[d.id] || []).filter((r) => r.email === e && slots.has(r.slotId)).map((r) => slots.get(r.slotId)).sort((a, b) => a.date.localeCompare(b.date) || a.ca - b.ca);
  const sap = ct.filter((s) => s.date >= today).length;
  const rn = new Map(S.roster.map((x) => [x.email, x.name])), allRegs = S.dots.flatMap((d) => S.regsBy[d.id] || []);
  const coi = (s) => allRegs.filter((r) => r.slotId === s.id).sort((a, b) => (b.email === e) - (a.email === e)).map((r) => (r.email === e ? `<mark>${esc(p.name)}</mark>` : esc(rn.get(r.email) || r.name || r.email))).join(", ");
  const ctHtml = ct.length ? sec(`Lịch coi thi của ${esc(p.name)}`, `${ct.length} ca${sap ? ` · ${sap} ca sắp tới` : ""}`, ct.map((s) => `<div class="qr ${s.date < today ? "qr-past" : ""}"><div><b>${esc(dowOf(s.date))} ${dmOf(s.date)}</b> · Ca ${s.ca} (${caInfo(s.ca).start}) · ${esc(slotWho(s))}${s.mon ? ` · <b>${esc(s.mon)}</b>` : ""}</div><div class="qr-who small"><b>Coi thi:</b> ${coi(s)}</div><div class="small">${esc(s.dotName)}${s.date < today ? " · đã qua" : ""}</div></div>`).join("")) : "";
  // 4) Lịch dạy: quản lý xem của tổ mình / cả khoa; GV chỉ có lịch của chính mình
  const tk = (e === S.me.email ? S.tkbMine || [] : isManager() ? (S.tkbAll || []).filter((t) => t.email === e && (allScope() || manageTos().includes(Number(t.to)))) : [])
    .slice().sort((a, b) => a.thu - b.thu || parseInt(a.tiet) - parseInt(b.tiet));
  const tkHtml = tk.length ? sec(`Lịch dạy của ${esc(p.name)} (thời khoá biểu)`, `${tk.length} buổi/tuần`, tk.map((t) => `<div class="qr"><div><b>${esc(THU[t.thu])}</b> · tiết ${esc(t.tiet)}${tietTime(t.tiet) ? ` (${tietTime(t.tiet)})` : ""} · <b>${esc(t.hocPhan)}</b> · ${esc(t.lop)}${t.phong ? ` · P. ${esc(t.phong)}` : ""}</div>${t.tuNgay || t.denNgay ? `<div class="small">${t.tuNgay ? `từ ${dmy(t.tuNgay)}` : ""} ${t.denNgay ? `đến ${dmy(t.denNgay)}` : ""}</div>` : ""}</div>`).join("")) : "";
  const head = `<div class="qr qp-head"><div class="qp-name">${esc(p.name)}</div><div class="small">${p.ext ? "GV ngoài khoa" : esc(TO_NM[p.to] || "")}${p.phone ? ` · ${esc(p.phone)}` : ""}</div></div>`;
  const body = pcHtml + rdHtml + ctHtml + tkHtml;
  return head + (body || none("Chưa có phân công giảng dạy, ra đề, chấm thi hay lịch coi thi nào trong năm học này."));
}

function render() {
  const q = $("qSearch").value.trim(), box = $("qResults");
  if (!q) { box.hidden = true; return; }
  if (q !== lastQ) { qPick = ""; topic = false; lastQ = q; }
  // Gõ tên người → ra đủ thông tin của người đó; gõ ngày / môn / lớp / phòng → tra như cũ
  const found = topic ? [] : findPeople(q, allPeople());
  if (found.length) {
    const one = found.length === 1 ? found[0] : found.find((p) => p.key === qPick);
    const chips = found.length > 1 ? `<div class="qr"><div class="small">${found.length} người khớp "${esc(q)}". Chọn một người:</div><div class="qp-chips">${found.slice(0, 20).map((p) => `<button type="button" class="${one && one.key === p.key ? "on" : ""}" data-qpick="${esc(p.key)}">${esc(p.name)}${p.ext ? " (ngoài khoa)" : p.to ? ` <span class="muted">· ${esc(TO_NM[p.to].replace("Tổ ", ""))}</span>` : ""}</button>`).join("")}</div></div>` : "";
    box.innerHTML = chips + (one ? personHtml(one) : "") + `<div class="qr small"><button type="button" class="linkbtn" data-qtopic="1">Không phải tìm người? Tìm "${esc(q)}" trong tên môn, lớp, phòng</button></div>`;
    box.hidden = false;
    return;
  }
  const list = results(q);
  const tkb = searchTkb(q, isManager() ? (S.tkbAll || []).filter((t) => allScope() || manageTos().includes(Number(t.to))) : S.tkbMine || [], S.cfg.namHoc);   // GV thường: lịch dạy của mình
  const tkbHtml = tkb.length ? `<div class="small qr-h"><b>Lịch dạy (thời khoá biểu)</b> · ${tkb.length} buổi${tkb.length > 30 ? " (hiện 30 buổi đầu)" : ""}</div>` + tkb.slice(0, 30).map((t) => `<div class="qr">
      <div><b>${esc(THU[t.thu])}</b> · tiết ${esc(t.tiet)}${tietTime(t.tiet) ? ` (${tietTime(t.tiet)})` : ""} · <b>${esc(t.hocPhan)}</b> · ${esc(t.lop)}${t.phong ? ` · P. ${esc(t.phong)}` : ""}</div>
      <div class="qr-who">${esc(t.name)}</div></div>`).join("") : "";
  const nm = (e) => (String(e).startsWith("ext:") ? e.slice(4) : S.roster.find((x) => x.email === e)?.name || e);
  const rade = searchRade(q, (S.rade || []).filter((r) => r.namHoc === S.cfg.namHoc && radeShown(r)), nm);
  const ppl = (a, hit) => a.map((e) => (hit.has(nm(e)) ? `<mark>${esc(nm(e))}</mark>` : esc(nm(e)))).join(", ") || "—";
  const phone = (e) => S.roster.find((x) => x.email === e)?.phone || "";
  const HKL = { 1: "HK I", 2: "HK II", 3: "HK hè" };
  const radeHtml = rade.length ? `<div class="small qr-h"><b>Ra đề & chấm thi</b> · ${rade.length} học phần${rade.length > 30 ? " (hiện 30 đầu)" : ""}</div>` + rade.slice(0, 30).map(({ r, p, hit, kh }) => `<div class="qr">
      <div><b>${esc(r.hocPhan)}</b> · ${esc(TO_CHIP[r.to] || "")} ${esc(kh)}${r.lop ? ` · ${esc(r.lop)}` : ""} · ${HKL[r.hk] || ""}</div>
      <div class="small">${r.ngayThi ? `Thi ${r.ngayThi.split("-").reverse().join("/")}${r.thiNote ? ` (${esc(r.thiNote)})` : ""}` : r.thiNote ? esc(r.thiNote) : "Chưa có ngày thi"}${r.hanNop ? ` · Hạn nộp đề ${r.hanNop.split("-").reverse().join("/")}` : ""}${r.daNop ? " · ✓ đã nộp đề" : ""}</div>
      <div class="qr-who"><b>Ra đề:</b> ${ppl(p.ra, hit)}${p.ra.map(phone).filter(Boolean).length ? ` <span class="small muted">(${esc([...new Set(p.ra.map(phone).filter(Boolean))].join(", "))})</span>` : ""}<br><b>GK1:</b> ${ppl(p.g1, hit)}<br><b>GK2:</b> ${ppl(p.g2, hit)}</div></div>`).join("") : "";
  // 3 loại tra cứu: lịch coi thi và thời khoá biểu (lịch dạy); bấm nút để chỉ xem một loại
  const mode = (qMode === "thi" && !list.length) || (qMode === "day" && !tkb.length) || (qMode === "rade" && !rade.length) ? "all" : qMode;
  const tabs = `<div class="qtabs">${[["all", "Tất cả"], ["thi", `Lịch coi thi (${list.length})`], ["day", `Lịch dạy (${tkb.length})`], ["rade", `Ra đề & chấm thi (${rade.length})`]].map(([k, l]) => `<button type="button" class="${mode === k ? "on" : ""}" data-qmode="${k}">${l}</button>`).join("")}</div>`;
  const thiHtml = list.length
    ? `<div class="small qr-h"><b>Lịch coi thi</b> · ${list.length} ca${list.length > 30 ? " (hiện 30 ca đầu)" : ""}</div>` + list.slice(0, 30).map(({ s, who, hit }) => `<div class="qr">
        <div><b>${esc(dowOf(s.date))} ${dmOf(s.date)}</b> · Ca ${s.ca} (${caInfo(s.ca).start}) · ${esc(slotWho(s))}${s.mon ? ` · <b>${esc(s.mon)}</b>` : ""}</div>
        <div class="small">${esc(s.dotName)} · ${who.length}/${totalNeed(s)} GV</div>
        <div class="qr-who">${hit.length ? `${hit.map((n) => `<mark>${esc(n)}</mark>`).join(", ")}${who.length > hit.length ? ` <span class="small muted">cùng ${who.length - hit.length} GV khác</span>` : ""}` : who.length ? who.map(esc).join(", ") : `<span class="muted">Chưa có ai coi thi</span>`}</div></div>`).join("") : "";
  box.innerHTML = !list.length && !tkb.length && !rade.length
    ? `<div class="qr muted">Không thấy ca thi, buổi dạy hay phân công ra đề nào. Thử: <b>15/12</b>, <b>15/12 ca 4</b>, <b>Nói 3</b>, <b>thứ 3 D104</b>, hoặc tên giảng viên.</div>`
    : tabs + (mode === "all" || mode === "thi" ? thiHtml : "") + (mode === "all" || mode === "rade" ? radeHtml : "") + (mode === "all" || mode === "day" ? tkbHtml : "");
  box.hidden = false;
}

export function initSearch() {
  const inp = $("qSearch");
  if (!inp || inp.dataset.ready) return;
  inp.dataset.ready = "1";
  let t;
  inp.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => { if (inp.value.trim() && !S.allRegs) { S.loadAllRade?.(); S.loadAllRegs?.().then(() => setTimeout(render, 300)); } render(); }, 150); });   // chỉ tải dữ liệu cả khoa khi thật sự tìm; tải xong thì tìm lại
  inp.addEventListener("focus", render);
  inp.addEventListener("keydown", (e) => { if (e.key === "Escape") { inp.value = ""; $("qResults").hidden = true; inp.blur(); } });
  // composedPath: nút vừa bấm có thể đã bị vẽ lại (rời khỏi trang) nên không dùng closest
  document.addEventListener("click", (e) => { if (!e.composedPath().includes($("qBox"))) $("qResults").hidden = true; });
  $("qResults").addEventListener("click", (e) => {
    const b = e.target.closest("[data-qmode],[data-qpick],[data-qtopic]"); if (!b) return;
    if (b.dataset.qmode) qMode = b.dataset.qmode;
    if (b.dataset.qpick) qPick = b.dataset.qpick;
    if (b.dataset.qtopic) topic = true;
    render();
  });
}
