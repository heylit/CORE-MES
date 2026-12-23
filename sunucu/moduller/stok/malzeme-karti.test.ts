import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { RefakatKartlariCevabi as ArkonKartlariCevabi } from '#paylasilan/sozlesme/arkon.ts';
import type { BekleyenlerCevabi, KayitCiktiCevabi, YazdirCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { malzemeIstegiCevabi, toplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { OkutCozCevabi, Teslim, TeslimCevabi, ToplamaAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { adimMatrisiCevabi, sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { adimStatusuCozucusu, malzemeKartlari, teslimEtiketleri } from './disari.ts';
import { lotunSonSarfi, tuketenLot } from './sorgular.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';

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

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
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
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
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
    for (const y of ['MALZEME KARTI', lot.lotNo, 'OP 20', 'sonrası', `Teslim ${t.no}`]) assert.ok(yazilar.includes(y), `${y}: ${JSON.stringify(yazilar)}`);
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
      for (const m of ['MALZEME ETİKETİ', c.teslim.no, `Lot ${s.lt.lotNo}`]) assert.ok(yazilar.includes(m), `${m}: ${JSON.stringify(yazilar)}`);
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
});
