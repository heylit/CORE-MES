import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { logodanAlmaOkuyucusu } from '../isler.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { corelar, logodanSiparisAl } from '../logodan-alma.ts';
import { ayniKalemler, ayniLogoKaydi, DEVIR_PENCERESI_MS, devirAdayi, devirBagAdayi, donemYazimi, gorulmemisDonemMi, ilkDonemBaslangici, tekSatirEslemesi } from '../logodan-alma-kurallari.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { sahteSatisSiparisiKur } from '../sahte-satis-siparisi.ts';
import type { SahteSatisVerisi } from '../sahte-satis-siparisi.ts';
import { SATIS_SIPARISI_TURU } from './satis-siparisi.ts';
import { turuCalistir } from './servis.ts';
import { BAG_KALKTI, aynaBaginiCoz } from './sorgular.ts';

// 4428: Logo satış siparişinin kayıt numarası dönem tablosundadır; dönem değişince numaralar baştan başlar. CORE'a bağ ve Logo'dan alınan
// kaydın tekilliği firma ve dönemle ayrılır. Köprü 127.0.0.1'deki sahte yardımcıdır; saat sabittir. Veri uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-12-30T09:00:00.000Z');
const ACILMA = new Date('2026-11-01T06:00:00.000Z');
const sonra = (dk: number): Date => new Date(SIMDI.getTime() + dk * 60_000);

describe('4428 kural: bağ bu Logo fişine mi ait (saf)', () => {
  const t0 = new Date('2026-12-31T21:00:00.000Z');
  const bag = (firma: number | null, donem: number | null, zaman: Date = t0) => ({ firma, donem, zaman });

  test('DE-K1 dönemi bilinen bağ: aynı firma ve dönemde aynı fiş; dönem ya da firma farklıysa başka fiş', () => {
    assert.equal(ayniLogoKaydi(bag(1, 1), { firma: 1, donem: 1 }, t0), true);
    assert.equal(ayniLogoKaydi(bag(1, 1), { firma: 1, donem: 2 }, null), false);
    assert.equal(ayniLogoKaydi(bag(1, 1), { firma: 2, donem: 1 }, null), false);
  });

  test('DE-K2 dönemi bilinmeyen eski bağ: dönem başlangıcından önceyse başka dönem; tam sınırda ve sonra aynı dönem', () => {
    assert.equal(ayniLogoKaydi(bag(null, null, new Date(t0.getTime() - 1)), { firma: 1, donem: 2 }, t0), false);
    assert.equal(ayniLogoKaydi(bag(null, null, t0), { firma: 1, donem: 2 }, t0), true, 'eşit an aynı dönem');
    assert.equal(ayniLogoKaydi(bag(null, null, new Date(t0.getTime() + 1)), { firma: 1, donem: 2 }, t0), true);
  });

  test('DE-K3 teklif firma tablosunda: dönemsiz bağ ve fişte yalnız firma karşılaştırılır', () => {
    assert.equal(ayniLogoKaydi(bag(1, null), { firma: 1, donem: null }, null), true);
    assert.equal(ayniLogoKaydi(bag(1, null), { firma: 2, donem: null }, null), false);
  });

  test('DE-K4 sınır ya da fişin yeri bilinmiyorsa kayıt numarası yeter (önceki davranış, kayıp yerine "bagli")', () => {
    assert.equal(ayniLogoKaydi(bag(null, null), { firma: 1, donem: 2 }, null), true);
    assert.equal(ayniLogoKaydi(bag(1, 1), null, null), true);
  });
});

