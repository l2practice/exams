// Phân công ra đề & chấm thi. Mỗi dòng = một học phần của một khoá trong một tổ (gộp các lớp A, B, C…), lấy từ thời khoá biểu.
// Mọi GV xem được phân công toàn khoa; tổ trưởng sửa tổ mình, quản trị / thư ký sửa cả khoa.
// Lưu ở collection "rade"; Apps Script gửi mail khi có người mới được phân công và nhắc trước hạn nộp.
import { doc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { setDoc } from "./fsw.js";   // ghi kèm dấu thời gian "u"
import { db, S, $, esc, toast, todayIso, dmOf, khoaList, caInfo, setHk, ask, byTen, dualRole } from "./core.js";
import { post } from "./manage.js";
import { icon } from "./icons.js";
import { tkbHk } from "./tkb.js";
import { pcgdRows, ctOf, lopKey } from "./pcgd.js";

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ").trim();
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const dmy = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
export const HK = { 1: "Học kì I", 2: "Học kì II", 3: "Học kì hè" };
const TO_CHIP = { 1: "SPA", 2: "NNA", 3: "NNCB" };
const TITLE = { 1: "SƯ PHẠM", 2: "NGÔN NGỮ ANH", 3: "CƠ BẢN" };
const store = { get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* bỏ qua */ } } };

const hkNow = () => { const m = new Date().getMonth() + 1; return m >= 8 || m === 1 ? 1 : m <= 6 ? 2 : 3; };
let hk = hkNow(), tab = "all";
const editing = new Set();   // các bảng (tổ|khoá) đang mở chế độ sửa

// ---------------------------------------------------------------- Khoá: K13…K16, Cải thiện hè (chỉ HK hè), Lớp mở thêm (HK I, II)
/** Tên lớp thật: "DH15STA-A" (hệ ĐH, khoá 15, ngành STA, lớp A); dạng cũ "SPA K13A" vẫn đọc được. */
function parseLop(lop) {
  const t = String(lop || "").trim();
  let m = t.match(/^(?:dh|cd|tc)\s*(\d{2})\s*([a-z]*)\s*(?:[-_.]\s*([a-z]{1,2}\d?))?$/i);
  if (m) {
    const ng = m[2].toUpperCase(), sp = !m[3] && ng.match(/^(STA|NNA)([A-Z]\d?)$/);   // "DH14STAA" (không có gạch): ngành STA, lớp A
    return sp ? { k: Number(m[1]), ng: sp[1], l: sp[2] } : { k: Number(m[1]), ng, l: (m[3] || "").toUpperCase() };
  }
  m = t.match(/^([a-z]*)\s*k\s*(\d{2})\s*[-_.]?\s*([a-z]{1,2}\d?)?$/i);
  return m ? { k: Number(m[2]), ng: m[1].toUpperCase(), l: (m[3] || "").toUpperCase() } : null;
}
/** Ô lớp có thể ghi nhiều lớp: "DH14NNAA DH14NNAB", "DH15STA-A, DH15STA-B". */
export const splitLops = (s) => String(s || "").split(/\s*[,;\/]\s*|\s+(?=(?:dh|cd|tc)\s*\d{2})/i).map((x) => x.trim()).filter(Boolean);
const khoaOf = (lop) => parseLop(lop)?.k || Number(String(lop).match(/(?:k|dh)\s*(\d{2})/i)?.[1] || 0);
const khOpts = (h = hk) => (h === 3 ? ["HE"] : [...khoaList().map((n) => "K" + Number(n)), "MT"]);
const khLabel = (k) => (k === "HE" ? "Cải thiện hè" : k === "MT" ? "Lớp mở thêm" : k);
function khoaKey(lop, h) {
  if (h === 3) return "HE";
  if (/mo them|\bmt\b/.test(norm(lop))) return "MT";
  const n = khoaOf(lop);
  return khoaList().map(Number).includes(n) ? "K" + n : "MT";
}
/** Gộp lớp theo ngành: {STA: [A, B], NNA: [A]} → "A, B" (một ngành) hoặc "STA A, B; NNA A". */
const joinNg = (map) => { const ks = Object.keys(map); return ks.length === 1 ? map[ks[0]].sort().join(", ") : ks.sort().map((n) => `${n} ${map[n].sort().join(", ")}`.trim()).join("; "); };
function lopTxt(lops, kh) {
  const ps = lops.map(parseLop);
  if (!kh.startsWith("K") || !ps.every((x) => x?.l)) return lops.join(", ");
  const map = {}; ps.forEach((x) => { (map[x.ng] ||= []).includes(x.l) || map[x.ng].push(x.l); });
  return `${kh} ${joinNg(map)}`;
}
/** Lớp của cả bảng (đầu bảng, bản Word): gộp từ chữ lớp của từng dòng. */
function tailsOf(rs, kh) {
  const map = {};
  rs.forEach((r) => { if (!r.lop.startsWith(kh + " ")) return; r.lop.slice(kh.length + 1).split(/\s*;\s*/).forEach((seg) => {
    const m = seg.match(/^([A-Z]{3,})\s+(.+)$/), ng = m ? m[1] : "", ls = (m ? m[2] : seg).split(/\s*,\s*/).filter(Boolean);
    ls.forEach((l) => { (map[ng] ||= []).includes(l) || map[ng].push(l); });
  }); });
  return Object.keys(map).length ? joinNg(map) : "";
}

// ---------------------------------------------------------------- Dữ liệu
// GV ngoài khoa (dạy môn chung, không có tài khoản): lưu "ext:Họ tên" thay cho email, không gửi mail
const isExt = (e) => String(e || "").startsWith("ext:");
const extOf = (name) => "ext:" + String(name).trim().replace(/\s+/g, " ").replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
const nameOf = (email) => (isExt(email) ? email.slice(4) : S.roster.find((r) => r.email === email)?.name || email || "");
const emailOf = (name) => { const k = norm(name); return k ? S.roster.find((r) => norm(r.name) === k)?.email || "" : ""; };
const phoneOf = (email) => S.roster.find((r) => r.email === email)?.phone || (S.teachersAll || []).find((t) => t.email === email)?.phone || "";
/** Tên gọi ngắn ở Ghi chú: chỉ tên (Phong); trùng tên với GV khác (không kể dấu: Hà / Hạ, Thủy / Thúy) thì thêm
 *  chữ cái của chữ đứng trước tên (H.Hà, N.Hà). SHORT: cách gọi khoa chọn riêng (L.Anh luôn dùng; các tên khác chỉ khi trùng). */
const SHORT = { "mai thi lan anh": "L.Anh", "vu thu ha": "V.Hà", "tran van tuan": "T.Tuấn", "pham van thoa": "P.Thỏa", "ngo thi thuy": "N.Thúy" };
const ALWAYS = new Set(["mai thi lan anh"]);
const shortName = (e) => {
  const full = nameOf(e).trim(), w = full.split(/\s+/), k = norm(full), last = norm(w[w.length - 1] || "");
  if (ALWAYS.has(k)) return SHORT[k];
  const dup = S.roster.some((x) => x.email !== e && norm(String(x.name).trim().split(/\s+/).pop()) === last);
  if (!dup || w.length < 2) return w[w.length - 1] || "";
  return SHORT[k] || `${w[w.length - 2][0].toUpperCase()}.${w[w.length - 1]}`;
};
/** Dòng đầu của Ghi chú: "Tên SĐT" của GV ra đề (không ghi SĐT giám khảo). */
const phoneLines = (r) => r.raDes.filter((e) => phoneOf(e)).map((e) => `${shortName(e)} ${phoneOf(e)}`);
/** Ghi chú tự gõ, bỏ các SĐT đã hiện ở dòng trên (tránh in 2 lần). */
const noteOf = (r) => { const known = phoneLines(r).map((x) => x.replace(/\D/g, ""));
  return String(r.ghiChu || "").replace(/(?:\+?84|0)\d{2,3}[ .]?\d{3}[ .]?\d{3,4}/g, (m) => (known.includes(m.replace(/\D/g, "")) ? "" : m)).replace(/^[\s,;·-]+|[\s,;·-]+$/g, "").replace(/\s*([,;])\s*(?=[,;]|$)/g, ""); };
export const canEditTo = (to) => !!(S.me?.admin || S.me?.mod || (S.me?.leadTo && Number(S.me.leadTo) === Number(to)));
/** Ngữ cảnh mở trang (theo menu, không theo quyền): "personal" (Cá nhân), "to" (Quản trị tổ), "khoa" (Quản trị khoa). Quyền sửa vẫn do canEditTo + rules. */
const ctx = () => (S.route === "me:rade" ? "personal" : dualRole() && S.scope !== "all" ? "to" : "khoa");
let lastCtx = "";
/** Đổi ngữ cảnh (khoa ↔ tổ ↔ cá nhân): về tab mặc định, đóng các khung đang mở; gọi ở mọi hàm vẽ phần đầu trang để không chớp nút của ngữ cảnh cũ. */
const syncCtx = () => { if (ctx() !== lastCtx) { lastCtx = ctx(); tab = "all"; oneOpen = addOpen = false; } };
/** Các tổ được sửa trong ngữ cảnh đang mở: Cá nhân thì chỉ xem; Quản trị tổ (người kiêm 2 vai) thì chỉ tổ mình. */
const editTos = () => (ctx() === "personal" ? [] : [1, 2, 3].filter(canEditTo).filter((t) => ctx() !== "to" || Number(t) === Number(S.me?.leadTo)));
// Công bố theo học kỳ, từng tổ (collection "radePub", id <năm học>_hk<n>_t<tổ>): chưa công bố thì GV không thấy phân công của tổ đó.
const pubId = (to, h = hk) => `${S.cfg.namHoc}_hk${h}_t${to}`;
export const radePubOn = (to, h = hk) => !!(S.radePub || {})[pubId(to, h)];
/** GV xem được dòng này: tổ đã công bố học kỳ đó, hoặc mình là người sửa tổ đó. */
export const radeShown = (r) => canEditTo(r.to) || radePubOn(r.to, r.hk || hk);
const uniq = (a) => [...new Set(a.filter(Boolean))];
const gkLists = (r) => {   // dữ liệu cũ: gks / gk1 / gk2
  if (r.gk1s || r.gk2s) return [r.gk1s || [], r.gk2s || []];
  const all = uniq([...(r.gks || []), r.gk1, r.gk2]);
  return [all.slice(0, 1), all.slice(1)];
};

/** Môn tự sinh từ TKB (quản lý mới tải TKB toàn khoa) + các phân công đã lưu. */
// ---- Tên học phần: gộp tên viết tắt / ghi chú trong ngoặc về một tên (KNTT = Kỹ năng thuyết trình, "Nói 4 (Anh-Trung)" = Nói 4)
export const baseHp = (hp) => String(hp || "").replace(/\s*[-–]?\s*\([^)]*\)\s*$/, "").replace(/\s+/g, " ").trim();
const hpWords = (s) => norm(baseHp(s)).replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
/** short là cách viết tắt của long: mỗi chữ của short = đúng một từ của long, hoặc chữ cái đầu của ≥ 2 từ liền nhau ("TA" = Tiếng Anh);
 *  phải có ít nhất một chữ viết tắt; long được dài thêm ở cuối ("TH dạy học" = Thực hành dạy học tại trường sư phạm). */
