import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimGirdisi, KomutCevabi, SeceneklerCevabi } from '#paylasilan/sozlesme/rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { yururluktekiRotadanOnRota } from './disari.ts';
import { onRotaTersEsle, type TersAdimGirdisi } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';

// 4405 D3: benzer parçadan ön rota. Yürürlükteki rota ön rota girdisine geri çevrilir; süre alınmaz, son 5 işlem ölçümünün ortancası gösterilir.
describe('rota: yürürlükteki rotadan ön rota eşlemesi (4405; saf)', () => {
  const g = (id: number, opNo: number, kaynak: TersAdimGirdisi['kaynak'], ek: Partial<TersAdimGirdisi> = {}): TersAdimGirdisi =>
    ({ id, opNo, sira: opNo, operasyonTipiId: 1, ad: `Adım ${String(opNo)}`, operasyonId: 100 + id, kaynak, kontrolDisi: false, ...ek });
  const makineler = new Map([[11, { istasyonId: 1, aktif: true }], [12, { istasyonId: 1, aktif: false }], [21, { istasyonId: 2, aktif: true }]]);
  const aktifIstasyon = new Set([1]);

  test('makine kaynağı istasyonunu verir; istasyon adımı aday makinelerini alır, pasif makine düşer ve sayılır; pasif istasyon boş', () => {
    const t = onRotaTersEsle(
      [g(1, 10, { tur: 'makine', id: 11 }), g(2, 20, { tur: 'istasyon', id: 1 }), g(3, 30, { tur: 'makine', id: 21 })],
      new Map([[2, [11, 12]]]), makineler, aktifIstasyon, new Map(),
    );
    assert.deepEqual(t.adimlar.map((a) => [a.opNo, a.istasyonId, a.makineIdleri, a.dusenMakine]), [[10, 1, [11], 0], [20, 1, [11], 1], [30, null, [21], 0]]);
  });

  test('fason, kişi ve dış kontrol adımı (makine kaynaklı olsa da): istasyon ve makine yok; sıra rotanın sırası', () => {
    const t = onRotaTersEsle(
      [g(1, 30, { tur: 'fason', id: null }, { sira: 3 }), g(2, 10, { tur: 'kisi', id: 5 }, { sira: 1 }), g(3, 20, null, { sira: 2, kontrolDisi: true }),
        g(4, 40, { tur: 'makine', id: 11 }, { sira: 4, kontrolDisi: true })],
      new Map([[4, [11]]]), makineler, aktifIstasyon, new Map(),
    );
    assert.deepEqual(t.adimlar.map((a) => [a.opNo, a.fason, a.kisiKaynakli, a.kontrolDisi, a.istasyonId, a.makineIdleri, a.dusenMakine]),
      [[10, false, true, false, null, [], 0], [20, false, false, true, null, [], 0], [30, true, false, false, null, [], 0], [40, false, false, true, null, [], 0]]);
  });

  test('ölçüm: son 5 ölçümün ortancası (ortalama ya da tümü değil), adım toplamı; ölçüm yoksa null, sıfır değil', () => {
    const t = onRotaTersEsle([g(1, 10, { tur: 'makine', id: 11 }), g(2, 20, { tur: 'makine', id: 11 })], new Map(), makineler, aktifIstasyon,
      new Map([[101, [50, 1, 2, 3, 10, 11, 12]], [102, [4]]]));
    assert.deepEqual(t.adimlar.map((a) => [a.olcumOrtancaDk, a.olcumAdedi]), [[10, 5], [4, 1]]);
    assert.equal(t.olcumToplamDk, 14);
    const bos = onRotaTersEsle([g(1, 10, { tur: 'makine', id: 11 })], new Map(), makineler, aktifIstasyon, new Map());
    assert.deepEqual([bos.adimlar[0]?.olcumOrtancaDk, bos.olcumToplamDk], [null, null]);
  });

  test('hazırlık (4407): ayrı ölçümlerin son 5 ortancası; işlem ortancasına ve toplama karışmaz; verilmezse null', () => {
    const t = onRotaTersEsle([g(1, 10, { tur: 'makine', id: 11 }), g(2, 20, { tur: 'makine', id: 11 })], new Map(), makineler, aktifIstasyon,
      new Map([[101, [4]]]), new Map([[101, [90, 20, 30, 40, 25, 35]], [102, [15]]]));
    assert.deepEqual(t.adimlar.map((a) => [a.olcumOrtancaDk, a.olcumAdedi, a.hazirlikOrtancaDk, a.hazirlikAdedi]), [[4, 1, 30, 5], [null, 0, 15, 1]]);
    assert.equal(t.olcumToplamDk, 4);
    const eski = onRotaTersEsle([g(1, 10, { tur: 'makine', id: 11 })], new Map(), makineler, aktifIstasyon, new Map([[101, [4]]]));
    assert.deepEqual([eski.adimlar[0]?.hazirlikOrtancaDk, eski.adimlar[0]?.hazirlikAdedi], [null, 0]);
  });
});

