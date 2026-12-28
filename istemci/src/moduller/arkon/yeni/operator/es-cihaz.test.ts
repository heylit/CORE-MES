import { describe, expect, it } from 'vitest';
import { eylemiGeriAl, gitmemisKayitVar, sonucIletisiIsi, uzakHal, uzakKayitMi } from './es-cihaz.ts';
import type { Is, Pkg, Result } from './tipler.ts';

// 4721: aynı istasyondaki öteki cihazın sayımı ve durumu. Kimlikler uydurmadır.

const is = (ek: Record<string, unknown> = {}) => ({ no: 'ORN-1', state: 'running', good: 1, scrap: 0, pkg: { id: 'p1', tmi: { saglam: 1 } }, ...ek }) as unknown as Is;
const paket = (tmi: Record<string, unknown>) => ({ id: 'p1', tmi }) as unknown as Pkg;
const sonuc = (ek: Record<string, unknown> = {}) => ({ id: 'p1', state: 'running', good: 1, scrap: 0, ...ek }) as unknown as Result;

describe('öteki cihazın bildirimi', () => {
  it('yalnız bu ekrandaki işin sonuç iletisi okutur', () => {
    expect(sonucIletisiIsi({ type: '$db', store: 'results', id: 'p1' }, ['p1', 'p2'])).toBe('p1');
    expect(sonucIletisiIsi({ type: '$merged', store: 'results', id: 'p2' }, ['p1', 'p2'])).toBe('p2');
    expect(sonucIletisiIsi({ type: '$db', store: 'results', id: 'p9' }, ['p1'])).toBeNull();
    expect(sonucIletisiIsi({ type: '$db', store: 'pkgs', id: 'p1' }, ['p1'])).toBeNull();
    expect(sonucIletisiIsi({ type: 'progress', store: 'results', id: 'p1' }, ['p1'])).toBeNull();
  });
  it('sayım ve durum kaydı: kendi satırımız, başka istasyon ve başka tür okutmaz', () => {
    expect(uzakKayitMi('counts', { machine: 'IST-1' }, 'IST-1')).toBe(true);
    expect(uzakKayitMi('events', null, 'IST-1')).toBe(true);
    expect(uzakKayitMi('counts', { machine: 'IST-1', cid: 'c1' }, 'IST-1')).toBe(false);
    expect(uzakKayitMi('counts', { machine: 'IST-2' }, 'IST-1')).toBe(false);
    expect(uzakKayitMi('calls', { machine: 'IST-1' }, 'IST-1')).toBe(false);
  });
  it('gitmemiş kayıt işe göredir; karar bekleyen (reddedilmiş) kayıt beklenmez', () => {
    const k = (durum: string, tur = 'counts', pkgId = 'p1') => [{ tur, durum, satir: { pkgId } }];
    expect(gitmemisKayitVar(k('bekliyor'), 'p1')).toBe(true);
    expect(gitmemisKayitVar(k('gonderiliyor', 'events'), 'p1')).toBe(true);
    expect(gitmemisKayitVar(k('karar'), 'p1')).toBe(false);
    expect(gitmemisKayitVar(k('bekliyor', 'counts', 'p2'), 'p1')).toBe(false);
    expect(gitmemisKayitVar(k('bekliyor', 'calls'), 'p1')).toBe(false);
  });
});