export function isAbbr(short, long) {
  const a = hpWords(short), b = hpWords(long);
  if (!a.length || a.join(" ") === b.join(" ")) return false;
  const go = (i, j, ac) => {
    if (i === a.length) return ac;
    const t = a[i];
    if (j < b.length && b[j] === t && go(i + 1, j + 1, ac)) return true;
    if (/^[a-z]{2,}$/.test(t)) for (let k = 2; k <= t.length && j + k <= b.length; k++)
      if (b.slice(j, j + k).map((w) => w[0]).join("") === t && go(i + 1, j + k, true)) return true;
    return false;
  };
  return go(0, 0, false);
}
export const sameHp = (x, y) => { const a = hpWords(x).join(" "), b = hpWords(y).join(" "); return a === b || isAbbr(x, y) || isAbbr(y, x); };
const NG_TO = { STA: 1, SPA: 1, NNA: 2 };
let hiddenRows = [];                                       // môn tổ trưởng đã xoá khỏi bảng (ẩn), để hiện lại được

/** Lập bảng phân công ra đề (theo đề xuất của khoa):
 *  1–2) Khoá, lớp: từ Phân công giảng dạy + TKB. 3) Môn của từng lớp: Phân công giảng dạy, TKB; tên chuẩn theo CTĐT.
 *  4) Chia theo tổ (theo NGÀNH của lớp: STA → SPA, NNA → NNA, ngành khác → NNCB) → khoá → môn; mọi GV dạy môn đó ở các lớp của khoá vào chung một dòng. */
function subjects() {
  const ns = S.cfg.namHoc, items = [];                      // { to, khoa, hp, lop, gv, name }
  const toOf = (lop, toG) => { const ng = (parseLop(lop)?.ng || "").slice(0, 3); return !ng ? toG : NG_TO[ng] || 3; };
  if (hk !== 3) pcgdRows().filter((r) => r.hp && r.lop && (Number(r.hk) === hk || !Number(r.hk))).forEach((r) =>
    splitLops(r.lop).forEach((lop) => items.push({ to: toOf(lop, Number(r.to)), khoa: khoaKey(lop, hk), hp: baseHp(r.hp), lop, gv: r.gv || "", name: r.gv ? nameOf(r.gv) : "" })));
  (S.tkbAll || []).filter((t) => [1, 2, 3].includes(Number(t.to)) && t.hocPhan && t.lop && tkbHk(t) === hk).forEach((t) =>
    splitLops(t.lop).forEach((lop) => items.push({ to: toOf(lop, Number(t.to)), khoa: khoaKey(lop, hk), hp: baseHp(t.hocPhan), lop, gv: t.email || "", name: t.name || nameOf(t.email) })));
  const saved = (S.rade || []).filter((r) => r.namHoc === ns && r.hk === hk);

  // Tên chuẩn: trong cùng tổ + khoá, tên viết tắt gộp về tên đầy đủ (ưu tiên tên trong CTĐT của khoá đó)
  const ctNames = (to, kh) => { const n = kh.replace(/\D/g, ""); return (S.ctdt || []).filter((c) => c.id.startsWith(`K${n}_`) && (to === 3 || c.id.endsWith(to === 1 ? "_STA" : "_NNA"))).flatMap((c) => (c.mon || []).map((m) => m.ten)); };
  const canonCache = new Map();
  const canon = (to, kh, hp) => {
    const k = `${to}|${kh}|${hp}`; if (canonCache.has(k)) return canonCache.get(k);
    const ct = ctNames(to, kh), pool = [...new Set([...items.filter((x) => x.to === to && x.khoa === kh).map((x) => x.hp), ...saved.filter((r) => Number(r.to) === to && r.khoa === kh).map((r) => baseHp(r.hocPhan))])];
    const exact = ct.find((n) => hpWords(n).join(" ") === hpWords(hp).join(" "));
    let out = exact || hp;
    if (!exact) { const c1 = ct.filter((n) => isAbbr(hp, n)), c2 = pool.filter((n) => isAbbr(hp, n));
      if (c1.length === 1) out = c1[0]; else if (!c1.length && [...new Set(c2.map((n) => cmpKey(n)))].length === 1) out = c2.sort((a, b) => b.length - a.length)[0]; }
    canonCache.set(k, out); return out;
  };
  const m = new Map();                                       // to|khoa|tên → dòng
  const rowOf = (to, kh, hp) => { const name = canon(to, kh, hp), k = `${to}|${kh}|${cmpKey(name)}`;
    if (!m.has(k)) m.set(k, { key: k, to, khoa: kh, hocPhan: name, lops: new Set(), day: new Set(), em: new Set(), sv: [] }); return m.get(k); };
  items.forEach((x) => { const r = rowOf(x.to, x.khoa, x.hp); r.lops.add(x.lop); if (x.gv) r.em.add(x.gv); if (x.name) r.day.add(x.name); });
  // Phân công ra đề đã lưu: gắn vào đúng dòng; bản lưu ở tổ khác (cách xếp cũ) mà tổ đó không còn môn này thì chuyển về dòng đang có
  saved.forEach((sv) => {
    const to = Number(sv.to), hp = baseHp(sv.hocPhan), k = `${to}|${sv.khoa}|${cmpKey(canon(to, sv.khoa, hp))}`;
    if (m.has(k)) return m.get(k).sv.push(sv);
    const other = [...m.values()].filter((r) => r.khoa === sv.khoa && cmpKey(r.hocPhan) === cmpKey(canon(r.to, r.khoa, hp)));
    if (other.length === 1) return other[0].sv.push(sv);
    rowOf(to, sv.khoa, hp).sv.push(sv);                      // môn tự thêm bằng tay
  });
  const rank = (x) => (x.an ? 0 : 1) * 100 + (x.daNop ? 10 : 0) + ((x.raDes || []).length || x.raDe ? 5 : 0) + (x.gk1s?.length || x.gk1 ? 1 : 0);
  const rows = [...m.values()].map((g) => {
    const sv = g.sv.sort((a, b) => rank(b) - rank(a))[0] || {};
    const id = sv.id || `${ns}_hk${hk}_t${g.to}_${g.khoa.toLowerCase()}_${slug(g.hocPhan)}`;
    const r = { ...sv, id, to: g.to, khoa: g.khoa, hocPhan: g.hocPhan };
    r.lop = g.lops.size ? lopTxt([...g.lops], g.khoa) : sv.lop || "";
    r.gvDay = g.day.size ? [...g.day].join(", ") : sv.gvDay || "";
    [r.gk1s, r.gk2s] = gkLists(sv);
    // GV ra đề: mặc định = (các) GV dạy môn đó ở các lớp của khoá; tổ trưởng bỏ bớt, chọn người ra đề. Đã lưu thì theo bản lưu
    r.raDes = sv.raDes || (sv.raDe ? [sv.raDe] : null);
    r.raDefault = !r.raDes; if (!r.raDes) r.raDes = [...g.em];
    if (sv.vanDap === undefined) r.vanDap = isVanDap(r.hocPhan);
    return r;
  });
  hiddenRows = rows.filter((r) => r.an);
  return sortSubj(rows.filter((r) => !r.an));
}
/** Thứ tự môn trong bảng: bộ kỹ năng Nghe – Nói – Đọc – Viết đứng đầu, liền nhau; rồi các môn khác theo tên; môn khoa khác dạy cuối bảng. */
const SKILL = ["nghe", "noi", "doc", "viet"];
const hpRank = (h) => { const k = norm(h), i = SKILL.findIndex((x) => k === x || k.startsWith(x + " ")); return i < 0 ? 9 : i; };
/** Khối kiến thức theo CTĐT (Phân công giảng dạy → Chương trình đào tạo): tìm môn trong CTĐT của khoá – ngành của lớp. */
const KHOI = ["chung", "co so nganh", "chuyen nganh", "thuc tap", "khoa luan"];
const khoiRank = (s) => { const k = norm(s), i = KHOI.findIndex((x) => k.includes(x)); return i >= 0 ? i : k ? 8 : 9; };
const cmpKey = (s) => norm(s).replace(/[^a-z0-9]/g, "");
function khoiOf(r) {
  const k = cmpKey(r.hocPhan), keys = uniq([...[...(r.lops || [])].map(lopKey), `${r.khoa}_${{ 1: "STA", 2: "NNA" }[r.to] || ""}`]);
  for (const key of keys) { const m = ctOf(key).find((x) => cmpKey(x.ten) === k); if (m) return m.khoi || ""; }
  return "";
}
const sortSubj = (a) => { const order = khOpts(); a.forEach((r) => (r.khoi = khoiOf(r)));
  return a.sort((x, y) => x.to - y.to || order.indexOf(x.khoa) - order.indexOf(y.khoa) || khoiRank(x.khoi) - khoiRank(y.khoi) || !!x.ngoai - !!y.ngoai || hpRank(x.hocPhan) - hpRank(y.hocPhan) || x.hocPhan.localeCompare(y.hocPhan, "vi", { numeric: true })); };
// Bấm tiêu đề cột để xếp lại môn trong từng bảng (bấm lần 2 đảo chiều, lần 3 về thứ tự mặc định theo khối). Xuất Word theo đúng thứ tự này.
let colSort = { k: "", dir: 1 };
const SORT_KEY = { hp: (r) => r.hocPhan, ngay: (r) => r.ngayThi || "", ra: (r) => nameOf(r.raDes[0]), gk1: (r) => nameOf(r.gk1s[0]), gk2: (r) => nameOf(r.gk2s[0]), nop: (r) => (r.ngoai ? "" : r.daNop ? "1" : "0") };
const lastWord = (n) => String(n || "").trim().split(/\s+/).pop();   // xếp tên GV theo tên (chữ cuối), như danh sách tiếng Việt
const colSorted = (rs) => {
  const f = SORT_KEY[colSort.k]; if (!f) return rs;
  const key = (r) => { const v = f(r); return colSort.k === "ra" || colSort.k.startsWith("gk") ? `${lastWord(v)} ${v}` : v; };
  return rs.map((r, i) => [r, key(r), i]).sort((a, b) => (!a[1]) - (!b[1]) || colSort.dir * a[1].localeCompare(b[1], "vi", { numeric: true }) || a[2] - b[2]).map((x) => x[0]);   // ô trống luôn xuống cuối
};
/** Môn do GV khoa khác dạy (GV "ngoài khoa" trong Phân công giảng dạy): chỉ để xem lớp học đủ bao nhiêu môn, không phân công ra đề / chấm. */
function ngoaiOf(list) {
  if (hk !== 3) return [];                                   // đã có đủ trong subjects() (lấy từ Phân công giảng dạy, cả GV khoa khác)
  const have = new Set(list.map((r) => `${r.to}|${r.khoa}|${norm(r.hocPhan)}`)), m = new Map();
  pcgdRows().filter((r) => isExt(r.gv) && Number(r.hk) === hk && r.hp && r.lop).forEach((r) => {
    const ng = parseLop(r.lop)?.ng || "", to = { STA: 1, SPA: 1, NNA: 2 }[ng.slice(0, 3)] || (ng ? 3 : Number(r.to) || 3);
    const kh = khoaKey(r.lop, hk), k = `${to}|${kh}|${norm(r.hp)}`;
    if (have.has(k)) return;
    if (!m.has(k)) m.set(k, { id: "ngoai|" + k, ngoai: true, to, khoa: kh, hocPhan: String(r.hp).trim(), lops: new Set(), raDes: [], gk1s: [], gk2s: [] });
    const x = m.get(k); x.lops.add(String(r.lop).trim()); if (!x.raDes.includes(r.gv)) x.raDes.push(r.gv);
  });
  return [...m.values()].map((x) => ({ ...x, lop: lopTxt([...x.lops], x.khoa) }));
}

