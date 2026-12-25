import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { UretimGirisiCevabi, UretimGirisiKaydetCevabi, UretimGirisiKontrolCevabi, UretimGirisiOperasyonu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { elleIlkParcaCozucusu, emirBaslat, emirBitir, emirSayim, sayimKanaliyla, testAcilisKontrolModeli, uretimEmriAc, type IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4770 D3: tabloda yazılan fason giden ve dönen. Emirler gerçek komutlarla açılır, sayılır ve biter; stok gerçek hareketlerdir. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
type Hata = { hata?: string; mesaj?: string; alan?: string; ayrinti?: unknown };
type Toplam = { eski: number | null; yeni: number };
type Op = { isEmriId: number; giden?: Toplam; siparisSatirId?: number; hedefKonumId?: number; saglam?: Toplam; hurda?: Toplam };

describe('4770 D3 stok: fason giden ve dönen toplamı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let [projeId, sira, tip, ym, hm, rev, kabul, hizmet] = [0, 0, 0, 0, 0, 0, 0, 0];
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

  async function hammaddeVer(istasyonId: number, miktar: string): Promise<void> {
    const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar }] });
    assert.equal(mk.durum, 200, mk.ham);
    const t = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar, statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: kabul }, hedef: { istasyonId },
    });
    assert.equal(t.durum, 200, t.ham);
    const al = await istek('yonetici', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: miktar });
    assert.equal(al.durum, 200, al.ham);
  }

  const firmaAc = async (noktali = false): Promise<number> => {
    sira += 1;
    const id = await no("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`ORN Fasoncu ${sira}`, kisiler.get('yonetici')]);
    if (noktali) await o().sahip.sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2)", [`ORN nokta ${sira}`, id]);
    return id;
  };
  // dalli: ilk iki operasyon ayrı dal başıdır, üçüncüsü ikisini birleştirir.
  // Şablon: m iç operasyon, h dönüşü yalnız adet ve hasar denetimiyle giren fason, f dönüşü karantinaya giren fason. sayilan: iç operasyonlarda
  // sayılan sağlam; `biten` kadar ilk operasyon bitirilir.
  interface Kurulum { adet?: number; sablon: ('m' | 'h' | 'f')[]; sayilan?: (number | null)[]; biten?: number; firma?: number; muayene?: boolean; model?: 'eski' | 'karantina'; dalli?: boolean }
  async function kur({ adet = 100, sablon, sayilan = [], biten = 0, firma, muayene = false, model = 'karantina', dalli = false }: Kurulum): Promise<{ id: number; ie: number[]; ist: (number | null)[] }> {
    const yerler: ({ id: number; makine: number } | null)[] = [];
    for (const t of sablon) yerler.push(t === 'm' ? await istasyon() : null);
    const isEmirleri: IsEmriGirdisi[] = [];
    for (const [i, y] of yerler.entries()) {
      isEmirleri.push({
        sira: i + 1, opNo: (i + 1) * 10, ad: `ORN adım ${i + 1}`, operasyonTipiId: tip, kaynak: y === null ? { tur: 'fason', id: firma ?? await firmaAc() } : { tur: 'makine', id: y.makine },
        ayarSuresiDk: y === null ? null : '10', birimSureDk: y === null ? null : '1', terminGun: y === null ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null,
        kontrolListesi: [], bilesenler: (i === 0 || (dalli && i === 1)) && y !== null ? [{ malzemeNo: hm, miktar: '0.1' }] : [], ...(sablon[i] === 'h' ? { donusKontrolu: 'adet_hasar' as const } : {}),
        ...(dalli ? { ...(i < 2 ? { dal: i === 0 ? 'A' : 'B' } : {}), onculler: i < 2 ? [] : [10, 20].map((opNo) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null })) } : {}),
        ...(muayene && y === null ? { kontrolTuru: 'kaynakta' as const, muayeneSuresiSaat: 1 } : {}),
      });
    }
    const [planci, yonetici] = [await yukle('planlama'), await yukle('yonetici')];
    testAcilisKontrolModeli(model);
    const r = await o().vt.tx((db) => uretimEmriAc(db, planci, { projeId, malzemeNo: ym, adet, teslim: null, kaynakRotaRevizyonId: rev, stoktanRezerve: false, isEmirleri }));
    const [id, ie] = [r.uretimEmriId, [...r.isEmriIdleri]];
    if (yerler[0] != null) await hammaddeVer(yerler[0].id, String(adet / 5));
    if (dalli && yerler[1] != null) await hammaddeVer(yerler[1].id, String(adet / 5));
    for (const [i, n] of sayilan.entries()) {
      if (n === null) continue;
      await o().vt.tx((db) => sayimKanaliyla(db, 'terminal', async () => {
        await emirBaslat(db, yonetici, id, undefined, undefined, ie[i]);
        if (n > 0) await emirSayim(db, yonetici, id, { tur: 'saglam', adet: n }, { isEmriId: ie[i]!, ilkParca: 'gerekmez' });
        if (i < biten) await emirBitir(db, yonetici, id, undefined, undefined, ie[i]);
      }));
    }
    return { id, ie, ist: yerler.map((y) => y?.id ?? null) };
  }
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
  const sayilar = async (id: number) => (await oplar(id)).map((x) => [x.gelen, x.giden, x.saglam, x.hurda, x.durum]);
  const govde = (operasyonlar: Op[], ek: Record<string, unknown> = {}) => ({ operasyonlar, operatorId: null, tarih: null, neden: null, hurdaNedeniId: null, ...ek });
  const kontrol = (g: unknown, kim = 'yonetici') => istek<UretimGirisiKontrolCevabi>(kim, 'POST', '/stok/uretim-girisi-tablosu/kontrol', g);
  const kaydet = (g: Record<string, unknown>, kim = 'yonetici', kimlik?: string) => istek<UretimGirisiKaydetCevabi>(kim, 'POST', '/stok/uretim-girisi-tablosu/kaydet', { onaylanan: [], ...g }, kimlik);
  // Yazan her yolun iz bıraktığı tablolar: hiçbiri değişmediyse hiçbir şey yazılmamıştır.
  const izler = async () => (await o().sahip.tek<Record<string, string>>(
    `SELECT (SELECT count(*) FROM uretim_sayimi) AS sayim, (SELECT count(*) FROM stok_hareketi) AS hareket, (SELECT count(*) FROM uretim_emirleri_elle_hareket) AS elle,
            (SELECT count(*) FROM bildirim_kaydi) AS bildirim, (SELECT count(*) FROM uretim_kaydi) AS kayit, (SELECT sum(surum) FROM uretim_emri) AS surum,
            (SELECT sum(surum) FROM uretim_emirleri_is_emri) AS adim, (SELECT COALESCE(sum(miktar), 0) FROM stok_bakiye) AS bakiye,
            (SELECT COALESCE(sum(miktar), 0) FROM stok_rezerve) AS ayrilan, (SELECT count(*) FROM stok_fis) AS fis, (SELECT count(*) FROM uretim_emirleri_fason_hareketi) AS fason,
            (SELECT count(*) FROM stok_mal_kabul) AS belge, (SELECT count(*) FROM satin_alma_teslim) AS teslim, (SELECT count(*) FROM sevkiyat_bekleyen) AS kalem`))!;
  before(async () => {
    ortam = await testVeritabaniKur('stok_ug_fason');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    elleIlkParcaCozucusu(async () => 'gerekmez');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await kisiEkle('yonetici', null);
    await kisiEkle('planlama', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    projeId = await no("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.UGF', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await no("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNUGF', 'ORN tip', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-UG-', 0) ON CONFLICT (onek) DO NOTHING");
    [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    rev = await no(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'yarimamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`,
      [ym, kisiler.get('yonetici')]);
    await malKabulAlaniCiz(ortam.vt);
    await statuler();
    hizmet = await no(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ('orn-ugf-hizmet', 'hizmet', 'ORN-UG-', 9001, 'aktif', '{"id":"orn-ugf-hizmet","com":{"ad":"ORN kaplama hizmeti"}}', $1, $1, 'alinan') RETURNING no AS id`, [kisiler.get('yonetici')]);
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN', 'karantina' FROM stok_depo WHERE kod = 'ANA'");
    kabul = await no("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); elleIlkParcaCozucusu(null); await ortam?.kaldir(); });


  const t = (eski: number | null, yeni: number): Toplam => ({ eski, yeni });
  const gunOnce = async (n: number): Promise<string> => (await o().sahip.tek<{ g: string }>("SELECT ((now() AT TIME ZONE 'Europe/Istanbul')::date - $1::int)::text AS g", [n]))!.g;
  const fasonlar = (isEmriId: number) => o().sahip.sorgu<{ yon: string; adet: number; hurda: number | null; ters: boolean; gun: string }>(
    `SELECT yon, adet, hurda_adet AS hurda, ters_hareket_id IS NOT NULL AS ters, (zaman AT TIME ZONE 'Europe/Istanbul')::date::text AS gun FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 ORDER BY id`, [isEmriId]);

  const fasonNet = async (isEmriId: number) => (await fasonlar(isEmriId)).map((h) => [h.yon, h.adet, h.hurda, h.gun]);
  // Kontrolün söylediği engelleri onaylayıp kaydeder; kontrol iz bırakmaz.
  async function yaz(g: ReturnType<typeof govde>, kim = 'yonetici'): Promise<UretimGirisiKontrolCevabi> {
    const once = await izler();
    const k = await kontrol(g, kim);
    assert.equal(k.durum, 200, k.ham);
    assert.deepEqual(await izler(), once, 'kontrol iz bırakmaz');
    const y = await kaydet({ ...g, onaylanan: k.govde.engeller }, kim);
    assert.equal(y.durum, 200, y.ham);
    return k.govde;
  }
  async function reddedilir(g: ReturnType<typeof govde>, durum: number, ileti: RegExp, kim = 'yonetici'): Promise<Hata> {
    const once = await izler();
    for (const c of [await kontrol(g, kim), await kaydet(g, kim)]) {
      assert.equal(c.durum, durum, c.ham);
      assert.match((c.govde as unknown as Hata).mesaj ?? '', ileti);
    }
    assert.deepEqual(await izler(), once, 'ret iz bırakmaz');
    return (await kontrol(g, kim)).govde as unknown as Hata;
  }
  // kartNo: satırın kartı; verilmezse hizmet kartı.
  const siparisAc = async (isEmriId: number, miktar: number, birim = 'adet', kartNo = hizmet): Promise<{ id: number; no: string }> => {
    sira += 1;
    const [talep, teklif, kalem, no_] = [randomUUID(), randomUUID(), randomUUID(), `ORN-SP-${sira}`];
    const sh = o().sahip;
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $3, 'ORN talep', $2, $2, 'siparis_verildi')", [talep, kisiler.get('yonetici'), 9000 + sira]);
    await sh.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, teklif_tarihi, para_birimi) VALUES ($1, $2, 'ORN Tedarikçi', '2026-12-01', 'TRY')", [talep, teklif]);
    await sh.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2026-12-01')", [talep, teklif]);
    await sh.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_tarihi) VALUES ($1, $2, $3, current_date)', [talep, teklif, no_]);
    const katalog = (await sh.tek<{ id: string }>('SELECT id FROM satin_alma_katalog WHERE malzeme_no = $1', [kartNo]))?.id
      ?? (await sh.tek<{ id: string }>('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2) RETURNING id', [randomUUID(), kartNo]))!.id;
    await sh.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id, miktar, is_emri_id) VALUES ($1, $2, 1, 'ORN kalem', $5, $4, $3)", [talep, kalem, isEmriId, miktar, katalog]);
    return { id: await no('INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim, is_emri_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [talep, teklif, kalem, miktar, birim, isEmriId]), no: no_ };
  };
  const teslimler = async (satirId: number) => (await o().sahip.sorgu<{ m: number }>('SELECT miktar::float8 AS m FROM satin_alma_teslim WHERE siparis_satiri_id = $1 ORDER BY 1', [satirId])).map((x) => x.m);
  const yonetici = { get operatorId() { return kisiler.get('yonetici'); } };
  const karar = (isEmriId: number, g: { serbest?: number; red?: number }) => istek('yonetici', 'POST', `/kalite-merkezi/giris/fason/${isEmriId}/karar`, g);
  const malKabul = (isEmriId: number, adet: number) => istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: ym, miktar: String(adet), parti: null, ambalaj: null, fasonIsi: { isEmriId } }] });

  test('T4, T12: giden ve dönen aynı kayıtta yazılır, fason kapanır, sonraki operasyon da yazılır; dönüş düşerse gidiş de yazılmaz', async () => {
    const e = await kur({ sablon: ['m', 'h', 'm'], sayilan: [100], biten: 1 });
    await reddedilir(govde([{ isEmriId: e.ie[1]!, giden: t(null, 50), saglam: t(null, 60) }]), 409, /^OP 20: Firmada 50 adet var; fazlasını Mal kabul'den girin\.$/);
    await reddedilir(govde([{ isEmriId: e.ie[1]!, giden: t(null, 50), saglam: t(null, 48), hurda: t(null, 3) }]), 409, /^OP 20: Firmada 50 adet var/);
    const k = await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 100), saglam: t(null, 98), hurda: t(null, 2) }, { isEmriId: e.ie[2]!, saglam: t(null, 98) }], yonetici));
    assert.ok(k.uyarilar.includes('OP 20: Fason dönüşü sonradan azaltılamaz.'), k.uyarilar.join(' | '));
    assert.deepEqual(await sayilar(e.id), [[100, null, 100, 0, 'tamam'], [100, 100, 98, 2, 'tamam'], [98, null, 98, 0, 'tamam']]);
    assert.deepEqual((await fasonNet(e.ie[1]!)).map((h) => h.slice(0, 3)), [['gidis', 100, null], ['donus', 98, 2]]);
  });

  test('T12: hizmet siparişi: tek satır kendiliğinden bağlanır, birden çoksa seçilir, başka işin satırı reddedilir', async () => {
    const firma = await firmaAc();
    const e = await kur({ sablon: ['m', 'h'], sayilan: [60], firma });
    const baska = await kur({ sablon: ['m', 'h'], sayilan: [10], firma });
    const f = e.ie[1]!;
    const bir = await siparisAc(f, 100);
    await siparisAc(f, 100, 'adet', hm);
    const k = await yaz(govde([{ isEmriId: f, giden: t(null, 40), saglam: t(null, 10) }]));
    assert.ok(k.uyarilar.includes(`OP 20: Dönüş ${bir.no} (kalan 100 adet) siparişine yazılır.`), k.uyarilar.join(' | '));
    assert.deepEqual(await teslimler(bir.id), [10]);
    const [iki, yabanci] = [await siparisAc(f, 30), await siparisAc(baska.ie[1]!, 30)];
    const g = { isEmriId: f, saglam: t(10, 15) };
    const ret = await reddedilir(govde([g]), 400, /^OP 20: Dönüşün hizmet siparişi satırını seçin\.$/);
    assert.deepEqual([ret.alan, ret.ayrinti], ['siparisSatirId', { secim: { tur: 'siparis', isEmriId: f, secenekler: [{ id: bir.id, ad: `${bir.no} (kalan 90 adet)` }, { id: iki.id, ad: `${iki.no} (kalan 30 adet)` }] } }]);
    await reddedilir(govde([{ ...g, siparisSatirId: yabanci.id }]), 400, /hizmet siparişi satırını seçin/);
    await yaz(govde([{ ...g, siparisSatirId: iki.id }]));
    assert.deepEqual([await teslimler(bir.id), await teslimler(iki.id), await teslimler(yabanci.id)], [[10], [5], []]);
  });

  test('T12g: siparişte kalanı aşan dönüş reddedilir; birimi çevrilemeyen satıra bağlanmaz, önceden söylenir', async () => {
    const e = await kur({ sablon: ['m', 'h'], sayilan: [60] });
    const kg = await kur({ sablon: ['m', 'h'], sayilan: [60] });
    const [az, kilo] = [await siparisAc(e.ie[1]!, 5), await siparisAc(kg.ie[1]!, 5, 'kg')];
    await reddedilir(govde([{ isEmriId: e.ie[1]!, giden: t(null, 20), saglam: t(null, 8) }]), 409, new RegExp(`${az.no}.*Mal kabul'den`));
    assert.deepEqual(await teslimler(az.id), []);
    const k = await yaz(govde([{ isEmriId: kg.ie[1]!, giden: t(null, 20), saglam: t(null, 8) }]));
    assert.ok(k.uyarilar.some((u) => u.includes('Sipariş bağı bekliyor')), k.uyarilar.join(' | '));
    assert.ok(!k.uyarilar.some((u) => u.includes('siparişine yazılır')), k.uyarilar.join(' | '));
    assert.deepEqual([await teslimler(kilo.id), (await oplar(kg.id))[1]!.saglam], [[], 8]);
  });

  test('4825: firmadayken red olan parça dönüşte sipariş bağını gizlemez; ikisi de söylenir', async () => {
    const e = await kur({ sablon: ['m', 'f'], sayilan: [20] });
    const f = e.ie[1]!;
    const sp = await siparisAc(f, 100);
    await yaz(govde([{ isEmriId: f, giden: t(null, 20) }]));
    const b = (await o().sahip.tek<{ konumId: number; partiId: number | null; statuId: number | null }>(
      `SELECT b.konum_id AS "konumId", b.parti_id AS "partiId", b.statu_id AS "statuId" FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
         JOIN uretim_emirleri_is_emri i ON i.fason_firma_id = k.firma_id WHERE i.id = $1 AND b.miktar > 0`, [f]))!;
    await o().vt.tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: hm, ...b, kaynak: 'serbest', hedef: 'red', miktar: 200n, uretimEmriId: e.id, aciklama: 'ORN kalite' }));
    const k = await yaz(govde([{ isEmriId: f, saglam: t(0, 20) }]));
    assert.ok(k.uyarilar.includes(`OP 20: Dönüş ${sp.no} (kalan 100 adet) siparişine yazılır.`), k.uyarilar.join(' | '));
    assert.ok(k.uyarilar.some((u) => /2 .*red/.test(u)), k.uyarilar.join(' | '));
    assert.deepEqual(await teslimler(sp.id), [20]);
  });

  test('5057: dalları birleştiren fasona depo çıkışıyla ve onaylı aşımla gidilir; bir dalın parçası yerinde yoksa hiçbir iz kalmaz', async () => {
    const kurulum = async () => {
      const e = await kur({ adet: 10, sablon: ['m', 'm', 'f'], sayilan: [10, 10], biten: 2, dalli: true, firma: await firmaAc(true) });
      const b = await istek<{ kalemIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`fason:${String(e.ie[2]!)}`], tasima: 'firma' });
      assert.equal(b.durum, 200, b.ham);
      return { e, f: e.ie[2]!, cikis: `/stok/depo-sevk/${String(b.govde.kalemIdleri[0])}/cikis`, gidis: `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.ie[2]!)}/fason-gidis` };
    };
    const a = await kurulum();
    const c = await istek('yonetici', 'POST', a.cikis);
    assert.deepEqual([c.durum, (await fasonlar(a.f)).length], [200, 1], c.ham);
    const z = await kurulum();
    assert.equal((await istek('yonetici', 'POST', z.gidis, { adet: 12, engelOnayi: true })).durum, 200);
    const x = await kurulum();
    await o().sahip.sorgu('DELETE FROM stok_bakiye b USING stok_konum k WHERE k.id = b.konum_id AND k.istasyon_id = $1', [x.e.ist[1]]);
    const once = await izler();
    for (const [yol, g] of [[x.gidis, { adet: 10 }], [x.cikis, undefined]] as const) {
      const r = await istek('yonetici', 'POST', yol, g);
      assert.equal(r.durum, 409, r.ham);
      assert.match(r.govde.mesaj ?? '', /OP 20: stokta 0 adetlik parça var\. Gidiş yazılmadı; eksik parçanın/);
    }
    assert.deepEqual([await izler(), await fasonlar(x.f)], [once, []]);
  });

  test('5057: tek öncüllü fasonda parça yoksa gidiş yine yazılır ve taşınamayan adet döner (4000)', async () => {
    const e = await kur({ adet: 10, sablon: ['m', 'f'], sayilan: [10], biten: 1 });
    const gonder = (adet: number, ek = {}) => istek<{ tasinamayan: number | null }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.ie[1]!)}/fason-gidis`, { adet, ...ek });
    assert.equal((await gonder(4)).govde.tasinamayan, 0);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [e.id]);
    await o().sahip.sorgu('DELETE FROM stok_bakiye b USING stok_konum k WHERE k.id = b.konum_id AND k.istasyon_id = $1', [e.ist[0]]);
    const c = await gonder(6);
    assert.deepEqual([c.durum, c.govde.tasinamayan, (await fasonlar(e.ie[1]!)).length], [200, 6, 2]);
  });

  test('T12, T12i: giden en yeniden azalır, firmada kalanın altına inmez; azalış aynı kayıttaki dönüşten önce yazılır', async () => {
    const e = await kur({ sablon: ['m', 'h'], sayilan: [60] });
    const f = e.ie[1]!;
    await yaz(govde([{ isEmriId: f, giden: t(null, 10) }]));
    await yaz(govde([{ isEmriId: f, giden: t(10, 16) }]));
    const g = { isEmriId: f, giden: t(16, 8) };
    await reddedilir(govde([g]), 400, /./);
    const k = await yaz(govde([g], { neden: 'ORN yanlış adet' }));
    assert.deepEqual(k.dusulen.map((d) => [d.tur, d.eski, d.yeni]), [['giden', 6, 0], ['giden', 10, 8]]);
    assert.ok(k.uyarilar.some((u) => /^OP 20: 8 parça ORN istasyon \d+ konumuna döner\.$/.test(u)), k.uyarilar.join(' | '));
    assert.equal((await oplar(e.id))[1]!.giden, 8);
    await yaz(govde([{ isEmriId: f, saglam: t(0, 5) }]));
    await reddedilir(govde([{ isEmriId: f, giden: t(8, 4) }], { neden: 'ORN yanlış adet' }), 409, /^OP 20: Firmada 3 adet kaldı; giden en az 5 yazılabilir\.$/);
    await reddedilir(govde([{ isEmriId: f, giden: t(8, 6), saglam: t(5, 7) }], { neden: 'ORN yanlış adet' }), 409, /^OP 20: Firmada 1 adet var/);
    await yaz(govde([{ isEmriId: f, giden: t(8, 7), saglam: t(5, 7) }], { neden: 'ORN yanlış adet' }));
    assert.deepEqual((await sayilar(e.id))[1]!.slice(1, 4), [7, 7, 0]);
  });

  test('K25a: önceki operasyonu da fason olan gidiş azalınca parçanın döneceği yer sorulur', async () => {
    const e = await kur({ sablon: ['m', 'h', 'h'], sayilan: [20], biten: 1, adet: 20 });
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 20), saglam: t(null, 20) }, { isEmriId: e.ie[2]!, giden: t(null, 12) }]));
    const g = { isEmriId: e.ie[2]!, giden: t(12, 10) };
    const ret = await reddedilir(govde([g], { neden: 'ORN yanlış adet' }), 400, /^OP 30: /);
    assert.deepEqual([ret.alan, ret.ayrinti], ['hedefKonumId', { secim: { tur: 'yer', isEmriId: e.ie[2]! } }]);
    const k = await yaz(govde([{ ...g, hedefKonumId: kabul }], { neden: 'ORN yanlış adet' }));
    assert.ok(k.uyarilar.some((u) => /^OP 30: 2 parça .+ konumuna döner\.$/.test(u)), k.uyarilar.join(' | '));
    assert.equal((await oplar(e.id))[2]!.giden, 10);
  });

  test('T12d: gidenin sınırı aynı kayıttaki önceki artıştan sonra ölçülür; aşan gidiş önceki operasyonu söyler', async () => {
    const e = await kur({ sablon: ['m', 'h'], sayilan: [50] });
    const f = e.ie[1]!;
    await yaz(govde([{ isEmriId: f, giden: t(null, 40) }]));
    const ret = await reddedilir(govde([{ isEmriId: f, giden: t(40, 60) }]), 409, /^OP 20: Önceki operasyondan en çok 10 adet daha gönderilebilir\. .*OP 10/);
    assert.match(ret.mesaj!, /OP 10/);
    await yaz(govde([{ isEmriId: f, giden: t(40, 60) }, { isEmriId: e.ie[0]!, saglam: t(50, 60) }], yonetici));
    assert.deepEqual((await sayilar(e.id)).map((x) => x.slice(1, 3)), [[null, 60], [60, 0]]);
  });

  test('T12b: dönüşü aynı kayıtta ya da geçmiş günlü gidiş sevkiyat kalemi açmaz; bugünkü yalnız gidiş açar', async () => {
    const firma = await firmaAc(true);
    const kalem = async (id: number) => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1', [id]))!.n;
    const isler = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM sevkiyat_isi'))!.n;
    const [a, b, c] = [await kur({ sablon: ['m', 'h'], sayilan: [60], firma }), await kur({ sablon: ['m', 'h'], sayilan: [60], firma }), await kur({ sablon: ['m', 'h'], sayilan: [60], firma })];
    const once = await isler();
    const ka = await yaz(govde([{ isEmriId: a.ie[1]!, giden: t(null, 20), saglam: t(null, 10) }]));
    const kb = await yaz(govde([{ isEmriId: b.ie[1]!, giden: t(null, 20) }], { tarih: await gunOnce(1) }));
    assert.deepEqual([await kalem(a.id), await kalem(b.id), await isler() - once], [0, 0, 0]);
    const kc = await yaz(govde([{ isEmriId: c.ie[1]!, giden: t(null, 20) }]));
    assert.equal(await kalem(c.id), 1);
    assert.deepEqual([ka, kb, kc].map((k) => k.uyarilar.some((u) => u.includes('Sevkiyatta'))), [false, false, true]);
  });

  test('T12l, T12: gün gidişe ve dönüşe yazılır, belge bugündür; gidişten önceki güne dönüş ve ileri gün reddedilir; azaltma kayıt anındadır', async () => {
    const e = await kur({ sablon: ['m', 'h'], sayilan: [60] });
    const f = e.ie[1]!;
    const [bugun, dun, evvel] = [await gunOnce(0), await gunOnce(1), await gunOnce(3)];
    const k = await yaz(govde([{ isEmriId: f, giden: t(null, 20), saglam: t(null, 5) }], { tarih: dun }));
    assert.ok(k.uyarilar.includes('OP 20: Dönüş seçilen güne, mal kabul belgesi ve stok hareketi bugüne yazılır.'), k.uyarilar.join(' | '));
    assert.deepEqual(await fasonNet(f), [['gidis', 20, null, dun], ['donus', 5, 0, dun]]);
    assert.equal((await o().sahip.tek<{ gun: string }>("SELECT (zaman AT TIME ZONE 'Europe/Istanbul')::date::text AS gun FROM stok_mal_kabul ORDER BY id DESC LIMIT 1"))!.gun, bugun);
    const erken = await reddedilir(govde([{ isEmriId: f, saglam: t(5, 6) }], { tarih: evvel }), 400, /^OP 20: Seçilen güne en çok 0 adet dönüş yazılabilir; kalanı fasona o günden sonra gitmiş\.$/);
    assert.equal(erken.alan, 'tarih');
    await reddedilir(govde([{ isEmriId: f, saglam: t(5, 6) }], { tarih: await gunOnce(-1) }), 400, /./);
    await yaz(govde([{ isEmriId: f, giden: t(20, 15) }], { neden: 'ORN yanlış adet', tarih: dun }));
    assert.deepEqual((await fasonlar(f)).slice(2).map((h) => [h.ters, h.gun]).at(0), [true, bugun]);
  });

  test('T12l: geçmiş güne o güne kadar gidenden fazla dönüş yazılmaz; sonraki dönüş o günün payını yemez', async () => {
    const e = await kur({ sablon: ['m', 'h'], sayilan: [60] });
    const f = e.ie[1]!;
    const evvel = await gunOnce(2);
    await yaz(govde([{ isEmriId: f, giden: t(null, 5) }], { tarih: evvel }));
    await yaz(govde([{ isEmriId: f, giden: t(5, 25) }]));
    const g = await reddedilir(govde([{ isEmriId: f, saglam: t(0, 20) }], { tarih: evvel }), 400, /^OP 20: Seçilen güne en çok 5 adet dönüş yazılabilir; kalanı fasona o günden sonra gitmiş\.$/);
    assert.equal(g.alan, 'tarih');
    await yaz(govde([{ isEmriId: f, saglam: t(0, 8) }]));
    await reddedilir(govde([{ isEmriId: f, saglam: t(8, 13), hurda: t(0, 1) }], { tarih: evvel }), 400, /en çok 5 adet/);
    await yaz(govde([{ isEmriId: f, saglam: t(8, 11), hurda: t(0, 2) }], { tarih: evvel }));
    await reddedilir(govde([{ isEmriId: f, saglam: t(11, 12) }], { tarih: evvel }), 400, /en çok 0 adet/);
    await yaz(govde([{ isEmriId: f, saglam: t(11, 23) }]));
    assert.deepEqual((await sayilar(e.id))[1]!.slice(1, 3), [25, 23]);
  });

  test('T12c, T12h: karantinaya giren dönüşte operasyon açık kalır; karar beklerken sonraki operasyona yazılmaz, kararla yazılır', async () => {
    const e = await kur({ sablon: ['m', 'f', 'm'], sayilan: [20], biten: 1, adet: 20 });
    const [f, son] = [e.ie[1]!, e.ie[2]!];
    await reddedilir(govde([{ isEmriId: f, giden: t(null, 20), saglam: t(null, 18), hurda: t(null, 2) }]), 409, /^OP 20: Hatalı kararını kalite kontrol verir/);
    const donus = { isEmriId: f, giden: t(null, 20), saglam: t(null, 20) };
    await reddedilir(govde([donus, { isEmriId: son, saglam: t(null, 20) }], yonetici), 409, /^OP 30: .*OP 20 kalite kararı bekliyor\.$/);
    const k = await yaz(govde([donus]));
    assert.ok(k.uyarilar.includes('OP 20: dönen parça kalite kararı bekler; operasyon kararla kapanır.'), k.uyarilar.join(' | '));
    assert.equal((await oplar(e.id))[1]!.durum, 'calisiyor');
    await reddedilir(govde([{ isEmriId: son, saglam: t(null, 18) }], yonetici), 409, /OP 20 kalite kararı bekliyor/);
    assert.equal((await karar(f, { serbest: 18, red: 2 })).durum, 200);
    await yaz(govde([{ isEmriId: son, saglam: t(null, 18) }], yonetici));
    assert.equal((await oplar(e.id))[2]!.saglam, 18);
  });

  test('T12h, K28a: hepsi dönmeyen ya da önceki operasyonu süren fason açık kalır; sonraki operasyon fason kapanınca yazılır', async () => {
    const e = await kur({ sablon: ['m', 'h', 'm'], sayilan: [60] });
    const [ilk, f, son] = [e.ie[0]!, e.ie[1]!, e.ie[2]!];
    const donus = { isEmriId: f, giden: t(null, 60), saglam: t(null, 60) };
    await reddedilir(govde([donus, { isEmriId: son, saglam: t(null, 60) }], yonetici), 409, /^OP 30: .*OP 20 kapanınca yazılır\.$/);
    const k = await yaz(govde([donus]));
    assert.ok(k.uyarilar.some((u) => /^OP 20.*açık kalacak/.test(u)), k.uyarilar.join(' | '));
    assert.deepEqual((await sayilar(e.id))[1], [60, 60, 60, 0, 'calisiyor']);
    await yaz(govde([{ isEmriId: ilk, saglam: t(60, 100) }], yonetici));
    const y = await yukle('yonetici');
    await o().vt.tx((db) => sayimKanaliyla(db, 'terminal', () => emirBitir(db, y, e.id, undefined, undefined, ilk)));
    await yaz(govde([{ isEmriId: f, giden: t(60, 100), saglam: t(60, 99), hurda: t(0, 1) }, { isEmriId: son, saglam: t(null, 99) }], yonetici));
    assert.deepEqual((await sayilar(e.id)).map((x) => [x[2], x[4]]), [[100, 'tamam'], [99, 'tamam'], [99, 'tamam']]);
  });

  test('T12c: ilk gidiş rotaya kontrol adımı ekleyecekse pencere önceden söyler', async () => {
    const aktif = (v: boolean) => o().sahip.sorgu("UPDATE istasyonlar_operasyon_tipi SET aktif = $1 WHERE kod = 'GKK'", [v]);
    await aktif(false);
    const e = await kur({ sablon: ['m', 'f', 'm'], sayilan: [20], biten: 1, adet: 20, model: 'eski' }).finally(() => aktif(true));
    assert.equal((await oplar(e.id)).length, 3);
    const k = await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 10) }]));
    assert.ok(k.uyarilar.some((u) => /^OP 20: Gidişle rotaya OP \d+ GKK \(otomatik\) eklenir\.$/.test(u)), k.uyarilar.join(' | '));
    assert.equal((await oplar(e.id)).length, 4);
  });

  test('T12f: kaynağında muayenede dönüş, muayene bitmeden ve onaylanan sağlamın üstünde yazılmaz', async () => {
    const e = await kur({ sablon: ['m', 'f', 'm'], sayilan: [20], biten: 1, adet: 20, model: 'eski', muayene: true });
    const f = e.ie[1]!;
    await yaz(govde([{ isEmriId: f, giden: t(null, 10) }]));
    await reddedilir(govde([{ isEmriId: f, saglam: t(0, 8) }]), 409, /^OP 20: .*[Mm]uayene/);
    const m = await no("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ek_aciklama = 'Otomatik kaynağında muayene'", [e.id]);
    const onay = await istek('yonetici', 'POST', `/kalite-merkezi/kaynakta-muayene/${m}/onay`, { saglam: 8, red: 2 });
    assert.equal(onay.durum, 200, onay.ham);
    await reddedilir(govde([{ isEmriId: f, saglam: t(0, 9) }]), 409, /^OP 20: /);
    await yaz(govde([{ isEmriId: f, saglam: t(0, 8) }]));
    assert.equal((await oplar(e.id)).find((x) => x.isEmriId === f)!.saglam, 8);
  });

  test('T12e, T13: bitmiş fasonda, parçası dönmeyen işte ve fason olmayanda uç reddeder; dönen azaltılmaz; hasarlı yalnız adet ve hasar işinde', async () => {
    const biten = await kur({ sablon: ['m', 'h'], sayilan: [100], biten: 1 });
    await yaz(govde([{ isEmriId: biten.ie[1]!, giden: t(null, 100), saglam: t(null, 100) }]));
    const satir = (await oplar(biten.id))[1]!;
    assert.deepEqual([satir.durum, satir.kilit], ['tamam', 'Fason operasyonu kapanmış; gideni ve döneni değiştirilmez.']);
    await reddedilir(govde([{ isEmriId: biten.ie[1]!, giden: t(100, 90) }], { neden: 'ORN yanlış adet' }), 409, /Fason operasyonu kapanmış/);
    await reddedilir(govde([{ isEmriId: biten.ie[1]!, saglam: t(100, 101) }]), 409, /Fason operasyonu kapanmış/);

    const aktarim = await kur({ sablon: ['m', 'f', 'f', 'm'], sayilan: [20], biten: 1, adet: 20, model: 'eski', muayene: true });
    const ilk = (await oplar(aktarim.id))[1]!;
    assert.deepEqual([ilk.kilit, ilk.donenKilidi, ilk.hasarliKilidi], [null, 'Parça buradan doğrudan sonraki firmaya gidiyor; atölyeye dönüş yazılmaz.', 'Parça buradan doğrudan sonraki firmaya gidiyor; atölyeye dönüş yazılmaz.']);
    await reddedilir(govde([{ isEmriId: aktarim.ie[1]!, giden: t(null, 10), saglam: t(null, 5) }]), 409, /doğrudan sonraki firmaya/);

    const e = await kur({ sablon: ['m', 'f', 'h'], sayilan: [20], adet: 20 });
    assert.deepEqual((await oplar(e.id)).map((x) => [x.donenKilidi, x.hasarliKilidi]), [[null, null], [null, 'Hatalı kararını kalite kontrol verir; hasarlı adet buradan girilmez.'], [null, null]]);
    await yaz(govde([{ isEmriId: e.ie[1]!, giden: t(null, 10), saglam: t(null, 5) }]));
    await reddedilir(govde([{ isEmriId: e.ie[1]!, saglam: t(5, 4) }], { neden: 'ORN yanlış adet' }), 409, /^OP 20: Dönen adet azaltılamaz\.$/);
    await reddedilir(govde([{ isEmriId: e.ie[0]!, giden: t(null, 4) }]), 409, /^OP 10: Giden yalnız fason operasyonunda yazılır\.$/);
    const h = await kur({ sablon: ['m', 'h'], sayilan: [20], adet: 20 });
    await reddedilir(govde([{ isEmriId: h.ie[1]!, giden: t(null, 5), hurda: t(null, 2) }]), 409, /^OP 20: Hasarlı adet dönen sağlamla birlikte yazılır\.$/);
  });

  test('T12e, E6: firması seçilmemiş fasonda ekran kilitlidir, uç da reddeder', async () => {
    const e = await kur({ sablon: ['m', 'h'], sayilan: [20], adet: 20 });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, fason_firmasiz = true WHERE id = $1', [e.ie[1]!]);
    assert.equal((await oplar(e.id))[1]!.kilit, 'Fason firması seçilmemiş.');
    await reddedilir(govde([{ isEmriId: e.ie[1]!, giden: t(null, 5) }]), 409, /^OP 20: Fason firması seçilmemiş\.$/);
  });

  test('T12: siparişin işlediği parça dönenden farklıysa dönüş yazılmaz', async () => {
    const e = await kur({ sablon: ['m', 'h'], sayilan: [20], adet: 20 });
    const s = await siparisAc(e.ie[1]!, 50);
    await o().sahip.sorgu('UPDATE satin_alma_talep_kalemi SET uygulanan_malzeme_no = $2 WHERE is_emri_id = $1', [e.ie[1]!, hm]);
    await reddedilir(govde([{ isEmriId: e.ie[1]!, giden: t(null, 5), saglam: t(null, 5) }]), 409, /^OP 20: Siparişin işlediği parça dönenden farklı/);
    assert.deepEqual(await teslimler(s.id), []);
  });

  test('T12k, K22: araya giren mal kabulden sonra eski sayıyla kayıt reddedilir; aynı istek iki kez tek gidiş ve tek belge yazar', async () => {
    const e = await kur({ sablon: ['m', 'h'], sayilan: [60] });
    const f = e.ie[1]!;
    const g = { ...govde([{ isEmriId: f, giden: t(null, 20), saglam: t(null, 5) }]), onaylanan: [] };
    const once = await izler();
    const kimlik = randomUUID();
    const [bir, iki] = [await kaydet(g, 'yonetici', kimlik), await kaydet(g, 'yonetici', kimlik)];
    assert.deepEqual([bir.durum, iki.durum], [200, 200], iki.ham);
    const sonra = await izler();
    assert.deepEqual([Number(sonra['fason']) - Number(once['fason']), Number(sonra['belge']) - Number(once['belge'])], [2, 1]);
    const mk = await malKabul(f, 3);
    assert.equal(mk.durum, 200, mk.ham);
    const ret = await reddedilir(govde([{ isEmriId: f, saglam: t(5, 9) }]), 409, /./);
    assert.deepEqual([ret.ayrinti, (await oplar(e.id))[1]!.saglam], [{ degisen: { isEmriId: f } }, 8]);
  });

  test('T12m: kontrol belge no harcamaz; ardışık kayıtların belgesi boşluksuzdur', async () => {
    const e = await kur({ sablon: ['m', 'h'], sayilan: [60] });
    const f = e.ie[1]!;
    const sonNo = async () => (await o().sahip.tek<{ no: string }>('SELECT no FROM stok_mal_kabul ORDER BY id DESC LIMIT 1'))!.no;
    const sayi = (n: string) => Number(/(\d+)$/.exec(n)![1]);
    const once = sayi(await sonNo());
    const g = govde([{ isEmriId: f, giden: t(null, 20), saglam: t(null, 5) }]);
    assert.deepEqual([(await kontrol(g)).durum, (await kontrol(g)).durum], [200, 200]);
    await yaz(g);
    await yaz(govde([{ isEmriId: f, saglam: t(5, 6) }]));
    assert.equal(sayi(await sonNo()), once + 2);
  });

  test('T12a, K28b: aynı emre mal kabul ile tablo kaydı aynı anda: kilitlenme ve çift dönüş yok; sayaç emirlerden önce alınır', async () => {
    const e = await kur({ sablon: ['m', 'h'], sayilan: [60] });
    const f = e.ie[1]!;
    await yaz(govde([{ isEmriId: f, giden: t(null, 40), saglam: t(null, 1) }]));
    const kayit = (eski: number) => kaydet({ ...govde([{ isEmriId: f, saglam: t(eski, eski + 2) }]), onaylanan: [] });
    let toplam = 1;
    for (const ters of [false, true, false, true]) {
      const isler = ters ? [malKabul(f, 3), kayit(toplam)] : [kayit(toplam), malKabul(f, 3)];
      const c = await Promise.all(isler);
      const [mk, y] = ters ? [c[0]!, c[1]!] : [c[1]!, c[0]!];
      assert.equal(mk.durum, 200, mk.ham);
      assert.ok(y.durum === 200 || y.durum === 409, y.ham);
      toplam += 3 + (y.durum === 200 ? 2 : 0);
      assert.equal((await oplar(e.id))[1]!.saglam, toplam);
    }
    // Emri tutan işlem varken bekleyen kayıt sayacı çoktan almıştır; mal kabulün aldığı sıra budur.
    let istegi: ReturnType<typeof kaydet> | undefined;
    await o().sahip.tx(async (db) => {
      await db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      istegi = kayit(toplam);
      for (let n = 0; ; n += 1) {
        if ((await o().sahip.sorgu('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid])).length > 0) break;
        assert.ok(n < 200, 'kayıt emri beklemedi');
        await new Promise((c) => { setTimeout(c, 25); });
      }
      await assert.rejects(o().sahip.tx((d) => d.sorgu("SELECT 1 FROM ayar_numara_sayaci WHERE anahtar = 'stok.mal-kabul-no' FOR UPDATE NOWAIT")), { code: '55P03' });
    });
    assert.equal((await istegi!).durum, 200);
  });

  test('K24: giden, dönen ve azaltma kendi yetkisini ister; kapatma yetkisi yoksa dönüş yazılır, operasyon açık kalır', async () => {
    const kisi = async (ad: string, ...yasak: string[]) => {
      await kisiEkle(ad, 'planlama_proje');
      for (const y of yasak) await o().sahip.sorgu('INSERT INTO kisi_islem_kisiti (kisi_id, islem, alan_id) VALUES ($1, $2, $3)', [kisiler.get(ad), y, kisiler.get('yonetici')]);
      return ad;
    };
    const [fasonsuz, donussuz] = [await kisi('fasonsuz', 'uretim-emirleri.fason'), await kisi('donussuz', 'stok.fason-donus', 'stok.giris')];
    const e = await kur({ sablon: ['m', 'h'], sayilan: [20], biten: 1, adet: 20 });
    const f = e.ie[1]!;
    await reddedilir(govde([{ isEmriId: f, giden: t(null, 20) }]), 403, /./, fasonsuz);
    await yaz(govde([{ isEmriId: f, giden: t(null, 20) }]), donussuz);
    await reddedilir(govde([{ isEmriId: f, giden: t(20, 15) }], { neden: 'ORN yanlış adet' }), 403, /stok geri alma yetkisi/, await kisi('geri-alamaz', 'stok.geri-al'));
    await reddedilir(govde([{ isEmriId: f, saglam: t(0, 20) }]), 403, /mal kabul ya da fason dönüşü yetkisi/, donussuz);
    const k = await yaz(govde([{ isEmriId: f, saglam: t(0, 20) }]), fasonsuz);
    assert.ok(k.uyarilar.some((u) => /açık kalacak.*fasonu kapatma yetkiniz yok/.test(u)), k.uyarilar.join(' | '));
    assert.deepEqual((await sayilar(e.id))[1], [20, 20, 20, 0, 'calisiyor']);
  });

  // Bakiyeyi elle azaltır: ayrılmış miktar stoktan büyük kalır, sonraki emirler istasyondan alamaz; bu yüzden en sondadır.
  test('T12j: istasyonda ve depoda bulunmayan parça tablodan gönderilmez, eksi bakiye doğmaz', async () => {
    const e = await kur({ sablon: ['m', 'h'], sayilan: [20], adet: 20 });
    // Yarımamulün statüsü hammaddenin birimiyle durur: 3 parça 0,3.
    await o().sahip.sorgu('UPDATE stok_bakiye b SET miktar = 0.3 FROM stok_konum k WHERE k.id = b.konum_id AND k.istasyon_id = $1 AND b.statu_id IS NOT NULL', [e.ist[0]]);
    await reddedilir(govde([{ isEmriId: e.ie[1]!, giden: t(null, 5) }]), 409, /^OP 20: Gidecek parçanın 2 adedi önceki istasyonda ve depoda bulunamadı/);
    // Üretim akışından yazılan stoksuz gidişin parçası firmada görünmez: dönüşü kırpılıp eksik yazılmaz.
    const gidis = await istek('yonetici', 'POST', `/adimli-emirler/${e.id}/is-emirleri/${e.ie[1]}/fason-gidis`, { adet: 5 });
    assert.equal(gidis.durum, 200, gidis.ham);
    await reddedilir(govde([{ isEmriId: e.ie[1]!, saglam: t(0, 5) }]), 409, /^OP 20: Firmada 3 adet var; fazlasını Mal kabul'den girin\.$/);
  });
});
