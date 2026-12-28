import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, DegerlendirmeCevabi, Talebim, TalepKaydi as Talep, TalepGovdesi } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { ILETILER } from './kurallar.ts';
import { KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;

// 3401-1 a: fiyat kapısı. Fiyat görür = satin-alma.fiyat-oku, yaz ya da onayla; yalnız satin-alma.oku (planlama) talebi, kalemi, tedarikçiyi,
// termini ve durumu görür, fiyatı görmez. Talaş satış fiyatı yalnız finans.maliyet-oku'ya gelir. Hepsi gerçek giriş ve gerçek rollerle sınanır.
// 4557: fiyat kararının onayı ve reti tek komutla (Talepler tablosundaki pencere). Kurallar kaydet yolundakiyle aynıdır: yetki, sıra, ret notu, sürüm.
describe('satın alma karar onayı ucu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let firmaA = 0;
  let firmaB = 0;
  let firmaK = 0;
  const c: Record<'yonetici' | 'sa' | 'mudur' | 'vekil', string> = { yonetici: '', sa: '', mudur: '', vekil: '' };
  const kisi: Record<string, number> = {};
  const vt = () => ortam!.vt;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({ method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez } });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `ORN ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    return giris(kullaniciAdi);
  }
  const kalem = (adi: string) => ({ id: randomUUID(), katalogId: null, ad: adi, ozellik: '', miktar: '10', birim: 'adet', kategori: '' });
  const yeniTalep = (): TalepGovdesi => ({
    id: randomUUID(), baslik: 'ORN talep', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-10-30', notlar: '',
    durum: 'taslak', iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-RULMAN-6204')], teklifIstekleri: [],
    teklifler: [], karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }],
    senaryolar: [],
  });
  const teklif = (kalemler: { id: string }[], firmaId: number | null = firmaA, tedarikciAdi = 'ORN Tedarik A', fiyat = '12') => ({
    id: randomUUID(), firmaId, tedarikciAdi, teklifTarihi: '2026-10-05', gecerlilik: null,
    paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7,
    vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0,
    fiyatlar: kalemler.map((k) => ({ kalemId: k.id, birimFiyat: fiyat })),
  });
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t as unknown as Record<string, unknown>;
    return g as Record<string, unknown> & { id: string };
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const karar = (cerez: string, t: Talep, sonuc: 'onay' | 'ret', notlar = '', surum = t.surum) =>
    istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/karar-onayi`, { sonuc, notlar, surum });
  // Onaya gönderilmiş, kararı verilmiş talep. `acan` talebi açar; `ek` teklifleri ve kararı değiştirir (bölünmüş, kayıtsız tedarikçi).
  type Teklif = ReturnType<typeof teklif>;
  type KararEki = { teklifler: Teklif[]; karar: Record<string, unknown> };
  async function degerlendirmede(acan = c.sa, ek?: (k: Talep['kalemler']) => KararEki): Promise<{ deg: Talep; e: KararEki }> {
    const g = yeniTalep();
    const t = tamam<Talep>(await istek(acan, 'POST', '/satin-alma-talepleri/ac', { ...g, kalemler: [...g.kalemler, kalem('ORN-PUL-8')] }));
    const a = teklif(t.kalemler);
    const e = ek?.(t.kalemler) ?? { teklifler: [a], karar: { mod: 'tek', teklifId: a.id, bolunme: [] } };
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: e.teklifler }));
    return { deg, e };
  }
  const kararGovdesi = (e: KararEki) => ({
    gerekce: 'ORN gerekçe', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-10-07', ogrenilenler: '', sabitKurlar: [], siparisler: [], ...e.karar,
  });
  async function onaydaTalep(acan = c.sa, ek?: (k: Talep['kalemler']) => KararEki): Promise<Talep> {
    const { deg, e } = await degerlendirmede(acan, ek);
    return tamam<Talep>(await kaydet(c.sa, { ...govde(deg), durum: 'onayda', teklifler: e.teklifler, karar: kararGovdesi(e) }));
  }
  const vekaletVer = (veren: string, vekil: string) => vt().sorgu(
    `INSERT INTO kisi_vekaleti (veren_kisi_id, vekil_kisi_id, islem, baslangic, bitis, tanimlayan_kisi_id)
     VALUES ($1, $2, 'satin-alma.onayla', '2020-01-01', '2099-12-31', $1)`, [kisi[veren], kisi[vekil]]);
  const onaySayisi = async (talepId: string) => Number((await vt().tek<{ n: string }>('SELECT count(*) AS n FROM satin_alma_onay WHERE talep_id = $1', [talepId]))!.n);
  const acilisTalebi = async (id: string) => tamam<AcilisCevabi>(await istek(c.mudur, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === id)!;

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_karar_onayi');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    // 4577: dört göz varsayılanı kapalı; bu dosya kuralın açık hâlini sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.dort-goz', 'true', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.vekil = await rolluKisi('vekil', 'planlama_proje');
    await vekaletVer('mudur', 'vekil');
    const firmaAc = async (ad: string): Promise<number> => {
      const id = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma.id;
      tamam(await istek(c.yonetici, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return id;
    };
    firmaA = await firmaAc('ORN Tedarik A');
    firmaB = await firmaAc('ORN Tedarik B');
    firmaK = await firmaAc('ORN Kayıtsız Tedarik');
  });
  after(async () => { await ortam?.kaldir(); });

  test('4918: Talepler cevabındaki sürümle fiyat onayı ve reti; onaylı kararda ve onay yetkisi olmayanda sürüm gelmez', async () => {
    const satir = async (cerez: string, id: string): Promise<Talebim> =>
      tamam<{ talepler: Talebim[] }>(await istek(cerez, 'GET', '/satin-alma-taleplerim?sinir=500&kapsam=hepsi')).talepler.find((x) => x.id === id)!;
    const onaylanan = await onaydaTalep();
    assert.equal((await satir(c.vekil, onaylanan.id)).surum, onaylanan.surum);
    tamam(await karar(c.mudur, onaylanan, 'onay', '', (await satir(c.mudur, onaylanan.id)).surum));
    assert.equal((await satir(c.mudur, onaylanan.id)).surum, undefined);
    const reddedilen = await onaydaTalep(c.yonetici);
    assert.equal((await satir(c.sa, reddedilen.id)).surum, undefined);
    assert.equal(tamam<Talep>(await karar(c.mudur, reddedilen, 'ret', 'ORN pahalı', (await satir(c.mudur, reddedilen.id)).surum)).durum, 'degerlendirme');
  });

  test('onaylayan onaylar: karar onaylı, onay kaydı ve hareket yazılır; değerlendirme kararın tedarikçisini adıyla verir', async () => {
    const t = await onaydaTalep();
    const d = tamam<DegerlendirmeCevabi>(await istek(c.mudur, 'GET', `/satin-alma-talepleri/${t.id}/degerlendirme`));
    assert.deepEqual(d.karar?.firmalar, ['ORN Tedarik A']);
    const sonra = tamam<Talep>(await karar(c.mudur, t, 'onay', 'ORN uygun'));
    assert.equal(sonra.durum, 'onayda');
    // Risk 4557 a: komut yalnız onay, hareket ve sürümü yazar; kalemler, teklifler ve karar olduğu gibi kalır.
    assert.deepEqual([sonra.kalemler, sonra.teklifler, sonra.karar, sonra.teklifIstekleri], [t.kalemler, t.teklifler, t.karar, t.teklifIstekleri]);
    assert.equal(sonra.surum, t.surum + 1);
    assert.deepEqual(sonra.onaylar.map((o) => [o.sonuc, o.kisiId, o.notlar]), [['onay', kisi.mudur, 'ORN uygun']]);
    assert.equal(sonra.hareketler.at(-1)?.metin, 'Onaylandı: ORN uygun');
    assert.equal((await acilisTalebi(t.id)).onaylar.length, 1);
    // Onaylanmış kararda ikinci karar sıra dışıdır.
    const ikinci = await karar(c.mudur, sonra, 'onay');
    assert.equal(ikinci.statusCode, 422, ikinci.body);
    assert.equal((ikinci.json() as { kod: string }).kod, 'GECERSIZ');
  });

  test('ret notu zorunlu; notlu ret kararı değerlendirmeye döndürür', async () => {
    const t = await onaydaTalep();
    const notsuz = await karar(c.mudur, t, 'ret', '  ');
    assert.equal((notsuz.json() as { kod: string }).kod, 'DOGRULAMA', notsuz.body);
    const sonra = tamam<Talep>(await karar(c.mudur, t, 'ret', 'ORN fiyat yüksek'));
    assert.equal(sonra.durum, 'degerlendirme');
    assert.deepEqual(sonra.onaylar.map((o) => [o.sonuc, o.notlar]), [['ret', 'ORN fiyat yüksek']]);
    assert.equal(sonra.hareketler.at(-1)?.metin, 'Reddedildi: ORN fiyat yüksek');
  });

  test('onay işlemi olmayan yazamaz; eski sürüm reddedilir; onayda olmayan talepte sıra dışı', async () => {
    const t = await onaydaTalep();
    assert.equal((await karar(c.sa, t, 'onay')).statusCode, 403);
    const eski = await karar(c.mudur, t, 'onay', '', t.surum - 1);
    assert.equal(eski.statusCode, 409, eski.body);
    const taslak = tamam<Talep>(await istek(c.sa, 'POST', '/satin-alma-talepleri/ac', yeniTalep()));
    assert.equal((await karar(c.mudur, taslak, 'onay')).statusCode, 422);
    assert.equal((await acilisTalebi(t.id)).onaylar.length, 0);
  });

  test('kararı olan ama onayda olmayan ve onayda olup kararı olmayan talepte sıra dışı; onay yazılmaz', async () => {
    const { deg, e } = await degerlendirmede();
    const kararli = tamam<Talep>(await kaydet(c.sa, { ...govde(deg), teklifler: e.teklifler, karar: kararGovdesi(e) }));
    assert.equal(kararli.durum, 'degerlendirme');
    assert.notEqual(kararli.karar, null);
    const r = await karar(c.mudur, kararli, 'onay');
    assert.equal(r.statusCode, 422, r.body);
    assert.match(r.body, new RegExp(ILETILER.kararOnayiSirasi));
    assert.equal(await onaySayisi(kararli.id), 0);
    // Kararı olmadan onaya gönderilmiş talepte de onaylanacak fiyat yoktur.
    const { deg: d2, e: e2 } = await degerlendirmede();
    const kararsiz = tamam<Talep>(await kaydet(c.sa, { ...govde(d2), durum: 'onayda', teklifler: e2.teklifler, karar: null }));
    assert.deepEqual([kararsiz.durum, kararsiz.karar], ['onayda', null]);
    const r2 = await karar(c.mudur, kararsiz, 'onay');
    assert.equal(r2.statusCode, 422, r2.body);
    assert.equal(await onaySayisi(kararsiz.id), 0);
  });

  test('bölünmüş kararda değerlendirme kararın bütün tedarikçilerini, kayıtsız tedarikçiyi yazılı adıyla verir', async () => {
    let kayitsiz = '';
    const t = await onaydaTalep(c.sa, (k) => {
      const a = teklif(k, firmaA, 'ORN Tedarik A');
      const b = teklif(k, firmaB, 'ORN Tedarik B', '11');
      const x = teklif(k, firmaK, 'ORN Kayıtsız Tedarik', '13');
      kayitsiz = x.id;
      return { teklifler: [a, b, x], karar: { mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: k[0]!.id, teklifId: b.id }, { kalemId: k[1]!.id, teklifId: x.id }] } };
    });
    // 4661: kayıtsız teklif artık onaya gitmez; kart öncesi kalmış karar firması boşaltılarak kurulur.
    await ortam!.sahip.sorgu('UPDATE satin_alma_teklif SET firma_id = NULL WHERE id = $1', [kayitsiz]);
    const d = tamam<DegerlendirmeCevabi>(await istek(c.mudur, 'GET', `/satin-alma-talepleri/${t.id}/degerlendirme`));
    assert.deepEqual([...(d.karar?.firmalar ?? [])].sort(), ['ORN Kayıtsız Tedarik', 'ORN Tedarik B']);
  });

  test('dört göz: talebi açan onaylayan bu uçtan onaylayamaz, vekili de; vekil başka talepte verenin adına onaylar', async () => {
    const kendi = await onaydaTalep(c.mudur);
    const r = await karar(c.mudur, kendi, 'onay');
    assert.equal(r.statusCode, 403, r.body);
    assert.match(r.body, new RegExp(ILETILER.dortGozTalepEden));
    const v = await karar(c.vekil, kendi, 'onay');
    assert.equal(v.statusCode, 403, v.body);
    assert.equal(await onaySayisi(kendi.id), 0);
    const t = await onaydaTalep();
    const sonra = tamam<Talep>(await karar(c.vekil, t, 'onay'));
    assert.deepEqual([sonra.onaylar.at(-1)?.kisiId, sonra.onaylar.at(-1)?.vekaletenAdi], [kisi.vekil, 'ORN mudur']);
  });
});
