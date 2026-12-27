import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { KOD_ONEKI } from '#paylasilan/kod-sozlugu.ts';
import type { HataliYeri } from '#paylasilan/sozlesme/hatali-yeri.ts';
import { hataliTeslimCevabi, okutCozCevabi, teslimBekleyenHatalilarCevabi, teslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { HATALI_ALINDI, HATALI_YOLDA, KARANTINA_ALANI_YOK } from './servis/kaliteye-teslim.ts';
import { hataliLotOrtami, kaliteOrtami, type Kurulum } from './hatali-lot-ortak.test.ts';

// 5349 dilim 2: hatalı parça kaliteye bugünkü teslimle gider; kalite alınca karantina alanına geçer, kararı orada bekler.
describe('stok: hatalı parça kaliteye teslim edilir (gerçek PostgreSQL)', () => {
  const ortam = hataliLotOrtami('stok_kaliteye_teslim');
  const { basla, defterTutar, ekle, eskiKayitYap, hatali, istek, kapsamda, karar, kayitIptal, kisiler, kur, lotStogu, o, say, stok, tamam, tasi, bitir } = ortam;

  const { al, alIste, hataliKur, karantinaAlani, kaliteIstasyonu, kaliteye, kaliteyeIste } = kaliteOrtami(ortam);
  const yer = async (kayit: number): Promise<HataliYeri | null> => {
    const c = await tamam(istek<{ kayitlar: { id: number; yer: HataliYeri | null }[] }>('yonetici', 'GET', '/hatali-parcalar?acik=0'));
    const satir = c.kayitlar.find((r) => r.id === kayit);
    assert.ok(satir !== undefined);
    return satir.yer;
  };
  const acikTeslim = (kayit: number) => o().vt.sorgu<{ no: string; durum: string }>("SELECT no, durum FROM stok_teslim WHERE kaynak_kimligi LIKE 'hatali:' || $1::int || ':%' AND durum = 'yolda'", [kayit]);
  const yeriSaymadan = (s: string): string => {
    const toplam = new Map<string, number>();
    for (const [satir, m] of s.split(' ').map((r) => r.replace(/^karantina\//, 'A/').split('='))) toplam.set(satir!, (toplam.get(satir!) ?? 0) + Number(m));
    return [...toplam].map(([satir, m]) => `${satir}=${m}`).sort().join(' ');
  };
  const kalite1 = (x: Kurulum, s: string): string => s.replace(/^istasyon\//, 'kalite/').replaceAll(' istasyon/', ' kalite/');

  test('H6, H8: teslim yolda, alınınca karantinada; sağlam lot ve toplam değişmez, defter tutar', async () => {
    const { x, h, kaliteler, alanlar } = await hataliKur();
    assert.deepEqual((await yer(h.kayit))?.durum, 'istasyonda');
    const c = await kaliteye(h.kayit);
    assert.equal(c.teslimler.length, 1);
    const [t] = c.teslimler;
    assert.equal(t!.hedef.istasyonId, kaliteler[0]!.id);
    assert.deepEqual([t!.hataliKaydiId, t!.hataliLotNo], [h.kayit, h.hLot!.lotNo]);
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

  test('istasyonda bekleyenler: teslim edilince düşer, geri çekilince döner, alınınca ve karar verilince düşer; olmayan istasyon 404', async () => {
    const { x, h } = await hataliKur();
    const iste = (kim = 'operator', istasyonId = x.ist[0]!.id) => istek<unknown>(kim, 'GET', `/stok/hatali-parcalar/teslim-bekleyenler?istasyonId=${istasyonId}`);
    const bekleyen = async (istasyonId?: number) => teslimBekleyenHatalilarCevabi.parse(await tamam(iste('operator', istasyonId))).hataliParcalar;
    const [satir] = await bekleyen();
    assert.deepEqual([satir!.id, satir!.adet, satir!.uretimEmri.id, satir!.yer?.durum, satir!.sonraki], [h.kayit, 1, x.e, 'istasyonda', null]);
    assert.deepEqual(await bekleyen(x.ist[1]!.id), [], 'öteki istasyonda sorulmaz');
    await eskiKayitYap(x, h);
    assert.deepEqual((await bekleyen()).map((s) => [s.id, s.yer?.durum]), [[h.kayit, 'ayrilmadi']]);
    const [t] = (await kaliteye(h.kayit)).teslimler;
    assert.deepEqual(await bekleyen(), []);
    const yoldaki = await yer(h.kayit);
    assert.deepEqual([yoldaki?.teslim, yoldaki?.zaman], [{ id: t!.id, surum: t!.surum }, t!.gonderim]);
    await tamam(istek('operator', 'POST', `/stok/teslimler/${yoldaki!.teslim!.id}/iptal-et`, { surum: yoldaki!.teslim!.surum }));
    assert.equal((await bekleyen()).length, 1);
    const alinan = (await al((await kaliteye(h.kayit)).teslimler[0]!)).teslim;
    assert.deepEqual(await bekleyen(), []);
    const alandaki = await yer(h.kayit);
    assert.deepEqual([alandaki?.teslim, alandaki?.zaman], [null, alinan.kapanis]);
    const iki = await hatali(x.e, 1, x.lot);
    assert.deepEqual((await bekleyen()).map((s) => s.id), [iki.kayit]);
    await karar(iki.kayit, 'hurda');
    assert.deepEqual(await bekleyen(), []);
    assert.equal((await iste('operator', 999999)).durum, 404);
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

  test('"Payını ayır" payı ayırır, ikinci basış bir şey yapmaz; kararlı kayıt reddedilir', async () => {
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

  test('H21: kapsamı başka istasyon olan kişi parçayı ayıramaz ve gönderemez; kapsamındaki gönderir', async () => {
    const { x, h } = await hataliKur();
    await kapsamda('operator', [x.ist[1]!], async () => {
      assert.equal((await kaliteyeIste(h.kayit)).durum, 403);
      assert.equal((await istek('operator', 'POST', `/stok/hatali-parcalar/${h.kayit}/payini-ayir`)).durum, 403);
    });
    assert.equal((await yer(h.kayit))?.durum, 'istasyonda');
    await kapsamda('operator', [x.ist[0]!], async () => { assert.equal((await kaliteye(h.kayit)).yer.durum, 'yolda'); });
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
          // Parça karardan sonra da durduğu yerdedir (5349 madde 11); düşen ve kalan, istasyondaki kararla aynıdır.
          stoklar.push(yeriSaymadan(await stok(x)));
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
