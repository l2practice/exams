// Xuất Excel đúng mẫu của khoa (font, màu, ô gộp, khung) bằng ExcelJS.
// 1) Bảng phân công cán bộ coi thi (mẫu "HỆ SP KÌ 1 PhanCongCoiThi"); 2) Bảng ghi nhận thay đổi giờ giảng.
const CDN = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";
let loading = null;
const loadExcelJS = () => (window.ExcelJS ? Promise.resolve(window.ExcelJS) : (loading ||= new Promise((ok, fail) => {
  const s = document.createElement("script"); s.src = CDN; s.onload = () => ok(window.ExcelJS); s.onerror = () => { loading = null; fail(new Error("cdn")); };
  document.head.appendChild(s);
})));

async function save(wb, name) {
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
const ascii = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
const thin = { style: "thin" }, BOX = { top: thin, left: thin, bottom: thin, right: thin };
const fill = (argb) => ({ type: "pattern", pattern: "solid", fgColor: { argb } });

/**
 * Bảng phân công coi thi của một đợt, giống file mẫu: mỗi cột một ca (ngày gộp ô), hàng "Khoa Ngoại ngữ" = số CBCT cần,
 * mỗi GV đã đăng ký một hàng, ô "x" ở ca họ coi thi, dòng "Cộng" và phần lưu ý.
 * slots: ca của đợt; regs: đăng ký; roster: [{email,name,order}]; cfg: {namHoc, coSo, caTimes}.
 */
export async function exportExamXlsx({ dot, slots, regs, roster, cfg }) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Sheet1", { views: [{ state: "frozen", ySplit: 11, showGridLines: false }] });
  const cols = [...slots].sort((a, b) => a.date.localeCompare(b.date) || a.ca - b.ca);
  const N = Math.max(cols.length, 1), last = 2 + N;
  const font = (o = {}) => ({ name: "Times New Roman", size: 13, ...o });
  ws.columns = [{ width: 4.4 }, { width: 28 }, ...cols.map(() => ({ width: 5.9 }))];
  const set = (r, c, v, f = {}, extra = {}) => { const cell = ws.getCell(r, c); cell.value = v; cell.font = font(f); Object.assign(cell, extra); return cell; };
  const center = { alignment: { horizontal: "center", vertical: "middle" } };

  // Đầu trang: trường / khoa và quốc hiệu
  ws.mergeCells(1, 1, 1, 2); set(1, 1, "TRƯỜNG ĐẠI HỌC ĐỒNG NAI", { size: 12 }, center);
  ws.mergeCells(2, 1, 2, 2); set(2, 1, "KHOA NGOẠI NGỮ", { size: 12, bold: true }, center);
  const qs = Math.max(3, last - 16), qe = Math.max(qs, Math.min(last, qs + 9));   // đợt ít ca: quốc hiệu tự thu nhỏ cho vừa
  const fit = { alignment: { horizontal: "center", vertical: "middle", shrinkToFit: true } };
  if (qe > qs) { ws.mergeCells(1, qs, 1, qe); ws.mergeCells(2, qs, 2, qe); }
  set(1, qs, "CỘNG HOÀ XÃ HỘI CHỦ NGHĨA VIỆT NAM", { size: 12, bold: true }, fit);
  set(2, qs, "Độc lập - Tự do - Hạnh phúc", { size: 12, bold: true }, fit);
  ws.getRow(3).height = 6;
  const ng = [...new Set(cols.map((s) => s.nganh))];
  const title = [[`BẢNG PHÂN CÔNG CÁN BỘ COI THI ${String(dot.name || "").toUpperCase()} (${cfg.namHoc || ""})`, { bold: true }],
    [ng.length === 1 && ng[0] === "SPA" ? "CÁC NGÀNH SƯ PHẠM" : ng.length === 1 && ng[0] === "NNA" ? "NGÀNH NGÔN NGỮ ANH" : "", { bold: true }],
    ["(Kèm theo Kế hoạch thi số ……/KH-ĐHĐN ký ngày ……)", { italic: true }]];
  title.forEach(([t, f], i) => { ws.mergeCells(4 + i, 1, 4 + i, last); set(4 + i, 1, t, f, center); });

  // Khung tiêu đề bảng
  ws.mergeCells(7, 1, 10, 1); set(7, 1, "STT", { bold: true }, center);
  ws.mergeCells(7, 2, 8, 2); set(7, 2, "Đơn vị", { bold: true }, center);
  ws.mergeCells(7, 3, 7, last); set(7, 3, "Ngày thi, ca thi, số lượng", { bold: true }, center);
  set(9, 2, "Ca thi", { italic: true }, { alignment: { horizontal: "right" } });
  set(10, 2, "Số PT", { italic: true }, { alignment: { horizontal: "right" } });
  set(11, 1, 1, { bold: true }, center); set(11, 2, "Khoa Ngoại ngữ", { bold: true });
  let g = -1, prev = "";
  const shade = [];                                                               // màu xen kẽ theo ngày như file mẫu
  cols.forEach((s, i) => {
    const c = 3 + i;
    if (s.date !== prev) {
      g++; prev = s.date;
      const span = cols.filter((x) => x.date === s.date).length;
      if (span > 1) ws.mergeCells(8, c, 8, c + span - 1);
      const [, m, d] = s.date.split("-");
      set(8, c, `${d}/${m}`, { bold: true }, { ...center, fill: fill("FFF2DBDB") });
    }
    shade[c] = g % 2 ? "FFEAF1DD" : "FFDAEEF3";
    set(9, c, Number(s.ca), { bold: true, italic: true }, { ...center, fill: fill("FFDAEEF3") });
    set(10, c, /^\d+$/.test(String(s.note || "").trim()) ? Number(s.note) : null, { italic: true }, { ...center, fill: fill("FFDAEEF3") });
    set(11, c, ["t1", "t2", "t3"].reduce((a, k) => a + Number(s.need?.[k] || 0), 0), { bold: true }, { ...center, fill: fill("FFDAEEF3") });
  });

  // Mỗi GV đã đăng ký trong đợt một hàng, theo thứ tự danh sách giảng viên
  const ids = new Set(cols.map((s) => s.id)), who = new Set(regs.filter((r) => ids.has(r.slotId)).map((r) => r.slotId + "|" + r.email));
  const people = [...new Map(regs.filter((r) => ids.has(r.slotId)).map((r) => [r.email, r])).values()]
    .map((r) => ({ email: r.email, name: (roster.find((x) => x.email === r.email) || r).name, order: roster.find((x) => x.email === r.email)?.order ?? 999 }))
    .sort((a, b) => a.order - b.order || String(a.name).localeCompare(String(b.name), "vi"));
  const first = 12, lastRow = first + people.length - 1;
  people.forEach((p, i) => {
    const r = first + i;
    set(r, 1, i + 1, {}, center); set(r, 2, p.name);
    cols.forEach((s, j) => set(r, 3 + j, who.has(s.id + "|" + p.email) ? "x" : null, {}, { ...center, fill: fill(shade[3 + j]) }));
  });
  const sumRow = Math.max(lastRow, first - 1) + 1;
  set(sumRow, 2, "Cộng", { bold: true });
  cols.forEach((s, j) => {
    const L = ws.getColumn(3 + j).letter;
    set(sumRow, 3 + j, people.length ? { formula: `COUNTA(${L}${first}:${L}${lastRow})`, result: people.filter((p) => who.has(s.id + "|" + p.email)).length } : 0, { bold: true }, center);
  });
  for (let r = 7; r <= sumRow; r++) for (let c = 1; c <= last; c++) ws.getCell(r, c).border = BOX;

  const note = sumRow + 4;
  set(note - 1, 2, "* Lưu ý:", { bold: true, italic: true });
  set(note, 2, `- Địa điểm thi: ${cfg.coSo ? cfg.coSo.charAt(0).toUpperCase() + cfg.coSo.slice(1) : "Cơ sở 1"};`);
  const mins = (x) => { const [h, m] = String(x || "").split(":").map(Number); return h * 60 + m; };
  const gap = cfg.caTimes?.[1] ? mins(cfg.caTimes[1].start) - mins(cfg.caTimes[1].arrive) : 15, arrive = `${gap > 0 ? gap : 15} phút`;
  set(note + 1, 2, `- CBCT có mặt tại Hội đồng thi trước ${arrive};`);
  ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  await save(wb, `phan-cong-coi-thi-${ascii(dot.name || "dot")}.xlsx`);
}

