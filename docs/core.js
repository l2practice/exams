// Dùng chung cho mọi màn hình: khởi tạo Firebase, trạng thái, hằng số, hàm tiện ích.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { icon } from "./icons.js";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Lưu dữ liệu đã tải vào máy (IndexedDB): mở lại chỉ tải phần thay đổi (app.js, onSnapshot) => đỡ tốn lượt đọc (gói miễn phí 50.000 lượt/ngày).
// Bấm Thoát hoặc tài khoản khác đăng nhập trên máy này thì xoá (app.js). Trình duyệt không cho dùng IndexedDB thì Firebase tự quay về bộ nhớ tạm.
export const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });

// ---- Hằng số ----
export const TO_LABEL = { 1: "Chuyên 1 (SPA)", 2: "Chuyên 2 (NNA)", 3: "Cơ bản" };
export const TO_SHORT = { 1: "SPA", 2: "NNA", 3: "Cơ bản" };
export const NGANH = ["SPA", "NNA"];
export const DEFAULT_CA = { 1: { start: "07:30", arrive: "07:15" }, 2: { start: "09:00", arrive: "08:45" }, 3: { start: "13:30", arrive: "13:15" }, 4: { start: "15:00", arrive: "14:45" } };

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---- Trạng thái toàn app ----
export const S = {
  user: null, me: null, cfg: null,
  dots: [], slotsBy: {}, mySlots: {}, regsBy: {}, roster: [], teachersAll: [], myYear: [],
  pending: {},                                   // slotId -> "reg" | "cancel": hiện ngay trên bảng trong lúc máy chủ xử lý
  pick: null,                                   // ca đang chọn để xem trước
  route: "me:overview", scope: "to",                        // trang đang mở (mục trên thanh bên trái)
  fDot: "all", fKhoa: "all", fNganh: "all", gvFilter: "all", openGv: null,
  unsub: [], unsubDots: {},
  render: () => {},                            // app.js gán hàm vẽ lại
};

// ---------------------------------------------------------------- Học kỳ đang xem (thanh trên cùng): 0 = cả năm học
try { S.hk = Number(localStorage.getItem("gacthi.hk")) || 0; } catch { S.hk = 0; }
// Điện thoại: không có ô chọn học kỳ, luôn xem cả năm học (không ghi đè lựa chọn đã lưu trên máy tính)
try { if (matchMedia("(max-width: 860px)").matches) S.hk = 0; } catch { /* bỏ qua */ }
/** Học kỳ của một đợt thi, đọc từ tên ("2026-2027_HK1_…", "Học kỳ II…", "hè"); 0 = không rõ (luôn hiện, vd đợt Vấn đáp). */
export function dotHk(d) {
  const t = String(`${d.name || ""} ${d.hocKy || ""}`).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
  const m = t.match(/(?:^|[^a-z])hk\s*(i{1,2}|[123])(?![a-z0-9])|hoc ky\s*(i{1,2}|[123])(?![a-z0-9])/);   // "_HK1_": dấu gạch dưới cũng là chữ với \b
  if (m) { const v = m[1] || m[2]; return v === "i" ? 1 : v === "ii" ? 2 : Number(v); }
  return /(?:^|[^a-z])he(?![a-z])/.test(t) ? 3 : 0;
}
/** Áp bộ lọc học kỳ lên danh sách đợt: S.dots chỉ gồm đợt của học kỳ đang xem (đợt không rõ học kỳ luôn có). */
export const applyHk = () => { S.dots = (S.dotsAll || []).filter((d) => !S.hk || !dotHk(d) || dotHk(d) === S.hk); };
export function setHk(h) {
  S.hk = Number(h) || 0;
  try { localStorage.setItem("gacthi.hk", String(S.hk)); } catch { /* bỏ qua */ }
  applyHk(); S.render?.();
}

