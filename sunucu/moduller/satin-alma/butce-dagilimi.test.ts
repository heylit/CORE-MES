import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, Ayarlar, DegerlendirmeCevabi, FaturaEslemesiCevabi, MalzemeSecenekleriCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import type { ButceRaporuCevabi, ButceRaporuKapsami, GecerliButce, YilButcesiCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { alimButceDagilimi, siparisTaahhudu, type SiparisliBelge } from './butce-dagilimi.ts';
import { projeSatinAlmaTutarlari } from './servis.ts';
import { KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
// Başlamamış yıl: tahmin her günde bütçedir, belge tarihi ileri olduğundan kayıtlar doğrudan yazılır.
const YIL = 2099, BUGUN = '2099-06-30';

// 4947 dilim 5: faturanın birime ve kaleme dağılımı, faturalanmamış sipariş ve gerçekleşme raporu. Adlar ve tutarlar uydurmadır.
describe('4947 alımın bütçe dağılımı ve gerçekleşme raporu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '', muhasebe: '', gm: '' };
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
      id: randomUUID(), baslik: 'ORN sipariş talebi', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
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
    teklifId, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '', tedarikciGerekcesi: 'Deneme', ...ek,
  });
  const pay = (kalemId: string, teklifId: string, miktar: string, birimFiyat: string, ek: Record<string, unknown> = {}) =>
    ({ kalemId, teklifId, miktar, birimFiyat, beklenenTeslim: null, notlar: '', ...ek });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_butce_dagilimi');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.talep = await rolluKisi('talep', 'kalite');
    c.muhasebe = await rolluKisi('muhasebe', 'muhasebe_finans');
    c.gm = await rolluKisi('genelmudur', 'genel_mudur');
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
    await hazirla();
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
  const departman: Record<string, number> = {};
  const s = (metin: string, p: unknown[] = []) => ortam!.sahip.sorgu(metin, p);
  async function hazirla(): Promise<void> {
    for (const [kimlik, ad] of [['dept_a', 'Deneme Üretim'], ['dept_b', 'Deneme Ofis']] as const) {
      tamam(await istek(c.yonetici, 'POST', `/ik/departmanlar/${kimlik}/kaydet`, { govde: { id: kimlik, kind: 'dept', ad, butce: 100 }, surum: null }));
      departman[kimlik] = (await ortam!.sahip.tek<{ no: number }>('SELECT no FROM ik_departman WHERE kimlik = $1', [kimlik]))!.no;
      await s('INSERT INTO satin_alma_birim (ad, yillik_butce, sira) VALUES ($1, 0, 0)', [ad]);
    }
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/sa-hz-1/kaydet', {
      kayit: { id: 'sa-hz-1', tur: 'hizmet', com: { kod: 'HZ-SAT-00001', ad: 'ORN hizmet', birim: 'saat' }, g: { kat: 'fason', yon: 'Alınan', cesit: 'Talaşlı imalat' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: null, mukerrer_gerekcesi: null }, surum: null,
    }));
    const no = (await ortam!.sahip.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kimlik = 'sa-hz-1'"))!.no;
    HIZMET = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', { id: randomUUID(), malzemeNo: no, ozellik: '', notlar: '', takmaAdlari: [], surum: null })).id;
  }
  let HIZMET = '';
  // Sipariş 120 TL: ilk satır malzeme (100), ikincisi genel gider hizmeti (20).
  interface Alim { talepId: string; teklifId: string; satirlar: [number, number]; no: string }
  async function alim(birim: string | null, kategori: string | null = 'Hizmet'): Promise<Alim> {
    const { t } = await siparisli();
    const satir = (await ortam!.sahip.sorgu<{ id: number }>('SELECT id FROM satin_alma_siparis_satiri WHERE talep_id = $1 ORDER BY id', [t.id])).map((r) => Number(r.id)) as [number, number];
    await s('UPDATE satin_alma_talep SET birim = $2, kategori = $3 WHERE id = $1', [t.id, birim, kategori]);
    await s('UPDATE satin_alma_talep_kalemi SET katalog_id = $2 WHERE (talep_id, id) = (SELECT talep_id, kalem_id FROM satin_alma_siparis_satiri WHERE id = $1)', [satir[1], HIZMET]);
    const p = (await ortam!.sahip.tek<{ teklifId: string; no: string }>('SELECT teklif_id AS "teklifId", coalesce(no, siparis_no) AS no FROM satin_alma_siparis WHERE talep_id = $1', [t.id]))!;
    return { talepId: t.id, satirlar: satir, ...p };
  }
  const teslim = (satirId: number, miktar: number, gun: string) => s(
    "INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, zaman, kisi_id) VALUES ($1, 1, $2, ($3 || 'T09:00:00Z')::timestamptz, $4)", [satirId, miktar, gun, yoneticiId]);
  interface Belge { a?: Alim; tutar: number; tarih?: string; pb?: string; kur?: number; kategori?: string; birimNo?: number; kalem?: string; iade?: number; yon?: string; firma?: number; tur?: string }
  const belge = async (b: Belge): Promise<number> => (await ortam!.sahip.tek<{ id: number }>(
    `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, satin_alma_talep_id, satin_alma_teklif_id, olusturan_id, butce_birim_no, butce_kalemi, iade_belge_id)
     VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, 20, $9, $10, $11, $12, $13, $14) RETURNING id`,
    [b.yon ?? 'gider', b.tur ?? (b.iade === undefined ? 'fatura' : 'iade'), b.kategori ?? 'mal_alimi', b.firma ?? firmaA, b.tarih ?? `${YIL}-03-10`, b.pb ?? 'TRY', b.kur ?? 1, b.tutar, b.a?.talepId ?? null, b.a?.teklifId ?? null, yoneticiId, b.birimNo ?? null, b.kalem ?? null, b.iade ?? null]))!.id;
  const esle = (belgeId: number, satirId: number, tutar: number) => s('INSERT INTO satin_alma_fatura_eslemesi (belge_id, siparis_satiri_id, tutar, ekleyen_kisi_id) VALUES ($1, $2, $3, $4)', [belgeId, satirId, tutar, yoneticiId]);
  const belgeleri = (): Promise<SiparisliBelge[]> => ortam!.sahip.sorgu<SiparisliBelge>(
    `SELECT b.id AS "belgeId", b.satin_alma_talep_id AS "talepId", b.satin_alma_teklif_id AS "teklifId", b.tutar::text AS "kdvHaricTutar", rtrim(b.para_birimi) AS "paraBirimi", b.kur::text AS kur, b.belge_tarihi::text AS tarih
       FROM finans_belge b WHERE b.satin_alma_talep_id IS NOT NULL AND b.tur = 'fatura' AND b.durum <> 'iptal'`);
  const dagilim = async (bugun = BUGUN) => { const l = await belgeleri(); return vt().tx((db) => alimButceDagilimi(db, l, bugun)); };
  const baglanan = async (a: Alim, bugun = BUGUN) => (await dagilim(bugun)).baglananlar.filter((x) => x.siparisNo === a.no).map((x) => [x.kalem, x.tl, x.durum]);
  const URETIM = 'uretim_maliyeti';

  const ayarGovdesi = async (ek: Partial<Ayarlar>) => {
    const x = tamam<AcilisCevabi>(await istek(c.yonetici, 'GET', '/satin-alma-acilis')).ayarlar;
    return {
      agirliklar: x.agirliklar, gecerlilikGun: x.gecerlilikGun, enAzTeklif: x.enAzTeklif, fiyatUyariYuzdesi: x.fiyatUyariYuzdesi, kurlar: x.kurlar.map(({ paraBirimi }) => ({ paraBirimi })), kategoriler: x.kategoriler,
      birimler: x.birimler.map((y) => ({ ad: y.ad, yillikButce: y.yillikButce ?? '0' })), onayLimitleri: x.onayLimitleri.map((l) => ({ azamiTutar: l.azamiTutar, seviye: l.seviye })), surum: x.surum, ...ek,
    };
  };

  test('bağlanan: birim departmandan, kalem satırın yolundan ve kategoriden; eşlenmemiş kategori ve birim boş kalır', async () => {
    const a = await alim('Deneme Üretim'), b = await alim(null, null);
    const satirlar = async (x: Alim) => (await dagilim()).baglananlar.filter((y) => y.siparisNo === x.no).map((y) => [y.birimNo, y.kalem, y.tl]);
    assert.deepEqual(await satirlar(a), [[departman.dept_a, URETIM, 10_000], [departman.dept_a, null, 2000]]);
    assert.deepEqual(await satirlar(b), [[null, URETIM, 10_000], [null, null, 2000]]);
    const ayarlar = tamam<AcilisCevabi>(await istek(c.yonetici, 'GET', '/satin-alma-acilis')).ayarlar;
    const kaydet = async (ek: Partial<Ayarlar>) => istek(c.yonetici, 'POST', '/satin-alma-ayarlari/kaydet', await ayarGovdesi(ek));
    assert.deepEqual(ayarlar.kategoriKalemleri?.find((k) => k.ad === 'Hizmet'), { ad: 'Hizmet', kalem: null });
    assert.equal((await kaydet({ kategoriKalemleri: [{ ad: 'Hizmet', kalem: 'personel' as 'egitim' }] })).statusCode, 400, 'personel satın almadan geçmez');
    tamam(await kaydet({ kategoriKalemleri: [{ ad: 'Hizmet', kalem: 'bakim_kalibrasyon' }] }));
    assert.deepEqual(await satirlar(a), [[departman.dept_a, URETIM, 10_000], [departman.dept_a, 'bakim_kalibrasyon', 2000]]);
    // Eşlemeyi göndermeyen ekran korur; adı değişen kategori eşlenmemiş olur.
    tamam(await kaydet({ talepKategorileri: ['Hizmet', 'Deneme Yeni'] }));
    assert.deepEqual(await satirlar(a).then((l) => l[1]![1]), 'bakim_kalibrasyon');
    tamam(await kaydet({ talepKategorileri: ['Deneme Hizmet'] }));
    assert.deepEqual(await satirlar(a).then((l) => l[1]![1]), null);
    tamam(await kaydet({ talepKategorileri: ['Hizmet'], kategoriKalemleri: [{ ad: 'Hizmet', kalem: 'bakim_kalibrasyon' }] }));
  });

  test('bağlanan: kısmi fatura kalanı bırakır, pahalı fatura sıfırlar; eşleme kaldırılınca ve belge iptal edilince geri gelir', async () => {
    const a = await alim('Deneme Üretim');
    const f = await belge({ a, tutar: 60 });
    await esle(f, a.satirlar[0], 60);
    assert.deepEqual(await baglanan(a), [[URETIM, 4000, 'acik'], ['bakim_kalibrasyon', 2000, 'acik']]);
    const g = await belge({ a, tutar: 55 });
    await esle(g, a.satirlar[0], 55);
    assert.deepEqual(await baglanan(a), [['bakim_kalibrasyon', 2000, 'acik']]);
    await s("UPDATE finans_belge SET durum = 'iptal', iptal_nedeni = 'Deneme', iptal_eden_id = $2, iptal_zamani = now() WHERE id = $1", [g, yoneticiId]);
    assert.deepEqual((await baglanan(a))[0], [URETIM, 4000, 'acik']);
    await s('UPDATE satin_alma_fatura_eslemesi SET kaldirilma = now(), kaldiran_kisi_id = $2 WHERE belge_id = $1', [f, yoneticiId]);
    // Satırı eşlenmemiş siparişli fatura siparişin satırlarına oranla dağılır ve onların bağlananını düşürür.
    assert.deepEqual(await baglanan(a), [[URETIM, 5000, 'acik'], ['bakim_kalibrasyon', 1000, 'acik']]);
    const d = (await dagilim()).paylar.get(f)!;
    assert.deepEqual(d, { kaynak: 'siparis', paylar: [{ birimNo: departman.dept_a, kalem: URETIM, kurus: 5000 }, { birimNo: departman.dept_a, kalem: 'bakim_kalibrasyon', kurus: 1000 }], belgeyeKalan: 0 });
    // İade edilen mal yeniden borç değildir: bağlanan değişmez.
    await belge({ yon: 'gelir', kategori: 'alis_iadesi', tutar: 30, iade: f });
    assert.deepEqual(await baglanan(a), [[URETIM, 5000, 'acik'], ['bakim_kalibrasyon', 1000, 'acik']]);
  });

  test('bağlanan: kısmen eşlenmiş faturanın artanı öteki satırın bağlananından da düşer', async () => {
    const a = await alim('Deneme Üretim');
    const f = await belge({ a, tutar: 130 });
    await esle(f, a.satirlar[0], 100);
    const d = await dagilim();
    assert.deepEqual([d.paylar.get(f)!.kaynak, d.paylar.get(f)!.paylar.map((x) => x.kurus), d.paylar.get(f)!.belgeyeKalan], ['kismi', [10_000, 2000], 1000]);
    assert.deepEqual(d.baglananlar.filter((x) => x.siparisNo === a.no), []);
  });

  // Tamamı faturalanmış siparişte, eşlenmemiş fatura eşlenmiş satıra değil faturası gelmemiş satıra yazılır; belge sırası sonucu değiştirmez.
  test('bağlanan: eşlenmemiş fatura öteki faturaların eşlemesinden kalan satıra gider', async () => {
    for (const eslenmemisOnce of [false, true]) {
      const a = await alim('Deneme Üretim');
      const [ilk, son] = [await belge({ a, tutar: eslenmemisOnce ? 20 : 100 }), await belge({ a, tutar: eslenmemisOnce ? 100 : 20 })];
      const [eslenen, eslenmeyen] = eslenmemisOnce ? [son, ilk] : [ilk, son];
      await esle(eslenen, a.satirlar[0], 100);
      const d = await dagilim();
      assert.deepEqual(d.baglananlar.filter((x) => x.siparisNo === a.no), []);
      assert.deepEqual(d.paylar.get(eslenmeyen)!.paylar.map((x) => [x.kalem, x.kurus]), [['bakim_kalibrasyon', 2000]]);
    }
  });

  test('bağlanan: teslimden sonraki ucuz fatura kapatır, önceki kapatmaz; faturasız eski teslim ayrılır; kalanı kapatılan siparişte yalnız gelen sayılır', async () => {
    const a = await alim('Deneme Üretim');
    await teslim(a.satirlar[0], 10, `${YIL}-03-12`);
    const f = await belge({ a, tutar: 90 });
    await esle(f, a.satirlar[0], 90);
    assert.deepEqual((await baglanan(a, `${YIL}-05-01`))[0], [URETIM, 1000, 'acik']);
    await s('UPDATE finans_belge SET belge_tarihi = $2, vade = $2 WHERE id = $1', [f, `${YIL}-03-12`]);
    assert.deepEqual(await baglanan(a), [['bakim_kalibrasyon', 2000, 'acik']]);

    // İki parti geldi, yalnız ilki faturalandı: kalan borçtur ve eksik fatura diye sayılır.
    const y = await alim('Deneme Üretim');
    await teslim(y.satirlar[0], 5, `${YIL}-06-01`);
    await teslim(y.satirlar[0], 5, `${YIL}-06-03`);
    await esle(await belge({ a: y, tutar: 50, tarih: `${YIL}-06-04` }), y.satirlar[0], 50);
    const yarim = (await dagilim()).baglananlar.find((x) => x.siparisNo === y.no)!;
    assert.deepEqual([yarim.tl, yarim.durum, yarim.faturasiEksik], [5000, 'acik', true]);
    assert.deepEqual((await baglanan(y, `${YIL}-12-01`))[0], [URETIM, 5000, 'faturasi_baglanmamis']);

    const b = await alim('Deneme Üretim');
    await teslim(b.satirlar[0], 10, `${YIL}-03-01`);
    assert.deepEqual((await baglanan(b, `${YIL}-05-30`))[0], [URETIM, 10_000, 'acik']);
    assert.deepEqual((await baglanan(b, `${YIL}-05-31`))[0], [URETIM, 10_000, 'faturasi_baglanmamis']);

    const k = await alim('Deneme Üretim');
    await teslim(k.satirlar[0], 6, `${YIL}-06-01`);
    await s("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-1', logo_kapatma_durumu = 'bekliyor' WHERE talep_id = $1", [k.talepId]);
    assert.deepEqual(await baglanan(k), [[URETIM, 6000, 'acik']]);
    const kf = await belge({ a: k, tutar: 55, tarih: `${YIL}-06-02` });
    await esle(kf, k.satirlar[0], 55);
    assert.deepEqual(await baglanan(k), [], 'kapalı siparişte de ucuz son fatura kapatır');
  });

  test('bağlanan: siparişin kuruyla TL; TL fatura siparişin kuruna bölünüp düşer ve yaklaşık diye işaretlenir, iptal talep hiç gelmez', async () => {
    const a = await alim('Deneme Üretim');
    await s("INSERT INTO satin_alma_kur (para_birimi, sira) VALUES ('USD', 1) ON CONFLICT DO NOTHING");
    await s("UPDATE satin_alma_teklif SET para_birimi = 'USD', kur = 40 WHERE talep_id = $1 AND id = $2", [a.talepId, a.teklifId]);
    assert.deepEqual((await baglanan(a))[0], [URETIM, 400_000, 'acik']);
    const f = await belge({ a, tutar: 60, pb: 'USD', kur: 50 });
    await esle(f, a.satirlar[0], 60);
    assert.deepEqual((await baglanan(a))[0], [URETIM, 160_000, 'acik']);
    const g = await belge({ a, tutar: 400 });
    await esle(g, a.satirlar[0], 400);
    const x = (await dagilim()).baglananlar.filter((y) => y.siparisNo === a.no);
    assert.deepEqual(x.map((y) => [y.kalem, y.tl, y.yaklasik]), [[URETIM, 120_000, true], ['bakim_kalibrasyon', 80_000, false]]);
    await s("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE id = $1", [a.talepId]);
    assert.deepEqual(await baglanan(a), []);
  });

  test('bağlanan: birleşen talepte satır kaynağının birimi ve kategorisinde; masraf satırlara bölünür; sabit kur teklifin kurundan önce gelir', async () => {
    const satirlar = async (x: Alim) => (await dagilim()).baglananlar.filter((y) => y.siparisNo === x.no).map((y) => [y.birimNo, y.kalem, y.tl]);
    const kaynak = await alim('Deneme Ofis'), a = await alim('Deneme Üretim', null);
    await s('UPDATE satin_alma_talep_kalemi SET kaynak_talep_id = $2, kaynak_sira = 1, kaynak_birim = $3 WHERE (talep_id, id) = (SELECT talep_id, kalem_id FROM satin_alma_siparis_satiri WHERE id = $1)', [a.satirlar[1], kaynak.talepId, 'Deneme Ofis']);
    assert.deepEqual(await satirlar(a), [[departman.dept_a, URETIM, 10_000], [departman.dept_b, 'bakim_kalibrasyon', 2000]]);

    const m = await alim('Deneme Üretim');
    await s('UPDATE satin_alma_teklif SET diger_masraf = 12 WHERE talep_id = $1 AND id = $2', [m.talepId, m.teklifId]);
    assert.deepEqual((await satirlar(m)).map((x) => x[2]), [11_000, 2200]);
    const f = await belge({ a: m, tutar: 135 });
    await esle(f, m.satirlar[0], 110);
    const d = await dagilim();
    assert.deepEqual([d.paylar.get(f)!.paylar.map((x) => x.kurus), d.paylar.get(f)!.belgeyeKalan, await satirlar(m)], [[11_000, 2200], 300, []]);

    await s("INSERT INTO satin_alma_kur (para_birimi, sira) VALUES ('USD', 1) ON CONFLICT DO NOTHING");
    const k = await alim('Deneme Üretim');
    await s("UPDATE satin_alma_teklif SET para_birimi = 'USD', kur = 40 WHERE talep_id = $1 AND id = $2", [k.talepId, k.teklifId]);
    await s("INSERT INTO satin_alma_sabit_kur (talep_id, para_birimi, kur) VALUES ($1, 'USD', 50)", [k.talepId]);
    assert.deepEqual((await satirlar(k)).map((x) => x[2]), [500_000, 100_000]);
    // TL eşleme sipariş kuruyla dolara çevrilir: 500 TL 10 dolardır, eşlenmemiş dolar fatura kalan 90 ve 20'ye bölünür.
    await esle(await belge({ a: k, tutar: 500 }), k.satirlar[0], 500);
    const g = await belge({ a: k, tutar: 55, pb: 'USD', kur: 50 });
    assert.deepEqual((await dagilim()).paylar.get(g)!.paylar.map((x) => x.kurus), [4500, 1000]);
  });

  // Mal 100 + 20; tedarikçiye 50, başkasına 120 TL: satır payları 41,67 + 8,33 ve 100 + 20.
  const masrafli = async (tedarikciye = 50, baskasina: number | null = 120): Promise<Alim> => {
    const a = await alim('Deneme Üretim');
    await s('UPDATE satin_alma_teklif SET diger_masraf = $3, baska_masraf = $4 WHERE talep_id = $1 AND id = $2', [a.talepId, a.teklifId, tedarikciye, baskasina]);
    return a;
  };
  // Bağlanan, iki kayıtta: tedarikçinin siparişi ve başkasına ödenecek masraf.
  const ikisi = async (a: Alim, bugun = BUGUN) => {
    const l = (await dagilim(bugun)).baglananlar;
    return [a.no, `${a.no} (başkasına ödenen masraf)`].map((no) => l.filter((x) => x.siparisNo === no).map((x) => x.tl));
  };

  test('5259 bağlanan: başkasına ödenen masraf ayrı kayıttır; tedarikçinin faturası onu düşürmez, son teslimden 30 gün sonra satır satır düşer', async () => {
    const a = await masrafli();
    const l = (await dagilim()).baglananlar.filter((x) => x.siparisNo.startsWith(a.no));
    assert.deepEqual(l.map((x) => [x.siparisNo === a.no, x.firmaId, x.kalem, x.tl, x.durum, x.faturasiEksik, x.termin]), [
      [true, firmaA, URETIM, 14_167, 'acik', false, '2026-12-05'], [false, null, URETIM, 10_000, 'acik', false, '2026-12-05'],
      [true, firmaA, 'bakim_kalibrasyon', 2833, 'acik', false, '2026-12-05'], [false, null, 'bakim_kalibrasyon', 2000, 'acik', false, '2026-12-05'],
    ]);
    // Tedarikçinin 170 TL faturası tedarikçi tarafını kapatır; belgeye taşan yoktur, başkasınınki durur.
    const f = await belge({ a, tutar: 170 });
    const d = await dagilim();
    assert.deepEqual([d.paylar.get(f)!.paylar.map((x) => x.kurus), d.paylar.get(f)!.belgeyeKalan, await ikisi(a)], [[14_167, 2833], 0, [[], [10_000, 2000]]]);
    // Gün Türkiye saatiyledir: 1 Haziran 23.30.
    await s("INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, zaman, kisi_id) VALUES ($1, 1, 10, ($2 || 'T20:30:00Z')::timestamptz, $3)", [a.satirlar[0], `${YIL}-06-01`, yoneticiId]);
    assert.deepEqual([(await ikisi(a, `${YIL}-06-30`))[1], (await ikisi(a, `${YIL}-07-01`))[1], (await ikisi(a, `${YIL}-07-02`))[1]], [[10_000, 2000], [10_000, 2000], [2000]]);
    // İkinci satır daha gelmedi: beklenir; gelince kendi 30 gününü sayar.
    assert.deepEqual((await ikisi(a, `${YIL}-12-30`))[1], [2000]);
    await teslim(a.satirlar[1], 4, `${YIL}-07-10`);
    assert.deepEqual([(await ikisi(a, `${YIL}-08-09`))[1], (await ikisi(a, `${YIL}-08-10`))[1]], [[2000], []]);
    // İade teslimi açar: yenisi beklenen satırın masrafı yeniden sayılır.
    await teslim(a.satirlar[1], -1, `${YIL}-08-01`);
    assert.deepEqual((await ikisi(a, `${YIL}-08-10`))[1], [2000]);
  });

  const kapat = (a: Alim) => s("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-' || left(talep_id::text, 8), logo_kapatma_durumu = 'bekliyor' WHERE talep_id = $1", [a.talepId]);
  test('5259 bağlanan: %90 gelen satır beklenir; kapatılan siparişte başkasına ödenen tam sayılır, gelmeyen satır son teslimden sayar, hiç teslimi yoksa sıfırdır', async () => {
    const a = await masrafli();
    await teslim(a.satirlar[0], 9, `${YIL}-02-01`);
    assert.deepEqual((await ikisi(a))[1], [10_000, 2000]);
    await kapat(a);
    // Tedarikçi tarafında yalnız gelenin malı ve masrafı kalır; başkasına ödenen masraf teslimle küçülmez.
    assert.deepEqual(await ikisi(a, `${YIL}-03-03`), [[13_167, 833], [10_000, 2000]]);
    assert.deepEqual((await ikisi(a, `${YIL}-03-04`))[1], []);
    const b = await masrafli();
    await kapat(b);
    assert.deepEqual(await ikisi(b, `${YIL}-01-01`), [[], []]);
  });

  test('5259 bağlanan: dövizli siparişte iki taraf da siparişin kuruyla; eski kayıtta masrafın hepsi tedarikçinin siparişindedir', async () => {
    const a = await masrafli();
    await s("INSERT INTO satin_alma_kur (para_birimi, sira) VALUES ('USD', 1) ON CONFLICT DO NOTHING");
    await s("UPDATE satin_alma_teklif SET para_birimi = 'USD', kur = 40 WHERE talep_id = $1 AND id = $2", [a.talepId, a.teklifId]);
    assert.deepEqual(await ikisi(a), [[566_680, 113_320], [400_000, 80_000]]);
    const eski = await masrafli(170, null);
    assert.deepEqual(await ikisi(eski), [[24_167, 4833], []]);
  });

  test('5259: siparişin bütçeden aldığı tutar ve proje maliyeti iki masrafı da taşır; teslimsiz kapatılan siparişte ikisi de sıfırdır', async () => {
    const taahhut = async (a: Alim) => (await vt().tx((db) => siparisTaahhudu(db, a.talepId))).map((x) => x.deger);
    const a = await masrafli();
    assert.deepEqual(await taahhut(a), [24_167, 4833]);
    await kapat(a);
    assert.deepEqual(await taahhut(a), [0, 0]);
    // Bir kısmı gelip kapatılan siparişte iki masraf tam sayılır, mal gelen kadar: 90 + 141,67 ve 0 + 28,33.
    const yarim = await masrafli();
    await teslim(yarim.satirlar[0], 9, `${YIL}-02-01`);
    await kapat(yarim);
    assert.deepEqual(await taahhut(yarim), [23_167, 2833]);
    // Bedelsiz malda ağırlık yoktur; başkasına ödenen yine bütçeden düşer.
    const bedelsiz = await masrafli(0, 120);
    await s('UPDATE satin_alma_teklif_satiri SET birim_fiyat = 0 WHERE teklif_id = $1', [bedelsiz.teklifId]);
    assert.deepEqual(await taahhut(bedelsiz), [6000, 6000]);
    await kapat(bedelsiz);
    assert.deepEqual(await taahhut(bedelsiz), [0, 0]);
    // Projenin hizmeti 4 x 5 = 20 teslim alındı; 170 TL masrafın payı 170 x 20 / 120.
    const b = await masrafli(), proje = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN-P5259', 'ORN proje', $1) RETURNING id", [yoneticiId]))!.id;
    await s('UPDATE satin_alma_talep SET proje_id = $2 WHERE id = $1', [b.talepId, proje]);
    await teslim(b.satirlar[1], 4, `${YIL}-02-01`);
    assert.deepEqual((await vt().tx((db) => projeSatinAlmaTutarlari(db, [proje]))).get(proje), [{ tutar: '48.33', paraBirimi: 'TRY' }]);
  });

  test('5259 bağlanan: gruptaki siparişlerin tek faturası yalnız tedarikçi tarafını düşürür; başkasına ödenen kendi siparişinde kalır', async () => {
    const a = await masrafli(), b = await masrafli(0, 60), g = randomUUID();
    await s("INSERT INTO satin_alma_siparis_grubu (id, no, firma_id, para_birimi, olusturan_kisi_id) VALUES ($1, 'ORN-GRUP-2', $2, 'TRY', $3)", [g, firmaA, yoneticiId]);
    await s('UPDATE satin_alma_siparis SET grup_id = $1 WHERE talep_id = ANY($2::uuid[])', [g, [a.talepId, b.talepId]]);
    const f = await belge({ a, tutar: 290 });
    assert.equal((await dagilim()).paylar.get(f)!.belgeyeKalan, 0);
    assert.deepEqual([await ikisi(a), await ikisi(b)], [[[], [10_000, 2000]], [[], [5000, 1000]]]);
  });

  test('bağlanan: son fatura ve son teslim tarihi kayıt sırasından değil tarihten gelir; depoya geri alınan giriş teslim sayılmaz', async () => {
    const a = await alim('Deneme Üretim');
    await teslim(a.satirlar[0], 11, `${YIL}-03-12`);
    await teslim(a.satirlar[0], -1, `${YIL}-03-25`);
    for (const [tutar, gun] of [[40, '03-01'], [50, '03-20'], [1, '03-02']] as const) await esle(await belge({ a, tutar, tarih: `${YIL}-${gun}` }), a.satirlar[0], tutar);
    assert.deepEqual(await baglanan(a), [['bakim_kalibrasyon', 2000, 'acik']]);
  });

  test('rapor: bütçe, gerçekleşen ve bağlanan aynı birim ve kalemde; iade düşer, bütçe dışı gider ve taslak yıl girmez', async () => {
    const rapor = async (ek = '', kim = c.muhasebe) => tamam<ButceRaporuCevabi>(await istek(kim, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=4${ek}`));
    const satir = (r: ButceRaporuCevabi, kalem: string | null) => r.satirlar.find((x) => x.kalem === kalem);
    for (const kim of [c.sa, c.mudur]) assert.equal((await istek(kim, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=4`)).statusCode, 403);
    assert.equal((await istek(c.muhasebe, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=13`)).statusCode, 400);
    tamam(await istek(c.muhasebe, 'POST', '/finans/yil-butcesi/ac', { yil: YIL }));
    const butce = async () => tamam<YilButcesiCevabi>(await istek(c.muhasebe, 'GET', `/finans/yil-butcesi?yil=${YIL}`)).butce!;
    const komut = async (kim: string, yol: string, ek: object = {}) => { const b = await butce(); return tamam(await istek(kim, 'POST', `/finans/yil-butcesi/${b.id}/${yol}`, { surum: b.surum, ...ek })); };
    await komut(c.muhasebe, 'tutarlar', { birimNo: departman.dept_b, hucreler: [{ kalem: 'egitim', ay: 4, tutar: 500 }, { kalem: 'egitim', ay: 1, tutar: 100 }, { kalem: 'personel', ay: 4, tutar: 900 }] });
    const bos = await rapor();
    assert.deepEqual([bos.kaynak, bos.satirlar, bos.notlar], [null, [], null], 'onaylanmamış bütçeyle rapor çizilmez');
    await komut(c.muhasebe, 'gonder');
    await komut(c.gm, 'onayla', { not: null });

    const birim = `&birim=${departman.dept_b!}`;
    const once = await rapor(birim);
    assert.deepEqual([once.kaynak?.surumNo, satir(once, 'egitim')!.birikimli.butce, satir(once, 'egitim')!.birikimli.gerceklesen], [1, '600.00', '0.00']);
    tamam(await istek(c.yonetici, 'POST', '/satin-alma-ayarlari/kaydet', await ayarGovdesi({ kategoriKalemleri: [{ ad: 'Hizmet', kalem: 'egitim' }] })));
    const a = await alim('Deneme Ofis');
    const f = await belge({ a, tutar: 240, tarih: `${YIL}-04-05` });
    await esle(f, a.satirlar[1], 20);
    await belge({ tutar: 400, kategori: 'diger_gider', birimNo: departman.dept_b, kalem: 'egitim', tarih: `${YIL}-02-01` });
    await belge({ yon: 'gelir', kategori: 'alis_iadesi', tutar: 120, iade: f, tarih: `${YIL}-05-02` });
    const r = await rapor(birim);
    assert.deepEqual(satir(r, 'egitim')!.birikimli, { butce: '600.00', gerceklesen: '420.00', sapma: '-180.00', oran: -30, sinirAsildi: false });
    assert.deepEqual([satir(r, URETIM)!.ay, satir(r, URETIM)!.baglanan], [{ butce: null, gerceklesen: '100.00', sapma: null }, '0.00']);
    assert.equal(r.giderToplami!.birikimli.gerceklesen, '520.00', 'siparişi aşan 120 TL birimi yazılmamış belgede kalır');
    const mayis = tamam<ButceRaporuCevabi>(await istek(c.gm, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=5${birim}`));
    assert.deepEqual([satir(mayis, 'egitim')!.ay.gerceklesen, satir(mayis, URETIM)!.birikimli.gerceklesen], ['-10.00', '50.00'], 'iade kendi ayında, faturanın paylarıyla düşer');
    assert.equal(r.notlar!.siparistenDagitilan, 1);
    // Açık siparişi olan firmanın siparişe bağlanmamış mal alımı yazar; başka firmanınki, sonraki ayınki ve başka birimin raporu saymaz.
    const bagsiz = async (ek = birim) => (await rapor(ek)).notlar!.siparisiBagsiz, bagsizOnce = await bagsiz();
    await belge({ tutar: 33, birimNo: departman.dept_b, tarih: `${YIL}-04-02` });
    await belge({ tutar: 44, birimNo: departman.dept_b, tarih: `${YIL}-04-02`, firma: firmaB });
    await belge({ tutar: 55, birimNo: departman.dept_b, tarih: `${YIL}-05-02` });
    // Bağlanan beklenen teslimin yılındadır: siparişler bu yılınken başka yılın raporuna girmez, sonraki yıla kalan notta sayılır.
    const baglananlar = async (termin: string) => {
      await s('UPDATE satin_alma_siparis SET beklenen_teslim = $1', [termin]);
      await s('UPDATE satin_alma_siparis_satiri SET beklenen_teslim = NULL');
      const x = await rapor();
      return [Number(x.giderToplami!.baglanan) > 0, x.notlar!.sonrakiYil.adet > 0, Number(x.notlar!.sonrakiYil.tutar) > 0];
    };
    assert.deepEqual([await baglananlar('2026-12-05'), await bagsiz()], [[false, false, false], { adet: 0, tutar: '0.00' }]);
    assert.deepEqual([await baglananlar(`${YIL + 1}-01-05`), await bagsiz()], [[false, true, true], { adet: 0, tutar: '0.00' }]);
    assert.deepEqual(await baglananlar(`${YIL}-04-20`), [true, false, false]);
    assert.deepEqual([bagsizOnce, await bagsiz(), await bagsiz(`&birim=${departman.dept_a!}`)], [{ adet: 0, tutar: '0.00' }, { adet: 1, tutar: '33.00' }, { adet: 0, tutar: '0.00' }]);
    await s("UPDATE finans_belge SET belge_no = 'ORN-F' || tutar::int WHERE tutar IN (33, 240) AND tur = 'fatura'");
    const kayitlar = async (ek: string) => (await rapor(ek)).notKayitlari.filter((x) => x.not === 'siparisiBagsiz' || x.not === 'siparistenDagitilan');
    assert.deepEqual(await kayitlar(birim), [
      { not: 'siparistenDagitilan', no: 'ORN-F240', firma: 'ORN Tedarik A', tarih: `${YIL}-04-05`, tutar: '240.00' },
      { not: 'siparisiBagsiz', no: 'ORN-F33', firma: 'ORN Tedarik A', tarih: `${YIL}-04-02`, tutar: '33.00' },
    ], 'notta sayılan kayıtlar numarasıyla gelir');
    assert.deepEqual((await kayitlar(`&birim=${departman.dept_a!}`)).filter((x) => x.no !== null), [], 'başka birimin kaydı gelmez');
    // Bütçe ekranının payı raporunkiyle aynıdır; birim taşımaz. 'mal_alimi' faturasının 20 TL'si eğitime gitti.
    // Siparişi aşan 80 TL belgede seçilen kalemde kalır.
    const k = await belge({ a, tutar: 200, birimNo: departman.dept_b, kalem: 'yatirim', tarih: `${YIL}-04-06` });
    await esle(k, a.satirlar[1], 20);
    const paylar = tamam<GecerliButce>(await istek(c.muhasebe, 'GET', '/finans/gecerli-butce')).kalemPaylari;
    assert.deepEqual(paylar.find((x) => x.belgeId === f), { belgeId: f, paylar: [{ kalem: 'egitim', kurus: 2000 }, { kalem: URETIM, kurus: 22_000 }] });
    assert.deepEqual(paylar.find((x) => x.belgeId === k)?.paylar.map((x) => [x.kalem, x.kurus]), [['egitim', 2000], [URETIM, 10_000], ['yatirim', 8000]]);
    const toplam = async () => (await rapor()).giderToplami!.birikimli.gerceklesen, sirket = await toplam();
    await belge({ tutar: 7000, kategori: 'kredi_anapara', tarih: `${YIL}-04-01` });
    assert.equal(await toplam(), sirket, 'kredi anaparası gider değildir');
  });

  // Birim müdürünün personel kartı ve departman yöneticiliği İK kaydındandır.
  test('5259 rapor notu: sonraki yıla kalan siparişte iki kaydı olan satır bir kez sayılır, tutarı ikisinin toplamıdır', async () => {
    const a = await masrafli(50, 0);
    await s('UPDATE satin_alma_siparis SET beklenen_teslim = $2 WHERE talep_id = $1', [a.talepId, `${YIL + 1}-01-05`]);
    await s('UPDATE satin_alma_siparis_satiri SET beklenen_teslim = NULL WHERE talep_id = $1', [a.talepId]);
    const not = async () => tamam<ButceRaporuCevabi>(await istek(c.muhasebe, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=4`)).notlar!.sonrakiYil;
    const once = await not();
    assert.ok(once.adet >= 2);
    await s('UPDATE satin_alma_teklif SET baska_masraf = 120 WHERE talep_id = $1 AND id = $2', [a.talepId, a.teklifId]);
    const sonra = await not();
    assert.deepEqual([sonra.adet, (Number(sonra.tutar) - Number(once.tutar)).toFixed(2)], [once.adet, '120.00']);
  });

  test('birim müdürü yalnız yöneticisi olduğu birimi, personel hariç görür; başka birim 403; yönetici değişince ya da işten çıkınca kapanır', async () => {
    const yol = (ek = '') => `/finans/butce-raporu?yil=${YIL}&ay=4${ek}`, kendi = `&birim=${departman.dept_b!}`;
    const merkez = (await ortam!.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNBR', 'Deneme Merkezi') RETURNING id"))!.id;
    const personel = (await ortam!.sahip.tek<{ no: number }>(
      "INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, is_merkezi_id, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('orn-mudur', 'Deneme', 'Müdür', $1, $3, $2, $2) RETURNING no", [kisi.mudur, yoneticiId, merkez]))!.no;
    const yonetici = (no: number | null) => s('UPDATE ik_departman SET yonetici_no = $2, surum = surum + 1 WHERE no = $1', [departman.dept_b, no]);
    const kapsam = async (kim: string) => tamam<ButceRaporuKapsami>(await istek(kim, 'GET', '/finans/butce-raporu/kapsam'));
    const durum = async (ek = '') => (await istek(c.mudur, 'GET', yol(ek))).statusCode;
    assert.deepEqual([await kapsam(c.mudur), await durum()], [{ tam: false, birimler: [] }, 403], 'departmanı olmayan müdür');
    assert.deepEqual([(await kapsam(c.gm)).tam, (await kapsam(c.muhasebe)).birimler.length], [true, 2]);

    await yonetici(personel);
    assert.deepEqual(await kapsam(c.mudur), { tam: false, birimler: [{ no: departman.dept_b, ad: 'Deneme Ofis' }] });
    const oku = async () => { const x = await istek(c.mudur, 'GET', yol(kendi)); return { ham: x.body, r: tamam<ButceRaporuCevabi>(x) }; };
    const once = await oku();
    assert.deepEqual([once.r.birim, once.r.personelHaric, once.r.notYazar, once.r.birimler.length], [departman.dept_b, true, true, 1]);
    assert.equal(once.ham.includes('personel"'), false, 'personel satırının varlığı da yazmaz');
    assert.deepEqual([once.r.notlar!.siparisiBagsiz.adet, once.r.notKayitlari], [1, []], 'müdür sayıyı görür, fatura ve firmayı görmez');
    const maas = await belge({ tutar: 777, kategori: 'personel', birimNo: departman.dept_b, tarih: `${YIL}-04-03` });
    assert.deepEqual((await oku()).r, once.r, 'personel gideri hiçbir sayıyı değiştirmez');
    // Kategorisi mal alımı, kalemi personel olan fatura: "siparişe bağlanmamış" notunun tutarına da girmez.
    await belge({ tutar: 555, birimNo: departman.dept_b, kalem: 'personel', tarih: `${YIL}-04-03` });
    assert.deepEqual((await oku()).r, once.r, 'kalemi personel olan mal alımı');
    const tam = tamam<ButceRaporuCevabi>(await istek(c.muhasebe, 'GET', yol(kendi)));
    assert.equal(Number(tam.giderToplami!.birikimli.gerceklesen) - Number(once.r.giderToplami!.birikimli.gerceklesen), 777 + 555);
    assert.deepEqual([await durum(), await durum('&birim=hepsi'), await durum('&birim=genel'), await durum(`&birim=${departman.dept_a!}`)], [200, 403, 403, 403]);
    // Ham belgeden de bulunamaz: personel belgesinin birimi gelmez, ötekilerinki gelir.
    const birimi = async (kim: string, id: number) => tamam<{ satirlar: { id: number; butceBirimNo: number | null }[] }>(await istek(kim, 'GET', '/finans/belgeler?sayfaBoyu=200')).satirlar.find((b) => b.id === id)?.butceBirimNo;
    const kira = await belge({ tutar: 1, kategori: 'kira', birimNo: departman.dept_b, tarih: `${YIL}-06-03` });
    assert.deepEqual([await birimi(c.mudur, maas), await birimi(c.mudur, kira), await birimi(c.muhasebe, maas)], [null, departman.dept_b, departman.dept_b]);

    await yonetici(null);
    assert.equal(await durum(), 403, 'yöneticiliği bitince');
    await yonetici(personel);
    await s("UPDATE ik_personel SET cikis_tarihi = '2020-01-31', surum = surum + 1 WHERE no = $1", [personel]);
    assert.equal(await durum(), 403, 'işten ayrılınca');
    await s("UPDATE ik_personel SET cikis_tarihi = NULL, durum = 'Ayrıldı', surum = surum + 1 WHERE no = $1", [personel]);
    assert.equal(await durum(), 403, 'çıkış tarihi yazılmamış ayrılan');
    await s("UPDATE ik_personel SET durum = 'Aktif', iptal = true, surum = surum + 1 WHERE no = $1", [personel]);
    assert.equal(await durum(), 403, 'İK kaydı iptal edilince');
    await s('UPDATE ik_personel SET iptal = false, surum = surum + 1 WHERE no = $1', [personel]);
    assert.equal(await durum(), 200);
    await s('UPDATE ik_departman SET iptal = true, surum = surum + 1 WHERE no = $1', [departman.dept_b]);
    assert.equal(await durum(), 403, 'departman kapatılınca');
    await s('UPDATE ik_departman SET iptal = false, surum = surum + 1 WHERE no = $1', [departman.dept_b]);
    assert.equal(await durum(), 200);
  });

  test('açık bütçe değişikliğinde kullanılan tutar raporla aynıdır: gerçekleşen ve bağlanan; müdür görmez; vazgeçince boşalır', async () => {
    const oku = async (kim = c.muhasebe) => tamam<YilButcesiCevabi>(await istek(kim, 'GET', `/finans/yil-butcesi?yil=${YIL}`));
    const kendi = departman.dept_b!;
    assert.deepEqual((await oku()).kullanilan, [], 'açık değişiklik yoksa hesaplanmaz');
    const r = tamam<{ id: number; surum: number }>(await istek(c.muhasebe, 'POST', '/finans/yil-butcesi/degisiklik', { yil: YIL, tur: 'revizyon', baslangicAyi: 6 }));
    const v = await oku();
    assert.deepEqual([v.butce?.id, v.gecerliSurumNo === v.butce?.surumNo, v.degisebilenIlkAy], [r.id, false, 1]);
    const rapor = tamam<ButceRaporuCevabi>(await istek(c.muhasebe, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=12&birim=${kendi}`));
    const kurus = (t: string | null | undefined) => Math.round(Number(t ?? 0) * 100);
    const beklenen = rapor.satirlar.filter((x) => x.kalem !== 'gelir').map((x) => [String(x.kalem), kurus(x.birikimli.gerceklesen) + kurus(x.baglanan)] as const).filter(([, t]) => t !== 0);
    assert.ok(beklenen.length > 1 && rapor.satirlar.some((x) => kurus(x.baglanan) > 0), 'gerçekleşen de bağlanan da denenir');
    const okunan = new Map(v.kullanilan.filter((x) => x.birimNo === kendi).map((x) => [x.kalem as string, kurus(x.tutar)]));
    for (const [kalem, t] of beklenen) assert.equal(okunan.get(kalem), t, kalem);
    assert.equal((await istek(c.mudur, 'GET', `/finans/yil-butcesi?yil=${YIL}`)).statusCode, 403);
    tamam(await istek(c.muhasebe, 'POST', `/finans/yil-butcesi/${r.id}/vazgec`, { surum: r.surum }));
    assert.deepEqual((await oku()).kullanilan, []);
  });

  test('sapma nedeni: sınırı aşan kaleme müdür kendi biriminde, bütçeyi giren her yerde yazar; onaylayan okur; not değişmez', async () => {
    const kendi = departman.dept_b!, yol = `/finans/butce-raporu?yil=${YIL}&ay=4`;
    const rapor = async (kim: string, birim: number | 'hepsi' = kendi) => tamam<ButceRaporuCevabi>(await istek(kim, 'GET', `${yol}&birim=${birim}`));
    const govde = (ek: object = {}) => ({ yil: YIL, ay: 4, birim: kendi, kalem: 'egitim', neden: 'ORN ek eğitim', onlem: null, ...ek });
    const yaz = async (kim: string, ek: object = {}) => (await istek(kim, 'POST', '/finans/butce-raporu/sapma-notu', govde(ek))).statusCode;
    const egitim = async (kim = c.mudur) => (await rapor(kim)).satirlar.find((x) => x.kalem === 'egitim')!;
    assert.equal((await egitim()).birikimli.sinirAsildi, false);
    assert.equal(await yaz(c.mudur), 422, 'sınırı aşmayan kaleme not yazılmaz');
    await belge({ tutar: 900, kategori: 'diger_gider', birimNo: kendi, kalem: 'egitim', tarih: `${YIL}-04-08` });
    await belge({ tutar: 5000, kategori: 'personel', birimNo: kendi, tarih: `${YIL}-04-08` });
    const asan = await egitim();
    assert.deepEqual([asan.birikimli.sinirAsildi, asan.sapmaNotu], [true, null]);
    assert.deepEqual([(await rapor(c.mudur)).nedenBekleyen, (await rapor(c.muhasebe)).nedenBekleyen], [[{ birim: kendi, kalem: 'egitim' }], [{ birim: kendi, kalem: 'personel' }, { birim: kendi, kalem: 'egitim' }]]);
    assert.deepEqual((await rapor(c.muhasebe, 'hepsi')).nedenBekleyen.filter((x) => x.birim === kendi).map((x) => x.kalem), ['personel', 'egitim'], 'bütün birimlerde birimin bekleyeni de sayılır');

    assert.deepEqual([await yaz(c.mudur, { kalem: 'personel' }), await yaz(c.mudur, { birim: departman.dept_a }), await yaz(c.mudur, { birim: 'hepsi' }), await yaz(c.mudur, { birim: null }), await yaz(c.gm), await yaz(c.sa)], [403, 403, 403, 403, 403, 403]);
    assert.deepEqual([await yaz(c.mudur, { neden: ' a ' }), await yaz(c.muhasebe, { yil: YIL + 1 })], [400, 422]);
    assert.equal(await yaz(c.mudur), 200);
    assert.equal(await yaz(c.muhasebe, { neden: 'ORN düzeltilmiş neden', onlem: 'ORN önlem' }), 200);
    const n = (await egitim()).sapmaNotu!;
    assert.deepEqual([n.neden, n.onlem, n.butce, n.gerceklesen, n.eskiTutar, n.kisi.id], ['ORN düzeltilmiş neden', 'ORN önlem', '600.00', asan.birikimli.gerceklesen, false, kisi.muhasebe]);
    assert.equal(await yaz(c.muhasebe, { kalem: 'personel', neden: 'ORN gizli neden' }), 200);
    assert.deepEqual([(await rapor(c.gm)).nedenBekleyen, (await rapor(c.gm)).notYazar], [[], false]);
    assert.equal(JSON.stringify(await rapor(c.mudur)).includes('gizli'), false, 'personel notu müdüre gitmez');
    await belge({ tutar: 1, kategori: 'diger_gider', birimNo: kendi, kalem: 'egitim', tarih: `${YIL}-04-09` });
    assert.equal((await egitim()).sapmaNotu!.eskiTutar, true);
    const mayis = tamam<ButceRaporuCevabi>(await istek(c.mudur, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=5&birim=${kendi}`));
    assert.deepEqual([mayis.satirlar.find((x) => x.kalem === 'egitim')!.sapmaNotu!.ay, mayis.nedenBekleyen.length], [4, 1], 'önceki ayın notu görünür, bu ay neden bekler');
    for (const komut of ["UPDATE finans_butce_sapma_notu SET neden = 'ORN başka'", 'DELETE FROM finans_butce_sapma_notu', 'TRUNCATE finans_butce_sapma_notu']) await assert.rejects(s(komut), /ekleme|değiş/i, komut);
  });

  test('rapor: bağlananın notları birimine ve değerine göre yazar; eski faturasız teslim bağlanana girmez', async (t) => {
    // Teslimi bitmiş siparişin bağlananı içinde bulunulan yılındır: rapor, bütçesi onaylı yılın içinden okunur.
    const rapor = async (birim: string) => {
      t.mock.timers.enable({ apis: ['Date'], now: Date.parse(`${BUGUN}T09:00:00Z`) });
      try { return tamam<ButceRaporuCevabi>(await istek(c.muhasebe, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=4&birim=${birim}`)); } finally { t.mock.timers.reset(); }
    };
    const a = String(departman.dept_a), b = String(departman.dept_b);
    const satiri = async (birim: string) => {
      const r = await rapor(birim), n = r.notlar!;
      return [r.giderToplami!.baglanan, n.faturasiBaglanmamis.adet, n.faturasiBaglanmamis.tutar, n.faturasiEksik.adet, n.faturasiEksik.tutar, n.yaklasik, n.sonrakiYil.adet].map(Number);
    };
    const oku = async () => [await satiri(a), await satiri(b)];
    const once = await oku();
    const eski = await alim('Deneme Ofis'), eksik = await alim('Deneme Ofis'), dovizli = await alim('Deneme Ofis'), sonraki = await alim('Deneme Ofis');
    await s('UPDATE satin_alma_siparis SET beklenen_teslim = $2 WHERE talep_id = $1', [sonraki.talepId, `${YIL + 1}-01-05`]);
    await teslim(eski.satirlar[0], 10, `${YIL}-01-05`);
    await teslim(eksik.satirlar[0], 10, `${YIL}-06-01`);
    await esle(await belge({ a: eksik, tutar: 40, tarih: `${YIL}-06-02` }), eksik.satirlar[0], 40);
    await s("INSERT INTO satin_alma_kur (para_birimi, sira) VALUES ('USD', 1) ON CONFLICT DO NOTHING");
    await s("UPDATE satin_alma_teklif SET para_birimi = 'USD', kur = 40 WHERE talep_id = $1", [dovizli.talepId]);
    await esle(await belge({ a: dovizli, tutar: 400 }), dovizli.satirlar[0], 400);
    const fark = (await oku()).map((x, i) => x.map((v, k) => Math.round((v - once[i]![k]!) * 100) / 100));
    // Bağlanan: eski siparişin 20'si, eksiğin 60 + 20'si, dövizlinin 90 x 40 + 20 x 40'ı; eskinin faturasız 100'ü girmez.
    assert.deepEqual(fark, [[0, 0, 0, 0, 0, 0, 0], [20 + 80 + 4400, 1, 100, 1, 60, 1, 2]]);

    const birimsiz = async () => Promise.all(['hepsi', 'genel', b].map(async (x) => tamam<ButceRaporuCevabi>(await istek(c.muhasebe, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=4&birim=${x}`)).notlar!.eslenmemisBirim));
    const birimsizOnce = await birimsiz();
    await s("INSERT INTO satin_alma_birim (ad, yillik_butce, sira) VALUES ('Deneme Departmansız', 0, 9)");
    assert.deepEqual([birimsizOnce, await birimsiz()], [[0, 0, 0], [1, 1, 0]]);
    await s("DELETE FROM satin_alma_birim WHERE ad = 'Deneme Departmansız'");
  });

  test('rapor: yılın yürürlükteki belgeleri girer; iade asıl belgenin birimine yazılır, gelir yalnız satıştır', async () => {
    const oku = async (birim: string) => {
      const r = tamam<ButceRaporuCevabi>(await istek(c.muhasebe, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=12&birim=${birim}`));
      const g = r.satirlar.find((x) => x.kalem === 'gelir');
      return [r.giderToplami!.birikimli.gerceklesen, g?.birikimli.gerceklesen ?? '0', r.notlar!.siparisiBagsiz.adet, r.notlar!.siparistenDagitilan, r.giderToplami!.baglanan].map(Number);
    };
    const b = String(departman.dept_b), once = [await oku('hepsi'), await oku(b)];
    const birimNo = departman.dept_b!, kalem = 'yatirim', kategori = 'diger_gider';
    const iptalEt = (id: number) => s("UPDATE finans_belge SET durum = 'iptal', iptal_nedeni = 'Deneme', iptal_eden_id = $2, iptal_zamani = now() WHERE id = $1", [id, yoneticiId]);
    const asil = await belge({ tutar: 1000, birimNo, kalem, kategori, tarih: `${YIL}-12-31` });
    await belge({ yon: 'gelir', kategori: 'alis_iadesi', tutar: 300, iade: asil, tarih: `${YIL}-12-31` });
    await belge({ tutar: 5000, birimNo, kalem, kategori, tarih: `${YIL - 1}-12-31` });
    await belge({ tutar: 6000, birimNo, kalem, kategori, tarih: `${YIL + 1}-01-01` });
    await iptalEt(await belge({ tutar: 7000, birimNo, kalem, kategori }));
    await belge({ tutar: 8000, birimNo, kalem, kategori, tur: 'acilis' });
    const satis = await belge({ yon: 'gelir', kategori: 'urun_satisi', tutar: 900 });
    await belge({ yon: 'gider', kategori: 'satis_iadesi', tutar: 100, iade: satis });
    await belge({ yon: 'gelir', kategori: 'diger_gelir', tutar: 4000 });
    const fark = (x: number[], y: number[]) => y.map((v, i) => Math.round((v - x[i]!) * 100) / 100);
    assert.deepEqual([fark(once[0]!, await oku('hepsi')), fark(once[1]!, await oku(b))], [[700, 800, 0, 0, 0], [700, 0, 0, 0, 0]]);
    // Açık siparişi olan firmanın mal alımı: siparişine bağlı fatura ve iade "bağlanmamış" sayılmaz.
    const a = await alim('Deneme Ofis');
    await s('UPDATE satin_alma_siparis SET beklenen_teslim = $2 WHERE talep_id = $1', [a.talepId, `${YIL}-04-20`]);
    const bagsizOnce = (await oku('hepsi'))[2]!;
    await belge({ a, tutar: 10, tarih: `${YIL}-12-01` });
    await belge({ yon: 'gelir', kategori: 'alis_iadesi', tutar: 5, iade: await belge({ tutar: 20 }) });
    const sonra = await oku('hepsi');
    assert.equal(sonra[2]! - bagsizOnce, 1);
    await iptalEt(await belge({ a, tutar: 50, tarih: `${YIL}-12-01` }));
    assert.deepEqual(await oku('hepsi'), sonra, 'iptal fatura bağlananı düşürmez');
  });

  test('alım onayı kararın yılındaki onaylı bütçeyi okur: birimi eşli talepte yıl bütçesi, eşsiz birimde boş', async () => {
    const { t } = await onayli();
    await s('UPDATE satin_alma_karar SET karar_tarihi = $2 WHERE talep_id = $1', [t.id, `${YIL}-04-01`]);
    const okunan = async (birim: string) => {
      await s('UPDATE satin_alma_talep SET birim = $2 WHERE id = $1', [t.id, birim]);
      return tamam<DegerlendirmeCevabi>(await istek(c.mudur, 'GET', `/satin-alma-talepleri/${t.id}/degerlendirme`)).butce.map((b) => [b.birim, b.yil, b.butce]);
    };
    assert.deepEqual(await okunan('Deneme Ofis'), [['Deneme Ofis', YIL, '600.00']], 'personelin 900 TL tutarı girmez');
    assert.deepEqual(await okunan('Deneme Üretim'), [['Deneme Üretim', YIL, null]]);
  });

  test('sipariş grubuna kesilen tek fatura üyelerin hepsinin bağlananından düşer; gruptan çıkan siparişin eşlemesi sayılmaz', async () => {
    const a = await alim('Deneme Üretim'), b = await alim('Deneme Üretim');
    const g = randomUUID();
    await s("INSERT INTO satin_alma_siparis_grubu (id, no, firma_id, para_birimi, olusturan_kisi_id) VALUES ($1, 'ORN-GRUP-1', $2, 'TRY', $3)", [g, firmaA, yoneticiId]);
    await s('UPDATE satin_alma_siparis SET grup_id = $1 WHERE talep_id = ANY($2::uuid[])', [g, [a.talepId, b.talepId]]);
    const f = await belge({ a, tutar: 240 });
    assert.deepEqual([await baglanan(a), await baglanan(b)], [[], []], 'eşlenmemiş grup faturası üyelere dağılır');
    await esle(f, a.satirlar[0], 100);
    await esle(f, b.satirlar[0], 70);
    await s('UPDATE finans_belge SET tutar = 170 WHERE id = $1', [f]);
    const uretim = async (x: Alim) => (await baglanan(x))[0];
    assert.deepEqual([await uretim(a), await uretim(b)], [['egitim', 2000, 'acik'], [URETIM, 3000, 'acik']]);
    await s('UPDATE satin_alma_siparis SET grup_id = NULL WHERE talep_id = $1', [b.talepId]);
    assert.deepEqual(await uretim(b), [URETIM, 10_000, 'acik']);
  });

  test('kilitli dönemin faturası siparişine eşlenince rapor değişir, belge satırı değişmez', async () => {
    const a = await alim('Deneme Ofis'), f = await belge({ a, tutar: 60, tarih: `${YIL}-03-10` });
    await s("INSERT INTO finans_donem_kilidi (donem, islem, kisi_id) VALUES ($1, 'kilitle', $2)", [`${YIL}-03`, yoneticiId]);
    const egitim = async () => Number(tamam<ButceRaporuCevabi>(await istek(c.muhasebe, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=3&birim=${departman.dept_b!}`)).satirlar.find((x) => x.kalem === 'egitim')!.ay.gerceklesen);
    const satirMetni = async () => (await ortam!.sahip.tek<{ b: string }>('SELECT to_jsonb(b)::text AS b FROM finans_belge b WHERE id = $1', [f]))!.b;
    const once = await egitim(), belgeOnce = await satirMetni();
    const e = tamam<FaturaEslemesiCevabi>(await istek(c.muhasebe, 'GET', `/satin-alma-fatura-eslemeleri/${f}`));
    tamam(await istek(c.muhasebe, 'POST', `/satin-alma-fatura-eslemeleri/${f}/kaydet`, { surum: e.surum, satirlar: [{ siparisSatiriId: a.satirlar[0], tutar: '40' }, { siparisSatiriId: a.satirlar[1], tutar: '20' }] }));
    assert.deepEqual([once, await egitim()], [10, 20]);
    assert.equal(await satirMetni(), belgeOnce);
  });

  test('dağılımın sorgu sayısı sipariş ve belge sayısıyla artmaz; rapor çoğalan belgeleri toplar', async () => {
    const a = await alim('Deneme Ofis');
    await belge({ a, tutar: 60, tarih: `${YIL}-04-01` });
    const olc = async () => {
      const oncekiler = sorgular.length, l = await belgeleri();
      await vt().tx((db) => alimButceDagilimi(sayan(db), l, BUGUN));
      const r = tamam<ButceRaporuCevabi>(await istek(c.muhasebe, 'GET', `/finans/butce-raporu?yil=${YIL}&ay=4`));
      return { sorgu: sorgular.length - oncekiler, gider: Number(r.giderToplami!.birikimli.gerceklesen) };
    };
    const once = await olc();
    await cogalt(a, 500);
    const sonra = await olc();
    assert.ok(once.sorgu > 0);
    assert.equal(sonra.sorgu, once.sorgu);
    assert.equal(sonra.gider - once.gider, 500 * 4 * 25);
  });
  const sorgular: string[] = [];
  const sayan = (db: Db): Db => new Proxy(db, { get: (h, ad) => {
    const x = Reflect.get(h, ad) as unknown;
    if (typeof x !== 'function') return x;
    return (...g: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') sorgular.push(String(g[0])); return (x as (...y: unknown[]) => unknown).apply(h, g); };
  } });
  // Aynı siparişten `n` tane, her birine dört fatura; talep dışındaki kimlikler talebin içinde tektir.
  async function cogalt(a: Alim, n: number): Promise<void> {
    const kopya = async (tablo: string, anahtar: string, degisen: string) => {
      const sutun = (await ortam!.sahip.tek<{ l: string }>("SELECT string_agg(quote_ident(column_name), ', ') AS l FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND is_identity = 'NO'", [tablo]))!.l;
      await s(`INSERT INTO ${tablo} (${sutun}) SELECT ${sutun.split(', ').map((x) => `r.${x}`).join(', ')} FROM ${tablo} x CROSS JOIN generate_series(1, ${String(n)}) i,
        LATERAL jsonb_populate_record(NULL::${tablo}, to_jsonb(x) || jsonb_build_object('${anahtar}', md5('ORN' || i)::uuid) || ${degisen}) r WHERE x.${anahtar} = $1`, [a.talepId]);
    };
    await kopya('satin_alma_talep', 'id', "jsonb_build_object('yil', 2098, 'sira', i, 'no', 'SAT-2098-' || lpad(i::text, 4, '0'), 'rfq_no', NULL)");
    for (const x of ['satin_alma_talep_kalemi', 'satin_alma_teklif', 'satin_alma_teklif_satiri', 'satin_alma_karar']) await kopya(x, 'talep_id', "'{}'::jsonb");
    await kopya('satin_alma_siparis', 'talep_id', "jsonb_build_object('no', NULL, 'siparis_no', 'ORN-' || i)");
    await kopya('satin_alma_siparis_satiri', 'talep_id', "'{}'::jsonb");
    await s(`INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, satin_alma_talep_id, satin_alma_teklif_id, olusturan_id)
      SELECT 'gider', 'fatura', 'mal_alimi', $1, '${YIL}-04-01', '${YIL}-04-01', 'TRY', 1, 25, 20, md5('ORN' || i)::uuid, $2, $3 FROM generate_series(1, ${String(n)}) i, generate_series(1, 4)`, [firmaA, a.teklifId, yoneticiId]);
  }
});
