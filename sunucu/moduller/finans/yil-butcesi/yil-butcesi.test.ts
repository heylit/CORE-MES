import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { Db } from '#cekirdek/db.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { GecerliButce, YilButcesiCevabi, YilButcesiOlayi, YilButcesiTuru } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { aktar, baslangiciIlerlet, birimCozucusuKaydet, degisiklikAc, durumDegistir, eskidenDoldur, gecerliButce, hucreleriYaz, yilButcesi, yilButcesiAc, yilinAlimButcesi } from './servis.ts';

// Kişiler, departmanlar ve tutarlar uydurmadır.
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('4947 madde 22: yıllık bütçe girişi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let birim = 0;
  const cerez = new Map<string, string>();
  const vt = (): TestVeritabani['vt'] => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam.vt; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const c = await app.inject({ method: yontem, url: `/api/finans${yol}`, headers: { cookie: cerez.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) }, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, `${c.durum} ${JSON.stringify(c.govde)}`); return c.govde; };
  const oku = async (yil: number, kim = 'giren') => tamam(await istek<YilButcesiCevabi>(kim, 'GET', `/yil-butcesi?yil=${yil}`));
  const yaz = (yol: string, govde: unknown, kim = 'giren') => istek<{ id: number; surum: number }>(kim, 'POST', `/yil-butcesi${yol}`, govde);
  const h = (kalem: string, ay: number, tutar: number | null) => ({ kalem, ay, tutar });
  let yil = 2030;
  const ac = async () => tamam(await yaz('/ac', { yil: (yil += 1) }));

  async function girisliKisi(kullaniciAdi: string, islemler: string[]): Promise<void> {
    const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${kullaniciAdi}`]);
    const yr = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yr) throw new Error('rol');
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, i]);
    await vt().tx(async (db) => { const k = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }); await rolAta(db, yoneticiId, k, rol.id); await rolAl(db, yoneticiId, k, yr.id); });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    cerez.set(kullaniciAdi, String(c.headers['set-cookie']).split(';')[0] ?? '');
  }

  before(async () => {
    ortam = await testVeritabaniKur('yil_butcesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await girisliKisi('giren', ['sayfa.finans', 'finans.butce-yaz']);
    await girisliKisi('onaylayan', ['sayfa.finans', 'finans.butce-onayla']);
    await girisliKisi('okuyan', ['sayfa.finans', 'finans.oku', 'finans.onay', 'finans.yaz']);
    birim = (await vt().tek<{ no: number }>("INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('orn-1', 'Deneme Birim', $1, $1) RETURNING no", [yoneticiId]))!.no;
    birimCozucusuKaydet((db) => db.sorgu('SELECT no, ad FROM ik_departman WHERE NOT iptal ORDER BY no'));
  });
  after(async () => { birimCozucusuKaydet(null); await ortam?.kaldir(); });

  test('bütçeyi yalnız giren ve onaylayan görür; yazmayı giren, geri göndermeyi onaylayan yapar', async () => {
    const b = await ac();
    assert.equal((await istek('okuyan', 'GET', `/yil-butcesi?yil=${yil}`)).durum, 403, 'finans.oku bütçeyi göstermez');
    assert.equal((await oku(yil, 'onaylayan')).butce?.id, b.id);
    for (const [yol, govde] of [['/ac', { yil: 2090 }], [`/${b.id}/tutarlar`, { surum: 1, birimNo: null, hucreler: [h('gelir', 1, 5)] }], [`/${b.id}/eskiden-doldur`, { surum: 1 }], [`/${b.id}/gonder`, { surum: 1 }], [`/${b.id}/geri-cek`, { surum: 1 }]] as const) {
      assert.equal((await yaz(yol, govde, 'onaylayan')).durum, 403, yol);
    }
    assert.equal((await yaz(`/${b.id}/geri-gonder`, { surum: 1, neden: 'deneme' })).durum, 403);
  });

  test('cevabı yolda kalan kayıt aynı kimlikle yinelenince bir kez yazar, kişi eski sürüm uyarısı görmez', async () => {
    const kimlik = randomUUID(), b = await ac();
    const gonder = () => istek<{ id: number; surum: number }>('giren', 'POST', `/yil-butcesi/${b.id}/tutarlar`, { surum: b.surum, birimNo: null, hucreler: [h('egitim', 1, 5)] }, kimlik);
    const [ilk, ikinci] = [tamam(await gonder()), tamam(await gonder())];
    assert.deepEqual(ikinci, ilk);
    assert.equal((await oku(yil)).butce?.surum, ilk.surum, 'ikinci istek yeniden yazmaz');
  });

  test('sıfır ile boş ayrıdır; birim ile şirket geneli karışmaz; boşaltılan hücrenin satırı kalmaz', async () => {
    const b = await ac();
    assert.deepEqual((await oku(yil)).butce?.hucreler, []);
    let s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: b.surum, birimNo: null, hucreler: [h('personel', 1, 100.5), h('personel', 2, 0), h('gelir', 12, 9)] }));
    s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: birim, hucreler: [h('personel', 1, 40)] }));
    s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: null, hucreler: [h('personel', 1, 101), h('gelir', 12, null)] }));
    assert.deepEqual((await oku(yil)).butce?.hucreler, [
      { birimNo: null, kalem: 'personel', ay: 1, tutar: '101.00' }, { birimNo: null, kalem: 'personel', ay: 2, tutar: '0.00' }, { birimNo: birim, kalem: 'personel', ay: 1, tutar: '40.00' },
    ]);
    const birimsiz = tamam(await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: null, hucreler: [h('personel', 1, null)] }));
    assert.deepEqual((await oku(yil)).butce?.hucreler.filter((x) => x.ay === 1), [{ birimNo: birim, kalem: 'personel', ay: 1, tutar: '40.00' }], 'şirket genelini boşaltmak birimin tutarını silmez');
    s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: birimsiz.surum, birimNo: null, hucreler: [h('personel', 1, 101)] }));
    s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: birim, hucreler: [h('personel', 1, null)] }));
    assert.deepEqual((await oku(yil)).butce?.hucreler.filter((x) => x.ay === 1), [{ birimNo: null, kalem: 'personel', ay: 1, tutar: '101.00' }], 'birimi boşaltmak şirket genelini silmez');
    assert.equal((await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: null, hucreler: [h('gelir', 1, 1), h('gelir', 1, 2)] })).durum, 400);
    assert.equal((await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: null, hucreler: [h('gelir', 1, -1)] })).durum, 400);
    assert.equal((await yaz(`/${b.id}/tutarlar`, { surum: s.surum - 1, birimNo: null, hucreler: [h('gelir', 1, 1)] })).durum, 409, 'eski sürüm başkasının girdiğini ezmez');
  });

  test('yılın bütçesi bir kez açılır; aynı anda iki istekten biri geçer', async () => {
    yil += 1;
    const c = await Promise.all([1, 2].map(() => yaz('/ac', { yil })));
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409]);
    assert.equal((await yaz('/ac', { yil: 2026 })).durum, 400, '2026 eski kayıtla kapanır');
  });

  test('gönderilen bütçe kilitlidir (veritabanında da); geri çekilince ve geri gönderilince açılır, nedenler okunur', async () => {
    const b = await ac();
    assert.equal((await yaz(`/${b.id}/gonder`, { surum: b.surum })).durum, 422, 'boş bütçe');
    let s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: b.surum, birimNo: null, hucreler: [h('gelir', 1, 10)] }));
    s = tamam(await yaz(`/${b.id}/gonder`, { surum: s.surum }));
    assert.equal((await oku(yil)).butce?.durum, 'onayda');
    const kilitli = await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: null, hucreler: [h('gelir', 1, 11)] });
    assert.deepEqual([kilitli.durum, /geri çekin/.test(JSON.stringify(kilitli.govde))], [422, true]);
    assert.equal((await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: null, hucreler: [h('gelir', 7, null)] })).durum, 422, 'boş hücreyi boşaltmak da kilitli bütçenin sürümünü artırmaz');
    for (const sql of ['UPDATE finans_yil_butcesi_satiri SET tutar = 1 WHERE butce_id = $1', 'DELETE FROM finans_yil_butcesi_satiri WHERE butce_id = $1', "INSERT INTO finans_yil_butcesi_satiri (butce_id, kalem, ay, tutar, yazan_id) SELECT $1, 'gelir', 5, 1, hazirlayan_id FROM finans_yil_butcesi WHERE id = $1"]) {
      await assert.rejects(vt().sorgu(sql, [b.id]), /değişmez/, sql);
    }
    await assert.rejects(vt().sorgu('DELETE FROM finans_yil_butcesi_olayi WHERE butce_id = $1', [b.id]));
    for (const sql of ['UPDATE finans_yil_butcesi SET yil = yil + 1 WHERE id = $1', 'UPDATE finans_yil_butcesi SET surum_no = 9 WHERE id = $1', 'UPDATE finans_yil_butcesi SET hazirlayan_id = hazirlayan_id WHERE id = $1', 'DELETE FROM finans_yil_butcesi WHERE id = $1']) {
      await assert.rejects(vt().sorgu(sql, [b.id]), /yalnız ekleme/, sql);
    }
    await assert.rejects(vt().sorgu("INSERT INTO finans_yil_butcesi_olayi (butce_id, islem, kisi_id) SELECT id, 'geri_gonder', hazirlayan_id FROM finans_yil_butcesi WHERE id = $1", [b.id]), /neden_gerekli/);
    const bos = tamam(await yaz('/ac', { yil: 2095 }));
    await assert.rejects(vt().sorgu('UPDATE finans_yil_butcesi_satiri SET butce_id = $2 WHERE butce_id = $1', [b.id, bos.id]), /taşınmaz/);
    assert.equal((await yaz(`/${b.id}/geri-gonder`, { surum: s.surum, neden: ' x ' }, 'onaylayan')).durum, 400, 'neden zorunlu');
    s = tamam(await yaz(`/${b.id}/geri-gonder`, { surum: s.surum, neden: 'Personel eksik' }, 'onaylayan'));
    s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: null, hucreler: [h('personel', 1, 3)] }));
    s = tamam(await yaz(`/${b.id}/gonder`, { surum: s.surum }));
    tamam(await yaz(`/${b.id}/geri-cek`, { surum: s.surum }));
    const son = (await oku(yil, 'onaylayan')).butce!;
    assert.deepEqual([son.durum, son.olaylar.map((o) => [o.islem, o.kisi.ad, o.neden])], ['taslak', [
      ['geri_cek', 'Deneme giren', null], ['gonder', 'Deneme giren', null], ['geri_gonder', 'Deneme onaylayan', 'Personel eksik'], ['gonder', 'Deneme giren', null],
    ]]);
  });

  // Onay komutu sonraki dilimdedir; kuralları veritabanındadır ve okuyucular onaylı yılı şimdiden tanır. Olay doğrudan yazılır.
  const kisiNo = async (ad: string) => (await vt().tek<{ id: number }>('SELECT id FROM kisi WHERE kullanici_adi = $1', [ad]))!.id;
  const olay = (id: number, islem: string, kisi: number, neden: string | null = null) => vt().sorgu('INSERT INTO finans_yil_butcesi_olayi (butce_id, islem, kisi_id, neden) VALUES ($1, $2, $3, $4)', [id, islem, kisi, neden]);

  test('onay: hazırlayan, gönderen ve tutar giren onaylayamaz; onaylı sürüm açılmaz, yalnız nedenle geri alınır', async () => {
    const [onaylayan, yazan, acan] = await Promise.all([girisliKisi('sahit', ['sayfa.finans', 'finans.butce-onayla', 'finans.butce-yaz']).then(() => kisiNo('sahit')), kisiNo('giren'), yoneticiId]);
    yil += 1;
    const b = (await vt().tek<{ id: number; surum: number }>('INSERT INTO finans_yil_butcesi (yil, surum_no, hazirlayan_id) VALUES ($1, 1, $2) RETURNING id, surum', [yil, acan]))!;
    let s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: b.surum, birimNo: null, hucreler: [h('gelir', 1, 10)] }));
    await assert.rejects(olay(b.id, 'onayla', onaylayan), /durumu bu işleme uygun değil/, 'gönderilmemiş bütçe onaylanmaz');
    s = tamam(await yaz(`/${b.id}/gonder`, { surum: s.surum }, 'sahit'));
    await assert.rejects(olay(b.id, 'gonder', yazan), /uygun değil/);
    for (const kisi of [acan, yazan, onaylayan]) await assert.rejects(olay(b.id, 'onayla', kisi), /hazırlayan kişi onaylayamaz/, String(kisi));
    await assert.rejects(olay(b.id, 'onay_geri_al', onaylayan, 'Deneme neden'), /uygun değil/);
    await olay(b.id, 'onayla', await kisiNo('onaylayan'));
    assert.equal((await oku(yil)).butce?.durum, 'onayli');
    for (const [yol, kim] of [['gonder', 'giren'], ['geri-cek', 'giren'], ['eskiden-doldur', 'giren']] as const) assert.equal((await yaz(`/${b.id}/${yol}`, { surum: s.surum }, kim)).durum, 422, yol);
    assert.equal((await yaz(`/${b.id}/geri-gonder`, { surum: s.surum, neden: 'Deneme neden' }, 'onaylayan')).durum, 422);
    for (const islem of ['gonder', 'geri_cek', 'onayla']) await assert.rejects(olay(b.id, islem, await kisiNo('onaylayan')), /uygun değil/, islem);
    const degismez = () => assert.rejects(vt().sorgu('UPDATE finans_yil_butcesi_satiri SET tutar = 1 WHERE butce_id = $1', [b.id]), /değişmez/);
    await degismez();
    await assert.rejects(olay(b.id, 'onay_geri_al', onaylayan), /neden_gerekli/);
    await olay(b.id, 'onay_geri_al', onaylayan, 'Deneme neden');
    assert.equal((await oku(yil)).butce?.durum, 'geri_alindi');
    await degismez();
    await assert.rejects(olay(b.id, 'onay_geri_al', onaylayan, 'Deneme neden'), /uygun değil/);
  });

  test('geçerli bütçe: taslak ve onaydaki okunmaz; en yeni onaylı sürüm birimler toplanarak okunur; onayı geri alınınca önceki sürüm, sonra eski kayıt', async () => {
    const onaylayan = await kisiNo('onaylayan');
    const gecerli = async () => tamam(await istek<GecerliButce>('okuyan', 'GET', '/gecerli-butce'));
    const yilinki = async () => (await gecerli()).yillar.find((y) => y.yil === yil);
    const b = await ac();
    let s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: b.surum, birimNo: null, hucreler: [h('personel', 1, 100.1), h('egitim', 2, 0)] }));
    s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: birim, hucreler: [h('personel', 1, 50.2)] }));
    assert.equal(await yilinki(), undefined, 'taslak');
    tamam(await yaz(`/${b.id}/gonder`, { surum: s.surum }));
    assert.equal(await yilinki(), undefined, 'onayda');
    await olay(b.id, 'onayla', onaylayan);
    const ilk = [{ kalem: 'egitim', ay: 2, tutar: '0.00' }, { kalem: 'personel', ay: 1, tutar: '150.30' }];
    const y1 = (await yilinki())!;
    assert.deepEqual([y1.surumNo, y1.satirlar], [1, ilk]);
    assert.ok(!Number.isNaN(Date.parse(y1.onay)));
    // İkinci sürüm: onaylanana dek birincisi geçerli kalır.
    const b2 = (await vt().tek<{ id: number }>('INSERT INTO finans_yil_butcesi (yil, surum_no, hazirlayan_id, onceki_id, baslangic_ayi) VALUES ($1, 2, $2, $3, 1) RETURNING id', [yil, yoneticiId, b.id]))!.id;
    await vt().sorgu("INSERT INTO finans_yil_butcesi_satiri (butce_id, kalem, ay, tutar, yazan_id) VALUES ($1, 'yatirim', 12, 7, $2)", [b2, yoneticiId]);
    await olay(b2, 'gonder', yoneticiId);
    assert.equal((await yilinki())?.surumNo, 1);
    await olay(b2, 'onayla', onaylayan);
    assert.deepEqual([(await yilinki())?.surumNo, (await yilinki())?.satirlar], [2, [{ kalem: 'yatirim', ay: 12, tutar: '7.00' }]]);
    await olay(b2, 'onay_geri_al', onaylayan, 'Deneme neden');
    assert.deepEqual([(await yilinki())?.surumNo, (await yilinki())?.satirlar], [1, ilk]);
    await olay(b.id, 'onay_geri_al', onaylayan, 'Deneme neden');
    assert.equal(await yilinki(), undefined);
    assert.equal((await istek('giren', 'GET', '/gecerli-butce')).durum, 403, 'finans.oku gerekir');
  });

  test('geçerli bütçe: iki yıl onaylıysa her yıl yalnız kendi tutarını taşır; onayı geri alınan sürüm yeniden gönderilmez', async () => {
    const onaylayan = await kisiNo('onaylayan');
    const onayli = async (tutar: number) => {
      const b = await ac();
      const s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: b.surum, birimNo: null, hucreler: [h('personel', 1, tutar)] }));
      tamam(await yaz(`/${b.id}/gonder`, { surum: s.surum }));
      await olay(b.id, 'onayla', onaylayan);
      return { id: b.id, yil };
    };
    const [ilk, sonraki] = [await onayli(11), await onayli(22)];
    const yillar = tamam(await istek<GecerliButce>('okuyan', 'GET', '/gecerli-butce')).yillar;
    assert.deepEqual([ilk, sonraki].map((b) => yillar.find((y) => y.yil === b.yil)?.satirlar), ['11.00', '22.00'].map((tutar) => [{ kalem: 'personel', ay: 1, tutar }]));
    for (const b of [ilk, sonraki]) await olay(b.id, 'onay_geri_al', onaylayan, 'Deneme neden');
    await assert.rejects(olay(ilk.id, 'gonder', yoneticiId), /uygun değil/);
  });

  test('onay ile geri çekme aynı anda gelirse ikincisi bekler ve reddedilir', async () => {
    const b = await ac();
    const s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: b.surum, birimNo: null, hucreler: [h('gelir', 1, 10)] }));
    tamam(await yaz(`/${b.id}/gonder`, { surum: s.surum }));
    const onaylayan = await kisiNo('onaylayan');
    let geriCek: Promise<unknown> | undefined;
    await vt().tx(async (db) => {
      await db.sorgu("INSERT INTO finans_yil_butcesi_olayi (butce_id, islem, kisi_id) VALUES ($1, 'onayla', $2)", [b.id, onaylayan]);
      geriCek = olay(b.id, 'geri_cek', yoneticiId).then(() => null, (e: unknown) => e);
      await new Promise((bitti) => { setTimeout(bitti, 300); });
    });
    assert.match(String(await geriCek), /uygun değil/);
    assert.equal((await oku(yil)).butce?.durum, 'onayli');
    await olay(b.id, 'onay_geri_al', onaylayan, 'Deneme neden');
  });

  test('geçerli bütçe: eski kayıtta kategorinin o gün başlamış son tutarı alınır', async () => {
    const okunan = await vt().tx(async (db) => {
      await db.sorgu(`INSERT INTO finans_butce (kategori, baslangic_ayi, aylik_tutar, olusturan_id) VALUES
        ('lojistik', '2026-01-01', 7, $1), ('lojistik', '2026-09-01', 8, $1), ('lojistik', '2027-01-01', 9, $1), ('satis_hedefi', '2026-10-01', 5, $1), ('faiz', '2027-01-01', 3, $1)`, [yoneticiId]);
      const oku_ = async (gun: string) => (await gecerliButce(db, gun)).eski.filter((x) => ['lojistik', 'satis_hedefi', 'faiz'].includes(x.kategori));
      const sonuc = [await oku_('2026-08-31'), await oku_('2026-10-15')];
      await db.sorgu("DELETE FROM finans_butce WHERE kategori IN ('lojistik', 'satis_hedefi', 'faiz')");
      return sonuc;
    });
    assert.deepEqual(okunan, [[{ kategori: 'lojistik', tutar: '7.00' }], [{ kategori: 'lojistik', tutar: '8.00' }, { kategori: 'satis_hedefi', tutar: '5.00' }]]);
  });

  test('gönderme ile tutar yazma aynı anda gelirse yalnız biri geçer', async () => {
    const b = await ac();
    const s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: b.surum, birimNo: null, hucreler: [h('gelir', 1, 10)] }));
    const c = await Promise.all([yaz(`/${b.id}/gonder`, { surum: s.surum }), yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: null, hucreler: [h('gelir', 1, 99)] })]);
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409]);
  });

  test('eski aylık bütçeden doldurma girilmişi ezmez, yalnız Şirket geneline yazar; eski kayıt değişmez', async () => {
    const b = await ac();
    assert.equal((await oku(yil)).eskidenDolacak, 0);
    assert.equal((await yaz(`/${b.id}/eskiden-doldur`, { surum: b.surum })).durum, 422);
    await vt().sorgu("INSERT INTO finans_butce (kategori, baslangic_ayi, aylik_tutar, olusturan_id) VALUES ('kira', '2026-01-01', 700, $1), ('enerji', '2026-01-01', 50.25, $1)", [yoneticiId]);
    let s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: b.surum, birimNo: null, hucreler: [h('genel_yonetim', 3, 1)] }));
    s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: birim, hucreler: [h('genel_yonetim', 4, 2)] }));
    assert.equal((await oku(yil)).eskidenDolacak, 11);
    tamam(await yaz(`/${b.id}/eskiden-doldur`, { surum: s.surum }));
    const son = await oku(yil);
    const genel = son.butce!.hucreler.filter((x) => x.birimNo === null && x.kalem === 'genel_yonetim').map((x) => x.tutar);
    assert.deepEqual(genel, Array.from({ length: 12 }, (_, i) => (i === 2 ? '1.00' : '750.25')));
    assert.deepEqual([son.butce!.hucreler.length, son.eskidenDolacak], [13, 0]);
    assert.equal((await vt().tek<{ t: string }>('SELECT sum(aylik_tutar)::text AS t FROM finans_butce'))?.t, '750.25');
  });

  test('kapatılan departmanın tutarı kaybolmaz: satırı görünür, boşaltılır, yenisi yazılmaz', async () => {
    const b = await ac();
    const no = (await vt().tek<{ no: number }>("INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('orn-2', 'Deneme Kapanan', $1, $1) RETURNING no", [yoneticiId]))!.no;
    let s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: b.surum, birimNo: no, hucreler: [h('egitim', 1, 5)] }));
    await vt().sorgu('UPDATE ik_departman SET iptal = true, surum = surum + 1 WHERE no = $1', [no]);
    assert.deepEqual((await oku(yil)).birimler.find((x) => x.no === no), { no, ad: `Kapatılmış departman (${no})`, kapali: true });
    assert.equal((await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: no, hucreler: [h('egitim', 2, 5)] })).durum, 400);
    s = tamam(await yaz(`/${b.id}/tutarlar`, { surum: s.surum, birimNo: no, hucreler: [h('egitim', 1, null)] }));
    assert.equal((await oku(yil)).butce!.hucreler.length, 0);
  });

  // Değişiklik kuralları saate bakar; komutlar servisten, günü verilerek çağrılır. Yıl hep 2027'den ileridir.
  describe('onaylı bütçeyi değiştirme (dilim 7)', () => {
    type Kim = 'giren' | 'onaylayan';
    let giren = 0, onaylayan = 0;
    const kisi = (id: number) => ({ id }) as Parameters<typeof degisiklikAc>[1];
    before(async () => { [giren, onaylayan] = [await kisiNo('giren'), await kisiNo('onaylayan')]; });
    const tx = <T>(is: (db: Db) => Promise<T>) => vt().tx(is);
    const yazT = (b: { id: number; surum: number }, birimNo: number | null, hucreler: ReturnType<typeof h>[], kim = giren) =>
      tx((db) => hucreleriYaz(db, kisi(kim), b.id, { surum: b.surum, birimNo, hucreler } as Parameters<typeof hucreleriYaz>[3]));
    const durum = (b: { id: number; surum: number }, islem: YilButcesiOlayi, neden: string | null = null, kim: Kim = islem === 'onayla' || islem === 'onay_geri_al' ? 'onaylayan' : 'giren', bugun = `${yil}-06-15`) =>
      tx((db) => durumDegistir(db, kisi(kim === 'giren' ? giren : onaylayan), b.id, b.surum, islem, neden, bugun));
    const degisiklik = (baslangicAyi = 6, bugun = `${yil}-06-15`, tur: Exclude<YilButcesiTuru, 'ilk'> = 'revizyon') => tx((db) => degisiklikAc(db, kisi(giren), { yil, tur, baslangicAyi }, bugun));
    const okunan = (surumNo?: number) => tx((db) => yilButcesi(db, yil, surumNo));
    const hucre = async (birimNo: number | null, kalem: string, ay: number, surumNo?: number) => (await okunan(surumNo)).butce!.hucreler.find((x) => x.birimNo === birimNo && x.kalem === kalem && x.ay === ay)?.tutar ?? null;
    // Yılın onayı bitmiş ay varken geri alınmaz; ocakta alınır.
    const yiliGeriAl = (b: { id: number; surum: number }) => durum(b, 'onay_geri_al', 'Deneme neden', 'onaylayan', `${yil}-01-31`);
    // Her ay 100: şirket geneli personel; birimde eğitim 1 ve 7. ay 40.
    async function onayliAc(): Promise<{ id: number; surum: number }> {
      const b = await ac();
      let s = await yazT(b, null, Array.from({ length: 12 }, (_, i) => h('personel', i + 1, 100)));
      s = await yazT(s, birim, [h('egitim', 1, 40), h('egitim', 7, 40)]);
      s = await durum(s, 'gonder');
      return durum(s, 'onayla');
    }

    test('değişiklik onaylanana dek onaylı bütçe geçerli kalır; dört okuyucu da aynı sürümü okur; onayı geri alınınca önceki döner', async () => {
      const b1 = await onayliAc();
      const okuyucular = async () => {
        const [rapor, gecerli, alim, sirket] = await tx(async (db) => [
          await yilButcesi(db, yil), (await gecerliButce(db, `${yil}-06-15`)).yillar.find((y) => y.yil === yil), (await yilinAlimButcesi(db, yil))?.surumNo, await db.tek<{ id: number }>('SELECT finans_yil_butcesi_gecerlisi($1) AS id', [yil]),
        ] as const);
        return [rapor.gecerliSurumNo, gecerli?.surumNo, gecerli?.satirlar.find((x) => x.kalem === 'personel' && x.ay === 8)?.tutar, alim, sirket?.id];
      };
      const ilk = await okuyucular();
      assert.deepEqual(ilk, [1, 1, '100.00', 1, b1.id]);
      let r = await degisiklik();
      assert.deepEqual([(await okunan()).butce?.surumNo, (await okunan()).butce?.tur, (await okunan()).butce?.baslangicAyi, (await okunan()).butce?.onceki?.surumNo], [2, 'revizyon', 6, 1], 'açık sürüm ekrana gelir');
      assert.deepEqual((await okunan()).butce?.hucreler, (await okunan(1)).butce?.hucreler, 'kopya aynen gelir');
      r = await yazT(r, null, [h('personel', 8, 175.5)]);
      assert.deepEqual(await okuyucular(), ilk, 'taslak');
      r = await durum(r, 'gonder', 'Yeni işe alım');
      assert.deepEqual(await okuyucular(), ilk, 'onayda');
      r = await durum(r, 'onayla');
      assert.deepEqual(await okuyucular(), [2, 2, '175.50', 2, r.id]);
      await assert.rejects(durum(b1, 'onay_geri_al', 'Deneme neden'), /daha yeni bir sürüm/, 'geçerli olmayanın onayı geri alınmaz');
      await durum(r, 'onay_geri_al', 'Deneme neden');
      assert.deepEqual(await okuyucular(), ilk, 'geri alındı');
      assert.deepEqual((await okunan()).surumler.map((s) => [s.surumNo, s.durum]), [[2, 'geri_alindi'], [1, 'onayli']]);
      assert.equal((await okunan()).butce?.surumNo, 1, 'açık sürüm yoksa geçerli olan gelir');
    });

    test('geçmiş ayın tutarı değişmez: serviste, veritabanında; önceki sürümle aynı satır geçer', async () => {
      await onayliAc();
      const r = await degisiklik();
      await assert.rejects(yazT(r, null, [h('personel', 5, 1)]), /Başlangıç ayından önceki/);
      await assert.rejects(yazT(r, birim, [h('egitim', 1, null)]), /Başlangıç ayından önceki/);
      for (const sql of ["UPDATE finans_yil_butcesi_satiri SET tutar = 1 WHERE butce_id = $1 AND kalem = 'personel' AND ay = 5", "DELETE FROM finans_yil_butcesi_satiri WHERE butce_id = $1 AND kalem = 'egitim' AND ay = 1",
        "INSERT INTO finans_yil_butcesi_satiri (butce_id, kalem, ay, tutar, yazan_id) SELECT $1, 'yatirim', 2, 1, hazirlayan_id FROM finans_yil_butcesi WHERE id = $1"]) await assert.rejects(vt().sorgu(sql, [r.id]), /önceki tutar değişmez/, sql);
      await vt().sorgu("UPDATE finans_yil_butcesi_satiri SET tutar = 100 WHERE butce_id = $1 AND kalem = 'personel' AND ay = 5", [r.id]);
      const y = await yazT(r, null, [h('personel', 6, 1)]);
      assert.equal(await hucre(null, 'personel', 6), '1.00', 'içinde bulunulan ay değişir');
      for (const sql of ['UPDATE finans_yil_butcesi SET baslangic_ayi = 3 WHERE id = $1', "UPDATE finans_yil_butcesi SET tur = 'ek_odenek' WHERE id = $1", 'UPDATE finans_yil_butcesi SET onceki_id = id WHERE id = $1']) await assert.rejects(vt().sorgu(sql, [y.id]), /./, sql);
      await assert.rejects(degisiklik(), /Sürüm 2 henüz kapanmadı/);
      await assert.rejects(tx((db) => yilButcesiAc(db, kisi(giren), yil, `${yil}-06-15`)), /Bütçeyi değiştir/);
    });

    test('ay dönünce başlangıç ilerler: geçen ay geçerli tutara döner, sonrası korunur; ilerletmeden gönderilmez', async () => {
      await onayliAc();
      let r = await degisiklik();
      r = await yazT(r, null, [h('personel', 6, 1), h('personel', 7, null), h('personel', 9, 900), h('yatirim', 7, 5)]);
      r = await yazT(r, birim, [h('egitim', 7, 41)]);
      const agustos = `${yil}-08-01`;
      await assert.rejects(durum(r, 'gonder', 'Deneme gerekçe', 'giren', agustos), /başlangıcı ilerletin/);
      await assert.rejects(tx((db) => baslangiciIlerlet(db, r.id, r.surum, `${yil}-06-30`)), /ilerletilecek ay yok/);
      r = await tx((db) => baslangiciIlerlet(db, r.id, r.surum, agustos));
      assert.deepEqual([(await okunan()).butce?.baslangicAyi, await hucre(null, 'personel', 6), await hucre(null, 'personel', 7), await hucre(null, 'yatirim', 7), await hucre(birim, 'egitim', 7), await hucre(null, 'personel', 9)], [8, '100.00', '100.00', null, '40.00', '900.00']);
      r = await durum(r, 'gonder', 'Deneme gerekçe', 'giren', agustos);
      assert.equal((await okunan()).butce?.durum, 'onayda');
      r = await durum(r, 'onayla', null, 'onaylayan', `${yil}-09-02`);
      assert.equal((await okunan()).gecerliSurumNo, 2, 'onay beklerken ay dönse de onaylanır');
    });

    test('gerekçe 3-1000 karakterdir (veritabanında da); değişmemiş sürüm gönderilmez', async () => {
      await onayliAc();
      let r = await degisiklik();
      await assert.rejects(durum(r, 'gonder', 'Deneme gerekçe'), /Hiçbir tutar değişmemiş/);
      r = await yazT(r, null, [h('personel', 6, 100), h('yatirim', 6, 0)]);
      await assert.rejects(durum(r, 'gonder'), /gerekçesini/);
      for (const g of [null, 'ab', 'x'.repeat(1001)]) await assert.rejects(olay(r.id, 'gonder', giren, g), /neden|gerekçesiz/, String(g?.length));
      for (const [g, kod] of [['ab', 400], ['x'.repeat(1001), 400]] as const) assert.equal((await yaz(`/${r.id}/gonder`, { surum: r.surum, gerekce: g })).durum, kod);
      r = await durum(r, 'gonder', 'x'.repeat(1000));
      assert.equal((await okunan()).butce?.olaylar[0]?.neden?.length, 1000, 'boş hücreye sıfır yazmak değişikliktir');
      await assert.rejects(durum(r, 'vazgec'), /önce geri çekin/);
    });

    test('vazgeçme: numara atlar, tutar taşınmaz; art arda iki vazgeçmeden sonra 4 açılır; ilk sürümün onayı geri alınınca yıl yeniden açılır', async () => {
      let b1 = await onayliAc();
      for (const no of [2, 3]) {
        const r = await yazT(await degisiklik(), null, [h('personel', 8, 5)]);
        assert.equal((await okunan()).butce?.surumNo, no);
        await durum(r, 'vazgec');
        await assert.rejects(vt().sorgu('UPDATE finans_yil_butcesi_satiri SET tutar = 1 WHERE butce_id = $1 AND ay > 6', [r.id]), /değişmez/);
        await assert.rejects(olay(r.id, 'gonder', giren, 'Deneme'), /uygun değil/);
      }
      await assert.rejects(olay(b1.id, 'vazgec', giren), /uygun değil/, 'ilk bütçeden vazgeçilmez');
      // Servisin kilidi olmasa da geçerli olmayanın üstündeki sürüm gönderilmez.
      const kopuk = (await vt().tek<{ id: number }>("INSERT INTO finans_yil_butcesi (yil, surum_no, hazirlayan_id, tur, onceki_id, baslangic_ayi) SELECT yil, 9, $2, 'revizyon', 2147483647, 6 FROM finans_yil_butcesi WHERE id = $1 RETURNING id", [b1.id, giren]).catch((e: unknown) => String(e)));
      assert.match(String(kopuk), /aynı yılın daha eski sürümü/);
      b1 = await yiliGeriAl(b1);
      const y = await tx((db) => yilButcesiAc(db, kisi(giren), yil, `${yil}-06-15`));
      assert.deepEqual([(await okunan()).butce?.surumNo, (await okunan()).butce?.tur, (await okunan()).butce?.hucreler.length, await hucre(null, 'personel', 8)], [4, 'ilk', 14, '100.00']);
      await durum(await durum(y, 'gonder'), 'onayla');
      assert.equal((await okunan()).gecerliSurumNo, 4);
    });

    test('onayı geri alınan değişikliğin tutarı yenisine başlangıçtan sonrası için taşınır', async () => {
      await onayliAc();
      let r = await yazT(await degisiklik(), null, [h('personel', 6, 1), h('personel', 9, 900), h('personel', 10, null)]);
      r = await durum(await durum(r, 'gonder', 'Deneme gerekçe'), 'onayla');
      await durum(r, 'onay_geri_al', 'Deneme neden');
      await degisiklik(8, `${yil}-08-03`);
      assert.deepEqual([(await okunan()).butce?.surumNo, (await okunan()).butce?.onceki?.surumNo, await hucre(null, 'personel', 6), await hucre(null, 'personel', 9), await hucre(null, 'personel', 10)], [3, 1, '100.00', '900.00', null]);
    });

    test('yıl bitince açık değişiklik gönderilmez ve onaylanmaz, geri çekilip vazgeçilir', async () => {
      await onayliAc();
      const ocak = `${yil + 1}-01-01`;
      let r = await yazT(await degisiklik(12, `${yil}-12-31`), null, [h('personel', 12, 5)]);
      await assert.rejects(durum(r, 'gonder', 'Deneme gerekçe', 'giren', ocak), /bitti/);
      await assert.rejects(tx((db) => baslangiciIlerlet(db, r.id, r.surum, ocak)), /bitti/);
      r = await durum(r, 'gonder', 'Deneme gerekçe', 'giren', `${yil}-12-31`);
      await assert.rejects(durum(r, 'onayla', null, 'onaylayan', ocak), /bitti/);
      r = await durum(r, 'geri_cek', null, 'giren', ocak);
      await durum(r, 'vazgec', null, 'giren', ocak);
      assert.deepEqual([(await okunan()).butce?.surumNo, (await okunan()).gecerliSurumNo], [1, 1]);
      await assert.rejects(degisiklik(12, ocak), /bitti/);
    });

    test('sürümde tutar yazan ve boşaltan, üstüne başkası yazsa da onaylayamaz', async () => {
      await onayliAc();
      const [yazan, bosaltan] = [await kisiNo('okuyan'), await kisiNo('sahit')];
      let r = await yazT(await degisiklik(), null, [h('personel', 6, 7)], yazan);
      r = await yazT(r, null, [h('personel', 7, null)], bosaltan);
      r = await yazT(r, null, [h('personel', 6, 8), h('personel', 7, 9)]);
      r = await durum(r, 'gonder', 'Deneme gerekçe');
      for (const k of [yazan, bosaltan, giren]) await assert.rejects(tx((db) => durumDegistir(db, kisi(k), r.id, r.surum, 'onayla', null, `${yil}-06-15`)), /onaylayamaz/, String(k));
      await assert.rejects(vt().sorgu('DELETE FROM finans_yil_butcesi_yazani WHERE butce_id = $1', [r.id]), /yalnız ekleme/);
      await durum(r, 'onayla');
    });

    test('onayı geri alınan değişiklikte tutar boşaltan, taşınan yeni sürümü de onaylayamaz', async () => {
      await onayliAc();
      const bosaltan = await kisiNo('sahit');
      let r = await yazT(await degisiklik(), null, [h('personel', 7, null)], bosaltan);
      r = await durum(await durum(r, 'gonder', 'Deneme gerekçe'), 'onayla');
      await durum(r, 'onay_geri_al', 'Deneme neden');
      r = await durum(await degisiklik(), 'gonder', 'Deneme gerekçe');
      await assert.rejects(tx((db) => durumDegistir(db, kisi(bosaltan), r.id, r.surum, 'onayla', null, `${yil}-06-15`)), /onaylayamaz/);
      await durum(r, 'onayla');
    });

    test('geçmiş ayı eksik kalan sürüm veritabanında gönderilmez', async () => {
      const b1 = await onayliAc();
      const r = (await vt().tek<{ id: number }>("INSERT INTO finans_yil_butcesi (yil, surum_no, hazirlayan_id, tur, onceki_id, baslangic_ayi) VALUES ($1, 2, $2, 'revizyon', $3, 6) RETURNING id", [yil, giren, b1.id]))!;
      await assert.rejects(olay(r.id, 'gonder', giren, 'Deneme gerekçe'), /önceki sürümden farklı/);
      await vt().sorgu('INSERT INTO finans_yil_butcesi_satiri (butce_id, birim_no, kalem, ay, tutar, yazan_id) SELECT $1, birim_no, kalem, ay, tutar, yazan_id FROM finans_yil_butcesi_satiri WHERE butce_id = $2 AND ay < 6', [r.id, b1.id]);
      await olay(r.id, 'gonder', giren, 'Deneme gerekçe');
    });

    test('onayı geri alma bitmeden gelen açma bekler, sonra onaylı bütçe bulamaz', async () => {
      const b1 = await onayliAc();
      let acma: Promise<unknown> = Promise.resolve();
      await tx(async (db) => {
        await durumDegistir(db, kisi(onaylayan), b1.id, b1.surum, 'onay_geri_al', 'Deneme neden', `${yil}-01-15`);
        acma = degisiklik().then(() => 'açıldı', (e: Error) => e.message);
        assert.equal(await Promise.race([acma, new Promise((c) => { setTimeout(() => c('bekliyor'), 300); })]), 'bekliyor');
      });
      assert.match(String(await acma), /onaylı bütçe yok/);
    });

    const yenidenAc = (bugun = `${yil}-06-15`) => tx((db) => yilButcesiAc(db, kisi(giren), yil, bugun));

    test('5053: onayı geri alınan yılın yeni bütçesinde bitmiş ay değişmez: serviste, veritabanında; bu ay ve sonrası değişir', async () => {
      await yiliGeriAl(await onayliAc());
      let r = await yenidenAc();
      assert.deepEqual([(await okunan()).butce?.tur, (await okunan()).butce?.baslangicAyi, (await okunan()).butce?.onceki?.surumNo], ['ilk', 6, 1]);
      assert.deepEqual((await okunan()).butce?.hucreler, (await okunan(1)).butce?.hucreler, 'tutarlar taşınır');
      await assert.rejects(yazT(r, null, [h('personel', 5, 1)]), /Başlangıç ayından önceki/);
      await assert.rejects(yazT(r, birim, [h('egitim', 1, null)]), /Başlangıç ayından önceki/);
      for (const sql of ["UPDATE finans_yil_butcesi_satiri SET tutar = 1 WHERE butce_id = $1 AND kalem = 'personel' AND ay = 5", "DELETE FROM finans_yil_butcesi_satiri WHERE butce_id = $1 AND kalem = 'egitim' AND ay = 1",
        "INSERT INTO finans_yil_butcesi_satiri (butce_id, kalem, ay, tutar, yazan_id) SELECT $1, 'yatirim', 2, 1, hazirlayan_id FROM finans_yil_butcesi WHERE id = $1"]) await assert.rejects(vt().sorgu(sql, [r.id]), /önceki tutar değişmez/, sql);
      r = await yazT(r, null, [h('personel', 6, 7), h('personel', 12, null)]);
      // Eski aylık bütçe bitmiş boş aya da yazılmaz: o ay bütçesiz onaylanmıştı.
      const dolacak = (await okunan()).eskidenDolacak;
      r = await tx((db) => eskidenDoldur(db, kisi(giren), r.id, r.surum));
      const genel = (await okunan()).butce!.hucreler.filter((x) => x.birimNo === null && x.kalem === 'genel_yonetim').map((x) => x.ay);
      assert.deepEqual([dolacak, genel], [7, [6, 7, 8, 9, 10, 11, 12]]);
      r = await durum(await durum(r, 'gonder'), 'onayla');
      assert.deepEqual([(await okunan()).gecerliSurumNo, await hucre(null, 'personel', 5), await hucre(null, 'personel', 6), await hucre(null, 'personel', 12)], [2, '100.00', '7.00', null]);
    });

    test('5053: bir kez onaylanmış yılın sürümü veritabanında dayanaksız açılmaz; eksik bitmiş ayla gönderilmez', async () => {
      const b1 = await onayliAc();
      await yiliGeriAl(b1);
      await assert.rejects(vt().sorgu('INSERT INTO finans_yil_butcesi (yil, surum_no, hazirlayan_id) VALUES ($1, 2, $2)', [yil, giren]), /dayandığı sürümle/);
      await assert.rejects(vt().sorgu('INSERT INTO finans_yil_butcesi (yil, surum_no, hazirlayan_id, onceki_id) VALUES ($1, 2, $2, $3)', [yil, giren, b1.id]), /finans_yil_butcesi_degisiklik/);
      const r = (await vt().tek<{ id: number }>('INSERT INTO finans_yil_butcesi (yil, surum_no, hazirlayan_id, onceki_id, baslangic_ayi) VALUES ($1, 2, $2, $3, 6) RETURNING id', [yil, giren, b1.id]))!;
      await assert.rejects(olay(r.id, 'gonder', giren), /önceki sürümden farklı/);
    });

    test('5053: yeni bütçe beklerken ay biterse o ay eski tutarına döner; onay beklerken biterse onaylanmaz, geri gönderilir', async () => {
      await yiliGeriAl(await onayliAc());
      let r = await yazT(await yenidenAc(), null, [h('personel', 6, 7), h('personel', 9, 9)]);
      const temmuz = `${yil}-07-01`;
      r = await durum(r, 'gonder');
      await assert.rejects(durum(r, 'onayla', null, 'onaylayan', temmuz), /Onay beklerken ay bitti/);
      r = await durum(r, 'geri_gonder', 'Ay bitti', 'onaylayan', temmuz);
      await assert.rejects(durum(r, 'gonder', null, 'giren', temmuz), /başlangıcı ilerletin/);
      r = await tx((db) => baslangiciIlerlet(db, r.id, r.surum, temmuz));
      assert.deepEqual([await hucre(null, 'personel', 6), await hucre(null, 'personel', 9)], ['100.00', '9.00']);
      r = await durum(r, 'gonder', null, 'giren', temmuz);
      // Ağustosta temmuz da biter ama tutarı aynıdır: onay durmaz.
      await durum(r, 'onayla', null, 'onaylayan', `${yil}-08-02`);
      assert.equal((await okunan()).gecerliSurumNo, 2);
    });

    test('5053: revizyon onay beklerken ay biterse onaylanmaz; bitmiş ayı belirleyen revizyonun onayı geri alınmaz, yenisiyle düzeltilir', async () => {
      await onayliAc();
      let r = await durum(await yazT(await degisiklik(), null, [h('personel', 6, 7)]), 'gonder', 'Deneme gerekçe');
      const temmuz = `${yil}-07-01`;
      await assert.rejects(durum(r, 'onayla', null, 'onaylayan', temmuz), /Onay beklerken ay bitti/);
      r = await durum(r, 'onayla', null, 'onaylayan', `${yil}-06-30`);
      await assert.rejects(durum(r, 'onay_geri_al', 'Deneme neden', 'onaylayan', temmuz), /bitmiş ayın bütçesi de değişir/);
      assert.equal((await okunan()).gecerliSurumNo, 2);
      const d = await yazT(await degisiklik(7, temmuz), null, [h('personel', 7, 8)]);
      await durum(await durum(d, 'gonder', 'Deneme gerekçe', 'giren', temmuz), 'onayla', null, 'onaylayan', temmuz);
      assert.deepEqual([(await okunan()).gecerliSurumNo, await hucre(null, 'personel', 6), await hucre(null, 'personel', 7)], [3, '7.00', '8.00']);
      const son = (await okunan()).butce!;
      await durum(son, 'onay_geri_al', 'Deneme neden', 'onaylayan', temmuz);
      assert.equal((await okunan()).gecerliSurumNo, 2, 'bitmiş ayı aynı olanın onayı geri alınır');
    });

    test('5053: bitmiş ay, numarası büyük olandan değil onayı en son geri alınandan okunur; kalan aylar son taslaktan', async () => {
      const b1 = await onayliAc(), ocak = `${yil}-01-20`;
      const r = await durum(await durum(await yazT(await degisiklik(1, ocak), null, [h('personel', 1, 7), h('personel', 9, 9)]), 'gonder', 'Deneme gerekçe', 'giren', ocak), 'onayla', null, 'onaylayan', ocak);
      await yiliGeriAl(r);
      await yiliGeriAl(b1);
      await yenidenAc(`${yil}-02-05`);
      assert.deepEqual([(await okunan()).butce?.surumNo, (await okunan()).butce?.onceki?.surumNo, await hucre(null, 'personel', 1), await hucre(null, 'personel', 9)], [3, 1, '100.00', '9.00']);
    });

    test('5053: bitmiş ayı olan yılın onayı geri alınmaz, yeniden açılıp onaylanmış olanın da; düzeltme değişiklikle yapılır', async () => {
      const b1 = await onayliAc(), subat = `${yil}-02-01`;
      for (const gun of [subat, `${yil}-12-28`]) await assert.rejects(durum(b1, 'onay_geri_al', 'Deneme neden', 'onaylayan', gun), /bitmiş ayın bütçesi de değişir/, gun);
      assert.equal((await okunan()).gecerliSurumNo, 1);
      await yiliGeriAl(b1);
      // Yeni sürümün bitmiş ayları birincisiyle aynıdır ama birincisi geçerli olmaz: geri alınsa yıl bütçesiz kalırdı.
      const r = await durum(await durum(await yenidenAc(subat), 'gonder', null, 'giren', subat), 'onayla', null, 'onaylayan', subat);
      await assert.rejects(durum(r, 'onay_geri_al', 'Deneme neden', 'onaylayan', subat), /bitmiş ayın bütçesi de değişir/);
      await degisiklik(2, subat);
      assert.equal((await okunan()).butce?.surumNo, 3);
    });

    test('5053: ilk kez onaylanan bütçede bitmiş ay girilir; onayı geri alınan yıl bitince yeniden açılmaz', async () => {
      const b = await ac(), haziran = `${yil}-06-15`;
      await durum(await durum(await yazT(b, null, [h('personel', 1, 5)]), 'gonder', null, 'giren', haziran), 'onayla', null, 'onaylayan', haziran);
      assert.equal(await hucre(null, 'personel', 1), '5.00');
      await yiliGeriAl(await onayliAc());
      await assert.rejects(yenidenAc(`${yil + 1}-01-01`), /bitti/);
      assert.equal((await okunan()).surumler.length, 1);
    });

    test('önceki sürüm geçerliliğini yitirince değişiklik gönderilmez ve onaylanmaz (veritabanında da)', async () => {
      const b1 = await onayliAc();
      const r = await yazT(await degisiklik(), null, [h('personel', 9, 5)]);
      await assert.rejects(durum(b1, 'onay_geri_al', 'Deneme neden'), /önce o kapanmalı/);
      await vt().sorgu("INSERT INTO finans_yil_butcesi_olayi (butce_id, islem, kisi_id, neden) VALUES ($1, 'onay_geri_al', $2, 'Deneme')", [b1.id, onaylayan]);
      await assert.rejects(olay(r.id, 'gonder', giren, 'Deneme gerekçe'), /artık geçerli değil/);
      await assert.rejects(durum(r, 'gonder', 'Deneme gerekçe'), /artık geçerli değil/);
      await durum(r, 'vazgec');
    });

    type Taraf = { birimNo: number | null; kalem: 'personel' | 'egitim' | 'yatirim' };
    const aktarTx = (b: { id: number; surum: number }, kaynak: Taraf, hedef: Taraf, tutar: number, aylar: number[], kim = giren) => tx((db) => aktar(db, kisi(kim), b.id, { surum: b.surum, kaynak, hedef, tutar: String(tutar), aylar }));
    const PERSONEL: Taraf = { birimNo: null, kalem: 'personel' };

    test('aktarım iki tarafı birlikte yazar; bakiye yetmezse hiçbirini yazmaz; onaylanınca okuyucular yeni kalemi okur', async () => {
      await onayliAc();
      const egitim: Taraf = { birimNo: birim, kalem: 'egitim' };
      let r = await degisiklik(6, undefined, 'aktarim');
      const once = (await okunan()).butce!.hucreler;
      await assert.rejects(aktarTx(r, PERSONEL, egitim, 300.01, [7, 8, 9]), /bu kadar bütçe yok/);
      await assert.rejects(aktarTx(r, egitim, PERSONEL, 1, [8]), /bu kadar bütçe yok/, 'boş kaynak');
      await assert.rejects(aktarTx(r, PERSONEL, egitim, 1, [5, 6]), /Başlangıç ayından önceki/);
      await assert.rejects(aktarTx(r, PERSONEL, { birimNo: 2147483647, kalem: 'egitim' }, 1, [7]), /yok ya da kapatılmış/);
      assert.deepEqual((await okunan()).butce!.hucreler, once, 'reddedilen aktarım hiçbir taraf yazmaz');
      r = await aktarTx(r, PERSONEL, egitim, 100, [7, 8, 9]);
      assert.deepEqual([await hucre(null, 'personel', 7), await hucre(null, 'personel', 8), await hucre(null, 'personel', 9), await hucre(birim, 'egitim', 7), await hucre(birim, 'egitim', 8), await hucre(birim, 'egitim', 9)], ['66.66', '66.67', '66.67', '73.34', '33.33', '33.33']);
      r = await aktarTx(r, PERSONEL, { birimNo: null, kalem: 'yatirim' }, 100, [12], await kisiNo('okuyan'));
      assert.deepEqual([await hucre(null, 'personel', 12), await hucre(null, 'yatirim', 12)], ['0.00', '100.00'], 'tamamı aktarılan ay sıfır kalır');
      r = await durum(r, 'gonder', 'Deneme gerekçe');
      await assert.rejects(tx(async (db) => durumDegistir(db, kisi(await kisiNo('okuyan')), r.id, r.surum, 'onayla', null, `${yil}-06-15`)), /onaylayamaz/, 'aktaran onaylayamaz');
      await durum(r, 'onayla');
      const y = (await tx((db) => gecerliButce(db, `${yil}-06-15`))).yillar.find((x) => x.yil === yil)!;
      assert.equal(y.satirlar.find((x) => x.kalem === 'egitim' && x.ay === 8)?.tutar, '33.33');
    });

    test('aktarımda ay toplamı ya da gelir, ek ödenekte azalan tutar gönderilmez; ek ödenekte ve ilk bütçede aktarılmaz', async () => {
      await onayliAc();
      let r = await yazT(await degisiklik(6, undefined, 'aktarim'), null, [h('personel', 8, 99.99), h('yatirim', 8, 0.02)]);
      await assert.rejects(durum(r, 'gonder', 'Deneme gerekçe'), /Ağustos ₺0,01 fazla/);
      r = await yazT(r, null, [h('yatirim', 8, 0.01)]);
      r = await yazT(r, null, [h('gelir', 8, 5)]);
      await assert.rejects(durum(r, 'gonder', 'Deneme gerekçe'), /gelir değişmez/);
      r = await yazT(r, null, [h('gelir', 8, null)]);
      r = await durum(await durum(r, 'gonder', 'Deneme gerekçe'), 'geri_cek');
      await durum(r, 'vazgec');
      let e = await yazT(await degisiklik(6, undefined, 'ek_odenek'), null, [h('personel', 8, 150), h('personel', 9, 99.99)]);
      await assert.rejects(durum(e, 'gonder', 'Deneme gerekçe'), /azaltılmaz: Personel, Eylül/);
      await assert.rejects(aktarTx(e, PERSONEL, { birimNo: null, kalem: 'egitim' }, 1, [8]), /yalnız ara dönem revizyonunda/);
      e = await yazT(e, null, [h('personel', 9, 100)]);
      await durum(await durum(e, 'gonder', 'Deneme gerekçe'), 'onayla');
      assert.equal((await okunan()).gecerliSurumNo, 3);
      const ilk = await ac();
      await assert.rejects(aktarTx(ilk, PERSONEL, { birimNo: null, kalem: 'egitim' }, 1, [8]), /yalnız ara dönem revizyonunda/);
    });

    test('kapatılan departmanın kalan bütçesi başka birime aktarılır, ona aktarılmaz; uç aynı tarafı, sıfırı ve onaylayanı reddeder', async () => {
      await onayliAc();
      const no = (await vt().tek<{ no: number }>("INSERT INTO ik_departman (kimlik, ad, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('orn-3', 'Deneme Aktarılan', $1, $1) RETURNING no", [yoneticiId]))!.no;
      let r = await yazT(await degisiklik(), no, [h('egitim', 8, 30)]);
      await vt().sorgu('UPDATE ik_departman SET iptal = true, surum = surum + 1 WHERE no = $1', [no]);
      const kapali: Taraf = { birimNo: no, kalem: 'egitim' };
      await assert.rejects(aktarTx(r, PERSONEL, kapali, 1, [8]), /kapatılmış/);
      const yol = `/${r.id}/aktar`, g = { surum: r.surum, kaynak: kapali, hedef: PERSONEL, tutar: 30, aylar: [8] };
      for (const ek of [{ hedef: kapali }, { tutar: 0 }, { tutar: -1 }, { tutar: 0.001 }, { aylar: [] }, { aylar: [8, 8] }, { hedef: { birimNo: null, kalem: 'gelir' } }]) assert.equal((await yaz(yol, { ...g, ...ek })).durum, 400, JSON.stringify(ek));
      assert.equal((await yaz(yol, g, 'onaylayan')).durum, 403);
      r = tamam(await yaz(yol, g));
      assert.deepEqual([await hucre(no, 'egitim', 8), await hucre(null, 'personel', 8)], ['0.00', '130.00']);
      assert.equal((await yaz(yol, g)).durum, 409, 'okunan sürüm eski');
    });

    test('eski tutarlardan doldurma değişiklikte kapalıdır', async () => {
      await onayliAc();
      const r = await degisiklik();
      assert.equal((await okunan()).eskidenDolacak, 0);
      await assert.rejects(tx((db) => eskidenDoldur(db, kisi(giren), r.id, r.surum)), /eski tutarlardan doldurulmaz/);
    });

    test('aynı anda iki açma, açma ile onayı geri alma, onay ile vazgeçme: tek açık sürüm ve kopuk olmayan zincir kalır', async () => {
      const b1 = await onayliAc();
      const sonuc = async (...p: Promise<unknown>[]) => (await Promise.allSettled(p)).map((x) => x.status).sort();
      assert.deepEqual(await sonuc(degisiklik(), degisiklik()), ['fulfilled', 'rejected']);
      let r = (await okunan()).butce!;
      await durum(r, 'vazgec');
      assert.deepEqual(await sonuc(degisiklik(), yiliGeriAl(b1)), ['fulfilled', 'rejected']);
      const son = await okunan();
      assert.ok(son.gecerliSurumNo === null ? son.surumler.every((s) => s.durum !== 'taslak') : son.butce?.onceki?.surumNo === 1, 'açık değişiklik geçerli bütçesiz kalmaz');
      await onayliAc();
      r = (await yazT(await degisiklik(), null, [h('personel', 6, 7)]).then((s) => durum(s, 'gonder', 'Deneme gerekçe')).then(async () => (await okunan()).butce!));
      assert.deepEqual(await sonuc(durum(r, 'onayla'), durum(r, 'geri_cek')), ['fulfilled', 'rejected']);
    });

    test('uçlar: değiştirme, ilerletme ve vazgeçme yalnız girenindir; sürüm seçilerek okunur, olmayan sürüm 404', async () => {
      const b1 = await onayliAc();
      const baslangicAyi = 12;
      for (const [yol, govde] of [['/degisiklik', { yil, tur: 'revizyon', baslangicAyi }], [`/${b1.id}/baslangic`, { surum: 1 }], [`/${b1.id}/vazgec`, { surum: 1 }]] as const) assert.equal((await yaz(yol, govde, 'onaylayan')).durum, 403, yol);
      assert.equal((await yaz('/degisiklik', { yil, tur: 'ilk', baslangicAyi })).durum, 400);
      const kimlik = randomUUID(), gonder = () => istek<{ id: number; surum: number }>('giren', 'POST', '/yil-butcesi/degisiklik', { yil, tur: 'revizyon', baslangicAyi }, kimlik);
      const ilk = tamam(await gonder());
      assert.deepEqual(tamam(await gonder()), ilk, 'aynı istek ikinci sürüm açmaz');
      const r = await yazT(ilk, null, [h('personel', 12, 5)]);
      assert.equal(tamam(await istek<YilButcesiCevabi>('onaylayan', 'GET', `/yil-butcesi?yil=${yil}&surumNo=1`)).butce?.id, b1.id);
      assert.equal((await istek('giren', 'GET', `/yil-butcesi?yil=${yil}&surumNo=9`)).durum, 404);
      assert.equal((await yaz(`/${r.id}/vazgec`, { surum: ilk.surum })).durum, 409, 'okunan sürüm eski');
      assert.equal((await yaz(`/${r.id}/baslangic`, { surum: r.surum })).durum, 422);
      tamam(await yaz(`/${r.id}/vazgec`, { surum: r.surum }));
    });
  });
});
