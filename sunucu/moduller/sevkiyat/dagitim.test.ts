import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { serbestBirakCevabi, tumIslerCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { PartilereDagitCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { emirBittiYansit, emirDagitildiYansit } from './disari.ts';
import { planaAl } from './plana-al.ts';
import { ANA_KALEMI_ACIK, UST_KAYIT_KALEMI, UST_KAYIT_PARTISIZ, ustKayitBirakildi } from './kurallar.ts';

// 4389: serbest bırakılmış emir partilere dağıtılınca ürün kalemi partilere geçer; üst kayıt sevkiyat adayı olmaz, bırakılırsa partileri
// bırakılır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const GEREKCE = 'Deneme erken çıkış gerekçesi';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Kalem {
  id: number; emir: number; adet: string | null; istenen: string | null; serbest: string | null; tasima: string | null; erken: string | null;
  yer: string | null; yazan: number | null; kaldirildi: string | null; kaldiran: number | null;
}

describe('4389 dağıtımda sevk kalemi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
  let tipId = 0;
  let projeId = 0;
  let urunNo = 0;
  let rev = 0;
  let sayac = 0;
  let cerez = '';

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function makine(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`SDM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, 'talasli') RETURNING id", [`SDI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SDMK${sayac}`, 'Tezgah', ist]))!.id;
  }
  const ac = async (adet: number): Promise<number> => {
    const makineler = [await makine(), await makine()];
    return (await o().vt.tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: urunNo, adet, teslim: '2031-06-30', kaynakRotaRevizyonId: rev, projeId,
      isEmirleri: makineler.map((m, i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `Adım ${i + 1}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: m }, ayarSuresiDk: '10', birimSureDk: '1.5',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [],
      })),
    }))).uretimEmriId;
  };
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  const dagit = async (id: number, adetler: readonly number[]): Promise<number[]> => {
    const c = await istek<PartilereDagitCevabi>('POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: await surum(id), partiler: adetler.map((adet) => ({ adet })) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return [...c.govde.altEmirIdleri].sort((a, b) => a - b);
  };
  const birak = (anahtarlar: string[]) => istek<unknown>('POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar, tasima: 'biz', erkenGerekce: GEREKCE });
  const kalemler = (emir: number): Promise<Kalem[]> => o().sahip.sorgu<Kalem>(
    `SELECT id, uretim_emri_id AS emir, adet::text AS adet, istenen_tarih::text AS istenen, serbest_zamani::text AS serbest, tasima, erken_gerekce AS erken,
            son_yazan_yer AS yer, son_yazan_kisi_id AS yazan, kaldirildi::text AS kaldirildi, kaldiran_kisi_id AS kaldiran
       FROM sevkiyat_bekleyen WHERE kaynak = 'urun' AND uretim_emri_id = $1 ORDER BY id`, [emir]);
  const tumIsler = async () => {
    const c = await istek<unknown>('GET', '/sevkiyat/tum-isler?baslangic=2020-01-01&bitis=2031-12-31');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return tumIslerCevabi.parse(c.govde).satirlar;
  };

  before(async () => {
    ortam = await testVeritabaniKur('sevkiyat_dagitim');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, id)))!;
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez = String(giris.headers['set-cookie']).split(';')[0] ?? '';
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('SD.DAG', 'Deneme proje', $1) RETURNING id", [id]))!.id;
    await ortam.sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT k.id, i.id FROM kisi k CROSS JOIN istasyon i ON CONFLICT DO NOTHING');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('SD-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SD-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sd-dnm-1', 'mamul', 'SD-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sd-dnm-1', com: { ad: 'Deneme mamul' } }), id]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, id]))!.id;
  });
  after(async () => {
    await ortam?.kaldir();
  });

  test('T1, T5: serbest bırakılmış emir dağıtılınca kalem partilere geçer (serbest, taşıma, erken kopya; gün boş), ana kalemi kaldırılır; parti bitince dolar', async () => {
    const ana = await ac(100);
    const c = await birak([`urun:${ana}`]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [kaynak] = await kalemler(ana);
    assert.ok(kaynak?.serbest !== null && kaynak?.adet === null);
    const partiler = await dagit(ana, [60, 40]);
    const [anaKalemi] = await kalemler(ana);
    assert.ok(anaKalemi?.kaldirildi !== null, 'üst kaydın kalemi kaldırıldı');
    assert.equal(anaKalemi?.kaldiran, yonetici.id);
    for (const p of partiler) {
      const ks = await kalemler(p);
      assert.equal(ks.length, 1, `parti ${String(p)} tek kök kalem`);
      assert.deepEqual(
        { ...ks[0], id: 0, emir: 0 },
        { id: 0, emir: 0, adet: null, istenen: null, serbest: kaynak!.serbest, tasima: 'biz', erken: GEREKCE, yer: 'otomatik', yazan: yonetici.id, kaldirildi: null, kaldiran: null },
      );
    }
    await o().vt.tx((db) => emirBittiYansit(db, { uretimEmriId: partiler[0]!, saglamAdet: 58, kisiId: yonetici.id }));
    const [dolan] = await kalemler(partiler[0]!);
    assert.deepEqual([dolan?.adet, dolan?.istenen], ['58.0000', '2031-06-30'], 'parti bitince adet ve partinin teslim günü yazılır');
  });

  test('T2: sayılmış adetle üretmeye devam eden ananın kalemi kalır, partiler kopya alır', async () => {
    const ana = await ac(30);
    const parti = await ac(10);
    assert.equal((await birak([`urun:${ana}`])).durum, 200);
    await o().vt.tx((db) => emirDagitildiYansit(db, { uretimEmriId: ana, ustKayit: false, partiler: [{ emirId: parti, adet: 10 }], kisiId: yonetici.id }));
    assert.equal((await kalemler(ana))[0]?.kaldirildi, null, 'ana kalemi açık');
    const [p] = await kalemler(parti);
    assert.equal(p?.erken, GEREKCE);
  });

  test('5192: kolu dönmüş ananın kalemi kalır, partiler kopya alır; kalemlerin toplamı işin adedidir', async () => {
    const ana = await ac(5);
    assert.equal((await birak([`urun:${ana}`])).durum, 200);
    const b = await istek<{ altEmirId: number }>('POST', `/adimli-emirler/${ana}/bol`, { adimSira: 1, adet: 1, birlesmeOpNo: 20, surum: await surum(ana) });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 1 WHERE uretim_emri_id = $1", [b.govde.altEmirId]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), birlestigi_emir_id = $2 WHERE id = $1", [b.govde.altEmirId, ana]);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = adet + 1 WHERE id = $1', [ana]);
    const partiler = await dagit(ana, [3, 1]);
    const isler = [[ana, 1], [partiler[0]!, 3], [partiler[1]!, 1]] as const;
    for (const [e, n] of isler) await o().vt.tx((db) => emirBittiYansit(db, { uretimEmriId: e, saglamAdet: n, kisiId: yonetici.id }));
    assert.deepEqual((await Promise.all(isler.map(([e]) => kalemler(e)))).flat().map((k) => [Number(k.adet), k.kaldirildi]), [[1, null], [3, null], [1, null]]);
  });

  test('T3: depodan çıkmış kalem taşınmaz, partilerde kalem açılmaz; Tüm işler ve parti bırakma uyarır', async () => {
    const ana = await ac(20);
    assert.equal((await birak([`urun:${ana}`])).durum, 200);
    const [kaynak] = await kalemler(ana);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET depo_zamani = now(), depo_kisi_id = $2 WHERE id = $1', [kaynak!.id, yonetici.id]);
    const partiler = await dagit(ana, [10, 10]);
    assert.equal((await kalemler(ana))[0]?.kaldirildi, null, 'çıkmış kalem anada kalır');
    for (const p of partiler) assert.deepEqual(await kalemler(p), [], 'partiye kopya yok (çift sevk olmasın)');
    const liste = await tumIsler();
    assert.equal(liste.find((r) => r.kalemId === kaynak!.id)?.ilerleme, UST_KAYIT_KALEMI);
    assert.equal(liste.find((r) => r.anahtar === `urun:${partiler[0]!}`)?.ilerleme, ANA_KALEMI_ACIK);
    const c = await birak([`urun:${partiler[0]!}`]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(serbestBirakCevabi.parse(c.govde).uyarilar, [ANA_KALEMI_ACIK]);
    await o().vt.tx((db) => emirBittiYansit(db, { uretimEmriId: partiler[1]!, saglamAdet: 10, kisiId: yonetici.id }));
    const [biten] = await kalemler(partiler[1]!);
    assert.equal((await tumIsler()).find((r) => r.kalemId === biten!.id)?.ilerleme, ANA_KALEMI_ACIK, 'Risk k1: biten partinin kalemi de uyarır');
  });

  test('T3b: iptal edilmemiş işteki kalem taşınmaz; iptal edilen işte kalan geçmiş kayıt taşımayı durdurmaz', async () => {
    const nokta = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, adres) VALUES ('Deneme Noktası', 'musteri', 39.9, 32.75, 'Deneme Cad. 1') RETURNING id"))!.id;
    const isAc = async (iptal: boolean) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, durum, iptal_edildi)
       VALUES ('2031-06-01', '2031-06-01', 'teslimat', $1, 10, 1, 'havuzda', $2) RETURNING id`, [nokta, iptal ? '2031-06-01T10:00:00+03:00' : null]))!.id;
    const isteki = await ac(20);
    assert.equal((await birak([`urun:${isteki}`])).durum, 200);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $2 WHERE id = $1', [(await kalemler(isteki))[0]!.id, await isAc(false)]);
    const partiler = await dagit(isteki, [10, 10]);
    assert.equal((await kalemler(isteki))[0]?.kaldirildi, null, 'işteki kalem anada kalır');
    for (const p of partiler) assert.deepEqual(await kalemler(p), [], 'partiye kopya yok');

    const iptalli = await ac(20);
    assert.equal((await birak([`urun:${iptalli}`])).durum, 200);
    const kok = (await kalemler(iptalli))[0]!;
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $2 WHERE id = $1', [kok.id, await isAc(true)]);
    await o().sahip.sorgu(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, malzeme_no, ust_bekleyen_id, serbest_zamani, tasima, erken_zamani, erken_kisi_id, erken_gerekce)
       SELECT kaynak, yon, uretim_emri_id, malzeme_no, id, serbest_zamani, tasima, erken_zamani, erken_kisi_id, erken_gerekce FROM sevkiyat_bekleyen WHERE id = $1`, [kok.id]);
    const iptalliPartiler = await dagit(iptalli, [10, 10]);
    for (const p of iptalliPartiler) assert.equal((await kalemler(p)).length, 1, 'açık kopya partilere geçti');
  });

  test('T7b: iç içe üst kayıt bırakılınca alt partileri bırakılır; Plana al cevabı da uyarıyı taşır', async () => {
    const ana = await ac(8);
    const [p1, p2] = await dagit(ana, [4, 4]);
    const altlar = await dagit(p1!, [2, 2]);
    const no = async (id: number) => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const c = await birak([`urun:${ana}`]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(serbestBirakCevabi.parse(c.govde).uyarilar, [ustKayitBirakildi(await no(p1!)), ustKayitBirakildi(await no(ana))]);
    assert.deepEqual(await kalemler(p1!), [], 'iç üst kayda kalem açılmaz');
    for (const e of [p2!, ...altlar]) assert.equal((await kalemler(e)).length, 1, `emir ${String(e)} bırakıldı`);

    const ikinci = await ac(6);
    await dagit(ikinci, [3, 3]);
    const yazan = { kisiId: yonetici.id, yetkili: () => true };
    const cevap = await o().vt.tx((db) => planaAl(db, yazan, { anahtarlar: [`urun:${ikinci}`], tarih: '2031-06-02', erkenGerekce: GEREKCE }, '2031-06-01'));
    assert.ok(cevap.uyarilar?.includes(ustKayitBirakildi(await no(ikinci))), JSON.stringify(cevap));
  });

  test('T4, T6: bırakılmamış emir dağıtılınca kalem açılmaz; Tüm işler adaylarında üst kayıt yok, partileri var', async () => {
    const ana = await ac(12);
    const partiler = await dagit(ana, [6, 6]);
    for (const e of [ana, ...partiler]) assert.deepEqual(await kalemler(e), []);
    const anahtarlar = new Set((await tumIsler()).map((r) => r.anahtar));
    assert.equal(anahtarlar.has(`urun:${ana}`), false, 'üst kayıt aday değil');
    for (const p of partiler) assert.ok(anahtarlar.has(`urun:${p}`), `parti ${String(p)} aday`);
  });

  test('T7: üst kaydı serbest bırakmak partilerini bırakır ve uyarır; bırakılacak parti kalmayınca 409', async () => {
    const ana = await ac(8);
    const partiler = await dagit(ana, [4, 4]);
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [ana]))!.no;
    const c = await birak([`urun:${ana}`]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const cevap = serbestBirakCevabi.parse(c.govde);
    assert.equal(cevap.kalemIdleri.length, 2);
    assert.deepEqual(cevap.uyarilar, [ustKayitBirakildi(no)]);
    assert.deepEqual(await kalemler(ana), [], 'üst kayda kalem açılmaz');
    for (const p of partiler) assert.equal((await kalemler(p)).length, 1);
    const tekrar = await birak([`urun:${ana}`]);
    assert.equal(tekrar.durum, 409, JSON.stringify(tekrar.govde));
    assert.equal((tekrar.govde as { mesaj?: string }).mesaj, UST_KAYIT_PARTISIZ);
  });
});
