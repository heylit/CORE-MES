import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, MalzemeSecenekleriCevabi, OnayButcesiCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { talepOku } from './servis.ts';
import { KALITE_KATEGORISI_HERKESE, PLANLAMA_ONAYI_ISTENMEZ } from './test-ortak.ts';

const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;

// 4947 dilim 6 (Soru 2 a): bütçeyi aşan alımı yalnız Genel Müdür onaylar. Adlar ve tutarlar uydurmadır; yıl ve termin veritabanının gününden.
describe('4947 bütçeyi aşan alım (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0, yil = 0, gelecekYilaGun = 0, bugun = '';
  const c = { yonetici: '', sa: '', mudur: '', talep: '', muhasebe: '', gm: '', vekil: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0, firmaB = 0, KATALOG = '', MALZEME = 0;

  const vt = () => ortam!.vt;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown, istekKimligi: string = randomUUID()): Promise<Cevap> =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': istekKimligi } : { cookie: cerez },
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
  const s = (metin: string, p: unknown[] = []) => ortam!.sahip.sorgu(metin, p);
  const birimler: Record<string, number> = {};
  const URETIM = 'uretim_maliyeti';

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_butce_dagilimi');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(PLANLAMA_ONAYI_ISTENMEZ);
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
    c.vekil = await rolluKisi('vekil', 'planlama_proje');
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
    for (const [kimlik, ad] of [['a', 'Deneme Üretim'], ['b', 'Deneme Ofis'], ['c', 'Deneme Depo'], ['d', 'Deneme Boş']] as const) {
      tamam(await istek(c.yonetici, 'POST', `/ik/departmanlar/dept_${kimlik}/kaydet`, { govde: { id: `dept_${kimlik}`, kind: 'dept', ad, butce: 100 }, surum: null }));
      birimler[ad] = (await ortam.sahip.tek<{ no: number }>('SELECT no FROM ik_departman WHERE kimlik = $1', [`dept_${kimlik}`]))!.no;
      await s('INSERT INTO satin_alma_birim (ad, yillik_butce, sira) VALUES ($1, 0, 0)', [ad]);
    }
    const gun = (await ortam.sahip.tek<{ yil: number; kalan: number; bugun: string }>("SELECT g::text AS bugun, extract(year FROM g)::int AS yil, (make_date(extract(year FROM g)::int + 1, 2, 1) - g)::int AS kalan FROM (SELECT (now() AT TIME ZONE 'Europe/Istanbul')::date AS g) x"))!;
    yil = gun.yil;
    bugun = gun.bugun;
    // Yıl sınırı finansın testindedir; burada bütçe veritabanının yılına yazılır.
    await s('ALTER TABLE finans_yil_butcesi DROP CONSTRAINT finans_yil_butcesi_yil');
    gelecekYilaGun = gun.kalan;
  });
  after(async () => { await ortam?.kaldir(); });

  // Onaylı yıl bütçesi doğrudan yazılır; giriş ve onay kuralları finansın testindedir. Yeni sürüm öncekinin yerine geçer.
  async function butce(hucreler: [birimNo: number | null, kalem: string, tutar: number][], y = yil): Promise<number> {
    const { id, no } = (await ortam!.sahip.tek<{ id: number; no: number }>(
      `INSERT INTO finans_yil_butcesi (yil, surum_no, hazirlayan_id, onceki_id, baslangic_ayi)
       SELECT $1, coalesce(max(surum_no), 0) + 1, $2, (array_agg(id ORDER BY surum_no DESC))[1], CASE WHEN count(*) > 0 THEN 1 END FROM finans_yil_butcesi WHERE yil = $1
       RETURNING id, surum_no AS no`, [y, kisi.muhasebe!]))!;
    for (const [birimNo, kalem_, tutar] of hucreler) await s('INSERT INTO finans_yil_butcesi_satiri (butce_id, birim_no, kalem, ay, tutar, yazan_id) VALUES ($1, $2, $3, 1, $4, $5)', [id, birimNo, kalem_, tutar, kisi.muhasebe!]);
    for (const [islem, k] of [['gonder', kisi.muhasebe!], ['onayla', kisi.genelmudur!]] as const) await s('INSERT INTO finans_yil_butcesi_olayi (butce_id, islem, kisi_id) VALUES ($1, $2, $3)', [id, islem, k]);
    return no;
  }
  const butceyiKaldir = async (): Promise<void> => {
    await s("INSERT INTO finans_yil_butcesi_olayi (butce_id, islem, kisi_id, neden) SELECT b.id, 'onay_geri_al', $1, 'Deneme' FROM finans_yil_butcesi b WHERE (SELECT islem FROM finans_yil_butcesi_olayi WHERE butce_id = b.id ORDER BY id DESC LIMIT 1) = 'onayla'", [kisi.genelmudur!]);
  };
  // Öteki testlerin alımı kalandan düşmesin.
  const alimlariKapat = () => s("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE durum <> 'iptal'");

  interface Alim { t: Talep; kalem: string; teklif: string }
  // Kararı verilmiş, onay bekleyen tek kalemli talep: 1 adet, fiyatı `tutar`.
  async function bekleyen(birim: string | null, tutar: string, ek: { terminGun?: number; pb?: string; kategori?: string; miktar?: string; acan?: string; teklif?: object } = {}): Promise<Alim> {
    const g = {
      id: randomUUID(), baslik: 'ORN bütçe talebi', birim, kategori: ek.kategori ?? 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', ek.miktar ?? '1')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(ek.acan ?? c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    return kararaGotur(t, () => tutar, ek);
  }
  async function kararaGotur(t: Talep, fiyat: (ad: string) => string, ek: { terminGun?: number; pb?: string; teklif?: object; bolunmus?: true } = {}): Promise<Alim> {
    const q = {
      id: randomUUID(), firmaId: firmaA, tedarikciAdi: 'ORN Tedarik A', teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: ek.pb ?? 'TRY', kur: ek.pb ? '40' : null, iskontoYuzdesi: '0',
      nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: ek.terminGun ?? 0, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
      notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: t.kalemler.map((k) => ({ kalemId: k.id, birimFiyat: fiyat(k.ad) })), ...ek.teklif,
    };
    const q2 = { ...q, id: randomUUID(), firmaId: firmaB, tedarikciAdi: 'ORN Tedarik B' };
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: ek.bolunmus ? [q, q2] : [q] }));
    const onayda = tamam<Talep>(await kaydet(c.sa, {
      ...govde(deg), durum: 'onayda', karar: { ...(ek.bolunmus ? { mod: 'bolunmus' as const, teklifId: null, bolunme: t.kalemler.map((k, i) => ({ kalemId: k.id, teklifId: i === 0 ? q.id : q2.id })) } : { mod: 'tek' as const, teklifId: q.id, bolunme: [] }), gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    }));
    return { t: onayda, kalem: t.kalemler[0]!.id, teklif: q.id };
  }
  const oku = async (id: string): Promise<Talep> => (await vt().tx((db) => talepOku(db, id)))!;
  const karar = async (cerez: string, a: Alim, sonuc: 'onay' | 'ret' = 'onay') => istek(cerez, 'POST', `/satin-alma-talepleri/${a.t.id}/karar-onayi`, { sonuc, notlar: sonuc === 'ret' ? 'Deneme' : '', surum: (await oku(a.t.id)).surum });
  const asar = (r: Cevap, yer: RegExp): void => { assert.equal(r.statusCode, 403, r.body); assert.match(r.body, yer); assert.doesNotMatch(r.body, /\d+[.,]\d{2}|₺/, 'ret metni tutar yazmaz'); };
  const siparisVer = async (a: Alim, miktar: string, fiyat: string, gerekce = 'Deneme') => istek(c.sa, 'POST', `/satin-alma-talepleri/${a.t.id}/siparis-ver`, {
    siparisler: [{ teklifId: a.teklif, yeniFirma: null, siparisNo: '', siparisTarihi: bugun, beklenenTeslim: bugun, vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '', tedarikciGerekcesi: 'Deneme' }],
    paylar: [{ kalemId: a.kalem, teklifId: a.teklif, miktar, birimFiyat: fiyat, beklenenTeslim: bugun, notlar: '' }], gerekce, surum: (await oku(a.t.id)).surum,
  });
  const siparisDegistir = async (a: Alim, birimFiyat: string) => {
    const t = await oku(a.t.id), sip = t.karar!.siparisler[0]!;
    return istek(c.sa, 'POST', `/satin-alma-talepleri/${a.t.id}/siparis-degistir`, {
      teklifId: a.teklif, satirlar: [{ kalemId: a.kalem, miktar: '1', birim: 'adet', birimFiyat, beklenenTeslim: bugun, notlar: '', iptal: false }],
      baslik: { vadeGun: 30, kdvOrani: sip.kdvOrani ?? null, teslimYeri: '', tedarikciNotu: '', icNot: '' }, gerekce: 'Deneme', teyitKisi: '', teyitTarihi: null, surum: t.surum,
    });
  };
  const iptaliGeriAl = async (cerez: string, a: Alim) => istek(cerez, 'POST', `/satin-alma-talepleri/${a.t.id}/iptali-geri-al`, { gerekce: 'Deneme', surum: (await oku(a.t.id)).surum });
  const iptalEt = async (a: Alim) => tamam(await kaydet(c.sa, { ...govde(await oku(a.t.id)), durum: 'iptal', iptalNedeni: 'Deneme' }));
  const vekaletVer = (veren: number, vekil: number) => s("INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id) VALUES ($1, $2, 'satin-alma.onayla', '2020-01-01', '2099-12-31', $1)", [veren, vekil]);
  const vekaletleriBitir = () => s("UPDATE kisi_vekaleti SET iptal_zamani = now(), iptal_eden_kisi_id = veren_kisi_id, surum = surum + 1 WHERE iptal_zamani IS NULL");
  const dayanakVereni = async (a: Alim) => (await ortam!.sahip.sorgu<{ veren: number | null }>('SELECT v.veren_kisi_id AS veren FROM satin_alma_onay_butcesi b LEFT JOIN kisi_vekaleti v ON v.id = b.vekalet_id WHERE b.talep_id = $1 ORDER BY b.id', [a.t.id])).at(-1)!.veren;
  const kalan = async (birim = 'Deneme Üretim') => {
    const a = await bekleyen(birim, '0.01');
    const x = tamam<OnayButcesiCevabi>(await istek(c.gm, 'GET', '/satin-alma-onay-butcesi')).talepler.find((y) => y.talepId === a.t.id)!.satirlar[0]!.kalan;
    await s("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE id = $1", [a.t.id]);
    return x;
  };
  const oneriKarari = async (cerez: string, a: Alim) => istek(cerez, 'POST', `/satin-alma-talepleri/${a.t.id}/siparis-onerisi-karari`, { sonuc: 'onay', notlar: '', surum: (await oku(a.t.id)).surum });
  const dayanak = (a: Alim) => ortam!.sahip.sorgu<{ islem: string; durum: string; butce: string | null; kalan: string | null; artis: string | null }>(
    'SELECT islem, durum, butce::text AS butce, kalan::text AS kalan, artis::text AS artis FROM satin_alma_onay_butcesi WHERE talep_id = $1 ORDER BY id', [a.t.id]);
  const uretim = (): number => birimler['Deneme Üretim']!;

  // Kapanan onay görevinin vekaleten kişisi; onaylayanların hepsinde aynı olmalı.
  const gorevVereni = async (a: Alim, ek: 'siparis' | 'siparis-degisikligi') => (await ortam!.sahip.sorgu<{ veren: number | null }>(
    "SELECT DISTINCT karar_vekaleten_kisi_id AS veren FROM bildirim_kaydi WHERE tur = 'satin-alma.talep-onay-bekliyor' AND right(tekil_anahtar, length($1)) = $1 AND karar_sonucu = 'onaylandi'", [`${a.t.id}:${ek}`])).map((x) => x.veren);
  afterEach(async () => { await alimlariKapat(); await vekaletleriBitir(); });

  test('onaylı yıl bütçesi yokken onay değişmez, dayanak yazılmaz', async () => {
    const a = await bekleyen('Deneme Üretim', '500');
    tamam(await karar(c.mudur, a));
    assert.deepEqual(await dayanak(a), []);
  });

  test('kalan kadar alımı müdür onaylar, bir kuruş fazlasını yalnız Genel Müdür; ret serbesttir', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const fazla = await bekleyen('Deneme Üretim', '100.01');
    asar(await karar(c.mudur, fazla), /Bütçe aşımı: Deneme Üretim, Üretim maliyeti/);
    assert.deepEqual(await dayanak(fazla), [], 'reddedilen onay iz bırakmaz');
    tamam(await karar(c.mudur, fazla, 'ret'));
    const tam = await bekleyen('Deneme Üretim', '100');
    tamam(await karar(c.mudur, tam));
    assert.deepEqual(await dayanak(tam), [{ islem: 'onay', durum: 'sigiyor', butce: '100.00', kalan: '100.00', artis: '100.00' }]);
    const sonraki = await bekleyen('Deneme Üretim', '1');
    asar(await karar(c.mudur, sonraki), /Bütçe aşımı/);
    tamam(await karar(c.gm, sonraki));
    assert.deepEqual(await dayanak(sonraki), [{ islem: 'onay', durum: 'asiyor', butce: '100.00', kalan: '0.00', artis: '1.00' }]);
  });

  test('5124: talep onayı kaldırılınca tutar bütçeye döner; yeniden fiyat onayı eski onayı saymadan bütün tutarla denetlenir', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const komut = async (cerez: string, id: string, yol: string, ek: object = {}) => tamam<Talep>(await istek(cerez, 'POST', `/satin-alma-talepleri/${id}/${yol}`, { ...ek, surum: (await oku(id)).surum }));
    const ayar = (deger: string) => s("UPDATE ayar SET deger = $1::jsonb WHERE anahtar = 'satin-alma.talep-onayi'", [deger]);
    // Kalanı ölçen yardımcı talebi doğrudan satın almaya düşürür.
    const kalanBu = async () => { await ayar('false'); const x = await kalan(); await ayar('true'); return x; };
    await ayar('true');
    try {
      const g = {
        id: randomUUID(), baslik: 'ORN bütçe talebi', birim: 'Deneme Üretim', kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak',
        iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '1')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
        hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
      } as unknown as TalepGovdesi;
      const { id } = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
      const onay = { sonuc: 'onay', notlar: '' };
      await komut(c.mudur, id, 'talep-onayi', onay);
      const a = await kararaGotur(await oku(id), () => '60');
      tamam(await karar(c.mudur, a));
      assert.equal(await kalanBu(), '40.00');
      await komut(c.sa, id, 'onayi-kaldir', { gerekce: 'ORN miktar yanlış' });
      assert.equal(await kalanBu(), '100.00');
      await komut(c.sa, id, 'onaya-gonder');
      await komut(c.mudur, id, 'talep-onayi', onay);
      assert.equal(await kalanBu(), '100.00', 'talep onayı bütçeden tutar almaz');
      const t = await oku(id);
      tamam(await kaydet(c.sa, { ...govde(t), durum: 'onayda', teklifler: t.teklifler.map((q) => ({ ...q, fiyatlar: q.fiyatlar.map((f) => ({ ...f, birimFiyat: '120' })) })) }));
      asar(await karar(c.mudur, a), /Bütçe aşımı/);
      tamam(await karar(c.gm, a));
      assert.deepEqual((await dayanak(a)).at(-1), { islem: 'onay', durum: 'asiyor', butce: '100.00', kalan: '100.00', artis: '120.00' });
    } finally { await ayar('false'); }
  });

  test('onaylanmış alım siparişi açılınca iki kez düşmez; iptali kalanı geri verir, geri alınması yeniden denetlenir', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const a = await bekleyen('Deneme Üretim', '60');
    tamam(await karar(c.mudur, a));
    tamam(await siparisVer(a, '1', '60'));
    const b = await bekleyen('Deneme Üretim', '40');
    tamam(await karar(c.mudur, b));
    assert.equal((await dayanak(b))[0]!.kalan, '40.00');
    await iptalEt(a);
    const d = await bekleyen('Deneme Üretim', '50');
    tamam(await karar(c.mudur, d));
    asar(await iptaliGeriAl(c.sa, a), /Bütçe aşımı/);
    tamam(await iptaliGeriAl(c.yonetici, a));
    assert.deepEqual((await dayanak(a)).at(-1), { islem: 'iptal_donusu', durum: 'asiyor', butce: '100.00', kalan: '10.00', artis: '60.00' });
  });

  test('bütçesi olmayan birim yalnız uyarır; birimin boş kalemi ve birimi yazılmamış alım Genel Müdür ister', async () => {
    await butce([[uretim(), 'egitim', 1000]]);
    const bos = await bekleyen('Deneme Boş', '10');
    tamam(await karar(c.mudur, bos));
    assert.deepEqual(await dayanak(bos), [{ islem: 'onay', durum: 'butcesiz', butce: null, kalan: null, artis: '10.00' }]);
    asar(await karar(c.mudur, await bekleyen('Deneme Üretim', '10')), /Deneme Üretim, Üretim maliyeti/);
    asar(await karar(c.mudur, await bekleyen(null, '10')), /Şirket geneli, Üretim maliyeti/);
    await butce([[null, URETIM, 10]]);
    tamam(await karar(c.mudur, await bekleyen(null, '10')));
  });

  test('teslimi gelecek yıla kalan alım o yılın bütçesinden düşer; o yılın bütçesi yoksa bu yılınkinden', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const a = await bekleyen('Deneme Üretim', '70', { terminGun: gelecekYilaGun });
    tamam(await karar(c.mudur, a));
    asar(await karar(c.mudur, await bekleyen('Deneme Üretim', '40')), new RegExp(`\\(${yil}\\)`));
    await butce([[uretim(), URETIM, 80]], yil + 1);
    tamam(await karar(c.mudur, await bekleyen('Deneme Üretim', '40')));
    asar(await karar(c.mudur, await bekleyen('Deneme Üretim', '11', { terminGun: gelecekYilaGun })), new RegExp(`\\(${yil + 1}\\)`));
    await butceyiKaldir();
  });

  test('sipariş ve sipariş değişikliği yalnız artışla denetlenir; bütçeyi aşan onaya düşer, Genel Müdür onaylar', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const a = await bekleyen('Deneme Üretim', '100');
    tamam(await karar(c.mudur, a));
    tamam(await siparisVer(a, '1', '100'));
    assert.equal((await oku(a.t.id)).durum, 'siparis_verildi');
    assert.equal((await dayanak(a)).length, 1, 'artışı olmayan sipariş yeni dayanak yazmaz');
    const degistir = (birimFiyat: string) => siparisDegistir(a, birimFiyat);
    tamam(await degistir('90'));
    await butce([[uretim(), URETIM, 50]]);
    tamam(await degistir('80'));
    assert.equal((await oku(a.t.id)).siparisOnerisi ?? null, null, 'bütçe aşılmış olsa da azaltan değişiklik serbest');
    tamam(await degistir('85'));
    assert.match((await oku(a.t.id)).siparisOnerisi!.butceAsimi!, /^Bütçe aşımı: Deneme Üretim, Üretim maliyeti/);
    asar(await oneriKarari(c.mudur, a), /Bütçe aşımı/);
    tamam(await oneriKarari(c.gm, a));
    assert.deepEqual((await dayanak(a)).at(-1), { islem: 'degisiklik', durum: 'asiyor', butce: '50.00', kalan: '-30.00', artis: '5.00' });
  });

  test('onaylanandan pahalıya verilen sipariş bütçeyi aşarsa sipariş açılmaz, öneri olur', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const a = await bekleyen('Deneme Üretim', '100');
    tamam(await karar(c.mudur, a));
    const gerekcesiz = await siparisVer(a, '1', '100.50', '');
    assert.deepEqual([gerekcesiz.statusCode, (gerekcesiz.json() as { alan?: string }).alan], [400, 'gerekce'], gerekcesiz.body);
    tamam(await siparisVer(a, '1', '100.50'));
    assert.equal((await oku(a.t.id)).karar!.siparisler.length, 0);
    assert.match((await oku(a.t.id)).siparisOnerisi!.butceAsimi!, /^Bütçe aşımı: Deneme Üretim, Üretim maliyeti/);
    asar(await oneriKarari(c.mudur, a), /Bütçe aşımı/);
    tamam(await oneriKarari(c.gm, a));
    assert.deepEqual((await dayanak(a)).at(-1), { islem: 'siparis', durum: 'asiyor', butce: '100.00', kalan: '0.00', artis: '0.50' });
  });

  test('onaylı alımın birimi değişince yeni birimde artış sayılır', async () => {
    await butce([[uretim(), URETIM, 100], [birimler['Deneme Depo']!, URETIM, 20]]);
    const a = await bekleyen('Deneme Üretim', '30');
    tamam(await karar(c.mudur, a));
    asar(await kaydet(c.sa, { ...govde(await oku(a.t.id)), birim: 'Deneme Depo' }), /Deneme Depo/);
    tamam(await kaydet(c.yonetici, { ...govde(await oku(a.t.id)), birim: 'Deneme Depo' }));
    assert.deepEqual((await dayanak(a)).map((x) => [x.islem, x.durum, x.kalan]), [['onay', 'sigiyor', '100.00'], ['kayit', 'asiyor', '20.00']]);
  });

  test('kuru bilinmeyen eski teklif hiç onaylanmaz: tutarı hesaplanamayan alım bütçeyi geçmez', async () => {
    await butce([[uretim(), URETIM, 1_000_000]]);
    const a = await bekleyen('Deneme Üretim', '10', { pb: 'USD' });
    await s('ALTER TABLE satin_alma_teklif DROP CONSTRAINT satin_alma_teklif_doviz_kuru');
    await s('UPDATE satin_alma_teklif SET kur = NULL WHERE id = $1', [a.teklif]);
    for (const cerez of [c.mudur, c.gm]) assert.equal((await karar(cerez, a)).statusCode, 400);
    assert.deepEqual(await dayanak(a), []);
  });

  test('aynı anda iki onaydan yalnız sığan geçer; dayanak değiştirilemez ve silinemez', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const [a, b] = [await bekleyen('Deneme Üretim', '60'), await bekleyen('Deneme Üretim', '60')];
    const sonuclar = await Promise.all([karar(c.mudur, a), karar(c.mudur, b)]);
    assert.deepEqual(sonuclar.map((r) => r.statusCode).sort(), [200, 403]);
    for (const sql of ["UPDATE satin_alma_onay_butcesi SET kalan = 1", 'DELETE FROM satin_alma_onay_butcesi', 'TRUNCATE satin_alma_onay_butcesi']) await assert.rejects(s(sql));
  });

  test('onay ekranı kararla aynı sayıları okur; aşımı onaylayıp onaylayamadığını söyler; fiyat görmeyen okuyamaz', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const onayli = await bekleyen('Deneme Üretim', '30'), a = await bekleyen('Deneme Üretim', '70'), b = await bekleyen('Deneme Üretim', '70.01'), d = await bekleyen('Deneme Boş', '5');
    tamam(await karar(c.mudur, onayli));
    const ekran = async (cerez: string) => tamam<OnayButcesiCevabi>(await istek(cerez, 'GET', '/satin-alma-onay-butcesi'));
    const m = await ekran(c.mudur), satirlar = (x: Alim) => m.talepler.find((t) => t.talepId === x.t.id)?.satirlar.map((r) => [r.birim, r.kalem, r.yil, r.durum, r.butce, r.kalan, r.buAlim]);
    assert.equal(m.talepler.length, 3, 'onaylanmış karar listede yok');
    assert.deepEqual(satirlar(a), [['Deneme Üretim', 'Üretim maliyeti', yil, 'sigiyor', '100.00', '70.00', '70.00']]);
    assert.deepEqual(satirlar(b), [['Deneme Üretim', 'Üretim maliyeti', yil, 'asiyor', '100.00', '70.00', '70.01']]);
    assert.deepEqual(satirlar(d), [['Deneme Boş', 'Üretim maliyeti', yil, 'butcesiz', null, null, '5.00']]);
    assert.deepEqual([m.asimiOnaylar, (await ekran(c.gm)).asimiOnaylar], [false, true]);
    assert.equal((await istek(c.talep, 'GET', '/satin-alma-onay-butcesi')).statusCode, 403);
    tamam(await karar(c.gm, b));
    assert.deepEqual((await dayanak(b)).map((x) => [x.durum, x.butce, x.kalan, x.artis]), [['asiyor', '100.00', '70.00', '70.01']]);
  });

  test('vekaletle onayda vekaleti verenin yetkisine bakılır', async () => {
    await butce([[uretim(), URETIM, 10]]);
    const a = await bekleyen('Deneme Üretim', '20');
    await vekaletVer(kisi.mudur!, kisi.vekil!);
    const asimiOnaylar = async () => tamam<OnayButcesiCevabi>(await istek(c.mudur, 'GET', '/satin-alma-onay-butcesi')).asimiOnaylar;
    asar(await karar(c.vekil, a), /Bütçe aşımı/);
    assert.equal(await asimiOnaylar(), false);
    await vekaletVer(kisi.genelmudur!, kisi.mudur!);
    assert.equal(await asimiOnaylar(), true, 'Genel Müdür\'ün vekili aşımı onaylar');
    await vekaletVer(kisi.genelmudur!, kisi.vekil!);
    tamam(await karar(c.vekil, a));
    assert.equal(await dayanakVereni(a), kisi.genelmudur);
    // Kendi onay yetkisi olan müdür, aşımı Genel Müdür'ün vekili olarak onaylar; sığan alımı kendi adına.
    const b = await bekleyen('Deneme Üretim', '20');
    tamam(await karar(c.mudur, b));
    assert.equal(await dayanakVereni(b), kisi.genelmudur);
    const kucuk = await bekleyen('Deneme Boş', '5');
    tamam(await karar(c.mudur, kucuk));
    assert.equal(await dayanakVereni(kucuk), null);
  });

  test('yarış: onay ile sipariş değişikliği ve onay ile iptali geri alma aynı anda kalanı aşamaz, kilitlenmez', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const a = await bekleyen('Deneme Üretim', '60'), b = await bekleyen('Deneme Üretim', '40');
    tamam(await karar(c.mudur, a));
    tamam(await siparisVer(a, '1', '60'));
    const [onay, degisiklik] = await Promise.all([karar(c.mudur, b), siparisDegistir(a, '61')]);
    tamam(degisiklik);
    const oneriOldu = ((await oku(a.t.id)).siparisOnerisi ?? null) !== null;
    assert.equal(onay.statusCode, oneriOldu ? 200 : 403, onay.body);
    await alimlariKapat();

    const [iptal, yeni] = [await bekleyen('Deneme Üretim', '60'), await bekleyen('Deneme Üretim', '60')];
    tamam(await karar(c.mudur, iptal));
    await iptalEt(iptal);
    const ikisi = await Promise.all([iptaliGeriAl(c.sa, iptal), karar(c.mudur, yeni)]);
    assert.deepEqual(ikisi.map((r) => r.statusCode).sort(), [200, 403]);
  });

  test('yarış: biri bu yıla biri gelecek yıla düşen onaylar iki yılı da kilitler, kilitlenme olmaz', async () => {
    await butce([[uretim(), URETIM, 100]]);
    await butce([[uretim(), URETIM, 100]], yil + 1);
    const alimlar = [await bekleyen('Deneme Üretim', '60'), await bekleyen('Deneme Üretim', '60', { terminGun: gelecekYilaGun }), await bekleyen('Deneme Üretim', '40', { terminGun: gelecekYilaGun }), await bekleyen('Deneme Üretim', '40')];
    for (const r of await Promise.all(alimlar.map((a) => karar(c.mudur, a)))) tamam(r);
    await butceyiKaldir();
  });

  test('çift basılan onay tek onay ve tek dayanak bırakır', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const a = await bekleyen('Deneme Üretim', '70'), kimlik = randomUUID(), surum = (await oku(a.t.id)).surum;
    const bas = () => istek(c.mudur, 'POST', `/satin-alma-talepleri/${a.t.id}/karar-onayi`, { sonuc: 'onay', notlar: '', surum }, kimlik);
    const kodlar = (await Promise.all([bas(), bas()])).map((r) => r.statusCode);
    assert.equal(kodlar.filter((k) => k === 200).length, 1, String(kodlar));
    assert.equal((await dayanak(a)).length, 1);
    assert.equal((await oku(a.t.id)).onaylar.length, 1);
  });

  test('yeniden onayda talep kendi tutarını iki kez saymaz', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const a = await bekleyen('Deneme Üretim', '100');
    tamam(await karar(c.mudur, a));
    const geriye = tamam<Talep>(await kaydet(c.sa, { ...govde(await oku(a.t.id)), durum: 'degerlendirme' }));
    tamam(await kaydet(c.sa, { ...govde(geriye), durum: 'onayda' }));
    tamam(await karar(c.mudur, a));
    assert.deepEqual((await dayanak(a)).at(-1), { islem: 'onay', durum: 'sigiyor', butce: '100.00', kalan: '100.00', artis: '100.00' });
  });

  test('birleşik talebin kalemleri kendi birimleriyle denetlenir; biri aşarsa bütünü Genel Müdür ister', async () => {
    await butce([[uretim(), URETIM, 100], [birimler['Deneme Depo']!, URETIM, 20]]);
    const ac = async (birim: string) => tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', {
      id: randomUUID(), baslik: 'ORN birleşen', birim, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak', iptalNedeni: '', agirliklar: null,
      kalemler: [kalem(`ORN ${birim}`, '1')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [],
    }));
    const [x, y] = [await ac('Deneme Üretim'), await ac('Deneme Depo')];
    const t = tamam<Talep>(await istek(c.sa, 'POST', '/satin-alma-talepleri/birlestir', { id: randomUUID(), talepIdleri: [x.id, y.id] }));
    assert.equal(t.kalemler.length, 2);
    const a = await kararaGotur(t, (ad) => ad.includes('Üretim') ? '90' : '21');
    asar(await karar(c.mudur, a), /Bütçe aşımı: Deneme Depo, Üretim maliyeti/);
    tamam(await karar(c.gm, a));
    assert.deepEqual((await dayanak(a)).map((d) => [d.durum, d.kalan, d.artis]).sort(), [['asiyor', '20.00', '21.00'], ['sigiyor', '100.00', '90.00']]);
  });

  test('kalanı kapatılan siparişin gelmeyen kısmı kalana döner', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const a = await bekleyen('Deneme Üretim', '10', { miktar: '10' });
    tamam(await karar(c.mudur, a));
    tamam(await siparisVer(a, '10', '10'));
    asar(await karar(c.mudur, await bekleyen('Deneme Üretim', '60')), /Bütçe aşımı/);
    await s("INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, zaman, kisi_id) SELECT id, 1, 4, now(), $2 FROM satin_alma_siparis_satiri WHERE talep_id = $1", [a.t.id, yoneticiId]);
    await s("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now(), logo_kayit_no = 'ORN-1' WHERE talep_id = $1", [a.t.id]);
    tamam(await istek(c.sa, 'POST', `/satin-alma-talepleri/${a.t.id}/siparis-kapat`, { teklifId: a.teklif, gerekce: 'Deneme', surum: (await oku(a.t.id)).surum }));
    const b = await bekleyen('Deneme Üretim', '60');
    tamam(await karar(c.mudur, b));
    assert.equal((await dayanak(b))[0]!.kalan, '60.00');
  });

  test('Genel Müdür kendi açtığı aşan alımı dört göz açıkken onaylayamaz, kapalıyken onaylar', async () => {
    await butce([[uretim(), URETIM, 10]]);
    const a = await bekleyen('Deneme Üretim', '20', { acan: c.gm });
    const dortGoz = (acik: boolean) => s(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.dort-goz', $1, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger`, [String(acik), yoneticiId]);
    await dortGoz(true);
    assert.equal((await karar(c.gm, a)).statusCode, 403);
    await dortGoz(false);
    tamam(await karar(c.gm, a));
    assert.deepEqual((await dayanak(a)).map((d) => d.durum), ['asiyor']);
  });

  test('kategori eşlemesi kaldırılınca aşım kaybolmaz: kalemi seçilmemiş alım birimin toplamıyla kıyaslanır; değişiklik denetim kaydında durur', async () => {
    const esle = async (kalem_: string | null) => {
      const a = tamam<AcilisCevabi>(await istek(c.sa, 'GET', '/satin-alma-acilis')).ayarlar;
      tamam(await istek(c.yonetici, 'POST', '/satin-alma-ayarlari/kaydet', {
        agirliklar: a.agirliklar, gecerlilikGun: a.gecerlilikGun, enAzTeklif: a.enAzTeklif, fiyatUyariYuzdesi: a.fiyatUyariYuzdesi, kurlar: a.kurlar.map((k) => ({ paraBirimi: k.paraBirimi })),
        kategoriler: a.kategoriler, birimler: a.birimler, onayLimitleri: [], talepKategorileri: ['Kalite'], kategoriKalemleri: [{ ad: 'Kalite', kalem: kalem_ }], surum: a.surum,
      }));
    };
    await butce([[uretim(), URETIM, 50], [uretim(), 'egitim', 10]]);
    // Stok kartı olmayan kalemin bütçe kalemi kategoriden gelir.
    const genel = async (tutar: string): Promise<Alim> => {
      const a = await bekleyen('Deneme Üretim', tutar, { kategori: 'Kalite' });
      await s('UPDATE satin_alma_talep_kalemi SET katalog_id = NULL WHERE talep_id = $1', [a.t.id]);
      return a;
    };
    await esle('egitim');
    asar(await karar(c.mudur, await genel('11')), /Deneme Üretim, Eğitim/);
    await esle(null);
    tamam(await karar(c.mudur, await genel('11')));
    asar(await karar(c.mudur, await genel('50')), /Deneme Üretim/);
    await alimlariKapat();
    // Kalemi seçilmemiş alım birimin bütçesini doldurunca kalemi belli alıma yer kalmaz.
    tamam(await karar(c.mudur, await genel('60')));
    asar(await karar(c.mudur, await bekleyen('Deneme Üretim', '50')), /Deneme Üretim, Üretim maliyeti/);
    const iz = await ortam!.sahip.sorgu<{ kalem: string | null }>("SELECT govde->'kategoriKalemleri'->0->>'kalem' AS kalem FROM denetim_kaydi WHERE yol = '/satin-alma-ayarlari/kaydet' ORDER BY id");
    assert.deepEqual(iz.map((x) => x.kalem), ['egitim', null]);
  });

  test('aşan sipariş ve değişiklik önerisini müdürün vekili onaylayamaz, Genel Müdür\'ün vekili (müdür de olsa) onaylar', async () => {
    await butce([[uretim(), URETIM, 100]]);
    for (const vekil of ['vekil', 'mudur'] as const) {
      const a = await bekleyen('Deneme Üretim', '100');
      tamam(await karar(c.gm, a));
      if (vekil === 'vekil') await vekaletVer(kisi.mudur!, kisi.vekil!);
      tamam(await siparisVer(a, '1', '101'));
      asar(await oneriKarari(c[vekil], a), /Bütçe aşımı/);
      await vekaletVer(kisi.genelmudur!, kisi[vekil]!);
      tamam(await oneriKarari(c[vekil], a));
      assert.equal(await dayanakVereni(a), kisi.genelmudur);
      assert.deepEqual(await gorevVereni(a, 'siparis'), [kisi.genelmudur]);
      await vekaletleriBitir();
      if (vekil === 'vekil') await vekaletVer(kisi.mudur!, kisi.vekil!);
      tamam(await siparisDegistir(a, '102'));
      asar(await oneriKarari(c[vekil], a), /Bütçe aşımı/);
      await vekaletVer(kisi.genelmudur!, kisi[vekil]!);
      tamam(await oneriKarari(c[vekil], a));
      assert.equal(await dayanakVereni(a), kisi.genelmudur);
      assert.equal((await dayanak(a)).at(-1)!.islem, 'degisiklik');
      assert.deepEqual(await gorevVereni(a, 'siparis-degisikligi'), [kisi.genelmudur]);
      await vekaletleriBitir();
      await alimlariKapat();
    }
  });

  test('5259: dolu bütçede masraf kutular arasında kuruşuna aynı tutarla taşınır; toplam bir kuruş artarsa reddedilir', async () => {
    const tasi = async (a: Alim, digerMasraf: string, baskaMasraf: string) => {
      const t = await oku(a.t.id);
      return kaydet(c.sa, { ...govde(t), teklifler: t.teklifler.map((q) => ({ ...q, digerMasraf, baskaMasraf })) });
    };
    // Üç eş satır: 100 TL masraf 33,33 + 33,33 + 33,33 diye bölünür.
    for (const [d, b, yeniler] of [['100', undefined, [['0', '100'], ['50', '50'], ['100', '0']]], ['0', '100', [['33.35', '66.65'], ['100', '0']]]] as const) {
      await butce([[uretim(), URETIM, 1000]]);
      const g = { ...govde((await bekleyen('Deneme Üretim', '1')).t), id: randomUUID(), durum: 'taslak', kalemler: ['1', '2', '3'].map((n) => kalem(`ORN-MIL-${n}`, '1')), teklifler: [], karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }] };
      const a = await kararaGotur(tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g)), () => '1', { teklif: { digerMasraf: d, baskaMasraf: b } });
      tamam(await karar(c.gm, a));
      await butce([[uretim(), URETIM, 5]]);
      for (const [x, y] of yeniler) assert.deepEqual([x, y, (await tasi(a, x, y)).statusCode], [x, y, 200]);
      assert.equal((await tasi(a, '100.01', '0')).statusCode, 422);
      await alimlariKapat();
    }
  });

  test('döviz kurla, masraf payı ve iskonto tutara girer; siparişi açılınca kalan değişmez', async () => {
    const satirlar: [string, string, { pb?: string; teklif?: object }, number][] = [
      ['döviz', '10', { pb: 'USD' }, 400],
      ['nakliye', '90', { teklif: { nakliye: '10', nakliyeDahil: false } }, 100],
      ['iskonto ve nakliye', '100', { teklif: { iskontoYuzdesi: '10', nakliye: '10', nakliyeDahil: false } }, 100],
      ['iki masraf', '120', { teklif: { digerMasraf: '50', baskaMasraf: '120' } }, 290],
      ['kime ödendiği bilinmeyen masraf', '120', { teklif: { digerMasraf: '170' } }, 290],
    ];
    for (const [ad, fiyat, ek, tutar] of satirlar) {
      await butce([[uretim(), URETIM, tutar - 0.01]]);
      const a = await bekleyen('Deneme Üretim', fiyat, ek);
      asar(await karar(c.mudur, a), /Bütçe aşımı/);
      await butce([[uretim(), URETIM, tutar + 5]]);
      tamam(await karar(c.mudur, a));
      assert.deepEqual([ad, (await dayanak(a))[0]!.artis, await kalan()], [ad, tutar.toFixed(2), '5.00']);
      tamam(await siparisVer(a, '1', fiyat));
      assert.deepEqual([ad, (await oku(a.t.id)).durum, await kalan()], [ad, 'siparis_verildi', '5.00']);
      await alimlariKapat();
    }
  });

  test('bölünmüş kararda iki siparişin tutarı ve masrafı toplanır', async () => {
    await butce([[uretim(), URETIM, 99.99]]);
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', {
      id: randomUUID(), baslik: 'ORN bölünen', birim: 'Deneme Üretim', kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak', iptalNedeni: '', agirliklar: null,
      kalemler: [kalem('ORN 1', '1'), kalem('ORN 2', '1')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [],
    }));
    const a = await kararaGotur(t, (ad) => (ad === 'ORN 1' ? '30' : '50'), { bolunmus: true, teklif: { nakliye: '10', nakliyeDahil: false } });
    asar(await karar(c.mudur, a), /Bütçe aşımı/);
    await butce([[uretim(), URETIM, 100]]);
    tamam(await karar(c.mudur, a));
    assert.deepEqual((await dayanak(a)).map((d) => [d.durum, d.kalan, d.artis]), [['sigiyor', '100.00', '100.00']]);
  });

  // Faturaları iptal etmez, kalan onlarla birlikte sayılır: bu dosyanın son testi.
  test('siparişin faturası kalandan iki kez düşmez, siparişsiz fatura düşer, iadesi geri verir; faturasız kalan eski teslim de düşer', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const belge = async (tutar: number, ek: { a?: Alim; iade?: number } = {}): Promise<number> => (await ortam!.sahip.tek<{ id: number }>(
      `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, satin_alma_talep_id, satin_alma_teklif_id, olusturan_id, butce_birim_no, butce_kalemi, iade_belge_id)
       VALUES ($1, $2, $3, $4, $5, $5, 'TRY', 1, $6, 20, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [ek.iade ? 'gelir' : 'gider', ek.iade ? 'iade' : 'fatura', ek.iade ? 'alis_iadesi' : 'mal_alimi', firmaA, bugun, tutar, ek.a?.t.id ?? null, ek.a?.teklif ?? null, yoneticiId,
        ek.a || ek.iade ? null : uretim(), ek.a || ek.iade ? null : URETIM, ek.iade ?? null]))!.id;
    const a = await bekleyen('Deneme Üretim', '60');
    tamam(await karar(c.mudur, a));
    tamam(await siparisVer(a, '1', '60'));
    await s("INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, zaman, kisi_id) SELECT id, 1, 1, now() - interval '100 days', $2 FROM satin_alma_siparis_satiri WHERE talep_id = $1", [a.t.id, yoneticiId]);
    assert.equal(await kalan(), '40.00', '90 günü geçen faturasız teslim de harcamadır');
    await belge(60, { a });
    assert.equal(await kalan(), '40.00');
    const siparissiz = await belge(30);
    assert.equal(await kalan(), '10.00');
    asar(await karar(c.mudur, await bekleyen('Deneme Üretim', '10.01')), /Bütçe aşımı/);
    await belge(20, { iade: siparissiz });
    assert.equal(await kalan(), '30.00');
  });
});
