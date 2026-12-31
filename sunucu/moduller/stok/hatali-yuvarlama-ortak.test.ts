import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Ayrilan, hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5728: her hatalı ayırma payını ayrı yukarı yuvarlar. Verilen malzeme bütün işin tek seferdeki ihtiyacına yetiyorsa kalanın sayımı durmaz, uyarmaz
// ve stoğu eksiye düşürmez; bir binde bile az verilmişse uyarır. Aynı dizi iki yönde de koşar. Veriler uydurmadır.
type Karar = 'kabul' | 'sartli_kabul' | 'hurda' | 'red' | 'rework';
export type Adim = { say: number } | { ayir: number } | { karar: Karar; kacinci: number };
type Sonuc = { uyari: string[]; eksi: number };
export function yuvarlamaOrtami(sema: string) {
  const t = hataliElleOrtami(sema, { lotlu: true });
  const ihtiyac = (adet: number, birim: string): number => Math.ceil(adet * Number(birim) * 1000 - 1e-6);
  const eksiler = async (malzeme: number): Promise<number> => (await t.o().sahip.tek<{ m: number }>('SELECT COALESCE(round(sum(miktar) * 1000), 0)::int AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [malzeme]))!.m;
  const partisi = async (malzeme: number): Promise<number> => (await t.o().sahip.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [malzeme]))!.p;
  const ayir = async (emir: number, adet: number): Promise<{ h: Ayrilan; uyari: string | null }> => {
    const c = await t.istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean; uyari: string | null }>('operator', 'POST', `/uretim-emirleri/${String(emir)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { h: { kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi }, uyari: c.govde.uyari };
  };
  // Elde kalan yetmezse eksik, ayırma anında da söylenebilir (-H'nin payı ayrılamaz).
  const eksikMi = (u: string): boolean => /eksik|yetmiyor|boşta/.test(u);
  const eksikler = (): string[] => t.uyarilar.splice(0).filter(eksikMi);
  // İlk parça başlatmayla sayılır.
  const uygula = async (emir: number, malzeme: number, adimlar: readonly Adim[]): Promise<Sonuc> => {
    t.uyarilar.splice(0);
    t.kanalSec('terminal');
    await t.basla(emir);
    const ayrilan: Ayrilan[] = [], uyari: string[] = [];
    let eksi = 0;
    for (const a of adimlar) {
      if ('say' in a) await t.sayimYaz(emir, a.say);
      else if ('ayir' in a) { const c = await ayir(emir, a.ayir); ayrilan.push(c.h); if (c.uyari !== null && eksikMi(c.uyari)) uyari.push(c.uyari); }
      else await t.karar(ayrilan[a.kacinci]!, a.karar);
      uyari.push(...eksikler());
      eksi = Math.min(eksi, await eksiler(malzeme));
    }
    return { uyari, eksi };
  };
  const kos = async (birim: string, adet: number, az: number, adimlar: readonly Adim[]): Promise<Sonuc & { ham: number }> => {
    t.kanalSec('ret');
    const x = await t.kur({ birAdet: birim, adet, stok: ((ihtiyac(adet, birim) - az) / 1000).toFixed(3) });
    return { ...await uygula(x.id, x.ham, adimlar), ham: Math.round(await t.toplam(x.ham) * 1000) };
  };
  const ikiYonde = async (birim: string, adet: number, adimlar: readonly Adim[], not = ''): Promise<void> => {
    const tam = await kos(birim, adet, 0, adimlar);
    assert.deepEqual([tam.uyari, tam.eksi], [[], 0], `${not} tamken`);
    for (const az of [1, 2]) {
      const r = await kos(birim, adet, az, adimlar);
      assert.ok(r.uyari.length > 0, `${not} ${String(az)} binde az: uyarmalı`);
    }
  };
  return { t, ayir, eksiler, eksikler, ihtiyac, ikiYonde, kos, partisi, uygula };
}
export const YUVARLAMA_DIZILERI: [string, number, Adim[]][] = [
  ['bir ayırma, kalan tek seferde', 9, [{ ayir: 1 }, { say: 7 }]],
  ['iki ayrı ayırma', 9, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }]],
  ['tek ayırmada iki parça', 9, [{ ayir: 2 }, { say: 6 }]],
  ['üç ayırma sayımların arasında', 9, [{ say: 1 }, { ayir: 1 }, { say: 2 }, { ayir: 1 }, { ayir: 1 }, { say: 1 }, { say: 1 }]],
  ['ret verilmiş', 9, [{ ayir: 1 }, { ayir: 1 }, { karar: 'red', kacinci: 0 }, { say: 6 }]],
  ['biri kabul, biri ret, biri bekler', 9, [{ ayir: 1 }, { ayir: 1 }, { ayir: 1 }, { karar: 'kabul', kacinci: 0 }, { karar: 'red', kacinci: 1 }, { say: 5 }]],
  ['biri şartlı, biri bekler', 9, [{ ayir: 1 }, { ayir: 1 }, { karar: 'sartli_kabul', kacinci: 0 }, { say: 6 }]],
  ['biri hurda, biri bekler', 9, [{ ayir: 1 }, { ayir: 1 }, { karar: 'hurda', kacinci: 0 }, { say: 6 }]],
  ['karar sayımdan sonra', 9, [{ ayir: 1 }, { ayir: 1 }, { say: 6 }, { karar: 'kabul', kacinci: 0 }, { karar: 'hurda', kacinci: 1 }]],
];
// Sırası çift (0) ya da tek (1) olan rastgele diziler; üretilen diziler iki dosyada da aynıdır.
export function rastgeleYuvarlama({ ikiYonde }: ReturnType<typeof yuvarlamaOrtami>, tekMi: 0 | 1): void {
  let z = 5728;
  const zar = (n: number): number => { z = (Math.imul(z, 1664525) + 1013904223) >>> 0; return Math.floor((z / 2 ** 32) * n); };
  for (let n = 0; n < 20; n += 1) {
    const birim = (['0.0175', '1.3333', '2.1234', '12.3456'] as const)[zar(4)]!, adet = 3 + zar(10), adimlar: Adim[] = [], acik: number[] = [];
    let kalan = adet - 1, ayirma = 0;
    while (kalan > 0) {
      const m = zar(4);
      if (m === 0 && ayirma < 4) { const a = 1 + zar(Math.min(2, kalan)); adimlar.push({ ayir: a }); acik.push(ayirma); ayirma += 1; kalan -= a; }
      else if (m === 1 && acik.length > 0) adimlar.push({ karar: (['kabul', 'hurda', 'red'] as const)[zar(3)]!, kacinci: acik.splice(zar(acik.length), 1)[0]! });
      else { const a = 1 + zar(Math.min(3, kalan)); adimlar.push({ say: a }); kalan -= a; }
    }
    if (n % 2 === tekMi) test(`rastgele ${String(n)}: ${birim} kg, ${String(adet)} adet`, () => ikiYonde(birim, adet, adimlar, JSON.stringify(adimlar)));
  }
}
