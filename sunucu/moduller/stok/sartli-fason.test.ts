import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { IstasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, testAcilisKontrolModeli, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, uretimGirisi } from './servis.ts';
import { FASON_TERS_LOT_YOK } from './servis/dis-akis.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 4800: hatalı ayrılıp şartlı kabul edilen parça sıradaki fason adımına serbest parça bitince gider, firmada ve dönüşte kalitesini korur.
// Girdili rotada parça emirsiz satın alma lotundaki hammaddedir (adet başına 2,5), girdisiz rotada emrin ürünüdür. Veriler uydurmadır (ORN-).
testAcilisKontrolModeli('eski');
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }

describe('stok: şartlı kabul edilen parçanın fason gidiş ve dönüşü (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  let tip = 0;
  let urun = 0;
  let hm = 0;
  let ym = 0;
  let cevrim: 'statu' | 'ayni' | 'cikti' = 'statu';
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
  const kart = async (tur: 'hammadde' | 'yarimamul' | 'mamul'): Promise<number> => {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-SF-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-sf-${sira}`, tur, sira, JSON.stringify({ id: `orn-sf-${sira}`, com: { ad: `ORN ${tur}`, birim: 'adet' } }), kisiler.get('yonetici')]))!.no;
  };
  // İstasyon, stok konumu (ANA deposunda) ve makinesi.
  async function istasyon(tipi: IstasyonTipi): Promise<{ id: number; konum: number; makine: number }> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`SFM${sira}`, 'ORN merkez']);
    const id = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`SFS${sira}`, `ORN istasyon ${sira}`, im, tipi]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SFK${sira}`, 'Tezgah', id]) };
  }
  interface Emir { id: number; op20: number; op30: number; ist: { id: number; konum: number; makine: number }; parti: number; malzeme: number; statu: number | null; birim: number }
  interface EmirGirdisi { rota?: 'girdili' | 'girdisiz'; firma: number; ikinciFirma?: number; gkksiz?: true; model?: 'rota' | 'karantina'; ist?: Emir['ist']; parti?: number; ikiLot?: true; lotAdedi?: number; stoksuz?: number }
  // OP 10 istasyon, OP 20 fason, OP 30 istasyon (ikinci firma verilirse o da fason). Kaynağında muayeneli fason GKK'sız döner.
  async function emir(g: EmirGirdisi): Promise<Emir> {
    const ist = g.ist ?? await istasyon('talasli');
    const girdili = g.rota !== 'girdisiz';
    const adim = (s: number, kaynak: IsEmriGirdisi['kaynak'], ek: Partial<IsEmriGirdisi> = {}): IsEmriGirdisi => ({
      sira: s, opNo: s * 10, ad: `Adım ${s}`, operasyonTipiId: tip, kaynak, bilesenler: [], ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1',
      terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], ...ek,
    });
    const son = (await istasyon('talasli')).makine;
    const planlamaci = await kisi('planlama_proje');
    testAcilisKontrolModeli(g.model ?? 'eski');
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: urun, adet: 10, teslim: null, kaynakRotaRevizyonId: await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [urun]),
      isEmirleri: [
        adim(1, { tur: 'makine', id: ist.makine }, girdili ? { bilesenler: [{ malzemeNo: hm, miktar: '2.5' }] } : {}),
        adim(2, { tur: 'fason', id: g.firma }, g.gkksiz ? { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 } : {}),
        ...(g.ikinciFirma === undefined ? [adim(3, { tur: 'makine', id: son })] : [adim(3, { tur: 'fason', id: g.ikinciFirma }), adim(4, { tur: 'makine', id: son })]),
      ],
    })).finally(() => testAcilisKontrolModeli('eski'));
    let parti = g.parti ?? 0;
    if (girdili && g.parti === undefined) {
      const lotGir = (miktar: string) => olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar, konumId: ist.konum }] }));
      await lotGir(g.ikiLot ? '5' : String((g.lotAdedi ?? 24) * 2.5));
      parti = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]);
      if (g.ikiLot) await lotGir('60');
    }
    return { id, op20: isEmriIdleri[1]!, op30: isEmriIdleri[2]!, ist, parti, malzeme: girdili ? hm : urun, statu: girdili ? statu.get(10)! : null, birim: girdili ? 2.5 : 1 };
  }
  // OP 10'da `serbest` + `sartli` + `diger` adet sayılır; şartlısı ve ötekiler istasyonda emriyle kalite değiştirir. Girdisiz rotada `stoksuz`
  // adet sayılır ama stoğa girmez.
  const urunGir = (e: Emir, adet: number) => o().vt.tx((db) => uretimGirisi(db, kisiler.get('yonetici')!, { uretimEmriId: e.id, malzemeId: urun, miktar: String(adet), konumId: e.ist.konum }));
  async function uretilen(g: EmirGirdisi, serbest: number, sartli: number, diger: Partial<Record<'karar_bekliyor' | 'red', number>> = {}): Promise<Emir> {
    const e = await emir(g);
    const operator = await kisi('operator');
    const toplam = serbest + sartli + (diger.karar_bekliyor ?? 0) + (diger.red ?? 0) + (g.stoksuz ?? 0);
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    await o().vt.tx((db) => emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: toplam }), { ilkParca: 'gerekmez' }));
    if (g.rota === 'girdisiz') {
      await urunGir(e, toplam - (g.stoksuz ?? 0));
      e.parti = await ekle('SELECT id FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2', [e.id, urun]);
    }
    for (const [hedef, adet] of [['sartli', sartli], ...Object.entries(diger)] as [KaliteDurumu, number][]) if (adet > 0) await cevir(e, e.ist.konum, 'serbest', hedef, adet);
    // Makine sıradaki emir için boşalır.
    await o().vt.tx((db) => emirBitir(db, operator, e.id, undefined));
    return e;
  }
  const cevir = (e: Emir, konumId: number, kaynak: KaliteDurumu, hedef: KaliteDurumu, adet: number, emirsiz = false) => o().vt.tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
    malzemeId: e.malzeme, konumId, partiId: e.parti, statuId: e.statu, kaynak, hedef, miktar: BigInt(Math.round(adet * e.birim * 1000)), uretimEmriId: emirsiz ? null : e.id, aciklama: 'ORN kalite',
  }));

  const firma = (): Promise<number> => ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`ORN Fason ${String(sira += 1)}`, kisiler.get('yonetici')]);
  const firmaKonumu = (firmaId: number, tur: 'yolda' | 'fason'): Promise<number> => ekle('SELECT id FROM stok_konum WHERE firma_id = $1 AND tur = $2', [firmaId, tur]);
  const gidis = (e: Emir, adet: number, ek: object = {}, isEmriId = e.op20) =>
    istek<{ tasinamayan: number | null; hareketId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(isEmriId)}/fason-gidis`, { adet, ...ek });
  // Gidiş yazılır; taşınamayan adet döner.
  const gonder = async (e: Emir, adet: number, ek: object = {}, isEmriId = e.op20): Promise<[number | null, number]> => {
    const c = await gidis(e, adet, ek, isEmriId);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return [c.govde.tasinamayan, c.govde.hareketId];
  };
  const duzelt = async (e: Emir, hareketId: number, dogruAdet: number, ek: object = {}) =>
    istek<{ tersHareketId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.op20)}/fason-gidis/${String(hareketId)}/duzelt`, { dogruAdet, gerekce: 'ORN fazla', ...ek });
  const olur = async (c: Promise<{ durum: number; govde: unknown }>): Promise<void> => { const x = await c; assert.equal(x.durum, 200, JSON.stringify(x.govde)); };
  async function hizmetSiparisi(): Promise<number> {
    const n = (sira += 1);
    const sh = o().sahip;
    const hizmet = await ekle(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
      VALUES ($1, 'hizmet', 'ORN-SF-', $2, 'aktif', $3, $4, $4, 'alinan') RETURNING no AS id`, [`orn-sfh-${n}`, n, JSON.stringify({ id: `orn-sfh-${n}`, com: { ad: 'ORN kaplama' } }), kisiler.get('yonetici')]);
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'ORN talep', $3, $3, 'siparis_verildi')", [t, 90000 + n, kisiler.get('yonetici')]);
    await sh.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, hizmet]);
    await sh.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'ORN kalem', $3)", [t, kl, katalog]);
    await sh.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
    await sh.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sh.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    return ekle("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet') RETURNING id", [t, tk, kl]);
  }
  const donus = async (e: Emir, adet: number, malzemeId = e.malzeme, isEmriId = e.op20) => istek('yonetici', 'POST', '/stok/mal-kabul', {
    tur: 'satin_alma', satirlar: [{ malzemeId, miktar: String(adet), siparisSatirId: await hizmetSiparisi(), fasonIsi: { isEmriId } }],
  });
  const muayene = async (e: Emir, saglam: number, red = 0): Promise<void> => {
    const m = await ekle("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ek_aciklama = 'Otomatik kaynağında muayene'", [e.id]);
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/kaynakta-muayene/${String(m)}/onay`, { saglam, red }));
  };
  // Yerdeki parça, kalite başına miktar (sıfır olmayan satırlar).
  type Yer = { konum: number } | { tur: 'karantina' | 'kabul' } | { firma: number; tur?: 'yolda' | 'fason' };
  const yerde = async (e: Pick<Emir, 'malzeme'>, yer: Yer, partiId: number | null = null): Promise<Partial<Record<KaliteDurumu, number>>> => {
    const x = await o().vt.sorgu<{ kalite: KaliteDurumu; m: string }>(
      `SELECT b.kalite_durumu AS kalite, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
        WHERE b.malzeme_id = $1 AND ($2::int IS NULL OR k.id = $2) AND ($3::int IS NULL OR k.firma_id = $3) AND ($4::text IS NULL OR k.tur = $4) AND ($5::int IS NULL OR b.parti_id = $5)
        GROUP BY 1 HAVING sum(b.miktar) <> 0`, [e.malzeme, 'konum' in yer ? yer.konum : null, 'firma' in yer ? yer.firma : null, 'tur' in yer ? yer.tur : null, partiId]);
    return Object.fromEntries(x.map((r) => [r.kalite, Number(r.m)]));
  };
  // OP 10'dan çıkan hâlin istasyondaki satırı; istasyonda ham hammadde de durur.
  const istasyonda = async (e: Emir): Promise<Partial<Record<KaliteDurumu, number>>> => Object.fromEntries((await o().vt.sorgu<{ kalite: string; m: string }>(
    'SELECT kalite_durumu AS kalite, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT DISTINCT FROM $3 AND ($4 OR parti_id = $5) GROUP BY 1 HAVING sum(miktar) <> 0',
    [e.malzeme, e.ist.konum, e.statu, e.malzeme === hm, e.parti])).map((r) => [r.kalite, Number(r.m)]));
  // Bakiye hareketlerin toplamına eşit; onaysız eksi satır yok.
  const denge = async (eksiler = 0): Promise<void> => {
    const f = await o().vt.tek<{ n: number }>(`SELECT count(*)::int AS n FROM (${DEFTER_FARKI_SECIMI}) f WHERE f.malzeme_id = ANY($1::int[])`, [[hm, urun, ym]]);
    const e = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE miktar < 0 AND malzeme_id = ANY($1::int[])', [[hm, urun, ym]]);
    assert.deepEqual([f!.n, e!.n], [0, eksiler], 'bakiye hareketlerin toplamına eşit, eksi satır yok');
  };
  const gorevMetni = async (e: Emir): Promise<string> => (await o().vt.tek<{ metin: string }>(
    "SELECT metin FROM bildirim_kaydi WHERE tur = 'stok.fason-gkk-bekliyor' AND strpos(baslik, (SELECT emir_no FROM uretim_emri WHERE id = $1) || ' · OP') > 0 ORDER BY id DESC LIMIT 1", [e.id]))?.metin ?? '';
  const oda = (depoKod = 'ANA'): Promise<number> => ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-SFO-' || $1::int, 'oda' FROM stok_depo WHERE kod = $2 RETURNING id", [sira += 1, depoKod]);
  // Emrin parçasını istasyondan rafa taşır: gönderim ve teslim alma.
  const rafaKoy = async (e: Emir, raf: number, adet: number, kaliteDurumu: 'serbest' | 'sartli'): Promise<void> => {
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.malzeme, miktar: String(adet * e.birim), statuId: e.statu, partiId: e.parti, kaliteDurumu, kaynak: { konumId: e.ist.konum }, hedef: { konumId: raf }, uretimEmriId: e.id,
      kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(adet * e.birim) }));
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_sartli_fason');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici', null);
    for (const rol of ['operator', 'planlama_proje', 'kalite']) await giris(rol, rol);
    // Depoya giden teslimi gönderen alamaz; alan ikinci bir yöneticidir.
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Alan', kullaniciAdi: 'alan', parola: PAROLA }));
    await giris('alan', null);
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.SARTLIF', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('SF-TIP', 'ORN tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-SF-', 0) ON CONFLICT (onek) DO NOTHING");
    urun = await kart('mamul');
    ym = await kart('yarimamul');
    await ortam.sahip.sorgu(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now())`, [urun, kisiler.get('yonetici')]);
    for (const op of [10, 20]) {
      statu.set(op, await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `orn-sf-${op}`]));
    }
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== urun || hm === 0 || g.opNo >= 30 ? null : statu.get(g.opNo === 20 && cevrim === 'ayni' ? 10 : g.opNo) ?? null));
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === urun && g.opNo === 20 && cevrim === 'cikti' ? ym : null));
    await malKabulAlaniCiz(ortam.vt);
    if (await ortam.sahip.tek("SELECT id FROM stok_konum WHERE tur = 'karantina' AND aktif LIMIT 1") === null) {
      await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-SF', 'karantina' FROM stok_depo WHERE kod = 'ANA'");
    }
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-HN', 'ORN neden', 994)");
  });
  after(async () => {
    adimStatusuCozucusuKaydet(async () => null);
    adimCiktisiCozucusuKaydet(async () => null);
    await app?.close();
    await ortam?.kaldir();
  });
  beforeEach(async () => { hm = await kart('hammadde'); cevrim = 'statu'; });

  const DORT = { serbest: 7.5, sartli: 2.5 };
  const DORT_URUN = { serbest: 3, sartli: 1 };

  test('T1, T5a: hatalı ayrılıp şartlı kabul edilen parça fasona şartlı gider, GKK dönüşünde sayılır ve görevde yazılır', async () => {
    const f = await firma();
    const e = await emir({ firma: f });
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    await o().vt.tx((db) => emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: 3 }), { ilkParca: 'gerekmez' }));
    const h = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 1 });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    const karar = async (k: 'sartli_kabul' | 'red') => {
      const yonetici = await kisi('yonetici');
      return o().vt.tx((db) => hataliKarariVer(db, yonetici, h.govde.kayitId, { karar: k, not: 'ORN not', ncrKimlik: null }));
    };
    await karar('sartli_kabul');
    assert.deepEqual(await istasyonda(e), DORT);
    const [eksik] = await gonder(e, 4);
    assert.deepEqual([eksik, await istasyonda(e), await yerde(e, { firma: f, tur: 'yolda' })], [0, {}, DORT]);
    // T18: verilmiş karar parça firmadayken değiştirilemez; stok yerinde kalır.
    await assert.rejects(karar('red'));
    assert.deepEqual(await yerde(e, { firma: f }), DORT);
    await olur(donus(e, 4));
    assert.deepEqual([await yerde(e, { firma: f }), await yerde(e, { tur: 'karantina' })], [{}, { karar_bekliyor: 10 }]);
    assert.equal(await gorevMetni(e), '4 adet karantinada, kalite kararı bekliyor. 1 adedi şartlı kabulle gitmişti.');
    await denge();
  });

  test('T2, T9: girdisiz rotada ürün kalitesiyle gider; GKK dönüşünde dördü de döner', async () => {
    const f = await firma();
    const e = await uretilen({ rota: 'girdisiz', firma: f }, 3, 1);
    assert.equal((await gonder(e, 4))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [{}, DORT_URUN]);
    await olur(donus(e, 4));
    assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { tur: 'karantina' }, e.parti)], [{}, { karar_bekliyor: 4 }]);
    assert.match(await gorevMetni(e), / 1 adedi şartlı kabulle gitmişti\.$/);
    await denge();
  });

  test('T3: serbest parça yeterken şartlı gitmez, sonraki gidişte gider; şartlısız dönüşün görev metni değişmez', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 1);
    await gonder(e, 3);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 2.5 }, { serbest: 7.5 }]);
    await olur(donus(e, 3));
    assert.equal(await gorevMetni(e), '3 adet karantinada, kalite kararı bekliyor.');
    assert.equal((await gonder(e, 1))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{}, { sartli: 2.5 }]);
    await denge();
  });

  test('T5a: şartlı parçadan sonra serbest parça dönünce görev önceki şartlı adedi de yazar', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 1);
    await gonder(e, 4);
    await olur(donus(e, 3));
    await olur(donus(e, 1));
    assert.equal(await gorevMetni(e), '1 adet karantinada, kalite kararı bekliyor. 1 adedi şartlı kabulle gitmişti.');
    const f2 = await firma();
    const y = await uretilen({ firma: f2 }, 3, 1);
    await gonder(y, 4);
    const yolda = await firmaKonumu(f2, 'yolda');
    await cevir(y, yolda, 'serbest', 'karar_bekliyor', 3);
    await olur(donus(y, 1));
    await cevir(y, yolda, 'karar_bekliyor', 'serbest', 3);
    await olur(donus(y, 3));
    assert.equal(await gorevMetni(y), '3 adet karantinada, kalite kararı bekliyor. Önceki dönüşlerle birlikte 1 adedi şartlı kabulle gitmişti.');
    await denge();
  });

  test('T4, T17: aynı lotta başka emrin şartlısı, karar bekleyen ve red gitmez; firmada iki emir kendi adedini döndürür', async () => {
    const f = await firma();
    const a = await uretilen({ firma: f }, 1, 1, { karar_bekliyor: 1, red: 1 });
    const b = await uretilen({ firma: f, ist: a.ist, parti: a.parti }, 1, 2);
    assert.deepEqual(await istasyonda(a), { serbest: 5, sartli: 7.5, karar_bekliyor: 2.5, red: 2.5 });
    assert.equal((await gonder(a, 4))[0], 2, 'karar bekleyen ve red gitmez, B\'nin şartlısı alınmaz');
    assert.deepEqual([await istasyonda(a), await yerde(a, { firma: f })], [{ serbest: 2.5, sartli: 5, karar_bekliyor: 2.5, red: 2.5 }, { serbest: 2.5, sartli: 2.5 }]);
    assert.equal((await gonder(b, 3))[0], 0);
    await olur(donus(a, 2));
    assert.deepEqual([await yerde(a, { firma: f }), await gorevMetni(a)], [{ serbest: 2.5, sartli: 5 }, '2 adet karantinada, kalite kararı bekliyor. 1 adedi şartlı kabulle gitmişti.']);
    await olur(donus(b, 3));
    assert.deepEqual([await yerde(b, { firma: f }), await gorevMetni(b)], [{}, '3 adet karantinada, kalite kararı bekliyor. 2 adedi şartlı kabulle gitmişti.']);
    await denge();
  });

  test('T4: eşzamanlı iki gidişte parça iki kez gitmez, hiçbir satır eksiye inmez', async () => {
    const f = await firma();
    const [a, b] = [await uretilen({ firma: f }, 2, 2), await uretilen({ rota: 'girdisiz', firma: f }, 2, 2)];
    for (const [e, birim] of [[a, 2.5], [b, 1]] as const) {
      const c = await Promise.all([gidis(e, 2), gidis(e, 2)]);
      const gecen = c.filter((x) => x.durum === 200);
      assert.ok(gecen.length > 0, JSON.stringify(c.map((x) => x.govde)));
      if (gecen.length === 1) assert.equal((await gonder(e, 2))[0], 0);
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [{}, { serbest: 2 * birim, sartli: 2 * birim }]);
    }
    await denge();
  });

  test('T5b: GKK\'sız dönüşte yalnız taşınan parça gittiği kaliteyle kabule girer', async () => {
    cevrim = 'ayni';
    const f = await firma();
    const e = await uretilen({ firma: f, gkksiz: true }, 3, 1);
    await gonder(e, 4);
    await muayene(e, 4);
    await olur(donus(e, 4));
    assert.deepEqual([await yerde(e, { firma: f }), await yerde(e, { tur: 'kabul' })], [{}, DORT]);
    await denge();
  });

  test('T5c, T14: GKK\'sız kısmi dönüşte önce serbest, sonra şartlı parça adımın statüsüne çevrilir', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, gkksiz: true }, 3, 1);
    await gonder(e, 4);
    await muayene(e, 4);
    const statude = async () => (await o().vt.sorgu<{ s: number; k: string; m: string }>(
      `SELECT b.statu_id AS s, b.kalite_durumu AS k, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.tur = 'kabul' AND b.malzeme_id = $1 AND b.miktar <> 0 ORDER BY b.kalite_durumu`, [hm]))
      .map((x) => [x.s, x.k, Number(x.m)]);
    await olur(donus(e, 3));
    assert.deepEqual([await yerde(e, { firma: f }), await statude()], [{ sartli: 2.5 }, [[statu.get(20), 'serbest', 7.5]]]);
    await olur(donus(e, 1));
    assert.deepEqual([await yerde(e, { firma: f }), await statude()], [{}, [[statu.get(20), 'sartli', 2.5], [statu.get(20), 'serbest', 7.5]]]);
    // Tek dönüşte de serbest parça şartlıya dönmez.
    const f2 = await firma();
    const e2 = await uretilen({ firma: f2, gkksiz: true }, 3, 1);
    await gonder(e2, 4);
    await muayene(e2, 4);
    await olur(donus(e2, 4));
    assert.deepEqual(await statude(), [[statu.get(20), 'sartli', 2.5], [statu.get(20), 'sartli', 2.5], [statu.get(20), 'serbest', 7.5], [statu.get(20), 'serbest', 7.5]]);
    await denge();
  });

  test('T5d: çıktı kartı olan adımda bir şartlı parça ürünün hepsini şartlı yapar (138 a)', async () => {
    cevrim = 'cikti';
    const f = await firma();
    const e = await uretilen({ firma: f, gkksiz: true }, 3, 1);
    await gonder(e, 4);
    await muayene(e, 4);
    await olur(donus(e, 4, ym));
    assert.deepEqual([await yerde(e, { firma: f }), await yerde(e, { tur: 'kabul' }), await yerde({ malzeme: ym }, { tur: 'kabul' })], [{}, {}, { sartli: 4 }]);
    await denge();
  });

  test('T9: girdisiz rotada GKK\'sız dönüşte ürün gittiği kaliteyle kabule girer', async () => {
    const f = await firma();
    const e = await uretilen({ rota: 'girdisiz', firma: f, gkksiz: true }, 3, 1);
    await gonder(e, 4);
    await muayene(e, 4);
    await olur(donus(e, 4));
    assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { tur: 'kabul' }, e.parti)], [{}, DORT_URUN]);
    await denge();
  });

  test('T10: girdisiz rotada karar bekleyen ve red parça bugünkü gibi kalitesiyle gider', async () => {
    const f = await firma();
    const e = await uretilen({ rota: 'girdisiz', firma: f }, 1, 1, { karar_bekliyor: 1, red: 1 });
    assert.equal((await gonder(e, 4))[0], 0);
    assert.deepEqual(await yerde(e, { firma: f }, e.parti), { serbest: 1, sartli: 1, karar_bekliyor: 1, red: 1 });
    await denge();
  });

  test('T7, T11: raftaki serbest istasyondaki şartlıdan önce, raftaki şartlı en son gider', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 4, 2);
    const raf = await oda();
    await rafaKoy(e, raf, 2, 'serbest');
    await rafaKoy(e, raf, 1, 'sartli');
    assert.deepEqual([await istasyonda(e), await yerde(e, { konum: raf })], [{ serbest: 5, sartli: 2.5 }, { serbest: 5, sartli: 2.5 }]);
    await gonder(e, 4);
    assert.deepEqual([await istasyonda(e), await yerde(e, { konum: raf }), await yerde(e, { firma: f })], [{ sartli: 2.5 }, { sartli: 2.5 }, { serbest: 10 }]);
    await gonder(e, 1);
    assert.deepEqual([await istasyonda(e), await yerde(e, { konum: raf })], [{}, { sartli: 2.5 }]);
    assert.equal((await gonder(e, 1))[0], 0);
    assert.deepEqual([await yerde(e, { konum: raf }), await yerde(e, { firma: f })], [{}, { serbest: 10, sartli: 5 }]);
    await denge();
  });

  test('T7: girdisiz rotada ürünün raftaki şartlısı da gider', async () => {
    const f = await firma();
    const e = await uretilen({ rota: 'girdisiz', firma: f }, 3, 1);
    const raf = await oda();
    await rafaKoy(e, raf, 1, 'sartli');
    assert.equal((await gonder(e, 4))[0], 0);
    assert.deepEqual([await yerde(e, { konum: raf }), await yerde(e, { firma: f }, e.parti)], [{}, DORT_URUN]);
    await denge();
  });

  for (const rota of ['girdili', 'girdisiz'] as const) {
    const birim = rota === 'girdili' ? 2.5 : 1;
    const x = (serbest: number, sartli: number) => ({ ...(serbest > 0 ? { serbest: serbest * birim } : {}), ...(sartli > 0 ? { sartli: sartli * birim } : {}) });

    test(`T6, T12 (${rota}): gidiş düzeltmesinde önce şartlı döner; art arda düzeltmede toplam ve kalite tutar`, async () => {
      const f = await firma();
      const e = await uretilen({ rota, firma: f }, 3, 1);
      const [, g] = await gonder(e, 4);
      await olur(duzelt(e, g, 3));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [x(0, 1), x(3, 0)]);
      await olur(duzelt(e, g, 2));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [x(1, 1), x(2, 0)]);
      await olur(duzelt(e, g, 0));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [x(3, 1), {}]);
      await denge();
    });

    test(`T8, T15 (${rota}): firmadan firmaya aktarımda kalite korunur, hurda önce serbest parçadan düşer`, async () => {
      const [f, f2] = [await firma(), await firma()];
      const e = await uretilen({ rota, firma: f, ikinciFirma: f2, gkksiz: true }, 3, 1);
      await gonder(e, 4);
      const aktar = (saglamAdet: number, hurdaAdet: number) => olur(istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: e.op20, saglamAdet, hurdaAdet }));
      await aktar(1, 0);
      assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { firma: f2 }, e.parti)], [x(2, 1), x(1, 0)]);
      await aktar(1, 1);
      assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { firma: f2 }, e.parti)], [x(0, 1), x(2, 0)], 'hurda serbestten düştü');
      await aktar(1, 0);
      assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { firma: f2 }, e.parti)], [{}, x(2, 1)]);
      const y = await uretilen({ rota, firma: f, ikinciFirma: f2, gkksiz: true }, 1, 1);
      await gonder(y, 2);
      await olur(istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: y.op20, saglamAdet: 1, hurdaAdet: 1 }));
      assert.deepEqual([await yerde(y, { firma: f }, y.parti), await yerde(y, { firma: f2 }, y.parti)], [{}, x(1, 0)], 'serbest bitince hurda şartlıdan düşer');
      await denge();
    });

    test(`T16 (${rota}): sevkiyat teslimi ve geri alınması kaliteyi değiştirmez`, async () => {
      const f = await firma();
      await ekle("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2) RETURNING id", [`ORN Nokta ${String(f)}`, f]);
      const e = await uretilen({ rota, firma: f }, 3, 1);
      const bugun = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
      const isler = async () => (await o().sahip.sorgu<{ id: number }>("SELECT DISTINCT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1 AND is_id IS NOT NULL ORDER BY 1", [e.id])).map((r) => r.id);
      const durum = (id: number, d: string) => olur(istek('yonetici', 'POST', `/sevkiyat/isler/${String(id)}/durum`, { durum: d, tarih: bugun, not: null }));
      await gonder(e, 3);
      await gonder(e, 1);
      const l = await isler();
      for (const id of [...l].reverse()) await durum(id, 'tamamlandi');
      assert.deepEqual([await yerde(e, { firma: f, tur: 'yolda' }, e.parti), await yerde(e, { firma: f, tur: 'fason' }, e.parti)], [{}, x(3, 1)]);
      for (const id of l) await durum(id, 'havuzda');
      assert.deepEqual([await yerde(e, { firma: f, tur: 'yolda' }, e.parti), await yerde(e, { firma: f, tur: 'fason' }, e.parti)], [x(3, 1), {}]);
      await denge();
    });

    test(`T23 (${rota}): serbest gidip firmadayken şartlı olan parça da döner`, async () => {
      const f = await firma();
      const e = await uretilen({ rota, firma: f }, 3, 0);
      await gonder(e, 3);
      await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'sartli', 1, true);
      await olur(donus(e, 1));
      assert.deepEqual(await yerde(e, { firma: f }, e.parti), x(1, 1));
      await olur(donus(e, 2));
      assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { tur: 'karantina' }, e.parti)], [{}, { karar_bekliyor: 3 * birim }]);
      await denge();
    });

    test(`T24 (${rota}): firmadayken şartlı olan parçanın gidişi düzeltilince bugünkü kalitesiyle döner, sonraki düzeltme onu yeniden aramaz`, async () => {
      const f = await firma();
      const e = await uretilen({ rota, firma: f }, 3, 0);
      const [, g] = await gonder(e, 3);
      const yolda = await firmaKonumu(f, 'yolda');
      await cevir(e, yolda, 'serbest', 'sartli', 2, true);
      await olur(duzelt(e, g, 1));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [x(1, 1), x(0, 1)]);
      await olur(duzelt(e, g, 0));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [x(1, 2), {}]);
      await denge();
    });
  }

  test('T24: iki lotla giden parçada kalitesi değişip dönen miktar kendi lotundan düşülür; sonraki düzeltme öteki lotu döndürür', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, ikiLot: true }, 3, 0);
    const [, g] = await gonder(e, 3);
    assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { firma: f })], [{ serbest: 5 }, { serbest: 7.5 }]);
    await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'sartli', 1, true);
    await olur(duzelt(e, g, 1));
    assert.deepEqual([await yerde(e, { firma: f }, e.parti), await yerde(e, { firma: f })], [{}, { serbest: 2.5 }]);
    await olur(duzelt(e, g, 0));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ serbest: 5, sartli: 2.5 }, {}]);
    await denge();
  });

  test('T23: eksik gitmiş emir, aynı lotta kalitesi değişen başka emrin parçasını döndüremez', async () => {
    const f = await firma();
    const a = await uretilen({ firma: f }, 3, 0);
    const b = await uretilen({ firma: f, ist: a.ist, parti: a.parti }, 1, 0, { karar_bekliyor: 1 });
    assert.deepEqual([(await gonder(a, 3))[0], (await gonder(b, 2))[0]], [0, 1]);
    await cevir(a, await firmaKonumu(f, 'yolda'), 'serbest', 'sartli', 1, true);
    await olur(donus(b, 2));
    assert.deepEqual(await yerde(a, { firma: f }), { serbest: 5, sartli: 2.5 }, 'B yalnız kendi gönderdiği 1 adedi alır');
    await olur(donus(a, 3));
    assert.deepEqual([await yerde(a, { firma: f }), await yerde(a, { tur: 'karantina' })], [{}, { karar_bekliyor: 10 }]);
    await denge();
  });

  test('T24: düzeltme aynı lotta başka emrin firmadaki şartlı parçasını almaz; emrin kalitesi değişen kendi parçasını döndürür', async () => {
    const f = await firma();
    const a = await uretilen({ firma: f }, 1, 0);
    const b = await uretilen({ firma: f, ist: a.ist, parti: a.parti }, 0, 2);
    const [, g] = await gonder(a, 1);
    await gonder(b, 2);
    await cevir(a, await firmaKonumu(f, 'yolda'), 'serbest', 'red', 1);
    await olur(duzelt(a, g, 0));
    assert.deepEqual([await istasyonda(a), await yerde(a, { firma: f })], [{ red: 2.5 }, { sartli: 5 }]);
    await olur(donus(b, 2));
    assert.deepEqual(await yerde(b, { firma: f }), {});
    await denge();
  });

  test('T12 ek: şartlı parçası taşınmadan yazılmış eski gidiş sıfıra düzeltilip yeniden yazılınca parça da gider', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 0, { karar_bekliyor: 1 });
    const [eksik, g] = await gonder(e, 4);
    assert.deepEqual([eksik, await yerde(e, { firma: f })], [1, { serbest: 7.5 }]);
    await cevir(e, e.ist.konum, 'karar_bekliyor', 'sartli', 1);
    await olur(duzelt(e, g, 0));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [DORT, {}]);
    assert.equal((await gonder(e, 4))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{}, DORT]);
    await denge();
  });

  test('T19: bir kalite tam adet tutmazsa firmaya gidişin miktarı kadar geçer, eksik adet toplamdan sayılır', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 1);
    // Serbest satır 7,5'ten 6'ya (2,4 adet) iner; kalanı karar bekler.
    await cevir(e, e.ist.konum, 'serbest', 'karar_bekliyor', 0.6);
    assert.equal((await gonder(e, 3))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 1, karar_bekliyor: 1.5 }, { serbest: 6, sartli: 1.5 }]);
    assert.equal((await gonder(e, 1))[0], 1, 'kalan 1 bir adet etmez');
    await denge();
  });

  test('T20: onaylı aşımda şartlı parça da gider, yalnız sayılmamış adet eksiye düşer', async () => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.elle-engel-fason-gidis-asimi', '\"uyar\"', $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [kisiler.get('yonetici')]);
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 1);
    assert.equal((await gonder(e, 5, { engelOnayi: true }))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ serbest: -2.5 }, { serbest: 10, sartli: 2.5 }]);
    await denge(1);
  });

  test('T21: yoldaki teslime ayrılmış şartlı parça gitmez', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 1);
    const g = await istek('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar: '2.5', statuId: e.statu, partiId: e.parti, kaliteDurumu: 'sartli', kaynak: { konumId: e.ist.konum }, hedef: { konumId: await oda() }, uretimEmriId: e.id,
      kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await gonder(e, 4))[0], 1);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 2.5 }, { serbest: 7.5 }]);
    await denge();
  });

  test('T7 ek: dış kontrollü rotada fasondan dönüp rafa kaldırılan şartlı parça sıradaki fasona gider', async () => {
    const [f, f2] = [await firma(), await firma()];
    const e = await uretilen({ rota: 'girdisiz', firma: f, ikinciFirma: f2, model: 'rota' }, 3, 1);
    await gonder(e, 4);
    await olur(donus(e, 4));
    assert.deepEqual(await yerde(e, { tur: 'kabul' }, e.parti), DORT_URUN);
    const raf = await oda();
    for (const kalite of ['serbest', 'sartli'] as const) {
      const b = (await o().vt.tek<{ id: number; m: string }>(
        "SELECT b.id, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.tur = 'kabul' AND b.parti_id = $1 AND b.kalite_durumu = $2 AND b.miktar > 0", [e.parti, kalite]))!;
      await olur(istek('yonetici', 'POST', '/stok/rafa-yerlestir', { bakiyeId: b.id, hedefKonumId: raf, miktar: b.m }));
    }
    assert.deepEqual([await yerde(e, { tur: 'kabul' }, e.parti), await yerde(e, { konum: raf })], [{}, DORT_URUN]);
    assert.equal((await gonder(e, 4, {}, e.op30))[0], 0);
    assert.deepEqual([await yerde(e, { konum: raf }), await yerde(e, { firma: f2 }, e.parti)], [{}, DORT_URUN]);
    await denge();
  });

  test('T4 ek: satın alma lotunda hiçbir emre yazılmamış şartlı parça da gider', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 0);
    await cevir(e, e.ist.konum, 'serbest', 'sartli', 1, true);
    assert.equal((await gonder(e, 3))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{}, { serbest: 5, sartli: 2.5 }]);
    await denge();
  });

  test('T24 ek: firmaya varmış parçanın kalitesi değişince de gidiş düzeltmesi onu bugünkü kalitesiyle döndürür', async () => {
    const f = await firma();
    await ekle("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2) RETURNING id", [`ORN Nokta ${String(f)}`, f]);
    const e = await uretilen({ firma: f }, 3, 0);
    const [, g] = await gonder(e, 3);
    const is = await ekle("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1 AND is_id IS NOT NULL", [e.id]);
    const bugun = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
    await olur(istek('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/durum`, { durum: 'tamamlandi', tarih: bugun, not: null }));
    await cevir(e, await firmaKonumu(f, 'fason'), 'serbest', 'sartli', 3, true);
    assert.deepEqual(await yerde(e, { firma: f, tur: 'fason' }), { sartli: 7.5 });
    await olur(duzelt(e, g, 2));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 2.5 }, { sartli: 5 }]);
    await denge();
  });

  test('T5a ek: ikinci fasonun görevi yalnız kendi dönüşündeki şartlı adedi yazar', async () => {
    const [f, f2] = [await firma(), await firma()];
    const e = await uretilen({ rota: 'girdisiz', firma: f, ikinciFirma: f2, model: 'karantina' }, 3, 1);
    const metin = '4 adet karantinada, kalite kararı bekliyor. 1 adedi şartlı kabulle gitmişti.';
    await gonder(e, 4);
    await olur(donus(e, 4));
    assert.equal(await gorevMetni(e), metin);
    await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { serbest: 3, sartli: 1 }));
    assert.equal((await gonder(e, 4, {}, e.op30))[0], 0);
    assert.deepEqual(await yerde(e, { firma: f2 }, e.parti), DORT_URUN);
    await olur(donus(e, 4, e.malzeme, e.op30));
    assert.equal(await gorevMetni(e), metin);
    await denge();
  });

  test('T22: şartlı parça yokken gidiş, düzeltme, dönüş ve hurdanın hareketleri serbest satırdan tek tek yazılır', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 4, 0);
    const taban = await ekle('SELECT max(id)::int AS id FROM stok_hareketi');
    const [, g] = await gonder(e, 4);
    await olur(duzelt(e, g, 3));
    await olur(donus(e, 2));
    const l = await o().vt.sorgu<{ tur: string; m: string; kk: string | null; hk: string | null }>(
      'SELECT tur, miktar::text AS m, kaynak_kalite_durumu AS kk, hedef_kalite_durumu AS hk FROM stok_hareketi WHERE id > $1 AND malzeme_id = $2 ORDER BY id', [taban, hm]);
    assert.deepEqual(l.map((x) => [x.tur, Number(x.m), x.kk, x.hk]), [
      ['transfer', 10, 'serbest', 'serbest'], ['transfer', 2.5, 'serbest', 'serbest'], ['transfer', 5, 'serbest', 'karar_bekliyor'], ['transfer', 5, 'karar_bekliyor', 'karar_bekliyor'],
    ]);
    await denge();
  });

  // 4844: gidiş kaydı istasyonda parça yetmeyince taşınandan fazla yazılır. Düzeltme önce o taşınmamış adedi düşürür.
  // Girdili rotada gitmeyen parça istasyonda karar bekler; girdisiz rotada her kalite gittiği için parça stoğa hiç girmemiştir.
  const eksikGiden = async (g: Partial<EmirGirdisi> & { firma: number }, serbest = 3, sartli = 0): Promise<[Emir, number]> => {
    const e = g.rota === 'girdisiz' ? await uretilen({ ...g, stoksuz: 1 }, serbest, sartli) : await uretilen(g, serbest, sartli, { karar_bekliyor: 1 });
    const [eksik, h] = await gonder(e, serbest + sartli + 1);
    assert.equal(eksik, 1);
    return [e, h];
  };
  // Eski kayıtlar değişmez tabloda ancak tetikleyici kapatılarak kurulur.
  const degistir = async (tablo: string, sql: string, p: readonly unknown[]): Promise<void> => {
    await o().sahip.sorgu(`ALTER TABLE ${tablo} DISABLE TRIGGER ${tablo}_degismez`);
    try { await o().sahip.sorgu(sql, [...p]); } finally { await o().sahip.sorgu(`ALTER TABLE ${tablo} ENABLE TRIGGER ${tablo}_degismez`); }
  };
  const etiketsiz = (hareketId: number): Promise<void> => degistir('stok_hareketi', "UPDATE stok_hareketi SET aciklama = regexp_replace(aciklama, ' · gidis [0-9]+$', '') WHERE aciklama LIKE '%· gidis ' || $1::text", [String(hareketId)]);
  const hareketSayisi = (): Promise<number> => ekle('SELECT count(*)::int AS id FROM stok_hareketi');
  const kayit = (hareketId: number): Promise<number> => ekle('SELECT sum(adet)::int AS id FROM uretim_emirleri_fason_hareketi WHERE id = $1 OR ters_hareket_id = $1', [hareketId]);
  for (const rota of ['girdili', 'girdisiz'] as const) {
    const birim = rota === 'girdili' ? 2.5 : 1;
    const firmada = (serbest: number) => (serbest > 0 ? { serbest: serbest * birim } : {});

    test(`4844 T1, T13 (${rota}): yalnız taşınmamış adet düzeltilince parça yerinden oynamaz; eksik adet yeni gidişle tamamlanır ve hepsi döner`, async () => {
      const f = await firma();
      const [e, g] = await eksikGiden({ rota, firma: f });
      const once = await hareketSayisi();
      await olur(duzelt(e, g, 3));
      assert.deepEqual([await kayit(g), await hareketSayisi() - once, await yerde(e, { firma: f }, e.parti)], [3, 0, firmada(3)]);
      if (rota === 'girdisiz') await urunGir(e, 1); else await cevir(e, e.ist.konum, 'karar_bekliyor', 'sartli', 1);
      assert.equal((await gonder(e, 1))[0], 0);
      await olur(donus(e, 4));
      assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f }, e.parti), await yerde(e, { tur: 'karantina' }, e.parti)], [{}, {}, { karar_bekliyor: 4 * birim }]);
      await denge();
    });

    test(`4844 T2, T5 (${rota}): taşınmamış adet bitince parça döner; art arda düzeltmede taşınan bir kez geri gelir`, async () => {
      const f = await firma();
      const [e, g] = await eksikGiden({ rota, firma: f });
      const [e2, g2] = await eksikGiden({ rota, firma: f });
      const bekleyen = rota === 'girdisiz' ? {} : { karar_bekliyor: birim };
      await olur(duzelt(e2, g2, 2));
      assert.deepEqual([await istasyonda(e2), await yerde(e2, { firma: f }, e2.parti)], [{ serbest: birim, ...bekleyen }, firmada(2)], 'tek adımda 4 -> 2');
      for (const [net, donen] of [[3, 0], [2, 1], [0, 3]] as const) {
        await olur(duzelt(e, g, net));
        assert.deepEqual([await kayit(g), await istasyonda(e), await yerde(e, { firma: f }, e.parti)], [net, { ...firmada(donen), ...bekleyen }, firmada(3 - donen)], `net ${String(net)}`);
      }
      await denge();
    });
  }

  test('4844 T2: şartlı da gitmişse taşınmamış adetten sonra önce şartlı döner', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f }, 2, 1);
    await olur(duzelt(e, g, 2));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 2.5, karar_bekliyor: 2.5 }, { serbest: 5 }]);
    await denge();
  });

  test('4844 T3, T16: firmadan dönen parçadan sonra da düzeltilir; firmada kalan kadar geri gelir, satır eksiye inmez', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f });
    await olur(donus(e, 3));
    const once = await hareketSayisi();
    await olur(duzelt(e, g, 3));
    assert.deepEqual([await kayit(g), await hareketSayisi() - once, await yerde(e, { firma: f })], [3, 0, {}]);
    await cevir(e, e.ist.konum, 'karar_bekliyor', 'serbest', 1);
    assert.equal((await gonder(e, 1))[0], 0);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{}, { serbest: 2.5 }]);
    const [k, gk] = await eksikGiden({ firma: f, gkksiz: true });
    await muayene(k, 2);
    await olur(donus(k, 2));
    await olur(duzelt(k, gk, 2));
    assert.deepEqual([await istasyonda(k), await yerde(k, { firma: f }, k.parti)], [{ serbest: 2.5, karar_bekliyor: 2.5 }, {}]);
    await denge();
  });

  test('4844 T4, T6, T9: taşınan kayda eşitse, onaylı eksiyle gitmişse ya da firmada hurda varsa düzeltilen adet bugünkü gibi döner', async () => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.elle-engel-fason-gidis-asimi', '\"uyar\"', $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [kisiler.get('yonetici')]);
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 0);
    const [eksik, g] = await gonder(e, 4, { engelOnayi: true });
    assert.deepEqual([eksik, await istasyonda(e), await yerde(e, { firma: f })], [0, { serbest: -2.5 }, { serbest: 10 }]);
    await olur(duzelt(e, g, 3));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{}, { serbest: 7.5 }], 'istasyonun toplamı kapanır');
    const f2 = await firma();
    const h = await uretilen({ firma: f, ikinciFirma: f2, gkksiz: true }, 4, 0);
    const [, gh] = await gonder(h, 4);
    await olur(istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: h.op20, saglamAdet: 0, hurdaAdet: 1 }));
    await olur(duzelt(h, gh, 3));
    assert.deepEqual([await istasyonda(h), await yerde(h, { firma: f }, h.parti)], [{ serbest: 2.5 }, { serbest: 5 }], 'hurda geri gelecek adedi değiştirmez');
    // Eksi lotsuz satırdadır, parça lotuyla döner; ikisi istasyonda ayrı satır kalır.
    await denge(1);
  });

  test('4844 T7: etiketsiz eski gidişin taşınmamış adedi de önce düşer; taşımanın gidişi bilinemiyorsa durur', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f });
    await etiketsiz(g);
    await olur(duzelt(e, g, 3));
    assert.deepEqual([await yerde(e, { firma: f }), await kayit(g)], [{ serbest: 7.5 }, 3]);
    await olur(duzelt(e, g, 2));
    assert.deepEqual(await yerde(e, { firma: f }), { serbest: 5 });
    await degistir('stok_hareket_fisi', `UPDATE stok_hareket_fisi f SET islem_kimligi = (f.islem_kimligi::text::bigint + 1000000)::text::xid8 FROM stok_hareket_fisi_satiri hs JOIN stok_hareketi h ON h.id = hs.hareket_id
      WHERE hs.fis_id = f.id AND h.uretim_emri_id = $1 AND h.tur = 'transfer'`, [e.id]);
    const r = await duzelt(e, g, 1);
    assert.deepEqual([r.durum, r.govde.mesaj, await kayit(g)], [409, FASON_TERS_LOT_YOK, 2]);
    await denge();
  });

  test('4844: eski düzeltmede taşınmamış adet yerine parça geri gelmişse sonraki düzeltme yeniden parça getirmez', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 0);
    const [, g] = await gonder(e, 3);
    await olur(duzelt(e, g, 2));
    // Eski hâl: kayıt 4, taşınan 3; 3'e düzeltilince bir parça geri gelmiş: kayıt 3, firmada 2.
    await degistir('uretim_emirleri_fason_hareketi', 'UPDATE uretim_emirleri_fason_hareketi SET adet = 4 WHERE id = $1', [g]);
    await olur(duzelt(e, g, 2));
    assert.deepEqual([await kayit(g), await istasyonda(e), await yerde(e, { firma: f })], [2, { serbest: 2.5 }, { serbest: 5 }]);
    await denge();
  });

  test('4844 T10: eksik gitmiş parçanın kalitesi firmadayken değiştiyse bugünkü kalitesiyle ve yalnız fazlası döner', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f });
    await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'sartli', 3, true);
    await olur(duzelt(e, g, 3));
    assert.deepEqual(await yerde(e, { firma: f }), { sartli: 7.5 });
    await olur(duzelt(e, g, 2));
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ sartli: 2.5, karar_bekliyor: 2.5 }, { sartli: 5 }]);
    await denge();
  });

  test('4844 T11: hiç taşınmamış gidiş sıfıra düzeltilir; firmadaki başka emrin aynı kartına dokunulmaz', async () => {
    const f = await firma();
    const a = await uretilen({ firma: f }, 2, 0);
    await etiketsiz((await gonder(a, 2))[1]);
    const b = await uretilen({ firma: f, ist: a.ist, parti: a.parti }, 0, 0, { karar_bekliyor: 4 });
    const [eksik, g] = await gonder(b, 4);
    const once = await hareketSayisi();
    await olur(duzelt(b, g, 0));
    assert.deepEqual([eksik, await kayit(g), await hareketSayisi() - once, await yerde(a, { firma: f })], [4, 0, 0, { serbest: 5 }]);
    await denge();
  });

  test('4844 T12: aynı emrin iki gidişinden yalnız düzeltilenin taşınanına bakılır', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f }, 3, 0, { karar_bekliyor: 3 });
    const [eksik, ilk] = await gonder(e, 4);
    await cevir(e, e.ist.konum, 'karar_bekliyor', 'serbest', 2);
    const [tam, ikinci] = await gonder(e, 2);
    assert.deepEqual([eksik, tam, await yerde(e, { firma: f })], [1, 0, { serbest: 12.5 }]);
    await olur(duzelt(e, ilk, 3));
    assert.deepEqual(await yerde(e, { firma: f }), { serbest: 12.5 });
    await olur(duzelt(e, ikinci, 0));
    assert.deepEqual([await yerde(e, { firma: f }), await kayit(ilk)], [{ serbest: 7.5 }, 3]);
    await denge();
  });

  test('4844 T17: aynı gidişe eşzamanlı iki düzeltme ve eşzamanlı dönüş taşınandan fazlasını geri getirmez', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f });
    const l = await Promise.all([duzelt(e, g, 2), duzelt(e, g, 1)]);
    assert.ok(l.some((r) => r.durum === 200), JSON.stringify(l));
    const net = await kayit(g);
    assert.deepEqual([await istasyonda(e), await yerde(e, { firma: f })], [{ serbest: (3 - net) * 2.5, karar_bekliyor: 2.5 }, { serbest: net * 2.5 }]);
    const [y, gy] = await eksikGiden({ firma: f, parti: e.parti, ist: e.ist });
    const [d, k] = await Promise.all([donus(y, 3), duzelt(y, gy, 3)]);
    assert.deepEqual([d.durum, k.durum, await yerde(e, { firma: f })], [200, 200, { serbest: net * 2.5 }], JSON.stringify([d.govde, k.govde]));
    await denge();
  });

  test('4844 T18: dönecek parça yoksa döneceği yer sorulmaz; varsa bugünkü gibi sorulur', async () => {
    const f = await firma();
    const [e, g] = await eksikGiden({ firma: f });
    await o().sahip.sorgu("UPDATE stok_konum SET istasyon_id = NULL, tur = 'uretim_cikisi' WHERE id = $1", [e.ist.konum]);
    await olur(duzelt(e, g, 3));
    const r = await duzelt(e, g, 2);
    assert.deepEqual([r.durum, await kayit(g), await yerde(e, { firma: f })], [400, 3, { serbest: 7.5 }]);
  });

  // 4825: firmadaki parça kalitesine bakılmadan sayılır; red parça karantinaya red döner, yeni karar beklemez. GKK'lı fasonun iki düzeni:
  // 'karantina' (karar fason adımının kendisinde) ve 'eski' (arkasında ayrı GKK adımı).
  type Adim = { durum: string; saglam: number | null; kabul: number | null };
  const ADIM_SECIMI = 'SELECT durum, saglam_adet AS saglam, gkk_kabul_adet AS kabul FROM uretim_emirleri_is_emri WHERE';
  const adimi = async (isEmriId: number): Promise<Adim> => (await o().vt.tek<Adim>(`${ADIM_SECIMI} id = $1`, [isEmriId]))!;
  const gkkAdimi = async (e: Emir): Promise<Adim> => (await o().vt.tek<Adim>(`${ADIM_SECIMI} uretim_emri_id = $1 AND ek_aciklama = 'Otomatik GKK'`, [e.id]))!;
  const donenler = async (e: Emir): Promise<number[]> => Object.values((await o().vt.tek<{ adet: number; hurda: number }>(
    "SELECT COALESCE(sum(adet), 0)::int AS adet, COALESCE(sum(hurda_adet), 0)::int AS hurda FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [e.op20]))!);
  const acikGorev = (e: Emir): Promise<number> => ekle(
    "SELECT count(*)::int AS id FROM bildirim_kaydi WHERE tur = 'stok.fason-gkk-bekliyor' AND yapildi IS NULL AND strpos(baslik, (SELECT emir_no FROM uretim_emri WHERE id = $1) || ' · OP') > 0", [e.id]);
  const tamamla = (e: Emir) => istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.op20)}/fason-tamamla`, {});
  const karar = (e: Emir, g: { serbest?: number; sartli?: number; red?: number }, isEmriId = e.op20) => istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(isEmriId)}/karar`, g);
  const ozet = async (e: Emir) => (await istek<{ bekleyenAdet: number; serbest: number; red: number; redDonen: number; ncrSerbest: number }>('kalite', 'GET', `/kalite-merkezi/giris/fason/${String(e.op20)}/ozet`)).govde;
  const donusUyarilari = async (c: ReturnType<typeof donus>): Promise<string[]> => { const x = await c; assert.equal(x.durum, 200, JSON.stringify(x.govde)); return (x.govde as { uyarilar?: string[] }).uyarilar ?? []; };
  const lotNo = async (e: Emir): Promise<string> => (await o().vt.tek<{ no: string }>('SELECT lot_no AS no FROM stok_parti WHERE id = $1', [e.parti]))!.no;
  const ncrAc = async (e: Emir, adet: number): Promise<(konumId?: number, serbestAdet?: number) => Promise<Cevap<{ uyari?: string | null }>>> => {
    const [kimlik, lot] = [`orn-sf-ncr-${String(sira += 1)}`, await lotNo(e)];
    const govde = { no: kimlik, durum: 'Açık', emir: '', lot, miktar: String(adet * e.birim) };
    const c = await istek<{ surum: number }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (konumId, serbestAdet) => istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, {
      govde: { ...govde, durum: 'Kapalı', mrb: 'Olduğu gibi kullan' }, surum: c.govde.surum, ...(konumId === undefined ? {} : { karantinaHedefKonumId: konumId }),
      ...(serbestAdet === undefined ? {} : { serbestMiktarlar: [{ partiId: e.parti, miktar: String(serbestAdet * e.birim) }] }),
    });
  };
  for (const rota of ['girdili', 'girdisiz'] as const) {
    const birim = rota === 'girdili' ? 2.5 : 1;
    const x = (l: Partial<Record<KaliteDurumu, number>>) => Object.fromEntries(Object.entries(l).map(([k, n]) => [k, n * birim]));
    // `adet` serbest gider (lotta başka parça kalmaz), sonra firmadayken verilen adetlerin kalitesi değişir.
    const giden = async (f: number, adet: number, firmada: Partial<Record<KaliteDurumu, number>>, g: Partial<EmirGirdisi> & { eski?: true } = {}): Promise<Emir> => {
      const { eski, ...ek } = g;
      const e = await uretilen({ rota, firma: f, lotAdedi: adet, ...(eski ? {} : { model: 'karantina' as const }), ...ek }, adet, 0);
      await gonder(e, adet);
      for (const [k, n] of Object.entries(firmada) as [KaliteDurumu, number][]) await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', k, n);
      return e;
    };
    const firmadaki = (e: Emir, f: number) => yerde(e, { firma: f }, e.parti);
    const karantinada = (e: Emir) => yerde(e, { tur: 'karantina' }, e.parti);

    test(`4825 T1, T7 (${rota}): firmadayken red olan parça karantinaya red döner, karar yalnız ötekileri bekler; kabul verilince adım kapanır`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { red: 2 });
      assert.deepEqual(await donusUyarilari(donus(e, 5)), ["Dönen parçanın 2 adedi red: karantinaya red girdi. Kararı Kalite Merkezi'ndeki uygunsuzluk kaydındadır."]);
      assert.deepEqual([await donenler(e), await firmadaki(e, f), await karantinada(e)], [[5, 0], {}, x({ karar_bekliyor: 3, red: 2 })]);
      assert.equal(await gorevMetni(e), '3 adet karantinada, kalite kararı bekliyor.');
      const o1 = await ozet(e);
      assert.deepEqual([o1.bekleyenAdet, o1.red, o1.redDonen, o1.ncrSerbest], [3, 0, 2, 0], 'red dönen GKK reddi değildir');
      const bekleyenler = await istek<{ fason: { fasonIsEmriId: number; gelenAdet: number; bekleyenAdet: number; redDonenAdet: number }[] }>('kalite', 'GET', '/kalite-merkezi/giris/bekleyenler');
      assert.deepEqual(bekleyenler.govde.fason.filter((l) => l.fasonIsEmriId === e.op20).map((l) => [l.gelenAdet, l.bekleyenAdet, l.redDonenAdet]), [[3, 3, 2]]);
      assert.equal((await tamamla(e)).durum, 409);
      assert.equal((await karar(e, { serbest: 4 })).durum, 400, 'red dönen için karar verilmez');
      await olur(karar(e, { serbest: 3 }));
      assert.deepEqual([await adimi(e.op20), await acikGorev(e), await yerde(e, { tur: 'kabul' }, e.parti), await karantinada(e)], [{ durum: 'tamam', saglam: 3, kabul: 3 }, 0, x({ serbest: 3 }), x({ red: 2 })]);
      await denge();
    });

    test(`4825 T3, T6 (${rota}): hepsi red dönünce GKK görevi açılmaz, adım sağlamsız kapanır`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { red: 5 });
      assert.equal((await donusUyarilari(donus(e, 5))).length, 1);
      assert.deepEqual([await donenler(e), await karantinada(e), await gorevMetni(e), await adimi(e.op20)], [[5, 0], x({ red: 5 }), '', { durum: 'tamam', saglam: 0, kabul: 0 }]);
      // Arkasında ayrı GKK adımı olan fason: karar bekleyen olmayınca fasonun tamamlanması GKK adımını da kapatır.
      const y = await giden(f, 5, { red: 5 }, { eski: true });
      await donusUyarilari(donus(y, 5));
      await olur(tamamla(y));
      assert.deepEqual([await adimi(y.op20).then((a) => a.durum), await gkkAdimi(y)], ['tamam', { durum: 'tamam', saglam: 0, kabul: null }]);
      await denge();
    });

    test(`4825 T4, T22 (${rota}): kısmi dönüşte en iyi kalite önce döner; kalan firmada görünür`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { sartli: 1, karar_bekliyor: 1, red: 2 });
      await donusUyarilari(donus(e, 2));
      assert.deepEqual([await firmadaki(e, f), await karantinada(e)], [x({ karar_bekliyor: 1, red: 2 }), x({ karar_bekliyor: 2 })]);
      await donusUyarilari(donus(e, 2));
      assert.deepEqual([await firmadaki(e, f), await karantinada(e)], [x({ red: 1 }), x({ karar_bekliyor: 3, red: 1 })]);
      await donusUyarilari(donus(e, 1));
      assert.deepEqual([await firmadaki(e, f), await karantinada(e), await donenler(e)], [{}, x({ karar_bekliyor: 3, red: 2 }), [5, 0]]);
      const c = await donus(e, 1);
      assert.deepEqual([c.durum, c.govde.mesaj], [400, 'Bu işin firmaya giden parçalarının hepsi döndü; firmada dönecek parça kalmadı.']);
      await denge();
    });

    for (const [kotu, kotuYer] of [['red', 'yolda'], ['red', 'fason'], ['sartli', 'fason']] as const) test(`4825 T5 (${rota}): bir konumdaki ${kotu} (${kotuYer}), öteki konumdaki serbestten önce dönmez`, async () => {
      const f = await firma();
      await ekle("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2) RETURNING id", [`ORN Nokta ${String(f)}`, f]);
      const e = await uretilen({ rota, firma: f, gkksiz: true }, 2, 0);
      await gonder(e, 1);
      const is = await ekle("SELECT is_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'fason' AND uretim_emri_id = $1 AND is_id IS NOT NULL", [e.id]);
      const bugun = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
      await olur(istek('yonetici', 'POST', `/sevkiyat/isler/${String(is)}/durum`, { durum: 'tamamlandi', tarih: bugun, not: null }));
      await gonder(e, 1);
      await cevir(e, await firmaKonumu(f, kotuYer), 'serbest', kotu, 1);
      await muayene(e, 2);
      assert.deepEqual([await yerde(e, { firma: f, tur: 'yolda' }, e.parti), await yerde(e, { firma: f, tur: 'fason' }, e.parti)], [x({ [kotuYer === 'yolda' ? kotu : 'serbest']: 1 }), x({ [kotuYer === 'fason' ? kotu : 'serbest']: 1 })]);
      await donusUyarilari(donus(e, 1));
      assert.deepEqual([await firmadaki(e, f), await yerde(e, { tur: 'kabul' }, e.parti)], [x({ [kotu]: 1 }), x({ serbest: 1 })]);
      await denge();
    });

    test(`4825 T8 (${rota}): döndükten sonra karantinada red olan parça da karar beklemez; sıra farkı sonucu değiştirmez`, async () => {
      for (const once of ['ncr', 'karar'] as const) {
        const f = await firma();
        const e = await giden(f, 5, {});
        await donusUyarilari(donus(e, 5));
        if (once === 'karar') await olur(karar(e, { serbest: 3 }));
        await ncrAc(e, 5);
        // Uygunsuzluk miktarı lotun ilk bulunan satırlarından düşer; karar önce verildiyse yalnız karar bekleyen 2 adet kalmıştır.
        const k = await karantinada(e);
        assert.deepEqual([k.karar_bekliyor ?? 0, await acikGorev(e)], [0, 0], once);
        assert.deepEqual(await adimi(e.op20), once === 'ncr' ? { durum: 'tamam', saglam: 0, kabul: 0 } : { durum: 'tamam', saglam: 3, kabul: 3 }, once);
      }
      await denge();
    });

    test(`4825 T9 (${rota}): GKK'sız dönüşte red parça kabule değil karantinaya girer; karantina yoksa hiçbir şey yazılmaz`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { red: 2 }, { eski: true, gkksiz: true });
      await muayene(e, 5);
      const kutular = (await o().sahip.sorgu<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'karantina'")).map((k) => k.id);
      await o().sahip.sorgu("UPDATE stok_konum SET tur = 'depo_zemini' WHERE id = ANY($1::int[])", [kutular]);
      try {
        const c = await donus(e, 5);
        assert.deepEqual([c.durum === 200, await donenler(e), await firmadaki(e, f)], [false, [0, 0], x({ serbest: 3, red: 2 })], JSON.stringify(c.govde));
        assert.match(c.govde.mesaj ?? '', /arantina/);
      } finally { await o().sahip.sorgu("UPDATE stok_konum SET tur = 'karantina' WHERE id = ANY($1::int[])", [kutular]); }
      assert.deepEqual(await donusUyarilari(donus(e, 2)), ['Firmada 2 adet red parça daha var; gelenlerin içindeyse ayırın.']);
      assert.equal((await donusUyarilari(donus(e, 3))).length, 1);
      assert.deepEqual([await yerde(e, { tur: 'kabul' }, e.parti), await karantinada(e), await adimi(e.op20).then((a) => a.kabul), await acikGorev(e)], [x({ serbest: 3 }), x({ red: 2 }), 3, 0]);
      await olur(tamamla(e));
      assert.deepEqual(await adimi(e.op20), { durum: 'tamam', saglam: 3, kabul: 3 });
      await denge();
    });

    test(`4825 T10 (${rota}): kaynağında muayenede hasar ve red ayrı sayılır`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { red: 2 }, { eski: true, gkksiz: true });
      await muayene(e, 5);
      const c = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: e.malzeme, miktar: '4', siparisSatirId: await hizmetSiparisi(), fasonIsi: { isEmriId: e.op20, hasarAdet: 1 } }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([await donenler(e), await firmadaki(e, f), await yerde(e, { tur: 'kabul' }, e.parti), await karantinada(e)], [[4, 1], {}, x({ serbest: 2 }), x({ red: 2 })]);
      await olur(tamamla(e));
      assert.deepEqual(await adimi(e.op20), { durum: 'tamam', saglam: 2, kabul: 2 });
      await denge();
    });

    test(`4825 T12, T23 (${rota}): red dönen parça uygunsuzluk "kullan" diye kapanınca kabulde serbesttir ve adımın sağlamına sayılır; kapanmış adıma eklenmez`, async () => {
      const f = await firma();
      const e = await giden(f, 5, {});
      const kapat = await ncrAc(e, 2);
      assert.deepEqual(await firmadaki(e, f), x({ serbest: 3, red: 2 }));
      await donusUyarilari(donus(e, 5));
      const c = await kapat();
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.match(JSON.stringify(c.govde), /giriş kontrolü \(GKK\) yapılmamıştı/);
      assert.deepEqual([await firmadaki(e, f), await karantinada(e), await yerde(e, { tur: 'kabul' }, e.parti)], [{}, x({ karar_bekliyor: 3 }), x({ serbest: 2 })]);
      const oz = await ozet(e);
      assert.deepEqual([oz.bekleyenAdet, oz.serbest, oz.ncrSerbest, (await adimi(e.op20)).kabul], [3, 0, 2, 2], 'uygunsuzluk kararı GKK kabulü sayılmaz');
      await olur(karar(e, { serbest: 2, red: 1 }));
      assert.deepEqual(await adimi(e.op20), { durum: 'tamam', saglam: 4, kabul: 4 });

      // Adım kapandıktan sonra serbest kalan parça stokta serbesttir, adımın sağlamı değişmez.
      const y = await giden(f, 3, {});
      const kapatY = await ncrAc(y, 1);
      await donusUyarilari(donus(y, 3));
      await olur(karar(y, { serbest: 2 }));
      assert.deepEqual(await adimi(y.op20), { durum: 'tamam', saglam: 2, kabul: 2 });
      await olur(kapatY());
      assert.deepEqual([await adimi(y.op20), await karantinada(y), await yerde(y, { tur: 'kabul' }, y.parti)], [{ durum: 'tamam', saglam: 2, kabul: 2 }, {}, x({ serbest: 3 })]);
      await denge();
    });

    test(`4825 T12b (${rota}): miktarla kapanışta yalnız yazılan adet çıkar; seçilen konum geçer`, async () => {
      const f = await firma();
      const e = await giden(f, 4, {});
      const kapat = await ncrAc(e, 3);
      await donusUyarilari(donus(e, 4));
      const raf = await oda();
      await olur(kapat(raf, 2));
      assert.deepEqual([await yerde(e, { konum: raf }, e.parti), await karantinada(e), (await adimi(e.op20)).kabul], [x({ serbest: 2 }), x({ karar_bekliyor: 1, red: 1 }), 2]);
      await olur(karar(e, { serbest: 1 }));
      assert.deepEqual(await adimi(e.op20), { durum: 'tamam', saglam: 3, kabul: 3 });
      await denge();
    });

    test(`4825 T13 (${rota}): uygunsuzluk parça firmadayken kapanınca dönüş olağan karar bekler`, async () => {
      const f = await firma();
      const e = await giden(f, 3, {});
      const kapat = await ncrAc(e, 2);
      await olur(kapat());
      assert.deepEqual(await firmadaki(e, f), x({ serbest: 3 }));
      assert.deepEqual(await donusUyarilari(donus(e, 3)), []);
      assert.deepEqual([await karantinada(e), (await ozet(e)).ncrSerbest], [x({ karar_bekliyor: 3 }), 0]);
      await denge();
    });

    test(`4825 T17, T19 (${rota}): aktarımda kalite korunur, hurda en iyi kaliteden düşer; ikinci firmadan red döner`, async () => {
      const [f, f2] = [await firma(), await firma()];
      const e = await giden(f, 5, { sartli: 1, karar_bekliyor: 1, red: 2 }, { eski: true, gkksiz: true, ikinciFirma: f2 });
      const aktar = (saglamAdet: number, hurdaAdet: number) => olur(istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: e.op20, saglamAdet, hurdaAdet }));
      await aktar(1, 2);
      assert.deepEqual([await firmadaki(e, f), await firmadaki(e, f2)], [x({ red: 2 }), x({ serbest: 1 })]);
      await aktar(2, 0);
      assert.deepEqual([await firmadaki(e, f), await firmadaki(e, f2)], [{}, x({ serbest: 1, red: 2 })]);
      if (rota === 'girdisiz') {
        await olur(tamamla(e));
        await muayene(e, 3, 2);
        await gonder(e, 3, {}, e.op30);
        assert.deepEqual(await firmadaki(e, f2), x({ serbest: 1, red: 2 }), 'gidiş kaydı parçayı ikinci kez taşımaz');
        await donusUyarilari(donus(e, 3, e.malzeme, e.op30));
        assert.deepEqual([await firmadaki(e, f2), await karantinada(e)], [{}, x({ karar_bekliyor: 1, red: 2 })]);
      }
      await denge();
    });

    test(`4825 T20 (${rota}): eşzamanlı iki dönüş firmadakinden fazlasını almaz, red parça bir kez döner`, async () => {
      const f = await firma();
      const e = await giden(f, 5, { red: 2 });
      const l = await Promise.all([donus(e, 4), donus(e, 4)]);
      assert.ok(l.every((c) => [200, 400, 409].includes(c.durum)) && l.some((c) => c.durum === 200), JSON.stringify(l.map((c) => c.govde)));
      if ((await donenler(e))[0]! < 5) await donusUyarilari(donus(e, 1));
      assert.deepEqual([await donenler(e), await firmadaki(e, f), await karantinada(e)], [[5, 0], {}, x({ karar_bekliyor: 3, red: 2 })]);
      await denge();
    });

    test(`4825 T24 (${rota}): firmadayken red ve karar bekleyen olan parçanın gidişi düzeltilince bugünkü kalitesiyle istasyona döner`, async () => {
      const f = await firma();
      const e = await uretilen({ rota, firma: f, lotAdedi: 5 }, 5, 0);
      const [, g] = await gonder(e, 5);
      for (const k of ['red', 'karar_bekliyor'] as const) await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', k, 1, true);
      await olur(duzelt(e, g, 3));
      assert.deepEqual([await istasyonda(e), await firmadaki(e, f)], [x({ serbest: 2 }), x({ serbest: 1, karar_bekliyor: 1, red: 1 })]);
      await olur(duzelt(e, g, 0));
      assert.deepEqual([await istasyonda(e), await firmadaki(e, f)], [x({ serbest: 3, karar_bekliyor: 1, red: 1 }), {}]);
      await denge();
    });
  }

  for (const emirsiz of [false, true]) {
    test(`4825 T21: aynı lottan iki emir aynı firmadayken biri ötekinin red parçasını alamaz (${emirsiz ? 'uygunsuzluk lota' : 'karar emre'} yazılmış)`, async () => {
      const f = await firma();
      const a = await uretilen({ firma: f, model: 'karantina' }, 3, 0);
      const b = await uretilen({ firma: f, model: 'karantina', ist: a.ist, parti: a.parti }, 3, 0);
      await gonder(a, 3);
      await gonder(b, 3);
      await cevir(b, await firmaKonumu(f, 'yolda'), 'serbest', 'red', 2, emirsiz);
      assert.deepEqual(await donusUyarilari(donus(a, 3)), []);
      assert.deepEqual(await yerde(b, { firma: f }), { serbest: 2.5, red: 5 });
      assert.equal((await donus(a, 1)).durum, 400, 'kendi gideni bitti');
      await donusUyarilari(donus(b, 3));
      assert.deepEqual([await yerde(b, { firma: f }), await yerde(b, { tur: 'karantina' }), await donenler(a), await donenler(b)], [{}, { karar_bekliyor: 10, red: 5 }, [3, 0], [3, 0]]);
      await denge();
    });
  }

  test('4825 T21b: ortak lotta uygunsuzluk kapanınca serbest kalan parça, bekleyeni olan öteki emre değil red dönen emre yazılır', async () => {
    const f = await firma();
    const a = await uretilen({ firma: f, model: 'karantina', lotAdedi: 6 }, 3, 0);
    const b = await uretilen({ firma: f, model: 'karantina', ist: a.ist, parti: a.parti }, 3, 0);
    await gonder(a, 3);
    await gonder(b, 3);
    const kapat = await ncrAc(b, 2);
    assert.deepEqual(await donusUyarilari(donus(a, 3)), []);
    assert.equal((await donusUyarilari(donus(b, 3))).length, 1);
    assert.deepEqual(await yerde(b, { tur: 'karantina' }), { karar_bekliyor: 10, red: 5 });
    await olur(kapat());
    assert.deepEqual([(await ozet(a)).ncrSerbest, (await ozet(b)).ncrSerbest], [0, 2]);
    await olur(karar(a, { serbest: 3 }));
    await olur(karar(b, { serbest: 1 }));
    assert.deepEqual([await adimi(a.op20), await adimi(b.op20)], [{ durum: 'tamam', saglam: 3, kabul: 3 }, { durum: 'tamam', saglam: 3, kabul: 3 }]);
    await denge();
  });

  for (const serbestAdet of [1, undefined]) {
    test(`4825 T25: önceki fason adımının red parçası, sonraki fason adımı karar beklerken serbest kalınca o adımın sağlamına girmez (${serbestAdet === undefined ? 'miktarsız' : 'miktarla'})`, async () => {
      const [f, f2] = [await firma(), await firma()];
      const e = await uretilen({ rota: 'girdisiz', firma: f, ikinciFirma: f2, model: 'karantina' }, 5, 0);
      await gonder(e, 5);
      await donusUyarilari(donus(e, 5));
      const kapat = await ncrAc(e, 1);
      await olur(karar(e, { serbest: 4 }));
      assert.deepEqual(await adimi(e.op20), { durum: 'tamam', saglam: 4, kabul: 4 });
      await gonder(e, 4, {}, e.op30);
      await donusUyarilari(donus(e, 4, e.malzeme, e.op30));
      assert.deepEqual(await yerde(e, { tur: 'karantina' }, e.parti), { karar_bekliyor: 4, red: 1 });
      await olur(kapat(undefined, serbestAdet));
      assert.deepEqual([await yerde(e, { tur: 'karantina' }, e.parti), await yerde(e, { tur: 'kabul' }, e.parti), (await adimi(e.op30)).kabul], [{ karar_bekliyor: 4 }, { serbest: 1 }, 0]);
      await olur(karar(e, { serbest: 4 }, e.op30));
      assert.deepEqual([await adimi(e.op30), await yerde(e, { tur: 'kabul' }, e.parti)], [{ durum: 'tamam', saglam: 4, kabul: 4 }, { serbest: 5 }]);
      await denge();
    });
  }

  test('4825 T26: uygunsuzluk açma, kapama ve GKK kararı fason dönüşüyle aynı anda gelince hepsi yazılır', async () => {
    for (let tur = 0; tur < 4; tur += 1) {
      const f = await firma();
      const e = await uretilen({ firma: f, model: 'karantina', lotAdedi: 6 }, 6, 0);
      await gonder(e, 6);
      await donusUyarilari(donus(e, 2));
      const [kapat] = await Promise.all([ncrAc(e, 1), olur(donus(e, 2))]);
      await Promise.all([olur(kapat()), olur(donus(e, 1))]);
      await Promise.all([olur(karar(e, { serbest: 1 })), olur(donus(e, 1))]);
      const [k, r] = [await yerde(e, { tur: 'karantina' }, e.parti), await yerde(e, { tur: 'kabul' }, e.parti)];
      assert.deepEqual([(k.karar_bekliyor ?? 0) + (r.serbest ?? 0), k.red ?? 0, await yerde(e, { firma: f })], [15, 0, {}]);
    }
    await denge();
  });

  test('4825 T14: statü çeviren adımda red parça da işlenmiş statüye geçer; çıktı kartı olan adımda red girdi ürüne çevrilmez', async () => {
    const karantinadaki = async (malzemeler: number[]) => (await o().vt.sorgu<{ m: number; s: number | null; k: string; n: number }>(
      "SELECT b.malzeme_id AS m, b.statu_id AS s, b.kalite_durumu AS k, sum(b.miktar)::float8 AS n FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.tur = 'karantina' AND b.malzeme_id = ANY($1::int[]) AND b.miktar <> 0 GROUP BY 1, 2, 3 ORDER BY 1, 3", [malzemeler]))
      .map((r) => [r.m, r.s, r.k, r.n]);
    const kur = async (red: number): Promise<Emir> => {
      const f = await firma();
      const e = await uretilen({ firma: f, model: 'karantina' }, 5, 0);
      await gonder(e, 5);
      await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'red', red);
      return e;
    };
    await donusUyarilari(donus(await kur(2), 5));
    assert.deepEqual(await karantinadaki([hm]), [[hm, statu.get(20), 'karar_bekliyor', 7.5], [hm, statu.get(20), 'red', 5]]);
    cevrim = 'cikti';
    [hm, ym] = [await kart('hammadde'), await kart('yarimamul')];
    const c = await kur(2);
    await donusUyarilari(donus(c, 5, ym));
    assert.deepEqual([await karantinadaki([hm, ym]), await donenler(c)], [[[hm, statu.get(10), 'red', 5], [ym, null, 'karar_bekliyor', 3]], [5, 0]]);
    await olur(karar(c, { serbest: 3 }));
    assert.deepEqual(await adimi(c.op20), { durum: 'tamam', saglam: 3, kabul: 3 });
    // Önce gelen lot red, sonraki sağlam: ürüne yalnız sağlam lot sarf edilir.
    [hm, ym] = [await kart('hammadde'), await kart('yarimamul')];
    const f = await firma();
    const iki = await uretilen({ firma: f, model: 'karantina', ikiLot: true }, 3, 0);
    await gonder(iki, 3);
    await cevir(iki, await firmaKonumu(f, 'yolda'), 'serbest', 'red', 2, true);
    await donusUyarilari(donus(iki, 3, ym));
    assert.deepEqual((await karantinadaki([hm, ym])).map((r) => r.slice(2)), [['red', 5], ['karar_bekliyor', 1]]);
    [hm, ym] = [await kart('hammadde'), await kart('yarimamul')];
    const h = await kur(5);
    await donusUyarilari(donus(h, 5, ym));
    assert.deepEqual([(await karantinadaki([hm, ym])).map((r) => r.slice(2)), await adimi(h.op20)], [[['red', 12.5]], { durum: 'tamam', saglam: 0, kabul: 0 }]);
    await denge();
  });

  test('4825 T18: red parçalı dönüşün mal kabul belgesi düzeltilemez; stok ve dönen adet değişmez', async () => {
    const f = await firma();
    const e = await uretilen({ firma: f, model: 'karantina' }, 3, 0);
    await gonder(e, 3);
    await cevir(e, await firmaKonumu(f, 'yolda'), 'serbest', 'red', 1);
    const c = await donus(e, 3);
    const d = await istek('yonetici', 'POST', `/stok/mal-kabuller/${String((c.govde as { belge?: { id: number } }).belge?.id)}/duzelt`, { satirlar: [] });
    assert.deepEqual([d.durum, await donenler(e), await yerde(e, { tur: 'karantina' })], [409, [3, 0], { karar_bekliyor: 5, red: 2.5 }], JSON.stringify(d.govde));
    await denge();
  });
});
