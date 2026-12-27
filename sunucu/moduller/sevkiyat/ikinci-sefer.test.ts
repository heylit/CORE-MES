// 5104 D3c: dönen araç aynı gün ikinci sefere çıkar; ilk sefer olduğu gibi kalır. Gerçek PostgreSQL, uydurma yol ağı.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { GunPlaniCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { aracaVer } from './araca-ver.ts';
import { hafta } from './hafta.ts';
import { sevkiyatIsleri } from './isler-tablosu.ts';
import { yeniSeferCikisi, yeniSeferEngeli } from './kurallar.ts';
import { seferYaz, yeniSefer, yeniSeferiKaldir, yolaCikti, yolaCikisiGeriAl } from './sefer.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';
import { kontrolIsleri } from './sorgular/kontrol-listesi/sorgular.ts';
import { izgaraKaynagi } from './test-agi.ts';
import { soforAc } from './sofor-ortak.test.ts';
import type { Yazan } from './tum-isler.ts';

const kaynak = izgaraKaynagi();
let ortam: TestVeritabani;
let firma = 0, k1 = 0, k2 = 0, noktaA = 0, noktaB = 0, ofis = 0, ali = 0, veli = 0;
const tx = <T>(is: (db: Db) => Promise<T>) => ortam.vt.tx(is);
const hepsi: Yazan = { kisiId: 0, yetkili: () => true };

