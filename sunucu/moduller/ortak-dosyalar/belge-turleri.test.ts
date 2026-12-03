import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Db } from '#cekirdek/db.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { BelgeTurleriCevabi, GecmisCevabi, Klasor, OrtakDosya, YetkiCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kayitBagiKaynaklariKaydet } from './disari.ts';
import { ILETILER } from './kurallar.ts';

// 4179 a: belge türü ve ayrıntı alanları. Kayıt kaynağı sahtedir: bağlanan kaydın başlığını ve adresini sunucunun kaynaktan
// yeniden okuduğu, kaynağın yetkisi olmayanın bağlayamadığı sahte kaynakla ölçülür (gerçek kaynaklar kendi modüllerinde sınanır).
const PAROLA = 'dogru-parola-1';
interface Oturum { cerez: string; id: number }
const pdf = (): Buffer => Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(1200)]);
const ozetOf = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

const SAHTE_MALZEME: KayitAramaKaynagi<Db> = {
  tur: 'malzeme', yetki: ['sayfa.ortak-dosyalar'],
  ara: async (_db, istek) => [
    { anahtar: '12', baslik: 'ORN-P-1042', aciklama: 'ORN Flanş', yol: '/malzemeler/12' as const },
    { anahtar: '13', baslik: 'ORN-P-2210', aciklama: null, yol: '/malzemeler/13' as const },
  ].filter((r) => r.baslik.toLowerCase().includes(istek.sade)),
};
// Kişide olmayan bir işlem ister: kayıt görünmez sayılır.
const YETKISIZ_EMIR: KayitAramaKaynagi<Db> = {
  tur: 'emir', yetki: ['ortak-dosyalar.yetki-ver'],
  ara: async () => [{ anahtar: '5', baslik: 'ORN-UE-1', aciklama: null, yol: '/uretim-emirleri/5' }],
};

