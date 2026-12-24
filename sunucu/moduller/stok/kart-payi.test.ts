import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { okutCozCevabi, refakatPartisiCevabi, sepetCevabi, type OkutCozCevabi, type SepetTeslimEtCevabi, type TeslimCevabi, type TeslimGonderGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirSayim, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';
import { sepetLotuTasi } from './sorgular.ts';

// 4703: aynı satın alma lotundan birden çok emre verilen malzemede numarasız refakat kartı yalnız kendi emrinin payını ve kalanını gösterir.
// Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
type Malzeme = Extract<OkutCozCevabi, { tur: 'malzeme' }>;
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }

describe('stok: refakat kartının payı ve kalanı (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  let tip = 0;
  let kabul = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  const tamam = <T>(c: Cevap<T>): T & { mesaj?: string } => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  async function giris(ad: string, rol: string | null): Promise<void> {
    if (rol !== null) {
      const [r, yon] = [await ekle('SELECT id FROM rol WHERE kod = $1', [rol]), await ekle("SELECT id FROM rol WHERE kod = 'yonetici'")];
      kisiler.set(ad, await o().vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, kisiler.get('yonetici')!, k, r);
        await rolAl(db, kisiler.get('yonetici')!, k, yon);
        return k;
      }));
    }
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  const kisi = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;
  const kart = async (tur: 'hammadde' | 'mamul', birim = 'adet'): Promise<number> => {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-KP-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-kp-${sira}`, tur, sira, JSON.stringify({ id: `orn-kp-${sira}`, com: { ad: `ORN ${tur} ${sira}`, birim } }), kisiler.get('yonetici')]))!.no;
  };
  interface Istasyon { id: number; konum: number; makine: number }
  async function istasyon(): Promise<Istasyon> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KPM${sira}`, 'ORN merkez']);
    const id = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, 'talasli') RETURNING id", [`KPS${sira}`, `ORN istasyon ${sira}`, im]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KPT${sira}`, 'Tezgah', id]) };
  }
  // İki emrin ortak lotu: ürün, hammadde, iki istasyon ve mal kabul alanında `miktar` kadar lot.
  interface Kurulum { urun: number; hm: number; a: Istasyon; b: Istasyon; lot: number; lotNo: string }
  async function kurulum(miktar: string, birim = 'adet'): Promise<Kurulum> {
    const [urun, hm] = [await kart('mamul'), await kart('hammadde', birim)];
    await o().sahip.sorgu("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now())", [urun, kisiler.get('yonetici')]);
    const lot = await malKabul(hm, miktar);
    return { urun, hm, a: await istasyon(), b: await istasyon(), lot, lotNo: (await o().vt.tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [lot]))!.n };
  }
  async function malKabul(hm: number, miktar: string, konumId?: number): Promise<number> {
    tamam(await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar, ...(konumId === undefined ? {} : { konumId }) }] }));
    return (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [hm]))!.id;
  }
  async function emir(k: Kurulum, g: { adet?: number; birim?: string; hm?: number | null } = {}): Promise<number> {
    const planlamaci = await kisi('planlama_proje');
    const hm = g.hm === undefined ? k.hm : g.hm;
    const adim = (n: number, makine: number, bilesenler: { malzemeNo: number; miktar: string }[]) => ({
      sira: n, opNo: n * 10, ad: `Adım ${n}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    });
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: k.urun, adet: g.adet ?? 10, teslim: null, kaynakRotaRevizyonId: await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [k.urun]),
      isEmirleri: [adim(1, k.a.makine, hm === null ? [] : [{ malzemeNo: hm, miktar: g.birim ?? '1' }]), adim(2, k.b.makine, [])],
    }))).uretimEmriId;
  }
  const kartAc = async (e: number, lotNo: string, ek: object = {}) =>
    refakatPartisiCevabi.parse(tamam(await istek('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e, lotKodu: `LOT:${lotNo}`, ...ek }))).refakat;
  const okut = async (kim: string, kartId: number): Promise<Malzeme> => {
    const c = okutCozCevabi.parse(tamam(await istek(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=RP:${String(kartId)}`)));
    assert.equal(c.tur, 'malzeme');
    return c as Malzeme;
  };
  // Kartın bir yerdeki miktarı: alınacak yer (yerler) ve kartın satırı (miktar, yolda, alınabilir).
  const yerde = async (kim: string, kartId: number, konumId: number): Promise<{ yer: number; satir: [number, number, number] | null; eylem: string | undefined }> => {
    const c = await okut(kim, kartId);
    const s = c.kartSatirlari!.filter((x) => x.konumId === konumId);
    assert.ok(s.length <= 1);
    return { yer: c.yerler.filter((y) => y.konumId === konumId).reduce((t, y) => t + Number(y.miktar), 0), satir: s[0] ? [Number(s[0].miktar), Number(s[0].yolda), Number(s[0].alinabilir)] : null, eylem: c.anaEylem };
  };
  const kalan = async (kartId: number): Promise<[number, number] | null> => {
    const k = (await okut('depo', kartId)).kartKalani;
    return k === undefined ? null : [Number(k.kalan), Number(k.ihtiyac)];
  };
  const gonder = (kim: string, k: Kurulum, kartId: number | null, miktar: string, kaynak: TeslimGonderGovdesi['kaynak'], hedef: TeslimGonderGovdesi['hedef'], ek: object = {}) =>
    istek<TeslimCevabi>(kim, 'POST', '/stok/teslimler/gonder', { malzemeId: k.hm, miktar, statuId: null, partiId: k.lot, kaynak, hedef, kaynakKimligi: randomUUID(), ...(kartId === null ? {} : { refakatPartisiId: kartId }), ...ek });
  const al = async (kim: string, t: TeslimCevabi['teslim']): Promise<void> => { tamam(await istek(kim, 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: t.miktar })); };
  // Depodan kartla istasyona verilir ve alınır.
  const ver = async (k: Kurulum, kartId: number, miktar: string, ist = k.a): Promise<void> => al('operator', tamam(await gonder('depo', k, kartId, miktar, { konumId: kabul }, { istasyonId: ist.id })).teslim);
  const sepeteAt = (k: Kurulum, kartId: number | null, miktar: string, konumId = kabul) =>
    istek('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: k.hm, miktar, kaynakKonumId: konumId, partiId: k.lot, ...(kartId === null ? {} : { refakatPartisiId: kartId }) });
  const sepetim = async () => sepetCevabi.parse(tamam(await istek('depo', 'GET', '/stok/sepet'))).satirlar;
  const sepetiBosalt = async (): Promise<void> => { for (const s of await sepetim()) tamam(await istek('depo', 'POST', `/stok/sepet/satirlar/${s.id}/sil`, {})); };

  before(async () => {
    ortam = await testVeritabaniKur('stok_kart_payi');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-KP-', 0) ON CONFLICT (onek) DO NOTHING");
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.KP', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KP-TIP', 'ORN tipi', 'TAL') RETURNING id");
    for (const [rol, islemler] of Object.entries({ depo: ['stok.giris', 'stok.cikis', 'stok.transfer', 'stok.istek'], operator: ['stok.istek'], planlama_proje: ['uretim-emirleri.bol-birlestir'] })) {
      const r = await ekle('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r, i]);
    }
    await giris('yonetici', null);
    for (const rol of ['depo', 'operator', 'planlama_proje']) await giris(rol, rol);
    await giris('operator2', 'operator');
    await malKabulAlaniCiz(ortam.vt);
    kabul = await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); await ortam?.kaldir(); });

  test('depodan verilecek kalan: ihtiyaçtan verileni düşer, dönen geri açılır, lot azsa lot kadar', async () => {
    const k = await kurulum('40');
    const r = await kartAc(await emir(k), k.lotNo);
    assert.deepEqual(await kalan(r.id), [10, 10]);
    assert.equal((await yerde('depo', r.id, kabul)).yer, 40, 'gözdeki serbest miktar değişmez');
    const t = tamam(await gonder('depo', k, r.id, '4', { konumId: kabul }, { istasyonId: k.a.id })).teslim;
    assert.deepEqual(await kalan(r.id), [6, 10], 'yoldaki verilmiştir');
    await al('operator', t);
    assert.deepEqual(await kalan(r.id), [6, 10]);
    await al('depo', tamam(await gonder('operator', k, r.id, '1', { istasyonId: k.a.id }, { konumId: kabul })).teslim);
    assert.deepEqual(await kalan(r.id), [7, 10], 'depoya dönen yeniden verilir');
    await ver(k, r.id, '7');
    assert.deepEqual(await kalan(r.id), [0, 10]);
  });

  test('adet, kesirli miktar ve bilinmeyen ihtiyaç: kart adedi kadar pay, üç haneye yukarı; reçetede olmayan malzemede kalan yazılmaz', async () => {
    const kg = await kurulum('40', 'kg');
    const e = await emir(kg, { birim: '0.5' });
    const r = await kartAc(e, kg.lotNo, { adet: 4 });
    assert.deepEqual(await kalan(r.id), [2, 2], '10 adetlik emrin 4 adetlik kartı');
    // Aynı emrin ikinci lottaki kartı: adedi kalan 6.
    const lot2 = await malKabul(kg.hm, '40');
    const no2 = (await o().vt.tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [lot2]))!.n;
    const r2 = await kartAc(e, no2, { adet: 6 });
    assert.deepEqual(await kalan(r2.id), [3, 3]);
    await ver(kg, r.id, '4');
    assert.deepEqual(await kalan(r2.id), [1, 3], 'ilk karttan fazla verilen emrin kalanından düşer');
    // Adetsiz eski kart: yalnız emrin kalanı.
    const lot3 = await malKabul(kg.hm, '40');
    const eski = await ekle('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id) VALUES ($1, 9, $2, $3, $4) RETURNING id', [e, kg.hm, lot3, kisiler.get('depo')]);
    assert.deepEqual(await kalan(eski), [1, 5]);
    const k = await kurulum('40');
    const bos = await kartAc(await emir(k, { hm: await kart('hammadde') }), k.lotNo, { receteDisiOnay: true });
    assert.equal(await kalan(bos.id), null);
    tamam(await sepeteAt(k, bos.id, '40'));
    assert.deepEqual((await sepetim()).map((s) => [Number(s.miktar), s.kartKalani]), [[40, undefined]], 'bugünkü gibi bütün serbest');
    await sepetiBosalt();
  });

  test('kartsız verilip emre sarf edilen malzeme kartın kalanından düşer; istasyondan sepete alınan satıra depo kalanı yazılmaz', async () => {
    const k = await kurulum('40');
    const e = await emir(k);
    const r = await kartAc(e, k.lotNo);
    await al('operator', tamam(await gonder('depo', k, null, '5', { konumId: kabul }, { istasyonId: k.a.id })).teslim);
    assert.deepEqual(await kalan(r.id), [10, 10], 'kartsız ve emirsiz gelen kimseye verilmiş sayılmaz');
    tamam(await istek('depo', 'POST', '/stok/cikis', { malzemeId: k.hm, konumId: k.a.konum, partiId: k.lot, miktar: '3', cikisNedeni: 'uretime_sarf', uretimEmriId: e }));
    assert.deepEqual(await kalan(r.id), [7, 10], 'sarf verilenden büyükse sarf düşer');
    await ver(k, r.id, '7');
    assert.deepEqual(await kalan(r.id), [3, 10], 'verilen sarftan büyükse verilen düşer; ikisi toplanmaz');
    // Aynı kart: kabuldeki satır kalanı taşır, istasyondaki taşımaz (oradaki malzeme zaten verilmiştir).
    tamam(await sepeteAt(k, r.id, '3'));
    tamam(await sepeteAt(k, r.id, '7', k.a.konum));
    const satirlar = new Map((await sepetim()).map((x) => [x.kaynakKonumId, x.kartKalani]));
    assert.deepEqual([satirlar.get(kabul), satirlar.get(k.a.konum), satirlar.size], [{ ihtiyac: '10', kalan: '3' }, undefined, 2]);
    await sepetiBosalt();
  });

  test('sepet: ikinci okutma kalanı iki kez saymaz, elle fazlası geçer ve teslimin kaydına yazılır', async () => {
    const k = await kurulum('40');
    const r = await kartAc(await emir(k), k.lotNo);
    for (let i = 0; i < 2; i += 1) tamam(await sepeteAt(k, r.id, '10'));
    assert.deepEqual((await sepetim()).map((s) => [Number(s.miktar), s.kartKalani]), [[10, { ihtiyac: '10', kalan: '10' }]]);
    tamam(await sepeteAt(k, r.id, '40'));
    const satir = (await sepetim())[0]!;
    assert.equal(Number(satir.miktar), 40);
    const c = tamam(await istek<SepetTeslimEtCevabi>('depo', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId: satir.id, hedef: { istasyonId: k.a.id } }], kaynakKimligi: randomUUID() }));
    assert.deepEqual([c.teslimler.length, c.kalanlar], [1, []]);
    const not = await o().vt.tek<{ a: string }>('SELECT aciklama AS a FROM stok_teslim WHERE no = $1', [c.teslimler[0]!.teslimNo]);
    assert.equal(not!.a, 'Sepet · kartın kalanından 30 fazla (kalan 10)');
  });

  test('aynı lottan iki emir: herkes istasyonda yalnız kendi payını görür, başkasınınkini gönderemez ve alamaz (yasak)', async () => {
    const k = await kurulum('40');
    const [e1, e2] = [await emir(k), await emir(k)];
    const [r1, r2] = [await kartAc(e1, k.lotNo), await kartAc(e2, k.lotNo)];
    await ver(k, r2.id, '10');
    assert.deepEqual(await yerde('operator', r1.id, k.a.konum), { yer: 0, satir: null, eylem: 'teslim-et' }, 'yalnız ikinci emrin malzemesi var');
    assert.deepEqual(await yerde('operator', r2.id, k.a.konum), { yer: 10, satir: [10, 0, 10], eylem: 'isi-ac' });
    const yasak = await gonder('operator', k, r1.id, '10', { istasyonId: k.a.id }, { istasyonId: k.b.id });
    assert.deepEqual([yasak.durum, yasak.govde.mesaj], [400, `Bu yerde ${r1.etiket} kartının malzemesi yok; buradaki başka emrin. O emrin kartını okutun.`]);
    const kartla = (id: number, miktar: string) => istek<TeslimCevabi>('operator', 'POST', `/stok/refakat-partileri/${id}/serbest-al`, { konumId: k.a.konum, partiId: k.lot, statuId: null, miktar, istasyonId: k.b.id, kaynakKimligi: randomUUID() });
    assert.equal((await kartla(r1.id, '1')).durum, 400);
    await ver(k, r1.id, '10');
    for (const r of [r1, r2]) assert.deepEqual((await yerde('operator', r.id, k.a.konum)).satir, [10, 0, 10]);
    // 4'ü yolda: kendi emrinden düşer, ötekinin payı değişmez.
    const t = tamam(await gonder('operator', k, r1.id, '4', { istasyonId: k.a.id }, { istasyonId: k.b.id })).teslim;
    assert.deepEqual([(await yerde('operator', r1.id, k.a.konum)).satir, (await yerde('operator', r2.id, k.a.konum)).satir], [[10, 4, 6], [10, 0, 10]]);
    const fazla = await gonder('operator', k, r1.id, '7', { istasyonId: k.a.id }, { istasyonId: k.b.id });
    assert.deepEqual([fazla.durum, fazla.govde.mesaj], [400, `Bu yerde ${r1.etiket} için 6 var; kalanı başka emrin. O emrin kartını okutun.`]);
    await al('operator2', t);
    assert.deepEqual([(await yerde('operator', r1.id, k.b.konum)).satir, (await yerde('operator', r2.id, k.b.konum)).satir], [[4, 0, 4], null]);
    tamam(await kartla(r2.id, '3'));
    assert.deepEqual((await yerde('operator', r2.id, k.a.konum)).satir, [7, 0, 7]);
  });

  test('emirsiz gelen malzeme kimsenin değildir, her kart görür; kendinden çok sarf eden emir ötekinin payını yemez', async () => {
    const k = await kurulum('40');
    const [e1, e2] = [await emir(k), await emir(k)];
    const [r1, r2] = [await kartAc(e1, k.lotNo), await kartAc(e2, k.lotNo)];
    await al('operator', tamam(await gonder('depo', k, null, '5', { konumId: kabul }, { istasyonId: k.a.id })).teslim);
    assert.deepEqual((await yerde('operator', r1.id, k.a.konum)).satir, [5, 0, 5]);
    await ver(k, r1.id, '10');
    await ver(k, r2.id, '10');
    assert.deepEqual([(await yerde('operator', r1.id, k.a.konum)).satir, (await yerde('operator', r2.id, k.a.konum)).satir], [[15, 0, 15], [15, 0, 15]]);
    // Birinci emir 17 sarf eder: emirsiz 5 ve kendi 10'u biter, 2'si ikinciden gider; kalan 8 ikincinindir.
    tamam(await istek('depo', 'POST', '/stok/cikis', { malzemeId: k.hm, konumId: k.a.konum, partiId: k.lot, miktar: '17', cikisNedeni: 'uretime_sarf', uretimEmriId: e1 }));
    assert.deepEqual([(await yerde('operator', r1.id, k.a.konum)).satir, (await yerde('operator', r2.id, k.a.konum)).satir], [null, [8, 0, 8]]);
  });

  test('adım statüsündeki parça: iki emrin aynı istasyondaki çıktısı kendi kartında görünür', async () => {
    const k = await kurulum('40');
    const statu = await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', 'OP 10', $1, '#2F6FDE', 'HM') RETURNING id", [`kp-${randomUUID().slice(0, 8)}`]);
    adimStatusuCozucusuKaydet(async (_db, x) => (x.malzemeNo === k.urun && x.opNo === 10 ? statu : null));
    const [e1, e2] = [await emir(k), await emir(k)];
    const [r1, r2] = [await kartAc(e1, k.lotNo), await kartAc(e2, k.lotNo)];
    await ver(k, r1.id, '10');
    await ver(k, r2.id, '10');
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBaslat(db, operator, e1, undefined, undefined, undefined, { refakatPartisiId: r1.id, gerekce: null }));
    await o().vt.tx((db) => emirSayim(db, operator, e1, sayimGovdesi.parse({ tur: 'saglam', adet: 6, refakatPartisiId: r1.id }), { ilkParca: 'gerekmez' }));
    const satirlar = async (id: number) => (await okut('operator', id)).kartSatirlari!.map((x) => [x.statuId === null ? 'ham' : 'OP10', Number(x.miktar)]).sort();
    assert.deepEqual([await satirlar(r1.id), await satirlar(r2.id)], [[['OP10', 6], ['ham', 4]], [['ham', 10]]]);
    const yasak = await gonder('operator', k, r2.id, '6', { istasyonId: k.a.id }, { istasyonId: k.b.id }, { statuId: statu });
    assert.match(String(yasak.govde.mesaj), /kartının malzemesi yok/);
    tamam(await gonder('operator', k, r1.id, '6', { istasyonId: k.a.id }, { istasyonId: k.b.id }, { statuId: statu }));
    adimStatusuCozucusuKaydet(async () => null);
  });

  test('bölünmüş emir: üst karta verilen kolda yeniden istenmez; kartsız kolun parçası üst kartta, kartlı kolunki ayrı', async () => {
    const k = await kurulum('40');
    const e = await emir(k);
    const r = await kartAc(e, k.lotNo);
    const surum = async (id: number): Promise<number> => (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
    await ver(k, r.id, '6');
    const [kol, kol2] = tamam(await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${e}/partilere-dagit`, { partiler: [{ adet: 4 }, { adet: 6 }], surum: await surum(e) })).altEmirIdleri as [number, number];
    const kk = refakatPartisiCevabi.parse(tamam(await istek('depo', 'POST', `/stok/refakat-partileri/${r.id}/kol-ac`, { uretimEmriId: kol }))).refakat;
    const kk2 = refakatPartisiCevabi.parse(tamam(await istek('depo', 'POST', `/stok/refakat-partileri/${r.id}/kol-ac`, { uretimEmriId: kol2 }))).refakat;
    assert.deepEqual([await kalan(kk.id), await kalan(kk2.id)], [[4, 4], [4, 6]], 'ağaçta 10 gerekir, 6 verildi');
    await ver(k, kk.id, '4');
    assert.deepEqual([await kalan(kk.id), await kalan(kk2.id)], [[0, 4], [0, 6]]);
    // Üst kart kendi 6'sını, kol kartı üstünküyle kendininkini görür.
    assert.deepEqual([(await yerde('operator', r.id, k.a.konum)).satir, (await yerde('operator', kk.id, k.a.konum)).satir, (await yerde('operator', kk2.id, k.a.konum)).satir], [[6, 0, 6], [10, 0, 10], [6, 0, 6]]);
    // Kolun kartı iptal: parçası üst karta döner.
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_zamani = now(), iptal_eden_kisi_id = $2 WHERE id = $1", [kk.id, kisiler.get('depo')]);
    assert.deepEqual((await yerde('operator', r.id, k.a.konum)).satir, [10, 0, 10]);
  });

  test('kapanmış kartlı kol öteki kola birleşince parçası birleştiği kolun kartında görünür', async () => {
    const k = await kurulum('40');
    const e = await emir(k);
    const surum = async (id: number): Promise<number> => (await o().vt.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
    const [kol, kol2] = tamam(await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${e}/partilere-dagit`, { partiler: [{ adet: 4 }, { adet: 6 }], surum: await surum(e) })).altEmirIdleri as [number, number];
    const [r1, r2] = [await kartAc(kol, k.lotNo), await kartAc(kol2, k.lotNo)];
    await ver(k, r1.id, '4');
    await ver(k, r2.id, '6');
    await o().sahip.sorgu("UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_zamani = now(), iptal_eden_kisi_id = $2 WHERE id = $1", [r1.id, kisiler.get('depo')]);
    assert.deepEqual((await yerde('operator', r2.id, k.a.konum)).satir, [6, 0, 6], 'birleşmeden önce kardeş kolun parçası ayrıdır');
    tamam(await istek('planlama_proje', 'POST', `/adimli-emirler/${kol2}/birlestir`, { kaynakEmirId: kol, surum: await surum(kol2), kaynakSurum: await surum(kol) }));
    assert.deepEqual((await yerde('operator', r2.id, k.a.konum)).satir, [10, 0, 10]);
  });

  test('lot etiketi: bir kısmı kartla okutana yoldayken depodaki kalan çözülür; depoda alabileceği yoksa kart söylenir (yasak)', async () => {
    const lotuOkut = (kim: string, k: Kurulum) => istek<OkutCozCevabi>(kim, 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(`LOT:${k.lotNo}`)}`);
    const k = await kurulum('40');
    const r = await kartAc(await emir(k), k.lotNo);
    await ver(k, r.id, '10');
    const once = okutCozCevabi.parse(tamam(await lotuOkut('depo', k)));
    assert.ok(once.tur === 'malzeme' && once.kartliYolda === undefined);
    // Operatör 4'ünü kartla geri yollar: depocuda rafta 30 var, 4 yolda.
    const t = tamam(await gonder('operator', k, r.id, '4', { istasyonId: k.a.id }, { konumId: kabul })).teslim;
    const c = okutCozCevabi.parse(tamam(await lotuOkut('depo', k)));
    assert.ok(c.tur === 'malzeme');
    assert.deepEqual([c.yerler.filter((y) => y.konumId === kabul).map((y) => Number(y.miktar)), c.kartliYolda], [[30], [{ etiket: r.etiket, teslimNo: t.no, miktar: '4' }]]);
    // Depodan alamayan operatöre istasyonuna gelen lotta kart söylenir.
    const t2 = tamam(await gonder('depo', k, r.id, '2', { konumId: kabul }, { istasyonId: k.b.id })).teslim;
    const op = await lotuOkut('operator2', k);
    assert.equal(op.durum, 400);
    assert.match(op.govde.mesaj!, new RegExp(`${r.etiket} malzeme kartına bağlı`));
    await al('operator2', t2);
    // Depoda kalan yoksa depocuya da.
    const az = await kurulum('10');
    const ra = await kartAc(await emir(az), az.lotNo);
    await ver(az, ra.id, '10');
    tamam(await gonder('operator', az, ra.id, '4', { istasyonId: az.a.id }, { konumId: kabul }));
    assert.equal((await lotuOkut('depo', az)).durum, 400);
  });

  test('aynı satırda kartla teslim ile öteki emrin teslimi eşzamanlı: kilitlenme yok, toplam bozulmaz (Risk R3)', async () => {
    const k = await kurulum('40');
    const [r1, r2] = [await kartAc(await emir(k), k.lotNo), await kartAc(await emir(k), k.lotNo)];
    await ver(k, r1.id, '10');
    await ver(k, r2.id, '10');
    const c = await Promise.all([r1, r2, r1, r2].map((r) => gonder('operator', k, r.id, '6', { istasyonId: k.a.id }, { istasyonId: k.b.id })));
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 200, 400, 400], JSON.stringify(c.map((x) => x.govde.mesaj)));
    const yolda = await o().vt.sorgu<{ e: number; m: string }>("SELECT uretim_emri_id AS e, sum(miktar)::text AS m FROM stok_teslim WHERE kaynak_konum_id = $1 AND durum = 'yolda' GROUP BY 1", [k.a.konum]);
    assert.deepEqual(yolda.map((x) => Number(x.m)), [6, 6]);
    // Kartla alma da kilitten sonra yeniden bakar: iki kişi aynı anda alınca ikincisi öteki emrin payından almaz.
    const k3 = await kurulum('40');
    const [r3, r4] = [await kartAc(await emir(k3), k3.lotNo), await kartAc(await emir(k3), k3.lotNo)];
    await ver(k3, r3.id, '10');
    await ver(k3, r4.id, '10');
    const a = await Promise.all(['operator', 'operator2'].map((kim) => istek<TeslimCevabi>(kim, 'POST', `/stok/refakat-partileri/${r3.id}/serbest-al`,
      { konumId: k3.a.konum, partiId: k3.lot, statuId: null, miktar: '6', istasyonId: k3.b.id, kaynakKimligi: randomUUID() })));
    assert.deepEqual(a.map((x) => x.durum).sort(), [200, 400], JSON.stringify(a.map((x) => x.govde.mesaj)));
  });

  // 4817: her kart sepette kendi satırıdır; lotun gözdeki miktarını satırlar paylaşır.
  const sepetteki = async (k: Kurulum) => (await sepetim()).filter((s) => s.malzemeId === k.hm).map((s) => [s.refakat?.id ?? null, Number(s.miktar)]);
  const satiri = async (k: Kurulum, kartId: number | null) => (await sepetim()).find((s) => s.malzemeId === k.hm && (s.refakat?.id ?? null) === kartId)!;
  const degistir = async (satirId: number, miktar: string): Promise<void> => { tamam(await istek('depo', 'POST', `/stok/sepet/satirlar/${satirId}/degistir`, { miktar })); };
  const gonderSepet = async (satirIdler: number[], ek: object = {}) =>
    tamam(await istek<SepetTeslimEtCevabi>('depo', 'POST', '/stok/sepet/gonder', { satirlar: satirIdler.map((satirId) => ({ satirId, ...ek })), kaynakKimligi: randomUUID() }));
  async function kartli(miktar: string, ...adetler: number[]) {
    const k = await kurulum(miktar);
    const emirler: number[] = [], kartlar: Awaited<ReturnType<typeof kartAc>>[] = [];
    for (const adet of adetler) { emirler.push(await emir(k, { adet })); kartlar.push(await kartAc(emirler.at(-1)!, k.lotNo)); }
    return { k, e: emirler, r: kartlar };
  }
  const SEPETTE = [400, 'Bu lotun gözdeki tamamı sepetinizde.'];
  const reddi = (c: Cevap) => [c.durum, c.govde.mesaj];

  test('4817 aynı lot iki kartla iki satırdır; ikinci kart lotun kalanını alır, kalan yoksa nedeniyle reddedilir (yasak)', async () => {
    const { k, r: [a, b] } = await kartli('100', 60, 40);
    tamam(await sepeteAt(k, a!.id, '60'));
    tamam(await sepeteAt(k, b!.id, '40'));
    tamam(await sepeteAt(k, a!.id, '60'));
    assert.deepEqual(await sepetteki(k), [[a!.id, 60], [b!.id, 40]], 'aynı kartın ikinci okutması katlamaz');
    await sepetiBosalt();
    const { k: k2, r: [c, d] } = await kartli('100', 60, 60);
    tamam(await sepeteAt(k2, c!.id, '60'));
    tamam(await sepeteAt(k2, d!.id, '60'));
    assert.deepEqual(await sepetteki(k2), [[c!.id, 60], [d!.id, 40]]);
    // İlk satır silinince ikincinin tavanı açılır; ilki elle büyütülünce daralır.
    tamam(await istek('depo', 'POST', `/stok/sepet/satirlar/${(await satiri(k2, c!.id)).id}/sil`, {}));
    tamam(await sepeteAt(k2, d!.id, '60'));
    assert.deepEqual(await sepetteki(k2), [[d!.id, 60]]);
    await degistir((await satiri(k2, d!.id)).id, '100');
    assert.deepEqual(reddi(await sepeteAt(k2, c!.id, '60')), SEPETTE);
    assert.deepEqual(await sepetteki(k2), [[d!.id, 100]]);
    await sepetiBosalt();
  });

  test('4817 lot etiketi: tek satıra eklenir, iki kartın yanında kalanı kartsız satır olur; ikinci okutma büyütmez, kalan yoksa reddedilir (yasak)', async () => {
    const { k, r: [a, b, c] } = await kartli('100', 60, 20, 10);
    tamam(await sepeteAt(k, a!.id, '60'));
    tamam(await sepeteAt(k, null, '5'));
    assert.deepEqual(await sepetteki(k), [[a!.id, 65]]);
    await degistir((await satiri(k, a!.id)).id, '60');
    tamam(await sepeteAt(k, b!.id, '20'));
    for (let i = 0; i < 2; i += 1) tamam(await sepeteAt(k, null, '100'));
    assert.deepEqual(await sepetteki(k), [[a!.id, 60], [b!.id, 20], [null, 20]]);
    // Üçüncü kart kartsız satıra bağlanır, ötekiler değişmez; sonraki lot etiketine yer kalmaz.
    tamam(await sepeteAt(k, c!.id, '10'));
    assert.deepEqual(await sepetteki(k), [[a!.id, 60], [b!.id, 20], [c!.id, 20]]);
    assert.deepEqual(reddi(await sepeteAt(k, null, '1')), SEPETTE);
    await sepetiBosalt();
    // Kartsız satırın yanında kartın kendi satırı da varsa kart kendi satırına eklenir.
    tamam(await sepeteAt(k, a!.id, '30'));
    tamam(await sepeteAt(k, b!.id, '20'));
    tamam(await sepeteAt(k, null, '20'));
    tamam(await sepeteAt(k, a!.id, '30'));
    assert.deepEqual(await sepetteki(k), [[a!.id, 60], [b!.id, 20], [null, 20]]);
    await sepetiBosalt();
  });

  test('4817 yolda ayrılan: ilk okutma lotun serbesti kadar yazılır; ikinci kartın tavanı yoldakini bir kez düşer; hepsi yoldaysa satır açılmaz (yasak)', async () => {
    const { k, r: [a, b] } = await kartli('100', 100, 60);
    tamam(await gonder('depo', k, null, '30', { konumId: kabul }, { istasyonId: k.a.id }));
    tamam(await sepeteAt(k, null, '100'));
    assert.deepEqual(await sepetteki(k), [[null, 70]]);
    await sepetiBosalt();
    tamam(await sepeteAt(k, a!.id, '60'));
    const c = await istek<SepetTeslimEtCevabi>('depo', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId: (await satiri(k, a!.id)).id, miktar: '20' }], kaynakKimligi: randomUUID() });
    assert.equal(tamam(c).teslimler.length, 1);
    tamam(await sepeteAt(k, b!.id, '60'));
    assert.deepEqual(await sepetteki(k), [[a!.id, 40], [b!.id, 10]], '100 - 30 - 20 yolda - 40');
    await sepetiBosalt();
    tamam(await gonder('depo', k, null, '50', { konumId: kabul }, { istasyonId: k.a.id }));
    assert.deepEqual(reddi(await sepeteAt(k, a!.id, '10')), [400, 'Bu lotun gözdeki tamamı yolda; sepete eklenecek miktar yok.']);
    assert.deepEqual(await sepetteki(k), []);
  });

  test('4817 sepeti teslim et: her satır kendi emrine gider; ikinciye yetmeyen lotta ikinci satır nedeniyle sepette kalır', async () => {
    const { k, e, r } = await kartli('100', 60, 60);
    for (const x of r) tamam(await sepeteAt(k, x.id, '60'));
    await degistir((await satiri(k, r[1]!.id)).id, '60');
    const c = await gonderSepet([(await satiri(k, r[0]!.id)).id, (await satiri(k, r[1]!.id)).id]);
    assert.deepEqual([c.teslimler.length, c.kalanlar.length], [1, 1]);
    assert.match(c.kalanlar[0]!.neden, /40/);
    assert.deepEqual(await sepetteki(k), [[r[1]!.id, 60]]);
    await degistir((await satiri(k, r[1]!.id)).id, '40');
    assert.equal((await gonderSepet([(await satiri(k, r[1]!.id)).id])).teslimler.length, 1);
    const t = await o().vt.sorgu<{ e: number; m: string }>('SELECT uretim_emri_id::int AS e, miktar::float8::text AS m FROM stok_teslim WHERE malzeme_id = $1 ORDER BY id', [k.hm]);
    assert.deepEqual(t.map((x) => [x.e, x.m]), [[e[0], '60'], [e[1], '40']]);
  });

  test('4817 teslim fişi: aynı bakiyeden düşen satırlar birlikte denetlenir; onaysız hiçbir şey yazılmaz (yasak)', async () => {
    sira += 1;
    const zemin = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, 'depo_zemini' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`KPZ${sira}`]);
    const teslimEt = (ek: object = {}) => istek<{ ayrinti?: { eksikler: { mevcut: string; istenen: string }[] } }>('depo', 'POST', '/stok/sepet/teslim-et', { hedefKonumId: zemin, ...ek });
    const stok = async (k: Kurulum) => (await o().vt.sorgu<{ k: number; m: string }>("SELECT konum_id AS k, miktar::float8::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'serbest' AND miktar <> 0 ORDER BY id", [k.hm])).map((x) => [x.k, x.m]);
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.eksi-onayla' FROM rol WHERE kod = 'depo'");
    const { k, r } = await kartli('100', 60, 60);
    for (const x of r) tamam(await sepeteAt(k, x.id, '60'));
    await degistir((await satiri(k, r[1]!.id)).id, '60');
    const c = await teslimEt();
    assert.deepEqual([c.durum, c.govde.ayrinti?.eksikler.map((x) => [x.mevcut, x.istenen])], [409, [['100', '120']]], JSON.stringify(c.govde));
    assert.deepEqual([await stok(k), (await sepetteki(k)).length], [[[kabul, '100']], 2]);
    tamam(await teslimEt({ eksiOnay: true }));
    assert.deepEqual(await stok(k), [[kabul, '-20'], [zemin, '120']]);
    assert.deepEqual((await o().vt.sorgu<{ x: boolean }>('SELECT onayli_eksi AS x FROM stok_hareketi WHERE malzeme_id = $1 AND hedef_konum_id = $2 ORDER BY id', [k.hm, zemin])).map((x) => x.x), [false, true]);

    // Yeri seçilmemiş satır da aynı bakiyeden düşer; önce eklenmiş olsa bile yeri belli satırdan kalanı, varsa başka lotu alır.
    const { k: k2, r: [a] } = await kartli('100', 60);
    tamam(await istek('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: k2.hm, miktar: '60' }));
    tamam(await sepeteAt(k2, a!.id, '60'));
    const c2 = await teslimEt();
    assert.deepEqual([c2.durum, c2.govde.ayrinti?.eksikler.map((x) => [x.mevcut, x.istenen])], [409, [['100', '120']]], JSON.stringify(c2.govde));
    const lot2 = await malKabul(k2.hm, '20');
    tamam(await teslimEt());
    const cikan = await o().vt.sorgu<{ p: number; m: string }>('SELECT parti_id::int AS p, miktar::float8::text AS m FROM stok_hareketi WHERE malzeme_id = $1 AND hedef_konum_id = $2 ORDER BY parti_id, miktar', [k2.hm, zemin]);
    assert.deepEqual(cikan.map((x) => [x.p, x.m]), [[k2.lot, '40'], [k2.lot, '60'], [lot2, '20']]);

    // Lotu bütünüyle öteki satır tüketmişse eksi yine o lottadır, mal kabule partisiz yazılmaz.
    const { k: k3, r: [b] } = await kartli('60', 60);
    tamam(await sepeteAt(k3, b!.id, '60'));
    tamam(await istek('depo', 'POST', '/stok/sepet/satir-ekle', { malzemeId: k3.hm, miktar: '5' }));
    tamam(await teslimEt({ eksiOnay: true }));
    assert.deepEqual((await o().vt.sorgu<{ p: number | null; m: string }>("SELECT parti_id::int AS p, miktar::float8::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2", [k3.hm, kabul])).map((x) => [x.p, x.m]), [[k3.lot, '-5']]);

    // Gözde red parça varken satırların toplamı serbesti aşıyorsa eksi onayı da geçmez (16.1).
    const { k: k4, r: [d, f] } = await kartli('100', 60, 60);
    for (const x of [d!, f!]) tamam(await sepeteAt(k4, x.id, '60'));
    await degistir((await satiri(k4, f!.id)).id, '60');
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'red', 5, now())", [k4.hm, kabul, k4.lot]);
    assert.equal((await teslimEt({ eksiOnay: true })).durum, 422);
    await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.eksi-onayla' AND rol_id = (SELECT id FROM rol WHERE kod = 'depo')");
    await sepetiBosalt();
  });

  test('4817 karta dönüştür: kartın satırı varsa iki satır birleşir; kartın hedefi kalır, boşsa ötekininki gelir; başka isteğin satırı birleşmez (4868)', async () => {
    const { k, e, r: [a, b] } = await kartli('100', 50, 10);
    const donustur = (satirId: number) => istek('depo', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e[0]!, sepetSatirId: satirId });
    const kur = async (g: { kartinHedefi: number | null; istekler?: [number | null, number | null] }) => {
      await sepetiBosalt();
      tamam(await sepeteAt(k, a!.id, '50'));
      tamam(await sepeteAt(k, b!.id, '10'));
      tamam(await sepeteAt(k, null, '30'));
      const [kartin, kartsiz] = [await satiri(k, a!.id), await satiri(k, null)];
      await o().sahip.sorgu('UPDATE stok_sepet_satiri SET hedef_konum_id = $2, istek_id = $3 WHERE id = $1', [kartin.id, g.kartinHedefi, g.istekler?.[0] ?? null]);
      await o().sahip.sorgu('UPDATE stok_sepet_satiri SET hedef_konum_id = $2, istek_id = $3 WHERE id = $1', [kartsiz.id, k.b.konum, g.istekler?.[1] ?? null]);
      tamam(await donustur(kartsiz.id));
      if (g.istekler !== undefined && g.istekler[0] !== g.istekler[1]) return (await sepetim()).filter((x) => x.refakat?.id === a!.id).map((x) => [x.istekId ?? null, Number(x.miktar)]);
      assert.deepEqual(await sepetteki(k), [[a!.id, 80], [b!.id, 10]]);
      const s = await satiri(k, a!.id);
      return [s.hedef?.konumId ?? null, s.istekId ?? null];
    };
    const istekAc = async (miktar: string) => tamam(await istek<{ istek: { id: number } }>('operator', 'POST', '/stok/malzeme-istekleri/ac',
      { malzemeId: k.hm, miktar, istasyonId: k.a.id, uretimEmriId: e[0]!, not: null, kaynakKimligi: randomUUID() })).istek.id;
    const [i1, i2] = [await istekAc('10'), await istekAc('11')];
    assert.deepEqual(await kur({ kartinHedefi: k.a.konum }), [k.a.konum, null]);
    assert.deepEqual(await kur({ kartinHedefi: null, istekler: [i1, i1] }), [k.b.konum, i1]);
    assert.deepEqual(await kur({ kartinHedefi: k.a.konum, istekler: [i1, i2] }), [[i1, 50], [i2, 30]]);
    await sepetiBosalt();
  });

  test('4817 istekten gelen satırın bağı ikinci kartla karışmaz; aynı kartta başka istek kendi satırıdır (4868)', async () => {
    const { k, e, r: [a, b] } = await kartli('100', 40, 40);
    const ac = async (emirId: number, miktar: string) => tamam(await istek<{ istek: { id: number } }>('operator', 'POST', '/stok/malzeme-istekleri/ac',
      { malzemeId: k.hm, miktar, istasyonId: k.a.id, uretimEmriId: emirId, not: null, kaynakKimligi: randomUUID() })).istek.id;
    const at = (kartId: number, miktar: string, istekId?: number) => istek('depo', 'POST', '/stok/sepet/satir-ekle',
      { malzemeId: k.hm, miktar, kaynakKonumId: kabul, partiId: k.lot, refakatPartisiId: kartId, ...(istekId === undefined ? {} : { istekId }) });
    const [i1, i2] = [await ac(e[0]!, '20'), await ac(e[0]!, '10')];
    tamam(await at(a!.id, '20', i1));
    tamam(await at(b!.id, '40'));
    const baglar = async () => (await sepetim()).filter((s) => s.malzemeId === k.hm).map((s) => [s.refakat?.id, s.istekId ?? null]);
    assert.deepEqual(await baglar(), [[a!.id, i1], [b!.id, null]]);
    tamam(await at(a!.id, '10', i2));
    assert.deepEqual(await baglar(), [[a!.id, i1], [b!.id, null], [a!.id, i2]]);
    await sepetiBosalt();
  });

  test('4817 birleşen kart: yeni kart okutulunca eski kartın satırına eklenir; ikisinin de satırı varsa kendininkine, hata vermez', async () => {
    const { k, r: [a, b] } = await kartli('100', 60, 25);
    tamam(await sepeteAt(k, a!.id, '20'));
    tamam(await sepeteAt(k, b!.id, '20'));
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET birlestigi_refakat_partisi_id = $2, birlesme_zamani = now() WHERE id = $1', [a!.id, b!.id]);
    tamam(await sepeteAt(k, b!.id, '5'));
    assert.deepEqual(await sepetteki(k), [[a!.id, 20], [b!.id, 25]]);
    tamam(await istek('depo', 'POST', `/stok/sepet/satirlar/${(await satiri(k, b!.id)).id}/sil`, {}));
    tamam(await sepeteAt(k, b!.id, '5'));
    assert.deepEqual(await sepetteki(k), [[b!.id, 25]], 'tek satır, geçerli kartla');
    await sepetiBosalt();
  });

  test('4817 aynı anda okutma: aynı kart tek satırdır; iki kartın toplamı aşsa da gönderimde lottan fazlası gitmez', async () => {
    for (let tur = 0; tur < 3; tur += 1) {
      const { k, r: [a, b] } = await kartli('100', 60, 60);
      assert.deepEqual((await Promise.all([1, 2, 3].map(() => sepeteAt(k, a!.id, '60')))).map((c) => c.durum), [200, 200, 200]);
      assert.deepEqual(await sepetteki(k), [[a!.id, 60]]);
      await sepetiBosalt();
      assert.deepEqual((await Promise.all([a!, b!].map((x) => sepeteAt(k, x.id, '60')))).map((c) => c.durum), [200, 200]);
      await gonderSepet((await sepetim()).map((s) => s.id));
      const yolda = await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_teslim WHERE malzeme_id = $1', [k.hm]);
      assert.ok(Number(yolda!.m) <= 100 && Number(yolda!.m) >= 60, yolda!.m);
      await sepetiBosalt();
    }
  });

  test('4817 gönderimle aynı anda okutulan kart kaybolmaz: satırı silinen kart yeni satırla sepettedir', async () => {
    const { k, r: [a] } = await kartli('100', 60, 20);
    tamam(await sepeteAt(k, a!.id, '20'));
    const satirId = (await sepetim())[0]!.id;
    let okutma: ReturnType<typeof sepeteAt> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('DELETE FROM stok_sepet_satiri WHERE id = $1', [satirId]);
      okutma = sepeteAt(k, a!.id, '20');
      const bekleyen = async () => (await o().vt.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"))!.n;
      for (let n = 0; n < 200 && await bekleyen() === 0; n += 1) await new Promise((coz) => { setTimeout(coz, 25); });
      assert.equal(await bekleyen(), 1, 'okutma silinen satırı bekler');
    });
    tamam(await okutma!);
    assert.deepEqual(await sepetteki(k), [[a!.id, 20]]);
    await sepetiBosalt();
  });

  test('4817 numarası değişen lotun kartlı ve kartsız satırları birlikte yeni partiye geçer', async () => {
    const { k, r: [a, b] } = await kartli('100', 60, 20);
    tamam(await sepeteAt(k, a!.id, '60'));
    tamam(await sepeteAt(k, b!.id, '20'));
    tamam(await sepeteAt(k, null, '20'));
    const yeni = await malKabul(k.hm, '1');
    await o().vt.tx((db) => sepetLotuTasi(db, { eskiParti: k.lot, yeniParti: yeni, eskiKart: a!.id, yeniKart: b!.id })).then(() => assert.fail('iki kart tek satıra düşerse tekillik durdurur'), () => undefined);
    const yeniKart = await ekle('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id) SELECT uretim_emri_id, 9, malzeme_id, $2, acan_kisi_id FROM stok_refakat_partisi WHERE id = $1 RETURNING id', [a!.id, yeni]);
    await o().vt.tx((db) => sepetLotuTasi(db, { eskiParti: k.lot, yeniParti: yeni, eskiKart: a!.id, yeniKart }));
    const s = await o().vt.sorgu<{ p: number; r: number | null }>('SELECT parti_id::int AS p, refakat_partisi_id::int AS r FROM stok_sepet_satiri WHERE malzeme_id = $1 ORDER BY id', [k.hm]);
    assert.deepEqual(s.map((x) => [x.p, x.r]), [[yeni, yeniKart], [yeni, b!.id], [yeni, null]]);
    await sepetiBosalt();
  });

  test('4817 göç dolu tabloda satırları değiştirmez; aynı kart ve kartsız satır yine tekildir (yasak)', async () => {
    const { k, r: [a, b] } = await kartli('100', 60, 20);
    const GOC = '20261223181801_stok_sepet_kart_satiri.sql';
    const yaz = (konum: number | null, parti: number | null, kartId: number | null) => o().sahip.sorgu(
      'INSERT INTO stok_sepet_satiri (kisi_id, malzeme_id, kaynak_konum_id, parti_id, refakat_partisi_id, miktar) VALUES ($1, $2, $3, $4, $5, 3)', [kisiler.get('depo'), k.hm, konum, parti, kartId]);
    const hepsi = () => o().vt.sorgu('SELECT * FROM stok_sepet_satiri ORDER BY id');
    await o().sahip.sorgu('ALTER TABLE stok_sepet_satiri DROP CONSTRAINT stok_sepet_satiri_tek, ADD CONSTRAINT stok_sepet_satiri_tek UNIQUE NULLS NOT DISTINCT (kisi_id, malzeme_id, kaynak_konum_id, parti_id)');
    await yaz(kabul, k.lot, a!.id);
    await yaz(k.a.konum, k.lot, null);
    await yaz(kabul, null, null);
    await yaz(null, null, null);
    await assert.rejects(yaz(kabul, k.lot, b!.id), 'eski tekillik');
    const once = await hepsi();
    // Bu göçten sonra gelenler klasörde ve kayıtta yok: göç, son göç olduğu andaki gibi koşar.
    const klasor = mkdtempSync(join(tmpdir(), 'kart-satiri-'));
    try {
      const gocler = fileURLToPath(new URL('../../gocler/', import.meta.url));
      cpSync(gocler, klasor, { recursive: true, filter: (yol) => !yol.endsWith('.sql') || basename(yol) <= GOC });
      await o().sahip.sorgu('DELETE FROM goc_kaydi WHERE ad >= $1', [GOC]);
      assert.deepEqual(await gocleriUygula(o().ayar, klasor, { sema: o().sema }), [GOC]);
    } finally {
      rmSync(klasor, { recursive: true, force: true });
    }
    assert.deepEqual(await hepsi(), once);
    await yaz(kabul, k.lot, b!.id);
    await yaz(kabul, k.lot, null);
    for (const [konum, parti, kartId] of [[kabul, k.lot, b!.id], [kabul, k.lot, null], [kabul, null, null], [null, null, null]] as const) await assert.rejects(yaz(konum, parti, kartId));
    await sepetiBosalt();
  });
});
