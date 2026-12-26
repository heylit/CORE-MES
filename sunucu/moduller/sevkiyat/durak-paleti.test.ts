// 4935: palet sayısı durağa bir kez girilir. Durak kayıtlı plandan kurulur; iş duraktan ayrılınca sayı bilinmiyor olur. Gerçek PostgreSQL.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { aracYuku, type YukUgramasi } from '#paylasilan/sevk-yuku.ts';
import { durakPaletiGovdesi, type Is, type RotaOgesi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { HaritaKaynagi } from './servis.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';
import { izgaraKaynagi } from './test-agi.ts';
import { soforluOnayla, yoldaSonuc } from './sofor-ortak.test.ts';

let ortam: TestVeritabani;
let vt: Veritabani;
const kaynak = izgaraKaynagi();
// Harita hesabı yavaştır; yalnız onayda ve hesabın kendisi sınanırken kullanılır.
const haritasiz: HaritaKaynagi = () => Promise.resolve(null);
const tx = <T>(is: (db: Db) => Promise<T>) => vt.tx(is);
const hata = (kod: string, parca = '') => (h: unknown) => h instanceof UygulamaHatasi && h.kod === kod && h.message.includes(parca);
const BOS_IS = { alisNoktasiId: null, birakisNoktasiId: null, agirlikKilogram: null, paletSayisi: null, durakSuresiDakika: null, alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null };
const ARAC = { tur: 'kamyonet' as const, plaka: null, kapasiteKilogram: 1000, kapasitePalet: 4, musaitBaslangic: '08:00', musaitBitis: '18:00', kilometreMaliyeti: null, saatMaliyeti: null, gunlukMaliyet: null };
let n1 = 0, n2 = 0, k1 = 0, k2 = 0, gun = 0, T = '';

before(async () => {
  ortam = await testVeritabaniKur('sevkiyat_palet');
  vt = ortam.vt;
  const nokta = (ad: string, tur: 'fabrika' | 'diger', satir: number, sutun: number) => tx((db) => sorgu.noktaEkle(db, { ad, tur, enlem: 39.90 + satir * 0.01, boylam: 32.70 + sutun * 0.01, adres: null, durakSuresiDakika: 10, firmaId: null }));
  await nokta('Deneme Fabrika', 'fabrika', 0, 0);
  n1 = (await nokta('Nokta 1', 'diger', 2, 9)).id; n2 = (await nokta('Nokta 2', 'diger', 9, 3)).id;
  k1 = (await tx((db) => servis.aracEkle(db, { ...ARAC, ad: 'Araç 1' }))).id;
  k2 = (await tx((db) => servis.aracEkle(db, { ...ARAC, ad: 'Araç 2' }))).id;
});
after(() => ortam.kaldir());
// Her test kendi gününde çalışır; önceki testin havuzu bu güne taşmaz.
beforeEach(async () => {
  T = `2026-10-${String(++gun).padStart(2, '0')}`;
  await tx((db) => db.sorgu("UPDATE sevkiyat_isi SET iptal_edildi = now() WHERE iptal_edildi IS NULL AND durum IN ('havuzda', 'planlandi')"));
});

const is = (nokta = n1, g: object = {}) => tx((db) => servis.isEkle(db, { ...BOS_IS, tur: 'teslimat', birakisNoktasiId: nokta, tarih: T, ...g }));
const b = (i: { id: number }): RotaOgesi => ({ isId: i.id, alis: false });
const surum = async () => (await tx((db) => sorgu.planGetir(db, T)))?.surum ?? null;
const planla = async (...rotalar: [number, RotaOgesi[]][]) => { const s = await surum(); return tx((db) => servis.kaydet(db, T, { amac: 'sure', surum: s, rotalar: rotalar.map(([aracId, ogeler]) => ({ aracId, kilitli: false, ogeler })) }, haritasiz)); };
const oku = async (...isler: { id: number }[]) => Promise.all(isler.map(async (i) => (await sorgu.isGetir(vt, i.id))!));
const istek = async (palet: number | null, ...isler: { id: number }[]) => ({ palet, isler: (await oku(...isler)).map((i) => ({ id: i.id, surum: i.surum })) });
const yaz = async (palet: number | null, ...isler: { id: number }[]) => { const g = await istek(palet, ...isler); return tx((db) => servis.durakPaletiYaz(db, g)); };
// Yük kayıtlı plandan, sunucu ile ekranın ortak kuralıyla sayılır; haritalı hesapla aynı olduğu ilk testte bir kez denenir.
const yuk = async (aracId = k1, tarih = T) => {
  const p = await tx((db) => servis.gunPlani(db, tarih, haritasiz)), isler = new Map(p.isler.map((i) => [i.id, i])), seferler: YukUgramasi[][] = [[]];
  for (const o of p.rotalar.find((r) => r.aracId === aracId)!.ogeler) {
    if ('araDonus' in o) { seferler.push([]); continue; }
    const i = isler.get(o.isId)!;
    seferler.at(-1)!.push({ tur: i.tur, alis: o.alis, noktaId: o.alis ? i.alisNoktasiId : i.birakisNoktasiId, kilogram: i.agirlikKilogram === null ? null : Number(i.agirlikKilogram), palet: i.paletSayisi, durakPaleti: i.durakPaleti });
  }
  const y = aracYuku(seferler);
  return [y.palet, y.bilinmeyenPalet, y.bilinmeyenKilogram];
};
const haritaliYuk = async () => { const h = (await tx((db) => servis.gunPlani(db, T, kaynak))).rotalar.find((r) => r.aracId === k1)!.hesap!; return [h.enCokPalet, h.bilinmeyenPalet, h.bilinmeyenKilogram]; };

test('P7, P8, P10: iki kalemli durağa 2 yazılınca araçta 2 palet olur; üçüncü kalem sayılmamış kalır, yeniden yazılınca kapanır; boş yazılınca hepsi bilinmiyor', async () => {
  const x = await is(), y = await is(), z = await is();
  const p = await planla([k1, [b(x), b(y)]]);
  assert.deepEqual(await yuk(), [0, 2, 2]);
  const yazilan = await yaz(2, y, x);
  assert.deepEqual(yazilan.map((i) => [i.id, i.paletSayisi, i.durakPaleti?.toplam, i.durakPaleti?.kalem]), [[x.id, null, 2, 2], [y.id, null, 2, 2]]);
  assert.equal(yazilan[0]!.durakPaleti!.grup, yazilan[1]!.durakPaleti!.grup);
  assert.deepEqual(await yuk(), [2, 0, 2]);
  assert.equal(await surum(), p.surum! + 1, 'plan sürümü artar (P19)');
  await assert.rejects(tx((db) => soforluOnayla(db, T, p.surum!, kaynak)), hata('CAKISMA'));
  await planla([k1, [b(x), b(y), b(z)]]);
  assert.deepEqual([await yuk(), await haritaliYuk()], [[2, 1, 3], [2, 1, 3]]);
  await yaz(3, x, y, z);
  assert.deepEqual(await yuk(), [3, 0, 3]);
  await yaz(0, x, y, z);
  assert.deepEqual(await yuk(), [0, 0, 3], 'sıfır palet bilinen değerdir');
  await yaz(null, x, y, z);
  assert.deepEqual(await yuk(), [0, 3, 3]);
  assert.ok((await oku(x, y, z)).every((i) => i.durakPaleti === null && i.paletSayisi === null));
});

test('P16: harita hesabının durak satırı bilinmeyen ağırlık ile paleti ayrı sayar', async () => {
  const x = await is(n1), y = await is(n2, { paletSayisi: 1 });
  await planla([k1, [b(x), b(y)]]);
  const h = (await tx((db) => servis.gunPlani(db, T, kaynak))).rotalar.find((r) => r.aracId === k1)!.hesap!;
  assert.deepEqual([[h.seferler[0]!.bilinmeyenKilogram, h.seferler[0]!.bilinmeyenPalet], ...h.duraklar.map((d) => [d.bilinmeyenKilogram, d.bilinmeyenPalet])], [[2, 1], [1, 0], [0, 0]]);
});

test('tek kalemli durakta sayı işin kendisine yazılır ve işle birlikte gider; eski sayının yerine geçer', async () => {
  const x = await is(n1, { paletSayisi: 1 });
  await planla([k1, [b(x)]]);
  const [s] = await yaz(3, x);
  assert.deepEqual([s!.paletSayisi, s!.durakPaleti], [3, null]);
  await planla([k2, [b(x)]]);
  assert.deepEqual(await yuk(k2), [3, 0, 1]);
});

test('P9, F1, F3, F14: kalemi başka araca, sefere, havuza giden, iptal edilen ya da yapılamayan durağın sayısı bilinmiyor olur; yan yana gelince geri gelir', async () => {
  const x = await is(), y = await is(), z = await is(n2, { paletSayisi: 1 });
  await planla([k1, [b(x), b(y)]]);
  await yaz(2, x, y);
  await planla([k1, [b(x)]], [k2, [b(y)]]);
  assert.deepEqual([await yuk(k1), await yuk(k2)], [[0, 1, 1], [0, 1, 1]]);
  await planla([k1, [b(x), b(z), b(y)]]);
  assert.deepEqual(await yuk(), [1, 2, 3], 'araya başka durak girdi');
  await planla([k1, [b(x), { araDonus: true }, b(y)]]);
  assert.deepEqual(await yuk(), [0, 2, 2], 'araya fabrikaya dönüş girdi');
  await planla([k1, [b(y), b(x)]]);
  assert.deepEqual(await yuk(), [2, 0, 2], 'yan yana gelince sayı geri gelir');
  await tx(async (db) => soforluOnayla(db, T, (await sorgu.planGetir(db, T))!.surum, kaynak));
  await tx((db) => yoldaSonuc(db, x.id, { durum: 'yapilamadi', tarih: T, not: null }));
  assert.equal((await oku(x))[0]!.durum, 'havuzda');
  const ertesi = `2026-11-${T.slice(8)}`;
  await tx(async (db) => servis.kaydet(db, ertesi, { amac: 'sure', surum: (await sorgu.planGetir(db, ertesi))?.surum ?? null, rotalar: [{ aracId: k1, kilitli: false, ogeler: [b(x)] }] }, haritasiz));
  assert.deepEqual(await yuk(k1, ertesi), [0, 1, 1], 'ertesi gün eski toplam görünmez');
  assert.deepEqual((await yaz(1, x)).map((i) => [i.tarih, i.paletSayisi, i.durakPaleti]), [[ertesi, 1, null]], 'yeni günün planında yeniden yazılır');
});

test('F14: öteki kalem iptal edilince kalanın sayısı bilinmiyor olur', async () => {
  const x = await is(), y = await is();
  await planla([k1, [b(x), b(y)]]);
  await yaz(2, x, y);
  await tx((db) => servis.isIptalEt(db, x.id));
  assert.deepEqual(await yuk(), [0, 1, 1]);
});

test('P11: eksik, fazla ya da başka duraktan iş, araçsız iş, eski sürüm, iptal ve onaylı gün reddedilir; hiçbir iş değişmez', async () => {
  const x = await is(), y = await is(), z = await is(n2), havuzda = await is();
  await planla([k1, [b(x), b(y), b(z)]]);
  const once = await oku(x, y, z, havuzda);
  await assert.rejects(yaz(2, x), hata('DOGRULAMA', 'durağın bütün işleri'));
  await assert.rejects(yaz(2, x, y, z), hata('DOGRULAMA'));
  await assert.rejects(yaz(2, x, z), hata('DOGRULAMA'));
  await assert.rejects(yaz(2, havuzda), hata('DOGRULAMA'));
  await assert.rejects(yaz(2, x, y, havuzda), hata('DOGRULAMA'));
  const eski = await istek(2, x, y); eski.isler[1]!.surum -= 1;
  await assert.rejects(tx((db) => servis.durakPaletiYaz(db, eski)), hata('CAKISMA'));
  await assert.rejects(tx((db) => servis.durakPaletiYaz(db, { palet: 2, isler: [{ id: 999999, surum: 1 }] })), hata('BULUNAMADI'));
  assert.deepEqual(await oku(x, y, z, havuzda), once);
  await tx((db) => servis.isIptalEt(db, havuzda.id));
  await assert.rejects(yaz(2, havuzda), hata('BULUNAMADI'));
  await tx(async (db) => soforluOnayla(db, T, (await sorgu.planGetir(db, T))!.surum, kaynak));
  await assert.rejects(yaz(2, x, y), hata('GECERSIZ', 'Araç onaylı'));
});

test('P11: onayı kaldırılmış günde sonuçlanmış iş varsa durağın paleti yazılmaz', async () => {
  const x = await is(), y = await is();
  await planla([k1, [b(x), b(y)]]);
  await tx((db) => db.sorgu("UPDATE sevkiyat_isi SET durum = 'tamamlandi' WHERE id = $1", [y.id]));
  await assert.rejects(yaz(2, x, y), hata('GECERSIZ', 'tamamlanmış'));
  assert.deepEqual((await oku(x, y)).map((i) => i.durakPaleti), [null, null]);
});

test('P11, F19: gövde: 0 ve 100 geçer; 101, ondalık, eksi, boş liste ve aynı iş iki kez reddedilir', () => {
  const dene = (palet: unknown, isler: unknown = [{ id: 1, surum: 1 }]) => durakPaletiGovdesi.safeParse({ palet, isler }).success;
  assert.deepEqual([dene(0), dene(100), dene(null)], [true, true, true]);
  assert.deepEqual([dene(101), dene(1.5), dene(-1), dene('2'), dene(2, []), dene(2, [{ id: 1, surum: 1 }, { id: 1, surum: 1 }])], [false, false, false, false, false, false]);
});

test('P12, F4: al-bırak işi durağın sayısına girmez, kendi sayısını taşır; aynı noktada alım ile teslim ayrı yazılır', async () => {
  const x = await is(), y = await is(), ab = await is(n1, { tur: 'aktarma', alisNoktasiId: n2, paletSayisi: 1 }), alim = await is(n1, { tur: 'alim', alisNoktasiId: n1, birakisNoktasiId: null });
  await planla([k1, [{ isId: ab.id, alis: true }, b(x), b(ab), b(y), { isId: alim.id, alis: true }]]);
  await assert.rejects(yaz(2, x, y, ab), hata('DOGRULAMA'));
  await yaz(2, x, y); await yaz(1, alim);
  assert.deepEqual((await oku(x, y, ab, alim)).map((i) => [i.paletSayisi, i.durakPaleti?.toplam ?? null]), [[null, 2], [null, 2], [1, null], [1, null]]);
  assert.deepEqual(await yuk(), [3, 0, 4]);
});

test('P14: gruptaki işe formdan ayrı palet yazılmaz; öteki alanlar değişince durağın sayısı kalır', async () => {
  const x = await is(), y = await is();
  await planla([k1, [b(x), b(y)]]);
  await yaz(2, x, y);
  const govde = async (g: object) => ({ ...BOS_IS, tur: 'teslimat' as const, birakisNoktasiId: n1, tarih: T, surum: (await oku(x))[0]!.surum, ...g });
  const ayri = await govde({ paletSayisi: 1 });
  await assert.rejects(tx((db) => servis.isGuncelle(db, x.id, ayri)), hata('GECERSIZ', 'durağın Palet alanından'));
  const kalan = await govde({ agirlikKilogram: 40, aciklama: 'Örnek' });
  const yeni = await tx((db) => servis.isGuncelle(db, x.id, kalan));
  assert.deepEqual([yeni.durakPaleti?.toplam, Number(yeni.agirlikKilogram)], [2, 40]);
  assert.deepEqual(await yuk(), [2, 0, 1]);
});

test('R13: durağın sayısı geçerliyken yalnız durağından değişir; al-bırağa çevrilen ya da kalemi ayrılmış iş kendi sayısını alır', async () => {
  const x = await is(), y = await is(), z = await is();
  await planla([k1, [b(x), b(y), b(z)]]);
  await yaz(3, x, y, z);
  const guncelle = async (i: { id: number }, g: object) => { const govde = { ...BOS_IS, tur: 'teslimat' as const, birakisNoktasiId: n1, tarih: T, surum: (await oku(i))[0]!.surum, ...g }; return tx((db) => servis.isGuncelle(db, i.id, govde)); };
  await assert.rejects(guncelle(x, { paletSayisi: 1 }), hata('GECERSIZ', 'durağın Palet alanından'));
  // Al-bırak durağın sayısına girmez: çevrilince girişten çıkar, plandan da düşer, sayısı formdan yazılır ve sonra değişir.
  const ab = { tur: 'aktarma' as const, alisNoktasiId: n2 };
  const cevrilen = await guncelle(x, { ...ab, paletSayisi: 1 });
  assert.deepEqual([cevrilen.paletSayisi, cevrilen.durakPaleti], [1, null]);
  assert.equal((await guncelle(x, { ...ab, paletSayisi: 2 })).paletSayisi, 2);
  // Üç kalemlik giriş ikiye indi: kalanların sayısı bilinmiyor, formdan yazılabilir.
  assert.deepEqual(await yuk(), [0, 2, 2]);
  const kalan = await guncelle(y, { paletSayisi: 1 });
  assert.deepEqual([kalan.paletSayisi, kalan.durakPaleti], [1, null]);
  assert.deepEqual(await yuk(), [1, 1, 2]);
  // Havuza dönen iş plana alınmadan da sayı alır.
  await planla([k1, [b(y)]]);
  const havuzda = await guncelle(z, { paletSayisi: 4 });
  assert.deepEqual([havuzda.paletSayisi, havuzda.durakPaleti], [4, null]);
});
test('R13: al-bırağa çevrilen işin sayısı boş bırakılırsa durağın girişi yine silinir', async () => {
  const x = await is(), y = await is();
  await planla([k1, [b(x), b(y)]]);
  await yaz(2, x, y);
  const surum = (await oku(x))[0]!.surum;
  const yeni = await tx((db) => servis.isGuncelle(db, x.id, { ...BOS_IS, tur: 'aktarma', alisNoktasiId: n2, birakisNoktasiId: n1, tarih: T, surum }));
  assert.deepEqual([yeni.paletSayisi, yeni.durakPaleti], [null, null]);
});

test('P2, P13, F12, F13: 0 kg bilinmiyor saklanır ve bilinmiyor okunur; eski 0 kg, 1 paletlik kayıt "1 palet" kalır ve düzenlenebilir', async () => {
  const sifir = await is(n1, { agirlikKilogram: 0, paletSayisi: 0 });
  assert.deepEqual([sifir.agirlikKilogram, sifir.paletSayisi], [null, 0]);
  const satir = (await vt.tek<{ kg: string | null }>('SELECT agirlik_kilogram AS kg FROM sevkiyat_isi WHERE id = $1', [sifir.id]))!;
  assert.equal(satir.kg, null);
  await vt.sorgu('UPDATE sevkiyat_isi SET agirlik_kilogram = 0, palet_sayisi = 1 WHERE id = $1', [sifir.id]);
  const eski = (await tx((db) => servis.gunPlani(db, T, haritasiz))).isler.find((i) => i.id === sifir.id)!;
  assert.deepEqual([eski.agirlikKilogram, eski.paletSayisi], [null, 1]);
  const d = await tx((db) => servis.isGuncelle(db, eski.id, { ...BOS_IS, tur: 'teslimat', birakisNoktasiId: n1, tarih: T, paletSayisi: 1, aciklama: 'Örnek', surum: eski.surum }));
  assert.deepEqual([d.agirlikKilogram, d.paletSayisi, d.aciklama], [null, 1, 'Örnek']);
});

test('P18: yükü bilinmeyen plan onaylanır ve kurallara uygun kalır; bilinen kısım aşarsa uyarı çıkar', async () => {
  const x = await is(), y = await is(n1, { agirlikKilogram: 1200 });
  const haritali = async () => tx((db) => servis.gunPlani(db, T, kaynak));
  await planla([k1, [b(x)]]);
  let p = await haritali();
  assert.deepEqual([p.onayEngelleri, p.rotalar.find((r) => r.aracId === k1)!.hesap!.kurallaraUygun], [['Araç 1: şoför seçilmedi.'], true]);
  await planla([k1, [b(x), b(y)]]);
  p = await haritali();
  assert.match(p.rotalar.find((r) => r.aracId === k1)!.hesap!.uyarilar.join(' '), /en az 1\.200 \/ 1\.000 kg$/);
  p = await planla([k1, [b(x)]]);
  assert.ok((await tx((db) => soforluOnayla(db, T, p.surum!, kaynak))).rotalar.find((r) => r.aracId === k1)!.onaylandi);
});

// İlk komut kilidini tutarken ikincisi beklemeye başlar; ilk biter, ikincinin sonucu döner.
async function yaris<A, B>(ilk: (db: Db) => Promise<A>, ikinci: () => Promise<B>): Promise<PromiseSettledResult<B>> {
  let birak!: () => void, tuttu!: (pid: number) => void;
  const tutuluyor = new Promise<void>((r) => { birak = r; }), kilitte = new Promise<number>((r) => { tuttu = r; });
  const ilkIs = tx(async (db) => { await ilk(db); tuttu((await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid); await tutuluyor; });
  const pid = await Promise.race([kilitte, ilkIs.then(() => 0)]);
  const sonuc = Promise.allSettled([ikinci()]);
  let bekliyor = false;
  for (const sinir = Date.now() + 8000; pid !== 0 && !bekliyor && Date.now() < sinir;) {
    bekliyor = (await vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n > 0;
    if (!bekliyor) await new Promise((r) => setTimeout(r, 20));
  }
  birak(); await ilkIs;
  assert.ok(bekliyor, 'ikinci komut kilitte beklemedi; yarış sınanmadı');
  return (await sonuc)[0]!;
}
const reddedildi = (s: PromiseSettledResult<unknown>, kod: string) => assert.ok(s.status === 'rejected' && hata(kod)(s.reason), s.status === 'rejected' ? String(s.reason) : 'reddedilmedi');
async function ikiKalem(): Promise<[Is, Is, number]> {
  const x = await is(), y = await is();
  return [x, y, (await planla([k1, [b(x), b(y)]])).surum!];
}

test('eşzamanlı: iki kişi aynı durağa yazarsa ikincisi 409 alır, ilk sayı kalır', async () => {
  const [x, y] = await ikiKalem(), g = await istek(2, x, y);
  reddedildi(await yaris((db) => servis.durakPaletiYaz(db, g), () => tx((db) => servis.durakPaletiYaz(db, { ...g, palet: 5 }))), 'CAKISMA');
  assert.deepEqual(await yuk(), [2, 0, 2]);
});

test('eşzamanlı: plan onaylanırken gelen palet yazılmaz; palet yazılırken gelen onay eski sürümle geçmez', async () => {
  const [x, y, s] = await ikiKalem(), g = await istek(2, x, y);
  reddedildi(await yaris((db) => servis.durakPaletiYaz(db, g), () => tx((db) => soforluOnayla(db, T, s, kaynak))), 'CAKISMA');
  const g2 = await istek(5, x, y), s2 = (await surum())!;
  reddedildi(await yaris((db) => soforluOnayla(db, T, s2, kaynak), () => tx((db) => servis.durakPaletiYaz(db, g2))), 'GECERSIZ');
  assert.deepEqual((await oku(x, y)).map((i) => i.durakPaleti?.toplam), [2, 2]);
});

test('eşzamanlı: iş iptal edilirken ya da başka araca verilirken gelen palet eski durağa yazılmaz', async () => {
  const [x, y, s] = await ikiKalem();
  let g = await istek(2, x, y);
  reddedildi(await yaris((db) => servis.kaydet(db, T, { amac: 'sure', surum: s, rotalar: [{ aracId: k1, kilitli: false, ogeler: [b(x)] }, { aracId: k2, kilitli: false, ogeler: [b(y)] }] }, haritasiz),
    () => tx((db) => servis.durakPaletiYaz(db, g))), 'DOGRULAMA');
  await planla([k1, [b(x), b(y)]]);
  g = await istek(2, x, y);
  reddedildi(await yaris((db) => servis.isIptalEt(db, x.id), () => tx((db) => servis.durakPaletiYaz(db, g))), 'BULUNAMADI');
  assert.equal((await oku(y))[0]!.durakPaleti, null);
});

test('eşzamanlı: palet ile toplu irsaliye numarası aynı işlere yazılırsa ikincisi 409 alır, kilitlenme çıkmaz', async () => {
  const [x, y] = await ikiKalem(), g = await istek(2, x, y);
  const nolar = g.isler.map((i, n) => ({ ...i, belgeNo: `ORN-${n}` }));
  reddedildi(await yaris((db) => servis.belgeNolariYaz(db, nolar), () => tx((db) => servis.durakPaletiYaz(db, g))), 'CAKISMA');
  const g2 = await istek(2, x, y);
  reddedildi(await yaris((db) => servis.durakPaletiYaz(db, g2), () => tx((db) => servis.belgeNolariYaz(db, g2.isler.map((i, n) => ({ ...i, belgeNo: `ORN-9${n}` }))))), 'CAKISMA');
});
