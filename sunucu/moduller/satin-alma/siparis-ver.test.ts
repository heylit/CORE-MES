import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { DegerlendirmeCevabi, KdvSecenekleriCevabi, MalzemeSecenekleriCevabi, SiparisTakibiCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { malzemeGelisTarihleri } from './disari.ts';
import { SIPARIS_ILETILERI } from './siparis-kurallar.ts';
import { ILETILER } from './kurallar.ts';
import { FIRMALAR_ONAYLI_BASLAR, KALITE_KATEGORISI_HERKESE, PLANLAMA_ONAYI_ISTENMEZ } from './test-ortak.ts';

// 3574-1: sipariş satırları (siparis-ver komutu, onaya düşen sipariş, R1 plan gelişi, R2 sipariş kaynaklı teklif, S2 kalem azaltma).
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('satin-alma sipariş satırları 3574-1 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
  let firmaY = 0;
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
  async function onayli(talepEdenKisiId: number | null = null): Promise<{ t: Talep; k1: string; k2: string; a: string; b: string }> {
    const g: TalepGovdesi = {
      id: randomUUID(), baslik: 'ORN sipariş talebi', birim: null, kategori: 'Kalite', talepEdenKisiId, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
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
  const oneriHaberleri = (talepId: string) => ortam!.sahip.sorgu<{ tur: string; kisi: number; baslik: string; metin: string | null }>(
    "SELECT tur, kisi_id AS kisi, baslik, metin FROM bildirim_kaydi WHERE tur LIKE 'satin-alma.oneri-%' AND tekil_anahtar LIKE '%' || $1 || '%' ORDER BY id", [talepId]);
  const oneriKarari = (kim: string, t: Talep, sonuc: 'onay' | 'ret') =>
    istek(kim, 'POST', `/satin-alma-talepleri/${t.id}/siparis-onerisi-karari`, { sonuc, notlar: '', surum: t.surum });
  const gelisToplami = async () => (await vt().tx((db) => malzemeGelisTarihleri(db, [MALZEME]))).get(MALZEME)?.reduce((a, x) => a + Number(x.miktar), 0) ?? 0;

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_siparis_satirlari');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(PLANLAMA_ONAYI_ISTENMEZ);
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
    await rolluKisi('talepeden', 'kalite');
    const firmaAc = async (ad: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firmaAc('ORN Tedarik A');
    firmaB = await firmaAc('ORN Tedarik B');
    firmaY = await firmaAc('ORN Tedarik Y');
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

  test('SAT-3574-1: karardaki gibi sipariş satın almada doğrudan verilir; satır termini, not ve firma başlığı yazılır', async () => {
    const { t, k1, k2, a } = await onayli();
    const r = tamam<Talep>(await siparisVer(c.sa, t, [baslik(a, { teslimYeri: 'ORN Depo 1', tedarikciNotu: 'ORN teyit', icNot: 'ORN iç' })],
      [pay(k1, a, '10', '10', { beklenenTeslim: '2026-12-01', notlar: 'ORN acil' }), pay(k2, a, '4', '5')]));
    assert.equal(r.durum, 'siparis_verildi');
    assert.equal(r.siparisOnerisi ?? null, null);
    const s = r.karar!.siparisler[0]!;
    assert.deepEqual([s.teslimYeri, s.tedarikciNotu, s.icNot], ['ORN Depo 1', 'ORN teyit', 'ORN iç']);
    const satir = s.satirlar.find((x) => x.kalemId === k1)!;
    assert.deepEqual([satir.beklenenTeslim, satir.notlar], ['2026-12-01', 'ORN acil']);
    // Satır termini plana gider; boş satırın termini siparişinki.
    const gelis = (await vt().tx((db) => malzemeGelisTarihleri(db, [MALZEME]))).get(MALZEME)!;
    assert.ok(gelis.some((x) => x.tarih === '2026-12-01'));
    assert.ok(gelis.some((x) => x.tarih === '2026-12-05'));
  });

  test('SAT-EP-2 (4686): seçim onayı satın almacıya sipariş görevi açar; öneri, sipariş ve iptal kapatır, öneri reddi yeniden açar; sipariş talebi açana haber verilir', async () => {
    interface Satir { tur: string; kisiId: number; yol: string | null; acik: boolean; baslik: string | null; kayitNo: string | null; ayrinti: Record<string, unknown> | null }
    const satirlar = (talepId: string) => ortam!.sahip.sorgu<Satir>(
      `SELECT b.tur, b.kisi_id AS "kisiId", b.yol, b.yapildi IS NULL AS acik, q.baslik, q.kayit_no AS "kayitNo", q.ayrinti
         FROM bildirim_kaydi b LEFT JOIN bildirim_eposta_kuyrugu q ON q.bildirim_id = b.id WHERE b.tekil_anahtar LIKE '%' || $1 || '%' ORDER BY b.id`, [talepId]);
    const gorevAcik = async (talepId: string) => (await satirlar(talepId)).some((x) => x.tur === 'satin-alma.siparis-bekliyor' && x.acik);
    const kalemler = (basliklar: string[], ...m: string[][]) =>
      ({ basliklar, toplam: m.length, satirlar: m.map((x, i) => ({ kod: 'HM-SPS-00001', ad: ['ORN-MIL-20', 'ORN-PUL-8'][i], hucreler: x })) });
    const onceki = { ...process.env };
    const posta = { TMIV2_POSTA_SUNUCUSU: '127.0.0.1:1', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok' };
    Object.assign(process.env, posta);
    await ortam!.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', '\"kurum-ici\"', $1)", [yoneticiId]);
    await ortam!.sahip.sorgu("INSERT INTO bildirim_eposta_tetikleyici (tur, eposta, zaman, degistiren_kisi_id) VALUES ('satin-alma.siparis-bekliyor', true, 'hemen', $1), ('satin-alma.siparis-verildi', true, 'hemen', $1)", [yoneticiId]);
    try {
      const { t, k1, k2, a } = await onayli();
      const ortak = { sonTarih: '2026-12-30', oncelik: 'Normal', islemYapan: 'Deneme mudur', kalemler: kalemler(['Malzeme', 'Miktar'], ['10 adet'], ['4 adet']) };
      const ilk = await satirlar(t.id);
      assert.deepEqual(ilk.find((x) => x.tur === 'satin-alma.siparis-bekliyor' && x.kisiId === kisi.satinalma), {
        tur: 'satin-alma.siparis-bekliyor', kisiId: kisi.satinalma, yol: `/satin-alma/talepler?talep=${t.id}`, acik: true, baslik: 'Teklif onaylandı, sipariş bekliyor', kayitNo: t.no, ayrinti: { firma: 'ORN Tedarik A', ...ortak },
      });
      assert.equal(ilk.some((x) => x.tur === 'satin-alma.siparis-bekliyor' && x.kisiId === yoneticiId), true);
      assert.deepEqual(ilk.filter((x) => x.tur === 'satin-alma.talep-onaylandi').map((x) => [x.kisiId, x.baslik, x.ayrinti]),
        [[kisi.talep, 'Tedarikçi seçimi onaylandı', { varyant: 'teklif', ...ortak }]]);

      const oneri = tamam<Talep>(await siparisVer(c.sa, t, [baslik(a)], [pay(k1, a, '10', '11'), pay(k2, a, '4', '5')], 'ORN fiyat arttı'));
      assert.equal(await gorevAcik(t.id), false, 'öneri onaydayken sıra satın almacıda değildir');
      const ret = tamam<Talep>(await oneriKarari(c.yonetici, oneri, 'ret'));
      const yeniden = (await satirlar(t.id)).filter((x) => x.tur === 'satin-alma.siparis-bekliyor' && x.acik).map((x) => x.kisiId);
      assert.deepEqual([yeniden.includes(kisi.satinalma!), yeniden.includes(yoneticiId)], [true, false], 'reddeden kendi kararının görevini almaz');
      const verilen = tamam<Talep>(await siparisVer(c.sa, ret, [baslik(a)], [pay(k1, a, '10', '10', { beklenenTeslim: '2026-12-01' }), pay(k2, a, '4', '5')]));
      assert.equal(await gorevAcik(t.id), false);
      const haber = (await satirlar(t.id)).filter((x) => x.tur === 'satin-alma.siparis-verildi');
      assert.deepEqual(haber.map((x) => x.yol), [`/taleplerim?talep=${t.id}`]);
      assert.deepEqual(haber.map((x) => [x.kisiId, x.baslik, x.kayitNo, x.ayrinti]), [[kisi.talep, 'Talebin sipariş edildi', t.no, {
        firma: 'ORN Tedarik A', bagliKayit: verilen.karar!.siparisler[0]!.no, islemYapan: 'Deneme satinalma',
        kalemler: kalemler(['Malzeme', 'Miktar', 'Beklenen teslim'], ['10 adet', '01.12.2026'], ['4 adet', '05.12.2026']),
      }]]);

      // Onaylı öneriyle verilen sipariş de haber verir; görev öneri açılırken kapanmıştır.
      const y = await onayli();
      const yo = tamam<Talep>(await siparisVer(c.sa, y.t, [baslik(y.b)], [pay(y.k1, y.b, '10', '12'), pay(y.k2, y.b, '4', '5')], 'ORN gizli gerekçe'));
      tamam(await oneriKarari(c.mudur, yo, 'onay'));
      const son = await satirlar(y.t.id);
      assert.equal(son.some((x) => x.tur === 'satin-alma.siparis-bekliyor' && x.acik), false);
      assert.deepEqual(son.filter((x) => x.tur === 'satin-alma.siparis-verildi').map((x) => [x.kisiId, x.ayrinti!.firma, x.ayrinti!.sonTarih]), [[kisi.talep, 'ORN Tedarik B', '2026-12-05']]);
      assert.equal(JSON.stringify(son).includes('gizli'), false);

      // Talebi başkası adına açan da adına açılan da haber alır.
      const iki = await onayli(kisi.talepeden!);
      tamam(await siparisVer(c.sa, iki.t, [baslik(iki.a)], [pay(iki.k1, iki.a, '10', '10'), pay(iki.k2, iki.a, '4', '5')]));
      assert.deepEqual((await satirlar(iki.t.id)).filter((x) => x.tur === 'satin-alma.siparis-verildi').map((x) => x.kisiId).sort((x, y2) => x - y2),
        [kisi.talep!, kisi.talepeden!].sort((x, y2) => x - y2));

      const z = await onayli();
      assert.equal(await gorevAcik(z.t.id), true);
      tamam(await kaydet(c.sa, { ...govde(z.t), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
      assert.equal(await gorevAcik(z.t.id), false);
      assert.equal((await satirlar(z.t.id)).some((x) => x.tur === 'satin-alma.siparis-verildi'), false);
    } finally {
      for (const d of Object.keys(posta)) { if (onceki[d] === undefined) delete process.env[d]; else process.env[d] = onceki[d]; }
      await ortam!.sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'bildirim.eposta-kipi'");
      await ortam!.sahip.sorgu("DELETE FROM bildirim_eposta_tetikleyici WHERE tur LIKE 'satin-alma.siparis-%'");
    }
  });

  test('SAT-EP-2 (4686): talep onayının ve reddinin e-postası talebin kendisini söyler, tedarikçi seçimini değil', async () => {
    const onceki = { ...process.env };
    const posta = { TMIV2_POSTA_SUNUCUSU: '127.0.0.1:1', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok' };
    Object.assign(process.env, posta);
    await ortam!.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', '\"kurum-ici\"', $1)", [yoneticiId]);
    await ortam!.sahip.sorgu("INSERT INTO bildirim_eposta_tetikleyici (tur, eposta, zaman, degistiren_kisi_id) VALUES ('satin-alma.talep-reddedildi', true, 'hemen', $1), ('satin-alma.talep-onaylandi', true, 'hemen', $1) ON CONFLICT (tur) DO UPDATE SET eposta = true, zaman = 'hemen'", [yoneticiId]);
    await ortam!.sahip.sorgu("UPDATE ayar SET deger = 'true' WHERE anahtar = 'satin-alma.talep-onayi'");
    try {
      for (const [sonuc, beklenen] of [['onay', 'Satın alma talebin onaylandı'], ['ret', 'Satın alma talebin reddedildi']] as const) {
        const id = randomUUID();
        const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', {
          id, baslik: 'ORN talep', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'taslak', iptalNedeni: '', agirliklar: null,
          kalemler: [kalem('ORN-MIL-20', '10')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [],
        }));
        tamam(await istek(c.mudur, 'POST', `/satin-alma-talepleri/${id}/talep-onayi`, { sonuc, notlar: 'ORN gizli gerekçe', surum: t.surum }));
        const l = await ortam!.sahip.sorgu<{ baslik: string; kayitNo: string; ayrinti: { varyant: string } }>(
          `SELECT q.baslik, q.kayit_no AS "kayitNo", q.ayrinti FROM bildirim_eposta_kuyrugu q JOIN bildirim_kaydi b ON b.id = q.bildirim_id
            WHERE b.kisi_id = $1 AND b.tur = ANY ($2) AND b.tekil_anahtar LIKE '%' || $3 || '%'`, [kisi.talep, ['satin-alma.talep-onaylandi', 'satin-alma.talep-reddedildi'], id]);
        assert.deepEqual(l.map((x) => [x.baslik, x.kayitNo, x.ayrinti.varyant]), [[beklenen, t.no, 'talep']]);
        assert.equal(JSON.stringify(l).includes('gizli'), false);
      }
    } finally {
      for (const d of Object.keys(posta)) { if (onceki[d] === undefined) delete process.env[d]; else process.env[d] = onceki[d]; }
      await ortam!.sahip.sorgu("UPDATE ayar SET deger = 'false' WHERE anahtar = 'satin-alma.talep-onayi'");
      await ortam!.sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'bildirim.eposta-kipi'");
      await ortam!.sahip.sorgu("DELETE FROM bildirim_eposta_tetikleyici WHERE tur IN ('satin-alma.talep-reddedildi', 'satin-alma.talep-onaylandi')");
    }
  });

  test('SAT-3574-1 R1: kalem iki firmaya bölünür; plana giden toplam miktar değişmez; tutar artmadıkça onaysızdır', async () => {
    const onceToplam = await gelisToplami();
    const { t, k1, k2, a, b } = await onayli();
    // Onaylı tek karar A; B onaylı kararda olmadığı için yeni firma sayılır ve onaya düşer (S1 a), gerekçe zorunlu.
    assert.equal((await siparisVer(c.sa, t, [baslik(a), baslik(b)], [pay(k1, a, '6', '10'), pay(k1, b, '4', '9'), pay(k2, a, '4', '5')])).statusCode, 400);
    const oneri = tamam<Talep>(await siparisVer(c.sa, t, [baslik(a), baslik(b)], [pay(k1, a, '6', '10'), pay(k1, b, '4', '9'), pay(k2, a, '4', '5')], 'ORN B stoktan veriyor'));
    assert.equal(oneri.durum, 'onayda');
    assert.ok(oneri.siparisOnerisi);
    assert.deepEqual(oneri.siparisOnerisi!.yeniFirmalar, ['ORN Tedarik B']);
    const son = tamam<Talep>(await oneriKarari(c.mudur, oneri, 'onay'));
    assert.equal(son.durum, 'siparis_verildi');
    assert.equal(son.karar!.mod, 'bolunmus');
    assert.equal(son.kalemler.filter((x) => x.ad === 'ORN-MIL-20').length, 2);
    assert.equal(son.kalemler.find((x) => x.id === k1)!.miktar, '6');
    assert.equal(await gelisToplami(), onceToplam + 14, 'bölünen kalem plana bir kez gelir');
    assert.ok(son.hareketler.at(-1)!.metin.includes('bölünen'));
  });

  test('SAT-3574-1 Risk L1: Logo\'ya gitmiş talep satırı firmalara bölünmez (yeni pay Logo karşılaması göndermez)', async () => {
    const { t, k1, k2, a, b } = await onayli();
    await ortam!.sahip.sorgu("UPDATE satin_alma_talep_kalemi SET logo_satir_ref = 'ORN-REF-1' WHERE talep_id = $1 AND id = $2", [t.id, k1]);
    const r = await siparisVer(c.sa, t, [baslik(a), baslik(b)], [pay(k1, a, '6', '10'), pay(k1, b, '4', '9'), pay(k2, a, '4', '5')], 'ORN B stoktan veriyor');
    assert.equal(r.statusCode, 422);
    assert.match(r.body, /Logo/);
    // Bölünmeyen Logo'lu kalem başka firmaya bütün olarak gidebilir (onaya düşer).
    assert.equal((await siparisVer(c.sa, t, [baslik(a), baslik(b)], [pay(k1, b, '10', '12'), pay(k2, a, '4', '5')], 'ORN B hazır')).statusCode, 200);
  });

  test('SAT-3574-1 S1 a, R4, R5: tutarı aşan sipariş onaya düşer; öneren onaylayamaz; ret öneriyi siler, talep onayda kalır', async () => {
    const { t, k1, k2, a } = await onayli();
    const oneri = tamam<Talep>(await siparisVer(c.yonetici, t, [baslik(a)], [pay(k1, a, '10', '11'), pay(k2, a, '4', '5')], 'ORN fiyat arttı'));
    assert.equal(oneri.durum, 'onayda');
    assert.deepEqual([oneri.siparisOnerisi!.onayliTutar, oneri.siparisOnerisi!.yeniTutar], ['120', '130']);
    // R4: ikinci öneri ve kaydetle sipariş verme reddedilir.
    assert.match((await siparisVer(c.sa, oneri, [baslik(a)], [pay(k1, a, '10', '10'), pay(k2, a, '4', '5')])).body, new RegExp(SIPARIS_ILETILERI.bekleyenVar));
    assert.equal((await kaydet(c.sa, { ...govde(oneri), durum: 'siparis_verildi' })).statusCode, 422);
    // S2: satın alma öneriyi onaylayamaz; R5: öneren (onay yetkisi olsa da) onaylayamaz.
    assert.equal((await oneriKarari(c.sa, oneri, 'onay')).statusCode, 403);
    assert.equal((await oneriKarari(c.yonetici, oneri, 'onay')).statusCode, 403);
    const ret = tamam<Talep>(await oneriKarari(c.mudur, oneri, 'ret'));
    assert.equal(ret.durum, 'onayda');
    assert.equal(ret.siparisOnerisi ?? null, null);
    // 5046: karar yalnız önerene gider; yetkisiz deneme haber bırakmaz.
    assert.deepEqual(await oneriHaberleri(t.id), [{ tur: 'satin-alma.oneri-reddedildi', kisi: yoneticiId, baslik: `Reddedilen sipariş önerisi: ${t.no}`, metin: t.baslik }]);
    // Tutarı düşüren sipariş onaysızdır.
    const r = tamam<Talep>(await siparisVer(c.sa, ret, [baslik(a)], [pay(k1, a, '10', '9'), pay(k2, a, '4', '5')]));
    assert.equal(r.durum, 'siparis_verildi');
  });

  test('SAT-3574-1 R2: siparişte açılan firma karşılaştırmaya ve teklif sayısına girmez', async () => {
    const { t, k1, k2, a } = await onayli();
    const yeniId = randomUUID();
    const oneri = tamam<Talep>(await siparisVer(c.sa, t, [baslik(a), baslik(yeniId, { yeniFirma: { firmaId: firmaY, paraBirimi: 'TRY', vadeGun: 0, terminGun: null } })],
      [pay(k1, yeniId, '10', '8'), pay(k2, a, '4', '5')], 'ORN Y ucuz ve hazır'));
    const son = tamam<Talep>(await oneriKarari(c.mudur, oneri, 'onay'));
    assert.equal(son.durum, 'siparis_verildi');
    assert.deepEqual((await oneriHaberleri(t.id)).map((x) => [x.tur, x.kisi, x.metin]), [['satin-alma.oneri-onaylandi', kisi.satinalma, t.baslik]]);
    const y = son.teklifler.find((q) => q.id === yeniId)!;
    assert.equal(y.kaynak, 'siparis');
    const d = tamam<DegerlendirmeCevabi>(await istek(c.sa, 'GET', `/satin-alma-talepleri/${t.id}/degerlendirme`));
    assert.equal(d.teklifler.some((x) => x.teklifId === yeniId), false);
    // Teklifi olan firma "başka firma" olarak açılamaz.
    const { t: t2, k1: m1, k2: m2, a: a2 } = await onayli();
    const yeni2 = randomUUID();
    assert.equal((await siparisVer(c.sa, t2, [baslik(a2), baslik(yeni2, { yeniFirma: { firmaId: firmaB, paraBirimi: 'TRY', vadeGun: 0, terminGun: null } })],
      [pay(m1, yeni2, '10', '8'), pay(m2, a2, '4', '5')], 'x')).statusCode, 422);
  });

  test('SAT-3574-1 S2 a, 3574-2a S1 a: satın alma siparişteki kalemi azaltır; artışı önerir, onay yetkilisi onaylar', async () => {
    const { t, k1, k2, a } = await onayli();
    const s = tamam<Talep>(await siparisVer(c.sa, t, [baslik(a)], [pay(k1, a, '10', '10'), pay(k2, a, '4', '5')]));
    const degistir = (kim: string, x: Talep, miktar: string) =>
      istek(kim, 'POST', `/satin-alma-talepleri/${x.id}/siparis-kalemi-degistir`, { kalemId: k2, miktar, birim: 'adet', gerekce: 'ORN deneme', surum: x.surum });
    const az = tamam<Talep>(await degistir(c.sa, s, '3'));
    assert.equal(az.kalemler.find((x) => x.id === k2)!.miktar, '3');
    const oneri = tamam<Talep>(await degistir(c.sa, az, '5'));
    assert.deepEqual([oneri.siparisOnerisi?.tur, oneri.kalemler.find((x) => x.id === k2)!.miktar], ['siparis-degistir', '3']);
    const cok = tamam<Talep>(await istek(c.mudur, 'POST', `/satin-alma-talepleri/${t.id}/siparis-onerisi-karari`, { sonuc: 'onay', notlar: '', surum: oneri.surum }));
    assert.equal(cok.kalemler.find((x) => x.id === k2)!.miktar, '5');
  });
  test('4467 D3: KDV oranı sipariş verilirken seçilir (o günün geçerli oranlarından); geçersiz oran siparişi vermez; onaya düşen siparişte onayla yazılır', async () => {
    const sec = tamam<KdvSecenekleriCevabi>(await istek(c.sa, 'GET', '/satin-alma-kdv-secenekleri?tarih=2026-11-22'));
    assert.equal(sec.genel, '20');
    assert.ok(sec.oranlar.includes('10'));
    assert.equal((await istek(c.talep, 'GET', '/satin-alma-kdv-secenekleri?tarih=2026-11-22')).statusCode, 403, 'siparişi vermeyen okumaz');
    // Yalnız satın almayı okuyan (yazma yok) da okumaz: seçenek siparişi verenindir.
    await vt().tx(async (db) => {
      const rol = (await db.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('gecici_sa_oku_4467', 'Geçici satın alma okuyan') RETURNING id"))!;
      await db.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'satin-alma.oku')", [rol.id]);
    });
    const okuyan = await rolluKisi('sa-okuyan-4467', 'gecici_sa_oku_4467');
    assert.equal((await istek(okuyan, 'GET', '/satin-alma-acilis')).statusCode, 200, 'okuyan satın almayı görür');
    assert.equal((await istek(okuyan, 'GET', '/satin-alma-kdv-secenekleri?tarih=2026-11-22')).statusCode, 403, 'okuyan KDV seçeneklerini almaz');
    const kdvi = async (t: Talep, teklifId: string) => tamam<SiparisTakibiCevabi>(await istek(c.sa, 'GET', `/satin-alma-talepleri/${t.id}/siparis-takibi`))
      .siparisler.find((x) => x.teklifId === teklifId)!;
    // Geçersiz oran: sipariş verilmez, talep onaylı kalır.
    const { t, k1, k2, a } = await onayli();
    const red = await siparisVer(c.sa, t, [baslik(a, { kdvOrani: '18' })], [pay(k1, a, '10', '10'), pay(k2, a, '4', '5')]);
    assert.deepEqual([red.statusCode, (red.json() as { mesaj?: string }).mesaj], [422, ILETILER.planKdvGecersiz]);
    // Seçilen oran siparişe elle seçim olarak yazılır; seçilmezse genel oran (elle değil).
    const r = tamam<Talep>(await siparisVer(c.sa, t, [baslik(a, { kdvOrani: '10' })], [pay(k1, a, '10', '10'), pay(k2, a, '4', '5')]));
    assert.equal(r.durum, 'siparis_verildi');
    const s1 = await kdvi(r, a);
    assert.deepEqual([s1.kdvOrani, s1.kdvElle], ['10', true]);
    const ikinci = await onayli();
    const r2 = tamam<Talep>(await siparisVer(c.sa, ikinci.t, [baslik(ikinci.a)], [pay(ikinci.k1, ikinci.a, '10', '10'), pay(ikinci.k2, ikinci.a, '4', '5')]));
    const s2 = await kdvi(r2, ikinci.a);
    assert.deepEqual([s2.kdvOrani, s2.kdvElle], ['20', false]);
    // Onaya düşen sipariş (kararda olmayan firma B): oran öneriyle saklanır, onayda yazılır.
    const u = await onayli();
    const oneri = tamam<Talep>(await siparisVer(c.sa, u.t, [baslik(u.b, { kdvOrani: '10' })], [pay(u.k1, u.b, '10', '12'), pay(u.k2, u.b, '4', '5')], 'ORN B daha erken'));
    assert.ok(oneri.siparisOnerisi);
    const onaylandi = tamam<Talep>(await oneriKarari(c.mudur, oneri, 'onay'));
    assert.equal(onaylandi.durum, 'siparis_verildi');
    const s3 = await kdvi(onaylandi, u.b);
    assert.deepEqual([s3.kdvOrani, s3.kdvElle], ['10', true]);
    // Onayda oran yeniden denetlenir: öneride saklanan oran o günün oranlarında yoksa onay sipariş vermez.
    const e = await onayli();
    const oneri2 = tamam<Talep>(await siparisVer(c.sa, e.t, [baslik(e.b, { kdvOrani: '10' })], [pay(e.k1, e.b, '10', '12'), pay(e.k2, e.b, '4', '5')], 'ORN B daha erken'));
    await vt().tx((db) => db.sorgu(`UPDATE satin_alma_siparis_onerisi SET govde = jsonb_set(govde, '{siparisler,0,kdvOrani}', '"18"') WHERE talep_id = $1`, [e.t.id]));
    const red2 = await oneriKarari(c.mudur, oneri2, 'onay');
    assert.deepEqual([red2.statusCode, (red2.json() as { mesaj?: string }).mesaj], [422, ILETILER.planKdvGecersiz]);
  });
  test('4467 D6: teklif koşulu siparişte değişir ve teklife yazılır; iskonto onaysız (tutar düşer), vade onaya düşer ve yalnız onayda yazılır; öneriden sonra teklif değişirse onay reddedilir', async () => {
    const kosul = (ek: Record<string, unknown> = {}) => ({ avansYuzdesi: '0', vadeGun: 30, iskontoYuzdesi: '0', nakliye: '0', nakliyeDahil: true, teslimSekli: '', ...ek });
    const teklifi = (t: Talep, id: string) => t.teklifler.find((q) => q.id === id)!;
    // İskonto ve teslim şekli: tutar düşer, onay gerekmez; teklife yazılır, önce/sonra harekette.
    const { t, k1, k2, a } = await onayli();
    const r = tamam<Talep>(await siparisVer(c.sa, t, [baslik(a, { kosul: kosul({ iskontoYuzdesi: '10', teslimSekli: 'DAP' }) })], [pay(k1, a, '10', '10'), pay(k2, a, '4', '5')]));
    assert.equal(r.durum, 'siparis_verildi');
    assert.deepEqual([Number(teklifi(r, a).iskontoYuzdesi), teklifi(r, a).teslimSekli, teklifi(r, a).vadeGun], [10, 'DAP', 30]);
    const metin = r.hareketler.at(-1)!.metin;
    assert.ok(metin.includes('iskonto % 0 → 10') && metin.includes('teslim şekli - → DAP'), metin);
    // Başka firmada koşul gönderilmez (koşulu firma satırındadır).
    const y = await onayli();
    const yeni = randomUUID();
    const red = await siparisVer(c.sa, y.t, [{ ...baslik(yeni, { yeniFirma: { firmaId: firmaY, paraBirimi: 'TRY', vadeGun: 0, terminGun: null } }), kosul: kosul() }],
      [pay(y.k1, yeni, '10', '10'), pay(y.k2, yeni, '4', '5')], 'ORN');
    assert.deepEqual([red.statusCode, (red.json() as { mesaj?: string }).mesaj], [422, SIPARIS_ILETILERI.kosulYeniFirma]);
    // Vade değişikliği tutarı artırmasa da onaya düşer; teklif öneride değişmez, onayda yazılır.
    const u = await onayli();
    const oneri = tamam<Talep>(await siparisVer(c.sa, u.t, [baslik(u.a, { kosul: kosul({ vadeGun: 60 }) })], [pay(u.k1, u.a, '10', '10'), pay(u.k2, u.a, '4', '5')], 'ORN uzun vade'));
    assert.ok(oneri.siparisOnerisi);
    assert.equal(teklifi(oneri, u.a).vadeGun, 30, 'öneride teklif yazılmaz');
    assert.ok(oneri.hareketler.at(-1)!.metin.includes('vade gün 30 → 60'));
    const onaylandi = tamam<Talep>(await oneriKarari(c.mudur, oneri, 'onay'));
    assert.deepEqual([onaylandi.durum, teklifi(onaylandi, u.a).vadeGun], ['siparis_verildi', 60]);
    // Öneriden sonra teklifin koşulu değişirse onay eski içeriğe verilmiş olur: reddedilir.
    const e = await onayli();
    const oneri2 = tamam<Talep>(await siparisVer(c.sa, e.t, [baslik(e.a, { kosul: kosul({ avansYuzdesi: '20' }) })], [pay(e.k1, e.a, '10', '10'), pay(e.k2, e.a, '4', '5')], 'ORN avans'));
    assert.ok(oneri2.siparisOnerisi);
    await vt().tx((db) => db.sorgu('UPDATE satin_alma_teklif SET iskonto_yuzdesi = 5 WHERE talep_id = $1 AND id = $2', [e.t.id, e.a]));
    const eski = await oneriKarari(c.mudur, oneri2, 'onay');
    assert.deepEqual([eski.statusCode, (eski.json() as { mesaj?: string }).mesaj], [422, SIPARIS_ILETILERI.oneriKosulDegisti]);
  });

  // 4661 a: kayıtlı olmayan tedarikçinin teklifi girilir ve karşılaştırılır; firma bağlanmadan karar onaya gitmez, onaylanmaz, sipariş verilmez.
  const kayitsizYap = async (t: Talep, teklifId: string): Promise<Talep> => {
    await vt().tx((db) => db.sorgu("UPDATE satin_alma_teklif SET firma_id = NULL, tedarikci_adi = 'ORN Kayitsiz' WHERE talep_id = $1 AND id = $2", [t.id, teklifId]));
    return { ...t, teklifler: t.teklifler.map((q) => (q.id === teklifId ? { ...q, firmaId: null, tedarikciAdi: 'ORN Kayitsiz' } : q)) };
  };
  const bagla = (kim: string, t: Talep, teklifId: string, firmaId: number) =>
    istek(kim, 'POST', `/satin-alma-talepleri/${t.id}/teklifler/${teklifId}/firma-bagla`, { firmaId, surum: t.surum });
  const kayitsizMesaj = ILETILER.kayitsizFirma(['ORN Kayitsiz']);
  const red = (r: { statusCode: number; json: () => unknown }) => [r.statusCode, (r.json() as { mesaj?: string }).mesaj];

  test('4661 D1: kayıtsız teklif girilir; tek ya da bölünmüş kararla onaya gitmez; kayıtlı firmaya bağlanınca fiyat aynı kalır ve onaya gider', async () => {
    const g: TalepGovdesi = {
      id: randomUUID(), baslik: 'ORN kayıtsız talep', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const [k1, k2] = t.kalemler.map((k) => k.id) as [string, string];
    const a = teklif(firmaA, 'ORN Tedarik A', [[k1, '12'], [k2, '6']]);
    const q = { ...teklif(firmaA, 'ORN Kayitsiz', [[k1, '10'], [k2, '5']]), firmaId: null };
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: [a, q] }));
    assert.deepEqual(deg.teklifler.map((x) => [x.tedarikciAdi, x.firmaId, x.ilkToplam]), [['ORN Tedarik A', firmaA, '144'], ['ORN Kayitsiz', null, '120']]);
    const karar = { bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] };
    assert.deepEqual(red(await kaydet(c.sa, { ...govde(deg), durum: 'onayda', karar: { ...karar, mod: 'tek', teklifId: q.id } })), [422, kayitsizMesaj]);
    assert.deepEqual(red(await kaydet(c.sa, { ...govde(deg), durum: 'onayda',
      karar: { ...karar, mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: k1, teklifId: a.id }, { kalemId: k2, teklifId: q.id }] } })), [422, kayitsizMesaj]);
    // Bağlama: firmasının teklifi olan firmaya bağlanmaz; başka kayıtlı firmaya bağlanınca fiyat ve vade aynı kalır, geçmişe yazılır.
    assert.deepEqual(red(await bagla(c.sa, deg, q.id, firmaA)), [422, ILETILER.firmaBagliTeklifVar('ORN Tedarik A')]);
    assert.equal((await bagla(c.talep, deg, q.id, firmaY)).statusCode, 403);
    const bagli = tamam<Talep>(await bagla(c.sa, deg, q.id, firmaY));
    const bq = bagli.teklifler.find((x) => x.id === q.id)!;
    assert.deepEqual([bq.firmaId, bq.tedarikciAdi, bq.ilkToplam, bq.vadeGun, bq.fiyatlar.map((f) => f.birimFiyat)], [firmaY, 'ORN Tedarik Y', '120', 30, ['10', '5']]);
    assert.equal(bagli.hareketler.at(-1)!.metin, 'ORN Kayitsiz, ORN Tedarik Y firmasına bağlandı');
    assert.deepEqual(red(await bagla(c.sa, bagli, q.id, firmaB)), [422, ILETILER.firmaBaglanamaz]);
    const ond = tamam<Talep>(await kaydet(c.sa, { ...govde(bagli), durum: 'onayda', karar: { ...karar, mod: 'tek', teklifId: q.id } }));
    assert.equal(ond.durum, 'onayda');
  });

  test('4661 D1: sunucu kayıtsız firmaya hiçbir yoldan sipariş vermez (doğrudan kaydet, sipariş ver, öneri onayı, karar onayı); onaylı kararda bağlanınca onay düşmez', async () => {
    // Kart öncesi onaylanmış, siparişe dönmemiş karar: teklif sonradan kayıtsız (veri) yapılır.
    const o = await onayli();
    const t = await kayitsizYap(o.t, o.a);
    const sip = [{ teklifId: o.a, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05' }];
    assert.deepEqual(red(await kaydet(c.sa, { ...govde(t), durum: 'siparis_verildi', karar: { ...t.karar!, siparisler: sip } })), [422, kayitsizMesaj]);
    assert.deepEqual(red(await siparisVer(c.sa, t, [baslik(o.a)], [pay(o.k1, o.a, '10', '10'), pay(o.k2, o.a, '4', '5')])), [422, kayitsizMesaj]);
    // Firma sipariş verilirken bağlanır: onay düşmez, sipariş verilir.
    const bagli = tamam<Talep>(await bagla(c.sa, t, o.a, firmaY));
    assert.deepEqual([bagli.statu, bagli.onaylar.length, bagli.karar?.teklifId], ['teklif_onaylandi', 1, o.a]);
    assert.equal(tamam<Talep>(await siparisVer(c.sa, bagli, [baslik(o.a)], [pay(o.k1, o.a, '10', '10'), pay(o.k2, o.a, '4', '5')])).durum, 'siparis_verildi');
    // Öneri onayı: öneri kayıtlı firmayla kurulmuş, onaydan önce firma kayıtsız kalmışsa uygulanmaz.
    const u = await onayli();
    const oneri = tamam<Talep>(await siparisVer(c.sa, u.t, [baslik(u.a, { kosul: { avansYuzdesi: '0', vadeGun: 60, iskontoYuzdesi: '0', nakliye: '0', nakliyeDahil: true, teslimSekli: '' } })],
      [pay(u.k1, u.a, '10', '10'), pay(u.k2, u.a, '4', '5')], 'ORN uzun vade'));
    assert.ok(oneri.siparisOnerisi);
    assert.deepEqual(red(await oneriKarari(c.mudur, await kayitsizYap(oneri, u.a), 'onay')), [422, kayitsizMesaj]);
    // Karar onayı: onaydaki kararın teklifi kayıtsızsa onaylanmaz.
    const v = await onayli();
    const geri = tamam<Talep>(await kaydet(c.sa, { ...govde(v.t), durum: 'degerlendirme' }));
    const ond = await kayitsizYap(tamam<Talep>(await kaydet(c.sa, { ...govde(geri), durum: 'onayda' })), v.a);
    const onay = await istek(c.mudur, 'POST', `/satin-alma-talepleri/${ond.id}/karar-onayi`, { sonuc: 'onay', notlar: '', surum: ond.surum });
    assert.deepEqual(red(onay), [422, kayitsizMesaj]);
    // Ret serbesttir (karar değerlendirmeye döner).
    assert.equal(tamam<Talep>(await istek(c.mudur, 'POST', `/satin-alma-talepleri/${ond.id}/karar-onayi`, { sonuc: 'ret', notlar: 'ORN firma kayıtsız', surum: ond.surum })).durum, 'degerlendirme');
  });

  test('4661 D1: eski kayıtsız sipariş firmaya bağlanınca Logo kuyruğuna bir kez girer; ikinci bağlama yok', async () => {
    const o = await onayli();
    const s = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a)], [pay(o.k1, o.a, '10', '10'), pay(o.k2, o.a, '4', '5')]));
    const t = await kayitsizYap(s, o.a);
    await vt().tx((db) => db.sorgu("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'hata', logo_hata = $3, logo_gonderim_zamani = now() WHERE talep_id = $1 AND teklif_id = $2",
      [t.id, o.a, ILETILER.logoKayitsizTedarikci]));
    const logo = () => vt().tx((db) => db.sorgu<{ d: string | null; h: string | null }>('SELECT logo_gonderim_durumu AS d, logo_hata AS h FROM satin_alma_siparis WHERE talep_id = $1', [t.id]));
    const bagli = tamam<Talep>(await bagla(c.sa, t, o.a, firmaY));
    assert.deepEqual(await logo(), [{ d: 'bekliyor', h: null }]);
    assert.deepEqual([bagli.durum, bagli.teklifler.find((x) => x.id === o.a)!.firmaId], ['siparis_verildi', firmaY]);
    assert.deepEqual(red(await bagla(c.sa, bagli, o.a, firmaB)), [422, ILETILER.firmaBaglanamaz]);
    assert.deepEqual(await logo(), [{ d: 'bekliyor', h: null }]);
  });

  test('4661 D1: başka Logo hatasıyla duran kayıtsız sipariş firmaya bağlanınca hatada kalır (yeniden denenmez)', async () => {
    const o = await onayli();
    const s = tamam<Talep>(await siparisVer(c.sa, o.t, [baslik(o.a)], [pay(o.k1, o.a, '10', '10'), pay(o.k2, o.a, '4', '5')]));
    const t = await kayitsizYap(s, o.a);
    await vt().tx((db) => db.sorgu("UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'hata', logo_hata = 'ORN baska Logo hatasi', logo_gonderim_zamani = now() WHERE talep_id = $1 AND teklif_id = $2",
      [t.id, o.a]));
    const bagli = tamam<Talep>(await bagla(c.sa, t, o.a, firmaY));
    assert.equal(bagli.teklifler.find((x) => x.id === o.a)!.firmaId, firmaY);
    assert.deepEqual(await vt().tx((db) => db.sorgu<{ d: string | null; h: string | null }>('SELECT logo_gonderim_durumu AS d, logo_hata AS h FROM satin_alma_siparis WHERE talep_id = $1', [t.id])),
      [{ d: 'hata', h: 'ORN baska Logo hatasi' }]);
  });
});
