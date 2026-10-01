import ExcelJS from 'exceljs';
const wb = new ExcelJS.Workbook();
for (const f of process.argv.slice(2)) {
  await wb.xlsx.readFile(f);
  console.log('=== FILE:', f.split('/').pop());
  for (const ws of wb.worksheets) {
    console.log(`-- sheet "${ws.name}" rows=${ws.rowCount} cols=${ws.columnCount}`);
    const maxRows = Number(process.env.DUMP_ROWS ?? 12);
    for (let r = 1; r <= Math.min(ws.rowCount, maxRows); r++) {
      const vals = ws.getRow(r).values.slice(1).map(v => v == null ? '' : (typeof v === 'object' ? (v.richText ? v.richText.map(t=>t.text).join('') : (v.text ?? v.result ?? JSON.stringify(v))) : v));
      console.log(`  r${r}: ${vals.join(' | ')}`);
    }
    if (ws.rowCount > maxRows) {
      for (let r = ws.rowCount - 2; r <= ws.rowCount; r++) {
        const vals = ws.getRow(r).values.slice(1).map(v => v == null ? '' : (typeof v === 'object' ? (v.richText ? v.richText.map(t=>t.text).join('') : (v.text ?? v.result ?? JSON.stringify(v))) : v));
        console.log(`  r${r}: ${vals.join(' | ')}`);
      }
    }
  }
  wb.eachSheet(()=>{}); 
}
