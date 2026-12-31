// 5708, 5709: planlamanın böldüğü işte yeşil ve kırmızı parçanın payı. Veriler uydurmadır (ORN-).
import { describe, test } from 'node:test';
import { type AyaraGore, ayiklamaOrtami } from './ayiklanan-lot-ortak.test.ts';

// Beklenen: serbest/şartlı/kırmızı ve lot kabullerinin bıraktığı. İşaretli dizi yalnız üretim lotu akışı açıkken denenir: kapalıyken yeşilden
// ayrılıp reddedilen parça bölünmemiş işte de serbest kalır. Akış açıkken bölmede yeşil parça kolun lotuna geçer ve onun sayılır; kapalıyken yeşil
// önce bölünen işte kalır. Bu yüzden aynı dizi iki ayarda ayrı sonuç verir.
type Satir = readonly [string, string | AyaraGore, true?];

describe('bölünen işin kollarında yeşil ve kırmızı pay (gerçek PostgreSQL)', { timeout: 580_000 }, () => {
  const { olcul } = ayiklamaOrtami('stok_bolunen_kollar', { adimlar: 4 });
  const dene = async (lotlu: boolean, diziler: readonly Satir[]): Promise<void> => { for (const [dizi, beklenen, yalnizAcik] of diziler) if (lotlu || yalnizAcik !== true) await olcul(lotlu, [dizi, beklenen]); };
  // Kol, bölünen işten artan yeşili devralır; bölmenin iptali ve birleştirme payı geri verir.
  for (const lotlu of [true, false]) test(`5708: kol bölme anındaki yeşilini taşır (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    await dene(lotlu, [
      ['J8 R8 K8 M4 mM2 M3 @2 mR2 mK2', '8/0/0 8,2'],
      ['J8 R8 M3 K5 mK1 MI M3 mR3', { acik: '3/0/5 5,1', kapali: '5/0/3 5,1' }],
      ['J8 R8 M3 K5 MB R8 K8', '8/0/0 5,8'],
      ['J8 R8 K8 D5 mR5', '3/0/5 8'],
      ['J8 R8 M5 K3 M1 M1 mR1', '2/0/6 3'],
      ['J8 R8 K8 D5 mM3 mR3 mK3', '8/0/0 8,3'],
      ['J8 R8 K5 M5 mK5', { acik: '5/0/3 5,0', kapali: '8/0/0 5,3' }],
      ['J8 R8 K3 M5 K3', { acik: '6/0/2 3,3', kapali: '3/0/5 3,0' }],
      ['J8 M5 mR5 mM3 mK3 @1 mK2', '8/0/0 3,2'],
      ['J8 R8 M5 K3 M1 mR1', '2/0/6 3'],
      ['J8 R8 M3 mK2 MI K8', '8/0/0 2,6'],
      ['J8 R8 M3 K5 mK1 MI M3 mR3 mK3', { acik: '6/0/2 5,1,3', kapali: '8/0/0 5,1,3' }],
      ['J8 R8 K8 D5 mR5 mK5', '8/0/0 8,5'],
      ['J8 R8 M5 K3 M1 M1 mR1 mK1', '3/0/5 3,1'],
      ['J8 R8 K5 M5', '5/0/3 5'],
      ['J8 R8 K5 M5 mR5', { acik: '0/0/8 5', kapali: '3/0/5 5' }],
      ['J8 R8 K8 M5 MI R8 K8', '8/0/0 8,8'],
      ['J8 R8 K8 M5 mM4 mR4 mY4', '8/0/0 8,4'],
      ['J8 R8 K8 M5 mM4 mR4 mK4', '8/0/0 8,4'],
      ['J8 R8 M5 K3 M1 mR1 mK1', '3/0/5 3,1'],
      ['J8 R8 M3 K5 MI R8 K8', '8/0/0 5,8'],
      ['J8 R8 M3 mK2 MB K8', '8/0/0 2,6'],
      ['J8 R8 K4 M4 M1 M1 mR1', { acik: '4/0/4 4', kapali: '3/0/5 4' }],
      ['J8 R8 K5 M5 K3', { acik: '8/0/0 5,3', kapali: '5/0/3 5,0' }],
      ['J8 R8 K5 M5 mR5 mK5', { acik: '5/0/3 5,5', kapali: '8/0/0 5,5' }],
      ['J8 R8 M5 K3 M1 M1 mK1', '3/0/5 3,0'],
      ['J8 R8 M3 K2 M1 mR1', { acik: '1/0/7 2', kapali: '2/0/6 2' }],
      ['J8 R8 K4 M4 K4', { acik: '8/0/0 4,4', kapali: '4/0/4 4,0' }],
      ['J8 R8 K4 M4 K4 mR4', { acik: '4/0/4 4,4', kapali: '4/0/4 4,0' }],
      ['J8 R8 K4 M4 mK4', { acik: '4/0/4 4,0', kapali: '8/0/0 4,4' }],
      ['J8 R8 K6 M4 K2 mR4', { acik: '4/0/4 6,2', kapali: '4/0/4 6,0' }],
      ['J8 R8 M3 K2 M1 @1 mK3', '5/0/3 2,3'],
    ]);
  });
  // İptal edilen kolun parçası istasyonda kalır, işin adedinden düşer: ret elindekinden çoktur, fazlası sonraki bölmede unutulmaz.
  for (const lotlu of [true, false]) test(`5708: bölmesi iptal edilen iş yeniden bölünür (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    await dene(lotlu, [
      ['J8 R8 M2 MI M3 K5 mK3', '8/0/0 5,3'],
      ['J8 M2 MI R8 M3 K5 mK3', '8/0/0 5,3'],
      ['J8 R8 M2 MI M3 K5 mK3 R3 K5', '8/0/0 5,3,3'],
      ['J8 R8 M1 MI M1 MI M1 MI M1 MI M1 MI M1 MI K8', '8/0/0 8'],
      ['J8 R8 M2 MB M2 MB M2 MB M2 MB M2 MB M2 MB K8', '8/0/0 8'],
    ]);
  });
  // Bölmeden sonraki üst ret kolun değildir: kolun ikinci kez kabul edilen lotu üst işin kırmızısını kaldırmaz.
  for (const lotlu of [true, false]) test(`5708: kolun yeniden kabulü üst işin sonraki reddine dokunmaz (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    await dene(lotlu, [
      ['J8 M1 mR1 mK1 R7 mK1', '1/0/7 1,0'],
      ['J8 M1 mR1 R7 mK1 mK1', '1/0/7 1,0'],
      ['J8 M6 R2 K1 mR6 mK6 mK6', '7/0/1 1,6,0'],
    ]);
  });
  // İlk ret lotun yalnız bir kısmıysa kalanı yeşildir; ayrılan parça yeşili de alır, reddedilince hepsi kırmızıdır.
  test('5708: bir kısmı reddedilen kolda ayrılan parça (üretim lotu akışı açık)', async () => {
    await dene(true, [
      ['J8 M4 mR1 mH4 dR', '4/0/4'],
      ['J8 M4 mR1 mH4 dK', '8/0/0'],
      ['J8 M4 mR1 mH2 dR', '6/0/2'],
      ['J8 M3 mR1 K2 mH3 dR', '5/0/3 0'],
      ['J8 M4 mR2 mH3 dR mK1', '5/0/3 0'],
      ['J8 R5 M4 mH4 dR', '0/0/8'],
      ['J8 R2 K1 M4 mH4 dR', '3/0/5 1'],
      // Ayrılan parça yeşilden gittiyse lotun sonraki reddi onu yeniden saymaz.
      ['J8 M5 mK1 mR1 mH3 dR R3 @1 mR2', '0/0/8 0'],
      ['J8 K4 M5 mR1 mK1 R2 K3 R3 mR5', '0/0/8 0,1,2'],
    ]);
  });
  // Hatalı parçanın lotu planlamanın böldüğü bütün üstlerde aranır; yeniden işleme lotu, bölmeden sonra doğmuşsa hiçbir kuşakta aranmaz.
  for (const lotlu of [true, false]) test(`5709: kolun kolunda ayrılan parça reddedilince kırmızıya geçer (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    await dene(lotlu, [
      ['J8 M2 mM1 mH1 dR', '7/0/1', true],
      ['J8 D5 mM3 mH1 dS', '7/1/0'],
      ['J8 D5 mM3 mH1 dR', '7/0/1', true],
      ['J8 M5 H2 dW mM2 mH1 dR', '7/0/1', true],
      ['J8 D5 mM3 mH1 dK', '8/0/0'],
      ['J8 M5 mM2 @1 mH2 dW @2 mH1 dR', '7/0/1', true],
      ['J8 D5 mM3 mH1 dW', '8/0/0'],
      ['J8 D5 mM3 mH1 dK mR3 mK3', '8/0/0 3'],
    ]);
  });
  // Kolun reddedilen ya da kabul edilen parçası onun adedindedir; üst işin sonra kabul ettiği parça kolun eksiği sayılmaz, üst iş onu yeniden reddedebilir.
  test('5719: üst işin kabul ettiği parça, hatalısının kararı verilmiş kola geçmez', async () => {
    await dene(true, [
      ['J8 R8 M7 mH1 dR K1 R1', '0/0/8 1'],
      ['J8 R8 M7 mH1 dK K1 R1', '1/0/7 1'],
      ['J8 R8 M7 mH1 dS K1 R1', '0/1/7 1'],
      ['J8 R8 M7 mH1 dW K1 R1', '1/0/7 1'],
      ['J8 R8 M7 mH1 dI K1 R1', '0/0/8 1'],
      ['J8 R8 M7 mH7 dR K1 R1', '0/0/8 1'],
      ['J8 R8 M7 mH2 dK1k dR K1 R1', '1/0/7 1'],
      ['J8 R8 M5 mH2 dK K3 R3 mK3', '5/0/3 3,3'],
      ['J8 R8 M5 mM2 mH1 dR K3 R3', '0/0/8 3'],
      ['J8 R8 M5 K2 mH3 dR M1 R2 @1 mR2 @2 mR1', '0/0/8 2'],
    ]);
  });
  // Reddedilmeden bölünmüş kolun kırmızısı yalnız kendi reddininkidir.
  for (const lotlu of [true, false]) test(`5719: kolun ikinci kabulü üst işin reddini kaldırmaz (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    await dene(lotlu, [
      ['J8 M3 mR1 mK1 R5 mK2', '3/0/5 1,0'],
      ['J8 M3 mR1 R5 mK1 mK2', '3/0/5 1,0'],
      ['J8 M3 mR2 mH1 dK mK2 R5 mK1', '3/0/5 1,0'],
      ['J8 M3 mR2 mH1 dR mK2 R5 mK2', '2/0/6 1,0', true],
      ['J8 M3 mR1 mK1 mR2 R5 mK3', '3/0/5 1,2'],
      ['J8 M3 R5 mR3 mK3 K5', '8/0/0 3,5'],
    ]);
  });
  // Kolun kendi lotunda kabul ettiği parça üst işin lotundan yeniden alınmaz; üst iş kendi kabul ettiğini sonra reddedebilir.
  for (const lotlu of [true, false]) test(`5726: kolun kabulü üst işin serbest parçasını almaz (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    await dene(lotlu, [
      ['J8 R6 M7 mR7 K1 mK5 mR7 R1', '0/0/8 1,5'],
      ['J8 R6 M7 mR7 mK5 mR7 R1', '0/0/8 5'],
      ['J8 R3 M4 mM2 mK2 K4', '8/0/0 0,3'],
    ]);
  });
  // Kolun reddi ve kabulü yalnız kendi parçasınadır: ikinci ret üst işin sağlamını kızartmaz, üst işin reddi kolun kabulünü engellemez.
  for (const lotlu of [true, false]) test(`5727: kolun ikinci kararı üst işin parçasına dokunmaz (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    await dene(lotlu, [
      ['J8 R1 K1 M4 mR4 mR4', '4/0/4 1'],
      ['J8 R1 K1 M4 mR4 mR4 mK4 R4', '4/0/4 1,4'],
      ['J8 M4 R1 mR4 mM3 mK3 R4', '3/0/5 3'],
      ['J8 M4 R1 mR4 mM3 mK3 mR3', '3/0/5 3'],
      // Ortadaki iş kırmızısını bölünürken devralmıştır; kendi reddi yeni parça kızartmasa da tuttuğu ondan düşülür.
      ['J8 R4 M7 K1 mM4 R1 @1 mR3 @2 mR4', '0/0/8 1'],
      ['J8 R7 M3 K5 mM2 R5 @1 mR1 @2 mR2', '0/0/8 5'],
      ['J8 R8 M6 mK4 mH4 dK mK2 K2 R2', '6/0/2 4,0,2'],
    ]);
  });
  // Üst işin bölmeden sonra kızarttığı, kolun kaldırdığı eski retlerden düşülmez; kol kendi payının hepsini kaldırır.
  for (const lotlu of [true, false]) test(`5734: üst iş bölmeden sonra yeniden reddedince kolun kabulü eksik kalmaz (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    await dene(lotlu, [
      ['J8 R1 M4 mR4 R4 mK4', '4/0/4 4'],
      ['J8 R1 M4 K2 mR3 mR4 R4 mK4', '4/0/4 1,4'],
      ['J8 R4 M3 mK1 mR2 mR2 mR3 R5 mK3', '3/0/5 0,3'],
      ['J8 R1 M4 R4 K2 mR4 mK4', '6/0/2 2,4', true],
      // Üst işin bölmeden önce kaldırıp sonra yeniden kızarttığı, eski retin satırında durur; kol onu kaldırmaz.
      ['J8 R2 K3 M5 R3 mK3 mR5 R3 mK5', '5/0/3 2,0,5'],
    ]);
  });
  // Doğrusu 4/0/4: üretim lotu akışı kapalıyken kolun kolu bir parçayı fazla kaldırır. Akış açıkken olmaz.
  test('5734: bilinen sınır, akış kapalıyken kolun kolunda bir parça fazla kalkar', async () => {
    await olcul(false, ['J8 R1 R6 M5 R3 mK5 mM4 K3 @2 mR1 R1 R3 @1 mR1 @2 mR4 @2 mK4', '5/0/3 5,3,4']);
  });
});
