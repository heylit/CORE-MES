import { describe, expect, it } from 'vitest';
import { adimiGeriAl, GERI_AL_SINIRI, GeriAlYigini } from './geri-al.ts';
import { ozTurBitir } from './kurallar/oz.ts';
import { kuralBaglami } from './kurallar/puan.ts';
import { bosProfil, yeniDenetim } from './normalize.ts';
import type { Profil } from './tipler.ts';

const degis = (p: Profil, f: (t: Profil) => void): Profil => { const t = JSON.parse(JSON.stringify(p)) as Profil; f(t); return t; };
const w = (p: Profil) => p.pw.iso9001;

describe('GeriAlYigini', () => {
  it('profil başına son adımı verir; başka profilin adımına dokunmaz', () => {
    const y = new GeriAlYigini();
    const p = bosProfil();
    p.profile.firma = 'ilk';
    y.sakla('Bir', 'p1', p, degis(p, (t) => { t.profile.firma = 'son'; }));
    y.sakla('İki', 'p2', bosProfil(), bosProfil());
    expect(y.var('p1')).toBe(true);
    const a = y.al('p1');
    expect([a?.etiket, a?.once.profile.firma, a?.sonra.profile.firma]).toEqual(['Bir', 'ilk', 'son']);
    expect(y.var('p1')).toBe(false);
    expect(y.var('p2')).toBe(true);
    expect(y.al('p1')).toBeNull();
  });

  it(`en çok ${String(GERI_AL_SINIRI)} adım tutar`, () => {
    const y = new GeriAlYigini();
    for (let i = 0; i < GERI_AL_SINIRI + 5; i++) y.sakla(String(i), 'p', bosProfil(), bosProfil());
    let n = 0;
    while (y.al('p')) n++;
    expect(n).toBe(GERI_AL_SINIRI);
  });
});

describe('adimiGeriAl', () => {
  it('C6, C18 yalnız adımın değiştirdiği alan geri alınır; arada yazılan cevap ve not kalır', () => {
    const once = bosProfil();
    const sonra = degis(once, (t) => { w(t).ans['q1'] = '2'; });
    const r = adimiGeriAl({ once, sonra }, degis(sonra, (t) => { w(t).ans['q2'] = '3'; w(t).notes['q1'] = 'not'; }));
    expect(r.durum).toBe('tam');
    if (r.durum === 'hic') return;
    expect([w(r.profil).ans, w(r.profil).notes]).toEqual([{ q2: '3' }, { q1: 'not' }]);
  });

  it('C17 başkasının değiştirdiği alan kalır, adımın ötekisi geri alınır; hiçbiri alınamıyorsa söylenir', () => {
    const once = bosProfil();
    const sonra = degis(once, (t) => { w(t).ans['q1'] = '2'; w(t).ans['q2'] = '2'; });
    const kismen = adimiGeriAl({ once, sonra }, degis(sonra, (t) => { w(t).ans['q1'] = '0'; }));
    expect(kismen.durum).toBe('kismen');
    if (kismen.durum !== 'hic') expect(w(kismen.profil).ans).toEqual({ q1: '0' });
    expect(adimiGeriAl({ once, sonra }, degis(sonra, (t) => { w(t).ans['q1'] = '0'; w(t).ans['q2'] = '0'; })).durum).toBe('hic');
  });

  it('C18 art arda üç adım ters sırada geri alınır', () => {
    const h = [bosProfil()];
    for (const v of ['1', '2', '3'] as const) h.push(degis(h[h.length - 1] as Profil, (t) => { w(t).ans['q1'] = v; }));
    let simdiki = h[3] as Profil;
    const gorulen = [3, 2, 1].map((i) => {
      const r = adimiGeriAl({ once: h[i - 1] as Profil, sonra: h[i] as Profil }, simdiki);
      if (r.durum !== 'hic') simdiki = r.profil;
      return w(simdiki).ans['q1'];
    });
    expect(gorulen).toEqual(['2', '1', undefined]);
  });

  it('C19 silinen kayıt eski yerine döner, arada eklenen kalır', () => {
    const d = (id: string) => yeniDenetim({ id, date: '2027-01-10' });
    const once = degis(bosProfil(), (t) => { t.audits = [d('a'), d('b'), d('c')]; });
    const sonra = degis(once, (t) => { t.audits.splice(1, 1); });
    const r = adimiGeriAl({ once, sonra }, degis(sonra, (t) => { t.audits.push(d('y')); }));
    expect(r.durum === 'hic' ? [] : r.profil.audits.map((x) => x.id)).toEqual(['a', 'b', 'c', 'y']);
  });

  it('başkasının sildiği kayıt geri almayla dirilmez', () => {
    const once = degis(bosProfil(), (t) => { t.audits = [yeniDenetim({ id: 'a', date: '2027-01-10' })]; });
    const sonra = degis(once, (t) => { t.audits[0]!.note = 'n'; });
    expect(adimiGeriAl({ once, sonra }, degis(sonra, (t) => { t.audits = []; })).durum).toBe('hic');
  });

  it('biten turun geri alınması, arada başlayan yeni turu ve biten turu bozmaz', () => {
    const once = degis(bosProfil(), (t) => { w(t).oz.cur = { id: 't1', date: '2026-12-01', by: '', kind: 'rot', qids: ['c41'], items: { c41: { v: '2', n: '' } } }; });
    const sonra = degis(once, (t) => { ozTurBitir(kuralBaglami(t, 'iso9001')); });
    const geri = adimiGeriAl({ once, sonra }, sonra);
    expect(geri.durum === 'hic' ? null : w(geri.profil).oz.cur?.id).toBe('t1');
    expect(adimiGeriAl({ once, sonra }, degis(sonra, (t) => { w(t).oz.cur = { id: 't2', date: '2026-12-02', by: '', kind: 'rot', qids: ['c42'], items: {} }; })).durum).toBe('hic');
  });
});
