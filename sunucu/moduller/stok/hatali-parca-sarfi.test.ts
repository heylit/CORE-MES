import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import {
  adimUretimBilgileri, adimUretimBilgisi, emirBaslat, emirBitir, emirSayim, hataliKarariVer, isEmriKaynagiYaz, operatorTerminaliyle, uretimEmriAc,
} from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { emirIptalYansit, emirlerinNetSarfi } from './disari.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';

// 4641 (Risk ve Test plan bakışı 20.12): hatalı parça kola ayrılıp rework'le ana emre katılınca parçanın hammaddesi bir kez düşer. Kolun
// kalite ve rework adımları stok zincirinde yer almaz; kopya adım rotadaki yerini (ilk adım) korur. Lotsuz akış; veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

describe('stok: hatalı parçanın hammaddesi bir kez düşer (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  let tip = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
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
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['HPS-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'HPS-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`hps-dnm-${sira}`, tur, sira, JSON.stringify({ id: `hps-dnm-${sira}`, com: { ad: `ORN sarf ${sira}` } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KIM${sira}`, 'ORN merkez']);
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`KIS${sira}`, `ORN istasyon ${sira}`, im!.id]))!.id;
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KMK${sira}`, 'Tezgah', ist]))!.id;
    return { id: ist, makine };
  }
  const revizyonlar = new Map<number, number>();
  async function emirAc(mm: number, hm: number | number[] | null, makine: number, adimSayisi = 2): Promise<number> {
    const bilesenler = (hm === null ? [] : Array.isArray(hm) ? hm : [hm]).map((no) => ({ malzemeNo: no, miktar: '1' }));
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const revizyon = revizyonlar.get(mm) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [mm, kisiler.get('yonetici')]))!.id;
    revizyonlar.set(mm, revizyon);
    return (await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: mm, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: Array.from({ length: adimSayisi }, (_, i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `Adım ${String(i + 1)}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: i === 0 ? bilesenler : [],
      })),
    }))).uretimEmriId;
  }
  const malKabul = async (malzemeId: number, miktar: string): Promise<number> => {
    const c = await istek<Hata>('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().vt.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE malzeme_id = $1 ORDER BY id DESC LIMIT 1', [malzemeId]))!.id;
  };
  // Terminal komutlarının HTTP ucu yok (238 H3): Arkon uretim-emirleri/disari.ts ile yapar; operatör kaynağını Arkon açar.
  type Sayim = { tur: 'saglam'; adet: number; refakatPartisiId?: number } | { tur: 'hurda'; adet: number; hurdaNedeniId?: number; refakatPartisiId?: number };
  async function terminal(e: number, govde: Sayim, operator = true): Promise<{ durum: number; mesaj: string | null; uyari: string | null }> {
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(operator ? 'operator' : 'yonetici')!)))!;
    try {
      const r = await o().vt.tx((db) => {
        const is = () => emirSayim(db, k, e, sayimGovdesi.parse(govde), { ilkParca: 'gerekmez' });
        return operator ? operatorTerminaliyle(db, is) : is();
      });
      return { durum: 200, mesaj: null, uyari: r.uyari };
    } catch (h) {
      if (h instanceof UygulamaHatasi) return { durum: h.durum, mesaj: h.mesaj, uyari: null };
      throw h;
    }
  }
  before(async () => {
    ortam = await testVeritabaniKur('stok_hatali_sarf');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.HPSARF', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    tip = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('HPS-TIP', 'ORN tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('HPS-KAL', 'ORN sarf', 'KAL')");
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('HPS-HN', 'ORN neden', 994)");
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); await ortam?.kaldir(); });



  const yonetici = async () => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('yonetici')!)))!;
  const bitir = async (e: number, adet: number) => o().vt.tx(async (db) => emirBitir(db, await yonetici(), e, adet));
  // Lotsuz işin kartsız başlatması gerekçeyle yetkilinin işidir (3337-2 a).
  const baslat = async (e: number) => {
    const k = await yonetici();
    await o().vt.tx((db) => emirBaslat(db, k, e, undefined, undefined, undefined, { refakatPartisiId: null, gerekce: 'ORN gerekce' }));
  };
  const karar = async (kayit: number, k: 'rework' | 'hurda' | 'kabul') =>
    o().vt.tx(async (db) => hataliKarariVer(db, await yonetici(), kayit, { karar: k, not: null, ncrKimlik: null }));
  async function hatali(e: number, adet: number): Promise<{ kayit: number; kol: number; kolAcildi: boolean }> {
    const c = await istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean } & Hata>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'HPS-HN', adet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi };
  }
  async function bekleyenlereMakine(e: number, makine: number): Promise<void> {
    const y = await yonetici();
    for (const a of await o().vt.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [e])) {
      await o().vt.tx((db) => isEmriKaynagiYaz(db, y, a.id, { tur: 'makine', id: makine }));
    }
  }
  // Emir 10 adet; ilk adımın girdisi 1 HM/adet; istasyona emre 12 HM teslim edilir. statulu: statüsü olan op numaraları.
  async function hazirla(g: { adim: number; statulu?: number[] }) {
    const mm = await kart('mamul');
    const hm = await kart('hammadde');
    const statu = new Map<number, number>();
    for (const op of g.statulu ?? []) {
      statu.set(op, (await o().sahip.tek<{ id: number }>(
        "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id",
        [`OP ${String(op)}`, `hps-${randomBytes(4).toString('hex')}`]))!.id);
    }
    adimStatusuCozucusuKaydet(async (_db, x) => (x.malzemeNo === mm ? statu.get(x.opNo) ?? null : null));
    const a = await istasyon();
    const e = await emirAc(mm, hm, a.makine, g.adim);
    await malKabul(hm, '20');
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar: '12', statuId: null, kaynak: { konumId: kabul }, hedef: { istasyonId: a.id }, uretimEmriId: e, kartOnayi: true, kaynakKimligi: randomUUID(),
    });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '12' })).durum, 200);
    return { mm, hm, a, e, statu };
  }
  type Kurulum = Awaited<ReturnType<typeof hazirla>>;
  // Emrin ve kollarının stok sonucu: emir başına HM sarfı, istasyonda kalan (statü başına), mamul.
  async function sonuc(x: Kurulum, emirler: number[]) {
    const sarf = new Map((await o().vt.sorgu<{ e: number; m: string }>(
      "SELECT uretim_emri_id AS e, sum(miktar)::text AS m FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'cikis' AND uretim_emri_id = ANY($2::int[]) GROUP BY 1",
      [x.hm, emirler])).map((r) => [r.e, r.m]));
    const istasyonda = await o().vt.sorgu<{ statu: number | null; m: string }>(
      `SELECT b.statu_id AS statu, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
        WHERE b.malzeme_id = $1 AND k.kod <> 'KABUL' GROUP BY 1 HAVING sum(b.miktar) <> 0 ORDER BY 1 NULLS FIRST`, [x.hm]);
    const mamul = (await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [x.mm]))!.m;
    return { sarf: emirler.map((e) => sarf.get(e) ?? '0'), istasyonda, mamul };
  }
  // OP<hataliOp>'da 5 sağlam, 1 hatalı: kol açılır, rework kararı, ana adım 9 ile biter; kolun adımları (rework, kopya) 1 adetle biter,
  // kol katılır; ana emrin kalan adımları 10 ile biter.
  async function kolYolu(x: Kurulum, hataliOp: number, adim: number) {
    for (let op = 10; op < hataliOp; op += 10) { await baslat(x.e); await bitir(x.e, 10); }
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, 1);
    assert.equal(h.kolAcildi, true);
    await karar(h.kayit, 'rework');
    await bitir(x.e, 9);
    await bekleyenlereMakine(h.kol, x.a.makine);
    await baslat(h.kol); await bitir(h.kol, 1);
    await baslat(h.kol); await bitir(h.kol, 1);
    // Tek adımlı rotada kolun katılacağı adım yoktur: kol kendi ürününü verip biter.
    assert.equal((await o().vt.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [h.kol]))!.d, adim === 1 ? 'bitti' : 'iptal');
    for (let op = hataliOp + 10; op <= adim * 10; op += 10) { await baslat(x.e); await bitir(x.e, 10); }
    return h;
  }

  test('A statüsüz iki adım, OP10\'da hatalı kol: kol hammadde düşmez, ana OP20 10 düşer; istasyonda 12 -> 2, mamul 10', async () => {
    const x = await hazirla({ adim: 2 });
    const h = await kolYolu(x, 10, 2);
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
    // Emrin malzeme fişi ve Logo'ya giden sarf emrin net sarfından okunur: emir ve kolu toplam 10.
    const net = (await o().vt.tx((db) => emirlerinNetSarfi(db, [x.e, h.kol]))).filter((s) => s.malzemeId === x.hm);
    assert.deepEqual(net.map((s) => [s.emirId, s.miktar]).sort(), [[x.e, '10.000']]);
  });

  test('B OP10 statülü: kol 1 HM\'yi statüye çevirir, sarf yazmaz; ana OP20 10 statülü parça düşer; statüde parça kalmaz', async () => {
    const x = await hazirla({ adim: 2, statulu: [10] });
    const h = await kolYolu(x, 10, 2);
    const s10 = x.statu.get(10)!;
    const cevirme = await o().vt.tek<{ m: string }>(
      "SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer' AND uretim_emri_id = $2 AND kaynak_statu_id IS NULL AND hedef_statu_id = $3",
      [x.hm, h.kol, s10]);
    assert.equal(cevirme!.m, '1.000', 'kol hatalı parçanın hammaddesini bir kez çevirir');
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  test('G tek adımlı rota: kolun tek adımı 1 HM düşer ve 1 mamul girer (girdi ve taşınan çift değil); toplam 10', async () => {
    const x = await hazirla({ adim: 1 });
    const h = await kolYolu(x, 10, 1);
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['9.000', '1.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  test('geriye uyum: ortadaki adımda hatalı kol (E) ve kök yolu (C) bugünkü gibi 10 HM, 10 mamul', async () => {
    const e = await hazirla({ adim: 3 });
    const he = await kolYolu(e, 20, 3);
    assert.deepEqual(await sonuc(e, [e.e, he.kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
    const c = await hazirla({ adim: 2 });
    await baslat(c.e);
    const hc = await hatali(c.e, 10);
    assert.equal(hc.kolAcildi, false, 'adımın bütün adedi hatalı: kök yolu');
    await karar(hc.kayit, 'rework');
    await bekleyenlereMakine(c.e, c.a.makine);
    for (let i = 0; i < 3; i += 1) { await baslat(c.e); await bitir(c.e, 10); }
    assert.deepEqual(await sonuc(c, [c.e]), { sarf: ['10.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  // 4641 D2: ayrılan (stok_rezerve) emir ve statü başına; kayıt nedenleri emir başına sırayla.
  const ayrilan = async (x: Kurulum, emirler: number[]) => o().vt.sorgu<{ e: number; s: number | null; m: string }>(
    'SELECT uretim_emri_id AS e, statu_id AS s, miktar::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = ANY($2::int[]) ORDER BY 1, 2 NULLS FIRST', [x.hm, emirler]);
  const toplamAyrilan = async (x: Kurulum, emirler: number[], statu: number) =>
    (await ayrilan(x, emirler)).filter((r) => r.s === statu).reduce((t, r) => t + Number(r.m), 0);
  const nedenler = async (x: Kurulum, emir: number) => (await o().vt.sorgu<{ t: string; n: string }>(
    'SELECT tur AS t, neden AS n FROM stok_rezerve_kaydi WHERE malzeme_id = $1 AND uretim_emri_id = $2 ORDER BY id', [x.hm, emir])).map((r) => `${r.t} ${r.n.replace(/: .*/, '')}`);
  const statuOf = async (op: number) => (await o().vt.tek<{ id: number }>('SELECT id FROM recete_rota_statu WHERE ad = $1 ORDER BY id DESC LIMIT 1', [`OP ${String(op)}`]))!.id;
  const surum = async (e: number) => (await o().vt.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [e]))!.s;
  const bol = async (e: number, adimSira: number, adet: number, birlesmeOpNo: number) => {
    const c = await istek<{ altEmirId: number } & Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(e)}/bol`, { adimSira, adet, surum: await surum(e), birlesmeOpNo });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.altEmirId;
  };

  test('D2 ortadan açılan kol (OP20\'de hatalı, OP10 ve OP20 statülü): hatalı parçanın OP10 parçası bölmede kola geçer, kopya OP20 onu çevirir; hayali parça kalmaz', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const once = await toplamAyrilan(x, [x.e], s10);
    const h = await hatali(x.e, 1);
    assert.deepEqual((await ayrilan(x, [h.kol])).map((r) => [r.s, r.m]), [[s10, '1.000']], 'kolun payı: 1 OP10 parçası');
    assert.equal(await toplamAyrilan(x, [x.e, h.kol], s10), once, 'üst ve kolun toplamı korunur (Risk D2 koşul 1)');
    assert.deepEqual(await nedenler(x, h.kol), ['ayir Kola ayrıldı']);
    const kopya = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [h.kol]))!.id;
    assert.deepEqual((await o().vt.tx((db) => adimUretimBilgisi(db, kopya)))?.oncekiOpNolari, [10], 'kopyanın öncesi üst emrin OP10\'u');
    assert.deepEqual((await o().vt.tx((db) => adimUretimBilgileri(db, [kopya]))).get(kopya)?.oncekiOpNolari, [10], 'toplu okuma aynı');
    await karar(h.kayit, 'rework');
    await bitir(x.e, 9);
    await bekleyenlereMakine(h.kol, x.a.makine);
    await baslat(h.kol); await bitir(h.kol, 1);
    await baslat(h.kol); await bitir(h.kol, 1);
    await baslat(x.e); await bitir(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' }, 'statüde parça kalmaz');
    assert.deepEqual(await ayrilan(x, [x.e, h.kol]), []);
  });

  test('D2 planlama bölmesi (OP20\'de 3, OP30\'da birleşir, statülü): OP10 parçası kola geçer, kol çevirir, birleşmede üste döner; ana OP30 durmaz', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    await baslat(x.e); await bitir(x.e, 10);
    const kol = await bol(x.e, 2, 3, 30);
    assert.deepEqual((await ayrilan(x, [x.e, kol])).filter((r) => r.s === s10).map((r) => [r.e, r.m]), [[x.e, '7.000'], [kol, '3.000']]);
    await baslat(x.e); await bitir(x.e, 7);
    await bekleyenlereMakine(kol, x.a.makine);
    await baslat(kol); await bitir(kol, 3);
    await baslat(x.e); await bitir(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  test('D2 birleşmeli kol elle birleştirilemez (bölme geri alınmaz, ayrılan değişmez); kol iptal edilince kola geçen ayrılan açık üste döner (Risk D2 koşul 5, soru 1)', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    await baslat(x.e); await bitir(x.e, 10);
    const bastaki = await ayrilan(x, [x.e]);
    const kol = await bol(x.e, 2, 4, 30);
    assert.equal(await toplamAyrilan(x, [kol], s10), 4);
    const bolunmus = await ayrilan(x, [x.e, kol]);
    const b = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(x.e)}/birlestir`, { kaynakEmirId: kol, surum: await surum(x.e), kaynakSurum: await surum(kol) });
    assert.equal(b.durum, 409, 'kalan adımlar farklı: elle birleştirme yok');
    assert.deepEqual(await ayrilan(x, [x.e, kol]), bolunmus);
    const i = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(kol)}/iptal`, { surum: await surum(kol) });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    assert.deepEqual(await ayrilan(x, [x.e, kol]), bastaki, 'iptal edilen kolun ayrılanı açık üste döner');
    assert.deepEqual(await nedenler(x, kol), ['ayir Kola ayrıldı', 'kaldir Kol iptal']);
  });

  test('D2 Hatalı -1: hatalı kayıt geri alınınca kola geçen ayrılan üste döner; toplam aynı, kolda 0 (Risk D2 kod)', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const once = await ayrilan(x, [x.e]);
    const h = await hatali(x.e, 1);
    assert.equal(await toplamAyrilan(x, [h.kol], s10), 1, 'ön koşul: devir yapıldı');
    const i = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${String(x.e)}/hatali-kayitlari/${String(h.kayit)}/iptal`);
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    assert.deepEqual(await ayrilan(x, [h.kol]), [], 'kolda ayrılan kalmaz');
    assert.deepEqual(await ayrilan(x, [x.e]), once, 'üstün ayrılanı hatalı kayıttan önceki gibi');
    assert.deepEqual(await nedenler(x, h.kol), ['ayir Kola ayrıldı', 'kaldir Kol iptal']);
  });

  test('D2 üst emir kapalıyken (iptal ya da bitti) kol iptal olursa ayrılan üste geçmez; kolun ayrılanı bugünkü gibi bırakılır (Risk D2 soru 1)', async () => {
    for (const kapat of ["durum = 'iptal', iptal = now()", "durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 7"]) {
      const x = await hazirla({ adim: 3, statulu: [10, 20] });
      const s10 = await statuOf(10);
      await baslat(x.e); await bitir(x.e, 10);
      const kol = await bol(x.e, 2, 3, 30);
      const ustOnce = await ayrilan(x, [x.e]);
      assert.equal(await toplamAyrilan(x, [kol], s10), 3);
      // Üstün kolu açıkken kapanması uygulamada yoktur; stok kuralı doğrudan sınanır.
      await o().sahip.sorgu(`UPDATE uretim_emri SET ${kapat} WHERE id = $1`, [x.e]);
      await o().vt.tx((db) => emirIptalYansit(db, { uretimEmriId: kol, kisiId: kisiler.get('yonetici')! }));
      assert.deepEqual(await ayrilan(x, [x.e]), ustOnce, `${kapat}: üstün ayrılanı artmaz`);
      assert.deepEqual(await ayrilan(x, [kol]), [], `${kapat}: kolun ayrılanı bırakılır`);
      assert.deepEqual(await nedenler(x, kol), ['ayir Kola ayrıldı', 'kaldir Emir iptal edildi'], `${kapat}: "Kol iptal" kaydı yok`);
    }
  });

  test('D2 eşzamanlı sayım ve bölme: ikisi de biter, OP10 parçasının ayrılanı korunur (Risk D2 koşul 2)', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    const s20 = await statuOf(20);
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    const sonucu = await Promise.allSettled([
      terminal(x.e, { tur: 'saglam', adet: 2 }).then((c) => { if (c.durum !== 200) throw new Error(c.mesaj ?? String(c.durum)); }),
      bol(x.e, 2, 3, 30),
    ]);
    assert.ok(sonucu.every((r) => r.status === 'fulfilled'), JSON.stringify(sonucu.map((r) => (r.status === 'rejected' ? String(r.reason) : 'ok'))));
    const hepsi = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE id = $1 OR ust_emir_id = $1', [x.e])).map((r) => r.id);
    assert.equal(await toplamAyrilan(x, hepsi, s10) + await toplamAyrilan(x, hepsi, s20), 10, 'OP10 parçası ya statüsünde ya OP20\'ye çevrilmiş, toplam 10');
    assert.equal(await toplamAyrilan(x, hepsi.filter((e) => e !== x.e), s10), 3, 'kolun payı 3');
  });

  test('D3 kök yolunda statülü adımın bütünü hatalı: rework kararı geçer; kalite ve rework sağlamı stok yazmaz, tekrar adımı OP10 gibi çevirir; 10 HM, 10 mamul', async () => {
    for (const [adim, hataliOp] of [[2, 10], [3, 20]] as const) {
      const x = await hazirla({ adim, statulu: adim === 2 ? [10] : [10, 20] });
      for (let op = 10; op < hataliOp; op += 10) { await baslat(x.e); await bitir(x.e, 10); }
      await baslat(x.e);
      const h = await hatali(x.e, 10);
      assert.equal(h.kolAcildi, false);
      const once = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [x.hm]);
      await karar(h.kayit, 'rework');
      await bekleyenlereMakine(x.e, x.a.makine);
      await baslat(x.e);
      assert.equal((await terminal(x.e, { tur: 'saglam', adet: 10 }, false)).durum, 200);
      assert.deepEqual(await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [x.hm]), once, 'kalite ve rework sağlamı hareket yazmaz');
      assert.equal((await terminal(x.e, { tur: 'saglam', adet: -10 }, false)).durum, 200);
      assert.deepEqual(await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [x.hm]), once, 'rework geri alması hareket yazmaz (Risk D3 koşul 2)');
      assert.equal((await terminal(x.e, { tur: 'saglam', adet: 10 }, false)).durum, 200);
      await bitir(x.e, 10);
      for (let op = hataliOp; op <= adim * 10; op += 10) { await baslat(x.e); await bitir(x.e, 10); }
      assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' }, `${String(adim)} adım, OP${String(hataliOp)}`);
    }
  });

  test('dallı emir: A dalının ilk adımında hatalı kol, rework, birleşme adımına katılır; iki hammadde de bir kez düşer', async () => {
    const x = await hazirla({ adim: 1 });
    const hm2 = await kart('hammadde');
    await malKabul(hm2, '12');
    const hm1 = await kart('hammadde');
    await malKabul(hm1, '12');
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const bekle = (opNo: number) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null });
    const adim = (s: number, ek: Partial<IsEmriGirdisi>): IsEmriGirdisi => ({
      sira: s, opNo: s * 10, ad: `Adım ${String(s)}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: x.a.makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [], ...ek,
    });
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const e = (await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: x.mm, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonlar.get(x.mm)!, isEmirleri: [
        adim(1, { dal: 'A', onculler: [], bilesenler: [{ malzemeNo: hm1, miktar: '1' }] }),
        adim(2, { dal: 'B', onculler: [], bilesenler: [{ malzemeNo: hm2, miktar: '1' }] }),
        adim(3, { onculler: [bekle(10), bekle(20)] }),
      ],
    }))).uretimEmriId;
    for (const [m, n] of [[hm1, '12'], [hm2, '12']] as const) {
      const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
        malzemeId: m, miktar: n, statuId: null, kaynak: { konumId: kabul }, hedef: { istasyonId: x.a.id }, uretimEmriId: e, kartOnayi: true, kaynakKimligi: randomUUID(),
      });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      const al = await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: n });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
    }
    const ie = async (op: number) => (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!.id;
    const k = await yonetici();
    const adimBaslat = async (emir: number, isEmriId: number) => o().vt.tx((db) => emirBaslat(db, k, emir, undefined, undefined, isEmriId, { refakatPartisiId: null, gerekce: 'ORN gerekce' }));
    const adimBitir = async (emir: number, isEmriId: number, adet: number) => o().vt.tx((db) => emirBitir(db, k, emir, adet, undefined, isEmriId));
    await adimBaslat(e, await ie(10));
    const c = await istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean } & Hata>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'HPS-HN', adet: 1, isEmriId: await ie(10) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.kolAcildi, true);
    const kol = c.govde.hedefEmir.id;
    await karar(c.govde.kayitId, 'rework');
    await adimBitir(e, await ie(10), 9);
    await adimBaslat(e, await ie(20)); await adimBitir(e, await ie(20), 10);
    await bekleyenlereMakine(kol, x.a.makine);
    // Kolun kopya adımının dal öncülü rework adımıdır (o da kalite adımına bağlı): dallı zincir ikisini atlar, kopya dalın ilk adımı olur.
    const kopya = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [kol]))!.id;
    const oncul = await o().vt.sorgu<{ op: number }>(
      'SELECT p.op_no AS op FROM uretim_emirleri_is_emri_onculu o JOIN uretim_emirleri_is_emri p ON p.id = o.oncul_is_emri_id WHERE o.is_emri_id = $1', [kopya]);
    assert.deepEqual(oncul, [{ op: 6 }], 'ölçüm ön koşulu: kopyanın kayıtlı öncülü rework adımı');
    assert.deepEqual((await o().vt.tx((db) => adimUretimBilgisi(db, kopya)))?.onculOpNolari, [], 'tekli: dal öncülü boş');
    assert.deepEqual((await o().vt.tx((db) => adimUretimBilgileri(db, [kopya]))).get(kopya)?.onculOpNolari, [], 'toplu: dal öncülü boş');
    await baslat(kol); await bitir(kol, 1);
    await baslat(kol); await bitir(kol, 1);
    await adimBaslat(e, await ie(30)); await adimBitir(e, await ie(30), 10);
    const sarf = await o().vt.sorgu<{ m: number; e: number; q: string }>(
      "SELECT malzeme_id AS m, uretim_emri_id AS e, sum(miktar)::text AS q FROM stok_hareketi WHERE tur = 'cikis' AND malzeme_id = ANY($1::int[]) GROUP BY 1, 2 ORDER BY 1, 2", [[hm1, hm2]]);
    assert.deepEqual(sarf, [{ m: hm1, e, q: '10.000' }, { m: hm2, e, q: '10.000' }].sort((a, b) => a.m - b.m), 'kol hammadde düşmez');
  });

  test('kararlar: kabulde kol kopya adımsız katılır, hurdada hatalı parçanın hammaddesi fire düşer; ikisinde toplam 10 HM', async () => {
    const k = await hazirla({ adim: 2 });
    await baslat(k.e);
    assert.equal((await terminal(k.e, { tur: 'saglam', adet: 5 })).durum, 200);
    await karar((await hatali(k.e, 1)).kayit, 'kabul');
    await bitir(k.e, 9);
    await baslat(k.e); await bitir(k.e, 10);
    const kabul = await sonuc(k, [k.e]);
    assert.deepEqual([kabul.sarf, kabul.mamul], [['10.000'], '10.000']);
    const u = await hazirla({ adim: 2 });
    await baslat(u.e);
    assert.equal((await terminal(u.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const hu = await hatali(u.e, 1);
    await karar(hu.kayit, 'hurda');
    await bitir(u.e, 9);
    await baslat(u.e); await bitir(u.e, 9);
    const hurda = await sonuc(u, [u.e, hu.kol]);
    assert.deepEqual([hurda.sarf.reduce((t, m) => t + Number(m), 0), hurda.mamul, hurda.istasyonda], [10, '9.000', [{ statu: null, m: '2.000' }]]);
  });

  test('aynı emirde iki hatalı kayıt (iki kol): her kol hammadde düşmez; toplam 10', async () => {
    const x = await hazirla({ adim: 2 });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 4 })).durum, 200);
    const h1 = await hatali(x.e, 1);
    const h2 = await hatali(x.e, 1);
    assert.notEqual(h1.kol, h2.kol);
    for (const h of [h1, h2]) await karar(h.kayit, 'rework');
    await bitir(x.e, 8);
    for (const h of [h1, h2]) {
      await bekleyenlereMakine(h.kol, x.a.makine);
      await baslat(h.kol); await bitir(h.kol, 1);
      await baslat(h.kol); await bitir(h.kol, 1);
    }
    await baslat(x.e); await bitir(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, h1.kol, h2.kol]), { sarf: ['10.000', '0', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  test('geri alma ve ters sıra: kolun kopya adımı sayımı geri alınınca stok değişmez (plan simetrik); kol katılmadan ana OP20 başlamaz', async () => {
    const x = await hazirla({ adim: 2 });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, 1);
    await karar(h.kayit, 'rework');
    await bitir(x.e, 9);
    await assert.rejects(baslat(x.e), (r: unknown) => r instanceof UygulamaHatasi && /birleşecek parti/.test(r.message), 'kol katılmadan OP20 başlamaz');
    await bekleyenlereMakine(h.kol, x.a.makine);
    await baslat(h.kol); await bitir(h.kol, 1);
    await baslat(h.kol);
    const once = await sonuc(x, [x.e, h.kol]);
    assert.equal((await terminal(h.kol, { tur: 'saglam', adet: 1 }, false)).durum, 200);
    assert.equal((await terminal(h.kol, { tur: 'saglam', adet: -1 }, false)).durum, 200);
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), once);
    const hareket = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1 AND uretim_emri_id = $2', [x.hm, h.kol]);
    assert.equal(hareket!.n, 0, 'statüsüz rotada kolun kopya adımı hammadde hareketi yazmaz');
  });

  test('tekli ve toplu stok zinciri okuması aynı: kolun kopya adımı ilk adımdır, kalite ve rework adımları listede yok', async () => {
    const x = await hazirla({ adim: 2 });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, 1);
    await karar(h.kayit, 'rework');
    const adimlar = await o().vt.sorgu<{ id: number; op: number }>('SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [h.kol]);
    const kopya = adimlar.at(-1)!;
    assert.equal(kopya.op, 10);
    const tekli = await o().vt.tx((db) => adimUretimBilgisi(db, kopya.id));
    const toplu = (await o().vt.tx((db) => adimUretimBilgileri(db, [kopya.id]))).get(kopya.id);
    assert.deepEqual(tekli?.oncekiOpNolari, [], 'tekli: kopya adımın öncesi boş');
    assert.deepEqual(toplu?.oncekiOpNolari, [], 'toplu: kopya adımın öncesi boş');
    assert.equal(tekli?.sonAdim, false, 'kol ana emre katılacak: son adım değil');
  });
});
