// 5808: birleşme operasyonunda lotuyla reddedilip hatalı ayrılan parçanın kararı, takılan malzemenin (B) aynı retten gelen kırmızısını da kaldırır.
// Yoksa kabul edilen parça ürüne kırmızı geçer. 9 adet; parça başına A 5, B 2. Miktarlar parça adedidir. Veriler uydurmadır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, emirSayim, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { dalliHataliLotuOrtami } from './dalli-hatali-lotu-ortak.test.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { LOT_REDDI_NCR } from './servis/lot-reddi.ts';

const BIRLESME: Rota = {
  ad: 'dallı', malzemesiz: [], adimlar: [{ op: 100, dal: 'A', ham: '5', oncul: [] }, { op: 200, dal: 'A', oncul: [100] }, { op: 250, dal: 'B', ikinci: '2', oncul: [] }, { op: 300, oncul: [200, 250] }, { op: 400, oncul: [300] }],
};
type Karar = 'red' | 'kabul' | 'sartli_kabul' | 'rework' | 'hurda';
const KARARLAR: Record<string, Karar> = { R: 'red', K: 'kabul', S: 'sartli_kabul', W: 'rework', H: 'hurda' };
describe('5808 iki malzemeli birleşmede lot reddi (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = dalliHataliLotuOrtami('stok_birlesme_lot_reddi');
  // R ret, K lotun kabulü, H hatalı ayır, d sıradaki ayrılanın kararı (d.1k: yalnız 1'inin), T say, M böl, E B'nin, F A'nın serbestinden o kadar parçalığını elle kırmızı yap; m başlıysa bölünen kolda.
  const kos = async (dizi: string, araya: (x: Is) => Promise<void> = () => Promise.resolve(), rota = BIRLESME): Promise<{ x: Is; uyarilar: string[] }> => {
    const x = await t.isAc(rota, 'ret');
    for (const op of [100, 200, 250]) await t.say(x.id, op, 9);
    const redler: string[] = [], ayrilanlar: number[] = [], baslayan = new Set<number>(), uyarilar: string[] = [];
    let kol = 0;
    for (const adim of dizi.split(' ')) {
      const emir = adim.startsWith('m') ? kol : x.id, p = adim.replace(/^m/, ''), n = Number(/\d+/.exec(p)?.[0] ?? 0);
      const satir = async (e: number) => (await t.o().sahip.tek<{ id: number; ist: number | null; sira: number; surum: number }>(
        `SELECT i.id::int AS id, i.istasyon_id::int AS ist, i.sira::int AS sira, u.surum FROM uretim_emirleri_is_emri i JOIN uretim_emri u ON u.id = i.uretim_emri_id
          WHERE u.id = $1 AND i.op_no = 300 ORDER BY i.sira DESC LIMIT 1`, [e]))!;
      // Kolun istasyonu başlayınca yazılır; parça ana işin istasyonunda durur.
      const is = await satir(emir), istasyonId = is.ist ?? (await satir(x.id)).ist!;
      const lot = { uretimEmriId: emir, isEmriId: is.id, istasyonId, kisiId: t.yonetici(), adet: String(n) };
      const basla = async (): Promise<void> => { if (!baslayan.has(emir)) { baslayan.add(emir); await t.makineVer(emir); await t.yolla((db) => emirBaslat(db, t.kim('operator'), emir, undefined, undefined, is.id)); } };
      if (p.startsWith('R')) { redler.push(`ORN-RET-${String(redler.length)}`); await t.tx((db) => istasyonLotKarari(db, { ...lot, karar: 'ret', lotNo: redler.at(-1)! })); }
      else if (p.startsWith('K')) await t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...lot, lotNo: 'ORN-YENI', redler }));
      else if (p.startsWith('H')) { await basla(); ayrilanlar.push((await t.ayir(x, emir, n, 'lotsuz', 'A')).kayit); await araya(x); }
      else if (p.startsWith('d')) {
        const kayitId = ayrilanlar.shift()!, beklenenAdet = (await t.o().sahip.tek<{ a: number }>('SELECT adet AS a FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [kayitId]))!.a;
        const u = await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kayitId, { karar: KARARLAR[p[1]!]!, not: 'ORN not', ncrKimlik: null, beklenenAdet, ...(n === 0 ? {} : { adet: n }) }));
        if (u.kalan != null) ayrilanlar.unshift(u.kalan.kayitId);
        if (u.uyari != null) uyarilar.push(u.uyari);
      } else if (p.startsWith('E') || p.startsWith('F')) {
        const [malzemeId, birim] = p.startsWith('E') ? [x.ikinci, 2] : [x.ham, 5];
        const b = (await t.o().sahip.tek<{ konumId: number; partiId: number; statuId: number | null }>(
          "SELECT konum_id::int AS \"konumId\", parti_id::int AS \"partiId\", statu_id::int AS \"statuId\" FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'serbest' AND miktar >= $2 LIMIT 1", [malzemeId, n * birim]))!;
        await t.tx((db) => kaliteDegistir(db, t.yonetici(), { ...b, malzemeId, kaynak: 'serbest', hedef: 'red', miktar: BigInt(n * birim) * 1000n, uretimEmriId: null, aciklama: 'ORN' }));
      }
      else if (p.startsWith('T')) { await basla(); await t.yolla((db) => emirSayim(db, t.kim('operator'), emir, { tur: 'saglam', adet: n }, { isEmriId: is.id, ilkParca: 'gerekmez' })); }
      else {
        const c = await t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(emir)}/bol`, { adimSira: is.sira, adet: n, surum: is.surum, birlesmeOpNo: 400 });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        kol = c.govde.altEmirId;
      }
    }
    return { x, uyarilar };
  };
  const DIZILER: [string, Record<string, number>][] = [
    ['R9 H2 dK K7 T7', { 'ürün serbest': 9 }],
    ['R9 H2 dS', { 'ürün sartli': 2, 'A red': 7, 'B red': 7 }],
    ['R9 H2 dW', { 'A serbest': 2, 'B serbest': 2, 'A red': 7, 'B red': 7 }],
    // Ayrılan 6'nın yalnız biri lotuyla kırmızıdır.
    ['R4 H6 dK', { 'ürün serbest': 6, 'A red': 3, 'B red': 3 }],
    ['R4 H6 dK K3', { 'ürün serbest': 6, 'A serbest': 3, 'B serbest': 3 }],
    ['R8 H3 dK K6', { 'ürün serbest': 3, 'A serbest': 6, 'B serbest': 6 }],
    ['R9 H2 H2 dK dR K5', { 'ürün serbest': 2, 'A red': 2, 'B red': 2, 'A serbest': 5, 'B serbest': 5 }],
    ['R9 H1 dK H1 dR K7', { 'ürün serbest': 1, 'A red': 1, 'B red': 1, 'A serbest': 7, 'B serbest': 7 }],
    ['R9 M3 mH1 dK', { 'ürün serbest': 1, 'A red': 8, 'B red': 8 }],
    ['R9 M3 H1 dK K5 T5', { 'ürün serbest': 6, 'A red': 3, 'B red': 3 }],
    // Sağlamdan ayrılan, reddedilenin kırmızısını kaldırmaz.
    ['R4 H2 dK', { 'ürün serbest': 2, 'A red': 4, 'B red': 4, 'A serbest': 3, 'B serbest': 3 }],
    ['R9 H2 dR K7', { 'A red': 2, 'B red': 2, 'A serbest': 7, 'B serbest': 7 }],
    ['R9 H2 dH K7 T7', { 'ürün serbest': 7 }],
    ['R9 H3 dK1k dR2k K6', { 'ürün serbest': 1, 'A red': 2, 'B red': 2, 'A serbest': 6, 'B serbest': 6 }],
    ['R9 H3 dR1k dK2k K6', { 'ürün serbest': 2, 'A red': 1, 'B red': 1, 'A serbest': 6, 'B serbest': 6 }],
    ['R9 H3 dK1k dH2k K6', { 'ürün serbest': 1, 'A serbest': 6, 'B serbest': 6 }],
    ['R9 H2 H2 dR dK K5', { 'ürün serbest': 2, 'A red': 2, 'B red': 2, 'A serbest': 5, 'B serbest': 5 }],
    // Kabulden sonra gelen ret, kabul edilenin serbestini almaz.
    ['R9 H2 H2 K5 dR dK', { 'ürün serbest': 2, 'A red': 2, 'B red': 2, 'A serbest': 5, 'B serbest': 5 }],
    ['R4 R5 H2 dK K7', { 'ürün serbest': 2, 'A serbest': 7, 'B serbest': 7 }],
    // Lotta serbest duran 1 parça da varken reddedilenin takılanı kabulle serbest kalmaz.
    ['R8 H3 dR K6', { 'A red': 3, 'B red': 3, 'A serbest': 6, 'B serbest': 6 }],
    ['R9 H2 dR K7 R7 K7', { 'A red': 2, 'B red': 2, 'A serbest': 7, 'B serbest': 7 }],
    ['R4 H6 dR2k dK4k K3', { 'ürün serbest': 4, 'A red': 2, 'B red': 1, 'A serbest': 3, 'B serbest': 4 }],
    ['T3 R9 H2 dK K7', { 'ürün serbest': 5, 'A serbest': 4, 'B serbest': 4 }],
    ['R9 H9 dK', { 'ürün serbest': 9 }],
    ['M3 mR3 mH1 dK mK2', { 'ürün serbest': 1, 'A serbest': 8, 'B serbest': 8 }],
    ['E2 R9 H2 dK K7', { 'ürün serbest': 2, 'A serbest': 7, 'B serbest': 5, 'B red': 2 }],
  ];
  for (const [dizi, beklenen] of DIZILER) test(dizi, async () => { assert.deepEqual(await t.hal((await kos(dizi)).x), beklenen); });

  // Reddedilenin takılanından yalnız serbest duranı söylenir (kg); kırmızı duranı aranmaz.
  const SERBEST_KALAN: [string, number][] = [
    ['R9 H2 dR', 0], ['R9 H3 dK1k dR2k', 0], ['R9 H3 dR1k dR1k', 0], ['R9 H2 H2 K5 dR dR', 0], ['F9 H2 dR', 0], ['R4 H6 dR', 10],
    ['R9 H2 K9 dR', 4], ['R9 H3 K9 dR1k dK2k', 2], ['F4 R5 H6 dR', 2], ['R3 F6 H9 dR', 12], ['R4 H6 dK4k dR2k', 4], ['R4 H6 dR2k', 2], ['R8 H3 K6 dR', 2], ['R9 H2 H2 K7 dR dR', 4],
  ];
  for (const [dizi, kg] of SERBEST_KALAN) test(`${dizi}: serbest kalan takılan ${String(kg)} kg söylenir`, async () => {
    const uyari = (await kos(dizi)).uyarilar.join(' ');
    if (kg === 0) assert.equal(uyari, ''); else assert.match(uyari, new RegExp(`Reddedilen parçanın ${String(kg)} kg kadarı .*lotta serbest duruyor\\.$`));
    assert.doesNotMatch(uyari, /bulunamadı/);
  });
  test('küçük parçada yuvarlama kabul edileni kırmızı geçirmez', async () => {
    const kucuk: Rota = { ...BIRLESME, adimlar: BIRLESME.adimlar.map((a) => ({ ...a, ...(a.ham === undefined ? {} : { ham: '0.0333' }), ...(a.ikinci === undefined ? {} : { ikinci: '1.1667' }) })) };
    const son = await t.hal((await kos('R9 H2 dK K7 T7', undefined, kucuk)).x);
    assert.deepEqual([son['ürün serbest'], son['ürün red']], [9, undefined]);
  });
  test('takılanın elle kırmızıya alınanı kararla kalkmaz: ürün kırmızı geçer ve söylenir', async () => {
    const { x, uyarilar } = await kos('E9 R9 H2 dK');
    assert.deepEqual(await t.hal(x), { 'ürün red': 2, 'A red': 7, 'B red': 7 });
    assert.ok(uyarilar.length > 0);
  });

  test('B lotunda açık uygunsuzluk varken B kırmızı kalır ve söylenir', async () => {
    const { x, uyarilar } = await kos('R9 H2 dK', async (e) => {
      const c = await t.istek('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-5808/yaz', { govde: { no: 'orn-5808', durum: 'Açık', lot: (await t.lotlar(e, e.ikinci))[0]!.lotNo, emir: '', parcaNo: '' }, surum: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    });
    assert.ok(uyarilar.some((u) => u.includes(LOT_REDDI_NCR)), JSON.stringify([uyarilar, await t.hal(x)]));
    assert.equal((await t.hal(x))['ürün serbest'], undefined);
  });
});