/** Ngày thi tự tìm: các ca thi trong năm có tên môn khớp học phần. */
function examDays(hocPhan) {
  const k = norm(hocPhan);
  const days = new Set(Object.values(S.slotsBy).flat().filter((s) => s.mon && (norm(s.mon).includes(k) || k.includes(norm(s.mon)))).map((s) => s.date));
  return [...days].sort().map(dmOf).join(", ");
}
export function isVanDap(hocPhan) {
  const k = norm(hocPhan);
  return /\b(noi|speaking|van dap)\b/.test(k) || [...Object.values(S.slotsBy).flat(), ...(S.vdSlots || [])].some((s) => s.vanDap && s.mon && (norm(s.mon).includes(k) || k.includes(norm(s.mon))));
}
/** Ca thi vấn đáp: chọn trong ô Ca; chưa chọn thì đọc từ chữ "Ca 1…" của ô ca / hình thức. */
const caOf = (r) => Number(r.caThi) || Number((String(r.thiNote || "").match(/ca\s*([1-4])\b/i) || [])[1] || 0);
const notes = () => [1, 2, 3, 4].map((c) => `Ca ${c} – ${caInfo(c).start.replace(":", "h").replace(/^0/, "")}`).concat(["Làm bài tiểu luận", "Vấn đáp"]);

// ---------------------------------------------------------------- Bộ lọc (nhớ trên máy): lưu các ô BỎ chọn để tổ / khoá mới mặc định được chọn
const filt = () => {
  const def = { to: S.me?.leadTo && (ctx() === "to" || (!S.me?.admin && !S.me?.mod)) ? ["1", "2", "3"].filter((t) => t !== String(S.me.leadTo)) : [], kh: [] };   // tổ trưởng: mặc định chỉ tổ mình
  try { const f = JSON.parse(store.get(filtKey())); return f ? { to: f.to || [], kh: f.kh || [] } : def; } catch { return def; }
};
const filtKey = () => (ctx() === "to" ? "gacthi.radeOff.to" : "gacthi.radeOff");   // mỗi ngữ cảnh nhớ bộ lọc riêng, không ghi đè nhau
const setFilt = (f) => store.set(filtKey(), JSON.stringify(f));

export const radeBusy = () => !!document.activeElement?.closest?.("#radePage input[type=text], #radePage textarea");

export const radeSubtitle = () => (syncCtx(), ctx() === "personal" && pTab === "all" ? "Xem phân công ra đề & chấm thi toàn khoa (chỉ xem)."
  : ctx() === "personal" || tab === "mine" ? "Theo dõi nhiệm vụ ra đề và chấm thi của bạn."
  : ctx() === "to" ? `Xem phân công toàn khoa. Bạn có thể chỉnh sửa phân công của tổ ${TO_CHIP[S.me.leadTo]}.`
  : S.me?.admin || S.me?.mod ? "Xem và chỉnh sửa phân công của cả 3 tổ."
  : S.me?.leadTo ? `Xem phân công toàn khoa. Bạn có thể chỉnh sửa phân công của tổ ${TO_CHIP[S.me.leadTo]}.`
  : "Giảng viên trong Khoa có thể xem phân công của tất cả các tổ.");

/** Nút trên đầu trang (cạnh tiêu đề): chỉ người được sửa. */
export const radeActs = () => (syncCtx(), editTos().length && tab !== "mine" ? `<button class="primary" id="rdOneOpen">+ Thêm môn</button><button id="rdAddOpen">${icon("listCheck")} Phân công nhanh</button><button id="rdDocx">${icon("download")} Xuất Word</button>` : "");

const hkSelect = () => `<select class="sel field" id="rdHk" aria-label="Học kỳ">${Object.entries(HK).map(([k, v]) => `<option value="${k}" ${Number(k) === hk ? "selected" : ""}>${v} – ${esc(S.cfg.namHoc || "")}</option>`).join("")}</select>`;
export function radeHtml() {
  if (S.hk && S.hk !== hk) hk = S.hk;   // học kỳ đang xem trên thanh trên cùng
  syncCtx();
  const hkSel = `<div class="rd-f-hk"><label for="rdHk">Học kỳ</label>${hkSelect()}</div>`;
  if (ctx() === "personal") {   // Cá nhân: mặc định "Của tôi"; "Toàn khoa" chỉ xem (không có nút sửa)
    const pt = `<div class="rd-tabs" role="tablist">${[["mine", "Của tôi"], ["all", "Toàn khoa"]].map(([k, l]) => `<button role="tab" aria-selected="${pTab === k}" class="${pTab === k ? "on" : ""}" data-rdptab="${k}">${l}</button>`).join("")}</div>`;
    return pTab === "all" ? `<div id="radePage">${pt}${allHtml(hkSel)}</div>` : personalHtml(pt);
  }
  const tabs = `<div class="rd-tabs" role="tablist"><button role="tab" aria-selected="${tab === "all"}" class="${tab === "all" ? "on" : ""}" data-rdtab="all">${ctx() === "to" ? `Tổ ${esc(TO_CHIP[S.me.leadTo])}` : "Toàn khoa"}</button><button role="tab" aria-selected="${tab === "mine"}" class="${tab === "mine" ? "on" : ""}" data-rdtab="mine">Của tôi</button></div>`;
  return `<div id="radePage">${tabs}${tab === "mine" ? mineHtml(hkSel) : allHtml(hkSel)}</div>`;
}
export const radeMineHtml = radeHtml;

// ---------------------------------------------------------------- Cá nhân: nhiệm vụ ra đề / chấm thi của tôi (chỉ xem; trạng thái lấy từ "Đã nộp đề")
let pTask = "all", pTab = "mine";
function personalHtml(pt = "") {
  const me = S.me.email;
  const bar = `<div class="rd-p-bar"><span class="grow"></span><label class="rd-p-hk"><span>Học kỳ</span>${hkSelect()}</label></div>`;
  if (notYet()) return `<div id="radePage">${pt}${bar}${notYetBox()}</div>`;
  const rs = subjects().filter((r) => radePubOn(r.to, r.hk || hk) && !r.ngoai);
  const tasks = [];
  rs.forEach((r) => {
    if (r.raDes.includes(me)) tasks.push({ r, k: "ra", label: "Ra đề", done: !!r.daNop, han: uniq([r.hanNop])[0] || "" });
    if (r.gk1s.includes(me)) tasks.push({ r, k: "gk", label: "Chấm thi (GK1)" });
    if (r.gk2s.includes(me)) tasks.push({ r, k: "gk", label: "Chấm thi (GK2)" });
  });
  const nRa = new Set(tasks.filter((x) => x.k === "ra").map((x) => x.r.id)).size, nGk = new Set(tasks.filter((x) => x.k === "gk").map((x) => x.r.id)).size;
  const open = tasks.filter((x) => x.k === "ra" && !x.done).length;
  const kpi = (n, l, sub, cls = "") => `<div class="rd-kpi ${cls}"><b>${n}</b><span>${l}</span><small>${sub}</small></div>`;
  const kpis = `<div class="rd-kpis">${kpi(nRa, "Ra đề", "học phần")}${kpi(nGk, "Chấm thi", "học phần")}${kpi(open, "Đề chưa nộp", open ? "cần hoàn tất" : "đã nộp đủ", open ? "warn" : "ok")}</div>`;
  const seg = `<div class="seg rd-p-seg" role="group" aria-label="Lọc nhiệm vụ">${[["all", "Tất cả"], ["ra", "Ra đề"], ["gk", "Chấm thi"]].map(([k, l]) => `<button type="button" class="${pTask === k ? "on" : ""}" aria-pressed="${pTask === k}" data-rdptask="${k}">${l}</button>`).join("")}</div>`;
  // Thứ tự: đề chưa nộp (hạn gần trước) → việc chấm thi (ngày thi gần trước) → đề đã nộp
  const rank = (x) => (x.k === "ra" && !x.done ? 0 : x.k === "gk" ? 1 : 2), when = (x) => x.han || x.r.ngayThi || "9999";
  const list = tasks.filter((x) => pTask === "all" || x.k === pTask).sort((a, b) => rank(a) - rank(b) || when(a).localeCompare(when(b)) || byTen(a.r.hocPhan, b.r.hocPhan));
  const st = (x) => (x.k === "ra" ? `<span class="rd-nop ${x.done ? "ok" : ""}"><span aria-hidden="true">${x.done ? "✓" : "○"}</span> ${x.done ? "Đã nộp đề" : "Chưa nộp đề"}</span>` : `<span class="muted">—</span>`);
  const day = (r) => (r.ngayThi ? dmy(r.ngayThi) + (r.thiNote ? `<div class="small muted">${esc(r.thiNote)}</div>` : r.vanDap && caOf(r) ? `<div class="small muted">Ca ${caOf(r)}</div>` : "") : examDays(r.hocPhan) ? `<span class="small">${esc(examDays(r.hocPhan))}</span>` : `<span class="muted">—</span>`);
  const rows = list.map((x) => `<tr class="${x.k === "ra" && !x.done ? "rd-p-open" : ""}"><td class="rd-hp"><b>${esc(x.r.hocPhan)}</b>${x.r.vanDap ? ` <span class="pill warn">Vấn đáp</span>` : ""}<div class="small muted">${esc(TO_CHIP[x.r.to])} ${esc(khLabel(x.r.khoa))}</div></td>
    <td data-l="Lớp">${esc(x.r.lop || "")}</td><td data-l="Nhiệm vụ"><span class="pill ${x.k === "ra" ? "" : "info"}">${x.label}</span></td>
    <td class="c" data-l="Ngày thi">${day(x.r)}</td><td class="c" data-l="Hạn nộp đề">${x.han ? `<b>${dmy(x.han)}</b>` : `<span class="muted">—</span>`}</td><td data-l="Trạng thái">${st(x)}</td></tr>`).join("");
  const table = list.length ? `<section class="card flush rd-tb"><div class="tbl-wrap"><table class="rd-t rd-p-t"><thead><tr><th class="l">Học phần</th><th class="l">Lớp</th><th class="l">Nhiệm vụ</th><th>Ngày thi</th><th>Hạn nộp đề</th><th class="l">Trạng thái</th></tr></thead><tbody>${rows}</tbody></table></div></section>`
    : `<div class="card"><p class="muted">${tasks.length ? "Không có nhiệm vụ nào thuộc loại này." : `Chưa được phân công ra đề hay chấm thi trong ${esc(HK[hk])}.`}</p></div>`;
  return `<div id="radePage">${pt}${bar}${kpis}<div class="rd-sec"><h3>Phân công của tôi</h3><span class="small muted">${list.length} nhiệm vụ</span><span class="grow"></span>${seg}</div>${table}</div>`;
}

