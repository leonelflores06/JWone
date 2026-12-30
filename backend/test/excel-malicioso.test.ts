import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crc32, deflateRawSync } from 'node:zlib';
import { archivo, congregacion } from './ayuda.ts';

/** Arma un .xlsx a mano. Con `mentir`, el índice declara 100 bytes por archivo. */
function excel(hoja: string, mentir = false) {
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const locales: Buffer[] = [], indice: Buffer[] = [];
  let lugar = 0;
  const archivos = {
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'xl/workbook.xml': `<workbook xmlns:r="${R}"><sheets><sheet name="a" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships><Relationship Id="rId1" Type="${R}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': hoja,
  };
  for (const [n, texto] of Object.entries(archivos)) {
    const d = Buffer.from(texto), c = deflateRawSync(d), nombre = Buffer.from(n);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt16LE(8, 8);
    l.writeUInt32LE(crc32(d), 14); l.writeUInt32LE(c.length, 18); l.writeUInt32LE(d.length, 22); l.writeUInt16LE(nombre.length, 26);
    const e = Buffer.alloc(46); e.writeUInt32LE(0x02014b50, 0); e.writeUInt16LE(20, 6); e.writeUInt16LE(8, 10);
    e.writeUInt32LE(crc32(d), 16); e.writeUInt32LE(c.length, 20); e.writeUInt32LE(mentir ? 100 : d.length, 24); e.writeUInt16LE(nombre.length, 28); e.writeUInt32LE(lugar, 42);
    locales.push(l, nombre, c); indice.push(e, nombre); lugar += 30 + nombre.length + c.length;
  }
  const centro = Buffer.concat(indice), fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(4, 8); fin.writeUInt16LE(4, 10); fin.writeUInt32LE(centro.length, 12); fin.writeUInt32LE(lugar, 16);
  return Buffer.concat([...locales, centro, fin]);
}
const celda = (ref: string, fila: number, texto = 'Ana Prueba') => `<row r="${fila}"><c r="${ref}" t="inlineStr"><is><t>${texto}</t></is></c></row>`;
const hoja = (filas: string, extra = '') => `<worksheet><sheetData>${filas}</sheetData>${extra}</worksheet>`;

test('un Excel armado para agotar la memoria se rechaza y el servidor sigue en pie', { timeout: 60_000 }, async () => {
  const g = await congregacion();
  const mandar = async (b: Buffer) => (await g.admin.pedir('POST', `${g.c}/importaciones/personas`, archivo(b, 'x.xlsx'))).estado;
  assert.equal(await mandar(excel(hoja(celda('A1', 1, 'Nombre') + celda('A2', 2)))), 201, 'el armado a mano es válido');
  assert.equal(await mandar(excel(hoja(celda('A1', 1) + celda('XFD100', 100)))), 400, 'demasiadas columnas');
  assert.equal(await mandar(excel(hoja(celda('A1', 1) + celda('XFD20000', 20000)))), 400, 'matriz gigante');
  assert.equal(await mandar(excel(hoja(celda('A1', 1), ' '.repeat(150 * 1024 * 1024)), true)), 400, 'índice que miente');
  assert.equal(await mandar(Buffer.from('PK\x03\x04 cualquier cosa')), 400);
  assert.equal((await g.admin.pedir('GET', '/salud')).estado, 200);
});
