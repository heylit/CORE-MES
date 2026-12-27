// 5104 D3: aracın şoförü, çıkış saati ve yola çıkışı. Gerçek PostgreSQL, uydurma yol ağı.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { GunPlaniCevabi, SeferGovdesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { aracaVer } from './araca-ver.ts';
import { sevkiyatIsleri } from './isler-tablosu.ts';
import { cikisSaatiIhlali, soforEngelleri, yolaCikisEngeli, type SeferSoforu } from './kurallar.ts';
import { seferYaz, soforler, yeniSefer, yolaCikisiGeriAl, yolaCikti } from './sefer.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';
import { izgaraKaynagi } from './test-agi.ts';
import { soforAc } from './sofor-ortak.test.ts';
import { depoCikisiniGeriAl, type Yazan } from './tum-isler.ts';

const kaynak = izgaraKaynagi();
let ortam: TestVeritabani;
let firma = 0, k1 = 0, k2 = 0, noktaA = 0, noktaB = 0, ofis = 0, ali = 0, veli = 0;
const tx = <T>(is: (db: Db) => Promise<T>) => ortam.vt.tx(is);
const hepsi: Yazan = { kisiId: 0, yetkili: () => true };
const yalniz = (islem: string): Yazan => ({ kisiId: 0, yetkili: (i) => i === islem });

