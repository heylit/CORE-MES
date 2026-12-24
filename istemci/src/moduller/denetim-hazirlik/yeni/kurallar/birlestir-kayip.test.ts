import { expect, it } from 'vitest';
import { bosProfil, yeniDenetim } from '../normalize.ts';
import type { AcikOzTuru, Profil } from '../tipler.ts';
import { birlestirProfil } from './birlestir.ts';

// Rastgele üçlülerle tarama: yazılan her benzersiz metin (dN) ya sonuçta ya çakışmada durur. Tohum sabittir, koşular aynıdır.
const DENEME = 3000;
const kopya = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
let tohum = 1;
const rast = (n: number): number => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return Math.floor((tohum / 2147483648) * n); };
let sayac = 0;
const benzersiz = (): string => `d${String(++sayac)}`;
const tur = (id: string): AcikOzTuru => ({ id, date: '2026-12-01', by: '', kind: 'rot', qids: ['q1', 'q2', 'q3'], items: {} });
const denetimSec = (p: Profil) => p.audits[rast(p.audits.length)];

const ISLEMLER: Record<string, (p: Profil) => void> = {
  puan: (p) => { p.pw.iso9001.ans[`q${String(rast(3))}`] = String(rast(4)) as '0'; },
  not: (p) => { p.pw.iso9001.notes[`q${String(rast(3))}`] = benzersiz(); },
  turCevabi: (p) => { const c = p.pw.iso9001.oz.cur; if (c) c.items[`q${String(1 + rast(3))}`] = { v: String(rast(4)) as '0', n: benzersiz() }; },
  turIptali: (p) => { p.pw.iso9001.oz.cur = null; },
  turBitirme: (p) => {
    const { oz, ans } = p.pw.iso9001;
    if (!oz.cur) return;
    const items = Object.fromEntries(Object.entries(oz.cur.items).map(([q, c]) => [q, { v: c.v || ('0' as const), n: c.n, pv: ans[q] ?? ('' as const) }]));
    for (const [q, c] of Object.entries(items)) ans[q] = c.v;
    oz.rounds.push({ id: oz.cur.id, date: oz.cur.date, by: '', kind: 'rot', items });
    oz.cur = null;
  },
  turBaslatma: (p) => { p.pw.iso9001.oz.cur ??= tur(`t${String(++sayac)}`); },
  denetimEkleme: (p) => { p.audits.push(yeniDenetim({ id: benzersiz(), prog: 'iso9001', date: '2027-01-10' })); },
  denetimSilme: (p) => { p.audits.splice(rast(p.audits.length), 1); },
  denetimNotu: (p) => { const a = denetimSec(p); if (a) a.note = benzersiz(); },
  bulguEkleme: (p) => { denetimSec(p)?.res.items.push({ lvl: 'minor', g: '', c: '', t: benzersiz() }); },
  bulguSilme: (p) => { denetimSec(p)?.res.items.splice(0, 1); },
};
const ADLAR = Object.keys(ISLEMLER);
const metinler = (v: unknown): Set<string> => new Set([...JSON.stringify(v).matchAll(/"(d\d+)"/g)].map((m) => m[1] ?? ''));

it('rastgele üçlülerde yazılan hiçbir metin sessizce kaybolmaz', () => {
  const kayip = new Set<string>();
  for (let k = 0; k < DENEME; k++) {
    const temel = kopya(bosProfil());
    temel.pw.iso9001.oz.cur = tur('t0');
    for (const ad of ['denetimEkleme', 'denetimEkleme', 'bulguEkleme']) ISLEMLER[ad]?.(temel);
    const yap = (): [Profil, string] => {
      const p = kopya(temel);
      const adlar = Array.from({ length: 1 + rast(3) }, () => ADLAR[rast(ADLAR.length)] ?? '');
      for (const ad of adlar) ISLEMLER[ad]?.(p);
      return [p, adlar.join('+')];
    };
    const [[benim, benimAd], [onlarin, onlarinAd]] = [yap(), yap()];
    const r = birlestirProfil(temel, benim, onlarin);
    const duran = new Set([...metinler(temel), ...metinler(r.sonuc), ...metinler(r.cakismalar)]);
    for (const m of [...metinler(benim), ...metinler(onlarin)]) if (!duran.has(m)) kayip.add(`${benimAd} | ${onlarinAd}`);
  }
  expect([...kayip].sort((a, b) => a.length - b.length).slice(0, 12)).toEqual([]);
});
