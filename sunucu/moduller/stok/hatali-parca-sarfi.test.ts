import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl, islemKilidiDene } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { IsMalzemeleriCevabi, IstasyonSepetiCevabi, IstasyonSepetleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import {
  acikEmirKimlikleri, adimKokleri, adimUretimBilgileri, adimUretimBilgisi, emirBaslat, emirBitir, emirSayim, hataliKarariVer, isEmriKaynagiYaz, kararliSayimiSonuclandir, operatorTerminaliyle, planlanacakIsEmirleri, takipAdimlari, uretimEmriAc, makineSayimAnlari,
} from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { adimRotaYerleri, emirIptalYansit, emirlerinNetSarfi, stokMiktarlari } from './disari.ts';
import { ilkAdimaGiren } from './kurallar.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, istasyonKonumuBul, rezerveKaldir, statuDegistir, teslimGonder, uretimGirdiUyarisi } from './servis.ts';
import { emirMalzemesiHazirla, ilkAdimlar } from './servis/emir-isleri.ts';
import { istasyonlarinIsMalzemeleri } from './servis/uretim.ts';

// 4641 (Risk ve Test plan bakışı 20.12): hatalı parça kola ayrılıp rework'le ana emre katılınca parçanın hammaddesi bir kez düşer. Kolun
// kalite ve rework adımları stok zincirinde yer almaz; kopya adım rotadaki yerini (ilk adım) korur. Lotsuz akış; veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.geri-al', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'],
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

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, istekKimligi: string = randomUUID()): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: istekKimligi } : {}) };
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
  async function kart(tur: 'hammadde' | 'yarimamul' | 'mamul' | 'sarf'): Promise<number> {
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
  const makineEkle = async (istasyonId: number): Promise<number> => {
    sira += 1;
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KMK${sira}`, 'Tezgah', istasyonId]))!.id;
  };
  const revizyonlar = new Map<number, number>();
  async function emirAc(mm: number, hm: number | number[] | null, makine: number, adimSayisi = 2, miktar = '1'): Promise<number> {
    const bilesenler = (hm === null ? [] : Array.isArray(hm) ? hm : [hm]).map((no) => ({ malzemeNo: no, miktar }));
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
  const karar = async (kayit: number, k: 'rework' | 'hurda' | 'kabul' | 'sartli_kabul' | 'red') =>
    o().vt.tx(async (db) => hataliKarariVer(db, await yonetici(), kayit, { karar: k, not: k === 'sartli_kabul' ? 'ORN not' : null, ncrKimlik: null }));
  async function hatali(e: number, adet: number, isEmriId?: number): Promise<{ kayit: number; kol: number; kolAcildi: boolean }> {
    const c = await istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean } & Hata>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'HPS-HN', adet, ...(isEmriId === undefined ? {} : { isEmriId }) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi };
  }
  async function bekleyenlereMakine(e: number, makine: number): Promise<void> {
    const y = await yonetici();
    for (const a of await o().vt.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [e])) {
      await o().vt.tx((db) => isEmriKaynagiYaz(db, y, a.id, { tur: 'makine', id: makine }));
    }
  }
  async function istasyonaVer(x: { hm: number; a: { id: number }; e: number }, miktar: string): Promise<void> {
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.hm, miktar, statuId: null, kaynak: { konumId: kabul }, hedef: { istasyonId: x.a.id }, uretimEmriId: x.e, kartOnayi: true, kaynakKimligi: randomUUID(),
    });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: miktar })).durum, 200);
  }
  // Emir 10 adet; ilk adımın girdisi 1 HM/adet; istasyona emre 12 HM teslim edilir. statulu: statüsü olan op numaraları.
  async function hazirla(g: { adim: number; statulu?: number[]; stok?: string; teslim?: string; miktar?: string }) {
    const mm = await kart('mamul');
    const hm = await kart('hammadde');
    const statu = new Map<number, number>();
    for (const op of g.statulu ?? []) {
      statu.set(op, (await o().sahip.tek<{ id: number }>(
        "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id",
        [`OP ${String(op)}`, `hps-${randomBytes(4).toString('hex')}`]))!.id);
    }
    // Rotada olmayan adım (rework, tekrar) rotadaki önceki adımın hâlindedir (Reçete ve Rota rotadaOlmayanAdiminOncesi).
    adimStatusuCozucusuKaydet(async (_db, x) => (x.malzemeNo === mm ? statu.get(Math.floor(x.opNo / 10) * 10) ?? null : null));
    const a = await istasyon();
    const e = await emirAc(mm, hm, a.makine, g.adim, g.miktar);
    await malKabul(hm, g.stok ?? '20');
    await istasyonaVer({ hm, a, e }, g.teslim ?? '12');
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

  // 4695 D2: eksik bitirilen adım geri alınıp tamamlanınca ilk 8 parçanın stok hareketi yinelenmez.
  test('4695 bitişi geri alma: 8 ile bitir, geri al, 10 ile bitir: statüsüz ve statülü yolda 10 HM ve 10 mamul; geri alma stok yazmaz', async () => {
    const hareketSayisi = async (e: number) => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1', [e]))!.n;
    for (const statulu of [[], [10]]) {
      const x = await hazirla({ adim: 2, statulu });
      const ie1 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND sira = 1', [x.e]))!.id;
      await baslat(x.e);
      await bitir(x.e, 8);
      const once = [await hareketSayisi(x.e), await sonuc(x, [x.e])];
      const c = await istek<Hata>('operator', 'POST', `/adimli-emirler/${x.e}/is-emirleri/${ie1}/bitisi-geri-al`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([await hareketSayisi(x.e), await sonuc(x, [x.e])], once, 'geri alma hareket yazmaz, silmez');
      await bitir(x.e, 10);
      if (statulu.length > 0) {
        const cevirme = await o().vt.tek<{ m: string }>(
          "SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer' AND uretim_emri_id = $2 AND hedef_statu_id = $3",
          [x.hm, x.e, x.statu.get(10)]);
        assert.equal(cevirme!.m, '10.000', 'yalnız kalan 2 parça çevrilir');
      }
      await baslat(x.e);
      await bitir(x.e, 10);
      assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' }, statulu.join());
    }
  });

  // 4695 D3 (Risk K3, K4): emir bittikten sonra geri alınan son adım.
  test('4695 D3 biten emir: 8 ile bitir, geri al, 10 ile bitir: 10 HM ve 10 mamul; geri alma stok yazmaz, kalkan ayırma geri gelmez', async () => {
    for (const adim of [1, 2]) {
      const x = await hazirla({ adim });
      for (let i = 1; i < adim; i += 1) { await baslat(x.e); await bitir(x.e, 10); }
      await baslat(x.e);
      await bitir(x.e, 8);
      const son = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira DESC LIMIT 1', [x.e]))!.id;
      const stok = async () => [await o().vt.sorgu('SELECT id, tur, miktar::text AS m FROM stok_hareketi WHERE uretim_emri_id = $1 ORDER BY id', [x.e]), await sonuc(x, [x.e]), await ayrilan(x, [x.e])];
      const once = await stok();
      const c = await istek<Hata>('operator', 'POST', `/adimli-emirler/${x.e}/is-emirleri/${son}/bitisi-geri-al`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await stok(), once, 'geri alma hareket ve ayırma yazmaz, silmez');
      await bitir(x.e, 10);
      assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' }, String(adim));
    }
  });

  // 4695 D5: sayılan girenin üstüne çıkınca uyarı görünür; sunucu reddetmez, terminal sınırı okuyup sorar.
  const adimlari = async (e: number) => (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e])).map((a) => a.id);
  const sinir = async (e: number, isEmriId: number) => {
    const c = await istek<{ giren: number | null; sayilan: number; kesin: boolean } & Hata>('operator', 'GET', `/adimli-emirler/${e}/is-emirleri/${isEmriId}/giren-siniri`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const asimlar = async (e: number) => {
    const c = await istek<{ emir: { isEmirleri: { girenAsimi?: { giren: number; sayilan: number } | null }[] } }>('planlama_proje', 'GET', `/adimli-emirler/${e}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.emir.isEmirleri.map((i) => i.girenAsimi);
  };
  test('4695 D5 ilk adım: giren teslim alınan hammaddedir; kola ayrılan hatalı da sayılır, bir fazlada uyarı çıkar, -1 ile kalkar', async () => {
    const x = await hazirla({ adim: 2 });
    const [op10] = await adimlari(x.e);
    assert.deepEqual(await sinir(x.e, op10!), { giren: 12, sayilan: 0, kesin: true });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 8 })).durum, 200);
    assert.equal((await hatali(x.e, 2)).kolAcildi, true);
    await terminal(x.e, { tur: 'saglam', adet: 2 }, false);
    assert.deepEqual(await sinir(x.e, op10!), { giren: 12, sayilan: 12, kesin: true });
    assert.deepEqual(await asimlar(x.e), [null, null]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1 })).durum, 200);
    assert.deepEqual((await asimlar(x.e))[0], { giren: 12, sayilan: 13 });
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: -1 }, false)).durum, 200);
    assert.deepEqual(await asimlar(x.e), [null, null]);
  });

  test('4695 D5 ilk adım: depoya dönen hammadde girenden düşer; yolda teslim, açık istek ya da teslimden önce sayım varsa giren bilinmez', async () => {
    const x = await hazirla({ adim: 2 });
    const [op10] = await adimlari(x.e);
    const giren = async () => { const s = await sinir(x.e, op10!); return [s.giren, s.kesin]; };
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const gonder = async (kim: string, miktar: string, kaynak: object, hedef: object) => {
      const t = await istek<{ teslim: { id: number; surum: number } } & Hata>(kim, 'POST', '/stok/teslimler/gonder', {
        malzemeId: x.hm, miktar, statuId: null, kaynak, hedef, uretimEmriId: x.e, kartOnayi: true, kaynakKimligi: randomUUID() });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      return t.govde.teslim;
    };
    const iade = await gonder('operator', '3', { istasyonId: x.a.id }, { konumId: kabul });
    assert.deepEqual(await giren(), [null, false], 'yoldaki dönüş sonuçlanmadan bilinmez');
    assert.equal((await istek('depo', 'POST', `/stok/teslimler/${iade.id}/teslim-al`, { surum: iade.surum, alinan: '3' })).durum, 200);
    // Hedef 10, giren 9: devamı gelebilir, kesin değildir.
    assert.deepEqual(await giren(), [9, false]);
    const c = await istek<{ istek?: { id: number } } & Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: x.hm, miktar: '1', istasyonId: x.a.id, uretimEmriId: x.e, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await giren(), [null, false], 'açık istek');
    await o().sahip.sorgu("UPDATE stok_malzeme_istegi SET durum = 'iptal', kapatan_kisi_id = $2 WHERE uretim_emri_id = $1", [x.e, kisiler.get('yonetici')]);
    assert.deepEqual(await giren(), [9, false]);
    await baslat(x.e);
    await terminal(x.e, { tur: 'saglam', adet: 1 });
    assert.deepEqual(await giren(), [9, false]);
    await o().sahip.sorgu("UPDATE stok_teslim SET kapanis = now() + interval '1 hour' WHERE uretim_emri_id = $1 AND durum = 'teslim'", [x.e]);
    assert.deepEqual(await giren(), [null, false], 'teslimden önce sayılmış');
  });

  test('4695 D5 ikinci adım: giren önceki adımın sağlamıdır; o bitince kesinleşir; bu adımın hatalısı iki kez düşmez', async () => {
    const x = await hazirla({ adim: 2 });
    const [op10, op20] = await adimlari(x.e);
    await baslat(x.e);
    await terminal(x.e, { tur: 'saglam', adet: 6 });
    assert.deepEqual(await sinir(x.e, op20!), { giren: 6, sayilan: 0, kesin: false });
    await bitir(x.e, 10);
    await baslat(x.e);
    await terminal(x.e, { tur: 'saglam', adet: 8 });
    await hatali(x.e, 2);
    assert.deepEqual(await sinir(x.e, op20!), { giren: 10, sayilan: 10, kesin: true });
    assert.deepEqual(await asimlar(x.e), [null, null]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 1 }, false)).durum, 200);
    assert.deepEqual(await asimlar(x.e), [null, { giren: 10, sayilan: 11 }]);
    assert.equal((await istek('operator', 'GET', `/adimli-emirler/${x.e + 100000}/is-emirleri/${op10}/giren-siniri`)).durum, 404);
  });

  test('4695 D5 kural: birden çok hammaddede en az geleni, aşağı yuvarlanır; biri kayıtsızsa giren bilinmez', () => {
    const t = (malzemeId: number, net: string, yolda = false) => ({ malzemeId, net, yolda });
    const hm = [{ malzemeId: 1, miktar: '0.2500' }, { malzemeId: 2, miktar: '1.0000' }];
    assert.equal(ilkAdimaGiren(hm, [t(1, '2.700'), t(2, '12.000')], new Set()), 10);
    assert.equal(ilkAdimaGiren(hm, [t(1, '9.000'), t(2, '7.900')], new Set()), 7);
    assert.equal(ilkAdimaGiren(hm, [t(1, '9.000')], new Set()), null);
    assert.equal(ilkAdimaGiren(hm, [t(1, '9.000'), t(2, '-1.000')], new Set()), null);
    assert.equal(ilkAdimaGiren([], [], new Set()), null);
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

  // 4722: parça işlenmiş hâliyle istasyondadır; depo kola yeniden hammadde vermez, tekrar adımı plan atamadan istasyonunda başlar.
  for (const [ad, statulu] of [['statüsüz', []], ['statülü', [10]]] as const) {
    test(`4722 ${ad}: rework kolunun tekrar adımı ham malzeme istemez; makine atanmadan kendi istasyonunda başlar ve biter`, async () => {
      const x = await hazirla({ adim: 2, statulu: [...statulu], stok: '20', teslim: '10' });
      const isteyen = async () => o().vt.tx(async (db) => (await ilkAdimlar(db, await acikEmirKimlikleri(db))).filter((i) => i.girdi.malzemeler.some((m) => m.malzemeId === x.hm)).map((i) => i.girdi.emirId));
      await baslat(x.e);
      const h = await hatali(x.e, 2);
      assert.deepEqual(await isteyen(), [x.e], 'ana emrin satırı kalır, kolun satırı yoktur');
      const y = await yonetici();
      await assert.rejects(o().vt.tx((db) => emirMalzemesiHazirla(db, y, h.kol, { kaynakKimligi: randomUUID() })), /hammadde bileşeni olan adım yok/);
      await karar(h.kayit, 'rework');
      const kolAdimlari = await o().vt.sorgu<{ id: number; op: number; m: number | null; ist: number | null }>(
        'SELECT id, op_no AS op, makine_id AS m, istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [h.kol]);
      assert.deepEqual(kolAdimlari.slice(1).map((i) => [i.m, i.ist]), [[null, null], [null, x.a.id]], 'rework adımını planlama doldurur; tekrar adımı istasyonunda, makinesi seçilmemiş');
      await o().vt.tx((db) => isEmriKaynagiYaz(db, y, kolAdimlari[1]!.id, { tur: 'makine', id: x.a.makine }));
      await bitir(x.e, 8);
      await baslat(h.kol); await bitir(h.kol, 2);
      await baslat(h.kol); await bitir(h.kol, 2);
      assert.deepEqual(await o().vt.sorgu('SELECT id FROM stok_malzeme_istegi WHERE uretim_emri_id = $1', [h.kol]), [], 'başlatma da istek açmaz');
      await baslat(x.e); await bitir(x.e, 10);
      assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['10.000', '0'], istasyonda: [], mamul: '10.000' });
    });
  }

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

  // 4728: OP20 ve OP30 başka istasyonlarda, parça OP10'un istasyonundan taşınmamıştır. Kol ve tekrar adımı parçayı ana emrin adımı gibi
  // önceki istasyondan kendisi çeker; iki istasyonda da artı ya da eksi kalıntı kalmaz.
  // statulu: hâl açan operasyonlar. ekAdim: OP20 emre sonradan eklenmiştir, parça OP10'un hâlinde kalır.
  async function ayriKur(adim = 3, g: { statulu?: number[]; ekAdim?: true; hammadde?: string } = {}) {
    const hammadde = g.hammadde ?? '10';
    const x = await hazirla({ adim, statulu: g.statulu ?? [10, 20, 30], stok: hammadde, teslim: hammadde });
    const y = await yonetici();
    const [b, c] = [await istasyon(), await istasyon()];
    const ops = await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [x.e]);
    for (const [i, m] of [[1, b.makine], [2, c.makine]] as const) await o().vt.tx((db) => isEmriKaynagiYaz(db, y, ops[i]!.id, { tur: 'makine', id: m }));
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('operator')!)))!;
    const adlar = new Map([[x.a.id, 'A'], [b.id, 'B'], [c.id, 'C']]);
    const opAdi = new Map([...x.statu].map(([op, id]) => [id, `OP${String(op)}`]));
    if (g.ekAdim === true) x.statu.set(20, x.statu.get(10)!);
    // Bakiye: istasyon, parçanın hâli ve miktarı.
    const yerler = async () => (await o().vt.sorgu<{ i: number; s: number | null; m: string }>(
      `SELECT k.istasyon_id AS i, b.statu_id AS s, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
        WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2`, [x.hm])).map((r) => `${adlar.get(r.i) ?? '?'} ${r.s === null ? 'HM' : opAdi.get(r.s)!} ${String(Number(r.m))}`).sort();
    const basla = (e: number) => o().vt.tx((db) => operatorTerminaliyle(db, () => emirBaslat(db, k, e, undefined, undefined, undefined, { refakatPartisiId: null, gerekce: null })));
    const say = async (e: number, adet: number) => {
      const r = await terminal(e, { tur: 'saglam', adet });
      assert.equal(r.durum, 200, String(r.mesaj));
      return r.uyari;
    };
    const kapat = (e: number) => o().vt.tx((db) => operatorTerminaliyle(db, () => emirBitir(db, k, e)));
    const yap = async (e: number, adet: number) => { await basla(e); const u = await say(e, adet); await kapat(e); return u; };
    const hazirMi = async (e: number, istasyonId = b.id) => (await istek<{ hazir: boolean; eksikler: unknown[] }>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: e, istasyonId })).govde;
    // OP20'de 2 hatalı, rework; ana OP20 8 ile biter; kol tekrar adımına gelmiştir. op10Sonrasi: parça OP20 başlamadan taşınıyorsa.
    const reworkKolu = async (op10Sonrasi: () => Promise<void> = () => Promise.resolve()) => {
      await yap(x.e, 10);
      await op10Sonrasi();
      await basla(x.e);
      const h = await hatali(x.e, 2);
      await karar(h.kayit, 'rework');
      await say(x.e, 8); await kapat(x.e);
      await bekleyenlereMakine(h.kol, b.makine);
      await yap(h.kol, 2);
      return h.kol;
    };
    const cikan = async (e: number) => (await istek<IstasyonSepetleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(b.id)}&uretimEmriId=${String(e)}`)).govde.cikan;
    // Terminalin gönderilecek saydığı parça: emir, adet, köken, sonraki operasyon.
    const cikanOzeti = async (e: number) => (await cikan(e)).map((s) => [s.uretimEmriId, Number(s.miktar), s.koken, s.sonraki?.opNo]);
    return { ...x, b, c, yerler, basla, say, kapat, yap, hazirMi, reworkKolu, cikan, cikanOzeti };
  }

  test('4728 rework kolu: tekrar adımı parçayı önceki istasyondan çeker, uyarı vermez; emir 10 mamulle biter, iki istasyonda da kalıntı yok', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    assert.deepEqual(await x.yerler(), ['A OP10 2', 'B OP20 8']);
    assert.deepEqual(await x.hazirMi(kol), { hazir: true, eksikler: [] }, 'başlatma hazırlığı önceki istasyondaki parçayı sayar');
    assert.equal(await x.yap(kol, 2), null, 'eksik uyarısı yok');
    assert.deepEqual(await x.yerler(), ['B OP20 10']);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol]), { sarf: ['10.000', '0'], istasyonda: [], mamul: '10.000' });
  });

  test('4728 önceki istasyondan sayımla çekilen parça burada üretilmiştir; terminalde teslim edilecek parça sayılır', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.yap(x.e, 10);
    assert.deepEqual(await x.cikanOzeti(x.e), [[x.e, 10, 'uretim', 30]], 'düz emir');
    const y = await ayriKur();
    await y.yap(await y.reworkKolu(), 2);
    assert.deepEqual(await y.cikanOzeti(y.e), [[y.e, 10, 'uretim', 30]], 'rework kolu katılınca');
  });

  test('4738 bitmiş rework kolunun ekranında kendi parçası teslim edilir; ana emrin oradaki öteki parçası kola yazılmaz', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    assert.deepEqual(await x.cikan(kol), [], 'kol OP20 tekrarını yapmadan gönderilecek parça yok');
    await x.yap(kol, 2);
    assert.deepEqual(await x.cikanOzeti(x.e), [[x.e, 10, 'uretim', 30]]);
    assert.deepEqual(await x.cikanOzeti(kol), [[x.e, 2, 'uretim', 30]]);
    const satir = (await x.cikan(kol))[0]!;
    const gonder = async (miktar: string) => {
      const c = await istek<{ mesaj?: string }>('operator', 'POST', '/stok/teslimler/gonder', {
        malzemeId: satir.malzemeId, statuId: satir.statuId, miktar, uretimEmriId: satir.uretimEmriId, kaynak: { istasyonId: x.b.id }, hedef: { istasyonId: x.c.id }, not: null, kaynakKimligi: randomUUID(), kartOnayi: true,
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    await gonder('9');
    assert.deepEqual(await x.cikanOzeti(kol), [[x.e, 1, 'uretim', 30]], 'orada kalandan fazlası gösterilmez');
    await gonder('1');
    assert.deepEqual((await x.cikan(kol)).filter((s) => Number(s.miktar) > 0), []);
  });

  // 4909: OP20'de 4 adetlik kol ayrılır, OP30'da birleşir; ana emir OP20'yi 6 ile bitirir. sepet: istasyonun sepetindeki dolu satırlar.
  const kolKur = async (birlesme = 30, adim = 3, hazirlik: (x: Awaited<ReturnType<typeof ayriKur>>) => Promise<unknown> = () => Promise.resolve()) => {
    const x = await ayriKur(adim);
    await hazirlik(x);
    await x.yap(x.e, 10);
    const kol = await bol(x.e, 2, 4, birlesme);
    await x.yap(x.e, 6);
    await bekleyenlereMakine(kol, x.b.makine);
    const sepet = async (istasyonId: number, uretimEmriId?: number) => (await istek<IstasyonSepetiCevabi>('operator', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(istasyonId)}`)).govde.satirlar
      .filter((s) => s.uretimEmriId !== null && Number(s.miktar) > 0 && (uretimEmriId === undefined || s.uretimEmriId === uretimEmriId));
    const gonder = async (e: number, miktar: number) => {
      const s = (await x.cikan(e))[0]!;
      const c = await istek<{ teslim: { id: number; surum: number } } & Hata>('operator', 'POST', '/stok/teslimler/gonder', {
        malzemeId: s.malzemeId, statuId: s.statuId, miktar: String(miktar), uretimEmriId: s.uretimEmriId, kaynak: { istasyonId: x.b.id }, hedef: { istasyonId: x.c.id }, not: null, kaynakKimligi: randomUUID(), kartOnayi: true,
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.teslim;
    };
    const teslimIsle = async (t: { id: number; surum: number }, yol: 'teslim-al' | 'reddet' | 'iptal-et', ek: object = {}) => {
      const c = await istek<Hata>('operator', 'POST', `/stok/teslimler/${String(t.id)}/${yol}`, { surum: t.surum, ...ek });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    return { ...x, kol, sepet, gonder, teslimIsle };
  };

  test('4909 kol bitmeden son adımından çıkan parçanın yeri birleşme adımıdır; oraya varan parça orada işlenir, kol katılınca emrindir', async () => {
    const x = await kolKur();
    await x.basla(x.kol);
    await x.say(x.kol, 2);
    assert.deepEqual(await x.cikanOzeti(x.kol), [[x.kol, 2, 'uretim', 30]]);
    const gelecek = (await istek<{ satirlar: { uretimEmriId: number | null; miktar: string }[] }>('operator', 'GET', `/stok/teslim-kutusu/sepet/gelecek?istasyonId=${String(x.c.id)}`)).govde.satirlar;
    assert.deepEqual(gelecek.map((s) => [s.uretimEmriId, Number(s.miktar)]).sort(), [[x.e, 6], [x.kol, 2]].sort(), 'her emrin hazır parçası bir kez');
    await x.teslimIsle(await x.gonder(x.kol, 2), 'teslim-al', { alinan: '2' });
    assert.deepEqual((await x.sepet(x.c.id)).map((s) => [s.uretimEmriId, Number(s.miktar), s.koken, s.sonraki, s.sonrakiYok, s.sonrakiAdim?.opNo]), [[x.kol, 2, 'teslim', null, 'ayni-istasyon', 30]]);
    await x.say(x.kol, 2);
    await x.kapat(x.kol);
    assert.deepEqual((await x.sepet(x.c.id)).map((s) => [s.uretimEmriId, Number(s.miktar)]), [[x.e, 2]]);
    assert.deepEqual(await x.cikanOzeti(x.kol), [[x.e, 2, 'uretim', 30]], 'kol bitince öneri aynı');
    assert.deepEqual(await x.yerler(), ['B OP20 8', 'C OP20 2']);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, x.kol]), { sarf: ['10.000', '0'], istasyonda: [], mamul: '10.000' });
  });

  for (const son of ['teslim-al', 'reddet', 'iptal-et'] as const) test(`4909 kol katılırken yolda olan parça sonra ${son} ile kapanır; parça emrindir, toplam 10 kalır`, async () => {
    const x = await kolKur();
    await x.basla(x.kol);
    await x.say(x.kol, 2);
    const t = await x.gonder(x.kol, 2);
    await x.say(x.kol, 2);
    await x.kapat(x.kol);
    assert.deepEqual(await x.yerler(), ['B OP20 10'], 'yoldaki parça alınana kadar çıktığı yerdedir');
    await x.teslimIsle(t, son, son === 'teslim-al' ? { alinan: '2' } : son === 'reddet' ? { neden: 'ORN neden' } : {});
    assert.deepEqual(await x.yerler(), son === 'teslim-al' ? ['B OP20 8', 'C OP20 2'] : ['B OP20 10']);
    assert.deepEqual((await x.sepet(x.b.id, x.kol)).concat(await x.sepet(x.c.id, x.kol)), [], 'katılmış kolun adına satır kalmaz');
    const emrin = async (i: number) => (await x.sepet(i, x.e)).reduce((n, s) => n + Number(s.miktar), 0);
    assert.deepEqual([await emrin(x.b.id), await emrin(x.c.id)], son === 'teslim-al' ? [8, 2] : [10, 0]);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, x.kol]), { sarf: ['10.000', '0'], istasyonda: [], mamul: '10.000' });
  });

  const op30Burada = async (y: Awaited<ReturnType<typeof ayriKur>>) => {
    const op30 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [y.e]))!.id;
    await o().vt.tx(async (db) => isEmriKaynagiYaz(db, await yonetici(), op30, { tur: 'makine', id: y.b.makine }));
  };
  test('4909 birleşme adımı aynı istasyondaysa teslim istenmez; kol bitmeden basılan etiket kol katılınca da sayılır, ikinci kez basılmaz', async () => {
    const x = await kolKur(30, 3, op30Burada);
    await x.basla(x.kol);
    await x.say(x.kol, 4);
    const s = (await x.cikan(x.kol))[0]!;
    assert.deepEqual([s.sonraki, s.sonrakiYok, s.sonrakiAdim?.opNo], [null, 'ayni-istasyon', 30]);
    const bas = (uretimEmriId: number) => istek<{ etiket: { miktar: string }; etiketsiz: string } & Hata>('operator', 'POST', '/stok/uretim-etiketleri', {
      istasyonId: x.b.id, malzemeId: s.malzemeId, partiId: s.partiId, statuId: s.statuId, uretimEmriId, kaynakKimligi: randomUUID(),
    });
    const e1 = await bas(x.kol);
    assert.equal(e1.durum, 200, JSON.stringify(e1.govde));
    await x.kapat(x.kol);
    const emrin = await x.sepet(x.b.id, x.e);
    assert.deepEqual(emrin.map((r) => [Number(r.miktar), Number(r.etiketlenen ?? 0)]), [[10, 4]]);
    const e2 = await bas(x.e);
    assert.equal(e2.durum, 200, JSON.stringify(e2.govde));
    assert.deepEqual([Number(e2.govde.etiket.miktar), Number(e2.govde.etiketsiz)], [6, 0], 'kolun etiketli 4 parçası yeniden basılmaz');
  });

  test('4909 kolun etiketli parçası kol katıldıktan sonra emirden gönderilince etiketi de gider; kalan 6 parça etiketsizdir', async () => {
    const x = await kolKur(30, 3, op30Burada);
    await x.basla(x.kol);
    await x.say(x.kol, 4);
    const s = (await x.cikan(x.kol))[0]!;
    const e = await istek<Hata>('operator', 'POST', '/stok/uretim-etiketleri', {
      istasyonId: x.b.id, malzemeId: s.malzemeId, partiId: s.partiId, statuId: s.statuId, uretimEmriId: x.kol, kaynakKimligi: randomUUID(),
    });
    assert.equal(e.durum, 200, JSON.stringify(e.govde));
    await x.kapat(x.kol);
    const ozet = async () => (await x.sepet(x.b.id, x.e)).map((r) => [Number(r.miktar), Number(r.etiketlenen ?? 0)]);
    assert.deepEqual(await ozet(), [[10, 4]]);
    await x.gonder(x.e, 4);
    assert.deepEqual(await ozet(), [[6, 0]]);
  });

  test('4909 kolun kalanından biri hurda çıkınca birleşme adımına giden parça sahipsiz kalmaz; iki kol ayrı satırdır', async () => {
    const x = await kolKur();
    await x.basla(x.kol);
    await x.say(x.kol, 2);
    await x.teslimIsle(await x.gonder(x.kol, 2), 'teslim-al', { alinan: '2' });
    const hurdaNedeniId = (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id;
    assert.equal((await terminal(x.kol, { tur: 'hurda', adet: 1, hurdaNedeniId })).durum, 200);
    await x.say(x.kol, 1);
    await x.kapat(x.kol);
    assert.deepEqual((await x.sepet(x.c.id)).map((s) => [s.uretimEmriId, Number(s.miktar)]), [[x.e, 2]]);
    await x.yap(x.e, 9);
    assert.deepEqual((await sonuc(x, [x.e, x.kol])).mamul, '9.000');
    assert.deepEqual(await x.yerler(), []);

    const y = await ayriKur();
    await y.yap(y.e, 10);
    const kollar = [await bol(y.e, 2, 3, 30), await bol(y.e, 2, 2, 30)];
    for (const [i, k] of kollar.entries()) {
      await bekleyenlereMakine(k, y.b.makine);
      await y.basla(k);
      await y.say(k, i + 1);
      const d = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${String(k)}/duraklat`, {});
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
    }
    for (const [i, k] of kollar.entries()) assert.deepEqual(await y.cikanOzeti(k), [[k, i + 1, 'uretim', 30]]);
  });

  test('4909 birleşme adımı bitmiş, üst emir kapalı ya da kol sona kadar ayrıysa son adımın yeri depodur', async () => {
    const x = await kolKur();
    await x.basla(x.kol);
    await x.say(x.kol, 1);
    const yeri = async () => (await x.cikan(x.kol)).map((s) => [s.sonraki?.opNo ?? null, s.sonrakiYok]);
    assert.deepEqual(await yeri(), [[30, null]]);
    const op30 = async (sql: string) => o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET ${sql} WHERE uretim_emri_id = $1 AND op_no = 30`, [x.e]);
    await op30('istasyon_id = NULL, makine_id = NULL');
    assert.deepEqual(await yeri(), [[null, 'son-adim']], 'istasyonsuz');
    await op30(`istasyon_id = ${String(x.c.id)}, makine_id = ${String(x.c.makine)}`);
    assert.deepEqual(await yeri(), [[30, null]]);
    await op30("durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 0");
    assert.deepEqual(await yeri(), [[null, 'son-adim']], 'birleşme adımı bitmiş');
    await op30("durum = 'bekliyor', baslama = NULL, bitis = NULL, saglam_adet = NULL");
    await o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = NULL WHERE id = $1', [x.kol]);
    assert.deepEqual(await yeri(), [[null, 'son-adim']], 'birleşmesiz');
    await o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = 30 WHERE id = $1', [x.kol]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL WHERE id = $1", [x.e]);
    assert.deepEqual(await yeri(), [[null, 'son-adim']], 'üst kapalı');
  });

  for (const k of ['hurda', 'red', 'rework', 'kabul'] as const) test(`4804: terminalde girilen hatalı parça karar beklerken makinenin karar bekleyenidir; ${k} kararından sonra değildir`, async () => {
    const x = await ayriKur();
    const bekleyen = async () => [...(await o().vt.tx((db) => makineSayimAnlari(db, [x.a.makine], '2020-01-01T00:00:00Z', '2099-01-01T00:00:00Z'))).values()].flat().reduce((t, a) => t + a.kararBekleyen, 0);
    await x.basla(x.e);
    await x.say(x.e, 5);
    const h = await hatali(x.e, 3);
    assert.equal(await bekleyen(), 3);
    await karar(h.kayit, k);
    assert.equal(await bekleyen(), 0);
  });

  test('4728 planlamanın böldüğü kol: ilk adımı parçayı üst emrin bıraktığı istasyondan çeker', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    const kol = await bol(x.e, 2, 2, 30);
    await x.yap(x.e, 8);
    await bekleyenlereMakine(kol, x.b.makine);
    assert.equal(await x.yap(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['B OP20 10']);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol]), { sarf: ['10.000', '0'], istasyonda: [], mamul: '10.000' });
  });

  test('4728 kolun yalnız bölünen adımı üst emre bakar; sonraki adımının önceki yeri kolun kendi istasyonudur', async () => {
    const x = await ayriKur(4);
    await x.yap(x.e, 10);
    const kol = await bol(x.e, 2, 2, 40);
    await bekleyenlereMakine(kol, x.b.makine);
    const [op20, op30] = await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [kol]);
    await o().vt.tx(async (db) => isEmriKaynagiYaz(db, await yonetici(), op30!.id, { tur: 'makine', id: x.c.makine }));
    const { a, b, yer } = await o().vt.tx(async (db) => ({
      a: await istasyonKonumuBul(db, x.a.id, 'istasyonId'), b: await istasyonKonumuBul(db, x.b.id, 'istasyonId'),
      yer: await adimRotaYerleri(db, [op20!, op30!].map((i) => ({ isEmriId: i.id, uretimEmriId: kol }))),
    }));
    assert.deepEqual([yer.get(op20!.id)!, yer.get(op30!.id)!].map((y) => [y.oncekiIstasyonKonumlari, y.ustEmirler]), [[[a], [x.e]], [[b], []]]);
  });

  test('4728 iki kol aynı anda sayar: birlikte ana emrin bıraktığı 10\'u aşmaz, birinin aldığını öteki ve ana emir ikinci kez almaz, başka emrin parçası yerinde', async () => {
    for (const [s1, s2, eksik] of [[5, 4, 0], [6, 6, 2]] as const) {
      const x = await ayriKur();
      await x.yap(x.e, 10);
      const kollar = [await bol(x.e, 2, 5, 30), await bol(x.e, 2, 4, 30)] as const;
      for (const [k, m] of [[kollar[0], x.b.makine], [kollar[1], x.c.makine]] as const) { await bekleyenlereMakine(k, m); await x.basla(k); }
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 20 WHERE malzeme_id = $1 AND statu_id = $2', [x.hm, x.statu.get(10)]);
      const eksi = async () => Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(-miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.hm]))!.m);
      const r = await Promise.all([terminal(kollar[0], { tur: 'saglam', adet: s1 }), terminal(kollar[1], { tur: 'saglam', adet: s2 })]);
      assert.deepEqual(r.map((c) => c.durum), [200, 200]);
      assert.ok((await x.yerler()).includes(`A OP10 ${String(eksik > 0 ? 20 : 21)}`), JSON.stringify(await x.yerler()));
      assert.equal(await eksi(), eksik, 'on parçayı aşan sayım eksiye düşer');
      for (const k of kollar) await x.kapat(k);
      await x.basla(x.e); await x.say(x.e, 1);
      assert.ok((await x.yerler()).includes('A OP10 20'), 'başka emrin 20 parçası');
      assert.equal(await eksi(), eksik > 0 ? eksik + 1 : 0);
    }
  });

  test('4728 ana emre katılmış kolun parçasını ana emir alınca öteki kolun payı eksilmez', async () => {
    const x = await ayriKur(4);
    await x.yap(x.e, 10);
    const plan = await bol(x.e, 2, 2, 40);
    await bekleyenlereMakine(plan, x.b.makine);
    await x.basla(x.e);
    const h = await hatali(x.e, 1);
    await karar(h.kayit, 'rework');
    await x.say(x.e, 7); await x.kapat(x.e);
    await bekleyenlereMakine(h.kol, x.b.makine);
    await x.yap(h.kol, 1); await x.yap(h.kol, 1);
    await bekleyenlereMakine(x.e, x.c.makine);
    await x.yap(x.e, 8);
    await x.yap(plan, 2);
    assert.deepEqual(await x.yerler(), ['B OP20 2', 'C OP30 8']);
    await bekleyenlereMakine(plan, x.c.makine);
    assert.equal(await x.yap(plan, 2), null);
    assert.deepEqual(await x.yerler(), ['C OP30 10']);
  });

  test('4728 bozuk veride emirler birbirinin üstü görünürse kök araması durur', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    const kol = await bol(x.e, 2, 2, 30);
    const adim = (await o().vt.tek<{ id: number; sira: number }>('SELECT id, sira FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [kol]))!;
    const ustYaz = (ust: number | null, sira: number | null) => o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = $3 WHERE id = $1', [x.e, ust, sira]);
    await ustYaz(kol, adim.sira);
    try {
      assert.equal((await o().vt.tx((db) => adimKokleri(db, [adim.id]))).length, 20);
    } finally {
      // Döngü kalırsa bütün emirleri okuyan sonraki testler zaman aşımına düşer.
      await ustYaz(null, null);
    }
  });

  test('4728 ana emre katılmış rework kolunun bıraktığı parça, sonradan bölünen kolun da girdisidir', async () => {
    const x = await ayriKur();
    await x.basla(x.e);
    const h = await hatali(x.e, 2);
    await karar(h.kayit, 'rework');
    await x.say(x.e, 8); await x.kapat(x.e);
    await bekleyenlereMakine(h.kol, x.a.makine);
    await x.yap(h.kol, 2); await x.yap(h.kol, 2);
    assert.deepEqual(await x.yerler(), ['A OP10 10']);
    const kol = await bol(x.e, 2, 9, 30);
    await bekleyenlereMakine(kol, x.b.makine);
    assert.equal(await x.yap(kol, 9), null, '8 ana emrin, 2 katılmış kolun parçası; 9 sayım eksiye düşmez');
    assert.deepEqual(await x.yerler(), ['A OP10 1', 'B OP20 9']);
  });

  test('4728 adımın bütünü hatalı: emirdeki tekrar adımı parçayı hatalı adımın önceki istasyonundan çeker', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.basla(x.e);
    const h = await hatali(x.e, 10);
    assert.equal(h.kolAcildi, false);
    await karar(h.kayit, 'rework');
    for (const a of await o().vt.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND op_no < 30", [x.e])) {
      await o().vt.tx(async (db) => isEmriKaynagiYaz(db, await yonetici(), a.id, { tur: 'makine', id: x.b.makine }));
    }
    await x.yap(x.e, 10);
    assert.equal(await x.yap(x.e, 10), null);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [], mamul: '10.000' });
  });

  // Rework adımında önceki adımın parçası aranmaz: parça hatalı adımın girdisi hâlinde durur. İkinci emir, aynı hâldeki yabancı parçadır.
  // OP10'un istasyonunda bekleyen parçanın gideceği operasyon.
  const oncekininSonrakisi = async (x: Kurulum) => (await istek<IstasyonSepetleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(x.a.id)}&uretimEmriId=${String(x.e)}`)).govde.cikan.map((s) => [Number(s.miktar), s.sonraki?.opNo]);

  test('4755 adımın bütünü hatalı: rework adımı parça eksik demez, başka işin parçasını önermez; tekrar adımı kendi parçasını gösterir', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.basla(x.e);
    const h = await hatali(x.e, 10);
    await karar(h.kayit, 'rework');
    const d = await istasyon();
    const y = await yonetici();
    const adimlar = await o().vt.sorgu<{ id: number; op: number }>("SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND op_no < 30 ORDER BY op_no", [x.e]);
    assert.deepEqual(adimlar.map((a) => a.op), [26, 27]);
    for (const a of adimlar) await o().vt.tx((db) => isEmriKaynagiYaz(db, y, a.id, { tur: 'makine', id: a.op === 26 ? d.makine : x.b.makine }));
    // C'de emirsiz, OP20 hâlinde parça: rework adımının eskiden önerdiği.
    await o().sahip.sorgu(`INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, NULL, $3, 'serbest', 9, now())`,
      [x.hm, await o().vt.tx((db) => istasyonKonumuBul(db, x.c.id, 'istasyonId')), x.statu.get(20)!]);
    type Isler = { isler: { opNo: number; malzemeler: { istasyonda: string; eksik: boolean; yerler: { istasyonId: number | null; miktar: string; buEmrin: boolean }[] }[] }[] };
    const malzemeler = async (istasyonId: number) => (await istek<Isler>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(istasyonId)}`)).govde.isler
      .map((i) => [i.opNo, i.malzemeler.map((m) => [m.eksik, m.yerler.map((r) => [r.istasyonId, Number(r.miktar), r.buEmrin])])]);
    assert.deepEqual(await malzemeler(d.id), [], 'rework adımının stoktan parçası yoktur');
    assert.deepEqual(await x.hazirMi(x.e, d.id), { hazir: true, eksikler: [] });
    const uyari = (op: number, istasyonId: number) => o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: x.e, isEmriId: adimlar.find((a) => a.op === op)!.id, istasyonId }));
    assert.equal(await uyari(26, d.id), null);
    assert.deepEqual(await malzemeler(x.b.id), [[27, [[true, [[x.a.id, 10, true]]]]]]);
    assert.deepEqual(await oncekininSonrakisi(x), [[10, 27]], 'önceki istasyondaki parça tekrar adımına gider');
    const durumYaz = (durum: string) => o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET durum = '${durum}', ${durum === 'tamam' ? 'bitis = now(), saglam_adet = 0' : 'bitis = NULL, saglam_adet = NULL'} WHERE uretim_emri_id = $1 AND op_no = 20`, [x.e]);
    await durumYaz('calisiyor');
    assert.deepEqual(await oncekininSonrakisi(x), [[10, 20]], 'hatalı adım yeniden açıldıysa parça ondan geçer');
    await durumYaz('tamam');
    await x.yap(x.e, 10);
    assert.equal(await x.yap(x.e, 10), null, 'tekrar adımı parçayı hatalı adımın önceki istasyonundan çeker');
    assert.deepEqual(await x.yerler(), ['B OP20 10', 'C OP20 9'], 'yabancı parçaya dokunulmaz');
    assert.deepEqual(await x.cikanOzeti(x.e), [[x.e, 10, 'uretim', 30]], 'biten kalite kararı değil OP30 sıradadır');
  });

  test('4755 adımın bir kısmı hatalı: önceki istasyonda bekleyen parça yine OP20 der; hatalı kayıt iptal edilince de', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.basla(x.e);
    await x.say(x.e, 5);
    const h = await hatali(x.e, 1);
    assert.deepEqual((await oncekininSonrakisi(x)).map((s) => s[1]), [20]);
    const iptal = await istek('operator', 'POST', `/uretim-emirleri/${String(x.e)}/hatali-kayitlari/${String(h.kayit)}/iptal`);
    assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
    assert.deepEqual(await oncekininSonrakisi(x), [[5, 20]]);
  });

  test('4755 adımın bütünü hatalı, kayıt iptal: atlanan operasyon yoktur, parça yine OP20 der', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.basla(x.e);
    const h = await hatali(x.e, 10);
    assert.deepEqual(await oncekininSonrakisi(x), [[10, 27]]);
    // Bugün bu kayıt uçtan iptal edilemez (kol açılmadı); sorgu iptal kaydına bağlı kalmamalı.
    await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = now(), iptal_kisi_id = kisi_id WHERE id = $1', [h.kayit]);
    assert.deepEqual(await oncekininSonrakisi(x), [[10, 20]]);
  });

  test('4755 adımın bütünü hatalı, karar kabul: parçanın sıradaki yeri biten kalite kararı değil OP30', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await x.basla(x.e);
    const h = await hatali(x.e, 10);
    await karar(h.kayit, 'kabul');
    assert.deepEqual(await x.yerler(), ['B OP20 10']);
    assert.deepEqual((await x.cikan(x.e)).map((s) => s.sonraki?.opNo), [30]);
  });

  test('4755 kartla sepete eklenen parçanın önerilen yeri de biten kalite kararı değil sıradaki operasyondur', async () => {
    const x = await ayriKur(3, { statulu: [] });
    await x.basla(x.e);
    const h = await hatali(x.e, 10);
    await karar(h.kayit, 'kabul');
    const kart = (await o().vt.tek<{ id: number; partiId: number }>('SELECT id::int, parti_id::int AS "partiId" FROM stok_refakat_partisi WHERE uretim_emri_id = $1', [x.e]))!;
    const konum = await o().vt.tx((db) => istasyonKonumuBul(db, x.a.id, 'istasyonId'));
    const c = await istek<{ satirlar: { refakat: { id: number } | null; hedef: { istasyonId: number | null } | null }[] } & Hata>('operator', 'POST', '/stok/sepet/satir-ekle', {
      malzemeId: x.hm, miktar: '10', kaynakKonumId: konum, partiId: kart.partiId, refakatPartisiId: kart.id,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(c.govde.satirlar.filter((s) => s.refakat?.id === kart.id).map((s) => s.hedef?.istasyonId), [x.b.id]);
  });

  test('4728 kolda yeniden hatalı: kolun kolu da parçayı ana emrin önceki istasyonundan çeker', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    await x.basla(kol);
    const h = await hatali(kol, 1);
    assert.equal(h.kolAcildi, true);
    await karar(h.kayit, 'rework');
    assert.equal(await x.say(kol, 1), null); await x.kapat(kol);
    assert.deepEqual(await x.yerler(), ['A OP10 1', 'B OP20 9']);
    await bekleyenlereMakine(h.kol, x.b.makine);
    await x.yap(h.kol, 1);
    assert.equal(await x.yap(h.kol, 1), null);
    assert.deepEqual(await x.yerler(), ['B OP20 10'], '4735: parça OP30\'dan geçmeden mamule girmez');
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol, h.kol]), { sarf: ['10.000', '0', '0'], istasyonda: [], mamul: '10.000' });
  });

  test('4735 kabul edilen parçanın kolu kaçırdığı OP30\'da parçayı hatalı adımın istasyonundan çeker', async () => {
    const x = await ayriKur(4);
    await x.yap(x.e, 10);
    await x.basla(x.e);
    const h = await hatali(x.e, 1);
    await x.say(x.e, 9); await x.kapat(x.e);
    await bekleyenlereMakine(x.e, x.c.makine);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 30", [x.e]);
    await x.yap(x.e, 9);
    await karar(h.kayit, 'kabul');
    assert.deepEqual(await x.yerler(), ['B OP20 1', 'C OP30 9']);
    await bekleyenlereMakine(h.kol, x.c.makine);
    assert.equal(await x.yap(h.kol, 1), null);
    assert.deepEqual(await x.yerler(), ['C OP30 10']);
  });

  // Kardeş kolun kaçırdığı OP30, kabul edilen parçayı OP20 hâlinde alır; hatalı adım öteki koldadır.
  test('4735 kardeş kolda karar beklerken OP30 9 ile biter; kabul edilen parça OP30\'u kolda yapar, OP40 10 ile biter, kalıntı yok', async () => {
    const x = await ayriKur(4);
    const kol = await x.reworkKolu();
    await x.basla(kol);
    const h = await hatali(kol, 1);
    await x.say(kol, 1); await x.kapat(kol);
    await bekleyenlereMakine(x.e, x.c.makine);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 30", [x.e]);
    await x.yap(x.e, 9);
    await karar(h.kayit, 'kabul');
    await bekleyenlereMakine(h.kol, x.c.makine);
    assert.equal(await x.yap(h.kol, 1), null);
    await x.yap(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol, h.kol]), { sarf: ['10.000', '0', '0'], istasyonda: [], mamul: '10.000' });
  });

  test('4728 kolda hurda ve düzeltme: hurda önceki istasyondan düşer; geri alınan hurda oraya döner, geri alınan sağlam ana emirdeki gibi sayıldığı istasyonda önceki hâline döner', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    await x.basla(kol);
    const hurdaNedeniId = (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id;
    const hurda = await terminal(kol, { tur: 'hurda', adet: 1, hurdaNedeniId });
    assert.deepEqual([hurda.durum, hurda.uyari], [200, null], String(hurda.mesaj));
    assert.deepEqual(await x.yerler(), ['A OP10 1', 'B OP20 8']);
    assert.equal(await x.say(kol, 1), null);
    assert.deepEqual(await x.yerler(), ['B OP20 9']);
    for (const g of [{ tur: 'hurda', adet: -1, hurdaNedeniId }, { tur: 'saglam', adet: -1 }] as const) {
      const r = await terminal(kol, g, false);
      assert.equal(r.durum, 200, String(r.mesaj));
    }
    assert.deepEqual(await x.yerler(), ['A OP10 1', 'B OP10 1', 'B OP20 8']);
  });

  test('4728 önceki istasyondaki başka emrin parçası kola düşülmez; kolun payını aşan sayım kendi istasyonunda eksiye düşer', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = miktar + 5 WHERE malzeme_id = $1 AND statu_id = $2 AND miktar = 2", [x.hm, x.statu.get(10)]);
    await x.basla(kol);
    assert.equal(await x.say(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['A OP10 5', 'B OP20 10']);
    assert.match(String(await x.say(kol, 1)), /1 eksik; eksiye düştü/);
    assert.deepEqual(await x.yerler(), ['A OP10 5', 'B OP10 -1', 'B OP20 11'], 'başka emrin 5 parçası yerinde');
  });

  test('4728 parça istasyonda değil ara alandaysa (OP10\'un rota çıkışı ya da akıştan bırakılan yer) kol oradan çeker', async () => {
    for (const yol of ['rota', 'akis'] as const) {
      const x = await ayriKur();
      const ka = (await o().vt.tek<{ id: number; depo: number }>("SELECT id, depo_id AS depo FROM stok_konum WHERE istasyon_id = $1 AND tur = 'istasyon'", [x.a.id]))!;
      const ara = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, $2, 'ara_alan', 'ORN ara') RETURNING id", [ka.depo, `ORN-4728-${yol.toUpperCase()}`]))!.id;
      const op10 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [x.e]))!.id;
      const kol = await x.reworkKolu(async () => {
        if (yol === 'rota') {
          await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, NULL, $2)', [op10, ara]);
          await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $1 WHERE malzeme_id = $2 AND konum_id = $3', [ara, x.hm, ka.id]);
          return;
        }
        const c = await istek<Hata>('operator', 'POST', '/stok/teslimler/gonder', {
          malzemeId: x.hm, miktar: '10', statuId: x.statu.get(10), kaynak: { konumId: ka.id }, hedef: { konumId: ara }, uretimEmriId: x.e, kaynakKimligi: randomUUID(), birak: true,
          akis: { isEmriId: op10, gerekce: 'ORN tezgah dolu' },
        });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      });
      assert.deepEqual(await x.yerler(), ['? OP10 2', 'B OP20 8'], yol);
      assert.deepEqual(await x.hazirMi(kol), { hazir: true, eksikler: [] }, yol);
      assert.equal(await x.yap(kol, 2), null, yol);
      assert.deepEqual(await x.yerler(), ['B OP20 10'], yol);
    }
  });

  test('4728 üst emrin partisindeki parça kolun istasyonuna taşınmışsa kol onu eksik saymaz ve düşer', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    await o().sahip.sorgu(
      `WITH p AS (INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $5, 'ORN-4728') RETURNING id)
       UPDATE stok_bakiye SET parti_id = (SELECT id FROM p), konum_id = (SELECT id FROM stok_konum WHERE istasyon_id = $3 AND tur = 'istasyon')
        WHERE malzeme_id = $1 AND statu_id = $4`, [x.hm, x.e, x.b.id, x.statu.get(10), kisiler.get('yonetici')]);
    // Başka istasyonda aynı parçadan (başka emrin) durması eksik saymaya yol açmaz.
    const ck = await o().vt.tx((db) => istasyonKonumuBul(db, x.c.id, 'istasyonId'));
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', '5', now())", [x.hm, ck, x.statu.get(10)]);
    assert.deepEqual(await x.yerler(), ['B OP10 2', 'B OP20 8', 'C OP10 5']);
    assert.deepEqual(await x.hazirMi(kol), { hazir: true, eksikler: [] });
    // Teslim uyarısı kurulumda kapalıdır (4672); açıkken de istasyondaki parça için söylenmez.
    const teslimUyarisi = (acik: boolean) => o().sahip.sorgu(
      "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.uyari-parca-teslim', $1::jsonb, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [JSON.stringify(acik), kisiler.get('yonetici')]);
    await teslimUyarisi(true);
    try {
      const adim = (await o().vt.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20", [kol]))!.id;
      assert.equal(await o().vt.tx((db) => uretimGirdiUyarisi(db, { uretimEmriId: kol, isEmriId: adim, istasyonId: x.b.id, stokYok: true })), null);
    } finally { await teslimUyarisi(false); }
    assert.equal(await x.yap(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['B OP20 10', 'C OP10 5']);
  });

  // 4719: istasyonda duran başka emrin payı düşülmez.
  test('4728 kolun istasyonunda aynı lotta başka emrin payı dururken kol yalnız kendi parçasını alır', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    const baska = await emirAc(x.mm, x.hm, x.a.makine, 3);
    const op10 = x.statu.get(10)!;
    await o().sahip.sorgu(
      `UPDATE stok_bakiye SET miktar = miktar + 5, konum_id = (SELECT id FROM stok_konum WHERE istasyon_id = $3 AND tur = 'istasyon')
        WHERE malzeme_id = $1 AND statu_id = $2 AND miktar = 2`, [x.hm, op10, x.b.id]);
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id = $2', [x.hm, op10]);
    for (const [e, m] of [[kol, 2], [baska, 5]] as const) {
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)', [x.hm, op10, e, m]);
    }
    // Ayrılmamış 3 parça başka istasyonda: kolun kullanabileceği toplam artar, sınırı istasyondaki pay koyar.
    const ck = await o().vt.tx((db) => istasyonKonumuBul(db, x.c.id, 'istasyonId'));
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', '3', now())", [x.hm, ck, op10]);
    assert.deepEqual(await x.yerler(), ['B OP10 7', 'B OP20 8', 'C OP10 3']);
    assert.deepEqual(await x.hazirMi(kol), { hazir: true, eksikler: [] });
    await x.basla(kol);
    assert.equal(await x.say(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['B OP10 5', 'B OP20 10', 'C OP10 3']);
    assert.match(String(await x.say(kol, 1)), /1 eksik; eksiye düştü/);
    const satirlar = await o().vt.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 ORDER BY miktar', [x.hm, op10]);
    assert.deepEqual(satirlar.map((r) => Number(r.m)), [-1, 3, 5], 'başka emrin 5 parçası yerinde');
  });

  // 4743: hâl değiştirmeyen adım stokta hareket yazmaz; parça ondan önceki adımın istasyonunda kalır ve sonraki adım oradan düşer.
  test('4743 emre eklenen ara adımdan sonra parça gerçekten durduğu istasyondan düşer; başka emrin parçası yerinde kalır, fazlası eksiye düşer', async () => {
    const x = await ayriKur(3, { statulu: [10], ekAdim: true });
    await x.yap(x.e, 10);
    await x.yap(x.e, 10);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 5 WHERE malzeme_id = $1 AND statu_id = $2', [x.hm, x.statu.get(10)]);
    assert.deepEqual(await x.yerler(), ['A OP10 15'], 'ara adım parçayı taşımaz');
    assert.deepEqual(await x.hazirMi(x.e, x.c.id), { hazir: true, eksikler: [] });
    await x.basla(x.e);
    assert.equal(await x.say(x.e, 10), null, 'eksik uyarısı yok');
    assert.deepEqual(await x.yerler(), ['A OP10 5']);
    assert.match(String(await x.say(x.e, 1)), /1 eksik; eksiye düştü/);
    assert.deepEqual(await x.yerler(), ['A OP10 5', 'C OP10 -1']);
  });

  test('4743 ara adımın istasyonunda teslim alınan parça oradan, kalanı önceki istasyondan düşer', async () => {
    const x = await ayriKur(3, { statulu: [10], ekAdim: true });
    await x.yap(x.e, 10);
    const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.hm, miktar: '4', statuId: x.statu.get(10), kaynak: { istasyonId: x.a.id }, hedef: { istasyonId: x.b.id }, uretimEmriId: x.e, kartOnayi: true, kaynakKimligi: randomUUID(),
    });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '4' })).durum, 200);
    await x.yap(x.e, 10);
    assert.deepEqual(await x.yerler(), ['A OP10 6', 'B OP10 4']);
    await x.basla(x.e);
    assert.equal(await x.say(x.e, 4), null);
    assert.deepEqual(await x.yerler(), ['A OP10 6'], 'en yakın istasyon önce');
    assert.equal(await x.say(x.e, 6), null);
    assert.deepEqual(await x.yerler(), []);
  });

  test('4743 önceki istasyonların kilidi kimlik sırasıyla alınır: ilkini bekleyen sayım ötekini tutmaz', async () => {
    const KILIT = 'stok.oncul-istasyon-neti';
    const x = await ayriKur(3, { statulu: [10], ekAdim: true });
    await x.yap(x.e, 10); await x.yap(x.e, 10);
    await x.basla(x.e);
    const [ak, bk] = await o().vt.tx(async (db) => [await istasyonKonumuBul(db, x.a.id, 'istasyonId'), await istasyonKonumuBul(db, x.b.id, 'istasyonId')] as const);
    assert.ok(ak < bk, 'ön koşul: uzaktaki istasyonun kimliği küçük');
    let sayim: Promise<unknown> | undefined;
    await o().vt.tx(async (db) => {
      await islemKilidiAl(db, KILIT, ak);
      sayim = x.say(x.e, 10);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      assert.equal(await islemKilidiDene(db, KILIT, bk), true);
    });
    assert.equal(await sayim, null);
    assert.deepEqual(await x.yerler(), []);
  });

  test('4743 arka arkaya hâlsiz adımlar: hammadde ilk istasyondan bir kez düşer', async () => {
    const x = await ayriKur(4, { statulu: [] });
    for (let i = 0; i < 3; i += 1) assert.equal(await x.yap(x.e, 10), null);
    assert.deepEqual(await x.yerler(), ['A HM 10']);
    await bekleyenlereMakine(x.e, x.b.makine);
    assert.equal(await x.yap(x.e, 10), null);
    assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [], mamul: '10.000' });
  });

  test('4743 kendi çıktı kartını giren adımın gerisine bakılmaz: ilk istasyona emre verilmiş aynı parça sonraki adımın girdisi sayılmaz', async () => {
    const x = await ayriKur(3, { statulu: [10] });
    const cikti = await kart('yarimamul');
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === x.mm && g.opNo === 20 ? cikti : null));
    try {
      await malKabul(cikti, '3');
      await istasyonaVer({ hm: cikti, a: x.a, e: x.e }, '3');
      await x.yap(x.e, 10); await x.yap(x.e, 10);
      const ciktilar = async () => (await o().vt.sorgu<{ i: number; m: string }>(
        `SELECT k.istasyon_id AS i, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
          WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1`, [cikti])).map((r) => [r.i, Number(r.m)]).sort((p, q) => p[0]! - q[0]!);
      assert.deepEqual(await ciktilar(), [[x.a.id, 3], [x.b.id, 10]]);
      await x.basla(x.e);
      assert.equal(await x.say(x.e, 10), null);
      assert.match(String(await x.say(x.e, 1)), /1 eksik; eksiye düştü/);
      assert.deepEqual(await ciktilar(), [[x.a.id, 3], [x.c.id, -1]]);
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
  });

  test('4743 kolun kendi ara adımından sonraki adımı da parçayı ana emrin bıraktığı istasyondan çeker', async () => {
    const x = await ayriKur(4, { statulu: [10, 30], ekAdim: true });
    await x.yap(x.e, 10);
    const kol = await bol(x.e, 2, 2, 40);
    assert.deepEqual((await ayrilan(x, [x.e, kol])).map((r) => [r.e, Number(r.m)]), [[x.e, 8], [kol, 2]], 'ayrılan kola bir kez geçer');
    await bekleyenlereMakine(kol, x.b.makine);
    await x.yap(kol, 2);
    assert.deepEqual(await x.yerler(), ['A OP10 10']);
    await bekleyenlereMakine(kol, x.c.makine);
    assert.equal(await x.yap(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['A OP10 8', 'C OP30 2']);
  });

  test('4743 ilk adımın giriş yerinde duran hammadde, hâlsiz ilk adımdan sonraki adımın parçası sayılmaz', async () => {
    const x = await ayriKur(3, { statulu: [] });
    const ara = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, 'ORN-4743', 'ara_alan', 'ORN ara' FROM stok_konum WHERE istasyon_id = $1 AND tur = 'istasyon' RETURNING id", [x.a.id]))!.id;
    await o().sahip.sorgu(
      'INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) SELECT id, $2, NULL FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [x.e, ara]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, NULL, 'serbest', '5', now())", [x.hm, ara]);
    await x.yap(x.e, 10);
    await x.basla(x.e);
    await x.say(x.e, 10); await x.kapat(x.e);
    await x.basla(x.e);
    assert.equal(await x.say(x.e, 10), null);
    assert.match(String(await x.say(x.e, 1)), /1 eksik; eksiye düştü/);
    assert.deepEqual(await x.yerler(), ['? HM 5', 'C HM -1']);
  });

  test('4743 hâl değiştiren adımın gerisine bakılmaz: ilk istasyonda artan hammadde sonraki adımın parçası sayılmaz', async () => {
    const x = await ayriKur(3, { statulu: [10], hammadde: '12' });
    await x.yap(x.e, 10); await x.yap(x.e, 10);
    assert.deepEqual(await x.yerler(), ['A HM 2', 'B HM 10']);
    await x.basla(x.e); await x.say(x.e, 10);
    assert.match(String(await x.say(x.e, 1)), /1 eksik; eksiye düştü/);
    assert.deepEqual(await x.yerler(), ['A HM 2', 'C HM -1']);
  });

  test('4743 adımın giriş yeri seçiliyse parça orada beklenir, önceki istasyonlara bakılmaz', async () => {
    const x = await ayriKur(3, { statulu: [10], ekAdim: true });
    await x.yap(x.e, 10); await x.yap(x.e, 10);
    const ck = await o().vt.tx((db) => istasyonKonumuBul(db, x.c.id, 'istasyonId'));
    await o().sahip.sorgu(
      'INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) SELECT id, $2, NULL FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [x.e, ck]);
    await x.basla(x.e);
    assert.match(String(await x.say(x.e, 10)), /10 eksik; eksiye düştü/);
    assert.deepEqual(await x.yerler(), ['A OP10 10', 'C OP10 -10']);
  });

  test('4743 ara adımdan sonra bölünen kol da parçayı ana emrin bıraktığı istasyondan çeker', async () => {
    const x = await ayriKur(4, { statulu: [10, 30], ekAdim: true });
    await x.yap(x.e, 10); await x.yap(x.e, 10);
    const kol = await bol(x.e, 3, 2, 40);
    await bekleyenlereMakine(kol, x.c.makine);
    assert.equal(await x.yap(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['A OP10 8', 'C OP30 2']);
    assert.equal(await x.yap(x.e, 8), null);
    assert.deepEqual(await x.yerler(), ['C OP30 10']);
  });

  // 4694: emre ayrılı hammaddede hatalı parçanın payı kaydıyla kola geçer. Adıma girenden fazla sayım onu yiyemez: fark lotsuz eksiye düşer,
  // lotta hatalı parçanın hammaddesi kalır. Fazlası geri alınınca eksi kapanır, lot değişmez.
  test('4694 girenden fazla sayım, hatalı parçaya ayrılan hammaddeyi lottan düşmez; sayım düzeltilince lotsuz eksi kapanır', async () => {
    const x = await hazirla({ adim: 2, statulu: [10], stok: '11', teslim: '11' });
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 11)', [x.hm, x.e]);
    const kalan = async () => (await o().vt.sorgu<{ lotlu: boolean; m: string }>(
      `SELECT parti_id IS NOT NULL AS lotlu, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL
        GROUP BY 1 HAVING sum(miktar) <> 0 ORDER BY 1 DESC`, [x.hm])).map((r) => [r.lotlu ? 'lot' : 'lotsuz', r.m]);
    await baslat(x.e);
    const h = await hatali(x.e, 2);
    assert.deepEqual((await ayrilan(x, [x.e, h.kol])).map((r) => [r.e, r.m]), [[x.e, '9.000'], [h.kol, '2.000']]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 9 })).durum, 200);
    assert.deepEqual(await kalan(), [['lot', '2.000']], 'ön koşul: girenin hepsi sayıldı ya da hatalıda');
    const fazla = await terminal(x.e, { tur: 'saglam', adet: 3 });
    assert.equal(fazla.durum, 200, String(fazla.mesaj));
    assert.match(fazla.uyari ?? '', /istasyonda 3 eksik; eksiye düştü, stok düzeltecek\./);
    assert.deepEqual(await kalan(), [['lot', '2.000'], ['lotsuz', '-3.000']]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: -1 }, false)).durum, 200);
    assert.deepEqual(await kalan(), [['lot', '2.000'], ['lotsuz', '-2.000']]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: -2 }, false)).durum, 200);
    assert.deepEqual(await kalan(), [['lot', '2.000']]);
  });

  // 4694-1 a: karar beklerken OP30 eldeki 8 ile yürür (akışlı); bitince birleşme OP40'a kayar ve kol OP30'u kendi yapar.
  async function karariBeklerkenOp30(): Promise<{ x: Kurulum; kayit: number; kol: number }> {
    const x = await hazirla({ adim: 4, statulu: [10, 20, 30] });
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 30", [x.e]);
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    const h = await hatali(x.e, 2);
    await bitir(x.e, 8);
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 8 })).durum, 200);
    return { x, kayit: h.kayit, kol: h.kol };
  }
  const emirResmi = async (x: Kurulum, kol: number) => ({
    adet: (await o().vt.tek<{ a: number }>("SELECT sum(adet)::int AS a FROM uretim_emri WHERE id = ANY($1::int[]) AND durum <> 'iptal'", [[x.e, kol]]))!.a,
    adimlar: (await o().vt.sorgu<{ e: number; op: number; d: string; s: number | null }>(
      'SELECT uretim_emri_id AS e, op_no AS op, durum AS d, saglam_adet AS s FROM uretim_emirleri_is_emri WHERE uretim_emri_id = ANY($1::int[]) AND op_no >= 30 ORDER BY 1, 2', [[x.e, kol]]))
      .map((r) => [r.e === kol ? 'kol' : 'ana', r.op, r.d, r.s]),
  });

  test('4694-1 a karar beklerken OP30 8 ile biter: kabul edilen 2 parça OP30\'u kolda yapıp OP40\'ta katılır; hammadde 10, mamul 10, statüde kalan yok', async () => {
    const { x, kayit, kol } = await karariBeklerkenOp30();
    await bitir(x.e, 8);
    assert.deepEqual(await emirResmi(x, kol), { adet: 10, adimlar: [['ana', 30, 'tamam', 8], ['ana', 40, 'bekliyor', null], ['kol', 30, 'bekliyor', null]] });
    await karar(kayit, 'kabul');
    const kolOp30 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [kol]))!.id;
    const tek = (await o().vt.tx((db) => adimUretimBilgisi(db, kolOp30)))?.oncekiOpNolari;
    assert.equal(tek?.at(-1), 20, 'kabul edilen parçanın son geçtiği adım hatalı adımdır');
    assert.deepEqual((await o().vt.tx((db) => adimUretimBilgileri(db, [kolOp30]))).get(kolOp30)?.oncekiOpNolari, tek, 'toplu okuma aynı');
    await bekleyenlereMakine(kol, x.a.makine);
    await baslat(kol); await bitir(kol, 2);
    await baslat(x.e); await bitir(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
    assert.deepEqual(await ayrilan(x, [x.e, kol]), []);
  });

  test('4694-1 a OP30 bitişi ile kalite kararı aynı anda: iki sırada da emir ve kol toplamı 10, parça iki kez sayılmaz, stok aynı', async () => {
    // Önce giren işlemini, öbürü emrin kilidinde beklemeye başlayınca bitirir: sıra kesindir.
    const kilitBekleyen = async (): Promise<void> => {
      for (let n = 0; n < 200; n += 1) {
        const r = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0');
        if (r!.n > 0) return;
        await new Promise((c) => { setTimeout(c, 25); });
      }
      throw new Error('ikinci işlem kilitte beklemedi');
    };
    const stok = [];
    for (const once of ['bitir', 'kabul'] as const) {
      const { x, kayit, kol } = await karariBeklerkenOp30();
      const y = await yonetici();
      const isler = {
        bitir: async (db: Db) => { await emirBitir(db, y, x.e, 8); },
        kabul: async (db: Db) => { await hataliKarariVer(db, y, kayit, { karar: 'kabul', not: null, ncrKimlik: null }); },
      };
      let girdi: () => void = () => undefined;
      const ilkGirdi = new Promise<void>((c) => { girdi = c; });
      const ilk = o().vt.tx(async (db) => { await isler[once](db); girdi(); await kilitBekleyen(); });
      await Promise.race([ilkGirdi, ilk]);
      const ikinci = o().vt.tx(isler[once === 'bitir' ? 'kabul' : 'bitir']);
      await Promise.all([ilk, ikinci]);
      const resim = await emirResmi(x, kol);
      assert.equal(resim.adet, 10, `${once} önce: emir ve açık kolun toplamı`);
      assert.deepEqual(resim.adimlar, once === 'bitir'
        ? [['ana', 30, 'tamam', 8], ['ana', 40, 'bekliyor', null], ['kol', 30, 'bekliyor', null]]
        : [['ana', 30, 'tamam', 8], ['ana', 40, 'bekliyor', null]], `${once} önce`);
      const s = await sonuc(x, [x.e, kol]);
      const op = new Map([...x.statu].map(([opNo, id]) => [id, opNo]));
      stok.push({ ...s, istasyonda: s.istasyonda.map((r) => [r.statu === null ? null : op.get(r.statu), r.m]) });
    }
    // Kabul edilen 2 parça hatalı adımı (OP20) geçmiştir; kolun OP30'unu o statüde bekler.
    assert.deepEqual(stok[0], { sarf: ['0', '0'], istasyonda: [[null, '2.000'], [20, '2.000'], [30, '8.000']], mamul: '0' });
    assert.deepEqual(stok[1], stok[0]);
  });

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

  test('4742 kilit sırası: birleşmeyen kolun son bitişi stoğu beklerken üst emrin sayımı gelir; ikisi de yazılır, hammadde bir kez düşer', async () => {
    const x = await hazirla({ adim: 1 });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, 1);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(h.kol, await makineEkle(x.a.id));
    await baslat(h.kol); await bitir(h.kol, 1);
    await baslat(h.kol);
    let bitis: Promise<unknown> | undefined;
    let sayim: ReturnType<typeof terminal> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [x.hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      bitis = bitir(h.kol, 1).then(() => 'bitti', String);
      await kilitteBekleyenler(o().sahip, pid, 1);
      sayim = terminal(x.e, { tur: 'saglam', adet: 1 }).catch((n: unknown) => ({ durum: 0, mesaj: String(n), uyari: null }));
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    assert.deepEqual([await bitis, (await sayim!).durum, (await sayim!).mesaj], ['bitti', 200, null]);
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['6.000', '1.000'], istasyonda: [{ statu: null, m: '5.000' }], mamul: '7.000' });
  });

  test('4742 kilit sırası: emre kartsız gönderme stoğu beklerken emrin sayımı gelir; ikisi de yazılır', async () => {
    const x = await hazirla({ adim: 1 });
    await baslat(x.e);
    const b = await istasyon();
    const depo = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('depo')!)))!;
    let gonderme: Promise<unknown> | undefined;
    let sayim: ReturnType<typeof terminal> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [x.hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      gonderme = o().vt.tx((t) => teslimGonder(t, depo, {
        malzemeId: x.hm, miktar: '2', statuId: null, kaynak: { istasyonId: x.a.id }, hedef: { istasyonId: b.id }, uretimEmriId: x.e, kaynakKimligi: randomUUID(),
      })).then(() => 'gönderildi', String);
      await kilitteBekleyenler(o().sahip, pid, 1);
      sayim = terminal(x.e, { tur: 'saglam', adet: 3 }).catch((n: unknown) => ({ durum: 0, mesaj: String(n), uyari: null }));
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    assert.deepEqual([await gonderme, (await sayim!).durum, (await sayim!).mesaj], ['gönderildi', 200, null]);
    assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['3.000'], istasyonda: [{ statu: null, m: '9.000' }], mamul: '3.000' });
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

  test('4673 kolu geri al: kola geçen ayrılan üste bölmeden önceki gibi döner; kolda iş başladıysa reddedilir ve ayrılan değişmez', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    await baslat(x.e); await bitir(x.e, 10);
    const bastaki = await ayrilan(x, [x.e]);
    const kol = await bol(x.e, 2, 4, 30);
    assert.equal(await toplamAyrilan(x, [kol], s10), 4, 'ön koşul: devir yapıldı');
    const g = await geriAl(x.e, kol);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual(await ayrilan(x, [x.e, kol]), bastaki, 'üstün ayrılanı bölmeden önceki gibi, kolda 0');
    assert.deepEqual(await nedenler(x, kol), ['ayir Kola ayrıldı', 'kaldir Parti birleşti']);
    // Üst OP20'de çalışırken ayrılan kol da döner; üst kalan işi tek emir olarak bitirir, sarf bölünmemiş emirle aynıdır.
    await baslat(x.e);
    const kol2 = await bol(x.e, 2, 3, 30);
    const g2 = await geriAl(x.e, kol2);
    assert.equal(g2.durum, 200, JSON.stringify(g2.govde));
    assert.deepEqual(await ayrilan(x, [x.e, kol2]), bastaki);
    const kol3 = await bol(x.e, 2, 3, 30);
    const bolunmus = await ayrilan(x, [x.e, kol3]);
    await bekleyenlereMakine(kol3, x.a.makine);
    await bitir(x.e, 7);
    await baslat(kol3);
    const red = await geriAl(x.e, kol3);
    assert.equal(red.durum, 409, 'kolda iş başladı');
    assert.equal(await toplamAyrilan(x, [kol3], s10), 3);
    assert.deepEqual((await ayrilan(x, [kol3])), bolunmus.filter((r) => r.e === kol3), 'ret ayrılanı değiştirmez');
    await bitir(kol3, 3);
    await baslat(x.e); await bitir(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol, kol2, kol3]), { sarf: ['10.000', '0', '0', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  // Kolun malzeme isteği ve hazırlık listesi (4673): istek operatörün, liste deponundur.
  const istekAc = async (x: Kurulum, uretimEmriId: number, miktar: string, malzemeId = x.hm): Promise<number> => {
    const c = await istek<{ istek: { id: number } } & Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId, miktar, istasyonId: x.a.id, uretimEmriId, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.istek.id;
  };
  const istekDurumu = async (id: number) => (await o().vt.tek<{ d: string }>('SELECT durum AS d FROM stok_malzeme_istegi WHERE id = $1', [id]))!.d;
  const listeAc = async (istekIdler: number[], hedef: Record<string, number>) => {
    const c = await istek<{ toplama: { id: number; surum: number }; adimlar: { id: number }[] } & Hata>('depo', 'POST', '/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler, hedef });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const geriAl = async (e: number, kol: number, kimlik?: string) => istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(e)}/birlestir`,
    { kaynakEmirId: kol, surum: await surum(e), kaynakSurum: await surum(kol) }, kimlik);

  test('4673 kolu geri al: ana emrin adedi, sayımları ve ayrılanı bölmeden önceki gibi (OP20\'de sayım varken); kolun açık isteği iptal, listedeki listeye kalır; yinelenen istek tek yazar', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 4 })).durum, 200);
    const hurdaNedeniId = (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id;
    assert.equal((await terminal(x.e, { tur: 'hurda', adet: 1, hurdaNedeniId })).durum, 200);
    const resim = async () => ({
      adet: (await o().vt.tek<{ a: number }>('SELECT adet AS a FROM uretim_emri WHERE id = $1', [x.e]))!.a,
      sayim: await o().vt.sorgu('SELECT i.op_no, i.durum, s.tur, sum(s.adet)::int AS adet FROM uretim_emirleri_is_emri i LEFT JOIN uretim_sayimi s ON s.is_emri_id = i.id WHERE i.uretim_emri_id = $1 GROUP BY 1, 2, 3 ORDER BY 1, 3', [x.e]),
      ayrilan: await ayrilan(x, [x.e]),
    });
    const once = await resim();
    const kol = await bol(x.e, 2, 3, 30);
    assert.equal((await resim()).adet, 7);
    const [acik, listede, ustun] = [await istekAc(x, kol, '1'), await istekAc(x, kol, '2'), await istekAc(x, x.e, '1')];
    await listeAc([listede], { istasyonId: x.a.id });
    const [kimlik, govde] = [randomUUID(), { kaynakEmirId: kol, surum: await surum(x.e), kaynakSurum: await surum(kol) }];
    const gonder = () => istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(x.e)}/birlestir`, govde, kimlik);
    const ilk = await gonder();
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.deepEqual(await resim(), once);
    assert.deepEqual([await istekDurumu(acik), await istekDurumu(listede), await istekDurumu(ustun)], ['iptal', 'hazirlaniyor', 'acik']);
    const iz = await nedenler(x, kol);
    const ikinci = await gonder();
    assert.deepEqual([ikinci.durum, ikinci.govde], [200, ilk.govde], 'aynı istek kimliği ilk cevabı döner');
    assert.equal((await geriAl(x.e, kol)).durum, 409, 'kapanan kol yeniden geri alınmaz');
    assert.deepEqual([await resim(), await nedenler(x, kol)], [once, iz], 'ikinci istek yazmaz');
  });

  const akis = (acik: boolean) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', $1::jsonb, min(id) FROM kisi
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(acik)]);
  test('4673 kolu geri al: kola üretim lotu hazırlanıyorken ve hazırlanmışken reddedilir, hiçbir şey yazılmaz', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    await baslat(x.e); await bitir(x.e, 10);
    const kol = await bol(x.e, 2, 3, 30);
    const hazirlikYeri = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HPS-HZR', 'ORN hazirlik', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await akis(true);
    try {
      const [listede, acik] = [await istekAc(x, kol, '2'), await istekAc(x, kol, '1')];
      const t = await listeAc([listede], { konumId: hazirlikYeri });
      const resim = async () => [await surum(x.e), await surum(kol), await ayrilan(x, [x.e, kol]), await istekDurumu(acik)];
      const reddedilir = async (neden: string) => {
        const once = await resim();
        const g = await geriAl(x.e, kol);
        assert.equal(g.durum, 409, neden);
        assert.match(g.govde.mesaj, /^Partiye üretim lotu hazırlandı/, neden);
        assert.deepEqual(await resim(), once);
      };
      await reddedilir('liste sürüyor');
      let s = t.toplama.surum;
      for (const a of t.adimlar) {
        const c = await istek<{ toplama: { surum: number } } & Hata>('depo', 'POST', `/stok/toplamalar/${String(t.toplama.id)}/adimlar/${String(a.id)}/topla`, { surum: s });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        s = c.govde.toplama.surum;
      }
      assert.equal((await istek('depo', 'POST', `/stok/toplamalar/${String(t.toplama.id)}/kapat`, { surum: s, durum: 'bitti' })).durum, 200);
      assert.equal(await istekDurumu(listede), 'hazirlandi');
      await reddedilir('lot hazır');
    } finally { await akis(false); }
  });

  test('4673 kolu geri al: lot akışındaki kolun lot doğurmayan (sarf) isteği süren listedeyken geri alınır, istek listede kalır', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const sarf = await kart('sarf');
    await malKabul(sarf, '5');
    await baslat(x.e); await bitir(x.e, 10);
    const kol = await bol(x.e, 2, 3, 30);
    const hazirlikYeri = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HPS-HZR2', 'ORN hazirlik 2', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await akis(true);
    try {
      // Kol ilk hammadde hazırlığında lot akışına girer; liste iptal edilince lot doğmaz, emir akışta kalır.
      const hammadde = await listeAc([await istekAc(x, kol, '1')], { konumId: hazirlikYeri });
      assert.equal((await istek('depo', 'POST', `/stok/toplamalar/${String(hammadde.toplama.id)}/kapat`, { surum: hammadde.toplama.surum, durum: 'iptal' })).durum, 200);
      assert.ok(await o().vt.tek('SELECT 1 AS v FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1', [kol]), 'ön koşul: kol lot akışında');
      const listede = await istekAc(x, kol, '2', sarf);
      await listeAc([listede], { istasyonId: x.a.id });
      const g = await geriAl(x.e, kol);
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      assert.equal(await istekDurumu(listede), 'hazirlaniyor');
    } finally { await akis(false); }
  });

  test('D2 kol iptal edilince kola geçen ayrılan açık üste döner (Risk D2 koşul 5, soru 1)', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    await baslat(x.e); await bitir(x.e, 10);
    const bastaki = await ayrilan(x, [x.e]);
    const kol = await bol(x.e, 2, 4, 30);
    assert.equal(await toplamAyrilan(x, [kol], s10), 4);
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

  // OP10 (A dalı, hm1) ve OP20 (B dalı, hm2) OP30'da birleşir; iki hammadde de istasyondadır.
  async function dalliKur() {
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
    return { x, hm1, hm2, e, ie, adimBaslat, adimBitir };
  }

  test('dallı emir: A dalının ilk adımında hatalı kol, rework, birleşme adımına katılır; iki hammadde de bir kez düşer', async () => {
    const { x, hm1, hm2, e, ie, adimBaslat, adimBitir } = await dalliKur();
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

  // 4732: açık duran terminal kendi kaydı olmadıkça listeyi okumaz; sonraki adımın hedefini değiştiren her olay onun istasyonuna ileti yollar.
  for (const kararlar of [['hurda'], ['hurda', 'kabul', 'rework']] as const) test(`4732: OP10'da ${kararlar.join(', ')} kararı ve bitiş OP20'nin terminaline haber verir; hedef 9 kalır`, async () => {
    const x = await hazirla({ adim: 3 });
    const b = await istasyon();
    const adim = new Map((await o().vt.sorgu<{ id: number; op: number }>('SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [x.e])).map((r) => [r.op, r.id]));
    const y = await yonetici();
    await o().vt.tx((db) => isEmriKaynagiYaz(db, y, adim.get(20)!, { tur: 'makine', id: b.makine }));
    const kod = (await o().vt.tek<{ kod: string }>('SELECT kod FROM istasyon WHERE id = $1', [b.id]))!.kod;
    const son = async () => (await o().vt.tek<{ n: number }>('SELECT coalesce(max(id), 0)::float8 AS n FROM arkon_ileti'))!.n;
    const haber = async <T>(ad: string, is: () => Promise<T>): Promise<T> => {
      const once = await son();
      const sonuc = await is();
      const gelen = await o().vt.sorgu<{ govde: unknown }>('SELECT govde FROM arkon_ileti WHERE id > $1', [once]);
      assert.ok(gelen.some((g) => isDeepStrictEqual(g.govde, { type: '$db', store: 'pkgs', id: `tmi-ie-${String(adim.get(20))}`, st: [kod] })), ad);
      return sonuc;
    };
    // Paketin hedefi adimAdedi'dir (arkon kurallar.test.ts).
    const hedefler = async () => {
      const liste = await o().vt.tx((db) => planlanacakIsEmirleri(db));
      return [20, 30].map((op) => liste.find((i) => i.id === adim.get(op))?.adimAdedi);
    };
    assert.deepEqual(await hedefler(), [10, 10]);
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 10 - kararlar.length })).durum, 200);
    const h = [];
    for (const k of kararlar) h.push({ k, ...await haber(`${k}: hatalı parça ayrıldı`, () => hatali(x.e, 1)) });
    await haber('OP10 bitti', () => bitir(x.e, 10 - kararlar.length));
    for (const { k, kayit, kol } of h) {
      if (k !== 'rework') { await haber(`${k} kararı: kol katıldı`, () => karar(kayit, k)); continue; }
      await karar(kayit, k);
      await bekleyenlereMakine(kol, x.a.makine);
      await baslat(kol); await bitir(kol, 1); await baslat(kol);
      await haber('rework kolu katıldı', () => bitir(kol, 1));
    }
    assert.equal((await o().vt.tek<{ a: number }>('SELECT adet AS a FROM uretim_emri WHERE id = $1', [x.e]))!.a, 10, 'hurdası da emrin adedindedir');
    assert.deepEqual(await hedefler(), [9, 9]);
  });

  // 4740: terminal hatalı adedi hedef eksi sağlamla sınırlar ve ayrılmış hatalıyı bir daha düşmez; sunucunun sınırı da odur.
  for (const op of [10, 20]) test(`4740: OP${op}'da ayrılan hatalı hedefi düşürür; hedef eksi sağlam kadar hatalı daha girer, fazlası reddedilir`, async () => {
    const x = await hazirla({ adim: 3 });
    if (op === 20) { await baslat(x.e); await bitir(x.e, 9); await bekleyenlereMakine(x.e, x.a.makine); }
    const id = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.e, op]))!.id;
    const hedef = async () => (await o().vt.tx((db) => planlanacakIsEmirleri(db))).find((i) => i.id === id)?.adimAdedi;
    const bas = op === 20 ? 9 : 10;
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: bas - 3 })).durum, 200);
    assert.equal(await hedef(), bas);
    const ilk = await hatali(x.e, 1);
    assert.equal(await hedef(), bas - 1);
    await karar(ilk.kayit, 'hurda');
    assert.equal(await hedef(), bas - 1, 'karar hedefi değiştirmez');
    const fazla = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${x.e}/hatali`, { hurdaNedeniKodu: 'HPS-HN', adet: 3 });
    assert.deepEqual([fazla.durum, fazla.govde.mesaj], [400, 'Hatalı adet bu adımda henüz sayılmamış adedi aşamaz.']);
    await hatali(x.e, 2);
    assert.equal(await hedef(), bas - 3);
  });

  // 4694: kalite adımı kalite istasyonunda açılır, hatalı parça ise işlendiği yerdedir. Karar parçayı orada arar; kalite istasyonunun tanımlı
  // olması ve parçanın sonraki istasyona henüz taşınmamış olması kararı durdurmaz.
  describe('kalite istasyonu tanımlıyken', () => {
    let kaliteIst = 0;
    before(async () => {
      kaliteIst = (await istasyon()).id;
      await o().sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [kaliteIst]);
    });
    after(async () => { await o().sahip.sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [kaliteIst]); });

    // OP<op>'ta 5 sağlam 1 hatalı (kol) ya da 10 hatalı (kök). ayri: OP20 başka istasyonda, OP10'un çıkardığı parça oraya taşınmadı.
    async function hataliAc(g: { op: 10 | 20 | 30; yol: 'kol' | 'kök'; statulu: boolean; ayri: boolean; teslim?: string }) {
      const x = await hazirla({ adim: 3, statulu: g.statulu ? [10, 20] : [], teslim: g.teslim });
      if (g.ayri) {
        const op20 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.e]))!.id;
        const { makine } = await istasyon();
        const y = await yonetici();
        await o().vt.tx((db) => isEmriKaynagiYaz(db, y, op20, { tur: 'makine', id: makine }));
      }
      for (let op = 10; op < g.op; op += 10) { await baslat(x.e); await bitir(x.e, 10); }
      await baslat(x.e);
      if (g.yol === 'kol') assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
      const h = await hatali(x.e, g.yol === 'kol' ? 1 : 10);
      assert.equal(h.kolAcildi, g.yol === 'kol');
      const kalite = (await o().vt.tek<{ id: number; ist: number }>('SELECT i.id, i.istasyon_id AS ist FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_hatali_kaydi h ON h.kalite_is_emri_id = i.id WHERE h.id = $1', [h.kayit]))!;
      assert.equal(kalite.ist, kaliteIst);
      return { x, h, kalite };
    }

    for (const g of [
      { op: 10, ayri: false }, { op: 20, ayri: false }, { op: 20, ayri: true },
    ] as const) for (const yol of ['kol', 'kök'] as const) for (const statulu of [false, true]) {
      test(`OP${g.op} ${yol}${statulu ? ', statülü' : ''}${g.ayri ? ', parça önceki istasyonda' : ''}: hurda kararı hammaddeyi parçanın yerinden bir kez düşer`, async () => {
        const { x, h, kalite } = await hataliAc({ ...g, yol, statulu });
        await karar(h.kayit, 'hurda');
        const fire = await o().vt.sorgu<{ emir: number; adim: number; ist: number; m: string }>(
          `SELECT h.uretim_emri_id AS emir, h.is_emri_id AS adim, k.istasyon_id AS ist, sum(h.miktar)::text AS m FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id
            WHERE h.malzeme_id = $1 AND h.cikis_nedeni = 'fire' GROUP BY 1, 2, 3`, [x.hm]);
        const adet = yol === 'kol' ? '1.000' : '10.000';
        assert.deepEqual(fire, [{ emir: h.kol, adim: kalite.id, ist: x.a.id, m: adet }]);
        const sayim = await o().vt.sorgu<{ ist: number; adet: number }>("SELECT istasyon_id AS ist, adet::int FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'hurda'", [kalite.id]);
        assert.deepEqual(sayim, [{ ist: kaliteIst, adet: Number(adet) }]);
        if (yol === 'kök') {
          assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '0' });
          return;
        }
        for (let op: number = g.op; op <= 30; op += 10) { if (op > g.op) await baslat(x.e); await bitir(x.e, 9); }
        assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['9.000', '1.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '9.000' });
      });
    }

    test('rework ve red kararları da yazılır; ikisi de stok yazmaz', async () => {
      for (const yol of ['kol', 'kök'] as const) for (const k of ['rework', 'red'] as const) {
        const { x, h, kalite } = await hataliAc({ op: 20, yol, statulu: true, ayri: true });
        const emirler = yol === 'kol' ? [x.e, h.kol] : [x.e];
        const once = await sonuc(x, emirler);
        await karar(h.kayit, k);
        assert.deepEqual(await sonuc(x, emirler), once, `${yol} ${k}`);
        assert.equal((await o().vt.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [kalite.id]))!.durum, 'tamam');
      }
    });

    // Hurdanın girdisi, dal bilgisi ve statüsü hatalı adımdan okunur; kalite adımının OP'si ve kolun emri bunların hiçbirini bilmez.
    const fireler = (malzemeler: number[]) => o().vt.sorgu<{ malzeme: number; statu: number | null; m: string }>(
      `SELECT malzeme_id AS malzeme, kaynak_statu_id AS statu, sum(miktar)::text AS m FROM stok_hareketi
        WHERE malzeme_id = ANY($1::int[]) AND cikis_nedeni = 'fire' GROUP BY 1, 2 ORDER BY 1, 2`, [malzemeler]);

    // Gerçek çözücü gibi: emirde olmayan adımın statüsü bu emirden bulunmaz.
    const emreBagliStatu = (x: Kurulum) => {
      adimStatusuCozucusuKaydet(async (db, g) => (g.malzemeNo === x.mm && await db.tek('SELECT 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [g.uretimEmriId, g.opNo]) !== null
        ? x.statu.get(g.opNo) ?? null : null));
    };

    test('hurda önceki adımın statüsünü hatalı adımın emrinden okur: kolda o adım yoktur, istasyonda ham malzeme de varken OP10 parçası düşer', async () => {
      const { x, h } = await hataliAc({ op: 20, yol: 'kol', statulu: true, ayri: false });
      emreBagliStatu(x);
      await karar(h.kayit, 'hurda');
      assert.deepEqual(await fireler([x.hm]), [{ malzeme: x.hm, statu: x.statu.get(10), m: '1.000' }]);
    });

    // 4719: kolun kararında üst emrin payı da emrinkidir. Üstün payı eski lotta, kolunki yeni lotta kalır; karar eski lottan düşer.
    for (const k of ['hurda', 'kabul'] as const) test(`${k}: OP10 parçası iki lottayken kolun kararı üst emrin payının durduğu eski lottan düşer`, async () => {
      const x = await hazirla({ adim: 3, statulu: [10, 20], stok: '6', teslim: '6' });
      await malKabul(x.hm, '4');
      await istasyonaVer(x, '4');
      await baslat(x.e); await bitir(x.e, 10);
      await baslat(x.e);
      assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
      const h = await hatali(x.e, 1);
      const op10 = async () => (await o().vt.sorgu<{ m: string }>(
        'SELECT miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 ORDER BY parti_id', [x.hm, x.statu.get(10)])).map((r) => Number(r.m)).filter((m) => m !== 0);
      assert.deepEqual(await op10(), [1, 4], 'ön koşul: eski lotta 1, yeni lotta 4');
      assert.deepEqual((await ayrilan(x, [x.e, h.kol])).filter((r) => r.s === x.statu.get(10)).map((r) => [r.e, r.m]), [[x.e, '4.000'], [h.kol, '1.000']]);
      await karar(h.kayit, k);
      assert.deepEqual(await op10(), [4]);
    });

    test('hurda: parça elle hatalı adımın statüsüne çevrilmişse o statüden düşer', async () => {
      const { x, h } = await hataliAc({ op: 20, yol: 'kol', statulu: true, ayri: false, teslim: '10' });
      await bitir(x.e, 9);
      const kalan = await o().vt.sorgu<{ konum: number; parti: number | null; m: string }>(
        'SELECT konum_id AS konum, parti_id AS parti, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar > 0', [x.hm, x.statu.get(10)]);
      assert.deepEqual(kalan.map((r) => r.m), ['1.000'], 'ölçüm ön koşulu: OP10 statüsünde yalnız hatalı parça durur');
      await o().sahip.sorgu('UPDATE recete_rota_statu SET malzeme_no = (SELECT stok_kodu FROM malzeme_katalog_karti WHERE no = $1) WHERE id = $2', [x.hm, x.statu.get(20)]);
      const ayiran = (await ayrilan(x, [x.e, h.kol])).filter((r) => r.s === x.statu.get(10));
      for (const r of ayiran) await o().vt.tx((db) => rezerveKaldir(db, kisiler.get('yonetici')!, { malzemeId: x.hm, statuId: x.statu.get(10)!, uretimEmriId: r.e, neden: 'ORN neden' }));
      await o().vt.tx(async (db) => statuDegistir(db, kisiler.get('yonetici')!, {
        malzemeId: x.hm, konumId: kalan[0]!.konum, partiId: kalan[0]!.parti === null ? null : Number(kalan[0]!.parti), kaynakStatuId: x.statu.get(10)!, hedefStatuId: x.statu.get(20)!, miktar: '1.000', aciklama: null,
      }));
      await karar(h.kayit, 'hurda');
      assert.deepEqual(await fireler([x.hm]), [{ malzeme: x.hm, statu: x.statu.get(20), m: '1.000' }]);
    });

    test('dallı emirde birleşme adımının hurdası iki dalın parçasını da düşer', async () => {
      const { hm1, hm2, e, ie, adimBaslat, adimBitir } = await dalliKur();
      for (const op of [10, 20]) { await adimBaslat(e, await ie(op)); await adimBitir(e, await ie(op), 10); }
      await adimBaslat(e, await ie(30));
      const h = await hatali(e, 1);
      assert.equal(h.kolAcildi, true);
      await karar(h.kayit, 'hurda');
      assert.deepEqual(await fireler([hm1, hm2]), [hm1, hm2].sort((a, b) => a - b).map((malzeme) => ({ malzeme, statu: null, m: '1.000' })));
    });

    test('kabul planı hatalı adımın emrinden kurulur: kolda OP10 yoktur, istasyonda ham malzeme de varken OP10 parçası OP20 statüsüne geçer', async () => {
      const { x, h } = await hataliAc({ op: 20, yol: 'kol', statulu: true, ayri: false });
      emreBagliStatu(x);
      await karar(h.kayit, 'kabul');
      assert.deepEqual((await sonuc(x, [x.e, h.kol])).istasyonda, [
        { statu: null, m: '2.000' }, { statu: x.statu.get(10), m: '4.000' }, { statu: x.statu.get(20), m: '6.000' },
      ]);
    });

    test('kolda kabul edilen parçanın hammaddesi sıfırdan yuvarlanır: ana adımın sayısı kolun küsuratını yutmaz', async () => {
      const x = await hazirla({ adim: 1, miktar: '0.0005' });
      await baslat(x.e);
      assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
      const h = await hatali(x.e, 1);
      await karar(h.kayit, 'kabul');
      assert.deepEqual((await sonuc(x, [x.e, h.kol])).sarf, ['0.003', '0.001'], '5 adet 0,0025, 1 adet 0,0005; binde bire yukarı');
    });

    test('birleşecek kolun son adımında bütün parça kabul edilirse ürün kolda girmez; üstte birleşip son adımda bir kez girer', async () => {
      const x = await hazirla({ adim: 3 });
      await baslat(x.e); await bitir(x.e, 10);
      const kol = await bol(x.e, 2, 4, 30);
      await bekleyenlereMakine(kol, x.a.makine);
      await baslat(kol);
      const h = await hatali(kol, 4);
      assert.equal(h.kolAcildi, false, 'ölçüm ön koşulu: kolun bütün parçası hatalı');
      await karar(h.kayit, 'kabul');
      assert.equal((await sonuc(x, [x.e, kol])).mamul, '0');
      await baslat(x.e); await bitir(x.e, 6);
      await baslat(x.e); await bitir(x.e, 10);
      const c = await sonuc(x, [x.e, kol]);
      assert.deepEqual([c.sarf.reduce((t, m) => t + Number(m), 0), c.istasyonda, c.mamul], [10, [{ statu: null, m: '2.000' }], '10.000']);
    });

    // Kabul edilen parça hatalı adımı bu kararla geçer; tekrar adımı yoktur. Ölçüt: stok, parça hiç hatalı sayılmamış gibi kapanır. Adımlar
    // terminal dışında (eksiye düşmeden) biter: ara statü eksik kalsaydı sonraki adım reddedilirdi.
    for (const g of [
      { op: 10, ayri: false }, { op: 20, ayri: false }, { op: 20, ayri: true }, { op: 30, ayri: false },
    ] as const) for (const yol of ['kol', 'kök'] as const) for (const statulu of [false, true]) {
      test(`OP${g.op} ${yol}${statulu ? ', statülü' : ''}${g.ayri ? ', parça önceki istasyonda' : ''}: kabul edilen parça hatalı adımı stokta da geçer`, async () => {
        const { x, h } = await hataliAc({ ...g, yol, statulu });
        await karar(h.kayit, 'kabul');
        if (yol === 'kol') await bitir(x.e, 9);
        for (let op: number = g.op + 10; op <= 30; op += 10) { await baslat(x.e); await bitir(x.e, 10); }
        const c = await sonuc(x, yol === 'kol' ? [x.e, h.kol] : [x.e]);
        assert.deepEqual([c.sarf.reduce((t, m) => t + Number(m), 0), c.istasyonda, c.mamul], [10, [{ statu: null, m: '2.000' }], '10.000']);
      });
    }

    test('kabulün hareketi hedef emirde ve işlendiği istasyonda; açıklama hatalı adımı taşır; aynı karar ikinci kez (sırayla ve aynı anda) stok yazmaz', async () => {
      const { x, h, kalite } = await hataliAc({ op: 30, yol: 'kol', statulu: true, ayri: false });
      const c = await Promise.allSettled([karar(h.kayit, 'kabul'), karar(h.kayit, 'kabul')]);
      assert.deepEqual(c.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
      await assert.rejects(karar(h.kayit, 'kabul'));
      const hareketler = await o().vt.sorgu<{ emir: number; adim: number | null; tur: string; ist: number; m: string; aciklama: string }>(
        `SELECT h.uretim_emri_id AS emir, h.is_emri_id AS adim, h.tur, k.istasyon_id AS ist, h.miktar::text AS m, h.aciklama FROM stok_hareketi h
          JOIN stok_konum k ON k.id = COALESCE(h.kaynak_konum_id, h.hedef_konum_id) WHERE h.uretim_emri_id = $1 ORDER BY h.id`, [h.kol]);
      assert.deepEqual(hareketler.map(({ aciklama, ...r }) => r), [
        { emir: h.kol, adim: kalite.id, tur: 'cikis', ist: x.a.id, m: '1.000' }, { emir: h.kol, adim: null, tur: 'giris', ist: x.a.id, m: '1.000' },
      ]);
      for (const r of hareketler) assert.match(r.aciklama, / · hatalı adım OP 30$/);
    });

    test('aynı anda ana adımın sayımı ve kabul: ikisi de yazılır, girdi eksiye düşmez', async () => {
      const { x, h } = await hataliAc({ op: 20, yol: 'kol', statulu: true, ayri: false });
      const [s1] = await Promise.all([terminal(x.e, { tur: 'saglam', adet: 4 }), karar(h.kayit, 'kabul')]);
      assert.equal(s1.durum, 200);
      assert.deepEqual((await sonuc(x, [x.e, h.kol])).istasyonda, [{ statu: null, m: '2.000' }, { statu: x.statu.get(20), m: '10.000' }]);
      assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [x.hm]))!.n, 0);
    });

    test('şartlı kabul: parça ve ürünü şartlı girer; sonraki adım kullanır, depoda kullanılabilir stoktur (Risk D11 K4)', async () => {
      const { x, h } = await hataliAc({ op: 20, yol: 'kök', statulu: true, ayri: false });
      const y = await yonetici();
      await o().vt.tx((db) => hataliKarariVer(db, y, h.kayit, { karar: 'sartli_kabul', not: 'ORN not', ncrKimlik: null }));
      const kaliteler = (no: number) => o().vt.sorgu<{ k: string; m: string }>(
        'SELECT kalite_durumu AS k, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 AND (statu_id IS NOT NULL OR $2) GROUP BY 1', [no, no === x.mm]);
      assert.deepEqual(await kaliteler(x.hm), [{ k: 'sartli', m: '10.000' }]);
      await baslat(x.e); await bitir(x.e, 10);
      assert.deepEqual(await kaliteler(x.mm), [{ k: 'sartli', m: '10.000' }]);
      const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
      const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('operator', 'POST', '/stok/teslimler/gonder', {
        malzemeId: x.mm, miktar: '10', statuId: null, kaliteDurumu: 'sartli', kaynak: { istasyonId: x.a.id }, hedef: { konumId: kabul }, uretimEmriId: x.e, kaynakKimligi: randomUUID(),
      });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      assert.equal((await istek('depo', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '10' })).durum, 200);
      assert.equal((await stokMiktarlari(o().vt, [x.mm])).get(x.mm)?.kullanilabilir, '10.000');
    });

    test('girdi istasyona hiç gelmemişse kabul ve hurda "Malzeme istasyonda yok" satırına uyar: Uyarır eksiye düşürüp uyarır ve iz bırakır, Durdurur yazmaz', async () => {
      const AYAR = 'uretim-emirleri.terminal-malzeme-yok';
      const ayarla = (deger: 'gec' | 'durdur') => o().sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $1, to_jsonb($2::text), min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [AYAR, deger]);
      try {
        for (const [k, yol] of [['kabul', 'kök'], ['hurda', 'kök'], ['kabul', 'kol'], ['hurda', 'kol']] as const) {
          const { x, h } = await hataliAc({ op: 10, yol, statulu: k === 'kabul', ayri: false });
          await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL', [x.hm]);
          const adet = yol === 'kol' ? '1' : '10';
          const emirler = yol === 'kol' ? [x.e, h.kol] : [x.e];
          const once = await sonuc(x, emirler);
          await ayarla('durdur');
          await assert.rejects(karar(h.kayit, k), new RegExp(`bu istasyonda yetmiyor; ${adet} eksik`));
          assert.deepEqual(await sonuc(x, emirler), once, `${k} ${yol}: ret iz bırakmaz`);
          await ayarla('gec');
          assert.match((await karar(h.kayit, k)).uyari ?? '', new RegExp(`istasyonda ${adet} eksik; eksiye düştü`));
          assert.equal((await sonuc(x, emirler)).istasyonda[0]?.m, `-${adet}.000`);
          const iz = await o().vt.sorgu<{ eylem: string; kip: string }>("SELECT eylem, kip FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 AND kural = 'malzeme-yok'", [h.kol]);
          assert.deepEqual(iz, [{ eylem: k === 'hurda' ? 'hurda' : 'sayim', kip: 'gec' }]);
        }
      } finally { await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [AYAR]); }
    });

    test('"Stoğa girişi sınırlar" ayarında da kabul edilen parça stoğa tam geçer', async () => {
      const AYAR = 'uretim-emirleri.fazla-sayim-stogu';
      await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $1, '"sinirla"'::jsonb, min(id) FROM kisi`, [AYAR]);
      try {
        for (const yol of ['kol', 'kök'] as const) for (const op of [10, 30] as const) {
          const { x, h } = await hataliAc({ op, yol, statulu: true, ayri: false });
          await karar(h.kayit, 'kabul');
          if (yol === 'kol') await bitir(x.e, 9);
          for (let q: number = op + 10; q <= 30; q += 10) { await baslat(x.e); await bitir(x.e, 10); }
          const c = await sonuc(x, yol === 'kol' ? [x.e, h.kol] : [x.e]);
          assert.deepEqual([c.istasyonda, c.mamul], [[{ statu: null, m: '2.000' }], '10.000'], `OP${String(op)} ${yol}`);
        }
      } finally { await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [AYAR]); }
    });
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

  test('geri alma ve ters sıra: kolun kopya adımı sayımı geri alınınca stok değişmez (plan simetrik); kol katılmadan ana OP20 Durdur\'da başlamaz', async () => {
    const x = await hazirla({ adim: 2 });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, 1);
    await karar(h.kayit, 'rework');
    await bitir(x.e, 9);
    // 4697: bu ret yalnız Durdur'dadır; kurulum Uyarıyla geç.
    const HATALI_GECISI = 'uretim-emirleri.onceki-hatali-gecisi';
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT $1, '\"durdur\"'::jsonb, min(id) FROM kisi", [HATALI_GECISI]);
    await assert.rejects(baslat(x.e), (r: unknown) => r instanceof UygulamaHatasi && /birleşecek parti/.test(r.message), 'kol katılmadan OP20 başlamaz');
    await o().sahip.sorgu('DELETE FROM ayar WHERE anahtar = $1', [HATALI_GECISI]);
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

  // 4772: iş malzemelerinin paydası adımın kalanıdır; iş panosunun okuduğu hedef ve işlenenle aynı sayıdır.
  const isMalzemesi = async (istasyonId: number, e: number, opNo: number) => {
    const c = await istek<IsMalzemeleriCevabi & Hata>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(istasyonId)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const satirlar = c.govde.isler.filter((i) => i.uretimEmriId === e && i.opNo === opNo);
    assert.equal(satirlar.length, 1);
    const { kalanAdet, malzemeler: [m] } = satirlar[0]!;
    const pano = await o().vt.tx(async (db) => {
      const is = (await planlanacakIsEmirleri(db)).find((i) => i.uretimEmriId === e && i.opNo === opNo)!;
      return Math.max(0, is.adimAdedi! - (await takipAdimlari(db, [e])).get(e)!.find((a) => a.opNo === opNo)!.tuketim);
    });
    assert.equal(kalanAdet, pano, 'iş panosunun kalanıyla aynı');
    return [Number(m!.istasyonda), Number(m!.gereken), kalanAdet, m!.eksik];
  };
  const isMalzemesiIste = (istasyonId: number, uretimEmriId: number, opNo: number, malzemeId: number, kaynakKonumId: number | null) =>
    istek<Hata>('operator', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste', { istasyonId, uretimEmriId, opNo, malzemeId, kaynakKonumId, buEmrin: null, kaynakKimligi: randomUUID() });
  // Hurda düzeltmesi yetkilinindir.
  const istasyonSatirlari = async (istasyonId: number, e: number, opNo = 10) =>
    (await istek<IsMalzemeleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(istasyonId)}`)).govde.isler.find((i) => i.uretimEmriId === e && i.opNo === opNo)!.malzemeler;
  const sonOpNo = async (e: number) => (await o().vt.tek<{ n: number }>("SELECT op_no AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'calisiyor'", [e]))!.n;
  const hurda = async (e: number, adet: number) =>
    terminal(e, { tur: 'hurda', adet, hurdaNedeniId: (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id }, adet > 0);
  const konumOf = (istasyonId: number) => o().vt.tx((db) => istasyonKonumuBul(db, istasyonId, 'istasyonId'));
  const istekler = async (e: number, malzemeId: number) =>
    (await o().vt.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 AND malzeme_id = $2 ORDER BY id', [e, malzemeId])).map((x) => Number(x.m));

  test('4772 önceki adım 1 hurdayla bitti: sonraki adım 9 parça ister, önceki istasyondan 9 alır; önceden bitmemişken 10 yazar', async () => {
    const x = await ayriKur(3, { hammadde: '10' });
    await x.basla(x.e);
    await x.say(x.e, 9);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [0, 10, 10, true]);
    assert.equal((await hurda(x.e, 1)).durum, 200);
    await x.kapat(x.e);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [0, 9, 9, true]);
    const al = await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id));
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [9, 9, 9, false]);
    const yine = await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id));
    assert.equal(yine.durum, 400);
    assert.match(yine.govde.mesaj ?? '', /istasyonda yeterli var/);
    // Malzeme geldikten sonra hedef düşerse fazlası durur, yeni istek açılmaz.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET saglam_adet = 7 WHERE uretim_emri_id = $1 AND op_no = 10', [x.e]);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [9, 7, 7, false]);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, null)).durum, 400);
  });

  test('4772 önceki istasyonda fazlası dururken alma, adımın hedefi kadardır', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET saglam_adet = 7 WHERE uretim_emri_id = $1 AND op_no = 10', [x.e]);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id))).durum, 200);
    assert.deepEqual(await x.yerler(), ['A OP10 3', 'B OP10 7']);
  });

  test('4772 hammaddeli adım: hurda kalandan düşer, geri alınınca döner; depodan yalnız kalan istenir, hurdanın yerine malzeme genel istekle istenir', async () => {
    const x = await hazirla({ adim: 2, statulu: [10], miktar: '2.5', stok: '40', teslim: '17.5' });
    await baslat(x.e);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [17.5, 25, 10, false]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [5, 12.5, 5, false]);
    assert.equal((await hurda(x.e, 2)).durum, 200);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [0, 7.5, 3, true]);
    assert.equal((await hurda(x.e, -1)).durum, 200);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [2.5, 10, 4, false]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 200);
    assert.deepEqual(await istekler(x.e, x.hm), [7.5]);
    const genel = await istek<Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: x.hm, miktar: '2.5', istasyonId: x.a.id, uretimEmriId: x.e, not: null, kaynakKimligi: randomUUID() });
    assert.equal(genel.durum, 200, JSON.stringify(genel.govde));
    // İlk parça kararı bekleyen parça işlenmiştir.
    await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, is_emri_id) SELECT uretim_emri_id, $2, $3, 'karar_bekliyor', 1, false, id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10",
      [x.e, kisiler.get('operator'), x.a.id]);
    assert.deepEqual((await isMalzemesi(x.a.id, x.e, 10)).slice(1, 3), [7.5, 3]);
  });

  test('4772 kalite kararı bekleyen hatalı parça rafta durur ama kalan işe yetmez: 7 gelmiş, 5 sağlam 2 hatalıyken 3 istenir', async () => {
    const x = await hazirla({ adim: 2, statulu: [10], teslim: '7' });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, 2);
    const rafta = async () => (await sonuc(x, [x.e])).istasyonda.filter((r) => r.statu === null).map((r) => Number(r.m));
    assert.deepEqual(await rafta(), [2]);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [0, 3, 3, true]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 200);
    assert.deepEqual(await istekler(x.e, x.hm), [3]);
    await karar(h.kayit, 'hurda');
    assert.deepEqual(await rafta(), []);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [0, 3, 3, true], 'karar stoktan düşer, kalan değişmez');
  });

  test('4772 red kararı stok hareketi yazmaz: rafta duran 2 red parça kalan işe yetmez, yine 3 istenir', async () => {
    const x = await hazirla({ adim: 2, statulu: [10], teslim: '7' });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    await karar((await hatali(x.e, 2)).kayit, 'red');
    assert.deepEqual((await sonuc(x, [x.e])).istasyonda.filter((r) => r.statu === null).map((r) => Number(r.m)), [2]);
    assert.deepEqual(await isMalzemesi(x.a.id, x.e, 10), [0, 3, 3, true]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 200);
    assert.deepEqual(await istekler(x.e, x.hm), [3]);
  });

  test('4772 önceki adımdan gelen parça: kararı bekleyen ve red hatalı istasyondakinden bir kez düşer', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id))).durum, 200);
    await x.basla(x.e);
    await x.say(x.e, 5);
    const h = await hatali(x.e, 2);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [3, 3, 3, false], 'hatalı parça kola geçti, bir kez düşer');
    await karar(h.kayit, 'red');
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [3, 3, 3, false], 'red parça sahipsiz kaldı, yine işe yetmez');
  });

  for (const k of ['hurda', 'kabul', 'rework'] as const) test(`4772 önceki adımdan gelen parça: ${k} kararı istasyondakini ikinci kez düşürmez`, async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id))).durum, 200);
    await x.basla(x.e);
    await x.say(x.e, 5);
    await karar((await hatali(x.e, 2)).kayit, k);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [3, 3, 3, false]);
  });

  // 4826: 7 hammadde gelmiş, 5 sağlam, 2 hatalı. Rework koluna ayrılan parça hammaddesiyle rafta durur; ana emrin kalan işine yetmez.
  const yediGelmis = async (g: { statulu?: number[]; miktar?: string; teslim?: string; hatali?: number } = {}) => {
    const x = await hazirla({ adim: 2, statulu: g.statulu ?? [10], stok: '60', teslim: g.teslim ?? '7', ...(g.miktar === undefined ? {} : { miktar: g.miktar }) });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, g.hatali ?? 2);
    // Satırın istasyondaki ve gereken miktarı.
    const satir = async (e = x.e, istasyonId = x.a.id) => (await isMalzemesi(istasyonId, e, 10)).slice(0, 2);
    const rafta = async () => (await sonuc(x, [x.e])).istasyonda.filter((r) => r.statu === null).reduce((t, r) => t + Number(r.m), 0);
    const saglam = async (e: number, adet: number) => { const r = await terminal(e, { tur: 'saglam', adet }, adet > 0); assert.equal(r.durum, 200, String(r.mesaj)); };
    // Kolun tekrar adımı başka makinede başlar: ana emrin adımı sürer.
    const tekraraGel = async (kol: number, istasyonId = x.a.id) => {
      await bekleyenlereMakine(kol, await makineEkle(istasyonId));
      await baslat(kol); await bitir(kol, (await o().vt.tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [kol]))!.adet);
      await baslat(kol);
    };
    const konumId = await konumOf(x.a.id);
    const partiId = (await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2 AND statu_id IS NULL', [konumId, x.hm]))!.p;
    const elle = async (yol: 'cikis' | 'tasima', govde: object): Promise<number> => {
      const c = await istek<{ hareketIdler: number[] } & Hata>('depo', 'POST', `/stok/${yol}`, { malzemeId: x.hm, partiId, aciklama: null, ...govde });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.hareketIdler[0]!;
    };
    const fire = (miktar: string, uretimEmriId: number | null = x.e) => elle('cikis', { konumId, miktar, cikisNedeni: 'fire', ...(uretimEmriId === null ? {} : { uretimEmriId }) });
    return { ...x, ...h, satir, rafta, saglam, tekraraGel, konumId, partiId, fire, elle };
  };

  test('4826 rework: kol tekrar adımını yapana kadar 2 parça ana emrin değildir, kolun satırında görünür; iki satırın toplamı raftakini aşmaz', async () => {
    const x = await yediGelmis();
    assert.deepEqual(await x.satir(), [0, 3], 'karar yok');
    await karar(x.kayit, 'rework');
    assert.deepEqual([await x.satir(), await x.satir(x.kol)], [[0, 3], [2, 2]]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 200);
    assert.deepEqual(await istekler(x.e, x.hm), [3]);
    await istasyonaVer(x, '3');
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 5]);
    await x.tekraraGel(x.kol);
    assert.deepEqual([await x.satir(), await x.satir(x.kol)], [[3, 3], [2, 2]], 'rework adımı malzeme düşmez');
    await x.saglam(x.kol, 1);
    assert.deepEqual([await x.satir(), await x.satir(x.kol), await x.rafta()], [[3, 3], [1, 1], 4]);
    await x.saglam(x.kol, -1);
    assert.deepEqual([await x.satir(), await x.satir(x.kol), await x.rafta()], [[3, 3], [2, 2], 5]);
    assert.equal((await hurda(x.kol, 1)).durum, 200);
    assert.deepEqual([await x.satir(), await x.satir(x.kol), await x.rafta()], [[3, 3], [1, 1], 4]);
    await bitir(x.kol, 1);
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 3], 'kol bitti, rafta yalnız ana emrin malzemesi');
  });

  test('4826 kol tekrar adımını eksik bitirir: işlenmeyen parça rafta durur, ana emrin değildir', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    await x.tekraraGel(x.kol);
    await x.saglam(x.kol, 1);
    await bitir(x.kol, 1);
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 1]);
  });

  for (const k of [null, 'rework', 'red', 'hurda', 'kabul'] as const) test(`4826 kolun tekrar adımında 1 parça yeniden hatalı, karar ${k ?? 'yok'}: ana emre yine 0`, async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    await x.tekraraGel(x.kol);
    const h = await hatali(x.kol, 1);
    if (k !== null) await karar(h.kayit, k);
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], k === 'hurda' || k === 'kabul' ? 1 : 2]);
    if (k !== 'rework') return;
    await x.saglam(x.kol, 1);
    await bitir(x.kol, 1);
    await x.tekraraGel(h.kol);
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 1]);
    await x.saglam(h.kol, 1);
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 0]);
    await istasyonaVer(x, '3');
    assert.deepEqual(await x.satir(), [3, 3], 'kolun kolunda işlenen de düşmüştür');
  });

  test('4826 kolun bütünü yeniden hatalı: tekrar adımı kolun içinde açılır, ana emre yine 0', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    await x.tekraraGel(x.kol);
    const h = await hatali(x.kol, 2);
    assert.equal(h.kolAcildi, false);
    assert.deepEqual(await x.satir(), [0, 3]);
    await karar(h.kayit, 'rework');
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 2]);
    await x.tekraraGel(x.kol);
    await x.saglam(x.kol, 1);
    await istasyonaVer(x, '3');
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 4]);
  });

  test('4826 kolun kolu önce işler: kolda daha işlenmemiş parça düşülmeye devam eder', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    await x.tekraraGel(x.kol);
    const h = await hatali(x.kol, 1);
    await karar(h.kayit, 'rework');
    await x.tekraraGel(h.kol);
    await x.saglam(h.kol, 1);
    await istasyonaVer(x, '3');
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 4]);
  });

  test('4826 rework kolu partilere dağıtılır: tekrar adımını yapan partinin parçası düşer, partinin yeniden hatalısı bir kez izlenir', async () => {
    const dagit = async (x: Awaited<ReturnType<typeof yediGelmis>>, adetler: number[]): Promise<number[]> => {
      await karar(x.kayit, 'rework');
      await x.tekraraGel(x.kol);
      const c = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(x.kol)}/partilere-dagit`, { surum: await surum(x.kol), partiler: adetler.map((adet) => ({ adet })) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const partiler = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [x.kol])).map((r) => r.id);
      for (const p of partiler) { await bekleyenlereMakine(p, await makineEkle(x.a.id)); await baslat(p); }
      return partiler;
    };
    const x = await yediGelmis();
    const [ilk, ikinci] = await dagit(x, [1, 1]) as [number, number];
    await istasyonaVer(x, '3');
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 5]);
    const butun = await hatali(ikinci, 1);
    assert.equal(butun.kolAcildi, false);
    await karar(butun.kayit, 'rework');
    await x.tekraraGel(ikinci);
    await x.saglam(ikinci, 1);
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 4], 'partinin bütünü yeniden hatalı, kendi içinde işlendi');
    await x.saglam(ilk, 1);
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 3]);

    const y = await yediGelmis({ teslim: '8', hatali: 3 });
    const [buyuk] = await dagit(y, [2, 1]) as [number, number];
    const biri = await hatali(buyuk, 1);
    assert.equal(biri.kolAcildi, true);
    await karar(biri.kayit, 'rework');
    await y.tekraraGel(biri.kol);
    await y.saglam(biri.kol, 1);
    await istasyonaVer(y, '2');
    assert.deepEqual([await y.satir(), await y.rafta()], [[2, 2], 4], 'partinin kolunda işlenen bir kez düşer');
  });

  test('4826 hatalı kayıt iptal edilince (Hatalı -1) parça yine ana emrindir', async () => {
    const x = await yediGelmis({ hatali: 1 });
    const ikinci = await hatali(x.e, 1);
    assert.deepEqual(await x.satir(), [0, 3]);
    const c = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${String(x.e)}/hatali-kayitlari/${String(ikinci.kayit)}/iptal`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await x.satir(), [1, 4]);
  });

  test('4826 red kararlı parça raftan elle çıkınca düşme biter: yeni gelen malzeme tam görünür; çıkış geri alınınca döner', async () => {
    const x = await yediGelmis();
    await x.fire('0.5');
    await istasyonaVer(x, '0.5');
    await karar(x.kayit, 'red');
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 2], 'redden önceki fire redden sayılmaz');
    const ilk = await x.fire('1');
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 1]);
    await istasyonaVer(x, '3');
    assert.deepEqual(await x.satir(), [3, 3], '1 red hâlâ rafta');
    await x.fire('1', null);
    assert.deepEqual(await x.satir(), [2, 3], 'emri bilinmeyen çıkış redden sayılmaz');
    await x.fire('1');
    assert.deepEqual([await x.satir(), await x.rafta()], [[2, 3], 2]);
    const g = await istek<Hata>('depo', 'POST', `/stok/hareketler/${String(ilk)}/geri-al`, { aciklama: 'ORN geri alma' });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual([await x.satir(), await x.rafta()], [[2, 3], 3]);
  });

  test('4826 kolun içinde red: çıkış kola da ana emre de yazılsa bir kez sayılır', async () => {
    for (const kime of ['kol', 'e'] as const) {
      const x = await yediGelmis();
      await karar(x.kayit, 'rework');
      await x.tekraraGel(x.kol);
      await karar((await hatali(x.kol, 1)).kayit, 'red');
      await x.fire('1', x[kime]);
      assert.deepEqual([await x.satir(), await x.satir(x.kol), await x.rafta()], [[0, 3], [1, 1], 1], kime);
      await istasyonaVer(x, '3');
      assert.deepEqual(await x.satir(), [3, 3], kime);
      await x.saglam(x.kol, 1);
      await bitir(x.kol, 1);
      assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 3], `${kime}: kol bitince de`);
    }
  });

  test('4826 rework kolu elle iptal edilemez: kalite adımı bitmiştir, parça yolda kalmaz', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    const i = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(x.kol)}/iptal`, { surum: await surum(x.kol) });
    assert.equal(i.durum, 409);
    assert.deepEqual(await x.satir(), [0, 3]);
  });

  test('4826 birim miktar 2,5: elle çıkan yarım miktar da düşer', async () => {
    const x = await yediGelmis({ miktar: '2.5', teslim: '17.5' });
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '7.5');
    assert.deepEqual(await x.satir(), [7.5, 7.5]);
    await x.fire('2.5'); await x.fire('1');
    assert.deepEqual([await x.satir(), await x.rafta()], [[7.5, 7.5], 9]);
  });

  test('4826 önceki adımdan gelen parça: rework kolunda yeniden red olan ne ana emrin ne kolun satırında işe yarar', async () => {
    const x = await ayriKur();
    await x.yap(x.e, 10);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id))).durum, 200);
    await x.basla(x.e);
    await x.say(x.e, 5);
    const h = await hatali(x.e, 2);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(h.kol, await makineEkle(x.b.id));
    await baslat(h.kol); await bitir(h.kol, 2); await baslat(h.kol);
    await karar((await hatali(h.kol, 1)).kayit, 'red');
    assert.deepEqual([await isMalzemesi(x.b.id, x.e, 20), await isMalzemesi(x.b.id, h.kol, 20)], [[3, 3, 3, false], [1, 1, 1, false]]);
  });

  test('4826 tekrar adımı başka istasyonda sayılınca bu raftaki parça yerinde kalır, ana emre yine 0', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    const b = await istasyon();
    await x.tekraraGel(x.kol, b.id);
    await x.saglam(x.kol, 1);
    const burada = (await o().vt.tek<{ m: string }>('SELECT sum(miktar)::text AS m FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2 AND statu_id IS NULL', [x.konumId, x.hm]))!.m;
    assert.deepEqual([await x.satir(), Number(burada)], [[0, 3], 2]);
  });

  for (const k of ['onay', 'ret'] as const) test(`4826 tekrar adımında ilk parça karar bekler, sonra ${k}: malzemesi sayılırken düşmüştür, ana emre üç anda da 0`, async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'rework');
    await x.tekraraGel(x.kol);
    const y = await yonetici();
    await o().vt.tx((db) => emirSayim(db, y, x.kol, { tur: 'saglam', adet: 1 }, { kararBekliyor: true }));
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 1]);
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, y.id, x.kol, k));
    assert.deepEqual([await x.satir(), await x.rafta()], [[0, 3], 1]);
  });

  test('4826 red parça hurda alanına taşınınca düşme biter, geri gelince döner; emri bilinmeyen lotta düşme sürer', async () => {
    sira += 1;
    const hurdaAlani = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, $1, 'hurda', 'ORN hurda' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id", [`HPS-H${String(sira)}`]))!.id;
    const x = await yediGelmis();
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '3');
    const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    // Üretim lotunun hammaddesi emrin partisindedir (4750).
    const emrinLotu = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, 'ORN-4826') RETURNING id", [x.hm, x.e, kisiler.get('depo')]))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', 2, now())", [x.hm, x.konumId, emrinLotu]);
    assert.deepEqual(await x.satir(), [5, 3]);
    await x.elle('tasima', { partiId: emrinLotu, kaynakKonumId: x.konumId, hedefKonumId: kabul, miktar: '1' });
    assert.deepEqual(await x.satir(), [4, 3], 'depoya dönen parça red değildir');
    await x.elle('tasima', { partiId: emrinLotu, kaynakKonumId: kabul, hedefKonumId: x.konumId, miktar: '1' });
    await x.elle('tasima', { kaynakKonumId: x.konumId, hedefKonumId: hurdaAlani, miktar: '1' });
    assert.deepEqual(await x.satir(), [4, 3], 'tedarikçi lotunun emri bilinmez, düşme sürer');
    await x.elle('tasima', { partiId: emrinLotu, kaynakKonumId: x.konumId, hedefKonumId: hurdaAlani, miktar: '2' });
    assert.deepEqual(await x.satir(), [4, 3], 'emrin lotundan çıkan 2 red artık rafta değil');
    await x.elle('tasima', { partiId: emrinLotu, kaynakKonumId: hurdaAlani, hedefKonumId: x.konumId, miktar: '1' });
    assert.deepEqual(await x.satir(), [4, 3], 'geri gelen 1 parça yine red');
  });

  test('4826 iki red arasında çıkan fire ilk redden düşer', async () => {
    const x = await yediGelmis({ hatali: 1 });
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '3');
    await x.fire('1');
    await karar((await hatali(x.e, 1)).kayit, 'red');
    assert.deepEqual([await x.satir(), await x.rafta()], [[3, 3], 4]);
  });

  test('4826 red bakiyeden çıkan fire rafı eksiltmez, düşme sürer', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '3');
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'red', 2, now())", [x.hm, x.konumId, x.partiId]);
    await x.elle('cikis', { konumId: x.konumId, miktar: '2', cikisNedeni: 'fire', uretimEmriId: x.e, kaliteDurumu: 'red' });
    assert.deepEqual(await x.satir(), [3, 3]);
    await x.fire('2');
    assert.deepEqual(await x.satir(), [3, 3], 'serbest çıkış redden düşer');
  });

  test('4826 hurda sayımının kendi çıkışı ve fire dışında elle çıkış redden sayılmaz', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '3');
    assert.equal((await hurda(x.e, 1)).durum, 200);
    assert.deepEqual([await x.satir(), await x.rafta()], [[2, 2], 4]);
    await x.elle('cikis', { konumId: x.konumId, miktar: '1', cikisNedeni: 'numune', uretimEmriId: x.e });
    assert.deepEqual([await x.satir(), await x.rafta()], [[1, 2], 3]);
  });

  test('4826 aynı istasyondaki hâl almış parçanın çıkışı hammaddedeki reddi azaltmaz', async () => {
    const x = await yediGelmis();
    await karar(x.kayit, 'red');
    await istasyonaVer(x, '3');
    // Elle çıkış ekranı hâl almış parçayı seçtirmez; kayıt doğrudan yazılır.
    const cikis = (statuId: number | null) => o().sahip.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('cikis', pg_current_xact_id(), $6) RETURNING id),
         h AS (INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, miktar, kaynak_konum_id, kaynak_statu_id, cikis_nedeni, uretim_emri_id, kisi_id)
           VALUES ('cikis', $1, $2, 'kisi', 2, $3, $4, 'fire', $5, $6) RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [x.hm, x.partiId, x.konumId, statuId, x.e, kisiler.get('depo')]);
    await cikis(x.statu.get(10)!);
    assert.deepEqual(await x.satir(), [3, 3]);
    await cikis(null);
    assert.deepEqual(await x.satir(), [5, 3]);
  });

  const isMalzemesiSorgusu = async (istasyonId: number): Promise<number> => o().vt.okumaTx(async (db) => {
    let n = 0;
    await istasyonlarinIsMalzemeleri(new Proxy(db, { get: (h, ad, al) => {
      const d = Reflect.get(h, ad, al) as unknown;
      return typeof d !== 'function' ? d : (...a: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, a); };
    } }), [istasyonId]);
    return n;
  });
  test('4826 iş malzemelerinin sorgu sayısı hatalı kayıt ve kol sayısıyla büyümez', async () => {
    const x = await yediGelmis({ hatali: 1 });
    await karar(x.kayit, 'red');
    const bir = await isMalzemesiSorgusu(x.a.id);
    for (let i = 0; i < 3; i += 1) await karar((await hatali(x.e, 1)).kayit, 'red');
    assert.equal(await isMalzemesiSorgusu(x.a.id), bir);
  });

  // 4852: hâl değiştirmeyen OP10; 7 gelmiş, 5 sağlam. OP20 başka istasyondadır (ayri: false ise aynı yerde).
  const yerinde = async (g: { statulu?: number[]; miktar?: string; teslim?: string; adim?: number; saglam?: number; ayri?: boolean } = {}) => {
    const x = await hazirla({ adim: g.adim ?? 3, statulu: g.statulu ?? [], stok: '60', teslim: g.teslim ?? '7', ...(g.miktar === undefined ? {} : { miktar: g.miktar }) });
    const b = await istasyon(), c = await istasyon();
    const ops = await adimlari(x.e);
    const y = await yonetici();
    const yerles = (n: number, makine: number) => o().vt.tx((db) => isEmriKaynagiYaz(db, y, ops[n]!, { tur: 'makine', id: makine }));
    if (ops.length > 1) await yerles(1, g.ayri === false ? await makineEkle(x.a.id) : b.makine);
    if (ops.length > 2) await yerles(2, c.makine);
    await baslat(x.e);
    const say = async (adet: number, e = x.e) => { const r = await terminal(e, { tur: 'saglam', adet }, adet > 0); assert.equal(r.durum, 200, String(r.mesaj)); };
    if ((g.saglam ?? 5) > 0) await say(g.saglam ?? 5);
    const satir = async (opNo = 10, istasyonId = x.a.id, e = x.e) => (await isMalzemesi(istasyonId, e, opNo)).slice(0, 2);
    const konumId = await konumOf(x.a.id);
    const partiId = (await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2 AND statu_id IS NULL ORDER BY id LIMIT 1', [konumId, x.hm]))!.p;
    const gonder = async (miktar: string, hedef: object, ek: object = {}, kaynakKonumId = konumId) => {
      const c2 = await istek<{ teslim: { id: number; surum: number } } & Hata>('operator', 'POST', '/stok/teslimler/gonder',
        { malzemeId: x.hm, miktar, statuId: null, kaynak: { konumId: kaynakKonumId }, hedef, uretimEmriId: x.e, kaynakKimligi: randomUUID(), kartOnayi: true, ...ek });
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
      return c2.govde.teslim;
    };
    const kapat = async (t: { id: number; surum: number }, yol: 'teslim-al' | 'reddet' | 'iptal-et', miktar?: string, kim = 'operator') => {
      const c2 = await istek<Hata>(kim, 'POST', `/stok/teslimler/${String(t.id)}/${yol}`, { surum: t.surum, ...(yol === 'teslim-al' ? { alinan: miktar } : yol === 'reddet' ? { neden: 'ORN red' } : {}) });
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
    };
    const elle = async (yol: 'cikis' | 'tasima', govde: object): Promise<number> => {
      const c2 = await istek<{ hareketIdler: number[] } & Hata>('depo', 'POST', `/stok/${yol}`, { malzemeId: x.hm, partiId, aciklama: null, ...govde });
      assert.equal(c2.durum, 200, JSON.stringify(c2.govde));
      return c2.govde.hareketIdler[0]!;
    };
    const adimBaslat = (n: number) => o().vt.tx((db) => emirBaslat(db, y, x.e, undefined, undefined, ops[n], { refakatPartisiId: null, gerekce: 'ORN gerekce' }));
    // OP20 (ve OP30) önceki adım sürerken başlar.
    const paralel = async () => {
      await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND sira > 1", [x.e]);
      await adimBaslat(1);
    };
    const adimSay = (n: number, tur: 'saglam' | 'hurda', adet: number) => o().vt.tx(async (db) => emirSayim(db, y, x.e, sayimGovdesi.parse(
      tur === 'saglam' ? { tur, adet } : { tur, adet, hurdaNedeniId: (await db.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id }), { ilkParca: 'gerekmez', isEmriId: ops[n]! }));
    return { ...x, b, c, ops, adimBaslat, paralel, adimSay, yerles, say, satir, konumId, partiId, gonder, kapat, elle };
  };
  // Partisi emre açılmış malzeme (fasondan ya da akıştan dönen gibi).
  const emrinLotu = async (x: { hm: number; e: number; konumId: number }, miktar: string): Promise<number> => {
    const id = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id", [x.hm, x.e, kisiler.get('depo'), `ORN-4852-${String(x.e)}`]))!.id;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', $4, now())", [x.hm, x.konumId, id, miktar]);
    return id;
  };

  test('4852 hâl değiştirmeyen ilk adım: sayılan parça hammadde değildir; istenen, gelen ve ileri giden', async () => {
    const x = await yerinde();
    assert.deepEqual(await x.satir(), [2, 5]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 200);
    assert.deepEqual(await istekler(x.e, x.hm), [3]);
    await istasyonaVer(x, '3');
    assert.deepEqual(await x.satir(), [5, 5]);
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 400);
    const t = await x.gonder('4', { istasyonId: x.b.id });
    assert.deepEqual(await x.satir(), [5, 5], 'yolda');
    await x.kapat(t, 'teslim-al', '4');
    assert.deepEqual(await x.satir(), [5, 5], 'alındı');
    const geri = await x.gonder('1', { istasyonId: x.a.id }, {}, await konumOf(x.b.id));
    await x.kapat(geri, 'teslim-al', '1');
    assert.deepEqual(await x.satir(), [5, 5], 'biri geri geldi');
    await x.say(-1);
    assert.deepEqual(await x.satir(), [6, 6]);
    assert.equal((await hurda(x.e, 1)).durum, 200);
    assert.deepEqual(await x.satir(), [5, 5], 'hurda stoktan düşer');
  });

  for (const yol of ['iptal-et', 'reddet'] as const) test(`4852 ileri giden teslim ${yol}: parça yine burada`, async () => {
    const x = await yerinde();
    const t = await x.gonder('4', { istasyonId: x.b.id });
    assert.deepEqual(await x.satir(), [2, 5]);
    await x.kapat(t, yol);
    assert.deepEqual(await x.satir(), [2, 5]);
  });

  test('4852 sonraki adım parçayı bu istasyondan sayımla çeker; sayımı düşünce geri döner', async () => {
    const x = await yerinde();
    await x.paralel();
    for (const [tur, adet] of [['saglam', 3], ['saglam', -1], ['hurda', 1]] as const) {
      await x.adimSay(1, tur, adet);
      assert.deepEqual(await x.satir(), [2, 5], `${tur} ${String(adet)}`);
    }
  });

  test('4852 sonraki adımın hurda kararı parçayı bu istasyondan kolun hareketiyle düşer', async () => {
    const x = await yerinde({ statulu: [20] });
    await x.paralel();
    await x.adimSay(1, 'saglam', 1);
    const h = await hatali(x.e, 2, x.ops[1]);
    assert.deepEqual(await x.satir(), [2, 5], 'karar yok');
    await karar(h.kayit, 'hurda');
    assert.deepEqual(await x.satir(), [2, 5], 'karar verildi');
  });

  test('4852 arada hâl değiştirmeyen adım varken daha sonraki adım parçayı bu istasyondan çeker', async () => {
    const x = await yerinde();
    await x.paralel();
    await x.adimSay(1, 'saglam', 4);
    await x.adimBaslat(2);
    await x.adimSay(2, 'saglam', 3);
    assert.deepEqual([await x.satir(), await x.satir(20, x.b.id), await x.satir(30, x.c.id)], [[2, 5], [0, 6], [0, 7]]);
  });

  test('4852 depoya dönen malzeme ileri gitmiş sayılmaz, akıştan depoya bırakılan sayılır; fazlası gönderilince eksiye inmez', async () => {
    const depo = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, 'YRD-R1', 'depo_zemini', 'ORN zemin' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!.id;
    const x = await yerinde();
    await x.kapat(await x.gonder('2', { konumId: depo }), 'teslim-al', '2', 'depo');
    assert.deepEqual(await x.satir(), [0, 5]);
    const y = await yerinde();
    await y.gonder('5', { konumId: depo }, { birak: true, akis: { isEmriId: y.ops[0], gerekce: 'ORN tezgah dolu' } });
    assert.deepEqual(await y.satir(), [2, 5]);
    const w = await yerinde();
    const yolda = await w.gonder('5', { konumId: depo }, { akis: { isEmriId: w.ops[0], gerekce: 'ORN depoda bekleyecek' } });
    assert.deepEqual(await w.satir(), [2, 5], 'akıştan depoya, yolda');
    await w.kapat(yolda, 'teslim-al', '5', 'depo');
    assert.deepEqual(await w.satir(), [2, 5]);
    const z = await yerinde();
    await z.kapat(await z.gonder('6', { istasyonId: z.b.id }), 'teslim-al', '6');
    assert.deepEqual([await z.satir(), await z.satir(20, z.b.id)], [[1, 5], [6, 10]]);
  });

  test('4852 iki ardışık adım aynı istasyonda, ikisi de hâl değiştirmiyor: sonraki adım yalnız öncekinden geçeni görür', async () => {
    const x = await yerinde({ ayri: false });
    assert.deepEqual([await x.satir(), await x.satir(20)], [[2, 5], [5, 10]]);
    await x.paralel();
    await x.adimSay(1, 'saglam', 3);
    assert.deepEqual([await x.satir(), await x.satir(20)], [[2, 5], [2, 7]]);
    await x.kapat(await x.gonder('3', { istasyonId: x.b.id }), 'teslim-al', '3');
    assert.deepEqual([await x.satir(), await x.satir(20)], [[2, 5], [2, 7]], 'OP20 bitirdiği 3 parçayı gönderdi');
  });

  test('4852 iş yarıda başka istasyona alınır: orada sayılmayan parça düşülmez', async () => {
    const x = await yerinde();
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = $1', [x.ops[0], x.c.id]);
    const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder',
      { malzemeId: x.hm, miktar: '2', statuId: null, kaynak: { konumId: x.konumId }, hedef: { istasyonId: x.c.id }, uretimEmriId: x.e, kaynakKimligi: randomUUID(), kartOnayi: true });
    await x.kapat(t.govde.teslim, 'teslim-al', '2');
    assert.deepEqual(await x.satir(10, x.c.id), [2, 5]);
  });

  test('4852 sonraki adım hâl değiştirir: çektiği, hurdası, geri alınanı ve kendi satırı', async () => {
    for (const ayri of [true, false]) {
      const x = await yerinde({ statulu: [20], ayri });
      const op20 = async () => (ayri ? null : await x.satir(20));
      await x.paralel();
      for (const [tur, adet, kalan] of [['saglam', 3, 7], ['saglam', -1, 8], ['hurda', 1, 7]] as const) {
        await x.adimSay(1, tur, adet);
        assert.deepEqual([await x.satir(), await op20()], [[2, 5], ayri ? null : [kalan - 5, kalan]], `${String(ayri)} ${tur} ${String(adet)}`);
      }
    }
  });

  for (const k of [null, 'rework', 'red', 'hurda', 'kabul', 'sartli_kabul'] as const) test(`4852 hatalı 2 parça, karar ${k ?? 'yok'}: ana satır 0 / 3; kolun yaptığı da işlenmiştir`, async () => {
    const x = await yerinde();
    const h = await hatali(x.e, 2);
    if (k !== null) await karar(h.kayit, k);
    assert.deepEqual(await x.satir(), [0, 3]);
    await istasyonaVer(x, '3');
    assert.deepEqual(await x.satir(), [3, 3]);
    if (k !== 'rework') return;
    await bekleyenlereMakine(h.kol, await makineEkle(x.a.id));
    await baslat(h.kol); await bitir(h.kol, 2);
    await baslat(h.kol);
    for (const kalan of [1, 0]) {
      await x.say(1, h.kol);
      assert.deepEqual(await x.satir(), [3, 3], `kolda ${String(kalan)} kaldı`);
      if (kalan > 0) assert.deepEqual(await x.satir(await sonOpNo(h.kol), x.a.id, h.kol), [kalan, kalan], 'kolun satırı');
    }
    await bitir(h.kol, 2);
    assert.deepEqual(await x.satir(), [3, 3], 'kol katıldı');
  });

  for (const k of ['onay', 'ret'] as const) test(`4852 ilk parça karar bekler, sonra ${k}: üç anda da işlenmiştir`, async () => {
    const x = await yerinde({ saglam: 4 });
    const y = await yonetici();
    await o().vt.tx((db) => emirSayim(db, y, x.e, { tur: 'saglam', adet: 1 }, { kararBekliyor: true }));
    const bekleyen = await x.satir();
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, y.id, x.e, k));
    assert.deepEqual([bekleyen, await x.satir()], [[2, 5], [2, k === 'onay' ? 5 : 6]]);
  });

  test('4852 ortadaki hâl değiştirmeyen adım, birim miktar 2,5 ve girdisi sayımda düşen adım', async () => {
    const x = await yerinde({ statulu: [10], saglam: 0 });
    x.statu.set(20, x.statu.get(10)!);
    await bitir(x.e, 7);
    assert.equal((await isMalzemesiIste(x.b.id, x.e, 20, x.hm, x.konumId)).durum, 200);
    await x.adimBaslat(1);
    assert.deepEqual(await x.satir(20, x.b.id), [7, 7]);
    await x.adimSay(1, 'saglam', 5);
    assert.deepEqual(await x.satir(20, x.b.id), [2, 2]);
    const y = await yerinde({ miktar: '2.5', teslim: '17.5' });
    assert.deepEqual(await y.satir(), [5, 12.5]);
    const z = await yerinde({ statulu: [10] });
    assert.deepEqual(await z.satir(), [2, 5]);
    const tek = await yerinde({ adim: 1 });
    assert.deepEqual(await tek.satir(), [2, 5]);
  });

  test('4852 elle taşınan parça: partisi emrinse ileri gitmiştir, emri bilinmiyorsa işlenmiş sayılmaya devam eder', async () => {
    const x = await yerinde();
    const hedefKonumId = await konumOf(x.b.id);
    await x.elle('tasima', { kaynakKonumId: x.konumId, hedefKonumId, miktar: '1' });
    assert.deepEqual(await x.satir(), [1, 5]);
    const lot = await emrinLotu(x, '2');
    assert.deepEqual(await x.satir(), [3, 5]);
    await x.elle('tasima', { partiId: lot, kaynakKonumId: x.konumId, hedefKonumId, miktar: '2' });
    assert.deepEqual(await x.satir(), [3, 5]);
  });

  test('4852 emrin partisindeki malzeme karantinaya taşınırsa ileri gitmiş sayılmaz', async () => {
    const x = await yerinde();
    const partiId = await emrinLotu(x, '3');
    assert.deepEqual(await x.satir(), [5, 5]);
    const karantina = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-4862', 'karantina' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!.id;
    await x.elle('tasima', { partiId, miktar: '3', kaynakKonumId: x.konumId, hedefKonumId: karantina });
    assert.deepEqual(await x.satir(), [2, 5]);
  });
  test('4852 başka istasyondaki kolda kabul edilen hatalı parça bu istasyonda işlenmiş sayılmaz', async () => {
    const x = await yerinde();
    const h = await hatali(x.e, 2);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(h.kol, x.c.makine);
    await baslat(h.kol); await bitir(h.kol, 2);
    await baslat(h.kol);
    const kk = await hatali(h.kol, 1);
    assert.deepEqual(await x.satir(), [0, 3]);
    await karar(kk.kayit, 'kabul');
    assert.deepEqual(await x.satir(), [1, 3]);
  });

  test('4852 emre elle verilen malzeme işlenenlerin içindedir: raftan yalnız kalanı düşer', async () => {
    for (const [statulu, ilk, sonra] of [[[], [5, 0], [5, 0]], [[10], [2, 3], [1, 4]]]) {
      const x = await yerinde({ statulu: statulu! });
      const kabul = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
      const verilen = async () => { const [m] = await istasyonSatirlari(x.a.id, x.e); return [Number(m!.istasyonda), Number(m!.emreVerilen ?? 0)]; };
      await x.elle('cikis', { konumId: kabul, miktar: '3', cikisNedeni: 'uretime_sarf', uretimEmriId: x.e });
      assert.deepEqual(await verilen(), ilk);
      await x.elle('cikis', { konumId: x.konumId, miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId: x.e });
      assert.deepEqual(await verilen(), sonra);
    }
  });

  test('4852 iş malzemelerinin sorgu sayısı emirle ve işlenmiş parçayla büyümez', async () => {
    const x = await yerinde({ saglam: 0 });
    const islenmemis = await isMalzemesiSorgusu(x.a.id);
    await x.say(5);
    const sayilar = [islenmemis, await isMalzemesiSorgusu(x.a.id)];
    for (let i = 0; i < 3; i += 1) {
      const e = await emirAc(x.mm, x.hm, await makineEkle(x.a.id), 3);
      sayilar.push(await isMalzemesiSorgusu(x.a.id));
      await baslat(e);
      await x.say(1, e);
      sayilar.push(await isMalzemesiSorgusu(x.a.id));
    }
    // Hammaddesi gelmemiş emir başlayınca malzeme isteği açılır (4866); isteklerin teslimi tek sorguyla okunur.
    assert.equal(new Set(sayilar.slice(3)).size, 1, sayilar.join(' '));
  });

  test('4852 bölünen emir: iki kolun işlediği de aynı rafta durur, ikisinin satırından düşer', async () => {
    const x = await yerinde();
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, await makineEkle(x.a.id));
    assert.deepEqual([await x.satir(), await x.satir(10, x.a.id, kol)], [[2, 3], [2, 2]]);
    await baslat(kol);
    await x.say(1, kol);
    assert.deepEqual([await x.satir(), await x.satir(10, x.a.id, kol)], [[1, 3], [1, 1]]);
  });

  test('4852 başka istasyondaki kol malzemesini bu raftan alır: giden parça işlenmemiştir', async () => {
    const x = await yerinde();
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, x.c.makine);
    assert.deepEqual(await x.satir(), [2, 3]);
    const t = await x.gonder('2', { istasyonId: x.c.id }, { uretimEmriId: kol });
    assert.deepEqual(await x.satir(), [0, 3], 'yolda');
    await x.kapat(t, 'teslim-al', '2');
    assert.deepEqual([await x.satir(), await x.satir(10, x.c.id, kol)], [[0, 3], [2, 2]]);
  });

  test('4852 rafta kolun ihtiyacından az malzeme kalınca kolun satırı da ana emrin işlediğini saymaz', async () => {
    const x = await yerinde({ teslim: '6' });
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, await makineEkle(x.a.id));
    assert.deepEqual([await x.satir(), await x.satir(10, x.a.id, kol)], [[1, 3], [1, 2]]);
  });

  test('4852 sonraki adımın kolu parçayı bu istasyondan çeker: burada işi süren kolun satırı değişmez', async () => {
    const x = await yerinde({ statulu: [20], teslim: '10' });
    const kol = await bol(x.e, 1, 2, 20);
    await bekleyenlereMakine(kol, await makineEkle(x.a.id));
    await bitir(x.e, 8);
    assert.deepEqual(await x.satir(10, x.a.id, kol), [2, 2]);
    const sonrakiKol = await bol(x.e, 2, 3, 30);
    await bekleyenlereMakine(sonrakiKol, await makineEkle(x.b.id));
    await baslat(sonrakiKol);
    await x.say(3, sonrakiKol);
    assert.deepEqual(await x.satir(10, x.a.id, kol), [2, 2]);
  });

  test('4852 kolun bütünü yeniden hatalı: kolun içindeki tekrar adımının işlediği de düşer', async () => {
    const x = await yerinde();
    const h = await hatali(x.e, 2);
    await karar(h.kayit, 'rework');
    await istasyonaVer(x, '3');
    const tekraraGel = async () => { await bekleyenlereMakine(h.kol, await makineEkle(x.a.id)); await baslat(h.kol); await bitir(h.kol, 2); await baslat(h.kol); };
    await tekraraGel();
    const ikinci = await hatali(h.kol, 2);
    assert.equal(ikinci.kolAcildi, false);
    await karar(ikinci.kayit, 'rework');
    await tekraraGel();
    assert.deepEqual(await x.satir(), [3, 3]);
    await x.say(2, h.kol);
    assert.deepEqual(await x.satir(), [3, 3], 'tekrar adımı işledi');
  });

  test('4852 adımın bütünü hatalı, emir içinde rework: tekrar adımının işlediği düşer, sonraki adıma yalnız o geçer', async () => {
    const x = await yerinde({ saglam: 0, ayri: false, teslim: '12' });
    const h = await hatali(x.e, 10);
    assert.equal(h.kolAcildi, false);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(x.e, await makineEkle(x.a.id));
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    await x.say(4);
    assert.deepEqual([await x.satir(20), await x.satir(30)], [[4, 10], [0, 10]]);
  });

  test('4852 fasona giden parça gidişte, dönüşte ve gidiş geri alınınca işlenmiştir', async () => {
    const x = await yerinde();
    const fason = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT id, 'HPS-FSN', 'fason', 'ORN fason' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!.id;
    const lot = await emrinLotu(x, '7');
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE konum_id = $1 AND parti_id = $2', [x.konumId, x.partiId]);
    const tasi = async (kaynakKonumId: number, hedefKonumId: number, miktar: string) => {
      const c = await istek<{ hareketIdler: number[] } & Hata>('depo', 'POST', '/stok/tasima', { malzemeId: x.hm, partiId: lot, kaynakKonumId, hedefKonumId, miktar, aciklama: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await x.satir(), [2, 5]);
      return c.govde.hareketIdler[0]!;
    };
    await tasi(x.konumId, fason, '4');
    await tasi(fason, x.konumId, '3');
    const gidis = await tasi(x.konumId, fason, '2');
    const geri = await istek<Hata>('depo', 'POST', `/stok/hareketler/${String(gidis)}/geri-al`, { aciklama: 'ORN' });
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.deepEqual(await x.satir(), [2, 5]);
  });

  test('4852 dalların birleştiği adım aynı istasyonda: her dalın parçasından yalnız o daldan geçen görünür', async () => {
    const d = await dalliKur();
    await d.adimBaslat(d.e, await d.ie(10));
    await o().vt.tx(async (db) => emirSayim(db, await yonetici(), d.e, sayimGovdesi.parse({ tur: 'saglam', adet: 5 }), { ilkParca: 'gerekmez' }));
    const satir = async (op: number) => (await istasyonSatirlari(d.x.a.id, d.e, op)).map((m) => [m.malzemeId, Number(m.istasyonda), Number(m.gereken)]);
    assert.deepEqual([await satir(10), await satir(20)], [[[d.hm1, 7, 5]], [[d.hm2, 12, 10]]]);
    assert.deepEqual((await satir(30)).sort((a, b) => a[0]! - b[0]!), [[d.hm1, 5, 10], [d.hm2, 0, 10]].sort((a, b) => a[0]! - b[0]!));
  });

  test('4772 bölünen emir: ortak OP10 iki partiyi birden ister ve bir kez yazılır, OP20 her partiye kendi adedini; kol katılınca ana OP20 kolun yaptığını istemez', async () => {
    const x = await ayriKur();
    const kol = await bol(x.e, 2, 4, 30);
    await bekleyenlereMakine(kol, x.b.makine);
    const satirlar = (await istek<IsMalzemeleriCevabi>('operator', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(x.a.id)}`)).govde.isler;
    assert.deepEqual(satirlar.map((i) => [i.uretimEmriId, i.opNo, i.kalanAdet]), [[x.e, 10, 10]]);
    assert.deepEqual([await isMalzemesi(x.b.id, x.e, 20), await isMalzemesi(x.b.id, kol, 20), await isMalzemesi(x.c.id, x.e, 30)].map((m) => m[2]), [6, 4, 10]);
    await x.yap(x.e, 10);
    await x.yap(kol, 4);
    assert.equal((await o().vt.tek<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [x.e]))!.adet, 10, 'kol katıldı');
    assert.deepEqual([await isMalzemesi(x.b.id, x.e, 20), await isMalzemesi(x.c.id, x.e, 30)].map((m) => m[2]), [6, 10]);
  });

  test('4772 rework kolu: ana emrin sonraki adımı kol katılana kadar eldeki sağlamı ister, katılınca payda artar', async () => {
    const x = await ayriKur();
    const kol = await x.reworkKolu();
    assert.equal((await isMalzemesi(x.c.id, x.e, 30))[2], 8);
    await x.yap(kol, 2);
    assert.equal((await isMalzemesi(x.c.id, x.e, 30))[2], 10);
  });

  test('4772 önceki adımın bütünü hurda: kalan 0, eksik yazmaz, istek nedeniyle reddedilir', async () => {
    const x = await ayriKur();
    await x.basla(x.e);
    assert.equal((await hurda(x.e, 10)).durum, 200);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = now(), saglam_adet = 0 WHERE uretim_emri_id = $1 AND op_no = 10", [x.e]);
    assert.deepEqual(await isMalzemesi(x.b.id, x.e, 20), [0, 0, 0, false]);
    const c = await isMalzemesiIste(x.b.id, x.e, 20, x.hm, await konumOf(x.a.id));
    assert.equal(c.durum, 400);
    assert.match(c.govde.mesaj ?? '', /işlenecek parça kalmadı.*Malzeme iste/);
  });
});
