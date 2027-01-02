// Đăng nhập, nạp dữ liệu realtime, khung ứng dụng (thanh bên, tiêu đề) và điều hướng giữa các trang.
import {
  signInWithEmailAndPassword, sendPasswordResetEmail, EmailAuthProvider, reauthenticateWithCredential,
  updatePassword, signOut, onAuthStateChanged, GoogleAuthProvider, signInWithPopup,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, updateDoc, addDoc, serverTimestamp, collection, query, where, getDocs, getDocsFromCache, getCountFromServer, Timestamp, documentId, onSnapshot as fsSnap, orderBy, limit, terminate, clearIndexedDbPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { resetUrl } from "./firebase-config.js";
import { auth, db, S, $, esc, toast, TO_LABEL, TO_SHORT, isManager, manageTos, isFaculty, statusOf, isRegOpen, notOpenYet, roleLabel, dualRole, allScope, applyHk, setHk, byTen } from "./core.js";
import { IC, LOGO, icon } from "./icons.js";
import { changesHtml, changesClick, changesChange, changesBusy, trackHtml, trackInput, trackBusy } from "./changes.js";
import { myTkbHtml, myTkbClick, teamTkbHtml, teamTkbChange } from "./mytkb.js";
import { canHop, hopDetail } from "./hop.js";
import { tkbHtml, tkbClick, tkbChange, tkbBusy } from "./tkb.js";
import { initSearch } from "./search.js";
import { pcgdHtml, pcgdClick, pcgdChange, pcgdBusy, pcgdActs, pcgdSubtitle, pcgdInput, ctdtPageHtml } from "./pcgd.js";
import { radeHtml, radeClick, radeChange, radeBusy, radeMineHtml, radeActs, radeSubtitle } from "./rade.js";
import { adminHtml, adminClick, adminChange, adminBusy, teamHomeHtml } from "./admin.js";
import { overviewHtml, mineHtml, registerHtml, meClick, meChange } from "./me.js";
import { statsHtml, newsHtml, addHtml, slotsHtml, refreshAddList, refreshAddPeriods, endYearFromSettings, manageClick, manageChange } from "./manage.js";

// =====================================================================  Đăng nhập
const EMAIL_KEY = "gacthi.email";
const store = {
  get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* bỏ qua */ } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* bỏ qua */ } },
};
// ---- Đếm ước tính số lượt đọc Firestore theo từng bộ sưu tập (gõ gacthiReads() trong Console để xem)
const READS = {};
const addRead = (k, n) => { READS[k] = (READS[k] || 0) + n; };
const colOf = (q) => q.id || q._query?.path?.lastSegment?.() || q.path || "?";
// Theo dõi trực tiếp, tải đủ: lần đầu nhận từ máy chủ tính đủ số tài liệu (Firestore tính phí đọc lại cả bộ nếu lần mở
// trước đã quá 30 phút, dù dữ liệu trong máy giống hệt); các lần sau: chỉ tính tài liệu thay đổi.
const fullSnap = (q, next, err, done) => { let first = true, shown = false; return fsSnap(q, { includeMetadataChanges: true }, (qs) => {
  try {
    if (!qs.metadata.fromCache) {
      const n = qs.docs ? (first ? qs.size : qs.docChanges().length) : 1;   // qs.docs: truy vấn; không có: một tài liệu
      if (first || n) addRead(colOf(q), first ? Math.max(1, n) : n);
      if (first) done?.();
      first = false;
    }
    if (shown && qs.docs && !qs.docChanges().length) return;   // chỉ đổi metadata (cache → máy chủ), dữ liệu y nguyên: khỏi vẽ lại
  } catch { /* bỏ qua */ }
  shown = true;
  next(qs);
}, err); };

