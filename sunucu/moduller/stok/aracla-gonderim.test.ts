import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { AracSecimiCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { AraclaGonderimCevabi, AraclaGonderimGovdesi, AraclaGonderimReddi } from '#paylasilan/sozlesme/stok.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { araciHazirla, araclaKilitle, haritaKaynagi, type AraclaIstegi } from '../sevkiyat/disari.ts';
import { araclaGonder } from './servis.ts';
import type { Cevap } from './fason-iki-adim-ortak.test.ts';
import { depoGonderimOrtami, type Hata, type Yuk } from './depo-gonderim-ortak.test.ts';

type Istek = Omit<AraclaGonderimGovdesi, 'surum' | 'cikisSaati' | 'yeniSefer'> & Partial<Pick<AraclaGonderimGovdesi, 'surum' | 'cikisSaati' | 'yeniSefer'>>;
type Ret = Hata & { ayrinti?: AraclaGonderimReddi };

// 5416 D2a: depo aracı, şoförü ve onayı aynı pencereden verir. Onay ve bütün çıkışlar tek işlemdedir. Veriler uydurmadır.
describe('depodan araçla gönderim (gerçek PostgreSQL)', () => {
  const {
    o, istek, yeniSayi, terminal, TURLER, fasonYuku, urunYuku, kalemYuku, tek, say, tamam, red, bugun, yeniGun, rol, kalem, isi, gonder, geriAl, birak, bosIs, planOku, plana, planKomutu, yeniArac, onayla, duraklar, degerler,
  } = depoGonderimOrtami();
  let arac2 = 0;
  before(async () => {
    ({ arac2 } = degerler());
    await rol('aracci', ['sayfa.stok', 'stok.oku', 'stok.cikis', 'stok.transfer', 'sevkiyat.plan-yaz', 'sevkiyat.onayla']);
  });
  const yeniSofor = () => tek('INSERT INTO kisi (ad) VALUES ($1) RETURNING id', [`Deneme Şoför ${String(yeniSayi())}`]);
  const aracla = async (g: Istek, ad = 'aracci') => istek<AraclaGonderimCevabi & Ret>(ad, 'POST', '/stok/depo-gonderim/aracla', {
    cikisSaati: null, yeniSefer: false, ...g, surum: g.surum === undefined ? (await planOku(g.tarih)).surum : g.surum,
  });
  const secim = async (gun: string, aracId: number) => {
    const c = tamam(await istek<AracSecimiCevabi>('aracci', 'GET', `/sevkiyat/planlar/${gun}/arac-secimi`));
    return { ...c, arac: c.araclar.find((a) => a.id === aracId)! };
  };
  const yeniSatir = (y: Yuk, adet: number) => ({ birak: y.birak, gorulenIsId: null, adet });
  // Stoktan giden sipariş kalemi Depo işleri'ne Sevkiyat işleri'nden bırakılınca düşer.
  const ilkSatir = async (y: Yuk, adet: number) => (y.emirId === null ? { kalemId: await birak(y.birak, 'biz'), gorulenIsId: null, adet } : yeniSatir(y, adet));
  const isSatiri = (id: number) => o().sahip.tek<{ onaylayan: number | null }>('SELECT durum, durum_zamani::text AS dz, surum, onaylayan_kisi_id AS onaylayan, tetiklendi::text AS tetik, firma_id AS firma FROM sevkiyat_isi i LEFT JOIN LATERAL (SELECT firma_id FROM sevkiyat_bekleyen b WHERE b.is_id = i.id LIMIT 1) b ON true WHERE i.id = $1', [id]);
  const onay = (gun: string, aracId: number) => o().sahip.tek<{ an: string | null; kisi: number | null; sofor: number | null }>(
    'SELECT a.onaylandi::text AS an, a.onaylayan_kisi_id AS kisi, a.sofor_kisi_id AS sofor FROM sevkiyat_plan_araci a JOIN sevkiyat_plani p ON p.id = a.plan_id WHERE p.tarih = $1 AND a.arac_id = $2 ORDER BY a.sefer_no DESC LIMIT 1', [gun, aracId]);
  // Ret denetimi: plan, onay, iş, kalem ve stok birebir aynı kalmalıdır.
  const tamIz = async () => Object.fromEntries(await Promise.all(Object.entries({
    hareket: 'SELECT count(*) AS n FROM stok_hareketi', bakiye: 'SELECT parti_id, konum_id, kalite_durumu, miktar::text FROM stok_bakiye ORDER BY 1, 2, 3', kalem: 'SELECT * FROM sevkiyat_bekleyen ORDER BY id',
    is: 'SELECT * FROM sevkiyat_isi ORDER BY id', plan: 'SELECT * FROM sevkiyat_plani ORDER BY id', arac: 'SELECT * FROM sevkiyat_plan_araci ORDER BY plan_id, arac_id, sefer_no', durak: 'SELECT * FROM sevkiyat_plan_duragi ORDER BY plan_id, arac_id, sefer_no, sira',
  }).map(async ([ad, sql]) => [ad, await o().sahip.sorgu(sql)])));
  const retler = (c: Cevap<Ret>): number[] => (c.govde.ayrinti?.satirlar ?? []).map((s) => s.sira);
  const yolaCikti = async (gun: string, aracId: number) => tamam(await istek('yonetici', 'POST', `/sevkiyat/planlar/${gun}/araclar/${String(aracId)}/yola-cikti`, { surum: (await planOku(gun)).surum }));
  const sonucYaz = async (isId: number, gun: string) => tamam(await istek('yonetici', 'POST', `/sevkiyat/isler/${String(isId)}/durum`, { durum: 'tamamlandi', tarih: gun, not: null }));

  for (const [ad, kur] of TURLER) {
    test(`15, 37 (${ad}): boş araç şoförüyle onaylanıp yük çıkar; ikinci gönderim onayı kaldırmadan yeniler, ilk onayın anı ve kişisi ile birinci iş aynı kalır`, async () => {
      const [y, z] = [await kur(5), await kur(3)];
      const [gun, kendi, sofor] = [yeniGun(), await yeniArac(), await yeniSofor()];
      const bir = tamam(await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [await ilkSatir(y, 5)] }));
      const k = await kalem(bir.kalemIdler[0]!);
      assert.deepEqual([k.cikti, k.tasima, k.arac, await isi(k.is!), await duraklar(gun, kendi), await y.giden(), await y.depoda()], [true, 'biz', null, { durum: 'yolda', iptal: false }, [k.is], 5, 0]);
      const [onceIs, onceOnay, onceSurum] = [await isSatiri(k.is!), await onay(gun, kendi), (await planOku(gun)).surum!];
      assert.equal(onceOnay?.sofor, sofor);
      assert.notEqual(onceOnay?.an, null);
      const iki = tamam(await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [await ilkSatir(z, 3)] }, 'yonetici'));
      const l = await kalem(iki.kalemIdler[0]!);
      assert.deepEqual([await isSatiri(k.is!), await onay(gun, kendi), (await duraklar(gun, kendi)).sort((a, b) => a - b), await z.giden()], [onceIs, onceOnay, [k.is!, l.is!].sort((a, b) => a - b), 3]);
      assert.ok((await planOku(gun)).surum! > onceSurum);
      assert.deepEqual([(await isi(l.is!)).durum, (await isSatiri(l.is!))?.onaylayan === onceIs?.onaylayan], ['yolda', false], 'eklenen işi yenileyen onaylar');
      red(await planKomutu(gun, 'onayi-kaldir', kendi), 422, /önce depo çıkışını geri alın/);
      assert.equal(await bosIs(), 0);
    });

    test(`46, 47 (${ad}): 7'nin 4'ü araçla gider, kalan 3 yeniden gönderilir; çıkışı geri alınan yük onaylı araçta bekler ve aynı onayla yeniden çıkar`, async () => {
      const y = await kur(7);
      const [gun, kendi, sofor] = [yeniGun(), await yeniArac(), await yeniSofor()];
      const [k] = tamam(await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [await ilkSatir(y, 4)] })).kalemIdler;
      assert.deepEqual([await y.giden(), await y.depoda(), await say('SELECT count(*) AS n FROM sevkiyat_fazla_onayi')], [4, 3, 0], 'fazla yalnız giden adetle hesaplanır');
      const is = (await kalem(k!)).is!;
      const [gidecek, ...fazlasi] = y.emirId === null ? [null] : (await y.satirlar()).filter((s) => s.eylemler.some((e) => e.anahtar !== 'kabul-et'));
      assert.deepEqual([gidecek === null ? 3 : Number(gidecek?.miktar), fazlasi], [3, []]);
      const kalanKalem = gidecek === null ? await tek('SELECT id FROM sevkiyat_bekleyen WHERE firma_id = $1 AND depo_zamani IS NULL AND kaldirildi IS NULL', [y.firmaId]) : Number(gidecek?.anahtar.split(':')[1]);
      const kalan = { ...(gidecek?.birak ? { birak: gidecek.birak } : { kalemId: kalanKalem }), gorulenIsId: null, adet: 3 };
      tamam(await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [kalan] }));
      assert.deepEqual([await y.giden(), await y.depoda(), (await duraklar(gun, kendi)).length], [7, 0, 2]);
      const ilk = await onay(gun, kendi);
      tamam(await geriAl(k!));
      assert.deepEqual([(await kalem(k!)).is, (await isi(is)).durum, await y.depoda()], [is, 'yolda', 4]);
      tamam(await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [{ kalemId: k!, gorulenIsId: is, adet: 4 }] }));
      assert.deepEqual([await y.giden(), await y.depoda(), await onay(gun, kendi)], [7, 0, ilk]);
      assert.equal(await bosIs(), 0);
    });
  }

  test('16, 40 onaydan önce araçtaki öteki işler okunur ve birlikte onaylanır; hazır olmayan ürün işaretlidir, onayı durdurur ve hiçbir şey yazılmaz; hazır olmayan fason durdurmaz', async () => {
    const [y, u, f] = [await fasonYuku(5), await urunYuku(2), await fasonYuku(3)];
    const [gun, kendi, sofor] = [yeniGun(), await yeniArac(), await yeniSofor()];
    const [ku, kf] = [await birak(u.birak, 'biz'), await birak(f.birak, 'biz')];
    const [iu, jf] = [await plana(ku, gun, kendi), await plana(kf, gun, kendi)];
    const adet = (await kalem(ku)).adet;
    // Onayı yalnız kimsenin bırakmadığı eski ürün kaydı durdurur (sorgular.islerinUrunSatirlari); fason kaydı otomatik açılmış olsa da durdurmaz.
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET adet = NULL, son_yazan_yer = 'otomatik' WHERE id = $1", [ku]);
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET son_yazan_yer = 'otomatik' WHERE id = $1", [kf]);
    assert.equal((await terminal(f.emirId!, 'sayim', { tur: 'saglam', adet: -3 })).durum, 200);
    const s = await secim(gun, kendi);
    assert.deepEqual([s.engel, s.arac.durum, s.arac.engel, s.arac.soforKisiId, s.arac.yukler.map((x) => [x.isId, x.hazir, x.onayiDurdurur, x.cikti]).sort()], [null, 'taslak', null, null, [[iu, false, true, false], [jf, false, false, false]].sort()]);
    const once = await tamIz();
    const c = await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [yeniSatir(y, 5)] });
    red(c, 409, /./);
    assert.deepEqual([c.govde.ayrinti?.satirlar, c.govde.ayrinti?.arac === c.govde.mesaj], [[], true]);
    assert.deepEqual(await tamIz(), once);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = $2 WHERE id = $1', [ku, adet]);
    tamam(await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [yeniSatir(y, 5)] }));
    assert.deepEqual([(await isi(iu)).durum, (await isi(jf)).durum, (await kalem(ku)).cikti, await y.giden()], ['yolda', 'yolda', false, 5]);
    const sonra = await secim(gun, kendi);
    assert.deepEqual([sonra.arac.durum, sonra.arac.soforKisiId, sonra.arac.yukler.length, sonra.arac.yukler.filter((x) => x.cikti).length], ['onayli', sofor, 3, 1]);
  });

  test('38 onay verilemezse taslak ve onaylı araçta hiçbir şey yazılmaz: çakışan şoför, olmayan şoför, kapasite dışı saat, eski sürüm, geçmiş gün, harita paketi yok', async () => {
    const [mesgul, sofor] = [await yeniSofor(), await yeniSofor()];
    for (const onayli of [false, true]) {
      const [gun, kendi, oteki] = [yeniGun(), await yeniArac(), await yeniArac()];
      const [a, b, y] = [await urunYuku(2), await urunYuku(2), await fasonYuku(5)];
      tamam(await aracla({ tarih: gun, aracId: oteki, soforKisiId: mesgul, satirlar: [yeniSatir(a, 2)] }));
      if (onayli) tamam(await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [yeniSatir(b, 2)] }));
      else await plana(await birak(b.birak, 'biz'), gun, kendi);
      const once = await tamIz();
      const g = { tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [yeniSatir(y, 5)] };
      for (const ek of [{ soforKisiId: mesgul }, { soforKisiId: 999_999 }, { cikisSaati: '23:55' }]) {
        const c = await aracla({ ...g, ...ek });
        assert.deepEqual([c.durum, c.govde.ayrinti?.satirlar, typeof c.govde.ayrinti?.arac], [409, [], 'string'], JSON.stringify([onayli, ek, c.govde]));
      }
      red(await aracla({ ...g, surum: (await planOku(gun)).surum! - 1 }), 409, /değiştirildi/);
      red(await aracla({ ...g, tarih: tesisGunu(Date.now() - 86_400_000), surum: null }), 422, /Geçmiş günün/); // saat-serbest: plan günü bugüne göre denetlenir
      const surum = (await planOku(gun)).surum;
      await assert.rejects(o().vt.tx((db) => araclaGonder(db, { kisiId: degerler().yoneticiId, yetkili: () => true }, { ...g, cikisSaati: null, yeniSefer: false, surum, fazlaOnayi: undefined } as Parameters<typeof araclaGonder>[2], undefined, () => Promise.resolve(null))), /Harita paketi yüklü değil/);
      assert.deepEqual(await tamIz(), once, onayli ? 'onaylı araç' : 'taslak araç');
      tamam(await aracla(g));
    }
  });

  test("38 İdari İşler'de serviste olan araç nedeniyle görünür, onaylanmaz", async () => {
    const [gun, kendi, sofor, y] = [yeniGun(), await yeniArac(), await yeniSofor(), await fasonYuku(3)];
    const idari = await tek("INSERT INTO idari_isler_arac (plaka, tur, sahiplik, olusturan_kisi_id, durum) VALUES ('00 ORN 98', 'kamyonet', 'sirket', $1, 'serviste') RETURNING id", [degerler().yoneticiId]);
    await o().sahip.sorgu('UPDATE sevkiyat_araci SET idari_arac_id = $2 WHERE id = $1', [kendi, idari]);
    assert.match((await secim(gun, kendi)).arac.engel ?? '', /serviste/);
    const once = await tamIz(), c = await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [yeniSatir(y, 3)] });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.ayrinti?.arac ?? '', /serviste/);
    assert.deepEqual(await tamIz(), once);
  });

  test('17, 39 üç satırdan ikisi gönderilemiyor: hiçbiri yazılmaz, ikisi de nedeniyle döner; onlar çıkarılınca kalan gider', async () => {
    const [y, hatasiz, z] = [await fasonYuku(5), await urunYuku(4), await fasonYuku(3)];
    await o().sahip.sorgu('UPDATE sevkiyat_noktasi SET aktif = false WHERE id = $1', [z.noktaId]);
    const [gun, kendi, sofor] = [yeniGun(), await yeniArac(), await yeniSofor()];
    const g = { tarih: gun, aracId: kendi, soforKisiId: sofor };
    const once = await tamIz();
    const c = await aracla({ ...g, satirlar: [yeniSatir(y, 9), yeniSatir(hatasiz, 4), yeniSatir(z, 3)] });
    red(c, 409, /2 satır gönderilemiyor; hiçbiri yazılmadı/);
    assert.deepEqual([retler(c), c.govde.ayrinti?.arac], [[0, 2], null]);
    assert.match(c.govde.ayrinti!.satirlar[1]!.neden, /haritada yeri yok/);
    assert.deepEqual(await tamIz(), once);
    tamam(await aracla({ ...g, satirlar: [yeniSatir(hatasiz, 4)] }));
    assert.equal(await hatasiz.giden(), 4);
    tamam(await gonder({ birak: z.birak, adet: 3 }));
    assert.equal(await z.giden(), 3, 'haritada yeri olmayan plansız gider');
  });

  test('20 üç tür yük tek seferde aynı araçla çıkar; başka onaysız araçtaki ve havuzdaki kalem de o araca geçer, "Firma alır" bizim araca döner', async () => {
    const [f, u, s, h] = [await fasonYuku(5), await urunYuku(4), await kalemYuku(3), await urunYuku(2)];
    const [gun, kendi, eski, sofor] = [yeniGun(), await yeniArac(), await yeniArac(), await yeniSofor()];
    const [ku, kh, ks] = [await birak(u.birak, 'biz'), await birak(h.birak, 'biz'), await birak(s.birak, 'firma')];
    const [iu, ih] = [await plana(ku, gun, eski), await plana(kh, gun, null)];
    const c = tamam(await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [
      yeniSatir(f, 5), { kalemId: ku, gorulenIsId: iu, adet: 4 }, { kalemId: ks, gorulenIsId: null, adet: 3 }, { kalemId: kh, gorulenIsId: ih, adet: 2 },
    ] }));
    assert.equal(c.kalemIdler.length, 4);
    assert.deepEqual([await f.giden(), await u.giden(), await s.giden(), await h.giden(), (await kalem(ks)).tasima], [5, 4, 3, 2, 'biz']);
    assert.deepEqual([(await duraklar(gun, kendi)).length, await duraklar(gun, eski), (await kalem(ku)).is, (await kalem(kh)).is, await bosIs()], [4, [], iu, ih, 0]);
  });

  test('başka onaylı araçtaki, elle açılmış ve pencere açıkken işi değişmiş kalem reddedilir; şoför değişince onay yenilenmez', async () => {
    const [y, z] = [await fasonYuku(5), await urunYuku(2)];
    const [gun, kendi, oteki, sofor] = [yeniGun(), await yeniArac(), await yeniArac(), await yeniSofor()];
    const k = await birak(y.birak, 'biz');
    const is = await plana(k, gun, oteki);
    await onayla(gun, oteki);
    const once = await tamIz();
    const c = await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [{ kalemId: k, gorulenIsId: is, adet: 5 }, yeniSatir(z, 2)] });
    assert.deepEqual([c.durum, retler(c)], [409, [0]]);
    assert.match(c.govde.ayrinti!.satirlar[0]!.neden, /onaylı araçta \(Deneme Araç X\d+\)/);
    assert.match((await aracla({ tarih: gun, aracId: oteki, soforKisiId: sofor, satirlar: [{ kalemId: k, gorulenIsId: null, adet: 5 }] })).govde.ayrinti!.satirlar[0]!.neden, /değişti/);
    const elle = await tek("INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, adet, istenen_tarih, elle_turu, aciklama, tasima, serbest_zamani) VALUES ('elle', 'gidis', $1, 1, current_date, 'kalibrasyon', 'ORN elle', 'biz', now()) RETURNING id", [y.firmaId]);
    assert.deepEqual(retler(await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [{ kalemId: elle, gorulenIsId: null, adet: 1 }] })), [0]);
    await o().sahip.sorgu('DELETE FROM sevkiyat_bekleyen WHERE id = $1', [elle]);
    assert.deepEqual(await tamIz(), once);
    // Onayla depoya düşmüş elle iş de bu pencereden gitmez: çıkışı Depo sevk listesindedir.
    const elleOnayli = await tek("INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, adet, istenen_tarih, elle_turu, aciklama, tasima, serbest_zamani) VALUES ('elle', 'gidis', $1, 1, current_date, 'kalibrasyon', 'ORN elle', 'biz', now()) RETURNING id", [z.firmaId]);
    const [elleGun, elleArac] = [yeniGun(), await yeniArac()], elleIs = await plana(elleOnayli, elleGun, elleArac);
    await onayla(elleGun, elleArac);
    const elleOnce = await tamIz();
    const elleRet = await aracla({ tarih: elleGun, aracId: elleArac, soforKisiId: sofor, satirlar: [{ kalemId: elleOnayli, gorulenIsId: elleIs, adet: 1 }] });
    assert.match(elleRet.govde.ayrinti?.satirlar[0]?.neden ?? '', /Elle açılan iş/, JSON.stringify(elleRet.govde));
    assert.deepEqual(await tamIz(), elleOnce);
    const ilk = await onay(gun, oteki);
    tamam(await aracla({ tarih: gun, aracId: oteki, soforKisiId: sofor, satirlar: [{ kalemId: k, gorulenIsId: is, adet: 5 }] }));
    assert.deepEqual([await onay(gun, oteki), await y.giden()], [{ ...ilk, sofor }, 5]);
  });

  test('41 yoldaki araca yük eklenmez, plansız gönderim açıktır; işlerin sonucu yazılınca yeni seferle gider', async () => {
    const [a, y, z] = [await urunYuku(2), await fasonYuku(5), await fasonYuku(4)];
    const [gun, kendi, sofor] = [bugun(), await yeniArac(), await yeniSofor()];
    const g = { tarih: gun, aracId: kendi, soforKisiId: sofor };
    const [k] = tamam(await aracla({ ...g, cikisSaati: '08:00', satirlar: [yeniSatir(a, 2)] })).kalemIdler;
    await yolaCikti(gun, kendi);
    const yolda = (await secim(gun, kendi)).arac;
    assert.deepEqual([yolda.durum, yolda.yeniSefer], ['yolda', false]);
    assert.match(yolda.engel ?? '', /yola çıkmış/);
    const once = await tamIz();
    for (const yeniSefer of [false, true]) {
      const c = await aracla({ ...g, yeniSefer, satirlar: [yeniSatir(y, 5)] });
      assert.deepEqual([c.durum, c.govde.ayrinti?.satirlar, typeof c.govde.ayrinti?.arac], [409, [], 'string'], JSON.stringify(c.govde));
      if (!yeniSefer) assert.match(c.govde.ayrinti?.arac ?? '', /yola çıkmış/);
    }
    assert.deepEqual(await tamIz(), once);
    tamam(await gonder({ birak: z.birak, adet: 4 }));
    assert.equal(await z.giden(), 4);
    await sonucYaz((await kalem(k!)).is!, gun);
    const dondu = (await secim(gun, kendi)).arac;
    assert.deepEqual([dondu.durum, dondu.engel, dondu.yeniSefer, dondu.yukler], ['dondu', null, true, []]);
    // Saat yazılmadıysa yeni seferin önerilen çıkışı onaydan sonra da kalır; an dışarıdan verilir, işlem geri alınır.
    const ky = await birak(y.birak, 'biz'), iy = await plana(ky, gun, null);
    const yazan = { kisiId: degerler().yoneticiId, yetkili: () => true }, oneri: AraclaIstegi = { ...g, cikisSaati: null, surum: (await planOku(gun)).surum, yeniSefer: true, satirlar: [{ birak: null, kalemId: ky, gorulenIsId: iy, adet: 5 }] };
    let saat: string | null | undefined;
    await assert.rejects(o().vt.tx(async (db) => {
      const { isler } = await araclaKilitle(db, yazan, oneri), kilit = { plan: (await db.tek<Awaited<ReturnType<typeof araclaKilitle>>['plan']>('SELECT * FROM sevkiyat_plani WHERE tarih = $1', [gun]))!, isler };
      await araciHazirla(db, yazan, kilit, oneri, [iy], haritaKaynagi, { bugun: gun, simdi: 12 * 60 + 2 });
      saat = (await db.tek<{ saat: string | null }>('SELECT to_char(cikis_saati, \'HH24:MI\') AS saat FROM sevkiyat_plan_araci a JOIN sevkiyat_plani p ON p.id = a.plan_id WHERE p.tarih = $1 AND a.arac_id = $2 ORDER BY a.sefer_no DESC LIMIT 1', [gun, kendi]))?.saat;
      throw new Error('geri al');
    }), /geri al/);
    assert.equal(saat, '12:05');
    tamam(await aracla({ ...g, cikisSaati: '14:00', yeniSefer: true, satirlar: [{ kalemId: ky, gorulenIsId: iy, adet: 5 }] }));
    assert.deepEqual([await y.giden(), await say('SELECT count(*) AS n FROM sevkiyat_plan_araci a JOIN sevkiyat_plani p ON p.id = a.plan_id WHERE p.tarih = $1 AND a.arac_id = $2 AND a.onaylandi IS NOT NULL', [gun, kendi])], [5, 2]);
  });

  test('41 teslim edilemeyip geri gelen yük aynı araçla yeni seferde gider; haritadaki yeri pasifken nedeni satırında yazar', async () => {
    const y = await urunYuku(5), [gun, kendi, sofor] = [bugun(), await yeniArac(), await yeniSofor()], g = { tarih: gun, aracId: kendi, soforKisiId: sofor };
    const k = tamam(await aracla({ ...g, satirlar: [yeniSatir(y, 5)] })).kalemIdler[0]!, is = (await kalem(k)).is!;
    await yolaCikti(gun, kendi);
    tamam(await istek('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/durum`, { durum: 'yapilamadi', tarih: gun, not: 'Kapalıydı' }));
    tamam(await geriAl(k));
    const yeniden = { ...g, cikisSaati: '14:00', yeniSefer: true, satirlar: [{ kalemId: k, gorulenIsId: is, adet: 5 }] };
    await o().sahip.sorgu('UPDATE sevkiyat_noktasi SET aktif = false WHERE id = $1', [y.noktaId]);
    const once = await tamIz(), c = await aracla(yeniden);
    assert.deepEqual([c.durum, c.govde.ayrinti], [409, { satirlar: [{ sira: 0, neden: 'İşin haritadaki yeri pasif; araçla gönderilemez.' }], arac: null }], JSON.stringify(c.govde));
    assert.deepEqual(await tamIz(), once);
    await o().sahip.sorgu('UPDATE sevkiyat_noktasi SET aktif = true WHERE id = $1', [y.noktaId]);
    // Dönen iş, seçilmeden başka yükün aracına girmez ve onunla onaylanmaz.
    const z = await fasonYuku(4), baska = await yeniArac();
    const giden = tamam(await aracla({ tarih: gun, aracId: baska, soforKisiId: await yeniSofor(), satirlar: [yeniSatir(z, 4)] })).kalemIdler[0]!;
    assert.deepEqual([await duraklar(gun, baska), await isi(is)], [[(await kalem(giden)).is], { durum: 'havuzda', iptal: false }]);
    tamam(await aracla(yeniden));
    assert.deepEqual([await y.giden(), await y.depoda(), await bosIs()], [5, 0, 0]);
  });

  test('18, 42 yetki: çıkış, plan yazma ve onaylama birlikte gerekir; iş açma yetkisi gerekmez; eksik yetkili plansız gönderir', async () => {
    const y = await fasonYuku(5);
    const [gun, sofor] = [yeniGun(), await yeniSofor()];
    const temel = ['sayfa.stok', 'stok.oku'];
    for (const [ad, islemler] of [['plansiz', ['stok.cikis', 'sevkiyat.onayla']], ['onaysiz', ['stok.cikis', 'stok.transfer', 'sevkiyat.plan-yaz']], ['cikissiz', ['sevkiyat.plan-yaz', 'sevkiyat.onayla']]] as const) await rol(ad, [...temel, ...islemler]);
    const once = await tamIz();
    const g = { tarih: gun, aracId: arac2, soforKisiId: sofor, satirlar: [yeniSatir(y, 5)] };
    for (const ad of ['plansiz', 'onaysiz', 'cikisci', 'cikissiz']) assert.equal((await aracla(g, ad)).durum, 403, ad);
    assert.equal((await istek('cikisci', 'GET', `/sevkiyat/planlar/${gun}/arac-secimi`)).durum, 403);
    assert.deepEqual(await tamIz(), once);
    tamam(await aracla(g, 'aracci'));
    const z = await fasonYuku(2);
    tamam(await gonder({ birak: z.birak, adet: 2 }, 'onaysiz'));
    assert.deepEqual([await y.giden(), await z.giden()], [5, 2]);
  });

  test('5415: teslim almayan kişi istasyondaki parçayı araçla gönderemez: satırı nedeniyle söylenir, hiçbir şey yazılmaz; öteki satır tek başına gider', async () => {
    await rol('teslimsiz', ['sayfa.stok', 'stok.oku', 'stok.cikis', 'sevkiyat.plan-yaz', 'sevkiyat.onayla']);
    const [y, u] = [await fasonYuku(5), await urunYuku(2)], [gun, kendi, sofor] = [yeniGun(), await yeniArac(), await yeniSofor()];
    const g = { tarih: gun, aracId: kendi, soforKisiId: sofor }, once = await tamIz();
    const c = await aracla({ ...g, satirlar: [yeniSatir(u, 2), yeniSatir(y, 5)] }, 'teslimsiz');
    assert.deepEqual([c.durum, c.govde.ayrinti], [409, { satirlar: [{ sira: 1, neden: 'Bu 5 parçayı önce depo teslim almalı.' }], arac: null }]);
    assert.deepEqual(await tamIz(), once);
    tamam(await aracla({ ...g, satirlar: [yeniSatir(u, 2)] }, 'teslimsiz'));
    assert.deepEqual([await u.giden(), await y.giden()], [2, 0]);
  });

  test('günün onayı bütün araçlara birlikte verilmişse pencere engeli yazar ve komut hiçbir şey yazmaz; bırakmanın uyarısı gönderene ulaşır', async () => {
    const [y, u, ana] = [await fasonYuku(5), await urunYuku(2), await urunYuku(2)], [gun, kendi, sofor] = [yeniGun(), await yeniArac(), await yeniSofor()];
    const g = { tarih: gun, aracId: kendi, soforKisiId: sofor };
    // Partinin ana emrinde de açık ürün kalemi var: iki kez sevk edilmesin diye uyarılır, gönderim durmaz.
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_kayit = true WHERE id = $1', [ana.emirId]);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [u.emirId, ana.emirId]);
    assert.match(tamam(await aracla({ ...g, satirlar: [yeniSatir(u, 2)] })).uyarilar?.join() ?? '', /çift sevke dikkat/);
    await o().sahip.sorgu('UPDATE sevkiyat_plani SET onaylandi = now() WHERE tarih = $1', [gun]);
    assert.match((await secim(gun, kendi)).engel ?? '', /bütün araçlara birlikte/);
    const once = await tamIz();
    assert.equal((await aracla({ ...g, satirlar: [yeniSatir(y, 5)] })).durum, 422);
    assert.deepEqual(await tamIz(), once);
  });

  test('50 yarının ve dünün onaysız aracındaki kalem bugün araçla gider; eski günün aracında durağı kalmaz', async () => {
    for (const kayma of [1, -1]) {
      const [y, oteki] = [await fasonYuku(5), await urunYuku(2)];
      const [eski, kendi, sofor] = [await yeniArac(), await yeniArac(), await yeniSofor()];
      const gun = yeniGun();
      const [k, d] = [await birak(y.birak, 'biz'), await birak(oteki.birak, 'biz')];
      const [is, kalan] = [await plana(k, gun, eski), await plana(d, gun, eski)];
      let eskiGun = gun;
      if (kayma === -1) {
        eskiGun = tesisGunu(Date.now() - 86_400_000); // saat-serbest: günü geçmiş taslak plan
        await o().sahip.sorgu(`WITH p AS (UPDATE sevkiyat_plani SET tarih = $2 WHERE tarih = $1), d AS (UPDATE sevkiyat_plan_duragi SET tarih = $2 WHERE tarih = $1)
          UPDATE sevkiyat_isi SET tarih = $2 WHERE id = ANY($3::int[])`, [gun, eskiGun, [is, kalan]]);
      }
      tamam(await aracla({ tarih: bugun(), aracId: kendi, soforKisiId: sofor, satirlar: [{ kalemId: k, gorulenIsId: is, adet: 5 }] }));
      assert.deepEqual([await y.giden(), (await kalem(k)).is, (await isi(is)).durum, await duraklar(bugun(), kendi)], [5, is, 'yolda', [is]]);
      assert.deepEqual((await o().sahip.sorgu<{ is: number }>('SELECT d.is_id AS "is" FROM sevkiyat_plan_duragi d JOIN sevkiyat_plani p ON p.id = d.plan_id WHERE p.tarih = $1 AND d.arac_id = $2 AND d.is_id IS NOT NULL', [eskiGun, eski])).map((x) => x.is), [kalan]);
    }
  });

  test('21 fazla sevk onayı bütün satırlar için bir kez sorulur; onaysız hiçbir şey yazılmaz', async () => {
    const y = await urunYuku(5);
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET miktar = 3 WHERE siparis_id IN (SELECT id FROM siparisler_siparis WHERE firma_id = $1)', [y.firmaId]);
    const z = await fasonYuku(2);
    const [gun, kendi, sofor] = [yeniGun(), await yeniArac(), await yeniSofor()];
    const g = { tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [yeniSatir(y, 5), yeniSatir(z, 2)] };
    const once = await tamIz();
    const c = await aracla(g) as unknown as Cevap<Hata & { kod: string; ayrinti: { fazlaSevk: { satirId: number; fazla: number }[] } }>;
    assert.deepEqual([c.govde.kod, c.govde.ayrinti.fazlaSevk.length], ['ONAY_GEREKLI', 1], JSON.stringify(c.govde));
    assert.deepEqual(await tamIz(), once);
    tamam(await aracla({ ...g, satirlar: [yeniSatir(y, 3), yeniSatir(z, 2)] }));
    assert.deepEqual([await y.giden(), await y.depoda(), await z.giden()], [3, 2, 2]);
  });

  test('51 aynı isteğin ikinci gelişi ikinci çıkışı yazmaz; aynı satır iki kez, boş ve yirmiden çok satır reddedilir', async () => {
    const y = await fasonYuku(5);
    const [gun, kendi, sofor] = [yeniGun(), await yeniArac(), await yeniSofor()];
    const g = { tarih: gun, aracId: kendi, soforKisiId: sofor };
    red(await aracla({ ...g, satirlar: [yeniSatir(y, 2), yeniSatir(y, 3)] }), 400, /iki kez/);
    red(await aracla({ ...g, satirlar: [] }), 400, /satır seçin/);
    red(await aracla({ ...g, satirlar: Array.from({ length: 21 }, (_, i) => ({ kalemId: i + 1, gorulenIsId: null, adet: 1 })) }), 400, /en çok 20/);
    const govde = { ...g, cikisSaati: null, yeniSefer: false, surum: (await planOku(gun)).surum, satirlar: [yeniSatir(y, 3)] };
    const ilk = tamam(await istek<AraclaGonderimCevabi>('aracci', 'POST', '/stok/depo-gonderim/aracla', govde));
    red(await istek<Hata>('aracci', 'POST', '/stok/depo-gonderim/aracla', govde), 409, /değiştirildi/);
    assert.deepEqual([await y.giden(), await y.depoda(), ilk.kalemIdler.length], [3, 2, 1]);
  });

  test('45 aynı anda: iki kişi aynı araca, araçla gönderim ile Sevkiyat onayı, onay kaldırma ve yola çıkma; kilitlenme ve yarım kayıt yok', async () => {
    const baskalari: ((h: { gun: string; kendi: number; sofor: number; z: Yuk; surum: number }) => Promise<Cevap>)[] = [
      ({ gun, kendi, sofor, z, surum }) => aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, surum, satirlar: [yeniSatir(z, 3)] }, 'yonetici'),
      ({ gun, kendi, surum }) => istek('yonetici', 'POST', `/sevkiyat/planlar/${gun}/araclar/${String(kendi)}/onayla`, { surum }),
      ({ gun, kendi, surum }) => istek('yonetici', 'POST', `/sevkiyat/planlar/${gun}/araclar/${String(kendi)}/onayi-kaldir`, { surum }),
      ({ gun, kendi, surum }) => istek('yonetici', 'POST', `/sevkiyat/planlar/${gun}/araclar/${String(kendi)}/yola-cikti`, { surum }),
    ];
    for (const [i, baska] of baskalari.entries()) {
      const [y, z, u] = [await fasonYuku(5), await fasonYuku(3), await urunYuku(2)];
      const [gun, kendi] = [bugun(), await yeniArac()];
      const kalemU = await birak(u.birak, 'biz'), isU = await plana(kalemU, gun, kendi);
      const sofor = await yeniSofor();
      await o().sahip.sorgu('UPDATE sevkiyat_plan_araci SET sofor_kisi_id = $1 WHERE arac_id = $2', [sofor, kendi]);
      if (i >= 2) tamam(await planKomutu(gun, 'onayla', kendi));
      // Depodan çıkmamış yükle araç zaten yola çıkmaz.
      if (i === 3) tamam(await gonder({ kalemId: kalemU, gorulenIsId: isU, adet: 2 }));
      const surum = (await planOku(gun)).surum!;
      let bekleyen: Promise<[Cevap, Cevap]> | undefined;
      await o().sahip.tx(async (db) => {
        // Yükü çıkmış işe araçla gönderim dokunmaz; orada ikisi plan kilidinde buluşur.
        const { pid } = (i === 3 ? await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM sevkiyat_plani WHERE tarih = $1 FOR UPDATE', [gun])
          : await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM sevkiyat_isi WHERE id = $1 FOR UPDATE', [isU]))!;
        bekleyen = Promise.all([aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, surum, satirlar: [yeniSatir(y, 5)] }), baska({ gun, kendi, sofor, z, surum })]);
        await kilitteBekleyenler(o().sahip, pid, 1);
      });
      const c = await bekleyen!, not = `${String(i)} ${JSON.stringify(c.map((x) => x.govde)).slice(0, 400)}`;
      assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409], not);
      assert.deepEqual([await y.giden(), await y.depoda()], c[0].durum === 200 ? [5, 0] : [0, 5], not);
      assert.equal(await bosIs(), 0);
      if (i === 0) {
        const [kalanYuk, adet] = c[0].durum === 200 ? [z, 3] : [y, 5];
        tamam(await aracla({ tarih: gun, aracId: kendi, soforKisiId: sofor, satirlar: [yeniSatir(kalanYuk, adet)] }));
        assert.deepEqual([await y.giden(), await z.giden()], [5, 3]);
      }
    }
  });
});
