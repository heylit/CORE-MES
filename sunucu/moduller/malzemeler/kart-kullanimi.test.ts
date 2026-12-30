import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISLEMLER, type Islem } from '#paylasilan/islemler.ts';
import { kartKullanimAyrintisi } from '#paylasilan/sozlesme/malzemeler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { KART_IZI_KAYNAKLARI, KART_KULLANIMI_OKUYUCULARI, malzemelerBaglari } from '../../kablolama/malzemeler.ts';
import { kartKullanimiCozucusu, type KartKullanimiOkuyucusu } from './disari.ts';
import { tamGovde } from './test-kart.ts';
import { surumlu } from './test-surum.ts';

const PAROLA = 'dogru-parola-1';

// 4359: kullanılan kart silinemeyince ret kartın nerede kullanıldığını söyler (gerçek PostgreSQL, gerçek giriş). Modül okuyucuları
// burada sahte kaydedilir; gerçek okuyucuların kendi testleri modüllerindedir. "Diğer" sayısı kablolamanın gerçek kart izlerinden gelir.
describe('4359 silinemeyen kartın kullanıldığı yerler (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let onayci = '';
  let satinAlmaci = '';
  let satinAlmaIslemi: Islem = 'malzemeler.yaz';
  let yetkisizIslem: Islem = 'malzemeler.yaz';
  let cagri = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const istek = async (cerezi: string, url: string, govde?: unknown): Promise<LightMyRequestResponse> =>
    app.inject({
      method: 'POST', url: `/api${url}`, headers: { cookie: cerezi },
      ...(govde === undefined ? {} : { payload: (await surumlu(vt(), url, tamGovde(url, govde))) as object }),
    });
  const rolId = async (kod: string): Promise<number> => (await vt().tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
  async function girisYap(kullaniciAdi: string, rolKodu: string, aktor?: number): Promise<{ id: number; cerez: string }> {
    const yoneticiRolu = await rolId('yonetici');
    const hedefRol = await rolId(rolKodu);
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (hedefRol !== yoneticiRolu && aktor !== undefined) {
        await rolAta(db, aktor, yeni, hedefRol);
        await rolAl(db, aktor, yeni, yoneticiRolu);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { id, cerez: String(c.headers['set-cookie']).split(';')[0] ?? '' };
  }

  let sayac = 0;
  async function kartAc(cerezi: string): Promise<{ kimlik: string; no: number }> {
    const kimlik = `kkl${++sayac}`;
    const c = await istek(cerezi, `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, {
      kayit: { id: kimlik, tur: 'hammadde', fam: 'metal', com: { kod: 'HM-KKL-00001', ad: `Kullanım kart ${kimlik}`, birim: 'adet' }, onay: { durum: 'taslak' } },
      ozet: { stok_kodu: 'HM-KKL-00001', tur: 'hammadde', onay_durumu: 'taslak', benzersiz_anahtar: `HM|metal|${kimlik}`, mukerrer_gerekcesi: null },
      surum: null,
    });
    assert.equal(c.statusCode, 200, c.body);
    return { kimlik, no: (await vt().tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]))!.no };
  }
  const sil = (cerezi: string, kimlik: string) => istek(cerezi, `/malzeme-katalogu-kartlari/${kimlik}/iptal`);
  async function ret(cerezi: string, kimlik: string) {
    const c = await sil(cerezi, kimlik);
    assert.deepEqual({ durum: c.statusCode, kod: c.json().kod }, { durum: 409, kod: 'BAGIMLI_KAYIT' }, c.body);
    const g = c.json() as { mesaj: string; ayrinti: unknown };
    return { mesaj: g.mesaj, ayrinti: kartKullanimAyrintisi.parse(g.ayrinti) };
  }
  const okuyucular = (r: Readonly<Record<string, KartKullanimiOkuyucusu>>) => { kartKullanimiCozucusu(() => r); };

  before(async () => {
    ortam = await testVeritabaniKur('malzemekullanim');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    const ilk = await girisYap('kk-onayci', 'yonetici');
    onayci = ilk.cerez;
    satinAlmaci = (await girisYap('kk-satin-alma', 'satin_alma', ilk.id)).cerez;
    const sahip = new Set((await vt().sorgu<{ islem: string }>("SELECT islem FROM rol_islemi ri JOIN rol r ON r.id = ri.rol_id WHERE r.kod = 'satin_alma'")).map((s) => s.islem));
    satinAlmaIslemi = ISLEMLER.find((i) => sahip.has(i) && i.endsWith('.oku')) ?? 'malzemeler.yaz';
    yetkisizIslem = ISLEMLER.find((i) => !sahip.has(i) && i.endsWith('.oku'))!;
    assert.ok(sahip.has(satinAlmaIslemi) && !sahip.has(yetkisizIslem));
  });
  after(async () => { kartKullanimiCozucusu(() => ({})); await app?.close(); await ortam?.kaldir(); });

  test('kullanılmamış kart bugünkü gibi silinir; okuyucular çağrılmaz', async () => {
    okuyucular({ Rota: async () => { cagri++; return { kullanim: [], kapsananIzler: [] }; } });
    const k = await kartAc(onayci);
    const c = await sil(onayci, k.kimlik);
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(cagri, 0);
  });

  test('ret tür, sayı ve ilk 3 örnekle; yetkisiz tür yalnız sayıyla; hata veren okuyucu "diğer"e düşer, işlem bozulmaz', async () => {
    const k = await kartAc(satinAlmaci);
    await vt().sorgu('INSERT INTO satin_alma_tedarik_termini (malzeme_no) VALUES ($1)', [k.no]);
    const ornek = (n: number) => ({ etiket: `ORN-R-${String(n)}`, yol: `/rota/ORN-R-${String(n)}` });
    okuyucular({
      Rota: async () => ({ kullanim: [{ tur: 'rota', adet: 4, ornekler: [ornek(1), ornek(2), ornek(3), ornek(4)], okumaIslemleri: [satinAlmaIslemi] }], kapsananIzler: [] }),
      // Hata veren okuyucu: SQL hatası işlemi iptal ederdi; kayıt noktası geri alır, sonraki okumalar (kart izleri) yine koşar.
      Stok: async (db) => { await db.sorgu('SELECT * FROM boyle_bir_tablo_yok'); return { kullanim: [], kapsananIzler: [] }; },
      'Üretim emirleri': async () => ({ kullanim: [{ tur: 'üretim emri', adet: 2, ornekler: [{ etiket: 'ORN-UE-1', yol: '/emirler/1' }], okumaIslemleri: [yetkisizIslem] }], kapsananIzler: [] }),
    });
    const { mesaj, ayrinti } = await ret(satinAlmaci, k.kimlik);
    assert.deepEqual(ayrinti.kullanim, [
      { tur: 'rota', adet: 4, yetkisiz: false, ornekler: [ornek(1), ornek(2), ornek(3)] },
      { tur: 'üretim emri', adet: 2, yetkisiz: true, ornekler: [] },
    ]);
    // Satın almanın tedarik termini kart izlerinden sayılır; Stok okunamadı ve izi yok: sayı bilinmez.
    assert.deepEqual(ayrinti.diger, { adet: null, moduller: ['Satın alma', 'Stok'] });
    assert.equal(mesaj, 'Kart başka kayıtlarda kullanılıyor. Kullanıldığı yerler: 4 rota (ORN-R-1, ORN-R-2, ORN-R-3 +1), 2 üretim emri (yetkiniz dışında), diğer kayıtlar (Satın alma, Stok). Silinemez, pasife alın.');
    assert.equal(await vt().tek('SELECT 1 FROM malzeme_katalog_karti WHERE kimlik = $1 AND onay_durumu <> \'iptal\'', [k.kimlik]) !== null, true);
  });

  test('okuyucusu olmayan modülün izi sayıyla "diğer kayıt" olur', async () => {
    okuyucular({});
    const k = await kartAc(onayci);
    await vt().sorgu('INSERT INTO satin_alma_tedarik_termini (malzeme_no) VALUES ($1)', [k.no]);
    const { mesaj, ayrinti } = await ret(onayci, k.kimlik);
    assert.deepEqual(ayrinti, { kullanim: [], diger: { adet: 1, moduller: ['Satın alma'] } });
    assert.match(mesaj, /Kullanıldığı yerler: 1 diğer kayıt \(Satın alma\)\. Silinemez, pasife alın\.$/);
  });

  test('okuyucunun kapsadığı iz ikinci kez sayılmaz, kapsamadığı iz "diğer"de kalır', async () => {
    const k = await kartAc(onayci);
    await vt().sorgu('INSERT INTO satin_alma_tedarik_termini (malzeme_no) VALUES ($1)', [k.no]);
    const termin = { tur: 'tedarik termini', adet: 1, ornekler: [], okumaIslemleri: [satinAlmaIslemi] as [Islem] };
    okuyucular({ 'Satın alma': async () => ({ kullanim: [termin], kapsananIzler: ['Tedarik termini'] }) });
    const kapsadi = await ret(onayci, k.kimlik);
    assert.deepEqual(kapsadi.ayrinti, { kullanim: [{ tur: 'tedarik termini', adet: 1, yetkisiz: false, ornekler: [] }], diger: null });
    okuyucular({ 'Satın alma': async () => ({ kullanim: [termin], kapsananIzler: [] }) });
    const kapsamadi = await ret(onayci, k.kimlik);
    assert.deepEqual(kapsamadi.ayrinti.diger, { adet: 1, moduller: ['Satın alma'] });
  });

  test('kablolamadaki gerçek okuyucular: her anahtar bir kart izi modülü; türler adlanır, izleri "diğer"de ikinci kez sayılmaz', async () => {
    const izModulleri = Object.keys(KART_IZI_KAYNAKLARI);
    for (const m of Object.keys(KART_KULLANIMI_OKUYUCULARI)) assert.ok(izModulleri.includes(m), `${m} kart izlerinde yok`);
    assert.deepEqual(Object.keys(KART_KULLANIMI_OKUYUCULARI).sort(), ['Plan', 'Reçete-rota', 'Rota', 'Satın alma', 'Satış siparişleri', 'Stok', 'Üretim emirleri']);
    const b = malzemelerBaglari().find((x) => x.ad.startsWith('kart kullanımı'));
    assert.equal(b?.eksik, false);
    b?.kur();
    const k = await kartAc(onayci);
    const urun = await kartAc(onayci);
    await vt().sorgu(`INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no)
                      SELECT 'ORN-UE-KK-1', 'ORN-P', 'ORN parça', 1, acan_kisi_id, no FROM malzeme_katalog_karti WHERE kimlik = $1`, [k.kimlik]);
    await vt().sorgu(`INSERT INTO rota_tanimi (malzeme_id, ad, acan_kisi_id) SELECT no, 'ORN-Rota', acan_kisi_id FROM malzeme_katalog_karti WHERE kimlik = $1`, [k.kimlik]);
    await vt().sorgu('INSERT INTO recete_rota_adim_bagi (malzeme_id, op_no, cikti_malzeme_id, guncelleyen_kisi_id) SELECT $1, 10, no, acan_kisi_id FROM malzeme_katalog_karti WHERE kimlik = $2', [urun.no, k.kimlik]);
    const firma = (await vt().tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) SELECT 'ORN Firma', 'musteri', acan_kisi_id FROM malzeme_katalog_karti WHERE kimlik = $1 RETURNING id", [k.kimlik]))!.id;
    await vt().sorgu(`WITH s AS (INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
                        SELECT 'SS-2026-991', 'taslak', $2, current_date, current_date + 30, 20, acan_kisi_id FROM malzeme_katalog_karti WHERE kimlik = $1 RETURNING id)
                      INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar) SELECT s.id, 1, $3, 1 FROM s`, [k.kimlik, firma, k.no]);
    await vt().sorgu(`WITH t AS (INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum)
                        SELECT gen_random_uuid(), 2026, 991, 'ORN talep', acan_kisi_id, acan_kisi_id, 'taslak' FROM malzeme_katalog_karti WHERE kimlik = $1 RETURNING id)
                      INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, uygulanan_malzeme_no) SELECT t.id, gen_random_uuid(), 1, 'ORN kalem', 1, $2 FROM t`, [k.kimlik, k.no]);
    const { ayrinti } = await ret(onayci, k.kimlik);
    assert.deepEqual(ayrinti.kullanim.map(({ tur, adet, yetkisiz }) => ({ tur, adet, yetkisiz })).sort((a, b2) => a.tur.localeCompare(b2.tur)), [
      { tur: 'rota', adet: 1, yetkisiz: false }, { tur: 'ürün reçetesi', adet: 1, yetkisiz: false }, { tur: 'üretim emri', adet: 1, yetkisiz: false },
      { tur: 'satış siparişi', adet: 1, yetkisiz: false }, { tur: 'satın alma talebi', adet: 1, yetkisiz: false },
    ].sort((a, b2) => a.tur.localeCompare(b2.tur)));
    assert.equal(ayrinti.kullanim.find((x) => x.tur === 'üretim emri')?.ornekler[0]?.etiket, 'ORN-UE-KK-1');
    assert.equal(ayrinti.diger, null);
  });

  test('hiçbir sayımda olmayan yabancı anahtar yine reddedilir, "diğer kayıtlar" der', async () => {
    okuyucular({});
    // Eşdeğer bağı malzemelerin kendi tablosudur; hiçbir modülün kart izi onu saymaz.
    const ana = await kartAc(onayci);
    await vt().sorgu('INSERT INTO malzeme_esdeger_bagi (kart_no, grup, ekleyen_kisi_id) SELECT no, no, acan_kisi_id FROM malzeme_katalog_karti WHERE kimlik = $1', [ana.kimlik]);
    const { mesaj, ayrinti } = await ret(onayci, ana.kimlik);
    assert.deepEqual(ayrinti, { kullanim: [], diger: { adet: null, moduller: [] } });
    assert.match(mesaj, /Kullanıldığı yerler: diğer kayıtlar\. Silinemez, pasife alın\.$/);
  });

  test('aparat kapasitesi de aynı biçimle söylenir', async () => {
    okuyucular({});
    const k = await kartAc(onayci);
    await vt().sorgu('INSERT INTO istasyonlar_aparat_kapasitesi (aparat_karti_id, adet, degistiren_kisi_id) SELECT no, 1, acan_kisi_id FROM malzeme_katalog_karti WHERE kimlik = $1', [k.kimlik]);
    const { ayrinti } = await ret(onayci, k.kimlik);
    assert.deepEqual(ayrinti.kullanim, [{ tur: 'aparat kapasitesi', adet: 1, yetkisiz: false, ornekler: [] }]);
  });
});
