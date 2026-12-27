import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FIHRIST_BICIMLERI, fihristKelimeleri } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import type { VerilenDuzey } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import {
  ORTAK_DOSYA_TURLERI, adAnahtari, adOneki, arsivdeMi, bicimSuzgeci, duzeyCoz, enAzMi, fihristSayilari, firmaKlasorAdi, fiyatliFormlarDuzeyi, formAgacindaMi, formBolumuKlasorAdi, formSablonlariDuzeyi, gorunurMu, kelimeKlasorleri, planSaati, projeKlasorAdi, rfqKlasorAdi, sablonDenetle, siparisKlasorAdi, sistemAdi, toplantiKlasorAdi, toplantiYili, uzantiUyarMi, yetkiKaynagi,
} from './kurallar.ts';
import type { KlasorDugumu } from './kurallar.ts';

// Ağaç: 1 Ortak (özel) > 2 Duyurular > 3 Eski duyurular; 4 Kalite (özel) > 5 Şikayetler (özel).
const agac = new Map<number, KlasorDugumu>([
  [1, { id: 1, ustId: null, ozelYetki: true }],
  [2, { id: 2, ustId: 1, ozelYetki: false }],
  [3, { id: 3, ustId: 2, ozelYetki: false }],
  [4, { id: 4, ustId: null, ozelYetki: true }],
  [5, { id: 5, ustId: 4, ozelYetki: true }],
]);
const KALITE = 10;
const OPERATOR = 11;
const yetkiler = new Map<number, Map<number, VerilenDuzey>>([
  [1, new Map<number, VerilenDuzey>([[KALITE, 'ekler'], [OPERATOR, 'gorur']])],
  [4, new Map<number, VerilenDuzey>([[KALITE, 'yonetir'], [OPERATOR, 'gorur']])],
  [5, new Map<number, VerilenDuzey>([[KALITE, 'yonetir']])],
]);
const rol = (id: number, yonetici = false) => ({ id, yonetici });

test('OD-1 düzeyler sıralıdır: üstteki alttakini içerir, alttaki üsttekini içermez', () => {
  assert.equal(enAzMi('yonetir', 'ekler'), true);
  assert.equal(enAzMi('ekler', 'gorur'), true);
  assert.equal(enAzMi('gorur', 'ekler'), false);
  assert.equal(enAzMi('yok', 'gorur'), false);
});

test('OD-2 miras: özel yetkisiz alt klasör en yakın özel üstün satırlarını alır; özel alt klasör kendi satırını', () => {
  assert.equal(yetkiKaynagi(3, agac), 1);
  assert.equal(yetkiKaynagi(5, agac), 5);
  assert.equal(duzeyCoz(3, agac, yetkiler, [rol(KALITE)]), 'ekler');
  assert.equal(duzeyCoz(5, agac, yetkiler, [rol(OPERATOR)]), 'yok');
});

test('OD-2 kopuk ya da döngülü zincir yetki vermez', () => {
  const bozuk = new Map<number, KlasorDugumu>([[7, { id: 7, ustId: 8, ozelYetki: false }], [8, { id: 8, ustId: 7, ozelYetki: false }]]);
  assert.equal(yetkiKaynagi(7, bozuk), null);
  assert.equal(duzeyCoz(7, bozuk, yetkiler, [rol(KALITE)]), 'yok');
  assert.equal(gorunurMu(7, bozuk, () => 'yonetir'), false);
});

test('OD-3 kişinin düzeyi rollerinin en yükseğidir; yönetici her klasörde yönetir', () => {
  assert.equal(duzeyCoz(4, agac, yetkiler, [rol(OPERATOR), rol(KALITE)]), 'yonetir');
  assert.equal(duzeyCoz(5, agac, yetkiler, [rol(99, true)]), 'yonetir');
  assert.equal(duzeyCoz(1, agac, yetkiler, []), 'yok');
});

test('OD-4 bilinmeyen klasörde düzey yoktur (yönetici için de)', () => {
  assert.equal(duzeyCoz(42, agac, yetkiler, [rol(99, true)]), 'yok');
});

