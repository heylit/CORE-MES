// 5104 D5: dönen aracın sonuçları. Mal stoktan yalnız depo çıkışında bir kez düşer; yapılamayan, yeniden giden, geri alınan ve yeniden girilen
// sonuç toplamı değiştirmez. Gerçek PostgreSQL ve gerçek stok uçları, uydurma yol ağı.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { aracaVer } from './araca-ver.ts';
import { sevkiyatIsleri } from './isler-tablosu.ts';
import { seferYaz, yolaCikti } from './sefer.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';
import { izgaraKaynagi } from './test-agi.ts';
import { soforAc } from './sofor-ortak.test.ts';
import type { Yazan } from './tum-isler.ts';

const kaynak = izgaraKaynagi(), PAROLA = 'dogru-parola-1';
let ortam: TestVeritabani, app: FastifyInstance;
let cerez = '', yonetici = 0, firma = 0, nokta = 0, raf = 0, k1 = 0, k2 = 0, ali = 0, veli = 0, sayac = 0;
const tx = <T>(is: (db: Db) => Promise<T>) => ortam.vt.tx(is);
const hepsi: Yazan = { kisiId: 0, yetkili: () => true };
const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await ortam.sahip.tek<{ id: number }>(sql, p))!.id;
async function gonder<T = Record<string, unknown>>(yol: string, govde?: unknown): Promise<{ durum: number; govde: T & { mesaj?: string } }> {
  const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }) });
  return { durum: c.statusCode, govde: c.json() };
}
async function tamam<T = Record<string, unknown>>(yol: string, govde?: unknown): Promise<T> { const c = await gonder<T>(yol, govde); assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; }

