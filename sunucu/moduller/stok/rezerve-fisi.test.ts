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
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4638 D2 (karar 4638 a, madde 6): mal kabulün emre ayırması RZ numaralı Rezerve fişidir; stok miktarı değişmez. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'] };

describe('4638 D2 stok: mal kabulde Rezerve fişi (gerçek PostgreSQL)', () => {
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
  type Cevap = { hareketIdler: number[]; rezerveFisi?: { no: string; satirlar: { uretimEmriId: number; emirNo: string | null; malzemeId: number; malzemeAd: string | null; miktar: string; birim: string | null }[] } | null };
  const malKabul = async (malzemeId: number, miktar: string): Promise<Cevap> => {
    const c = await istek<Cevap>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const eldeki = async (malzemeId: number): Promise<number> =>
    Number((await o().sahip.tek<{ m: string }>('SELECT coalesce(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [malzemeId]))!.m);
  const kayitlar = async (malzemeId: number) => (await o().sahip.sorgu<{ uretim_emri_id: number; miktar: string; belge_no: string | null; neden: string }>(
    'SELECT uretim_emri_id, miktar::text, belge_no, neden FROM stok_rezerve_kaydi WHERE malzeme_id = $1 ORDER BY id', [malzemeId]));
  before(async () => {
    ortam = await testVeritabaniKur('stok_rezerve_fisi');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.RZF', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('4638 D2-1: emre ayıran her mal kabul ayrı RZ numaralı fiş açar; ayırmasız mal kabul numara harcamaz; stok miktarı yalnız girişle değişir', async () => {
    const hm = await kart('hammadde');
    const urun = await kart('yarimamul');
    const ist = await istasyon();
    const emir = await emirAc(urun, 5, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    await rezerveEt(emir.id);
    assert.deepEqual([...await rezerve(hm)], []);

    const bir = await malKabul(hm, '3');
    assert.match(bir.rezerveFisi?.no ?? '', /^RZ-\d{6}$/);
    assert.equal(bir.rezerveFisi?.satirlar.length, 1);
    const s1 = bir.rezerveFisi!.satirlar[0]!;
    assert.equal(s1.uretimEmriId, emir.id);
    assert.equal(Number(s1.miktar), 3);
    assert.equal(s1.malzemeId, hm);
    assert.ok(s1.emirNo !== null && s1.emirNo.length > 0);
    assert.equal(s1.birim, 'kg');
    // Fiş yalnız ayırmadır: hareket yalnız giriş satırı, bakiye girilen kadar.
    assert.equal(bir.hareketIdler.length, 1);
    assert.equal(await eldeki(hm), 3);

    const iki = await malKabul(hm, '4');
    assert.notEqual(iki.rezerveFisi?.no, bir.rezerveFisi?.no);
    assert.equal(Number(iki.rezerveFisi?.satirlar[0]?.miktar), 2);
    assert.equal(await eldeki(hm), 7);
    assert.deepEqual([...await rezerve(hm)], [[emir.id, 5]]);

    // Emir doydu: üçüncü mal kabul ayırmaz, fiş yok, numara harcanmaz.
    const uc = await malKabul(hm, '1');
    assert.equal(uc.rezerveFisi, null);
    const sonra = await malKabul(hm, '1');
    assert.equal(sonra.rezerveFisi, null);

    const k = (await kayitlar(hm)).filter((x) => x.neden === 'Mal kabul');
    assert.deepEqual(k.map((x) => [x.uretim_emri_id, Number(x.miktar), x.belge_no]), [[emir.id, 3, bir.rezerveFisi!.no], [emir.id, 2, iki.rezerveFisi!.no]]);
  });

  test('4638 D2-2: emrin Fişler listesinde mal kabul ayırması fiş numarasıyla, emir açılışı ayırması numarasız', async () => {
    const hm = await kart('hammadde');
    const urun = await kart('yarimamul');
    const ist = await istasyon();
    await malKabul(hm, '2');
    const emir = await emirAc(urun, 6, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    await rezerveEt(emir.id);
    const fis = await malKabul(hm, '10');
    const c = await istek<{ hareketler: { tur: string; belgeNo: string | null; miktar: string; aciklama: string | null }[] }>('depo', 'GET', `/stok/uretim-emirleri/${emir.id}/fisler`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const rz = c.govde.hareketler.filter((h) => h.tur === 'rezerve').map((h) => [Number(h.miktar), h.belgeNo]).sort((a, b) => Number(a[0]) - Number(b[0]));
    assert.deepEqual(rz, [[2, null], [4, fis.rezerveFisi!.no]]);
  });

  test('4638 D2-4: giriş kontrolünden serbest kalan lotun emre ayırması da RZ numaralı fiştir', async () => {
    await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-RZF', 'karantina' FROM stok_depo WHERE kod = 'ANA'
      AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'karantina' AND aktif)`);
    const hm = await kart('hammadde');
    await o().sahip.sorgu('UPDATE malzeme_katalog_karti SET gkk_gerekli = true WHERE no = $1', [hm]);
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 4, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    await rezerveEt(emir.id);
    // Karantinadaki lot ayrılmaz: mal kabul fiş açmaz.
    assert.equal((await malKabul(hm, '3')).rezerveFisi, null);
    assert.deepEqual(await kayitlar(hm), []);
    const [g] = (await o().vt.tx((db) => girisKontroluSatirlari(db, null))).filter((x) => x.malzemeId === hm);
    assert.ok(g, 'giriş kontrolü satırı');
    await o().vt.tx((db) => girisKontroluUygula(db, kisiler.get('depo')!, {
      malKabulSatirId: g.malKabulSatirId, partiId: g.partiId, kaynak: 'karar_bekliyor', miktar: '3', sonuc: 'serbest', aciklama: 'Deneme kabul' }));
    const k = (await kayitlar(hm)).filter((x) => x.uretim_emri_id === emir.id);
    assert.equal(k.length, 1);
    assert.equal(Number(k[0]!.miktar), 3);
    assert.match(k[0]!.belge_no ?? '', /^RZ-\d{6}$/);
  });

  test('4638 D2-3: göç boş belge numarasını reddeder', async () => {
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO stok_rezerve_kaydi (malzeme_id, uretim_emri_id, tur, miktar, neden, kisi_id, belge_no)
       SELECT malzeme_id, uretim_emri_id, 'ayir', 1, 'Mal kabul', kisi_id, '  ' FROM stok_rezerve_kaydi ORDER BY id LIMIT 1`), /stok_rezerve_kaydi_belge_no_dolu/);
  });
});
