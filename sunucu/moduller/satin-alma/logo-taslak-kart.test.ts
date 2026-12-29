import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { MalzemeSecenekleriCevabi, Talebim, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { ILETILER } from './kurallar.ts';
import { FIRMALAR_ONAYLI_BASLAR, KALITE_KATEGORISI_HERKESE, PLANLAMA_ONAYI_ISTENMEZ } from './test-ortak.ts';

// 4533 a: Logo'dan alınmış, onay bekleyen kart talep kalemine girer; talep onayı, satın alma adımı (teklif, karar, onay), sipariş,
// sipariş önerisi onayı, birleştirme ve parçalı onaya gönderme kart onaylanana kadar 409 ile durur. Onayda reddedilen kart girmez.
// Bekleme her yolda aynı katalog kalemiyle sınanır: talep aktif kartla kurulur, kalem sonra onay bekleyen karta çevrilir (409),
// geri çevrilince aynı istek geçer (kapıyı yalnız kart beklemesi tutar). Kartlar uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('4533: satın alma talebinde Logo taslağı kart (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
  let sayac = 0;
  let KATALOG = '';
  let aktifNo = 0;
  let bekleyenNo = 0;
  let ikinciBekleyenNo = 0;
  let ucuncuBekleyenNo = 0;
  let dorduncuBekleyenNo = 0;
  let ikinciAktifNo = 0;
  let KATALOG2 = '';
  let redNo = 0;
  let coreTaslakNo = 0;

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
  const mesaj = (r: Cevap): string => (JSON.parse(r.body) as { mesaj: string }).mesaj;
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
  // Logo'dan alınan kart: Logo kaydı var, hiç aktif olmamış (logodan-alma.ts gibi). `onay` kartın onay damgaları (ret).
  async function kartAc(ad: string, durum: string, logo: string | null, onay: object = {}): Promise<number> {
    sayac += 1;
    const kimlik = `sa-logo-taslak-${sayac}`;
    return (await ortam!.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, logo_kayit_no,
                                          logo_gonderim_durumu, logo_gonderim_zamani)
       VALUES ($1, 'sarf', 'ORN-LTS-', $2, $3, $4, $5, $5, $6, CASE WHEN $6::text IS NULL THEN NULL ELSE 'gonderildi' END,
               CASE WHEN $6::text IS NULL THEN NULL ELSE now() END) RETURNING no`,
      [kimlik, sayac, durum, JSON.stringify({ id: kimlik, com: { ad, birim: 'adet' }, onay }), yoneticiId, logo],
    ))!.no;
  }
  const kod = async (no: number): Promise<string> => (await ortam!.sahip.tek<{ kod: string }>('SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE no = $1', [no]))!.kod;
  // Katalog kalemini karta çevirir (kartın onay beklemesi sonradan başlamış gibi); bekleme kalkınca aynı istek geçmelidir.
  const kartaCevir = (no: number) => ortam!.sahip.sorgu('UPDATE satin_alma_katalog SET malzeme_no = $2 WHERE id = $1', [KATALOG, no]);
  async function beklerken(istekAt: () => Promise<Cevap>): Promise<Cevap> {
    await kartaCevir(bekleyenNo);
    try {
      const r = await istekAt();
      assert.equal(r.statusCode, 409, r.body);
      assert.equal(mesaj(r), ILETILER.kartOnayBekliyor([await kod(bekleyenNo)]));
    } finally {
      await kartaCevir(aktifNo);
    }
    return istekAt();
  }

  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, talepOnaylari: _t, ...g } = t;
    return g;
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const kalem = (ad: string, miktar: string, katalogId = KATALOG) => ({ id: randomUUID(), katalogId, ad, ozellik: '', miktar, birim: 'adet', kategori: '' });
  const ac = async (kalemler = [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4')]): Promise<Talep> => {
    const g = {
      id: randomUUID(), baslik: 'ORN Logo kartlı talep', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler, teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    return tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
  };
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][]) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
    notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })),
  });
  const teklifler = (t: Talep) => {
    const [k1, k2] = t.kalemler.map((x) => x.id) as [string, string];
    return [teklif(firmaA, 'ORN Tedarik A', [[k1, '10'], [k2, '5']]), teklif(firmaB, 'ORN Tedarik B', [[k1, '12'], [k2, '5']])];
  };
  const kararTek = (teklifId: string) =>
    ({ mod: 'tek', teklifId, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] });
  const onay = () => ({ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' });
  async function degerlendirmede(): Promise<Talep> {
    const t = await ac();
    return tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: teklifler(t) }));
  }
  async function onayda(): Promise<Talep> {
    const d = await degerlendirmede();
    return tamam<Talep>(await kaydet(c.sa, { ...govde(d), durum: 'onayda', karar: kararTek(d.teklifler[0]!.id) }));
  }
  async function onayli(): Promise<Talep> {
    const o = await onayda();
    return tamam<Talep>(await kaydet(c.mudur, { ...govde(o), onaylar: [onay()] }));
  }
  const baslik = (teklifId: string) => ({
    teklifId, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '',
  });
  const pay = (kalemId: string, teklifId: string, miktar: string, birimFiyat: string) => ({ kalemId, teklifId, miktar, birimFiyat, beklenenTeslim: null, notlar: '' });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_logo_taslak');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(PLANLAMA_ONAYI_ISTENMEZ);
    await ortam.sahip.sorgu(FIRMALAR_ONAYLI_BASLAR);
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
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
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-LTS-', 0) ON CONFLICT (onek) DO NOTHING");
    aktifNo = await kartAc('ORN Logo sarf aktif', 'aktif', null);
    bekleyenNo = await kartAc('ORN Logo sarf bekliyor', 'taslak', '9101');
    ikinciBekleyenNo = await kartAc('ORN Logo sarf bekliyor iki', 'taslak', '9102');
    ucuncuBekleyenNo = await kartAc('ORN Logo sarf bekliyor uc', 'taslak', '9104');
    dorduncuBekleyenNo = await kartAc('ORN Logo sarf bekliyor dort', 'taslak', '9105');
    ikinciAktifNo = await kartAc('ORN Logo sarf aktif iki', 'aktif', null);
    redNo = await kartAc('ORN Logo sarf red', 'taslak', '9103', { red: { by: 1, byAd: 'ORN Onaylayan', t: '2026-12-01T08:00:00.000Z' } });
    coreTaslakNo = await kartAc('ORN Logo sarf core', 'taslak', null);
    KATALOG = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: aktifNo, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
    KATALOG2 = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: ikinciAktifNo, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('seçenekler: Logo taslağı "onay bekliyor" işaretiyle gelir; reddedilen ve CORE taslağı gelmez; aktif kart işaretsiz', async () => {
    const m = tamam<MalzemeSecenekleriCevabi>(await istek(c.talep, 'GET', `/satin-alma-malzeme-secenekleri?ara=${encodeURIComponent('ORN Logo sarf')}`)).malzemeler;
    const isaret = new Map(m.map((x) => [x.no, x.onayBekliyor ?? false]));
    assert.equal(isaret.get(aktifNo), false);
    assert.equal(isaret.get(bekleyenNo), true);
    assert.equal(isaret.get(ikinciBekleyenNo), true);
    assert.equal(isaret.has(redNo), false);
    assert.equal(isaret.has(coreTaslakNo), false);
    // Hizmet talebinde Logo taslağı aranmaz.
    const h = tamam<MalzemeSecenekleriCevabi>(await istek(c.talep, 'GET', `/satin-alma-malzeme-secenekleri?ara=${encodeURIComponent('ORN Logo sarf')}&tur=hizmet`)).malzemeler;
    assert.equal(h.some((x) => x.onayBekliyor === true), false);
  });

  test('katalog: bekleyen kart bağlanır (talep eden de); reddedilen 400 ret iletisiyle, CORE taslağı 400', async () => {
    const katalog = (malzemeNo: number) => istek(c.talep, 'POST', '/satin-alma-katalogu/kaydet', { id: randomUUID(), malzemeNo, ozellik: '', notlar: '', takmaAdlari: [], surum: null });
    const red = await katalog(redNo);
    assert.equal(red.statusCode, 400, red.body);
    assert.equal(mesaj(red), ILETILER.kartReddedildi(await kod(redNo)));
    assert.equal((await katalog(coreTaslakNo)).statusCode, 400);
    const bagli = tamam<{ id: string }>(await katalog(ikinciBekleyenNo));
    // Kaleme girer, taslak kaydedilir; satın alma adımı kart onayını bekler, onaylanınca geçer.
    const t = await ac([kalem('ORN-SARF-1', '3', bagli.id), kalem('ORN-PUL-8', '4')]);
    assert.equal(t.durum, 'taslak');
    const teklifli = () => kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: teklifler(t) });
    const r = await teklifli();
    assert.equal(r.statusCode, 409, r.body);
    assert.equal(mesaj(r), ILETILER.kartOnayBekliyor([await kod(ikinciBekleyenNo)]));
    await ortam!.sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'aktif' WHERE no = $1", [ikinciBekleyenNo]);
    assert.equal(tamam<Talep>(await teklifli()).durum, 'degerlendirme');
  });

  test('hızlı açılış (talep formu): bekleyen kart kaleme girer, kalem kartlıdır; reddedilen ve CORE taslağı 400', async () => {
    const hizli = (malzemeNo: number) => istek(c.talep, 'POST', '/satin-alma-talepleri/hizli-ac', { kategori: 'Kalite', id: randomUUID(), kalemler: [{ malzemeNo, miktar: '2' }] });
    const t = tamam<Talebim>(await hizli(ucuncuBekleyenNo));
    assert.equal(t.durum, 'taslak');
    assert.equal(t.kalemler[0]!.kartBekliyor, false);
    const red = await hizli(redNo);
    assert.equal(red.statusCode, 400, red.body);
    assert.equal(mesaj(red), ILETILER.kartReddedildi(await kod(redNo)));
    assert.equal((await hizli(coreTaslakNo)).statusCode, 400);
  });

  test('talep açılışı: teklifle açılan talep bekler (talepAc kapısı); talebimi düzenle bekleyen kartı alır, reddedileni 400', async () => {
    const g = () => {
      const kalemler = [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4')];
      const ids = kalemler.map((x) => x.id) as [string, string];
      return {
        id: randomUUID(), baslik: 'ORN teklifli açılış', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
        iptalNedeni: '', agirliklar: null, kalemler, teklifIstekleri: [], teklifler: [teklif(firmaA, 'ORN Tedarik A', [[ids[0], '10'], [ids[1], '5']])], karar: null, onaylar: [],
        hareketler: [], senaryolar: [],
      } as unknown as TalepGovdesi;
    };
    tamam(await beklerken(() => istek(c.sa, 'POST', '/satin-alma-talepleri/ac', g())));
    const t = tamam<Talebim>(await istek(c.talep, 'POST', '/satin-alma-talepleri/hizli-ac', { kategori: 'Kalite', id: randomUUID(), kalemler: [{ malzemeNo: aktifNo, miktar: '2' }] }));
    const duzenle = (malzemeNo: number) => istek(c.talep, 'POST', `/satin-alma-talepleri/${t.id}/talebimi-duzenle`, {
      ihtiyacTarihi: null, aciklama: '', surum: t.surum, kalemler: [{ id: t.kalemler[0]!.id!, malzemeNo: null, ad: t.kalemler[0]!.ad, birim: 'adet', miktar: '2', aciklama: '' }, { id: null, malzemeNo, ad: '', birim: '', miktar: '1', aciklama: '' }],
    });
    const red = await duzenle(redNo);
    assert.equal(red.statusCode, 400, red.body);
    assert.equal(mesaj(red), ILETILER.kartReddedildi(await kod(redNo)));
    assert.equal(tamam<Talebim>(await duzenle(dorduncuBekleyenNo)).kalemler.length, 2);
  });

  test('talep onaya gönderilir ve taslak kaydedilir; teklif isteme durumuna geçiş bekler', async () => {
    await kartaCevir(bekleyenNo);
    let t: Talep;
    try {
      t = await ac();
      t = tamam<Talep>(await kaydet(c.talep, { ...govde(t), notlar: 'ORN not' }));
    } finally {
      await kartaCevir(aktifNo);
    }
    tamam(await beklerken(() => kaydet(c.sa, { ...govde(t), durum: 'teklif_isteniyor' })));
    // Bekleyen kartlı talep iptal edilir (iptal kart beklemez).
    const iptalEdilecek = await ac();
    await kartaCevir(bekleyenNo);
    try {
      assert.equal(tamam<Talep>(await kaydet(c.sa, { ...govde(iptalEdilecek), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' })).durum, 'iptal');
    } finally {
      await kartaCevir(aktifNo);
    }
  });

  test('talepKaydet: teklif yazma, karar ve satın alma onayı bekler', async () => {
    const t = await ac();
    const d = tamam<Talep>(await beklerken(() => kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: teklifler(t) })));
    const o = tamam<Talep>(await beklerken(() => kaydet(c.sa, { ...govde(d), durum: 'onayda', karar: kararTek(d.teklifler[0]!.id) })));
    const onaylar = [onay()];
    assert.equal(tamam<Talep>(await beklerken(() => kaydet(c.mudur, { ...govde(o), onaylar }))).onaylar.length, 1);
  });

  test('talep onayı kararı: onay bekler, ret geçer', async () => {
    const ayar = (deger: boolean) => istek(c.yonetici, 'POST', '/ayarlar/satin-alma.talep-onayi/degistir', { deger });
    tamam(await ayar(true));
    try {
      const karar = (t: Talep, sonuc: 'onay' | 'ret') => istek(c.mudur, 'POST', `/satin-alma-talepleri/${t.id}/talep-onayi`, { sonuc, notlar: sonuc === 'ret' ? 'ORN başka kart' : '', surum: t.surum });
      const gonder = async (): Promise<Talep> => {
        const t = await ac();
        return t.durum === 'talep_onayda' ? t : tamam<Talep>(await istek(c.talep, 'POST', `/satin-alma-talepleri/${t.id}/onaya-gonder`, { surum: t.surum }));
      };
      const t = await gonder();
      assert.equal(t.durum, 'talep_onayda');
      tamam(await beklerken(() => karar(t, 'onay')));
      await kartaCevir(bekleyenNo);
      try {
        const t2 = await gonder();
        tamam(await karar(t2, 'ret'));
      } finally {
        await kartaCevir(aktifNo);
      }
    } finally {
      tamam(await ayar(false));
    }
  });

  test('sipariş ver ve sipariş önerisi onayı bekler', async () => {
    const t = await onayli();
    const [k1, k2] = t.kalemler.map((x) => x.id) as [string, string];
    const a = t.karar!.teklifId!;
    const s = tamam<Talep>(await beklerken(() => istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`, {
      siparisler: [baslik(a)], paylar: [pay(k1, a, '10', '10'), pay(k2, a, '4', '5')], gerekce: '', surum: t.surum,
    })));
    assert.equal(s.durum, 'siparis_verildi');
    // Onaylı kararda olmayan B firması yeni firma sayılır: sipariş önerisi onaya düşer, onayı kart beklemesinde durur.
    const t2 = await onayli();
    const [m1, m2] = t2.kalemler.map((x) => x.id) as [string, string];
    const a2 = t2.karar!.teklifId!;
    const b2 = t2.teklifler.find((q) => q.id !== a2)!.id;
    // Öneri yolu talep kaydından geçmez; kapı siparisVer'in kendisindedir.
    const oneri = tamam<Talep>(await beklerken(() => istek(c.sa, 'POST', `/satin-alma-talepleri/${t2.id}/siparis-ver`, {
      siparisler: [baslik(a2), baslik(b2)], paylar: [pay(m1, a2, '6', '10'), pay(m1, b2, '4', '9'), pay(m2, a2, '4', '5')], gerekce: 'ORN B stoktan veriyor', surum: t2.surum,
    })));
    assert.ok(oneri.siparisOnerisi);
    const son = tamam<Talep>(await beklerken(() => istek(c.mudur, 'POST', `/satin-alma-talepleri/${t2.id}/siparis-onerisi-karari`, { sonuc: 'onay', notlar: '', surum: oneri.surum })));
    assert.equal(son.durum, 'siparis_verildi');
  });

  test('birleştirme ve parçalı onaya gönderme bekler', async () => {
    const [x, y] = [await ac(), await ac()];
    const id = randomUUID();
    assert.equal(tamam<Talep>(await beklerken(() => istek(c.sa, 'POST', '/satin-alma-talepleri/birlestir', { id, talepIdleri: [x.id, y.id] }))).id, id);
    const d = await degerlendirmede();
    const parcali = () => istek(c.sa, 'POST', `/satin-alma-talepleri/${d.id}/parcali-onaya-gonder`, {
      ayrilanTalepId: randomUUID(), kalanKalemIdleri: [d.kalemler[1]!.id], karar: kararTek(d.teklifler[0]!.id), surum: d.surum,
    });
    assert.equal(tamam<{ kaynak: Talep }>(await beklerken(parcali)).kaynak.durum, 'onayda');
    // Bekleyen kart yalnız ayrılan (kalan) kalemdeyse onaya giden kısım beklemez; ayrılan talep kendi adımında bekler.
    const t = await ac([kalem('ORN-MIL-20', '10'), kalem('ORN-SARF-2', '4', KATALOG2)]);
    const d2 = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: teklifler(t) }));
    await ortam!.sahip.sorgu('UPDATE satin_alma_katalog SET malzeme_no = $2 WHERE id = $1', [KATALOG2, dorduncuBekleyenNo]);
    const r = tamam<{ kaynak: Talep; ayrilan: Talep }>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${d2.id}/parcali-onaya-gonder`, {
      ayrilanTalepId: randomUUID(), kalanKalemIdleri: [d2.kalemler[1]!.id], karar: kararTek(d2.teklifler[0]!.id), surum: d2.surum,
    }));
    assert.deepEqual([r.kaynak.durum, r.ayrilan.durum], ['onayda', 'degerlendirme']);
  });
});
