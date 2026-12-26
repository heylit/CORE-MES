// 5104 D2: seçilen işler tek komutla araca girer ya da araçlara dağıtılır. Gerçek PostgreSQL, uydurma yol ağı.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { AracaVerGovdesi, GunPlaniCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { aracaVer, HARITASIZ_DAGITIM, NOKTASIZ } from './araca-ver.ts';
import { aracaKoy, aracaVermeEngeli } from './kurallar.ts';
import type { HaritaKaynagi } from './servis.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';
import { izgaraKaynagi } from './test-agi.ts';
import type { Yazan } from './tum-isler.ts';
import { eksikSoforleriSec, soforluOnayla } from './sofor-ortak.test.ts';

const BUGUN = '2026-12-09';
const kaynak = izgaraKaynagi();
const haritasiz: HaritaKaynagi = () => Promise.resolve(null);
let ortam: TestVeritabani;
let kisiId = 0, kucuk = 0, buyuk = 0, firmaA = 0, firmaB = 0, firmaNoktasiz = 0;
const nokta: Record<'A' | 'B' | 'C', number> = { A: 0, B: 0, C: 0 };
const tx = <T>(is: (db: Db) => Promise<T>) => ortam.vt.tx(is);
const ekle = async (sql: string, d: unknown[]) => (await ortam.sahip.tek<{ id: number }>(`${sql} RETURNING id`, d))!.id;

before(async () => {
  ortam = await testVeritabaniKur('sevkiyat_araca_ver');
  kisiId = await tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
  const firma = (ad: string) => ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2)", [ad, kisiId]);
  firmaA = await firma('ORN Firma A'); firmaB = await firma('ORN Firma B'); firmaNoktasiz = await firma('ORN Noktasız');
  const noktaAc = async (ad: string, tur: 'fabrika' | 'musteri', satir: number, sutun: number, firmaId: number | null) =>
    (await tx((db) => sorgu.noktaEkle(db, { ad, tur, enlem: 39.90 + satir * 0.01, boylam: 32.70 + sutun * 0.01, adres: `${ad} adresi`, durakSuresiDakika: 10, firmaId }))).id;
  await noktaAc('ORN Fabrika', 'fabrika', 0, 0, null);
  nokta.A = await noktaAc('ORN Nokta A', 'musteri', 2, 9, firmaA);
  nokta.B = await noktaAc('ORN Nokta B', 'musteri', 9, 3, firmaB);
  nokta.C = await noktaAc('ORN Nokta C', 'musteri', 4, 4, null);
  const arac = async (ad: string, kapasiteKilogram: number) => (await tx((db) => servis.aracEkle(db, { ad, tur: 'kamyonet', plaka: null, kapasiteKilogram, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null }))).id;
  kucuk = await arac('ORN Küçük', 100); buyuk = await arac('ORN Büyük', 1000);
});
after(() => ortam.kaldir());

const yazan = (yetkili = true): Yazan => ({ kisiId, yetkili: () => yetkili });
const kalem = (aciklama: string, firmaId = firmaA) => ekle(
  "INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, adet, istenen_tarih, elle_turu, aciklama) VALUES ('elle', 'gidis', $1, 3, '2026-12-10', 'diger', $2)", [firmaId, aciklama]);
