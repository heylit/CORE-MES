// @vitest-environment jsdom
// 5680: Word ve Excel üst bilgisi, testin kendi kurduğu küçük dosyalarla.
import { Blob as DugumBlob } from 'node:buffer';
import { deflateRawSync } from 'node:zlib';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { revCoz, tarihCoz, ustBilgiOku } from './ust-bilgi.ts';

const zip = (girdiler: readonly (readonly [string, string])[]): Buffer => {
  const [yereller, merkez]: [Buffer[], Buffer[]] = [[], []];
  let konum = 0;
  for (const [ad, icerik] of girdiler) {
    const [adB, veri, y, m] = [Buffer.from(ad), deflateRawSync(Buffer.from(icerik)), Buffer.alloc(30), Buffer.alloc(46)];
    y.writeUInt32LE(0x04034b50, 0); y.writeUInt16LE(adB.length, 26);
    m.writeUInt32LE(0x02014b50, 0); m.writeUInt16LE(8, 10); m.writeUInt32LE(veri.length, 20); m.writeUInt16LE(adB.length, 28); m.writeUInt32LE(konum, 42);
    yereller.push(y, adB, veri);
    merkez.push(m, adB);
    konum += 30 + adB.length + veri.length;
  }
  const [dizin, son] = [Buffer.concat(merkez), Buffer.alloc(22)];
  son.writeUInt32LE(0x06054b50, 0); son.writeUInt16LE(girdiler.length, 10); son.writeUInt32LE(dizin.length, 12); son.writeUInt32LE(konum, 16);
  return Buffer.concat([...yereller, dizin, son]);
};
const docx = (basliklar: readonly (readonly string[])[]): Buffer => zip([
  ['word/document.xml', `<w:document xmlns:w="w" xmlns:r="r">${basliklar.map((_b, i) => `<w:headerReference r:id="r${String(i)}"/>`).join('')}<w:p><w:r><w:t>gövde</w:t></w:r></w:p></w:document>`],
  ['word/_rels/document.xml.rels', `<Relationships>${basliklar.map((_b, i) => `<Relationship Id="r${String(i)}" Target="header${String(i)}.xml"/>`).join('')}</Relationships>`],
  ...basliklar.map((b, i) => [`word/header${String(i)}.xml`, `<w:hdr xmlns:w="w">${b.map((x) => `<w:tc><w:p><w:r><w:t>${x}</w:t></w:r></w:p></w:tc>`).join('')}</w:hdr>`] as const),
]);
// jsdom'un Blob'u akış vermez; tarayıcıdaki gibi akış veren Node'unki kullanılır.
beforeAll(() => { vi.stubGlobal('Blob', DugumBlob); });
afterAll(() => { vi.unstubAllGlobals(); });
const oku = (b: Buffer, uzanti: string) => ustBilgiOku(new DugumBlob([b]) as unknown as Blob, uzanti);

it('Word üst bilgisinden kod, revizyon ve tarih okunur', async () => {
  expect(await oku(docx([['Doküman No', 'ORN.KAL.FR.001', 'Rev. No: 02', 'Revizyon Tarihi', '05.03.2026']]), 'docx')).toEqual({ kod: 'ORN.KAL.FR.001', rev: '02', revTarihi: '2026-03-05', celiski: null });
});
it('V3: iki üst bilgide ayrı revizyon varsa hiçbiri yazılmaz, neden söylenir', async () => {
  const r = await oku(docx([['Rev No', '02'], ['Rev No', '03']]), 'docx');
  expect([r.rev, r.celiski?.alan]).toEqual([null, 'rev']);
});
it('Excel\'in gün sayısı olarak tuttuğu tarih okunur', async () => {
  const yazi = (t: string) => `<c t="inlineStr"><is><t>${t}</t></is></c>`;
  const r = await oku(zip([['xl/worksheets/sheet1.xml', `<worksheet>${yazi('Form No:')}${yazi('ORN.KAL.FR.002')}${yazi('Rev No')}<c><v>3</v></c>${yazi('Rev Tarihi')}<c><v>46086</v></c></worksheet>`]]), 'xlsx');
  expect([r.kod, r.rev, r.revTarihi]).toEqual(['ORN.KAL.FR.002', '3', '2026-03-05']);
});
it('32: şifreli, boş, kesik ve bozuk Word hata vermez; okunamayan bilgi boş kalır', async () => {
  const bos = { kod: null, rev: null, revTarihi: null, celiski: null };
  expect(await oku(Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(5000)]), 'docx')).toEqual(bos);
  expect(await oku(Buffer.alloc(0), 'docx')).toEqual(bos);
  const tam = docx([['Rev No', '02']]);
  for (let t = 0; t < 100; t += 1) {
    const b = Buffer.from(tam);
    for (let j = 0; j < 6; j += 1) b[(t * 7919 + j * 104_729) % b.length] = (t * 31 + j * 17) % 256;
    expect(await oku(t % 3 === 0 ? b.subarray(0, b.length - (t % 90)) : b, 'docx')).toHaveProperty('rev');
  }
});
it('30: tarih ve revizyonun yazılışları', () => {
  expect(['01.02.2026', '1/2/26', '13.13.2026', '31.02.2026', '46054', '2026-02-01', '2/13/2026'].map(tarihCoz)).toEqual(['2026-02-01', null, null, null, '2026-02-01', '2026-02-01', null]);
  expect(['2', '02', 'Rev.02', 'rev 2', 'x1'].map(revCoz)).toEqual(['2', '02', '02', '2', null]);
});
