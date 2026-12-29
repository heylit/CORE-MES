import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { KmGirisBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { UretimAkisiCsvCevabi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import type { EmrinMuayeneleriCevabi, MuayeneAyrintisi, MuayeneSatiri } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import type { FasonIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { TamMuayeneTanimi } from '#paylasilan/kaynakta-muayene.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { isEmirleriniYenile, type IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import type { Cevap } from './elle-payi-ortak.test.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5526: fasoncunun yanındaki kaynağında muayene. Kabul edilen döner, ret edilen firmada kırmızı olur ve uygunsuzluğu açılır.
// Her yol üretim lotu akışı kapalı ve açık koşar.
type Ileti = { mesaj?: string };
for (const lotlu of [false, true]) describe(`stok: firmadaki kaynağında muayene, üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'} (5526; gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
  const t = fasonOrtami(`stok_firmada_muayene_${lotlu ? 'lot' : 'lotsuz'}`);
  const { o, istek } = t;
  let kym = 0;
  let depo = 0;
  before(async () => {
    await t.karantinaAc();
    await t.kisiEkle('kalite', 'kalite');
    kym = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KYM'"))!.id;
    depo = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'FM-DEPO', 'Deneme depo', 'depo_zemini' FROM stok_depo RETURNING id"))!.id;
    if (lotlu) await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
  });
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const ret = (c: Cevap<unknown>, durum: number, mesaj: string | RegExp): void => {
    assert.equal(c.durum, durum, JSON.stringify(c.govde));
    const m = (c.govde as Ileti).mesaj ?? '';
    if (typeof mesaj === 'string') assert.equal(m, mesaj); else assert.match(m, mesaj);
  };
  const tanim = (ek: Partial<TamMuayeneTanimi> = {}): TamMuayeneTanimi => ({ yer: 'firmada', yapan: 'musteri', haberGun: 3, belgeler: [], ...ek });

  async function malzemeVer(x: FasonIsi, miktar: string): Promise<void> {
    if (!lotlu) {
      await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', $3, now())", [x.k.ham, x.k.konum, miktar]);
      return;
    }
    tamam(await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: x.k.ham, miktar, konumId: depo }] }));
    const parti = (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [x.k.ham]))!.id;
    const { teslim } = tamam(await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.k.ham, miktar, statuId: null, partiId: parti, kaynak: { konumId: depo }, hedef: { istasyonId: t.istasyon() }, uretimEmriId: x.k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    tamam(await istek('operator', 'POST', `/stok/teslimler/${teslim.id}/teslim-al`, { surum: teslim.surum, alinan: miktar }));
  }
  // OP10 iş, OP20 fason, OP30 firmada muayene, OP40 iş (son: muayene son adımdır); ikinciFason verilirse OP40 fasondur.
  async function hazirla(g: { muayene?: Partial<TamMuayeneTanimi>; son?: boolean; ikinciFason?: number } = {}): Promise<{ x: FasonIsi; m: number }> {
    const opEk: Record<number, Partial<IsEmriGirdisi>> = {
      30: { kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 2, kontrolDisi: true, operasyonTipiId: kym, muayene: tanim(g.muayene) },
    };
    if (g.ikinciFason !== undefined) opEk[40] = { kaynak: { tur: 'fason', id: g.ikinciFason }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3 };
    const x = await t.isKur({
      opEk, kontrol: 'karantina', adet: 13, stok: '0', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, ...(g.son === true ? [] : [{ op: 40 }])],
    });
    await malzemeVer(x, '65');
    await t.say(x.k.id, 13, 0, 10);
    return { x, m: await t.adimi(x.k.id, 30) };
  }
  const ayrinti = async (m: number, kim = 'yonetici'): Promise<MuayeneAyrintisi> => tamam(await istek<MuayeneAyrintisi>(kim, 'GET', `/kaynakta-muayeneler/${m}`));
  const satir = async (m: number): Promise<MuayeneSatiri | undefined> => (tamam(await istek<KmGirisBekleyenCevabi>('yonetici', 'GET', '/kalite-merkezi/giris/bekleyenler')).muayeneler ?? []).find((s) => s.isEmriId === m);
  interface KararEki { bekleyen?: number; kararNo?: number; kurulus?: string | null; hurdaNedeniKodu?: string | null; muayeneTarihi?: string }
  const karar = async (m: number, kabul: number, red: number, ek: KararEki = {}, kim = 'yonetici', kimlik: string = randomUUID()): Promise<Cevap<{ ayrinti: MuayeneAyrintisi; uyari: string | null; mesaj?: string }>> => {
    const a = ek.bekleyen === undefined || ek.kararNo === undefined ? await ayrinti(m) : null;
    return istek(kim, 'POST', `/kaynakta-muayeneler/${m}/karar`, {
      bekleyen: a?.satir.bekleyen, kararNo: a?.kararNo, kabul, red, muayeneEden: 'ORN kişi', kurulus: 'ORN kuruluş', muayeneTarihi: tesisGunu(Date.now()), ...(red > 0 ? { hurdaNedeniKodu: 'EP-H' } : {}), aciklama: null, ...ek, // saat-serbest: sunucu da aynı gerçek günü okur
    }, kimlik);
  };
  const geriAl = (m: number, no: number): Promise<Cevap<Ileti>> => istek('yonetici', 'POST', `/kaynakta-muayeneler/${m}/kararlar/${no}/geri-al`, { neden: 'ORN yanlış adet' });
  const adimlar = async (x: FasonIsi): Promise<string> => (await o().sahip.sorgu<{ op: number; d: string; s: number | null }>(
    'SELECT op_no AS op, durum AS d, saglam_adet AS s FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no >= 20 ORDER BY sira', [x.k.id])).map((a) => `${a.op}:${a.d}:${a.s ?? '-'}`).join(' ');
  const emir = async (x: FasonIsi): Promise<string> => (await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [x.k.id]))!.d;
  const siparis = async (x: FasonIsi): Promise<number> => {
    const id = await t.hizmetSiparisi(x.firma);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 20 WHERE id = $1', [id]);
    return id;
  };
  const donus = async (x: FasonIsi, adet: number, fasonIsi: { hasarAdet?: number; retAdet?: number; dogrudanSevk?: boolean } = {}, siparisSatirId?: number): Promise<Cevap<Ileti>> =>
    t.donus(x, adet, { fasonIsi: { isEmriId: x.isEmriId, ...fasonIsi }, siparisSatirId: siparisSatirId ?? await siparis(x) });
  // Firmadaki parça, adet olarak: kalite durumuna göre.
  const firmada = async (x: FasonIsi): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ q: string; m: number }>(
    `SELECT b.kalite_durumu AS q, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE k.firma_id = $1 GROUP BY 1 HAVING sum(b.miktar) <> 0 ORDER BY 1`, [x.firma])).map((s) => [s.q, s.m / 5]));
  // İçeri girmiş parça.
  const iceride = async (x: FasonIsi): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ q: string; m: number }>(
    `SELECT b.kalite_durumu AS q, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE k.firma_id IS NULL AND b.malzeme_id = $1 AND b.statu_id IS NOT NULL GROUP BY 1 HAVING sum(b.miktar) <> 0 ORDER BY 1`, [x.k.ham])).map((s) => [s.q, s.m / 5]));
  type Govde = Record<string, unknown>;
  const ncr = async (m: number, no: number): Promise<{ govde: Govde; surum: number } | null> => await o().sahip.tek<{ govde: Govde; surum: number }>(
    "SELECT govde, surum::int AS surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [`ncr-muayene-${m}-${no}`]) ?? null;
  // Uygunsuzluğun penceresi: sorulan her lotun bütünü (ya da verilen adet) serbest bırakılır.
  async function ncrKapat(m: number, no: number, mrb: string, adet?: number): Promise<string | null> {
    const kimlik = `ncr-muayene-${m}-${no}`;
    const n = (await ncr(m, no))!;
    const { partiler } = tamam(await istek<{ partiler: { partiId: number; redMiktar: string }[] }>('yonetici', 'GET', `/kalite-merkezi/ncr/${kimlik}/karantina-partileri`));
    return tamam(await istek<{ uyari?: string | null }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, {
      govde: { ...n.govde, durum: 'Kapalı', mrb, mrbGerekce: 'ORN gerekçe' }, surum: n.surum,
      serbestMiktarlar: partiler.map((p) => ({ partiId: p.partiId, miktar: adet === undefined ? p.redMiktar : String(adet * 5) })),
    })).uyari ?? null;
  }
  // Kalite kişisinin bu muayenedeki açık görevi.
  const acikGorev = async (m: number): Promise<number> => (await o().sahip.tek<{ n: number }>(
    `SELECT count(*)::int AS n FROM bildirim_kaydi
      WHERE tekil_anahtar = 'uretim-emirleri.kaynakta-muayene-bekliyor:muayene:' || $1 AND yapildi IS NULL AND kisi_id = (SELECT id FROM kisi WHERE kullanici_adi = 'kalite')`, [m]))!.n;
  const ozet = async (m: number): Promise<[number, number, number]> => { const s = (await ayrinti(m)).satir; return [s.bekleyen, s.kabul, s.red]; };

  test('F1: 5 ve 8 olarak giden parçanın kararı kısım kısım verilir; ret firmada kırmızı olur, uygunsuzluğu açılır, dönünce iş 12 ile biter', async () => {
    const { x, m } = await hazirla();
    ret(await karar(m, 1, 0), 400, /0 adedi aşıyor/);
    await t.gidis(x, 5);
    assert.equal((await satir(m))?.bekleyen, 5);
    tamam(await karar(m, 5, 0));
    assert.equal((await satir(m))?.bekleyen, 0, 'kalan parça gelene kadar satır karar beklemez');
    tamam(await donus(x, 5));
    await t.gidis(x, 8);
    assert.equal((await satir(m))?.bekleyen, 8, 'ikinci gidiş yeniden karar bekler');
    ret(await donus(x, 1), 409, /./);
    tamam(await karar(m, 7, 1));
    assert.deepEqual(await firmada(x), { red: 1, serbest: 7 });
    const donecek = tamam(await istek<FasonIsleriCevabi>('yonetici', 'GET', `/stok/fason-isleri?isEmriId=${x.isEmriId}`)).isler[0];
    assert.deepEqual(donecek?.muayene, { kabul: 7, ret: 1, bekleyen: 0 }, 'mal kabul formu saydığını buna göre sorar');
    const n = await ncr(m, 2);
    assert.deepEqual([n?.govde.miktar, n?.govde.mrb, n?.govde.durum], [1, 'Karar bekliyor', 'Açık']);
    assert.match(String(n?.govde.tanim), /Kaynağında muayenede ret: .* OP 30, 1 adet, neden .*Parça firmada/);
    tamam(await donus(x, 8, { retAdet: 1 }));
    assert.deepEqual(await firmada(x), {});
    assert.equal((await iceride(x)).red, 1, 'ret edilen parça kırmızı girer');
    assert.match(await adimlar(x), /30:tamam:12/);
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 12, 0, 40);
    assert.equal(await emir(x), 'bitti');
  });

  test('F2: istenen belge yüklenmeden kabul yazılmaz, her kısmi karar kendi belgesini ister; hepsi ret olan kararda istenmez', async () => {
    const { x, m } = await hazirla({ muayene: { belgeler: ['Muayene raporu'] } });
    await t.gidis(x, 13);
    ret(await karar(m, 5, 0), 409, /Eksik: Muayene raporu/);
    ret(await karar(m, 4, 1), 409, /Eksik: Muayene raporu/);
    assert.deepEqual([await firmada(x), await ncr(m, 1)], [{ serbest: 13 }, null], 'reddedilen karar iz bırakmaz');
    tamam(await karar(m, 0, 2));
    assert.deepEqual(await firmada(x), { red: 2, serbest: 11 });
  });

  test('F3: kararı beklenen parça hasarlı da dönebilir; yalnız hasar ve kabul, ret, hasar birlikte dönüş firmayı boşaltır, iş kabul edilenle biter', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 9, 3));
    assert.deepEqual([await ozet(m), await acikGorev(m)], [[1, 9, 3], 1], 'karar bekleyen parça varken görev açık kalır');
    ret(await donus(x, 13, { retAdet: 3 }), 409, /muayeneden geçen 9, ret edilen 3 adet dönebilir; 1 adet karar bekliyor/);
    // 1 parça firmada bozuldu: sağlam girilmeden yazılır.
    tamam(await donus(x, 0, { hasarAdet: 1 }));
    assert.deepEqual(await firmada(x), { red: 3, serbest: 9 }, 'hasar serbestten düşer, ret firmada kalır');
    assert.deepEqual(await ozet(m), [1, 9, 3], 'hasar kabul edilenden düşer, bekleyen durur');
    tamam(await karar(m, 1, 0));
    assert.equal(await acikGorev(m), 0);
    ret(await donus(x, 5, { retAdet: 4 }), 409, /Firmada ret edilmiş 3 parça var/);
    tamam(await donus(x, 6, { retAdet: 1, hasarAdet: 1 }));
    assert.deepEqual([await firmada(x), (await iceride(x)).red], [{ red: 2, serbest: 3 }, 1]);
    tamam(await donus(x, 5, { retAdet: 2 }));
    assert.deepEqual([await firmada(x), (await iceride(x)).red], [{}, 3]);
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 8, 0, 40);
    assert.equal(await emir(x), 'bitti');
  });

  test('F19: kabul edilenin hepsi dönerken yazılan hasar ret edilenden düşer; firmada kırmızı olmayan parça ret diye dönemez', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 10, 3));
    tamam(await donus(x, 12, { retAdet: 2, hasarAdet: 1 }));
    assert.deepEqual([await firmada(x), (await iceride(x)).red], [{}, 2], 'dönen 10 kabul edilene hasar dokunmaz');
    const y = await hazirla();
    await t.gidis(y.x, 13);
    tamam(await karar(y.m, 11, 2));
    // Karar durduğu hâlde stoktaki kırmızı kalkmış.
    await o().sahip.sorgu(`UPDATE stok_bakiye SET kalite_durumu = 'sartli' WHERE kalite_durumu = 'red' AND konum_id IN (SELECT id FROM stok_konum WHERE firma_id = $1)`, [y.x.firma]);
    const once = await firmada(y.x);
    ret(await donus(y.x, 13, { retAdet: 2 }), 400, /ret edilen parça firmadaki stokta kırmızı değil/);
    assert.deepEqual(await firmada(y.x), once);
  });

  test('F4: karar geri alınınca ret kırmızıdan çıkar, uygunsuzluk gerekçesiyle kapanır, parça yeniden karar bekler; dönmüş parçanın kararı geri alınmaz', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 5, 0));
    tamam(await karar(m, 6, 2));
    tamam(await geriAl(m, 2));
    const n = await ncr(m, 2);
    assert.deepEqual([n?.govde.durum, n?.govde.mrbGerekce], ['Kapalı', 'Muayene kararı geri alındı: ORN yanlış adet']);
    // Uygunsuzluğun defterindeki her hareket (ret ve geri alma) stoğun tutma kaydında da vardır (5563).
    assert.deepEqual(await o().sahip.tek(`SELECT count(*)::int AS defter, count(t.id)::int AS tutma FROM kalite_merkezi_karantina k
      LEFT JOIN stok_tutan_olayi t ON t.hareket_id = k.stok_hareketi_id AND t.kayit = k.ncr_kimlik AND t.olay <> 'kapanis' WHERE k.ncr_kimlik = $1`, [`ncr-muayene-${m}-2`]), { defter: 2, tutma: 2 });
    assert.deepEqual([await firmada(x), await ozet(m), await acikGorev(m)], [{ serbest: 13 }, [8, 5, 0], 1], 'geri alınan karar görevi yeniden açar');
    tamam(await geriAl(m, 1));
    assert.deepEqual([await adimlar(x), await ozet(m)], ['20:calisiyor:- 30:bekliyor:- 40:bekliyor:-', [13, 0, 0]]);
    tamam(await karar(m, 12, 1));
    assert.equal((await ncr(m, 3))?.govde.miktar, 1);
    tamam(await donus(x, 5));
    ret(await geriAl(m, 3), 409, /OP 40|firmadan döndü/);
    assert.deepEqual(await firmada(x), { red: 1, serbest: 7 });
  });

  test('F5: firmadaki retin uygunsuzluğu "kullan" diye kapanınca parça kabul edilen olur, muayenesi yinelenmez; karar artık geri alınmaz', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 10, 3));
    // Uygunsuzluk adedi lot başına sorar; lotsuz parçanın hepsi bırakılır.
    const kullanilan = lotlu ? 2 : 3;
    await ncrKapat(m, 1, 'Olduğu gibi kullan', 2);
    assert.deepEqual([(await ozet(m))[0], await firmada(x)], [0, lotlu ? { red: 1, serbest: 12 } : { serbest: 13 }]);
    assert.match(await adimlar(x), new RegExp(`30:tamam:${10 + kullanilan}`));
    ret(await geriAl(m, 1), 409, /uygunsuzluğu karara bağlandı/);
    tamam(await donus(x, 13));
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 10 + kullanilan, 0, 40);
    assert.equal(await emir(x), 'bitti');
  });

  test('F6: firmada yeniden işlenen parça yeniden muayene bekler, kararı verilince döner', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 11, 2));
    await ncrKapat(m, 1, 'Yeniden işle');
    assert.deepEqual([(await ozet(m))[0], await firmada(x), await acikGorev(m)], [2, { serbest: 13 }, 1], 'yeniden işlenen parça görevi yeniden açar');
    ret(await donus(x, 13), 409, /muayeneden geçen 11 adet dönebilir; 2 adet karar bekliyor/);
    tamam(await karar(m, 2, 0));
    tamam(await donus(x, 13));
    assert.deepEqual([await firmada(x), await adimlar(x)], [{}, '20:calisiyor:- 30:tamam:13 40:bekliyor:-']);
  });

  test('F21: aynı işte iki ret ayrı kararla kapanınca her parça kendi uygunsuzluğunun kararıyla serbest kalır', async () => {
    const iki = async (): Promise<number> => {
      const { x, m } = await hazirla();
      await t.gidis(x, 13);
      tamam(await karar(m, 4, 1));
      tamam(await karar(m, 5, 3));
      return m;
    };
    const saglam = async (m: number): Promise<number> => (await o().sahip.tek<{ s: number }>('SELECT saglam_adet AS s FROM uretim_emirleri_is_emri WHERE id = $1', [m]))!.s;
    const a = await iki();
    await ncrKapat(a, 2, 'Yeniden işle');
    await ncrKapat(a, 1, 'Olduğu gibi kullan');
    assert.deepEqual([(await ozet(a))[0], await saglam(a)], [3, 10], 'yeniden işlenecek 3 parça muayenesiz serbest kalmaz');
    const b = await iki();
    await ncrKapat(b, 2, 'Olduğu gibi kullan');
    await ncrKapat(b, 1, 'Yeniden işle');
    assert.deepEqual([(await ozet(b))[0], await saglam(b)], [1, 12]);
  });

  test('F22: aynı işte başka ret varken karar geri alınır; kapanışı bunu bekleyen ret de kendi kararıyla serbest kalır', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 4, 1));
    tamam(await karar(m, 5, 3));
    tamam(await geriAl(m, 2));
    assert.deepEqual([await firmada(x), await ozet(m)], [{ red: 1, serbest: 12 }, [8, 4, 1]], 'öteki ret kırmızı kalır');
    tamam(await karar(m, 5, 3));
    await ncrKapat(m, 1, 'Olduğu gibi kullan');
    tamam(await geriAl(m, 3));
    assert.deepEqual([await firmada(x), (await ozet(m))[0]], [{ serbest: 13 }, 8]);
    assert.match(await adimlar(x), /30:tamam:5/);
  });

  if (lotlu) test('F23: öteki ret "Yeniden işle" ile kapanmış beklerken karar geri alınmaz; ileti çıkışı söyler, iz kalmaz', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 4, 1));
    tamam(await karar(m, 5, 3));
    await ncrKapat(m, 1, 'Yeniden işle');
    const once = [await firmada(x), await ozet(m), (await ncr(m, 2))?.govde.durum];
    ret(await geriAl(m, 2), 409, /Kalite Merkezi > Uygunsuzluk sayfasından kapatın/);
    assert.deepEqual([await firmada(x), await ozet(m), (await ncr(m, 2))?.govde.durum], once);
  });

  test('F24: karar yokken gidenin hepsi hasar yazılırsa görev kapanır, sonraki gidiş yeniden açar', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 2);
    assert.equal(await acikGorev(m), 1);
    tamam(await donus(x, 0, { hasarAdet: 2 }));
    assert.deepEqual([(await ozet(m))[0], await acikGorev(m)], [0, 0]);
    await t.gidis(x, 5);
    assert.deepEqual([(await ozet(m))[0], await acikGorev(m)], [5, 1]);
  });

  test('F25: karar, uygunsuzluk kaydının kilidini emirden önce bekler; kapanışla ters sırada kilitlenmez', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    const a = await ayrinti(m);
    let bitti = false;
    let yazilan: Promise<void> | null = null;
    await o().sahip.tx(async (db) => {
      await db.sorgu('LOCK TABLE kalite_merkezi_belge IN SHARE ROW EXCLUSIVE MODE');
      yazilan = karar(m, 13, 0, { bekleyen: a.satir.bekleyen, kararNo: a.kararNo }).then((c) => { tamam(c); bitti = true; });
      await new Promise((r) => { setTimeout(r, 700); });
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE NOWAIT', [x.k.id]);
      assert.equal(bitti, false);
    });
    await yazilan;
    assert.deepEqual(await ozet(m), [0, 13, 0]);
  });

  test('F26: karar satırı tutulmadan önce onaylanmış adımda onaylanan yeniden karar beklemez, sonra giden bekler', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 5);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', saglam_adet = 5, baslama = now(), bitis = now() WHERE id = $1", [m]);
    assert.deepEqual((await ozet(m))[0], 0);
    await t.gidis(x, 8);
    assert.deepEqual((await ozet(m))[0], 8);
  });

  test('F27: sonraki adımı bitmiş işte firmada duran ret kabul edilirse muayenenin sayısı değişmez, parça kabul edilen olarak döner', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 11, 2));
    tamam(await donus(x, 11));
    // Ekrandan bu hâle gelinmez (fason bitmeden sonraki adım bitmez); eski ya da elle düzeltilmiş işte durur.
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', saglam_adet = 11, baslama = now(), bitis = now() WHERE uretim_emri_id = $1 AND op_no = 40", [x.k.id]);
    await ncrKapat(m, 1, 'Olduğu gibi kullan');
    assert.match(await adimlar(x), /30:tamam:11 40:tamam:11/);
    assert.deepEqual(await firmada(x), { serbest: 2 });
    tamam(await donus(x, 2, { retAdet: 0 }));
    assert.deepEqual([await firmada(x), (await iceride(x)).red ?? 0], [{}, 0]);
  });

  test('F7: ret içeriye kırmızı döndükten sonra uygunsuzluğu "kullan" diye kapanınca muayenenin sağlamına eklenir', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 11, 2));
    tamam(await donus(x, 13));
    assert.equal((await iceride(x)).red, 2, 'ret adedi yazılmasa da kabul edilenden artan kırmızı girer');
    const uyari = await ncrKapat(m, 1, 'Olduğu gibi kullan');
    if (!lotlu) {
      // İçeri girmiş lotsuz kırmızıyı uygunsuzluk bulamaz: kapanış söyler, sayı değişmez.
      assert.match(uyari ?? '', /lotsuz parça içeri girmiş; stokta kırmızı kaldı/);
      assert.deepEqual([(await iceride(x)).red, (await adimlar(x)).includes('30:tamam:11')], [2, true]);
      return;
    }
    assert.match(await adimlar(x), /30:tamam:13/);
    assert.equal((await iceride(x)).red ?? 0, 0);
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 13, 0, 40);
    assert.equal(await emir(x), 'bitti');
  });

  if (lotlu) test('F20: sonraki adımı bitmiş işte uygunsuzluğu kapanan ret, muayenenin sayısını değiştirmez', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 11, 2));
    tamam(await donus(x, 13, { retAdet: 2 }));
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 11, 0, 40);
    assert.equal(await emir(x), 'bitti');
    await ncrKapat(m, 1, 'Olduğu gibi kullan');
    assert.deepEqual([await adimlar(x), await emir(x)], ['20:tamam:11 30:tamam:11 40:tamam:11', 'bitti']);
  });

  test('F8: ret "hurda" diye kapanınca kırmızı kalır, muayene sayısı değişmez, dönüşü yine yazılır', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 11, 2));
    const n = (await ncr(m, 1))!;
    tamam(await istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/ncr-muayene-${m}-1/onayla`, { govde: { ...n.govde, durum: 'Kapalı', mrb: 'Hurda', mrbGerekce: 'ORN' }, surum: n.surum }));
    assert.deepEqual([await firmada(x), await ozet(m)], [{ red: 2, serbest: 11 }, [0, 11, 2]]);
    tamam(await donus(x, 13, { retAdet: 2 }));
    assert.deepEqual([await firmada(x), (await iceride(x)).red], [{}, 2]);
  });

  test('F9: ret sipariş teslimine ve ödenecek adede girmez', async () => {
    const { x, m } = await hazirla();
    const satirId = await siparis(x);
    await t.gidis(x, 13);
    tamam(await karar(m, 11, 2));
    tamam(await donus(x, 13, { retAdet: 2 }, satirId));
    const teslim = (await o().sahip.tek<{ n: number }>("SELECT COALESCE(sum(miktar), 0)::float8 AS n FROM satin_alma_teslim WHERE siparis_satiri_id = $1", [satirId]))!.n;
    assert.equal(teslim, 11);
  });

  test('F10: gidiş, kararı verilen adedin altına düzeltilemez; karar verilmemiş parça düzeltilir', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 7, 1));
    ret(await t.gidisDuzelt(x, 7), 409, /gidiş kararı verilen adedin altına düşürülemez/);
    assert.deepEqual(await firmada(x), { red: 1, serbest: 12 });
    tamam(await t.gidisDuzelt(x, 8));
    assert.deepEqual([await firmada(x), await ozet(m)], [{ red: 1, serbest: 7 }, [0, 7, 1]]);
  });

  test('F11: hepsi ret: sonraki adım açılmaz; muayene son adımsa emir kabul edilenle biter', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    tamam(await karar(m, 0, 13));
    tamam(await donus(x, 13));
    assert.deepEqual([await firmada(x), (await iceride(x)).red], [{}, 13]);
    await assert.rejects(t.basla(x.k.id, 40));
    const son = await hazirla({ son: true });
    await t.gidis(son.x, 13);
    tamam(await karar(son.m, 12, 1));
    tamam(await donus(son.x, 13, { retAdet: 1 }));
    assert.equal(await t.tamamla(son.x), 200);
    assert.equal(await emir(son.x), 'bitti');
  });

  test('F12: aynı anda iki karardan biri yazılır; aynı istek yinelenince tek satır kalır; eski uç yeni düzene karar yazamaz', async () => {
    const { x, m } = await hazirla();
    await t.gidis(x, 13);
    const a = await ayrinti(m);
    const ayni = { bekleyen: a.satir.bekleyen, kararNo: a.kararNo };
    const iki = await Promise.all([karar(m, 12, 1, ayni), karar(m, 5, 2, ayni)]);
    assert.deepEqual(iki.map((c) => c.durum).sort(), [200, 409]);
    assert.equal(Object.values(await firmada(x)).reduce((p, n) => p + n, 0), 13);
    const kimlik = randomUUID();
    tamam(await geriAl(m, 1));
    const b = await ayrinti(m);
    const ek = { bekleyen: b.satir.bekleyen, kararNo: b.kararNo };
    tamam(await karar(m, 11, 2, ek, 'yonetici', kimlik));
    tamam(await karar(m, 11, 2, ek, 'yonetici', kimlik));
    assert.deepEqual([(await ozet(m)), await firmada(x)], [[0, 11, 2], { red: 2, serbest: 11 }]);
    ret(await istek('yonetici', 'POST', `/kalite-merkezi/kaynakta-muayene/${m}/onay`, { saglam: 1, red: 0 }), 409, /Kaynağında muayene penceresinden/);
  });

  test('F13: karar, dönüş ve uygunsuzluk kapanışı aynı anda: kilitlenme yok, parça ne kaybolur ne çoğalır', async () => {
    for (let tur = 0; tur < 4; tur += 1) {
      const { x, m } = await hazirla();
      await t.gidis(x, 13);
      tamam(await karar(m, 6, 2));
      const c = await Promise.all([karar(m, 4, 1), donus(x, 6), ncrKapat(m, 1, 'Olduğu gibi kullan').then(() => ({ durum: 200, govde: {} }), (h: Error) => ({ durum: 409, govde: h.message }))]);
      for (const s of c) assert.ok([200, 409].includes(s.durum), JSON.stringify(s));
      const f = Object.values(await firmada(x)).reduce((p, n) => p + n, 0), i = Object.values(await iceride(x)).reduce((p, n) => p + n, 0);
      assert.equal(f + i, 13, JSON.stringify([c, f, i]));
    }
  });

  test('F14: muayeneden sonraki operasyon da fason: içeri giren kabul edilen parça gönderilir', async () => {
    const ikinci = await t.firmaAc();
    const { x, m } = await hazirla({ ikinciFason: ikinci });
    await t.gidis(x, 13);
    tamam(await karar(m, 5, 1));
    tamam(await donus(x, 5));
    const y: FasonIsi = { ...x, firma: ikinci, isEmriId: await t.adimi(x.k.id, 40) };
    ret(await t.gidisYaz(y, 6), 409, /./);
    assert.equal(await t.gidis(y, 5), 0);
    assert.deepEqual([await firmada(x), await firmada(y)], [{ red: 1, serbest: 7 }, { serbest: 5 }]);
  });

  test('F15: kısmi kararlı muayenede rota yeniden uygulanır: karar tanımıyla kalır, iş kaldığı yerden biter; randevu kaydı olan adım çıkarılmaz, çıkışı söylenir', async () => {
    const { x, m } = await hazirla();
    const { rev } = (await o().sahip.tek<{ rev: number }>('SELECT kaynak_rota_revizyonu_id AS rev FROM uretim_emri WHERE id = $1', [x.k.id]))!;
    const { firma, makine, tip } = (await o().sahip.tek<{ firma: number; makine: number; tip: number }>(
      `SELECT max(fason_firma_id) AS firma, max(makine_id) FILTER (WHERE op_no = 40) AS makine, max(operasyon_tipi_id) FILTER (WHERE op_no = 40) AS tip
       FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1`, [x.k.id]))!;
    const ic = {
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null,
      bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [],
    } satisfies IsEmriGirdisi;
    const dista = { ayarSuresiDk: null, birimSureDk: null, terminGun: 4 } as const;
    const rota = (muayeneli: boolean): IsEmriGirdisi[] => [
      ic, { ...ic, ...dista, sira: 2, opNo: 20, ad: 'Adım 2', kaynak: { tur: 'fason', id: firma } },
      ...(muayeneli ? [{ ...ic, ...dista, sira: 3, opNo: 30, ad: 'Adım 3', kaynak: null, kontrolDisi: true, operasyonTipiId: kym, muayene: tanim({ haberGun: 9 }) }] : []),
      { ...ic, sira: muayeneli ? 4 : 3, opNo: 40, ad: 'Adım 4' },
    ];
    const uygula = (muayeneli: boolean): Promise<{ degisenler: string[] }> => t.tx((db) => isEmirleriniYenile(db, t.kim('yonetici'), x.k.id, { kaynakRotaRevizyonId: rev, isEmirleri: rota(muayeneli) }));
    const cikmaz = async (): Promise<void> => {
      const once = await adimlar(x);
      await assert.rejects(uygula(false), (h: Error) => h.message.startsWith('Bu kaynağında muayene adımında randevu ya da karar kaydı var, adım emirden çıkarılamaz. Adımı rotada bırakın'));
      assert.equal(await adimlar(x), once);
    };
    // İptal edilen randevu tanımı bağlamaz ama kaydı durur.
    const gun = tesisGunu(Date.now()); // saat-serbest: sunucu da aynı gerçek günü okur
    tamam(await istek('yonetici', 'POST', `/kaynakta-muayeneler/${m}/randevu`, { sonSira: 0, cagri: gun, an: `${gun}T23:30:00+03:00`, gelecek: 'ORN kişi', aciklama: null }));
    tamam(await istek('yonetici', 'POST', `/kaynakta-muayeneler/${m}/randevu/iptal`, { sonSira: 1, neden: 'ORN ertelendi' }));
    await cikmaz();
    await t.gidis(x, 5);
    tamam(await karar(m, 5, 0));
    await uygula(true);
    assert.equal((await ayrinti(m)).kararlar.length, 1);
    const haber = (await o().sahip.tek<{ n: number }>('SELECT muayene_haber_gun AS n FROM uretim_emirleri_is_emri WHERE id = $1', [m]))!.n;
    assert.equal(haber, 3, 'karar verildiği tanımla kalır');
    // Kararla başlayan muayene rotadan çıksa da işte kalır.
    assert.deepEqual((await uygula(false)).degisenler, ['Başlamış ya da bitmiş iş emirleri korundu']);
    assert.match(await adimlar(x), /20:.* 30:.* 40:/);
    await t.gidis(x, 8);
    tamam(await karar(m, 8, 0));
    tamam(await donus(x, 13));
    assert.match(await adimlar(x), /30:tamam:13/);
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 13, 0, 40);
    assert.equal(await emir(x), 'bitti');
  });

  test('F16: karar ve belgesi emri okuyana emrin sayfasında ve Kayıtlar listesinde görünür; belgeyi yalnız emri okuyan açar', async () => {
    const { x, m } = await hazirla({ muayene: { belgeler: ['Muayene raporu'] } });
    const gun = tesisGunu(Date.now()); // saat-serbest: sunucu da aynı gerçek günü okur
    tamam(await istek('yonetici', 'POST', `/kaynakta-muayeneler/${m}/randevu`, { sonSira: 0, cagri: gun, an: `${gun}T23:30:00+03:00`, gelecek: 'ORN kişi', aciklama: null }));
    await t.gidis(x, 13);
    const pdf = Buffer.from(`%PDF-1.4\n% ORN ${randomUUID()}\n%%EOF\n`);
    const ozeti = createHash('sha256').update(pdf).digest('hex');
    tamam(await istek('yonetici', 'POST', `/dosyalar/${ozeti}/parca`, { sira: 0, toplam: 1, veri: pdf.toString('base64') }));
    tamam(await istek('yonetici', 'POST', `/kaynakta-muayeneler/${m}/kararlar/1/belgeler`, { ozet: ozeti, dosyaAdi: 'ORN.pdf', belgeTuru: 'Muayene raporu' }));
    const kok = `/adimli-emirler/${x.k.id}/kaynakta-muayeneler`;
    // Başarılı cevap JSON değil dosyanın kendisidir.
    const belge = (kim: string, emirId = x.k.id): Promise<number> => istek(kim, 'GET', `/adimli-emirler/${emirId}/kaynakta-muayeneler/${m}/1/${ozeti}/dosya`)
      .then((c) => c.durum, (h: unknown) => { assert.match(String(h), /SyntaxError.*%PDF/s); return 200; });
    assert.deepEqual(tamam(await istek<EmrinMuayeneleriCevabi>('planlama', 'GET', kok)).muayeneler[0]?.kararlar, []);
    assert.equal(await belge('planlama'), 404, 'karar yazılmadan taslak belge okunmaz');
    tamam(await karar(m, 9, 1));
    const [mu] = tamam(await istek<EmrinMuayeneleriCevabi>('planlama', 'GET', kok)).muayeneler;
    assert.deepEqual([mu?.satir.opNo, mu?.satir.kabul, mu?.satir.red, mu?.satir.bekleyen], [30, 9, 1, 3]);
    assert.deepEqual(mu?.kararlar.map((k) => [k.kabul, k.red, k.muayeneEden, k.belgeler.map((b) => [b.belgeTuru, b.ozet])]), [[9, 1, 'ORN kişi', [['Muayene raporu', ozeti]]]]);
    assert.equal(await belge('planlama'), 200);
    assert.equal(await belge('planlama', x.k.id + 100_000), 404, 'belge kendi emrinden okunur');
    for (const yol of [kok, `${kok}/${m}/1/${ozeti}/dosya`]) assert.equal((await istek('operator', 'GET', yol)).durum, 403);
    const { satirlar } = tamam(await istek<UretimAkisiCsvCevabi>('yonetici', 'GET', `/akis/uretim-akisi/csv?emirId=${x.k.id}&aralik=tumu`));
    const muayene = satirlar.filter((k) => /muayene/i.test(k.islem)).map((k) => [k.islem, k.adim?.opNo, k.neden, k.saglam]);
    const okunan = gun.split('-').reverse().join('.');
    assert.deepEqual(muayene, [
      ['Kaynağında muayene kararı', 30, `9 kabul, 1 ret · ${okunan} · ORN kişi, ORN kuruluş`, null], ['Muayene randevusu', 30, `${okunan} 23:30 · ORN kişi`, null],
    ]);
  });

  test('F17: firmadan firmaya: aktarım bu işte kapalıdır, doğrudan sevk ret edileni ikinci firmaya götürmez', async () => {
    const ikinci = await t.firmaAc();
    const { x, m } = await hazirla({ ikinciFason: ikinci });
    await t.gidis(x, 13);
    ret(await donus(x, 5, { dogrudanSevk: true }), 409, /./);
    tamam(await karar(m, 5, 1));
    ret(await istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: x.isEmriId, saglamAdet: 5, hurdaAdet: 0 }), 409, /aktarımla kapanmaz/);
    const y: FasonIsi = { ...x, firma: ikinci, isEmriId: await t.adimi(x.k.id, 40) };
    tamam(await donus(x, 6, { retAdet: 1, dogrudanSevk: true }));
    assert.deepEqual([await firmada(x), await firmada(y), await iceride(x)], [{ serbest: 7 }, { serbest: 5 }, { red: 1 }]);
  });

  // Lot akışı açıkken bölünen işin kolu ana işin lotunu istasyonda görmez, fasona gidemez (5500); muayeneden bağımsızdır.
  if (!lotlu) test('F18: bölünen işte her partinin firmadaki muayenesi kendisinindir; kol katılınca iş kabul edilen toplamla biter', async () => {
    const { x, m } = await hazirla();
    const kol = await t.kolAyir(x.k.id, 2, 5, 40);
    const y: FasonIsi = { k: { ...x.k, id: kol }, firma: x.firma, isEmriId: await t.adimi(kol, 20) };
    const ym = await t.adimi(kol, 30);
    await t.gidis(x, 8);
    await t.gidis(y, 5);
    assert.deepEqual([(await satir(m))?.bekleyen, (await satir(ym))?.bekleyen], [8, 5]);
    tamam(await karar(ym, 4, 1));
    assert.deepEqual([await ozet(m), await ozet(ym)], [[8, 0, 0], [0, 4, 1]]);
    tamam(await donus(y, 5, { retAdet: 1 }));
    tamam(await karar(m, 8, 0));
    tamam(await donus(x, 8));
    assert.deepEqual(await firmada(x), {});
    assert.match(await adimlar(x), /30:tamam:8/);
  });
});
