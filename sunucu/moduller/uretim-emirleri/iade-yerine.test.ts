import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import { iadeYerineEmriAdedi, iadeYerineEmriFazlasi } from '#paylasilan/iade-yerine-emri.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { SiparisAsamalariCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { SiparisIadeKarariGovdesi, SiparisIadeleriCevabi } from '#paylasilan/sozlesme/siparis-iadesi.ts';
import type { TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimliEmirAyrintisi, TelafiAcCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { yerineAdetleri } from './iade-yerine-kurallar.ts';
import { IADE_YERINE_PROJESIZ } from './iade-yerine.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, projelerinBagsizBitmisEmirleri } from './disari.ts';
import { siparisIadeleri as siparisIadeleriOku, yeniIseSerbest } from '../stok/disari.ts';
import { iadeGeriGonderildi, YERINE_ADEDI_DEGISTI, YERINE_KARARSIZ, YERINE_URETILMEZ } from '../siparisler/disari.ts';
import { EMIR_ACMA_YETKISI } from './siparis-adedi.ts';
import { siparisAltParcaOrtami, T, type Sip } from './siparis-alt-parca-ortak.test.ts';
import { emirMusteriBaglari, emirSiparisSahipleri } from './sorgular.ts';

// 5818 dilim 2: müşteriden dönenin yerine karar penceresinden açılan taslak emir. Veriler uydurmadır (ORN- kodlu).
describe('5818: yerine emrinin getirdiği ve getireceği adet (saf)', () => {
  const is = (durum: string, adet: number, saglam: number | null = null, telafi = false) => ({ durum, adet, saglam, telafi });
  test('açık iş istenen, biten iş sağlam adediyle sayılır; telafi istenen adedi aşırtmaz, iptal sayılmaz', () => {
    const adet = (...isler: Parameters<typeof yerineAdetleri>[0][number][]) => { const { biten, acik } = yerineAdetleri(isler); return [biten, acik]; };
    assert.deepEqual(adet(is('taslak', 2)), [0, 2]);
    assert.deepEqual(adet(is('bitti', 2, 1)), [1, 0]);
    assert.deepEqual(adet(is('bitti', 2, 1), is('taslak', 1, null, true)), [1, 1]);
    assert.deepEqual(adet(is('bitti', 2, 2), is('basladi', 1, null, true)), [2, 0]);
    assert.deepEqual(adet(is('bitti', 2, null), is('iptal', 2)), [0, 0]);
    assert.deepEqual(adet(is('bitti', 3, 3), is('planli', 2)), [3, 2]);
  });
});

describe('5818: dönenin yerine taslak emir (gerçek PostgreSQL)', () => {
  const t = siparisAltParcaOrtami('uretim_iade_yerine');
  const { o, c, tek, istek, tamam, siparisOnayla, tekEmir, surum, stokGir } = t;
  before(async () => {
    await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Müşteri Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [t.firmaId()]);
    await tek("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN', 'karantina' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT k.id, i.id FROM kisi k, istasyon i ON CONFLICT DO NOTHING');
  });

  interface Emir { id: number; no: string; adet: number; durum: string; satir: number | null; iade: number | null; kaynak: string | null; proje: number | null; bekliyor: boolean }
  const emirleri = (s: Sip): Promise<Emir[]> => o().sahip.sorgu<Emir>(
    `SELECT id, emir_no AS no, adet, durum, siparis_satiri_id AS satir, iade_siparis_satiri_id AS iade, acilis_kaynagi AS kaynak, proje_id AS proje, rota_bekliyor AS bekliyor
       FROM uretim_emri WHERE proje_id = (SELECT id FROM projeler_proje WHERE siparis_id = $1) ORDER BY id`, [s.id]);
  const yerineEmirleri = async (s: Sip): Promise<Emir[]> => (await emirleri(s)).filter((e) => e.iade !== null);
  const planaAl = (id: number) => o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [id]);
  // Emri başlatır, `saglam` kadarını sayar, gerisini hurda yazar. Hammaddenin istasyona teslimi bu dosyanın konusu değildir, girdisi kaldırılır.
  const sayimla = async (id: number, saglam: number, hurda = 0): Promise<void> => {
    const kisi = await t.kullanici();
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [id]);
    await planaAl(id);
    await o().vt.tx((db) => emirBaslat(db, kisi, id));
    await o().vt.tx((db) => emirSayim(db, kisi, id, sayimGovdesi.parse({ tur: 'saglam', adet: saglam })));
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, kisi.id, id, 'onay'));
    const hurdaNedeniId = await tek('SELECT id FROM hurda_nedeni WHERE aktif ORDER BY id LIMIT 1');
    if (hurda > 0) await o().vt.tx((db) => emirSayim(db, kisi, id, { tur: 'hurda', adet: hurda, hurdaNedeniId }));
  };
  const bitir = async (id: number, saglam: number, hurda = 0): Promise<void> => {
    await sayimla(id, saglam, hurda);
    const kisi = await t.kullanici();
    await o().vt.tx((db) => emirBitir(db, kisi, id));
  };
  const gun = (ek: number): string => tesisGunu(Date.now() + ek * 86_400_000); // saat-serbest: liste sunucunun gerçek gününe göre okunur; ölçülen değer gün değildir
  const sevkSatirlari = async (malzemeNo: number): Promise<TumIsSatiri[]> =>
    (await tamam<{ satirlar: TumIsSatiri[] }>(c.yazan, 'GET', `/sevkiyat/tum-isler?baslangic=${gun(-7)}&bitis=${gun(90)}`)).satirlar.filter((x) => x.malzemeNo === malzemeNo && x.is === null && x.depo?.zaman == null);
  const sevkler = async (m: number): Promise<[string, number][]> => (await sevkSatirlari(m)).map((x) => [x.kaynak, Number(x.adet)]);
  const gonder = async (anahtar: string, adet?: number): Promise<number> => {
    const { kalemIdleri } = await tamam<{ kalemIdleri: number[] }>(c.yazan, 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima: 'firma' });
    return (await tamam<{ hareketIdler: number[] }>(c.yazan, 'POST', `/stok/depo-sevk/${String(kalemIdleri[0])}/cikis`, adet === undefined ? undefined : { adet })).hareketIdler[0]!;
  };
  const iadeAl = async (m: number, sevk: number, miktar: string): Promise<{ belge: number; satir: number }> => {
    const { belge } = await tamam<{ belge: { id: number } }>(c.yazan, 'POST', '/stok/mal-kabul', {
      tur: 'iade', irsaliyeNo: 'ORN-IRS-1', musteriFirmaId: t.firmaId(), satirlar: [{ malzemeId: m, miktar, iade: { neden: 'hatali', sevkHareketId: sevk } }],
    });
    return { belge: belge.id, satir: await tek('SELECT id FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', [belge.id]) };
  };
  const iadeler = (s: Sip, cerez = c.yazan) => tamam<SiparisIadeleriCevabi>(cerez, 'GET', `/siparisler/${String(s.id)}/iadeler`);
  const kalemi = async (s: Sip) => (await iadeler(s)).kalemler[0]!;
  const kararGonder = async (s: Sip, satir: number, gonderilecek: number, ek: Partial<SiparisIadeKarariGovdesi> = {}, cerez = c.yazan) => {
    const iade = (await kalemi(s)).iadeler.find((x) => x.malKabulSatiriId === satir)!;
    const kalan = iade.donen - gonderilecek;
    const r = await istek(cerez, 'POST', `/siparisler/${String(s.id)}/iade-karari`, {
      malKabulSatiriId: satir, gonderilecek: String(gonderilecek), gonderilmeyecek: String(kalan), neden: kalan > 0 ? 'musteri_istemiyor' : null, aciklama: null, sonKararId: iade.kararlar[0]?.id ?? null, ...ek,
    });
    return { durum: r.statusCode, govde: r.json<SiparisIadeleriCevabi & { mesaj?: string }>() };
  };
  const karar = async (...x: Parameters<typeof kararGonder>) => { const r = await kararGonder(...x); assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  // [gönderilecek karara göre açılması gereken adet, emirlerde duran adet]
  const gereken = async (s: Sip): Promise<[number, number]> => {
    const u = (await kalemi(s)).uretim!;
    return [iadeYerineEmriAdedi(u), u.emirdeki];
  };

  // `miktar`lık sipariş: emri bitti, `giden` adedi gitti, `donen` adedi geri geldi.
  const donmus = async (x: { miktar?: number; giden?: number; donen?: number; projeId?: number } = {}) => {
    const { miktar = 12, giden = 7, donen = 2 } = x;
    const m = await t.parca(1);
    const s = await t.siparisYaz([{ malzemeNo: m, miktar: String(miktar), termin: T }]);
    await tamam(c.yazan, 'POST', `/siparisler/${String(s.id)}/onayla`, { surum: await surum('siparisler_siparis', s.id), ...(x.projeId === undefined ? {} : { projeId: x.projeId }) });
    const e = await tekEmir(s);
    await bitir(e.id, miktar);
    await stokGir(m, '40');
    const sevk = await gonder(`urun:${String(e.id)}`, giden);
    return { m, s, emir: e.id, sevk, ...await iadeAl(m, sevk, String(donen)) };
  };

  test('E1, E2, E16: kutuyla 2 adetlik taslak emir açılır; siparişin üretimi sayılmaz, emir sayfası iadeyi yazar, müşterisi bellidir', async () => {
    const { s, emir, satir } = await donmus();
    const kutusuz = await karar(s, satir, 2);
    assert.deepEqual([kutusuz.acilanEmir, (await yerineEmirleri(s)).length, kutusuz.emirAcabilir, kutusuz.kalemler[0]!.uretim!.engel], [undefined, 0, true, null]);
    assert.deepEqual(await gereken(s), [2, 0]);
    const cevap = await karar(s, satir, 2, { emirAdedi: 2 });
    const [e, ...baska] = await yerineEmirleri(s);
    assert.equal(baska.length, 0);
    assert.deepEqual([e!.adet, e!.durum, e!.satir, e!.iade, e!.kaynak, e!.bekliyor], [2, 'taslak', null, s.satirlar[0], null, false]);
    assert.deepEqual([cevap.acilanEmir?.no, cevap.kalemler[0]!.uretim!.emirler], [e!.no, [{ id: e!.id, no: e!.no, durum: 'taslak', adet: 2, acik: true }]]);
    assert.deepEqual(await gereken(s), [0, 2]);
    assert.deepEqual((await t.acilis(s.id)).satirlar.map((k) => k.emir?.id), [emir]);
    const sayfa = await tamam<{ emir: AdimliEmirAyrintisi }>(c.yazan, 'GET', `/adimli-emirler/${String(e!.id)}`);
    assert.equal(sayfa.emir.bagliSiparis?.iadeKalemi, 1);
    const { asamalar } = await tamam<SiparisAsamalariCevabi>(c.yazan, 'GET', `/akis/siparis-asamalari?idler=${String(s.id)}`);
    assert.equal(asamalar[0]?.asama, 'kismi-sevk');
    assert.deepEqual(await o().vt.tx((db) => emirMusteriBaglari(db, [e!.id])), [{ emirId: e!.id, siparisSatiriId: s.satirlar[0], projeId: null }]);
  });

  test('E3, E17e, E22: biten yerine emrinin ürünü depoya girer, sevk ekranında yalnız sipariş satırı vardır; yeniden önerilmez', async () => {
    const { m, s, satir } = await donmus();
    await karar(s, satir, 2, { emirAdedi: 2 });
    const [e] = await yerineEmirleri(s);
    await planaAl(e!.id);
    const satirlar = await sevkSatirlari(m);
    assert.deepEqual(satirlar.map((x) => [x.kaynak, Number(x.adet)]).sort(), [['siparis', 2], ['urun', 5]]);
    assert.match(JSON.stringify(satirlar.find((x) => x.kaynak === 'siparis')), new RegExp(`${e!.no} üretiliyor`), 'E17g');
    const elle = await istek(c.yazan, 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(e!.id)}`], tasima: 'firma' });
    assert.equal(elle.statusCode, 409, 'E17c');
    assert.match(elle.body, /müşteriden dönenin yerine/);
    await bitir(e!.id, 2);
    assert.deepEqual((await sevkler(m)).sort(), [['siparis', 2], ['urun', 5]]);
    assert.doesNotMatch(JSON.stringify(await sevkSatirlari(m)), /üretiliyor/);
    assert.deepEqual(await gereken(s), [0, 2]);
    await karar(s, satir, 0);
    assert.deepEqual(await sevkler(m), [['urun', 5]]);
  });

  test('E17a, E6: emrin kalanı gittikten sonra da 2 gerekir; ikinci iadede yalnız eksik adet önerilir', async () => {
    const { s, emir, sevk, satir, m } = await donmus();
    await gonder(`urun:${String(emir)}`).catch(async () => {
      const kalan = await tek('SELECT id FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 AND depo_zamani IS NULL AND kaldirildi IS NULL', [emir]);
      return gonder(`kalem:${String(kalan)}`);
    });
    await karar(s, satir, 2);
    assert.deepEqual(await gereken(s), [2, 0]);
    await karar(s, satir, 2, { emirAdedi: 2 });
    const ikinci = await iadeAl(m, sevk, '1');
    const yanlis = await kararGonder(s, ikinci.satir, 1, { emirAdedi: 3 });
    assert.deepEqual([yanlis.durum, (await yerineEmirleri(s)).length], [409, 1]);
    await karar(s, ikinci.satir, 1, { emirAdedi: 1 });
    assert.deepEqual((await yerineEmirleri(s)).map((e) => e.adet), [2, 1]);
  });

  test('E17h, E17i, E17, E17b: raftan giden yenisi sonraki emirden düşülmez; telafi ve parti toplama girer, ürün satırı açmaz', async () => {
    const { m, s, sevk, satir } = await donmus();
    await karar(s, satir, 2);
    await gonder(`siparis:${String(s.satirlar[0])}`);
    const ikinci = await iadeAl(m, sevk, '1');
    await karar(s, ikinci.satir, 1, { emirAdedi: 1 });
    const [bir] = await yerineEmirleri(s);
    assert.equal(bir!.adet, 1);
    await bitir(bir!.id, 1);
    assert.deepEqual(await gereken(s), [0, 1], 'E17h');

    const d = await donmus({ donen: 3 });
    await karar(d.s, d.satir, 3, { emirAdedi: 3 });
    const [y] = await yerineEmirleri(d.s);
    await bitir(y!.id, 2, 1);
    assert.deepEqual(await gereken(d.s), [1, 2]);
    const { isler } = await tamam<{ isler: { tur: string; adet: number; emir: { id: number } }[] }>(c.yazan, 'GET', '/adimli-emirler/bekleyen-isler');
    assert.deepEqual(isler.filter((x) => x.emir.id === y!.id).map((x) => [x.tur, x.adet]), [['telafi', 1]], 'E17');
    const telafi = await tamam<TelafiAcCevabi>(c.yazan, 'POST', `/adimli-emirler/${String(y!.id)}/telafi-ac`, { adet: 1, teslim: null });
    assert.deepEqual(await gereken(d.s), [0, 3], 'E17i');
    const [te] = (await emirleri(d.s)).filter((e) => e.id === telafi.uretimEmriId);
    assert.deepEqual([te!.satir, te!.iade], [null, null], 'telafi siparişin üretimi değildir');
    await bitir(te!.id, 1);
    assert.deepEqual([await gereken(d.s), (await sevkler(d.m)).sort()], [[0, 3], [['siparis', 3], ['urun', 5]]]);

    const p = await donmus({ donen: 4 });
    await karar(p.s, p.satir, 4, { emirAdedi: 4 });
    const [ust] = await yerineEmirleri(p.s);
    await planaAl(ust!.id);
    await tamam(c.yazan, 'POST', `/adimli-emirler/${String(ust!.id)}/partilere-dagit`, { surum: await surum('uretim_emri', ust!.id), partiler: [{ adet: 3 }, { adet: 1 }] });
    assert.deepEqual([await gereken(p.s), (await sevkler(p.m)).sort()], [[0, 4], [['siparis', 4], ['urun', 5]]], 'E17b');
    const partiler = await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [ust!.id]);
    await bitir(partiler[0]!.id, 3);
    assert.deepEqual([await gereken(p.s), (await sevkler(p.m)).sort()], [[0, 4], [['siparis', 4], ['urun', 5]]]);
    const proje = (await emirleri(p.s))[0]!.proje!;
    assert.deepEqual((await o().vt.tx((db) => projelerinBagsizBitmisEmirleri(db, [proje]))).map((x) => x.emirId), [], 'E14');
    await gonder(`siparis:${String(p.s.satirlar[0])}`);
    assert.deepEqual([await gereken(p.s), await sevkler(p.m)], [[0, 1], [['urun', 5]]], 'biten 3 gitti, açık parti duruyor');
  });

  test('E4, E5: sipariş adedi artınca ve onay geri alınıp yeniden verilince yerine emri değişmez, sayılmaz', async () => {
    const { s, satir, emir } = await donmus();
    await karar(s, satir, 2, { emirAdedi: 2 });
    const [y] = await yerineEmirleri(s);
    const okunan = await t.siparis(s.id);
    const adet = (adetOnayi?: string) => istek(c.yazan, 'POST', `/siparisler/${String(s.id)}/yeni-surum`, {
      firmaId: okunan.firmaId, siparisTarihi: okunan.siparisTarihi, termin: okunan.termin, paraBirimi: okunan.paraBirimi, kdvOrani: okunan.kdvOrani, surum: okunan.surum, gerekce: 'Deneme artış',
      satirlar: okunan.satirlar.map((k) => ({ id: k.id, malzemeNo: k.malzemeNo, miktar: '15', birimFiyat: k.birimFiyat, termin: k.termin, karsilama: k.karsilama })), ...(adetOnayi === undefined ? {} : { adetOnayi }),
    });
    const sorulan = await adet();
    assert.equal(sorulan.statusCode, 409, sorulan.body);
    assert.doesNotMatch(sorulan.body, new RegExp(y!.no), 'etki yerine emrini anmaz');
    const yazilan = await adet((sorulan.json<{ ayrinti: { adetEtkisi: { ozet: string } } }>()).ayrinti.adetEtkisi.ozet);
    assert.equal(yazilan.statusCode, 200, yazilan.body);
    assert.deepEqual((await yerineEmirleri(s)).map((e) => [e.id, e.adet, e.durum]), [[y!.id, 2, 'taslak']]);
    const bagli = (await emirleri(s)).filter((e) => e.satir !== null);
    assert.deepEqual(bagli.map((e) => e.adet).reduce((a, b) => a + b, 0), 15);
    assert.ok(bagli.some((e) => e.id === emir));
    assert.deepEqual(await gereken(s), [0, 2]);

    await tamam(c.yazan, 'POST', `/siparisler/${String(s.id)}/onay-geri-al`, { surum: await surum('siparisler_siparis', s.id), neden: 'Deneme' });
    await t.onayla(s);
    assert.deepEqual((await yerineEmirleri(s)).map((e) => [e.id, e.adet, e.durum, e.satir]), [[y!.id, 2, 'taslak', null]]);
    assert.ok(!(await t.acilis(s.id)).satirlar.some((k) => k.emir?.id === y!.id));
  });

  test('E8, E9, E19, E20: aynı anda iki karardan tek emir açılır; yinelenen istek ve fazla onayı ikinci emri açmaz', async () => {
    const { m, s, sevk, satir } = await donmus();
    const govde = (malKabulSatiriId: number, adet: number, emirAdedi: number) => ({ malKabulSatiriId, gonderilecek: String(adet), gonderilmeyecek: '0', neden: null, aciklama: null, sonKararId: null, emirAdedi });
    const yol = `/siparisler/${String(s.id)}/iade-karari`;
    const iki = await Promise.all([1, 2].map(() => istek(c.yazan, 'POST', yol, govde(satir, 2, 2))));
    assert.deepEqual([iki.map((r) => r.statusCode).sort(), (await yerineEmirleri(s)).length], [[200, 409], 1], 'E8');
    const [a, b] = [(await iadeAl(m, sevk, '1')).satir, (await iadeAl(m, sevk, '2')).satir];
    const ayri = await Promise.all([istek(c.yazan, 'POST', yol, govde(a, 1, 1)), istek(c.yazan, 'POST', yol, govde(b, 2, 2))]);
    const adetler = (await yerineEmirleri(s)).map((e) => e.adet);
    assert.deepEqual([ayri.map((r) => r.statusCode), adetler.reduce((x, y) => x + y, 0), await gereken(s)], [[200, 200], 5, [0, 5]], ayri.map((r) => r.body).join('|'));

    const d = await donmus();
    const baslik = { cookie: c.yazan, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() };
    const yolla = () => t.app().inject({ method: 'POST', url: `/api/siparisler/${String(d.s.id)}/iade-karari`, headers: baslik, payload: govde(d.satir, 2, 2) });
    assert.deepEqual([(await yolla()).statusCode, (await yolla()).statusCode, (await yerineEmirleri(d.s)).length], [200, 200, 1], 'E9');
  });

  test('E10, E11, E12: rotasız parçada emir rota bekler; yetkisiz, kapalı, stoktan ya da gönderilmeyecek kararda emir de karar da yazılmaz', async () => {
    const r = await donmus();
    await t.rotaKalksin(r.m);
    await karar(r.s, r.satir, 2, { emirAdedi: 2 });
    assert.deepEqual((await yerineEmirleri(r.s)).map((e) => [e.adet, e.bekliyor, e.durum, e.kaynak]), [[2, true, 'taslak', null]], 'E10');

    const { s, satir } = await donmus();
    const kararsiz = async () => [(await kalemi(s)).iadeler[0]!.kararlar.length, (await yerineEmirleri(s)).length];
    const satis = await t.kisi('satis');
    const yetkisiz = await kararGonder(s, satir, 2, { emirAdedi: 2 }, satis);
    assert.deepEqual([(await iadeler(s, satis)).emirAcabilir, yetkisiz.durum, yetkisiz.govde.mesaj, await kararsiz()], [false, 403, EMIR_ACMA_YETKISI, [0, 0]], 'E11');
    const baska = await donmus();
    await karar(baska.s, baska.satir, 2, {}, satis);
    const yanlis = await kararGonder(s, satir, 2, { emirAdedi: 1 });
    assert.deepEqual([yanlis.durum, yanlis.govde.mesaj, await kararsiz()], [409, YERINE_ADEDI_DEGISTI, [0, 0]]);
    const gonderilmez = await kararGonder(s, satir, 0, { emirAdedi: 2 });
    assert.deepEqual([gonderilmez.durum, gonderilmez.govde.mesaj, await kararsiz()], [400, YERINE_KARARSIZ, [0, 0]]);
    await o().sahip.sorgu("UPDATE projeler_proje SET durum = 'tamamlandi' WHERE siparis_id = $1", [s.id]);
    const projesiz = await kararGonder(s, satir, 2, { emirAdedi: 2 });
    assert.deepEqual([projesiz.durum, projesiz.govde.mesaj, (await kalemi(s)).uretim!.engel, await kararsiz()], [409, IADE_YERINE_PROJESIZ, IADE_YERINE_PROJESIZ, [0, 0]]);
    await o().sahip.sorgu("UPDATE siparisler_siparis_satiri SET karsilama = 'stok' WHERE id = $1", [s.satirlar[0]]);
    const stoktan = await kararGonder(s, satir, 2, { emirAdedi: 2 });
    assert.deepEqual([stoktan.durum, stoktan.govde.mesaj, (await kalemi(s)).uretim, await kararsiz()], [400, YERINE_URETILMEZ, null, [0, 0]], 'E12');
  });

  test('E13: sipariş kapanınca başlamamış yerine emri de iptal olur, plana alınmışı açık kalır', async () => {
    for (const [plan, beklenen] of [[false, 'iptal'], [true, 'planli']] as const) {
      const { s, satir } = await donmus();
      await karar(s, satir, 2, { emirAdedi: 2 });
      const [y] = await yerineEmirleri(s);
      if (plan) await planaAl(y!.id);
      const { kapanis } = await t.acilis(s.id);
      assert.deepEqual([kapanis!.iptalOlacak.map((x) => x.emirId), kapanis!.acikKalacak.map((x) => x.emirId)], plan ? [[], [y!.id]] : [[y!.id], []]);
      await tamam(c.yazan, 'POST', `/siparisler/${String(s.id)}/kapat`, { surum: await surum('siparisler_siparis', s.id), neden: 'Deneme', emirleriIptalEt: true });
      assert.equal((await yerineEmirleri(s))[0]!.durum, beklenen);
    }
  });

  test('E7, E21, E22: karar kalkınca ve parça müşteriye geri gidince emir durur, fazlası görünür, haber emri de yazar', async () => {
    const { s, satir } = await donmus();
    await karar(s, satir, 2, { emirAdedi: 2 });
    const [y] = await yerineEmirleri(s);
    await karar(s, satir, 0);
    const u = (await kalemi(s)).uretim!;
    assert.deepEqual([u.emirler.map((e) => [e.no, e.acik]), iadeYerineEmriFazlasi(u), (await yerineEmirleri(s))[0]!.durum], [[[y!.no, true]], 2, 'taslak']);

    const g = await donmus();
    await karar(g.s, g.satir, 2, { emirAdedi: 2 });
    const [e] = await yerineEmirleri(g.s);
    await o().sahip.sorgu("INSERT INTO bildirim_olay_acik (tur, acik) VALUES ('siparisler.iade-yerine-gonderim-dustu', true) ON CONFLICT (tur) DO UPDATE SET acik = true");
    const id = await tek("SELECT id FROM kisi WHERE kullanici_adi = 'onayci'");
    await o().vt.tx(async (db) => {
      const once = await siparisIadeleriOku(db, [g.m]);
      await iadeGeriGonderildi(db, { id }, once, once.map((x) => ({ ...x, geriGonderilen: 2 })));
    });
    const [haber] = await o().sahip.sorgu<{ metin: string }>("SELECT metin FROM bildirim_kaydi WHERE tur = 'siparisler.iade-yerine-gonderim-dustu'");
    assert.match(haber?.metin ?? '', new RegExp(`Yerine açılmış ${e!.no} duruyor`));
  });

  test('E15, E17d, E23: başka siparişin iptalini durdurmaz; ortak projede müşterisi kalemdendir; sipariş kalemine de bağlanamaz', async () => {
    const { s, satir } = await donmus();
    await karar(s, satir, 2, { emirAdedi: 2 });
    const [y] = await yerineEmirleri(s);
    const oteki = await t.siparisYaz([{ malzemeNo: await t.parca(1), miktar: '3', termin: T }]);
    await tamam(c.yazan, 'POST', `/siparisler/${String(oteki.id)}/onayla`, { surum: await surum('siparisler_siparis', oteki.id), projeId: y!.proje });
    await planaAl(y!.id);
    await tamam(c.yazan, 'POST', `/siparisler/${String(oteki.id)}/iptal`, { surum: await surum('siparisler_siparis', oteki.id), neden: 'Deneme' });
    assert.equal((await yerineEmirleri(s))[0]!.durum, 'planli');
    const sahip = await o().vt.tx((db) => emirSiparisSahipleri(db, [y!.id]));
    assert.match(JSON.stringify([...sahip]), new RegExp(`\\b${String(s.id)}\\b`));
    await assert.rejects(o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [y!.id, s.satirlar[0]]), /uretim_emri_iade_kalemsiz/);
  });

  // `tutulan`ı bir işlem tutarken karar kilitte bekler; o işlem sonra `istenen`i ister.
  const kilitteKarar = async (sec: (s: Sip, ilk: Sip) => [Sip, Sip], bekle = '') => {
    const ilk = await siparisOnayla([{ malzemeNo: await t.parca(1), miktar: '3', termin: T }]);
    const projeId = await tek('SELECT id FROM projeler_proje WHERE siparis_id = $1', [ilk.id]);
    const { s, satir } = await donmus({ projeId });
    const [tutulan, istenen] = sec(s, ilk);
    let bekleyen: ReturnType<typeof kararGonder> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM siparisler_siparis WHERE id = $1 FOR UPDATE', [tutulan.id]);
      bekleyen = kararGonder(s, satir, 2, { emirAdedi: 2 });
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      await db.sorgu(`SELECT 1 FROM siparisler_siparis WHERE id = $1 FOR UPDATE ${bekle}`, [istenen.id]);
    });
    const r = await bekleyen!;
    const acilan = await o().sahip.sorgu('SELECT adet, durum FROM uretim_emri WHERE iade_siparis_satiri_id = $1', [s.satirlar[0]]);
    assert.deepEqual([r.durum, acilan], [200, [{ adet: 2, durum: 'taslak' }]], JSON.stringify(r.govde));
  };
  test('E19: emir açılacaksa projenin öteki siparişi önce kilitlenir; beklerken kendi siparişini tutmaz', () => kilitteKarar((s, ilk) => [ilk, s], 'NOWAIT'));
  test('E19: projenin siparişlerini ters sırayla kilitleyen işlemle kilitlenince karar yinelenir, tek emir açılır', () => kilitteKarar((s, ilk) => [s, ilk]));

  test('ürün kapasite planı: yerine giden adet emri açılmamış talebi azaltmaz', async () => {
    const { m, s, satir } = await donmus();
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET miktar = 20 WHERE id = $1', [s.satirlar[0]]);
    const talep = async (): Promise<number> => {
      const u = (await tamam<UrunKapasitesiCevabi>(c.yazan, 'GET', '/plan/urun-kapasitesi')).urunler.find((x) => x.id === m);
      return u!.acilmamis.reduce((a, b) => a + b, 0);
    };
    assert.equal(await talep(), 8);
    await karar(s, satir, 2);
    await gonder(`siparis:${String(s.satirlar[0])}`);
    assert.equal(await talep(), 8);
  });

  test('serbest stok: üretilmemiş yerine emri raftan beklenmez, bitince beklenir; pencere kalemin kendi payını düşmez', async () => {
    const { m, s, satir } = await donmus();
    const bekleyen = async (iadesizSatir?: number) => (await o().vt.tx((db) => yeniIseSerbest(db, [m], iadesizSatir === undefined ? {} : { iadesizSatir }))).get(m)!.bekleyen;
    const once = await bekleyen();
    await karar(s, satir, 2);
    assert.deepEqual([await bekleyen() - once, await bekleyen(s.satirlar[0]) - once], [2, 0]);
    await karar(s, satir, 2, { emirAdedi: 2 });
    assert.equal(await bekleyen() - once, 0);
    await bitir((await yerineEmirleri(s))[0]!.id, 2);
    assert.equal(await bekleyen() - once, 2);
    await gonder(`siparis:${String(s.satirlar[0])}`);
    assert.deepEqual([await bekleyen() - once, await bekleyen(s.satirlar[0]) - once], [0, 0]);
  });

  test('serbest stok: karar kalkıp emir açık kalınca müşterinin bekleyen parçası serbest görünmez', async () => {
    const bekleyen = async (m: number) => (await o().vt.tx((db) => yeniIseSerbest(db, [m], {}))).get(m)!.bekleyen;
    const a = await donmus();
    const once = await bekleyen(a.m);
    await karar(a.s, a.satir, 2, { emirAdedi: 2 });
    await karar(a.s, a.satir, 0);
    assert.equal(await bekleyen(a.m), once);

    const b = await donmus();
    await karar(b.s, b.satir, 2);
    await gonder(`siparis:${String(b.s.satirlar[0])}`);
    assert.equal(await bekleyen(b.m), once, 'yenisi raftan gitti');
    const { satir } = await iadeAl(b.m, b.sevk, '1');
    await karar(b.s, satir, 1, { emirAdedi: 1 });
    await karar(b.s, satir, 0);
    assert.equal(await bekleyen(b.m), once);
  });

  test('serbest stok: hurdanın telafisi açılınca üretilmemiş adet iki kez sayılmaz', async () => {
    const { m, s, satir } = await donmus({ donen: 4 });
    const bekleyen = async () => (await o().vt.tx((db) => yeniIseSerbest(db, [m], {}))).get(m)!.bekleyen;
    const once = await bekleyen();
    await karar(s, satir, 4, { emirAdedi: 4 });
    const { id } = (await yerineEmirleri(s))[0]!;
    await sayimla(id, 2, 1);
    assert.equal(await bekleyen() - once, 2);
    await tamam(c.yazan, 'POST', `/adimli-emirler/${String(id)}/telafi-ac`, { adet: 1, teslim: null });
    assert.equal(await bekleyen() - once, 2);
    const kisi = await t.kullanici();
    await o().vt.tx((db) => emirBitir(db, kisi, id)); // makine sonraki denemeye boş kalır
  });

  test('rotası ayrı seçilen parti iade işaretini taşır ve kaleme bağlanmaz', async () => {
    const { m, s, satir } = await donmus({ donen: 4 });
    const { rotalar } = await tamam<{ rotalar: { id: number; standart: boolean }[] }>(c.yazan, 'POST', `/rota/urunler/${String(m)}/rotalar`, { emirTuru: 'fai' });
    const { id: revizyon } = await tamam<{ id: number }>(c.yazan, 'POST', `/rota/urunler/${String(m)}/taslak-ac`, { kaynak: { tur: 'bos' }, rotaId: rotalar.find((x) => !x.standart)!.id });
    const k = await tamam<{ surum: number }>(c.yazan, 'POST', `/rota/revizyonlar/${String(revizyon)}/kaydet`, { surum: 1, aciklama: null, adimlar: [t.adim(), t.adim()] });
    await t.yururlugeAl(revizyon, k.surum);
    await karar(s, satir, 4, { emirAdedi: 4 });
    const [ust] = await yerineEmirleri(s);
    const { ayriEmirIdleri } = await tamam<{ ayriEmirIdleri: number[] }>(c.yazan, 'POST', `/adimli-emirler/${String(ust!.id)}/partilere-dagit`, {
      surum: await surum('uretim_emri', ust!.id), partiler: [{ adet: 1, emirTuru: 'fai' }, { adet: 3 }],
    });
    assert.equal(ayriEmirIdleri.length, 1);
    const ayri = (await emirleri(s)).find((e) => e.id === ayriEmirIdleri[0])!;
    assert.deepEqual([ayri.adet, ayri.satir, ayri.iade], [1, null, s.satirlar[0]]);
    assert.deepEqual(await gereken(s), [0, 4]);
  });

  test('ayrılan parçanın kolu ve yeniden işleme partisi yerine emrinin adedine eklenmez', async () => {
    const { s, satir } = await donmus({ donen: 4 });
    await karar(s, satir, 4, { emirAdedi: 4 });
    const { id } = (await yerineEmirleri(s))[0]!;
    const { altEmirIdleri: [kol, yeniden] } = await tamam<{ altEmirIdleri: number[] }>(c.yazan, 'POST', `/adimli-emirler/${String(id)}/partilere-dagit`, {
      surum: await surum('uretim_emri', id), partiler: [{ adet: 1 }, { adet: 1 }, { adet: 2 }],
    });
    assert.deepEqual(await gereken(s), [0, 4]);
    await o().sahip.sorgu('UPDATE uretim_emri SET parca_emir_id = $2, parca_carpani = 1 WHERE id = $1', [kol, id]);
    assert.deepEqual(await gereken(s), [1, 3]);
    await o().sahip.sorgu("UPDATE uretim_emri SET emir_turu = 'rework' WHERE id = $1", [yeniden]);
    assert.deepEqual(await gereken(s), [2, 2]);
  });

  // Sıra önemli: ayar açık kalır, bu yüzden dosyanın son denemesidir.
  test('E3 lot akışı açıkken: yerine emrinin ürünü yine depoya girer ve yalnız sipariş satırından gider', async () => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', 'true', $1)", [t.yoneticiId()]);
    const { m, s, satir } = await donmus();
    await karar(s, satir, 2, { emirAdedi: 2 });
    await bitir((await yerineEmirleri(s))[0]!.id, 2);
    assert.deepEqual([(await sevkler(m)).sort(), await gereken(s)], [[['siparis', 2], ['urun', 5]], [0, 2]]);
    await gonder(`siparis:${String(s.satirlar[0])}`);
    assert.deepEqual([await sevkler(m), await gereken(s)], [[['urun', 5]], [0, 0]]);
  });
});