describe('4430 kural: Logo dönem devrinde çift sayım kalkanı (saf)', () => {
  const t0 = new Date('2027-01-01T06:00:00.000Z');
  const k = (malzemeNo: number | null, miktar: string, kalan: string = miktar) => ({ malzemeNo, miktar, kalan });
  const aday = (no: string, logoNo: string | null, firma: number | null, donem: number | null, zaman: Date, satirlar = [k(7, '10')]) =>
    ({ no, logoNo, bag: { firma, donem, zaman }, satirlar });
  const yer = { firma: 1, donem: 2 };
  const fis = (no: string | null, satirlar = [k(7, '10')], ilkGorulme = t0) => ({ no, satirlar, ilkGorulme });

  test('DV-K kalem kümesi: sıra bağımsız; miktar Logo miktarı ya da kalanı ile CORE miktarı ya da kalanı; ikisi de tutmazsa eşleşmez', () => {
    assert.equal(ayniKalemler([k(7, '10'), k(8, '2')], [k(8, '2.0000'), k(7, '10.0000')]), true);
    assert.equal(ayniKalemler([k(7, '10', '6')], [k(7, '6', '6')]), true, 'Logo kalanı = CORE miktarı (kalan taşındı)');
    assert.equal(ayniKalemler([k(7, '10', '10')], [k(7, '10', '4')]), true, 'Logo miktarı = CORE tam miktarı');
    assert.equal(ayniKalemler([k(7, '10', '10')], [k(7, '12', '4')]), false, 'ikisine de eşit değil');
    assert.equal(ayniKalemler([k(7, '10')], [k(9, '10')]), false, 'başka malzeme');
    assert.equal(ayniKalemler([k(7, '10'), k(7, '10')], [k(7, '10')]), false, 'satır sayısı');
    assert.equal(ayniKalemler([k(null, '10')], [k(7, '10')]), false, 'kartsız satır');
    assert.equal(ayniKalemler([k(7, '10', '0'), k(8, '3')], [k(8, '3')]), true, 'karşılanmış Logo satırı sayılmaz');
    assert.equal(ayniKalemler([k(7, '10')], [k(7, '10'), k(8, '2')]), false, 'CORE kaydında fazladan açık satır');
    assert.equal(ayniKalemler([k(7, '10')], [k(7, '10'), k(8, '2', '0')]), true, 'CORE kaydında kapanmış satır sayılmaz');
  });

  test('DV-K/DV-8 devir adayı: yalnız başka dönemdeki bağ; numara (C1) ya da kalem kümesi (C2); sınır yoksa ya da pencere dışındaysa yok', () => {
    const eski = aday('SA-1', 'ORN-L-1', 1, 1, t0, [k(5, '3')]);
    assert.equal(devirAdayi(fis(' orn-l-1 '), yer, t0, [eski])?.no, 'SA-1', 'C1: eski Logo numarası');
    assert.equal(devirAdayi(fis('ORN-L-9'), yer, t0, [aday('SA-2', null, 1, 1, t0)])?.no, 'SA-2', 'C2: aynı açık kalemler');
    assert.equal(devirAdayi(fis('ORN-L-1'), yer, t0, [aday('SA-3', 'ORN-L-1', 1, 2, t0)]), null, 'aynı dönemdeki bağ aday değil');
    const once = new Date(t0.getTime() - 1);
    assert.equal(devirAdayi(fis('ORN-L-9'), yer, t0, [aday('SA-4', null, null, null, once)])?.no, 'SA-4', 'damgasız bağ sınırdan önce: başka dönem');
    assert.equal(devirAdayi(fis('ORN-L-9'), yer, t0, [aday('SA-5', null, null, null, t0)]), null, 'damgasız bağ sınırda ya da sonra: aynı dönem');
    assert.equal(devirAdayi(fis('ORN-L-9'), yer, null, [aday('SA-6', null, null, null, once)]), null, 'DV-8: dönem başlangıcı bilinmiyor');
    const sonra = new Date(t0.getTime() + DEVIR_PENCERESI_MS + 1);
    assert.equal(devirAdayi(fis('ORN-L-1', [k(7, '10')], sonra), yer, t0, [eski]), null, 'Risk 4430-2: pencere dışında ilk görülen fiş');
    assert.equal(devirAdayi(fis(null, [k(7, '11')]), yer, t0, [aday('SA-7', null, 1, 1, t0)]), null, 'numara yok, kalem tutmuyor');
    assert.equal(devirAdayi(fis('ORN-L-1', [k(7, '10')], once), yer, t0, [eski]), null, 'dönem başlangıcından önce görülen fiş');
    const sinirda = new Date(t0.getTime() + DEVIR_PENCERESI_MS);
    assert.equal(devirAdayi(fis('ORN-L-1', [k(7, '10')], sinirda), yer, t0, [eski])?.no, 'SA-1', 'pencerenin son anı (60. gün) içeride');
  });
});

