import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { siparisEmriKagidi, siparisEmriToplami } from '#paylasilan/satin-alma-belgeleri.ts';
import type { MalzemeSecenekleriCevabi, SatinAlmaOzetiCevabi, SiparisTakibiCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { siparisEmriGirdisi } from './belge-pdf.ts';
import { kararTutari, teklifHesabi, type HesapTeklifi } from './hesap-kurallar.ts';
import { ONAYLI_TEKLIF_ILETILERI as ILETI, MASRAF_TASINDI } from './onayli-teklif-kurallar.ts';
import { talepOku } from './servis.ts';
import { siparisOdemeKosullari } from './sorgular.ts';
import { FIRMALAR_ONAYLI_BASLAR, KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 5259: teklifteki masraf iki kutudur. Tedarikçiye ödenen siparişe, belgeye ve ödeme planına girer; başkasına ödenen (ör. gümrükçü)
// yalnız maliyete ve bütçeye. Örnek: mal 120, tedarikçiye 50, başkasına 120 TL.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
type Teklif = Talep['teklifler'][number];
type Kayitli = { t: Talep; k1: string; k2: string; a: string; b: string };
type Degisen = Record<string, unknown>;

describe('satin-alma iki masraf 5259 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0, kararVeren = 0, firmaA = 0, firmaB = 0;
  let KATALOG = '';
  const c = { yonetici: '', sa: '', mudur: '', plan: '' };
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
  const ileti = (r: Cevap) => [r.statusCode, (r.json() as { mesaj?: string }).mesaj];
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<{ id: number; cerez: string }> {
    const id = await vt().tx(async (db) => {
      const rol = (await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]))!;
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, yeni, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, yeni, r.id);
      return yeni;
    });
    return { id, cerez: await giris(kullaniciAdi) };
  }
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (t: Talep, ek: Degisen = {}, cerez = c.sa) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, { ...govde(t), ...ek });
  const oku = async (id: string, cerez = c.sa) => tamam<{ talepler: Talep[] }>(await istek(cerez, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === id)!;

  const kalem = (ad: string, miktar: string) => ({ id: randomUUID(), katalogId: KATALOG, ad, ozellik: '', miktar, birim: 'adet', kategori: '' });
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][], ek: Degisen = {}) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: '2026-12-31', paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0', nakliye: '0',
    digerMasraf: '50', baskaMasraf: '120', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '50', garantiAy: null, teknikUygun: true, notlar: '',
    ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })), ...ek,
  });
  const ONAY = () => ({ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' });

  // K1 10, K2 4 adet. A: 10 ve 5 TL (mal 120); B: 12 ve 4 TL, masrafsız.
  async function degerlendirmede(ek: Degisen = {}): Promise<Kayitli> {
    const kalemler = [kalem('ORN-MIL', '10'), kalem('ORN-PUL', '4')];
    const [k1, k2] = kalemler.map((x) => x.id) as [string, string];
    const a = teklif(firmaA, 'ORN A', [[k1, '10'], [k2, '5']], ek), b = teklif(firmaB, 'ORN B', [[k1, '12'], [k2, '4']], { digerMasraf: '0', baskaMasraf: '0' });
    const t = tamam<Talep>(await istek(c.sa, 'POST', '/satin-alma-talepleri/ac', {
      id: randomUUID(), baslik: 'ORN talep', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'degerlendirme',
      iptalNedeni: '', agirliklar: null, kalemler, teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [],
    } as unknown as TalepGovdesi));
    return { t: tamam<Talep>(await kaydet(t, { teklifler: [a, b] })), k1, k2, a: a.id, b: b.id };
  }
  const karar = (o: Kayitli, bolunmus = false) => ({
    mod: bolunmus ? 'bolunmus' : 'tek', teklifId: bolunmus ? null : o.a, bolunme: bolunmus ? [{ kalemId: o.k1, teklifId: o.a }, { kalemId: o.k2, teklifId: o.b }] : [],
    gerekce: 'ORN', kararVerenKisiId: kararVeren, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [],
  });
  async function onayli(ek: Degisen = {}): Promise<Kayitli> {
    const o = await degerlendirmede(ek);
    const onayda = tamam<Talep>(await kaydet(o.t, { durum: 'onayda', karar: karar(o) }));
    return { ...o, t: tamam<Talep>(await kaydet(onayda, { onaylar: [ONAY()] }, c.mudur)) };
  }
  const siparisVer = async (o: Kayitli): Promise<Kayitli> => ({ ...o, t: tamam<Talep>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${o.t.id}/siparis-ver`, {
    siparisler: [{ teklifId: o.a, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '' }],
    paylar: [[o.k1, '10', '10'], [o.k2, '4', '5']].map(([kalemId, miktar, birimFiyat]) => ({ kalemId, teklifId: o.a, miktar, birimFiyat, beklenenTeslim: null, notlar: '' })),
    gerekce: '', surum: o.t.surum,
  })) });
  const teklifi = (t: Talep, id: string): Teklif => t.teklifler.find((q) => q.id === id)!;
  const teklifle = (t: Talep, id: string, d: Degisen): Degisen => ({ teklifler: t.teklifler.map((q) => (q.id === id ? { ...q, ...d } : q)) });
  // Alanı bilmeyen (sayfası açık kalmış) istemci: iki kutudan yalnız eskisini gönderir.
  const alansiz = (t: Talep): Degisen => ({ teklifler: t.teklifler.map(({ baskaMasraf: _b, ...q }) => q) });
  const kutular = (t: Talep, id: string) => { const q = teklifi(t, id); return [q.digerMasraf, q.baskaMasraf]; };
  const vtdeki = async (o: Kayitli) => (await vt().tx((db) => db.tek<{ d: string; b: string | null; toplam: string }>(
    'SELECT diger_masraf::text AS d, baska_masraf::text AS b, satin_alma_teklif_toplami(talep_id, id)::text AS toplam FROM satin_alma_teklif WHERE talep_id = $1 AND id = $2', [o.t.id, o.a])))!;
  // Göç öncesinden kalan kayıt: masrafın kime ödendiği yazılmamıştır.
  const eskit = (o: Kayitli) => ortam!.sahip.sorgu('UPDATE satin_alma_teklif SET baska_masraf = NULL WHERE talep_id = $1', [o.t.id]);

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_iki_masraf');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(FIRMALAR_ONAYLI_BASLAR);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1), ('satin-alma.dort-goz', 'true', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    ({ cerez: c.sa, id: kararVeren } = await rolluKisi('satinalma', 'satin_alma'));
    c.mudur = (await rolluKisi('mudur', 'mudur')).cerez;
    c.plan = (await rolluKisi('planmuduru', 'planlama_muduru')).cerez;
    const firmaAc = async (ad: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    [firmaA, firmaB] = [await firmaAc('ORN A'), await firmaAc('ORN B')];
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/orn-1/kaydet', {
      kayit: { id: 'orn-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-ORN-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|satin-alma|orn-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    const { malzemeler } = tamam<MalzemeSecenekleriCevabi>(await istek(c.sa, 'GET', '/satin-alma-malzeme-secenekleri?ara=HM-ORN-00001'));
    KATALOG = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', { id: randomUUID(), malzemeNo: malzemeler.find((m) => m.kod === 'HM-ORN-00001')!.no, ozellik: '', notlar: '', takmaAdlari: [], surum: null })).id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('iki kutu yazılır ve okunur; teklifin toplamı ikisini de içerir, ilk toplam ve revizyon da', async () => {
    const o = await degerlendirmede();
    assert.deepEqual(kutular(o.t, o.a), ['50', '120']);
    assert.deepEqual(kutular(await oku(o.t.id), o.a), ['50', '120']);
    assert.deepEqual(await vtdeki(o), { d: '50.0000', b: '120.0000', toplam: '290.0000' });
    assert.equal(teklifi(o.t, o.a).ilkToplam, '290');
    const s = tamam<Talep>(await kaydet(o.t, teklifle(o.t, o.a, { baskaMasraf: '100' })));
    assert.deepEqual([teklifi(s, o.a).ilkToplam, teklifi(s, o.a).revizyon, (await vtdeki(o)).toplam], ['290', 1, '270.0000']);
    // Masrafın kutusu değişince toplam değişmez: pazarlık sayılmaz.
    const tasindi = tamam<Talep>(await kaydet(s, teklifle(s, o.a, { digerMasraf: '150', baskaMasraf: '0' })));
    assert.deepEqual([teklifi(tasindi, o.a).revizyon, kutular(tasindi, o.a)], [1, ['150', '0']]);
    assert.equal((await kaydet(tasindi, teklifle(tasindi, o.a, { baskaMasraf: '-1' }))).statusCode, 400);
  });

  test('eski kayıt: kutu boş okunur, dokunulmadan kaydedilince boş kalır, tutarı aynıdır; alanı bilmeyen ya da boş gönderen saklananı silmez', async () => {
    const eski = await degerlendirmede({ digerMasraf: '170', baskaMasraf: undefined });
    assert.deepEqual(kutular(eski.t, eski.a), ['170', null], 'alanı bilmeyen istemcinin yeni teklifi eski kayıt gibidir');
    assert.deepEqual(await vtdeki(eski), { d: '170.0000', b: null, toplam: '290.0000' });
    const s = tamam<Talep>(await kaydet(eski.t, { baslik: 'ORN yeni başlık' }));
    assert.deepEqual([kutular(s, eski.a), teklifi(s, eski.a).revizyon, await vtdeki(eski)], [['170', null], 0, { d: '170.0000', b: null, toplam: '290.0000' }]);

    const yeni = await degerlendirmede();
    const alansizSon = tamam<Talep>(await kaydet(yeni.t, alansiz(yeni.t)));
    assert.deepEqual(kutular(alansizSon, yeni.a), ['50', '120']);
    const bos = tamam<Talep>(await kaydet(alansizSon, teklifle(alansizSon, yeni.a, { baskaMasraf: null })));
    assert.deepEqual([kutular(bos, yeni.a), (await vtdeki(yeni)).toplam], [['50', '120'], '290.0000']);
  });

  test('fiyat görmeyen kutuyu boş görür; kaydı saklananı değiştirmez', async () => {
    // Cevabın her yerinde aranır: rastgele kimliklerde ve saatte geçemeyecek bir tutar gerekir.
    const o = await degerlendirmede({ baskaMasraf: '48713.29' });
    assert.equal((await vtdeki(o)).toplam, '48883.2900');
    const goruntu = await oku(o.t.id, c.plan);
    assert.ok(goruntu, 'planlama talebi görür');
    assert.deepEqual([teklifi(goruntu, o.a).digerMasraf, teklifi(goruntu, o.a).baskaMasraf], [null, null]);
    assert.doesNotMatch(JSON.stringify(goruntu), /48[.,]?(?:713|883)[.,]29/, 'masraf ve onu içeren toplam başka alanda da görünmez');
    await kaydet(goruntu, { notlar: 'ORN planlama notu' }, c.plan);
    assert.deepEqual(kutular(await oku(o.t.id), o.a), ['50', '48713.29']);
  });

  test('toplam üç yerde aynı: veritabanı, sunucunun hesabı ve kararın tutarı; bölünmüş kararda da (rastgele)', async () => {
    let tohum = 5259;
    const rast = (n: number) => { tohum = (tohum * 48271) % 2147483647; return tohum % n; };
    const para = (n: number) => String(rast(n) / 100);
    const o = await degerlendirmede();
    let t = o.t;
    for (let i = 0; i < 25; i += 1) {
      t = tamam<Talep>(await kaydet(t, teklifle(t, o.a, {
        iskontoYuzdesi: String(rast(40)), nakliye: para(20_000), nakliyeDahil: rast(2) === 0, digerMasraf: para(50_000), baskaMasraf: rast(3) === 0 ? '0' : para(50_000),
        fiyatlar: [{ kalemId: o.k1, birimFiyat: para(90_000) }, { kalemId: o.k2, birimFiyat: para(90_000) }],
      })));
      if (i % 5 === 4) { await eskit(o); t = await oku(o.t.id); }
      const vtToplami = Number((await vtdeki(o)).toplam);
      const kalemler = t.kalemler.map((k) => ({ id: k.id, miktar: k.miktar! }));
      const hesaplar = t.teklifler.map((q) => teklifHesabi(q as HesapTeklifi, kalemler, { kur: () => 1, aylikFaiz: () => 3 }));
      const tek = kararTutari({ mod: 'tek', teklifId: o.a, bolunme: [] }, kalemler, hesaplar)!.tlToplam;
      assert.ok(Math.abs(hesaplar[0]!.toplam - vtToplami) < 1e-6, `${i}: ${hesaplar[0]!.toplam} ${vtToplami}`);
      assert.ok(Math.abs(tek - vtToplami) < 0.006, `${i}: karar ${tek} ${vtToplami}`);
      // Bölünmüşte A'nın kalemi ve A'nın iki masrafı tam, B'nin kalemi: K1 A'dan, K2 B'den (4 x 4).
      const q = teklifi(t, o.a), isk = 1 - Number(q.iskontoYuzdesi) / 100;
      const beklenen = 10 * Number(q.fiyatlar.find((f) => f.kalemId === o.k1)!.birimFiyat) * isk + (q.nakliyeDahil ? 0 : Number(q.nakliye)) + Number(q.digerMasraf) + Number(q.baskaMasraf ?? 0) + 16;
      const bolunmus = kararTutari({ mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: o.k1, teklifId: o.a }, { kalemId: o.k2, teklifId: o.b }] }, kalemler, hesaplar)!.tlToplam;
      assert.ok(Math.abs(bolunmus - beklenen) < 0.006, `${i}: bölünmüş ${bolunmus} ${beklenen}`);
    }
  });

  test('siparişte belge, ödeme planı, avans ve açık sipariş tedarikçiye ödenendir (170); harcama ve onay ikisinin toplamıdır (290)', async () => {
    const ozet = async () => Number(tamam<SatinAlmaOzetiCevabi>(await istek(c.sa, 'GET', '/satin-alma/ozet')).acikSiparisTutari);
    const once = await ozet();
    const o = await siparisVer(await onayli());
    assert.deepEqual(kutular(o.t, o.a), ['50', '120']);
    assert.equal(await ozet() - once, 170);
    const kosul = (await vt().tx((db) => siparisOdemeKosullari(db, o.t.id))).find((x) => x.teklifId === o.a)!;
    assert.equal(Number(kosul.toplam), 170);
    const plan = tamam<SiparisTakibiCevabi>(await istek(c.sa, 'GET', `/satin-alma-talepleri/${o.t.id}/siparis-takibi`)).siparisler.find((x) => x.teklifId === o.a)!.odemePlani;
    assert.deepEqual(plan.map((x) => Number(x.tutar)), [102, 102], '170 ve %20 KDV: avans %50');

    const ayar = { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '', teslimYeri: '', kdvOrani: '20', sartname: '', genelSartlar: [] };
    const girdi = async () => siparisEmriGirdisi((await vt().tx((db) => talepOku(db, o.t.id)))!, firmaA, ayar, { unvan: 'ORN Kurum', eposta: '' }, { ad: 'ORN', eposta: '' });
    const belge = await girdi();
    assert.deepEqual([belge.digerMasraf, siparisEmriToplami(belge)], [50, { satirlar: [{ tutar: 100 }, { tutar: 20 }], ara: 170, kdv: 34, genel: 204 }]);
    const kagit = JSON.stringify(siparisEmriKagidi(belge, ayar, null));
    assert.ok(kagit.includes('Diğer masraf') && !kagit.includes('290'), 'başkasına ödenen belgede yazmaz');

    // Eski kayıtta masrafın kime ödendiği bilinmez: belge bugünkü gibi yalnız malı yazar, ödeme planı masrafı içerir.
    await ortam!.sahip.sorgu('UPDATE satin_alma_teklif SET diger_masraf = 170, baska_masraf = NULL WHERE talep_id = $1 AND id = $2', [o.t.id, o.a]);
    const eski = await girdi();
    assert.deepEqual([eski.digerMasraf, siparisEmriToplami(eski).ara], [null, 120]);
    assert.equal(Number((await vt().tx((db) => siparisOdemeKosullari(db, o.t.id))).find((x) => x.teklifId === o.a)!.toplam), 290);
  });

  test('onaylı kararda masrafın kime ödendiği düzeltilir, toplamı değişmez; geçmişe tutarsız yazılır', async () => {
    const o = await onayli({ digerMasraf: '170', baskaMasraf: undefined });
    assert.deepEqual(kutular(o.t, o.a), ['170', null]);
    for (const [d, b] of [['50', '121'], ['50', '119'], ['170', '1'], ['171', '0']] as const) {
      assert.deepEqual(ileti(await kaydet(o.t, teklifle(o.t, o.a, { digerMasraf: d, baskaMasraf: b }))), [422, ILETI.onayli], `${d}/${b}`);
    }
    const s = tamam<Talep>(await kaydet(o.t, teklifle(o.t, o.a, { digerMasraf: '50', baskaMasraf: '120' })));
    assert.deepEqual([s.durum, kutular(s, o.a), s.onaylar.length, teklifi(s, o.a).revizyon], ['onayda', ['50', '120'], 1, 0]);
    const gecmis = s.hareketler.filter((h) => h.metin === MASRAF_TASINDI);
    assert.deepEqual([gecmis.length, gecmis[0]?.kisiId], [1, kararVeren]);
    // Aynı kayıt yinelenince ya da masraf değişmeyince satır eklenmez; onay sürer ve sipariş verilir.
    const yine = tamam<Talep>(await kaydet(s, { baslik: 'ORN başlık' }));
    assert.equal(yine.hareketler.filter((h) => h.metin === MASRAF_TASINDI).length, 1);
    const sip = await siparisVer({ ...o, t: yine });
    assert.equal(sip.t.durum, 'siparis_verildi');
  });

  test('verilmiş siparişte iki kutu da kilitlidir; alanı göndermeyen kayıt ve onay geçer', async () => {
    const o = await degerlendirmede();
    const onayda = tamam<Talep>(await kaydet(o.t, { durum: 'onayda', karar: karar(o) }));
    // Onaycının sayfası alanı bilmiyor: onay geçer, saklanan kalır.
    const onaylandi = tamam<Talep>(await kaydet(onayda, { ...alansiz(onayda), onaylar: [ONAY()] }, c.mudur));
    assert.deepEqual([onaylandi.onaylar.length, kutular(onaylandi, o.a)], [1, ['50', '120']]);
    const { t } = await siparisVer({ ...o, t: onaylandi });
    for (const ek of [{ digerMasraf: '49', baskaMasraf: '121' }, { digerMasraf: '170', baskaMasraf: '0' }, { baskaMasraf: '121' }, { digerMasraf: '51' }]) {
      assert.deepEqual(ileti(await kaydet(t, teklifle(t, o.a, ek))), [422, ILETI.sipariste], JSON.stringify(ek));
    }
    const s = tamam<Talep>(await kaydet(t, alansiz(t)));
    assert.deepEqual([kutular(s, o.a), s.hareketler.some((h) => h.metin === MASRAF_TASINDI)], [['50', '120'], false]);
  });

  test('masraf seçilen teklifle kaynakta kalır, ayrılan talepte iki kutu da sıfırlanır; eski kayıtta boş boş kalır', async () => {
    for (const eski of [false, true]) {
      const o = await degerlendirmede();
      if (eski) await eskit(o);
      const t = await oku(o.t.id);
      const r = tamam<{ kaynak: Talep; ayrilan: Talep }>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/parcali-onaya-gonder`, {
        ayrilanTalepId: randomUUID(), kalanKalemIdleri: [o.k2], karar: karar(o), surum: t.surum,
      }));
      const q = r.ayrilan.teklifler.find((x) => x.firmaId === firmaA)!;
      assert.deepEqual([q.digerMasraf, q.baskaMasraf, kutular(r.kaynak, o.a)], ['0', eski ? null : '0', ['50', eski ? null : '120']]);
    }
  });
});
