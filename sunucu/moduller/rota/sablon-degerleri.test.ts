import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KomutCevabi, RevizyonAyrintisi, Sablon, SablonAdimDegeri, SablonCevabi, SablonlarCevabi, SeceneklerCevabi } from '#paylasilan/sozlesme/rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { SABLON_ESKI_SAYFA } from './kurallar.ts';

// 5089: şablon adımının kendi istasyonu, süresi ve bağımlılığı. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const BOS: SablonAdimDegeri = {
  istasyonId: null, makineId: null, fason: false, fasonFirmaId: null, terminGun: null, hazirlikDk: null, ayarDk: null, islemSuresiDk: null,
  degisimSuresiDk: null, beklemeDk: null, bagimlilik: null, devirAdedi: null, firePayiYuzde: null, cevrimdeParca: null,
};
type Adim = { operasyonTipiId: number; ad: string; oncekiSira?: number | null; deger?: SablonAdimDegeri | null };

describe('rota şablonunun adım değerleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let kartci = '';
  let trn = 0;
  let bm = 0;
  let istA = 0;
  let istB = 0;
  let makB = 0;
  let firma = { id: 0, surum: 0 };
  let kisi = 0;
  let sayac = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };

  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown) => app.inject({
    method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
  });
  const tamam = async <T>(yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> => {
    const r = await istek(yonetici, yontem, url, payload);
    assert.equal(r.statusCode, 200, `${yontem} ${url}: ${r.body}`);
    return r.json();
  };
  const giris = async (kullaniciAdi: string) => String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } })).headers['set-cookie']).split(';')[0] ?? '';
  const ekle = async (adimlar: Adim[]): Promise<Sablon> => (await tamam<SablonCevabi>('POST', '/rota/sablonlar/ekle', { ad: `ORN şablon ${String(++sayac)}`, adimlar })).sablon;
  const kaydetHam = (s: Sablon, adimlar: Adim[]) => istek(yonetici, 'POST', `/rota/sablonlar/${String(s.id)}/kaydet`, { ad: s.ad, surum: s.surum, adimlar });
  const kaydet = async (s: Sablon, adimlar: Adim[]): Promise<Sablon> => { const r = await kaydetHam(s, adimlar); assert.equal(r.statusCode, 200, r.body); return r.json<SablonCevabi>().sablon; };
  const mamulAc = async (): Promise<number> => {
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-SD-', 0) ON CONFLICT DO NOTHING");
    const n = ++sayac;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORN-SD-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`sd-${String(n)}`, n, JSON.stringify({ id: `sd-${String(n)}`, com: { ad: 'Deneme mamul', birim: 'adet' } }), kisi]))!.no;
  };
  const rotaAc = async (sablonId: number): Promise<RevizyonAyrintisi> => {
    const r = await istek(yonetici, 'POST', `/rota/urunler/${String(await mamulAc())}/taslak-ac`, { kaynak: { tur: 'sablon', sablonId } });
    assert.equal(r.statusCode, 200, r.body);
    return tamam<RevizyonAyrintisi>('GET', `/rota/revizyonlar/${String(r.json<KomutCevabi>().id)}`);
  };
  const ozet = (a: RevizyonAyrintisi['adimlar'][number] | undefined) => a && ({
    kaynak: a.kaynak === null ? null : `${a.kaynak.tur}:${String(a.kaynak.id)}`, termin: a.terminGun, hazirlik: a.hazirlikDk === null ? null : Number(a.hazirlikDk), ayar: a.ayar,
    ayarDk: a.ayarDk === null ? null : Number(a.ayarDk), toplam: a.ayarSuresiDk === null ? null : Number(a.ayarSuresiDk), islem: a.islemSuresiDk === null ? null : Number(a.islemSuresiDk),
    degisim: a.degisimSuresiDk === null ? null : Number(a.degisimSuresiDk), bag: a.bagimlilik, devir: a.devirAdedi, fire: Number(a.firePayiYuzde), parca: a.cevrimdeParca,
    bekleme: a.beklemeDk === null ? null : Number(a.beklemeDk),
  });
  const katalog = (id: number, ayar: number | null, birim: number | null, ist: number | null) =>
    o().sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET varsayilan_ayar_dk = $2, varsayilan_birim_dk = $3, varsayilan_istasyon_id = $4 WHERE id = $1', [id, ayar, birim, ist]);

  before(async () => {
    ortam = await testVeritabaniKur('rotasablondegerleri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = await giris('yonetici');
    // Yeni kart sihirbazını kullanan, rota okuma yetkisi olmayan kişi.
    const kartciId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Kartçı', kullaniciAdi: 'kartci', parola: PAROLA }));
    const rol = (await ortam.sahip.tek<{ id: number }>("INSERT INTO rol (ad, kod) VALUES ('ORN Kartçı', 'orn_kartci') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'malzemeler.yaz')", [rol]);
    await ortam.sahip.sorgu('UPDATE kisi_rolu SET rol_id = $2 WHERE kisi_id = $1', [kartciId, rol]);
    kartci = await giris('kartci');
    const tipler = (await tamam<SeceneklerCevabi>('GET', '/rota/secenekler')).operasyonTipleri;
    [trn, bm] = ['TRN', 'BM'].map((k) => tipler.find((t) => t.kod === k)!.id) as [number, number];
    const merkez = (await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: 'ORN-IM', ad: 'Deneme merkez', aciklama: null })).id;
    istA = (await tamam<{ id: number }>('POST', '/istasyonlar', { kod: 'ORN-A', ad: 'Deneme A', isMerkeziId: merkez })).id;
    istB = (await tamam<{ id: number }>('POST', '/istasyonlar', { kod: 'ORN-B', ad: 'Deneme B', isMerkeziId: merkez })).id;
    makB = (await tamam<{ id: number }>('POST', '/makineler', { kod: 'ORN-MB', ad: 'Deneme makine', istasyonId: istB })).id;
    firma = (await tamam<{ firma: { id: number; surum: number } }>('POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN fasoncu', tur: 'tedarikci', fason: true })).firma;
    await katalog(trn, 35, 4.5, istA);
    await katalog(bm, null, null, null);
  });
  after(async () => { await ortam?.kaldir(); });

  const dolu = (): SablonAdimDegeri => ({
    ...BOS, istasyonId: istB, hazirlikDk: 10, ayarDk: 20, islemSuresiDk: 1.25, degisimSuresiDk: 0.5, beklemeDk: 30, bagimlilik: 'akisli', devirAdedi: 5, firePayiYuzde: 2.5, cevrimdeParca: 4,
  });

  test('yazılan değerler aynen okunur; değersiz adım boş kalır, yalnız makine saklanır', async () => {
    const s = await ekle([{ operasyonTipiId: trn, ad: 'Düz' }, { operasyonTipiId: trn, ad: 'Dolu', deger: dolu() }, { operasyonTipiId: trn, ad: 'Makineli', deger: { ...BOS, istasyonId: istB, makineId: makB } },
      { operasyonTipiId: trn, ad: 'Boş değer', deger: BOS }, { operasyonTipiId: trn, ad: 'Fason', deger: { ...BOS, fason: true, fasonFirmaId: firma.id, terminGun: 7 } }]);
    assert.deepEqual(s.adimlar.map((a) => a.deger), [null, dolu(), { ...BOS, makineId: makB }, null, { ...BOS, fason: true, fasonFirmaId: firma.id, terminGun: 7 }]);
  });

  test('değerler adımla birlikte taşınır: yer değişince, araya adım girince, değer gönderilmeyince kalır; null siler', async () => {
    const b = { ...BOS, islemSuresiDk: 9 };
    let s = await ekle([{ operasyonTipiId: trn, ad: 'Bir', deger: dolu() }, { operasyonTipiId: trn, ad: 'İki', deger: b }]);
    s = await kaydet(s, [{ operasyonTipiId: trn, ad: 'İki', oncekiSira: 2 }, { operasyonTipiId: bm, ad: 'Yeni', oncekiSira: null }, { operasyonTipiId: trn, ad: 'Bir', oncekiSira: 1 }]);
    assert.deepEqual(s.adimlar.map((a) => [a.ad, a.deger]), [['İki', b], ['Yeni', null], ['Bir', dolu()]]);
    s = await kaydet(s, [{ operasyonTipiId: trn, ad: 'İki', oncekiSira: 1, deger: null }, { operasyonTipiId: trn, ad: 'Bir', oncekiSira: 3 }]);
    assert.deepEqual(s.adimlar.map((a) => a.deger), [null, dolu()]);
    // Aynı adım iki kez, olmayan adım ve başka operasyonun değeri eşleşmez.
    for (const adimlar of [
      [{ operasyonTipiId: trn, ad: 'x', oncekiSira: 2 }, { operasyonTipiId: trn, ad: 'y', oncekiSira: 2 }],
      [{ operasyonTipiId: trn, ad: 'x', oncekiSira: 9 }], [{ operasyonTipiId: bm, ad: 'x', oncekiSira: 2 }],
    ]) assert.equal((await kaydetHam(s, adimlar)).statusCode, 400);
  });

  test('sırayı bilmeyen eski sayfa değerli şablonu ezemez; değersiz şablonu bugünkü gibi kaydeder', async () => {
    const degerli = await ekle([{ operasyonTipiId: trn, ad: 'Bir', deger: dolu() }]);
    const r = await kaydetHam(degerli, [{ operasyonTipiId: trn, ad: 'Bir' }]);
    assert.equal(r.statusCode, 409);
    assert.ok(r.body.includes(SABLON_ESKI_SAYFA));
    assert.deepEqual((await tamam<SablonlarCevabi>('GET', '/rota/sablonlar')).sablonlar.find((x) => x.id === degerli.id)?.adimlar[0]?.deger, dolu());
    const duz = await ekle([{ operasyonTipiId: trn, ad: 'Bir' }]);
    assert.equal((await kaydet(duz, [{ operasyonTipiId: bm, ad: 'Başka' }])).adimlar[0]?.ad, 'Başka');
  });

  test('tutarsız değer ve kullanımda olmayan kaynak reddedilir; kayıtlı kaynak kapansa da şablon kaydedilir', async () => {
    const red = async (deger: SablonAdimDegeri, kalip: RegExp) => {
      const r = await istek(yonetici, 'POST', '/rota/sablonlar/ekle', { ad: `ORN red ${String(++sayac)}`, adimlar: [{ operasyonTipiId: trn, ad: 'x', deger }] });
      assert.equal(r.statusCode, 400, r.body);
      assert.match(r.body, kalip);
    };
    await red({ ...BOS, fason: true, islemSuresiDk: 3 }, /Fason adımda/);
    await red({ ...BOS, terminGun: 3 }, /yalnız fason/);
    await red({ ...BOS, degisimSuresiDk: 1 }, /işlem süresi de/);
    await red({ ...BOS, devirAdedi: 3 }, /Devir adedi/);
    await red({ ...BOS, bagimlilik: 'akisli' }, /Devir adedi/);
    await red({ ...BOS, islemSuresiDk: 0 }, /sıfırdan büyük/);
    await red({ ...BOS, hazirlikDk: -1 }, /eksi olamaz/);
    await red({ ...BOS, istasyonId: istA, makineId: makB }, /bu istasyonda değil/);
    await red({ ...BOS, istasyonId: 999_999 }, /bulunamadı ya da kullanımda değil/);
    const fasonsuz = (await tamam<{ firma: { id: number } }>('POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN tedarikçi', tur: 'tedarikci', fason: false })).firma.id;
    await red({ ...BOS, fason: true, fasonFirmaId: fasonsuz }, /fason işaretli değil/);
    const uzun = await istek(yonetici, 'POST', '/rota/sablonlar/ekle', { ad: 'ORN uzun', adimlar: [{ operasyonTipiId: trn, ad: 'x'.repeat(81) }] });
    assert.match(uzun.body, /en çok 80 karakter/);
    assert.equal((await ekle([{ operasyonTipiId: trn, ad: 'x'.repeat(80) }])).adimlar[0]?.ad.length, 80);
  });

  test('şablondan açılan taslak şablonun değerlerini taşır; boş alan katalogdan gelir, ilk adım önceki adım beklemez', async () => {
    const s = await ekle([
      { operasyonTipiId: trn, ad: 'İlk', deger: dolu() }, { operasyonTipiId: trn, ad: 'Dolu', deger: dolu() }, { operasyonTipiId: trn, ad: 'Yalnız ayar', deger: { ...BOS, ayarDk: 15 } },
      { operasyonTipiId: trn, ad: 'Makineli', deger: { ...BOS, makineId: makB, bagimlilik: 'bagimsiz' } }, { operasyonTipiId: trn, ad: 'Düz' },
      { operasyonTipiId: trn, ad: 'Fason', deger: { ...BOS, fason: true, fasonFirmaId: firma.id, terminGun: 7 } }, { operasyonTipiId: trn, ad: 'Firmasız', deger: { ...BOS, fason: true } },
    ]);
    const r = await rotaAc(s.id);
    const kat = { kaynak: `istasyon:${String(istA)}`, termin: null, hazirlik: 0, ayar: true, ayarDk: 35, toplam: 35, islem: 4.5, degisim: null, bag: 'bekleyen', devir: null, fire: 0, parca: 1, bekleme: null };
    const d = { ...kat, kaynak: `istasyon:${String(istB)}`, hazirlik: 10, ayarDk: 20, toplam: 30, islem: 1.25, degisim: 0.5, bag: 'akisli', devir: 5, fire: 2.5, parca: 4, bekleme: 30 };
    const fason = { ...kat, kaynak: `fason:${String(firma.id)}`, termin: 7, hazirlik: null, ayar: false, ayarDk: null, toplam: null, islem: null };
    assert.deepEqual(r.adimlar.map(ozet), [
      { ...d, bag: 'bekleyen', devir: null }, d, { ...kat, hazirlik: null, ayarDk: 15, toplam: 15 }, { ...kat, kaynak: `makine:${String(makB)}`, bag: 'bagimsiz' }, kat, fason, { ...fason, kaynak: 'fason:null', termin: null },
    ]);
    // Çevrim işlem ve değişimin toplamıdır: onaya gönderme "işlem süresi girilmeli" demez.
    assert.deepEqual([1, 4, 5].map((i) => r.adimlar[i]?.birimSureDk ?? null), ['1.7500', '4.5000', null]);
  });

  test('kapanan istasyon ve makine boş gelir, katalogdan dolmaz; kapanan firma firmasız fason olur; kayıtlı kaynak şablonda kalır', async () => {
    const s = await ekle([{ operasyonTipiId: trn, ad: 'İst', deger: { ...BOS, istasyonId: istB } }, { operasyonTipiId: trn, ad: 'Mak', deger: { ...BOS, makineId: makB } },
      { operasyonTipiId: trn, ad: 'Fas', deger: { ...BOS, fason: true, fasonFirmaId: firma.id } }]);
    await o().sahip.sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [istB]);
    await o().sahip.sorgu('UPDATE musteri_tedarikci_firma SET fason = false WHERE id = $1', [firma.id]);
    try {
      assert.deepEqual((await rotaAc(s.id)).adimlar.map((a) => ozet(a)?.kaynak), [null, null, 'fason:null']);
      const k = await kaydet(s, s.adimlar.map((a) => ({ operasyonTipiId: trn, ad: a.ad, oncekiSira: a.sira })));
      assert.deepEqual(k.adimlar.map((a) => a.deger), s.adimlar.map((a) => a.deger));
      const y = await istek(yonetici, 'POST', '/rota/sablonlar/ekle', { ad: 'ORN kapalı', adimlar: [{ operasyonTipiId: trn, ad: 'x', deger: { ...BOS, istasyonId: istB } }] });
      assert.equal(y.statusCode, 400);
    } finally {
      await o().sahip.sorgu('UPDATE istasyon SET aktif = true WHERE id = $1', [istB]);
      await o().sahip.sorgu('UPDATE musteri_tedarikci_firma SET fason = true WHERE id = $1', [firma.id]);
    }
  });

  test('rota okuma yetkisi olmayan kartçı şablonu görür, istasyon, süre ve firma alanını görmez; yazamaz', async () => {
    const s = await ekle([{ operasyonTipiId: trn, ad: 'Dolu', deger: dolu() }]);
    const r = await istek(kartci, 'GET', '/rota/sablonlar');
    assert.equal(r.statusCode, 200, r.body);
    const adimlar = r.json<SablonlarCevabi>().sablonlar.find((x) => x.id === s.id)!.adimlar;
    assert.deepEqual(adimlar.map((a) => [a.ad, 'deger' in a]), [['Dolu', false]]);
    assert.equal((await istek(kartci, 'POST', '/rota/sablonlar/ekle', { ad: 'ORN yetkisiz', adimlar: [{ operasyonTipiId: trn, ad: 'x' }] })).statusCode, 403);
  });

  test('şablonda kullanılan makine silinmez, kullanıldığı yer adıyla söylenir', async () => {
    const mak = (await tamam<{ id: number }>('POST', '/makineler', { kod: 'ORN-SIL', ad: 'Silinecek', istasyonId: istB })).id;
    await ekle([{ operasyonTipiId: trn, ad: 'x', deger: { ...BOS, makineId: mak } }]);
    const r = await istek(yonetici, 'POST', `/makineler/${String(mak)}/sil`, {});
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.body, /Rota şablonları 1/);
  });

  test('veritabanı kısıtları tutarsız satırı reddeder, tutarlı satırı alır', async () => {
    const s = await ekle([{ operasyonTipiId: trn, ad: 'x' }]);
    const yaz = (set: string) => o().sahip.sorgu(`UPDATE rota_sablon_adimi SET ${set} WHERE sablon_id = $1`, [s.id]);
    for (const [set, kisit] of [
      ['hazirlik_dk = -1', 'hazirlik'], ['ayar_dk = -1', 'ayar_dk'], ['islem_suresi_dk = 0', 'islem_suresi'], ['bekleme_dk = 0', 'bekleme'], ['bekleme_dk = 100000', 'bekleme'],
      ['fire_payi_yuzde = 96', 'fire_payi'], ['cevrimde_parca = 1001', 'cevrimde_parca'], ['degisim_suresi_dk = 1', 'degisim_islemle'], ['devir_adedi = 3', 'devir_tutarli'],
      ["bagimlilik = 'akisli'", 'devir_tutarli'], ["bagimlilik = 'bekleyen', devir_adedi = 3", 'devir_tutarli'], ["bagimlilik = 'x'", 'bagimlilik'], ['termin_gun = 3', 'fasonda'],
      ['fason = true, termin_gun = 366', 'termin_gun'], ['fason = true, islem_suresi_dk = 1', 'fason_suresiz'], [`fason = true, istasyon_id = ${String(istA)}`, 'fason_suresiz'],
      [`istasyon_id = ${String(istB)}, makine_id = ${String(makB)}`, 'tek_kaynak'],
    ] as const) await assert.rejects(yaz(set), new RegExp(`rota_sablon_adimi_${kisit}`), set);
    await yaz("hazirlik_dk = 0, ayar_dk = 0, islem_suresi_dk = 0.0001, degisim_suresi_dk = 0, bekleme_dk = 99999, fire_payi_yuzde = 95, cevrimde_parca = 1000, bagimlilik = 'akisli', devir_adedi = 1");
    await yaz('hazirlik_dk = NULL, ayar_dk = NULL, islem_suresi_dk = NULL, degisim_suresi_dk = NULL, cevrimde_parca = NULL, bagimlilik = NULL, devir_adedi = NULL, fason = true, termin_gun = 365');
  });
});
