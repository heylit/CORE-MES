import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { IstasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { istasyonSepetiCevabi, istasyonSepetleriCevabi, isMalzemeleriCevabi, sahipsizStatuluCevabi, type TeslimCevabi, type TeslimGonderGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirArsiveAl, emirBaslat, emirBitir, emirSayim, operatorTerminaliyle, smartesSayimi, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { lotuBagla, sahipsizBirak } from './karar-eksisi-ortak.test.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { alinabilirDonenler, hareketYaz } from './sorgular.ts';
import { ilerleyinceEksiyiKapat } from './servis/eksi-kapat.ts';
import { konumunAcikEtiketleri } from './servis/etiket-payi.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { hareket } from './servis/ortak.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';
import { uretimGirdiKaynaklari } from './sorgular/uretim/sorgular.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, emirBirlestiYansit, isMalzemesiIste, sepetSatiriniBul, teslimGonder, uretimGirdiUyarisi } from './servis.ts';
import { fasonYariSatirlari } from './servis/fason-payi.ts';
import { TESLIM_EMIR_SECIMI } from './servis/rezerv-emri.ts';

// 4700: emirsiz (satın alma) lotta ilerleyen parçanın emir payı önce emrin kendi ürettiği satırdan verilir. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }

// Paketler ayrı veritabanında koşar; süre sınırı paket başınadır. Paketi sepet-emir-payi-*.test.ts dosyaları koşturur (kendi testi yoktur): tek
// dosyada sırayla koşunca Windows işinin sınırını tek başına dolduruyordu.
export type SepetPaketi = 'sepet' | 'lot' | 'sayim' | 'kol' | 'yolda' | 'ilerlemis' | 'sonradan' | 'bekleyen' | 'sayilan' | 'eksili';
export const sepetTakimi = (paket: SepetPaketi): void => [0, 1].forEach((bolum) => void describe(`stok: istasyon sepetinde emrin kendi parçası, ${paket}, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 180_000 }, () => {
  const test = bolumunTesti(bolum, 2);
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
       VALUES ($1, $2, 'ORN-SP-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-sp-${sira}`, tur, sira, JSON.stringify({ id: `orn-sp-${sira}`, com: { ad: `ORN ${tur}`, birim: 'adet' } }), kisiler.get('yonetici')]))!.no;
  };
  // İstasyon, stok konumu (ANA deposunda) ve makinesi.
  async function istasyon(tipi: IstasyonTipi): Promise<{ id: number; konum: number; makine: number }> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`SPM${sira}`, 'ORN merkez']);
    const id = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`SPS${sira}`, `ORN istasyon ${sira}`, im, tipi]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${sira}`, 'Tezgah', id]) };
  }
  interface Emir { id: number; ist: { id: number; konum: number; makine: number }; parti: number }
  // OP 10 torna, OP 20 freze, OP 90 depo istasyonunda. Hammadde emrin istasyonuna `hammadde` adet satın alma lotuyla girer; OP 10'dan `adet` sağlam çıkar.
  async function emir(adet: number, g: { ist?: Emir['ist']; hammadde?: number; parti?: number; sayilan?: number; baslamaz?: true; sonAdim20?: true; adim30?: true | { fason: number; ikinci?: true } } = {}): Promise<Emir> {
    const ist = g.ist ?? await istasyon('talasli');
    const adim = (s: number, opNo: number, makine: number, bilesenler: IsEmriGirdisi['bilesenler'] = []): IsEmriGirdisi => ({
      sira: s, opNo, ad: `Adım ${opNo}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, bilesenler, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const planlamaci = await kisi('planlama_proje');
    const { uretimEmriId: id } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [urun]),
      isEmirleri: [adim(1, 10, ist.makine, [{ malzemeNo: hm, miktar: '1' }]), adim(2, 20, freze.makine), ...(g.adim30 ? [{ ...adim(3, 30, freze.makine), ...(g.adim30 === true ? {} : { kaynak: { tur: 'fason' as const, id: g.adim30.fason }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 }) }] : []), ...(g.adim30 !== true && g.adim30?.ikinci ? [{ ...adim(4, 40, freze.makine), kaynak: { tur: 'fason' as const, id: g.adim30.fason }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 }] : []),
        ...(g.sonAdim20 ? [] : [adim(g.adim30 ? (g.adim30 !== true && g.adim30.ikinci ? 5 : 4) : 3, 90, depo.makine)])],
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
  // İstasyonda emrin OP 10 statülü çıkanı.
  const cikan = async (e: Emir, istasyonId = e.ist.id): Promise<number[]> => {
    const c = await istek('yonetici', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(istasyonId)}&uretimEmriId=${String(e.id)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return istasyonSepetleriCevabi.parse(c.govde).cikan.filter((x) => x.malzemeId === hm && x.statuId === statu.get(10)).map((x) => Number(x.miktar));
  };
  const sepet = async (istasyonId: number): Promise<[number | null, number][]> => {
    const c = await istek('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(istasyonId)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return istasyonSepetiCevabi.parse(c.govde).satirlar.filter((x) => x.malzemeId === hm && x.statuId === statu.get(10)).map((x) => [x.uretimEmriId, Number(x.miktar)]);
  };
  const rezerv = async (e: Emir): Promise<number> => Number((await o().vt.tek<{ m: string }>(
    'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND statu_id = $2', [e.id, statu.get(10)]))!.m);
  // Emrin istasyondaki satırları: [adet, payın geçtiği öteki konumlar].
  const notlar = async (e: Emir, istasyonId = e.ist.id) =>
    istasyonSepetleriCevabi.parse((await istek('yonetici', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(istasyonId)}&uretimEmriId=${String(e.id)}`)).govde)
      .cikan.filter((x) => x.malzemeId === hm).map((x) => [Number(x.miktar), x.baskaYerde]);
  const rezervYaz = (e: Emir, miktar: number) => o().sahip.sorgu('UPDATE stok_rezerve SET miktar = $3 WHERE uretim_emri_id = $1 AND statu_id = $2', [e.id, statu.get(10), miktar]);
  // Risk K1: her konumda sepetin toplamı serbest miktar kadardır, bir emrin bütün konumlardaki payı rezervini aşmaz.
  const dagilim = async (...yerler: { id: number; konum: number }[]): Promise<[number | null, number][][]> => {
    const sepetler = await Promise.all(yerler.map((y) => sepet(y.id)));
    for (const [i, y] of yerler.entries()) {
      const b = await o().vt.tek<{ m: string }>(
        `SELECT (COALESCE((SELECT sum(miktar) FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2 AND statu_id = $3 AND kalite_durumu = 'serbest'), 0)
               - COALESCE((SELECT sum(miktar) FROM stok_teslim WHERE kaynak_konum_id = $1 AND malzeme_id = $2 AND statu_id = $3 AND durum = 'yolda'), 0))::text AS m`, [y.konum, hm, statu.get(10)]);
      assert.equal(sepetler[i]!.reduce((t, x) => t + x[1], 0), Number(b!.m), 'sepetin toplamı serbest miktar kadar');
    }
    const paylar = new Map<number, number>();
    for (const [e, m] of sepetler.flat()) if (e !== null) paylar.set(e, (paylar.get(e) ?? 0) + m);
    for (const [e, m] of paylar) {
      const rez = await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND statu_id = $3', [e, hm, statu.get(10)]);
      assert.ok(m <= Number(rez!.m), `emrin payı ${String(m)}, rezervi ${rez!.m}`);
    }
    return sepetler.map((x) => x.filter((y) => y[1] > 0));
  };
  const gonder = (e: Emir, miktar: number, g: Partial<TeslimGonderGovdesi> = {}) => istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: hm, miktar: String(miktar), statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: depo.id }, uretimEmriId: e.id,
    kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...g,
  });
  async function teslimEt(e: Emir, miktar: number, g: Partial<TeslimGonderGovdesi> = {}): Promise<void> {
    const t = await gonder(e, miktar, g);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const al = await istek('alan', 'POST', `/stok/teslimler/${String(t.govde.teslim.id)}/teslim-al`, { surum: t.govde.teslim.surum, alinan: String(miktar) });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
  }
  // İptal: başlamış emir arşive alınarak iptal olur; parçası stokta emirsiz kalır.
  const iptalEt = async (e: Emir): Promise<void> => {
    const yonetici = await kisi('yonetici');
    const surum = await ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [e.id]);
    await o().vt.tx((db) => emirArsiveAl(db, yonetici, e.id, surum));
  };
  // İptal işin yerde kalan parçası hiçbir işin olmaz.
  const sahipsizIptal = async (e: Emir): Promise<void> => { await iptalEt(e); await sahipsizBirak(o().vt, e.id, kisiler.get('yonetici')!); };

  before(async () => {
    ortam = await testVeritabaniKur(`stok_sepet_emir_payi_${paket}_${bolum}`);
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici', null);
    for (const rol of ['depo', 'operator', 'planlama_proje']) await giris(rol, rol);
    // Depoya giden teslimi gönderen alamaz; alan ikinci bir yöneticidir.
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Alan', kullaniciAdi: 'alan', parola: PAROLA }));
    await giris('alan', null);
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.SEPETPAY', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('SP-TIP', 'ORN tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-SP-', 0) ON CONFLICT (onek) DO NOTHING");
    urun = await kart('mamul');
    await ortam.sahip.sorgu(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now())`, [urun, kisiler.get('yonetici')]);
    for (const op of [10, 20]) {
      statu.set(op, await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `orn-sp-${op}`]));
    }
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === urun ? statu.get(g.opNo) ?? null : null));
    adimCiktisiCozucusuKaydet(async () => null);
    await malKabulAlaniCiz(ortam.vt);
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.uyari-parca-teslim', 'true', $1)", [kisiler.get('yonetici')]);
    depo = await istasyon('depo');
    freze = await istasyon('talasli');
  });
  after(async () => {
    adimStatusuCozucusuKaydet(async () => null);
    adimCiktisiCozucusuKaydet(async () => null);
    await app?.close();
    await ortam?.kaldir();
  });

  // Emrin parçasının bir kısmı aynı yerde kalite kararı bekler.
  const kararaAl = async (e: Emir, miktar: number): Promise<void> => {
    await o().sahip.sorgu(
      `WITH h AS (INSERT INTO stok_hareketi (tur, malzeme_id, kaynak_konum_id, hedef_konum_id, miktar, kisi_id, uretim_emri_id, parti_id, parti_secimi, kaynak_statu_id, hedef_statu_id, kaynak_kalite_durumu, hedef_kalite_durumu)
         VALUES ('transfer', $1, $2, $2, $7, $3, $4, $5, 'kisi', $6, $6, 'serbest', 'karar_bekliyor') RETURNING id),
       f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('transfer', pg_current_xact_id(), $3) RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [hm, e.ist.konum, kisiler.get('yonetici'), e.id, e.parti, statu.get(10), miktar]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - $4 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [hm, e.ist.konum, statu.get(10), miktar]);
  };


  const emirsizTasi = async (e: Emir, miktar: number): Promise<void> => {
    const g = await gonder(e, miktar, { uretimEmriId: null, emirsiz: true });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const al = await istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(miktar) });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
  };
  const notAdetleri = async (e: Emir) => (await notlar(e)).map(([m, y]) => [m, Array.isArray(y) ? y.map((x) => Number(x.miktar)) : y]);

  // 4716: Teslim al'daki iş malzemeleri ve alma aynı bölmeyi okur. OP 20 (freze) önceki adımın parçasını emrin istasyonundan alır.
  const isMalzemesi = async (e: Emir, istasyonId = freze.id, opNo = 20): Promise<{ istasyonda: number; eksik: boolean; yerler: [number, boolean, number][] }> => {
    const c = await istek('yonetici', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(istasyonId)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const m = isMalzemeleriCevabi.parse(c.govde).isler.find((x) => x.uretimEmriId === e.id && x.opNo === opNo)!.malzemeler.find((x) => x.malzemeId === hm)!;
    return { istasyonda: Number(m.istasyonda), eksik: m.eksik, yerler: m.yerler.map((y) => [y.konumId, y.buEmrin, Number(y.miktar)]) };
  };
  const al = (e: Emir, buEmrin: boolean | null = null) => istek('yonetici', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste', {
    istasyonId: freze.id, uretimEmriId: e.id, opNo: 20, malzemeId: hm, kaynakKonumId: e.ist.konum, buEmrin, kaynakKimligi: randomUUID(),
  });
  const teslimler = async (e: Emir): Promise<number[]> =>
    (await o().vt.sorgu<{ m: string }>('SELECT miktar::text AS m FROM stok_teslim WHERE malzeme_id = $1 AND uretim_emri_id = $2 ORDER BY id', [hm, e.id])).map((x) => Number(x.m));

  // İki iş de stoğu okuyup kilitte bekler; bakiye kilidi ancak ikisi de beklerken bırakılır. Erken bırakılsa işler
  // sıraya girer ve ikisi de haklı olarak geçerdi.
  const kilitteBulustur = async <T>(isler: () => Promise<T>[]): Promise<PromiseSettledResult<T>[]> => {
    let sonuclar: Promise<PromiseSettledResult<T>[]> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      sonuclar = Promise.allSettled(isler());
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    return sonuclar!;
  };

  if (paket === 'sepet') {
  test('kapanmış emrin artığı araya girmez: emir ürettiği 8 parçayı istasyonunda görür, etiketi ve teslimi 8 çıkar', async () => {
    hm = await kart('hammadde');
    const eski = await emir(5);
    await teslimEt(eski, 5);
    await iptalEt(eski);
    const e = await emir(8, { ist: eski.ist });
    assert.deepEqual([await rezerv(eski), await rezerv(e)], [0, 8]);
    assert.deepEqual(await cikan(e), [8]);
    assert.deepEqual(await dagilim(e.ist, depo), [[[e.id, 8]], [[null, 5]]], 'artık depoda emirsiz durur');
    const sahipsiz = sahipsizStatuluCevabi.parse((await istek('yonetici', 'GET', '/stok/sahipsiz-statulu')).govde).satirlar.filter((x) => x.malzemeId === hm);
    assert.deepEqual(sahipsiz.map((x) => [x.miktar, x.ayrilan, x.sahipsiz].map(Number)), [[13, 8, 5]], 'sahipsiz stok sayısı değişmez');
    const etiketSatiri = await o().vt.tx((db) => sepetSatiriniBul(db, { id: e.ist.id, kod: '', ad: '' }, { malzemeId: hm, partiId: e.parti, statuId: statu.get(10)!, uretimEmriId: e.id }));
    assert.equal(etiketSatiri?.satir.miktar, '8.000', 'üretim etiketi aynı satırı okur');
    // Emri yazılmadan gönderilen satırın emri aynı bölmeden bulunur (TESLIM_EMIR_SECIMI).
    const g = await gonder(e, 8, { uretimEmriId: null });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(g.govde.teslim.uretimEmriId, e.id);
    assert.deepEqual(await dagilim(e.ist, depo), [[], [[null, 5]]], 'yoldaki parçanın payı artıktan karşılanmaz');
  });

  test('kendi parçası rezervden azsa kalan öteki satırdan karşılanır', async () => {
    hm = await kart('hammadde');
    const eski = await emir(5);
    await teslimEt(eski, 5);
    await iptalEt(eski);
    const e = await emir(8, { ist: eski.ist });
    await rezervYaz(e, 10);
    assert.deepEqual(await dagilim(e.ist, depo), [[[e.id, 8]], [[e.id, 2], [null, 3]]]);
    assert.deepEqual(await notlar(e), [[8, undefined]], 'ürettiğinin hepsini gören satır not taşımaz');
  });

  test('iki açık emir ayrı lotta: parçası önce giren küçük kimlikli emre gitmez, ikisi de kendi parçasını görür', async () => {
    hm = await kart('hammadde');
    const x = await emir(5, { hammadde: 5, sayilan: 0 });
    const y = await emir(8);
    await say(x, 5);
    assert.deepEqual(await dagilim(x.ist, y.ist), [[[x.id, 5]], [[y.id, 8]]]);
    // Sayım düzeltmesi ve kısmi teslim payla birlikte yürür; taşınan parça emrin kalır.
    await teslimEt(y, 5);
    assert.deepEqual(await dagilim(x.ist, y.ist, depo), [[[x.id, 5]], [[y.id, 3]], [[y.id, 5]]]);
    await say(x, -1);
    assert.deepEqual(await dagilim(x.ist, y.ist, depo), [[[x.id, 4]], [[y.id, 3]], [[y.id, 5]]]);
  });

  test('iki açık emir aynı lotta: yoldaki teslim kendi emrinin payından düşer; payı yola çıkan emir ötekinin parçasını gönderemez', async () => {
    hm = await kart('hammadde');
    const x = await emir(5, { hammadde: 20 });
    const y = await emir(3, { ist: x.ist, parti: x.parti });
    assert.deepEqual(await dagilim(x.ist), [[[x.id, 5], [y.id, 3]]]);
    const t = await gonder(x, 5);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.deepEqual(await dagilim(x.ist), [[[y.id, 3]]]);
    assert.deepEqual([await cikan(x), await cikan(y)], [[], [3]]);
    const fazla = await gonder(x, 3);
    assert.deepEqual([fazla.durum, fazla.govde.mesaj], [400, TESLIM_EMIR_SECIMI], JSON.stringify(fazla.govde));
    // Geri çekilen teslim payı geri verir.
    const cek = await istek('yonetici', 'POST', `/stok/teslimler/${String(t.govde.teslim.id)}/iptal-et`, { surum: t.govde.teslim.surum });
    assert.equal(cek.durum, 200, JSON.stringify(cek.govde));
    assert.deepEqual(await dagilim(x.ist), [[[x.id, 5], [y.id, 3]]]);
    const yt = await gonder(y, 3);
    assert.equal(yt.durum, 200, JSON.stringify(yt.govde));
    assert.deepEqual(await dagilim(x.ist), [[[x.id, 5]]]);
  });

  test('payı yoldakinden az kalan emir eksiye inmez; fark emirsiz kalandan düşer', async () => {
    hm = await kart('hammadde');
    const x = await emir(5, { hammadde: 20 });
    const y = await emir(3, { ist: x.ist, parti: x.parti });
    assert.equal((await gonder(x, 4)).durum, 200);
    await rezervYaz(x, 2);
    assert.deepEqual(await dagilim(x.ist), [[[y.id, 3], [null, 1]]]);
    // Emirsiz kalan kadarı X adına gidebilir, fazlası Y'nindir.
    assert.equal((await gonder(x, 2)).govde.mesaj, TESLIM_EMIR_SECIMI);
    const bir = await gonder(x, 1);
    assert.equal(bir.durum, 200, JSON.stringify(bir.govde));
    assert.deepEqual(await dagilim(x.ist), [[[y.id, 3]]]);
  });

  test('kalite kararı bekleyen parça emrin serbest parçasından sayılmaz; öteki emrin payını azaltmaz', async () => {
    hm = await kart('hammadde');
    const x = await emir(5, { hammadde: 20 });
    const y = await emir(3, { ist: x.ist, parti: x.parti });
    await kararaAl(x, 2);
    assert.equal(await rezerv(x), 5);
    assert.deepEqual(await dagilim(x.ist), [[[x.id, 3], [y.id, 3]]]);
  });

  test('emirsiz taşınan parça sepette eksik görünür; satır payın hangi konumda olduğunu söyler', async () => {
    hm = await kart('hammadde');
    const e = await emir(8);
    const depoKod = (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [depo.konum]))!.kod;
    // Emriyle teslim edilen parça olağan akıştır: orada kendi parçasıdır, not yok.
    await teslimEt(e, 1);
    assert.deepEqual([await notlar(e), await notlar(e, depo.id)], [[[7, undefined]], [[1, undefined]]]);
    const g = await gonder(e, 5, { uretimEmriId: null, emirsiz: true });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(g.govde.teslim.uretimEmriId, null);
    assert.deepEqual(await notlar(e), [[2, undefined]], 'yoldayken başka konumda pay yok');
    const al = await istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '5' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.deepEqual(await dagilim(e.ist, depo), [[[e.id, 2]], [[e.id, 6]]]);
    assert.deepEqual(await notlar(e), [[2, [{ konumKod: depoKod, miktar: '5.000' }]]], 'emriyle giden 1 sayılmaz');
    assert.deepEqual(await notlar(e, depo.id), [[6, undefined]], 'ürettiğinden az gösteren satır yalnız kaynaktaki');
  });
  test('nota yalnız bu emrin aynı statüdeki payı yazılır; başka emrin ve başka statünün payı girmez', async () => {
    hm = await kart('hammadde');
    const x = await emir(8, { hammadde: 20 });
    const y = await emir(4, { ist: x.ist, parti: x.parti });
    await emirsizTasi(x, 5);
    await emirsizTasi(y, 2);
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 6, now())', [hm, depo.konum, x.parti, statu.get(20)]);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 6)', [hm, statu.get(20), x.id]);
    const [istasyondaki, depodaki] = await dagilim(x.ist, depo);
    const payi = (l: [number | null, number][] | undefined, e: Emir) => l?.filter((s) => s[0] === e.id).reduce((t, s) => t + s[1], 0);
    assert.deepEqual([payi(istasyondaki, x), payi(istasyondaki, y), payi(depodaki, x), payi(depodaki, y)], [5, 0, 3, 4]);
    assert.deepEqual(await notAdetleri(x), [[5, [3]]]);
  });

  test('öteki konumdan emriyle çıkan parça orada eksi net bırakır; not yalnız orada duran payı yazar', async () => {
    hm = await kart('hammadde');
    const e = await emir(8);
    await emirsizTasi(e, 5);
    await teslimEt(e, 2, { kaynak: { istasyonId: depo.id }, hedef: { istasyonId: freze.id } });
    assert.deepEqual(await dagilim(e.ist, depo, freze), [[[e.id, 3]], [[e.id, 3]], [[e.id, 2]]]);
    assert.deepEqual(await notAdetleri(e), [[3, [3]]]);
  });

  test('payın aynı istasyondaki öteki lota geçen kısmı nota yazılmaz; o satır sepette zaten görünür', async () => {
    hm = await kart('hammadde');
    const eski = await emir(3);
    await sahipsizIptal(eski);
    const e = await emir(8, { ist: eski.ist });
    await emirsizTasi(e, 5);
    assert.deepEqual(await notAdetleri(e), [[3, undefined], [3, [2]]]);
  });

  test('üste birleşmiş kolun parçası üst emrin kendi parçasıdır', async () => {
    hm = await kart('hammadde');
    const eski = await emir(3);
    await teslimEt(eski, 3);
    await iptalEt(eski);
    const [ust, kol] = [await emir(5, { ist: eski.ist }), await emir(3, { ist: eski.ist })];
    await o().sahip.sorgu(
      "UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL, ust_emir_id = $2, bolunme_sira = 1, birlesme_op_no = 20, birlestigi_emir_id = $2 WHERE id = $1", [kol.id, ust.id]);
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: kol.id, hedefEmirId: ust.id, kisiId: kisiler.get('yonetici')! }));
    assert.deepEqual([await rezerv(kol), await rezerv(ust)], [0, 8], 'rezerv üste geçti');
    assert.deepEqual(await dagilim(ust.ist, depo), [[[ust.id, 5], [ust.id, 3]], [[null, 3]]]);
  });

  }
  if (paket === 'lot') {
  test('aynı lotta iki emir: her iş yalnız kendi parçasını görür ve alır; istasyona gelen parça öteki işte sayılmaz', async () => {
    hm = await kart('hammadde');
    const x = await emir(4, { hammadde: 20 });
    const y = await emir(10, { ist: x.ist, parti: x.parti, sayilan: 6 });
    const bekleyen = await emir(5, { ist: x.ist, parti: x.parti, baslamaz: true });
    assert.deepEqual([(await isMalzemesi(x)).yerler, (await isMalzemesi(y)).yerler, (await isMalzemesi(bekleyen)).yerler], [[[x.ist.konum, true, 4]], [[x.ist.konum, true, 6]], []]);
    const red = await al(bekleyen);
    assert.equal(red.durum, 400, JSON.stringify(red.govde));
    assert.match(red.govde.mesaj ?? '', /yerinde bu emir için serbest malzeme yok\.$/);
    assert.equal((await al(y)).durum, 200);
    assert.deepEqual([await teslimler(bekleyen), await teslimler(y)], [[], [6]], 'eksiği 10 olsa da yalnız kendi 6 parçası');
    assert.deepEqual([await isMalzemesi(x), await isMalzemesi(y)], [{ istasyonda: 0, eksik: true, yerler: [[x.ist.konum, true, 4]] }, { istasyonda: 6, eksik: false, yerler: [] }]);
  });

  test('statüsüz hammadde ayrılana göre bölünmez: başka emre ayrılmış olsa da her iş hepsini emirsiz görür', async () => {
    hm = await kart('hammadde');
    const x = await emir(4, { parti: 0, baslamaz: true });
    const y = await emir(6, { parti: 0, baslamaz: true });
    const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '10', konumId: freze.konum }] });
    assert.equal(mk.durum, 200, JSON.stringify(mk.govde));
    for (const [e, m] of [[x, 4], [y, 6]] as const) {
      await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [hm, e.id]);
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, $3)', [hm, e.id, m]);
    }
    assert.deepEqual([(await isMalzemesi(x, x.ist.id, 10)).yerler, (await isMalzemesi(y, y.ist.id, 10)).yerler], [[[freze.konum, false, 10]], [[freze.konum, false, 10]]]);
  });

  test('"bu emrin" alınınca üste birleşmiş kolun lotundaki parça da gelir', async () => {
    hm = await kart('hammadde');
    const kol = await emir(3);
    const ust = await emir(8, { ist: kol.ist, sayilan: 5 });
    const kolLotu = await ekle("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, 'ORN-KOL-LOT') RETURNING id", [hm, kol.id, kisiler.get('yonetici')]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET parti_id = $1 WHERE parti_id = $2 AND statu_id = $3', [kolLotu, kol.parti, statu.get(10)]);
    await o().sahip.sorgu(
      "UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL, ust_emir_id = $2, bolunme_sira = 1, birlesme_op_no = 20, birlestigi_emir_id = $2 WHERE id = $1", [kol.id, ust.id]);
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: kol.id, hedefEmirId: ust.id, kisiId: kisiler.get('yonetici')! }));
    assert.deepEqual((await isMalzemesi(ust)).yerler, [[ust.ist.konum, true, 8]]);
    const c = await al(ust, true);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await teslimler(ust)).sort(), [3, 5]);
  });

  test('yola çıkan ve kalite kararı bekleyen parça hiçbir işte alınabilir görünmez', async () => {
    hm = await kart('hammadde');
    const x = await emir(5, { hammadde: 20 });
    const y = await emir(3, { ist: x.ist, parti: x.parti });
    await kararaAl(x, 2);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'karar_bekliyor', 2, now())", [hm, x.ist.konum, x.parti, statu.get(10)]);
    assert.deepEqual([(await isMalzemesi(x)).yerler, (await isMalzemesi(y)).yerler], [[[x.ist.konum, true, 3]], [[x.ist.konum, true, 3]]]);
    assert.equal((await gonder(x, 3)).durum, 200);
    assert.deepEqual([(await isMalzemesi(x)).yerler, (await isMalzemesi(y)).yerler], [[], [[x.ist.konum, true, 3]]]);
  });

  test('hiçbir emre ayrılmamış kalan görünür ve alınır; kendi payıyla tek teslim yazılır', async () => {
    hm = await kart('hammadde');
    const eski = await emir(5, { hammadde: 20 });
    await sahipsizIptal(eski);
    const x = await emir(4, { ist: eski.ist, parti: eski.parti });
    const y = await emir(8, { ist: eski.ist, parti: eski.parti, sayilan: 6 });
    assert.deepEqual((await isMalzemesi(y)).yerler, [[y.ist.konum, true, 6], [y.ist.konum, false, 5]]);
    const c = await al(y);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await teslimler(y), [8]);
    assert.deepEqual((await isMalzemesi(x)).yerler, [[x.ist.konum, true, 4], [x.ist.konum, false, 3]]);
  });

  test('istasyondan "bu emrin" denince yalnız pay, "emirsiz" denince yalnız kalan alınır', async () => {
    hm = await kart('hammadde');
    const eski = await emir(5, { hammadde: 20 });
    await sahipsizIptal(eski);
    const y = await emir(12, { ist: eski.ist, parti: eski.parti, sayilan: 6 });
    assert.equal((await al(y, false)).durum, 200);
    assert.deepEqual(await teslimler(y), [5]);
    const z = await emir(3, { hammadde: 20 });
    await sahipsizIptal(z);
    const w = await emir(12, { ist: z.ist, parti: z.parti, sayilan: 2 });
    assert.equal((await al(w, true)).durum, 200);
    assert.deepEqual(await teslimler(w), [2]);
  });

  test('eski lottaki emirsiz kalandan önce emrin yeni lottaki kendi parçası alınır', async () => {
    hm = await kart('hammadde');
    const eski = await emir(5);
    await iptalEt(eski);
    const y = await emir(4, { ist: eski.ist });
    assert.equal((await al(y)).durum, 200);
    const l = await o().vt.sorgu<{ p: number }>('SELECT parti_id::int AS p FROM stok_teslim WHERE malzeme_id = $1', [hm]);
    assert.deepEqual(l.map((x) => x.p), [y.parti]);
  });

  test('emirsiz kalanı aynı anda isteyen iki işten biri alır; üçüncü emrin parçasına dokunulmaz', async () => {
    hm = await kart('hammadde');
    const eski = await emir(5, { hammadde: 20 });
    await sahipsizIptal(eski);
    const x = await emir(5, { ist: eski.ist, parti: eski.parti });
    const [c, d] = [await emir(5, { ist: x.ist, parti: x.parti, baslamaz: true }), await emir(5, { ist: x.ist, parti: x.parti, baslamaz: true })];
    const ikisi = await kilitteBulustur(() => [al(c), al(d)]);
    assert.deepEqual(ikisi.map((r) => (r.status === 'fulfilled' ? r.value.durum : String(r.reason))).sort(), [200, 409]);
    assert.equal([...await teslimler(c), ...await teslimler(d)].reduce((t, m) => t + m, 0), 5);
    assert.deepEqual(await dagilim(x.ist), [[[x.id, 5]]]);
  });

  for (const lotu of ['emrin', 'katılmış kolun'] as const) test(`4768: ayrılanı kendi lotunda (${lotu}) duran emre emirsiz satırda pay yazılmaz; o parçayı öteki emir kullanır`, async () => {
    hm = await kart('hammadde');
    const eski = await emir(5, { hammadde: 20 });
    await sahipsizIptal(eski);
    const x = await emir(5, { ist: eski.ist, parti: eski.parti });
    const lotEmri = lotu === 'emrin' ? x : await emir(5, { ist: x.ist, parti: x.parti, baslamaz: true });
    if (lotEmri !== x) {
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), ust_emir_id = $2, bolunme_sira = 1, birlesme_op_no = 20, birlestigi_emir_id = $2 WHERE id = $1", [lotEmri.id, x.id]);
    }
    // X'in 5 parçası üretim lotuna geçmiş; aynı satırda iptal emrin sahipsiz 5'i kalır.
    const lot = await ekle("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id::int AS id", [hm, lotEmri.id, kisiler.get('yonetici'), `ORN-UL-${String(sira += 1)}`]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 5 WHERE malzeme_id = $1 AND statu_id = $2', [hm, statu.get(10)]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', 5, now())", [hm, x.ist.konum, lot, statu.get(10)]);
    assert.deepEqual((await sepet(x.ist.id)).sort((a, b) => Number(b[0]) - Number(a[0])), [[x.id, 5], [null, 5]]);
    const y = await emir(5, { ist: x.ist, parti: x.parti, baslamaz: true });
    const c = await al(y);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await teslimler(y), [5]);
  });

  for (const neden of ['karar bekliyor', 'başka statüde', 'başka emrin'] as const) test(`4768: ayrılanı karşılamayan lot (${neden}) emrin sahipsiz satırdaki payını azaltmaz`, async () => {
    hm = await kart('hammadde');
    const eski = await emir(5, { hammadde: 20 });
    await iptalEt(eski);
    const x = await emir(5, { ist: eski.ist, parti: eski.parti });
    const lotEmri = neden === 'başka emrin' ? await emir(5, { ist: x.ist, parti: x.parti, baslamaz: true }) : x;
    const lot = await ekle("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id::int AS id", [hm, lotEmri.id, kisiler.get('yonetici'), `ORN-UL-${String(sira += 1)}`]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 5 WHERE malzeme_id = $1 AND statu_id = $2', [hm, statu.get(10)]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, 5, now())",
      [hm, x.ist.konum, lot, statu.get(neden === 'başka statüde' ? 20 : 10), neden === 'karar bekliyor' ? 'karar_bekliyor' : 'serbest']);
    // Karar bekleyen 5 parça kendi ayrılanını da düşürür (4823); emre serbestteki 5 de ayrılmıştır.
    if (neden === 'karar bekliyor') await rezervYaz(x, 10);
    const pay = istasyonSepetiCevabi.parse((await istek('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(x.ist.id)}`)).govde).satirlar
      .filter((r) => r.malzemeId === hm && r.statuId === statu.get(10) && r.partiId === x.parti).map((r) => [r.uretimEmriId, Number(r.miktar)]);
    assert.deepEqual(pay, [[x.id, 5]]);
  });

  test('4768: emrin açık eksisi kendi lotundan düşülür; ayrılanın lotu aşan kısmı emirsiz satırda pay kalır', async () => {
    hm = await kart('hammadde');
    freze = await istasyon('talasli');
    await terminalKipi('gec');
    const eski = await emir(5, { hammadde: 40 });
    await iptalEt(eski);
    const x = await emir(10, { ist: eski.ist, parti: eski.parti });
    await girisSec(x);
    const lot = await ekle("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id::int AS id", [hm, x.id, kisiler.get('yonetici'), `ORN-UL-${String(sira += 1)}`]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 10 WHERE malzeme_id = $1 AND statu_id = $2', [hm, statu.get(10)]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', 10, now())", [hm, x.ist.konum, lot, statu.get(10)]);
    // 10 parça teslim alınmadan 4'ü sayılır: frezede eksi 4, ayrılan 6. Emre sahipsiz 5 de ayrılır.
    await op20Baslat(x);
    await terminalSay(x, { tur: 'saglam', adet: 4 });
    assert.deepEqual([await yerde(freze.konum), await rezerv(x)], [[0, -4], 6]);
    await rezervYaz(x, 11);
    assert.deepEqual((await sepet(x.ist.id)).sort((a, b) => b[1] - a[1]), [[x.id, 10], [x.id, 5]]);
  });
  }

  // 4719: ortak istasyonda (freze) duran başka emrin parçası, sayan emrin düşümünde kullanılmaz. OP 20 OP 10'un parçasını istasyondan düşer.
  const TERMINAL_SATIRI = 'uretim-emirleri.terminal-malzeme-yok';
  const terminalKipi = (deger: 'gec' | 'durdur') => o().sahip.sorgu(
    'INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, $2, $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger', [TERMINAL_SATIRI, JSON.stringify(deger), kisiler.get('yonetici')]);
  const isEmriNo = (e: Emir, opNo: number) => ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e.id, opNo]);
  const op20 = (e: Emir) => isEmriNo(e, 20);
  // Dönen: istasyondaki girdi uyarısı (terminalin gösterdiği).
  const op20Baslat = async (e: Emir): Promise<string | null> => {
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    return o().vt.tx(async (db) => uretimGirdiUyarisi(db, { uretimEmriId: e.id, isEmriId: await op20(e), istasyonId: freze.id }));
  };
  // Kendi freze istasyonu olan iki emir: X'in 4 parçası frezeye alınmış, Y'nin 6 parçası önceki istasyonda. İkisi aynı lotta. OP 20'nin giriş yeri
  // rotada frezedir: parça önceki istasyondan düşmez, teslim alınması gerekir (girisSecilmemis: rotada yer yok, 4338).
  const ortakIstasyon = async (g: { yAlinir?: true; girisSecilmemis?: true; sonAdim20?: true } = {}): Promise<{ x: Emir; y: Emir; eksik: number; uyari: string | null }> => {
    hm = await kart('hammadde');
    freze = await istasyon('talasli');
    const x = await emir(4, { hammadde: 40 });
    const y = await emir(6, { ist: x.ist, parti: x.parti, ...(g.sonAdim20 ? { sonAdim20: true } : {}) });
    assert.equal((await al(x)).durum, 200);
    if (g.yAlinir) assert.equal((await al(y)).durum, 200);
    if (!g.girisSecilmemis) await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)', [await op20(y), freze.konum]);
    const h = await istek<{ eksikler: { malzemeId: number; istasyonda: string }[] }>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: y.id, istasyonId: freze.id });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    return { x, y, eksik: h.govde.eksikler.filter((e) => e.malzemeId === hm && Number(e.istasyonda) === 0).length, uyari: await op20Baslat(y) };
  };
  const terminalSay = async (e: Emir, govde: { tur: 'saglam' | 'hurda'; adet: number }): Promise<string | null> => {
    const operator = await kisi('operator');
    const neden = govde.tur === 'hurda' ? { hurdaNedeniId: await ekle('SELECT min(id)::int AS id FROM hurda_nedeni WHERE aktif') } : {};
    return (await o().vt.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, operator, e.id, sayimGovdesi.parse({ ...govde, ...neden }), { ilkParca: 'gerekmez' })))).uyari;
  };
  // SmartES'in onaylanan sayımı.
  const makineSay = async (e: Emir, adet: number): Promise<void> => {
    const onayKimligi = 900_000 + (sira += 1);
    await o().vt.tx(async (db) => smartesSayimi(db, kisiler.get('operator')!, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { onayKimligi, isEmriId: await op20(e) }));
  };
  // Konumda OP 10 statülü serbest parça: [lotlu, lotsuz (eksi)].
  const yerde = async (konum: number): Promise<[number, number]> => {
    const b = await o().vt.tek<{ l: string; s: string }>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE parti_id IS NOT NULL), 0)::text AS l, COALESCE(sum(miktar) FILTER (WHERE parti_id IS NULL), 0)::text AS s
         FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND kalite_durumu = 'serbest'`, [hm, konum, statu.get(10)]);
    return [Number(b!.l), Number(b!.s)];
  };
  const gecisler = async (e: Emir) => (await o().vt.sorgu<{ kural: string; kip: string; eylem: string }>(
    'SELECT kural, kip, eylem FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 AND is_emri_id = $2 ORDER BY id', [e.id, await op20(e)])).filter((g) => g.kural === 'malzeme-yok').map((g) => `${g.kip} ${g.eylem}`);

  if (paket === 'sayim') {
  test('sayım: Uyarır iken istasyondaki öteki emrin parçasına dokunulmaz, eksik sayan emrin adına eksiye düşer; düzeltme eksiyi kapatır', async () => {
    const { x, y, eksik, uyari } = await ortakIstasyon();
    assert.equal(eksik, 1, 'başlatma hazırlığında parça eksik görünür');
    assert.match(uyari ?? '', /bu istasyona teslim edilmedi/, 'öteki emrin parçası uyarıyı susturmaz');
    await terminalKipi('gec');
    assert.match(await terminalSay(y, { tur: 'saglam', adet: 3 }) ?? '', /Önceki adımın parçası \(.*\) istasyonda 3 eksik; eksiye düştü, stok düzeltecek\./);
    assert.deepEqual([await yerde(freze.konum), await yerde(y.ist.konum)], [[4, -3], [6, 0]]);
    assert.deepEqual([await rezerv(x), await rezerv(y), await gecisler(y)], [4, 3, ['gec sayim']]);
    await terminalSay(y, { tur: 'saglam', adet: -2 });
    assert.deepEqual([await yerde(freze.konum), await rezerv(x), await rezerv(y)], [[4, -1], 4, 5]);
    // Y'nin kalanı sonradan teslim alınır: kalan sayım onu düşer, X'in 4 parçası durur. Eksi, teslimden önce sayıldığı için önceki istasyonda
    // kalan parçadan kapanır (4748).
    assert.equal((await al(y)).durum, 200);
    assert.doesNotMatch(await terminalSay(y, { tur: 'saglam', adet: 5 }) ?? '', /eksik/);
    assert.deepEqual([await yerde(freze.konum), await yerde(y.ist.konum), await rezerv(x), await rezerv(y)], [[4, 0], [0, 0], 4, 0]);
    assert.deepEqual([(await sepet(freze.id)).filter(([e]) => e === x.id), await gecisler(y)], [[[x.id, 4]], ['gec sayim']]);
  });

  test('sayım: giriş yeri seçilmemiş adım emrin önceki istasyondaki kendi parçasını düşer, istasyondaki öteki emrin parçasını değil', async () => {
    const { x, y } = await ortakIstasyon({ girisSecilmemis: true });
    await terminalKipi('durdur');
    await terminalSay(y, { tur: 'saglam', adet: 3 });
    await terminalSay(y, { tur: 'hurda', adet: 1 });
    assert.deepEqual([await yerde(freze.konum), await yerde(y.ist.konum)], [[4, 0], [2, 0]]);
    assert.deepEqual([await rezerv(x), await rezerv(y), await gecisler(y)], [4, 2, []]);
    await terminalKipi('gec');
  });

  test('4753: istasyonda sahipsiz parça dururken emrin önceki istasyondaki kendi parçası önce düşer; o bitince sahipsiz parça kullanılır', async () => {
    const { x, y } = await ortakIstasyon({ girisSecilmemis: true });
    await terminalKipi('durdur');
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 2 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [hm, freze.konum, statu.get(10)]);
    await terminalSay(y, { tur: 'saglam', adet: 2 });
    assert.deepEqual([await yerde(freze.konum), await yerde(y.ist.konum)], [[6, 0], [4, 0]]);
    await terminalSay(y, { tur: 'hurda', adet: 1 });
    assert.deepEqual([await yerde(freze.konum), await yerde(y.ist.konum)], [[6, 0], [3, 0]], 'hurda da kendi parçasından düşer');
    // Emrin parçasından 2'si önceki istasyondan başka yere kaldırılmış.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 2 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [hm, y.ist.konum, statu.get(10)]);
    await terminalSay(y, { tur: 'saglam', adet: 3 });
    assert.deepEqual([await yerde(freze.konum), await yerde(y.ist.konum), await rezerv(x)], [[4, 0], [0, 0], 4]);
    await terminalKipi('gec');
  });

  test('sayım: rotada seçilen giriş yerinde duran öteki emrin parçası da düşülmez; makineden gelen sayım yine geçer', async () => {
    hm = await kart('hammadde');
    freze = await istasyon('talasli');
    const giris = await istasyon('talasli');
    const x = await emir(4, { hammadde: 40 });
    const y = await emir(6, { ist: x.ist, parti: x.parti });
    await teslimEt(x, 4, { hedef: { istasyonId: giris.id } });
    await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)', [await op20(y), giris.konum]);
    assert.match(await op20Baslat(y) ?? '', /bu istasyona teslim edilmedi/);
    await terminalKipi('durdur');
    await assert.rejects(terminalSay(y, { tur: 'saglam', adet: 3 }), /3 eksik/);
    await makineSay(y, 3);
    assert.deepEqual([await yerde(giris.konum), await yerde(freze.konum), await rezerv(x), await rezerv(y)], [[4, 0], [0, -3], 4, 3]);
    await terminalKipi('gec');
  });

  test('sayım: Durdur iken öteki emrin parçasıyla geçmez; stok ve ayrılan değişmez', async () => {
    const { x, y } = await ortakIstasyon();
    await terminalKipi('durdur');
    await assert.rejects(terminalSay(y, { tur: 'saglam', adet: 3 }), /3 eksik/);
    await assert.rejects(terminalSay(y, { tur: 'hurda', adet: 1 }), /1 eksik/);
    assert.deepEqual([await yerde(freze.konum), await rezerv(x), await rezerv(y), await gecisler(y)], [[4, 0], 4, 6, []]);
    await terminalKipi('gec');
  });

  test('sayım: iki emrin parçası istasyonda yan yana iken her sayım ve hurda kendi payından düşer', async () => {
    const { x, y, eksik, uyari } = await ortakIstasyon({ yAlinir: true });
    assert.equal(eksik, 0);
    assert.equal(uyari, null);
    assert.doesNotMatch(await terminalSay(y, { tur: 'saglam', adet: 5 }) ?? '', /eksik/);
    await terminalSay(y, { tur: 'hurda', adet: 1 });
    assert.deepEqual([await yerde(freze.konum), await rezerv(x), await rezerv(y), await gecisler(y)], [[4, 0], 4, 0, []]);
  });

  test('hurda payı öteki emrin parçasından düşmez', async () => {
    const { x, y } = await ortakIstasyon();
    assert.match(await terminalSay(y, { tur: 'hurda', adet: 2 }) ?? '', /istasyonda 2 eksik; eksiye düştü/);
    assert.deepEqual([await yerde(freze.konum), await rezerv(x), await rezerv(y), await gecisler(y)], [[4, -2], 4, 4, ['gec hurda']]);
  });

  test('ürünü çıkaran son adım: girdi sarfı öteki emrin parçasından düşmez, eksik sayan emrin adına eksiye düşer', async () => {
    const { x, y } = await ortakIstasyon({ sonAdim20: true });
    assert.match(await terminalSay(y, { tur: 'saglam', adet: 3 }) ?? '', /istasyonda 3 eksik; eksiye düştü/);
    assert.deepEqual([await yerde(freze.konum), await rezerv(x), await rezerv(y), await gecisler(y)], [[4, -3], 4, 3, ['gec sayim']]);
  });

  test('sayım: hiçbir emre ayrılmamış parça kullanılır; kendi payı önce, eksik yalnız ikisi de bitince', async () => {
    const { x, y } = await ortakIstasyon({ yAlinir: true });
    await rezervYaz(y, 2);
    await terminalSay(y, { tur: 'saglam', adet: 6 });
    assert.deepEqual([await yerde(freze.konum), await rezerv(x), await gecisler(y)], [[4, 0], 4, []]);
  });

  test('sayım: eski lottaki ayrılmamış parçadan önce emrin yeni lottaki kendi parçası düşer', async () => {
    hm = await kart('hammadde');
    freze = await istasyon('talasli');
    const eski = await emir(5);
    assert.equal((await al(eski)).durum, 200);
    await iptalEt(eski);
    const x = await emir(4, { ist: eski.ist });
    await teslimEt(x, 4, { hedef: { istasyonId: freze.id } });
    const lotlar = async () => (await o().vt.sorgu<{ p: number; m: string }>(
      'SELECT parti_id::int AS p, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND miktar <> 0 ORDER BY parti_id', [hm, freze.konum, statu.get(10)])).map((r) => [r.p, Number(r.m)]);
    assert.deepEqual(await lotlar(), [[eski.parti, 5], [x.parti, 4]]);
    await op20Baslat(x);
    await terminalSay(x, { tur: 'saglam', adet: 3 });
    assert.deepEqual(await lotlar(), [[eski.parti, 5], [x.parti, 1]]);
    await terminalSay(x, { tur: 'hurda', adet: 1 });
    assert.deepEqual(await lotlar(), [[eski.parti, 5]]);
  });

  test('makineden gelen sayım: öteki emrin parçasıyla karşılanacak eksik bu emrin adına eksiye düşer; parça hiçbir yerde yoksa ret sürer', async () => {
    const { x, y } = await ortakIstasyon();
    await terminalKipi('durdur');
    await makineSay(y, 3);
    assert.deepEqual([await yerde(freze.konum), await rezerv(x), await rezerv(y), await gecisler(y)], [[4, -3], 4, 3, ['gec sayim']]);
    // Y'nin kullanabileceği 3 kaldı: X'in 4 parçası yetse de fazlası geçmez.
    await assert.rejects(makineSay(y, 4), /4 eksik/);
    // X'in payı kadar eksik kalmadıysa: Y'nin kullanabileceği 3, X'in istasyondaki parçası 1.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 1 WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NOT NULL AND statu_id = $3', [hm, freze.konum, statu.get(10)]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 3 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [hm, y.ist.konum, statu.get(10)]);
    await assert.rejects(makineSay(y, 2), /2 eksik/);
    assert.deepEqual([await yerde(freze.konum), await gecisler(y)], [[1, -3], ['gec sayim']]);
    await terminalKipi('gec');
  });

  for (const [ad, govde, sonAdim20] of [['çevirme', { tur: 'saglam', adet: 5 }, undefined], ['sarf', { tur: 'saglam', adet: 5 }, true], ['hurda', { tur: 'hurda', adet: 5 }, undefined]] as const) for (const kendi of [false, true]) test(`sayım (${ad}): ayrılmamış kalanı aynı anda sayan iki emirden ${kendi ? 'ikisi de önceki istasyondaki kendi parçasını düşer, kalana ve' : 'biri düşer;'} üçüncü emrin parçasına dokunulmaz`, async () => {
    const g = sonAdim20 ? { sonAdim20 } : {};
    hm = await kart('hammadde');
    freze = await istasyon('talasli');
    const x = await emir(5, { hammadde: 60 });
    assert.equal((await al(x)).durum, 200);
    const eski = await emir(5, { ist: x.ist, parti: x.parti });
    assert.equal((await al(eski)).durum, 200);
    await sahipsizIptal(eski);
    const ortak = freze;
    const c = await emir(5, { ist: x.ist, parti: x.parti, ...g });
    await op20Baslat(c);
    // D'nin frezesi başka makinedir; ikisi aynı istasyondadır.
    sira += 1;
    freze = { ...ortak, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${sira}`, 'Tezgah', ortak.id]) };
    const d = await emir(5, { ist: x.ist, parti: x.parti, ...g });
    await op20Baslat(d);
    // Kendi parçası olan onu kullanır (4753); ayrılmamış kalana ikisi de ancak parçaları rotada olmayan bir istasyondayken muhtaç olur.
    if (!kendi) {
      const baska = await istasyon('talasli');
      for (const e of [c, d]) await teslimEt(e, 5, { hedef: { istasyonId: baska.id } });
    }
    await terminalKipi('durdur');
    const sonuc = await kilitteBulustur(() => [terminalSay(c, govde), terminalSay(d, govde)]);
    assert.deepEqual(sonuc.map((r) => r.status).sort(), ['fulfilled', kendi ? 'fulfilled' : 'rejected'], JSON.stringify(sonuc.map((r) => (r.status === 'rejected' ? String(r.reason) : ''))));
    assert.deepEqual([await yerde(ortak.konum), await yerde(x.ist.konum), await rezerv(x)], [[kendi ? 10 : 5, 0], [0, 0], 5]);
    await terminalKipi('gec');
  });
  }

  const yolla = async (e: Emir, miktar: number, hedef = freze.id) => {
    const t = await gonder(e, miktar, { hedef: { istasyonId: hedef } });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    return t.govde.teslim;
  };
  const teslimAlindi = async (t: { id: number; surum: number }, miktar: number): Promise<void> => {
    const c = await istek('alan', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: String(miktar) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  // Konumda OP 20 statülü parça: [lotlu, lotsuz].
  const urunu = async (konum: number): Promise<[number, number]> => {
    const b = await o().vt.tek<{ l: string; s: string }>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE parti_id IS NOT NULL), 0)::text AS l, COALESCE(sum(miktar) FILTER (WHERE parti_id IS NULL), 0)::text AS s
         FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3`, [hm, konum, statu.get(20)]);
    return [Number(b!.l), Number(b!.s)];
  };
  // Malzemenin toplamı, ayrılanların toplamı, defter farkı ve Logo'ya giden fişler: kapanma hiçbirini değiştirmez.
  const denge = async () => {
    const s = await o().vt.tek<{ toplam: string; ayrilan: string; fark: number; fis: string }>(
      `SELECT (SELECT sum(miktar) FROM stok_bakiye WHERE malzeme_id = $1)::text AS toplam,
              (SELECT string_agg(uretim_emri_id || ':' || COALESCE(statu_id, 0) || ':' || miktar, ',' ORDER BY uretim_emri_id, statu_id) FROM stok_rezerve WHERE malzeme_id = $1 AND miktar > 0) AS ayrilan,
              (SELECT count(*)::int FROM (${DEFTER_FARKI_SECIMI}) f WHERE f.malzeme_id = $1) AS fark,
              (SELECT string_agg(x.tur || ':' || x.net, ',' ORDER BY x.tur) FROM (SELECT f.tur, sum(CASE WHEN h.tur = 'geri_alma' THEN -h.miktar ELSE h.miktar END) AS net
                 FROM stok_malzeme_fisi_hareketi b JOIN stok_malzeme_fisi f ON f.id = b.fis_id JOIN stok_hareketi h ON h.id = b.hareket_id WHERE h.malzeme_id = $1 GROUP BY f.id, f.tur) x) AS fis`, [hm]);
    assert.equal(s!.fark, 0, 'bakiye hareketlerin toplamına eşit');
    return { toplam: s!.toplam, ayrilan: s!.ayrilan, fis: s!.fis };
  };
  // 4756: "Kol ayır" ile OP 20'den bölünen emir. Parça ana emirden teslim alınır, kol onu kullanır.
  const kolAyir = async (e: Emir, adet: number): Promise<Emir> => {
    const surum = await o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [e.id]);
    const c = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 2, adet, surum: surum!.s, birlesmeOpNo: 90 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = { ...e, id: c.govde.altEmirId };
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE id = $1', [await op20(kol), freze.makine, freze.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [kol.id, freze.id]);
    return kol;
  };
  const uret = async (e: Emir, adet: number): Promise<void> => {
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    await say(e, adet);
    await o().vt.tx((db) => emirBitir(db, operator, e.id, undefined));
  };
  const yeniIstasyon = async (): Promise<void> => { hm = await kart('hammadde'); freze = await istasyon('talasli'); await terminalKipi('gec'); };
  // 4757, 4758: OP 20'si fasona giden kısım. Firmadaki parça emriyle, dönen parça karantinada OP 20 statüsüyle durur.
  const fasonFirma = async (): Promise<number> => {
    const id = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason ${String(sira += 1)}`, kisiler.get('yonetici')]);
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, 'FSN-' || $1::int, 'fason', $1::int FROM stok_depo WHERE kod = 'ANA'", [id]);
    return id;
  };
  const kismiFason = async (e: Emir, adet: number, firmaId: number): Promise<Emir> => {
    const surum = await ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [e.id]);
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(await op20(e))}/kismi-fason`, { adet, firmaId, surum });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { ...e, id: await ekle('SELECT max(id)::int AS id FROM uretim_emri WHERE ust_emir_id = $1', [e.id]) };
  };
  const fasonaGonder = async (e: Emir, adet: number, opNo = 20): Promise<number | null> => {
    const g = await istek<{ tasinamayan: number | null }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(await isEmriNo(e, opNo))}/fason-gidis`, { adet });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    return g.govde.tasinamayan;
  };
  const fasondanDondu = async (e: Emir, firmaId: number, adet: number, opNo = 20) => {
    const sh = o().sahip;
    const n = (sira += 1);
    const hizmet = await ekle(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
      VALUES ($1, 'hizmet', 'ORN-SP-', $2, 'aktif', $3, $4, $4, 'alinan') RETURNING no AS id`, [`orn-sph-${n}`, n, JSON.stringify({ id: `orn-sph-${n}`, com: { ad: 'Deneme kaplama' } }), kisiler.get('yonetici')]);
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [t, 90000 + n, kisiler.get('yonetici')]);
    await sh.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, hizmet]);
    await sh.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme kalem', $3)", [t, kl, katalog]);
    await sh.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
    await sh.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sh.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    const siparisSatirId = await ekle("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet') RETURNING id", [t, tk, kl]);
    if (await sh.tek("SELECT id FROM stok_konum WHERE tur = 'karantina' AND aktif LIMIT 1") === null) await sh.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-SP', 'karantina' FROM stok_depo WHERE kod = 'ANA'");
    return istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: hm, miktar: String(adet), siparisSatirId, fasonIsi: { isEmriId: await isEmriNo(e, opNo) } }] });
  };
  // Firmanın Yolda ve fason konumlarında duran: parti başına [parti, adet].
  const firmada = async (firmaId: number): Promise<[number | null, number][]> => (await o().vt.sorgu<{ p: number | null; m: string }>(
    `SELECT b.parti_id AS p, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE k.firma_id = $1 AND b.malzeme_id = $2 AND b.miktar <> 0 GROUP BY b.parti_id ORDER BY b.parti_id`, [firmaId, hm])).map((x) => [x.p, Number(x.m)]);
  // 5042: üst işin parçası kendi üretim lotuna geçer; aynı satırda iptal işin sahipsiz parçası kalır.
  const ustLotunda = async (adet: number, kollar: readonly number[], lotta = adet, sahipsiz = 5): Promise<{ ana: Emir; kollar: Emir[]; lot: number }> => {
    await yeniIstasyon();
    const eski = await emir(sahipsiz, { hammadde: 40 });
    await sahipsizIptal(eski);
    const ana = await emir(adet, { ist: eski.ist, parti: eski.parti });
    const l: Emir[] = [];
    for (const k of kollar) l.push(await kolAyir(ana, k));
    const lot = await ekle("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id::int AS id", [hm, ana.id, kisiler.get('yonetici'), `ORN-UL-${String(sira += 1)}`]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - $3 WHERE malzeme_id = $1 AND statu_id = $2', [hm, statu.get(10), lotta]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', $5, now())", [hm, ana.ist.konum, lot, statu.get(10), lotta]);
    return { ana, kollar: l, lot };
  };
  if (paket === 'kol') {
  // Sahipsiz satırın dağılımı ([emir, adet]); üstün lotundaki satır ayrı.
  const sahipsizSatir = async (e: Emir, lot: number): Promise<[number | null, number][]> =>
    istasyonSepetiCevabi.parse((await istek('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(e.ist.id)}`)).govde).satirlar
      .filter((r) => r.malzemeId === hm && r.statuId === statu.get(10) && r.partiId !== lot).map((r): [number | null, number] => [r.uretimEmriId, Number(r.miktar)]).sort((a, b) => Number(b[0]) - Number(a[0]));
  test('5042: kolun ayrılanı üstün lotundaki parçadan karşılanır; sahipsiz parçayı öteki emir kullanır, kol kendi parçasını üstün lotundan alır', async () => {
    const { ana, kollar: [kol], lot } = await ustLotunda(5, [3]);
    assert.deepEqual([await rezerv(ana), await rezerv(kol!)], [2, 3]);
    assert.deepEqual(await sahipsizSatir(ana, lot), [[null, 5]]);
    const kolun = await al(kol!);
    assert.equal(kolun.durum, 200, JSON.stringify(kolun.govde));
    assert.deepEqual([await teslimler(kol!), await sahipsizSatir(ana, lot)], [[3], [[null, 5]]]);
    const y = await emir(5, { ist: ana.ist, parti: ana.parti, baslamaz: true });
    const c = await al(y);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await teslimler(y), [5]);
  });
  test('5042: üstün lotu yetmezse kolun yalnız karşılanmayan ayrılanı sahipsiz satırda paydır; iki kolda önce açılan alır', async () => {
    const bir = await ustLotunda(5, [3], 3);
    assert.deepEqual(await sahipsizSatir(bir.ana, bir.lot), [[bir.kollar[0]!.id, 2], [null, 5]]);
    const iki = await ustLotunda(8, [3, 2], 7);
    assert.deepEqual(await sahipsizSatir(iki.ana, iki.lot), [[iki.kollar[1]!.id, 1], [null, 5]]);
  });
  // Ana 8; kol 3, kolun kolu 2.
  const torunlu = async (lotta: number) => {
    const { ana, kollar: [kol], lot } = await ustLotunda(8, [5], lotta);
    const torun = await emir(2, { ist: ana.ist, parti: ana.parti, baslamaz: true });
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1, birlesme_op_no = 90 WHERE id = $1', [torun.id, kol!.id]);
    await rezervYaz(kol!, 3);
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 2)', [hm, statu.get(10), torun.id]);
    assert.deepEqual([await rezerv(ana), await rezerv(kol!), await rezerv(torun)], [3, 3, 2]);
    return { torun, satir: await sahipsizSatir(ana, lot) };
  };
  test('5042: kolun kolu da en üstteki lottan karşılanır; parça yetmezse önce kol alır', async () => {
    assert.deepEqual((await torunlu(8)).satir, [[null, 5]]);
    const eksik = await torunlu(6);
    assert.deepEqual(eksik.satir, [[eksik.torun.id, 2], [null, 5]]);
  });
  test('5042: üstün kendi eksisi düşülür, kol yalnız artanı kullanır', async () => {
    const { ana, kollar: [kol], lot } = await ustLotunda(5, [3], 4);
    await girisSec(ana);
    await op20Baslat(ana);
    await terminalSay(ana, { tur: 'saglam', adet: 2 });
    assert.deepEqual([await rezerv(ana), await rezerv(kol!)], [0, 3]);
    assert.deepEqual(await sahipsizSatir(ana, lot), [[kol!.id, 1], [null, 5]]);
  });
  for (const neden of ['red', 'karar_bekliyor'] as const) test(`5042: üstün lotundaki kullanılamayan parça (${neden}) kolun ayrılanını karşılamaz`, async () => {
    const { ana, kollar: [kol], lot } = await ustLotunda(5, [3]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET kalite_durumu = $2 WHERE parti_id = $1', [lot, neden]);
    await rezervYaz(ana, 7);
    const l = await sahipsizSatir(ana, lot);
    assert.deepEqual([l.find((x) => x[0] === kol!.id)?.[1], l.reduce((t, x) => t + x[1], 0)], [3, 5]);
  });
  test('5042: teslim almadan sayan kolun eksisi üstün lotundan karşılanır; sahipsiz parça eksilmiş görünmez', async () => {
    const { ana, kollar: [kol], lot } = await ustLotunda(5, [3]);
    await girisSec(kol!);
    await op20Baslat(kol!);
    await terminalSay(kol!, { tur: 'saglam', adet: 3 });
    assert.deepEqual([await yerde(freze.konum), await rezerv(kol!)], [[0, -3], 0]);
    assert.deepEqual(await sahipsizSatir(ana, lot), [[null, 5]]);
    // Sahipsiz parça da öteki emre ayrılınca kol, üstün lotundaki kendi parçasıyla eksisini kapatır; fazlasını alamaz.
    const y = await emir(5, { ist: ana.ist, parti: ana.parti });
    await rezervYaz(y, 10);
    const cek = (adet: number) => gonder(kol!, adet, { partiId: lot, hedef: { istasyonId: freze.id } });
    assert.equal((await cek(4)).durum, 400);
    const c = await cek(3);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await sahipsizSatir(ana, lot), [[y.id, 10]]);
    await teslimAlindi(c.govde.teslim, 3);
    assert.deepEqual([await yerde(freze.konum), await sahipsizSatir(ana, lot), await rezerv(ana)], [[0, 0], [[y.id, 10]], 2]);
  });
  test('5059, 5042: kol üstün lotundan yalnız oradan karşılanan payını taşır; payı başka satırdaysa ya da yola çıktıysa üstün parçasını alamaz', async () => {
    const gonderir = (kol: Emir, lot: number) => (adet: number) => gonder(kol, adet, { partiId: lot, hedef: { istasyonId: freze.id } });
    const baskaIse = async (ana: Emir) => rezervYaz(await emir(5, { ist: ana.ist, parti: ana.parti }), 10);
    // Üstün lotunda 3 parça: 2'si üstün ayrılanı, 1'i kolun; kolun kalan 2'si sahipsiz satırdadır.
    const { ana, kollar: [kol], lot } = await ustLotunda(5, [3], 3);
    await girisSec(kol!);
    await op20Baslat(kol!);
    await terminalSay(kol!, { tur: 'saglam', adet: 3 });
    await baskaIse(ana);
    const cek = gonderir(kol!, lot);
    assert.equal((await cek(2)).durum, 400);
    const c = await cek(1);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    // Kolun üç parçası da üstün lotunda ve yoldayken üstün iki parçası kalır.
    const iki = await ustLotunda(5, [3]);
    await girisSec(iki.kollar[0]!);
    await op20Baslat(iki.kollar[0]!);
    await terminalSay(iki.kollar[0]!, { tur: 'saglam', adet: 3 });
    await baskaIse(iki.ana);
    const cek2 = gonderir(iki.kollar[0]!, iki.lot);
    for (const [adet, durum] of [[2, 200], [2, 400], [1, 200], [1, 400]] as const) assert.equal((await cek2(adet)).durum, durum, `${String(adet)} ${String(durum)}`);
  });
  test('5042: üstün lotundaki şartlı parça kolu karşılar; üst iş kapansa da karşılar', async () => {
    const { ana, kollar: [kol], lot } = await ustLotunda(5, [3]);
    const kolunPayi = async () => (await sahipsizSatir(ana, lot)).filter((x) => x[0] === kol!.id);
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'sartli' WHERE parti_id = $1", [lot]);
    assert.deepEqual(await kolunPayi(), []);
    await o().sahip.sorgu("UPDATE stok_bakiye SET kalite_durumu = 'serbest' WHERE parti_id = $1", [lot]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL WHERE id = $1", [ana.id]);
    assert.deepEqual(await kolunPayi(), []);
  });
  // X'in 4 şartlı parçası depodadır; gidiş onu oradan alır.
  const sartliDepoda = async (g: { ilk?: Emir } = {}): Promise<Emir> => {
    const x = await emir(4, g.ilk === undefined ? { hammadde: 40 } : { ist: { ...g.ilk.ist, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${String(sira += 1)}`, 'Tezgah', g.ilk.ist.id]) }, parti: g.ilk.parti });
    await sartliya(x, x.ist.konum, 'serbest', 'sartli', 4, x.id);
    await teslimEt(x, 4, { kaliteDurumu: 'sartli' });
    return x;
  };
  const sartliya = (e: Emir, konumId: number, kaynak: 'serbest' | 'sartli', hedef: 'sartli' | 'red', miktar: number, uretimEmriId: number | null) => o().vt.tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
    malzemeId: hm, konumId, partiId: e.parti, statuId: statu.get(10)!, kaynak, hedef, miktar: BigInt(miktar * 1000), uretimEmriId, aciklama: 'ORN' }));
  test('4835: lotu bir emrin olan şartlı parça depodan fasona gider', async () => {
    await yeniIstasyon();
    const x = await sartliDepoda();
    await lotuBagla(o().sahip, x.parti, (await emir(1)).id);
    assert.equal(await fasonaGonder(await kismiFason(x, 2, await fasonFirma()), 2), 0);
  });
  test('4835: şartlı parçası depodan emirsiz çıkan emir, öteki emrin parçasını fasona gönderemez', async () => {
    await yeniIstasyon();
    const x = await sartliDepoda();
    await sartliDepoda({ ilk: x });
    await sartliya(x, depo.konum, 'sartli', 'red', 3, null);
    assert.equal(await fasonaGonder(await kismiFason(x, 2, await fasonFirma()), 2), 1);
  });
  for (const once of [true, false]) {
    test(`4756: kol ${once ? 'üretimden önce' : 'teslim alındıktan sonra'} ayrılır; ana emrin teslim alınan parçasını görür ve düşer, hayalet stok kalmaz`, async () => {
      await yeniIstasyon();
      const ana = await emir(10, { hammadde: 10, baslamaz: true });
      let kol = once ? await kolAyir(ana, 4) : null;
      await uret(ana, 10);
      await teslimAlindi(await yolla(ana, 10), 10);
      kol ??= await kolAyir(ana, 4);
      const m = await isMalzemesi(kol);
      assert.deepEqual([m.istasyonda, m.eksik], [4, false]);
      assert.equal(await op20Baslat(kol), null);
      assert.equal(await terminalSay(kol, { tur: 'saglam', adet: 4 }), null);
      assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[6, 0], [4, 0]]);
      assert.deepEqual([await rezerv(ana), await rezerv(kol)], [6, 0]);
      await denge();
    });
  }
  test('4756: üstten kola yalnız kolun adedi geçer; kolun fazla saydığı üstün payını düşmez', async () => {
    await yeniIstasyon();
    const ana = await emir(10, { hammadde: 10, baslamaz: true });
    const kol = await kolAyir(ana, 4);
    await uret(ana, 10);
    await teslimAlindi(await yolla(ana, 10), 10);
    await op20Baslat(kol);
    assert.equal(await terminalSay(kol, { tur: 'hurda', adet: 1 }), null);
    assert.deepEqual([await yerde(freze.konum), await rezerv(ana) + await rezerv(kol)], [[9, 0], 9]);
    await o().vt.tx(async (db) => emirSayim(db, await kisi('operator'), kol.id, sayimGovdesi.parse({ tur: 'saglam', adet: 3 }), { ilkParca: 'gerekmez' }));
    assert.deepEqual([await yerde(freze.konum), await rezerv(ana), await rezerv(kol)], [[6, 0], 6, 0]);
    await terminalSay(kol, { tur: 'saglam', adet: 2 }).catch(() => null);
    assert.deepEqual([(await yerde(freze.konum))[0], await rezerv(ana)], [6, 6]);
  });
  test('4756: kol önceki istasyonda duran parçayı üstten yalnız kendi adedi kadar teslim alır; öteki emrinkine dokunulmaz', async () => {
    await yeniIstasyon();
    const x = await emir(4, { hammadde: 40 });
    const ana = await emir(10, { ist: x.ist, parti: x.parti, baslamaz: true });
    const kol = await kolAyir(ana, 4);
    await uret(ana, 10);
    const c = await al(kol);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await teslimler(kol), await yerde(freze.konum), await yerde(x.ist.konum)], [[4], [4, 0], [10, 0]]);
    assert.deepEqual([await rezerv(ana), await rezerv(kol), await rezerv(x)], [6, 4, 4]);
    await op20Baslat(kol);
    assert.equal(await terminalSay(kol, { tur: 'saglam', adet: 4 }), null);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum), await rezerv(ana)], [[0, 0], [4, 0], 6]);
  });
  test('4756: aynı üstün iki kolu aynı anda sayar; her biri kendi adedini alır, üstün payı ve toplam bozulmaz', async () => {
    await yeniIstasyon();
    const ana = await emir(10, { hammadde: 10, baslamaz: true });
    const [k1, k2] = [await kolAyir(ana, 4), await kolAyir(ana, 3)];
    await uret(ana, 10);
    await teslimAlindi(await yolla(ana, 10), 10);
    await op20Baslat(k1);
    sira += 1;
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE id = $1', [await op20(k2), await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${sira}`, 'Tezgah', freze.id])]);
    await op20Baslat(k2);
    const r = await kilitteBulustur(() => [terminalSay(k1, { tur: 'saglam', adet: 4 }), terminalSay(k2, { tur: 'saglam', adet: 3 })]);
    assert.deepEqual(r.map((x) => (x.status === 'fulfilled' ? x.value : String(x.reason))), [null, null]);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum), await rezerv(ana)], [[3, 0], [7, 0], 3]);
    await denge();
  });
  test('4756: kolun sayımı ile üstüne katılması aynı anda koşar; kilitlenme olmaz', async () => {
    await yeniIstasyon();
    const ana = await emir(10, { hammadde: 10, baslamaz: true });
    const kol = await kolAyir(ana, 4);
    await uret(ana, 10);
    await teslimAlindi(await yolla(ana, 10), 10);
    await op20Baslat(kol);
    await terminalSay(kol, { tur: 'saglam', adet: 3 });
    const operator = await kisi('operator');
    let isler: Promise<PromiseSettledResult<unknown>[]>;
    // Kolun satırı tutulurken önce sayım, sonra bitiş beklemeye girer: sayım kolu üstten önce kilitleseydi ikisi birbirini beklerdi.
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [kol.id]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const sayim = terminalSay(kol, { tur: 'saglam', adet: 1 });
      await kilitteBekleyenler(o().sahip, pid, 1);
      isler = Promise.allSettled([sayim, o().vt.tx((b) => emirBitir(b, operator, kol.id, undefined))]);
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    assert.deepEqual((await isler!).map((r) => (r.status === 'rejected' ? String(r.reason) : 'tamam')), ['tamam', 'tamam']);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum), await rezerv(ana)], [[6, 0], [4, 0], 6]);
  });
  // Kolun payı üstten geçerken alınan kilitler, sayımın ve göndermenin sırasıyla aynıdır. Uçlar kilitlenmeyi yineler ve ters sırayı gizler;
  // komutlar doğrudan çağrılır.
  const kolUstle = async () => {
    await yeniIstasyon();
    const ana = await emir(10, { hammadde: 40, baslamaz: true });
    const kol = await kolAyir(ana, 4);
    await uret(ana, 10);
    await teslimAlindi(await yolla(ana, 2), 2);
    await op20Baslat(kol);
    return { ana, kol, yonetici: await kisi('yonetici') };
  };
  const sirayla = async (kilit: string, kimlik: number, ilk: () => Promise<unknown>, sonra: () => Promise<unknown>): Promise<string[]> => {
    let isler: Promise<PromiseSettledResult<unknown>[]>;
    await o().vt.tx(async (db) => {
      await db.sorgu(kilit, [kimlik]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const birinci = ilk();
      await kilitteBekleyenler(o().sahip, pid, 1);
      isler = Promise.allSettled([birinci, sonra()]);
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    return (await isler!).map((r) => (r.status === 'rejected' ? String(r.reason) : 'tamam'));
  };
  test('4756: kol sayarken aynı kola önceki istasyondan parça alınır; kilitlenme olmaz, üstten yalnız kolun adedi geçer', async () => {
    const { ana, kol, yonetici } = await kolUstle();
    const r = await sirayla('SELECT id FROM uretim_emirleri_is_emri WHERE id = $1 FOR UPDATE', await op20(kol), () => terminalSay(kol, { tur: 'saglam', adet: 2 }), () => o().vt.tx((db) => isMalzemesiIste(db, yonetici, {
      istasyonId: freze.id, uretimEmriId: kol.id, opNo: 20, malzemeId: hm, kaynakKonumId: ana.ist.konum, buEmrin: null, kaynakKimligi: randomUUID(),
    })));
    assert.deepEqual(r, ['tamam', 'tamam']);
    assert.deepEqual([await rezerv(ana), await rezerv(kol), await yerde(freze.konum), await urunu(freze.konum)], [6, 2, [2, 0], [2, 0]]);
    await denge();
  });
  test('4868: kolun önüne düşen, üstün yoldaki parçasından yalnız kolun payıdır; üst bütününü görür', async () => {
    const { ana, kol } = await kolUstle();
    const yolda = async (e: Emir) => {
      const c = isMalzemeleriCevabi.parse((await istek('yonetici', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(freze.id)}`)).govde);
      const m = c.isler.find((x) => x.uretimEmriId === e.id && x.opNo === 20)!.malzemeler.find((x) => x.malzemeId === hm)!;
      return [Number(m.gereken), Number(m.istasyonda), Number(m.yolda ?? 0)];
    };
    assert.deepEqual(await yolda(kol), [4, 2, 0]);
    await yolla(ana, 8);
    assert.deepEqual([await yolda(kol), (await yolda(ana))[2]], [[4, 2, 2], 8]);
  });
  test('4756: kol sayarken aynı satırdan başka emrin parçası gönderilir; kilitlenme olmaz', async () => {
    const { ana, kol, yonetici } = await kolUstle();
    const x = await emir(3, { ist: ana.ist, parti: ana.parti });
    await teslimAlindi(await yolla(x, 3), 3);
    const r = await sirayla('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', hm, () => o().vt.tx((db) => teslimGonder(db, yonetici, {
      malzemeId: hm, miktar: '3', statuId: statu.get(10)!, partiId: x.parti, kaynak: { istasyonId: freze.id }, hedef: { istasyonId: depo.id }, uretimEmriId: x.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    })), () => terminalSay(kol, { tur: 'saglam', adet: 2 }));
    assert.deepEqual(r, ['tamam', 'tamam']);
    assert.deepEqual([await rezerv(ana), await rezerv(kol), await rezerv(x)], [8, 0, 3]);
    await denge();
  });
  for (const once of [true, false]) {
    test(`4757: "Bir kısmı fasonda" kolu ${once ? 'üretimden önce' : 'üretildikten sonra'} açılır; gönderim parçayı firmaya taşır, dönüş kabul edilir`, async () => {
      await yeniIstasyon();
      const firma = await fasonFirma();
      const ana = await emir(8, { hammadde: 8, baslamaz: true });
      let kol = once ? await kismiFason(ana, 3, firma) : null;
      await uret(ana, 8);
      kol ??= await kismiFason(ana, 3, firma);
      assert.equal(await fasonaGonder(kol, 3), 0);
      assert.deepEqual([await yerde(ana.ist.konum), await firmada(firma), await rezerv(ana), await rezerv(kol)], [[5, 0], [[ana.parti, 3]], 5, 3]);
      const d = await fasondanDondu(kol, firma, 3);
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
      assert.deepEqual([await yerde(ana.ist.konum), await firmada(firma), await rezerv(ana), await rezerv(kol)], [[5, 0], [], 5, 0]);
      await denge();
    });
  }
  test('4757: önceki istasyonda parça yoksa gönderim geçer, taşınamayan adet döner', async () => {
    await yeniIstasyon();
    const firma = await fasonFirma();
    const ana = await emir(8, { hammadde: 8, baslamaz: true });
    const kol = await kismiFason(ana, 3, firma);
    await uret(ana, 8);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 2 WHERE malzeme_id = $1 AND statu_id = $2', [hm, statu.get(10)]);
    assert.equal(await fasonaGonder(kol, 3), 1);
    assert.deepEqual([await yerde(ana.ist.konum), await firmada(firma)], [[0, 0], [[ana.parti, 2]]]);
  });
  test('4757: kolun da bir kısmı fasona ayrılır; parça en üstteki emrin payından yalnız kendi adedi kadar gider', async () => {
    await yeniIstasyon();
    const firma = await fasonFirma();
    const ana = await emir(10, { hammadde: 10, baslamaz: true, adim30: true });
    const kol = await kolAyir(ana, 6);
    const torun = await kismiFason(kol, 2, firma);
    await uret(ana, 10);
    assert.equal(await fasonaGonder(torun, 2), 0);
    assert.deepEqual([await yerde(ana.ist.konum), await firmada(firma), await rezerv(ana), await rezerv(torun)], [[8, 0], [[ana.parti, 2]], 8, 2]);
    assert.equal((await fasondanDondu(torun, firma, 2)).durum, 200);
    assert.deepEqual([await firmada(firma), await rezerv(ana), await rezerv(torun)], [[], 8, 0]);
    await denge();
  });
  // Eski sürümde stoktan düşmeden yazılmış gidişin elle çıkış yolu: parça emirsiz olarak firmaya taşınır, statüye alınır.
  test('4757: stoksuz yazılmış gidişin parçası elle firmaya taşınınca dönüş kabul edilir; ana emrin kalanı yerinde durur', async () => {
    await yeniIstasyon();
    const firma = await fasonFirma();
    const ana = await emir(8, { hammadde: 8, baslamaz: true });
    const kol = await kismiFason(ana, 3, firma);
    await uret(ana, 8);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id) VALUES ($1, 'gidis', 3, $2)", [await op20(kol), kisiler.get('yonetici')]);
    const elle = async (yol: string, govde: object): Promise<void> => {
      const c = await istek('yonetici', 'POST', `/stok/${yol}`, { malzemeId: hm, miktar: '3', ...govde });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    // 4731: fason konumuna elle taşıma kapalıdır; bu yol dönüş iletisinin söylediği gibi firmanın Yolda konumunadır.
    const kutu = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, 'YLD-' || $1::text, 'yolda', $1::bigint FROM stok_depo WHERE kod = 'ANA' RETURNING id", [firma]);
    await elle('rezerve-kaldir', { statuId: statu.get(10), uretimEmriId: ana.id, neden: 'Deneme' });
    await elle('statu-degistir', { konumId: ana.ist.konum, partiId: ana.parti, kaynakStatuId: statu.get(10), hedefStatuId: null });
    await elle('tasima', { kaynakKonumId: ana.ist.konum, partiId: ana.parti, hedefKonumId: kutu });
    // Bu dosyanın statüsü tek karta bağlıdır; statüye alma denetimi kartın koduna bakar.
    const statuKarti = (kod: string) => o().sahip.sorgu('UPDATE recete_rota_statu SET malzeme_no = $2 WHERE id = $1', [statu.get(10), kod]);
    await statuKarti((await o().vt.tek<{ kod: string }>("SELECT onek || lpad(sira_no::text, 5, '0') AS kod FROM malzeme_katalog_karti WHERE no = $1", [hm]))!.kod);
    await elle('statu-degistir', { konumId: kutu, partiId: ana.parti, kaynakStatuId: null, hedefStatuId: statu.get(10) });
    await statuKarti('ORN-HM');
    const d = await fasondanDondu(kol, firma, 3);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual([await yerde(ana.ist.konum), await firmada(firma)], [[5, 0], []]);
    await denge();
  });
  // İki emrin aynı kartı ve statüsü aynı istasyonda: öteki emrinki daha eski, ayrı lotta ya da aynı lotta.
  for (const ayniLot of [false, true]) {
    test(`4758: fasona gönderim ${ayniLot ? 'aynı' : 'daha eski ayrı'} lottaki öteki emrin parçasını almaz; dönüş de yalnız kendi parçasıdır`, async () => {
      await yeniIstasyon();
      const firma = await fasonFirma();
      const x = await emir(4, { hammadde: ayniLot ? 10 : 4 });
      const y = await emir(6, ayniLot ? { ist: x.ist, parti: x.parti } : { ist: x.ist });
      const [xf, yf] = [await kismiFason(x, 2, firma), await kismiFason(y, 3, firma)];
      assert.equal(await fasonaGonder(xf, 2), 0);
      assert.equal(await fasonaGonder(yf, 3), 0);
      assert.deepEqual(await firmada(firma), ayniLot ? [[x.parti, 5]] : [[x.parti, 2], [y.parti, 3]]);
      assert.deepEqual([await rezerv(x), await rezerv(xf), await rezerv(y), await rezerv(yf)], [2, 2, 3, 3]);
      const d = await fasondanDondu(yf, firma, 3);
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
      assert.deepEqual([await firmada(firma), await rezerv(xf), await rezerv(yf)], [[[x.parti, 2]], 2, 0]);
      const dx = await fasondanDondu(xf, firma, 2);
      assert.equal(dx.durum, 200, JSON.stringify(dx.govde));
      assert.deepEqual(await firmada(firma), []);
      await denge();
    });
  }
  const fasonPaylari = async (konumId: number, e: Emir, emirPartisi = false): Promise<[number | null, number][]> =>
    (await fasonYariSatirlari(o().vt, konumId, { malzemeId: hm, statuId: statu.get(10)!, emirPartisi }, { uretimEmriId: e.id, isEmriId: await op20(e) })).map((b) => [b.partiId, Number(b.pay)]);
  test('4758: istasyonda daha eski ayrılmamış lot dururken fasona önce emrin payı olan lot gider; o bitince ayrılmamış lot', async () => {
    await yeniIstasyon();
    const firma = await fasonFirma();
    const eski = await emir(5);
    await sahipsizIptal(eski);
    const y = await emir(6, { ist: eski.ist });
    const yf = await kismiFason(y, 3, firma);
    assert.deepEqual(await fasonPaylari(y.ist.konum, yf, true), [], 'partisi emrin olması gereken parça emirsiz satırdan alınmaz');
    assert.equal(await fasonaGonder(yf, 2), 0);
    assert.deepEqual([await firmada(firma), await rezerv(y), await rezerv(yf)], [[[y.parti, 2]], 3, 3]);
    assert.deepEqual((await fasonPaylari(y.ist.konum, yf)).map(([p]) => p), [y.parti, eski.parti]);
  });
  test('4758: firmada öteki emrin kaydı bakiyeden büyük kalmışken emrin kendi gönderdiği, en çok o kadar, dönüşte kabul edilir', async () => {
    await yeniIstasyon();
    const firma = await fasonFirma();
    const x = await emir(4, { hammadde: 10 });
    const y = await emir(6, { ist: x.ist, parti: x.parti });
    const [xf, yf] = [await kismiFason(x, 2, firma), await kismiFason(y, 3, firma)];
    assert.deepEqual([await fasonaGonder(xf, 2), await fasonaGonder(yf, 3)], [0, 0]);
    const kutu = await ekle('SELECT k.id FROM stok_konum k JOIN stok_bakiye b ON b.konum_id = k.id WHERE k.firma_id = $1 AND b.malzeme_id = $2 AND b.miktar > 0', [firma, hm]);
    // Firmadaki 5 parçadan 1'i emir yazılmadan çıkmış; iki emrin kaydı 2 ve 3 kalır.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 1 WHERE malzeme_id = $1 AND konum_id = $2', [hm, kutu]);
    assert.deepEqual([await fasonPaylari(kutu, yf), await fasonPaylari(kutu, xf)], [[[x.parti, 3]], [[x.parti, 2]]]);
    const d = await fasondanDondu(yf, firma, 3);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual([await firmada(firma), await fasonPaylari(kutu, xf)], [[[x.parti, 1]], [[x.parti, 1]]]);
  });
  test('4758: istasyonda yalnız öteki emrin parçası varsa gönderim onu almaz, taşınamayan adet döner', async () => {
    await yeniIstasyon();
    const firma = await fasonFirma();
    const x = await emir(4, { hammadde: 40 });
    const y = await emir(6, { ist: x.ist, parti: x.parti });
    await yolla(y, 6, depo.id);
    const yf = await kismiFason(y, 3, firma);
    assert.equal(await fasonaGonder(yf, 3), 3);
    assert.deepEqual([await yerde(x.ist.konum), await firmada(firma), await rezerv(x)], [[10, 0], [], 4]);
  });
  test('4758: depo çıkışı geri alınınca yalnız o gönderimin parçası Yolda konumuna döner; parçasız gönderimin geri alınması öteki emrinkini oynatmaz', async () => {
    await yeniIstasyon();
    const firma = await fasonFirma();
    const x = await emir(4, { hammadde: 40 });
    const y = await emir(6, { ist: x.ist, parti: x.parti });
    const z = await emir(6, { ist: x.ist, parti: x.parti });
    await yolla(z, 6, depo.id);
    const cikis = async (e: Emir): Promise<{ kalem: number; uyarilar: string[] }> => {
      const b = await istek<{ kalemIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`fason:${String(await op20(e))}`], tasima: 'firma' });
      assert.equal(b.durum, 200, JSON.stringify(b.govde));
      const c = await istek<{ uyarilar?: string[] }>('yonetici', 'POST', `/stok/depo-sevk/${String(b.govde.kalemIdleri[0])}/cikis`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return { kalem: b.govde.kalemIdleri[0]!, uyarilar: c.govde.uyarilar ?? [] };
    };
    const geriAl = async (kalem: number): Promise<void> => assert.equal((await istek('yonetici', 'POST', `/stok/depo-sevk/${String(kalem)}/geri-al`)).durum, 200);
    const turde = async (tur: string): Promise<number> => Number((await o().vt.tek<{ m: string }>(
      'SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.firma_id = $1 AND k.tur = $2 AND b.malzeme_id = $3', [firma, tur, hm]))!.m);
    const [xf, yf, zf] = [await kismiFason(x, 2, firma), await kismiFason(y, 3, firma), await kismiFason(z, 4, firma)];
    const [xc, yc, zc] = [await cikis(xf), await cikis(yf), await cikis(zf)];
    assert.deepEqual([xc.uyarilar, yc.uyarilar, await turde('fason')], [[], [], 5]);
    assert.match(zc.uyarilar.join(' '), /4 adet stokta önceki adımın yerinde bulunamadı/);
    await geriAl(zc.kalem);
    assert.deepEqual([await turde('yolda'), await turde('fason')], [0, 5]);
    await geriAl(xc.kalem);
    assert.deepEqual([await turde('yolda'), await turde('fason')], [2, 3]);
    assert.equal((await fasondanDondu(yf, firma, 3)).durum, 200);
    assert.deepEqual([await turde('yolda'), await turde('fason')], [2, 0]);
    await denge();
  });
  }

  // 4748: "Teslim et" yapılmış, alınmadan sayılmış iş. Giriş yeri rotada seçiliyse parça yalnız oradan düşer.
  const girisSec = async (e: Emir) => o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)', [await op20(e), freze.konum]);
  // X ve Y aynı lotta, aynı önceki istasyonda; X'in parçası frezeye yolda iken sayılır.
  const yoldaSay = async (g: { x?: number; sayilan?: number; tur?: 'saglam' | 'hurda'; girisSecilmemis?: true; sonAdim20?: true; adim30?: true | { fason: number; ikinci?: true }; yBaskaMakinede?: true } = {}) => {
    hm = await kart('hammadde');
    freze = await istasyon('talasli');
    await terminalKipi('gec');
    const adet = g.x ?? 3;
    const x = await emir(adet, { hammadde: 40, ...(g.sonAdim20 ? { sonAdim20: true } : {}), ...(g.adim30 ? { adim30: g.adim30 } : {}) });
    if (g.yBaskaMakinede) {
      sira += 1;
      freze = { ...freze, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${sira}`, 'Tezgah', freze.id]) };
    }
    const y = await emir(2, { ist: x.ist, parti: x.parti, ...(g.sonAdim20 && g.adim30 ? { sonAdim20: true, adim30: true } : {}) });
    if (!g.girisSecilmemis) for (const e of [x, y]) await girisSec(e);
    const t = await yolla(x, adet);
    await op20Baslat(x);
    const uyari = await terminalSay(x, { tur: g.tur ?? 'saglam', adet: g.sayilan ?? adet });
    return { x, y, t, uyari };
  };
  if (paket === 'yolda') {
  test('4748: yolda iken sayılan parça eksiye düşer, teslim alınınca eksi kapanır ve ürün lotunu geri kazanır; sonraki emir kendi parçasını alır', async () => {
    const { x, y, t, uyari } = await yoldaSay();
    assert.match(uyari ?? '', /3 eksik; eksiye düştü/);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[0, -3], [0, 3]]);
    const once = await denge();
    await teslimAlindi(t, 3);
    assert.deepEqual([await yerde(freze.konum), await yerde(x.ist.konum), await urunu(freze.konum)], [[0, 0], [2, 0], [3, 0]]);
    assert.deepEqual(await denge(), once);
    assert.deepEqual(await sepet(freze.id), [], 'sayılmış parça istasyonda boşta görünmez');
    await o().vt.tx(async (db) => emirBitir(db, await kisi('operator'), x.id, undefined));
    await al(y);
    await op20Baslat(y);
    assert.doesNotMatch(await terminalSay(y, { tur: 'saglam', adet: 2 }) ?? '', /eksik/);
    assert.deepEqual([await yerde(freze.konum), await yerde(y.ist.konum), await urunu(freze.konum)], [[0, 0], [0, 0], [5, 0]]);
  });

  test('4748: iş bittikten sonra alınan teslim de eksiyi kapatır; sayım düzeltmesi eksiyi yeniden doğurmaz', async () => {
    const { x, t } = await yoldaSay();
    await teslimAlindi(t, 3);
    await terminalSay(x, { tur: 'saglam', adet: -1 });
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum), await rezerv(x)], [[1, 0], [2, 0], 1]);
    await terminalSay(x, { tur: 'saglam', adet: 1 });
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[0, 0], [3, 0]]);
    const i = await yoldaSay();
    await o().vt.tx(async (db) => emirBitir(db, await kisi('operator'), i.x.id, undefined));
    await teslimAlindi(i.t, 3);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[0, 0], [3, 0]]);
  });

  test('4748: yolda teslimi olan emir önceki istasyonda duran öteki emrin parçasını düşmez', async () => {
    const { x, y, t, uyari } = await yoldaSay({ girisSecilmemis: true });
    assert.match(uyari ?? '', /3 eksik/, 'öteki emrin 2 parçası eksiği kapatmaz');
    assert.deepEqual([await yerde(freze.konum), await yerde(x.ist.konum), await cikan(y)], [[0, -3], [5, 0], [2]]);
    await teslimAlindi(t, 3);
    assert.deepEqual([await yerde(freze.konum), await yerde(x.ist.konum), await cikan(y), await rezerv(y)], [[0, 0], [2, 0], [2], 2]);
  });

  test('4748: eksik alınan teslim yalnız alınan kadar kapatır; reddedilen ve geri çekilen kapatmaz', async () => {
    const { t } = await yoldaSay();
    await teslimAlindi(t, 2);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[0, -1], [2, 1]]);
    const r = await yoldaSay();
    const red = await istek('alan', 'POST', `/stok/teslimler/${String(r.t.id)}/reddet`, { surum: r.t.surum, neden: 'ORN red' });
    assert.equal(red.durum, 200, JSON.stringify(red.govde));
    assert.deepEqual([await yerde(freze.konum), await yerde(r.x.ist.konum)], [[0, -3], [5, 0]]);
    await denge();
  });

  test('4748: aynı yerde iki emrin eksisinden yalnız teslimi alınan emrinki kapanır', async () => {
    const { x, y, t } = await yoldaSay({ yBaskaMakinede: true });
    await op20Baslat(y);
    await terminalSay(y, { tur: 'saglam', adet: 2 });
    assert.deepEqual(await yerde(freze.konum), [0, -5]);
    await teslimAlindi(t, 3);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum), await rezerv(x)], [[0, -2], [3, 2], 0]);
    await denge();
  });

  test('4748: eksi hurda ve son adımın eksi sarfı da teslim alınınca kapanır; Logo fişinin neti değişmez', async () => {
    const { t } = await yoldaSay({ sayilan: 2, tur: 'hurda' });
    assert.deepEqual(await yerde(freze.konum), [0, -2]);
    const once = await denge();
    await teslimAlindi(t, 3);
    assert.deepEqual([await yerde(freze.konum), await denge()], [[1, 0], once]);
    const sarf = await yoldaSay({ sonAdim20: true });
    assert.deepEqual(await yerde(freze.konum), [0, -3]);
    const sarftan = await denge();
    assert.match(sarftan.fis, /sarf:3/);
    await teslimAlindi(sarf.t, 3);
    assert.deepEqual([await yerde(freze.konum), await denge()], [[0, 0], sarftan]);
    const kismi = await yoldaSay({ sayilan: 3, tur: 'hurda' });
    const onceki = await denge();
    await teslimAlindi(kismi.t, 1);
    assert.deepEqual([await yerde(freze.konum), await denge()], [[0, -2], onceki]);
  });

  test('4748: sonraki istasyona giden lotsuz ürün orada lotuna kavuşur; üretim etiketi basılmış ürün lotsuz kalır, eksisi açık kalır', async () => {
    const { x, t } = await yoldaSay();
    const g = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar: '2', statuId: statu.get(20), partiId: null, kaynak: { istasyonId: freze.id }, hedef: { istasyonId: depo.id }, uretimEmriId: x.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await teslimAlindi(g.govde.teslim, 2);
    assert.deepEqual([await urunu(freze.konum), await urunu(depo.konum)], [[0, 1], [0, 2]]);
    const once = await denge();
    await teslimAlindi(t, 3);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum), await urunu(depo.konum)], [[0, 0], [1, 0], [2, 0]]);
    assert.deepEqual(await denge(), once);
    const e = await yoldaSay();
    await o().sahip.sorgu(
      `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
       VALUES ('ORN-UET-1', 'orn-uet-4748', $1, $2, NULL, $3, $4, 20, 90, NULL, false, 2, $5)`, [freze.konum, hm, statu.get(20), e.x.id, kisiler.get('yonetici')]);
    await teslimAlindi(e.t, 3);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[2, -2], [1, 2]]);
  });

  test('4748: önce sayılıp sonra gönderilen teslimde eksi kaynakta kalan parçadan kapanır; eldeki parça sonraki sayımda eksik çıkmaz', async () => {
    const { x, y } = await ortakIstasyon();
    await terminalKipi('gec');
    await terminalSay(y, { tur: 'saglam', adet: 1 });
    assert.deepEqual([await yerde(freze.konum), await yerde(y.ist.konum)], [[4, -1], [6, 0]]);
    await teslimAlindi(await yolla(y, 5), 5);
    assert.deepEqual([await yerde(freze.konum), await yerde(y.ist.konum), await rezerv(x), await rezerv(y)], [[9, 0], [0, 0], 4, 5]);
    await terminalKipi('durdur');
    assert.doesNotMatch(await terminalSay(y, { tur: 'saglam', adet: 5 }) ?? '', /eksik/);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[4, 0], [6, 0]]);
    await terminalKipi('gec');
    await denge();
  });

  test('5348: kapanış kaynakta kalan etiketli parçayı götürünce etiketin açık payı da biter', async () => {
    const { y } = await ortakIstasyon();
    await terminalKipi('gec');
    await terminalSay(y, { tur: 'saglam', adet: 1 });
    const kaynak = y.ist.konum;
    await o().sahip.sorgu(
      `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
       SELECT $6, $1, b.konum_id, b.malzeme_id, b.parti_id, b.statu_id, $2, 10, 20, NULL, false, 6, $3 FROM stok_bakiye b WHERE b.konum_id = $4 AND b.malzeme_id = $5 AND b.miktar = 6`,
      [randomUUID(), y.id, kisiler.get('yonetici'), kaynak, hm, `ORN-UET-${String(sira += 1)}`]);
    const durum = async () => [await yerde(kaynak), (await konumunAcikEtiketleri(o().vt, kaynak)).map((e) => Number(e.acik))];
    assert.deepEqual(await durum(), [[6, 0], [6]]);
    await teslimAlindi(await yolla(y, 5), 5);
    assert.deepEqual(await durum(), [[0, 0], [0]]);
    await terminalKipi('durdur');
  });

  // X, parçası önceki istasyonda dururken sayılır: eksi, sonradan gönderilen teslimden önce yazılmıştır. Y aynı lotta, aynı önceki istasyondadır.
  // yolda: sayımdan önce X'in yola çıkan parçası.
  const gondermedenSay = async (sayilan: number, yolda = 0) => {
    hm = await kart('hammadde');
    freze = await istasyon('talasli');
    await terminalKipi('gec');
    const x = await emir(5, { hammadde: 40 });
    const y = await emir(2, { ist: x.ist, parti: x.parti });
    for (const e of [x, y]) await girisSec(e);
    const ilk = yolda === 0 ? null : await yolla(x, yolda);
    await op20Baslat(x);
    assert.match(await terminalSay(x, { tur: 'saglam', adet: sayilan }) ?? '', /eksiye düştü/);
    assert.deepEqual([await yerde(freze.konum), await yerde(x.ist.konum)], [[0, -sayilan], [7, 0]]);
    return { x, y, ilk };
  };
  test('4748: kaynakta yalnız öteki emrin parçası kaldıysa önce sayılan eksi ondan kapanmaz, alınandan kapanır', async () => {
    const { x, y, ilk } = await gondermedenSay(3, 3);
    await teslimAlindi(await yolla(x, 2), 2);
    assert.deepEqual([await yerde(freze.konum), await yerde(x.ist.konum), await urunu(freze.konum)], [[0, -1], [5, 0], [2, 1]]);
    assert.deepEqual([await cikan(y), await rezerv(y)], [[2], 2], 'öteki emrin parçası yerinde durur');
    await teslimAlindi(ilk!, 3);
    assert.deepEqual([await yerde(freze.konum), await yerde(x.ist.konum), await urunu(freze.konum)], [[2, 0], [2, 0], [3, 0]]);
    assert.deepEqual([await cikan(y), await rezerv(y)], [[2], 2]);
    await denge();
  });

  test('4748: depoya giden teslim alınınca emrin istasyondaki eksisi kapanmaz; giden parça depoda bütün durur', async () => {
    const { x } = await gondermedenSay(2);
    const kabul = await ekle("SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1");
    const g = await gonder(x, 3, { hedef: { konumId: kabul } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await teslimAlindi(g.govde.teslim, 3);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum), await yerde(kabul), await yerde(x.ist.konum)], [[0, -2], [0, 2], [3, 0], [4, 0]]);
    await denge();
  });

  test('4748: kalite kararı bekleyen teslim alınınca eksi kapanmaz; parça karar bekler, serbest parçaya dokunulmaz', async () => {
    const { x } = await gondermedenSay(2);
    await kararaAl(x, 2);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'karar_bekliyor', 2, now())", [hm, x.ist.konum, x.parti, statu.get(10)]);
    const g = await gonder(x, 2, { hedef: { istasyonId: freze.id }, kaliteDurumu: 'karar_bekliyor' });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await teslimAlindi(g.govde.teslim, 2);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum), await yerde(x.ist.konum)], [[0, -2], [0, 2], [5, 0]]);
    const bekleyen = await o().vt.sorgu<{ konum: number; m: string }>(
      "SELECT konum_id AS konum, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'karar_bekliyor' AND miktar <> 0", [hm]);
    assert.deepEqual(bekleyen.map((b) => [b.konum, Number(b.m)]), [[freze.konum, 2]]);
    await denge();
  });

  test('4748: giriş yeri istasyondan ayrı seçilen adımda teslim giriş yerine iner, istasyondaki eksi kapanır; hiçbir yerde lotlu eksi doğmaz', async () => {
    const lotluEksi = async () => (await o().vt.sorgu('SELECT 1 FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NOT NULL AND miktar < 0', [hm])).length;
    for (const [tur, urun] of [['saglam', [3, 0]], ['hurda', [0, 0]]] as const) {
      hm = await kart('hammadde');
      freze = await istasyon('talasli');
      const giris = await istasyon('talasli');
      const e = await emir(5, { hammadde: 40 });
      await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) VALUES ($1, $2, NULL)', [await op20(e), giris.konum]);
      const t = await yolla(e, 5, giris.id);
      await op20Baslat(e);
      await terminalSay(e, { tur, adet: 3 });
      assert.deepEqual([await yerde(giris.konum), await yerde(freze.konum)], [[0, 0], [0, -3]]);
      const { toplam, ayrilan } = await denge();
      await teslimAlindi(t, 5);
      assert.deepEqual([await yerde(giris.konum), await yerde(freze.konum), await urunu(freze.konum), await lotluEksi()], [[2, 0], [0, 0], urun, 0]);
      const son = await denge();
      assert.deepEqual([son.toplam, son.ayrilan], [toplam, ayrilan]);
      const tasima = await o().vt.sorgu<{ emir: number; m: string }>(
        `SELECT uretim_emri_id AS emir, miktar::text AS m FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'transfer' AND kaynak_konum_id = $2 AND hedef_konum_id = $3 AND parti_id = $4`,
        [hm, giris.konum, freze.konum, e.parti]);
      assert.deepEqual(tasima.map((x) => [x.emir, Number(x.m)]), [[e.id, 3]], 'lot eksinin yerine emrin adıyla taşınır');
    }
  });

  test('4748: teslim alma ile aynı emrin sayımı aynı anda koşar; kilitlenme olmaz, eksi kalmaz', async () => {
    const { x, t } = await yoldaSay({ x: 4, sayilan: 2 });
    const sonuc = await Promise.allSettled([teslimAlindi(t, 4), terminalSay(x, { tur: 'saglam', adet: 2 })]);
    assert.deepEqual(sonuc.map((r) => (r.status === 'fulfilled' ? 'tamam' : String(r.reason))), ['tamam', 'tamam']);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[0, 0], [4, 0]]);
    await denge();
  });

  test('4748: istasyona giden teslimi gönderen operatör kendisi alır; depoya gideni alamaz', async () => {
    hm = await kart('hammadde');
    freze = await istasyon('talasli');
    const e = await emir(3);
    const operatorle = async (hedef: number, adet: number) => {
      const g = await istek<TeslimCevabi>('operator', 'POST', '/stok/teslimler/gonder', {
        malzemeId: hm, miktar: String(adet), statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: hedef }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      return g.govde.teslim;
    };
    const gelenler = async (kim: string) => (await istek<{ gelenler: { id: number }[] }>(kim, 'GET', '/stok/teslim-kutusu')).govde.gelenler.map((x) => x.id);
    const sayac = async () => (await istek<{ gelen: number }>('operator', 'GET', '/stok/teslim-kutusu/sayac')).govde.gelen;
    const once = await sayac();
    const t = await operatorle(freze.id, 3);
    assert.ok((await gelenler('operator')).includes(t.id), 'gönderenin Teslim al listesinde görünür');
    assert.equal(await sayac(), once + 1);
    const okunan = await istek<{ tur: string; eylem: string }>('operator', 'GET', `/stok/teslim-kutusu/kod-coz?kod=${encodeURIComponent(t.no)}`);
    assert.deepEqual([okunan.govde.tur, okunan.govde.eylem], ['teslim', 'teslim-al'], JSON.stringify(okunan.govde));
    const al1 = await istek<TeslimCevabi>('operator', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: '3' });
    assert.equal(al1.durum, 200, JSON.stringify(al1.govde));
    assert.equal(al1.govde.teslim.gonderenAd, al1.govde.teslim.kapatanAd, 'kayıtta gönderen ve alan aynı kişidir');
    assert.deepEqual(await yerde(freze.konum), [3, 0]);
    const kabul = await ekle("SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1");
    const d = await gonder(e, 1, { kaynak: { istasyonId: freze.id }, hedef: { konumId: kabul } });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(d.govde.teslim.id)}/teslim-al`, { surum: d.govde.teslim.surum, alinan: '1' })).durum, 403);
    assert.ok(!(await gelenler('yonetici')).includes(d.govde.teslim.id));
  });

  // 4808: bitiş özeti biten emrin istasyon sepetini okur; Teslim al düğmesi okunan sürüm ve miktarla gider.
  test('4808: biten işin yoldaki teslimi istasyon sepetinde durur; gönderen operatör oradan kendisi alır', async () => {
    hm = await kart('hammadde');
    freze = await istasyon('talasli');
    await terminalKipi('gec');
    const e = await emir(3);
    await girisSec(e);
    const g = await istek<TeslimCevabi>('operator', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar: '3', statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: freze.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await op20Baslat(e);
    await terminalSay(e, { tur: 'saglam', adet: 3 });
    await o().vt.tx(async (db) => emirBitir(db, await kisi('operator'), e.id, undefined));
    const yolda = async () => {
      const c = await istek('operator', 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(freze.id)}&uretimEmriId=${String(e.id)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return istasyonSepetleriCevabi.parse(c.govde).gelen.yolda;
    };
    const [t, ...baska] = await yolda();
    assert.deepEqual([t?.id, baska.length], [g.govde.teslim.id, 0]);
    const al1 = await istek<TeslimCevabi>('operator', 'POST', `/stok/teslimler/${String(t!.id)}/teslim-al`, { surum: t!.surum, alinan: t!.miktar });
    assert.equal(al1.durum, 200, JSON.stringify(al1.govde));
    assert.deepEqual(await yolda(), []);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[0, 0], [3, 0]], 'sayılmış parçanın eksisi kapanır');
  });

  // Kol, üst emrin parçasını kullanır (4756); teslim üstün adıyla gelir.
  const yoldaKolSay = async (tur: 'saglam' | 'hurda', sayilan: number) => {
    await yeniIstasyon();
    const ana = await emir(10, { hammadde: 10, baslamaz: true });
    const kol = await kolAyir(ana, 4);
    await uret(ana, 10);
    for (const e of [ana, kol]) await girisSec(e);
    const t = await yolla(ana, 10);
    await op20Baslat(kol);
    assert.match(await terminalSay(kol, { tur, adet: sayilan }) ?? '', /eksiye düştü/);
    assert.deepEqual(await yerde(freze.konum), [0, -sayilan]);
    return { ana, kol, t };
  };
  test('4748: ana emrin teslimi alınınca kolun yolda iken saydığı parçanın eksisi de kapanır; üstün ayrılanı bir kez düşer', async () => {
    const { ana, kol, t } = await yoldaKolSay('saglam', 4);
    await teslimAlindi(t, 10);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum), await rezerv(ana), await rezerv(kol)], [[6, 0], [4, 0], 6, 0]);
    await denge();
    await terminalSay(kol, { tur: 'saglam', adet: -1 });
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[7, 0], [3, 0]]);
    await denge();
  });
  test('4748: kolun eksi hurdası da ana emrin teslimiyle kapanır; üstün kendi eksisi önce kapanır', async () => {
    const { ana, kol, t } = await yoldaKolSay('hurda', 2);
    // Ana emir de yolda iken 3 sayar; teslimden yalnız 4 alınır: anaya 3, kola 1.
    await o().vt.tx(async (db) => { await emirBitir(db, await kisi('operator'), kol.id, undefined).catch(() => null); });
    sira += 1;
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE id = $1', [await op20(ana), await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${sira}`, 'Tezgah', freze.id])]);
    await op20Baslat(ana);
    await terminalSay(ana, { tur: 'saglam', adet: 3 });
    assert.deepEqual(await yerde(freze.konum), [0, -5]);
    await teslimAlindi(t, 4);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[0, -1], [3, 0]]);
    await denge();
  });
  test('4748: ana emrin teslimi alınırken kol sayar; kilitlenme olmaz, eksi kalmaz', async () => {
    const { ana, kol, t } = await yoldaKolSay('saglam', 2);
    const r = await kilitteBulustur(() => [teslimAlindi(t, 10), terminalSay(kol, { tur: 'saglam', adet: 2 }).then(() => undefined)]);
    assert.deepEqual(r.map((x) => (x.status === 'fulfilled' ? 'tamam' : String(x.reason))), ['tamam', 'tamam']);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum), await rezerv(ana)], [[6, 0], [4, 0], 6]);
    await denge();
  });
  }

  if (paket === 'ilerlemis' || paket === 'sonradan' || paket === 'bekleyen') {
  // 4748 D1b: OP 20'de sayılan parça, ilk teslim alınmadan OP 30'da da işlenir.
  const op30Say = async (e: Emir, ...sayimlar: { tur: 'saglam' | 'hurda'; adet: number }[]): Promise<void> => {
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBitir(db, operator, e.id, undefined));
    await o().vt.tx((db) => emirBaslat(db, operator, e.id));
    for (const g of sayimlar) await terminalSay(e, g);
  };
  // Emrin geri alınmamış çıkışları: [neden, op, lotlu mu, miktar], toplanmış.
  const cikislari = async (e: Emir) => (await o().vt.sorgu<{ n: string; op: number; l: boolean; m: string }>(
    `SELECT h.cikis_nedeni AS n, i.op_no AS op, h.parti_id IS NOT NULL AS l, sum(h.miktar)::text AS m FROM stok_hareketi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
      WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.tur = 'cikis' AND h.kaynak_statu_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      GROUP BY 1, 2, 3 ORDER BY 2, 1, 3`, [e.id, hm])).map((c) => [c.n, c.op, c.l ? 'lotlu' : 'lotsuz', Number(c.m)]);
  const hepsi = async (e: Emir) => ({ girdi: await yerde(freze.konum), urun: await urunu(freze.konum), cikis: await cikislari(e) });
  const SON30 = { sonAdim20: true, adim30: true } as const;
  const girisSec30 = async (e: Emir) => o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) SELECT id, $2, NULL FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [e.id, freze.konum]);

  // OP 20'nin lotsuz ürünü yola çıkar.
  const urunuYolla = async (e: Emir, miktar: number, hedef: TeslimGonderGovdesi['hedef'] = { istasyonId: depo.id }, kaynak = freze.id) => {
    const g = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar: String(miktar), statuId: statu.get(20), partiId: null, kaynak: { istasyonId: kaynak }, hedef, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    return g.govde.teslim;
  };
  if (paket === 'ilerlemis') {
  test('4748 D1b: sayılan parça sonraki adımda kullanılmışsa teslim alınınca eksi kapanır; sarf lotuyla yeniden yazılır, Logo fişinin neti değişmez', async () => {
    const { x, t } = await yoldaSay(SON30);
    await op30Say(x, { tur: 'saglam', adet: 3 });
    assert.deepEqual(await hepsi(x), { girdi: [0, -3], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotsuz', 3]] });
    const [once, mamul] = [await denge(), await o().vt.sorgu('SELECT parti_id, konum_id, miktar FROM stok_bakiye WHERE malzeme_id = $1 ORDER BY 1, 2', [urun])];
    assert.match(once.fis, /sarf:3/);
    await teslimAlindi(t, 3);
    assert.deepEqual(await hepsi(x), { girdi: [0, 0], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotlu', 3]] });
    assert.deepEqual([await denge(), await o().vt.sorgu('SELECT parti_id, konum_id, miktar FROM stok_bakiye WHERE malzeme_id = $1 ORDER BY 1, 2', [urun])], [once, mamul]);
    assert.deepEqual(await sepet(freze.id), [], 'işlenmiş parça istasyonda boşta görünmez');
  });

  test('4748 D1b: ürünün bir kısmı duruyor, bir kısmı kullanılmışsa ikisi de lotuna kavuşur', async () => {
    const { x, t } = await yoldaSay(SON30);
    await op30Say(x, { tur: 'saglam', adet: 2 });
    const once = await denge();
    await teslimAlindi(t, 3);
    assert.deepEqual(await hepsi(x), { girdi: [0, 0], urun: [1, 0], cikis: [['uretime_sarf', 30, 'lotlu', 2]] });
    assert.deepEqual(await denge(), once);
  });

  test('4748 D1b: sonraki adımın hurdası da lotuyla yeniden yazılır; neden, iş emri ve hurda fişi aynı kalır', async () => {
    const { x, t } = await yoldaSay(SON30);
    await op30Say(x, { tur: 'hurda', adet: 1 }, { tur: 'saglam', adet: 2 });
    const once = await denge();
    assert.deepEqual((await cikislari(x)).map((c) => c[2]), ['lotsuz', 'lotsuz']);
    await teslimAlindi(t, 3);
    assert.deepEqual(await hepsi(x), { girdi: [0, 0], urun: [0, 0], cikis: [['fire', 30, 'lotlu', 1], ['uretime_sarf', 30, 'lotlu', 2]] });
    assert.deepEqual(await denge(), once);
  });

  test('4748 D1b: eksik alınan teslim kullanılan parçayı da yalnız alınan kadar kapatır; kalan teslim gelince kapanır', async () => {
    const { x, t } = await yoldaSay({ ...SON30, x: 5, sayilan: 3 });
    await op30Say(x, { tur: 'saglam', adet: 3 });
    const once = await denge();
    await teslimAlindi(t, 2);
    assert.deepEqual(await hepsi(x), { girdi: [0, -1], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotsuz', 1], ['uretime_sarf', 30, 'lotlu', 2]] });
    assert.deepEqual(await denge(), once);
    await teslimAlindi(await yolla(x, 3), 3);
    assert.deepEqual(await hepsi(x), { girdi: [2, 0], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotlu', 3]] });
    assert.equal((await denge()).fis, once.fis);
  });

  test('4748 D1b: iki ayrı sayımın eksisi tek sarftan kapanır', async () => {
    const { x, t } = await yoldaSay({ ...SON30, sayilan: 1 });
    await terminalSay(x, { tur: 'saglam', adet: 2 });
    await op30Say(x, { tur: 'saglam', adet: 3 });
    const once = await denge();
    await teslimAlindi(t, 3);
    assert.deepEqual(await hepsi(x), { girdi: [0, 0], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotlu', 3]] });
    assert.deepEqual(await denge(), once);
  });

  test('4748 D1b: işi başka istasyona geçen emrin iki yerdeki eksisi, ikisi de aynı sarftan kapanır', async () => {
    const { x, t } = await yoldaSay({ ...SON30, sayilan: 1 });
    const isinYeri = async (ist: Emir['ist']) => {
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE id = $1', [await op20(x), ist.makine, ist.id]);
      await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [x.id, ist.id]);
    };
    await isinYeri(depo);
    await terminalSay(x, { tur: 'saglam', adet: 2 });
    await isinYeri(freze);
    await teslimAlindi(await urunuYolla(x, 2, { istasyonId: freze.id }, depo.id), 2);
    await op30Say(x, { tur: 'saglam', adet: 3 });
    const once = await denge();
    assert.deepEqual([await yerde(freze.konum), await yerde(depo.konum)], [[0, -1], [0, -2]]);
    await teslimAlindi(t, 3);
    assert.deepEqual([await hepsi(x), await yerde(depo.konum), await denge()], [{ girdi: [0, 0], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotlu', 3]] }, [0, 0], once]);
  });

  test('4748 D1b: geri alınmış sarftan kapanmaz; geri alınan sayımın ürünü durduğu yerde beklenir', async () => {
    const { x, t } = await yoldaSay(SON30);
    await op30Say(x, { tur: 'saglam', adet: 3 });
    await terminalSay(x, { tur: 'saglam', adet: -3 });
    await urunuYolla(x, 3);
    await teslimAlindi(t, 3);
    assert.deepEqual(await hepsi(x), { girdi: [3, -3], urun: [0, 3], cikis: [] });
    await denge();
  });

  test('4748 D1b: ürün ayakta duruyorsa sarfa ve başka emrin hareketine dokunulmaz', async () => {
    const { x, y, t } = await yoldaSay({ ...SON30, yBaskaMakinede: true });
    await op20Baslat(y);
    await terminalSay(y, { tur: 'saglam', adet: 2 });
    await op30Say(y, { tur: 'saglam', adet: 2 });
    assert.deepEqual([await yerde(freze.konum), await cikislari(y)], [[0, -5], [['uretime_sarf', 30, 'lotsuz', 2]]]);
    const once = await denge();
    await teslimAlindi(t, 3);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum), await cikislari(x), await cikislari(y)], [[0, -2], [3, 0], [], [['uretime_sarf', 30, 'lotsuz', 2]]]);
    assert.deepEqual(await denge(), once);
    // Ürünü yolda olan emrin eksisi de ötekinin çıkışından kapanmaz.
    const b = await yoldaSay({ ...SON30, yBaskaMakinede: true });
    await op20Baslat(b.y);
    await terminalSay(b.y, { tur: 'saglam', adet: 2 });
    await op30Say(b.y, { tur: 'saglam', adet: 2 });
    await urunuYolla(b.x, 3);
    await teslimAlindi(b.t, 3);
    assert.deepEqual([await yerde(freze.konum), await cikislari(b.x), await cikislari(b.y)], [[3, -5], [], [['uretime_sarf', 30, 'lotsuz', 2]]]);
  });

  test('4748 D1b: kullanılmış ürünün eksisi kapanınca sayım düzeltmesi parçayı lotuyla geri verir, eksi yeniden doğmaz', async () => {
    const { x, t } = await yoldaSay(SON30);
    await op30Say(x, { tur: 'saglam', adet: 3 });
    await teslimAlindi(t, 3);
    await terminalSay(x, { tur: 'saglam', adet: -1 });
    assert.deepEqual(await hepsi(x), { girdi: [0, 0], urun: [1, 0], cikis: [['uretime_sarf', 30, 'lotlu', 2]] });
    await terminalSay(x, { tur: 'saglam', adet: 1 });
    assert.deepEqual(await hepsi(x), { girdi: [0, 0], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotlu', 3]] });
    await denge();
  });

  test('4748 D1b: emir kapandıktan sonra alınan teslim de kullanılmış ürünün eksisini kapatır; reddedilen kapatmaz', async () => {
    const { x, t } = await yoldaSay(SON30);
    await op30Say(x, { tur: 'saglam', adet: 3 });
    await o().vt.tx(async (db) => emirBitir(db, await kisi('operator'), x.id, undefined));
    const durumu = () => o().vt.tek('SELECT durum FROM uretim_emri WHERE id = $1', [x.id]);
    const [once, durum] = [await denge(), await durumu()];
    await teslimAlindi(t, 3);
    assert.deepEqual([await hepsi(x), await denge(), await durumu()], [{ girdi: [0, 0], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotlu', 3]] }, once, durum]);
    const r = await yoldaSay(SON30);
    await op30Say(r.x, { tur: 'saglam', adet: 3 });
    const kalan = await hepsi(r.x);
    assert.equal((await istek('alan', 'POST', `/stok/teslimler/${String(r.t.id)}/reddet`, { surum: r.t.surum, neden: 'ORN red' })).durum, 200);
    assert.deepEqual(await hepsi(r.x), kalan);
  });

  test('4748 D1b: emrin önceki adımındaki lotsuz çıkışına dokunulmaz', async () => {
    const { x, t } = await yoldaSay({ ...SON30, sayilan: 2 });
    await op30Say(x, { tur: 'saglam', adet: 2 });
    // Önceki adımın hurdası: başka statülü lotsuz çıkış. Eksinin ürünü değildir, en yenisi olsa da alınmaz.
    const op10 = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [x.id]);
    await o().sahip.sorgu("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', 'OP 5', 'orn-sp-5', '#2F6FDE', 'HM') ON CONFLICT DO NOTHING");
    const oncekiStatu = await ekle("SELECT id FROM recete_rota_statu WHERE kaynak_adim = 'orn-sp-5'");
    await o().vt.tx(async (db) => {
      const ortak = { malzemeId: hm, miktar: '1', kisiId: kisiler.get('operator')!, uretimEmriId: x.id } as const;
      await hareketYaz(db, hareket({ ...ortak, tur: 'giris', hedefKonumId: freze.konum, hedefStatuId: oncekiStatu, hedefKaliteDurumu: 'serbest', girisKaynagi: 'uretim' }));
      await hareketYaz(db, hareket({ ...ortak, tur: 'cikis', kaynakKonumId: freze.konum, kaynakStatuId: oncekiStatu, kaynakKaliteDurumu: 'serbest', cikisNedeni: 'fire', isEmriId: op10 }));
    });
    await teslimAlindi(t, 3);
    assert.deepEqual(await hepsi(x), { girdi: [1, 0], urun: [0, 0], cikis: [['fire', 10, 'lotsuz', 1], ['uretime_sarf', 30, 'lotlu', 2]] });
    await denge();
  });

  test('4748 D1b: elle yazılan (iş emirsiz) lotsuz sarfa dokunulmaz; onun kadarı açık kalır', async () => {
    const { x, t } = await yoldaSay(SON30);
    await op30Say(x, { tur: 'saglam', adet: 2 });
    const elle = await o().vt.tx(async (db) => {
      const id = await hareketYaz(db, hareket({
        tur: 'cikis', malzemeId: hm, miktar: '1', kisiId: kisiler.get('operator')!, uretimEmriId: x.id, kaynakKonumId: freze.konum, kaynakStatuId: statu.get(20)!, kaynakKaliteDurumu: 'serbest', cikisNedeni: 'uretime_sarf' }));
      await db.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NULL AND statu_id = $3 AND miktar = 1', [hm, freze.konum, statu.get(20)]);
      return id;
    });
    await teslimAlindi(t, 3);
    assert.deepEqual(await hepsi(x), { girdi: [1, -1], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotlu', 2]] });
    assert.equal(await o().vt.tek('SELECT 1 FROM stok_hareketi WHERE geri_alinan_id = $1', [elle]), null);
    await denge();
  });

  test('4748 D1b: kapanma denemesinin kısa kilit beklemesi, işin sonraki yazmalarına kalmaz', async () => {
    const { x } = await yoldaSay(SON30);
    const [once, sonra] = await o().vt.tx(async (db) => {
      const sure = async () => (await db.tek<{ s: string }>("SELECT current_setting('lock_timeout') AS s"))!.s;
      const ilk = await sure();
      await ilerleyinceEksiyiKapat(db, kisiler.get('operator')!, x.id, hm);
      return [ilk, await sure()];
    });
    assert.equal(sonra, once);
  });

  test('4748 D1b: çıkışın kendisi de eksiyse ürünü henüz gelmemiştir; ilk teslimle kapanmaz, hareketine dokunulmaz', async () => {
    const { x, t } = await yoldaSay(SON30);
    // Ürün depoya alınır, oradan yola çıkar; frezede OP 30 sayılınca ürün de eksiye düşer.
    await teslimAlindi(await urunuYolla(x, 3), 3);
    await urunuYolla(x, 3, { konumId: await ekle("SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1") }, depo.id);
    await girisSec30(x);
    await op30Say(x, { tur: 'saglam', adet: 3 });
    const once = await hepsi(x);
    assert.deepEqual(once, { girdi: [0, -3], urun: [0, -3], cikis: [['uretime_sarf', 30, 'lotsuz', 3]] });
    await teslimAlindi(t, 3);
    assert.deepEqual(await hepsi(x), { ...once, girdi: [3, -3] });
    await denge();
  });

  test('4748 D1b: kolun yolda iken saydığı ve sonraki adımda hurdaya ayırdığı parça da ana emrin teslimiyle kapanır', async () => {
    await yeniIstasyon();
    const ana = await emir(10, { hammadde: 10, baslamaz: true, adim30: true });
    const kol = await kolAyir(ana, 4);
    await uret(ana, 10);
    for (const e of [ana, kol]) await girisSec(e);
    const t = await yolla(ana, 10);
    await op20Baslat(kol);
    await terminalSay(kol, { tur: 'saglam', adet: 4 });
    await op30Say(kol, { tur: 'hurda', adet: 3 });
    assert.deepEqual(await hepsi(kol), { girdi: [0, -4], urun: [0, 1], cikis: [['fire', 30, 'lotsuz', 3]] });
    const once = await denge();
    await teslimAlindi(t, 10);
    assert.deepEqual([await hepsi(kol), await rezerv(ana), await rezerv(kol)], [{ girdi: [6, 0], urun: [1, 0], cikis: [['fire', 30, 'lotlu', 3]] }, 6, 0]);
    assert.deepEqual(await denge(), once);
  });

  test('4748 D1b: aynı emrin iki teslimi aynı anda alınır; ikisi de geçer, eksi bir kez kapanır', async () => {
    const kur = async (kullanilir: boolean) => {
      hm = await kart('hammadde');
      freze = await istasyon('talasli');
      await terminalKipi('gec');
      const x = await emir(4, { hammadde: 40, ...SON30 });
      await girisSec(x);
      const t = [await yolla(x, 2), await yolla(x, 2)] as const;
      await op20Baslat(x);
      await terminalSay(x, { tur: 'saglam', adet: 4 });
      if (kullanilir) await op30Say(x, { tur: 'saglam', adet: 4 });
      return { x, t };
    };
    for (const kullanilir of [false, true]) {
      const { x, t } = await kur(kullanilir);
      const once = await denge();
      const r = await kilitteBulustur(() => t.map((y) => teslimAlindi(y, 2)));
      assert.deepEqual(r.map((y) => (y.status === 'fulfilled' ? 'tamam' : String(y.reason))), ['tamam', 'tamam']);
      assert.deepEqual(await hepsi(x), kullanilir ? { girdi: [0, 0], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotlu', 4]] } : { girdi: [0, 0], urun: [4, 0], cikis: [] });
      assert.deepEqual(await denge(), once);
    }
  });

  test('4748 D1b: teslim alma ile sonraki adımın sayımı aynı anda koşar; kilitlenme olmaz, toplam doğrudur', async () => {
    const { x, t } = await yoldaSay(SON30);
    await op30Say(x, { tur: 'saglam', adet: 1 });
    const r = await kilitteBulustur(() => [teslimAlindi(t, 3), terminalSay(x, { tur: 'saglam', adet: 2 }).then(() => undefined)]);
    assert.deepEqual(r.map((y) => (y.status === 'fulfilled' ? 'tamam' : String(y.reason))), ['tamam', 'tamam']);
    assert.deepEqual([await yerde(freze.konum), await urunu(freze.konum)], [[0, 0], [0, 0]]);
    await denge();
  });

  test('4748 D1b: adet olmayan miktarda yuvarlama farkı kalmaz', async () => {
    const { x, t } = await yoldaSay({ ...SON30, x: 5, sayilan: 3 });
    await op30Say(x, { tur: 'saglam', adet: 3 });
    const c = await istek('alan', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: '2.5' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await hepsi(x), { girdi: [0, -0.5], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotsuz', 0.5], ['uretime_sarf', 30, 'lotlu', 2.5]] });
    await denge();
  });
  }

  // D1b ikinci dilim: lot geldiğinde ürün ilerleyemeyecek yerdedir (yolda, etiketli, fasonda); eksi açık kalır, ürün ilerleyince kapanır.
  if (paket === 'sonradan' || paket === 'bekleyen') {
  const etiketle = (e: Emir, miktar: number, konumId = freze.konum) => o().sahip.sorgu(
    `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
     VALUES ($1, $2, $3, $4, NULL, $5, $6, 20, 30, NULL, false, $7, $8)`, [`ORN-UET-${String(sira += 1)}`, randomUUID(), konumId, hm, statu.get(20), e.id, miktar, kisiler.get('yonetici')]);
  const kapanmalar = async () => Number((await o().vt.tek<{ n: string }>("SELECT count(*)::text AS n FROM stok_hareketi WHERE malzeme_id = $1 AND aciklama LIKE 'İlerleyen parça eksiyi kapattı%'", [hm]))!.n);
  const durum3 = async () => ({ girdi: await yerde(freze.konum), frezede: await urunu(freze.konum), depoda: await urunu(depo.konum) });

  if (paket === 'sonradan') {
  test('4748 D1b: ürünü yoldayken alınan parçanın eksisi, ürün teslim alınınca kapanır; ikinci kez kapanma yazılmaz', async () => {
    const { x, t } = await yoldaSay(SON30);
    const u = await urunuYolla(x, 3);
    await teslimAlindi(t, 3);
    const once = await denge();
    assert.deepEqual(await durum3(), { girdi: [3, -3], frezede: [0, 3], depoda: [0, 0] });
    await teslimAlindi(u, 3);
    assert.deepEqual(await durum3(), { girdi: [0, 0], frezede: [0, 0], depoda: [3, 0] });
    assert.deepEqual([await denge(), await rezerv(x)], [once, 0]);
    const n = await kapanmalar();
    assert.ok(n > 0);
    await assert.rejects(terminalSay(x, { tur: 'saglam', adet: -1 }), (h: Error) => { assert.match(h.message, /^OP 20: 3 adet bu istasyondan ayrıldı/u); return true; });
    assert.equal(await kapanmalar(), n);
  });
  test('4883 K5: fasona giden parçanın sayımı azaltılmaz; dönüp karantinada duran da istasyondan ayrılmıştır', async () => {
    statu.set(30, statu.get(20)!);
    const firma = await fasonFirma();
    const { x, t } = await yoldaSay({ adim30: { fason: firma } });
    await teslimAlindi(t, 3);
    assert.equal(await fasonaGonder(x, 2, 30), 0);
    const reddi = async (adet: number) => { const once = await denge(); await assert.rejects(terminalSay(x, { tur: 'saglam', adet: -adet }), (h: Error) => { assert.match(h.message, /2 adet bu istasyondan ayrıldı|fasonuna 2 parça gitti/u); return true; }); assert.deepEqual(await denge(), once); };
    await reddi(2);
    assert.equal((await fasondanDondu(x, firma, 2, 30)).durum, 200);
    await reddi(2);
    await terminalSay(x, { tur: 'saglam', adet: -1 });
    assert.deepEqual(await urunu(freze.konum), [0, 0]);
    await denge();
    statu.delete(30);
  });

  test('4748 D1b: ürünün teslimi geri çekilir ya da reddedilirse eksi açık kalır; yeniden gönderilip alınınca kapanır', async () => {
    const { x, t } = await yoldaSay(SON30);
    const bir = await urunuYolla(x, 3);
    await teslimAlindi(t, 3);
    assert.equal((await istek('alan', 'POST', `/stok/teslimler/${String(bir.id)}/reddet`, { surum: bir.surum, neden: 'ORN red' })).durum, 200);
    const iki = await urunuYolla(x, 3);
    assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(iki.id)}/iptal-et`, { surum: iki.surum })).durum, 200);
    assert.deepEqual(await durum3(), { girdi: [3, -3], frezede: [0, 3], depoda: [0, 0] });
    await teslimAlindi(await urunuYolla(x, 3), 3);
    assert.deepEqual(await durum3(), { girdi: [0, 0], frezede: [0, 0], depoda: [3, 0] });
    await denge();
  });

  test('4748 D1b: ürünün yoldaki kısmı kapanmayı bekler; her teslim kendi kadarını kapatır', async () => {
    const { x, t } = await yoldaSay(SON30);
    const [bir, iki] = [await urunuYolla(x, 2), await urunuYolla(x, 1)];
    await teslimAlindi(t, 3);
    const once = await denge();
    await teslimAlindi(bir, 2);
    assert.deepEqual(await durum3(), { girdi: [1, -1], frezede: [0, 1], depoda: [2, 0] });
    await teslimAlindi(iki, 1);
    assert.deepEqual([await durum3(), await denge()], [{ girdi: [0, 0], frezede: [0, 0], depoda: [3, 0] }, once]);
  });

  test('4748 D1b: etiketli ürün sonraki adımda sayılınca sayılan kadar kapanır; kalan etiketli ürün ve etiket değişmez', async () => {
    const { x, t } = await yoldaSay(SON30);
    await etiketle(x, 3);
    await teslimAlindi(t, 3);
    assert.deepEqual(await hepsi(x), { girdi: [3, -3], urun: [0, 3], cikis: [] });
    const etiketler = () => o().vt.sorgu('SELECT * FROM stok_uretim_etiketi WHERE malzeme_id = $1 ORDER BY id', [hm]);
    const once = await etiketler();
    await op30Say(x, { tur: 'saglam', adet: 1 });
    assert.deepEqual(await hepsi(x), { girdi: [2, -2], urun: [0, 2], cikis: [['uretime_sarf', 30, 'lotlu', 1]] });
    await terminalSay(x, { tur: 'hurda', adet: 2 });
    assert.deepEqual(await hepsi(x), { girdi: [0, 0], urun: [0, 0], cikis: [['fire', 30, 'lotlu', 2], ['uretime_sarf', 30, 'lotlu', 1]] });
    assert.deepEqual(await etiketler(), once);
    assert.match((await denge()).fis, /sarf:1/);
  });

  // 5348: eksinin kapanışı parçayı lotuna yazar, parça yerinden çıkmaz: etiketli pay yalnız gerçekten sayılan ya da hurda olan kadar düşer.
  test('5348: eksi kapanırken etiketsiz parçanın lotuna geçmesi etiketli payı düşürmez; işlenen etiketli parça kapanıştan sonra da düşmüş kalır', async () => {
    const acik = async (e: Emir, konumId: number) => (await konumunAcikEtiketleri(o().vt, konumId)).filter((y) => y.uretimEmriId === e.id).map((y) => Number(y.acik));
    const { x, t } = await yoldaSay(SON30);
    await teslimAlindi(await urunuYolla(x, 2), 2);
    await etiketle(x, 1, depo.konum);
    await teslimAlindi(t, 3);
    assert.deepEqual([await urunu(depo.konum), await acik(x, depo.konum)], [[1, 1], [1]], 'etiketli 1 lotsuz kalır');
    const y = await yoldaSay(SON30);
    await etiketle(y.x, 3);
    await teslimAlindi(y.t, 3);
    await op30Say(y.x, { tur: 'saglam', adet: 1 });
    assert.deepEqual([await hepsi(y.x), await acik(y.x, freze.konum)], [{ girdi: [2, -2], urun: [0, 2], cikis: [['uretime_sarf', 30, 'lotlu', 1]] }, [2]]);
    await denge();
  });

  for (const cevirir of [false, true]) {
    test(`4748 D1b: fasona giden etiketli ürün dönünce dönen kadar kapanır; firmadaki parça ve kalan dönüş değişmez (fason adımı parçanın hâlini ${cevirir ? 'değiştirir' : 'değiştirmez'})`, async () => {
      statu.set(30, !cevirir ? statu.get(20)! : await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', 'OP 30', 'orn-sp-30', '#2F6FDE', 'HM') RETURNING id"));
      const firma = await fasonFirma();
      const { x, t } = await yoldaSay({ adim30: { fason: firma } });
      await etiketle(x, 3);
      assert.equal(await fasonaGonder(x, 3, 30), 0);
      await teslimAlindi(t, 3);
      assert.deepEqual([await yerde(freze.konum), await firmada(firma)], [[3, -3], [[null, 3]]]);
      const donenler = async () => (await o().vt.sorgu<{ l: boolean; m: string }>(
        `SELECT b.parti_id IS NOT NULL AS l, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
          WHERE b.malzeme_id = $1 AND k.tur = 'karantina' AND b.miktar <> 0 GROUP BY 1`, [hm])).map((d) => [d.l, Number(d.m)]);
      for (const [adet, girdi, kalan] of [[2, [1, -1], [[null, 1]]], [1, [0, 0], []]] as const) {
        const d = await fasondanDondu(x, firma, adet, 30);
        assert.equal(d.durum, 200, JSON.stringify(d.govde));
        assert.deepEqual([await yerde(freze.konum), await firmada(firma)], [girdi, kalan]);
        await denge();
      }
      assert.deepEqual(await donenler(), [[true, 3]]);
      statu.delete(30);
    });
  }
  }

  if (paket === 'bekleyen') {
  // Fasondan dönen parça karantinada kalite kararını bekler; eksi kapanıp parça lotuna kavuşunca giriş kontrolü onu kaybetmez.
  type Karar = Partial<Record<'serbest' | 'sartli' | 'red', number>>;
  const gkk = async (e: Emir, opNo = 30) => {
    const isEmriId = await isEmriNo(e, opNo);
    const l = await istek<{ fason: { fasonIsEmriId: number; gelenAdet: number; bekleyenAdet: number }[] }>('yonetici', 'GET', '/kalite-merkezi/giris/bekleyenler');
    assert.equal(l.durum, 200, JSON.stringify(l.govde));
    const s = l.govde.fason.filter((x) => x.fasonIsEmriId === isEmriId).map((x) => [x.gelenAdet, x.bekleyenAdet]);
    const ozet = await istek<{ bekleyenAdet: number; serbest: number; sartli: number; red: number }>('yonetici', 'GET', `/kalite-merkezi/giris/fason/${String(isEmriId)}/ozet`);
    return { liste: s, ozet: [ozet.govde.bekleyenAdet, ozet.govde.serbest, ozet.govde.sartli, ozet.govde.red] };
  };
  const donusKaydi = async (e: Emir) => {
    const isEmriId = await isEmriNo(e, 30);
    const l = await istek<{ fason: { fasonIsEmriId: number; sonZaman: string; malKabulNo: string | null }[] }>('yonetici', 'GET', '/kalite-merkezi/giris/bekleyenler');
    const s = l.govde.fason.find((y) => y.fasonIsEmriId === isEmriId);
    return [s?.sonZaman, s?.malKabulNo];
  };
  // Emrin dönen parça olarak kabulde bulduğu miktar.
  const sonrakiAdiminki = async (e: Emir) => (await uretimGirdiKaynaklari(o().vt, hm, statu.get(30)!, depo.konum, e.id)).filter((y) => y.donen).reduce((n, y) => n + Number(y.serbest), 0);
  const gkkKarari = async (e: Emir, k: Karar, opNo = 30) =>
    istek<{ bekleyenAdet: number; adimKapandi: boolean }>('yonetici', 'POST', `/kalite-merkezi/giris/fason/${String(await isEmriNo(e, opNo))}/karar`, { serbest: 0, sartli: 0, red: 0, not: null, ...k });
  const kararVer = async (e: Emir, k: Karar, bekleyen: number, opNo = 30) => {
    const c = await gkkKarari(e, k, opNo);
    assert.deepEqual([c.durum, c.govde.bekleyenAdet], [200, bekleyen], JSON.stringify(c.govde));
  };
  const fasonBagliEmirler = async () => (await o().vt.sorgu<{ id: number }>(
    "SELECT DISTINCT uretim_emri_id AS id FROM stok_hareketi WHERE malzeme_id = $1 AND aciklama LIKE 'Fason dönüşü · emir %'", [hm])).map((x) => x.id);
  const makineEkle = async (istasyonId: number) => ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${String(sira += 1)}`, 'Tezgah', istasyonId]);
  // Dönen parça: [yer, kalite, lotlu mu, miktar].
  const donen = async () => (await o().vt.sorgu<{ t: string; q: string; l: boolean; m: string }>(
    `SELECT CASE WHEN k.tur = 'karantina' THEN 'karantina' ELSE 'kabul' END AS t, b.kalite_durumu AS q, b.parti_id IS NOT NULL AS l, sum(b.miktar)::text AS m
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.miktar <> 0 AND k.tur NOT IN ('istasyon', 'fason', 'yolda') GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, [hm, statu.get(30)]))
    .map((x) => [x.t, x.q, x.l ? 'lotlu' : 'lotsuz', Number(x.m)]);
  const dondu = async (e: Emir, firma: number, adet: number, opNo = 30): Promise<void> => {
    const d = await fasondanDondu(e, firma, adet, opNo);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
  };
  const fasonda = async (adet = 3, ikinci?: true) => {
    const firma = await fasonFirma();
    const { x, t } = await yoldaSay({ x: adet, adim30: { fason: firma, ...(ikinci ? { ikinci } : {}) } });
    await etiketle(x, adet);
    assert.equal(await fasonaGonder(x, adet, 30), 0);
    return { firma, x, t };
  };
  const fasonStatusu = async (cevirir: boolean): Promise<void> => {
    statu.set(30, !cevirir ? statu.get(20)! : await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', $1, $1, '#2F6FDE', 'HM') RETURNING id", [`ORN OP 30 ${String(sira += 1)}`]));
  };

  for (const cevirir of [false, true]) {
    test(`4748 D1b: eksisi dönüşte kapanan fason parçası giriş kontrolünde bekler, kararla lotuyla çıkar (fason adımı parçanın hâlini ${cevirir ? 'değiştirir' : 'değiştirmez'})`, async () => {
      await fasonStatusu(cevirir);
      const { firma, x, t } = await fasonda();
      await teslimAlindi(t, 3);
      await dondu(x, firma, 2);
      assert.deepEqual([await gkk(x), await donen()], [{ liste: [[2, 2]], ozet: [2, 0, 0, 0] }, [['karantina', 'karar_bekliyor', 'lotlu', 2]]]);
      await dondu(x, firma, 1);
      assert.deepEqual([await gkk(x), await yerde(freze.konum)], [{ liste: [[3, 3]], ozet: [3, 0, 0, 0] }, [0, 0]]);
      const once = await denge();
      assert.equal((await gkkKarari(x, { serbest: 4 })).durum, 400);
      await kararVer(x, { serbest: 2, red: 1 }, 0);
      assert.deepEqual([await gkk(x), await donen()], [{ liste: [], ozet: [0, 2, 0, 1] }, [['kabul', 'serbest', 'lotlu', 2], ['karantina', 'red', 'lotlu', 1]]]);
      assert.equal((await denge()).toplam, once.toplam);
      assert.equal((await gkkKarari(x, { serbest: 1 })).durum, 409);
      statu.delete(30);
    });

    test(`4748 D1b: lot, parça fasondan döndükten sonra gelirse karar verilmemiş kısım beklemeye devam eder (fason adımı parçanın hâlini ${cevirir ? 'değiştirir' : 'değiştirmez'})`, async () => {
      for (const [ilk, kalan] of [[null, 3], [{ serbest: 1 }, 2], [{ red: 1 }, 2]] as const) {
        await fasonStatusu(cevirir);
        const { firma, x, t } = await fasonda();
        await dondu(x, firma, 3);
        if (ilk !== null) await kararVer(x, ilk, kalan);
        const [serbest, red] = [ilk !== null && 'serbest' in ilk ? 1 : 0, ilk !== null && 'red' in ilk ? 1 : 0];
        const donus = await donusKaydi(x);
        await teslimAlindi(t, 3);
        assert.deepEqual([await yerde(freze.konum), (await gkk(x)).ozet], [[0, 0], [kalan, serbest, 0, red]]);
        assert.deepEqual(await donusKaydi(x), donus, 'listedeki dönüş tarihi ve mal kabul numarası değişmez');
        // Sonraki adım, kararı lot gelmeden önce verilen parçayı lotuyla da dönen parça olarak bulur.
        assert.equal(await sonrakiAdiminki(x), serbest);
        assert.deepEqual((await o().vt.tx((db) => alinabilirDonenler(db, hm, [x.id]))).map((y) => [y.partiId !== null, Number(y.miktar)]), serbest === 0 ? [] : [[true, serbest]], 'eski lotsuz satırda kalan görünmez');
        assert.deepEqual((await donen()).filter((y) => y[2] === 'lotsuz'), []);
        await kararVer(x, { serbest: kalan }, 0);
        assert.deepEqual(await donen(), [['kabul', 'serbest', 'lotlu', 3 - red], ...(red === 0 ? [] : [['karantina', 'red', 'lotlu', 1]])]);
        await denge();
        assert.equal(await sonrakiAdiminki(x), 3 - red);
        statu.delete(30);
      }
    });
  }

  test('4748 D1b: lotun bir kısmı gelmişse lotlu ve lotsuz bekleyen tek satırdır, tek kararla çıkar', async () => {
    await fasonStatusu(false);
    const { firma, x, t } = await fasonda();
    await dondu(x, firma, 3);
    await teslimAlindi(t, 2);
    assert.deepEqual([(await gkk(x)).liste, await donen()], [[[3, 3]], [['karantina', 'karar_bekliyor', 'lotsuz', 1], ['karantina', 'karar_bekliyor', 'lotlu', 2]]]);
    await kararVer(x, { serbest: 2, red: 1 }, 0);
    assert.deepEqual([(await gkk(x)).ozet, (await donen()).reduce((n, y) => n + Number(y[3]), 0)], [[0, 2, 0, 1], 3]);
    await denge();
    statu.delete(30);
  });

  test('4748 D1b: kalite kararı ile lotun gelişi aynı anda koşar; karar kaybolmaz, kalan yine karara gider', async () => {
    await fasonStatusu(false);
    const { firma, x, t } = await fasonda();
    await dondu(x, firma, 3);
    const r = await kilitteBulustur(() => [teslimAlindi(t, 3), kararVer(x, { serbest: 1 }, 2)]);
    assert.deepEqual(r.map((y) => (y.status === 'fulfilled' ? 'tamam' : String(y.reason))), ['tamam', 'tamam']);
    assert.deepEqual([(await gkk(x)).ozet, await yerde(freze.konum)], [[2, 1, 0, 0], [0, 0]]);
    await kararVer(x, { serbest: 2 }, 0);
    assert.deepEqual(await donen(), [['kabul', 'serbest', 'lotlu', 3]]);
    await denge();
    statu.delete(30);
  });

  test('4748 D1b: iki fason adımının dönüşü aynı satırda beklerken her adım kendi adedini korur; verilmiş karar değişmez', async () => {
    await fasonStatusu(false);
    statu.set(40, statu.get(30)!);
    const { firma, x, t } = await fasonda(3, true);
    await dondu(x, firma, 3);
    await kararVer(x, { serbest: 2 }, 1);
    assert.equal(await fasonaGonder(x, 2, 40), 0);
    await dondu(x, firma, 2, 40);
    await teslimAlindi(t, 3);
    assert.deepEqual([await yerde(freze.konum), await gkk(x), await gkk(x, 40)], [[0, 0], { liste: [[3, 1]], ozet: [1, 2, 0, 0] }, { liste: [[2, 2]], ozet: [2, 0, 0, 0] }]);
    await kararVer(x, { serbest: 2 }, 0, 40);
    await kararVer(x, { serbest: 1 }, 0);
    assert.deepEqual(await donen(), [['kabul', 'serbest', 'lotlu', 3]]);
    await denge();
    statu.delete(30);
    statu.delete(40);
  });

  test('4748 D1b: aynı karantina satırında duran öteki emrin dönüşü yerinde kalır; iki emrin bekleyeni ayrı görünür', async () => {
    await fasonStatusu(false);
    const { firma, x, t } = await fasonda();
    const y = await emir(2, { ist: x.ist, parti: x.parti, adim30: { fason: firma } });
    await girisSec(y);
    freze = { ...freze, makine: await makineEkle(freze.id) };
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE id = $1', [await op20(y), freze.makine]);
    const ty = await yolla(y, 2);
    await op20Baslat(y);
    await terminalSay(y, { tur: 'saglam', adet: 2 });
    await etiketle(y, 2);
    assert.equal(await fasonaGonder(y, 2, 30), 0);
    await dondu(y, firma, 2);
    await dondu(x, firma, 3);
    await teslimAlindi(t, 3);
    assert.deepEqual([(await gkk(x)).liste, (await gkk(y)).liste, await donen()],
      [[[3, 3]], [[2, 2]], [['karantina', 'karar_bekliyor', 'lotsuz', 2], ['karantina', 'karar_bekliyor', 'lotlu', 3]]]);
    await teslimAlindi(ty, 2);
    await kararVer(y, { serbest: 2 }, 0);
    assert.deepEqual([(await gkk(x)).liste, await donen()], [[[3, 3]], [['kabul', 'serbest', 'lotlu', 2], ['karantina', 'karar_bekliyor', 'lotlu', 3]]]);
    await denge();
    statu.delete(30);
  });

  for (const lotSonra of [false, true]) {
    test(`4748 D1b: katılmış kolun eksisini kapatan parça, onu fasona gönderen emrin adımında bekler (lot dönüşten ${lotSonra ? 'sonra' : 'önce'} gelir)`, async () => {
      await fasonStatusu(false);
      const firma = await fasonFirma();
      hm = await kart('hammadde');
      freze = await istasyon('talasli');
      await terminalKipi('gec');
      const x = await emir(5, { hammadde: 40, adim30: { fason: firma } });
      await girisSec(x);
      const t = await yolla(x, 5);
      const c = await istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/bol`, { adimSira: 2, adet: 2, surum: await ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [x.id]), birlesmeOpNo: 30 });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const kol = { ...x, id: c.govde.altEmirId };
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE id = $1', [await op20(kol), await makineEkle(freze.id), freze.id]);
      await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [kol.id, freze.id]);
      await op20Baslat(kol);
      await terminalSay(kol, { tur: 'saglam', adet: 2 });
      await o().vt.tx(async (db) => emirBitir(db, await kisi('operator'), kol.id, undefined));
      await op20Baslat(x);
      await terminalSay(x, { tur: 'saglam', adet: 3 });
      await etiketle(x, 5);
      assert.equal(await fasonaGonder(x, 5, 30), 0);
      if (!lotSonra) await teslimAlindi(t, 5);
      await dondu(x, firma, 5);
      if (lotSonra) await teslimAlindi(t, 5);
      assert.deepEqual([await yerde(freze.konum), await gkk(x), await donen()], [[0, 0], { liste: [[5, 5]], ozet: [5, 0, 0, 0] }, [['karantina', 'karar_bekliyor', 'lotlu', 5]]]);
      assert.deepEqual((await fasonBagliEmirler()).filter((id) => id !== x.id), []);
      await kararVer(x, { serbest: 5 }, 0);
      assert.deepEqual(await donen(), [['kabul', 'serbest', 'lotlu', 5]]);
      await denge();
      statu.delete(30);
    });
  }

  for (const [red, donen] of [[3, [['red', true, 3]]], [1, [['karar_bekliyor', true, 2], ['red', true, 1]]]] as const) {
    test(`4825: ${String(red)} adedi firmadayken red olan lotsuz parça dönünce eksi kapanır, red parça da lotuna kavuşur`, async () => {
      statu.set(30, statu.get(20)!);
      const firma = await fasonFirma();
      const { x, t } = await yoldaSay({ adim30: { fason: firma } });
      await etiketle(x, 3);
      assert.equal(await fasonaGonder(x, 3, 30), 0);
      await teslimAlindi(t, 3);
      const konumId = await ekle('SELECT b.konum_id AS id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE k.firma_id = $1 AND b.malzeme_id = $2 AND b.miktar = 3', [firma, hm]);
      await o().vt.tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
        malzemeId: hm, konumId, partiId: null, statuId: statu.get(20)!, kaynak: 'serbest', hedef: 'red', miktar: BigInt(red) * 1000n, uretimEmriId: x.id, aciklama: 'ORN kalite',
      }));
      const d = await fasondanDondu(x, firma, 3, 30);
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
      const karantinada = await o().vt.sorgu<{ kalite: string; lotlu: boolean; m: string }>(
        `SELECT b.kalite_durumu AS kalite, b.parti_id IS NOT NULL AS lotlu, b.miktar::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
          WHERE b.malzeme_id = $1 AND k.tur = 'karantina' AND b.miktar <> 0 ORDER BY 1`, [hm]);
      assert.deepEqual([await yerde(freze.konum), karantinada.map((k) => [k.kalite, k.lotlu, Number(k.m)])], [[0, 0], donen]);
      await denge();
      statu.delete(30);
    });
  }
  }

  if (paket === 'sonradan') {
  test('4748 D1b: istasyonda yalnız öteki emrin parçası kaldıysa eksi kapanmaz; emrinkinden kalan kadar kapanır; öteki emir kapalıysa parçası sayılmaz', async () => {
    for (const [cikan, kalir, kapali] of [[3, 3, false], [1, 1, false], [3, 1, true]] as const) {
      const { x, y, t } = await yoldaSay({ ...SON30, yBaskaMakinede: true });
      const u = await urunuYolla(x, 3);
      await teslimAlindi(t, 3);
      await teslimAlindi(await yolla(y, 2), 2);
      // X'in frezedeki parçasının bir kısmı emir yazılmadan çıkar.
      await o().vt.tx(async (db) => {
        await hareketYaz(db, hareket({
          tur: 'transfer', malzemeId: hm, miktar: String(cikan), kisiId: kisiler.get('operator')!, partiId: x.parti, partiSecimi: 'kisi', kaynakKonumId: freze.konum, hedefKonumId: x.ist.konum,
          kaynakStatuId: statu.get(10)!, hedefStatuId: statu.get(10)!, kaynakKaliteDurumu: 'serbest', hedefKaliteDurumu: 'serbest' }));
        for (const [konum, m] of [[freze.konum, -cikan], [x.ist.konum, cikan]] as const) {
          const b = await db.tek('UPDATE stok_bakiye SET miktar = miktar + $1 WHERE malzeme_id = $2 AND konum_id = $3 AND parti_id = $4 AND statu_id = $5 RETURNING id', [m, hm, konum, x.parti, statu.get(10)]);
          if (b === null) await db.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', $5, now())", [hm, konum, x.parti, statu.get(10), m]);
        }
      });
      assert.deepEqual(await yerde(freze.konum), [5 - cikan, -3]);
      if (kapali) await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 2 WHERE id = $1", [y.id]);
      await teslimAlindi(u, 3);
      assert.deepEqual([await yerde(freze.konum), await urunu(depo.konum)], [[5 - cikan - (3 - kalir), -kalir], [3 - kalir, kalir]]);
      await denge();
    }
  });

  test('4748 D1b: iki teslim de alınmadan iki adım da sayılmışsa hangi sırayla alınırsa alınsın iki eksi de kapanır, lotsuz sarf kalmaz', async () => {
    for (const once of ['parça', 'ürün'] as const) {
      const { x, t } = await yoldaSay(SON30);
      await teslimAlindi(await urunuYolla(x, 3), 3);
      const u = await urunuYolla(x, 3, { istasyonId: freze.id }, depo.id);
      await girisSec30(x);
      await op30Say(x, { tur: 'saglam', adet: 3 });
      assert.deepEqual(await hepsi(x), { girdi: [0, -3], urun: [0, -3], cikis: [['uretime_sarf', 30, 'lotsuz', 3]] });
      for (const y of once === 'parça' ? [t, u] : [u, t]) await teslimAlindi(y, 3);
      assert.deepEqual([await hepsi(x), await urunu(depo.konum)], [{ girdi: [0, 0], urun: [0, 0], cikis: [['uretime_sarf', 30, 'lotlu', 3]] }, [0, 0]], once);
      await denge();
    }
  });

  test('4748 D1b: kolun yoldaki ürünü alınınca kolun eksisi ana emrin bıraktığı parçadan kapanır', async () => {
    await yeniIstasyon();
    const ana = await emir(10, { hammadde: 10, baslamaz: true, adim30: true });
    const kol = await kolAyir(ana, 4);
    await uret(ana, 10);
    for (const e of [ana, kol]) await girisSec(e);
    const t = await yolla(ana, 10);
    await op20Baslat(kol);
    await terminalSay(kol, { tur: 'saglam', adet: 4 });
    const u = await urunuYolla(kol, 4);
    await teslimAlindi(t, 10);
    assert.deepEqual(await durum3(), { girdi: [10, -4], frezede: [0, 4], depoda: [0, 0] });
    const once = await denge();
    await teslimAlindi(u, 4);
    assert.deepEqual([await durum3(), await rezerv(ana), await rezerv(kol)], [{ girdi: [6, 0], frezede: [0, 0], depoda: [4, 0] }, 6, 0]);
    assert.deepEqual(await denge(), once);
  });

  test('4748 D1b: istasyonda emrin iki lotu varsa önce ilk giren kullanılır', async () => {
    const { x, t } = await yoldaSay(SON30);
    const u = await urunuYolla(x, 3);
    await teslimAlindi(t, 3);
    // Emrin 2 parçası sonradan giren ikinci lottadır.
    const lot = await ekle("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, NULL, $2, $3) RETURNING id::int AS id", [hm, kisiler.get('yonetici'), `ORN-L2-${String(sira += 1)}`]);
    await o().vt.tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'giris', malzemeId: hm, miktar: '2', kisiId: kisiler.get('operator')!, partiId: lot, partiSecimi: 'kisi', hedefKonumId: freze.konum, hedefStatuId: statu.get(10)!, hedefKaliteDurumu: 'serbest', girisKaynagi: 'uretim', uretimEmriId: x.id }));
      await db.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', 2, now())", [hm, freze.konum, lot, statu.get(10)]);
    });
    await teslimAlindi(u, 3);
    assert.deepEqual([await o().vt.sorgu('SELECT parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND miktar <> 0', [hm, freze.konum, statu.get(10)]), await urunu(depo.konum)], [[{ p: lot }], [3, 0]]);
    await denge();
  });

  test('4748 D1b: kapanma yapılamazsa sayım ve teslim yine geçer, eksi açık kalır; kilitte bekleyen iş kilitlenmez', async (b) => {
    const { x, t } = await yoldaSay(SON30);
    const u = await urunuYolla(x, 3);
    await teslimAlindi(t, 3);
    // Başka iş frezedeki parçanın satırını tutar: ürünün teslimi kilidi kısa bekler, sorgu süresinin dolmasını beklemez.
    const gunluk = b.mock.method(process.stderr, 'write', () => true);
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 FOR UPDATE', [hm, freze.konum, statu.get(10)]);
      await teslimAlindi(u, 3);
    });
    const satirlar = gunluk.mock.calls.map((c) => String(c.arguments[0]));
    gunluk.mock.restore();
    assert.match(satirlar.join(''), /eksisi kapatılamadı, açık kalır: .*lock timeout/s);
    assert.deepEqual(await durum3(), { girdi: [3, -3], frezede: [0, 0], depoda: [0, 3] });
    // Ürün bir kez daha ilerleyince kapanır.
    await teslimAlindi(await urunuYolla(x, 3, { istasyonId: freze.id }, depo.id), 3);
    assert.deepEqual(await durum3(), { girdi: [0, 0], frezede: [3, 0], depoda: [0, 0] });
    await denge();
  });

  test('4748 D1b: iki teslim aynı anda alınır; kilitlenme olmaz, toplam doğrudur', async () => {
    const { x, t } = await yoldaSay(SON30);
    const u = await urunuYolla(x, 3);
    const r = await kilitteBulustur(() => [teslimAlindi(t, 3), teslimAlindi(u, 3)]);
    assert.deepEqual(r.map((y) => (y.status === 'fulfilled' ? 'tamam' : String(y.reason))), ['tamam', 'tamam']);
    const { girdi, frezede, depoda } = await durum3();
    assert.deepEqual([girdi[0] + girdi[1], frezede, depoda[0] + depoda[1]], [0, [0, 0], 3]);
    await denge();
  });
  }
  }
  }

  if (paket === 'sayilan' || paket === 'eksili') {
  // 4822: X, önceki istasyonda duran parçasını teslim almadan sayar. Tek satırda X 6 + Y 4 + emirsiz; Y'nin OP 20'si başka makinededir.
  const almadanSay = async (sayilan: number, g: { emirsiz?: number; tur?: 'saglam' | 'hurda'; yok?: true; uretilen?: number; bekler?: true; once?: (x: Emir, y: Emir) => Promise<void> } = {}) => {
    await yeniIstasyon();
    let kaynak: Pick<Emir, 'ist' | 'parti'> | undefined;
    if (g.emirsiz !== 0) { const eski = await emir(g.emirsiz ?? 5, { hammadde: 60 }); await sahipsizIptal(eski); kaynak = eski; }
    const x = await emir(6, { ...(kaynak ?? { hammadde: 60 }), ...(g.uretilen === undefined ? {} : { sayilan: g.uretilen }) });
    if (g.uretilen !== undefined) await o().vt.tx(async (db) => emirBitir(db, await kisi('operator'), x.id, undefined));
    sira += 1;
    const ortak = freze;
    freze = { ...ortak, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${sira}`, 'Tezgah', ortak.id]) };
    const y = await emir(4, { ist: x.ist, parti: x.parti, ...(g.yok ? { baslamaz: true } : {}) });
    freze = ortak;
    for (const e of [x, y]) await girisSec(e);
    await g.once?.(x, y);
    if (!g.bekler) await op20Baslat(x);
    if (sayilan > 0) await terminalSay(x, { tur: g.tur ?? 'saglam', adet: sayilan });
    return { x, y };
  };
  // Konumdaki paylar [X, Y, emirsiz]; toplamı satırların serbestini aşmaz.
  const paylari = async (x: Emir, y: Emir, yer: { id: number; konum: number } = x.ist): Promise<[number, number, number]> => {
    const s = (await sepet(yer.id)).filter((r) => r[1] > 0);
    const b = await o().vt.tek<{ m: string }>(
      `SELECT (COALESCE((SELECT sum(miktar) FROM stok_bakiye WHERE konum_id = $1 AND malzeme_id = $2 AND statu_id = $3 AND kalite_durumu = 'serbest' AND miktar > 0), 0)
             - COALESCE((SELECT sum(miktar) FROM stok_teslim WHERE kaynak_konum_id = $1 AND malzeme_id = $2 AND statu_id = $3 AND durum = 'yolda'), 0))::text AS m`, [yer.konum, hm, statu.get(10)]);
    assert.equal(s.reduce((t, r) => t + r[1], 0), Number(b!.m), 'paylar serbest miktar kadar');
    const adet = (e: number | null) => s.filter((r) => r[0] === e).reduce((t, r) => t + r[1], 0);
    return [adet(x.id), adet(y.id), adet(null)];
  };
  const cek = (e: Emir, miktar: number) => istek('yonetici', 'POST', '/stok/teslim-kutusu/sepet/cek', {
    istasyonId: freze.id, kaynakIstasyonId: e.ist.id, malzemeId: hm, partiId: e.parti, statuId: statu.get(10), miktar: String(miktar), uretimEmriId: e.id, kaynakKimligi: randomUUID(),
  });
  const gecer = async (c: Promise<{ durum: number; govde: unknown }>): Promise<void> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); };
  if (paket === 'sayilan') {
  for (const [sayilan, emirsiz, tur] of [[1, 5, 'saglam'], [3, 5, 'saglam'], [6, 5, 'saglam'], [3, 5, 'hurda'], [6, 5, 'hurda'], [3, 0, 'saglam'], [6, 0, 'saglam']] as const) {
    test(`4822: teslim almadan ${String(sayilan)} ${tur} sayan emrin parçası emirsiz görünmez (emirsiz ${String(emirsiz)}); emir hepsini çeker, eksi kapanır, ötekinin payı durur`, async () => {
      const { x, y } = await almadanSay(sayilan, { emirsiz, tur });
      assert.deepEqual([await yerde(freze.konum), await rezerv(x)], [[0, -sayilan], 6 - sayilan]);
      assert.deepEqual(await paylari(x, y), [6, 4, emirsiz]);
      await gecer(cek(x, 6));
      assert.deepEqual([await paylari(x, y), await yerde(freze.konum), await rezerv(y)], [[0, 4, emirsiz], [6 - sayilan, 0], 4]);
      await gecer(gonder(y, 4));
      await denge();
    });
  }
  // Parçayı yerinden alan öteki yollar da gönderme ve çekmeyle aynı sınırı okur.
  const ALMA_YOLLARI: Record<string, { depoda?: true; al: (x: Emir) => Promise<{ durum: number; govde: unknown }> }> = {
    'istasyondan istek kabulü': { al: async (x) => {
      const i = await istekAc(x, { istasyonId: freze.id, kaynakIstasyonId: x.ist.id });
      return istek('yonetici', 'POST', `/stok/malzeme-istekleri/${String(i.id)}/kabul-et`, { surum: i.surum, miktar: '6', partiId: x.parti, statuId: statu.get(10), kaynakKimligi: randomUUID() });
    } },
    'okutarak alma': { al: async (x) => istek('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', {
      kod: await lotKodu(x), yerKodu: (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [x.ist.konum]))!.kod,
      istasyonId: freze.id, partiId: x.parti, statuId: statu.get(10), miktar: '6', uretimEmriId: x.id, kaynakKimligi: randomUUID() }) },
    'kartla alma': { al: async (x) => {
      const k = await istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: x.id, lotKodu: await lotKodu(x) });
      assert.equal(k.durum, 200, JSON.stringify(k.govde));
      return istek('yonetici', 'POST', `/stok/refakat-partileri/${String(k.govde.refakat.id)}/serbest-al`, {
        konumId: x.ist.konum, partiId: x.parti, statuId: statu.get(10), miktar: '6', istasyonId: freze.id, kaynakKimligi: randomUUID() });
    } },
    'depodan istek teslimi': { depoda: true, al: async (x) => {
      const i = await istekAc(x, { istasyonId: null });
      return istek('yonetici', 'POST', `/stok/malzeme-istekleri/${String(i.id)}/teslim-et`, {
        surum: i.surum, karsilanan: '6', kaynakKonumId: await kabulKonumu(), partiId: x.parti, statuId: statu.get(10), istasyonId: freze.id });
    } },
  };
  const kabulKonumu = () => ekle("SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1");
  const lotKodu = async (x: Emir) => `LOT:${(await o().vt.tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [x.parti]))!.n}`;
  const istekAc = async (x: Emir, g: { istasyonId: number | null; kaynakIstasyonId?: number }): Promise<{ id: number; surum: number }> => {
    const c = await istek<{ istek: { id: number; surum: number } }>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: hm, miktar: '6', uretimEmriId: x.id, not: null, kaynakKimligi: randomUUID(), ...g });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.istek;
  };
  for (const [ad, yol] of Object.entries(ALMA_YOLLARI)) {
    test(`4822: 6 parçasını teslim almadan sayan emir 6'sını da ${ad} yoluyla alır`, async () => {
      const { x } = await almadanSay(6, { emirsiz: 0, ...(yol.depoda ? { once: async (e: Emir) => teslimEt(e, 6, { hedef: { konumId: await kabulKonumu() } }) } : {}) });
      assert.equal(await rezerv(x), 0);
      await gecer(yol.al(x));
    });
  }
  test('4822: sayılan kadar çekince eksi emrin önceki istasyondaki parçasından kapanır; elde kalan yine emrindir', async () => {
    const { x, y } = await almadanSay(3);
    await gecer(cek(x, 3));
    assert.deepEqual([await paylari(x, y), await paylari(x, y, freze), await yerde(freze.konum), await rezerv(x)], [[0, 4, 5], [3, 0, 0], [3, 0], 3]);
  });
  test('4822: beş ekran aynı payı okur; öteki emir ve emirsiz gönderim emrin parçasını alamaz', async () => {
    const { x, y } = await almadanSay(6);
    assert.deepEqual([await cikan(x), await cikan(y)], [[6], [4]]);
    assert.deepEqual((await isMalzemesi(x)).yerler, [[x.ist.konum, true, 6], [x.ist.konum, false, 5]]);
    const emirsizGonder = (miktar: number) => gonder(x, miktar, { uretimEmriId: null });
    const c = await emirsizGonder(7);
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.match(JSON.stringify(c.govde), new RegExp(TESLIM_EMIR_SECIMI));
    for (const n of [5, 7]) assert.equal((await gonder(y, n)).durum, 400, 'öteki emir kendi payını aşamaz');
    await gecer(gonder(y, 4));
    await gecer(emirsizGonder(5));
    await gecer(gonder(x, 6, { hedef: { istasyonId: freze.id } }));
    assert.deepEqual(await paylari(x, y), [0, 0, 0]);
    assert.equal((await gonder(x, 1, { hedef: { istasyonId: freze.id } })).durum, 400, 'yola çıkan parça ikinci kez gönderilmez');
  });
  test('4822: yola çıkan parça paydan bir kez düşer; teslim alınınca ürün ilerlemiş olsa da istasyondaki parça emrindir', async () => {
    for (const [giden, sayilan, kalan] of [[6, 3, 0], [4, 5, 2]] as const) {
      let t: TeslimCevabi['teslim'] | undefined;
      const { x, y } = await almadanSay(sayilan, { once: async (e) => { t = await yolla(e, giden); } });
      assert.deepEqual(await paylari(x, y), [kalan, 4, 5]);
      if (giden !== 6) continue;
      // Sayılan ürün depoya yola çıkar: eksi teslimle kapanamaz, alınan 6 parçanın hepsi yine emrindir.
      await gecer(gonder(x, 3, { statuId: statu.get(20)!, partiId: null, kaynak: { istasyonId: freze.id } }));
      await teslimAlindi(t!, 6);
      const [emrin, oteki, emirsiz] = await paylari(x, y, freze);
      assert.deepEqual([oteki, emirsiz, emrin], [0, 0, (await yerde(freze.konum))[0]]);
    }
  });
  }
  if (paket === 'eksili') {
  test('4822: malzemede başka ayrılan yokken de ayrılanı sıfırlanan emir parçasını görür ve çeker; kapanan emrin payı görünmez', async () => {
    const { x, y } = await almadanSay(6, { yok: true });
    assert.equal(Number((await o().vt.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id = $2', [hm, statu.get(10)]))!.m), 0);
    assert.deepEqual(await paylari(x, y), [6, 0, 5]);
    await gecer(cek(x, 6));
    const { x: b, y: c } = await almadanSay(3);
    await iptalEt(b);
    assert.deepEqual(await paylari(b, c), [3, 4, 8], 'kapanan emrin yalnız eksisi kadarı görünür');
    await gecer(cek(b, 3));
    assert.deepEqual(await paylari(b, c), [0, 4, 8], 'eksisi kapanınca payı görünmez');
  });
  test('4822: üretilmeden sayılan adet paya eklenmez; üretilenin hepsi emrindir ve çekilir', async () => {
    for (const emirsiz of [5, 0]) for (const uretilen of [3, 0]) {
      const { x, y } = await almadanSay(5, { emirsiz, uretilen });
      assert.deepEqual(await paylari(x, y), [uretilen, 4, emirsiz]);
      if (uretilen > 0) await gecer(cek(x, uretilen));
      else assert.equal((await gonder(x, 1)).durum, 400, 'üretilmeyen parça için emirsizden gönderilmez');
      await gecer(gonder(y, 4));
    }
  });
  test('4822: iki emrin de eksisi varken her biri kendi parçasını görür ve çeker', async () => {
    const { x, y } = await almadanSay(6, { emirsiz: 0 });
    await op20Baslat(y);
    await terminalSay(y, { tur: 'saglam', adet: 3 });
    assert.deepEqual([await yerde(freze.konum), await paylari(x, y)], [[0, -9], [6, 4, 0]]);
    await gecer(cek(y, 4));
    await gecer(cek(x, 6));
    assert.deepEqual([await yerde(freze.konum), await rezerv(x), await rezerv(y)], [[1, 0], 0, 1]);
    await denge();
  });
  test('4822: yalnız satırda duran eksi sayılır; kısmen kapanmışsa küçük kimlikli emir önce alır', async () => {
    const { x, y } = await almadanSay(3);
    await op20Baslat(y);
    await terminalSay(y, { tur: 'saglam', adet: 2 });
    const satir = (miktar: number) => o().sahip.sorgu('UPDATE stok_bakiye SET miktar = $4 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND parti_id IS NULL', [hm, freze.konum, statu.get(10), miktar]);
    assert.deepEqual(await paylari(x, y), [6, 4, 5]);
    await satir(-4);
    assert.deepEqual(await paylari(x, y), [6, 3, 6]);
    // Aynı partisiz satıra sahipsiz parça girince eksi görünmez olur (sınır).
    await satir(1);
    assert.deepEqual(await paylari(x, y), [3, 2, 10]);
  });
  test('4822: sayım geri alınınca pay değişmez; ayrılan döner', async () => {
    const { x, y } = await almadanSay(3);
    await terminalSay(x, { tur: 'saglam', adet: -3 });
    assert.deepEqual([await paylari(x, y), await yerde(freze.konum), await rezerv(x)], [[6, 4, 5], [0, 0], 6]);
  });
  test('4822: parçanın bir kısmı kendi lotunda iken eksi iki kez sayılmaz', async () => {
    for (const sayilan of [3, 6]) {
      const { x, y } = await almadanSay(0);
      const lot = await ekle("INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id::int AS id", [hm, x.id, kisiler.get('yonetici'), `ORN-UL-${String(sira += 1)}`]);
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 4 WHERE malzeme_id = $1 AND statu_id = $2', [hm, statu.get(10)]);
      await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, 'serbest', 4, now())", [hm, x.ist.konum, lot, statu.get(10)]);
      await terminalSay(x, { tur: 'saglam', adet: sayilan });
      assert.deepEqual([await paylari(x, y), (await cikan(x)).sort()], [[6, 4, 5], [2, 4]], `${String(sayilan)} sayıldı`);
      await gecer(gonder(x, 2, { hedef: { istasyonId: freze.id } }));
      assert.deepEqual(await paylari(x, y), [4, 4, 5]);
    }
  });
  test('4822: stoktan ayrılan parça öteki emrindir; emrin üretmediği ayrılmış parçası sayımdan sonra emirsiz görünür (sınır)', async () => {
    const { x, y } = await almadanSay(6, { yok: true, once: async (_x, e) => {
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 4)', [hm, statu.get(10), e.id]);
    } });
    assert.deepEqual(await paylari(x, y), [6, 4, 1]);
    await gecer(gonder(y, 4));
    // X'in 6 parçasının 2'si stoktan ayrılmış: üretilen 4'ü görünür.
    const s = await almadanSay(4, { uretilen: 4, once: async (e) => { await rezervYaz(e, 6); } });
    assert.deepEqual([await rezerv(s.x), await paylari(s.x, s.y)], [2, [4, 4, 5]]);
  });
  test('4822: ayrılanı kaldırılmış emrin saydığı kadar parçası görünür', async () => {
    const { x, y } = await almadanSay(3, { once: async (e) => { await rezervYaz(e, 2); } });
    assert.deepEqual([await rezerv(x), await paylari(x, y)], [0, [3, 4, 8]]);
  });
  test('4822: parçası iki istasyonda duran emrin payı yer değiştirmez; emirsiz taşınan kısım da payda kalır', async () => {
    const ikinci = await istasyon('talasli');
    const { x, y } = await almadanSay(6, { once: async (e) => { await teslimEt(e, 2, { hedef: { istasyonId: ikinci.id } }); } });
    assert.deepEqual([await paylari(x, y), await paylari(x, y, ikinci)], [[4, 4, 5], [2, 0, 0]]);
    await yeniIstasyon();
    const e = await emir(6, { hammadde: 60 });
    await girisSec(e);
    await emirsizTasi(e, 3);
    await op20Baslat(e);
    await terminalSay(e, { tur: 'saglam', adet: 3 });
    assert.deepEqual([await rezerv(e), await paylari(e, e), await paylari(e, e, depo)], [3, [3, 3, 0], [3, 3, 0]]);
  });
  test('4822: karar bekleyen parça için emirsiz satırdan pay yazılmaz', async () => {
    const { x, y } = await almadanSay(3, { once: async (e) => { await kararaAl(e, 6); } });
    assert.deepEqual([await yerde(freze.konum), (await paylari(x, y))[1]], [[0, -3], 4]);
    assert.ok((await paylari(x, y))[0] <= await rezerv(x), 'eksi pay eklemez');
  });
  const kolla = async (sayilan: number, g: { yola?: number; once?: number; uretilen?: number } = {}) => {
    const { x, y } = await almadanSay(0, { bekler: true, ...(g.uretilen === undefined ? {} : { uretilen: g.uretilen }) });
    if (g.once !== undefined) await yolla(x, g.once);
    const kol = await kolAyir(x, 3);
    sira += 1;
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE id = $1', [await op20(kol), await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SMK${sira}`, 'Tezgah', freze.id])]);
    if (g.yola !== undefined) await yolla(x, g.yola);
    await op20Baslat(kol);
    await terminalSay(kol, { tur: 'saglam', adet: sayilan });
    const dort = async (yer?: { id: number; konum: number }) => { const [a, b, bos] = await paylari(x, y, yer); return [a, (await paylari(kol, y, yer))[0], b, bos]; };
    return { x, y, kol, dort };
  };
  test('4822: kolun teslim almadan saydığı parça üst emrin adıyla durur; kol onu görür ve gönderir, üstün payı ve emirsiz değişmez', async () => {
    for (const sayilan of [1, 3, 5]) {
      const { x, y, kol, dort } = await kolla(sayilan);
      assert.deepEqual(await dort(), [3, 3, 4, 5], `kol ${String(sayilan)} saydı`);
      await gecer(gonder(kol, 3, { hedef: { istasyonId: freze.id } }));
      assert.deepEqual(await dort(), [3, 0, 4, 5]);
      await gecer(gonder(y, 4));
      await gecer(gonder(x, 3, { hedef: { istasyonId: freze.id } }));
      await denge();
    }
  });
  test('4822: üstün ve kolun eksisi birlikte, üstün yoldaki parçası varken pay aşılmaz', async () => {
    const { x, dort } = await kolla(3);
    await op20Baslat(x);
    await terminalSay(x, { tur: 'saglam', adet: 3 });
    assert.deepEqual([await yerde(freze.konum), await dort()], [[0, -6], [3, 3, 4, 5]]);
    // Üst 2 parçayı yola çıkarmış: kaynakta kalan 4'ün 3'ü kolun.
    assert.deepEqual(await (await kolla(3, { yola: 2 })).dort(), [1, 3, 4, 5]);
    // Kol ayrılmadan yola çıkan parça kaynakta kolun da görünmez.
    for (const [once, kolun] of [[6, 0], [4, 2]] as const) assert.deepEqual(await (await kolla(3, { once })).dort(), [0, kolun, 4, 5]);
  });
  test('4822: üst eksik üretmişken önce kendi saydığını görür, artan kolundur; kolun götürdüğü parça üstte ikinci kez sayılmaz', async () => {
    const eksik = await kolla(3, { uretilen: 4 });
    await op20Baslat(eksik.x);
    await terminalSay(eksik.x, { tur: 'saglam', adet: 3 });
    assert.deepEqual(await eksik.dort(), [3, 1, 4, 5]);
    const { x, kol, dort } = await kolla(3);
    const g = await gonder(kol, 3, { hedef: { istasyonId: freze.id } });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await teslimAlindi(g.govde.teslim, 3);
    await op20Baslat(x);
    await terminalSay(x, { tur: 'saglam', adet: 5 });
    assert.deepEqual(await dort(), [3, 0, 4, 5]);
  });
  test('4822: katılmış kolun eksisi üst emrindir', async () => {
    const { x, y, kol } = await kolla(3);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL, birlestigi_emir_id = $2 WHERE id = $1", [kol.id, x.id]);
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: kol.id, hedefEmirId: x.id, kisiId: kisiler.get('yonetici')! }));
    assert.deepEqual(await paylari(x, y), [6, 4, 5]);
  });
  }
  }
}));
