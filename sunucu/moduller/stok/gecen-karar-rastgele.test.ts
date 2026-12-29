import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adimGecisi } from '../uretim-emirleri/disari.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { Emir, Yer } from './karar-eksisi-ortak.test.ts';

// 5401 G20: üç adımlı işte sayım, azaltma, teslim, hurda, elle çıkış ve iki adımın kararı rastgele sırayla. Adetler [serbest, bekleyen, red].
// Tek karar açıkken beklenen, sayım hesabına bakılmadan olayın kendisinden çıkar; iki karar açıkken stok hesapla karşılaştırılır.
type Hal = [number, number, number];
const topla = (l: readonly (readonly number[])[]): Hal => l.reduce<Hal>((t, h) => [t[0] + h[0]!, t[1] + h[1]!, t[2] + h[2]!], [0, 0, 0]);
const adedi = (h: readonly number[]): number => h.reduce((t, n) => t + n, 0);
function zarci(tohum: number): (n: number) => number {
  let x = tohum * 7919;
  return (n) => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return Math.floor((x / 2147483648) * n); };
}
const OPLER = [10, 20, 30] as const;

describe('5401 rastgele sıra, izlenen rota (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = gecenKararOrtami('stok_gecen_rastgele');
  const { ac, adimaSay, alindi, denge, elleDus, gonder, hurdaSay, isEmriNo, istasyon, kararVer, o, sayimi, statu, tx, yer } = t;
  // Adımın parçası, bütün yerlerde: teslim alınmadan sayılanın eksisi serbestten düşülmüştür. Son adımınki üründür.
  const halleri = async (e: Emir): Promise<Hal[]> => {
    const l = await o().vt.sorgu<{ op: number; q: string; m: number }>(
      `SELECT CASE WHEN p.uretim_emri_id = $2 THEN 30 WHEN b.statu_id = $3 THEN 10 ELSE 20 END AS op, b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
        WHERE p.uretim_emri_id = $2 OR (b.malzeme_id = $1 AND b.statu_id IN ($3, $4)) GROUP BY 1, 2`, [yer.hm, e.id, statu.get(10), statu.get(20)]);
    return OPLER.map((op) => (['serbest', 'karar_bekliyor', 'red'] as const).map((q) => l.find((x) => x.op === op && x.q === q)?.m ?? 0) as Hal);
  };
  // Yerdeki lotlu parça; teslim alınmadan sayılanın lotu yoktur, gönderilmez.
  const yerdeki = async (e: Emir, konumId: number, op: number, kalite: 'serbest' | 'karar_bekliyor'): Promise<number> => (await o().vt.tek<{ m: number }>(
    'SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE parti_id = $1 AND konum_id = $2 AND statu_id = $3 AND kalite_durumu = $4', [e.parti, konumId, statu.get(op), kalite]))!.m;
  // Sayım hesabı, stokla uzlaştırılmış: hiçbir karar beklenmemişse null.
  const hesap = async (e: Emir, stok: readonly Hal[]): Promise<Map<number, Hal> | null> => tx(async (db) => {
    const g = await adimGecisi(db, e.id), nolar = new Map<number, number>();
    for (const [i, op] of OPLER.entries()) nolar.set(await isEmriNo(e.id, op), i);
    if (g === null) return null;
    g.uzlastir(g.adimlar().map((a) => { const [serbest, bekleyen, red] = stok[nolar.get(a)!]!; return { adimlar: [a], serbest, bekleyen, red, eksi: 0, tekKalitede: 0, net: 0, atlananNet: 0 }; }));
    return new Map(g.adimlar().map((a) => [nolar.get(a)!, topla(g.yerler().filter((y) => y.adim === a).map((y): Hal => [y.hal === 'serbest' ? y.adet : 0, y.hal === 'bekleyen' ? y.adet : 0, y.hal === 'red' ? y.adet : 0]))]));
  });

  const yurut = async (tohum: number, enCokAcik: 1 | 2): Promise<void> => {
    const zar = zarci(tohum), op30 = await istasyon('talasli'), e = await ac({ op30, opler: [10, 20, 30] }), yapilan: string[] = [];
    // Elle düşülen parçayı sayım hesabı bilmez: ondan sonra yalnız olayın kendi sonucu ölçülür.
    let elle = false, hurda = 0;
    const istasyonu: Record<number, Yer> = { 10: e.ist, 20: yer.freze, 30: op30 };
    // Adımın kararı beklenen sayımı; hurda ve azaltma da düşer.
    const acik = async (): Promise<number[]> => { const l: number[] = []; for (const op of OPLER) if ((await sayimi(e, op))[1]! > 0) l.push(op); return l; };
    // Olayın her adımda beklenen sonucu; null: iki karar açık, yalnız hesap bilir.
    const olaylar: Record<string, () => Promise<{ ad: string; beklenen: (once: readonly Hal[], sonra: readonly Hal[]) => void } | null>> = {
      say: async () => {
        const i = zar(3), op = OPLER[i]!, once = await halleri(e), aciklar = await acik(), bekle = aciklar.includes(op) || (aciklar.length < enCokAcik && zar(2) === 0);
        const enCok = i === 0 ? 4 : adedi(once[i - 1]!);
        if (enCok <= 0 || (i === 0 && adedi(topla(once)) > 24)) return null;
        const n = 1 + zar(enCok);
        await adimaSay(e, op, n, bekle);
        return { ad: `${op}${bekle ? '?' : '+'}${n}`, beklenen: (onc, son) => {
          if (i === 0) { assert.deepEqual(son, [topla([onc[0]!, bekle ? [0, n, 0] : [n, 0, 0]]), onc[1], onc[2]]); return; }
          const giden = onc[i - 1]!.map((m, h) => m - son[i - 1]![h]!) as Hal;
          assert.equal(adedi(giden), n);
          assert.deepEqual(son[i], topla([onc[i]!, bekle ? [0, giden[0] + giden[1], giden[2]] : giden]), 'parça kendi hâliyle ilerler');
        } };
      },
      azalt: async () => {
        const i = zar(3), op = OPLER[i]!, [saglam, bekleyen] = await sayimi(e, op), kendi = bekleyen! > 0 && zar(2) === 0;
        // Sonraki adımın teslim almadan saydığı parça satırda durur ama ilerlemiştir; azaltılmaz.
        const h = (await halleri(e))[i]!, yerinde = i === 2 ? adedi(h) : Math.min(h[kendi ? 1 : 0], await yerdeki(e, istasyonu[op]!.konum, op, kendi ? 'karar_bekliyor' : 'serbest')), enCok = Math.min(kendi ? bekleyen! : saglam!, yerinde);
        if (enCok <= 0) return null;
        const n = 1 + zar(enCok);
        await adimaSay(e, op, -n, kendi);
        return { ad: `${op}${kendi ? '?' : ''}-${n}`, beklenen: (onc, son) => {
          if (i === 0) { assert.deepEqual(son, [topla([onc[0]!, kendi ? [0, -n, 0] : [-n, 0, 0]]), onc[1], onc[2]], 'azaltılan parça hammaddeye döner'); return; }
          assert.deepEqual([adedi(son[i]!), adedi(son[i - 1]!)], [adedi(onc[i]!) - n, adedi(onc[i - 1]!) + n]);
          if (!kendi) assert.deepEqual(topla(son), topla(onc), 'parça bugünkü hâliyle döner');
          else assert.equal(topla(son)[2], topla(onc)[2], 'kırmızı kırmızı kalır');
        } };
      },
      teslim: async () => {
        const i = zar(2), op = OPLER[i]!, kalite = zar(2) === 0 ? 'serbest' as const : 'karar_bekliyor' as const, duran = Math.floor(await yerdeki(e, istasyonu[op]!.konum, op, kalite));
        if (duran <= 0) return null;
        const n = 1 + zar(duran);
        await alindi(await gonder({ ...e, ist: istasyonu[op]! }, n, { statuId: statu.get(op)!, hedef: { istasyonId: istasyonu[OPLER[i + 1]!]!.id }, kaliteDurumu: kalite }), n);
        return { ad: `${op}>${kalite === 'serbest' ? '' : '?'}${n}`, beklenen: (onc, son) => { assert.deepEqual(son, onc); } };
      },
      hurda: async () => {
        if (await yerdeki(e, yer.freze.konum, 10, 'serbest') + await yerdeki(e, yer.freze.konum, 10, 'karar_bekliyor') < 1) return null;
        await hurdaSay(e, 20, 1);
        hurda += 1;
        return { ad: '20h1', beklenen: (onc, son) => { assert.deepEqual([adedi(son[0]!), son[1], son[2]], [adedi(onc[0]!) - 1, onc[1], onc[2]]); } };
      },
      hurdaDuzelt: async () => {
        if (hurda === 0) return null;
        await hurdaSay(e, 20, -1);
        hurda -= 1;
        return { ad: '20h-1', beklenen: (onc, son) => { assert.deepEqual([adedi(son[0]!), son[1], son[2]], [adedi(onc[0]!) + 1, onc[1], onc[2]]); } };
      },
      elle: async () => {
        // Sonraki adımın teslim almadan saydığı parça satırda durur ama ilerlemiştir; elle düşülmez.
        if (zar(3) > 0 || Math.min((await halleri(e))[0]![0], await yerdeki(e, e.ist.konum, 10, 'serbest')) < 1) return null;
        await elleDus(e, 1, 'serbest');
        elle = true;
        return { ad: '10e1', beklenen: (onc, son) => { assert.deepEqual(son, [topla([onc[0]!, [-1, 0, 0]]), onc[1], onc[2]]); } };
      },
      karar: async () => {
        const aciklar = await acik();
        if (aciklar.length === 0) return null;
        const op = aciklar[zar(aciklar.length)]!, ne = zar(2) === 0 ? 'ret' as const : 'onay' as const, uyari = await kararVer(e, op, ne);
        return { ad: `${op}:${ne}`, beklenen: (onc, son) => {
          assert.ok(!uyari.includes('bulunamadı'), uyari);
          if (aciklar.length === 1) assert.deepEqual(son, onc.map(([s, b, r]) => (ne === 'ret' ? [s, 0, r + b] : [s + b, 0, r])));
          else assert.equal(adedi(topla(son)), adedi(topla(onc)));
        } };
      },
    };
    const yap = async (secilen: string): Promise<boolean> => {
      const once = await halleri(e), olay = await olaylar[secilen]!();
      if (olay === null) return false;
      yapilan.push(olay.ad);
      const sonra = await halleri(e);
      olay.beklenen(once, sonra);
      if (!elle) for (const [i, h] of await hesap(e, sonra) ?? []) assert.deepEqual(sonra[i], h, `OP ${String(OPLER[i])} hesabı`);
      await denge();
      return true;
    };
    try {
      const secim = ['say', 'say', 'say', 'teslim', 'teslim', 'azalt', 'hurda', 'hurdaDuzelt', 'karar', ...(enCokAcik === 1 ? ['elle'] : [])];
      for (let kalan = 14, deneme = 0; kalan > 0 && deneme < 120; deneme += 1) if (await yap(secim[zar(secim.length)]!)) kalan -= 1;
      while ((await acik()).length > 0) assert.ok(await yap('karar'));
      assert.equal(topla(await halleri(e))[1], 0, 'bütün kararlar verilince bekleyen kalmaz');
    } catch (h) { throw new Error(`tohum ${String(tohum)}: ${yapilan.join(' ')}`, { cause: h }); }
  };
  for (const [acik, tohumlar] of [[1, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]], [2, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]]] as const) {
    test(`${acik === 1 ? 'tek karar' : 'iki karar'} açıkken`, async () => { for (const tohum of tohumlar) await yurut(tohum, acik); });
  }
});