describe('rota: yürürlükteki rotadan ön rota (4405; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  const c: Record<'yonetici' | 'kartOnaycisi' | 'planlama' | 'mudur', string> = { yonetici: '', kartOnaycisi: '', planlama: '', mudur: '' };
  let tipler: SeceneklerCevabi['operasyonTipleri'] = [];
  let talasliIstasyon = 0;
  let talasliMakine = 0;
  let hammadde = 0;
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200, cevap.body);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const cevap = await app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
    });
    assert.equal(cevap.statusCode, 200, `${yontem} ${url}: ${cevap.body}`);
    return cevap.json();
  }
  const kartZorunlulari = (tur: string, sira: number): Record<string, unknown> => ({
    hammadde: { grade: 'S235', form: 'cubuk', dims: { d: 20, l: 2000 + sira } },
    mamul: { g: { ad: `Deneme mamul ${sira}` } },
  } as Record<string, Record<string, unknown>>)[tur] ?? {};
  async function kartAc(tur: 'mamul' | 'hammadde'): Promise<number> {
    const kimlik = `ort${++sayac}`;
    const kod = `${tur === 'mamul' ? 'MM' : 'HM'}-ORT-0000${sayac}`;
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
  const adim = (p: Partial<AdimGirdisi>): AdimGirdisi => ({
    opNo: null, operasyonTipiId: tip('TRN'), ad: 'Tornalama', kaynak: { tur: 'makine', id: talasliMakine }, ayarSuresiDk: 30, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }], yanUrunler: [], ...p,
  });
  async function yururlukteRota(adimlar: AdimGirdisi[]): Promise<{ urun: number; revizyonId: number }> {
    const urun = await kartAc('mamul');
    const { id } = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum: 1, aciklama: null, adimlar });
    const g = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: k.surum });
    await tamam(c.mudur, 'POST', `/rota/revizyonlar/${id}/onayla`, { surum: g.surum, yururlugeAl: true });
    return { urun, revizyonId: id };
  }
  // Terminal ve kabul satırı iş emrine bağlıdır (rota_gerceklesen_sure_is_emri); elle satır bağsızdır.
  const olcumYaz = (urun: number, opNo: number, sureDk: number | null, kaynak = 'elle', isEmriId: number | null = null, tur = 'islem') => ortam!.sahip.sorgu(
    'INSERT INTO rota_gerceklesen_sure (malzeme_id, op_no, tur, makine_id, sure_dk, kaynak, kisi_id, is_emri_id) VALUES ($1, $2, $7, NULL, $3, $4, $5, $6)',
    [urun, opNo, sureDk, kaynak, yoneticiId, isEmriId, tur]);

  before(async () => {
    ortam = await testVeritabaniKur('on_rota_ters');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c.yonetici = await girisCerezi('yonetici');
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORT.DENEME', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await ortam.vt.tx((db) => db.sorgu(
      `INSERT INTO rol_islemi (rol_id, islem)
       SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem FROM (VALUES
         ('planlama_proje', 'rota.yaz'), ('planlama_proje', 'rota.revizyon-yaz'), ('planlama_proje', 'rota.onaya-gonder'),
         ('planlama_proje', 'rota.taslak-ac'), ('planlama_proje', 'rota.emre-kopyala'), ('mudur', 'rota.onayla')) AS m (kod, islem)
       ON CONFLICT DO NOTHING`,
    ));
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Kart Onaycısı', kullaniciAdi: 'kartonay', parola: PAROLA }));
    c.kartOnaycisi = await girisCerezi('kartonay');
    const roller = (await tamam<{ roller: { id: number; ad: string }[] }>(c.yonetici, 'GET', '/roller')).roller;
    for (const [ad, rolAdi] of [['planlama', 'Planlama ve Proje'], ['mudur', 'Müdür']] as const) {
      const rolId = roller.find((x) => x.ad === rolAdi)!.id;
      await vt().tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        const kisi = await rolAta(db, yoneticiId, id, rolId);
        for (const rol of kisi.roller) if (rol.id !== rolId) await rolAl(db, yoneticiId, id, rol.id);
      });
      c[ad] = await girisCerezi(ad);
    }
    tipler = (await tamam<SeceneklerCevabi>(c.mudur, 'GET', '/rota/secenekler')).operasyonTipleri;
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'ORT-IM', ad: 'Deneme merkez', aciklama: null });
    talasliIstasyon = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'ORT-A', ad: 'Deneme talaşlı', isMerkeziId: merkez.id })).id;
    talasliMakine = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'ORT-MA', ad: 'Deneme makine', istasyonId: talasliIstasyon })).id;
    hammadde = await kartAc('hammadde');
  });

  after(async () => { await ortam?.kaldir(); });

  test('yürürlükte rotası olmayan ürün eşlemde yok; adımlar sırayla, süre alınmaz, aday makine ve fason; pasif makine düşer', async () => {
    const rotasiz = await kartAc('mamul');
    const ikinciMakine = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'ORT-MB', ad: 'Deneme makine 2', istasyonId: talasliIstasyon })).id;
    const { urun, revizyonId } = await yururlukteRota([
      adim({ ad: 'Tornalama' }),
      adim({ ad: 'Frezeleme', kaynak: { tur: 'istasyon', id: talasliIstasyon }, birimSureDk: 3,
        adaylar: [talasliMakine, ikinciMakine].map((id) => ({ kaynak: { tur: 'makine' as const, id }, ayarSuresiDk: 0, birimSureDk: 3, islemSuresiDk: null, degisimSuresiDk: null })) }),
      adim({ ad: 'Kaplama', operasyonTipiId: tip('BM'), kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, bilesenler: [] }),
    ]);
    await ortam!.sahip.sorgu('UPDATE makine SET aktif = false WHERE id = $1', [ikinciMakine]);
    const m = await vt().tx((db) => yururluktekiRotadanOnRota(db, [urun, rotasiz]));
    assert.equal(m.has(rotasiz), false);
    const t = m.get(urun)!;
    assert.deepEqual([t.revizyonId, t.harf, t.olcumToplamDk], [revizyonId, 'A', null]);
    assert.deepEqual(t.adimlar.map((a) => [a.opNo, a.ad, a.operasyonTipiId, a.fason, a.istasyonId, a.makineIdleri, a.dusenMakine, a.olcumOrtancaDk]), [
      [10, 'Tornalama', tip('TRN'), false, talasliIstasyon, [talasliMakine], 0, null],
      [20, 'Frezeleme', tip('TRN'), false, talasliIstasyon, [talasliMakine], 1, null],
      [30, 'Kaplama', tip('BM'), true, null, [], 0, null],
    ]);
    assert.ok(t.adimlar.every((a) => !('ayarDk' in a) && !('birimDk' in a)), 'süre ön rotaya gitmez (1195 c)');
  });

  test('ölçülen süre: pencerenin son 5 işlem ölçümünün ortancası, kabul satırı sayılmaz; toplam ölçülen adımlardan; hazırlık ayrı (4407)', async () => {
    const { urun, revizyonId } = await yururlukteRota([adim({}), adim({ ad: 'Frezeleme' })]);
    const emir = await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${revizyonId}/emre-kopyala`, { projeId, adet: 4, teslim: null });
    await olcumYaz(urun, 10, 50);
    await olcumYaz(urun, 10, null);
    for (const x of [1, 2, 3, 10, 11, 12]) await olcumYaz(urun, 10, x);
    await olcumYaz(urun, 20, 7, 'kabul', emir.isEmriIdleri[0]!);
    for (const x of [40, 20]) await olcumYaz(urun, 10, x, 'elle', null, 'hazirlik');
    const t = (await vt().tx((db) => yururluktekiRotadanOnRota(db, [urun]))).get(urun)!;
    assert.deepEqual(t.adimlar.map((a) => [a.opNo, a.olcumOrtancaDk, a.olcumAdedi, a.hazirlikOrtancaDk, a.hazirlikAdedi]), [[10, 10, 5, 30, 2], [20, null, 0, null, 0]]);
    assert.equal(t.olcumToplamDk, 10);
  });
});
