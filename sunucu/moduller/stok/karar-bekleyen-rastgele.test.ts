import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adimAciklari } from '../uretim-emirleri/is-emri-servis.ts';
import * as emirler from '../uretim-emirleri/sorgular.ts';
import { kararBekleyenOrtami } from './karar-bekleyen-ortak.test.ts';

// 5458: karar beklerken rastgele sırayla başlatılır, sayılır, eksiltilir, yeniden hatalı ayrılır ve karar verilir; reddedilen komut yazmaz.
// Sonra açık her şey bitirilir. Ölçü: eksi satır yok, 9 parçanın her biri üründe, firede ya da
// (sayılmadan bitirilmişse) stokta bir kez durur, açık iş kalmaz. ORN_DIZI verilirse o kadar dizi koşar.
const [ilk, son] = (process.env['ORN_DIZI'] ?? '1-10').split('-').map(Number) as [number, number];
const uretec = (tohum: number) => { let s = tohum * 7919 + 17; return (n: number): number => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); }; };

describe('5458 rastgele sıra (gerçek PostgreSQL)', () => {
  const t = kararBekleyenOrtami(`stok_karar_bekleyen_rastgele_${String(ilk)}`);
  const { o, tx } = t;
  const isler = (kok: number) => o().sahip.sorgu<{ id: number }>("WITH RECURSIVE a AS (SELECT id, durum FROM uretim_emri WHERE id = $1 UNION ALL SELECT e.id, e.durum FROM uretim_emri e JOIN a ON e.ust_emir_id = a.id) SELECT id FROM a WHERE durum IN ('planli', 'basladi') ORDER BY id DESC", [kok]);
  const kararsizlar = (kok: number) => o().sahip.sorgu<{ kayit: number; kol: number }>(
    'WITH RECURSIVE a AS (SELECT id FROM uretim_emri WHERE id = $1 UNION ALL SELECT e.id FROM uretim_emri e JOIN a ON e.ust_emir_id = a.id) SELECT h.id AS kayit, h.hedef_emir_id AS kol FROM uretim_emirleri_hatali_kaydi h JOIN a ON a.id = h.uretim_emri_id WHERE h.karar IS NULL AND h.iptal_zamani IS NULL ORDER BY h.id DESC', [kok]);
  const kalan = (e: number, id: number) => tx(async (db) => { const hepsi = await emirler.isEmirleriGetir(db, [e]); const a = (await adimAciklari(db, hepsi, hepsi.filter((i) => i.id === id))).get(id); return a === undefined || a.giren === null ? 0 : a.giren - a.tuketim; });

  for (let tohum = ilk; tohum <= son; tohum += 1) test(`dizi ${String(tohum)}`, async () => {
    const r = uretec(tohum), izi: string[] = [];
    const dene = async (ad: string, is: () => Promise<unknown>): Promise<boolean> => {
      try {
        const c = await is() as { durum?: unknown; govde?: { mesaj?: string } } | undefined;
        if (typeof c?.durum === 'number' && c.durum >= 400) throw new Error(c.govde?.mesaj);
        izi.push(`${ad}: oldu`); return true;
      } catch (h) { izi.push(`${ad}: ${(h as Error).message}`); return false; }
    };
    const kararVer = (h: { kayit: number; kol: number }, k: 'hurda' | 'kabul' | 'rework') => dene(`karar ${String(h.kayit)} ${k}`, () => t.karar({ ...h, kolAcildi: true }, k));
    const { k } = r(2) === 0 ? await t.kismi() : await t.hepsi();
    for (let n = 0; n < 9; n += 1) {
      const acik = await isler(k.id), e = acik[r(acik.length)]?.id;
      if (e === undefined) break;
      const adimlar = (await t.adimlar(e)).filter((a) => a.durum !== 'tamam' && !a.ad.startsWith('Kalite'));
      const a = adimlar[r(adimlar.length)];
      const kararsiz = await kararsizlar(k.id);
      const secim = r(8);
      if (a === undefined || (secim === 7 && kararsiz.length > 0)) { if (kararsiz.length > 0) await kararVer(kararsiz[r(kararsiz.length)]!, (['hurda', 'kabul', 'rework'] as const)[r(3)]!); continue; }
      const ad = `${String(e)} OP${String(a.op)}`;
      if (a.durum === 'bekliyor') await dene(`${ad} başlat`, () => t.makineliBaslat(e, a.id));
      // Yalnız adıma gelen kadar sayılır: gelenden çok saymak bu testin konusu değildir. Karar bekleyen parçada gelen sıfırdır; operatör parçayı elinde sayar.
      const el = kararsiz.length > 0 ? 1 + r(2) : Math.max(0, await kalan(e, a.id));
      if (secim < 4) { if (el > 0) await dene(`${ad} say ${String(el)}`, () => t.sayAdim(e, a.id, el)); }
      else if (secim === 4) await dene(`${ad} say -1`, () => t.sayAdim(e, a.id, -1));
      else if (secim === 5) await dene(`${ad} hatalı 1`, () => t.istek('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1, isEmriId: a.id, sayilmayanNedeni: 'ORN deneme nedeni' }));
      else await dene(`${ad} bitir`, () => t.bitirAdim(e, a.id));
    }
    for (let n = 0; n < 40; n += 1) {
      const kararsiz = await kararsizlar(k.id);
      if (kararsiz.length > 0) { if (!await kararVer(kararsiz[0]!, (['hurda', 'kabul', 'rework'] as const)[r(3)]!)) await kararVer(kararsiz[0]!, 'rework'); continue; }
      const acik = await isler(k.id);
      let ilerledi = false;
      for (const { id: e } of acik) {
        const a = (await t.adimlar(e)).find((x) => x.durum !== 'tamam');
        if (a === undefined) continue;
        if (a.durum === 'bekliyor' && !await dene(`${String(e)} OP${String(a.op)} başlat`, () => t.makineliBaslat(e, a.id))) continue;
        const kal = await kalan(e, a.id);
        if (kal !== 0) await dene(`${String(e)} OP${String(a.op)} say ${String(kal)}`, () => t.sayAdim(e, a.id, kal));
        if (await dene(`${String(e)} OP${String(a.op)} bitir`, () => t.bitirAdim(e, a.id))) { ilerledi = true; break; }
      }
      if (!ilerledi) break;
    }
    const urun = await t.urun(k), fire = (await t.fire(k)) / 5, stok = Object.values(await t.stok(k.ham));
    const son = `${izi.join('\n')}\nürün ${String(urun)} fire ${String(fire)} stok ${JSON.stringify(stok)}`;
    assert.ok(stok.every((m) => m > 0), son);
    assert.equal(urun + fire + stok.reduce((n, m) => n + m / 5, 0), 9, son);
    // Bütün parçası hurda olan emir bugün de durur; planlama telafi açar ya da kapatır.
    if (fire < 9) assert.deepEqual(await isler(k.id), [], son);
  });
});
