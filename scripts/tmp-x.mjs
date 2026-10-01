import ExcelJS from 'exceljs';
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(process.argv[2]);
for (const ws of wb.worksheets) {
  console.log(`-- sheet "${ws.name}" rows=${ws.rowCount}`);
  ws.eachRow((row, n) => {
    if (n > 30) return;
    const cells = [];
    row.eachCell({ includeEmpty: true }, (c, col) => { const v = String(c.value ?? '').trim(); if (v) cells.push(`${col}:${v.slice(0,45)}`); });
    if (cells.length) console.log(`r${n}:`, cells.join(' | '));
  });
}
