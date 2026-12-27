import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { DosyalarCevabi, Klasor, KlasorlerCevabi, YetkiCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kayitKlasoruAc, toplantiKlasoruAdiniEsitle, toplantiKlasorunaDosyaEkle } from './disari.ts';
import type { ToplantiKlasoru } from './disari.ts';
import { KAYIT_ILETILERI, TOPLANTILAR_DUZEYLERI } from './kurallar.ts';

// 4146 (4129-5; KARAR 4129 md1 a, ADR 0030 eki): toplantı klasörü. Sentetik veri: ORN- adlar uydurmadır. Toplantılar'ın ucu yerine
// işlevler doğrudan çağrılır (yetki o uçtadır). TK numaraları.
const PAROLA = 'dogru-parola-1';
interface Oturum { cerez: string; id: number }
const pdf = (): Buffer => Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(600)]);

describe('toplantı klasörü (4146; gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Oturum;
  let depo: Oturum;
  let operator: Oturum;
  let satirsiz: Oturum;
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function girisYap(rolKodu: string): Promise<Oturum> {
    const kullaniciAdi = `toplanti-${(sayac += 1)}`;
    const id = await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const r = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await rolAta(db, yonetici.id, yeni, r?.id ?? 0);
      await rolAl(db, yonetici.id, yeni, yon?.id ?? 0);
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  const gonder = (o: Oturum, yol: string, govde: unknown = {}, yontem: 'POST' | 'PUT' = 'POST'): Promise<LightMyRequestResponse> =>
    app.inject({ method: yontem, url: `/api${yol}`, payload: govde as object, headers: { cookie: o.cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
  const oku = (o: Oturum, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: o.cerez } });
  const klasorler = async (o: Oturum): Promise<Klasor[]> => (await oku(o, '/ortak-dosyalar/klasorler')).json<KlasorlerCevabi>().klasorler;
  async function icerikGonder(o: Oturum): Promise<string> {
    const icerik = pdf();
    const ozet = createHash('sha256').update(icerik).digest('hex');
    const c = await app.inject({
      method: 'POST', url: `/api/dosyalar/${ozet}/parca`, payload: { sira: 0, toplam: 1, veri: icerik.toString('base64') }, headers: { cookie: o.cerez },
    });
    assert.equal(c.statusCode, 200, c.body);
    return ozet;
  }
  const kisi = async (o: Oturum): Promise<Kullanici> => {
    const k = await vt().tx((db) => kullaniciYukle(db, o.id));
    assert.ok(k);
    return k;
  };
  // Toplantılar'ın kopya ucu bunu çağırır: toplantı klasörü ve üstleri yoksa açılır, PDF toplantı klasörüne eklenir.
  const ekle = async (o: Oturum, t: ToplantiKlasoru, ad: string) => {
    const ozet = await icerikGonder(o);
    const k = await kisi(o);
    return vt().tx((db) => toplantiKlasorunaDosyaEkle(db, k, t, { ad, ozet }, () => undefined));
  };
  const T = (toplantiId: number, kayit: ToplantiKlasoru['kayit'] = null, baslik = 'ORN Haftalık üretim', tarih = '2026-12-02'): ToplantiKlasoru =>
    ({ toplantiId, tarih, baslik, kayit });
  const kaynakli = (tur: string, id: number | null) =>
    vt().tek<{ id: number; ad: string; ust_id: number | null; ozel_yetki: boolean }>(
      'SELECT id, ad, ust_id, ozel_yetki FROM ortak_dosyalar_klasor WHERE kaynak_tur = $1 AND COALESCE(kaynak_id, 0) = COALESCE($2::int, 0)', [tur, id],
    );

  before(async () => {
    ortam = await testVeritabaniKur('ortak_dosyalar_toplanti');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const ilkId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'toplanti-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'toplanti-yonetici', parola: PAROLA } });
    yonetici = { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id: ilkId };
    depo = await girisYap('depo');
    operator = await girisYap('operator');
    satirsiz = await girisYap('vardiya_sorumlusu');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('TK-1 göç: toplanti ve yıl kaynağı kimlikli, toplantilar kökte kimliksiz ya da kayıt altında kimlikli olabilir', async () => {
    const ekle_ = (tur: string, kaynakId: number | null) => vt().sorgu(
      `INSERT INTO ortak_dosyalar_klasor (ust_id, ad, ad_anahtari, ozel_yetki, olusturan_kisi_id, kaynak_tur, kaynak_id)
       VALUES (NULL, 'ORN x', 'orn x', true, $1, $2, $3)`, [yonetici.id, tur, kaynakId],
    );
    await assert.rejects(ekle_('toplanti', null), /ortak_dosyalar_klasor_kaynak_butun/);
    await assert.rejects(ekle_('toplanti-yili', null), /ortak_dosyalar_klasor_kaynak_butun/);
    await assert.rejects(ekle_('toplanti-baska', 5), /ortak_dosyalar_klasor_kaynak_(tur_degeri|butun)/);
    await ekle_('toplantilar', 77);
    await vt().sorgu("DELETE FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'toplantilar'");
  });

  test('TK-2 ana kaydı olmayan toplantı: kök "Toplantılar" > yıl > "<tarih> <başlık>"; kök Müşteriler düzeyleriyle, altı miras', async () => {
    const s = await ekle(yonetici, T(901), 'ORN-C-001 Rev B (işaretli).pdf');
    const kok = await kaynakli('toplantilar', null);
    const yil = await kaynakli('toplanti-yili', 2026);
    const t = await kaynakli('toplanti', 901);
    assert.ok(kok && yil && t);
    assert.deepEqual([kok.ad, kok.ust_id, kok.ozel_yetki], ['Toplantılar', null, true]);
    assert.deepEqual([yil.ad, yil.ust_id, yil.ozel_yetki], ['2026', kok.id, false]);
    assert.deepEqual([t.ad, t.ust_id, t.ozel_yetki], ['2026-12-02 ORN Haftalık üretim', yil.id, false]);
    assert.deepEqual([s.klasorId, s.surumSirasi], [t.id, 1]);
    const y = (await oku(yonetici, `/ortak-dosyalar/klasorler/${kok.id}/yetki`)).json<YetkiCevabi>();
    const kodlar = new Map((await vt().sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')).map((r) => [r.id, r.kod]));
    const beklenen = Object.fromEntries(Object.entries(TOPLANTILAR_DUZEYLERI).filter(([kod]) => [...kodlar.values()].includes(kod)));
    assert.deepEqual(Object.fromEntries(y.satirlar.map((x) => [kodlar.get(x.rolId), x.duzey])), beklenen);
    const ikinci = await ekle(yonetici, T(901), 'orn-c-001 rev b (İşaretli).pdf');
    assert.deepEqual([ikinci.dosyaId, ikinci.surumSirasi], [s.dosyaId, 2]);
  });

  test('TK-3 kitle kökten miras: depo görür ama elle ekleyemez, satırı olmayan rol görmez; sistem yolu düzeye takılmaz', async () => {
    const t = await kaynakli('toplanti', 901);
    const yol = `/ortak-dosyalar/klasorler/${t?.id ?? 0}/dosyalar`;
    const d = await oku(depo, yol);
    assert.equal(d.statusCode, 200, d.body);
    assert.equal(d.json<DosyalarCevabi>().klasor.duzey, 'gorur');
    assert.equal((await oku(satirsiz, yol)).statusCode, 404);
    assert.ok(!(await klasorler(satirsiz)).some((k) => k.kaynak?.tur === 'toplantilar'));
    const ozet = await icerikGonder(depo);
    assert.equal((await gonder(depo, `/ortak-dosyalar/klasorler/${t?.id ?? 0}/yukle`, { ad: 'ORN-elle.pdf', ozet })).statusCode, 403);
    const s = await ekle(operator, T(901), 'ORN-C-002 Rev A (işaretli).pdf');
    assert.equal(s.klasorId, t?.id);
  });

  test('TK-4 ana kaydın klasörü varsa onun altında "Toplantılar" > "<tarih> <başlık>"; yeni özel düzey açılmaz', async () => {
    assert.equal((await gonder(yonetici, '/ortak-dosyalar/ayarlar/kok-ac')).statusCode, 200);
    const z = { tur: 'proje' as const, firma: null, siparis: null, proje: { id: 7001, kod: 'ORN-P-501', ad: 'Flanş' } };
    const ac = await vt().tx((db) => kayitKlasoruAc(db, yonetici.id, z));
    assert.ok(ac.tamam);
    const s = await ekle(yonetici, T(902, { tur: 'proje', id: 7001 }, 'ORN Tasarım gözden geçirme', '2026-11-30'), 'ORN-C-003 Rev C (işaretli).pdf');
    const ara = await kaynakli('toplantilar', ac.klasorId);
    const t = await kaynakli('toplanti', 902);
    assert.ok(ara && t);
    assert.deepEqual([ara.ad, ara.ust_id, ara.ozel_yetki], ['Toplantılar', ac.klasorId, false]);
    assert.deepEqual([t.ad, t.ust_id, t.ozel_yetki], ['2026-11-30 ORN Tasarım gözden geçirme', ara.id, false]);
    assert.equal(s.klasorId, t.id);
    // Klasörü açılmamış kayıt kök yoluna düşer (kayıt klasörü toplantı adına açılmaz).
    await ekle(yonetici, T(903, { tur: 'siparis', id: 8888 }, 'ORN Sipariş gözden geçirme', '2025-01-15'), 'ORN-C-004 (işaretli).pdf');
    assert.equal((await kaynakli('toplanti', 903))?.ust_id, (await kaynakli('toplanti-yili', 2025))?.id);
    assert.equal(await kaynakli('siparis', 8888), null);
  });

  test('TK-5 aynı gün aynı başlıklı ikinci toplantı aynı yerde numaralı adla açılır', async () => {
    await ekle(yonetici, T(904), 'ORN-C-005 (işaretli).pdf');
    assert.equal((await kaynakli('toplanti', 904))?.ad, '2026-12-02 ORN Haftalık üretim (904)');
    assert.equal((await kaynakli('toplanti', 904))?.ust_id, (await kaynakli('toplanti', 901))?.ust_id);
  });

  test('TK-6 başlık değişince ad izler; çakışmada numaralı ada geçer; klasörsüz toplantı bildirilir; geçersiz tarih reddedilir', async () => {
    const t = await kaynakli('toplanti', 901);
    assert.deepEqual(await vt().tx((db) => toplantiKlasoruAdiniEsitle(db, T(901, null, 'ORN Haftalık üretim / sonuç'))), { tamam: true, klasorId: t?.id });
    assert.equal((await kaynakli('toplanti', 901))?.ad, '2026-12-02 ORN Haftalık üretim - sonuç');
    assert.deepEqual(await vt().tx((db) => toplantiKlasoruAdiniEsitle(db, T(904, null, 'ORN Haftalık üretim / sonuç'))), { tamam: true, klasorId: (await kaynakli('toplanti', 904))?.id });
    assert.equal((await kaynakli('toplanti', 904))?.ad, '2026-12-02 ORN Haftalık üretim - sonuç (904)');
    // Numaralı klasör başlık değişmeden eşitlenince adını korur; düz ad boşalsa da düz ada dönmez.
    await vt().tx((db) => toplantiKlasoruAdiniEsitle(db, T(901, null, 'ORN Başka')));
    assert.deepEqual(await vt().tx((db) => toplantiKlasoruAdiniEsitle(db, T(904, null, 'ORN Haftalık üretim / sonuç'))), { tamam: true, klasorId: (await kaynakli('toplanti', 904))?.id });
    assert.equal((await kaynakli('toplanti', 904))?.ad, '2026-12-02 ORN Haftalık üretim - sonuç (904)');
    // Düz ad da numaralı ad da doluysa ad değişmez, sonuç bildirilir.
    const elle = await gonder(yonetici, '/ortak-dosyalar/klasorler', { ustId: t?.ust_id ?? 0, ad: '2026-12-02 ORN Başka (904)' });
    assert.equal(elle.statusCode, 200, elle.body);
    assert.deepEqual(await vt().tx((db) => toplantiKlasoruAdiniEsitle(db, T(904, null, 'ORN Başka'))), { tamam: false, neden: KAYIT_ILETILERI.adCakisti });
    assert.equal((await kaynakli('toplanti', 904))?.ad, '2026-12-02 ORN Haftalık üretim - sonuç (904)');
    assert.deepEqual(await vt().tx((db) => toplantiKlasoruAdiniEsitle(db, T(999))), { tamam: false, neden: KAYIT_ILETILERI.toplantiKlasoruYok });
    await assert.rejects(ekle(yonetici, T(905, null, 'ORN', '2026-02-30'), 'ORN.pdf'), { message: KAYIT_ILETILERI.toplantiTarihi });
    assert.equal(await kaynakli('toplanti', 905), null);
  });

  test('TK-7 üst düzeyde aynı adlı kişi klasörü varken kök açılmaz, birleştirilmez', async () => {
    const kok = await kaynakli('toplantilar', null);
    await vt().sorgu('UPDATE ortak_dosyalar_klasor SET kaynak_tur = NULL WHERE id = $1', [kok?.id ?? 0]);
    await assert.rejects(ekle(yonetici, T(906), 'ORN.pdf'), { message: KAYIT_ILETILERI.toplantiKokAdiDolu });
    assert.equal(await kaynakli('toplantilar', null), null);
  });
});
