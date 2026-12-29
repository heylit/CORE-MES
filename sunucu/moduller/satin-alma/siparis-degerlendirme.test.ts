import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { AcilisCevabi, MalzemeSecenekleriCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import type { SiparisDegerlendirmesi } from '#paylasilan/sozlesme/satin-alma-siparis-degerlendirmesi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { BILDIRIM_TURLERI } from '#paylasilan/sozlesme/bildirim.ts';
import { siparisAnlikPuanlari, siparisLogoSonucu, teslimDuzeltmesiniBitir, teslimIsle, teslimleriGeriAl } from './disari.ts';
import { degerlendirilmisSiparisVar, siparisiLogodanIsaretle } from './sorgular.ts';
import { FIRMALAR_ONAYLI_BASLAR, KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 4509 D2: sipariş değerlendirmesi uçları (gerçek PostgreSQL): bekliyor koşulları, puan, düzeltme ve sürüm, retler, yetki, Geçmiş, anlık puan.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
const HEPSI = { fiyat: true, vade: true, termin: true, kalite: true, dfYok: true };

describe('satin-alma sipariş değerlendirmesi 4509 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '', finans: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
  let KATALOG = '';
  let malKabul = 450900;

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

  // Satın almanın verdiği tek sipariş: K1 10 adet, K2 4 adet; termin uzak (öneri saate bağlı kalmasın).
  async function siparisli(): Promise<{ t: Talep; id: number; satirlar: number[] }> {
    const g = {
      id: randomUUID(), baslik: 'ORN değerlendirme talebi', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2099-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const [k1, k2] = t.kalemler.map((k) => k.id) as [string, string];
    const a = {
      id: randomUUID(), firmaId: firmaA, tedarikciAdi: 'ORN Tedarik A', teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0',
      nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
      notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: k1, birimFiyat: '10' }, { kalemId: k2, birimFiyat: '5' }],
    };
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: [a] }));
    const onayda = tamam<Talep>(await kaydet(c.sa, {
      ...govde(deg), durum: 'onayda', teklifler: [a],
      karar: { mod: 'tek', teklifId: a.id, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    }));
    const son = tamam<Talep>(await kaydet(c.mudur, { ...govde(onayda), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
    const r = tamam<Talep>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${son.id}/siparis-ver`, {
      siparisler: [{ teklifId: a.id, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2099-12-05', vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '' }],
      paylar: [k1, k2].map((kalemId, i) => ({ kalemId, teklifId: a.id, miktar: i === 0 ? '10' : '4', birimFiyat: i === 0 ? '10' : '5', beklenenTeslim: null, notlar: '' })),
      gerekce: '', surum: son.surum,
    }));
    const sip = r.karar!.siparisler[0]!;
    return { t: r, id: sip.id!, satirlar: sip.satirlar.map((x) => x.id) };
  }
  const depocu = (): Kullanici => ({ id: kisi.satinalma!, ad: 'Deneme depo', islemler: [] });
  const teslimEt = (siparisSatirId: number, miktar: string) =>
    vt().tx((db) => teslimIsle(db, depocu(), { siparisSatirId, miktar, malKabulSatirId: ++malKabul }));
  const geriAl = (malKabulSatirId: number) => vt().tx(async (db) => teslimDuzeltmesiniBitir(db, depocu(), await teslimleriGeriAl(db, depocu(), [malKabulSatirId])));
  // Kalanı kapatma yalnız Logo'ya gitmiş siparişte: Logo sonucu doğrudan yazılır.
  let logoNo = 45090;
  const logoyaGitti = (id: number, satirlar: number[]) => {
    const kayitNo = String(++logoNo);
    return vt().tx((db) => siparisLogoSonucu(db, id, { kayitNo, satirlar: satirlar.map((satirId, i) => ({ satirId, logoSatirRef: `${kayitNo}${i}` })) }));
  };
  const kapat = async (t: Talep, gerekce: string) => {
    const surum = (await ortam!.sahip.tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [t.id]))!.surum;
    return istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/siparis-kapat`, { teklifId: t.karar!.siparisler[0]!.teklifId, gerekce, surum });
  };
  const oku = (cerez: string, id: number) => istek(cerez, 'GET', `/satin-alma-siparisleri/${id}/degerlendirme`);
  const degerlendir = (cerez: string, id: number, g: Record<string, unknown>) =>
    istek(cerez, 'POST', `/satin-alma-siparisleri/${id}/degerlendir`, { olcutler: HEPSI, notlar: '', surum: null, ...g });
  const hareketler = async (talepId: string): Promise<string[]> => (await ortam!.sahip.sorgu<{ metin: string }>(
    'SELECT metin FROM satin_alma_hareket WHERE talep_id = $1 ORDER BY zaman, id', [talepId])).map((r) => r.metin);
  const kayitSayisi = async (id: number): Promise<number> =>
    Number((await ortam!.sahip.tek<{ n: string }>('SELECT count(*) AS n FROM satin_alma_siparis_degerlendirmesi WHERE siparis_id = $1', [id]))!.n);

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_siparis_degerlendirme');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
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
    c.finans = await rolluKisi('finans', 'muhasebe_finans');
    const firmaAc = async (ad: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firmaAc('ORN Tedarik A');
    firmaB = await firmaAc('ORN Tedarik B');
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/sa-dg-1/kaydet', {
      kayit: { id: 'sa-dg-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-SDG-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|satin-alma|sa-dg-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    const malzeme = tamam<MalzemeSecenekleriCevabi>(await istek(c.sa, 'GET', '/satin-alma-malzeme-secenekleri?ara=HM-SDG-00001')).malzemeler.find((m) => m.kod === 'HM-SDG-00001')!.no;
    KATALOG = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: malzeme, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('tam teslim: bekliyor ve öneri dolu; puan sunucuda; düzeltme eski ve yeni puanla Geçmiş\'e; eski sürüm 409', async () => {
    const { t, id, satirlar } = await siparisli();
    assert.equal(tamam<SiparisDegerlendirmesi>(await oku(c.sa, id)).bekliyor, false, 'teslimsiz sipariş beklemez');
    for (const r of satirlar) await teslimEt(r, r === satirlar[0] ? '10' : '4');
    const d = tamam<SiparisDegerlendirmesi>(await oku(c.sa, id));
    assert.deepEqual([d.bekliyor, d.kayit, d.oneri.termin], [true, null, true]);
    // İstemcinin gönderdiği puan yok sayılmaz, reddedilir (gövde sıkı).
    assert.equal((await degerlendir(c.sa, id, { puan: 100 })).statusCode, 400);
    assert.deepEqual(tamam(await degerlendir(c.sa, id, {})), { puan: 100, surum: 1 });
    const d2 = tamam<SiparisDegerlendirmesi>(await oku(c.sa, id));
    assert.deepEqual([d2.bekliyor, d2.kayit?.puan, d2.kayit?.degerlendirenAdi, d2.kayit?.surum], [false, 100, 'Deneme satinalma', 1]);
    assert.deepEqual(tamam(await degerlendir(c.sa, id, { olcutler: { ...HEPSI, fiyat: false, termin: false }, notlar: '  ORN fiyat yüksek, geç geldi ', surum: 1 })), { puan: 55, surum: 2 });
    const d3 = tamam<SiparisDegerlendirmesi>(await oku(c.sa, id));
    assert.deepEqual([d3.kayit?.fiyat, d3.kayit?.termin, d3.kayit?.notlar], [false, false, 'ORN fiyat yüksek, geç geldi']);
    const h = await hareketler(t.id);
    assert.ok(h.some((x) => /değerlendirildi: puan 100$/.test(x)), h.join('\n'));
    assert.ok(h.some((x) => /değerlendirmesi düzeltildi: puan 100 -> 55$/.test(x)), h.join('\n'));
    assert.equal((await degerlendir(c.sa, id, { surum: 1 })).statusCode, 409, 'eski sürüm');
    assert.equal((await degerlendir(c.sa, id, { surum: null })).statusCode, 409, 'var olan kayda yeni kayıt');
    assert.equal(tamam<SiparisDegerlendirmesi>(await oku(c.sa, id)).kayit?.puan, 55);
  });

  test('retler: ölçüt eksik ve 2000 üstü not 400 (şema), Uygun değil ve boş not 422 (kural); kayıt yazılmaz', async () => {
    const { id, satirlar } = await siparisli();
    for (const r of satirlar) await teslimEt(r, r === satirlar[0] ? '10' : '4');
    const { dfYok: _d, ...eksik } = HEPSI;
    assert.equal((await degerlendir(c.sa, id, { olcutler: eksik })).statusCode, 400);
    const r = await degerlendir(c.sa, id, { olcutler: { ...HEPSI, kalite: false }, notlar: '   ' });
    assert.equal(r.statusCode, 422);
    assert.match(r.body, /not yazılır/);
    assert.equal((await degerlendir(c.sa, id, { olcutler: { ...HEPSI, kalite: false }, notlar: 'x'.repeat(2001) })).statusCode, 400);
    assert.equal(await kayitSayisi(id), 0);
    // Hepsi Uygun değil: puan 0, değerlendirilmiştir.
    assert.deepEqual(tamam(await degerlendir(c.sa, id, { olcutler: { fiyat: false, vade: false, termin: false, kalite: false, dfYok: false }, notlar: 'ORN hepsi sorunlu' })), { puan: 0, surum: 1 });
  });

  test('kısmi teslim beklemez; kalanı kapatılınca bekler; teslimsiz kapanış beklemez ve değerlendirilemez', async () => {
    const kismi = await siparisli();
    await teslimEt(kismi.satirlar[0]!, '4');
    assert.equal(tamam<SiparisDegerlendirmesi>(await oku(c.sa, kismi.id)).bekliyor, false);
    await logoyaGitti(kismi.id, kismi.satirlar);
    tamam(await kapat(kismi.t, 'ORN kalan gelmeyecek'));
    assert.equal(tamam<SiparisDegerlendirmesi>(await oku(c.sa, kismi.id)).bekliyor, true);

    const bos = await siparisli();
    await logoyaGitti(bos.id, bos.satirlar);
    tamam(await kapat(bos.t, 'ORN vazgeçildi'));
    assert.equal(tamam<SiparisDegerlendirmesi>(await oku(c.sa, bos.id)).bekliyor, false);
    const r = await degerlendir(c.sa, bos.id, {});
    assert.equal(r.statusCode, 422);
    assert.match(r.body, /Teslim alınmamış/);
  });

  test('iptal edilen talebin siparişi beklemez ve değerlendirilemez; olmayan sipariş 404', async () => {
    const { t, id, satirlar } = await siparisli();
    for (const r of satirlar) await teslimEt(r, r === satirlar[0] ? '10' : '4');
    await ortam!.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'ORN vazgeçildi' WHERE id = $1", [t.id]);
    assert.equal(tamam<SiparisDegerlendirmesi>(await oku(c.sa, id)).bekliyor, false);
    const r = await degerlendir(c.sa, id, {});
    assert.equal(r.statusCode, 422);
    assert.match(r.body, /İptal edilen/);
    assert.equal(await kayitSayisi(id), 0);
    assert.equal((await oku(c.sa, 2147483000)).statusCode, 404);
    assert.equal((await degerlendir(c.sa, 2147483000, {})).statusCode, 404);
  });

  test('yetki: okuyan görür, yazamaz; talep eden ne görür ne yazar', async () => {
    const { id, satirlar } = await siparisli();
    for (const r of satirlar) await teslimEt(r, r === satirlar[0] ? '10' : '4');
    assert.equal(tamam<SiparisDegerlendirmesi>(await oku(c.finans, id)).bekliyor, true);
    assert.equal((await degerlendir(c.finans, id, {})).statusCode, 403);
    assert.equal((await oku(c.talep, id)).statusCode, 403);
    assert.equal((await degerlendir(c.talep, id, {})).statusCode, 403);
    assert.equal(await kayitSayisi(id), 0);
  });

  test('aynı anda iki ilk kayıt: biri yazar, öteki 409', async () => {
    const { id, satirlar } = await siparisli();
    for (const r of satirlar) await teslimEt(r, r === satirlar[0] ? '10' : '4');
    const kodlar = (await Promise.all([degerlendir(c.sa, id, {}), degerlendir(c.sa, id, { olcutler: { ...HEPSI, vade: false }, notlar: 'ORN vade kısa' })])).map((r) => r.statusCode).sort();
    assert.deepEqual(kodlar, [200, 409]);
    assert.equal(await kayitSayisi(id), 1);
  });

  test('teslim geri alınınca değerlendirme kalır, yeniden bekliyor olmaz; değerlendirilmiş sipariş kararla silinmek istenirse yakalanır', async () => {
    const { t, id, satirlar } = await siparisli();
    await teslimEt(satirlar[0]!, '10');
    await teslimEt(satirlar[1]!, '4');
    tamam(await degerlendir(c.sa, id, {}));
    await geriAl(malKabul);
    const d = tamam<SiparisDegerlendirmesi>(await oku(c.sa, id));
    assert.deepEqual([d.bekliyor, d.kayit?.puan], [false, 100]);
    const teklifId = t.karar!.siparisler[0]!.teklifId;
    assert.equal(await vt().tx((db) => degerlendirilmisSiparisVar(db, t.id, [])), true, 'sipariş silinecekse yakalanır');
    assert.equal(await vt().tx((db) => degerlendirilmisSiparisVar(db, t.id, [teklifId])), false, 'sipariş kalıyorsa engel yok');
  });

  test('Logo\'dan alınan sipariş tam teslimde beklemez; elle değerlendirilebilir', async () => {
    const { t, id, satirlar } = await siparisli();
    const teklifId = t.karar!.siparisler[0]!.teklifId;
    // Logo'dan alınan sipariş Logo kuyruğuna hiç girmemiştir.
    await ortam!.sahip.sorgu('UPDATE satin_alma_siparis SET logo_gonderim_durumu = NULL WHERE id = $1', [id]);
    assert.notEqual(await vt().tx((db) => siparisiLogodanIsaretle(db, t.id, teklifId, '45099', [])), null);
    for (const r of satirlar) await teslimEt(r, r === satirlar[0] ? '10' : '4');
    assert.equal(tamam<SiparisDegerlendirmesi>(await oku(c.sa, id)).bekliyor, false);
    assert.deepEqual(tamam(await degerlendir(c.sa, id, {})), { puan: 100, surum: 1 });
  });

  // Bölünmüş karar: K1 B'den, K2 A'dan; iki sipariş kayıtla verilir (onaylı karar, siparisler kaydet ile).
  async function bolunmus(): Promise<{ t: Talep; a: string; b: string }> {
    const g = {
      id: randomUUID(), baslik: 'ORN bölünmüş talep', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2099-12-30', notlar: '', durum: 'degerlendirme',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.sa, 'POST', '/satin-alma-talepleri/ac', g));
    const [k1, k2] = t.kalemler.map((k) => k.id) as [string, string];
    const teklif = (firmaId: number, ad: string, f1: string, f2: string) => ({
      id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0',
      nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
      notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: k1, birimFiyat: f1 }, { kalemId: k2, birimFiyat: f2 }],
    });
    const a = teklif(firmaA, 'ORN Tedarik A', '10', '5');
    const b = teklif(firmaB, 'ORN Tedarik B', '9', '6');
    const onayda = tamam<Talep>(await kaydet(c.sa, {
      ...govde(t), durum: 'onayda', teklifler: [a, b],
      karar: { mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: k1, teklifId: b.id }, { kalemId: k2, teklifId: a.id }], gerekce: 'ORN kalem bazlı fiyat',
        kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    }));
    const onayli = tamam<Talep>(await kaydet(c.mudur, { ...govde(onayda), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
    const s = tamam<Talep>(await kaydet(c.sa, {
      ...govde(onayli), durum: 'siparis_verildi',
      karar: { ...onayli.karar!, siparisler: [
        { teklifId: a.id, siparisNo: 'ORN-SA-A', siparisTarihi: '2026-11-07', beklenenTeslim: '2099-10-20' },
        { teklifId: b.id, siparisNo: 'ORN-SA-B', siparisTarihi: '2026-11-08', beklenenTeslim: '2099-10-20' },
      ] },
    }));
    return { t: s, a: a.id, b: b.id };
  }
  const siparissiz = (t: Talep, dusen: string) => ({ ...govde(t), karar: { ...t.karar!, siparisler: t.karar!.siparisler.filter((x) => x.teklifId !== dusen).map((x) => ({
    teklifId: x.teklifId, siparisNo: x.siparisNo, siparisTarihi: x.siparisTarihi, beklenenTeslim: x.beklenenTeslim })) } });
  const talepSurumu = async (id: string): Promise<number> => (await ortam!.sahip.tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE id = $1', [id]))!.surum;

  test('karar kaydı değerlendirilmiş siparişi düşürmek isterse 409 ve iletisi; sipariş ve değerlendirme yerinde; değerlendirilmemiş sipariş düşer', async () => {
    const { t, a, b } = await bolunmus();
    const sipA = t.karar!.siparisler.find((x) => x.teklifId === a)!.id!;
    // Teslimli sipariş karardan düşmez (ayrı kural); ön denetimi yalıtmak için değerlendirme kaydı doğrudan yazılır.
    await ortam!.sahip.sorgu(`INSERT INTO satin_alma_siparis_degerlendirmesi (siparis_id, fiyat, vade, termin, kalite, df_yok, puan, notlar, degerlendiren_kisi_id, zaman)
      VALUES ($1, true, true, true, true, true, 100, '', $2, now())`, [sipA, kisi.satinalma!]);
    const red = await kaydet(c.sa, { ...siparissiz(t, a), surum: await talepSurumu(t.id) });
    assert.equal(red.statusCode, 409, red.body);
    assert.match(red.body, /Değerlendirilmiş sipariş silinemez/);
    assert.equal(await kayitSayisi(sipA), 1);
    assert.equal((await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM satin_alma_siparis WHERE id = $1', [sipA]))!.n, 1);
    const tamamlanan = tamam<Talep>(await kaydet(c.sa, { ...siparissiz(t, b), surum: await talepSurumu(t.id) }));
    assert.deepEqual(tamamlanan.karar!.siparisler.map((x) => x.teklifId), [a], 'değerlendirilmemiş sipariş düşer');
  });

  test('grup siparişinin üyeleri ayrı değerlendirilir: ayrı kayıt, ayrı puan', async () => {
    const x = await siparisli();
    const y = await siparisli();
    tamam(await istek(c.sa, 'POST', '/satin-alma-siparis-gruplari', { id: randomUUID(), siparisIdleri: [x.id, y.id] }));
    const grup = await ortam!.sahip.sorgu<{ g: string | null }>('SELECT grup_id AS g FROM satin_alma_siparis WHERE id = ANY($1::int[])', [[x.id, y.id]]);
    assert.ok(grup.every((r) => r.g !== null && r.g === grup[0]!.g), 'iki sipariş aynı grupta');
    for (const s of [x, y]) for (const r of s.satirlar) await teslimEt(r, r === s.satirlar[0] ? '10' : '4');
    assert.deepEqual([(await oku(c.sa, x.id)).json<SiparisDegerlendirmesi>().bekliyor, (await oku(c.sa, y.id)).json<SiparisDegerlendirmesi>().bekliyor], [true, true]);
    assert.deepEqual(tamam(await degerlendir(c.sa, x.id, {})), { puan: 100, surum: 1 });
    assert.deepEqual(tamam(await degerlendir(c.sa, y.id, { olcutler: { ...HEPSI, kalite: false }, notlar: 'ORN yüzey sorunu' })), { puan: 65, surum: 1 });
    assert.deepEqual([tamam<SiparisDegerlendirmesi>(await oku(c.sa, x.id)).kayit?.puan, tamam<SiparisDegerlendirmesi>(await oku(c.sa, y.id)).kayit?.puan], [100, 65]);
    assert.deepEqual([await kayitSayisi(x.id), await kayitSayisi(y.id)], [1, 1]);
  });

  // 4509 D3: değerlendirme görevi (bildirim) ve e-postası.
  const gorev = (siparisId: number) => ortam!.sahip.sorgu<{ kisi: string; baslik: string; yapildi: boolean }>(
    `SELECT k.kullanici_adi AS kisi, b.baslik, b.yapildi IS NOT NULL AS yapildi FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id
      WHERE b.tur = 'satin-alma.siparis-degerlendirme-bekliyor' AND b.tekil_anahtar = $1 ORDER BY 1, b.id`, [`satin-alma.siparis-degerlendirme-bekliyor:${siparisId}`]);
  const tamTeslim = async (s: { satirlar: number[] }) => { for (const r of s.satirlar) await teslimEt(r, r === s.satirlar[0] ? '10' : '4'); };

  test('D3: tam teslimde kararı veren satın almacıya tek görev (başlıkta yalnız sipariş no); değerlendirilince kapanır; tür varsayılanı ekran ve e-posta açık', async () => {
    assert.deepEqual(BILDIRIM_TURLERI['satin-alma.siparis-degerlendirme-bekliyor'].varsayilan, { mesaj: true, eposta: true });
    const s = await siparisli();
    const no = s.t.karar!.siparisler[0]!.no!;
    await teslimEt(s.satirlar[0]!, '10');
    assert.deepEqual(await gorev(s.id), [], 'kısmi teslimde görev yok');
    await teslimEt(s.satirlar[1]!, '4');
    assert.deepEqual(await gorev(s.id), [{ kisi: 'satinalma', baslik: `${no}: sipariş değerlendirme bekliyor`, yapildi: false }]);
    tamam(await degerlendir(c.sa, s.id, {}));
    assert.deepEqual((await gorev(s.id)).map((x) => x.yapildi), [true]);
  });

  test('D3: teslim geri alınınca (tam -> kısmi) görev kapanır, yeniden tamamlanınca yeni görev açılır; aynı bekleyişte ikinci görev açılmaz', async () => {
    const s = await siparisli();
    await teslimEt(s.satirlar[0]!, '10');
    await teslimEt(s.satirlar[1]!, '4');
    const geriAlinan = malKabul;
    assert.equal((await gorev(s.id)).length, 1);
    await geriAl(geriAlinan);
    assert.deepEqual((await gorev(s.id)).map((x) => x.yapildi), [true]);
    await teslimEt(s.satirlar[1]!, '4');
    assert.deepEqual((await gorev(s.id)).map((x) => x.yapildi), [true, false]);
    // Kişi görevi okudu ama değerlendirmedi: bekleyen siparişe gelen yeni teslim görevi yeniden açmaz.
    await ortam!.sahip.sorgu("UPDATE bildirim_kaydi SET okundu = now() WHERE tur = 'satin-alma.siparis-degerlendirme-bekliyor' AND tekil_anahtar = $1 AND yapildi IS NULL",
      [`satin-alma.siparis-degerlendirme-bekliyor:${s.id}`]);
    await teslimEt(s.satirlar[1]!, '1');
    assert.equal((await gorev(s.id)).length, 2, 'aynı bekleyişte ikinci görev açılmaz');
  });

  test('D3: kalanı kapatılınca görev açılır; talep iptal edilince açık görev kapanır', async () => {
    const s = await siparisli();
    await teslimEt(s.satirlar[0]!, '4');
    await logoyaGitti(s.id, s.satirlar);
    tamam(await kapat(s.t, 'ORN kalan gelmeyecek'));
    assert.deepEqual((await gorev(s.id)).map((x) => [x.kisi, x.yapildi]), [['satinalma', false]]);
    // Bölünmüş kararda biri tam gelen, öteki açık sipariş: talep siparişte kalır, iptal edilebilir.
    const { t, a } = await bolunmus();
    const sipA = t.karar!.siparisler.find((x) => x.teklifId === a)!;
    await teslimEt(sipA.satirlar[0]!.id, '4');
    assert.deepEqual((await gorev(sipA.id!)).map((x) => x.yapildi), [false]);
    const guncel = tamam<AcilisCevabi>(await istek(c.sa, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === t.id)! as unknown as Talep;
    tamam(await kaydet(c.sa, { ...govde(guncel), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
    assert.equal(tamam<SiparisDegerlendirmesi>(await oku(c.sa, sipA.id!)).bekliyor, false);
    assert.deepEqual((await gorev(sipA.id!)).map((x) => x.yapildi), [true], 'iptalde görev kapanır');
  });

  test('D3: kararı veren türü almıyorsa (satın alma yazma yetkisi yok) görev satın alma yazanlara gider', async () => {
    const s = await siparisli();
    await ortam!.sahip.sorgu('UPDATE satin_alma_karar SET karar_veren_kisi_id = $2 WHERE talep_id = $1', [s.t.id, kisi.finans!]);
    await tamTeslim(s);
    const g = await gorev(s.id);
    assert.ok(g.some((x) => x.kisi === 'satinalma'), JSON.stringify(g));
    assert.ok(!g.some((x) => x.kisi === 'finans' || x.kisi === 'talep'), 'yazma yetkisi olmayan almaz');
  });

  test('D3: Logo\'dan alınan sipariş tam teslimde görev açmaz', async () => {
    const { t, id, satirlar } = await siparisli();
    await ortam!.sahip.sorgu('UPDATE satin_alma_siparis SET logo_gonderim_durumu = NULL WHERE id = $1', [id]);
    assert.notEqual(await vt().tx((db) => siparisiLogodanIsaretle(db, t.id, t.karar!.siparisler[0]!.teklifId, '45098', [])), null);
    await tamTeslim({ satirlar });
    assert.deepEqual(await gorev(id), []);
  });

  test('anlık puan: tedarikçinin dönemdeki değerlendirmelerinin ham ortalaması; iptal edilen sayılmaz; değerlendirmesi olmayan tedarikçi null', async () => {
    // Değerlendirildikten sonra iptal edilen talebin puanı sayılmaz.
    const iptal = await siparisli();
    for (const r of iptal.satirlar) await teslimEt(r, r === iptal.satirlar[0] ? '10' : '4');
    tamam(await degerlendir(c.sa, iptal.id, { olcutler: { ...HEPSI, fiyat: false }, notlar: 'ORN iptal edilecek' }));
    await ortam!.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'ORN vazgeçildi' WHERE id = $1", [iptal.t.id]);
    const bugun = (await ortam!.sahip.tek<{ g: string }>("SELECT (now() AT TIME ZONE 'Europe/Istanbul')::date::text AS g"))!.g;
    const puanlar = await vt().tx((db) => siparisAnlikPuanlari(db, [firmaA, 2147483000], bugun));
    const beklenen = (await ortam!.sahip.sorgu<{ puan: number }>(
      `SELECT d.puan FROM satin_alma_siparis_degerlendirmesi d JOIN satin_alma_siparis p ON p.id = d.siparis_id
         JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id JOIN satin_alma_talep t ON t.id = p.talep_id
        WHERE q.firma_id = $1 AND t.durum <> 'iptal' AND p.logo_iptal_durumu IS NULL`, [firmaA])).map((r) => r.puan);
    const hepsi = Number((await ortam!.sahip.tek<{ n: string }>(
      `SELECT count(*) AS n FROM satin_alma_siparis_degerlendirmesi d JOIN satin_alma_siparis p ON p.id = d.siparis_id
         JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id WHERE q.firma_id = $1`, [firmaA]))!.n);
    assert.ok(hepsi > beklenen.length, 'iptal edilen talebin değerlendirmesi sayılmaz (Risk D2 bilgi 1)');
    assert.ok(beklenen.length >= 3);
    assert.deepEqual(puanlar.get(firmaA), { puan: beklenen.reduce((a, b) => a + b, 0) / beklenen.length, siparisSayisi: beklenen.length });
    assert.equal(puanlar.get(2147483000), null);
  });
});
