import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { BakiyeSatiri, Konum, KonumAyrintiCevabi, KonumlarCevabi } from '#paylasilan/sozlesme/stok.ts';
import { beklemeMetni } from './gorunum.ts';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

// Saat sabit (4155): tarih, "bugün" ve "x dakika önce" beklentileri gece yarısı, ay ya da yıl başında kaymaz. Yalnız Date sahtedir.
const SABIT_AN = Date.parse('2026-03-04T10:00:00+03:00');
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(SABIT_AN); });
afterEach(() => { vi.useRealTimers(); });

// 2224: konumdaki malzeme ve bekleme süresi. "Bu konumda" konuma gelişten, "Depoya ilk giriş" FIFO zamanından yazılır; geliş
// bilinmiyorsa "—" (sıfır uydurulmaz).
const GUN = 86_400_000;
const once = (gun: number): string => new Date(SABIT_AN - gun * GUN).toISOString();
const BAKIYE: BakiyeSatiri = {
  id: 1, malzemeId: 901, malzemeAd: 'Deneme sac', konumId: 5, konumKod: 'D-Z1', partiId: null, partiEtiketi: null, miktar: '3',
  ilkGiris: once(40), ambalaj: null, statuId: null, konumaGelis: once(3),
};

describe('Konumdaki malzemeler (2224)', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it('bekleme metni gün, saat, dakika; geliş yoksa çizgi', () => {
    const simdi = Date.parse('2026-11-07T12:00:00Z');
    expect(beklemeMetni('2026-11-04T11:00:00Z', simdi)).toBe('3 gün');
    expect(beklemeMetni('2026-11-07T07:30:00Z', simdi)).toBe('4 sa');
    expect(beklemeMetni('2026-11-07T11:51:00Z', simdi)).toBe('9 dk');
    expect(beklemeMetni(null, simdi)).toBe('—');
    expect(beklemeMetni(undefined, simdi)).toBe('—');
  });

  it('Bütün konumlar: tek satırlı kayan tablo, Kod solda yapışık', async () => {
    const k = { id: 7, kod: 'A-01-02', tur: 'raf_gozu', ad: 'Deneme raf gözü uzun adlı', depoId: 1, depoKod: 'ANA', haritaGozId: null, haritaAlanId: null, satirSayisi: 2, sonSayim: null } as unknown as Konum;
    sunucuKur(OKUYUCU, { 'GET /stok/konumlar': () => json(200, { satirlar: [k], toplam: 1, sayfa: 1, sayfaBoyu: 50 } as KonumlarCevabi) });
    ac('/stok/konumlar');
    fireEvent.click(await screen.findByRole('tab', { name: /^Konumlar/ }));
    const tablo = await screen.findByRole('table', { name: 'Konumlar' });
    await within(tablo).findByText('A-01-02');
    expect(tablo.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    expect(within(tablo).getByRole('columnheader', { name: /^Kod/ }).classList.contains('tc-tablo-sabit-sol')).toBe(true);
    expect(within(tablo).getByText('Deneme raf gözü uzun adlı').closest('.tc-tablo-kes')?.getAttribute('title')).toBe('Deneme raf gözü uzun adlı');
  });

  // 4604: "Konumdaki malzemeler" görünümü kalktı; Konumlar tablosu konumun ilk malzemesini ve sayısını taşır (depo-konumlar.test).

  it('konum ayrıntısında "Bu konumda" konuma gelişten, "Depoya ilk giriş" ayrı sütunda', async () => {
    const ayrinti: KonumAyrintiCevabi = {
      konum: { id: 5, kod: 'D-Z1', tur: 'depo_zemini', ad: null, depoId: 1, depoKod: 'ANA', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: null, haritaAlanId: null, surum: 1 },
      raf: null, bakiyeler: [BAKIYE], haritaYeri: null, zemin: null, pasif: null, sonHareketId: 90,
    };
    sunucuKur(OKUYUCU, { 'GET /stok/konumlar/5': () => json(200, ayrinti) });
    ac('/stok/konumlar/5');
    const tablo = await screen.findByRole('table', { name: 'Gözdeki stok' });
    expect(tablo.closest('.tc-tablo-kap')?.hasAttribute('data-kaydir')).toBe(true);
    expect(within(tablo).getByRole('columnheader', { name: /^Malzeme/ }).classList.contains('tc-tablo-sabit-sol')).toBe(true);
    expect(within(tablo).getByRole('columnheader', { name: 'Bu konumda' })).toBeTruthy();
    expect(within(tablo).getByRole('columnheader', { name: 'Depoya ilk giriş' })).toBeTruthy();
    expect(within(tablo).getByText('3 gün')).toBeTruthy();
  });
});
