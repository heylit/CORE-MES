import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { EmirAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { UretimGirisiCevabi, UretimGirisiKaydetCevabi, UretimGirisiKontrolCevabi, UretimGirisiOperasyonu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { elleIlkParcaCozucusu, emirBaslat, emirBitir, emirSayim, sayimKanaliyla, uretimEmriAc, type IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { YENI_ENGEL } from '../uretim-emirleri/disari.ts';
import { partiKaynaklari } from './disari.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4770 D2: tabloda yazılan doğru toplam. Emirler gerçek komutlarla açılır, sayılır ve biter; stok gerçek hareketlerdir. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
type Hata = { hata?: string; mesaj?: string; alan?: string; ayrinti?: unknown };
type Toplam = { eski: number | null; yeni: number };
type Op = { isEmriId: number; saglam?: Toplam; hurda?: Toplam };

describe('4770 D2 stok: doğru toplamı yazma (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let [projeId, sira, tip, neden, ym, hm, rev, kabul] = [0, 0, 0, 0, 0, 0, 0, 0];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const no = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;

  async function istek<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<{ durum: number; govde: T & Hata; ham: string }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T & Hata, ham: c.body };
  }
  async function kisiEkle(ad: string, rolKodu: string | null): Promise<void> {
    const yonetici = kisiler.get('yonetici');
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      if (rolKodu !== null) {
        await rolAta(db, yonetici!, y, await no('SELECT id FROM rol WHERE kod = $1', [rolKodu]));
        await rolAl(db, yonetici!, y, await no("SELECT id FROM rol WHERE kod = 'yonetici'"));
      }
      return y;
    }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-UG-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-ug-${sira}`, tur, sira, JSON.stringify({ id: `orn-ug-${sira}`, com: { ad: `ORN ${tur}`, birim: tur === 'hammadde' ? 'kg' : 'adet' } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await no('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`ORNM${sira}`, 'ORN merkez']);
    const id = await no('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`ORNI${sira}`, `ORN istasyon ${sira}`, im]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    return { id, makine: await no('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`ORNT${sira}`, 'ORN tezgâh', id]) };
  }

  async function hammaddeVer(istasyonId: number, miktar: string, uretimEmriId?: number): Promise<void> {
    const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar }] });
    assert.equal(mk.durum, 200, mk.ham);
    const t = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar, statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: kabul }, hedef: { istasyonId }, ...(uretimEmriId === undefined ? {} : { uretimEmriId }),
    });
    assert.equal(t.durum, 200, t.ham);
    const al = await istek('yonetici', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: miktar });
    assert.equal(al.durum, 200, al.ham);
  }

  // Adım başına sayılan sağlam; `biten` kadar ilk adım bitirilir. Hammadde ilk istasyona bütün emre yetecek kadar verilir (0,1 kg/adet).
  interface Kurulum { adet?: number; sayilan: (number | null)[]; biten?: number }
  async function kur({ adet = 100, sayilan, biten = 0 }: Kurulum): Promise<{ id: number; ie: number[]; ist: number[] }> {
    const yerler = [];
    for (const _ of sayilan) yerler.push(await istasyon());
    const isEmirleri = yerler.map((y, i): IsEmriGirdisi => ({
      sira: i + 1, opNo: (i + 1) * 10, ad: `ORN adım ${i + 1}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: y.makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: i === 0 ? [{ malzemeNo: hm, miktar: '0.1' }] : [],
    }));
    const [planci, yonetici] = [await yukle('planlama'), await yukle('yonetici')];
    const r = await o().vt.tx((db) => uretimEmriAc(db, planci, { projeId, malzemeNo: ym, adet, teslim: null, kaynakRotaRevizyonId: rev, stoktanRezerve: false, isEmirleri }));
    const [id, ie] = [r.uretimEmriId, [...r.isEmriIdleri]];
    await hammaddeVer(yerler[0]!.id, String(adet / 5));
    for (const [i, n] of sayilan.entries()) {
      if (n === null) continue;
      await o().vt.tx((db) => sayimKanaliyla(db, 'terminal', async () => {
        await emirBaslat(db, yonetici, id, undefined, undefined, ie[i]);
        if (n > 0) await emirSayim(db, yonetici, id, { tur: 'saglam', adet: n }, { isEmriId: ie[i]!, ilkParca: 'gerekmez' });
        if (i < biten) await emirBitir(db, yonetici, id, undefined, undefined, ie[i]);
      }));
    }
    return { id, ie, ist: yerler.map((y) => y.id) };
  }
  // İstasyondaki en yeni hammadde lotunun kartı.
  const kartAc = (e: { id: number; ist: number[] }, kartSirasi: number): Promise<number> => no(
    `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id)
     SELECT $1, $5, $2, max(b.parti_id), $3 FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.istasyon_id = $4 AND b.malzeme_id = $2 RETURNING id`,
    [e.id, hm, kisiler.get('yonetici'), e.ist[0], kartSirasi]);
  // Ara parça: son operasyon dışında her operasyon parçayı kendi statüsüne çevirir, sonraki operasyon oradan alır.
  async function statuler(): Promise<void> {
    const idler = new Map<number, number>();
    for (const opNo of [10, 20, 30]) {
      idler.set(opNo, await no("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id",
        [`ORN OP ${opNo}`, `uretim-${randomBytes(4).toString('hex')}`]));
    }
    adimStatusuCozucusuKaydet(async (db, g) => {
      const son = await db.tek<{ n: number }>('SELECT max(op_no)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [g.uretimEmriId]);
      return g.opNo === son?.n ? null : idler.get(g.opNo) ?? null;
    });
  }
  const yukle = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;

  const oplar = async (id: number): Promise<UretimGirisiOperasyonu[]> => {
    const c = await istek<UretimGirisiCevabi>('yonetici', 'GET', '/stok/uretim-girisi-tablosu?suzgec=hepsi&sayfaBoyu=200');
    assert.equal(c.durum, 200, c.ham);
    return c.govde.satirlar.find((x) => x.emirId === id)!.operasyonlar;
  };
  const sayilar = async (id: number) => (await oplar(id)).map((x) => [x.gelen, x.saglam, x.hurda, x.durum]);
  const govde = (operasyonlar: Op[], ek: Record<string, unknown> = {}) => ({ operasyonlar, operatorId: kisiler.get('yonetici'), tarih: null, neden: 'ORN düzeltme', hurdaNedeniId: null, ...ek });
  const kontrol = (g: unknown, kim = 'yonetici') => istek<UretimGirisiKontrolCevabi>(kim, 'POST', '/stok/uretim-girisi-tablosu/kontrol', g);
  const kaydet = (g: Record<string, unknown>, kim = 'yonetici', kimlik?: string) => istek<UretimGirisiKaydetCevabi>(kim, 'POST', '/stok/uretim-girisi-tablosu/kaydet', { onaylanan: [], ...g }, kimlik);
  // Yazan her yolun iz bıraktığı tablolar: hiçbiri değişmediyse hiçbir şey yazılmamıştır.
  const izler = async () => (await o().sahip.tek<Record<string, string>>(
    `SELECT (SELECT count(*) FROM uretim_sayimi) AS sayim, (SELECT count(*) FROM stok_hareketi) AS hareket, (SELECT count(*) FROM uretim_emirleri_elle_hareket) AS elle,
            (SELECT count(*) FROM bildirim_kaydi) AS bildirim, (SELECT count(*) FROM uretim_kaydi) AS kayit, (SELECT sum(surum) FROM uretim_emri) AS surum,
            (SELECT sum(surum) FROM uretim_emirleri_is_emri) AS adim, (SELECT COALESCE(sum(miktar), 0) FROM stok_bakiye) AS bakiye,
            (SELECT COALESCE(sum(miktar), 0) FROM stok_rezerve) AS ayrilan, (SELECT count(*) FROM stok_fis) AS fis`))!;
  const stokNeti = (id: number) => o().sahip.sorgu<{ malzemeId: number; m: number }>(
    `SELECT malzeme_id AS "malzemeId", sum(miktar * ((hedef_konum_id IS NOT NULL)::int - (kaynak_konum_id IS NOT NULL)::int))::float8 AS m FROM stok_hareketi WHERE uretim_emri_id = $1 GROUP BY 1 ORDER BY 1`, [id]);

  before(async () => {
    ortam = await testVeritabaniKur('stok_ug_yaz');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    elleIlkParcaCozucusu(async () => 'gerekmez');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await kisiEkle('yonetici', null);
    await kisiEkle('planlama', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    projeId = await no("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.UG', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await no("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNUG', 'ORN tip', 'TAL') RETURNING id");
    neden = await no("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-UG', 'ORN neden', 900) RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-UG-', 0) ON CONFLICT (onek) DO NOTHING");
    [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    rev = await no(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'yarimamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`,
      [ym, kisiler.get('yonetici')]);
    await malKabulAlaniCiz(ortam.vt);
    await statuler();
    kabul = await no("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); elleIlkParcaCozucusu(null); await ortam?.kaldir(); });

  test('T5, T39: kontrol, kaydın yazacağını yazar ve hiçbir iz bırakmaz; ardından aynı istek kimliğiyle kayıt yazılır', async () => {
    const e = await kur({ sayilan: [60, 50] });
    const once = await izler();
    const g = govde([{ isEmriId: e.ie[0]!, saglam: { eski: 60, yeni: 74 } }, { isEmriId: e.ie[1]!, saglam: { eski: 50, yeni: 45 }, hurda: { eski: 0, yeni: 5 } }], { hurdaNedeniId: neden });
    const k = await kontrol(g);
    assert.equal(k.durum, 200, k.ham);
    assert.deepEqual(await izler(), once);
    const stokOnce = await stokNeti(e.id);
    const y = await kaydet({ ...g, onaylanan: k.govde.engeller });
    assert.equal(y.durum, 200, y.ham);
    assert.deepEqual(await sayilar(e.id), [[100, 74, 0, 'calisiyor'], [74, 45, 5, 'calisiyor']]);
    const sonra = await oplar(e.id);
    assert.deepEqual(k.govde.operasyonlar.map((x) => x.sonra), sonra.map((x) => ({ gelen: x.gelen, saglam: x.saglam, hurda: x.hurda, kalan: x.kalan, bitti: false })));
    const fark = new Map((await stokNeti(e.id)).map((x) => [x.malzemeId, x.m - (stokOnce.find((s) => s.malzemeId === x.malzemeId)?.m ?? 0)]));
    assert.ok(k.govde.stok.length > 0, 'stok değişti');
    for (const s of k.govde.stok) assert.ok(Math.abs(Number(s.fark) - fark.get(s.malzemeId)!) < 1e-9, `${s.malzeme}: ${s.fark}`);
  });
  test('T7, T31: bitmiş operasyonlar açılır, yazılır, yeniden biter', async () => {
    const e = await kur({ sayilan: [74, 74], biten: 2 });
    const r = await kaydet(govde([{ isEmriId: e.ie[0]!, saglam: { eski: 74, yeni: 100 } }, { isEmriId: e.ie[1]!, saglam: { eski: 74, yeni: 100 } }]));
    assert.equal(r.durum, 200, r.ham);
    assert.deepEqual(await sayilar(e.id), [[100, 100, 0, 'tamam'], [100, 100, 0, 'tamam']]);
  });
  const sag = (isEmriId: number, eski: number | null, yeni: number): Op => ({ isEmriId, saglam: { eski, yeni } });
  const emirSatiri = async (id: number) => (await o().sahip.tek<{ durum: string; saglam: number | null }>('SELECT durum, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [id]))!;
  // Kontrol ve kayıt aynı nedenle reddeder; hiçbiri iz bırakmaz.
  async function reddedilir(g: Record<string, unknown>, durum: number, ileti: RegExp, kim = 'yonetici'): Promise<void> {
    const once = await izler();
    for (const r of [await kontrol(g, kim), await kaydet(g, kim)]) {
      assert.equal(r.durum, durum, r.ham);
      assert.match(r.govde.mesaj ?? '', ileti);
    }
    assert.deepEqual(await izler(), once);
  }

  test('T6: üç değişiklikten ikincisi reddedilince birincisi de yazılmaz; istek kimliği yeniden kullanılır', async () => {
    const [a, b, c] = [await kur({ sayilan: [50] }), await kur({ sayilan: [50] }), await kur({ sayilan: [50] })];
    const [once, kimlik] = [await izler(), randomUUID()];
    const r = await kaydet(govde([sag(a.ie[0]!, 50, 60), sag(b.ie[0]!, 50, 101), sag(c.ie[0]!, 50, 60)]), 'yonetici', kimlik);
    assert.equal(r.durum, 409, r.ham);
    assert.match(r.govde.mesaj ?? '', /en çok 50 adet/);
    assert.deepEqual(await izler(), once);
    const y = await kaydet(govde([sag(a.ie[0]!, 50, 60), sag(b.ie[0]!, 50, 100), sag(c.ie[0]!, 50, 60)]), 'yonetici', kimlik);
    assert.deepEqual([y.durum, y.govde.yazilan], [200, 3], y.ham);
  });

  test('T7: kapısı tutmayan operasyon açık kalır; kontrol söyler, onaysız kayıt 409, onaylı kayıt yazılır', async () => {
    const e = await kur({ sayilan: [90, 74], biten: 2 });
    const ac = await istek('yonetici', 'POST', `/adimli-emirler/${e.id}/is-emirleri/${e.ie[0]!}/bitisi-geri-al`);
    assert.equal(ac.durum, 200, ac.ham);
    const g = govde([sag(e.ie[1]!, 74, 80)]);
    const k = await kontrol(g);
    assert.equal(k.durum, 200, k.ham);
    assert.match(k.govde.engeller.map((x) => x.metin).join('|'), /^OP 20 açık kalacak: /);
    assert.deepEqual([k.govde.yenidenAcilan, k.govde.operasyonlar[0]!.sonra.bitti], [[e.ie[1]], false]);
    const once = await izler();
    const r = await kaydet(g);
    assert.deepEqual([r.durum, r.govde.mesaj], [409, YENI_ENGEL]);
    assert.deepEqual(await izler(), once);
    const y = await kaydet({ ...g, onaylanan: k.govde.engeller });
    assert.equal(y.durum, 200, y.ham);
    assert.deepEqual((await sayilar(e.id))[1], [90, 80, 0, 'calisiyor']);
  });

  test('T8, T37: açık ve bitmiş operasyonda sağlamdan hurdaya; net azalma kapanış adedini indirir, net artış açıp yeniden bitirir', async () => {
    const acik = await kur({ sayilan: [100] });
    const r1 = await kaydet(govde([{ isEmriId: acik.ie[0]!, saglam: { eski: 100, yeni: 95 }, hurda: { eski: 0, yeni: 5 } }], { hurdaNedeniId: neden }));
    assert.equal(r1.durum, 200, r1.ham);
    assert.deepEqual((await sayilar(acik.id))[0]!.slice(1, 3), [95, 5]);
    const e = await kur({ sayilan: [90, 80], biten: 2 });
    const bitisler = () => o().sahip.sorgu("SELECT id FROM uretim_kaydi WHERE emir_id = $1 AND olay = 'bitir'", [e.id]);
    const once = (await bitisler()).length;
    const net0 = await kaydet(govde([{ isEmriId: e.ie[0]!, saglam: { eski: 90, yeni: 85 }, hurda: { eski: 0, yeni: 5 } }], { hurdaNedeniId: neden }));
    assert.equal(net0.durum, 200, net0.ham);
    assert.deepEqual(await sayilar(e.id), [[100, 85, 5, 'tamam'], [85, 80, 0, 'tamam']]);
    const azalma = await kaydet(govde([sag(e.ie[1]!, 80, 70)]));
    assert.equal(azalma.durum, 200, azalma.ham);
    assert.deepEqual([await sayilar(e.id), await emirSatiri(e.id)], [[[100, 85, 5, 'tamam'], [85, 70, 0, 'tamam']], { durum: 'bitti', saglam: 70 }]);
    assert.equal((await bitisler()).length, once, 'bitiş geri alınmadı');
    const artis = await kaydet(govde([{ isEmriId: e.ie[1]!, saglam: { eski: 70, yeni: 65 }, hurda: { eski: 0, yeni: 10 } }], { hurdaNedeniId: neden }));
    assert.equal(artis.durum, 200, artis.ham);
    assert.deepEqual([await sayilar(e.id), await emirSatiri(e.id)], [[[100, 85, 5, 'tamam'], [85, 65, 10, 'tamam']], { durum: 'bitti', saglam: 65 }]);
    assert.equal((await bitisler()).length, once + 1);
    // Geri dönüş: hurdadan sağlama, bitiş yine durur.
    const geri = await kaydet(govde([{ isEmriId: e.ie[1]!, saglam: { eski: 65, yeni: 70 }, hurda: { eski: 10, yeni: 5 } }]));
    assert.equal(geri.durum, 200, geri.ham);
    assert.deepEqual([(await sayilar(e.id))[1], await emirSatiri(e.id), (await bitisler()).length], [[85, 70, 5, 'tamam'], { durum: 'bitti', saglam: 70 }, once + 1]);
  });

  test('T33: kapanışı tamamlanan emir, iptal operasyon ve kapanış adedi sayımdan farklı operasyon yazılmaz', async () => {
    const sorgu = (sql: string, d: unknown[]) => o().sahip.sorgu(sql, d);
    const kapali = await kur({ sayilan: [50], biten: 1 });
    await sorgu(`INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum, eski, tamamlanma) VALUES ($1, 'tamam', true, now())
                 ON CONFLICT (uretim_emri_id) DO UPDATE SET durum = 'tamam', eski = true, tamamlanma = now()`, [kapali.id]);
    await reddedilir(govde([sag(kapali.ie[0]!, 50, 45)]), 409, /^Emrin kapanışı tamamlandı/);
    const farkli = await kur({ sayilan: [74], biten: 1 });
    await sorgu('UPDATE uretim_emirleri_is_emri SET saglam_adet = 70 WHERE id = $1', [farkli.ie[0]]);
    await reddedilir(govde([sag(farkli.ie[0]!, 70, 80)]), 409, /Kapanış adedi sayım toplamından farklı/);
    const iptal = await kur({ sayilan: [50, null] });
    await sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [iptal.ie[1]]);
    await reddedilir(govde([sag(iptal.ie[1]!, null, 5)]), 409, /^İptal edilmiş operasyonun/);
  });

  test('K19d (H4): önceki operasyonun sağlamı fasona gidenin altına inmez; karşılığı aynı kayıtta yazılırsa iner', async () => {
    const e = await kur({ sayilan: [50, null] });
    const firma = await no("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN Fasoncu', 'tedarikci', $1, true) RETURNING id", [kisiler.get('yonetici')]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, istasyon_id = NULL, makine_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = $1', [e.ie[1], firma]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id) VALUES ($1, 'gidis', 40, $2)", [e.ie[1], kisiler.get('yonetici')]);
    await reddedilir(govde([sag(e.ie[0]!, 50, 30)]), 409, /^OP 20 fasonuna 40 parça gitti; önceki adımın sağlamı 40 adedin altına inemez\.$/);
    const r = await kaydet(govde([sag(e.ie[0]!, 50, 40)]));
    assert.equal(r.durum, 200, r.ham);
  });

  test('K15 (H3): kontrolün eski sayıları emir kilidinden sonra okunur; araya giren kayıt bu kaydın etkisi görünmez', async () => {
    const e = await kur({ sayilan: [50, null] });
    let istegi: ReturnType<typeof kontrol> | undefined;
    await o().sahip.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]);
      istegi = kontrol(govde([sag(e.ie[0]!, 50, 60)]));
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      for (let n = 0; (await o().sahip.sorgu('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid])).length === 0; n += 1) {
        assert.ok(n < 200, 'kontrol kilidi beklemedi');
        await new Promise((c) => { setTimeout(c, 25); });
      }
      await db.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id, kaynak) VALUES ($1, $2, $3, 'saglam', 5, false, $4, 'elle')",
        [e.id, kisiler.get('yonetici'), e.ist[1], e.ie[1]]);
    });
    const k = await istegi!;
    assert.equal(k.durum, 200, k.ham);
    assert.deepEqual(k.govde.operasyonlar.map((x) => [x.opNo, x.once.saglam, x.sonra.saglam]), [[10, 50, 60], [20, 5, 5]]);
  });

  test('T9, K22: ekrandaki eski sayı tutmuyorsa 409; aynı istek iki kez gelince tek kayıt; sayımı olmayanın eskisi boştur', async () => {
    const e = await kur({ sayilan: [50, null] });
    await reddedilir(govde([sag(e.ie[0]!, 49, 60)]), 409, /^Bu arada değişti/);
    await reddedilir(govde([sag(e.ie[1]!, 0, 10)]), 409, /^Bu arada değişti/);
    const [g, kimlik] = [govde([sag(e.ie[1]!, null, 10)]), randomUUID()];
    const [r1, r2] = [await kaydet(g, 'yonetici', kimlik), await kaydet(g, 'yonetici', kimlik)];
    assert.deepEqual([r1.durum, r2.durum, r2.govde.yazilan], [200, 200, 1], r1.ham + r2.ham);
    assert.equal((await sayilar(e.id))[1]![1], 10);
    await reddedilir(govde([sag(e.ie[0]!, 50, 50)]), 400, /değişiklik yok/);
  });

  test('T10, T41: kilit sırası önce bütün üst emirler, sonra emirler, kimlik sırasıyla', async () => {
    const [a, b] = [await kur({ sayilan: [50] }), await kur({ sayilan: [50] })];
    const ust = await kur({ sayilan: [null] });
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [ust.id]))!.surum;
    const dagit = await istek('yonetici', 'POST', `/adimli-emirler/${ust.id}/partilere-dagit`, { surum, partiler: [{ adet: 50 }, { adet: 50 }] });
    assert.equal(dagit.durum, 200, dagit.ham);
    const parti = (await o().sahip.tek<{ id: number; ie: number }>(
      'SELECT e.id, i.id AS ie FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = e.id WHERE e.ust_emir_id = $1 ORDER BY e.id LIMIT 1', [ust.id]))!;
    const kilitli = (id: number) => o().sahip.tx((db) => db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE NOWAIT', [id])).then(() => false, () => true);
    const bekler = async (tutulan: number, g: Record<string, unknown>, bos: number[]): Promise<void> => {
      let istegi: ReturnType<typeof kaydet> | undefined;
      await o().sahip.tx(async (db) => {
        await db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE', [tutulan]);
        istegi = kaydet(g);
        const [{ pid }] = await db.sorgu<{ pid: number }>('SELECT pg_backend_pid() AS pid') as [{ pid: number }];
        for (let n = 0; ; n += 1) {
          if ((await o().sahip.sorgu('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid])).length > 0) break;
          assert.ok(n < 200, 'kayıt kilidi beklemedi');
          await new Promise((c) => { setTimeout(c, 25); });
        }
        for (const id of bos) assert.equal(await kilitli(id), false, `emir ${id} sırası gelmeden kilitlendi`);
      });
      const r = await istegi!;
      assert.equal(r.durum, 200, r.ham);
    };
    await bekler(a.id, govde([sag(b.ie[0]!, 50, 60), sag(a.ie[0]!, 50, 60)]), [b.id]);
    await bekler(ust.id, govde([sag(a.ie[0]!, 60, 61), sag(parti.ie, null, 10)]), [a.id, parti.id]);
    // Ters sırada iki kişi: ikisi de sonuçlanır.
    const ikisi = await Promise.all([kaydet(govde([sag(a.ie[0]!, 61, 70)])), kaydet(govde([sag(b.ie[0]!, 60, 70)])), kaydet(govde([sag(b.ie[0]!, 60, 80), sag(a.ie[0]!, 61, 80)]))]);
    assert.ok(ikisi.every((r) => r.durum === 200 || r.durum === 409), ikisi.map((r) => r.ham).join());
  });

  test('T11: azaltmada neden, artışta üreten, hurda artışında hurda nedeni zorunludur', async () => {
    const e = await kur({ sayilan: [50] });
    const hurda = { isEmriId: e.ie[0]!, hurda: { eski: 0, yeni: 2 } };
    for (const [g, alan] of [[govde([sag(e.ie[0]!, 50, 40)], { neden: '  ' }), 'neden'], [govde([sag(e.ie[0]!, 50, 60)], { operatorId: null }), 'operatorId'], [govde([hurda]), 'hurdaNedeniId']] as const) {
      const once = await izler();
      const r = await kaydet(g);
      assert.deepEqual([r.durum, r.govde.alan], [400, alan], r.ham);
      if (alan === 'operatorId') assert.equal(r.govde.mesaj, 'Eklenen üretim için üreteni seçin.');
      assert.deepEqual(await izler(), once);
    }
    assert.equal((await kaydet(govde([sag(e.ie[0]!, 50, 60)], { neden: null }))).durum, 200, 'yalnız artışta neden istenmez');
    // Bitmiş operasyonda yer değiştiren adet elle giriş yolundan geçmez; aynı alanlar orada da sorulur.
    const bitmis = await kur({ sayilan: [50], biten: 1 });
    const degis = { isEmriId: bitmis.ie[0]!, saglam: { eski: 50, yeni: 45 }, hurda: { eski: 0, yeni: 5 } };
    for (const [ek, alan] of [[{ operatorId: null, hurdaNedeniId: neden }, 'operatorId'], [{}, 'hurdaNedeniId']] as const) {
      const r = await kaydet(govde([degis], ek));
      assert.deepEqual([r.durum, r.govde.alan], [400, alan], r.ham);
    }
  });

  test('K24 (T4): terminal sayımını azaltma, bitmişi açma ve uç kendi yetkisini ister; biri yoksa hiçbiri yazılmaz', async () => {
    const [acik, bitmis] = [await kur({ sayilan: [50] }), await kur({ sayilan: [74], biten: 1 })];
    await reddedilir(govde([sag(acik.ie[0]!, 50, 60)]), 403, /./, 'operator');
    const artis = sag(acik.ie[0]!, 50, 60);
    assert.equal((await kontrol(govde([artis]), 'planlama')).durum, 200, 'ekleme yetkisi yeter');
    const mudur = await kur({ sayilan: [50] });
    await reddedilir(govde([artis, sag(mudur.ie[0]!, 50, 40)]), 403, /sayım düzeltme yetkisi/, 'planlama');
    await reddedilir(govde([artis, sag(bitmis.ie[0]!, 74, 80)]), 403, /^Bitmiş operasyonu yeniden açmak/, 'planlama');
  });

  test('T32: biten emrin son operasyonu açılıp yeniden biter: stok, sevkiyat kalemi ve kapanış ikinci kez doğmaz', async () => {
    const e = await kur({ sayilan: [90, 80], biten: 2 });
    const say = async () => (await o().sahip.tek<Record<string, number>>(
      `SELECT (SELECT count(*)::int FROM uretim_emirleri_kapanis WHERE uretim_emri_id = $1) AS kapanis,
              (SELECT count(*)::int FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1) AS kalem,
              (SELECT count(*)::int FROM bildirim_kaydi) AS bildirim`, [e.id]))!;
    const once = await say();
    const r = await kaydet(govde([sag(e.ie[1]!, 80, 90)]));
    assert.equal(r.durum, 200, r.ham);
    const sonra = await say();
    assert.deepEqual([sonra.kapanis, sonra.kalem], [once.kapanis, once.kalem]);
    assert.ok(sonra.bildirim! - once.bildirim! <= 1, 'kapanış bildirimi bir kez');
    assert.deepEqual([await emirSatiri(e.id), (await stokNeti(e.id)).find((x) => x.malzemeId === ym)?.m], [{ durum: 'bitti', saglam: 90 }, 90]);
  });

  test('T33: bitişi geri alınamayan operasyona ekleme her nedenle reddedilir, hiçbir şey yazılmaz', async () => {
    const sorgu = (sql: string, d: unknown[]) => o().sahip.sorgu(sql, d);
    const yon = kisiler.get('yonetici');
    const neler: [string, (e: { id: number; ie: number[] }) => Promise<unknown>, RegExp][] = [
      ['kapanışta onay', (e) => sorgu('UPDATE uretim_emirleri_kapanis SET mudur_kisi_id = $2, mudur_zamani = now() WHERE uretim_emri_id = $1', [e.id, yon]), /kapanışında onay var/],
      ['planlamadan kapatma', (e) => sorgu("UPDATE uretim_emri SET bitis = bitis + interval '1 minute' WHERE id = $1", [e.id]), /planlamadan kapatıldı/],
      ['biten kontrol adımı', (e) => sorgu(
        `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, ad, operasyon_tipi_id, kontrol_disi, durum, baslama, bitis, saglam_adet, bagimlilik)
         SELECT uretim_emri_id, 2, 90, 'ORN kontrol', (SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK'), true, 'tamam', baslama, bitis, saglam_adet, 'bekleyen'
           FROM uretim_emirleri_is_emri WHERE id = $1`, [e.ie[0]]), /kontrol adımı \(OP 90\) bitti/],
      ['açık telafi emri', async (e) => sorgu("UPDATE uretim_emri SET emir_turu = 'telafi', telafi_kaynak_emir_id = $2 WHERE id = $1", [(await kur({ sayilan: [null] })).id, e.id]), /telafi emri açık/],
    ];
    for (const [ad, hazirla, ileti] of neler) {
      const e = await kur({ sayilan: [74], biten: 1 });
      await hazirla(e);
      await reddedilir(govde([sag(e.ie[0]!, 74, 80)]), 409, ileti).catch((h: unknown) => { throw new Error(ad, { cause: h }); });
    }
    const terminalsiz = await kur({ sayilan: [90, 74], biten: 1 });
    await sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = now(), saglam_adet = 74 WHERE id = $1", [terminalsiz.ie[1]]);
    await reddedilir(govde([sag(terminalsiz.ie[1]!, 74, 80)]), 409, /terminalden bitirilmedi/);
    const dolu = await kur({ sayilan: [100], biten: 1 });
    await reddedilir(govde([sag(dolu.ie[0]!, 100, 101)]), 409, /^OP 10: .*hedefini \(100 adet\) tamamladı/);
    const smartes = await kur({ sayilan: [74], biten: 1 });
    await sorgu("UPDATE makine SET uretim_kaynagi = 'smartes', uretim_kaynagi_gecerlilik = now() - interval '1 day' WHERE id = (SELECT makine_id FROM uretim_emirleri_is_emri WHERE id = $1)", [smartes.ie[0]]);
    const ayar = (deger: boolean) => sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('smartes.sayim-aktarimi', to_jsonb($1::boolean), $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [deger, yon]);
    await ayar(true);
    try { await reddedilir(govde([sag(smartes.ie[0]!, 74, 80)]), 409, /SmartES/); } finally { await ayar(false); }
    // Sonraki operasyonun bitmiş olması ret değildir.
    const sonraki = await kur({ sayilan: [90, 80], biten: 2 });
    const k = await kontrol(govde([sag(sonraki.ie[0]!, 90, 95)]));
    assert.equal(k.durum, 200, k.ham);
    assert.ok(k.govde.uyarilar.some((u) => u.includes('OP 20 bitmiş')), k.ham);
  });

  test('T34: yalnız işlem sonunda denetlenen kısıtın reddini kontrol de söyler', async () => {
    const e = await kur({ sayilan: [50] });
    await o().sahip.sorgu(`CREATE FUNCTION orn_ug_ret() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      RAISE EXCEPTION 'orn' USING ERRCODE = 'check_violation', CONSTRAINT = 'orn_ug_ret'; END $$`);
    await o().sahip.sorgu(`CREATE CONSTRAINT TRIGGER orn_ug_ret AFTER INSERT ON uretim_sayimi DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.emir_id = ${e.id}) EXECUTE FUNCTION orn_ug_ret()`);
    try {
      const once = await izler();
      const [k, y] = [await kontrol(govde([sag(e.ie[0]!, 50, 60)])), await kaydet(govde([sag(e.ie[0]!, 50, 60)]))];
      assert.deepEqual([k.durum >= 400 && k.durum < 500, k.durum, k.govde.mesaj], [true, y.durum, y.govde.mesaj], k.ham + y.ham);
      assert.deepEqual(await izler(), once);
    } finally { await o().sahip.sorgu('DROP TRIGGER orn_ug_ret ON uretim_sayimi; DROP FUNCTION orn_ug_ret()'); }
  });

  test('T35: önceki ve sonraki operasyon aynı kayıtta azalır; sonraki değişmeden önceki azalmaz', async () => {
    const e = await kur({ sayilan: [100, 100] });
    const once = { isEmriId: e.ie[0]!, saglam: { eski: 100, yeni: 95 }, hurda: { eski: 0, yeni: 5 } };
    await reddedilir(govde([once], { hurdaNedeniId: neden }), 409, /./);
    const r = await kaydet(govde([once, sag(e.ie[1]!, 100, 95)], { hurdaNedeniId: neden }));
    assert.equal(r.durum, 200, r.ham);
    assert.deepEqual((await sayilar(e.id)).map((x) => x.slice(0, 3)), [[100, 95, 5], [95, 95, 0]]);
  });

  test('T35: lot kartıyla sayılmış ara parçada sonraki operasyonun geri verdiği parça aynı lotta öncekinden düşer', async () => {
    await statuler();
    const e = await kur({ sayilan: [null, null] });
    const yonetici = await yukle('yonetici');
    const kart = await kartAc(e, 1);
    for (const ie of e.ie) {
      await o().vt.tx((db) => sayimKanaliyla(db, 'terminal', async () => {
        await emirBaslat(db, yonetici, e.id, undefined, undefined, ie);
        await emirSayim(db, yonetici, e.id, { tur: 'saglam', adet: 80, refakatPartisiId: kart }, { isEmriId: ie, ilkParca: 'gerekmez' });
      }));
    }
    const yerdeki = () => o().sahip.sorgu<{ istasyon: number; malzeme: number; miktar: number }>(
      `SELECT k.istasyon_id AS istasyon, b.malzeme_id AS malzeme, b.miktar::float8 AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.istasyon_id = ANY($1) ORDER BY 1`, [e.ist]);
    assert.deepEqual(await yerdeki(), [{ istasyon: e.ist[0], malzeme: hm, miktar: 12 }, { istasyon: e.ist[1], malzeme: ym, miktar: 80 }]);
    // Yalnız önceki: parçası sonraki operasyonda kullanılmıştır.
    await reddedilir(govde([sag(e.ie[0]!, 80, 75)]), 409, /azaltılamadı\. OP 10: 80 adet bu istasyondan ayrıldı/);
    const r = await kaydet(govde([sag(e.ie[0]!, 80, 75), sag(e.ie[1]!, 80, 75)]));
    assert.equal(r.durum, 200, r.ham);
    assert.deepEqual(await yerdeki(), [{ istasyon: e.ist[0], malzeme: hm, miktar: 12.5 }, { istasyon: e.ist[1], malzeme: ym, miktar: 75 }]);
  });

  test('T35: emrin başka lotu istasyonda dururken azalan kayıt kendi lotundan düşer; o lot ayrılmışsa ret', async () => {
    await statuler();
    const e = await kur({ sayilan: [null, null] });
    const yonetici = await yukle('yonetici');
    const say = (ie: number, adet: number, kart: number) => o().vt.tx((db) => sayimKanaliyla(db, 'terminal', () =>
      emirSayim(db, yonetici, e.id, { tur: 'saglam', adet, refakatPartisiId: kart }, { isEmriId: ie, ilkParca: 'gerekmez' })));
    for (const ie of e.ie) await o().vt.tx((db) => emirBaslat(db, yonetici, e.id, undefined, undefined, ie));
    await say(e.ie[0]!, 15, await kartAc(e, 1));
    await hammaddeVer(e.ist[0]!, '5');
    const kart = await kartAc(e, 2);
    for (const ie of e.ie) await say(ie, 50, kart);
    await reddedilir(govde([sag(e.ie[0]!, 65, 60)]), 409, /azaltılamadı\. Bu lotun parçası istasyonda değil/);
  });

  test('gelen yetmiyorsa ret önceki operasyonu da artırmayı söyler; ikisi birlikte yazılınca geçer', async () => {
    const e = await kur({ sayilan: [50, 50] });
    await reddedilir(govde([sag(e.ie[1]!, 50, 60)]), 409, /^OP 20: .*tamamı sayılmış.* önceki operasyonun \(OP 10\) toplamı da artmalı/);
    const r = await kontrol(govde([sag(e.ie[0]!, 50, 60), sag(e.ie[1]!, 50, 60)]));
    assert.equal(r.durum, 200, r.ham);
    // Önceki operasyon tablodan yazılamıyorsa birlikte yazmak önerilmez, nedeni söylenir.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL, makine_id = NULL WHERE id = $1', [e.ie[0]]);
    await reddedilir(govde([sag(e.ie[1]!, 50, 60)]), 409, /toplamı da artmalı\. OP 10: İstasyonu atanmamış operasyona/);
    const biten = await kur({ sayilan: [50, 50], biten: 1 });
    await reddedilir(govde([sag(biten.ie[1]!, 50, 60)]), 409, /toplamı da artmalı\. OP 10: Bitmiş operasyonu yeniden açmak/, 'planlama');
  });

  test('T36: sağlam 5 azalıp hurda 10 artar: boş yer yoksa 409, 5 varsa yazılır', async () => {
    const [dolu, bos] = [await kur({ sayilan: [100] }), await kur({ sayilan: [95] })];
    const g = (id: number, n: number) => govde([{ isEmriId: id, saglam: { eski: n, yeni: n - 5 }, hurda: { eski: 0, yeni: 10 } }], { hurdaNedeniId: neden });
    await reddedilir(g(dolu.ie[0]!, 100), 409, /^OP 10: Bu adıma giren adedin tamamı sayılmış; fazlası girilemez\.$/);
    const r = await kaydet(g(bos.ie[0]!, 95));
    assert.equal(r.durum, 200, r.ham);
    assert.deepEqual((await sayilar(bos.id))[0]!.slice(1, 3), [90, 10]);
  });

  test('K20: azalma en yeni kayıttan geriye dağılır; düzeltilemeyen atlanır, yetmezse en az kaç yazılabileceği söylenir', async () => {
    const e = await kur({ sayilan: [50] });
    assert.equal((await kaydet(govde([sag(e.ie[0]!, 50, 60)]))).durum, 200);
    const k = await kontrol(govde([sag(e.ie[0]!, 60, 45)]));
    assert.deepEqual(k.govde.dusulen.map((d) => [d.kisi, d.eski, d.yeni]), [['ORN yonetici', 10, 0], ['ORN yonetici', 50, 45]], k.ham);
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id, kaynak) VALUES ($1, $2, $3, 'saglam', 5, false, $4, 'gecmis')`,
      [e.id, kisiler.get('yonetici'), e.ist[0], e.ie[0]]);
    const g = await kontrol(govde([sag(e.ie[0]!, 65, 55)]));
    assert.deepEqual(g.govde.dusulen.map((d) => [d.eski, d.yeni]), [[10, 0]], g.ham);
    await reddedilir(govde([sag(e.ie[0]!, 65, 4)]), 409, /^OP 10: sağlam en az 5 yazılabilir\. .*Geçmiş giriş/);
  });

  test('T40: en yeni kaydın parçası çıkmışsa ret; eski kayda geçilmez, ileti kaydı ve lotu yazar', async () => {
    const e = await kur({ sayilan: [0] });
    const yonetici = await yukle('yonetici');
    const say = (adet: number, refakatPartisiId?: number) => o().vt.tx((db) => sayimKanaliyla(db, 'terminal', () =>
      emirSayim(db, yonetici, e.id, { tur: 'saglam', adet, ...(refakatPartisiId === undefined ? {} : { refakatPartisiId }) }, { isEmriId: e.ie[0]!, ilkParca: 'gerekmez' })));
    await say(60);
    // İkinci hammadde lotunun kartı: en yeni sayım ondan işler, parça ayrı lota girer.
    await hammaddeVer(e.ist[0]!, '5');
    await say(10, await kartAc(e, 2));
    const urun = await o().sahip.sorgu<{ parti: string | null; konum: number; miktar: number }>(
      'SELECT b.parti_id::text AS parti, b.konum_id AS konum, b.miktar::float8 AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.istasyon_id = $1 AND b.malzeme_id = $2 AND b.miktar > 0 ORDER BY b.miktar', [e.ist[0], ym]);
    assert.deepEqual(urun.map((x) => x.miktar), [10, 60]);
    const c = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: ym, konumId: urun[0]!.konum, partiId: urun[0]!.parti, miktar: '10', cikisNedeni: 'numune' });
    assert.equal(c.durum, 200, c.ham);
    await reddedilir(govde([sag(e.ie[0]!, 70, 65)]), 409, /^OP 10: \d\d\.\d\d\.\d{4} \d\d:\d\d ORN yonetici kaydı \(10 adet, lot .+-P2\) azaltılamadı\. /);
  });

  // Emrin istasyonundaki malzeme, lot lot (partisiz olan dahil).
  const lotlar = (istasyonId: number, malzemeId: number) => o().sahip.sorgu<{ parti: string | null; miktar: number }>(
    `SELECT b.parti_id::text AS parti, sum(b.miktar)::float8 AS miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.istasyon_id = $1 AND b.malzeme_id = $2
      GROUP BY 1 HAVING sum(b.miktar) <> 0 ORDER BY 1`, [istasyonId, malzemeId]);
  for (const biten of [0, 1]) {
    test(`T8, K20: iki lota dağılan azalışın karşılığı aynı lotlara yazılır, iki yönde (${biten === 0 ? 'açık' : 'bitmiş'} operasyon)`, async () => {
      const e = await kur({ sayilan: [0] });
      const yonetici = await yukle('yonetici');
      const say = (adet: number, refakatPartisiId?: number) => o().vt.tx((db) => sayimKanaliyla(db, 'terminal', () =>
        emirSayim(db, yonetici, e.id, { tur: 'saglam', adet, ...(refakatPartisiId === undefined ? {} : { refakatPartisiId }) }, { isEmriId: e.ie[0]!, ilkParca: 'gerekmez' })));
      const a = await kartAc(e, 1);
      await say(60, a);
      await hammaddeVer(e.ist[0]!, '5');
      const b = await kartAc(e, 2);
      await say(10, b);
      if (biten === 1) await o().vt.tx((db) => sayimKanaliyla(db, 'terminal', () => emirBitir(db, yonetici, e.id, undefined, undefined, e.ie[0]!)));
      const net = async () => (await o().sahip.sorgu<{ kart: number; tur: string; adet: number }>(
        'SELECT refakat_partisi_id AS kart, tur, sum(adet)::int AS adet FROM uretim_sayimi WHERE emir_id = $1 GROUP BY 1, 2 ORDER BY 1, 2', [e.id])).map((x) => [x.kart, x.tur, x.adet]);
      const [hammadde, urun] = [await lotlar(e.ist[0]!, hm), await lotlar(e.ist[0]!, ym)];
      const r = await kaydet(govde([{ isEmriId: e.ie[0]!, saglam: { eski: 70, yeni: 55 }, hurda: { eski: 0, yeni: 15 } }], { hurdaNedeniId: neden }));
      assert.equal(r.durum, 200, r.ham);
      assert.deepEqual(await net(), [[a, 'hurda', 5], [a, 'saglam', 55], [b, 'hurda', 10], [b, 'saglam', 0]]);
      assert.deepEqual(await lotlar(e.ist[0]!, hm), hammadde, 'hammadde lotları kıpırdamaz');
      const g = await kaydet(govde([{ isEmriId: e.ie[0]!, saglam: { eski: 55, yeni: 70 }, hurda: { eski: 15, yeni: 0 } }]));
      assert.equal(g.durum, 200, g.ham);
      assert.deepEqual(await net(), [[a, 'hurda', 0], [a, 'saglam', 60], [b, 'hurda', 0], [b, 'saglam', 10]]);
      assert.deepEqual([await lotlar(e.ist[0]!, hm), await lotlar(e.ist[0]!, ym)], [hammadde, urun]);
      assert.equal((await sayilar(e.id))[0]![3], biten === 0 ? 'calisiyor' : 'tamam');
    });
  }

  test('327 a (R3): ilk parçası onaylanmamış operasyonda hurdadan sağlama geçen adet karar bekler, sonraki sayım da; bitmişte ret', async () => {
    elleIlkParcaCozucusu(async () => 'gerekli');
    try {
      const yonetici = await yukle('yonetici');
      const kurulum = async () => {
        const e = await kur({ sayilan: [0] });
        const kart1 = await kartAc(e, 1);
        await o().vt.tx((db) => sayimKanaliyla(db, 'terminal', () => emirSayim(db, yonetici, e.id, { tur: 'hurda', adet: 10, hurdaNedeniId: neden, refakatPartisiId: kart1 }, { isEmriId: e.ie[0]!, ilkParca: 'gerekli' })));
        return { ...e, kart1 };
      };
      const g = (id: number) => govde([{ isEmriId: id, saglam: { eski: 0, yeni: 5 }, hurda: { eski: 10, yeni: 5 } }]);
      const e = await kurulum();
      const k = await kontrol(g(e.ie[0]!));
      assert.equal(k.durum, 200, k.ham);
      assert.ok(k.govde.uyarilar.includes('OP 10: ilk parça onaylanmadığı için 5 sağlam kalite kararı bekler; onaylanınca sağlama eklenir.'), k.ham);
      assert.equal((await kaydet(g(e.ie[0]!))).durum, 200);
      await o().vt.tx((db) => sayimKanaliyla(db, 'terminal', () => emirSayim(db, yonetici, e.id, { tur: 'saglam', adet: 20, refakatPartisiId: e.kart1 }, { isEmriId: e.ie[0]!, ilkParca: 'gerekli' })));
      assert.deepEqual(await o().sahip.sorgu('SELECT tur, adet, refakat_partisi_id AS kart FROM uretim_sayimi WHERE emir_id = $1 AND adet > 0 ORDER BY id', [e.id]),
        [{ tur: 'hurda', adet: 10, kart: e.kart1 }, { tur: 'karar_bekliyor', adet: 5, kart: e.kart1 }, { tur: 'karar_bekliyor', adet: 20, kart: e.kart1 }]);
      assert.deepEqual(await o().sahip.sorgu(
        'SELECT b.kalite_durumu AS kalite, sum(b.miktar)::float8 AS adet FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.istasyon_id = $1 AND b.malzeme_id = $2 AND b.miktar > 0 GROUP BY 1', [e.ist[0], ym]),
      [{ kalite: 'karar_bekliyor', adet: 25 }]);
      const b = await kurulum();
      await o().vt.tx((db) => sayimKanaliyla(db, 'terminal', () => emirBitir(db, yonetici, b.id, undefined, undefined, b.ie[0]!)));
      await reddedilir(g(b.ie[0]!), 409, /^OP 10: İlk parçası onaylanmamış bitmiş operasyona sağlam yazılmaz/);
    } finally { elleIlkParcaCozucusu(async () => 'gerekmez'); }
  });

  test('K21: bitmiş operasyonda yer değiştirme de elle girişin denetiminden geçer, hurda seçilen güne yazılır', async () => {
    const e = await kur({ sayilan: [90], biten: 1 });
    const g = (ek: Record<string, unknown>) => govde([{ isEmriId: e.ie[0]!, saglam: { eski: 90, yeni: 85 }, hurda: { eski: 0, yeni: 5 } }], { hurdaNedeniId: neden, ...ek });
    await kisiEkle('pasif', 'operator');
    const pasifKisi = kisiler.get('pasif')!;
    await o().sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [pasifKisi]);
    const pasifNeden = await no("INSERT INTO hurda_nedeni (kod, ad, sira, aktif) VALUES ('ORN-PASIF', 'ORN pasif', 901, false) RETURNING id");
    await reddedilir(g({ operatorId: pasifKisi }), 400, /^OP 10: /);
    await reddedilir(g({ hurdaNedeniId: pasifNeden }), 400, /^OP 10: /);
    await reddedilir(g({ tarih: '2099-01-01' }), 400, /^OP 10: /);
    await reddedilir(g({ tarih: '2020-01-01' }), 400, /^OP 10: /);
    assert.equal((await kontrol(g({ tarih: '2020-01-01' }))).govde.alan, 'tarih');
    const gun = (await o().sahip.tek<{ g: string }>("SELECT ((now() AT TIME ZONE 'Europe/Istanbul')::date - 1)::text AS g"))!.g;
    // Hammadde bugün girdi: dünkü tarih kontrolde uyarır (4924 D3), onayla yazılır.
    const r = await kaydet({ ...g({ tarih: gun }), onaylanan: (await kontrol(g({ tarih: gun }))).govde.engeller });
    assert.equal(r.durum, 200, r.ham);
    const s = await o().sahip.tek("SELECT adet, (zaman AT TIME ZONE 'Europe/Istanbul')::date::text AS gun FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda'", [e.id]);
    assert.deepEqual(s, { adet: 5, gun });
    const d = await o().sahip.tek("SELECT hurda_adet AS adet, bitis_gun::text AS gun FROM uretim_emirleri_elle_hareket WHERE uretim_emri_id = $1 AND tur = 'uretim'", [e.id]);
    assert.deepEqual(d, { adet: 5, gun });
  });

  test('K20 (H5): sonraki operasyondan düşen adet önceki operasyonun artışını karşılamaz; o artış yeni üretimdir, hammadde düşer', async () => {
    const e = await kur({ sayilan: [80, null] });
    const yonetici = await yukle('yonetici');
    const kart = await kartAc(e, 1);
    await o().vt.tx((db) => sayimKanaliyla(db, 'terminal', async () => {
      await emirBaslat(db, yonetici, e.id, undefined, undefined, e.ie[1]!);
      await emirSayim(db, yonetici, e.id, { tur: 'saglam', adet: 60, refakatPartisiId: kart }, { isEmriId: e.ie[1]!, ilkParca: 'gerekmez' });
    }));
    const hammadde = async () => (await o().sahip.tek<{ m: number }>(
      'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.istasyon_id = $1 AND b.malzeme_id = $2 AND b.statu_id IS NULL', [e.ist[0], hm]))!.m;
    const once = await hammadde();
    const r = await kaydet(govde([sag(e.ie[1]!, 60, 50), sag(e.ie[0]!, 80, 90)]));
    assert.equal(r.durum, 200, r.ham);
    assert.deepEqual((await sayilar(e.id)).map((x) => x[1]), [90, 50]);
    assert.equal(Math.round((once - await hammadde()) * 1000), 1000);
    assert.deepEqual(await o().sahip.sorgu('SELECT is_emri_id AS op, adet, refakat_partisi_id AS lot FROM uretim_sayimi WHERE emir_id = $1 AND kaynak = $2 ORDER BY id', [e.id, 'elle']),
      [{ op: e.ie[1], adet: -10, lot: kart }, { op: e.ie[0], adet: 10, lot: null }]);
  });

  test('K21 (H6): istasyonu kapsamı dışında olan kişi sağlamı hurdaya geçiremez', async () => {
    const e = await kur({ sayilan: [80] });
    const baska = await no("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNKPS', 'ORN başka merkez') RETURNING id");
    await kisiEkle('kapsamli', 'uretim_muduru');
    const g = govde([{ isEmriId: e.ie[0]!, saglam: { eski: 80, yeni: 75 }, hurda: { eski: 0, yeni: 5 } }], { hurdaNedeniId: neden });
    assert.equal((await kontrol(g, 'kapsamli')).durum, 200);
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisiler.get('kapsamli'), baska]);
    await reddedilir(g, 403, /iş merkezinde çalışma yetkiniz yok/, 'kapsamli');
    // Sayımdan sonra başka merkeze taşınan operasyon: sayımın istasyonu kapsamda, yazılacak istasyon değil.
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) SELECT $1, is_merkezi_id FROM istasyon WHERE id = $2', [kisiler.get('kapsamli'), e.ist[0]]);
    assert.equal((await kontrol(g, 'kapsamli')).durum, 200);
    const yeni = await istasyon();
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1', [kisiler.get('kapsamli')]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = $3 WHERE id = $1', [e.ie[0], yeni.id, yeni.makine]);
    await reddedilir(g, 403, /iş merkezinde çalışma yetkiniz yok/, 'kapsamli');
  });

  test('K21 (H7): yer değiştirmenin günü operasyonun başlangıcından önceyse başlangıç öne çekilir ve eskisi kayıtta durur', async () => {
    const e = await kur({ sayilan: [80] });
    const gun = (await o().sahip.tek<{ g: string }>("SELECT ((now() AT TIME ZONE 'Europe/Istanbul')::date - 1)::text AS g"))!.g;
    const baslama = async () => (await o().sahip.tek<{ b: Date; gun: string }>("SELECT baslama AS b, (baslama AT TIME ZONE 'Europe/Istanbul')::date::text AS gun FROM uretim_emirleri_is_emri WHERE id = $1", [e.ie[0]]))!;
    const once = await baslama();
    const g = govde([{ isEmriId: e.ie[0]!, saglam: { eski: 80, yeni: 75 }, hurda: { eski: 0, yeni: 5 } }], { hurdaNedeniId: neden, tarih: gun });
    const r = await kaydet({ ...g, onaylanan: (await kontrol(g)).govde.engeller });
    assert.equal(r.durum, 200, r.ham);
    assert.equal((await baslama()).gun, gun);
    const kayit = await o().sahip.tek<{ c: Date }>("SELECT one_cekilen AS c FROM uretim_emirleri_elle_hareket WHERE uretim_emri_id = $1 AND tur = 'uretim'", [e.id]);
    assert.equal(kayit?.c.getTime(), once.b.getTime());
  });

  test('öneri yalnız yazılabilen hücrededir', async () => {
    const e = await kur({ sayilan: [90, 74], biten: 2 });
    const oneri = async () => { const x = (await oplar(e.id))[1]!; return [x.kilit === null, x.sorun?.tur, x.sorun?.oneri]; };
    assert.deepEqual(await oneri(), [true, 'eksik-bitmis', 90]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL, makine_id = NULL WHERE id = $1', [e.ie[1]]);
    assert.deepEqual(await oneri(), [false, 'eksik-bitmis', null]);
  });

  test('K19c: kilitli hücre ve kapalı emir uçta da reddedilir', async () => {
    const e = await kur({ sayilan: [50, null, null] });
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = (SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK'), kontrol_disi = true, istasyon_id = NULL, makine_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = $1", [e.ie[2]]);
    const kilitler = (await oplar(e.id)).map((x) => x.kilit);
    assert.deepEqual([kilitler[0], kilitler[1], kilitler[2]?.includes('kalite kararıyla')], [null, null, true]);
    await reddedilir(govde([sag(e.ie[2]!, null, 5)]), 409, /^OP 30: Kontrol operasyonu/);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [e.id]);
    await reddedilir(govde([sag(e.ie[0]!, 50, 60)]), 409, /^Kapalı emrin/);
    await reddedilir(govde([sag(2147483000, 0, 5)]), 404, /./);
  });

  describe('4924 D3: üretim hammadde girişinden önceyse uyarır', () => {
    const GUN = 24 * 60 * 60 * 1000;
    const once = (gun: number, saat = '10:00'): string => `${tesisGunu(Date.now() - gun * GUN)}T${saat}:00+03:00`; // saat-serbest: giriş sunucunun saatine göre denetlenir
    const gunOnce = (gun: number): string => tesisGunu(Date.now() - gun * GUN); // saat-serbest: giriş sunucunun saatine göre denetlenir

    // İstasyondaki en yeni hammadde partisinin mal kabulü; anı ve türü testin olur (defter yalnız eklenir, saati sunucu yazar).
    const kabulYaz = (e: { ist: number[] }, zaman: string, tur = 'diger') => o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_mal_kabul DISABLE TRIGGER stok_mal_kabul_degismez');
      const x = await db.tek<{ lot: string }>(
        `WITH p AS (SELECT max(b.parti_id) AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.istasyon_id = $1 AND b.malzeme_id = $2),
              m AS (UPDATE stok_mal_kabul SET zaman = $3, tur = $4 WHERE id IN (SELECT s.mal_kabul_id FROM stok_mal_kabul_satiri s JOIN p ON p.id = s.parti_id))
         SELECT lot_no AS lot FROM stok_parti WHERE id = (SELECT id FROM p)`, [e.ist[0], hm, zaman, tur]);
      await db.sorgu('ALTER TABLE stok_mal_kabul ENABLE TRIGGER stok_mal_kabul_degismez');
      return x!.lot;
    });
    const giris = (isEmriId: number, g: Record<string, unknown>) => ({
      isEmriId, baslangic: null, bitis: null, saglam: 5, hurda: 0, hurdaNedeniId: null, operatorId: kisiler.get('yonetici'), makineId: null, not: null, engelOnayi: false, ...g,
    });
    type Engelli = { ayrinti?: { elleEngelleri?: { kod: string; metin: string }[] } };
    const elle = (e: { id: number }, g: unknown) => istek<Engelli>('yonetici', 'POST', `/adimli-emirler/${e.id}/elle-hareket`, g);
    const sorulan = async (e: { id: number; ie: number[] }, g: Record<string, unknown>, adim = 0): Promise<string | null> => {
      const r = await elle(e, giris(e.ie[adim]!, g));
      if (r.durum === 200) return null;
      assert.equal(r.durum, 409, r.ham);
      return r.govde.ayrinti?.elleEngelleri?.find((x) => x.kod === 'hammadde-once')?.metin ?? null;
    };
    const defter = (id: number) => o().sahip.sorgu<{ kural: string; kip: string; eylem: string; ayrinti: string; kisi: number }>(
      "SELECT kural, kip, eylem, ayrinti, kisi_id AS kisi FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 AND kural = 'hammadde-once' ORDER BY id", [id]);
    const kipYaz = (deger: 'durdur' | 'uyar') => o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.elle-engel-hammadde-once', $1, $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(deger), kisiler.get('yonetici')]);
    const akis = async (id: number) => (await istek<EmirAkisiCevabi>('yonetici', 'GET', `/akis/emirler/${id}`)).govde;
    const okunan = (z: string): string => `${z.slice(8, 10)}.${z.slice(5, 7)}.${z.slice(0, 4)} ${z.slice(11, 16)}`;

    test('A1, A2, A9: onaysız istek yazmaz; onaylanınca yazılır, iz kalır ve Akış Süresi süre yerine ters der', async () => {
      const e = await kur({ sayilan: [null] });
      const lot = await kabulYaz(e, once(1, '09:15'));
      const g = giris(e.ie[0]!, { baslangic: once(2), bitis: once(2, '11:00') });
      const izsiz = await izler();
      const r = await elle(e, g);
      assert.equal(r.durum, 409, r.ham);
      assert.deepEqual(r.govde.ayrinti?.elleEngelleri, [{ kod: 'hammadde-once',
        metin: `Hammadde girişi ${okunan(once(1, '09:15'))} (parti ${lot}), üretim ${okunan(once(2))}: üretim hammaddeden önce görünüyor.` }]);
      assert.deepEqual([await izler(), await defter(e.id)], [izsiz, []], 'sayım, stok hareketi ve iz yok');
      const y = await elle(e, { ...g, engelOnayi: true });
      assert.equal(y.durum, 200, y.ham);
      const [iz, ...baska] = await defter(e.id);
      assert.deepEqual([iz!.kural, iz!.kip, iz!.eylem, iz!.kisi, baska.length], ['hammadde-once', 'elle', 'sayim', kisiler.get('yonetici'), 0]);
      assert.match(iz!.ayrinti, /Üreten: ORN yonetici\.$/);
      const a = await akis(e.id);
      assert.deepEqual([a.olculer.uctanUca, a.olculer.hammaddeBekleme], [{ dk: null, acik: false, ters: true }, { dk: null, acik: false, ters: true }]);
      assert.deepEqual(a.hammadde.map((h) => [h.beklemeDk, h.ters]), [[null, true]]);
    });

    test('A4, A9b: saatli alanda an, yalnız günde gün karşılaştırılır; eşit an, aynı gün ve zamansız giriş sorulmaz', async () => {
      const e = await kur({ sayilan: [null] });
      await kabulYaz(e, once(2, '10:00'));
      assert.ok(await sorulan(e, { baslangic: once(2, '09:59'), bitis: once(1) }), 'başlangıç önce, bitiş sonra');
      assert.ok(await sorulan(e, { bitis: once(2, '09:59') }), 'yalnız bitiş saati');
      assert.match((await sorulan(e, { baslangic: gunOnce(3), bitis: gunOnce(1) }))!, new RegExp(`üretim ${okunan(once(3)).slice(0, 10)}: `), 'gün, saatsiz yazılır');
      assert.equal(await sorulan(e, { baslangic: gunOnce(2) }), null, 'aynı gün');
      const a = await akis(e.id);
      assert.deepEqual([a.olculer.hammaddeBekleme, a.olculer.uctanUca.ters, a.hammadde[0]!.ters], [{ dk: null, acik: false }, undefined, undefined], 'aynı gün: bekleme bilinmez, ters değil');
      assert.ok(a.olculer.uctanUca.dk! > 0);
      const esit = await kur({ sayilan: [null] });
      await kabulYaz(esit, once(2, '10:00'));
      assert.equal(await sorulan(esit, { baslangic: once(2, '10:00'), bitis: once(2, '11:00') }), null, 'eşit an');
      const simdi = await kur({ sayilan: [null] });
      assert.equal(await sorulan(simdi, {}), null, 'zaman verilmedi');
    });

    test('A3: en erken mal kabul esas; bu girişin tükettiği parti sonra girmişse o sorulur, tüketilmeyen sonraki parti sorulmaz', async () => {
      const e = await kur({ sayilan: [null, null] });
      await kabulYaz(e, once(5));
      const yer = await no('SELECT id FROM stok_konum WHERE istasyon_id = $1', [e.ist[0]]);
      const cikis = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: yer, miktar: '19', cikisNedeni: 'fire' });
      assert.equal(cikis.durum, 200, cikis.ham);
      await hammaddeVer(e.ist[0]!, '20');
      const yeni = await kabulYaz(e, once(1));
      assert.equal(await sorulan(e, { bitis: once(3) }), null, 'tüketilen eski parti');
      // Eski partide kalandan fazlası: giriş yeni partiye de dokunur.
      assert.match((await sorulan(e, { bitis: once(3), saglam: 95, engelOnayi: false }))!, new RegExp(`parti ${yeni}\\)`));
      const fazla = await elle(e, giris(e.ie[0]!, { bitis: once(3), saglam: 95, engelOnayi: true }));
      assert.equal(fazla.durum, 200, fazla.ham);
      // Yeni partiyi önceki giriş tüketti; hammaddeye dokunmayan sonraki adım onu yeniden sormaz.
      const sonraki = await elle(e, giris(e.ie[1]!, { bitis: once(2), engelOnayi: true }));
      assert.equal(sonraki.durum, 200, sonraki.ham);
      assert.equal((await defter(e.id)).length, 1);
    });

    test('A3 üretim lotu: lottan sarf, lotun dolduğu mal kabul partisinin sarfıdır; sonradan gelen parti sorulur, Akış Süresi de onu gösterir', async () => {
      const akisYaz = (acik: boolean) => o().sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', $1::jsonb, $2)
         ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(acik), kisiler.get('yonetici')]);
      const e = await kur({ sayilan: [null] });
      const yer = await no('SELECT id FROM stok_konum WHERE istasyon_id = $1', [e.ist[0]]);
      const cikis = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, konumId: yer, miktar: '20', cikisNedeni: 'fire' });
      assert.equal(cikis.durum, 200, cikis.ham);
      await akisYaz(true);
      try {
        // Emre veriş lotu doğurur: istasyondaki parti lotun kendi partisidir, mal kabulü dolduğu partidedir.
        const lotVer = async (zaman: string) => {
          await hammaddeVer(e.ist[0]!, '5', e.id);
          await o().sahip.tx(async (db) => {
            await db.sorgu('ALTER TABLE stok_mal_kabul DISABLE TRIGGER stok_mal_kabul_degismez');
            await db.sorgu('UPDATE stok_mal_kabul SET zaman = $1 WHERE id = (SELECT max(id) FROM stok_mal_kabul)', [zaman]);
            await db.sorgu('ALTER TABLE stok_mal_kabul ENABLE TRIGGER stok_mal_kabul_degismez');
          });
          return (await o().sahip.tek<{ id: number; lot: string; lotPartisi: number }>(
            `SELECT p.id::int AS id, p.lot_no AS lot, h.hedef_parti_id::int AS "lotPartisi" FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id
              WHERE h.uretim_emri_id = $1 AND h.hedef_parti_id IS NOT NULL ORDER BY h.id DESC LIMIT 1`, [e.id]))!;
        };
        const eski = await lotVer(once(5));
        const ilk = await elle(e, giris(e.ie[0]!, { bitis: once(3), saglam: 50, engelOnayi: true }));
        assert.equal(ilk.durum, 200, ilk.ham);
        assert.deepEqual(await defter(e.id), [], 'eski partiden dolan lot tüketildi');
        const yeni = await lotVer(once(1));
        const g = { bitis: once(2), saglam: 30 };
        assert.match((await sorulan(e, g))!, new RegExp(`parti ${yeni.lot}\\)`));
        const r = await elle(e, giris(e.ie[0]!, { ...g, engelOnayi: true }));
        assert.equal(r.durum, 200, r.ham);
        assert.equal((await defter(e.id)).length, 1);
        // Stok hareketinin anı kaydın anıdır: sonradan gelen partinin ilk kullanımı girişin günü değil, yazıldığı andır (lotsuz akışta da).
        assert.deepEqual((await akis(e.id)).hammadde.map((h) => [h.lotNo, h.kullanim !== null]), [[eski.lot, true], [yeni.lot, true]], 'lotun partisi ayrı satır değildir; sarfı kaynağınındır');

        const lot = await no('SELECT id FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [e.id]);
        const b = await istek('yonetici', 'POST', `/stok/uretim-lotlari/${lot}/bol`, { miktar: '1', malzemeId: hm });
        assert.equal(b.durum, 200, b.ham);
        const bolunen = await no('SELECT max(hedef_parti_id)::int AS id FROM stok_hareketi WHERE parti_id = $1', [yeni.lotPartisi]);
        assert.deepEqual([...await o().vt.tx((db) => partiKaynaklari(db, [bolunen, yeni.lotPartisi, yeni.id]))], [[yeni.lotPartisi, [yeni.id]], [bolunen, [yeni.id]]], 'bölünen lot da aynı kaynağa iner');
        // Geri alma satırı yalnız okunur: fişsiz hareket yazılamaz, işlem geri döner.
        let geriAlinca: [number, number[]][] | null = null;
        await assert.rejects(o().sahip.tx(async (db) => {
          await db.sorgu(
            `INSERT INTO stok_hareketi (tur, malzeme_id, parti_secimi, parti_id, hedef_parti_id, kaynak_konum_id, hedef_konum_id, miktar, geri_alinan_id, kisi_id)
             SELECT 'geri_alma', malzeme_id, parti_secimi, hedef_parti_id, parti_id, hedef_konum_id, kaynak_konum_id, miktar, id, kisi_id FROM stok_hareketi WHERE hedef_parti_id = $1`, [bolunen]);
          geriAlinca = [...await partiKaynaklari(db, [bolunen])];
          throw new Error('geri dön');
        }), /geri dön/);
        assert.deepEqual(geriAlinca, [], 'geri alınan devir soy değildir');
      } finally { await akisYaz(false); }
    });

    test('A5: açılış stoğunun giriş anı bilinmez; soru yok, Akış Süresi "Veri yok"', async () => {
      const e = await kur({ sayilan: [null] });
      await kabulYaz(e, once(0, '00:01'), 'baslangic');
      assert.equal(await sorulan(e, { bitis: once(2) }), null);
      const a = await akis(e.id);
      assert.deepEqual([a.damgalar.malKabul, a.olculer.uctanUca, a.olculer.hammaddeBekleme, a.hammadde[0]!.malKabul], [null, { dk: null, acik: false }, { dk: null, acik: false }, null]);
    });

    test('A7: Durdur\'da giriş ve tablo yazılmaz', async () => {
      const e = await kur({ sayilan: [50] });
      await kipYaz('durdur');
      try {
        const r = await elle(e, giris(e.ie[0]!, { bitis: once(1), engelOnayi: true }));
        assert.deepEqual([r.durum, r.govde.ayrinti], [409, undefined], r.ham);
        assert.match(r.govde.mesaj!, /üretim hammaddeden önce görünüyor/);
        const tablo = (hurda: number) => govde([{ isEmriId: e.ie[0]!, saglam: { eski: 50, yeni: hurda === 0 ? 55 : 45 }, ...(hurda === 0 ? {} : { hurda: { eski: 0, yeni: hurda } }) }],
          { hurdaNedeniId: neden, tarih: gunOnce(1) });
        await reddedilir(tablo(0), 409, /üretim hammaddeden önce görünüyor/);
        await reddedilir(tablo(5), 409, /üretim hammaddeden önce görünüyor/);
      } finally { await kipYaz('uyar'); }
    });

    test('A6: tabloda artış da, toplam artmadan yer değiştirme de kontrolde uyarır; onaylı kayıt yazar ve iz bırakır', async () => {
      const e = await kur({ sayilan: [50, 40] });
      for (const [eski, yeni, hurda] of [[50, 55, 0], [55, 50, 5]] as const) {
        const g = govde([{ isEmriId: e.ie[0]!, saglam: { eski, yeni }, ...(hurda === 0 ? {} : { hurda: { eski: 0, yeni: hurda } }) }], { hurdaNedeniId: neden, tarih: gunOnce(1) });
        const izsiz = await izler();
        const k = await kontrol(g);
        assert.equal(k.durum, 200, k.ham);
        assert.match(k.govde.engeller.map((x) => x.metin).join('|'), /^OP 10: Hammadde girişi .* üretim hammaddeden önce görünüyor\.$/);
        assert.deepEqual([(await kaydet(g)).durum, await izler()], [409, izsiz]);
        const n = (await defter(e.id)).length;
        const y = await kaydet({ ...g, onaylanan: k.govde.engeller });
        assert.equal(y.durum, 200, y.ham);
        assert.equal((await defter(e.id)).length, n + 1);
      }
    });

    test('A6: Kaydı düzelt yeni saatle aynı soruyu sorar', async () => {
      const e = await kur({ sayilan: [null] });
      await kabulYaz(e, once(2));
      assert.equal(await sorulan(e, { bitis: once(1) }), null);
      const sayimId = await no('SELECT id FROM uretim_sayimi WHERE emir_id = $1', [e.id]);
      const g = (bitis: string, engelOnayi = false) => ({ sayimId, neden: 'ORN yanlış saat', yeni: { uretimEmriId: e.id, ...giris(e.ie[0]!, { bitis, engelOnayi }) } });
      const yaz = (x: unknown) => istek<Engelli>('yonetici', 'POST', `/adimli-emirler/${e.id}/elle-yeniden-yaz`, x);
      const r = await yaz(g(once(3)));
      assert.deepEqual([r.durum, r.govde.ayrinti?.elleEngelleri?.map((x) => x.kod)], [409, ['hammadde-once']], r.ham);
      assert.equal((await yaz(g(once(3), true))).durum, 200);
      assert.equal((await defter(e.id)).length, 1);
    });
  });
});
