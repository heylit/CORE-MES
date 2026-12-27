import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { kmGirisBekleyenCevabi, kmGirisCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmGirisKaydi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { AyarlarCevabi, DosyalarCevabi, KlasorlerCevabi, YetkiCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { malKabulCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { gkkOrtakDosyayaYaz } from '../kalite-merkezi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { gkkUreticiKaydet } from './disari.ts';
import { GKK_DUZEYLERI, KAYIT_ILETILERI } from './kurallar.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';

// 4589 b: GKK kaydedilince dolu GKK formu Ortak Dosyalar "Giriş kontrolü (GKK) > yyyy-aa" klasörüne yazılır; kararla aynı dosyanın
// ikinci sürümü olur, ay GKK'nın ilk kayıt ayıdır. Kök özel düzeylidir (karar 2). Yazma hatası GKK'yı durdurmaz, açılamayan
// listesine düşer; Yeniden dene formu GKK kaydından üretir.
describe('4589 GKK formu Ortak Dosyalar klasörü (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sira = 0;
  const cerezler = new Map<string, string>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function giris(kullaniciAdi: string): Promise<void> {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    cerezler.set(kullaniciAdi, String(r.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function kisi(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol!.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu!.id);
    });
    await giris(kullaniciAdi);
  }

  const istek = (ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown) => app.inject({
    method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
    ...(govde === undefined ? {} : { payload: govde as object }),
  });

  async function bekleyenGkk(): Promise<KmGirisKaydi> {
    sira += 1;
    const no = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, gkk_gerekli)
       VALUES ($1, 'hammadde', 'GKK-KLS-', $2, 'aktif', $3, $4, $4, true) RETURNING no`,
      [`gkk-kls-${sira}`, sira, JSON.stringify({ id: `gkk-kls-${sira}`, com: { ad: `Deneme hammadde ${sira}` } }), yoneticiId],
    ))!.no;
    const r = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', aciklama: 'ORN deneme', satirlar: [{ malzemeId: no, miktar: '5' }] });
    assert.equal(r.statusCode, 200, r.body);
    const mk = malKabulCevabi.parse(r.json()).belge.no;
    const b = await istek('kaliteci', 'GET', '/kalite-merkezi/giris/bekleyenler');
    const k = kmGirisBekleyenCevabi.parse(b.json()).kayitlar.find((x) => x.malKabulNo === mk);
    assert.ok(k, 'GKK satırı bekleyenlerde');
    return k;
  }

  const gkk = async (id: number, kabul: string, hatali: string): Promise<string> => {
    const r = await istek('kaliteci', 'POST', `/kalite-merkezi/giris/${String(id)}/gkk`, { kabul, hatali });
    assert.equal(r.statusCode, 200, r.body);
    const no = kmGirisCevabi.parse(r.json()).kayit.gkkNo;
    assert.ok(no);
    return no;
  };
  const karar = (id: number) => istek('kaliteci', 'POST', `/kalite-merkezi/giris/${String(id)}/karar`,
    { karar: 'red', ncrKimlik: `ncr-kls-${String(id)}`, ncrNo: `NCR-KLS-${String(id)}`, ciddiyet: 'Majör' });

  const kok = () => o().sahip.tek<{ id: number; ad: string; ozel_yetki: boolean }>("SELECT id, ad, ozel_yetki FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'kalite-gkk-kok'");
  const ayKlasoru = (anahtar: number) => o().sahip.tek<{ id: number; ad: string; ust_id: number }>(
    "SELECT id, ad, ust_id FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'kalite-gkk-ay' AND kaynak_id = $1", [anahtar]);
  const dosyalar = (klasorId: number) => o().sahip.sorgu<{ ad: string; surum: number }>(
    `SELECT d.ad, (SELECT count(*)::int FROM ortak_dosyalar_surum s WHERE s.dosya_id = d.id) AS surum FROM ortak_dosyalar_dosya d WHERE d.klasor_id = $1 ORDER BY d.ad`,
    [klasorId]);
  // Klasör ayı GKK kaydının kendi zamanından (tesis saati) okunur: test saate bağlı değildir.
  const gkkAyi = async (girisId: number): Promise<number> => Number((await o().sahip.tek<{ a: string }>(
    "SELECT to_char(zaman AT TIME ZONE 'Europe/Istanbul', 'YYYYMM') AS a FROM kalite_merkezi_giris_karari WHERE mal_kabul_satiri_id = $1 AND asama = 'gkk'", [girisId]))?.a);

  before(async () => {
    ortam = await testVeritabaniKur('km_gkk_klasoru');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    gkkUreticiKaydet(async (...a: Parameters<typeof gkkOrtakDosyayaYaz>) => { await gkkOrtakDosyayaYaz(...a); });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('kaliteci', 'kalite');
    await kisi('vardiya', 'vardiya_sorumlusu');
    await kisi('planlama', 'planlama_proje');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('GKK-KLS-', 0) ON CONFLICT (onek) DO NOTHING");
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-KLS', 'karantina' FROM stok_depo WHERE kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = 'KRN-KLS')");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { gkkUreticiKaydet(null); await app?.close(); await ortam?.kaldir(); });

  test('göç: kök kimliksiz, ay kaynak_id ister; açılamayan kalite-gkk mal kabul satırıyla', async () => {
    const ekle = (tur: string, kaynakId: number | null, ad: string) => o().sahip.sorgu(
      `INSERT INTO ortak_dosyalar_klasor (ust_id, ad, ad_anahtari, ozel_yetki, olusturan_kisi_id, kaynak_tur, kaynak_id) VALUES (NULL, $3, lower($3), true, $1, $2, $4)`,
      [yoneticiId, tur, ad, kaynakId]);
    await assert.rejects(ekle('kalite-gkk-kok', 5, 'ORN k1'), /ortak_dosyalar_klasor_kaynak_butun/);
    await assert.rejects(ekle('kalite-gkk-ay', null, 'ORN k2'), /ortak_dosyalar_klasor_kaynak_butun/);
    await assert.rejects(o().sahip.sorgu(
      "INSERT INTO ortak_dosyalar_acilamayan (kaynak_tur, kaynak_id, neden, zincir, kisi_id) VALUES ('kalite-gkk', NULL, 'x', '{}', $1)", [yoneticiId],
    ), /ortak_dosyalar_acilamayan_kaynak_butun/);
  });

  test('yazma reddedilirse GKK sürer, açılamayan satırı; Yeniden dene formu GKK kaydından üretir', async () => {
    const elle = await istek('yonetici', 'POST', '/ortak-dosyalar/klasorler', { ustId: null, ad: 'GİRİŞ KONTROLÜ (GKK)' });
    assert.equal(elle.statusCode, 200, elle.body);
    const k = await bekleyenGkk();
    const no = await gkk(k.malKabulSatirId, '5', '0');
    assert.equal(await kok(), null);
    const a = (await istek('yonetici', 'GET', '/ortak-dosyalar/ayarlar')).json<AyarlarCevabi>();
    const satir = a.acilamayan.find((x) => x.tur === 'kalite-gkk' && x.id === k.malKabulSatirId);
    assert.equal(satir?.etiket, `GKK ${no}`);
    assert.match(satir?.neden ?? '', new RegExp(KAYIT_ILETILERI.gkkKokAdiDolu.slice(0, 20)));
    await o().sahip.sorgu("UPDATE ortak_dosyalar_klasor SET ad = 'Eski GKK', ad_anahtari = 'eski gkk' WHERE id = $1", [elle.json<{ id: number }>().id]);
    const yol = `/ortak-dosyalar/ayarlar/acilamayan/kalite-gkk/${String(k.malKabulSatirId)}/yeniden-dene`;
    assert.equal((await istek('kaliteci', 'POST', yol)).statusCode, 403);
    const dene = await istek('yonetici', 'POST', yol);
    assert.equal(dene.statusCode, 200, dene.body);
    assert.ok(!dene.json<AyarlarCevabi>().acilamayan.some((x) => x.tur === 'kalite-gkk'));
    const ay = await ayKlasoru(await gkkAyi(k.malKabulSatirId));
    assert.deepEqual(await dosyalar(ay?.id ?? 0), [{ ad: `${no}.pdf`, surum: 1 }]);
  });

  test('GKK kabul: kök özel düzeyli, ay klasörü yyyy-aa, dosya adı yalnız GKK no; karar aynı dosyanın ikinci sürümü', async () => {
    const k = await bekleyenGkk();
    const no = await gkk(k.malKabulSatirId, '3', '2');
    const kk = await kok();
    assert.deepEqual([kk?.ad, kk?.ozel_yetki], ['Giriş kontrolü (GKK)', true]);
    const anahtar = await gkkAyi(k.malKabulSatirId);
    const ay = await ayKlasoru(anahtar);
    assert.deepEqual([ay?.ad, ay?.ust_id], [`${String(Math.floor(anahtar / 100))}-${String(anahtar % 100).padStart(2, '0')}`, kk?.id]);
    assert.ok((await dosyalar(ay?.id ?? 0)).some((d) => d.ad === `${no}.pdf` && d.surum === 1));
    assert.ok(!(await dosyalar(ay?.id ?? 0)).some((d) => /Deneme/.test(d.ad)), 'dosya adında malzeme adı yok');
    const y = (await istek('yonetici', 'GET', `/ortak-dosyalar/klasorler/${String(kk?.id ?? 0)}/yetki`)).json<YetkiCevabi>();
    const kodlar = new Map((await o().sahip.sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')).map((r) => [r.id, r.kod]));
    const yerel = Object.fromEntries(Object.entries(GKK_DUZEYLERI).filter(([kod]) => [...kodlar.values()].includes(kod)));
    assert.deepEqual(Object.fromEntries(y.satirlar.map((s) => [kodlar.get(s.rolId), s.duzey])), yerel);
    const r = await karar(k.malKabulSatirId);
    assert.equal(r.statusCode, 200, r.body);
    assert.ok((await dosyalar(ay?.id ?? 0)).some((d) => d.ad === `${no}.pdf` && d.surum === 2), 'karar ikinci sürüm');
  });

  test('karar ertesi aya düşse de ikinci sürüm GKK\'nın ilk kayıt ayındaki klasörde', async () => {
    const k = await bekleyenGkk();
    const no = await gkk(k.malKabulSatirId, '4', '1');
    // Tablo yalnız eklemelidir; ilk kayıt zamanı yalnız bu test için eski aya alınır.
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE kalite_merkezi_giris_karari DISABLE TRIGGER USER');
      await db.sorgu("UPDATE kalite_merkezi_giris_karari SET zaman = '2099-01-31 22:30:00+00' WHERE mal_kabul_satiri_id = $1 AND asama = 'gkk'", [k.malKabulSatirId]);
      await db.sorgu('ALTER TABLE kalite_merkezi_giris_karari ENABLE TRIGGER USER');
    });
    assert.equal((await karar(k.malKabulSatirId)).statusCode, 200);
    const ay = await ayKlasoru(209902);
    assert.equal(ay?.ad, '2099-02', 'tesis saatiyle 1 Şubat');
    assert.deepEqual(await dosyalar(ay?.id ?? 0), [{ ad: `${no}.pdf`, surum: 1 }]);
  });

  test('görünürlük: kalite yönetir, planlama görür; satırı olmayan rol klasörü görmez, doğrudan adres 404', async () => {
    const ay = await o().sahip.tek<{ id: number }>("SELECT id FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'kalite-gkk-ay' ORDER BY kaynak_id LIMIT 1");
    const yol = `/ortak-dosyalar/klasorler/${String(ay?.id ?? 0)}/dosyalar`;
    for (const [kisiAdi, duzey] of [['kaliteci', 'yonetir'], ['planlama', 'gorur'], ['yonetici', 'yonetir']] as const) {
      const c = await istek(kisiAdi, 'GET', yol);
      assert.equal(c.statusCode, 200, c.body);
      assert.equal(c.json<DosyalarCevabi>().klasor.duzey, duzey);
    }
    assert.equal((await istek('vardiya', 'GET', yol)).statusCode, 404);
    const liste = await istek('vardiya', 'GET', '/ortak-dosyalar/klasorler');
    assert.ok(!(liste.json<KlasorlerCevabi>().klasorler).some((x) => x.kaynak?.tur === 'kalite-gkk-kok' || x.kaynak?.tur === 'kalite-gkk-ay'));
  });
});
