import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { RefakatKartlariCevabi as ArkonKartlariCevabi } from '#paylasilan/sozlesme/arkon.ts';
import type { BekleyenlerCevabi, BulCevabi, KayitCiktiCevabi, YazdirCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { istasyonEtiketleriCevabi, istasyonSepetleriCevabi, malzemeIstegiCevabi, toplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { IstasyonSepetleriCevabi, OkutCozCevabi, Teslim, TeslimCevabi, ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { adimMatrisiCevabi, sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, isEmriKaynagiYaz, operatorTerminaliyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { adimCiktisiCozucusu, adimStatusuCozucusu, malzemeKartiHalleri, malzemeKartlari, teslimEtiketleri, uretimLotlarininEtiketleri } from './disari.ts';
import { elleBol, teslimGonder } from './servis.ts';
import { konumunAcikEtiketleri } from './servis/etiket-payi.ts';
import { payGeriKoy } from './servis/hatali-pay.ts';
import { lotunEmriniKilitle } from './servis/kol-emri.ts';
import { lotunSonSarfi, tuketenLot } from './sorgular.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';
import { HATALI_LOTLA_CALISILMAZ } from './uretim-lotu-kurallar.ts';

// 4706 D3 (KURGU G1-G12): üretim lotunun kâğıdı malzeme kartıdır. Bir lot, bir hareket, bir kâğıt: kartla giden teslimin ayrı etiketi
// beklemez, kâğıdı basılmış lot yeniden istenmez. Etiket Merkezi bağı test ön yüklemesinde kuruludur (araclar/kablolama-yukle.ts).
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku', 'etiket-merkezi.bas', 'sayfa.etiket-merkezi'],
  operator: ['stok.istek', 'etiket-merkezi.bas'],
};
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('stok: üretim lotunun malzeme kartı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let kabulYeri = 0;
  let hazirlikKonumu = 0;
  let projeId = 0;
  let tip = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(ad: string, rolKodu = ad): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    }));
    await giris(ad);
  }
  async function giris(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'mamul' | 'yarimamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['ULK-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ULK-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ulk-dnm-${sira}`, tur, sira, JSON.stringify({ id: `ulk-dnm-${sira}`, com: { ad: `ORN kart ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KIM${sira}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`KIS${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KMK${sira}`, 'Tezgah', ist]))!.id;
    return { id: ist, makine };
  }
  // İki adımlı rota: hammadde OP 10'da işlenir, parça OP 20'ye gider.
  async function emirAc(mm: number, girdiler: readonly number[], makineler: readonly number[], birim = '1'): Promise<number> {
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const revizyon = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]))!.id;
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mm, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: makineler.map((id, i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `Adım ${String(i + 1)}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: i === 0 ? girdiler.map((malzemeNo) => ({ malzemeNo, miktar: birim })) : [],
      })),
    }))).uretimEmriId;
  }
  const malKabul = async (malzemeId: number): Promise<{ id: number; lotNo: string }> => {
    const c = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar: '20' }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number; lotNo: string }>('SELECT id::int, lot_no AS "lotNo" FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!;
  };
  async function sahne() {
    const [mm, hm, a, b] = [await kart('mamul'), await kart('hammadde'), await istasyon(), await istasyon()];
    return { mm, hm, a, b, e: await emirAc(mm, [hm], [a.makine, b.makine]), lt: await malKabul(hm) };
  }
  type Sahne = Awaited<ReturnType<typeof sahne>>;
  // Hazırlık listesi depoda biter; kapanış cevabı doğan lotların kartlarını döner.
  async function hazirla(s: Sahne, miktar: string, istasyonId = s.a.id): Promise<NonNullable<ToplamaAyrintiCevabi['acilanKartlar']>> {
    const i = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: s.hm, miktar, istasyonId, uretimEmriId: s.e, not: null, kaynakKimligi: randomUUID() });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    const c = await istek('depo', 'POST', '/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler: [malzemeIstegiCevabi.parse(i.govde).istek.id], hedef: { konumId: hazirlikKonumu } });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const t = toplamaAyrintiCevabi.parse(c.govde);
    let surum = t.toplama.surum;
    for (const a of t.adimlar) {
      const x = await istek<ToplamaAyrintiCevabi>('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/adimlar/${a.id}/topla`, { surum });
      assert.equal(x.durum, 200, JSON.stringify(x.govde));
      surum = x.govde.toplama.surum;
    }
    const k = await istek('depo', 'POST', `/stok/toplamalar/${t.toplama.id}/kapat`, { surum, durum: 'bitti' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    return toplamaAyrintiCevabi.parse(k.govde).acilanKartlar ?? [];
  }
  const gonder = async (govde: Record<string, unknown>): Promise<TeslimCevabi> => {
    const c = await istek<TeslimCevabi>('depo', 'POST', '/stok/teslimler/gonder', { statuId: null, kaynakKimligi: randomUUID(), ...govde });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const al = async (t: Teslim, alinan: string) => {
    const c = await istek('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  // Emrin Basılacaklar'daki satırları: hangi tür, hangi kimlik.
  const bekleyen = async (e: number): Promise<string[]> => {
    const emirNo = (await o().vt.tek<{ no: string }>("SELECT emir_no AS no FROM uretim_emri WHERE id = $1", [e]))!.no;
    const c = await istek<BekleyenlerCevabi>('depo', 'GET', '/etiket-merkezi/bekleyenler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.bekleyenler.filter((b) => b.ayrinti.includes(emirNo)).map((b) => `${b.tur}:${String(b.id)}`).sort();
  };
  // 4711: aynı emrin hazırlık listesindeki kartları.
  const listedeki = async (e: number) => {
    const c = await istek('planlama_proje', 'GET', '/adimli-emirler/adim-matrisi');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return adimMatrisiCevabi.parse(c.govde).emirler.find((x) => x.emirId === e)!.malzemeKartlari;
  };
  const yazdir = (kim: string, tur: string, idler: number[], sablon = 'teslim-100x100') =>
    istek<YazdirCevabi & Hata>(kim, 'POST', `/etiket-merkezi/sablonlar/${sablon}/yazdir`, { adet: 1, kayit: { tur, idler } });
  const basilir = async (tur: string, idler: number[], sablon?: string) => {
    const c = await yazdir('depo', tur, idler, sablon);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const kartOku = async (id: number) => (await o().vt.tx((db) => malzemeKartlari(db, [id])))[0];

  before(async () => {
    ortam = await testVeritabaniKur('stok_malzeme_karti');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.ULKART', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ULK-TIP', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ULK-KAL', 'ORN kalite', 'KAL')");
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ULK-HN', 'ORN neden', 994)");
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      await ortam.sahip.sorgu("DELETE FROM rol_islemi WHERE rol_id = $1 AND islem LIKE '%etiket-merkezi%'", [r!.id]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    await giris('yonetici');
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol);
    await kisiEkle('sonraki', 'operator');
    await kisiEkle('baska', 'operator');
    await malKabulAlaniCiz(ortam.vt);
    kabulYeri = (await ortam.vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    hazirlikKonumu = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HZR', 'ORN hazirlik', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await akis(true);
  });
  after(async () => { await ortam?.kaldir(); });
  const akis = (acik: boolean) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', $1::jsonb, min(id) FROM kisi
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(acik)]);

  test('G1, G2, G3: hazırlık bitince kart döner ve bekler; kart alanları dolu; basılan lot teslimde ikinci kâğıt istemez', async () => {
    const s = await sahne();
    const [k, ...oteki] = await hazirla(s, '4');
    assert.deepEqual([k!.uretimLotu, oteki.length], [true, 0]);
    assert.match(k!.etiket, /^UL-\d{7}$/);
    assert.deepEqual(await bekleyen(s.e), [`malzeme-karti:${k!.id}`]);
    const m = (await kartOku(k!.id))!;
    assert.deepEqual([m.lotNo, m.miktar, m.malzemeTuru, m.statuAd, m.uretimEmriId], [k!.etiket, '4', 'hammadde', null, s.e]);
    assert.deepEqual(m.kaynak, { ad: 'ORN hazirlik', opNo: null, depo: true });
    assert.deepEqual([m.hedef.opNo, m.hedef.ad.startsWith('ORN istasyon')], [10, true], 'gideceği yer isteğin istasyonudur');
    assert.equal(m.gonderenAd, 'Deneme depo');
    const c = await istek<KayitCiktiCevabi>('depo', 'GET', `/etiket-merkezi/sablonlar/teslim-100x100/kayit-cikti?tur=malzeme-karti&id=${k!.id}&dil=zpl&dpi=203`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const yazilar = c.govde.onizleme.flatMap((x) => (x.tur === 'metin' ? x.satirlar : []));
    for (const y of ['MALZEME KARTI', k!.etiket, 'DEPO', 'OP 10', 'Hammadde', 'Deneme depo']) assert.ok(yazilar.includes(y), `${y}: ${JSON.stringify(yazilar)}`);
    assert.ok(c.govde.onizleme.some((x) => x.tur === 'kod' && x.veri.includes(`RP:${k!.id}`)), 'kod lotun kart kaydıdır');
    await basilir('malzeme-karti', [k!.id]);
    assert.deepEqual(await bekleyen(s.e), []);
    const t = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: s.a.id }, refakatPartisiId: k!.id })).teslim;
    assert.deepEqual(t.malzemeKarti, { id: k!.id, lotNo: k!.etiket, basili: true });
    assert.deepEqual(await bekleyen(s.e), [], 'teslim ayrı etiket istemez');
  });

  test('G4, G5, G11: hazırlıksız verişte lotun kartı bekler, teslim beklemez; Etiket Merkezi okuması olmayan operatör kartı basar', async () => {
    const s = await sahne();
    const t = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a.id }, uretimEmriId: s.e })).teslim;
    const k = t.malzemeKarti!;
    assert.equal(k.basili, false);
    assert.deepEqual(await bekleyen(s.e), [`malzeme-karti:${k.id}`], 'lot başına tek satır');
    const yolda = (await kartOku(k.id))!;
    assert.deepEqual([yolda.miktar, yolda.kaynak.depo, yolda.hedef.opNo], ['4.000', true, 10], 'yoldaki lotun kartı teslimin uçlarıdır');
    await al(t, '4');
    assert.deepEqual(await bekleyen(s.e), [`malzeme-karti:${k.id}`], 'lot alınınca basılmamış kart düşmez');
    const c = await yazdir('operator', 'malzeme-karti', [k.id]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await bekleyen(s.e), []);
    assert.equal((await yazdir('operator', 'lot', [s.lt.id], 'lot-100x100')).durum, 403, 'öteki etiketler okuma izni ister');
  });

  test('G6: OP 10 biter, parça OP 20\'ye gider: yeni kâğıt teslim etiketidir, lotun kartı olarak basılır', async () => {
    const s = await sahne();
    const statu = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10 sonrası', 'ulk-op10', '#2F6FDE', 'HM') RETURNING id"))!.id;
    adimStatusuCozucusu(async (_db, x) => (x.malzemeNo === s.mm && x.opNo === 10 ? statu : null));
    const ilk = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a.id }, uretimEmriId: s.e })).teslim;
    await al(ilk, '4');
    const lot = ilk.malzemeKarti!;
    await basilir('malzeme-karti', [lot.id]);
    const operator = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    await o().vt.tx((db) => emirBaslat(db, operator, s.e, undefined, undefined, undefined, { refakatPartisiId: lot.id, gerekce: null }));
    await o().vt.tx((db) => emirSayim(db, operator, s.e, sayimGovdesi.parse({ tur: 'saglam', adet: 4, refakatPartisiId: lot.id }), { ilkParca: 'gerekmez' }));
    const duran = (await kartOku(lot.id))!;
    assert.deepEqual([duran.miktar, duran.malzemeTuru, duran.statuAd, duran.kaynak.opNo, duran.hedef.opNo], ['4', 'hammadde', 'OP 10 sonrası', 10, 20], 'işlenmiş lotun kartı adımın statüsünü ve sonraki adımı yazar');
    const t = (await gonder({ malzemeId: s.hm, miktar: '4', statuId: statu, refakatPartisiId: lot.id, kaynak: { istasyonId: s.a.id }, hedef: { istasyonId: s.b.id }, uretimEmriId: s.e })).teslim;
    assert.equal(t.malzemeKarti, undefined, 'sonraki hareketin kâğıdı ayrıdır');
    assert.deepEqual(await bekleyen(s.e), [`teslim:${t.id}`]);
    const [e] = await o().vt.tx((db) => teslimEtiketleri(db, [t.id]));
    assert.deepEqual([e!.uretimLotu, e!.lotNo, e!.kaynak.opNo, e!.hedef.opNo], [true, lot.lotNo, 10, 20]);
    const c = await yazdir('operator', 'teslim', [t.id]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const yazilar = c.govde.sayfalar.flat().flatMap((x) => (x.tur === 'metin' ? x.satirlar : []));
    for (const y of ['MALZEME KARTI', lot.lotNo, 'OP 20', 'OP 10 sonrası', 'TESLİM NO', t.no]) assert.ok(yazilar.includes(y), `${y}: ${JSON.stringify(yazilar)}`);
    assert.deepEqual(await bekleyen(s.e), []);
  });

  test('işlenmemiş lot ikinci kez taşınınca kâğıdı teslim etiketidir; ilk teslim reddedilirse sonraki yine kartla gider', async () => {
    const s = await sahne();
    const ilk = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a.id }, uretimEmriId: s.e })).teslim;
    const lot = ilk.malzemeKarti!;
    const red = await istek('operator', 'POST', `/stok/teslimler/${ilk.id}/reddet`, { surum: ilk.surum, neden: 'ORN' });
    assert.equal(red.durum, 200, JSON.stringify(red.govde));
    const yeniden = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a.id }, refakatPartisiId: lot.id })).teslim;
    assert.deepEqual(yeniden.malzemeKarti, lot, 'reddedilen teslim lotun hareketi sayılmaz');
    await al(yeniden, '4');
    await basilir('malzeme-karti', [lot.id]);
    const iki = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { istasyonId: s.a.id }, hedef: { istasyonId: s.b.id }, refakatPartisiId: lot.id })).teslim;
    assert.equal(iki.malzemeKarti, undefined);
    assert.deepEqual(await bekleyen(s.e), [`teslim:${iki.id}`]);
  });

  test('4711: hazırlık listesi Basılacaklar ile aynı kartı söyler: bekleyen kaydıyla, basılan null; "Basılmayacak" ve başka emrin kartı yazılmaz', async () => {
    const [s, oteki] = [await sahne(), await sahne()];
    assert.deepEqual(await listedeki(s.e), [], 'lot doğmadan kart yoktur');
    const ilk = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a.id }, uretimEmriId: s.e })).teslim;
    const lot = ilk.malzemeKarti!;
    assert.deepEqual(await listedeki(s.e), [{ lotNo: lot.lotNo, basilacak: { tur: 'malzeme-karti', id: lot.id } }]);
    assert.deepEqual(await listedeki(oteki.e), []);
    await basilir('malzeme-karti', [lot.id]);
    assert.deepEqual(await listedeki(s.e), [{ lotNo: lot.lotNo, basilacak: null }]);
    const [atlanan] = await hazirla(oteki, '4');
    assert.deepEqual((await listedeki(oteki.e))!.map((k) => k.basilacak?.id), [atlanan!.id]);
    const x = await istek<Hata>('depo', 'POST', '/etiket-merkezi/bekleyenler/atla', { tur: 'malzeme-karti', idler: [atlanan!.id] });
    assert.equal(x.durum, 200, JSON.stringify(x.govde));
    assert.deepEqual(await listedeki(oteki.e), []);
  });

  test('4711: lotun refakat kartı basılırsa listede de basılıdır; refakat kartı "Basılmayacak" denirse listede ve Basılacaklar\'da yoktur', async () => {
    const [s, oteki] = [await sahne(), await sahne()];
    const [basilan] = await hazirla(s, '4');
    await basilir('refakat-partisi', [basilan!.id], 'refakat-100x150');
    assert.deepEqual(await listedeki(s.e), [{ lotNo: basilan!.etiket, basilacak: null }]);
    const [atlanan] = await hazirla(oteki, '4');
    const x = await istek<Hata>('depo', 'POST', '/etiket-merkezi/bekleyenler/atla', { tur: 'refakat-partisi', idler: [atlanan!.id] });
    assert.equal(x.durum, 200, JSON.stringify(x.govde));
    assert.deepEqual([await bekleyen(oteki.e), await listedeki(oteki.e)], [[], []]);
  });

  test('4711: ikinci hareketin kâğıdı listede teslim etiketidir; basılınca lot yine basılı görünür', async () => {
    const s = await sahne();
    const ilk = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a.id }, uretimEmriId: s.e })).teslim;
    await al(ilk, '4');
    const iki = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { istasyonId: s.a.id }, hedef: { istasyonId: s.b.id }, refakatPartisiId: ilk.malzemeKarti!.id })).teslim;
    assert.deepEqual(await bekleyen(s.e), [`teslim:${iki.id}`]);
    assert.deepEqual((await listedeki(s.e))!.map((k) => k.basilacak), [{ tur: 'teslim', id: iki.id }]);
    await basilir('teslim', [iki.id]);
    assert.deepEqual((await listedeki(s.e))!.map((k) => k.basilacak), [null]);
  });

  test('4711: kartı basılı lot yeniden taşınınca liste bekleyen teslim etiketini söyler; etiket "Basılmayacak" denirse kart yine basılıdır', async () => {
    const s = await sahne();
    const ilk = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a.id }, uretimEmriId: s.e })).teslim;
    await al(ilk, '4');
    await basilir('malzeme-karti', [ilk.malzemeKarti!.id]);
    const iki = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { istasyonId: s.a.id }, hedef: { istasyonId: s.b.id }, refakatPartisiId: ilk.malzemeKarti!.id })).teslim;
    assert.deepEqual(await bekleyen(s.e), [`teslim:${iki.id}`]);
    assert.deepEqual((await listedeki(s.e))!.map((k) => k.basilacak), [{ tur: 'teslim', id: iki.id }]);
    const x = await istek<Hata>('depo', 'POST', '/etiket-merkezi/bekleyenler/atla', { tur: 'teslim', idler: [iki.id] });
    assert.equal(x.durum, 200, JSON.stringify(x.govde));
    assert.deepEqual([await bekleyen(s.e), (await listedeki(s.e))!.map((k) => k.basilacak)], [[], [null]]);
  });

  test('G7: lotun bir kısmı verilince giden yeni lotun kartı ve adedi değişen kalanın kartı bekler', async () => {
    const s = await sahne();
    const [ust] = await hazirla(s, '5');
    await basilir('malzeme-karti', [ust!.id]);
    const t = (await gonder({ malzemeId: s.hm, miktar: '2', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: s.a.id }, refakatPartisiId: ust!.id })).teslim;
    assert.deepEqual([t.malzemeKarti!.lotNo, t.malzemeKarti!.basili], [`${ust!.etiket}-A`, false]);
    assert.deepEqual(await bekleyen(s.e), [`malzeme-karti:${ust!.id}`, `malzeme-karti:${t.malzemeKarti!.id}`].sort());
    assert.equal((await kartOku(ust!.id))!.miktar, '3', 'kalan adet');
  });

  test('G9: refakat kartı 100x150 basılırsa lotun kâğıdı var sayılır', async () => {
    const s = await sahne();
    const [k] = await hazirla(s, '4');
    await basilir('refakat-partisi', [k!.id], 'refakat-100x150');
    assert.deepEqual(await bekleyen(s.e), []);
    const t = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: s.a.id }, refakatPartisiId: k!.id })).teslim;
    assert.equal(t.malzemeKarti!.basili, true);
  });

  test('G10: ayar kapalıyken teslim etiketi bugünkü gibi bekler, malzeme kartı çıkmaz', async () => {
    const s = await sahne();
    await akis(false);
    try {
      const c = await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a.id }, uretimEmriId: s.e });
      assert.equal(c.teslim.malzemeKarti, undefined);
      assert.ok((c.acilanKartlar ?? []).every((k) => k.uretimLotu === undefined), 'numarasız kayıt kart basmaz');
      assert.deepEqual(await bekleyen(s.e), [`teslim:${c.teslim.id}`]);
      const y = await yazdir('depo', 'teslim', [c.teslim.id]);
      const yazilar = y.govde.sayfalar.flat().flatMap((x) => (x.tur === 'metin' ? x.satirlar : []));
      for (const m of ['MALZEME ETİKETİ', c.teslim.no, 'HAM MADDE LOTU', s.lt.lotNo]) assert.ok(yazilar.includes(m), `${m}: ${JSON.stringify(yazilar)}`);
      const numarasiz = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1', [s.e]))!.id;
      assert.notEqual((await yazdir('depo', 'malzeme-karti', [numarasiz])).durum, 200, 'numarasız kart malzeme kartı olarak basılmaz');
    } finally { await akis(true); }
  });

  test('G12: birleşmiş lotun kartı basılmaz; yeni lotun kartı bekler', async () => {
    const s = await sahne();
    const [ust] = await hazirla(s, '5');
    const bol = await istek<{ yeni: { id: number } } & Hata>('depo', 'POST', `/stok/uretim-lotlari/${ust!.id}/bol`, { miktar: '2' });
    assert.equal(bol.durum, 200, JSON.stringify(bol.govde));
    const c = await istek<{ yeni: { id: number } } & Hata>('depo', 'POST', '/stok/uretim-lotlari/birlestir', { lotIdler: [ust!.id, bol.govde.yeni.id] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await kartOku(ust!.id), undefined);
    assert.notEqual((await yazdir('depo', 'malzeme-karti', [ust!.id])).durum, 200);
    assert.deepEqual(await bekleyen(s.e), [`malzeme-karti:${c.govde.yeni.id}`]);
  });

  test('G12: iptal edilen lotun kartı basılmaz', async () => {
    const s = await sahne();
    const [k] = await hazirla(s, '4');
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_eden_kisi_id = $2, iptal_zamani = now() WHERE id = $1", [k!.id, kisiler.get('depo')]);
    assert.equal(await kartOku(k!.id), undefined);
    assert.notEqual((await yazdir('depo', 'malzeme-karti', [k!.id])).durum, 200);
  });

  // ---- Okutma (KURGU H1-H8) ------------------------------------------------------------------------------------------------
  const okut = async (kim: string, kod: string): Promise<OkutCozCevabi> => {
    const c = await istek<OkutCozCevabi>(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(kod)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const kartCevabi = (c: OkutCozCevabi) => {
    assert.ok(c.tur === 'malzeme' && c.refakat, `lot kartı bekleniyordu: ${JSON.stringify(c).slice(0, 300)}`);
    return { ...c, refakat: c.refakat };
  };
  const statuKur = async (mm: number): Promise<number> => {
    const statu = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10 sonrası', $1, '#2F6FDE', 'HM') RETURNING id", [`ulk-op10-${mm}`]))!.id;
    adimStatusuCozucusu(async (_db, x) => (x.malzemeNo === mm && x.opNo === 10 ? statu : null));
    return statu;
  };
  const operatorKisi = async () => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
  const basla = async (e: number, lotId: number) => { const k = await operatorKisi(); await o().vt.tx((db) => emirBaslat(db, k, e, undefined, undefined, undefined, { refakatPartisiId: lotId, gerekce: null })); };
  const say = async (e: number, lotId: number, adet: number) => {
    const k = await operatorKisi();
    await o().vt.tx((db) => emirSayim(db, k, e, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId: lotId }), { ilkParca: 'gerekmez' }));
  };
  const verVeAl = async (e: number, malzemeId: number, istasyonId: number, miktar = '4'): Promise<Teslim> => {
    const t = (await gonder({ malzemeId, miktar, kaynak: { konumId: kabulYeri }, hedef: { istasyonId }, uretimEmriId: e })).teslim;
    await al(t, miktar);
    return t;
  };

  test('G2: depodaki lotun sonraki adımı açık isteğin istasyonundan, istek yoksa rotanın ilk açık adımından gelir', async () => {
    const s = await sahne();
    const [istekli] = await hazirla(s, '4', s.b.id);
    assert.equal((await kartOku(istekli!.id))!.hedef.opNo, 20, 'istek OP 20 istasyonunundur');
    const iki = await sahne();
    const t = (await gonder({ malzemeId: iki.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: iki.b.id }, uretimEmriId: iki.e })).teslim;
    assert.equal((await kartOku(t.malzemeKarti!.id))!.hedef.opNo, 20);
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.id}/reddet`, { surum: t.surum, neden: 'ORN' })).durum, 200);
    assert.equal((await o().vt.sorgu('SELECT 1 FROM stok_malzeme_istegi WHERE uretim_emri_id = $1', [iki.e])).length, 0, 'emrin isteği yok');
    const geri = (await kartOku(t.malzemeKarti!.id))!;
    assert.deepEqual([geri.kaynak.depo, geri.hedef.opNo], [true, 10], 'reddedilen teslimin hedefi değil, rotanın ilk açık adımı');
  });

  test('4868 G1: cevabı gelmeyen teslim al ve reddet aynı istek kimliğiyle yinelenince ilk sonucu verir, ikinci kez yazmaz', async () => {
    const s = await sahne();
    const yolla = async () => (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.b.id }, uretimEmriId: s.e })).teslim;
    const hareket = async () => (await o().vt.sorgu('SELECT 1 FROM stok_hareketi WHERE malzeme_id = $1', [s.hm])).length;
    for (const [yol, govde, durum] of [['teslim-al', { alinan: '4' }, 'teslim'], ['reddet', { neden: 'ORN' }, 'red']] as const) {
      const t = await yolla(), kimlik = randomUUID();
      const yaz = () => istek<TeslimCevabi>('operator', 'POST', `/stok/teslimler/${t.id}/${yol}`, { surum: t.surum, ...govde }, kimlik);
      const ilk = await yaz(), sayi = await hareket(), tekrar = await yaz();
      assert.deepEqual([ilk.durum, ilk.govde.teslim.durum, tekrar], [200, durum, ilk], yol);
      assert.equal(await hareket(), sayi, yol);
    }
  });

  test('gönderen yalnız alınmış teslimden gelir: reddedilen teslimin göndereni karta yazılmaz', async () => {
    const s = await sahne();
    const [k] = await hazirla(s, '4');
    const yolla = async (): Promise<Teslim> => {
      const c = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', { statuId: null, kaynakKimligi: randomUUID(), malzemeId: s.hm, miktar: '4', kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: s.a.id }, refakatPartisiId: k!.id });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.teslim;
    };
    const ilk = await yolla();
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${ilk.id}/reddet`, { surum: ilk.surum, neden: 'ORN' })).durum, 200);
    assert.equal((await kartOku(k!.id))!.gonderenAd, 'Deneme depo', 'lotu açan');
    await al(await yolla(), '4');
    assert.equal((await kartOku(k!.id))!.gonderenAd, 'Deneme Yönetici', 'alınmış teslimin göndereni');
  });

  test('kartın adedi tek yerin ve tek adımın payıdır; işlenip bölünen lotun ilk teslimi kartla değil teslim etiketiyle gider', async () => {
    const ayri = await sahne();
    const [iki] = await hazirla(ayri, '4');
    const parti = (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1', [iki!.id]))!.id;
    const tasi = await istek<Hata>('depo', 'POST', '/stok/tasima', { malzemeId: ayri.hm, kaynakKonumId: hazirlikKonumu, partiId: parti, hedefKonumId: kabulYeri, miktar: '1' });
    assert.equal(tasi.durum, 200, JSON.stringify(tasi.govde));
    assert.equal((await kartOku(iki!.id))!.miktar, '3', 'başka yerdeki 1 adet toplanmaz');

    const s = await sahne();
    const statu = await statuKur(s.mm);
    const lot = (await verVeAl(s.e, s.hm, s.a.id)).malzemeKarti!;
    await basla(s.e, lot.id);
    await say(s.e, lot.id, 3);
    const yarim = (await kartOku(lot.id))!;
    assert.deepEqual([yarim.miktar, yarim.statuAd], ['1', null], 'işlenmiş 3 adet işlenmemiş kalana katılmaz');
    await say(s.e, lot.id, 1);
    const t = (await gonder({ malzemeId: s.hm, miktar: '2', statuId: statu, refakatPartisiId: lot.id, kaynak: { istasyonId: s.a.id }, hedef: { istasyonId: s.b.id }, uretimEmriId: s.e })).teslim;
    const giden = (await o().vt.tek<{ id: number; lot: string; onceki: number }>(
      `SELECT r.id, r.lot_no AS lot, (SELECT count(*)::int FROM stok_teslim ot JOIN stok_parti op ON op.id = ot.parti_id WHERE op.refakat_partisi_id = r.id AND ot.id < t.id) AS onceki
         FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE t.id = $1`, [t.id]))!;
    assert.deepEqual([giden.lot, giden.onceki], [`${lot.lotNo}-A`, 0], 'giden pay yeni lottur, daha önce hiç teslim edilmedi');
    assert.equal(t.malzemeKarti, undefined, 'işlenmiş parçanın kâğıdı teslim etiketidir');
    assert.ok((await bekleyen(s.e)).includes(`teslim:${t.id}`));
  });

  test('H15: kapsamı dışındaki kişi kartı okutunca iş açılmaz', async () => {
    const s = await sahne();
    const lot = (await verVeAl(s.e, s.hm, s.a.id)).malzemeKarti!;
    assert.equal(kartCevabi(await okut('operator', `RP:${lot.id}`)).anaEylem, 'isi-ac');
    // Kapsamı iş merkezi daraltır: kişinin yeri yalnız ikinci istasyonun merkezidir.
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) SELECT $1, is_merkezi_id FROM istasyon WHERE id = $2', [kisiler.get('baska'), s.b.id]);
    assert.equal(kartCevabi(await okut('baska', `RP:${lot.id}`)).anaEylem, 'teslim-et', 'lot başka istasyonda: iş açılmaz');
  });

  // ---- 4736: terminalin kart listesi (GET /arkon/refakat-kartlari) -----------------------------------------------------------
  const terminalKartlari = async (e: number, istasyonId: number) => {
    const kod = (await o().vt.tek<{ kod: string }>('SELECT kod FROM istasyon WHERE id = $1', [istasyonId]))!.kod;
    const c = await istek<ArkonKartlariCevabi & Hata>('yonetici', 'GET', `/arkon/refakat-kartlari?istasyon=${kod}&emirler=${e}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.kartlar.map((k) => ({ etiket: k.etiket, burada: k.istasyondaSatirVar, adet: k.adet, sayilan: k.sayilan, sinir: k.sinir }));
  };

  test('4736: emrin bütün malzemesini taşıyan lot bölününce iki lotun adedi ve sınırı bellidir', async () => {
    const s = await sahne();
    const [lot] = await hazirla(s, '10');
    const ver = async (miktar: string): Promise<void> => al((await gonder({ malzemeId: s.hm, miktar, kaynak: { konumId: hazirlikKonumu }, hedef: { istasyonId: s.a.id }, refakatPartisiId: lot!.id })).teslim, miktar);
    await ver('4');
    await ver('6');
    assert.deepEqual(await terminalKartlari(s.e, s.a.id), [
      { etiket: lot!.etiket, burada: true, adet: 6, sayilan: 0, sinir: 6 },
      { etiket: `${lot!.etiket}-A`, burada: true, adet: 4, sayilan: 0, sinir: 4 },
    ]);
    // Sunucu lotu sorar; terminal penceresini aynı listeden doldurur ve seçilen kartla başlar.
    const kisi = await operatorKisi();
    await assert.rejects(o().vt.tx((db) => emirBaslat(db, kisi, s.e, undefined, undefined, undefined, { refakatPartisiId: null, gerekce: null })), /Hangi lotla\?/);
    await basla(s.e, (await o().vt.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE lot_no = $1', [`${lot!.etiket}-A`]))!.id);
  });

  test('4736: işlenmemiş malzemeden ayrılan lotun adedi reçeteden okunur: adımların statüsü tanımlıyken de, taşınmayan malzemede de', async () => {
    const [mm, hm, yan, a, b] = [await kart('mamul'), await kart('hammadde'), await kart('hammadde'), await istasyon(), await istasyon()];
    const e = await emirAc(mm, [hm, yan], [a.makine, b.makine], '2');
    await statuKur(mm);
    await malKabul(hm); await malKabul(yan);
    for (const malzeme of [hm, yan]) {
      const lot = (await verVeAl(e, malzeme, a.id, '20')).malzemeKarti!;
      const bol = await istek<{ yeni: { id: number } } & Hata>('depo', 'POST', `/stok/uretim-lotlari/${lot.id}/bol`, { miktar: '6' });
      assert.equal(bol.durum, 200, JSON.stringify(bol.govde));
      assert.deepEqual((await terminalKartlari(e, a.id)).filter((k) => k.etiket.startsWith(lot.lotNo)), [
        { etiket: lot.lotNo, burada: true, adet: 7, sayilan: 0, sinir: 7 },
        { etiket: `${lot.lotNo}-A`, burada: true, adet: 3, sayilan: 0, sinir: 3 },
      ], 'parça başına 2: 20 birimden ayrılan 6, 3 adettir');
    }
  });

  test('4736: işlenmiş lottan ayrılan parçanın adedi o adımın parçasından okunur', async () => {
    const s = await sahne();
    const statu = await statuKur(s.mm);
    const lot = (await verVeAl(s.e, s.hm, s.a.id, '10')).malzemeKarti!;
    await basla(s.e, lot.id);
    await say(s.e, lot.id, 10);
    await al((await gonder({ malzemeId: s.hm, miktar: '3', statuId: statu, refakatPartisiId: lot.id, kaynak: { istasyonId: s.a.id }, hedef: { istasyonId: s.b.id }, uretimEmriId: s.e })).teslim, '3');
    assert.deepEqual(await terminalKartlari(s.e, s.b.id), [
      { etiket: lot.lotNo, burada: false, adet: 7, sayilan: 0, sinir: 7 },
      { etiket: `${lot.lotNo}-A`, burada: true, adet: 3, sayilan: 0, sinir: 3 },
    ]);
  });

  test('4736: emrin adedinden fazla malzemeyi taşıyan lot bölününce kalanda parça kalmasa da kartlar okunur', async () => {
    const s = await sahne();
    const lot = (await verVeAl(s.e, s.hm, s.a.id, '20')).malzemeKarti!;
    const bol = await istek<Hata>('depo', 'POST', `/stok/uretim-lotlari/${lot.id}/bol`, { miktar: '10' });
    assert.equal(bol.durum, 200, JSON.stringify(bol.govde));
    const l = await istek<Hata>('depo', 'GET', '/stok/refakat-kartlari?durum=acik');
    assert.equal(l.durum, 200, JSON.stringify(l.govde));
    assert.deepEqual((await terminalKartlari(s.e, s.a.id)).map((k) => [k.adet, k.sinir]), [[0, 0], [10, 10]]);
  });

  test('4736: bölünmüş lotun parçası emrin sonraki lotundan ikinci kez düşülmez; fazla malzemenin lotunda sınır uydurulmaz', async () => {
    const s = await sahne();
    const [lot] = await hazirla(s, '6');
    const bol = await istek<{ yeni: { id: number } } & Hata>('depo', 'POST', `/stok/uretim-lotlari/${lot!.id}/bol`, { miktar: '2' });
    assert.equal(bol.durum, 200, JSON.stringify(bol.govde));
    const adet = async (id: number) => (await o().vt.tek<{ adet: number | null }>('SELECT adet FROM stok_refakat_partisi WHERE id = $1', [id]))!.adet;
    assert.equal(await adet((await verVeAl(s.e, s.hm, s.a.id, '4')).malzemeKarti!.id), 4, 'emrin 10 adedinden 6\'sı ayrılmıştı');
    const fazla = (await verVeAl(s.e, s.hm, s.a.id, '2')).malzemeKarti!;
    assert.deepEqual((await terminalKartlari(s.e, s.a.id)).find((k) => k.etiket === fazla.lotNo), { etiket: fazla.lotNo, burada: true, adet: null, sayilan: 0, sinir: null });
  });

  // İkinci adımın operatörü: işi olan istasyon okutanın kendi istasyonudur.
  const yalniz = (istasyonId: number) => o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)", [kisiler.get('sonraki'), istasyonId]);

  // ---- 4753: rework'ten dönen lot (-W) ana emre katılınca ----------------------------------------------------------------
  // Üç adımlı rota; OP 20'de 2 parça hatalı ayrılıp rework'e gider, kol biter ve ana emre katılır. Kolun rework adımı ayrı istasyondadır.
  // anaAcik: ana emrin OP 20'si kol dönünce daha sürer (kolun OP 20'si ayrı istasyonda).
  async function koldanDonenLot(anaAcik = false) {
    const [mm, hm, a, b, c, r] = [await kart('mamul'), await kart('hammadde'), await istasyon(), await istasyon(), await istasyon(), await istasyon()];
    const statu = new Map<number, number>();
    for (const op of [10, 20]) {
      statu.set(op, (await o().sahip.tek<{ id: number }>(
        "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op} sonrası`, `ulk-kol-${op}-${mm}`]))!.id);
    }
    adimStatusuCozucusu(async (_db, x) => (x.malzemeNo === mm ? statu.get(Math.floor(x.opNo / 10) * 10) ?? null : null));
    const e = await emirAc(mm, [hm], [a.makine, b.makine, c.makine]);
    const lt = await malKabul(hm);
    const lot = (await verVeAl(e, hm, a.id, '10')).malzemeKarti!;
    const y = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('yonetici')!)))!;
    const k = await operatorKisi();
    const bitir = (id: number, adet: number) => o().vt.tx((db) => emirBitir(db, k, id, adet));
    await basla(e, lot.id);
    await bitir(e, 10);
    await al((await gonder({ malzemeId: hm, miktar: '10', statuId: statu.get(10), refakatPartisiId: lot.id, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id }, uretimEmriId: e })).teslim, '10');
    await basla(e, lot.id);
    await say(e, lot.id, 3);
    const h = await istek<{ kayitId: number; hedefEmir: { id: number } } & Hata>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'ULK-HN', adet: 2, refakatPartisiId: lot.id });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    const kol = h.govde.hedefEmir.id;
    await o().vt.tx((db) => hataliKarariVer(db, y, h.govde.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
    const lotu = async (ek: string) => (await o().vt.tek<{ id: number; etiket: string }>('SELECT id::int, lot_no AS etiket FROM stok_refakat_partisi WHERE lot_no = $1', [`${lot.lotNo}-${ek}`]))!;
    const [w, ana] = [await lotu('W1'), await lotu('A')];
    for (const i of await o().vt.sorgu<{ id: number; op: number }>("SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [kol])) {
      await o().vt.tx((db) => isEmriKaynagiYaz(db, y, i.id, { tur: 'makine', id: i.op === 20 && !anaAcik ? b.makine : r.makine }));
    }
    const durum = async (id: number) => (await o().vt.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [id]))!.d;
    if (anaAcik) await al((await gonder({ malzemeId: hm, miktar: '2', statuId: statu.get(10), refakatPartisiId: w.id, kaynak: { istasyonId: b.id }, hedef: { istasyonId: r.id }, uretimEmriId: kol })).teslim, '2');
    else await bitir(e, 8);
    for (let i = 0; i < 4 && (await durum(kol)) !== 'iptal'; i += 1) { await basla(kol, w.id); await bitir(kol, 2); }
    assert.equal(await durum(kol), 'iptal', 'kol ana emre katıldı');
    return { mm, hm, a, b, c, e, kol, lt, lot, w, ana, bitir, s20: statu.get(20)!, op30: (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [e]))!.id };
  }
  const sepetler = async (istasyonId: number, e: number) => {
    const c = await istek<IstasyonSepetleriCevabi & Hata>('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${istasyonId}&uretimEmriId=${e}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const cevir = (l: IstasyonSepetleriCevabi['cikan']) => l.map((x) => [x.partiEtiketi!.split(' ')[0], Number(x.miktar), x.sonraki?.opNo ?? null, x.uretimEmriId]);
    return { cikan: cevir(c.govde.cikan), bekleyen: cevir(c.govde.gelen.bekleyen), yolda: c.govde.gelen.yolda.map((x) => Number(x.miktar)) };
  };
  type KolSahnesi = Awaited<ReturnType<typeof koldanDonenLot>>;
  const lotGonder = (x: KolSahnesi, lotId: number, miktar: string, ek: Record<string, unknown> = { uretimEmriId: x.e }) =>
    gonder({ malzemeId: x.hm, miktar, statuId: x.s20, refakatPartisiId: lotId, kaynak: { istasyonId: x.b.id }, hedef: { istasyonId: x.c.id }, ...ek });
  const lotStogu = async (x: KolSahnesi, lotIdler = [x.w.id, x.ana.id]) => (await o().vt.sorgu<{ lot: string; konum: number; m: number }>(
    `SELECT r.lot_no AS lot, k.istasyon_id AS konum, b.miktar::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
       JOIN stok_konum k ON k.id = b.konum_id WHERE r.id = ANY($1::int[]) AND b.malzeme_id = $2 AND b.miktar <> 0 ORDER BY 1, 2`, [lotIdler, x.hm])).map((r) => [r.lot, r.konum, r.m]);
  // Sonraki istasyonda duran, hiçbir emre ayrılmamış aynı parça.
  const ayrilmamisKoy = (x: KolSahnesi, miktar: number) =>
    o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) SELECT $1, id, $3, $4, $5, now() FROM stok_konum WHERE istasyon_id = $2", [x.hm, x.c.id, x.lt.id, x.s20, miktar]);
  const ayrilmamis = async (x: KolSahnesi) => (await o().vt.tek<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.parti_id = $1 AND b.statu_id = $2 AND k.istasyon_id = $3', [x.lt.id, x.s20, x.c.id]))!.m;

  test('4750 ve 4753 birlikte: emre katılmış kolun -W lotuyla çalışılır, hatalı lotuyla çalışılmaz', async () => {
    const x = await koldanDonenLot();
    const satirlar = [[x.ana.etiket, 8, 30, x.e], [x.w.etiket, 2, 30, x.e]];
    assert.deepEqual((await sepetler(x.c.id, x.e)).bekleyen, satirlar);
    await al((await lotGonder(x, x.w.id, '2')).teslim, '2');
    // Lotların ayrıldığı mal kabul lotu da istasyonda.
    await ayrilmamisKoy(x, 1);
    const hatali = (await o().vt.tek<{ id: number; etiket: string }>('SELECT id::int, lot_no AS etiket FROM stok_refakat_partisi WHERE lot_no = $1', [`${x.lot.lotNo}-H`]))!;
    const burada = (await terminalKartlari(x.e, x.c.id)).filter((k) => k.burada).map((k) => k.etiket);
    assert.deepEqual([burada.includes(x.w.etiket), burada.includes(hatali.etiket)], [true, false]);
    const ret = HATALI_LOTLA_CALISILMAZ('rework');
    await assert.rejects(basla(x.e, hatali.id), (h: Error) => { assert.ok(h.message.includes(ret), h.message); return true; });
    await basla(x.e, x.w.id);
    await assert.rejects(say(x.e, hatali.id, 1), (h: Error) => { assert.ok(h.message.includes(ret), h.message); return true; });
    await say(x.e, x.w.id, 2);
    assert.deepEqual([await lotStogu(x), await ayrilmamis(x)], [[[x.ana.etiket, x.b.id, 8]], 1], 'yalnız dönen lot düştü');
  });

  test('4750 ve 4753 birlikte: kol dönmüşken ana emrin işlenmemiş hammaddesi ilk istasyonda durur, sonraki istasyonun sepetine girmez', async () => {
    const x = await koldanDonenLot(true);
    await verVeAl(x.e, x.hm, x.a.id, '3');
    assert.deepEqual((await sepetler(x.a.id, x.e)).cikan.map((s) => s[1]), [3], 'ham ilk istasyondadır');
    assert.deepEqual((await sepetler(x.b.id, x.e)).bekleyen, []);
  });

  test("4753: koldan dönen lot ana emrin Çıkan'ında, sonraki istasyonun Gelen'inde ve iki istasyonun kart listesindedir", async () => {
    const x = await koldanDonenLot();
    const satirlar = [[x.ana.etiket, 8, 30, x.e], [x.w.etiket, 2, 30, x.e]];
    assert.deepEqual((await sepetler(x.b.id, x.e)).cikan, satirlar);
    assert.deepEqual((await sepetler(x.c.id, x.e)).bekleyen, satirlar);
    assert.deepEqual((await sepetler(x.b.id, x.kol)).cikan, [[x.w.etiket, 2, 30, x.e]], 'kolun ekranı kendi parçasını katıldığı emrin adıyla görür');
    const w = (l: Awaited<ReturnType<typeof terminalKartlari>>) => l.find((k) => k.etiket === x.w.etiket);
    assert.deepEqual(w(await terminalKartlari(x.e, x.b.id)), { etiket: x.w.etiket, burada: true, adet: 2, sayilan: 0, sinir: 2 });
    assert.deepEqual(w(await terminalKartlari(x.e, x.c.id)), { etiket: x.w.etiket, burada: false, adet: 2, sayilan: 0, sinir: 2 });
  });

  test('4753: koldan dönen lot kartıyla ana emir adına teslim edilir, alınır, işi başlatır ve sayım ondan düşer', async () => {
    const x = await koldanDonenLot();
    await yalniz(x.c.id);
    const kart = kartCevabi(await okut('sonraki', `RP:${x.w.id}`));
    assert.deepEqual([kart.refakat!.uretimEmriId, kart.kartEmri?.uretimEmriId], [x.e, x.e]);
    const basilan = (await kartOku(x.w.id))!;
    assert.deepEqual([basilan.uretimEmriId, basilan.miktar, basilan.hedef.opNo], [x.e, '2', 30], 'kâğıtta ana emrin sonraki adımı yazar');
    assert.equal((await istek('depo', 'GET', `/stok/refakat-partileri/${x.w.id}/kart`)).durum, 200, 'kapanmış kolun kartı değil, süren emrin kartıdır');
    const t = (await lotGonder(x, x.w.id, '2')).teslim;
    assert.equal(t.uretimEmriId, x.e);
    assert.deepEqual((await sepetler(x.c.id, x.e)).yolda, [2]);
    assert.equal(kartCevabi(await okut('sonraki', `RP:${x.w.id}`)).gelenler?.length, 1, 'alan kişi kartı okutup alır');
    await al(t, '2');
    const y = kartCevabi(await okut('sonraki', `RP:${x.w.id}`));
    assert.deepEqual([y.anaEylem, y.kartEmri?.hedefAdimlar], ['isi-ac', [x.op30]]);
    await basla(x.e, x.w.id);
    await say(x.e, x.w.id, 2);
    assert.deepEqual(await lotStogu(x), [[x.ana.etiket, x.b.id, 8]], 'yalnız -W1 düştü');
    assert.deepEqual((await terminalKartlari(x.e, x.c.id)).find((k) => k.etiket === x.w.etiket), { etiket: x.w.etiket, burada: true, adet: 2, sayilan: 2, sinir: 2 }, 'çıkan ürün lotun kartında durur');
  });

  test('4753: gövdede kolun emri yazılı ya da emir boşsa da teslim ana emrindir; bir kısmı giderse kalan lotta kalır; başka emir reddedilir', async () => {
    const x = await koldanDonenLot();
    const baska = await sahne();
    const red = await istek<Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      statuId: x.s20, kaynakKimligi: randomUUID(), malzemeId: x.hm, miktar: '1', refakatPartisiId: x.w.id, kaynak: { istasyonId: x.b.id }, hedef: { istasyonId: x.c.id }, uretimEmriId: baska.e,
    });
    assert.deepEqual([red.durum, red.govde.mesaj], [400, 'Emir malzeme kartındakiyle aynı değil.']);
    const bir = (await lotGonder(x, x.w.id, '1', { uretimEmriId: x.kol })).teslim;
    assert.equal(bir.uretimEmriId, x.e);
    await al(bir, '1');
    assert.equal((await lotGonder(x, x.w.id, '1', {})).teslim.uretimEmriId, x.e);
    const bolunen = (await o().vt.tek<{ id: number }>('SELECT p.refakat_partisi_id AS id FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id WHERE t.id = $1', [bir.id]))!.id;
    assert.notEqual(bolunen, x.w.id);
    assert.equal(kartCevabi(await okut('operator', `RP:${bolunen}`)).refakat!.uretimEmriId, x.e, 'bölünen parça da ana emirde sürer');
  });

  test('4753: parça teslim edilmeden sayılırsa emrin önceki istasyondaki kendi lotu düşer, istasyondaki ayrılmamış parça kalır', async () => {
    const x = await koldanDonenLot();
    await al((await lotGonder(x, x.ana.id, '8')).teslim, '8');
    await ayrilmamisKoy(x, 2);
    await basla(x.e, x.ana.id);
    await say(x.e, x.ana.id, 8);
    assert.deepEqual(await lotStogu(x), [[x.w.etiket, x.b.id, 2]], 'istasyondaki kendi parçası önce');
    await say(x.e, x.ana.id, 2);
    assert.deepEqual([await lotStogu(x), await ayrilmamis(x)], [[], 2]);
  });

  test('4753: yola çıkan kendi lotu önceki istasyondan düşmez; ayrılmamış parça o zaman kullanılır', async () => {
    const x = await koldanDonenLot();
    await al((await lotGonder(x, x.ana.id, '8')).teslim, '8');
    await ayrilmamisKoy(x, 2);
    await lotGonder(x, x.w.id, '2');
    await basla(x.e, x.ana.id);
    await say(x.e, x.ana.id, 10);
    assert.deepEqual([await lotStogu(x), await ayrilmamis(x)], [[[x.w.etiket, x.b.id, 2]], 0]);
  });

  // 4742 sırası dönen lotta da geçerlidir: stok işlemi lottan önce ana emri kilitler. Komutlar uçtaki yineleme olmadan koşar.
  for (const ad of ['kısmi gönderme', 'elle bölme'] as const) test(`4753 kilit sırası: koldan dönen lotun ${ad} işlemi lotu beklerken ana emrin sayımı gelir; ikisi de yazılır`, async () => {
    const x = await koldanDonenLot();
    await al((await lotGonder(x, x.ana.id, '8')).teslim, '8');
    await basla(x.e, x.ana.id);
    const depo = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('depo')!)))!;
    let isler: Promise<unknown[]> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_refakat_partisi WHERE id = $1 FOR UPDATE', [x.w.id]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const stok = o().vt.tx(async (t): Promise<unknown> => (ad === 'elle bölme' ? elleBol(t, depo.id, x.w.id, { miktar: '1', malzemeId: x.hm }) : teslimGonder(t, depo, {
        malzemeId: x.hm, miktar: '1', statuId: x.s20, kaynak: { istasyonId: x.b.id }, hedef: { istasyonId: x.c.id }, refakatPartisiId: x.w.id, uretimEmriId: x.e, kaynakKimligi: randomUUID(),
      }))).then(() => 'yazıldı', String);
      await kilitteBekleyenler(o().sahip, pid, 1);
      const sayim = say(x.e, x.w.id, 1).then(() => 'yazıldı', String);
      isler = Promise.all([stok, sayim]);
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    assert.deepEqual(await isler, ['yazıldı', 'yazıldı']);
    assert.equal((await lotStogu(x, [x.w.id])).reduce((t, r) => t + Number(r[2]), 0), 0, 'lot 2: biri ayrıldı, biri sayıldı');
  });

  test('4753 kilit sırası: önce ana emir, sonra kol; kol o sırada katılıyorsa katıldığı emir de kilitlenir', async () => {
    const x = await koldanDonenLot();
    const lot = { uretimEmriId: x.kol, uretimLotNo: x.w.etiket };
    const bosMu = (id: number) => o().sahip.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE NOWAIT', [id]).then(() => true, (h: { code?: string }) => { assert.equal(h.code, '55P03'); return false; });
    // Verilen emir tutulurken kilitler istenir; beklerken ve kilitler alındıktan sonra iki emrin boş olup olmadığı döner.
    const olc = async (tutulan: number, once: string | null) => {
      let is: Promise<boolean[]> | undefined;
      let beklerken = false;
      await o().vt.tx(async (db) => {
        await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [tutulan]);
        const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
        is = o().vt.tx(async (t) => { await lotunEmriniKilitle(t, lot); return [await bosMu(x.e), await bosMu(x.kol)]; });
        await kilitteBekleyenler(o().sahip, pid, 1);
        beklerken = await bosMu(tutulan === x.e ? x.kol : x.e);
        if (once !== null) await db.sorgu(once, [x.kol, x.e]);
      });
      return [beklerken, await is];
    };
    assert.deepEqual(await olc(x.e, null), [true, [false, false]], 'ana emri beklerken kol tutulmaz');
    await o().sahip.sorgu('UPDATE uretim_emri SET birlestigi_emir_id = NULL WHERE id = $1', [x.kol]);
    assert.deepEqual(await olc(x.kol, 'UPDATE uretim_emri SET birlestigi_emir_id = $2 WHERE id = $1'), [true, [false, false]], 'kol beklenirken katıldı');
  });

  test('4753: sonraki istasyon koldan dönen lotu sepetten çeker ya da okutarak alır; teslim ana emrindir, etiketi işi o lotla başlatır', async () => {
    const x = await koldanDonenLot();
    const parti = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [x.w.id, x.hm]))!.id;
    const ortak = { istasyonId: x.c.id, partiId: parti, statuId: x.s20, miktar: '1', uretimEmriId: x.e };
    const cek = await istek<TeslimCevabi & Hata>('operator', 'POST', '/stok/teslim-kutusu/sepet/cek', { ...ortak, malzemeId: x.hm, kaynakIstasyonId: x.b.id, kaynakKimligi: randomUUID() });
    assert.equal(cek.durum, 200, JSON.stringify(cek.govde));
    const yer = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE istasyon_id = $1', [x.b.id]))!.kod;
    const oku = await istek<TeslimCevabi & Hata>('operator', 'POST', '/stok/teslim-kutusu/okutarak-al', { ...ortak, kod: `LOT:${x.w.etiket}`, yerKodu: yer, kaynakKimligi: randomUUID() });
    assert.equal(oku.durum, 200, JSON.stringify(oku.govde));
    assert.deepEqual([cek.govde.teslim.uretimEmriId, oku.govde.teslim.uretimEmriId], [x.e, x.e]);
    assert.deepEqual((await sepetler(x.b.id, x.e)).cikan, [[x.ana.etiket, 8, 30, x.e]]);
    const k = await istek<{ refakatPartisiId: number } & Hata>('operator', 'GET', `/stok/teslimler/baslatma-karti?kod=${encodeURIComponent(`TS:${cek.govde.teslim.id}`)}&uretimEmriId=${x.e}&isEmriId=${x.op30}`);
    assert.deepEqual([k.durum, k.govde.refakatPartisiId], [200, x.w.id], JSON.stringify(k.govde));
  });

  test('4753: sonraki istasyonun isteği koldan dönen lotla karşılanır; başka emrin isteği karşılanmaz', async () => {
    const x = await koldanDonenLot();
    const baska = await sahne();
    const parti = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2', [x.w.id, x.hm]))!.id;
    const karsila = async (e: number) => {
      const i = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: x.hm, miktar: '2', istasyonId: x.c.id, kaynakIstasyonId: x.b.id, uretimEmriId: e, not: null, kaynakKimligi: randomUUID() });
      assert.equal(i.durum, 200, JSON.stringify(i.govde));
      const acilan = malzemeIstegiCevabi.parse(i.govde).istek;
      return istek<Hata>('yonetici', 'POST', `/stok/malzeme-istekleri/${acilan.id}/kabul-et`, { surum: acilan.surum, miktar: '2', partiId: parti, statuId: x.s20, kaynakKimligi: randomUUID() });
    };
    const red = await karsila(baska.e);
    assert.deepEqual([red.durum, red.govde.mesaj], [400, 'Bu parti başka bir emrin; isteğe gönderilmez.']);
    const c = await karsila(x.e);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await sepetler(x.c.id, x.e)).yolda, [2]);
  });

  test('4753: ana emrin adımı sürerken dönen lot o adımda yeniden sayılmaz, sonraki istasyona gönderilebilir', async () => {
    const x = await koldanDonenLot(true);
    const w = (await terminalKartlari(x.e, x.b.id)).find((k) => k.etiket === x.w.etiket);
    assert.deepEqual(w, { etiket: x.w.etiket, burada: false, adet: 2, sayilan: 0, sinir: 0 }, 'o adımı kolda geçti');
    const r = (await o().vt.tek<{ id: number }>('SELECT k.istasyon_id AS id FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id AND b.miktar > 0 JOIN stok_konum k ON k.id = b.konum_id WHERE p.refakat_partisi_id = $1', [x.w.id]))!.id;
    assert.equal((await lotGonder(x, x.w.id, '2', { kaynak: { istasyonId: r }, uretimEmriId: x.e })).teslim.uretimEmriId, x.e);
  });

  test('4753: malzeme kartları listesinde ve kart izinde koldan dönen lot süren emriyle görünür', async () => {
    const x = await koldanDonenLot();
    const l = await istek<{ kartlar: { refakat: { id: number; uretimEmriId: number }; emir: string }[] }>('depo', 'GET', '/stok/refakat-kartlari?durum=acik');
    const k = l.govde.kartlar.find((s) => s.refakat.id === x.w.id)!;
    assert.deepEqual([k.refakat.uretimEmriId, k.emir], [x.e, 'tamam']);
    const iz = await istek<{ refakat: { uretimEmriId: number } }>('depo', 'GET', `/stok/refakat-partileri/${x.w.id}/iz`);
    assert.equal(iz.govde.refakat.uretimEmriId, x.e, JSON.stringify(iz.govde));
  });

  test('4753: ilk adımda lotun kendi malzemesi, ayrıldığı mal kabul lotunun istasyondaki kalanından önce düşer', async () => {
    const s = await sahne();
    const lot = (await verVeAl(s.e, s.hm, s.a.id, '4')).malzemeKarti!;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) SELECT $1, id, $3, 3, now() - interval '1 day' FROM stok_konum WHERE istasyon_id = $2", [s.hm, s.a.id, s.lt.id]);
    await basla(s.e, lot.id);
    await say(s.e, lot.id, 4);
    const kalan = await o().vt.tek<{ m: number }>('SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.parti_id = $1 AND b.statu_id IS NULL AND k.istasyon_id = $2', [s.lt.id, s.a.id]);
    assert.equal(kalan!.m, 3);
  });

  test('4753: ana emre katılmış kol geri alınmaz', async () => {
    const x = await koldanDonenLot();
    await al((await lotGonder(x, x.w.id, '2')).teslim, '2');
    const surum = async (id: number) => (await o().vt.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [id]))!.s;
    const c = await istek<Hata>('yonetici', 'POST', `/adimli-emirler/${x.e}/birlestir`, { kaynakEmirId: x.kol, surum: await surum(x.e), kaynakSurum: await surum(x.kol) });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
  });


  test('H1, H4: parça ilerleyince ilk teslimin etiketi lotun kartı gibi açılır; ilerlememiş ve yoldaki etiket bugünkü gibi', async () => {
    const s = await sahne();
    const statu = await statuKur(s.mm);
    const t = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a.id }, uretimEmriId: s.e })).teslim;
    const lot = t.malzemeKarti!;
    const yolda = await okut('operator', `TS:${t.id}`);
    assert.deepEqual([yolda.tur, yolda.tur === 'teslim' && yolda.eylem], ['teslim', 'teslim-al']);
    const gonderen = await okut('depo', `TS:${t.id}`);
    assert.equal(gonderen.tur === 'teslim' && gonderen.eylem, 'gonderdin');
    await al(t, '4');
    const alinmis = await okut('operator', `TS:${t.id}`);
    assert.equal(alinmis.tur === 'teslim' && alinmis.eylem, 'isi-ac');
    await basla(s.e, lot.id);
    await say(s.e, lot.id, 4);
    const iki = (await gonder({ malzemeId: s.hm, miktar: '4', statuId: statu, refakatPartisiId: lot.id, kaynak: { istasyonId: s.a.id }, hedef: { istasyonId: s.b.id }, uretimEmriId: s.e })).teslim;
    const eski = kartCevabi(await okut('operator', `TS:${t.id}`));
    assert.deepEqual([eski.refakat.id, eski.refakat.etiket, eski.gelenler?.map((x) => x.id), eski.anaEylem], [lot.id, lot.lotNo, [iki.id], 'teslim-al'], 'sonraki teslim karttan alınır');
    assert.deepEqual(eski, await okut('operator', `RP:${lot.id}`), 'etiket ve kart aynı cevabı verir');
    await al(iki, '4');
    await yalniz(s.b.id);
    const varinca = kartCevabi(await okut('sonraki', `TS:${t.id}`));
    assert.deepEqual([varinca.anaEylem, varinca.kartSatirlari?.map((x) => x.istasyonId)], ['isi-ac', [s.b.id]], 'lotun güncel yeri OP 20');
    assert.equal(varinca.kartEmri?.adimlar.find((x) => x.isEmriId === varinca.kartEmri!.hedefAdimlar[0])?.opNo, 20, 'hedef adım OP 20');
    const depoda = kartCevabi(await okut('depo', `TS:${t.id}`));
    assert.equal(depoda.stok?.tur, 'lot', 'stok özeti etiketin değil lotundur');
    assert.equal(depoda.lotSecenekleri?.isEmri.metin.includes('stoğu yok'), false, 'parça başka istasyondayken "stoğu yok" denmez');
  });

  test('H2, H3: reddedilen teslimin etiketi lotu gösterir; numarasız kartın eski etiketi ve iptal lot bugünkü iletide kalır', async () => {
    const s = await sahne();
    const t = (await gonder({ malzemeId: s.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: s.a.id }, uretimEmriId: s.e })).teslim;
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.id}/reddet`, { surum: t.surum, neden: 'ORN' })).durum, 200);
    assert.equal(kartCevabi(await okut('depo', `TS:${t.id}`)).refakat.id, t.malzemeKarti!.id);
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_eden_kisi_id = $2, iptal_zamani = now() WHERE id = $1", [t.malzemeKarti!.id, kisiler.get('depo')]);
    const iptal = await okut('depo', `TS:${t.id}`);
    assert.equal(iptal.tur === 'teslim' && iptal.eylem, 'kapandi');
    const eski = await sahne();
    await akis(false);
    try {
      const n = (await gonder({ malzemeId: eski.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: eski.a.id }, uretimEmriId: eski.e })).teslim;
      assert.equal((await istek('operator', 'POST', `/stok/teslimler/${n.id}/reddet`, { surum: n.surum, neden: 'ORN' })).durum, 200);
      const c = await okut('depo', `TS:${n.id}`);
      assert.equal(c.tur === 'teslim' && c.eylem, 'kapandi');
    } finally { await akis(true); }
  });

  test('H5, H6, H7, H8: iki malzemeli emirde biten ikinci malzemenin kartı parçanın lotunu açar; kalanı varsa ve sayım geri alınınca kendini', async () => {
    const [mm, hm, yan, a, b] = [await kart('mamul'), await kart('hammadde'), await kart('hammadde'), await istasyon(), await istasyon()];
    const e = await emirAc(mm, [hm, yan], [a.makine, b.makine]);
    await malKabul(hm); await malKabul(yan);
    const statu = await statuKur(mm);
    const tasinan = (await verVeAl(e, hm, a.id)).malzemeKarti!;
    const ikinci = (await verVeAl(e, yan, a.id)).malzemeKarti!;
    await basla(e, tasinan.id);
    await say(e, tasinan.id, 3);
    const kismi = kartCevabi(await okut('operator', `RP:${ikinci.id}`));
    assert.deepEqual([kismi.refakat.id, kismi.kartSatirlari?.map((x) => Number(x.miktar))], [ikinci.id, [1]], 'kalanı olan kart kendini gösterir');
    await say(e, tasinan.id, 1);
    assert.equal(kartCevabi(await okut('operator', `RP:${ikinci.id}`)).refakat.id, tasinan.id, 'biten malzeme parçanın lotuna götürür');
    await say(e, tasinan.id, -4);
    const geri = kartCevabi(await okut('operator', `RP:${ikinci.id}`));
    assert.deepEqual([geri.refakat.id, geri.kartSatirlari?.map((x) => Number(x.miktar))], [ikinci.id, [4]], 'sayım geri alınınca malzeme yine kendi kartında');
    assert.equal(await tuketenLot(o().vt, ikinci.id), null, 'geri alınan bağ sayılmaz');
    assert.equal(await lotunSonSarfi(o().vt, ikinci.id), null, 'geri alınan sarf sayılmaz');
    await say(e, tasinan.id, 4);
    const t = (await gonder({ malzemeId: hm, miktar: '4', statuId: statu, refakatPartisiId: tasinan.id, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id }, uretimEmriId: e })).teslim;
    await al(t, '4');
    await yalniz(b.id);
    const c = kartCevabi(await okut('sonraki', `RP:${ikinci.id}`));
    assert.deepEqual([c.refakat.id, c.kartEmri?.adimlar.find((x) => x.isEmriId === c.kartEmri!.hedefAdimlar[0])?.opNo], [tasinan.id, 20]);
    await o().sahip.sorgu('ALTER TABLE stok_uretim_lotu_soyu DISABLE TRIGGER USER');
    await o().sahip.sorgu('DELETE FROM stok_uretim_lotu_soyu WHERE ust_refakat_partisi_id = $1', [ikinci.id]);
    await o().sahip.sorgu('ALTER TABLE stok_uretim_lotu_soyu ENABLE TRIGGER USER');
    const bagsiz = kartCevabi(await okut('operator', `RP:${ikinci.id}`));
    assert.equal(bagsiz.refakat.id, ikinci.id, 'bağ yoksa kartın kendisi');
    assert.match(bagsiz.lotSecenekleri!.isEmri.metin, /^Bu malzeme işlendi; sıradaki adım OP 20 /, 'H8');
  });

  // Açılış sırası (KURGU "Ayarın açılması"): ayar açılır, tek emre malzeme verilir, ayar kapatılır; o emir sona kadar lotla gider.
  test('açılış: ayar tek emir için açılıp kapanınca o emir iki adımı da kart okutmadan, tek lotla bitirir; öteki emir bugünkü akışta', async () => {
    const [mm, hm, yan, a, b] = [await kart('mamul'), await kart('hammadde'), await kart('hammadde'), await istasyon(), await istasyon()];
    const statu = await statuKur(mm);
    const [e, oteki] = [await emirAc(mm, [hm, yan], [a.makine, b.makine]), await emirAc(await kart('mamul'), [hm], [a.makine, b.makine])];
    await malKabul(hm); await malKabul(yan);
    const ayarla = async (deger: boolean) => {
      const c = await istek<Hata>('yonetici', 'POST', '/ayarlar/stok.uretim-lotu-akisi/degistir', { deger });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await akis(false);
    try {
      await ayarla(true);
      const ilk = (await gonder({ malzemeId: hm, miktar: '10', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: a.id }, uretimEmriId: e })).teslim;
      await ayarla(false);
      const lot = ilk.malzemeKarti!;
      const ikinci = (await gonder({ malzemeId: yan, miktar: '10', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: a.id }, uretimEmriId: e })).teslim;
      assert.ok(ikinci.malzemeKarti, 'başlayan emir ayar kapansa da lotla sürer');
      const eski = (await gonder({ malzemeId: hm, miktar: '10', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: a.id }, uretimEmriId: oteki })).teslim;
      assert.equal(eski.malzemeKarti, undefined, 'öteki emir bugünkü akışta');
      assert.deepEqual(await bekleyen(e), [`malzeme-karti:${lot.id}`, `malzeme-karti:${ikinci.malzemeKarti.id}`].sort(), 'refakat kartı istenmez');
      await basilir('malzeme-karti', [lot.id, ikinci.malzemeKarti.id]);
      await al(ilk, '10');
      await al(ikinci, '10');

      const kisi = await operatorKisi();
      const kartsiz = { refakatPartisiId: null, gerekce: null };
      const adimlar = await o().vt.sorgu<{ id: number }>('SELECT id::int FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e]);
      const sayKartsiz = (i: number) => o().vt.tx((db) => emirSayim(db, kisi, e, sayimGovdesi.parse({ tur: 'saglam', adet: 10 }), { ilkParca: 'gerekmez', isEmriId: adimlar[i]!.id }));
      const baslaKartsiz = (i: number) => o().vt.tx((db) => emirBaslat(db, kisi, e, undefined, undefined, adimlar[i]!.id, kartsiz));
      await baslaKartsiz(0);
      await sayKartsiz(0);
      await o().vt.tx((db) => emirBitir(db, kisi, e, undefined, undefined, adimlar[0]!.id));
      const devir = (await gonder({ malzemeId: hm, miktar: '10', statuId: statu, refakatPartisiId: lot.id, kaynak: { istasyonId: a.id }, hedef: { istasyonId: b.id }, uretimEmriId: e })).teslim;
      assert.equal(kartCevabi(await okut('operator', `TS:${ilk.id}`)).anaEylem, 'teslim-al', 'ilk etiket okutulunca OP 20 teslimi alınır');
      await al(devir, '10');
      await baslaKartsiz(1);
      await sayKartsiz(1);
      await o().vt.tx((db) => emirBitir(db, kisi, e, undefined, undefined, adimlar[1]!.id));

      const lotlar = await o().vt.sorgu<{ lot: string | null; malzeme: number }>('SELECT lot_no AS lot, malzeme_id::int AS malzeme FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id', [e]);
      assert.deepEqual(lotlar.map((x) => [x.lot !== null, x.malzeme]), [[true, hm], [true, yan]], 'malzeme başına tek numaralı lot, numarasız kart yok');
      const sayimlar = await o().vt.sorgu<{ lot: number | null }>('SELECT DISTINCT refakat_partisi_id::int AS lot FROM uretim_sayimi WHERE emir_id = $1', [e]);
      assert.deepEqual(sayimlar, [{ lot: lot.id }], 'iki adımın sayımı da parçanın lotuna yazılır');
      for (const m of [hm, yan, mm]) assert.deepEqual(await o().vt.sorgu(`SELECT * FROM (${DEFTER_FARKI_SECIMI}) f WHERE f.malzeme_id = $1`, [m]), [], 'defter bakiyeyle aynı');
    } finally { await akis(true); }
  });

  // 5346 (KURGU K1-K21): hatalı parçanın kâğıdı hatalı parça etiketidir; sağlam lotun kartı kullanılabilir adedi yazar. Kâğıt yalnız okur.
  describe('5346: hatalı parça ve malzeme kartı', () => {
    interface HataliCevap { kayitId: number; karantinaLotu: { id: number; no?: string }; saglamLotu: { id: number } | null }
    // Bütün adımlar aynı istasyonda: işlenen parçaya üretim etiketi basılabilir. statuler: adımdan çıkan parçanın statüsü (son adım hariç).
    async function kurulum(miktar = '11', adimSayisi = 2, birim = '1') {
      const [mm, hm, a] = [await kart('mamul'), await kart('hammadde'), await istasyon()];
      const statuler = new Map<number, number>();
      for (let op = 10; op < adimSayisi * 10; op += 10) statuler.set(op, (await o().sahip.tek<{ id: number }>(
        "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${String(op)} sonrası`, `ulk-op${String(op)}-${String(mm)}`]))!.id);
      adimStatusuCozucusu(async (_db, x) => (x.malzemeNo === mm ? statuler.get(x.opNo) ?? null : null));
      const makineler = [a.makine];
      for (let i = 1; i < adimSayisi; i += 1) makineler.push((await o().sahip.tek<{ id: number }>(
        "INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Tezgah', $2) RETURNING id", [`KM${String(i)}-${String(a.id)}`, a.id]))!.id);
      const e = await emirAc(mm, [hm], makineler, birim);
      await malKabul(hm);
      const lot = (await verVeAl(e, hm, a.id, miktar)).malzemeKarti!;
      await basilir('malzeme-karti', [lot.id]);
      await basla(e, lot.id);
      return { mm, hm, a, e, lot, statuler };
    }
    type Kurulum = Awaited<ReturnType<typeof kurulum>>;
    const hatali = async (k: Kurulum, lotId: number, adet = 1): Promise<HataliCevap> => {
      const c = await istek<HataliCevap & Hata>('operator', 'POST', `/uretim-emirleri/${String(k.e)}/hatali`, { hurdaNedeniKodu: 'ULK-HN', adet, refakatPartisiId: lotId });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde;
    };
    const kararVer = async (kayitId: number, karar: 'hurda' | 'rework' | 'red' | 'kabul' | 'sartli_kabul', ek: Record<string, number> = {}) => {
      const y = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('yonetici')!)))!;
      return o().vt.tx((db) => hataliKarariVer(db, y, kayitId, { karar, not: 'ORN not', ncrKimlik: null, ...ek }));
    };
    // Pay ayrılması gelmeden girilmiş kayıt: pay sağlam lottadır, hatalı lotun partisi yoktur.
    const eskiKayitYap = async (k: Kurulum, h: HataliCevap): Promise<void> => {
      const kaynak = (await o().vt.tek<{ id: number; lotNo: string }>('SELECT id::int, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE id = $1', [h.saglamLotu?.id ?? k.lot.id]))!;
      await o().vt.tx((db) => payGeriKoy(db, kisiler.get('yonetici')!, h.karantinaLotu.id, { ...kaynak, uretimEmriId: k.e, malzemeId: k.hm }));
      await o().sahip.sorgu('ALTER TABLE stok_parti DISABLE TRIGGER USER');
      try { await o().sahip.sorgu("UPDATE stok_parti SET refakat_partisi_id = NULL, lot_no = lot_no || '-ESKI' WHERE refakat_partisi_id = $1", [h.karantinaLotu.id]); }
      finally { await o().sahip.sorgu('ALTER TABLE stok_parti ENABLE TRIGGER USER'); }
    };
    const geriAl = async (k: Kurulum, kayitId: number) => {
      const c = await istek('operator', 'POST', `/uretim-emirleri/${String(k.e)}/hatali-kayitlari/${String(kayitId)}/iptal`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    // Açık lotlar: numaranın ana lottan sonraki eki ('' ana lotun kendisi).
    const lotlar = (k: Kurulum) => o().vt.sorgu<{ id: number; ek: string }>(
      `SELECT id::int, replace(lot_no, $2, '') AS ek FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL ORDER BY id`, [k.e, k.lot.lotNo]);
    const ozet = async (id: number) => { const m = await kartOku(id); return m === undefined ? null : [Number(m.miktar), m.malzemeTuru, m.kaynak.opNo, m.hedef.opNo, m.statuAd]; };
    // Hatalı parça satırında emir numarası başlıktadır.
    const hataliEtiketleri = async (k: Kurulum): Promise<number[]> => {
      const no = (await o().vt.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [k.e]))!.no;
      const c = await istek<BekleyenlerCevabi>('depo', 'GET', '/etiket-merkezi/bekleyenler');
      return c.govde.bekleyenler.filter((b) => b.tur === 'hatali-parca' && b.baslik.startsWith(`${no} `)).map((b) => b.id);
    };
    // Emrin Basılacaklar'daki malzeme kartları. Her okuma iki değişmezi de ölçer: hazırlık listesi (4711) aynı kartı söyler, okumak stoğu değiştirmez.
    const kartlar = async (k: Kurulum): Promise<number[]> => {
      const once = await defter(k);
      const idler = (await bekleyen(k.e)).filter((x) => x.startsWith('malzeme-karti:')).map((x) => Number(x.split(':')[1]));
      const liste = (await listedeki(k.e) ?? []).flatMap((x) => (x.basilacak?.tur === 'malzeme-karti' ? [x.basilacak.id] : []));
      // Rework kolunun numarası ana emrinkini de içerir; onun kartı kendi emrinin listesindedir.
      const buEmrin = (await o().vt.sorgu<{ id: number }>('SELECT id::int FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND id = ANY($2::int[])', [k.e, idler])).map((x) => x.id);
      assert.deepEqual(liste.sort((x, y) => x - y), buEmrin.sort((x, y) => x - y), 'hazırlık listesi ile Basılacaklar aynı kartı söyler');
      assert.deepEqual(await defter(k), once, 'okumak stoğu değiştirmez');
      return idler;
    };
    const etiketAc = async (k: Kurulum, miktar: string): Promise<{ id: number; uyarilar: string }> => {
      const p = (await o().vt.tek<{ parti: number; statu: number }>(
        `SELECT b.parti_id::int AS parti, b.statu_id::int AS statu FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
          WHERE r.uretim_emri_id = $1 AND b.miktar > 0 AND b.kalite_durumu = 'serbest' AND b.statu_id = $2`, [k.e, k.statuler.get(10)!]))!;
      const c = await istek<{ etiket: { id: number } } & Hata>('operator', 'POST', '/stok/uretim-etiketleri', {
        istasyonId: k.a.id, malzemeId: k.hm, partiId: p.parti, statuId: p.statu, uretimEmriId: k.e, miktar, kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return { id: c.govde.etiket.id, uyarilar: JSON.stringify(c.govde) };
    };
    const etiketBas = async (id: number): Promise<number> => {
      const c = await yazdir('depo', 'uretim-etiketi', [id]);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.baskiId;
    };
    // Lotun kartı kurulumda basıldı; burada kâğıdın yalnız üretim etiketinden geldiği hâl ölçülür.
    const etiketliHal = (lotId: number) => o().vt.tx(async (db) =>
      (await malzemeKartiHalleri(db, [{ id: lotId, etiketIdler: (await uretimLotlarininEtiketleri(db, [lotId])).map((e) => e.id) }])).get(lotId));
    const adimId = async (k: Kurulum, opNo: number): Promise<number> =>
      (await o().vt.tek<{ id: number }>('SELECT id::int FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [k.e, opNo]))!.id;
    // OP 20 lotla başlar (istenmedikçe OP 10 önce biter); dönen işlev verilen adımda sayar.
    const op20Basla = async (k: Kurulum, lotId: number, op10Biter = true) => {
      const kisi = await operatorKisi();
      const adimlar = await o().vt.sorgu<{ id: number }>('SELECT id::int FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [k.e]);
      if (op10Biter) await o().vt.tx((db) => emirBitir(db, kisi, k.e, undefined, undefined, adimlar[0]!.id));
      await o().vt.tx((db) => emirBaslat(db, kisi, k.e, undefined, undefined, adimlar[1]!.id, { refakatPartisiId: lotId, gerekce: null }));
      const neden = (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'ULK-HN'"))!.id;
      return (adet: number, tur: 'saglam' | 'hurda' = 'saglam', adim = 1) => o().vt.tx((db) => emirSayim(db, kisi, k.e,
        sayimGovdesi.parse({ tur, adet, refakatPartisiId: lotId, ...(tur === 'hurda' ? { hurdaNedeniId: neden } : {}) }), { ilkParca: 'gerekmez', isEmriId: adimlar[adim]!.id }));
    };
    const defter = (k: Kurulum) => o().vt.sorgu(
      `SELECT (SELECT jsonb_agg(jsonb_build_array(b.id, b.miktar) ORDER BY b.id) FROM stok_bakiye b WHERE b.malzeme_id = ANY($1::int[])) AS bakiye,
              (SELECT count(*)::int FROM stok_hareketi h WHERE h.malzeme_id = ANY($1::int[])) AS hareket`, [[k.hm, k.mm]]);

    test('K1, K3, K9, K11: kart kullanılabilir adedi yazar; -H lotu kart istemez; karar verilince pay ikinci kez düşmez', async () => {
      const k = await kurulum();
      const h = await hatali(k, k.lot.id);
      const saglam = h.saglamLotu!.id;
      assert.deepEqual((await lotlar(k)).map((l) => l.ek).sort(), ['-A', '-H']);
      assert.deepEqual([await hataliEtiketleri(k), await kartlar(k)], [[h.kayitId], [saglam]]);
      assert.equal(await ozet(h.karantinaLotu.id), null, '-H kartı yok');
      assert.deepEqual((await ozet(saglam))!.slice(0, 2), [10, 'hammadde']);
      await say(k.e, saglam, 3);
      assert.deepEqual((await ozet(saglam))!.slice(0, 2), [7, 'hammadde']);
      await say(k.e, saglam, 7);
      assert.deepEqual(await ozet(saglam), [10, 'hammadde', 10, 20, 'OP 10 sonrası'], 'kalan 1 hammadde hatalının payıdır');
      const once = await defter(k);
      await basilir('malzeme-karti', [saglam]);
      await bekleyen(k.e);
      assert.deepEqual(await defter(k), once, 'kart okumak ve basmak stoğu değiştirmez');
      await kararVer(h.kayitId, 'hurda');
      assert.deepEqual(await ozet(saglam), [10, 'hammadde', 10, 20, 'OP 10 sonrası'], 'hurda kararı 1 hammadde düşer, kart 10 kalır');
    });

    test('K2, K4, K5, K6: lotun tamamını karşılayan basılmış üretim etiketi kartın yerine geçer; kısmi, basılmamış ve "Çıkmadı" denen geçmez', async () => {
      const k = await kurulum();
      const saglam = (await hatali(k, k.lot.id)).saglamLotu!.id;
      await say(k.e, saglam, 3);
      const uc = await etiketAc(k, '3');
      await etiketBas(uc.id);
      assert.deepEqual(await kartlar(k), [saglam], '7 hammadde etiketsiz');
      assert.match(uc.uyarilar, /Lotun kalan parçası için malzeme kartı da basılır\./);
      await say(k.e, saglam, 7);
      const kalan = await etiketAc(k, '7');
      assert.deepEqual(await kartlar(k), [saglam], 'açılıp basılmayan etiket sayılmaz');
      const baski = await etiketBas(kalan.id);
      assert.doesNotMatch(kalan.uyarilar, /lot kartıdır|malzeme kartı da basılır/, 'etiketler lotun tamamını karşılıyor');
      assert.deepEqual(await kartlar(k), [], '3 ve 7 birlikte 10 adedi karşılar');
      assert.deepEqual((await listedeki(k.e))?.map((x) => x.basilacak), [null], 'hazırlık listesi de basılı görür');
      const c = await istek('depo', 'POST', `/etiket-merkezi/baskilar/${String(baski)}/cikmadi`, { neden: 'cikmadi' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await kartlar(k), [saglam]);
      assert.deepEqual((await listedeki(k.e))?.map((x) => x.basilacak), [{ tur: 'malzeme-karti', id: saglam }]);
    });

    test('K20: etiketli parça aynı istasyonda sonraki adımları bitirince kart yeniden belirmez', async () => {
      const k = await kurulum('10', 3);
      const saglam = (await hatali(k, k.lot.id)).saglamLotu!.id;
      await say(k.e, saglam, 9);
      await etiketBas((await etiketAc(k, '9')).id);
      assert.deepEqual(await kartlar(k), []);
      const sayOp20 = await op20Basla(k, saglam);
      await sayOp20(4);
      assert.deepEqual(await kartlar(k), [], '4 adet OP 20, 5 adet OP 10 çıkışlı');
      await sayOp20(5);
      assert.deepEqual(await kartlar(k), []);
    });

    test('K20: son adım bitip malzeme değişince etiket sayılmaz, mamulün kartı bekler', async () => {
      const k = await kurulum('10');
      await say(k.e, k.lot.id, 10);
      await etiketBas((await etiketAc(k, '10')).id);
      await (await op20Basla(k, k.lot.id))(10);
      const mamul = (await o().vt.sorgu<{ id: number }>(
        `SELECT DISTINCT p.refakat_partisi_id::int AS id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.miktar > 0`, [k.mm])).map((x) => x.id);
      const m = await kartOku(k.lot.id);
      assert.deepEqual([mamul, Number(m?.miktar), m?.malzemeTuru], [[k.lot.id], 10, 'mamul']);
      assert.equal(await etiketliHal(k.lot.id), 'basilir');
    });

    test('K21: etiket basıldıktan sonra yeni hatalı ayrılırsa lot yeni numara ve yeni adetle yeniden kart ister', async () => {
      const k = await kurulum('10', 3);
      await say(k.e, k.lot.id, 10);
      await etiketBas((await etiketAc(k, '10')).id);
      await op20Basla(k, k.lot.id);
      const yeni = (await hatali(k, k.lot.id)).saglamLotu!.id;
      assert.notEqual(yeni, k.lot.id);
      assert.deepEqual(await kartlar(k), [yeni]);
      assert.deepEqual(await ozet(yeni), [9, 'hammadde', 10, 20, 'OP 10 sonrası']);
    });

    test('K7, K19: stoksuz ve hatalı lotun kartı elle de basılmaz, nedeni okunur; çoklu seçimde sağlam basılır', async () => {
      const k = await kurulum();
      const h = await hatali(k, k.lot.id);
      const saglam = h.saglamLotu!.id;
      const tek = await yazdir('depo', 'malzeme-karti', [h.karantinaLotu.id]);
      assert.deepEqual([tek.durum, tek.govde.mesaj], [404, `${k.lot.lotNo}-H hatalı parça; hatalı parça etiketini basın.`]);
      const satir = { id: h.karantinaLotu.id, baslik: `${k.lot.lotNo}-H`, neden: 'hatalı parça; hatalı parça etiketini basın', hataliKaydiId: h.kayitId };
      assert.deepEqual((tek.govde as { ayrinti?: unknown }).ayrinti, { basilmayanlar: [satir] }, 'ekran o etiketi açabilsin diye kaydı da söyler');
      const cok = await yazdir('depo', 'malzeme-karti', [h.karantinaLotu.id, saglam]);
      assert.equal(cok.durum, 200, JSON.stringify(cok.govde));
      assert.deepEqual([cok.govde.kayitlar?.map((x) => x.id), cok.govde.basilmayanlar], [[saglam], [satir]]);
      // Stoksuz lot: bütün malzemesi başka yere düşülmüş açık lot.
      await o().sahip.sorgu(`INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet)
        SELECT uretim_emri_id, 90, malzeme_id, acan_kisi_id, $2, 5 FROM stok_refakat_partisi WHERE id = $1`, [saglam, `${k.lot.lotNo}-Z`]);
      const bos = (await lotlar(k)).find((l) => l.ek === '-Z')!.id;
      assert.ok(!(await kartlar(k)).includes(bos), 'Basılacaklar\'a girmez');
      const c = await yazdir('depo', 'malzeme-karti', [bos]);
      assert.deepEqual([c.durum, c.govde.mesaj], [404, `${k.lot.lotNo}-Z için stok yok; adet bilinmiyor.`]);
    });

    test('K8: üç hatalıdan ikisi geri alınınca yalnız geçerlinin etiketi bekler, sağlam kart 10 yazar', async () => {
      const k = await kurulum();
      const kayitlar: HataliCevap[] = [];
      let lotId = k.lot.id;
      for (let i = 0; i < 3; i += 1) { const h = await hatali(k, lotId); kayitlar.push(h); lotId = h.saglamLotu!.id; }
      assert.equal((await ozet(lotId))![0], 8, 'üç kayıt da eski numaralardan yeni lota taşınan malzemeyi tutar');
      await geriAl(k, kayitlar[2]!.kayitId);
      await geriAl(k, kayitlar[1]!.kayitId);
      assert.deepEqual(await hataliEtiketleri(k), [kayitlar[0]!.kayitId]);
      const [kalan, ...oteki] = await kartlar(k);
      assert.deepEqual([oteki, (await ozet(kalan!))![0]], [[], 10]);
    });

    test('K22: red kararı stoktan düşmez; kart yine kullanılabilir adedi yazar, basılı etiket yine kartın yerine geçer', async () => {
      const k = await kurulum();
      const h = await hatali(k, k.lot.id);
      const saglam = h.saglamLotu!.id;
      await say(k.e, saglam, 10);
      await kararVer(h.kayitId, 'red');
      assert.deepEqual(await ozet(saglam), [10, 'hammadde', 10, 20, 'OP 10 sonrası']);
      await etiketBas((await etiketAc(k, '10')).id);
      assert.deepEqual(await kartlar(k), []);
    });

    test('K23: karar lotsuz yazılıp -H açık kalsa da pay ikinci kez düşmez', async () => {
      const k = await kurulum('12');
      const h = await hatali(k, k.lot.id, 2);
      const saglam = h.saglamLotu!.id;
      await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
      await o().sahip.sorgu('UPDATE stok_refakat_partisi SET adet = 3 WHERE id = $1', [h.karantinaLotu.id]);
      await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
      assert.equal((await ozet(saglam))![0], 10, 'adet kaydındır');
      await kararVer(h.kayitId, 'hurda');
      assert.equal((await o().vt.tek<{ karar: string | null }>('SELECT kalite_karari AS karar FROM stok_refakat_partisi WHERE id = $1', [h.karantinaLotu.id]))!.karar, null, 'karar lota yazılmadı');
      assert.equal((await ozet(saglam))![0], 10);
    });

    test('K24: hatalı parçanın lotuna malzeme kartı da refakat kartı da basılmaz; rework lotuna ikisi de basılır', async () => {
      const k = await kurulum();
      const h = await hatali(k, k.lot.id);
      const numara = async (ek: string) => {
        await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
        await o().sahip.sorgu('UPDATE stok_refakat_partisi SET lot_no = $2 WHERE id = $1', [h.karantinaLotu.id, `${k.lot.lotNo}-${ek}`]);
        await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
      };
      for (const ek of ['H02', 'H10', 'W1-H', 'K1', 'H1', 'H']) {
        await numara(ek);
        for (const [tur, sablon] of [['malzeme-karti', undefined], ['refakat-partisi', 'refakat-100x150']] as const) {
          const c = await yazdir('depo', tur, [h.karantinaLotu.id], sablon);
          assert.deepEqual([c.durum, c.govde.mesaj], [404, `${k.lot.lotNo}-${ek} hatalı parça; hatalı parça etiketini basın.`], `${ek} ${tur}`);
        }
      }
      await kararVer(h.kayitId, 'rework');
      const w = (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_refakat_partisi WHERE lot_no = $1', [`${k.lot.lotNo}-W1`]))!.id;
      await basilir('malzeme-karti', [w]);
      await basilir('refakat-partisi', [w], 'refakat-100x150');
    });

    // Terminalin "Hatalı parçalar" bölümü: [lot eki, adet, neden, karar, etiket].
    const terminalHatalilari = async (k: Kurulum, istasyonId = k.a.id, e = k.e) => {
      const c = await istek('operator', 'GET', `/stok/teslim-kutusu/istasyon-etiketleri?istasyonId=${String(istasyonId)}&uretimEmriId=${String(e)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return istasyonEtiketleriCevabi.parse(c.govde).hataliParcalar!.map((h) => [h.lotNo?.replace(k.lot.lotNo, '') ?? null, h.adet, h.neden, h.karar, h.etiket]);
    };

    test('D5: terminal hatalıyı etiketinin haliyle gösterir; operatör okuma izni olmadan tarayıcıdan basar; "Çıkmadı" denirse yeniden bekler', async () => {
      const k = await kurulum();
      assert.deepEqual(await terminalHatalilari(k), []);
      const h = await hatali(k, k.lot.id);
      const neden = (await o().vt.tek<{ ad: string }>("SELECT ad FROM hurda_nedeni WHERE kod = 'ULK-HN'"))!.ad;
      assert.deepEqual(await terminalHatalilari(k), [['-H', 1, neden, null, 'bekliyor']]);
      assert.deepEqual(await terminalHatalilari(k, (await istasyon()).id), [], 'başka istasyonda görünmez');
      const c = await yazdir('operator', 'hatali-parca', [h.kayitId], 'hatali-parca-100x100');
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([await terminalHatalilari(k), await hataliEtiketleri(k)], [[['-H', 1, neden, null, 'basildi']], []]);
      const cikmadi = await istek('operator', 'POST', `/etiket-merkezi/baskilar/${String(c.govde.baskiId)}/cikmadi`, { neden: 'cikmadi' });
      assert.equal(cikmadi.durum, 200, JSON.stringify(cikmadi.govde));
      assert.deepEqual([(await terminalHatalilari(k))[0]![4], await hataliEtiketleri(k)], ['bekliyor', [h.kayitId]], 'terminal ile Basılacaklar aynı şeyi söyler');
    });

    test('D5: geri alınan hatalı terminalde görünmez; karar etiketi yeniden ister; kabul edilen listeden çıkar', async () => {
      const k = await kurulum('12');
      const bir = await hatali(k, k.lot.id);
      const iki = await hatali(k, bir.saglamLotu!.id);
      const uc = await hatali(k, iki.saglamLotu!.id);
      assert.equal((await terminalHatalilari(k)).length, 3);
      await geriAl(k, uc.kayitId);
      assert.deepEqual((await terminalHatalilari(k)).map((x) => x[4]), ['bekliyor', 'bekliyor']);
      await yazdir('operator', 'hatali-parca', [bir.kayitId, iki.kayitId], 'hatali-parca-100x100');
      await kararVer(bir.kayitId, 'hurda');
      assert.deepEqual((await terminalHatalilari(k)).map((x) => [x[3], x[4]]), [['hurda', 'bekliyor'], [null, 'basildi']], 'eski kâğıt "karar bekliyor" yazar; bekleyen önce');
      assert.deepEqual(await hataliEtiketleri(k), [bir.kayitId]);
      await kararVer(iki.kayitId, 'kabul');
      assert.deepEqual((await terminalHatalilari(k)).map((x) => x[3]), ['hurda']);
    });

    test('K10: rework kararında -W lotu kartını alır, sağlam lotun adedi değişmez', async () => {
      const k = await kurulum();
      const h = await hatali(k, (await hatali(k, k.lot.id)).saglamLotu!.id);
      const saglam = h.saglamLotu!.id;
      await kararVer(h.kayitId, 'rework');
      const w = (await o().vt.tek<{ id: number }>("SELECT id::int FROM stok_refakat_partisi WHERE lot_no = $1", [`${k.lot.lotNo}-W1`]))!.id;
      assert.equal((await ozet(saglam))![0], 9, 'öteki hatalı karar bekliyor');
      assert.equal((await ozet(w))![0], 1, 'ana lotun karar bekleyen hatalısı rework lotundan düşmez');
      const emirNo = await o().vt.sorgu<{ id: number }>('SELECT uretim_emri_id AS id FROM stok_refakat_partisi WHERE id = $1', [w]);
      assert.ok((await bekleyen(emirNo[0]!.id)).includes(`malzeme-karti:${String(w)}`));
    });

    test('K11: kabul edilen parça lota döner, kart yeni adetle bekler', async () => {
      for (const karar of ['kabul', 'sartli_kabul'] as const) {
        const k = await kurulum();
        const h = await hatali(k, k.lot.id);
        await say(k.e, h.saglamLotu!.id, 10);
        assert.equal((await ozet(h.saglamLotu!.id))![0], 10);
        await kararVer(h.kayitId, karar);
        const acik = (await lotlar(k)).filter((l) => l.ek !== '-H');
        assert.ok(!(await kartlar(k)).includes(h.karantinaLotu.id), karar);
        assert.equal((await ozet(acik.at(-1)!.id))![0], 11, karar);
      }
    });

    test('K13: lotun kalan malzemesi yalnız hatalının payıysa sağlam kart beklemez, nedeni okunur', async () => {
      const k = await kurulum('2');
      const h = await hatali(k, k.lot.id, 2);
      const saglam = h.saglamLotu?.id ?? k.lot.id;
      assert.deepEqual([await hataliEtiketleri(k), await kartlar(k)], [[h.kayitId], []]);
      const c = await yazdir('depo', 'malzeme-karti', [saglam]);
      assert.equal(c.durum, 404);
      assert.match(c.govde.mesaj, /için kullanılabilir parça kalmadı; kalan malzeme karar bekleyen hatalı parçanın\.$/);
    });

    test('K15: kısmi kararda yalnız kararsız kalan pay düşer', async () => {
      const k = await kurulum('12');
      const h = await hatali(k, k.lot.id, 3);
      const saglam = h.saglamLotu!.id;
      assert.equal((await ozet(saglam))![0], 9);
      await kararVer(h.kayitId, 'hurda', { adet: 1, beklenenAdet: 3 });
      assert.equal((await ozet(saglam))![0], 9, 'stoktan 1 düştü, payı 2 kaldı');
      assert.equal((await kartlar(k)).length <= 1, true, 'kalan ve ayrılan hatalı kart istemez');
    });

    test('K16: girdi adet başına kesirliyse pay kesirli düşer', async () => {
      const k = await kurulum('5.5', 2, '0.5');
      const h = await hatali(k, k.lot.id);
      assert.equal((await ozet(h.saglamLotu!.id))![0], 5);
    });

    test('K12: OP 20\'de bulunan hatalının payı OP 10\'dan çıkan parçadan düşer', async () => {
      const k = await kurulum('10', 3);
      await say(k.e, k.lot.id, 10);
      await op20Basla(k, k.lot.id);
      assert.deepEqual(await ozet((await hatali(k, k.lot.id, 2)).saglamLotu!.id), [8, 'hammadde', 10, 20, 'OP 10 sonrası']);
    });

    test('K14: elle birleştirilen lotta eski lotun karar bekleyen hatalısı düşülür', async () => {
      const k = await kurulum('6');
      const h = await hatali(k, k.lot.id);
      const iki = (await verVeAl(k.e, k.hm, k.a.id, '4')).malzemeKarti!;
      const c = await istek<{ yeni: { id: number } } & Hata>('depo', 'POST', '/stok/uretim-lotlari/birlestir', { lotIdler: [h.saglamLotu!.id, iki.id] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.equal((await ozet(c.govde.yeni.id))![0], 9, '5 sağlam ve 4; hatalının 1 adedi yazılmaz');
    });

    test('K18: kaydına bağlı olmayan eski karantina lotuna kart istenmez, payı uydurulmaz', async () => {
      const k = await kurulum();
      const h = await hatali(k, k.lot.id);
      await eskiKayitYap(k, h);
      await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
      await o().sahip.sorgu('UPDATE stok_refakat_partisi SET hatali_kaydi_id = NULL, lot_no = $2 WHERE id = $1', [h.karantinaLotu.id, `${k.lot.lotNo}-K1`]);
      await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
      assert.deepEqual(await kartlar(k), [h.saglamLotu!.id]);
      assert.equal((await ozet(h.saglamLotu!.id))![0], 11);
    });

    test('E1: etiketten sonra hurda olan parçanın yerini etiketsiz yeni parça doldurursa kart bekler; yalnız hurda varsa beklemez', async () => {
      for (const yeni of [false, true]) {
        const k = await kurulum(yeni ? '10' : '7', 3);
        await say(k.e, k.lot.id, 7);
        await etiketBas((await etiketAc(k, '7')).id);
        const sayAdimda = await op20Basla(k, k.lot.id, false);
        await sayAdimda(4);
        await sayAdimda(3, 'hurda');
        if (yeni) await sayAdimda(3, 'saglam', 0);
        assert.equal(await etiketliHal(k.lot.id), yeni ? 'basilir' : 'etiketli', yeni ? 'yeni 3 parçanın kâğıdı yok' : '7 etiket 4 kalan ve 3 hurdayı karşılar');
      }
    });

    // 5348: aynı istasyonda işlenen etiketli parça satırdan çıkar; sonradan sayılan parça kendi etiketini alır. [satır, açık etiketli, etiketsiz].
    const satirPayi = async (k: Kurulum): Promise<[number, number, number]> => {
      const c = await istek('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(k.a.id)}&uretimEmriId=${String(k.e)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const x = istasyonSepetleriCevabi.parse(c.govde).cikan.find((y) => y.statuId === k.statuler.get(10));
      const [m, e] = [Number(x?.miktar ?? 0), Number(x?.etiketlenen ?? 0)];
      return [m, e, Math.max(0, m - e)];
    };
    // Etiketin satırındaki parçanın tamamı aynı yerde karar bekler ya da serbest kalır.
    const kaliteyeCevir = async (k: Kurulum, adet: number, kaynak: string, hedef: string) => {
      const p = (await o().vt.tek<{ parti: number; konum: number }>('SELECT parti_id::int AS parti, konum_id AS konum FROM stok_uretim_etiketi WHERE uretim_emri_id = $1 LIMIT 1', [k.e]))!;
      await o().sahip.sorgu(
        `WITH h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, hedef_konum_id, miktar, kisi_id, uretim_emri_id, parti_id, parti_secimi, kaynak_statu_id, hedef_statu_id, kaynak_kalite_durumu, hedef_kalite_durumu)
           VALUES ('transfer', $1, $2, $2, $9, $3, $4, $5, 'kisi', $6, $6, $7, $8) RETURNING id),
         f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('transfer', pg_current_xact_id(), $3) RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [k.hm, p.konum, kisiler.get('yonetici'), k.e, p.parti, k.statuler.get(10)!, kaynak, hedef, adet]);
      await o().sahip.sorgu('UPDATE stok_bakiye SET kalite_durumu = $5 WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND statu_id = $4 AND kalite_durumu = $6 AND miktar = $7',
        [k.hm, p.konum, p.parti, k.statuler.get(10)!, hedef, kaynak, adet]);
    };
    // 5429: Etiketler penceresinin üretim etiketleri: miktar, durum, hal; yeni önce.
    const etiketHalleri = async (k: Kurulum, emirId = k.e): Promise<[number, string, string | null][]> => {
      const c = await istek('operator', 'GET', `/stok/teslim-kutusu/istasyon-etiketleri?istasyonId=${String(k.a.id)}&uretimEmriId=${String(emirId)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return istasyonEtiketleriCevabi.parse(c.govde).etiketler.filter((x) => x.tur === 'uretim-etiketi').map((x) => [Number(x.miktar), x.durum, x.hal ?? null]);
    };
    const etiketOlmaz = (k: Kurulum) => assert.rejects(etiketAc(k, '1'), /etiketsiz kalanı 0/);

    test('5348 P1, P13: etiketli parça yerinde işlenince sonradan sayılan parçanın etiketi basılır; kart yerine etiket yeter', async () => {
      const k = await kurulum('10', 3);
      await say(k.e, k.lot.id, 7);
      await etiketBas((await etiketAc(k, '7')).id);
      const sayAdimda = await op20Basla(k, k.lot.id, false);
      await sayAdimda(7);
      await sayAdimda(3, 'saglam', 0);
      assert.deepEqual(await satirPayi(k), [3, 0, 3]);
      assert.equal(await etiketliHal(k.lot.id), 'basilir');
      const y = await etiketAc(k, '3');
      assert.doesNotMatch(y.uyarilar, /malzeme kartı da/);
      await etiketBas(y.id);
      assert.equal(await etiketliHal(k.lot.id), 'etiketli');
      await etiketOlmaz(k);
    });

    test('5348 P2, P3, P9: işlenen ve hurda olan pay düşer, geri alınınca döner; yeni sayım payı açmaz', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 7);
      await etiketBas((await etiketAc(k, '7')).id);
      const sayAdimda = await op20Basla(k, k.lot.id, false);
      await sayAdimda(4);
      assert.deepEqual(await satirPayi(k), [3, 3, 0]);
      await sayAdimda(2, 'hurda');
      assert.deepEqual(await satirPayi(k), [1, 1, 0]);
      await sayAdimda(3, 'saglam', 0);
      assert.deepEqual(await satirPayi(k), [4, 1, 3]);
      await sayAdimda(-4);
      assert.deepEqual(await satirPayi(k), [8, 5, 3], 'geri alınan işleme payı geri açar');
      await etiketAc(k, '3');
      await etiketOlmaz(k);
    });

    test('5348 P5, E10: etiketten önceki çıkış payı azaltmaz; sayımı düşürülen parçanın kâğıdı elde kalır, yeniden sayılana geçer', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 7);
      const sayAdimda = await op20Basla(k, k.lot.id, false);
      await sayAdimda(4);
      await etiketAc(k, '3');
      assert.deepEqual(await satirPayi(k), [3, 3, 0]);
      await sayAdimda(-1, 'saglam', 0);
      assert.deepEqual(await satirPayi(k), [2, 3, 0], 'etiketi fazla');
      await sayAdimda(1, 'saglam', 0);
      assert.deepEqual(await satirPayi(k), [3, 3, 0], 'fazladan etiket istenmez');
    });

    // Çıktı kartı olan adımın sayımı stoğa giriştir; düşürülünce giriş hedefsiz geri alınır.
    test('5348 E10: çıktı kartı olan adımda da sayımı düşürülen parçanın kâğıdı elde kalır, yeniden sayılana geçer', async (t) => {
      const k = await kurulum('12', 3);
      const ara = await kart('yarimamul');
      adimCiktisiCozucusu(async (_db, x) => (x.malzemeNo === k.mm && x.opNo === 10 ? ara : null));
      t.after(() => adimCiktisiCozucusu(async () => null));
      const pay = async () => {
        const c = await istek('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(k.a.id)}&uretimEmriId=${String(k.e)}`);
        const x = istasyonSepetleriCevabi.parse(c.govde).cikan.find((y) => y.malzemeId === ara);
        return [Number(x?.miktar ?? 0), Number(x?.etiketlenen ?? 0)];
      };
      await say(k.e, k.lot.id, 5);
      const { parti } = (await o().vt.tek<{ parti: number }>('SELECT parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [ara]))!;
      const c = await istek('operator', 'POST', '/stok/uretim-etiketleri', { istasyonId: k.a.id, malzemeId: ara, partiId: parti, statuId: null, uretimEmriId: k.e, miktar: '5', kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await say(k.e, k.lot.id, -2);
      assert.deepEqual(await pay(), [3, 5], 'etiketi fazla');
      await say(k.e, k.lot.id, 2);
      assert.deepEqual(await pay(), [5, 5], 'fazladan etiket istenmez');
    });

    test('5348 E2: kaliteye ayrılan etiketli parça bir kez düşer; hurda kararı ikinci kez düşürmez', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 6);
      await etiketAc(k, '6');
      const once = await satirPayi(k);
      const h = await hatali(k, k.lot.id);
      const ayrildi = await satirPayi(k);
      await kararVer(h.kayitId, 'hurda');
      const karar = await satirPayi(k);
      assert.deepEqual([once, ayrildi[0] - ayrildi[1], karar[0] - karar[1]], [[6, 6, 0], ayrildi[2], karar[2]], JSON.stringify([once, ayrildi, karar]));
    });

    // Satırdan başka istasyona teslim; döner: teslim ve teslime bağlanan etiketli pay.
    const satirdanGonder = async (k: Kurulum, miktar: string): Promise<{ teslim: Teslim; bagli: number }> => {
      const p = (await o().vt.tek<{ parti: number; konum: number }>(
        `SELECT b.parti_id::int AS parti, b.konum_id AS konum FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
          WHERE r.uretim_emri_id = $1 AND b.miktar > 0 AND b.statu_id = $2`, [k.e, k.statuler.get(10)!]))!;
      const { teslim } = await gonder({ malzemeId: k.hm, partiId: p.parti, statuId: k.statuler.get(10)!, miktar, kaynak: { konumId: p.konum }, hedef: { istasyonId: (await istasyon()).id }, uretimEmriId: k.e });
      const b = await o().vt.tek<{ m: number }>('SELECT coalesce(sum(miktar), 0)::float AS m FROM stok_uretim_etiketi_teslim WHERE teslim_id = $1', [teslim.id]);
      return { teslim, bagli: b!.m };
    };

    test('5348 P6, P7, P8: teslime bağlanan ve yerinde işlenen pay bir kez düşer; yeni parçanın teslimi eski etikete bağlanmaz, iptal payı geri açar', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 7);
      await etiketAc(k, '7');
      const bir = await satirdanGonder(k, '3');
      assert.deepEqual([bir.bagli, await satirPayi(k)], [3, [4, 4, 0]]);
      const sayAdimda = await op20Basla(k, k.lot.id, false);
      await sayAdimda(4);
      assert.deepEqual(await satirPayi(k), [0, 0, 0]);
      await sayAdimda(3, 'saglam', 0);
      const iki = await satirdanGonder(k, '3');
      assert.equal(iki.bagli, 0, 'kâğıdı olmayan 3 parça teslim etiketi alır');
      assert.equal((await istek('depo', 'POST', `/stok/teslimler/${String(iki.teslim.id)}/iptal-et`, { surum: iki.teslim.surum })).durum, 200);
      assert.deepEqual(await satirPayi(k), [3, 0, 3]);
      assert.equal((await istek('depo', 'POST', `/stok/teslimler/${String(bir.teslim.id)}/iptal-et`, { surum: bir.teslim.surum })).durum, 200);
      assert.deepEqual(await satirPayi(k), [6, 3, 3], 'iptal edilen teslimin etiketli 3 adedi döner');
    });

    test('5348 E3: gönderilenden fazla alınan parça da etiketin payından düşer', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 7);
      await etiketAc(k, '7');
      const { teslim } = await satirdanGonder(k, '3');
      await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator' ON CONFLICT DO NOTHING", [teslim.hedef.istasyonId]);
      const c = await istek('operator', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: '5', fazlaOnayi: true });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await satirPayi(k), [2, 2, 0]);
    });

    test('5348: gönderilenden az alınan teslim payı bağından çok açmaz', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 7);
      await etiketAc(k, '7');
      const { teslim } = await satirdanGonder(k, '3');
      await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator' ON CONFLICT DO NOTHING", [teslim.hedef.istasyonId]);
      await al(teslim, '2');
      assert.equal((await satirPayi(k))[1], 4);
    });

    test('5348 E4: katılmış kolun etiketi, parçayı işleyen ana işin çıkışıyla düşer; katılmamış işinki düşmez', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 7);
      const kol = await emirAc(await kart('mamul'), [k.hm], [k.a.makine]);
      const { konum } = (await o().sahip.tek<{ konum: number }>(
        `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
         SELECT 'ORN-UET-KOL', $5, b.konum_id, b.malzeme_id, b.parti_id, b.statu_id, $1, 10, 20, NULL, false, 7, $4 FROM stok_bakiye b WHERE b.malzeme_id = $2 AND b.statu_id = $3 AND b.miktar > 0 RETURNING konum_id AS konum`,
        [kol, k.hm, k.statuler.get(10)!, kisiler.get('operator'), randomUUID()]))!;
      await (await op20Basla(k, k.lot.id, false))(4);
      const acik = async () => (await konumunAcikEtiketleri(o().vt, konum)).map((e) => Number(e.acik));
      assert.deepEqual(await acik(), [7]);
      assert.deepEqual([await etiketHalleri(k), await etiketHalleri(k, kol)], [[], [[7, 'sepette', null]]], '5429: katılmamış kolun etiketi kendi emrindedir');
      await o().sahip.sorgu("UPDATE uretim_emri SET birlestigi_emir_id = $2, durum = 'iptal', iptal = now() WHERE id = $1", [kol, k.e]);
      assert.deepEqual(await acik(), [3]);
      assert.deepEqual([await etiketHalleri(k), (await satirPayi(k))[1]], [[[7, 'sepette', null]], 3], '5429: katılınca kökün listesinde, bir kez');
    });

    test('5429: yerinde işlenen parçanın etiketi listede sepetteki paya göre durur; sayım geri alınınca döner', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 7);
      await etiketAc(k, '7');
      assert.deepEqual(await etiketHalleri(k), [[7, 'sepette', null]]);
      const sayAdimda = await op20Basla(k, k.lot.id, false);
      await sayAdimda(4);
      assert.deepEqual([await etiketHalleri(k), (await satirPayi(k))[1]], [[[7, 'sepette', null]], 3]);
      const once = await defter(k);
      await sayAdimda(3);
      assert.deepEqual([await etiketHalleri(k), (await satirPayi(k))[1]], [[[7, 'teslim', 'kapandi']], 0]);
      assert.notDeepEqual(await defter(k), once);
      const okumadan = await defter(k);
      await etiketHalleri(k);
      assert.deepEqual(await defter(k), okumadan, 'okuma stoğu değiştirmez');
      await sayAdimda(3, 'saglam', 0);
      await etiketAc(k, '3');
      assert.deepEqual(await etiketHalleri(k), [[3, 'sepette', null], [7, 'teslim', 'kapandi']], 'yeni etiket güncel, işlenen önceki');
    });

    test('5429: etiketin bir kısmı teslim edilip kalanı yerinde işlenirse yolda, alınınca teslim edilmiştir', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 7);
      await etiketAc(k, '7');
      const { teslim } = await satirdanGonder(k, '3');
      assert.deepEqual(await etiketHalleri(k), [[7, 'sepette', null]]);
      await (await op20Basla(k, k.lot.id, false))(4);
      assert.deepEqual(await etiketHalleri(k), [[7, 'yolda', null]]);
      await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator' ON CONFLICT DO NOTHING", [teslim.hedef.istasyonId]);
      await al(teslim, '3');
      assert.deepEqual(await etiketHalleri(k), [[7, 'teslim', null]]);
    });

    test('5429: işi biten etiket, aynı satırda başka parça kalite kararı beklerken de kapanır', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 10);
      await etiketAc(k, '6');
      await etiketAc(k, '4');
      await (await op20Basla(k, k.lot.id, false))(6);
      await kaliteyeCevir(k, 4, 'serbest', 'karar_bekliyor');
      assert.deepEqual(await etiketHalleri(k), [[4, 'sepette', 'karar-bekliyor'], [6, 'teslim', 'kapandi']]);
      const k2 = await kurulum('12', 3);
      await say(k2.e, k2.lot.id, 9);
      await etiketAc(k2, '6');
      await (await op20Basla(k2, k2.lot.id, false))(6);
      await kaliteyeCevir(k2, 3, 'serbest', 'karar_bekliyor');
      assert.deepEqual(await etiketHalleri(k2), [[6, 'teslim', 'kapandi']], 'bekleyen parça etiketsizdir');
    });

    test('5429: burada kalite kararı bekleyen parçanın etiketi güncel kalır; hatalı ayrılınca kapanan lotun etiketi öncekidir', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 6);
      await etiketAc(k, '6');
      await kaliteyeCevir(k, 6, 'serbest', 'karar_bekliyor');
      assert.deepEqual(await etiketHalleri(k), [[6, 'sepette', 'karar-bekliyor']]);
      await kaliteyeCevir(k, 6, 'karar_bekliyor', 'serbest');
      assert.deepEqual([await etiketHalleri(k), (await satirPayi(k))[1]], [[[6, 'sepette', null]], 6]);
      const k2 = await kurulum('12', 3);
      await say(k2.e, k2.lot.id, 6);
      await etiketAc(k2, '6');
      const h = await hatali(k2, k2.lot.id, 2);
      assert.deepEqual([await etiketHalleri(k2), await satirPayi(k2)], [[[6, 'teslim', 'kapandi']], [6, 0, 6]], 'sağlamların lotu değişti, eski kâğıt kapanan lotundur');
      await kararVer(h.kayitId, 'hurda');
      await etiketAc(k2, '6');
      assert.deepEqual([await etiketHalleri(k2), await satirPayi(k2)], [[[6, 'sepette', null], [6, 'teslim', 'kapandi']], [6, 6, 0]]);
    });

    test('5348 E11: yeniden basım ve aynı istek payı değiştirmez', async () => {
      const k = await kurulum('10', 3);
      await say(k.e, k.lot.id, 7);
      const ilk = await etiketAc(k, '7');
      await (await op20Basla(k, k.lot.id, false))(4);
      const parti = (await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_uretim_etiketi WHERE id = $1', [ilk.id]))!.p;
      const c = await istek<{ etiket: { id: number } } & Hata>('operator', 'POST', '/stok/uretim-etiketleri', {
        istasyonId: k.a.id, malzemeId: k.hm, partiId: parti, statuId: k.statuler.get(10)!, uretimEmriId: k.e, yeniden: true, kaynakKimligi: randomUUID() });
      assert.deepEqual([c.durum, c.govde.etiket?.id], [200, ilk.id], JSON.stringify(c.govde));
      assert.deepEqual(await satirPayi(k), [3, 3, 0]);
    });

    test('5348 E4, E6: sayım eksiği ve başka yere taşıma payı düşürür; fazla sayım ve geri gelen parça en çok kendi adedi kadar etiket ister', async () => {
      const k = await kurulum('12', 3);
      await say(k.e, k.lot.id, 7);
      await etiketAc(k, '7');
      const p = (await o().vt.tek<{ parti: number; konum: number }>('SELECT parti_id::int AS parti, konum_id AS konum FROM stok_uretim_etiketi WHERE uretim_emri_id = $1', [k.e]))!;
      const st = k.statuler.get(10)!;
      const hareket = async (tur: string, kaynak: number | null, hedef: number | null, miktar: number, kalite = 'serbest') => {
        if (kalite === 'serbest') for (const [konum, fark] of [[kaynak, -miktar], [hedef, miktar]] as const) if (konum !== null) {
          const anahtar = [k.hm, konum, p.parti, st, fark];
          const y = await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + $5 WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND statu_id = $4 AND miktar + $5 <> 0 RETURNING id', anahtar);
          if (y.length === 0 && fark > 0) await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', anahtar);
          if (y.length === 0 && fark < 0) await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND statu_id = $4 AND miktar + $5 = 0', anahtar);
        }
        await o().sahip.sorgu(
          `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES (CASE WHEN $1 LIKE 'sayim%' THEN 'sayim' ELSE $1 END, pg_current_xact_id(), $2) RETURNING id),
             h AS (INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, kaynak_konum_id, hedef_konum_id, kaynak_statu_id, hedef_statu_id, miktar, kisi_id, kaynak_kalite_durumu)
                   VALUES ($1, $3, $4, 'kisi', $5::int, $6::int, CASE WHEN $5::int IS NOT NULL THEN $7::int END, CASE WHEN $6::int IS NOT NULL THEN $7::int END, $8, $2, CASE WHEN $5::int IS NOT NULL THEN $9 END) RETURNING id)
           INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`,
          [tur, kisiler.get('depo'), k.hm, p.parti, kaynak, hedef, st, String(miktar), kalite]);
      };
      await hareket('sayim_eksik', p.konum, null, 2);
      assert.deepEqual(await satirPayi(k), [5, 5, 0]);
      await hareket('sayim_eksik', p.konum, null, 1, 'karar_bekliyor');
      assert.deepEqual(await satirPayi(k), [5, 5, 0], 'E2: karar bekleyen satırın çıkışı serbest satırınki değildir');
      await hareket('sayim_fazla', null, p.konum, 1);
      assert.deepEqual(await satirPayi(k), [6, 5, 1]);
      await hareket('transfer', p.konum, kabulYeri, 3);
      assert.deepEqual(await satirPayi(k), [3, 2, 1]);
      await hareket('transfer', kabulYeri, p.konum, 3);
      assert.deepEqual(await satirPayi(k), [6, 5, 1], 'giden etiketli parça etiketiyle döner');
    });

    test('5348: hatalı ayrılınca numarası değişen lotta ilk hareket sayım düzeltmesiyse de sonraki işleme etiketli payı düşürür', async () => {
      const k = await kurulum('20', 3);
      await (await op20Basla(k, k.lot.id, false))(9, 'saglam', 0);
      const sayLotta = async (lotId: number, adet: number, adim: number) => {
        const isEmriId = await adimId(k, (adim + 1) * 10);
        const kisi = await operatorKisi();
        await o().vt.tx((db) => emirSayim(db, kisi, k.e, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId: lotId }), { ilkParca: 'gerekmez', isEmriId }));
      };
      await sayLotta(k.lot.id, 4, 1);
      const c = await istek<HataliCevap & Hata>('operator', 'POST', `/uretim-emirleri/${String(k.e)}/hatali`, { hurdaNedeniKodu: 'ULK-HN', adet: 1, refakatPartisiId: k.lot.id, isEmriId: await adimId(k, 20) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const lot = c.govde.saglamLotu!.id;
      await sayLotta(lot, -2, 1);
      const [satir] = await satirPayi(k);
      await etiketAc(k, String(satir));
      await sayLotta(lot, 3, 1);
      assert.deepEqual(await satirPayi(k), [satir - 3, satir - 3, 0]);
      await sayLotta(lot, 3, 0);
      assert.deepEqual(await satirPayi(k), [satir, satir - 3, 3]);
      await etiketAc(k, '3');
    });

    test('5348: eksinin kapanışı etiketli lot satırından parça götürünce pay düşer; sonra sayılan parça etiketini alır', async (t) => {
      const ayar = 'uretim-emirleri.terminal-malzeme-yok';
      await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, '\"gec\"', $2)", [ayar, kisiler.get('yonetici')]);
      t.after(() => o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [ayar]));
      const k = await kurulum('20', 4);
      const kisi = await operatorKisi();
      const sayLotta = async (adet: number, op: number) => {
        const isEmriId = await adimId(k, op);
        await o().vt.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, kisi, k.e, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId: k.lot.id }), { ilkParca: 'gerekmez', isEmriId })));
      };
      await op20Basla(k, k.lot.id, false);
      await sayLotta(2, 10);
      await sayLotta(4, 20);
      await sayLotta(5, 10);
      await etiketAc(k, '5');
      const op30 = await adimId(k, 30);
      await o().vt.tx((db) => emirBaslat(db, kisi, k.e, undefined, undefined, op30, { refakatPartisiId: k.lot.id, gerekce: null }));
      await sayLotta(4, 30);
      assert.deepEqual(await satirPayi(k), [3, 3, 0]);
      await sayLotta(2, 10);
      assert.deepEqual(await satirPayi(k), [5, 3, 2]);
      await etiketAc(k, '2');
    });

    test('E2: aynı etiket iki kez basılınca bir kez sayılır', async () => {
      const k = await kurulum();
      const saglam = (await hatali(k, k.lot.id)).saglamLotu!.id;
      await say(k.e, saglam, 10);
      const { id } = await etiketAc(k, '5');
      await etiketBas(id);
      await etiketBas(id);
      assert.deepEqual(await kartlar(k), [saglam]);
    });

    test('E3: etiket basıldıktan sonraki hurda ve rework kararı kartı yeniden istemez', async () => {
      for (const karar of ['hurda', 'rework'] as const) {
        const k = await kurulum();
        const h = await hatali(k, k.lot.id);
        await say(k.e, h.saglamLotu!.id, 10);
        await etiketBas((await etiketAc(k, '10')).id);
        assert.deepEqual(await kartlar(k), [], karar);
        await kararVer(h.kayitId, karar);
        assert.ok(!(await kartlar(k)).includes(h.saglamLotu!.id), karar);
        assert.equal((await ozet(h.saglamLotu!.id))![0], 10, karar);
      }
    });

    test('K15, E4, E5: kısmi kararda iptal edilen eski hatalı lotun payı sayılmaz; red kararında hammadde de doğru yazılır', async () => {
      const k = await kurulum();
      const h = await hatali(k, k.lot.id, 3);
      const saglam = h.saglamLotu!.id;
      await say(k.e, saglam, 7);
      assert.equal((await ozet(saglam))![0], 1, '4 hammaddenin 3\'ü hatalının');
      await kararVer(h.kayitId, 'hurda', { adet: 1, beklenenAdet: 3 });
      assert.equal((await ozet(saglam))![0], 1, 'karardan önce ve sonra aynı');
      const k2 = await kurulum();
      const h2 = await hatali(k2, k2.lot.id);
      await say(k2.e, h2.saglamLotu!.id, 3);
      await kararVer(h2.kayitId, 'red');
      assert.deepEqual((await ozet(h2.saglamLotu!.id))!.slice(0, 2), [7, 'hammadde']);
    });

    test('E6: lotsuz yazılan rework kararında pay ikinci kez düşmez', async () => {
      const k = await kurulum('12');
      const h = await hatali(k, k.lot.id, 2);
      await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi DISABLE TRIGGER USER');
      await o().sahip.sorgu('UPDATE stok_refakat_partisi SET adet = 3 WHERE id = $1', [h.karantinaLotu.id]);
      await o().sahip.sorgu('ALTER TABLE stok_refakat_partisi ENABLE TRIGGER USER');
      await kararVer(h.kayitId, 'rework');
      const stok = Number((await o().vt.tek<{ m: string }>('SELECT sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.refakat_partisi_id = $1', [h.saglamLotu!.id]))!.m);
      assert.equal((await ozet(h.saglamLotu!.id))![0], stok, 'kart lotun stoğunu yazar');
    });

    test('E8, E9: OP 10 ve OP 20\'de birer karar bekleyen, kendi adımının girdisini düşer', async () => {
      const k = await kurulum('10', 3);
      await say(k.e, k.lot.id, 6);
      const ilk = (await hatali(k, k.lot.id)).saglamLotu!.id;
      await op20Basla(k, ilk, false);
      const h = await istek<HataliCevap & Hata>('operator', 'POST', `/uretim-emirleri/${String(k.e)}/hatali`, { hurdaNedeniKodu: 'ULK-HN', adet: 1, refakatPartisiId: ilk, isEmriId: await adimId(k, 20) });
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      const son = h.govde.saglamLotu!.id;
      assert.deepEqual((await ozet(son))!.slice(0, 2), [3, 'hammadde'], '4 hammaddenin 1\'i OP 10\'daki hatalının');
      const kisi = await operatorKisi();
      const op10 = await adimId(k, 10);
      await o().vt.tx((db) => emirSayim(db, kisi, k.e, sayimGovdesi.parse({ tur: 'saglam', adet: 3, refakatPartisiId: son }), { ilkParca: 'gerekmez', isEmriId: op10 }));
      assert.deepEqual(await ozet(son), [8, 'hammadde', 10, 20, 'OP 10 sonrası'], '9 işlenmişin 1\'i OP 20\'deki hatalının');
    });

    test('U1: önceki adımda sayılmamış hatalının payı o adımın hammaddesinden düşer; hurda ve red kararı kartı değiştirmez, sonradan sayılınca pay yer değiştirir', async () => {
      const kur = async () => {
        const k = await kurulum();
        await say(k.e, k.lot.id, 8);
        const op20 = await op20Basla(k, k.lot.id, false);
        await op20(8);
        const c = await istek<HataliCevap & Hata>('operator', 'POST', `/uretim-emirleri/${String(k.e)}/hatali`, {
          hurdaNedeniKodu: 'ULK-HN', adet: 1, refakatPartisiId: k.lot.id, isEmriId: await adimId(k, 20), sayilmayanNedeni: 'ORN sayılmayan parça nedeni' });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        const hammadde = async () => ((await o().vt.tx((db) => malzemeKartlari(db, [c.govde.saglamLotu?.id ?? k.lot.id])))[0]?.miktar ?? null);
        return { k, op20, kayitId: c.govde.kayitId, hammadde, lot: c.govde.saglamLotu?.id ?? k.lot.id };
      };
      for (const karar of ['hurda', 'red'] as const) {
        const x = await kur();
        assert.equal(Number(await x.hammadde()), 2, '3 hammaddenin 1\'i hatalının');
        await kararVer(x.kayitId, karar);
        assert.equal(Number(await x.hammadde()), 2, karar);
        await x.op20(1, 'saglam', 0);
        assert.equal(Number(await x.hammadde()), 2, `${karar}: önceki operasyon sayılınca bir kez daha düşmez`);
      }
      const iade = await kur();
      await kararVer(iade.kayitId, 'hurda');
      const c = await istek<Hata>('depo', 'POST', '/stok/teslimler/gonder', { malzemeId: iade.k.hm, miktar: '2', statuId: null, refakatPartisiId: iade.lot, kaynak: { istasyonId: iade.k.a.id }, hedef: { konumId: kabulYeri }, uretimEmriId: iade.k.e, kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, `hurdadan sonra lotun kalanı gönderilir: ${JSON.stringify(c.govde)}`);
      const y = await kur();
      await y.op20(1, 'saglam', 0);
      assert.equal(Number(await y.hammadde()), 2, 'OP 10 sayıldı: hatalının payı artık OP 10 çıktısıdır, kalan 2 hammadde');
    });

    test('5739: bölünmüş işte hurda, kartı parçayı ayıran işin lotundan düşer', async () => {
      const k = await kurulum('8', 3), kisi = await operatorKisi();
      const adimi = async (e: number, op: number): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id::int FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!.id;
      const surumu = async (e: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e]))!.surum;
      await say(k.e, k.lot.id, 8);
      const op10 = await adimi(k.e, 10);
      await o().vt.tx((db) => emirBitir(db, kisi, k.e, undefined, undefined, op10));
      const b = await istek<{ altEmirId: number } & Hata>('yonetici', 'POST', `/adimli-emirler/${String(k.e)}/bol`, { adimSira: 2, adet: 3, birlesmeOpNo: 30, surum: await surumu(k.e) });
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      const kol = b.govde.altEmirId;
      const plan = await istek<Hata>('yonetici', 'POST', `/adimli-emirler/${String(kol)}/birlesme-plani`, { birlesmeOpNo: null, surum: await surumu(kol) });
      assert.equal(plan.durum, 200, JSON.stringify(plan.govde));
      for (const op of [20, 30]) await o().sahip.sorgu("WITH m AS (INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Tezgah', $2) RETURNING id) UPDATE uretim_emirleri_is_emri SET makine_id = (SELECT id FROM m), istasyon_id = $2 WHERE uretim_emri_id = $3 AND op_no = $4", [`KB${String(kol)}-${String(op)}`, k.a.id, kol, op]);
      await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [kol, k.a.id]);
      const lotu = async (e: number): Promise<number> => (await o().vt.tek<{ id: number }>(
        "SELECT id::int FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL AND lot_no NOT LIKE '%-H%' ORDER BY id DESC LIMIT 1", [e]))!.id;
      const kartlar = async () => Promise.all([k.e, kol].map(async (e) => (await ozet(await lotu(e)))?.[0]));
      assert.deepEqual(await kartlar(), [5, 3]);
      for (const e of [k.e, kol]) {
        const [isEmriId, lot] = [await adimi(e, 30), await lotu(e)];
        await o().vt.tx((db) => emirBaslat(db, kisi, e, undefined, undefined, isEmriId, { refakatPartisiId: lot, gerekce: null }));
        const h = await istek<HataliCevap & Hata>('operator', 'POST', `/uretim-emirleri/${String(e)}/hatali`, { hurdaNedeniKodu: 'ULK-HN', adet: 1, refakatPartisiId: lot, isEmriId, sayilmayanNedeni: 'ORN sayılmayan parça nedeni' });
        assert.equal(h.durum, 200, JSON.stringify(h.govde));
        await kararVer(h.govde.kayitId, 'hurda');
      }
      assert.deepEqual(await kartlar(), [4, 2]);
    });

    // 5348 U2: önceki adımları sayılmamış hatalı. Lot n parça, OP 10 ve OP 20 verilen kadar sayılmış; hatalı verilen adımda ayrılır.
    const sayimsiz = async (k: Kurulum, op10: number, op20: number, adimlar: readonly number[]) => {
      const kisi = await operatorKisi();
      let lot = k.lot.id;
      const sayLotta = async (adet: number, op: number) => {
        const isEmriId = await adimId(k, op);
        await o().vt.tx((db) => emirSayim(db, kisi, k.e, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId: lot }), { ilkParca: 'gerekmez', isEmriId }));
      };
      const baslat = async (op: number) => {
        const isEmriId = await adimId(k, op);
        await o().vt.tx((db) => emirBaslat(db, kisi, k.e, undefined, undefined, isEmriId, { refakatPartisiId: lot, gerekce: null }));
      };
      if (op10 > 0) await sayLotta(op10, 10);
      const baslayan = new Set([10, 20]);
      await baslat(20);
      if (op20 > 0) await sayLotta(op20, 20);
      const ayir = async (op: number): Promise<number> => {
        if (!baslayan.has(op)) await baslat(op);
        baslayan.add(op);
        const c = await istek<HataliCevap & Hata>('operator', 'POST', `/uretim-emirleri/${String(k.e)}/hatali`, {
          hurdaNedeniKodu: 'ULK-HN', adet: 1, refakatPartisiId: lot, isEmriId: await adimId(k, op), sayilmayanNedeni: 'ORN sayılmayan parça nedeni' });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        lot = c.govde.saglamLotu!.id;
        return c.govde.kayitId;
      };
      const kayitlar: number[] = [];
      for (const op of adimlar) kayitlar.push(await ayir(op));
      return { lot: () => lot, kayitlar, sayLotta, ayir, sayi: async () => (await ozet(lot))?.[0] ?? null };
    };

    test('5348 U2-a, h, j: iki önceki adımı sayılmamış hatalı kartta bir kez düşer; sonradan sayım, sayımın geri alınması ve karar sayıyı bozmaz', async () => {
      for (const [karar, sonra] of [['hurda', 2], ['red', 2], ['kabul', 3], ['rework', 3], ['iptal', 3]] as const) {
        const k = await kurulum('3', 4);
        const x = await sayimsiz(k, 0, 0, [30]);
        assert.deepEqual((await ozet(x.lot()))!.slice(0, 2), [2, 'hammadde'], karar);
        if (karar === 'iptal') {
          await geriAl(k, x.kayitlar[0]!);
          assert.equal((await ozet((await lotlar(k)).at(-1)!.id))![0], 3);
          continue;
        }
        await kararVer(x.kayitlar[0]!, karar);
        assert.equal(await x.sayi(), sonra, karar);
      }
      const k = await kurulum('3', 4);
      const x = await sayimsiz(k, 0, 0, [30]);
      const sayilar: (string | number | null)[] = [];
      for (const [adet, op] of [[3, 10], [3, 20], [-3, 20], [-3, 10]] as const) {
        await x.sayLotta(adet, op);
        sayilar.push(await x.sayi());
      }
      assert.deepEqual(sayilar, [2, 2, 2, 2]);
    });

    test('5348 U2-b, c, i: hammadde kalmadıysa pay en yakın sayılmış önceki adımdan düşer; iki hatalı aynı parçayı iki kez düşürmez', async () => {
      const c = await sayimsiz(await kurulum('3', 4), 3, 0, [40]);
      assert.equal(await c.sayi(), 2, 'U2-c');
      await kararVer(c.kayitlar[0]!, 'red');
      assert.equal(await c.sayi(), 2, 'U2-c red');
      const b = await sayimsiz(await kurulum('4', 4), 0, 0, [30, 30]);
      assert.equal(await b.sayi(), 2, 'U2-b');
      await kararVer(b.kayitlar[0]!, 'red');
      await kararVer(b.kayitlar[1]!, 'hurda');
      assert.equal(await b.sayi(), 2, 'U2-b karardan sonra');
      const i = await sayimsiz(await kurulum('4', 4), 4, 1, [30, 40]);
      assert.deepEqual(await ozet(i.lot()), [2, 'hammadde', 10, 20, 'OP 10 sonrası'], 'U2-i: OP 10 parçası OP 30, OP 20 parçası OP 40 hatalısının');
      const iki = await sayimsiz(await kurulum('3', 4), 1, 0, [30, 40]);
      assert.equal(await iki.sayi(), 1, 'elde 1 işlenmiş, 2 hammadde: ikisi hatalının');
    });

    test('5348 U2-d, f: ileri adımın parçasından ve karşılığı olmayan yerden pay düşülmez', async () => {
      const k = await kurulum('3', 4);
      const x = await sayimsiz(k, 3, 3, [20]);
      assert.deepEqual(await ozet(x.lot()), [3, 'hammadde', 20, 30, 'OP 20 sonrası']);
    });

    test('5348 U2-g: iki lotlu işte pay yalnız hatalının lotundan düşer', async () => {
      const k = await kurulum('3', 4);
      const iki = (await verVeAl(k.e, k.hm, k.a.id, '4')).malzemeKarti!;
      const x = await sayimsiz(k, 3, 3, []);
      await x.ayir(20);
      assert.deepEqual([await x.sayi(), (await ozet(iki.id))![0]], [3, 4], 'kendi lotunda karşılığı yok; öteki lotun hammaddesi düşmez');
      await x.sayLotta(-3, 20);
      assert.deepEqual([await x.sayi(), (await ozet(iki.id))![0]], [2, 4]);
    });

    test('5348 U2-k, l: pay adımın girdi miktarıdır; Basılacaklar, hazırlık listesi ve kart aynı adedi bilir', async () => {
      const k = await kurulum('6', 4, '2');
      const x = await sayimsiz(k, 0, 0, [30]);
      assert.equal(await x.sayi(), 4);
      assert.deepEqual(await kartlar(k), [x.lot()]);
      const tek = await kurulum('1', 4);
      const t = await sayimsiz(tek, 1, 0, []);
      const c = await istek<HataliCevap & Hata>('operator', 'POST', `/uretim-emirleri/${String(tek.e)}/hatali`, {
        hurdaNedeniKodu: 'ULK-HN', adet: 1, refakatPartisiId: t.lot(), isEmriId: await adimId(tek, 20), sayilmayanNedeni: 'ORN sayılmayan parça nedeni' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await kartlar(tek), [], 'tek parçası hatalı olan lota kart istenmez');
    });

    test('E16: kartı etiketle karşılanan lot başka istasyona gidince teslimin kâğıdı bekler', async () => {
      const k = await kurulum('10');
      await say(k.e, k.lot.id, 10);
      await etiketBas((await etiketAc(k, '10')).id);
      const oteki = await istasyon();
      const t = (await gonder({ malzemeId: k.hm, miktar: '10', statuId: k.statuler.get(10), refakatPartisiId: k.lot.id, kaynak: { istasyonId: k.a.id }, hedef: { istasyonId: oteki.id }, uretimEmriId: k.e })).teslim;
      const [once, etiketli] = [await bekleyen(k.e), (await o().vt.sorgu('SELECT 1 FROM stok_uretim_etiketi_teslim WHERE teslim_id = $1', [t.id])).length > 0];
      assert.deepEqual([once, etiketli], [[], true], 'teslimin bütün payı basılı üretim etiketiyle gider (4570)');
    });

    test('E17, E18: hatalı lotun numarası ya da eski kartı hatalı parça etiketini açar; yalnız basılamayan seçilirse iki neden yazar, baskı kaydı açılmaz', async () => {
      const k = await kurulum();
      const h = await hatali(k, k.lot.id);
      const ara = async (q: string) => {
        const c = await istek<BulCevabi>('depo', 'GET', `/etiket-merkezi/bul?q=${encodeURIComponent(q)}`);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        return { bulunan: c.govde.kayitlar.map((x) => `${x.tur}:${String(x.id)}`), neden: c.govde.neden };
      };
      const etiket = { bulunan: [`hatali-parca:${String(h.kayitId)}`], neden: null };
      for (const q of [`${k.lot.lotNo}-H`, `LOT:${k.lot.lotNo}-H`, `RP:${String(h.karantinaLotu.id)}`]) assert.deepEqual(await ara(q), etiket, q);
      assert.deepEqual((await ara(k.lot.lotNo)).bulunan.sort(), [`hatali-parca:${String(h.kayitId)}`, `malzeme-karti:${String(h.saglamLotu!.id)}`]);
      await o().sahip.sorgu(`INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet)
        SELECT uretim_emri_id, 90, malzeme_id, acan_kisi_id, $2, 5 FROM stok_refakat_partisi WHERE id = $1`, [h.saglamLotu!.id, `${k.lot.lotNo}-Z`]);
      const bos = (await lotlar(k)).find((l) => l.ek === '-Z')!.id;
      assert.deepEqual(await ara(`RP:${String(bos)}`), { bulunan: [], neden: `${k.lot.lotNo}-Z için stok yok; adet bilinmiyor.` });
      const say = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM etiket_merkezi_baski'))!.n;
      const once = await say();
      const c = await yazdir('depo', 'malzeme-karti', [h.karantinaLotu.id, bos]);
      assert.deepEqual([c.durum, c.govde.mesaj], [404, `${k.lot.lotNo}-H hatalı parça; hatalı parça etiketini basın. ${k.lot.lotNo}-Z için stok yok; adet bilinmiyor.`]);
      assert.equal(await say(), once);
    });

    test('E10: rework lotunda yeniden bulunan hatalının payı o lottan düşer, ana lottan düşmez', async () => {
      const k = await kurulum('12');
      const h = await hatali(k, k.lot.id, 2);
      const saglam = h.saglamLotu!.id;
      await kararVer(h.kayitId, 'rework');
      const w = (await o().vt.tek<{ id: number; e: number }>('SELECT id::int, uretim_emri_id::int AS e FROM stok_refakat_partisi WHERE lot_no = $1', [`${k.lot.lotNo}-W1`]))!;
      const kol = { ...k, e: w.e };
      const y = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('yonetici')!)))!;
      const bosMakine = (await o().sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, 'Tezgah', $2) RETURNING id", [`KMW-${String(k.a.id)}`, k.a.id]))!.id;
      for (const i of await o().vt.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [kol.e])) {
        await o().vt.tx((db) => isEmriKaynagiYaz(db, y, i.id, { tur: 'makine', id: bosMakine }));
      }
      await basla(kol.e, w.id);
      assert.deepEqual([(await ozet(w.id))![0], (await ozet(saglam))![0]], [2, 10]);
      // Rework adımında parçanın bir kısmı ayrılamaz; lotun ikisi de yeniden hatalıdır.
      const yeni = await hatali(kol, w.id, 2);
      assert.deepEqual([await ozet(yeni.saglamLotu?.id ?? w.id), await ozet(yeni.karantinaLotu.id), (await ozet(saglam))![0]], [null, null, 10]);
      assert.deepEqual((await terminalHatalilari(k, k.a.id, kol.e)).map((x) => [x[1], x[3]]).sort(), [[2, null], [2, 'rework']], 'D5: kolun işinde kolu doğuran ve kolda bulunan hatalı görünür');
      const anaIsi = async () => (await terminalHatalilari(k)).map((x) => [x[1], x[3]]).sort();
      assert.deepEqual(await anaIsi(), [[2, 'rework']], 'D5: katılmamış kolun hatalısı ana işte görünmez');
      await o().sahip.sorgu("UPDATE uretim_emri SET birlestigi_emir_id = $2, durum = 'iptal', iptal = now() WHERE id = $1", [kol.e, k.e]);
      assert.deepEqual(await anaIsi(), [[2, null], [2, 'rework']], 'D5: katılan kolun hatalısı ana işte görünür');
    });

    test('E11: ilk parça kararı bekleyen parça hatalı değildir; kart onu da yazar', async () => {
      const k = await kurulum('1');
      const kisi = await operatorKisi();
      await o().vt.tx((db) => emirSayim(db, kisi, k.e, sayimGovdesi.parse({ tur: 'saglam', adet: 1, refakatPartisiId: k.lot.id }), { ilkParca: 'gerekli' }));
      const durum = (await o().vt.tek<{ d: string }>("SELECT string_agg(DISTINCT b.kalite_durumu, ',') AS d FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.refakat_partisi_id = $1 AND b.miktar > 0", [k.lot.id]))!.d;
      assert.deepEqual([durum, (await ozet(k.lot.id))![0]], ['karar_bekliyor', 1]);
    });

    test('E14: iki girdili adımda pay parçanın lotundan düşer; ikinci malzemenin hatalı parçaya takılanı da bekler, kartı kalanını yazar', async () => {
      const [mm, hm, yan, a, b] = [await kart('mamul'), await kart('hammadde'), await kart('hammadde'), await istasyon(), await istasyon()];
      const e = await emirAc(mm, [hm, yan], [a.makine, b.makine]);
      await malKabul(hm); await malKabul(yan);
      const [lot, ikinci] = [(await verVeAl(e, hm, a.id)).malzemeKarti!, (await verVeAl(e, yan, a.id)).malzemeKarti!];
      await basla(e, lot.id);
      const h = await hatali({ mm, hm, a, e, lot, statuler: new Map() }, lot.id);
      assert.deepEqual([(await ozet(h.saglamLotu!.id))![0], (await ozet(ikinci.id))![0]], [3, 3]);
    });

    test('E15: etiketten sonra sayım geri alınırsa kart kalan işlenmemiş parça için bekler; geri alınan yeniden sayılınca beklemez', async () => {
      const k = await kurulum();
      const saglam = (await hatali(k, k.lot.id)).saglamLotu!.id;
      await say(k.e, saglam, 10);
      await etiketBas((await etiketAc(k, '10')).id);
      assert.deepEqual(await kartlar(k), []);
      await say(k.e, saglam, -2);
      assert.deepEqual([(await ozet(saglam))!.slice(0, 2), await kartlar(k)], [[2, 'hammadde'], [saglam]]);
      await say(k.e, saglam, 2);
      assert.deepEqual(await kartlar(k), []);
    });

    test('5349: payı ayrılmamış eski hatalının payı sağlam lottan düşer; kendi payını taşıyanınki ikinci kez düşmez; ikisinin de kartı basılmaz', async () => {
      for (const eski of [false, true]) {
        const k = await kurulum();
        const h = await hatali(k, k.lot.id);
        if (eski) await eskiKayitYap(k, h);
        const saglam = h.saglamLotu!.id;
        assert.deepEqual([(await ozet(saglam))![0], await ozet(h.karantinaLotu.id), await kartlar(k)], [10, null, [saglam]], String(eski));
      }
    });

    test('5349: eski kayıtta da lotun kalan malzemesi yalnız hatalının payıysa sağlam kart beklemez, nedeni okunur', async () => {
      const k = await kurulum('2');
      const h = await hatali(k, k.lot.id, 2);
      await eskiKayitYap(k, h);
      assert.deepEqual(await kartlar(k), []);
      const c = await yazdir('depo', 'malzeme-karti', [h.saglamLotu?.id ?? k.lot.id]);
      assert.deepEqual([c.durum, /karar bekleyen hatalı parçanın\.$/.test(c.govde.mesaj)], [404, true], c.govde.mesaj);
    });

    test('K17: hatalısı olmayan ve yoldaki lotun kartı bugünkü adedi yazar', async () => {
      const k = await kurulum('10');
      assert.deepEqual((await ozet(k.lot.id))!.slice(0, 2), [10, 'hammadde']);
      const yoldaki = (await gonder({ malzemeId: k.hm, miktar: '4', kaynak: { konumId: kabulYeri }, hedef: { istasyonId: k.a.id }, uretimEmriId: k.e })).teslim;
      assert.deepEqual([(await ozet(yoldaki.malzemeKarti!.id))![0], await kartlar(k)], [4, [yoldaki.malzemeKarti!.id]]);
    });


    test('E19: etiketli lot bütünüyle başka istasyona gidip alınınca etiketler kartın yerini tutmayı sürdürür', async () => {
      const k = await kurulum('10');
      await say(k.e, k.lot.id, 10);
      await etiketBas((await etiketAc(k, '10')).id);
      assert.equal(await etiketliHal(k.lot.id), 'etiketli');
      const oteki = await istasyon();
      const t = (await gonder({ malzemeId: k.hm, miktar: '10', statuId: k.statuler.get(10), refakatPartisiId: k.lot.id, kaynak: { istasyonId: k.a.id }, hedef: { istasyonId: oteki.id }, uretimEmriId: k.e })).teslim;
      const c = await istek<Hata>('operator', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: '10' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual((await ozet(k.lot.id))?.slice(0, 2), [10, 'hammadde']);
      assert.equal(await etiketliHal(k.lot.id), 'etiketli');
      assert.deepEqual(await kartlar(k), []);
    });

    test('E20: iki ayrı adımın kısmi etiketleri toplanıp lotun tamamı sayılmaz; aynı parça iki kez etiketlenmiş olabilir', async () => {
      const k = await kurulum('10', 3);
      await say(k.e, k.lot.id, 10);
      await etiketBas((await etiketAc(k, '5')).id);
      await (await op20Basla(k, k.lot.id))(5);
      const parti = (await o().vt.tek<{ id: number }>(
        `SELECT b.parti_id::int AS id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
          WHERE p.refakat_partisi_id = $1 AND b.miktar > 0 AND b.statu_id = $2`, [k.lot.id, k.statuler.get(20)!]))!.id;
      const c = await istek<{ etiket: { id: number } }>('operator', 'POST', '/stok/uretim-etiketleri', {
        istasyonId: k.a.id, malzemeId: k.hm, partiId: parti, statuId: k.statuler.get(20), uretimEmriId: k.e, miktar: '5', kaynakKimligi: randomUUID() });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await etiketBas(c.govde.etiket.id);
      assert.equal(await etiketliHal(k.lot.id), 'basilir', 'OP 10 etiketi 5, OP 20 etiketi 5; lotta 10 parça var');
    });
  });
});
