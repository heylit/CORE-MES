import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import { adimGirenSiniri } from '../uretim-emirleri/disari.ts';
import { kararBekleyenOrtami } from './karar-bekleyen-ortak.test.ts';

// 5458: karar beklerken rastgele sırayla başlatılır, sayılır, eksiltilir, yeniden hatalı ayrılır ve karar verilir; reddedilen komut yazmaz.
// Sonra açık her şey bitirilir. Ölçü: eksi satır yok, 9 parçanın her biri üründe, firede ya da
// (sayılmadan bitirilmişse) stokta bir kez durur, açık iş kalmaz. ORN_DIZI verilirse o kadar dizi koşar.
// 5453: çift dizide rework doğrudan karar değil öneridir; araya geri verme, geri çekme, ikinci karar ve gecikmiş onay girer. Bunların onay
// dışındakileri stoğa, sayıma ve emre hiçbir satır yazmaz.
const [ilk, son] = (process.env['ORN_DIZI'] ?? '1-10').split('-').map(Number) as [number, number];
const uretec = (tohum: number) => { let s = tohum * 7919 + 17; return (n: number): number => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); }; };

describe('5458 rastgele sıra (gerçek PostgreSQL)', () => {
  const t = kararBekleyenOrtami(`stok_karar_bekleyen_rastgele_${String(ilk)}`);
  const { o, tx } = t;
  let tip = 0;
  before(async () => { tip = (await o().sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi WHERE aktif ORDER BY id DESC LIMIT 1'))!.id; });
  const isler = (kok: number) => o().sahip.sorgu<{ id: number }>("WITH RECURSIVE a AS (SELECT id, durum FROM uretim_emri WHERE id = $1 UNION ALL SELECT e.id, e.durum FROM uretim_emri e JOIN a ON e.ust_emir_id = a.id) SELECT id FROM a WHERE durum IN ('planli', 'basladi') ORDER BY id DESC", [kok]);
  const kararsizlar = (kok: number) => o().sahip.sorgu<{ kayit: number; kol: number }>(
    'WITH RECURSIVE a AS (SELECT id FROM uretim_emri WHERE id = $1 UNION ALL SELECT e.id FROM uretim_emri e JOIN a ON e.ust_emir_id = a.id) SELECT h.id AS kayit, h.hedef_emir_id AS kol FROM uretim_emirleri_hatali_kaydi h JOIN a ON a.id = h.uretim_emri_id WHERE h.karar IS NULL AND h.iptal_zamani IS NULL ORDER BY h.id DESC', [kok]);
  const kalan = async (e: number, id: number) => { const s = await tx((db) => adimGirenSiniri(db, e, id)); return s.giren === null || s.ilkAdim === true ? 0 : s.giren - s.sayilan; };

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
    const oneriyle = tohum % 2 === 0;
    const bekleyenOneri = (kayit: number) => o().sahip.tek<{ id: number; surum: number }>("SELECT id, surum FROM uretim_emirleri_rework_onerisi WHERE hatali_kaydi_id = $1 AND durum = 'bekliyor'", [kayit]);
    const yazmaz = async (ad: string, is: () => Promise<{ durum: number }>): Promise<number> => {
      const once = await t.izler(k);
      const { durum } = await is();
      izi.push(`${ad}: ${String(durum)}`);
      assert.equal(await t.izler(k), once, `${izi.join('\n')}\n${ad} yazdı`);
      return durum;
    };
    const kaliteKarari = (kayit: number, karar: 'hurda' | 'rework') => t.istek('yonetici', 'POST', `/kalite-merkezi/hatali/${String(kayit)}/karar`, { karar, ncrKimlik: randomUUID(), ciddiyet: 'Minör', not: null });
    const oneriyiOnayla = (kayit: number, q: { id: number; surum: number }) => dene(`onayla ${String(kayit)}`, () => t.istek('yonetici', 'POST', `/rework-onerileri/${String(q.id)}/onayla`,
      { surum: q.surum, adim: { ad: 'ORN rework', operasyonTipiId: tip, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null } }));
    // Önerisi bekleyen kayıtta sıradaki işlem; bekleyen yoksa ve karar rework ise öneri açılır.
    const oneriAdimi = async (kayit: number, secim: number): Promise<void> => {
      const q = await bekleyenOneri(kayit);
      if (q === null) { assert.equal(await yazmaz(`öner ${String(kayit)}`, () => kaliteKarari(kayit, 'rework')), 200, izi.join('\n')); return; }
      if (secim === 0) assert.equal(await yazmaz(`geri ver ${String(kayit)}`, () => t.istek('yonetici', 'POST', `/rework-onerileri/${String(q.id)}/geri-ver`, { surum: q.surum, neden: 'ORN neden' })), 200);
      else if (secim === 1) assert.equal(await yazmaz(`geri çek ${String(kayit)}`, () => t.istek('yonetici', 'POST', `/rework-onerileri/${String(q.id)}/geri-cek`, { surum: q.surum, neden: null })), 200);
      else if (secim === 2) assert.equal(await yazmaz(`öneri beklerken hurda ${String(kayit)}`, () => kaliteKarari(kayit, 'hurda')), 409);
      else await oneriyiOnayla(kayit, q);
    };
    const kararYolu = async (h: { kayit: number; kol: number }, karar: 'hurda' | 'kabul' | 'rework'): Promise<boolean> => {
      if (!oneriyle || (karar !== 'rework' && await bekleyenOneri(h.kayit) === null)) return kararVer(h, karar);
      await oneriAdimi(h.kayit, r(6));
      return true;
    };
    const { k } = r(2) === 0 ? await t.kismi() : await t.hepsi();
    for (let n = 0; n < 9; n += 1) {
      const acik = await isler(k.id), e = acik[r(acik.length)]?.id;
      if (e === undefined) break;
      const adimlar = (await t.adimlar(e)).filter((a) => a.durum !== 'tamam' && !a.ad.startsWith('Kalite'));
      const a = adimlar[r(adimlar.length)];
      const kararsiz = await kararsizlar(k.id);
      const secim = r(8);
      if (a === undefined || (secim === 7 && kararsiz.length > 0)) { if (kararsiz.length > 0) await kararYolu(kararsiz[r(kararsiz.length)]!, (['hurda', 'kabul', 'rework'] as const)[r(3)]!); continue; }
      const ad = `${String(e)} OP${String(a.op)}`;
      if (a.durum === 'bekliyor') await dene(`${ad} başlat`, () => t.makineliBaslat(e, a.id));
      // Yalnız adıma gelen kadar sayılır: gelenden çok saymak bu testin konusu değildir. Karar bekleyen parçada gelen sıfırdır; operatör parçayı elinde sayar.
      const el = kararsiz.length > 0 ? 1 + r(2) : Math.max(0, await kalan(e, a.id));
      if (secim < 4) { if (el > 0) await dene(`${ad} say ${String(el)}`, () => t.sayAdim(e, a.id, el)); }
      else if (secim === 4) await dene(`${ad} say -1`, () => t.sayAdim(e, a.id, -1));
      else if (secim === 5) await dene(`${ad} hatalı 1`, () => t.istek('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1, isEmriId: a.id, sayilmayanNedeni: 'ORN deneme nedeni' }));
      else await dene(`${ad} bitir`, () => t.bitirAdim(e, a.id));
    }
    for (let n = 0; n < 60; n += 1) {
      const kararsiz = await kararsizlar(k.id);
      if (kararsiz.length > 0) { if (!await kararYolu(kararsiz[0]!, (['hurda', 'kabul', 'rework'] as const)[r(3)]!)) await kararVer(kararsiz[0]!, 'rework'); continue; }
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
