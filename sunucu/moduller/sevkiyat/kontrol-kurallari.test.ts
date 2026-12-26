import assert from 'node:assert/strict';
import { test } from 'node:test';
import { doldurulanMaddeler, durakAnahtari, haberMetni, kapidanAnahtari, maddeFarki, plansizAnahtar, sadeMetinler, yinelenenMadde } from './kontrol-kurallari.ts';

const M = [{ id: 1, metin: 'Etiket' }, { id: 2, metin: 'Belge' }];

test('yinelenen madde: Türkçe harf ve boşluk farkı ayırmaz, dönen ikinci yazımın yeridir', () => {
  assert.equal(yinelenenMadde(['İRSALİYE', 'Koli', 'irsaliye ']), 2);
  assert.equal(yinelenenMadde(['ISI', 'isi']), null);
  assert.deepEqual(sadeMetinler([' a   b ']), ['a b']);
});

test('madde farkı: metni aynı kalan kimliğini korur, düzeltilen madde kaldırılıp yenisi eklenir', () => {
  assert.deepEqual(maddeFarki(M, ['Belge', 'Etiket okunuyor']), { kalan: [{ id: 2, sira: 1 }], yeni: [{ metin: 'Etiket okunuyor', sira: 2 }], kaldirilan: [1] });
  assert.deepEqual(maddeFarki(M, []), { kalan: [], yeni: [], kaldirilan: [1, 2] });
});

test('doldurulan liste: madde kümesi aynıysa sırası önemsizdir; eksik, fazla ya da eski maddeli liste geçmez', () => {
  const isaret = (...x: [number, boolean][]) => x.map(([maddeId, isaretli]) => ({ maddeId, isaretli }));
  assert.deepEqual(doldurulanMaddeler(M, isaret([2, false], [1, true])), [{ metin: 'Etiket', isaretli: true }, { metin: 'Belge', isaretli: false }]);
  for (const x of [isaret([1, true]), isaret([1, true], [3, true]), isaret([1, true], [2, true], [3, true])]) assert.equal(doldurulanMaddeler(M, x), null);
});

test('haber metni: en çok üç madde adıyla, kalanı sayıyla; uzun ad ve madde kısalır, bilinmeyen firma boş kalmaz', () => {
  const g = { firmalar: ['Deneme A', 'Deneme A'], durak: 'Kapı 1', gun: '2026-11-05', irsaliyeler: ['ORN-1', 'ORN-2'] };
  assert.equal(haberMetni({ ...g, eksikler: ['a', 'b', 'c', 'd', 'e'] }), 'Deneme A, Kapı 1 · 05.11.2026 · irsaliye ORN-1, ORN-2\nİşaretlenmeyen 5 madde: a; b; c ve 2 madde daha.');
  assert.equal(haberMetni({ ...g, irsaliyeler: [], eksikler: ['a', 'b', 'c'] }).split('\n')[1], 'İşaretlenmeyen 3 madde: a; b; c.');
  assert.equal(haberMetni({ firmalar: [], durak: null, gun: '2026-11-05', irsaliyeler: [], eksikler: null }), 'Firması yazılmamış sevk · 05.11.2026\nKontrol listesi doldurulmadan teslim edildi.');
  const uzun = haberMetni({ firmalar: ['F'.repeat(200)], durak: 'D'.repeat(200), gun: '2026-11-05', irsaliyeler: Array.from({ length: 30 }, (_, i) => `ORN-IRS-${String(i)}`), eksikler: Array.from({ length: 30 }, () => 'm'.repeat(120)) });
  assert.ok(uzun.length < 520, String(uzun.length));
  assert.match(uzun, /…/);
});

test('teslim anahtarı: aynı araç, gün, sefer ve nokta birleşir; ikinci sefer, noktasız iş, aktarmanın alışı, plansız iş ve firmasız kalem ayrılır', () => {
  assert.equal(durakAnahtari('2026-11-05', 3, 7, false, 1, 1), durakAnahtari('2026-11-05', 3, 7, false, 2, 1));
  const hepsi = [
    durakAnahtari('2026-11-05', 3, 7, false, 1, 1), durakAnahtari('2026-11-06', 3, 7, false, 1, 1), durakAnahtari('2026-11-05', 4, 7, false, 1, 1), durakAnahtari('2026-11-05', 3, 7, true, 1, 1),
    durakAnahtari('2026-11-05', 3, null, false, 7, 1), durakAnahtari('2026-11-05', 3, null, false, 8, 1), durakAnahtari('2026-11-05', 3, 7, false, 1, 2), plansizAnahtar('2026-11-05', 7),
    kapidanAnahtari('2026-11-05', 7, 1), kapidanAnahtari('2026-11-05', null, 7), kapidanAnahtari('2026-11-05', null, 8),
  ];
  assert.equal(new Set(hepsi).size, hepsi.length);
  assert.equal(durakAnahtari('2026-11-05', 3, 7, false, 1, 1), 'durak:2026-11-05:3:7', 'ilk seferin anahtarı yazılmış kayıtlarla aynı kalır');
  assert.equal(kapidanAnahtari('2026-11-05', 7, 1), kapidanAnahtari('2026-11-05', 7, 2));
});
