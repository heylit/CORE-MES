import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KOD_ONEKI } from '#paylasilan/kod-sozlugu.ts';
import type { HataliYeri } from '#paylasilan/sozlesme/hatali-yeri.ts';
import { hataliTeslimCevabi, okutCozCevabi, teslimCevabi, teslimKutusuCevabi, type HataliTeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { HATALI_ALINDI, HATALI_YOLDA, KARANTINA_ALANI_YOK } from './servis/kaliteye-teslim.ts';
import { hataliLotOrtami, type Hata, type Ist, type Kurulum } from './hatali-lot-ortak.test.ts';

// 5349 dilim 2: hatalı parça kaliteye bugünkü teslimle gider; kalite alınca karantina alanına geçer, kararı orada bekler.
describe('stok: hatalı parça kaliteye teslim edilir (gerçek PostgreSQL)', () => {
  const {
    basla, defterTutar, ekle, eskiKayitYap, hatali, istasyon, istek, karar, kayitIptal, kisiler, kur, lotStogu, o, say, stok, tamam, tasi, bitir,
  } = hataliLotOrtami('stok_kaliteye_teslim');

  // Testin kendi kalite istasyonları; önceki testinkiler pasiflenir.
  async function kaliteIstasyonu(adet = 1): Promise<Ist[]> {
    await o().sahip.sorgu("UPDATE istasyon SET aktif = false WHERE tip = 'kalite'");
    const ist: Ist[] = [];
    for (let i = 0; i < adet; i += 1) {
      const s = await istasyon();
      await o().sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [s.id]);
      ist.push(s);
    }
    return ist;
  }
  let alanSira = 0;
  async function karantinaAlani(adet: number): Promise<number[]> {
    // Dolu alan pasiflenemez; önceki testin alanı depo yeri olur.
    await o().sahip.sorgu("UPDATE stok_konum SET tur = 'depo_zemini' WHERE tur = 'karantina'");
    const idler: number[] = [];
    for (let i = 0; i < adet; i += 1) {
      alanSira += 1;
      idler.push(await ekle("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT id, $1, $2, 'karantina' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`ORN-KRN${alanSira}`, `ORN karantina ${alanSira}`]));
    }
    return idler;
  }
  // Parça ilk adımda hatalı bulundu. Kalite istasyonu kayıttan önce vardır: kalite adımı onu taşır.
  async function hataliKur(g: { adet?: number; hataliAdet?: number; statulu?: boolean; girdiler?: string[]; kalite?: number; alan?: number } = {}) {
    const kaliteler = await kaliteIstasyonu(g.kalite ?? 1);
    const alanlar = await karantinaAlani(g.alan ?? 1);
    const x = await kur({ ...(g.adet === undefined ? {} : { adet: g.adet }), statulu: g.statulu ?? true, ...(g.girdiler === undefined ? {} : { girdiler: g.girdiler }) });
    await basla(x.e, x.lot.id);
    return { x, kaliteler, alanlar, h: await hatali(x.e, g.hataliAdet ?? 1, x.lot) };
  }
  type Teslimler = HataliTeslimCevabi['teslimler'];
  const kaliteyeIste = (kayit: number, g: object = {}, kim = 'operator') => istek<HataliTeslimCevabi & Hata & { ayrinti?: unknown }>(kim, 'POST', `/stok/hatali-parcalar/${kayit}/kaliteye-teslim`, g);
  const kaliteye = async (kayit: number, g: object = {}): Promise<HataliTeslimCevabi> => hataliTeslimCevabi.parse(await tamam(kaliteyeIste(kayit, g)));
  const alIste = (t: Teslimler[number], g: object = {}, kim = 'depo') => istek<Hata>(kim, 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: t.miktar, ...g });
  const al = async (t: Teslimler[number], g: object = {}) => teslimCevabi.parse(await tamam(alIste(t, g)));
  const yer = async (kayit: number): Promise<HataliYeri | null> => {
    const c = await tamam(istek<{ kayitlar: { id: number; yer: HataliYeri | null }[] }>('yonetici', 'GET', '/hatali-parcalar?acik=0'));
    const satir = c.kayitlar.find((r) => r.id === kayit);
    assert.ok(satir !== undefined);
    return satir.yer;
  };
  const acikTeslim = (kayit: number) => o().vt.sorgu<{ no: string; durum: string }>("SELECT no, durum FROM stok_teslim WHERE kaynak_kimligi LIKE 'hatali:' || $1::int || ':%' AND durum = 'yolda'", [kayit]);
  const kalite1 = (x: Kurulum, s: string): string => s.replace(/^istasyon\//, 'kalite/').replaceAll(' istasyon/', ' kalite/');

  test('H6, H8: teslim yolda, alınınca karantinada; sağlam lot ve toplam değişmez, defter tutar', async () => {
    const { x, h, kaliteler, alanlar } = await hataliKur();
    assert.deepEqual((await yer(h.kayit))?.durum, 'istasyonda');
    const c = await kaliteye(h.kayit);
    assert.equal(c.teslimler.length, 1);
    const [t] = c.teslimler;
    assert.equal(t!.hedef.istasyonId, kaliteler[0]!.id);
    assert.equal(t!.hataliKaydiId, h.kayit);
    assert.equal(t!.kaliteDurumu, 'karar_bekliyor');
    assert.deepEqual(await yer(h.kayit), c.yer);
    assert.equal(c.yer.durum, 'yolda');
    assert.equal(c.yer.teslimNo, t!.no);
    assert.equal(await lotStogu(x, h.hLot!), 'A/hm1/-/karar_bekliyor=1', 'yolda iken gönderenin yerinde');
    const kutu = teslimKutusuCevabi.parse(await tamam(istek('depo', 'GET', '/stok/teslim-kutusu')));
    assert.ok(kutu.gelenler.some((g) => g.id === t!.id && g.hataliKaydiId === h.kayit));
    const alindi = await al(t!);
    assert.equal(alindi.teslim.durum, 'teslim');
    assert.equal(alindi.uyari, undefined);
    assert.equal(await lotStogu(x, h.hLot!), 'karantina/hm1/-/karar_bekliyor=1');
    assert.equal(await lotStogu(x, h.lot), 'A/hm1/-/serbest=9');
    assert.equal((await yer(h.kayit))?.durum, 'karantinada');
    assert.equal(await ekle('SELECT konum_id AS id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.refakat_partisi_id = $1 AND b.miktar > 0', [h.hLot!.id]), alanlar[0]);
    await defterTutar(x);
  });

  test('H21: iki kez basılan ve aynı anda basılan "Kaliteye teslim et" tek teslim açar', async () => {
    const { h } = await hataliKur();
    const [a, b] = await Promise.all([kaliteye(h.kayit), kaliteye(h.kayit)]);
    assert.equal(a.teslimler[0]!.id, b.teslimler[0]!.id);
    assert.equal((await kaliteye(h.kayit)).teslimler[0]!.id, a.teslimler[0]!.id);
    assert.equal((await acikTeslim(h.kayit)).length, 1);
  });

  test('ret ve geri çekme: parça istasyonda karar bekler, yeniden gönderilir; alınmışken ikinci gönderim açılmaz', async () => {
    const { x, h } = await hataliKur();
    const [bir] = (await kaliteye(h.kayit)).teslimler;
    await tamam(istek('depo', 'POST', `/stok/teslimler/${bir!.id}/reddet`, { surum: bir!.surum, neden: 'ORN neden' }));
    assert.equal((await yer(h.kayit))?.durum, 'istasyonda');
    const [iki] = (await kaliteye(h.kayit)).teslimler;
    assert.notEqual(iki!.id, bir!.id);
    await tamam(istek('operator', 'POST', `/stok/teslimler/${iki!.id}/iptal-et`, { surum: iki!.surum }));
    assert.equal(await lotStogu(x, h.hLot!), 'A/hm1/-/karar_bekliyor=1');
    await al((await kaliteye(h.kayit)).teslimler[0]!);
    assert.equal((await kaliteyeIste(h.kayit)).durum, 409);
    await defterTutar(x);
  });

  test('E10: birden çok kalite istasyonunda hedef sorulur, seçilen kalite istasyonu olmalıdır', async () => {
    const { x, h, kaliteler } = await hataliKur({ kalite: 2 });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL WHERE id = (SELECT kalite_is_emri_id FROM uretim_emirleri_hatali_kaydi WHERE id = $1)', [h.kayit]);
    const soru = await kaliteyeIste(h.kayit);
    assert.equal(soru.durum, 409);
    assert.ok(JSON.stringify(soru.govde).includes('kalite-istasyonu-secilmeli'));
    assert.equal((await kaliteyeIste(h.kayit, { hedefIstasyonId: x.ist[1]!.id })).durum, 400);
    assert.equal((await kaliteye(h.kayit, { hedefIstasyonId: kaliteler[1]!.id })).teslimler[0]!.hedef.istasyonId, kaliteler[1]!.id);
  });

  test('E11: kalite istasyonu yokken nedeni söylenir, teslim açılmaz', async () => {
    const { h } = await hataliKur({ kalite: 0 });
    const c = await kaliteyeIste(h.kayit);
    assert.equal(c.durum, 409);
    assert.match(c.govde.mesaj, /Kalite istasyonu tanımlı değil/);
  });

  test('E12: hatalı kalite istasyonunda bulunduysa yola çıkmaz, doğrudan karantinaya konur', async () => {
    const { x, h } = await hataliKur();
    await o().sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [x.ist[0]!.id]);
    const c = await kaliteye(h.kayit);
    assert.deepEqual([c.teslimler.length, c.yer.durum], [0, 'karantinada']);
    assert.equal(await lotStogu(x, h.hLot!), 'karantina/hm1/-/karar_bekliyor=1');
    await defterTutar(x);
  });

  test('E13: karantina alanı yoksa parça kalite istasyonunda kalır ve söylenir; birden çoksa sorulur, son seçilen önerilir, pasif alan reddedilir', async () => {
    const yok = await hataliKur({ alan: 0 });
    const c = await al((await kaliteye(yok.h.kayit)).teslimler[0]!);
    assert.equal(c.uyari, KARANTINA_ALANI_YOK);
    assert.equal(kalite1(yok.x, await lotStogu(yok.x, yok.h.hLot!)), 'kalite/hm1/-/karar_bekliyor=1');
    assert.equal((await yer(yok.h.kayit))?.durum, 'kalitede');
    // Alan sonradan tanımlandı: aynı düğme parçayı kalite istasyonundan alana koyar.
    await karantinaAlani(1);
    await o().sahip.sorgu("UPDATE stok_konum SET aktif = true WHERE istasyon_id = $1", [yok.kaliteler[0]!.id]);
    assert.equal((await kaliteye(yok.h.kayit)).yer.durum, 'karantinada');
    await defterTutar(yok.x);

    const cok = await hataliKur({ alan: 2 });
    const [t] = (await kaliteye(cok.h.kayit)).teslimler;
    const soru = await alIste(t!);
    assert.equal(soru.durum, 409);
    assert.ok(JSON.stringify(soru.govde).includes('karantina-secilmeli'));
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [cok.alanlar[0]!]);
    assert.equal((await alIste(t!, { karantinaKonumId: cok.alanlar[0] })).durum, 400);
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = true WHERE id = $1', [cok.alanlar[0]!]);
    await al(t!, { karantinaKonumId: cok.alanlar[1] });
    assert.equal((await tamam(istek<{ onerilenId: number }>('depo', 'GET', '/stok/hatali-parcalar/karantina-alanlari'))).onerilenId, cok.alanlar[1]);
  });

  test('fazlası alınmaz; eksik alınan parçanın kalanı istasyonda bekler', async () => {
    const { x, h } = await hataliKur({ hataliAdet: 3 });
    const [t] = (await kaliteye(h.kayit)).teslimler;
    assert.equal((await alIste(t!, { alinan: '4' })).durum, 400);
    await al(t!, { alinan: '2' });
    assert.equal(await lotStogu(x, h.hLot!), 'A/hm1/-/karar_bekliyor=1 karantina/hm1/-/karar_bekliyor=2');
    assert.equal((await yer(h.kayit))?.durum, 'istasyonda');
    await al((await kaliteye(h.kayit)).teslimler[0]!);
    assert.equal(await lotStogu(x, h.hLot!), 'karantina/hm1/-/karar_bekliyor=3');
    await defterTutar(x);
  });

  test('eski kayıt (payı ayrılmamış): "Kaliteye teslim et" payı o anda ayırır', async () => {
    const { x, h } = await hataliKur();
    await eskiKayitYap(x, h);
    assert.equal((await yer(h.kayit))?.durum, 'ayrilmadi');
    const c = await kaliteye(h.kayit);
    assert.equal(c.yer.durum, 'yolda');
    assert.equal(await lotStogu(x, h.lot), 'A/hm1/-/serbest=9');
    await al(c.teslimler[0]!);
    await defterTutar(x);
  });

  test('"Payını ayır" payı ayırır, ikinci basış bir şey yapmaz; kapsam ve kararlı kayıt reddedilir', async () => {
    const { x, h } = await hataliKur();
    await eskiKayitYap(x, h);
    for (let i = 0; i < 2; i += 1) {
      const c = hataliTeslimCevabi.parse(await tamam(istek('operator', 'POST', `/stok/hatali-parcalar/${h.kayit}/payini-ayir`)));
      assert.deepEqual([c.yer.durum, c.teslimler.length], ['istasyonda', 0]);
    }
    assert.equal(await lotStogu(x, h.hLot!), 'A/hm1/-/karar_bekliyor=1');
    await karar(h.kayit, 'hurda');
    assert.equal((await kaliteyeIste(h.kayit)).durum, 409);
    assert.equal((await kaliteyeIste(99999)).durum, 404);
    assert.equal(await yer(h.kayit), null);
  });

  test('geri alma: yoldayken ve kalite aldıktan sonra durur, geri çekilince sürer', async () => {
    const { x, h } = await hataliKur();
    const [t] = (await kaliteye(h.kayit)).teslimler;
    const yolda = await kayitIptal(x.e, h.kayit);
    assert.deepEqual([yolda.durum, yolda.govde.mesaj], [409, HATALI_YOLDA]);
    await tamam(istek('operator', 'POST', `/stok/teslimler/${t!.id}/iptal-et`, { surum: t!.surum }));
    assert.equal((await kayitIptal(x.e, h.kayit)).durum, 200);
    assert.equal(await stok(x), 'A/hm1/-/serbest=10');

    const iki = await hataliKur();
    await al((await kaliteye(iki.h.kayit)).teslimler[0]!);
    const alindi = await kayitIptal(iki.x.e, iki.h.kayit);
    assert.deepEqual([alindi.durum, alindi.govde.mesaj], [409, HATALI_ALINDI]);
  });

  for (const alinsin of [false, true]) {
    for (const k of ['hurda', 'kabul', 'sartli_kabul', 'red', 'rework'] as const) {
      test(`E8, E14: ${alinsin ? 'karantinadayken' : 'yoldayken'} ${k}: stok teslimsiz kararla aynı düşer, açık teslim kalmaz`, async () => {
        const stoklar: string[] = [];
        for (const teslimli of [false, true]) {
          const { x, h } = await hataliKur();
          if (teslimli) {
            const [t] = (await kaliteye(h.kayit)).teslimler;
            if (alinsin) await al(t!);
          }
          await karar(h.kayit, k);
          assert.equal((await acikTeslim(h.kayit)).length, 0);
          await defterTutar(x);
          stoklar.push((await stok(x)).replace('karantina/hm1/-/red=1', 'A/hm1/-/red=1').split(' ').sort().join(' '));
        }
        assert.equal(stoklar[1], stoklar[0]);
      });
    }
  }

  test('E15: yoldayken bir kısmına karar; karar verilen kapanır, kalan yeni numarasıyla yeniden yoldadır', async () => {
    const { x, h } = await hataliKur({ hataliAdet: 4 });
    const [t] = (await kaliteye(h.kayit)).teslimler;
    await karar(h.kayit, 'hurda', { adet: 1, beklenenAdet: 4 });
    const eski = await o().vt.tek<{ durum: string }>('SELECT durum FROM stok_teslim WHERE id = $1', [t!.id]);
    assert.equal(eski!.durum, 'iptal');
    const [yeni] = await acikTeslim(h.kayit);
    assert.ok(yeni !== undefined && yeni.no !== t!.no);
    assert.equal((await yer(h.kayit))?.durum, 'yolda');
    const c = await kaliteye(h.kayit);
    assert.equal(Number(c.teslimler[0]!.miktar), 3);
    await al(c.teslimler[0]!);
    await defterTutar(x);
    await karar(h.kayit, 'kabul', { beklenenAdet: 3 });
    await defterTutar(x);
  });

  test('karantinadayken bir kısmına karar: bölünür, kalan karantinada bekler', async () => {
    const { x, h } = await hataliKur({ hataliAdet: 4 });
    await al((await kaliteye(h.kayit)).teslimler[0]!);
    await karar(h.kayit, 'hurda', { adet: 1, beklenenAdet: 4 });
    assert.equal((await yer(h.kayit))?.durum, 'karantinada');
    assert.ok((await stok(x)).includes('karantina/hm1/-/karar_bekliyor=3'));
    await defterTutar(x);
  });

  test('eşzamanlı: teslim al ile karar birbirini kilitlemez, sonuç ikisinden biridir', async () => {
    for (let i = 0; i < 3; i += 1) {
      const { x, h } = await hataliKur();
      const [t] = (await kaliteye(h.kayit)).teslimler;
      const [a] = await Promise.all([alIste(t!), karar(h.kayit, 'hurda')]);
      assert.ok([200, 409].includes(a.durum), String(a.durum));
      assert.equal((await acikTeslim(h.kayit)).length, 0);
      assert.equal(await stok(x), 'A/hm1/-/serbest=9');
      await defterTutar(x);
    }
  });

  test('hatalı parçanın kartı okutulunca alacak kişiye "teslim al" çıkar; alınınca çıkmaz', async () => {
    const { h } = await hataliKur();
    const oku = async (kim: string) => {
      const c = okutCozCevabi.parse(await tamam(istek(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(`${KOD_ONEKI['refakat-partisi']}:${h.hLot!.id}`)}`)));
      assert.ok(c.tur === 'malzeme', JSON.stringify(c));
      return c;
    };
    assert.deepEqual((await oku('depo')).gelenler, []);
    const [t] = (await kaliteye(h.kayit)).teslimler;
    const c = await oku('depo');
    assert.deepEqual([c.gelenler?.map((g) => g.id), c.anaEylem], [[t!.id], 'teslim-al']);
    assert.deepEqual([c.lotSecenekleri?.onerilen, c.lotSecenekleri?.teslimAl.acik, c.lotSecenekleri?.isEmri.acik, c.lotSecenekleri?.teslimEt.acik], ['teslim-al', true, false, false]);
    await al(t!);
    assert.deepEqual((await oku('depo')).gelenler, []);
  });

  test('E18: teslim yalnız kalite istasyonunu tutan kişiye bildirilir, alınınca gönderene döner', async () => {
    const { h, kaliteler } = await hataliKur();
    await o().vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, kisiler.get('yonetici')!));
    await o().sahip.sorgu('INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, current_date - 1, 100)', [kaliteler[0]!.id, kisiler.get('depo')]);
    const [t] = (await kaliteye(h.kayit)).teslimler;
    const bildirilen = async (tur: string): Promise<string[]> => (await o().vt.sorgu<{ kisi: number }>(
      'SELECT kisi_id AS kisi FROM bildirim_kaydi WHERE tekil_anahtar = $1 ORDER BY kisi_id', [`${tur}:${t!.no}`])).map((r) => [...kisiler].find(([, id]) => id === r.kisi)![0]);
    assert.deepEqual(await bildirilen('stok.teslim-yolda'), ['depo']);
    await al(t!);
    assert.deepEqual(await bildirilen('stok.teslim-alindi'), ['operator']);
  });

  test('sonraki adıma geçen parçalar: OP20\'de bulunan hatalı oradan gider; sağlamların sayımı ve bitişi etkilenmez', async () => {
    await kaliteIstasyonu();
    await karantinaAlani(1);
    const x = await kur({ statulu: true, adim: 3 });
    await basla(x.e, x.lot.id);
    await say(x.e, 10, x.lot.id);
    await bitir(x.e);
    await tasi(x, x.lot, 10, x.ist[0]!, x.ist[1]!, x.statu(10));
    await basla(x.e, x.lot.id);
    const h = await hatali(x.e, 1, x.lot);
    const [t] = (await kaliteye(h.kayit)).teslimler;
    assert.equal(t!.kaynak.istasyonId, x.ist[1]!.id);
    await say(x.e, 9, h.lot.id);
    await al(t!);
    assert.equal(await stok(x), 'B/hm1/20/serbest=9 karantina/hm1/10/karar_bekliyor=1');
    await defterTutar(x);
  });
});
