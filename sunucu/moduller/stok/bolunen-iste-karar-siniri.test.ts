// 5719, 5726, 5727, 5734: bölünen işte bir işin ret ve kabulü öteki işin parçasına yazılmaz. Veriler uydurmadır (ORN-).
import { describe, test } from 'node:test';
import { type AyaraGore, ayiklamaOrtami } from './ayiklanan-lot-ortak.test.ts';

// Beklenen: serbest/şartlı/kırmızı ve lot kabullerinin bıraktığı. İşaretli dizi yalnız üretim lotu akışı açıkken denenir: kapalıyken yeşilden
// ayrılıp reddedilen parça bölünmemiş işte de serbest kalır. Akış açıkken bölmede yeşil parça kolun lotuna geçer ve onun sayılır; kapalıyken yeşil
// önce bölünen işte kalır. Bu yüzden aynı dizi iki ayarda ayrı sonuç verir.
type Satir = readonly [string, string | AyaraGore, true?];

describe('bölünen işte kararın sınırı (gerçek PostgreSQL)', { timeout: 580_000 }, () => {
  const { olcul } = ayiklamaOrtami('stok_bolunen_karar', { adimlar: 4 });
  const dene = async (lotlu: boolean, diziler: readonly Satir[]): Promise<void> => { for (const [dizi, beklenen, yalnizAcik] of diziler) if (lotlu || yalnizAcik !== true) await olcul(lotlu, [dizi, beklenen]); };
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
