import assert from 'node:assert/strict';
import { OPERATOR_UYARILARI } from '#paylasilan/sozlesme/operator-uyarilari.ts';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { sayimGovdesi, terminalKurallariCevabi, type TerminalKurallariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { islerCevabi, teslimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { gelecekSepetCevabi, istasyonSepetleriCevabi, istasyonEtiketleriCevabi, isMalzemeleriCevabi, kodCozCevabi, lotBekleyenKartlarCevabi, refakatIziCevabi, refakatLotaBaglaCevabi, refakatKartSatirlariCevabi, refakatPartileriCevabi, refakatPartisiCevabi, refakatPartisiKartiCevabi, sepetTeslimEtCevabi, uretimEtiketiCevabi, istasyonSepetiCevabi, istekMalzemeleriCevabi, malzemeIstegiCevabi, malzemeYerleriCevabi, kisiKoduCevabi, okutarakAlCevabi, okutCozCevabi, teslimCevabi, teslimKutusuCevabi, toplamaAyrintiCevabi, yerdekiStokCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { SepetTeslimEtCevabi, IsMalzemeleriCevabi, IstasyonSepetiCevabi, KodCozCevabi, RefakatPartisiCevabi, RefakatPartisiKartiCevabi, IstekMalzemeleriCevabi, MalzemeIstegiCevabi, MalzemeYerleriCevabi, OkutarakAlCevabi, OkutCozCevabi, TeslimCevabi, TeslimKutusuCevabi, ToplamaAyrintiCevabi, UretimEtiketiCevabi, UretimHazirligiCevabi, YerdekiStokCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adimliEmirAyrintisi, bilesenIkamesiYap, elleEngelleriyle, emirBaslat, emirBitir, emirIptalEt, emirSayim, kararliSayimiSonuclandir, operatorTerminaliyle, sayimKanaliyla, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, bakiyeDegistir, cikisYap, hareket, istasyonKonumuBul, rezerveDegistir, uretimPartisi, emirTamamlamaOku, geriAl, hurdaSayimiYansit, istasyondanTeslimEdilen, kaliteKarariYansit, kisiKodu, konumAc, statuDegistir, suresiDolanTeslimleriIptal, uretimGirdiUyarisi, uretimSayimiYansit, URETIM_ETIKETI_LOTLU } from './servis.ts';
import { etiketTeslimleri, stokAkisKayitlari, teslimEtiketleri } from './disari.ts';
import { emirlerinNetSarfi, emirMalzemeFisleri, emrinRefakatKartlari, istasyonKonumlari, istasyonLotKarari, malzemeStokDurumlari, numuneKarariYansit, numuneTeslimi } from './disari.ts';
import { satirlariOlc } from './servis/uretim.ts';
import { toplamaKapat } from './servis/toplama.ts';
import * as sorgular from './sorgular.ts';
import { BASLATMA_KARTI_BASKA, BASLATMA_KARTI_YOK, KARTSIZ_BASLATMA, bindenMetin } from './kurallar.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';

// Malzeme · Teslim (kart #1208): STK-T1 (stok yok), STK-T2 (yalnız yoldayken kapanır), STK-T3 (iptal gönderenin),
// STK-T4 (alan taraf: istasyon kapsamı ya da depo işlemi), STK-T5 (isteğe bağlı teslim); Hazırlık (STK-H1..H4): listedeki istek,
// kısmi toplama, yolda teslim ve bitişte dağıtım. Her kural için izinli ve reddedilen durum.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'],
  operator: ['stok.istek'],
  kalite: ['stok.istek'],
  // Hazırlık listesi açabilir ama istek karşılayamaz (stok.transfer yok).
  sevkiyat: ['stok.toplama'],
};

interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string; alan?: string }

describe('stok: malzeme · teslim (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let denemeProjeId = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  // 4672: bilgi uyarısını geçici kapatır (before hepsini açar); gövde bitince yeniden açar.
  const uyariKapaliyken = async <T>(u: string, govde: () => Promise<T>): Promise<T> => {
    const yaz = (d: boolean) => o().sahip.sorgu('UPDATE ayar SET deger = $2 WHERE anahtar = $1', [`uretim-emirleri.uyari-${u}`, JSON.stringify(d)]);
    await yaz(false);
    try { return await govde(); } finally { await yaz(true); }
  };
  // Emrin kaynak rotası gerçek bir revizyon olmalı; iptal durumunda açılır ki testin kendi rotasıyla tekil dizinlere çarpmasın.
  const revizyonlar = new Map<number, Promise<number>>();
  const revizyon = (malzemeNo: number): Promise<number> => {
    let id = revizyonlar.get(malzemeNo);
    if (!id) {
      id = o().sahip.tek<{ id: number }>(
        `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
         SELECT k.no, CASE WHEN k.tur = 'mamul' THEN 'mamul' ELSE 'yarimamul' END, 'ZZ', 'iptal', p.id, p.id, now()
           FROM malzeme_katalog_karti k, (SELECT min(id) AS id FROM kisi) p WHERE k.no = $1 RETURNING id`, [malzemeNo]).then((r) => r!.id);
      revizyonlar.set(malzemeNo, id);
    }
    return id;
  };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  // Başlatma ve sayımın HTTP ucu yok (238 H3); terminal bunları Arkon üzerinden uretim-emirleri/disari.ts ile yapar.
  async function uretim<T>(kim: string, is: (db: Db, k: Kullanici) => Promise<T>): Promise<Cevap<T>> {
    try {
      return { durum: 200, govde: await o().vt.tx(async (db) => is(db, (await kullaniciYukle(db, kisiler.get(kim)!))!)) };
    } catch (h) {
      if (h instanceof UygulamaHatasi) return { durum: h.durum, govde: h.govde() as T };
      throw h;
    }
  }
  const terminalKomutu = (kim: string, e: number, yol: string, govde?: unknown) => uretim(kim, (db, k) => {
    if (yol === '/baslat') return emirBaslat(db, k, e);
    if (yol === '/bitir') return emirBitir(db, k, e, (govde as { saglamAdet?: number } | undefined)?.saglamAdet);
    if (yol === '/sayim') return emirSayim(db, k, e, sayimGovdesi.parse(govde));
    throw new Error(`bilinmeyen komut ${yol}`);
  });
  // 4390: terminalin "Malzeme istasyonda yok" satırı (kurulum Uyarır, kullanıcı 11.12). 3340'ı (Durdurur) sınayan testler satırı açıkça yazar.
  const kuralSatiri = (anahtar: string, deger: 'durdur' | 'gec' | null) => deger === null
    ? o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [anahtar])
    : o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $2, $1::jsonb, min(id) FROM kisi
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(deger), anahtar]);
  const malzemeYokSatiri = (deger: 'durdur' | 'gec' | null) => kuralSatiri('uretim-emirleri.terminal-malzeme-yok', deger);
  const kartsizKurali = (deger: 'durdur' | 'gec' | null) => kuralSatiri('uretim-emirleri.terminal-kartsiz-baslatma', deger);
  async function kisiEkle(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const id = await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    });
    kisiler.set(ad, id);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  let sira = 0;
  async function kart(tur: 'hammadde' | 'yarimamul' | 'mamul' | 'hizmet' | 'sarf', birim?: string): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['TSL-DNM-']);
    const r = await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ($1, $2, 'TSL-DNM-', $3, 'aktif', $4, $5, $5, $6) RETURNING no`,
      [`tsl-dnm-${sira}`, tur, sira, JSON.stringify({ id: `tsl-dnm-${sira}`, com: { ad: `Teslim deneme ${sira}`, ...(birim ? { birim } : {}) } }), kisiler.get('yonetici'), tur === 'hizmet' ? 'alinan' : null],
    );
    return r!.no;
  }
  async function istasyon(): Promise<{ id: number; isMerkeziId: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`TIM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`TIS${sira}`, `Deneme istasyon ${sira}`, im!.id]);
    // UE20: iş başlatan operatör bu istasyonda yetkindir. Kapsam testlerinin kişileri yetkin değildir: yetkinlik iş merkezi kapsamını genişletir.
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist!.id]);
    return { id: ist!.id, isMerkeziId: im!.id };
  }
  const kabulKonumu = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const malKabul = async (malzemeId: number, miktar: string) => {
    const c = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const bakiye = async (malzemeId: number, konumId: number, statuId: number | null = null): Promise<string | null> =>
    (await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT DISTINCT FROM $3',
      [malzemeId, konumId, statuId]))?.m ?? null;
  const istasyonKonumu = async (istasyonId: number): Promise<number | null> => o().vt.tx((db) => sorgular.istasyonKonumu(db, istasyonId));
  const gonder = (kim: string, g: Record<string, unknown>) =>
    istek<TeslimCevabi & Hata>(kim, 'POST', '/stok/teslimler/gonder', { statuId: null, not: null, kaynakKimligi: randomUUID(), ...g });
  // 3337: emre giden lotlu hammadde kartla gider; depo malzemenin en eski lotunu emre karta dönüştürür.
  const kartAc = async (uretimEmriId: number, malzemeId: number): Promise<number> => {
    const lot = (await o().vt.tek<{ lot_no: string }>('SELECT lot_no FROM stok_parti WHERE malzeme_id = $1 AND uretim_emri_id IS NULL ORDER BY id LIMIT 1', [malzemeId]))!.lot_no;
    const c = await istek<RefakatPartisiCevabi & Hata>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId, lotKodu: `LOT:${lot}` });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.refakat.id;
  };
  const kutu = async (kim: string): Promise<TeslimKutusuCevabi> => {
    const c = await istek<TeslimKutusuCevabi>(kim, 'GET', '/stok/teslim-kutusu');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return teslimKutusuCevabi.parse(c.govde);
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_teslim');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    // 3478: olaylar varsayılan kapalıdır; bu dosya 3478'den önceki gibi açık olaylarla çalışır.
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    // 4672: bilgi uyarıları kurulumda kapalı; bu dosya uyarı metinlerini sınar, hepsi açık.
    await ortam.sahip.sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.uyari-' || k, 'true', $2 FROM unnest($1::text[]) k",
      [OPERATOR_UYARILARI, kisiler.get('yonetici')]);
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.TESLIM', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    // Yetkisiz rol: stok.istek kaldırılır (rol göçü bütün rollere verir).
    await ortam.sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.istek' AND rol_id = (SELECT id FROM rol WHERE kod = 'sevkiyat')");
    for (const rol of ['depo', 'operator', 'kalite', 'sevkiyat']) await kisiEkle(rol, rol);
    await kisiEkle('operator_kisitli', 'operator');
    await kisiEkle('depo_kisitli', 'depo');
    // 3094 a: yalnız toplama izni olan rol; Stok transferi izni olmadığı için istek ve toplama listelerinde kapsamla süzülür.
    const toplayici = (await ortam.sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('test_toplayici', 'Deneme toplayıcı') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'stok.toplama')", [toplayici]);
    await kisiEkle('toplayici_kisitli', 'test_toplayici');
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  test('yetki: stok.istek olmayan kutuyu okuyamaz, istek ve teslim açamaz; stok.istek stok okumayı açmaz', async () => {
    assert.equal((await istek('sevkiyat', 'GET', '/stok/teslim-kutusu')).durum, 403);
    assert.equal((await istek('sevkiyat', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: 1, miktar: '1', istasyonId: null, not: null, kaynakKimligi: 'x-1' })).durum, 403);
    assert.equal((await gonder('sevkiyat', { malzemeId: 1, miktar: '1', kaynak: { konumId: 1 }, hedef: { konumId: 2 } })).durum, 403);
    assert.equal((await istek('operator', 'GET', '/stok/malzemeler')).durum, 403, 'genel stok listesi açılmaz');
    assert.equal((await istek('operator', 'GET', '/stok/teslim-kutusu')).durum, 200);
    // Akış A provası D2: panel statü adını okur; stok.istek olmayan okuyamaz.
    assert.equal((await istek('operator', 'GET', '/stok/statuler')).durum, 200);
    assert.equal((await istek('oturumsuz', 'GET', '/stok/statuler')).durum, 401);
  });

  test('STK-T1 istek: stok yetmezse "stok yok", yeterse açık; hizmet ve kapsam dışı istasyon reddedilir; aynı kimlik tek kayıt', async () => {
    const h = await kart('hammadde');
    const ac = (kim: string, g: Record<string, unknown>) =>
      istek<MalzemeIstegiCevabi & Hata>(kim, 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: h, miktar: '5', istasyonId: null, not: null, kaynakKimligi: randomUUID(), ...g });
    const yok = await ac('kalite', {});
    assert.equal(yok.durum, 200, JSON.stringify(yok.govde));
    assert.equal(malzemeIstegiCevabi.parse(yok.govde).istek.durum, 'stok_yok');
    assert.equal(yok.govde.istek.istasyonId, null, 'istasyonsuz istek isteyen kişiye');
    await malKabul(h, '5');
    const var_ = await ac('kalite', { kaynakKimligi: 'tek-1' });
    assert.equal(var_.govde.istek.durum, 'acik');
    assert.equal((await ac('kalite', { kaynakKimligi: 'tek-1', miktar: '9' })).govde.istek.id, var_.govde.istek.id, 'aynı kimlik ilk kaydı döner');
    // Başka kişinin aynı kimliği ayrı kayıttır (kimlik kişiye bağlıdır).
    assert.notEqual((await ac('operator', { kaynakKimligi: 'tek-1' })).govde.istek.id, var_.govde.istek.id);
    const hizmet = await ac('kalite', { malzemeId: await kart('hizmet') });
    assert.equal(hizmet.durum, 400, JSON.stringify(hizmet.govde));
    const ist = await istasyon();
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('operator_kisitli'), (await istasyon()).isMerkeziId]);
    assert.equal((await ac('operator_kisitli', { istasyonId: ist.id })).durum, 403, 'kapsam dışı istasyon');
    assert.equal((await ac('operator', { istasyonId: ist.id })).durum, 200, 'kapsamı sınırsız kişi');
    // Depo "stok yok" isteği de hazırlar ve teslim eder.
    const hazir = await istek<MalzemeIstegiCevabi>('depo', 'POST', `/stok/malzeme-istekleri/${yok.govde.istek.id}/hazirla`, { surum: yok.govde.istek.surum });
    assert.equal(hazir.govde.istek.durum, 'hazirlaniyor');
    const isteklerim = (await kutu('kalite')).isteklerim.map((i) => i.id);
    assert.ok(isteklerim.includes(yok.govde.istek.id) && isteklerim.includes(var_.govde.istek.id));
    assert.ok(!(await kutu('depo')).isteklerim.some((i) => i.id === yok.govde.istek.id), 'kutu yalnız kişinin isteklerini gösterir');
  });

  test('istek seçicisi: onaylı stoklanan kartlar, serbest miktar ve statü kırılımı; stoğu olmayan kart da listelenir, onaysız kart listelenmez', async () => {
    const h = await kart('hammadde');
    const bos = await kart('hammadde');
    const onaysiz = await kart('hammadde');
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'taslak' WHERE no = $1", [onaysiz]);
    await malKabul(h, '7');
    const c = await istek<IstekMalzemeleriCevabi>('operator', 'GET', '/stok/istek-malzemeleri?ara=Teslim%20deneme');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const m = istekMalzemeleriCevabi.parse(c.govde).malzemeler;
    assert.equal(m.find((x) => x.id === h)?.kullanilabilir, '7.000');
    assert.equal(m.find((x) => x.id === bos)?.kullanilabilir, '0');
    assert.equal(m.some((x) => x.id === onaysiz), false, 'onaysız kart istenemez, sunulmaz');
  });

  test('STK-T7 nereden: kapsamda tek istasyon varsa o; birden çoksa açık işin istasyonu; ikisi de yoksa boş', async () => {
    await kisiEkle('operator_yerde', 'operator');
    const kisi = kisiler.get('operator_yerde')!;
    const a = await istasyon();
    const b = await istasyon();
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisi, a.isMerkeziId]);
    assert.equal((await kutu('operator_yerde')).buradakiIstasyonId, a.id, 'tek istasyon');
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisi, b.isMerkeziId]);
    assert.equal((await kutu('operator_yerde')).buradakiIstasyonId, null, 'iki istasyon, açık iş yok');
    const e = await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('P-T7', 'Deneme', 5, $1, $2) RETURNING id", [b.id, kisiler.get('yonetici')]);
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_katilim (emir_id, kisi_id, istasyon_id, giris) VALUES ($1, $2, $3, now())', [e!.id, kisi, b.id]);
    assert.equal((await kutu('operator_yerde')).buradakiIstasyonId, b.id, 'açık katılımın istasyonu');
  });

  test('4653 nereden: açık iş yoksa bugün geçerli tek atama (istasyon ya da makinenin istasyonu); kapsam dışı, bitmiş ve başlamamış atama sayılmaz', async () => {
    await kisiEkle('operator_atama', 'operator');
    const kisi = kisiler.get('operator_atama')!;
    const [a, b, c, disarida] = [await istasyon(), await istasyon(), await istasyon(), await istasyon()];
    for (const x of [a, b, c]) await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisi, x.isMerkeziId]);
    const ata = (tablo: 'istasyon_kisi' | 'makine_kisi', hedef: number, gun: string, yuzde: string | null = '100') => o().sahip.sorgu(
      `INSERT INTO ${tablo} (${tablo === 'istasyon_kisi' ? 'istasyon_id' : 'makine_id'}, kisi_id, baslangic, yuzde) VALUES ($1, $2, current_date + $3::int, $4)`, [hedef, kisi, gun, yuzde]);
    const yer = async () => { const k = await kutu('operator_atama'); return [k.buradakiIstasyonId, k.atananIstasyonIdler]; };
    assert.deepEqual(await yer(), [null, []], 'üç istasyon, atama yok: kişi seçer');
    await ata('istasyon_kisi', b.id, '1');
    assert.deepEqual(await yer(), [null, []], 'yarın başlayan atama sayılmaz');
    await ata('istasyon_kisi', b.id, '-3');
    assert.deepEqual(await yer(), [b.id, [b.id]], 'üç istasyonlu kapsamda tek atama: seçim sorulmaz');
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TM-${sira}`, 'ORN tezgah', b.id]))!.id;
    await ata('makine_kisi', makine, '-2');
    assert.deepEqual(await yer(), [b.id, [b.id]], 'makine ataması aynı istasyonu gösterir: tek sayılır');
    const dismakine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TMD-${sira}`, 'ORN tezgah', disarida.id]))!.id;
    await ata('makine_kisi', dismakine, '-2');
    assert.deepEqual(await yer(), [b.id, [b.id]], 'kapsam dışı istasyonun makinesi kullanılmaz, hata çıkmaz');
    await ata('istasyon_kisi', c.id, '-1');
    assert.deepEqual(await yer(), [null, [b.id, c.id]], 'iki istasyona atanmış kişi seçer; listede önce kendi istasyonları');
    await ata('istasyon_kisi', c.id, '0', null);
    assert.deepEqual(await yer(), [b.id, [b.id]], 'bugün biten atama sayılmaz');
    const e = await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('P-4653', 'Deneme', 5, $1, $2) RETURNING id", [a.id, kisiler.get('yonetici')]);
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_katilim (emir_id, kisi_id, istasyon_id, giris) VALUES ($1, $2, $3, now())', [e!.id, kisi, a.id]);
    assert.deepEqual(await yer(), [a.id, [b.id]], 'başka istasyonda açık işi olan atanmış operatörde açık işin istasyonu');
    // Yalnız makineye atanmış kişi: buradaki istasyon makinenin istasyonudur.
    await kisiEkle('operator_makine', 'operator');
    const mk = kisiler.get('operator_makine')!;
    for (const x of [a, b, c]) await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [mk, x.isMerkeziId]);
    const cMakine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TMC-${sira}`, 'ORN tezgah', c.id]))!.id;
    await o().sahip.sorgu("INSERT INTO makine_kisi (makine_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, current_date - 1, '100')", [cMakine, mk]);
    const km = await kutu('operator_makine');
    assert.deepEqual([km.buradakiIstasyonId, km.atananIstasyonIdler], [c.id, [c.id]], 'makine ataması makinenin istasyonunu verir');
  });

  test('STK-T2/T4 teslim: gönderince stok yerinde kalır; alan taraf alınca transfer yazılır, kapanan değişmez', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '10');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    // Depo konumundan göndermek depo işlemi ister.
    assert.equal((await gonder('operator', { malzemeId: h, miktar: '4', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } })).durum, 403);
    const g = await gonder('depo', { malzemeId: h, miktar: '4', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const t = teslimCevabi.parse(g.govde).teslim;
    assert.equal(t.durum, 'yolda');
    assert.match(t.no, /^TS-\d{6}$/);
    assert.equal(t.hedef.istasyonId, a.id);
    const istKonum = (await istasyonKonumu(a.id))!;
    assert.equal(t.hedef.konumId, istKonum, 'istasyon konumu kendiliğinden açıldı');
    // Etiket Merkezi istasyonun konum kodunu disari'dan okur; konumu olmayan istasyon haritada yok.
    const kod = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [istKonum]))!.kod;
    assert.deepEqual([...(await o().vt.tx((db) => istasyonKonumlari(db, [a.id, 999999999])))], [[a.id, { konumId: istKonum, kod }]]);
    assert.equal((await o().vt.tx((db) => istasyonKonumlari(db, []))).size, 0);
    assert.equal(await bakiye(h, kabul), '10.000', 'gönderim stok yazmaz');
    // Kapsam dışındaki kişi alamaz; yetkili kişi kutuda görür. Gönderenin alması: sepet-emir-payi.test.ts (4748).
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [kisiler.get('operator_kisitli'), (await istasyon()).isMerkeziId]);
    assert.equal((await istek('operator_kisitli', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: '4' })).durum, 403);
    assert.ok(!(await kutu('operator_kisitli')).gelenler.some((x) => x.id === t.id));
    assert.ok((await kutu('operator')).gelenler.some((x) => x.id === t.id));
    // Kutunun hedef listeleri: bütün aktif istasyonlar ve rafsız depo alanları.
    const k = await kutu('operator');
    assert.ok(k.hedefIstasyonlar.some((x) => x.id === a.id));
    assert.ok(k.depoKonumlari.some((x) => x.id === kabul));
    const al = await istek<TeslimCevabi>('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: '3.5' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.equal(al.govde.teslim.durum, 'teslim');
    assert.equal(al.govde.teslim.alinan, '3.500');
    assert.equal(await bakiye(h, kabul), '6.500');
    assert.equal(await bakiye(h, istKonum), '3.500');
    const hrk = await o().vt.tek<{ tur: string; kaynak: number; hedef: number }>(
      'SELECT h.tur, h.kaynak_konum_id AS kaynak, h.hedef_konum_id AS hedef FROM stok_teslim t JOIN stok_hareketi h ON h.id = t.hareket_id WHERE t.id = $1', [t.id]);
    assert.deepEqual(hrk, { tur: 'transfer', kaynak: kabul, hedef: istKonum });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: al.govde.teslim.surum, alinan: '1' })).durum, 409, 'kapanan değişmez');
    // Yerdeki stok: kapsamdaki istasyonu okur; depo konumu depo işlemi ister; kapsam dışı istasyon reddedilir.
    const yer = await istek<YerdekiStokCevabi>('operator', 'GET', `/stok/teslim-kutusu/yerdeki-stok?istasyonId=${a.id}`);
    assert.equal(yer.durum, 200, JSON.stringify(yer.govde));
    assert.deepEqual(yerdekiStokCevabi.parse(yer.govde).satirlar.map((x) => [x.malzemeId, x.miktar, x.statuId]), [[h, '3.500', null]]);
    assert.equal((await istek('operator', 'GET', `/stok/teslim-kutusu/yerdeki-stok?konumId=${kabul}`)).durum, 403);
    assert.equal((await istek('depo', 'GET', `/stok/teslim-kutusu/yerdeki-stok?konumId=${kabul}`)).durum, 200);
    assert.equal((await istek('operator_kisitli', 'GET', `/stok/teslim-kutusu/yerdeki-stok?istasyonId=${a.id}`)).durum, 403);
    assert.equal((await istek('operator', 'GET', '/stok/teslim-kutusu/yerdeki-stok')).durum, 400);
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.id}/reddet`, { surum: al.govde.teslim.surum, neden: 'x' })).durum, 409);
    // İstasyon konumu çıkış önerisine ve kullanılabilir stoğa girmez.
    const m = istekMalzemeleriCevabi.parse((await istek('operator', 'GET', `/stok/istek-malzemeleri?ara=${encodeURIComponent('Teslim deneme')}`)).govde).malzemeler;
    assert.equal(m.find((x) => x.id === h)?.kullanilabilir, '6.500');
  });

  test('3088: lotun ikinci okutması sepette katlanmaz, tavanın üstündeki satır korunur; işlem görmüş lot sepete girmez (5419)', async () => {
    const ym = await kart('yarimamul');
    const st = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur)
       SELECT stok_kodu, 'OP 10 Torna', $1, '#2F6FDE', 'YM' FROM malzeme_katalog_karti WHERE no = $2 RETURNING id`, [`adim-${randomBytes(4).toString('hex')}`, ym]))!.id;
    await malKabul(ym, '5');
    const kabul = await kabulKonumu();
    const parti = (await o().vt.tek<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [ym, kabul]))!.p;
    const degistir = (kaynakStatuId: number | null, hedefStatuId: number | null) => o().vt.tx((db) => statuDegistir(db, kisiler.get('yonetici')!, { malzemeId: ym, konumId: kabul, partiId: parti, kaynakStatuId, hedefStatuId, miktar: '5' }));
    // Lotun tamamı statülü: statüsüz bakiye satırı kalmaz.
    await degistir(null, st);
    const red = await istek<Hata>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: ym, kaynakKonumId: kabul, partiId: parti, miktar: '5' });
    assert.equal(red.durum, 400, JSON.stringify(red.govde));
    assert.match(red.govde.mesaj ?? '', /^Bu parça işlem gördü;/);
    await degistir(st, null);
    const satir = async (miktar: string) => {
      const c = await istek<{ satirlar: { id: number; malzemeId: number; miktar: string }[] }>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: ym, kaynakKonumId: kabul, partiId: parti, miktar });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.satirlar.find((x) => x.malzemeId === ym)!;
    };
    assert.equal((await satir('5')).miktar, '5');
    const x = await satir('5');
    assert.equal(x.miktar, '5', 'lot ikinci okutmada iki kez sayılmaz');
    // Stok sonradan azalmış gibi: satır tavanın üstündeyse ekleme onu ne artırır ne tavana indirir.
    await o().vt.sorgu('UPDATE stok_sepet_satiri SET miktar = 8 WHERE id = $1', [x.id]);
    assert.equal((await satir('1')).miktar, '8');
    assert.equal((await istek('depo', 'POST', `/stok/sepet/satirlar/${String(x.id)}/sil`, {})).durum, 200);
  });

  test('istasyondan istasyona: parça statüsüyle taşınır, statü değişmez; gönderilenden fazlası alınamaz', async () => {
    const ym = await kart('yarimamul');
    const a = await istasyon();
    const b = await istasyon();
    const st = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur)
       SELECT stok_kodu, 'OP 10 Torna', $1, '#2F6FDE', 'YM' FROM malzeme_katalog_karti WHERE no = $2 RETURNING id`, [`adim-${randomBytes(4).toString('hex')}`, ym]))!.id;
    await malKabul(ym, '5');
    const kabul = await kabulKonumu();
    const ilk = await gonder('depo', { malzemeId: ym, miktar: '5', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    await istek('operator', 'POST', `/stok/teslimler/${ilk.govde.teslim.id}/teslim-al`, { surum: ilk.govde.teslim.surum, alinan: '5' });
    const aKonum = (await istasyonKonumu(a.id))!;
    // Statüyü üretim verir; burada yalnız kurulum için servis doğrudan çağrılır (uç yetkisi bu testin konusu değil).
    const yariParti = (await o().vt.tek<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [ym, aKonum]))!.p;
    // Hareket fişi işlemin sonunda denetlenir (1385 a): komut uçtaki gibi tek işlemde yazılır.
    await o().vt.tx((db) => statuDegistir(db, kisiler.get('yonetici')!, { malzemeId: ym, konumId: aKonum, partiId: yariParti, kaynakStatuId: null, hedefStatuId: st, miktar: '5' }));
    // 1784: statü kendi kartınındır; başka kart aynı statüye geçemez.
    const baska = await kart('yarimamul');
    await malKabul(baska, '2');
    if (!kisiler.has('mudur')) await kisiEkle('mudur', 'mudur');
    const baskaParti = (await o().vt.tek<{ p: number | null }>('SELECT parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [baska, kabul]))!.p;
    const red = await istek<Hata>('mudur', 'POST', '/stok/statu-degistir', { malzemeId: baska, konumId: kabul, partiId: baskaParti, kaynakStatuId: null, hedefStatuId: st, miktar: '1' });
    assert.deepEqual([red.durum, red.govde.alan], [400, 'hedefStatuId'], JSON.stringify(red.govde));
    const g = await gonder('operator', { malzemeId: ym, miktar: '5', statuId: st, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(g.govde.teslim.statuId, st);
    // Kalite alır (kapsamı sınırsız). Gönderilenden fazlası reddedilir; eksi onayı gönderilse de yok sayılır.
    const fazla = await istek<Hata>('kalite', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '6', eksiOnay: true });
    assert.equal(fazla.durum, 400, JSON.stringify(fazla.govde));
    assert.equal(fazla.govde.kod, 'DOGRULAMA');
    assert.equal(await bakiye(ym, aKonum, st), '5.000', 'kaynak değişmedi');
    const al = await istek<TeslimCevabi>('kalite', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '5' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const bKonum = (await istasyonKonumu(b.id))!;
    assert.equal(await bakiye(ym, bKonum, st), '5.000', 'statüyle geldi');
    assert.equal(await bakiye(ym, bKonum, null), null, 'serbeste dönmedi');
    assert.equal(await bakiye(ym, aKonum, st), null);
  });

  test('istasyon konumu ekranda istasyonun kendi koduyla görünür; saklı konum kodu değişmez', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '3');
    const a = await istasyon();
    const g = await gonder('depo', { malzemeId: h, miktar: '2', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const t = teslimCevabi.parse(g.govde).teslim;
    const istKodu = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM istasyon WHERE id = $1', [a.id]))!.kod;
    assert.equal(t.hedef.kod, istKodu);
    assert.equal((await o().sahip.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [t.hedef.konumId]))!.kod, `IST-${a.id}`);
    const yolda = (await kutu('operator')).gelenler.find((x) => x.id === t.id);
    assert.equal(yolda?.hedef.kod, istKodu, 'teslim kutusu da istasyon kodunu gösterir');
    assert.equal(t.kaynak.kod, 'KABUL', 'depo konumunun kodu olduğu gibi kalır');
  });

  test('STK-T3 iptal yalnız gönderenin; red nedenle kapanır ve stok yazmaz', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '3');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const g1 = (await gonder('depo', { malzemeId: h, miktar: '1', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } })).govde.teslim;
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g1.id}/iptal-et`, { surum: g1.surum })).durum, 403);
    const ip = await istek<TeslimCevabi>('depo', 'POST', `/stok/teslimler/${g1.id}/iptal-et`, { surum: g1.surum });
    assert.equal(ip.govde.teslim.durum, 'iptal');
    const g2 = (await gonder('depo', { malzemeId: h, miktar: '1', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } })).govde.teslim;
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g2.id}/reddet`, { surum: g2.surum, neden: ' ' })).durum, 400);
    const red = await istek<TeslimCevabi>('operator', 'POST', `/stok/teslimler/${g2.id}/reddet`, { surum: g2.surum, neden: 'Yanlış malzeme' });
    assert.equal(red.govde.teslim.durum, 'red');
    assert.equal(red.govde.teslim.redNedeni, 'Yanlış malzeme');
    assert.equal(await bakiye(h, kabul), '3.000');
    assert.equal((await istek('depo', 'POST', `/stok/teslimler/${g2.id}/iptal-et`, { surum: red.govde.teslim.surum })).durum, 409);
    const gonderdiklerim = (await kutu('depo')).gonderdiklerim.map((x) => x.id);
    assert.ok(gonderdiklerim.includes(g1.id) && gonderdiklerim.includes(g2.id));
  });

  test('depoya gelen teslimi depo işlemi olan alır; kaynakla hedef aynıysa reddedilir', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '2');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const g = (await gonder('depo', { malzemeId: h, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } })).govde.teslim;
    await istek('operator', 'POST', `/stok/teslimler/${g.id}/teslim-al`, { surum: g.surum, alinan: '2' });
    const geri = await gonder('operator', { malzemeId: h, miktar: '2', kaynak: { istasyonId: a.id }, hedef: { konumId: kabul } });
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.equal((await istek('kalite', 'POST', `/stok/teslimler/${geri.govde.teslim.id}/teslim-al`, { surum: geri.govde.teslim.surum, alinan: '2' })).durum, 403, 'depo işlemi yok');
    assert.equal((await istek('depo', 'POST', `/stok/teslimler/${geri.govde.teslim.id}/teslim-al`, { surum: geri.govde.teslim.surum, alinan: '2' })).durum, 200);
    assert.equal(await bakiye(h, kabul), '2.000');
    assert.equal((await gonder('operator', { malzemeId: h, miktar: '1', kaynak: { istasyonId: a.id }, hedef: { istasyonId: a.id } })).durum, 400);
  });
  test('QR teslim: okutulan istasyon konumu istasyon olarak çözülür; kaynakta kapsam denetimi istasyonla aynıdır', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '3');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const ilk = (await gonder('depo', { malzemeId: h, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } })).govde.teslim;
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${ilk.id}/teslim-al`, { surum: ilk.surum, alinan: '2' })).durum, 200);
    const istKonum = (await istasyonKonumu(a.id))!;
    const g = await gonder('depo', { malzemeId: h, miktar: '1', kaynak: { konumId: kabul }, hedef: { konumId: istKonum } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(g.govde.teslim.hedef.istasyonId, a.id);
    assert.equal(g.govde.teslim.durum, 'yolda', 'istasyona teslim alan taraf onaylayınca kapanır');
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [kisiler.get('operator_kisitli'), (await istasyon()).isMerkeziId]);
    assert.equal((await gonder('operator_kisitli', { malzemeId: h, miktar: '1', kaynak: { konumId: istKonum }, hedef: { konumId: kabul } })).durum, 403, 'kapsam dışı istasyon konumundan gönderilemez');
    const izinli = await gonder('operator', { malzemeId: h, miktar: '1', kaynak: { konumId: istKonum }, hedef: { konumId: kabul } });
    assert.equal(izinli.durum, 200, JSON.stringify(izinli.govde));
    assert.equal(izinli.govde.teslim.kaynak.istasyonId, a.id);
  });
  test('QR okut: konum her zaman çözülür, stok yalnız alınabilecek yerden; malzeme ve lot kişinin alabileceği yerlerle; bilinmeyen kod', async () => {
    const h = await kart('hammadde');
    const kabulKabul = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: h, miktar: '5', parti: { tedarikciPartiNo: `TP-${sira}` } }] });
    assert.equal(kabulKabul.durum, 200, JSON.stringify(kabulKabul.govde));
    const lot = (await o().sahip.tek<{ id: number; lot: string }>('SELECT id, lot_no AS lot FROM stok_parti WHERE malzeme_id = $1', [h]))!;
    const a = await istasyon();
    const t = (await gonder('depo', { malzemeId: h, miktar: '2', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } })).govde.teslim;
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: '2' })).durum, 200);
    const coz = async (kim: string, kod: string) => {
      const c = await istek<OkutCozCevabi & Hata>(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return okutCozCevabi.parse(c.govde);
    };
    const kabulOp = await coz('operator', 'KABUL');
    assert.deepEqual(kabulOp.tur === 'yer' ? [kabulOp.yer.tur, kabulOp.satirlar] : null, ['kabul', null], 'depo konumu hedef olur, stoğu depo işlemi olmayana açılmaz');
    const kabulDepo = await coz('depo', 'LOC:KABUL');
    assert.ok(kabulDepo.tur === 'yer' && kabulDepo.satirlar!.some((x) => x.malzemeId === h && x.miktar === '3.000'), 'depo işlemi olan konumun stoğunu görür');
    const istKod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE istasyon_id = $1', [a.id]))!.kod;
    const ist = await coz('operator', istKod);
    const istasyonKodu = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM istasyon WHERE id = $1', [a.id]))!.kod;
    assert.deepEqual(ist.tur === 'yer' ? [ist.yer.istasyonId, ist.yer.kod, ist.satirlar?.map((x) => [x.malzemeId, x.miktar])] : null, [a.id, istasyonKodu, [[h, '2.000']]], 'istasyon etiketi istasyonun koduyla');
    const mOp = await coz('operator', `MLZ:${h}`);
    assert.deepEqual(mOp.tur === 'malzeme' ? [mOp.malzeme.id, mOp.parti, mOp.yerler.map((y) => [y.istasyonId, y.miktar])] : null, [h, null, [[a.id, '2.000']]], 'operatör yalnız kapsamdaki istasyondan');
    const mDepo = await coz('depo', String(h));
    assert.deepEqual(mDepo.tur === 'malzeme' ? mDepo.yerler.map((y) => [y.tur, y.miktar]).sort() : null, [['istasyon', '2.000'], ['kabul', '3.000']], 'depo bütün yerleri görür');
    const l = await coz('depo', `LOT:${lot.lot}`);
    assert.deepEqual(l.tur === 'malzeme' ? [l.parti?.id, l.yerler.every((y) => y.partiId === lot.id)] : null, [lot.id, true], 'lot yalnız kendi partisiyle');
    assert.deepEqual(l.tur === 'malzeme' ? [l.malzeme.tur, l.parti?.uretimEmriId] : null, ['hammadde', null], 'kart #95: tür ve partinin emri, Teslim et yönlendirmesi için');
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [kisiler.get('operator_kisitli'), (await istasyon()).isMerkeziId]);
    const kisitli = await coz('operator_kisitli', istKod);
    assert.deepEqual([kisitli.tur, kisitli.tur === 'yer' ? kisitli.satirlar : 'x'], ['yer', null], 'kapsam dışı istasyonun stoğu açılmaz');
    assert.deepEqual(await coz('operator', 'YOK-BOYLE-KOD'), { tur: 'bilinmiyor', kod: 'YOK-BOYLE-KOD' });
    assert.equal((await istek('sevkiyat', 'GET', '/stok/teslim-kutusu/kod-coz?kod=KABUL')).durum, 403, 'stok.istek olmayan okutamaz');
    assert.equal((await istek('oturumsuz', 'GET', '/stok/teslim-kutusu/kod-coz?kod=KABUL')).durum, 401);
  });
  test('614 1a, 3a: raf etiketi rafın açık gözlerini verir; eski refakat kartı (UE:<emir>) teslimde geçmez, emir numarası tanınmaz', async () => {
    const coz = async (kod: string) => {
      const c = await istek<OkutCozCevabi & Hata>('depo', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return okutCozCevabi.parse(c.govde);
    };
    const kod = `R${String(sira % 100).padStart(2, '0')}`.slice(0, 3);
    const depoId = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_depo ORDER BY id LIMIT 1"))!.id;
    const rafId = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_raf (depo_id, kod, tur, numaralama, bolme_sayisi, kat_sayisi, bolme_genislik_m, derinlik_m, kat_araligi_m)
       VALUES ($1, $2, 'palet', 'sirali', 2, 1, 2.7, 1.1, 1.5) RETURNING id`, [depoId, kod]))!.id;
    await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, raf_id, bolme_no, kat_no) VALUES ($1, $2 || '-01-01', 'raf_gozu', $3, 1, 1), ($1, $2 || '-02-01', 'raf_gozu', $3, 2, 1)`, [depoId, kod, rafId]);
    const r = await coz(` raf:${kod.toLowerCase()} `);
    assert.deepEqual(r.tur === 'raf' ? [r.raf.id, r.gozler.map((g) => g.kod).sort(), r.gozler.every((g) => g.tur === 'raf_gozu')] : r, [rafId, [`${kod}-01-01`, `${kod}-02-01`], true]);
    assert.deepEqual(r.tur === 'raf' ? r.gozler.map((g) => g.satirlar) : r, [[], []], '1338 a: depo işlemi olan gözlerin içeriğini alır');
    const op = okutCozCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/kod-coz?kod=RAF:${kod}`)).govde);
    assert.deepEqual(op.tur === 'raf' ? op.gozler.map((g) => g.satirlar) : op, [null, null], 'alamadığı gözün içeriği açılmaz (93 a)');
    assert.deepEqual(await coz('RAF:ZZZ'), { tur: 'bilinmiyor', kod: 'RAF:ZZZ' }, 'olmayan raf');
    assert.deepEqual(await coz('UE:4512'), { tur: 'eski-kart', kod: 'UE:4512', uretimEmriId: 4512 });
    assert.deepEqual(await coz('UE-004512'), { tur: 'bilinmiyor', kod: 'UE-004512' }, 'elle yazılan emir numarası kart değildir');
  });
  test('DEP-64 katalog etiketi: MK:<stok kodu> kartın kendisini çözer (küçük harf ve boşlukla da); bilinmeyen stok kodu ve boş MK tanınmaz', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '4');
    const stokKodu = (await o().sahip.tek<{ kod: string }>('SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE no = $1', [h]))!.kod;
    const coz = async (kod: string) => {
      const c = await istek<OkutCozCevabi & Hata>('depo', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return okutCozCevabi.parse(c.govde);
    };
    for (const kod of [`MK:${stokKodu}`, ` mk: ${stokKodu.toLowerCase()} `]) {
      const m = await coz(kod);
      assert.deepEqual(m.tur === 'malzeme' ? [m.malzeme.id, m.parti, m.yerler.map((y) => [y.tur, y.miktar])] : m, [h, null, [['kabul', '4.000']]], kod);
    }
    assert.deepEqual(await coz('MK:YOK-00000'), { tur: 'bilinmiyor', kod: 'MK:YOK-00000' });
    assert.deepEqual(await coz('MK:'), { tur: 'bilinmiyor', kod: 'MK:' });
  });

  test('Akış A provası D1: iş kutusu teslim bekleyen isteği depo işlemi olana sayar, yolda teslimi olanı saymaz; depo işlemi olmayana null', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '2');
    const a = await istasyon();
    const ist = malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: h, miktar: '2', istasyonId: a.id, not: null, kaynakKimligi: randomUUID() })).govde).istek;
    const sayi = () => o().vt.tx((db) => sorgular.teslimBekleyenIstekSayisi(db, [a.id]));
    const once = await sayi();
    const g = await gonder('depo', { malzemeId: h, miktar: '2', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id }, istekId: ist.id, kartOnayi: true });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    // Kapsamdaki istasyonsuz istekler başka testlerle eşzamanlı değişebilir; bu isteğin düşmesi en az bir eksilmedir.
    assert.ok((await sayi()) <= once - 1);
    const depoKutusu = await istek<{ teslimBekleyenIstek: number | null }>('depo', 'GET', '/stok/is-kutusu');
    assert.equal(depoKutusu.durum, 200, JSON.stringify(depoKutusu.govde));
    assert.equal(typeof depoKutusu.govde.teslimBekleyenIstek, 'number');
    const kaliteKutusu = await istek<{ teslimBekleyenIstek: number | null }>('kalite', 'GET', '/stok/is-kutusu');
    assert.equal(kaliteKutusu.durum, 200, JSON.stringify(kaliteKutusu.govde));
    assert.equal(kaliteKutusu.govde.teslimBekleyenIstek, null);
  });

  test('753 b iş kutusu: depoya gelen onay bekleyen teslimi (istasyondan iade) depo işlemi olana sayar; alınınca düşer; depo işlemi olmayana null', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '2');
    const a = await istasyon();
    const kabul = await kabulKonumu();
    const g = await gonder('depo', { malzemeId: h, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '2' })).durum, 200);
    const sayi = () => o().vt.tx((db) => sorgular.depoyaGelenTeslimSayisi(db));
    const once = await sayi();
    const iade = await gonder('operator', { malzemeId: h, miktar: '1', kaynak: { istasyonId: a.id }, hedef: { konumId: kabul } });
    assert.equal(iade.durum, 200, JSON.stringify(iade.govde));
    // Depoya giden teslimler başka testlerle eşzamanlı değişebilir; bu teslim en az bir artıştır.
    assert.ok((await sayi()) >= once + 1);
    const depoKutusu = await istek<{ depoyaGelenTeslim: number | null }>('depo', 'GET', '/stok/is-kutusu');
    assert.equal(typeof depoKutusu.govde.depoyaGelenTeslim, 'number');
    assert.ok(depoKutusu.govde.depoyaGelenTeslim! >= 1);
    const ara = await sayi();
    assert.equal((await istek('depo', 'POST', `/stok/teslimler/${iade.govde.teslim.id}/teslim-al`, { surum: iade.govde.teslim.surum, alinan: '1' })).durum, 200);
    assert.ok((await sayi()) <= ara - 1, 'alınan teslim sayılmaz');
    assert.equal((await istek<{ depoyaGelenTeslim: number | null }>('kalite', 'GET', '/stok/is-kutusu')).govde.depoyaGelenTeslim, null);
  });

  test('STK-T5 isteğe bağlı teslim: depo isteğin istasyonuna gönderir; teslim alınınca istek alınan miktarla kapanır', async () => {
    const h = await kart('hammadde');
    const baska = await kart('hammadde');
    await malKabul(h, '4');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const b = await istasyon();
    const ac = async (istasyonId: number | null) => malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: h, miktar: '3', istasyonId, not: null, kaynakKimligi: randomUUID(),
    })).govde).istek;
    const ist = await ac(a.id);
    const istekli = (g: Record<string, unknown>) => gonder('depo', { malzemeId: h, miktar: '3', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: ist.id, ...g, kartOnayi: true });
    assert.equal((await istekli({ hedef: { istasyonId: b.id } })).durum, 400, 'başka istasyona');
    assert.equal((await istekli({ malzemeId: baska })).durum, 400, 'başka malzeme');
    assert.equal((await gonder('operator', { malzemeId: h, miktar: '1', kaynak: { istasyonId: b.id }, hedef: { istasyonId: a.id }, istekId: ist.id })).durum, 400, 'depo değil');
    const kisiye = await ac(null);
    assert.equal((await istekli({ istekId: kisiye.id })).durum, 400, 'istasyonsuz istek teslimle bağlanmaz');
    const g = await istekli({});
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(g.govde.teslim.istekId, ist.id);
    // Akış A provası D1: yoldaki teslim istekte görünür; istek açık kalır, teslim alınınca kapanır.
    const yoldaki = malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${ist.id}`)).govde).istek;
    assert.deepEqual([yoldaki.durum, yoldaki.yoldaTeslim], ['acik', { id: g.govde.teslim.id, no: g.govde.teslim.no }]);
    assert.equal(malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${kisiye.id}`)).govde).istek.yoldaTeslim, null);
    const al = await istek<TeslimCevabi>('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '2.5' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const kapandi = malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${ist.id}`)).govde).istek;
    assert.equal(kapandi.durum, 'teslim');
    assert.equal(kapandi.karsilanan, '2.500');
    assert.equal(await bakiye(h, (await istasyonKonumu(a.id))!), '2.500');
    assert.equal((await istekli({ kaynakKimligi: randomUUID() })).durum, 400, 'kapanan isteğe ikinci teslim bağlanmaz');
  });

  test('4746: bir kısmı yolda olan istek kalanıyla depo işi kalır; kalan bir kez gönderilir, eksik alınan ikinci istekte bir kez doğar', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '120');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const ist = malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: h, miktar: '100', istasyonId: a.id, not: null, kaynakKimligi: randomUUID() })).govde).istek;
    const gonderilen = (miktar: string) => gonder('depo', { malzemeId: h, miktar, kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: ist.id, kartOnayi: true });
    const oku = async (id = ist.id) => malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${id}`)).govde).istek;
    const satir = async () => islerCevabi.parse((await istek('depo', 'GET', '/stok/isler')).govde).satirlar.find((x) => x.anahtar === `istek:${String(ist.id)}`);
    const kutu = async () => (await istek<{ teslimBekleyenIstek: number }>('depo', 'GET', '/stok/is-kutusu')).govde.teslimBekleyenIstek;
    const bekleyen = await kutu();
    const ilk = await gonderilen('30');
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.deepEqual((await oku()).yoldaKismi, { yolda: '30', kalan: '70' });
    const kismi = await satir();
    assert.deepEqual([kismi?.durum, kismi?.miktar, kismi?.aciklama, kismi?.eylemler.map((e) => e.anahtar)], ['Kısmen yolda', '70', '30 yolda, 70 kaldı. Hazırlanıp teslim edilecek.', ['teslim-et']]);
    assert.equal(await kutu(), bekleyen, 'kalanı olan istek iş kutusunda da bekler');
    // Kalan gönderilince depo işi biter; üçüncü gönderim açılmaz.
    const son = await gonderilen('70');
    assert.equal(son.durum, 200, JSON.stringify(son.govde));
    assert.equal(son.govde.teslim.aciklama, null, 'kalan kadar gönderim fazla sayılmaz');
    assert.deepEqual([(await oku()).yoldaKismi, await satir(), await kutu()], [null, undefined, bekleyen - 1]);
    assert.equal((await gonderilen('1')).durum, 400, 'tamamı yolda');
    // İlk gönderim 20 alınır: eksik 10 yeniden gönderilebilir, yoldaki 70 ikinci kez istenmez.
    const al = (t: TeslimCevabi, alinan: string) => istek('operator', 'POST', `/stok/teslimler/${t.teslim.id}/teslim-al`, { surum: t.teslim.surum, alinan });
    assert.equal((await al(ilk.govde, '20')).durum, 200);
    const arada = await oku();
    assert.deepEqual([arada.durum, arada.yoldaKismi], ['acik', { yolda: '70', kalan: '10' }]);
    assert.equal((await al(son.govde, '70')).durum, 200);
    const kapandi = await oku();
    assert.deepEqual([kapandi.durum, kapandi.karsilanan], ['teslim', '90.000']);
    const kalanlar = await o().vt.sorgu<{ m: string }>("SELECT miktar::text AS m FROM stok_malzeme_istegi WHERE malzeme_id = $1 AND durum IN ('acik', 'stok_yok')", [h]);
    assert.deepEqual(kalanlar.map((x) => Number(x.m)), [10]);
  });

  test('4746 Risk K1: aynı kalanı iki depocu aynı anda gönderirse biri geçer; yoldaki miktar istek kilidinden sonra okunur', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '300');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const ist = malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: h, miktar: '100', istasyonId: a.id, not: null, kaynakKimligi: randomUUID() })).govde).istek;
    const gonderilen = (miktar: string) => gonder('depo', { malzemeId: h, miktar, kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: ist.id, kartOnayi: true });
    assert.equal((await gonderilen('30')).durum, 200);
    // İstek satırı dışarıda tutulur; iki gönderim de bekleyene kadar bakılır, sonra ikisi sırayla geçer.
    const ikisi = await o().vt.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM stok_malzeme_istegi WHERE id = $1 FOR UPDATE', [ist.id]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const basilan = [gonderilen('70'), gonderilen('70')];
      await kilitteBekleyenler(o().sahip, pid, 2);
      return basilan;
    });
    assert.deepEqual((await Promise.all(ikisi)).map((c) => c.durum).sort(), [200, 400]);
    assert.equal(Number((await o().vt.tek<{ m: string }>("SELECT sum(miktar)::text AS m FROM stok_teslim WHERE istek_id = $1 AND durum = 'yolda'", [ist.id]))!.m), 100);
  });

  test('3924 a: teslim penceresinden sepete atılan lotlar isteği taşır; sepet isteğin istasyonuna gidince istek o teslimlerle kapanır', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '4');
    await malKabul(h, '5');
    const kabul = await kabulKonumu();
    const [a, b] = [await istasyon(), await istasyon()];
    const [l1, l2] = (await o().vt.sorgu<{ id: number }>('SELECT id::int AS id FROM stok_parti WHERE malzeme_id = $1 ORDER BY id', [h])).map((x) => x.id);
    const ac = async (miktar = '6') => malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: h, miktar, istasyonId: a.id, not: null, kaynakKimligi: randomUUID(),
    })).govde).istek;
    type Sepet = { satirlar: { id: number; partiId: number | null; istekId?: number | null; hedef: { istasyonId: number | null } | null }[] };
    const ekle = (g: Record<string, unknown>) => istek<Sepet & Hata>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: h, kaynakKonumId: kabul, ...g });
    const ist = await ac();
    // Hedef verilmezse isteğin istasyonudur; başka hedef, başka malzeme ve kapalı istek bağlanmaz.
    assert.equal((await ekle({ miktar: '4', partiId: l1, istekId: ist.id, hedef: { istasyonId: b.id } })).durum, 400, 'başka istasyon');
    const baska = await kart('hammadde');
    assert.equal((await istek('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: baska, miktar: '1', istekId: ist.id })).durum, 400, 'başka malzeme');
    const e1 = await ekle({ miktar: '4', partiId: l1, istekId: ist.id });
    assert.equal(e1.durum, 200, JSON.stringify(e1.govde));
    const e2 = await ekle({ miktar: '2', partiId: l2, istekId: ist.id, hedef: { istasyonId: a.id } });
    const satirlar = e2.govde.satirlar.filter((x) => x.partiId === l1 || x.partiId === l2);
    assert.deepEqual(satirlar.map((x) => [x.istekId, x.hedef?.istasyonId]), [[ist.id, a.id], [ist.id, a.id]]);
    // İki satır aynı gönderimde gider: ikincisi yoldaki ilk teslime takılmaz; ikisi de isteğe bağlıdır.
    const g = await istek<SepetTeslimEtCevabi>('depo', 'POST', '/stok/sepet/gonder', { satirlar: satirlar.map((x) => ({ satirId: x.id })), kaynakKimligi: randomUUID() });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual([g.govde.teslimler.length, g.govde.kalanlar], [2, []]);
    const teslimler = await o().vt.sorgu<{ id: number; surum: number; miktar: string; istek_id: number | null }>(
      'SELECT id::int AS id, surum, miktar::text AS miktar, istek_id FROM stok_teslim WHERE malzeme_id = $1 ORDER BY id', [h]);
    assert.deepEqual(teslimler.map((t) => t.istek_id), [ist.id, ist.id]);
    for (const t of teslimler) assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: t.miktar })).durum, 200);
    const kapandi = malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${ist.id}`)).govde).istek;
    assert.deepEqual([kapandi.durum, kapandi.karsilanan], ['teslim', '6.000']);
    assert.equal((await ekle({ miktar: '1', partiId: l2, istekId: ist.id })).durum, 400, 'kapanan istek sepete bağlanmaz');
    // 4868: aynı lot isteksiz yeniden eklenince kendi satırıdır; isteğin bağı ve miktarı değişmez.
    const ist2 = await ac('1');
    await ekle({ miktar: '1', partiId: l2, istekId: ist2.id });
    const ayri = (await ekle({ miktar: '1', partiId: l2 })).govde.satirlar.filter((x) => x.partiId === l2);
    assert.deepEqual(ayri.map((x) => [x.istekId, x.hedef?.istasyonId ?? null]), [[ist2.id, a.id], [null, null]]);
  });

  test('3924 a emre bağlı istek (4595 a): kartsız lot sepete atılır, kart gönderimde açılır; başka emrin kartı reddedilir; istek kapanır', async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`T3924-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`T3924M-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const emirAc = async () => (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: mm, adet: 5, teslim: null, kaynakRotaRevizyonId: await revizyon(mm), isEmirleri: [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '1' }],
    }] }))).uretimEmriId;
    const [e, e2] = [await emirAc(), await emirAc()];
    await malKabul(hm, '10');
    const kabul = await kabulKonumu();
    const lot = (await o().vt.tek<{ id: number }>('SELECT id::int AS id FROM stok_parti WHERE malzeme_id = $1 ORDER BY id LIMIT 1', [hm]))!.id;
    const ist = malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: hm, miktar: '3', istasyonId: a.id, uretimEmriId: e, not: null, kaynakKimligi: randomUUID(),
    })).govde).istek;
    type Sepet = { satirlar: { id: number; partiId: number | null; istekId?: number | null; refakat: { id: number } | null }[] };
    const ekle = (g: Record<string, unknown>) => istek<Sepet & Hata & { ayrinti?: { kartsiz?: unknown } }>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: hm, kaynakKonumId: kabul, partiId: lot, miktar: '3', istekId: ist.id, ...g });
    assert.equal((await ekle({ refakatPartisiId: await kartAc(e2, hm) })).durum, 400, 'başka emrin kartı');
    // Kart sorulmaz: satır kartsız yazılır, kart gönderimde açılır.
    const kartsiz = await ekle({});
    assert.equal(kartsiz.durum, 200, JSON.stringify(kartsiz.govde));
    const satir = kartsiz.govde.satirlar.find((x) => x.istekId === ist.id)!;
    assert.equal(satir.refakat, null);
    const g = await istek<SepetTeslimEtCevabi>('depo', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId: satir.id }], kaynakKimligi: randomUUID() });
    assert.deepEqual([g.durum, g.govde.teslimler.length, g.govde.kalanlar], [200, 1, []], JSON.stringify(g.govde));
    assert.equal((await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id = $2 AND durum = 'acik'", [e, lot]))!.n, 1, 'kart gönderimde açıldı');
    assert.equal(g.govde.acilanKartlar?.length, 1, 'sepet cevabı açılan kartı taşır (reçete dışı uyarısı buradan gelir)');
    const t = (await o().vt.tek<{ id: number; surum: number; istek_id: number | null }>('SELECT id::int AS id, surum, istek_id FROM stok_teslim WHERE istek_id = $1', [ist.id]))!;
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: '3' })).durum, 200);
    assert.equal(malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${ist.id}`)).govde).istek.durum, 'teslim');
  });

  test('3187 a, 3191 a teslim penceresi: lotlar sırayla okunur; istek birden çok lottan gönderilir, son parça alınınca kapanır', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '4');
    await malKabul(h, '5');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const [l1, l2] = (await o().vt.sorgu<{ id: number }>('SELECT id::int AS id FROM stok_parti WHERE malzeme_id = $1 ORDER BY id', [h])).map((x) => x.id);
    const lotlar = async (kim: string, ek = '') => istek<{ lotlar: { partiId: number | null; onerilen: string | null; miktar: string }[] }>(kim, 'GET', `/stok/malzemeler/${h}/teslim-lotlari?miktar=6${ek}`);
    const ilk = await lotlar('depo');
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.deepEqual(teslimLotlariCevabi.parse(ilk.govde).lotlar.map((x) => [x.partiId, x.miktar, x.onerilen]), [[l1, '4', '4'], [l2, '5', '2']]);
    assert.deepEqual(teslimLotlariCevabi.parse((await lotlar('depo', '&sira=lifo')).govde).lotlar.map((x) => [x.partiId, x.onerilen]), [[l2, '5'], [l1, '1']], 'son giren önce');
    assert.equal((await lotlar('depo', '&sira=baska')).durum, 400);
    assert.equal((await lotlar('operator')).durum, 403, 'stok okuması olmayan lot listesini okuyamaz');

    const ac = async (istasyonId: number | null) => malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: h, miktar: '6', istasyonId, not: null, kaynakKimligi: randomUUID(),
    })).govde).istek;
    const ist = await ac(a.id);
    const parcalar = [{ konumId: kabul, partiId: l1, miktar: '4', okutuldu: true }, { konumId: kabul, partiId: l2, miktar: '2', okutuldu: false }];
    const lotlarla = (kim: string, id: number, g: Record<string, unknown>) => istek<TeslimCevabi & Hata>(kim, 'POST', `/stok/malzeme-istekleri/${id}/lotlarla-gonder`, { parcalar, kaynakKimligi: randomUUID(), ...g });
    assert.equal((await lotlarla('depo', (await ac(null)).id, {})).durum, 409, 'istasyonsuz istek kişiye teslim edilir');
    assert.equal((await lotlarla('depo', ist.id, { parcalar: [parcalar[0], parcalar[0]] })).durum, 400, 'aynı lot iki kez');
    assert.equal((await lotlarla('depo', ist.id, { parcalar: [parcalar[0], { ...parcalar[1], miktar: '9' }] })).durum, 400, 'lotta olandan fazla');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim WHERE istek_id = $1', [ist.id]))!.n, 0, 'bir parça reddedilince hiçbiri yazılmaz');
    const kimlik = randomUUID();
    const g = await lotlarla('depo', ist.id, { kaynakKimligi: kimlik });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const c = teslimCevabi.parse(g.govde);
    assert.deepEqual([c.teslim, ...(c.ekTeslimler ?? [])].map((t) => [t.istekId, t.miktar, t.aciklama?.includes('Okutulmadı') ?? false]), [[ist.id, '4.000', false], [ist.id, '2.000', true]]);
    const yine = teslimCevabi.parse((await lotlarla('depo', ist.id, { kaynakKimligi: kimlik })).govde);
    assert.deepEqual([yine.teslim.id, yine.ekTeslimler?.[0]?.id], [c.teslim.id, c.ekTeslimler![0]!.id], 'aynı kimlik aynı kayıtları döner');
    const uzun = await lotlarla('depo', ist.id, { kaynakKimligi: kimlik, parcalar: [...parcalar, { konumId: kabul, partiId: null, miktar: '1', okutuldu: false }] });
    assert.equal(uzun.durum, 400, 'aynı kimlikle eklenen yeni parça yoldaki teslim engeline takılır');
    assert.match(uzun.govde.mesaj, /yolda/);
    assert.equal((await lotlarla('depo', ist.id, {})).durum, 400, 'yoldaki teslimi olan isteğe ikinci gönderim');
    const al = (t: { id: number; surum: number; miktar: string }) => istek<TeslimCevabi>('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: t.miktar });
    assert.equal((await al(c.teslim)).durum, 200);
    assert.equal(malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${ist.id}`)).govde).istek.durum, 'acik', 'yolda parça varken istek açık');
    assert.equal((await al(c.ekTeslimler![0]!)).durum, 200);
    const kapandi = malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${ist.id}`)).govde).istek;
    assert.deepEqual([kapandi.durum, kapandi.karsilanan], ['teslim', '6.000']);
    assert.equal(await bakiye(h, (await istasyonKonumu(a.id))!), '6.000');
    await malKabul(h, '4');
    const l3 = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [h]))!.id;
    const ist2 = await ac(a.id);
    const fazla = teslimCevabi.parse((await lotlarla('depo', ist2.id, { parcalar: [{ konumId: kabul, partiId: l2, miktar: '3', okutuldu: true }, { konumId: kabul, partiId: l3, miktar: '4', okutuldu: true }] })).govde);
    assert.deepEqual([fazla.teslim.aciklama, fazla.ekTeslimler?.[0]?.aciklama], [null, 'istenenden fazla (istenen 6)'], 'toplamı istenenden fazla gönderim son parçada notlanır');
  });

  test('STK-U1/U2 üretim sayımı: girdisiz rotada ara adım ürün girmez, son adım istasyon konumuna girer; teslim edilen sayı kilitlidir', async () => {
    const ym = await kart('yarimamul');
    const a = await istasyon();
    const b = await istasyon();
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TT-${sira}`]);
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 10, $3, $4, $5, $6) RETURNING id',
      [`P-U${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    const adim = async (opNo: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad) VALUES ($1, $2, $3, $4, $5) RETURNING id', [e, opNo / 10, opNo, tip!.id, `OP ${opNo}`]))!.id;
    const [op10, op20] = [await adim(10), await adim(20)];
    const statu = async (op: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-U', $1, $2, '#2F6FDE', 'YM') RETURNING id", [`OP ${op}`, `adim-${randomBytes(4).toString('hex')}`]))!.id;
    const [s10, s20] = [await statu(10), await statu(20)];
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== ym ? null : g.opNo === 10 ? s10 : s20));
    const kisi = kisiler.get('operator')!;
    const yansit = (isEmriId: number, fark: string) => o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId: a.id, kisiId: kisi, fark }));
    const sayi = async (st: number) => Number((await bakiye(ym, (await istasyonKonumu(a.id))!, st)) ?? '0');
    const girilen = async () => (await o().vt.tek<{ m: string }>(
      `SELECT coalesce(sum(CASE WHEN tur = 'giris' THEN miktar ELSE -miktar END), 0)::text AS m FROM stok_hareketi
        WHERE uretim_emri_id = $1 AND (tur = 'giris' OR tur = 'geri_alma')`, [e]))!.m;

    await yansit(op10, '4');
    assert.deepEqual([await sayi(s10), Number(await girilen())], [0, 0], 'ara adım: ürün girmez');
    await yansit(op20, '3');
    assert.deepEqual([await sayi(s10), await sayi(s20)], [0, 3], 'son adım: emrin partisiyle giriş');
    await yansit(op20, '2');
    assert.deepEqual([await sayi(s10), await sayi(s20)], [0, 5], 'son adımın her sayımı girer');

    const g = await gonder('operator', { malzemeId: ym, miktar: '3', statuId: s20, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(Number(await o().vt.tx((db) => istasyondanTeslimEdilen(db, { uretimEmriId: e, istasyonId: a.id }))), 3);
    const bos = await istasyon();
    assert.equal(await o().vt.tx((db) => istasyondanTeslimEdilen(db, { uretimEmriId: e, istasyonId: bos.id })), null, 'konumu olmayan istasyon');
    await assert.rejects(yansit(op20, '-3'), /adet teslim edildi; sayı bunun altına düşürülemez/, 'yoldaki 3 adet kilitli');
    assert.deepEqual([await sayi(s10), await sayi(s20)], [0, 5], 'reddedilen düşüş hiçbir şey yazmaz');

    await yansit(op20, '-2');
    assert.deepEqual([await sayi(s10), await sayi(s20)], [0, 3], 'son adımın düşüşü üretim girişinden geri alınır');
    await yansit(op10, '-2');
    assert.deepEqual([await sayi(s10), await sayi(s20)], [0, 3], 'ara adımın düşüşü stoğa dokunmaz');
    assert.equal(Number(await girilen()), 3, 'emrin girilen üretimi stoktakiyle tutarlı');
    adimStatusuCozucusuKaydet(async () => null);
  });

  test('131 b ve 136 a: karar bekleyen sayım stoğa karar bekliyor girer; ret red, onay serbest yapar; teslim kalite durumunu taşır', async () => {
    const ym = await kart('yarimamul');
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TK-${sira}`]);
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 10, $3, $4, $5, $6) RETURNING id',
      [`P-K${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    const op10 = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad) VALUES ($1, 1, 10, $2, $3) RETURNING id', [e, tip!.id, 'OP 10']))!.id;
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-K', 'OP 10', $1, '#2F6FDE', 'YM') RETURNING id", [`kalite-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? s10 : null));
    const kisi = kisiler.get('operator')!;
    const yansit = (fark: string, kaliteDurumu: 'serbest' | 'karar_bekliyor') =>
      o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: op10, istasyonId: a.id, kisiId: kisi, fark, kaliteDurumu }));
    const karar = (karar: 'onay' | 'ret', adet: string) => o().vt.tx((db) => kaliteKarariYansit(db, { uretimEmriId: e, isEmriId: op10, kisiId: kisi, karar, adet, partiler: [{ refakatPartisiId: null, adet }] }));
    const durumlar = async (istasyonId: number) => Object.fromEntries((await o().vt.sorgu<{ k: string; m: string }>(
      'SELECT kalite_durumu AS k, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND miktar > 0 GROUP BY 1',
      [ym, await istasyonKonumu(istasyonId), s10])).map((r) => [r.k, Number(r.m)]));

    await yansit('3', 'serbest');
    await yansit('4', 'karar_bekliyor');
    assert.deepEqual(await durumlar(a.id), { serbest: 3, karar_bekliyor: 4 }, 'karar bekleyen sayım ayrı bakiye satırına girer');
    await yansit('-1', 'karar_bekliyor');
    assert.deepEqual(await durumlar(a.id), { serbest: 3, karar_bekliyor: 3 }, 'karar bekleyen düzeltme serbeste dokunmaz');

    await karar('ret', '2');
    assert.deepEqual(await durumlar(a.id), { serbest: 3, karar_bekliyor: 1, red: 2 }, 'ret: bekleyen red olur, akışta kalır (135)');
    const uyari = () => o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: e, isEmriId: op10, istasyonId: a.id, stokYok: true }));
    assert.equal(await uyari(), 'Bu istasyonda 2 red ve 1 karar bekleyen parça var; bu parçadan yapılan ürün de aynı durumu alır. Kalite kararını bekleyin.');
    assert.equal(await uyariKapaliyken('istasyonda-red', uyari), null, '4672: kapalıyken söylenmez');
    assert.deepEqual(await durumlar(a.id), { serbest: 3, karar_bekliyor: 1, red: 2 }, 'bakiye aynı');
    const g = await gonder('operator', { malzemeId: ym, miktar: '2', statuId: s10, kaliteDurumu: 'red', kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(g.govde.teslim.kaliteDurumu, 'red');
    const fazla = await gonder('operator', { malzemeId: ym, miktar: '2', statuId: s10, kaliteDurumu: 'karar_bekliyor', kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    assert.equal(fazla.durum, 400, 'karar bekleyenden fazlası gönderilemez');
    const al = await istek<TeslimCevabi>('depo', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '2' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.deepEqual(await durumlar(b.id), { red: 2 }, 'red parça red kalır');

    await karar('onay', '5');
    assert.deepEqual(await durumlar(a.id), { serbest: 4 }, 'onay: bulunan kadarı serbest olur');
    assert.deepEqual(await durumlar(b.id), { red: 2 }, 'onay redde dokunmaz');
    assert.equal(await uyari(), null, 'istasyonda karar bekleyen ya da red kalmadı');
    await yansit('-4', 'serbest');
    assert.deepEqual(await durumlar(a.id), {}, 'onaylanan parça sağlam düzeltmesiyle düşer');
    assert.deepEqual((await o().vt.tx((db) => sorgular.bakiyeDefterFarki(db))).filter((f) => f.malzemeId === ym), [], 'defter bakiyeyle tutarlı');
    adimStatusuCozucusuKaydet(async () => null);
  });

  // 4471 D3 (Test T33/T40): "İlk parça kararı beklerken bitirme" Uyarır iken rotalı emrin son adımı karar bekleyenle biter. Bekleyen stokta
  // karar bekliyor kalır; bitiş geri alma ya da fire yazmaz; RED red, ONAY serbest yapar (kalite değişimi); bakiye hareketlerin netidir.
  test('4471 D3 Uyarır: son adım karar bekleyenle biter, stokta karar bekliyor kalır; RED red, ONAY serbest; geri alma ve fire yok', async () => {
    const AYAR = 'uretim-emirleri.terminal-ilk-parca-bitirme';
    const ayar = (deger: string | null) => deger === null
      ? o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [AYAR])
      : o().sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $1, to_jsonb($2::text), min(id) FROM kisi
         ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [AYAR, deger]);
    const ym = await kart('yarimamul');
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TIB-${sira}`]))!.id;
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-IB', 'OP 10', $1, '#2F6FDE', 'YM') RETURNING id", [`ipb-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? s10 : null));
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const emir = async () => {
      const a = await istasyon();
      const m = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TIBM-${a.id}`, 'Tezgah', a.id]))!.id;
      const isEmirleri: IsEmriGirdisi[] = [{ sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: m }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [] }];
      const r = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri }));
      const komut = async (yol: string, govde?: unknown) => {
        const c = await terminalKomutu('operator', r.uretimEmriId, yol, govde);
        assert.equal(c.durum, 200, `${yol}: ${JSON.stringify(c.govde)}`);
        return c.govde as { uyari?: string | null; emir?: { durum: string } };
      };
      await komut('/baslat');
      await komut('/sayim', { tur: 'saglam', adet: 4 });
      return { e: r.uretimEmriId, ie: r.isEmriIdleri[0]!, konum: (await istasyonKonumu(a.id))!, komut };
    };
    const durumlar = async (konum: number) => Object.fromEntries((await o().vt.sorgu<{ k: string; m: string }>(
      'SELECT kalite_durumu AS k, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND miktar > 0 GROUP BY 1',
      [ym, konum, s10])).map((r) => [r.k, Number(r.m)]));
    const hareketler = async (e: number) => (await o().vt.sorgu<{ tur: string }>('SELECT tur FROM stok_hareketi WHERE uretim_emri_id = $1 ORDER BY id', [e])).map((x) => x.tur);
    try {
      await ayar('gec');
      for (const [karar, beklenen] of [['ret', { red: 4 }], ['onay', { serbest: 4 }]] as const) {
        const { e, ie, konum, komut } = await emir();
        assert.deepEqual(await durumlar(konum), { karar_bekliyor: 4 }, `${karar}: ilk parça kapısında sayılan sağlam stoğa karar bekliyor girer`);
        const onceki = await hareketler(e);
        const b = await komut('/bitir');
        assert.equal(b.emir?.durum, 'bitti', `${karar}: son adım bitti, emir bitti`);
        assert.match(b.uyari ?? '', /^Adım bitti; 4 parça Kalite Merkezi kararını bekliyor \(OP 10\)\./);
        assert.deepEqual(await durumlar(konum), { karar_bekliyor: 4 }, `${karar}: bitiş bekleyeni stokta karar bekliyor bırakır`);
        assert.deepEqual(await hareketler(e), onceki, `${karar}: bitiş stok hareketi yazmaz (geri alma, fire yok)`);
        await o().vt.tx((db) => kararliSayimiSonuclandir(db, kisiler.get('yonetici')!, e, karar, ie));
        assert.deepEqual(await durumlar(konum), beklenen, `${karar}: karar kalite durumunu değiştirir`);
        assert.ok(!(await hareketler(e)).some((x) => x === 'geri_alma' || x === 'fire'), `${karar}: geri alma ya da fire yok`);
      }
      assert.deepEqual((await o().vt.tx((db) => sorgular.bakiyeDefterFarki(db))).filter((f) => f.malzemeId === ym), [], 'bakiye hareketlerin netiyle tutarlı');
    } finally { await ayar(null); adimStatusuCozucusuKaydet(async () => null); }
  });

  test('terminal üretim girişi: girdi istasyondan ya da en eski girişten düşülür, taşınan HM adım statüsüne çevrilir, son adımda YM girer; düşüş geri alır', async () => {
    const [ym, hm, hm2] = [await kart('yarimamul'), await kart('hammadde', 'kg'), await kart('hammadde')];
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TU-${sira}`]))!.id;
    const makine = async (istasyonId: number): Promise<number> =>
      (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TUM-${istasyonId}`, 'Tezgah', istasyonId]))!.id;
    const adim = async (sira: number, istasyonId: number, bilesenler: { malzemeNo: number; miktar: string }[]): Promise<IsEmriGirdisi> => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: await makine(istasyonId) }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const isEmirleri = [await adim(1, a.id, [{ malzemeNo: hm, miktar: '2.5' }]), await adim(2, b.id, []), await adim(3, c.id, [{ malzemeNo: hm2, miktar: '0.5' }])];
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri }));
    const statu = async (op: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `uretim-${randomBytes(4).toString('hex')}`]))!.id;
    const [s10, s20] = [await statu(10), await statu(20)];
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== ym ? null : g.opNo === 10 ? s10 : g.opNo === 20 ? s20 : null));
    await malKabul(hm, '100');
    await malKabul(hm2, '50');
    const kabul = await kabulKonumu();
    const [ka, kb, kc] = [await istasyonKonumu(a.id), await istasyonKonumu(b.id), await istasyonKonumu(c.id)];
    const sayi = async (m: number, k: number | null, st: number | null = null) => Number(k === null ? 0 : (await bakiye(m, k, st)) ?? '0');
    const terminal = async (yol: string, govde?: unknown) => {
      const r = await terminalKomutu('operator', e, yol, govde);
      assert.equal(r.durum, 200, `${yol}: ${JSON.stringify(r.govde)}`);
    };
    // Başlatmadan önce hazırlık: eksik girdiye istasyon isteği açılır; depo isteği teslim eder, istasyon teslim alır (kart #1289).
    const hazirla = async (istasyonId: number) => {
      const h = await istek<UretimHazirligiCevabi & Hata>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e, istasyonId });
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      for (const x of h.govde.eksikler) {
        const g = await gonder('depo', { malzemeId: x.malzemeId, miktar: (await istek<MalzemeIstegiCevabi>('depo', 'GET', `/stok/malzeme-istekleri/${x.istek!.id}`)).govde.istek.miktar,
          kaynak: { konumId: kabul }, hedef: { istasyonId }, istekId: x.istek!.id, refakatPartisiId: await kartAc(e, x.malzemeId) });
        assert.equal(g.durum, 200, JSON.stringify(g.govde));
        // Akış A provası 2 Y2: depo "Yolda" görürken operatör panelindeki istek de yoldaki teslimi taşır.
        const yoldaki = (await isMalzemesi(istasyonId))[0]!.malzemeler.find((m) => m.malzemeId === x.malzemeId)!.istek;
        assert.deepEqual([yoldaki?.durum, yoldaki?.yoldaTeslim], ['acik', { id: g.govde.teslim.id, no: g.govde.teslim.no }]);
        const al = await istek<TeslimCevabi>('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: g.govde.teslim.miktar });
        assert.equal(al.durum, 200, JSON.stringify(al.govde));
      }
      return h.govde;
    };

    // Teslim al'daki iş malzemeleri: istasyonda bitmemiş adımın girdisi, bulunduğu yer ve istekle; adım bitene kadar.
    const isMalzemesi = async (istasyonId: number) =>
      isMalzemeleriCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${istasyonId}`)).govde).isler.filter((x) => x.uretimEmriId === e);
    const [is0] = await isMalzemesi(a.id);
    assert.deepEqual([is0?.opNo, is0?.kalanAdet, is0?.malzemeler.map((x) => [x.malzemeId, x.birAdet, x.gereken, x.istasyonda, x.eksik, x.istek])],
      [10, 10, [[hm, '2.5', '25', '0', true, null]]]);
    assert.equal(is0!.malzemeler[0]!.tasinan, false, 'hammadde taşınan değil: depodan istenebilir (3059)');
    assert.ok(is0!.malzemeler[0]!.yerler.length > 0, 'bulunduğu yer');
    assert.equal(is0!.malzemeler[0]!.birim, 'kg', 'birim kartın biriminden gelir');
    assert.equal((await isMalzemesi(c.id))[0]!.malzemeler[0]!.birim, null, 'kartta birim yoksa null, uydurulmaz');
    // 622: önceki adım bitmeden sonraki istasyonda sorulan hazırlık o adımın girdisini orada aramaz, istek açmaz; başlatmayı sıra kuralı reddeder.
    assert.deepEqual((await istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e, istasyonId: c.id })).govde, { hazir: true, eksikler: [] });
    assert.equal((await isMalzemesi(a.id))[0]!.malzemeler[0]!.istek, null, 'OP 10 girdisi için başka istasyona istek açılmadı');
    // İstek kapanır ama girdi hâlâ eksikse bir sonraki başlatma denemesi yeni istek açar.
    const ilk = await istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e, istasyonId: a.id });
    const ilkIstek = ilk.govde.eksikler[0]!.istek!;
    const surum = (await istek<MalzemeIstegiCevabi>('depo', 'GET', `/stok/malzeme-istekleri/${ilkIstek.id}`)).govde.istek.surum;
    assert.equal((await istek('depo', 'POST', `/stok/malzeme-istekleri/${ilkIstek.id}/iptal-et`, { surum })).durum, 200);
    const yeni = (await istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e, istasyonId: a.id })).govde.eksikler[0]!.istek!;
    assert.notEqual(yeni.id, ilkIstek.id, 'kapanan istek yerine yenisi');
    assert.equal((await istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e, istasyonId: a.id })).govde.eksikler[0]!.istek!.id, yeni.id, 'açık istek yinelenmez');
    assert.equal((await isMalzemesi(a.id))[0]!.malzemeler[0]!.istek?.id, yeni.id);
    const h1 = await hazirla(a.id);
    assert.deepEqual(h1.eksikler.map((x) => [x.malzemeId, x.gereken, x.istasyonda, x.yerler.length > 0]), [[hm, '2.5', '0', true]], 'bir adetlik HM eksik; depoda bulundu');
    assert.equal((await hazirla(a.id)).hazir, true, 'teslim alınınca hazır');
    await terminal('/baslat');
    await terminal('/sayim', { tur: 'saglam', adet: 4 });
    // 327 a: ilk parça onaylanana kadar sağlam sayım karar bekler; kapanış adedi onaylı sayımla ölçülür.
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, kisiler.get('yonetici')!, e, 'onay'));
    const ka2 = ka ?? await istasyonKonumu(a.id);
    assert.deepEqual([await sayi(hm, kabul), await sayi(hm, ka2), await sayi(hm, ka2, s10), await sayi(ym, ka2)], [75, 15, 10, 0], 'ilk adım: emrin 25 kg HM\'si istasyona çekildi; 4 x 2,5 kg OP 10 statüsüne çevrilir; ürün girmez');
    const durum = (await o().vt.tx((db) => malzemeStokDurumlari(db, [hm]))).get(hm);
    assert.deepEqual([durum?.toplam, durum?.serbest], ['100.000', '90.000'], 'statülü HM toplamdadır, serbest stokta değildir');
    await terminal('/bitir', { saglamAdet: 4 });
    assert.deepEqual(await isMalzemesi(a.id), [], 'adım bitince liste kalkar');
    const rezerve = async () => (await o().vt.sorgu<{ statu_id: number; miktar: string }>('SELECT statu_id, miktar::text FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2 ORDER BY statu_id', [e, hm]))
      .map((x) => [x.statu_id, Number(x.miktar)]);
    assert.deepEqual(await rezerve(), [[s10, 10]], 'statüye geçen HM emre ayrılır');

    // K2 (kart #1413): sonraki istasyon önceki adımın parçasını teslimsiz çekmez; parça istasyona teslim edilir.
    // İş 556: teslim edilmemiş önceki adım parçası başlatmada ve sayımda söylenir; teslim alınınca kalkar.
    const op20 = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e]))[0]!.id;
    // 4338: giriş yeri seçilmemiş OP 20 parçayı önceki istasyondan da alır; teslim kuralını sınamak için giriş B'nin kendisi seçilir.
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)',
      [op20, await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'))]);
    const tasinanUyarisi = (stokYok: boolean) => o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: e, isEmriId: op20, istasyonId: b.id, stokYok }));
    assert.match((await tasinanUyarisi(false)) ?? '', /^OP 20: OP 10 parçası \(.+\) bu istasyona teslim edilmedi; teslim alınmadan sayılırsa istasyonda eksiye düşer\./, 'terminal Uyarır (kurulum)');
    await malzemeYokSatiri('durdur');
    assert.match((await tasinanUyarisi(false)) ?? '', /^OP 20: OP 10 parçası \(.+\) bu istasyona teslim edilmedi; teslim alınmadan sayım yazılmaz\./, 'terminal Durdurur');
    assert.match((await tasinanUyarisi(true)) ?? '', /OP 10 parçası/, 'sayımda da söylenir');
    const elleTasinan = (await o().vt.tx((db) => elleEngelleriyle(db, () => uretimGirdiUyarisi(db, { uretimEmriId: e, isEmriId: op20, istasyonId: b.id, stokYok: false })))).deger;
    assert.match(elleTasinan ?? '', /teslim edilmedi; teslim alınmadan sayılırsa istasyonda eksiye düşer\. Parçayı teslim alın\./, '5814: ofis girişi elle satırını söyler');
    await malzemeYokSatiri(null);
    assert.equal(await uyariKapaliyken('parca-teslim', () => tasinanUyarisi(false)), null, '4672: kapalıyken söylenmez');
    // 745 (2 b): sonraki istasyonun hazırlığı ve Teslim al'ı önceki adımın statülü parçasını girdi sayar; parça depodan istenmez,
    // bulunduğu istasyondan statüsüyle Malzeme · Teslim ile alınır.
    const hb = await istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e, istasyonId: b.id });
    assert.deepEqual([hb.govde.hazir, hb.govde.eksikler.map((x) => [x.malzemeId, x.gereken, x.istasyonda, x.istek, x.yerler.map((y) => [y.konumId, y.istasyonId, y.miktar])])],
      [false, [[hm, '2.5', '0', null, [[ka2, a.id, '10']]]]], 'OP 10 parçası önceki istasyonda: istek açılmaz, yeri gösterilir');
    assert.deepEqual((await isMalzemesi(b.id))[0]?.malzemeler.map((x) => [x.malzemeId, x.birAdet, x.gereken, x.istasyonda, x.eksik, x.istek, x.tasinan]),
      [[hm, '2.5', '10', '0', true, null, true]], '4772: OP 10 4 sağlamla bitti, OP 20 4 parça işler; Teslim al önceki adımın parçasını işin malzemesi olarak gösterir; taşınan diye işaretli (3059)');
    // Önceki adımın statü satırı bu revizyonda henüz açılmamışsa okuma yazamaz (salt okunur): çözücü 'acilmamis' der, okuma 200 döner ve
    // taşınan parçayı statüsüz stokta aramaz (o statüde stok yoktur). Gerçek çözücü yazma işleminde satırı açar (recete-rota statu.test).
    const asilCozucu = async (_db: Db, g: { malzemeNo: number; opNo: number }) => (g.malzemeNo !== ym ? null : g.opNo === 10 ? s10 : g.opNo === 20 ? s20 : null);
    adimStatusuCozucusuKaydet(async (db, g) => {
      const salt = (await db.tek<{ v: string }>("SELECT current_setting('transaction_read_only') AS v"))?.v === 'on';
      return salt && g.malzemeNo === ym && g.opNo === 10 ? 'acilmamis' : asilCozucu(db, g);
    });
    const acilmamisOkuma = await istek<{ isler: unknown[] }>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${b.id}`);
    assert.equal(acilmamisOkuma.durum, 200, JSON.stringify(acilmamisOkuma.govde));
    assert.deepEqual(isMalzemeleriCevabi.parse(acilmamisOkuma.govde).isler.filter((x) => x.uretimEmriId === e).flatMap((x) => x.malzemeler.filter((m) => m.tasinan)), [],
      'statü satırı açılmamış parça statüsüz stokla eşlenmez');
    adimStatusuCozucusuKaydet(asilCozucu);
    const isteB = (kaynakKonumId: number | null, kaynakKimligi: string, kartOnayi?: boolean, beklenenMiktar?: string) =>
      istek<IsMalzemeleriCevabi & Hata>('operator', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste', { istasyonId: b.id, uretimEmriId: e, opNo: 20, malzemeId: hm, kaynakKonumId, buEmrin: null, kaynakKimligi, ...(beklenenMiktar === undefined ? {} : { beklenenMiktar }), ...(kartOnayi === undefined ? {} : { kartOnayi }) });
    assert.equal((await isteB(null, 'ym-0')).durum, 400, 'önceki adımın parçası depodan istenmez');
    assert.equal((await isteB(kabul, 'ym-1')).durum, 400, 'depo konumundan da alınmaz');
    assert.equal((await o().vt.sorgu('SELECT 1 FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND istasyon_id = $3', [e, hm, b.id])).length, 0, 'reddedilen istek yazılmadı');
    // 4843: istasyondan almada da kişinin onayladığı miktar oradan alınacak miktar değilse yazılmaz.
    const farkli = await isteB(ka2, 'ym-3', true, '9.000');
    assert.deepEqual([farkli.durum, await sayi(hm, ka2, s10)], [409, 10], JSON.stringify(farkli.govde));
    const alB = await isteB(ka2, 'ym-2', true, '10.000');
    assert.equal(alB.durum, 200, JSON.stringify(alB.govde));
    const kb2 = kb ?? await istasyonKonumu(b.id);
    assert.deepEqual([await sayi(hm, ka2, s10), await sayi(hm, kb2, s10), await sayi(hm, kb2)], [0, 10, 0], 'parça statüsüyle geldi, statüsüz stoğa karışmadı');
    assert.equal((await istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e, istasyonId: b.id })).govde.hazir, true, 'teslim alınınca hazır');
    assert.equal(await tasinanUyarisi(false), null, 'teslim alınınca uyarı kalkar');
    await terminal('/baslat');
    await terminal('/sayim', { tur: 'saglam', adet: 3 });
    assert.deepEqual([await sayi(hm, kb2, s10), await sayi(hm, kb2, s20)], [2.5, 7.5], 'ara adım: buraya teslim edilen OP 10 HM, OP 20 olarak çevrilir');
    assert.deepEqual(await rezerve(), [[s10, 2.5], [s20, 7.5]], 'ayrılan statüyle birlikte ilerler');
    await terminal('/bitir', { saglamAdet: 3 });

    // 4698: ara adım parçası hammaddenin biriminde (kg) durur; terminal bir parçalık miktarla adede çevirir. Bitmiş adımın birimi de okunur.
    const sepetler = async (istasyonId: number) => istasyonSepetleriCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${istasyonId}&uretimEmriId=${e}`)).govde);
    const bSepeti = await sepetler(b.id);
    assert.deepEqual(bSepeti.parcaBirimleri, [{ malzemeId: ym, statuId: null, birAdet: 1 }, { malzemeId: hm, statuId: s10, birAdet: 2.5 }, { malzemeId: hm, statuId: s20, birAdet: 2.5 }]);
    assert.deepEqual(bSepeti.cikan.filter((x) => x.statuId === s20).map((x) => [x.malzemeId, x.miktar]), [[hm, '7.500']], '3 parça x 2,5 kg');
    // D4: pencere adet yazıp okusun diye bir parçalık miktar satırla da gelir; gönderilen teslimde, alanın kutusunda ve etiket listesinde de.
    const birAdetler = (l: readonly { statuId: number | null; birAdet?: number | undefined }[], statuId: number) => l.filter((x) => x.statuId === statuId).map((x) => x.birAdet);
    const oku = async <T>(yol: string) => { const c = await istek<T>('operator', 'GET', yol); assert.equal(c.durum, 200, yol); return c.govde; };
    assert.deepEqual(birAdetler(bSepeti.cikan, s20), [2.5]);
    // Aynı hammaddenin işlenmemiş çubuğu parça değildir, kg yazılır; bir adedi bir birim olan üründe ikisi de gelmez.
    const olcusuz = (malzemeId: number, statuId: number | null) => ({ malzemeId, statuId, uretimEmriId: e });
    assert.deepEqual(await o().vt.tx((db) => satirlariOlc(db, [olcusuz(hm, null), olcusuz(hm, s20), olcusuz(ym, null)])),
      [{ ...olcusuz(hm, null), birim: 'kg' }, { ...olcusuz(hm, s20), birAdet: 2.5 }, olcusuz(ym, null)]);
    assert.deepEqual(birAdetler(istasyonSepetiCevabi.parse(await oku(`/stok/teslim-kutusu/sepet?istasyonId=${b.id}`)).satirlar, s20), [2.5]);
    assert.deepEqual(birAdetler(gelecekSepetCevabi.parse(await oku(`/stok/teslim-kutusu/sepet/gelecek?istasyonId=${c.id}`)).satirlar, s20), [2.5]);
    const yolda = await gonder('depo', { malzemeId: hm, miktar: '7.5', statuId: s20, kaynak: { istasyonId: b.id }, hedef: { istasyonId: c.id } });
    assert.equal(yolda.durum, 200, JSON.stringify(yolda.govde));
    assert.deepEqual(birAdetler((await sepetler(c.id)).gelen.yolda, s20), [2.5]);
    await o().sahip.sorgu(`INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, fason, miktar, kisi_id)
      VALUES ($1, $1, $2, $3, $4, $5, 20, 30, false, 5, $6)`, [`ET-D4-${sira}`, kb2, hm, s20, e, kisiler.get('operator')]);
    const basilan = istasyonEtiketleriCevabi.parse(await oku(`/stok/teslim-kutusu/istasyon-etiketleri?istasyonId=${b.id}&uretimEmriId=${e}`)).etiketler;
    assert.deepEqual(basilan.map((x) => [x.tur, x.miktar, x.birAdet]).sort(), [['teslim', '7.500', 2.5], ['uretim-etiketi', '5.000', 2.5]]);
    // Okutulan teslim ve okutulan malzeme kartının gelenleri de aynı ölçüyle açılır; yoksa kutu kg'ı adet diye okur.
    const okut = async (kod: string) => okutCozCevabi.parse(await oku(`/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`));
    const okunan = await okut(yolda.govde.teslim.no);
    assert.deepEqual(okunan.tur === 'teslim' ? [okunan.eylem, okunan.teslim.birAdet] : okunan, ['teslim-al', 2.5]);
    const hmKarti = (await o().vt.sorgu<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND parti_id = $3', [e, hm, yolda.govde.teslim.partiId]))[0];
    assert.ok(hmKarti, 'emre verilen hammadde lotunun kartı');
    const kartOkunan = await okut(`RP:${hmKarti.id}`);
    assert.deepEqual(kartOkunan.tur === 'malzeme' ? birAdetler(kartOkunan.gelenler ?? [], s20) : kartOkunan, [2.5]);
    assert.deepEqual(birAdetler((await istek<TeslimKutusuCevabi>('operator', 'GET', '/stok/teslim-kutusu')).govde.gelenler.filter((x) => x.id === yolda.govde.teslim.id), s20), [2.5]);
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${yolda.govde.teslim.id}/teslim-al`, { surum: yolda.govde.teslim.surum, alinan: '7.5' })).durum, 200);
    assert.deepEqual((await sepetler(b.id)).edilen.map((x) => [x.malzemeId, x.statuId, x.miktar]), [[hm, s20, '7.500']], 'teslim edilen statüsüyle gelir');
    // Kart #1418: eksik girdi bulunduğu yerden tek dokunuşla istenir; rotadaki önceki istasyondan alınır, kalanı depodan istenir.
    const iki = await gonder('depo', { malzemeId: hm2, miktar: '1', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${iki.govde.teslim.id}/teslim-al`, { surum: iki.govde.teslim.surum, alinan: '1' })).durum, 200);
    const yerler = (await isMalzemesi(c.id))[0]!.malzemeler[0]!.yerler;
    assert.ok(yerler.some((y) => y.konumId === ka2 && y.istasyonId === a.id && !y.buEmrin) && yerler.some((y) => y.konumId === kabul && y.istasyonId === null), 'yer türü ve emirsiz parti görünür');
    const iste = (kaynakKonumId: number | null, kaynakKimligi: string, buEmrin: boolean | null = null, kartOnayi?: boolean) =>
      istek<IsMalzemeleriCevabi & Hata & { kod?: string }>('operator', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste', { istasyonId: c.id, uretimEmriId: e, opNo: 30, malzemeId: hm2, kaynakKonumId, buEmrin, kaynakKimligi, ...(kartOnayi === undefined ? {} : { kartOnayi }) });
    assert.equal((await iste(ka2, 'al-0', true)).durum, 400, 'bu emrin partisi yokken emrinkini alma reddedilir');
    // 2931 a: emre alınan lot pencere sormaz; alma yazılır, kart açılır.
    const al = await iste(ka2, 'al-1');
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    // 2944: açılan kart cevapta yalnız kimlik ve etiketle döner; stok okuyamayan operatör de kâğıdın Etiket Merkezi'nde olduğunu öğrenir.
    const kartlar = async () => (await o().vt.sorgu<{ id: number; sira: number }>('SELECT id, sira FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND malzeme_id = $2 ORDER BY id', [e, hm2]));
    const ilkKartlar = await kartlar();
    assert.equal((await istek('operator', 'GET', `/stok/uretim-emirleri/${e}/refakat-partileri`)).durum, 403, 'operatör kartları okuyamaz');
    assert.equal(ilkKartlar.length, 1);
    // 3337-3 a: kendiliğinden açılan kartın adedi de yazılır (emrin bu malzemede kartsız kalanı).
    const emirAdedi = (await o().vt.tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [e]))!.adet;
    assert.equal((await o().vt.tek<{ adet: number | null }>('SELECT adet FROM stok_refakat_partisi WHERE id = $1', [ilkKartlar[0]!.id]))!.adet, emirAdedi);
    assert.deepEqual(al.govde.acilanKartlar?.map((k) => [Object.keys(k).sort(), k.id, k.etiket.endsWith(`-P${String(ilkKartlar[0]!.sira)}`)]),
      [[['etiket', 'id'], ilkKartlar[0]!.id, true]], 'yalnız bu almayla açılan kart, yalnız kimlik ve etiket');
    assert.deepEqual([await sayi(hm2, ka2), await sayi(hm2, kc ?? await istasyonKonumu(c.id))], [0, 1], 'önceki istasyondaki girdi teslim kaydıyla geldi');
    assert.equal((await iste(kc ?? await istasyonKonumu(c.id), 'al-2')).durum, 400, 'kendi istasyonundan alınmaz');
    const depodan = await iste(kabul, 'depo-1');
    assert.equal(depodan.durum, 200, JSON.stringify(depodan.govde));
    const acilan = depodan.govde.isler[0]!.malzemeler[0]!.istek!;
    const acik = (await istek<MalzemeIstegiCevabi>('depo', 'GET', `/stok/malzeme-istekleri/${acilan.id}`)).govde.istek;
    assert.equal(Number(acik.miktar), 0.5, 'eksik miktarla: OP 20 3 sağlamla bitti, 1,5 gereken, 1 istasyonda');
    assert.equal((await iste(null, 'depo-2')).durum, 409, 'açık istek varken ikincisi açılmaz');
    // 3337: depo isteği kartla teslim eder; kart depoda açılır, gönderim kart açmaz.
    const dt = await gonder('depo', { malzemeId: hm2, miktar: acik.miktar, kaynak: { konumId: kabul }, hedef: { istasyonId: c.id }, istekId: acilan.id, refakatPartisiId: await kartAc(e, hm2) });
    assert.equal(dt.durum, 200, JSON.stringify(dt.govde));
    assert.equal(dt.govde.acilanKartlar, undefined, 'kartla gönderim kart açmaz');
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${dt.govde.teslim.id}/teslim-al`, { surum: dt.govde.teslim.surum, alinan: acik.miktar })).durum, 200);
    await hazirla(c.id);
    await terminal('/baslat');
    await terminal('/sayim', { tur: 'saglam', adet: 3 });
    const kc2 = kc ?? await istasyonKonumu(c.id);
    assert.deepEqual([await sayi(hm, kc2, s20), await sayi(hm2, kc2), await sayi(ym, kc2)], [0, 0, 3], 'son adım: taşınan HM ve istasyona çekilen öteki girdi düşülür, YM girer');
    await terminal('/sayim', { tur: 'saglam', adet: -1 });
    assert.deepEqual([await sayi(hm, kc2, s20), await sayi(hm2, kc2), await sayi(ym, kc2)], [2.5, 0.5, 2], 'düşüş: ürün girişi ve sarf geri alınır');
    assert.deepEqual(await rezerve(), [[s10, 2.5], [s20, 2.5]], 'sarf ayrılanı düşer, geri alma geri koyar');
    // Elle: müdür kaldırır (neden zorunlu) ve yeniden ayırır; ayrılmış statülü malzemenin statüsü elle değiştirilemez.
    if (!kisiler.has('mudur')) await kisiEkle('mudur', 'mudur');
    const ayrinti = async () => (await istek<{ rezerveler: { statuId: number; emirNo: string | null; miktar: string }[] }>('mudur', 'GET', `/stok/malzemeler/${hm}`)).govde.rezerveler;
    assert.deepEqual((await ayrinti()).map((x) => [x.statuId, Number(x.miktar), x.emirNo !== null]), [[s10, 2.5, true], [s20, 2.5, true]], 'ayrıntıda emir numarasıyla');
    const govde = { malzemeId: hm, statuId: s10, uretimEmriId: e };
    assert.equal((await istek('operator', 'POST', '/stok/rezerve-kaldir', { ...govde, neden: 'deneme' })).durum, 403, 'yalnız statü değiştirme yetkisi');
    assert.equal((await istek('mudur', 'POST', '/stok/statu-degistir', { malzemeId: hm, konumId: kb2, partiId: null, kaynakStatuId: s10, hedefStatuId: null, miktar: '2.5' })).durum, 400, 'ayrılmışken statü değişmez');
    assert.equal((await istek('mudur', 'POST', '/stok/rezerve-kaldir', { ...govde, neden: ' ' })).durum, 400, 'neden zorunlu');
    assert.equal((await istek('mudur', 'POST', '/stok/rezerve-kaldir', { ...govde, neden: 'Başka emirde kullanılacak' })).durum, 200);
    assert.deepEqual(await rezerve(), [[s20, 2.5]], 'kaldırılan ayrılan silinir');
    assert.equal(await sayi(hm, kb2, s10), 2.5, 'malzeme statüsünü korur');
    assert.equal((await o().vt.tek<{ n: string }>(`SELECT count(*)::text AS n FROM stok_rezerve_kaydi WHERE uretim_emri_id = $1 AND tur = 'kaldir' AND neden = 'Başka emirde kullanılacak'`, [e]))!.n, '1');
    assert.equal((await istek('mudur', 'POST', '/stok/rezerve-et', { ...govde, miktar: '3' })).durum, 400, 'statüdeki ayrılmamış kadar');
    assert.equal((await istek('mudur', 'POST', '/stok/rezerve-et', { ...govde, miktar: '2.5' })).durum, 200);
    assert.deepEqual(await rezerve(), [[s10, 2.5], [s20, 2.5]]);
    // Eşzamanlı ayırma statüdeki stoğu aşmaz: aynı anda gelen yirmi yarımlık istekten yalnız beşi yazar (2,5), ötekiler reddedilir.
    assert.equal((await istek('mudur', 'POST', '/stok/rezerve-kaldir', { ...govde, neden: 'yeniden ayırma' })).durum, 200);
    const yaris = await Promise.all(Array.from({ length: 20 }, () => istek('mudur', 'POST', '/stok/rezerve-et', { ...govde, miktar: '0.5' })));
    assert.deepEqual([yaris.filter((c) => c.durum === 200).length, yaris.filter((c) => c.durum === 400).length], [5, 15], JSON.stringify(yaris.map((c) => c.durum)));
    assert.deepEqual(await rezerve(), [[s10, 2.5], [s20, 2.5]], 'eşzamanlı ayırmadan sonra ayrılan statüdeki stoğu aşmaz');
    // Ayrılan, kaldırılmadıkça o emrindir: başka emre teslim yalnız ayrılmamış kısımdan olur; emrin kendisine gider.
    const baskaEmre = await gonder('mudur', { malzemeId: hm, miktar: '1', statuId: s10, kaynak: { istasyonId: b.id }, hedef: { istasyonId: a.id }, uretimEmriId: e + 100000, kartOnayi: true });
    assert.equal(baskaEmre.durum, 400, 'başka emre ayrılanı aşan teslim reddedilir');
    assert.match(baskaEmre.govde.mesaj, /rezerve/);
    const kendine = await gonder('mudur', { malzemeId: hm, miktar: '1', statuId: s10, kaynak: { istasyonId: b.id }, hedef: { istasyonId: c.id }, uretimEmriId: e, kartOnayi: true });
    assert.equal(kendine.durum, 200, JSON.stringify(kendine.govde));
    assert.equal((await istek('mudur', 'POST', `/stok/teslimler/${kendine.govde.teslim.id}/iptal-et`, { surum: kendine.govde.teslim.surum })).durum, 200);
    assert.equal((await istek<{ satir: { rezerve: string } }>('mudur', 'GET', `/stok/malzemeler/${hm}`)).govde.satir.rezerve, '5', 'malzeme satırında açık emirlere ayrılan');
    const sarf = await o().vt.tek<{ m: string }>(
      `SELECT coalesce(sum(CASE WHEN h.tur = 'cikis' THEN h.miktar ELSE -h.miktar END), 0)::text AS m FROM stok_hareketi h
        WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND (h.cikis_nedeni = 'uretime_sarf' OR (h.tur = 'geri_alma' AND h.hedef_konum_id IS NOT NULL))`, [e, hm]);
    assert.equal(Number(sarf?.m), 5, 'emre verilen net HM sarfı (tamamlamada verilen sayılır): 2 x 2,5');
    const disaridan = (await o().vt.tx((db) => emirlerinNetSarfi(db, [e]))).filter((x) => x.malzemeId === hm);
    assert.deepEqual(disaridan.map((x) => [x.emirId, Number(x.miktar)]), [[e, 5]], 'dışarıya açılan net sarf aynı sayıyı verir');
    // PM-B17: ilk sarf zamanı emrin ilk sarf çıkışıdır.
    const ilkSarf = await o().vt.tek<{ z: string }>(`SELECT to_json(min(zaman)) #>> '{}' AS z FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND tur = 'cikis' AND cikis_nedeni = 'uretime_sarf'`, [e, hm]);
    assert.equal(Date.parse(disaridan[0]!.ilkSarf!), Date.parse(ilkSarf!.z), 'ilk sarf zamanı');
    // Akış Süresi statüde kalışı emrin hareketlerinden okur: tedarikçi partisindeki HM'nin statü çevirmeleri de emre bağlıdır.
    const akis = await o().vt.tx((db) => sorgular.emrinAkisHareketleri(db, e));
    const cevirme = (k: number | null, h: number | null) => akis.filter((x) => x.tur === 'transfer' && x.malzemeId === hm && x.kaynakStatuId === k && x.hedefStatuId === h)
      .reduce((t, x) => t + Number(x.miktar), 0);
    assert.deepEqual([cevirme(null, s10), cevirme(s10, s20)], [10, 7.5], 'OP 10 statüsüne giriş ve OP 20\'ye çevirme emrin akışında');
    // 142 a: sarf ve istasyona teslim rota adımına bağlıdır; adım o istasyondaki emrin adımıdır.
    const adimlar = (await o().vt.tx((db) => adimliEmirAyrintisi(db, e))).isEmirleri.map((i) => ({ id: i.id, istasyonId: i.istasyon?.id ?? null }));
    const sarfAdimlari = await o().vt.sorgu<{ a: number | null }>(
      "SELECT DISTINCT is_emri_id AS a FROM stok_hareketi WHERE uretim_emri_id = $1 AND cikis_nedeni = 'uretime_sarf'", [e]);
    assert.ok(sarfAdimlari.length > 0 && sarfAdimlari.every((x) => x.a !== null), 'her sarf bir adıma bağlı');
    const teslimAdimlari = await o().vt.sorgu<{ a: number | null; k: number }>(
      'SELECT is_emri_id AS a, hedef_konum_id AS k FROM stok_teslim WHERE uretim_emri_id = $1 AND hedef_konum_id = $2', [e, await istasyonKonumu(a.id)]);
    assert.ok(teslimAdimlari.length > 0 && teslimAdimlari.every((x) => x.a !== null), 'istasyona teslim adıma bağlı');
    assert.ok(teslimAdimlari.every((x) => adimlar.some((d) => d.id === x.a && d.istasyonId === a.id)), 'adım hedef istasyonun adımı');
    adimStatusuCozucusuKaydet(async () => null);
  });

  test('142 a: stok hareketi olan bekleyen iş emri silinmez; bağ reddeder (23503), değişmez hareket tetikleyicisine düşmez', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TS-${sira}`]);
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 10, $3, $4, $5, $6) RETURNING id',
      [`P-S${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    const op10 = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad) VALUES ($1, 1, 10, $2, $3) RETURNING id', [e, tip!.id, 'OP 10']))!.id;
    const kabul = await kabulKonumu();
    // Bakiyesiz hareket yalnız tablo sahibiyle yazılır; uygulama kullanıcısında bakiye-defter tetiği reddeder (1692 b).
    await o().sahip.tx((db) => sorgular.hareketYaz(db, {
      tur: 'cikis', malzemeId: hm, partiId: null, partiSecimi: null, kaynakKonumId: kabul, hedefKonumId: null, miktar: '1', onayliEksi: false,
      girisKaynagi: null, cikisNedeni: 'uretime_sarf', uretimEmriId: e, geriAlinanId: null, kisiId: kisiler.get('yonetici')!, aciklama: null,
      kaynakStatuId: null, hedefStatuId: null, kaynakKaliteDurumu: 'serbest', hedefKaliteDurumu: null, isEmriId: op10,
    }));
    await assert.rejects(o().vt.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE id = $1', [op10]), (h: { code?: string }) => h.code === '23503');
    const kalan = await o().vt.tek<{ a: number | null }>('SELECT is_emri_id AS a FROM stok_hareketi WHERE uretim_emri_id = $1', [e]);
    assert.equal(kalan?.a, op10, 'hareketin adım bağı yerinde');
  });

  test('STK-U3 hurda: parçanın HM\'si serbestte kalmaz, fire çıkışıyla düşer; geri alma geri koyar; hurdasız sayım aynı; ilk ve son adım', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TH-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`THM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adim = (sira: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: [adim(1, [{ malzemeNo: hm, miktar: '2.5' }]), adim(2, [])],
    }));
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`uretim-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '100');
    const g = await gonder('depo', { malzemeId: hm, miktar: '25', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '25' })).durum, 200);
    const ka = (await istasyonKonumu(a.id))!;
    const operator = kisiler.get('operator')!;
    const hurda = (isEmriId: number, fark: string) => o().vt.tx((db) => hurdaSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId: a.id, kisiId: operator, hurdaNedeniId: 1, fark }));
    const saglam = (isEmriId: number, fark: string) => o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId: a.id, kisiId: operator, fark }));
    const toplam = async () => (await o().vt.tx((db) => malzemeStokDurumlari(db, [hm]))).get(hm)?.toplam;
    const durum = async () => [Number(await bakiye(hm, ka) ?? 0), Number(await bakiye(hm, ka, s10) ?? 0), Number(await toplam())];

    assert.deepEqual(await durum(), [25, 0, 100]);
    // İlk adım: 2 hurda x 2,5 = 5 HM serbestten fire çıkışıyla düşer, toplam düşer.
    await hurda(op10!, '2');
    assert.deepEqual(await durum(), [20, 0, 95], 'ilk adım hurdası: HM serbestte kalmaz');
    const fire = await o().vt.sorgu<{ m: string; n: string }>("SELECT miktar::text AS m, cikis_nedeni AS n FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND tur = 'cikis'", [e, hm]);
    assert.deepEqual(fire.map((x) => [Number(x.m), x.n]), [[5, 'fire']]);
    // Hurda geri alma aynı miktarı geri koyar; sıfır fark hiçbir şey yazmaz.
    await hurda(op10!, '-1');
    assert.deepEqual(await durum(), [22.5, 0, 97.5], 'geri alma: 2,5 geri girer');
    await hurda(op10!, '0');
    assert.deepEqual(await durum(), [22.5, 0, 97.5]);
    // Hurdasız sayım bugünkü gibi: 4 sağlam 10 HM'yi OP 10 statüsüne çevirir, toplam değişmez.
    await saglam(op10!, '4');
    assert.deepEqual(await durum(), [12.5, 10, 97.5], 'sağlam çevirme aynı kalır');
    // Son adım: parçanın HM'si önceki adımın statüsünden (OP 10) düşer; serbest dokunulmaz.
    await hurda(op20!, '1');
    assert.deepEqual(await durum(), [12.5, 7.5, 95], 'son adım hurdası önceki statüden düşer');
    await hurda(op20!, '-1');
    assert.deepEqual(await durum(), [12.5, 10, 97.5], 'son adım geri alma statüye döner');
    // 3340: istasyonda yetmeyen hurda payı eksiye yazılmaz; hurda yazılmaz, bulunan da düşülmez.
    await assert.rejects(hurda(op10!, '20'), /^UygulamaHatasi: Hammadde \(TSL-DNM-\d+\) bu istasyonda yetmiyor; 27\.5 eksik\./);
    assert.deepEqual(await durum(), [12.5, 10, 97.5], 'reddedilen hurda stoğa dokunmaz');
    adimStatusuCozucusuKaydet(async () => null);
  });

  test('iş 558, 3340: son adım önceki adımın parçasını yalnız kendi istasyonundan düşer; yoksa sayım ve hurda yazılmaz; teslim gelince yazılır', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde', 'kg')];
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`T558-${sira}`]))!.id;
    const makine = async (istasyonId: number) => (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`T558M-${istasyonId}`, 'Tezgah', istasyonId]))!.id;
    const adim = async (sira: number, istasyonId: number, bilesenler: { malzemeNo: number; miktar: string }[]): Promise<IsEmriGirdisi> => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: await makine(istasyonId) }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym),
      isEmirleri: [await adim(1, a.id, [{ malzemeNo: hm, miktar: '0.6' }]), await adim(2, b.id, [])],
    }));
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`uretim-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '100');
    const g = await gonder('depo', { malzemeId: hm, miktar: '6', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '6' })).durum, 200);
    const operator = kisiler.get('operator')!;
    const saglam = (isEmriId: number, istasyonId: number, fark: string) => o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId, kisiId: operator, fark }));
    const hurda = (isEmriId: number, istasyonId: number, fark: string) => o().vt.tx((db) => hurdaSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId, kisiId: operator, hurdaNedeniId: 1, fark }));
    const toplam = async () => Number((await o().vt.tx((db) => malzemeStokDurumlari(db, [hm]))).get(hm)?.toplam);
    const statuToplami = async () => Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2', [hm, s10]))!.m);

    await saglam(op10!, a.id, '10');
    const ka = (await istasyonKonumu(a.id))!;
    assert.deepEqual([Number(await bakiye(hm, ka, s10)), await toplam()], [6, 100], 'OP 10: 10 x 0,6 kg statüye çevrilir, toplam değişmez');
    // 4338: giriş yeri seçilmemiş OP 20 parçayı önceki istasyondan da alır; teslim kuralını sınamak için giriş B'nin kendisi seçilir.
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)',
      [op20, await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'))]);
    assert.match((await o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: e, isEmriId: op20!, istasyonId: b.id, stokYok: true }))) ?? '', /OP 10 parçası .+ bu istasyona teslim edilmedi/);

    // Parça OP 20'ye teslim edilmeden sayılmaz: başka istasyondan düşülmez (K2), eksiye de düşülmez (3340); hurda da yazılmaz.
    await assert.rejects(saglam(op20!, b.id, '9'), /^UygulamaHatasi: Önceki adımın parçası \(TSL-DNM-\d+\) bu istasyonda yetmiyor; 5\.4 eksik\./);
    await assert.rejects(hurda(op20!, b.id, '1'), /^UygulamaHatasi: Önceki adımın parçası \(TSL-DNM-\d+\) bu istasyonda yetmiyor; 0\.6 eksik\./);
    assert.deepEqual([Number(await bakiye(hm, ka, s10)), await statuToplami(), await toplam()], [6, 6, 100], 'OP 10 istasyonuna dokunulmaz, eksi yazılmaz');
    // Parça teslim edilince sayım ve hurda yazılır.
    const t = await gonder('depo', { malzemeId: hm, miktar: '6', statuId: s10, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '6' })).durum, 200);
    const kb = (await istasyonKonumu(b.id))!;
    assert.equal((await saglam(op20!, b.id, '9')).uyari, null);
    assert.equal((await hurda(op20!, b.id, '1')).uyari, null);
    assert.deepEqual([Number(await bakiye(hm, kb, s10)), await statuToplami(), await toplam()], [0, 0, 94]);
    const fire = await o().vt.sorgu<{ m: string }>("SELECT miktar::text AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND cikis_nedeni = 'fire' AND kaynak_konum_id = $3", [e, hm, kb]);
    assert.deepEqual(fire.map((x) => Number(x.m)), [0.6]);
    // Sayım düşüşü eksi sarfı geri alır.
    await saglam(op20!, b.id, '-1');
    assert.deepEqual([await statuToplami(), await toplam()], [0.6, 94.6]);
    adimStatusuCozucusuKaydet(async () => null);
  });

  // 4697: önceki adımın parçası teslim alınmadan sonraki adım. Risk K1: yoldayken sayılan parça teslim alınınca kapanır, reddedilirse eksi
  // satır iş listesinde ve emir numarasıyla geçilen kurallarda kalır.
  test('4697: teslim alınmamış parçayla başlatma ayarla geçer, ilk adımda geçmez; yoldaki parçanın sayımı teslimle kapanır, rette eksi görünür kalır', async () => {
    const teslimGecisi = (deger: string | null) => deger === null
      ? o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.onceki-teslim-gecisi'")
      : o().sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.onceki-teslim-gecisi', $1::jsonb, min(id) FROM kisi
         ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(deger)]);
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`T4697-${sira}`]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const operator = kisiler.get('operator')!;
    const KARTSIZ = { refakatPartisiId: null, gerekce: null };
    // OP 10 on adet üretti (6 kg, a istasyonunda); OP 20 b istasyonunda, girişi b'nin kendisidir.
    const kur = async () => {
      const [ym, hm] = [await kart('yarimamul'), await kart('hammadde', 'kg')];
      const [a, b] = [await istasyon(), await istasyon()];
      const makine = async (istasyonId: number) => (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`T4697M-${istasyonId}`, 'Tezgah', istasyonId]))!.id;
      const adim = async (no: number, istasyonId: number, bilesenler: { malzemeNo: number; miktar: string }[]): Promise<IsEmriGirdisi> => ({
        sira: no, opNo: no * 10, ad: `Adım ${no}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: await makine(istasyonId) }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
      });
      const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
        projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym),
        isEmirleri: [await adim(1, a.id, [{ malzemeNo: hm, miktar: '0.6' }]), await adim(2, b.id, [])],
      }));
      const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
      const s10 = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`uretim-${randomBytes(4).toString('hex')}`]))!.id;
      adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
      await malKabul(hm, '6');
      const g = await gonder('depo', { malzemeId: hm, miktar: '6', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
      assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '6' })).durum, 200);
      const baslat = (isEmriId: number, okutma: { refakatPartisiId: number | null; gerekce: null } = KARTSIZ) => uretim<Hata & { uyari: string | null }>('operator', (db, k) => emirBaslat(db, k, e, undefined, undefined, isEmriId, okutma) as unknown as Promise<Hata & { uyari: string | null }>);
      await kartsizKurali('durdur');
      const ilk = await baslat(op10!);
      assert.deepEqual([ilk.durum, ilk.govde.mesaj], [409, KARTSIZ_BASLATMA], 'ilk adımın hammaddesi bu ayarla geçilmez');
      await kartsizKurali(null);
      await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: op10!, istasyonId: a.id, kisiId: operator, fark: '10' }));
      await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)',
        [op20, await o().vt.tx((db) => istasyonKonumuBul(db, b.id, 'istasyonId'))]);
      const izler = () => o().sahip.sorgu<{ kural: string; kip: string; adim: number }>(
        "SELECT kural, kip, is_emri_id AS adim FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 AND kural IN ('onceki-teslim', 'malzeme-yok') ORDER BY id", [e]);
      const miktarlar = async () => {
        const m = async (istasyonId: number) => Number(await bakiye(hm, (await istasyonKonumu(istasyonId))!, s10) ?? 0);
        return { onceki: await m(a.id), burada: await m(b.id), toplam: Number((await o().vt.tx((db) => malzemeStokDurumlari(db, [hm]))).get(hm)?.toplam) };
      };
      const yola = async () => {
        const t = await gonder('depo', { malzemeId: hm, miktar: '6', statuId: s10, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
        assert.equal(t.durum, 200, JSON.stringify(t.govde));
        return t.govde.teslim;
      };
      const say = (fark: string) => uretim('operator', (db) => operatorTerminaliyle(db, () => sayimKanaliyla(db, 'terminal',
        () => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: op20!, istasyonId: b.id, kisiId: operator, fark }))));
      return { e, op20: op20!, hm, baslat, izler, miktarlar, yola, say };
    };
    const TESLIMSIZ = /Önceki adımın parçası bu istasyonda teslim alınmadan iş başladı/;
    try {
      await teslimGecisi('durdur');
      const d = await kur();
      const ret = await d.baslat(d.op20);
      assert.deepEqual([ret.durum, ret.govde.mesaj], [409, KARTSIZ_BASLATMA], 'Durdur; kartsız başlatma kuralı Uyarır olsa da');
      assert.deepEqual(await d.izler(), []);

      await teslimGecisi('direkt');
      const s = await d.baslat(d.op20);
      assert.equal(s.durum, 200, JSON.stringify(s.govde));
      assert.doesNotMatch(s.govde.uyari ?? '', TESLIMSIZ, 'Direkt geç uyarı göstermez');
      assert.deepEqual(await d.izler(), [{ kural: 'onceki-teslim', kip: 'gec', adim: d.op20 }]);
      assert.deepEqual(await o().sahip.sorgu('SELECT id FROM stok_refakat_baslatma WHERE uretim_emri_id = $1 AND is_emri_id = $2', [d.e, d.op20]), [],
        'okutulmamış kart ya da yazılmamış gerekçe kayda girmez');

      // Kurulum değeri Uyarıyla geç (kullanıcı 22.12).
      await teslimGecisi(null);
      await malzemeYokSatiri(null);
      const u = await kur();
      const yanlis = await u.baslat(u.op20, { refakatPartisiId: 2147483000, gerekce: null });
      assert.deepEqual([yanlis.durum, yanlis.govde.mesaj], [409, BASLATMA_KARTI_YOK], 'okutulan yanlış kart ayarla geçilmez');
      assert.deepEqual(await u.izler(), []);
      const once = await u.miktarlar();
      assert.deepEqual(once, { onceki: 6, burada: 0, toplam: 6 });
      const t = await u.yola();
      const b = await u.baslat(u.op20);
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      assert.match(b.govde.uyari ?? '', TESLIMSIZ);
      assert.deepEqual(await u.miktarlar(), once, 'başlatma stok yazmaz');
      assert.equal((await u.say('5')).durum, 200);
      assert.deepEqual(await u.miktarlar(), { onceki: 6, burada: -3, toplam: 3 }, 'yoldaki parça serbest değildir: istasyon eksiye düşer');
      assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: '6' })).durum, 200);
      assert.deepEqual(await u.miktarlar(), { onceki: 0, burada: 3, toplam: 3 }, 'teslimle eksi kapanır, düşüm tektir');

      const r = await kur();
      const rt = await r.yola();
      assert.equal((await r.baslat(r.op20)).durum, 200);
      assert.equal((await r.say('5')).durum, 200);
      const reddet = await istek<Hata>('operator', 'POST', `/stok/teslimler/${rt.id}/reddet`, { surum: rt.surum, neden: 'Yanlış parça' });
      assert.equal(reddet.durum, 200, JSON.stringify(reddet.govde));
      assert.deepEqual(await r.miktarlar(), { onceki: 6, burada: -3, toplam: 3 }, 'rette eksi kalır');
      assert.deepEqual(await r.izler(), [{ kural: 'onceki-teslim', kip: 'gec', adim: r.op20 }, { kural: 'malzeme-yok', kip: 'gec', adim: r.op20 }], 'eksi, emir ve adımıyla geçilen kurallarda');
      const pano = await istek<{ eksiBakiye: number }>('depo', 'GET', '/stok/is-kutusu');
      assert.equal(pano.durum, 200, JSON.stringify(pano.govde));
      assert.ok(pano.govde.eksiBakiye >= 1, 'eksi bakiye iş listesinde sayılır');
    } finally {
      await teslimGecisi(null);
      await malzemeYokSatiri(null);
      await kartsizKurali(null);
      adimStatusuCozucusuKaydet(async () => null);
    }
  });

  test('335 emir başına fiş: sarf sağlam ve hurda düşümünün, üretimden giriş sağlam girişin net toplamı; düzeltme düşülür; hurda ayrıca verilir', async () => {
    const [ym, hm] = [await kart('yarimamul', 'ADET'), await kart('hammadde', 'KG')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TF-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TFM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adim = (sira: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: [adim(1, [{ malzemeNo: hm, miktar: '2.5' }]), adim(2, [])],
    }));
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`uretim-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '100');
    const g = await gonder('depo', { malzemeId: hm, miktar: '25', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '25' })).durum, 200);
    const operator = kisiler.get('operator')!;
    const hurda = (isEmriId: number, fark: string) => o().vt.tx((db) => hurdaSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId: a.id, kisiId: operator, hurdaNedeniId: 1, fark }));
    const saglam = (isEmriId: number, fark: string) => o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId: a.id, kisiId: operator, fark }));
    const fis = async () => {
      const f = (await o().vt.tx((db) => emirMalzemeFisleri(db, [e, e + 100000]))).get(e)!;
      const satir = (x: { malzemeId: number; stokKodu: string | null; birim: string | null; miktar: string }) => [x.malzemeId, x.birim, Number(x.miktar), x.stokKodu?.startsWith('TSL-DNM-')];
      return { sarf: f.sarf.map(satir), giris: f.giris.map(satir), hurda: f.hurda.map(satir) };
    };
    const kodlar = new Map((await o().vt.sorgu<{ no: number; kod: string }>('SELECT no, stok_kodu AS kod FROM malzeme_katalog_karti WHERE no = ANY($1::int[])', [[ym, hm]])).map((x) => [x.no, x.kod]));

    assert.deepEqual(await fis(), { sarf: [], giris: [], hurda: [] }, 'emir açılınca boş fiş');
    assert.deepEqual((await o().vt.tx((db) => emirMalzemeFisleri(db, [e + 100000]))).get(e + 100000), { sarf: [], giris: [], hurda: [] }, 'hareketi olmayan emir de boş fişle döner');
    await saglam(op10!, '4');
    assert.deepEqual(await fis(), { sarf: [], giris: [], hurda: [] }, 'ara adımın statü çevirmesi fişe girmez');
    await saglam(op20!, '3');
    assert.deepEqual(await fis(), { sarf: [[hm, 'KG', 7.5, true]], giris: [[ym, 'ADET', 3, true]], hurda: [] }, 'son adım: 3 x 2,5 sarf, 3 giriş');
    await hurda(op10!, '2');
    assert.deepEqual(await fis(), { sarf: [[hm, 'KG', 12.5, true]], giris: [[ym, 'ADET', 3, true]], hurda: [[hm, 'KG', 5, true]] }, 'hurda sarfı artırır, ayrıca da verilir');
    await saglam(op20!, '-1');
    await hurda(op10!, '-1');
    assert.deepEqual(await fis(), { sarf: [[hm, 'KG', 7.5, true]], giris: [[ym, 'ADET', 2, true]], hurda: [[hm, 'KG', 2.5, true]] }, 'düzeltme sarftan, girişten ve hurdadan düşer');
    const f = (await o().vt.tx((db) => emirMalzemeFisleri(db, [e]))).get(e)!;
    assert.deepEqual([f.sarf[0]!.stokKodu, f.giris[0]!.stokKodu], [kodlar.get(hm), kodlar.get(ym)], 'stok kodu kartın kodu');
    // 337 a: net sarf (saat, proje maliyeti) hurdada düşülen HM'yi de sayar; hurda geri alınınca yalnız geri alınan kadar düşer.
    assert.deepEqual((await o().vt.tx((db) => emirlerinNetSarfi(db, [e]))).map((x) => [x.malzemeId, Number(x.miktar)]), [[hm, 7.5]], 'net sarf fişin sarfıyla aynı');
    // 339 a: tamamlamanın verileni de hurdada düşülen HM'yi sayar. K-1 a: tüketim fiilidir, plandan kalan sarf yazılmaz (kalan 0).
    const hmSatiri = (await o().vt.tx((db) => emirTamamlamaOku(db, e))).bilesenler.find((b) => b.malzemeId === hm);
    assert.deepEqual([Number(hmSatiri?.brut), Number(hmSatiri?.verilen), Number(hmSatiri?.kalan)], [25, 7.5, 0], 'tamamlama verileni net sarfla aynı');
    adimStatusuCozucusuKaydet(async () => null);
  });

  test('3437: tamamlama okumasında alternatifle ikame edilen bileşen alınan ve istenen kartın kodunu taşır; ikamesiz bileşende ve emirde null', async () => {
    const [ym, hm, alt, diger] = [await kart('yarimamul', 'ADET'), await kart('hammadde', 'KG'), await kart('hammadde', 'KG'), await kart('hammadde', 'KG')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TIK-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TIKM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adim = (bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const ac = async () => (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 2, teslim: null, kaynakRotaRevizyonId: await revizyon(ym),
      isEmirleri: [adim([{ malzemeNo: hm, miktar: '2' }, { malzemeNo: diger, miktar: '1' }])],
    }))).uretimEmriId;
    const [e, ikamesiz, kartli] = [await ac(), await ac(), await ac()];
    await o().vt.tx((db) => bilesenIkamesiYap(db, kisiler.get('yonetici')!, { uretimEmriId: e, anaNo: hm, alternatifNo: alt, kaynak: 'Satın alma ST-DENEME' }));
    await o().vt.tx((db) => bilesenIkamesiYap(db, kisiler.get('yonetici')!, { uretimEmriId: kartli, anaNo: hm, alternatifNo: alt, kaynak: 'Satın alma ST-DENEME', kart: { setId: null, metin: 'ORN Alüminyum mil · 6082' } }));
    const kodlar = new Map((await o().vt.sorgu<{ no: number; kod: string }>('SELECT no, stok_kodu AS kod FROM malzeme_katalog_karti WHERE no = ANY($1::int[])', [[hm, alt]])).map((x) => [x.no, x.kod]));
    const ikameler = async (emirId: number) => (await o().vt.tx((db) => emirTamamlamaOku(db, emirId))).bilesenler.map((b) => [b.malzemeId, b.ikame ?? null]);
    assert.deepEqual(await ikameler(e), [[alt, { kod: kodlar.get(alt), istenenKod: kodlar.get(hm), kart: null }], [diger, null]], 'ikameli bileşen alınan ve istenen kodla; kartsız ikamede kart null');
    assert.deepEqual(await ikameler(kartli), [[alt, { kod: kodlar.get(alt), istenenKod: kodlar.get(hm), kart: 'ORN Alüminyum mil · 6082' }], [diger, null]], '4143: kartla ikamede kartın metni');
    assert.deepEqual(await ikameler(ikamesiz), [[hm, null], [diger, null]], 'başka emrin ikamesi bu emre geçmez');
  });

  test('kart #1289 girdi uyarısı: girdisiz rotada başlatmada söylenir; girdi hiçbir yerde serbest değilse stokta yok; stok gelince ve sonraki adımda yok', async () => {
    await malzemeYokSatiri('durdur');
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TGU-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TGUM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adim = (sira: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const ac = (isEmirleri: IsEmriGirdisi[]) => o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: ym, adet: 5, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri }));
    const uyari = (e: { uretimEmriId: number; isEmriIdleri: number[] }, i: number, stokYok = false) =>
      o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: e.uretimEmriId, isEmriId: e.isEmriIdleri[i]!, istasyonId: a.id, stokYok }));

    const girdisiz = await ac([adim(1, []), adim(2, [])]);
    assert.match((await uyari(girdisiz, 0)) ?? '', /^OP 10: rotada girdi tanımlı değil; sayım stoktan malzeme düşmez/);
    assert.equal(await uyari(girdisiz, 0, true), null, 'sayımda girdisiz uyarısı yinelenmez');

    const girdili = await ac([adim(1, [{ malzemeNo: hm, miktar: '1' }]), adim(2, [])]);
    assert.match((await uyari(girdili, 0)) ?? '', /^OP 10: girdi stokta yok \(.+\); malzeme istasyona gelmeden sayım yazılmaz/);
    assert.match((await uyari(girdili, 0, true)) ?? '', /girdi stokta yok/, 'sayımda da söylenir');
    assert.equal(await uyari(girdili, 1), null, 'kendi girdisi olmayan sonraki adım taşınanla yürür');
    await malKabul(hm, '3');
    assert.match((await uyari(girdili, 0)) ?? '', /^OP 10: girdi istasyona teslim edilmedi \(.+\); sayım depodan düşmez; teslim alınmadan sayım yazılmaz/, '562 2 b: depodan düşülmez, uyarılır');
    const elle = (await o().vt.tx((db) => elleEngelleriyle(db, () => uretimGirdiUyarisi(db, { uretimEmriId: girdili.uretimEmriId, isEmriId: girdili.isEmriIdleri[0]!, istasyonId: a.id, stokYok: false })))).deger;
    assert.match(elle ?? '', /sayım depodan düşmez; teslim alınmadan sayılırsa istasyonda eksiye düşer\./, '5814: ofis girişinde terminalin Durdur satırı geçmez');
    // 4390: terminalin "Malzeme istasyonda yok" satırı Uyarır iken uyarı sayımın eksiye düşeceğini söyler (sayım yazılmaz demez).
    await malzemeYokSatiri(null);
    try {
      assert.match((await uyari(girdili, 0)) ?? '', /^OP 10: girdi istasyona teslim edilmedi \(.+\); sayım depodan düşmez; teslim alınmadan sayılırsa istasyonda eksiye düşer\. Malzemeyi teslim alın\.$/);
      assert.match((await uyari(await ac([adim(1, [{ malzemeNo: await kart('hammadde'), miktar: '1' }])]), 0)) ?? '',
        /^OP 10: girdi stokta yok \(.+\); malzeme istasyona gelmeden sayılırsa istasyonda eksiye düşer\. Malzemeyi istasyona teslim ettirin\.$/);
    } finally {
      await malzemeYokSatiri(null);
    }
    // 4672 (karar 21.12 madde 3 a): kapalı bilgi uyarısı metin üretmez; öteki uyarı kendi ayarıyla kalır.
    const ayarla = (u: string, d: boolean) => o().sahip.sorgu('UPDATE ayar SET deger = $2 WHERE anahtar = $1', [`uretim-emirleri.uyari-${u}`, JSON.stringify(d)]);
    await ayarla('girdi-teslim', false);
    await ayarla('rotada-girdi-yok', false);
    try {
      assert.equal(await uyari(girdili, 0), null, 'girdi istasyona teslim edilmedi kapalı');
      assert.equal(await uyari(girdisiz, 0), null, 'rotada girdi tanımlı değil kapalı');
      assert.match((await uyari(await ac([adim(1, [{ malzemeNo: await kart('hammadde'), miktar: '1' }])]), 0)) ?? '', /^OP 10: girdi stokta yok/, 'stokta yok kendi ayarıyla açık');
      const yokEmri = await ac([adim(1, [{ malzemeNo: await kart('hammadde'), miktar: '1' }])]);
      assert.equal(await uyariKapaliyken('girdi-stokta-yok', () => uyari(yokEmri, 0)), null, 'girdi stokta yok kapalı');
    } finally {
      await ayarla('girdi-teslim', true);
      await ayarla('rotada-girdi-yok', true);
    }
  });

  test('kart #1289 adım çıktısı: çıktılı ara adım taşınan HM\'yi düşer, çıktı YM\'yi girer; sonraki adım o YM\'yi taşır; düşüş geri alır', async () => {
    const [mm, ara, hm] = [await kart('mamul'), await kart('yarimamul'), await kart('hammadde')];
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TC-${sira}`]))!.id;
    const makine = async (istasyonId: number): Promise<number> =>
      (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TCM-${istasyonId}`, 'Tezgah', istasyonId]))!.id;
    const adim = async (sira: number, istasyonId: number, ek: Partial<IsEmriGirdisi> = {}): Promise<IsEmriGirdisi> => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: await makine(istasyonId) }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], ...ek,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const isEmirleri = [await adim(1, a.id, { bilesenler: [{ malzemeNo: hm, miktar: '2' }] }), await adim(2, b.id), await adim(3, c.id)];
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: mm, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(mm), isEmirleri }));
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`cikti-${randomBytes(4).toString('hex')}`]))!.id;
    // Rotada OP 20'nin çıkan kalemi ara YM'dir; çıktılı adım statü açmaz (Reçete ve Rota statuleriTuret).
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === mm && g.opNo === 10 ? s10 : null));
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === mm && g.opNo === 20 ? ara : null));
    await malKabul(hm, '100');
    const kabul = await kabulKonumu();
    const sayi = async (m: number, k: number | null, st: number | null = null) => Number(k === null ? 0 : (await bakiye(m, k, st)) ?? '0');
    const terminal = async (yol: string, govde?: unknown) => {
      const r = await terminalKomutu('operator', e, yol, govde);
      assert.equal(r.durum, 200, `${yol}: ${JSON.stringify(r.govde)}`);
    };

    // Başlatma girdiyi istasyonda ister (kart #1289): dört adetlik HM istasyona teslim edilir.
    const t = await gonder('depo', { malzemeId: hm, miktar: '8', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '8' })).durum, 200);
    await terminal('/baslat');
    await terminal('/sayim', { tur: 'saglam', adet: 4 });
    // 327 a: ilk parça onaylanana kadar sağlam sayım karar bekler; adım çıktısı onaylı sayımla ölçülür.
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, kisiler.get('yonetici')!, e, 'onay'));
    const ka = (await istasyonKonumu(a.id))!;
    assert.deepEqual([await sayi(hm, kabul), await sayi(hm, ka), await sayi(hm, ka, s10)], [92, 0, 8], 'ilk adım: istasyondaki HM OP 10 statüsüne');
    await terminal('/bitir', { saglamAdet: 4 });

    // K2 (kart #1413): sonraki istasyon önceki adımın parçasını teslimsiz çekmez; parça istasyona teslim edilir.
    const ilet = async (m: number, kaynak: number, hedef: number, statuId: number | null, miktar: string) => {
      const g = await gonder('depo', { malzemeId: m, miktar, statuId, kaynak: { istasyonId: kaynak }, hedef: { istasyonId: hedef } });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      const al = await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: miktar });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
    };
    await ilet(hm, a.id, b.id, s10, '8');
    await terminal('/baslat');
    await terminal('/sayim', { tur: 'saglam', adet: 3 });
    const kb = (await istasyonKonumu(b.id))!;
    assert.deepEqual([await sayi(hm, kb, s10), await sayi(hm, kb), await sayi(ara, kb)], [2, 0, 3], 'çıktılı adım: 3 x 2 kg HM düşülür, 3 adet YM girer');
    // 3320 a (K3, N5): ara çıktı kartının girişi emre ayrılır; düşüş ayrılanı geri alır.
    const ayrilan = async () => Number((await o().vt.tek<{ m: string }>(
      'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL AND uretim_emri_id = $2', [ara, e]))!.m);
    assert.equal(await ayrilan(), 3, 'çıktı kartının girişi emre ayrıldı');
    await terminal('/sayim', { tur: 'saglam', adet: -1 });
    assert.deepEqual([await sayi(hm, kb, s10), await sayi(ara, kb)], [4, 2], 'çıktılı adımda düşüş: YM girişi ve HM sarfı geri alınır');
    assert.equal(await ayrilan(), 2, 'düşüşte ayrılan da azalır');
    await terminal('/sayim', { tur: 'saglam', adet: 1 });
    assert.equal(await ayrilan(), 3);
    await terminal('/bitir', { saglamAdet: 3 });
    // 4698: çıktılı adımın parçası çıktı kartıdır, bir parça bir birim; önceki adımın parçası hâlâ 2 kg'dır.
    const sepetler = istasyonSepetleriCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${b.id}&uretimEmriId=${e}`)).govde);
    assert.deepEqual(sepetler.parcaBirimleri, [{ malzemeId: mm, statuId: null, birAdet: 1 }, { malzemeId: hm, statuId: s10, birAdet: 2 }, { malzemeId: ara, statuId: null, birAdet: 1 }]);

    await ilet(ara, b.id, c.id, null, '3');
    await terminal('/baslat');
    await terminal('/sayim', { tur: 'saglam', adet: 2 });
    const kc = (await istasyonKonumu(c.id))!;
    assert.deepEqual([await sayi(ara, kc), await sayi(mm, kc), await sayi(hm, kb, s10)], [1, 2, 2], 'son adım: teslim edilen çıktı YM düşülür, ürün girer; HM\'ye dokunulmaz');
    await terminal('/sayim', { tur: 'saglam', adet: -1 });
    assert.deepEqual([await sayi(ara, kc), await sayi(mm, kc)], [2, 1], 'son adımda düşüş: ürün girişi ve YM sarfı geri alınır');
    // 3320 a (madde 5, Risk E2 ve E4): ara çıktı emrin malzeme fişlerine girer: YM üretimden giriş fişinde giriş, sarf fişinde sarf satırıdır;
    // geri alınan sayım fişte net satırdan düşer. Hammadde ve ürün satırları eskisi gibi.
    const fisler = await o().vt.sorgu<{ id: number; tur: string }>('SELECT id, tur FROM stok_malzeme_fisi WHERE uretim_emri_id = $1', [e]);
    const satirlar = await o().vt.tx((db) => sorgular.malzemeFisiSatirlari(db, fisler.map((f) => f.id)));
    const net = (tur: string, m: number) => satirlar.filter((x) => x.malzemeId === m && fisler.find((f) => f.id === x.fisId)?.tur === tur).reduce((t, x) => t + Number(x.miktar), 0);
    assert.deepEqual([net('uretim_girisi', ara), net('sarf', ara), net('uretim_girisi', mm), net('sarf', hm)], [3, 1, 1, 6],
      'UG: 3 YM giriş, 1 ürün; SR: 1 YM sarf (2 sayıldı, 1 geri alındı), 6 kg HM');
    adimStatusuCozucusuKaydet(async () => null);
    adimCiktisiCozucusuKaydet(async () => null);
  });

  test('562 2 b, 3340: istasyonda yetmeyen statüsüz girdi depodan düşülmez, eksiye de düşülmez; sayım yazılmaz', async () => {
    await malzemeYokSatiri('durdur');
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TK3-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TK3M-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const isEmirleri: IsEmriGirdisi[] = [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '2' }],
    }];
    const { uretimEmriId: e, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: mm, adet: 5, teslim: null, kaynakRotaRevizyonId: await revizyon(mm), isEmirleri }));
    await malKabul(hm, '20');
    const kabul = await kabulKonumu();
    const t = await gonder('depo', { malzemeId: hm, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '2' })).durum, 200);
    const terminal = async (yol: string, govde?: unknown) => {
      const r = await terminalKomutu('operator', e, yol, govde);
      assert.equal(r.durum, 200, `${yol}: ${JSON.stringify(r.govde)}`);
    };
    await terminal('/baslat');
    const red = await terminalKomutu('operator', e, '/sayim', { tur: 'saglam', adet: 3 });
    assert.equal(red.durum, 400, JSON.stringify(red.govde));
    assert.match((red.govde as unknown as Hata).mesaj ?? '', /^Hammadde \(TSL-DNM-\d+\) bu istasyonda yetmiyor; 4 eksik\. Hammaddeyi bu istasyona teslim ettirin\.$/);
    const ka = (await istasyonKonumu(a.id))!;
    assert.deepEqual([await bakiye(hm, ka), await bakiye(hm, kabul)], ['2.000', '18.000'], 'reddedilen sayım stoğa dokunmaz; depo değişmez');
    const kayit = async () => (await o().vt.sorgu<{ k: number; m: string }>(
      "SELECT kaynak_konum_id AS k, miktar::text AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND cikis_nedeni = 'uretime_sarf' ORDER BY id", [e, hm])).map((x) => [x.k, x.m]);
    assert.deepEqual(await kayit(), [], 'sarf yazılmadı');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id IS NULL', [e]))?.n, 0, 'istisna kartı açılmadı');
    // İstasyondaki kadar sayım yazılır.
    await terminal('/sayim', { tur: 'saglam', adet: 1 });
    assert.deepEqual([await bakiye(hm, ka), await kayit()], [null, [[ka, '2.000']]]);
    assert.match((await o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: e, isEmriId: isEmriIdleri[0]!, istasyonId: a.id, stokYok: true }))) ?? '',
      /girdi istasyona teslim edilmedi.+teslim alınmadan sayım yazılmaz/, 'terminal uyarısı');
    await malzemeYokSatiri(null);
  });

  test('denetim #1: emre elle sarf edilen girdi sayımda yeniden düşülmez; sayım düşüşü elle sarfı geri almaz', async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TD1-${sira}`]))!.id;
    const makineAc = async (kod: string) => (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`${kod}-${a.id}`, 'Tezgah', a.id]))!.id;
    for (const r of ['planlama_proje', 'mudur']) if (!kisiler.has(r)) await kisiEkle(r, r);
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const ac = async () => { const makine = await makineAc(`TD1M${String(++sira)}`); return o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: mm, adet: 5, teslim: null, kaynakRotaRevizyonId: await revizyon(mm), isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '2' }],
      }],
    })); };
    await malKabul(hm, '50');
    const kabul = await kabulKonumu();
    const elleSarf = async (e: number, miktar: string) => {
      const r = await istek<Hata>('mudur', 'POST', '/stok/cikis', { malzemeId: hm, konumId: kabul, miktar, cikisNedeni: 'uretime_sarf', uretimEmriId: e });
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
    };
    const terminal = async (e: number, yol: string, govde?: unknown) => {
      const r = await terminalKomutu('operator', e, yol, govde);
      assert.equal(r.durum, 200, `${yol}: ${JSON.stringify(r.govde)}`);
    };

    // Emir 5 adet, reçete 2/adet: ihtiyaç 10. Elle 10 verilmiş emrin sayımı depodan bir şey düşmez.
    const { uretimEmriId: e1 } = await ac();
    await elleSarf(e1, '10');
    await terminal(e1, '/baslat');
    await terminal(e1, '/sayim', { tur: 'saglam', adet: 5 });
    assert.equal(await bakiye(hm, kabul), '40.000', 'elle sarf sayımda yeniden düşülmez');
    await terminal(e1, '/sayim', { tur: 'saglam', adet: -2 });
    assert.equal(await bakiye(hm, kabul), '40.000', 'sayım düşüşü elle sarfı depoya geri koymaz');
    await terminal(e1, '/sayim', { tur: 'saglam', adet: 2 });
    assert.equal(await bakiye(hm, kabul), '40.000');

    // Elle 4 verilmiş emrin sayımı kalan 6'yı düşer; toplam ihtiyacı aşmaz.
    const { uretimEmriId: e2 } = await ac();
    await elleSarf(e2, '4');
    await terminal(e2, '/baslat');
    // 3340: sayım girdiyi yalnız istasyondan düşer; kalan 6 istasyona teslim edilir.
    const t = await gonder('depo', { malzemeId: hm, miktar: '7', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '7' })).durum, 200);
    await terminal(e2, '/sayim', { tur: 'saglam', adet: 5 });
    assert.equal(await bakiye(hm, kabul), '29.000', 'elle 4 depodan; sayım depodan düşmez (562 2 b)');
    assert.equal(await bakiye(hm, (await istasyonKonumu(a.id))!), '1.000', 'sayım kalan 6\'yı istasyondan düşer; toplam ihtiyacı aşmaz');
  });

  test('denetim #35: elle çıkış ve taşıma yoldaki teslime ayrılanı yemez; emirsiz çıkış rezerve kilidini alır', async () => {
    const hm = await kart('hammadde');
    const a = await istasyon();
    if (!kisiler.has('mudur')) await kisiEkle('mudur', 'mudur');
    await malKabul(hm, '5');
    const kabul = await kabulKonumu();
    const t = await gonder('depo', { malzemeId: hm, miktar: '3', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const cik = (miktar: string) => istek<Hata>('mudur', 'POST', '/stok/cikis', { malzemeId: hm, konumId: kabul, miktar, cikisNedeni: 'diger', eksiOnay: true });
    const fazla = await cik('3');
    assert.deepEqual([fazla.durum, fazla.govde.mesaj], [400, 'Burada 2 serbest var (3 yolda); fazlası yoldaki teslime ayrılmış.']);
    const z = await istek<{ konum: { id: number } }>('mudur', 'POST', '/stok/konumlar', { tur: 'depo_zemini', kod: `Z35-${sira}`, ad: null });
    const tasi = await istek<Hata>('mudur', 'POST', '/stok/tasima', { malzemeId: hm, kaynakKonumId: kabul, hedefKonumId: z.govde.konum.id, miktar: '2.5' });
    assert.equal(tasi.durum, 400, JSON.stringify(tasi.govde));
    assert.equal((await cik('2')).durum, 200);
    assert.equal(await bakiye(hm, kabul), '3.000', 'yoldaki teslimin 3 birimi yerinde');
    // Kilit: aynı malzemenin rezerve denetimi sıraya girer; işlem içinde kilit tutulur.
    const hm2 = await kart('hammadde');
    await malKabul(hm2, '1');
    const kilit = await o().vt.tx(async (db) => {
      await cikisYap(db, kisiler.get('mudur')!, { malzemeId: hm2, konumId: kabul, miktar: '0.5', cikisNedeni: 'diger' } as Parameters<typeof cikisYap>[2]);
      return db.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND objid = $1", [hm2]);
    });
    assert.equal(kilit?.n, 1);
  });

  test('karar 110 b, 3340: girdi istasyonda yokken iş uyarıyla başlar, eksik istasyona istek olarak açılır; malzeme gelmeden sayım yazılmaz', async () => {
    await malzemeYokSatiri('durdur');
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`T110-${sira}`]))!.id;
    const makineKur = async (istasyonId: number) => (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`T110M-${istasyonId}`, 'Tezgah', istasyonId]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const ac = (makine: number) => o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: mm, adet: 5, teslim: null, kaynakRotaRevizyonId: await revizyon(mm), isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '2' }],
      }],
    }));
    const istekler = async (emirId: number) => o().sahip.sorgu<{ no: string; durum: string; istasyon: number; miktar: string; aciklama: string }>(
      'SELECT no, durum, istasyon_id AS istasyon, miktar::text AS miktar, aciklama FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 ORDER BY id', [emirId]);
    await malKabul(hm, '1');
    const kabul = await kabulKonumu();
    const { uretimEmriId: e } = await ac(await makineKur(a.id));
    const b = await uretim('operator', (db, k) => emirBaslat(db, k, e));
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const [ist] = await istekler(e);
    assert.deepEqual([ist?.durum, ist?.istasyon, ist?.miktar, ist?.aciklama.startsWith('Malzeme eksikken üretim başladı')], ['stok_yok', a.id, '10.000', true], 'eksik iz: istasyona istek');
    assert.match(b.govde.uyari ?? '', new RegExp(`^Malzeme eksik: .*\\(istek ${ist!.no}\\)\\. İş başladı; malzeme istasyona gelmeden sayım yazılmaz\\.`), 'cevapta uyarı ve istek no');
    // 4672: uyarı kapalıyken iş yine başlar ve istek yine açılır; yalnız metin dönmez.
    const { uretimEmriId: kapaliEmir } = await ac(await makineKur((await istasyon()).id));
    const kapaliBas = await uyariKapaliyken('baslatma-malzeme-eksik', () => uretim('operator', (db, k) => emirBaslat(db, k, kapaliEmir)));
    assert.equal(kapaliBas.durum, 200, JSON.stringify(kapaliBas.govde));
    assert.ok(!/Malzeme eksik/.test(kapaliBas.govde.uyari ?? ''), String(kapaliBas.govde.uyari));
    assert.deepEqual((await istekler(kapaliEmir)).map((x) => x.durum), ['stok_yok'], 'istek yine açılır');
    const ka = await istasyonKonumu(a.id);
    assert.deepEqual([await bakiye(hm, kabul), ka === null ? null : await bakiye(hm, ka)], ['1.000', null], 'başlatma stok yazmaz');
    const red = await uretim('operator', (db, k) => emirSayim(db, k, e, { tur: 'saglam', adet: 3 }));
    assert.equal(red.durum, 400, JSON.stringify(red.govde));
    assert.equal(await bakiye(hm, kabul), '1.000', 'depodaki 1 kg düşülmez (562 2 b)');
    assert.equal(await istasyonKonumu(a.id), null, 'reddedilen sayım istasyonda bakiye yazmaz');
    const dusum = await o().sahip.sorgu<{ n: number }>(
      `SELECT count(*)::int AS n FROM stok_refakat_istisna_dusumu d JOIN stok_refakat_partisi r ON r.id = d.refakat_partisi_id WHERE r.uretim_emri_id = $1`, [e]);
    assert.deepEqual(dusum, [{ n: 0 }], 'istisna kartına düşüm yok');
    const sayimSatiri = await o().sahip.sorgu<{ n: number }>('SELECT count(*)::int AS n FROM uretim_sayimi WHERE emir_id = $1', [e]);
    assert.deepEqual(sayimSatiri, [{ n: 0 }], 'sayım satırı da geri alındı');
    assert.equal((await istekler(e)).length, 1, 'aynı adım ve malzeme ikinci istek açmaz');

    await malKabul(hm, '10');
    const c = await istasyon();
    // Depodaki ilk 1 kg sayımda düşülmediği için kabulde iki lot var; teslim yeni lottan yapılır.
    const yeniLot = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]))!.id;
    const t = await gonder('depo', { malzemeId: hm, miktar: '10', partiId: yeniLot, kaynak: { konumId: kabul }, hedef: { istasyonId: c.id } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '10' })).durum, 200);
    const { uretimEmriId: e2 } = await ac(await makineKur(c.id));
    const b2 = await uretim('operator', (db, k) => emirBaslat(db, k, e2));
    // Sabitin rotası yürürlükte değil; yalnız hazırlık uyarısı (UE-B13) gelebilir, malzeme uyarısı gelmez.
    const u2 = b2.govde.uyari;
    assert.ok(u2 === null || /^Hazırlık uyarısı: [^.]+ eksik\. İş başladı; eksik maddeyi tamamla\.$/.test(u2), `girdi istasyondaysa malzeme uyarısı yok: ${String(u2)}`);
    assert.deepEqual([b2.durum, (await istekler(e2)).length], [200, 0], 'girdi istasyondaysa istek yok');

    // 4390: terminalin "Malzeme istasyonda yok" satırı Uyarır iken başlatma uyarısı sayımın eksiye düşeceğini söyler.
    await malzemeYokSatiri(null);
    try {
      const { uretimEmriId: e3 } = await ac(await makineKur((await istasyon()).id));
      const b3 = await uretim('operator', (db, k) => emirBaslat(db, k, e3));
      assert.equal(b3.durum, 200, JSON.stringify(b3.govde));
      assert.match(b3.govde.uyari ?? '', /^Malzeme eksik: .*\(istek [^)]+\)\. İş başladı; malzeme istasyona gelmeden sayılırsa istasyonda eksiye düşer\./,
        'Uyarır iken başlatma uyarısı');
      // 5814: ofis girişi elle satırına uyar; terminal satırı uyarının sözünü değiştirmez.
      const elleBaslat = async () => {
        const { uretimEmriId: id } = await ac(await makineKur((await istasyon()).id));
        const r = await uretim('operator', async (db, k) => (await elleEngelleriyle(db, () => emirBaslat(db, k, id))).deger);
        assert.equal(r.durum, 200, JSON.stringify(r.govde));
        return r.govde.uyari ?? '';
      };
      await malzemeYokSatiri('durdur');
      assert.match(await elleBaslat(), /İş başladı; malzeme istasyona gelmeden sayılırsa istasyonda eksiye düşer\./, 'terminal Durdurur, elle Uyarıyla geç');
      await malzemeYokSatiri('gec');
      await kuralSatiri('uretim-emirleri.elle-engel-malzeme-yok', 'durdur');
      assert.match(await elleBaslat(), /İş başladı; malzeme istasyona gelmeden sayım yazılmaz\./, 'terminal Uyarır, elle Durdur');
    } finally {
      await kuralSatiri('uretim-emirleri.elle-engel-malzeme-yok', null);
      await malzemeYokSatiri(null);
    }
  });

  test('3337-2 a: Durdurur kuralında malzemesi görünmeyen iş kartla ya da yetkilinin gerekçesiyle başlar, ikisi de iz bırakır; okutulan kart işin olmalı', async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`T3337-${sira}`]))!.id;
    let m = 0;
    const makine = async () => (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`T3337M-${sira}-${++m}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const ac = async (girdili: boolean) => (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: mm, adet: 2, teslim: null, kaynakRotaRevizyonId: await revizyon(mm), isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: await makine() }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: girdili ? [{ malzemeNo: hm, miktar: '1' }] : [],
      }],
    }))).uretimEmriId;
    const baslat = (kim: string, e: number, kart: { refakatPartisiId: number | null; gerekce: string | null }, an?: string) =>
      uretim<Hata>(kim, (db, k) => emirBaslat(db, k, e, undefined, an, undefined, kart) as unknown as Promise<Hata>);
    const izler = (e: number) => o().sahip.sorgu<{ kart: number | null; gerekce: string | null; kaynak: string | null }>(
      'SELECT refakat_partisi_id AS kart, gerekce, kaynak FROM stok_refakat_baslatma WHERE uretim_emri_id = $1 ORDER BY id', [e]);
    await malKabul(hm, '10');
    const [e1, e2] = [await ac(true), await ac(true)];
    const [k1, k2] = [await kartAc(e1, hm), await kartAc(e2, hm)];
    await kartsizKurali('durdur');

    const kartsiz = await baslat('operator', e1, { refakatPartisiId: null, gerekce: null });
    assert.deepEqual([kartsiz.durum, kartsiz.govde.mesaj], [409, KARTSIZ_BASLATMA]);
    const yetkisiz = await baslat('operator', e1, { refakatPartisiId: null, gerekce: 'Kart basılamadı' });
    assert.equal(yetkisiz.durum, 403);
    assert.match(yetkisiz.govde.mesaj, /yetkili kişinin işidir/);
    const baska = await baslat('operator', e1, { refakatPartisiId: k2, gerekce: null });
    assert.deepEqual([baska.durum, baska.govde.mesaj], [409, BASLATMA_KARTI_BASKA]);
    const yok = await baslat('operator', e1, { refakatPartisiId: 2147483000, gerekce: null });
    assert.deepEqual([yok.durum, yok.govde.mesaj], [409, BASLATMA_KARTI_YOK]);
    assert.equal((await baslat('yonetici', e1, { refakatPartisiId: k1, gerekce: 'Kart var' })).durum, 400, 'kartla gerekçe birlikte gelmez');
    assert.deepEqual(await izler(e1), [], 'reddedilen başlatma iz bırakmaz');

    const kartla = await baslat('operator', e1, { refakatPartisiId: k1, gerekce: null });
    assert.equal(kartla.durum, 200, JSON.stringify(kartla.govde));
    assert.deepEqual(await izler(e1), [{ kart: k1, gerekce: null, kaynak: 'okutuldu' }]);
    const gerekceli = await baslat('yonetici', e2, { refakatPartisiId: null, gerekce: 'Kart basılamadı' });
    assert.equal(gerekceli.durum, 200, JSON.stringify(gerekceli.govde));
    assert.deepEqual(await izler(e2), [{ kart: null, gerekce: 'Kart basılamadı', kaynak: null }]);

    // Bölünmüş kol üst emrin kartıyla, üst emir kolun kartıyla başlar; kardeş kolun kartı başka emrin kartıdır.
    await malKabul(hm, '10');
    const [ust, kol, kardes] = [await ac(true), await ac(true), await ac(true)];
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = CASE WHEN id = $2 THEN 1 ELSE 2 END WHERE id = ANY($3::int[])', [ust, kol, [kol, kardes]]);
    const [kUst, kKol, kKardes] = [await kartAc(ust, hm), await kartAc(kol, hm), await kartAc(kardes, hm)];
    const kardesle = await baslat('operator', kol, { refakatPartisiId: kKardes, gerekce: null });
    assert.deepEqual([kardesle.durum, kardesle.govde.mesaj], [409, BASLATMA_KARTI_BASKA], 'kardeş kolun kartı');
    const ustle = await baslat('operator', kol, { refakatPartisiId: kUst, gerekce: null });
    assert.equal(ustle.durum, 200, JSON.stringify(ustle.govde));
    const kolla = await baslat('operator', ust, { refakatPartisiId: kKol, gerekce: null });
    assert.equal(kolla.durum, 200, JSON.stringify(kolla.govde));
    assert.deepEqual([await izler(kol), await izler(ust)], [[{ kart: kUst, gerekce: null, kaynak: 'okutuldu' }], [{ kart: kKol, gerekce: null, kaynak: 'okutuldu' }]]);
    // Birleşmiş (eski) kart okutulunca birleştiği etkin kartla başlar; iz etkin kartı ve kaydın anını yazar.
    await malKabul(hm, '10');
    const birlesen = await ac(true);
    const etkin = await kartAc(birlesen, hm);
    await malKabul(hm, '10');
    const sonLot = (await o().vt.tek<{ lot_no: string }>('SELECT lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [hm]))!.lot_no;
    const eski = (await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: birlesen, lotKodu: `LOT:${sonLot}` })).govde.refakat.id;
    assert.notEqual(eski, etkin);
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET birlestigi_refakat_partisi_id = $1, birlesme_zamani = now() WHERE id = $2', [etkin, eski]);
    const an = new Date(Date.now() - 60_000).toISOString();
    const eskiyle = await baslat('operator', birlesen, { refakatPartisiId: eski, gerekce: null }, an);
    assert.equal(eskiyle.durum, 200, JSON.stringify(eskiyle.govde));
    const iz = await o().sahip.tek<{ kart: number; zaman: Date }>('SELECT refakat_partisi_id AS kart, zaman FROM stok_refakat_baslatma WHERE uretim_emri_id = $1', [birlesen]);
    assert.deepEqual([iz?.kart, iz?.zaman.toISOString()], [etkin, an], 'etkin kart ve kayıt anı');

    const girdisiz = await ac(false);
    assert.equal((await baslat('operator', girdisiz, { refakatPartisiId: null, gerekce: null })).durum, 200, 'girdisiz emirde kart aranmaz');
    assert.deepEqual(await izler(girdisiz), []);
    await assert.rejects(o().sahip.sorgu('DELETE FROM stok_refakat_baslatma WHERE uretim_emri_id = $1', [e1]), 'iz silinmez');
    await assert.rejects(o().sahip.sorgu('TRUNCATE stok_refakat_baslatma'), 'iz boşaltılmaz');
    await assert.rejects(o().sahip.sorgu(
      'INSERT INTO stok_refakat_baslatma (uretim_emri_id, is_emri_id, gerekce, kisi_id, istasyon_id) SELECT $1, 1, $2, id, 1 FROM kisi LIMIT 1', [e1, 'x'.repeat(501)]),
    /stok_refakat_baslatma_gerekce_dolu/, 'gerekçe 500 karakteri aşmaz');
    await kartsizKurali(null);
  });

  test('kart #1413 istenenden fazla teslim: yapılır, teslim ve hareket kaydı "istenenden fazla" der', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '10');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const ist = malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: h, miktar: '3', istasyonId: a.id, not: null, kaynakKimligi: randomUUID(),
    })).govde).istek;
    const g = await gonder('depo', { malzemeId: h, miktar: '5', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: ist.id, kartOnayi: true });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(g.govde.teslim.aciklama, 'istenenden fazla (istenen 3)');
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '5' })).durum, 200);
    const hareket = await o().vt.tek<{ a: string }>('SELECT h.aciklama AS a FROM stok_hareketi h JOIN stok_teslim t ON t.hareket_id = h.id WHERE t.id = $1', [g.govde.teslim.id]);
    assert.match(hareket!.a, /istenenden fazla \(istenen 3\)$/);
    const kapandi = malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${ist.id}`)).govde).istek;
    assert.deepEqual([kapandi.durum, kapandi.karsilanan], ['teslim', '5.000']);
  });

  test('kart #1413 K5: emir iptal olunca açık istekleri iptal olur, yoldaki teslime uyarı yazılır; kapalı emre istek açılmaz', async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TK5-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TK5M-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: mm, adet: 5, teslim: null, kaynakRotaRevizyonId: await revizyon(mm), isEmirleri: [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '1' }],
    }] }));
    await malKabul(hm, '10');
    const kabul = await kabulKonumu();
    const ac = async () => istek<MalzemeIstegiCevabi & Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: hm, miktar: '2', istasyonId: a.id, uretimEmriId: e, not: null, kaynakKimligi: randomUUID(),
    });
    const [acik, yoldaki] = [(await ac()).govde.istek, (await ac()).govde.istek];
    const g = await gonder('depo', { malzemeId: hm, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: yoldaki.id, refakatPartisiId: await kartAc(e, hm) });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await o().vt.tx((db) => emirIptalEt(db, planlamaci, e));
    const oku = async (id: number) => malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${id}`)).govde).istek;
    assert.equal((await oku(acik.id)).durum, 'iptal');
    const t = (await o().vt.tx((db) => sorgular.teslimBul(db, g.govde.teslim.id)))!;
    assert.deepEqual([t.durum, t.surum, t.aciklama], ['yolda', g.govde.teslim.surum, 'Emir kapandı: teslimi alın ya da iptal edin'], 'yoldaki teslim elle kapanır');
    const red = await ac();
    assert.equal(red.durum, 400);
    assert.match(red.govde.mesaj, /iptal edildi; malzeme istenmez/);
  });

  test('kart 4986: emir üretimle bitince açık isteği iptal olur, yoldaki teslime uyarı yazılır; başka emrin isteği açık kalır, biten emre istek açılmaz', async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`T49-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`T49M-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const emirAc = async () => (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: mm, adet: 2, teslim: null, kaynakRotaRevizyonId: await revizyon(mm), isEmirleri: [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '1' }],
    }] }))).uretimEmriId;
    const [biten, suren] = [await emirAc(), await emirAc()];
    await malKabul(hm, '20');
    const kabul = await kabulKonumu();
    const ac = async (uretimEmriId: number) => istek<MalzemeIstegiCevabi & Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: hm, miktar: '2', istasyonId: a.id, uretimEmriId, not: null, kaynakKimligi: randomUUID(),
    });
    const oku = async (id: number) => malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${id}`)).govde).istek;
    // Emrin iki adetlik malzemesi istasyondadır: üretim eksiye düşmeden biter.
    const gelen = await gonder('depo', { malzemeId: hm, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, refakatPartisiId: await kartAc(biten, hm) });
    assert.equal(gelen.durum, 200, JSON.stringify(gelen.govde));
    const al = await istek('operator', 'POST', `/stok/teslimler/${gelen.govde.teslim.id}/teslim-al`, { surum: gelen.govde.teslim.surum, alinan: '2' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const [acik, yoldaki, baskasinin] = [(await ac(biten)).govde.istek, (await ac(biten)).govde.istek, (await ac(suren)).govde.istek];
    const g = await gonder('depo', { malzemeId: hm, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: yoldaki.id, refakatPartisiId: await kartAc(biten, hm) });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const terminal = async (yol: string, govde?: unknown): Promise<void> => {
      const c = await terminalKomutu('operator', biten, yol, govde);
      assert.equal(c.durum, 200, `${yol}: ${JSON.stringify(c.govde)}`);
    };
    await terminal('/baslat');
    await terminal('/sayim', { tur: 'saglam', adet: 2 });
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, kisiler.get('yonetici')!, biten, 'onay'));
    assert.equal((await oku(acik.id)).durum, 'acik', 'sayım isteği kapatmaz');
    await terminal('/bitir', { saglamAdet: 2 });
    assert.equal((await o().vt.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [biten]))!.durum, 'bitti');
    assert.equal((await oku(acik.id)).durum, 'iptal');
    assert.equal((await oku(baskasinin.id)).durum, 'acik', 'süren emrin isteği depoda bekler');
    const t = (await o().vt.tx((db) => sorgular.teslimBul(db, g.govde.teslim.id)))!;
    assert.deepEqual([t.durum, t.surum], ['yolda', g.govde.teslim.surum], 'yoldaki teslim elle kapanır');
    assert.match(t.aciklama ?? '', /^Emir kapandı: teslimi alın ya da iptal edin/);
    const red = await ac(biten);
    assert.equal(red.durum, 400);
    assert.match(red.govde.mesaj, /bitti; malzeme istenmez/);
  });

  // 4927: emri hazırlık listesi sürerken kapanan istek.
  const kapanisKur = async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TL49-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TL49M-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    await malKabul(hm, '40');
    return {
      hm, a, iptalEt: (e: number) => o().vt.tx((db) => emirIptalEt(db, planlamaci, e)),
      emirAc: async () => (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: mm, adet: 5, teslim: null, kaynakRotaRevizyonId: await revizyon(mm), isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '1' }],
      }] }))).uretimEmriId,
      istekAc: async (e: number | null) => malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
        malzemeId: hm, miktar: '2', istasyonId: a.id, uretimEmriId: e, not: null, kaynakKimligi: randomUUID(),
      })).govde).istek,
      oku: async (id: number) => malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${id}`)).govde).istek,
      listeAc: async (idler: number[]) => {
        const y = await istek('depo', 'POST', '/stok/toplamalar', { ad: 'Kapanış denemesi', istekIdler: idler, hedef: { istasyonId: a.id } });
        assert.equal(y.durum, 200, JSON.stringify(y.govde));
        return toplamaAyrintiCevabi.parse(y.govde);
      },
      kapat: (t: { id: number; surum: number }, durum: 'bitti' | 'iptal') => istek<ToplamaAyrintiCevabi & Hata>('depo', 'POST', `/stok/toplamalar/${t.id}/kapat`, { surum: t.surum, durum }),
    };
  };
  test('4927: liste sürerken emri kapanan istek liste kapanınca iptal olur ve cevapta söylenir; emri açık ya da emirsiz olan bugünkü gibi kalır', async () => {
    const d = await kapanisKur();
    for (const durum of ['iptal', 'bitti'] as const) {
      const [kapanan, suren] = [await d.emirAc(), await d.emirAc()];
      const istekler = [await d.istekAc(kapanan), await d.istekAc(suren), await d.istekAc(null)];
      const t = await d.listeAc(istekler.map((i) => i.id));
      await d.iptalEt(kapanan);
      assert.equal((await d.oku(istekler[0]!.id)).durum, 'hazirlaniyor', 'liste sürerken istek listenindir');
      const k = await d.kapat(t.toplama, durum);
      assert.equal(k.durum, 200, JSON.stringify(k.govde));
      assert.deepEqual(k.govde.dusenIstekler?.map((i) => i.no), [istekler[0]!.no]);
      assert.ok(k.govde.dusenIstekler?.[0]?.emirNo);
      assert.deepEqual(await Promise.all(istekler.map(async (i) => { const x = await d.oku(i.id); return [x.durum, x.toplamaId]; })), [['iptal', null], ['hazirlaniyor', null], ['hazirlaniyor', null]], durum);
    }
  });
  test('4927: kapanışı geri alınan emrin isteği liste kapanınca iptal olmaz (emrin o anki durumu)', async () => {
    const d = await kapanisKur();
    const e = await d.emirAc();
    const i = await d.istekAc(e);
    const t = await d.listeAc([i.id]);
    await d.iptalEt(e);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli', iptal = NULL WHERE id = $1", [e]);
    const k = await d.kapat(t.toplama, 'iptal');
    assert.deepEqual([k.durum, k.govde.dusenIstekler, (await d.oku(i.id)).durum], [200, [], 'hazirlaniyor']);
  });
  test('4927: kapanan emrin kısmen karşılanan isteğine kalan istek açılmaz (listede ve teslim almada); açık emirde açılır', async () => {
    const d = await kapanisKur();
    const kalanlar = async (e: number) => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_malzeme_istegi WHERE uretim_emri_id = $1', [e]))!.n;
    for (const kapanir of [true, false]) {
      const e = await d.emirAc();
      const i = await d.istekAc(e);
      const t = await d.listeAc([i.id]);
      const topla = await istek<ToplamaAyrintiCevabi & Hata>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/adimlar/${t.adimlar[0]!.id}/topla`, { surum: t.toplama.surum, miktar: '1' });
      assert.equal(topla.durum, 200, JSON.stringify(topla.govde));
      if (kapanir) await d.iptalEt(e);
      const k = await d.kapat(topla.govde.toplama, 'bitti');
      assert.equal(k.durum, 200, JSON.stringify(k.govde));
      assert.deepEqual([(await d.oku(i.id)).durum, await kalanlar(e)], ['teslim', kapanir ? 1 : 2]);
    }
    // Emri kapanmadan önce açık bırakılmış istek (bugünkü kayıtlar): yoldaki teslimin bir kısmı alınınca kalanı açılmaz.
    const e = await d.emirAc();
    const i = await d.istekAc(e);
    const g = await gonder('depo', { malzemeId: d.hm, miktar: '2', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: d.a.id }, istekId: i.id, refakatPartisiId: await kartAc(e, d.hm) });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [e]);
    const al = await istek<Hata>('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '1' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.deepEqual([(await d.oku(i.id)).durum, await kalanlar(e)], ['teslim', 1]);
  });
  test('4927: liste kapanırken önce emirler kilitlenir; emir iptaliyle iki sırada ve iki kapanışta yarışınca kilitlenme olmaz, açık istek kalmaz', async () => {
    const d = await kapanisKur();
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const depocu = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('depo')!)))!;
    for (const durum of ['iptal', 'bitti'] as const) for (const once of ['emir', 'liste'] as const) {
      const e = await d.emirAc();
      const i = await d.istekAc(e);
      const t = await d.listeAc([i.id]);
      const topla = durum === 'iptal' ? null
        : await istek<ToplamaAyrintiCevabi & Hata>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/adimlar/${t.adimlar[0]!.id}/topla`, { surum: t.toplama.surum, miktar: '1' });
      if (topla) assert.equal(topla.durum, 200, JSON.stringify(topla.govde));
      const liste = topla?.govde.toplama ?? t.toplama;
      let oteki: Promise<unknown> | undefined;
      await o().vt.tx(async (db) => {
        const bekleyeniGor = async () => kilitteBekleyenler(o().vt, (await db.tek<{ p: number }>('SELECT pg_backend_pid() AS p'))!.p, 1);
        if (once === 'emir') {
          await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [e]);
          oteki = d.kapat(liste, durum);
          await bekleyeniGor();
          // Bekleyen kapanış isteği tutmuyor: iptal isteğe ulaşabilir. Tutuyorsa NOWAIT hata verir.
          await db.sorgu('SELECT id FROM stok_malzeme_istegi WHERE id = $1 FOR UPDATE NOWAIT', [i.id]);
          await emirIptalEt(db, planlamaci, e);
        } else {
          await toplamaKapat(db, depocu, liste.id, { surum: liste.surum, durum });
          oteki = d.iptalEt(e);
          await bekleyeniGor();
        }
      });
      const sonuc = await oteki;
      if (once === 'emir') assert.equal((sonuc as { durum: number }).durum, 200, JSON.stringify(sonuc));
      const istekler = await o().vt.sorgu<{ durum: string }>('SELECT durum FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 ORDER BY id', [e]);
      // Kapanış önceyse kalan istek açılır ve emrin iptaliyle kapanır; iptal önceyse hiç açılmaz.
      const beklenen = durum === 'iptal' ? ['iptal'] : once === 'emir' ? ['teslim'] : ['teslim', 'iptal'];
      assert.deepEqual(istekler.map((x) => x.durum), beklenen, `${durum}, ${once} önce`);
    }
  });

  test('kart 3716: emri iptal olan emrin yoldaki teslimi, kart açıkken de iptalken de teslim alınır', async () => {
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`T37-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`T37M-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: mm, adet: 5, teslim: null, kaynakRotaRevizyonId: await revizyon(mm), isEmirleri: [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '1' }],
    }] }));
    await malKabul(hm, '10');
    const kabul = await kabulKonumu();
    const refakat = await kartAc(e, hm);
    const ac = async () => malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: hm, miktar: '2', istasyonId: a.id, uretimEmriId: e, not: null, kaynakKimligi: randomUUID(),
    })).govde).istek;
    const [i1, i2] = [await ac(), await ac()];
    const g1 = await gonder('depo', { malzemeId: hm, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: i1.id, refakatPartisiId: refakat });
    const g2 = await gonder('depo', { malzemeId: hm, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: i2.id, refakatPartisiId: refakat });
    assert.equal(g1.durum, 200, JSON.stringify(g1.govde));
    assert.equal(g2.durum, 200, JSON.stringify(g2.govde));
    await o().vt.tx((db) => emirIptalEt(db, planlamaci, e));
    const al = (g: typeof g1, alinan: string) => istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan });
    assert.equal((await al(g1, '2')).durum, 200, 'kart açık, emir iptal');
    // Kart sonradan iptal olmuşsa (elle ya da emir iptaliyle) teslim yine alınır: yoldaki malzeme kaybolmaz.
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_eden_kisi_id = $2, iptal_zamani = now() WHERE id = $1", [refakat, kisiler.get('yonetici')]);
    const son = await al(g2, '2');
    assert.equal(son.durum, 200, JSON.stringify(son.govde));
  });

  test('kart #1353 istasyon sepeti: getiren kişi, rotada sonraki farklı istasyon, aynı istasyondaki sonraki adım (4565); emirsiz malzeme rota dışı; kutuda harita', async () => {
    const ym = await kart('yarimamul');
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TS-${sira}`]);
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 10, $3, $4, $5, $6) RETURNING id',
      [`P-S${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    const adim = async (opNo: number, istasyonId: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [e, opNo / 10, opNo, tip!.id, `OP ${opNo}`, istasyonId]))!.id;
    await adim(10, a.id);
    await adim(20, a.id);
    const op30 = await adim(30, b.id);
    const statu = async (op: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-S', $1, $2, '#2F6FDE', 'YM') RETURNING id", [`OP ${op}`, `adim-${randomBytes(4).toString('hex')}`]))!.id;
    const [s10, s20] = [await statu(10), await statu(20)];
    const yansit = (isEmriId: number, fark: string) =>
      o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId: a.id, kisiId: kisiler.get('operator')!, fark }));
    // Girdisiz rotada ara adım stok yazmaz; sepetteki ara statülü parçalar son adımın sayımıyla kurulur (4 adet OP 10, biri OP 20'ye çevrilir).
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? s10 : null));
    await yansit(op30, '4');
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? s20 : null));
    await yansit(op30, '1');
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== ym ? null : g.opNo === 10 ? s10 : g.opNo === 20 ? s20 : null));
    const h = await kart('hammadde');
    await malKabul(h, '5');
    const g = await gonder('depo', { malzemeId: h, miktar: '5', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await istek('kalite', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '5' });

    const c = await istek<IstasyonSepetiCevabi>('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${a.id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const sepet = istasyonSepetiCevabi.parse(c.govde);
    assert.equal(sepet.istasyon.id, a.id);
    const satir = (m: number, st: number | null) => sepet.satirlar.find((x) => x.malzemeId === m && x.statuId === st)!;
    assert.deepEqual([satir(ym, s10).miktar, satir(ym, s20).miktar], ['3.000', '1.000']);
    assert.equal(satir(ym, s10).getiren, 'Deneme operator', 'üreten kişi');
    assert.ok(satir(ym, s10).gelis);
    // 4565: OP 10'dan çıkan parçanın sonraki adımı aynı istasyondaki OP 20'dir; teslim istemez, sonraki istasyon önerilmez.
    assert.deepEqual([satir(ym, s10).sonraki, satir(ym, s10).sonrakiYok, satir(ym, s10).sonrakiAdim], [null, 'ayni-istasyon', { opNo: 20, ad: 'OP 20' }]);
    assert.deepEqual([satir(ym, s20).sonraki?.istasyonId, satir(ym, s20).sonraki?.opNo, satir(ym, s20).sonrakiYok], [b.id, 30, null]);
    // 5340: parçayı hangi adımın ürettiği; aynı istasyonda iki adımı olan işte terminal yalnız kendi adımınınkini sayar.
    assert.deepEqual([satir(ym, s10).uretenOpNo, satir(ym, s20).uretenOpNo, satir(h, null).uretenOpNo], [10, 20, undefined]);
    assert.match(satir(ym, s20).sonraki!.ad, /^Deneme istasyon/);
    assert.equal(satir(ym, s10).uretimEmriId, e);
    assert.equal(satir(h, null).getiren, 'Deneme kalite', 'teslim alan kişi');
    // Sepet süzgeci (soru 89): üretim sayımıyla giren "üretilen", başka yerden teslim alınan "teslim alınan".
    assert.deepEqual([satir(ym, s10).koken, satir(h, null).koken], ['uretim', 'teslim']);
    // 4652 D3: satır zaten emrin ürünüyse ad iki kez yazılmaz; emirsiz satırda ürün adı uydurulmaz.
    assert.deepEqual([satir(ym, s10).urunAd, satir(h, null).urunAd], [undefined, undefined]);
    assert.deepEqual([satir(h, null).sonraki, satir(h, null).sonrakiYok], [null, 'rota-disi']);

    // Sonraki istasyona tek dokunuş: sepet satırı olduğu gibi gönderilir.
    const s = satir(ym, s20);
    const t = await gonder('operator', { malzemeId: ym, miktar: s.miktar, partiId: s.partiId, statuId: s.statuId, kaynak: { istasyonId: a.id }, hedef: { istasyonId: s.sonraki!.istasyonId } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));

    const disarida = await istasyon();
    await kisiEkle('operator_sepet', 'operator');
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('operator_sepet'), disarida.isMerkeziId]);
    // Sarf yalnız sayımdan düşer (896 a): sepetten elle kullanma ucu yoktur, sepet olduğu gibi kalır.
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e]);
    const kullan = await istek<Hata>('operator', 'POST', '/stok/teslim-kutusu/sepet/kullan',
      { istasyonId: a.id, malzemeId: h, partiId: satir(h, null).partiId, statuId: null, miktar: '2', uretimEmriId: e });
    assert.equal(kullan.durum, 404, JSON.stringify(kullan.govde));
    assert.equal(await bakiye(h, (await istasyonKonumu(a.id))!), '5.000');

    assert.equal((await istek('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=999999`)).durum, 404);
    assert.equal((await istek('operator_sepet', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${a.id}`)).durum, 403, 'kapsam dışı istasyonun sepeti');
    const harita = (await kutu('operator')).harita;
    assert.ok(harita === null || harita.kareBoyu > 0);
    // Taşıma yolu (#1304): istasyonun Fabrika Haritası karesi kutuda gelir.
    const salon = (await o().vt.tek<{ id: number }>(
      "INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, fabrika_x, fabrika_z, kaydeden_kisi_id) VALUES ('TS-Z', 'Teslim zemini', 12, 8, 4, 900, 900, $1) RETURNING id", [kisiler.get('operator')]))!.id;
    await o().vt.sorgu('INSERT INTO atolye_istasyon_yeri (istasyon_id, salon_id, x, z, donus, genislik, derinlik) VALUES ($1, $2, 5, 5, 0, 2, 2)', [a.id, salon]);
    const zemin = (await kutu('operator')).zemin;
    assert.deepEqual(zemin?.bolumler.find((x) => x.salonId === salon), { salonId: salon, kod: 'TS-Z', sutunlar: ['A', 'B', 'C'], satirlar: ['1', '2'] });
    assert.deepEqual(zemin?.istasyonlar.find((x) => x.istasyonId === a.id), { istasyonId: a.id, salonId: salon, hucre: 'B2' });
    adimStatusuCozucusuKaydet(async () => null);
  });

  // 4570 teslimsiz üretim etiketi (Test plan T3-T9, T11-T13, T20, T21): sonraki adımı aynı istasyonda ya da fason olan üretim satırına
  // teslim açmadan etiket basılır; satır, adım ve hedef sunucuda yeniden okunur; etiketlenen pay satır anahtarına bağlıdır.
  test('4570 teslimsiz üretim etiketi: aynı istasyon ve fason satırı etiketlenir, teslim açılmaz; adet sınırı, tekrar, yeniden bas, satır anahtarı', async () => {
    const ym = await kart('yarimamul');
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`UE-${sira}`]);
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 500, $3, $4, $5, $6) RETURNING id',
      [`P-E${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    const adim = async (opNo: number, istasyonId: number | null, ad: string): Promise<number> => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [e, opNo / 10, opNo, tip!.id, ad, istasyonId]))!.id;
    // Rota [A, A, fason, A, B, A]: OP 10 -> aynı istasyon, OP 20 -> fason, OP 40 -> B, OP 60 son adım.
    await adim(10, a.id, 'ORN-Torna kaba');
    await adim(20, a.id, 'ORN-Torna');
    await adim(30, null, 'ORN-Isıl işlem');
    await adim(40, a.id, 'ORN-Taşlama');
    await adim(50, b.id, 'ORN-Freze');
    const op60 = await adim(60, a.id, 'ORN-Son');
    const statu = async (op: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-E', $1, $2, '#2F6FDE', 'YM') RETURNING id", [`OP ${op}`, `adim-${randomBytes(4).toString('hex')}`]))!.id;
    const st = new Map<number, number>();
    for (const op of [10, 20, 40, 60]) st.set(op, await statu(op));
    const yansit = async (op: number, fark: string) => {
      adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? st.get(op)! : null));
      await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: op60, istasyonId: a.id, kisiId: kisiler.get('operator')!, fark }));
    };
    // Sonraki sayımlar ilk statüden düşer: OP 10 satırında 438 - 39 = 399 kalır.
    await yansit(10, '438');
    await yansit(20, '30');
    await yansit(40, '7');
    await yansit(60, '2');
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? (g.uretimEmriId === e ? st.get(g.opNo) ?? null : null) : null));
    const h = await kart('hammadde');
    await malKabul(h, '5');
    const g = await gonder('depo', { malzemeId: h, miktar: '5', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    await istek('kalite', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '5' });

    const sepet = async () => istasyonSepetiCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${a.id}`)).govde).satirlar;
    const satir = async (op: number) => (await sepet()).find((x) => x.malzemeId === ym && x.statuId === st.get(op))!;
    const teslimSayisi = async () => Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_teslim WHERE malzeme_id = $1', [ym]))!.n);
    const bas = async (op: number, g2: Record<string, unknown> = {}, kim = 'operator') => istek<UretimEtiketiCevabi & Hata>(kim, 'POST', '/stok/uretim-etiketleri',
      { istasyonId: a.id, malzemeId: ym, partiId: (await satir(op))?.partiId ?? null, statuId: st.get(op)!, uretimEmriId: e, kaynakKimligi: randomUUID(), ...g2 });
    const s10 = await satir(10);
    assert.deepEqual([s10.miktar, s10.sonrakiYok, s10.etiketlenen, s10.sonEtiketId], ['399.000', 'ayni-istasyon', undefined, undefined]);
    const kalan = await bakiye(ym, (await istasyonKonumu(a.id))!, st.get(10)!);

    // T3 + T12: 150 basılır; teslim açılmaz, sepet ve stok aynı; varsayılan adet etiketsiz kalandır (249).
    const ilk = await bas(10, { miktar: '150', partiId: s10.partiId });
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.deepEqual([uretimEtiketiCevabi.parse(ilk.govde).etiket.miktar, ilk.govde.etiketlenen, ilk.govde.etiketsiz], ['150.000', '150', '249']);
    assert.match(ilk.govde.etiket.no, /^ET-\d{6}$/);
    assert.equal(ilk.govde.uyari, undefined, '4620 D8: lotsuz emirde lot uyarısı yok');
    assert.equal(await teslimSayisi(), 0, 'teslim kaydı açılmaz');
    assert.equal(await bakiye(ym, (await istasyonKonumu(a.id))!, st.get(10)!), kalan, 'stok değişmez');
    const kayit = (await o().vt.tek<{ cikis_op_no: number; hedef_op_no: number; hedef_ad: string; fason: boolean; konum_id: number }>(
      'SELECT cikis_op_no, hedef_op_no, hedef_ad, fason, konum_id FROM stok_uretim_etiketi WHERE id = $1', [ilk.govde.etiket.id]))!;
    assert.deepEqual([kayit.cikis_op_no, kayit.hedef_op_no, kayit.hedef_ad, kayit.fason, kayit.konum_id], [10, 20, 'ORN-Torna', false, await istasyonKonumu(a.id)]);
    const sonra = await satir(10);
    assert.deepEqual([sonra.miktar, sonra.etiketlenen, sonra.sonEtiketId], ['399.000', '150', ilk.govde.etiket.id]);

    // T7: aynı kaynak kimliği ikinci etiket açmaz.
    const kimlik = randomUUID();
    const t1 = await bas(10, { miktar: '9', partiId: s10.partiId, kaynakKimligi: kimlik });
    const t2 = await bas(10, { miktar: '9', partiId: s10.partiId, kaynakKimligi: kimlik });
    assert.equal(t2.govde.etiket.id, t1.govde.etiket.id);
    assert.equal(t2.govde.etiketlenen, '159', 'ikinci istek adet yazmaz');

    // T6: etiketsiz kalandan fazlası, sıfır ve eksi reddedilir; CHECK doğrudan yazmayı da reddeder.
    const fazla = await bas(10, { miktar: '241', partiId: s10.partiId });
    assert.equal(fazla.durum, 400, JSON.stringify(fazla.govde));
    assert.match(fazla.govde.mesaj, /etiketsiz kalanı 240/);
    assert.equal(fazla.govde.alan, 'miktar');
    for (const m of ['0', '-1']) assert.equal((await bas(10, { miktar: m, partiId: s10.partiId })).durum, 400, m);
    await assert.rejects(o().sahip.sorgu(
      "INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, fason, miktar, kisi_id) VALUES ('ET-X', 'dogrudan-1', $1, $2, $3, $4, 10, 20, false, 0, $5)",
      [kayit.konum_id, ym, st.get(10), e, kisiler.get('operator')]), /stok_uretim_etiketi_miktar_pozitif/);

    // T12: adetsiz istek etiketsiz kalanın hepsini basar; sonra yeni etiket açılmaz, yeniden bas son etiketi döner (T8, T21).
    const kalanHepsi = await bas(10, { partiId: s10.partiId });
    assert.deepEqual([kalanHepsi.durum, kalanHepsi.govde.etiket.miktar, kalanHepsi.govde.etiketsiz], [200, '240.000', '0']);
    assert.equal((await bas(10, { partiId: s10.partiId })).durum, 400, 'etiketsiz kalan sıfır');
    const sayi = async () => Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_uretim_etiketi WHERE uretim_emri_id = $1', [e]))!.n);
    const once = await sayi();
    const yeniden = await bas(10, { partiId: s10.partiId, yeniden: true, miktar: '5' });
    assert.deepEqual([yeniden.durum, yeniden.govde.etiket.id, yeniden.govde.etiketlenen], [200, kalanHepsi.govde.etiket.id, '399']);
    assert.equal(await sayi(), once, 'yeniden bas kayıt ve adet yazmaz');

    // T4: fason satırı; hedef fason adımı, fason=true.
    const fason = await bas(20);
    assert.equal(fason.durum, 200, JSON.stringify(fason.govde));
    assert.deepEqual(Object.values((await o().vt.tek<{ c: number; h: number; a: string; f: boolean }>(
      'SELECT cikis_op_no AS c, hedef_op_no AS h, hedef_ad AS a, fason AS f FROM stok_uretim_etiketi WHERE id = $1', [fason.govde.etiket.id]))!), [20, 30, 'ORN-Isıl işlem', true]);
    // T9: başka statü satırının etiketi OP 10 satırının payını değiştirmez.
    assert.equal((await satir(10)).etiketlenen, '399');
    assert.equal((await satir(20)).etiketlenen, '30');

    // T5: sonraki istasyon, son adım ve rota dışı satır reddedilir (sunucu sonraki adımı yeniden hesaplar).
    for (const [op, ad] of [[40, 'sonraki istasyon'], [60, 'son adım']] as const) {
      const r = await bas(op);
      assert.equal(r.durum, 400, `${ad} ${JSON.stringify(r.govde)}`);
      assert.match(r.govde.mesaj, /yalnız sonraki adımı aynı istasyonda ya da fason/);
    }
    const hs = (await sepet()).find((x) => x.malzemeId === h)!;
    const rotaDisi = await istek<Hata>('operator', 'POST', '/stok/uretim-etiketleri',
      { istasyonId: a.id, malzemeId: h, partiId: hs.partiId, statuId: null, uretimEmriId: e, kaynakKimligi: randomUUID() });
    assert.equal(rotaDisi.durum, 400, JSON.stringify(rotaDisi.govde));
    // Sepette olmayan satır ve öteki istasyon.
    assert.equal((await istek('operator', 'POST', '/stok/uretim-etiketleri', { istasyonId: a.id, malzemeId: ym, partiId: null, statuId: null, uretimEmriId: e, kaynakKimligi: randomUUID() })).durum, 400, 'sepette yok');
    assert.equal((await istek('operator', 'POST', '/stok/uretim-etiketleri', { istasyonId: b.id, malzemeId: ym, partiId: null, statuId: st.get(10), uretimEmriId: e, kaynakKimligi: randomUUID() })).durum, 400);
    // Yeniden bas: etiketi olmayan satır.
    const yok = await bas(40, { yeniden: true });
    assert.deepEqual([yok.durum, yok.govde.alan], [400, 'yeniden']);

    // Yetki ve kapsam: stok.istek olmayan 403, kapsam dışı istasyon 403.
    assert.equal((await bas(10, {}, 'sevkiyat')).durum, 403);
    assert.equal((await bas(10, {}, 'operator_kisitli')).durum, 403);
    // T13: adım sürerken sayılan 50 daha etiketsiz kalandır (sayım öteki satırları değiştirir; en sona konur).
    const etiketSayisi = await sayi();
    await yansit(10, '50');
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? (g.uretimEmriId === e ? st.get(g.opNo) ?? null : null) : null));
    const artan = await satir(10);
    assert.deepEqual([artan.miktar, artan.etiketlenen], ['449.000', '399']);
    // T20: sayım düzeltmesi sepeti etiketlenenin altına indirir; etiket kaydı silinmez, satır fazlayı gösterir.
    await yansit(10, '-100');
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? (g.uretimEmriId === e ? st.get(g.opNo) ?? null : null) : null));
    const dusen = await satir(10);
    assert.deepEqual([dusen.miktar, dusen.etiketlenen], ['349.000', '399']);
    assert.equal(await sayi(), etiketSayisi, 'düzeltme etiket kaydını silmez');
    // 4620 D8 (Risk D8 koşul 1): emir lot akışındaysa etiket yine basılır, lot kartı uyarısı döner; teslim, stok ve sayım yazılmaz.
    await yansit(10, '60');
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? (g.uretimEmriId === e ? st.get(g.opNo) ?? null : null) : null));
    await o().sahip.sorgu('INSERT INTO stok_uretim_lotu_emri (uretim_emri_id, kisi_id) VALUES ($1, $2)', [e, kisiler.get('yonetici')]);
    const stokOnce = await bakiye(ym, (await istasyonKonumu(a.id))!, st.get(10)!);
    const sayimOnce = (await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_hareketi WHERE malzeme_id = $1', [ym]))!.n;
    const lotlu = await bas(10, { miktar: '10' });
    assert.equal(lotlu.durum, 200, JSON.stringify(lotlu.govde));
    assert.equal(lotlu.govde.uyari, URETIM_ETIKETI_LOTLU);
    assert.equal(await sayi(), etiketSayisi + 1, 'etiket kaydı açılır');
    assert.equal(await teslimSayisi(), 0);
    assert.equal(await bakiye(ym, (await istasyonKonumu(a.id))!, st.get(10)!), stokOnce, 'stok değişmez');
    assert.equal((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_hareketi WHERE malzeme_id = $1', [ym]))!.n, sayimOnce, 'hareket yazılmaz');

    adimStatusuCozucusuKaydet(async () => null);
  });

  // Test D1 tur 1: satır anahtarı partiyi de taşır (aynı emir ve statüde iki parti ayrı satırdır); teslimle gelen (üretim kökenli olmayan) satır etiketlenmez.
  test('4570 satır anahtarı parti ve köken: iki partinin payı ayrı; teslim kökenli satır teslimsiz etiketlenmez', async () => {
    const ym = await kart('yarimamul');
    const a = await istasyon();
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`UP-${sira}`]);
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 50, $3, $4, $5, $6) RETURNING id',
      [`P-P${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    for (const op of [10, 20]) {
      await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [e, op / 10, op, tip!.id, `ORN-OP ${op}`, a.id]);
    }
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-P', 'OP 10', $1, '#2F6FDE', 'YM') RETURNING id", [`adim-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.uretimEmriId === e && g.opNo === 10 ? s10 : null));
    // Sepette üç satır: aynı emir ve statüde iki üretim partisi, bir de başka yerden teslimle gelen parti.
    // İstasyon konumu ilk teslimde açılır.
    const kabul = await kabulKonumu();
    const hm = await kart('hammadde');
    await malKabul(hm, '1');
    assert.equal((await gonder('depo', { malzemeId: hm, miktar: '1', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } })).durum, 200);
    const konum = (await istasyonKonumu(a.id))!;
    const giris = async (parti: number, miktar: string, kaynak: number | null) => {
      await o().sahip.sorgu(
        `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ($1, pg_current_xact_id(), $2) RETURNING id),
           h AS (INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, kaynak_konum_id, hedef_konum_id, kaynak_statu_id, hedef_statu_id, miktar, kisi_id, uretim_emri_id, giris_kaynagi)
                 VALUES ($1, $3, $4, 'kisi', $5::int, $6, CASE WHEN $5::int IS NOT NULL THEN $7::int END, $7::int, $8, $2, $9, CASE WHEN $1 = 'giris' THEN 'uretim' END) RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`,
        [kaynak === null ? 'giris' : 'transfer', kisiler.get('operator'), ym, parti, kaynak, konum, s10, miktar, e]);
    };
    // Emrin partisi (emre tek) ve emirsiz bir partinin bu emre ayrılan payı (4481 D2): aynı emir ve statüde iki satır.
    // 4768: ayrılan 16'nın 10'unu emrin kendi partisi karşılar, emirsiz partiden pay artan 6'dır.
    const parti = async (lot: string, emir: number | null) => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id, uretim_emri_id) VALUES ($1, $2, $3, $4) RETURNING id', [ym, `ORN-LOT-${lot}-${sira}`, kisiler.get('yonetici'), emir]))!.id;
    const [p1, p2] = [await parti('A', e), await parti('B', null)];
    for (const [p, m] of [[p1, '10'], [p2, '6']] as const) {
      await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', [ym, konum, p, s10, m]);
      await giris(p, m, null);
    }
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 16)', [ym, s10, e]);
    const sepet = async () => istasyonSepetiCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${a.id}`)).govde).satirlar;
    const satir = async (p: number) => (await sepet()).find((x) => x.malzemeId === ym && x.partiId === p)!;
    assert.deepEqual([(await satir(p1)).uretimEmriId, (await satir(p2)).uretimEmriId], [e, e]);
    assert.deepEqual([(await satir(p1)).koken, (await satir(p2)).koken, (await satir(p2)).sonrakiYok], ['uretim', 'uretim', 'ayni-istasyon']);
    const bas = (partiId: number) => istek<UretimEtiketiCevabi & Hata>('operator', 'POST', '/stok/uretim-etiketleri',
      { istasyonId: a.id, malzemeId: ym, partiId, statuId: s10, uretimEmriId: e, kaynakKimligi: randomUUID() });
    const b1 = await bas(p1);
    assert.deepEqual([b1.durum, b1.govde.etiket.miktar, b1.govde.etiketsiz], [200, '10.000', '0'], JSON.stringify(b1.govde));
    assert.equal((await satir(p2)).etiketlenen, undefined, 'öteki partinin payı değişmez');
    const b2 = await bas(p2);
    assert.deepEqual([b2.durum, b2.govde.etiket.miktar, b2.govde.etiketlenen], [200, '6.000', '6'], JSON.stringify(b2.govde));
    // Son girişi başka yerden teslim olan satır üretim kökenli değildir: teslimsiz etiket basılmaz.
    await giris(p2, '0.001', kabul);
    assert.equal((await satir(p2)).koken, 'teslim');
    const b3 = await bas(p2);
    assert.equal(b3.durum, 400, JSON.stringify(b3.govde));
    assert.match(b3.govde.mesaj, /yalnız sonraki adımı aynı istasyonda ya da fason olan üretim satırına/);
    adimStatusuCozucusuKaydet(async () => null);
  });

  // 4570 D3 (Test plan T15-T19): teslim önce satırın etiketli payını tüketir; tamamı etiketli teslim yeni etiket istemez, kısmında teslim
  // etiketi yalnız etiketsiz adedi taşır; red ve iptal bağı silmez ama açık paya saymaz; eşzamanlı iki teslim aynı payı iki kez düşmez.
  test('4570 D3 teslim etiketli payı tüketir: bağ, etiket adedi, Basılacaklar, red/iptal geri açar, eşzamanlı teslim', async () => {
    const ym = await kart('yarimamul');
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`UT-${sira}`]);
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 500, $3, $4, $5, $6) RETURNING id',
      [`P-T${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    for (const [op, ist] of [[10, a.id], [20, a.id], [30, b.id]] as const) {
      await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [e, op / 10, op, tip!.id, `ORN-OP ${op}`, ist]);
    }
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-T', 'OP 10', $1, '#2F6FDE', 'YM') RETURNING id", [`adim-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.uretimEmriId === e && g.opNo === 10 ? s10 : null));
    const hm = await kart('hammadde');
    await malKabul(hm, '1');
    assert.equal((await gonder('depo', { malzemeId: hm, miktar: '1', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } })).durum, 200);
    const konum = (await istasyonKonumu(a.id))!;
    const parti = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id, uretim_emri_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [ym, `ORN-LOT-T-${sira}`, kisiler.get('yonetici'), e]))!.id;
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 400, now())', [ym, konum, parti, s10]);
    await o().sahip.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $1) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, hedef_konum_id, hedef_statu_id, miktar, kisi_id, uretim_emri_id, giris_kaynagi)
               VALUES ('giris', $2, $3, 'kisi', $4, $5, 400, $1, $6, 'uretim') RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [kisiler.get('operator'), ym, parti, konum, s10, e]);
    const bas = async (miktar: string) => {
      const c = await istek<UretimEtiketiCevabi & Hata>('operator', 'POST', '/stok/uretim-etiketleri',
        { istasyonId: a.id, malzemeId: ym, partiId: parti, statuId: s10, uretimEmriId: e, miktar, kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde;
    };
    const teslimEt = (miktar: string) => gonder('operator', { malzemeId: ym, miktar, partiId: parti, statuId: s10, uretimEmriId: e, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    const satir = async () => istasyonSepetiCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${a.id}`)).govde).satirlar.find((x) => x.partiId === parti)!;
    const baglar = async (teslimId: number) => (await o().vt.sorgu<{ etiket_id: number; miktar: string }>('SELECT etiket_id, miktar::text AS miktar FROM stok_uretim_etiketi_teslim WHERE teslim_id = $1 ORDER BY etiket_id', [teslimId]));
    const etiketAdedi = async (teslimId: number) => (await o().vt.tx((db) => teslimEtiketleri(db, [teslimId])))[0]!.miktar;
    const bekleyenler = async () => new Set((await o().vt.tx((db) => etiketTeslimleri(db, '2000-01-01T00:00:00Z'))).map((t) => t.id));
    const hareketSayisi = async () => Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_hareketi WHERE malzeme_id = $1', [ym]))!.n);

    const e1 = await bas('100');
    const e2 = await bas('50');
    const hareketOnce = await hareketSayisi();
    // T15: 120 teslim, 150 etiketli: önce eski etiket (100), sonra 20; teslim tamamı etiketli, yeni etiket ve Basılacaklar yok.
    const t1 = await teslimEt('120');
    assert.equal(t1.durum, 200, JSON.stringify(t1.govde));
    assert.deepEqual(await baglar(t1.govde.teslim.id), [{ etiket_id: e1.etiket.id, miktar: '100.000' }, { etiket_id: e2.etiket.id, miktar: '20.000' }]);
    assert.deepEqual(teslimCevabi.parse(t1.govde).teslim.uretimEtiketleri, [{ no: e1.etiket.no, miktar: '100.000' }, { no: e2.etiket.no, miktar: '20.000' }]);
    assert.equal(await etiketAdedi(t1.govde.teslim.id), '0');
    assert.equal((await bekleyenler()).has(t1.govde.teslim.id), false, 'tamamı etiketli teslim Basılacaklar\'a düşmez');
    assert.equal((await satir()).etiketlenen, '30', 'açık pay 150 - 120');
    // 4569: Etiketler penceresi bu emrin bu istasyondan etiketlerini yeni önce verir: payı yoldaki teslime bağlı etiket yolda, açık payı olan sepette.
    const etiketler = async () => {
      const c = await istek('operator', 'GET', `/stok/teslim-kutusu/istasyon-etiketleri?istasyonId=${a.id}&uretimEmriId=${e}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return istasyonEtiketleriCevabi.parse(c.govde).etiketler.map((x) => [x.tur, x.no, x.miktar, x.durum, x.hedef]);
    };
    const hedefAd = 'OP 20 · ORN-OP 20';
    const tsHedef = teslimCevabi.parse(t1.govde).teslim.hedef.kod;
    assert.deepEqual(await etiketler(), [
      ['teslim', t1.govde.teslim.no, '120.000', 'yolda', tsHedef], ['uretim-etiketi', e2.etiket.no, '50.000', 'sepette', hedefAd], ['uretim-etiketi', e1.etiket.no, '100.000', 'yolda', hedefAd],
    ], '4569: yeni önce; teslim etiketi ve üretim etiketleri');
    assert.equal(istasyonEtiketleriCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/istasyon-etiketleri?istasyonId=${b.id}&uretimEmriId=${e}`)).govde).etiketler.length, 0, '4569: hedef istasyonun listesi değil');
    assert.equal((await istek('operator', 'GET', `/stok/teslim-kutusu/istasyon-etiketleri?istasyonId=999999&uretimEmriId=${e}`)).durum, 404);
    // Test bakışı 4569: kapsam dışı istasyonun listesi okunmaz; aynı konumda başka emrin etiketi bu emrin listesine girmez.
    assert.equal((await istek('operator_kisitli', 'GET', `/stok/teslim-kutusu/istasyon-etiketleri?istasyonId=${a.id}&uretimEmriId=${e}`)).durum, 403, '4569: kapsam dışı istasyon');
    const baskaEmir = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no) VALUES ($1, $2, 5, $3, $4, $5) RETURNING id', [`P-T2${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym]))!.id;
    await o().sahip.sorgu(`INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
      VALUES ($1, $2, $3, $4, NULL, NULL, $5, 10, 20, NULL, false, 1, $6)`, [`ET-ORN-${sira}`, randomUUID(), konum, ym, baskaEmir, kisiler.get('operator')]);
    assert.equal((await etiketler()).length, 3, '4569: başka emrin etiketi listede yok');
    // T16: 80 teslim, 30 etiketli: bağ 30, teslim etiketi yalnız 50 etiketsiz adedi taşır ve Basılacaklar'dadır.
    const t2 = await teslimEt('80');
    assert.deepEqual(await baglar(t2.govde.teslim.id), [{ etiket_id: e2.etiket.id, miktar: '30.000' }]);
    assert.equal(await etiketAdedi(t2.govde.teslim.id), '50');
    assert.equal((await bekleyenler()).has(t2.govde.teslim.id), true);
    assert.equal((await satir()).etiketlenen, '0', 'açık pay kalmadı');
    // T19: teslim stok hareketi yazmaz (gönderim yoldadır); etiketli ya da etiketsiz fark etmez.
    assert.equal(await hareketSayisi(), hareketOnce);
    // T17: red ve iptal bağı silmez ama açık paya saymaz; parça sepete döner, ikinci etiket basılmadan yeni teslim aynı etikete bağlanır.
    const red = await istek<Hata>('kalite', 'POST', `/stok/teslimler/${t1.govde.teslim.id}/reddet`, { surum: t1.govde.teslim.surum, neden: 'ORN deneme' });
    assert.equal(red.durum, 200, JSON.stringify(red.govde));
    assert.equal((await baglar(t1.govde.teslim.id)).length, 2, 'bağ silinmez');
    assert.equal((await satir()).etiketlenen, '120');
    assert.equal((await etiketler()).some((x) => x[1] === t1.govde.teslim.no), false, '4569: reddedilen teslimin etiketi listede yok');
    assert.equal((await etiketler()).find((x) => x[1] === e1.etiket.no)?.[3], 'sepette', '4569: red payı geri açar, etiket sepette');
    const iptal = await istek<Hata>('operator', 'POST', `/stok/teslimler/${t2.govde.teslim.id}/iptal-et`, { surum: t2.govde.teslim.surum });
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    assert.equal((await satir()).etiketlenen, '150');
    const sayi = Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_uretim_etiketi WHERE uretim_emri_id = $1', [e]))!.n);
    // T18: açık 150'ye iki eşzamanlı 100'lük teslim: toplam bağ 150'yi aşmaz (biri 100, öteki 50 bağlar).
    const [x, y] = await Promise.all([teslimEt('100'), teslimEt('100')]);
    assert.deepEqual([x.durum, y.durum], [200, 200], JSON.stringify([x.govde, y.govde]));
    const toplam = [...await baglar(x.govde.teslim.id), ...await baglar(y.govde.teslim.id)].reduce((t, r) => t + Number(r.miktar), 0);
    assert.equal(toplam, 150);
    assert.equal(Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_uretim_etiketi WHERE uretim_emri_id = $1', [e]))!.n), sayi, 'yeni etiket açılmaz');
    // Satır kilidi: başka işlem satırı tutarken (etiket basımı gibi) teslim bağ yazmadan bekler; kilit bırakılınca biter.
    let birak = (): void => undefined;
    let tutuldu = (): void => undefined;
    const tutuluyor = new Promise<void>((r) => { tutuldu = r; });
    const tutan = o().vt.tx(async (db) => {
      await sorgular.uretimEtiketiSatiriniKilitle(db, { konumId: konum, malzemeId: ym, partiId: parti, statuId: s10, uretimEmriId: e });
      tutuldu();
      await new Promise<void>((r) => { birak = r; });
    });
    await tutuluyor;
    let bitti = false;
    const bekleyen = teslimEt('1').then((c) => { bitti = true; return c; });
    await new Promise((r) => setTimeout(r, 400));
    const tutulurkenBitti = bitti;
    birak();
    await tutan;
    assert.equal(tutulurkenBitti, false, 'kilit tutulurken teslim bitmez');
    assert.equal((await bekleyen).durum, 200);
    adimStatusuCozucusuKaydet(async () => null);
  });

  test('4580 itiraz iadesi teslim alınınca etiketli pay geri açılır (yeniden eskiye, iade adedi kadar); yolda iken açılmaz', async () => {
    const ym = await kart('yarimamul');
    const [a, b] = [await istasyon(), await istasyon()];
    const itirazci = `op_4580_${sira}`;
    await istasyonluOperator(itirazci, a.isMerkeziId);
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`UI-${sira}`]);
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 500, $3, $4, $5, $6) RETURNING id',
      [`P-I${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    for (const [op, ist] of [[10, a.id], [20, a.id], [30, b.id]] as const) {
      await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [e, op / 10, op, tip!.id, `ORN-OP ${op}`, ist]);
    }
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-I', 'OP 10', $1, '#2F6FDE', 'YM') RETURNING id", [`adim-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.uretimEmriId === e && g.opNo === 10 ? s10 : null));
    const hm = await kart('hammadde');
    await malKabul(hm, '1');
    assert.equal((await gonder('depo', { malzemeId: hm, miktar: '1', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } })).durum, 200);
    const konum = (await istasyonKonumu(a.id))!;
    const parti = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id, uretim_emri_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [ym, `ORN-LOT-I-${sira}`, kisiler.get('yonetici'), e]))!.id;
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 400, now())', [ym, konum, parti, s10]);
    await o().sahip.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $1) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, hedef_konum_id, hedef_statu_id, miktar, kisi_id, uretim_emri_id, giris_kaynagi)
               VALUES ('giris', $2, $3, 'kisi', $4, $5, 400, $1, $6, 'uretim') RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [kisiler.get('operator'), ym, parti, konum, s10, e]);
    const bas = async (miktar: string) => {
      const c = await istek<UretimEtiketiCevabi & Hata>('operator', 'POST', '/stok/uretim-etiketleri',
        { istasyonId: a.id, malzemeId: ym, partiId: parti, statuId: s10, uretimEmriId: e, miktar, kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde;
    };
    const teslimEt = (miktar: string) => gonder('operator', { malzemeId: ym, miktar, partiId: parti, statuId: s10, uretimEmriId: e, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    const satir = async () => istasyonSepetiCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${a.id}`)).govde).satirlar.find((x) => x.partiId === parti)!;
    const baglar = async (teslimId: number) => (await o().vt.sorgu<{ etiket_id: number; miktar: string }>('SELECT etiket_id, miktar::text AS miktar FROM stok_uretim_etiketi_teslim WHERE teslim_id = $1 ORDER BY etiket_id', [teslimId]));
    const al = async (id: number, alinan: string, kim = 'kalite') => {
      const t = await o().vt.tek<{ surum: number }>('SELECT surum FROM stok_teslim WHERE id = $1', [id]);
      const c = await istek<Hata>(kim, 'POST', `/stok/teslimler/${id}/teslim-al`, { surum: t!.surum, alinan });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };

    const e1 = await bas('100');
    const e2 = await bas('50');
    const t = await teslimEt('120');
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.deepEqual(await baglar(t.govde.teslim.id), [{ etiket_id: e1.etiket.id, miktar: '100.000' }, { etiket_id: e2.etiket.id, miktar: '20.000' }]);
    await al(t.govde.teslim.id, '120');
    // İtiraz yalnız onaysız (okutarak alınan) teslimdedir; bu teslim o duruma getirilir, itirazı kaynak istasyonun kişisi yapar.
    await o().sahip.sorgu("UPDATE stok_teslim SET okutarak = true, itiraz_sonu = now() + interval '1 hour' WHERE id = $1", [t.govde.teslim.id]);
    const surum = (await o().vt.tek<{ surum: number }>('SELECT surum FROM stok_teslim WHERE id = $1', [t.govde.teslim.id]))!.surum;
    const it = await istek<TeslimCevabi & Hata>(itirazci, 'POST', `/stok/teslimler/${t.govde.teslim.id}/itiraz`, { surum, neden: 'ORN sorulmadan alındı' });
    assert.equal(it.durum, 200, JSON.stringify(it.govde));
    const iadeId = teslimCevabi.parse(it.govde).teslim.itiraz!.iadeTeslimId!;
    assert.ok(iadeId, 'iade teslimi açıldı');
    assert.equal((await satir()).etiketlenen, '30', 'iade yoldayken parça dönmedi, pay açılmaz');
    // İade 100 alınır (20 eksik): yeniden eskiye geri açılır; e2'nin 20'si, e1'in 80'i. Bağ satırı silinmez.
    // Satır kilidi (Risk notu): etiket basımı satırı tutarken iade alımı bekler; basım açık payı iadeden önce eksik okuyamaz.
    let birak = (): void => undefined;
    let tutuldu = (): void => undefined;
    const tutuluyor = new Promise<void>((r) => { tutuldu = r; });
    const tutan = o().vt.tx(async (db) => {
      await sorgular.uretimEtiketiSatiriniKilitle(db, { konumId: konum, malzemeId: ym, partiId: parti, statuId: s10, uretimEmriId: e });
      tutuldu();
      await new Promise<void>((r) => { birak = r; });
    });
    await tutuluyor;
    let bitti = false;
    const bekleyen = al(iadeId, '100', itirazci).then(() => { bitti = true; });
    await new Promise((r) => setTimeout(r, 400));
    const tutulurkenBitti = bitti;
    birak();
    await tutan;
    await bekleyen;
    assert.equal(tutulurkenBitti, false, 'kilit tutulurken iade alımı bitmez');
    assert.equal((await baglar(t.govde.teslim.id)).length, 2, 'bağ silinmez');
    assert.equal((await satir()).etiketlenen, '130', '30 açık + iade 100');
    // Yeni teslim geri açılan payı eskiden yeniye kullanır: e1 80, e2 50; ikinci etiket gerekmez.
    const t2 = await teslimEt('130');
    assert.equal(t2.durum, 200, JSON.stringify(t2.govde));
    assert.deepEqual(await baglar(t2.govde.teslim.id), [{ etiket_id: e1.etiket.id, miktar: '80.000' }, { etiket_id: e2.etiket.id, miktar: '50.000' }]);
    assert.equal(await o().vt.tx(async (db) => (await teslimEtiketleri(db, [t2.govde.teslim.id]))[0]!.miktar), '0');
    assert.equal((await satir()).etiketlenen, '0');
    // İade ilk (yeni) bağdan küçükse eski bağın payı değişmez: e1 80 + e2 50 bağlı teslime 30 iade -> e2 30 açılır, e1 0 kalır.
    await al(t2.govde.teslim.id, '130');
    await o().sahip.sorgu("UPDATE stok_teslim SET okutarak = true, itiraz_sonu = now() + interval '1 hour' WHERE id = $1", [t2.govde.teslim.id]);
    const surum2 = (await o().vt.tek<{ surum: number }>('SELECT surum FROM stok_teslim WHERE id = $1', [t2.govde.teslim.id]))!.surum;
    const it2 = await istek<TeslimCevabi & Hata>(itirazci, 'POST', `/stok/teslimler/${t2.govde.teslim.id}/itiraz`, { surum: surum2, neden: 'ORN ikinci itiraz' });
    assert.equal(it2.durum, 200, JSON.stringify(it2.govde));
    await al(teslimCevabi.parse(it2.govde).teslim.itiraz!.iadeTeslimId!, '30', itirazci);
    const paylar = await o().vt.tx((db) => sorgular.satirinAcikEtiketPaylari(db, { konumId: konum, malzemeId: ym, partiId: parti, statuId: s10, uretimEmriId: e }, []));
    assert.deepEqual(paylar.map((x) => [x.etiketId, x.acik]), [[e1.etiket.id, '0.000'], [e2.etiket.id, '30.000']]);
    assert.equal((await satir()).etiketlenen, '30');
  });
  test('4570 göç: etiket ve bağ yalnız eklenir; bağ varken etiket ve teslim silinmez; çıkış ve hedef adımı zorunlu', async () => {
    const m = await kart('hammadde');
    await malKabul(m, '3');
    const kabul = await kabulKonumu();
    const e = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('P-G', 'Deneme', 1, $1, $2) RETURNING id", [(await istasyon()).id, kisiler.get('yonetici')]))!.id;
    const ekle = (no: string, cikis: number | null) => o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, uretim_emri_id, cikis_op_no, hedef_op_no, fason, miktar, kisi_id)
       VALUES ($1, $1, $2, $3, $4, $5, 20, false, 2, $6) RETURNING id`, [no, kabul, m, e, cikis, kisiler.get('operator')]);
    await assert.rejects(ekle('ET-G0', null), /cikis_op_no/);
    const et = (await ekle('ET-G1', 10))!.id;
    await assert.rejects(ekle('ET-G1', 10), /stok_uretim_etiketi_no_tek|stok_uretim_etiketi_kaynak_tek/);
    const t = await gonder('depo', { malzemeId: m, miktar: '1', kaynak: { konumId: kabul }, hedef: { istasyonId: (await istasyon()).id } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const teslimId = t.govde.teslim.id;
    await o().sahip.sorgu('INSERT INTO stok_uretim_etiketi_teslim (etiket_id, teslim_id, miktar) VALUES ($1, $2, 1)', [et, teslimId]);
    await assert.rejects(o().sahip.sorgu('INSERT INTO stok_uretim_etiketi_teslim (etiket_id, teslim_id, miktar) VALUES ($1, $2, 0)', [et, teslimId]), /miktar_pozitif|duplicate/);
    await assert.rejects(o().sahip.sorgu('UPDATE stok_uretim_etiketi SET miktar = 3 WHERE id = $1', [et]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM stok_uretim_etiketi WHERE id = $1', [et]));
    await assert.rejects(o().sahip.sorgu('UPDATE stok_uretim_etiketi_teslim SET miktar = 2 WHERE etiket_id = $1', [et]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM stok_teslim WHERE id = $1', [teslimId]));
    await assert.rejects(o().sahip.sorgu('TRUNCATE stok_uretim_etiketi_teslim'));
  });

  test('kart #1289 teslim edilmeyen parça: kullanacak istasyon önceki sepetten görür ve teslim al ile çeker', async () => {
    const ym = await kart('yarimamul');
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TC-${sira}`]);
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 10, $3, $4, $5, $6) RETURNING id',
      [`P-C${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    const adim = async (opNo: number, istasyonId: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [e, opNo / 10, opNo, tip!.id, `OP ${opNo}`, istasyonId]))!.id;
    await adim(10, a.id);
    const op20 = await adim(20, b.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-C', 'OP 10', $1, '#2F6FDE', 'YM') RETURNING id", [`adim-${randomBytes(4).toString('hex')}`]))!.id;
    // Girdisiz rotada ara adım stok yazmaz; A'daki OP 10 statülü 4 parça son adımın sayımıyla kurulur.
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? s10 : null));
    await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: op20, istasyonId: a.id, kisiId: kisiler.get('operator')!, fark: '4' }));
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e]);

    const gelecek = async (istasyonId: number) => gelecekSepetCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/sepet/gelecek?istasyonId=${istasyonId}`)).govde).satirlar;
    const [satir] = await gelecek(b.id);
    assert.deepEqual([satir?.kaynak.id, satir?.malzemeId, satir?.statuId, satir?.miktar, satir?.sonraki?.istasyonId], [a.id, ym, s10, '4.000', b.id]);
    assert.deepEqual(await gelecek(a.id), [], 'kendi sepeti ve sonraki adımı başka istasyon olan satır görünmez');

    const cek = (kim: string, g: Record<string, unknown>) => istek<TeslimCevabi | Hata>(kim, 'POST', '/stok/teslim-kutusu/sepet/cek',
      { istasyonId: b.id, kaynakIstasyonId: a.id, malzemeId: ym, partiId: satir!.partiId, statuId: s10, miktar: '3', kaynakKimligi: `cek-${sira}`, ...g });
    assert.equal((await cek('operator', { miktar: '5', kaynakKimligi: `cek-fazla-${sira}` })).durum, 400, 'sepettekinden fazlası');
    assert.equal((await cek('operator', { istasyonId: a.id, kaynakIstasyonId: b.id, kaynakKimligi: `cek-ters-${sira}` })).durum, 400, 'sonraki adımı olmayan istasyon çekemez');
    await kisiEkle('operator_cek', 'operator');
    const disarida = await istasyon();
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('operator_cek'), disarida.isMerkeziId]);
    assert.equal((await cek('operator_cek', { kaynakKimligi: `cek-kapsam-${sira}` })).durum, 403, 'kapsam dışı istasyon');

    const c = await cek('operator', {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const t = teslimCevabi.parse(c.govde).teslim;
    assert.deepEqual([t.durum, t.alinan, t.statuId], ['teslim', '3.000', s10], 'çeken hem gönderen hem alan; statü değişmez');
    const tekrar = teslimCevabi.parse((await cek('operator', {})).govde).teslim;
    assert.equal(tekrar.id, t.id, 'aynı kimlik ikinci kez taşımaz');
    assert.deepEqual([await bakiye(ym, (await istasyonKonumu(a.id))!, s10), await bakiye(ym, (await istasyonKonumu(b.id))!, s10)], ['1.000', '3.000']);
    adimStatusuCozucusuKaydet(async () => null);
  });

  test('745 iki sepet: önceki istasyonun parçası gelende, burada duran çıkanda; yoldaki teslim gelende; başka emir ve kapsam dışı görünmez', async () => {
    const ym = await kart('yarimamul');
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TS-${sira}`]);
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 10, $3, $4, $5, $6) RETURNING id',
      [`P-S${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    const adim = async (opNo: number, istasyonId: number): Promise<number> => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
      [e, opNo / 10, opNo, tip!.id, `OP ${opNo}`, istasyonId]))!.id;
    await adim(10, a.id);
    const op20 = await adim(20, b.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-S', 'OP 10', $1, '#2F6FDE', 'YM') RETURNING id", [`adim-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym ? s10 : null));
    await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: op20, istasyonId: a.id, kisiId: kisiler.get('operator')!, fark: '4' }));
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'planli' WHERE id = $1", [e]);

    const sepetler = async (istasyonId: number, emirId = e, kim = 'operator') => {
      const c = await istek(kim, 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${istasyonId}&uretimEmriId=${emirId}`);
      return c.durum === 200 ? istasyonSepetleriCevabi.parse(c.govde) : c.durum;
    };
    const bde = await sepetler(b.id);
    assert.ok(typeof bde !== 'number');
    assert.deepEqual(bde.gelen.bekleyen.map((x) => [x.kaynak.id, x.malzemeId, x.statuId, x.miktar]), [[a.id, ym, s10, '4.000']], 'önceki istasyonda üretilen gelende');
    assert.deepEqual([bde.gelen.yolda, bde.cikan], [[], []]);
    const ade = await sepetler(a.id);
    assert.ok(typeof ade !== 'number');
    assert.deepEqual(ade.cikan.map((x) => [x.malzemeId, x.miktar, x.sonraki?.istasyonId]), [[ym, '4.000', b.id]], 'burada duran parça sonraki istasyonuyla çıkanda');
    assert.deepEqual(ade.gelen.bekleyen, [], 'kendi sepeti gelende görünmez');

    const g = await istek<TeslimCevabi>('operator', 'POST', '/stok/teslimler/gonder', {
      statuId: s10, not: null, kaynakKimligi: randomUUID(), malzemeId: ym, miktar: '3', partiId: ade.cikan[0]!.partiId, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id }, uretimEmriId: e, kartOnayi: true,
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const sonra = await sepetler(b.id);
    assert.ok(typeof sonra !== 'number');
    assert.deepEqual(sonra.gelen.yolda.map((t) => [t.id, t.miktar, t.statuId]), [[g.govde.teslim.id, '3.000', s10]], 'gönderilen yolda gelende');
    assert.deepEqual(sonra.gelen.bekleyen.map((x) => x.miktar), ['1.000'], 'yoldaki ayrılmıştır, bekleyende kalan görünür');
    assert.deepEqual(ade.edilen, [], '4564: gönderimden önce teslim edilen yok');
    const aSonra = await sepetler(a.id);
    assert.ok(typeof aSonra !== 'number');
    assert.deepEqual(aSonra.edilen.map((x) => [x.malzemeId, x.miktar]), [[ym, '3.000']], '4564: yoldaki teslim kaynağın edileninde');
    assert.deepEqual(sonra.edilen, [], '4564: hedefin edileni değil');

    // Test bakışı 4564: kısmi alınan teslim alınan kadar sayılır; reddedilen ve iptal edilen teslim kaynağın edileninde yok.
    const al = await istek<TeslimCevabi>('kalite', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '2' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const edilen = async () => {
      const c = await sepetler(a.id);
      assert.ok(typeof c !== 'number');
      return c;
    };
    assert.deepEqual((await edilen()).edilen.map((x) => [x.malzemeId, x.miktar]), [[ym, '2.000']], '4564: 3 gönderilip 2 alınan teslim 2 sayılır');
    const birGonder = async () => {
      const c = await edilen();
      const t = await istek<TeslimCevabi>('operator', 'POST', '/stok/teslimler/gonder', {
        statuId: s10, not: null, kaynakKimligi: randomUUID(), malzemeId: ym, miktar: '1', partiId: c.cikan[0]!.partiId, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id }, uretimEmriId: e, kartOnayi: true,
      });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      return t.govde.teslim;
    };
    const r = await birGonder();
    const red = await istek('kalite', 'POST', `/stok/teslimler/${r.id}/reddet`, { surum: r.surum, neden: 'ORN yanlış parça' });
    assert.equal(red.durum, 200, JSON.stringify(red.govde));
    const ip = await birGonder();
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${ip.id}/iptal-et`, { surum: ip.surum })).durum, 200);
    assert.deepEqual((await edilen()).edilen.map((x) => [x.malzemeId, x.miktar]), [[ym, '2.000']], '4564: reddedilen ve iptal edilen teslim edilende yok');

    const baska = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no) VALUES ($1, $2, 1, $3, $4, $5) RETURNING id',
      [`P-S2${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym]))!.id;
    const bos = await sepetler(b.id, baska);
    assert.ok(typeof bos !== 'number');
    assert.deepEqual([bos.gelen.bekleyen, bos.gelen.yolda, bos.cikan], [[], [], []], 'başka emrin parçası görünmez');
    await kisiEkle('operator_iki_sepet', 'operator');
    const disarida = await istasyon();
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('operator_iki_sepet'), disarida.isMerkeziId]);
    assert.equal(await sepetler(b.id, e, 'operator_iki_sepet'), 403, 'kapsam dışı istasyon');
    assert.equal(await sepetler(999999), 404);
    adimStatusuCozucusuKaydet(async () => null);
  });

  test('4666: teslimin adımı parçanın rotadaki yerinden; OP 10 parçası depo istasyonuna gidince OP 90 yazılmaz, etiket ve okutma sıradaki OP 20', async () => {
    const [urun, hm] = [await kart('mamul'), await kart('hammadde')];
    const [a, b, depo] = [await istasyon(), await istasyon(), await istasyon()];
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TY-${sira}`]);
    const e = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id, durum) VALUES ($1, $2, 5, $3, $4, $5, $6, 'planli') RETURNING id",
      [`P-Y${sira}-${randomBytes(2).toString('hex')}`, 'Deneme', a.id, kisiler.get('yonetici'), urun, await revizyon(urun)]))!.id;
    // OP 10 torna (a), OP 20 başka yerde (b), OP 90 paketleme depo istasyonunda.
    const ie: Record<number, number> = {};
    for (const [opNo, ist] of [[10, a.id], [20, b.id], [90, depo.id]] as const) {
      ie[opNo] = (await o().sahip.tek<{ id: number }>('INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
        [e, opNo / 10, opNo, tip!.id, `Adım ${opNo}`, ist]))!.id;
    }
    const statu = async (ad: string) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-Y', $1, $2, '#2F6FDE', 'HM') RETURNING id", [ad, `adim-${randomBytes(4).toString('hex')}`]))!.id;
    const [s10, s20] = [await statu('OP 10'), await statu('OP 20')];
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== urun ? null : g.opNo === 10 ? s10 : g.opNo === 20 ? s20 : null));
    try {
      const konum = async (istasyonId: number): Promise<number> => {
        await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-' || $1::int::text, 'istasyon', 'Deneme istasyon', $1::int FROM stok_depo WHERE kod = 'ANA'
          ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING`, [istasyonId]);
        return (await istasyonKonumu(istasyonId))!;
      };
      const parti = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id", [hm, `ORN-LOT-Y${sira}`, kisiler.get('yonetici')]))!.id;
      const gonderAl = async (statuId: number, miktar: string) => {
        await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', [hm, await konum(a.id), parti, statuId, miktar]);
        const g = await istek<TeslimCevabi & Hata>('operator', 'POST', '/stok/teslimler/gonder', {
          statuId, not: null, kaynakKimligi: randomUUID(), malzemeId: hm, miktar, partiId: parti, kaynak: { istasyonId: a.id }, hedef: { istasyonId: depo.id }, uretimEmriId: e, kartOnayi: true,
        });
        assert.equal(g.durum, 200, JSON.stringify(g.govde));
        return g.govde.teslim;
      };
      const adimi = async (id: number) => (await o().vt.tek<{ is_emri_id: number | null }>('SELECT is_emri_id FROM stok_teslim WHERE id = $1', [id]))!.is_emri_id;
      const okut = async (id: number) => {
        const c = await istek('operator', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(`TS:${String(id)}`)}`);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        const x = okutCozCevabi.parse(c.govde);
        assert.equal(x.tur, 'teslim');
        return x as Extract<typeof x, { tur: 'teslim' }>;
      };

      const ts = await gonderAl(s10, '5');
      assert.equal(await adimi(ts.id), null, 'kabul 1: OP 10 parçasının hemen sonraki adımı OP 20 başka yerde; OP 90 yazılmaz');
      const [et] = await o().vt.tx((db) => teslimEtiketleri(db, [ts.id]));
      assert.deepEqual([et!.kaynak.opNo, et!.hedef.opNo, et!.hedef.ad], [10, 20, 'Adım 20'], 'kabul 6: etikette yapılan OP 10, sıradaki OP 20 rotadan');
      const yolda = await okut(ts.id);
      assert.equal(yolda.adim, null, 'yoldaki etiket OP 90 işini açmaz');
      const al = await istek('kalite', 'POST', `/stok/teslimler/${ts.id}/teslim-al`, { surum: ts.surum, alinan: '5' });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
      const alindi = await okut(ts.id);
      assert.deepEqual([alindi.eylem, alindi.adim, alindi.siradaki], ['bekliyor', null, { opNo: 20, ad: 'Adım 20' }], 'kabul 6: depo istasyonunda okutma OP 90ı açmaz');
      // Kabul 8: stok ve adım durumu değişmez; parça OP 10 statüsünde, OP 90 bekliyor.
      assert.equal(await bakiye(hm, await konum(depo.id), s10), '5.000');
      assert.equal((await o().vt.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [ie[90]]))!.durum, 'bekliyor');
      // Kabul 1 (D2): akışta iki teslim satırı da parçanın çıktığı adımı (OP 10) yazar.
      const akis = (await o().vt.tx((db) => stokAkisKayitlari(db, { bas: null, bit: null, imlec: null, sinir: 500 }))).filter((x) => x.teslimId === ts.id);
      assert.deepEqual(akis.map((x) => [x.tur, x.isEmriId]).sort(), [['teslim_gonderildi', ie[10]], ['teslim_kapandi', ie[10]]]);

      const ts80 = await gonderAl(s20, '2');
      assert.equal(await adimi(ts80.id), ie[90], 'kabul 2: hemen sonraki adım bu istasyondaysa teslim ona bağlanır');
      const [et80] = await o().vt.tx((db) => teslimEtiketleri(db, [ts80.id]));
      assert.deepEqual([et80!.kaynak.opNo, et80!.hedef.opNo, et80!.hedef.ad], [20, 90, et80!.hedef.ad]);
      assert.deepEqual((await okut(ts80.id)).adim, { opNo: 90, isEmriId: ie[90] });
    } finally { adimStatusuCozucusuKaydet(async () => null); }
  });

  test('4481 D2: emirsiz partideki statülü parça emrin rezervi kadar o emrin sepetinde; iki emre bölünür, toplam bakiyeyi aşmaz; teslimle taşınır', async () => {
    const [urun, hm] = [await kart('mamul'), await kart('hammadde')];
    const [a, b, c] = [await istasyon(), await istasyon(), await istasyon()];
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TR-${sira}`]);
    const emirAc = async (): Promise<number> => {
      const e = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id, durum) VALUES ($1, $2, 5, $3, $4, $5, $6, 'planli') RETURNING id",
        [`P-R${sira}-${randomBytes(2).toString('hex')}`, 'Deneme', a.id, kisiler.get('yonetici'), urun, await revizyon(urun)]))!.id;
      for (const [opNo, ist] of [[10, a.id], [20, b.id]] as const) {
        await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6)',
          [e, opNo / 10, opNo, tip!.id, `OP ${opNo}`, ist]);
      }
      return e;
    };
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-R', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`adim-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === urun && g.opNo === 10 ? s10 : null));
    const konum = async (istasyonId: number): Promise<number> => {
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-' || $1::int::text, 'istasyon', 'Deneme istasyon', $1::int FROM stok_depo WHERE kod = 'ANA'
        ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING`, [istasyonId]);
      return (await istasyonKonumu(istasyonId))!;
    };
    // Satın alma partisi: emri yok; parça aynı partide statü değiştirerek ilerler. Emrin bağı yalnız rezervdedir.
    const parti = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id", [hm, `ORN-LOT-${sira}`, kisiler.get('yonetici')]))!.id;
    const koy = async (istasyonId: number, miktar: string, statu: number | null) => o().sahip.sorgu(
      'INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', [hm, await konum(istasyonId), parti, statu, miktar]);
    const ayir = (emir: number, miktar: string) => o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)', [hm, s10, emir, miktar]);
    const sepetler = async (istasyonId: number, emirId: number) => {
      const r = await istek('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${istasyonId}&uretimEmriId=${emirId}`);
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      return istasyonSepetleriCevabi.parse(r.govde);
    };
    const e1 = await emirAc();
    await koy(a.id, '5', s10);
    await koy(a.id, '3', null);
    await ayir(e1, '5');
    const ade = await sepetler(a.id, e1);
    assert.deepEqual(ade.cikan.map((x) => [x.malzemeId, x.miktar, x.statuId, x.sonraki?.istasyonId, x.rezervPayi]), [[hm, '5.000', s10, b.id, true]],
      'emirsiz partinin statülü parçası emrin rezervi kadar çıkanda, sonraki istasyon emrin rotasından; statüsüz hammadde yok');
    // 4652 D3: ham malzeme kartındaki ara adım parçası emrin ürün adını taşır; sepet okuması satır başına istek atmaz.
    const urunAdi = (await o().sahip.tek<{ ad: string }>("SELECT kayit->'com'->>'ad' AS ad FROM malzeme_katalog_karti WHERE no = $1", [urun]))!.ad;
    assert.equal(ade.cikan[0]!.urunAd, urunAdi);
    const bde = await sepetler(b.id, e1);
    assert.deepEqual(bde.gelen.bekleyen.map((x) => [x.kaynak.id, x.miktar]), [[a.id, '5.000']], 'sonraki istasyonun geleninde');

    const g = await istek<TeslimCevabi & Hata>('operator', 'POST', '/stok/teslimler/gonder', {
      statuId: s10, not: null, kaynakKimligi: randomUUID(), malzemeId: hm, miktar: '5', partiId: parti, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id }, uretimEmriId: e1, kartOnayi: true,
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual((await sepetler(b.id, e1)).gelen.yolda.map((t) => [t.miktar, t.statuId]), [['5.000', s10]], 'teslim emirle yazılır, gelende yolda');
    const al = await istek('kalite', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '5' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.equal(await bakiye(hm, await konum(b.id), s10), '5.000', 'bakiye hedefte');
    assert.equal((await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND statu_id = $2', [e1, s10]))!.m, '5.000', 'rezerv değişmez, konumsuzdur');
    assert.deepEqual((await sepetler(b.id, e1)).cikan.map((x) => [x.miktar, x.uretimEmriId]), [['5.000', e1]], 'hedefte emrin satırı (girdi olarak bekler)');
    assert.deepEqual((await sepetler(a.id, e1)).cikan, [], 'kaynakta kalmaz');
    assert.deepEqual((await sepetler(a.id, e1)).edilen.map((x) => [x.malzemeId, x.miktar]), [[hm, '5.000']], '4564: emirsiz partiden emirle giden parça kaynağın edileninde (alınan kadar)');

    // İki emir aynı satıra 3 + 2; satır 4 iken ilk emir 3, ikinci 1. Rezerv iki konumda iki kez gösterilmez (Risk U1).
    const [e2, e3] = [await emirAc(), await emirAc()];
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [hm]);
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [hm]);
    await koy(a.id, '5', s10);
    await ayir(e2, '3');
    await ayir(e3, '2');
    const miktar = async (ist: number, e: number) => (await sepetler(ist, e)).cikan.map((x) => x.miktar);
    assert.deepEqual([await miktar(a.id, e2), await miktar(a.id, e3)], [['3.000'], ['2.000']], 'her emir kendi adedini görür');
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 4 WHERE malzeme_id = $1', [hm]);
    assert.deepEqual([await miktar(a.id, e2), await miktar(a.id, e3)], [['3.000'], ['1.000']], 'toplam bakiyeyi aşmaz');
    await koy(c.id, '5', s10);
    assert.deepEqual([await miktar(c.id, e2), await miktar(c.id, e3)], [[], ['1.000']], 'ilk konumda karşılanan pay ikinci konumda yeniden görünmez');
    const cek = await istek<TeslimCevabi & Hata>('operator', 'POST', '/stok/teslim-kutusu/sepet/cek', {
      istasyonId: b.id, kaynakIstasyonId: a.id, malzemeId: hm, partiId: parti, statuId: s10, miktar: '1', kaynakKimligi: randomUUID(), uretimEmriId: e3,
    });
    assert.equal(cek.durum, 200, JSON.stringify(cek.govde));
    assert.equal(cek.govde.teslim.uretimEmriId, e3, 'çekilen pay satırın emriyle');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'taslak' WHERE id = ANY($1::int[])", [[e2, e3]]);
    assert.deepEqual(await miktar(a.id, e2), [], 'açık olmayan emrin rezervi bölünmez');

    // Sınırlar (Test bakışı): statüsüz ve kalitesi serbest olmayan satır bölünmez; pay yolda düşülmüş serbesti aşmaz; rezervden artan emirsiz kalır.
    const e4 = await emirAc();
    const temizle = async () => {
      await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [hm]);
      await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [hm]);
    };
    const sepet = async (ist: number) => {
      const r = await istek<IstasyonSepetiCevabi>('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${ist}`);
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      return r.govde.satirlar.filter((x) => x.malzemeId === hm).map((x) => [x.miktar, x.uretimEmriId, x.rezervPayi ?? false]);
    };
    await temizle();
    await koy(a.id, '3', null);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 3)', [hm, e4]);
    assert.deepEqual(await miktar(a.id, e4), [], 'statüsüz satır rezervle de emre bölünmez');
    await temizle();
    await o().sahip.sorgu(
      "INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris, kalite_durumu) VALUES ($1, $2, $3, $4, 2, now(), 'karar_bekliyor')", [hm, await konum(a.id), parti, s10]);
    await ayir(e4, '2');
    assert.deepEqual(await miktar(a.id, e4), [], 'kalite kararı bekleyen satır emre bölünmez');
    await temizle();
    await koy(a.id, '5', s10);
    await ayir(e4, '2');
    assert.deepEqual(await sepet(a.id), [['2.000', e4, true], ['3.000', null, false]], 'rezervden artan emirsiz satır olarak kalır');
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [hm]);
    const yolla = await istek<TeslimCevabi & Hata>('operator', 'POST', '/stok/teslimler/gonder', {
      statuId: s10, not: null, kaynakKimligi: randomUUID(), malzemeId: hm, miktar: '2', partiId: parti, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id }, uretimEmriId: null, kartOnayi: true,
    });
    assert.equal(yolla.durum, 200, JSON.stringify(yolla.govde));
    await ayir(e4, '5');
    assert.deepEqual(await miktar(a.id, e4), ['3.000'], 'pay yoldaki düşülmüş serbesti aşmaz');
    adimStatusuCozucusuKaydet(async () => null);
  });

  test('4494 D2: emrin tek mal kabul lotu kartın lotudur; lotsuz teslim kartı o lotla açar, lot bekleyen kart o lota bağlanır; lot uydurulmaz', async () => {
    const [urun, hm] = [await kart('mamul'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const yonetici = kisiler.get('yonetici')!;
    const emirAc = async (): Promise<number> => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id, durum) VALUES ($1, $2, 5, $3, $4, $5, $6, 'planli') RETURNING id",
      [`P-K${sira}-${randomBytes(2).toString('hex')}`, 'Deneme', a.id, yonetici, urun, await revizyon(urun)]))!.id;
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-K', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`adim-${randomBytes(4).toString('hex')}`]))!.id;
    await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-' || $1::int::text, 'istasyon', 'Deneme istasyon', $1::int FROM stok_depo WHERE kod = 'ANA'
      ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING`, [a.id]);
    const ka = (await istasyonKonumu(a.id))!;
    const lotAc = async (): Promise<number> => (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id",
      [hm, `ORN-LOT-K${sira}-${randomBytes(2).toString('hex')}`, yonetici]))!.id;
    const koy = (parti: number | null, miktar: string) => o().sahip.sorgu(
      'INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', [hm, ka, parti, s10, miktar]);
    // Emrin lotu: emre yazılmış sarf hareketi (ilk adımın sayımı gibi).
    const sarf = async (e: number, parti: number | null): Promise<number> => (await o().sahip.tek<{ id: number }>(
      `WITH h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, miktar, kisi_id, cikis_nedeni, uretim_emri_id, parti_id, parti_secimi)
         VALUES ('cikis', $1, $2, '1', $3, 'uretime_sarf', $4, $5::int, CASE WHEN $5::int IS NULL THEN NULL ELSE 'kisi' END) RETURNING id),
       f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('cikis', pg_current_xact_id(), $3) RETURNING id),
       s AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
       SELECT id FROM h`,
      [hm, ka, yonetici, e, parti]))!.id;
    // Geri alma: hareketin tersi, aynı işlemde fişiyle.
    const geriAl = async (e: number, h: number, parti: number): Promise<void> => {
      await o().sahip.sorgu(
        `WITH h AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, miktar, kisi_id, uretim_emri_id, parti_id, parti_secimi, geri_alinan_id)
           VALUES ('geri_alma', $1, $2, '1', $3, $4, $5, 'kisi', $6) RETURNING id),
         f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('geri_alma', pg_current_xact_id(), $3) RETURNING id),
         s AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
         SELECT id FROM h`, [hm, ka, yonetici, e, parti, h]);
    };
    const iptalTeslim = (e: number, parti: number) => o().sahip.sorgu(
      `INSERT INTO stok_teslim (no, kaynak_kimligi, malzeme_id, miktar, parti_id, kaynak_konum_id, hedef_konum_id, uretim_emri_id, gonderen_kisi_id, durum, kapatan_kisi_id, kapanis)
       VALUES ($1, $2, $3, '1', $4, $5, (SELECT id FROM stok_konum WHERE kod = 'KABUL'), $6, $7, 'iptal', $7, now())`, [`TS-K${sira}-${randomBytes(3).toString('hex')}`, randomUUID(), hm, parti, ka, e, yonetici]);
    const gonder = async (e: number, parti: number | null, miktar: string) => {
      const r = await istek<TeslimCevabi & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
        statuId: s10, not: null, kaynakKimligi: randomUUID(), malzemeId: hm, miktar, partiId: parti, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id }, uretimEmriId: e, kartOnayi: true,
      });
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
    };
    const kartlar = async (e: number) => (await o().vt.sorgu<{ parti: number | null }>(
      "SELECT parti_id AS parti FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL ORDER BY id", [e])).map((x) => x.parti);
    const lot = await lotAc();
    await koy(lot, '20');
    await koy(null, '20');

    // Kartın belirtisi: 4 lotlu + 1 lotsuz, önce lotsuz teslim: kart lotla açılır, lotlu teslim ikinci kart açmaz.
    const e1 = await emirAc();
    await sarf(e1, lot);
    await gonder(e1, null, '1');
    assert.deepEqual(await kartlar(e1), [lot], 'kart emrin tek lotuyla açıldı');
    const ilkTeslim = await o().vt.tek<{ parti: number | null }>('SELECT parti_id AS parti FROM stok_teslim WHERE uretim_emri_id = $1 ORDER BY id LIMIT 1', [e1]);
    assert.equal(ilkTeslim?.parti, null, 'lotsuz teslim kartın lotunu almaz (V5)');
    await gonder(e1, lot, '4');
    assert.deepEqual(await kartlar(e1), [lot], 'emrin tek kartı');
    const iz = await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM denetim_kaydi WHERE yol = '/stok/refakat-partileri/tek-lot' AND govde->>'uretimEmriId' = $1::text", [e1]);
    assert.equal(iz?.n, 1, 'kartın izinde tek lottan kendiliğinden');

    // Eski lot bekleyen kart: lot bilinmeden açılmış; emrin tek lotuyla gelen teslim kartı o lota bağlar, ikinci kart açılmaz.
    const e2 = await emirAc();
    await gonder(e2, null, '1');
    assert.deepEqual(await kartlar(e2), [null], 'lot bilinmiyor: lot uydurulmaz');
    await sarf(e2, lot);
    await gonder(e2, lot, '2');
    assert.deepEqual(await kartlar(e2), [lot], 'lot bekleyen kart lota bağlandı');
    const baglamaIzi = await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM denetim_kaydi WHERE yol = '/stok/refakat-partileri/tek-lot' AND govde->>'uretimEmriId' = $1::text AND govde->>'yol' = 'baglama'", [e2]);
    assert.equal(baglamaIzi?.n, 1, 'bağlamada tek lottan kendiliğinden izi');
    const hareketler = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1', [e2]);
    assert.equal(hareketler?.n, 1, 'düşümsüz bağlama stok hareketi yazmaz (yalnız testin sarfı)');

    // Eski lot bekleyen kart açıkken yeni lotsuz teslim: ikinci kart açılmaz (Test plan 2); lot tekse bağlanır.
    const e3 = await emirAc();
    await gonder(e3, null, '1');
    await sarf(e3, lot);
    await gonder(e3, null, '1');
    assert.deepEqual(await kartlar(e3), [lot]);

    // İki farklı lot: lot uydurulmaz, kart "Lot bekliyor".
    const [e4, lot2] = [await emirAc(), await lotAc()];
    await koy(lot2, '5');
    await sarf(e4, lot);
    await sarf(e4, lot2);
    await gonder(e4, null, '1');
    assert.deepEqual(await kartlar(e4), [null]);

    // V3: geri alınmış hareketin ve iptal edilen teslimin lotu emrin lotu sayılmaz; kalan tek lotla kart açılır.
    const [e7, e8] = [await emirAc(), await emirAc()];
    await sarf(e7, lot);
    await geriAl(e7, await sarf(e7, lot2), lot2);
    await gonder(e7, null, '1');
    assert.deepEqual(await kartlar(e7), [lot], 'geri alınan sarfın lotu sayılmaz');
    await sarf(e8, lot);
    await iptalTeslim(e8, lot2);
    await gonder(e8, null, '1');
    assert.deepEqual(await kartlar(e8), [lot], 'iptal teslimin lotu sayılmaz');

    // Düşümü olan lot bekleyen kart kendiliğinden bağlanmaz (V4): stok yeniden düşülmez; lotlu teslim bugünkü gibi lot kartı açar.
    const e5 = await emirAc();
    await gonder(e5, null, '1');
    const istisnaId = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id IS NULL', [e5]))!.id;
    const dusum = await sarf(e5, null);
    await o().sahip.sorgu('INSERT INTO stok_refakat_istisna_dusumu (refakat_partisi_id, hareket_id) VALUES ($1, $2)', [istisnaId, dusum]);
    await sarf(e5, lot);
    await gonder(e5, lot, '1');
    assert.deepEqual(await kartlar(e5), [null, lot], 'düşümlü kart bekler, bugünkü lot kartı açılır');

    // Aynı emir + lotla açık kart varken lot bekleyen kart o lota bağlanmaz (Risk U3): iki aynı lotlu kart olmaz.
    const e6 = await emirAc();
    await gonder(e6, null, '1');
    await o().vt.tx((db) => sorgular.refakatPartisiAc(db, { uretimEmriId: e6, malzemeId: hm, partiId: lot, kisiId: yonetici }));
    await sarf(e6, lot);
    await gonder(e6, null, '1');
    assert.deepEqual((await kartlar(e6)).sort(), [lot, null].sort(), 'lot bekleyen kart bekler; aynı lotlu ikinci kart yok');
  });

  test('4494 D1: emri verilmeyen teslim emri rezervden bulur; birden çok emirde ya da payı aşınca seçim döner; emirsiz gönder açık işaretle', async () => {
    const [urun, hm] = [await kart('mamul'), await kart('hammadde')];
    const b = await istasyon();
    const tip = await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TR4494-${sira}`]);
    const ilk = await istasyon();
    const emirAc = async (): Promise<number> => {
      const e = (await o().sahip.tek<{ id: number }>(
        "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id, durum) VALUES ($1, $2, 5, $3, $4, $5, $6, 'planli') RETURNING id",
        [`P-E${sira}-${randomBytes(2).toString('hex')}`, 'Deneme', ilk.id, kisiler.get('yonetici'), urun, await revizyon(urun)]))!.id;
      for (const [opNo, ist] of [[10, ilk.id], [20, b.id]] as const) {
        await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id) VALUES ($1, $2, $3, $4, $5, $6)',
          [e, opNo / 10, opNo, tip!.id, `OP ${opNo}`, ist]);
      }
      return e;
    };
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('M-E', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`adim-${randomBytes(4).toString('hex')}`]))!.id;
    const parti = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id", [hm, `ORN-LOT-E${sira}`, kisiler.get('yonetici')]))!.id;
    // Her durum yeni istasyonda ve temiz rezervle başlar: yoldaki teslim yalnız kendi konumunun serbestini düşer.
    const durum = async (miktar: string, rezerv: [number, string][]): Promise<number> => {
      await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [hm]);
      await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [hm]);
      const a = await istasyon();
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-' || $1::int::text, 'istasyon', 'Deneme istasyon', $1::int FROM stok_depo WHERE kod = 'ANA'
        ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING`, [a.id]);
      await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', [hm, (await istasyonKonumu(a.id))!, parti, s10, miktar]);
      for (const [e, m] of rezerv) await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)', [hm, s10, e, m]);
      return a.id;
    };
    const gonder = (kaynak: number, miktar: string, ek: Record<string, unknown> = {}) => istek<TeslimCevabi & Hata & { ayrinti?: { emirSecimi?: { secenekler: { uretimEmriId: number; pay: string }[]; emirsizKalan: string } } }>('operator', 'POST', '/stok/teslimler/gonder', {
      statuId: s10, not: null, kaynakKimligi: randomUUID(), malzemeId: hm, miktar, partiId: parti, kaynak: { istasyonId: kaynak }, hedef: { istasyonId: b.id }, kartOnayi: true, ...ek,
    });
    const emri = async (kaynak: number, miktar: string, ek: Record<string, unknown> = {}): Promise<number | null> => {
      const r = await gonder(kaynak, miktar, ek);
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      return r.govde.teslim.uretimEmriId;
    };
    const [e1, e2, e3] = [await emirAc(), await emirAc(), await emirAc()];

    // Kartın belirtisi: tek emre 5 ayrılmış emirsiz lot, 1 + 3 + 1 teslim; üçü de emirle, zincirde 3 satır 5 adet.
    let a = await durum('5', [[e1, '5']]);
    assert.deepEqual([await emri(a, '1'), await emri(a, '3'), await emri(a, '1')], [e1, e1, e1]);
    assert.deepEqual(await o().vt.tek('SELECT count(*)::int AS n, sum(miktar)::text AS m FROM stok_teslim WHERE uretim_emri_id = $1', [e1]), { n: 3, m: '5.000' });

    // Rezervden artan (8 satır, 5'i e1'e): 3'e kadar emirsiz (sepetin emirsiz kalanı), payı aşan 8 seçim döner, emirle 8 de payı aşamaz.
    a = await durum('8', [[e1, '5']]);
    const fazla = await gonder(a, '8');
    assert.equal(fazla.durum, 400);
    assert.deepEqual(fazla.govde.ayrinti?.emirSecimi, { secenekler: [{ uretimEmriId: e1, emirNo: (await o().vt.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [e1]))!.n, pay: '5.000' }], emirsizKalan: '3.000' });
    assert.equal((await gonder(a, '8', { uretimEmriId: e1 })).durum, 400, 'gövdedeki emir payını aşamaz (Risk U1)');
    assert.equal(await emri(a, '3'), null, 'emirsiz kalan emirsiz gider');
    a = await durum('8', [[e1, '5']]);
    assert.equal(await emri(a, '4'), e1, 'kalanı aşan ve tek emrin payına sığan miktar o emre');
    a = await durum('8', [[e1, '5']]);
    assert.equal(await emri(a, '3', { emirsiz: true }), null, 'Emirsiz gönder: rezerv aranmaz');
    assert.equal((await gonder(a, '1', { emirsiz: true, uretimEmriId: e1 })).durum, 400, 'emirsiz ile emir birlikte verilmez');

    // İki emir 3 + 2: emir uydurulmaz, seçenekler yalnız o emirler; seçilen emirle payı kadar gider.
    a = await durum('5', [[e2, '3'], [e3, '2']]);
    const iki = await gonder(a, '2');
    assert.equal(iki.durum, 400);
    assert.deepEqual(iki.govde.ayrinti?.emirSecimi?.secenekler.map((x) => [x.uretimEmriId, x.pay]), [[e2, '3.000'], [e3, '2.000']]);
    assert.equal(await emri(a, '2', { uretimEmriId: e3 }), e3);

    // Rezervsiz emirsiz stoktan seçilen emre teslim bugünkü gibi; emrin payı yok ama başka emrin payı varsa satırın emirsiz kalanını aşamaz.
    a = await durum('5', []);
    assert.equal(await emri(a, '5', { uretimEmriId: e1 }), e1);
    assert.equal(await emri(await durum('5', []), '2'), null, 'rezervsiz ve emirsiz gövde: emirsiz');
    a = await durum('8', [[e2, '5']]);
    const baska = await gonder(a, '4', { uretimEmriId: e1 });
    assert.equal(baska.durum, 400);
    assert.match(baska.govde.mesaj, /rezerve/, 'başka emrin payı bugünkü rezerv engeliyle söylenir');
    assert.equal(await emri(a, '3', { uretimEmriId: e1 }), e1);

    // Test T4 (regresyon): yalnız statülü, serbest, partisi emirsiz satır ve kartsız, isteksiz teslim rezervden emir alır; ötekiler bugünkü gibi.
    const satir = async (o_: { statu: number | null; kalite?: string; parti?: number }): Promise<number> => {
      await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [hm]);
      await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [hm]);
      const y = await istasyon();
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-' || $1::int::text, 'istasyon', 'Deneme istasyon', $1::int FROM stok_depo WHERE kod = 'ANA'
        ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING`, [y.id]);
      await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, 8, now())',
        [hm, (await istasyonKonumu(y.id))!, o_.parti ?? parti, o_.statu, o_.kalite ?? 'serbest']);
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 5)', [hm, o_.statu, e1]);
      return y.id;
    };
    const sonuc = async (kaynak: number, ek: Record<string, unknown>) => {
      const r = await gonder(kaynak, '6', ek);
      return [r.durum, r.durum === 200 ? r.govde.teslim.uretimEmriId : r.govde.ayrinti?.emirSecimi === undefined ? r.govde.mesaj : 'secim'];
    };
    assert.deepEqual(await sonuc(await satir({ statu: null }), { statuId: null }), [200, null], 'statüsüz hammadde emre rezerveli: emirsiz, kart engeli yok (V1, 3337)');
    assert.deepEqual(await sonuc(await satir({ statu: s10, kalite: 'sartli' }), { kaliteDurumu: 'sartli' }), [200, null], 'serbest olmayan satır emir almaz');
    const emirli = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id, uretim_emri_id) VALUES ($1, $2, $3, $4) RETURNING id',
      [hm, `ORN-LOT-EE${sira}`, kisiler.get('yonetici'), e2]))!.id;
    assert.deepEqual(await sonuc(await satir({ statu: s10, parti: emirli }), { partiId: emirli }), [200, null], 'emirli partinin satırı rezervden emir almaz (bugünkü gibi)');
    const kartli = await satir({ statu: s10 });
    // e1'in bu lotla kartı yukarıdaki emirli teslimlerle açıldı.
    const kart_ = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id = $2 AND durum = 'acik'", [e1, parti]))!.id;
    assert.deepEqual(await sonuc(kartli, { refakatPartisiId: kart_ }), [200, e1], 'kartlı teslim kartın emriyle; seçim dönmez');
    // İstekli teslim (depodan): isteğin emri yoksa bugünkü gibi; rezervden emir aranmaz, seçim dönmez.
    // Rezerv konumsuzdur ve emirsiz satırlara bölünür: depodaki satır tek olsun diye istasyon satırı silinir.
    await satir({ statu: s10 });
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1', [hm]);
    const kabul = await kabulKonumu();
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 8, now())', [hm, kabul, parti, s10]);
    const ist = malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: hm, miktar: '6', istasyonId: b.id, not: null, kaynakKimligi: randomUUID() })).govde).istek;
    const istekli = await istek<TeslimCevabi & Hata & { ayrinti?: { emirSecimi?: unknown } }>('depo', 'POST', '/stok/teslimler/gonder', {
      statuId: s10, not: null, kaynakKimligi: randomUUID(), malzemeId: hm, miktar: '6', partiId: parti, kaynak: { konumId: kabul }, hedef: { istasyonId: b.id }, istekId: ist.id, kartOnayi: true,
    });
    assert.deepEqual([istekli.durum, istekli.govde.teslim?.uretimEmriId], [200, null], `istekli teslimde rezervden emir aranmaz: ${istekli.govde.mesaj ?? ''}`);
  });

  test('serbest ara alan: bırakılan teslim hemen alınmış sayılır ve transfer yazılır; oradan almak depo işlemi istemez', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '6');
    const a = await istasyon();
    const b = await istasyon();
    const kabul = await kabulKonumu();
    const ilk = await gonder('depo', { malzemeId: h, miktar: '6', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    await istek('operator', 'POST', `/stok/teslimler/${ilk.govde.teslim.id}/teslim-al`, { surum: ilk.govde.teslim.surum, alinan: '6' });
    const ara = (await o().vt.tx((db) => konumAc(db, { tur: 'ara_alan', kod: `B-${sira}`, ad: 'Bekleme' }))).konum.id;
    assert.ok((await kutu('operator')).araAlanlar.some((x) => x.id === ara), 'kutuda ara alan listelenir');

    const bos = await gonder('operator', { malzemeId: h, miktar: '9', kaynak: { istasyonId: a.id }, hedef: { konumId: ara } });
    assert.equal(bos.durum, 400, 'kaynakta olmayan miktar bırakılamaz');
    assert.match(bos.govde.mesaj, /Burada 6 var; fazlası gönderilemez/);
    const g = await gonder('operator', { malzemeId: h, miktar: '4', kaynak: { istasyonId: a.id }, hedef: { konumId: ara } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(g.govde.teslim.durum, 'teslim', 'alan taraf beklenmez');
    assert.equal(g.govde.teslim.alinan, '4.000');
    assert.equal(await bakiye(h, ara), '4.000');
    assert.equal(await bakiye(h, (await istasyonKonumu(a.id))!), '2.000');
    const fazla = await gonder('operator', { malzemeId: h, miktar: '4', kaynak: { istasyonId: a.id }, hedef: { konumId: ara } });
    assert.equal(fazla.durum, 400, 'kalan 2 adet; 4 bırakılamaz');
    // Ara alandan istasyona: depo işlemi olmayan operatör gönderir, istasyon teslimi alınca taşınır.
    assert.equal((await istek('operator', 'GET', `/stok/teslim-kutusu/yerdeki-stok?konumId=${ara}`)).durum, 200);
    const geri = await gonder('operator', { malzemeId: h, miktar: '4', kaynak: { konumId: ara }, hedef: { istasyonId: b.id } });
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.equal(geri.govde.teslim.durum, 'yolda');
    assert.equal(await bakiye(h, ara), '4.000', 'istasyona gönderim alınana kadar yerinde kalır');
  });

  test('kişiye teslim (istasyonsuz istek): malzeme kişinin istasyonuna taşınır; istasyon bilinmiyorsa depo seçer', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '10');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    await kisiEkle('operator_tek', 'operator');
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('operator_tek'), a.isMerkeziId]);
    const iste = async (kim: string): Promise<MalzemeIstegiCevabi['istek']> => {
      const c = await istek<MalzemeIstegiCevabi>(kim, 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: h, miktar: '3', istasyonId: null, not: null, kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.istek;
    };
    const teslimEt = (i: MalzemeIstegiCevabi['istek'], g: Record<string, unknown>) =>
      istek<MalzemeIstegiCevabi & Hata>('depo', 'POST', `/stok/malzeme-istekleri/${i.id}/teslim-et`, { surum: i.surum, karsilanan: '3', ...g });

    const tek = await iste('operator_tek');
    assert.equal((await teslimEt(tek, {})).govde.alan, 'kaynakKonumId', 'konum seçilmeden kapanmaz');
    assert.equal((await teslimEt(tek, { kaynakKonumId: kabul, karsilanan: '30' })).govde.alan, 'karsilanan', 'konumda olmayan miktar');
    const t = await teslimEt(tek, { kaynakKonumId: kabul });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal(t.govde.istek.durum, 'teslim');
    assert.equal(await bakiye(h, (await istasyonKonumu(a.id))!), '3.000', 'kapsamındaki tek istasyona');
    assert.equal(await bakiye(h, kabul), '7.000');

    // 4653: iki istasyonlu kapsamda bugün geçerli tek ataması olan kişi: malzeme atandığı istasyona gider, depo seçmez.
    await kisiEkle('operator_atanan', 'operator');
    const c = await istasyon();
    for (const x of [a, c]) await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [kisiler.get('operator_atanan'), x.isMerkeziId]);
    await o().sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, current_date - 1, '100')", [c.id, kisiler.get('operator_atanan')]);
    const atanan = await teslimEt(await iste('operator_atanan'), { kaynakKonumId: kabul });
    assert.equal(atanan.durum, 200, JSON.stringify(atanan.govde));
    assert.equal(await bakiye(h, (await istasyonKonumu(c.id))!), '3.000', 'atandığı istasyona');
    assert.equal(await bakiye(h, kabul), '4.000');

    // Kapsamı sınırsız ve açık işi olmayan kişinin istasyonu bilinmez: depo seçer.
    const kalite = await iste('kalite');
    const sor = await teslimEt(kalite, { kaynakKonumId: kabul });
    assert.equal(sor.durum, 400);
    assert.equal(sor.govde.alan, 'istasyonId');
    const b = await istasyon();
    assert.equal((await teslimEt(kalite, { kaynakKonumId: kabul, istasyonId: b.id })).durum, 200);
    assert.equal(await bakiye(h, (await istasyonKonumu(b.id))!), '3.000');
    assert.equal(await bakiye(h, kabul), '1.000');
  });

  test('STK-T8 kişiye teslim (299 b, 537 a): imzalı kısa süreli kişi kodu kişinin istasyonuna çözülür; elden teslim hemen kapanır, alıcı taraf itiraz eder', async () => {
    await kisiEkle('alici', 'operator');
    await kisiEkle('alici_yani', 'operator');
    await kisiEkle('alici_yersiz', 'operator');
    const h = await kart('hammadde');
    await malKabul(h, '10');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const b = await istasyon();
    for (const kim of ['alici', 'alici_yani']) await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get(kim), a.isMerkeziId]);
    for (const im of [a.isMerkeziId, b.isMerkeziId]) await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('alici_yersiz'), im]);
    const kc = await istek('alici', 'GET', '/stok/teslim-kutusu/kisi-kodu');
    assert.equal(kc.durum, 200, JSON.stringify(kc.govde));
    const { kod, gecerlilikSonu } = kisiKoduCevabi.parse(kc.govde);
    assert.match(kod, new RegExp(`^KSI-${kisiler.get('alici')}-[0-9A-Z]+-[0-9a-f]{32}$`));
    const kalan = Date.parse(gecerlilikSonu) - Date.now();
    assert.ok(kalan > 60_000 && kalan <= 121_000, `süre ${kalan}`);
    // Okutan, kişinin adını ve bulunduğu istasyonu görür; kod büyük harfle okunsa da geçerlidir.
    const coz = await istek<OkutCozCevabi>('depo', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod.toUpperCase())}`);
    assert.equal(coz.durum, 200, JSON.stringify(coz.govde));
    assert.deepEqual(okutCozCevabi.parse(coz.govde), { tur: 'kisi', kod: kod.toUpperCase(), kisi: { id: kisiler.get('alici')!, ad: 'Deneme alici' }, istasyon: { id: a.id, kod: `TIS${sira - 1}`, ad: `Deneme istasyon ${sira - 1}` } });
    // Değiştirilmiş, süresi geçmiş ya da istasyonu belirsiz kişinin kodu reddedilir.
    const bozuk = `${kod.slice(0, -1)}${kod.endsWith('0') ? '1' : '0'}`;
    assert.equal((await istek<Hata>('depo', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${bozuk}`)).govde.mesaj, 'Kişi kodu geçersiz; karşıdakinden ekrandaki kodu yeniden göstermesini isteyin.');
    const eski = kisiKodu({ id: kisiler.get('alici')! } as Parameters<typeof kisiKodu>[0], Date.now() - 200_000).kod;
    const eskiCevap = await istek<Hata>('depo', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${eski}`);
    assert.equal(eskiCevap.durum, 400);
    assert.match(eskiCevap.govde.mesaj, /süresi geçti/);
    const yersiz = kisiKoduCevabi.parse((await istek('alici_yersiz', 'GET', '/stok/teslim-kutusu/kisi-kodu')).govde).kod;
    assert.match((await istek<Hata>('depo', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${yersiz}`)).govde.mesaj, /bir istasyonda görünmüyor/);
    // Gönderim kodu yeniden doğrular: hedef kişinin istasyonu olmalı, bozuk kod ve kendine teslim reddedilir.
    const govde = { malzemeId: h, miktar: '4', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, aliciKodu: kod };
    assert.match((await gonder('depo', { ...govde, hedef: { istasyonId: b.id } })).govde.mesaj, /istasyonunda; teslim oraya gider/);
    assert.equal((await gonder('depo', { ...govde, aliciKodu: bozuk })).durum, 400);
    const kendi = kisiKoduCevabi.parse((await istek('depo', 'GET', '/stok/teslim-kutusu/kisi-kodu')).govde).kod;
    assert.match((await gonder('depo', { ...govde, aliciKodu: kendi })).govde.mesaj, /Kendinize teslim edemezsiniz|bir istasyonda görünmüyor/);
    const g = await gonder('depo', govde);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const t = teslimCevabi.parse(g.govde).teslim;
    assert.equal(t.aliciAd, 'Deneme alici');
    assert.equal(t.hedef.istasyonId, a.id);
    // 537 a: alıcının gösterdiği kod onaydır; teslim gönderimle kapanır, stok istasyona geçer, ikinci "Teslim al" yoktur.
    assert.deepEqual([t.durum, t.okutarak, t.aciklama], ['teslim', true, 'Elden teslim, alıcı kodu okutuldu']);
    assert.ok(t.itirazSonu && Date.parse(t.itirazSonu) > Date.now(), 'itiraz süresi açık');
    assert.equal(await bakiye(h, (await istasyonKonumu(a.id))!), '4.000');
    assert.equal((await istek<Hata>('alici', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: '4' })).durum, 409, 'kapanmış teslim yeniden alınmaz');
    const sayac = async (kim: string) => (await istek<{ gelen: number }>(kim, 'GET', '/stok/teslim-kutusu/sayac')).govde.gelen;
    assert.equal(await sayac('alici'), 0);
    // Alıcı taraf (kişi ve istasyondakiler) itiraz edilebilecekleri görür; gönderen göremez ve itiraz edemez.
    assert.ok((await kutu('alici')).okutarakAlinanlar?.some((x) => x.id === t.id));
    assert.ok((await kutu('alici_yani')).okutarakAlinanlar?.some((x) => x.id === t.id));
    assert.ok(!(await kutu('depo')).okutarakAlinanlar?.some((x) => x.id === t.id));
    assert.equal((await istek('depo', 'POST', `/stok/teslimler/${t.id}/itiraz`, { surum: t.surum, neden: 'x' })).durum, 403);
    const it = await istek<TeslimCevabi>('alici', 'POST', `/stok/teslimler/${t.id}/itiraz`, { surum: t.surum, neden: 'Eksik geldi' });
    assert.equal(it.durum, 200, JSON.stringify(it.govde));
    assert.equal(teslimCevabi.parse(it.govde).teslim.itiraz?.neden, 'Eksik geldi');
    // Kodsuz teslim eskisi gibi istasyondaki herkese gelir.
    const k2 = teslimCevabi.parse((await gonder('depo', { malzemeId: h, miktar: '1', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } })).govde).teslim;
    assert.equal(k2.aliciAd, null);
    assert.ok((await kutu('alici_yani')).gelenler.some((x) => x.id === k2.id));
  });

  test('STK-H1/H2/H4 hazırlık: istekler istasyona toplanır, listedeki istek tek başına teslim edilmez, kısmi toplanan sırayla dağıtılır', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '10');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const ac = async (miktar: string) => malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: h, miktar, istasyonId: a.id, not: null, kaynakKimligi: randomUUID(),
    })).govde).istek;
    const [i1, i2] = [await ac('3'), await ac('4')];
    const liste = (kim: string, g: Record<string, unknown>) => istek<ToplamaAyrintiCevabi & Hata>(kim, 'POST', '/stok/toplamalar', { ad: 'Torna hazırlığı', ...g });
    assert.equal((await liste('depo', { istekIdler: [i1.id, i2.id] })).durum, 400, 'istekli liste teslim yeri ister');
    assert.equal((await liste('sevkiyat', { istekIdler: [i1.id], hedef: { istasyonId: a.id } })).durum, 403, 'istek karşılamak depo işlemi ister');
    const t = await liste('depo', { istekIdler: [i1.id, i2.id], hedef: { istasyonId: a.id } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const ayrinti = toplamaAyrintiCevabi.parse(t.govde);
    const istKonum = (await istasyonKonumu(a.id))!;
    assert.equal(ayrinti.hedef?.konumId, istKonum);
    assert.deepEqual(ayrinti.kalemler.map((k) => k.istenen), ['7'], 'aynı malzemenin istekleri tek kalem');
    assert.deepEqual(ayrinti.istekler.map((x) => x.durum), ['hazirlaniyor', 'hazirlaniyor']);
    // 4927: listenin özeti malzemeyi söyler (Depo işleri satırı buradan yazar).
    const ozet = (await istek<{ satirlar: ToplamaAyrintiCevabi['toplama'][] }>('depo', 'GET', '/stok/toplamalar?durum=topluyor&sayfaBoyu=200')).govde.satirlar.find((x) => x.id === ayrinti.toplama.id)!;
    assert.deepEqual([ozet.malzemeSayisi, ozet.malzemeAd === null, ozet.istenen], [1, false, '7.000']);
    // STK-H1: listedeki istek başka listeye girmez, tek başına teslim edilmez.
    assert.equal((await liste('depo', { istekIdler: [i1.id], hedef: { istasyonId: a.id } })).durum, 409);
    assert.equal((await gonder('depo', { malzemeId: h, miktar: '3', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: i1.id })).durum, 400);
    const adim = ayrinti.adimlar[0]!;
    const topla = (g: Record<string, unknown>) => istek<ToplamaAyrintiCevabi & Hata>('depo', 'POST', `/stok/toplamalar/${ayrinti.toplama.id}/adimlar/${adim.id}/topla`, { surum: ayrinti.toplama.surum, ...g });
    // STK-H2: planlanandan fazlası toplanmaz; azı kısmidir ve istasyona taşınır.
    assert.equal((await topla({ miktar: '7.5' })).durum, 400);
    const kismi = await topla({ miktar: '5' });
    assert.equal(kismi.durum, 200, JSON.stringify(kismi.govde));
    assert.equal(toplamaAyrintiCevabi.parse(kismi.govde).adimlar[0]!.toplanan, '5');
    assert.equal(await bakiye(h, istKonum), '5.000');
    assert.equal(await bakiye(h, kabul), '5.000');
    const bitti = await istek<ToplamaAyrintiCevabi>('depo', 'POST', `/stok/toplamalar/${ayrinti.toplama.id}/kapat`, { surum: kismi.govde.toplama.surum, durum: 'bitti' });
    assert.equal(bitti.durum, 200, JSON.stringify(bitti.govde));
    // STK-H4: 5 toplandı: önce açılan 3'ü tam, sonraki 2'sini alır.
    const oku = async (id: number) => malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${id}`)).govde).istek;
    assert.deepEqual([(await oku(i1.id)).karsilanan, (await oku(i2.id)).karsilanan], ['3.000', '2.000']);
    assert.equal((await oku(i2.id)).durum, 'teslim');
  });

  test('STK-H1/H3 iptal edilen liste isteği bırakır; yolda teslimi olan isteğe ikinci teslim açılmaz', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '10');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const ist = malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: h, miktar: '2', istasyonId: a.id, not: null, kaynakKimligi: randomUUID(),
    })).govde).istek;
    const t = toplamaAyrintiCevabi.parse((await istek('depo', 'POST', '/stok/toplamalar', { ad: 'İptal denemesi', istekIdler: [ist.id], hedef: { istasyonId: a.id } })).govde);
    const iptal = await istek('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/kapat`, { surum: t.toplama.surum, durum: 'iptal' });
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    const serbest = malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${ist.id}`)).govde).istek;
    assert.equal(serbest.toplamaId, null, 'iptal edilen liste isteği bırakır');
    const gonderIstekli = () => gonder('depo', { malzemeId: h, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: ist.id, kartOnayi: true });
    const ilk = await gonderIstekli();
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    const ikinci = await gonderIstekli();
    assert.equal(ikinci.durum, 400);
    assert.match((ikinci.govde as unknown as Hata).mesaj, /yolda/);
  });

  test('kart #1323: teslim gönderimi aynı istek kimliğiyle bir kez uygulanır; kimliksiz komut reddedilir', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '5');
    const a = await istasyon();
    const govde = { malzemeId: h, miktar: '2', statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } };
    const kimlik = randomUUID();
    const gonderKimlikle = async () => app.inject({
      method: 'POST', url: '/api/stok/teslimler/gonder', headers: { cookie: cerezler.get('depo') ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: govde,
    });
    const [ilk, ikinci] = [await gonderKimlikle(), await gonderKimlikle()];
    assert.equal(ilk.statusCode, 200, ilk.body);
    assert.equal(ikinci.json().teslim.id, ilk.json().teslim.id, 'aynı kimlik ilk cevabı döner');
    const kimliksiz = await app.inject({ method: 'POST', url: '/api/stok/teslimler/gonder', headers: { cookie: cerezler.get('depo') ?? '' }, payload: { ...govde, kaynakKimligi: randomUUID() } });
    assert.equal(kimliksiz.statusCode, 400, kimliksiz.body);
  });

  test('3085: Son yaptıklarım kişinin bugünkü teslim ve taşımalarını yeniden eskiye verir; kabul edilen teslim Alındı olur, başkası görmez', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '10');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const z = (await o().vt.tx((db) => konumAc(db, { tur: 'depo_zemini', kod: `SY-${sira}`, ad: null }))).konum.id;
    assert.equal((await istek<Hata>('depo', 'POST', '/stok/tasima', { malzemeId: h, kaynakKonumId: kabul, hedefKonumId: z, miktar: '4' })).durum, 200);
    const g = await gonder('depo', { malzemeId: h, miktar: '3', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    type Liste = { islemler: { tur: string; id: number; no: string | null; malzemeAd: string | null; miktar: string; nereye: { kod: string }; durum: string; surum: number | null }[] };
    const son = async (kim: string) => {
      const c = await istek<Liste>(kim, 'GET', '/stok/teslim-kutusu/son-islemlerim');
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.islemler;
    };
    const ilk = await son('depo');
    assert.deepEqual(ilk.slice(0, 2).map((x) => [x.tur, x.miktar, x.durum]), [['teslim', '3.000', 'yolda'], ['tasima', '4.000', 'yapildi']]);
    assert.equal(ilk[0]!.id, g.govde.teslim.id);
    assert.equal(ilk[0]!.no, g.govde.teslim.no);
    assert.equal(ilk[0]!.surum, g.govde.teslim.surum);
    assert.equal(ilk[1]!.surum, null);
    const opIlk = await son('operator');
    assert.ok(!opIlk.some((x) => x.tur === 'teslim' && x.id === g.govde.teslim.id), 'başkasının teslimi görünmez');
    assert.ok(!opIlk.some((x) => x.tur === 'tasima' && x.id === ilk[1]!.id), 'başkasının taşıması görünmez');
    // Alıcı teslim alınca kayıt "Alındı" olur; kabulün yazdığı hareket ayrıca taşıma sayılmaz.
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '3' })).durum, 200);
    const sonra = await son('depo');
    assert.deepEqual(sonra.slice(0, 2).map((x) => [x.tur, x.durum]), [['teslim', 'alindi'], ['tasima', 'yapildi']]);
    assert.ok(!(await son('operator')).some((x) => x.tur === 'tasima' && x.miktar === '3.000' && x.malzemeAd === ilk[0]!.malzemeAd), 'kabul hareketi alıcıda taşıma görünmez');
    // Dünkü teslim listede yer almaz (stok_hareketi yalnız eklenir; taşımanın gün sınırı aynı koşulla yazılı).
    await o().vt.tx((db) => db.sorgu(`UPDATE stok_teslim SET gonderim = current_date - interval '1 hour' WHERE id = $1`, [g.govde.teslim.id]));
    assert.ok(!(await son('depo')).some((x) => x.tur === 'teslim' && x.id === g.govde.teslim.id), 'dünkü teslim görünmez');
    // Günün işlemlerinin hepsi, yeniden eskiye.
    for (let i = 0; i < 11; i++) assert.equal((await istek<Hata>('depo', 'POST', '/stok/tasima', { malzemeId: h, kaynakKonumId: i % 2 ? z : kabul, hedefKonumId: i % 2 ? kabul : z, miktar: '1' })).durum, 200);
    const cok = await son('depo');
    const yeniler = cok.slice(0, 11);
    assert.ok(yeniler.length === 11 && yeniler.every((x) => x.tur === 'tasima'), 'en yeni on bir taşıma');
    assert.deepEqual(yeniler.map((x) => x.id), [...yeniler.map((x) => x.id)].sort((a, b) => b - a), 'yeniden eskiye');
    assert.ok(cok.some((x) => x.tur === 'tasima' && x.id === ilk[1]!.id), 'sabahki taşıma da listede');
  });

  test('kart #1323: ters yönlü eşzamanlı taşımalar birbirini kilitlemez; aynı yeni satıra eşzamanlı giriş tek satırda toplanır', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '40');
    const kabul = await kabulKonumu();
    const z = (await o().vt.tx((db) => konumAc(db, { tur: 'depo_zemini', kod: `KZ-${sira}`, ad: null }))).konum.id;
    const yeni = (await o().vt.tx((db) => konumAc(db, { tur: 'depo_zemini', kod: `KY-${sira}`, ad: null }))).konum.id;
    const tasi = (kaynak: number, hedef: number, miktar: string) => istek<Hata>('depo', 'POST', '/stok/tasima', { malzemeId: h, kaynakKonumId: kaynak, hedefKonumId: hedef, miktar });
    assert.equal((await tasi(kabul, z, '20')).durum, 200);
    const sonuclar = await Promise.all(Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? tasi(kabul, z, '1') : tasi(z, kabul, '1'))));
    assert.deepEqual(sonuclar.map((c) => c.durum), Array(10).fill(200), JSON.stringify(sonuclar.filter((c) => c.durum !== 200)));
    assert.equal(await bakiye(h, kabul), '20.000');
    assert.equal(await bakiye(h, z), '20.000');
    // İkisi de henüz olmayan satırı açar: biri bekler, ötekinin satırına ekler (409 "zaten var" değil).
    const acilis = await Promise.all([tasi(kabul, yeni, '3'), tasi(z, yeni, '4')]);
    assert.deepEqual(acilis.map((c) => c.durum), [200, 200], JSON.stringify(acilis));
    assert.equal(await bakiye(h, yeni), '7.000');
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [h, yeni]))!.n, 1);
  });

  test('kart #1410 yolda ayrılan: yoldaki teslim kaynakta ayrılır; ikinci gönderim serbestle sınırlı, sepette ve seçicide yolda ayrı görünür', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '5');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const b = await istasyon();
    const ilk = await gonder('depo', { malzemeId: h, miktar: '5', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    await istek('operator', 'POST', `/stok/teslimler/${ilk.govde.teslim.id}/teslim-al`, { surum: ilk.govde.teslim.surum, alinan: '5' });
    const yolda = await gonder('operator', { malzemeId: h, miktar: '3', kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    assert.equal(yolda.durum, 200, JSON.stringify(yolda.govde));
    const ikinci = await gonder('operator', { malzemeId: h, miktar: '3', kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    assert.equal(ikinci.durum, 400, 'yoldaki 3 ayrıldı; 2 serbest');
    assert.match(ikinci.govde.mesaj, /2 serbest var \(3 yolda\)/);
    const sepet = istasyonSepetiCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${a.id}`)).govde);
    const satir = sepet.satirlar.find((x) => x.malzemeId === h)!;
    assert.deepEqual([satir.miktar, satir.yolda], ['2.000', '3.000']);
    const yer = yerdekiStokCevabi.parse((await istek('operator', 'GET', `/stok/teslim-kutusu/yerdeki-stok?istasyonId=${a.id}`)).govde);
    assert.equal(yer.satirlar.find((x) => x.malzemeId === h)?.miktar, '2.000', 'gönderim seçicisi serbesti gösterir');
    assert.equal(await bakiye(h, (await istasyonKonumu(a.id))!), '5.000', 'stok alınana kadar yerinde');
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${yolda.govde.teslim.id}/iptal-et`, { surum: yolda.govde.teslim.surum })).durum, 200);
    assert.equal((await gonder('operator', { malzemeId: h, miktar: '5', kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } })).durum, 200, 'iptal ayrılanı bırakır');
  });

  test('kart #1410 kısmi teslim ve geri alma: kalan yeni istekle açık kalır; teslim hareketi geri alınınca teslim iptal, istek yeniden açık', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '10');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const ist = malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: h, miktar: '10', istasyonId: a.id, not: null, kaynakKimligi: randomUUID(),
    })).govde).istek;
    const g = await gonder('depo', { malzemeId: h, miktar: '6', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: ist.id, kartOnayi: true });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '6' })).durum, 200);
    const kalan = (await o().vt.tx((db) => sorgular.istekleriKoktan(db, ist.kaynakKimligi))).filter((x) => x.id !== ist.id);
    assert.equal(kalan.length, 1, 'kalan için tek istek');
    assert.deepEqual([kalan[0]!.miktar, kalan[0]!.durum, kalan[0]!.istasyonId, kalan[0]!.kisiId], ['4.000', 'acik', a.id, kisiler.get('operator')]);

    const hareketId = (await o().vt.tek<{ h: number }>('SELECT hareket_id::int AS h FROM stok_teslim WHERE id = $1', [g.govde.teslim.id]))!.h;
    await o().vt.tx((db) => geriAl(db, kisiler.get('yonetici')!, hareketId, {}));
    const t = (await o().vt.tx((db) => sorgular.teslimBul(db, g.govde.teslim.id)))!;
    assert.deepEqual([t.durum, t.alinan], ['iptal', null]);
    const yeniden = malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${ist.id}`)).govde).istek;
    assert.deepEqual([yeniden.durum, yeniden.karsilanan], ['acik', null]);
    assert.equal((await o().vt.tx((db) => sorgular.istekBul(db, kalan[0]!.id)))!.durum, 'iptal', 'kalan isteği bütün istekle birleşir');
    assert.equal(await bakiye(h, kabul), '10.000');
  });

  test('kart #1410 hazırlık listesi: başka istasyonun isteği ve yolda teslimi olan istek alınmaz; listedeki istek iptal edilmez', async () => {
    const h = await kart('hammadde');
    await malKabul(h, '10');
    const kabul = await kabulKonumu();
    const a = await istasyon();
    const b = await istasyon();
    const ac = async (istasyonId: number) => malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: h, miktar: '2', istasyonId, not: null, kaynakKimligi: randomUUID(),
    })).govde).istek;
    const liste = (g: Record<string, unknown>) => istek<ToplamaAyrintiCevabi & Hata>('depo', 'POST', '/stok/toplamalar', { ad: 'Deneme', ...g });
    await istasyonKonumu(b.id);
    const ia = await ac(a.id);
    const ib = await ac(b.id);
    assert.equal((await gonder('depo', { malzemeId: h, miktar: '1', kaynak: { konumId: kabul }, hedef: { istasyonId: b.id } })).durum, 200);
    assert.equal((await liste({ istekIdler: [ia.id, ib.id], hedef: { istasyonId: a.id } })).durum, 400, 'b isteği a listesine girmez');
    assert.equal((await gonder('depo', { malzemeId: h, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, istekId: ia.id })).durum, 200);
    assert.equal((await liste({ istekIdler: [ia.id], hedef: { istasyonId: a.id } })).durum, 409, 'yolda teslimi olan istek');
    const t = await liste({ istekIdler: [ib.id], hedef: { istasyonId: b.id } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const x = malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${ib.id}`)).govde).istek;
    assert.equal((await istek('depo', 'POST', `/stok/malzeme-istekleri/${ib.id}/iptal-et`, { surum: x.surum })).durum, 409);
  });

  test('emir açılışında serbest stoktan rezerve; yetmeyen mal kabulde öncelik sırasıyla gelir; emirsiz çıkış ayrılanı aşamaz', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TRZ-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TRZM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adimlar: IsEmriGirdisi[] = [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '2' }],
    }];
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    if (!kisiler.has('mudur')) await kisiEkle('mudur', 'mudur');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const ac = async (adet: number, oncelik: number, stoktanRezerve: boolean) => (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet, oncelik, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: adimlar, stoktanRezerve }))).uretimEmriId;
    const ayrilan = async () => new Map((await o().vt.sorgu<{ e: number; m: string }>(
      'SELECT uretim_emri_id AS e, miktar::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL', [hm])).map((x) => [x.e, Number(x.m)]));
    const partiler = async () => (await o().vt.sorgu<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 ORDER BY parti_id', [hm, kabul])).map((x) => x.p);
    const cikis = async (miktar: string, ek: Record<string, unknown> = {}) =>
      istek<Hata>('mudur', 'POST', '/stok/cikis', { malzemeId: hm, konumId: kabul, miktar, cikisNedeni: 'diger', partiId: (await partiler())[0], ...ek });
    const kabul = await kabulKonumu();

    await malKabul(hm, '6');
    const e1 = await ac(4, 3, true);
    const e2 = await ac(2, 1, true);
    const e3 = await ac(5, 1, false);
    assert.deepEqual(await ayrilan(), new Map([[e1, 6]]), 'açılışta serbest stok ayrılır; yetmeyen bekler, ikinci emre kalmaz, istemeyen emre ayrılmaz');
    const red = await cikis('1');
    assert.equal(red.durum, 400, 'emirsiz çıkış ayrılanı aşamaz');
    assert.match(red.govde.mesaj, /rezerve/);

    await malKabul(hm, '5');
    assert.deepEqual(await ayrilan(), new Map([[e1, 7], [e2, 4]]), 'gelen malzeme önce acil emre, kalanı sonrakine');
    const ayrinti = await istek<{ bekleyenler: { uretimEmriId: number; miktar: string }[] }>('mudur', 'GET', `/stok/malzemeler/${hm}`);
    assert.deepEqual(ayrinti.govde.bekleyenler.map((x) => [x.uretimEmriId, Number(x.miktar)]), [[e1, 1]], 'yalnız isteyen ve ihtiyacı kalan emir bekler');
    assert.ok(!ayrinti.govde.bekleyenler.some((x) => x.uretimEmriId === e3));

    await malKabul(hm, '2');
    assert.deepEqual(await ayrilan(), new Map([[e1, 8], [e2, 4]]));
    assert.match((await cikis('1.5')).govde.mesaj, /ayrılmamış 1 var/, 'ayrılmamış yalnız 1');
    const bir = await cikis('1');
    assert.equal(bir.durum, 200, JSON.stringify(bir.govde));
    const kendi = await cikis('3', { cikisNedeni: 'uretime_sarf', uretimEmriId: e2 });
    assert.equal(kendi.durum, 200, JSON.stringify(kendi.govde));
    assert.deepEqual(await ayrilan(), new Map([[e1, 8], [e2, 1]]), 'emrin kendi sarfı kendi ayrılanından düşer');
  });

  test('emrin rezerve bekleyeni tamamlama ihtiyacıyla aynı yuvarlanır: dört ondalıkta toplanır, üç ondalığa yukarı', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TRY-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TRYM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adimlar: IsEmriGirdisi[] = [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      bilesenler: [{ malzemeNo: hm, miktar: '0.0014' }],
    }];
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    await malKabul(hm, '1');
    const e = (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 1, oncelik: 1, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: adimlar, stoktanRezerve: true }))).uretimEmriId;
    const ayrilan = await o().vt.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [hm, e]);
    assert.deepEqual(ayrilan.map((x) => Number(x.m)), [0.002], '0,0014 tamamlamadaki gibi 0,002 ayrılır (en yakına 0,001 olurdu)');
  });

  test('birleşen partinin ayrılanı üst emre geçer ve deftere yazılır', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TRB-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TRBM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adimlar: IsEmriGirdisi[] = [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '2' }],
    }];
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const ust = (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 4, oncelik: 2, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: adimlar, stoktanRezerve: false }))).uretimEmriId;
    const surum = async (id: number) => (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
    // 4282: emrin bütün adedi iki partiye dağıtılır; parti üst kayda birleşince üst yeniden üretir.
    const bol = await istek<{ altEmirIdleri: number[] } & Hata>('planlama_proje', 'POST', `/adimli-emirler/${ust}/partilere-dagit`, { partiler: [{ adet: 2 }, { adet: 2 }], surum: await surum(ust) });
    assert.equal(bol.durum, 200, JSON.stringify(bol.govde));
    const alt = bol.govde.altEmirIdleri[0]!;
    // Fikstür: alt partiye ayrılmış serbest stok ve bekleme isteği.
    await malKabul(hm, '3');
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 3)', [hm, alt]);
    await o().sahip.sorgu('INSERT INTO stok_emir_rezerve_istegi (uretim_emri_id, kisi_id) VALUES ($1, $2)', [alt, kisiler.get('yonetici')]);

    const b = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${ust}/birlestir`, { kaynakEmirId: alt, surum: await surum(ust), kaynakSurum: await surum(alt) });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const ayrilan = await o().vt.sorgu<{ e: number; m: string }>('SELECT uretim_emri_id AS e, miktar::text AS m FROM stok_rezerve WHERE malzeme_id = $1', [hm]);
    assert.deepEqual(ayrilan.map((x) => [x.e, Number(x.m)]), [[ust, 3]], 'ayrılan üst emre geçer');
    const kayit = await o().vt.sorgu<{ e: number; t: string; n: string }>(
      'SELECT uretim_emri_id AS e, tur AS t, neden AS n FROM stok_rezerve_kaydi WHERE malzeme_id = $1 ORDER BY id', [hm]);
    assert.deepEqual(kayit.map((x) => [x.e, x.t]), [[alt, 'kaldir'], [ust, 'ayir']]);
    assert.match(kayit[0]!.n, /^Parti birleşti: .+ -> .+$/);
    const bekleyen = await o().vt.sorgu<{ e: number }>('SELECT uretim_emri_id AS e FROM stok_emir_rezerve_istegi WHERE uretim_emri_id = ANY($1::int[])', [[ust, alt]]);
    assert.deepEqual(bekleyen.map((x) => x.e), [ust], 'bekleme isteği de üst emre geçer');
  });

  test('talepte seçilen emir mal kabulde öne geçer, açılışta rezerve istemese de', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    // Rezerve sırası sınanır; GKK'lı satın alma kabulünün rezervesi kalite-merkezi/giris-kontrolu.test.ts'tedir.
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = false WHERE no = $1', [hm]);
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TRT-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TRTM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adimlar: IsEmriGirdisi[] = [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '2' }],
    }];
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const ac = async (oncelik: number, stoktanRezerve: boolean) => (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 2, oncelik, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: adimlar, stoktanRezerve }))).uretimEmriId;
    const ayrilan = async () => new Map((await o().vt.sorgu<{ e: number; m: string }>(
      'SELECT uretim_emri_id AS e, miktar::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL', [hm])).map((x) => [x.e, Number(x.m)]));
    const acil = await ac(1, true);
    const talepli = await ac(4, false);

    // Satın almanın tabloları (fikstür): talebe üretim emri bağlı, siparişin satırı bu hammaddenin.
    const sh = o().sahip;
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, uretim_emri_id) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi', $4)",
      [t, 96000 + sira, kisiler.get('yonetici'), talepli]);
    await sh.sorgu("INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)", [katalog, hm]);
    await sh.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme kalem', $3)", [t, kl, katalog]);
    await sh.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
    await sh.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sh.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    const siparisSatirId = (await sh.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet') RETURNING id", [t, tk, kl]))!.id;

    const c = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: hm, miktar: '5', siparisSatirId }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await ayrilan(), new Map([[talepli, 4], [acil, 1]]), 'talepteki emir acil emrin önüne geçer; kalan sıradakine');
    await malKabul(hm, '5');
    assert.deepEqual(await ayrilan(), new Map([[talepli, 4], [acil, 4]]), 'talepsiz kabulde rezerve istemeyen emir sıraya girmez');

    await o().vt.tx((db) => emirIptalEt(db, planlamaci, acil));
    assert.deepEqual(await ayrilan(), new Map([[talepli, 4]]), 'iptal edilen emrin ayrılanı silinir');
    const kayit = await o().vt.sorgu<{ m: string; n: string }>(
      "SELECT miktar::text AS m, neden AS n FROM stok_rezerve_kaydi WHERE uretim_emri_id = $1 AND tur = 'kaldir'", [acil]);
    assert.deepEqual(kayit.map((x) => [Number(x.m), x.n]), [[4, 'Emir iptal edildi']], 'kaldırma defterde nedeniyle durur');
    assert.equal((await o().vt.sorgu('SELECT 1 FROM stok_emir_rezerve_istegi WHERE uretim_emri_id = $1', [acil])).length, 0, 'bekleme isteği de kalkar');
  });
  // Kart #436 (UYUM-BORCU 35): iş merkezine bağlı istasyonun isteği ve hazırlık listesi kişinin kapsamıyla sınırlıdır.
  // 3094 a: Stok transferi izni olan kişi (depocu) bu listelerde kapsamla süzülmez; yalnız toplama izniyle gören süzülür.
  async function kapsamKur() {
    const a = await istasyon();
    const b = await istasyon();
    for (const kim of ['depo_kisitli', 'toplayici_kisitli']) {
      await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [kisiler.get(kim), a.isMerkeziId]);
    }
    const h = await kart('hammadde');
    await malKabul(h, '50');
    const ac = async (istasyonId: number | null, kaynakIstasyonId?: number) => malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', {
      malzemeId: h, miktar: '2', istasyonId, not: null, kaynakKimligi: randomUUID(), ...(kaynakIstasyonId === undefined ? {} : { kaynakIstasyonId }),
    })).govde).istek;
    return { a, b, h, ia: await ac(a.id), ib: await ac(b.id), isiz: await ac(null), istasyondan: await ac(a.id, b.id) };
  }
  const idler = (g: unknown): number[] => (g as { satirlar: { id: number }[] }).satirlar.map((x) => x.id);
  // 4470: Malzeme istekleri menü maddesi kalktı; istek İşler rozetinde (iş kutusu satırı) sayılır.
  const sayac = async (kim: string) => ((await istek<{ 'is-kutusu': number | null }>(kim, 'GET', '/stok/menu-sayaclari')).govde['is-kutusu']) ?? 0;

  test('STK-K1 istek listesi: iş merkezi seçili depocu kapsam dışı istasyonun isteğini de görür ve sayar; yalnız toplama izniyle gören süzülür', async () => {
    const { ia, ib, isiz, istasyondan } = await kapsamKur();
    const depocu = idler((await istek('depo_kisitli', 'GET', '/stok/malzeme-istekleri')).govde);
    assert.ok([ia.id, ib.id, isiz.id].every((x) => depocu.includes(x)), 'depocu kapsam dışı istasyonun isteğini görür (3094 a)');
    assert.ok(!depocu.includes(istasyondan.id), 'istasyondan istenen istek depoya düşmez (soru 96 a)');
    assert.equal((await istek('depo_kisitli', 'GET', `/stok/malzeme-istekleri/${ib.id}`)).durum, 200);
    // 4670: rozet kişinin Bekleyen işler satır sayısıdır; istek satırları kapsamla süzülmez.
    const isler = async (kim: string) => (await istek<{ satirlar: { tur: string }[] }>(kim, 'GET', '/stok/isler')).govde.satirlar;
    assert.equal(await sayac('depo_kisitli'), (await isler('depo_kisitli')).length, 'rozet Bekleyen işlerle aynı');
    assert.equal((await isler('depo_kisitli')).filter((x) => x.tur === 'istek').length, (await isler('depo')).filter((x) => x.tur === 'istek').length, 'istek satırları süzülmez');
    const bekleyen = async (kim: string) => (await istek<{ teslimBekleyenIstek: number | null }>(kim, 'GET', '/stok/is-kutusu')).govde.teslimBekleyenIstek;
    assert.equal(await bekleyen('depo_kisitli'), await bekleyen('depo'), 'iş kutusu kapsam dışı istasyonun teslim bekleyen isteğini de sayar');
    const toplayici = idler((await istek('toplayici_kisitli', 'GET', '/stok/malzeme-istekleri')).govde);
    assert.ok(toplayici.includes(ia.id) && toplayici.includes(isiz.id), 'kapsam içi ve istasyonsuz istek görünür');
    assert.ok(!toplayici.includes(ib.id), 'Stok transferi izni olmayan kişide kapsam dışı istek listede yok');
    const red = await istek<Hata>('toplayici_kisitli', 'GET', `/stok/malzeme-istekleri/${ib.id}`);
    assert.equal(red.durum, 403, JSON.stringify(red.govde));
    assert.equal((await istek('toplayici_kisitli', 'GET', `/stok/malzeme-istekleri/${isiz.id}`)).durum, 200);
  });

  test('STK-K2 hazırla, teslim et ve iptal et: iş merkezi seçili depocu kapsam dışı istasyonun isteğini işler; Stok transferi izni olmayan işleyemez', async () => {
    const { ib } = await kapsamKur();
    const gec = (kim: string, id: number, eylem: string, surum: number, g: Record<string, unknown> = {}) =>
      istek<MalzemeIstegiCevabi & Hata>(kim, 'POST', `/stok/malzeme-istekleri/${id}/${eylem}`, { surum, ...g });
    for (const [eylem, g] of [['hazirla', {}], ['teslim-et', { karsilanan: '2' }], ['iptal-et', {}]] as const) {
      const red = await gec('toplayici_kisitli', ib.id, eylem, ib.surum, g);
      assert.equal(red.durum, 403, `${eylem}: ${JSON.stringify(red.govde)}`);
    }
    assert.equal(malzemeIstegiCevabi.parse((await istek('depo', 'GET', `/stok/malzeme-istekleri/${ib.id}`)).govde).istek.durum, 'acik', 'reddedilen komut yazmadı');
    const hazir = await gec('depo_kisitli', ib.id, 'hazirla', ib.surum);
    assert.equal(hazir.durum, 200, JSON.stringify(hazir.govde));
    assert.equal((await gec('depo_kisitli', ib.id, 'iptal-et', hazir.govde.istek.surum)).govde.istek.durum, 'iptal', 'depocu kapsam dışı isteği iptal eder');
    const { ib: teslimEdilecek } = await kapsamKur();
    const teslim = await gec('depo_kisitli', teslimEdilecek.id, 'teslim-et', teslimEdilecek.surum, { karsilanan: '2' });
    assert.equal(teslim.durum, 200, JSON.stringify(teslim.govde));
    assert.equal(teslim.govde.istek.durum, 'teslim', 'depocu kapsam dışı isteği teslim eder');
  });

  test('STK-K3 hazırlık listesi: depocu kapsam dışı istasyona liste açar, görür ve kapatır; yalnız toplama izniyle gören kapsam dışını göremez, toplayamaz, kapatamaz', async () => {
    const { a, b, h, ia, ib } = await kapsamKur();
    const liste = (kim: string, g: Record<string, unknown>) => istek<ToplamaAyrintiCevabi & Hata>(kim, 'POST', '/stok/toplamalar', { ad: 'Kapsam hazırlığı', ...g });
    const tb = await liste('depo_kisitli', { istekIdler: [ib.id], hedef: { istasyonId: b.id } });
    assert.equal(tb.durum, 200, `depocu kapsam dışı isteği listeye alır: ${JSON.stringify(tb.govde)}`);
    assert.equal((await liste('toplayici_kisitli', { kalemler: [{ malzemeId: h, miktar: '1' }], hedef: { istasyonId: b.id } })).durum, 403, 'kapsam dışı teslim yeri');
    const ta = await liste('depo_kisitli', { istekIdler: [ia.id], hedef: { istasyonId: a.id } });
    assert.equal(ta.durum, 200, JSON.stringify(ta.govde));
    const ts = await liste('toplayici_kisitli', { kalemler: [{ malzemeId: h, miktar: '1' }] });
    assert.equal(ts.durum, 200, JSON.stringify(ts.govde));
    const toplayici = idler((await istek('toplayici_kisitli', 'GET', '/stok/toplamalar')).govde);
    assert.ok(toplayici.includes(ta.govde.toplama.id) && toplayici.includes(ts.govde.toplama.id), 'kapsam içi ve teslim yeri istasyon olmayan liste görünür');
    assert.ok(!toplayici.includes(tb.govde.toplama.id), 'kapsam dışı liste yok');
    const depocu = idler((await istek('depo_kisitli', 'GET', '/stok/toplamalar')).govde);
    assert.ok([ta, tb, ts].every((t) => depocu.includes(t.govde.toplama.id)), 'depocu hepsini görür');
    assert.equal((await istek('toplayici_kisitli', 'GET', `/stok/toplamalar/${tb.govde.toplama.id}`)).durum, 403);
    assert.equal((await istek('depo_kisitli', 'GET', `/stok/toplamalar/${tb.govde.toplama.id}`)).durum, 200);
    const adimB = toplamaAyrintiCevabi.parse(tb.govde).adimlar[0]!;
    const topla = (kim: string, t: ToplamaAyrintiCevabi, adimId: number) =>
      istek<Hata>(kim, 'POST', `/stok/toplamalar/${t.toplama.id}/adimlar/${adimId}/topla`, { surum: t.toplama.surum });
    assert.equal((await topla('toplayici_kisitli', tb.govde, adimB.id)).durum, 403, 'kapsam dışı adım toplanmaz');
    assert.equal((await istek('toplayici_kisitli', 'POST', `/stok/toplamalar/${tb.govde.toplama.id}/kapat`, { surum: tb.govde.toplama.surum, durum: 'iptal' })).durum, 403, 'kapsam dışı liste kapatılamaz');
    assert.equal((await topla('toplayici_kisitli', ta.govde, toplamaAyrintiCevabi.parse(ta.govde).adimlar[0]!.id)).durum, 200, 'kapsam içi adım toplanır');
    assert.equal((await istek('depo_kisitli', 'POST', `/stok/toplamalar/${tb.govde.toplama.id}/kapat`, { surum: tb.govde.toplama.surum, durum: 'iptal' })).durum, 200, 'depocu kapsam dışı listeyi kapatır');
  });
  test('numune teslimi (karar 115 a, 125 a): adımın bir adetlik parçası istasyondan "Kalite numune" kutusuna bırakılır; yeniden gönderim çift kayıt açmaz', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TN-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TNM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adim = (sira: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: [adim(1, [{ malzemeNo: hm, miktar: '2.5' }]), adim(2, [])],
    }));
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`numune-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await malKabul(hm, '100');
    const g = await gonder('depo', { malzemeId: hm, miktar: '10', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id } });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '10' })).durum, 200);
    const ka = (await istasyonKonumu(a.id))!;
    const operator = kisiler.get('operator')!;
    const saglam = (isEmriId: number, fark: string) => o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId: a.id, kisiId: operator, fark }));
    const numune = (isEmriId: number, kaynakKimligi: string) => o().vt.tx((db) => numuneTeslimi(db, { uretimEmriId: e, isEmriId, istasyonId: a.id, kisiId: operator, adet: 1, kaynakKimligi }));
    const teslimSayisi = async () => Number((await o().vt.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_teslim WHERE uretim_emri_id = $1', [e]))!.n);
    await saglam(op10!, '1');
    assert.equal(await bakiye(hm, ka, s10), '2.500');

    // Kutu yoksa numune yine gider; stok yazılmaz, neden döner (karar 110 b gibi engel değildir).
    const kutusuz = await numune(op10!, randomUUID());
    assert.ok('atlandi' in kutusuz && kutusuz.atlandi.includes('Kalite numune'), JSON.stringify(kutusuz));
    assert.equal(await teslimSayisi(), 0);

    const kutu = (await o().vt.tx((db) => konumAc(db, { tur: 'ara_alan', kod: `KN-${sira}`, ad: 'Kalite numune' }))).konum.id;
    const kimlik = randomUUID();
    const ilk = await numune(op10!, kimlik);
    assert.ok('teslim' in ilk, JSON.stringify(ilk));
    const t = (await o().vt.tek<{ durum: string; malzemeId: number; statuId: number | null; miktar: string; uretimEmriId: number | null; gonderenKisiId: number }>(
      `SELECT durum, malzeme_id AS "malzemeId", statu_id AS "statuId", miktar::text, uretim_emri_id AS "uretimEmriId", gonderen_kisi_id AS "gonderenKisiId" FROM stok_teslim WHERE id = $1`, [ilk.teslim.id]))!;
    assert.deepEqual([t.durum, t.malzemeId, t.statuId, t.miktar, t.uretimEmriId, t.gonderenKisiId], ['teslim', hm, s10, '2.500', e, operator], 'ara alan kutusuna bırakılan numune hemen kapanır');
    assert.deepEqual([await bakiye(hm, ka, s10), await bakiye(hm, kutu, s10)], [null, '2.500'], 'parça statüsüyle kutuya geçer');
    // Bağlantı kopup yeniden gönderilen numune ikinci teslim açmaz (karar 95 a).
    assert.deepEqual(await numune(op10!, kimlik), ilk);
    assert.equal(await teslimSayisi(), 1);
    // İstasyonda parça kalmadıysa eksiye düşülmez; neden döner.
    const parcasiz = await numune(op10!, randomUUID());
    assert.ok('atlandi' in parcasiz, JSON.stringify(parcasiz));
    assert.deepEqual([await teslimSayisi(), await bakiye(hm, kutu, s10)], [1, '2.500']);
    // Yolda olan kısım alınamaz: istasyonda 2,5 var ama 1,5'i yolda; numunelik serbest parça yok.
    await saglam(op10!, '1');
    // 4494 D1: emre ayrılmış parçanın emirsiz gönderimi açık işaretle (yoksa emri rezervden alır ve emrin teslim sayısına girer).
    const yolda = await gonder('depo', { malzemeId: hm, miktar: '1.5', statuId: s10, kaynak: { istasyonId: a.id }, hedef: { konumId: await kabulKonumu() }, emirsiz: true });
    assert.equal(yolda.durum, 200, JSON.stringify(yolda.govde));
    assert.ok('atlandi' in await numune(op10!, randomUUID()));
    assert.deepEqual([await teslimSayisi(), await bakiye(hm, ka, s10)], [1, '2.500'], 'numune teslimi açılmadı');

    // Son adımın numunesi emrin ürünüdür (bir adet, statüsüz).
    await saglam(op10!, '1');
    await saglam(op20!, '1');
    const son = await numune(op20!, randomUUID());
    assert.ok('teslim' in son, JSON.stringify(son));
    assert.deepEqual([await bakiye(ym, ka), await bakiye(ym, kutu)], [null, '1.000']);

    // Aynı adlı iki kutu varsa hangisine gideceği belli değildir: teslim yazılmaz.
    await o().vt.tx((db) => konumAc(db, { tur: 'ara_alan', kod: `KN2-${sira}`, ad: 'KALİTE NUMUNE' }));
    await saglam(op10!, '1');
    const iki = await numune(op10!, randomUUID());
    assert.ok('atlandi' in iki && iki.atlandi.includes('birden çok'), JSON.stringify(iki));
    adimStatusuCozucusuKaydet(async () => null);
  });

  test('numune teslimi: rotasız emirde (iş emri yok) numune emrin ürünüdür, statüsüz', async () => {
    const ym = await kart('yarimamul');
    const a = await istasyon();
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 5, $3, $4, $5, $6) RETURNING id',
      [`P-N${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    const operator = kisiler.get('operator')!;
    await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: null, istasyonId: a.id, kisiId: operator, fark: '2' }));
    const ka = (await istasyonKonumu(a.id))!;
    const kutu = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE ad = 'Kalite numune'"))!.id;
    await o().vt.sorgu("UPDATE stok_konum SET aktif = false WHERE ad = 'KALİTE NUMUNE'");
    const n = await o().vt.tx((db) => numuneTeslimi(db, { uretimEmriId: e, isEmriId: null, istasyonId: a.id, kisiId: operator, adet: 1, kaynakKimligi: randomUUID() }));
    assert.ok('teslim' in n, JSON.stringify(n));
    assert.deepEqual([await bakiye(ym, ka), await bakiye(ym, kutu)], ['1.000', '1.000']);
  });
  test('564 1 b, 6 a: kalite istasyonuna gönderilen numune yolda kalır ve kalite Teslim al ile alır; lot reddi istasyondaki serbest parçayı redde geçirir, kabul değiştirmez', async () => {
    const ym = await kart('yarimamul');
    const [a, k] = [await istasyon(), await istasyon()];
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 5, $3, $4, $5, $6) RETURNING id',
      [`P-K${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    const operator = kisiler.get('operator')!;
    await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: null, istasyonId: a.id, kisiId: operator, fark: '4' }));
    const ka = (await istasyonKonumu(a.id))!;
    const numune = (hedefIstasyonId: number) => o().vt.tx((db) => numuneTeslimi(db, { uretimEmriId: e, isEmriId: null, istasyonId: a.id, kisiId: operator, adet: 1, kaynakKimligi: randomUUID(), hedefIstasyonId }));
    const kendi = await numune(a.id);
    assert.ok('atlandi' in kendi && kendi.atlandi.includes('kendi istasyonuna'), JSON.stringify(kendi));
    const n = await numune(k.id);
    assert.ok('teslim' in n, JSON.stringify(n));
    const kk = (await istasyonKonumu(k.id))!;
    const t = (await o().vt.tek<{ durum: string; hedef: number; surum: number }>('SELECT durum, hedef_konum_id AS hedef, surum FROM stok_teslim WHERE id = $1', [n.teslim.id]))!;
    assert.deepEqual([t.durum, t.hedef], ['yolda', kk], 'kalite istasyonuna giden numune Teslim al bekler');
    assert.equal((await istek('kalite', 'POST', `/stok/teslimler/${n.teslim.id}/teslim-al`, { surum: t.surum, alinan: '1' })).durum, 200);
    assert.deepEqual([await bakiye(ym, ka), await bakiye(ym, kk)], ['3.000', '1.000']);

    // Lot: kalan üç parça kalite istasyonuna gider; ret iki adedi redde geçirir, kabul dokunmaz.
    const g = await gonder('operator', { malzemeId: ym, miktar: '3', kaynak: { istasyonId: a.id }, hedef: { istasyonId: k.id } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await istek('kalite', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '3' })).durum, 200);
    const lot = (karar: 'kabul' | 'ret', adet: string) => o().vt.tx((db) => istasyonLotKarari(db, { uretimEmriId: e, isEmriId: null, istasyonId: k.id, kisiId: operator, karar, adet, lotNo: 'LOT-DENEME' }));
    const kalite = async (d: string) => (await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = $3', [ym, kk, d]))?.m ?? null;
    assert.equal(await lot('kabul', '4'), '0');
    assert.deepEqual([await kalite('serbest'), await kalite('red')], ['4.000', null]);
    assert.equal(await lot('ret', '2'), '2');
    assert.deepEqual([await kalite('serbest'), await kalite('red')], ['2.000', '2.000']);
    assert.equal(await lot('ret', '5'), '2', 'serbest kalandan fazlası geçmez');
    assert.deepEqual([await kalite('serbest'), await kalite('red')], [null, '4.000']);
  });
  test('2131-3 a numune kararı: onayda parça geldiği istasyona döner (yolda teslim), retde bulunduğu yerde redde geçer; yoldaki teslimde onay iptal eder, ret alıp redder; tekrar ikinci kayıt açmaz', async () => {
    const ym = await kart('yarimamul');
    const [a, k] = [await istasyon(), await istasyon()];
    const e = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, malzeme_no, kaynak_rota_revizyonu_id) VALUES ($1, $2, 5, $3, $4, $5, $6) RETURNING id',
      [`P-NK${sira}`, 'Deneme', a.id, kisiler.get('yonetici'), ym, await revizyon(ym)]))!.id;
    const operator = kisiler.get('operator')!;
    const kaliteci = kisiler.get('kalite')!;
    await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: null, istasyonId: a.id, kisiId: operator, fark: '4' }));
    const ka = (await istasyonKonumu(a.id))!;
    let kk = 0;
    const gonderilen = async (alinsin: boolean): Promise<string> => {
      const kimlik = randomUUID();
      const n = await o().vt.tx((db) => numuneTeslimi(db, { uretimEmriId: e, isEmriId: null, istasyonId: a.id, kisiId: operator, adet: 1, kaynakKimligi: kimlik, hedefIstasyonId: k.id }));
      assert.ok('teslim' in n, JSON.stringify(n));
      if (alinsin) {
        const surum = (await o().vt.tek<{ surum: number }>('SELECT surum FROM stok_teslim WHERE id = $1', [n.teslim.id]))!.surum;
        assert.equal((await istek('kalite', 'POST', `/stok/teslimler/${n.teslim.id}/teslim-al`, { surum, alinan: '1' })).durum, 200);
      }
      kk = (await istasyonKonumu(k.id))!;
      return kimlik;
    };
    const karar = (kaynakKimligi: string, k: 'onay' | 'ret' | 'sapma') => o().vt.tx((db) => numuneKarariYansit(db, { kaynakKimligi, karar: k, kisiId: kaliteci }));
    const kalite = async (konum: number, d: string) => (await o().vt.tek<{ m: string | null }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = $3', [ym, konum, d]))?.m ?? null;
    const teslim = async (id: number) => (await o().vt.tek<{ durum: string; kaynak: number; hedef: number; miktar: string; kalite: string; surum: number; aciklama: string | null }>(
      'SELECT durum, kaynak_konum_id AS kaynak, hedef_konum_id AS hedef, miktar::text, kalite_durumu AS kalite, surum, aciklama FROM stok_teslim WHERE id = $1', [id]))!;

    assert.ok('atlandi' in await karar(randomUUID(), 'onay'), 'teslimi olmayan numune stoğa yazılmaz');

    // Onay: kalitedeki parça geldiği istasyona yolda teslimle döner; hat Teslim al ile alır. Tekrar aynı teslimi döner.
    const onay = await gonderilen(true);
    const d = await karar(onay, 'onay');
    assert.ok('donus' in d, JSON.stringify(d));
    const dt = await teslim(d.donus.id);
    assert.deepEqual([dt.durum, dt.kaynak, dt.hedef, dt.miktar, dt.kalite], ['yolda', kk, ka, '1.000', 'serbest']);
    assert.deepEqual(await karar(onay, 'onay'), d, 'ikinci yansıma ikinci dönüş açmaz');
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${d.donus.id}/teslim-al`, { surum: dt.surum, alinan: '1' })).durum, 200);
    assert.deepEqual([await bakiye(ym, ka), await bakiye(ym, kk)], ['4.000', null]);

    // Sapma onay gibi döner.
    const sapma = await gonderilen(true);
    const ds = await karar(sapma, 'sapma');
    assert.ok('donus' in ds && (await teslim(ds.donus.id)).aciklama?.includes('sapma'), JSON.stringify(ds));
    const st = await teslim((ds as { donus: { id: number } }).donus.id);
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${(ds as { donus: { id: number } }).donus.id}/teslim-al`, { surum: st.surum, alinan: '1' })).durum, 200);

    // Ret: parça kalitede kalır, red kalitesine geçer; tekrar ikinci ret yazmaz.
    const ret = await gonderilen(true);
    assert.deepEqual(await karar(ret, 'ret'), { red: '1' });
    assert.deepEqual([await kalite(kk, 'serbest'), await kalite(kk, 'red')], [null, '1.000']);
    assert.deepEqual(await karar(ret, 'ret'), { red: '0' }, 'ikinci ret yazılmaz');
    assert.equal(await kalite(kk, 'red'), '1.000');

    // Yolda onay: teslim iptal olur, parça istasyonda kalır; sonra gelen karar stoğa yazılmaz.
    const yoldaOnay = await gonderilen(false);
    const iptal = await karar(yoldaOnay, 'onay');
    assert.ok('iptal' in iptal, JSON.stringify(iptal));
    const it = await teslim(iptal.iptal.id);
    assert.equal(it.durum, 'iptal');
    assert.match(it.aciklama ?? '', /^Numune onaylandı/);
    assert.equal(await bakiye(ym, ka), '3.000');
    assert.ok('atlandi' in await karar(yoldaOnay, 'ret'), 'kapanmış teslim stoğa yazılmaz');

    // Yolda ret: kalite parçayı alır, red kalitesine geçirir.
    const yoldaRet = await gonderilen(false);
    assert.deepEqual(await karar(yoldaRet, 'ret'), { red: '1' });
    assert.deepEqual([await bakiye(ym, ka), await kalite(kk, 'red'), await kalite(kk, 'serbest')], ['2.000', '2.000', null]);

    // Kalitedeki parça başka yere gittiyse dönüş yazılmaz, neden döner.
    const gitti = await gonderilen(true);
    const g = await gonder('kalite', { malzemeId: ym, miktar: '1', kaynak: { istasyonId: k.id }, hedef: { istasyonId: a.id } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.ok('atlandi' in await karar(gitti, 'onay'), 'yoldaki parça ikinci kez gönderilmez');
  });
  // Kart #95, soru 96: istasyon yetkilisi ve isteyen ayrı kapsamlarda iki operatördür.
  const istasyonluOperator = async (ad: string, isMerkeziId: number): Promise<void> => {
    await kisiEkle(ad, 'operator');
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get(ad), isMerkeziId]);
  };
  const istasyonaKoy = async (malzemeId: number, istasyonId: number, miktar: string): Promise<void> => {
    await malKabul(malzemeId, miktar);
    const g = await gonder('depo', { malzemeId, miktar, kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await istek('kalite', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: miktar })).durum, 200);
  };

  test('soru 96 a: istasyondan istek o istasyonun yetkilisine düşer; kabul teslimi istekle gönderir, alınınca kapanır; red nedenle iptal eder', async () => {
    const h = await kart('hammadde');
    const [a, b] = [await istasyon(), await istasyon()];
    await istasyonluOperator('op_a', a.isMerkeziId);
    await istasyonluOperator('op_b', b.isMerkeziId);
    await istasyonaKoy(h, a.id, '6');
    // Nerede var: istek isteyebilen herkes istasyonlardaki serbest miktarı görür (kapsam dışı da); stok.istek olmayan göremez.
    const yer = await istek<MalzemeYerleriCevabi>('op_b', 'GET', `/stok/teslim-kutusu/malzeme-yerleri?malzemeId=${h}`);
    assert.equal(yer.durum, 200, JSON.stringify(yer.govde));
    assert.deepEqual(malzemeYerleriCevabi.parse(yer.govde).istasyonlar.map((x) => [x.istasyonId, x.miktar]), [[a.id, '6']]);
    assert.equal((await istek('sevkiyat', 'GET', `/stok/teslim-kutusu/malzeme-yerleri?malzemeId=${h}`)).durum, 403);
    const ac = (g: Record<string, unknown>) => istek<MalzemeIstegiCevabi & Hata>('op_b', 'POST', '/stok/malzeme-istekleri/ac',
      { malzemeId: h, miktar: '4', istasyonId: b.id, kaynakIstasyonId: a.id, not: null, kaynakKimligi: randomUUID(), ...g });
    assert.equal((await ac({ istasyonId: null })).durum, 400, 'istasyondan istek istasyona teslim edilir');
    assert.equal((await ac({ istasyonId: a.id })).durum, 403, 'teslim yeri yine isteyenin kapsamında olmalı');
    const acilan = await ac({});
    assert.equal(acilan.durum, 200, JSON.stringify(acilan.govde));
    const i = malzemeIstegiCevabi.parse(acilan.govde).istek;
    assert.deepEqual([i.durum, i.kaynakIstasyonId], ['acik', a.id]);
    assert.match(i.kaynakIstasyonAd ?? '', /^Deneme istasyon/);
    // Depoya düşmez: depo listesinde yok, depo geçişleri reddedilir.
    const depoListesi = await istek<{ satirlar: { id: number }[] }>('depo', 'GET', '/stok/malzeme-istekleri?sayfa=1');
    assert.ok(!depoListesi.govde.satirlar.some((x) => x.id === i.id));
    assert.equal((await istek('depo', 'POST', `/stok/malzeme-istekleri/${i.id}/hazirla`, { surum: i.surum })).durum, 409);
    // Benden istenenler yalnız kaynak istasyonun kapsamındakine.
    assert.ok((await kutu('op_a')).bendenIstenenler?.some((x) => x.id === i.id));
    assert.ok(!(await kutu('op_b')).bendenIstenenler?.some((x) => x.id === i.id));
    const kabul = (kim: string, g: Record<string, unknown>) => istek<MalzemeIstegiCevabi & Hata>(kim, 'POST', `/stok/malzeme-istekleri/${i.id}/kabul-et`,
      { surum: i.surum, miktar: '4', kaynakKimligi: randomUUID(), ...g });
    assert.equal((await kabul('op_b', {})).durum, 403, 'isteyen kaynak istasyonun kapsamında değil');
    assert.equal((await kabul('operator_kisitli', {})).durum, 403, 'kapsam dışı kişi');
    assert.equal((await kabul('op_a', { surum: i.surum + 5 })).durum, 409, 'eski sürüm');
    assert.equal((await kabul('op_a', { miktar: '7' })).durum, 400, 'istasyondaki serbestten fazlası');
    const k = await kabul('op_a', {});
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.equal(k.govde.istek.durum, 'hazirlaniyor');
    const yolda = k.govde.istek.yoldaTeslim!;
    assert.ok(yolda, 'teslim yolda');
    const t = (await kutu('op_b')).gelenler.find((x) => x.id === yolda.id)!;
    assert.equal(t.istekId, i.id);
    assert.equal((await istek('op_a', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: '4' })).durum, 403, 'gönderen kendi teslimini almaz');
    const al = await istek<TeslimCevabi>('op_b', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: '4' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    const son = (await kutu('op_b')).isteklerim.find((x) => x.id === i.id);
    assert.deepEqual([son?.durum, son?.karsilanan], ['teslim', '4.000']);
    assert.deepEqual([await bakiye(h, (await istasyonKonumu(a.id))!), await bakiye(h, (await istasyonKonumu(b.id))!)], ['2.000', '4.000']);

    const ikinci = (await ac({ miktar: '1' })).govde.istek;
    const red = (kim: string, g: Record<string, unknown>) => istek<MalzemeIstegiCevabi & Hata>(kim, 'POST', `/stok/malzeme-istekleri/${ikinci.id}/reddet`, { surum: ikinci.surum, neden: 'Bu iş için ayrıldı', ...g });
    assert.equal((await red('op_b', {})).durum, 403);
    const r = await red('op_a', {});
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual([r.govde.istek.durum, r.govde.istek.redNedeni], ['iptal', 'Bu iş için ayrıldı']);
    assert.equal((await red('op_a', { surum: r.govde.istek.surum })).durum, 409, 'kapanan istek değişmez');
  });

  test('soru 96 b: malzeme ve yer okutularak başka istasyondan alınır (işaretli, bildirimli); itiraz süre içinde bir kez, iade teslimi açar', async () => {
    const h = await kart('hammadde');
    const [a, b] = [await istasyon(), await istasyon()];
    await istasyonluOperator('op_ka', a.isMerkeziId);
    await istasyonluOperator('op_kb', b.isMerkeziId);
    await o().sahip.sorgu("INSERT INTO istasyon_kisi (istasyon_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2026-01-01', 100)", [a.id, kisiler.get('op_ka')]);
    await istasyonaKoy(h, a.id, '5');
    const aKonum = (await istasyonKonumu(a.id))!;
    const yerKodu = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [aKonum]))!.kod;
    const on = await istek<OkutarakAlCevabi>('op_kb', 'GET', `/stok/teslim-kutusu/okutarak-al?kod=${h}&yerKodu=${encodeURIComponent(yerKodu)}`);
    assert.equal(on.durum, 200, JSON.stringify(on.govde));
    const satir = okutarakAlCevabi.parse(on.govde).satirlar[0]!;
    assert.deepEqual([okutarakAlCevabi.parse(on.govde).yer.istasyonId, satir.miktar], [a.id, '5.000']);
    assert.equal((await istek('op_kb', 'GET', `/stok/teslim-kutusu/okutarak-al?kod=${h}&yerKodu=KABUL`)).durum, 400, 'yer istasyon olmalı');
    assert.equal((await istek('sevkiyat', 'GET', `/stok/teslim-kutusu/okutarak-al?kod=${h}&yerKodu=${yerKodu}`)).durum, 403);
    const al = (kim: string, g: Record<string, unknown>) => istek<TeslimCevabi & Hata>(kim, 'POST', '/stok/teslim-kutusu/okutarak-al',
      { kod: String(h), yerKodu, istasyonId: b.id, partiId: satir.partiId, statuId: null, miktar: '3', kaynakKimligi: randomUUID(), ...g });
    assert.equal((await al('op_kb', { istasyonId: a.id })).durum, 403, 'hedef alan kişinin kapsamında olmalı');
    assert.equal((await al('op_kb', { miktar: '9' })).durum, 400, 'serbestten fazlası');
    assert.equal((await al('sevkiyat', {})).durum, 403);
    const c = await al('op_kb', {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const t = teslimCevabi.parse(c.govde).teslim;
    assert.deepEqual([t.durum, t.okutarak, t.aciklama, t.itiraz], ['teslim', true, 'Okutarak alındı, kaynak onayı yok', null]);
    assert.ok(t.itirazSonu && Date.parse(t.itirazSonu) > Date.now(), 'itiraz süresi açık');
    assert.deepEqual([await bakiye(h, aKonum), await bakiye(h, (await istasyonKonumu(b.id))!)], ['2.000', '3.000']);
    const bildirim = await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'stok.okutarak-alindi' AND kisi_id = $1", [kisiler.get('op_ka')]);
    assert.equal(bildirim?.n, 1, 'kaynak istasyona atanmış kişiye bildirim');
    assert.ok((await kutu('op_ka')).okutarakAlinanlar?.some((x) => x.id === t.id), 'kaynak taraf itiraz edilebilecekleri görür');

    const itiraz = (kim: string, g: Record<string, unknown>) => istek<TeslimCevabi & Hata>(kim, 'POST', `/stok/teslimler/${t.id}/itiraz`, { surum: t.surum, neden: 'Sorulmadan alındı', ...g });
    assert.equal((await itiraz('op_kb', {})).durum, 403, 'alan kişi kaynak istasyonun kapsamında değil');
    assert.equal((await itiraz('operator_kisitli', {})).durum, 403);
    const it = await itiraz('op_ka', {});
    assert.equal(it.durum, 200, JSON.stringify(it.govde));
    const itz = teslimCevabi.parse(it.govde).teslim.itiraz!;
    assert.equal(itz.neden, 'Sorulmadan alındı');
    assert.ok(itz.iadeTeslimId, 'iade teslimi açıldı');
    const iade = (await kutu('op_ka')).gelenler.find((x) => x.id === itz.iadeTeslimId)!;
    assert.deepEqual([iade.durum, iade.miktar, iade.kaynak.istasyonId, iade.hedef.istasyonId], ['yolda', '3.000', b.id, a.id]);
    assert.equal(await bakiye(h, aKonum), '2.000', 'itiraz geri almaz');
    assert.equal((await itiraz('op_ka', { surum: it.govde.teslim.surum })).durum, 409, 'ikinci itiraz');

    const ikinci = teslimCevabi.parse((await al('op_kb', { miktar: '1' })).govde).teslim;
    await o().sahip.sorgu("UPDATE stok_teslim SET itiraz_sonu = now() - interval '1 minute' WHERE id = $1", [ikinci.id]);
    assert.equal((await istek('op_ka', 'POST', `/stok/teslimler/${ikinci.id}/itiraz`, { surum: ikinci.surum, neden: 'Geç' })).durum, 409, 'süre bitti');
    assert.ok(!(await kutu('op_ka')).okutarakAlinanlar?.some((x) => x.id === ikinci.id));
    const okutmasiz = await gonder('op_ka', { malzemeId: h, miktar: '1', kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id } });
    assert.equal((await istek('op_ka', 'POST', `/stok/teslimler/${okutmasiz.govde.teslim.id}/itiraz`, { surum: okutmasiz.govde.teslim.surum, neden: 'x' })).durum, 409, 'okutarak alınmayan teslime itiraz yok');
  });
  test('kart #123 refakat partisi: lot okutularak emre ayrılır (116 b), aynı lot aynı kart, başka lot yeni kart; teslim kartla, alan kartı okutup alır (118 a); teslimli kart iptal edilmez', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde', 'kg')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TR-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TRM-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const isEmirleri: IsEmriGirdisi[] = [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '2' }],
    }];
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri }));
    await malKabul(hm, '30');
    await malKabul(hm, '20');
    const [l1, l2] = await o().vt.sorgu<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id', [hm]);
    const ac = (kim: string, lotKodu: string, emir = e) => istek<RefakatPartisiCevabi & Hata>(kim, 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: emir, lotKodu });

    // İzinli ve reddedilen: kart etiketi (MLZ) lot yerine geçmez; stok.transfer olmayan açamaz; bilinmeyen lot ve emir reddedilir.
    const kartEtiketi = await ac('depo', `MLZ:${hm}`);
    assert.deepEqual([kartEtiketi.durum, kartEtiketi.govde.alan], [400, 'lotKodu']);
    assert.equal((await ac('operator', `LOT:${l1!.lot_no}`)).durum, 403);
    assert.equal((await ac('depo', 'LOT:YOK-000000')).durum, 400);
    assert.equal((await ac('depo', `LOT:${l1!.lot_no}`, 999999)).govde.alan, 'uretimEmriId');
    const p1 = await ac('depo', `LOT:${l1!.lot_no}`);
    assert.equal(p1.durum, 200, JSON.stringify(p1.govde));
    const r1 = refakatPartisiCevabi.parse(p1.govde).refakat;
    assert.deepEqual([r1.qr, r1.sira, r1.partiId, r1.lotNo, r1.uretimEmriId, r1.verilen, r1.durum], [`RP:${r1.id}`, 1, l1!.id, l1!.lot_no, e, '0', 'acik']);
    assert.match(r1.etiket, /-P1$/);
    // 3337-3 a: miktarsız (lot okutularak) açılan kart emrin karta yazılmamış kalanını taşır (10 adet).
    assert.equal(r1.adet, 10);
    assert.equal((await ac('depo', ` lot:${l1!.lot_no} `)).govde.refakat.id, r1.id, 'aynı emir ve lot: aynı kart');
    const r2 = (await ac('depo', `LOT:${l2!.lot_no}`)).govde.refakat;
    assert.deepEqual([r2.sira, r2.partiId], [2, l2!.id], 'başka lot: yeni kart');
    const liste = refakatPartileriCevabi.parse((await istek('depo', 'GET', `/stok/uretim-emirleri/${e}/refakat-partileri`)).govde);
    assert.deepEqual(liste.partiler.map((x) => x.id), [r1.id, r2.id]);
    const kartC = await istek<RefakatPartisiKartiCevabi>('depo', 'GET', `/stok/refakat-partileri/${r1.id}/kart`);
    assert.equal(kartC.durum, 200, JSON.stringify(kartC.govde));
    assert.deepEqual([refakatPartisiKartiCevabi.parse(kartC.govde).kart.qr, kartC.govde.kart.emirId], [`RP:${r1.id}`, e]);

    // Veren kartı okutur: lotun alabileceği yerleri gelir; Okut sayfası lotu kartın partisiyle çözer.
    const okut = async (kim: string): Promise<Extract<OkutCozCevabi, { tur: 'malzeme' }>> => {
      const y = await istek(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(`RP:${r1.id}`)}`);
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
      const c = okutCozCevabi.parse(y.govde);
      assert.equal(c.tur, 'malzeme');
      return c as Extract<OkutCozCevabi, { tur: 'malzeme' }>;
    };
    const depoOkut = await okut('depo');
    assert.deepEqual([depoOkut.refakat?.id, depoOkut.parti?.id, depoOkut.yerler.map((y) => [y.partiId, y.miktar])], [r1.id, l1!.id, [[l1!.id, '30.000']]]);
    // 614 1a: malzeme depoda, gelen yok: ana eylem teslim et. Stok okuması olana tam çözüm aynı cevapla gelir (tek istek).
    assert.deepEqual([depoOkut.anaEylem, depoOkut.stok?.tur === 'lot' ? depoOkut.stok.parti.id : null], ['teslim-et', l1!.id]);
    const stokCoz = kodCozCevabi.parse((await istek<KodCozCevabi>('depo', 'GET', `/stok/kod-coz?kod=RP:${r1.id}`)).govde);
    assert.deepEqual(stokCoz.tur === 'lot' ? [stokCoz.parti.id, stokCoz.refakat?.id] : null, [l1!.id, r1.id]);

    // Kartla teslim: lot ve emir karttan; kartla çelişen lot reddedilir.
    const kabul = await kabulKonumu();
    const yanlis = await gonder('depo', { malzemeId: hm, miktar: '5', partiId: l2!.id, kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, refakatPartisiId: r1.id });
    assert.deepEqual([yanlis.durum, yanlis.govde.alan], [400, 'refakatPartisiId']);
    const g = await gonder('depo', { malzemeId: hm, miktar: '12', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, refakatPartisiId: r1.id });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual([g.govde.teslim.partiId, g.govde.teslim.uretimEmriId, g.govde.teslim.durum], [l1!.id, e, 'yolda']);

    // Alan kartı okutur, kendisine gelen teslim açılır; kapsamı dışındaki görmez. Liste de kalır. Ana eylem teslim al; stok okuması olmayana tam çözüm gelmez.
    const opOkut = await okut('operator');
    assert.deepEqual([opOkut.gelenler?.map((t) => t.id), opOkut.anaEylem, opOkut.stok], [[g.govde.teslim.id], 'teslim-al', undefined]);
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [kisiler.get('operator_kisitli'), (await istasyon()).isMerkeziId]);
    assert.deepEqual((await okut('operator_kisitli')).gelenler, []);
    assert.deepEqual((await okut('depo')).gelenler, [], 'gönderen kendi teslimini almaz');
    const al = await istek<TeslimCevabi>('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '12' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.equal((await istek<RefakatPartisiCevabi>('depo', 'GET', `/stok/refakat-partileri/${r1.id}`)).govde.refakat.verilen, '12');
    assert.equal((await okut('operator')).anaEylem, 'isi-ac', '614 1a: malzeme okutanın istasyonunda, gelen yok: işi aç');
    assert.equal((await okut('operator_kisitli')).anaEylem, 'teslim-et', 'kapsam dışı istasyondaki malzeme işi açtırmaz');
    // 3744: o istasyondaki adım başlamışsa iş yeniden açılmaz, işe gidilir; adım bekliyora dönünce yine işi aç.
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now(), istasyon_id = $2 WHERE uretim_emri_id = $1", [e, a.id]);
    assert.equal((await okut('operator')).anaEylem, 'ise-git', '3744: başlamış adımda işe git');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL WHERE uretim_emri_id = $1", [e]);
    assert.equal((await okut('operator')).anaEylem, 'isi-ac');

    // Aynı lotun kalanı aynı kartla: parti değişmez, verilen artar.
    const g2 = await gonder('depo', { malzemeId: hm, miktar: '3', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, refakatPartisiId: r1.id });
    assert.equal(g2.durum, 200, JSON.stringify(g2.govde));
    assert.equal((await istek<RefakatPartisiCevabi>('depo', 'GET', `/stok/refakat-partileri/${r1.id}`)).govde.refakat.verilen, '15');
    // Alan taraf karta bağlı lotun etiketini okutursa kart söylenir; kartla alır (kullanıcı akışı 14:16). Teslim al listesi kalır.
    const lotla = await istek<Hata>('operator', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(`LOT:${l1!.lot_no}`)}`);
    assert.equal(lotla.durum, 400);
    assert.match(lotla.govde.mesaj, new RegExp(`${r1.etiket} malzeme kartına bağlı`));
    assert.equal((await istek('depo', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(`LOT:${l1!.lot_no}`)}`)).durum, 200, 'gönderen lotu okutabilir');
    assert.deepEqual((await okut('operator')).gelenler?.map((t) => t.id), [g2.govde.teslim.id]);

    // İptal: teslimli kart kalır; teslimsiz kart iptal edilir, iptal kartla teslim edilmez, aynı lota yeni kart açılır.
    assert.equal((await istek('depo', 'POST', `/stok/refakat-partileri/${r1.id}/iptal-et`, { surum: r1.surum })).durum, 409);
    assert.equal((await istek('operator', 'POST', `/stok/refakat-partileri/${r2.id}/iptal-et`, { surum: r2.surum })).durum, 403);
    const iptal = await istek<RefakatPartisiCevabi>('depo', 'POST', `/stok/refakat-partileri/${r2.id}/iptal-et`, { surum: r2.surum });
    assert.deepEqual([iptal.durum, iptal.govde.refakat.durum], [200, 'iptal']);
    const iptalli = await gonder('depo', { malzemeId: hm, miktar: '1', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, refakatPartisiId: r2.id });
    assert.deepEqual([iptalli.durum, iptalli.govde.alan], [400, 'refakatPartisiId']);
    // Sepetten karta geçiş: lot okutularak eklenen satır karta geçer ve sepetten çıkar; lotsuz satır, başkasının satırı ve iki kaynak birden reddedilir.
    const sepeteEkle = async (kim: string, partiId: number | null) => {
      const c = await istek<{ satirlar: { id: number; partiId: number | null }[] }>(kim, 'POST', '/stok/sepet/satir-ekle', { malzemeId: hm, miktar: '2', kaynakKonumId: kabul, partiId });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.satirlar.find((x) => x.partiId === partiId)!.id;
    };
    const satir = await sepeteEkle('depo', l2!.id);
    assert.equal((await istek('depo_kisitli', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, sepetSatirId: satir })).durum, 404);
    assert.equal((await istek('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, sepetSatirId: satir, lotKodu: `LOT:${l2!.lot_no}` })).durum, 400);
    // 3337-3 a: depocunun yazdığı adet emrin adedini geçemez; geçerli adet karta yazılır (emrin kalanı dolsa da depocu düzeltebilir).
    const fazla = await istek<Hata>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, sepetSatirId: satir, adet: 11 });
    assert.deepEqual([fazla.durum, fazla.govde.alan], [400, 'adet']);
    const sepettenKart = await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, sepetSatirId: satir, adet: 4 });
    assert.equal(sepettenKart.durum, 200, JSON.stringify(sepettenKart.govde));
    const r3 = sepettenKart.govde.refakat;
    assert.deepEqual([r3.sira, r3.partiId, r3.id !== r2.id, r3.adet, r2.adet], [3, l2!.id, true, 4, null]);
    // 3337-3 a: yazılmış adet veritabanında da değişmez; aynı değer ve eski (boş) kart serbesttir.
    await assert.rejects(o().sahip.sorgu('UPDATE stok_refakat_partisi SET adet = 5 WHERE id = $1', [r3.id]), /adedi değişmez/);
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET adet = 4 WHERE id = $1', [r3.id]);
    await assert.rejects(o().sahip.sorgu('UPDATE stok_refakat_partisi SET adet = NULL WHERE id = $1', [r3.id]), /adedi değişmez/);
    // 3337 (3337-2 a): satır sepette kalır ve kartın izini taşır; kartla teslim edilir. İkinci dönüştürme reddedilir.
    const donusen = (await istek<{ satirlar: { id: number; refakat: { id: number } | null }[] }>('depo', 'GET', '/stok/sepet')).govde.satirlar.find((x) => x.id === satir);
    assert.equal(donusen?.refakat?.id, r3.id, 'satır karta dönüştü, sepette kaldı');
    assert.equal((await istek('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, sepetSatirId: satir })).durum, 409);
    // 3337-3 a (Risk N1): yanlış yazılan adet teslimden önce kart iptal edilip aynı lota doğru adetle yeni kart açılarak düzelir.
    const r3Iptal = await istek<RefakatPartisiCevabi>('depo', 'POST', `/stok/refakat-partileri/${r3.id}/iptal-et`, { surum: r3.surum });
    assert.deepEqual([r3Iptal.durum, r3Iptal.govde.refakat.durum, r3Iptal.govde.refakat.adet], [200, 'iptal', 4]);
    const duzeltilmis = await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, lotKodu: `LOT:${l2!.lot_no}`, adet: 5 });
    assert.equal(duzeltilmis.durum, 200, JSON.stringify(duzeltilmis.govde));
    assert.deepEqual([duzeltilmis.govde.refakat.id !== r3.id, duzeltilmis.govde.refakat.adet], [true, 5]);
    await istek('depo', 'POST', `/stok/sepet/satirlar/${satir}/sil`, {});
    const lotsuz = await o().vt.tek<{ id: number }>('INSERT INTO stok_sepet_satiri (kisi_id, malzeme_id, kaynak_konum_id, parti_id, miktar) VALUES ($1, $2, $3, NULL, 1) RETURNING id', [kisiler.get('depo'), hm, kabul]);
    const lotsuzC = await istek<Hata>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, sepetSatirId: lotsuz!.id });
    assert.deepEqual([lotsuzC.durum, lotsuzC.govde.alan], [400, 'sepetSatirId']);
    // Üretim partisi (emrin çıktısı) kart açmaz.
    const uretimLotu = await o().vt.tx(async (db) => {
      const no = `LT-RP-${sira}`;
      return (await db.tek<{ lot_no: string }>('INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING lot_no', [ym, e, kisiler.get('depo'), no]))!.lot_no;
    });
    assert.equal((await ac('depo', `LOT:${uretimLotu}`)).durum, 400);
  });
  test('kart #155 kart satırları, Serbest Al, bırakınca teslim, herkese sepet ve yolda süresi (Soru 128, 133)', async () => {
    const [ym, hm, h2] = [await kart('yarimamul'), await kart('hammadde', 'kg'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    await istasyonluOperator('op_8a', a.isMerkeziId);
    await istasyonluOperator('op_8b', b.isMerkeziId);
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`T8-${sira}`]))!.id;
    const makine = async (ist: number) => (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`T8M-${ist}`, 'Tezgah', ist]))!.id;
    const adim = (n: number, mk: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira: n, opNo: n * 10, ad: `Adım ${n}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: mk }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const isEmirleri = [adim(1, await makine(a.id), [{ malzemeNo: hm, miktar: '1' }]), adim(2, await makine(b.id), [])];
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri }));
    await malKabul(hm, '20');
    const lot = (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1', [hm]))!;
    const r = refakatPartisiCevabi.parse((await istek('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, lotKodu: `LOT:${lot.lot_no}` })).govde).refakat;
    const g = await gonder('depo', { malzemeId: hm, miktar: '10', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id }, refakatPartisiId: r.id });
    assert.equal((await istek('op_8a', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '10' })).durum, 200);
    const aKonum = (await istasyonKonumu(a.id))!;

    // Kartın satırları: malzeme rota boyunca nerede; depodaki lotun kalanı kartın satırı değildir.
    const sat = await istek('op_8b', 'GET', `/stok/refakat-partileri/${r.id}/satirlar`);
    assert.equal(sat.durum, 200, JSON.stringify(sat.govde));
    const satirlar = refakatKartSatirlariCevabi.parse(sat.govde).satirlar;
    assert.deepEqual(satirlar.map((x) => [x.konumId, x.istasyonId, x.partiId, Number(x.miktar), Number(x.alinabilir)]), [[aKonum, a.id, lot.id, 10, 10]]);
    const kod = okutCozCevabi.parse((await istek('op_8b', 'GET', `/stok/teslim-kutusu/kod-coz?kod=RP:${r.id}`)).govde);
    assert.equal(kod.tur === 'malzeme' ? kod.kartSatirlari?.length : null, 1, 'kart okutulunca satırlar da gelir');

    // Serbest Al: kaynak onayı yok, hemen alınır; satırın alınabilirinden fazlası ve kapsam dışı istasyon reddedilir.
    const serbestAl = (kim: string, ek: Record<string, unknown>) => istek<TeslimCevabi & Hata>(kim, 'POST', `/stok/refakat-partileri/${r.id}/serbest-al`,
      { konumId: aKonum, partiId: lot.id, statuId: null, miktar: '4', istasyonId: b.id, kaynakKimligi: randomUUID(), ...ek });
    assert.equal((await serbestAl('op_8b', { miktar: '11' })).durum, 400);
    assert.equal((await serbestAl('op_8b', { istasyonId: a.id })).durum, 403, 'hedef istasyon alanın kapsamında olmalı');
    const sa = await serbestAl('op_8b', {});
    assert.equal(sa.durum, 200, JSON.stringify(sa.govde));
    const st = teslimCevabi.parse(sa.govde).teslim;
    assert.deepEqual([st.durum, st.okutarak, st.uretimEmriId, st.partiId], ['teslim', true, e, lot.id]);
    const bKonum = (await istasyonKonumu(b.id))!;
    assert.deepEqual([await bakiye(hm, aKonum), await bakiye(hm, bKonum)], ['6.000', '4.000']);

    // Bırakınca teslim: hemen kapanır, hedef taraf itiraz eder; bırakan kendi teslimine itiraz edemez.
    const bi = await gonder('op_8b', { malzemeId: hm, miktar: '1', partiId: lot.id, kaynak: { istasyonId: b.id }, hedef: { istasyonId: a.id }, refakatPartisiId: r.id, birak: true });
    assert.equal(bi.durum, 200, JSON.stringify(bi.govde));
    const bt = teslimCevabi.parse(bi.govde).teslim;
    assert.deepEqual([bt.durum, bt.okutarak], ['teslim', true]);
    assert.ok(bt.itirazSonu && Date.parse(bt.itirazSonu) > Date.now());
    assert.deepEqual([await bakiye(hm, aKonum), await bakiye(hm, bKonum)], ['7.000', '3.000']);
    const itirazEdilecek = (await kutu('op_8a')).okutarakAlinanlar?.map((x) => x.id) ?? [];
    assert.ok(itirazEdilecek.includes(st.id) && itirazEdilecek.includes(bt.id), 'kaynak taraf Serbest Al\'ı, hedef taraf bırakılanı görür');
    assert.ok(!(await kutu('op_8b')).okutarakAlinanlar?.some((x) => x.id === bt.id), 'bırakan kendi teslimini itiraz listesinde görmez');
    assert.equal((await istek('op_8b', 'POST', `/stok/teslimler/${bt.id}/itiraz`, { surum: bt.surum, neden: 'x' })).durum, 403);
    const it = await istek<TeslimCevabi>('op_8a', 'POST', `/stok/teslimler/${st.id}/itiraz`, { surum: st.surum, neden: 'Sorulmadan alındı' });
    assert.equal(it.durum, 200, JSON.stringify(it.govde));
    assert.ok(teslimCevabi.parse(it.govde).teslim.itiraz?.iadeTeslimId, 'iade teslimi açıldı');

    // Herkese sepet: kartla eklenen satıra rotada sonraki istasyon önerilir; hedefsiz satır gönderilmez, sepette kalır.
    await istasyonaKoy(h2, a.id, '3');
    const ekle = (g2: Record<string, unknown>) => istek<{ satirlar: { id: number; malzemeId: number; refakat?: { id: number } | null; hedef?: { istasyonId: number | null } | null }[] } & Hata>(
      'op_8a', 'POST', '/stok/sepet/satir-ekle', { miktar: '2', kaynakKonumId: aKonum, ...g2 });
    assert.deepEqual([(await ekle({ malzemeId: hm, partiId: lot.id, statuId: 1, refakatPartisiId: r.id })).govde.alan], ['statuId']);
    assert.equal((await ekle({ malzemeId: h2 })).durum, 200);
    const sp = await ekle({ malzemeId: hm, partiId: lot.id, refakatPartisiId: r.id });
    assert.equal(sp.durum, 200, JSON.stringify(sp.govde));
    const kartli = sp.govde.satirlar.find((x) => x.malzemeId === hm)!, hedefsiz = sp.govde.satirlar.find((x) => x.malzemeId === h2)!;
    assert.deepEqual([kartli.refakat?.id, kartli.hedef?.istasyonId, hedefsiz.hedef ?? null], [r.id, b.id, null]);
    const gn = await istek<SepetTeslimEtCevabi>('op_8a', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId: kartli.id }, { satirId: hedefsiz.id }], kaynakKimligi: randomUUID() });
    assert.equal(gn.durum, 200, JSON.stringify(gn.govde));
    const sonuc = sepetTeslimEtCevabi.parse(gn.govde);
    assert.deepEqual([sonuc.teslimler.map((x) => x.satirId), sonuc.kalanlar.map((x) => [x.satirId, x.neden])], [[kartli.id], [[hedefsiz.id, 'Hedef seçilmedi.']]]);
    assert.deepEqual((await istek<{ satirlar: { id: number }[] }>('op_8a', 'GET', '/stok/sepet')).govde.satirlar.map((x) => x.id), [hedefsiz.id]);
    // Başkasının sepeti (1342 a): okutan, satırın kaynağında kimin sepetinde ne kadar durduğunu görür; kendi sepeti gelmez, stok ayrılmaz.
    const baskasi = okutCozCevabi.parse((await istek('depo', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${h2}`)).govde);
    assert.deepEqual(baskasi.tur === 'malzeme' ? baskasi.baskaSepetler?.map((x) => [x.konumId, Number(x.miktar)]) : baskasi, [[aKonum, 2]]);
    assert.deepEqual(baskasi.tur === 'malzeme' ? baskasi.yerler.find((y) => y.konumId === aKonum)?.miktar : null, '3.000', 'sepet stok ayırmaz');
    const kendisi = okutCozCevabi.parse((await istek('op_8a', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${h2}`)).govde);
    assert.equal(kendisi.tur === 'malzeme' ? kendisi.baskaSepetler : 'x', undefined);
    // Parçalı bırakma (1338 a): verilen miktar gider, kalan satırda kalır; sepettekinden fazlası gönderilmez.
    const parcaliGonder = (miktar: string) => istek<SepetTeslimEtCevabi>('op_8a', 'POST', '/stok/sepet/gonder',
      { satirlar: [{ satirId: hedefsiz.id, hedef: { istasyonId: b.id }, miktar }], kaynakKimligi: randomUUID() });
    const fazla = sepetTeslimEtCevabi.parse((await parcaliGonder('5')).govde);
    assert.deepEqual([fazla.teslimler.length, fazla.kalanlar.map((x) => x.satirId)], [0, [hedefsiz.id]]);
    const parcali = sepetTeslimEtCevabi.parse((await parcaliGonder('1.5')).govde);
    assert.equal(parcali.teslimler.length, 1, JSON.stringify(parcali));
    assert.deepEqual((await istek<{ satirlar: { id: number; miktar: string }[] }>('op_8a', 'GET', '/stok/sepet')).govde.satirlar.map((x) => [x.id, Number(x.miktar)]), [[hedefsiz.id, 0.5]]);
    const tamami = sepetTeslimEtCevabi.parse((await parcaliGonder('0.5')).govde);
    assert.equal(tamami.teslimler.length, 1, JSON.stringify(tamami));
    assert.deepEqual((await istek<{ satirlar: { id: number }[] }>('op_8a', 'GET', '/stok/sepet')).govde.satirlar, [], 'son parça satırı siler');
    const yolda = (await o().vt.tek<{ id: number; durum: string; uretim_emri_id: number; hedef_konum_id: number }>('SELECT id, durum, uretim_emri_id, hedef_konum_id FROM stok_teslim WHERE no = $1', [sonuc.teslimler[0]!.teslimNo]))!;
    assert.deepEqual([yolda.durum, yolda.uretim_emri_id, yolda.hedef_konum_id], ['yolda', e, bKonum]);

    // Yolda süresi: ayar boşken iş bir şey yapmaz; süresi dolan teslim "süre doldu" ile iptal olur, gönderene bildirim gider.
    await o().sahip.sorgu("UPDATE stok_teslim SET gonderim = now() - interval '3 hours' WHERE id = $1", [yolda.id]);
    assert.equal(await o().vt.tx((db) => suresiDolanTeslimleriIptal(db)), 0);
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.yolda-suresi-dk', '120', $1)", [kisiler.get('yonetici')]);
    try {
      assert.ok((await o().vt.tx((db) => suresiDolanTeslimleriIptal(db))) >= 1);
    } finally {
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'stok.yolda-suresi-dk'");
    }
    const iptal = (await o().vt.tek<{ durum: string; aciklama: string }>('SELECT durum, aciklama FROM stok_teslim WHERE id = $1', [yolda.id]))!;
    assert.equal(iptal.durum, 'iptal');
    assert.match(iptal.aciklama, /^Süre doldu/);
    const bildirim = await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'stok.teslim-suresi-doldu' AND kisi_id = $1", [kisiler.get('op_8a')]);
    assert.equal(bildirim?.n, 1);

    // Verilen (Soru 136 a, 137 a): istasyonlar arası teslim ve iade girmez; depodan verilen 10.
    const [ozet] = await o().vt.tx((db) => emrinRefakatKartlari(db, e, null));
    assert.deepEqual([ozet?.verilen, ozet?.verilenNet], ['10', '10']);
    assert.equal(refakatPartisiCevabi.parse((await istek('depo', 'GET', `/stok/refakat-partileri/${r.id}`)).govde).refakat.verilen, '10');
  });
  test('kart #126 sayım partiye: kartla sayımda hammadde kartın lotundan işlenir, parça kartın partisine girer; geçersiz kart sayımı reddeder', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TS-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TSM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adim = (n: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira: n, opNo: n * 10, ad: `Adım ${n}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const emirAc = async () => (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: [adim(1, [{ malzemeNo: hm, miktar: '2' }]), adim(2, [])],
    }))).uretimEmriId;
    const [e, baska] = [await emirAc(), await emirAc()];
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`rp-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    try {
      await malKabul(hm, '10');
      await malKabul(hm, '10');
      const [l1, l2] = await o().vt.sorgu<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id', [hm]);
      const kabul = await kabulKonumu();
      const al = async (t: { id: number; surum: number }, alinan: string) =>
        assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan })).durum, 200);
      // Kartsız eski lot istasyona önce gelir: kartsız sayım en eskiyi (l1) işlerdi.
      const eski = await gonder('depo', { malzemeId: hm, miktar: '10', partiId: l1!.id, kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
      await al(eski.govde.teslim, '10');
      const ka = (await istasyonKonumu(a.id))!;
      const r = (await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, lotKodu: `LOT:${l2!.lot_no}` })).govde.refakat;
      const kartla = await gonder('depo', { malzemeId: hm, miktar: '10', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, refakatPartisiId: r.id });
      assert.equal(kartla.durum, 200, JSON.stringify(kartla.govde));
      await al(kartla.govde.teslim, '10');
      const operator = kisiler.get('operator')!;
      const saglam = (isEmriId: number, fark: string, refakatPartisiId: number | null, emir = e) =>
        o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: emir, isEmriId, istasyonId: a.id, kisiId: operator, fark, refakatPartisiId }));
      const partide = async (malzemeId: number, partiId: number, statuId: number | null) => (await o().vt.tek<{ m: string | null }>(
        'SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND statu_id IS NOT DISTINCT FROM $4', [malzemeId, ka, partiId, statuId]))?.m ?? null;

      // Reddedilen: bilinmeyen kart, başka emrin kartı; ret sayımı (işlemi) geri alır.
      await assert.rejects(saglam(op10!, '1', 999999), /Malzeme kartı bulunamadı/);
      const [b10] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [baska])).map((x) => x.id);
      await assert.rejects(saglam(b10!, '1', r.id, baska), /başka bir emrin/);
      assert.deepEqual([await partide(hm, l1!.id, s10), await partide(hm, l2!.id, s10)], [null, null]);

      // İzinli: kartla sayımda kartın lotu işlenir (l1 daha eski olsa da), son adımın parçası kartın partisine girer.
      await saglam(op10!, '2', r.id);
      assert.deepEqual([await partide(hm, l2!.id, s10), await partide(hm, l1!.id, s10), await partide(hm, l1!.id, null)], ['4.000', null, '10.000']);
      await saglam(op20!, '2', r.id);
      const cikti = (await o().vt.tek<{ id: number; uretimEmriId: number; refakat: number; lotNo: string }>(
        'SELECT id, uretim_emri_id AS "uretimEmriId", refakat_partisi_id AS refakat, lot_no AS "lotNo" FROM stok_parti WHERE malzeme_id = $1 AND refakat_partisi_id IS NOT NULL', [ym]))!;
      assert.deepEqual([cikti.uretimEmriId, cikti.refakat], [e, r.id]);
      assert.equal(await partide(ym, cikti.id, null), '2.000');
      // Kartsız sayım kartı kaynaktan bulur (Soru 129): istasyondaki en eski l1 işlenir, emre l1'in kartı açılır, parça o kartın partisine girer.
      await saglam(op10!, '1', null);
      await saglam(op20!, '1', null);
      const r1 = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id = $2', [e, l1!.id]))!.id;
      const cikti1 = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1 AND refakat_partisi_id = $2', [ym, r1]))!.id;
      assert.equal(await o().vt.tek('SELECT 1 AS x FROM stok_parti WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND refakat_partisi_id IS NULL', [ym, e]), null, 'kartsız emir partisi açılmaz');
      assert.deepEqual([await partide(ym, cikti1, null), await partide(ym, cikti.id, null)], ['1.000', '2.000']);
      // Geri alma aynı modelle: kartla düzeltme kartın partisinden düşer.
      await saglam(op20!, '-1', r.id);
      assert.deepEqual([await partide(ym, cikti1, null), await partide(ym, cikti.id, null)], ['1.000', '1.000']);
      // Kartla üretim sayıldıysa kart iptal edilmez (teslimi olmasa da: kural testinde).
      assert.equal((await istek('depo', 'POST', `/stok/refakat-partileri/${r.id}/iptal-et`, { surum: r.surum })).durum, 409);
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
    }
  });

  test('kart #126 Soru 126 b: kartın lotu istasyonda bitince sayım istasyondaki başka lottan düşer (depodaki kart lotundan değil), çıktı o lotun kartına girer (yoksa açılır), not harekete yazılır', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TB-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TBM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adim = (n: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira: n, opNo: n * 10, ad: `Adım ${n}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const e = (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: [adim(1, [{ malzemeNo: hm, miktar: '2' }]), adim(2, [])],
    }))).uretimEmriId;
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`rb-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    try {
      await malKabul(hm, '10');
      await malKabul(hm, '10');
      const [l1, l2] = await o().vt.sorgu<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id', [hm]);
      const kabul = await kabulKonumu();
      const al = async (t: { id: number; surum: number }, alinan: string) =>
        assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan })).durum, 200);
      const r = (await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, lotKodu: `LOT:${l1!.lot_no}` })).govde.refakat;
      const kartla = await gonder('depo', { malzemeId: hm, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, refakatPartisiId: r.id });
      await al(kartla.govde.teslim, '2');
      const diger = await gonder('depo', { malzemeId: hm, miktar: '10', partiId: l2!.id, kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
      await al(diger.govde.teslim, '10');
      const operator = kisiler.get('operator')!;
      const saglam = (isEmriId: number, fark: string) =>
        o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId: a.id, kisiId: operator, fark, refakatPartisiId: r.id }));
      // Kartın lotunun istasyondaki 2 kg'ı bir parçaya yeter; üç parça 6 kg ister: 2 kartın lotundan, 4 istasyondaki diğer lottan.
      // Kartın lotunun depodaki 8 kg'ı düşülmez: operatör istasyondakini işler.
      await saglam(op10!, '3');
      const depoda = await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE parti_id = $1 AND konum_id = $2', [l1!.id, kabul]);
      assert.equal(depoda?.m, '8.000');
      assert.equal(await o().vt.tek('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id = $2', [e, l2!.id]), null, 'çıktısız adımda kart açılmaz');
      // 4672: "parça başka karta girdi" uyarısı kapalıyken sayım cevabında yok; hareket notu yine yazılır (aşağıda).
      const sayim20 = await uyariKapaliyken('parca-baska-kart', () => saglam(op20!, '3'));
      assert.ok(!/kartına girdi/.test(sayim20.uyari ?? ''), String(sayim20.uyari));
      const yeni = (await o().vt.tek<{ id: number; sira: number }>('SELECT id, sira FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id = $2', [e, l2!.id]))!;
      assert.equal(yeni.sira, 2);
      const cikti = (await o().vt.tek<{ id: number; refakat: number }>('SELECT id, refakat_partisi_id AS refakat FROM stok_parti WHERE malzeme_id = $1 AND uretim_emri_id = $2', [ym, e]))!;
      assert.equal(cikti.refakat, yeni.id, 'malzemenin çoğunu veren lotun kartına girer');
      const not = (await o().vt.tek<{ aciklama: string }>("SELECT aciklama FROM stok_hareketi WHERE tur = 'giris' AND parti_id = $1", [cikti.id]))!.aciklama;
      assert.match(not, /· yeni kart .*-P2, LT-\d+ \(.*-P1 lotu bitti; kartı basın\)$/);
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
    }
  });

  test('kart #126 alt parti kartı, birleşme ve iz: kol üst karttan kart alır ve onunla sayar; birleşen kolun kartı birleştiği karta yönlenir', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TK-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TKM-${a.id}`, 'Tezgah', a.id]))!.id;
    const adim = (n: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira: n, opNo: n * 10, ad: `Adım ${n}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const emirAc = async () => (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: [adim(1, [{ malzemeNo: hm, miktar: '1' }]), adim(2, [])],
    }))).uretimEmriId;
    const [e, baska] = [await emirAc(), await emirAc()];
    const surum = async (id: number) => (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
    // 4282: emrin bütün adedi partilere dağıtılır (4 + 2 + 4); üçüncü partinin kartı açılmaz.
    const dagit = async (adetler: number[]) => {
      const c = await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${e}/partilere-dagit`, { partiler: adetler.map((adet) => ({ adet })), surum: await surum(e) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.altEmirIdleri;
    };
    const adimlari = async (emir: number) => (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [emir])).map((x) => x.id);
    const operator = kisiler.get('operator')!;
    const saglam = (emir: number, isEmriId: number, fark: string, refakatPartisiId: number | null) =>
      o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: emir, isEmriId, istasyonId: a.id, kisiId: operator, fark, refakatPartisiId }));
    await malKabul(hm, '10');
    const lot = (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1', [hm]))!;
    const r = (await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, lotKodu: `LOT:${lot.lot_no}` })).govde.refakat;
    const kartla = await gonder('depo', { malzemeId: hm, miktar: '10', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: a.id }, refakatPartisiId: r.id });
    assert.equal(kartla.durum, 200, JSON.stringify(kartla.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${kartla.govde.teslim.id}/teslim-al`, { surum: kartla.govde.teslim.surum, alinan: '10' })).durum, 200);
    const kolAc = (kartId: number, uretimEmriId: number) => istek<RefakatPartisiCevabi & { hata?: { mesaj: string } }>('depo', 'POST', `/stok/refakat-partileri/${kartId}/kol-ac`, { uretimEmriId });

    const [kol, kol2] = (await dagit([4, 2, 4])) as [number, number, number];
    // Kol üst kartla sayamaz; kol kartı yalnız bu emrin kolu için açılır.
    const [k10, k20] = await adimlari(kol);
    await assert.rejects(saglam(kol, k10!, '1', r.id), /üst partinin/);
    assert.equal((await kolAc(r.id, baska)).durum, 400);
    const kk = await kolAc(r.id, kol);
    assert.equal(kk.durum, 200, JSON.stringify(kk.govde));
    assert.deepEqual([kk.govde.refakat.uretimEmriId, kk.govde.refakat.partiId, kk.govde.refakat.ust?.id], [kol, lot.id, r.id]);
    assert.equal((await kolAc(r.id, kol)).govde.refakat.id, kk.govde.refakat.id, 'aynı kolun açık kartı döner');
    // 3337-3 a (Risk K1): her adımda toplam sabit; kola giden parça üst kartta "kolda" görünür, işlemde ve sınır o kadar düşer.
    const kartGorunumu = async (emir: number, kartId: number) => {
      const k = (await o().vt.tx((db) => emrinRefakatKartlari(db, emir, a.id))).find((x) => x.id === kartId)!;
      const d = k.dagilim!;
      assert.equal(d.saglam + d.hurda + d.kolda + d.islemde, d.adet, `kart ${kartId} toplamı adet`);
      return { sinir: k.sinir, ...d };
    };
    assert.deepEqual([r.adet, kk.govde.refakat.adet], [10, 4]);
    assert.deepEqual(await kartGorunumu(e, r.id), { adet: 10, sinir: 6, saglam: 0, hurda: 0, kolda: 4, islemde: 6 });

    // Birleşme: kolun kartı birleştiği emrin kartına (üst kart) bağlanır; eski kart okutulunca üst kart gelir, sayımda yönlenir.
    const kk2 = (await kolAc(r.id, kol2)).govde.refakat;
    assert.equal(kk2.adet, 2);
    assert.deepEqual(await kartGorunumu(e, r.id), { adet: 10, sinir: 4, saglam: 0, hurda: 0, kolda: 6, islemde: 4 });
    const b = await istek('planlama_proje', 'POST', `/adimli-emirler/${e}/birlestir`, { kaynakEmirId: kol2, surum: await surum(e), kaynakSurum: await surum(kol2) });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const eski = refakatPartisiCevabi.parse((await istek('depo', 'GET', `/stok/refakat-partileri/${kk2.id}`)).govde).refakat;
    assert.equal(eski.birlestigi?.id, r.id);
    const coz = kodCozCevabi.parse((await istek('depo', 'GET', `/stok/kod-coz?kod=${encodeURIComponent(kk2.qr)}`)).govde);
    assert.equal(coz.tur === 'lot' ? coz.refakat?.id : null, r.id);
    const [e10] = await adimlari(e);
    // Birleşen kolun parçası üst karta döner: kolda yalnız açık kol kalır, toplam yine adet. Birleşen kartın adedi değişmez.
    assert.deepEqual(await kartGorunumu(e, r.id), { adet: 10, sinir: 6, saglam: 0, hurda: 0, kolda: 4, islemde: 6 });
    await saglam(e, e10!, '1', kk2.id);
    assert.equal((await o().vt.tek<{ adet: number }>('SELECT adet FROM stok_refakat_partisi WHERE id = $1', [kk2.id]))!.adet, 2, 'birleşen kartın adedi değişmez');

    // Kol kendi kartıyla sayar; parça kol kartının partisine girer.
    await saglam(kol, k10!, '2', kk.govde.refakat.id);
    await saglam(kol, k20!, '2', kk.govde.refakat.id);
    const kolKarti = await kartGorunumu(kol, kk.govde.refakat.id);
    assert.deepEqual([kolKarti.adet, kolKarti.kolda], [4, 0]);
    const kolCiktisi = (await o().vt.tek<{ id: number; uretimEmriId: number }>(
      'SELECT id, uretim_emri_id AS "uretimEmriId" FROM stok_parti WHERE malzeme_id = $1 AND refakat_partisi_id = $2', [ym, kk.govde.refakat.id]))!;
    assert.equal(kolCiktisi.uretimEmriId, kol);

    // İz: üst kart altları ve birleşeni görür; kol kartı üstünü ve kendi çıktısını görür.
    const iz = refakatIziCevabi.parse((await istek('depo', 'GET', `/stok/refakat-partileri/${r.id}/iz`)).govde);
    assert.deepEqual(iz.altlar.map((x) => x.id).sort(), [kk.govde.refakat.id, kk2.id].sort());
    assert.deepEqual(iz.birlesenler.map((x) => x.id), [kk2.id]);
    assert.deepEqual(iz.ayniLot.map((x) => x.id).sort(), [kk.govde.refakat.id, kk2.id].sort());
    const kolIzi = refakatIziCevabi.parse((await istek('depo', 'GET', `/stok/refakat-partileri/${kk.govde.refakat.id}/iz`)).govde);
    assert.deepEqual(kolIzi.ustler.map((x) => x.id), [r.id]);
    assert.deepEqual(kolIzi.ciktilar.map((c) => [c.partiId, c.eldeki]), [[kolCiktisi.id, '2']]);
    assert.deepEqual(kolIzi.sevkler, []);
    // Birleşmiş kartın altına kart açılmaz.
    assert.equal((await kolAc(kk2.id, kol)).govde.refakat.id, kk.govde.refakat.id, 'birleşmiş kart birleştiği karta yönlenir');
  });

  test('3337-3 a: kart adedinin önerisi ve adetli kartın sınırı ve dağılımı sayımdan kurulur (red hurdaya sayılır; iptal ve birleşen kart kalandan düşmez)', async () => {
    const [ym, hm, hm2] = [await kart('yarimamul'), await kart('hammadde'), await kart('hammadde')];
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TA-${sira}`]))!.id;
    const makine = async (ist: number) => (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TAM-${ist}`, 'Tezgah', ist]))!.id;
    const [ma, mb] = [await makine(a.id), await makine(b.id)];
    const adim = (n: number, m: number, bilesenler: { malzemeNo: number; miktar: string }[]): IsEmriGirdisi => ({
      sira: n, opNo: n * 10, ad: `Adım ${n}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: m }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    // Parça başına 2 hm ve 5 hm2: hm'nin brütü 20, iki girdinin toplamı 70 (öneri yalnız kartın malzemesinin brütüyle).
    const e = (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym),
      isEmirleri: [adim(1, ma, [{ malzemeNo: hm, miktar: '2' }, { malzemeNo: hm2, miktar: '5' }]), adim(2, mb, [])],
    }))).uretimEmriId;
    const kabul = await kabulKonumu();
    for (const m of ['30', '30', '30']) await malKabul(hm, m);
    const lotlar = await o().vt.sorgu<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id', [hm]);
    const ac = async (g: Record<string, unknown>) => {
      const c = await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, ...g });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.refakat;
    };
    // Sepetten dönüştürmede öneri satırdaki miktarla sınırlı: 8 / 20 x 10 = 4 parça (emrin kalanı 10).
    const satir = await istek<{ satirlar: { id: number; partiId: number | null }[] }>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: hm, miktar: '8', kaynakKonumId: kabul, partiId: lotlar[0]!.id });
    assert.equal(satir.durum, 200, JSON.stringify(satir.govde));
    const sepetten = await ac({ sepetSatirId: satir.govde.satirlar.find((x) => x.partiId === lotlar[0]!.id)!.id });
    assert.equal(sepetten.adet, 4, 'satır miktarı ve yalnız hm brütü');
    // İptal edilen kartın adedi kalandan düşmez: lotla açılan kartın önerisi yine emrin tamamı.
    assert.equal((await istek('depo', 'POST', `/stok/refakat-partileri/${sepetten.id}/iptal-et`, { surum: sepetten.surum })).durum, 200);
    const tam = await ac({ lotKodu: `LOT:${lotlar[0]!.lot_no}`, adet: 6 });
    const ikinci = await ac({ lotKodu: `LOT:${lotlar[1]!.lot_no}`, adet: 3 });
    assert.equal(tam.adet, 6);
    // Birleşen kartın adedi iki kez sayılmaz: kalan 10 - 6 = 4 (birleşmeden önce 10 - 6 - 3 = 1).
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET birlestigi_refakat_partisi_id = $1, birlesme_zamani = now() WHERE id = $2', [tam.id, ikinci.id]);
    assert.equal((await ac({ lotKodu: `LOT:${lotlar[2]!.lot_no}` })).adet, 4);

    // Sayım: OP10'da 3 sağlam, 1 hurda, 1 red. OP10'da dağılım; OP20'nin sınırı adet eksi OP10'un kaybı (hurda + red).
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const neden = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ($1, 'Deneme hurdası', 931) RETURNING id", [`TA-H${sira}`]))!.id;
    const yaz = (tur: string, adet: number, hurdaNedeniId: number | null = null) => o().sahip.sorgu(
      'INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, is_emri_id, refakat_partisi_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [e, kisiler.get('operator'), a.id, tur, adet, hurdaNedeniId, op10, tam.id]);
    await yaz('saglam', 3);
    await yaz('hurda', 1, neden);
    await yaz('red', 1);
    const gorunum = async (istasyonId: number) => {
      const k = (await o().vt.tx((db) => emrinRefakatKartlari(db, e, istasyonId))).find((x) => x.id === tam.id)!;
      return { sayilan: k.sayilan, sinir: k.sinir, dagilim: k.dagilim };
    };
    assert.deepEqual(await gorunum(a.id), { sayilan: 5, sinir: 6, dagilim: { adet: 6, saglam: 3, hurda: 2, kolda: 0, islemde: 1 } });
    assert.deepEqual(await gorunum(b.id), { sayilan: 0, sinir: 4, dagilim: { adet: 6, saglam: 0, hurda: 2, kolda: 0, islemde: 4 } });
    assert.ok(op20 !== undefined);
  });

  // 3340: üretim artık eksiye yazmaz. Canlıda önceden yazılmış lotsuz eksi düşüm (Soru 129) lota bağlanır ve düzeltilir; o hâl burada
  // eski yazımın aynısıyla kurulur.
  const eskiIstisnaDusumu = (g: { uretimEmriId: number; isEmriId: number; istasyonId: number; malzemeId: number; miktar: bigint; urun: number; adet: bigint }) => o().vt.tx(async (db) => {
    const kisiId = kisiler.get('operator')!;
    const konumId = await istasyonKonumuBul(db, g.istasyonId, 'istasyonId');
    const kartId = (await sorgular.acikIstisnaKarti(db, g.uretimEmriId, g.malzemeId))?.id
      ?? (await sorgular.istisnaKartiAc(db, { uretimEmriId: g.uretimEmriId, malzemeId: g.malzemeId, kisiId }))!;
    const hareketId = await sorgular.hareketYaz(db, hareket({
      tur: 'cikis', malzemeId: g.malzemeId, miktar: bindenMetin(g.miktar), kisiId, kaynakKonumId: konumId, onayliEksi: true, kaynakKaliteDurumu: 'serbest',
      cikisNedeni: 'uretime_sarf', uretimEmriId: g.uretimEmriId, isEmriId: g.isEmriId, aciklama: 'Üretim sayımı · stokta yok, istisna kartı',
    }));
    await bakiyeDegistir(db, { malzemeId: g.malzemeId, konumId, partiId: null, statuId: null, kaliteDurumu: 'serbest', fark: -g.miktar });
    await rezerveDegistir(db, { malzemeId: g.malzemeId, statuId: null, uretimEmriId: g.uretimEmriId, fark: -g.miktar });
    await sorgular.istisnaDusumuYaz(db, kartId, hareketId);
    // Sayılan ürün istisna kartının partisiyle istasyona girmiştir.
    const partiId = await uretimPartisi(db, { malzemeId: g.urun, uretimEmriId: g.uretimEmriId, refakatPartisiId: kartId, kisiId });
    await sorgular.hareketYaz(db, hareket({
      tur: 'giris', malzemeId: g.urun, miktar: bindenMetin(g.adet), kisiId, partiId, partiSecimi: 'giris', hedefKonumId: konumId, hedefKaliteDurumu: 'serbest',
      girisKaynagi: 'uretim', uretimEmriId: g.uretimEmriId, aciklama: 'Üretim sayımı',
    }));
    await bakiyeDegistir(db, { malzemeId: g.urun, konumId, partiId, statuId: null, kaliteDurumu: 'serbest', fark: g.adet });
  });

  test('kart #154 istisna kartı (Soru 129, 3340): malzeme yokken sayım yazılmaz; eski lotsuz eksi düşüm düzeltmede bağı taşır; lota bağlama kısmi, kartla ve aynı lotlu karta birleşerek', async () => {
    const [ym, hm, baskaHm] = [await kart('yarimamul'), await kart('hammadde'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TI-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TIM-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const e = (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '2' }],
      }],
    }))).uretimEmriId;
    const [op10] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const operator = kisiler.get('operator')!;
    const saglam = (fark: string) => o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: op10!, istasyonId: a.id, kisiId: operator, fark, refakatPartisiId: null }));
    const dusumler = async () => o().sahip.sorgu<{ kart: number; miktar: string; bagli: boolean }>(
      `SELECT d.refakat_partisi_id AS kart, h.miktar::text AS miktar, d.lot_hareket_id IS NOT NULL AS bagli FROM stok_refakat_istisna_dusumu d
         JOIN stok_hareketi h ON h.id = d.hareket_id JOIN stok_refakat_partisi r ON r.id = d.refakat_partisi_id WHERE r.uretim_emri_id = $1 ORDER BY d.id`, [e]);
    const bekleyenKart = async () => lotBekleyenKartlarCevabi.parse((await istek('depo', 'GET', '/stok/lot-bekleyen-kartlar')).govde).kartlar.find((k) => k.refakat.uretimEmriId === e);
    const bagla = (id: number, kod: string, surum: number) => istek<{ hata?: { mesaj: string } }>('depo', 'POST', `/stok/refakat-partileri/${id}/lota-bagla`, { kod, surum });

    // 3340: malzeme yokken sayım yazılmaz, istisna kartı açılmaz.
    await assert.rejects(saglam('1'), /^UygulamaHatasi: Hammadde \(TSL-DNM-\d+\) bu istasyonda yetmiyor; 2 eksik\./);
    assert.deepEqual(await dusumler(), []);
    // Canlıdaki eski hâl: iki sayım aynı istisna kartına lotsuz eksi düşmüştür.
    await eskiIstisnaDusumu({ uretimEmriId: e, isEmriId: op10!, istasyonId: a.id, malzemeId: hm, miktar: 2000n, urun: ym, adet: 1000n });
    await eskiIstisnaDusumu({ uretimEmriId: e, isEmriId: op10!, istasyonId: a.id, malzemeId: hm, miktar: 4000n, urun: ym, adet: 2000n });
    const ka = (await istasyonKonumu(a.id))!;
    assert.equal(await bakiye(hm, ka), '-6.000');
    const ilk = await dusumler();
    assert.deepEqual(ilk.map((d) => [d.miktar, d.bagli]), [['2.000', false], ['4.000', false]]);
    assert.equal(new Set(ilk.map((d) => d.kart)).size, 1, 'emir ve malzeme başına tek istisna kartı');

    // Sayım düzeltmesi lotsuz düşümü geri alır; kalan onaylı eksiyle yeniden yazılır ve bağı ona geçer.
    await saglam('-1');
    assert.equal(await bakiye(hm, ka), '-4.000');
    const duz = await dusumler();
    assert.equal(duz.reduce((t, d) => t + Number(d.miktar), 0), 4, 'bağlı düşümler kalan eksiyle eşit');
    assert.equal((await o().sahip.tek<{ n: number }>(
      'SELECT count(*)::int AS n FROM stok_refakat_istisna_dusumu d JOIN stok_hareketi h ON h.id = d.hareket_id WHERE d.refakat_partisi_id = $1 AND NOT h.onayli_eksi', [ilk[0]!.kart]))!.n, 0);

    const bk = (await bekleyenKart())!;
    assert.deepEqual([bk.refakat.id, bk.refakat.partiId, bk.refakat.lotNo, Number(bk.bekleyen)], [ilk[0]!.kart, null, null, 4]);

    // Bağlanamaz: başka malzemenin lotu, eski sürüm, lotu olmayan kod.
    await malKabul(baskaHm, '10');
    const yabanci = (await o().vt.tek<{ lot_no: string }>('SELECT lot_no FROM stok_parti WHERE malzeme_id = $1', [baskaHm]))!.lot_no;
    assert.equal((await bagla(bk.refakat.id, `LOT:${yabanci}`, bk.refakat.surum)).durum, 400);
    await malKabul(hm, '3');
    const l1 = (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [hm]))!;
    assert.equal((await bagla(bk.refakat.id, `LOT:${l1.lot_no}`, bk.refakat.surum + 1)).durum, 400);
    assert.equal((await bagla(bk.refakat.id, 'LOT:YOK-000000', bk.refakat.surum)).durum, 400);

    // Kısmi: lot ilk düşüme yeter, ikincisine yetmez; kart lotsuz kalır, kalan bekler.
    const kismi = await bagla(bk.refakat.id, `LOT:${l1.lot_no}`, bk.refakat.surum);
    assert.equal(kismi.durum, 200, JSON.stringify(kismi.govde));
    const kc = refakatLotaBaglaCevabi.parse(kismi.govde);
    const kabul = await kabulKonumu();
    const [birinci] = duz;
    assert.deepEqual([kc.refakat.partiId, Number(kc.baglanan), Number(kc.bekleyen)], [null, Number(birinci!.miktar), 4 - Number(birinci!.miktar)]);
    assert.equal(await bakiye(hm, ka), `-${(4 - Number(birinci!.miktar)).toFixed(3)}`);
    assert.equal(await bakiye(hm, kabul), `${(3 - Number(birinci!.miktar)).toFixed(3)}`, 'lottan düşülen kadar azalır');

    // Kartla bağlama: emrin aynı lotlu açık kartı varsa istisna kartı ona birleşir.
    await malKabul(hm, '10');
    const l2 = (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [hm]))!;
    const r2 = (await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, lotKodu: `LOT:${l2.lot_no}` })).govde.refakat;
    const tam = await bagla(bk.refakat.id, r2.qr, kc.refakat.surum);
    assert.equal(tam.durum, 200, JSON.stringify(tam.govde));
    const tc = refakatLotaBaglaCevabi.parse(tam.govde);
    assert.deepEqual([tc.refakat.id, tc.refakat.partiId, Number(tc.bekleyen)], [r2.id, l2.id, 0]);
    assert.equal(await bakiye(hm, ka), null, 'istasyonda eksi kalmaz');
    assert.deepEqual((await dusumler()).map((d) => d.bagli), duz.map(() => true));
    const eski = refakatPartisiCevabi.parse((await istek('depo', 'GET', `/stok/refakat-partileri/${bk.refakat.id}`)).govde).refakat;
    assert.equal(eski.birlestigi?.id, r2.id);
    assert.equal(await bekleyenKart(), undefined, 'bağlanan kart listeden düşer');
    // Bağlanmış ve birleşmiş karta yeniden bağlama yok.
    assert.equal((await bagla(bk.refakat.id, `LOT:${l2.lot_no}`, eski.surum)).durum, 400);
  });

  test('iş 558 (kart #154 yerine), 3340: kartın lotu başka istasyondaysa düşülmez; sayım yazılmaz, istisna kartı açılmaz', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const [a, c] = [await istasyon(), await istasyon()];
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TD-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TDM-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const e = (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '2' }],
      }],
    }))).uretimEmriId;
    const [op10] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    await malKabul(hm, '10');
    const lot = (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1', [hm]))!;
    const r = (await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, lotKodu: `LOT:${lot.lot_no}` })).govde.refakat;
    const t = await gonder('depo', { malzemeId: hm, miktar: '10', kaynak: { konumId: await kabulKonumu() }, hedef: { istasyonId: c.id }, refakatPartisiId: r.id });
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '10' })).durum, 200);
    await assert.rejects(o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId: op10!, istasyonId: a.id, kisiId: kisiler.get('operator')!, fark: '2', refakatPartisiId: r.id })),
      /^UygulamaHatasi: Hammadde \(TSL-DNM-\d+\) bu istasyonda yetmiyor; 4 eksik\./);
    const kc = (await istasyonKonumu(c.id))!;
    assert.deepEqual([await bakiye(hm, kc), await istasyonKonumu(a.id)], ['10.000', null], 'başka istasyondaki kart lotuna dokunulmaz; eksi yazılmaz');
    // Arkon kart listesi (kart #156): kartın lotu c'de durur; boş istasyonda satır yok.
    const liste = (istasyonId: number | null) => o().vt.tx((db) => emrinRefakatKartlari(db, e, istasyonId));
    assert.deepEqual((await liste(c.id)).find((k) => k.id === r.id)?.istasyondaSatirVar, true);
    assert.deepEqual((await liste((await istasyon()).id)).every((k) => !k.istasyondaSatirVar), true);
    assert.equal((await o().sahip.tek<{ n: number }>(
      'SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id IS NULL', [e]))!.n, 0, 'istisna kartı açılmaz');
  });
  test('3337 (4595 a): emre giden lotlu hammaddenin kartı teslimde kendiliğinden açılır; kapalı emre gitmez; emirsiz teslim serbest', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde', 'kg')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TK-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TKM-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const emirAc = async (girdi = hm) => (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: girdi, miktar: '2' }],
    }] }))).uretimEmriId;
    const [e, kapali] = [await emirAc(), await emirAc()];
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 0 WHERE id = $1", [kapali]);
    await malKabul(hm, '30');
    const [l1] = await o().vt.sorgu<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id', [hm]);
    const kabul = await kabulKonumu();
    const kartlar = async (emir: number) => o().vt.sorgu<{ id: number; parti_id: number | null }>('SELECT id, parti_id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id', [emir]);
    const teslimSayisi = async (emir: number) => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim WHERE uretim_emri_id = $1', [emir]))!.n;
    type Onay = Hata & { kod: string; ayrinti?: { kartOnayi: { tur: string; emirNo: string; lotNo: string | null; miktar: string; kart: string | null } } };
    const teslim = (emir: number, kartOnayi?: boolean) =>
      istek<TeslimCevabi & Onay>('depo', 'POST', '/stok/teslimler/gonder', { statuId: null, not: null, kaynakKimligi: randomUUID(), malzemeId: hm, miktar: '2', partiId: l1!.id, kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, uretimEmriId: emir, ...(kartOnayi === undefined ? {} : { kartOnayi }) });

    // 4595 a: kart sorulmaz; teslim yazılır ve kart aynı işlemde açılır (dönüştürme penceresi yok).
    const kendiligindenKart = await teslim(e);
    assert.equal(kendiligindenKart.durum, 200, JSON.stringify(kendiligindenKart.govde));
    assert.deepEqual([(await kartlar(e)).map((x) => x.parti_id), await teslimSayisi(e)], [[l1!.id], 1]);
    assert.equal(kendiligindenKart.govde.acilanKartlar?.length, 1, 'açılan kart cevapta döner');
    // İkinci teslim aynı kartı kullanır, ikinci kart açılmaz.
    const ikinci = await teslim(e);
    assert.deepEqual([ikinci.durum, (await kartlar(e)).length, ikinci.govde.acilanKartlar], [200, 1, undefined]);
    await malKabul(hm, '5');
    // Kart elle de açılabilir (var olan kart döner); okutulan kartla teslim geçer, kartın verilenine sayılır.
    // Lot ile parti birlikte verilemez.
    assert.equal((await istek('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, partiId: l1!.id, lotKodu: `LOT:${l1!.lot_no}` })).durum, 400);
    const ac = await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, partiId: l1!.id });
    assert.equal(ac.durum, 200, JSON.stringify(ac.govde));
    assert.equal(ac.govde.refakat.partiId, l1!.id);
    const yokParti = await istek<Hata>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, partiId: 999999 });
    assert.deepEqual([yokParti.durum, yokParti.govde.alan], [400, 'partiId']);
    // Hedefsiz sepet satırı karta dönüşünce hedefini kartın emrinden alır (emrin ilk adımının istasyonu).
    const sepet = await istek<{ satirlar: { id: number; partiId: number | null; hedef: { istasyonId: number | null } | null }[] }>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: hm, miktar: '2', kaynakKonumId: kabul, partiId: l1!.id });
    const hedefsiz = sepet.govde.satirlar.find((x) => x.partiId === l1!.id)!;
    assert.equal(hedefsiz.hedef, null);
    assert.equal((await istek('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, sepetSatirId: hedefsiz.id })).durum, 200);
    const donusen = (await istek<{ satirlar: { id: number; hedef: { istasyonId: number | null } | null }[] }>('depo', 'GET', '/stok/sepet')).govde.satirlar.find((x) => x.id === hedefsiz.id);
    assert.equal(donusen?.hedef?.istasyonId, a.id, 'hedef kartın emrinden önerildi');
    await istek('depo', 'POST', `/stok/sepet/satirlar/${hedefsiz.id}/sil`, {});
    const kartla = await gonder('depo', { malzemeId: hm, miktar: '2', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, refakatPartisiId: ac.govde.refakat.id });
    assert.equal(kartla.durum, 200, JSON.stringify(kartla.govde));
    assert.deepEqual([kartla.govde.teslim.uretimEmriId, kartla.govde.acilanKartlar], [e, undefined]);
    assert.equal((await istek<RefakatPartisiCevabi>('depo', 'GET', `/stok/refakat-partileri/${ac.govde.refakat.id}`)).govde.refakat.verilen, '6', 'kendiliğinden açılan kartla aynı kart');
    // 3916: teslim penceresi (lotlarla gönder) kart okutmadan gider; okutulan kart başka lotunsa reddedilir.
    const emirIstegi = malzemeIstegiCevabi.parse((await istek('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: hm, miktar: '2', istasyonId: a.id, not: null, kaynakKimligi: randomUUID() })).govde).istek;
    await o().sahip.sorgu('UPDATE stok_malzeme_istegi SET uretim_emri_id = $1 WHERE id = $2', [e, emirIstegi.id]);
    const pencereden = (refakatPartisiId?: number) => istek<TeslimCevabi & Hata>('depo', 'POST', `/stok/malzeme-istekleri/${emirIstegi.id}/lotlarla-gonder`, {
      kaynakKimligi: randomUUID(), parcalar: [{ konumId: kabul, partiId: l1!.id, miktar: '2', okutuldu: true, ...(refakatPartisiId === undefined ? {} : { refakatPartisiId }) }],
    });
    // Risk N1: başka lotun kartıyla pencereden gönderim reddedilir (kart denetimi teslimGonder'deki gibidir).
    const l2 = (await o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]))!.id;
    const baskaLot = await istek<RefakatPartisiCevabi>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, partiId: l2 });
    assert.equal(baskaLot.durum, 200, JSON.stringify(baskaLot.govde));
    const yanlisKart = await pencereden(baskaLot.govde.refakat.id);
    assert.deepEqual([yanlisKart.durum, yanlisKart.govde.alan], [400, 'refakatPartisiId'], JSON.stringify(yanlisKart.govde));
    const pencereKartsiz = await pencereden();
    assert.equal(pencereKartsiz.durum, 200, JSON.stringify(pencereKartsiz.govde));
    assert.deepEqual([pencereKartsiz.govde.teslim.istekId, pencereKartsiz.govde.teslim.uretimEmriId], [emirIstegi.id, e]);
    assert.equal((await istek<RefakatPartisiCevabi>('depo', 'GET', `/stok/refakat-partileri/${ac.govde.refakat.id}`)).govde.refakat.verilen, '8', 'pencereden giden lotun kartına sayılır');
    // Kapalı emre kart açılamaz: teslim yazılmaz.
    const kapaliTeslim = await teslim(kapali);
    assert.deepEqual([kapaliTeslim.durum, kapaliTeslim.govde.alan], [400, 'uretimEmriId'], JSON.stringify(kapaliTeslim.govde));
    assert.equal((await kartlar(kapali)).length, 0);
    // Kural malzeme türünü servisten okur: lotlu sarf emre kartsız gider (kartsız reddi yok).
    const sarf = await kart('sarf');
    await malKabul(sarf, '5');
    const sarfLot = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1', [sarf]))!.id;
    const sarfTeslim = await gonder('depo', { malzemeId: sarf, miktar: '1', partiId: sarfLot, kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, uretimEmriId: e });
    assert.equal((sarfTeslim.govde as { ayrinti?: { kartsiz?: unknown } }).ayrinti?.kartsiz, undefined, JSON.stringify(sarfTeslim.govde));
    assert.notEqual((sarfTeslim.govde as Hata).alan, 'refakatPartisiId');
    // Kural yalnız serbest kalitede: karar bekleyen lotlu hammadde kartsız reddine düşmez (kendi stok denetimine gider).
    const kararda = await gonder('depo', { malzemeId: hm, miktar: '1', partiId: l1!.id, kaliteDurumu: 'karar_bekliyor', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, uretimEmriId: e });
    assert.equal((kararda.govde as { ayrinti?: { kartsiz?: unknown } }).ayrinti?.kartsiz, undefined, JSON.stringify(kararda.govde));
    assert.notEqual((kararda.govde as Hata).alan, 'refakatPartisiId');
    // Emirsiz teslim kart istemez (mal kabul lotu rafa ya da istasyon stoğuna taşınırken olduğu gibi).
    const emirsiz = await gonder('depo', { malzemeId: hm, miktar: '1', partiId: l1!.id, kaynak: { konumId: kabul }, hedef: { istasyonId: a.id } });
    assert.equal(emirsiz.durum, 200, JSON.stringify(emirsiz.govde));
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE malzeme_id = $1 AND uretim_emri_id <> $2', [hm, e]))!.n, 0);
    // Lot seçilmeden iki lota bölünen gönderim de kart sormadan gider: her lota kendi kartı.
    const hm2 = await kart('hammadde', 'kg');
    const e3 = await emirAc(hm2);
    await malKabul(hm2, '3');
    await malKabul(hm2, '3');
    const bolunmus = await gonder('depo', { malzemeId: hm2, miktar: '5', kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, uretimEmriId: e3 });
    assert.equal(bolunmus.durum, 200, JSON.stringify(bolunmus.govde));
    assert.deepEqual([(await kartlar(e3)).length, await teslimSayisi(e3)], [2, 2], 'bölünen teslimde lot başına kart');
  });
  test('3620, 4595: refakat kaydı dört teslim yolunda sessizce açılır ve cevapta söylenir; emirsiz ve hammadde dışı kart açmaz', async () => {
    const [ym, hm, hm2, hm3, sarf] = [await kart('yarimamul'), await kart('hammadde', 'kg'), await kart('hammadde', 'kg'), await kart('hammadde', 'kg'), await kart('sarf')];
    const [a, b] = [await istasyon(), await istasyon()];
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TK-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TKM-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      bilesenler: [hm, hm2, hm3].map((malzemeNo) => ({ malzemeNo, miktar: '2' })),
    }] }));
    const kabul = await kabulKonumu();
    await istasyonluOperator('op_3620a', a.isMerkeziId);
    await istasyonluOperator('op_3620b', b.isMerkeziId);
    await kisiEkle('op_3620i', 'operator');
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('op_3620i'), a.isMerkeziId]);
    const lotu = async (malzemeId: number): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1 ORDER BY id LIMIT 1', [malzemeId]))!.id;
    const kartSayisi = async (malzemeId: number): Promise<number> =>
      (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND malzeme_id = $2', [e, malzemeId]))!.n;
    const teslimSayisi = async (malzemeId: number): Promise<number> =>
      (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim WHERE uretim_emri_id = $1 AND malzeme_id = $2', [e, malzemeId]))!.n;
    const yerKodu = async (istasyonId: number): Promise<string> =>
      (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [(await istasyonKonumu(istasyonId))!]))!.kod;

    // Yol 3, okutarakAl (4595 a): emre bağlı kartsız lot alınırken kayıt sessizce açılır ve cevapta söylenir; ikinci alışta yenisi açılmaz;
    // emirsiz ve hammadde dışı kart açmaz.
    await istasyonaKoy(hm2, a.id, '10');
    await istasyonaKoy(sarf, a.id, '10');
    const kod = await yerKodu(a.id);
    const al = (malzemeId: number, g: Record<string, unknown>) => istek<TeslimCevabi & Hata>('op_3620b', 'POST', '/stok/teslim-kutusu/okutarak-al',
      { kod: String(malzemeId), yerKodu: kod, istasyonId: b.id, partiId: null, statuId: null, miktar: '1', kaynakKimligi: randomUUID(), ...g });
    const lot2 = await lotu(hm2);
    const kartsizAl = await al(hm2, { partiId: lot2, uretimEmriId: e });
    assert.equal(kartsizAl.durum, 200, JSON.stringify(kartsizAl.govde));
    assert.deepEqual([kartsizAl.govde.teslim.uretimEmriId, kartsizAl.govde.acilanKartlar?.length, await kartSayisi(hm2), await teslimSayisi(hm2)], [e, 1, 1, 1]);
    const emirsizAl = await al(hm2, { partiId: lot2 });
    assert.equal(emirsizAl.durum, 200, JSON.stringify(emirsizAl.govde));
    const sarfAl = await al(sarf, { partiId: await lotu(sarf), uretimEmriId: e });
    assert.equal(sarfAl.durum, 200, JSON.stringify(sarfAl.govde));
    assert.equal(await kartSayisi(sarf), 0);
    const kartliAl = await al(hm2, { partiId: lot2, uretimEmriId: e });
    assert.equal(kartliAl.durum, 200, JSON.stringify(kartliAl.govde));
    assert.deepEqual([kartliAl.govde.teslim.uretimEmriId, kartliAl.govde.acilanKartlar, await kartSayisi(hm2)], [e, undefined, 1]);

    // Yol 4, istekKabulEt: aynı kural; emirsiz istek kart açmaz.
    await istasyonaKoy(hm3, a.id, '10');
    const lot3 = await lotu(hm3);
    const istekAc = async (g: Record<string, unknown>) => {
      const c = await istek<MalzemeIstegiCevabi & Hata>('op_3620b', 'POST', '/stok/malzeme-istekleri/ac',
        { malzemeId: hm3, miktar: '2', istasyonId: b.id, kaynakIstasyonId: a.id, not: null, kaynakKimligi: randomUUID(), ...g });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.istek;
    };
    const kabulEt = (i: MalzemeIstegiCevabi['istek']) => istek<MalzemeIstegiCevabi & Hata>('op_3620a', 'POST', `/stok/malzeme-istekleri/${i.id}/kabul-et`,
      { surum: i.surum, miktar: '2', partiId: lot3, kaynakKimligi: randomUUID() });
    const emirsizKabul = await kabulEt(await istekAc({ uretimEmriId: null }));
    assert.equal(emirsizKabul.durum, 200, JSON.stringify(emirsizKabul.govde));
    assert.equal(await kartSayisi(hm3), 0, 'emirsiz istek kart açmaz');
    const kartsizKabul = await kabulEt(await istekAc({ uretimEmriId: e }));
    assert.equal(kartsizKabul.durum, 200, JSON.stringify(kartsizKabul.govde));
    assert.deepEqual([kartsizKabul.govde.acilanKartlar?.length, await kartSayisi(hm3), await teslimSayisi(hm3)], [1, 1, 1]);
    const ikinciKabul = await kabulEt(await istekAc({ uretimEmriId: e }));
    assert.equal(ikinciKabul.durum, 200, JSON.stringify(ikinciKabul.govde));
    assert.deepEqual([ikinciKabul.govde.acilanKartlar, await kartSayisi(hm3)], [undefined, 1]);

    // Yol 2, istekTeslimEt: kart yoksa aynı işlemde açılır ve cevapta söylenir; varsa yeniden açılmaz; başka malzemenin kartı uyumsuz sayılır.
    await malKabul(hm, '30');
    const lot1 = await lotu(hm);
    const iste = async (g: Record<string, unknown>): Promise<MalzemeIstegiCevabi['istek']> => {
      const c = await istek<MalzemeIstegiCevabi & Hata>('op_3620i', 'POST', '/stok/malzeme-istekleri/ac',
        { malzemeId: hm, miktar: '3', istasyonId: null, not: null, kaynakKimligi: randomUUID(), ...g });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.istek;
    };
    const teslimEt = (i: MalzemeIstegiCevabi['istek'], g: Record<string, unknown> = {}) => istek<MalzemeIstegiCevabi & Hata>('depo', 'POST', `/stok/malzeme-istekleri/${i.id}/teslim-et`,
      { surum: i.surum, karsilanan: '3', kaynakKonumId: kabul, partiId: lot1, istasyonId: a.id, ...g });
    const uyumsuz = await teslimEt(await iste({ uretimEmriId: e }), { partiId: lot2 });
    assert.deepEqual([uyumsuz.durum, uyumsuz.govde.alan], [400, 'partiId'], JSON.stringify(uyumsuz.govde));
    assert.equal(await kartSayisi(hm), 0, 'uyumsuz teslimde kart açılmaz');
    const ilk = await teslimEt(await iste({ uretimEmriId: e }));
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.equal(ilk.govde.istek.durum, 'teslim');
    const acilan = malzemeIstegiCevabi.parse(ilk.govde).acilanKartlar;
    assert.equal(acilan?.length, 1, JSON.stringify(ilk.govde));
    const acilmis = await o().vt.tek<{ id: number; parti_id: number }>('SELECT id, parti_id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND malzeme_id = $2', [e, hm]);
    assert.deepEqual([acilan![0]!.id, acilmis!.parti_id, await kartSayisi(hm)], [acilmis!.id, lot1, 1]);
    assert.match(acilan![0]!.etiket, /-P\d+$/);
    const ikinci = await teslimEt(await iste({ uretimEmriId: e }));
    assert.equal(ikinci.durum, 200, JSON.stringify(ikinci.govde));
    assert.deepEqual([ikinci.govde.acilanKartlar, await kartSayisi(hm)], [undefined, 1], 'açık kart varsa yenisi açılmaz ve söylenmez');
    const emirsizIstek = await teslimEt(await iste({ uretimEmriId: null }));
    assert.equal(emirsizIstek.durum, 200, JSON.stringify(emirsizIstek.govde));
    assert.deepEqual([emirsizIstek.govde.acilanKartlar, await kartSayisi(hm)], [undefined, 1], 'emirsiz istek kart açmaz');

    // Kapalı emre alma, kart kapısından önce emir denetiminde reddedilir: kayıt açılmaz, teslim yazılmaz.
    await istasyonaKoy(hm2, a.id, '4');
    const yeniLot = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [hm2]))!.id;
    const oncekiTeslim = await teslimSayisi(hm2);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 0 WHERE id = $1", [e]);
    const kapaliAl = await al(hm2, { partiId: yeniLot, uretimEmriId: e });
    assert.deepEqual([kapaliAl.durum, kapaliAl.govde.alan], [400, 'uretimEmriId'], JSON.stringify(kapaliAl.govde));
    assert.deepEqual([await kartSayisi(hm2), await teslimSayisi(hm2)], [1, oncekiTeslim], 'kapalı emirde kayıt açılmaz, teslim yazılmaz');
  });
  test('633 b, 2931 a: emre bağlı lotsuz teslim pencere sormaz; lot bekleyen istisna kartı açılır, ikinci kez aynı kart', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde', 'kg')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`TI-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TIM-${a.id}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const { uretimEmriId: e } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, { projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: [{
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '2' }],
    }] }));
    const kabul = await kabulKonumu();
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, NULL, NULL, 10, now())', [hm, kabul]);
    const lotsuzKartlar = async () => o().vt.sorgu<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id IS NULL', [e]);
    type Onay = Hata & { kod: string; ayrinti?: { kartOnayi: { tur: string; kart: string | null } } };
    const teslim = (kartOnayi?: boolean) =>
      istek<TeslimCevabi & Onay>('depo', 'POST', '/stok/teslimler/gonder', { statuId: null, not: null, kaynakKimligi: randomUUID(), malzemeId: hm, miktar: '2', partiId: null, kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, uretimEmriId: e, ...(kartOnayi === undefined ? {} : { kartOnayi }) });
    const g = await teslim();
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const [k] = await lotsuzKartlar();
    assert.ok(k);
    assert.equal((await teslim()).durum, 200);
    assert.equal((await teslim(true)).durum, 200);
    assert.deepEqual((await lotsuzKartlar()).map((x) => x.id), [k.id]);
  });

  // 4213: Çalışma kurallarının Üretim Terminali satırları. Kipi yönetici ve üretim müdürü değiştirir (karar 3); "Sorarak geç"te operatör
  // kartsız başlatmayı gerekçeyle yapar (karar 4); otomatik istek kapalıyken başlatma istek açmaz (B10). Varsayılan bugünkü davranıştır.
  test('4213: terminal kuralları; kartsız başlatma "Sorarak geç" ve otomatik malzeme isteği kapalı', async () => {
    await malzemeYokSatiri('durdur');
    const [mm, hm] = [await kart('mamul'), await kart('hammadde')];
    const a = await istasyon();
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`T4213-${sira}`]))!.id;
    let m = 0;
    const makine = async () => (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`T4213M-${sira}-${++m}`, 'Tezgah', a.id]))!.id;
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    if (!kisiler.has('uretim_muduru_4213')) await kisiEkle('uretim_muduru_4213', 'uretim_muduru');
    if (!cerezler.has('yonetici')) {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerezler.set('yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    if (!kisiler.has('operator')) await kisiEkle('operator', 'operator');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const ac = async () => (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: mm, adet: 2, teslim: null, kaynakRotaRevizyonId: await revizyon(mm), isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tip, kaynak: { tur: 'makine', id: await makine() }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hm, miktar: '1' }],
      }],
    }))).uretimEmriId;
    const baslat = (kim: string, e: number, kart: { refakatPartisiId: number | null; gerekce: string | null } | undefined) =>
      uretim<Hata>(kim, (db, k) => emirBaslat(db, k, e, undefined, undefined, undefined, kart) as unknown as Promise<Hata>);
    const kurallar = async (kim: string) => {
      const c = await istek<TerminalKurallariCevabi>(kim, 'GET', '/uretim-emirleri/terminal-kurallari');
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return terminalKurallariCevabi.parse(c.govde);
    };
    const deger = (c: TerminalKurallariCevabi, anahtar: string) => c.ayarlar.find((x) => x.ayar.anahtar === anahtar)?.ayar.deger;
    const KARTSIZ = 'uretim-emirleri.terminal-kartsiz-baslatma';
    const OTOMATIK = 'uretim-emirleri.terminal-otomatik-malzeme-istegi';
    const yaz = (kim: string, anahtar: string, d: boolean | string, beklenen: boolean | string) =>
      istek<Hata>(kim, 'POST', `/uretim-emirleri/terminal-kurallari/${anahtar}/degistir`, { deger: d, beklenen });

    const ilk = await kurallar('operator');
    assert.deepEqual([deger(ilk, KARTSIZ), deger(ilk, OTOMATIK), ilk.yazabilir], ['gec', true, false], 'varsayılan Uyarır (4706); operatör yalnız okur');
    assert.equal((await yaz('operator', KARTSIZ, 'sor', 'gec')).durum, 403, 'operatör kipi değiştiremez');
    // 4273 madde 4: yazma yalnız yönetici; üretim müdürü görür.
    assert.equal((await kurallar('uretim_muduru_4213')).yazabilir, false);
    assert.equal((await yaz('uretim_muduru_4213', KARTSIZ, 'sor', 'gec')).durum, 403, 'üretim müdürü kipi değiştiremez');
    assert.equal((await kurallar('yonetici')).yazabilir, true);
    assert.equal((await yaz('yonetici', KARTSIZ, 'gevset', 'gec')).durum, 400, 'listede olmayan kip yazılmaz');
    assert.equal((await yaz('yonetici', KARTSIZ, 'sor', 'durdur')).durum, 409, 'ekranın gördüğü değer eskiyse yazılmaz');
    const genel = await istek<Hata>('uretim_muduru_4213', 'POST', `/ayarlar/${KARTSIZ}/degistir`, { deger: 'sor', beklenen: 'gec' });
    assert.ok(genel.durum === 403 || genel.durum === 409 || genel.durum === 404, `genel ayar ucu yazmaz: ${String(genel.durum)}`);

    await malKabul(hm, '1');
    try {
      const e1 = await ac();
      assert.equal((await yaz('yonetici', KARTSIZ, 'durdur', 'gec')).durum, 200);
      const durdur = await baslat('operator', e1, { refakatPartisiId: null, gerekce: 'Kart basılamadı' });
      assert.equal(durdur.durum, 403, 'Durdur kipinde operatör gerekçeyle başlatamaz');
      const sor = await yaz('yonetici', KARTSIZ, 'sor', 'durdur');
      assert.equal(sor.durum, 200, JSON.stringify(sor.govde));
      assert.equal(deger(await kurallar('operator'), KARTSIZ), 'sor');
      assert.equal((await baslat('operator', e1, { refakatPartisiId: null, gerekce: null })).durum, 409, 'Sorarak geçte de kartsız ve gerekçesiz başlamaz');
      assert.equal((await baslat('operator', e1, { refakatPartisiId: null, gerekce: '   ' })).durum, 400, 'gerekçe boş olamaz');
      const gecti = await baslat('operator', e1, { refakatPartisiId: null, gerekce: 'Kart basılamadı' });
      assert.equal(gecti.durum, 200, JSON.stringify(gecti.govde));
      const iz = await o().sahip.sorgu<{ kart: number | null; gerekce: string | null }>(
        'SELECT refakat_partisi_id AS kart, gerekce FROM stok_refakat_baslatma WHERE uretim_emri_id = $1', [e1]);
      assert.deepEqual(iz, [{ kart: null, gerekce: 'Kart basılamadı' }], 'gerekçe iz bırakır');
      const istekSayisi = async (e: number) => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_malzeme_istegi WHERE uretim_emri_id = $1', [e]))!.n;
      assert.equal(await istekSayisi(e1), 1, 'otomatik istek açıkken eksik girdiye istek açılır');

      assert.equal((await yaz('yonetici', OTOMATIK, false, true)).durum, 200);
      const e2 = await ac();
      const hazirlik = await istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e2, istasyonId: a.id });
      assert.equal(hazirlik.durum, 200, JSON.stringify(hazirlik.govde));
      assert.deepEqual([hazirlik.govde.hazir, hazirlik.govde.eksikler.map((x) => x.istek)], [false, [null]], 'kapalıyken eksik döner, istek açılmaz');
      const b2 = await baslat('operator', e2, { refakatPartisiId: null, gerekce: 'Kart basılamadı' });
      assert.equal(b2.durum, 200, JSON.stringify(b2.govde));
      assert.match((b2.govde as unknown as { uyari: string | null }).uyari ?? '', /^Malzeme eksik: .*İş başladı; malzeme istasyona gelmeden sayım yazılmaz\. Otomatik istek kapalı;/, 'uyarı istek açılmadığını söyler');
      assert.equal(await istekSayisi(e2), 0, 'kapalıyken başlatma istek açmaz');
      const sayim = await uretim('operator', (db, k) => emirSayim(db, k, e2, { tur: 'saglam', adet: 1 }));
      assert.equal(sayim.durum, 400, 'malzeme gelmeden sayım kuralı (3340) değişmez');
    } finally {
      const son = await kurallar('uretim_muduru_4213');
      if (deger(son, KARTSIZ) !== 'gec') await yaz('yonetici', KARTSIZ, 'gec', deger(son, KARTSIZ) as string);
      if (deger(son, OTOMATIK) !== true) await yaz('yonetici', OTOMATIK, true, false);
    }
    await malzemeYokSatiri(null);
  });
});
