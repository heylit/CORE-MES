import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoSipariseEkleCevabi } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { sahteSatisSiparisiKur } from '../sahte-satis-siparisi.ts';
import type { SahteSatisVerisi } from '../sahte-satis-siparisi.ts';
import { LOGO_OTOMATIK_ALMA_TURLERI } from '#paylasilan/sozlesme/logo.ts';
import { LOGODA_YOK_ILETISI, SATIR_BEKLIYOR, SATIS_SIPARISI_ILETILERI, SIPARISE_EKLE_ILETILERI } from './kurallar.ts';
import { SATIS_SIPARISI_TURU } from './satis-siparisi.ts';
import { senkronSirasi, turuCalistir, zamanliOtomatikAlma } from './servis.ts';

// 4763: Logo satış siparişi eksik de olsa CORE'da görünür (gerçek PostgreSQL). Köprü 127.0.0.1'deki sahte yardımcıdır. Veri uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-12-12T09:00:00.000Z');
const ACILMA = new Date('2026-11-01T06:00:00.000Z');
const GUN = 24 * 60;
const sonra = (dk: number): Date => new Date(SIMDI.getTime() + dk * 60_000);

const satir = (ref: number, code: string, ek: object = {}) => ({
  logicalRef: ref, lineNo: 1, type: 0, code, unitCode: 'ADET', quantity: 10, shippedQuantity: 0, closed: false, cancelled: false,
  price: 100, total: 1000, vatRate: 20, dueDate: '2026-12-20', dispatches: [], ...ek,
});
const siparis = (ref: number, lines: object[] | string, ek: object = {}) => ({
  logicalRef: ref, number: `ORN-EA-${String(ref)}`, date: '2026-11-28', docode: null, customerOrderNo: `ORN-PO-${String(ref)}`, arpCode: 'ORN-C-EA', status: 4,
  cancelled: false, currencyType: 0, rate: 0, grossTotal: 1000, totalDiscounts: 0, totalVat: 200, netTotal: 1000, currencyNet: 0, sourceIndex: 0,
  paymentPlan: null, project: null, modifiedAt: '2026-11-28T10:00:00.000+03:00', lines, ...ek,
});
interface Ayna {
  id: number; durum: string; nedenler: string[]; ayrilan_no: string | null; eksik_satir: number; yeniden_bak: boolean; core_id: number | null; core_no: string | null;
  satirlar: { eksik: string | null }[];
}