// ---- Chỉ tải phần thay đổi. Mọi lần ghi đều kèm "u" = giờ máy chủ (fsw.js, Apps Script). Truy vấn đã tải đủ trong 24 giờ qua:
// hiện ngay dữ liệu trong máy (không tốn lượt đọc), rồi mỗi bộ sưu tập một truy vấn "u > mốc" lấy các tài liệu đổi từ lần tải đủ
// gần nhất (Firebase lưu vào máy, nên đọc lại từ máy là có bản mới). Tài liệu bị xoá thì không có "u": đếm số tài liệu trên máy chủ
// (1 lượt / 1000 tài liệu), lệch với trong máy thì tải đủ lại truy vấn đó. Quá 24 giờ thì tải đủ một lần cho chắc.
const SYNC_KEY = "gacthi.sync", DAY = 864e5, SKEW = 15 * 60e3, RECHECK = 10 * 60e3;
// Bộ sưu tập không bao giờ bị xoá tài liệu (luật chặn xoá, Apps Script không xoá): khỏi đếm. Trường hợp hiếm (đổi email GV)
// Apps Script đặt config/main.syncAt => mọi máy tải đủ lại một lần.
const NO_DEL = new Set(["rade", "radePub", "pcgd", "pcgdFb", "pcgdShare", "pcgdNote", "ctdt", "dots"]);
let sync = { email: "", q: {} };
try { const x = JSON.parse(localStorage.getItem(SYNC_KEY) || "null"); if (x && x.q) sync = x; } catch { /* bỏ qua */ }
const saveSync = () => store.set(SYNC_KEY, JSON.stringify(sync));
/** Khoá của truy vấn (bộ sưu tập + điều kiện lọc); null = không dùng được cách này (tài liệu đơn, có limit / orderBy). */
const qKey = (q) => {
  try {
    const x = q._query;
    if (q.type === "document" || !x || x.limit != null || x.collectionGroup || (x.explicitOrderBy || []).length) return null;
    const col = x.path.canonicalString();
    if (!col || col.includes("/")) return null;
    return { col, key: col + JSON.stringify((x.filters || []).map((f) => [f.field.canonicalString(), f.op, f.value])) };
  } catch { return null; }
};
const cols = {};   // bộ sưu tập -> { subs, stamp, stop, server }
// Luật Firestore chặn truy vấn "u > mốc" trên cả bộ sưu tập (vd. GV chỉ được đọc TKB của mình): nhớ 24 giờ, tải đủ như cũ
const isBad = (col) => Date.now() - (sync.bad?.[col] || 0) < DAY;
function startDelta(col) {
  const c = cols[col];
  c.stop?.(); c.server = false; c.first = true;
  c.stamp = Math.min(...[...c.subs].map((e) => e.stamp));
  c.stop = fsSnap(query(collection(db, col), where("u", ">", Timestamp.fromMillis(c.stamp))), { includeMetadataChanges: true }, (qs) => {
    if (!qs.metadata.fromCache && (c.first || qs.docChanges().length)) {   // máy chủ xác nhận (dù không có gì mới vẫn tính 1 lượt)
      addRead(col + " (mới)", c.first ? Math.max(1, qs.size) : qs.docChanges().length);
      c.first = false;
    }
    if (qs.docChanges().length) c.subs.forEach(redeliver);
    if (!qs.metadata.fromCache && !c.server) { c.server = true; c.subs.forEach((e) => e.checked || checkCount(e)); }
  }, () => { (sync.bad ||= {})[col] = Date.now(); saveSync(); c.stop = null; [...c.subs].forEach(toFull); });
}
const redeliver = (e) => getDocsFromCache(e.q).then((qs) => { if (e.live && !e.full) e.next(qs); }).catch(() => {});
function checkCount(e) {
  e.checked = Date.now();
  if (NO_DEL.has(e.col)) return;
  Promise.all([getCountFromServer(e.q), getDocsFromCache(e.q)]).then(([n, loc]) => {
    addRead(e.col + " (đếm)", 1);
    if (n.data().count !== loc.size) toFull(e);
  }).catch(() => toFull(e));
}
function leave(e) {
  const c = cols[e.col]; if (!c) return;
  c.subs.delete(e);
  if (!c.subs.size) { c.stop?.(); delete cols[e.col]; }
}
function toFull(e) {
  if (e.full || !e.live) return;
  leave(e);
  e.full = fullSnap(e.q, e.next, e.err, e.mark);
}
function onSnapshot(q, next, err) {
  const k = qKey(q);
  if (!k) return fullSnap(q, next, err);
  const mark = () => { sync.q[k.key] = Date.now(); saveSync(); };   // tải đủ xong: ghi mốc
  const at = sync.q[k.key];
  const e = { q, next, err, mark, col: k.col, live: true, full: null, checked: 0, stamp: (at || 0) - SKEW };
  if (!at || Date.now() - at > DAY || isBad(k.col)) e.full = fullSnap(q, next, err, mark);
  else {
    getDocsFromCache(q).then((qs) => { if (qs.empty) toFull(e); else if (e.live && !e.full) next(qs); }).catch(() => toFull(e));   // trong máy trống (bị xoá / chưa có): tải đủ
    const c = (cols[k.col] ||= { subs: new Set() });
    c.subs.add(e);
    if (!c.stop || e.stamp < c.stamp) startDelta(k.col);
    else if (c.server) checkCount(e);
  }
  return () => { e.live = false; e.full?.(); leave(e); };
}
// Quay lại tab sau ít nhất 10 phút: đếm lại để bắt tài liệu người khác vừa xoá (vd. huỷ đăng ký coi thi)
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  Object.values(cols).forEach((c) => c.server && c.subs.forEach((e) => Date.now() - e.checked > RECHECK && checkCount(e)));
});
window.gacthiReads = () => { const t = Object.entries(READS).sort((a, b) => b[1] - a[1]); console.table(Object.fromEntries(t)); return t.reduce((n, [, v]) => n + v, 0); };
// ---- Phiên làm việc tối đa 90 phút kể từ lúc đăng nhập: hết giờ thì bắt đăng nhập lại. Dữ liệu Firestore trong máy chỉ xoá khi
// bấm Thoát hoặc khi tài khoản khác đăng nhập trên máy này; hết giờ thì giữ lại để lần sau chỉ tải phần thay đổi.
const SESSION_MS = 90 * 60 * 1000, LOGIN_AT = "gacthi.loginAt", KEEP = new Set([EMAIL_KEY, "gacthi.geminiKey"]);
const loginAge = () => Date.now() - Number(store.get(LOGIN_AT) || 0);
async function wipeLocal(keep) {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith("gacthi.") && !KEEP.has(k) && !(keep && k === SYNC_KEY)) localStorage.removeItem(k); } catch { /* bỏ qua */ }
  try { sessionStorage.clear(); } catch { /* bỏ qua */ }
  try { if (window.caches) for (const k of await caches.keys()) await caches.delete(k); } catch { /* bỏ qua */ }
}
async function expireSession(msg, keep) {
  await wipeLocal(keep);
  try { await signOut(auth); } catch { /* bỏ qua */ }
  if (!keep) try { await terminate(db); await clearIndexedDbPersistence(db); } catch { /* bỏ qua */ }   // Thoát: xoá dữ liệu Firestore lưu trong máy (máy dùng chung)
  try { if (msg) sessionStorage.setItem("gacthi.msg", msg); } catch { /* bỏ qua */ }
  location.reload();                                                                      // db đã đóng: tải lại trang để đăng nhập lại
}
try { const m = sessionStorage.getItem("gacthi.msg"); if (m) { sessionStorage.removeItem("gacthi.msg"); $("loginErr").textContent = m; } } catch { /* bỏ qua */ }
const EXPIRED_MSG = "Phiên làm việc đã hết (90 phút). Hãy đăng nhập lại.";
setInterval(() => { if (auth.currentUser && loginAge() > SESSION_MS) expireSession(EXPIRED_MSG, true); }, 30000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && auth.currentUser && loginAge() > SESSION_MS) expireSession(EXPIRED_MSG, true); });

const authMsg = (code) => ({
  "auth/invalid-credential": "Email hoặc mật khẩu chưa đúng.",
  "auth/wrong-password": "Email hoặc mật khẩu chưa đúng.",
  "auth/user-not-found": "Email hoặc mật khẩu chưa đúng.",
  "auth/invalid-email": "Email không hợp lệ.",
  "auth/too-many-requests": "Nhập sai nhiều lần. Hãy chờ vài phút rồi thử lại.",
  "auth/network-request-failed": "Mất kết nối mạng. Hãy thử lại.",
  "auth/weak-password": "Mật khẩu mới quá ngắn (tối thiểu 6 ký tự).",
  "auth/operation-not-allowed": "Đăng nhập bằng email/mật khẩu chưa được bật trong Firebase. Hãy báo quản trị viên (Authentication → Sign-in method → Email/Password).",
  "auth/requires-recent-login": "Hãy đăng xuất, đăng nhập lại rồi đổi mật khẩu.",
  "auth/unauthorized-domain": `Tên miền "${location.hostname}" chưa được cho phép. Quản trị viên vào Firebase → Authentication → Settings → Authorized domains, thêm đúng "${location.hostname}".`,
}[code] || "Có lỗi xảy ra, hãy thử lại. (" + code + ")");

function show(id) {
  for (const x of ["login", "denied", "loading"]) $(x).hidden = x !== id;
  $("authWrap").hidden = id === "app";   // "loading" là lớp phủ toàn màn hình, nằm trên màn đăng nhập
  $("app").hidden = id !== "app";
}
// biểu tượng cố định
$("heroIc").innerHTML = LOGO; $("icMail").innerHTML = IC.mail; $("icLock").innerHTML = IC.lock; $("btnEye").innerHTML = IC.eye; $("icChev").innerHTML = IC.chevron;

