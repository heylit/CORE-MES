import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { IstasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { istasyonSepetiCevabi, istasyonSepetleriCevabi, type KaliteDurumu, type TeslimCevabi, type TeslimGonderGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirArsiveAl, emirBaslat, emirBitir, emirSayim, hataliKarariVer, operatorTerminaliyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { sahipsizBirak } from './karar-eksisi-ortak.test.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet } from './servis.ts';
import { TESLIM_EMIR_SECIMI } from './servis/rezerv-emri.ts';
import { SARTLI_OKUTULMAZ } from './servis/teslim.ts';

// 4762: hatalı ayrılıp şartlı kabul edilen parça aynı lotun serbest parçasından ayrı satırdır; terminal onu kendi kalitesiyle gösterir ve teslim
// eder. Satın alma lotu emirsizdir (üretim lotu akışı kapalı). Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }

// Paketler ayrı veritabanında koşar; süre sınırı paket başınadır.
for (const paket of ['sepet', 'sayim'] as const) describe(`stok: şartlı kabul edilen parçanın teslimi, ${paket} (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  let tip = 0;
  let urun = 0;
  let hm = 0;
  let depo: { id: number; konum: number; makine: number };
  let freze: typeof depo;
  const statu = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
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
  const kart = async (tur: 'hammadde' | 'mamul'): Promise<number> => {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-ST-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-st-${sira}`, tur, sira, JSON.stringify({ id: `orn-st-${sira}`, com: { ad: `ORN ${tur}`, birim: 'adet' } }), kisiler.get('yonetici')]))!.no;
  };
  // İstasyon, stok konumu (ANA deposunda) ve makinesi.
  async function istasyon(tipi: IstasyonTipi): Promise<{ id: number; konum: number; makine: number }> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`STM${sira}`, 'ORN merkez']);
    const id = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`STS${sira}`, `ORN istasyon ${sira}`, im, tipi]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${sira}`, 'Tezgah', id]) };
  }
  interface Emir { id: number; ist: { id: number; konum: number; makine: number }; parti: number }
  // OP 10 torna, OP 20 freze, OP 90 depo istasyonunda. Hammadde emrin istasyonuna `hammadde` adet satın alma lotuyla girer; OP 10'dan `adet` sağlam çıkar.
  async function emir(adet: number, g: { ist?: Emir['ist']; hammadde?: number; parti?: number; sayilan?: number; baslamaz?: true; sonAdim20?: true; adim30?: true } = {}): Promise<Emir> {
    const ist = g.ist ?? await istasyon('talasli');
    const adim = (s: number, opNo: number, makine: number, bilesenler: IsEmriGirdisi['bilesenler'] = []): IsEmriGirdisi => ({
      sira: s, opNo, ad: `Adım ${opNo}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, bilesenler, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const planlamaci = await kisi('planlama_proje');
    const { uretimEmriId: id } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [urun]),
      isEmirleri: [adim(1, 10, ist.makine, [{ malzemeNo: hm, miktar: '1' }]), adim(2, 20, freze.makine), ...(g.adim30 ? [adim(3, 30, freze.makine)] : []), ...(g.sonAdim20 ? [] : [adim(g.adim30 ? 4 : 3, 90, depo.makine)])],
    }));
    let parti = g.parti;
    if (parti === undefined) {
      const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: String(g.hammadde ?? adet), konumId: ist.konum }] });
      assert.equal(mk.durum, 200, JSON.stringify(mk.govde));
      parti = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]);
    }
    const e = { id, ist, parti };
    if (g.baslamaz) return e;
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBaslat(db, operator, id));
    if (g.sayilan !== 0) await say(e, g.sayilan ?? adet);
    // Makine sıradaki emir için boşalır; eksik sayılan emir çalışır kalır.
    if (g.sayilan === undefined) await o().vt.tx((db) => emirBitir(db, operator, id, undefined));
    return e;
  }
  const say = async (e: Emir, adet: number): Promise<void> => {
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez' }));
  };
  const rezerv = async (e: Emir): Promise<number> => Number((await o().vt.tek<{ m: string }>(
    'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND statu_id = $2', [e.id, statu.get(10)]))!.m);
  const gonder = (e: Emir, miktar: number, g: Partial<TeslimGonderGovdesi> = {}) => istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: hm, miktar: String(miktar), statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: depo.id }, uretimEmriId: e.id,
    kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...g,
  });
  // İptal: başlamış emir arşive alınarak iptal olur; parçası stokta emirsiz kalır.
  const iptalEt = async (e: Emir): Promise<void> => {
    const yonetici = await kisi('yonetici');
    const surum = await ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [e.id]);
    await o().vt.tx((db) => emirArsiveAl(db, yonetici, e.id, surum));
  };

  before(async () => {
    ortam = await testVeritabaniKur(`stok_sartli_teslim_${paket}`);
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici', null);
    for (const rol of ['depo', 'operator', 'planlama_proje']) await giris(rol, rol);
    // Depoya giden teslimi gönderen alamaz; alan ikinci bir yöneticidir.
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Alan', kullaniciAdi: 'alan', parola: PAROLA }));
    await giris('alan', null);
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.SARTLI', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ST-TIP', 'ORN tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-ST-', 0) ON CONFLICT (onek) DO NOTHING");
    urun = await kart('mamul');
    await ortam.sahip.sorgu(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now())`, [urun, kisiler.get('yonetici')]);
    for (const op of [10, 20]) {
      statu.set(op, await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `orn-st-${op}`]));
    }
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === urun ? statu.get(g.opNo) ?? null : null));
    adimCiktisiCozucusuKaydet(async () => null);
    await malKabulAlaniCiz(ortam.vt);
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.uyari-parca-teslim', 'true', $1)", [kisiler.get('yonetici')]);
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-HN', 'ORN neden', 994)");
    depo = await istasyon('depo');
    freze = await istasyon('talasli');
  });
  after(async () => {
    adimStatusuCozucusuKaydet(async () => null);
    adimCiktisiCozucusuKaydet(async () => null);
    await app?.close();
    await ortam?.kaldir();
  });

  type Karar = 'sartli_kabul' | 'kabul' | 'red';
  const kararVer = async (kayit: number, karar: Karar): Promise<void> => {
    const yonetici = await kisi('yonetici');
    await o().vt.tx((db) => hataliKarariVer(db, yonetici, kayit, { karar, not: 'ORN not', ncrKimlik: null }));
  };
  // Emir OP 10'da `serbest` sağlam sayar, `ayrilan` parçayı hatalı ayırır; ayrılanın kalite kaydı döner.
  async function ayir(serbest: number, ayrilan: number, g: { ist?: Emir['ist']; parti?: number; hammadde?: number } = {}): Promise<{ e: Emir; kayit: number; kol: number }> {
    const e = await emir(serbest + ayrilan, { ...g, sayilan: 0 });
    if (serbest > 0) await say(e, serbest);
    const c = await istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: ayrilan });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { e, kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id };
  }
  async function sartliEmir(serbest: number, sartli: number, g: { ist?: Emir['ist']; parti?: number; hammadde?: number } = {}): Promise<Emir> {
    const { e, kayit } = await ayir(serbest, sartli, { hammadde: 30, ...g });
    await kararVer(kayit, 'sartli_kabul');
    // Makine sıradaki emir için boşalır.
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBitir(db, operator, e.id, undefined));
    return e;
  }
  type Satir = [KaliteDurumu, number];
  const op10 = (x: { malzemeId: number; statuId: number | null }): boolean => x.malzemeId === hm && x.statuId === statu.get(10);
  const satir = (x: { kaliteDurumu?: KaliteDurumu | undefined; miktar: string }): Satir => [x.kaliteDurumu ?? 'serbest', Number(x.miktar)];
  const sepetler = async (e: Emir, istasyonId: number) => {
    const c = await istek('yonetici', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(istasyonId)}&uretimEmriId=${String(e.id)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return istasyonSepetleriCevabi.parse(c.govde);
  };
  const cikan = async (e: Emir, istasyonId = e.ist.id): Promise<Satir[]> => (await sepetler(e, istasyonId)).cikan.filter(op10).map(satir);
  const gelen = async (e: Emir): Promise<Satir[]> => (await sepetler(e, freze.id)).gelen.bekleyen.filter(op10).map(satir);
  // İstasyondaki bütün satırlar: [emir, kalite, adet].
  const hepsi = async (istasyonId: number) => {
    const c = await istek('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(istasyonId)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return istasyonSepetiCevabi.parse(c.govde).satirlar.filter(op10).filter((x) => Number(x.miktar) > 0).map((x) => [x.uretimEmriId, ...satir(x)]);
  };
  // Konumdaki OP 10 statülü parça: [serbest, şartlı]; lotsuz eksi serbestin içindedir.
  const yerde = async (konum: number): Promise<[number, number]> => {
    const b = await o().vt.tek<{ s: string; k: string }>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE kalite_durumu = 'serbest'), 0)::text AS s, COALESCE(sum(miktar) FILTER (WHERE kalite_durumu = 'sartli'), 0)::text AS k
         FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3`, [hm, konum, statu.get(10)]);
    return [Number(b!.s), Number(b!.k)];
  };
  const denge = async (): Promise<void> => {
    const f = await o().vt.tek<{ n: number }>(`SELECT count(*)::int AS n FROM (${DEFTER_FARKI_SECIMI}) f WHERE f.malzeme_id = $1`, [hm]);
    assert.equal(f!.n, 0, 'bakiye hareketlerin toplamına eşit');
  };
  const cek = (e: Emir, miktar: number, g: object = {}) => istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslim-kutusu/sepet/cek', {
    istasyonId: freze.id, kaynakIstasyonId: e.ist.id, malzemeId: hm, partiId: e.parti, statuId: statu.get(10), miktar: String(miktar), uretimEmriId: e.id, kaynakKimligi: randomUUID(), ...g,
  });
  const olur = async (c: Promise<{ durum: number; govde: unknown }>): Promise<void> => { const x = await c; assert.equal(x.durum, 200, JSON.stringify(x.govde)); };
  const SARTLI = { kaliteDurumu: 'sartli' } as const;
  const yolla = async (e: Emir, miktar: number, g: Partial<TeslimGonderGovdesi> = {}) => {
    const c = await gonder(e, miktar, { hedef: { istasyonId: freze.id }, ...SARTLI, ...g });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.teslim;
  };
  const kapat = async (t: { id: number; surum: number }, eylem: 'teslim-al' | 'reddet' | 'iptal-et' | 'itiraz', g: object, kim = 'alan') => {
    const c = await istek<TeslimCevabi>(kim, 'POST', `/stok/teslimler/${String(t.id)}/${eylem}`, { surum: t.surum, ...g });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.teslim;
  };
  // Payı aşan gönderim: istemci emir seçimi penceresini açar, stok değişmez.
  const secimIster = (c: { durum: number; govde: { mesaj?: string } }): void => assert.deepEqual([c.durum, c.govde.mesaj], [400, TESLIM_EMIR_SECIMI]);
  beforeEach(async () => {
    hm = await kart('hammadde');
    freze = await istasyon('talasli');
  });

  if (paket === 'sepet') {
  test('şartlı parça çıkan ve gelen listede serbest parçadan ayrı satırdır; karar beklerken ve red olunca çekilemez', async () => {
    const { e, kayit } = await ayir(9, 1, { hammadde: 30 });
    assert.deepEqual([await cikan(e), await gelen(e)], [[['serbest', 9]], [['serbest', 9]]]);
    assert.equal((await cek(e, 1, SARTLI)).durum, 400);
    await kararVer(kayit, 'sartli_kabul');
    assert.equal(await rezerv(e), 10, 'ayrılan şartlı parçayı da kapsar');
    assert.deepEqual([await cikan(e), await gelen(e)], [[['serbest', 9], ['sartli', 1]], [['serbest', 9], ['sartli', 1]]]);
    const red = await ayir(2, 1, { hammadde: 30 });
    await kararVer(red.kayit, 'red');
    assert.deepEqual([await cikan(red.e), await gelen(red.e)], [[['serbest', 2]], [['serbest', 2]]]);
    assert.equal((await cek(red.e, 1, { kaliteDurumu: 'red' })).durum, 400);
  });

  test('şartlı satır şartlı olarak çekilir, serbest satır değişmez; kalite yazmayan eski istemci serbesti çeker', async () => {
    const e = await sartliEmir(9, 1);
    const c = await cek(e, 1, SARTLI);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.teslim.kaliteDurumu, 'sartli');
    assert.deepEqual([await yerde(e.ist.konum), await yerde(freze.konum)], [[9, 0], [0, 1]]);
    assert.equal((await cek(e, 1, SARTLI)).durum, 400, 'şartlı kalmadı');
    await olur(cek(e, 9));
    assert.deepEqual([await yerde(e.ist.konum), await yerde(freze.konum), await cikan(e)], [[0, 0], [9, 1], []]);
    await denge();
    const eski = await sartliEmir(2, 1);
    await olur(cek(eski, 2));
    assert.deepEqual(await yerde(eski.ist.konum), [0, 1]);
  });

  test('şartlı parça gönderilir ve alınır; reddedilince ve geri çekilince kaynakta şartlı durur, yeniden listelenir', async () => {
    const e = await sartliEmir(9, 1);
    const t = await yolla(e, 1);
    assert.deepEqual(await gelen(e), [['serbest', 9]], 'yoldaki parça ikinci kez alınmaz');
    await kapat(t, 'reddet', { neden: 'ORN' });
    assert.deepEqual([await yerde(e.ist.konum), await gelen(e)], [[9, 1], [['serbest', 9], ['sartli', 1]]]);
    await kapat(await yolla(e, 1), 'iptal-et', {}, 'yonetici');
    assert.deepEqual([await yerde(e.ist.konum), await gelen(e)], [[9, 1], [['serbest', 9], ['sartli', 1]]]);
    await kapat(await yolla(e, 1), 'teslim-al', { alinan: '1' });
    assert.deepEqual([await yerde(e.ist.konum), await yerde(freze.konum)], [[9, 0], [0, 1]]);
    await denge();
  });

  test('aynı lotta iki emir: her emir yalnız kendi şartlı parçasını görür ve gönderir; yoldaki parça ikinci kez gitmez', async () => {
    const x = await sartliEmir(3, 2);
    const y = await sartliEmir(4, 1, { ist: x.ist, parti: x.parti });
    assert.deepEqual([await cikan(x), await cikan(y)], [[['serbest', 3], ['sartli', 2]], [['serbest', 4], ['sartli', 1]]]);
    assert.equal((await cek(y, 2, SARTLI)).durum, 400);
    secimIster(await gonder(y, 2, SARTLI));
    await yolla(x, 1);
    assert.deepEqual([await cikan(x), await cikan(y)], [[['serbest', 3], ['sartli', 1]], [['serbest', 4], ['sartli', 1]]]);
    secimIster(await gonder(x, 2, SARTLI));
    // Emri yazılmadan gönderim: iki emrin de payı yeter, emir uydurulmaz.
    secimIster(await gonder(x, 1, { ...SARTLI, uretimEmriId: null }));
    await olur(cek(x, 1, SARTLI));
    const son = await yolla(y, 1, { uretimEmriId: null });
    assert.equal(son.uretimEmriId, y.id, 'payı kalan tek emir yazılır');
    await denge();
  });

  test('istekli gönderim de emrin şartlı payını aşamaz; emirsiz gönderim serbest satırdaki gibi geçer', async () => {
    const x = await sartliEmir(3, 2);
    const y = await sartliEmir(4, 1, { ist: x.ist, parti: x.parti });
    const i = await istek<{ istek: { id: number } }>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: hm, miktar: '2', istasyonId: freze.id, uretimEmriId: y.id, not: null, kaynakKimligi: randomUUID() });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    secimIster(await gonder(y, 2, { ...SARTLI, hedef: { istasyonId: freze.id }, istekId: i.govde.istek.id }));
    await yolla(y, 1, { istekId: i.govde.istek.id });
    await yolla(x, 2, { uretimEmriId: null, emirsiz: true });
    assert.deepEqual([await yerde(x.ist.konum), (await cikan(x)).filter((s) => s[0] === 'sartli' && s[1] > 0)], [[7, 3], []]);
  });

  test('ayrılan şartlı parçayı da kapsar: serbest pay fazla görünmez, artan parça emirsiz kalır', async () => {
    const eski = await emir(5, { hammadde: 40 });
    await iptalEt(eski);
    const e = await sartliEmir(9, 1, { ist: eski.ist, parti: eski.parti });
    assert.equal(await rezerv(e), 10);
    assert.deepEqual(await hepsi(e.ist.id), [[e.id, 'serbest', 9], [null, 'serbest', 5], [e.id, 'sartli', 1]]);
    // Şartlı parça sonraki istasyona geçince de pay büyümez.
    await olur(cek(e, 1, SARTLI));
    assert.deepEqual([await hepsi(e.ist.id), await hepsi(freze.id)], [[[e.id, 'serbest', 9], [null, 'serbest', 5]], [[e.id, 'sartli', 1]]]);
    // Emirsiz artan şartlı parçanın gittiği yerdeyken de.
    const g = await gonder(e, 5, { uretimEmriId: null, emirsiz: true, hedef: { istasyonId: freze.id } });
    await kapat(g.govde.teslim, 'teslim-al', { alinan: '5' });
    const pay = [...await hepsi(e.ist.id), ...await hepsi(freze.id)].filter((x) => x[0] === e.id);
    assert.equal(pay.reduce((t, x) => t + Number(x[2]), 0), 10, JSON.stringify(pay));
  });

  test('kapanan emrin şartlı artığı hiçbir emrin payı değildir, kaybolmaz; onaysız gönderilmez (4985), sahipsizi yeni emre kalanı kadar gönderilir', async () => {
    const eski = await sartliEmir(1, 2);
    await iptalEt(eski);
    assert.deepEqual(await hepsi(eski.ist.id), [[null, 'serbest', 1], [null, 'sartli', 2]]);
    const z = await emir(4, { ist: eski.ist, parti: eski.parti, baslamaz: true });
    const artan = await gonder(z, 2, { ...SARTLI, hedef: { istasyonId: freze.id } });
    assert.deepEqual([artan.durum, /işinden arttı; Planlama onayı gerekir/u.test(JSON.stringify(artan.govde))], [400, true]);
    // Şartlı parça ayrılan kolun adına yazılıdır; kolunki sahipsiz bırakılmazsa biri yine onay ister (5077).
    const kol = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE birlestigi_emir_id = $1', [eski.id]))!.id;
    for (const e of [eski.id, kol]) await sahipsizBirak(o().vt, e, kisiler.get('yonetici')!);
    const y = await sartliEmir(3, 1, { ist: eski.ist, parti: eski.parti });
    assert.deepEqual((await hepsi(y.ist.id)).filter((x) => x[1] === 'sartli'), [[y.id, 'sartli', 1], [null, 'sartli', 2]]);
    secimIster(await gonder(z, 3, { ...SARTLI, hedef: { istasyonId: freze.id } }));
    await kapat(await yolla(z, 2), 'teslim-al', { alinan: '2' });
    assert.deepEqual([await yerde(freze.konum), await hepsi(freze.id)], [[0, 2], [[z.id, 'sartli', 2]]]);
    assert.deepEqual(await cikan(y), [['serbest', 3], ['sartli', 1]]);
    await denge();
  });

  test('ana emre katılmış kolun ekranı yalnız kendi şartlı parçasını gösterir; ana emirde o parça bir kez sayılır', async () => {
    const { e, kayit, kol } = await ayir(4, 2, { hammadde: 30 });
    assert.notEqual(kol, e.id);
    await kararVer(kayit, 'sartli_kabul');
    assert.equal((await o().vt.tek<{ b: number | null }>('SELECT birlestigi_emir_id AS b FROM uretim_emri WHERE id = $1', [kol]))!.b, e.id);
    assert.deepEqual([await cikan({ ...e, id: kol }), await cikan(e)], [[['sartli', 2]], [['serbest', 4], ['sartli', 2]]]);
  });

  test('emirsiz taşınmış şartlı parça yeni yerinde emirsizdir ve bir emre gönderilebilir', async () => {
    const e = await sartliEmir(2, 1);
    await kapat(await yolla(e, 1, { uretimEmriId: null, emirsiz: true }), 'teslim-al', { alinan: '1' });
    assert.deepEqual([await hepsi(freze.id), await hepsi(e.ist.id)], [[[null, 'sartli', 1]], [[e.id, 'serbest', 2]]]);
    const g = await gonder(e, 1, { ...SARTLI, kaynak: { istasyonId: freze.id }, hedef: { istasyonId: depo.id } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
  });

  test('şartlı satırın getireni ve kökeni kendi girişindendir; karar serbest satırın girişini değiştirmez', async () => {
    const e = await sartliEmir(2, 1);
    const satirlari = async (istasyonId: number) => (await sepetler(e, istasyonId)).cikan.filter(op10).map((x) => [x.kaliteDurumu ?? 'serbest', x.koken, x.getiren]);
    assert.deepEqual(await satirlari(e.ist.id), [['serbest', 'uretim', 'Deneme operator'], ['sartli', 'uretim', 'Deneme Yönetici']]);
    await kapat(await yolla(e, 1), 'teslim-al', { alinan: '1' });
    await kapat(await yolla(e, 1, { kaliteDurumu: 'serbest' }), 'teslim-al', { alinan: '1' });
    assert.deepEqual((await satirlari(freze.id)).map((x) => x.slice(0, 2)), [['serbest', 'teslim'], ['sartli', 'teslim']]);
    // Kaynakta kalan serbest parça hâlâ üretilen parçadır.
    assert.deepEqual(await satirlari(e.ist.id), [['serbest', 'uretim', 'Deneme operator']]);
  });

  for (const serbest of [0, 3]) test(`bırakılan şartlı parçaya itirazda iade şartlı açılır; hedefteki serbest parçaya dokunulmaz (hedefte ${String(serbest)} serbest)`, async () => {
    const e = await sartliEmir(3, 1);
    if (serbest > 0) await olur(cek(e, serbest));
    const t = await yolla(e, 1, { birak: true });
    assert.deepEqual([t.durum, await yerde(freze.konum)], ['teslim', [serbest, 1]]);
    await kapat(t, 'itiraz', { neden: 'ORN' });
    const iade = await o().vt.sorgu<{ q: string; m: string }>("SELECT kalite_durumu AS q, miktar::text AS m FROM stok_teslim WHERE kaynak_kimligi = $1", [`itiraz:${String(t.id)}`]);
    assert.deepEqual(iade.map((x) => [x.q, Number(x.m)]), [['sartli', 1]]);
  });

  test('üretim etiketi serbest satırındır: şartlı satırda etiketli pay görünmez, şartlı teslim etiketin payını tüketmez', async () => {
    const e = await emir(3, { hammadde: 30, sayilan: 0, adim30: true });
    // OP 20 ve OP 30 aynı istasyondadır; parça frezede OP 10 statüsünde etiketlenmez, etiket OP 20 çıkışında basılır.
    await say(e, 2);
    const c = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 1 });
    await kararVer(c.govde.kayitId, 'sartli_kabul');
    // Etiket OP 10 satırına doğrudan yazılır: satır anahtarı şartlı satırınkiyle aynıdır.
    await o().sahip.sorgu(
      `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
       VALUES ('ORN-UE-1', 'orn-ue-1', $1, $2, $3, $4, $5, 10, 20, NULL, false, 2, $6)`, [e.ist.konum, hm, e.parti, statu.get(10), e.id, kisiler.get('operator')]);
    const etiketli = async () => (await sepetler(e, e.ist.id)).cikan.filter(op10).map((x) => [...satir(x), x.etiketlenen === undefined ? null : Number(x.etiketlenen)]);
    assert.deepEqual(await etiketli(), [['serbest', 2, 2], ['sartli', 1, null]]);
    await yolla(e, 1);
    assert.deepEqual((await etiketli())[0], ['serbest', 2, 2]);
    await yolla(e, 1, { kaliteDurumu: 'serbest' });
    assert.deepEqual((await etiketli())[0], ['serbest', 1, 1]);
  });

  test('iki kişi aynı şartlı parçayı aynı anda ister: çekmede, göndermede ve ikisi birlikteyken yalnız biri geçer', async () => {
    const x = await sartliEmir(1, 1);
    const y = await sartliEmir(1, 1, { ist: x.ist, parti: x.parti });
    const z = await sartliEmir(1, 1, { ist: x.ist, parti: x.parti });
    const govde = { ...SARTLI, hedef: { istasyonId: freze.id } };
    for (const ikisi of [[cek(x, 1, SARTLI), cek(x, 1, SARTLI)], [gonder(y, 1, govde), gonder(y, 1, govde)], [cek(z, 1, SARTLI), gonder(z, 1, govde)]]) {
      const d = (await Promise.all(ikisi)).map((c) => c.durum).sort();
      assert.deepEqual(d, [200, 400], 'satırda öteki emrin parçası dururken de');
    }
    assert.ok(await o().vt.tek('SELECT 1 FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = \'sartli\' AND miktar < 0', [hm]) === null);
    await denge();
  });

  test('okutarak alma yalnız serbest parçayı verir; yerinde yalnız şartlı parça varsa nedenini söyler', async () => {
    const e = await sartliEmir(2, 1, { hammadde: 3 });
    const yer = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [e.ist.konum]))!.kod;
    const onizle = () => istek<{ satirlar: { miktar: string }[] }>('yonetici', 'GET', `/stok/teslim-kutusu/okutarak-al?kod=${encodeURIComponent(`MLZ:${String(hm)}`)}&yerKodu=${encodeURIComponent(yer)}`);
    const once = await onizle();
    assert.deepEqual(once.govde.satirlar.map((x) => Number(x.miktar)), [2], JSON.stringify(once.govde));
    await olur(cek(e, 2));
    assert.deepEqual([(await onizle()).govde.mesaj, await yerde(e.ist.konum)], [SARTLI_OKUTULMAZ, [0, 1]]);
  });
  }

  if (paket === 'sayim') {
  const op20 = (e: Emir) => ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id]);
  const terminalSay = async (e: Emir, adet: number): Promise<void> => {
    const operator = await kisi('operator');
    await o().vt.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez' })));
  };
  const op20Say = async (e: Emir, adet: number): Promise<void> => {
    const operator = await kisi('operator');
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL) ON CONFLICT DO NOTHING', [await op20(e), freze.konum]);
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    await terminalSay(e, adet);
  };
  // 4845: depocunun istek teslimi ve okutması statüsüz lotta; ekranın okuduğu iki liste ve gönderdiği gövde.
  test('statüsüz lotta her kalite ayrı satırdır; şartlı gönderim yalnız şartlı satırı düşer, bitince serbestten çekmez', async () => {
    await emir(1, { hammadde: 1 });
    const lot = await ekle("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, 'ORN-LT-45', $2) RETURNING id::int AS id", [hm, kisiler.get('yonetici')]);
    const yer = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ODA-45', 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    const yaz = (k: KaliteDurumu, m: number) => o().sahip.sorgu(
      `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT ON CONSTRAINT stok_bakiye_tek DO UPDATE SET miktar = EXCLUDED.miktar`, [hm, yer, lot, k, m]);
    type Satir = { malzemeId: number; partiId: number | null; konumId?: number; kaliteDurumu?: KaliteDurumu; miktar: string };
    const sirali = (l: Satir[]) => l.filter((x) => x.partiId === lot).map((x) => [x.kaliteDurumu, Number(x.miktar)]).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const yerdeki = async () => sirali((await istek<{ satirlar: Satir[] }>('yonetici', 'GET', `/stok/teslim-kutusu/yerdeki-stok?konumId=${String(yer)}`)).govde.satirlar);
    const yolla = (miktar: string, ek: object = {}) => istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar, statuId: null, partiId: lot, kaynak: { konumId: yer }, hedef: { istasyonId: freze.id }, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...ek });
    await yaz('karar_bekliyor', 2);
    assert.deepEqual(await yerdeki(), [['karar_bekliyor', 2]]);
    const bekler = await yolla('1');
    assert.equal(bekler.durum, 400, JSON.stringify(bekler.govde));
    assert.equal(bekler.govde.mesaj, 'Burada 0 var; fazlası gönderilemez.');
    const oneri = await istek<{ oneriler: { partiId: number | null }[] }>('yonetici', 'GET', `/stok/malzemeler/${String(hm)}/cikis-onerisi?miktar=1`);
    assert.deepEqual(oneri.govde.oneriler.filter((x) => x.partiId === lot), [], 'karar bekleyen satır çıkış önerisine girmez');
    await yaz('serbest', 5);
    await yaz('sartli', 3);
    assert.deepEqual(await yerdeki(), [['karar_bekliyor', 2], ['sartli', 3], ['serbest', 5]]);
    const coz = await istek<{ yerler: Satir[] }>('yonetici', 'GET', '/stok/teslim-kutusu/kod-coz?kod=LOT:ORN-LT-45');
    assert.deepEqual(sirali(coz.govde.yerler.filter((x) => x.konumId === yer)), [['karar_bekliyor', 2], ['sartli', 3], ['serbest', 5]]);
    const fazla = await yolla('6');
    assert.deepEqual([fazla.durum, fazla.govde.mesaj], [400, 'Burada 5 var; fazlası gönderilemez.'], 'serbest yetmeyince şartlı satır eklenmez');
    const g = await yolla('3', SARTLI);
    assert.deepEqual([g.durum, g.govde.teslim.kaliteDurumu], [200, 'sartli'], JSON.stringify(g.govde));
    const ikinci = await yolla('1', SARTLI);
    assert.equal(ikinci.durum, 400, JSON.stringify(ikinci.govde));
    assert.deepEqual((await yerdeki()).filter(([k]) => k !== 'sartli'), [['karar_bekliyor', 2], ['serbest', 5]]);
    // Kalite yazmayan eski istemci serbesti çeker.
    const eski = await yolla('5');
    assert.deepEqual([eski.durum, eski.govde.teslim.kaliteDurumu], [200, 'serbest']);
  });
  test('serbest ve şartlı parça alınıp sonraki adımda sayılınca ikisi de tüketilir; çıkan parçanın biri şartlı kalır', async () => {
    const e = await sartliEmir(9, 1);
    assert.deepEqual([(await cek(e, 9)).durum, (await cek(e, 1, SARTLI)).durum], [200, 200]);
    await op20Say(e, 10);
    assert.deepEqual([await yerde(e.ist.konum), await yerde(freze.konum)], [[0, 0], [0, 0]]);
    const cikti = await o().vt.sorgu<{ q: string; m: string }>(
      'SELECT kalite_durumu AS q, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 GROUP BY 1 ORDER BY 1', [hm, statu.get(20)]);
    assert.deepEqual(cikti.map((x) => [x.q, Number(x.m)]), [['sartli', 1], ['serbest', 9]]);
    await denge();
  });

  const gecKipi = () => o().sahip.sorgu(
    "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-malzeme-yok', '\"gec\"', $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [kisiler.get('yonetici')]);
  test('şartlı parça alınmadan sayılırsa teslimi eksiyi kapatır, sonra gelen serbest parça durur; azaltılıp yeniden sayılınca sonuç değişmez (5744)', async () => {
    await gecKipi();
    const e = await sartliEmir(3, 1);
    await olur(cek(e, 2));
    await op20Say(e, 3);
    assert.deepEqual(await yerde(freze.konum), [-1, 0]);
    await olur(cek(e, 1, SARTLI));
    assert.deepEqual([await yerde(e.ist.konum), await yerde(freze.konum)], [[1, 0], [0, 0]], 'şartlı teslim eksiyi kapatır');
    await olur(cek(e, 1));
    assert.deepEqual(await yerde(freze.konum), [1, 0], 'serbest teslim fazladır, durur');
    await denge();
    freze = await istasyon('talasli');
    hm = await kart('hammadde');
    const f = await sartliEmir(2, 1);
    await olur(cek(f, 2));
    await op20Say(f, 3);
    await olur(cek(f, 1, SARTLI));
    assert.deepEqual(await yerde(freze.konum), [0, 0]);
    await terminalSay(f, -1);
    assert.deepEqual(await yerde(freze.konum), [1, 0], 'geri alınan, serbest olandır');
    await terminalSay(f, 1);
    assert.deepEqual(await yerde(freze.konum), [0, 0]);
    await denge();
  });

  // 4748 ile: OP 20 teslim alınmadan sayılır, ürünün biri hatalı ayrılır.
  const alinmadanIsle = async () => {
    await gecKipi();
    const e = await emir(3, { hammadde: 30, sonAdim20: true, adim30: true });
    const teslim = await yolla(e, 3, { kaliteDurumu: 'serbest' });
    await op20Say(e, 2);
    const c = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 1 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await yerde(freze.konum), [-2, 0], 'hatalı parça karara kadar girdi hâlindedir');
    return { e, teslim, kayit: c.govde.kayitId };
  };
  // OP 20 ürünü: [kalite, lotlu mu, miktar]; duran ve sonraki adımda tüketilen.
  const op20Urunu = async () => [
    await o().vt.sorgu<{ q: string; l: boolean; m: string }>(
      'SELECT kalite_durumu AS q, parti_id IS NOT NULL AS l, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 GROUP BY 1, 2 ORDER BY 1, 2', [hm, statu.get(20)]),
    await o().vt.sorgu<{ q: string; l: boolean; m: string }>(
      `SELECT COALESCE(h.kaynak_kalite_durumu, 'serbest') AS q, h.parti_id IS NOT NULL AS l, sum(h.miktar)::text AS m FROM stok_hareketi h
        WHERE h.malzeme_id = $1 AND h.kaynak_statu_id = $2 AND h.tur = 'cikis' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY 1, 2 ORDER BY 1, 2`, [hm, statu.get(20)]),
  ].map((l) => l.map((x) => [x.q, x.l ? 'lotlu' : 'lotsuz', Number(x.m)]));
  test('teslim alınmadan sayılan parçanın biri şartlı kabul edilip sonraki adımda kullanılmışsa teslim alınınca sarf kendi kalitesiyle lotlanır, şartlı parça serbeste dönmez', async () => {
    const { e, teslim, kayit } = await alinmadanIsle();
    await kararVer(kayit, 'sartli_kabul');
    assert.deepEqual([await yerde(freze.konum), await op20Urunu()], [[-3, 0], [[['sartli', 'lotsuz', 1], ['serbest', 'lotsuz', 2]], []]]);
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBitir(db, operator, e.id, undefined));
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    await terminalSay(e, 3);
    assert.deepEqual(await op20Urunu(), [[], [['sartli', 'lotsuz', 1], ['serbest', 'lotsuz', 2]]]);
    await kapat(teslim, 'teslim-al', { alinan: '3' });
    assert.deepEqual([await yerde(freze.konum), await op20Urunu()], [[0, 0], [[], [['sartli', 'lotlu', 1], ['serbest', 'lotlu', 2]]]]);
    await denge();
  });

  test('teslim alınmadan sayılan parçanın biri karar beklerken teslim alınınca karar bekleyen parça durur; şartlı kabul onu lotuyla çevirir', async () => {
    const { teslim, kayit } = await alinmadanIsle();
    await kapat(teslim, 'teslim-al', { alinan: '3' });
    assert.deepEqual([await yerde(freze.konum), await op20Urunu()], [[1, 0], [[['serbest', 'lotlu', 2]], []]]);
    await kararVer(kayit, 'sartli_kabul');
    assert.deepEqual([await yerde(freze.konum), await op20Urunu()], [[0, 0], [[['sartli', 'lotlu', 1], ['serbest', 'lotlu', 2]], []]]);
    await denge();
  });

  const paylar = async (e: Emir, y: Emir) => {
    const x = [...await hepsi(e.ist.id), ...await hepsi(freze.id)];
    const adet = (emirId: number | null, kalite: KaliteDurumu) => x.filter((s) => s[0] === emirId && s[1] === kalite).reduce((t, s) => t + Number(s[2]), 0);
    return { serbest: adet(e.id, 'serbest'), sartli: adet(e.id, 'sartli'), oteki: adet(y.id, 'serbest'), emirsiz: adet(null, 'serbest') };
  };
  async function eksiKurulumu(emirsiz: 5 | 0 = 5): Promise<{ e: Emir; y: Emir }> {
    await gecKipi();
    const eski = emirsiz === 0 ? undefined : await emir(emirsiz, { hammadde: 60 });
    if (eski !== undefined) await iptalEt(eski);
    const e = await sartliEmir(6, 2, eski === undefined ? { hammadde: 60 } : { ist: eski.ist, parti: eski.parti });
    const y = await emir(4, { ist: e.ist, parti: e.parti });
    assert.deepEqual(await paylar(e, y), { serbest: 6, sartli: 2, oteki: 4, emirsiz });
    return { e, y };
  }
  for (const eksi of [1, 3]) test(`açık eksi (${String(eksi)}) varken payları değişmez, aynı parça iki kez pay olmaz; eksi kapanınca pay eski kuralına döner`, async () => {
    const { e, y } = await eksiKurulumu();
    await op20Say(e, eksi);
    assert.deepEqual([await yerde(e.ist.konum), await yerde(freze.konum)], [[15, 2], [-eksi, 0]]);
    assert.deepEqual(await paylar(e, y), { serbest: 6, sartli: 2, oteki: 4, emirsiz: 5 });
    await olur(cek(e, eksi));
    assert.deepEqual(await paylar(e, y), { serbest: 6 - eksi, sartli: 2, oteki: 4, emirsiz: 5 });
    await denge();
  });
  for (const emirsiz of [5, 0] as const) test(`parçaların hepsi alınmadan sayılınca (ayrılan 0, emirsiz ${String(emirsiz)}) emir serbest ve şartlı parçasını yine görür ve çeker; fazlasını çekemez`, async () => {
    const { e, y } = await eksiKurulumu(emirsiz);
    await op20Say(e, 8);
    assert.deepEqual([await rezerv(e), await yerde(freze.konum), await paylar(e, y)], [0, [-8, 0], { serbest: 6, sartli: 2, oteki: 4, emirsiz }]);
    assert.equal((await cek(e, 3, SARTLI)).durum, 400);
    await olur(cek(e, 6));
    await olur(cek(e, 2, SARTLI));
    assert.deepEqual([await yerde(e.ist.konum), await yerde(freze.konum)], [[4 + emirsiz, 0], [0, 0]]);
    assert.equal((await paylar(e, y)).oteki, 4);
    await denge();
  });
  test('eksi satırı sayımla kapanınca açık eksi sayılmaz: yalnız satırda duran eksi kadar şartlı parça paydan muaftır', async () => {
    const { e, y } = await eksiKurulumu();
    await op20Say(e, 2);
    assert.deepEqual(await paylar(e, y), { serbest: 6, sartli: 2, oteki: 4, emirsiz: 5 });
    // Frezede sayım fazlası 1 parça girilir: lotsuz satırın eksisi 1'e iner, emrin hareketi eksi 2 kalır.
    await o().sahip.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('sayim', pg_current_xact_id(), $1) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, hedef_statu_id, miktar, kisi_id) VALUES ('sayim_fazla', $2, $3, $4, 1, $1) RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [kisiler.get('yonetici'), hm, freze.konum, statu.get(10)]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 1 WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NULL AND statu_id = $3', [hm, freze.konum, statu.get(10)]);
    assert.deepEqual([await yerde(freze.konum), await rezerv(e), await paylar(e, y)], [[-1, 0], 6, { serbest: 5, sartli: 2, oteki: 4, emirsiz: 6 }]);
    await denge();
  });
  test('kendi lotunda da parçası olan emrin açık eksisi lot ile şartlı parçanın toplamından bir kez düşülür', async () => {
    const { e, y } = await eksiKurulumu();
    const lot = await ekle('INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id::int AS id', [hm, e.id, kisiler.get('yonetici'), `ORN-UL-${String(sira += 1)}`]);
    for (const [kalite, miktar] of [['serbest', 8], ['sartli', 2]] as const) {
      await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, $6, now())', [hm, e.ist.konum, lot, statu.get(10), kalite, miktar]);
    }
    await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = miktar + 10 WHERE uretim_emri_id = $1 AND statu_id = $2', [e.id, statu.get(10)]);
    assert.deepEqual(await paylar(e, y), { serbest: 14, sartli: 4, oteki: 4, emirsiz: 5 });
    await op20Say(e, 4);
    assert.deepEqual([await rezerv(e), await yerde(freze.konum), await paylar(e, y)], [14, [-4, 0], { serbest: 14, sartli: 4, oteki: 4, emirsiz: 5 }]);
  });
  test('şartlı pay yalnız aynı lotun ve aynı hâlin parçasıdır: sonraki hâldeki ve öteki lottaki şartlı parça karışmaz', async () => {
    const { e, y } = await eksiKurulumu();
    await olur(cek(e, 2, SARTLI));
    await op20Say(e, 2);
    assert.deepEqual(await paylar(e, y), { serbest: 6, sartli: 0, oteki: 4, emirsiz: 5 }, 'OP 20 hâlindeki şartlı parça OP 10 payından düşülmez');
    const z = await sartliEmir(1, 1, { ist: e.ist, parti: e.parti });
    await olur(cek(z, 1, SARTLI));
    assert.deepEqual((await hepsi(freze.id)).filter((x) => x[1] === 'sartli'), [[z.id, 'sartli', 1]], 'aynı yerde başka hâldeki parçanın emri pay almaz');
    hm = await kart('hammadde');
    const a = await sartliEmir(3, 2, { hammadde: 5 });
    const b = await sartliEmir(4, 1, { ist: a.ist, hammadde: 5 });
    assert.notEqual(a.parti, b.parti);
    assert.deepEqual((await hepsi(a.ist.id)).filter((x) => x[1] === 'sartli').sort((k, l) => Number(k[0]) - Number(l[0])), [[a.id, 'sartli', 2], [b.id, 'sartli', 1]]);
  });
  test('emrin kendi lotundaki şartlı parça bir kez düşülür (hareketi de varken)', async () => {
    const { e, y } = await eksiKurulumu();
    const lot = await ekle('INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id::int AS id', [hm, e.id, kisiler.get('yonetici'), `ORN-UL-${String(sira += 1)}`]);
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, 2, now())', [hm, e.ist.konum, lot, statu.get(10), 'sartli']);
    await o().sahip.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('transfer', pg_current_xact_id(), $1) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, hedef_konum_id, hedef_statu_id, hedef_kalite_durumu, miktar, kisi_id, uretim_emri_id, giris_kaynagi, parti_secimi) VALUES ('giris', $2, $3, $4, $5, 'sartli', 2, $1, $6, 'uretim', 'kisi') RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [kisiler.get('yonetici'), hm, lot, e.ist.konum, statu.get(10), e.id]);
    await o().sahip.sorgu('UPDATE stok_rezerve SET miktar = miktar + 2 WHERE uretim_emri_id = $1 AND statu_id = $2', [e.id, statu.get(10)]);
    assert.deepEqual(await paylar(e, y), { serbest: 6, sartli: 4, oteki: 4, emirsiz: 5 });
    await denge();
  });
  // Bakiye satırı kilitliyken başlayan iki istek de payı eski hâliyle okur; ikisi de kilidi bekler.
  async function kilitBeklerken<T>(e: Emir, ikisi: () => Promise<T>[]): Promise<T[]> {
    let bekleyen: Promise<T>[] = [];
    await o().vt.tx(async (db) => {
      await db.sorgu("SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = 'sartli' FOR UPDATE", [hm, e.ist.konum]);
      bekleyen = ikisi();
      await new Promise((r) => { setTimeout(r, 1500); });
    });
    return Promise.all(bekleyen);
  }
  test('payı aynı anda okuyan iki çekmeden ikincisi öteki emrin şartlı parçasını alamaz', async () => {
    const x = await sartliEmir(1, 1);
    const y = await sartliEmir(1, 1, { ist: x.ist, parti: x.parti });
    const d = await kilitBeklerken(x, () => [cek(x, 1, SARTLI), cek(x, 1, SARTLI)]);
    assert.deepEqual(d.map((c) => c.durum).sort(), [200, 400], JSON.stringify(d.map((c) => c.govde.mesaj)));
    assert.deepEqual((await cikan(y)).filter((s) => s[0] === 'sartli'), [['sartli', 1]]);
  });
  test('emirsiz kalanı aynı anda okuyan iki gönderimden ikincisi emrin şartlı parçasını alamaz', async () => {
    const eski = await sartliEmir(1, 1);
    await iptalEt(eski);
    const y = await sartliEmir(1, 1, { ist: eski.ist, parti: eski.parti });
    const g = { ...SARTLI, uretimEmriId: null, hedef: { istasyonId: freze.id } };
    const d = await kilitBeklerken(y, () => [gonder(y, 1, g), gonder(y, 1, g)]);
    assert.deepEqual(d.map((c) => c.durum).sort(), [200, 409], JSON.stringify(d.map((c) => c.govde.mesaj)));
    assert.deepEqual((await cikan(y)).filter((s) => s[0] === 'sartli'), [['sartli', 1]]);
  });
  test('yola çıkan şartlı parça satırdan kaybolmaz, yoldaki miktarıyla durur; itirazda yoldaki şartlı parça ikinci kez iade olmaz', async () => {
    const e = await sartliEmir(2, 2);
    const sartlilar = async () => istasyonSepetiCevabi.parse((await istek('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(e.ist.id)}`)).govde)
      .satirlar.filter(op10).filter((x) => x.kaliteDurumu === 'sartli').map((x) => [Number(x.miktar), Number(x.yolda)]);
    await yolla(e, 1);
    assert.deepEqual(await sartlilar(), [[1, 0], [0, 1]]);
    await yolla(e, 1);
    assert.deepEqual(await sartlilar(), [[0, 2]]);
    const f = await sartliEmir(2, 2);
    const t = await yolla(f, 2, { birak: true });
    await olur(gonder(f, 1, { ...SARTLI, kaynak: { istasyonId: freze.id }, hedef: { istasyonId: depo.id } }));
    await kapat(t, 'itiraz', { neden: 'ORN' });
    const iade = await o().vt.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_teslim WHERE kaynak_kimligi = $1', [`itiraz:${String(t.id)}`]);
    assert.deepEqual(iade.map((x) => Number(x.m)), [1]);
  });
  }
});