describe('4763 eksikli Logo satış siparişi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let veri: SahteSatisVerisi;
  let yoneticiCerezi = '';
  let acanCerezi = '';
  let acanId = 0;
  let yoneticiId = 0;
  const kod: string[] = [];
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 });
  const tur = (simdi: Date) => turuCalistir(ortam.vt, istemci(), SATIS_SIPARISI_TURU, acanId, ACILMA, simdi);
  // İşin beş saniyelik uyanışı; hiçbir türün tur sırası gelmemiştir, yalnız işaretli belgeler değerlendirilir.
  const uyan = (simdi: Date) => zamanliOtomatikAlma(ortam.vt, istemci(), () => simdi, { ...senkronSirasi(), son: new Map(LOGO_OTOMATIK_ALMA_TURLERI.map((t) => [t, simdi.getTime()])) });
  const ayna = async (ref: number): Promise<Ayna> => {
    const a = await ortam.sahip.tek<Ayna>(
      `SELECT id, durum, nedenler, ayrilan_no, eksik_satir, yeniden_bak, core_id, core_no, satirlar FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = $1`, [ref]);
    assert.ok(a !== null, `ayna satırı yok: ${String(ref)}`);
    return a;
  };
  const kalemler = (id: number | null) => ortam.sahip.sorgu<{ malzeme_no: number; miktar: string; birim_fiyat: string | null }>(
    'SELECT malzeme_no, miktar::float8::text AS miktar, birim_fiyat::float8::text AS birim_fiyat FROM siparisler_siparis_satiri WHERE siparis_id = $1 ORDER BY sira', [id]);
  const siparisSayisi = async (musteriNo: string): Promise<number> =>
    (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_siparis WHERE musteri_siparis_no = $1', [musteriNo]))!.n;
  const surumSayisi = async (id: number | null): Promise<number> =>
    (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_siparis_revizyonu WHERE siparis_id = $1', [id]))!.n;
  const istek = (yol: string, govde?: object, cerez = yoneticiCerezi) => app.inject({
    method: 'POST', url: `/api${yol}`, headers: { cookie: cerez, 'istek-kimligi': randomUUID() }, ...(govde === undefined ? {} : { payload: govde }),
  });
  const kartNo = async (stokKodu: string): Promise<number> => (await ortam.sahip.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE stok_kodu = $1', [stokKodu]))!.no;
  const logoKarti = (ref: number, k: string) => ortam.sahip.sorgu(
    "INSERT INTO logo_malzeme_karti (logical_ref, kod, ad, aktif, kart_turu, birim_seti, son_okuma) VALUES ($1, $2, 'ORN Logo kartı', true, 12, '05', now())", [ref, k]);
  const eslestir = async (ref: number, stokKodu: string): Promise<void> => {
    const c = await istek(`/malzeme-logo-kartlari/${String(ref)}/eslestir`, { stokKodu });
    assert.equal(c.statusCode, 200, c.body);
  };
  const giris = async (kullaniciAdi: string): Promise<string> => {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0] ?? '';
  };
  const firmaEkle = async (ad: string, logoCariKodu: string | null): Promise<number> => {
    const c = await istek('/musteri-tedarikci/firmalar/ekle', { ad, tur: 'musteri', ...(logoCariKodu === null ? {} : { logoCariKodu }) });
    assert.equal(c.statusCode, 200, c.body);
    return (await ortam.sahip.tek<{ id: number }>('SELECT id FROM musteri_tedarikci_firma WHERE ad = $1', [ad]))!.id;
  };
  const onayla = async (id: number | null): Promise<void> => {
    const s = await ortam.sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]);
    const c = await istek(`/siparisler/${String(id)}/onayla`, { surum: s!.surum });
    assert.equal(c.statusCode, 200, c.body);
  };
  const sipariseEkle = (ref: number, cerez?: string) => istek(`/logo/ayna/satis-siparisi/${String(ref)}/siparise-ekle`, undefined, cerez);

  before(async () => {
    ortam = await testVeritabaniKur('logoeksikli');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'ea-yonetici', parola: PAROLA }));
    yoneticiCerezi = await giris('ea-yonetici');
    const rol = await ortam.vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('gecici_ea_acan', 'gecici_ea_acan') RETURNING id");
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    for (const islem of ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku', 'projeler.yaz', 'uretim-emirleri.emir-ac']) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol!.id, islem]);
    acanId = await ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'ORN Kisi ea-acan', kullaniciAdi: 'ea-acan', parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol!.id);
      await rolAl(db, yoneticiId, id, yoneticiRolu!.id);
      return id;
    });
    acanCerezi = await giris('ea-acan');
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('EA-', 0) ON CONFLICT DO NOTHING");
    for (let i = 1; i <= 9; i += 1) {
      kod[i] = (await sahip.tek<{ stok_kodu: string }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         VALUES ($3, 'mamul', 'EA-', $4, 'aktif', $1, $2, $2) RETURNING stok_kodu`,
        [JSON.stringify({ id: `ea-${String(i)}`, com: { ad: `ORN parca ${String(i)}`, birim: 'adet' } }), yoneticiId, `ea-${String(i)}`, i]))!.stok_kodu;
    }
    await firmaEkle('ORN alici', 'ORN-C-EA');
    kopru = await sahteKopruAc();
    veri = sahteSatisSiparisiKur(kopru);
    for (const anahtar of ['logo.baglanti', 'logo.satis-siparisi-otomatik-alma']) {
      await sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id, guncelleme) VALUES ($1, 'true'::jsonb, $2, $3)
         ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = EXCLUDED.guncelleme`,
        [anahtar, acanId, ACILMA]);
    }
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('EA-1 bir satırı eksik sipariş tam satırıyla taslak açılır; eksik satır aynada sayılır, fiyatı okunamayan kalem fiyatsızdır', async () => {
    await logoKarti(9001, 'ORN-LG-A');
    veri.siparisler.push(
      siparis(601, [satir(6011, kod[1]!, { price: 0, total: 0 }), satir(6012, 'ORN-LG-A')]),
      siparis(604, [satir(6041, kod[1]!), satir(6042, 'ORN-LG-A')]),
      siparis(605, [satir(6051, 'ORN-LG-A'), satir(6052, kod[1]!)]),
    );
    await tur(SIMDI);
    const a = await ayna(601);
    assert.deepEqual([a.durum, a.eksik_satir, a.nedenler.length, a.satirlar.map((x) => x.eksik)], ['alindi', 1, 1, [null, 'CORE\'da yok']]);
    const k = await kalemler(a.core_id);
    assert.deepEqual(k, [{ malzeme_no: await kartNo(kod[1]!), miktar: '10', birim_fiyat: null }]);
    const s = await ortam.sahip.tek<{ durum: string }>('SELECT durum FROM siparisler_siparis WHERE id = $1', [a.core_id]);
    assert.equal(s?.durum, 'taslak');
  });

  test('EA-2 firması olmayan sipariş ayrılmış CORE numarasıyla bekler; sonraki tur yeni numara harcamaz, elle açılan sipariş o numarayı almaz', async () => {
    veri.siparisler.push(siparis(602, [satir(6021, kod[1]!)], { arpCode: 'ORN-C-EA2' }));
    await tur(sonra(1));
    const a = await ayna(602);
    assert.deepEqual([a.durum, a.core_id], ['salt', null]);
    assert.ok(a.ayrilan_no !== null);
    assert.equal(await siparisSayisi('ORN-PO-602'), 0);
    await tur(sonra(40));
    assert.equal((await ayna(602)).ayrilan_no, a.ayrilan_no);
    const firmaId = await firmaEkle('ORN elle', null);
    const c = await istek('/siparisler/ekle', {
      firmaId, musteriSiparisNo: 'ORN-ELLE-1', siparisTarihi: '2026-12-01', termin: '2026-12-30', kdvOrani: '20', satirlar: [{ malzemeNo: await kartNo(kod[1]!), miktar: '1', birimFiyat: '5' }],
    });
    assert.equal(c.statusCode, 200, c.body);
    const sayi = (n: string): number => Number(/(\d+)$/.exec(n)?.[1]);
    assert.equal(sayi((c.json() as { no: string }).no), sayi(a.ayrilan_no) + 1, 'arada numara harcanmadı ve ayrılmış numara verilmedi');
  });

  test('EA-3 firma CORE\'a eklenince belge işaretlenir ve sonraki uyanışta ayrılmış numarayla açılır; Logo\'ya istek gitmez', async () => {
    const no = (await ayna(602)).ayrilan_no;
    await firmaEkle('ORN ikinci', 'orn-c-ea2');
    assert.equal((await ayna(602)).yeniden_bak, true);
    const once = kopru.istekler.length;
    await uyan(sonra(41));
    const a = await ayna(602);
    assert.deepEqual([a.durum, a.core_no, a.eksik_satir, a.yeniden_bak], ['alindi', no, 0, false], JSON.stringify(a));
    assert.equal((await ortam.sahip.tek<{ no: string }>('SELECT no FROM siparisler_siparis WHERE id = $1', [a.core_id]))?.no, no);
    assert.equal(kopru.istekler.length, once);
  });

  test('EA-4 firma eşleşince çift sayım kalkanı yeniden koşar: müşteri sipariş no\'su CORE\'da olan belge açılmaz', async () => {
    veri.siparisler.push(siparis(603, [satir(6031, kod[1]!)], { arpCode: 'ORN-C-EA3' }));
    await tur(sonra(42));
    assert.equal((await ayna(603)).durum, 'salt');
    const firmaId = await firmaEkle('ORN ucuncu', null);
    const c = await istek('/siparisler/ekle', {
      firmaId, musteriSiparisNo: 'ORN-PO-603', siparisTarihi: '2026-12-01', termin: '2026-12-30', kdvOrani: '20', satirlar: [{ malzemeNo: await kartNo(kod[1]!), miktar: '1', birimFiyat: '5' }],
    });
    assert.equal(c.statusCode, 200, c.body);
    await ortam.sahip.sorgu("UPDATE musteri_tedarikci_firma SET logo_cari_kodu = 'ORN-C-EA3' WHERE id = $1", [firmaId]);
    await tur(sonra(80));
    const a = await ayna(603);
    assert.deepEqual([a.durum, a.core_id], ['bekliyor', null]);
    assert.match(a.nedenler.join(' '), /ORN-PO-603/);
    assert.equal(await siparisSayisi('ORN-PO-603'), 1);
  });

  test('EA-5 bir malzeme eşlenince onu bekleyen bütün taslak siparişler tamamlanır; ikinci değerlendirme kalem çoğaltmaz', async () => {
    await eslestir(9001, kod[2]!);
    await uyan(sonra(81));
    for (const ref of [601, 604, 605]) {
      const a = await ayna(ref);
      assert.deepEqual([a.eksik_satir, a.nedenler, a.satirlar.map((x) => x.eksik)], [0, [], [null, null]], String(ref));
      assert.deepEqual((await kalemler(a.core_id)).map((x) => x.malzeme_no), [await kartNo(kod[1]!), await kartNo(kod[2]!)], String(ref));
      assert.equal(await surumSayisi(a.core_id), 0, 'taslakta sürüm olmaz');
    }
    const iz = await ortam.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM denetim_kaydi WHERE yol = '/is/logo-senkron' AND govde->>'islem' = 'satir-ekle'");
    assert.equal(iz?.n, 3, 'uçsuz ekleme denetim kaydındadır');
    await ortam.sahip.sorgu("UPDATE logo_ayna SET eksik_satir = 1, yeniden_bak = true WHERE logo_kayit_no = 601 AND tur = 'satis-siparisi'");
    await uyan(sonra(82));
    const a = await ayna(601);
    assert.deepEqual([a.eksik_satir, (await kalemler(a.core_id)).length], [0, 2]);
  });

  test('EA-6 onaylı siparişe satır kendiliğinden girmez; "Siparişe ekle" onay yetkisi ister, yeni sürümle ekler', async () => {
    await logoKarti(9002, 'ORN-LG-B');
    veri.siparisler.push(siparis(606, [satir(6061, kod[1]!), satir(6062, 'ORN-LG-B')]));
    await tur(sonra(90));
    const id = (await ayna(606)).core_id;
    await onayla(id);
    assert.equal((await sipariseEkle(606)).statusCode, 409, 'eksiği giderilmemiş satır eklenmez');
    await eslestir(9002, kod[3]!);
    await uyan(sonra(91));
    const a = await ayna(606);
    assert.deepEqual([a.eksik_satir, a.satirlar.map((x) => x.eksik)], [1, [null, SATIR_BEKLIYOR]]);
    assert.equal((await kalemler(id)).length, 1);
    assert.equal((await sipariseEkle(606, acanCerezi)).statusCode, 403);
    const c = await sipariseEkle(606);
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual([(c.json() as LogoSipariseEkleCevabi).eklenen, (c.json() as LogoSipariseEkleCevabi).eksikSatir], [1, 0]);
    assert.deepEqual((await kalemler(id)).map((x) => x.malzeme_no), [await kartNo(kod[1]!), await kartNo(kod[3]!)]);
    assert.equal(await surumSayisi(id), 1);
    assert.equal((await ayna(606)).eksik_satir, 0);
    const tahsilat = await ortam.sahip.tek<{ tutar: string }>('SELECT tutar::float8::text AS tutar FROM finans_beklenen_tahsilat WHERE siparis_id = $1', [id]);
    assert.equal(tahsilat?.tutar, '2400', 'beklenen tahsilat yeni toplamla (2 x 1000 + KDV)');
    const ikinci = await sipariseEkle(606);
    assert.equal(ikinci.statusCode, 409);
    assert.match(ikinci.body, new RegExp(SIPARISE_EKLE_ILETILERI.eksikYok));
  });

  test('EA-7 senkron ile "Siparişe ekle" aynı anda koşarsa satır bir kez eklenir', async () => {
    await logoKarti(9003, 'ORN-LG-C');
    veri.siparisler.push(siparis(607, [satir(6071, kod[1]!), satir(6072, 'ORN-LG-C')]));
    await tur(sonra(100));
    await eslestir(9003, kod[4]!);
    const [u, c] = await Promise.all([uyan(sonra(101)), sipariseEkle(607)]);
    assert.equal(u, undefined);
    assert.ok([200, 409].includes(c.statusCode), c.body);
    const a = await ayna(607);
    assert.deepEqual([a.eksik_satir, (await kalemler(a.core_id)).length], [0, 2]);
  });

  test('EA-8 hiç tam satırı olmayan belge bekler; tur ile eşleştirme aynı anda koşarsa tek sipariş, tek numara', async () => {
    await logoKarti(9004, 'ORN-LG-D');
    veri.siparisler.push(siparis(608, [satir(6081, 'ORN-LG-D')]));
    await tur(sonra(110));
    const no = (await ayna(608)).ayrilan_no;
    assert.ok(no !== null);
    await Promise.all([tur(sonra(150)), eslestir(9004, kod[5]!), uyan(sonra(150))]);
    await uyan(sonra(151));
    const a = await ayna(608);
    assert.deepEqual([a.durum, a.core_no], ['alindi', no], JSON.stringify(a));
    assert.equal(await siparisSayisi('ORN-PO-608'), 1);
  });

  test('EA-9 kapanmış siparişe satır eklenmez, nedeni yazar', async () => {
    await logoKarti(9005, 'ORN-LG-E');
    veri.siparisler.push(siparis(609, [satir(6091, kod[1]!), satir(6092, 'ORN-LG-E')]));
    await tur(sonra(160));
    const id = (await ayna(609)).core_id;
    const s = await ortam.sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]);
    const c = await istek(`/siparisler/${String(id)}/iptal`, { surum: s!.surum, neden: 'ORN deneme' });
    assert.equal(c.statusCode, 200, c.body);
    await eslestir(9005, kod[6]!);
    await uyan(sonra(161));
    const a = await ayna(609);
    assert.deepEqual([a.eksik_satir, (await kalemler(id)).length], [1, 1]);
    assert.match(a.nedenler.join(' '), /^Kapanmış ya da iptal/);
  });

  test('EA-10 kişinin elle eklediği aynı kalem Logo satırına bağlanır, ikinci kez eklenmez; miktarı farklıysa bekler', async () => {
    await logoKarti(9006, 'ORN-LG-F');
    veri.siparisler.push(
      siparis(610, [satir(6101, kod[1]!), satir(6102, 'ORN-LG-F')]),
      siparis(611, [satir(6111, kod[1]!), satir(6112, 'ORN-LG-F')]),
    );
    await tur(sonra(170));
    const elleEkle = async (ref: number, miktar: number) => ortam.sahip.sorgu(
      'INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar) VALUES ($1, 2, $2, $3)', [(await ayna(ref)).core_id, await kartNo(kod[7]!), miktar]);
    await elleEkle(610, 10);
    await elleEkle(611, 4);
    await eslestir(9006, kod[7]!);
    await uyan(sonra(171));
    const ayni = await ayna(610);
    assert.deepEqual([ayni.eksik_satir, (await kalemler(ayni.core_id)).length], [0, 2]);
    const farkli = await ayna(611);
    assert.deepEqual([farkli.eksik_satir, (await kalemler(farkli.core_id)).length], [1, 2]);
    assert.match(farkli.nedenler.join(' '), /elle eklenmiş, miktarı farklı/);
  });

  test('EA-11 30 günü geçmiş bekleyen belge günde bir denenir; anahtardan önceki belgeler sırayı doldurmaz, numara almaz', async () => {
    veri.siparisler.push(siparis(612, [satir(6121, kod[1]!)], { status: 1 }), siparis(590, [satir(5901, kod[1]!)], { date: '2026-10-31' }));
    await tur(sonra(180));
    assert.deepEqual([(await ayna(612)).nedenler, (await ayna(612)).ayrilan_no !== null], [[SATIS_SIPARISI_ILETILERI.oneri], true]);
    const gecmis = await ayna(590);
    assert.deepEqual([gecmis.durum, gecmis.ayrilan_no], ['salt', null]);
    await ortam.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, durum, nedenler, ilk_gorulme, son_deneme)
       SELECT tur, firma, donem, 700000 + n, 'ORN-G-' || n, '2026-10-01', 'salt', '{}', $1, $1 FROM logo_ayna, generate_series(1, 600) n WHERE tur = 'satis-siparisi' AND logo_kayit_no = 612`,
      [sonra(-10 * GUN)]);
    await ortam.sahip.sorgu("UPDATE logo_ayna SET ilk_gorulme = $1 WHERE tur = 'satis-siparisi' AND logo_kayit_no = 612", [sonra(-40 * GUN)]);
    veri.siparisler.find((o) => o['logicalRef'] === 612)!['status'] = 4;
    await tur(sonra(240));
    assert.equal((await ayna(612)).durum, 'salt', '30 günden sonra günde bir');
    // 600 satır Logo listesinde yok; tam okuma onları silmesin diye tur bir günden az sonra koşar, belgenin son denemesi geriye alınır.
    await ortam.sahip.sorgu("UPDATE logo_ayna SET son_deneme = $1 WHERE tur = 'satis-siparisi' AND logo_kayit_no = 612", [sonra(-GUN)]);
    await tur(sonra(250));
    assert.equal((await ayna(612)).durum, 'alindi');
    await ortam.sahip.sorgu("DELETE FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no > 700000");
  });

  test('EA-12 içeriği okunamayan belge numara almaz; öneri belgesi Logo\'da iptal edilince "iptal" olur ve numarası kalır', async () => {
    veri.siparisler.push(siparis(613, 'bozuk'), siparis(614, [satir(6141, kod[1]!)], { status: 1 }));
    await tur(sonra(260));
    const bozuk = await ayna(613);
    assert.deepEqual([bozuk.durum, bozuk.ayrilan_no], ['hata', null]);
    const no = (await ayna(614)).ayrilan_no;
    assert.ok(no !== null);
    veri.siparisler.find((o) => o['logicalRef'] === 614)!['cancelled'] = true;
    await tur(sonra(300));
    const a = await ayna(614);
    assert.deepEqual([a.durum, a.ayrilan_no, a.core_id], ['iptal', no, null]);
  });

  test('EA-12b Logo listesinden kalkan belge: numara ayrılmışsa "iptal" olur, ayrılmamışsa aynadan silinir', async () => {
    veri.siparisler.push(siparis(615, [satir(6151, kod[1]!)], { status: 1 }));
    await tur(sonra(310));
    const no = (await ayna(615)).ayrilan_no;
    assert.ok(no !== null);
    for (const ref of [613, 615]) veri.siparisler.splice(veri.siparisler.findIndex((o) => o['logicalRef'] === ref), 1);
    await tur(sonra(2 * GUN));
    const a = await ayna(615);
    assert.deepEqual([a.durum, a.ayrilan_no, a.nedenler], ['iptal', no, [LOGODA_YOK_ILETISI]]);
    assert.equal(await ortam.sahip.tek("SELECT 1 FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = 613"), null);
  });

  test('EA-13 ayrılmış numara tür başına tekildir', async () => {
    const no = (await ayna(614)).ayrilan_no;
    const yaz = (tur2: string, ref: number) => ortam.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, durum, nedenler, ilk_gorulme, son_deneme, ayrilan_no) VALUES ($1, 1, 1, $2, 'ORN-X', '2026-12-01', 'salt', '{}', now(), now(), $3)`,
      [tur2, ref, no]);
    await assert.rejects(yaz('satis-siparisi', 800001), /logo_ayna_ayrilan_no_tek/);
    await yaz('satin-alma-siparisi', 800001);
  });

  test('EA-14 senkron kapalıyken "Siparişe ekle" nedeniyle reddedilir, işaretli belge değerlendirilmez', async () => {
    await ortam.sahip.sorgu("UPDATE ayar SET deger = 'false'::jsonb WHERE anahtar = 'logo.satis-siparisi-otomatik-alma'");
    const c = await sipariseEkle(611);
    assert.equal(c.statusCode, 409);
    assert.match(c.body, /senkronu kapalı/);
    await ortam.sahip.sorgu("UPDATE logo_ayna SET yeniden_bak = true WHERE tur = 'satis-siparisi' AND logo_kayit_no = 611");
    await uyan(sonra(2 * GUN + 10));
    assert.equal((await ayna(611)).yeniden_bak, true);
  });

  test('EA-15 Logo\'ya yazma isteği gitmez', () => {
    assert.deepEqual(kopru.istekler.filter((i) => i.yontem !== 'GET').map((i) => i.yol), []);
  });
});