describe('ortak dosyalar belge türü ve alanları (4179 a; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Oturum;
  let ekleyen: Oturum;
  let goren: Oturum;
  const rolId = new Map<string, number>();
  let sayac = 0;
  let klasor: Klasor;
  let tanim: BelgeTurleriCevabi;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    return ortam.vt;
  };
  const gonder = (o: Oturum, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: o.cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
  const oku = (o: Oturum, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: o.cerez } });

  async function girisYap(rolKodu: string): Promise<Oturum> {
    const kullaniciAdi = `belge-${(sayac += 1)}`;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAta(db, yonetici.id, yeni, rolId.get(rolKodu) ?? 0);
      await rolAl(db, yonetici.id, yeni, yon?.id ?? 0);
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }

  async function yukle(o: Oturum, ad: string, bilgi?: unknown): Promise<LightMyRequestResponse> {
    const icerik = pdf();
    const ozet = ozetOf(icerik);
    const p = await app.inject({
      method: 'POST', url: `/api/dosyalar/${ozet}/parca`, payload: { sira: 0, toplam: 1, veri: icerik.toString('base64') }, headers: { cookie: o.cerez },
    });
    assert.equal(p.statusCode, 200, p.body);
    return gonder(o, `/ortak-dosyalar/klasorler/${klasor.id}/yukle`, { ad, ozet, ...(bilgi === undefined ? {} : { bilgi }) });
  }

  const tur = (ad: string): BelgeTurleriCevabi['turler'][number] => {
    const t = tanim.turler.find((x) => x.ad === ad);
    assert.ok(t, ad);
    return t;
  };
  const alan = (ad: string): number => {
    const a = tanim.alanlar.find((x) => x.ad === ad);
    assert.ok(a, ad);
    return a.id;
  };
  const teknikResim = (): { belgeTuruId: number; degerler: unknown[] } => ({
    belgeTuruId: tur('Müşteri teknik resim').id,
    degerler: [
      { alanId: alan('Parça'), kayit: { anahtar: 'malzeme#12', baslik: 'ORN-P-1042' } },
      { alanId: alan('DWG no'), metin: 'ORN-DWG-1042' },
      { alanId: alan('Revizyon'), metin: 'C' },
    ],
  });

  before(async () => {
    ortam = await testVeritabaniKur('ortak_dosyalar_belge');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kayitBagiKaynaklariKaydet(() => [SAHTE_MALZEME, YETKISIZ_EMIR]);
    const ilkId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'belge-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'belge-yonetici', parola: PAROLA } });
    yonetici = { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id: ilkId };
    for (const kod of ['deneme_ekler', 'deneme_gorur']) {
      const r = await ortam.vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [kod]);
      assert.ok(r);
      await ortam.vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.ortak-dosyalar')", [r.id]);
      rolId.set(kod, r.id);
    }
    ekleyen = await girisYap('deneme_ekler');
    goren = await girisYap('deneme_gorur');
    const k = await gonder(yonetici, '/ortak-dosyalar/klasorler', { ustId: null, ad: 'Çizimler' });
    assert.equal(k.statusCode, 200, k.body);
    klasor = k.json<Klasor>();
    const y = (await oku(yonetici, `/ortak-dosyalar/klasorler/${klasor.id}/yetki`)).json<YetkiCevabi>();
    const v = await gonder(yonetici, `/ortak-dosyalar/klasorler/${klasor.id}/yetki`, {
      surum: y.surum, ozelYetki: true, satirlar: [{ rolId: rolId.get('deneme_ekler'), duzey: 'ekler' }, { rolId: rolId.get('deneme_gorur'), duzey: 'gorur' }],
    });
    assert.equal(v.statusCode, 200, v.body);
    tanim = (await oku(goren, '/ortak-dosyalar/belge-turleri')).json<BelgeTurleriCevabi>();
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('başlangıç türleri gelir; teknik resimde Parça ve Revizyon zorunludur', () => {
    assert.equal(tanim.turler.length, 9);
    const t = tur('Müşteri teknik resim');
    assert.deepEqual(t.alanlar, [{ alanId: alan('Parça'), zorunlu: true }, { alanId: alan('DWG no'), zorunlu: false }, { alanId: alan('Revizyon'), zorunlu: true }]);
    assert.equal(tanim.alanlar.find((a) => a.ad === 'Parça')?.kayitTuru, 'malzeme');
  });

  test('yüklemede tür ve alanlar yazılır; kayıt başlığı ve adresi kaynaktan gelir, istemcinin yazdığı saklanmaz', async () => {
    const b = teknikResim();
    const c = await yukle(ekleyen, 'ORN-TR-1042.pdf', { ...b, degerler: [{ alanId: alan('Parça'), kayit: { anahtar: 'malzeme#12', baslik: 'ORN-P-10' } }, ...b.degerler.slice(1)] });
    assert.equal(c.statusCode, 200, c.body);
    const d = c.json<OrtakDosya>();
    assert.deepEqual(d.belgeTuru, { id: tur('Müşteri teknik resim').id, ad: 'Müşteri teknik resim' });
    const parca = d.bilgiler.find((x) => x.alanId === alan('Parça'));
    assert.deepEqual(parca?.kayit, { tur: 'malzeme', anahtar: '12', baslik: 'ORN-P-1042', aciklama: null, yol: '/malzemeler/12' as const });
    assert.equal(d.bilgiler.find((x) => x.alanId === alan('Revizyon'))?.metin, 'C');
    // Klasörü yalnız gören de türü ve kayıt başlığını görür (4179 madde 3 a).
    const liste = (await oku(goren, `/ortak-dosyalar/klasorler/${klasor.id}/dosyalar`)).json<{ dosyalar: OrtakDosya[] }>();
    assert.equal(liste.dosyalar.find((x) => x.id === d.id)?.bilgiler.length, 3);
  });

  test('zorunlu alan boşsa, alan türde yoksa, liste dışıysa ya da kayıt bulunamazsa yazılmaz', async () => {
    const t = tur('Müşteri teknik resim').id;
    const eksik = await yukle(ekleyen, 'ORN-eksik.pdf', { belgeTuruId: t, degerler: [{ alanId: alan('Revizyon'), metin: 'A' }] });
    assert.equal(eksik.statusCode, 400, eksik.body);
    assert.match(eksik.body, new RegExp(ILETILER.zorunluAlan));
    const disari = await yukle(ekleyen, 'ORN-disari.pdf', { ...teknikResim(), degerler: [...teknikResim().degerler, { alanId: alan('Teklif no'), metin: 'X' }] });
    assert.equal(disari.statusCode, 400);
    assert.match(disari.body, new RegExp(ILETILER.alanTurdeYok));
    const yok = await yukle(ekleyen, 'ORN-yok.pdf', {
      belgeTuruId: t, degerler: [{ alanId: alan('Parça'), kayit: { anahtar: 'malzeme#99', baslik: 'ORN-P-1042' } }, { alanId: alan('Revizyon'), metin: 'A' }],
    });
    assert.equal(yok.statusCode, 400);
    assert.match(yok.body, new RegExp(ILETILER.kayitBulunamadi));
    // Kayıt alanına elle de yazılır.
    const elle = await yukle(ekleyen, 'ORN-elle.pdf', { belgeTuruId: t, degerler: [{ alanId: alan('Parça'), metin: 'ORN-P-9 elle' }, { alanId: alan('Revizyon'), metin: 'A' }] });
    assert.equal(elle.statusCode, 200, elle.body);
    // Hiçbir şey yazılmadıysa dosya açılmaz (aynı transaction).
    const adlar = (await oku(goren, `/ortak-dosyalar/klasorler/${klasor.id}/dosyalar`)).json<{ dosyalar: OrtakDosya[] }>().dosyalar.map((x) => x.ad);
    assert.ok(!adlar.includes('ORN-eksik.pdf'));
  });

  test('kaynağın yetkisi kişide yoksa kayıt bağlanamaz', async () => {
    const t = tur('Üretim emri belgesi').id;
    const c = await yukle(ekleyen, 'ORN-UE.pdf', { belgeTuruId: t, degerler: [{ alanId: alan('Üretim emri'), kayit: { anahtar: 'emir#5', baslik: 'ORN-UE-1' } }] });
    assert.equal(c.statusCode, 400);
    assert.match(c.body, new RegExp(ILETILER.kayitBulunamadi));
  });

  test('bilgi düzenleme ekler düzeyi ister, sürümlüdür; yeni sürüm türü değiştirmez', async () => {
    const ilk = (await yukle(ekleyen, 'ORN-duzen.pdf')).json<OrtakDosya>();
    assert.equal(ilk.belgeTuru, null);
    const yol = `/ortak-dosyalar/klasorler/${klasor.id}/dosyalar/${ilk.id}/bilgi`;
    assert.equal((await gonder(goren, yol, { surum: ilk.surum, bilgi: teknikResim() })).statusCode, 403);
    const c = await gonder(ekleyen, yol, { surum: ilk.surum, bilgi: teknikResim() });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(c.json<OrtakDosya>().belgeTuru?.ad, 'Müşteri teknik resim');
    assert.equal((await gonder(ekleyen, yol, { surum: ilk.surum, bilgi: { belgeTuruId: null, degerler: [] } })).statusCode, 409);
    const yeniSurum = await yukle(ekleyen, 'ORN-duzen.pdf', { belgeTuruId: null, degerler: [] });
    assert.equal(yeniSurum.statusCode, 200, yeniSurum.body);
    assert.equal(yeniSurum.json<OrtakDosya>().belgeTuru?.ad, 'Müşteri teknik resim');
    // Türsüz dosyaya alan yazılmaz.
    const turSuz = await gonder(ekleyen, yol, { surum: c.json<OrtakDosya>().surum + 1, bilgi: { belgeTuruId: null, degerler: [{ alanId: alan('Revizyon'), metin: 'A' }] } });
    assert.equal(turSuz.statusCode, 400);
  });

  test('tür ve alan değişikliği klasör geçmişine yazılır; yükleme, çakışan ve reddedilen düzenleme yazılmaz (4189)', async () => {
    const olaylar = async (ad: string) => (await oku(goren, `/ortak-dosyalar/klasorler/${klasor.id}/gecmis`)).json<GecmisCevabi>().olaylar
      .filter((o) => o.dosyaAdi === ad && o.olay === 'bilgi-degisti');
    const d = (await yukle(ekleyen, 'ORN-gecmis.pdf', teknikResim())).json<OrtakDosya>();
    assert.deepEqual(await olaylar('ORN-gecmis.pdf'), []);
    const yol = `/ortak-dosyalar/klasorler/${klasor.id}/dosyalar/${d.id}/bilgi`;
    const ret = await gonder(ekleyen, yol, { surum: d.surum, bilgi: { belgeTuruId: d.belgeTuru?.id ?? null, degerler: [] } });
    assert.equal(ret.statusCode, 400, ret.body);
    assert.deepEqual(await olaylar('ORN-gecmis.pdf'), []);
    const c = await gonder(ekleyen, yol, { surum: d.surum, bilgi: { belgeTuruId: null, degerler: [] } });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((await gonder(ekleyen, yol, { surum: d.surum, bilgi: teknikResim() })).statusCode, 409);
    const [olay, ...fazla] = await olaylar('ORN-gecmis.pdf');
    assert.equal(fazla.length, 0);
    assert.ok(olay?.kisiAd, 'değiştiren kişi yazılır');
    // Olay yalnız dosyanın kendi klasörünün Geçmiş'indedir; başka klasörde dosya adı ve kişi görünmez.
    const baska = (await gonder(yonetici, '/ortak-dosyalar/klasorler', { ustId: null, ad: 'ORN başka klasör 4189' })).json<Klasor>();
    const baskaOlaylar = (await oku(yonetici, `/ortak-dosyalar/klasorler/${baska.id}/gecmis`)).json<GecmisCevabi>().olaylar;
    assert.deepEqual(baskaOlaylar.filter((o) => o.olay === 'bilgi-degisti'), []);
  });

  test('türleri ve alanları yalnız yönetici tanımlar; kullanılan alanın türü değişmez; kapalı tür yeni dosyaya verilmez', async () => {
    const yeniTur = { ad: 'Kalite sertifikası', etkin: true, alanlar: [{ alanId: alan('Parça'), zorunlu: false }] };
    assert.equal((await gonder(ekleyen, '/ortak-dosyalar/ayarlar/belge-turleri', yeniTur)).statusCode, 403);
    const acildi = await gonder(yonetici, '/ortak-dosyalar/ayarlar/belge-turleri', yeniTur);
    assert.equal(acildi.statusCode, 200, acildi.body);
    assert.equal((await gonder(yonetici, '/ortak-dosyalar/ayarlar/belge-turleri', yeniTur)).statusCode, 409);
    const liste = await gonder(yonetici, '/ortak-dosyalar/ayarlar/bilgi-alanlari', { ad: 'Malzeme sınıfı', tur: 'liste', kayitTuru: null, secenekler: ['Çelik', 'Alüminyum'], etkin: true });
    assert.equal(liste.statusCode, 200, liste.body);
    tanim = liste.json<BelgeTurleriCevabi>();
    const sertifika = tur('Kalite sertifikası');
    const d = await gonder(yonetici, `/ortak-dosyalar/ayarlar/belge-turleri/${sertifika.id}/duzenle`, {
      surum: sertifika.surum, tur: { ...yeniTur, alanlar: [{ alanId: alan('Malzeme sınıfı'), zorunlu: true }] },
    });
    assert.equal(d.statusCode, 200, d.body);
    tanim = d.json<BelgeTurleriCevabi>();
    const disi = await yukle(ekleyen, 'ORN-sert.pdf', { belgeTuruId: sertifika.id, degerler: [{ alanId: alan('Malzeme sınıfı'), metin: 'Bakır' }] });
    assert.equal(disi.statusCode, 400);
    assert.match(disi.body, new RegExp(ILETILER.listeDisi));
    assert.equal((await yukle(ekleyen, 'ORN-sert.pdf', { belgeTuruId: sertifika.id, degerler: [{ alanId: alan('Malzeme sınıfı'), metin: 'Çelik' }] })).statusCode, 200);
    const parca = tanim.alanlar.find((a) => a.ad === 'Parça');
    assert.ok(parca);
    const degis = await gonder(yonetici, `/ortak-dosyalar/ayarlar/bilgi-alanlari/${parca.id}/duzenle`, {
      surum: parca.surum, alan: { ad: 'Parça', tur: 'metin', kayitTuru: null, secenekler: [], etkin: true },
    });
    assert.equal(degis.statusCode, 400);
    assert.match(degis.body, new RegExp(ILETILER.alanTuruDegismez));
    const guncel = tur('Kalite sertifikası');
    const kapat = await gonder(yonetici, `/ortak-dosyalar/ayarlar/belge-turleri/${guncel.id}/duzenle`, {
      surum: guncel.surum, tur: { ...yeniTur, etkin: false, alanlar: [{ alanId: alan('Malzeme sınıfı'), zorunlu: true }] },
    });
    assert.equal(kapat.statusCode, 200, kapat.body);
    const kapali = await yukle(ekleyen, 'ORN-sert-2.pdf', { belgeTuruId: guncel.id, degerler: [{ alanId: alan('Malzeme sınıfı'), metin: 'Çelik' }] });
    assert.equal(kapali.statusCode, 400);
    assert.match(kapali.body, new RegExp(ILETILER.belgeTuruKapali));
  });

  test('kayıt seçimi kaynağın yetkisini ister: yetkisi olmayana boş liste döner', async () => {
    const kisi = (await oku(goren, '/ortak-dosyalar/secim/kayit/emir?q=ORN')).json<{ sonuclar: unknown[] }>();
    assert.deepEqual(kisi.sonuclar, []);
    const yon = (await oku(yonetici, '/ortak-dosyalar/secim/kayit/emir?q=ORN')).json<{ sonuclar: { id: number }[] }>();
    assert.deepEqual(yon.sonuclar.map((r) => r.id), [5]);
  });

  test('arşivdeki dosyanın bilgisi düzenlenmez', async () => {
    const d = (await yukle(ekleyen, 'ORN-arsiv.pdf')).json<OrtakDosya>();
    const a = await gonder(yonetici, `/ortak-dosyalar/klasorler/${klasor.id}/dosyalar/${d.id}/arsivle`, { surum: d.surum });
    assert.equal(a.statusCode, 200, a.body);
    const c = await gonder(yonetici, `/ortak-dosyalar/klasorler/${klasor.id}/dosyalar/${d.id}/bilgi`, { surum: a.json<OrtakDosya>().surum, bilgi: teknikResim() });
    assert.ok(c.statusCode >= 400 && c.statusCode < 500, c.body);
    assert.notEqual(c.statusCode, 409);
  });

  test('metin alanına kayıt, başka türden kayıt bağlanmaz', async () => {
    const t = tur('Müşteri teknik resim').id;
    const metinAlani = await yukle(ekleyen, 'ORN-metin-kayit.pdf', {
      belgeTuruId: t, degerler: [{ alanId: alan('Parça'), metin: 'ORN-P' }, { alanId: alan('Revizyon'), kayit: { anahtar: 'malzeme#12', baslik: 'ORN-P-1042' } }],
    });
    assert.equal(metinAlani.statusCode, 400);
    assert.match(metinAlani.body, new RegExp(ILETILER.kayitAlaniDegil));
    const baskaTur = await yukle(yonetici, 'ORN-tur-kayit.pdf', {
      belgeTuruId: t, degerler: [{ alanId: alan('Parça'), kayit: { anahtar: 'emir#5', baslik: 'ORN-UE-1' } }, { alanId: alan('Revizyon'), metin: 'A' }],
    });
    assert.equal(baskaTur.statusCode, 400);
    assert.match(baskaTur.body, new RegExp(ILETILER.kayitTuruUyusmuyor));
  });

  test('tanım düzenleme uçları yalnız yöneticide; kapatılmış alan türe eklenmez', async () => {
    const t = tur('Müşteri STEP');
    const a = tanim.alanlar.find((x) => x.ad === 'DWG no');
    assert.ok(a);
    const alanGovde = { ad: 'DWG no', tur: 'metin', kayitTuru: null, secenekler: [], etkin: true };
    assert.equal((await gonder(ekleyen, `/ortak-dosyalar/ayarlar/belge-turleri/${t.id}/duzenle`, { surum: t.surum, tur: { ad: t.ad, etkin: true, alanlar: [] } })).statusCode, 403);
    assert.equal((await gonder(ekleyen, '/ortak-dosyalar/ayarlar/bilgi-alanlari', { ...alanGovde, ad: 'ORN alan' })).statusCode, 403);
    assert.equal((await gonder(ekleyen, `/ortak-dosyalar/ayarlar/bilgi-alanlari/${a.id}/duzenle`, { surum: a.surum, alan: alanGovde })).statusCode, 403);
    const kapali = await gonder(yonetici, '/ortak-dosyalar/ayarlar/bilgi-alanlari', { ad: 'ORN kapalı alan', tur: 'metin', kayitTuru: null, secenekler: [], etkin: false });
    assert.equal(kapali.statusCode, 200, kapali.body);
    tanim = kapali.json<BelgeTurleriCevabi>();
    const ekle = await gonder(yonetici, '/ortak-dosyalar/ayarlar/belge-turleri', { ad: 'ORN kapalı alanlı tür', etkin: true, alanlar: [{ alanId: alan('ORN kapalı alan'), zorunlu: false }] });
    assert.equal(ekle.statusCode, 400);
    assert.match(ekle.body, new RegExp(ILETILER.kapaliAlan));
  });
});
