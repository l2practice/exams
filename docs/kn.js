// Khoá & ngành dự thi của một ca: chọn nhiều, nhận dạng từ chữ trong file, và "Chép / Dán" giữa các dòng (như Format Painter).
// Ca lưu: khoas = ["K13", "Hè", ...], nganhs = ["SP Toán", ...], coSo = 1..3. Mã ca (khoa, nganh) giữ như cũ để không lệch ca đã có.
import { S, esc, khoaList } from "./core.js";

export const KHOA_OPTS = () => [...khoaList().map((k) => "K" + k), "Hè", "Lớp mở thêm"];
export const NGANH_GROUPS = {
  "Sư phạm": ["GD Mầm non", "GD Tiểu học", "SP Toán", "SP Vật lý", "SP Hoá học", "SP Sinh học", "SP Ngữ văn", "SP Lịch sử", "SP Tiếng Anh", "SP KHTN"],
  "Ngoài sư phạm": ["Ngôn ngữ Anh", "QTKD", "Kế toán", "CNKT Điện, điện tử", "Kỹ thuật cơ khí"],
};
const ALL_NGANH = Object.values(NGANH_GROUPS).flat();

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/\s+/g, " ");
// Nhận dạng ngành từ chữ CÓ DẤU (không dấu thì "toàn" lẫn "toán", "cộng hòa" lẫn "hoá"). Thứ tự quan trọng: "kế toán" trước "toán".
const w = (x) => new RegExp(`(?<![\\p{L}\\d])(?:${x})(?![\\p{L}\\d])`, "gu");   // khớp nguyên từ, kể cả chữ có dấu
const ALIAS = [
  ["Kế toán", w("kế toán")], ["QTKD", w("qtkd|quản trị kinh doanh")], ["CNKT Điện, điện tử", w("điện tử|điện(?! thoại)")], ["Kỹ thuật cơ khí", w("cơ khí")],
  ["Ngôn ngữ Anh", w("nna|ngôn ngữ anh")], ["SP Tiếng Anh", w("spa|sư phạm (?:tiếng )?anh|sp (?:tiếng )?anh")],
  ["GD Mầm non", w("mầm non")], ["GD Tiểu học", w("tiểu học")], ["SP KHTN", w("khtn|khoa học tự nhiên")],
  ["SP Toán", w("toán(?: học)?")], ["SP Vật lý", w("vật lý|vật lí|(?<!quản )lý|lí")], ["SP Hoá học", w("(?:hoá|hóa)(?: học)?")], ["SP Sinh học", w("sinh học|sinh(?! viên)")],
  ["SP Ngữ văn", w("ngữ văn|văn(?! phòng| bản)")], ["SP Lịch sử", w("lịch sử|sử")],
];
export function detectKN(text) {
  let t = String(text || "").normalize("NFC").toLowerCase().replace(/\s+/g, " ");
  const plain = norm(text), khoas = [];
  for (const m of plain.matchAll(/\b(?:k|khoa)\s*(\d{2})\b/g)) { const k = "K" + m[1]; if (KHOA_OPTS().includes(k) && !khoas.includes(k)) khoas.push(k); }
  if (/hoc ky he|\bky he\b|\blop he\b|\bthi he\b/.test(plain)) khoas.push("Hè");
  if (/mo them/.test(plain)) khoas.push("Lớp mở thêm");
  const found = [];
  for (const [n, re] of ALIAS) if (re.test(t)) { re.lastIndex = 0; found.push(n); t = t.replace(re, " "); }
  return { khoas, nganhs: ALL_NGANH.filter((n) => found.includes(n)) };
}

/** Mã ca từ khoá/ngành đã chọn: đúng 1 khoá số → khoa = số; đúng 1 ngành SPA/NNA → mã đó; còn lại là ca chung (0 / CHUNG). */
export function slotKeys(khoas = [], nganhs = []) {
  const k = khoas.length === 1 && /^K\d+$/.test(khoas[0]) ? Number(khoas[0].slice(1)) : 0;
  const n = nganhs.length === 1 && nganhs[0] === "SP Tiếng Anh" ? "SPA" : nganhs.length === 1 && nganhs[0] === "Ngôn ngữ Anh" ? "NNA" : "CHUNG";
  return { khoa: k, nganh: n, khoas: [...khoas], nganhs: [...nganhs] };
}
/** Khoá / ngành hiện có của một ca (cả dữ liệu cũ: khoas là số, nganh là SPA/NNA). */
export function knOf(s) {
  const khoas = s.khoas?.length ? s.khoas.map((k) => (typeof k === "number" ? "K" + k : k)) : Number(s.khoa) ? ["K" + s.khoa] : [];
  const nganhs = s.nganhs?.length ? s.nganhs.map((n) => (n === "SPA" ? "SP Tiếng Anh" : n === "NNA" ? "Ngôn ngữ Anh" : n)) : s.nganh === "SPA" ? ["SP Tiếng Anh"] : s.nganh === "NNA" ? ["Ngôn ngữ Anh"] : [];
  return { khoas, nganhs };
}
export const knText = (kn) => `${kn.khoas.length ? kn.khoas.join(", ") : "Các khoá"} · ${kn.nganhs.length ? kn.nganhs.join(", ") : "Các ngành"}`;

/** Ô chọn khoá / ngành (mở ra khi bấm). key: mã dòng; bấm "Xong" → sự kiện data-knp-done. */
export function knPicker(key, kn) {
  const chip = (attr, v, on) => `<label class="chip"><input type="checkbox" ${attr}="${esc(v)}" ${on ? "checked" : ""}> ${esc(v)}</label>`;
  return `<details class="knp" data-knp="${esc(key)}"><summary>${esc(knText(kn))}</summary><div class="knp-pop">
    <div class="knp-h">Khoá</div><div class="chips">${KHOA_OPTS().map((k) => chip("data-pk", k, kn.khoas.includes(k))).join("")}</div>
    ${Object.entries(NGANH_GROUPS).map(([g, list]) => `<div class="knp-h">${esc(g)}</div><div class="chips">${list.map((n) => chip("data-pn", n, kn.nganhs.includes(n))).join("")}</div>`).join("")}
    <button type="button" class="primary" data-knp-done="${esc(key)}">Xong</button></div></details>`;
}
export const readPicker = (el) => {
  const box = el.closest(".knp");
  return { khoas: [...box.querySelectorAll("[data-pk]:checked")].map((x) => x.dataset.pk), nganhs: [...box.querySelectorAll("[data-pn]:checked")].map((x) => x.dataset.pn) };
};

// ---- Chép / Dán (Format Painter): giữ khoá, ngành, địa điểm của dòng đã chép
export let brush = null;
export const setBrush = (b) => { brush = b; S.brush = b; };
export const brushBar = (pasteAllAttr) => (brush ? `<div class="brushbar">🖌 Đang chép: <b>${esc(knText(brush))}${brush.coSo ? ` · Cơ sở ${brush.coSo}` : ""}</b> — bấm <b>Dán</b> ở các dòng cần giống vậy.
  ${pasteAllAttr ? `<button type="button" ${pasteAllAttr}>Dán cho tất cả dòng đã tick</button>` : ""}<button type="button" data-brush-off>Thôi chép</button></div>` : "");
export const brushBtns = (key) => `<span class="brushbtns"><button type="button" class="mini" data-brush="${esc(key)}" title="Chép khoá, ngành, địa điểm của dòng này">🖌 Chép</button>${brush ? `<button type="button" class="mini primary" data-paste="${esc(key)}">Dán</button>` : ""}</span>`;
