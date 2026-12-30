import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { acikEmirKimlikleri, emirBaslat, emirMalzemeIhtiyaci, emirSayim, isEmriKaynagiYaz, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimNeredenYerleri, adimYerOzetleri, etiketHammaddeleri, hammaddeHali, isEmriMalzemeHazirliklari } from './disari.ts';
import {
  adimCiktisiCozucusuKaydet, adimStatusu, adimStatusuCozucusuKaydet, bakiyeDegistir, emirBirlestiYansit, hareket, isMalzemeleri, istasyonKonumuBul, isMalzemesiIste, uretimHazirligi, uretimPartisi,
  uretimSayimiYansit,
} from './servis.ts';
import { emirMalzemeAdimlari } from './servis/emir-isleri.ts';
import * as sorgular from './sorgular.ts';
import { testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
import { hareketYaz } from './sorgular.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4298: bu dosya geçiş öncesi (eski kontrol modelli) emrin davranışını sınar; yeni emir 'rota' açılır.
testAcilisKontrolModeli('eski');

// 1476-C: çok katmanlı emirde alt düğümün adımı statüsünü ve çıktısını düğümün malzemesi ve rotadaki op numarasıyla alır; düğümün son
// adımı alt parçayı verir, tüketen üst adım alt parçayı kök başına adediyle tüketir (1482 a).
// Senaryo: kök URUN; alt düğüm 0.1 ALT (kök başına 2). ALT: OP1010 (rotada 10, HM2 x1), OP1020 (rotada 20, son). URUN: OP10 (HM1 x0.5,
// ALT'ı tüketir), OP20 (son). 10 adet.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'] };

describe('stok: çok katmanlı emir (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let projeId = 0;
  let sira = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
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
  async function kart(tur: 'hammadde' | 'yarimamul' | 'mamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['SDG-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'SDG-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`sdg-dnm-${sira}`, tur, sira, JSON.stringify({ id: `sdg-dnm-${sira}`, com: { ad: `Düğüm deneme ${sira}`, birim: 'adet' } }), kisiler.get('yonetici')],
    ))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`SGM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`SGI${sira}`, `Deneme istasyon ${sira}`, im!.id]);
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist!.id]);
    const makine = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SGK-${ist!.id}`, 'Tezgah', ist!.id]);
    return { id: ist!.id, makine: makine!.id };
  }
  const konumu = async (istasyonId: number): Promise<number> => (await o().vt.tx((db) => sorgular.istasyonKonumu(db, istasyonId)))!;
  const kabulKonumu = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const malKabul = async (malzemeId: number, miktar: string): Promise<void> => {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  async function teslimEt(g: Record<string, unknown>): Promise<void> {
    const t = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', { statuId: null, not: null, kaynakKimligi: randomUUID(), ...g });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const al = await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: g.miktar });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
  }
  const statu = async (ad: string): Promise<number> => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('DNM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [ad, `dugum-${randomBytes(4).toString('hex')}`]))!.id;
  const revizyon = async (malzemeId: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
    `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
     SELECT $1, 'yarimamul', 'ZZ', 'iptal', p.id, p.id, now() FROM (SELECT min(id) AS id FROM kisi) p RETURNING id`, [malzemeId]))!.id;

  interface Kurulum { e: number; ie: Record<number, number>; urun: number; alt: number; hm1: number; hm2: number; ist: { a: number; b: number; c: number }; s: { kok: number; alt: number } }
  async function kur(urunTuru: 'yarimamul' | 'mamul' = 'yarimamul'): Promise<Kurulum> {
    const [urun, alt, hm1, hm2] = [await kart(urunTuru), await kart(urunTuru), await kart('hammadde'), await kart('hammadde')];
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`SGT${String(++sira)}`]))!.id;
    const bekle = (opNo: number) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null });
    const adim = (s: number, opNo: number, makine: number, ek: Partial<IsEmriGirdisi>): IsEmriGirdisi => ({
      sira: s, opNo, ad: `Adım ${opNo}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [], ...ek,
    });
    const rev = await revizyon(urun);
    const patlatma = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO rota_patlatma (kok_malzeme_id, kok_rota_revizyonu_id, ozet, kisi_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [urun, rev, `deneme-${randomBytes(4).toString('hex')}`, kisiler.get('yonetici')]))!.id;
    const altDugum = (kaynakOpNo: number) => ({ dugum: { ad: '0.1', malzemeNo: alt, kaynakOpNo, birimCarpani: '2' } });
    const kokDugum = (kaynakOpNo: number) => ({ dugum: { ad: '0', malzemeNo: urun, kaynakOpNo, birimCarpani: '1' } });
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    // Taslak değil: 1476-C sonrası çok katmanlı emir doğrudan planlı açılabilir.
    const { uretimEmriId: e } = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: urun, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, patlatmaId: patlatma, isEmirleri: [
        adim(1, 1010, b.makine, { dal: 'K1', adetCarpani: 2, onculler: [], bilesenler: [{ malzemeNo: hm2, miktar: '1' }], ...altDugum(10) }),
        adim(2, 1020, b.makine, { dal: 'K1', adetCarpani: 2, onculler: [bekle(1010)], ...altDugum(20) }),
        adim(3, 10, c.makine, { onculler: [bekle(1020)], bilesenler: [{ malzemeNo: hm1, miktar: '0.5' }], ...kokDugum(10) }),
        adim(4, 20, c.makine, { onculler: [bekle(10)], ...kokDugum(20) }),
      ],
    }));
    const ie = Object.fromEntries((await o().vt.sorgu<{ id: number; op_no: number }>('SELECT id, op_no FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [e])).map((x) => [x.op_no, x.id]));
    const s = { kok: await statu('URUN OP 10'), alt: await statu('ALT OP 10') };
    // Çözücü Reçete ve Rota'nın yerine geçer: kök adım emrin revizyonuyla (emir verilir), alt düğüm adımı kendi malzemesi ve rotadaki
    // numarasıyla ve emirle sorulmalı (1558 a: donmuş revizyon emrin patlatmasındadır); başka her soru statüsüz.
    adimStatusuCozucusuKaydet(async (_db, g) => {
      if (g.malzemeNo === urun && g.opNo === 10 && g.uretimEmriId === e) return s.kok;
      if (g.malzemeNo === alt && g.opNo === 10 && g.uretimEmriId === e) return s.alt;
      return null;
    });
    return { e, ie, urun, alt, hm1, hm2, ist: { a: a.id, b: b.id, c: c.id }, s };
  }
  const sayim = (k: Kurulum, opNo: number, istasyonId: number, fark: string) =>
    o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: k.e, isEmriId: k.ie[opNo]!, istasyonId, kisiId: kisiler.get('operator')!, fark }));
  const bakiye = async (malzemeId: number, istasyonId: number, statuId: number | null): Promise<number> =>
    Number((await o().vt.tek<{ m: string }>(
      'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT DISTINCT FROM $3',
      [malzemeId, await konumu(istasyonId), statuId]))!.m);
  const eksiSatir = async (k: Kurulum): Promise<number> => Number((await o().vt.tek<{ n: string }>(
    'SELECT count(*)::text AS n FROM stok_bakiye WHERE malzeme_id = ANY($1) AND miktar < 0', [[k.urun, k.alt, k.hm1, k.hm2]]))!.n);

  before(async () => {
    ortam = await testVeritabaniKur('stok_dugumlu');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.DUGUM', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol, rol);
    adimCiktisiCozucusuKaydet(async () => null);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); await ortam?.kaldir(); });

  test('izinli: alt düğüm kendi statüsüyle işler, son adımı alt parçayı verir; tüketen kök adım alt parçayı kök başına 2 adetle tüketir; emir eksisiz biter', async () => {
    const k = await kur();
    await malKabul(k.hm2, '20');
    await teslimEt({ malzemeId: k.hm2, miktar: '20', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: k.ist.b } });
    assert.equal((await sayim(k, 1010, k.ist.b, '20')).uyari, null);
    assert.equal(await bakiye(k.hm2, k.ist.b, k.s.alt), 20, 'alt düğüm adımı statüsünü ALT rotasındaki OP 10\'dan alır');
    assert.equal((await sayim(k, 1020, k.ist.b, '20')).uyari, null);
    assert.deepEqual([await bakiye(k.hm2, k.ist.b, k.s.alt), await bakiye(k.alt, k.ist.b, null)], [0, 20], 'düğümün son adımı ALT parçasını girer');

    await malKabul(k.hm1, '5');
    await teslimEt({ malzemeId: k.hm1, miktar: '5', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: k.ist.c } });
    await teslimEt({ malzemeId: k.alt, miktar: '20', kaynak: { istasyonId: k.ist.b }, hedef: { istasyonId: k.ist.c } });
    assert.equal((await sayim(k, 10, k.ist.c, '10')).uyari, null);
    assert.deepEqual(
      [await bakiye(k.alt, k.ist.c, null), await bakiye(k.hm1, k.ist.c, null), await bakiye(k.urun, k.ist.c, k.s.kok)], [0, 0, 10],
      'tüketen adım 20 ALT ve 5 HM1 tüketir, ürün kendi statüsüne girer',
    );
    assert.equal((await sayim(k, 20, k.ist.c, '10')).uyari, null);
    assert.deepEqual([await bakiye(k.urun, k.ist.c, k.s.kok), await bakiye(k.urun, k.ist.c, null)], [0, 10]);
    assert.equal(await eksiSatir(k), 0);

    // Düzeltme geri alır: ürün statüden düşer, ALT ve HM1 geri gelir.
    await sayim(k, 20, k.ist.c, '-10');
    await sayim(k, 10, k.ist.c, '-4');
    assert.deepEqual([await bakiye(k.alt, k.ist.c, null), await bakiye(k.hm1, k.ist.c, null), await bakiye(k.urun, k.ist.c, k.s.kok)], [8, 2, 6]);
  });

  // 5702 K9: ürünün numarası alt parçalarının etiketindedir; alt parçanınki kendi ham maddesinden gelir, kök adımın ham maddesinden değil.
  test('çok katmanlı emrin etiketinde ürün alt parçaya yollar, alt parça kendi ham maddesinin lotunu yazar', async () => {
    const k = await kur();
    const lot = async (malzemeId: number, miktar: string, istasyonId: number): Promise<number> => {
      await malKabul(malzemeId, miktar);
      const partiId = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [malzemeId]))!.id;
      await teslimEt({ malzemeId, miktar, partiId, kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId }, uretimEmriId: k.e });
      return partiId;
    };
    await lot(k.hm1, '5', k.ist.c);
    const hm2 = await lot(k.hm2, '20', k.ist.b);
    await sayim(k, 1010, k.ist.b, '20');
    const p = { statuId: null, partiId: null, uretimEmriId: k.e };
    const l = await o().vt.tx((db) => etiketHammaddeleri(db, [{ ...p, malzemeId: k.urun }, { ...p, malzemeId: k.alt }, { ...p, malzemeId: k.hm2, statuId: k.s.alt }]));
    assert.deepEqual(l.map((h) => [hammaddeHali(h), h.lotlar.map((x) => x.partiId)]), [['alt_parca', []], ['tek', [hm2]], ['tek', [hm2]]]);
  });

  // 4304: hatalı parça kolu (alt düğüm ortasındaki adımdan) üstün patlatması ve düğümleriyle açılır: kol adımı üstteki adımla aynı statüye
  // çözülür (alt parçanın rotası ve kaynak op), malzeme ihtiyacı kol + üst toplamı değişmez. Kol burada uretim-emirleri'nin açtığı biçimde
  // elle kurulur (açılış uretim-emirleri hatalı parça testinde sınanır).
  test('izinli (4304): kol alt düğüm adımı üstteki adımın statüsüyle çözülür; malzeme ihtiyacı toplamı değişmez', async () => {
    const k = await kur();
    const kol = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no, kaynak_rota_revizyonu_id, patlatma_id, durum, ust_emir_id, bolunme_sira, birlesme_op_no, proje_id)
       SELECT parca_no, parca_ad, 4, acan_id, malzeme_no, kaynak_rota_revizyonu_id, patlatma_id, 'planli', id, 1, 1020, proje_id FROM uretim_emri WHERE id = $1 RETURNING id`, [k.e]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 6 WHERE id = $1', [k.e]);
    const kolAdimi = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, makine_id, bagimlilik, dugum, dugum_malzeme_id, kaynak_op_no, birim_carpani)
       SELECT $2, 1, op_no, operasyon_tipi_id, ad, makine_id, bagimlilik, dugum, dugum_malzeme_id, kaynak_op_no, birim_carpani FROM uretim_emirleri_is_emri WHERE id = $1 RETURNING id`,
      [k.ie[1010], kol]))!.id;
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id, dal, adet_carpani) VALUES ($1, 'K1', 2)", [kolAdimi]);
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar, fire_yuzde) VALUES ($1, $2, 1, 0)', [kolAdimi, k.hm2]);
    // Çözücü kolu üstün patlatmasıyla çözer (Reçete ve Rota emrin patlatmasındaki donmuş revizyonu okur).
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === k.alt && g.opNo === 10 && (g.uretimEmriId === k.e || g.uretimEmriId === kol) ? k.s.alt : null));
    assert.equal(await o().vt.tx((db) => adimStatusu!(db, { malzemeNo: k.urun, opNo: 1010, uretimEmriId: kol })), k.s.alt, 'kol adımı ALT rotasının OP 10 statüsünde');
    const ihtiyac = async (e: number) => (await o().vt.tx((db) => emirMalzemeIhtiyaci(db, e)))?.filter((m) => m.malzemeNo === k.hm2).map((m) => Number(m.brut)) ?? [];
    assert.equal([...await ihtiyac(k.e), ...await ihtiyac(kol)].reduce((x, y) => x + y, 0), 20, 'kol + üst ihtiyacı bölmeden önceki 20');
  });

  // 4335: birleşmeli kolun son adımı emrin son adımı değildir. Kol uretim-emirleri'nin açtığı biçimde (üstün patlatması, kopya adımlar
  // düğümleriyle, dal satırı, kol içi öncül) elle kurulur; kol 4, üst 6 adet.
  // ust verilirse kol o koldan açılır (iç içe kol); adetler: kol, üstün kalanı.
  const kurulumKollari = new Set<number>();
  async function kolAc(k: Kurulum, birlesmeOpNo: number, opNolari: number[], ust = k.e, adet: [number, number] = [4, 6]): Promise<{ kol: number; ie: Record<number, number> }> {
    const kol = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no, kaynak_rota_revizyonu_id, patlatma_id, durum, ust_emir_id, bolunme_sira, birlesme_op_no, proje_id)
       SELECT parca_no, parca_ad, $3, acan_id, malzeme_no, kaynak_rota_revizyonu_id, patlatma_id, 'planli', id, 1, $2, proje_id FROM uretim_emri WHERE id = $1 RETURNING id`, [ust, birlesmeOpNo, adet[0]]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = $2 WHERE id = $1', [ust, adet[1]]);
    if (ust === k.e) kurulumKollari.clear();
    kurulumKollari.add(kol);
    const ie: Record<number, number> = {};
    for (const [i, opNo] of opNolari.entries()) {
      ie[opNo] = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, makine_id, bagimlilik, dugum, dugum_malzeme_id, kaynak_op_no, birim_carpani)
         SELECT $2, $3, op_no, operasyon_tipi_id, ad, makine_id, bagimlilik, dugum, dugum_malzeme_id, kaynak_op_no, birim_carpani FROM uretim_emirleri_is_emri WHERE id = $1 RETURNING id`,
        [k.ie[opNo], kol, i + 1]))!.id;
      await o().sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id, dal, adet_carpani) VALUES ($1, 'K1', 2)", [ie[opNo]]);
      if (i === 0) await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar, fire_yuzde) VALUES ($1, $2, 1, 0)', [ie[opNo], k.hm2]);
      else await o().sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_onculu (is_emri_id, oncul_is_emri_id, tur) VALUES ($1, $2, 'bekleyen')", [ie[opNo], ie[opNolari[i - 1]!]]);
    }
    adimStatusuCozucusuKaydet(async (_db, g) => {
      if (g.uretimEmriId !== k.e && !kurulumKollari.has(g.uretimEmriId ?? 0)) return null;
      if (g.malzemeNo === k.urun && g.opNo === 10) return k.s.kok;
      return g.malzemeNo === k.alt && g.opNo === 10 ? k.s.alt : null;
    });
    return { kol, ie };
  }
  const kolSayim = (kol: number, isEmriId: number, istasyonId: number, fark: string) =>
    o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: kol, isEmriId, istasyonId, kisiId: kisiler.get('operator')!, fark }));
  const birles = (k: Kurulum, kol: number, hedef = k.e) => o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: kol, hedefEmirId: hedef, kisiId: kisiler.get('yonetici')! }));
  const birlesmisYaz = (kol: number, hedef: number) => o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [kol, hedef]);
  async function hm2Teslim(k: Kurulum, istasyonId: number, miktar: string): Promise<void> {
    await malKabul(k.hm2, miktar);
    await teslimEt({ malzemeId: k.hm2, miktar, kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId } });
  }

  test('izinli (4335 b, c): kolun son adımı (birleşme aynı düğümde) alt parçanın statüsüne çevirir, ürün girmez; eksi sayım aynı statüden düşer; ALT üstün düğüm sonunda tek kez', async () => {
    const k = await kur();
    const { kol, ie } = await kolAc(k, 1020, [1010]);
    await hm2Teslim(k, k.ist.b, '20');
    assert.equal((await kolSayim(kol, ie[1010]!, k.ist.b, '8')).uyari, null);
    assert.deepEqual([await bakiye(k.hm2, k.ist.b, k.s.alt), await bakiye(k.urun, k.ist.b, null), await bakiye(k.alt, k.ist.b, null)], [8, 0, 0],
      'kolun son adımı ALT rotasının OP 10 statüsüne çevirir; ürün ve ALT girmez');
    await kolSayim(kol, ie[1010]!, k.ist.b, '-3');
    assert.deepEqual([await bakiye(k.hm2, k.ist.b, k.s.alt), await bakiye(k.hm2, k.ist.b, null), await bakiye(k.urun, k.ist.b, null)], [5, 15, 0],
      'c: eksi sayım aynı statüden HM2\'ye döner, ürüne dokunmaz');
    await kolSayim(kol, ie[1010]!, k.ist.b, '3');
    await birles(k, kol);
    assert.equal((await sayim(k, 1010, k.ist.b, '12')).uyari, null);
    assert.equal((await sayim(k, 1020, k.ist.b, '20')).uyari, null);
    assert.deepEqual([await bakiye(k.hm2, k.ist.b, k.s.alt), await bakiye(k.alt, k.ist.b, null), await bakiye(k.urun, k.ist.b, null)], [0, 20, 0], 'b: ALT tek kez, 20');
    assert.equal(await eksiSatir(k), 0);
  });

  test('izinli (4335 b2): kolun son adımı düğüm sonuysa (birleşme kökte) ALT girer, ürün girmez', async () => {
    const k = await kur();
    const { kol, ie } = await kolAc(k, 10, [1010, 1020]);
    await hm2Teslim(k, k.ist.b, '20');
    await kolSayim(kol, ie[1010]!, k.ist.b, '8');
    assert.equal((await kolSayim(kol, ie[1020]!, k.ist.b, '8')).uyari, null);
    assert.deepEqual([await bakiye(k.alt, k.ist.b, null), await bakiye(k.urun, k.ist.b, null), await bakiye(k.hm2, k.ist.b, k.s.alt)], [8, 0, 0]);
    assert.equal(await eksiSatir(k), 0);
  });

  // 4335 D2 (Risk 1, 2): kolun ürettiği ALT kolun partisindedir; üst yalnız BİRLEŞMİŞ kolunkini tüketir, geri alma kolun partisine iade eder.
  test('izinli (4335 D2): üstün kök adımı birleşmiş kolun ALT partisini tüketir, açık kolunkini tüketmez; geri alma kolun partisine iade eder', async () => {
    const k = await kur();
    const { kol, ie } = await kolAc(k, 10, [1010, 1020]);
    await hm2Teslim(k, k.ist.b, '20');
    await kolSayim(kol, ie[1010]!, k.ist.b, '8');
    await kolSayim(kol, ie[1020]!, k.ist.b, '8');
    await sayim(k, 1010, k.ist.b, '12');
    await sayim(k, 1020, k.ist.b, '12');
    await malKabul(k.hm1, '5');
    await teslimEt({ malzemeId: k.hm1, miktar: '5', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: k.ist.c } });
    // ALT iki partidedir (kolun ve üstün); teslim parti başına.
    for (const m of ['8', '12']) await teslimEt({ malzemeId: k.alt, miktar: m, kaynak: { istasyonId: k.ist.b }, hedef: { istasyonId: k.ist.c } });
    const kolunAlti = async (): Promise<number> => Number((await o().vt.tek<{ m: string }>(
      `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND p.uretim_emri_id = $3`, [k.alt, await konumu(k.ist.c), kol]))!.m);
    await assert.rejects(sayim(k, 10, k.ist.c, '10'), /yetmiyor; 8 eksik/, 'açık kolun ALT partisi üstün sarfına girmez');
    assert.equal(await kolunAlti(), 8);
    await birlesmisYaz(kol, k.e);
    await birles(k, kol);
    assert.equal((await sayim(k, 10, k.ist.c, '10')).uyari, null);
    assert.deepEqual([await bakiye(k.alt, k.ist.c, null), await kolunAlti(), await bakiye(k.urun, k.ist.c, k.s.kok)], [0, 0, 10]);
    assert.equal(await eksiSatir(k), 0);
    await sayim(k, 10, k.ist.c, '-10');
    assert.deepEqual([await bakiye(k.alt, k.ist.c, null), await kolunAlti()], [20, 8], 'geri alma kolun partisine 8 iade eder');
  });

  // Test bakışı: iç içe kol (K2, K1'in kolu; K2 -> K1 -> üst). Üstün kök adımı K2'nin ALT partisini de emrinki sayar.
  test('izinli (4335 D2): iç içe kol K2 -> K1 -> üst birleşince üstün kök adımı K2 ve K1\'in ALT partilerini tüketir; eksi yok', async () => {
    const k = await kur();
    const k1 = await kolAc(k, 10, [1010, 1020]);
    const k2 = await kolAc(k, 10, [1010, 1020], k1.kol, [2, 2]);
    await hm2Teslim(k, k.ist.b, '20');
    for (const [e, ie, m] of [[k2.kol, k2.ie, '4'], [k1.kol, k1.ie, '4']] as const) {
      await kolSayim(e, ie[1010]!, k.ist.b, m);
      assert.equal((await kolSayim(e, ie[1020]!, k.ist.b, m)).uyari, null);
    }
    await sayim(k, 1010, k.ist.b, '12');
    await sayim(k, 1020, k.ist.b, '12');
    await malKabul(k.hm1, '5');
    await teslimEt({ malzemeId: k.hm1, miktar: '5', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: k.ist.c } });
    for (const m of ['4', '4', '12']) await teslimEt({ malzemeId: k.alt, miktar: m, kaynak: { istasyonId: k.ist.b }, hedef: { istasyonId: k.ist.c } });
    await birlesmisYaz(k2.kol, k1.kol);
    await birles(k, k2.kol, k1.kol);
    await birlesmisYaz(k1.kol, k.e);
    await birles(k, k1.kol);
    assert.equal((await sayim(k, 10, k.ist.c, '10')).uyari, null);
    assert.deepEqual([await bakiye(k.alt, k.ist.c, null), await bakiye(k.urun, k.ist.c, k.s.kok)], [0, 10]);
    assert.equal(await eksiSatir(k), 0);
  });

  // 4337 (Risk n1): sarf birleşmiş kolun partisini üstünkü sayar (4335 D2); Teslim al, nereden, akış özeti, hazırlık ve başlatma uyarısı da
  // aynı kümeyi okur. Açık kolunki sayılmaz.
  test('izinli (4337): birleşmiş kolun ALT partisi Teslim al, nereden ve başlatma yerlerinde üstün sayılır, oradan alınır; açık kolunki sayılmaz', async () => {
    const k = await kur();
    const { kol, ie } = await kolAc(k, 10, [1010, 1020]);
    await hm2Teslim(k, k.ist.b, '20');
    await kolSayim(kol, ie[1010]!, k.ist.b, '8');
    await kolSayim(kol, ie[1020]!, k.ist.b, '8');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 12 WHERE uretim_emri_id = $1 AND op_no IN (1010, 1020)", [k.e]);
    const b = await konumu(k.ist.b);
    const c = await o().vt.tx((db) => istasyonKonumuBul(db, k.ist.c, 'istasyonId'));
    const operator = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    const adim = { isEmriId: k.ie[10]!, uretimEmriId: k.e, istasyonId: k.ist.c };
    const gorunum = () => o().vt.tx(async (db) => {
      const m = (await isMalzemeleri(db, operator, k.ist.c)).isler.find((x) => x.uretimEmriId === k.e && x.opNo === 10)?.malzemeler.find((x) => x.malzemeId === k.alt);
      const h = (await uretimHazirligi(db, operator, { uretimEmriId: k.e, istasyonId: k.ist.c })).eksikler.find((x) => x.malzemeId === k.alt);
      return {
        istasyonda: m?.istasyonda, yerler: m?.yerler.map((y) => [y.konumId, y.buEmrin, y.miktar]),
        nereden: (await adimNeredenYerleri(db, adim, { malzemeId: k.alt, statuId: null })).filter((y) => y.serbest !== null).map((y) => [y.konum.id, y.serbest]),
        baslatma: h === undefined ? null : h.yerler.map((y) => [y.konumId, y.miktar]),
      };
    });
    const al = () => o().vt.tx((db) => isMalzemesiIste(db, operator, {
      istasyonId: k.ist.c, uretimEmriId: k.e, opNo: 10, malzemeId: k.alt, kaynakKonumId: b, buEmrin: true, kaynakKimligi: randomUUID(),
    }));
    assert.deepEqual(await gorunum(), { istasyonda: '0', yerler: [], nereden: [], baslatma: null }, 'açık kolun partisi üstün görünümüne girmez');
    await assert.rejects(al(), /serbest malzeme yok/, 'açık kolun partisi üste alınmaz');
    await birlesmisYaz(kol, k.e);
    await birles(k, kol);
    // 4369: birleşmiş kolun öncül istasyonda (B) bıraktığı parça başlatmada eksik sayılmaz, sayım oradan düşer; açık koldayken sayılmıyordu.
    assert.deepEqual(await gorunum(), { istasyonda: '0', yerler: [[b, true, '8']], nereden: [[b, '8']], baslatma: null });
    await teslimEt({ malzemeId: k.alt, miktar: '4', kaynak: { istasyonId: k.ist.b }, hedef: { istasyonId: k.ist.c } });
    assert.deepEqual(await gorunum(), { istasyonda: '4', yerler: [[b, true, '4']], nereden: [[c, '4'], [b, '4']], baslatma: null });
    await al();
    assert.deepEqual([await bakiye(k.alt, k.ist.b, null), await bakiye(k.alt, k.ist.c, null)], [0, 8], 'ekranın "bu emrin" dediği yer alınır');
    assert.equal(await eksiSatir(k), 0);
  });

  // 4868: istasyondaki sayı birleşmiş kolu saydığı için yoldaki de sayar; yoksa yoldayken istenen parça gelince fazla çıkar.
  test('izinli (4868): birleşmiş kolun yoldaki partisi üstün istenecek sayısından düşer; açık kolunki düşmez', async () => {
    const k = await kur();
    const { kol, ie } = await kolAc(k, 10, [1010, 1020]);
    await hm2Teslim(k, k.ist.b, '20');
    await kolSayim(kol, ie[1010]!, k.ist.b, '8');
    await kolSayim(kol, ie[1020]!, k.ist.b, '8');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 12 WHERE uretim_emri_id = $1 AND op_no IN (1010, 1020)", [k.e]);
    const operator = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    const oku = async () => {
      const m = (await o().vt.tx((db) => isMalzemeleri(db, operator, k.ist.c))).isler.find((x) => x.uretimEmriId === k.e && x.opNo === 10)!.malzemeler.find((x) => x.malzemeId === k.alt)!;
      return [m.istasyonda, m.yolda ?? null];
    };
    const t = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', { malzemeId: k.alt, miktar: '5', statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { istasyonId: k.ist.b }, hedef: { istasyonId: k.ist.c } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal(t.govde.teslim.uretimEmriId, null, 'sepetten gönderim emri yazmaz; emir partiden bilinir');
    assert.deepEqual(await oku(), ['0', null], 'açık kolun yoldaki partisi üstün değildir');
    await birlesmisYaz(kol, k.e);
    await birles(k, kol);
    assert.deepEqual(await oku(), ['0', '5']);
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '5' })).durum, 200);
    assert.deepEqual(await oku(), ['5', null], 'gelince yoldaki istasyondakine geçer');
  });

  test('izinli (4337): hazırlık, başlatma uyarısı ve akış özeti birleşmiş kolun partisindeki rota girdisini sayar; açık kolunkini saymaz', async () => {
    const k = await kur();
    const c = await o().vt.tx((db) => istasyonKonumuBul(db, k.ist.c, 'istasyonId'));
    const { kol } = await kolAc(k, 10, [1010, 1020]);
    // Rota girdisi (HM1) kolun partisinde istasyonda (stok servisinin yazdığı biçimde elle): üstün kök adımı (10 x 0.5) yeter.
    await o().vt.tx(async (db) => {
      const kisiId = kisiler.get('yonetici')!;
      const parti = await uretimPartisi(db, { malzemeId: k.hm1, uretimEmriId: kol, refakatPartisiId: null, kisiId });
      await hareketYaz(db, hareket({ tur: 'giris', malzemeId: k.hm1, miktar: '5', kisiId, partiId: parti, partiSecimi: 'giris', hedefKonumId: c,
        hedefKaliteDurumu: 'serbest', girisKaynagi: 'uretim', uretimEmriId: kol, aciklama: 'Deneme kol partisi' }));
      await bakiyeDegistir(db, { malzemeId: k.hm1, konumId: c, partiId: parti, statuId: null, kaliteDurumu: 'serbest', fark: 5000n });
    });
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 12 WHERE uretim_emri_id = $1 AND op_no IN (1010, 1020)", [k.e]);
    const operator = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    const gorunum = () => o().vt.tx(async (db) => ({
      hazirlik: (await isEmriMalzemeHazirliklari(db, [k.ie[10]!])).get(k.ie[10]!)?.durum,
      eksik: (await uretimHazirligi(db, operator, { uretimEmriId: k.e, istasyonId: k.ist.c })).eksikler.map((e) => e.malzemeId),
      ozet: (await adimYerOzetleri(db, [{ isEmriId: k.ie[10]!, uretimEmriId: k.e, istasyonId: k.ist.c }])).get(k.ie[10]!)?.nereden?.id ?? null,
    }));
    assert.deepEqual(await gorunum(), { hazirlik: 'yok', eksik: [k.hm1], ozet: null }, 'açık kolun partisi üstün hazırlığına girmez');
    await birlesmisYaz(kol, k.e);
    await birles(k, kol);
    assert.deepEqual(await gorunum(), { hazirlik: 'tamam', eksik: [], ozet: c });
  });

  test('izinli (4335 z3): kolun son adımı başka istasyonda sayılırsa parça orada kalır; teslimle gelince üstün birleşme adımı eksisiz tüketir', async () => {
    const k = await kur();
    const { kol, ie } = await kolAc(k, 1020, [1010]);
    await hm2Teslim(k, k.ist.a, '8');
    await hm2Teslim(k, k.ist.b, '12');
    await kolSayim(kol, ie[1010]!, k.ist.a, '8');
    assert.deepEqual([await bakiye(k.hm2, k.ist.a, k.s.alt), await bakiye(k.urun, k.ist.a, null)], [8, 0]);
    await birles(k, kol);
    await sayim(k, 1010, k.ist.b, '12');
    await teslimEt({ malzemeId: k.hm2, miktar: '8', statuId: k.s.alt, kaynak: { istasyonId: k.ist.a }, hedef: { istasyonId: k.ist.b } });
    assert.equal((await sayim(k, 1020, k.ist.b, '20')).uyari, null);
    assert.deepEqual([await bakiye(k.hm2, k.ist.a, k.s.alt), await bakiye(k.hm2, k.ist.b, k.s.alt), await bakiye(k.alt, k.ist.b, null)], [0, 0, 20]);
    assert.equal(await eksiSatir(k), 0);
  });

  // 4298 D0: doğrudan sevk bayrağı yeni sütun; var olan ve bugünkü hareketler doğrudan sevk değildir.
  test('kısıt (4298 D0): stok hareketi doğrudan sevk bayrağı varsayılan false', async () => {
    const hm = await kart('hammadde');
    await malKabul(hm, '1');
    const satirlar = await o().sahip.sorgu<{ d: boolean }>('SELECT dogrudan_sevk AS d FROM stok_hareketi WHERE malzeme_id = $1', [hm]);
    assert.deepEqual(satirlar.map((x) => x.d), [false]);
  });

  test('izinli: malzeme ihtiyacı alt düğümün hammaddesini kök başına adetle sayar', async () => {
    const k = await kur();
    const ihtiyac = await o().vt.tx((db) => emirMalzemeIhtiyaci(db, k.e));
    assert.deepEqual(ihtiyac?.map((m) => [m.opNo, m.malzemeNo, m.brut]), [[10, k.hm1, '5.0000'], [1010, k.hm2, '20.0000']]);
  });

  test('5689: emrin içinde üretilen mamul alt parça depodan istenmez; stoktan karşılanan mamul istenir', async () => {
    const k = await kur('mamul');
    const stoktan = await kart('mamul');
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT $1, unnest($2::int[]), 2', [k.ie[10], [k.alt, stoktan]]);
    const adimlar = await o().vt.tx(async (db) => emirMalzemeAdimlari(db, await acikEmirKimlikleri(db, k.e)));
    assert.deepEqual(adimlar.map((a) => [a.girdi.opNo, a.girdi.malzemeler.map((m) => m.malzemeId).sort((x, y) => x - y)]), [[10, [k.hm1, stoktan]], [1010, [k.hm2]]]);
  });

  test('reddedilen: çok katmanlı emirde düğümsüz adım, tek katmanlı emirde düğümlü adım açılmaz', async () => {
    const k = await kur();
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const tip = (await o().vt.tek<{ id: number }>('SELECT operasyon_tipi_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [k.ie[10]]))!.id;
    const girdi = (ek: Partial<IsEmriGirdisi>): IsEmriGirdisi => ({
      sira: 1, opNo: 10, ad: 'Adım', operasyonTipiId: tip, kaynak: null, ayarSuresiDk: '10', birimSureDk: '1', terminGun: null,
      bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [], ...ek,
    });
    const { p: patlatma, r: rev } = (await o().vt.tek<{ p: number; r: number }>(
      'SELECT patlatma_id AS p, kaynak_rota_revizyonu_id AS r FROM uretim_emri WHERE id = $1', [k.e]))!;
    await assert.rejects(o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: k.urun, adet: 1, teslim: null, kaynakRotaRevizyonId: rev, patlatmaId: patlatma, isEmirleri: [girdi({})],
    })), /düğüm bilgisi/);
    await assert.rejects(o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: k.urun, adet: 1, teslim: null, kaynakRotaRevizyonId: rev,
      isEmirleri: [girdi({ dugum: { ad: '0', malzemeNo: k.urun, kaynakOpNo: 10, birimCarpani: '1' } })],
    })), /düğüm bilgisi/);
  });

  test('5019 K7: çok katmanlı emir partilere dağıtılmaz; alt parça üstte bitmişken kök adımdan açılan kol onu yalnız bir kez tüketir', async () => {
    const k = await kur();
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [k.e]))!.surum;
    const c = await istek<{ mesaj: string }>('planlama_proje', 'POST', `/adimli-emirler/${String(k.e)}/partilere-dagit`, { surum, partiler: [{ adet: 6 }, { adet: 4 }] });
    assert.equal(c.durum, 409);
    assert.match(c.govde.mesaj, /Çok katmanlı emir bölünmez/);

    await malKabul(k.hm2, '20');
    await teslimEt({ malzemeId: k.hm2, miktar: '20', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: k.ist.b } });
    await sayim(k, 1010, k.ist.b, '20');
    await sayim(k, 1020, k.ist.b, '20');
    await teslimEt({ malzemeId: k.alt, miktar: '20', kaynak: { istasyonId: k.ist.b }, hedef: { istasyonId: k.ist.c } });
    await malKabul(k.hm1, '5');
    await teslimEt({ malzemeId: k.hm1, miktar: '5', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: k.ist.c } });
    const { kol, ie } = await kolAc(k, 20, [10]);
    await o().sahip.sorgu('UPDATE uretim_emri SET bolunme_sira = 3 WHERE id = $1', [kol]);
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri_dali WHERE is_emri_id = $1', [ie[10]]);
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id) VALUES ($1)', [ie[10]]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2, miktar = 0.5 WHERE is_emri_id = $1", [ie[10], k.hm1]);
    assert.equal((await kolSayim(kol, ie[10]!, k.ist.c, '4')).uyari, null);
    assert.deepEqual([await bakiye(k.alt, k.ist.c, null), await bakiye(k.hm1, k.ist.c, null), await bakiye(k.urun, k.ist.c, k.s.kok)], [12, 3, 4]);
    assert.equal((await sayim(k, 10, k.ist.c, '6')).uyari, null);
    assert.deepEqual([await bakiye(k.alt, k.ist.c, null), await bakiye(k.hm1, k.ist.c, null), await bakiye(k.urun, k.ist.c, k.s.kok)], [0, 0, 10]);
    assert.equal(await eksiSatir(k), 0);
  });

  test('4772: alt düğümün kalanı düğüm çarpanıyla bir kez çarpılır; dal çarpanı yazılmamış emirde düğümünkinden, kesirlide yukarı yuvarlanır', async () => {
    const k = await kur();
    const operator = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    const kalan = async () => (await o().vt.tx((db) => isMalzemeleri(db, operator, k.ist.b))).isler.find((x) => x.uretimEmriId === k.e && x.opNo === 1010)?.kalanAdet;
    assert.equal(await kalan(), 20);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_dali SET adet_carpani = NULL WHERE is_emri_id = $1', [k.ie[1010]]);
    assert.equal(await kalan(), 20);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET birim_carpani = 1.5 WHERE id = $1', [k.ie[1010]]);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 3 WHERE id = $1', [k.e]);
    assert.equal(await kalan(), 5);
  });

  // İki adım da aynı istasyondadır; OP1020 parçanın hâlini değiştirmez.
  test('4852: alt düğümün hâl değiştirmeyen adımı kendi sağlamını ve yalnız önceki adımdan geçeni sayar', async () => {
    const k = await kur();
    await hm2Teslim(k, k.ist.b, '20');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE id = $1", [k.ie[1020]]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri_onculu SET tur = 'akisli', devir_adedi = 1 WHERE is_emri_id = $1", [k.ie[1020]]);
    const [y, operator] = await o().vt.tx(async (db) => [(await kullaniciYukle(db, kisiler.get('yonetici')!))!, (await kullaniciYukle(db, kisiler.get('operator')!))!] as const);
    const say = async (op: number, adet: number) => {
      const makine = (await o().sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Tezgah', $2) RETURNING id", [`M4852${String(op)}`, k.ist.b]))!.id;
      await o().vt.tx((db) => isEmriKaynagiYaz(db, y, k.ie[op]!, { tur: 'makine', id: makine }));
      await o().vt.tx((db) => emirBaslat(db, y, k.e, undefined, undefined, k.ie[op]!, { refakatPartisiId: null, gerekce: 'ORN gerekce' }));
      await o().vt.tx((db) => emirSayim(db, y, k.e, { tur: 'saglam', adet }, { ilkParca: 'gerekmez', isEmriId: k.ie[op]! }));
    };
    await say(1010, 8);
    await say(1020, 3);
    const satirlar = (await o().vt.tx((db) => isMalzemeleri(db, operator, k.ist.b))).isler.filter((x) => x.uretimEmriId === k.e);
    assert.deepEqual(satirlar.map((x) => [x.opNo, ...x.malzemeler.flatMap((m) => [m.malzemeId, m.istasyonda, m.gereken])]), [[1010, k.hm2, '12', '12'], [1020, k.hm2, '5', '17']]);
  });
});
