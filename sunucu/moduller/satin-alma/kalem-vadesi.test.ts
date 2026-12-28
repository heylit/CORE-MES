import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { MalzemeSecenekleriCevabi, SiparisTakibiCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { talepOku } from './servis.ts';
import { hatirlatmaTalepleriOku, takvimSiparisleri } from './sorgular.ts';
import { FIRMALAR_ONAYLI_BASLAR } from './test-ortak.ts';

// Tedarikçi her kaleme ayrı vade ve teslimat türü verebilir; sipariş bölünmez, ödeme planı kalemlerin vadesine bölünür.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('satin-alma kalem vadesi ve teslimat türü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0, firmaB = 0;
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

  type Kosul = { vadeGun?: number | null; teslimSekli?: string | null; terminGun?: number | null; iskontoYuzdesi?: string };
  // K1 100 x 10 TL, K2 100 x 20 TL; teklif 30 gün, nakliye 100 TL, %10 avans.
  async function degerlendirmede(kosul2: Kosul = { vadeGun: 60, teslimSekli: 'ORN fabrikadan' }) {
    const g = {
      id: randomUUID(), baslik: 'ORN vadeli talep', kategori: 'Kalite', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '100'), kalem('ORN-PUL-8', '100')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const [k1, k2] = t.kalemler.map((k) => k.id) as [string, string];
    const taban = teklif(firmaA, 'ORN Tedarik A', []);
    const a = { ...taban, teslimSekli: 'ORN kapıda', nakliye: '100', nakliyeDahil: false, baskaMasraf: '0', avansYuzdesi: '10',
      fiyatlar: [{ kalemId: k1, birimFiyat: '10' }, { kalemId: k2, birimFiyat: '20', ...kosul2 }] };
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: [a] }));
    return { t: deg, k1, k2, a: a.id };
  }
  const kararTek = (teklifId: string) =>
    ({ mod: 'tek', teklifId, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] });
  const onayla = async (t: Talep) => tamam<Talep>(await istek(c.mudur, 'POST', `/satin-alma-talepleri/${t.id}/karar-onayi`, { sonuc: 'onay', notlar: '', surum: t.surum }));
  async function onayli(kosul2?: Kosul) {
    const d = await degerlendirmede(kosul2);
    return { ...d, t: await onayla(tamam<Talep>(await kaydet(c.sa, { ...govde(d.t), durum: 'onayda', karar: kararTek(d.a) }))) };
  }
  const satiri = (t: Talep, k: string, q = 0) => { const f = t.teklifler[q]!.fiyatlar.find((x) => x.kalemId === k)!; return [f.vadeGun ?? null, f.teslimSekli ?? null]; };
  const kosulla = (t: Talep, k: string, ek: object, baslikEk: object = {}) =>
    ({ ...govde(t), teklifler: t.teklifler.map((q) => ({ ...q, ...baslikEk, fiyatlar: q.fiyatlar.map((f) => (f.kalemId === k ? { ...f, ...ek } : f)) })) });
  const baslik = (teklifId: string, ek: Record<string, unknown> = {}) => ({
    teklifId, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '', ...ek,
  });
  const pay = (kalemId: string, teklifId: string, miktar: string, birimFiyat: string, ek: Record<string, unknown> = {}) =>
    ({ kalemId, teklifId, miktar, birimFiyat, beklenenTeslim: null, notlar: '', ...ek });
  const siparisVer = (kim: string, t: Talep, siparisler: unknown[], paylar: unknown[], gerekce = '') =>
    istek(kim, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`, { siparisler, paylar, gerekce, surum: t.surum });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_kalem_vadesi');
    await ortam.sahip.sorgu(FIRMALAR_ONAYLI_BASLAR);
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

  const oku = async (id: string): Promise<Talep> => (await vt().tx((db) => talepOku(db, id)))!;
  async function siparisli(kosul2?: Kosul) {
    const d = await onayli(kosul2);
    const t = tamam<Talep>(await siparisVer(c.sa, d.t, [baslik(d.a)], [pay(d.k1, d.a, '100', '10'), pay(d.k2, d.a, '100', '20')]));
    assert.equal(t.durum, 'siparis_verildi');
    return { ...d, t };
  }
  const plan = async (id: string) => tamam<SiparisTakibiCevabi>(await istek(c.sa, 'GET', `/satin-alma-talepleri/${id}/siparis-takibi`)).siparisler[0]!.odemePlani
    .map((x) => [x.tur, x.vade, x.tutar]);
  const degistir = (t: Talep, a: string, satirEki: Record<string, object> = {}, baslikEk: object = {}) => {
    const sip = t.karar!.siparisler[0]!, q = t.teklifler[0]!;
    return istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/siparis-degistir`, {
      teklifId: a, gerekce: 'ORN gerekçe', teyitKisi: '', teyitTarihi: null, surum: t.surum,
      satirlar: sip.satirlar.map((r) => ({ kalemId: r.kalemId, miktar: r.miktar, birim: r.birim, birimFiyat: q.fiyatlar.find((f) => f.kalemId === r.kalemId)!.birimFiyat,
        beklenenTeslim: r.beklenenTeslim ?? null, notlar: r.notlar ?? '', iptal: false, ...satirEki[r.kalemId] })),
      baslik: { vadeGun: q.vadeGun, kdvOrani: sip.kdvOrani ?? null, teslimYeri: sip.teslimYeri ?? '', tedarikciNotu: '', icNot: '', ...baslikEk },
    });
  };
  const oneriOnayla = async (t: Talep) => tamam<Talep>(await istek(c.mudur, 'POST', `/satin-alma-talepleri/${t.id}/siparis-onerisi-karari`, { sonuc: 'onay', notlar: '', surum: t.surum }));

  test('kalemin koşulu yazılır; alanı yollamayan kayıt silmez, boş gelen genele döndürür, 0 peşin kalır', async () => {
    const { t, k1, k2 } = await degerlendirmede();
    assert.deepEqual([satiri(t, k1), satiri(t, k2)], [[null, null], [60, 'ORN fabrikadan']]);
    const eskiEkran = { ...govde(t), teklifler: t.teklifler.map((q) => ({ ...q, fiyatlar: q.fiyatlar.map(({ vadeGun: _v, teslimSekli: _s, ...f }) => f) })) };
    const bir = tamam<Talep>(await kaydet(c.sa, eskiEkran));
    assert.deepEqual(satiri(bir, k2), [60, 'ORN fabrikadan']);
    const iki = tamam<Talep>(await kaydet(c.sa, kosulla(bir, k2, { vadeGun: 0, teslimSekli: null })));
    assert.deepEqual(satiri(iki, k2), [0, null]);
    assert.deepEqual(satiri(tamam<Talep>(await kaydet(c.sa, kosulla(iki, k2, { vadeGun: null }))), k2), [null, null]);
    assert.equal((await kaydet(c.sa, kosulla(await oku(t.id), k2, { vadeGun: 3651 }))).statusCode, 400);
  });

  test('onaylı teklifte kalemin vadesi kilitlidir; termini ve teslimat türü değişir', async () => {
    const { t, k1, k2 } = await onayli();
    for (const [k, ek] of [[k2, { vadeGun: 90 }], [k2, { vadeGun: null }], [k1, { vadeGun: 0 }]] as const) assert.equal((await kaydet(c.sa, kosulla(t, k, ek))).statusCode, 422);
    const r = tamam<Talep>(await kaydet(c.sa, kosulla(t, k2, { terminGun: 21, teslimSekli: 'ORN nakliyeci' })));
    assert.deepEqual(satiri(r, k2), [60, 'ORN nakliyeci']);
    // Genelle aynı değeri açık yazan ekran değişiklik yapmış sayılmaz.
    assert.deepEqual(satiri(tamam<Talep>(await kaydet(c.sa, kosulla(r, k1, { vadeGun: 30 }))), k1), [null, null]);
  });

  test('bölünen talepte iki parça da kalemin koşulunu taşır; onaylı parçada yalnız termin değişince kayıt geçer', async () => {
    const { t, k1, k2, a } = await degerlendirmede();
    const r = tamam<{ kaynak: Talep; ayrilan: Talep }>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/parcali-onaya-gonder`,
      { ayrilanTalepId: randomUUID(), kalanKalemIdleri: [k1], karar: kararTek(a), surum: t.surum }));
    assert.deepEqual([satiri(r.kaynak, k2), satiri(r.ayrilan, k1)], [[60, 'ORN fabrikadan'], [null, null]]);
    const onayliParca = await onayla(r.kaynak);
    assert.deepEqual(satiri(tamam<Talep>(await kaydet(c.sa, kosulla(onayliParca, k2, { terminGun: 9 }))), k2), [60, 'ORN fabrikadan']);
  });

  test('sipariş verilince plan kalemlerin vadesine bölünür; teslim ve satır günü kendi kalemini oynatır; elle yazılan plan kalır', async () => {
    const { t, k1, k2, a } = await siparisli();
    // 1000 (30 gün) + 2000 (60 gün) + nakliye 100 (30 gün), avans %10, KDV %20: toplam 3720.
    const ilk = [['avans', '2026-11-22', '372'], ['vade', '2027-01-04', '1188'], ['vade', '2027-02-03', '2160']];
    assert.deepEqual(await plan(t.id), ilk);
    const satirNo = new Map(t.karar!.siparisler[0]!.satirlar.map((x) => [x.kalemId, x.id]));
    await ortam!.sahip.sorgu("INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, zaman, kisi_id) VALUES ($1, 1, 100, '2026-12-01T09:00:00Z', $2)", [satirNo.get(k2), yoneticiId]);
    const iki = tamam<Talep>(await degistir(await oku(t.id), a, { [k1]: { beklenenTeslim: '2026-12-10' } }));
    // Nakliye 100: malın üçte ikisi 01.12'de geldi, kalanı siparişin beklenen gününde (05.12).
    assert.deepEqual(await plan(t.id), [['avans', '2026-11-22', '372'], ['vade', '2026-12-31', '72'], ['vade', '2027-01-04', '36'], ['vade', '2027-01-09', '1080'], ['vade', '2027-01-30', '2160']]);
    const elle = [{ tur: 'vade', vade: '2027-03-01', yontem: 'cek', tutar: '3720' }];
    tamam(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/odeme-plani`, { teklifId: a, satirlar: elle, surum: iki.surum }));
    tamam(await degistir(await oku(t.id), a, { [k1]: { beklenenTeslim: '2026-12-12' } }));
    assert.deepEqual(await plan(t.id), [['vade', '2027-03-01', '3720']]);
  });

  test('ayrı vadesi olmayan siparişin planı satır günü değişse de siparişin gününden kurulur', async () => {
    const { t, k1, a } = await siparisli({});
    const beklenen = [['avans', '2026-11-22', '372'], ['vade', '2027-01-04', '3348']];
    assert.deepEqual(await plan(t.id), beklenen);
    tamam(await degistir(t, a, { [k1]: { beklenenTeslim: '2027-02-01' } }));
    assert.deepEqual(await plan(t.id), beklenen);
  });

  test('siparişte kalem vadesi değişince onay istenir, onaylanınca teklife ve plana yazılır; genel vade kendi vadesi olan kaleme dokunmaz', async () => {
    const { t, k1, k2, a } = await siparisli();
    const oneri = tamam<Talep>(await degistir(t, a, { [k1]: { vadeGun: 0 } }));
    assert.deepEqual(oneri.siparisOnerisi?.degisiklik?.onayNedenleri, ['Ödeme şartı: ORN-MIL-20 vade 30 → 0 gün']);
    assert.deepEqual(satiri(oneri, k1), [null, null]);
    const bir = await oneriOnayla(oneri);
    assert.deepEqual([bir.teklifler[0]!.vadeGun, satiri(bir, k1), satiri(bir, k2)], [30, [0, null], [60, 'ORN fabrikadan']]);
    assert.deepEqual(await plan(t.id), [['avans', '2026-11-22', '372'], ['vade', '2026-12-05', '1080'], ['vade', '2027-01-04', '108'], ['vade', '2027-02-03', '2160']]);
    const genel = tamam<Talep>(await degistir(bir, a, {}, { vadeGun: 45 }));
    assert.deepEqual(genel.siparisOnerisi?.degisiklik?.onayNedenleri, ['Ödeme şartı: vade 30 → 45 gün; 2 kalem kendi vadesinde kalır (peşin - 60 gün)']);
    const son = await oneriOnayla(genel);
    assert.deepEqual([son.teklifler[0]!.vadeGun, satiri(son, k1)[0], satiri(son, k2)[0]], [45, 0, 60]);
    // Yalnız teslimat türü onaysız yazılır.
    const tur = tamam<Talep>(await degistir(son, a, { [k1]: { teslimSekli: 'ORN nakliyeci' } }));
    assert.equal(tur.siparisOnerisi, null);
    assert.deepEqual(satiri(tur, k1), [0, 'ORN nakliyeci']);
  });

  test('Sipariş Emri farklı vadeyi ve teslimat türünü satırda yazar; aynı vadede bugünkü metin durur', async () => {
    const kagit = async (id: string) => JSON.stringify(tamam<{ kagit: unknown }>(await istek(c.sa, 'GET', `/satin-alma-talepleri/${id}/belgeler/siparis-emri/kagit?firmaId=${firmaA}`)).kagit);
    const farkli = await kagit((await siparisli()).t.id);
    for (const x of ['%10 avans, kalan kalemlerde yazdığı gibi, nakliye ve masraf 30 gün', 'Vade: 30 gün', 'Vade: 60 gün', 'Teslimat: ORN fabrikadan']) assert.ok(farkli.includes(x), x);
    // Kalemin kendi iskontosu da düşer: 100 x 20, %25 iskonto.
    assert.ok((await kagit((await siparisli({ iskontoYuzdesi: '25' })).t.id)).includes('1.500,00'));
    const ayni = await kagit((await siparisli({})).t.id);
    assert.ok(ayni.includes('%10 avans, kalan 30 gün vade'));
    assert.ok(!ayni.includes('Vade: ') && !ayni.includes('Teslimat: '));
  });

  test('miktarı iki tedarikçiye bölünen ve en az miktarı ihtiyacı aşan kalemde vade payı alınan miktarın tutarıdır', async () => {
    const d = await degerlendirmede();
    const A = d.t.teklifler[0]!;
    const B = { ...teklif(firmaB, 'ORN Tedarik B', []), fiyatlar: [{ kalemId: d.k1, birimFiyat: '10', vadeGun: 90, enAzMiktar: '150' }, { kalemId: d.k2, birimFiyat: '20' }] };
    const iki = tamam<Talep>(await kaydet(c.sa, { ...govde(d.t), teklifler: [A, B] }));
    const b = iki.teklifler.find((q) => q.firmaId === firmaB)!.id;
    const karar = { ...kararTek(d.a), mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: d.k1, teklifId: b }, { kalemId: d.k2, teklifId: d.a }] };
    const o = await onayla(tamam<Talep>(await kaydet(c.sa, { ...govde(iki), durum: 'onayda', karar })));
    const t = tamam<Talep>(await siparisVer(c.sa, o, [baslik(d.a), baslik(b)], [pay(d.k1, b, '150', '10'), pay(d.k2, d.a, '40', '20'), pay(d.k2, b, '60', '20')]));
    assert.equal(t.durum, 'siparis_verildi');
    const takip = tamam<SiparisTakibiCevabi>(await istek(c.sa, 'GET', `/satin-alma-talepleri/${t.id}/siparis-takibi`)).siparisler;
    const satirlar = (teklifId: string) => takip.find((x) => x.teklifId === teklifId)!.odemePlani.map((x) => [x.tur, x.vade, x.tutar]);
    // A: 40 x 20 (60 gün) + nakliye 100 (30 gün), avans %10. B: 150 x 10 (90 gün) + 60 x 20 (30 gün). KDV %20.
    assert.deepEqual(satirlar(d.a), [['avans', '2026-11-22', '108'], ['vade', '2027-01-04', '108'], ['vade', '2027-02-03', '864']]);
    assert.deepEqual(satirlar(b), [['vade', '2027-01-04', '1440'], ['vade', '2027-03-05', '1800']]);
  });

  test('geciken teslim açık kalemlerin en erken gününe bakar; o kalem gelince sıradaki kalemin günü geçer', async () => {
    const d = await onayli();
    const t = tamam<Talep>(await siparisVer(c.sa, d.t, [baslik(d.a, { beklenenTeslim: '2027-01-20' })],
      [pay(d.k1, d.a, '100', '10', { beklenenTeslim: '2026-12-10' }), pay(d.k2, d.a, '100', '20', { beklenenTeslim: '2027-01-20' })]));
    const gunler = async () => {
      const uyari = (await vt().tx((db) => hatirlatmaTalepleriOku(db))).find((x) => x.talepId === t.id)!.siparisler.map((x) => x.beklenenTeslim);
      const takvim = (await vt().tx((db) => takvimSiparisleri(db, '2026-12-01', '2027-02-01'))).filter((x) => x.no === t.karar!.siparisler[0]!.no).map((x) => x.beklenenTeslim);
      return [uyari, takvim];
    };
    assert.deepEqual(await gunler(), [['2026-12-10'], ['2026-12-10']]);
    const k1Satiri = t.karar!.siparisler[0]!.satirlar.find((x) => x.kalemId === d.k1)!.id;
    await ortam!.sahip.sorgu("INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, zaman, kisi_id) VALUES ($1, 2, 100, '2026-12-12T09:00:00Z', $2)", [k1Satiri, yoneticiId]);
    assert.deepEqual(await gunler(), [['2027-01-20'], ['2027-01-20']]);
  });

  test('toplu kayıt iki tedarikçiyi birlikte yazar; sürüm eskiyse ya da biri reddedilirse hiçbiri yazılmaz', async () => {
    const { t, k1, k2 } = await degerlendirmede();
    const b = { ...teklif(firmaB, 'ORN Tedarik B', []), fiyatlar: [{ kalemId: k1, birimFiyat: '9', vadeGun: 45 }] };
    const ikisi = (x: Talep, fiyat: string, ek: object = {}) => ({ ...govde(x), teklifler: [
      { ...x.teklifler[0]!, fiyatlar: x.teklifler[0]!.fiyatlar.map((f) => (f.kalemId === k2 ? { ...f, birimFiyat: fiyat } : f)) },
      { ...b, fiyatlar: b.fiyatlar.map((f) => ({ ...f, ...ek })) }] });
    const fiyatlar = async () => (await oku(t.id)).teklifler.map((q) => q.fiyatlar.map((f) => Number(f.birimFiyat)));
    assert.equal((await kaydet(c.sa, ikisi(t, '18', { vadeGun: 3651 }))).statusCode, 400);
    assert.deepEqual(await fiyatlar(), [[10, 20]]);
    const yeni = tamam<Talep>(await kaydet(c.sa, ikisi(t, '18')));
    assert.deepEqual(await fiyatlar(), [[10, 18], [9]]);
    assert.equal((await kaydet(c.sa, ikisi(t, '15', { birimFiyat: '7' }))).statusCode, 409);
    assert.deepEqual(await fiyatlar(), [[10, 18], [9]]);
    assert.equal(yeni.teklifler[1]!.fiyatlar[0]!.vadeGun, 45);
  });
});
