import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { MalzemeSecenekleriCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { ILETILER, siparisSecimIzi } from './kurallar.ts';
import { ONAYLI_TEKLIF_ILETILERI } from './onayli-teklif-kurallar.ts';
import { TD_DURUMLARI } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import { KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 4921 (4872 madde 17 a): onaylı olmayan ya da değerlendirmesi olmayan tedarikçiye sipariş gerekçeyle verilir; gerekçe değişmez kayıttır.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
test('siparisSecimIzi: Onaylı ve Kapsam dışı iz istemez; değerlendirmesi olmayan, Aday, Onay bekliyor, Şartlı onaylı ister; yasak durum izsizdir', () => {
  assert.equal(siparisSecimIzi(undefined), 'kayit_yok');
  assert.deepEqual(TD_DURUMLARI.filter((d) => siparisSecimIzi(d) !== null), ['aday', 'onay_bekliyor', 'sartli_onayli']);
});

describe('satin-alma onaylı olmayan tedarikçi 4921 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '', plan: '' };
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
  async function onayli(): Promise<{ t: Talep; k1: string; k2: string; a: string; b: string }> {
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
      karar: { mod: 'tek', teklifId: a.id, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    }));
    const son = tamam<Talep>(await kaydet(c.mudur, { ...govde(onayda), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
    return { t: son, k1, k2, a: a.id, b: b.id };
  }
  const baslik = (teklifId: string, ek: Record<string, unknown> = {}) => ({
    teklifId, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '', ...ek,
  });
  const pay = (kalemId: string, teklifId: string, miktar: string, birimFiyat: string, ek: Record<string, unknown> = {}) =>
    ({ kalemId, teklifId, miktar, birimFiyat, beklenenTeslim: null, notlar: '', ...ek });
  const siparisVer = (kim: string, t: Talep, siparisler: unknown[], paylar: unknown[], gerekce = '') =>
    istek(kim, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`, { siparisler, paylar, gerekce, surum: t.surum });
  const oneriKarari = (kim: string, t: Talep, sonuc: 'onay' | 'ret') =>
    istek(kim, 'POST', `/satin-alma-talepleri/${t.id}/siparis-onerisi-karari`, { sonuc, notlar: '', surum: t.surum });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_onaysiz_ted');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    // 4577: dört göz varsayılanı kapalı; bu dosya kuralın açık hâlini sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.dort-goz', 'true', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.talep = await rolluKisi('talep', 'kalite');
    c.plan = await rolluKisi('planmuduru', 'planlama_muduru');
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

  // Değerlendirme durumu Kalite Merkezi'nindir; deneme kurulumunda doğrudan yazılır. null: değerlendirmesi yok.
  const durumYaz = async (firmaId: number, durum: string | null) => {
    await ortam!.sahip.sorgu('DELETE FROM kalite_merkezi_td_durum WHERE firma_id = $1', [firmaId]);
    if (durum !== null) {
      await ortam!.sahip.sorgu("INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, gerekce, kisi_id) VALUES ($1, $2, 'elle', 'Deneme', $3)", [firmaId, durum, yoneticiId]);
    }
  };
  const red = (r: Cevap) => [r.statusCode, (r.json() as { mesaj?: string }).mesaj];
  const talepOku = async (cerez: string, id: string) =>
    tamam<{ talepler: Talep[] }>(await istek(cerez, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === id)!;
  const kayitlar = (talepId: string) => ortam!.sahip.sorgu<{ no: string; firma: number; durum: string; gerekce: string; kisi: number }>(
    'SELECT siparis_no AS no, firma_id AS firma, durum, gerekce, kisi_id AS kisi FROM satin_alma_onaysiz_tedarikci_gerekcesi WHERE talep_id = $1 ORDER BY siparis_id', [talepId]);
  const paylar = (o: { k1: string; k2: string; a: string }, fiyat = '10') => [pay(o.k1, o.a, '10', fiyat), pay(o.k2, o.a, '4', '5')];

  test('değerlendirmesi olmayan tedarikçiye gerekçesiz sipariş verilmez, gerekçeyle verilir; durum, yazan ve zaman kayıtta, talebin geçmişinde ve siparişte görünür', async () => {
    await durumYaz(firmaA, null);
    const o = await onayli();
    assert.deepEqual(red(await siparisVer(c.sa, o.t, [baslik(o.a)], paylar(o))), [422, ILETILER.onaysizTedarikciGerekcesi(['ORN Tedarik A (değerlendirme yok)'])]);
    assert.deepEqual(red(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: '   ' })], paylar(o))), [422, ILETILER.onaysizTedarikciGerekcesi(['ORN Tedarik A (değerlendirme yok)'])]);
    assert.equal((await talepOku(c.sa, o.t.id)).durum, 'onayda');
    const once = Date.now();
    const r = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: ' ORN tek kaynak ' })], paylar(o)));
    assert.equal(r.durum, 'siparis_verildi');
    const s = r.karar!.siparisler[0]!;
    assert.deepEqual([s.onaysizTedarikci?.durum, s.onaysizTedarikci?.gerekce, s.onaysizTedarikci?.kisiAdi], [null, 'ORN tek kaynak', 'Deneme satinalma']);
    assert.ok(Math.abs(Date.parse(s.onaysizTedarikci!.zaman) - once) < 60_000, s.onaysizTedarikci!.zaman);
    assert.deepEqual(await kayitlar(o.t.id), [{ no: s.no, firma: firmaA, durum: 'kayit_yok', gerekce: 'ORN tek kaynak', kisi: kisi.satinalma }]);
    const h = r.hareketler.filter((x) => x.metin.startsWith('Onaylı olmayan'));
    assert.deepEqual(h.map((x) => [x.metin, x.kisiId]), [[`Onaylı olmayan tedarikçiye sipariş ${s.no!}: ORN Tedarik A (değerlendirme yok). Gerekçe: ORN tek kaynak`, kisi.satinalma]]);
    // Sipariş verildikten sonraki kayıt gerekçe istemez; değerlendirme sonradan değişse de kayıt o günkü durumu söyler.
    await durumYaz(firmaA, 'onayli');
    const sonra = tamam<Talep>(await kaydet(c.sa, { ...govde(r), notlar: 'ORN not' }));
    assert.equal(sonra.karar!.siparisler[0]!.onaysizTedarikci?.durum, null);
    assert.equal((await kayitlar(o.t.id)).length, 1);
  });

  test('Aday, Onay bekliyor ve Şartlı onaylı gerekçe ister; Onaylı ve Kapsam dışı istemez, gönderilen gerekçe yazılmaz; Askıda gerekçeyle de verilmez', async () => {
    for (const [durum, ad] of [['aday', 'Aday'], ['onay_bekliyor', 'Onay bekliyor'], ['sartli_onayli', 'Şartlı onaylı']] as const) {
      await durumYaz(firmaA, durum);
      const o = await onayli();
      assert.deepEqual(red(await siparisVer(c.sa, o.t, [baslik(o.a)], paylar(o))), [422, ILETILER.onaysizTedarikciGerekcesi([`ORN Tedarik A (${ad})`])]);
      const r = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: 'ORN acil' })], paylar(o)));
      assert.equal(r.karar!.siparisler[0]!.onaysizTedarikci?.durum, durum);
    }
    for (const durum of ['onayli', 'kapsam_disi']) {
      await durumYaz(firmaA, durum);
      const o = await onayli();
      const r = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: 'ORN gereksiz' })], paylar(o)));
      assert.equal(r.karar!.siparisler[0]!.onaysizTedarikci, null);
      assert.deepEqual(await kayitlar(o.t.id), []);
    }
    await durumYaz(firmaA, 'askida');
    const o = await onayli();
    assert.deepEqual(red(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: 'ORN acil' })], paylar(o))), [422, ILETILER.askidakiTedarikci(['ORN Tedarik A (Askıda)'])]);
  });

  test('iki firmaya bölünen siparişte yalnız onaylı olmayan firma gerekçe ister ve yalnız onun siparişine yazılır', async () => {
    await durumYaz(firmaA, 'onayli');
    await durumYaz(firmaB, 'aday');
    const o = await onayli();
    const p = [pay(o.k1, o.a, '10', '10'), pay(o.k2, o.b, '4', '5')];
    assert.deepEqual(red(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: 'ORN yanlış yerde' }), baslik(o.b)], p, 'ORN bölme')), [422, ILETILER.onaysizTedarikciGerekcesi(['ORN Tedarik B (Aday)'])]);
    // Onaylı kararda olmayan firmaya bölme onaya düşer; gerekçe öneride taşınır.
    const oneri = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a), baslik(o.b, { tedarikciGerekcesi: 'ORN denenecek' })], p, 'ORN bölme'));
    const r = tamam<Talep>(await oneriKarari(c.mudur, oneri, 'onay'));
    assert.deepEqual(r.karar!.siparisler.map((s) => [s.teklifId === o.b, s.onaysizTedarikci?.gerekce ?? null]).sort(), [[false, null], [true, 'ORN denenecek']]);
  });

  test('onaya düşen siparişte gerekçeyi öneren yazar, onaylayan görür; sipariş öneren adına ve öneri zamanıyla kayda geçer', async () => {
    await durumYaz(firmaA, 'aday');
    const o = await onayli();
    assert.deepEqual(red(await siparisVer(c.sa, o.t, [baslik(o.a)], paylar(o, '11'), 'ORN fiyat arttı')), [422, ILETILER.onaysizTedarikciGerekcesi(['ORN Tedarik A (Aday)'])]);
    assert.equal((await talepOku(c.sa, o.t.id)).siparisOnerisi ?? null, null);
    const oneri = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: 'ORN tek kaynak' })], paylar(o, '11'), 'ORN fiyat arttı'));
    assert.deepEqual(await kayitlar(o.t.id), []);
    const gorulen = await talepOku(c.mudur, o.t.id);
    assert.equal(gorulen.siparisOnerisi!.govde!.siparisler[0]!.tedarikciGerekcesi, 'ORN tek kaynak');
    const r = tamam<Talep>(await oneriKarari(c.mudur, oneri, 'onay'));
    const s = r.karar!.siparisler[0]!.onaysizTedarikci!;
    assert.deepEqual([s.durum, s.gerekce, s.kisiAdi, s.zaman], ['aday', 'ORN tek kaynak', 'Deneme satinalma', gorulen.siparisOnerisi!.zaman]);
    assert.equal((await kayitlar(o.t.id))[0]!.kisi, kisi.satinalma);
  });

  test('öneriden sonra tedarikçinin onayı kalkarsa gerekçesiz öneri onaylanmaz; öneri durur ve reddedilebilir', async () => {
    await durumYaz(firmaA, 'onayli');
    const o = await onayli();
    const oneri = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a)], paylar(o, '11'), 'ORN fiyat arttı'));
    await durumYaz(firmaA, null);
    assert.deepEqual(red(await oneriKarari(c.mudur, oneri, 'onay')), [422, ILETILER.oneriTedarikciDegisti(['ORN Tedarik A (değerlendirme yok)'])]);
    const duran = await talepOku(c.mudur, o.t.id);
    assert.deepEqual([duran.durum, duran.siparisOnerisi === null, duran.surum], ['onayda', false, oneri.surum]);
    const ret = await istek(c.mudur, 'POST', `/satin-alma-talepleri/${o.t.id}/siparis-onerisi-karari`, { sonuc: 'ret', notlar: 'ORN yeniden verilsin', surum: oneri.surum });
    assert.equal(tamam<Talep>(ret).siparisOnerisi ?? null, null);
  });

  test('düz kaydet ile de gerekçesiz verilmez; düzenlemeye açılınca kayıt kalır ve yeniden verilen sipariş yeni gerekçe ister', async () => {
    await durumYaz(firmaA, 'aday');
    const o = await onayli();
    const siparis = { teklifId: o.a, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05' };
    assert.deepEqual(red(await kaydet(c.sa, { ...govde(o.t), durum: 'siparis_verildi', karar: { ...o.t.karar!, siparisler: [siparis] } })), [422, ILETILER.onaysizTedarikciGerekcesi(['ORN Tedarik A (Aday)'])]);
    const r = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: 'ORN ilk' })], paylar(o)));
    const acik = tamam<{ talep: Talep }>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${o.t.id}/duzenlemeye-ac`, { gerekce: 'ORN düzeltme', surum: r.surum })).talep;
    assert.deepEqual((await kayitlar(o.t.id)).map((x) => x.gerekce), ['ORN ilk']);
    const onayda = tamam<Talep>(await kaydet(c.sa, { ...govde(acik), durum: 'onayda', karar: { ...o.t.karar!, siparisler: [] } }));
    const t2 = tamam<Talep>(await kaydet(c.mudur, { ...govde(onayda), onaylar: [...onayda.onaylar, { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
    assert.equal((await siparisVer(c.sa, t2, [baslik(o.a)], paylar(o))).statusCode, 422);
    tamam<Talep>(await siparisVer(c.sa, t2, [baslik(o.a, { tedarikciGerekcesi: 'ORN ikinci' })], paylar(o)));
    assert.deepEqual((await kayitlar(o.t.id)).map((x) => x.gerekce), ['ORN ilk', 'ORN ikinci']);
  });

  test('siparişteyken teklifin firması onaylı firmaya çevrilince eski firmanın gerekçesi görünmez, kaydı durur', async () => {
    await durumYaz(firmaA, 'aday');
    await durumYaz(firmaB, 'onayli');
    const o = await onayli();
    const r = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: 'ORN yalnız A' })], paylar(o)));
    assert.equal(r.karar!.siparisler[0]!.onaysizTedarikci!.gerekce, 'ORN yalnız A');
    const g = govde(r);
    const red = await kaydet(c.sa, { ...g, teklifler: g.teklifler.map((q) => (q.id === o.a ? { ...q, firmaId: firmaB, tedarikciAdi: 'ORN Tedarik B' } : q)) });
    assert.deepEqual([red.statusCode, (red.json() as { mesaj: string }).mesaj], [422, ONAYLI_TEKLIF_ILETILERI.sipariste], '5270: siparişteki firma talep kaydıyla değişmez');
    // Firması siparişteyken değişmiş eski kayıt.
    await ortam!.sahip.sorgu("UPDATE satin_alma_teklif SET firma_id = $2, tedarikci_adi = 'ORN Tedarik B' WHERE id = $1", [o.a, firmaB]);
    const yeni = await talepOku(c.sa, o.t.id);
    assert.deepEqual([yeni.teklifler.find((q) => q.id === o.a)!.firmaId, yeni.karar!.siparisler[0]!.onaysizTedarikci], [firmaB, null]);
    assert.deepEqual((await kayitlar(o.t.id)).map((x) => [x.firma, x.gerekce]), [[firmaA, 'ORN yalnız A']]);
  });

  test('iptal edilip geri alınan siparişte gerekçe yeniden istenmez; ilk kayıt siparişte kalır', async () => {
    await durumYaz(firmaA, 'aday');
    const o = await onayli();
    const r = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: 'ORN acil' })], paylar(o)));
    const iptal = tamam<Talep>(await kaydet(c.sa, { ...govde(r), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
    const { talep } = tamam<{ talep: Talep }>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${o.t.id}/iptali-geri-al`, { gerekce: 'ORN geri', surum: iptal.surum }));
    assert.deepEqual([talep.durum, talep.karar!.siparisler[0]!.onaysizTedarikci?.gerekce], ['siparis_verildi', 'ORN acil']);
    assert.equal((await kayitlar(o.t.id)).length, 1);
  });

  test('fiyat görmeyen okuyucu durumu, yazanı ve zamanı görür, gerekçe metnini görmez', async () => {
    await durumYaz(firmaA, 'aday');
    const o = await onayli();
    tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: 'ORN fiyatı 10 TL' })], paylar(o)));
    const g = await talepOku(c.plan, o.t.id);
    const x = g.karar!.siparisler[0]!.onaysizTedarikci!;
    assert.deepEqual([x.durum, x.gerekce, x.kisiAdi], ['aday', null, 'Deneme satinalma']);
    assert.ok(!JSON.stringify(g).includes('ORN fiyatı 10 TL'));
  });

  test('kayıt değişmez, silinmez, boşaltılmaz; gerekçesi olan talep silinmez; boş gerekçe ve bilinmeyen durum yazılmaz', async () => {
    await durumYaz(firmaA, 'aday');
    const o = await onayli();
    tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a, { tedarikciGerekcesi: 'ORN acil' })], paylar(o)));
    const T = 'satin_alma_onaysiz_tedarikci_gerekcesi';
    for (const sql of [`UPDATE ${T} SET gerekce = 'ORN başka'`, `DELETE FROM ${T}`, `TRUNCATE ${T}`]) await assert.rejects(ortam!.sahip.sorgu(sql), /yalnız ekleme yapılır/, sql);
    const ekle = (talepId: string, durum: string, gerekce: string) => ortam!.sahip.sorgu(
      `INSERT INTO ${T} (siparis_id, talep_id, firma_id, durum, gerekce, kisi_id, zaman) VALUES (999999, $1, $2, $3, $4, $5, now())`, [talepId, firmaA, durum, gerekce, yoneticiId]);
    await assert.rejects(ekle(o.t.id, 'aday', '  '), /gerekcesi_dolu/);
    await assert.rejects(ekle(o.t.id, 'onayli', 'ORN'), /gerekcesi_durum/);
    assert.equal((await kayitlar(o.t.id)).length, 1);
    // Taslağa dönmüş talep de gerekçe kaydı varken silinmez (taslak olmayanı ayrı kural zaten korur).
    const taslak = randomUUID();
    await ortam!.sahip.sorgu("INSERT INTO satin_alma_talep (id, no, baslik, durum, acan_kisi_id, talep_eden_kisi_id) VALUES ($1, 'ST-ORN-1', 'ORN taslak', 'taslak', $2, $2)", [taslak, yoneticiId]);
    await ekle(taslak, 'aday', 'ORN');
    await assert.rejects(ortam!.sahip.sorgu('DELETE FROM satin_alma_talep WHERE id = $1', [taslak]), /gerekcesi_talep/);
  });
});
