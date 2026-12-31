import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { bolunenKirmiziOrtami } from './bolunen-kirmizi-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// 5795: kol üst işin lotundan saydıktan sonra lotun kararı değişir. Kolun sonraki operasyonu ve ürünü yeni kararı taşır, üst iş yalnız kendi parçasını alır.
// k kol (30), u üst iş (5): k30 OP 20'yi, k>30 OP 30'u sayar. qR lotun hepsi, yR12 son yerden başlayarak 12'si; B karar bekliyor, R red, o şartlı, S serbest.
// ka2K: kolda iki parça hatalı ayrılır ve kabul edilir (H hurda, R red); a, ka1H'dir. X: iş bölünmez, u hepsidir. u-5 sayımdan 5 düşer. İki kollu dizide (M) kol 20, ikinci kol m 10.
const KALITE = { B: 'karar_bekliyor', R: 'red', o: 'sartli', S: 'serbest' } as const satisfies Record<string, KaliteDurumu>;
describe('bölünen işte lotun sonradan değişen kararı', { timeout: 420_000 }, () => {
  const t = bolunenKirmiziOrtami('stok_bolunen_karar');
  const cevir = async (hedef: KaliteDurumu, adet: number): Promise<void> => {
    const { id } = await t.kisi('yonetici');
    let kalan = adet;
    for (const b of await t.o().vt.sorgu<{ p: number; k: number; s: number; q: KaliteDurumu; m: number }>(
      `SELECT b.parti_id::int AS p, b.konum_id::int AS k, b.statu_id::int AS s, b.kalite_durumu AS q, b.miktar::float AS m
         FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id AND r.hatali_kaydi_id IS NULL
        WHERE b.miktar > 0 AND b.statu_id IS NOT NULL AND b.malzeme_id = $1 AND b.kalite_durumu <> $2 ORDER BY b.id DESC`, [t.yer.hm, hedef])) {
      const m = Math.min(kalan, b.m);
      if (m <= 0) break;
      kalan -= m;
      await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: b.p, hedef, aciklama: 'ORN karar', satirlar: [{ konumId: b.k, statuId: b.s, kaliteDurumu: b.q, miktar: String(m) }] }));
    }
  };
  const ayir = async (is: Emir, adet: number, karar: 'hurda' | 'kabul' | 'red'): Promise<void> => {
    await t.olur(t.istek('operator', 'POST', `/uretim-emirleri/${String(is.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet, isEmriId: await t.isEmriNo(is.id, 20) }));
    const { id } = (await t.o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [is.id]))!, kisi = await t.kisi('yonetici');
    await t.tx((db) => hataliKarariVer(db, kisi, id, { karar, not: 'ORN', ncrKimlik: null, beklenenAdet: adet }));
  };
  const kos = async (dizi: string, baska: boolean): Promise<string> => {
    const [ilk, ...adimlar] = dizi.split(' '), ikiKollu = adimlar[0] === 'M', butun = adimlar[0] === 'X';
    const isler: Record<string, Emir> = {};
    if (ikiKollu || butun) {
      const e = await t.ac({ lotlu: true, ayri: true, baslat: 10 });
      await t.yurut(e, '10+35');
      await t.bitir(e, 10);
      await cevir(KALITE[ilk as keyof typeof KALITE], 35);
      isler['u'] = e;
      for (const [ad, adet] of butun ? [] : [['k', 20], ['m', 10]] as const) {
        const { altEmirId } = await t.olur(t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet, birlesmeOpNo: 30, surum: await t.surumu(e.id) }));
        isler[ad] = { ...e, id: altEmirId };
      }
    } else {
      const { ust, kol } = await t.bol(false, async () => cevir(KALITE[ilk as keyof typeof KALITE], 35));
      Object.assign(isler, { u: ust, k: kol });
    }
    for (const [ad, e] of Object.entries(isler)) if (ad !== 'u') await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/birlesme-plani`, { birlesmeOpNo: null, surum: await t.surumu(e.id) }));
    const yer = baska ? await t.istasyon('talasli') : undefined;
    for (const x of adimlar.slice(ikiKollu || butun ? 1 : 0)) {
      const h = /^([kum])a(\d)([HKR])$/.exec(x);
      if (h !== null) { await ayir(isler[h[1]!]!, Number(h[2]), ({ H: 'hurda', K: 'kabul', R: 'red' } as const)[h[3] as 'H' | 'K' | 'R']); continue; }
      const m = /^([kumqya])(>?)([BRoS]?)(-?\d*)$/.exec(x)!;
      if (m[1] === 'a') await ayir(isler['k']!, 1, 'hurda');
      else if (m[1] === 'q' || m[1] === 'y') await cevir(KALITE[m[3] as keyof typeof KALITE], m[1] === 'q' ? 35 : Number(m[4]));
      else if (m[4]!.startsWith('-')) await t.yurut(isler[m[1]!]!, `${m[2] === '' ? '20' : '30'}${m[4]!}`);
      else await t.say(isler[m[1]!]!, m[2] === '' ? 20 : 30, Number(m[4]), m[2] === '' ? undefined : yer);
    }
    await t.defter();
    return t.parcalar(...Object.values(isler));
  };
  for (const [ad, dizi, beklenen, baska] of [
    ['bekleyen lot reddedilir', 'B k30 qR k>30 u5 u>5', 'ürün red 35'],
    ['kırmızı lot şartlı kabul edilir', 'R k30 qo k>30 u5 u>5', 'ürün sartli 35'],
    ['bekleyen lot kabul edilir, sonra reddedilir', 'B k30 qS qR u5 k>30 u>5', 'ürün red 35'],
    ['lot kabul edilince kol saydığının payını yeniden almaz', 'B k20 qS u5 u>5 k10 k>30', 'ürün serbest 35'],
    ['iki karar arasında üst iş de sayar', 'R u5 qB k15 u>5 qR k15 qS k>30', 'ürün karar_bekliyor 5, ürün serbest 30'],
    ['OP 30 başka istasyonda, karar geri döner', 'B u5 k15 qR k15 k>22 qB u>5 qS k>8', 'ürün karar_bekliyor 5, ürün red 22, ürün serbest 8', true],
    ['OP 30 başka istasyonda, üst iş kolunkini almaz', 'B k30 qR k>15 qo u5 qB u>5 k>15', 'ürün karar_bekliyor 20, ürün red 15', true],
    ['iki kol, OP 30 başka istasyonda', 'R M m10 qB k20 k>20 m>10 qS qR u5 u>5', 'ürün karar_bekliyor 30, ürün red 5', true],
    ['kolun saydığının bir kısmı şartlı olur, üst iş onu almaz', 'B k22 yo5 u5 u>5 k8 k>30', 'ürün karar_bekliyor 30, ürün sartli 5'],
    ['üst işin sayacağı sonradan reddedilir', 'B k30 yR12 yo5 u5 u>5 k>30', 'ürün karar_bekliyor 23, ürün red 7, ürün sartli 5'],
    ['karardan sonra kolda parça ayrılır', 'R k22 yo5 a k7 k>29 u5 u>5', 'ürün red 29, ürün sartli 5'],
  ] as [string, string, string, boolean?][]) test(ad, async () => { assert.equal(await kos(dizi, baska === true), beklenen); });
  // 5801: üst işin geri alınan parçası istasyonda dururken kol kendi lotundan sayar; kim önce sayarsa saysın sonradan reddedilen lottan serbest ürün çıkmaz.
  for (const baska of [false, true]) test(`5801: geri alınan sayımdan sonra herkes kendi parçasını sayar${baska ? ' (OP 30 başka istasyonda)' : ''}`, async () => {
    for (const [dizi, beklenen] of [
      ['S u5 u-5 k30 u5 k>30 u>5', 'ürün serbest 35'], ['S u5 u-5 k30 u5 qR k>30 u>5', 'ürün red 35'], ['S u5 u-2 k30 u2 qR u>5 k>30', 'ürün red 35'],
      ['S k30 u5 k-10 k10 qR k>30 u>5', 'ürün red 35'], ['S u5 u-5 k10 u5 k20 qo u>5 k>30', 'ürün sartli 35'], ['S M m10 m-10 k20 m10 u5 qR m>10 k>20 u>5', 'ürün red 35'],
      ['S M u5 u-5 m10 k20 u5 qR m>10 k>20 u>5', 'ürün red 35'],
    ] as const) assert.equal(await kos(dizi, baska), beklenen, dizi);
  });
  // 5804: kolda ayrılan hatalı parça kolun kendi lotundandır, üst işin payı eksilmez. Kabul edilen, teslim alınmadan işlenmiş parça işlendiği istasyonda durur:
  // sonraki operasyon onu bulur, sonradan gelen karar ona da işler.
  for (const baska of [false, true]) test(`5804: hatalı ayrılan parça kararını ve yerini korur${baska ? ' (OP 30 başka istasyonda)' : ''}`, async () => {
    for (const [dizi, beklenen] of [
      ['B k10 qo ka1H k19 k>29 u5 u>5', 'ürün sartli 34'], ['B k10 qo ka1K k19 u5 u>5 k>30', 'ürün sartli 35'], ['B k10 qo ka2R k18 u5 k>28 u>5', 'OP10 red 2, ürün sartli 33'],
      ['B k10 qo ka3K ka1H k16 k>29 u5 u>5', 'ürün sartli 34'], ['S k10 ka2K k18 u5 qR k>30 u>5', 'ürün red 35'], ['B M m5 qo ma1H k20 m4 u5 k>20 m>9 u>5', 'ürün sartli 34'],
      ['S X u10 ua2K u23 u>35', 'ürün serbest 35'], ['S X u10 ua2K u23 qR u>35', 'ürün red 35'],
    ] as const) assert.equal(await kos(dizi, baska), beklenen, dizi);
  });
  // 5803, 5805: lotun bir kısmı reddedilince ya da beklemeye alınınca iş kendi lotundaki sağlam parçasını saymayı sürdürür; kırmızı ne kadarsa ürün de o kadar kırmızıdır.
  for (const baska of [false, true]) test(`5803: lotun bir kısmının kararı öteki işin sağlam parçasını tutmaz${baska ? ' (OP 30 başka istasyonda)' : ''}`, async () => {
    for (const [dizi, beklenen] of [
      ['S yR25 u5', 'OP10 red 25, OP10 serbest 5, OP20 serbest 5'], ['S k10 yR25 u5 k13 yo12 k7 yS14 k>30 u>5', 'ürün red 21, ürün serbest 14'],
      ['S M m10 yR25 u5 k20 yS14 m>10 k>20 u>5', 'ürün red 11, ürün serbest 24'], ['S yR25 yo12 yS14 u5 k30 k>30 u>5', 'ürün red 11, ürün serbest 24'],
      ['S k30 yB5 u5 u>5 k>30', 'ürün karar_bekliyor 5, ürün serbest 30'], ['B yS12 k12 u5', 'OP10 karar_bekliyor 18, OP20 karar_bekliyor 5, OP20 serbest 12'],
    ] as const) assert.equal(await kos(dizi, baska), beklenen, dizi);
  });
});
