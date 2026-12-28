import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { AcikSiparisSatirlariCevabi, MalKabulAyrintiCevabi, MalKabulCevabi, MalKabulGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { alimYansit } from '../sevkiyat/disari.ts';
import type { Cevap } from './fason-iki-adim-ortak.test.ts';
import { depoGonderimOrtami, type Hata, type Yuk } from './depo-gonderim-ortak.test.ts';
import { GETIREN_ARACI_BIZDEN, GETIREN_TURU, gidisiGeriAlinmis } from './kurallar.ts';
import { kaliteDegistir } from './servis.ts';

type Getiren = Pick<MalKabulGovdesi, 'getiren' | 'getirenAracId' | 'getirenSoforKisiId'>;
type Satir = MalKabulGovdesi['satirlar'][number];
const DEGISTI = /alma işi bu sırada araca verildi/;

// 5416 D2: mal, araç planı beklenmeden kabul edilir; almaya gidecek iş kapanır, malı kimin getirdiği belgede durur. Veriler uydurmadır.
describe('kim getirdi ve alma işinin kapanması (gerçek PostgreSQL)', () => {
  const {
    o, istek, yeniSayi, fasonYuku, hizmetSiparisi, tek, tamam, red, bugun, yeniGun, rol, kalem, isi, gonder, geriAl, bosIs, planOku, plana, planKomutu, yeniArac, onayla, duraklar, stokluKart, fasonFirmaKur, nokta, degerler,
  } = depoGonderimOrtami();
  let arac2 = 0, urunNo = 0, sofor = 0, yoneticiId = 0;
  before(async () => {
    ({ arac2, urunNo, sofor, yoneticiId } = degerler());
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    await rol('kabulcu', ['sayfa.stok', 'stok.oku', 'stok.giris', 'stok.geri-al']);
    await rol('planci', ['sayfa.stok', 'stok.oku', 'stok.giris', 'stok.geri-al', 'sevkiyat.plan-yaz']);
  });

  interface Donus { yuk: Yuk; kalemId: number; siparisSatirId: number; talepId: string }
  // Firmaya giden parça ve onu bizim alacağımız dönüş kalemi.
  async function donus(adet: number, ayni?: Yuk): Promise<Donus> {
    const yuk = await fasonYuku(adet, ayni);
    tamam(await gonder({ birak: yuk.birak, gorulenIsId: null, adet, tasima: 'firma' }));
    const kalemId = await tek("SELECT id FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND yon = 'gelis'", [yuk.isEmriId]);
    tamam(await istek('yonetici', 'POST', `/sevkiyat/kalemler/${String(kalemId)}/tasima`, { tasima: 'biz' }));
    const { siparisSatirId } = await hizmetSiparisi(yuk.firmaId);
    const { talepId } = (await o().sahip.tek<{ talepId: string }>('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2, miktar = $3 WHERE id = $1 RETURNING talep_id AS "talepId"', [siparisSatirId, yuk.isEmriId, adet]))!;
    return { yuk, kalemId, siparisSatirId, talepId };
  }
  // Malzeme siparişi ve onu bizim alacağımız alım kalemi. Fason dönüşü taşıyan belge düzeltilemez; düzeltme bununla denenir.
  async function alim(miktar: number, firma?: number) {
    const firmaId = firma ?? (await fasonFirmaKur(false)).firmaId;
    if (firma === undefined) await nokta(firmaId);
    await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [firmaId]);
    const m = await stokluKart('ticari_mal', 1);
    const { siparisSatirId } = await hizmetSiparisi(firmaId);
    const s = (await o().sahip.tek<{ talepId: string; katalogId: string }>(`UPDATE satin_alma_siparis_satiri s SET miktar = $2 FROM satin_alma_talep_kalemi k
      WHERE s.id = $1 AND k.talep_id = s.talep_id AND k.id = s.kalem_id RETURNING s.talep_id AS "talepId", k.katalog_id AS "katalogId"`, [siparisSatirId, miktar]))!;
    await o().sahip.sorgu('UPDATE satin_alma_katalog SET malzeme_no = $1 WHERE id = $2', [m.no, s.katalogId]);
    await o().sahip.sorgu('UPDATE satin_alma_teklif SET firma_id = $1 WHERE talep_id = $2', [firmaId, s.talepId]);
    await o().vt.tx((db) => alimYansit(db, { talepId: s.talepId, talepNo: `ORN-T-${String(yeniSayi())}`, kisiId: yoneticiId, alimlar: [{ firmaId, istenenTarih: null, tasima: 'biz' }] }));
    return { kalemId: await tek('SELECT id FROM sevkiyat_bekleyen WHERE talep_id = $1', [s.talepId]), satir: (adet: number): Satir => ({ malzemeId: m.no, miktar: String(adet), siparisSatirId }) };
  }
  const satir = (d: Donus, adet: number, ek: Partial<Satir> = {}): Satir => ({ malzemeId: urunNo, miktar: String(adet), siparisSatirId: d.siparisSatirId, fasonIsi: { isEmriId: d.yuk.isEmriId! }, ...ek });
  const kabul = (satirlar: Satir[], ek: Getiren & Partial<MalKabulGovdesi> = {}, ad = 'depo') => istek<MalKabulCevabi & Hata>(ad, 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar, ...ek });
  const duzelt = (belgeId: number, satirlar: Satir[], ek: Getiren = {}, ad = 'depo') => istek<MalKabulCevabi & Hata>(ad, 'POST', `/stok/mal-kabuller/${String(belgeId)}/duzelt`, { satirlar, ...ek });
  const okunan = async (belgeId: number) => tamam(await istek<MalKabulAyrintiCevabi>('depo', 'GET', `/stok/mal-kabuller/${String(belgeId)}`)).belge.getiren;
  const beklenir = async (kalemId: number) => (await o().sahip.tek<{ is: number | null; tasima: string }>('SELECT is_id AS "is", tasima FROM sevkiyat_bekleyen WHERE id = $1 AND depo_zamani IS NULL AND kaldirildi IS NULL', [kalemId]));
  const kapandi = async (d: { kalemId: number }, isId: number, gun: string): Promise<void> => {
    assert.deepEqual([(await isi(isId)).iptal, (await kalem(d.kalemId)).is, (await duraklar(gun)).includes(isId), await bosIs()], [true, null, false, 0]);
  };

  test('27: malın hepsi kabul edilince onaysız araçtaki alma işi durağıyla kalkar; kısmi kabulde durur, aynı durakta bekleyen öteki iş kalır', async () => {
    const a = await donus(5), b = await donus(3, a.yuk), gun = yeniGun();
    const isA = await plana(a.kalemId, gun), isB = await plana(b.kalemId, gun);
    assert.deepEqual((await duraklar(gun)).toSorted((x, y) => x - y), [isA, isB]);
    const kismi = tamam(await kabul([satir(a, 2)]));
    assert.deepEqual([kismi.uyarilar, (await isi(isA)).iptal, (await kalem(a.kalemId)).is, (await duraklar(gun)).length], [undefined, false, isA, 2]);
    const surum = (await planOku(gun)).surum!;
    assert.equal(tamam(await kabul([satir(a, 3)])).uyarilar, undefined);
    await kapandi(a, isA, gun);
    assert.deepEqual([await duraklar(gun), (await isi(isB)).iptal, (await kalem(b.kalemId)).is], [[isB], false, isB]);
    assert.ok((await planOku(gun)).surum! > surum, 'açık plan ekranı eski durakla kaydedemez');
    tamam(await kabul([satir(b, 3)]));
    await kapandi(b, isB, gun);
  });

  test('27: tek belgedeki iki dönüşün işleri birlikte kapanır; araca konmamış alma işi de kapanır', async () => {
    const a = await donus(4), b = await donus(3), gun = yeniGun();
    const isA = await plana(a.kalemId, gun), isB = await plana(b.kalemId, gun, null);
    tamam(await kabul([satir(a, 4), satir(b, 3)]));
    await kapandi(a, isA, gun);
    await kapandi(b, isB, gun);
  });

  test('27: onaylı araç planına dokunulmaz, kabul yazılır ve söylenir; araçtan seçilmiş kalemde ve yola çıkmış araçta uyarı yoktur', async () => {
    const a = await donus(5), gun = yeniGun(), is = await plana(a.kalemId, gun);
    await onayla(gun);
    const once = await planOku(gun);
    const c = tamam(await kabul([satir(a, 5)]));
    assert.match(c.uyarilar?.join(' ') ?? '', /almaya gidecek görünüyor \(Deneme Araç 1.*Sevkiyata haber verin/);
    assert.deepEqual([(await isi(is)).iptal, await duraklar(gun), (await planOku(gun)).surum], [false, [is], once.surum]);

    const b = await donus(5), gun2 = yeniGun(), isB = await plana(b.kalemId, gun2);
    await onayla(gun2);
    assert.equal(tamam(await kabul([satir(b, 5, { sevkKalemiId: b.kalemId })])).uyarilar, undefined);
    assert.equal((await isi(isB)).iptal, false);

    const d = await donus(5), arac = await yeniArac(), isD = await plana(d.kalemId, bugun(), arac);
    await onayla(bugun(), arac);
    tamam(await istek('yonetici', 'POST', `/sevkiyat/planlar/${bugun()}/araclar/${String(arac)}/yola-cikti`, { surum: (await planOku(bugun())).surum }));
    assert.equal(tamam(await kabul([satir(d, 5)])).uyarilar, undefined);
    assert.equal((await isi(isD)).iptal, false);
  });

  test('27: kabul düzeltilince kalem işsiz, yeniden araç bekler; aynı adetle düzeltme işi açmaz', async () => {
    const a = await alim(5), gun = yeniGun(), is = await plana(a.kalemId, gun);
    const ilk = tamam(await kabul([a.satir(5)])).belge.id;
    await kapandi(a, is, gun);
    const ikinci = tamam(await duzelt(ilk, [a.satir(5)])).belge.id;
    await kapandi(a, is, gun);
    tamam(await duzelt(ikinci, [a.satir(2)]));
    assert.deepEqual([await beklenir(a.kalemId), (await isi(is)).iptal], [{ is: null, tasima: 'biz' }, true]);
    const yeni = await plana(a.kalemId, gun);
    assert.deepEqual([yeni !== is, await duraklar(gun)], [true, [yeni]]);
    tamam(await kabul([a.satir(3)]));
    await kapandi(a, yeni, gun);
  });

  test('27: düzeltmeyle adet tamamlanınca da plandaki alma işi kapanır', async () => {
    const a = await alim(5), gun = yeniGun(), is = await plana(a.kalemId, gun);
    const ilk = tamam(await kabul([a.satir(2)])).belge.id;
    assert.equal((await isi(is)).iptal, false);
    tamam(await duzelt(ilk, [a.satir(5)]));
    await kapandi(a, is, gun);
  });

  test('27, 5460: parçası reddedilmiş lotun belgesi tamamlanınca ret aynı lotta kalır, alma işi kapanır, getiren durur', async () => {
    const a = await alim(5), gun = yeniGun(), is = await plana(a.kalemId, gun);
    const ilk = tamam(await kabul([a.satir(2)], { getiren: 'biz' })).belge.id;
    const lot = (belgeId: number) => o().sahip.tek<{ parti: number; konum: number }>('SELECT parti_id AS parti, konum_id AS konum FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', [belgeId]);
    const { parti, konum } = (await lot(ilk))!;
    await o().vt.tx(async (db) => kaliteDegistir(db, yoneticiId, {
      malzemeId: Number(a.satir(1).malzemeId), konumId: konum, partiId: parti, statuId: null, kaynak: 'serbest', hedef: 'red', miktar: 1000n, uretimEmriId: null, aciklama: 'ORN kalite',
    }));
    const r = tamam(await duzelt(ilk, [a.satir(5)]));
    await kapandi(a, is, gun);
    assert.match(r.uyarilar!.join(), /Düzeltme aynı lota yazıldı/);
    assert.deepEqual([(await lot(r.belge.id))!.parti, r.belge.getiren?.kim], [parti, 'biz']);
    assert.deepEqual(await o().sahip.sorgu('SELECT kalite_durumu AS k, sum(miktar)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 GROUP BY 1 HAVING sum(miktar) <> 0 ORDER BY 1', [parti]), [{ k: 'red', m: 1 }, { k: 'serbest', m: 4 }]);
  });

  test('27, D4: satın alma siparişinin alma işi malın hepsi kabul edilince kapanır; öteki siparişin işi kalır', async () => {
    const { firmaId } = await fasonFirmaKur(false);
    await nokta(firmaId);
    const a = await alim(5, firmaId), b = await alim(4, firmaId), gun = yeniGun();
    const isA = await plana(a.kalemId, gun), isB = await plana(b.kalemId, gun);
    tamam(await kabul([a.satir(4)]));
    assert.equal((await isi(isA)).iptal, false);
    tamam(await kabul([a.satir(1)], { getiren: 'firma' }));
    await kapandi(a, isA, gun);
    assert.deepEqual([await duraklar(gun), (await isi(isB)).iptal], [[isB], false]);
  });

  test('27: üretim girişi tablosundan yazılan dönüş de alma işini kapatır', async () => {
    const a = await donus(5), gun = yeniGun(), is = await plana(a.kalemId, gun);
    const g = { operatorId: null, tarih: null, neden: null, hurdaNedeniId: null, operasyonlar: [{ isEmriId: a.yuk.isEmriId, saglam: { eski: 0, yeni: 5 } }] };
    const k = tamam(await istek<{ engeller: unknown[] }>('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kontrol', g));
    assert.equal((await isi(is)).iptal, false, 'kontrol iz bırakmaz');
    tamam(await istek('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', { ...g, onaylanan: k.engeller }));
    await kapandi(a, is, gun);
  });

  test('27: reddedilen kabul işi kapatmaz', async () => {
    const a = await donus(5), gun = yeniGun(), is = await plana(a.kalemId, gun);
    red(await kabul([satir(a, 9)]), 409, /4 adet fazla/);
    assert.deepEqual([(await isi(is)).iptal, (await kalem(a.kalemId)).is, await duraklar(gun)], [false, is, [is]]);
  });

  test('28: malı kimin getirdiği boşken kabul olur; seçilince belgede okunur, düzeltmede verilmezse kalır, boşaltılabilir', async () => {
    const a = await alim(8);
    assert.equal(await okunan(tamam(await kabul([a.satir(1)])).belge.id), null);
    const f = tamam(await kabul([a.satir(2)], { getiren: 'firma' })).belge;
    assert.deepEqual([f.getiren, await okunan(f.id)], [{ kim: 'firma', arac: null, sofor: null }, { kim: 'firma', arac: null, sofor: null }]);
    const b = tamam(await kabul([a.satir(2)], { getiren: 'biz' }, 'kabulcu')).belge;
    assert.deepEqual(await okunan(b.id), { kim: 'biz', arac: null, sofor: null });
    const kalan = tamam(await duzelt(b.id, [a.satir(1)])).belge.id;
    assert.deepEqual(await okunan(kalan), { kim: 'biz', arac: null, sofor: null });
    assert.equal(await okunan(tamam(await duzelt(kalan, [a.satir(1)], { getiren: null })).belge.id), null);
  });

  test('28: getiren yalnız malın dışarıdan geldiği girişte yazılır; araç ve şoför yalnız bizim aldığımızda', async () => {
    const a = await donus(5);
    red(await kabul([satir(a, 1)], { getiren: 'firma', getirenAracId: arac2 }), 400, new RegExp(GETIREN_ARACI_BIZDEN));
    red(await kabul([satir(a, 1)], { getirenSoforKisiId: sofor }, 'planci'), 400, new RegExp(GETIREN_ARACI_BIZDEN));
    red(await kabul([{ malzemeId: urunNo, miktar: '1' }], { tur: 'iade', getiren: 'firma' }, 'yonetici'), 400, new RegExp(`${GETIREN_TURU}|müşteri`));
    const m = await stokluKart('ticari_mal', 1);
    assert.deepEqual(await okunan(tamam(await kabul([{ malzemeId: m.no, miktar: '1' }], { tur: 'diger', getiren: 'firma' })).belge.id), { kim: 'firma', arac: null, sofor: null });
    assert.equal(await a.yuk.giden(), 5);
  });

  test('52: "Bizim araç"ta seçilen araç ve şoför belgede okunur, düzeltmede kalır, "Firma getirdi" olunca silinir; seçmek sevkiyat planı yetkisi ister', async () => {
    const a = await alim(8), secim = { getiren: 'biz', getirenAracId: arac2, getirenSoforKisiId: sofor } as const;
    red(await kabul([a.satir(1)], secim, 'kabulcu'), 403, /./);
    red(await kabul([a.satir(1)], { getiren: 'biz', getirenSoforKisiId: sofor }, 'kabulcu'), 403, /./);
    const yazilan = { kim: 'biz', arac: { id: arac2, ad: 'Deneme Araç 2', plaka: '00 ORN 2' }, sofor: { id: sofor, ad: 'Deneme Şoför' } };
    const ilk = tamam(await kabul([a.satir(3)], secim, 'planci')).belge.id;
    assert.deepEqual(await okunan(ilk), yazilan);
    // Yetkisi olmayan düzelten aracı değiştiremez, yazılmış olanı taşıyabilir.
    const ikinci = tamam(await duzelt(ilk, [a.satir(2)], secim, 'kabulcu')).belge.id;
    assert.deepEqual(await okunan(ikinci), yazilan);
    red(await duzelt(ikinci, [a.satir(2)], { ...secim, getirenAracId: degerler().arac }, 'kabulcu'), 403, /./);
    const ucuncu = tamam(await duzelt(ikinci, [a.satir(2)], {}, 'kabulcu')).belge.id;
    assert.deepEqual(await okunan(ucuncu), yazilan);
    const son = tamam(await duzelt(ucuncu, [a.satir(2)], { getiren: 'firma' }, 'planci')).belge.id;
    assert.deepEqual(await okunan(son), { kim: 'firma', arac: null, sofor: null });
    const pasif = await yeniArac();
    await o().sahip.sorgu('UPDATE sevkiyat_araci SET aktif = false WHERE id = $1', [pasif]);
    red(await kabul([a.satir(1)], { getiren: 'biz', getirenAracId: pasif }, 'planci'), 422, /Araç aktif değil/);
  });

  test('28: siparişte yazılı getiren açık sipariş satırında okunur', async () => {
    const a = await donus(5);
    const getiren = async () => tamam(await istek<AcikSiparisSatirlariCevabi>('depo', 'GET', '/stok/acik-siparis-satirlari')).satirlar.find((x) => x.id === a.siparisSatirId)?.getiren;
    assert.equal(await getiren(), null);
    for (const [yontem, kim] of [['biz_alacagiz', 'biz'], ['firma_getirir', 'firma']]) {
      await o().sahip.sorgu('UPDATE satin_alma_talep SET teslim_yontemi = $2 WHERE id = $1', [a.talepId, yontem]);
      assert.equal(await getiren(), kim);
    }
  });

  test('E1, D3: çıkışı geri alınıp depoda duran parça firmadan dönmüş gibi kabul edilmez; yeniden gönderilince edilir', async () => {
    const y = await fasonYuku(5);
    const ilk = tamam(await gonder({ birak: y.birak, gorulenIsId: null, adet: 3, tasima: 'firma' }));
    const { siparisSatirId } = await hizmetSiparisi(y.firmaId);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [siparisSatirId, y.isEmriId]);
    const s = (adet: number): Satir => ({ malzemeId: urunNo, miktar: String(adet), siparisSatirId, fasonIsi: { isEmriId: y.isEmriId! } });
    tamam(await gonder({ birak: y.birak, gorulenIsId: null, adet: 2, tasima: 'firma' }));
    tamam(await geriAl(ilk.kalemId));
    red(await kabul([s(3)]), 400, new RegExp(gidisiGeriAlinmis(3, 2)));
    tamam(await kabul([s(2)]));
    red(await kabul([s(1)]), 400, new RegExp(gidisiGeriAlinmis(3, 0)));
    tamam(await gonder({ kalemId: ilk.kalemId, gorulenIsId: null, adet: 3, tasima: 'firma' }));
    tamam(await kabul([s(3)]));
    assert.equal(await y.giden(), 0);
  });

  test('27: planı değiştiren ile kabul eden aynı anda: ikisi sırayla yazılır, boş durak ve sahipsiz iş kalmaz', async () => {
    const komutlar: ((gun: string, is: number, surum: number) => Promise<Cevap>)[] = [
      (gun) => planKomutu(gun, 'onayla'),
      (gun, is, surum) => istek('yonetici', 'POST', `/sevkiyat/planlar/${gun}/araca-ver`, { anahtarlar: [], isIdleri: [is], aracId: arac2, amac: 'sure', surum }),
      (_gun, is) => istek('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/iptal-et`),
    ];
    for (const [i, komut] of komutlar.entries()) {
      const a = await donus(5), gun = yeniGun(), is = await plana(a.kalemId, gun);
      await o().sahip.sorgu('UPDATE sevkiyat_plan_araci SET sofor_kisi_id = $1 WHERE plan_id = (SELECT id FROM sevkiyat_plani WHERE tarih = $2)', [sofor, gun]);
      const surum = (await planOku(gun)).surum!;
      let bekleyen: Promise<[Cevap<MalKabulCevabi & Hata>, Cevap]> | undefined;
      await o().sahip.tx(async (db) => {
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM sevkiyat_isi WHERE id = $1 FOR UPDATE', [is]))!;
        bekleyen = Promise.all([kabul([satir(a, 5)]), komut(gun, is, surum)]);
        await kilitteBekleyenler(o().sahip, pid, 2);
      });
      const [k, p] = await bekleyen!, not = `${String(i)} ${JSON.stringify([k.govde, p.govde]).slice(0, 400)}`;
      assert.equal(k.durum, 200, not);
      assert.ok(p.durum === 200 || p.durum === 409, not);
      assert.equal(await a.yuk.giden(), 0, not);
      const son = await isi(is);
      assert.equal(son.iptal, !(await duraklar(gun)).includes(is) && !(await duraklar(gun, arac2)).includes(is), not);
      assert.equal(await bosIs(), 0, not);
    }
  });

  test('27: iki kişi aynı malı aynı anda kabul ederse biri yazılır, öteki iptal edilen işi değil firmada parça kalmadığını duyar', async () => {
    const a = await donus(5), gun = yeniGun(), is = await plana(a.kalemId, gun);
    let bekleyen: Promise<Cevap<MalKabulCevabi & Hata>[]> | undefined;
    await o().sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM sevkiyat_isi WHERE id = $1 FOR UPDATE', [is]))!;
      bekleyen = Promise.all([kabul([satir(a, 5)]), kabul([satir(a, 5)])]);
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    const [ilk, son] = (await bekleyen!).toSorted((x, y) => x.durum - y.durum);
    tamam(ilk!);
    red(son!, 400, /hepsi döndü/);
    assert.equal(await a.yuk.giden(), 0);
    await kapandi(a, is, gun);
  });

  test('27: kabul sürerken açılan alma işi görülmeden kapatılmaz; kabul durur, yinelenince iş kapanır', async () => {
    const a = await donus(5), gun = yeniGun();
    let bekleyen: Promise<Cevap<MalKabulCevabi & Hata>> | undefined, is = 0;
    await o().sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM uretim_emri WHERE id = $1 FOR UPDATE', [a.yuk.emirId]))!;
      bekleyen = kabul([satir(a, 5)]);
      await kilitteBekleyenler(o().sahip, pid, 1);
      is = await plana(a.kalemId, gun);
    });
    red(await bekleyen!, 409, DEGISTI);
    assert.deepEqual([await a.yuk.giden(), (await isi(is)).iptal], [5, false]);
    tamam(await kabul([satir(a, 5)]));
    await kapandi(a, is, gun);
  });

  test('göç: araç ve şoför yalnız "biz" ile, getiren yalnız iki değerden biri', async () => {
    const yaz = (getiren: string | null, arac: number | null, soforId: number | null) => tek(
      "INSERT INTO stok_mal_kabul (no, tur, kisi_id, getiren, getiren_arac_id, getiren_sofor_kisi_id) VALUES ($1, 'diger', $2, $3, $4, $5) RETURNING id", [`ORN-MK-${String(yeniSayi())}`, yoneticiId, getiren, arac, soforId]);
    for (const kim of [null, 'firma']) {
      await assert.rejects(yaz(kim, arac2, null), /stok_mal_kabul_araci_bizden/);
      await assert.rejects(yaz(kim, null, sofor), /stok_mal_kabul_araci_bizden/);
      assert.ok(await yaz(kim, null, null) > 0);
    }
    await assert.rejects(yaz('kargo', null, null), /stok_mal_kabul_getiren_gecerli/);
    assert.ok(await yaz('biz', arac2, sofor) > 0);
  });
});