/** GV (không sửa được): học kỳ chưa có phân công nào được lưu → báo rõ, tránh nhớ nhầm với học kỳ khác. */
const notYet = () => !editTos().length && !(S.rade || []).some((r) => r.namHoc === S.cfg.namHoc && r.hk === hk && radePubOn(r.to));
const notYetBox = () => `<div class="warnbox rd-notyet"><b>Chưa có phân công ra đề & chấm thi cho ${esc(HK[hk])}.</b><br>Khoa sẽ thông báo khi có.${hk !== hkNow() ? ` Phân công đang thực hiện là của <b>${esc(HK[hkNow()])}</b>.` : ""}</div>`;

function allHtml(hkSel) {
  if (notYet()) return `<div class="card rd-filter">${hkSel}</div>` + notYetBox();
  const f = filt(), opts = khOpts(), list = subjects();
  const chip = (kind, v, label) => { const on = !f[kind].includes(String(v)); return `<label class="fchip ${on ? "on" : ""}"><input type="checkbox" data-rdf="${kind}" value="${esc(String(v))}" ${on ? "checked" : ""}> ${esc(label)}</label>`; };
  const allBtn = (kind, vals) => `<button type="button" class="linkbtn" data-rdall="${kind}">${vals.every((v) => !f[kind].includes(String(v))) ? "Bỏ chọn" : "Chọn tất cả"}</button>`;
  const filters = `<div class="card rd-filter">${hkSel}
    <div class="rd-f-grp"><div class="rd-f-h"><b>Tổ</b>${allBtn("to", [1, 2, 3])}</div><div class="fchips">${[1, 2, 3].map((t) => chip("to", t, TO_CHIP[t])).join("")}</div></div>
    <div class="rd-f-grp"><div class="rd-f-h"><b>Khoá học</b>${allBtn("kh", opts)}</div><div class="fchips">${opts.map((k) => chip("kh", k, khLabel(k))).join("")}</div></div></div>`;
  const shown = sortSubj([...list, ...ngoaiOf(list)]).filter((r) => radeShown(r) && !f.to.includes(String(r.to)) && !f.kh.includes(r.khoa));
  const unpub = [1, 2, 3].filter((t) => !f.to.includes(String(t)) && !radeShown({ to: t, hk }));   // tổ chưa công bố (GV không sửa được tổ đó)
  const groups = new Map();
  shown.forEach((r) => { const g = `${r.to}|${r.khoa}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });
  const mgr = editTos().length;
  const pubBar = mgr ? editTos().map((t) => radePubOn(t) ? `<span class="pill ok">${esc(TO_CHIP[t])}: đã công bố</span>` : `<span class="pill warn">${esc(TO_CHIP[t])}: chưa công bố</span>`).join(" ") : "";
  const allPub = editTos().every((t) => radePubOn(t));
  const waiting = mgr ? list.filter((r) => canEditTo(r.to) && (r.raDes.some((e) => !isExt(e) && !((r.notified || {}).raDes || [(r.notified || {}).raDe]).includes(e)) || uniq([...r.gk1s, ...r.gk2s]).some((e) => !isExt(e) && !((r.notified || {}).gks || []).includes(e)))).length : 0;
  // GV ra đề chưa nộp (GV có email trong khoa)
  const chuaNop = mgr ? uniq(list.filter((r) => canEditTo(r.to) && !r.daNop).flatMap((r) => r.raDes.filter((e) => !isExt(e)))).length : 0;
  // Thao tác thường dùng hiện ngay; thao tác ít dùng / ảnh hưởng lớn (gửi mail hàng loạt, thu hồi công bố) gom vào "Thêm"
  const more = mgr ? `<details class="rd-more"><summary class="btn">Thêm ${icon("chevron")}</summary><div class="rd-more-m" role="menu">
      <button id="rdVd" role="menuitem" title="Ghi ca coi thi cho giám khảo các môn vấn đáp đã có ngày thi và ca">${icon("calendarCheck")} Cập nhật lịch coi thi vấn đáp</button>
      ${chuaNop && allPub ? `<button id="rdRemind" role="menuitem" title="Gửi mail nhắc các GV ra đề chưa nộp đề (môn đã lưu phân công)">${icon("mail")} Nhắc GV chưa nộp đề (${chuaNop})</button>` : ""}
      ${allPub ? `<button id="rdMail" role="menuitem">${icon("mail")} Gửi mail báo phân công${waiting ? ` (${waiting})` : ""}</button>` : ""}
      <label class="rd-sign small">Người ký bản Word <input class="field" type="text" id="rdSign" value="${esc(store.get("gacthi.radeSign") || "")}" placeholder="VD: Lê Tiến"></label>
      ${allPub ? `<button id="rdPub" role="menuitem" class="rd-danger">${icon("checkCircle")} Thu hồi công bố</button>` : ""}</div></details>` : "";
  const head = `<div class="rd-sec"><h3>Bảng phân công ${ctx() === "to" ? `tổ ${esc(TO_CHIP[S.me.leadTo])}` : "toàn khoa"}</h3><span class="small muted">${groups.size} bảng · ${shown.length} học phần</span>
    ${mgr ? `<span class="grow"></span>${allPub ? "" : `<button id="rdPub" class="primary">${icon("checkCircle")} Công bố ${esc(HK[hk])}</button>`}${more}` : ""}</div>
    ${mgr ? `<div class="rd-pubbar small">${pubBar} <span class="muted">Chưa công bố thì giảng viên chỉ thấy “Chưa phân công”.</span></div>` : ""}<div class="err" id="rdErr" role="alert"></div>`;
  const unpubBox = unpub.length ? `<div class="warnbox rd-notyet"><b>${esc(unpub.map((t) => TO_CHIP[t]).join(", "))}: chưa phân công ra đề & chấm thi ${esc(HK[hk])}.</b> Khoa sẽ thông báo khi có.</div>` : "";
  const body = unpubBox + (groups.size ? [...groups].map(([g, rs]) => tableHtml(g, rs)).join("") : unpub.length ? ""
    : `<div class="card"><p class="muted">Chưa có phân công nào cho ${esc(HK[hk])} trong các tổ / khoá đang chọn.${mgr ? " Môn tự hiện khi có <b>Thời khoá biểu</b> của học kỳ này, hoặc dùng <b>Phân công nhanh</b> ở trên." : ""}</p></div>`);
  return filters + (mgr && oneOpen ? oneHtml() : "") + (mgr && addOpen ? addHtml() : "") + head + body + `<datalist id="rdGvList">${[...S.roster].sort((a, b) => byTen(a.name, b.name)).map((g) => `<option value="${esc(g.name)}">${esc(TO_CHIP[g.to] || "")}</option>`).join("")}</datalist>
    <datalist id="rdNoteList">${notes().map((n) => `<option value="${esc(n)}">`).join("")}</datalist>`;
}

function tableHtml(g, rs, ro = false) {
  const [to, kh] = g.split("|"), can = !ro && canEditTo(to), ed = can && editing.has(g), me = S.me.email, tails = tailsOf(rs, kh);
  const nm = (e) => `<span class="${e === me ? "rd-me" : ""}">${esc(nameOf(e))}</span>${isExt(e) ? `<div class="small muted">ngoài khoa</div>` : ""}`;
  const names = (a) => (a.length ? a.map(nm).join("<br>") : `<span class="muted">—</span>`);
  const pick = (r, k, ph, val = "") => `<input class="field gvpick" type="text" list="rdGvList" data-rade="${esc(r.id)}" data-k="${k}" value="${esc(val)}" placeholder="${ph}" autocomplete="off">`;
  const chips = (r, k, a) => `<div class="gks">${a.map((e) => `<span class="gkchip">${esc(nameOf(e))}<button type="button" data-rdgkdel="${esc(r.id)}" data-k="${k}" data-e="${esc(e)}" aria-label="Bỏ ${esc(nameOf(e))}">×</button></span>`).join("")}
    ${pick(r, k + "Add", a.length ? "+ Thêm" : "Gõ tên…")}</div>`;
  const day = (r) => (r.ngayThi ? `<b>${dmy(r.ngayThi)}</b>${r.thiNote ? `<div class="small muted">${esc(r.thiNote)}</div>` : r.vanDap && caOf(r) ? `<div class="small muted">Ca ${caOf(r)}</div>` : ""}`
    : r.thiNote ? `<span class="small">${esc(r.thiNote)}</span>` : examDays(r.hocPhan) ? `<span class="small">${esc(examDays(r.hocPhan))}</span><div class="small muted">theo lịch thi</div>` : `<span class="muted">—</span>`);
  // Theo dõi nộp đề (cả môn vấn đáp), ở cột Ghi chú: tổ trưởng / quản lý bấm để đổi; nộp rồi mới hiện SĐT GV ra đề
  const nopTxt = (r) => `<span aria-hidden="true">${r.daNop ? "✓" : "○"}</span> ${r.daNop ? "Đã nộp đề" : "Chưa nộp đề"}`;
  const nop = (r) => (can ? `<button type="button" class="rd-nop ${r.daNop ? "ok" : ""}" data-rdnop="${esc(r.id)}" title="Bấm để đổi trạng thái nộp đề">${nopTxt(r)}</button>`
    : `<span class="rd-nop ${r.daNop ? "ok" : ""}">${nopTxt(r)}</span>`);
  const nNop = rs.filter((r) => !r.ngoai), dNop = nNop.filter((r) => r.daNop).length;
  const ngRow = (r, i) => `<tr class="rd-ngoai"><td class="c">${i + 1}</td><td class="rd-hp"><b>${esc(r.hocPhan)}</b><div class="small muted">${esc(r.lop)}</div></td>
      <td class="c" data-l="Ngày thi">${day(r)}</td><td class="c" data-l="GV dạy">${r.raDes.map((e) => esc(nameOf(e))).join("<br>")}</td>
      <td class="c" data-l="GK1"><span class="muted">—</span></td><td class="c" data-l="GK2"><span class="muted">—</span></td><td class="small rd-note" data-l="Ghi chú"><span class="muted">Khoa khác chịu trách nhiệm</span></td></tr>`;
  const row = (r, i) => (r.ngoai ? ngRow(r, i) : ed ? `<tr>
      <td class="c">${i + 1}</td>
      <td class="rd-hp"><b>${esc(r.hocPhan)}</b><div class="small muted">${esc(r.lop)}</div>
        <label class="rd-vd"><input type="checkbox" data-rade="${esc(r.id)}" data-k="vanDap" ${r.vanDap ? "checked" : ""}> Vấn đáp</label></td>
      <td class="rd-day"><input class="field" type="date" data-rade="${esc(r.id)}" data-k="ngayThi" value="${esc(r.ngayThi || "")}" aria-label="Ngày thi">
        <input class="field" type="text" list="rdNoteList" maxlength="60" data-rade="${esc(r.id)}" data-k="thiNote" value="${esc(r.thiNote || "")}" placeholder="Ca / hình thức" aria-label="Ca thi hoặc hình thức">
        ${r.vanDap ? `<select class="sel field rd-ca" data-rade="${esc(r.id)}" data-k="caThi" aria-label="Ca thi vấn đáp"><option value="0">Ca thi…</option>${[1, 2, 3, 4].map((c) => `<option value="${c}" ${caOf(r) === c ? "selected" : ""}>Ca ${c}</option>`).join("")}</select>` : ""}</td>
      <td>${chips(r, "raDe", r.raDes)}
        <label class="rd-vd"><input type="checkbox" data-rade="${esc(r.id)}" data-k="daNop" ${r.daNop ? "checked" : ""}> Đã nộp đề</label></td>
      <td>${chips(r, "gk1", r.gk1s)}</td><td>${chips(r, "gk2", r.gk2s)}</td>
      <td>${phoneLines(r).map((x) => `<div class="small rd-ph">${esc(x)}</div>`).join("")}<input class="field" type="text" maxlength="200" data-rade="${esc(r.id)}" data-k="ghiChu" value="${esc(r.ghiChu || "")}" placeholder="Ghi chú thêm" aria-label="Ghi chú"><button type="button" class="rd-del" data-rdhide="${esc(r.id)}" title="Xoá dòng" aria-label="Xoá dòng ${esc(r.hocPhan)}">${icon("x")}</button></td></tr>`
    : `<tr>
      <td class="c">${i + 1}</td>
      <td class="rd-hp"><b>${esc(r.hocPhan)}</b>${r.vanDap ? ` <span class="pill warn">Vấn đáp</span>` : ""}<div class="small muted">${esc(r.lop)}</div></td>
      <td class="c" data-l="Ngày thi">${day(r)}</td>
      <td class="c" data-l="Ra đề">${names(r.raDes)}</td>
      <td class="c" data-l="GK1">${names(r.gk1s)}</td><td class="c" data-l="GK2">${names(r.gk2s)}</td>
      <td class="small rd-note" data-l="Ghi chú">${nop(r)}${r.daNop ? phoneLines(r).map((x) => `<div class="rd-ph">${esc(x)}</div>`).join("") : ""}${noteOf(r) ? `<div>${esc(noteOf(r))}</div>` : ""}</td></tr>`);
  // rs đã xếp theo khối kiến thức (sortSubj); bấm tiêu đề cột thì xếp lại theo cột đó
  const sth = (k, label, attrs = "") => { const on = colSort.k === k; return `<th${attrs} aria-sort="${on ? (colSort.dir > 0 ? "ascending" : "descending") : "none"}"><button type="button" class="rd-sort ${on ? "on" : ""}" data-rdsort="${k}" title="Bấm để xếp theo cột này">${label}<span class="rd-sort-ic" aria-hidden="true">${on ? (colSort.dir > 0 ? "▲" : "▼") : "↕"}</span></button></th>`; };
  const body = colSorted(rs).map(row).join("");
  const dl = uniq(rs.map((r) => r.hanNop))[0] || "";
  const act = !can ? `<span class="pill">Chỉ xem</span>` : `<button class="primary" data-rdedit="${esc(g)}">${icon(ed ? "checkCircle" : "pencil")} ${ed ? "Xong" : "Sửa phân công"}</button>`;
  return `<section class="card flush rd-tb ${ed ? "is-ed" : ""}">
    <div class="rd-tb-h"><h3>${esc(TO_CHIP[to])} ${esc(khLabel(kh))}</h3>${tails ? `<span class="small muted">Lớp ${esc(tails)}</span>` : ""}${dl && !ed ? `<span class="small muted">· Hạn nộp đề ${dmy(dl)}</span>` : ""}<span class="grow"></span><span class="small muted">${rs.length} học phần${rs.length > nNop.length ? ` (${rs.length - nNop.length} do khoa khác)` : ""}</span>${can && nNop.length ? `<span class="pill ${dNop === nNop.length ? "ok" : "warn"}">Đã nộp đề ${dNop}/${nNop.length}</span>` : ""}${act}</div>
    ${ed ? `<div class="rd-tb-bar"><label>Hạn nộp đề cho cả bảng <input class="field" type="date" data-rdgdl="${esc(g)}" value="${esc(dl)}"></label><span class="small muted">Gõ vài chữ tên GV rồi chọn trong danh sách. Tự lưu.</span></div>` : ""}
    <div class="tbl-wrap"><table class="rd-t"><thead><tr><th rowspan="2">TT</th>${sth("hp", "Tên học phần / lớp", ' rowspan="2" class="l"')}${sth("ngay", "Ngày thi", ' rowspan="2"')}${sth("ra", "Họ tên GV ra đề", ' rowspan="2"')}<th colspan="2">Họ tên giám khảo</th>${sth("nop", "Ghi chú", ' rowspan="2"')}</tr><tr>${sth("gk1", "GK1")}${sth("gk2", "GK2")}</tr></thead>
    <tbody>${body}</tbody></table></div>
    ${ed && hiddenRows.some((r) => `${r.to}|${r.khoa}` === g) ? `<div class="rd-hidden small">Đã xoá khỏi bảng: ${hiddenRows.filter((r) => `${r.to}|${r.khoa}` === g).map((r) => `${esc(r.hocPhan)} <button type="button" class="link" data-rdshow="${esc(r.id)}">Hiện lại</button>`).join(" · ")}</div>` : ""}</section>`;
}

const FMT = "Khoá | Học phần | Lớp | Ngày thi | GV ra đề | GK1 | GK2 | Ghi chú";
// Thêm từng môn (chưa có TKB): một form nhỏ; nháp giữ trong "one" để không mất khi trang vẽ lại
let oneOpen = false, one = {};
function oneHtml() {
  const tos = editTos(), v = (k) => esc(one[k] || "");
  const f = (id, label, html) => `<div><label for="${id}">${label}</label>${html}</div>`;
  const txt = (id, ph, list = "") => `<input class="field" type="text" id="${id}" value="${v(id)}" placeholder="${ph}" ${list ? `list="${list}" autocomplete="off"` : ""} maxlength="200">`;
  return `<section class="card rade-add" id="rdOneBox"><div class="rd-q-h"><h3>Thêm môn</h3><span class="small muted">Nhập từng môn; chưa biết thì để trống, bổ sung sau</span><span class="grow"></span><button type="button" class="aw-x" id="rdOneClose" aria-label="Đóng thêm môn">✕</button></div>
    <div class="rade-bar rd-one">
      ${tos.length > 1 ? f("rdOneTo", "Tổ", `<select class="sel field" id="rdOneTo">${tos.map((t) => `<option value="${t}" ${String(t) === String(one.rdOneTo || S.me.to || tos[0]) ? "selected" : ""}>${TO_CHIP[t]}</option>`).join("")}</select>`) : ""}
      ${f("rdOneKh", "Khoá", `<select class="sel field" id="rdOneKh">${khOpts().map((k) => `<option value="${k}" ${k === one.rdOneKh ? "selected" : ""}>${esc(khLabel(k))}</option>`).join("")}</select>`)}
      ${f("rdOneMon", "Học phần *", txt("rdOneMon", "VD: Nói 5"))}
      ${f("rdOneLop", "Lớp", txt("rdOneLop", "VD: A, B hoặc DH15STA-A"))}
      ${f("rdOneDay", "Ngày thi", `<input class="field" type="date" id="rdOneDay" value="${v("rdOneDay")}">`)}
      ${f("rdOneCa", "Ca / hình thức", txt("rdOneCa", "VD: Ca 1 – 7h30, Tiểu luận", "rdNoteList"))}
      ${f("rdOneRa", "GV ra đề", txt("rdOneRa", "Gõ tên…", "rdGvList"))}
      ${f("rdOneGk1", "Giám khảo 1", txt("rdOneGk1", "Gõ tên…", "rdGvList"))}
      ${f("rdOneGk2", "Giám khảo 2", txt("rdOneGk2", "Gõ tên…", "rdGvList"))}
      ${f("rdOneNote", "Ghi chú", txt("rdOneNote", "SĐT GV ra đề tự hiện; ghi thêm nếu cần"))}
    </div>
    <p class="small muted">Nhiều GV ra đề / giám khảo: ngăn bằng dấu phẩy, hoặc thêm sau trong bảng.</p>
    <div class="err" id="rdOneErr" role="alert"></div>
    <div class="row"><button class="primary" id="rdOneSave">Thêm môn này</button></div></section>`;
}

let pending = [], pasteText = "", addOpen = false;   // các dòng đã đọc, chờ bấm Lưu (giữ qua lần vẽ lại)
function addHtml() {
  const tos = editTos();
  return `<section class="card rade-add" id="rdAddBox"><div class="rd-q-h"><h3>Phân công nhanh</h3><span class="small muted">Gõ hoặc dán nhiều dòng, mỗi dòng một học phần</span><span class="grow"></span><button type="button" class="aw-x" id="rdAddClose" aria-label="Đóng phân công nhanh">✕</button></div>
    <p class="small rd-fmt">Mỗi dòng theo thứ tự: <b>${esc(FMT)}</b>. Các cột ngăn bằng dấu <b>|</b> (dán từ Excel thì để nguyên). Nhiều giám khảo ngăn bằng dấu phẩy.
      Khoá ghi <i>K15</i>, <i>DH15STA</i>, <i>Lớp mở thêm</i> hoặc <i>Cải thiện hè</i>. Lớp ghi <i>A, B</i> hoặc <i>DH15STA-A</i>. Ngày thi, GV, ghi chú để trống được, bổ sung sau.
      Tên GV gõ đủ họ tên, hoặc chỉ tên nếu không trùng ai. Học phần đã có thì chỉ cập nhật các cột có ghi.</p>
    ${tos.length > 1 ? `<div class="rd-add-to"><label for="rdAddTo">Tổ</label><select class="sel field" id="rdAddTo">${tos.map((t) => `<option value="${t}" ${t === S.me.to ? "selected" : ""}>${TO_CHIP[t]}</option>`).join("")}</select></div>` : ""}
    <label for="rdPaste" class="sr-only">Các dòng phân công</label>
    <textarea class="field rd-paste" id="rdPaste" rows="6" spellcheck="false" placeholder="K15 | Nói 5 | A, B | 29/12/2026 Ca 1 | Nguyễn Hồng Ngọc | Bùi Hồng Hà, Vũ Thu Hà | Lê Thanh Hòa, Trương Phi Luân | 0903294771
DH14STA | Phương pháp nghiên cứu khoa học | A, B | 17/12 Tiểu luận | Lê Tiến | Lê Tiến | Lê Thanh Hòa
K16 | Nghe 1 | A, B, C">${esc(pasteText)}</textarea>
    <div class="row"><button class="primary" id="rdParse">Đọc thử</button></div>
    <div id="rdPrev">${pending.length ? previewHtml() : ""}</div></section>`;
}

/** Tìm GV theo tên: đúng họ tên, hoặc chỉ tên / tên đệm + tên nếu chỉ một người khớp. */
function findGv(name) {
  const k = norm(name);
  if (!k) return "";
  const exact = S.roster.find((r) => norm(r.name) === k);
  if (exact) return exact.email;
  const hits = S.roster.filter((r) => norm(r.name).endsWith(" " + k));
  return hits.length === 1 ? hits[0].email : hits.length ? null : undefined;   // null: trùng nhiều người; undefined: không có trong danh sách
}
/** "29/12/2026 Ca 1" → {ngayThi, thiNote}; "Tiểu luận" → chỉ ghi chú hình thức. */
function parseDay(txt) {
  let t = String(txt || "").trim(), ngayThi = "";
  const m = t.match(/(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/);
  if (m) {
    const [y1, y2] = String(S.cfg.namHoc || "").split("-").map(Number), mo = Number(m[2]);
    let y = m[3] ? Number(m[3]) : mo >= 8 ? y1 : y2; if (y < 100) y += 2000;
    if (mo >= 1 && mo <= 12 && Number(m[1]) >= 1 && Number(m[1]) <= 31 && y) ngayThi = `${y}-${String(mo).padStart(2, "0")}-${String(m[1]).padStart(2, "0")}`;
    t = t.replace(m[0], "");
  }
  t = t.replace(/[()]/g, " ").replace(/^[\s,–-]+|[\s,–-]+$/g, "").replace(/\s+/g, " ");
  const ca = t.match(/^ca\s*(\d)$/i);
  if (ca) t = notes().find((n) => n.startsWith(`Ca ${ca[1]} `)) || t;
  if (/^tieu luan$/.test(norm(t))) t = "Làm bài tiểu luận";
  return { ngayThi, thiNote: t };
}
function parseLines(text, to) {
  const opts = khOpts();
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).filter((line) => !/hoc phan/.test(norm(line)) || !/khoa/.test(norm(line))).map((line) => {
    const c = (line.includes("|") ? line.split("|") : line.split("\t")).map((x) => x.trim());
    const [khIn, hocPhan, lopIn, dayIn, raIn, g1In, g2In, ghiChu] = c, err = [], item = { line, to };
    if (!hocPhan) return { ...item, err: ["thiếu tên học phần (cột 2)"] };
    // Khoá
    const nk = norm(khIn), pk = parseLop(khIn), num = Number((khIn || "").match(/\d{2}/)?.[0] || 0);
    let kh = hk === 3 ? "HE" : /mo them|^mt$/.test(nk) ? "MT" : /he/.test(nk) && !num ? "HE" : num ? "K" + num : "";
    if (!opts.includes(kh)) err.push(khIn ? `khoá "${khIn}" không có trong ${HK[hk]}` : "thiếu khoá (cột 1)");
    // Lớp
    let lop = "";
    const items = (lopIn || "").split(/\s*,\s*/).filter(Boolean);
    if (kh.startsWith("K")) {
      const full = (items.length ? items : pk?.l ? [pk.l] : []).map((x) => (parseLop(x) ? x : `DH${num}${pk?.ng || ""}-${x}`));
      lop = full.length ? lopTxt(full, kh) : kh;
      if (full.length && !full.every((x) => parseLop(x)?.l)) err.push(`không đọc được lớp "${lopIn}"`);
    } else lop = lopIn || "";
    // GV
    const gv = (n) => { const e = findGv(n);
      if (e === null) err.push(`có nhiều GV tên "${n}", gõ đủ họ tên`);
      if (e === undefined) { if (n.trim().split(/\s+/).length >= 2) return extOf(n); err.push(`không tìm thấy GV "${n}" (GV ngoài khoa thì gõ đủ họ tên)`); }
      return e || ""; };
    const list = (s) => (s || "").split(/\s*[,;+]\s*/).filter(Boolean).map(gv).filter(Boolean);
    const raDes = list(raIn), gk1s = list(g1In), gk2s = list(g2In);
    return { ...item, kh, hocPhan: hocPhan.replace(/\s+/g, " "), lop, lopGiven: !!(lopIn || pk?.l), ...parseDay(dayIn), raDes, gk1s, gk2s, ghiChu: ghiChu || "", err,
      id: `${S.cfg.namHoc}_hk${hk}_t${to}_${kh.toLowerCase()}_${slug(hocPhan)}` };
  });
}
function previewHtml() {
  const ok = pending.filter((x) => !x.err.length), list = subjects();
  const names = (a) => a.map((e) => nameOf(e) + (isExt(e) ? " (ngoài khoa)" : "")).join(", ");
  const exts = uniq(ok.flatMap((x) => [...x.raDes, ...x.gk1s, ...x.gk2s]).filter(isExt)).map(nameOf);
  return (exts.length ? `<p class="small rd-ext">Không có trong danh sách GV của khoa, sẽ lưu là <b>GV ngoài khoa</b> (không có tài khoản, không nhận mail): ${esc(exts.join(", "))}. Nếu là gõ sai tên GV của khoa, hãy sửa rồi bấm <b>Đọc thử</b> lại.</p>` : "") + `<div class="tbl-wrap"><table class="list rd-prev"><thead><tr><th>#</th><th>Kết quả đọc</th><th></th></tr></thead><tbody>
    ${pending.map((x, i) => `<tr class="${x.err.length ? "bad" : ""}"><td>${i + 1}</td><td>${x.err.length ? `<div class="small muted">${esc(x.line)}</div><div class="small bad-t">${esc(x.err.join("; "))}</div>` : `<b>${esc(TO_CHIP[x.to])} ${esc(khLabel(x.kh))} · ${esc(x.hocPhan)}</b> <span class="small muted">${esc(x.lopGiven ? x.lop : list.find((r) => r.id === x.id)?.lop || x.lop)}</span>
      <div class="small">${[x.ngayThi ? "Thi " + dmy(x.ngayThi) : "", x.thiNote, x.raDes.length ? "Ra đề: " + names(x.raDes) : "", x.gk1s.length ? "GK1: " + names(x.gk1s) : "", x.gk2s.length ? "GK2: " + names(x.gk2s) : "", x.ghiChu ? "Ghi chú: " + x.ghiChu : ""].filter(Boolean).map(esc).join(" · ") || "Chưa có người / ngày thi"}</div>`}</td>
      <td>${x.err.length ? `<span class="pill bad">Lỗi</span>` : `<span class="pill ${list.some((r) => r.id === x.id) ? "info" : "ok"}">${list.some((r) => r.id === x.id) ? "Cập nhật" : "Thêm mới"}</span>`}</td></tr>`).join("")}
  </tbody></table></div>
  <div class="row">${ok.length ? `<button class="primary" id="rdSaveAll">Lưu ${ok.length} học phần</button>` : ""}${pending.length > ok.length ? `<span class="small">${pending.length - ok.length} dòng lỗi sẽ không lưu: sửa trong ô trên rồi bấm <b>Đọc thử</b> lại.</span>` : ""}</div>`;
}
async function saveAll(items = pending) {
  const ok = items.filter((x) => !x.err.length), list = subjects();
  await Promise.all(ok.map((x) => {
    const r = list.find((y) => y.id === x.id) || { id: x.id, to: x.to, khoa: x.kh, hocPhan: x.hocPhan, lop: x.lop, raDes: [], gk1s: [], gk2s: [], vanDap: isVanDap(x.hocPhan) };
    const patch = {};
    if (x.lopGiven || !r.lop) patch.lop = x.lop;
    ["ngayThi", "thiNote", "ghiChu"].forEach((k) => { if (x[k]) patch[k] = x[k]; });
    if (x.raDes.length) patch.raDes = x.raDes;
    if (x.gk1s.length) patch.gk1s = x.gk1s;
    if (x.gk2s.length) patch.gk2s = x.gk2s;
    if (/van dap/.test(norm(x.thiNote))) patch.vanDap = true;
    return save(x.id, patch, r);
  }));
  if (ok.some((x) => x.gk1s.length || x.gk2s.length)) vdSoon();
  const f = filt(); ok.forEach((x) => { f.to = f.to.filter((v) => v !== String(x.to)); f.kh = f.kh.filter((v) => v !== x.kh); }); setFilt(f);
  return ok.length;
}

// ---------------------------------------------------------------- Lưu
/** GV ra đề lấy từ TKB (GV dạy) mà chưa ghi vào phân công: ghi luôn trước khi gửi mail, để mail có đủ môn. */
// ---- Công bố phân công: 2 cách (gửi mail cho GV / không gửi mail); thu hồi để sửa tiếp mà GV không thấy
const setPub = (tos, on) => Promise.all(tos.map((to) => setDoc(doc(db, "radePub", pubId(to)), { namHoc: S.cfg.namHoc, hk: Number(hk), to: Number(to), on, by: String(S.me.email).toLowerCase(), at: serverTimestamp() })));
function pubDialog(scope) {
  return new Promise((resolve) => {
    const bg = document.createElement("div"); bg.className = "aw-od-bg";
    bg.innerHTML = `<div class="aw-od" role="dialog" aria-modal="true" aria-labelledby="pubT">
      <button type="button" class="aw-od-x" id="pubX" aria-label="Đóng">✕</button>
      <div class="aw-od-ic">${icon("checkCircle")}</div>
      <h2 id="pubT">Công bố phân công ${esc(HK[hk])}</h2>
      <p class="aw-od-sub">${esc(scope)}. Sau khi công bố, giảng viên vào web sẽ thấy môn mình ra đề, chấm thi và được nhắc nộp đề.</p>
      <div class="rd-pub-opts"><button type="button" class="primary wide" data-pub="mail">${icon("mail")} Công bố và gửi mail cho giảng viên</button>
        <button type="button" class="wide" data-pub="silent">Công bố, không gửi mail</button></div></div>`;
    document.body.appendChild(bg);
    const done = (v) => { document.removeEventListener("keydown", onKey); bg.remove(); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape") done(null); };
    document.addEventListener("keydown", onKey);
    bg.onclick = (e) => { const b = e.target.closest("[data-pub]"); if (b) done(b.dataset.pub); else if (e.target === bg || e.target.closest("#pubX")) done(null); };
    bg.querySelector("[data-pub=mail]").focus();
  });
}
async function pubClick(t) {
  const tos = editTos(), scope = `Tổ ${tos.map((x) => TO_CHIP[x]).join(", ")}`;
  if (tos.every((x) => radePubOn(x))) {
    if (!(await ask({ title: `Thu hồi công bố ${HK[hk]}?`, text: `${scope}: giảng viên sẽ thấy “Chưa phân công” cho tới khi công bố lại. Mail đã gửi thì không thu hồi được.`, ok: "Thu hồi", cancel: "Không", danger: true }))) return;
    try { await setPub(tos, false); toast("Đã thu hồi công bố."); } catch (er) { $("rdErr").textContent = "Chưa thu hồi được (" + er.message + ")."; }
    return;
  }
  const mode = await pubDialog(scope); if (!mode) return;
  t.disabled = true;
  try {
    await saveDefaults();
    await setPub(tos.filter((x) => !radePubOn(x)), true);
    if (mode === "mail") { const j = await post("radeNotify", { hk }); if (!j.ok) throw new Error(j.error); toast(`Đã công bố${j.sent ? ` và gửi ${j.sent} mail` : ""}.`); }
    else toast("Đã công bố (không gửi mail).");
  } catch (er) { $("rdErr").textContent = "Chưa xong (" + er.message + "). Thử lại sau ít phút."; }
  finally { t.disabled = false; }
}
const saveDefaults = () => Promise.all(subjects().filter((r) => canEditTo(r.to) && r.raDefault && r.raDes.length).map((r) => save(r.id, { raDes: r.raDes }, r)));
async function save(id, patch, row) {
  const r = row || subjects().find((x) => x.id === id);
  if (!r) return;
  const gk1s = patch.gk1s || r.gk1s || [], gk2s = patch.gk2s || r.gk2s || [];
  const base = { namHoc: S.cfg.namHoc, hk, to: Number(r.to), khoa: r.khoa, hocPhan: r.hocPhan, lop: r.lop || "", gvDay: r.gvDay || "", raDes: r.raDes || [],
    vanDap: !!r.vanDap, ngayThi: r.ngayThi || "", thiNote: r.thiNote || "", hanNop: r.hanNop || "", ghiChu: r.ghiChu || "", daNop: !!r.daNop };
  const sv = (S.rade || []).find((x) => x.id === id), exists = !!sv, gk = { gk1s, gk2s, gks: uniq([...gk1s, ...gk2s]), gk1: gk1s[0] || "", gk2: gk2s[0] || "" };
  // Đã có tài liệu: chỉ ghi trường vừa sửa (không đè thay đổi của người khác); tài liệu mới: ghi đủ
  const data = exists ? { lop: base.lop, gvDay: base.gvDay, khoa: base.khoa, ...(Number(sv.to) !== base.to ? { to: base.to } : {}), ...(sv.hocPhan !== base.hocPhan ? { hocPhan: base.hocPhan } : {}), ...patch, ...(patch.gk1s || patch.gk2s || !sv.gk1s ? gk : {}) } : { ...base, ...patch, ...gk };
  if (data.raDes) data.raDe = data.raDes[0] || "";
  await setDoc(doc(db, "rade", id), { ...data, by: S.me.email, at: serverTimestamp() }, { merge: true });
}
const fail = (er) => { const e = $("rdErr"); if (e) e.textContent = "Chưa lưu được: " + er.message; else toast("Chưa lưu được: " + er.message); };

export function radeChange(e) {
  const t = e.target;
  if (t.id === "rdHk") { hk = Number(t.value); if (S.hk) setHk(hk); else S.render(); return true; }
  if (t.id?.startsWith("rdOne")) { one[t.id] = t.value; return true; }
  if (t.id === "rdSign") { store.set("gacthi.radeSign", t.value.trim()); return true; }
  if (t.dataset.rdf) { const f = filt(), k = t.dataset.rdf; f[k] = t.checked ? f[k].filter((x) => x !== t.value) : uniq([...f[k], t.value]); setFilt(f); S.render(); return true; }
  if (t.dataset.rdgdl) {
    const v = t.value, rs = subjects().filter((r) => `${r.to}|${r.khoa}` === t.dataset.rdgdl);
    Promise.all(rs.map((r) => save(r.id, { hanNop: v }, r))).then(() => toast(v ? `Đã đặt hạn nộp ${dmy(v)} cho ${rs.length} học phần.` : "Đã bỏ hạn nộp.")).catch(fail);
    return true;
  }
  if (!t.dataset.rade) return false;
  const id = t.dataset.rade, k = t.dataset.k, r = subjects().find((x) => x.id === id);
  if (!r) return true;
  let patch = { [k]: t.value.trim() };
  if (k === "vanDap" || k === "daNop") patch = { [k]: t.checked };
  if (k === "caThi") patch = { caThi: Number(t.value) || 0 };
  if (k.endsWith("Add")) {   // raDeAdd / gk1Add / gk2Add → thêm vào danh sách raDes / gk1s / gk2s
    let em = findGv(t.value); const lk = k.slice(0, -3) + "s";
    const v = t.value.trim();
    if (v && em === null) { toast(`Có nhiều GV tên "${v}". Gõ đủ họ tên hoặc chọn trong danh sách gợi ý.`); t.value = ""; return true; }
    if (v && em === undefined) {
      if (v.split(/\s+/).length < 2 || !confirm(`"${v}" không có trong danh sách GV của khoa.\n\nThêm làm GV ngoài khoa (không có tài khoản, không nhận mail)?`)) { t.value = ""; return true; }
      em = extOf(v);
    }
    t.value = ""; if (!em || r[lk].includes(em)) return true;
    patch = { [lk]: [...r[lk], em] };
    t.blur();
  }
  save(id, patch, r).then(() => { toast("Đã lưu."); if (["vanDap", "ngayThi", "thiNote", "caThi", "gk1s", "gk2s"].some((x) => x in patch) && (r.vanDap || "vanDap" in patch)) vdSoon(); }).catch(fail);
  return true;
}

// ---------------------------------------------------------------- Vấn đáp → lịch coi thi (Apps Script ghi ca cho giám khảo, gửi mail nhắc như ca thường)
let vdTimer = 0;
const vdMsg = (j) => (j.added || j.removed ? `Lịch coi thi vấn đáp: ${j.added ? `thêm ${j.added} lượt` : ""}${j.added && j.removed ? ", " : ""}${j.removed ? `gỡ ${j.removed} lượt` : ""}.` : "Lịch coi thi vấn đáp đã khớp, không có gì thay đổi.");
function vdSoon() {   // gom nhiều lần sửa liền nhau thành một lần đồng bộ
  clearTimeout(vdTimer);
  vdTimer = setTimeout(() => post("radeVd", {}).then((j) => { if (!j.ok) throw new Error(j.error); if (j.added || j.removed) toast(vdMsg(j)); })
    .catch((er) => console.warn("radeVd", er)), 2500);
}

export function radeClick(e) {
  const t = e.target.closest("button");
  if (!t) return false;
  if (t.dataset.rdptab) { pTab = t.dataset.rdptab; S.render(); return true; }
  if (t.dataset.rdtab) { tab = t.dataset.rdtab; S.render(); return true; }
  if (t.dataset.rdptask) { pTask = t.dataset.rdptask; S.render(); return true; }
  if (t.dataset.rdall) {
    const f = filt(), k = t.dataset.rdall, vals = k === "to" ? ["1", "2", "3"] : khOpts();
    f[k] = vals.every((v) => !f[k].includes(v)) ? uniq([...f[k], ...vals]) : f[k].filter((v) => !vals.includes(v));
    setFilt(f); S.render(); return true;
  }
  if (t.dataset.rdedit) {
    const g = t.dataset.rdedit;
    if (!editing.has(g)) { editing.add(g); S.render(); return true; }
    // Bấm "Xong": lưu luôn các dòng còn để GV ra đề mặc định (GV dạy) để hệ thống gửi mail phân công
    const rs = subjects().filter((r) => `${r.to}|${r.khoa}` === g && (r.raDefault || !(S.rade || []).some((x) => x.id === r.id)));
    editing.delete(g); S.render();
    Promise.all(rs.map((r) => save(r.id, { raDes: r.raDes }, r))).then(() => toast(rs.length ? `Đã lưu bảng (${rs.length} học phần xác nhận GV ra đề).` : "Đã lưu.")).catch(fail);
    return true;
  }
  if (t.dataset.rdhide) {
    const r = subjects().find((x) => x.id === t.dataset.rdhide); if (!r) return true;
    ask({ title: `Xoá "${r.hocPhan}" khỏi bảng?`, text: "Dùng khi môn bị trùng hoặc không thi. Môn được ẩn đi, có thể bấm Hiện lại ở cuối bảng khi đang sửa.", ok: "Xoá dòng", cancel: "Giữ lại", danger: true })
      .then((ok) => ok && save(r.id, { an: true }, r).then(() => toast(`Đã xoá "${r.hocPhan}" khỏi bảng.`)).catch(fail));
    return true;
  }
  if (t.dataset.rdshow) {
    const r = hiddenRows.find((x) => x.id === t.dataset.rdshow);
    if (r) save(r.id, { an: false }, r).then(() => toast(`Đã hiện lại "${r.hocPhan}".`)).catch(fail);
    return true;
  }
  if (t.dataset.rdnop) {
    const r = subjects().find((x) => x.id === t.dataset.rdnop);
    if (r) save(r.id, { daNop: !r.daNop, ...(r.raDefault ? { raDes: r.raDes } : {}) }, r).catch(fail);
    return true;
  }
  if (t.dataset.rdgkdel) {
    const r = subjects().find((x) => x.id === t.dataset.rdgkdel), lk = t.dataset.k + "s";
    if (r) save(r.id, { [lk]: r[lk].filter((x) => x !== t.dataset.e) }, r).then(() => { toast("Đã bỏ."); if (r.vanDap && lk !== "raDes") vdSoon(); }).catch(fail);
    return true;
  }
  if (t.id === "rdAddOpen") {
    tab = "all"; addOpen = !addOpen; S.render();
    if (addOpen) { $("rdAddBox").scrollIntoView({ behavior: "smooth", block: "start" }); $("rdPaste").focus({ preventScroll: true }); }
    return true;
  }
  if (t.id === "rdAddClose") { addOpen = false; S.render(); return true; }
  if (t.id === "rdOneOpen") {
    tab = "all"; oneOpen = !oneOpen; S.render();
    if (oneOpen) { $("rdOneBox").scrollIntoView({ behavior: "smooth", block: "start" }); $("rdOneMon").focus({ preventScroll: true }); }
    return true;
  }
  if (t.id === "rdOneClose") { oneOpen = false; S.render(); return true; }
  if (t.id === "rdOneSave") {
    document.querySelectorAll("#rdOneBox input, #rdOneBox select").forEach((x) => (one[x.id] = x.value));
    const to = Number(one.rdOneTo || editTos()[0]), g = (k) => (one[k] || "").replace(/\|/g, " ").trim();
    if (!g("rdOneMon")) { $("rdOneErr").textContent = "Nhập tên học phần."; return true; }
    const day = [one.rdOneDay ? dmy(one.rdOneDay) : "", g("rdOneCa")].filter(Boolean).join(" ");
    const [x] = parseLines([g("rdOneKh"), g("rdOneMon"), g("rdOneLop"), day, g("rdOneRa"), g("rdOneGk1"), g("rdOneGk2"), g("rdOneNote")].join(" | "), to);
    if (x.err.length) { $("rdOneErr").textContent = "Chưa thêm được: " + x.err.join("; ") + "."; return true; }
    t.disabled = true;
    saveAll([x]).then(() => {
      toast(`Đã thêm ${x.hocPhan} (${TO_CHIP[to]} ${khLabel(x.kh)}).`); editing.add(`${to}|${x.kh}`);
      one = { rdOneTo: one.rdOneTo, rdOneKh: one.rdOneKh, rdOneLop: one.rdOneLop };   // giữ tổ, khoá, lớp để thêm môn tiếp theo nhanh
      S.render(); $("rdOneMon")?.focus();
    }).catch((er) => { t.disabled = false; $("rdOneErr").textContent = "Chưa lưu được: " + er.message; });
    return true;
  }
  if (t.id === "rdParse") {
    const to = Number($("rdAddTo")?.value || editTos()[0]);
    pasteText = $("rdPaste").value; addOpen = true;
    pending = parseLines(pasteText, to);
    $("rdPrev").innerHTML = pending.length ? previewHtml() : `<p class="small muted">Chưa có dòng nào.</p>`;
    return true;
  }
  if (t.id === "rdSaveAll") {
    t.disabled = true; t.textContent = "Đang lưu…";
    saveAll().then((n) => { toast(`Đã lưu ${n} học phần.`); pending = []; pasteText = ""; addOpen = false; S.render(); })
      .catch((er) => { t.disabled = false; t.textContent = "Lưu lại"; fail(er); });
    return true;
  }
  if (t.id === "rdPub") { pubClick(t); return true; }
  if (t.id === "rdMail") {
    const scope = S.me?.admin || S.me?.mod ? "cả 3 tổ" : `tổ ${TO_CHIP[S.me?.leadTo] || ""}`;
    if (!confirm(`Gửi mail báo phân công ${HK[hk]} của ${scope} cho những thầy/cô MỚI được phân công?\n\nNgười đã nhận mail trước đó sẽ không nhận lại.`)) return true;
    t.disabled = true; const old = t.innerHTML; t.textContent = "Đang gửi…";
    saveDefaults().then(() => post("radeNotify", { hk })).then((j) => { if (!j.ok) throw new Error(j.error); toast(j.sent ? `Đã gửi ${j.sent} mail.` : "Không có phân công mới cần báo."); })
      .catch((er) => { $("rdErr").textContent = "Chưa gửi được (" + er.message + "). Thử lại sau ít phút."; })
      .finally(() => { t.disabled = false; t.innerHTML = old; });
    return true;
  }
  if (t.id === "rdRemind") {
    const scope = S.me?.admin || S.me?.mod ? "cả 3 tổ" : `tổ ${TO_CHIP[S.me?.leadTo] || ""}`;
    if (!confirm(`Gửi mail nhắc nộp đề ${HK[hk]} (${scope}) cho các thầy/cô ra đề CHƯA nộp đề?\n\nMỗi người nhận một thư liệt kê các môn chưa nộp.`)) return true;
    t.disabled = true; const old = t.innerHTML; t.textContent = "Đang gửi…";
    saveDefaults().then(() => post("radeRemind", { hk })).then((j) => { if (!j.ok) throw new Error(j.error); toast(j.sent ? `Đã gửi mail nhắc ${j.sent} thầy/cô.` : "Không có ai chưa nộp đề."); })
      .catch((er) => { $("rdErr").textContent = "Chưa gửi được (" + er.message + "). Thử lại sau ít phút."; })
      .finally(() => { t.disabled = false; t.innerHTML = old; });
    return true;
  }
  if (t.id === "rdVd") {
    t.disabled = true; const old = t.innerHTML; t.textContent = "Đang cập nhật…"; clearTimeout(vdTimer);
    post("radeVd", {}).then((j) => { if (!j.ok) throw new Error(j.error); toast(vdMsg(j)); })
      .catch((er) => { $("rdErr").textContent = "Chưa cập nhật được (" + er.message + "). Thử lại sau ít phút."; })
      .finally(() => { t.disabled = false; t.innerHTML = old; });
    return true;
  }
  if (t.dataset.rdsort) { const k = t.dataset.rdsort; colSort = colSort.k !== k ? { k, dir: 1 } : colSort.dir > 0 ? { k, dir: -1 } : { k: "", dir: 1 }; S.render(); return true; }
  if (t.id === "rdDocx") { exportAll().catch((er) => toast("Chưa xuất được: " + er.message)); return true; }
  return false;
}

// ---------------------------------------------------------------- GV: việc của tôi
function mineHtml(hkSel) {
  const me = S.me.email, sel = `<div class="card rd-filter">${hkSel}</div>`;
  if (notYet()) return sel + notYetBox();
  // Cùng bảng như Toàn khoa, chỉ giữ các môn có tên mình (ra đề hoặc giám khảo), chỉ xem
  const rs = subjects().filter((r) => radeShown(r) && [...r.raDes, ...r.gk1s, ...r.gk2s].includes(me));
  const head = `<div class="rd-sec"><h3>Phân công của tôi</h3><span class="small muted">${rs.length} học phần</span></div>`;
  if (!rs.length) return sel + head + `<div class="card"><p class="muted">Chưa được phân công ra đề hay chấm thi trong ${esc(HK[hk])}.</p></div>`;
  const groups = new Map();
  rs.forEach((r) => { const g = `${r.to}|${r.khoa}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); });
  return sel + head + [...groups].map(([g, x]) => tableHtml(g, x, true)).join("");
}