before(async () => {
  ortam = await testVeritabaniKur('sevkiyat_sefer');
  firma = await tx(async (db) => (await db.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Firma', 'musteri', $1) RETURNING id", [await soforAc(db, 'ORN Kuran')]))!.id);
  const nokta = async (ad: string, tur: 'fabrika' | 'diger', satir: number, sutun: number) =>
    (await tx((db) => sorgu.noktaEkle(db, { ad, tur, enlem: 39.90 + satir * 0.01, boylam: 32.70 + sutun * 0.01, adres: null, durakSuresiDakika: 10, firmaId: null }))).id;
  await nokta('ORN Fabrika', 'fabrika', 0, 0); noktaA = await nokta('ORN A', 'diger', 2, 9); noktaB = await nokta('ORN B', 'diger', 9, 3);
  const arac = async (ad: string) => (await tx((db) => servis.aracEkle(db, {
    ad, tur: 'kamyonet', plaka: null, kapasiteKilogram: 1000, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null,
  }))).id;
  k1 = await arac('ORN Araç 1'); k2 = await arac('ORN Araç 2');
  [ofis, ali, veli] = await tx(async (db) => [await soforAc(db, 'ORN Ofis'), await soforAc(db, 'ORN Şoför A'), await soforAc(db, 'ORN Şoför B')] as [number, number, number]);
});
after(() => ortam.kaldir());

const isAc = async (tarih: string, nokta = noktaA, ek: { birakisEnGec?: string; birakisEnErken?: string } = {}) => (await tx((db) => servis.isEkle(db, {
  tarih, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: nokta, agirlikKilogram: 10, paletSayisi: null, durakSuresiDakika: null,
  alisEnErken: null, alisEnGec: null, birakisEnErken: ek.birakisEnErken ?? null, birakisEnGec: ek.birakisEnGec ?? null, belgeNo: null, aciklama: 'ORN iş', sabitAracId: null,
}))).id;
const plan = (tarih: string) => tx((db) => servis.gunPlani(db, tarih, kaynak));
const surum = async (tarih: string) => (await tx((db) => sorgu.planGetir(db, tarih)))?.surum ?? null;
const kaydet = async (tarih: string, yuk: Record<number, number[]>) => { const s = await surum(tarih); return tx((db) => servis.kaydet(db, tarih, {
  amac: 'sure', surum: s, rotalar: Object.entries(yuk).map(([aracId, isler]) => ({ aracId: Number(aracId), kilitli: false, ogeler: isler.map((isId) => ({ isId, alis: false })) })),
}, kaynak)); };
const sofor = async (tarih: string, aracId: number, g: Partial<SeferGovdesi>, yazan = hepsi): Promise<GunPlaniCevabi> => {
  const s = await surum(tarih);
  return tx((db) => seferYaz(db, yazan, tarih, aracId, { surum: s, soforKisiId: null, cikisSaati: null, ...g }, kaynak));
};
const onayla = async (tarih: string) => { const s = await surum(tarih); return tx((db) => servis.onayla(db, tarih, s!, kaynak)); };
const cikti = async (tarih: string, aracId: number, bugun = tarih) => { const s = await surum(tarih); return tx((db) => yolaCikti(db, ofis, tarih, aracId, s!, kaynak, bugun)); };
const geriAl = async (tarih: string, aracId: number) => { const s = await surum(tarih); return tx((db) => yolaCikisiGeriAl(db, tarih, aracId, s!, kaynak)); };
const rota = (p: GunPlaniCevabi, aracId: number) => p.rotalar.find((r) => r.aracId === aracId)!;
// İşe bağlı, depo çıkışı bekleyen gidiş kalemi.
const kalemBagla = async (isId: number, yon = 'gidis') => (await ortam.sahip.tek<{ id: number }>(
  "INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, adet, istenen_tarih, elle_turu, aciklama, tasima, serbest_zamani, is_id) VALUES ('elle', $1, $3, 3, '2026-12-10', 'diger', 'ORN kalem', 'biz', '2026-11-01T06:00:00Z', $2) RETURNING id", [yon, isId, firma]))!.id;
const depodanCikar = (kalemId: number) => ortam.sahip.sorgu("UPDATE sevkiyat_bekleyen SET depo_zamani = '2026-12-10T06:00:00Z', depo_kisi_id = $2 WHERE id = $1", [kalemId, ofis]);

test('K13: şoför kuralı: şoförsüz, pasif şoförlü ya da saatleri çakışan araç onayı durdurur; uç uca saat durdurmaz', () => {
  const s = (aracAdi: string, cikis: number, donus: number, id: number | null = 1, aktif = true): SeferSoforu => ({ aracAdi, cikis, donus, sofor: id === null ? null : { id, ad: `Ş${String(id)}`, aktif } });
  assert.deepEqual(soforEngelleri([s('A', 480, 600), s('B', 480, 600, 2)]), []);
  assert.deepEqual(soforEngelleri([s('A', 480, 600, null)]), ['A: şoför seçilmedi.']);
  assert.deepEqual(soforEngelleri([s('A', 480, 600, null), s('B', 480, 600, 1, false), s('C', 480, 600, null)]), ['2 araçta şoför seçilmedi.', 'B: Ş1 artık pasif; başka şoför seçin.']);
  assert.deepEqual(soforEngelleri([s('A', 480, 600, 1, false)]), ['A: Ş1 artık pasif; başka şoför seçin.']);
  assert.deepEqual(soforEngelleri([s('A', 480, 600), s('B', 599, 700)]), ['Ş1 aynı saatlerde iki araçta: A ve B.']);
  assert.deepEqual(soforEngelleri([s('A', 599, 700), s('B', 480, 600)]), ['Ş1 aynı saatlerde iki araçta: A ve B.']);
  assert.deepEqual(soforEngelleri([s('A', 480, 600), s('B', 600, 700)]), []);
  const yalnizA = [s('B', 480, 600, 2, false), s('C', 480, 600, null), s('A', 480, 600), s('D', 480, 600, 2)];
  assert.deepEqual(soforEngelleri(yalnizA, new Set(['A'])), []);
  assert.deepEqual(soforEngelleri([...yalnizA, s('E', 500, 520)], new Set(['A'])), ['Ş1 aynı saatlerde iki araçta: A ve E.']);
  assert.deepEqual(soforEngelleri([...yalnizA.slice(0, 2), s('A', 480, 600, 2, false)], new Set(['A'])), ['Ş2 aynı saatlerde iki araçta: B ve A.', 'A: Ş2 artık pasif; başka şoför seçin.']);
});

test('K12: yola çıkış kapısı ve çıkış saati sınırı', () => {
  const g = { onayli: true, isVar: true, soforVar: true, yolda: false, depoBekleyen: 0 };
  assert.equal(yolaCikisEngeli(g), null);
  assert.match(yolaCikisEngeli({ ...g, onayli: false })!, /onaylanmadan/);
  assert.match(yolaCikisEngeli({ ...g, isVar: false })!, /iş yok/);
  assert.match(yolaCikisEngeli({ ...g, yolda: true })!, /zaten yolda/);
  assert.match(yolaCikisEngeli({ ...g, soforVar: false })!, /şoför/);
  assert.match(yolaCikisEngeli({ ...g, depoBekleyen: 2 })!, /2 kalem/);
  const a = { musaitBaslangic: '08:00', musaitBitis: '18:00' };
  assert.deepEqual(['07:59', '08:00', '17:59', '18:00'].map((x) => cikisSaatiIhlali(x, a) === null), [false, true, true, false]);
});

test('K13: şoför taslakta yazılır, plan yeniden kaydedilince ve son iş alınınca kalır; işsiz araca da önceden yazılır', async () => {
  const T = '2026-11-02', a = await isAc(T);
  const p = await sofor(T, k1, { soforKisiId: ali, cikisSaati: '10:30' });
  assert.deepEqual(rota(p, k1).sofor, { id: ali, ad: 'ORN Şoför A', uyari: null });
  const dolu = await kaydet(T, { [k1]: [a] });
  assert.deepEqual([rota(dolu, k1).sofor?.id, rota(dolu, k1).cikisSaati], [ali, '10:30']);
  const bos = await kaydet(T, {});
  assert.deepEqual([rota(bos, k1).sofor?.id, rota(bos, k1).cikisSaati, rota(bos, k2).sofor], [ali, '10:30', null]);
  await assert.rejects(tx((db) => seferYaz(db, hepsi, T, k1, { surum: 1, soforKisiId: veli, cikisSaati: null }, kaynak)), /bu arada değiştirildi/);
  const pasiflik = (aktif: boolean) => ortam.sahip.sorgu('UPDATE sevkiyat_araci SET aktif = $2 WHERE id = $1', [k2, aktif]);
  await pasiflik(false);
  try { await assert.rejects(sofor(T, k2, { soforKisiId: veli }), /Araç aktif değil/); } finally { await pasiflik(true); }
});

test('K13: çıkış saati verilen araç fabrikadan o saatte ayrılır, yükleme öncesindedir; boşaltılınca yine hesaplanır', async () => {
  const T = '2026-11-03', a = await isAc(T);
  await kaydet(T, { [k1]: [a] });
  const h = rota(await sofor(T, k1, { cikisSaati: '10:30' }), k1).hesap!;
  assert.equal(h.seferler[0]!.cikis, 630);
  assert.ok(h.cikis < 630 && h.duraklar[0]!.varis > 630, 'yükleme çıkıştan önce, varış sonradır');
  assert.notEqual(rota(await sofor(T, k1, { cikisSaati: null }), k1).hesap!.seferler[0]!.cikis, 630);
  await assert.rejects(sofor(T, k1, { cikisSaati: '07:30' }), /müsait saatleri/);
});

test('K13: şoförsüz araç ve aynı saatte iki araca yazılan şoför onaylanmaz; saatler ayrılınca onaylanır', async () => {
  const T = '2026-11-04', a = await isAc(T), b = await isAc(T, noktaB);
  const p = await kaydet(T, { [k1]: [a], [k2]: [b] });
  assert.deepEqual(p.onayEngelleri, ['2 araçta şoför seçilmedi.']);
  await assert.rejects(onayla(T), /şoför seçilmedi/);
  await sofor(T, k1, { soforKisiId: ali });
  await sofor(T, k2, { soforKisiId: ali });
  await assert.rejects(onayla(T), /aynı saatlerde iki araçta/);
  await sofor(T, k2, { soforKisiId: ali, cikisSaati: '14:00' });
  assert.ok((await onayla(T)).rotalar.every((r) => r.onaylandi !== null));
});

test('K13: pasif kişi seçilemez; sonradan pasif olan taslağı durdurur, onaylı araçta uyarı olur; o gün izinli olan yalnız uyarıdır', async () => {
  const T = '2026-11-05', a = await isAc(T), gecici = await tx((db) => soforAc(db, 'ORN Ayrılan'));
  await kaydet(T, { [k1]: [a] });
  await sofor(T, k1, { soforKisiId: gecici });
  const aktiflik = (x: boolean) => ortam.sahip.sorgu('UPDATE kisi SET aktif = $2 WHERE id = $1', [gecici, x]);
  await aktiflik(false);
  assert.deepEqual((await plan(T)).onayEngelleri, ['ORN Araç 1: ORN Ayrılan artık pasif; başka şoför seçin.']);
  await assert.rejects(sofor(T, k2, { soforKisiId: gecici }), /aktif değil/);
  await aktiflik(true);
  await onayla(T);
  await aktiflik(false);
  assert.equal(rota(await plan(T), k1).sofor?.uyari, 'pasif');
  assert.ok(!(await tx((db) => soforler(db, T))).soforler.some((k) => k.id === gecici));

  const merkez = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-IM', 'ORN Merkez') RETURNING id", []))!.id;
  const no = (await ortam.sahip.tek<{ no: number }>("INSERT INTO ik_personel (kimlik, ad, soyad, is_merkezi_id, kisi_id, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('ORN-901', 'ORN', 'İzinli', $3, $1, $2, $2) RETURNING no", [veli, ofis, merkez]))!.no;
  await ortam.sahip.sorgu(`INSERT INTO ik_izin (kimlik, personel_no, tur, baslangic, bitis, durum, olusturan_kisi_id, guncelleyen_kisi_id)
    VALUES ('00000000-0000-4000-8000-000000000901', $2, 'Yıllık izin', '2026-11-05', '2026-11-05', 'Onaylandı', $1, $1)`, [ofis, no]);
  assert.deepEqual((await tx((db) => soforler(db, T))).soforler.find((k) => k.id === veli), { id: veli, ad: 'ORN Şoför B', yok: true });
  assert.equal((await tx((db) => soforler(db, '2026-11-06'))).soforler.find((k) => k.id === veli)?.yok, false);
  assert.equal(rota(await sofor(T, k1, { soforKisiId: veli }), k1).sofor?.uyari, 'yok');
});

test('K13: onaylı araçta şoför ve saat onaylama yetkisiyle değişir, durak saatleri yeniden yazılır; kurala uymayan saat ve şoförsüz kalma reddedilir', async () => {
  const T = '2026-11-09', a = await isAc(T, noktaA, { birakisEnErken: '08:00', birakisEnGec: '12:00' }), b = await isAc(T, noktaB);
  await kaydet(T, { [k1]: [a], [k2]: [b] });
  await assert.rejects(sofor(T, k1, { soforKisiId: ali }, yalniz('sevkiyat.onayla')), /yazma yetkisi/);
  await sofor(T, k1, { soforKisiId: ali }, yalniz('sevkiyat.plan-yaz')); await sofor(T, k2, { soforKisiId: veli });
  const once = await onayla(T);
  await assert.rejects(sofor(T, k1, { soforKisiId: veli }, yalniz('sevkiyat.plan-yaz')), /onaylama yetkisi/);
  await assert.rejects(sofor(T, k1, { soforKisiId: veli }), /aynı saatlerde/);
  await assert.rejects(sofor(T, k1, { soforKisiId: null }), /şoförsüz kalamaz/);
  await assert.rejects(sofor(T, k1, { soforKisiId: ali, cikisSaati: '13:00' }), /kural ihlali/);
  assert.deepEqual((await plan(T)).rotalar, once.rotalar, 'reddedilen istek iz bırakmaz');
  const sonra = await sofor(T, k1, { soforKisiId: ali, cikisSaati: '11:00' }, yalniz('sevkiyat.onayla'));
  assert.ok(Math.abs(rota(sonra, k1).onaySaatleri![0]!.varis - rota(sonra, k1).hesap!.duraklar[0]!.varis) < 0.01);
  assert.ok(rota(sonra, k1).onaySaatleri![0]!.varis > rota(once, k1).onaySaatleri![0]!.varis);
  assert.deepEqual(rota(sonra, k2), rota(once, k2), 'öteki araç değişmez');
  assert.ok(sonra.surum! > once.surum!);
});

// Şoför zorunlu olmadan onaylanmış gün: onay doğrudan yazılır.
const eskiGun = async (tarih: string, yuk: Record<number, number[]>) => {
  await kaydet(tarih, yuk);
  await ortam.sahip.sorgu('UPDATE sevkiyat_plani SET onaylandi = now() WHERE tarih = $1', [tarih]);
  await ortam.sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'yolda' WHERE id = ANY($1::int[])", [Object.values(yuk).flat()]);
};
test('Onaylı günde bir araca şoför yazmak öteki aracın eksiğine takılmaz, çakışmaya takılır; haritasız günde de', async () => {
  const T = '2026-11-17', a = await isAc(T), b = await isAc(T, noktaB), gecici = await tx((db) => soforAc(db, 'ORN Giden'));
  await eskiGun(T, { [k1]: [a], [k2]: [b] });
  await sofor(T, k1, { soforKisiId: gecici });
  await cikti(T, k1);
  await ortam.sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [gecici]);
  assert.equal(rota(await sofor(T, k2, { soforKisiId: ali }), k2).sofor?.id, ali);

  const U = '2026-11-18', c = await isAc(U), e = await isAc(U, noktaB);
  await eskiGun(U, { [k1]: [c], [k2]: [e] });
  const haritasiz = async (aracId: number, kisi: number) => { const s = await surum(U); return tx((db) => seferYaz(db, hepsi, U, aracId, { surum: s, soforKisiId: kisi, cikisSaati: null }, () => Promise.resolve(null))); };
  await haritasiz(k1, ali);
  await assert.rejects(haritasiz(k2, ali), /aynı saatlerde iki araçta/);
  assert.equal(rota(await haritasiz(k2, veli), k2).sofor?.id, veli);
});

test('Sonucu girilmiş araçta çıkış saati değişmez, şoför değişir; götürülemeyen işin yükü beklenmez (yola çıkışsız sonuç yalnız bütünü onaylı eski günde vardır)', async () => {
  const T = '2026-11-19', a = await isAc(T), b = await isAc(T, noktaB);
  await kaydet(T, { [k1]: [a, b] }); await sofor(T, k1, { soforKisiId: ali });
  await kalemBagla(a);
  await ortam.sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'yolda' WHERE id = ANY($1::int[])", [[a, b]]);
  await ortam.sahip.sorgu('UPDATE sevkiyat_plani SET onaylandi = now() WHERE tarih = $1', [T]);
  await assert.rejects(cikti(T, k1), /1 kalem/);
  await tx((db) => servis.isDurumuDegistir(db, a, { durum: 'yapilamadi', tarih: T, not: 'ORN yetişmedi' }));
  const once = rota(await plan(T), k1);
  await assert.rejects(sofor(T, k1, { soforKisiId: ali, cikisSaati: '14:00' }), /sonucu girilmiş iş var/);
  const p = await sofor(T, k1, { soforKisiId: veli });
  assert.deepEqual([rota(p, k1).sofor?.id, rota(p, k1).onaySaatleri], [veli, once.onaySaatleri]);
  assert.equal(rota(p, k1).depoBekleyen, 0);
  assert.ok(rota(await cikti(T, k1), k1).yolaCikis);
});

test('K12: araç, gidecek kalemi depodan çıkmadan yola çıkmaz; çıkınca iş "Yolda" olur, bir kez, günü gelince', async () => {
  const T = '2026-11-10', a = await isAc(T), b = await isAc(T, noktaB);
  await kaydet(T, { [k1]: [a, b] });
  await assert.rejects(cikti(T, k1), /onaylanmadan/);
  await sofor(T, k1, { soforKisiId: ali });
  const gidis = await kalemBagla(a); await kalemBagla(b, 'gelis');
  const onayli = await onayla(T);
  assert.equal(rota(onayli, k1).depoBekleyen, 1, 'gelen kalem depo çıkışı istemez');
  await assert.rejects(cikti(T, k1), /1 kalem depodan çıkmadı/);
  await depodanCikar(gidis);
  await assert.rejects(cikti(T, k1, '2026-11-09'), /günü gelmeden/);
  const guncel = await surum(T);
  await assert.rejects(tx((db) => yolaCikti(db, ofis, T, k1, guncel! - 1, kaynak, T)), /bu arada değiştirildi/);
  const p = await cikti(T, k1);
  assert.ok(rota(p, k1).yolaCikis); assert.equal(rota(p, k1).yolaCikaran, 'ORN Ofis');
  await assert.rejects(cikti(T, k1), /zaten yolda/);
  await assert.rejects(cikti(T, k2), /planında yok/);
  const satir = (await tx((db) => sevkiyatIsleri(db, { baslangic: '2000-01-01', bitis: '2099-12-31' }))).filter((x) => x.is?.id === a || x.is?.id === b);
  assert.deepEqual(satir.map((x) => [x.durum, x.arac?.sofor]), [['yolda', 'ORN Şoför A'], ['yolda', 'ORN Şoför A']]);
});

test('K12: yoldaki araçta şoför, onay ve depo çıkışı değişmez; yanlış basılan yola çıkış sonuç yokken geri alınır', async () => {
  const T = '2026-11-11', a = await isAc(T), g = await (async () => { await kaydet(T, { [k1]: [a] }); await sofor(T, k1, { soforKisiId: ali }); return kalemBagla(a); })();
  await onayla(T); await depodanCikar(g); await cikti(T, k1);
  await assert.rejects(sofor(T, k1, { soforKisiId: veli }), /yola çıkmış/);
  const s = await surum(T);
  await assert.rejects(tx((db) => yolaCikisiGeriAl(db, T, k1, s! - 1, kaynak)), /bu arada değiştirildi/);
  await assert.rejects(tx((db) => servis.onayiKaldir(db, T, s!, kaynak)), /Yola çıkmış araç var/);
  await assert.rejects(tx((db) => depoCikisiniGeriAl(db, g)), /yola çıkmış araçta/);
  await tx((db) => servis.isDurumuDegistir(db, a, { durum: 'tamamlandi', tarih: T, not: null }));
  await assert.rejects(geriAl(T, k1), /sonucu girilmiş/);
  await tx((db) => servis.isDurumuDegistir(db, a, { durum: 'yolda', tarih: T, not: null }));
  assert.equal(rota(await geriAl(T, k1), k1).yolaCikis, null);
  await assert.rejects(geriAl(T, k1), /yola çıkmamış/);
  await tx((db) => depoCikisiniGeriAl(db, g));
  await assert.rejects(cikti(T, k1), /1 kalem/);
});

test('K12: aynı anda iki "Yola çıktı"dan biri kabul edilir', async () => {
  const T = '2026-11-12', a = await isAc(T);
  await kaydet(T, { [k1]: [a] }); await sofor(T, k1, { soforKisiId: ali }); await onayla(T);
  const sonuc = await Promise.allSettled([cikti(T, k1), cikti(T, k1)]);
  assert.deepEqual(sonuc.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
});

test('Dağıtma şoförsüz aracı atlar, rotasına dokunmaz ve atlananı yazar; hiç şoför yoksa nedeniyle reddeder', async () => {
  const T = '2026-11-13', a = await isAc(T), b = await isAc(T, noktaB), dev = await isAc(T, noktaB);
  await ortam.sahip.sorgu('UPDATE sevkiyat_isi SET agirlik_kilogram = 5000 WHERE id = $1', [dev]);
  await kaydet(T, { [k1]: [a] });
  const ver = async () => { const s = await surum(T); return tx((db) => aracaVer(db, hepsi, T, { anahtarlar: [], isIdleri: [b, dev], aracId: null, amac: 'sure', surum: s }, kaynak, T)); };
  await assert.rejects(ver(), /Hiçbir araca şoför/);
  await sofor(T, k2, { soforKisiId: ali });
  const p = await ver();
  assert.deepEqual([rota(p, k1).ogeler, rota(p, k2).ogeler], [[{ isId: a, alis: false }], [{ isId: b, alis: false }]]);
  assert.match(p.yerlesemeyen[0]!.neden, /Şoförü seçilmediği için atlanan: ORN Araç 1\./);
  const d = await tx((db) => servis.dagit(db, T, { amac: 'sure', kilitliAraclar: [], surum: p.surum }, 'dagit', kaynak));
  assert.deepEqual([rota(d, k1).ogeler, rota(d, k1).kilitli], [[{ isId: a, alis: false }], false]);
});

test('G1a: veritabanı onaylı araçta yalnız şoför, saat ve yola çıkışı değiştirir; yoldayken şoför, saat ve durak saati donar', async () => {
  const T = '2026-11-16', a = await isAc(T);
  await kaydet(T, { [k1]: [a] }); await sofor(T, k1, { soforKisiId: ali });
  const id = (await tx((db) => sorgu.planGetir(db, T)))!.id;
  const yaz = (atama: string) => ortam.sahip.sorgu(`UPDATE sevkiyat_plan_araci SET ${atama} WHERE plan_id = $1 AND arac_id = $2`, [id, k1]);
  const durak = (atama: string) => ortam.sahip.sorgu(`UPDATE sevkiyat_plan_duragi SET ${atama} WHERE plan_id = $1`, [id]);
  const kisit = (ad: string) => (h: unknown) => (h as { constraint?: string }).constraint === ad;
  const cikis = `yola_cikis = now(), yola_cikaran_kisi_id = ${String(ofis)}`;
  await assert.rejects(yaz(cikis), kisit('sevkiyat_yola_cikis_onaylida'));
  await assert.rejects(yaz('yola_cikaran_kisi_id = sofor_kisi_id'), kisit('sevkiyat_plan_araci_yola_cikis'));
  await onayla(T);
  await yaz(`sofor_kisi_id = ${String(veli)}, cikis_saati = '09:00'`);
  await durak("tahmini_varis = tahmini_varis + interval '1 minute', tahmini_ayrilis = tahmini_ayrilis + interval '1 minute'");
  await assert.rejects(yaz('kilitli = NOT kilitli'), kisit('sevkiyat_onayli_plan_degismez'));
  await assert.rejects(durak('sira = sira + 1'), kisit('sevkiyat_onayli_plan_degismez'));
  await assert.rejects(yaz(`sofor_kisi_id = NULL, ${cikis}`), kisit('sevkiyat_plan_araci_onayli_sofor'));
  await yaz(cikis);
  await assert.rejects(yaz(`sofor_kisi_id = ${String(ali)}`), kisit('sevkiyat_onayli_plan_degismez'));
  await assert.rejects(yaz("cikis_saati = '10:00'"), kisit('sevkiyat_onayli_plan_degismez'));
  await assert.rejects(durak("tahmini_varis = tahmini_varis + interval '1 minute'"), kisit('sevkiyat_onayli_plan_degismez'));
  await yaz('yola_cikis = NULL, yola_cikaran_kisi_id = NULL');
  await assert.rejects(ortam.sahip.sorgu('UPDATE sevkiyat_plani SET tarih = tarih + 400 WHERE id = $1', [id]), kisit('sevkiyat_plan_duragi_plan_tarihi'));
  await ortam.sahip.sorgu('UPDATE sevkiyat_plani SET onaylandi = now() WHERE id = $1', [id]);
  await assert.rejects(ortam.sahip.sorgu("UPDATE sevkiyat_plani SET onaylandi = onaylandi + interval '1 hour' WHERE id = $1", [id]), kisit('sevkiyat_onayli_plan_satiri_degismez'));
});

test('5276: son şoför, aracı en son yola çıkaran kişidir; taslak, çıkmamış ve geri alınmış sefer sayılmaz; pasif ya da o gün izinli olan önerilmez', async () => {
  const arac = (await tx((db) => servis.aracEkle(db, {
    ad: 'ORN Son Şoför', tur: 'kamyonet', plaka: null, kapasiteKilogram: 1000, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null,
  }))).id;
  const [ilk, ikinci, ucuncu] = await tx(async (db) => [await soforAc(db, 'ORN Son 1'), await soforAc(db, 'ORN Son 2'), await soforAc(db, 'ORN Son 3')] as [number, number, number]);
  const son = async (tarih = '2026-11-30') => (await tx((db) => soforler(db, tarih))).sonSoforler.find((s) => s.aracId === arac)?.kisiId;
  const gun = async (tarih: string, kisi: number) => { const is = await isAc(tarih); await kaydet(tarih, { [arac]: [is] }); await sofor(tarih, arac, { soforKisiId: kisi }); return is; };

  await gun('2026-11-24', ilk);
  assert.equal(await son(), undefined, 'taslak');
  await onayla('2026-11-24');
  assert.equal(await son(), undefined, 'onaylı ama çıkmamış');
  await cikti('2026-11-24', arac);
  assert.equal(await son(), ilk);

  const ilkIs = await gun('2026-11-23', ikinci); await onayla('2026-11-23');
  assert.equal(await son(), ilk);
  await cikti('2026-11-23', arac);
  assert.equal(await son(), ikinci, 'sıra planın günü değil, çıkışın yazıldığı andır');
  await geriAl('2026-11-23', arac);
  assert.equal(await son(), ilk, 'geri alınan çıkış');
  await cikti('2026-11-23', arac);

  await tx((db) => servis.isDurumuDegistir(db, ilkIs, { durum: 'tamamlandi', tarih: '2026-11-23', not: null }, ofis));
  let s = await surum('2026-11-23'); await tx((db) => yeniSefer(db, '2026-11-23', arac, s!, kaynak, { bugun: '2026-11-23', simdi: 0 }));
  const yeniIs = await isAc('2026-11-23', noktaB);
  s = await surum('2026-11-23'); await tx((db) => aracaVer(db, hepsi, '2026-11-23', { anahtarlar: [], isIdleri: [yeniIs], aracId: arac, amac: 'sure', surum: s }, kaynak, '2026-11-23'));
  await sofor('2026-11-23', arac, { soforKisiId: ucuncu });
  s = await surum('2026-11-23'); await tx((db) => servis.onayla(db, '2026-11-23', s!, kaynak, ofis, arac));
  assert.equal(await son(), ikinci, 'ikinci sefer daha çıkmadı');
  await cikti('2026-11-23', arac);
  assert.equal(await son(), ucuncu, 'aynı günün son seferi');

  await ortam.sahip.sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [ucuncu]);
  assert.equal(await son(), undefined, 'pasif şoför önerilmez');
  await ortam.sahip.sorgu('UPDATE kisi SET aktif = true WHERE id = $1', [ucuncu]);
  const merkez = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-IM2', 'ORN Merkez 2') RETURNING id", []))!.id;
  const no = (await ortam.sahip.tek<{ no: number }>("INSERT INTO ik_personel (kimlik, ad, soyad, is_merkezi_id, kisi_id, olusturan_kisi_id, guncelleyen_kisi_id) VALUES ('ORN-902', 'ORN', 'İzinli', $3, $1, $2, $2) RETURNING no", [ucuncu, ofis, merkez]))!.no;
  await ortam.sahip.sorgu(`INSERT INTO ik_izin (kimlik, personel_no, tur, baslangic, bitis, durum, olusturan_kisi_id, guncelleyen_kisi_id)
    VALUES ('00000000-0000-4000-8000-000000000902', $2, 'Yıllık izin', '2026-11-30', '2026-11-30', 'Onaylandı', $1, $1)`, [ofis, no]);
  assert.deepEqual([await son('2026-11-30'), await son('2026-12-01')], [undefined, ucuncu], 'o gün izinli');
});