// ---- Vai trò (do admin đặt ở cột E của tab GiaoVien) ----
export const isFaculty = () => !!(S.me?.admin || S.me?.mod);   // quản trị hoặc thư ký khoa: quản lý cả 3 tổ
export const dualRole = () => !!((S.me?.admin || S.me?.mod) && S.me?.leadTo);   // quản trị / thư ký kiêm tổ trưởng ("x,tt1")
export const manageTos = () => (dualRole() && S.scope !== "all" ? [S.me.leadTo] : isFaculty() ? [1, 2, 3] : S.me?.leadTo ? [S.me.leadTo] : []);
export const allScope = () => manageTos().length === 3;            // trang quản lý đang xem cả 3 tổ
export const isManager = () => manageTos().length > 0;
/** Thư ký / văn phòng khoa (không thuộc tổ) vẫn coi thi: chỉ quản trị, thư ký khoa thấy và ghi tên họ vào ca (teachersAll chỉ đủ khi là quản trị khoa). */
// TKB của GV đã xoá khỏi danh sách (nghỉ việc): ẩn khỏi mọi trang, tra cứu; GV chuyển tổ: theo tổ mới. Dữ liệu vẫn giữ nguyên trên Firestore.
let tkbMemo = {};
Object.defineProperty(S, "tkbAll", { configurable: true, get() {
  const raw = S.tkbRaw, ros = S.roster, all = S.teachersAll;
  if (!raw) return undefined;
  if (!ros?.length) return raw;                          // danh sách GV chưa tải xong: chưa lọc
  if (tkbMemo.raw !== raw || tkbMemo.ros !== ros || tkbMemo.all !== all) {
    const cur = new Map([...(all || []), ...ros].map((t) => [String(t.email || t.id || "").toLowerCase(), t]));
    // GV chuyển tổ: buổi dạy theo tổ hiện tại (tổ trưởng tổ mới thấy, tổ cũ thôi thấy)
    tkbMemo = { raw, ros, all, out: raw.filter((t) => cur.has(String(t.email || "").toLowerCase())).map((t) => {
      const to = Number(cur.get(String(t.email).toLowerCase()).to) || 0; return to === Number(t.to) ? t : { ...t, to };
    }) };
  }
  return tkbMemo.out;
} });
export const staffList = () => (isFaculty() ? (S.teachersAll || []).filter((t) => !Number(t.to) && (t.admin || t.mod)) : []);

// ---- Đợt thi ----
export const statusOf = (d) => d?.status || (d?.open ? "MO" : "DONG");
export const notOpenYet = (d) => (d?.openAt?.toMillis?.() || 0) > Date.now();   // đã tạo nhưng chưa tới giờ bắt đầu đăng ký
export const isRegOpen = (d) => statusOf(d) === "MO" && !notOpenYet(d) && (!d.deadline || d.deadline.toMillis() > Date.now());
export const canEditCa = (d) => ["SOAN", "MO"].includes(statusOf(d));
export const STATUS_LABEL = { SOAN: "Đang soạn lịch", MO: "Đang mở đăng ký", DONG: "Đã đóng" };

