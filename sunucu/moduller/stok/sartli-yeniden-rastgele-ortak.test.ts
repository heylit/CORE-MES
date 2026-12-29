import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gecKararOrtami } from './gec-karar-ortak.test.ts';
import type { Rota } from './malzemesiz-ilk-adim-ortak.test.ts';
import type { Ortam } from './sartli-yeniden-hatali-ortak.test.ts';

// 5549: 9 parçalık işte rastgele karar dizileri. Ayrılan parçanın ilk ve ikinci kararı, yeniden işlenirken yine hatalı çıkması, partilerin sırası ve ana işin
// ikinci operasyonu eksik bitirmesi değişir. Aynı dizi lot akışı açık ve kapalı koşar; stok her adımda kalite başına aynı olmalıdır.
type Karar = 'kabul' | 'sartli_kabul' | 'rework' | 'hurda';
type Hatali = Awaited<ReturnType<Ortam['hataliylaBitir']>>[number];
type Adim = () => Promise<void>;

async function dizi(t: Ortam, r: Rota, tohum: number): Promise<string[]> {
  let z = (tohum * 7919) % 2147483647;
  const rast = (n: number): number => { z = (z * 48271) % 2147483647; return z % n; };
  const sec = <X>(...l: X[]): X => l[rast(l.length)]!;
  const x = await t.isAc(r, 'terminal');
  const iz: string[] = [];
  const not = async (ad: string): Promise<void> => {
    const satirlar = (await t.durum(x) as { kart: string; hal: string | null; kalite: string; m: number }[]).map((s) => `${s.kart}${s.hal ?? ''}:${s.kalite}=${String(s.m)}`).sort();
    iz.push(`${ad} {${satirlar.join(' ')}}${t.uyarilar.splice(0).length > 0 ? ' UYARI' : ''}`);
  };
  const paylar = sec([2], [3], [2, 2], [1, 3], [3, 2], [2, 2, 2]);
  const saglam = 9 - paylar.reduce((a, b) => a + b, 0);
  const partiler = await t.hataliylaBitir(x.id, saglam, ...paylar);
  const eksik = rast(4) === 0 && saglam > 2;
  await t.say(x.id, 20, eksik ? saglam - 1 - rast(2) : saglam);
  let hurda = 0;
  const acik: { id: number; adet: () => number }[] = [];
  // kat: 0 ilk hatalı, 1 partinin içinden ayrılan, 9 yeniden ayrılmaz.
  const isle = (h: () => Hatali, karar: Karar, ad: string, adet: number, kat: number): Adim[] => {
    const l: Adim[] = [async () => { await t.karar(h(), karar); if (karar === 'hurda') hurda += adet; else acik.unshift({ id: h().kol, adet: () => kalan }); await not(`${ad}=${karar}`); }];
    let kalan = adet;
    if (karar === 'hurda') return l;
    if (karar === 'rework') {
      if (kat > 1 || rast(2) === 0) return [...l, async () => { await t.kalaniSay(h().kol, adet); await not(`${ad} sayıldı`); }];
      let yine: Hatali;
      const ikinci = sec<Karar>('hurda', 'kabul', 'sartli_kabul', 'rework');
      return [...l, async () => { yine = await t.hataliylaKolsuz(h().kol, adet); kalan = 0; await not(`${ad} yine hatalı`); }, ...isle(() => yine, ikinci, `${ad}.y`, adet, 9)];
    }
    const ayrilan = kat === 0 && adet > 1 ? 1 + rast(adet - 1) : 0;
    if (ayrilan === 0) return l;
    const parcalar = ayrilan > 1 && rast(2) === 0 ? [1, ayrilan - 1] : [ayrilan];
    let alt: Hatali[] = [];
    l.push(async () => { alt = await t.hataliylaBitir(h().kol, adet - ayrilan, ...parcalar); kalan = adet - ayrilan; await not(`${ad} ayrıldı ${parcalar.join('+')}`); });
    parcalar.forEach((m, i) => l.push(...isle(() => alt[i]!, sec<Karar>('hurda', 'hurda', 'kabul', 'sartli_kabul', ...(i === 0 ? ['rework' as const] : [])), `${ad}.${String(i + 1)}`, m, i === 0 ? 1 : 9)));
    return l;
  };
  const kuyruklar = partiler.map((h, i) => isle(() => h, sec<Karar>('sartli_kabul', 'sartli_kabul', 'kabul', 'rework'), 'abc'[i]!, paylar[i]!, 0));
  while (kuyruklar.some((k) => k.length > 0)) await sec(...kuyruklar.filter((k) => k.length > 0)).shift()!();
  for (const k of acik) if (k.adet() > 0) await t.kalaniSay(k.id, k.adet());
  await not('partiler');
  // Ana iş eksik bitirdiyse son operasyon da yalnız çıkanı sayar.
  if (!eksik) { await t.kalaniSay(x.id, 9 - hurda); await not('son'); await t.denkMi(x); }
  return iz;
}

export function rastgeleKararDizileri(ad: string, r: Rota, tohumlar: readonly number[]): void {
  const acik = gecKararOrtami(`stok_sartli_rast_acik_${ad}`, true), kapali = gecKararOrtami(`stok_sartli_rast_kapali_${ad}`, false);
  for (const tohum of tohumlar) test(`${r.ad}, dizi ${String(tohum)}: stok iki lot ayarında aynı, eksi ve uyarı yok`, async () => {
    const [a, k] = await Promise.all([dizi(acik, r, tohum), dizi(kapali, r, tohum)]);
    const beklenen = a.map(topla), cikan = k.map(topla);
    assert.equal(cikan.length, beklenen.length);
    for (const [i, bek] of beklenen.entries()) assert.deepEqual({ ad: cikan[i]!.ad, m: sade(cikan[i]!, bek) }, { ad: bek.ad, m: sade(bek, bek) }, JSON.stringify(a.slice(0, i + 1)));
    assert.deepEqual(k.filter((s) => s.includes('=-') || s.endsWith('UYARI')), []);
  });
}
type Durak = { ad: string; m: Map<string, number> };
// Aynı hâl ve kalitede birden çok satır tek satır sayılır.
const topla = (y: string): Durak => {
  const m = new Map<string, number>();
  const [ad, ic] = [y.slice(0, y.indexOf(' {')), y.slice(y.indexOf('{') + 1, y.lastIndexOf('}'))];
  for (const q of ic.split(' ').filter((p) => p !== '')) { const i = q.lastIndexOf('='); m.set(q.slice(0, i), (m.get(q.slice(0, i)) ?? 0) + Number(q.slice(i + 1))); }
  return { ad, m };
};
// Akış kapalıyken karar bekleyen parça ayrı satırda durmaz, kendi kalitesinde görünür: böyle bir hâlde yalnız toplam karşılaştırılır.
const sade = (d: Durak, acik: Durak): Record<string, number> => {
  const s: Record<string, number> = {};
  for (const [ad, n] of d.m) {
    const hal = ad.slice(0, ad.indexOf(':'));
    const anahtar = acik.m.has(`${hal}:karar_bekliyor`) ? `${hal}:toplam` : ad;
    s[anahtar] = (s[anahtar] ?? 0) + n;
  }
  return Object.fromEntries(Object.entries(s).filter(([, n]) => n !== 0).sort(([x], [y]) => x.localeCompare(y)));
};