describe('5401 rastgele sıra, izlenmeyen rota (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { ac, adimaSay, defter, hurdaSay, isEmriNo, istasyon, kararVer, sayimi, tx, urunu } = gecenKararOrtami('stok_gecen_rastgele_izsiz');
  const urunHesabi = async (e: Emir): Promise<Hal | null> => tx(async (db) => {
    const g = await adimGecisi(db, e.id), son = await isEmriNo(e.id, 30);
    return g === null ? null : topla(g.yerler().filter((y) => y.adim === son).map((y): Hal => [y.hal === 'serbest' ? y.adet : 0, y.hal === 'bekleyen' ? y.adet : 0, y.hal === 'red' ? y.adet : 0]));
  });
  const yurut = async (tohum: number, enCokAcik: 1 | 2): Promise<void> => {
    const zar = zarci(tohum), e = await ac({ girdisiz: true, op30: await istasyon('talasli'), opler: OPLER }), yapilan: string[] = [];
    // Denemenin kendi hesabı: her adımda duran parça. Yalnız tek karar açıkken kesindir.
    let duran: Hal[] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const acik = async (): Promise<number[]> => { const l: number[] = []; for (const op of OPLER) if ((await sayimi(e, op))[1]! > 0) l.push(op); return l; };
    // Adımdan n parça alır: sira hâllerin alınış sırasıdır.
    const al = (i: number, n: number, sira: readonly (0 | 1 | 2)[] = [0, 1, 2]): Hal => {
      const alinan: Hal = [0, 0, 0];
      for (const h of sira) { const k = Math.min(n - adedi(alinan), duran[i]![h]); alinan[h] += k; duran[i]![h] -= k; }
      return alinan;
    };
    const koy = (i: number, h: Hal): void => { duran[i] = topla([duran[i]!, h]); };
    const olaylar: Record<string, () => Promise<string | null>> = {
      say: async () => {
        const i = zar(3), op = OPLER[i]!, aciklar = await acik(), bekle = aciklar.includes(op) || (aciklar.length < enCokAcik && zar(2) === 0);
        const enCok = i === 0 ? 4 : (await sayimi(e, OPLER[i - 1]!)).reduce((t, n) => t + n, 0) - adedi(await gecen(i)), n = 1 + zar(Math.max(1, enCok));
        if (enCok <= 0) return null;
        await adimaSay(e, op, n, bekle);
        const [s, b, r] = i === 0 ? [n, 0, 0] : al(i - 1, n);
        koy(i, bekle ? [0, s + b, r] : [s, b, r]);
        return `${op}${bekle ? '?' : '+'}${n}`;
      },
      azalt: async () => {
        const i = zar(3), op = OPLER[i]!, [saglam, bekleyen] = await sayimi(e, op), kendi = bekleyen! > 0 && zar(2) === 0;
        const yerinde = (await sayimi(e, op)).reduce((t, n) => t + n, 0) - adedi(i === 2 ? [0] : await gecen(i + 1)), enCok = Math.min(kendi ? bekleyen! : saglam!, yerinde, kendi || bekleyen === 0 ? 99 : duran[i]![0]);
        if (enCok <= 0) return null;
        const n = 1 + zar(enCok);
        await adimaSay(e, op, -n, kendi);
        const [s, b, r] = al(i, n, kendi ? [1, 2, 0] : [0, 1, 2]);
        if (i > 0) koy(i - 1, kendi ? [s + b, 0, r] : [s, b, r]);
        return `${op}${kendi ? '?' : ''}-${n}`;
      },
      hurda: async () => {
        const i = 1 + zar(2);
        if ((await sayimi(e, OPLER[i - 1]!)).reduce((t, n) => t + n, 0) - adedi(await gecen(i)) < 1) return null;
        await hurdaSay(e, OPLER[i]!, 1);
        hurdalar[i] = (hurdalar[i] ?? 0) + 1;
        al(i - 1, 1);
        return `${OPLER[i]!}h1`;
      },
      karar: async () => {
        const aciklar = await acik();
        if (aciklar.length === 0) return null;
        const op = aciklar[zar(aciklar.length)]!, ne = zar(2) === 0 ? 'ret' as const : 'onay' as const, uyari = await kararVer(e, op, ne);
        assert.ok(!uyari.includes('bulunamadı'), uyari);
        duran = duran.map(([s, b, r]): Hal => (ne === 'ret' ? [s, 0, r + b] : [s + b, 0, r]));
        return `${op}:${ne}`;
      },
    };
    // Adımın öncekinden aldığı: saydığı ve hurdası.
    const hurdalar: Record<number, number> = {};
    const gecen = async (i: number): Promise<number[]> => [...await sayimi(e, OPLER[i]!), hurdalar[i] ?? 0];
    const yap = async (secilen: string): Promise<boolean> => {
      const yapildi = await olaylar[secilen]!();
      if (yapildi === null) return false;
      yapilan.push(yapildi);
      const urun = await urunu(e);
      if (enCokAcik === 1) assert.deepEqual(urun, duran[2], 'ürün');
      assert.deepEqual(urun, await urunHesabi(e) ?? urun, 'ürünün hesabı');
      await defter();
      return true;
    };
    try {
      const secim = ['say', 'say', 'say', 'say', 'azalt', 'hurda', 'karar'];
      for (let kalan = 14, deneme = 0; kalan > 0 && deneme < 120; deneme += 1) if (await yap(secim[zar(secim.length)]!)) kalan -= 1;
      while ((await acik()).length > 0) assert.ok(await yap('karar'));
      assert.equal((await urunu(e))[1], 0, 'bütün kararlar verilince bekleyen kalmaz');
    } catch (h) { throw new Error(`tohum ${String(tohum)}: ${yapilan.join(' ')}`, { cause: h }); }
  };
  for (const [acik, tohumlar] of [[1, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]], [2, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]]] as const) {
    test(`${acik === 1 ? 'tek karar' : 'iki karar'} açıkken`, async () => { for (const tohum of tohumlar) await yurut(tohum, acik); });
  }
});
