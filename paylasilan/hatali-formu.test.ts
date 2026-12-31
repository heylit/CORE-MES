import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HATALI_FORMU_BASLIGI, hataliFormuKagidi, type HataliFormGirdisi } from './hatali-formu.ts';
import { formYaziTipleri } from './pdf/yazi-tipleri-oku.ts';
import { satinAlmaFormPdf } from './satin-alma-form-pdf.ts';

const BANT = { dokNo: 'ORN-FR-02', revTarihi: '01.01.2026', revNo: '01', gizlilik: 'ORN iç', uyari: '' };
const YOK = { kayit: 0, adet: 0, sonZaman: null };
const inceleme = (sira: number, bulgu: string): HataliFormGirdisi['inceleme']['incelemeler'][number] => ({
  sira, kokNeden: 'takim', bulgu, kisiAd: 'ORN-Kaliteci', zaman: '2026-10-30T09:00:00.000Z',
  olcumler: [{ ad: 'Dış çap', istenen: '40 h9', alt: '39,938', ust: '40', olculen: '39,871', sonuc: 'uygun_degil' }, { ad: 'Boy', istenen: null, alt: null, ust: null, olculen: null }],
});
const ACIK: HataliFormGirdisi = {
  kanit: [],
  inceleme: {
    kayit: {
      id: 5, uretimEmri: { id: 7, emirNo: 'ORN-UE-1', parcaNo: 'ORN-1', parcaAd: 'ORN mil' }, isEmri: { id: 70, opNo: 20, ad: 'Tornalama' }, hedefEmir: { id: 8, emirNo: 'ORN-UE-1-K1' },
      kaliteIsEmriId: 80, reworkIsEmriId: 81, hurdaNedeni: { id: 3, kod: 'TK', ad: 'Takım kırılması' }, adet: 2, aciklama: null, kisi: { id: 9, ad: 'ORN-Operatör' }, makine: null,
      zaman: '2026-10-30T08:00:00.000Z', karar: null, kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, arsivde: false,
      lot: { karantina: null, dogan: null, kaynak: null },
    },
    saglam: null, hazirOlculer: [], benzer: { parcaOperasyon: YOK, makineNeden: null }, incelemeler: [], ncrNo: null, kurulKipleri: { rework: 'uyar', kabul: 'uyar', sartli_kabul: 'uyar', hurda: 'uyar', red: 'uyar' },
  },
};
const metin = (x: unknown): string => JSON.stringify(x);

test('4694 açık kayıt: karar kutusu elle doldurulur; bilinmeyen makine, lot, ölçüm ve kanıt uydurulmaz', () => {
  const k = hataliFormuKagidi(ACIK, BANT, null);
  assert.equal(k.baslik, HATALI_FORMU_BASLIGI);
  assert.deepEqual([k.bant, k.kunye], [BANT, [['Üretim emri', 'ORN-UE-1'], ['Hatalı lot', 'Yok'], ['Ayrıldığı tarih', '30.10.2026']]]);
  assert.deepEqual([k.satirlar, k.tabloAlti], [[], 'Ölçüm girilmedi.']);
  const m = metin(k);
  for (const p of ['"para":["Kabul","Şartlı kabul"]', '"para":["Rework","Hurda","Red"]', 'Bilinmiyor', 'Lot numarası yok.', 'Kayıt yok.', 'Eklenmedi.']) assert.ok(m.includes(p), p);
  for (const p of ['Sağlamların lotu', 'NCR no', 'İnceleyen']) assert.ok(!m.includes(p), p);
});

