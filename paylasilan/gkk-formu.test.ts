import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GKK_FORMU_BASLIGI, GKK_NO_BOS, gkkFormuKagidi, type GkkFormGirdisi } from './gkk-formu.ts';
import { formYaziTipleri } from './pdf/yazi-tipleri-oku.ts';
import { satinAlmaFormPdf } from './satin-alma-form-pdf.ts';

const BANT = { dokNo: 'ORN-FR-01', revTarihi: '01.01.2026', revNo: '02', gizlilik: 'ORN iç', uyari: '' };
const BOS: GkkFormGirdisi = {
  gkkNo: null, malKabulNo: 'MK-0001', malKabulTarihi: '2026-10-30T08:00:00.000Z', sablon: { kod: 'GKK-01', rev: '00', ad: 'Hammadde giriş kontrolü' },
  malzeme: { kod: 'ORN-HM-1', ad: 'ORN çubuk', tur: 'Hammadde', miktar: '10 kg', lot: 'LT-1', tedarikci: 'ORN-Tedarikçi', siparisNo: 'SA-1' },
  lot: { dokumNo: 'D-1', tedarikciPartiNo: null, sertifikaNo: null, sertifikaVar: false, istenenSertifikalar: ['EN 10204 3.1'] },
  talep: { talepNo: 'ST-1', talepEden: 'ORN-Kişi', kalem: 'ORN kalem', ozellik: null, aciklama: 'Çatlaksız', kabulSiniri: null },
  kart: [{ ad: 'Kod', deger: 'ORN-HM-1' }, { ad: 'Tolerans', deger: 'h9' }], olculer: [{ ad: 'Çap', deger: '40 mm' }], islemler: ['OP10 Tornalama'],
  bolumler: [{ baslik: 'Belgeler', maddeler: ['İrsaliye uyumlu', 'Sertifika var'], alanlar: ['Not'] }, { baslik: 'Görsel', maddeler: ['Pas yok'], alanlar: [] }],
  kontrol: null, olcu: true, islem: false, seri: false, sonuc: null, imza: { gkkKisi: null, gkkZaman: null, kararKisi: null, kararZaman: null },
};
const metin = (x: unknown): string => JSON.stringify(x);

// 4588: ortak GKK formu: bant ayardan, künye, malzeme/lot/talep/kart kutuları, şablon maddeleri, sonuç ve onay; fiyat yok.
test('boş form: bant ayardan, GKK no "Kaydedince verilir", maddeler numaralı ve işaretsiz, sonuç ve onay elle doldurulur', () => {
  const k = gkkFormuKagidi(BOS, BANT, null);
  assert.equal(k.baslik, GKK_FORMU_BASLIGI);
  assert.deepEqual(k.bant, BANT);
  assert.deepEqual(k.kunye[0], ['GKK no', GKK_NO_BOS]);
  const maddeler = k.satirlar.filter((s) => /^\d+$/.test(String(s.hucreler[0])));
  assert.deepEqual(maddeler.slice(0, 3).map((s) => s.hucreler.slice(0, 2)), [['1', 'İrsaliye uyumlu'], ['2', 'Sertifika var'], ['3', 'Pas yok']]);
  assert.ok(maddeler.every((s) => s.hucreler.slice(3).every((h) => h === '')), 'boş formda işaret ve ölçülen yok');
  assert.ok(k.sutunlar.slice(3).every((s) => s.dolacak), 'ölçülen ve işaret sütunları doldurulacak');
  const m = metin(k);
  for (const parca of ['Talep ve kabul sınırı', 'Kartın sınırı (daraltma yok)', 'Tolerans', 'ÖLÇÜMLER', 'Sonuç', 'GKK yapan', 'İmza']) assert.ok(m.includes(parca), parca);
  assert.doesNotMatch(m, /fiyat|tutar|KDV/i);
});

