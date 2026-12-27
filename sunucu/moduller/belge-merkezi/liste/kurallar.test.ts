import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bagDegeri, degerleriKes, grupSayilari, kisiSayilari, secimdenBagKosulu } from './kurallar.ts';

test('CZ-42 grup sayısı: arşivdeki belge yalnız Arşiv\'de, etkin belge hem Tümü\'nde hem kendi grubunda sayılır; 3B model bağına göre ayrılır', () => {
  const s = grupSayilari([
    { tur: 'teknik-resim', aktif: true, makine: false, n: 3 }, { tur: 'teknik-resim', aktif: false, makine: false, n: 5 },
    { tur: '3b-model', aktif: true, makine: true, n: 2 }, { tur: '3b-model', aktif: true, makine: false, n: 4 },
    { tur: 'rapor', aktif: true, makine: false, n: 1 }, { tur: 'kroki', aktif: true, makine: false, n: 1 },
  ]);
  assert.deepEqual(s.gruplar, { tumu: 11, 'teknik-resim': 3, '3b-model': 6, fotograf: 0, diger: 2, arsiv: 5 });
  assert.deepEqual(s.modeller, { malzeme: 4, makine: 2 });
  assert.equal(s.digerler.rapor, 1);
  assert.equal(s.digerler.sertifika, 0);
});

test('CZ-46 bağ seçimi: malzeme ve makine kimliğiyle, ötekiler modülüyle, bağsız ayrı; değer yazımı seçimle aynıdır', () => {
  const degerler = [bagDegeri('malzemeler', 12), bagDegeri('istasyonlar', 3), bagDegeri('rota', null), bagDegeri(null, null)];
  assert.deepEqual(degerler, ['malzemeler:12', 'istasyonlar:3', 'rota', 'yok']);
  assert.deepEqual(secimdenBagKosulu({ haric: true, degerler }), { haric: true, malzemeler: [12], istasyonlar: [3], moduller: ['rota'], bagsiz: true });
});

test('CZ-45 kişi sayısı: aynı kişi açan, düzenleyen ve yükleyen olsa da belge bir kez; defterde satır varsa yalnız defter geçer', () => {
  const belgeler = [
    { id: 1, acanId: 7, yukleyenId: 7, zamandanDuzenleyenId: 7 },
    { id: 2, acanId: 7, yukleyenId: 8, zamandanDuzenleyenId: 9 },
    { id: 3, acanId: 7, yukleyenId: null, zamandanDuzenleyenId: 9 },
  ];
  // 2: defterde yalnız açılış satırı var, zamandan bulunan kişi sayılmaz. 3: defterde yok, zamandan bulunan sayılır.
  assert.deepEqual([...kisiSayilari(belgeler, new Map<number, number | null>([[1, 7], [2, null]]))], [[7, 3], [8, 1], [9, 1]]);
});

test('CZ-46 değer listesi 100 ile sınırlı; seçili değer sınırın dışında, metne uymaz ya da sayısı sıfır olsa da gelir; fazla yalnız gösterilmeyen uyan değerdir', () => {
  const sirali = Array.from({ length: 103 }, (_, i) => ({ deger: `d${String(i)}`, sayi: i + 1 }));
  const hepsi = degerleriKes(sirali, [], () => true);
  assert.deepEqual([hepsi.gosterilen.length, hepsi.fazla], [100, 3]);
  const secili = degerleriKes(sirali, ['d102', 'd5', 'silinmis'], () => true);
  assert.deepEqual(secili.gosterilen.slice(100), [{ deger: 'd102', sayi: 103 }, { deger: 'silinmis', sayi: 0 }]);
  assert.equal(secili.fazla, 2);
  const metinli = degerleriKes(sirali, ['d102'], (d) => d === 'd1');
  assert.deepEqual([metinli.gosterilen.map((d) => d.deger), metinli.fazla], [['d1', 'd102'], 0]);
});
