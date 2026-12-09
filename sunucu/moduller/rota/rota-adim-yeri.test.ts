import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { kisitIhlali } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimGirdisi, KomutCevabi, RevizyonAyrintisi, SeceneklerCevabi } from '#paylasilan/sozlesme/rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adimliEmirAyrintisi } from '../uretim-emirleri/disari.ts';
import { isEmriYerleri } from './disari.ts';

const PAROLA = 'dogru-parola-1';

// 4248 R: rota adımının varsayılan giriş ve çıkış yeri; kayıt, doğrulama, emre kopya (Risk j-m).
describe('rota adım yeri (4248 R, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  const c: Record<'yonetici' | 'kartOnaycisi' | 'planlama' | 'mudur' | 'kalite' | 'operator', string> = { yonetici: '', kartOnaycisi: '', planlama: '', mudur: '', kalite: '', operator: '' };
  let tipler: SeceneklerCevabi['operasyonTipleri'] = [];
  let makine = 0;
  let hammadde = 0;
  let sayac = 0;
  let araAlan = 0;
  let zemin = 0;
  let kabul = 0;
  let pasif = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200, cevap.body);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
    });

  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const cevap = await istek(cerez, yontem, url, payload);
    assert.equal(cevap.statusCode, 200, `${yontem} ${url}: ${cevap.body}`);
    return cevap.json();
  }


  const kartZorunlulari = (tur: string, sira: number): Record<string, unknown> => ({
    hammadde: { grade: 'S235', form: 'cubuk', dims: { d: 20, l: 2000 + sira } },
    mamul: { g: { ad: `Deneme mamul ${sira}` } },
  } as Record<string, Record<string, unknown>>)[tur] ?? {};
  async function kartAc(tur: 'mamul' | 'hammadde'): Promise<number> {
    const kimlik = `yr${++sayac}`;
    const kod = `${tur === 'mamul' ? 'MM' : 'HM'}-YER-00001`;
    const govde = (d: string, surum: number | null) => ({
      kayit: { id: kimlik, tur, fam: 'metal', com: { kod, ad: `Deneme ${tur} ${sayac}`, birim: 'adet' }, onay: { durum: d }, ...kartZorunlulari(tur, sayac) },
      ozet: { stok_kodu: kod, tur, onay_durumu: d, benzersiz_anahtar: `${tur}|${kimlik}`, mukerrer_gerekcesi: null },
      surum,
    });
    const r = await tamam<{ surum: number }>(c.yonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('taslak', null));
    const g = await tamam<{ surum: number }>(c.yonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('onayda', r.surum));
    await tamam(c.kartOnaycisi, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('aktif', g.surum));
    return (await vt().tx((db) => db.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik])))!.no;
  }

  const tip = (kod: string): number => {
    const t = tipler.find((x) => x.kod === kod);
    if (!t) throw new Error(`Operasyon tipi yok: ${kod}`);
    return t.id;
  };
  const icAdim = (p: Partial<AdimGirdisi> = {}): AdimGirdisi => ({
    opNo: null, operasyonTipiId: tip('TRN'), ad: 'Tornalama', kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }], yanUrunler: [], ...p,
  });
  // Taslak: OP 10 ve OP 20 iç adım.
  async function taslak(adimlar: AdimGirdisi[] = [icAdim(), icAdim({ ad: 'Frezeleme', bilesenler: [] })]): Promise<{ id: number; surum: number; urun: number }> {
    const urun = await kartAc('mamul');
    const { id } = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum: 1, aciklama: null, adimlar });
    return { id, surum: k.surum, urun };
  }
  async function yururlugeAl(id: number, surum: number): Promise<void> {
    const g = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum });
    await tamam(c.mudur, 'POST', `/rota/revizyonlar/${id}/onayla`, { surum: g.surum, yururlugeAl: true });
  }
  const emirAc = async (revizyonId: number) =>
    tamam<{ uretimEmriId: number; isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${revizyonId}/emre-kopyala`, { projeId, adet: 4, teslim: null });

  const oku = (id: number) => tamam<RevizyonAyrintisi>(c.mudur, 'GET', `/rota/revizyonlar/${id}`);

  before(async () => {
    ortam = await testVeritabaniKur('rota_adim_yeri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('YER.DENEME', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    c.yonetici = await girisCerezi('yonetici');
    await ortam.vt.tx((db) => db.sorgu(
      `INSERT INTO rol_islemi (rol_id, islem)
       SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem FROM (VALUES
         ('planlama_proje', 'rota.yaz'), ('planlama_proje', 'rota.revizyon-yaz'), ('planlama_proje', 'rota.onaya-gonder'),
         ('planlama_proje', 'rota.sablon-yaz'), ('planlama_proje', 'rota.taslak-ac'), ('planlama_proje', 'rota.sure-kabul'), ('planlama_proje', 'rota.emre-kopyala'), ('mudur', 'rota.onayla')) AS m (kod, islem)
       ON CONFLICT DO NOTHING`,
    ));
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Kart Onaycısı', kullaniciAdi: 'kartonay', parola: PAROLA }));
    c.kartOnaycisi = await girisCerezi('kartonay');
    const roller = ((await istek(c.yonetici, 'GET', '/roller')).json() as { roller: { id: number; ad: string }[] }).roller;
    for (const [ad, rolAdi] of [['planlama', 'Planlama ve Proje'], ['mudur', 'Müdür'], ['kalite', 'Kalite'], ['operator', 'Operatör']] as const) {
      const rolId = roller.find((x) => x.ad === rolAdi)!.id;
      await vt().tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        const kisi = await rolAta(db, yoneticiId, id, rolId);
        for (const rol of kisi.roller) if (rol.id !== rolId) await rolAl(db, yoneticiId, id, rol.id);
      });
      c[ad] = await girisCerezi(ad);
    }
    tipler = (await tamam<SeceneklerCevabi>(c.mudur, 'GET', '/rota/secenekler')).operasyonTipleri;
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'YR-IM', ad: 'Deneme merkez', aciklama: null });
    const istasyon = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'YR-A', ad: 'Deneme A', isMerkeziId: merkez.id })).id;
    makine = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'YR-MA', ad: 'Deneme makine', istasyonId: istasyon })).id;
    hammadde = await kartAc('hammadde');
    const konum = async (kod: string, tur: string, aktif = true) => (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, aktif) SELECT id, $1, $2, $3 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [kod, tur, aktif]))!.id;
    araAlan = await konum('YR-ARA1', 'ara_alan');
    zemin = await konum('YR-ZEMIN1', 'depo_zemini');
    kabul = await konum('YR-KABUL1', 'kabul');
    pasif = await konum('YR-PASIF1', 'ara_alan', false);
  });

  after(async () => { await ortam?.kaldir(); });

  const kaydet = (id: number, surum: number, adimlar: AdimGirdisi[]) =>
    istek(c.planlama, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum, aciklama: null, adimlar });
  const yerler = (r: RevizyonAyrintisi) => r.adimlar.map((a) => [a.opNo, a.girisKonumId ?? null, a.cikisKonumId ?? null]);
  const frezeleme = (p: Partial<AdimGirdisi> = {}) => icAdim({ opNo: 20, ad: 'Frezeleme', bilesenler: [], ...p });

  test('yer yazılır ve okunur; alanı göndermeyen kaydet korur, null kaldırır', async () => {
    const { id, surum } = await taslak();
    const y = await kaydet(id, surum, [icAdim({ opNo: 10, girisKonumId: araAlan, cikisKonumId: zemin }), frezeleme({ girisKonumId: zemin })]);
    assert.equal(y.statusCode, 200, y.body);
    assert.deepEqual(yerler(await oku(id)), [[10, araAlan, zemin], [20, zemin, null]]);
    const k = await kaydet(id, y.json<KomutCevabi>().surum, [icAdim({ opNo: 10 }), frezeleme()]);
    assert.equal(k.statusCode, 200, k.body);
    assert.deepEqual(yerler(await oku(id)), [[10, araAlan, zemin], [20, zemin, null]], 'alanı bilmeyen ekran yeri silmez');
    const n = await kaydet(id, k.json<KomutCevabi>().surum, [icAdim({ opNo: 10, girisKonumId: null }), frezeleme({ girisKonumId: null })]);
    assert.equal(n.statusCode, 200, n.body);
    assert.deepEqual(yerler(await oku(id)), [[10, null, zemin], [20, null, null]]);
  });

  test('yeni seçimde akışın kendi yeri, pasif ve olmayan yer 400 (alanıyla); var olan seçim pasifleşse de taslakta kalır', async () => {
    const { id, surum } = await taslak();
    const alan = async (adimlar: AdimGirdisi[]) => {
      const r = await kaydet(id, surum, adimlar);
      assert.equal(r.statusCode, 400, r.body);
      return r.json<{ alan?: string; mesaj: string }>();
    };
    const kabulRed = await alan([icAdim({ opNo: 10, girisKonumId: kabul }), frezeleme()]);
    assert.match(kabulRed.mesaj, /istasyon, ara alan, raf gözü ya da depo zemini/);
    assert.equal(kabulRed.alan, 'adimlar.0.girisKonumId');
    const pasifRed = await alan([icAdim({ opNo: 10 }), frezeleme({ cikisKonumId: pasif })]);
    assert.match(pasifRed.mesaj, /kullanımda değil/);
    assert.equal(pasifRed.alan, 'adimlar.1.cikisKonumId');
    assert.equal((await alan([icAdim({ opNo: 10, cikisKonumId: 2147483000 }), frezeleme()])).alan, 'adimlar.0.cikisKonumId');
    assert.deepEqual(yerler(await oku(id)), [[10, null, null], [20, null, null]], 'hiçbiri yazılmadı');
    const ara2 = (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'YR-ARA2', 'ara_alan' FROM stok_depo WHERE kod = 'ANA' RETURNING id"))!.id;
    const y = await kaydet(id, surum, [icAdim({ opNo: 10, girisKonumId: ara2 }), frezeleme()]);
    assert.equal(y.statusCode, 200, y.body);
    await ortam!.sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [ara2]);
    const k = await kaydet(id, y.json<KomutCevabi>().surum, [icAdim({ opNo: 10, girisKonumId: ara2, ad: 'Tornalama 2' }), frezeleme()]);
    assert.equal(k.statusCode, 200, k.body);
  });

  test('emir açılınca yer iş emrine kopyalanır; iki yer de boşsa satır yok; bölünen kol kopyalar; kopya değişmez, yer silinemez', async () => {
    const { id } = await taslak();
    const r0 = await oku(id);
    const y = await kaydet(id, r0.revizyon.surum, [icAdim({ opNo: 10, girisKonumId: araAlan }), frezeleme()]);
    assert.equal(y.statusCode, 200, y.body);
    await yururlugeAl(id, y.json<KomutCevabi>().surum);
    const { uretimEmriId } = await emirAc(id);
    const emir = await vt().tx((db) => adimliEmirAyrintisi(db, uretimEmriId));
    const op = (e: typeof emir, n: number) => e.isEmirleri.find((i) => i.opNo === n)!.id;
    const kopya = await vt().tx((db) => isEmriYerleri(db, [op(emir, 10), op(emir, 20)]));
    assert.deepEqual(kopya, [{ isEmriId: op(emir, 10), girisKonumId: araAlan, cikisKonumId: null }], 'OP 20 boş: satır yok (Risk m)');
    // 4282: emir (4 adet) partilere dağıtılır; parti adımlarıyla birlikte kopyaları da taşır.
    const bol = await tamam<{ altEmirIdleri: number[] }>(c.planlama, 'POST', `/adimli-emirler/${uretimEmriId}/partilere-dagit`, { partiler: [{ adet: 1 }, { adet: 3 }], surum: emir.surum });
    const kol = await vt().tx((db) => adimliEmirAyrintisi(db, bol.altEmirIdleri[0]!));
    assert.deepEqual((await vt().tx((db) => isEmriYerleri(db, [op(kol, 10)]))).map((x) => x.girisKonumId), [araAlan], 'kol kopyalar (Risk k)');
    await assert.rejects(ortam!.sahip.sorgu('UPDATE rota_is_emri_yeri SET cikis_konum_id = $1', [zemin]), /yalnız ekleme/);
    await assert.rejects(ortam!.sahip.sorgu('DELETE FROM stok_konum WHERE id = $1', [araAlan]), /rota_adimi_giris_konum_bagi|rota_is_emri_yeri_giris_bagi/);
    // RESTRICT anahtarları (kisit-restrict listesi): sınır katmanında 409 BAGIMLI_KAYIT olur, 500 değil.
    const ihlal = kisitIhlali(await ortam!.sahip.sorgu('DELETE FROM stok_konum WHERE id = $1', [araAlan]).catch((h: unknown) => h));
    assert.deepEqual([ihlal?.hata.kod, ihlal?.hata.durum], ['BAGIMLI_KAYIT', 409]);
    await assert.rejects(ortam!.sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id) VALUES ($1)', [op(emir, 20)]), /rota_is_emri_yeri_dolu/);
    // Yalnız iş emri kopyasının tuttuğu yer de silinmez (rotada yoksa bile).
    const yalnizKopya = (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'YR-ARA3', 'ara_alan' FROM stok_depo WHERE kod = 'ANA' RETURNING id"))!.id;
    await ortam!.sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, cikis_konum_id) VALUES ($1, $2)', [op(kol, 20), yalnizKopya]);
    const kopyaIhlali = kisitIhlali(await vt().tx((db) => db.sorgu('DELETE FROM stok_konum WHERE id = $1', [yalnizKopya])).catch((h: unknown) => h));
    assert.deepEqual([kopyaIhlali?.hata.kod, kopyaIhlali?.iz.kisit], ['BAGIMLI_KAYIT', 'rota_is_emri_yeri_cikis_bagi'], 'iş emri kopyası da yeri tutar');
  });

  test('Test 1: yeni eklenen adımda (opNo yok) da kabul, pasif ve olmayan yer 400 (alanıyla); uygun yer yazılır', async () => {
    const { id, surum } = await taslak();
    const yeni = (p: Partial<AdimGirdisi>) => icAdim({ ad: 'Taşlama', bilesenler: [], ...p });
    for (const [p, alan] of [[{ girisKonumId: kabul }, 'adimlar.2.girisKonumId'], [{ cikisKonumId: pasif }, 'adimlar.2.cikisKonumId'],
      [{ girisKonumId: 2147483000 }, 'adimlar.2.girisKonumId']] as const) {
      const r = await kaydet(id, surum, [icAdim({ opNo: 10 }), frezeleme(), yeni(p)]);
      assert.equal(r.statusCode, 400, r.body);
      assert.equal(r.json<{ alan?: string }>().alan, alan);
    }
    const y = await kaydet(id, surum, [icAdim({ opNo: 10 }), frezeleme(), yeni({ cikisKonumId: zemin })]);
    assert.equal(y.statusCode, 200, y.body);
    assert.deepEqual(yerler(await oku(id)).at(-1)?.slice(1), [null, zemin]);
  });

  test('Test 2: revizyondan yeni taslak ve revizyon kopyası yeri taşır', async () => {
    const { id, urun } = await taslak();
    const r0 = await oku(id);
    const y = await kaydet(id, r0.revizyon.surum, [icAdim({ opNo: 10, girisKonumId: araAlan, cikisKonumId: zemin }), frezeleme({ girisKonumId: zemin })]);
    assert.equal(y.statusCode, 200, y.body);
    await yururlugeAl(id, y.json<KomutCevabi>().surum);
    const yeniTaslak = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: id } });
    assert.deepEqual(yerler(await oku(yeniTaslak.id)), [[10, araAlan, zemin], [20, zemin, null]], 'yeni taslak');
    const iptal = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${yeniTaslak.id}/iptal`, { surum: (await oku(yeniTaslak.id)).revizyon.surum });
    assert.ok(iptal);
    const kopya = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${id}/kopyala`, { hedefUrunId: urun });
    assert.deepEqual(yerler(await oku(kopya.id)), [[10, araAlan, zemin], [20, zemin, null]], 'kopyala');
  });

  test('yeri olmayan rota eskisi gibi: emir açılır, kopya yok (geri uyum)', async () => {
    const { id, surum } = await taslak();
    await yururlugeAl(id, surum);
    const { uretimEmriId } = await emirAc(id);
    const emir = await vt().tx((db) => adimliEmirAyrintisi(db, uretimEmriId));
    assert.deepEqual(await vt().tx((db) => isEmriYerleri(db, emir.isEmirleri.map((i) => i.id))), []);
  });

  test('rota yeniden uygulanınca bekleyen iş emrinin yeri yeni revizyondan', async () => {
    const { id, surum, urun } = await taslak([icAdim({ girisKonumId: araAlan }), icAdim({ ad: 'Frezeleme', bilesenler: [] })]);
    await yururlugeAl(id, surum);
    const { uretimEmriId } = await emirAc(id);
    const b = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: id } });
    const y = await kaydet(b.id, (await oku(b.id)).revizyon.surum, [icAdim({ opNo: 10, girisKonumId: null, cikisKonumId: zemin }), frezeleme()]);
    assert.equal(y.statusCode, 200, y.body);
    await yururlugeAl(b.id, y.json<KomutCevabi>().surum);
    await tamam(c.planlama, 'POST', `/rota/emirler/${uretimEmriId}/yururlukteki-rotayi-uygula`, {});
    const sonra = await vt().tx((db) => adimliEmirAyrintisi(db, uretimEmriId));
    const op10 = sonra.isEmirleri.find((i) => i.opNo === 10)!.id;
    assert.deepEqual(await vt().tx((db) => isEmriYerleri(db, [op10])), [{ isEmriId: op10, girisKonumId: null, cikisKonumId: zemin }]);
  });

  test('yetkisiz: operatör ve kalite rotayı kaydedemez (yer de yazılmaz)', async () => {
    const { id, surum } = await taslak();
    for (const cerez of [c.operator, c.kalite]) {
      const r = await istek(cerez, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum, aciklama: null, adimlar: [icAdim({ opNo: 10, girisKonumId: araAlan }), frezeleme()] });
      assert.equal(r.statusCode, 403, r.body);
    }
    assert.deepEqual(yerler(await oku(id)), [[10, null, null], [20, null, null]]);
  });
});
