import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { emirAcildiYansit, girisKontroluSatirlari, girisKontroluUygula, rezerveListesi } from './servis.ts';
import { malzemeGelisTarihleri } from '../satin-alma/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4680: talepte "Emre rezerve et" işareti kaldırılan alım mal kabulde o emre ayrılmaz, sıradaki emirlere ve serbest stoka gider. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'] };

describe('4680 stok: talepteki rezerve işareti mal kabulde (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let projeId = 0;
  let sira = 0;
  // Emrin kaynak rotası gerçek bir revizyondur; ürün başına bir kez, iptal durumunda açılır.
  const revizyonlar = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function giris(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kisiEkle(ad: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [ad]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    }));
    await giris(ad);
  }
  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['BIS-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'BIS-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`bis-dnm-${sira}`, tur, sira, JSON.stringify({ id: `bis-dnm-${sira}`, com: { ad: `İstek deneme ${sira}`, birim: 'kg' } }), kisiler.get('yonetici')],
    ))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`BIM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`BIS${sira}`, `Deneme istasyon ${sira}`, im!.id]);
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist!.id]);
    const makine = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`BM-${ist!.id}`, 'Tezgah', ist!.id]);
    return { id: ist!.id, makine: makine!.id };
  }
  let tipId = 0;
  // Emrin kaynak rotası gerçek bir revizyondur; ürün başına bir kez, iptal durumunda açılır.
  async function emirAc(urun: number, adet: number, makine: number, bilesenler: { malzemeNo: number; miktar: string }[], ek: {
    oncelik?: number; besledigiEmirId?: number; besledigiDugum?: string;
  } = {}): Promise<{ id: number; adim: number }> {
    if (tipId === 0) tipId = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('BSL-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    const rev = revizyonlar.get(urun) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       SELECT $1, 'yarimamul', 'ZZ', 'iptal', p.id, p.id, now() FROM (SELECT min(id) AS id FROM kisi) p RETURNING id`, [urun]))!.id;
    revizyonlar.set(urun, rev);
    const adim: IsEmriGirdisi = {
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    };
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const r = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, { projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: [adim], ...ek }));
    return { id: r.uretimEmriId, adim: r.isEmriIdleri[0]! };
  }
  const rezerveEt = (e: number) => o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: kisiler.get('yonetici')!, stoktanRezerve: true }));
  const rezerve = async (malzemeId: number): Promise<Map<number, number>> =>
    new Map((await o().vt.tx((db) => rezerveListesi(db, malzemeId))).rezerveler.map((x) => [x.uretimEmriId, Number(x.miktar)]));
  // Sipariş verilmiş en küçük talep: her kalem emre bağlı bir sipariş satırıdır; siparişi satın almanın kendi testleri kurar.
  let talepSira = 0;
  async function siparisSatirlari(malzemeNo: number, kalemler: { emir: number | null; rezerve: boolean; miktar: string }[]): Promise<number[]> {
    talepSira += 1;
    const [t, tk, katalog] = [randomUUID(), randomUUID(), randomUUID()];
    const s = o().sahip;
    await s.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, $3, $4, $4, 'siparis_verildi')",
      [t, 90000 + talepSira, `Deneme talep ${talepSira}`, kisiler.get('yonetici')]);
    await s.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2) ON CONFLICT DO NOTHING', [katalog, malzemeNo]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    const idler: number[] = [];
    for (const [i, k] of kalemler.entries()) {
      const kl = randomUUID();
      await s.sorgu(
        `INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id, uretim_emri_id, emre_rezerve)
         VALUES ($1, $2, $3, 'Deneme kalem', (SELECT id FROM satin_alma_katalog WHERE malzeme_no = $4 LIMIT 1), $5, $6)`, [t, kl, i + 1, malzemeNo, k.emir, k.rezerve]);
      idler.push((await s.tek<{ id: number }>(
        "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, $4, 'kg') RETURNING id", [t, tk, kl, k.miktar]))!.id);
    }
    return idler;
  }
  type Fis = { no: string; satirlar: { uretimEmriId: number; miktar: string }[] } | null;
  const malKabul = async (malzemeId: number, satirlar: { miktar: string; siparisSatirId?: number }[]): Promise<{ no: string | null; pay: number[][] }> => {
    const c = await istek<{ rezerveFisi?: Fis }>('depo', 'POST', '/stok/mal-kabul', {
      tur: satirlar.some((x) => x.siparisSatirId !== undefined) ? 'satin_alma' : 'diger', satirlar: satirlar.map((x) => ({ malzemeId, ...x })) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const f = c.govde.rezerveFisi ?? null;
    return { no: f?.no ?? null, pay: (f?.satirlar ?? []).map((x) => [x.uretimEmriId, Number(x.miktar)]) };
  };
  const emirKur = async (hm: number, adet: number, bekler: boolean): Promise<number> => {
    const e = await emirAc(await kart('yarimamul'), adet, (await istasyon()).makine, [{ malzemeNo: hm, miktar: '1' }]);
    if (bekler) await rezerveEt(e.id);
    return e.id;
  };
  const eldeki = async (malzemeId: number): Promise<number> =>
    Number((await o().sahip.tek<{ m: string }>('SELECT coalesce(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [malzemeId]))!.m);
  const kayitlar = async (malzemeId: number) => (await o().sahip.sorgu<{ uretim_emri_id: number; miktar: string; belge_no: string | null; neden: string }>(
    'SELECT uretim_emri_id, miktar::text, belge_no, neden FROM stok_rezerve_kaydi WHERE malzeme_id = $1 ORDER BY id', [malzemeId]));
  before(async () => {
    ortam = await testVeritabaniKur('stok_rezerve_secimi');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.RZS', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('işaretli alımda emir, açılışta rezerve istemese de sıranın önündedir; işaretsiz alımda açılışta istemiş olsa da ayırma almaz, sıradaki emir alır', async () => {
    const hm = await kart('hammadde');
    const bekleyen = await emirKur(hm, 5, true);
    const istemeyen = await emirKur(hm, 4, false);
    const [isaretli] = await siparisSatirlari(hm, [{ emir: istemeyen, rezerve: true, miktar: '4' }]);
    assert.deepEqual((await malKabul(hm, [{ miktar: '4', siparisSatirId: isaretli! }])).pay, [[istemeyen, 4]]);

    const ikinci = await emirKur(hm, 3, true);
    const [isaretsiz] = await siparisSatirlari(hm, [{ emir: bekleyen, rezerve: false, miktar: '6' }]);
    assert.deepEqual((await malKabul(hm, [{ miktar: '6', siparisSatirId: isaretsiz! }])).pay, [[ikinci, 3]]);
    assert.deepEqual([...await rezerve(hm)].sort(([a], [b]) => a - b), [[istemeyen, 4], [ikinci, 3]]);
    assert.equal(await eldeki(hm), 10, 'artan 3 kg serbest kalır');
  });

  test('işaretsiz alım iki parça teslimde de ayrılmaz ve RZ numarası harcamaz; emrin beklenen gelişi düşer, serbest stok gelen kadar artar', async () => {
    const hm = await kart('hammadde');
    const emir = await emirKur(hm, 5, true);
    const [ss] = await siparisSatirlari(hm, [{ emir, rezerve: false, miktar: '5' }]);
    const beklenen = async () => (await o().vt.tx((db) => malzemeGelisTarihleri(db, [hm]))).get(hm)?.reduce((t, x) => t + Number(x.miktar), 0) ?? 0;
    const sayac = async () => o().sahip.sorgu("SELECT donem, son_sira FROM ayar_numara_sayaci WHERE anahtar = 'stok.rezerve-fisi-no' ORDER BY donem");
    const once = await sayac();
    assert.equal(await beklenen(), 5);
    assert.deepEqual(await malKabul(hm, [{ miktar: '2', siparisSatirId: ss! }]), { no: null, pay: [] });
    assert.equal(await beklenen(), 3);
    assert.deepEqual(await malKabul(hm, [{ miktar: '3', siparisSatirId: ss! }]), { no: null, pay: [] });
    assert.deepEqual([await beklenen(), await eldeki(hm), (await rezerve(hm)).size, (await kayitlar(hm)).length], [0, 5, 0, 0]);
    assert.deepEqual(await sayac(), once);
    // Emrin açılış isteği durur: siparişsiz sonraki kabulde yine sıradadır.
    assert.deepEqual((await malKabul(hm, [{ miktar: '1' }])).pay, [[emir, 5]]);
  });

  test('aynı kabulde aynı emrin işaretli ve işaretsiz satırı: işaretli kazanır', async () => {
    const hm = await kart('hammadde');
    const emir = await emirKur(hm, 6, true);
    const [a, b] = await siparisSatirlari(hm, [{ emir, rezerve: false, miktar: '2' }, { emir, rezerve: true, miktar: '3' }]);
    assert.deepEqual((await malKabul(hm, [{ miktar: '2', siparisSatirId: a! }, { miktar: '3', siparisSatirId: b! }])).pay, [[emir, 5]]);
  });

  test('bir kabulde aynı emrin iki malzemesi: yalnız işaretli malzeme emre ayrılır ve orada sıranın önündedir', async () => {
    const [m1, m2] = [await kart('hammadde'), await kart('hammadde')];
    const ikiMalzemeli = async (): Promise<number> => {
      const e = await emirAc(await kart('yarimamul'), 5, (await istasyon()).makine, [{ malzemeNo: m1, miktar: '1' }, { malzemeNo: m2, miktar: '1' }]);
      await rezerveEt(e.id);
      return e.id;
    };
    const [siradaki, emir] = [await ikiMalzemeli(), await ikiMalzemeli()];
    const [isaretsiz] = await siparisSatirlari(m1, [{ emir, rezerve: false, miktar: '8' }]);
    const [isaretli] = await siparisSatirlari(m2, [{ emir, rezerve: true, miktar: '5' }]);
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [
      { malzemeId: m1, miktar: '8', siparisSatirId: isaretsiz! }, { malzemeId: m2, miktar: '5', siparisSatirId: isaretli! }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([[...await rezerve(m1)], [...await rezerve(m2)]], [[[siradaki, 5]], [[emir, 5]]]);
  });

  test('giriş kontrolünden serbest kalan lotta da işaret geçerlidir', async () => {
    await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-RZS', 'karantina' FROM stok_depo WHERE kod = 'ANA'
      AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'karantina' AND aktif)`);
    const hm = await kart('hammadde');
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [hm]);
    const emir = await emirKur(hm, 6, true);
    const [isaretsiz, isaretli] = await siparisSatirlari(hm, [{ emir, rezerve: false, miktar: '2' }, { emir, rezerve: true, miktar: '3' }]);
    const serbestBirak = async (miktar: string) => {
      const [g] = (await o().vt.tx((db) => girisKontroluSatirlari(db, null))).filter((x) => x.malzemeId === hm && Number(x.miktar) === Number(miktar));
      assert.ok(g, 'giriş kontrolü satırı');
      await o().vt.tx((db) => girisKontroluUygula(db, kisiler.get('depo')!, {
        malKabulSatirId: g.malKabulSatirId, partiId: g.partiId, kaynak: 'karar_bekliyor', miktar, sonuc: 'serbest', aciklama: 'Deneme kabul' }));
    };
    assert.deepEqual((await malKabul(hm, [{ miktar: '2', siparisSatirId: isaretsiz! }])).pay, []);
    await serbestBirak('2');
    assert.deepEqual([...await rezerve(hm)], []);
    // İşaretli lotun kendisi karantinadayken ayrılmaz; emir önce boşta duran 2 kg'ı, lot serbest kalınca 3 kg'ı alır.
    assert.deepEqual((await malKabul(hm, [{ miktar: '3', siparisSatirId: isaretli! }])).pay, [[emir, 2]]);
    await serbestBirak('3');
    assert.deepEqual([...await rezerve(hm)], [[emir, 5]]);
  });
});
