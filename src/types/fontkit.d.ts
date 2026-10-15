// fontkit (a pdfkit dependency) ships no types. It is handed straight to
// pdf-lib's registerFontkit to embed Liberation Sans in filled document templates
// (src/lib/document-placeholders.ts).
declare module 'fontkit';
