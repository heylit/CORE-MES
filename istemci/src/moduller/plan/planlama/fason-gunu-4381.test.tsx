import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { MaliyetSayfasi } from './maliyet/asil/MaliyetSayfasi.tsx';
import { fasonIsleri, isTanimlari, maliyetBaglami, takvimKur } from './maliyet/kurallar.ts';
import { ornekCalisma } from './maliyet/test-verisi.ts';
import { fasonSatirlari, kayitliPlan } from './siparis/kurallar.ts';
import { calismaKur } from './siparis/test-veri.ts';
import { fasonAdimGunu, type PlanlamaCalismasi } from './tipler.ts';

// 4381 a: fasonun dönüş günü adımındır (engine.betik donusGunu); firmanın kendi süresi sayılmaz.
afterEach(cleanup);
const ayarla = (c: PlanlamaCalismasi, gun: number | null) => { (c.w as Record<string, unknown>)['fasonGun'] = gun; return c; };

describe('4381: fason dönüş günü adım başına', () => {
  it('sıra: adımın günü, hemen çıkan hattın günü, ayar, 7; olayın ek günü üstüne', () => {
    expect(fasonAdimGunu(15, { sureGun: 9 }, 3)).toBe(15);
    expect(fasonAdimGunu(undefined, { sureGun: 9 }, 3)).toBe(3);
    expect(fasonAdimGunu(null, { sureGun: 9, hemen: true }, 3)).toBe(9);
    expect(fasonAdimGunu(0, null, null)).toBe(7);
    expect(fasonAdimGunu(-2, { sureGun: 9 }, 'x')).toBe(7);
    expect(fasonAdimGunu(4, { sureGun: 9, ekGun: 2 }, 3)).toBe(6);
  });

  it('sipariş termin tahmini adımın günüyle; firmanın süresi tahmini değiştirmez, gün yoksa ayar', () => {
    const tahmin = (adimGunu: number | null, firmaGunu: number, ayar: number | null) => {
      const c = ayarla(calismaKur((x) => {
        const a2 = x.D.urunler[0]!.rota[1] as Record<string, unknown>;
        if (adimGunu !== null) a2['fasonGun'] = adimGunu;
        x.D.fasoncular[0]!.sureGun = firmaGunu;
      }), ayar);
      const L = fasonSatirlari(c, kayitliPlan(c)!);
      return L[0]!.tahmini - L[0]!.r.S;
    };
    const t3 = tahmin(3, 2, null), t5 = tahmin(5, 2, null), t9 = tahmin(9, 2, null);
    expect(t9 - t5).toBeCloseTo(2 * (t5 - t3));
    expect(t5 - t3).toBeGreaterThan(0);
    expect(tahmin(5, 40, null)).toBe(t5);
    expect(tahmin(null, 40, 3)).toBe(t3);
    expect(tahmin(null, 2, null)).toBe(tahmin(7, 2, null));
  });

  it('maliyet fason planı: adımın günü; gecikme olayı ek gün olarak sayılır, fasoncu kaydı değişmez', () => {
    const tahmin = (adimGunu: number | null, olay: number | null) => {
      const c = ornekCalisma();
      const r20 = c.D.urunler[0]!.rota![1] as Record<string, unknown>;
      if (adimGunu !== null) r20['fasonGun'] = adimGunu;
      if (olay !== null) c.olaylar.push({ tip: 'fason', f: 'F1', gun: olay });
      const x = fasonIsleri(c, isTanimlari(c, takvimKur(c)))[0]!;
      expect(c.D.fasoncular?.[0]).toEqual({ id: 'F1', ad: 'Deneme kaplama', fiyat: 5, sureGun: 2, kapasite: 1 });
      return x.tahmini - x.r.S;
    };
    const t4 = tahmin(4, null), t7 = tahmin(7, null);
    expect(t7).toBeGreaterThan(t4);
    expect(tahmin(4, 3)).toBe(t7);
    expect(tahmin(null, null)).toBe(t7);
  });

  it('maliyet sayfasının fason fiyatları tablosunda firmanın süresi yok', () => {
    const c = ornekCalisma();
    render(<QueryClientProvider client={new QueryClient()}><BildirimSaglayici><MemoryRouter><MaliyetSayfasi c={c} b={maliyetBaglami(c)} para yaz={() => true} kim="deneme" git={() => undefined} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
    const tablo = screen.getAllByRole('table').find((t) => t.querySelector('th')?.textContent === 'Fasoncu');
    expect([...(tablo?.querySelectorAll('th') ?? [])].map((h) => h.textContent)).toEqual(['Fasoncu', 'Fiyat', 'Taşıma']);
    expect(tablo?.textContent).not.toContain('gün');
  });

  it('fason fiyatları: satın alınmayan motor hatları (bekleme, dış kontrol) yok, firması belirlenmemiş hat fiyatlanır', () => {
    const c = ornekCalisma();
    c.D.fasoncular = [...(c.D.fasoncular ?? []), { id: '~belirsiz', ad: 'Firma belirlenmedi' }, { id: '~dis-kontrol', ad: 'Dış kontrol' }, { id: '~bekleme', ad: 'Bekleme' }, { id: 'F9', ad: 'Deneme muayene', satinAlinmaz: true }];
    render(<QueryClientProvider client={new QueryClient()}><BildirimSaglayici><MemoryRouter><MaliyetSayfasi c={c} b={maliyetBaglami(c)} para yaz={() => true} kim="deneme" git={() => undefined} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
    const tablo = screen.getAllByRole('table').find((t) => t.querySelector('th')?.textContent === 'Fasoncu');
    const adlar = [...(tablo?.querySelectorAll('tbody tr td:first-child b') ?? [])].map((b) => b.textContent);
    expect(adlar).toEqual(['Deneme kaplama', 'Firma belirlenmedi']);
  });
});
