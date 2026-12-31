import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { FazlaAyrintisiCevabi } from '#paylasilan/sozlesme/fazla.ts';
import type { KmGirisCevabi, KmGirisKaydi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { AcilisCevabi, SiparisTakibiCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import type { SiparisDegerlendirmesi } from '#paylasilan/sozlesme/satin-alma-siparis-degerlendirmesi.ts';
import { kabulAsimiAyrintisi } from '#paylasilan/sozlesme/stok.ts';
import { kablola } from '../../kablolama.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malzemeGelisTarihleri, ortalamaAlisFiyatlari, siparisLogoSonucu, siparisNetTeslimleri } from '../satin-alma/disari.ts';
import { izleriDenetle } from './izler/iz-tam-ortak.test.ts';

// 4829: kalite kararıyla tedarikçiye iade edilen parça siparişe yazılır. "Yenisi beklenir mi" Evet: adet yeniden beklenir; Hayır: sipariş
// tamam kalır, sonra gelen fazladır. Mal kabulden karara kadar gerçek uçlar koşar. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
type Kisi = 'yonetici' | 'alim' | 'mudur' | 'kaliteci' | 'operator';
interface Kalem { katalog: string; malzemeNo: number }
interface Siparis { talepId: string; id: number; teklifId: string; satirlar: number[]; malzemeler: number[] }
interface Ek { kabul?: string; karar?: string; yenisiBeklenir?: boolean; [k: string]: unknown }

describe('4829 iade edilenin yenisi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0, firmaId = 0, sira = 0;
  const cerez = new Map<Kisi, string>();
  const kisiler = new Map<Kisi, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const giris = async (ad: Kisi): Promise<void> => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    cerez.set(ad, String(r.headers['set-cookie']).split(';')[0] ?? '');
  };
  const istek = (ad: Kisi, yontem: 'GET' | 'POST', url: string, payload?: unknown, kimlik: string = randomUUID()): Promise<Cevap> => app.inject({
    method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: { cookie: cerez.get(ad)!, ...(yontem === 'POST' ? { 'istek-kimligi': kimlik } : {}) },
  });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  const ileti = (r: Cevap) => [r.statusCode, (r.json() as { mesaj?: string }).mesaj];
  async function rolluKisi(ad: Kisi, rolKodu: string): Promise<void> {
    const rol = (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]))!.id;
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol);
      for (const r of k.roller) if (r.id !== rol) await rolAl(db, yoneticiId, id, r.id);
      kisiler.set(ad, id);
    });
    await giris(ad);
  }
  async function kalemAc(birimKg: number | null = null): Promise<Kalem> {
    sira += 1;
    const malzemeNo = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, birim_agirlik_kg)
       VALUES ($1, 'hammadde', 'IBK-DNM-', $2, 'aktif', $3, $4, $4, $5) RETURNING no`,
      [`ibk-dnm-${String(sira)}`, sira, JSON.stringify({ id: `ibk-dnm-${String(sira)}`, com: { ad: `Deneme ORN-çubuk ${String(sira)}`, birim: 'adet' } }), yoneticiId, birimKg]))!.no;
    const katalog = randomUUID();
    await o().sahip.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, malzemeNo]);
    return { katalog, malzemeNo };
  }
  const kaydet = (ad: Kisi, t: Record<string, unknown> & { id: string }) => istek(ad, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const govde = ({ no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g }: Talep) => g;
  // Verilen satırlarla tek tedarikçili sipariş; birim fiyat 10, KDV %20, vade teslimden 30 gün.
  async function siparis(satirlar: { miktar: string; birim?: string; birimKg?: number }[], beklenenTeslim = '2099-12-05'): Promise<Siparis> {
    const kartlar: Kalem[] = [];
    for (const x of satirlar) kartlar.push(await kalemAc(x.birimKg ?? null));
    const t = tamam<Talep>(await istek('alim', 'POST', '/satin-alma-talepleri/ac', {
      id: randomUUID(), baslik: 'ORN iade talebi', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2099-12-30', notlar: '', durum: 'taslak', iptalNedeni: '', agirliklar: null,
      kalemler: satirlar.map((x, i) => ({ id: randomUUID(), katalogId: kartlar[i]!.katalog, ad: `ORN-ÇUBUK-${String(i + 1)}`, ozellik: '', miktar: x.miktar, birim: 'adet', kategori: '' })),
      teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi));
    const a = {
      id: randomUUID(), firmaId, tedarikciAdi: 'ORN Tedarik', teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0',
      teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0,
      fiyatlar: t.kalemler.map((k) => ({ kalemId: k.id, birimFiyat: '10' })),
    };
    const deg = tamam<Talep>(await kaydet('alim', { ...govde(t), durum: 'degerlendirme', teklifler: [a] }));
    const onayda = tamam<Talep>(await kaydet('alim', { ...govde(deg), durum: 'onayda', teklifler: [a],
      karar: { mod: 'tek', teklifId: a.id, bolunme: [], gerekce: '', kararVerenKisiId: kisiler.get('alim')!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] } }));
    const son = tamam<Talep>(await kaydet('mudur', { ...govde(onayda), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
    const r = tamam<Talep>(await istek('alim', 'POST', `/satin-alma-talepleri/${son.id}/siparis-ver`, {
      siparisler: [{ teklifId: a.id, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim, vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '' }],
      paylar: t.kalemler.map((k, i) => ({ kalemId: k.id, teklifId: a.id, miktar: satirlar[i]!.miktar, birimFiyat: '10', beklenenTeslim: null, notlar: '' })), gerekce: '', surum: son.surum,
    }));
    const s = r.karar!.siparisler[0]!;
    // Kartın biriminden başka birimle verilmiş siparişler eski kayıtlarda ve Logo'dan alınanlarda vardır; ekrandan verilmez.
    for (const [i, x] of satirlar.entries()) {
      if (x.birim) await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET birim = $2 WHERE talep_id = $1 AND kalem_id = $3', [t.id, x.birim, t.kalemler[i]!.id]);
    }
    const satirId = (kalemId: string) => s.satirlar.find((x) => x.kalemId === kalemId)!.id;
    return { talepId: t.id, id: s.id!, teklifId: a.id, satirlar: t.kalemler.map((k) => satirId(k.id)), malzemeler: kartlar.map((k) => k.malzemeNo) };
  }
  const satir = (s: Siparis, miktar: string, i = 0, siparisMiktari?: string) =>
    ({ malzemeId: s.malzemeler[i]!, miktar, siparisSatirId: s.satirlar[i]!, ...(siparisMiktari === undefined ? {} : { siparisMiktari }) });
  const malKabul = (satirlar: object[], asimOnayi?: object[]) => istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar, ...(asimOnayi ? { asimOnayi } : {}) });
  const asimlar = (r: Cevap) => { const a = kabulAsimiAyrintisi.safeParse((r.json() as { ayrinti?: unknown }).ayrinti); return a.success ? a.data.kabulAsimi : []; };
  const satirIdleri = async (r: Cevap): Promise<number[]> => (await o().sahip.sorgu<{ id: number }>('SELECT id FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1 ORDER BY id',
    [tamam<{ belge: { id: number } }>(r).belge.id])).map((x) => x.id);
  // Kabul edilen lotun mal kabul satırı. Fazlası sorulursa görüldüğü gibi onaylanır.
  const geldi = async (s: Siparis, miktar: string, i = 0, siparisMiktari?: string): Promise<number> => {
    const g = [satir(s, miktar, i, siparisMiktari)];
    const r = await malKabul(g);
    const a = asimlar(r);
    return (await satirIdleri(a.length === 0 ? r : await malKabul(g, a.map((x) => ({ siparisSatirId: x.siparisSatirId, fazla: x.fazla, tekrar: x.tekrar })))))[0]!;
  };
  const kararGovdesi = (id: number, { karar = 'red', ...ek }: Ek) => ({ karar, ncrKimlik: `ncr-ibk-${String(id)}`, ncrNo: `NCR-IBK-${String(id)}`, ciddiyet: 'Minör', not: 'ORN ölçü dışı', ...ek });
  // GKK ile aynı istekte verilen karar.
  const gkkVeRed = (id: number, kabul: string, hatali: string, ek: Ek, ad: Kisi = 'kaliteci', kimlik?: string) =>
    istek(ad, 'POST', `/kalite-merkezi/giris/${String(id)}/gkk`, { kabul, hatali, karar: kararGovdesi(id, ek) }, kimlik);
  const gkk = async (id: number, kabul: string, hatali: string) => tamam<KmGirisCevabi>(await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${String(id)}/gkk`, { kabul, hatali }));
  const karar = (id: number, ek: Ek, kimlik?: string) => istek('kaliteci', 'POST', `/kalite-merkezi/giris/${String(id)}/karar`, kararGovdesi(id, ek), kimlik);
  const net = async (s: Siparis, i = 0): Promise<number> => Number((await o().vt.tx((db) => siparisNetTeslimleri(db, [s.satirlar[i]!]))).get(s.satirlar[i]!));
  const talebi = async (s: Siparis): Promise<Talep> => tamam<AcilisCevabi>(await istek('alim', 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === s.talepId)!;
  const siparisi = async (s: Siparis) => (await talebi(s)).karar!.siparisler[0]!;
  const fazla = (s: Siparis, i = 0) => istek('yonetici', 'GET', `/stok/fazla?siparisSatirId=${String(s.satirlar[i]!)}`).then((r) => tamam<FazlaAyrintisiCevabi>(r));
  const teslimAni = (malKabulSatirId: number, an: string) => o().sahip.tx(async (db) => {
    await db.sorgu('ALTER TABLE satin_alma_teslim DISABLE TRIGGER USER');
    await db.sorgu('UPDATE satin_alma_teslim SET zaman = $2 WHERE mal_kabul_satiri_id = $1', [malKabulSatirId, an]);
    await db.sorgu('ALTER TABLE satin_alma_teslim ENABLE TRIGGER USER');
  });
  const vadeler = async (s: Siparis) => tamam<SiparisTakibiCevabi>(await istek('alim', 'GET', `/satin-alma-talepleri/${s.talepId}/siparis-takibi`))
    .siparisler[0]!.odemePlani.map((x) => [x.vade, Number(x.tutar)]);
  const karne = (s: Siparis, i = 0) => o().sahip.tek<{ gun: string; tam: boolean }>(
    "SELECT teslim_gunu::text AS gun, tam FROM musteri_tedarikci_karne_olayi WHERE kaynak = 'satin-alma' AND anahtar = $1", [`siparis-satiri:${String(s.satirlar[i]!)}`]);
  const bekleyenGelis = async (s: Siparis, i = 0) => (await o().vt.okumaTx((db) => malzemeGelisTarihleri(db, [s.malzemeler[i]!]))).get(s.malzemeler[i]!)?.map((x) => [x.miktar, x.tarih]) ?? [];
  // Reddedilen istekten sonra yazılmamış olması gerekenler: karar, NCR, stok çıkışı, eksi teslim.
  const izler = async (id: number) => (await o().sahip.tek<Record<string, number>>(
    `SELECT (SELECT count(*) FROM kalite_merkezi_giris_karari WHERE mal_kabul_satiri_id = $1 AND asama = 'karar')::int AS karar,
            (SELECT count(*) FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $2)::int AS ncr,
            (SELECT count(*) FROM stok_hareketi h JOIN stok_mal_kabul_satiri m ON m.parti_id = h.parti_id WHERE m.id = $1 AND h.cikis_nedeni = 'tedarikci_iade')::int AS cikis,
            (SELECT count(*) FROM satin_alma_teslim WHERE mal_kabul_satiri_id = $1 AND iade)::int AS iade`, [id, `ncr-ibk-${String(id)}`]))!;
  const YOK = { karar: 0, ncr: 0, cikis: 0, iade: 0 }, HEPSI = { karar: 1, ncr: 1, cikis: 1, iade: 1 };
  const logoyaGitti = (s: Siparis) => { sira += 1; const no = `4829${String(sira)}`; return o().vt.tx((db) => siparisLogoSonucu(db, s.id, { kayitNo: no, satirlar: s.satirlar.map((satirId, i) => ({ satirId, logoSatirRef: `${no}${String(i)}` })) })); };
  const kapat = async (s: Siparis) => tamam(await istek('alim', 'POST', `/satin-alma-talepleri/${s.talepId}/siparis-kapat`, { teklifId: s.teklifId, gerekce: 'ORN gelmeyecek', surum: (await talebi(s)).surum }));

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('km_iade_beklentisi');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    await giris('yonetici');
    await rolluKisi('alim', 'satin_alma');
    await rolluKisi('mudur', 'mudur');
    await rolluKisi('kaliteci', 'kalite');
    await rolluKisi('operator', 'operator');
    firmaId = tamam<{ firma: { id: number } }>(await istek('yonetici', 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Tedarik', tur: 'tedarikci' })).firma.id;
    // Onaylı olmayan tedarikçiye sipariş gerekçe ister (4872 madde 17 a); bu testin konusu o değildir.
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_td_durum (firma_id, durum, kaynak, gerekce, kisi_id) VALUES ($1, 'onayli', 'elle', 'Deneme', $2)", [firmaId, yoneticiId]);
    tamam<Tedarikci>(await istek('alim', 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('IBK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'IBK-KRN', 'karantina' FROM stok_konum WHERE kod = 'KABUL'");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('Evet: 7 nin 3 ü iade edilince siparişte 3 yeniden beklenir; 3 gelince sorulmadan tamamlanır; 5 gelseydi fazlası 2 dir', async () => {
    const s = await siparis([{ miktar: '7' }]);
    const lot = await geldi(s, '7');
    await gkk(lot, '4', '3');
    const kayit = tamam<{ kayitlar: KmGirisKaydi[] }>(await istek('kaliteci', 'GET', '/kalite-merkezi/giris/bekleyenler')).kayitlar.find((x) => x.malKabulSatirId === lot)!;
    assert.deepEqual(kayit.iadeLotu, { siparisMiktari: '7', siparisNeti: '7', lotNeti: '7', lotStogu: '7', birim: 'adet', engel: null });
    const c = tamam<KmGirisCevabi>(await karar(lot, { yenisiBeklenir: true }));
    assert.deepEqual([c.kayit.karar, c.kayit.yenisiBeklenir, c.kayit.iadeLotu], ['red', true, null]);
    assert.equal(JSON.stringify(c).includes('iyat'), false, 'cevapta fiyat yok');
    const h = (await siparisi(s)).satirlar[0]!;
    assert.deepEqual([await net(s), h.teslimAlinan, h.iadeEdilen, (await siparisi(s)).teslimDurumu, (await fazla(s)).ozet, await izler(lot)], [4, '4', '3', 'kismi', null, HEPSI]);
    const uc = await malKabul([satir(s, '5')]);
    assert.deepEqual([uc.statusCode, asimlar(uc).map((x) => Number(x.fazla))], [409, [2]]);
    tamam(await malKabul([satir(s, '3')]));
    assert.deepEqual([await net(s), (await siparisi(s)).teslimDurumu, (await fazla(s)).ozet], [7, 'tamam', null]);
  });

  test('Evet sonrası fazla gelirse pencerede gelen, iade ve getiren kişi ayrı görünür', async () => {
    const s = await siparis([{ miktar: '7' }]);
    const ilk = await geldi(s, '7');
    tamam(await gkkVeRed(ilk, '4', '3', { yenisiBeklenir: true }));
    await geldi(s, '5');
    const a = await fazla(s);
    assert.deepEqual([a.ozet?.istenen, a.ozet?.gerceklesen, a.ozet?.fazla], ['7', '9', '2']);
    assert.deepEqual(a.hareketler.map((h) => [h.tur, Number(h.miktar), h.kisiAd]).sort(), [['iade', 3, 'Deneme kaliteci'], ['teslim', 5, 'Deneme Yönetici'], ['teslim', 7, 'Deneme Yönetici']]);
  });

  test('Hayır: sipariş tamam kalır, seçim kararda görünür; sonra gelen 3 sorulur ve fazladır', async () => {
    const s = await siparis([{ miktar: '7' }]);
    const lot = await geldi(s, '7');
    const c = tamam<KmGirisCevabi>(await gkkVeRed(lot, '4', '3', { yenisiBeklenir: false }));
    assert.deepEqual([c.kayit.yenisiBeklenir, await net(s), (await siparisi(s)).teslimDurumu, await izler(lot)], [false, 7, 'tamam', { ...HEPSI, iade: 0 }]);
    const r = await malKabul([satir(s, '3')]);
    assert.deepEqual([r.statusCode, asimlar(r).map((x) => Number(x.fazla))], [409, [3]]);
  });

  test('siparişten fazla gelen iade edilir: soru yok, fazla kalkar; kabul edilmiş eski fazla sonra gelen için geçmez', async () => {
    const s = await siparis([{ miktar: '7' }]);
    const lot = await geldi(s, '10');
    assert.equal((await fazla(s)).ozet?.durum, 'kabul');
    const c = tamam<KmGirisCevabi>(await gkkVeRed(lot, '7', '3', {}));
    assert.deepEqual([c.kayit.yenisiBeklenir, await net(s), (await fazla(s)).ozet, (await siparisi(s)).satirlar[0]!.iadeBekleme], [null, 7, null, null]);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 8 WHERE id = $1', [s.satirlar[0]!]);
    await geldi(s, '1');
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 7 WHERE id = $1', [s.satirlar[0]!]);
    assert.deepEqual([(await fazla(s)).ozet?.fazla, (await fazla(s)).ozet?.durum], ['1', 'acik']);
  });

  test('7 ye 9 geldi, 3 iade: Evet 1 adet bekletir; Hayır da yalnız siparişi aşan 2 düşer', async () => {
    for (const [yenisiBeklenir, beklenen] of [[true, 6], [false, 7]] as const) {
      const s = await siparis([{ miktar: '7' }]);
      const lot = await geldi(s, '9');
      tamam(await gkkVeRed(lot, '6', '3', { yenisiBeklenir }));
      assert.deepEqual([await net(s), (await fazla(s)).ozet], [beklenen, null], String(yenisiBeklenir));
    }
  });

  test('seçim gönderilmezse 400; siparişsiz girişte, kabulde ve şartlı kabulde seçim gönderilirse 400; reddedilen istek iz bırakmaz', async () => {
    const s = await siparis([{ miktar: '7' }]);
    const lot = await geldi(s, '7');
    const secimsiz = await gkkVeRed(lot, '4', '3', {});
    assert.deepEqual([ileti(secimsiz), (secimsiz.json() as { alan?: string }).alan], [[400, 'İade edilenin yenisi beklenir mi seçilmedi; sayfayı yenileyip yeniden seçin.'], 'yenisiBeklenir']);
    assert.deepEqual([await izler(lot), await net(s)], [YOK, 7]);
    await gkk(lot, '4', '3');
    for (const k of ['kabul', 'sartli_kabul']) assert.equal((await karar(lot, { karar: k, yenisiBeklenir: true })).statusCode, 400, k);
    assert.equal((await karar(lot, {})).statusCode, 400);
    assert.deepEqual(await izler(lot), YOK);
    tamam(await karar(lot, { karar: 'kabul' }));
    assert.equal(await net(s), 7);

    const [diger] = await satirIdleri(await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', aciklama: 'ORN müşteri malı', satirlar: [{ malzemeId: s.malzemeler[0]!, miktar: '5' }] }));
    assert.deepEqual(ileti(await gkkVeRed(diger!, '3', '2', { yenisiBeklenir: false })), [400, 'Siparişe bağlı olmayan girişte yenisi beklenmez.']);
    const c = tamam<KmGirisCevabi>(await gkkVeRed(diger!, '3', '2', {}));
    assert.deepEqual([c.kayit.yenisiBeklenir, c.kayit.iadeLotu], [null, null]);
  });

  test('kalanı kapatılmış siparişte Evet 409 ve hiçbir şey yazılmaz; seçimsiz karar yazılır, cevap uydurulmaz; "Kalanı kapat" iadeden sonra da çalışır', async () => {
    const s = await siparis([{ miktar: '7' }]);
    await logoyaGitti(s);
    const lot = await geldi(s, '5');
    await kapat(s);
    assert.deepEqual(ileti(await gkkVeRed(lot, '3', '2', { yenisiBeklenir: true })), [409, 'Siparişin kalanı kapatılmış; yenisi beklenmez.']);
    assert.deepEqual([await izler(lot), await net(s)], [YOK, 5]);
    const c = tamam<KmGirisCevabi>(await gkkVeRed(lot, '3', '2', {}));
    assert.deepEqual([c.kayit.yenisiBeklenir, await net(s)], [null, 5]);

    const b = await siparis([{ miktar: '7' }]);
    await logoyaGitti(b);
    tamam(await gkkVeRed(await geldi(b, '7'), '4', '3', { yenisiBeklenir: true }));
    await kapat(b);
    assert.deepEqual(await bekleyenGelis(b), []);
    assert.notEqual((await malKabul([satir(b, '3')])).statusCode, 200);
  });

  test('lotun tamamı iade: net tam sıfır; siparişin kalitesi red kalır, karne teslimi ve ortalama fiyattan çıkar, gelecek mal yeniden beklenir', async () => {
    const s = await siparis([{ miktar: '7' }]);
    const lot = await geldi(s, '7');
    tamam(await gkkVeRed(lot, '0', '7', { yenisiBeklenir: true }));
    const x = await siparisi(s);
    assert.deepEqual([await net(s), x.teslimDurumu, x.satirlar[0]!.iadeEdilen, x.kalite, await karne(s)], [0, 'bekleniyor', '7', 'red_iade', null]);
    assert.equal((await bekleyenGelis(s))[0]![0], '7');
    assert.equal((await o().vt.okumaTx((db) => ortalamaAlisFiyatlari(db, [s.malzemeler[0]!]))).get(s.malzemeler[0]!)?.tryBirimFiyat ?? null, null);
    // Yerine gelen lot uygun: eski red siparişte görünmeye devam eder.
    await gkk(await geldi(s, '7'), '7', '0');
    assert.deepEqual([(await siparisi(s)).kalite, (await karne(s))?.tam], ['kismi_sorun', true]);
  });

  test('tamamı iade edilen siparişte satır silinmez, birim değişmez; Logo daki sipariş irsaliyeli gibi kilitlidir', async () => {
    const degistir = async (s: Siparis, ek: object) => {
      const t = await talebi(s);
      const r = t.karar!.siparisler[0]!.satirlar[0]!;
      return ileti(await istek('alim', 'POST', `/satin-alma-talepleri/${s.talepId}/siparis-degistir`, {
        teklifId: s.teklifId, baslik: { vadeGun: 30, kdvOrani: null, teslimYeri: '', tedarikciNotu: '', icNot: '' }, gerekce: 'ORN', teyitKisi: '', surum: t.surum,
        satirlar: [{ kalemId: r.kalemId, miktar: r.miktar, birim: r.birim, birimFiyat: '10', beklenenTeslim: null, notlar: '', iptal: false, ...ek }],
      }));
    };
    const s = await siparis([{ miktar: '7' }]);
    tamam(await gkkVeRed(await geldi(s, '7'), '0', '7', { yenisiBeklenir: true }));
    assert.match(String((await degistir(s, { iptal: true }))[1]), /tedarikçiye iade edildi, teslim kaydı durduğu için satır silinmez/);
    assert.match(String((await degistir(s, { birim: 'kg' }))[1]), /teslim alınmış satırın birimi değişmez/);
    const l = await siparis([{ miktar: '7' }]);
    await logoyaGitti(l);
    tamam(await gkkVeRed(await geldi(l, '7'), '0', '7', { yenisiBeklenir: true }));
    assert.match(String((await degistir(l, { miktar: '9' }))[1]), /irsaliyeli siparişte miktar/);
  });

  test('sipariş kg, stok adet: iade edilen lotun kendi oranıyla çevrilir, öteki lot değişmez; tamamında artık kalmaz; sıfıra yuvarlanan iade teslimi değiştirmez', async () => {
    const s = await siparis([{ miktar: '70', birim: 'kg', birimKg: 10 }]);
    const agir = await geldi(s, '4', 0, '41.3');
    await geldi(s, '3', 0, '28.7');
    tamam(await gkkVeRed(agir, '3', '1', { yenisiBeklenir: true }));
    assert.equal(await net(s), 59.675);
    // Kalan 3 ağır parça 30,975 kg, öteki lot 28,7 kg: 596,75 TL / 6 adet. İade stok biriminde de düşmezse fiyat kayar.
    assert.equal((await o().vt.okumaTx((db) => ortalamaAlisFiyatlari(db, [s.malzemeler[0]!]))).get(s.malzemeler[0]!)?.tryBirimFiyat, '99.4583');
    const kirik = await siparis([{ miktar: '10', birim: 'kg', birimKg: 3.3333 }]);
    const lot = await geldi(kirik, '3');
    tamam(await gkkVeRed(lot, '0', '3', { yenisiBeklenir: true }));
    assert.equal(await net(kirik), 0);
    const ton = await siparis([{ miktar: '1', birim: 'ton' }]);
    const kucuk = await geldi(ton, '1000', 0, '0.01');
    assert.equal(await net(ton), 0.01);
    const c = tamam<KmGirisCevabi>(await gkkVeRed(kucuk, '999', '1', {}));
    assert.deepEqual([c.kayit.yenisiBeklenir, await net(ton), await izler(kucuk)], [null, 0.01, { ...HEPSI, iade: 0 }]);
  });

  test('ödeme vadesi malın geldiği günden: ilk parti iade edilince ikinci partinin vadesi değişmez, yerine gelen kendi gününden başlar', async () => {
    const s = await siparis([{ miktar: '7' }]);
    const ilk = await geldi(s, '4');
    await teslimAni(ilk, '2026-12-01T09:00:00+03:00');
    const ikinci = await geldi(s, '3');
    await teslimAni(ikinci, '2026-12-05T09:00:00+03:00');
    tamam(await gkkVeRed(ilk, '0', '4', { yenisiBeklenir: true }));
    const plan = await vadeler(s);
    assert.deepEqual([plan[0], plan.length, plan.reduce((t, x) => t + Number(x[1]), 0)], [['2027-01-04', 36], 2, 84], '3 adet 5 Aralık tan; kalan 4 beklenen günden');
    assert.deepEqual([await karne(s)], [{ gun: '2026-12-05', tam: false }]);
    const yerine = await geldi(s, '4');
    await teslimAni(yerine, '2026-12-20T09:00:00+03:00');
    await gkk(ikinci, '3', '0');
    assert.equal((await karne(s))?.tam, true);
  });

  test('gecikme iade gününden sayılır: malın hepsi zamanında gelmişse plan ve pano geçmiş termini okumaz; hiç gelmemiş mal varsa termin değişmez', async () => {
    const gec = async (s: Siparis) => { await o().sahip.sorgu("UPDATE satin_alma_siparis SET beklenen_teslim = '2026-12-10' WHERE id = $1", [s.id]); };
    const s = await siparis([{ miktar: '7' }]);
    tamam(await gkkVeRed(await geldi(s, '7'), '4', '3', { yenisiBeklenir: true }));
    await gec(s);
    // İade günü yazıldığı kayıttan okunur; test gece yarısını geçse de aynı günü bekler.
    const [{ gun: iadeGunu }] = await o().sahip.sorgu<{ gun: string }>('SELECT yazilma::date::text AS gun FROM satin_alma_teslim WHERE siparis_satiri_id = $1 AND iade', [s.satirlar[0]!]) as [{ gun: string }];
    assert.deepEqual([await bekleyenGelis(s), (await siparisi(s)).satirlar[0]!.iadeBekleme], [[['3', iadeGunu]], iadeGunu]);
    // Mal kabul, depo işleri, sevkiyat ve plan ekranı açık satırı; satın alma termin takibini okur.
    const ekranlar = async (x: Siparis) => [
      tamam<{ satirlar: { id: number; beklenenTeslim: string | null }[] }>(await istek('yonetici', 'GET', '/stok/acik-siparis-satirlari')).satirlar.find((r) => r.id === x.satirlar[0])?.beklenenTeslim,
      tamam<{ takip: { malzemeNo: number | null; karsilayanTarih: string | null }[] }>(await istek('alim', 'GET', '/satin-alma-tedarik-terminleri')).takip.find((r) => r.malzemeNo === x.malzemeler[0])?.karsilayanTarih,
    ];
    assert.deepEqual(await ekranlar(s), [iadeGunu, iadeGunu]);
    const b = await siparis([{ miktar: '7' }]);
    tamam(await gkkVeRed(await geldi(b, '5'), '3', '2', { yenisiBeklenir: true }));
    await gec(b);
    assert.deepEqual([await bekleyenGelis(b), (await siparisi(b)).satirlar[0]!.iadeBekleme], [[['4', '2026-12-10']], null]);
    assert.deepEqual(await ekranlar(b), ['2026-12-10', '2026-12-10']);
  });

  test('değerlendirme görevi: Evet açık görevi kapatır, yenisi gelince bir kez yeniden açılır; Hayır görevi açık bırakır', async () => {
    const gorevler = async (s: Siparis) => (await o().sahip.sorgu<{ yapildi: boolean }>(
      "SELECT yapildi IS NOT NULL AS yapildi FROM bildirim_kaydi WHERE tur = 'satin-alma.siparis-degerlendirme-bekliyor' AND tekil_anahtar LIKE '%' || $1 ORDER BY id", [String(s.id)])).map((x) => x.yapildi);
    const bekliyor = async (s: Siparis) => tamam<SiparisDegerlendirmesi>(await istek('alim', 'GET', `/satin-alma-siparisleri/${String(s.id)}/degerlendirme`)).bekliyor;
    const s = await siparis([{ miktar: '7' }]);
    const lot = await geldi(s, '7');
    await gkk(lot, '4', '3');
    assert.deepEqual([await bekliyor(s), await gorevler(s)], [true, [false]]);
    tamam(await karar(lot, { yenisiBeklenir: true }));
    assert.deepEqual([await bekliyor(s), await gorevler(s)], [false, [true]]);
    await geldi(s, '3');
    assert.deepEqual([await bekliyor(s), await gorevler(s)], [true, [true, false]]);
    const h = await siparis([{ miktar: '7' }]);
    tamam(await gkkVeRed(await geldi(h, '7'), '4', '3', { yenisiBeklenir: false }));
    assert.deepEqual([await bekliyor(h), await gorevler(h)], [true, [false]]);
  });

  test('aynı isteğin tekrarı tek kayıt; aynı anda iki karardan biri 409; yetkisize 403; kararı verilen belge düzeltilemez', async () => {
    const s = await siparis([{ miktar: '7' }]);
    const lot = await geldi(s, '7');
    await gkk(lot, '4', '3');
    assert.equal((await istek('operator', 'POST', `/kalite-merkezi/giris/${String(lot)}/karar`, kararGovdesi(lot, { yenisiBeklenir: true }))).statusCode, 403);
    const l = await Promise.all([karar(lot, { yenisiBeklenir: true }), karar(lot, { yenisiBeklenir: true })]);
    assert.deepEqual([l.map((x) => x.statusCode).sort(), await net(s), await izler(lot)], [[200, 409], 4, HEPSI]);
    const t = await siparis([{ miktar: '7' }]);
    const ikinci = await geldi(t, '7');
    const kimlik = randomUUID();
    const a = tamam<KmGirisCevabi>(await gkkVeRed(ikinci, '4', '3', { yenisiBeklenir: true }, 'kaliteci', kimlik));
    assert.deepEqual([tamam(await gkkVeRed(ikinci, '4', '3', { yenisiBeklenir: true }, 'kaliteci', kimlik)), await net(t), await izler(ikinci)], [a, 4, HEPSI]);
    const belge = (await o().sahip.tek<{ id: number }>('SELECT mal_kabul_id AS id FROM stok_mal_kabul_satiri WHERE id = $1', [lot]))!.id;
    const d = await istek('yonetici', 'POST', `/stok/mal-kabuller/${String(belge)}/duzelt`, { satirlar: [satir(s, '6')] });
    assert.equal(d.statusCode, 409, d.body);
    assert.deepEqual([await net(s), (await izler(lot)).iade], [4, 1]);
  });

  test('karar ile aynı anda aynı siparişe iki satırlı mal kabul: ikisi de yazılır, net doğru', async () => {
    for (let i = 0; i < 4; i += 1) {
      const s = await siparis([{ miktar: '7' }, { miktar: '7' }]);
      const parti = { parti: { tedarikciPartiNo: `ORN-LOT-${String(i)}` } };
      const [a, b] = await satirIdleri(await malKabul([{ ...satir(s, '4', 0), ...parti }, { ...satir(s, '4', 1), ...parti }]));
      const l = await Promise.all([
        gkkVeRed(a!, '2', '2', { yenisiBeklenir: true }), malKabul([{ ...satir(s, '1', 1), ...parti }, { ...satir(s, '1', 0), ...parti }]), gkkVeRed(b!, '1', '3', { yenisiBeklenir: true }),
      ]);
      assert.deepEqual([l.map((x) => x.statusCode), await net(s, 0), await net(s, 1)], [[200, 200, 200], 3, 2], l.map((x) => x.body).join('\n'));
    }
  });

  test('seçim yalnız Red kararında yazılabilir: GKK satırı ve kabul kararı kısıtla reddedilir; iade teslimi eksi olmak zorunda; eski kararlar boş kalır', async () => {
    const s = await siparis([{ miktar: '7' }]);
    const lot = await geldi(s, '7');
    const sahip = o().sahip;
    await assert.rejects(sahip.sorgu("INSERT INTO kalite_merkezi_giris_karari (mal_kabul_satiri_id, asama, kabul_miktar, hatali_miktar, kisi_id, yenisi_beklenir) VALUES ($1, 'gkk', 4, 3, $2, true)", [lot, yoneticiId]), /kalite_merkezi_giris_karari_yenisi/);
    await assert.rejects(sahip.sorgu("INSERT INTO kalite_merkezi_giris_karari (mal_kabul_satiri_id, asama, karar, ncr_kimlik, ncr_no, kisi_id, yenisi_beklenir) VALUES ($1, 'karar', 'kabul', 'x', 'y', $2, true)", [lot, yoneticiId]), /kalite_merkezi_giris_karari_yenisi/);
    await assert.rejects(sahip.sorgu('INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, kisi_id, iade) VALUES ($1, $2, 1, $3, true)', [s.satirlar[0]!, lot, yoneticiId]), /satin_alma_teslim_iade_eksi/);
    await gkk(lot, '4', '3');
    await sahip.sorgu("INSERT INTO kalite_merkezi_giris_karari (mal_kabul_satiri_id, asama, karar, ncr_kimlik, ncr_no, kisi_id) VALUES ($1, 'karar', 'red', 'ncr-ibk-eski', 'NCR-IBK-ESKI', $2)", [lot, yoneticiId]);
    assert.deepEqual([await net(s), (await siparisi(s)).satirlar[0]!.iadeEdilen, (await siparisi(s)).teslimDurumu], [7, null, 'tamam']);
  });

  test('5364: bu dosyadaki her kayıt yazmasının izi vardır, izi yazan kaydı yazandır', async () => {
    assert.ok(await izleriDenetle(ortam!) > 0);
  });
});
