import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { uretimAkisiCevabi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import type { UretimAkisiCevabi, UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { KAPANIS_KILITLI, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { AKIS_DUZELT_GERI_ALINDI, AKIS_DUZELT_GERI_ALMA, AKIS_DUZELT_KALITE, AKIS_DUZELT_MAL_KABUL } from './kurallar.ts';
import { stokAkisKayitlari } from './uretim-akisi.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4500 D2: emre bağlı olmayan üretim yeri (istasyon, ara alan, üretim çıkışı) hareketi, teslimi ve istasyona açılan isteği üretim
// akışında; depo içi taşıma ve depoya açılan istek gelmez. Emirsiz satır yalnız stok okuyabilene (U4). Satır düzeltme bilgisini taşır.
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('stok: üretim akışında emirsiz üretim yeri satırları (4500 D2, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  let yoneticiId = 0;
  let malzeme = 0;
  let istasyonId = 0;
  const konum = { kabul: 0, depo: 0, istasyon: 0, ara: 0, cikis: 0 };
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function giris(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  // İşlemleri verilen yeni rol ve o role tek bağlı kişi (yönetici rolü alınır).
  async function kisiEkle(ad: string, islemler: readonly string[]): Promise<void> {
    const rol = (await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`orn_${ad}`]))!.id;
    for (const i of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    const yonetici = (await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, yoneticiId, y, rol);
      await rolAl(db, yoneticiId, y, yonetici);
    });
    await giris(ad);
  }
  const tasi = async (kaynakKonumId: number, hedefKonumId: number, miktar: string): Promise<number> => {
    const c = await istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/tasima', { malzemeId: malzeme, kaynakKonumId, hedefKonumId, miktar, aciklama: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.hareketIdler[0]!;
  };
  const akis = async (kim: string, sorgu = ''): Promise<UretimAkisiCevabi> => {
    const c = await istek(kim, 'GET', `/akis/uretim-akisi?aralik=tumu&asama=stok${sorgu}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return uretimAkisiCevabi.parse(c.govde);
  };
  const akisTum = async (kim: string, sorgu = ''): Promise<UretimAkisiSatiri[]> => {
    const c = await istek(kim, 'GET', `/akis/uretim-akisi?aralik=tumu&sayfaBoyu=200${sorgu}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return uretimAkisiCevabi.parse(c.govde).satirlar;
  };
  const satir = (satirlar: readonly UretimAkisiSatiri[], id: string): UretimAkisiSatiri | undefined => satirlar.find((s) => s.id === id);

  before(async () => {
    ortam = await testVeritabaniKur('stok_uretim_akisi_emirsiz');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    // Akışı okur, stoğu okumaz; ikincisi stok sayfasını da okur.
    await kisiEkle('akisci', ['sayfa.uretim-emirleri']);
    await kisiEkle('stokcu', ['sayfa.uretim-emirleri', 'sayfa.stok']);
    // Teslimi gönderen alamaz: istasyonda yetkin ikinci kişi alır.
    await kisiEkle('alici', ['stok.istek']);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-EMS-', 0) ON CONFLICT (onek) DO NOTHING");
    malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-ems-1', 'hammadde', 'ORN-EMS-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orn-ems-1', com: { ad: 'ORN emirsiz' } }), yoneticiId]))!.no;
    const im = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('OEM1', 'ORN merkez') RETURNING id"))!.id;
    istasyonId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('OEI1', 'ORN istasyon', $1, true) RETURNING id", [im]))!.id;
    await ortam.sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'alici'", [istasyonId]);
    konum.kabul = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    konum.cikis = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'uretim_cikisi' ORDER BY id LIMIT 1"))!.id;
    konum.depo = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, 'ORN-ZEMIN-E', 'depo_zemini', 'ORN zemin' FROM stok_konum WHERE id = $1 RETURNING id", [konum.kabul]))!.id;
    konum.ara = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, 'ORN-ARA-E', 'ara_alan', 'ORN ara alan' FROM stok_konum WHERE id = $1 RETURNING id", [konum.kabul]))!.id;
    await malKabulAlaniCiz(ortam.vt);
    const kabul = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: malzeme, miktar: '100' }] });
    assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
  });
  after(async () => { await ortam?.kaldir(); });

  test('T4: depo içi taşıma ve mal kabul girişi akışa gelmez', async () => {
    const h = await tasi(konum.kabul, konum.depo, '60');
    const satirlar = await akisTum('yonetici');
    assert.equal(satir(satirlar, `sh${String(h)}`), undefined, 'depo -> depo taşıması');
    assert.ok(satirlar.every((s) => s.emirsiz !== true || s.islem !== 'Giriş'), 'mal kabul girişi');
  });

  test('T5: emirsiz teslim bir kez gelir, kendi transferi ikinci satır olmaz; yoldaki teslim "Hedefi düzelt", alınmış teslim taşıma düzeltmesi taşır', async () => {
    const g = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder',
      { malzemeId: malzeme, miktar: '10', statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: konum.depo }, hedef: { istasyonId } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const t = g.govde.teslim;
    const yolda = satir(await akisTum('yonetici'), `tg${String(t.id)}`);
    assert.ok(yolda, 'yoldaki teslim');
    assert.equal(yolda.emir, null);
    assert.equal(yolda.emirsiz, true);
    assert.deepEqual(yolda.stokDuzelt, { tur: 'teslim', id: t.id, eylemler: ['nereye', 'geri_cek'], engel: null, kapanisKilitli: false });
    const al = await istek('alici', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: '10' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    konum.istasyon = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE istasyon_id = $1 AND tur = 'istasyon'", [istasyonId]))!.id;
    const hareketId = (await o().vt.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_teslim WHERE id = $1', [t.id]))!.id;
    const satirlar = await akisTum('yonetici');
    const kapandi = satir(satirlar, `tk${String(t.id)}`);
    assert.equal(kapandi?.islem, 'Teslim alındı');
    assert.deepEqual(kapandi.stokDuzelt, { tur: 'hareket', id: hareketId, eylemler: ['nereye', 'nereden', 'miktar', 'geri_al'], engel: null, kapanisKilitli: false });
    assert.equal(satir(satirlar, `tg${String(t.id)}`)?.stokDuzelt, undefined, 'gönderim satırı artık düzeltme taşımaz (tek satır)');
    assert.equal(satir(satirlar, `sh${String(hareketId)}`), undefined, 'teslimin transferi ikinci kez gelmez');
  });

  test('T3: istasyona, ara alandan ve üretim çıkışına emirsiz taşıma akışta; Emir boş, "Emirsiz"; taşıma düzeltilebilir', async () => {
    const istasyondan = await tasi(konum.istasyon, konum.ara, '4');
    const aradan = await tasi(konum.ara, konum.cikis, '3');
    const istasyona = await tasi(konum.depo, konum.istasyon, '5');
    const satirlar = await akisTum('yonetici');
    for (const [h, kaynak, hedef] of [[istasyondan, 'istasyon', 'ara_alan'], [aradan, 'ara_alan', 'diger'], [istasyona, 'depo', 'istasyon']] as const) {
      const s = satir(satirlar, `sh${String(h)}`);
      assert.ok(s, `hareket ${String(h)}`);
      assert.deepEqual([s.emir, s.emirsiz, s.islem, s.nereden?.tur, s.nereye?.tur], [null, true, 'Taşıma', kaynak, hedef]);
      assert.deepEqual(s.stokDuzelt, { tur: 'hareket', id: h, eylemler: ['nereye', 'nereden', 'miktar', 'geri_al'], engel: null, kapanisKilitli: false });
    }
  });

  test('T6: istasyona açılan emirsiz istek gelir; depoya açılan gelmez', async () => {
    const ac = async (ist: number | null) => {
      const c = await istek<{ istek: { id: number } }>('yonetici', 'POST', '/stok/malzeme-istekleri/ac',
        { malzemeId: malzeme, miktar: '2', istasyonId: ist, uretimEmriId: null, not: null, kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.istek.id;
    };
    const [istasyona, depoya] = [await ac(istasyonId), await ac(null)];
    const satirlar = await akisTum('yonetici');
    const s = satir(satirlar, `si${String(istasyona)}`);
    assert.deepEqual([s?.islem, s?.emirsiz, s?.nereye?.istasyonId, s?.stokDuzelt], ['Malzeme istendi', true, istasyonId, undefined]);
    assert.equal(satir(satirlar, `si${String(depoya)}`), undefined);
  });

  test('T8 (VT): geri alınan taşıma ve geri alma satırı düzeltilmez, nedeni yazılı', async () => {
    const h = await tasi(konum.depo, konum.istasyon, '1');
    const g = await istek<{ hareketIdler: number[] }>('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, { aciklama: 'ORN yanlış' });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const satirlar = await akisTum('yonetici');
    assert.deepEqual(satir(satirlar, `sh${String(h)}`)?.stokDuzelt, { tur: 'hareket', id: h, eylemler: [], engel: AKIS_DUZELT_GERI_ALINDI, kapanisKilitli: false });
    const ters = g.govde.hareketIdler[0]!;
    assert.deepEqual(satir(satirlar, `sh${String(ters)}`)?.stokDuzelt, { tur: 'hareket', id: ters, eylemler: [], engel: AKIS_DUZELT_GERI_ALMA, kapanisKilitli: false });
  });

  test('T7: Emir sütun süzgecinde "Emirsiz" yalnız emirsiz satırları verir', async () => {
    const satirlar = await akisTum('yonetici', '&s_emir=Emirsiz');
    assert.ok(satirlar.length > 0);
    assert.ok(satirlar.every((s) => s.emirsiz === true && s.emir === null));
    assert.equal((await akisTum('yonetici', '&s_emir=UE-')).filter((s) => s.emirsiz === true).length, 0);
  });

  test('T10 (U4): emirsiz satır yalnız stok okuyabilene; sayılara da girmez', async () => {
    const stokcu = await akis('stokcu');
    const akisci = await akis('akisci');
    assert.ok(stokcu.satirlar.some((s) => s.emirsiz === true));
    assert.equal(akisci.satirlar.filter((s) => s.emirsiz === true).length, 0);
    assert.equal(akisci.asamalar.stok.toplam, stokcu.asamalar.stok.toplam - stokcu.satirlar.filter((s) => s.emirsiz === true).length);
    assert.ok((akisci.toplam ?? 0) < (stokcu.toplam ?? 0));
  });

  test('T9: düzeltme bilgisi satır başına sorgu açmaz (1 ve 30 satırda sorgu sayısı aynı)', async () => {
    for (let i = 0; i < 25; i += 1) await tasi(konum.depo, konum.istasyon, '0.5');
    const say = async (sinir: number): Promise<{ sorgu: number; satir: number }> => {
      let n = 0;
      const satirlar = await o().vt.tx((db) => {
        const sayan = new Proxy(db, {
          get: (h, ad, al) => {
            const d = Reflect.get(h, ad, al) as unknown;
            if (typeof d !== 'function') return d;
            return (...a: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...x: unknown[]) => unknown).apply(h, a); };
          },
        }) as Db;
        return stokAkisKayitlari(sayan, { bas: null, bit: null, imlec: null, sinir });
      });
      return { sorgu: n, satir: satirlar.length };
    };
    const [bir, elli] = [await say(1), await say(30)];
    assert.deepEqual([bir.satir, elli.satir], [1, 30]);
    assert.equal(elli.sorgu, bir.sorgu);
  });
  // Test bakışı eksikleri (R1-R10): kapanış kilidi, kalite kararı, mal kabul izi, geri alınan teslim, kapanan istek, yalnız üretim çıkışı ucu.
  const TASIMA = ['nereye', 'nereden', 'miktar', 'geri_al'];
  const engelli = (id: number, engel: string, kapanisKilitli = false) => ({ tur: 'hareket', id, eylemler: [], engel, kapanisKilitli });
  async function emirKur(): Promise<number> {
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('OEM-T', 'ORN tip', 'TAL') RETURNING id"))!.id;
    const mamul = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-ems-2', 'mamul', 'ORN-EMS-', 2, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'orn-ems-2', com: { ad: 'ORN mamul' } }), yoneticiId]))!.no;
    const proje = (await o().sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.EMS', 'ORN proje', $1) RETURNING id", [yoneticiId]))!.id;
    const revizyon = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [mamul, yoneticiId]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('OEMK', 'ORN tezgah', $1) RETURNING id", [istasyonId]))!.id;
    const yonetici = (await o().vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: mamul, adet: 5, teslim: null, kaynakRotaRevizyonId: revizyon, projeId: proje,
      isEmirleri: [{ sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [] }],
    }));
    return uretimEmriId;
  }

  test('R1/R2: kapanışı tamamlanan emrin stok satırı kilitli; açık kapanış kaydı kilit değildir', async () => {
    const emir = await emirKur();
    const s = await istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/cikis',
      { malzemeId: malzeme, konumId: konum.istasyon, miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId: emir, aciklama: null });
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    const h = s.govde.hareketIdler[0]!;
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum) VALUES ($1, 'acik')", [emir]);
    assert.deepEqual(satir(await akisTum('yonetici'), `sh${String(h)}`)?.stokDuzelt,
      { tur: 'hareket', id: h, eylemler: ['nereden', 'miktar', 'geri_al'], engel: null, kapanisKilitli: false }, 'açık kapanış');
    await o().sahip.sorgu("UPDATE uretim_emirleri_kapanis SET durum = 'tamam', eski = true, tamamlanma = now() WHERE uretim_emri_id = $1", [emir]);
    assert.deepEqual(satir(await akisTum('yonetici'), `sh${String(h)}`)?.stokDuzelt, engelli(h, KAPANIS_KILITLI, true), 'tamamlanan kapanış');
  });

  test('R4: üretim yerine yazılan mal kabul hareketi mal kabul belgesinden düzeltilir', async () => {
    const k = await istek<{ hareketIdler?: number[] }>('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: malzeme, miktar: '3', konumId: konum.ara }] });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    const h = (await o().vt.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_mal_kabul_satiri ORDER BY id DESC LIMIT 1'))!.id;
    assert.deepEqual(satir(await akisTum('yonetici'), `sh${String(h)}`)?.stokDuzelt, engelli(h, AKIS_DUZELT_MAL_KABUL));
  });

  test('R6/R7: hareketi geri alınan teslim (sonradan alınan ve bırakılan) iptal satırında düzeltilmez', async () => {
    const gonder = async (birak: boolean) => {
      const g = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: malzeme, miktar: '2', statuId: null, not: null,
        kaynakKimligi: randomUUID(), kaynak: { konumId: konum.depo }, hedef: { istasyonId }, ...(birak ? { birak: true } : {}) });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      return g.govde.teslim;
    };
    const alinan = await gonder(false);
    assert.equal((await istek('alici', 'POST', `/stok/teslimler/${String(alinan.id)}/teslim-al`, { surum: alinan.surum, alinan: '2' })).durum, 200);
    const birakilan = await gonder(true);
    const hareket = async (t: number) => (await o().vt.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_teslim WHERE id = $1', [t]))!.id;
    const [ha, hb] = [await hareket(alinan.id), await hareket(birakilan.id)];
    let satirlar = await akisTum('yonetici');
    assert.deepEqual(satir(satirlar, `tg${String(birakilan.id)}`)?.stokDuzelt?.eylemler, TASIMA, 'bırakılan teslim taşıma gibi düzeltilir');
    for (const h of [ha, hb]) assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, { aciklama: 'ORN yanlış' })).durum, 200);
    satirlar = await akisTum('yonetici');
    assert.deepEqual(satir(satirlar, `tk${String(alinan.id)}`)?.stokDuzelt, engelli(ha, AKIS_DUZELT_GERI_ALINDI));
    // Geri alma teslimi iptal eder: bırakılan teslim de kapanış satırına geçer, gönderim satırı düzeltme taşımaz.
    assert.deepEqual(satir(satirlar, `tk${String(birakilan.id)}`)?.stokDuzelt, engelli(hb, AKIS_DUZELT_GERI_ALINDI));
    assert.equal(satir(satirlar, `tg${String(birakilan.id)}`)?.stokDuzelt, undefined);
  });

  test('R8: istasyona açılan emirsiz istek kapanınca kapanış satırı akışta', async () => {
    const c = await istek<{ istek: { id: number; surum: number } }>('yonetici', 'POST', '/stok/malzeme-istekleri/ac',
      { malzemeId: malzeme, miktar: '1', istasyonId, uretimEmriId: null, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const i = c.govde.istek;
    const iptal = await istek('yonetici', 'POST', `/stok/malzeme-istekleri/${String(i.id)}/iptal-et`, { surum: i.surum });
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    const s = satir(await akisTum('yonetici'), `sk${String(i.id)}`);
    assert.deepEqual([s?.emirsiz, s?.emir], [true, null]);
  });

  test('R10: yalnız bir ucu üretim çıkışı olan taşıma (depo -> üretim çıkışı) akışta', async () => {
    const h = await tasi(konum.depo, konum.cikis, '1');
    const s = satir(await akisTum('yonetici'), `sh${String(h)}`);
    assert.deepEqual([s?.emirsiz, s?.nereden?.tur, s?.nereye?.tur, s?.stokDuzelt?.eylemler], [true, 'depo', 'diger', TASIMA]);
  });

  test('R3: üretim yerindeki kalite kararı hareketi akıştan düzeltilmez', async () => {
    const parti = (await o().vt.tek<{ id: number }>(
      'SELECT parti_id AS id FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2 AND miktar > 0 AND parti_id IS NOT NULL ORDER BY parti_id LIMIT 1',
      [konum.istasyon, malzeme]))!.id;
    const [k] = await o().vt.tx((db) => partiKaliteDurumuYap(db, yoneticiId, { partiId: parti, hedef: 'sartli', aciklama: 'ORN karar',
      satirlar: [{ konumId: konum.istasyon, statuId: null, kaliteDurumu: 'serbest', miktar: '1' }] }));
    const h = k!.hareketId;
    assert.deepEqual(satir(await akisTum('yonetici'), `sh${String(h)}`)?.stokDuzelt, engelli(h, AKIS_DUZELT_KALITE));
  });

  // 5425 (T2): tek emrin kayıtlarında emir numarası taşımayan stok hareketleri lotun emriyle, harcanan malzemenin gelişi mal kabulüyle görünür.
  test('5425: emrin kayıtlarında lotunun depo hareketleri ve harcadığı lotun mal kabulü; başka lot ve geri alınan harcama gelmez', async () => {
    const emir = (await o().vt.tek<{ id: number }>('SELECT max(id) AS id FROM uretim_emri'))!.id;
    const lot = async (no: string, uretimEmriId: number | null) => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id::int AS id', [malzeme, uretimEmriId, yoneticiId, no]))!.id;
    const urunLotu = await lot('ORN-5425-U', emir), ayrilan = await lot('ORN-5425-A', null), harcanan = await lot('ORN-5425-H', null), vazgecilen = await lot('ORN-5425-V', null);
    const hareket = async (h: Record<string, unknown>): Promise<string> => {
      const g = { malzeme_id: malzeme, miktar: 1, kisi_id: yoneticiId, ...(h.parti_id === undefined ? {} : { parti_secimi: 'kisi' }), ...h };
      const ad = Object.keys(g);
      return `sh${String((await o().sahip.tek<{ id: number }>(
        `INSERT INTO stok_hareketi (${ad.join(', ')}) VALUES (${ad.map((_, i) => `$${String(i + 1)}`).join(', ')}) RETURNING id::int AS id`, Object.values(g)))!.id)}`;
    };
    const depoda = { kaynak_konum_id: konum.kabul, hedef_konum_id: konum.depo };
    const giris = (partiId: number) => hareket({ tur: 'giris', giris_kaynagi: 'mal_kabul', parti_id: partiId, hedef_konum_id: konum.kabul });
    const sarf = (partiId: number) => hareket({ tur: 'cikis', cikis_nedeni: 'uretime_sarf', parti_id: partiId, kaynak_konum_id: konum.istasyon, uretim_emri_id: emir });
    // Fiş ve bakiye tetikleri burada sınanmaz; kayıtlar doğrudan yazılır.
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    const gelmeli = {
      tasima: await hareket({ tur: 'transfer', parti_id: urunLotu, ...depoda }),
      karantina: await hareket({ tur: 'transfer', parti_id: urunLotu, kaynak_konum_id: konum.depo, hedef_konum_id: konum.depo, kaynak_kalite_durumu: 'serbest', hedef_kalite_durumu: 'red' }),
      fazla: await hareket({ tur: 'sayim_fazla', parti_id: urunLotu, hedef_konum_id: konum.depo }),
      eksik: await hareket({ tur: 'sayim_eksik', parti_id: urunLotu, kaynak_konum_id: konum.depo }),
      sevk: await hareket({ tur: 'cikis', cikis_nedeni: 'sevk', parti_id: urunLotu, kaynak_konum_id: konum.depo }),
      ayrilanLot: await hareket({ tur: 'transfer', parti_id: ayrilan, hedef_parti_id: urunLotu, ...depoda }),
      malKabul: await giris(harcanan), sarf: await sarf(harcanan),
    };
    const vazgecilenKabul = await giris(vazgecilen);
    const vazgecilenSarf = await sarf(vazgecilen);
    await hareket({ tur: 'geri_alma', geri_alinan_id: Number(vazgecilenSarf.slice(2)), parti_id: vazgecilen, hedef_konum_id: konum.istasyon, uretim_emri_id: emir });
    const gelmemeli = [vazgecilenKabul, await hareket({ tur: 'transfer', parti_id: harcanan, ...depoda }), await hareket({ tur: 'transfer', parti_id: ayrilan, ...depoda })];
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');

    const pencere = { bas: null, bit: null, imlec: null, sinir: 500 };
    const emrin = await o().vt.tx((db) => stokAkisKayitlari(db, { ...pencere, emir: { id: emir, isEmriIdleri: [] } }));
    const bul = (l: typeof emrin, id: string) => l.find((s) => s.id === id);
    for (const [ad, id] of Object.entries(gelmeli)) assert.ok(bul(emrin, id), ad);
    for (const id of gelmemeli) assert.equal(bul(emrin, id), undefined);
    assert.equal(new Set(emrin.map((s) => s.id)).size, emrin.length, 'iki yoldan bulunan hareket bir kez gelir');
    assert.equal(bul(emrin, gelmeli.tasima)?.duzelt, null, 'akışta olmayan satır akıştan düzeltilmez');
    // Genel liste değişmez: depo içi satır orada yoktur.
    const genel = await o().vt.tx((db) => stokAkisKayitlari(db, pencere));
    assert.deepEqual(Object.entries(gelmeli).filter(([, id]) => bul(genel, id) !== undefined).map(([ad]) => ad), ['sarf']);
  });
});