test('dolu form kayıttaki sonuçları işaretler; siparişsiz girişte talep kutusu bunu yazar', () => {
  const k = gkkFormuKagidi({
    ...BOS, gkkNo: 'GKK-2026-0001', talep: null,
    kontrol: { sablon: { kod: 'GKK-01', rev: '00', ad: 'Hammadde' }, bolumler: [{ baslik: 'Belgeler', maddeler: [{ metin: 'İrsaliye uyumlu', sonuc: 'uygun_degil' }], alanlar: [{ etiket: 'Not', deger: 'ORN not' }] }], olcumler: [], islemler: [], seriler: [] },
    sonuc: { kabul: '7', hatali: '3', birim: 'kg', karar: 'Ret', ncrNo: 'NCR-1', not: null },
    imza: { gkkKisi: 'ORN-Kaliteci', gkkZaman: '2026-10-30T09:00:00.000Z', kararKisi: null, kararZaman: null },
  }, BANT, null);
  assert.deepEqual(k.kunye[0], ['GKK no', 'GKK-2026-0001']);
  assert.deepEqual(k.satirlar.find((s) => s.hucreler[0] === '1')?.hucreler.slice(2), ['', '', '', 'X', '']);
  const m = metin(k);
  for (const parca of ['Siparişsiz giriş', 'ORN not', 'NCR-1', 'ORN-Kaliteci', '30.10.2026']) assert.ok(m.includes(parca), parca);
});

const grupAdi = (s: { hucreler: readonly unknown[] }): string | null => {
  const h = s.hucreler[1];
  return typeof h === 'object' && h !== null && 'ad' in h ? String(h.ad) : null;
};

// 4645: ölçüm ayrı muayene değil formun bölümüdür; PDF ekrandaki sırayı izler (kontrol listesi, ölçümler, işlemler) tek tabloda.
test('boş form: ölçümler kartın ölçüleri ve üç boş satırla, kontrol listesinden sonra gelir; işlem bölümü şablon isterse', () => {
  const k = gkkFormuKagidi(BOS, BANT, null);
  const gruplar = k.satirlar.map(grupAdi).filter((x) => x !== null);
  assert.deepEqual(gruplar, ['KONTROL LİSTESİ', 'Belgeler', 'Görsel', 'ÖLÇÜMLER']);
  const olcumler = k.satirlar.slice(k.satirlar.findIndex((s) => grupAdi(s) === 'ÖLÇÜMLER') + 1);
  assert.deepEqual(olcumler.map((s) => s.hucreler.slice(0, 4)), [['4', 'Çap', '40 mm', ''], ['5', '', '', ''], ['6', '', '', ''], ['7', '', '', '']]);
  assert.deepEqual(k.sutunlar.map((s) => s.baslik).slice(2), ['İstenen', 'Ölçülen', 'Uygun', 'Uygun değil', 'Bakılmadı']);
  const islemli = gkkFormuKagidi({ ...BOS, islem: true }, BANT, null);
  assert.deepEqual(islemli.satirlar.at(-1)?.hucreler.slice(0, 2), ['8', 'OP10 Tornalama']);
  assert.equal(islemli.satirlar.map(grupAdi).at(-2), 'İŞLEMLER');
});

test('dolu form: ölçüm satırı istenen, sınır, ölçülen ve sonucu basar; sonucu saklanmamış eski ölçüm işaretsiz kalır', () => {
  const k = gkkFormuKagidi({
    ...BOS, gkkNo: 'GKK-2026-0002',
    kontrol: {
      sablon: { kod: 'GKK-01', rev: '00', ad: 'Hammadde' }, bolumler: [{ baslik: '', maddeler: [{ metin: 'Pas yok', sonuc: 'uygun' }], alanlar: [] }],
      olcumler: [
        { ad: 'Çap', istenen: '40 mm', olculen: '40,12', alt: '39,95', ust: '40,05', sonuc: 'uygun_degil' },
        { ad: 'Boy', istenen: '100', olculen: '100,1' },
      ],
      islemler: [{ ad: 'OP10 Tornalama', sonuc: 'bakilmadi' }], seriler: [],
    },
  }, BANT, null);
  const satir = (ad: string) => k.satirlar.find((s) => s.hucreler[1] === ad);
  assert.deepEqual(satir('Pas yok')?.hucreler, ['1', 'Pas yok', '', '', 'X', '', '']);
  assert.deepEqual(satir('Çap')?.hucreler, ['2', 'Çap', '40 mm', '40,12', '', 'X', '']);
  assert.equal(satir('Çap')?.altlar?.[2], 'sınır 39,95 / 40,05');
  assert.deepEqual(satir('Boy')?.hucreler.slice(3), ['100,1', '', '', '']);
  assert.deepEqual(satir('OP10 Tornalama')?.hucreler.slice(4), ['', '', 'X']);
  assert.ok(k.sutunlar.every((s) => !s.dolacak), 'dolu formda doldurulacak sütun yok');
});

test('kâğıt PDF\'e basılır', async () => {
  const pdf = await satinAlmaFormPdf(gkkFormuKagidi(BOS, BANT, null), await formYaziTipleri());
  assert.equal(Buffer.from(pdf.slice(0, 4)).toString(), '%PDF');
});