describe('uzak hâl', () => {
  it('öteki cihaz hazırlığı durdurunca ya da sürdürünce bu ekran da ona geçer; üretime geçilince duruş düşer', () => {
    const duran = paket({ hal: 'queued', hazirlikDurusu: { neden: 'D-01', at: 5 } });
    expect(uzakHal(is({ state: 'setup' }), sonuc({ state: 'setup' }), duran)).toMatchObject({ state: 'setup', hazirlikDurdu: true });
    expect(uzakHal(is({ state: 'queued' }), null as unknown as Result, duran)).toMatchObject({ state: 'setup', hazirlikDurdu: true });
    const durmus = is({ state: 'setup', hazirlikDurdu: true });
    expect(uzakHal(durmus, sonuc({ state: 'setup' }), paket({ hal: 'queued' }))).toMatchObject({ state: 'setup', hazirlikDurdu: false });
    expect(uzakHal(durmus, sonuc({ state: 'running' }), paket({ hal: 'running' }))).toMatchObject({ state: 'running', hazirlikDurdu: false });
  });
  it('sağlam sonuç ile sunucu sayısının büyüğüdür; durum, hurda ve hatalı sayısı gelir', () => {
    const y = uzakHal(is({ state: 'queued', good: 0 }), sonuc({ good: 2, scrap: 1 }), paket({ saglam: 4, hatali: 3 }));
    expect(y).toMatchObject({ state: 'running', good: 4, scrap: 1, pkg: { id: 'p1', tmi: { saglam: 4, hatali: 3 } } });
    expect(uzakHal(is(), sonuc({ good: 5 }), paket({ saglam: 4 })).good).toBe(5);
  });
  it('öteki cihazın düzeltmesi sayıyı düşürür', () => {
    expect(uzakHal(is({ good: 4 }), sonuc({ good: 3 }), paket({ saglam: 3 })).good).toBe(3);
  });
  it('sonuç belgesi yoksa durum kalır, sayı sunucununkinin altında kalmaz', () => {
    expect(uzakHal(is({ good: 1 }), null, paket({ saglam: 2 }))).toMatchObject({ state: 'running', good: 2 });
    expect(uzakHal(is({ good: 1 }), null, null)).toMatchObject({ state: 'running', good: 1 });
  });
  it('emir CORE’da bittiyse eski sonuç işi yeniden açmaz', () => {
    expect(uzakHal(is(), sonuc(), paket({ bitti: true })).state).toBe('done');
  });
  it('ölçüm, iğne ve belgede olmayan takım tabanı ekrandaki gibi kalır', () => {
    const meas = { 1: { v: 5 } }, pins = [{ id: 'i1' }];
    const y = uzakHal(is({ meas, pins, toolsAt: { t1: 0, t2: 3 } }), sonuc({ meas: {}, pins: [], toolsAt: { t2: 9 } }), null);
    expect(y).toMatchObject({ meas, pins, toolsAt: { t1: 0, t2: 9 } });
  });
  it('işin kartı değiştiyse kart gelir; aynıysa terminalin bulduğu kart işareti durur', () => {
    expect(uzakHal(is({ kart: 4, kartSistemden: true }), sonuc({ kart: 5 }), null)).toMatchObject({ kart: 5, kartSistemden: false });
    expect(uzakHal(is({ kart: 4, kartSistemden: true }), sonuc({ kart: 4 }), null)).toMatchObject({ kart: 4, kartSistemden: true });
  });
});

describe('Geri al yalnız kendi eylemini geri çevirir', () => {
  const anahtar = (x: Is) => x.no;
  it('arada öteki cihazın saydığı adet ve değiştirdiği durum durur', () => {
    const once = [is({ good: 2 })], sonra = [is({ good: 3 })];
    expect(eylemiGeriAl([is({ good: 5, state: 'stopped' })], once, sonra, anahtar)[0]).toMatchObject({ good: 4, state: 'stopped' });
  });
  it('durum eylemi geri alınınca durum ve başlangıç eski hâline döner, sayı kalır', () => {
    const once = [is({ state: 'queued' })], sonra = [is({ state: 'running', startedAt: 9 })];
    const y = eylemiGeriAl([is({ state: 'running', startedAt: 9, good: 3 })], once, sonra, anahtar)[0] as unknown as Record<string, unknown>;
    expect(y).toMatchObject({ state: 'queued', good: 3 });
    expect(y['startedAt']).toBeUndefined();
  });
  it('sayı sıfırın altına inmez; yenilenen paket ve listeye sonradan giren iş olduğu gibi kalır', () => {
    const yeniPaket = { id: 'p1', version: 2 };
    const once = [is({ good: 0 })], sonra = [is({ good: 1 })];
    const y = eylemiGeriAl([is({ good: 0, pkg: yeniPaket }), is({ no: 'ORN-2', good: 7 })], once, sonra, anahtar);
    expect(y[0]).toMatchObject({ good: 0, pkg: yeniPaket });
    expect(y[1]).toMatchObject({ no: 'ORN-2', good: 7 });
  });
});