const satir = (ref: number, code: string) => ({
  logicalRef: ref, lineNo: 1, type: 0, code, unitCode: 'ADET', quantity: 10, shippedQuantity: 0, closed: false, cancelled: false,
  price: 100, total: 1000, vatRate: 20, dueDate: '2027-01-20', dispatches: [],
});
const siparis = (ref: number, number: string, lines: object[], ek: object = {}) => ({
  logicalRef: ref, number, date: '2026-12-28', docode: null, customerOrderNo: `ORN-PO-${number}`, arpCode: 'ORN-C-DN', status: 4, cancelled: false,
  currencyType: 0, rate: 0, grossTotal: 1000, totalDiscounts: 0, totalVat: 200, netTotal: 1000, currencyNet: 0, sourceIndex: 0,
  paymentPlan: null, project: null, modifiedAt: '2026-12-28T10:00:00.000+03:00', lines, ...ek,
});

interface Ayna { donem: number; durum: string; nedenler: string[]; core_id: number | null; core_no: string | null }

describe('4431 D1 kural: kayıt numarasıyla yazma yalnız bu dönemin bağında (saf)', () => {
  const bas = new Date('2027-01-05T08:00:00Z');
  const once = new Date(bas.getTime() - 1000);
  const sonra = new Date(bas.getTime() + 1000);
  const yer = { firma: 1, donem: 2 };
  test('DK-K bağlar: hepsi bu dönemde ise yazılır; biri başka dönem ya da firmada ise yazılmaz; dönem okunamazsa beklenir', () => {
    assert.equal(donemYazimi([{ firma: 1, donem: 2, zaman: once }], yer, bas, sonra), 'yazilir');
    assert.equal(donemYazimi([{ firma: 1, donem: 2, zaman: null }, { firma: 1, donem: 1, zaman: null }], yer, bas, sonra), 'baska-donem');
    assert.equal(donemYazimi([{ firma: 2, donem: 2, zaman: null }], yer, bas, sonra), 'baska-donem');
    assert.equal(donemYazimi([{ firma: 1, donem: 2, zaman: null }], null, bas, sonra), 'okunamadi');
    assert.equal(donemYazimi([{ firma: null, donem: null, zaman: once }], yer, bas, sonra), 'baska-donem', 'damgasız, başlangıçtan önce');
    assert.equal(donemYazimi([{ firma: null, donem: null, zaman: sonra }], yer, bas, sonra), 'yazilir');
    assert.equal(donemYazimi([{ firma: null, donem: null, zaman: null }], yer, bas, sonra), 'yazilir', 'zamanı bilinmeyen bağ bu döneme sayılır');
    assert.equal(donemYazimi([{ firma: null, donem: null, zaman: once }], yer, null, sonra), 'yazilir', 'başlangıç bilinmiyor');
  });
  test('DK-K/DK-7 pencere: başlangıçtan tam 60 gün sonra hâlâ bekler, sonrası devredilmedi; başlangıç bilinmezse hep bekler', () => {
    const bag = [{ firma: 1, donem: 1, zaman: null }];
    assert.equal(donemYazimi(bag, yer, bas, new Date(bas.getTime() + DEVIR_PENCERESI_MS)), 'baska-donem');
    assert.equal(donemYazimi(bag, yer, bas, new Date(bas.getTime() + DEVIR_PENCERESI_MS + 1)), 'devredilmedi');
    assert.equal(donemYazimi(bag, yer, null, new Date(bas.getTime() + 10 * DEVIR_PENCERESI_MS)), 'baska-donem');
  });
  test('DK-K dönem başlangıcı: aynı firma ve dönemin imleçlerinden en erkeni; dönem okunmadıysa firmanın en erkeni', () => {
    const satirlar = [
      { firma: 1, donem: 2, baslangic: sonra }, { firma: 1, donem: 2, baslangic: bas }, { firma: 1, donem: 3, baslangic: once }, { firma: 2, donem: 2, baslangic: once },
    ];
    assert.deepEqual(ilkDonemBaslangici(satirlar, yer), bas);
    assert.deepEqual(ilkDonemBaslangici(satirlar, { firma: 1, donem: null }), once);
    assert.equal(ilkDonemBaslangici(satirlar, { firma: 3, donem: 2 }), null);
    assert.equal(ilkDonemBaslangici([{ firma: 1, donem: 2, baslangic: null }], yer), null, 'ilk görülen dönemin başlangıcı boş');
  });
  test('DK-4b (Risk U2) dönem değişimini otomatik alma görmediyse dönemsiz bağ başka dönem sayılır; damgalı bağ ve hiç imleç yoksa eskisi gibi', () => {
    const imlec = [{ firma: 1, donem: 1 }, { firma: 2, donem: 2 }];
    assert.equal(gorulmemisDonemMi(imlec, yer), true);
    assert.equal(gorulmemisDonemMi([...imlec, { firma: 1, donem: 2 }], yer), false);
    assert.equal(gorulmemisDonemMi([], yer), false, 'hiç imleç yok: bilinmez');
    assert.equal(gorulmemisDonemMi(imlec, { firma: 1, donem: null }), false);
    assert.equal(donemYazimi([{ firma: null, donem: null, zaman: sonra }], yer, null, sonra, true), 'baska-donem');
    assert.equal(donemYazimi([{ firma: null, donem: null, zaman: null }], yer, null, sonra, true), 'baska-donem');
    assert.equal(donemYazimi([{ firma: 1, donem: 2, zaman: null }], yer, null, sonra, true), 'yazilir');
    assert.equal(donemYazimi([{ firma: null, donem: null, zaman: sonra }], yer, bas, sonra, true), 'yazilir', 'başlangıç biliniyorsa ona bakılır');
  });
});

