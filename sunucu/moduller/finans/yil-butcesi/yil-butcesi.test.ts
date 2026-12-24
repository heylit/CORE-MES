import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { GecerliButce, YilButcesiCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { birimCozucusuKaydet, gecerliButce } from './servis.ts';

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
    const b2 = (await vt().tek<{ id: number }>('INSERT INTO finans_yil_butcesi (yil, surum_no, hazirlayan_id) VALUES ($1, 2, $2) RETURNING id', [yil, yoneticiId]))!.id;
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
});
