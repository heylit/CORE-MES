import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { baslatmaKartiCevabi, okutCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { RefakatPartisiCevabi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { teslimEtiketleri } from './disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4404 D5 (Risk k3, k5): terminalde iş malzeme etiketiyle (TS) başlatılınca sunucu etiketi başlatılan emrin refakat kartına çevirir.
// Etiket alınmış, bu istasyona gelmiş ve bu ya da yakın emrin olmalı; dönen kart her zaman başlatılan emrin kartıdır. Veriler ORN-/Deneme.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'] };

describe('4404 malzeme etiketiyle iş başlatma (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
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
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['TSB-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'TSB-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`tsb-dnm-${sira}`, tur, sira, JSON.stringify({ id: `tsb-dnm-${sira}`, com: { ad: `Etiketle başlatma deneme ${sira}` } }), kisiler.get('yonetici')],
    ))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number; im: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`TSM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`TSI${sira}`, `Deneme istasyon ${sira}`, im!.id]);
    const makine = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TSK${sira}`, 'Tezgah', ist!.id]);
    return { id: ist!.id, makine: makine!.id, im: im!.id };
  }
  const malKabul = async (malzemeId: number): Promise<{ id: number; lot_no: string }> => {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar: '10' }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!;
  };
  const kartAc = async (emir: number, lot: string): Promise<number> => {
    const c = await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: emir, lotKodu: `LOT:${lot}` });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.refakat.id;
  };
  // Depo kartla gönderir; alinan verilirse alan istasyon teslim alır.
  const gonder = async (k: Kurulum, refakatPartisiId: number, hedef: number, al: boolean): Promise<{ id: number; no: string }> => {
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const g = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', {
      statuId: null, not: null, kaynakKimligi: randomUUID(), malzemeId: k.hm, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: hedef }, refakatPartisiId,
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    if (al) {
      const c = await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '2' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    return { id: g.govde.teslim.id, no: g.govde.teslim.no };
  };
  const baslat = async (kim: string, kod: string, uretimEmriId: number, isEmriId: number) =>
    istek<{ mesaj?: string }>(kim, 'GET', `/stok/teslimler/baslatma-karti?kod=${encodeURIComponent(kod)}&uretimEmriId=${String(uretimEmriId)}&isEmriId=${String(isEmriId)}`);
  const ileti = async (kod: string, uretimEmriId: number, isEmriId: number, beklenen: RegExp): Promise<void> => {
    const c = await baslat('operator', kod, uretimEmriId, isEmriId);
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.match(JSON.stringify(c.govde), beklenen);
  };

  interface Kurulum { hm: number; a: { id: number; makine: number; im: number }; b: { id: number; makine: number; im: number }; emirAc: (ust?: number, makineler?: [number, number]) => Promise<{ e: number; ie: Record<number, number> }> }
  async function kur(): Promise<Kurulum> {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TST${String(++sira)}`]))!.id;
    const rev = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]))!.id;
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const adim = (s: number, makine: number) => ({
      sira: s, opNo: s * 10, ad: `Adım ${s}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: s === 1 ? [{ malzemeNo: hm, miktar: '1' }] : [],
    });
    // Yakın emir (k5): alt emrin üstü başlatılan emirdir; bağ SQL ile kurulur (bölme ve montaj akışı bu testin konusu değil).
    const emirAc = async (ust?: number, makineler: [number, number] = [a.makine, b.makine]) => {
      const { uretimEmriId: e } = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
        projeId, malzemeNo: mm, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: [adim(1, makineler[0]), adim(2, makineler[1])],
      }));
      if (ust !== undefined) await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = (SELECT count(*) + 1 FROM uretim_emri WHERE ust_emir_id = $1) WHERE id = $2', [ust, e]);
      const ie = Object.fromEntries((await o().vt.sorgu<{ id: number; op_no: number }>('SELECT id, op_no FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [e])).map((x) => [x.op_no, x.id]));
      return { e, ie };
    };
    return { hm, a, b, emirAc };
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_teslim_baslatma');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.TSB', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const [ad, rol] of [['depo', 'depo'], ['operator', 'operator'], ['operator_kisitli', 'operator'], ['planlama_proje', 'planlama_proje']] as const) await kisiEkle(ad, rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  test('alınmış etiket bu istasyonda emrin kartına çevrilir; yoldaki, başka istasyon, başka emir ve kapsam dışı reddedilir', async () => {
    const k = await kur();
    const { e, ie } = await k.emirAc();
    const lot = await malKabul(k.hm);
    const r = await kartAc(e, lot.lot_no);
    const ts = await gonder(k, r, k.a.id, false);
    await ileti(`TS:${String(ts.id)}`, e, ie[10]!, /önce teslim alın/);
    const c = await istek('operator', 'POST', `/stok/teslimler/${String(ts.id)}/teslim-al`, { surum: 1, alinan: '2' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const ok = await baslat('operator', `TS:${String(ts.id)}`, e, ie[10]!);
    assert.equal(ok.durum, 200, JSON.stringify(ok.govde));
    const cevap = baslatmaKartiCevabi.parse(ok.govde);
    assert.equal(cevap.refakatPartisiId, r);
    assert.equal(cevap.teslimNo, ts.no);
    assert.equal(baslatmaKartiCevabi.parse((await baslat('operator', ts.no.toLowerCase(), e, ie[10]!)).govde).refakatPartisiId, r, 'elle yazılan belge no');
    await ileti(`TS:${String(ts.id)}`, e, ie[20]!, /için; bu istasyona gelen etiketi okutun/);
    const baska = await k.emirAc();
    await ileti(`TS:${String(ts.id)}`, baska.e, baska.ie[10]!, /bu iş emrinin değil/);
    await ileti(`RP:${String(r)}`, e, ie[10]!, /Malzeme etiketi değil/);
    await ileti('TS:999999', e, ie[10]!, /bulunamadı/);
    // Kısıtlı operatör başka iş merkezinin kapsamında: A istasyonunda iş başlatamaz.
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('operator_kisitli'), k.b.im]);
    assert.equal((await baslat('operator_kisitli', `TS:${String(ts.id)}`, e, ie[10]!)).durum, 403);
  });

  test('k5: yakın emrin etiketi başlatılan emrin kartını döndürür; emrin iki kartı varsa ve kartı yoksa ileti', async () => {
    const k = await kur();
    const ust = await k.emirAc();
    const alt = await k.emirAc(ust.e);
    const [l1, l2, l3] = [await malKabul(k.hm), await malKabul(k.hm), await malKabul(k.hm)];
    const ustKarti = await kartAc(ust.e, l1.lot_no);
    const altKarti = await kartAc(alt.e, l1.lot_no);
    const ts = await gonder(k, altKarti, k.a.id, true);
    const c = await baslat('operator', `TS:${String(ts.id)}`, ust.e, ust.ie[10]!);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const r = baslatmaKartiCevabi.parse(c.govde).refakatPartisiId;
    assert.equal(r, ustKarti, 'başlatılan emrin kartı');
    assert.notEqual(r, altKarti, 'etiketin kendi emrinin kartı dönmez');
    // Üst emre ikinci lot kartı: alt emrin üçüncü lotla gelen etiketi hiçbir kartla eşleşmez, kart uydurulmaz.
    await kartAc(ust.e, l2.lot_no);
    const ts3 = await gonder(k, await kartAc(alt.e, l3.lot_no), k.a.id, true);
    await ileti(`TS:${String(ts3.id)}`, ust.e, ust.ie[10]!, /2 refakat kartı var/);
    // Kartı olmayan emir: alt emrin etiketiyle başlatılan kartsız üst emir.
    const bosUst = await k.emirAc();
    const bosAlt = await k.emirAc(bosUst.e);
    const ts4 = await gonder(k, await kartAc(bosAlt.e, l1.lot_no), k.a.id, true);
    await ileti(`TS:${String(ts4.id)}`, bosUst.e, bosUst.ie[10]!, /açık refakat kartı yok/);
  });
  test('4475: seçilen adım kayda yazılır, etiket o adımın OP\'sini yazar; başka emrin adımı, yanlış yer ve emirsiz adım reddedilir', async () => {
    const k = await kur();
    // İki adım da A istasyonunda: tahmin ilk adımı bulurdu, seçilen OP 20 kayda geçmeli.
    const { e, ie } = await k.emirAc(undefined, [k.a.makine, k.a.makine]);
    const lot = await malKabul(k.hm);
    const r = await kartAc(e, lot.lot_no);
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const govde = (ek: Record<string, unknown>) => ({ statuId: null, not: null, kaynakKimligi: randomUUID(), malzemeId: k.hm, miktar: '1', kaynak: { konumId: kabul }, ...ek });
    const g = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', govde({ hedef: { istasyonId: k.a.id }, refakatPartisiId: r, uretimEmriId: e, isEmriId: ie[20] }));
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await o().vt.tek<{ is_emri_id: number }>('SELECT is_emri_id FROM stok_teslim WHERE id = $1', [g.govde.teslim.id]))!.is_emri_id, ie[20]);
    const [et] = await o().vt.tx((db) => teslimEtiketleri(db, [g.govde.teslim.id]));
    assert.equal(et!.hedef.opNo, 20, 'etiket seçilen adımı yazar');
    const baska = await k.emirAc();
    const red = async (ek: Record<string, unknown>, beklenen: RegExp): Promise<void> => {
      const c = await istek('depo', 'POST', '/stok/teslimler/gonder', govde(ek));
      assert.equal(c.durum, 400, JSON.stringify(c.govde));
      assert.match(JSON.stringify(c.govde), beklenen);
    };
    await red({ hedef: { istasyonId: k.a.id }, refakatPartisiId: r, uretimEmriId: e, isEmriId: baska.ie[10] }, /bu emrin adımı değil/);
    await red({ hedef: { istasyonId: k.b.id }, refakatPartisiId: r, uretimEmriId: e, isEmriId: ie[20] }, /OP 20\) istasyonu değil/);
    await red({ hedef: { istasyonId: k.a.id }, isEmriId: ie[20] }, /üretim emri de seçilmelidir/);
    // 4475 D2: iptal edilmiş adım (arşive alınan emrin süren adımı) seçilemez.
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [ie[10]]);
    await red({ hedef: { istasyonId: k.a.id }, refakatPartisiId: r, uretimEmriId: e, isEmriId: ie[10] }, /OP 10\) iptal edilmiş/);
  });
  test('4475 D3: istek teslim penceresi seçilen adımı her parçaya yazar; isteğin emrinde olmayan adım reddedilir', async () => {
    const k = await kur();
    const { e, ie } = await k.emirAc(undefined, [k.a.makine, k.a.makine]);
    const lot = await malKabul(k.hm);
    const r = await kartAc(e, lot.lot_no);
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const ac = await istek<{ istek: { id: number } }>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: k.hm, miktar: '1', istasyonId: k.a.id, not: null, kaynakKimligi: randomUUID() });
    assert.equal(ac.durum, 200, JSON.stringify(ac.govde));
    await o().sahip.sorgu('UPDATE stok_malzeme_istegi SET uretim_emri_id = $1 WHERE id = $2', [e, ac.govde.istek.id]);
    const gonder = (isEmriId: number) => istek<TeslimCevabi>('depo', 'POST', `/stok/malzeme-istekleri/${String(ac.govde.istek.id)}/lotlarla-gonder`, {
      kaynakKimligi: randomUUID(), isEmriId, parcalar: [{ konumId: kabul, partiId: lot.id, miktar: '1', okutuldu: true, refakatPartisiId: r }],
    });
    const baska = await k.emirAc();
    const red = await gonder(baska.ie[10]!);
    assert.equal(red.durum, 400, JSON.stringify(red.govde));
    assert.match(JSON.stringify(red.govde), /bu emrin adımı değil/);
    const g = await gonder(ie[20]!);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await o().vt.tek<{ is_emri_id: number }>('SELECT is_emri_id FROM stok_teslim WHERE id = $1', [g.govde.teslim.id]))!.is_emri_id, ie[20]);
    const [et] = await o().vt.tx((db) => teslimEtiketleri(db, [g.govde.teslim.id]));
    assert.equal(et!.hedef.opNo, 20, 'etiket istekte seçilen adımı yazar');
  });
  test('4475 D7: son adımdan depoya giden teslimin etiketi OP ÇIKIŞI: ÇIKTIĞI son adımın OP\'si, SONRAKİ DEPO', async () => {
    const k = await kur();
    const { e, ie } = await k.emirAc();
    const lot = await malKabul(k.hm);
    const r = await kartAc(e, lot.lot_no);
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const govde = (ek: Record<string, unknown>) => ({ statuId: null, not: null, kaynakKimligi: randomUUID(), malzemeId: k.hm, miktar: '2', refakatPartisiId: r, uretimEmriId: e, ...ek });
    const gelen = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', govde({ kaynak: { konumId: kabul }, hedef: { istasyonId: k.b.id }, isEmriId: ie[20] }));
    assert.equal(gelen.durum, 200, JSON.stringify(gelen.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${String(gelen.govde.teslim.id)}/teslim-al`, { surum: gelen.govde.teslim.surum, alinan: '2' })).durum, 200);
    const cikan = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', govde({ miktar: '1', kaynak: { istasyonId: k.b.id }, hedef: { konumId: kabul } }));
    assert.equal(cikan.durum, 200, JSON.stringify(cikan.govde));
    const [et] = await o().vt.tx((db) => teslimEtiketleri(db, [cikan.govde.teslim.id]));
    assert.deepEqual([et!.kaynak.opNo, et!.kaynak.depo, et!.hedef.opNo, et!.hedef.depo, et!.hedef.sevk, et!.miktar], [20, false, null, true, false, '1.000']);
    // Sevkiyat konumuna giden kalan parça: etiket SONRAKİ kutusunda SEVK yazsın diye hedef sevk işaretlidir.
    const sevk = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, 'TSB-SEVK', 'sevkiyat', 'Deneme sevk' FROM stok_konum WHERE id = $1 RETURNING id", [kabul]))!.id;
    const sevke = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', govde({ miktar: '1', kaynak: { istasyonId: k.b.id }, hedef: { konumId: sevk } }));
    assert.equal(sevke.durum, 200, JSON.stringify(sevke.govde));
    const [es] = await o().vt.tx((db) => teslimEtiketleri(db, [sevke.govde.teslim.id]));
    assert.deepEqual([es!.kaynak.opNo, es!.hedef.sevk], [20, true]);
  });
  test('4475 D4: etiket okutunca alan istasyonda yoldaki "teslim-al" adımla; alınınca "isi-ac", adım çalışırken "ise-git"; ilerlemişse ve kapsam dışında eski', async () => {
    const k = await kur();
    const { e, ie } = await k.emirAc();
    const lot = await malKabul(k.hm);
    const r = await kartAc(e, lot.lot_no);
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const g = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', {
      statuId: null, not: null, kaynakKimligi: randomUUID(), malzemeId: k.hm, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: k.a.id }, refakatPartisiId: r, uretimEmriId: e, isEmriId: ie[10],
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const ts = g.govde.teslim;
    const okut = async (kim: string) => {
      const c = await istek(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(`TS:${String(ts.id)}`)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const x = okutCozCevabi.parse(c.govde);
      assert.equal(x.tur, 'teslim');
      return x as Extract<typeof x, { tur: 'teslim' }>;
    };
    const yolda = await okut('operator');
    assert.deepEqual([yolda.eylem, yolda.adim], ['teslim-al', { opNo: 10, isEmriId: ie[10] }]);
    const al = await istek('operator', 'POST', `/stok/teslimler/${String(ts.id)}/teslim-al`, { surum: ts.surum, alinan: '2' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const alindi = await okut('operator');
    assert.deepEqual([alindi.eylem, alindi.adim?.opNo, alindi.guncel], ['isi-ac', 10, null]);
    // Okutma işi başlatmaz (2928 a): adım hâlâ bekliyor.
    assert.equal((await o().vt.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [ie[10]]))!.durum, 'bekliyor');
    // Kapsamı başka iş merkezinde olan kişi işi açamaz: eski etiket bilgisi.
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [kisiler.get('operator_kisitli'), k.b.im]);
    assert.equal((await okut('operator_kisitli')).eylem, 'kapandi');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [ie[10]]);
    assert.equal((await okut('operator')).eylem, 'ise-git');
    // Parça aynı emirle sonraki yere gönderildiyse etiket eskir; güncel teslim gösterilir.
    const sonraki = await gonder(k, r, k.b.id, false);
    const eski = await okut('operator');
    assert.deepEqual([eski.eylem, eski.guncel?.id], ['kapandi', sonraki.id]);
  });
});
