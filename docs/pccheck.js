// Đối chiếu Phân công giảng dạy ↔ Thời khoá biểu: báo cho tổ trưởng / quản trị khoa môn nào có phân công mà chưa có TKB,
// và buổi dạy nào có trong TKB mà chưa có phân công (hoặc phân công ghi GV khác). Chỉ đọc dữ liệu đã tải, không ghi gì.
import { S, esc, manageTos } from "./core.js";
import { pcgdRows, normLop } from "./pcgd.js";
import { tkbHk } from "./tkb.js";
import { splitLops } from "./rade.js";

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
const lopC = (l) => normLop(l).replace(/[^a-z0-9]/gi, "").toUpperCase();
const HKN = { 1: "HK I", 2: "HK II" };
const TO_CHIP = { 1: "SPA", 2: "NNA", 3: "NNCB" };
const nameOf = (e) => (String(e).startsWith("ext:") ? String(e).slice(4) : S.roster.find((r) => r.email === e)?.name || e);

/** tos: các tổ cần đối chiếu (mặc định tổ mình quản lý). */
export function pcTkbGaps(tos = manageTos()) {
  // Ô lớp ghi nhiều lớp ("DH14NNAA DH14NNAB"): tách từng lớp để so
  const pc = pcgdRows().filter((r) => tos.includes(Number(r.to)) && r.hp && r.lop && r.gv).flatMap((r) => splitLops(r.lop).map((lop) => ({ ...r, lop })));
  const tk = (S.tkbAll || []).filter((t) => tos.includes(Number(t.to)) && t.hocPhan && t.lop && [1, 2].includes(tkbHk(t))).flatMap((t) => splitLops(t.lop).map((lop) => ({ ...t, lop })));
  const hkOk = (h, th) => !Number(h) || Number(h) === th;
  const hasTkb = {}; tk.forEach((t) => (hasTkb[`${t.to}|${tkbHk(t)}`] = true));
  const noTkb = [], noPc = [], hkEmpty = new Set(), seen = new Set();
  pc.filter((r) => !String(r.gv).startsWith("ext:")).forEach((r) => {             // GV khoa khác không có TKB trong app
    const ok = tk.some((t) => t.email === r.gv && norm(t.hocPhan) === norm(r.hp) && lopC(t.lop) === lopC(r.lop) && hkOk(r.hk, tkbHk(t)));
    if (ok) return;
    const hs = Number(r.hk) ? [Number(r.hk)] : [1, 2];
    if (hs.every((h) => !hasTkb[`${r.to}|${h}`])) { hs.forEach((h) => hkEmpty.add(`${r.to}|${h}`)); return; }   // cả học kỳ chưa nhập TKB: báo gộp 1 dòng
    noTkb.push({ to: Number(r.to), hk: Number(r.hk), hp: r.hp, lop: r.lop, gv: r.gv });
  });
  tk.forEach((t) => {
    const h = tkbHk(t), k = `${t.email}|${norm(t.hocPhan)}|${lopC(t.lop)}|${h}`;
    if (seen.has(k)) return; seen.add(k);
    const same = pc.filter((r) => norm(r.hp) === norm(t.hocPhan) && lopC(r.lop) === lopC(t.lop) && hkOk(r.hk, h));
    if (same.some((r) => r.gv === t.email)) return;
    noPc.push({ to: Number(t.to), hk: h, hp: t.hocPhan, lop: t.lop, gv: t.email, pcGv: same.map((r) => r.gv) });
  });
  const noPcTo = tos.filter((t) => !pc.some((r) => Number(r.to) === t) && tk.some((x) => Number(x.to) === t));
  return { noTkb, noPc, hkEmpty: [...hkEmpty].map((k) => k.split("|").map(Number)), noPcTo };
}

const cnt = (g) => g.noTkb.length + g.noPc.length + g.hkEmpty.length + g.noPcTo.length;

/** Dòng nhắc ngắn cho trang Tổng quan (bấm để mở trang TKB xem chi tiết). */
export function pcGapLine(tos = manageTos()) {
  const g = pcTkbGaps(tos); if (!cnt(g)) return "";
  const parts = [g.noTkb.length && `${g.noTkb.length} môn có phân công nhưng chưa có TKB`, g.noPc.length && `${g.noPc.length} buổi TKB chưa có trong phân công`,
    g.hkEmpty.length && `${g.hkEmpty.length} tổ / học kỳ chưa nhập TKB`, g.noPcTo.length && `tổ ${g.noPcTo.map((t) => TO_CHIP[t]).join(", ")} chưa nhập phân công`].filter(Boolean);
  return `<div class="warnbox"><b>Phân công giảng dạy và thời khoá biểu chưa khớp:</b> ${esc(parts.join("; "))}.
    <button class="link" data-go="mg:tkb" data-scope="${tos.length === 3 ? "all" : "to"}">Xem chi tiết để bổ sung</button></div>`;
}

/** Danh sách đầy đủ cho trang Thời khoá biểu. */
export function pcGapHtml(tos = manageTos()) {
  const g = pcTkbGaps(tos); if (!cnt(g)) return "";
  const who = (x) => `${esc(x.hp)} · ${esc(x.lop)}${x.hk ? ` · ${HKN[x.hk]}` : ""} · <b>${esc(nameOf(x.gv))}</b>${tos.length > 1 ? ` <span class="small">(tổ ${TO_CHIP[x.to]})</span>` : ""}`;
  const list = (xs, f) => `<ul>${xs.slice(0, 15).map((x) => `<li>${f(x)}</li>`).join("")}${xs.length > 15 ? `<li class="muted">… và ${xs.length - 15} dòng khác</li>` : ""}</ul>`;
  return `<div class="card pc-gap"><h2>Đối chiếu với Phân công giảng dạy</h2>
    <p class="small">Thời khoá biểu phải khớp Phân công giảng dạy (cùng học phần, lớp, giảng viên, học kỳ). Bảng phân công ra đề lấy môn theo Phân công giảng dạy.</p>
    ${g.noPcTo.length ? `<div class="warnbox">Tổ <b>${g.noPcTo.map((t) => TO_CHIP[t]).join(", ")}</b> đã có TKB nhưng <b>chưa nhập Phân công giảng dạy</b>.</div>` : ""}
    ${g.hkEmpty.length ? `<div class="warnbox"><b>Chưa nhập TKB:</b> ${g.hkEmpty.map(([t, h]) => `tổ ${TO_CHIP[t]} ${HKN[h]}`).join("; ")} (đã có phân công).</div>` : ""}
    ${g.noTkb.length ? `<div class="warnbox"><b>${g.noTkb.length} môn có phân công nhưng chưa có TKB</b> — thêm buổi dạy, hoặc kiểm tra "Từ ngày" có đúng học kỳ không (tháng 8–11: HK I, tháng 12–6: HK II):${list(g.noTkb, who)}</div>` : ""}
    ${g.noPc.length ? `<div class="warnbox"><b>${g.noPc.length} buổi dạy trong TKB chưa có trong Phân công giảng dạy</b> — bổ sung phân công, hoặc sửa TKB nếu nhập nhầm:${list(g.noPc, (x) => who(x) + (x.pcGv.length ? ` — phân công ghi <b>${esc(x.pcGv.map(nameOf).join(", "))}</b>` : ""))}</div>` : ""}
  </div>`;
}