before(async () => {
  ortam = await testVeritabaniKur('sevkiyat_donus_sonucu');
  app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
  yonetici = await tx((db) => yoneticiOlustur(db, { ad: 'ORN Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
  const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
  cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
  [ali, veli] = await tx(async (db) => [await soforAc(db, 'ORN Şoför A'), await soforAc(db, 'ORN Şoför B')] as [number, number]);
  firma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Firma', 'musteri', $1) RETURNING id", [yonetici]);
  await tx((db) => sorgu.noktaEkle(db, { ad: 'ORN Fabrika', tur: 'fabrika', enlem: 39.90, boylam: 32.70, adres: null, durakSuresiDakika: 10, firmaId: null }));
  nokta = (await tx((db) => sorgu.noktaEkle(db, { ad: 'ORN Firma', tur: 'musteri', enlem: 39.92, boylam: 32.79, adres: null, durakSuresiDakika: 10, firmaId: firma }))).id;
  const arac = async (ad: string) => (await tx((db) => servis.aracEkle(db, {
    ad, tur: 'kamyonet', plaka: null, kapasiteKilogram: 1000, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null,
  }))).id;
  k1 = await arac('ORN Araç 1'); k2 = await arac('ORN Araç 2');
  await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
  raf = await tek("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ((SELECT depo_id FROM stok_konum WHERE kod = 'KABUL'), 'ORN-DS1', 'depo_zemini', 'ORN zemin') RETURNING id");
});
after(() => ortam.kaldir());

// Stokta 20 adet, 10 adetlik sipariş kalemi o günün işi: bütün akış buradan başlar.
async function siparisIsi(tarih: string): Promise<{ malzeme: number; satir: number; kalem: number; is: number }> {
  sayac += 1;
  const kod = `ornds-${String(sayac)}`;
  const malzeme = (await ortam.sahip.tek<{ no: number }>(
    `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id) VALUES ($1, 'ticari_mal', 'ORN-', $2, 'aktif', $3, $4, $4) RETURNING no`,
    [kod, sayac, JSON.stringify({ id: kod, com: { ad: 'ORN mal', birim: 'adet' } }), yonetici]))!.no;
  await tx(async (db) => {
    await db.sorgu(
      `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $3) RETURNING id),
         h AS (INSERT INTO stok_hareketi (zaman, tur, malzeme_id, hedef_konum_id, miktar, kisi_id, giris_kaynagi) VALUES (now(), 'giris', $1, $2, 20, $3, 'mal_kabul') RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [malzeme, raf, yonetici]);
    await db.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 20, now())", [malzeme, raf]);
  });
  const siparis = await tek(
    `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
     VALUES ($1, 'onayli', $2, current_date, current_date + 3, 20, $3, $3, now()) RETURNING id`, [`ORN-DS-${String(sayac)}`, firma, yonetici]);
  const satir = await tek("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, 10, 5, 'stok') RETURNING id", [siparis, malzeme]);
  const kalem = (await tamam<{ kalemIdleri: number[] }>('/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`siparis:${String(satir)}`], tasima: 'biz' })).kalemIdleri[0]!;
  const { is } = await tamam<{ is: { id: number } }>(`/sevkiyat/bekleyenler/${String(kalem)}/ise-cevir`, {
    tarih, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: nokta, agirlikKilogram: 10, paletSayisi: null, durakSuresiDakika: null,
    alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
  });
  return { malzeme, satir, kalem, is: is.id };
}
const stok = async (m: number): Promise<number> => Number((await ortam.sahip.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [m]))!.m);
const hareketler = async (m: number): Promise<number> => (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [m]))!.n;
const surum = async (tarih: string) => (await tx((db) => sorgu.planGetir(db, tarih)))?.surum ?? null;
const rota = async (tarih: string, aracId: number) => (await tx((db) => servis.gunPlani(db, tarih, kaynak))).rotalar.find((r) => r.aracId === aracId)!;
// İşler araca verilir, araç şoförüyle onaylanır.
async function onayla(tarih: string, aracId: number, isIdleri: number[]): Promise<void> {
  let s = await surum(tarih);
  await tx((db) => aracaVer(db, hepsi, tarih, { anahtarlar: [], isIdleri, aracId, amac: 'sure', surum: s }, kaynak, tarih));
  s = await surum(tarih); await tx((db) => seferYaz(db, hepsi, tarih, aracId, { surum: s, soforKisiId: aracId === k1 ? ali : veli, cikisSaati: null }, kaynak));
  s = await surum(tarih); await tx((db) => servis.onayla(db, tarih, s!, kaynak, yonetici, aracId));
}
const cikti = async (tarih: string, aracId: number) => { const s = await surum(tarih); await tx((db) => yolaCikti(db, yonetici, tarih, aracId, s!, kaynak, tarih)); };
const sonuc = (id: number, durum: 'tamamlandi' | 'yapilamadi' | 'yolda', tarih: string, not: string | null = null) => gonder(`/sevkiyat/isler/${String(id)}/durum`, { durum, tarih, not });
const depoCikisi = (kalem: number, adet?: number) => gonder(`/stok/depo-sevk/${String(kalem)}/cikis`, adet === undefined ? undefined : { adet });
const gorunen = async (id: number) => { const r = (await tx((db) => sevkiyatIsleri(db, { baslangic: '2000-01-01', bitis: '2099-12-31' }))).find((x) => x.is?.id === id)!; return [r.durum, r.aractaKaldi, r.yapilamadi?.not ?? null]; };

test('K17: durakların sonucu ayrı ayrı girilir: biri teslim, biri nedeniyle yapılamadı; hepsi girilince araç döner, yapılamayan yeniden araç bekler', async () => {
  const T = '2026-11-16', a = await siparisIsi(T), b = await siparisIsi(T);
  await onayla(T, k1, [a.is, b.is]);
  for (const x of [a, b]) assert.equal((await depoCikisi(x.kalem)).durum, 200);
  const once = await sonuc(a.is, 'tamamlandi', T);
  assert.deepEqual([once.durum, /yola çıkınca|yola çık/i.test(once.govde.mesaj ?? '')], [422, true], 'araç yola çıkmadan sonuç girilmez');
  await cikti(T, k1);
  assert.equal((await sonuc(a.is, 'tamamlandi', T)).durum, 200);
  assert.equal((await rota(T, k1)).dondu, false);
  assert.equal((await sonuc(b.is, 'yapilamadi', T, 'Kapalıydı')).durum, 200);
  assert.equal((await rota(T, k1)).dondu, true);
  assert.deepEqual([await gorunen(a.is), await gorunen(b.is)], [['tamamlandi', false, null], ['yuklendi', true, 'Kapalıydı']]);
  // Pencere yarıda kalıp yeniden gönderilirse yazılmış sonuç ikinci kez yazılmaz.
  const [stokOnce, hareketOnce] = [await stok(a.malzeme), await hareketler(a.malzeme)];
  assert.equal((await sonuc(a.is, 'tamamlandi', T)).durum, 422);
  assert.deepEqual([await stok(a.malzeme), await hareketler(a.malzeme)], [stokOnce, hareketOnce]);
});

test('K17: hiçbiri yapılamadıysa da araç döner; iki iş nedeniyle yeniden araç bekler, stok hareketi eklenmez', async () => {
  const T = '2026-11-21', a = await siparisIsi(T), b = await siparisIsi(T);
  await onayla(T, k1, [a.is, b.is]);
  for (const x of [a, b]) assert.equal((await depoCikisi(x.kalem)).durum, 200);
  const once = [await hareketler(a.malzeme), await hareketler(b.malzeme)];
  await cikti(T, k1);
  for (const x of [a, b]) assert.equal((await sonuc(x.is, 'yapilamadi', T, 'ORN yol kapalı')).durum, 200);
  assert.equal((await rota(T, k1)).dondu, true);
  for (const x of [a, b]) assert.deepEqual([await gorunen(x.is), await stok(x.malzeme)], [['yuklendi', true, 'ORN yol kapalı'], 10]);
  assert.deepEqual([await hareketler(a.malzeme), await hareketler(b.malzeme)], once);
});

test('K18: depodan çıkmış, götürülememiş mal ertesi gün yeniden gider; ikinci depo çıkışı istenmez, stok toplam bir kez düşer', async () => {
  const T = '2026-11-17', Y = '2026-11-18', x = await siparisIsi(T);
  await onayla(T, k1, [x.is]);
  assert.equal(await stok(x.malzeme), 20, 'onay stok yazmaz');
  assert.equal((await depoCikisi(x.kalem)).durum, 200);
  assert.equal(await stok(x.malzeme), 10);
  const hareket = await hareketler(x.malzeme);
  await cikti(T, k1);
  assert.equal((await sonuc(x.is, 'yapilamadi', T, 'Vakit yetmedi')).durum, 200);
  assert.deepEqual([await stok(x.malzeme), await gorunen(x.is)], [10, ['yuklendi', true, 'Vakit yetmedi']]);
  await onayla(Y, k2, [x.is]);
  assert.equal((await rota(Y, k2)).depoBekleyen, 0, 'ikinci depo çıkışı beklenmez');
  assert.equal((await depoCikisi(x.kalem)).durum, 409);
  await cikti(Y, k2);
  assert.equal((await sonuc(x.is, 'tamamlandi', Y)).durum, 200);
  assert.deepEqual([await stok(x.malzeme), await hareketler(x.malzeme), await gorunen(x.is)], [10, hareket, ['tamamlandi', false, 'Vakit yetmedi']], 'ilk denemenin nedeni kayıtta kalır');
});

test('K19: yanlış girilen sonuç düzeltilir, stok değişmez; iş başka araca verildiyse ilk sonuç nedeniyle geri alınmaz', async () => {
  const T = '2026-11-19', x = await siparisIsi(T);
  await onayla(T, k1, [x.is]);
  assert.equal((await depoCikisi(x.kalem)).durum, 200);
  const hareket = await hareketler(x.malzeme);
  await cikti(T, k1);
  assert.equal((await sonuc(x.is, 'tamamlandi', T)).durum, 200);
  assert.equal((await sonuc(x.is, 'yolda', T)).durum, 200);
  assert.deepEqual([(await rota(T, k1)).dondu, (await gorunen(x.is))[0]], [false, 'yolda']);
  assert.equal((await sonuc(x.is, 'yapilamadi', T, 'Kapalıydı')).durum, 200);
  await onayla(T, k2, [x.is]);
  const geri = await sonuc(x.is, 'yolda', T);
  assert.deepEqual([geri.durum, geri.govde.mesaj], [422, 'Geri alınacak teslim sonucu yok.']);
  assert.equal((await gorunen(x.is))[0], 'yuklendi', 'yeni araçtaki yeri değişmez');
  assert.deepEqual([await stok(x.malzeme), await hareketler(x.malzeme)], [10, hareket]);
});

test('Kısmi teslim: pencere adet almaz; depo çıkışı geri alınıp 6 adetle yeniden yapılır, kalan 4 stokta ve yeni işte durur', async () => {
  const T = '2026-11-20', x = await siparisIsi(T);
  await onayla(T, k1, [x.is]);
  assert.equal((await depoCikisi(x.kalem)).durum, 200);
  await cikti(T, k1);
  assert.equal((await sonuc(x.is, 'yapilamadi', T, 'ORN 6 adedi alındı')).durum, 200);
  assert.equal((await gonder(`/stok/depo-sevk/${String(x.kalem)}/geri-al`)).durum, 200);
  assert.equal(await stok(x.malzeme), 20);
  await onayla(T, k2, [x.is]);
  assert.equal((await depoCikisi(x.kalem, 6)).durum, 200);
  await cikti(T, k2);
  assert.equal((await sonuc(x.is, 'tamamlandi', T)).durum, 200);
  assert.equal(await stok(x.malzeme), 14);
  const kalan = (await tx((db) => sevkiyatIsleri(db, { baslangic: '2000-01-01', bitis: '2099-12-31' }))).filter((r) => r.siparisNo === `ORN-DS-${String(sayac)}` && r.durum !== 'tamamlandi');
  assert.deepEqual(kalan.map((r) => [Number(r.adet), r.durum]), [[4, 'hazir']]);
});