test('OD-5 görünmezlik: üstü görünmeyen klasör, kendi düzeyi olsa da görünmez', () => {
  const duzey = (id: number) => duzeyCoz(id, agac, yetkiler, [rol(OPERATOR)]);
  assert.equal(gorunurMu(3, agac, duzey), true);
  assert.equal(gorunurMu(5, agac, duzey), false);
  const yalnizAlt = new Map<number, Map<number, VerilenDuzey>>([[5, new Map<number, VerilenDuzey>([[OPERATOR, 'gorur']])]]);
  assert.equal(gorunurMu(5, agac, (id) => duzeyCoz(id, agac, yalnizAlt, [rol(OPERATOR)])), false);
});

test('OD-6 ad anahtarı tr-TR küçük harf ve birleşik biçimdir', () => {
  assert.equal(adAnahtari('İSTASYON Iİ'), adAnahtari('istasyon ıi'));
  assert.notEqual(adAnahtari('I'), adAnahtari('i'));
  assert.equal(adAnahtari('  Rapor.pdf '), 'rapor.pdf');
  assert.equal(adAnahtari('ş'), adAnahtari('ş'));
});

describe('kayda bağlı klasör kuralları (kart 3288)', () => {
  test('KK-1 sistem adı: ayırıcı ve denetim karakteri tireye, boşluk teke, 120 karakterde kesilir; boş ad yedeğe düşer', () => {
    assert.equal(sistemAdi('  ORN A/B\\C\tD  ', 'Y'), 'ORN A-B-C-D');
    assert.equal([...sistemAdi('Ş'.repeat(200), 'Y')].length, 120);
    assert.equal(sistemAdi('   ', 'Y'), 'Y');
    assert.equal(sistemAdi('..', 'Y'), 'Y');
    assert.equal(firmaKlasorAdi({ id: 7, kod: null, ad: 'ORN Döküm' }), 'M-7 ORN Döküm');
    assert.equal(firmaKlasorAdi({ id: 7, kod: ' ORN-M7 ', ad: 'ORN Döküm' }), 'ORN-M7 ORN Döküm');
    assert.equal(siparisKlasorAdi({ id: 1, no: 'SS-2026-0001', musteriSiparisNo: ' ', iptal: false }), 'SS-2026-0001');
    assert.equal(projeKlasorAdi({ id: 1, kod: 'ORN-P-1', ad: 'Mil' }), 'ORN-P-1 Mil');
    // 3829: RFQ klasörü numara ve konu; konudaki yol ayırıcısı tireye döner, konusuz ve numarasızda kimlik yedeği.
    assert.equal(rfqKlasorAdi({ id: 4, no: 'RFQ-2026-001', musteriRfqNo: null, konu: 'ORN braket/mil', iptal: false }), 'RFQ-2026-001 · ORN braket-mil');
    assert.equal(rfqKlasorAdi({ id: 4, no: ' ', musteriRfqNo: null, konu: '', iptal: false }), 'RFQ-4');
    // 3902: müşterinin RFQ numarası kendi numaramızdan sonra; konusuz da olur.
    assert.equal(rfqKlasorAdi({ id: 4, no: 'RFQ-2026-001', musteriRfqNo: 'ORN-MR/77', konu: 'ORN braket', iptal: false }), 'RFQ-2026-001 · ORN-MR-77 · ORN braket');
    assert.equal(rfqKlasorAdi({ id: 4, no: 'RFQ-2026-001', musteriRfqNo: 'ORN-MR-77', konu: ' ', iptal: false }), 'RFQ-2026-001 · ORN-MR-77');
  });

  test('KK-5 ad önerisi en yakın sipariş ya da proje klasöründen; sistem dışı ağaçta yok', () => {
    const yol = [{ ad: 'Müşteriler', kaynakTur: 'kok' }, { ad: 'ORN-M1 ORN', kaynakTur: 'firma' }, { ad: 'SS-2026-0001 (PO-1)', kaynakTur: 'siparis' }];
    assert.deepEqual(adOneki(yol), { onek: 'SS-2026-0001', altKlasor: null });
    assert.deepEqual(adOneki([...yol, { ad: 'Çizim ve model', kaynakTur: null }]), { onek: 'SS-2026-0001', altKlasor: 'Çizim-ve-model' });
    assert.deepEqual(adOneki([...yol, { ad: 'ORN-P-1 Mil', kaynakTur: 'proje' }, { ad: 'Üretim', kaynakTur: null }]), { onek: 'ORN-P-1', altKlasor: 'Üretim' });
    assert.equal(adOneki([{ ad: 'Duyurular', kaynakTur: null }]), null);
  });

  test('KK-7 arşivdeki klasörün kendisi ve altı arşivde sayılır; döngü arşivde sayılır', () => {
    const k = new Map([
      [1, { id: 1, ustId: null, ozelYetki: true, arsiv: false }],
      [2, { id: 2, ustId: 1, ozelYetki: false, arsiv: true }],
      [3, { id: 3, ustId: 2, ozelYetki: false, arsiv: false }],
      [4, { id: 4, ustId: 5, ozelYetki: false, arsiv: false }],
      [5, { id: 5, ustId: 4, ozelYetki: false, arsiv: false }],
    ]);
    assert.equal(arsivdeMi(1, k), false);
    assert.equal(arsivdeMi(2, k), true);
    assert.equal(arsivdeMi(3, k), true);
    assert.equal(arsivdeMi(4, k), true);
  });

  test('KK-6 şablon adı tr-TR harf duyarsız tekil', () => {
    assert.equal(sablonDenetle(['Kalite', 'Teklif']), null);
    assert.notEqual(sablonDenetle(['İç', 'iç']), null);
  });
});

