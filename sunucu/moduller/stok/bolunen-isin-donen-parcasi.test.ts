// 5704: bölünmüş işte hatalı ayrılıp kabul edilen parça işin adedine döner; sonraki ret onu da kırmızı yapar, sonraki kabul onu da bırakır.
// Veriler uydurmadır (ORN-).
import { describe, test } from 'node:test';
import { type AyaraGore, ayiklamaOrtami } from './ayiklanan-lot-ortak.test.ts';

// Beklenen: serbest/şartlı/kırmızı ve lot kabullerinin bıraktığı. İşaretli dizi yalnız üretim lotu akışı açıkken denenir: kapalıyken yeşilden
// ayrılıp reddedilen parça bölünmemiş işte de serbest kalır. Akış açıkken pay kendi lotundadır: kabulü sonraki operasyona geçmiş parça, bölünmemiş işteki
// gibi yeşil kalır ve kabulün adedine girmez.
type Satir = readonly [string, string | AyaraGore, true?];

describe('bölünmüş işte karardan dönen parçanın reddi ve kabulü (gerçek PostgreSQL)', { timeout: 580_000 }, () => {
  const { olcul } = ayiklamaOrtami('stok_bolunen_donen', { adimlar: 4 });
  const dene = async (lotlu: boolean, diziler: readonly Satir[]): Promise<void> => { for (const [dizi, beklenen, yalnizAcik] of diziler) if (lotlu || yalnizAcik !== true) await olcul(lotlu, [dizi, beklenen]); };
  // Karar bölmeden önce ya da sonra, tek tek ya da kısmi verilsin; parça işin öteki parçalarıyla aynı reddi ve kabulü görür.
  for (const lotlu of [true, false]) test(`5704: karardan dönen parça işin reddine ve kabulüne girer (üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    await dene(lotlu, [
      ['J8 M5 H1 dK R3 K3', { acik: '8/0/0 2', kapali: '8/0/0 3' }],
      ['J8 R8 M5 H1 dK mK5 K2 R3 K3 R3 K3', '8/0/0 5,2,2,2', true],
      ['J8 R8 M5 K3 H1 R2 dK K3', '3/0/5 3,2'],
      ['J8 R8 M5 mK5 mH1 dS mR5 mK5', '4/1/3 5,4'],
      ['J8 H1 M5 dK R3 K3', { acik: '8/0/0 2', kapali: '8/0/0 3' }],
      ['J8 M5 H1 dK H1 dK R3 K3', { acik: '8/0/0 1', kapali: '8/0/0 3' }],
      ['J8 M5 H1 dK R3 H1 dR K2', { acik: '7/0/1 1', kapali: '7/0/1 2' }],
      ['J8 M5 H1 R2 dK K2', '8/0/0 2'],
      ['J8 M5 H1 dK R3 K3 MB R8 K8', { acik: '8/0/0 2,7', kapali: '8/0/0 3,7' }],
      ['J8 M5 H1 dK R3 Y3', { acik: '8/0/0 2', kapali: '8/0/0 3' }],
      ['J8 R8 M2 mH2 dK K4 H3 dK', '8/0/0 4'],
      ['J8 R8 M3 mH3 dR K4 H1 dK K1', '5/0/3 4,0'],
      ['J8 H2 dK1k R7 K7 dR', '7/0/1 6', true],
      ['J8 R8 M5 H1 dK mK5 R3 K3', '8/0/0 5,2', true],
      ['J8 R8 M5 H1 dK K3', '3/0/5 2'],
      ['J8 R8 M5 K3 H2 dK1k R3 dK K3', '3/0/5 3,1'],
      ['J8 H1 dK M5 R3 K3', { acik: '8/0/0 2', kapali: '8/0/0 3' }],
      ['J8 M5 H2 dK R3 K1 K2', { acik: '8/0/0 1,0', kapali: '8/0/0 1,2' }],
      ['J8 M5 H1 dK R3 H1 dK K2', { acik: '8/0/0 1', kapali: '8/0/0 2' }],
      ['J8 M5 H1 dK R3 K2', { acik: '8/0/0 2', kapali: '7/0/1 2' }],
      ['J8 M5 H1 dW R2 K2', '8/0/0 2'],
      ['J8 R8 M2 mH2 dK K4 H3 dK K2', '8/0/0 4,0'],
      ['J8 H1 dR', '7/0/1', true],
      ['J8 M5 H1 R3 K3 dK', { acik: '8/0/0 2', kapali: '8/0/0 3' }],
      ['J8 R8 M5 mH1 dK K3 mR5 mK5', '8/0/0 3,5'],
      ['J8 R8 M5 K3 H1 dK R3 K3', '3/0/5 3,2'],
      ['J8 R8 M5 K3 H1 R2 dI K3', '3/0/5 3,2'],
      ['J8 R8 M5 H1 dW K2 R2 K2', '3/0/5 2,2'],
      ['J8 M5 H1 dS R3 K3', { acik: '7/1/0 2', kapali: '7/1/0 3' }],
      ['J8 M5 H2 dK1k R2 K2 dR', '7/0/1 1', true],
      ['J8 M5 H1 dK R3 M1 mK1 K2', { acik: '8/0/0 0,2', kapali: '8/0/0 1,2' }],
      ['J8 M4 mH2 dK mR4 mK2', '6/0/2 2'],
      ['J8 M5 H1 dI R3 K3', '8/0/0 3'],
      ['J8 M5 H1 R3 dK K3', { acik: '8/0/0 2', kapali: '8/0/0 3' }],
      ['J8 R8 M3 mH3 dR K4 H1 dK', '5/0/3 4'],
      ['J8 M3 mH1 dR', '7/0/1', true],
      ['J8 M5 H1 R3 K3 dR', '7/0/1 2', true],
    ]);
  });
});
