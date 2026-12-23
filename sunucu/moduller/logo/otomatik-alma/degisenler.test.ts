import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { sahteDegisenlerKur } from '../sahte-degisenler.ts';
import type { SahteDegisenler } from '../sahte-degisenler.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { sahteSatisSiparisiKur } from '../sahte-satis-siparisi.ts';
import type { SahteSatisVerisi } from '../sahte-satis-siparisi.ts';
import { CORE_A_AL_ILETILERI, LOGODA_YOK_ILETISI, degisenAfter, degisenImleci, SATIS_SIPARISI_ILETILERI } from './kurallar.ts';
import { SATIS_SIPARISI_TURU } from './satis-siparisi.ts';
import { turuCalistir } from './servis.ts';
import { logoDurumuYaz } from './sorgular.ts';

// 4515 D3b (madde 4): Logo'da sonradan değişen fiş değişenler imleciyle okunur (eksiği Logo'da giderilen salt fiş alınır, geçmiş fişin yalnız
// başlığı güncellenir, alınmış fişe dokunulmaz); tam okumada Logo'da silinen alınmamış fiş aynadan kalkar. Köprü 127.0.0.1'deki sahte yardımcıdır;
// saat sabittir (turlar SIMDI'den ileri verilir, anahtar zamanı ayar satırına elle yazılır). Veri uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-12-12T09:00:00.000Z');
const ACILMA = new Date('2026-11-01T06:00:00.000Z');
const sonra = (dk: number): Date => new Date(SIMDI.getTime() + dk * 60_000);

const satir = (ref: number, code: string) => ({
  logicalRef: ref, lineNo: 1, type: 0, code, unitCode: 'ADET', quantity: 10, shippedQuantity: 0, closed: false, cancelled: false,
  price: 100, total: 1000, vatRate: 20, dueDate: '2026-12-20', dispatches: [],
});
const siparis = (ref: number, date: string, code: string, ek: object = {}) => ({
  logicalRef: ref, number: `ORN-DG-${String(ref)}`, date, docode: null, customerOrderNo: `ORN-PO-${String(ref)}`, arpCode: 'ORN-C-DG', status: 4, cancelled: false,
  currencyType: 0, rate: 0, grossTotal: 1000, totalDiscounts: 0, totalVat: 200, netTotal: 1000, currencyNet: 0, sourceIndex: 0,
  paymentPlan: null, project: null, modifiedAt: `${date}T10:00:00.000+03:00`, lines: [satir(ref * 10 + 1, code)], ...ek,
});
// Değişenler ucunun başlığı (EkDegisenler.cs biçimi): değişme zamanı dilimli.
const degisen = (ref: number, date: string, modifiedAt: string, ek: object = {}) => ({
  logicalRef: ref, number: `ORN-DG-${String(ref)}`, date, arpCode: 'ORN-C-DG', arpName: null, currencyType: 0, netAmount: 1000, status: 4, cancelled: false,
  modifiedAt, ...ek,
});

interface Ayna { durum: string; nedenler: string[]; net: string | null; satirlar: unknown[]; core_id: number | null }

test('DG-K1 değişenler imleci UTC tutulur, istekte Z eklenir; tanınmayan zaman imleç kurmaz', () => {
  assert.equal(degisenImleci('2026-12-12T12:05:00.000+03:00'), '2026-12-12T09:05:00.000');
  assert.equal(degisenImleci('2026-12-12T09:05:00.1234567Z'), '2026-12-12T09:05:00.123');
  assert.equal(degisenImleci('dun'), null);
  assert.equal(degisenImleci(null), null);
  assert.equal(degisenAfter('2026-12-12T09:05:00.000'), '2026-12-12T09:05:00.000Z');
});