describe('plan saati (kart 3390-2)', () => {
  test('tesis saatinde gün adı ve kısa tarih; gece yarısı UTC gününü değil tesis gününü yazar', () => {
    assert.equal(planSaati(new Date('2026-11-17T06:00:00Z')), 'Sal 17.11 09:00');
    assert.equal(planSaati(new Date('2026-11-21T22:30:00Z')), 'Paz 22.11 01:30');
  });
});

describe('Fiyatlı formlar kitlesi (kart 4038; ADR 0030 K3, 4026 a)', () => {
  test('KK-9 fiyat hakkı yoksa satır ne olursa olsun yok; varsa satırdaki düzey, satırı yoksa görür; yönetici yönetir', () => {
    for (const d of ['gorur', 'ekler', 'yonetir', 'yok'] as const) assert.equal(fiyatliFormlarDuzeyi(d, false, false), 'yok', `hakkı alınan ${d} satırıyla görmez`);
    assert.equal(fiyatliFormlarDuzeyi('yok', true, false), 'gorur', 'hakkı sonradan alan, satırı olmayan rol görür');
    assert.equal(fiyatliFormlarDuzeyi('ekler', true, false), 'ekler');
    assert.equal(fiyatliFormlarDuzeyi('yonetir', true, false), 'yonetir');
    assert.equal(fiyatliFormlarDuzeyi('yok', false, true), 'yonetir', 'yönetici her klasörde yönetir');
  });

  test('FS-8 form şablonları (4102-5 b): satırı olmayan görür, satır yükseltir, yönetici yönetir; ağaç üstlerden bulunur', () => {
    assert.equal(formSablonlariDuzeyi('yok', false), 'gorur');
    assert.equal(formSablonlariDuzeyi('ekler', false), 'ekler');
    assert.equal(formSablonlariDuzeyi('yonetir', false), 'yonetir');
    assert.equal(formSablonlariDuzeyi('yok', true), 'yonetir');
    const k = new Map([
      [1, { id: 1, ustId: null, ozelYetki: true, kaynakTur: 'form-sablonlari' }],
      [2, { id: 2, ustId: 1, ozelYetki: false, kaynakTur: 'form-bolumu' }],
      [3, { id: 3, ustId: 2, ozelYetki: true, kaynakTur: null }],
      [4, { id: 4, ustId: null, ozelYetki: true, kaynakTur: 'kok' }],
      [5, { id: 5, ustId: 6, ozelYetki: false, kaynakTur: null }],
      [6, { id: 6, ustId: 5, ozelYetki: false, kaynakTur: null }],
    ]);
    assert.deepEqual([1, 2, 3, 4, 5, 99].map((id) => formAgacindaMi(id, k)), [true, true, true, false, false, false]);
    assert.equal(formBolumuKlasorAdi({ id: 7, ad: 'ORN Kalite / Muayene' }), 'ORN Kalite - Muayene');
    assert.equal(formBolumuKlasorAdi({ id: 7, ad: '  ' }), 'Bölüm 7');
  });

  test('TK-8 toplantı klasörü adı ve yılı (4146)', () => {
    assert.equal(toplantiYili('2026-12-02'), 2026);
    assert.deepEqual(['2026-02-30', '2026-13-01', '26-12-02', '2026-12-2', ''].map(toplantiYili), [null, null, null, null, null]);
    assert.equal(toplantiYili('2028-02-29'), 2028);
    const t = { toplantiId: 41, tarih: '2026-12-02', baslik: 'ORN Gözden / geçirme' };
    assert.equal(toplantiKlasorAdi(t), '2026-12-02 ORN Gözden - geçirme');
    assert.equal(toplantiKlasorAdi(t, true), '2026-12-02 ORN Gözden - geçirme (41)');
    assert.equal(toplantiKlasorAdi({ ...t, baslik: '   ' }), '2026-12-02');
    const uzun = toplantiKlasorAdi({ ...t, baslik: 'x'.repeat(200) }, true);
    assert.ok([...uzun].length <= 120 && uzun.endsWith('(41)'));
  });
});