$("email").value = store.get(EMAIL_KEY);                // ô email nhớ email lần trước
$("btnEye").onclick = () => { const p = $("pw"); p.type = p.type === "password" ? "text" : "password"; $("btnEye").setAttribute("aria-label", p.type === "password" ? "Hiện mật khẩu" : "Ẩn mật khẩu"); };

$("loginForm").onsubmit = async (e) => {
  e.preventDefault();
  const email = $("email").value.trim().toLowerCase(), pw = $("pw").value;
  $("loginErr").textContent = ""; $("loginInfo").textContent = "";
  try {
    store.set(LOGIN_AT, String(Date.now()));
    $("loading").hidden = false;                       // lớp phủ ngay khi bấm Đăng nhập
    await signInWithEmailAndPassword(auth, email, pw);
    if ($("remember").checked) store.set(EMAIL_KEY, email); else store.del(EMAIL_KEY);
    $("pw").value = "";
  } catch (err) { $("loading").hidden = true; store.del(LOGIN_AT); $("loginErr").textContent = authMsg(err.code); }
};

// Nút ? ở màn đăng nhập: mở sổ tay hướng dẫn (huong-dan/) trong lớp phủ, ✕ hoặc Esc để đóng
const helpClose = () => { $("helpOv").hidden = true; document.removeEventListener("keydown", helpEsc); $("btnHelp").focus(); };
const helpEsc = (e) => { if (e.key === "Escape") helpClose(); };
$("btnHelp").onclick = () => {
  if (!$("helpFrame").src) $("helpFrame").src = "huong-dan/index.html";
  $("helpOv").hidden = false; document.addEventListener("keydown", helpEsc); $("btnHelpX").focus();
};
$("btnHelpX").onclick = helpClose;
$("btnGoogle").onclick = async () => {
  $("loginErr").textContent = ""; $("loginInfo").textContent = "";
  store.set(LOGIN_AT, String(Date.now()));
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (err) {
    store.del(LOGIN_AT);
    if (!["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(err.code))
      $("loginErr").textContent = err.code === "auth/popup-blocked" ? "Trình duyệt chặn cửa sổ đăng nhập Google. Hãy cho phép cửa sổ bật lên rồi thử lại." : authMsg(err.code);
  }
};

/** Quên mật khẩu: Apps Script đặt mật khẩu mới rồi gửi mail từ tài khoản của khoa (không lộ email nào có trong danh sách). */
$("btnForgot").onclick = async () => {
  const email = $("email").value.trim().toLowerCase();
  $("loginErr").textContent = ""; $("loginInfo").textContent = "";
  if (!email) { $("loginErr").textContent = "Nhập email của bạn trước, rồi bấm 'Quên mật khẩu?'."; return; }
  $("btnForgot").disabled = true;
  try {
    if (resetUrl) {
      const res = await fetch(resetUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action: "reset", email }) });
      const j = await res.json();
      if (!j.ok) throw new Error(j.error || "fail");
    } else await sendPasswordResetEmail(auth, email);
    $("loginInfo").textContent = "Nếu email có trong danh sách giảng viên, mật khẩu mới đã được gửi tới email đó (xem cả mục Thư rác/Spam). Hãy đăng nhập bằng mật khẩu mới rồi đổi ở Cài đặt.";
  } catch { $("loginErr").textContent = "Chưa gửi được mật khẩu mới. Hãy thử lại sau ít phút hoặc báo thư ký khoa."; }
  finally { $("btnForgot").disabled = false; }
};

$("btnOut").onclick = $("btnOut2").onclick = $("btnOutSet").onclick = () => { $("userMenu").hidden = true; expireSession(); };

// =====================================================================  Điều hướng
const MG_LIST = ["mg:stats", "mg:pcgd", "mg:tkb", "mg:team", "mg:changes", "mg:rade", "mg:add", "mg:slots", "mg:news"];   // thứ tự trong vùng quản lý
const ROUTES = {
  "mg:home": { label: "Tổng quan tổ", short: "Tổng quan", title: "Tổng quan tổ", icon: "overview" },
  "ad:home": { label: "Tổng quan khoa", short: "Tổng quan", title: "Tổng quan khoa", icon: "overview" },
  "me:overview": { label: "Tổng quan", short: "Tổng quan", title: "Tổng quan", icon: "home" },
  "me:ctdt": { label: "Chương trình đào tạo", short: "CTĐT", title: "Chương trình đào tạo", icon: "book" },
  "me:register": { label: "Đăng ký coi thi", short: "Đăng ký", title: "Đăng ký coi thi", icon: "calendarCheck" },
  "me:mine": { label: "Thống kê coi thi", short: "Coi thi", title: "Thống kê coi thi", icon: "listCheck" },
  "me:history": { label: "Lịch sử coi thi", short: "Lịch sử", title: "Lịch sử coi thi", icon: "history" },
  "me:changes": { label: "Đổi giờ giảng", short: "Giờ giảng", title: "Ghi nhận thay đổi giờ giảng", icon: "building" },
  "mg:stats": { label: "Thống kê giảng viên", short: "Thống kê", title: "Thống kê giảng viên", icon: "users" },
  "mg:add": { label: "Tạo ca thi mới", short: "Tạo ca", title: "Tạo ca thi mới", icon: "calendarPlus" },
  "mg:slots": { label: "Danh sách ca thi", short: "Danh sách", title: "Danh sách ca thi", icon: "list" },
  "mg:tkb": { label: "Tạo TKB cho tổ", short: "Tạo TKB", title: "Tạo thời khoá biểu", icon: "calendarPlus" },
  "mg:team": { label: "Lịch dạy của tổ", short: "Lịch dạy", title: "Lịch dạy của tổ", icon: "calendar" },
  "me:tkb": { label: "Lịch làm việc", short: "Lịch", title: "Lịch làm việc", icon: "calendar" },
  "mg:changes": { label: "Theo dõi đổi lịch dạy", short: "Đổi lịch", title: "Theo dõi đổi lịch dạy", icon: "repeat" },
  "mg:pcgd": { label: "Phân công giảng dạy", short: "Phân công", title: "Phân công giảng dạy", icon: "book" },
  "me:pcgd": { label: "Phân công giảng dạy", short: "Phân công", title: "Phân công giảng dạy", icon: "book" },
  "mg:rade": { label: "Ra đề & chấm thi", short: "Ra đề", title: "Phân công ra đề & chấm thi", icon: "pencil" },
  "me:rade": { label: "Ra đề & chấm thi", short: "Ra đề", title: "Ra đề & chấm thi", icon: "pencil" },
  "mg:news": { label: "Hoạt động", short: "Hoạt động", title: "Hoạt động đăng ký", icon: "history" },
  "settings": { label: "Cài đặt", short: "Cài đặt", title: "Cài đặt", icon: "settings" },
};
const defaultRoute = () => (S.me.pwTemp ? "settings" : isFaculty() ? "ad:home" : isManager() ? "mg:home" : "me:overview");   // còn dùng mật khẩu do Khoa cấp → mở Cài đặt trước

