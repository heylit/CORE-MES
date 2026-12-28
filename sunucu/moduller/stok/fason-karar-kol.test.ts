import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { uretimGirisiSorgusu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { uretimGirisiTablosu } from './servis/uretim-girisi.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5389: dönüşü kalite kararına giren fasonda son karar, katılacak parça beklenirken de yazılır; yalnız operasyon açık kalır. K numaraları planın
// kabul maddeleridir. Veriler uydurmadır.
const DALLI: DalAdimi[] = [
  { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 40, oncul: [20, 30] },
];
const BIRLESEN: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 40, oncul: [10, 30] }];
const BEKLIYOR = /^katılacak parça bekleniyor/;

describe('5389 katılacak parça beklenirken fason kararı (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_fason_karar_kol');
  const { o, istek, gidis, donusYazildi, tamamla, say } = t;
  interface Karar { bekleyenAdet: number; adimKapandi: boolean; acikKaldi: string | null; mesaj?: string }
  const karar = (x: FasonIsi, g: { serbest?: number; sartli?: number; red?: number }) => istek<Karar>('yonetici', 'POST', `/kalite-merkezi/giris/fason/${String(x.isEmriId)}/karar`, { not: 'ORN', ...g });
  const adim = async (x: FasonIsi): Promise<[string, number | null]> => {
    const a = (await o().sahip.tek<{ d: string; k: number | null }>('SELECT durum AS d, gkk_kabul_adet AS k FROM uretim_emirleri_is_emri WHERE id = $1', [x.isEmriId]))!;
    return [a.d, a.k];
  };
  // Üretim girişi tablosunun satırı: [bitirilmedi, katılacak adet].
  const satir = async (x: FasonIsi): Promise<[boolean, number | null]> => {
    const no = (await o().sahip.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [x.k.id]))!.n;
    const c = await istek<{ satirlar: { emirId: number; operasyonlar: { isEmriId: number; bitirilmedi: boolean; katilacak: { adet: number } | null }[] }[] }>('yonetici', 'GET', `/stok/uretim-girisi-tablosu?suzgec=hepsi&ara=${encodeURIComponent(no)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const a = c.govde.satirlar.find((e) => e.emirId === x.k.id)!.operasyonlar.find((y) => y.isEmriId === x.isEmriId)!;
    return [a.bitirilmedi, a.katilacak?.adet ?? null];
  };
  const tablodanBitir = (x: FasonIsi, n: number) => {
    const ayni = (adet: number) => ({ eski: adet, yeni: adet });
    return istek('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', {
      operasyonlar: [{ isEmriId: x.isEmriId, giden: ayni(n), saglam: ayni(n), hurda: ayni(0), bitir: true }], operatorId: null, tarih: null, neden: null, hurdaNedeniId: null, onaylanan: [],
    });
  };
  const kalite = async (malzemeId: number): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ q: string; m: number }>(
    `SELECT b.kalite_durumu AS q, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = $1 AND b.miktar <> 0 AND k.tur <> 'istasyon' GROUP BY 1 ORDER BY 1`, [malzemeId])).map((r) => [r.q, r.m]));
  const acikKaldi = (c: { durum: number; govde: Karar }): void => {
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.bekleyenAdet, c.govde.adimKapandi], [0, false]);
    assert.match(c.govde.acikKaldi ?? '', BEKLIYOR);
  };
  // İlk operasyonda bir parça hatalı (ya da iki) ayrılır, kalanı sayılır.
  const kur = async (g: Parameters<typeof t.isKur>[0] = {}, hatali = 1): Promise<{ x: FasonIsi; kayit: number; ikinci: number | undefined }> => {
    await t.karantinaAc();
    const x = await t.isKur({ adimlar: DALLI, fasonOp: 20, kontrol: 'karantina', ...g });
    await t.makineVer(x.k.id);
    await t.tx((db) => emirBaslat(db, t.kim('operator'), x.k.id));
    const kayitlar: number[] = [];
    for (let i = 0; i < hatali; i += 1) {
      const h = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(x.k.id)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1 });
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      kayitlar.push(h.govde.kayitId);
    }
    await t.sayimYaz(x.k.id, 1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.k.id, 'onay'));
    await t.sayimYaz(x.k.id, 8 - hatali);
    await t.bitir(x.k.id);
    return { x, kayit: kayitlar[0]!, ikinci: kayitlar[1] };
  };
  const gidipDon = async (x: FasonIsi, adet: number, kart = x.k.ham): Promise<void> => {
    assert.equal(await gidis(x, adet), 0);
    await donusYazildi({ ...x, k: { ...x.k, ham: kart } }, adet);
  };
  const hataliya = (kayit: number, k: 'hurda' | 'rework') => t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kayit, { karar: k, not: 'ORN', ncrKimlik: null }));
  // Rework ve tekrar operasyonu sayılır, parça ana işe katılır.
  const katil = async (kayit: number): Promise<void> => {
    await hataliya(kayit, 'rework');
    const is = (await o().sahip.tek<{ e: number }>("SELECT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE tur = 'rework' ORDER BY id DESC LIMIT 1"))!.e;
    await say(is, 1); await say(is, 1);
  };
  const sonunaDek = async (x: FasonIsi, adet: number): Promise<void> => {
    await t.istasyonaAl(x);
    await say(x.k.id, adet, 0, 30); await say(x.k.id, adet, 0, 40);
  };

  for (const kanal of ['ret', 'terminal'] as const) describe(kanal, () => {
    t.kanaliAyarla(kanal);
    test('K1, K5, K3: son karar yazılır, operasyon açık kalır; katılan parçanın kararı bitirir', async () => {
      const { x, kayit } = await kur();
      await gidipDon(x, 8);
      const ilk = await karar(x, { serbest: 3 });
      assert.deepEqual(ilk.govde, { bekleyenAdet: 5, adimKapandi: false, acikKaldi: null });
      assert.deepEqual(await satir(x), [false, 1], 'karar beklerken');
      acikKaldi(await karar(x, { serbest: 5 }));
      assert.deepEqual([await kalite(x.k.ham), (await adim(x))[1], await satir(x)], [{ serbest: 40 }, 8, [false, 1]]);
      assert.equal(await tamamla(x), 409, 'elle tamamlama katılacak parçayı bekler');
      await katil(kayit);
      await gidipDon(x, 1);
      assert.deepEqual((await karar(x, { serbest: 1 })).govde, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
      assert.deepEqual(await adim(x), ['tamam', 9]);
      await sonunaDek(x, 9);
      await t.denkMi(x.k);
    });
    for (const yol of ['elle', 'tablo'] as const) test(`K4: karardan sonra hatalı hurda edilir; operasyon ${yol} bitirilir, iş kalanla biter`, async () => {
      const { x, kayit } = await kur();
      await gidipDon(x, 8);
      acikKaldi(await karar(x, { serbest: 8 }));
      await hataliya(kayit, 'hurda');
      assert.deepEqual(await satir(x), [true, null], 'bitirilmedi yazar');
      if (yol === 'elle') assert.equal(await tamamla(x), 200);
      else { const c = await tablodanBitir(x, 8); assert.equal(c.durum, 200, JSON.stringify(c.govde)); }
      assert.deepEqual((await satir(x))[0], false);
      assert.deepEqual(await adim(x), ['tamam', 8]);
      await sonunaDek(x, 8);
      await t.denkMi(x.k);
    });
  });
  test('K2: üç sonuç tek kararda; red karantinada red durur', async () => {
    const { x } = await kur();
    await gidipDon(x, 8);
    acikKaldi(await karar(x, { serbest: 4, sartli: 2, red: 2 }));
    assert.deepEqual([await kalite(x.k.ham), (await adim(x))[1]], [{ red: 10, sartli: 10, serbest: 20 }, 6]);
  });
  test('K6: hatalı önce hurda edilmişse son karar operasyonu bitirir', async () => {
    const { x, kayit } = await kur();
    await gidipDon(x, 8);
    await hataliya(kayit, 'hurda');
    assert.deepEqual(await satir(x), [false, null], 'karar bekleyen fasonu karar bitirir');
    assert.deepEqual((await karar(x, { serbest: 8 })).govde, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
  });
  test('K7: düz rotada parçanın katılacağı yer ileri kayar, son karar operasyonu bitirir', async () => {
    const { x } = await kur({ adimlar: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }] });
    await gidipDon(x, 8);
    assert.deepEqual((await karar(x, { serbest: 8 })).govde, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
  });
  test('K9: birleşme operasyonunun kendisi fasonda', async () => {
    const { x, kayit } = await kur({ adimlar: BIRLESEN, fasonOp: 40 });
    await say(x.k.id, 9, 0, 30);
    const urun = (await o().sahip.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [x.k.id]))!.no;
    await gidipDon(x, 8, urun);
    acikKaldi(await karar(x, { serbest: 8 }));
    assert.deepEqual(await kalite(urun), { serbest: 8 });
    await katil(kayit);
    await gidipDon(x, 1, urun);
    assert.equal((await karar(x, { serbest: 1 })).govde.adimKapandi, true);
    assert.deepEqual([await adim(x), await kalite(urun)], [['tamam', 9], { serbest: 9 }]);
  });
  // Düz rotada planlama 3 parçayı OP 10'dan önce böler; parti OP 20'de katılacaktır.
  const partili = async (): Promise<{ x: FasonIsi; parti: number }> => {
    await t.karantinaAc();
    const x = await t.isKur({ adimlar: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }], fasonOp: 20, kontrol: 'karantina' });
    const b = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(x.k.id)}/bol`, { adimSira: 1, adet: 3, birlesmeOpNo: 20, surum: await t.surum(x.k.id) });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    await say(x.k.id, 6, 0, 10);
    assert.equal((await t.gidisYaz(x, 6)).durum, 409, 'sırası bekleyen operasyon parti gelmeden başlamaz');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE id = $1", [x.isEmriId]);
    await gidipDon(x, 6);
    return { x, parti: b.govde.altEmirId };
  };
  test('K8: ana işin son kararı parti beklenirken yazılır, partinin kararı bitirir', async () => {
    const { x, parti } = await partili();
    acikKaldi(await karar(x, { serbest: 6 }));
    await say(parti, 3, 0, 10);
    await gidipDon(x, 3);
    assert.deepEqual((await karar(x, { serbest: 3 })).govde, { bekleyenAdet: 0, adimKapandi: true, acikKaldi: null });
    assert.deepEqual([await adim(x), await kalite(x.k.ham)], [['tamam', 9], { serbest: 45 }]);
  });
  test('K11: karardan sonra gidiş düzeltilir; düzeltme yazılır, operasyonun açık kalma nedeni uyarıdır', async () => {
    const { x } = await kur();
    await gidis(x, 8);
    await donusYazildi(x, 7);
    assert.deepEqual((await karar(x, { serbest: 7 })).govde, { bekleyenAdet: 0, adimKapandi: false, acikKaldi: null }, 'bir parça hâlâ firmada');
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET saglam_adet = 7 WHERE uretim_emri_id = $1 AND op_no = 10', [x.k.id]);
    const d = await t.gidisDuzelt(x, 7) as { durum: number; govde: { uyarilar?: string[]; mesaj?: string } };
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(d.govde.uyarilar?.length, 1, JSON.stringify(d.govde.uyarilar));
    assert.match(d.govde.uyarilar![0]!, /^Fason adımı açık kaldı: katılacak parça bekleniyor/);
    assert.equal((await adim(x))[1], 7);
  });
  test('K12: kesirli parçada son karar red; katılan parça ayrıca karara girer, adetler ve miktarlar tutar', async () => {
    const { x, kayit } = await kur({ adimlar: [{ ...DALLI[0]!, ham: '1.6666' }, ...DALLI.slice(1)] });
    await gidipDon(x, 8);
    assert.equal((await karar(x, { serbest: 5 })).durum, 200);
    acikKaldi(await karar(x, { red: 3 }));
    await katil(kayit);
    await gidipDon(x, 1);
    assert.equal((await karar(x, { serbest: 1 })).govde.adimKapandi, true);
    assert.deepEqual([await kalite(x.k.ham), await adim(x)], [{ red: 5, serbest: 10 }, ['tamam', 6]]);
  });
  test('K12: kesirli parçada karardan sonra hatalı hurda edilir; karantinada karar bekleyen küsurat kalmaz', async () => {
    const { x, kayit } = await kur({ adimlar: [{ ...DALLI[0]!, ham: '1.6666' }, ...DALLI.slice(1)] });
    await gidipDon(x, 8);
    await karar(x, { serbest: 5 });
    acikKaldi(await karar(x, { red: 3 }));
    await hataliya(kayit, 'hurda');
    assert.equal(await tamamla(x), 200);
    assert.deepEqual([await kalite(x.k.ham), await adim(x)], [{ red: 5, serbest: 8.333 }, ['tamam', 5]]);
  });
  test('K4b: parça kalitede kabul edilir; katılır, onun kararı operasyonu bitirir', async () => {
    const { x, kayit } = await kur();
    await gidipDon(x, 8);
    acikKaldi(await karar(x, { serbest: 8 }));
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kayit, { karar: 'kabul', not: 'ORN', ncrKimlik: null }));
    assert.deepEqual(await satir(x), [false, null], 'gönderilecek parça var');
    await gidipDon(x, 1);
    assert.equal((await karar(x, { red: 1 })).govde.adimKapandi, true);
    assert.deepEqual(await adim(x), ['tamam', 8]);
  });
  test('K4b: karardan sonra planlamanın böldüğü parti iptal edilir; operasyon bitirilmedi görünür ve elle biter', async () => {
    const { x, parti } = await partili();
    acikKaldi(await karar(x, { serbest: 6 }));
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${String(parti)}/iptal`, { surum: await t.surum(parti) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await satir(x), [true, null]);
    assert.equal(await tamamla(x), 200);
    assert.deepEqual(await adim(x), ['tamam', 6]);
  });
  test('K4c: iki hatalıdan biri hurda, biri rework; elle bitirme rework\'tekini bekler, onun kararı bitirir', async () => {
    const { x, kayit, ikinci } = await kur({}, 2);
    await gidipDon(x, 7);
    acikKaldi(await karar(x, { serbest: 7 }));
    await hataliya(ikinci!, 'hurda');
    assert.deepEqual([await satir(x), await tamamla(x)], [[false, 1], 409]);
    await katil(kayit);
    await gidipDon(x, 1);
    assert.equal((await karar(x, { serbest: 1 })).govde.adimKapandi, true);
    assert.deepEqual(await adim(x), ['tamam', 8]);
  });
  test('K13: iki kişi son parçalara, biri de hatalının hurdasına aynı anda karar verir; kararlardan biri yazılır, kilitlenme olmaz', async () => {
    for (let tur = 0; tur < 6; tur += 1) {
      const { x, kayit } = await kur();
      await gidipDon(x, 8);
      const [a, b] = await Promise.all([karar(x, { serbest: 8 }), karar(x, { serbest: 8 }), hataliya(kayit, 'hurda')]);
      assert.deepEqual([a.durum, b.durum].sort(), [200, 409], JSON.stringify([a.govde, b.govde]));
      const [durum, kabul] = await adim(x);
      assert.equal(kabul, 8);
      // Hurda önce yazıldıysa karar bitirir; sonra yazıldıysa operasyon elle biter.
      assert.deepEqual([await satir(x), durum === 'tamam' ? 200 : await tamamla(x)], [[durum !== 'tamam', null], 200]);
      assert.deepEqual(await kalite(x.k.ham), { serbest: 40 });
    }
  });
  test('K15: karar bekleyen her fason üretim girişi tablosuna en çok bir sorgu ekler', async () => {
    await t.karantinaAc();
    const say_ = () => t.tx(async (db) => {
      let n = 0;
      const hedef = db as unknown as Record<'sorgu' | 'tek', (...a: unknown[]) => unknown>;
      for (const ad of ['sorgu', 'tek'] as const) { const asil = hedef[ad]; hedef[ad] = (...a) => { n += 1; return asil.apply(db, a); }; }
      await uretimGirisiTablosu(db, uretimGirisiSorgusu.parse({ suzgec: 'hepsi' }));
      return n;
    });
    const bekleyen = async (): Promise<void> => {
      const x = await t.isKur({ kontrol: 'karantina' });
      await say(x.k.id, 9, 0, 10);
      await gidipDon(x, 9);
    };
    await bekleyen();
    const once = await say_();
    await bekleyen(); await bekleyen();
    assert.ok(await say_() - once <= 2);
  });
});