// ---- Ca thi ----
export const needOf = (s, t) => s.need?.["t" + t] || 0;
export const totalNeed = (s) => needOf(s, 1) + needOf(s, 2) + needOf(s, 3);
export const totalTaken = (regs, slotId) => (regs || []).filter((r) => r.slotId === slotId).length;
// Ca thi của khoa khác: vẫn có khoá (trùng khoá của khoa mình), nganh="KHAC<SLUG>" (để mã ca khác nhau giữa các khoa), donVi = tên khoa hiển thị
export const roleLabel = () => (S.me.admin ? "Quản trị toàn khoa" : S.me.mod ? "Thư ký khoa" : `Tổ ${TO_LABEL[S.me.leadTo || S.me.to] || ""}`);   // tổ trưởng và GV hiển thị như nhau: chỉ tên tổ
export const isOther = (s) => !!s && String(s.nganh || "").startsWith("KHAC");
// 6 chữ đầu + 6 ký tự băm của cả tên: "Khoa Công nghệ thông tin" và "Khoa Công nghệ sinh học" không trùng mã (luật Firestore giới hạn 12 ký tự)
export const otherCode = (name) => {
  const slug = String(name).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toUpperCase().replace(/[^A-Z0-9]/g, "");
  let h = 2166136261; for (const ch of slug) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return slug ? "KHAC" + slug.slice(0, 6) + h.toString(36).toUpperCase().padStart(6, "0").slice(-6) : "";
};
/** "K12 · SPA" hoặc "K14 · Khoa Kinh tế" */
// Ca thi chung nhiều khoá: khoa = 0; chung các ngành: nganh = "CHUNG"
// Ca chung có thể ghi rõ các khoá / ngành dự thi (khoas, nganhs) để GV và mail dễ hiểu: "K13, K14 · SPA, NNA"
// khoas: ["K13", "Hè", …] (dữ liệu cũ: số 13); nganhs: ["SP Toán", …] (dữ liệu cũ: "SPA"/"NNA"). Có danh sách thì ưu tiên hiện danh sách.
export const khoaTxt = (s) => (s.khoas?.length ? s.khoas.map((k) => (typeof k === "number" ? "K" + k : k)).join(", ") : Number(s.khoa) ? `K${s.khoa}` : "Các khoá");
export const NGANH_GROUPS = {
  "Sư phạm": ["GD Mầm non", "GD Tiểu học", "SP Toán", "SP Vật lý", "SP Hoá học", "SP Sinh học", "SP Ngữ văn", "SP Lịch sử", "SP Tiếng Anh", "SP KHTN"],
  "Ngoài sư phạm": ["Ngôn ngữ Anh", "QTKD", "Kế toán", "CNKT Điện, điện tử", "Kỹ thuật cơ khí"],
};
// Chọn đủ cả nhóm thì ghi gọn: "Tất cả các ngành sư phạm"
export const shortNganh = (list) => Object.entries(NGANH_GROUPS).reduce((out, [g, all]) => (all.every((n) => out.includes(n)) ? [`Tất cả các ngành ${g.toLowerCase()}`, ...out.filter((n) => !all.includes(n))] : out), list);
// Trong app ghi tắt cho gọn bảng (email, file chính thức do Code.gs viết vẫn ghi đủ tên)
const ABBR = { "GD Mầm non": "Mầm non", "GD Tiểu học": "Tiểu học", "SP Vật lý": "SP Lý", "SP Hoá học": "SP Hoá", "SP Sinh học": "SP Sinh", "SP Ngữ văn": "SP Văn", "SP Lịch sử": "SP Sử", "SP Tiếng Anh": "SPA",
  "Ngôn ngữ Anh": "NNA", "CNKT Điện, điện tử": "Điện-ĐT", "Kỹ thuật cơ khí": "Cơ khí", "Tất cả các ngành sư phạm": "Tất cả SP", "Tất cả các ngành ngoài sư phạm": "Tất cả ngoài SP" };
export const nganhAbbr = (list) => shortNganh(list).map((n) => ABBR[n] || n).join(", ");
export const nganhTxt = (s) => (isOther(s) ? s.donVi || "—" : s.nganhs?.length ? nganhAbbr(s.nganhs) : s.nganh === "CHUNG" ? "Các ngành" : s.nganh);
export const COSO = [1, 2, 3];   // địa điểm thi: cơ sở 1, 2, 3 của trường
export const coSoTxt = (s) => (Number(s?.coSo) ? `Cơ sở ${s.coSo}` : "");
export const slotWho = (s) => (!s ? "" : `${khoaTxt(s)} · ${nganhTxt(s)}${Number(s.coSo) ? ` · ${coSoTxt(s)}` : ""}`);
export const slotId = (dot, iso, ca, khoa, nganh) => `${dot}-${iso.replace(/-/g, "")}-c${ca}-k${khoa}-${nganh}`;
export const visibleSlots = (dotId) => (S.slotsBy[dotId] || []).filter((s) => totalNeed(s) > 0);
export const findSlot = (id) => Object.values(S.slotsBy).flat().find((s) => s.id === id) || S.mySlots?.[id];   // giảng viên: chỉ có sẵn các ca của mình
/** Xếp tên người Việt theo TÊN (chữ cuối), rồi tên đệm, rồi họ: "Lê Thu Hà" trước "Trần Văn Bình". */
export const tenKey = (n) => String(n || "").trim().split(/\s+/).reverse().join(" ");
export const byTen = (a, b) => tenKey(a).localeCompare(tenKey(b), "vi");
export const caInfo = (ca) => S.cfg?.caTimes?.[ca] || DEFAULT_CA[ca] || { start: "", arrive: "" };
export const khoaNam = (k) => (S.cfg?.khoaNam1 ? S.cfg.khoaNam1 - k + 1 : null);
export const khoaList = () => (S.cfg?.khoaHopLe?.length ? S.cfg.khoaHopLe : [13, 14, 15, 16]);

// ---- Ngày giờ ----
const DOW = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
export const dowOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return DOW[new Date(y, m - 1, d).getDay()]; };
export const dmOf = (iso) => { const [, m, d] = iso.split("-").map(Number); return `${d}/${m}`; };
export const dmyOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return `${d}/${m}/${y}`; };
export const fmtLong = (iso) => `${dowOf(iso)} ngày ${dmyOf(iso)}`;
const pad = (n) => String(n).padStart(2, "0");
export const isoOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayIso = () => isoOf(new Date());

