// 5104 D3b: onay araç başınadır. Araçlı her testte iki araç vardır; biri onaylıyken öteki serbesttir. Gerçek PostgreSQL, uydurma yol ağı.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { GunPlaniCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { aracaVer } from './araca-ver.ts';
import { hafta } from './hafta.ts';
import { sevkiyatIsleri } from './isler-tablosu.ts';
import { seferYaz, yolaCikisiGeriAl, yolaCikti } from './sefer.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';
import { kontrolIsleri } from './sorgular/kontrol-listesi/sorgular.ts';
import { izgaraKaynagi } from './test-agi.ts';
import { soforAc } from './sofor-ortak.test.ts';
import { depoCikisiniGeriAl, type Yazan } from './tum-isler.ts';

const kaynak = izgaraKaynagi();
let ortam: TestVeritabani;
let firma = 0, k1 = 0, k2 = 0, noktaA = 0, noktaB = 0, ofis = 0, ali = 0, veli = 0;
const tx = <T>(is: (db: Db) => Promise<T>) => ortam.vt.tx(is);
const hepsi: Yazan = { kisiId: 0, yetkili: () => true };

before(async () => {
  ortam = await testVeritabaniKur('sevkiyat_arac_onayi');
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
const sofor = async (tarih: string, aracId: number, soforKisiId: number, cikisSaati: string | null = null) => { const s = await surum(tarih); return tx((db) => seferYaz(db, hepsi, tarih, aracId, { surum: s, soforKisiId, cikisSaati }, kaynak)); };
const onayla = async (tarih: string, aracId: number | null) => { const s = await surum(tarih); return tx((db) => servis.onayla(db, tarih, s!, kaynak, ofis, aracId)); };
const kaldir = async (tarih: string, aracId: number | null) => { const s = await surum(tarih); return tx((db) => servis.onayiKaldir(db, tarih, s!, kaynak, ofis, aracId)); };
const cikti = async (tarih: string, aracId: number) => { const s = await surum(tarih); return tx((db) => yolaCikti(db, ofis, tarih, aracId, s!, kaynak, tarih)); };
const ver = async (tarih: string, isIdleri: number[], aracId: number | null) => { const s = await surum(tarih); return tx((db) => aracaVer(db, hepsi, tarih, { anahtarlar: [], isIdleri, aracId, amac: 'sure', surum: s }, kaynak, tarih)); };
const sonuc = (id: number, d: 'tamamlandi' | 'yapilamadi' | 'yolda' | 'havuzda', tarih: string) => tx((db) => servis.isDurumuDegistir(db, id, { durum: d, tarih, not: null }, ofis));
const kalemBagla = async (isId: number) => (await ortam.sahip.tek<{ id: number }>(
  "INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, adet, istenen_tarih, elle_turu, aciklama, tasima, serbest_zamani, is_id) VALUES ('elle', 'gidis', $2, 3, '2026-12-10', 'diger', 'ORN kalem', 'biz', '2026-11-01T06:00:00Z', $1) RETURNING id", [isId, firma]))!.id;
const depodanCikar = (kalemId: number, ne = 'now()') => ortam.sahip.sorgu(`UPDATE sevkiyat_bekleyen SET depo_zamani = ${ne}, depo_kisi_id = $2 WHERE id = $1`, [kalemId, ofis]);
const tetikli = async (id: number) => (await ortam.sahip.tek<{ t: boolean }>('SELECT tetiklendi IS NOT NULL AS t FROM sevkiyat_isi WHERE id = $1', [id]))!.t;
const kisit = (ad: string) => (h: unknown) => (h as { constraint?: string }).constraint === ad;
// Araç 1 onaylı, araç 2 taslak. Araç 1'in işi a, araç 2'nin işi b.
const yarimGun = async (tarih: string) => {
  const a = await isAc(tarih), b = await isAc(tarih, noktaB);
  await kaydet(tarih, { [k1]: [a], [k2]: [b] });
  await sofor(tarih, k1, ali); await sofor(tarih, k2, veli);
  await onayla(tarih, k1);
  return { a, b };
};

test('K8: araç 1 onaylıyken araç 2 düzenlenir, dağıtılır, iş eklenir ve çıkar; araç 1 aynı kalır', async () => {
  const T = '2026-11-02', { a, b } = await yarimGun(T), c = await isAc(T), once = rota(await plan(T), k1);
  assert.ok(once.onaylandi && once.onaySaatleri![0]);
  const adimlar: [string, () => Promise<unknown>][] = [
    ['kaydet', () => kaydet(T, { [k2]: [c, b] })],
    ['işi çıkar', () => kaydet(T, { [k2]: [b] })],
    ['araca ver', () => ver(T, [c], k2)],
    ['başka güne taşı', async () => { const i = (await tx((db) => sorgu.isGetir(db, c)))!; return tx((db) => servis.isGuncelle(db, c, { ...govdeIs('2026-11-03', noktaA), surum: i.surum })); }],
    ['geri getir', async () => { const i = (await tx((db) => sorgu.isGetir(db, c)))!; return tx((db) => servis.isGuncelle(db, c, { ...govdeIs(T, noktaA), surum: i.surum })); }],
    ['dağıt', async () => { const s = await surum(T); return tx((db) => servis.dagit(db, T, { amac: 'sure', kilitliAraclar: [], surum: s }, 'dagit', kaynak)); }],
    ['iptal', () => tx((db) => servis.isIptalEt(db, c))],
    ['araç 2 şoförü', () => sofor(T, k2, veli, '14:00')],
  ];
  for (const [ad, adim] of adimlar) {
    await adim();
    const p = await plan(T);
    assert.deepEqual(rota(p, k1), once, `${ad}: araç 1 değişmez`);
    assert.equal(await durum(a), 'yolda', `${ad}: araç 1'in işi`);
    assert.ok(isleri(p, k2).includes(b), `${ad}: araç 2'nin işi durur`);
  }
  assert.equal(await durum(b), 'planlandi');
});

test('K8: "Araçlara dağıt" onaylı araca iş koymaz', async () => {
  const T = '2026-11-04', { a, b } = await yarimGun(T), c = await isAc(T);
  const p = await ver(T, [c], null);
  assert.deepEqual([isleri(p, k1), isleri(p, k2).sort()], [[a], [b, c].sort()]);
});

test('K9: onaylanan aracın işleri depoya düşer, öteki aracınkiler düşmez; öteki araç eksik diye onay durmaz', async () => {
  const T = '2026-11-05', a = await isAc(T), b = await isAc(T, noktaB);
  await kaydet(T, { [k1]: [a], [k2]: [b] }); await sofor(T, k1, ali);
  await kalemBagla(a); await kalemBagla(b);
  const once = await plan(T);
  assert.deepEqual([rota(once, k1).onayEngelleri, rota(once, k2).onayEngelleri, once.onayEngelleri], [[], ['ORN Araç 2: şoför seçilmedi.'], ['ORN Araç 2: şoför seçilmedi.']]);
  await assert.rejects(onayla(T, k2), /şoför seçilmedi/);
  const p = await onayla(T, k1);
  assert.deepEqual([rota(p, k1).onaylandi !== null, rota(p, k2).onaylandi, p.onaylandi], [true, null, null]);
  assert.deepEqual([await durum(a), await durum(b), await tetikli(a), await tetikli(b)], ['yolda', 'planlandi', true, false]);
  await assert.rejects(onayla(T, k1), /zaten onaylı/);
  await sofor(T, k2, veli);
  assert.deepEqual((await onayla(T, null)).rotalar.map((r) => r.onaylandi !== null), [true, true]);
  await assert.rejects(onayla(T, null), /zaten onaylı/);
});

test('K9: aynı şoför onaylı araçla çakışan saatte ikinci araca onaylatılmaz', async () => {
  const T = '2026-11-06'; await yarimGun(T); await sofor(T, k2, ali);
  await assert.rejects(onayla(T, k2), /aynı saatlerde iki araçta/);
});

test('K11: onaylı araca iş eklenmez, araçtan iş alınmaz, sırası değişmez, işi başka araca ya da güne geçmez; neden yazar', async () => {
  const T = '2026-11-09', { a, b } = await yarimGun(T), c = await isAc(T);
  await assert.rejects(ver(T, [c], k1), /ORN|Araç onaylı/);
  await assert.rejects(ver(T, [a], k2), /onayını kaldırın/);
  await assert.rejects(kaydet(T, { [k1]: [a, c] }), /ORN Araç 1: Araç onaylı/);
  await assert.rejects(kaydet(T, { [k1]: [] }), /ORN Araç 1: Araç onaylı/);
  const s = await surum(T);
  await assert.rejects(tx((db) => servis.kaydet(db, T, { amac: 'sure', surum: s, rotalar: [{ aracId: k2, kilitli: false, ogeler: [{ isId: b, alis: false }, { isId: a, alis: false }] }] }, kaynak)), /onaylı araçta/);
  const i = (await tx((db) => sorgu.isGetir(db, a)))!;
  await assert.rejects(tx((db) => servis.isGuncelle(db, a, { ...govdeIs('2026-11-10', noktaA), surum: i.surum })));
  await assert.rejects(ver('2026-11-10', [a], k2), /onayını kaldırın/);
  assert.deepEqual([isleri(await plan(T), k1), await durum(a), await durum(b), await durum(c)], [[a], 'yolda', 'planlandi', 'havuzda']);
});

test('K11: onaydan sonra depo çıkışı yapılan araçta onay kalkmaz; çıkış geri alınınca kalkar, iş eklenir, yeniden onaylanır; öteki araç etkilenmez', async () => {
  const T = '2026-11-10', a = await isAc(T), b = await isAc(T, noktaB);
  await kaydet(T, { [k1]: [a], [k2]: [b] }); await sofor(T, k1, ali); await sofor(T, k2, veli);
  const g = await kalemBagla(a);
  await onayla(T, null); await depodanCikar(g);
  await assert.rejects(kaldir(T, k1), /depo çıkışını geri alın/);
  await assert.rejects(kaldir(T, null), /depo çıkışını geri alın/);
  assert.equal(rota(await kaldir(T, k2), k2).onaylandi, null);
  await tx((db) => depoCikisiniGeriAl(db, g));
  const p = await kaldir(T, k1);
  assert.deepEqual([rota(p, k1).onaylandi, rota(p, k1).onaySaatleri, await durum(a), await tetikli(a)], [null, null, 'planlandi', false]);
  const c = await isAc(T);
  await ver(T, [c], k1);
  assert.equal(isleri(await onayla(T, k1), k1).length, 2);
  assert.deepEqual([await durum(a), await durum(c), await tetikli(a)], ['yolda', 'yolda', true]);
});

test('K11: onaydan önce erken çıkışla yüklenen iş onayı kilitlemez', async () => {
  const T = '2026-11-11', a = await isAc(T);
  await kaydet(T, { [k1]: [a] }); await sofor(T, k1, ali);
  const g = await kalemBagla(a); await depodanCikar(g, "'2026-11-01T06:00:00Z'");
  await onayla(T, k1);
  assert.equal(rota(await kaldir(T, k1), k1).onaylandi, null);
  assert.deepEqual(isleri(await ver(T, [a], k2), k2), [a], 'taslakta başka araca geçer');
});

test('K12b: araç yola çıkmadan sonuç girilmez; çıkınca girilir. Öteki araçta sonuç varken bu aracın onayı kalkar', async () => {
  const T = '2026-11-12', { a, b } = await yarimGun(T);
  await onayla(T, k2);
  await assert.rejects(sonuc(a, 'tamamlandi', T), /yola çıkmadan sonuç girilmez/);
  await assert.rejects(sonuc(a, 'yapilamadi', T), /yola çıkmadan sonuç girilmez/);
  await cikti(T, k1);
  assert.equal((await sonuc(a, 'tamamlandi', T)).is.durum, 'tamamlandi');
  await assert.rejects(kaldir(T, k1), /sonucu girilmiş/);
  assert.equal(rota(await kaldir(T, k2), k2).onaylandi, null);
  assert.equal(await durum(b), 'planlandi');
});

test('K10: bütünü onaylı eski günde onay tek araç için kalkmaz, gün için kalkar; sonuç yola çıkış istemez; güne iş eklenmez', async () => {
  const T = '2026-11-13', a = await isAc(T), b = await isAc(T, noktaB), g = await kalemBagla(a);
  await kaydet(T, { [k1]: [a], [k2]: [b] }); await sofor(T, k1, ali);
  await ortam.sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'yolda' WHERE id = ANY($1::int[])", [[a, b]]);
  await ortam.sahip.sorgu('UPDATE sevkiyat_plani SET onaylandi = now() WHERE tarih = $1', [T]);
  const p = await plan(T);
  assert.ok(p.onaylandi); assert.deepEqual(p.rotalar.map((r) => r.onaylandi), [p.onaylandi, p.onaylandi]);
  await assert.rejects(kaldir(T, k1), /bütün araçlara birlikte/);
  await assert.rejects(ver(T, [await isAc(T)], k2), /onaylı/i);
  await sonuc(b, 'tamamlandi', T);
  await assert.rejects(kaldir(T, null), /sonucu girilmiş/);
  await sonuc(b, 'yolda', T);
  await depodanCikar(g);
  await assert.rejects(kaldir(T, null), /depo çıkışını geri alın/);
  await cikti(T, k1);
  await assert.rejects(kaldir(T, null), /Yola çıkmış araç var/);
  await (async () => { const s = await surum(T); return tx((db) => yolaCikisiGeriAl(db, T, k1, s!, kaynak)); })();
  await tx((db) => depoCikisiniGeriAl(db, g));
  const son = await kaldir(T, null);
  assert.deepEqual([son.onaylandi, son.rotalar.map((r) => r.onaylandi)], [null, [null, null]]);
  assert.deepEqual([await durum(a), await durum(b)], ['planlandi', 'planlandi']);
});

test('K13c: götürülemeyen iş aynı gün öteki araca verilir, eski durağı kalır; ilk sonuç artık geri alınmaz', async () => {
  const T = '2026-11-16', { a, b } = await yarimGun(T);
  await cikti(T, k1); await sonuc(a, 'yapilamadi', T);
  const once = await plan(T);
  assert.deepEqual([await durum(a), once.bekleyen.includes(a), isleri(once, k1), once.sonuclar], ['havuzda', true, [a], [{ aracId: k1, isId: a, sonuc: 'yapilamadi', not: null }]]);
  await ver(T, [a], k2);
  const p = await plan(T);
  assert.deepEqual([isleri(p, k1), isleri(p, k2).sort(), p.bekleyen.includes(a)], [[a], [a, b].sort(), false]);
  assert.deepEqual(rota(p, k1).hesap!.duraklar.map((d) => d.isId), [a], 'iki aracın hesabı da işi görür');
  assert.equal(rota(p, k2).hesap!.duraklar.length, 2);
  await assert.rejects(sonuc(a, 'yolda', T), /başka bir plana alınmış/);
  await kaydet(T, { [k2]: [b] });
  assert.equal(await durum(a), 'havuzda', 'eski durak işi kendiliğinden araca geri almaz');
  await ver(T, [a], k2); await onayla(T, k2); await cikti(T, k2);
  const satir = (await tx((db) => sevkiyatIsleri(db, { baslangic: '2000-01-01', bitis: '2099-12-31' }))).filter((x) => x.is?.id === a);
  assert.deepEqual(satir.map((x) => [x.arac?.id, x.yapilamadi?.sayi]), [[k2, 1]]);
  await sonuc(a, 'tamamlandi', T);
  assert.deepEqual((await plan(T)).sonuclar.filter((s) => s.isId === a).map((s) => [s.aracId, s.sonuc]).sort(), [[k1, 'yapilamadi'], [k2, 'tamamlandi']]);
  await sonuc(a, 'yolda', T); await sonuc(a, 'yapilamadi', T); await sonuc(a, 'yolda', T);
  assert.deepEqual((await plan(T)).sonuclar.filter((s) => s.isId === a).map((s) => s.aracId), [k1], 'geri alınan, son aracın sonucudur');
  await sonuc(a, 'yapilamadi', T);
  assert.deepEqual((await plan(T)).isler.filter((i) => i.id === a).map((i) => i.yapilamadiSayisi), [2], 'aynı günün iki aracı iki denemedir');
});

test('K13c: götürülemeyen iş havuzdayken başka güne taşınır ya da iptal edilir, eski durağı kalır; yeni aracında paleti yazılır', async () => {
  const T = '2026-12-01', E = '2026-12-02', { a, b } = await yarimGun(T), c = await isAc(T), d = await isAc(T), x = await isAc(T);
  await kaldir(T, k1); await ver(T, [c, d], k1); await onayla(T, k1); await cikti(T, k1);
  for (const id of [a, c, d]) await sonuc(id, 'yapilamadi', T);
  const surumu = async (id: number) => (await tx((db) => sorgu.isGetir(db, id)))!.surum;
  const s = await surumu(a);
  await tx((db) => servis.isGuncelle(db, a, { ...govdeIs(E, noktaA), surum: s }));
  await tx((db) => servis.isIptalEt(db, c));
  assert.ok((await plan(E)).bekleyen.includes(a));
  await kaydet(T, { [k2]: [b, d, x] });
  const isler = [{ id: d, surum: await surumu(d) }, { id: x, surum: await surumu(x) }];
  await tx((db) => servis.durakPaletiYaz(db, { palet: 3, isler }));
  const kalan = await ortam.sahip.sorgu<{ is: number }>('SELECT d.is_id AS "is" FROM sevkiyat_plan_duragi d JOIN sevkiyat_plani p ON p.id = d.plan_id WHERE p.tarih = $1 AND d.arac_id = $2 ORDER BY 1', [T, k1]);
  assert.deepEqual(kalan.map((k) => k.is), [a, c, d].sort((m, n) => m - n));
});

test('K13c: teslimi geri açılan iş o araçtan düşer: bekler, aynı gün öteki araca verilir; ertesi günün aracındayken eski aracın onayı kalkmaz', async () => {
  const T = '2026-11-20', { a, b } = await yarimGun(T), c = await isAc(T);
  await ver(T, [c], k2); await onayla(T, k2);
  await cikti(T, k1); await cikti(T, k2);
  await sonuc(a, 'tamamlandi', T); await sonuc(a, 'havuzda', T);
  // İkinci yol: götürülemeyen iş elle kapatılıp yeniden açılır.
  await sonuc(c, 'yapilamadi', T); await sonuc(c, 'tamamlandi', T); await sonuc(c, 'havuzda', T);
  const p = await plan(T);
  assert.deepEqual([[a, c].every((id) => p.bekleyen.includes(id)), p.sonuclar.map((s) => [s.isId, s.sonuc]).sort()], [true, [[a, 'yapilamadi'], [c, 'yapilamadi']].sort()]);
  await sonuc(b, 'tamamlandi', T);
  const E = '2026-11-21';
  await sofor(E, k2, veli); await ver(E, [a, c], k2); await onayla(E, k2);
  await assert.rejects(kaldir(T, k1), /sonucu girilmiş/);
  assert.deepEqual([await durum(a), await durum(c)], ['yolda', 'yolda']);

  const G = '2026-11-22', gun = await yarimGun(G);
  await cikti(G, k1); await sonuc(gun.a, 'tamamlandi', G); await sonuc(gun.a, 'havuzda', G);
  assert.deepEqual(isleri(await ver(G, [gun.a], k2), k2).sort(), [gun.a, gun.b].sort());
});

test('Dağıtma: onaylı araçta götürülemeyen işin noktası kapanmışsa iş bir kez, numarasıyla yerleşemeyenlerde yazar', async () => {
  const T = '2026-11-23', { a } = await yarimGun(T);
  await cikti(T, k1); await sonuc(a, 'yapilamadi', T);
  const aktiflik = (x: boolean) => ortam.sahip.sorgu('UPDATE sevkiyat_noktasi SET aktif = $2 WHERE id = $1', [noktaA, x]);
  await aktiflik(false);
  try {
    const s = await surum(T), p = await tx((db) => servis.dagit(db, T, { surum: s, amac: 'sure', kilitliAraclar: [] }, 'dagit', kaynak));
    assert.deepEqual([p.yerlesemeyen.filter((x) => !Number.isInteger(x.isId)), p.yerlesemeyen.filter((x) => x.isId === a).length], [[], 1]);
  } finally { await aktiflik(true); }
});

test('Onay kaldırma işi kalemden önce kilitler: işi tutup kalemine geçen işlemle birbirini kilitlemez', async () => {
  const T = '2026-11-24', { a } = await yarimGun(T), kalem = await kalemBagla(a), s = await surum(T);
  let kaldirma: Promise<unknown> = Promise.resolve();
  await tx(async (db) => {
    await sorgu.isKilitle(db, a);
    const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
    kaldirma = tx((ikinci) => servis.onayiKaldir(ikinci, T, s!, kaynak, ofis, k1));
    kaldirma.catch(() => undefined);
    for (let bekliyor = false; !bekliyor;) {
      bekliyor = (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n > 0;
      if (!bekliyor) await new Promise((r) => setTimeout(r, 20));
    }
    await db.sorgu('SELECT id FROM sevkiyat_bekleyen WHERE id = $1 FOR UPDATE', [kalem]);
  });
  await kaldirma;
  assert.equal(await durum(a), 'planlandi');
});

test('Onayı okuyan öteki yerler araca bakar: araç ve nokta kilidi, kontrol listesi, hafta, dönmemiş araç', async () => {
  const bugun = await tx((db) => sorgu.bugun(db));
  const { a, b } = await yarimGun(bugun);
  const tarihler = (h: { aracId: number } | { noktaId: number }) => tx((db) => sorgu.onayliPlanTarihleri(db, h));
  assert.deepEqual([await tarihler({ aracId: k1 }), await tarihler({ aracId: k2 }), await tarihler({ noktaId: noktaA }), await tarihler({ noktaId: noktaB })], [[bugun], [], [bugun], []]);
  assert.deepEqual((await tx((db) => kontrolIsleri(db, [a, b]))).map((x) => x.aracId), [k1, null]);
  const gun = async () => (await tx((db) => hafta(db, bugun, bugun))).gunler.find((g) => g.tarih === bugun)!;
  assert.deepEqual([(await gun()).plan, (await gun()).aracSayisi], ['taslak', 2]);
  await onayla(bugun, k2);
  assert.equal((await gun()).plan, 'onayli');
  const ertesi = (await ortam.sahip.tek<{ t: string }>("SELECT to_char($1::date + 1, 'YYYY-MM-DD') AS t", [bugun]))!.t;
  assert.deepEqual((await tx((db) => sorgu.acikSeferler(db, ertesi))).map((x) => x.aracId).sort(), [k1, k2].sort());
  await kaldir(bugun, k2);
  assert.deepEqual((await tx((db) => sorgu.acikSeferler(db, ertesi))).map((x) => x.aracId), [k1]);
});

test('Göç: veritabanı onaylı aracın satırını ve duraklarını korur, taslak aracınkini bırakır; onay anı ve şoförsüz onay reddedilir', async () => {
  const T = '2026-11-18', { a, b } = await yarimGun(T), id = (await tx((db) => sorgu.planGetir(db, T)))!.id;
  const arac = (hangi: number, atama: string) => ortam.sahip.sorgu(`UPDATE sevkiyat_plan_araci SET ${atama} WHERE plan_id = $1 AND arac_id = $2`, [id, hangi]);
  const durak = (hangi: number, atama: string) => ortam.sahip.sorgu(`UPDATE sevkiyat_plan_duragi SET ${atama} WHERE plan_id = $1 AND arac_id = $2`, [id, hangi]);
  const degismez = kisit('sevkiyat_onayli_plan_degismez');
  await assert.rejects(arac(k1, 'kilitli = NOT kilitli'), degismez);
  await assert.rejects(arac(k1, "onaylandi = onaylandi + interval '1 hour'"), degismez);
  await assert.rejects(durak(k1, 'sira = sira + 1'), degismez);
  await assert.rejects(durak(k2, `arac_id = ${String(k1)}, sira = 9`), degismez);
  await assert.rejects(durak(k1, `arac_id = ${String(k2)}, sira = 9`), degismez);
  await assert.rejects(ortam.sahip.sorgu('DELETE FROM sevkiyat_plan_araci WHERE plan_id = $1 AND arac_id = $2', [id, k1]), degismez);
  await assert.rejects(ortam.sahip.sorgu('DELETE FROM sevkiyat_plani WHERE id = $1', [id]), degismez);
  await arac(k2, 'kilitli = NOT kilitli'); await durak(k2, 'sira = sira + 1');
  await assert.rejects(arac(k2, `yola_cikis = now(), yola_cikaran_kisi_id = ${String(ofis)}`), kisit('sevkiyat_yola_cikis_onaylida'));
  await assert.rejects(arac(k2, 'sofor_kisi_id = NULL, onaylandi = now()'), kisit('sevkiyat_plan_araci_onayli_sofor'));
  await assert.rejects(arac(k2, `onaylayan_kisi_id = ${String(ofis)}`), kisit('sevkiyat_plan_araci_onaylayan'));
  await arac(k1, `yola_cikis = now(), yola_cikaran_kisi_id = ${String(ofis)}`);
  await assert.rejects(arac(k1, 'onaylandi = NULL, onaylayan_kisi_id = NULL'), kisit('sevkiyat_yola_cikis_onaylida'));
  const ekle = (isId: number) => ortam.sahip.sorgu("INSERT INTO sevkiyat_plan_duragi (plan_id, tarih, arac_id, sira, is_id, alis) VALUES ($1, $2, $3, 7, $4, false)", [id, T, k2, isId]);
  await assert.rejects(ekle(a), kisit('sevkiyat_plan_duragi_tek_uc'));
  await durak(k1, "sonuc = 'yapilamadi', sonuc_zamani = now()");
  await ekle(a);
  await assert.rejects(ekle(b));
  await assert.rejects(durak(k1, 'sonuc = NULL, sonuc_zamani = NULL'), kisit('sevkiyat_plan_duragi_tek_uc'));
});
