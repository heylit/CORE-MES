import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { IstasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { isMalzemeleriCevabi, islerCevabi, rafaYerlestirCevabi, uretimEmriIsleriCevabi, type HareketCevabi, type TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { adimNeredenYerleri } from './disari.ts';
import { DEPODAKI_ADIM_PARCASI, RAFA_KABULDE_DEGIL, RAFA_KALITE_BEKLIYOR, RAFA_RED } from './kurallar.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, kaliteDegistir } from './servis.ts';
import { istasyonArtilari } from './servis/lotsuz-eksi.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import * as sorgular from './sorgular.ts';

// 4685: tipi "depo" olan istasyona teslim edilen parça "Rafa yerleştir" işine düşer, statüsü ve emriyle rafa yerleşir, rafta sonraki
// adımın (fason gidişi, istasyona teslim) kaynağı olarak bulunur. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }

describe('stok: depo istasyonundan rafa yerleştirme (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  let tip = 0;
  let urun = 0;
  let hm = 0;
  let depoIstasyonu = 0;
  let depoYeri = 0;
  let digerDepo = 0;
  let firma = 0;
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
       VALUES ($1, $2, 'ORN-DI-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-di-${sira}`, tur, sira, JSON.stringify({ id: `orn-di-${sira}`, com: { ad: `ORN ${tur}`, birim: 'adet' } }), kisiler.get('yonetici')]))!.no;
  };
  // İstasyon, stok konumu (ANA deposunda) ve makinesi.
  async function istasyon(tipi: IstasyonTipi): Promise<{ id: number; konum: number; makine: number }> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`DIM${sira}`, 'ORN merkez']);
    const id = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`DIS${sira}`, `ORN istasyon ${sira}`, im, tipi]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`DMK${sira}`, 'Tezgah', id]) };
  }
  async function goz(depo = digerDepo): Promise<number> {
    sira += 1;
    const raf = await ekle(
      `INSERT INTO stok_raf (depo_id, kod, tur, numaralama, bolme_sayisi, kat_sayisi, bolme_genislik_m, derinlik_m, kat_araligi_m)
       VALUES ($1, $2, 'palet', 'sirali', 9, 1, 2.7, 1.1, 1.5) RETURNING id`, [depo, `Q${String(sira)}`]);
    return ekle("INSERT INTO stok_konum (depo_id, kod, tur, raf_id, bolme_no, kat_no) VALUES ($1, $2, 'raf_gozu', $3, 1, 1) RETURNING id", [depo, `Q${String(sira)}-01-01`, raf]);
  }
  const bakiye = async (konumId: number, statuId: number | null = statu.get(10)!, kalite = 'serbest'): Promise<number> => Number((await o().vt.tek<{ m: string }>(
    'SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT DISTINCT FROM $3 AND kalite_durumu = $4', [hm, konumId, statuId, kalite]))!.m);
  const bakiyeId = (konumId: number, kalite = 'serbest', statuId: number | null = statu.get(10)!) => ekle(
    'SELECT id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = $3 AND statu_id IS NOT DISTINCT FROM $4 ORDER BY id DESC LIMIT 1', [hm, konumId, kalite, statuId]);
  const rafaSatiri = async (id: number) => {
    const c = await istek('depo', 'GET', '/stok/isler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return islerCevabi.parse(c.govde).satirlar.find((x) => x.anahtar === `rafa:${String(id)}`);
  };
  const yerlestir = (id: number, hedefKonumId: number, miktar: number) => istek<HareketCevabi>('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: id, hedefKonumId, miktar: String(miktar) });
  const paylar = async (idler: readonly number[]) => (await o().vt.sorgu<{ e: number | null; m: string }>(
    'SELECT uretim_emri_id AS e, miktar::text AS m FROM stok_hareketi WHERE id = ANY($1::bigint[]) ORDER BY id', [idler])).map((h) => [h.e, Number(h.m)]);
  // Emrin bir yere yazılmış girişi: defter satırı ve bakiyesi.
  const emirGirisi = (emirId: number, g: { konumId: number; partiId: number; statuId?: number; kalite?: 'sartli'; miktar: number }) => o().vt.tx(async (db) => {
    const statuId = g.statuId ?? statu.get(10)!;
    await sorgular.hareketYaz(db, hareket({
      tur: 'giris', girisKaynagi: 'uretim', malzemeId: hm, miktar: String(g.miktar), kisiId: kisiler.get('yonetici')!, partiId: g.partiId, partiSecimi: 'kisi',
      hedefKonumId: g.konumId, hedefStatuId: statuId, ...(g.kalite === undefined ? {} : { hedefKaliteDurumu: g.kalite }), uretimEmriId: emirId,
    }));
    await bakiyeDegistir(db, { malzemeId: hm, konumId: g.konumId, partiId: g.partiId, statuId, kaliteDurumu: g.kalite ?? 'serbest', fark: BigInt(g.miktar) * 1000n });
  });
  const fasonGidis = (e: Emir, adet: number) =>
    istek<{ tasinamayan?: number | null }>('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.adimlar[1])}/fason-gidis`, { adet });

  interface Emir { id: number; adimlar: number[]; ist: { id: number; konum: number }; parti: number }
  // OP 10 torna, OP 20 fason, OP 90 depo istasyonunda (paketleme). Hammadde satın alma lotudur; OP 10'dan `adet` sağlam parça çıkar.
  async function emir(adet: number, ortak?: { ist: { id: number; konum: number; makine: number }; parti: number }): Promise<Emir & { ist: { id: number; konum: number; makine: number } }> {
    const ist = ortak?.ist ?? await istasyon('talasli');
    const son = await ekle('SELECT id FROM makine WHERE istasyon_id = $1', [depoIstasyonu]);
    const adim = (s: number, opNo: number, kaynak: IsEmriGirdisi['kaynak'], bilesenler: IsEmriGirdisi['bilesenler'] = []): IsEmriGirdisi => ({
      sira: s, opNo, ad: `Adım ${opNo}`, operasyonTipiId: tip, kaynak, bilesenler, ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1',
      terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const planlamaci = await kisi('planlama_proje');
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [urun]),
      isEmirleri: [adim(1, 10, { tur: 'makine', id: ist.makine }, [{ malzemeNo: hm, miktar: '1' }]), adim(2, 20, { tur: 'fason', id: firma }), adim(3, 90, { tur: 'makine', id: son })],
    }));
    if (ortak === undefined) {
      const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '30', konumId: ist.konum }] });
      assert.equal(mk.durum, 200, JSON.stringify(mk.govde));
    }
    const operator = await kisi('operator');
    await o().vt.tx((db) => emirBaslat(db, operator, id));
    await o().vt.tx((db) => emirSayim(db, operator, id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez' }));
    await o().vt.tx((db) => emirBitir(db, operator, id, undefined));
    const parti = ortak?.parti ?? (await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE konum_id = $1 AND statu_id = $2', [ist.konum, statu.get(10)]))!.p;
    return { id, adimlar: isEmriIdleri, ist, parti };
  }
  // OP 10 çıktısı kaynak konumdan depo istasyonuna gönderilir ve alınır; teslim no'su döner.
  async function teslimEt(e: Emir, miktar: number, hedefIstasyon = depoIstasyonu, kaynak = e.ist.konum): Promise<string> {
    const g = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar: String(miktar), statuId: statu.get(10), partiId: e.parti, kaynak: { konumId: kaynak }, hedef: { istasyonId: hedefIstasyon }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const al = await istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(miktar) });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    return g.govde.teslim.no;
  }

  before(async () => {
    ortam = await testVeritabaniKur('stok_rafa_depo_ist');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici', null);
    for (const rol of ['depo', 'operator', 'planlama_proje']) await giris(rol, rol);
    // Teslimi gönderen alamaz; alan ikinci bir yöneticidir.
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Alan', kullaniciAdi: 'alan', parola: PAROLA }));
    await giris('alan', null);
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.DEPOIST', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('DI-TIP', 'ORN tipi', 'TAL') RETURNING id");
    firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN Fason', 'tedarikci', $1, true) RETURNING id", [kisiler.get('yonetici')]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-DI-', 0) ON CONFLICT (onek) DO NOTHING");
    urun = await kart('mamul');
    await ortam.sahip.sorgu(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now())`, [urun, kisiler.get('yonetici')]);
    for (const op of [10, 20]) {
      statu.set(op, await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `orn-di-${op}`]));
    }
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === urun ? statu.get(g.opNo) ?? null : null));
    adimCiktisiCozucusuKaydet(async () => null);
    await malKabulAlaniCiz(ortam.vt);
    const d = await istasyon('depo');
    [depoIstasyonu, depoYeri] = [d.id, d.konum];
    digerDepo = await ekle("INSERT INTO stok_depo (kod, ad) VALUES ('ORNDP', 'ORN bölüm deposu') RETURNING id");
  });
  after(async () => {
    adimStatusuCozucusuKaydet(async () => null);
    adimCiktisiCozucusuKaydet(async () => null);
    await app?.close();
    await ortam?.kaldir();
  });

  test('kabul 1, 4: OP 10 çıktısı depo istasyonunda "Rafa yerleştir" işidir; statüsü ve emriyle başka deponun gözüne yerleşir, fasona raftan gider', async () => {
    hm = await kart('hammadde');
    const e = await emir(5);
    const no = await teslimEt(e, 5);
    const id = await bakiyeId(depoYeri);
    const satir = await rafaSatiri(id);
    assert.deepEqual([satir?.ozet, satir?.miktar, satir?.nereden, satir?.nereye], ['Rafa yerleştir', '5', `IST-${String(depoIstasyonu)}`, null]);
    assert.equal(satir?.aciklama, `${no} ile depoya teslim edildi. Göz önerisi yok; gözü seçin.`);
    const bilgi = rafaYerlestirCevabi.parse((await istek('depo', 'GET', `/stok/rafa-yerlestir/${String(id)}`)).govde);
    assert.deepEqual([bilgi.engel, bilgi.miktar], [null, '5']);

    const raf = await goz();
    assert.equal((await yerlestir(id, raf, 6)).govde.mesaj, 'Bu yerde bu lottan 5 var; fazlası yerleştirilmez.');
    const y = await yerlestir(id, raf, 5);
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    assert.deepEqual([await bakiye(depoYeri), await bakiye(raf), await bakiye(raf, null)], [0, 5, 0], 'statü korunur');
    assert.deepEqual(await paylar(y.govde.hareketIdler), [[e.id, 5]], 'hareket emri taşır');
    assert.equal(await rafaSatiri(id), undefined, 'yerleşen parça listeden düşer');
    assert.deepEqual((await o().vt.tx((db) => istasyonArtilari(db, [e.id]))).filter((x) => x.konumKod === `IST-${String(depoIstasyonu)}`), [], 'emrin depo istasyonunda kalanı yok');
    // Depoların Logo ambarı atanmamış ya da aynıysa Logo ambar fişi doğmaz.
    assert.equal((await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_malzeme_fisi_hareketi WHERE hareket_id = ANY($1::bigint[])', [y.govde.hareketIdler]))!.n, 0);
    // Üretim akışında parça raftaki yerinde görünür; istek statü taşımadığı için seçilmez.
    const nereden = await o().vt.tx((db) => adimNeredenYerleri(db, { isEmriId: e.adimlar[2]!, uretimEmriId: e.id, istasyonId: depoIstasyonu }, { malzemeId: hm, statuId: statu.get(10)! }));
    assert.deepEqual(nereden.map((x) => [x.konum.id, x.serbest, x.pasif]), [[raf, '5', DEPODAKI_ADIM_PARCASI]]);

    const g = await fasonGidis(e, 5);
    assert.deepEqual([g.durum, g.govde.tasinamayan], [200, 0], JSON.stringify(g.govde));
    const yolda = await ekle("SELECT id FROM stok_konum WHERE firma_id = $1 AND tur = 'yolda'", [firma]);
    assert.deepEqual([await bakiye(raf), await bakiye(yolda)], [0, 5], 'raftan firmaya');
  });

  test('kabul 2, 3: başka tip istasyon kaynak değil; karar bekleyen ve red bugünkü gibi yerleşmez; şartlı şartlı kalır; pasif depo istasyonu boşaltılır', async () => {
    hm = await kart('hammadde');
    const e = await emir(6);
    const uretimde = await bakiyeId(e.ist.konum);
    assert.equal(await rafaSatiri(uretimde), undefined, 'üretim istasyonundaki parça iş değil');
    const raf = await goz();
    const ret = await yerlestir(uretimde, raf, 1);
    assert.deepEqual([ret.durum, ret.govde.mesaj], [422, RAFA_KABULDE_DEGIL]);
    assert.equal(rafaYerlestirCevabi.parse((await istek('depo', 'GET', `/stok/rafa-yerlestir/${String(uretimde)}`)).govde).engel, RAFA_KABULDE_DEGIL);

    await teslimEt(e, 6);
    for (const [hedef, miktar] of [['karar_bekliyor', 1000n], ['red', 1000n], ['sartli', 1000n]] as const) {
      await o().vt.tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
        malzemeId: hm, konumId: depoYeri, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef, miktar, uretimEmriId: e.id, aciklama: 'ORN kalite',
      }));
    }
    for (const [kalite, mesaj] of [['karar_bekliyor', RAFA_KALITE_BEKLIYOR], ['red', RAFA_RED]] as const) {
      const id = await bakiyeId(depoYeri, kalite);
      assert.equal(await rafaSatiri(id), undefined, kalite);
      assert.deepEqual([(await yerlestir(id, raf, 1)).govde.mesaj, await bakiye(depoYeri, statu.get(10), kalite)], [mesaj, 1]);
    }
    await o().sahip.sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [depoIstasyonu]);
    try {
      const sartli = await bakiyeId(depoYeri, 'sartli');
      assert.equal((await rafaSatiri(sartli))?.durum, 'Şartlı');
      const y = await yerlestir(sartli, raf, 1);
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
      assert.deepEqual([await bakiye(raf, statu.get(10), 'sartli'), await paylar(y.govde.hareketIdler)], [1, [[e.id, 1]]]);
    } finally { await o().sahip.sorgu('UPDATE istasyon SET aktif = true WHERE id = $1', [depoIstasyonu]); }
    assert.equal((await istek('operator', 'POST', '/stok/rafa-yerlestir', { bakiyeId: await bakiyeId(depoYeri), hedefKonumId: raf, miktar: '1' })).durum, 403);
  });

  test('sıradaki adımı depo istasyonunda olan parça iş satırı olmaz, elle yerleşir; teslimsiz bakiye teslim yazmaz', async () => {
    hm = await kart('hammadde');
    const e = await emir(4);
    // OP 20'den dönmüş parça: sıradaki OP 90 depo istasyonundadır.
    await o().sahip.sorgu('UPDATE stok_bakiye SET statu_id = $2 WHERE konum_id = $1 AND statu_id = $3', [e.ist.konum, statu.get(20), statu.get(10)]);
    const g = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar: '4', statuId: statu.get(20), partiId: e.parti, kaynak: { konumId: e.ist.konum }, hedef: { istasyonId: depoIstasyonu }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '4' })).durum, 200);
    const id = await bakiyeId(depoYeri, 'serbest', statu.get(20));
    assert.equal(await rafaSatiri(id), undefined, 'paketlemeyi bekleyen parça');
    const raf = await goz();
    assert.equal((await yerlestir(id, raf, 4)).durum, 200, 'elle yerleştirme engellenmez');
    assert.equal(await bakiye(raf, statu.get(20)), 4);
    // Terminalin iş malzemeleri (toplu okuma) parçayı raftaki yerinde gösterir.
    const isler = await istek('yonetici', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(depoIstasyonu)}`);
    assert.equal(isler.durum, 200, JSON.stringify(isler.govde));
    const paketleme = isMalzemeleriCevabi.parse(isler.govde).isler.find((x) => x.uretimEmriId === e.id && x.opNo === 90);
    assert.deepEqual(paketleme?.malzemeler.filter((m) => m.tasinan).flatMap((m) => m.yerler.map((y) => [y.konumId, Number(y.miktar)])), [[raf, 4]]);

    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris, konuma_gelis) VALUES ($1, $2, $3, NULL, 2, now(), now())", [hm, depoYeri, e.parti]);
    const teslimsiz = await bakiyeId(depoYeri, 'serbest', null);
    assert.match((await rafaSatiri(teslimsiz))?.aciklama ?? '', /^Depo istasyonunda duruyor\./);
    assert.deepEqual(await paylar((await yerlestir(teslimsiz, raf, 2)).govde.hareketIdler), [[null, 2]], 'emri bilinmeyen parça emirsiz yazılır');
  });

  test('Risk K1, K2, K3: aynı lottaki iki emir netleriyle bölünür; geri alma bölmeyi aynalar; fason yalnız kendi emrinin payını alır', async () => {
    hm = await kart('hammadde');
    const a = await emir(5);
    const b = await emir(5, { ist: a.ist, parti: a.parti });
    await teslimEt(a, 5);
    await teslimEt(b, 5);
    // 4 adet emirsiz çıkmış: bakiye 6, netler 5 + 5.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 6 WHERE konum_id = $1 AND malzeme_id = $2', [depoYeri, hm]);
    const raf = await goz();
    const y = await yerlestir(await bakiyeId(depoYeri), raf, 6);
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    assert.deepEqual(await paylar(y.govde.hareketIdler), [[a.id, 5], [b.id, 1]], 'emirsiz pay yok, toplam 6');

    const rafNeti = async (e: number) => (await o().vt.tx((db) => sorgular.emrinDepodakiPaylari(db, hm, statu.get(10)!, e, { turler: ['raf_gozu'], istasyonlar: [depoIstasyonu], konumlar: [] }, 'serbest'))).map((x) => [x.konumId, Number(x.pay)]);
    assert.deepEqual([await rafNeti(a.id), await rafNeti(b.id)], [[[raf, 5]], [[raf, 1]]]);
    for (const h of y.govde.hareketIdler) assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {})).durum, 200);
    assert.deepEqual([await bakiye(depoYeri), await bakiye(raf)], [6, 0]);
    assert.deepEqual([await rafNeti(a.id), await rafNeti(b.id)], [[[depoYeri, 5]], [[depoYeri, 5]]], 'geri alma iki emrin netini de geri verir');

    const y2 = await yerlestir(await bakiyeId(depoYeri), raf, 6);
    // Rafa emri bilinmeyen 3 parça daha eklenir (aynı lot ve statü).
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 3 WHERE konum_id = $1 AND malzeme_id = $2', [raf, hm]);
    assert.deepEqual(await paylar(y2.govde.hareketIdler), [[a.id, 5], [b.id, 1]]);
    // B'nin 1'i istasyona dönmek üzere yolda: B'nin alınacak payı kalmaz, A'nınki ve emirsiz parça B'ye verilmez.
    const yolda = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar: '1', statuId: statu.get(10), partiId: a.parti, kaynak: { konumId: raf }, hedef: { istasyonId: a.ist.id }, uretimEmriId: b.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(yolda.durum, 200, JSON.stringify(yolda.govde));
    // Depo istasyonunda B'nin kayıtta görünen 4 neti vardır ama bakiyesi yoktur.
    const gb = await fasonGidis(b, 2);
    assert.deepEqual([gb.durum, gb.govde.tasinamayan, await bakiye(raf)], [200, 2, 9], JSON.stringify(gb.govde));
    const ga = await fasonGidis(a, 5);
    assert.deepEqual([ga.durum, ga.govde.tasinamayan, await bakiye(raf)], [200, 0, 4], JSON.stringify(ga.govde));
    // Teslim reddedilince B'nin 1'i yeniden kendi payıdır; rafta 4 dursa da ikinci gidiş yalnız onu alır.
    const red = await istek('alan', 'POST', `/stok/teslimler/${String(yolda.govde.teslim.id)}/reddet`, { surum: yolda.govde.teslim.surum, neden: 'ORN red' });
    assert.equal(red.durum, 200, JSON.stringify(red.govde));
    const gb2 = await fasonGidis(b, 2);
    assert.deepEqual([gb2.durum, gb2.govde.tasinamayan, await bakiye(raf)], [200, 1, 3], JSON.stringify(gb2.govde));
  });

  test('Risk K1: emrin payı yalnız yerleşen satırın kendisinden sayılır; başka konum, lot, statü ve kalitedeki emir harekete yazılmaz', async () => {
    hm = await kart('hammadde');
    const a = await emir(5);
    await teslimEt(a, 5);
    const satir = await bakiyeId(depoYeri);
    const raf = await goz();
    const baskaLot = await ekle("INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, 'ORN-DI-LOT-2') RETURNING id", [hm, kisiler.get('yonetici')]);
    // Dört ayrı emir, her biri yerleşecek satırdan tek alanla ayrılan bir yerde.
    const yerler = [
      { konumId: raf, partiId: a.parti }, { konumId: depoYeri, partiId: baskaLot },
      { konumId: depoYeri, partiId: a.parti, statuId: statu.get(20)! }, { konumId: depoYeri, partiId: a.parti, kalite: 'sartli' as const },
    ];
    for (const y of yerler) await emirGirisi((await emir(1, { ist: a.ist, parti: a.parti })).id, { ...y, miktar: 3 });
    // Satırda emri bilinmeyen 3 parça daha vardır: süzgeç kaçarsa bu 3'e başka yerdeki emir yazılır.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 8 WHERE id = $1', [satir]);
    const y = await yerlestir(satir, raf, 8);
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    assert.deepEqual(await paylar(y.govde.hareketIdler), [[a.id, 5], [null, 3]]);
  });

  test('Risk K2: fason emrin yalnız aynı statüdeki payını alır, önce serbest sonra şartlı; pay bakiyeyi aşmaz', async () => {
    hm = await kart('hammadde');
    const a = await emir(5);
    const b = await emir(5, { ist: a.ist, parti: a.parti });
    // A gözde 3 serbest, 2 şartlı ve 2 başka statüde; aynı satırda B'nin 5 serbesti durur (bakiye 8).
    await teslimEt(a, 5);
    await o().vt.tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
      malzemeId: hm, konumId: depoYeri, partiId: a.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: 2000n, uretimEmriId: a.id, aciklama: 'ORN kalite',
    }));
    const raf = await goz();
    assert.equal((await yerlestir(await bakiyeId(depoYeri), raf, 3)).durum, 200);
    assert.equal((await yerlestir(await bakiyeId(depoYeri, 'sartli'), raf, 2)).durum, 200);
    await emirGirisi(a.id, { konumId: raf, partiId: a.parti, statuId: statu.get(20)!, miktar: 2 });
    await teslimEt(b, 5);
    assert.equal((await yerlestir(await bakiyeId(depoYeri), raf, 5)).durum, 200);
    assert.equal(await bakiye(raf), 8);
    const ga = await fasonGidis(a, 5);
    assert.deepEqual([ga.durum, ga.govde.tasinamayan, await bakiye(raf), await bakiye(raf, statu.get(10), 'sartli')], [200, 0, 5, 0], JSON.stringify(ga.govde));
    // B'nin 5'inden 2'si emirsiz çıkmış: net 5, bakiye 3. Olandan fazlası alınmaz, bakiye eksiye düşmez.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 3 WHERE id = $1', [await bakiyeId(raf)]);
    const gb = await fasonGidis(b, 5);
    assert.deepEqual([gb.durum, gb.govde.tasinamayan, await bakiye(raf)], [200, 2, 0], JSON.stringify(gb.govde));
  });

  test('4865: aynı lotun satırlarında fasona yalnız emrin kendi payı gider; başka emrin şartlı ve serbest parçası kalır', async () => {
    hm = await kart('hammadde');
    const a = await emir(5);
    const b = await emir(5, { ist: a.ist, parti: a.parti });
    await teslimEt(a, 5);
    await o().vt.tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
      malzemeId: hm, konumId: depoYeri, partiId: a.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: 2000n, uretimEmriId: a.id, aciklama: 'ORN kalite',
    }));
    await teslimEt(b, 3); // Ötekileri talaşlı istasyonundadır.
    const kalan = async () => [await bakiye(depoYeri), await bakiye(depoYeri, statu.get(10), 'sartli')];
    const gb = await fasonGidis(b, 5);
    assert.deepEqual([gb.durum, gb.govde.tasinamayan, await kalan()], [200, 0, [3, 2]], JSON.stringify(gb.govde));
    const ga = await fasonGidis(a, 5);
    assert.deepEqual([ga.durum, ga.govde.tasinamayan, await kalan()], [200, 0, [0, 0]], JSON.stringify(ga.govde));
  });

  test('rafa konmadan depo istasyonundan da fasona gider; raftaki parça istasyona teslimle döner; farklı Logo ambarında tek ambar fişi', async () => {
    hm = await kart('hammadde');
    const e = await emir(5);
    await teslimEt(e, 5);
    const dogrudan = await fasonGidis(e, 2);
    assert.deepEqual([dogrudan.durum, dogrudan.govde.tasinamayan, await bakiye(depoYeri)], [200, 0, 3], JSON.stringify(dogrudan.govde));

    const raf = await goz();
    await o().sahip.sorgu("UPDATE stok_depo SET logo_ambar_no = CASE kod WHEN 'ANA' THEN 1 ELSE 7 END WHERE id = $1 OR kod = 'ANA'", [digerDepo]);
    let y: Cevap<HareketCevabi>;
    try { y = await yerlestir(await bakiyeId(depoYeri), raf, 3); } finally { await o().sahip.sorgu("UPDATE stok_depo SET logo_ambar_no = NULL WHERE id = $1 OR kod = 'ANA'", [digerDepo]); }
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    assert.deepEqual(await o().vt.sorgu(
      'SELECT f.tur, count(*)::int AS n FROM stok_malzeme_fisi_hareketi b JOIN stok_malzeme_fisi f ON f.id = b.fis_id WHERE b.hareket_id = ANY($1::bigint[]) GROUP BY 1', [y.govde.hareketIdler]), [{ tur: 'ambar', n: 1 }]);

    await teslimEt(e, 3, e.ist.id, raf);
    assert.deepEqual([await bakiye(raf), await bakiye(e.ist.konum)], [0, 3], 'statülü parça raftan istasyona gider');
  });
  test('4746: fasona gidecek parçanın yeri iki listede de aynıdır: istasyon, yoldaki teslim ve raf ayrı yazar, adetlerin yeri adımında görünür', async () => {
    hm = await kart('hammadde');
    const e = await emir(5);
    const kod = async (id: number) => (await o().vt.tek<{ kod: string }>('SELECT kod FROM stok_konum WHERE id = $1', [id]))!.kod;
    const [ist, depoKodu] = [await kod(e.ist.konum), await kod(depoYeri)];
    const oku = async () => {
      const depo = islerCevabi.parse((await istek('depo', 'GET', '/stok/isler')).govde).satirlar.find((x) => x.anahtar === `fasona:${String(e.adimlar[1])}`);
      const emirSatiri = uretimEmriIsleriCevabi.parse((await istek('depo', 'GET', '/stok/uretim-emri-isleri')).govde).satirlar.find((x) => x.emirId === e.id)!;
      const fasonAdimi = emirSatiri.operasyonlar.find((x) => x.opNo === 20)!;
      return { nereden: [depo?.nereden, fasonAdimi.isler[0]?.nereden], op10: emirSatiri.operasyonlar.find((x) => x.opNo === 10)!.konumlar, emir: emirSatiri.konumlar };
    };
    const ilk = await oku();
    assert.deepEqual([ilk.nereden, ilk.op10, ilk.emir], [[`${ist} 5`, `${ist} 5`], [{ yer: ist, adet: 5 }], [{ yer: ist, adet: 5 }]]);
    // Yoldaki teslim: parça hâlâ gönderenin yerindedir, gideceği yer yanında yazar.
    const g = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar: '3', statuId: statu.get(10), partiId: e.parti, kaynak: { konumId: e.ist.konum }, hedef: { istasyonId: depoIstasyonu }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual((await oku()).nereden, [`${ist} 2 · ${ist} › ${depoKodu} 3`, `${ist} 2 · ${ist} › ${depoKodu} 3`]);
    assert.equal((await istek('alan', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '3' })).durum, 200);
    const raf = await goz();
    assert.equal((await yerlestir(await bakiyeId(depoYeri), raf, 3)).durum, 200);
    const rafKodu = await kod(raf);
    const son = await oku();
    assert.deepEqual(son.nereden, [`${ist} 2 · ${rafKodu} 3`, `${ist} 2 · ${rafKodu} 3`]);
    assert.deepEqual(son.op10, [{ yer: ist, adet: 2 }, { yer: rafKodu, adet: 3 }]);
  });
});
