import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { MalzemeSecenekleriCevabi, OnayButcesiCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { talepOku } from './servis.ts';

const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;

// 4947 dilim 6 (Soru 2 a): bütçeyi aşan alımı yalnız Genel Müdür onaylar. Adlar ve tutarlar uydurmadır; yıl ve termin veritabanının gününden.
describe('4947 bütçeyi aşan alım (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0, yil = 0, gelecekYilaGun = 0, bugun = '';
  const c = { yonetici: '', sa: '', mudur: '', talep: '', muhasebe: '', gm: '', vekil: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0, KATALOG = '', MALZEME = 0;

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
  const s = (metin: string, p: unknown[] = []) => ortam!.sahip.sorgu(metin, p);
  const birimler: Record<string, number> = {};
  const URETIM = 'uretim_maliyeti';

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_butce_dagilimi');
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
      `INSERT INTO finans_yil_butcesi (yil, surum_no, hazirlayan_id) VALUES ($1, (SELECT coalesce(max(surum_no), 0) + 1 FROM finans_yil_butcesi WHERE yil = $1), $2) RETURNING id, surum_no AS no`, [y, kisi.muhasebe!]))!;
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
  async function bekleyen(birim: string | null, tutar: string, ek: { terminGun?: number; pb?: string; kategori?: string; miktar?: string } = {}): Promise<Alim> {
    const g = {
      id: randomUUID(), baslik: 'ORN bütçe talebi', birim, kategori: ek.kategori ?? null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', ek.miktar ?? '1')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g)), k1 = t.kalemler[0]!.id;
    const q = {
      id: randomUUID(), firmaId: firmaA, tedarikciAdi: 'ORN Tedarik A', teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: ek.pb ?? 'TRY', kur: ek.pb ? '40' : null, iskontoYuzdesi: '0',
      nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: ek.terminGun ?? 0, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
      notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: k1, birimFiyat: tutar }],
    };
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: [q] }));
    const onayda = tamam<Talep>(await kaydet(c.sa, {
      ...govde(deg), durum: 'onayda', karar: { mod: 'tek', teklifId: q.id, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    }));
    return { t: onayda, kalem: k1, teklif: q.id };
  }
  const oku = async (id: string): Promise<Talep> => (await vt().tx((db) => talepOku(db, id)))!;
  const karar = async (cerez: string, a: Alim, sonuc: 'onay' | 'ret' = 'onay') => istek(cerez, 'POST', `/satin-alma-talepleri/${a.t.id}/karar-onayi`, { sonuc, notlar: sonuc === 'ret' ? 'Deneme' : '', surum: (await oku(a.t.id)).surum });
  const asar = (r: Cevap, yer: RegExp): void => { assert.equal(r.statusCode, 403, r.body); assert.match(r.body, yer); assert.doesNotMatch(r.body, /\d+[.,]\d{2}|₺/, 'ret metni tutar yazmaz'); };
  const siparisVer = async (a: Alim, miktar: string, fiyat: string) => istek(c.sa, 'POST', `/satin-alma-talepleri/${a.t.id}/siparis-ver`, {
    siparisler: [{ teklifId: a.teklif, yeniFirma: null, siparisNo: '', siparisTarihi: bugun, beklenenTeslim: bugun, vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '', tedarikciGerekcesi: 'Deneme' }],
    paylar: [{ kalemId: a.kalem, teklifId: a.teklif, miktar, birimFiyat: fiyat, beklenenTeslim: bugun, notlar: '' }], gerekce: 'Deneme', surum: (await oku(a.t.id)).surum,
  });
  const oneriKarari = async (cerez: string, a: Alim) => istek(cerez, 'POST', `/satin-alma-talepleri/${a.t.id}/siparis-onerisi-karari`, { sonuc: 'onay', notlar: '', surum: (await oku(a.t.id)).surum });
  const dayanak = (a: Alim) => ortam!.sahip.sorgu<{ islem: string; durum: string; butce: string | null; kalan: string | null; artis: string | null }>(
    'SELECT islem, durum, butce::text AS butce, kalan::text AS kalan, artis::text AS artis FROM satin_alma_onay_butcesi WHERE talep_id = $1 ORDER BY id', [a.t.id]);
  const uretim = (): number => birimler['Deneme Üretim']!;

  afterEach(alimlariKapat);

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

  test('onaylanmış alım siparişi açılınca iki kez düşmez; iptali kalanı geri verir, geri alınması yeniden denetlenir', async () => {
    await butce([[uretim(), URETIM, 100]]);
    const a = await bekleyen('Deneme Üretim', '60');
    tamam(await karar(c.mudur, a));
    tamam(await siparisVer(a, '1', '60'));
    const b = await bekleyen('Deneme Üretim', '40');
    tamam(await karar(c.mudur, b));
    assert.equal((await dayanak(b))[0]!.kalan, '40.00');
    const x = await oku(a.t.id);
    tamam(await kaydet(c.sa, { ...govde(x), durum: 'iptal', iptalNedeni: 'Deneme' }));
    const d = await bekleyen('Deneme Üretim', '50');
    tamam(await karar(c.mudur, d));
    const geri = async (cerez: string) => istek(cerez, 'POST', `/satin-alma-talepleri/${a.t.id}/iptali-geri-al`, { gerekce: 'Deneme', surum: (await oku(a.t.id)).surum });
    asar(await geri(c.sa), /Bütçe aşımı/);
    tamam(await geri(c.yonetici));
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
    const degistir = async (birimFiyat: string) => {
      const t = await oku(a.t.id), sip = t.karar!.siparisler[0]!;
      return istek(c.sa, 'POST', `/satin-alma-talepleri/${a.t.id}/siparis-degistir`, {
        teklifId: a.teklif, satirlar: [{ kalemId: a.kalem, miktar: '1', birim: 'adet', birimFiyat, beklenenTeslim: bugun, notlar: '', iptal: false }],
        baslik: { vadeGun: 30, kdvOrani: sip.kdvOrani ?? null, teslimYeri: '', tedarikciNotu: '', icNot: '' }, gerekce: 'Deneme', teyitKisi: '', teyitTarihi: null, surum: t.surum,
      });
    };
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
    const vekalet = (veren: number) => s("INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id) VALUES ($1, $2, 'satin-alma.onayla', '2020-01-01', '2099-12-31', $1)", [veren, kisi.vekil!]);
    const a = await bekleyen('Deneme Üretim', '20');
    await vekalet(kisi.mudur!);
    const asimiOnaylar = async () => tamam<OnayButcesiCevabi>(await istek(c.mudur, 'GET', '/satin-alma-onay-butcesi')).asimiOnaylar;
    asar(await karar(c.vekil, a), /Bütçe aşımı/);
    assert.equal(await asimiOnaylar(), false);
    await s("INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id) VALUES ($1, $2, 'satin-alma.onayla', '2020-01-01', '2099-12-31', $1)", [kisi.genelmudur!, kisi.mudur!]);
    assert.equal(await asimiOnaylar(), true, 'Genel Müdür\'ün vekili aşımı onaylar');
    await vekalet(kisi.genelmudur!);
    tamam(await karar(c.vekil, a));
    const v = (await ortam!.sahip.tek<{ veren: number }>('SELECT v.veren_kisi_id AS veren FROM satin_alma_onay_butcesi b JOIN kisi_vekaleti v ON v.id = b.vekalet_id WHERE b.talep_id = $1', [a.t.id]))!;
    assert.equal(v.veren, kisi.genelmudur);
  });
});
