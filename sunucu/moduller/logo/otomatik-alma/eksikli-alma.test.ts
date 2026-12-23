import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoSipariseEkleCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { BirlesikSiparisCevabi, BirlesikSiparisSatiri, LogoBelgeAyrintisiCevabi, SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { sahteSatisSiparisiKur } from '../sahte-satis-siparisi.ts';
import type { SahteSatisVerisi } from '../sahte-satis-siparisi.ts';
import { sahteDegisenlerKur, type SahteDegisenler } from '../sahte-degisenler.ts';
import { LOGO_OTOMATIK_ALMA_TURLERI } from '#paylasilan/sozlesme/logo.ts';
import { LOGODA_YOK_ILETISI, SATIR_BEKLIYOR, SATIR_FIYATSIZ, SATIS_SIPARISI_ILETILERI, SIPARISE_EKLE_ILETILERI } from './kurallar.ts';
import { SATIS_SIPARISI_TURU } from './satis-siparisi.ts';
import { senkronSirasi, turuCalistir, zamanliOtomatikAlma } from './servis.ts';
import { aynaKaydi, icerikYaz } from './sorgular.ts';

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
  let deg: SahteDegisenler;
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
    for (let i = 1; i <= 14; i += 1) {
      kod[i] = (await sahip.tek<{ stok_kodu: string }>(
        `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
         VALUES ($3, 'mamul', 'EA-', $4, 'aktif', $1, $2, $2) RETURNING stok_kodu`,
        [JSON.stringify({ id: `ea-${String(i)}`, com: { ad: `ORN parca ${String(i)}`, birim: 'adet' } }), yoneticiId, `ea-${String(i)}`, i]))!.stok_kodu;
    }
    await firmaEkle('ORN alici', 'ORN-C-EA');
    kopru = await sahteKopruAc();
    veri = sahteSatisSiparisiKur(kopru);
    deg = sahteDegisenlerKur(kopru);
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
    const emirler = () => ortam.sahip.sorgu<{ id: number; malzeme_no: number; durum: string; surum: number }>(
      'SELECT e.id, k.malzeme_no, e.durum, e.surum FROM uretim_emri e JOIN siparisler_siparis_satiri k ON k.id = e.siparis_satiri_id WHERE k.siparis_id = $1 ORDER BY e.id', [id]);
    const [eski] = await emirler();
    const iptal = await istek(`/adimli-emirler/${String(eski!.id)}/iptal`, { surum: eski!.surum });
    assert.equal(iptal.statusCode, 200, iptal.body);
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
    assert.deepEqual((await emirler()).map((e) => [e.malzeme_no, e.durum]), [[await kartNo(kod[1]!), 'iptal'], [await kartNo(kod[3]!), 'taslak']], 'iptal edilen emir yeniden açılmaz');
    const tahsilat = await ortam.sahip.tek<{ tutar: string }>('SELECT tutar::float8::text AS tutar FROM finans_beklenen_tahsilat WHERE siparis_id = $1', [id]);
    assert.equal(tahsilat?.tutar, '2400', 'beklenen tahsilat yeni toplamla (2 x 1000 + KDV)');
    const ikinci = await sipariseEkle(606);
    assert.equal(ikinci.statusCode, 409);
    assert.match(ikinci.body, new RegExp(SIPARISE_EKLE_ILETILERI.eksikYok));
  });

  test('EA-6b onaylı siparişte Logo fiyatı olmayan satır kendi nedeniyle bekler, fiyatı olan eklenir', async () => {
    await logoKarti(9050, 'ORN-LG-P');
    await logoKarti(9051, 'ORN-LG-R');
    veri.siparisler.push(siparis(650, [satir(6501, kod[1]!), satir(6502, 'ORN-LG-P', { price: 0, total: 0 }), satir(6503, 'ORN-LG-R')]));
    await tur(sonra(92));
    const id = (await ayna(650)).core_id;
    await onayla(id);
    await eslestir(9050, kod[10]!);
    await eslestir(9051, kod[11]!);
    await uyan(sonra(93));
    assert.deepEqual((await ayna(650)).satirlar.map((x) => x.eksik), [null, SATIR_FIYATSIZ, SATIR_BEKLIYOR]);
    const c = await sipariseEkle(650);
    assert.equal(c.statusCode, 200, c.body);
    const r = c.json() as LogoSipariseEkleCevabi;
    assert.deepEqual([r.eklenen, r.eksikSatir, r.nedenler], [1, 1, ['Malzeme ORN-LG-P: Logo\'da fiyatı yok; onaylı siparişe fiyatsız satır eklenmez.']]);
    assert.deepEqual((await kalemler(id)).map((x) => x.malzeme_no), [await kartNo(kod[1]!), await kartNo(kod[11]!)]);
  });

  test('EA-6c "Siparişe ekle" aynı projede onayı geri alınmış başka siparişin emrini bağlamaz, iptal etmez', async () => {
    await logoKarti(9052, 'ORN-LG-U');
    veri.siparisler.push(siparis(651, [satir(6511, kod[1]!), satir(6512, 'ORN-LG-U')]), siparis(652, [satir(6521, kod[2]!)]));
    await tur(sonra(94));
    const [id, oteki] = [(await ayna(651)).core_id, (await ayna(652)).core_id];
    await onayla(id);
    const surum = async (no: number | null) => (await ortam.sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [no]))!.surum;
    const projeId = (await ortam.sahip.tek<{ p: number }>('SELECT proje_id AS p FROM siparisler_siparis WHERE id = $1', [id]))!.p;
    await onayla(oteki);
    await ortam.sahip.sorgu('UPDATE uretim_emri e SET proje_id = $1 FROM siparisler_siparis_satiri k WHERE k.id = e.siparis_satiri_id AND k.siparis_id = $2', [projeId, oteki]);
    const g = await istek(`/siparisler/${String(oteki)}/onay-geri-al`, { surum: await surum(oteki), neden: 'ORN yeniden bakılacak' });
    assert.equal(g.statusCode, 200, g.body);
    const cozulmus = () => ortam.sahip.sorgu<{ id: number; durum: string; surum: number }>('SELECT id, durum, surum FROM uretim_emri WHERE proje_id = $1 AND siparis_satiri_id IS NULL ORDER BY id', [projeId]);
    const once = await cozulmus();
    assert.deepEqual(once.map((e) => e.durum), ['taslak']);
    await eslestir(9052, kod[14]!);
    await uyan(sonra(95));
    assert.equal((await sipariseEkle(651)).statusCode, 200);
    assert.deepEqual(await cozulmus(), once);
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

  // S2: sipariş listesi, gerçek siparişler ile bekleyen Logo belgelerini birlikte verir.
  const oku = <T>(yol: string, cerez = yoneticiCerezi): Promise<{ kod: number; govde: T }> =>
    app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } }).then((c) => ({ kod: c.statusCode, govde: c.json() as T }));
  const liste = async (sorgu: string, cerez?: string): Promise<BirlesikSiparisCevabi> => {
    const c = await oku<BirlesikSiparisCevabi>(`/siparisler/birlesik?${sorgu}`, cerez);
    assert.equal(c.kod, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const noTam = (s: BirlesikSiparisSatiri): string => s.no ?? (s.kaynak === 'logo' ? s.logoNo : '');
  const kume = (c: BirlesikSiparisCevabi, deger: string): number => c.kumeler.find((k) => k.deger === deger)!.sayi;

  test('BL-1 bekleyen belge siparişlerle aynı listede CORE numarasıyla: sıralama ve sayfalama bütün listede, senkron öncesi yalnız sayıdır', async () => {
    await logoKarti(9010, 'ORN-LG-K');
    veri.siparisler.push(
      siparis(620, [satir(6201, kod[1]!), satir(6202, 'ORN-LG-K')], { arpCode: 'ORN-C-YOK', customerOrderNo: 'ORN-BL-620' }),
      siparis(621, [satir(6211, kod[1]!, { price: 0, total: 0 }), satir(6212, 'ORN-LG-K')], { customerOrderNo: 'ORN-BL-621' }),
      siparis(622, [satir(6221, kod[1]!)], { status: 1, customerOrderNo: 'ORN-BL-622' }),
      siparis(623, [satir(6231, kod[1]!, { dueDate: null })], { arpCode: 'ORN-C-TRM', customerOrderNo: 'ORN-TRM-623' }),
    );
    await tur(sonra(2 * GUN + 1));
    const hepsi = await liste('sayfaBoyu=200&sirala=no&yon=artan');
    assert.deepEqual(hepsi.satirlar.map(noTam), [...hepsi.satirlar.map(noTam)].sort(), 'numara sırası iki kaynakta tek sıradır');
    const a = hepsi.satirlar.find((s) => s.kaynak === 'logo' && s.logoKayitNo === 620);
    assert.ok(a?.kaynak === 'logo');
    assert.deepEqual([a.no, a.hal, a.coreFirma, a.eksik], [
      (await ayna(620)).ayrilan_no, 'eksik', null, { malzeme: 1, satir: 0, eklenecek: 0, fiyat: 0, firma: true, termin: false, diger: false, logodaDegisti: false },
    ]);
    assert.deepEqual([a.termin, a.paraBirimi], ['2026-12-20', 'TRY'], 'termini Logo satırından');
    const b = hepsi.satirlar.find((s) => s.kaynak === 'core' && s.musteriSiparisNo === 'ORN-BL-621');
    assert.deepEqual(b?.eksik, { malzeme: 1, satir: 0, eklenecek: 0, fiyat: 1, firma: false, termin: false, diger: false, logodaDegisti: false });
    const tam = hepsi.satirlar.find((s) => s.kaynak === 'core' && s.musteriSiparisNo === 'ORN-PO-602');
    assert.equal(tam?.eksik, null);
    assert.equal(hepsi.satirlar.some((s) => s.kaynak === 'logo' && s.logoKayitNo === 590), false);
    assert.equal(hepsi.senkronOncesi, 1);
    const fazla = await liste('fazla=evet');
    assert.deepEqual([fazla.satirlar, fazla.kumeler.map((k) => k.sayi)], [[], [0, 0, 0]], 'sipariş olmamış belgenin sevki yoktur, fazla süzgecine girmez');
    const sayfalar: string[] = [];
    for (let s = 1; (s - 1) * 5 < hepsi.toplam!; s += 1) sayfalar.push(...(await liste(`sayfa=${String(s)}&sayfaBoyu=5&sirala=no&yon=artan`)).satirlar.map(noTam));
    assert.deepEqual(sayfalar, hepsi.satirlar.map(noTam));
    for (const yon of ['artan', 'azalan']) {
      const t = (await liste(`sayfaBoyu=200&sirala=termin&yon=${yon}`)).satirlar.map((s) => s.termin);
      const dolu = t.filter((x) => x !== null);
      assert.ok(dolu.length < t.length, 'termini olmayan belge de listede');
      assert.deepEqual(t, [...(yon === 'artan' ? [...dolu].sort() : [...dolu].sort().reverse()), ...t.filter((x) => x === null)], `iki kaynak tek sırada, terminsiz sonda (${yon})`);
    }
  });

  test('BL-2 çipler ve durum sekmesi: eksiği olan, öneri, çift sayım; bekleyen belge taslak ya da onaylı sekmesinde yoktur', async () => {
    const eksik = await liste('sayfaBoyu=200&kume=eksik');
    assert.equal(eksik.toplam, kume(eksik, 'eksik'));
    const refler = eksik.satirlar.map((s) => (s.kaynak === 'logo' ? s.logoKayitNo : s.musteriSiparisNo));
    assert.ok(refler.includes(620) && refler.includes('ORN-BL-621'));
    assert.equal(refler.includes(622), false, 'satırı ve firması tam öneri "eksiği olan" değildir');
    assert.equal(refler.includes('ORN-PO-602'), false);
    assert.ok(eksik.satirlar.every((s) => s.eksik !== null));
    const oneri = await liste('sayfaBoyu=200&kume=oneri');
    assert.deepEqual(oneri.satirlar.map((s) => (s.kaynak === 'logo' ? [s.logoKayitNo, s.hal] : null)), [[622, 'oneri']]);
    const cift = await liste('sayfaBoyu=200&kume=cift-sayim');
    assert.deepEqual(cift.satirlar.map((s) => (s.kaynak === 'logo' ? [s.logoKayitNo, s.no] : null)), [[603, (await ayna(603)).ayrilan_no]]);
    for (const durum of ['taslak', 'onayli', 'kapandi']) assert.ok((await liste(`sayfaBoyu=200&durum=${durum}`)).satirlar.every((s) => s.kaynak === 'core' && s.durum === durum));
    assert.ok((await liste('sayfaBoyu=200&arsiv=evet')).satirlar.every((s) => s.kaynak === 'core'));
    const iptal = (await liste('sayfaBoyu=200&durum=iptal')).satirlar.map((s) => (s.kaynak === 'logo' ? s.logoKayitNo : 'core'));
    assert.deepEqual([...iptal].sort(), [614, 615, 'core']);
  });

  test('BL-3 arama ve firma süzgeci iki kaynakta: CORE ve Logo numarası, cari, müşteri sipariş no, kalem kodu', async () => {
    const no = (await ayna(620)).ayrilan_no!;
    for (const ara of [no, 'ORN-EA-620', 'orn-c-yok', 'ORN-BL-620']) {
      assert.deepEqual((await liste(`ara=${encodeURIComponent(ara)}`)).satirlar.map((s) => (s.kaynak === 'logo' ? s.logoKayitNo : s.no)), [620], ara);
    }
    assert.deepEqual((await liste('ara=ORN-BL-62&sirala=no')).satirlar.map((s) => s.kaynak), ['logo', 'core', 'logo']);
    assert.ok((await liste('sayfaBoyu=200&ara=orn-lg-k')).satirlar.some((s) => s.kaynak === 'logo' && s.logoKayitNo === 620), 'kalem kodu');
    const firmaId = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM musteri_tedarikci_firma WHERE ad = 'ORN alici'"))!.id;
    const f = (await liste(`sayfaBoyu=200&firmaId=${String(firmaId)}`)).satirlar;
    assert.ok(f.some((s) => s.kaynak === 'logo' && s.logoKayitNo === 622));
    assert.ok(f.every((s) => (s.kaynak === 'logo' ? s.coreFirma?.id : s.firmaId) === firmaId));
  });

  test('BL-4 fiyatı görmeyen tutarı ve "fiyatı eksik"i görmez; sipariş okuma yetkisi olmayan listeyi ve belgeyi okuyamaz', async () => {
    const rol = async (islemler: string[], ad: string): Promise<string> => {
      const r = await ortam.vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad}`]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [r!.id, i]);
      const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await ortam.vt.tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `ORN Kisi ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, yoneticiId, id, r!.id);
        await rolAl(db, yoneticiId, id, yoneticiRolu!.id);
      });
      return giris(ad);
    };
    const fiyatsiz = await rol(['siparisler.oku'], 'ea_okuyan');
    const acilmis = (await ayna(621)).core_id;
    const satirlar = (await liste('ara=ORN-BL-62&sirala=no', fiyatsiz)).satirlar;
    assert.deepEqual(satirlar.map((s) => (s.kaynak === 'logo' ? [s.net, s.kalemler[0]?.birimFiyat] : [s.genelToplam, s.kalemler?.[0]?.birimFiyat])), [[null, null], [null, null], [null, null]]);
    assert.equal(satirlar[1]?.eksik?.fiyat, 0);
    const kalan = (cerez?: string) => oku<SiparisinLogoEksigiCevabi>(`/logo/ayna/satis-siparisi/siparis/${String(acilmis)}/eksik`, cerez);
    assert.deepEqual([(await kalan()).govde.eksik?.paraBirimi, (await kalan(fiyatsiz)).govde.eksik?.paraBirimi], ['TRY', null]);
    const baska = await rol(['satin-alma.oku'], 'ea_baska');
    for (const yol of ['/siparisler/birlesik', '/logo/ayna/satis-siparisi/620/belge', `/logo/ayna/satis-siparisi/siparis/${String(acilmis)}/eksik`]) {
      assert.equal((await oku(yol, baska)).kod, 403, yol);
    }
  });

  test('BL-5 tek belge: bekleyen belge kalemleriyle, sipariş olmuşsa siparişin kimliğiyle; açılmış siparişin Logo\'da kalan satırları', async () => {
    const b = (await oku<LogoBelgeAyrintisiCevabi>('/logo/ayna/satis-siparisi/620/belge')).govde;
    assert.deepEqual([b.siparisId, b.belge?.logoNo, b.belge?.kalemler.map((k) => k.eksik)], [null, 'ORN-EA-620', [null, 'CORE\'da yok']]);
    const acik = await ayna(621);
    assert.deepEqual((await oku('/logo/ayna/satis-siparisi/621/belge')).govde, { siparisId: acik.core_id, belge: null });
    const e = (await oku<SiparisinLogoEksigiCevabi>(`/logo/ayna/satis-siparisi/siparis/${String(acik.core_id)}/eksik`)).govde.eksik;
    assert.deepEqual([e?.logoKayitNo, e?.satirlar.map((k) => k.kod), e?.ozet.malzeme], [621, ['ORN-LG-K'], 1]);
    assert.equal((await oku<SiparisinLogoEksigiCevabi>(`/logo/ayna/satis-siparisi/siparis/${String((await ayna(602)).core_id)}/eksik`)).govde.eksik, null);
    assert.equal((await oku('/logo/ayna/satis-siparisi/999999/belge')).kod, 404);
  });

  test('BL-6 anahtar kapatılıp yeniden açılsa da numarası ayrılmış belge listede kalır ve tamamlanınca açılır', async () => {
    const yeniden = sonra(2 * GUN + 2);
    const no = (await ayna(622)).ayrilan_no;
    await ortam.sahip.sorgu("UPDATE ayar SET guncelleme = $1 WHERE anahtar = 'logo.satis-siparisi-otomatik-alma'", [yeniden]);
    assert.ok((await liste('sayfaBoyu=200&kume=oneri')).satirlar.some((s) => s.kaynak === 'logo' && s.logoKayitNo === 622));
    veri.siparisler.find((o) => o['logicalRef'] === 622)!['status'] = 4;
    await turuCalistir(ortam.vt, istemci(), SATIS_SIPARISI_TURU, acanId, yeniden, sonra(2 * GUN + 40));
    const a = await ayna(622);
    assert.deepEqual([a.durum, a.core_no], ['alindi', no], JSON.stringify(a));
    await ortam.sahip.sorgu("UPDATE ayar SET guncelleme = $1 WHERE anahtar = 'logo.satis-siparisi-otomatik-alma'", [ACILMA]);
  });

  test('BL-7 firma bağlanınca belge, yeniden değerlendirme beklenmeden firması belli görünür: "CORE\'da yok" nedeni ve firma eksiği düşer', async () => {
    const belge = async () => (await oku<LogoBelgeAyrintisiCevabi>('/logo/ayna/satis-siparisi/620/belge')).govde.belge;
    assert.match((await belge())!.nedenler.join(' '), /Logo cari ORN-C-YOK/);
    const firmaId = await firmaEkle('ORN dorduncu', 'ORN-C-YOK');
    const b = (await belge())!;
    assert.deepEqual([b.coreFirma, b.eksik.firma, b.eksik.malzeme], [{ id: firmaId, ad: 'ORN dorduncu' }, false, 1]);
    assert.doesNotMatch(b.nedenler.join(' '), /Logo cari ORN-C-YOK/);
  });

  // Terminsiz sipariş (S3): 640 termini hiç yok, 641 bütün terminleri sipariş tarihinden önce.
  const tarih = (sql: string, id: number | null) => ortam.sahip.tek<{ t: string | null; bagli: boolean }>(sql, [id]);
  const projeBitisi = (id: number | null) => tarih("SELECT to_char(p.bitis, 'YYYY-MM-DD') AS t, p.bitis_bagli AS bagli FROM projeler_proje p WHERE p.siparis_id = $1 AND p.kod = 'ORN-PRJ-640'", id);
  const emirTeslimi = (id: number | null) => tarih("SELECT to_char(e.teslim, 'YYYY-MM-DD') AS t, e.teslim_bagli AS bagli FROM uretim_emri e JOIN siparisler_siparis_satiri k ON k.id = e.siparis_satiri_id WHERE k.siparis_id = $1", id);
  const tahsilat = (id: number | null) => ortam.sahip.tek<{ sevk: string }>("SELECT to_char(sevk_tarihi, 'YYYY-MM-DD') AS sevk FROM finans_beklenen_tahsilat WHERE siparis_id = $1", [id]);

  test('TS-1 termini olmayan ya da sipariş tarihinden önce olan sipariş termini boş açılır; listede eksiği "termin"dir ve iki yönde de sonda durur', async () => {
    veri.siparisler.push(
      siparis(640, [satir(6401, kod[1]!, { dueDate: null })]),
      siparis(641, [satir(6411, kod[1]!, { dueDate: '2026-11-01' })]),
      siparis(642, [satir(6421, kod[1]!, { dueDate: null }), satir(6422, kod[2]!)]),
    );
    await tur(sonra(2 * GUN + 41));
    const [yok, once, birinde] = [await ayna(640), await ayna(641), await ayna(642)];
    assert.deepEqual([yok.durum, once.durum, birinde.durum], ['alindi', 'alindi', 'alindi'], JSON.stringify([yok, once, birinde]));
    const terminler = await ortam.sahip.sorgu<{ t: string | null; logo_terminsiz: boolean }>(
      "SELECT to_char(termin, 'YYYY-MM-DD') AS t, logo_terminsiz FROM siparisler_siparis WHERE id = ANY($1::int[]) ORDER BY id", [[yok.core_id, once.core_id, birinde.core_id]]);
    assert.deepEqual(terminler, [{ t: null, logo_terminsiz: true }, { t: null, logo_terminsiz: true }, { t: '2026-12-20', logo_terminsiz: false }]);
    const eksik = (await liste('sayfaBoyu=200&kume=eksik')).satirlar;
    const satiri = eksik.find((s) => s.kaynak === 'core' && s.id === yok.core_id);
    assert.deepEqual([satiri?.eksik?.termin, satiri?.eksik?.malzeme, eksik.some((s) => s.kaynak === 'core' && s.id === birinde.core_id)], [true, 0, false]);
    for (const yon of ['artan', 'azalan']) {
      const sira = (await liste(`sayfaBoyu=200&sirala=termin&yon=${yon}`)).satirlar.map((s) => s.termin);
      assert.ok(sira.indexOf(null) > 0 && sira.slice(sira.indexOf(null)).every((t) => t === null), yon);
    }
    const ham = (await oku<{ satirlar: { termin: string | null }[] }>('/siparisler?sayfaBoyu=200&sirala=termin&yon=azalan')).govde.satirlar;
    assert.ok(ham[0]!.termin !== null && ham.at(-1)!.termin === null);
  });

  test('TS-2 onaylanan terminsiz sipariş: emir teslimsiz, siparişten açılan proje bitişsiz ama bağlıdır, tahsilat yazılmaz, gecikmiş ya da yaklaşan sayılmaz, okuyan bütün ekranlar açılır', async () => {
    const id = (await ayna(640)).core_id;
    interface Ozet { yaklasanTermin: number; gecikenSiparis: number }
    const ozet = async () => { const o = (await oku<Ozet>('/siparisler/ozet')).govde; return [o.yaklasanTermin, o.gecikenSiparis]; };
    const dagilim = async () => (await oku<{ araliklar?: unknown }>('/siparisler/termin-dagilimi')).govde;
    const [ozetOnce, dagilimOnce] = [await ozet(), await dagilim()];
    await onayla(id);
    const proje = await istek(`/projeler/siparisten/${String(id)}/ac`, { kod: 'ORN-PRJ-640', ad: 'ORN terminsiz', baslangic: null, bitis: null, aciklama: null });
    assert.equal(proje.statusCode, 200, proje.body);
    assert.deepEqual([await emirTeslimi(id), await projeBitisi(id)], [{ t: null, bagli: true }, { t: null, bagli: true }]);
    const emir = (await ortam.sahip.tek<{ id: number; surum: number }>('SELECT e.id, e.surum FROM uretim_emri e JOIN siparisler_siparis_satiri k ON k.id = e.siparis_satiri_id WHERE k.siparis_id = $1', [id]))!;
    const bagla = await istek(`/adimli-emirler/${String(emir.id)}/teslim-bagla`, { surum: emir.surum });
    assert.deepEqual([bagla.statusCode, /termini boş/.test(bagla.body)], [409, true], bagla.body);
    assert.equal(await tahsilat(id), null);
    assert.deepEqual([await ozet(), await dagilim()], [ozetOnce, dagilimOnce]);
    const projeId = (await ortam.sahip.tek<{ p: number }>('SELECT proje_id AS p FROM siparisler_siparis WHERE id = $1', [id]))!.p;
    const yollar = [
      `/siparisler/${String(id)}`, `/akis/siparisler/${String(id)}`, `/akis/siparis-asamalari?idler=${String(id)}`, `/projeler/siparis/${String(id)}`, `/projeler/${String(projeId)}`,
      `/projeler/${String(projeId)}/siparis-kalemleri`, '/projeler/siparis-secenekleri?ara=', `/proje-maliyet/${String(projeId)}`, '/siparisler?durum=onayli&sayfaBoyu=200',
      '/sevkiyat/tum-isler?baslangic=2026-01-01&bitis=2027-12-31', '/siparisler/teslim-performansi?baslangic=2026-01-01&bitis=2027-12-31', '/takvim?baslangic=2026-12-01&bitis=2026-12-31',
      '/takvim/gecikenler', '/plan', '/plan/plan-sagligi', '/plan/analiz', '/plan/mrp-ihtiyaci', '/satin-alma-on-talepleri',
    ];
    for (const yol of yollar) { const c = await oku(yol); assert.equal(c.kod, 200, `${yol}: ${JSON.stringify(c.govde)}`); }
    const akis = (await oku<{ kalemler: { termin: string | null; terminRiski: number | null }[] }>(yollar[1]!)).govde;
    assert.deepEqual(akis.kalemler.map((k) => [k.termin, k.terminRiski]), [[null, null]]);
    // Stoktan karşılanan terminsiz kalem sevkiyatın aday listesinde tarihsiz durur.
    const stoktan = await ayna(641);
    await ortam.sahip.sorgu("UPDATE siparisler_siparis_satiri SET karsilama = 'stok' WHERE siparis_id = $1", [stoktan.core_id]);
    await onayla(stoktan.core_id);
    const isler = (await oku<{ satirlar: { siparisNo: string | null; istenenTarih: string | null; hazirTarihi: string | null }[] }>('/sevkiyat/tum-isler?baslangic=2026-01-01&bitis=2027-12-31')).govde.satirlar;
    assert.deepEqual(isler.filter((x) => x.siparisNo === stoktan.core_no).map((x) => [x.istenenTarih, x.hazirTarihi]), [[null, null]]);
  });

  test('TS-3 termin CORE\'da girilince bağlı proje bitişi, emrin teslimi ve beklenen tahsilat dolar; termin yeniden boşaltılamaz', async () => {
    const id = (await ayna(640)).core_id;
    interface Kayit { firmaId: number; siparisTarihi: string; musteriSiparisNo: string | null; paraBirimi: string; kdvOrani: string; surum: number; satirlar: { id: number; malzemeNo: number; miktar: string; birimFiyat: string | null }[] }
    const s = (await oku<Kayit>(`/siparisler/${String(id)}`)).govde;
    const govde = (termin: string | null, surum: number) => ({
      firmaId: s.firmaId, siparisTarihi: s.siparisTarihi, musteriSiparisNo: s.musteriSiparisNo, paraBirimi: s.paraBirimi, kdvOrani: s.kdvOrani, termin, surum, gerekce: 'ORN termin geldi',
      satirlar: s.satirlar.map((k) => ({ id: k.id, malzemeNo: k.malzemeNo, miktar: k.miktar, birimFiyat: k.birimFiyat })),
    });
    assert.equal((await istek(`/siparisler/${String(id)}/yeni-surum`, govde(null, s.surum))).statusCode, 400);
    const c = await istek(`/siparisler/${String(id)}/yeni-surum`, govde('2027-01-15', s.surum));
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual([await emirTeslimi(id), await projeBitisi(id), await tahsilat(id)], [{ t: '2027-01-15', bagli: true }, { t: '2027-01-15', bagli: true }, { sevk: '2027-01-15' }]);
    const satiri = (await liste('sayfaBoyu=200')).satirlar.find((x) => x.kaynak === 'core' && x.id === id);
    assert.equal(satiri?.eksik ?? null, null);
  });

  test('TS-4 terminsiz siparişe sonradan satır eklenir; satırın termini kendi satırında kalır', async () => {
    await logoKarti(9040, 'ORN-LG-T');
    veri.siparisler.push(siparis(643, [satir(6431, kod[1]!, { dueDate: null }), satir(6432, 'ORN-LG-T')]));
    await tur(sonra(2 * GUN + 42));
    await eslestir(9040, kod[9]!);
    await uyan(sonra(2 * GUN + 43));
    const a = await ayna(643);
    assert.deepEqual([a.eksik_satir, (await kalemler(a.core_id)).length], [0, 2], JSON.stringify(a));
  });

  test('TS-5 terminsiz siparişin onayı geri alınıp yeniden verilince aynı emir bağlanır, teslimi boş ama termine bağlı kalır', async () => {
    veri.siparisler.push(siparis(644, [satir(6441, kod[1]!, { dueDate: null })]));
    await tur(sonra(2 * GUN + 44));
    const id = (await ayna(644)).core_id;
    const emirler = () => ortam.sahip.sorgu<{ id: number }>('SELECT e.id FROM uretim_emri e JOIN siparisler_siparis_satiri k ON k.id = e.siparis_satiri_id WHERE k.siparis_id = $1', [id]);
    await onayla(id);
    const once = await emirler();
    const s = await ortam.sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]);
    const geri = await istek(`/siparisler/${String(id)}/onay-geri-al`, { surum: s!.surum, neden: 'ORN yeniden bakılacak' });
    assert.equal(geri.statusCode, 200, geri.body);
    assert.deepEqual(await emirler(), []);
    await onayla(id);
    assert.equal(once.length, 1);
    assert.deepEqual([await emirler(), await emirTeslimi(id)], [once, { t: null, bagli: true }]);
  });

  test('TS-6 elle açılan siparişte termin zorunludur: uç reddeder, tablo kısıtı da tutar', async () => {
    const firmaId = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM musteri_tedarikci_firma WHERE ad = 'ORN alici'"))!.id;
    const c = await istek('/siparisler/ekle', { firmaId, siparisTarihi: '2026-12-01', termin: null, kdvOrani: '20', satirlar: [{ malzemeNo: await kartNo(kod[1]!), miktar: '1', birimFiyat: '5' }] });
    assert.equal(c.statusCode, 400, c.body);
    await assert.rejects(ortam.sahip.sorgu('UPDATE siparisler_siparis SET termin = NULL WHERE id = $1', [(await ayna(642)).core_id]), /siparisler_siparis_termin/);
  });

  const bul = (ref: number) => veri.siparisler.find((x) => x['logicalRef'] === ref)!;
  // Logo'da değişen belge: değişenler ucu başlığı verir, içerik "bozuk" iken okunamaz.
  const degisti = (ref: number, saat: string) => { deg.basliklar['satis-siparisi'].push({
    logicalRef: ref, number: `ORN-EA-${String(ref)}`, date: '2026-11-28', arpCode: bul(ref)['arpCode'], status: 4, cancelled: false, netAmount: 1000, modifiedAt: `2026-12-14T${saat}:00.000+03:00`,
  }); };

  test('EA-16 satırı eksik siparişin Logo\'da değişen içeriği okunamazsa eski adetle satır eklenmez; okununca son adet girer', async () => {
    for (const [i, ref] of [660, 661].entries()) {
      await logoKarti(9060 + i, `ORN-LG-S${String(i)}`);
      veri.siparisler.push(siparis(ref, [satir(ref * 10 + 1, kod[1]!), satir(ref * 10 + 2, `ORN-LG-S${String(i)}`)]));
    }
    await tur(sonra(2 * GUN + 45));
    const [taslak, onayli] = [(await ayna(660)).core_id, (await ayna(661)).core_id];
    await onayla(onayli);
    for (const ref of [660, 661]) { bul(ref)['lines'] = 'bozuk'; degisti(ref, '12:45'); }
    await tur(sonra(2 * GUN + 46));
    const eski = async (ref: number) => (await ortam.sahip.tek<{ icerik_eski: boolean }>("SELECT icerik_eski FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = $1", [ref]))!.icerik_eski;
    for (const [i, ref] of [660, 661].entries()) {
      assert.deepEqual([await eski(ref), (await ayna(ref)).nedenler.filter((n) => n.startsWith('Logo içeriği okunamadı')).length], [true, 1], String(ref));
      await eslestir(9060 + i, kod[12 + i]!);
    }
    await uyan(sonra(2 * GUN + 47));
    await tur(sonra(2 * GUN + 48));
    assert.deepEqual([(await kalemler(taslak)).length, (await ayna(660)).nedenler.filter((n) => n.startsWith('Logo içeriği okunamadı')).length], [1, 1], 'hâlâ okunamıyor');
    // Yalnız kalem eksiklerini yazmak içeriği tazelemez: işaret kalır.
    const eskiNo = (await ayna(660)).id;
    await ortam.vt.tx(async (db) => { await icerikYaz(db, eskiNo, { satirlar: (await aynaKaydi(db, eskiNo))!.satirlar }); });
    assert.equal(await eski(660), true);
    const c = await sipariseEkle(661);
    assert.equal(c.statusCode, 409);
    assert.match(c.body, new RegExp(SIPARISE_EKLE_ILETILERI.icerikEski));
    for (const ref of [660, 661]) bul(ref)['lines'] = [satir(ref * 10 + 1, kod[1]!), satir(ref * 10 + 2, `ORN-LG-S${String(ref - 660)}`, { quantity: 3 })];
    await tur(sonra(2 * GUN + 49));
    assert.deepEqual([await eski(660), (await kalemler(taslak)).map((x) => x.miktar), (await ayna(660)).nedenler], [false, ['10', '3'], []]);
    assert.deepEqual([await eski(661), (await kalemler(onayli)).length], [false, 1]);
    assert.equal((await sipariseEkle(661)).statusCode, 200);
    assert.deepEqual((await kalemler(onayli)).map((x) => x.miktar), ['10', '3']);
  });

  test('EA-17 içeriği okunamayan bekleyen belge, firması bağlanınca Logo okunmadan açılmaz; tur okuyunca iptal olduğu görülür', async () => {
    veri.siparisler.push(siparis(662, [satir(6621, kod[1]!)], { arpCode: 'ORN-C-EA9' }));
    await tur(sonra(2 * GUN + 50));
    assert.equal((await ayna(662)).durum, 'salt');
    const satirlar = bul(662)['lines'];
    Object.assign(bul(662), { cancelled: true, lines: 'bozuk' });
    degisti(662, '12:50');
    await tur(sonra(2 * GUN + 51));
    assert.equal((await ayna(662)).durum, 'hata');
    await firmaEkle('ORN dokuzuncu', 'ORN-C-EA9');
    await uyan(sonra(2 * GUN + 52));
    assert.deepEqual([(await ayna(662)).durum, (await ayna(662)).core_id], ['hata', null]);
    bul(662)['lines'] = satirlar;
    await tur(sonra(2 * GUN + 85));
    assert.deepEqual([(await ayna(662)).durum, (await ayna(662)).core_id], ['iptal', null]);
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
    await uyan(sonra(2 * GUN + 60));
    assert.equal((await ayna(611)).yeniden_bak, true);
  });

  test('EA-15 Logo\'ya yazma isteği gitmez', () => {
    assert.deepEqual(kopru.istekler.filter((i) => i.yontem !== 'GET').map((i) => i.yol), []);
  });
});