/** "24/07/2026, 27/07/2026-31/07/2026" → danh sách ngày (Date). Trả thêm danh sách mục không hiểu. */
export function parseDates(text) {
  const dates = [], bad = [];
  for (const tok of String(text).split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean)) {
    let m = tok.match(/^(\d{1,2})(?:\/(\d{1,2}))?(?:\/(\d{4}))?\s*[-–]\s*(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) {
      const y2 = +m[6], mo2 = +m[5], d2 = +m[4], d1 = +m[1], mo1 = m[2] ? +m[2] : mo2, y1 = m[3] ? +m[3] : y2;
      const end = new Date(y2, mo2 - 1, d2);
      let ok = end.getDate() === d2;
      for (let d = new Date(y1, mo1 - 1, d1); d <= end && ok; d.setDate(d.getDate() + 1)) dates.push(new Date(d));
      if (!ok || new Date(y1, mo1 - 1, d1).getDate() !== d1) bad.push(tok);
      continue;
    }
    m = tok.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    const d = m && new Date(+m[3], +m[2] - 1, +m[1]);
    if (d && d.getDate() === +m[1]) dates.push(d); else bad.push(tok);
  }
  return { dates, bad };
}

export function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 4500);
}

export const chipsHtml = (items, cur, attr) =>
  items.map(([v, l]) => `<button class="chip ${String(v) === String(cur) ? "on" : ""}" data-${attr}="${esc(v)}">${esc(l)}</button>`).join("");

/**
 * Hộp thoại xác nhận (thay cho confirm() mặc định của trình duyệt): chữ lớn, nút to, hiện rõ từng thông tin.
 * rows = [[nhãn, giá trị]]. Trả Promise<boolean>. Esc hoặc bấm nền = không đồng ý.
 */
export function ask({ title, rows = [], text = "", warn = "", ok = "Đồng ý", cancel = "Không", danger = false, ic = "tasks", confirmText = "", chips = null }) {
  return new Promise((resolve) => {
    const bg = document.createElement("div");
    bg.className = "aw-od-bg";
    bg.innerHTML = `<div class="aw-od" role="dialog" aria-modal="true" aria-labelledby="askT">
      ${cancel === null ? `<button type="button" class="aw-od-x" id="askX" aria-label="Đóng">✕</button>` : ""}
      <div class="aw-od-ic ${danger ? "danger" : ""}">${icon(ic)}</div>
      <h2 id="askT">${esc(title)}</h2>
      ${text ? `<p class="aw-od-sub">${esc(text)}</p>` : ""}
      ${rows.length ? `<dl class="aw-od-rows">${rows.filter((r) => r[1]).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
      ${chips ? `<div class="aw-od-chips"><b>${esc(chips.label)}</b><div>${chips.names.map((n) => `<span class="nchip">${esc(n)}</span>`).join("")}</div></div>` : ""}
      ${warn ? `<div class="aw-od-warn"><b>⚠ Lưu ý</b><br>${esc(warn)}</div>` : ""}
      ${confirmText ? `<label for="askType" class="aw-od-type">Gõ <b>${esc(confirmText)}</b> để xác nhận</label><input id="askType" class="field" autocomplete="off" autocapitalize="off" spellcheck="false">` : ""}
      <div class="aw-od-foot">${cancel === null ? "" : `<button type="button" id="askNo">${esc(cancel)}</button>`}<button type="button" id="askOk" class="${danger ? "danger" : "primary"}">${esc(ok)}</button></div>
    </div>`;
    document.body.appendChild(bg);
    const done = (v) => { document.removeEventListener("keydown", onKey); bg.remove(); resolve(v); };
    const onKey = (e) => { if (e.key === "Escape") done(false); };
    document.addEventListener("keydown", onKey);
    bg.onclick = (e) => { if (e.target === bg) done(false); };
    if (cancel !== null) bg.querySelector("#askNo").onclick = () => done(false);
    else bg.querySelector("#askX").onclick = () => done(false);
    bg.querySelector("#askOk").onclick = () => done(true);
    const okBtn = bg.querySelector("#askOk"), typed = bg.querySelector("#askType");
    if (typed) { okBtn.disabled = true; typed.oninput = () => (okBtn.disabled = typed.value.trim() !== confirmText); typed.focus(); } else okBtn.focus();
  });
}
