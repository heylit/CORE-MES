import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { TumIslerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { DepoSevkCevabi, EmirsizFasonCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { alimYansit } from '../sevkiyat/disari.ts';
import type { Cevap } from './fason-iki-adim-ortak.test.ts';
import { depoGonderimOrtami, type Hata, type Yuk } from './depo-gonderim-ortak.test.ts';

// 5416: depo, gidişi taşıma yüzünden beklemeden tek pencereden gönderir. Bırakma, taşıma, işten ayrılma ve stok çıkışı tek işlemdedir. Veriler uydurmadır.
describe('depodan gönderim (gerçek PostgreSQL)', () => {
  const {
    o, istek, yeniSayi, fason, fasonFirmaKur, fasonKabulu, adimaSiparis, bakiye, cikisYap, TURLER, fasonYuku, urunYuku, tek, say, tamam, red, bugun, yeniGun, rol, isler, kalem, isi, gonder, bilgi, geriAl, birak, bosIs, izi,
    plana, planOku, planKomutu, yeniArac, onayla, duraklar, stokluKart, elde, surenUrunEmri, sevkEdilen, degerler,
  } = depoGonderimOrtami();
  let yoneticiId = 0, urunNo = 0, arac = 0, arac2 = 0, sofor = 0;
  before(() => { ({ yoneticiId, urunNo, arac, arac2, sofor } = degerler()); });
  for (const [ad, kur] of TURLER) {
    for (const tasima of ['biz', 'firma'] as const) {
      test(`16, 18 (${ad}, ${tasima}): haritada yeri olmayan firmaya da gider; tek satır; geri alınınca depoda, yeniden gider, stok iki kez düşmez`, async () => {
        const y = await kur(5);
        await o().sahip.sorgu('UPDATE sevkiyat_noktasi SET aktif = false WHERE id = $1', [y.noktaId]);
        const oteki = tasima === 'biz' ? 'firma' : 'biz';
        // Stoktan giden sipariş kalemi Depo işleri'ne Sevkiyat işleri'nden bırakılınca düşer.
        const birakilmis = y.emirId === null ? await birak(y.birak, oteki) : null;
        const [satir, ...gerisi] = await y.satirlar();
        assert.deepEqual([gerisi.length, Number(satir?.miktar), birakilmis === null ? satir?.birak : satir?.anahtar], [0, 5, birakilmis === null ? y.birak : `sevk:${String(birakilmis)}`]);
        const hedef = birakilmis === null ? { birak: satir!.birak! } : { kalemId: birakilmis };
        const b = await bilgi(hedef);
        assert.deepEqual([b.tasima, b.is, b.araclar.some((a) => a.id === arac2)], [birakilmis === null ? null : oteki, null, true]);
        const c = tamam(await gonder({ ...hedef, tasima, adet: 5, ...(tasima === 'biz' ? { aracId: arac2, soforKisiId: sofor } : {}) }));
        assert.deepEqual(await kalem(c.kalemId), { tasima, is: null, cikti: true, geri: false, arac: tasima === 'biz' ? arac2 : null, sofor: tasima === 'biz' ? sofor : null, adet: (await kalem(c.kalemId)).adet, yer: 'depo' });
        assert.deepEqual([await y.giden(), await y.depoda()], [5, 0]);
        assert.deepEqual((await y.satirlar()).filter((s) => s.eylemler.some((e) => e.anahtar !== 'kabul-et')), [], 'gidecek satır kalmaz');

        tamam(await geriAl(c.kalemId));
        assert.deepEqual([await y.giden(), await y.depoda(), await kalem(c.kalemId).then((k) => [k.geri, k.arac, k.sofor, k.tasima])], [0, 5, [true, null, null, tasima]]);
        const geri = (await y.satirlar()).filter((s) => s.eylemler.some((e) => e.anahtar === 'sevk-et'));
        assert.deepEqual(geri.map((s) => [s.durum, Number(s.miktar), s.anahtar]), [['Gidecek', 5, `sevk:${String(c.kalemId)}`]]);
        assert.equal((await bilgi({ kalemId: c.kalemId })).tasima, tasima);
        tamam(await gonder({ kalemId: c.kalemId, tasima: oteki, adet: 5 }));
        assert.deepEqual([await y.giden(), await y.depoda(), (await kalem(c.kalemId)).tasima], [5, 0, oteki]);
        red(await gonder({ kalemId: c.kalemId, tasima: oteki, adet: 5 }), 409, /./);
        assert.equal(await y.giden(), 5);
      });
    }

    test(`20, 32 (${ad}): onaysız araçtaki 7'nin 4'ü "Firma alır" gider: iş iptal, araçtan düşer, öteki iş aynı kalır; kalan 3 tek satır, plan sürümü artar`, async () => {
      const [y, oteki] = [await kur(7), await kur(2)];
      const [k, d] = [await birak(y.birak, 'biz'), await birak(oteki.birak, 'biz')];
      const gun = yeniGun();
      const is = await plana(k, gun), otekiIs = await plana(d, gun);
      const once = await planOku(gun);
      const [satir] = await y.satirlar();
      assert.match(satir?.neden ?? '', new RegExp(`Araç onayı bekliyor: Deneme Araç 1, şoför seçilmedi \\(${gun.split('-').reverse().join('\\.')}\\)\\. Beklenen: sevkiyat\\.`));
      const b = await bilgi({ kalemId: k });
      assert.deepEqual([b.tasima, b.is?.id, b.is?.tarih, b.is?.arac?.ad, b.is?.onayli, b.is?.firmaEngeli, b.is?.bizdeKalir], ['biz', is, gun, 'Deneme Araç 1', false, null, true]);
      tamam(await gonder({ kalemId: k, gorulenIsId: is, tasima: 'firma', adet: 4 }));
      assert.deepEqual([await y.giden(), await y.depoda(), await isi(is).then((x) => x.iptal), await isi(otekiIs)], [4, 3, true, { durum: 'planlandi', iptal: false }]);
      assert.deepEqual([await duraklar(gun), (await planOku(gun)).surum! > once.surum!], [[otekiIs], true]);
      const kalan = (await y.satirlar()).filter((s) => s.eylemler.some((e) => e.anahtar === 'sevk-et' || e.anahtar === 'fasona-gonder' || e.anahtar === 'sevkiyata-birak'));
      assert.deepEqual(kalan.map((s) => Number(s.miktar)), y.emirId === null ? [] : [3], 'kalan tek satır; stoktan giden sipariş kaleminin kalanı Sevkiyat işleri\'nden bırakılır');
      assert.equal(await bosIs(), 0);
    });

    test(`22, Ş1 (${ad}): "Bizim araç" plandayken yüklenir ve işinde kalır; geri alınınca işi elle tamamlamak ve teslim yazmak reddedilir`, async () => {
      const y = await kur(7);
      const k = await birak(y.birak, 'biz');
      const [gun, kendi] = [bugun(), await yeniArac()];
      const is = await plana(k, gun, kendi);
      tamam(await gonder({ kalemId: k, gorulenIsId: is, adet: 4, aracId: kendi }));
      assert.deepEqual([await kalem(k).then((x) => [x.is, x.cikti, x.arac]), await isi(is), await duraklar(gun, kendi)], [[is, true, null], { durum: 'planlandi', iptal: false }, [is]]);
      assert.equal(await y.depoda(), 3);
      assert.deepEqual((await y.satirlar()).filter((s) => s.eylemler.some((e) => e.anahtar !== 'kabul-et')).map((s) => Number(s.miktar)), y.emirId === null ? [] : [3]);
      tamam(await geriAl(k));
      const once = [await y.giden(), await y.depoda()];
      const tamamla = () => istek<Hata>('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/durum`, { durum: 'tamamlandi', tarih: gun, not: null });
      const elle = await tamamla();
      assert.notEqual(elle.durum, 200, JSON.stringify(elle.govde));
      await onayla(gun, kendi);
      const teslim = await tamamla();
      assert.notEqual(teslim.durum, 200, JSON.stringify(teslim.govde));
      assert.deepEqual([await y.giden(), await y.depoda()], once);
    });
  }

  test('19 onaylı araçta: "Firma alır" reddedilir ve hiçbir şey yazılmaz; "Bizim araç" gider, onay kaldırılınca ve teslim yazılınca ikinci stok hareketi olmaz', async () => {
    const y = await fasonYuku(5);
    const k = await birak(y.birak, 'biz');
    const [gun, kendi] = [bugun(), await yeniArac()];
    const is = await plana(k, gun, kendi);
    await onayla(gun, kendi);
    assert.match((await y.satirlar())[0]?.neden ?? '', /^Onaylı araca yüklenecek\./);
    assert.match((await bilgi({ kalemId: k })).is?.firmaEngeli ?? '', /onayını kaldırın/);
    const once = await izi();
    red(await gonder({ kalemId: k, gorulenIsId: is, tasima: 'firma', adet: 5 }), 409, /onayını kaldırın/);
    assert.deepEqual(await izi(), once);
    tamam(await gonder({ kalemId: k, gorulenIsId: is, adet: 5 }));
    assert.equal(await y.giden(), 5);
    const hareket = await say('SELECT count(*) AS n FROM stok_hareketi');
    red(await planKomutu(gun, 'onayi-kaldir', kendi), 422, /önce depo çıkışını geri alın/);
    tamam(await istek('yonetici', 'POST', `/sevkiyat/planlar/${gun}/araclar/${String(kendi)}/yola-cikti`, { surum: (await planOku(gun)).surum }));
    tamam(await istek('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/durum`, { durum: 'tamamlandi', tarih: gun, not: null }));
    assert.deepEqual([await say('SELECT count(*) AS n FROM stok_hareketi'), await y.giden()], [hareket, 5]);
  });

  test('G4 onay anında hazır olmayan, sonra hazır olan parça onaylı araçta "Bizim araç" ile gider', async () => {
    const y = await fasonYuku(5);
    const k = await birak(y.birak, 'biz');
    const gun = yeniGun();
    const is = await plana(k, gun);
    await onayla(gun);
    await o().sahip.sorgu('UPDATE sevkiyat_isi SET tetiklendi = NULL, tetikleyen_kisi_id = NULL WHERE id = $1', [is]);
    tamam(await gonder({ kalemId: k, gorulenIsId: is, adet: 5 }));
    assert.deepEqual([await y.giden(), (await kalem(k)).is, await say('SELECT count(*) AS n FROM sevkiyat_isi WHERE id = $1 AND tetiklendi IS NOT NULL', [is])], [5, is, 1]);
  });

  test('21 fazla adet, değişen kontrol listesi, yetmeyen stok: bırakma, taşıma ve işten ayrılma da yazılmaz', async () => {
    const [bos, planli] = [await urunYuku(5), await urunYuku(5)];
    const k = await birak(planli.birak, 'biz');
    const is = await plana(k, yeniGun());
    const once = await izi();
    red(await gonder({ birak: bos.birak, adet: 8 }), 409, /Gidecek adet değişti/);
    red(await gonder({ kalemId: k, gorulenIsId: is, tasima: 'firma', adet: 8 }), 409, /Gidecek adet değişti/);
    red(await gonder({ kalemId: k, gorulenIsId: is, tasima: 'firma', adet: 5, kontrol: { isaretler: [{ maddeId: 999_999, isaretli: true }], not: null } }), 409, /madde/);
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'karar_bekliyor' WHERE parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = ANY($1::int[]))", [[bos.emirId, planli.emirId]]);
    assert.notEqual((await gonder({ birak: bos.birak, adet: 5 })).durum, 200);
    assert.notEqual((await gonder({ kalemId: k, gorulenIsId: is, tasima: 'firma', adet: 5 })).durum, 200);
    assert.deepEqual(await izi(), once);
  });

  test('23 aynı anda: iki Gönder, Gönder ile plan onayı, iş iptali ve taşıma değişimi tek sonuca iner; kilitlenme ve boş iş yok', async () => {
    const yaris = async (baska: (h: { k: number; is: number; gun: string }) => Promise<Cevap>, tasima: 'biz' | 'firma') => {
      const y = await fasonYuku(5);
      const k = await birak(y.birak, 'biz');
      const gun = yeniGun();
      const is = await plana(k, gun);
      await o().sahip.sorgu('UPDATE sevkiyat_plan_araci SET sofor_kisi_id = $1 WHERE plan_id = (SELECT id FROM sevkiyat_plani WHERE tarih = $2)', [sofor, gun]);
      let bekleyen: Promise<Cevap[]> | undefined;
      await o().sahip.tx(async (db) => {
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM sevkiyat_isi WHERE id = $1 FOR UPDATE', [is]))!;
        bekleyen = Promise.all([gonder({ kalemId: k, gorulenIsId: is, tasima, adet: 5 }), baska({ k, is, gun })]);
        await kilitteBekleyenler(o().sahip, pid, 1);
      });
      const c = await bekleyen!;
      assert.ok(c.every((x) => x.durum < 500), JSON.stringify(c.map((x) => x.govde)));
      assert.equal(await y.giden() + await y.depoda(), 5);
      assert.equal(await y.giden(), c[0]!.durum === 200 || (await kalem(k)).cikti ? 5 : 0);
      assert.equal(await bosIs(), 0);
      return c.map((x) => x.durum);
    };
    const ikiz = await yaris(({ k, is }) => gonder({ kalemId: k, gorulenIsId: is, tasima: 'firma', adet: 5 }), 'firma');
    assert.equal(ikiz.filter((d) => d === 200).length, 1);
    for (const tasima of ['biz', 'firma'] as const) {
      await yaris(({ gun }) => planKomutu(gun, 'onayla'), tasima);
      await yaris(async ({ is }) => istek('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/iptal`), tasima);
      await yaris(({ k }) => istek('yonetici', 'POST', `/sevkiyat/kalemler/${String(k)}/tasima`, { tasima: 'firma' }), tasima);
    }
  });

  test('24 gidişi Üretim akışından yazılmış parça yeniden Gönder satırı açmaz; taşıması iki kez değişince de firmadaki adet aynıdır', async () => {
    const y = await fasonYuku(5);
    const k = await birak(y.birak, 'biz');
    tamam(await fason(y.emirId!, y.isEmriId!, 'fason-gidis', { adet: 5 }));
    const denetle = async (not: string) => {
      assert.deepEqual([await bakiye('k.firma_id', y.firmaId, y.emirId!), (await y.satirlar()).filter((s) => s.eylemler.some((e) => e.anahtar !== 'kabul-et'))], [5, []], not);
      assert.notEqual((await gonder({ kalemId: k, tasima: 'firma', adet: 5 })).durum, 200, not);
    };
    await denetle('gidiş yazıldı');
    for (const tasima of ['firma', 'biz'] as const) {
      await istek('yonetici', 'POST', `/sevkiyat/kalemler/${String(k)}/tasima`, { tasima });
      await denetle(tasima);
    }
  });

  test('26 yetki: yalnız stok.transfer gönderemez, bilgisini okur; yalnız stok.cikis bırakılmamış parçayı gönderir', async () => {
    await rol('transferci', ['sayfa.stok', 'stok.oku', 'stok.transfer']);
    await rol('okuyan', ['sayfa.stok', 'stok.oku']);
    const y = await fasonYuku(5);
    assert.deepEqual([(await istek('transferci', 'GET', `/stok/depo-gonderim?birak=${y.birak}`)).durum, (await istek('okuyan', 'GET', `/stok/depo-gonderim?birak=${y.birak}`)).durum], [200, 403]);
    for (const kim of ['transferci', 'okuyan']) assert.equal((await gonder({ birak: y.birak, adet: 5 }, kim)).durum, 403);
    assert.equal(await y.giden(), 0);
    tamam(await gonder({ birak: y.birak, adet: 5 }, 'cikisci'));
    assert.equal(await y.giden(), 5);
  });

  test('31 siparişsiz ürün iki taşımada da Depo işleri satırından bugünkü sonuçla gider', async () => {
    for (const tasima of ['biz', 'firma'] as const) {
      const y = await urunYuku(4, false);
      const satirlar = await y.satirlar();
      assert.deepEqual(satirlar.map((s) => [s.miktar, s.birak]), [['4', y.birak]]);
      tamam(await gonder({ birak: satirlar[0]!.birak!, tasima, adet: 4 }));
      assert.deepEqual([await y.giden(), await y.depoda(), await y.satirlar()], [4, 0, []]);
    }
  });

  const satirOzeti = async (y: Yuk) => (await y.satirlar()).map((s) => [s.durum, s.miktar, s.eylemler.map((e) => e.anahtar).join('+')]);
  for (const tasima of ['biz', 'firma'] as const) {
    test(`18 çıkışı geri alınan (${tasima}) parça plandayken de depodadır; işi araca verilmeden elle tamamlanınca firmadadır ve kabul bekler`, async () => {
      const y = await fasonYuku(5);
      const { kalemId } = tamam(await gonder({ birak: y.birak, tasima, adet: 5 }));
      tamam(await geriAl(kalemId));
      if (tasima === 'firma') tamam(await istek('yonetici', 'POST', `/sevkiyat/kalemler/${String(kalemId)}/tasima`, { tasima: 'biz' }));
      const is = await plana(kalemId, bugun(), null);
      assert.deepEqual([await y.giden(), await y.depoda(), await satirOzeti(y)], [0, 5, [['Gidecek', '5', 'sevk-et']]]);
      tamam(await istek('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/durum`, { durum: 'tamamlandi', tarih: bugun(), not: null }));
      assert.deepEqual([await y.giden(), await y.depoda(), await satirOzeti(y)], [5, 0, [['Fasonda', '5', 'kabul-et']]]);
    });
    test(`31 erken bırakılmış (${tasima}) fason ve süren emrin ürünü satırından gider; kalan depoda durur`, async () => {
      const erken = async (anahtar: string) => tamam(await istek<{ kalemIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima, erkenGerekce: 'ORN acil gerekiyor' })).kalemIdleri[0]!;
      const y = await fasonYuku(3);
      tamam(await gonder({ kalemId: await erken(y.birak), tasima, adet: 2 }));
      assert.deepEqual([await y.giden(), await y.depoda()], [2, 1]);
      const { id } = await surenUrunEmri(4);
      const kalemId = await erken(`urun:${String(id)}`);
      assert.deepEqual((await isler()).filter((s) => s.anahtar === `sevk:${String(kalemId)}`).map((s) => [s.durum, s.eylemler.map((e) => e.anahtar).join('+')]), [['Erken', 'sevk-et']]);
      tamam(await gonder({ kalemId, tasima, adet: 3 }));
      assert.deepEqual([await sevkEdilen('h.uretim_emri_id', id), await bakiye('k.tur', 'istasyon', id)], [3, 1]);
    });
  }
  test('31 elle açılan kalibrasyon bu pencereden gitmez; Depo işleri satırının kendi çıkışıyla bugünkü gibi gider', async () => {
    const m = await stokluKart('mamul', 3);
    const firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'tedarikci', $2) RETURNING id", [`Deneme Lab ${String(yeniSayi())}`, yoneticiId]);
    const { kalemIdleri } = tamam(await istek<{ kalemIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/elle', {
      tur: 'kalibrasyon', yon: 'gidis', firmaId, malzemeNo: null, adet: '1', istenenTarih: bugun(), aciklama: 'Deneme alet', tasima: 'firma', donusTarihi: bugun(),
    }));
    const satir = tamam(await istek<DepoSevkCevabi>('depo', 'GET', '/stok/depo-sevk')).satirlar.find((s) => s.kalemId === kalemIdleri[0]);
    assert.ok(satir);
    red(await gonder({ kalemId: satir.kalemId, tasima: 'firma', adet: 1 }), 422, /Elle açılan iş/);
    tamam(await cikisYap(satir.kalemId));
    assert.deepEqual([(await kalem(satir.kalemId)).cikti, await elde(m.no)], [true, 3]);
  });

  test('33 araç: pasif araç ve "Firma alır" ile araç reddedilir, hiçbir şey yazılmaz', async () => {
    const y = await fasonYuku(5);
    const pasif = await tek("INSERT INTO sevkiyat_araci (ad, tur, kapasite_kilogram, kapasite_palet, musait_baslangic, musait_bitis, aktif) VALUES ('Deneme Pasif', 'kamyonet', 1000, 4, '08:00', '18:00', false) RETURNING id");
    const once = await izi();
    red(await gonder({ birak: y.birak, adet: 5, aracId: pasif }), 422, /Araç aktif değil/);
    red(await gonder({ birak: y.birak, adet: 5, soforKisiId: 999_999 }), 422, /Şoför aktif değil/);
    red(await gonder({ birak: y.birak, adet: 5, tasima: 'firma', aracId: arac }), 400, /yalnız "Bizim araç"/);
    red(await gonder({ birak: y.birak, tasima: 'firma', eylem: 'plana-birak' }), 400, /yalnız "Bizim araç"/);
    assert.deepEqual(await izi(), once);
  });

  test("33 İdari İşler'de serviste olan araç pencerenin listesinde yoktur ve seçilemez", async () => {
    const y = await fasonYuku(3);
    const idari = await tek("INSERT INTO idari_isler_arac (plaka, tur, sahiplik, olusturan_kisi_id, durum) VALUES ('00 ORN 99', 'kamyonet', 'sirket', $1, 'serviste') RETURNING id", [yoneticiId]);
    const serviste = await yeniArac();
    await o().sahip.sorgu('UPDATE sevkiyat_araci SET idari_arac_id = $2 WHERE id = $1', [serviste, idari]);
    const idler = (await bilgi({ birak: y.birak })).araclar.map((x) => x.id);
    assert.deepEqual([idler.includes(arac), idler.includes(serviste)], [true, false]);
    const once = await izi();
    red(await gonder({ birak: y.birak, adet: 3, aracId: serviste }), 422, /seçilemez: İdari İşler'de serviste/);
    assert.deepEqual(await izi(), once);
  });

  test('G2 bırakılmış fason ve ürün satırı karar bekleyen adedi ve kimden beklendiğini yazar', async () => {
    for (const kur of [fasonYuku, urunYuku]) {
      const y = await kur(5);
      await birak(y.birak, 'firma');
      assert.doesNotMatch((await y.satirlar())[0]?.neden ?? '', /kalite kararı/);
      await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'karar_bekliyor' WHERE parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1)", [y.emirId]);
      assert.match((await y.satirlar())[0]?.neden ?? '', /5 adet kalite kararı bekliyor\. Beklenen: kalite\./);
    }
  });

  test('42, 43 plansız gönderimde araç ve şoför: seçmek planlama yetkisi ister; kayıtta okunur, şoför o gün başka aracın planındaysa yazar, plan düzelince kalkar', async () => {
    const y = await fasonYuku(5);
    red(await gonder({ birak: y.birak, adet: 5, aracId: arac2 }, 'cikisci'), 403, /planlama yetkisi/);
    red(await gonder({ birak: y.birak, adet: 5, soforKisiId: sofor }, 'cikisci'), 403, /planlama yetkisi/);
    const { kalemId } = tamam(await gonder({ birak: y.birak, adet: 5, aracId: arac2, soforKisiId: sofor }));
    const okunan = async () => tamam(await istek<TumIslerCevabi>('yonetici', 'GET', `/sevkiyat/tum-isler?baslangic=${bugun()}&bitis=${bugun()}`)).satirlar.find((s) => s.kalemId === kalemId)?.depo;
    assert.deepEqual(await okunan().then((d) => [d?.arac, d?.sofor, d?.soforCakismasi]), ['Deneme Araç 2', 'Deneme Şoför', undefined]);
    const [kendi, z] = [await yeniArac(), await urunYuku(2)];
    await plana(await birak(z.birak, 'biz'), bugun(), kendi);
    const soforYaz = (id: number | null) => o().sahip.sorgu('UPDATE sevkiyat_plan_araci SET sofor_kisi_id = $1 WHERE arac_id = $2 AND onaylandi IS NULL', [id, kendi]);
    await soforYaz(sofor);
    assert.match((await okunan())?.soforCakismasi ?? '', /^Deneme Araç X\d+$/);
    await soforYaz(null);
    assert.equal((await okunan())?.soforCakismasi, undefined);
  });

  test('44 plandaki kalem plansız başka araçla: onaysızdan düşer, öteki iş kalır; onaylıda reddedilir; aynı araçta başka şoför yalnız kayda yazılır', async () => {
    const [y, oteki, u] = [await fasonYuku(5), await urunYuku(2), await fasonYuku(3)];
    const [gun, kendi] = [yeniGun(), await yeniArac()];
    const [k, d, e] = [await birak(y.birak, 'biz'), await birak(oteki.birak, 'biz'), await birak(u.birak, 'biz')];
    const is = await plana(k, gun, kendi), otekiIs = await plana(d, gun, kendi), sonIs = await plana(e, gun, kendi);
    tamam(await gonder({ kalemId: k, gorulenIsId: is, adet: 5, aracId: arac2 }));
    assert.deepEqual([await kalem(k).then((x) => [x.is, x.arac, x.cikti]), (await isi(is)).iptal, (await duraklar(gun, kendi)).sort((a, b) => a - b)], [[null, arac2, true], true, [otekiIs, sonIs]]);
    tamam(await gonder({ kalemId: e, gorulenIsId: sonIs, adet: 3, aracId: kendi, soforKisiId: sofor }));
    assert.deepEqual(await kalem(e).then((x) => [x.is, x.arac, x.sofor, x.cikti]), [sonIs, null, sofor, true]);
    const kayitSoforu = async () => tamam(await istek<TumIslerCevabi>('yonetici', 'GET', `/sevkiyat/tum-isler?baslangic=${bugun()}&bitis=${gun}`)).satirlar.find((s) => s.kalemId === e)?.depo?.sofor;
    assert.equal(await kayitSoforu(), 'Deneme Şoför');
    await onayla(gun, kendi);
    assert.equal(await kayitSoforu(), undefined, 'plana şoför seçilince okunan plandakidir');
    const once = await izi();
    red(await gonder({ kalemId: d, gorulenIsId: otekiIs, adet: 2, aracId: arac2 }), 409, /önce Sevkiyat planından onayı kaldırın/);
    red(await gonder({ kalemId: d, gorulenIsId: otekiIs, adet: 2, soforKisiId: sofor }), 409, /önce Sevkiyat planından onayı kaldırın/);
    assert.deepEqual(await izi(), once);
    tamam(await gonder({ kalemId: d, gorulenIsId: otekiIs, adet: 2, aracId: kendi }));
  });

  test('E1, E2: planda şoför varken başkası seçilmez; faturalı iş başka araçla da ayrılmaz', async () => {
    const y = await urunYuku(5);
    const [gun, kendi] = [yeniGun(), await yeniArac()];
    const k = await birak(y.birak, 'biz');
    const is = await plana(k, gun, kendi);
    const plandaki = await tek("INSERT INTO kisi (ad) VALUES ('Deneme Plan Şoförü') RETURNING id");
    await o().sahip.sorgu('UPDATE sevkiyat_plan_araci SET sofor_kisi_id = $1 WHERE arac_id = $2', [plandaki, kendi]);
    assert.deepEqual((await bilgi({ kalemId: k })).is?.sofor, { id: plandaki, ad: 'Deneme Plan Şoförü' });
    const once = await izi();
    red(await gonder({ kalemId: k, gorulenIsId: is, adet: 5, soforKisiId: sofor }), 409, /Sevkiyat planından değiştirin/);
    await tek(`INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, belge_no, siparis_id, sevkiyat_isi_id, olusturan_id)
      SELECT 'gelir', 'fatura', 'urun_satisi', $1, current_date, current_date, 'TRY', 1, 100, 20, 'ORN-F-5416', id, $2, $3 FROM siparisler_siparis WHERE firma_id = $1 RETURNING id`, [y.firmaId, is, yoneticiId]);
    for (const g of [{ aracId: arac2 }, { tasima: 'firma' as const }]) red(await gonder({ kalemId: k, gorulenIsId: is, adet: 5, ...g }), 409, /ORN-F-5416/);
    assert.deepEqual(await izi(), once);
    tamam(await gonder({ kalemId: k, gorulenIsId: is, adet: 5, soforKisiId: plandaki }));
    assert.deepEqual(await kalem(k).then((x) => [x.is, x.arac, x.sofor, x.cikti]), [is, null, null, true]);
  });

  test('34 pencere açıkken iş değişirse 409, hiçbir şey yazılmaz; irsaliye numarası bilgide ve kapanan işte okunur', async () => {
    const y = await fasonYuku(5);
    const k = await birak(y.birak, 'biz');
    const is = await plana(k, yeniGun(), null);
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET belge_no = 'ORN-IRS-9' WHERE id = $1", [is]);
    const b = await bilgi({ kalemId: k });
    assert.deepEqual([b.is?.belgeNo, b.is?.arac, b.is?.bizdeKalir], ['ORN-IRS-9', null, false]);
    const once = await izi();
    for (const gorulen of [undefined, null, is + 1]) red(await gonder({ kalemId: k, tasima: 'firma', adet: 5, ...(gorulen === undefined ? {} : { gorulenIsId: gorulen }) }), 409, /değişti/);
    assert.deepEqual(await izi(), once);
    // Araca verilmemiş iş "Bizim araç" gönderimde de kapanır: giden parça sonradan plana konmaz.
    tamam(await gonder({ kalemId: k, gorulenIsId: is, adet: 5, aracId: arac }));
    assert.deepEqual([await isi(is).then((x) => x.iptal), (await kalem(k)).is, (await o().sahip.tek<{ no: string }>('SELECT belge_no AS no FROM sevkiyat_isi WHERE id = $1', [is]))!.no], [true, null, 'ORN-IRS-9']);
  });

  test('36 teslim edilemeyip geri gelen, çıkışı geri alınmış kalem havuzdaki işinden "Firma alır" ile gider', async () => {
    const y = await urunYuku(5);
    const k = await birak(y.birak, 'biz');
    const [gun, kendi] = [bugun(), await yeniArac()];
    const is = await plana(k, gun, kendi);
    await onayla(gun, kendi);
    tamam(await gonder({ kalemId: k, gorulenIsId: is, adet: 5 }));
    tamam(await istek('yonetici', 'POST', `/sevkiyat/planlar/${gun}/araclar/${String(kendi)}/yola-cikti`, { surum: (await planOku(gun)).surum }));
    tamam(await istek('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/durum`, { durum: 'yapilamadi', tarih: gun, not: 'Kapalıydı' }));
    assert.equal((await isi(is)).durum, 'havuzda');
    tamam(await geriAl(k));
    assert.deepEqual([await y.giden(), (await bilgi({ kalemId: k })).is?.id], [0, is]);
    tamam(await gonder({ kalemId: k, gorulenIsId: is, tasima: 'firma', adet: 5 }));
    assert.deepEqual([await y.giden(), await isi(is).then((x) => x.iptal)], [5, true]);
  });

  test('"Araç planına bırak": stok değişmez, satır Gönder ile durur; firma alırdan araca döner; zaten bekleyen reddedilir', async () => {
    const y = await fasonYuku(5);
    const c = tamam(await gonder({ birak: y.birak, eylem: 'plana-birak' }));
    assert.deepEqual([c.hareketIdler, await y.giden(), await kalem(c.kalemId).then((k) => [k.tasima, k.cikti])], [[], 0, ['biz', false]]);
    const [satir] = await y.satirlar();
    assert.deepEqual([satir?.neden?.startsWith('Araca verilmesi bekleniyor. Beklenen: sevkiyat.'), satir?.eylemler.some((e) => e.anahtar === 'sevk-et')], [true, true]);
    red(await gonder({ kalemId: c.kalemId, eylem: 'plana-birak' }), 409, /zaten araç bekliyor/);
    tamam(await istek('yonetici', 'POST', `/sevkiyat/kalemler/${String(c.kalemId)}/tasima`, { tasima: 'firma' }));
    assert.equal((await bilgi({ kalemId: c.kalemId })).secen?.yer, 'sevkiyat');
    tamam(await gonder({ kalemId: c.kalemId, eylem: 'plana-birak' }));
    const b = await bilgi({ kalemId: c.kalemId });
    assert.deepEqual([b.tasima, b.secen?.yer, b.secen?.kisiAd], ['biz', 'depo', 'Deneme depo']);
  });

  test('16 emirsiz fason: plana bırakılmış gidiş "Bizim araç" ile gider, dönüşü beklenir', async () => {
    const m = await stokluKart('mamul', 6);
    const { firmaId } = await fasonFirmaKur(false);
    const e = tamam(await istek<EmirsizFasonCevabi>('yonetici', 'POST', '/stok/emirsiz-fason', { malzemeId: m.no, partiId: m.partiId, konumId: m.konumId, firmaId, miktar: '6', islem: 'ORN kaplama', tasima: 'biz' }));
    const satirlar = (await isler()).filter((s) => s.malzeme?.includes(m.ad) && s.eylemler.some((x) => x.anahtar === 'sevk-et'));
    assert.deepEqual(satirlar.map((s) => [s.anahtar, Number(s.miktar), s.neden]), [[`sevk:${String(e.kalemId)}`, 6, 'Araca verilemiyor: firmanın haritada yeri yok. Beklenen: sevkiyat.']]);
    tamam(await gonder({ kalemId: e.kalemId, adet: 6 }));
    assert.deepEqual([await elde(m.no), await say("SELECT COALESCE(sum(b.miktar), 0) AS n FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.firma_id = $2", [m.no, firmaId])], [0, 6]);
  });

  test('G5 taşımayı değiştir: onaysız araçtaki iş iptal olur, onaylıda reddedilir', async () => {
    const y = await fasonYuku(5);
    const k = await birak(y.birak, 'biz');
    const gun = yeniGun();
    const is = await plana(k, gun);
    const degistir = () => istek<Hata>('yonetici', 'POST', `/sevkiyat/kalemler/${String(k)}/tasima`, { tasima: 'firma' });
    await onayla(gun);
    red(await degistir(), 409, /onayını kaldırın/);
    tamam(await planKomutu(gun, 'onayi-kaldir'));
    tamam(await degistir());
    assert.deepEqual([await isi(is).then((x) => x.iptal), await duraklar(gun), await kalem(k).then((x) => [x.is, x.tasima])], [true, [], [null, 'firma']]);
  });

  test('25 D6: fason siparişinin "Biz alacağız" ya da "Tedarikçi getirir" seçimi gidişi yazmaz; dönüş taşır, sipariş iptalinde gidiş kalkar, yöntem değişince gidiş değişmez', async () => {
    for (const donus of ['biz', 'firma'] as const) {
      const y = await fasonYuku(5);
      const { talepId, siparisSatirId } = await adimaSiparis(y.firmaId, y.isEmriId!);
      const yansit = (tasima: 'biz' | 'firma', iptal = false) => o().vt.tx((db) => alimYansit(db, {
        talepId, talepNo: 'ORN-T-5416', kisiId: yoneticiId, alimlar: iptal ? [] : [{ firmaId: y.firmaId, istenenTarih: null, tasima, siparisSatiriId: siparisSatirId, uretimEmriId: y.emirId!, isEmriId: y.isEmriId!, malzemeNo: urunNo, adet: '5' }],
      }));
      const oku = () => o().sahip.sorgu<{ kaynak: string; tasima: string | null }>(
        'SELECT kaynak, tasima FROM sevkiyat_bekleyen WHERE (is_emri_id = $1 OR talep_id = $2) AND kaldirildi IS NULL ORDER BY yon DESC, id', [y.isEmriId, talepId]);
      await yansit(donus);
      assert.deepEqual((await oku()).map((x) => x.tasima), [null, donus], JSON.stringify(await oku()));
      const [satir, ...gerisi] = (await y.satirlar()).filter((x) => x.eylemler.some((e) => e.anahtar === 'fasona-gonder'));
      assert.deepEqual([gerisi.length, satir?.miktar], [0, '5']);
      await yansit(donus === 'biz' ? 'firma' : 'biz');
      assert.equal((await oku())[0]?.tasima, null);
      await yansit(donus, true);
      assert.deepEqual(await oku(), [], 'iptal edilen siparişin açtığı gidiş kalkar');
    }
  });

  test('30 rastgele sıra: bırak, plana al, onayla, onayı kaldır, taşıma değiştir, gönder, araçla gönder, geri al; parça ne kaybolur ne çoğalır, tek Gönder satırındadır, boş iş kalmaz', async () => {
    let tohum = 5416, araclaGiden = 0;
    const zar = (n: number): number => { tohum = (tohum * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor(tohum / 65_536) % n; };
    for (const kur of [fasonYuku, urunYuku]) {
      const y = await kur(8);
      const kendi = await yeniArac();
      const yolda = () => (y.isEmriId === null ? bakiye('k.tur', 'yolda', y.emirId!) : Promise.resolve(0));
      const kalemler = () => o().sahip.sorgu<{ id: number; is: number | null; cikti: boolean; gun: string | null; birakildi: boolean }>(
        `SELECT b.id, b.is_id AS "is", b.depo_zamani IS NOT NULL AS cikti, i.tarih::text AS gun, b.serbest_zamani IS NOT NULL AS birakildi
           FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id WHERE b.uretim_emri_id = $1 AND b.yon = 'gidis' AND b.kaldirildi IS NULL ORDER BY b.id`, [y.emirId]);
      const iz: string[] = [];
      for (let adim = 0; adim < 45; adim += 1) {
        const l = await kalemler();
        const k = l[zar(Math.max(l.length, 1))];
        const tasima = zar(2) === 0 ? 'biz' as const : 'firma' as const;
        const acik = (await y.satirlar()).find((s) => s.eylemler.some((e) => e.anahtar === 'fasona-gonder' || e.anahtar === 'sevkiyata-birak'));
        const eylem = zar(10);
        let c: Cevap = { durum: 0, govde: null };
        if (eylem <= 1 && acik !== undefined) c = await gonder({ birak: acik.birak!, tasima, ...(eylem === 0 ? { eylem: 'plana-birak', tasima: 'biz' } : { adet: 1 + zar(Number(acik.miktar)) }) });
        else if (k === undefined) continue;
        else if (eylem === 2) c = await istek('yonetici', 'POST', '/sevkiyat/tum-isler/plana-al', { anahtarlar: [`kalem:${String(k.id)}`], tarih: bugun() });
        else if (eylem === 3 && k.is !== null) c = await istek('yonetici', 'POST', `/sevkiyat/planlar/${bugun()}/araca-ver`, { anahtarlar: [], isIdleri: [k.is], aracId: kendi, amac: 'sure', surum: (await planOku(bugun())).surum });
        else if (eylem === 4) {
          await o().sahip.sorgu('UPDATE sevkiyat_plan_araci SET sofor_kisi_id = $1 WHERE arac_id = $2 AND onaylandi IS NULL', [sofor, kendi]);
          c = await planKomutu(bugun(), zar(2) === 0 ? 'onayla' : 'onayi-kaldir', kendi);
        } else if (eylem === 5) c = await istek('yonetici', 'POST', `/sevkiyat/kalemler/${String(k.id)}/tasima`, { tasima });
        else if (eylem === 6 || (eylem === 9 && k.cikti)) c = await geriAl(k.id);
        else if (eylem === 8) c = await istek('yonetici', 'POST', '/stok/depo-gonderim/aracla', {
          tarih: bugun(), aracId: kendi, soforKisiId: sofor, cikisSaati: null, surum: (await planOku(bugun())).surum, yeniSefer: false,
          satirlar: [acik !== undefined && zar(2) === 0 ? { birak: acik.birak, gorulenIsId: null, adet: 1 + zar(Number(acik.miktar)) } : { kalemId: k.id, gorulenIsId: k.is, adet: 1 + zar(4) }],
        });
        else c = await gonder({ kalemId: k.id, gorulenIsId: k.is, tasima, adet: 1 + zar(4) });
        iz.push(`${String(eylem)}/${tasima}/${String(k?.id)}:${String(c.durum)}`);
        const not = `${iz.slice(-6).join(' ')} ${JSON.stringify(c.govde)}`;
        assert.ok(c.durum < 500, not);
        const depoda = await y.depoda();
        assert.equal(depoda + await y.giden() + await yolda(), 8, not);
        const satirlar = await y.satirlar();
        assert.deepEqual(satirlar.filter((s) => s.eylemler.length === 0 && (s.neden ?? '') === '').map((s) => s.anahtar), [], `düğmesiz satır nedenini yazar: ${not}`);
        const gidecek = satirlar.filter((s) => s.eylemler.some((e) => ['sevk-et', 'fasona-gonder', 'sevkiyata-birak'].includes(e.anahtar)));
        assert.equal(gidecek.reduce((t, s) => t + Number(s.miktar), 0), depoda, `${not} ${JSON.stringify(gidecek.map((s) => [s.anahtar, s.miktar]))}`);
        assert.equal(await bosIs(), 0, not);
      }
      assert.ok(iz.filter((x) => x.endsWith(':200')).length >= 10, iz.join(' '));
      araclaGiden += iz.filter((x) => /^8\/.*:200$/.test(x)).length;
    }
    assert.ok(araclaGiden >= 3, `araçla gönderim ${String(araclaGiden)} kez oldu`);
  });

  test('5421: iki geri alınmış partiden, dönmeyen adet ikisine yetmeyince yeni olan kapanır, eskisi depoda gönderilmeyi bekler', async () => {
    const y = await fasonYuku(4);
    const sip = await adimaSiparis(y.firmaId, y.isEmriId!);
    const gidis = async (adet: number) => tamam(await gonder({ birak: y.birak, tasima: 'firma', adet })).kalemId;
    const eski = await gidis(4);
    tamam(await geriAl(eski));
    await y.ekle!(3);
    const yeni = await gidis(3);
    tamam(await geriAl(yeni));
    await y.ekle!(3);
    await gidis(3);
    const k = await fasonKabulu(sip.siparisSatirId, urunNo, 6, y.isEmriId!);
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.deepEqual(await o().sahip.sorgu('SELECT id, kaldirildi IS NULL AS acik FROM sevkiyat_bekleyen WHERE id = ANY($1::int[]) ORDER BY id', [[eski, yeni]]), [{ id: eski, acik: true }, { id: yeni, acik: false }]);
  });
});
