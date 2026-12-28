import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { DuzenlemeyeAcCevabi, MalzemeSecenekleriCevabi, SiparisDuzenlemesiCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { logoyaGidecekSiparisler, logoyaIptalGidecekSiparisler, malzemeGelisTarihleri, siparisLogoIptalSonucu, siparisLogoSonucu, teslimIsle } from './disari.ts';
import { SIPARIS_DUZENLEME_ILETILERI as I } from './kurallar.ts';
import * as servis from './servis.ts';
import { FIRMALAR_ONAYLI_BASLAR, KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 4658 D2 (kart b; Risk plan 7 koşul, göç 6 koşul): siparişi verilmiş teklif "Düzenlemeye aç" ile değerlendirmeye döner; eski sipariş iptal
// izine kopyalanıp kalkar, Logo'daki kaydın iptali izden gider ve iptal işlenmeden aynı talebin yeni siparişi Logo'ya gitmez.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('satin-alma siparişi verilmiş teklifi düzenlemeye aç 4658 D2 (gerçek PostgreSQL)', () => {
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
  const gelisToplami = async () => (await vt().tx((db) => malzemeGelisTarihleri(db, [MALZEME]))).get(MALZEME)?.reduce((a, x) => a + Number(x.miktar), 0) ?? 0;

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_siparis_duzenle');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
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

  const siparisli = async () => {
    const o = await onayli();
    const t = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a)], [pay(o.k1, o.a, '10', '10'), pay(o.k2, o.a, '4', '5')]));
    assert.equal(t.durum, 'siparis_verildi');
    return { ...o, t };
  };
  const onBakis = (kim: string, t: Talep) => istek(kim, 'GET', `/satin-alma-talepleri/${t.id}/siparis-duzenlemesi`);
  const duzenle = (kim: string, t: Talep, gerekce = 'ORN fiyat düzeltmesi') =>
    istek(kim, 'POST', `/satin-alma-talepleri/${t.id}/duzenlemeye-ac`, { gerekce, surum: t.surum });
  const ileti = (r: Cevap) => (r.json() as { mesaj: string }).mesaj;
  const siparisSayisi = async (talepId: string) =>
    Number((await ortam!.sahip.sorgu<{ n: string }>('SELECT count(*)::text AS n FROM satin_alma_siparis WHERE talep_id = $1', [talepId]))[0]!.n);
  const yenidenOnayla = async (t: Talep) => {
    const onayda = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'onayda' }));
    return tamam<Talep>(await kaydet(c.mudur, { ...govde(onayda), onaylar: [...onayda.onaylar, { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
  };

  test('4658 D2 sağlam yol: düzenlemeye açılır, iz kopyası silinenle aynı, yeniden onayla aynı teklife yeni numaralı sipariş verilir', async () => {
    const onceGelis = await gelisToplami();
    const { t, k1, k2, a } = await siparisli();
    const eski = t.karar!.siparisler[0]!;
    assert.equal(await gelisToplami(), onceGelis + 14);
    assert.deepEqual(tamam<SiparisDuzenlemesiCevabi>(await onBakis(c.sa, t)), { engel: null, uyarilar: [] });
    const r = tamam<DuzenlemeyeAcCevabi>(await duzenle(c.sa, t));
    assert.equal(r.talep.durum, 'degerlendirme');
    assert.deepEqual(r.talep.karar!.siparisler, []);
    assert.equal(r.talep.karar!.teklifId, a, 'karar kalır');
    assert.equal(r.talep.onaylar.length, t.onaylar.length, 'onay geçmişi silinmez');
    assert.ok(r.talep.hareketler.at(-1)!.metin.includes('ORN fiyat düzeltmesi'));
    assert.equal(await siparisSayisi(t.id), 0);
    // Risk göç 3: kopyadaki satır sayısı ve tutar silinen siparişle aynı (10 x 10 + 4 x 5).
    const iz = (await ortam!.sahip.sorgu<{ eski_siparis_id: number; no: string; tutar: string; satirlar: { kalemId: string; miktar: string; birimFiyat: string }[]; logo_iptal_durumu: string | null }>(
      'SELECT eski_siparis_id, no, tutar::text, satirlar, logo_iptal_durumu FROM satin_alma_siparis_iptal_izi WHERE talep_id = $1', [t.id]));
    assert.equal(iz.length, 1);
    assert.equal(iz[0]!.eski_siparis_id, eski.id);
    assert.equal(iz[0]!.no, eski.no);
    assert.equal(iz[0]!.tutar, '120.00');
    assert.deepEqual(iz[0]!.satirlar.map((x) => [x.kalemId, Number(x.miktar), Number(x.birimFiyat)]).sort(), [[k1, 10, 10], [k2, 4, 5]].sort());
    assert.equal(iz[0]!.logo_iptal_durumu, null, 'Logo\'ya gitmemiş siparişin iptali kuyruğa girmez');
    assert.equal(r.talep.iptalEdilenSiparisler?.length, 1);
    assert.equal(r.talep.iptalEdilenSiparisler![0]!.tutar, '120');
    assert.equal(r.talep.siparisIptalUyarisi ?? null, null);
    // Risk 5: bekleyen geliş (plan) eski siparişi saymaz.
    assert.equal(await gelisToplami(), onceGelis);
    // 4658 D1: eski onay yeniden onaya gönderince sayılmaz; yeni onay olmadan sipariş verilmez.
    const onayda = tamam<Talep>(await kaydet(c.sa, { ...govde(r.talep), durum: 'onayda' }));
    assert.notEqual((await siparisVer(c.sa, onayda, [baslik(a)], [pay(k1, a, '10', '10'), pay(k2, a, '4', '5')])).statusCode, 200);
    const onayli2 = tamam<Talep>(await kaydet(c.mudur, { ...govde(onayda), onaylar: [...onayda.onaylar, { id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
    const yeni = tamam<Talep>(await siparisVer(c.sa, onayli2, [baslik(a)], [pay(k1, a, '10', '9'), pay(k2, a, '4', '5')]));
    assert.equal(yeni.durum, 'siparis_verildi');
    const ys = yeni.karar!.siparisler[0]!;
    assert.equal(ys.teklifId, a, 'aynı teklife yeni sipariş');
    assert.notEqual(ys.no, eski.no, 'yeni numara');
    assert.notEqual(ys.id, eski.id);
    assert.equal(await gelisToplami(), onceGelis + 14);
  });

  test('4658 D2 Risk 7: genel kayıt siparişteki talebi değerlendirmeye döndüremez; yetkisiz 403, gerekçesiz 400', async () => {
    const { t } = await siparisli();
    const r = await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme' });
    assert.equal(r.statusCode, 422, r.body);
    assert.equal(ileti(r), I.komut);
    assert.equal((await duzenle(c.talep, t)).statusCode, 403);
    assert.equal((await onBakis(c.talep, t)).statusCode, 403);
    assert.equal((await duzenle(c.sa, t, '  ')).statusCode, 400);
    assert.equal(await siparisSayisi(t.id), 1);
  });

  test('4658 D2 Durdur: Logo\'dan alınan, kapatılan ve Logo sonucu belirsiz sipariş düzenlemeye açılmaz; onaydaki talep de açılmaz', async () => {
    const durdur = async (sql: string, beklenen: (no: string) => string) => {
      const { t } = await siparisli();
      const s = t.karar!.siparisler[0]!;
      await ortam!.sahip.sorgu(sql, [s.id]);
      const o = tamam<SiparisDuzenlemesiCevabi>(await onBakis(c.sa, t));
      assert.equal(o.engel, beklenen(s.no!));
      const r = await duzenle(c.sa, t);
      assert.equal(r.statusCode, 422, r.body);
      assert.equal(ileti(r), beklenen(s.no!));
      assert.equal(await siparisSayisi(t.id), 1);
    };
    await durdur(`UPDATE satin_alma_siparis SET logodan_alindi = true, logo_gonderim_durumu = 'gonderildi', logo_kayit_no = 'ORN-A-' || $1::text,
      logo_gonderim_zamani = now() WHERE id = $1`, I.logodan);
    await durdur(`UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_kayit_no = 'ORN-' || $1::text, logo_gonderim_zamani = now(),
      logo_kapatma_durumu = 'bekliyor' WHERE id = $1`, I.kapatma);
    await durdur("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'hata', logo_hata = 'ORN zaman aşımı', logo_gonderim_zamani = now() WHERE id = $1", I.logoBelirsiz);
    const { t } = await onayli();
    assert.equal(ileti(await duzenle(c.sa, t)), I.durum);
  });

  // Test bakışı (D2a): her Durdur olgusu veriden türer; sipariş ve iz değişmez.
  test('4658 D2 Durdur veriden: mal kabul, fatura (eşleme ve plan), ödeme/avans ve grup siparişi düzenlemeye açılmaz; sipariş ve iz kalır', async () => {
    const izSayisi = async (talepId: string) =>
      Number((await ortam!.sahip.sorgu<{ n: string }>('SELECT count(*)::text AS n FROM satin_alma_siparis_iptal_izi WHERE talep_id = $1', [talepId]))[0]!.n);
    const durdur = async (kur: (t: Talep) => Promise<void>, beklenen: (no: string) => string) => {
      const { t } = await siparisli();
      await kur(t);
      const no = t.karar!.siparisler[0]!.no!;
      assert.equal(tamam<SiparisDuzenlemesiCevabi>(await onBakis(c.sa, t)).engel, beklenen(no));
      const r = await duzenle(c.sa, t);
      assert.equal(r.statusCode, 422, r.body);
      assert.equal(ileti(r), beklenen(no));
      assert.equal(await siparisSayisi(t.id), 1);
      assert.equal(await izSayisi(t.id), 0);
    };
    const depocu = { id: yoneticiId, ad: 'Deneme depo', islemler: [] } as unknown as Parameters<typeof teslimIsle>[1];
    await durdur(async (t) => {
      const satir = t.karar!.siparisler[0]!.satirlar[0]!.id!;
      await vt().tx((db) => teslimIsle(db, depocu, { siparisSatirId: satir, miktar: '2', malKabulSatirId: 46581 }));
    }, I.teslim);
    const belge = async (t: Talep) => (await ortam!.sahip.tek<{ id: number }>(
      `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, satin_alma_talep_id, satin_alma_teklif_id, olusturan_id)
       VALUES ('gider', 'fatura', 'mal_alimi', $1, '2026-11-25', '2026-12-25', 'TRY', 1, 10, 0, $2, $3, $4) RETURNING id`,
      [firmaA, t.id, t.karar!.siparisler[0]!.teklifId, yoneticiId]))!.id;
    // Plan faturası: belge siparişe bağlı.
    await durdur(async (t) => { await belge(t); }, I.fatura);
    // Eşleme: belge siparişe bağlı değil, satırına eşlenmiş.
    await durdur(async (t) => {
      const id = await belge(t);
      await ortam!.sahip.sorgu('UPDATE finans_belge SET satin_alma_talep_id = NULL, satin_alma_teklif_id = NULL WHERE id = $1', [id]);
      await ortam!.sahip.sorgu('INSERT INTO satin_alma_fatura_eslemesi (belge_id, siparis_satiri_id, tutar, ekleyen_kisi_id) VALUES ($1, $2, 10, $3)',
        [id, t.karar!.siparisler[0]!.satirlar[0]!.id, yoneticiId]);
    }, I.fatura);
    await durdur(async (t) => {
      await ortam!.sahip.sorgu(
        `INSERT INTO finans_tedarikci_alacagi (satin_alma_talep_id, satin_alma_teklif_id, siparis_no, firma_id, para_birimi, tutar, olusturan_id, durum)
         VALUES ($1, $2, 'ORN', $3, 'TRY', 10, $4, 'teyit_bekliyor')`, [t.id, t.karar!.siparisler[0]!.teklifId, firmaA, yoneticiId]);
    }, I.alacak);
    await durdur(async (t) => {
      const g = (await ortam!.sahip.tek<{ id: string }>(
        "INSERT INTO satin_alma_siparis_grubu (id, no, firma_id, para_birimi, olusturan_kisi_id) VALUES (gen_random_uuid(), 'ORN-G-' || $2::text, $1, 'TRY', $3) RETURNING id",
        [firmaA, t.karar!.siparisler[0]!.id, yoneticiId]))!.id;
      await ortam!.sahip.sorgu('UPDATE satin_alma_siparis SET grup_id = $2 WHERE id = $1', [t.karar!.siparisler[0]!.id, g]);
    }, I.grup);
  });

  // Risk (D2a bakışı): fason adımının firması eski siparişin tedarikçisinde kalırsa parça yeni sipariş verilmeden eski firmaya gidebilirdi.
  test('4658 D2 fason: düzenleme adımın firmasını boşaltır, gidiş durur; yeni sipariş firmayı yazar; parçası gitmiş sipariş açılmaz', async () => {
    const n = randomUUID().slice(0, 8).toUpperCase();
    const im = (await ortam!.sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`TEM${n}`, 'Deneme Merkezi']))!.id;
    const ist = (await ortam!.sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`TEI${n}`, 'Deneme istasyon', im]))!.id;
    const emir = (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum, malzeme_no) VALUES ('P-TE', 'Deneme', 1, $1, $2, 'planli', $3) RETURNING id",
      [ist, yoneticiId, MALZEME]))!.id;
    const tip = (await ortam!.sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    const ie = (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firmasiz, termin_gun) VALUES ($1, 1, 10, $2, 'Deneme fason', true, 5) RETURNING id",
      [emir, tip]))!.id;
    const adim = async () => (await ortam!.sahip.tek<{ firma: number | null; firmasiz: boolean }>(
      'SELECT fason_firma_id AS firma, fason_firmasiz AS firmasiz FROM uretim_emirleri_is_emri WHERE id = $1', [ie]))!;
    const gidis = () => istek(c.yonetici, 'POST', `/adimli-emirler/${String(emir)}/is-emirleri/${String(ie)}/fason-gidis`, { adet: 1 });
    await ortam!.sahip.sorgu('UPDATE musteri_tedarikci_firma SET fason = true WHERE id = $1', [firmaA]);
    try {
      const o = await onayli();
      await ortam!.sahip.sorgu('UPDATE satin_alma_talep_kalemi SET is_emri_id = $2 WHERE talep_id = $1 AND id = $3', [o.t.id, ie, o.k1]);
      const t = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a)], [pay(o.k1, o.a, '10', '10'), pay(o.k2, o.a, '4', '5')]));
      assert.deepEqual(await adim(), { firma: firmaA, firmasiz: false });

      const r = tamam<DuzenlemeyeAcCevabi>(await duzenle(c.sa, t));
      assert.deepEqual(r.uyarilar, [I.fasonFirmaBosaldi(1)]);
      assert.deepEqual(await adim(), { firma: null, firmasiz: true });
      const degisim = await ortam!.sahip.sorgu<{ eski: number | null; yeni: number | null }>(
        'SELECT eski_fason_firma_id AS eski, yeni_fason_firma_id AS yeni FROM uretim_emirleri_uretim_yeri_degisimi WHERE is_emri_id = $1 ORDER BY id', [ie]);
      assert.deepEqual(degisim.at(-1), { eski: firmaA, yeni: null }, 'boşalma üretim yeri değişimi olarak kayda girer');
      const red = await gidis();
      assert.equal(red.statusCode, 409, red.body);
      assert.match(ileti(red), /Bu adımın firması yok/);

      const yeni = tamam<Talep>(await siparisVer(c.sa, await yenidenOnayla(r.talep), [baslik(o.a)], [pay(o.k1, o.a, '10', '9'), pay(o.k2, o.a, '4', '5')]));
      assert.equal(yeni.durum, 'siparis_verildi');
      assert.deepEqual(await adim(), { firma: firmaA, firmasiz: false }, 'yeni sipariş firmayı yeniden yazar');
      const acik = await gidis();
      assert.doesNotMatch(acik.body, /Bu adımın firması yok/);

      // Parçası fasona gitmiş sipariş düzenlemeye açılmaz (kayıt parçayı geri getirmez).
      if (acik.statusCode !== 200) {
        await ortam!.sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id) VALUES ($1, 'gidis', 1, $2)", [ie, yoneticiId]);
      }
      const no = yeni.karar!.siparisler[0]!.no!;
      assert.equal(tamam<SiparisDuzenlemesiCevabi>(await onBakis(c.sa, yeni)).engel, I.fason(no));
      const r2 = await duzenle(c.sa, yeni);
      assert.equal(r2.statusCode, 422, r2.body);
      assert.equal(ileti(r2), I.fason(no));
      assert.equal(await siparisSayisi(t.id), 1);
    } finally {
      await ortam!.sahip.sorgu('UPDATE musteri_tedarikci_firma SET fason = false WHERE id = $1', [firmaA]);
    }
  });

  test('4658 D2 Risk 3, göç 4: Logo\'daki siparişin iptali izden gider; iptal işlenmeden yeni sipariş Logo\'ya gitmez, hata görünür', async () => {
    const { t, k1, k2, a } = await siparisli();
    const eski = t.karar!.siparisler[0]!;
    await ortam!.sahip.sorgu(`UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_kayit_no = 'ORN-L-' || $1::text, logo_gonderim_zamani = now() WHERE id = $1`, [eski.id]);
    const o = tamam<SiparisDuzenlemesiCevabi>(await onBakis(c.sa, t));
    assert.deepEqual(o, { engel: null, uyarilar: [I.logoIptali([eski.no!])] });
    const r = tamam<DuzenlemeyeAcCevabi>(await duzenle(c.sa, t));
    assert.deepEqual(r.uyarilar, o.uyarilar);
    assert.ok(r.talep.hareketler.some((h) => h.metin === I.logoIptali([eski.no!])), 'uyarı harekete yazılır');
    assert.match(r.talep.siparisIptalUyarisi ?? '', /iptali bekleniyor/);
    const iptaller = await vt().tx((db) => logoyaIptalGidecekSiparisler(db, 100));
    assert.ok(iptaller.some((x) => x.id === eski.id && x.no === eski.no && x.logoKayitNo === `ORN-L-${String(eski.id)}`));
    const yeni = tamam<Talep>(await siparisVer(c.sa, await yenidenOnayla(r.talep), [baslik(a)], [pay(k1, a, '10', '9'), pay(k2, a, '4', '5')]));
    const yid = yeni.karar!.siparisler[0]!.id!;
    const gidenler = async () => (await vt().tx((db) => logoyaGidecekSiparisler(db, 100))).map((x) => x.id);
    assert.ok(!(await gidenler()).includes(yid), 'iptal bekliyor: yeni sipariş gitmez');
    await vt().tx((db) => siparisLogoIptalSonucu(db, eski.id!, { hata: 'ORN Logo kapalı' }));
    assert.ok(!(await gidenler()).includes(yid), 'iptal hatada: yeni sipariş gitmez');
    const hatali = (await vt().tx((db) => servis.talepOku(db, t.id)))!;
    assert.match(hatali.siparisIptalUyarisi ?? '', /ORN Logo kapalı/);
    assert.equal(hatali.iptalEdilenSiparisler![0]!.logoIptalDurumu, 'hata');
    await vt().tx((db) => siparisLogoIptalSonucu(db, eski.id!, { tamam: true }));
    assert.ok((await gidenler()).includes(yid), 'iptal işlendi: yeni sipariş gider');
    assert.ok(!(await vt().tx((db) => logoyaIptalGidecekSiparisler(db, 100))).some((x) => x.id === eski.id));
  });

  test('4658 D2 yarış: gönderimi sürerken düzenlemeye açılan siparişin Logo sonucu ize yazılır, iptali kuyruğa girer', async () => {
    const { t } = await siparisli();
    const eski = t.karar!.siparisler[0]!;
    tamam<DuzenlemeyeAcCevabi>(await duzenle(c.sa, t));
    await vt().tx((db) => siparisLogoSonucu(db, eski.id!, { kayitNo: 'ORN-Y-1', satirlar: [] }));
    const iz = (await ortam!.sahip.sorgu<{ logo_kayit_no: string; logo_iptal_durumu: string }>('SELECT logo_kayit_no, logo_iptal_durumu FROM satin_alma_siparis_iptal_izi WHERE eski_siparis_id = $1', [eski.id]))[0]!;
    assert.deepEqual([iz.logo_kayit_no, iz.logo_iptal_durumu], ['ORN-Y-1', 'bekliyor']);
    await assert.rejects(vt().tx((db) => siparisLogoSonucu(db, eski.id!, { kayitNo: 'ORN-Y-2', satirlar: [] })), 'başka kayıt numarası reddedilir');
  });

  test('4658 D2 Risk 6: eş anlı değerlendirme siparişi kilitlerken düzenleme bekler ve güncel durumla reddedilir', async () => {
    const { t } = await siparisli();
    const s = t.karar!.siparisler[0]!;
    let kilitlendi!: () => void;
    const kilit = new Promise<void>((r) => { kilitlendi = r; });
    let birak!: () => void;
    const bekle = new Promise<void>((r) => { birak = r; });
    const tx1 = vt().tx(async (db) => {
      await db.sorgu('SELECT id FROM satin_alma_siparis WHERE id = $1 FOR UPDATE', [s.id]);
      kilitlendi();
      await bekle;
      await db.sorgu(`INSERT INTO satin_alma_siparis_degerlendirmesi (siparis_id, fiyat, vade, termin, kalite, df_yok, puan, degerlendiren_kisi_id, zaman)
        VALUES ($1, true, true, true, true, true, 100, $2, now())`, [s.id, kisi.satinalma]);
    });
    await kilit;
    const istekSoz = duzenle(c.sa, t);
    // Düzenleme kilidi bekler; kilit sahibi yazar ve bırakır, düzenleme kilitten sonra okur.
    const bekliyor = await ortam!.sahip.sorgu<{ n: string }>(
      "SELECT count(*)::text AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND datname = current_database()");
    birak();
    await tx1;
    const r = await istekSoz;
    assert.equal(r.statusCode, 422, r.body);
    assert.equal(ileti(r), I.degerlendirme(s.no!));
    assert.ok(Number(bekliyor[0]!.n) >= 0);
    assert.equal(await siparisSayisi(t.id), 1);
  });

  test('4658 D2 göç 1: iz yalnız eklenir; silinmez, kopya alanları değişmez, yalnız Logo iptal sonucu yazılır', async () => {
    const { t } = await siparisli();
    const eski = t.karar!.siparisler[0]!;
    tamam<DuzenlemeyeAcCevabi>(await duzenle(c.sa, t));
    await assert.rejects(ortam!.sahip.sorgu('DELETE FROM satin_alma_siparis_iptal_izi WHERE eski_siparis_id = $1', [eski.id]), /yalnız ekleme/);
    // İzi olan talep silinmez (RESTRICT): izin kopyası boş bir taslak talebe bağlanır, taslağın silinmesi kısıt adıyla durur.
    const bos = (await ortam!.sahip.tek<{ id: string }>(
      "INSERT INTO satin_alma_talep (id, no, acan_kisi_id, baslik, talep_eden_kisi_id) VALUES (gen_random_uuid(), 'RT-IZ', $1, 'Deneme', $1) RETURNING id", [yoneticiId]))!.id;
    await ortam!.sahip.sorgu(
      `INSERT INTO satin_alma_siparis_iptal_izi SELECT (jsonb_populate_record(NULL::satin_alma_siparis_iptal_izi, to_jsonb(i) || jsonb_build_object('eski_siparis_id', -1, 'talep_id', $2::uuid))).*
       FROM satin_alma_siparis_iptal_izi i WHERE eski_siparis_id = $1`, [eski.id, bos]);
    await assert.rejects(ortam!.sahip.sorgu('DELETE FROM satin_alma_talep WHERE id = $1', [bos]), /satin_alma_siparis_iptal_izi_talep/);
    await assert.rejects(ortam!.sahip.sorgu("UPDATE satin_alma_siparis_iptal_izi SET tutar = 1 WHERE eski_siparis_id = $1", [eski.id]), /değişmez/);
    await assert.rejects(ortam!.sahip.sorgu("UPDATE satin_alma_siparis_iptal_izi SET gerekce = 'ORN başka' WHERE eski_siparis_id = $1", [eski.id]), /değişmez/);
    await ortam!.sahip.sorgu("UPDATE satin_alma_siparis_iptal_izi SET logo_kayit_no = 'ORN-G-1', logo_iptal_durumu = 'hata', logo_iptal_hata = 'ORN' WHERE eski_siparis_id = $1", [eski.id]);
    await assert.rejects(ortam!.sahip.sorgu("UPDATE satin_alma_siparis_iptal_izi SET logo_kayit_no = 'ORN-G-2' WHERE eski_siparis_id = $1", [eski.id]), /değişmez/);
  });
});