// ---------------------------------------------------------------- Xuất Word theo mẫu "Bảng phân công GV ra đề, chấm thi": mỗi tổ một file, gồm mọi khoá
function loadDocx() {
  if (window.docx) return Promise.resolve(window.docx);
  return new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/docx@8.5.0/build/index.umd.js"; s.onload = () => ok(window.docx); s.onerror = () => no(new Error("không tải được thư viện Word")); document.head.appendChild(s); });
}
async function exportAll() {
  const off = filt().to, all = subjects(), mine = editTos();
  const tos = mine.filter((t) => (mine.length === 1 || !off.includes(String(t))) && all.some((r) => r.to === t));
  if (!tos.length) { toast(`Chưa có môn nào để xuất trong ${HK[hk]}.`); return; }
  for (const to of tos) await exportDocx(to, all.filter((r) => r.to === to));
  toast(tos.length > 1 ? `Đã tải ${tos.length} file Word (mỗi tổ một file).` : "Đã tải file Word.");
}
async function exportDocx(to, list) {
  const D = await loadDocx();
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, AlignmentType, WidthType, BorderStyle, VerticalMergeType, TableLayoutType, VerticalAlign, PageOrientation, HeightRule } = D;
  const F = "Times New Roman", SZ = 26;
  const p = (text, o = {}) => new Paragraph({ alignment: o.align ?? AlignmentType.CENTER, spacing: { after: o.after ?? 0, before: o.before ?? 0 }, children: [new TextRun({ text, bold: o.bold, italics: o.italics, font: F, size: o.size || SZ })] });
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, noB = { top: none, bottom: none, left: none, right: none };
  const dxa = (n) => ({ size: n, type: WidthType.DXA });   // A4 nằm ngang trừ lề ≈ 14800 twip (bảng nhiều cột)
  const noLine = { ...noB, insideHorizontal: none, insideVertical: none };
  const head = new Table({ width: dxa(14800), columnWidths: [5600, 9200], layout: TableLayoutType.FIXED, borders: noLine, rows: [new TableRow({ children: [
    new TableCell({ borders: noB, width: dxa(5600), children: [p("TRƯỜNG ĐẠI HỌC ĐỒNG NAI", { size: 24 }), p("KHOA NGOẠI NGỮ", { bold: true, size: 24 })] }),
    new TableCell({ borders: noB, width: dxa(9200), children: [p("CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM", { bold: true, size: 24 }), p("Độc lập - Tự do - Hạnh phúc", { bold: true, size: 24 })] }),
  ] })] });
  const W = [600, 3200, 1600, 2400, 2300, 2300, 2400];   // TT · học phần · ngày thi · ra đề · GK1 · GK2 · ghi chú
  const cell = (lines, o = {}) => new TableCell({ columnSpan: o.span, verticalMerge: o.vm, verticalAlign: VerticalAlign.CENTER,
    margins: { top: 60, bottom: 60, left: 80, right: 80 },
    children: (Array.isArray(lines) ? (lines.length ? lines : [""]) : [lines]).map((t) => p(t, { bold: o.bold, size: o.size, align: o.align ?? AlignmentType.CENTER })) });
  const R = VerticalMergeType.RESTART, C = VerticalMergeType.CONTINUE;
  const headRows = () => [
    new TableRow({ tableHeader: true, children: [cell("TT", { bold: true, vm: R }), cell("Tên học phần/lớp", { bold: true, vm: R }), cell("Ngày thi", { bold: true, vm: R }), cell("Họ tên GV ra đề", { bold: true, vm: R }), cell("Họ tên giám khảo", { bold: true, span: 2 }), cell("Ghi chú", { bold: true, vm: R })] }),
    new TableRow({ tableHeader: true, children: [cell("", { vm: C }), cell("", { vm: C }), cell("", { vm: C }), cell("", { vm: C }), cell("GK1", { bold: true }), cell("GK2", { bold: true }), cell("", { vm: C })] }),
  ];
  const groups = new Map(); list.forEach((r) => { if (!groups.has(r.khoa)) groups.set(r.khoa, []); groups.get(r.khoa).push(r); });
  const body = [];
  for (const [kh, rs0] of groups) {
    const rs = colSorted(rs0), tails = tailsOf(rs, kh);
    body.push(p(`${TO_CHIP[to]} ${khLabel(kh)}${tails ? ` (${tails})` : ""}`, { bold: true, align: AlignmentType.LEFT, before: 200, after: 80 }));
    body.push(new Table({ width: dxa(14800), columnWidths: W, layout: TableLayoutType.FIXED, rows: [...headRows(), ...rs.map((r, i) => new TableRow({ height: { value: 820, rule: HeightRule.ATLEAST }, cantSplit: true, children: [
      cell(String(i + 1)), cell(kh.startsWith("K") ? r.hocPhan : [r.hocPhan, r.lop].filter(Boolean).join(" – "), { align: AlignmentType.LEFT }),
      cell(r.ngayThi ? [dmy(r.ngayThi), ...(r.thiNote ? [`(${r.thiNote})`] : [])] : r.thiNote ? [`(${r.thiNote})`] : [examDays(r.hocPhan)]),
      cell(r.raDes.map(nameOf)), cell(r.gk1s.map(nameOf)), cell(r.gk2s.map(nameOf)), cell([...phoneLines(r), noteOf(r)].filter(Boolean), { size: 24 }),
    ] }))] }));
  }
  const sign = store.get("gacthi.radeSign");
  const docx = new Document({ sections: [{ properties: { page: { size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE }, margin: { top: 900, bottom: 900, left: 1000, right: 1000 } } }, children: [
    head, p("", { after: 200 }),
    p(`BẢNG PHÂN CÔNG – ${TITLE[to]}`, { bold: true, size: 28 }),
    p("Giảng viên ra đề, chấm thi", { bold: true }),
    p(`${HK[hk]} – ${String(S.cfg.namHoc || "").replace("-", " - ")}`, { bold: true, after: 120 }),
    ...body,
    p("", { after: 200 }),
    new Table({ width: dxa(14800), columnWidths: [7400, 7400], layout: TableLayoutType.FIXED, borders: noLine, rows: [new TableRow({ children: [
      new TableCell({ borders: noB, width: dxa(7400), children: [p("")] }),
      new TableCell({ borders: noB, width: dxa(7400), children: [p("Điều phối Khoa", { bold: true }), p("(Kí, ghi rõ họ tên)", { italics: true, after: 1200 }), p(sign, { bold: true })] }),
    ] })] }),
  ] }] });
  const blob = await Packer.toBlob(docx), a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${TO_CHIP[to]}_HK${hk}_${S.cfg.namHoc || ""}_Phan-cong-ra-de-cham-thi.docx`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
