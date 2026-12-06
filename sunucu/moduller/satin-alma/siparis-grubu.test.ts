import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, FaturaEslemesiCevabi, MalzemeSecenekleriCevabi, SiparisGrubu, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { coreSiparisiMi, logoyaGidecekSiparisGruplari, logoyaGidecekSiparisler, siparisGrubuLogoSonucu, siparisLogoSonucu } from './disari.ts';
import * as servis from './servis.ts';

// 4217-2 D2: sipariş grubu (birleştir, koşul retleri, ayır, hareket, CHECK, Logo kuyruğu, yetki).
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('satin-alma sipariş grubu 4217-2 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
  let KATALOG = '';
  let MALZEME = 0;

  const vt = () => ortam!.vt;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez },
    });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    return giris(kullaniciAdi);
  }
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const kalem = (ad: string, miktar: string) => ({ id: randomUUID(), katalogId: KATALOG, ad, ozellik: '', miktar, birim: 'adet', kategori: '' });
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][]) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
    notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })),
  });

  // Satın almanın karar verdiği, müdürün onayladığı talep: K1 10 adet, K2 4 adet; A 10 ve 5 TL, B 12 ve 5 TL; karar A (toplam 120 TL).
  async function onayli(kararB = false): Promise<{ t: Talep; k1: string; k2: string; a: string; b: string }> {
    const g: TalepGovdesi = {
      id: randomUUID(), baslik: 'ORN sipariş talebi', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const [k1, k2] = t.kalemler.map((k) => k.id) as [string, string];
    const a = teklif(firmaA, 'ORN Tedarik A', [[k1, '10'], [k2, '5']]);
    const b = teklif(firmaB, 'ORN Tedarik B', [[k1, '12'], [k2, '5']]);
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: [a, b] }));
    const onayda = tamam<Talep>(await kaydet(c.sa, {
      ...govde(deg), durum: 'onayda', teklifler: [a, b],
      karar: { mod: 'tek', teklifId: kararB ? b.id : a.id, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    }));
    const son = tamam<Talep>(await kaydet(c.mudur, { ...govde(onayda), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
    return { t: son, k1, k2, a: a.id, b: b.id };
  }
  const baslik = (teklifId: string, ek: Record<string, unknown> = {}) => ({
    teklifId, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '', ...ek,
  });
  const pay = (kalemId: string, teklifId: string, miktar: string, birimFiyat: string, ek: Record<string, unknown> = {}) =>
    ({ kalemId, teklifId, miktar, birimFiyat, beklenenTeslim: null, notlar: '', ...ek });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_siparis_grubu');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c.yonetici = await giris('yonetici');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.talep = await rolluKisi('talep', 'kalite');
    const firmaAc = async (ad: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firmaAc('ORN Tedarik A');
    firmaB = await firmaAc('ORN Tedarik B');
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/sa-sp-1/kaydet', {
      kayit: { id: 'sa-sp-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-SPS-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|satin-alma|sa-sp-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    MALZEME = tamam<MalzemeSecenekleriCevabi>(await istek(c.sa, 'GET', '/satin-alma-malzeme-secenekleri?ara=HM-SPS-00001')).malzemeler.find((m) => m.kod === 'HM-SPS-00001')!.no;
    KATALOG = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: MALZEME, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
  });
  after(async () => { await ortam?.kaldir(); });

  // İki sipariş: aynı tedarikçi A (iki ayrı talep); üçüncüsü tedarikçi B.
  const siparisId = async (t: Talep): Promise<number> =>
    (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM satin_alma_siparis WHERE talep_id = $1', [t.id])))!.id;
  async function siparisli(kararB = false): Promise<{ t: Talep; id: number }> {
    const { t, k1, k2, a, b } = await onayli(kararB);
    const f = kararB ? b : a;
    const r = tamam<Talep>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`, {
      siparisler: [baslik(f)], paylar: [pay(k1, f, '10', kararB ? '12' : '10'), pay(k2, f, '4', '5')], gerekce: '', surum: t.surum,
    }));
    return { t: r, id: await siparisId(r) };
  }
  const birlestir = (kim: string, idler: number[], id = randomUUID()) => istek(kim, 'POST', '/satin-alma-siparis-gruplari', { id, siparisIdleri: idler });
  const bagSurek = (idler: number[]) => ortam!.sahip.sorgu(
    `SELECT s.id, s.talep_id, s.teklif_id, s.kalem_id, s.miktar::text AS miktar, s.logo_satir_ref, t.uretim_emri_id, k.uretim_emri_id AS kalem_emri
       FROM satin_alma_siparis p JOIN satin_alma_siparis_satiri s ON s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id
       JOIN satin_alma_talep t ON t.id = p.talep_id JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
      WHERE p.id = ANY($1::int[]) ORDER BY s.id`, [idler]);
  const talepHareketleri = async (talepId: string): Promise<string[]> => (await ortam!.sahip.sorgu<{ metin: string }>(
    'SELECT metin FROM satin_alma_hareket WHERE talep_id = $1', [talepId])).map((r) => r.metin);
  const grupOf = async (id: number): Promise<string | null> => (await ortam!.sahip.tek<{ g: string | null }>('SELECT grup_id AS g FROM satin_alma_siparis WHERE id = $1', [id]))!.g;

  test('birleştir: aynı tedarikçinin iki siparişi tek grupta; satır ve emir bağı değişmez; hareket ve talep okuması grup no taşır', async () => {
    const x = await siparisli(); const y = await siparisli();
    const once = await bagSurek([x.id, y.id]);
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    assert.equal(g.durum, 'acik');
    assert.equal(g.firmaId, firmaA);
    assert.equal(g.tedarikciAdi, 'ORN Tedarik A');
    assert.equal(g.paraBirimi, 'TRY');
    assert.ok(g.no.length <= 16);
    assert.deepEqual(g.uyeler.map((u) => u.siparisId).sort(), [x.id, y.id].sort());
    assert.equal(g.hareketler.length, 1);
    assert.match(g.hareketler[0]!.metin, /Siparişler gruplandı/);
    assert.equal(g.hareketler[0]!.kisiId, kisi.satinalma);
    assert.deepEqual(await bagSurek([x.id, y.id]), once, 'satır, miktar ve emir bağı aynı');
    const acilis = tamam<AcilisCevabi>(await istek(c.sa, 'GET', '/satin-alma-acilis'));
    const sip = acilis.talepler.find((q) => q.id === x.t.id)!.karar!.siparisler[0]!;
    assert.deepEqual(sip.grup, { id: g.id, no: g.no });
    assert.equal(sip.id, x.id);
    assert.equal(tamam<SiparisGrubu>(await istek(c.sa, 'GET', `/satin-alma-siparis-gruplari/${g.id}`)).no, g.no);
    // Grup no sipariş no serisinden: iki sipariş ve grup ayrı numara taşır.
    assert.notEqual(g.no, sip.no);
    for (const u of [x, y]) {
      const h = await talepHareketleri(u.t.id);
      assert.equal(h.filter((m) => m.includes(`${g.no} grubuna alındı`)).length, 1, 'üye talebin hareketine bir kez yazılır');
    }
  });

  test('kural retleri: farklı tedarikçi, farklı para birimi, tek sipariş, aynı kimlik iki kez, olmayan sipariş, ikinci grup', async () => {
    const x = await siparisli(); const y = await siparisli(); const b = await siparisli(true); const z = await siparisli();
    const ret = async (r: Cevap, desen: RegExp) => { assert.equal(r.statusCode, 422, r.body); assert.match(r.body, desen); };
    await ret(await birlestir(c.sa, [x.id, b.id]), /aynı tedarikçinin/);
    await ortam!.sahip.sorgu("INSERT INTO satin_alma_kur (para_birimi) VALUES ('USD') ON CONFLICT DO NOTHING");
    await ortam!.sahip.sorgu("UPDATE satin_alma_teklif SET para_birimi = 'USD', kur = 30 WHERE talep_id = $1", [z.t.id]);
    await ret(await birlestir(c.sa, [x.id, z.id]), /aynı para biriminde/);
    assert.equal((await birlestir(c.sa, [x.id])).statusCode, 400);
    assert.equal((await birlestir(c.sa, [x.id, x.id])).statusCode, 400);
    await ret(await birlestir(c.sa, [x.id, 2000000000]), /bulunamadı/);
    tamam(await birlestir(c.sa, [x.id, y.id]));
    await ret(await birlestir(c.sa, [x.id, y.id]), /zaten bir grupta/);
    assert.equal(await grupOf(b.id), null, 'reddedilen komut hiçbir siparişi gruplamaz');
  });

  test('Logo\'ya gönderilmiş, teslimi olan ve iptal edilmiş sipariş gruplanmaz', async () => {
    const x = await siparisli(); const logo = await siparisli(); const teslim = await siparisli(); const iptal = await siparisli();
    await ortam!.sahip.sorgu(
      "UPDATE satin_alma_siparis SET logo_kayit_no = 'ORN-L1', logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now() WHERE id = $1", [logo.id]);
    await ortam!.sahip.sorgu(
      `INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, stok_miktar, kisi_id)
       SELECT s.id, 1, 1, 1, $2 FROM satin_alma_siparis p JOIN satin_alma_siparis_satiri s ON s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id WHERE p.id = $1 LIMIT 1`,
      [teslim.id, kisi.satinalma]);
    await ortam!.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'ORN iptal' WHERE id = $1", [iptal.t.id]);
    for (const [o, desen] of [[logo, /Logo/], [teslim, /teslim alınmış/], [iptal, /iptal edilmiş/]] as const) {
      const r = await birlestir(c.sa, [x.id, o.id]);
      assert.equal(r.statusCode, 422, r.body);
      assert.match(r.body, desen);
    }
  });

  test('4217 D2b: Logo gönderimi açıkken grup kurulur ve tek fiş olarak kuyruğa girer; giden izi olan sipariş gruplanmaz', async () => {
    const x = await siparisli(); const y = await siparisli(); const z = await siparisli();
    const ayar = async (deger: boolean) => tamam(await istek(c.yonetici, 'POST', '/ayarlar/logo.satin-alma-gonderimi/degistir', { deger }));
    await ayar(true);
    try {
      // İşçinin niyeti (giden izi) olan sipariş: gönderimi başlamış, gruplanmaz.
      await ortam!.sahip.sorgu("INSERT INTO logo_giden (belge_turu, belge_no, niyet_zamani) VALUES ('siparis', $1, '2026-11-25T08:00:00Z')", [z.id]);
      const r = await birlestir(c.sa, [x.id, z.id]);
      assert.equal(r.statusCode, 422, r.body);
      assert.match(r.body, /gönderimi başlamış/);
      assert.equal(await grupOf(x.id), null);
      const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
      assert.equal((await ortam!.sahip.tek<{ d: string | null }>('SELECT logo_gonderim_durumu AS d FROM satin_alma_siparis_grubu WHERE id = $1', [g.id]))!.d, 'bekliyor');
      const kuyruk = await vt().tx((db) => logoyaGidecekSiparisGruplari(db, 10000));
      const fis = kuyruk.find((q) => q.no === g.no)!;
      assert.ok(fis !== undefined, 'grup tek fiş olarak kuyrukta');
      const satirlar = [...(await bagSurek([x.id])), ...(await bagSurek([y.id]))].map((r) => (r as { id: number }).id);
      assert.deepEqual(fis.satirlar.map((r) => r.satirId), satirlar, 'üyelerin satırları sipariş sırasıyla');
      assert.deepEqual([fis.paraBirimi, fis.firmaId, fis.termin], ['TRY', firmaA, '2026-12-05']);
      assert.ok(!(await vt().tx((db) => logoyaGidecekSiparisler(db, 10000))).some((q) => q.id === x.id || q.id === y.id), 'üyeler tek başına gitmez');
    } finally { await ayar(false); }
  });

  test('4217 D2b: grup sonucu kayıt no ve satır numaralarını yazar, üyelerin tek kuyruğu düşer; tekrar değişmez; başka numara ve üyeye tek sonuç hata', async () => {
    const x = await siparisli(); const y = await siparisli();
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    const sayi = (await ortam!.sahip.tek<{ s: number }>('SELECT sayi_id AS s FROM satin_alma_siparis_grubu WHERE id = $1', [g.id]))!.s;
    const satirlar = [...(await bagSurek([x.id])), ...(await bagSurek([y.id]))].map((r, i) => ({ satirId: (r as { id: number }).id, logoSatirRef: `ORN-R${String(i + 1)}` }));
    // Üyeye tek başına sonuç: açık ileti, sessiz geri sarma yok.
    await assert.rejects(vt().tx((db) => siparisLogoSonucu(db, x.id, { kayitNo: 'ORN-L9', satirlar: [] })), /sipariş grubunda/);
    // Hata önce grubun durumuna yazılır.
    await vt().tx((db) => siparisGrubuLogoSonucu(db, sayi, { hata: 'ORN ulaşılamadı' }));
    assert.equal((await ortam!.sahip.tek<{ d: string }>('SELECT logo_gonderim_durumu AS d FROM satin_alma_siparis_grubu WHERE id = $1', [g.id]))!.d, 'hata');
    await vt().tx((db) => siparisGrubuLogoSonucu(db, sayi, { kayitNo: 'ORN-L1', satirlar }));
    await vt().tx((db) => siparisGrubuLogoSonucu(db, sayi, { kayitNo: 'ORN-L1', satirlar }));
    const grup = (await ortam!.sahip.tek<{ k: string; d: string }>('SELECT logo_kayit_no AS k, logo_gonderim_durumu AS d FROM satin_alma_siparis_grubu WHERE id = $1', [g.id]))!;
    assert.deepEqual([grup.k, grup.d], ['ORN-L1', 'gonderildi']);
    const refler = await ortam!.sahip.sorgu<{ r: string }>('SELECT logo_satir_ref AS r FROM satin_alma_siparis_satiri WHERE id = ANY($1::int[]) ORDER BY id', [satirlar.map((s) => s.satirId)]);
    assert.deepEqual(refler.map((r) => r.r), satirlar.map((s) => s.logoSatirRef));
    assert.deepEqual((await ortam!.sahip.sorgu<{ d: string | null }>('SELECT logo_gonderim_durumu AS d FROM satin_alma_siparis WHERE id = ANY($1::int[])', [[x.id, y.id]])).map((r) => r.d), [null, null]);
    await assert.rejects(vt().tx((db) => siparisGrubuLogoSonucu(db, sayi, { kayitNo: 'ORN-L2', satirlar })), /başka bir Logo kaydıyla/);
    await assert.rejects(vt().tx((db) => siparisGrubuLogoSonucu(db, sayi, { kayitNo: 'ORN-L1', satirlar: [{ satirId: 2147483000, logoSatirRef: 'X' }] })), /bu grupta yok/);
    assert.equal((await vt().tx((db) => logoyaGidecekSiparisGruplari(db, 10000))).some((q) => q.no === g.no), false, 'gönderilen grup kuyrukta değil');
    // Logo'daki grup ayrılamaz (D2b-2).
    assert.equal((await istek(c.sa, 'POST', `/satin-alma-siparis-gruplari/${g.id}/ayir`, {})).statusCode, 422);
    // Grubun fişi CORE MES'indir: Logo'da "dış sipariş" düzeltmesine açılmaz (numara ya da kayıt no ile).
    assert.equal(await vt().tx((db) => coreSiparisiMi(db, g.no, 0)), true);
    assert.equal(await vt().tx((db) => coreSiparisiMi(db, 'ORN-YOK-1', 0)), false);
  });

  test('4217 D2b (Risk 10): Logo\'daki grubun üyesinde Logo içeriği değişmez; kapatma, bekletme ve iptal reddedilir', async () => {
    const x = await siparisli(); const y = await siparisli();
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    await ortam!.sahip.sorgu("UPDATE satin_alma_siparis_grubu SET logo_kayit_no = 'ORN-L5', logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now() WHERE id = $1", [g.id]);
    const teklif = x.t.karar!.siparisler[0]!.teklifId;
    const kapat = await istek(c.sa, 'POST', `/satin-alma-talepleri/${x.t.id}/siparis-kapat`, { teklifId: teklif, gerekce: 'ORN', surum: x.t.surum });
    assert.equal(kapat.statusCode, 422, kapat.body);
    assert.match(kapat.body, /grubuyla Logo'ya gönderildi/);
    const beklet = await istek(c.sa, 'POST', `/satin-alma-talepleri/${x.t.id}/siparis-logo-beklet`, { teklifId: teklif, istek: 'beklet', surum: x.t.surum });
    assert.equal(beklet.statusCode, 422, beklet.body);
    assert.match(beklet.body, /grubuyla Logo'ya gönderildi/);
    const iptal = await kaydet(c.sa, { ...govde(x.t), durum: 'iptal', iptalNedeni: 'ORN' });
    assert.equal(iptal.statusCode, 422, iptal.body);
    // Fiyat değişikliği (Logo içeriği) reddedilir; içerik dışı alan (not) geçer.
    const fiyat = { ...govde(x.t), teklifler: x.t.teklifler.map((q) => (q.id === teklif ? { ...q, fiyatlar: q.fiyatlar.map((f) => ({ ...f, birimFiyat: '11' })) } : q)) };
    const r = await kaydet(c.sa, fiyat);
    assert.equal(r.statusCode, 422, r.body);
    assert.match(r.body, /grubuyla Logo'ya gönderildi/);
    tamam(await kaydet(c.sa, { ...govde(x.t), notlar: 'ORN not' }));
  });

  test('Logo\'ya gönderimi denenmiş (durum hata) sipariş gruplanmaz; denenmemiş bekleyen gruplanır', async () => {
    const x = await siparisli(); const hata = await siparisli(); const y = await siparisli();
    await ortam!.sahip.sorgu("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'hata', logo_hata = 'ORN ulaşılamadı', logo_gonderim_zamani = now() WHERE id = $1", [hata.id]);
    const r = await birlestir(c.sa, [x.id, hata.id]);
    assert.equal(r.statusCode, 422, r.body);
    assert.match(r.body, /denenmiş/);
    assert.equal(await grupOf(x.id), null);
    assert.equal(await ortam!.sahip.tek<{ d: string }>('SELECT logo_gonderim_durumu AS d FROM satin_alma_siparis WHERE id = $1', [x.id]).then((q) => q!.d), 'bekliyor');
    tamam(await birlestir(c.sa, [x.id, y.id]));
  });

  test('farklı projeli siparişler birleştirilemez; aynı projeli ve projesiz ikili birleşir', async () => {
    const x = await siparisli(); const y = await siparisli(); const z = await siparisli(); const w = await siparisli();
    const proje = async (kod: string) => (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ($1, $2, $3) RETURNING id", [kod, `Deneme proje ${kod}`, yoneticiId]))!.id;
    const p1 = await proje('ORN.SG1'); const p2 = await proje('ORN.SG2');
    const ata = (s: { t: Talep }, p: number) => ortam!.sahip.sorgu('UPDATE satin_alma_talep SET proje_id = $2 WHERE id = $1', [s.t.id, p]);
    await ata(x, p1); await ata(y, p2); await ata(z, p1);
    const r = await birlestir(c.sa, [x.id, y.id]);
    assert.equal(r.statusCode, 422, r.body);
    assert.match(r.body, /aynı projenin/);
    assert.equal((await birlestir(c.sa, [x.id, w.id])).statusCode, 422, 'projeli ile projesiz de farklı');
    assert.equal(await grupOf(x.id), null);
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, z.id]));
    assert.equal(g.projeId, p1);
  });

  test('CHECK: gruptaki siparişe Logo kayıt numarası yazılamaz; grup dışında yazılır', async () => {
    const x = await siparisli(); const y = await siparisli(); const d = await siparisli();
    tamam(await birlestir(c.sa, [x.id, y.id]));
    const yaz = (id: number) => ortam!.sahip.sorgu(
      "UPDATE satin_alma_siparis SET logo_kayit_no = 'ORN-L' || id, logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now() WHERE id = $1", [id]);
    await assert.rejects(yaz(x.id), (h: { constraint?: string }) => h.constraint === 'satin_alma_siparis_grupta_logo');
    await yaz(d.id);
    assert.equal(await grupOf(d.id), null);
  });

  test('Logo kuyruğu gruptaki siparişi atlar; Ayır ile ayrılınca gider', async () => {
    const x = await siparisli(); const y = await siparisli();
    const onceki = (await vt().tx((db) => logoyaGidecekSiparisler(db, 10000))).map((q) => q.id);
    assert.ok(onceki.includes(x.id) && onceki.includes(y.id), 'sipariş verilince kuyruğa girer');
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    const kuyruk = async () => (await vt().tx((db) => logoyaGidecekSiparisler(db, 10000))).map((q) => q.id);
    assert.ok(!(await kuyruk()).some((i) => i === x.id || i === y.id), 'gruptaki sipariş kuyruğa çıkmaz');
    tamam(await istek(c.sa, 'POST', `/satin-alma-siparis-gruplari/${g.id}/ayir`, {}));
    const sonra = await kuyruk();
    assert.ok(sonra.includes(x.id) && sonra.includes(y.id), 'ayrılan siparişler tek başına gider');
  });

  test('ayır: Logo\'ya gitmemiş grup serbest; üyeler boşalır, grup iptal olur, hareket yazılır, bağ aynı; ikinci ayır ve gönderilmiş grup reddedilir', async () => {
    const x = await siparisli(); const y = await siparisli(); const z = await siparisli(); const w = await siparisli();
    const once = await bagSurek([x.id, y.id]);
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    const a = tamam<SiparisGrubu>(await istek(c.sa, 'POST', `/satin-alma-siparis-gruplari/${g.id}/ayir`, { not: 'ORN yanlış seçim' }));
    assert.equal(a.durum, 'iptal');
    assert.equal(a.uyeler.length, 0);
    assert.equal(a.hareketler.length, 2);
    assert.match(a.hareketler[1]!.metin, /Grup ayrıldı.*ORN yanlış seçim/);
    for (const u of [x, y]) {
      const h = await talepHareketleri(u.t.id);
      assert.equal(h.filter((m) => m.includes(`${g.no} grubundan ayrıldı`)).length, 1, 'ayır üye talebin hareketine yazılır');
    }
    assert.equal(await grupOf(x.id), null);
    assert.deepEqual(await bagSurek([x.id, y.id]), once);
    const iki = await istek(c.sa, 'POST', `/satin-alma-siparis-gruplari/${g.id}/ayir`, {});
    assert.equal(iki.statusCode, 422);
    assert.match(iki.body, /zaten ayrılmış/);
    // Ayrılan sipariş yeniden gruplanabilir.
    tamam(await birlestir(c.sa, [x.id, y.id]));
    // Logo'ya gönderilmiş grup (grup düzeyinde durum) ayrılamaz.
    const g2 = tamam<SiparisGrubu>(await birlestir(c.sa, [z.id, w.id]));
    await ortam!.sahip.sorgu("UPDATE satin_alma_siparis_grubu SET logo_kayit_no = 'ORN-L77', logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now() WHERE id = $1", [g2.id]);
    const ret = await istek(c.sa, 'POST', `/satin-alma-siparis-gruplari/${g2.id}/ayir`, {});
    assert.equal(ret.statusCode, 422);
    assert.match(ret.body, /Logo iptal akışıyla/);
    assert.equal(await grupOf(z.id), g2.id);
    assert.equal((await istek(c.sa, 'POST', `/satin-alma-siparis-gruplari/${randomUUID()}/ayir`, {})).statusCode, 404);
  });

  test('4217 D2b-1 (Risk 1): açık gruptaki üyenin tedarikçisi, para birimi, kuru ve iskontosu değişmez; içerik dışı alan değişir', async () => {
    const x = await siparisli(); const y = await siparisli();
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    const teklif = x.t.karar!.siparisler[0]!.teklifId;
    const degis = (ek: Record<string, unknown>) => ({ ...govde(x.t), teklifler: x.t.teklifler.map((q) => (q.id === teklif ? { ...q, ...ek } : q)) });
    for (const [yol, ek] of [['tedarikçi', { firmaId: firmaB, tedarikciAdi: 'ORN Tedarik B' }], ['para birimi', { paraBirimi: 'USD', kur: '30' }], ['iskonto', { iskontoYuzdesi: '5' }]] as const) {
      const r = await kaydet(c.sa, degis(ek));
      assert.equal(r.statusCode, 422, `${yol}: ${r.body}`);
      assert.match(r.body, new RegExp(`${g.no} grubunda; tedarikçi, para birimi, kur ve iskonto`), yol);
    }
    // Kur yolu: döviz grubunda teklif kuru (sabit kur yokken etkin kur) değişmez.
    await ortam!.sahip.sorgu("UPDATE satin_alma_teklif SET para_birimi = 'USD', kur = 30 WHERE talep_id = ANY($1::uuid[])", [[x.t.id, y.t.id]]);
    await ortam!.sahip.sorgu("UPDATE satin_alma_siparis_grubu SET para_birimi = 'USD' WHERE id = $1", [g.id]);
    const usd = tamam<AcilisCevabi>(await istek(c.sa, 'GET', '/satin-alma-acilis')).talepler.find((t) => t.id === x.t.id) as Talep;
    const kur = await kaydet(c.sa, { ...govde(usd), teklifler: usd.teklifler.map((q) => (q.id === teklif ? { ...q, kur: '31' } : q)) });
    assert.equal(kur.statusCode, 422, `kur: ${kur.body}`);
    assert.match(kur.body, /tedarikçi, para birimi, kur ve iskonto/);
    tamam(await kaydet(c.sa, { ...govde(usd), notlar: 'ORN not' }));
    // Ayrılınca kısıt kalkar.
    tamam(await istek(c.sa, 'POST', `/satin-alma-siparis-gruplari/${g.id}/ayir`, {}));
    const sonra = tamam<AcilisCevabi>(await istek(c.sa, 'GET', '/satin-alma-acilis')).talepler.find((t) => t.id === x.t.id) as Talep;
    tamam(await kaydet(c.sa, { ...govde(sonra), teklifler: sonra.teklifler.map((q) => (q.id === teklif ? { ...q, iskontoYuzdesi: '5' } : q)) }));
  });

  test('4217 D2b-1 (Risk 2, Test S1 S2 S6 S8): gönderimde başlık farkı grubu durdurur; izsiz duran grup ayrılır, üyeler kuyruğa döner; termin en erken, tarih İstanbul günü', async () => {
    const x = await siparisli(); const y = await siparisli();
    const ayar = async (deger: boolean) => tamam(await istek(c.yonetici, 'POST', '/ayarlar/logo.satin-alma-gonderimi/degistir', { deger }));
    await ayar(true);
    try {
      const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
      // Sabit an: 30.11 22:30 UTC = 01.12 01:30 İstanbul. İlk üyenin termini geç, ikincinin erken.
      await ortam!.sahip.sorgu("UPDATE satin_alma_siparis_grubu SET olusturma = '2026-11-30T22:30:00Z' WHERE id = $1", [g.id]);
      await ortam!.sahip.sorgu('UPDATE satin_alma_siparis SET beklenen_teslim = $2 WHERE id = $1', [x.id, '2026-12-09']);
      await ortam!.sahip.sorgu('UPDATE satin_alma_siparis SET beklenen_teslim = $2 WHERE id = $1', [y.id, '2026-12-03']);
      const fis = (await vt().tx((db) => logoyaGidecekSiparisGruplari(db, 10000))).find((q) => q.no === g.no)!;
      assert.equal(fis.tarih, '2026-12-01', 'fiş tarihi grubun İstanbul günü');
      assert.equal(fis.termin, '2026-12-03', 'termin üyelerin en erkeni');
      // Grup kurulduktan sonra başlık ayrışırsa (savunma): grup gitmez, "hata" olur.
      await ortam!.sahip.sorgu('UPDATE satin_alma_teklif SET iskonto_yuzdesi = 5 WHERE talep_id = $1', [y.t.id]);
      assert.equal((await vt().tx((db) => logoyaGidecekSiparisGruplari(db, 10000))).some((q) => q.no === g.no), false, 'başlığı ayrışan grup gitmez');
      const d = (await ortam!.sahip.tek<{ d: string; h: string }>('SELECT logo_gonderim_durumu AS d, logo_hata AS h FROM satin_alma_siparis_grubu WHERE id = $1', [g.id]))!;
      assert.deepEqual([d.d, d.h], ['hata', "Siparişlerin kuru ve iskontosu aynı olmalı: grup Logo'ya tek fiş olarak gider."]);
      // İzsiz duran grup ayrılır; grubun kuyruğu bırakılır, üyeler tek başına kuyruğa döner.
      tamam(await istek(c.sa, 'POST', `/satin-alma-siparis-gruplari/${g.id}/ayir`, {}));
      const b = (await ortam!.sahip.tek<{ d: string | null; h: string | null; z: string | null }>(
        'SELECT logo_gonderim_durumu AS d, logo_hata AS h, logo_gonderim_zamani::text AS z FROM satin_alma_siparis_grubu WHERE id = $1', [g.id]))!;
      assert.deepEqual([b.d, b.h, b.z], [null, null, null], 'grubun kuyruğu bırakıldı');
      const tekler = (await vt().tx((db) => logoyaGidecekSiparisler(db, 10000))).map((q) => q.id);
      assert.ok(tekler.includes(x.id) && tekler.includes(y.id), 'üyeler tek başına kuyrukta');
    } finally { await ayar(false); }
  });

  test('4217 D2b-1 (Test S7): kuyruktaki grupta giden izi (niyet) varsa Ayır reddedilir, uyelik değişmez', async () => {
    const x = await siparisli(); const y = await siparisli();
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    await ortam!.sahip.sorgu("UPDATE satin_alma_siparis_grubu SET logo_gonderim_durumu = 'bekliyor' WHERE id = $1", [g.id]);
    const sayi = (await ortam!.sahip.tek<{ s: number }>('SELECT sayi_id AS s FROM satin_alma_siparis_grubu WHERE id = $1', [g.id]))!.s;
    await ortam!.sahip.sorgu("INSERT INTO logo_giden (belge_turu, belge_no, niyet_zamani) VALUES ('siparis-grubu', $1, '2026-11-25T08:00:00Z')", [sayi]);
    const r = await istek(c.sa, 'POST', `/satin-alma-siparis-gruplari/${g.id}/ayir`, {});
    assert.equal(r.statusCode, 422, r.body);
    assert.match(r.body, /Logo iptal akışıyla/);
    assert.equal(await grupOf(x.id), g.id);
    assert.equal((await ortam!.sahip.tek<{ d: string }>('SELECT logo_gonderim_durumu AS d FROM satin_alma_siparis_grubu WHERE id = $1', [g.id]))!.d, 'bekliyor');
  });

  test('hareket yalnız eklenir; grup silinemez (üyesi varken RESTRICT)', async () => {
    const x = await siparisli(); const y = await siparisli();
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    await assert.rejects(ortam!.sahip.sorgu("UPDATE satin_alma_siparis_grubu_hareketi SET metin = 'x' WHERE grup_id = $1", [g.id]));
    await assert.rejects(ortam!.sahip.sorgu('DELETE FROM satin_alma_siparis_grubu WHERE id = $1', [g.id]), (h: { constraint?: string }) => h.constraint === 'satin_alma_siparis_grup');
  });

  test('yetki: yazma yetkisi olmayan birleştiremez ve ayıramaz; okuma yetkisi yoksa grubu da okuyamaz; yazan ve okuyan geçer', async () => {
    const x = await siparisli(); const y = await siparisli();
    assert.equal((await birlestir(c.talep, [x.id, y.id])).statusCode, 403);
    assert.equal(await grupOf(x.id), null);
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    assert.equal((await istek(c.talep, 'POST', `/satin-alma-siparis-gruplari/${g.id}/ayir`, {})).statusCode, 403);
    assert.equal((await istek(c.talep, 'GET', `/satin-alma-siparis-gruplari/${g.id}`)).statusCode, 403);
    assert.equal((await istek(c.mudur, 'GET', `/satin-alma-siparis-gruplari/${g.id}`)).statusCode, 200);
    assert.equal(await grupOf(x.id), g.id);
  });

  // 4217 D4: grup faturası. Belge bir üye siparişe bağlıdır; grup açıkken bütün üyelerin satırları eşlenir ve sayılır.
  const satirlari = async (x: { t: Talep }): Promise<number[]> => (await ortam!.sahip.sorgu<{ id: number }>(
    'SELECT id FROM satin_alma_siparis_satiri WHERE talep_id = $1 ORDER BY id', [x.t.id])).map((r) => r.id);
  const teklifOf = async (x: { t: Talep }): Promise<string> =>
    (await ortam!.sahip.tek<{ t: string }>('SELECT teklif_id AS t FROM satin_alma_siparis WHERE talep_id = $1', [x.t.id]))!.t;
  const belgeAc = async (x: { t: Talep }, tutar: string): Promise<number> => (await ortam!.sahip.tek<{ id: number }>(
    `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, satin_alma_talep_id, satin_alma_teklif_id, olusturan_id)
     VALUES ('gider', 'fatura', 'mal_alimi', $1, '2026-11-25', '2026-12-25', 'TRY', 1, $2, 0, $3, $4, $5) RETURNING id`, [firmaA, tutar, x.t.id, await teklifOf(x), yoneticiId]))!.id;
  const esleOku = (belgeId: number, kim = c.yonetici) => istek(kim, 'GET', `/satin-alma-fatura-eslemeleri/${belgeId}`);
  const esleYaz = (belgeId: number, surum: number, satirlar: { siparisSatiriId: number; tutar: string }[]) =>
    istek(c.yonetici, 'POST', `/satin-alma-fatura-eslemeleri/${belgeId}/kaydet`, { surum, satirlar });
  // B'nin ikinci kalemi hizmet kartına bağlanır (genel gider yolu), B'nin nakliyesi 12 TL ve hariç: grup oranı iki siparişin toplamından gelir.
  async function hizmetliIkili(): Promise<{ x: Awaited<ReturnType<typeof siparisli>>; y: Awaited<ReturnType<typeof siparisli>>; xs: number[]; ys: number[] }> {
    const x = await siparisli(); const y = await siparisli();
    const hizmet = await (async () => {
      const kimlik = 'sa-hz-4217';
      tamam(await istek(c.yonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, {
        kayit: { id: kimlik, tur: 'hizmet', com: { kod: 'HZ-SAT-04217', ad: 'ORN hizmet', birim: 'saat' }, g: { kat: 'fason', yon: 'Alınan', cesit: 'Talaşlı imalat' }, onay: { durum: 'aktif' } },
        ozet: { benzersiz_anahtar: null, mukerrer_gerekcesi: null }, surum: null,
      }));
      const no = (await ortam!.sahip.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.no;
      return tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', { id: randomUUID(), malzemeNo: no, ozellik: '', notlar: '', takmaAdlari: [], surum: null })).id;
    })();
    const ys = await satirlari(y);
    await ortam!.sahip.sorgu(
      'UPDATE satin_alma_talep_kalemi SET katalog_id = $2 WHERE (talep_id, id) = (SELECT talep_id, kalem_id FROM satin_alma_siparis_satiri WHERE id = $1)', [ys[1], hizmet]);
    await ortam!.sahip.sorgu('UPDATE satin_alma_teklif SET nakliye = 12, nakliye_dahil = false WHERE talep_id = $1 AND id = $2', [y.t.id, await teklifOf(y)]);
    return { x, y, xs: await satirlari(x), ys };
  }

  test('4217 D4: grup faturası bütün üye satırlarını gösterir ve kaydeder; kalan grup toplamının oranıyla; grup yokken üye satırı 422', async () => {
    const { x, y, xs, ys } = await hizmetliIkili();
    const belge = await belgeAc(x, '252');
    // Grup yokken yalnız x'in satırları; y'nin satırı başka sipariş (422).
    const tek = tamam<FaturaEslemesiCevabi>(await esleOku(belge));
    assert.deepEqual(tek.satirlar.map((r) => [r.siparisSatiriId, r.siparisNo]), [[xs[0], null], [xs[1], null]]);
    assert.equal((await esleYaz(belge, 0, [{ siparisSatiriId: ys[0]!, tutar: '50' }])).statusCode, 422);
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    const grup = tamam<FaturaEslemesiCevabi>(await esleOku(belge));
    assert.deepEqual(grup.satirlar.map((r) => r.siparisSatiriId), [...xs, ...ys]);
    assert.deepEqual(grup.satirlar.map((r) => r.yol), ['stok', 'stok', 'stok', 'genel_gider']);
    assert.deepEqual(new Set(grup.satirlar.map((r) => r.siparisNo)).size, 2, 'satır siparişin numarasını taşır');
    assert.ok(grup.satirlar.every((r) => r.siparisNo !== null));
    assert.deepEqual([tek.grup, grup.grup], [null, { no: g.no, siparisSayisi: 2 }]);
    // Yalnız x'in 100 TL'lik stok satırı eşlendi. Grup: mal 240, genel gider 20 (y hizmet), masraf 12. Kalan oran
    // (20 + 12 x 20 / 240) / (140 + 12) = 21 / 152 = 0.138158; belge oranı (0 + 152 x 0.138158) / 252 = 0.083333. Grupsuz bu 0 olurdu.
    const kismi = tamam<FaturaEslemesiCevabi>(await esleYaz(belge, 0, [{ siparisSatiriId: xs[0]!, tutar: '100' }]));
    assert.deepEqual([kismi.esleme, kismi.oran, kismi.eslenmemisKalan], ['kismi', 0.083333, '152.00']);
    // Üye y'nin hizmet satırı da kaydedilir ve sayılır; eşlenmemiş kalan 252 - 120.
    const iki = tamam<FaturaEslemesiCevabi>(await esleYaz(belge, 1, [{ siparisSatiriId: xs[0]!, tutar: '100' }, { siparisSatiriId: ys[1]!, tutar: '20' }]));
    assert.deepEqual(iki.satirlar.filter((r) => r.tutar !== null).map((r) => [r.siparisSatiriId, r.tutar]), [[xs[0], '100.00'], [ys[1], '20.00']]);
    assert.equal(iki.eslenmemisKalan, '132.00');
    assert.deepEqual([...(await vt().tx((db) => servis.belgeGenelGiderOranlari(db, [belge])))].map(([, o]) => o.esleme), ['kismi']);
    // Ayır: belgenin siparişi x; y satırındaki eşleme kaldırılmış yazılır, x'inki kalır.
    tamam(await istek(c.sa, 'POST', `/satin-alma-siparis-gruplari/${g.id}/ayir`, {}));
    const etkin = async () => (await ortam!.sahip.sorgu<{ s: number }>(
      'SELECT siparis_satiri_id AS s FROM satin_alma_fatura_eslemesi WHERE belge_id = $1 AND kaldirilma IS NULL ORDER BY id', [belge])).map((r) => r.s);
    assert.deepEqual(await etkin(), [xs[0]]);
    const ayrik = tamam<FaturaEslemesiCevabi>(await esleOku(belge));
    assert.deepEqual([ayrik.satirlar.length, ayrik.bayat.length], [2, 0]);
    // Aynı siparişler yeniden gruplanınca eski eşleme dirilmez.
    tamam(await birlestir(c.sa, [x.id, y.id]));
    const yeniden = tamam<FaturaEslemesiCevabi>(await esleOku(belge));
    assert.equal(yeniden.satirlar.find((r) => r.siparisSatiriId === ys[1])!.tutar, null);
    assert.deepEqual(await etkin(), [xs[0]]);
    // Yetki değişmez: talep eden okuyamaz.
    assert.equal((await esleOku(belge, c.talep)).statusCode, 403);
  });

  test('4217 D4: açık gruptaki siparişin talebi iptal edilemez; grup ayrılınca edilir', async () => {
    const x = await siparisli(); const y = await siparisli();
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    const ret = await kaydet(c.sa, { ...govde(x.t), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' });
    assert.equal(ret.statusCode, 422, ret.body);
    assert.match(ret.body, new RegExp(`${g.no} grubunda`));
    assert.equal((await ortam!.sahip.tek<{ d: string }>('SELECT durum AS d FROM satin_alma_talep WHERE id = $1', [x.t.id]))!.d, 'siparis_verildi');
    tamam(await istek(c.sa, 'POST', `/satin-alma-siparis-gruplari/${g.id}/ayir`, {}));
    tamam(await kaydet(c.sa, { ...govde(x.t), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
  });

  test('4217 D4 (Risk 5): açık gruptaki sipariş karardan kaldırılamaz; ayrılmış grubun eski üyesi tek sipariş gibi (eşleme grupsuz, iptal geçer)', async () => {
    const x = await siparisli(); const y = await siparisli();
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    const kaldir = await kaydet(c.sa, { ...govde(x.t), karar: { ...x.t.karar!, siparisler: [] } });
    assert.equal(kaldir.statusCode, 422, kaldir.body);
    assert.match(kaldir.body, new RegExp(`${g.no} grubunda; talep iptal edilmeden ya da sipariş kaldırılmadan önce grup ayrılmalı`));
    assert.equal((await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_siparis WHERE id = $1', [x.id]))!.n, 1);
    // Grup iptal edilmiş ama üyeler henüz boşalmamış hal (ör. ayırma yarıda): kapalı grup üyeyi bağlamaz.
    await ortam!.sahip.sorgu("UPDATE satin_alma_siparis_grubu SET durum = 'iptal' WHERE id = $1", [g.id]);
    const belge = await belgeAc(x, '120');
    const okunan = tamam<FaturaEslemesiCevabi>(await esleOku(belge));
    assert.equal(okunan.grup, null);
    assert.ok(okunan.satirlar.every((r) => r.siparisNo === null));
    tamam(await kaydet(c.sa, { ...govde(x.t), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
  });

  test('4217 D4 (Risk 3): eşleme kaydı grubu paylaşımlı kilitler; Ayır kilidi tutarken bekler, sonra üye satırını 422 ile reddeder', async () => {
    const x = await siparisli(); const y = await siparisli();
    const xs = await satirlari(x); const ys = await satirlari(y);
    const g = tamam<SiparisGrubu>(await birlestir(c.sa, [x.id, y.id]));
    const belge = await belgeAc(x, '240');
    let sonuc: Cevap | undefined;
    await ortam!.sahip.tx(async (db) => {
      await db.sorgu('SELECT id FROM satin_alma_siparis_grubu WHERE id = $1 FOR UPDATE', [g.id]);
      const istekSozu = esleYaz(belge, 0, [{ siparisSatiriId: xs[0]!, tutar: '100' }, { siparisSatiriId: ys[0]!, tutar: '100' }]).then((r) => { sonuc = r; });
      // Kayıt grup kilidinde bekleyene kadar (pg_locks'ta verilmemiş kilit) yoklanır; saat değil, kilit durumu ölçülür.
      let bekledi = false;
      for (let i = 0; i < 2000 && !bekledi && sonuc === undefined; i++) {
        const b = await ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype IN ('tuple', 'transactionid')");
        bekledi = (b?.n ?? 0) > 0;
        if (!bekledi) await new Promise((r) => setTimeout(r, 5));
      }
      assert.ok(bekledi, 'kayıt grup kilidinde bekler');
      assert.equal(sonuc, undefined);
      // Ayır'ın yaptığı: üyeler boşalır, grup iptal.
      await db.sorgu('UPDATE satin_alma_siparis SET grup_id = NULL WHERE grup_id = $1', [g.id]);
      await db.sorgu("UPDATE satin_alma_siparis_grubu SET durum = 'iptal' WHERE id = $1", [g.id]);
      void istekSozu;
    });
    for (let i = 0; i < 2000 && sonuc === undefined; i++) await new Promise((r) => setTimeout(r, 5));
    assert.ok(sonuc !== undefined, 'kilit kalkınca kayıt biter');
    assert.equal(sonuc.statusCode, 422, sonuc.body);
    assert.equal((await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_fatura_eslemesi WHERE belge_id = $1', [belge]))!.n, 0);
  });
});