describe('4431 D2 kural: devir fişi eski CORE kaydına yalnız tek ve kesin eşleşmede bağlanır (saf)', () => {
  const sat = (anahtar: string, malzemeNo: number | null, miktar: string, kalan = miktar) => ({ anahtar, malzemeNo, miktar, kalan });
  test('DB-K tek bire bir eşleme: sıra bağımsız; aynı malzemeden iki satır karışırsa, CORE\'da fazla açık satır varsa ya da kodsuz satırda eşleme yok; kapalı satır girmez', () => {
    assert.deepEqual(tekSatirEslemesi([sat('L1', 1, '5'), sat('L2', 2, '3')], [sat('C2', 2, '3'), sat('C1', 1, '8', '5')]),
      [{ core: 'C1', logo: 'L1' }, { core: 'C2', logo: 'L2' }]);
    assert.equal(tekSatirEslemesi([sat('L1', 1, '5'), sat('L2', 1, '5')], [sat('C1', 1, '5'), sat('C2', 1, '5')]), null, 'iki geçerli eşleme');
    assert.equal(tekSatirEslemesi([sat('L1', 1, '5'), sat('L2', 1, '3')], [sat('C1', 1, '5', '3'), sat('C2', 1, '3')]), null, 'miktar ve kalan karışık');
    assert.equal(tekSatirEslemesi([sat('L1', 1, '5')], [sat('C1', 1, '5'), sat('C2', 2, '1')]), null, 'CORE\'da fazla açık satır');
    assert.equal(tekSatirEslemesi([sat('L1', 1, '5'), sat('L2', 1, '5')], [sat('C1', 1, '5'), sat('C2', 1, '3')]), null, 'iki Logo satırı aynı CORE satırına (ters yön)');
    assert.equal(tekSatirEslemesi([sat('L1', null, '5')], [sat('C1', null, '5')]), null, 'kartsız satır');
    assert.deepEqual(tekSatirEslemesi([sat('L1', 1, '5'), sat('L9', 2, '4', '0')], [sat('C1', 1, '5')]), [{ core: 'C1', logo: 'L1' }], 'Logo\'da kapalı satır girmez');
    assert.equal(tekSatirEslemesi([sat('L1', 1, '5')], [sat('C1', 1, '6')]), null);
  });
  test('DB-K/DB-2/DB-8/DB-10 aday: başka dönemde bağlı tek kayıt, numara CORE no ya da Logo no; iki aday, aynı dönem, pencere dışı, satır farkı bağlamaz', () => {
    const bas = new Date('2027-01-05T08:00:00Z');
    const yer = { firma: 1, donem: 2 };
    const aday = (no: string, logoNo: string | null, donem: number, satirlar = [sat('C1', 1, '5')]) =>
      ({ no, logoNo, bag: { firma: 1, donem, zaman: bas }, satirlar });
    const fis = (no: string, ilk = 1000) => ({ no, satirlar: [sat('L1', 1, '5')], ilkGorulme: new Date(bas.getTime() + ilk) });
    const a = aday('SA-1', 'ORN-1', 1);
    assert.deepEqual(devirBagAdayi(fis('orn-1 '), yer, bas, [a]), { aday: a, esleme: [{ core: 'C1', logo: 'L1' }] }, 'Logo no (büyük-küçük harf, boşluk)');
    assert.equal(devirBagAdayi(fis('SA-1'), yer, bas, [a])?.aday, a, 'CORE no');
    assert.equal(devirBagAdayi(fis('ORN-1'), yer, bas, [a, aday('SA-2', 'ORN-1', 1)]), null, 'DB-2 iki aday');
    assert.equal(devirBagAdayi(fis('ORN-1'), yer, bas, [aday('SA-1', 'ORN-1', 2)]), null, 'DB-10 aynı dönemde bağlı: aday değil');
    assert.equal(devirBagAdayi(fis('ORN-1'), yer, bas, [aday('SA-1', 'ORN-1', 1, [sat('C1', 1, '6')])]), null, 'DB-3 satır farkı');
    assert.equal(devirBagAdayi(fis('ORN-1', DEVIR_PENCERESI_MS), yer, bas, [a])?.aday, a, 'DB-8 tam 60. gün');
    assert.equal(devirBagAdayi(fis('ORN-1', DEVIR_PENCERESI_MS + 1), yer, bas, [a]), null, 'DB-8 pencere dışı');
    assert.equal(devirBagAdayi(fis('ORN-1', -1), yer, bas, [a]), null, 'başlangıçtan önce');
    assert.equal(devirBagAdayi(fis('ORN-1'), yer, null, [a]), null, 'başlangıç bilinmiyor');
    assert.equal(devirBagAdayi(fis(''), yer, bas, [aday('', null, 1)]), null, 'numarasız fiş');
  });
});

