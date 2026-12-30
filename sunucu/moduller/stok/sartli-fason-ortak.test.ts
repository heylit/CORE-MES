import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach } from 'node:test';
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
import { emirBaslat, emirBitir, emirSayim, testAcilisKontrolModeli, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';
import { listedekiHazir } from './fason-adet-ortak.test.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, uretimGirisi } from './servis.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 4800, 4844, 4825: fasona giden parçanın kalitesi ve gidiş düzeltmesi. Testleri sartli-fason* ve fason-red-donusu dosyalarındadır.
// Girdili rotada parça emirsiz satın alma lotundaki hammaddedir (adet başına 2,5), girdisiz rotada emrin ürünüdür. Veriler uydurmadır (ORN-).
testAcilisKontrolModeli('eski');
const PAROLA = 'dogru-parola-1';
export interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }
export interface Emir { id: number; op20: number; op30: number; ist: { id: number; konum: number; makine: number }; parti: number; malzeme: number; statu: number | null; birim: number }
export interface EmirGirdisi { rota?: 'girdili' | 'girdisiz'; firma: number; ikinciFirma?: number; ucuncuFirma?: number; araAdim?: true; fasonEk?: Partial<IsEmriGirdisi>; gkksiz?: true; model?: 'rota' | 'karantina'; ist?: Emir['ist']; parti?: number; ikiLot?: true; lotAdedi?: number; stoksuz?: number }
export type Yer = { konum: number } | { tur: 'karantina' | 'kabul' } | { firma: number; tur?: 'yolda' | 'fason' };

