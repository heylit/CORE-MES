import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEGERLENDIRME_ILETILERI, anlikPuan, degerlendirmeBekliyorMu, degerlendirmeReddi, donemBasi, kaliteOnerisi, siparisPuani, terminOnerisi,
} from './siparis-degerlendirme-kurallar.ts';

const hepsi = (v: boolean) => ({ fiyat: v, vade: v, termin: v, kalite: v, dfYok: v });

test('4509 siparisPuani: hepsi Uygun 100, hepsi Uygun değil 0 (null değil), karışık ağırlık toplamı 10/10/35/35/10', () => {
  assert.equal(siparisPuani(hepsi(true)), 100);
  assert.equal(siparisPuani(hepsi(false)), 0);
  assert.equal(siparisPuani({ ...hepsi(true), termin: false }), 65);
  assert.equal(siparisPuani({ ...hepsi(true), kalite: false }), 65);
  assert.equal(siparisPuani({ ...hepsi(false), fiyat: true }), 10);
  assert.equal(siparisPuani({ ...hepsi(false), vade: true, dfYok: true }), 20);
});

test('4509 degerlendirmeReddi: Uygun değil varsa not zorunlu; not 2000 sınırı', () => {
  assert.equal(degerlendirmeReddi(hepsi(true), ''), null);
  assert.equal(degerlendirmeReddi({ ...hepsi(true), dfYok: false }, '  '), DEGERLENDIRME_ILETILERI.notGerekli);
  assert.equal(degerlendirmeReddi({ ...hepsi(true), dfYok: false }, 'ORN not'), null);
  assert.equal(degerlendirmeReddi(hepsi(true), 'x'.repeat(2001)), DEGERLENDIRME_ILETILERI.notUzun);
  assert.equal(degerlendirmeReddi(hepsi(true), 'x'.repeat(2000)), null);
});

test('4509 degerlendirmeBekliyorMu: tam teslim evet; kısmi hayır; Kalanı kapat teslimli evet, teslimsiz hayır; iptal, eski (beklenmez) ve değerlendirilmiş hayır', () => {
  const s = { beklenir: true, iptal: false, degerlendirildi: false, teslimDurumu: 'tamam' as const, kapatildi: false };
  assert.equal(degerlendirmeBekliyorMu(s), true);
  assert.equal(degerlendirmeBekliyorMu({ ...s, teslimDurumu: 'kismi' }), false);
  assert.equal(degerlendirmeBekliyorMu({ ...s, teslimDurumu: 'kismi', kapatildi: true }), true);
  assert.equal(degerlendirmeBekliyorMu({ ...s, teslimDurumu: 'bekleniyor', kapatildi: true }), false);
  assert.equal(degerlendirmeBekliyorMu({ ...s, iptal: true }), false);
  assert.equal(degerlendirmeBekliyorMu({ ...s, beklenir: false }), false, 'göç öncesi sipariş');
  assert.equal(degerlendirmeBekliyorMu({ ...s, degerlendirildi: true }), false);
});

test('4509 öneriler: son teslim <= termin Uygun, sonra Uygun değil, termin ya da teslim yoksa boş; kalite sorunsuz Uygun, sorunlu Uygun değil, yoksa boş', () => {
  assert.equal(terminOnerisi('2026-12-10', '2026-12-10'), true);
  assert.equal(terminOnerisi('2026-12-09', '2026-12-10'), true);
  assert.equal(terminOnerisi('2026-12-11', '2026-12-10'), false);
  assert.equal(terminOnerisi('2026-12-11', null), null);
  assert.equal(terminOnerisi(null, '2026-12-10'), null);
  assert.equal(kaliteOnerisi('sorunsuz'), true);
  assert.equal(kaliteOnerisi('kismi_sorun'), false);
  assert.equal(kaliteOnerisi('red_iade'), false);
  assert.equal(kaliteOnerisi(null), null);
});

test('4509 anlikPuan: son 12 ayın ham ortalaması ve sayısı; eski kayıt girmez; kayıt yoksa null (0 değil)', () => {
  assert.equal(donemBasi('2026-12-16', 12), '2025-12-16');
  assert.equal(donemBasi('2024-02-29', 12), '2023-02-28');
  assert.equal(donemBasi('2026-03-31', 1), '2026-02-28');
  assert.equal(anlikPuan([], '2026-12-16', 12), null);
  assert.deepEqual(anlikPuan([{ puan: 100, gun: '2026-12-01' }, { puan: 65, gun: '2026-06-01' }], '2026-12-16', 12), { puan: 82.5, siparisSayisi: 2 });
  assert.deepEqual(anlikPuan([{ puan: 0, gun: '2026-01-01' }, { puan: 100, gun: '2025-12-16' }], '2026-12-16', 12), { puan: 0, siparisSayisi: 1 }, 'dönem başı günü dışarıda');
  assert.equal(anlikPuan([{ puan: 40, gun: '2025-01-01' }], '2026-12-16', 12), null);
  assert.deepEqual(anlikPuan([{ puan: 10, gun: '2026-12-16' }, { puan: 35, gun: '2026-12-16' }, { puan: 0, gun: '2026-12-15' }], '2026-12-16', 12), { puan: 15, siparisSayisi: 3 }, 'yuvarlama yok');
});
