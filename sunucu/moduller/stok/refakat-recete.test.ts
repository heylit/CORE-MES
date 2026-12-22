import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { malzemeIstegiCevabi, refakatLotaBaglaCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { MalzemeIstegiCevabi, RefakatPartisiCevabi, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { modulAyariDegistir } from '../ayarlar/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { bilesenIkamesiYap, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimStatusuCozucusuKaydet, uretimSayimiYansit } from './servis.ts';
import * as sorgular from './sorgular.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4348 A1: emre verilen lotun malzemesi emrin reçetesinde (onaylı ikame dahil) yoksa kartı açan ve lota bağlayan her yol aynı denetimi
// yapar. Uyarır (varsayılan): Okut onay ister, teslim ve lota bağlama geçer ve uyarıyı döner; her geçiş denetim kaydına iz yazar.
// Durdurur: kart açılmaz, teslim ve bağlama reddedilir, hareket yazılmaz. Sayım hiç durmaz.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'] };
const IZ_YOLU = '/stok/refakat-partileri/recete-disi';
interface Hata { kod: string; mesaj: string; alan?: string; ayrinti?: { receteDisi?: boolean } }

describe('stok: refakat kartında reçete dışı lot (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let denemeProjeId = 0;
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
  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['RCT-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'RCT-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`rct-dnm-${sira}`, tur, sira, JSON.stringify({ id: `rct-dnm-${sira}`, com: { ad: `ORN reçete deneme ${sira}`, birim: 'kg' } }), kisiler.get('yonetici')],
    ))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number; tip: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`RIM${sira}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`RIS${sira}`, `Deneme istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    const tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, 'Deneme tipi', 'TAL') RETURNING id", [`RT-${sira}`]))!.id;
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`RTM-${ist}`, 'Tezgah', ist]))!.id;
    return { id: ist, makine, tip };
  }
  // Emrin kaynak rotası gerçek bir revizyon olmalı; iptal durumunda açılır ki tekil dizinlere çarpmasın.
  const revizyonlar = new Map<number, Promise<number>>();
  const revizyon = (malzemeNo: number): Promise<number> => {
    let id = revizyonlar.get(malzemeNo);
    if (!id) {
      id = o().sahip.tek<{ id: number }>(
        `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
         SELECT k.no, 'yarimamul', 'ZZ', 'iptal', p.id, p.id, now() FROM malzeme_katalog_karti k, (SELECT min(id) AS id FROM kisi) p WHERE k.no = $1 RETURNING id`,
        [malzemeNo]).then((r) => r!.id);
      revizyonlar.set(malzemeNo, id);
    }
    return id;
  };
  // Emir 10 adet; adımlar sırayla verilen bileşenleri taşır (boş liste: reçetesiz emir).
  async function emir(ym: number, ist: { makine: number; tip: number }, adimlar: number[][]): Promise<number> {
    if (!kisiler.has('planlama_proje')) await kisiEkle('planlama_proje', 'planlama_proje');
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const adim = (n: number, bilesenler: number[]): IsEmriGirdisi => ({
      sira: n, opNo: n * 10, ad: `Adım ${n}`, operasyonTipiId: ist.tip, kaynak: { tur: 'makine', id: ist.makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: bilesenler.map((malzemeNo) => ({ malzemeNo, miktar: '2' })),
    });
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId: denemeProjeId, malzemeNo: ym, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(ym), isEmirleri: adimlar.map((b, i) => adim(i + 1, b)),
    }))).uretimEmriId;
  }
  const kabulKonumu = async (): Promise<number> => (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
  const malKabul = async (malzemeId: number, miktar: string): Promise<{ id: number; lotNo: string }> => {
    const c = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const p = (await o().vt.tek<{ id: number; lot_no: string }>('SELECT id, lot_no FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!;
    return { id: p.id, lotNo: p.lot_no };
  };
  const ac = (uretimEmriId: number, g: Record<string, unknown>) => istek<RefakatPartisiCevabi & Hata>('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId, ...g });
  const izler = async (uretimEmriId: number) => (await o().vt.sorgu<{ govde: { yol: string; malzemeId: number; refakatPartisiId: number | null; metin: string; kip: string } }>(
    "SELECT govde FROM denetim_kaydi WHERE yol = $1 AND (govde->>'uretimEmriId')::int = $2 ORDER BY id", [IZ_YOLU, uretimEmriId])).map((x) => x.govde);
  const kartSayisi = async (uretimEmriId: number, malzemeId: number): Promise<number> =>
    (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND malzeme_id = $2', [uretimEmriId, malzemeId]))!.n;
  const hareketSayisi = async (): Promise<number> => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi'))!.n;
  const kip = async (deger: 'gec' | 'durdur', beklenen: 'gec' | 'durdur') => {
    await o().vt.tx((db) => modulAyariDegistir(db, kisiler.get('yonetici')!, 'stok.recete-disi-lot', deger, beklenen, { modul: 'stok', yetki: 'ayarlar.yaz', yol: '/test' }));
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_refakat_recete');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.RECETE', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator']) await kisiEkle(rol, rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  test('Okut: reçete dışı lot onaysız 409 receteDisi, kart açılmaz; "Yine de aç" kartı açar ve iz yazar; reçete içi, ikame ve reçetesiz emir uyarmaz; adet emrin kalanını geçmez', async () => {
    const [ym, hm, disari, ana, alt] = [await kart('yarimamul'), await kart('hammadde'), await kart('hammadde'), await kart('hammadde'), await kart('hammadde')];
    const ist = await istasyon();
    const e = await emir(ym, ist, [[hm, ana], []]);
    const recetesiz = await emir(ym, ist, [[]]);
    await o().vt.tx((db) => bilesenIkamesiYap(db, kisiler.get('yonetici')!, { uretimEmriId: e, anaNo: ana, alternatifNo: alt, kaynak: 'Satın alma ST-DENEME' }));

    const disLot = await malKabul(disari, '500');
    const onaysiz = await ac(e, { lotKodu: `LOT:${disLot.lotNo}` });
    assert.deepEqual([onaysiz.durum, onaysiz.govde.ayrinti?.receteDisi], [409, true], JSON.stringify(onaysiz.govde));
    assert.match(onaysiz.govde.mesaj, /emir .* reçetesinde yok\. Yanlış lot olabilir\.$/);
    assert.deepEqual([await kartSayisi(e, disari), await izler(e)], [0, []], 'kart açılmaz, iz yazılmaz');

    const onayli = await ac(e, { lotKodu: `LOT:${disLot.lotNo}`, receteDisiOnay: true });
    assert.equal(onayli.durum, 200, JSON.stringify(onayli.govde));
    assert.equal(onayli.govde.refakat.adet, 10, 'brüt yok: emrin kalanı (lot 500 kg olsa da)');
    const iz = await izler(e);
    assert.deepEqual(iz.map((x) => [x.yol, x.malzemeId, x.refakatPartisiId, x.kip]), [['okut', disari, onayli.govde.refakat.id, 'gec']]);
    assert.equal(iz[0]!.metin, onaysiz.govde.mesaj);
    // İkinci reçete dışı kart: kalan 0, adet önerisi emri aşmaz.
    const ikinci = await ac(e, { lotKodu: `LOT:${(await malKabul(disari, '500')).lotNo}`, receteDisiOnay: true });
    assert.equal(ikinci.durum, 200, JSON.stringify(ikinci.govde));
    assert.equal(ikinci.govde.refakat.adet, null, 'kalan kalmadı');
    // Aynı lot yeniden okutulunca var olan kart döner, yeni iz yazılmaz.
    assert.equal((await ac(e, { lotKodu: `LOT:${disLot.lotNo}` })).govde.refakat.id, onayli.govde.refakat.id);
    assert.equal((await izler(e)).length, 2);

    for (const m of [hm, ana, alt]) {
      const c = await ac(e, { lotKodu: `LOT:${(await malKabul(m, '20')).lotNo}` });
      assert.equal(c.durum, 200, `${m}: ${JSON.stringify(c.govde)}`);
    }
    assert.equal((await izler(e)).length, 2, 'reçete içi ve ikame iz yazmaz');
    const r = await ac(recetesiz, { lotKodu: `LOT:${(await malKabul(disari, '5')).lotNo}` });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual(await izler(recetesiz), [], 'reçetesiz emirde denetim yok');

    // Sepetten dönüştürme aynı denetimden geçer; onay uçtan servise taşınır.
    const sepetLot = await malKabul(disari, '30');
    const satir = await istek<{ satirlar: { id: number; partiId: number | null }[] }>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: disari, miktar: '3', kaynakKonumId: await kabulKonumu(), partiId: sepetLot.id });
    assert.equal(satir.durum, 200, JSON.stringify(satir.govde));
    const satirId = satir.govde.satirlar.find((x) => x.partiId === sepetLot.id)!.id;
    const e2 = await emir(ym, ist, [[hm]]);
    assert.equal((await ac(e2, { sepetSatirId: satirId })).durum, 409);
    const sepetten = await ac(e2, { sepetSatirId: satirId, receteDisiOnay: true });
    assert.equal(sepetten.durum, 200, JSON.stringify(sepetten.govde));
    assert.deepEqual((await izler(e2)).map((x) => x.yol), ['okut']);
  });

  test('Durdurur: Okut onaylı da olsa kart açmaz, hareket yazmaz; depo teslimi reddedilir; lota bağlama yapılmaz', async () => {
    const [ym, hm, disari] = [await kart('yarimamul'), await kart('hammadde'), await kart('hammadde')];
    const ist = await istasyon();
    const e = await emir(ym, ist, [[hm]]);
    const lot = await malKabul(disari, '50');
    await kip('durdur', 'gec');
    try {
      const hareket = await hareketSayisi();
      const okut = await ac(e, { lotKodu: `LOT:${lot.lotNo}`, receteDisiOnay: true });
      assert.deepEqual([okut.durum, okut.govde.alan], [400, 'uretimEmriId'], JSON.stringify(okut.govde));
      assert.match(okut.govde.mesaj, /Ayar Durdurur: kart açılmaz\.$/);

      const iste = await istek<MalzemeIstegiCevabi & Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac',
        { malzemeId: disari, miktar: '3', istasyonId: null, uretimEmriId: e, not: null, kaynakKimligi: randomUUID() });
      assert.equal(iste.durum, 200, JSON.stringify(iste.govde));
      const teslim = await istek<MalzemeIstegiCevabi & Hata>('depo', 'POST', `/stok/malzeme-istekleri/${iste.govde.istek.id}/teslim-et`,
        { surum: iste.govde.istek.surum, karsilanan: '3', kaynakKonumId: await kabulKonumu(), partiId: lot.id, istasyonId: ist.id });
      assert.equal(teslim.durum, 400, JSON.stringify(teslim.govde));
      assert.match(teslim.govde.mesaj, /Ayar Durdurur: kart açılmaz, teslim yapılmadı\.$/);
      assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim WHERE uretim_emri_id = $1', [e]))!.n, 0, 'teslim yazılmaz');

      const istisna = (await o().vt.tx((db) => sorgular.istisnaKartiAc(db, { uretimEmriId: e, malzemeId: disari, kisiId: kisiler.get('depo')! })))!;
      const surum = (await o().vt.tek<{ surum: number }>('SELECT surum FROM stok_refakat_partisi WHERE id = $1', [istisna]))!.surum;
      const bagla = await istek<Hata>('depo', 'POST', `/stok/refakat-partileri/${istisna}/lota-bagla`, { kod: `LOT:${lot.lotNo}`, surum });
      assert.deepEqual([bagla.durum, bagla.govde.alan], [400, 'kod'], JSON.stringify(bagla.govde));
      assert.equal((await o().vt.tek<{ parti_id: number | null }>('SELECT parti_id FROM stok_refakat_partisi WHERE id = $1', [istisna]))!.parti_id, null);

      assert.deepEqual([await kartSayisi(e, disari), await hareketSayisi(), await izler(e)], [1, hareket, []], 'yalnız elle açılan istisna kartı; hareket ve iz yok');
    } finally {
      await kip('gec', 'durdur');
    }
  });

  test('Uyarır: depo teslimi kartı açar, uyarıyı acilanKartlar\'da döner ve iz yazar; lota bağlama bağlar, uyarıyı döner ve iz yazar', async () => {
    const [ym, hm, disari] = [await kart('yarimamul'), await kart('hammadde'), await kart('hammadde')];
    const ist = await istasyon();
    const e = await emir(ym, ist, [[hm]]);
    const lot = await malKabul(disari, '50');
    const iste = await istek<MalzemeIstegiCevabi & Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac',
      { malzemeId: disari, miktar: '3', istasyonId: null, uretimEmriId: e, not: null, kaynakKimligi: randomUUID() });
    assert.equal(iste.durum, 200, JSON.stringify(iste.govde));
    const teslim = await istek<MalzemeIstegiCevabi & Hata>('depo', 'POST', `/stok/malzeme-istekleri/${iste.govde.istek.id}/teslim-et`,
      { surum: iste.govde.istek.surum, karsilanan: '3', kaynakKonumId: await kabulKonumu(), partiId: lot.id, istasyonId: ist.id });
    assert.equal(teslim.durum, 200, JSON.stringify(teslim.govde));
    const acilan = malzemeIstegiCevabi.parse(teslim.govde).acilanKartlar ?? [];
    assert.equal(acilan.length, 1, JSON.stringify(teslim.govde));
    assert.match(acilan[0]!.uyari ?? '', /reçetesinde yok\. Yanlış lot olabilir\.$/);
    assert.deepEqual((await izler(e)).map((x) => [x.yol, x.refakatPartisiId]), [['teslim', acilan[0]!.id]]);

    const e2 = await emir(ym, ist, [[hm]]);
    const istisna = (await o().vt.tx((db) => sorgular.istisnaKartiAc(db, { uretimEmriId: e2, malzemeId: disari, kisiId: kisiler.get('depo')! })))!;
    const surum = (await o().vt.tek<{ surum: number }>('SELECT surum FROM stok_refakat_partisi WHERE id = $1', [istisna]))!.surum;
    const bagla = await istek<Hata>('depo', 'POST', `/stok/refakat-partileri/${istisna}/lota-bagla`, { kod: `LOT:${lot.lotNo}`, surum });
    assert.equal(bagla.durum, 200, JSON.stringify(bagla.govde));
    const c = refakatLotaBaglaCevabi.parse(bagla.govde);
    assert.deepEqual([c.refakat.partiId, typeof c.uyari], [lot.id, 'string']);
    assert.deepEqual((await izler(e2)).map((x) => [x.yol, x.refakatPartisiId]), [['lota-bagla', istisna]]);
  });

  test('4706: üretim lotu da aynı denetimden geçer: Durdurur lot doğurmaz ve teslimi reddeder; Uyarır lotla uyarır ve iz yazar; sepette onay sorulur', async () => {
    const akis = (acik: boolean) => o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', $1::jsonb, min(id) FROM kisi
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(acik)]);
    const [ym, hm, disari] = [await kart('yarimamul'), await kart('hammadde'), await kart('hammadde')];
    const ist = await istasyon();
    const lot = await malKabul(disari, '50');
    const kabul = await kabulKonumu();
    const ver = (uretimEmriId: number) => istek<TeslimCevabi & Hata>('depo', 'POST', '/stok/teslimler/gonder',
      { malzemeId: disari, miktar: '3', partiId: lot.id, statuId: null, kaynak: { konumId: kabul }, hedef: { istasyonId: ist.id }, uretimEmriId, kaynakKimligi: randomUUID() });
    const lotNolari = async (e: number) => (await o().vt.sorgu<{ id: number; lot_no: string | null }>('SELECT id::int, lot_no FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id', [e]));
    await akis(true);
    try {
      const e = await emir(ym, ist, [[hm]]);
      await kip('durdur', 'gec');
      try {
        const hareket = await hareketSayisi();
        const red = await ver(e);
        assert.equal(red.durum, 400, JSON.stringify(red.govde));
        assert.match(red.govde.mesaj, /Ayar Durdurur: kart açılmaz, teslim yapılmadı\.$/);
        assert.deepEqual([await lotNolari(e), await hareketSayisi(), await izler(e)], [[], hareket, []]);
      } finally {
        await kip('gec', 'durdur');
      }
      const c = await ver(e);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const [ul] = await lotNolari(e);
      assert.match(ul!.lot_no ?? '', /^UL-/);
      assert.match(c.govde.acilanKartlar?.[0]?.uyari ?? '', /reçetesinde yok\. Yanlış lot olabilir\.$/);
      assert.deepEqual((await izler(e)).map((x) => [x.yol, x.refakatPartisiId]), [['teslim', ul!.id]]);

      const satir = await istek<{ satirlar: { id: number; partiId: number | null }[] }>('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: disari, miktar: '4', kaynakKonumId: kabul, partiId: lot.id });
      assert.equal(satir.durum, 200, JSON.stringify(satir.govde));
      const sepetSatirId = satir.govde.satirlar.find((x) => x.partiId === lot.id)!.id;
      const e2 = await emir(ym, ist, [[hm]]);
      const onaysiz = await ac(e2, { sepetSatirId });
      assert.deepEqual([onaysiz.durum, onaysiz.govde.ayrinti?.receteDisi, await lotNolari(e2)], [409, true, []], JSON.stringify(onaysiz.govde));
      const onayli = await ac(e2, { sepetSatirId, receteDisiOnay: true });
      assert.equal(onayli.durum, 200, JSON.stringify(onayli.govde));
      const [ul2] = await lotNolari(e2);
      assert.match(ul2!.lot_no ?? '', /^UL-/);
      assert.deepEqual((await izler(e2)).map((x) => x.refakatPartisiId), [ul2!.id]);
    } finally {
      await akis(false);
    }
  });

  // 4494 D2 (Test T11): emrin tek lotuyla lot bekleyen kartı kendiliğinden bağlama da reçete denetiminden geçer. Durdurur'da bağlanmaz,
  // lotlu teslim bugünkü gibi reddedilir; Uyarır'da bağlanır, reçete dışı izi ve tek lot izi birer kez yazılır.
  test('4494 D2: reçete dışı tek lot: Durdurur lot bekleyen kartı bağlamaz ve teslimi reddeder; Uyarır bağlar ve iz yazar', async () => {
    const [ym, hm, disari] = [await kart('yarimamul'), await kart('hammadde'), await kart('hammadde')];
    const ist = await istasyon();
    const lot = await malKabul(disari, '50');
    const kabul = await kabulKonumu();
    const depo = kisiler.get('depo')!;
    // Emrin lotu: emre yazılmış sarf (fişiyle, tek işlemde).
    const sarf = (e: number) => o().sahip.sorgu(
      `WITH h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, miktar, kisi_id, cikis_nedeni, uretim_emri_id, parti_id, parti_secimi)
         VALUES ('cikis', $1, $2, '1', $3, 'uretime_sarf', $4, $5, 'kisi') RETURNING id),
       f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('cikis', pg_current_xact_id(), $3) RETURNING id),
       s AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
       SELECT id FROM h`, [disari, kabul, depo, e, lot.id]);
    const durum = async (e: number) => {
      const istisna = (await o().vt.tx((db) => sorgular.istisnaKartiAc(db, { uretimEmriId: e, malzemeId: disari, kisiId: depo })))!;
      await sarf(e);
      const iste = await istek<MalzemeIstegiCevabi & Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac',
        { malzemeId: disari, miktar: '3', istasyonId: null, uretimEmriId: e, not: null, kaynakKimligi: randomUUID() });
      assert.equal(iste.durum, 200, JSON.stringify(iste.govde));
      const teslim = await istek<MalzemeIstegiCevabi & Hata>('depo', 'POST', `/stok/malzeme-istekleri/${iste.govde.istek.id}/teslim-et`,
        { surum: iste.govde.istek.surum, karsilanan: '3', kaynakKonumId: kabul, partiId: lot.id, istasyonId: ist.id });
      const parti = (await o().vt.tek<{ parti_id: number | null }>('SELECT parti_id FROM stok_refakat_partisi WHERE id = $1', [istisna]))!.parti_id;
      return { istisna, teslim, parti };
    };
    const tekLotIzi = async (e: number) => (await o().vt.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM denetim_kaydi WHERE yol = '/stok/refakat-partileri/tek-lot' AND (govde->>'uretimEmriId')::int = $1", [e]))!.n;

    const e1 = await emir(ym, ist, [[hm]]);
    await kip('durdur', 'gec');
    try {
      const d = await durum(e1);
      assert.equal(d.teslim.durum, 400, JSON.stringify(d.teslim.govde));
      assert.match(d.teslim.govde.mesaj, /Ayar Durdurur: kart açılmaz, teslim yapılmadı\.$/);
      assert.deepEqual([d.parti, await kartSayisi(e1, disari), await izler(e1), await tekLotIzi(e1)], [null, 1, [], 0], 'kart lotsuz kalır, ikinci kart ve iz yok');
    } finally {
      await kip('gec', 'durdur');
    }

    const e2 = await emir(ym, ist, [[hm]]);
    const u = await durum(e2);
    assert.equal(u.teslim.durum, 200, JSON.stringify(u.teslim.govde));
    assert.deepEqual([u.parti, await kartSayisi(e2, disari)], [lot.id, 1], 'lot bekleyen kart lota bağlandı, ikinci kart yok');
    assert.deepEqual((await izler(e2)).map((x) => [x.yol, x.refakatPartisiId]), [['lota-bagla', u.istisna]]);
    assert.equal(await tekLotIzi(e2), 1);
  });

  test('Sayım: Durdurur ayarında da sayım durmaz; kartın lotu bitince açılan kart açılır (reçete içi girdi: iz yok)', async () => {
    const [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    const ist = await istasyon();
    const e = await emir(ym, ist, [[hm], []]);
    const [op10, op20] = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [e])).map((x) => x.id);
    const s10 = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`rr-${randomBytes(4).toString('hex')}`]))!.id;
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === ym && g.opNo === 10 ? s10 : null));
    await kip('durdur', 'gec');
    try {
      const [l1, l2] = [await malKabul(hm, '10'), await malKabul(hm, '10')];
      const kabul = await kabulKonumu();
      const r = (await ac(e, { lotKodu: `LOT:${l1.lotNo}` })).govde.refakat;
      const gonder = (g: Record<string, unknown>) => istek<TeslimCevabi & Hata>('depo', 'POST', '/stok/teslimler/gonder',
        { statuId: null, not: null, kaynakKimligi: randomUUID(), malzemeId: hm, kaynak: { konumId: kabul }, hedef: { istasyonId: ist.id }, ...g });
      const al = async (t: { id: number; surum: number }, alinan: string) =>
        assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan })).durum, 200);
      await al((await gonder({ miktar: '2', refakatPartisiId: r.id })).govde.teslim, '2');
      await al((await gonder({ miktar: '10', partiId: l2.id })).govde.teslim, '10');
      const saglam = (isEmriId: number, fark: string) =>
        o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId: ist.id, kisiId: kisiler.get('operator')!, fark, refakatPartisiId: r.id }));
      await saglam(op10!, '3');
      await saglam(op20!, '3');
      assert.ok(await o().vt.tek('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND parti_id = $2', [e, l2.id]), 'sayım kartı açtı');
      assert.deepEqual(await izler(e), []);
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      await kip('gec', 'durdur');
    }
  });
});