// describe içinde bir kez çağrılır: before, after ve beforeEach'i kendisi kurar.
export function sartliFasonOrtami(sema: string) {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  let tip = 0;
  // Testin değiştirdiği kartlar ve OP 20'nin parçayı nasıl çevirdiği.
  const d: { urun: number; hm: number; ym: number; cevrim: 'statu' | 'ayni' | 'cikti' } = { urun: 0, hm: 0, ym: 0, cevrim: 'statu' };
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
  // OP 10 istasyon, OP 20 fason, sonra istenirse ara istasyon, ikinci ve üçüncü fason; sonda istasyon. Kaynağında muayeneli fason GKK'sız döner.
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
      projeId, malzemeNo: d.urun, adet: 10, teslim: null, kaynakRotaRevizyonId: await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [d.urun]),
      isEmirleri: [
        adim(1, { tur: 'makine', id: ist.makine }, girdili ? { bilesenler: [{ malzemeNo: d.hm, miktar: '2.5' }] } : {}),
        adim(2, { tur: 'fason', id: g.firma }, g.gkksiz ? { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 } : g.fasonEk),
        ...[...(g.araAdim === true ? [null] : []), g.ikinciFirma, g.ucuncuFirma, null].filter((f) => f !== undefined)
          .map((f, i) => (f === null ? adim(i + 3, { tur: 'makine', id: son }) : adim(i + 3, { tur: 'fason', id: f }, g.fasonEk))),
      ],
    })).finally(() => testAcilisKontrolModeli('eski'));
    let parti = g.parti ?? 0;
    if (girdili && g.parti === undefined) {
      const lotGir = (miktar: string) => olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: d.hm, miktar, konumId: ist.konum }] }));
      await lotGir(g.ikiLot ? '5' : String((g.lotAdedi ?? 24) * 2.5));
      parti = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [d.hm]);
      if (g.ikiLot) await lotGir('50');
    }
    return { id, op20: isEmriIdleri[1]!, op30: isEmriIdleri[2]!, ist, parti, malzeme: girdili ? d.hm : d.urun, statu: girdili ? statu.get(10)! : null, birim: girdili ? 2.5 : 1 };
  }
  // OP 10'da `serbest` + `sartli` + `diger` adet sayılır; şartlısı ve ötekiler istasyonda emriyle kalite değiştirir. Girdisiz rotada `stoksuz`
  // adet sayılır ama stoğa girmez.
  const urunGir = (e: Emir, adet: number) => o().vt.tx((db) => uretimGirisi(db, kisiler.get('yonetici')!, { uretimEmriId: e.id, malzemeId: d.urun, miktar: String(adet), konumId: e.ist.konum }));
  async function uretilen(g: EmirGirdisi, serbest: number, sartli: number, diger: Partial<Record<'karar_bekliyor' | 'red', number>> = {}): Promise<Emir> {
    const e = await emir(g);
    const operator = await kisi('operator');
    const toplam = serbest + sartli + (diger.karar_bekliyor ?? 0) + (diger.red ?? 0) + (g.stoksuz ?? 0);
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    await o().vt.tx((db) => emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: toplam }), { ilkParca: 'gerekmez' }));
    if (g.rota === 'girdisiz') {
      await urunGir(e, toplam - (g.stoksuz ?? 0));
      e.parti = await ekle('SELECT id FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2', [e.id, d.urun]);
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
  const gidis = async (e: Emir, adet: number, ek: object = {}, isEmriId = e.op20) => {
    const denk = await listedekiHazir(o().vt, isEmriId, adet);
    const c = await istek<{ tasinamayan: number | null; hareketId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(isEmriId)}/fason-gidis`, { adet, ...ek });
    denk(c);
    return c;
  };
  // Gidiş yazılır; taşınamayan adet döner.
  const gonder = async (e: Emir, adet: number, ek: object = {}, isEmriId = e.op20): Promise<[number | null, number]> => {
    const c = await gidis(e, adet, ek, isEmriId);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return [c.govde.tasinamayan, c.govde.hareketId];
  };
  // Eski kayıt: karar bekleyen parça varken gidiş taşınandan fazla yazılmıştır; bugün reddedilir (5432). Taşınan kadar gönderilir ve kayıt eski
  // adedine büyütülür; hiç taşınmamışsa kayıt doğrudan yazılır. Değişmez tabloda ancak tetikleyici kapatılarak kurulur.
  const eskiEksikGidis = async (e: Emir, adet: number): Promise<[number, number]> => {
    const c = await gidis(e, adet);
    const hazir = (c.govde as { ayrinti?: { hazirAdet?: number } }).ayrinti?.hazirAdet;
    assert.ok(c.durum === 409 && hazir !== undefined, JSON.stringify(c.govde));
    if (hazir === 0) {
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now(), surum = surum + 1 WHERE id = $1 AND durum = 'bekliyor'", [e.op20]);
      return [adet, await ekle("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id, zaman, firmasiz) VALUES ($1, 'gidis', $2, $3, now(), false) RETURNING id", [e.op20, adet, kisiler.get('yonetici')])];
    }
    const [, hareketId] = await gonder(e, hazir);
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_fason_hareketi DISABLE TRIGGER uretim_emirleri_fason_hareketi_degismez');
    try { await o().sahip.sorgu('UPDATE uretim_emirleri_fason_hareketi SET adet = $2 WHERE id = $1', [hareketId, adet]); } finally {
      await o().sahip.sorgu('ALTER TABLE uretim_emirleri_fason_hareketi ENABLE TRIGGER uretim_emirleri_fason_hareketi_degismez');
    }
    return [adet - hazir, hareketId];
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
  const donus = async (e: Emir, adet: number, malzemeId = e.malzeme, isEmriId = e.op20, onay: { tasinmamisOnayi?: number; dogrudanSevk?: boolean } = {}) => istek('yonetici', 'POST', '/stok/mal-kabul', {
    tur: 'satin_alma', satirlar: [{ malzemeId, miktar: String(adet), siparisSatirId: await hizmetSiparisi(), fasonIsi: { isEmriId, ...onay } }],
  });
  const muayene = async (e: Emir, saglam: number, red = 0): Promise<void> => {
    const m = await ekle("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ek_aciklama = 'Otomatik kaynağında muayene'", [e.id]);
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/kaynakta-muayene/${String(m)}/onay`, { saglam, red }));
  };
  // Yerdeki parça, kalite başına miktar (sıfır olmayan satırlar).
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
    [e.malzeme, e.ist.konum, e.statu, e.malzeme === d.hm, e.parti])).map((r) => [r.kalite, Number(r.m)]));
  // Bakiye hareketlerin toplamına eşit; onaysız eksi satır yok.
  const denge = async (eksiler = 0): Promise<void> => {
    const f = await o().vt.tek<{ n: number }>(`SELECT count(*)::int AS n FROM (${DEFTER_FARKI_SECIMI}) f WHERE f.malzeme_id = ANY($1::int[])`, [[d.hm, d.urun, d.ym]]);
    const e = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE miktar < 0 AND malzeme_id = ANY($1::int[])', [[d.hm, d.urun, d.ym]]);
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
    ortam = await testVeritabaniKur(sema);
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
    d.urun = await kart('mamul');
    d.ym = await kart('yarimamul');
    await ortam.sahip.sorgu(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now())`, [d.urun, kisiler.get('yonetici')]);
    for (const op of [10, 20]) {
      statu.set(op, await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `orn-sf-${op}`]));
    }
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== d.urun || d.hm === 0 || g.opNo >= 30 ? null : statu.get(g.opNo === 20 && d.cevrim === 'ayni' ? 10 : g.opNo) ?? null));
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === d.urun && g.opNo === 20 && d.cevrim === 'cikti' ? d.ym : null));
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
  beforeEach(async () => { d.hm = await kart('hammadde'); d.cevrim = 'statu'; });

  return { d, o, ekle, istek, kisi, kisiler, kart, istasyon, emir, uretilen, urunGir, cevir, firma, firmaKonumu, gidis, gonder, eskiEksikGidis, duzelt, olur, hizmetSiparisi, donus, muayene, yerde, istasyonda, denge, gorevMetni, oda, rafaKoy, statu };
}
