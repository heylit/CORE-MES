import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { YilButcesiCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { birimCozucusuKaydet } from './servis.ts';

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
