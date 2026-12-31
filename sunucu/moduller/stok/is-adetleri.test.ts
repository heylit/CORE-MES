import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { IslerCevabi, IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { sorguSayisi } from './fason-adet-ortak.test.ts';
import { fasonIkiAdimOrtami } from './fason-iki-adim-ortak.test.ts';
import {
  BASKA_EMIRDE, FIRMADA_KALMADI, FIRMASIZ_GITMEZ, HAZIR_KALMADI, IPTAL_DONDU, IPTAL_GITMEDI, IPTAL_GITMEZ, IPTAL_KAPANISSIZ, ONCE_GONDERILIR, ONCEKI_ADIM_BITINCE, OTEKI_SATIRDAN_DONER,
  OTEKI_SATIRDAN_GIDER, SAGLAM_YOK,
} from './kurallar.ts';
import { type AdetliSatir, isAdetleri } from './servis/is-adetleri.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { statuTasi } from './servis/uretim.ts';
import { uretimGirisi } from './servis.ts';

// 5695: Depo işlerinde fason ve ürün sevki satırının hazır, giden, dönen ve firmadaki adedi ile yapılamayan düğmesi. K numaraları kartın kabul
// maddeleridir. Emir 10 adet, sipariş 10 adettir. Veriler uydurmadır.
describe('5695: depo işlerinde adetler ve düğmeler (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = fasonIkiAdimOrtami();
  const { o, istek, fason, surenEmir, fasonFirmaKur, adimaSiparis, fasonKabulu, birakFirma, cikisYap, degerler } = t;
  // Dönen parçanın hazırlık satırı (transfer) bu işin adetlerini taşımaz.
  const satirlar = async (emirId: number, kim = 'depo'): Promise<IsSatiri[]> => {
    const c = await istek<IslerCevabi>(kim, 'GET', '/stok/isler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.satirlar.filter((s) => s.emir?.id === emirId && s.tur !== 'transfer');
  };
  const tek = async (emirId: number, kim = 'depo'): Promise<IsSatiri> => {
    const l = await satirlar(emirId, kim);
    assert.equal(l.length, 1, JSON.stringify(l));
    return l[0]!;
  };
  const adet = (s: IsSatiri) => [s.adetler?.hazir, s.adetler?.giden, s.adetler?.donen, s.adetler?.firmada];
  const dugme = (s: IsSatiri): [string[], [string, string][]] => [s.eylemler.map((e) => e.anahtar), (s.pasifEylemler ?? []).map((p) => [p.anahtar, p.neden])];
  const yolla = async (e: { id: number; fasonIsEmriId: number }, n: number): Promise<void> => { const c = await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: n }); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
  const al = (e: { fasonIsEmriId: number }, siparisSatirId: number, n: number) => fasonKabulu(siparisSatirId, degerler().urunNo, n, e.fasonIsEmriId);
  const alindi = async (e: { fasonIsEmriId: number }, siparis: number, n: number): Promise<void> => { const c = await al(e, siparis, n); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
  const iptal = (id: number) => o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [id]);
  const siparisli = async () => {
    await t.karantina();
    const { firmaId } = await fasonFirmaKur(false);
    const e = await surenEmir(firmaId);
    return { e, firmaId, sip: (await adimaSiparis(firmaId, e.fasonIsEmriId)).siparisSatirId };
  };

  test('K1-K3, D5: kısmi üretim, gidiş, dönüş ve yeniden üretimde adetler ile iki düğme; iki listede aynı', async () => {
    const { e, sip } = await siparisli();
    const ikiListede = async (): Promise<IsSatiri> => {
      const s = await tek(e.id);
      const [op] = (await t.emirOp(e.id)).isler;
      assert.deepEqual([op!.adetler, dugme(op!), op!.neden], [s.adetler, dugme(s), s.neden]);
      return s;
    };
    const bekler = await ikiListede();
    assert.deepEqual([adet(bekler), dugme(bekler)], [[0, 0, 0, 0], [[], [['fasona-gonder', ONCEKI_ADIM_BITINCE], ['kabul-et', ONCE_GONDERILIR]]]]);
    await e.uret(4);
    const bir = await ikiListede();
    assert.deepEqual([adet(bir), dugme(bir), bir.neden], [[4, 0, 0, 0], [['fasona-gonder'], [['kabul-et', ONCE_GONDERILIR]]], undefined]);
    await yolla(e, 4);
    await alindi(e, sip, 1);
    const iki = await ikiListede();
    assert.deepEqual([adet(iki), dugme(iki)], [[0, 4, 1, 3], [['kabul-et'], [['fasona-gonder', HAZIR_KALMADI]]]]);
    assert.match(iki.aciklama, /Siparişte 9 kalan, firmada 3\.$/);
    await e.uret(6);
    const uc = await ikiListede();
    assert.deepEqual([adet(uc), dugme(uc)], [[6, 4, 1, 3], [['fasona-gonder', 'kabul-et'], []]]);
  });

  test('K7: gidenin hepsi dönmüş, siparişte kalan varken kabul pasif; kalan ve firmadaki satırda yazar', async () => {
    const { e, sip } = await siparisli();
    await e.uret(7);
    await yolla(e, 7);
    await alindi(e, sip, 7);
    const s = await tek(e.id);
    assert.deepEqual([adet(s), dugme(s)], [[0, 7, 7, 0], [[], [['fasona-gonder', HAZIR_KALMADI], ['kabul-et', FIRMADA_KALMADI]]]]);
    assert.match(s.aciklama, /Siparişte 3 kalan, firmada 0\.$/);
    assert.equal((await al(e, sip, 1)).durum === 200, false, 'firmada parça yokken kabul zaten yazılmaz');
  });

  test('yazılıp depodan çıkmamış gidiş ne giden ne firmadadır; kendi satırı kendi adedini gösterir', async () => {
    const { e } = await siparisli();
    await e.uret(4);
    const b = await birakFirma(`fason:${String(e.fasonIsEmriId)}`);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const kalem = b.govde.kalemIdleri[0]!;
    assert.equal((await cikisYap(kalem)).durum, 200);
    for (const s of await satirlar(e.id)) assert.deepEqual([adet(s), dugme(s)], [[0, 4, 0, 4], [['kabul-et'], [['fasona-gonder', HAZIR_KALMADI]]]], s.anahtar);
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    assert.equal((await istek('depo', 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`)).durum, 200);
    await e.uret(6);
    const l = await satirlar(e.id);
    const gidisler = l.filter((s) => s.eylemler.some((x) => x.anahtar === 'sevk-et' || x.anahtar === 'fasona-gonder'));
    assert.deepEqual(gidisler.map((s) => adet(s)).sort((x, y) => x[0]! - y[0]!), [[4, 0, 0, 0], [6, 0, 0, 0]]);
    const donus = l.find((s) => s.anahtar.startsWith('siparis:'))!;
    assert.deepEqual([adet(donus), donus.adetler?.isinToplami, dugme(donus)], [[10, 0, 0, 0], true, [[], [['fasona-gonder', OTEKI_SATIRDAN_GIDER], ['kabul-et', ONCE_GONDERILIR]]]]);
  });

  test('iki siparişli işte satırlar ayrı, adetler işin toplamı; bir eylem yalnız bir listede', async () => {
    const { e, firmaId } = await siparisli();
    await adimaSiparis(firmaId, e.fasonIsEmriId);
    await e.uret(6);
    await yolla(e, 4);
    const l = await satirlar(e.id);
    assert.equal(l.length, 3);
    for (const s of l) {
      assert.deepEqual([adet(s), s.adetler?.isinToplami], [[2, 4, 0, 4], true], s.anahtar);
      const pasif = (s.pasifEylemler ?? []).map((p) => p.anahtar);
      assert.ok(!s.eylemler.some((x) => pasif.includes(x.anahtar)));
      assert.deepEqual(dugme(s), s.anahtar.startsWith('siparis:') ? [['kabul-et'], [['fasona-gonder', OTEKI_SATIRDAN_GIDER]]] : [['fasona-gonder'], [['kabul-et', OTEKI_SATIRDAN_DONER]]]);
    }
  });

  test('K6: iptal emirde gitmemiş, firmada kalan, kapanışı açılmamış ve hepsi dönmüş iş', async () => {
    const { e: a } = await siparisli();
    await a.uret(4);
    await iptal(a.id);
    const gitmedi = await tek(a.id);
    assert.deepEqual([gitmedi.emirIptal, adet(gitmedi), dugme(gitmedi)], [true, [0, 0, 0, 0], [[], [['fasona-gonder', IPTAL_GITMEDI], ['kabul-et', IPTAL_GITMEDI]]]]);

    const { e, sip } = await siparisli();
    await e.uret(4);
    await yolla(e, 4);
    await iptal(e.id);
    const kapanissiz = await tek(e.id);
    assert.deepEqual(dugme(kapanissiz), [[], [['fasona-gonder', IPTAL_GITMEZ], ['kabul-et', IPTAL_KAPANISSIZ]]]);
    assert.equal((await al(e, sip, 1)).durum, 409, 'kapanışı açılmamış iptal emrin dönüşünü sunucu da yazmaz');
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1)', [e.id]);
    assert.deepEqual([adet(await tek(e.id)), dugme(await tek(e.id))], [[0, 4, 0, 4], [['kabul-et'], [['fasona-gonder', IPTAL_GITMEZ]]]]);
    await alindi(e, sip, 4);
    const dondu = await tek(e.id);
    assert.deepEqual([adet(dondu), dugme(dondu)], [[0, 4, 4, 0], [[], [['fasona-gonder', IPTAL_DONDU], ['kabul-et', IPTAL_DONDU]]]]);
  });

  test('başka emre birleşen emrin siparişinde kabul kapanmaz, adedi bilinmez', async () => {
    const { e, firmaId } = await siparisli();
    const hedef = await surenEmir(firmaId);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [e.id, hedef.id]);
    const s = await tek(e.id);
    assert.deepEqual([s.emirIptal, adet(s), dugme(s)], [undefined, [null, null, null, null], [['kabul-et'], [['fasona-gonder', BASKA_EMIRDE]]]]);
  });

  test('firması seçilmemiş adımda gönderme nedeni yazar', async () => {
    const e = await surenEmir(null);
    await e.uret(4);
    const s = await tek(e.id);
    assert.deepEqual([adet(s), dugme(s)], [[4, 0, 0, 0], [[], [['fasona-gonder', FIRMASIZ_GITMEZ], ['kabul-et', ONCE_GONDERILIR]]]]);
  });

  test('K9: yetkisi olmayana düğme pasif de gitmez, adetler görünür', async () => {
    const { e } = await siparisli();
    await e.uret(4);
    await o().sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('orn_bakan', 'Deneme stok bakan')");
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.stok' FROM rol WHERE kod = 'orn_bakan'");
    await t.kisiEkle('orn_bakan', 'orn_bakan');
    const [s] = await satirlar(e.id, 'orn_bakan');
    assert.deepEqual([adet(s!), dugme(s!)], [[4, 0, 0, 0], [[], []]]);
  });

  // Biten emrin ürün kalemi: 10 adet stokta, kalem depoda.
  const urunSevki = async (stokta = 10): Promise<{ id: number; kalem: number; konum: number; parti: number }> => {
    const { firmaId } = await fasonFirmaKur(false);
    const e = await surenEmir(firmaId);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 10 WHERE uretim_emri_id = $1", [e.id]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', bitis = now(), saglam_adet = 10 WHERE id = $1", [e.id]);
    const konum = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-IA-' || $1::int, 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [e.id]))!.id;
    if (stokta > 0) await o().vt.tx((db) => uretimGirisi(db, degerler().yoneticiId, { uretimEmriId: e.id, malzemeId: degerler().urunNo, miktar: String(stokta), konumId: konum }));
    const kalem = (await o().sahip.tek<{ id: number }>("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet) VALUES ('urun', 'gidis', $1, 10) RETURNING id", [e.id]))!.id;
    const parti = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_parti WHERE uretim_emri_id = $1', [e.id]))?.id ?? 0;
    return { id: e.id, kalem, konum, parti };
  };
  const cevir = (u: { id: number; konum: number; parti: number }, hedef: 'serbest' | 'karar_bekliyor' | 'red', n: number, kaynak: 'serbest' | 'red' = 'serbest') => o().vt.tx((db) => kaliteDegistir(db, degerler().yoneticiId, {
    malzemeId: degerler().urunNo, konumId: u.konum, partiId: u.parti, statuId: null, kaynak, hedef, miktar: BigInt(n) * 1000n, uretimEmriId: u.id, aciklama: 'ORN' }));

  test('K5: ürün sevkinde kısmi çıkıştan sonra hazır azalır, giden artar; bırakılmadan önce de aynı', async () => {
    const u = await urunSevki();
    const once = await tek(u.id);
    assert.deepEqual([adet(once), dugme(once)], [[10, 0, null, null], [['sevkiyata-birak'], []]]);
    assert.equal((await birakFirma(`kalem:${String(u.kalem)}`)).durum, 200);
    assert.deepEqual(dugme(await tek(u.id)), [['sevk-et'], []]);
    const c = await cikisYap(u.kalem, 4);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(adet(await tek(u.id)), [6, 4, null, null]);
  });
  test('üründe açık uygunsuzluğu olan lot, kalitesi serbest görünse de hazır değildir; sunucu da çıkarmaz', async () => {
    const u = await urunSevki();
    await birakFirma(`kalem:${String(u.kalem)}`);
    const lot = (await o().sahip.tek<{ no: string | null }>('SELECT lot_no AS no FROM stok_parti WHERE id = $1', [u.parti]))!.no;
    assert.ok(lot !== null);
    const c = await istek('kalite', 'POST', '/kalite-merkezi/kayitlar/ncr/ncr-adet-1/yaz', { govde: { no: 'ORN-UYG', durum: 'Açık', lot, emir: '' }, surum: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await cevir(u, 'serbest', 10, 'red');
    const s = await tek(u.id);
    assert.deepEqual([adet(s), dugme(s)], [[0, 0, null, null], [[], [['sevk-et', SAGLAM_YOK]]]]);
    assert.equal((await cikisYap(u.kalem, 1)).durum, 409);
  });
  test('üründe firmanın Yolda yerindeki parça da hazırdır: çıkış önce onu alır', async () => {
    const u = await urunSevki();
    const { firmaId } = await fasonFirmaKur(false);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET firma_id = $2 WHERE id = $1', [u.kalem, firmaId]);
    await birakFirma(`kalem:${String(u.kalem)}`);
    const yolda = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, 'YLD-' || $1::int, 'yolda', $1 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [firmaId]))!.id;
    await o().vt.tx((db) => statuTasi(db, degerler().yoneticiId, {
      malzemeId: degerler().urunNo, partiId: u.parti, kaynakKonumId: u.konum, hedefKonumId: yolda, kaynakStatuId: null, hedefStatuId: null, miktar: 4000n, uretimEmriId: u.id, aciklama: 'ORN' }));
    await cevir(u, 'karar_bekliyor', 2);
    assert.deepEqual(adet(await tek(u.id)), [8, 0, null, null]);
    assert.equal((await cikisYap(u.kalem, 9)).durum, 409);
    assert.equal((await cikisYap(u.kalem, 8)).durum, 200);
  });
  test('K4: üründe hazır, çıkışın kabul ettiği adettir: kararını bekleyen girmez; kırmızı hazırda ve pencerede sayılmaz', async () => {
    const u = await urunSevki();
    await birakFirma(`kalem:${String(u.kalem)}`);
    await cevir(u, 'karar_bekliyor', 3);
    const s = await tek(u.id);
    assert.deepEqual([adet(s), s.enCokGonderilir, dugme(s)], [[7, 0, null, null], 7, [['sevk-et'], []]]);
    assert.equal((await cikisYap(u.kalem, 8)).durum, 409);
    assert.equal((await cikisYap(u.kalem, 7)).durum, 200);
    const bitti = await tek(u.id);
    assert.deepEqual([adet(bitti), dugme(bitti)], [[0, 7, null, null], [[], [['sevkiyata-birak', SAGLAM_YOK]]]], 'kalan, sonraki gidiştir');
    const r = await urunSevki();
    await cevir(r, 'red', 2);
    assert.deepEqual([adet(await tek(r.id)), (await tek(r.id)).enCokGonderilir], [[8, 0, null, null], 8]);
    const stoksuz = await tek((await urunSevki(0)).id);
    assert.deepEqual([adet(stoksuz), dugme(stoksuz)], [[0, 0, null, null], [[], [['sevkiyata-birak', SAGLAM_YOK]]]]);
    const eksik = await urunSevki(6);
    assert.deepEqual([adet(await tek(eksik.id)), (await tek(eksik.id)).enCokGonderilir], [[10, 0, null, null], undefined], 'yalnız stok eksikse çıkış geçer, eksik eksiye düşer (1059 a)');
    await birakFirma(`kalem:${String(eksik.kalem)}`);
    assert.equal((await cikisYap(eksik.kalem, 10)).durum, 200);
  });

  test('gidiş satırları okunamadıysa dönüş satırının hazırı boştur; adetler okunamazsa satır bugünkü düğmesiyle kalır', async () => {
    const { e, sip } = await siparisli();
    await e.uret(4);
    await yolla(e, 2);
    const s: AdetliSatir = { ...await tek(e.id), anahtar: `siparis:${String(sip)}`, emirId: e.id, isEmriId: e.fasonIsEmriId, donusSatiri: true };
    const oku = (gidisler: boolean, vt?: (db: Db) => Db) => o().vt.okumaTx((db) => isAdetleri(vt?.(db) ?? db, [s], gidisler));
    const [okunamadi] = await oku(false);
    assert.deepEqual([okunamadi!.adetler?.hazir, okunamadi!.adetler?.giden, okunamadi!.adetler?.firmada], [null, 2, 2]);
    assert.ok(!okunamadi!.pasifEylemler?.some((p) => p.neden === HAZIR_KALMADI));
    const kopuk = (db: Db): Db => new Proxy(db, { get: (h, ad) => (ad === 'sorgu' || ad === 'tek' ? () => Promise.reject(new Error('ORN bağlantı koptu')) : Reflect.get(h, ad) as unknown) });
    assert.deepEqual(await oku(true, kopuk), [{}]);
  });
  test('K10: adetlerin sorgu sayısı satır sayısıyla artmaz', async () => {
    const isler: AdetliSatir[] = [];
    for (let i = 0; i < 3; i += 1) {
      const { e, sip } = await siparisli();
      await e.uret(2);
      await yolla(e, 2);
      const s = await tek(e.id);
      isler.push({ ...s, anahtar: `siparis:${String(sip)}`, emirId: e.id, isEmriId: e.fasonIsEmriId, donusSatiri: true });
    }
    const say = async (l: readonly AdetliSatir[]): Promise<number> => {
      const { n, sonuc } = await sorguSayisi(o().vt, (db) => isAdetleri(db, l, true));
      assert.deepEqual(sonuc.map((x) => x.adetler?.firmada), l.map(() => 2));
      return n;
    };
    assert.equal(await say(isler), await say(isler.slice(0, 1)));
  });
});
