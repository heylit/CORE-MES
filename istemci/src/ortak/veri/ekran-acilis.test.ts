import { describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { EN_UZUN_MS, TOPLU_EN_COK, gonder, olcuAcik, olcucuKur, onbellegeBagla, rotaSablonu } from './ekran-acilis.ts';

describe('ekran açılış ölçücüsü (4625)', () => {
  it('otomatik tarayıcı (webdriver) ölçü yazmaz; insan tarayıcısında ve bilinmeyende açık', () => {
    expect(olcuAcik({ webdriver: true })).toBe(false);
    expect(olcuAcik({ webdriver: false })).toBe(true);
    expect(olcuAcik(undefined)).toBe(true);
  });

  it('rota şablonu: sayı ve uuid ":id" olur, sorgu ve parça atılır', () => {
    expect(rotaSablonu('/uretim-emirleri/120?sekme=a#x')).toBe('/uretim-emirleri/:id');
    expect(rotaSablonu('/stok/3f2b8c1e-1a2b-4c3d-8e9f-0123456789ab/hareket')).toBe('/stok/:id/hareket');
    expect(rotaSablonu('/')).toBe('/');
    expect(rotaSablonu('/ayarlar')).toBe('/ayarlar');
  });

  it('istek bitince tamam, ağdan geldiği için önbellek değil; geçişten önceki istek sayılmaz', () => {
    let t = 0;
    const o = olcucuKur(() => t);
    o.sorguBasladi('eski');
    o.gecis('/stok');
    o.sorguBasladi('a');
    o.sorguBasladi('b');
    t = 300; o.sorguBitti('a', false); o.kare();
    expect(o.bosalt()).toEqual([]);
    o.sorguBitti('eski', true);
    t = 450; o.sorguBitti('b', false); o.kare();
    expect(o.bosalt()).toEqual([{ rota: '/stok', sureMs: 450, sonuc: 'tamam', onbellek: false }]);
  });

  it('istek hatası "hata"; istek yoksa ilk karede önbellek; bitmeden başka rotaya geçiş "terk"; aynı rota yeni ölçü başlatmaz', () => {
    let t = 0;
    const o = olcucuKur(() => t);
    o.gecis('/a'); o.sorguBasladi('x'); t = 100; o.sorguBitti('x', true); o.kare();
    o.gecis('/b'); t = 116; o.kare();
    o.gecis('/c'); o.sorguBasladi('y'); t = 900; o.gecis('/c?s=1'); t = 1000; o.gecis('/d');
    expect(o.bosalt()).toEqual([
      { rota: '/a', sureMs: 100, sonuc: 'hata', onbellek: false },
      { rota: '/b', sureMs: 16, sonuc: 'tamam', onbellek: true },
      { rota: '/c', sureMs: 884, sonuc: 'terk', onbellek: false },
    ]);
  });

  it('30 sn dolunca zaman aşımı; dolmadan çağrılırsa bir şey yazmaz', () => {
    let t = 0;
    const o = olcucuKur(() => t);
    o.gecis('/yavas'); o.sorguBasladi('z');
    t = EN_UZUN_MS - 1; o.zamanAsimi();
    expect(o.bosalt()).toEqual([]);
    t = EN_UZUN_MS + 5; o.zamanAsimi();
    expect(o.bosalt()).toEqual([{ rota: '/yavas', sureMs: EN_UZUN_MS, sonuc: 'zaman-asimi', onbellek: false }]);
  });

  it('gönderim 20lik toplu; gönderim hatası yutulur, kuyruk boşalır', async () => {
    let t = 0;
    const o = olcucuKur(() => t);
    for (let i = 0; i < 25; i++) { o.gecis(`/s${String(i)}`); t += 10; o.kare(); }
    const gonderici = vi.fn(() => Promise.reject(new Error('ağ yok')));
    gonder(o, gonderici);
    await Promise.resolve();
    expect(gonderici.mock.calls.map((c) => (c as unknown as [unknown[]])[0].length)).toEqual([TOPLU_EN_COK, 5]);
    expect(o.bosalt()).toEqual([]);
  });

  it('sorgu önbelleği olayları: başlayan ve biten istek ölçüyü kapatır', async () => {
    let t = 0;
    const o = olcucuKur(() => t);
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const durdur = onbellegeBagla(o, istemci.getQueryCache(), (f) => { f(); });
    o.gecis('/liste');
    t = 0;
    await istemci.fetchQuery({ queryKey: ['liste'], queryFn: () => { t = 250; return Promise.resolve([1]); } });
    expect(o.bosalt()).toEqual([{ rota: '/liste', sureMs: 250, sonuc: 'tamam', onbellek: false }]);
    o.gecis('/bozuk');
    await istemci.fetchQuery({ queryKey: ['bozuk'], queryFn: () => Promise.reject(new Error('500')) }).catch(() => undefined);
    expect(o.bosalt().map((x) => x.sonuc)).toEqual(['hata']);
    durdur();
  });
});