describe('fihrist (5362)', () => {
  const klasorler = [{ id: 1, ustId: null, ad: 'Müşteriler' }, { id: 2, ustId: 1, ad: 'ORN Işık' }, { id: 3, ustId: 2, ad: 'Teknik resim' }, { id: 4, ustId: 1, ad: 'ORN Boş' }];

  test('OD-42 kabul edilen her uzantı tam bir biçim süzgecine girer; tanınmayan uzantı Diğer\'dedir', () => {
    const bicimleri = (uzanti: string) => FIHRIST_BICIMLERI.filter((b) => { const s = bicimSuzgeci(b); return s.uzantilar.includes(uzanti) === s.icinde; });
    const uzantilar = ['pdf', 'png', 'jpg', 'jpeg', 'jpe', 'jfif', 'webp', 'docx', 'xlsx', 'pptx', 'txt', 'csv', 'step', 'stp', 'iges', 'igs', 'stl', 'dxf'];
    for (const t of ORTAK_DOSYA_TURLERI) assert.ok(uzantilar.some((u) => uzantiUyarMi(`a.${u}`, t)), t);
    for (const u of uzantilar) assert.equal(bicimleri(u).length, 1, u);
    assert.deepEqual(['pdf', 'stp', 'jfif', 'pptx', 'csv', 'xyz', ''].map((u) => bicimleri(u)[0]), ['pdf', 'cizim', 'resim', 'ofis', 'diger', 'diger', 'diger']);
  });

  test('OD-43 kelime yolun her yerinde aranır; tekrar eden kelime bir kez sayılır', () => {
    assert.deepEqual(fihristKelimeleri('  IŞIK  ışık Resim '), ['isik', 'resim']);
    assert.deepEqual(kelimeKlasorleri(klasorler, ['isik', 'resim', 'yok']), [
      { kelime: 'isik', klasorler: [2, 3] }, { kelime: 'resim', klasorler: [3] }, { kelime: 'yok', klasorler: [] },
    ]);
  });

  test('OD-44 sayı ve son yükleme alttan toplanır; süzgeçte uymayan dal düşer, adı uyan boş klasör kalır', () => {
    const sayim = new Map([[2, { dosya: 1, son: '2026-01-01T10:00:00+03:00' }], [3, { dosya: 2, son: '2026-01-01T08:00:00+00:00' }]]);
    const s = (kelimeler: string[], bicim: boolean, m = sayim) => fihristSayilari(klasorler, m, { kelimeler, bicim }).sort((a, b) => a.id - b.id);
    // Zaman metin değil an olarak kıyaslanır: 08:00Z, 10:00+03:00'ten yenidir.
    assert.deepEqual(s([], false)[0], { id: 1, kendi: 0, dosya: 3, klasor: 3, son: '2026-01-01T08:00:00+00:00' });
    assert.equal(s([], false).length, 4);
    assert.deepEqual(s(['bos'], false, new Map()).map((k) => k.id), [1, 4]);
    assert.deepEqual(s(['bos'], true, new Map()), []);
    assert.deepEqual(s([], true).map((k) => k.id), [1, 2, 3]);
  });
});