function go(route) {
  S.route = route;
  $("userMenu").hidden = true;
  render();
  window.scrollTo({ top: 0 });
}
// điện thoại: menu ☰ trượt từ trái
const navOpen = (v) => document.body.classList.toggle("nav-open", v);
document.addEventListener("click", (e) => {
  if (e.target.closest("#menuBtn")) { navOpen(true); return; }
  if (e.target.closest("#sideBg") || e.target.closest("#awNav [data-nav], #awNav [data-logout]")) navOpen(false);
  if (e.target.closest("[data-logout]")) { expireSession(); return; }
  const g = e.target.closest("[data-go]");
  if (g) { if (g.dataset.scope) S.scope = g.dataset.scope; go(g.dataset.go); return; }
  const n = e.target.closest("[data-nav]");
  if (n) { if (n.dataset.scope) S.scope = n.dataset.scope; go(n.dataset.nav); return; }
  if (!e.target.closest("#userBtn,#userMenu")) $("userMenu").hidden = true;
});
// Thanh cuộn chỉ hiện trong lúc cuộn rồi tự ẩn
document.addEventListener("scroll", (e) => {
  const el = e.target === document ? document.documentElement : e.target;
  if (!el.classList) return;
  el.classList.add("scrolling"); clearTimeout(el._st); el._st = setTimeout(() => el.classList.remove("scrolling"), 800);
}, true);
$("userBtn").onclick = () => { $("userMenu").hidden = !$("userMenu").hidden; };
$("btnPwNow").onclick = () => go("settings");
$("btnSetClose").onclick = () => go(isFaculty() ? "ad:home" : isManager() ? "mg:stats" : "me:overview");

const initials = (n) => String(n || "?").trim().split(/\s+/).slice(-2).map((w) => w[0] || "").join("").toUpperCase();

function navHtml() {
  const on = (k, sc) => S.route === k && (!sc || !dualRole() || (sc === "all") === (S.scope === "all"));   // quản trị kiêm tổ trưởng: cùng trang, khác vùng
  const item = (k, cls = "", sc = "") => `<button class="nav-item ${cls} ${on(k, sc) ? "active" : k === "me:mine" && S.route === "me:history" ? "also" : ""}" ${sc ? `data-scope="${sc}" ` : ""}data-nav="${k}" ${on(k, sc) ? 'aria-current="page"' : ""}>${icon(ROUTES[k].icon)}<span>${esc(ROUTES[k].short)}</span></button>`;
  const full = (k, cls = "", sc = "") => item(k, cls, sc).replace(`<span>${esc(ROUTES[k].short)}</span>`, `<span>${esc(ROUTES[k].label)}</span>`);
  // Chia vùng rõ ràng: vùng quản lý (cả 3 tổ hoặc tổ mình) → vùng cá nhân → cài đặt
  // Quản trị kiêm tổ trưởng ("x,tt1"): 3 vùng — Quản trị khoa (số liệu cả 3 tổ) · Quản lý tổ (chỉ GV tổ mình) · Cá nhân.
  // Quản trị riêng (trưởng khoa): Quản trị khoa · Cá nhân. Thư ký: Quản lý cả 3 tổ. Tổ trưởng: Quản lý tổ.
  // Quản trị / thư ký khoa: vùng "Quản trị khoa" (cả 3 tổ); kiêm tổ trưởng thì thêm vùng "Quản lý Tổ"; ai cũng có vùng "Cá nhân".
  // Trong mỗi vùng: phần dạy (thống kê, TKB, lịch dạy, đổi lịch) trước, phần thi (ra đề, ca thi, hoạt động) sau.
  const sub = (t) => `<div class="nav-lbl">${esc(t)}</div>`;
  const ALL_LBL = { "mg:tkb": "Tạo TKB", "mg:team": "Lịch dạy cả khoa" };   // vùng cả khoa
  const mg = (keys, sc, khoa) => keys.map((k) => { const h1 = full(k, "nav-in", sc); return khoa && ALL_LBL[k] ? h1.replace(`<span>${esc(ROUTES[k].label)}</span>`, `<span>${esc(ALL_LBL[k])}</span>`) : h1; }).join("");
  const personal = full("me:overview", "nav-in") + full("me:ctdt", "nav-in") + (S.me.to ? sub("Giảng dạy") + full("me:pcgd", "nav-in") + full("me:tkb", "nav-in") : "") + full("me:changes", "nav-in")
    + sub("Coi thi") + (S.me.to ? full("me:register", "nav-in") : "") + (S.me.to || isFaculty() ? full("me:mine", "nav-in") + full("me:history", "nav-in") : "") + full("me:rade", "nav-in");   // thư ký không thuộc tổ: không tự đăng ký, chỉ xem ca quản trị ghi cho mình
  // Mỗi vùng là một nhóm thu gọn; nhóm đang xem tự mở
  const areas = [];
  if (isFaculty()) areas.push(["khoa", "Quản trị khoa", "overview", full("ad:home", "nav-in") + mg(MG_LIST, dualRole() ? "all" : "", true)]);
  if (dualRole() || (isManager() && !isFaculty())) areas.push(["to", "Quản trị tổ", "users", mg(["mg:home", ...MG_LIST], dualRole() ? "to" : "")]);
  const foot = `<div class="nav-foot">${full("settings")}<button class="nav-item" data-logout>${icon("logout")}<span>Thoát</span></button></div>`;
  if (!areas.length) return personal + foot;
  areas.push(["me", "Cá nhân", "home", personal]);
  const cur = curArea();
  if (cur !== lastArea) { navOpenSet.clear(); navOpenSet.add(cur); lastArea = cur; }   // chuyển vùng: chỉ mở vùng đang xem, thu gọn các vùng khác
  return areas.map(([k, t, ic, body]) => `<details class="nav-area" data-area="${k}" ${navOpenSet.has(k) ? "open" : ""}><summary>${icon(ic)}<span>${esc(t)}</span>${icon("chevron")}</summary><div class="nav-body">${body}</div></details>`).join("") + foot;
}
const navOpenSet = new Set();
let lastArea = "";
/** Vùng của trang đang xem: khoa / tổ / cá nhân. */
function curArea() {
  if (S.route === "ad:home") return "khoa";
  if (S.route.startsWith("mg:")) return dualRole() ? (S.scope === "all" ? "khoa" : "to") : isFaculty() ? "khoa" : "to";
  return S.route === "settings" ? "" : "me";
}
document.addEventListener("toggle", (e) => {
  const a = e.target.dataset?.area; if (!a) return;
  if (e.target.open) navOpenSet.add(a); else navOpenSet.delete(a);
}, true);