describe('4428: dönem değişiminde Logo satış siparişi kaybolmaz, sahte köprüyle (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let veri: SahteSatisVerisi;
  let yoneticiId = 0;
  let acanId = 0;
  let kartKodu = '';
  let cerez = '';
  let elleAlinan = { siparisId: 0, siparisNo: '' };
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 });
  const tur = (simdi: Date) => turuCalistir(ortam.vt, istemci(), SATIS_SIPARISI_TURU, acanId, ACILMA, simdi);
  const ayna = (ref: number, donem: number) => ortam.sahip.tek<Ayna>(
    "SELECT donem, durum, nedenler, core_id, core_no FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = $1 AND donem = $2", [ref, donem]);
  const imlec = () => ortam.sahip.tek<{ donem: number; baslangic: Date | null; son_ref: string }>(
    "SELECT donem, donem_baslangic AS baslangic, son_ref::text FROM logo_ayna_imlec WHERE tur = 'satis-siparisi'");
  const siparisSayisi = async () => (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_siparis'))!.n;

  async function kisi(kullaniciAdi: string, islemler: string[]): Promise<number> {
    const rol = await ortam.vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_dn_${kullaniciAdi.replace(/-/g, '_')}`]);
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    return ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `ORN Kisi ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol.id);
      await rolAl(db, yoneticiId, id, yoneticiRolu.id);
      return id;
    });
  }

  before(async () => {
    ortam = await testVeritabaniKur('logodonem');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'dn-yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'dn-yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    acanId = await kisi('dn-acan', ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku']);
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DN-', 0) ON CONFLICT DO NOTHING");
    await sahip.sorgu(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dn-1', 'mamul', 'DN-', 1, 'aktif', $1, $2, $2)`, [JSON.stringify({ id: 'dn-1', com: { ad: 'ORN mil', birim: 'adet' } }), yoneticiId]);
    kartKodu = (await sahip.tek<{ stok_kodu: string }>("SELECT stok_kodu FROM malzeme_katalog_karti WHERE kimlik = 'dn-1'"))!.stok_kodu;
    const firma = await app.inject({
      method: 'POST', url: '/api/musteri-tedarikci/firmalar/ekle', headers: { cookie: cerez, 'istek-kimligi': randomUUID() },
      payload: { ad: 'ORN alici', tur: 'musteri', logoCariKodu: 'ORN-C-DN' },
    });
    assert.equal(firma.statusCode, 200, firma.body);
    for (const anahtar of ['logo.baglanti', 'logo.belge-aramasi', 'logo.satis-siparisi-okumasi']) {
      const c = await app.inject({ method: 'POST', url: `/api/ayarlar/${anahtar}/degistir`, headers: { cookie: cerez, 'istek-kimligi': randomUUID() }, payload: { deger: true } });
      assert.equal(c.statusCode, 200, c.body);
    }
    kopru = await sahteKopruAc();
    veri = sahteSatisSiparisiKur(kopru);
    // Dönem 1: 701 elle alınır (CORE'a bağlı), 702 Logo'da yeni (otomatik alınır).
    veri.siparisler.push(siparis(701, 'ORN-DN-701', [satir(7011, kartKodu)]), siparis(702, 'ORN-DN-702', [satir(7021, kartKodu)]));
    const yonetici: Kullanici = { id: yoneticiId, ad: 'ORN Yonetici', islemler: [...ISLEMLER] };
    elleAlinan = await ortam.vt.tx((db) => logodanSiparisAl(db, yonetici, 'ORN-DN-701', false, SIMDI, () => undefined, logodanAlmaOkuyucusu(istemci())));
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('DE-6 elle alma (4174) bağı ve alınan sırayı yardımcının firma ve dönemiyle yazar', async () => {
    const giden = await ortam.sahip.tek('SELECT logo_kayit_no, logo_firma, logo_donem FROM logo_giden WHERE belge_turu = \'siparisler-siparisi\' AND logo_kayit_no = \'701\'');
    assert.deepEqual(giden, { logo_kayit_no: '701', logo_firma: 1, logo_donem: 1 });
    const sira = await ortam.sahip.tek('SELECT logo_firma, logo_donem FROM siparisler_logo_gonderim WHERE siparis_id = $1', [elleAlinan.siparisId]);
    assert.deepEqual(sira, { logo_firma: 1, logo_donem: 1 });
  });

  test('DE-2 aynı dönemde CORE\'a bağlı fiş alınmaz, aynada "bagli"; şeritte ve /logo/ayna listesinde görünmez; ilk turda dönem başlangıcı boş', async () => {
    // İlk tur Logo okunamaz (imleç satırı firmasız açılır), sonraki başarılı tur dönemi ilk kez görür: başlangıç boş kalmalı; yoksa
    // damgasız eski bağ "başka dönem" sayılır ve CORE'un fişi ikinci kez alınır (Test 4428 teslim bakışı 2).
    await ortam.sahip.sorgu(
      "UPDATE logo_giden SET logo_firma = NULL, logo_donem = NULL, elle_baglandi = $1, son_deneme = $1 WHERE belge_turu = 'siparisler-siparisi' AND logo_kayit_no = '701'",
      [sonra(-30)]);
    const hataliIstemci = kopruIstemcisiKur({ adres: kopru.adres, anahtar: 'yanlis-anahtar' }, { sureMs: 5000 });
    await turuCalistir(ortam.vt, hataliIstemci, SATIS_SIPARISI_TURU, acanId, ACILMA, sonra(-10));
    const hatali = await ortam.sahip.tek<{ firma: number | null; son_hata: string | null }>("SELECT firma, son_hata FROM logo_ayna_imlec WHERE tur = 'satis-siparisi'");
    assert.equal(hatali?.firma, null);
    assert.ok(hatali?.son_hata, 'okuma hatası yazıldı');
    await tur(SIMDI);
    await ortam.sahip.sorgu(
      "UPDATE logo_giden SET logo_firma = 1, logo_donem = 1 WHERE belge_turu = 'siparisler-siparisi' AND logo_kayit_no = '701'");
    assert.deepEqual(await ayna(701, 1), { donem: 1, durum: 'bagli', nedenler: [], core_id: elleAlinan.siparisId, core_no: elleAlinan.siparisNo });
    assert.equal((await ayna(702, 1))?.durum, 'alindi');
    assert.deepEqual(await imlec(), { donem: 1, baslangic: null, son_ref: '702' }, 'ilk görülen dönemin öncesi bilinmez');
    const r = await app.inject({ method: 'GET', url: '/api/logo/ayna?tur=satis-siparisi', headers: { cookie: cerez } });
    assert.equal(r.statusCode, 200, r.body);
    const c = r.json<{ alinamayanlar: { logoKayitNo: number }[]; sonAlinanlar: { logoNo: string }[] }>();
    assert.deepEqual(c.alinamayanlar.map((a) => a.logoKayitNo), []);
    assert.deepEqual(c.sonAlinanlar.map((a) => a.logoNo), ['ORN-DN-702']);
    const sayi = await siparisSayisi();
    await tur(sonra(40));
    assert.equal(await siparisSayisi(), sayi, '"bagli" satır yeniden değerlendirilmez');
    assert.equal((await imlec())?.baslangic, null, 'aynı dönemde başlangıç değişmez');
  });

  test('DE-1, DE-4, DE-3: yeni dönemde aynı kayıt numaralı başka sipariş alınır; damgasız eski bağ sınırdan önceyse başka dönem, Logo no CORE no ise "bekliyor"', async () => {
    // Damgasız eski bağ (4428 öncesi): 702'nin bağını bilinmeyen döneme indir, zamanı dönem değişiminden önce.
    const a702 = (await ayna(702, 1))!;
    await ortam.sahip.sorgu(
      "UPDATE logo_giden SET logo_firma = NULL, logo_donem = NULL, elle_baglandi = $1, son_deneme = $1 WHERE belge_turu = 'siparisler-siparisi' AND logo_kayit_no = '702'",
      [sonra(-60)]);
    // Dönem 1 ilerler: imleç geri pencerenin ötesine (1702) çıkar; yeni dönemin küçük numaraları ancak baştan okumayla gelir (Risk 4428-2).
    veri.siparisler.push(siparis(1702, 'ORN-DN-1702', [satir(17021, kartKodu)]));
    await tur(sonra(50));
    assert.equal((await imlec())?.son_ref, '1702');
    // Dönem 2: kayıt numaraları baştan; 701 ve 702 başka sipariş, 703'ün Logo numarası CORE'daki 702 siparişinin numarası.
    veri.donem = 2;
    veri.siparisler.length = 0;
    veri.siparisler.push(
      siparis(701, 'ORN-DN-2-701', [satir(27011, kartKodu)], { date: '2027-01-02' }),
      siparis(702, 'ORN-DN-2-702', [satir(27021, kartKodu)], { date: '2027-01-02' }),
      siparis(703, a702.core_no!, [satir(27031, kartKodu)], { date: '2027-01-02' }),
    );
    const once = await siparisSayisi();
    await tur(sonra(60));
    const im = (await imlec())!;
    assert.equal(im.donem, 2);
    assert.equal(im.baslangic?.toISOString(), sonra(60).toISOString(), 'değişim anı');
    assert.equal(im.son_ref, '703', 'yeni dönem baştan okundu (imleç 702\'den büyüklerle kalmadı)');
    const y701 = (await ayna(701, 2))!;
    assert.equal(y701.durum, 'alindi', JSON.stringify(y701));
    assert.notEqual(y701.core_id, elleAlinan.siparisId, 'yeni CORE siparişi; eski dönemde alınan aynı kayıt no tekil dizine takılmadı (DE-4)');
    assert.equal((await ayna(702, 2))?.durum, 'alindi', 'damgasız eski bağ dönem başlangıcından önce: başka dönem (DE-3)');
    const y703 = (await ayna(703, 2))!;
    assert.equal(y703.durum, 'bekliyor', 'Logo no CORE\'daki siparişin numarası: çift sayım şüphesi (Risk 4428-1)');
    assert.equal(await siparisSayisi(), once + 2, '703 için CORE\'da yeni kayıt yok');
    const sira = await ortam.sahip.tek('SELECT logo_firma, logo_donem FROM siparisler_logo_gonderim WHERE siparis_id = $1', [y701.core_id]);
    assert.deepEqual(sira, { logo_firma: 1, logo_donem: 2 });
  });

  test('DE-3b damgasız bağ dönem başlangıcından sonraysa aynı dönem: "bagli"', async () => {
    veri.siparisler.push(siparis(704, 'ORN-DN-2-704', [satir(27041, kartKodu)], { date: '2027-01-02' }));
    // 704 elle alınır, sonra bağı damgasız ve dönem başlangıcından sonra yapılır (4428 öncesi elle bağ gibi).
    const yonetici: Kullanici = { id: yoneticiId, ad: 'ORN Yonetici', islemler: [...ISLEMLER] };
    const r = await ortam.vt.tx((db) => logodanSiparisAl(db, yonetici, 'ORN-DN-2-704', false, sonra(70), () => undefined, logodanAlmaOkuyucusu(istemci())));
    await ortam.sahip.sorgu(
      "UPDATE logo_giden SET logo_firma = NULL, logo_donem = NULL, elle_baglandi = $1, son_deneme = $1 WHERE belge_turu = 'siparisler-siparisi' AND logo_kayit_no = '704'",
      [sonra(70)]);
    await tur(sonra(80));
    assert.deepEqual(await ayna(704, 2), { donem: 2, durum: 'bagli', nedenler: [], core_id: r.siparisId, core_no: r.siparisNo });
  });

  test('DE-8 elle alma önizlemesinin bağı (corelar) dönemle: eski dönemdeki aynı no yeni dönemde "CORE\'da var" sayılmaz', async () => {
    const eski = await ortam.vt.tx((db) => corelar(db, [701], { firma: 1, donem: 1 }));
    assert.equal(eski.get(701)?.siparisId, elleAlinan.siparisId);
    const yeni = await ortam.vt.tx((db) => corelar(db, [701], { firma: 1, donem: 2 }));
    assert.notEqual(yeni.get(701)?.siparisId, elleAlinan.siparisId);
  });

  test('DE-9 elle bağ kalkınca "bagli" satır yeniden değerlendirilir (Risk 4428-3)', async () => {
    const a = (await ayna(704, 2))!;
    await ortam.vt.tx((db) => aynaBaginiCoz(db, 'satis-siparisi', a.core_id!, sonra(90)));
    assert.deepEqual(await ayna(704, 2), { donem: 2, durum: 'hata', nedenler: [BAG_KALKTI], core_id: null, core_no: null });
  });
});
