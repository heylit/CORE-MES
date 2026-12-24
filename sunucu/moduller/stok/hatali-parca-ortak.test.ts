import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { IstasyonSepetleriCevabi, IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import {
  emirBaslat, emirBitir, emirSayim, hataliKarariVer, isEmriKaynagiYaz, operatorTerminaliyle, uretimEmriAc, planlanacakIsEmirleri, takipAdimlari,
} from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { adimStatusuCozucusuKaydet, istasyonKonumuBul } from './servis.ts';
import { istasyonlarinIsMalzemeleri } from './servis/uretim.ts';

// 4641 (Risk ve Test plan bakışı 20.12): hatalı parça kola ayrılıp rework'le ana emre katılınca parçanın hammaddesi bir kez düşer. Kolun
// kalite ve rework adımları stok zincirinde yer almaz; kopya adım rotadaki yerini (ilk adım) korur. Lotsuz akış; veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = {
  depo: ['stok.giris', 'stok.geri-al', 'stok.transfer', 'stok.istek', 'stok.toplama', 'etiket-merkezi.oku'],
  operator: ['stok.istek'],
};
export interface Cevap<T = unknown> { durum: number; govde: T }
export interface Hata { kod: string; mesaj: string }

// Her test dosyası kendi veritabanıyla koşar: kurulum kancaları çağıran describe'a yazılır.
export function hataliParcaOrtami() {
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
  const siradaki = (): number => { sira += 1; return sira; };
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

  // 4695 D5: sayılan girenin üstüne çıkınca uyarı görünür; sunucu reddetmez, terminal sınırı okuyup sorar.
  const adimlari = async (e: number) => (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e])).map((a) => a.id);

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
  const hurda = async (e: number, adet: number) =>
    terminal(e, { tur: 'hurda', adet, hurdaNedeniId: (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id }, adet > 0);
  const konumOf = (istasyonId: number) => o().vt.tx((db) => istasyonKonumuBul(db, istasyonId, 'istasyonId'));
  const istekler = async (e: number, malzemeId: number) =>
    (await o().vt.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 AND malzeme_id = $2 ORDER BY id', [e, malzemeId])).map((x) => Number(x.m));

  const isMalzemesiSorgusu = async (istasyonId: number): Promise<number> => o().vt.okumaTx(async (db) => {
    let n = 0;
    await istasyonlarinIsMalzemeleri(new Proxy(db, { get: (h, ad, al) => {
      const d = Reflect.get(h, ad, al) as unknown;
      return typeof d !== 'function' ? d : (...a: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, a); };
    } }), [istasyonId]);
    return n;
  });

  return {
    kisiler, o, istek, kart, istasyon, makineEkle, emirAc, malKabul, terminal, siradaki, yonetici, bitir, baslat, karar, hatali, bekleyenlereMakine, istasyonaVer,
    hazirla, sonuc, kolYolu, adimlari, ayrilan, toplamAyrilan, nedenler, statuOf, surum, bol, ayriKur, dalliKur, isMalzemesi, isMalzemesiIste, hurda, konumOf, istekler,
    isMalzemesiSorgusu,
  };
}
export type HataliParcaOrtami = ReturnType<typeof hataliParcaOrtami>;