const isAc = async (tarih: string, kilogram: number | null, noktaId = nokta.A) => (await tx((db) => servis.isEkle(db, {
  tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: noktaId, tarih, agirlikKilogram: kilogram, paletSayisi: null, durakSuresiDakika: null,
  alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: 'ORN iş', sabitAracId: null,
}))).id;
const surumu = async (tarih: string) => (await tx((db) => sorgu.planGetir(db, tarih)))?.surum ?? null;
const ver = async (tarih: string, aracId: number | null, s: { isIdleri?: number[]; anahtarlar?: string[]; surum?: number | null }, ek: { yazan?: Yazan; kaynak?: HaritaKaynagi } = {}): Promise<GunPlaniCevabi> => {
  // Şoför bu testlerin konusu değildir: her aracın şoförü vardır.
  await tx(async (db) => { if (aracId === null && s.surum === undefined) await sorgu.planOlustur(db, tarih, 'sure'); await eksikSoforleriSec(db, tarih); });
  const govde: AracaVerGovdesi = { anahtarlar: s.anahtarlar ?? [], isIdleri: s.isIdleri ?? [], aracId, amac: 'sure', surum: s.surum === undefined ? await surumu(tarih) : s.surum };
  const cevap = await tx((db) => aracaVer(db, ek.yazan ?? yazan(), tarih, govde, ek.kaynak ?? kaynak, BUGUN));
  return { ...cevap, onayEngelleri: cevap.onayEngelleri.filter((e) => !e.endsWith('şoför seçilmedi.')) };
};
const aractaki = (p: GunPlaniCevabi, aracId: number) => p.rotalar.find((r) => r.aracId === aracId)!.ogeler.map((o) => ('isId' in o ? o.isId : 0));
const isDurumu = async (id: number) => { const i = (await tx((db) => sorgu.isGetir(db, id)))!; return [i.durum, i.tarih]; };
const isSayisi = async () => (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM sevkiyat_isi', []))!.n;

test('K5: gönderilmemiş kalem ile havuzdaki iş tek komutla aynı araca girer', async () => {
  const T = '2026-12-10', k = await kalem('ORN birlikte'), i = await isAc(T, 20, nokta.B);
  const p = await ver(T, buyuk, { anahtarlar: [`kalem:${String(k)}`], isIdleri: [i] });
  assert.equal(aractaki(p, buyuk).length, 2);
  assert.ok(aractaki(p, buyuk).includes(i));
  assert.deepEqual([aractaki(p, kucuk), p.bekleyen, p.surum !== null], [[], [], true]);
  assert.deepEqual(await isDurumu(i), ['planlandi', T]);
});

test('K5: işlerden biri uygun değilse hiçbir şey yazılmaz: kalem serbest kalmaz, iş ve plan açılmaz', async () => {
  const T = '2026-12-11', k = await kalem('ORN sağlam'), yersiz = await kalem('ORN yersiz', firmaNoktasiz), once = await isSayisi();
  await assert.rejects(ver(T, buyuk, { anahtarlar: [`kalem:${String(k)}`, `kalem:${String(yersiz)}`] }), new RegExp(NOKTASIZ.slice(0, 40)));
  await assert.rejects(ver(T, buyuk, { anahtarlar: [`kalem:${String(k)}`], isIdleri: [999999] }), /İş bulunamadı/);
  assert.equal(await isSayisi(), once);
  assert.equal(await surumu(T), null);
  assert.deepEqual(await ortam.sahip.tek('SELECT serbest_zamani AS s, is_id AS i FROM sevkiyat_bekleyen WHERE id = $1', [k]), { s: null, i: null });
});

test('iş başka araca verilince eskisinden çıkar; ileri tarihli havuz işi aracın gününe gelir, istenen günü değişmez', async () => {
  const T = '2026-12-12', a = await isAc(T, 20), ileri = await isAc('2026-12-20', 20, nokta.B);
  await ver(T, kucuk, { isIdleri: [a] });
  const p = await ver(T, buyuk, { isIdleri: [a, ileri] });
  assert.deepEqual([aractaki(p, kucuk), aractaki(p, buyuk).length], [[], 2]);
  assert.deepEqual(await isDurumu(ileri), ['planlandi', T]);
  assert.equal((await tx((db) => sorgu.isGetir(db, ileri)))!.istenenTarih, '2026-12-20');
});

test('bugünün aracındaki iş ileri günün aracına verilir: eski günün aracından çıkar ve o planın sürümü artar; ikisi birden seçilince de geçer', async () => {
  // Uzak tarih: günü geçmiş taslaktaki iş zaten listeye girer, denenen o değil.
  const T = '2099-12-22', ERTESI = '2099-12-23', a = await isAc(T, 20), kalan = await isAc(T, 20, nokta.C), b = await isAc(ERTESI, 20, nokta.B);
  await ver(T, kucuk, { isIdleri: [a, kalan] });
  await ver(ERTESI, buyuk, { isIdleri: [b] });
  const once = (await surumu(T))!, p = await ver(ERTESI, kucuk, { isIdleri: [a, b] });
  assert.deepEqual([aractaki(p, buyuk), aractaki(p, kucuk).sort((x, y) => x - y)], [[], [a, b].sort((x, y) => x - y)]);
  assert.deepEqual(aractaki(await tx((db) => servis.gunPlani(db, T, kaynak)), kucuk), [kalan]);
  assert.deepEqual([await isDurumu(a), await isDurumu(kalan), await surumu(T)], [['planlandi', ERTESI], ['planlandi', T], once + 1]);
});

test('kişinin seçtiği araca sığmayan iş de girer; aşım uyarı ve onay engeli olur, araçtaki sıra bozulmaz', async () => {
  const T = '2026-12-13', a = await isAc(T, 100), b = await isAc(T, null, nokta.B), agir = await isAc(T, 1);
  await ver(T, kucuk, { isIdleri: [a] });
  const tam = await ver(T, kucuk, { isIdleri: [b] });
  assert.deepEqual(tam.onayEngelleri, [], '100 kg araçta 100 kg sınırdadır; yükü bilinmeyen iş engel değildir');
  const sira = aractaki(tam, kucuk), p = await ver(T, kucuk, { isIdleri: [agir] });
  assert.deepEqual(aractaki(p, kucuk).filter((x) => x === a || x === b), sira);
  assert.ok(aractaki(p, kucuk).includes(0), '1 kg fazlası araya fabrikaya dönüş koyar');
  assert.deepEqual(p.onayEngelleri, []);
  const sigmaz = await isAc(T, 101), q = await ver(T, kucuk, { isIdleri: [sigmaz] });
  assert.ok(aractaki(q, kucuk).includes(sigmaz));
  assert.equal(q.onayEngelleri.length, 1, 'tek başına 101 kg hiçbir seferde sığmaz');
});

test('K6: dağıtmak araçlardaki işlere ve sıralarına dokunmaz, kilitli araca iş koymaz; sığmayan iş havuzda nedeniyle kalır', async () => {
  const T = '2026-12-14', a = await isAc(T, 10), b = await isAc(T, 10, nokta.B), secilmeyen = await isAc(T, 10, nokta.C), dev = await isAc(T, 5000);
  await tx(async (db) => servis.kaydet(db, T, { amac: 'sure', surum: null, rotalar: [{ aracId: buyuk, kilitli: true, ogeler: [{ isId: b, alis: false }, { isId: a, alis: false }] }] }, kaynak));
  const c = await isAc(T, 10, nokta.C);
  const p = await ver(T, null, { isIdleri: [c, dev] });
  assert.deepEqual([aractaki(p, buyuk), aractaki(p, kucuk)], [[b, a], [c]]);
  assert.deepEqual(p.yerlesemeyen.map((x) => x.isId), [dev]);
  assert.ok(p.yerlesemeyen[0]!.neden.length > 0);
  assert.ok(p.bekleyen.includes(secilmeyen) && p.bekleyen.includes(dev), 'seçilmeyen iş kendiliğinden araca girmez');
});

test('K6: pasif noktanın işi araçtaki yerini ve ara dönüşünü korur; dağıtmak onu düşürmez', async () => {
  const T = '2026-12-21', kapanan = (await tx((db) => sorgu.noktaEkle(db, { ad: 'ORN Kapanan', tur: 'diger', enlem: 39.93, boylam: 32.73, adres: null, durakSuresiDakika: 10, firmaId: null }))).id;
  const eski = await isAc(T, 10, kapanan), a = await isAc(T, 10), c = await isAc(T, 10, nokta.C);
  await tx(async (db) => servis.kaydet(db, T, { amac: 'sure', surum: null, rotalar: [{ aracId: buyuk, kilitli: true, ogeler: [{ isId: eski, alis: false }, { araDonus: true }, { isId: a, alis: false }] }] }, kaynak));
  await ortam.sahip.tek('UPDATE sevkiyat_noktasi SET aktif = false WHERE id = $1 RETURNING id', [kapanan]);
  const p = await ver(T, null, { isIdleri: [c] });
  assert.deepEqual([aractaki(p, buyuk), aractaki(p, kucuk)], [[eski, 0, a], [c]]);
});

test('K6: onaylı araca iş verilmez, işleri ve saatleri aynı kalır; yoldaki iş başka güne de verilmez, uygun araç onaylı aracı seçmez', async () => {
  const T = '2026-12-15', a = await isAc(T, 10), b = await isAc(T, 10, nokta.B);
  await ver(T, buyuk, { isIdleri: [a] });
  await tx(async (db) => soforluOnayla(db, T, (await sorgu.planGetir(db, T))!.surum, kaynak, kisiId));
  const once = (await tx((db) => servis.gunPlani(db, T, kaynak))).rotalar;
  await assert.rejects(ver(T, buyuk, { isIdleri: [b] }), /Önce onayını kaldırın/);
  await assert.rejects(ver('2026-12-16', buyuk, { isIdleri: [a] }), /aracı onaylı/);
  assert.deepEqual((await tx((db) => servis.gunPlani(db, T, kaynak))).rotalar, once);
  const p = await ver(T, null, { isIdleri: [b] });
  assert.deepEqual([aractaki(p, buyuk), aractaki(p, kucuk)], [[a], [b]]);
});

test('K7: iki kişi aynı anda verirse biri yazılır, öteki çakışma alır; güncel sürümle ikincisi de girer, iş kaybolmaz', async () => {
  const T = '2026-12-17', a = await isAc(T, 10), b = await isAc(T, 10, nokta.B), ilk = await isAc(T, 10, nokta.C);
  await ver(T, kucuk, { isIdleri: [ilk] });
  const surum = await surumu(T);
  const sonuc = await Promise.allSettled([ver(T, buyuk, { isIdleri: [a], surum }), ver(T, kucuk, { isIdleri: [b], surum })]);
  assert.deepEqual(sonuc.map((x) => x.status).sort(), ['fulfilled', 'rejected']);
  assert.match(String((sonuc.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason), /bu arada değiştirildi/);
  const p = sonuc[0].status === 'rejected' ? await ver(T, buyuk, { isIdleri: [a] }) : await ver(T, kucuk, { isIdleri: [b] });
  assert.deepEqual([aractaki(p, buyuk), aractaki(p, kucuk).sort((x, y) => x - y)], [[a], [ilk, b].sort((x, y) => x - y)]);
});

test('harita paketi yokken seçilen araca verilir, kendiliğinden dağıtılmaz', async () => {
  const T = '2026-12-18', a = await isAc(T, 10);
  await assert.rejects(ver(T, null, { isIdleri: [a] }, { kaynak: haritasiz }), new RegExp(HARITASIZ_DAGITIM.slice(0, 30)));
  const p = await ver(T, buyuk, { isIdleri: [a] }, { kaynak: haritasiz });
  assert.deepEqual([aractaki(p, buyuk), p.haritaVar], [[a], false]);
  assert.ok(p.onayEngelleri.length > 0);
});

test('yetki ve gün: iş yazamayan gönderilmemiş kalemi veremez, işi verir; geçmiş güne verilmez', async () => {
  const T = '2026-12-19', k = await kalem('ORN yetki'), a = await isAc(T, 10);
  await assert.rejects(ver(T, buyuk, { anahtarlar: [`kalem:${String(k)}`] }, { yazan: yazan(false) }), /yetkisi gerekir/);
  assert.deepEqual(aractaki(await ver(T, buyuk, { isIdleri: [a] }, { yazan: yazan(false) }), buyuk), [a]);
  await assert.rejects(ver('2026-12-08', buyuk, { isIdleri: [a] }), /Geçmiş gün/);
});

test('kural: araca verme engeli ve yer bulunamayan işin yeri', () => {
  const is = (durum: string, tarih = '2026-12-10', iptalEdildi = false) => ({ durum, tarih, iptalEdildi });
  assert.equal(aracaVermeEngeli(is('havuzda', '2026-12-30'), '2026-12-10'), null);
  assert.equal(aracaVermeEngeli(is('planlandi'), '2026-12-10'), null);
  for (const x of [null, is('havuzda', '2026-12-10', true), is('yolda'), is('tamamlandi'), is('planlandi', '2026-12-11')]) assert.notEqual(aracaVermeEngeli(x, '2026-12-10'), null);
  const rota = [{ aracId: 1, kilitli: false, ogeler: [{ isId: 1, alis: false }, { isId: 2, alis: false }] }];
  const yer = (id: number) => (id === 1 ? 10 : 20);
  const sira = (r: ReturnType<typeof aracaKoy>, aracId = 1) => r.find((x) => x.aracId === aracId)!.ogeler;
  assert.deepEqual(sira(aracaKoy(rota, { id: 3, tur: 'teslimat', noktaId: 10 }, 1, yer)), [{ isId: 1, alis: false }, { isId: 3, alis: false }, { isId: 2, alis: false }]);
  assert.deepEqual(sira(aracaKoy(rota, { id: 3, tur: 'alim', noktaId: 30 }, 1, yer)).at(-1), { isId: 3, alis: true });
  assert.deepEqual(sira(aracaKoy(rota, { id: 3, tur: 'aktarma', noktaId: 10 }, 2, yer), 2), [{ isId: 3, alis: true }, { isId: 3, alis: false }]);
});