test('4694 kararlı kayıt: son inceleme, lotlar, benzer hatalar, kanıt, karar ve NCR no basılır; eski inceleme basılmaz', () => {
  const i = ACIK.inceleme;
  const g: HataliFormGirdisi = {
    kanit: ['yuzey.jpg'],
    inceleme: {
      ...i, saglam: { lotNo: 'UL-2600001-A', adet: 8 }, ncrNo: 'NCR-2026-0001', incelemeler: [inceleme(1, 'eski bulgu'), inceleme(2, 'uç kırık')],
      benzer: { parcaOperasyon: { kayit: 3, adet: 4, sonZaman: '2026-10-01T08:00:00.000Z' }, makineNeden: YOK },
      kayit: {
        ...i.kayit, makine: { id: 4, kod: 'CNC-04', ad: 'ORN Torna' }, lot: { karantina: 'UL-2600001-H', dogan: null, kaynak: 'UL-2600001' }, karar: 'sartli_kabul',
        kararKisi: { id: 2, ad: 'ORN-Kaliteci' }, kararZamani: '2026-10-31T08:00:00.000Z', kararNotu: 'Çapak alınır', ncrKimlik: 'ncr-1',
      },
    },
  };
  const k = hataliFormuKagidi(g, BANT, null);
  assert.deepEqual(k.satirlar.map((s) => s.hucreler), [['1', 'Dış çap', '40 h9', '39,871', '', 'X', ''], ['2', 'Boy', '', '', '', '', 'X']]);
  assert.equal(k.satirlar[0]?.altlar?.[2], 'sınır 39,938 / 40');
  const m = metin(k);
  for (const p of ['UL-2600001-A', '8 adet', '3 kayıt, 4 adet; son 01.10.2026', 'uç kırık', 'yuzey.jpg', '["Karar","Şartlı kabul"]', '["Şart","Çapak alınır"]', 'NCR-2026-0001', '31.10.2026']) assert.ok(m.includes(p), p);
  for (const p of ['eski bulgu', 'CNC-04, Takım kırılması', '"para"']) assert.ok(!m.includes(p), p);
});

test('5682 kontrol lotundan ayrılan parçanın formunda lotun sırası yazar, bölünmemiş operasyonda satır yoktur', () => {
  const kagit = (kontrolLotu: { sira: number; toplam: number } | null) => metin(hataliFormuKagidi({ ...ACIK, inceleme: { ...ACIK.inceleme, kayit: { ...ACIK.inceleme.kayit, kontrolLotu } } }, BANT, null));
  assert.deepEqual([kagit({ sira: 2, toplam: 3 }).includes('["Kontrol lotu","2 / 3"]'), kagit(null).includes('Kontrol lotu')], [true, false]);
});

test('4694 kâğıt PDF\'e basılır (Türkçe harfler gömülü yazı tipiyle)', async () => {
  const pdf = await satinAlmaFormPdf(hataliFormuKagidi({ ...ACIK, kanit: ['şğıİ.jpg'] }, BANT, null), await formYaziTipleri());
  assert.equal(Buffer.from(pdf.subarray(0, 5)).toString(), '%PDF-');
});

test('4877 kurul imzasındaki kayıt: karar kutusu elle doldurulmaz, birim birim imza ve eksik imza yazar', () => {
  const imza = (kisi: string, yerine = false, aciklama: string | null = null) => ({ kisi, zaman: '2026-10-31T08:00:00.000Z', aciklama, yerine });
  const m = metin(hataliFormuKagidi({
    ...ACIK,
    kurul: {
      karar: 'hurda', ciddiyet: 'Majör', gerekce: 'ORN ölçü', yazan: 'ORN Kaliteci', zaman: '2026-10-30T09:00:00.000Z',
      satirlar: [{ birim: 'kalite', onay: false, hal: 'uygun', imza: imza('ORN Kaliteci') }, { birim: 'uretim', onay: false, hal: 'uygun', imza: imza('ORN Yönetici', true, 'ORN boş birim') },
        { birim: 'kalite-yonetim', onay: true, hal: 'bekliyor', imza: null }],
    },
  }, BANT, null));
  for (const p of ['Kurul imzaları', '["Kalite kontrol","Uygun, ORN Kaliteci, 31.10.2026"]', '["Üretim","Uygun, ORN Yönetici, 31.10.2026; birimin yerine; ORN boş birim"]', '["Müdür (onaylar)","İmzalanmadı"]',
    '["Karar","Hurda; kurul imzasında"]', '["Kararı yazan","ORN Kaliteci"]']) assert.ok(m.includes(p), p);
  assert.ok(!m.includes('"tur":"form"'));
  assert.ok(!metin(hataliFormuKagidi(ACIK, BANT, null)).includes('Kurul imzaları'));
});