function render() {
  if (!S.me || !S.cfg || $("app").hidden) return;
  const mgr = isManager();
  if (!ROUTES[S.route] || (S.route.startsWith("mg:") && !mgr) || (S.route === "ad:home" && !isFaculty())) S.route = defaultRoute();
  if (!S.me.to && ["me:register", "me:pcgd", ...(isFaculty() ? [] : ["me:mine", "me:history"])].includes(S.route)) S.route = defaultRoute();
  const r = ROUTES[S.route];

  $("awNav").innerHTML = navHtml();
  // Giảng viên (không quản lý): ít mục nên trên điện thoại dùng thanh nút dưới đáy, không cần menu ☰
  const gvTabs = !mgr;
  document.body.classList.toggle("gv-tabs", gvTabs);
  $("tabbar").hidden = !gvTabs;
  if (gvTabs) $("tabbar").innerHTML = ["me:overview", ...(S.me.to ? ["me:pcgd", "me:tkb"] : []), "me:changes", ...(S.me.to ? ["me:register", "me:mine"] : []), "me:rade"]
    .map((k) => { const on = S.route === k || (k === "me:mine" && S.route === "me:history"); return `<button class="${on ? "on" : ""}" data-nav="${k}" ${on ? 'aria-current="page"' : ""}>${icon(ROUTES[k].icon)}<span>${esc(ROUTES[k].short)}</span></button>`; }).join("");
  const area = curArea();
  $("awCrumb").textContent = S.route === "settings" ? "Cài đặt" : area === "khoa" ? "Quản trị khoa" : area === "to" ? "Quản trị tổ" : "Không gian giảng viên";
  initSearch();   // mọi GV đều tra cứu được
  $("awPageTitle").textContent = S.route === "mg:team" && allScope() ? "Lịch dạy cả khoa" : r.title;
  const chip = area === "khoa" ? "Cả 3 tổ" : area === "to" ? `Tổ ${TO_LABEL[manageTos()[0]] || ""}` : "";
  $("awSub").textContent = chip; $("awSubWrap").hidden = !chip;
  const ov = S.route === "me:overview";
  $("awDate").hidden = !ov; if (ov) $("awDate").textContent = new Date().toLocaleDateString("vi-VN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const pc = S.route === "mg:pcgd" || S.route === "me:pcgd";
  // Nút đăng ký theo trạng thái thật của các đợt: đang mở → nút chính; sắp mở / không có đợt → nút phụ
  const regOpen = S.dots.some(isRegOpen), regSoon = !regOpen && S.dots.some((d) => statusOf(d) === "MO" && notOpenYet(d));
  $("pageActs").innerHTML = ov && S.me.to ? `<button class="${regOpen ? "primary" : ""}" data-nav="me:register">${icon("calendarCheck")} ${regOpen ? "Đăng ký coi thi" : regSoon ? "Xem đợt sắp mở" : "Xem các đợt thi"}</button>`
    : S.route === "me:tkb" ? `${canHop() ? `<button class="primary" id="hopNew">${icon("users")} Tạo lịch họp</button>` : ""}<button id="calIcs">${icon("download")} Tải lịch (.ics)</button>` : S.route === "mg:rade" || S.route === "me:rade" ? radeActs() : pc ? pcgdActs() : "";
  const rd = S.route === "mg:rade" || S.route === "me:rade";
  $("awDate").hidden = !(ov || rd || pc || S.route === "me:tkb"); if (pc) $("awDate").textContent = pcgdSubtitle(); if (S.route === "me:tkb") $("awDate").textContent = "Lịch cá nhân"; if (rd) $("awDate").textContent = radeSubtitle();
  if ($("awHk") && $("awHk").value !== String(S.hk || 0)) $("awHk").value = String(S.hk || 0);
  $("awHk")?.classList.toggle("on", !!S.hk);   // đang lọc: tô màu để không quên
  $("awYearBadge").innerHTML = S.cfg.namHoc ? icon("calendar") + `<span>Năm học ${esc(S.cfg.namHoc)}</span>` : "";
  $("awAvatar").textContent = initials(S.me.name);
  $("awUserName").textContent = $("awUserName2").textContent = S.me.name || S.me.email;
  $("awUserRole").textContent = $("awUserRole2").textContent = roleLabel();
  $("pwBanner").hidden = !S.me.pwTemp || S.route === "settings";
  $("settings").hidden = S.route !== "settings";
  $("yearEndPanel").hidden = !(S.route === "settings" && S.me.admin);
  $("page").hidden = S.route === "settings";
  if (S.route === "settings") {
    $("yearEndCurrent").textContent = S.cfg.namHoc || "";
    return;
  }

  const page = $("page");
  if ((S.route === "me:changes" && changesBusy()) || (S.route === "mg:tkb" && tkbBusy()) || (S.route === "ad:home" && adminBusy()) || ((S.route === "mg:rade" || S.route === "me:rade") && radeBusy()) || (S.route === "mg:changes" && trackBusy()) || ((pc || S.route === "me:ctdt") && pcgdBusy())) return;   // đang gõ form: không vẽ lại
  if (S.route === "mg:add") {                       // trang có ô nhập: không vẽ lại cả trang khi dữ liệu realtime đổi
    if (!$("addForm") || (!$("addDot") && S.dots.some((d) => ["SOAN", "MO"].includes(statusOf(d))))) page.innerHTML = addHtml();
    refreshAddPeriods();
    return;
  }
  if (S.route === "mg:slots") {
    if (!$("slotsPage")) page.innerHTML = slotsHtml();
    refreshAddList();
    return;
  }
  if (["me:ctdt", "me:pcgd", "mg:pcgd", "me:rade", "mg:rade"].includes(S.route)) S.loadCtdt?.();
  if ((S.route === "me:rade" || S.route === "mg:rade") && !S.radeAllOn) { S.loadAllRade(); S.loadAllSlots(); }   // bảng toàn khoa + ngày thi theo lịch
  if (S.route === "mg:news" && !S.newsOn) {        // Hoạt động: chỉ tải khi mở trang này lần đầu (đỡ 300 lượt đọc mỗi lần đăng nhập)
    S.newsOn = true;
    S.unsub.push(onSnapshot(query(collection(db, "news"), orderBy("at", "desc"), limit(300)), (qs) => { S.news = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }));
  }
  const scroll = [...page.querySelectorAll(".tbl-wrap")].map((w) => [w.scrollLeft, w.scrollTop]);
  page.innerHTML = { "me:overview": overviewHtml, "me:mine": () => mineHtml("upcoming"), "me:history": () => mineHtml("past"), "me:register": registerHtml, "mg:stats": statsHtml, "mg:news": newsHtml, "me:changes": changesHtml, "mg:tkb": tkbHtml, "ad:home": adminHtml, "mg:rade": radeHtml, "me:rade": radeMineHtml, "mg:pcgd": pcgdHtml, "me:pcgd": pcgdHtml, "me:ctdt": ctdtPageHtml, "me:tkb": myTkbHtml, "mg:team": teamTkbHtml, "mg:home": teamHomeHtml, "mg:changes": trackHtml }[S.route]();
  page.querySelectorAll(".tbl-wrap").forEach((w, i) => { if (scroll[i] && w.id !== "pvwrap") { w.scrollLeft = scroll[i][0]; w.scrollTop = scroll[i][1]; } });
}
S.render = render;

$("pageActs").onclick = (e) => radeClick(e) || pcgdClick(e) || myTkbClick(e);
$("page").onclick = (e) => { const hp = e.target.closest(".ov-row[data-hop]"); if (hp) { hopDetail(hp.dataset.hop); return; } if (pcgdClick(e) || changesClick(e) || tkbClick(e) || adminClick(e) || radeClick(e) || myTkbClick(e)) return; if (manageClick(e)) return; meClick(e, { store }); };
// Ô số: lăn chuột khi đang gõ không làm số chạy (bỏ focus để trang cuộn bình thường)
document.addEventListener("wheel", (e) => { if (e.target === document.activeElement && e.target.matches?.("input[type=number]")) e.target.blur(); }, { passive: true });
// Bảng phân công (tổng kết + chi tiết từng GV): Tab đi dọc theo cột, hết cột thì sang đầu cột kế bên; Shift+Tab đi ngược
document.addEventListener("keydown", (e) => {
  if (e.key !== "Tab" || !e.target.matches?.(".pc-sum .pc-cell, table.xl .xl-in, table.xl .xl-dt")) return;
  const tb = e.target.closest("table"), pos = (x) => { const r = x.getBoundingClientRect(); return [Math.round(r.left / 8), r.top]; };
  const order = [...tb.querySelectorAll(".pc-cell, .xl-in, .xl-dt")].filter((x) => x.offsetParent).map((x) => [x, ...pos(x)]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map((a) => a[0]);
  const nx = order[order.indexOf(e.target) + (e.shiftKey ? -1 : 1)];
  if (nx) { e.preventDefault(); nx.focus(); nx.select?.(); }
});
$("awHk").onchange = (e) => setHk(e.target.value);
$("page").onchange = (e) => { if (pcgdChange(e) || teamTkbChange(e) || changesChange(e) || tkbChange(e) || adminChange(e) || radeChange(e)) return; if (manageChange(e)) return; meChange(e); };
$("page").oninput = (e) => { trackInput(e); pcgdInput(e); };
$("btnEndYear").onclick = () => endYearFromSettings();

// =====================================================================  Cài đặt: đổi mật khẩu
$("pwForm").onsubmit = async (e) => {
  e.preventDefault();
  const cur = $("curPw").value, n1 = $("newPw").value, n2 = $("newPw2").value;
  $("pwErr").textContent = "";
  if (n1 !== n2) { $("pwErr").textContent = "Hai ô mật khẩu mới chưa giống nhau."; return; }
  if (n1 === cur) { $("pwErr").textContent = "Mật khẩu mới phải khác mật khẩu hiện tại."; return; }
  try {
    await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, cur));
    await updatePassword(auth.currentUser, n1);
    S.me.pwTemp = false;
    updateDoc(doc(db, "teachers", S.me.email), { pwTemp: false }).catch(() => {});   // tắt nhắc đổi mật khẩu
    $("pwForm").reset(); go(isFaculty() ? "ad:home" : isManager() ? "mg:stats" : "me:overview");
    toast("Đã đổi mật khẩu.");
  } catch (err) { $("pwErr").textContent = err.code === "auth/invalid-credential" || err.code === "auth/wrong-password" ? "Mật khẩu hiện tại chưa đúng." : authMsg(err.code); }
};

