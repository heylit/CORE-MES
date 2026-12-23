import assert from 'node:assert/strict';
import { OPERATOR_UYARILARI } from '#paylasilan/sozlesme/operator-uyarilari.ts';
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
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimNeredenYerleri, adimRotaYerleri, adimYerOzetleri } from './disari.ts';
import { FASONA_ELLE_KAPALI } from './kurallar.ts';
import { adimStatusuCozucusuKaydet, hurdaSayimiYansit, uretimGirdiUyarisi, uretimSayimiYansit } from './servis.ts';
import { BASKA_YERE_AKIS_DEGIL, BASKA_YERE_KAPALI, istasyonKonumuBul } from './servis/teslim.ts';
import * as sorgular from './sorgular.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4248 G5 D4 (Risk a, c, d', i): üretim akışından adım çıktısını bırakınca teslim. D5 (STK-UA6, Risk b', g): sonraki adım parçayı
// istasyondan sonra akıştan bırakıldığı ara alandan düşer. Parça ve emir sunucuda denetlenir, rota hedefi
// sunucuda hesaplanır, rota dışında gerekçe zorunludur; iz teslimle aynı işlemdedir; teslimin hareketi geri alınınca iz sayılmaz.
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string; alan?: string }

describe('stok: üretim akışından teslim (4248 G5, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let projeId = 0;
  let sira = 0;
  const statuler = new Map<number, number>();
  const statuler20 = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const id = await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    });
    kisiler.set(ad, id);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-UAT-', 0) ON CONFLICT (onek) DO NOTHING");
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-UAT-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-uat-${sira}`, tur, sira, JSON.stringify({ id: `orn-uat-${sira}`, com: { ad: `ORN akış ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<number> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`OUM${sira}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`OUI${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    return ist;
  }
  const kabulKonumu = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const gonder = (kim: string, g: Record<string, unknown>) =>
    istek<TeslimCevabi & Hata>(kim, 'POST', '/stok/teslimler/gonder', { statuId: null, not: null, kaynakKimligi: randomUUID(), ...g });
  const izler = (teslimId: number) => o().vt.sorgu<{ rota_disi: boolean; gerekce: string | null; kaynak_is_emri_id: number; kisi_id: number }>(
    'SELECT rota_disi, gerekce, kaynak_is_emri_id, kisi_id FROM stok_uretim_akisi_teslimi WHERE teslim_id = $1', [teslimId]);
  const izSayisi = async () => Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_uretim_akisi_teslimi'))!.n);

  before(async () => {
    ortam = await testVeritabaniKur('stok_uretim_akisi_teslim');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    // 4672: bilgi uyarıları kurulumda kapalı; bu dosya uyarı metinlerini sınar, hepsi açık.
    await ortam.sahip.sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.uyari-' || k, 'true', $2 FROM unnest($1::text[]) k",
      [OPERATOR_UYARILARI, kisiler.get('yonetici')]);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.UAT', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const i of ['stok.giris', 'stok.transfer', 'stok.istek']) {
      await ortam.vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, $1 FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING", [i]);
    }
    await ortam.vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.istek' FROM rol WHERE kod = 'operator' ON CONFLICT DO NOTHING");
    await ortam.sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.istek' AND rol_id = (SELECT id FROM rol WHERE kod = 'sevkiyat')");
    for (const rol of ['depo', 'operator', 'sevkiyat']) await kisiEkle(rol, rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); await ortam?.kaldir(); });

  // İki adımlı emir: OP 10 (A) HM'yi OP 10 statüsüne çevirir; çıktı (HM, OP 10 statüsü) A istasyonunda durur. OP 20 B'dedir.
  // uc: üç adımlı emir; OP 20 parçayı OP 20 statüsüne çevirir (çevirme yolu). op20Girdisi: OP 20'nin ham madde girdisi.
  async function emirKur(ikinciTur: 'makine' | 'fason' | 'firmasiz' | 'uc' = 'makine', op20Girdisi: number | null = null) {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    sira += 1;
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'ORN tip', 'TAL') RETURNING id", [`OUT-${sira}`]))!.id;
    const makine = async (ist: number) => (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`OUK-${ist}`, 'ORN tezgah', ist]))!.id;
    const adim = async (s: number, ist: number, bilesenler: { malzemeNo: number; miktar: string }[]): Promise<IsEmriGirdisi> => ({
      sira: s, opNo: s * 10, ad: `Adım ${s}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: await makine(ist) }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    const revizyon = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'yarimamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [ym, kisiler.get('yonetici')]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const ikinci = await adim(2, b, op20Girdisi === null ? [] : [{ malzemeNo: op20Girdisi, miktar: '1' }]);
    if (ikinciTur === 'fason') {
      const firma = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`ORN Fason ${sira}`, kisiler.get('yonetici')]))!.id;
      // Fason adımın istasyonu kısıtla boştur (uretim_emirleri_is_emri_fason_istasyonsuz): rota hedefi olamaz.
      Object.assign(ikinci, { kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 });
    } else if (ikinciTur === 'firmasiz') Object.assign(ikinci, { kaynak: null, fasonFirmasiz: true, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 });
    const isEmirleri = [await adim(1, a, [{ malzemeNo: hm, miktar: '0.6' }]), ikinci, ...(ikinciTur === 'uc' ? [await adim(3, await istasyon(), [])] : [])];
    const { uretimEmriId: e } = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, { projeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri }));
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`uretim-${randomBytes(4).toString('hex')}`]))!.id;
    statuler.set(ym, s10);
    if (ikinciTur === 'uc') {
      statuler20.set(ym, (await o().sahip.tek<{ id: number }>(
        "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 20', $1, '#2F6FDE', 'HM') RETURNING id", [`uretim-${randomBytes(4).toString('hex')}`]))!.id);
    }
    adimStatusuCozucusuKaydet(async (_db, g) => (g.opNo === 10 ? statuler.get(g.malzemeNo) ?? null : g.opNo === 20 ? statuler20.get(g.malzemeNo) ?? null : null));
    const kabul = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '100' }] });
    assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
    const g = await gonder('depo', { malzemeId: hm, miktar: '6', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a } });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '6' })).durum, 200);
    await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: op10!, istasyonId: a, kisiId: kisiler.get('operator')!, fark: '10' }));
    const ka = (await o().vt.tx((db) => sorgular.istasyonKonumu(db, a)))!;
    const ara = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, $1, 'ara_alan', 'ORN ara alan' FROM stok_konum WHERE id = $2 RETURNING id", [`ORN-ARA-${sira}`, ka]))!.id;
    return { e, op10: op10!, op20: op20!, hm, ym, s10, a, b, ka, ara };
  }
  const akisla = (x: Awaited<ReturnType<typeof emirKur>>, ek: Record<string, unknown>) => ({
    malzemeId: x.hm, miktar: '1.2', statuId: x.s10, kaynak: { istasyonId: x.a }, uretimEmriId: x.e, birak: true, ...ek,
  });

  test('STK-UA4 rota: sonraki adımın istasyonuna bırakılan çıktı hemen kapanır; iz rota içi, gerekçesiz; yazılan gerekçe rota içinde tutulmaz', async () => {
    const x = await emirKur();
    const c = await gonder('operator', akisla(x, { hedef: { istasyonId: x.b }, akis: { isEmriId: x.op10, gerekce: 'ORN gereksiz not' } }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.teslim.durum, 'teslim', 'bırakınca teslim (Soru 133)');
    assert.deepEqual(await izler(c.govde.teslim.id), [{ rota_disi: false, gerekce: null, kaynak_is_emri_id: x.op10, kisi_id: kisiler.get('operator') }]);
    const ozet = (await o().vt.tx((db) => adimYerOzetleri(db, [{ isEmriId: x.op10, uretimEmriId: x.e, istasyonId: x.a }]))).get(x.op10)!;
    assert.deepEqual([ozet.nereye?.istasyonId, ozet.nereyeTeslim?.id, ozet.nereyeTeslim?.durum], [x.b, c.govde.teslim.id, 'alindi']);
  });

  test('STK-UA4 rota dışı: gerekçesiz 400 (alan akis.gerekce), hiçbir şey yazılmaz; boşluklu gerekçe kırpılır, yalnız boşluk 400', async () => {
    const x = await emirKur();
    const once = await izSayisi();
    const yok = await gonder('operator', akisla(x, { hedef: { konumId: x.ara }, akis: { isEmriId: x.op10 } }));
    assert.deepEqual([yok.durum, yok.govde.alan], [400, 'akis.gerekce'], JSON.stringify(yok.govde));
    const bosluk = await gonder('operator', akisla(x, { hedef: { konumId: x.ara }, akis: { isEmriId: x.op10, gerekce: '    ' } }));
    assert.equal(bosluk.durum, 400, JSON.stringify(bosluk.govde));
    assert.equal(await izSayisi(), once, 'reddedilen gönderim iz ve teslim yazmaz');
    const c = await gonder('operator', akisla(x, { hedef: { konumId: x.ara }, akis: { isEmriId: x.op10, gerekce: '  ORN tezgah dolu  ' } }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await izler(c.govde.teslim.id)).map((z) => [z.rota_disi, z.gerekce]), [[true, 'ORN tezgah dolu']]);
  });

  test('Risk a: başka emrin adımı ve adımın çıktısı olmayan parça 400 (alan akis.isEmriId); akıs alanı olmayan teslim iz yazmaz', async () => {
    const x = await emirKur();
    const y = await emirKur();
    const baska = await gonder('operator', akisla(x, { hedef: { istasyonId: x.b }, akis: { isEmriId: y.op10 } }));
    assert.deepEqual([baska.durum, baska.govde.alan, baska.govde.mesaj], [400, 'akis.isEmriId', 'Adım bu emrin değil.'], JSON.stringify(baska.govde));
    const parca = await gonder('depo', akisla(x, { statuId: null, kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: x.b }, akis: { isEmriId: x.op10 } }));
    assert.deepEqual([parca.durum, parca.govde.alan], [400, 'akis.isEmriId'], JSON.stringify(parca.govde));
    const once = await izSayisi();
    const duz = await gonder('operator', akisla(x, { hedef: { istasyonId: x.b } }));
    assert.equal(duz.durum, 200, JSON.stringify(duz.govde));
    assert.equal(await izSayisi(), once, 'akışsız teslim iz yazmaz (bugünkü davranış)');
  });

  test("Risk d': teslimin hareketi Stok'tan geri alınınca teslim iptal olur, parça geri döner; iz silinmez ama Nereye'de sayılmaz", async () => {
    const x = await emirKur();
    const c = await gonder('operator', akisla(x, { hedef: { istasyonId: x.b }, akis: { isEmriId: x.op10 } }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const hareketId = (await o().vt.tek<{ id: number }>('SELECT hareket_id::int AS id FROM stok_teslim WHERE id = $1', [c.govde.teslim.id]))!.id;
    const geri = await istek('yonetici', 'POST', `/stok/hareketler/${String(hareketId)}/geri-al`, { aciklama: null });
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.equal((await o().vt.tek<{ durum: string }>('SELECT durum FROM stok_teslim WHERE id = $1', [c.govde.teslim.id]))!.durum, 'iptal');
    const bakiye = (k: number) => o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [x.hm, k, x.s10]);
    assert.equal(Number((await bakiye(x.ka))!.m), 6, 'parça A istasyonuna döndü');
    assert.equal((await izler(c.govde.teslim.id)).length, 1, 'iz yalnız eklenir');
    const ozet = (await o().vt.tx((db) => adimYerOzetleri(db, [{ isEmriId: x.op10, uretimEmriId: x.e, istasyonId: x.a }]))).get(x.op10)!;
    assert.deepEqual([ozet.nereyeTeslim, ozet.nereye?.id], [null, x.ka], 'çıktı yeniden istasyonda');
  });

  test('yetkisiz: stok.istek olmayan akıştan gönderemez (403)', async () => {
    const x = await emirKur();
    assert.equal((await gonder('sevkiyat', akisla(x, { hedef: { istasyonId: x.b }, akis: { isEmriId: x.op10 } }))).durum, 403);
  });

  // ---- D5: STK-UA6 (4218 ek 2 a) ------------------------------------------------------------------------------------------------------
  const sayim = (x: Awaited<ReturnType<typeof emirKur>>, fark: string) =>
    o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: x.e, isEmriId: x.op20, istasyonId: x.b, kisiId: kisiler.get('operator')!, fark }));
  const araBakiye = async (x: Awaited<ReturnType<typeof emirKur>>) =>
    Number((await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [x.hm, x.ara, x.s10]))!.m ?? 0);
  // 4338: giriş yeri seçilmemiş OP 20 parçayı A istasyonundan da alır; ara alan kurallarını ayrı sınamak için girişi B seçilir (eski kural).
  const girisKendiIstasyonu = async (x: Awaited<ReturnType<typeof emirKur>>) =>
    o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)',
      [x.op20, await o().vt.tx((db) => istasyonKonumuBul(db, x.b, 'istasyonId'))]);
  const araya = async (x: Awaited<ReturnType<typeof emirKur>>, miktar: string, akis: boolean) => {
    const c = await gonder('operator', akisla(x, { miktar, hedef: { konumId: x.ara }, ...(akis ? { akis: { isEmriId: x.op10, gerekce: 'ORN tezgah dolu' } } : {}) }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.teslim.id;
  };

  const hurdaSay = (x: Awaited<ReturnType<typeof emirKur>>, fark: string, isEmriId = x.op20, istasyonId = x.b) =>
    o().vt.tx((db) => hurdaSayimiYansit(db, { uretimEmriId: x.e, isEmriId, istasyonId, kisiId: kisiler.get('operator')!, hurdaNedeniId: 1, fark }));

  test('STK-UA6: akıştan ara alana bırakılan önceki adım parçası sonraki adımın sayımında ara alandan düşülür; uyarı çıkmaz; hurda da oradan (4369)', async () => {
    const x = await emirKur();
    await araya(x, '6', true);
    assert.equal(await o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: x.e, isEmriId: x.op20, istasyonId: x.b, stokYok: true })), null, 'teslim edilmedi uyarısı yok');
    await sayim(x, '5');
    assert.equal(await araBakiye(x), 3, '5 x 0,6 ara alandan düşüldü');
    // 4369: hurdaya ayrılan parça sağlamın aldığı yerden düşer (eskiden yalnız istasyon: burada reddedilirdi).
    await hurdaSay(x, '1');
    assert.equal(await araBakiye(x), 2.4, 'hurdanın 0,6\'sı ara alandan düştü');
    await hurdaSay(x, '-1');
    assert.equal(await araBakiye(x), 3, 'hurda geri alınınca ara alana döndü');
  });

  test('STK-UA6 geri uyum: izsiz taşınan parça ve itiraz edilen teslim sayılmaz; sayım bugünkü gibi reddedilir', async () => {
    const x = await emirKur();
    await girisKendiIstasyonu(x);
    await araya(x, '3', false);
    await assert.rejects(sayim(x, '1'), /bu istasyonda yetmiyor/, 'akış izi olmayan ara alan aday değil');
    const t = await araya(x, '3', true);
    await o().sahip.sorgu("UPDATE stok_teslim SET itiraz_nedeni = 'ORN yanlış yer', itiraz_kisi_id = $2, itiraz_zamani = now() WHERE id = $1", [t, kisiler.get('operator')]);
    await assert.rejects(sayim(x, '1'), /bu istasyonda yetmiyor/, 'itiraz edilen teslimin izi sayılmaz');
    assert.equal(await araBakiye(x), 6);
  });

  test("Risk b', g: ara alanda başka emrin parçasına dokunulmaz; başka istasyona bırakılan iz aday değil", async () => {
    const x = await emirKur();
    await girisKendiIstasyonu(x);
    const y = await emirKur();
    const parti = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no, uretim_emri_id) VALUES ($1, $2, $3, $4) RETURNING id", [x.hm, kisiler.get('yonetici'), `ORN-LT-${String(y.e)}`, y.e]))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, '5', now())", [x.hm, x.ara, parti, x.s10]);
    await araya(x, '1.2', true);
    await assert.rejects(sayim(x, '3'), /bu istasyonda yetmiyor/, '1,2 kendi parçası yetmez; başka emrin 5\'ine dokunulmaz');
    await sayim(x, '2');
    assert.equal(await araBakiye(x), 5, 'yalnız kendi 1,2\'si düşüldü');
    const z = await emirKur();
    const c = await gonder('operator', akisla(z, { miktar: '6', hedef: { istasyonId: x.a }, akis: { isEmriId: z.op10, gerekce: 'ORN başka tezgah' } }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await assert.rejects(sayim(z, '1'), /bu istasyonda yetmiyor/, 'yalnız ara alan aday; başka istasyon değil');
  });

  // ---- Test bakışı D4 (maddeler 2-4) -----------------------------------------------------------------------------------------------
  test('Test 2: son adımdan emrin ürünü (statüsüz) gönderilir; rota yok, gerekçe ister; başka parça 400', async () => {
    const x = await emirKur();
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, NULL, 'serbest', '3', now())", [x.ym, x.ka]);
    const urun = (ek: Record<string, unknown>) => gonder('operator', akisla(x, { malzemeId: x.ym, statuId: null, miktar: '1', hedef: { konumId: x.ara }, ...ek }));
    const gerekcesiz = await urun({ akis: { isEmriId: x.op20 } });
    assert.deepEqual([gerekcesiz.durum, gerekcesiz.govde.alan], [400, 'akis.gerekce'], 'son adımda rota hedefi yok');
    const c = await urun({ akis: { isEmriId: x.op20, gerekce: 'ORN sevke hazır' } });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await izler(c.govde.teslim.id)).map((z) => [z.rota_disi, z.kaynak_is_emri_id]), [[true, x.op20]]);
    const parca = await gonder('operator', akisla(x, { hedef: { konumId: x.ara }, akis: { isEmriId: x.op20, gerekce: 'ORN deneme' } }));
    assert.deepEqual([parca.durum, parca.govde.alan, parca.govde.mesaj], [400, 'akis.isEmriId', 'Gönderilen parça bu adımın çıktısı değil.'], 'son adımda önceki adımın parçası çıktı değil');
  });

  test('Test 3: sonraki adım fasonsa (firmalı ya da firmasız) rota hedefi yok; sonraki istasyon sanılan yere de gerekçe ister', async () => {
    for (const tur of ['fason', 'firmasiz'] as const) {
      const x = await emirKur(tur);
      const r = await gonder('operator', akisla(x, { hedef: { istasyonId: x.b }, akis: { isEmriId: x.op10 } }));
      assert.deepEqual([r.durum, r.govde.alan], [400, 'akis.gerekce'], `${tur}: ${JSON.stringify(r.govde)}`);
      const c = await gonder('operator', akisla(x, { hedef: { istasyonId: x.b }, akis: { isEmriId: x.op10, gerekce: 'ORN fasona çıkış' } }));
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual((await izler(c.govde.teslim.id)).map((z) => z.rota_disi), [true], tur);
    }
  });

  test("Test 4: itiraz edilen akış teslimi Nereye'de sayılmaz; çıktı yeniden istasyonda görünür", async () => {
    const x = await emirKur();
    const c = await gonder('operator', akisla(x, { hedef: { istasyonId: x.b }, akis: { isEmriId: x.op10 } }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const ozet = async () => (await o().vt.tx((db) => adimYerOzetleri(db, [{ isEmriId: x.op10, uretimEmriId: x.e, istasyonId: x.a }]))).get(x.op10)!;
    assert.equal((await ozet()).nereyeTeslim?.id, c.govde.teslim.id);
    await o().sahip.sorgu("UPDATE stok_teslim SET itiraz_nedeni = 'ORN yanlış yer', itiraz_kisi_id = $2, itiraz_zamani = now() WHERE id = $1", [c.govde.teslim.id, kisiler.get('operator')]);
    const sonra = await ozet();
    assert.deepEqual([sonra.nereyeTeslim, sonra.nereye?.id], [null, x.ka], 'itiraz edilen teslim sayılmaz');
  });

  // ---- Test bakışı D5 (maddeler 1-6) -----------------------------------------------------------------------------------------------
  const uyari = (x: Awaited<ReturnType<typeof emirKur>>) =>
    o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: x.e, isEmriId: x.op20, istasyonId: x.b, stokYok: true }));

  test('Test D5-1: parçası olan ara alan kapatılamaz (stok_bakiye konum_aktif kısıtı); pasif ara alan aday olamaz', async () => {
    const x = await emirKur();
    await araya(x, '6', true);
    await assert.rejects(o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [x.ara]), /konum_aktif|stok_bakiye/);
  });

  test('Test D5-2, D5-3: yoldaki (kapanmamış) ve hareketi geri alınan akış teslimi ara alanı aday yapmaz', async () => {
    const x = await emirKur();
    await girisKendiIstasyonu(x);
    await araya(x, '3', false);
    // Ara alana bırakış hemen kapanır; kapanmamış teslimi elle kurarız (iz var, teslim yolda).
    const t0 = await araya(x, '1', true);
    await o().sahip.sorgu("UPDATE stok_teslim SET durum = 'yolda', alinan = NULL, kapanis = NULL, kapatan_kisi_id = NULL WHERE id = $1", [t0]);
    await assert.rejects(sayim(x, '1'), /bu istasyonda yetmiyor/, 'yoldaki teslimin izi sayılmaz');
    const y = await emirKur();
    await girisKendiIstasyonu(y);
    await araya(y, '3', false);
    const t = await araya(y, '1', true);
    const hareketId = (await o().vt.tek<{ id: number }>('SELECT hareket_id::int AS id FROM stok_teslim WHERE id = $1', [t]))!.id;
    assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${String(hareketId)}/geri-al`, { aciklama: null })).durum, 200);
    await assert.rejects(sayim(y, '1'), /bu istasyonda yetmiyor/, 'geri alınan teslimin izi sayılmaz');
    // Geri alma teslimi iptal eder; teslim kapalı kalsa bile hareketi geri alınmışsa iz sayılmaz (sorgunun ayrı şartı).
    await o().sahip.sorgu("UPDATE stok_teslim SET durum = 'teslim', alinan = 1 WHERE id = $1", [t]);
    await assert.rejects(sayim(y, '1'), /bu istasyonda yetmiyor/, 'hareketi geri alınan kapalı teslimin izi sayılmaz');
    assert.equal(await araBakiye(y), 3);
  });

  test('Test D5-4: başlatma hazırlığı akış ara alanındaki parçayı istasyona ek sayar; izsiz ara alan sayılmaz', async () => {
    const hazirlik = (x: Awaited<ReturnType<typeof emirKur>>) => istek<{ hazir: boolean; eksikler: { malzemeId?: number }[] }>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: x.e, istasyonId: x.b });
    // OP 10 bitmiş sayılır ki sıradaki adım B'deki OP 20 olsun (hazırlık yalnız sıradaki adıma bakar).
    const bitir = (x: Awaited<ReturnType<typeof emirKur>>) => o().sahip.sorgu(
      "UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = '2026-01-05T08:00Z', bitis = '2026-01-05T09:00Z', saglam_adet = 10 WHERE id = $1", [x.op10]);
    const x = await emirKur();
    await bitir(x);
    await araya(x, '3', true);
    const h = await hazirlik(x);
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.deepEqual(h.govde.eksikler, [], 'ara alandaki 3 bir adetlik parçayı karşılar');
    const y = await emirKur();
    await girisKendiIstasyonu(y);
    await bitir(y);
    await araya(y, '3', false);
    const k = await hazirlik(y);
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.equal(k.govde.eksikler.length, 1, 'izsiz ara alan sayılmaz; parça A istasyonunda eksik görünür');
  });

  test('Test D5-5: teslim uyarısı akış ara alanındakini sayar, izsiz ara alanı saymaz (parçanın kalanı başka istasyonda)', async () => {
    const x = await emirKur();
    await araya(x, '3', true);
    assert.equal(await uyari(x), null);
    const y = await emirKur();
    await girisKendiIstasyonu(y);
    await araya(y, '3', false);
    assert.match((await uyari(y)) ?? '', /bu istasyona teslim edilmedi/);
  });

  test('Test D5-6: ham madde ara alandan düşülmez; çevirme yolu (ara adım statü değiştirir) ara alanı kullanır', async () => {
    const hamKart = await kart('hammadde');
    const x = await emirKur('makine', hamKart);
    await araya(x, '6', true);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, NULL, 'serbest', '10', now())", [hamKart, x.ara]);
    await assert.rejects(sayim(x, '1'), /bu istasyonda yetmiyor/, 'ham madde yalnız istasyondan');
    const y = await emirKur('uc');
    await araya(y, '6', true);
    await sayim(y, '5');
    assert.equal(await araBakiye(y), 3, 'OP 20 çevirmesi 5 x 0,6 parçayı ara alandan aldı');
  });

  // ---- D7c: 4248 R rota yerleri (Risk j, k, g) -------------------------------------------------------------------------------------
  const yerYaz = (isEmriId: number, giris: number | null, cikis: number | null) =>
    o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, $3)', [isEmriId, giris, cikis]);
  const zeminAc = async (x: Awaited<ReturnType<typeof emirKur>>) => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, $1, 'depo_zemini', 'ORN zemin' FROM stok_konum WHERE id = $2 RETURNING id", [`ORN-ZMN-${String(x.e)}`, x.ka]))!.id;
  type Yer = { konumId: number | null; rota: boolean; tur: string };
  const yerler = async (isEmriId: number, yon: 'nereden' | 'nereye') =>
    (await istek<{ yerler: Yer[] }>('yonetici', 'GET', `/akis/uretim-akisi/yerler?isEmriId=${String(isEmriId)}&yon=${yon}`)).govde.yerler;

  test('4248 R: çıkış yeri rota hedefidir (sonraki istasyon artık rota dışı); sonraki adımın giriş yeri rota içi; Nereye listesinde önde', async () => {
    const x = await emirKur();
    await yerYaz(x.op10, null, x.ara);
    const ic = await gonder('operator', akisla(x, { hedef: { konumId: x.ara }, akis: { isEmriId: x.op10 } }));
    assert.equal(ic.durum, 200, JSON.stringify(ic.govde));
    assert.deepEqual((await izler(ic.govde.teslim.id)).map((z) => z.rota_disi), [false], 'çıkış yeri rota içi, gerekçesiz');
    const b = await gonder('operator', akisla(x, { hedef: { istasyonId: x.b }, akis: { isEmriId: x.op10 } }));
    assert.deepEqual([b.durum, b.govde.alan], [400, 'akis.gerekce'], 'sonraki istasyon artık rota dışı');
    const l = await yerler(x.op10, 'nereye');
    assert.deepEqual([l[0]?.konumId, l[0]?.rota, l.filter((y) => y.rota).length], [x.ara, true, 1]);
    const y = await emirKur();
    await yerYaz(y.op20, y.ara, null);
    const g = await gonder('operator', akisla(y, { hedef: { konumId: y.ara }, akis: { isEmriId: y.op10 } }));
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual((await izler(g.govde.teslim.id)).map((z) => z.rota_disi), [false], 'sonraki adımın giriş yeri rota içi');
  });

  test('Risk j: kopyadaki yer kullanımdan kalkınca ya da türü izinsizse yok sayılır, bugünkü kurala (sonraki istasyon) düşülür', async () => {
    const x = await emirKur();
    await yerYaz(x.op10, null, x.ara);
    await o().sahip.sorgu('UPDATE stok_konum SET aktif = false WHERE id = $1', [x.ara]);
    const c = await gonder('operator', akisla(x, { hedef: { istasyonId: x.b }, akis: { isEmriId: x.op10 } }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await izler(c.govde.teslim.id)).map((z) => z.rota_disi), [false]);
    const y = await emirKur();
    await yerYaz(y.op10, null, await kabulKonumu());
    const d = await gonder('operator', akisla(y, { hedef: { istasyonId: y.b }, akis: { isEmriId: y.op10 } }));
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual((await izler(d.govde.teslim.id)).map((z) => z.rota_disi), [false], 'kabul türü rota yeri olamaz');
  });

  test('4248 R Nereden: adımın giriş yeri önde ve rota; listede olmayan depo türü çıkış yeri Nereye listesine eklenir', async () => {
    const x = await emirKur();
    await yerYaz(x.op20, x.ara, null);
    await araya(x, '3', false);
    const n = await o().vt.tx(async (db) => adimNeredenYerleri(db, { isEmriId: x.op20, uretimEmriId: x.e, istasyonId: x.b }, { malzemeId: x.hm, statuId: x.s10 }));
    assert.deepEqual(n.map((y) => y.konum.id).slice(0, 2), [x.ara, x.ka], 'giriş yeri, sonra öteki yerler');
    const l = await yerler(x.op20, 'nereden');
    assert.deepEqual([l[0]?.konumId, l[0]?.rota, l.find((y) => y.konumId === x.ka)?.rota], [x.ara, true, false]);
    const z = await zeminAc(x);
    const y = await emirKur();
    await yerYaz(y.op10, null, z);
    const r = await yerler(y.op10, 'nereye');
    assert.deepEqual([r[0]?.konumId, r[0]?.rota], [z, true]);
  });

  test('4248 R D5: önceki adımın parçası giriş yerinden (izsiz) düşülür, uyarı çıkmaz; depo türü rota yerine bırakış rota içi, başka depo yeri değil (Risk n); depo türü rota yeri tüketilmez (Risk g)', async () => {
    const x = await emirKur();
    await yerYaz(x.op20, x.ara, null);
    await araya(x, '6', false);
    assert.equal(await o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: x.e, isEmriId: x.op20, istasyonId: x.b, stokYok: true })), null);
    await sayim(x, '5');
    assert.equal(await araBakiye(x), 3, 'rota giriş yerinden düşüldü');
    const y = await emirKur();
    const z = await zeminAc(y);
    await yerYaz(y.op10, null, z);
    await yerYaz(y.op20, z, null);
    const baskaZemin = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, $1, 'depo_zemini', 'ORN zemin 2' FROM stok_konum WHERE id = $2 RETURNING id", [`ORN-ZMN2-${String(y.e)}`, y.ka]))!.id;
    const baska = await gonder('operator', akisla(y, { miktar: '1', hedef: { konumId: baskaZemin }, akis: { isEmriId: y.op10 } }));
    assert.deepEqual([baska.durum, baska.govde.alan], [400, 'akis.gerekce'], 'başka depo yeri de kabule düşer ama rota dışıdır (Risk n)');
    const c = await gonder('operator', akisla(y, { miktar: '6', hedef: { konumId: z }, akis: { isEmriId: y.op10 } }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await izler(c.govde.teslim.id)).map((iz) => iz.rota_disi), [false], 'depo türü rota yerine bırakış kabul alanına düşse de rota içi');
    const kabul = await kabulKonumu();
    assert.equal((await o().vt.tek<{ h: number }>('SELECT hedef_konum_id AS h FROM stok_teslim WHERE id = $1', [c.govde.teslim.id]))!.h, kabul, 'teslim gerçek hedefi (kabul) yazar (Risk n)');
    // Depo zemininde parça olsa da (depo yerleştirdi) aday değildir.
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', '6', now())", [y.hm, z, y.s10]);
    await assert.rejects(sayim(y, '1'), /bu istasyonda yetmiyor/, 'depo zemini varsayılan yerdir, tüketim adayı değil');
  });

  // ---- Test bakışı D7c (maddeler 1-5) ----------------------------------------------------------------------------------------------
  const rotaYeri = async (isEmriId: number, e: number) => (await o().vt.tx((db) => adimRotaYerleri(db, [{ isEmriId, uretimEmriId: e }]))).get(isEmriId)!;
  const istasyonaBirak = async (x: Awaited<ReturnType<typeof emirKur>>, miktar: string) => {
    const c = await gonder('operator', akisla(x, { miktar, hedef: { istasyonId: x.b }, akis: { isEmriId: x.op10 } }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tx((db) => sorgular.istasyonKonumu(db, x.b)))!;
  };

  test('Test D7c-1: sonraki adım fasonsa ve çıkış yeri yoksa Nereye konumu yok, firma rota (fason adımın giriş yeri hedef olmaz); çıkış yeri varsa o rota, firma değil', async () => {
    const x = await emirKur('fason');
    await yerYaz(x.op20, x.ara, null);
    const r = await rotaYeri(x.op10, x.e);
    assert.deepEqual([r.nereyeKonumId, r.sonrakiFasonIsEmriId], [null, x.op20]);
    const l = await yerler(x.op10, 'nereye');
    assert.deepEqual(l.filter((y) => y.rota).map((y) => y.tur), ['fason'], 'yalnız firma rota');
    const y = await emirKur('fason');
    await yerYaz(y.op10, null, y.ara);
    const s = await rotaYeri(y.op10, y.e);
    assert.deepEqual([s.nereyeKonumId, s.sonrakiFasonIsEmriId], [y.ara, null]);
    const m = await yerler(y.op10, 'nereye');
    assert.deepEqual(m.filter((z) => z.rota).map((z) => [z.tur, z.konumId]), [['ara_alan', y.ara]], 'çıkış yeri rota, firma rota değil');
  });

  test('Test D7c-2: emir sınırı: son adımın sonrakisi ve ilk adımın öncekisi başka emrin adımı olmaz', async () => {
    const x = await emirKur();
    const y = await emirKur();
    const iki = (a: Awaited<ReturnType<typeof emirKur>>, b: Awaited<ReturnType<typeof emirKur>>) => o().vt.tx((db) => adimRotaYerleri(db, [
      { isEmriId: a.op10, uretimEmriId: a.e }, { isEmriId: a.op20, uretimEmriId: a.e }, { isEmriId: b.op10, uretimEmriId: b.e }, { isEmriId: b.op20, uretimEmriId: b.e }]));
    const m = await iki(x, y);
    assert.deepEqual([x.op20, y.op20].map((id) => [m.get(id)?.nereyeKonumId, m.get(id)?.sonrakiFasonIsEmriId]), [[null, null], [null, null]], 'son adımın rota hedefi yok');
    const z = await emirKur();
    const w = await emirKur();
    await yerYaz(z.op20, null, z.ara);
    await yerYaz(w.op20, null, w.ara);
    const n = await iki(z, w);
    assert.deepEqual([n.get(z.op10)?.tuketimKonumlari, n.get(w.op10)?.tuketimKonumlari], [[], []], 'başka emrin çıkış yeri ilk adımın tüketim adayı değil');
  });

  test('Test D7c-3: önceki adımın çıkış yeri tüketim adayıdır; istasyon kendi giriş yeriyse miktar iki kez sayılmaz', async () => {
    const x = await emirKur();
    await yerYaz(x.op10, null, x.ara);
    await araya(x, '6', false);
    assert.ok((await rotaYeri(x.op20, x.e)).tuketimKonumlari.includes(x.ara));
    await sayim(x, '5');
    assert.equal(await araBakiye(x), 3, 'önceki adımın çıkış yerinden düşüldü');
    const y = await emirKur();
    const kb = await istasyonaBirak(y, '0.4');
    await yerYaz(y.op20, kb, null);
    await o().sahip.sorgu(
      "UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = '2026-01-05T08:00Z', bitis = '2026-01-05T09:00Z', saglam_adet = 10 WHERE id = $1", [y.op10]);
    // İstasyonda 0,4 var, bir adet 0,6 ister: istasyon giriş yeri olarak ikinci kez sayılsaydı (0,8) hazırlık eksik görmezdi.
    const h = await istek<{ eksikler: { gereken: string; istasyonda: string }[] }>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: y.e, istasyonId: y.b });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.deepEqual(h.govde.eksikler.map((e) => [e.gereken, e.istasyonda]), [['0.6', '0.4']], 'bir adetlik eksik görünür');
  });

  test('Test D7c-4, 4338: giriş yeri tanımsız adımda Nereden rota yeri önceki istasyonun konumudur, adımın kendi istasyonu değil', async () => {
    const x = await emirKur();
    const kb = await istasyonaBirak(x, '1.2');
    assert.equal((await rotaYeri(x.op20, x.e)).girisKonumId, x.ka);
    const l = await yerler(x.op20, 'nereden');
    assert.deepEqual([l.find((y) => y.konumId === x.ka)?.rota, l.find((y) => y.konumId === kb)?.rota, l.filter((y) => y.rota).length], [true, false, 1]);
  });

  test('Test D7c-5: STK-UA1 giriş yeri istasyondan önce; istasyon olmayan giriş yerinde kalite bekleyen ve red satırları da gelir', async () => {
    const x = await emirKur();
    const kb = await istasyonaBirak(x, '1.2');
    await yerYaz(x.op20, x.ara, null);
    await araya(x, '2', false);
    const n = await o().vt.tx((db) => adimNeredenYerleri(db, { isEmriId: x.op20, uretimEmriId: x.e, istasyonId: x.b }, { malzemeId: x.hm, statuId: x.s10 }));
    assert.deepEqual(n.map((y) => y.konum.id).slice(0, 3), [x.ara, kb, x.ka], 'giriş yeri, istasyon, öteki istasyon');
    const y = await emirKur();
    await yerYaz(y.op20, y.ara, null);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'karar_bekliyor', '2', now())", [y.hm, y.ara, y.s10]);
    const m = await o().vt.tx((db) => adimNeredenYerleri(db, { isEmriId: y.op20, uretimEmriId: y.e, istasyonId: y.b }, { malzemeId: y.hm, statuId: y.s10 }));
    const ara = m.find((z) => z.konum.id === y.ara);
    assert.ok(ara !== undefined && ara.pasif !== null, 'giriş yerindeki kalite bekleyen pasif satır olarak gelir');
  });

  // ---- 4338: giriş yeri varsayılanı önceki istasyon, çıkış kendi istasyonu (Risk r1-r4) ----------------------------------------------
  const ucuncu = async (e: number) => (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [e]))!.id;
  const konumu = async (istasyonId: number) => (await o().vt.tx((db) => istasyonKonumuBul(db, istasyonId, 'istasyonId')));
  const istasyonuOku = async (isEmriId: number) => (await o().vt.tek<{ i: number }>('SELECT istasyon_id AS i FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.i;
  const onculYaz = async (isEmriId: number, onculler: number[]) => {
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id, dal) VALUES ($1, NULL) ON CONFLICT DO NOTHING', [isEmriId]);
    for (const p of onculler) {
      await o().sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_onculu (is_emri_id, oncul_is_emri_id, tur) VALUES ($1, $2, 'bekleyen')", [isEmriId, p]);
    }
  };

  test('4338: sağlam zincir: giriş önceki istasyon, Nereye kendi istasyonu; ilk adım kendi istasyonundan girer, son adımın Nereye yok; seçili yer geçer', async () => {
    const x = await emirKur('uc');
    const op30 = await ucuncu(x.e);
    const [kb, kc] = [await konumu(x.b), await konumu(await istasyonuOku(op30))];
    const m = await o().vt.tx((db) => adimRotaYerleri(db, [x.op10, x.op20, op30].map((isEmriId) => ({ isEmriId, uretimEmriId: x.e }))));
    assert.deepEqual([x.op10, x.op20, op30].map((id) => [m.get(id)?.girisKonumId, m.get(id)?.nereyeKonumId]), [[x.ka, x.ka], [x.ka, kb], [kb, null]]);
    assert.deepEqual(m.get(x.op10)?.rotaIciHedefler, [x.ka, kb], 'sonraki istasyona göndermek de rota içi');
    assert.deepEqual([m.get(x.op20)?.tuketimKonumlari, m.get(x.op20)?.oncekiIstasyonKonumlari], [[], [x.ka]]);
    assert.notEqual(kc, kb);
    await yerYaz(x.op20, x.ara, null);
    await yerYaz(x.op10, null, kb);
    const n = await o().vt.tx((db) => adimRotaYerleri(db, [x.op10, x.op20, op30].map((isEmriId) => ({ isEmriId, uretimEmriId: x.e }))));
    assert.deepEqual([n.get(x.op10)?.nereyeKonumId, n.get(x.op20)?.girisKonumId, n.get(x.op20)?.oncekiIstasyonKonumlari], [kb, x.ara, []], 'seçili giriş ve çıkış geçer');
    assert.deepEqual(n.get(x.op10)?.rotaIciHedefler, [kb], 'çıkış yeri seçiliyse yalnız o rota içi (4248 R)');
  });

  test('4338: fason öncül, dal başı, birleşen adım ve başka emirdeki öncülde (Risk r3) giriş kendi istasyonu; birleşende iki öncülün istasyonu aday', async () => {
    const x = await emirKur('uc');
    const op30 = await ucuncu(x.e);
    const kc = await konumu(await istasyonuOku(op30));
    const kb = await konumu(x.b);
    await onculYaz(op30, [x.op10, x.op20]);
    const r = await rotaYeri(op30, x.e);
    assert.deepEqual([r.girisKonumId, [...r.oncekiIstasyonKonumlari].sort((a, b) => a - b)], [kc, [x.ka, kb].sort((a, b) => a - b)], 'birleşen adım');
    await onculYaz(x.op20, []);
    assert.equal((await rotaYeri(x.op20, x.e)).girisKonumId, kb, 'dal başı');
    const y = await emirKur('uc');
    const y30 = await ucuncu(y.e);
    const ky = await konumu(await istasyonuOku(y30));
    await onculYaz(y30, [x.op20]);
    const ry = await rotaYeri(y30, y.e);
    assert.deepEqual([ry.girisKonumId, ry.oncekiIstasyonKonumlari], [ky, []], 'başka emirdeki öncül sayılmaz');
    const z = await emirKur('uc');
    const z30 = await ucuncu(z.e);
    const kz = await konumu(await istasyonuOku(z30));
    await o().sahip.sorgu(
      `UPDATE uretim_emirleri_is_emri SET fason_firmasiz = true, makine_id = NULL, kisi_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 5
        WHERE id = $1`, [z.op20]);
    const f = await rotaYeri(z30, z.e);
    assert.deepEqual([f.girisKonumId, f.oncekiIstasyonKonumlari], [kz, []], 'fason öncül: dönüş kabulle gelir');
    assert.deepEqual([(await rotaYeri(z.op10, z.e)).nereyeKonumId, (await rotaYeri(z.op10, z.e)).sonrakiFasonIsEmriId], [null, z.op20], 'fasondan önceki adımın Nereye\'si firma');
  });

  test('4338: sonraki adım önceki istasyondaki emrin parçasını taşımadan tüketir; başka emrin parçası tüketilmez (Risk r1)', async () => {
    const x = await emirKur();
    assert.equal(await o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: x.e, isEmriId: x.op20, istasyonId: x.b, stokYok: true })), null, 'önceki istasyondaki parça için teslim uyarısı yok');
    const once = Number((await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [x.hm, x.ka, x.s10]))!.m);
    await sayim(x, '5');
    const sonra = Number((await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [x.hm, x.ka, x.s10]))!.m);
    assert.equal(once - sonra, 3, 'önceki istasyondan düşüldü (5 x 0,6)');
    const y = await emirKur();
    // Önceki istasyonda emrin bıraktığı 6'nın yanında hareketsiz (başka emrin) 10 partisiz parça: 15 adet 9 ister, emrinki 6'dır.
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', '10', now() - interval '1 day')", [y.hm, y.ka, y.s10]);
    await assert.rejects(sayim(y, '15'), /bu istasyonda yetmiyor/, 'başka emrin parçası önceki istasyonda alınmaz');
    await sayim(y, '10');
    const kalan = Number((await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [y.hm, y.ka, y.s10]))!.m);
    assert.equal(kalan, 10, 'emrin 6 parçası düşüldü, başka emrin 10 parçası duruyor');
    // Geri alınan sayımın hareketleri neti geri verir (geri alma hareketi aynı emirle ters yöne yazılır).
    await sayim(y, '-10');
    await sayim(y, '10');
    await assert.rejects(sayim(y, '1'), /bu istasyonda yetmiyor/, 'geri alma çifti neti şişirmez');
  });

  // Test (4338 kod bakışı): aynı parti (tedarikçi lotu) öncülün istasyonunda iki emre aittir; emrin payı oraya giren eksi oradan çıkandır.
  test('4338: öncül istasyonda aynı partide başka emrin parçası varken emir yalnız kalan payını alır; oradan teslim ettiği pay ikinci kez sayılmaz', async () => {
    const x = await emirKur();
    const kb = await istasyonaBirak(x, '3');
    // Aynı partide başka emrin 10'u (hareketi bu emre ait değil): fiziksel 13, emrin payı 6 - 3 = 3.
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = miktar + 10 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND kalite_durumu = 'serbest'", [x.hm, x.ka, x.s10]);
    await sayim(x, '10');
    const bakiye = async (k: number) => Number((await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [x.hm, k, x.s10]))!.m ?? 0);
    assert.deepEqual([await bakiye(kb), await bakiye(x.ka)], [0, 10], 'kendi istasyonundaki 3 ve öncüldeki payı 3 düşüldü; başka emrin 10\'u duruyor');
    await assert.rejects(sayim(x, '1'), /bu istasyonda yetmiyor/, 'teslim edilen 3 öncülde yeniden sayılmaz');
    assert.equal(await bakiye(x.ka), 10);
  });

  test('4338: yayından önce sonraki istasyona teslim edilmiş parça orada tüketilir (Risk r2); kendi istasyonuna teslim 400, Nereye listesinde yok (Risk r4)', async () => {
    const x = await emirKur();
    const kb = await istasyonaBirak(x, '1.2');
    await sayim(x, '2');
    const b = Number((await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [x.hm, kb, x.s10]))!.m ?? 0);
    assert.equal(b, 0, 'önce kendi istasyonundaki (teslim edilen) parça düşüldü');
    const kendi = await gonder('operator', akisla(x, { hedef: { istasyonId: x.a }, akis: { isEmriId: x.op10 } }));
    assert.deepEqual([kendi.durum, kendi.govde.mesaj], [400, 'Kaynak ve hedef aynı.'], JSON.stringify(kendi.govde));
    const l = await yerler(x.op10, 'nereye');
    assert.equal(l.some((y) => y.konumId === x.ka), false, 'istasyonun kendisi teslim hedefi olarak sunulmaz');
  });

  // ---- 4369: hurda sayımı önceki adımın parçasını sağlamla aynı yerlerden düşer (Risk k1-k3) ------------------------------------------
  const konumBakiyesi = async (x: Awaited<ReturnType<typeof emirKur>>, k: number) =>
    Number((await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [x.hm, k, x.s10]))!.m ?? 0);
  const eksiSatir = async (x: Awaited<ReturnType<typeof emirKur>>) =>
    Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.hm]))!.n);

  test('4369: parça öncül istasyondayken hurda oradan düşer, kendi istasyonda eksi yazılmaz; yer listesi değişse de geri alma öncüle döner (Risk k2)', async () => {
    const x = await emirKur();
    const kb = (await konumu(x.b))!;
    await hurdaSay(x, '1');
    assert.deepEqual([await konumBakiyesi(x, x.ka), await konumBakiyesi(x, kb), await eksiSatir(x)], [5.4, 0, 0], 'A -0,6; B eksiye düşmedi');
    const fire = await o().vt.sorgu<{ k: number }>("SELECT kaynak_konum_id AS k FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND cikis_nedeni = 'fire'", [x.e, x.hm]);
    assert.deepEqual(fire.map((f) => f.k), [x.ka], 'fire çıkışı öncülün istasyonundan');
    // Giriş yeri sonradan seçilince öncülün istasyonu aday listesinden çıkar; geri alma yine kaydın yerine yazar.
    await yerYaz(x.op20, x.ara, null);
    assert.deepEqual((await rotaYeri(x.op20, x.e)).oncekiIstasyonKonumlari, []);
    await hurdaSay(x, '-1');
    assert.deepEqual([await konumBakiyesi(x, x.ka), await konumBakiyesi(x, kb)], [6, 0], 'hurda geri alınınca A eski hâlinde');
  });

  test('4369: karma: önce kendi istasyonu, sonra öncül; başka emrin öncüldeki parçası alınmaz; yetmezse ret (3340, değişmez)', async () => {
    const x = await emirKur();
    const kb = await istasyonaBirak(x, '0.6');
    await hurdaSay(x, '2');
    assert.deepEqual([await konumBakiyesi(x, kb), await konumBakiyesi(x, x.ka)], [0, 4.8], 'B\'deki 0,6 önce, kalan 0,6 öncülden');
    const y = await emirKur();
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', '10', now() - interval '1 day')", [y.hm, y.ka, y.s10]);
    await assert.rejects(hurdaSay(y, '11'), /bu istasyonda yetmiyor/, 'emrin payı 6; başka emrin 10\'u alınmaz');
    assert.deepEqual([await konumBakiyesi(y, y.ka), await eksiSatir(y)], [16, 0], 'reddedilen hurda hiçbir şey yazmaz');
  });

  test('4369: ilk adımın hurdası yalnız kendi istasyonundan düşer (akışla bırakılan ara alan aday değil)', async () => {
    const x = await emirKur();
    await araya(x, '6', true);
    await assert.rejects(hurdaSay(x, '1', x.op10, x.a), /yetmiyor/);
    assert.equal(await araBakiye(x), 6, 'ara alandaki parçaya dokunulmadı');
  });

  test('4369 (Risk k1): öncül istasyonda emrin son parçası için aynı anda sağlam ve hurda: yalnız biri alır; aynı satırdaki başka emrin payı korunur', async () => {
    const x = await emirKur();
    await sayim(x, '9');
    // Aynı satırda başka emrin 10'u: fiziksel stok ikisine de yeter, yalnız emrin payı (0,6) sınırlar; sınırı öncül kilidi korur.
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = miktar + 10 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND kalite_durumu = 'serbest'", [x.hm, x.ka, x.s10]);
    assert.equal(await konumBakiyesi(x, x.ka), 10.6);
    // Hurda işlemi açıkken sağlam başlar ve bir kilitte bekler; hurda yazılınca sağlam emrin kalan payını yeniden okur (0) ve reddedilir.
    const bekleyen = async () => Number((await o().vt.tek<{ n: string }>(
      "SELECT count(*)::text AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"))!.n) > 0;
    const { ikinci } = await o().vt.tx(async (db) => {
      await hurdaSayimiYansit(db, { uretimEmriId: x.e, isEmriId: x.op20, istasyonId: x.b, kisiId: kisiler.get('operator')!, hurdaNedeniId: 1, fark: '1' });
      const ikinci = sayim(x, '1').then(() => 'yazildi', (h: unknown) => String(h));
      // Yavaş makinede ikinci sayımın kilide varması turla ölçülmez; üst sınır yalnız takılmayı keser.
      const son = Date.now() + 15_000;
      while (Date.now() < son && !(await bekleyen())) await new Promise((r) => { setTimeout(r, 10); });
      assert.equal(await bekleyen(), true, 'sağlam sayım kilitte bekliyor');
      return { ikinci };
    });
    assert.match(await ikinci, /yetmiyor/, 'emrin payı hurdaya gitti; sağlam ikinci kez alamaz');
    assert.deepEqual([await konumBakiyesi(x, x.ka), await eksiSatir(x)], [10, 0], 'emrin 0,6\'sı bir kez düştü');
  });

  // ---- D6: akış hücresinin Onayla gövdesi (STK-UA3) --------------------------------------------------------------------------------
  type Onay = { malzemeId: number; statuId: number | null; istasyonId: number | null; kaynakKonumId: number | null; serbest: string | null; fasonIsEmriId: number | null };
  const onayOku = async (isEmriId: number, yon: 'nereden' | 'nereye') =>
    (await istek<{ onay: Onay | null }>('yonetici', 'GET', `/akis/uretim-akisi/yerler?isEmriId=${String(isEmriId)}&yon=${yon}`)).govde.onay;

  test('4248 D6: Nereye onayı adımın çıktısını (statüsüyle), istasyon konumunu ve oradaki serbest miktarı verir; ekranın kurduğu gövde kabul edilir, hareketi Geri al ucuna gider', async () => {
    const x = await emirKur();
    const n = (await onayOku(x.op10, 'nereye'))!;
    assert.deepEqual(n, { malzemeId: x.hm, statuId: x.s10, istasyonId: x.a, kaynakKonumId: x.ka, serbest: '6', fasonIsEmriId: null });
    const c = await gonder('operator', {
      malzemeId: n.malzemeId, statuId: n.statuId, miktar: n.serbest, kaynak: { konumId: n.kaynakKonumId }, hedef: { istasyonId: x.b },
      uretimEmriId: x.e, birak: true, akis: { isEmriId: x.op10, gerekce: null },
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await onayOku(x.op10, 'nereye'))?.serbest, '0', 'gönderilen parça istasyondan çıktı');
    const ozet = (await o().vt.tx((db) => adimYerOzetleri(db, [{ isEmriId: x.op10, uretimEmriId: x.e, istasyonId: x.a }]))).get(x.op10)!;
    const hareketId = (await o().vt.tek<{ id: number }>('SELECT hareket_id::int AS id FROM stok_teslim WHERE id = $1', [c.govde.teslim.id]))!.id;
    assert.equal(ozet.nereyeTeslim?.hareketId, hareketId, 'hücrenin Geri al kimliği teslimin hareketi');
    // Son adımın çıktısı emrin ürünüdür (statüsüz); istasyonda yoksa serbest 0.
    assert.deepEqual(await onayOku(x.op20, 'nereye'), { malzemeId: x.ym, statuId: null, istasyonId: x.b, kaynakKonumId: (await o().vt.tx((db) => sorgular.istasyonKonumu(db, x.b))) ?? null, serbest: '0', fasonIsEmriId: null });
  });

  test('4248 D6: Nereden onayı adımın girdisi ve isteyen istasyonudur; sonraki adım fasonsa Nereye onayı o adımı verir', async () => {
    const x = await emirKur();
    assert.deepEqual(await onayOku(x.op10, 'nereden'), { malzemeId: x.hm, statuId: null, istasyonId: x.a, kaynakKonumId: null, serbest: null, fasonIsEmriId: null });
    const ist = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: x.hm, miktar: '2', istasyonId: x.a, uretimEmriId: x.e, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(ist.durum, 200, JSON.stringify(ist.govde));
    const f = await emirKur('fason');
    assert.equal((await onayOku(f.op10, 'nereye'))?.fasonIsEmriId, f.op20);
  });
  // 4401 D3: Başka yere taşı = akış teslimini geri al + aynı parçayı aynı kaynaktan yeni hedefe gönder, tek işlemde.
  const baskaYere = (kim: string, hareketId: number, g: Record<string, unknown>, kimlik: string = randomUUID()) =>
    app.inject({
      method: 'POST', url: `/api/stok/hareketler/${String(hareketId)}/baska-yere`, headers: { cookie: cerezler.get(kim) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik },
      payload: { kaynakKimligi: randomUUID(), ...g },
    }).then((c) => ({ durum: c.statusCode, govde: (c.body ? c.json() : undefined) as TeslimCevabi & Hata & { kod?: string } }));
  const sayi = async (sql: string, p: unknown[]) => (await o().vt.tek<{ n: number }>(sql, p))!.n;
  const hareketi = async (teslimId: number) => (await o().vt.tek<{ id: number }>('SELECT hareket_id::int AS id FROM stok_teslim WHERE id = $1', [teslimId]))!.id;
  const teslimDurumu = async (teslimId: number) => (await o().vt.tek<{ durum: string }>('SELECT durum FROM stok_teslim WHERE id = $1', [teslimId]))!.durum;
  const yerdeki = async (x: Awaited<ReturnType<typeof emirKur>>, konumId: number) => Number((await o().vt.tek<{ m: string | null }>(
    'SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [x.hm, konumId, x.s10]))!.m ?? 0);
  const yanlisYere = async (x: Awaited<ReturnType<typeof emirKur>>) => {
    const c = await gonder('operator', akisla(x, { hedef: { konumId: x.ara }, akis: { isEmriId: x.op10, gerekce: 'ORN yanlış yer' } }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { teslimId: c.govde.teslim.id, hareketId: await hareketi(c.govde.teslim.id) };
  };

  test('4401 D3: yanlış ara alana bırakılan parça doğru istasyona tek işlemde; eski teslim iptal, yeni teslim aynı adımın izli teslimi; çift tık tek işlem', async () => {
    const x = await emirKur();
    const y = await yanlisYere(x);
    assert.equal(await yerdeki(x, x.ara), 1.2);
    const kimlik = randomUUID();
    const govde = { hedef: { istasyonId: x.b }, kaynakKimligi: randomUUID() };
    const c = await baskaYere('yonetici', y.hareketId, govde, kimlik);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const ikinci = await baskaYere('yonetici', y.hareketId, govde, kimlik);
    assert.deepEqual([ikinci.durum, ikinci.govde.teslim.id], [200, c.govde.teslim.id], 'aynı istek kimliği aynı cevap');
    assert.equal(await teslimDurumu(y.teslimId), 'iptal');
    assert.equal(c.govde.teslim.durum, 'teslim');
    assert.equal(c.govde.teslim.hedef.istasyonId, x.b);
    assert.deepEqual([await yerdeki(x, x.ara), await yerdeki(x, c.govde.teslim.hedef.konumId), await yerdeki(x, x.ka)], [0, 1.2, 4.8], 'ara alan boş, parça B istasyonunda, kaynak ayrıca düşmedi');
    assert.deepEqual(await izler(c.govde.teslim.id), [{ rota_disi: false, gerekce: null, kaynak_is_emri_id: x.op10, kisi_id: kisiler.get('yonetici') }]);
    const ozet = (await o().vt.tx((db) => adimYerOzetleri(db, [{ isEmriId: x.op10, uretimEmriId: x.e, istasyonId: x.a }]))).get(x.op10)!;
    assert.deepEqual([ozet.nereye?.istasyonId, ozet.nereyeTeslim?.id], [x.b, c.govde.teslim.id]);
  });

  test('4401 D3 ret: aynı yer, çıktığı yer, rota dışı gerekçesiz, akışsız taşıma, kapanmamış teslim; hiçbiri geri almaz', async () => {
    const x = await emirKur();
    const y = await yanlisYere(x);
    const ayni = await baskaYere('yonetici', y.hareketId, { hedef: { konumId: x.ara } });
    assert.deepEqual([ayni.durum, ayni.govde.alan], [400, 'hedef'], JSON.stringify(ayni.govde));
    const cikis = await baskaYere('yonetici', y.hareketId, { hedef: { istasyonId: x.a } });
    assert.deepEqual([cikis.durum, cikis.govde.alan], [400, 'hedef'], JSON.stringify(cikis.govde));
    const fsn = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, $1, 'fason' FROM stok_konum WHERE id = $2 RETURNING id", [`ORN-FSN-${String(x.e)}`, x.ka]))!.id;
    const fasona = await baskaYere('yonetici', y.hareketId, { hedef: { konumId: fsn } });
    assert.deepEqual([fasona.durum, fasona.govde.mesaj], [400, FASONA_ELLE_KAPALI]);
    // Atomiklik: geri alma yazıldıktan sonra yeni gönderim reddedilir (rota dışı, gerekçesiz); ikisi de geri döner.
    const ara2 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, $1, 'ara_alan', 'ORN ara alan 2' FROM stok_konum WHERE id = $2 RETURNING id", [`ORN-ARA2-${String(x.e)}`, x.ka]))!.id;
    const gerekcesiz = await baskaYere('yonetici', y.hareketId, { hedef: { konumId: ara2 } });
    assert.deepEqual([gerekcesiz.durum, gerekcesiz.govde.alan], [400, 'akis.gerekce'], JSON.stringify(gerekcesiz.govde));
    assert.equal(await teslimDurumu(y.teslimId), 'teslim', 'taşıma geri alınmadı');
    assert.deepEqual([await yerdeki(x, x.ara), await yerdeki(x, ara2)], [1.2, 0]);
    const duz = await gonder('operator', akisla(x, { hedef: { istasyonId: x.b } }));
    const akissiz = await baskaYere('yonetici', await hareketi(duz.govde.teslim.id), { hedef: { konumId: x.ara }, gerekce: 'ORN' + ' deneme' });
    assert.deepEqual([akissiz.durum, akissiz.govde.mesaj], [409, BASKA_YERE_AKIS_DEGIL]);
    assert.equal((await baskaYere('yonetici', 987654321, { hedef: { istasyonId: x.b } })).durum, 409, 'teslimi olmayan hareket');
    // Geri alınmış taşıma yeniden taşınmaz.
    assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${String(y.hareketId)}/geri-al`, { aciklama: null })).durum, 200);
    const iptal = await baskaYere('yonetici', y.hareketId, { hedef: { istasyonId: x.b } });
    assert.deepEqual([iptal.durum, iptal.govde.mesaj], [409, BASKA_YERE_KAPALI]);
  });

  test('4401 D3 Risk k4: aynı taşıma aynı anda iki kez başka yere: biri yazar, öteki 409; tek geri alma, tek yeni teslim, bakiye bir kez', async () => {
    const x = await emirKur();
    const y = await yanlisYere(x);
    const ara2 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, $1, 'ara_alan', 'ORN ara alan 3' FROM stok_konum WHERE id = $2 RETURNING id", [`ORN-ARA3-${String(x.e)}`, x.ka]))!.id;
    const [a, b] = await Promise.all([
      baskaYere('yonetici', y.hareketId, { hedef: { istasyonId: x.b } }),
      baskaYere('yonetici', y.hareketId, { hedef: { konumId: ara2 }, gerekce: 'ORN ikinci yer' }),
    ]);
    const durumlar = [a, b].map((c) => c.durum).sort();
    assert.deepEqual(durumlar, [200, 409], JSON.stringify([a.govde, b.govde]));
    assert.equal([a, b].find((c) => c.durum === 409)!.govde.mesaj, BASKA_YERE_KAPALI);
    assert.equal(await sayi('SELECT count(*)::int AS n FROM stok_hareketi WHERE geri_alinan_id = $1', [y.hareketId]), 1, 'tek geri alma');
    assert.equal(await sayi("SELECT count(*)::int AS n FROM stok_teslim WHERE uretim_emri_id = $1 AND durum = 'teslim' AND id <> $2", [x.e, y.teslimId]), 1, 'tek yeni teslim');
    const yeni = [a, b].find((c) => c.durum === 200)!.govde.teslim.hedef.konumId;
    assert.deepEqual([await yerdeki(x, x.ara), await yerdeki(x, yeni), await yerdeki(x, x.ka)], [0, 1.2, 4.8], 'parça bir kez taşındı');
  });

  test('4401 D3 yetki: stok.geri-al yoksa 403 (uç), stok.istek yoksa 403 (servis); ikisi de bir şey yazmaz', async () => {
    const x = await emirKur();
    const y = await yanlisYere(x);
    const op = await baskaYere('operator', y.hareketId, { hedef: { istasyonId: x.b } });
    assert.equal(op.durum, 403, 'operatörde stok.geri-al yok');
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'sevkiyat' ON CONFLICT DO NOTHING");
    try {
      const sv = await baskaYere('sevkiyat', y.hareketId, { hedef: { istasyonId: x.b } });
      assert.equal(sv.durum, 403, JSON.stringify(sv.govde));
    } finally {
      await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.geri-al' AND rol_id = (SELECT id FROM rol WHERE kod = 'sevkiyat')");
    }
    assert.equal(await teslimDurumu(y.teslimId), 'teslim');
  });

  test('4401 D3 Risk k5: yanlış yerde parça kullanıldıysa geri alma ONAY_GEREKLI, taşıma yazılmaz; eksi onayı yalnız stok.eksi-onayla ile', async () => {
    const x = await emirKur();
    const y = await yanlisYere(x);
    // Yanlış yerdeki parçanın bir kısmı oradan başka yere gitti (aynı statüyle).
    const kullan = await gonder('depo', { malzemeId: x.hm, miktar: '0.5', statuId: x.s10, kaynak: { konumId: x.ara }, hedef: { konumId: await kabulKonumu() }, birak: true });
    assert.equal(kullan.durum, 200, JSON.stringify(kullan.govde));
    const red = await baskaYere('yonetici', y.hareketId, { hedef: { istasyonId: x.b } });
    assert.deepEqual([red.durum, red.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(red.govde));
    assert.deepEqual([await teslimDurumu(y.teslimId), await yerdeki(x, x.ara), await yerdeki(x, x.ka)], ['teslim', 0.7, 4.8]);
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.geri-al' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    try {
      const yetkisiz = await baskaYere('depo', y.hareketId, { hedef: { istasyonId: x.b }, eksiOnay: true });
      assert.equal(yetkisiz.durum, 403, 'depoda stok.eksi-onayla yok');
    } finally {
      await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.geri-al' AND rol_id = (SELECT id FROM rol WHERE kod = 'depo')");
    }
    const onayli = await baskaYere('yonetici', y.hareketId, { hedef: { istasyonId: x.b }, eksiOnay: true });
    assert.equal(onayli.durum, 200, JSON.stringify(onayli.govde));
    assert.deepEqual([await yerdeki(x, x.ara), await yerdeki(x, onayli.govde.teslim.hedef.konumId), await yerdeki(x, x.ka)], [-0.5, 1.2, 4.8], 'yanlış yerden gidenin kadarı onaylı eksi kalır');
    assert.equal((await o().vt.tek<{ e: boolean }>('SELECT onayli_eksi AS e FROM stok_hareketi WHERE geri_alinan_id = $1', [y.hareketId]))?.e, true, 'geri alma onaylı eksi');
  });
});