before(async () => {
  ortam = await testVeritabaniKur('sevkiyat_ikinci_sefer');
  [ofis, ali, veli] = await tx(async (db) => [await soforAc(db, 'ORN Ofis'), await soforAc(db, 'ORN Şoför A'), await soforAc(db, 'ORN Şoför B')] as [number, number, number]);
  firma = (await ortam.sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Firma', 'musteri', $1) RETURNING id", [ofis]))!.id;
  const nokta = async (ad: string, tur: 'fabrika' | 'diger', satir: number, sutun: number) =>
    (await tx((db) => sorgu.noktaEkle(db, { ad, tur, enlem: 39.90 + satir * 0.01, boylam: 32.70 + sutun * 0.01, adres: null, durakSuresiDakika: 10, firmaId: null }))).id;
  await nokta('ORN Fabrika', 'fabrika', 0, 0); noktaA = await nokta('ORN A', 'diger', 2, 9); noktaB = await nokta('ORN B', 'diger', 9, 3);
  const arac = async (ad: string) => (await tx((db) => servis.aracEkle(db, {
    ad, tur: 'kamyonet', plaka: null, kapasiteKilogram: 1000, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null,
  }))).id;
  k1 = await arac('ORN Araç 1'); k2 = await arac('ORN Araç 2');
});
after(() => ortam.kaldir());

const govdeIs = (tarih: string, nokta: number) => ({
  tarih, tur: 'teslimat' as const, alisNoktasiId: null, birakisNoktasiId: nokta, agirlikKilogram: 10, paletSayisi: null, durakSuresiDakika: null,
  alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: 'ORN iş', sabitAracId: null,
});
const isAc = async (tarih: string, nokta = noktaA) => (await tx((db) => servis.isEkle(db, govdeIs(tarih, nokta)))).id;
const plan = (tarih: string) => tx((db) => servis.gunPlani(db, tarih, kaynak));
const surum = async (tarih: string) => (await tx((db) => sorgu.planGetir(db, tarih)))?.surum ?? null;
const rota = (p: GunPlaniCevabi, aracId: number) => p.rotalar.find((r) => r.aracId === aracId)!;
const isleri = (p: GunPlaniCevabi, aracId: number) => rota(p, aracId).ogeler.flatMap((o) => ('isId' in o ? [o.isId] : []));
const durum = async (id: number) => (await tx((db) => sorgu.isGetir(db, id)))!.durum;
// Ekran gibi: günün bütün araçları gider; verilmeyen araç olduğu gibi kalır.
const kaydet = async (tarih: string, yuk: Record<number, number[]>) => {
  const p = await plan(tarih), taslak = (l: number[]) => l.map((isId) => ({ isId, alis: false }));
  const rotalar = [k1, k2].map((aracId) => ({ aracId, kilitli: false, ogeler: yuk[aracId] === undefined ? rota(p, aracId).ogeler : taslak(yuk[aracId]) }));
  return tx((db) => servis.kaydet(db, tarih, { amac: 'sure', surum: p.surum, rotalar }, kaynak));
};
const sofor = async (tarih: string, aracId: number, soforKisiId: number | null, cikisSaati: string | null = null) => { const s = await surum(tarih); return tx((db) => seferYaz(db, hepsi, tarih, aracId, { surum: s, soforKisiId, cikisSaati }, kaynak)); };
const onayla = async (tarih: string, aracId: number | null) => { const s = await surum(tarih); return tx((db) => servis.onayla(db, tarih, s!, kaynak, ofis, aracId)); };
const cikti = async (tarih: string, aracId: number) => { const s = await surum(tarih); return tx((db) => yolaCikti(db, ofis, tarih, aracId, s!, kaynak, tarih)); };
const ver = async (tarih: string, isIdleri: number[], aracId: number | null) => { const s = await surum(tarih); return tx((db) => aracaVer(db, hepsi, tarih, { anahtarlar: [], isIdleri, aracId, amac: 'sure', surum: s }, kaynak, tarih)); };
const sonuc = (id: number, d: 'tamamlandi' | 'yapilamadi' | 'yolda' | 'havuzda', tarih: string) => tx((db) => servis.isDurumuDegistir(db, id, { durum: d, tarih, not: null }, ofis));
const kalemBagla = async (isId: number) => (await ortam.sahip.tek<{ id: number }>(
  "INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, adet, istenen_tarih, elle_turu, aciklama, tasima, serbest_zamani, is_id) VALUES ('elle', 'gidis', $2, 3, '2026-12-10', 'diger', 'ORN kalem', 'biz', '2026-11-01T06:00:00Z', $1) RETURNING id", [isId, firma]))!.id;
const depodanCikar = (kalemId: number, ne = 'now()') => ortam.sahip.sorgu(`UPDATE sevkiyat_bekleyen SET depo_zamani = ${ne}, depo_kisi_id = $2 WHERE id = $1`, [kalemId, ofis]);
const kaldir = async (tarih: string, aracId: number) => { const s = await surum(tarih); return tx((db) => servis.onayiKaldir(db, tarih, s!, kaynak, ofis, aracId)); };
const yeni = async (tarih: string, aracId: number, simdi = 0, bugun = tarih) => { const s = await surum(tarih); return tx((db) => yeniSefer(db, tarih, aracId, s!, kaynak, { bugun, simdi })); };
const sil = async (tarih: string, aracId: number) => { const s = await surum(tarih); return tx((db) => yeniSeferiKaldir(db, tarih, aracId, s!, kaynak)); };
const seferler = (tarih: string) => ortam.sahip.sorgu<{ arac: number; sefer: number; sofor: number | null; onayli: boolean; yolda: boolean; isler: number[] | null }>(
  `SELECT a.arac_id AS arac, a.sefer_no AS sefer, a.sofor_kisi_id AS sofor, a.onaylandi IS NOT NULL AS onayli, a.yola_cikis IS NOT NULL AS yolda,
          (SELECT array_agg(d.is_id ORDER BY d.sira) FROM sevkiyat_plan_duragi d WHERE d.plan_id = a.plan_id AND d.arac_id = a.arac_id AND d.sefer_no = a.sefer_no) AS isler
     FROM sevkiyat_plan_araci a JOIN sevkiyat_plani p ON p.id = a.plan_id WHERE p.tarih = $1 ORDER BY 1, 2`, [tarih]);
// Araç 1 onaylandı, yola çıktı, işini bitirdi ve döndü.
const donmus = async (tarih: string) => {
  const a = await isAc(tarih);
  await kaydet(tarih, { [k1]: [a] }); await sofor(tarih, k1, ali); await onayla(tarih, k1); await cikti(tarih, k1); await sonuc(a, 'tamamlandi', tarih);
  return a;
};

test('Yeni sefer kuralı ve önerilen çıkış saati', () => {
  assert.match(yeniSeferEngeli({ yolda: false, sonucsuz: 0 })!, /yola çıkmadı/);
  assert.match(yeniSeferEngeli({ yolda: true, sonucsuz: 2 })!, /2 iş/);
  assert.equal(yeniSeferEngeli({ yolda: true, sonucsuz: 0 }), null);
  const a = { musaitBaslangic: '08:00', musaitBitis: '18:00' };
  assert.deepEqual([yeniSeferCikisi(721, 700, a), yeniSeferCikisi(725, 700, a), yeniSeferCikisi(690, 700, a), yeniSeferCikisi(1079, 700, a), yeniSeferCikisi(1438, 700, a)], ['12:05', '12:05', null, null, null]);
});

test('K13b: araç dönmeden yeni sefer açılmaz; dönünce boş, onaysız ve aynı şoförle açılır, ilk sefer değişmez', async () => {
  const T = '2026-11-02', a = await isAc(T), b = await isAc(T, noktaB);
  await kaydet(T, { [k1]: [a, b] }); await sofor(T, k1, ali);
  await assert.rejects(yeni(T, k1), /yola çıkmadı/);
  await onayla(T, k1); await assert.rejects(yeni(T, k1), /yola çıkmadı/);
  await depodanCikar(await kalemBagla(a));
  await cikti(T, k1); await sonuc(a, 'tamamlandi', T);
  await assert.rejects(yeni(T, k1), /sonucu girilmemiş 1 iş/);
  assert.equal(rota(await plan(T), k1).dondu, false);
  await sonuc(b, 'yapilamadi', T);
  assert.equal(rota(await plan(T), k1).dondu, true);
  await assert.rejects(ver(T, [b], k1), /Yeni sefer/);
  const eski = await surum(T);
  await assert.rejects(tx((db) => yeniSefer(db, T, k1, eski! - 1, kaynak, { bugun: T, simdi: 0 })), /bu arada değiştirildi/);
  await assert.rejects(yeni(T, k1, 0, '2026-11-03'), /Geçmiş güne/);
  // Bütün sütunlar: onay, şoför, çıkış saati, yola çıkış anı ve çıkaran.
  const ilkSatir = () => ortam.sahip.tek('SELECT to_jsonb(a) AS satir FROM sevkiyat_plan_araci a JOIN sevkiyat_plani p ON p.id = a.plan_id WHERE p.tarih = $1 AND a.arac_id = $2 AND a.sefer_no = 1', [T, k1]);
  const once = (await seferler(T))[0], ilkOnce = await ilkSatir();
  const p = await yeni(T, k1), r = rota(p, k1);
  assert.deepEqual([r.seferNo, r.dondu, r.ogeler, r.onaylandi, r.sofor?.id, r.yolaCikis, p.sonuclar], [2, false, [], null, ali, null, []]);
  assert.deepEqual(p.oncekiSeferler.map((o) => [o.aracId, o.seferNo, o.sofor, o.yolaCikis !== null, o.isler]), [[k1, 1, 'ORN Şoför A', true, [{ isId: a, sonuc: 'tamamlandi' }, { isId: b, sonuc: 'yapilamadi' }]]]);
  // Götürülemeyen iş aynı aracın ikinci seferine girer; onayı, şoförü ve sonucu kendinindir.
  const kalem = await kalemBagla(b);
  await ver(T, [b], k1); await sofor(T, k1, veli); await onayla(T, k1);
  assert.deepEqual([await durum(a), await durum(b), rota(await plan(T), k1).depoBekleyen], ['tamamlandi', 'yolda', 1]);
  await assert.rejects(cikti(T, k1), /1 kalem/);
  await kaldir(T, k1);
  assert.deepEqual([await durum(a), await durum(b)], ['tamamlandi', 'planlandi']);
  await onayla(T, k1); await depodanCikar(kalem);
  assert.equal(rota(await sofor(T, k1, ali, '15:00'), k1).cikisSaati, '15:00');
  await sofor(T, k1, veli); await cikti(T, k1);
  const s = await surum(T);
  assert.equal(rota(await tx((db) => yolaCikisiGeriAl(db, T, k1, s!, kaynak)), k1).yolaCikis, null);
  await cikti(T, k1);
  assert.deepEqual(await ilkSatir(), ilkOnce, 'ikinci seferin onayı, şoförü, saati ve yola çıkışı ilk sefere yazılmaz');
  assert.deepEqual((await tx((db) => kontrolIsleri(db, [a, b]))).map((x) => [x.aracId, x.seferNo]), [[k1, 1], [k1, 2]]);
  await sonuc(b, 'tamamlandi', T);
  assert.deepEqual(await seferler(T), [once, { arac: k1, sefer: 2, sofor: veli, onayli: true, yolda: true, isler: [b] }]);
  const son = await plan(T);
  assert.deepEqual([son.sonuclar, son.oncekiSeferler[0]!.isler[1]], [[{ aracId: k1, isId: b, sonuc: 'tamamlandi', not: null }], { isId: b, sonuc: 'yapilamadi' }]);
  const satir = (await tx((db) => sevkiyatIsleri(db, { baslangic: '2000-01-01', bitis: '2099-12-31' }))).filter((x) => x.is?.id === a || x.is?.id === b);
  assert.deepEqual([a, b].map((id) => satir.find((x) => x.is!.id === id)!.arac).map((x) => [x?.seferNo, x?.sira]), [[1, 1], [2, 1]], 'durak numarası her seferde baştan başlar');
  assert.equal(rota(await yeni(T, k1), k1).seferNo, 3, 'üçüncü sefer de açılır');
});

test('K13b: dağıtma, kayıt ve hafta yalnız yeni seferi yazar; ikinci sefer dönüşten önce başlamaz', async () => {
  const T = '2026-11-04', a = await donmus(T), c = await isAc(T, noktaB);
  await sofor(T, k2, veli);
  const bos = await yeni(T, k1), donus = (await tx(async (db) => servis.gunVerisi(db, T, await sorgu.planGetir(db, T)))).oncekiDonus.get(k1)!;
  assert.ok(donus > 8 * 60);
  assert.ok(!bos.bekleyen.includes(a));
  const s = await surum(T);
  const p = await tx((db) => servis.dagit(db, T, { amac: 'sure', kilitliAraclar: [k2], surum: s }, 'dagit', kaynak));
  assert.ok(isleri(p, k1).includes(c));
  assert.ok(rota(p, k1).hesap!.cikis >= donus, 'yükleme dönüşten sonra başlar');
  await kaydet(T, { [k1]: [c] });
  assert.deepEqual((await seferler(T)).filter((x) => x.arac === k1).map((x) => [x.sefer, x.isler, x.onayli]), [[1, [a], true], [2, [c], false]]);
  const gun = async () => (await tx((db) => hafta(db, T, T))).gunler.find((g) => g.tarih === T)!;
  assert.deepEqual([(await gun()).plan, (await gun()).aracSayisi], ['taslak', 1]);
  await assert.rejects(sofor(T, k1, ali, '08:00'), /önceki seferinden yaklaşık/);
  assert.equal(rota(await sofor(T, k1, ali, '15:00'), k1).cikisSaati, '15:00');
  // Şoförü boşaltılmış yeni sefer de kayıtta silinmez, işler ilk sefere yazılmaz.
  await sofor(T, k1, null); await kaydet(T, { [k1]: [] }); await kaydet(T, { [k1]: [c] });
  await kaydet(T, { [k1]: [] });
  assert.deepEqual([rota(await plan(T), k1).seferNo, await durum(c), await durum(a)], [2, 'havuzda', 'tamamlandi']);
});

test('K13b: geç dönen araçta çıkış şimdiki saatle açılır; yeni sefer boşken kaldırılır, işliyken kaldırılmaz', async () => {
  const T = '2026-11-05', a = await donmus(T), c = await isAc(T);
  await assert.rejects(sil(T, k1), /yeni sefer yok/);
  assert.equal(rota(await yeni(T, k1, 15 * 60 + 2), k1).cikisSaati, '15:05');
  await ver(T, [c], k1);
  await assert.rejects(sil(T, k1), /iş var/);
  await kaydet(T, { [k1]: [] });
  const p = await sil(T, k1);
  assert.deepEqual([rota(p, k1).seferNo, isleri(p, k1), p.sonuclar.map((x) => x.isId), p.oncekiSeferler], [1, [a], [a], []]);
});

test('K13b: ikinci sefer açıkken ilk seferin sonucu geri alınırsa iş ilk seferde kalır, ikincinin onayı durur', async () => {
  const T = '2026-11-07', a = await donmus(T), c = await isAc(T);
  await yeni(T, k1); await ver(T, [c], k1);
  await sonuc(a, 'yolda', T);
  const p = await plan(T);
  assert.deepEqual([p.bekleyen.includes(a), isleri(p, k1), p.oncekiSeferler[0]!.isler], [false, [c], [{ isId: a, sonuc: null }]]);
  await assert.rejects(onayla(T, k1), /önceki seferde sonucu girilmemiş/);
  await sonuc(a, 'tamamlandi', T); await onayla(T, k1);
  assert.equal(await durum(c), 'yolda');
});

test('K13b: sonucu hesaplanandan erken yazılan araç erken dönmüş sayılır; geç yazılan sonuç dönüşü ötelemez', async () => {
  const T = '2026-11-12', a = await donmus(T); await yeni(T, k1);
  const son = (await ortam.sahip.tek<{ ayrilis: number }>("SELECT (extract(epoch FROM d.tahmini_ayrilis - p.tarih::timestamptz) / 60)::float8 AS ayrilis FROM sevkiyat_plan_duragi d JOIN sevkiyat_plani p ON p.id = d.plan_id WHERE d.is_id = $1", [a]))!.ayrilis;
  const donus = async (sonuc: number) => {
    await ortam.sahip.sorgu("UPDATE sevkiyat_plan_duragi d SET sonuc_zamani = p.tarih::timestamptz + make_interval(secs => $2::float8 * 60) FROM sevkiyat_plani p WHERE p.id = d.plan_id AND d.is_id = $1", [a, sonuc]);
    return (await tx(async (db) => servis.gunVerisi(db, T, await sorgu.planGetir(db, T)))).oncekiDonus.get(k1)!;
  };
  const [zamaninda, erken, gec] = [await donus(son), await donus(son - 15), await donus(son + 90)];
  assert.ok(zamaninda > son, 'dönüş yolu son durağın üstüne eklenir');
  assert.deepEqual([Math.round(zamaninda - erken), Math.round(gec - zamaninda)], [15, 0]);
});

test('K13b: çıkış saati yalnız bugün önerilir; pasif araca yeni sefer açılmaz', async () => {
  const T = '2026-11-13'; await donmus(T);
  assert.equal(rota(await yeni(T, k1, 15 * 60 + 2, '2026-11-12'), k1).cikisSaati, null);
  await sil(T, k1);
  await ortam.sahip.sorgu('UPDATE sevkiyat_araci SET aktif = false WHERE id = $1', [k1]);
  try { await assert.rejects(yeni(T, k1, 15 * 60 + 2), /Araç aktif değil/); } finally { await ortam.sahip.sorgu('UPDATE sevkiyat_araci SET aktif = true WHERE id = $1', [k1]); }
  assert.equal(rota(await yeni(T, k1, 15 * 60 + 2), k1).cikisSaati, '15:05');
});

test('K13b: aynı anda iki "Yeni sefer"den biri kabul edilir', async () => {
  const T = '2026-11-09'; await donmus(T);
  assert.deepEqual((await Promise.allSettled([yeni(T, k1), yeni(T, k1)])).map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  assert.equal((await seferler(T)).length, 2);
});

test('K13b: bütünü onaylı eski günde yeni sefer açılmaz', async () => {
  const T = '2026-11-10'; await donmus(T);
  await ortam.sahip.sorgu('UPDATE sevkiyat_plani SET onaylandi = now() WHERE tarih = $1', [T]);
  await assert.rejects(yeni(T, k1), /birlikte verilmiş/);
});