// =====================================================================  Nạp dữ liệu
onAuthStateChanged(auth, async (u) => {
  S.unsub.forEach((f) => f()); S.unsub = [];
  Object.values(S.unsubDots).forEach((f) => f()); S.unsubDots = {}; S.allRegs = false; S.allSlots = false; S.regsErr = false;
  S.mySlots = {}; mySlotSeen.clear(); S.vdSlots = []; S.vdOn = false; S.ctdt = null; S.ctdtOn = false; S.radeAllOn = false; S.rade = []; S.radeMine = [];
  Object.assign(S, { teachersLoaded: false, dotsLoaded: false, user: u, me: null, dots: [], slotsBy: {}, regsBy: {}, roster: [], myYear: [], teachersAll: [], openGv: null, pick: null, news: null, newsOn: false });
  if (!u) return show("login");
  if (loginAge() > SESSION_MS) { await expireSession(EXPIRED_MSG, true); return; }   // phiên cũ (hoặc chưa có mốc đăng nhập) => bắt đăng nhập lại
  show("loading");
  const email = u.email.toLowerCase();
  if (sync.email !== email) {                              // máy này vừa dùng tài khoản khác: xoá dữ liệu của người trước rồi tải lại trang
    const had = !!sync.email;
    sync = { email, q: {} }; saveSync();
    if (had) { try { await terminate(db); await clearIndexedDbPersistence(db); } catch { /* bỏ qua */ } location.reload(); return; }
  }
  let t, c;
  try {
    t = await getDoc(doc(db, "teachers", email));        // phải đọc hồ sơ trước: không có hồ sơ thì luật Firestore chặn đọc config
    if (!t.exists()) { $("deniedEmail").textContent = email; return show("denied"); }
    c = await getDoc(doc(db, "config", "main"));
  } catch (err) {                                          // không để vòng "Đang tải" quay mãi
    await signOut(auth).catch(() => {});
    show("login");
    $("loginErr").textContent = err.code === "permission-denied"
      ? `Tài khoản ${email} chưa được cấp quyền đọc dữ liệu. Báo quản trị viên kiểm tra tab GiaoVien rồi chạy "Đồng bộ lên Firebase".`
      : "Không tải được dữ liệu. Kiểm tra mạng rồi đăng nhập lại. (" + (err.code || err.message) + ")";
    return;
  }
  S.me = { email, ...t.data() };
  S.cfg = c.exists() ? c.data() : { minCa: 20 };
  if (Number(S.cfg.syncAt) > (sync.reset || 0)) { sync.q = {}; sync.reset = Number(S.cfg.syncAt); saveSync(); }   // Apps Script yêu cầu tải đủ lại
  // Ghi một lượt truy cập (quản trị / thư ký khoa xem ở trang Hoạt động); lỗi thì bỏ qua, không chặn app
  const n0 = new Date(), dayIso = `${n0.getFullYear()}-${String(n0.getMonth() + 1).padStart(2, "0")}-${String(n0.getDate()).padStart(2, "0")}`;
  addDoc(collection(db, "logins"), { email, name: S.me.name || "", day: dayIso, at: serverTimestamp() }).catch(() => {});

  const sortRoster = (list) => [...list].sort((a, b) => byTen(a.name, b.name));   // xếp theo tên (chữ cuối); xuất Excel vẫn theo thứ tự trong sheet (order)
  S.unsub.push(onSnapshot(doc(db, "config", "main"), (d) => {
    const next = d.data() || S.cfg;
    if (next.namHoc && S.cfg.namHoc && next.namHoc !== S.cfg.namHoc && !S.yearClosed) return location.reload();   // listener đợt/ca đang lọc theo năm cũ
    S.cfg = next;
    if (Array.isArray(next.roster)) S.roster = sortRoster(next.roster);
    S.render();
  }));
  // Tên + tổ của mọi GV (để vẽ các hàng của bảng). Apps Script mới ghi cả danh sách vào config/main (1 lượt đọc);
  // cấu hình cũ chưa có thì đọc bộ sưu tập roster như trước.
  if (Array.isArray(S.cfg.roster)) S.roster = sortRoster(S.cfg.roster);
  else S.unsub.push(onSnapshot(collection(db, "roster"), (qs) => {
    if (Array.isArray(S.cfg.roster)) return;
    S.roster = sortRoster(qs.docs.map((d) => ({ email: d.id, ...d.data() })));
    S.render();
  }));
  // Quản trị (x) thấy mọi GV; tổ trưởng chỉ thấy GV tổ mình. Luật Firestore cũng ép đúng như vậy.
  S.teachersLoaded = !isManager();
  S.allRegs = isManager(); S.allSlots = isManager();
  if (isManager()) {
    const q = isFaculty() ? collection(db, "teachers") : query(collection(db, "teachers"), where("to", "==", S.me.leadTo));
    S.unsub.push(onSnapshot(q, (qs) => { S.teachersAll = qs.docs.map((d) => ({ email: d.id, ...d.data() })); S.teachersLoaded = true; S.render(); }));
  }
  // Các đợt thi của năm học hiện tại; mỗi đợt có listener riêng cho ca thi và đăng ký
  S.unsub.push(onSnapshot(query(collection(db, "dots"), where("namHoc", "==", S.cfg.namHoc || "")), (qs) => {   // chỉ đợt của năm học hiện tại
    S.dotsAll = qs.docs.map((d) => ({ id: d.id, ...d.data() })).filter((d) => d.namHoc === S.cfg.namHoc).sort((a, b) => (a.order || 0) - (b.order || 0));
    applyHk();                                                                  // S.dots = các đợt của học kỳ đang xem
    const ids = new Set(S.dotsAll.map((d) => d.id));
    for (const id of Object.keys(S.unsubDots)) if (!ids.has(id)) { S.unsubDots[id](); delete S.unsubDots[id]; delete S.slotsBy[id]; delete S.regsBy[id]; }
    for (const id of ids) { S.unsubDots[id] ||= () => dropDot(id); wantDot(id); }
    S.dotsLoaded = true;
    S.render();
  }));
  // Mọi ca của tôi trong cả năm học (mọi đợt)
  // Ghi nhận đổi giờ giảng: của tôi; thư ký / quản trị thấy cả khoa trong năm học
  S.unsub.push(onSnapshot(query(collection(db, "changes"), where("email", "==", email), where("namHoc", "==", S.cfg.namHoc || "")), (qs) => { S.changesMine = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }));
  S.unsub.push(onSnapshot(query(collection(db, "tkb"), where("email", "==", email), where("namHoc", "==", S.cfg.namHoc || "")), (qs) => { S.tkbMine = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }));
  if (isManager()) S.unsub.push(onSnapshot(query(collection(db, "tkb"), where("namHoc", "==", S.cfg.namHoc || "")), (qs) => { S.tkbRaw = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }));
  if (isManager()) S.unsub.push(onSnapshot(isFaculty() ? query(collection(db, "changes"), where("namHoc", "==", S.cfg.namHoc || ""))
    : query(collection(db, "changes"), where("namHoc", "==", S.cfg.namHoc || ""), where("to", "==", S.me.leadTo)), (qs) => { S.changesAll = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }));
  S.unsub.push(onSnapshot(query(collection(db, "regs"), where("email", "==", email), where("namHoc", "==", S.cfg.namHoc || "")), (qs) => {
    S.myYear = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
    fetchMySlots();
    S.render();
  }));
  // Công bố phân công ra đề & chấm thi (theo học kỳ, từng tổ): chưa công bố thì GV thấy "Chưa phân công"
  // Lịch họp khoa / tổ trong năm học (lọc "của tôi" ở hop.js)
  S.unsub.push(onSnapshot(query(collection(db, "hop"), where("namHoc", "==", S.cfg.namHoc || "")), (qs) => { S.hop = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }, () => { S.hop = []; }));
  S.unsub.push(onSnapshot(query(collection(db, "radePub"), where("namHoc", "==", S.cfg.namHoc || "")), (qs) => {
    S.radePub = Object.fromEntries(qs.docs.map((d) => [d.id, !!d.data().on]));
    S.render();
  }, () => { S.radePub = {}; }));
  // Ra đề & chấm thi: "của tôi" = môn mình ra đề / chấm. Quản lý tải cả khoa ngay; giảng viên chỉ tải phần của mình
  // (7 truy vấn nhỏ theo từng vai trò), bảng toàn khoa chỉ tải khi mở trang Ra đề hoặc tìm kiếm.
  const isMine = (r) => r.raDe === email || (r.raDes || []).includes(email) || r.gk1 === email || r.gk2 === email || (r.gks || []).includes(email) || (r.gk1s || []).includes(email) || (r.gk2s || []).includes(email);
  S.loadAllRade = () => {
    if (S.radeAllOn) return; S.radeAllOn = true;
    S.unsub.push(onSnapshot(query(collection(db, "rade"), where("namHoc", "==", S.cfg.namHoc || "")), (qs) => {
      S.rade = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
      S.radeMine = S.rade.filter(isMine);
      S.render();
    }));
  };
  if (isManager()) S.loadAllRade();
  else {
    const part = {};
    const merge = () => { if (S.radeAllOn) return; const m = new Map(); Object.values(part).flat().forEach((r) => m.set(r.id, r)); S.radeMine = [...m.values()].filter((r) => r.namHoc === S.cfg.namHoc && isMine(r)); S.render(); };
    [["raDe", "=="], ["gk1", "=="], ["gk2", "=="], ["raDes", "array-contains"], ["gks", "array-contains"], ["gk1s", "array-contains"], ["gk2s", "array-contains"]].forEach(([f, op]) =>
      S.unsub.push(onSnapshot(query(collection(db, "rade"), where(f, op, email)), (qs) => { part[f] = qs.docs.map((d) => ({ id: d.id, ...d.data() })); merge(); }, () => {})));
  }
  // Phân công giảng dạy: quản trị / thư ký thấy cả 3 tổ; tổ trưởng và GV chỉ thấy tổ mình (luật Firestore ép như vậy)
  const myTo = Number(S.me.leadTo || S.me.to) || 0;
  if (isFaculty() || myTo) {
    const byTo = (c) => (isFaculty() ? query(collection(db, c), where("namHoc", "==", S.cfg.namHoc || "")) : query(collection(db, c), where("namHoc", "==", S.cfg.namHoc || ""), where("to", "==", myTo)));
    S.unsub.push(onSnapshot(byTo("pcgd"), (qs) => { S.pcgd = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }, () => {}));
    S.unsub.push(onSnapshot(byTo("pcgdFb"), (qs) => { S.pcgdFb = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }, () => {}));
    // Môn tổ khác giao cho GV tổ mình (quản trị khoa đã thấy mọi bảng nên không cần)
    if (!isFaculty()) S.unsub.push(onSnapshot(query(collection(db, "pcgdShare"), where("namHoc", "==", S.cfg.namHoc || ""), where("dest", "==", myTo)), (qs) => { S.pcgdShare = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }, () => {}));
    S.unsub.push(onSnapshot(byTo("pcgdNote"), (qs) => { S.pcgdNote = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }, () => {}));
  }
  // Chương trình đào tạo: chỉ tải khi mở trang CTĐT / Phân công giảng dạy / Ra đề (Tổng quan không dùng)
  S.loadCtdt = () => {
    if (S.ctdtOn) return; S.ctdtOn = true;
    S.unsub.push(onSnapshot(collection(db, "ctdt"), (qs) => { S.ctdt = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }, () => { S.ctdt = []; S.render(); }));
  };
  if (isFaculty()) S.unsub.push(onSnapshot(collection(db, "tasks"), (qs) => { S.tasks = qs.docs.map((d) => ({ id: d.id, ...d.data() })); S.render(); }));
  S.route = defaultRoute();
  show("app");
  S.render();
});

