import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AlternatifKullanimlariCevabi, EmirAlternatifleriCevabi } from '#paylasilan/sozlesme/emir-alternatifleri.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { kablola } from '../../../kablolama.ts';
import { bilesenIkamesiGeriAl, bilesenIkamesiYap, emirAlternatifSiparisleriCozucusu, kosulluIkameYap, ppapDurumuCozucusu } from '../disari.ts';
import { emrinAlternatifSiparisleri } from '../../satin-alma/disari.ts';
import { parcaninOnayliPpapDurumu } from '../../kalite-merkezi/disari.ts';
import { ALT, IZ_BELIRSIZ, IZ_KAPSAM, IZ_PPAP } from './kurallar.ts';

// 4280 D4: emirde alternatif seçimi (UE-ALT 1-10, Risk r1-r4). Koşul emrin bağlamıyla (mamul, siparişin müşterisi, bileşenin iş emri
// operasyonu) hesaplanır; müşteri onayı kalanı emirler arası toplamdır. Veriler uydurmadır (ORN-), tarihler sabit uzak günlerdir.
const PAROLA = 'dogru-parola-1';

describe('4280 D4: emirde alternatif seçimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', cam: '' };
  let sira = 0;
  const f = { mamul: 0, baskaMamul: 0, firma: 0, satir: 0, ist: 0, tip: 0 };
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const post = (cerez: string, url: string, payload: unknown) =>
    app.inject({ method: 'POST', url: `/api${url}`, payload: payload as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const get = (cerez: string, url: string) => app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: cerez } });
  const hata = (r: { body: string }) => (JSON.parse(r.body) as { mesaj?: string }).mesaj;

  const kart = async (tur: string, kayit: Record<string, unknown> = {}, durum = 'aktif'): Promise<number> => {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-EAS-', $3, $4, $5, $6, $6) RETURNING no`,
      [`orn-eas-${String(sira)}`, tur, sira, durum, JSON.stringify({ id: `orn-eas-${String(sira)}`, com: { ad: `ORN kart ${String(sira)}`, birim: 'kg' }, ...kayit }), yoneticiId]))!.no;
  };
  // Her senaryo kendi kalite değerleriyle ana ve alternatif kart açar: setler birbirinin kartına uymaz.
  const hammadde = (kalite: string, durum = 'aktif') => kart('hammadde', { fam: 'metal', cls: 'celik', grade: kalite, form: 'cubuk', dims: { d: 50, l: 3000 }, opts: {} }, durum);
  const ikili = async () => {
    sira += 1;
    const [a, b] = [`ORN-A${String(sira)}`, `ORN-B${String(sira)}`];
    return { ana: await hammadde(a), alt: await hammadde(b), degerler: [a, b] };
  };
  const kosul = (kosullar: unknown[], ek: Record<string, unknown> = {}) => ({ kosullar, ekIslem: null, onayGerekir: false, bitis: null, miktarSiniri: null, ...ek });
  const setAc = async (anaNo: number, degerler: string[], ks: unknown, ad = `ORN set ${String(++sira)}`): Promise<number> => {
    const r = await post(c.yonetici, '/malzeme-alternatifleri/setler/kaydet', {
      anaNo, ad, tur: 'tam', kullanimYerleri: ['uretim', 'talep'], notu: null, genisOnay: false, nitelikler: [{ nitelik: 'kalite', degerler, alt: null, ust: null }], kosul: ks,
    });
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as { id: number }).id;
  };
  const onayEkle = async (setId: number, ek: Record<string, unknown> = {}): Promise<number> => {
    const r = await post(c.yonetici, `/malzeme-alternatifleri/setler/${String(setId)}/onay-ekle`, {
      firmaId: f.firma, mamulNo: null, onayNo: `ORN-ONAY-${String(++sira)}`, baslangic: '2020-01-01', bitis: '2099-12-31', miktarSiniri: null, ...ek,
    });
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as { id: number }).id;
  };
  // Emir 5 adet, bileşen adet başına 2 kg: brüt ihtiyaç 10.
  const emir = async (anaNo: number, g: { mamul?: number; satir?: number | null; miktar?: string } = {}): Promise<number> => {
    const v = o().sahip;
    const e = (await v.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum, malzeme_no, siparis_satiri_id) VALUES ('P-EAS', 'Deneme', 5, $1, $2, 'planli', $3, $4) RETURNING id",
      [f.ist, yoneticiId, g.mamul ?? f.mamul, g.satir === undefined ? f.satir : g.satir]))!.id;
    const ie = (await v.tek<{ id: number }>('INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad) VALUES ($1, 1, 10, $2, $3) RETURNING id',
      [e, f.tip, 'OP 10']))!.id;
    await v.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) VALUES ($1, $2, $3)', [ie, anaNo, g.miktar ?? '2']);
    return e;
  };
  const surum = async (id: number) => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  const oku = async (id: number) => {
    const r = await get(c.yonetici, `/uretim-emirleri/${String(id)}/alternatifler`);
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as EmirAlternatifleriCevabi;
  };
  const sec = async (id: number, g: { anaNo: number; alternatifNo: number; onayId?: number | null; belirsizKabul?: boolean; kapsamDegistiKabul?: boolean; ppapKabul?: boolean }) =>
    post(c.yonetici, `/uretim-emirleri/${String(id)}/alternatif-sec`, { onayId: null, ...g, surum: await surum(id) });
  const geriAl = async (id: number, alternatifNo: number) => post(c.yonetici, `/uretim-emirleri/${String(id)}/alternatif-geri-al`, { alternatifNo, surum: await surum(id) });
  const ikame = (id: number) => o().sahip.tek<{ alt: number; kaynak: string; onay: number | null; miktar: string | null }>(
    'SELECT alternatif_malzeme_no AS alt, kaynak, onay_id AS onay, miktar::text AS miktar FROM uretim_emirleri_bilesen_ikamesi WHERE uretim_emri_id = $1', [id]);
  const bilesen = async (id: number) => (await o().sahip.sorgu<{ no: number }>(
    'SELECT b.malzeme_no AS no FROM uretim_emirleri_is_emri_bileseni b JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id WHERE i.uretim_emri_id = $1', [id])).map((x) => x.no);
  const islemliKisi = async (kullaniciAdi: string, islemler: string[]): Promise<string> => {
    const rol = (await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`test_${kullaniciAdi}`]))!;
    for (const islem of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, yeni, rol.id);
      for (const r of kisi.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, yeni, r.id);
    });
    return giris(kullaniciAdi);
  };
  // PPAP durumu ve satın alma siparişleri başka modüllerdedir; testte çözücü yerine sabit cevap konur, sonra gerçeği geri bağlanır.
  const ppapIle = async <T>(durum: string | null, is: () => Promise<T>): Promise<T> => {
    ppapDurumuCozucusu(async () => durum);
    try { return await is(); } finally { ppapDurumuCozucusu(parcaninOnayliPpapDurumu); }
  };
  const rezerve = (id: number, no: number, miktar = '1') =>
    o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, $3)', [no, id, miktar]);

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('ue_alternatif_secimi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c.yonetici = await giris('yonetici');
    const rol = (await ortam.vt.tx((db) => db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'cam'")))!;
    await ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'Deneme Cam', kullaniciAdi: 'cam', parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
    });
    c.cam = await giris('cam');
    const s = ortam.sahip;
    await s.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-EAS-', 0) ON CONFLICT (onek) DO NOTHING");
    f.mamul = await kart('mamul');
    f.baskaMamul = await kart('mamul');
    f.firma = (await s.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri EAS', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const siparis = (await s.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, olusturan_id)
       VALUES ('ORN-SP-EAS', 'taslak', $1, current_date, current_date + 10, 'TRY', 20, $2) RETURNING id`, [f.firma, yoneticiId]))!.id;
    f.satir = (await s.tek<{ id: number }>(
      "INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, 5, 10, 'uret') RETURNING id", [siparis, f.mamul]))!.id;
    const im = (await s.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('EAS', 'Deneme Merkezi') RETURNING id"))!.id;
    f.ist = (await s.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('EAS1', 'Deneme', $1, true) RETURNING id", [im]))!.id;
    f.tip = (await s.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORN-EAS-T', 'ORN Torna', 'TAL') RETURNING id"))!.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('okuma: bileşen, ihtiyaç, koşul sonucu ve nedeni, onay kalanı; hammadde dışı bileşen ve alternatifsiz kart', async () => {
    const k = await ikili();
    const set = await setAc(k.ana, k.degerler, kosul([{ tur: 'mamul', mamulNo: f.baskaMamul, firmaId: null, operasyon: null }]));
    const e = await emir(k.ana);
    const yari = await kart('sarf');
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [e, yari]);
    const r = await oku(e);
    assert.equal(r.acik, true);
    assert.deepEqual(r.bilesenler.map((b) => [b.anaNo, b.ihtiyac, b.ikame]), [[k.ana, '10', null]], 'hammadde dışı bileşen gelmez');
    const sc = r.bilesenler[0]!.secenekler;
    assert.deepEqual(sc.map((x) => [x.no, x.setId, x.kosul?.sonuc, x.kosul?.nedenler]), [[k.alt, set, 'gecmez', ['Yalnız belirli mamullerde']]]);
    assert.equal(sc[0]!.engel, ALT.kosulDisi('Yalnız belirli mamullerde'));
    const bos = await ikili();
    assert.deepEqual((await oku(await emir(bos.ana))).bilesenler.map((b) => b.secenekler), [[]], 'alternatifi olmayan kart: boş seçenek');
    const rr = await post(c.yonetici, `/uretim-emirleri/${String(e)}/alternatif-sec`, { anaNo: k.ana, alternatifNo: k.alt, onayId: null, surum: await surum(e) });
    assert.equal(rr.statusCode, 409);
    assert.equal(hata(rr), ALT.kosulDisi('Yalnız belirli mamullerde'));
    assert.deepEqual(await bilesen(e), [k.ana, yari]);
  });

  test('sağlam: koşulu tutan (mamul + müşteri + üretim adımı) set seçilir; bileşen alternatife geçer, sürüm 1 artar, ikame miktar ve kaynakla', async () => {
    const k = await ikili();
    const set = await setAc(k.ana, k.degerler, kosul([
      { tur: 'mamul', mamulNo: f.mamul, firmaId: null, operasyon: null }, { tur: 'musteri', mamulNo: null, firmaId: f.firma, operasyon: null },
      { tur: 'operasyon', mamulNo: null, firmaId: null, operasyon: 'ORN Torna' },
    ], { ekIslem: 'ORN ek işlem' }));
    const e = await emir(k.ana);
    assert.equal((await oku(e)).bilesenler[0]!.secenekler[0]!.kosul?.sonuc, 'gecer');
    const s0 = await surum(e);
    const r = await sec(e, { anaNo: k.ana, alternatifNo: k.alt });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(await surum(e), s0 + 1);
    assert.deepEqual(await bilesen(e), [k.alt]);
    assert.deepEqual(await ikame(e), { alt: k.alt, kaynak: 'Üretim emri', onay: null, miktar: '10.000' });
    const b = (await oku(e)).bilesenler[0]!;
    assert.equal(b.ikame?.geriAlinir, true);
    assert.match(b.ikame?.kart ?? '', /Ek işlem: ORN ek işlem/);
    assert.equal((await o().sahip.tek<{ s: number }>('SELECT alternatif_seti_id AS s FROM uretim_emirleri_bilesen_ikamesi WHERE uretim_emri_id = $1', [e]))!.s, set);
  });

  test('3: onay isteyen sette onay zorunlu; kalan emirler arası toplamdan düşer, yetmeyince 409; geri al kalanı açar, yeniden seçim düşer', async () => {
    const k = await ikili();
    const set = await setAc(k.ana, k.degerler, kosul([], { onayGerekir: true }));
    const onay = await onayEkle(set, { miktarSiniri: 25 });
    const [e1, e2, e3] = [await emir(k.ana), await emir(k.ana), await emir(k.ana)];
    assert.equal(hata(await sec(e1, { anaNo: k.ana, alternatifNo: k.alt })), ALT.onayGerekir);
    assert.equal((await sec(e1, { anaNo: k.ana, alternatifNo: k.alt, onayId: onay })).statusCode, 200);
    assert.deepEqual(await ikame(e1), { alt: k.alt, kaynak: 'Üretim emri', onay, miktar: '10.000' });
    assert.equal((await oku(e2)).bilesenler[0]!.secenekler[0]!.onaylar[0]!.kalan, '15');
    assert.equal((await sec(e2, { anaNo: k.ana, alternatifNo: k.alt, onayId: onay })).statusCode, 200);
    const o3 = (await oku(e3)).bilesenler[0]!.secenekler[0]!.onaylar[0]!;
    assert.deepEqual([o3.kalan, o3.neden], ['5', ALT.onayKalani('5', '10')]);
    assert.equal(hata(await sec(e3, { anaNo: k.ana, alternatifNo: k.alt, onayId: onay })), ALT.onayKalani('5', '10'));
    // Ters sıra: geri al -> kalan açılır -> yeniden seçim yeniden düşer.
    const g1 = await geriAl(e1, k.alt);
    assert.equal(g1.statusCode, 200, g1.body);
    assert.deepEqual(await bilesen(e1), [k.ana]);
    assert.equal((await oku(e3)).bilesenler[0]!.secenekler[0]!.onaylar[0]!.kalan, '15');
    assert.equal((await sec(e3, { anaNo: k.ana, alternatifNo: k.alt, onayId: onay })).statusCode, 200);
    assert.equal((await oku(e1)).bilesenler[0]!.secenekler[0]!.onaylar[0]!.kalan, '5');
  });

  test('3 kolları: başka sete ait, iptal edilmiş onay ve müşterisi olmayan emir reddedilir; sınırsız onay iki emirde geçer', async () => {
    const k = await ikili();
    const set = await setAc(k.ana, k.degerler, kosul([], { onayGerekir: true }));
    const diger = await ikili();
    const baskaSet = await setAc(diger.ana, diger.degerler, kosul([], { onayGerekir: true }));
    const baskaOnay = await onayEkle(baskaSet);
    const iptal = await onayEkle(set);
    const ip = await post(c.yonetici, `/malzeme-alternatifleri/onaylar/${String(iptal)}/iptal`, { surum: 1 });
    assert.equal(ip.statusCode, 200, ip.body);
    const e = await emir(k.ana);
    assert.equal(hata(await sec(e, { anaNo: k.ana, alternatifNo: k.alt, onayId: baskaOnay })), ALT.onayBaskaSet);
    assert.equal(hata(await sec(e, { anaNo: k.ana, alternatifNo: k.alt, onayId: iptal })), ALT.onayIptal);
    const sinirsiz = await onayEkle(set);
    const musterisiz = await emir(k.ana, { satir: null });
    assert.equal(hata(await sec(musterisiz, { anaNo: k.ana, alternatifNo: k.alt, onayId: sinirsiz })), ALT.musteriYok);
    assert.equal((await sec(e, { anaNo: k.ana, alternatifNo: k.alt, onayId: sinirsiz })).statusCode, 200);
    assert.equal((await sec(await emir(k.ana), { anaNo: k.ana, alternatifNo: k.alt, onayId: sinirsiz })).statusCode, 200);
    assert.deepEqual(await bilesen(musterisiz), [k.ana]);
  });

  test('2 ve 4: belirsiz koşul ve kapsamı değişmiş onay kabulsüz 409, kabulle geçer; iz ikamenin kaynağında', async () => {
    const k = await ikili();
    await setAc(k.ana, k.degerler, kosul([{ tur: 'musteri', mamulNo: null, firmaId: f.firma, operasyon: null }]));
    const e = await emir(k.ana, { satir: null });
    assert.equal(hata(await sec(e, { anaNo: k.ana, alternatifNo: k.alt })), ALT.belirsiz('Müşteri bilinmiyor'));
    assert.equal((await sec(e, { anaNo: k.ana, alternatifNo: k.alt, belirsizKabul: true })).statusCode, 200);
    assert.equal((await ikame(e))!.kaynak, `Üretim emri: ${IZ_BELIRSIZ}`);

    const m = await ikili();
    const set = await setAc(m.ana, m.degerler, kosul([], { onayGerekir: true }));
    const onay = await onayEkle(set);
    await o().sahip.sorgu("UPDATE malzeme_alternatif_seti SET ad = ad || ' (değişti)' WHERE id = $1", [set]);
    const e2 = await emir(m.ana);
    assert.equal((await oku(e2)).bilesenler[0]!.secenekler[0]!.onaylar[0]!.ozetDegisti, true);
    assert.equal(hata(await sec(e2, { anaNo: m.ana, alternatifNo: m.alt, onayId: onay })), ALT.kapsamDegisti);
    assert.equal((await sec(e2, { anaNo: m.ana, alternatifNo: m.alt, onayId: onay, kapsamDegistiKabul: true })).statusCode, 200);
    assert.equal((await ikame(e2))!.kaynak, `Üretim emri: ${IZ_KAPSAM}`);
  });

  test('5, 6, 7: set sınırı, ana karttan ayırma, onaysız alternatif kart reddedilir; bileşen değişmez', async () => {
    const k = await ikili();
    await setAc(k.ana, k.degerler, kosul([], { miktarSiniri: 15 }));
    const e1 = await emir(k.ana);
    assert.equal((await sec(e1, { anaNo: k.ana, alternatifNo: k.alt })).statusCode, 200);
    const e2 = await emir(k.ana);
    assert.equal(hata(await sec(e2, { anaNo: k.ana, alternatifNo: k.alt })), ALT.setSiniri('5', '10'));
    const a = await ikili();
    await setAc(a.ana, a.degerler, kosul([]));
    const e3 = await emir(a.ana);
    await rezerve(e3, a.ana);
    assert.equal(hata(await sec(e3, { anaNo: a.ana, alternatifNo: a.alt })), ALT.anaKullanildi);
    assert.deepEqual(await bilesen(e3), [a.ana]);
    sira += 1;
    const [g1, g2] = [`ORN-C${String(sira)}`, `ORN-D${String(sira)}`];
    const ana = await hammadde(g1);
    const onaysiz = await hammadde(g2, 'onayda');
    assert.equal((await post(c.yonetici, '/malzeme-alternatifleri/setler/kaydet', {
      anaNo: ana, ad: 'ORN onaysız', tur: 'tam', kullanimYerleri: ['uretim'], notu: null, genisOnay: false,
      nitelikler: [{ nitelik: 'kalite', degerler: [g1, g2], alt: null, ust: null }], kosul: kosul([]),
    })).statusCode, 200);
    const e4 = await emir(ana);
    const sc = (await oku(e4)).bilesenler[0]!.secenekler;
    assert.ok(sc.every((x) => x.no !== onaysiz || x.engel === ALT.kartOnaysiz), 'onaysız kart listede varsa engelli');
    const r = await sec(e4, { anaNo: ana, alternatifNo: onaysiz });
    assert.equal(r.statusCode, 409);
    assert.ok([ALT.kartOnaysiz, ALT.secenekDegil].includes(hata(r) as never), hata(r));
  });

  test('10: geri al yalnız elle seçilende; alternatiften ayırma varken 409; silinen satır denetim ekinde; satın alma ikamesi burada geri alınmaz', async () => {
    const k = await ikili();
    const set = await setAc(k.ana, k.degerler, kosul([], { onayGerekir: true }));
    const onay = await onayEkle(set);
    const e = await emir(k.ana);
    assert.equal((await sec(e, { anaNo: k.ana, alternatifNo: k.alt, onayId: onay })).statusCode, 200);
    await rezerve(e, k.alt);
    assert.equal(hata(await geriAl(e, k.alt)), ALT.geriAlKullanildi);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [e]);
    assert.equal((await geriAl(e, k.alt)).statusCode, 200);
    const iz = await o().sahip.tek<{ ek: { onayId?: number; miktar?: string; kaynak?: string; kisiId?: number; kart?: string }[] }>(
      "SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = '/uretim-emirleri/:id/alternatif-geri-al' ORDER BY id DESC LIMIT 1");
    assert.deepEqual([iz!.ek[0]!.onayId, iz!.ek[0]!.miktar, iz!.ek[0]!.kisiId, iz!.ek[1]!.kaynak], [onay, '10.000', yoneticiId, 'Üretim emri']);
    assert.match(iz!.ek[2]!.kart ?? '', /ORN set/);
    assert.equal(hata(await geriAl(e, k.alt)), ALT.ikameYok);

    const s = await ikili();
    const e2 = await emir(s.ana);
    await o().vt.tx((db) => bilesenIkamesiYap(db, yoneticiId, { uretimEmriId: e2, anaNo: s.ana, alternatifNo: s.alt, kaynak: 'Satın alma ORN-ST-1' }));
    assert.equal((await oku(e2)).bilesenler[0]!.ikame?.geriAlinir, false);
    assert.equal(hata(await geriAl(e2, s.alt)), ALT.geriAlKaynak);
    // Risk r2: sipariş iptali (satın alma kaynağı) elle seçilen ikameyi silmez.
    const e3 = await emir(k.ana);
    assert.equal((await sec(e3, { anaNo: k.ana, alternatifNo: k.alt, onayId: onay })).statusCode, 200);
    assert.equal(await o().vt.tx((db) => bilesenIkamesiGeriAl(db, yoneticiId, { uretimEmriId: e3, alternatifNo: k.alt, kaynakOnEki: 'Satın alma ' })), false);
    assert.equal((await ikame(e3))!.onay, onay);
  });

  test('r3: bileşen büyüyünce ikame aşım işaretli, onay kalanı bugünkü ihtiyaçla düşer', async () => {
    const k = await ikili();
    const set = await setAc(k.ana, k.degerler, kosul([], { onayGerekir: true }));
    const onay = await onayEkle(set, { miktarSiniri: 30 });
    const e = await emir(k.ana);
    assert.equal((await sec(e, { anaNo: k.ana, alternatifNo: k.alt, onayId: onay })).statusCode, 200);
    await o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri_bileseni b SET miktar = 3 FROM uretim_emirleri_is_emri i WHERE i.id = b.is_emri_id AND i.uretim_emri_id = $1`, [e]);
    const b = (await oku(e)).bilesenler[0]!;
    assert.deepEqual([b.ihtiyac, b.ikame?.miktar, b.ikame?.asim], ['15', '10.000', true]);
    assert.equal((await oku(await emir(k.ana))).bilesenler[0]!.secenekler[0]!.onaylar[0]!.kalan, '15');
  });

  test('r1: iki emir onayın son kalanını aynı anda ister; biri yazar, öteki 409', async () => {
    const k = await ikili();
    const set = await setAc(k.ana, k.degerler, kosul([], { onayGerekir: true }));
    const onay = await onayEkle(set, { miktarSiniri: 15 });
    const [e1, e2] = [await emir(k.ana), await emir(k.ana)];
    const [s1, s2] = [await surum(e1), await surum(e2)];
    const sonuc = await Promise.all([
      post(c.yonetici, `/uretim-emirleri/${String(e1)}/alternatif-sec`, { anaNo: k.ana, alternatifNo: k.alt, onayId: onay, surum: s1 }),
      post(c.yonetici, `/uretim-emirleri/${String(e2)}/alternatif-sec`, { anaNo: k.ana, alternatifNo: k.alt, onayId: onay, surum: s2 }),
    ]);
    assert.deepEqual(sonuc.map((r) => r.statusCode).sort(), [200, 409]);
    assert.equal(hata(sonuc.find((r) => r.statusCode === 409)!), ALT.onayKalani('5', '10'));
  });

  test('8: iptal emirde seçim 409, eski sürüm 409; yetkisiz (düzenle yok) üç uçta 403', async () => {
    const k = await ikili();
    await setAc(k.ana, k.degerler, kosul([]));
    const e = await emir(k.ana);
    const eski = await post(c.yonetici, `/uretim-emirleri/${String(e)}/alternatif-sec`, { anaNo: k.ana, alternatifNo: k.alt, onayId: null, surum: (await surum(e)) + 5 });
    assert.equal(eski.statusCode, 409);
    for (const r of [
      await get(c.cam, `/uretim-emirleri/${String(e)}/alternatifler`),
      await post(c.cam, `/uretim-emirleri/${String(e)}/alternatif-sec`, { anaNo: k.ana, alternatifNo: k.alt, onayId: null, surum: await surum(e) }),
      await post(c.cam, `/uretim-emirleri/${String(e)}/alternatif-geri-al`, { alternatifNo: k.alt, surum: await surum(e) }),
    ]) assert.equal(r.statusCode, 403, r.body);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [e]);
    assert.equal((await sec(e, { anaNo: k.ana, alternatifNo: k.alt })).statusCode, 409);
    assert.equal((await oku(e)).acik, false);
    assert.deepEqual(await bilesen(e), [k.ana]);
  });

  test('D6a UE-ALT-12: onaylı ya da şartlı PPAP onaysız seçimde teyit ister, kabulle kaynakta iz; onaylı seçimde ve PPAP yokken uyarı yok', async () => {
    const k = await ikili();
    await setAc(k.ana, k.degerler, kosul([]));
    const e = await emir(k.ana);
    await ppapIle('onaylandi', async () => {
      assert.equal((await oku(e)).bilesenler[0]!.secenekler[0]!.ppap, true);
      const r = await sec(e, { anaNo: k.ana, alternatifNo: k.alt });
      assert.equal(r.statusCode, 409);
      assert.equal(hata(r), ALT.ppap);
      assert.equal((await sec(e, { anaNo: k.ana, alternatifNo: k.alt, ppapKabul: true })).statusCode, 200);
    });
    assert.equal((await ikame(e))!.kaynak, `Üretim emri: ${IZ_PPAP}`);
    // Ters sıra: PPAP sonradan onaylandı; var olan ikame bozulmaz, okumada kalır.
    await ppapIle('onaylandi', async () => assert.equal((await oku(e)).bilesenler[0]!.ikame?.alternatifNo, k.alt));
    const m = await ikili();
    const set = await setAc(m.ana, m.degerler, kosul([], { onayGerekir: true }));
    const onay = await onayEkle(set);
    const e2 = await emir(m.ana);
    await ppapIle('sartli', async () => {
      assert.equal((await oku(e2)).bilesenler[0]!.secenekler[0]!.ppap, false, 'müşteri onayına dayanan seçenek uyarmaz');
      assert.equal((await sec(e2, { anaNo: m.ana, alternatifNo: m.alt, onayId: onay })).statusCode, 200);
    });
    const n = await ikili();
    await setAc(n.ana, n.degerler, kosul([]));
    const e3 = await emir(n.ana);
    await ppapIle(null, async () => assert.equal((await sec(e3, { anaNo: n.ana, alternatifNo: n.alt })).statusCode, 200, 'PPAP yok: uyarı yok'));
  });

  test('D6a satın alma yolu: PPAP onaylı mamulde onaysız ikame yapılır, kaynakta PPAP izi (teyit sorulmaz)', async () => {
    const k = await ikili();
    const set = await setAc(k.ana, k.degerler, kosul([]));
    const e = await emir(k.ana);
    const r = await ppapIle('onaylandi', () => o().vt.tx((db) => kosulluIkameYap(db, yoneticiId, {
      uretimEmriId: e, anaNo: k.ana, alternatifNo: k.alt, kaynak: 'Satın alma ORN-T-1', kart: { setId: set, metin: 'ORN' },
    })));
    assert.deepEqual(r, { yapildi: true });
    assert.equal((await ikame(e))!.kaynak, `Satın alma ORN-T-1: ${IZ_PPAP}`);
  });

  test('D6a r5: koşula uymadığı için bağlanmayan alternatif siparişi emirde bilgi satırıdır; sipariş yoksa null', async () => {
    const k = await ikili();
    await setAc(k.ana, k.degerler, kosul([{ tur: 'mamul', mamulNo: f.baskaMamul, firmaId: null, operasyon: null }]));
    const e = await emir(k.ana);
    emirAlternatifSiparisleriCozucusu(async (_db, id) => (id === e ? [{ talepNo: 'ORN-T-9', anaNo: k.ana, alternatifNo: k.alt }] : []));
    try {
      const b = (await oku(e)).bilesenler[0]!;
      assert.equal(b.ikame, null);
      assert.deepEqual(b.satinAlmaUymayan, { talepNo: 'ORN-T-9', alternatifKod: b.secenekler[0]!.kod, neden: ALT.kosulDisi('Yalnız belirli mamullerde') });
    } finally { emirAlternatifSiparisleriCozucusu(emrinAlternatifSiparisleri); }
    assert.equal((await oku(e)).bilesenler[0]!.satinAlmaUymayan, null, 'gerçek satın almada sipariş yok');
  });

  test('D6a iz: kullanım listesi onay başına emirler ve miktar; toplam kalandaki kullanılandır (q1); geri alınan listede yok, denetimde var; yetki', async () => {
    const k = await ikili();
    const set = await setAc(k.ana, k.degerler, kosul([], { onayGerekir: true }));
    const onay = await onayEkle(set, { miktarSiniri: 100 });
    const [e1, e2] = [await emir(k.ana), await emir(k.ana, { miktar: '3' })];
    for (const e of [e1, e2]) assert.equal((await sec(e, { anaNo: k.ana, alternatifNo: k.alt, onayId: onay })).statusCode, 200);
    // Bileşen sonradan büyüdü: satır kullanımı max(kayıtlı miktar, bugünkü brüt) (r3).
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni b SET miktar = 4 FROM uretim_emirleri_is_emri i WHERE i.id = b.is_emri_id AND i.uretim_emri_id = $1', [e1]);
    const iz = async (cerez = c.yonetici) => {
      const r = await get(cerez, `/uretim-emirleri/alternatif-kullanimlari?setId=${String(set)}`);
      assert.equal(r.statusCode, 200, r.body);
      return r.json() as AlternatifKullanimlariCevabi;
    };
    const v = await iz();
    assert.deepEqual(v.satirlar.map((x) => [x.emirId, x.kullanim, x.onayId]).sort((a, b) => Number(a[0]) - Number(b[0])), [[e1, '20', onay], [e2, '15', onay]]);
    assert.equal(v.toplam, '35');
    const yeni = await emir(k.ana);
    const kalan = (await oku(yeni)).bilesenler[0]!.secenekler[0]!.onaylar[0]!.kalan;
    assert.equal(Number(kalan), 100 - Number(v.toplam), 'liste toplamı = kalandaki kullanılan');
    assert.equal((await geriAl(e2, k.alt)).statusCode, 200);
    const sonra = await iz();
    assert.deepEqual(sonra.satirlar.map((x) => x.emirId), [e1]);
    assert.equal(sonra.toplam, '20');
    const d = await o().sahip.tek<{ ek: { olay?: string; anaNo?: number }[] }>(
      "SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = '/uretim-emirleri/:id/alternatif-geri-al' ORDER BY id DESC LIMIT 1");
    assert.deepEqual([d?.ek[0]?.olay, d?.ek[0]?.anaNo], ['Alternatif geri alındı', k.ana], 'geri alınan denetimde kalır (r4)');
    const tanim = await islemliKisi('iz_tanim', ['malzemeler.tanim-yaz', 'sayfa.malzemeler']);
    const duzenle = await islemliKisi('iz_duzenle', ['uretim-emirleri.duzenle', 'sayfa.malzemeler']);
    const sayfa = await islemliKisi('iz_sayfa', ['sayfa.malzemeler']);
    await iz(tanim);
    await iz(duzenle);
    assert.equal((await get(sayfa, `/uretim-emirleri/alternatif-kullanimlari?setId=${String(set)}`)).statusCode, 403);
    // d3-1: sayfayı okuyan onay ayrıntısını görmez, sayıyı görür; düzenleyen görür.
    const kartOku = async (cerez: string) => {
      const r = await get(cerez, `/malzeme-alternatifleri/kart/${String(k.ana)}`);
      assert.equal(r.statusCode, 200, r.body);
      return (r.json() as { setler: { id: number; onaylar: unknown[]; onaySayisi: number }[] }).setler.find((x) => x.id === set)!;
    };
    assert.deepEqual([(await kartOku(sayfa)).onaylar.length, (await kartOku(sayfa)).onaySayisi], [0, 1]);
    assert.equal((await kartOku(duzenle)).onaylar.length, 1);
    assert.equal((await kartOku(tanim)).onaylar.length, 1);
  });
});
