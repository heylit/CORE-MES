import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { malzemeIstegiCevabi, toplamaAyrintiCevabi, uretimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { emirBaslat, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { lotAdlari } from './servis/baslatma-karti.ts';
import { hangiLotla, KARTSIZ_BASLATMA } from './kurallar.ts';

// 4706 D1: başlatmada kart istenmez; lotu istasyondaki stok söyler. Aynı malzemeden birden çok lot varsa kişi seçer, malzeme hiç yoksa
// terminal kuralı karar verir. Aynı davranış üretim lotlu ve numarasız kartlı (eski akış) emirde.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('stok: kart okutmadan başlatma (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let hazirlikKonumu = 0;
  let projeId = 0;
  let tip = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [ad]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['KSB-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'KSB-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ksb-dnm-${sira}`, tur, sira, JSON.stringify({ id: `ksb-dnm-${sira}`, com: { ad: `ORN sayim ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KIM${sira}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`KIS${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KMK${sira}`, 'Tezgah', ist]))!.id;
    return { id: ist, makine };
  }
  const revizyonlar = new Map<number, number>();
  async function emirAc(mm: number, hm: number | null, makine: number, ek: number[] = [], sonraki?: { makine: number; hm: number }): Promise<number> {
    const bilesen = (malzemeNo: number) => ({ malzemeNo, miktar: '1' });
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const revizyon = revizyonlar.get(mm) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]))!.id;
    revizyonlar.set(mm, revizyon);
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mm, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: (hm === null ? [] : [hm, ...ek]).map(bilesen),
      }, ...(sonraki === undefined ? [] : [{
        sira: 2, opNo: 20, ad: 'Adım 2', operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: sonraki.makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [bilesen(sonraki.hm)],
      }])],
    }))).uretimEmriId;
  }
  const malKabul = async (malzemeId: number, miktar: string): Promise<number> => {
    const c = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!.id;
  };
  async function toplaVeBitir(t: ToplamaAyrintiCevabi): Promise<void> {
    let surum = t.toplama.surum;
    for (const a of t.adimlar) {
      const c = await istek<ToplamaAyrintiCevabi>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/adimlar/${a.id}/topla`, { surum });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      surum = c.govde.toplama.surum;
    }
    const k = await istek('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/kapat`, { surum, durum: 'bitti' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
  }
  // Lotlu emir: HM kabulde, istek emre bağlı, hazırlıkta UL doğar, lot istasyona gider ve operatör alır.
  async function istasyondaLot(miktar = '6', onceki?: { mm: number; hm: number; a: { id: number; makine: number }; e: number; lt: number }) {
    const mm = onceki?.mm ?? await kart('mamul');
    const hm = onceki?.hm ?? await kart('hammadde');
    const a = onceki?.a ?? await istasyon();
    const e = onceki?.e ?? await emirAc(mm, hm, a.makine);
    const lt = onceki?.lt ?? await malKabul(hm, '20');
    const i = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: hm, miktar, istasyonId: a.id, uretimEmriId: e, not: null, kaynakKimligi: randomUUID() });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    const t = await istek('depo', 'POST', '/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler: [malzemeIstegiCevabi.parse(i.govde).istek.id], hedef: { konumId: hazirlikKonumu } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    await toplaVeBitir(toplamaAyrintiCevabi.parse(t.govde));
    const ul = uretimLotlariCevabi.parse((await istek('depo', 'GET', '/stok/uretim-lotlari')).govde).lotlar.find((x) => x.uretimEmriId === e)!;
    const g = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar, statuId: null, kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: a.id }, refakatPartisiId: ul.id, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const al = await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: miktar });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const ulParti = (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [ul.id, hm]))!.id;
    const adim = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no LIMIT 1', [e]))!.id;
    return { mm, hm, a, e, lt, ul, ulParti, adim };
  }
  // Numarasız kart: üretim lotu akışı kapalıyken depodan emre teslim refakat kaydını kendisi açar.
  async function istasyondaKart(miktar: string, g: { hm: number; a: { id: number }; e: number; lt: number }): Promise<number> {
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: g.hm, miktar, statuId: null, partiId: g.lt, kaynak: { konumId: kabul }, hedef: { istasyonId: g.a.id }, uretimEmriId: g.e, kaynakKimligi: randomUUID(),
    });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const al = await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: miktar });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const k = await o().vt.tek<{ id: number; lotNo: string | null }>('SELECT id, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id = $2', [g.e, g.lt]);
    assert.equal(k?.lotNo, null, 'numarasız kart');
    return k!.id;
  }
  const ayarla = (anahtar: string, deger: unknown) => (deger === null ? o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [anahtar]) : o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $1, $2::jsonb, min(id) FROM kisi
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [anahtar, JSON.stringify(deger)]));
  const lotAkisi = (acik: boolean) => ayarla('stok.uretim-lotu-akisi', acik);
  const kural = (etki: 'durdur' | 'sor' | null) => ayarla('uretim-emirleri.terminal-kartsiz-baslatma', etki);
  async function baslat(e: number, kart: { refakatPartisiId?: number; gerekce?: string; sistemden?: true } = {}, isEmriId?: number): Promise<{ durum: number; mesaj: string | null }> {
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    try {
      await o().vt.tx((db) => emirBaslat(db, k, e, undefined, undefined, isEmriId, { refakatPartisiId: null, gerekce: null, ...kart }));
      return { durum: 200, mesaj: null };
    } catch (h) {
      if (h instanceof UygulamaHatasi) return { durum: h.durum, mesaj: h.mesaj };
      throw h;
    }
  }
  const izler = (e: number) => o().vt.sorgu<{ kart: number | null; kaynak: string | null; gerekce: string | null }>(
    'SELECT refakat_partisi_id AS kart, kaynak, gerekce FROM stok_refakat_baslatma WHERE uretim_emri_id = $1 ORDER BY id', [e]);
  const gecisler = (e: number) => o().vt.sorgu<{ kural: string; kip: string }>(
    "SELECT kural, kip FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 AND kural = 'kartsiz-baslatma' ORDER BY id", [e]);
  const sistem = (kart: number) => ({ kart, kaynak: 'sistem', gerekce: null });
  // Emrin malzemeleri istasyona verilir: her öğe bir lot. Dönen kartlar verilen sırayla.
  type Yer = { mm: number; a: { id: number; makine: number }; e: number };
  async function emir(hmler: number[], a?: { id: number; makine: number }): Promise<Yer> {
    const yer = a ?? await istasyon();
    const mm = await kart('mamul');
    return { mm, a: yer, e: await emirAc(mm, hmler[0]!, yer.makine, hmler.slice(1)) };
  }
  const akislar = [
    { ad: 'üretim lotu', acik: true, ver: async (y: Yer, hm: number, miktar = '3') => (await istasyondaLot(miktar, { ...y, hm, lt: await malKabul(hm, '20') })).ul.id },
    { ad: 'numarasız kart (eski akış)', acik: false, ver: async (y: Yer, hm: number, miktar = '3') => istasyondaKart(miktar, { ...y, hm, lt: await malKabul(hm, '20') }) },
  ] as const;

  const adlari = (idler: number[]) => o().vt.tx((db) => lotAdlari(db, idler.map((id) => ({ id }))));

  before(async () => {
    ortam = await testVeritabaniKur('stok_kartsiz_baslatma');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.KARTSIZ', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KSB-TIP', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
    hazirlikKonumu = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HZR', 'ORN hazirlik', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  for (const akis of akislar) {
    describe(akis.ad, () => {
      before(() => lotAkisi(akis.acik));

      test('E7: tek lot okutulmadan bağlanır (sistem); okutulan okutuldu, terminalin bulduğu sistem yazar', async () => {
        const hm = await kart('hammadde');
        const y = await emir([hm]);
        const k = await akis.ver(y, hm);
        assert.deepEqual(await baslat(y.e), { durum: 200, mesaj: null });
        assert.deepEqual([await izler(y.e), await gecisler(y.e)], [[sistem(k)], []], 'malzeme burada: kural geçişi yok');
        for (const [govde, kaynak] of [[{}, 'okutuldu'], [{ sistemden: true as const }, 'sistem']] as const) {
          const z = await emir([hm]);
          const kz = await akis.ver(z, hm);
          assert.equal((await baslat(z.e, { refakatPartisiId: kz, ...govde })).durum, 200);
          assert.deepEqual(await izler(z.e), [{ kart: kz, kaynak, gerekce: null }]);
        }
      });

      test('E9, E26: aynı malzemeden iki lot kişiye sorulur, seçilen yazılır; tek lotlu malzemeyi sistem bağlar', async () => {
        const [hm, hm2] = [await kart('hammadde'), await kart('hammadde')];
        const y = await emir([hm, hm2]);
        const tek = await akis.ver(y, hm);
        const ikiler = [await akis.ver(y, hm2), await akis.ver(y, hm2)];
        const adlar = await adlari(ikiler);
        assert.deepEqual(await baslat(y.e), { durum: 409, mesaj: hangiLotla(adlar) });
        assert.deepEqual(await izler(y.e), [], 'ret iz bırakmaz');
        assert.equal((await baslat(y.e, { refakatPartisiId: ikiler[1]! })).durum, 200);
        assert.deepEqual(await izler(y.e), [{ kart: ikiler[1], kaynak: 'okutuldu', gerekce: null }, sistem(tek)]);
      });

      test('E8: iki malzemenin birer lotu sorulmaz, malzeme başına bir satır yazılır', async () => {
        const [hm, hm2] = [await kart('hammadde'), await kart('hammadde')];
        const y = await emir([hm, hm2]);
        const [k1, k2] = [await akis.ver(y, hm), await akis.ver(y, hm2)];
        assert.equal((await baslat(y.e)).durum, 200);
        assert.deepEqual((await izler(y.e)).map((x) => [x.kart, x.kaynak]).sort(), [[k1, 'sistem'], [k2, 'sistem']].sort());
      });

      test('E25: istasyonda yalnız başka emrin malzemesi varsa bağlanmaz; Uyarır iz bırakarak başlatır', async () => {
        const hm = await kart('hammadde');
        const lt = await malKabul(hm, '20');
        const a = await istasyon();
        const [y, baska] = [await emir([hm], a), await emir([hm], a)];
        // Aynı mal kabul lotundan iki emre kart: yalnız ötekinin malzemesi istasyonda.
        if (akis.acik) await istasyondaLot('3', { ...baska, hm, lt });
        else {
          await istasyondaKart('3', { ...baska, hm, lt });
          const c = await istek('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: y.e, lotKodu: `LOT:${(await o().vt.tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [lt]))!.n}` });
          assert.equal(c.durum, 200, JSON.stringify(c.govde));
        }
        assert.equal((await baslat(y.e)).durum, 200);
        assert.deepEqual([await izler(y.e), await gecisler(y.e)], [[], [{ kural: 'kartsiz-baslatma', kip: 'gec' }]]);
      });
    });
  }

  test('E10: malzeme görünmüyorken üç etki: Durdurur 409, Gerekçeyle geç gerekçe ister, Uyarır başlatır ve iz bırakır', async () => {
    const hm = await kart('hammadde');
    try {
      await kural('durdur');
      const y = await emir([hm]);
      assert.deepEqual(await baslat(y.e), { durum: 409, mesaj: KARTSIZ_BASLATMA });
      assert.equal((await baslat(y.e, { gerekce: 'Kart basılamadı' })).durum, 403, 'Durdurur\'da gerekçe yetkilinindir');
      await kural('sor');
      assert.deepEqual(await baslat(y.e), { durum: 409, mesaj: KARTSIZ_BASLATMA });
      assert.equal((await baslat(y.e, { gerekce: 'Kart basılamadı' })).durum, 200);
      assert.deepEqual(await izler(y.e), [{ kart: null, kaynak: null, gerekce: 'Kart basılamadı' }]);
      await kural(null);
      const z = await emir([hm]);
      assert.equal((await baslat(z.e)).durum, 200, 'ayar satırı yokken Uyarır');
      assert.deepEqual([await izler(z.e), await gecisler(z.e)], [[], [{ kural: 'kartsiz-baslatma', kip: 'gec' }]]);
    } finally { await kural(null); }
  });

  test('4697: öncülü olan adımda yalnız yan malzeme görünüyorsa "önceki adımın parçası teslim alınmadı" ayarı bakar, kartsız başlatma kuralı değil', async () => {
    const TESLIM = 'uretim-emirleri.onceki-teslim-gecisi';
    await lotAkisi(false);
    const [mm, hm, yan] = [await kart('mamul'), await kart('hammadde'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const e = await emirAc(mm, hm, a.makine, [], { makine: b.makine, hm: yan });
    const op20 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e]))!.id;
    const yanKart = await istasyondaKart('3', { hm: yan, a: b, e, lt: await malKabul(yan, '20') });
    const teslimIzi = () => o().vt.sorgu<{ kural: string }>("SELECT kural FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 AND is_emri_id = $2 AND kural = 'onceki-teslim'", [e, op20]);
    try {
      await ayarla(TESLIM, 'durdur');
      assert.deepEqual(await baslat(e, {}, op20), { durum: 409, mesaj: KARTSIZ_BASLATMA }, 'kartsız başlatma Uyarır olsa da');
      assert.deepEqual([await izler(e), await teslimIzi()], [[], []]);
      await ayarla(TESLIM, null);
      assert.equal((await baslat(e, {}, op20)).durum, 200);
      assert.deepEqual([await izler(e), (await teslimIzi()).length, await gecisler(e)], [[sistem(yanKart)], 1, []], 'yan malzemenin lotu yazılır, iz teslim kuralındadır');
    } finally { await ayarla(TESLIM, null); }
  });

  test('Durdurur: malzeme istasyondaysa kart yine sorulmaz', async () => {
    try {
      await lotAkisi(true);
      await kural('durdur');
      const hm = await kart('hammadde');
      const y = await emir([hm]);
      const k = await akislar[0].ver(y, hm);
      assert.equal((await baslat(y.e)).durum, 200);
      assert.deepEqual(await izler(y.e), [sistem(k)]);
    } finally { await kural(null); }
  });

  test('bölünmüş kolun kartı istasyonda yoksa üst emrin kartı bağlanır', async () => {
    await lotAkisi(false);
    const hm = await kart('hammadde');
    const y = await emir([hm]);
    const k = await akislar[1].ver(y, hm);
    const kol = await emirAc(y.mm, hm, y.a.makine);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = 1 WHERE id = $2', [y.e, kol]);
    assert.equal((await baslat(kol)).durum, 200);
    assert.deepEqual(await izler(kol), [sistem(k)]);
  });

  const kartsizGecti = [{ kural: 'kartsiz-baslatma', kip: 'gec' }];
  test('E10: yalnız yan malzemenin lotu görünürken işin malzemesi yok sayılır: Durdurur 409, Uyarır başlatır, yan lotu yazar ve iz bırakır', async () => {
    await lotAkisi(true);
    const [hm, yan] = [await kart('hammadde'), await kart('hammadde')];
    const y = await emir([hm, yan]);
    const k = await akislar[0].ver(y, yan);
    try {
      await kural('durdur');
      assert.deepEqual(await baslat(y.e), { durum: 409, mesaj: KARTSIZ_BASLATMA });
      assert.deepEqual(await izler(y.e), [], 'ret iz bırakmaz');
    } finally { await kural(null); }
    assert.equal((await baslat(y.e)).durum, 200);
    assert.deepEqual([await izler(y.e), await gecisler(y.e)], [[sistem(k)], kartsizGecti]);
  });

  test('üst emrin malzemesi kolunkinden farklıysa üst emrin kartı bağlanmaz', async () => {
    await lotAkisi(false);
    const hm = await kart('hammadde');
    const y = await emir([hm]);
    await akislar[1].ver(y, hm);
    const kol = await emirAc(await kart('mamul'), hm, y.a.makine);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = 1 WHERE id = $2', [y.e, kol]);
    assert.equal((await baslat(kol)).durum, 200);
    assert.deepEqual([await izler(kol), await gecisler(kol)], [[], kartsizGecti]);
  });

  test('kartsız sayılmış parça istasyondaysa emrin tek kartı bağlanır; ikinci kart varsa hangisi olduğu bilinmez, bağlanmaz', async () => {
    await lotAkisi(true);
    const hm = await kart('hammadde');
    for (const ikinci of [false, true]) {
      const x = await istasyondaLot('3', { ...await emir([hm]), hm, lt: await malKabul(hm, '20') });
      if (ikinci) await o().sahip.sorgu(
        `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, adet, lot_no)
         SELECT uretim_emri_id, sira + 1, malzeme_id, parti_id, acan_kisi_id, adet, lot_no || '-A' FROM stok_refakat_partisi WHERE id = $1`, [x.ul.id]);
      // Kart zorunluyken kartsız sayılmış eski kayıt: parça emrin kendi partisindedir, kart kimliği taşımaz.
      const parti = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id', [hm, x.e, kisiler.get('depo'), `ORN-KRTSZ-${x.e}`]))!.id;
      await o().sahip.sorgu('UPDATE stok_bakiye SET parti_id = $2 WHERE parti_id = $1', [x.ulParti, parti]);
      assert.equal((await baslat(x.e)).durum, 200);
      assert.deepEqual([await izler(x.e), await gecisler(x.e)], ikinci ? [[], kartsizGecti] : [[sistem(x.ul.id)], []]);
    }
  });

  test('lot bekleyen kart, lotsuz malzemesi bu istasyonda teslim alınmışsa bağlanır; başka istasyonda bağlanmaz', async () => {
    await lotAkisi(false);
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    for (const burada of [true, false]) {
      const hm = await kart('hammadde');
      const y = await emir([hm]);
      const hedef = burada ? y.a : await istasyon();
      await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, NULL, NULL, 10, now())', [hm, kabul]);
      const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
        malzemeId: hm, miktar: '3', statuId: null, partiId: null, kaynak: { konumId: kabul }, hedef: { istasyonId: hedef.id }, uretimEmriId: y.e, kaynakKimligi: randomUUID(),
      });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '3' })).durum, 200);
      const k = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id IS NULL AND lot_no IS NULL', [y.e]))!.id;
      assert.equal((await baslat(y.e)).durum, 200);
      assert.deepEqual([await izler(y.e), await gecisler(y.e)], burada ? [[sistem(k)], []] : [[], kartsizGecti]);
    }
  });

  for (const [ad, degisiklik] of [
    ['karantina lotu', "lot_no = lot_no || '-K1'"], ['hurda lotu', "lot_no = lot_no || '-H1'"], ['birleşmiş lot', 'birlestigi_refakat_partisi_id = $2, birlesme_zamani = now()'],
  ] as const) test(`${ad} aday olmaz: istasyonda stoğu görünse de sorulmaz, öteki lot bağlanır`, async () => {
    await lotAkisi(true);
    const hm = await kart('hammadde');
    const y = await emir([hm]);
    const [saglam, dislanan] = [await akislar[0].ver(y, hm), await akislar[0].ver(y, hm)];
    assert.equal((await baslat(y.e)).durum, 409, 'ikisi de açıkken sorulur');
    await o().sahip.sorgu(`UPDATE stok_refakat_partisi SET ${degisiklik} WHERE id = $1`, degisiklik.includes('$2') ? [dislanan, saglam] : [dislanan]);
    assert.equal((await baslat(y.e)).durum, 200);
    assert.deepEqual([await izler(y.e), await gecisler(y.e)], [[sistem(saglam)], []]);
  });

  test('E27: bekleyen kartsız izin isteği iş kartsız başlayınca kapanır', async () => {
    const y = await emir([await kart('hammadde')]);
    const isEmriId = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [y.e]))!.id;
    const i = await istek<{ id: number; durum: string }>('operator', 'POST', `/uretim-emirleri/${String(y.e)}/kartsiz-izin-iste`, { isEmriId });
    assert.deepEqual([i.durum, i.govde.durum], [200, 'bekliyor'], JSON.stringify(i.govde));
    assert.equal((await baslat(y.e)).durum, 200);
    const son = await istek<{ durum: string }>('operator', 'GET', `/uretim-emirleri/kartsiz-izinler/${String(i.govde.id)}`);
    assert.equal(son.govde.durum, 'iptal');
  });
});