// Đăng ký của cả khoa trong một đợt. Quản lý tải ngay (thống kê cần). Giảng viên chỉ tải khi mở trang Đăng ký coi thi,
// gõ tìm kiếm hoặc đổi ca: trang Tổng quan / Lịch chỉ cần đăng ký của chính mình (S.myYear), đỡ vài trăm lượt đọc mỗi lần mở app.
const regSubs = {}, regReady = {};
function subRegs(id) {
  if (regSubs[id]) return regReady[id];
  regReady[id] = new Promise((done) => {
    regSubs[id] = onSnapshot(query(collection(db, "regs"), where("dotId", "==", id)), (qs) => {
      S.regsBy[id] = qs.docs.map((d) => ({ id: d.id, ...d.data() }));
      done(); S.render();
    }, () => { S.regsErr = true; done(); S.render(); });
  });
  return regReady[id];
}
// Ca thi của cả khoa: quản lý tải ngay; giảng viên chỉ tải khi mở trang Đăng ký coi thi, Ra đề, hoặc tìm kiếm.
// Trang Tổng quan / Lịch / Ca của tôi chỉ cần các ca mình đã đăng ký (fetchMySlots).
const slotSubs = {}, slotReady = {};
function subSlots(id) {
  if (slotSubs[id]) return slotReady[id];
  slotReady[id] = new Promise((done) => {
    slotSubs[id] = onSnapshot(query(collection(db, "slots"), where("dotId", "==", id)), (qs) => {
      S.slotsBy[id] = qs.docs.map((d) => ({ id: d.id, ...d.data() })).filter((s) => s.active !== false);
      done(); S.render();
    }, () => { S.regsErr = true; done(); S.render(); });
  });
  return slotReady[id];
}
function wantDot(id) { if (S.allSlots) subSlots(id); if (S.allRegs) subRegs(id); }
function dropDot(id) {
  if (slotSubs[id]) { slotSubs[id](); delete slotSubs[id]; delete slotReady[id]; }
  if (regSubs[id]) { regSubs[id](); delete regSubs[id]; delete regReady[id]; }
}
S.loadAllSlots = () => { if (S.allSlots) return; S.allSlots = true; (S.dotsAll || []).forEach((d) => subSlots(d.id)); };
/** Chỉ các ca vấn đáp của năm học (vài tài liệu): đủ để Tổng quan biết môn nào thi vấn đáp mà không tải cả lịch thi. */
S.loadVdSlots = () => {
  if (S.vdOn) return; S.vdOn = true;
  getDocs(query(collection(db, "slots"), where("vanDap", "==", true), where("namHoc", "==", S.cfg.namHoc || "")))
    .then((qs) => { S.vdSlots = qs.docs.map((d) => ({ id: d.id, ...d.data() })).filter((s) => s.active !== false); S.render(); }).catch(() => { S.vdOn = false; });
};
/** Các ca mình đã đăng ký (đọc một lần theo mã ca, 30 mã/lượt): đủ cho Tổng quan, Lịch, Ca của tôi. */
const mySlotSeen = new Set();
async function fetchMySlots() {
  if (S.allSlots) return;
  const ids = [...new Set((S.myYear || []).map((r) => r.slotId))].filter((id) => id && !mySlotSeen.has(id));
  if (!ids.length) return;
  ids.forEach((id) => mySlotSeen.add(id));
  try {
    for (let i = 0; i < ids.length; i += 30) {
      const qs = await getDocs(query(collection(db, "slots"), where(documentId(), "in", ids.slice(i, i + 30))));
      qs.docs.forEach((d) => { const x = { id: d.id, ...d.data() }; if (x.active !== false) S.mySlots[d.id] = x; });
    }
  } catch { ids.forEach((id) => mySlotSeen.delete(id)); }
  S.render();
}
/** Người coi cùng một ca: dùng dữ liệu đã có, chưa có thì đọc một lần đúng ca đó. */
S.regsOfSlot = async (slotId, dotId) => S.regsBy[dotId] ? S.regsBy[dotId].filter((x) => x.slotId === slotId)
  : (await getDocs(query(collection(db, "regs"), where("slotId", "==", slotId)))).docs.map((d) => ({ id: d.id, ...d.data() }));
S.loadDot = (id) => { if (id) { subSlots(id); subRegs(id); } };   // trang Đăng ký coi thi: chỉ đợt đang xem
S.loadAllRegs = () => { S.loadAllSlots(); S.allRegs = true; return Promise.all((S.dotsAll || []).flatMap((d) => [subSlots(d.id), subRegs(d.id)])); };