describe('4515 D3b: değişen ve silinen Logo satış siparişi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let veri: SahteSatisVerisi;
  let degisenler: SahteDegisenler;
  let acanId = 0;
  let kartKodu = '';
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 });
  const tur = (simdi: Date) => turuCalistir(ortam.vt, istemci(), SATIS_SIPARISI_TURU, acanId, ACILMA, simdi);
  const ayna = (ref: number): Promise<Ayna | null> => ortam.sahip.tek<Ayna>(
    "SELECT durum, nedenler, net::text AS net, satirlar, core_id FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = $1", [ref]);
  const icerikIstegi = (ref: number): number => kopru.istekler.filter((i) => i.yol === `/api/SalesOrder/ORN-DG-${String(ref)}/content`).length;
  const imlec = () => ortam.sahip.tek<{ degisme: string | null; ref: string; son_hata: string | null }>(
    "SELECT degisme, degisme_ref::text AS ref, son_hata FROM logo_ayna_imlec WHERE tur = 'satis-siparisi'");

  before(async () => {
    ortam = await testVeritabaniKur('logodegisenler');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'dg-yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'dg-yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    const cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    const rol = await ortam.vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('gecici_dg_acan', 'gecici_dg_acan') RETURNING id");
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    for (const islem of ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku']) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol!.id, islem]);
    acanId = await ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'ORN Kisi dg-acan', kullaniciAdi: 'dg-acan', parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol!.id);
      await rolAl(db, yoneticiId, id, yoneticiRolu!.id);
      return id;
    });
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('DG-', 0) ON CONFLICT DO NOTHING");
    kartKodu = (await sahip.tek<{ stok_kodu: string }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('dg-1', 'mamul', 'DG-', 1, 'aktif', $1, $2, $2) RETURNING stok_kodu`, [JSON.stringify({ id: 'dg-1', com: { ad: 'ORN mil', birim: 'adet' } }), yoneticiId]))!.stok_kodu;
    const firma = await app.inject({
      method: 'POST', url: '/api/musteri-tedarikci/firmalar/ekle', headers: { cookie: cerez, 'istek-kimligi': randomUUID() },
      payload: { ad: 'ORN alici', tur: 'musteri', logoCariKodu: 'ORN-C-DG' },
    });
    assert.equal(firma.statusCode, 200, firma.body);
    kopru = await sahteKopruAc();
    veri = sahteSatisSiparisiKur(kopru);
    degisenler = sahteDegisenlerKur(kopru);
    veri.siparisler.push(
      siparis(501, '2026-11-20', 'ORN-YOK-9'),
      siparis(502, '2026-10-01', kartKodu),
      siparis(503, '2026-11-21', kartKodu),
      siparis(504, '2026-11-22', 'ORN-YOK-9'),
    );
    for (const anahtar of ['logo.baglanti', 'logo.satis-siparisi-otomatik-alma']) {
      await sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id, guncelleme) VALUES ($1, 'true'::jsonb, $2, $3)
         ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = EXCLUDED.guncelleme`,
        [anahtar, acanId, ACILMA]);
    }
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('DG-1 ilk tur değişenleri okumaz, imleci turun 10 dk gerisine kurar', async () => {
    await tur(SIMDI);
    assert.deepEqual([(await ayna(501))?.durum, (await ayna(502))?.durum, (await ayna(503))?.durum, (await ayna(504))?.durum], ['salt', 'salt', 'alindi', 'salt']);
    assert.equal(degisenler.istekler.filter((i) => i.yol === '/api/SalesOrder/changed').length, 0);
    assert.deepEqual(await imlec(), { degisme: '2026-12-12T08:50:00.000', ref: '0', son_hata: null });
  });

  test('DG-2 Logo\'da eksiği giderilen fiş 30 dk beklemeden alınır; geçmiş fişin yalnız başlığı güncellenir; alınmış fiş yalnız durum için okunur; imleç son değişende', async () => {
    veri.siparisler.find((o) => o['logicalRef'] === 501)!['lines'] = [satir(5011, kartKodu)];
    degisenler.basliklar['satis-siparisi'].push(
      degisen(501, '2026-11-20', '2026-12-12T12:01:00.000+03:00'),
      degisen(503, '2026-11-21', '2026-12-12T12:02:00.000+03:00'),
      degisen(502, '2026-10-01', '2026-12-12T12:03:00.000+03:00', { netAmount: 1500 }),
    );
    const once = [icerikIstegi(501), icerikIstegi(502), icerikIstegi(503)];
    await tur(sonra(5));
    const istek = degisenler.istekler.find((i) => i.yol === '/api/SalesOrder/changed');
    assert.deepEqual([istek?.sorgu['after'], istek?.sorgu['since'], istek?.sorgu['from']], ['2026-12-12T08:50:00.000Z', '0', '2000-01-01']);
    const a1 = await ayna(501);
    assert.equal(a1?.durum, 'alindi', JSON.stringify(a1));
    assert.equal(icerikIstegi(501), once[0]! + 1);
    const a2 = await ayna(502);
    assert.deepEqual([a2?.durum, a2?.nedenler, a2?.satirlar, Number(a2?.net)], ['salt', [CORE_A_AL_ILETILERI.gecmis], [], 1500], 'geçmiş: başlık güncel, içerik okunmaz');
    assert.equal(icerikIstegi(502), once[1]);
    // 4635: alınmış fişin yalnız Logo durumu için içerik bir kez okunur; değerlendirme ve alma yeniden koşmaz (DG-9).
    assert.equal(icerikIstegi(503), once[2]! + 1, 'alınmış fiş durum için bir kez okunur');
    assert.equal((await ayna(503))?.durum, 'alindi');
    assert.deepEqual(await imlec(), { degisme: '2026-12-12T09:03:00.000', ref: '502', son_hata: null });
  });

  test('DG-3 sonraki tur imleçten sorar; yeni değişen yoksa hiçbir içerik okunmaz', async () => {
    const once = kopru.istekler.filter((i) => i.yol.endsWith('/content')).length;
    await tur(sonra(10));
    const son = degisenler.istekler.filter((i) => i.yol === '/api/SalesOrder/changed').at(-1);
    assert.deepEqual([son?.sorgu['after'], son?.sorgu['since']], ['2026-12-12T09:03:00.000Z', '502']);
    assert.equal(kopru.istekler.filter((i) => i.yol.endsWith('/content')).length, once);
  });

  test('DG-4 dolu sayfada devam edilir: aynı turda iki sayfa işlenir', async () => {
    degisenler.sayfa = 1;
    degisenler.basliklar['satis-siparisi'].push(
      degisen(504, '2026-11-22', '2026-12-12T12:20:00.000+03:00', { netAmount: 1200 }),
      degisen(502, '2026-10-01', '2026-12-12T12:21:00.000+03:00', { netAmount: 1700 }),
    );
    await tur(sonra(15));
    assert.equal(Number((await ayna(502))?.net), 1700);
    assert.equal((await ayna(504))?.durum, 'salt', 'eksiği sürüyor');
    assert.equal((await imlec())?.degisme, '2026-12-12T09:21:00.000');
    degisenler.sayfa = 200;
  });

  // 4635 D2 (Risk 1-3, Test plan bakışı): alınmış fişin Logo onay, sevk ve kapanma durumu aynaya yazılır; CORE kaydı, aynanın alınma izi
  // ve CORE sipariş sayısı değişmez; eski değişme zamanlı okuma yenisini ezmez, eşitte son okuma yazılır.
  const durumu = (ref: number) => ortam.sahip.tek<{
    id: number; durum: string; core_id: number | null; nedenler: string[]; logo_durumu: number | null; logo_iptal: boolean | null;
    satirlar: { ref: number; sevkEdilen: string; kapali: boolean; iptal: boolean; onayDurumu: number | null }[] | null; degisme: string | null;
  }>(`SELECT id, durum, core_id, nedenler, logo_durumu, logo_iptal, logo_satir_durumlari AS satirlar, logo_durum_degisme AS degisme
        FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = $1`, [ref]);
  const siparisSayisi = async (): Promise<number> => Number((await ortam.sahip.tek<{ n: string }>('SELECT count(*)::text AS n FROM siparisler_siparis'))!.n);
  const kalemSayisi = async (id: number): Promise<number> =>
    Number((await ortam.sahip.tek<{ n: string }>('SELECT count(*)::text AS n FROM siparisler_siparis_satiri WHERE siparis_id = $1', [id]))!.n);

  test('DG-9 alınmış fişin Logo durumu (kısmi sevk, eklenen satır, satır onayı) aynaya yazılır; CORE sipariş ve kalemi değişmez', async () => {
    const once = await durumu(503);
    assert.equal(once?.durum, 'alindi');
    assert.ok(once?.satirlar !== null && once?.satirlar.length === 1, 'alındığı andaki satır durumu yazılı');
    const [siparisOnce, kalemOnce] = [await siparisSayisi(), await kalemSayisi(once!.core_id!)];
    const o = veri.siparisler.find((x) => x['logicalRef'] === 503)!;
    o['lines'] = [{ ...satir(5031, kartKodu), shippedQuantity: 4, status: 4 }, { ...satir(5032, kartKodu), status: 2 }];
    degisenler.basliklar['satis-siparisi'].push(degisen(503, '2026-11-21', '2026-12-12T12:30:00.000+03:00'));
    await tur(sonra(16));
    const a = await durumu(503);
    assert.deepEqual([a?.durum, a?.core_id, a?.nedenler], [once?.durum, once?.core_id, once?.nedenler], 'alınma izi değişmez');
    assert.deepEqual(a?.satirlar?.map((x) => [x.ref, x.sevkEdilen, x.kapali, x.onayDurumu]), [[5031, '4', false, 4], [5032, '0', false, 2]]);
    assert.deepEqual([a?.logo_durumu, a?.logo_iptal, a?.degisme], [4, false, '2026-12-12T12:30:00.000']);
    assert.equal(await siparisSayisi(), siparisOnce, 'ikinci CORE siparişi açılmaz');
    assert.equal(await kalemSayisi(once!.core_id!), kalemOnce, 'Logo\'da eklenen satır CORE kalemi olmaz');
  });

  test('DG-10 Logo\'da satır kapanınca yazılır; eski değişme zamanlı okuma yenisini ezmez, eşitte son okuma yazılır', async () => {
    const o = veri.siparisler.find((x) => x['logicalRef'] === 503)!;
    o['lines'] = [{ ...satir(5031, kartKodu), shippedQuantity: 10, closed: true, status: 4 }, { ...satir(5032, kartKodu), closed: true, status: 2 }];
    degisenler.basliklar['satis-siparisi'].push(degisen(503, '2026-11-21', '2026-12-12T12:40:00.000+03:00'));
    await tur(sonra(17));
    const a = await durumu(503);
    assert.deepEqual(a?.satirlar?.map((x) => x.kapali), [true, true]);
    const eski = { ref: 5031, kod: null, miktar: '10', sevkEdilen: '0', kapali: false, iptal: false, onayDurumu: 4 };
    const yaz = (degisme: string) => ortam.vt.tx((db) => logoDurumuYaz(db, a!.id, { logoDurumu: 2, iptal: false, satirlar: [eski], degisme, simdi: sonra(18) }));
    assert.equal(await yaz('2026-12-12T12:35:00.000'), false, 'eski okuma yazılmaz');
    assert.deepEqual((await durumu(503))?.satirlar?.map((x) => x.kapali), [true, true]);
    assert.equal(await yaz('2026-12-12T12:40:00.000'), true, 'eşit zamanda son okuma yazılır');
    assert.deepEqual([(await durumu(503))?.logo_durumu, (await durumu(503))?.satirlar?.length], [2, 1]);
  });

  test('DG-11 alınmamış (salt) satıra Logo durumu yazılmaz; yeniden alım tetiklenmez', async () => {
    const a = await durumu(502);
    assert.equal(a?.durum, 'salt');
    const yazildi = await ortam.vt.tx((db) => logoDurumuYaz(db, a!.id, { logoDurumu: 4, iptal: false, satirlar: [], degisme: null, simdi: sonra(19) }));
    assert.equal(yazildi, false);
    assert.deepEqual([(await durumu(502))?.satirlar, (await durumu(502))?.logo_iptal], [null, null], 'boş: Logo\'da bilinmiyor');
  });

  test('DG-5 tam okumada Logo\'da silinen alınmamış fiş: CORE numarası ayrılmışsa iptal olur (4763), numarasızsa aynadan kalkar; alınmış ve listede kalan satır durur', async () => {
    veri.siparisler.splice(veri.siparisler.findIndex((o) => o['logicalRef'] === 504), 1);
    veri.siparisler.splice(veri.siparisler.findIndex((o) => o['logicalRef'] === 503), 1);
    await tur(sonra(20));
    assert.equal((await ayna(504))?.durum, 'salt', 'artımlı turda dokunulmaz');
    const no = await ortam.sahip.tek<{ no: string }>("SELECT ayrilan_no AS no FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = 504");
    assert.ok(no?.no != null, 'eksikli belge numarasıyla bekliyordu');
    await tur(sonra(24 * 60 + 1));
    const a4 = await ayna(504);
    assert.deepEqual([a4?.durum, a4?.nedenler], ['iptal', [LOGODA_YOK_ILETISI]]);
    veri.siparisler.push(siparis(506, '2026-10-30', kartKodu));
    await tur(sonra(24 * 60 + 5));
    assert.equal((await ayna(506))?.durum, 'salt', 'anahtardan önceki tarihli, numarasız');
    veri.siparisler.splice(veri.siparisler.findIndex((o) => o['logicalRef'] === 506), 1);
    await tur(sonra(2 * 24 * 60 + 10));
    assert.equal(await ayna(506), null);
    assert.equal((await ayna(503))?.durum, 'alindi', 'alınmış satır Logo\'da silinse de kalır');
    assert.equal((await ayna(502))?.durum, 'salt');
    assert.equal((await imlec())?.son_hata, null);
    // Silinen satır denetim kaydında (Risk 4515 D3b notu 2).
    const d = await ortam.sahip.tek<{ govde: { silinen: { logoKayitNo: number }[]; neden: string } }>(
      "SELECT govde FROM denetim_kaydi WHERE yol = '/is/logo-senkron' AND govde->>'islem' = 'logoda-yok' ORDER BY id LIMIT 1");
    assert.deepEqual(d?.govde.silinen.map((x) => x.logoKayitNo), [504]);
    assert.equal(d?.govde.neden, LOGODA_YOK_ILETISI);
  });

  test('DG-6 değişenler okunamazsa tür hata yazar, değişen imleci ilerlemez', async () => {
    const onceki = (await imlec())!.degisme;
    degisenler.basliklar['satis-siparisi'].push({ logicalRef: 505, number: 'ORN-DG-505', date: '2026-11-25', status: 'bozuk', cancelled: false, modifiedAt: '2026-12-13T09:00:00.000+03:00' });
    await tur(sonra(24 * 60 + 30));
    const i = await imlec();
    assert.match(i?.son_hata ?? '', /değişenleri okunamadı/);
    assert.equal(i?.degisme, onceki);
  });

  test('DG-7 Logo listesi boş dönerse (eksiksiz de olsa) aynadan satır silinmez', async () => {
    const yedek = veri.siparisler.splice(0, veri.siparisler.length);
    degisenler.basliklar['satis-siparisi'].splice(0, degisenler.basliklar['satis-siparisi'].length);
    await tur(sonra(3 * 24 * 60));
    assert.equal((await ayna(502))?.durum, 'salt');
    veri.siparisler.push(...yedek);
  });

  test('DG-8 sayfa sınırına takılan (eksik okunan) listede görülmeyen alınmamış satır silinmez (Test 4515 D3b)', async () => {
    const i = veri.siparisler.findIndex((o) => o['logicalRef'] === 502);
    const [o502] = veri.siparisler.splice(i, 1);
    veri.hepDevam = true;
    await tur(sonra(5 * 24 * 60));
    assert.equal((await ayna(502))?.durum, 'salt');
    veri.hepDevam = false;
    if (o502 !== undefined) veri.siparisler.push(o502);
  });

  test('DG-9 (4763) açılmış siparişin eksik satırı Logo\'daki son haliyle girer; Logo\'da iptal edilen ya da dövizi değişen siparişe satır eklenmez', async () => {
    const iki = (ref: number) => {
      const x = siparis(ref, '2026-11-25', kartKodu);
      return { ...x, lines: [...x.lines, { ...x.lines[0]!, logicalRef: ref * 10 + 2, code: 'ORN-YOK-9' }] };
    };
    const [son, iptal, doviz] = [iki(521), iki(522), iki(523)];
    veri.siparisler.push(son, iptal, doviz);
    const kalemler = async (ref: number) => (await ortam.sahip.sorgu<{ miktar: string }>(
      'SELECT miktar::float8::text AS miktar FROM siparisler_siparis_satiri WHERE siparis_id = $1 ORDER BY sira', [(await ayna(ref))!.core_id])).map((x) => x.miktar);
    const ilk = String(son.lines[0]!.quantity);
    await tur(sonra(6 * 24 * 60));
    for (const ref of [521, 522, 523]) assert.deepEqual([(await ayna(ref))?.durum, await kalemler(ref)], ['alindi', [ilk]], String(ref));
    for (const x of [son, iptal, doviz]) Object.assign(x.lines[1]!, { code: kartKodu, quantity: 4 });
    Object.assign(iptal, { cancelled: true });
    Object.assign(doviz, { currencyType: 1, rate: 40 });
    degisenler.basliklar['satis-siparisi'].push(...[521, 522, 523].map((ref) => degisen(ref, '2026-11-25', '2026-12-18T12:05:00.000+03:00')));
    await tur(sonra(6 * 24 * 60 + 10));
    assert.deepEqual([await kalemler(521), (await ayna(521))?.nedenler], [[ilk, '4'], []]);
    assert.deepEqual([await kalemler(522), (await ayna(522))?.nedenler], [[ilk], []]);
    assert.equal((await ortam.sahip.tek<{ durum: string }>('SELECT durum FROM siparisler_siparis WHERE id = $1', [(await ayna(522))!.core_id]))?.durum, 'iptal', 'bağsız taslak iptal olur');
    assert.deepEqual([await kalemler(523), (await ayna(523))?.nedenler[0]], [[ilk], SATIS_SIPARISI_ILETILERI.paraDegismis]);
  });
});
