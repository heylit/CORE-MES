import assert from 'node:assert/strict';
import { test } from 'node:test';
import { yiginAnahtari, type SayimYigini } from '#paylasilan/sayim-yigini.ts';
import { durumKaymasi, onaydaYetmezMi, sayimFarkiNotlari, yiginAdi, type SayimNotuBaglami, type SayimOlayi } from './sayim-kurallar.ts';

const y = (o: Partial<SayimYigini> = {}): SayimYigini => ({ malzemeId: 1, partiId: 7, statuId: null, kaliteDurumu: 'serbest', ...o });
const f = (fark: bigint, o: Partial<SayimYigini> = {}) => ({ ...y(o), fark });
const anahtarlar = (l: readonly SayimYigini[]) => new Set(l.map(yiginAnahtari));

test('durum kayması: toplam tutarsa yalnız ret, tutmazsa yalnız onay; aynı yön ve iki serbest lot kayma değildir', () => {
  const tutan = [f(-3000n), f(3000n, { statuId: 3 })];
  assert.deepEqual(durumKaymasi(tutan), { ters: anahtarlar(tutan), yalnizRet: anahtarlar(tutan) });
  const tutmayan = [f(-3000n), f(2000n, { statuId: 3 })];
  assert.deepEqual(durumKaymasi(tutmayan), { ters: anahtarlar(tutmayan), yalnizRet: new Set() });
  for (const l of [[f(3000n), f(3000n, { statuId: 3 })], [f(-3000n), f(3000n, { partiId: 8 })], [f(-3000n), f(3000n, { partiId: 8, statuId: 3 })], [f(-3000n), f(0n, { statuId: 3 })]]) {
    assert.deepEqual(durumKaymasi(l), { ters: new Set(), yalnizRet: new Set() });
  }
});

test("durum kayması (5013): eksi satırı 0'a getiren miktar sayılmış parça değildir; ters görünür ama yalnız reddedilir yapmaz", () => {
  const eksi = (fark: bigint, kapanis: bigint) => ({ ...f(fark, { statuId: 3 }), eksiKapanisi: kapanis });
  const kapanan = [eksi(10000n, 10000n), f(-10000n)];
  assert.deepEqual(durumKaymasi(kapanan), { ters: anahtarlar(kapanan), yalnizRet: new Set() });
  // Eksi satırda 3 parça sayıldı, serbest 3 eksik: parça başka durumda.
  const kayan = [eksi(13000n, 10000n), f(-3000n)];
  assert.deepEqual(durumKaymasi(kayan).yalnizRet, anahtarlar(kayan));
  // Öteki iki satır birbirini tutuyor: yalnız onlar reddedilir, eksi satır kapanabilir.
  const uclu = [eksi(10000n, 10000n), f(-2000n), f(2000n, { statuId: 4 })];
  assert.deepEqual(durumKaymasi(uclu).yalnizRet, anahtarlar(uclu.slice(1)));
});

test('durum kayması: lotsuz fark varsa malzemenin bütün lotları birlikte bakılır; başka malzeme karışmaz', () => {
  const l = [f(-3000n, { partiId: 7 }), f(3000n, { partiId: null, statuId: 3 })];
  assert.deepEqual(durumKaymasi([...l, f(5000n, { malzemeId: 2 })]).yalnizRet, anahtarlar(l));
});

test('onayda serbest olmayan satır eksiye ve yola çıkan payın altına inmez; serbest satır inebilir, fazla her zaman yazılır', () => {
  const s = y({ statuId: 3 });
  assert.equal(onaydaYetmezMi(s, { bakiye: 3000n, yolda: 0n, fark: -3000n }), false);
  assert.equal(onaydaYetmezMi(s, { bakiye: 2000n, yolda: 0n, fark: -3000n }), true);
  assert.equal(onaydaYetmezMi(s, { bakiye: 4000n, yolda: 2000n, fark: -3000n }), true);
  assert.equal(onaydaYetmezMi(s, { bakiye: 5000n, yolda: 2000n, fark: -3000n }), false);
  assert.equal(onaydaYetmezMi(s, { bakiye: -5000n, yolda: 0n, fark: 1000n }), false);
  assert.equal(onaydaYetmezMi(y(), { bakiye: 0n, yolda: 0n, fark: -3000n }), false);
});

test('yığın adı: statü ve kalite birlikte yazar; adı bilinmeyen statü "İşlem görmüş"', () => {
  const adlar = new Map([[3, 'Deneme işlemi bitti']]);
  assert.deepEqual([y(), y({ statuId: 3 }), y({ statuId: 3, kaliteDurumu: 'red' }), y({ statuId: 9 }), y({ kaliteDurumu: 'sartli' })].map((x) => yiginAdi(x, adlar)),
    ['Serbest', 'Deneme işlemi bitti', 'Deneme işlemi bitti · Red', 'İşlem görmüş', 'Şartlı']);
});

const olay = (o: Partial<SayimOlayi> = {}): SayimOlayi => ({ ...y(), konumId: 41, konumKod: 'A-1', fark: -3000n, tarih: null, ...o });
const baglam = (o: Partial<SayimNotuBaglami> = {}): SayimNotuBaglami => ({ olaylar: [], kararli: [], yolda: 0n, ayrilan: 0n, kalan: null, eskiYontem: false, statuAdlari: new Map(), ...o });
test('onay notu: aynı lotta başka gözdeki ters fark yazar; aynı yön, lotu bilinmeyen başka göz ve iki serbest yığın yazmaz', () => {
  const fark = { ...olay(), yalnizRet: false };
  const ters = olay({ konumId: 42, konumKod: 'B-2', statuId: 3, fark: 1500n });
  assert.deepEqual(sayimFarkiNotlari(fark, baglam({ olaylar: [ters] })), ['Aynı parçada ters fark: B-2, İşlem görmüş, 1,5 fazla (onay bekliyor).']);
  for (const o of [{ ...ters, fark: -1n }, { ...ters, partiId: null }, { ...ters, statuId: null }]) assert.deepEqual(sayimFarkiNotlari(fark, baglam({ olaylar: [o] })), []);
});

test('onay notu: serbest fazlada lotun kararı bekleyen parçası, eksikte ayrılan emir ve hurda yolu, yola çıkan pay yazar', () => {
  const kararli = [{ ...y({ kaliteDurumu: 'red' as const }), konumKod: 'KRT-1', miktar: 2000n }];
  assert.match(sayimFarkiNotlari({ ...olay({ fark: 2000n }), yalnizRet: false }, baglam({ kararli }))[0]!, /KRT-1 gözünde 2 "Red" parçası var/);
  assert.deepEqual(sayimFarkiNotlari({ ...olay(), yalnizRet: false }, baglam({ kararli })), []);
  const eksik = sayimFarkiNotlari({ ...olay(), yalnizRet: false }, baglam({ ayrilan: 5000n, kalan: 4000n, yolda: 1000n }));
  assert.equal(eksik.length, 3);
  assert.match(eksik[0]!, /1 parça gönderildi, alınmadı\.$/);
  assert.match(eksik[1]!, /emirlere ayrılana yetmez/);
  assert.equal(sayimFarkiNotlari({ ...olay(), yalnizRet: false }, baglam({ ayrilan: 4000n, kalan: 4000n })).length, 1);
  assert.match(sayimFarkiNotlari({ ...olay(), yalnizRet: true }, baglam())[0]!, /onaylanmaz/);
});