/** Bảng ghi nhận thay đổi giờ giảng, giống file của khoa. rows: [[STT, ngày báo, họ tên, học phần, lớp, tiết, phòng, đổi/nghỉ/về sớm, ngày, lý do, ngày bù, hình thức, phòng bù, ghi chú]] */
export async function exportChangesXlsx({ namHoc, rows, scope }) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("Sheet1", { views: [{ state: "frozen", ySplit: 2 }] });
  const W = [6.3, 21.3, 27.7, 27.9, 15.7, 8, 14.3, 24.1, 22.6, 45.9, 23.9, 14.1, 12.1, 33.7];
  ws.columns = W.map((width) => ({ width }));
  const tnr = (o = {}) => ({ name: "Times New Roman", size: 11, ...o });
  ws.mergeCells(1, 1, 1, 14);
  Object.assign(ws.getCell(1, 1), { value: `BẢNG GHI NHẬN THÔNG TIN THAY ĐỔI GIỜ GIẢNG NĂM HỌC ${namHoc}${scope ? ` – ${scope}` : ""}`, font: tnr({ size: 16, bold: true }), alignment: { horizontal: "center", vertical: "middle" } });
  ws.getRow(1).height = 41.25;
  const head = ["STT", "NGÀY BÁO \nKHOA", "HỌ VÀ TÊN\n GIẢNG VIÊN", "HỌC PHẦN", "LỚP ", "TIẾT", "PHÒNG", "ĐỔI PHÒNG\n/NGHỈ/\nVỀ SỚM", "NGÀY ĐỔI PHÒNG\n/NGHỈ/\nVỀ SỚM", "LÝ DO", "NGÀY DẠY BÙ \n(NẾU NGHỈ)", "HÌNH THỨC \nDẠY BÙ (TRỰC TIẾP/ONLINE)", "PHÒNG\n DẠY BÙ", "GHI CHÚ"];
  head.forEach((h, i) => Object.assign(ws.getCell(2, i + 1), { value: h, font: tnr({ bold: true }), alignment: { horizontal: "center", vertical: "middle", wrapText: true }, border: BOX }));
  ws.getRow(2).height = 66;
  rows.forEach((row, i) => row.forEach((v, j) => Object.assign(ws.getCell(3 + i, j + 1), {
    value: v ?? "", font: tnr({ bold: j === 0 }), border: BOX,
    alignment: j === 0 ? { horizontal: "center", vertical: "middle" } : [5, 6, 7, 12].includes(j) ? { horizontal: "center", wrapText: true } : { wrapText: true },
  })));
  ws.autoFilter = { from: { row: 2, column: 1 }, to: { row: 2, column: 14 } };
  ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "2:2" };
  await save(wb, `thay-doi-gio-giang-${namHoc || ""}.xlsx`);
}
