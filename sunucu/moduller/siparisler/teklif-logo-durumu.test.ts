import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { teklifLogoDurumu, teklifLogoDurumuGider } from './kurallar.ts';

// 4636 A: Logo'ya gitmiş teklif sürümünün Logo'da olması gereken onay durumu ve gönderilip gönderilmeyeceği (saf kural).
const sonra = (dk: number): Date => new Date(Date.UTC(2026, 0, 20, 9) + dk * 60_000);

describe('4636 A kuralı: istenen Logo durumu', () => {
  const t = (durum: Parameters<typeof teklifLogoDurumu>[0]['durum'], kabulSurumu: number | null = null, sonSurum = 1) => ({ durum, kabulSurumu, sonSurum });
  test('TD-K1 kabul edilen sürüm 4, eskisi 2, sonrakisi 1; red bütün sürümler 2; eski sürüm 2; siparişe dönmüş yazılmaz', () => {
    assert.deepEqual([1, 2, 3].map((n) => teklifLogoDurumu(t('kabul', 2, 3), n)), [2, 4, 1]);
    assert.deepEqual([1, 2].map((n) => teklifLogoDurumu(t('red', null, 2), n)), [2, 2]);
    assert.deepEqual([1, 2].map((n) => teklifLogoDurumu(t('verildi', null, 2), n)), [2, 1]);
    assert.equal(teklifLogoDurumu(t('siparis', 1, 1), 1), null);
  });
  test('TD-K2 gider mi: aynıysa (boş 1 sayılır) gitmez; gönderimdeyken yinelenmez; eşikten önceki 2 gitmez, 4 gider', () => {
    const esik = new Date('2026-01-01T00:00:00Z');
    const once = new Date('2025-12-31T00:00:00Z');
    const g = (istenen: 1 | 2 | 4 | null, gonderilen: 1 | 2 | 4 | null = null, gonderiliyor: 1 | 2 | 4 | null = null, nedenZamani: Date | null = sonra(0)) =>
      teklifLogoDurumuGider({ istenen, gonderilen, gonderiliyor, nedenZamani }, esik);
    assert.equal(g(1), false);
    assert.equal(g(1, 4), true);
    assert.equal(g(4), true);
    assert.equal(g(4, null, 4), false);
    assert.equal(g(2, null, null, once), false);
    assert.equal(g(4, null, null, once), true);
    assert.equal(g(null), false);
  });
});

