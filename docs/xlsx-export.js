// Xuất Excel đúng mẫu của khoa (font, màu, ô gộp, khung) bằng ExcelJS.
// 1) Bảng phân công cán bộ coi thi (mẫu "HỆ SP KÌ 1 PhanCongCoiThi"); 2) Bảng ghi nhận thay đổi giờ giảng.
const CDN = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";
let loading = null;
export const loadExcelJS = () => (window.ExcelJS ? Promise.resolve(window.ExcelJS) : (loading ||= new Promise((ok, fail) => {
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
const dot = { style: "dotted" }, ROWB = { top: dot, left: thin, bottom: dot, right: thin };   // dòng dữ liệu: kẻ chấm giữa các dòng như file mẫu
const GREEN = "FF9BBB59", YELLOW = "FFFFFF00", BLUE = "FFDCE6F1";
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

/**
 * Phân công giảng dạy năm học, đúng mẫu "Kê khai giờ GV" của khoa: mỗi GV một sheet (cột A–AA, công thức hệ số lớp đông,
 * tiết quy đổi, tổng, hợp đồng / phụ trội như file gốc) + sheet "TỔNG HỢP" của cả tổ.
 * people: [{ name, rows, m (định mức, miễn giảm), gd, mien, U, diff, phuTroi, hopDong, thieu }]
 */
export async function exportPcgdXlsx({ namHoc, toName, toChip, people, state }) {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const tnr = (o = {}) => ({ name: "Times New Roman", size: 11, ...o });
  const C = { horizontal: "center", vertical: "middle", wrapText: true };
  const W = [6.3, 24, 15.8, 11, 7.5, 6.3, 6.2, 6.5, 7.3, 5.8, 5.7, 7.5, 7, 7.7, 9, 6.5, 7, 6.5, 7, 8, 9.5, 6, 6.5, 8, 8, 11, 11];
  const used = new Set();
  const sheetName = (n) => { let b = n.split(" ").slice(-2).join(" ").toUpperCase().replace(/[\\/?*\[\]:]/g, "").slice(0, 28) || "GV", k = b, i = 2; while (used.has(k)) k = `${b} ${i++}`; used.add(k); return k; };
  const sum = wb.addWorksheet("TỔNG HỢP", { views: [{ state: "frozen", ySplit: 4 }] });
  const hk = (h) => (Number(h) === 1 ? "HK1" : Number(h) === 2 ? "HK2" : "");
  const refs = [];
  for (const p of people) {
    const ws = wb.addWorksheet(sheetName(p.name), { views: [{ showGridLines: false }] });
    ws.columns = W.map((width) => ({ width }));
    const put = (r, c, v, o = {}) => Object.assign(ws.getCell(r, c), { value: v, font: tnr(o.font), alignment: o.al || { vertical: "middle", wrapText: true }, ...(o.border === false ? {} : { border: BOX }) });
    ws.mergeCells(1, 1, 1, 5); ws.mergeCells(2, 1, 2, 5); ws.mergeCells(1, 6, 2, 27);
    put(1, 1, "TRƯỜNG ĐẠI HỌC ĐỒNG NAI", { font: { bold: true }, al: C, border: false });
    put(2, 1, (toName || "").toUpperCase() + " - KHOA NGOẠI NGỮ", { font: { bold: true }, al: C, border: false });
    put(1, 6, `KẾ HOẠCH NĂM HỌC ${namHoc || ""}${state === "chinhthuc" ? "" : " (DỰ KIẾN)"}`, { font: { bold: true, size: 14 }, al: C, border: false });
    put(4, 2, `Họ và tên GV: ${String(p.name).toUpperCase()}`, { font: { bold: true }, border: false, al: { vertical: "middle" } });
    put(4, 8, `Học vị: ${(p.m.hocVi || "").toUpperCase()}`, { border: false, al: { vertical: "middle" } });
    put(4, 18, `Chức danh: ${(p.m.chucDanh || "").toUpperCase()}`, { border: false, al: { vertical: "middle" } });
    const H = [[6, 1, 8, 1, "STT"], [6, 2, 8, 2, "Nhiệm vụ được giao\n(giảng dạy, chức vụ và công tác khác)"], [6, 3, 7, 4, "Lớp, Khóa\n(Tên lớp + Hệ đào tạo + Khóa)"], [6, 5, 8, 5, "Sĩ số SV"],
      [6, 6, 6, 8, "Số tiết"], [6, 9, 6, 11, "Hệ số lớp đông"], [6, 12, 6, 21, "Số tiết thực hiện"], [6, 22, 6, 23, "Số tiết định mức"], [6, 24, 6, 25, "Số tiết cuối năm"], [6, 26, 7, 27, "Thời gian thực hiện"],
      [7, 6, 8, 6, "LT"], [7, 7, 8, 7, "TH/TN"], [7, 8, 8, 8, "BT,TL"], [7, 9, 8, 9, "LT"], [7, 10, 8, 10, "TH\n/TN"], [7, 11, 8, 11, "BT\n/TL"], [7, 12, 7, 14, "Giảng dạy"], [7, 15, 7, 18, "Miễn giảm"],
      [7, 19, 8, 19, "Nghiên\ncứu\nKH"], [7, 20, 8, 20, "Công tác khác"], [7, 21, 8, 21, "Tổng\nSố tiết\nTH"], [7, 22, 8, 22, "Giảng\ndạy"], [7, 23, 8, 23, "Năm\nhọc"], [7, 24, 8, 24, "Hợp\nđồng"], [7, 25, 8, 25, "Phụ\ntrội"],
      [8, 3, 8, 3, "Tên lớp"], [8, 4, 8, 4, "Hệ đào tạo"], [8, 12, 8, 12, "CQ"], [8, 13, 8, 13, "VLVH"], [8, 14, 8, 14, "BD, NH"], [8, 15, 8, 15, "Chức\nvụ/kiêm nhiệm"], [8, 16, 8, 16, "Thai\nsản"], [8, 17, 8, 17, "Con\nNhỏ"], [8, 18, 8, 18, "Khác"], [8, 26, 8, 26, "Từ ngày"], [8, 27, 8, 27, "đến ngày"]];
    for (const [r1, c1, r2, c2, t] of H) { if (r1 !== r2 || c1 !== c2) ws.mergeCells(r1, c1, r2, c2); put(r1, c1, t, { font: { bold: true }, al: C }); }
    for (let r = 6; r <= 8; r++) for (let c = 1; c <= 27; c++) Object.assign(ws.getCell(r, c), { border: BOX, fill: fill(GREEN) });
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12\n(6*9+7*10+8*11)", "13", "14", "15", "16", "17", "18", "19", "20", "21\n(tổng 12 đến 20)", "22", "23", "24\n(21-23-25)", "25\n(21-23<=200)", "26", "27"]
      .forEach((t, i) => Object.assign(put(9, i + 1, /^\d+$/.test(t) ? Number(t) : t, { font: { bold: true, size: 10 }, al: C }), { fill: fill(YELLOW) }));
    ws.getRow(6).height = 30; ws.getRow(7).height = 30; ws.getRow(8).height = 45; ws.getRow(9).height = 44;
    let r = 10;
    const rows = [...p.rows].sort((a, b) => (Number(a.hk) || 9) - (Number(b.hk) || 9));
    rows.forEach((x, i) => {
      for (let c = 1; c <= 27; c++) put(r, c, null, { al: c === 2 ? { vertical: "middle", wrapText: true } : C });
      ws.getCell(r, 1).value = i + 1; ws.getCell(r, 2).value = x.hp; ws.getCell(r, 3).value = x.lop; ws.getCell(r, 4).value = "Chính quy"; ws.getCell(r, 5).value = Number(x.siSo) || null;
      ws.getCell(r, 6).value = Number(x.lt) || null; ws.getCell(r, 7).value = Number(x.th) || null; ws.getCell(r, 8).value = Number(x.bt) || null;
      ws.getCell(r, 9).value = { formula: `IF(F${r}>0,IF(E${r}>80,1.5,IF(E${r}>60,1.3,IF(E${r}>40,1.2,1))),0)` };
      ws.getCell(r, 10).value = { formula: `IF(G${r}>0,IF(E${r}>60,1.2,IF(E${r}>40,1.1,IF(E${r}>20,1,0.8))),0)` };
      ws.getCell(r, 11).value = { formula: `IF(H${r}>0,IF(E${r}>100,1,IF(E${r}>80,0.9,IF(E${r}>60,0.8,IF(E${r}>40,0.7,0.6)))),0)` };
      ws.getCell(r, 12).value = { formula: `ROUND(IF(D${r}="Chính quy",F${r}*I${r}+G${r}*J${r}+H${r}*K${r},0),2)` };
      const dt = p.dateOf ? p.dateOf(x.id) : {}, d2 = (iso) => (iso ? iso.split("-").reverse().join("/") : "");
      ws.getCell(r, 26).value = dt.tu ? d2(dt.tu) : hk(x.hk);   // như kê khai năm trước: Từ ngày | đến ngày; chưa ghi ngày thì để HK ws.getCell(r, 27).value = dt.den ? d2(dt.den) : null;   // thời gian dạy do GV ghi
      r++;
    });
    const extra = (label, col, v, lop = "") => { for (let c = 1; c <= 27; c++) put(r, c, null, { al: c === 2 ? { vertical: "middle", wrapText: true } : C }); ws.getCell(r, 1).value = r - 9; ws.getCell(r, 2).value = label; if (lop) ws.getCell(r, 3).value = lop; ws.getCell(r, col).value = Number(v) || null; r++; };
    const m = p.m;
    if (Number(m.cvhtTiet)) extra("CVHT", 15, m.cvhtTiet, m.cvht);
    (Array.isArray(m.kn) ? m.kn : Number(m.chucVu) ? [{ ten: "Chức vụ / kiêm nhiệm", tiet: m.chucVu }] : []).forEach((x) => extra(x.ten || "Kiêm nhiệm", 15, x.tiet));   // mỗi việc kiêm nhiệm một dòng
    if (Number(m.thaiSan)) extra("Thai sản", 16, m.thaiSan);
    if (Number(m.conNho)) extra("Con nhỏ", 17, m.conNho);
    if (Number(m.khac)) extra(m.khacNote || "Khác", 18, m.khac);
    extra("NCKH", 19, m.nckh);
    extra("Công tác khác", 20, m.ctk);
    let T = r; const last = r - 1, TT = r;
    ws.mergeCells(T, 1, T, 10);
    for (let c = 1; c <= 27; c++) put(T, c, null, { font: { bold: true }, al: C });
    ws.getCell(T, 1).value = "TỔNG CỘNG";
    for (let c = 12; c <= 20; c++) { const L = ws.getColumn(c).letter; ws.getCell(T, c).value = { formula: `SUM(${L}10:${L}${last})` }; }
    ws.getCell(T, 21).value = { formula: `ROUND(SUM(L${T}:T${T}),2)` };
    ws.getCell(T, 22).value = Number(m.dmGd) || 0; ws.getCell(T, 23).value = { formula: `V${T}+S${T}+T${T}` };   // định mức năm = GD định mức + NCKH + CT khác
    ws.getCell(T, 25).value = { formula: `IF((U${T}-W${T})>200,200,U${T}-W${T})` };
    ws.getCell(T, 24).value = { formula: `IF((U${T}-W${T})>200,(U${T}-W${T})-Y${T},0)` };
    // Tô màu như file mẫu: dòng dữ liệu kẻ chấm, ô nhập (hệ đào tạo, số tiết) xanh nhạt; ô định mức ở dòng tổng màu vàng
    for (let rr = 10; rr <= last; rr++) for (let c = 1; c <= 27; c++) { const x = ws.getCell(rr, c); x.border = ROWB; if ([4, 6, 7, 8].includes(c)) x.fill = fill(BLUE); }
    for (const c of [19, 20, 22, 23]) ws.getCell(T, c).fill = fill(YELLOW);
    // Ghi chú cách tính, như sheet KÊ KHAI GIỜ GV
    const [y1, y2] = String(namHoc || "").split("-"), nh = y1 && y2 ? `tính từ 01/8/${y1} đến 31/7/${y2}` : "tính theo năm học";
    const notes = [
      [[{ text: "Note: " }, { text: "(tất cả công thức tính làm tròn sau dấu phẩy 02 chữ số)", font: { color: { argb: "FFFF0000" } } }]],
      "- Hệ số lớp đông [9;10;11]: tính theo quy Điều 6, trang 6,7 quyết định số 1099/ĐHĐN quy định chế độ làm việc của giảng viên;",
      "- Chức vụ/Kiêm nhiệm [15]: miễn, giảm theo Điều 4 trang 3,4,5 trong thông tư 20/2020/TT-BGDĐT quy định chế độ làm việc của giảng viên cơ sở giáo dục đại học;",
      `- Thai sản [16]: được nghỉ 06 tháng tính theo thời gian năm học (${nh}) áp dụng theo Điều 137, bộ luật số 45/2019/QH14 Bộ luật lao động;`,
      `- Con nhỏ (dưới 12 tháng) [17]: được nghỉ 60 phút/ ngày (${nh}) tương đương 12,5% (73,33 giờ chuẩn) áp dụng theo Điều 137, Bộ luật số 45/2019/QH14 Bộ luật lao động;`,
      [[{ text: "Tổng số tiết thực hiện [21]", b: 1 }, { text: " = Giảng dạy [12+13+14] + Miễn giảm [15+16+17+18] + nghiên cứu khoa học [19] + công tác khác [20]" }], 1],
      [[{ text: "Số tiết phụ trội [25]", b: 1 }, { text: " = (Tổng số tiết thực hiện [21] - số tiết định mức [23]) không nhiều hơn 200 tiết" }], 1],
      [[{ text: "Số tiết hợp đồng [24]", b: 1 }, { text: " = (Tổng số tiết thực hiện [21] - số tiết định mức [23] - số tiết phụ trội [25]) nếu (số tiết thực hiện - số tiết định mức) > 200 tiết" }], 1],
    ];
    notes.forEach((n, i) => {
      const x = ws.getCell(T + 2 + i, 1), [parts, it] = typeof n === "string" ? [[{ text: n }], 0] : [n[0], n[1]];
      x.value = { richText: parts.map((p) => ({ text: p.text, font: tnr({ size: 11, italic: !!it, bold: !!p.b, ...(p.font || {}) }) })) };
      x.alignment = { vertical: "middle", indent: it ? 2 : 0 };
    });
    T += notes.length + 1;
    ws.mergeCells(T + 2, 16, T + 2, 27); ws.mergeCells(T + 3, 3, T + 3, 11); ws.mergeCells(T + 3, 16, T + 3, 27);
    put(T + 2, 16, "Đồng Nai, ngày ......... tháng ....... năm ..............", { font: { italic: true }, al: C, border: false });
    put(T + 3, 3, "TRƯỞNG BỘ MÔN", { font: { bold: true }, al: C, border: false });
    put(T + 3, 16, "Người kê khai", { font: { bold: true }, al: C, border: false });
    ws.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };
    refs.push([p, `'${ws.name}'!`, TT]);
  }
  // Sheet tổng hợp: mỗi GV một dòng, lấy số từ dòng TỔNG CỘNG của sheet GV (sửa sheet GV thì tổng hợp tự đổi)
  const SW = [5, 28, 10, 11, 8, 8, 8, 9, 9, 10, 9, 9, 30];
  sum.columns = SW.map((width) => ({ width }));
  sum.mergeCells(1, 1, 1, SW.length); sum.mergeCells(2, 1, 2, SW.length);
  Object.assign(sum.getCell(1, 1), { value: `TỔNG HỢP PHÂN CÔNG GIẢNG DẠY NĂM HỌC ${namHoc || ""}${state === "chinhthuc" ? "" : " (DỰ KIẾN)"}`, font: tnr({ bold: true, size: 14 }), alignment: C });
  Object.assign(sum.getCell(2, 1), { value: (toName || "").toUpperCase() + " - KHOA NGOẠI NGỮ", font: tnr({ bold: true }), alignment: C });
  const HD = ["TT", "Giảng viên", "Tổng GD", "Kiêm nhiệm\n(CVHT)", "Thai sản", "Con nhỏ", "NCKH", "Công tác\nkhác", "Tiết GD\nđịnh mức", "Tổng\nthực hiện", "Phụ trội", "Hợp đồng", "Ghi chú\n(thời gian HK)"];
  HD.forEach((t, i) => Object.assign(sum.getCell(4, i + 1), { value: t, font: tnr({ bold: true }), alignment: C, border: BOX, fill: fill(GREEN) }));
  sum.getRow(4).height = 36;
  refs.forEach(([p, s, T], i) => {
    const r = 5 + i, f = (x) => ({ formula: x });
    // Phụ trội = Y (âm = còn thiếu so với định mức năm, tô đỏ)
    [i + 1, p.name, f(`${s}L${T}`), f(`${s}O${T}+${s}R${T}`), f(`${s}P${T}`), f(`${s}Q${T}`), f(`${s}S${T}`), f(`${s}T${T}`), f(`${s}V${T}`), f(`${s}U${T}`), f(`${s}Y${T}`), f(`${s}X${T}`), p.note || ""]
      .forEach((v, j) => Object.assign(sum.getCell(r, j + 1), { value: v, font: tnr({ bold: j === 1 }), alignment: j === 1 || j === 12 ? { vertical: "middle", wrapText: true } : C, border: BOX, ...(j === 10 ? { numFmt: '0.##;[Red]-0.##' } : {}) }));
    sum.getCell(r, 3).note = `HK I: ${p.gd1} · HK II: ${p.gd2}`;
  });
  sum.pageSetup = { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  await save(wb, `phan-cong-giang-day-${toChip || ""}-${namHoc || ""}.xlsx`);
}
