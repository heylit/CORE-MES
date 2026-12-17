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
  kart: [{ ad: 'Kod', deger: 'ORN-HM-1' }, { ad: 'Tolerans', deger: 'h9' }],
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
  assert.deepEqual(maddeler.map((s) => s.hucreler.slice(0, 2)), [['1', 'İrsaliye uyumlu'], ['2', 'Sertifika var'], ['3', 'Pas yok']]);
  assert.ok(maddeler.every((s) => s.hucreler.slice(2).every((h) => h === '')), 'boş formda işaret yok');
  assert.ok(k.sutunlar.slice(2).every((s) => s.dolacak), 'işaret sütunları doldurulacak');
  const m = metin(k);
  for (const parca of ['Talep ve kabul sınırı', 'Kartın sınırı (daraltma yok)', 'Tolerans', 'Ölçümler', 'Sonuç', 'GKK yapan', 'İmza']) assert.ok(m.includes(parca), parca);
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
  assert.deepEqual(k.satirlar.find((s) => s.hucreler[0] === '1')?.hucreler.slice(2), ['', 'X', '']);
  const m = metin(k);
  for (const parca of ['Siparişsiz giriş', 'ORN not', 'NCR-1', 'ORN-Kaliteci', '30.10.2026']) assert.ok(m.includes(parca), parca);
});

test('kâğıt PDF\'e basılır', async () => {
  const pdf = await satinAlmaFormPdf(gkkFormuKagidi(BOS, BANT, null), await formYaziTipleri());
  assert.equal(Buffer.from(pdf.slice(0, 4)).toString(), '%PDF');
});
