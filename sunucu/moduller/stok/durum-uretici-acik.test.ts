import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bulguMetni, durumUreticiOrtami, elleSenaryo, type Senaryo } from './durum-uretici-ortak.test.ts';

// Bilinen açık hatalar: her satır hatanın bugün hâlâ çıktığını ister. Hatayı düzelten iş bu testi düşürür; satır o zaman
// durum-uretici.test.ts'teki NOBET listesine taşınır (beklenen yumuşak liste boş) ve hata bir daha geri gelemez.
const ACIK: { kart: number; beklenen: string; senaryo: Senaryo }[] = [
  { kart: 5161, beklenen: 'K6 bitir rota: ayrılan fazla', senaryo: elleSenaryo({}, ['hatali 0 0', 'hepsiHatali 0 0', 'karar 1 0', 'hepsiHatali 0 0', 'karar 1 0', 'say 0 0', 'bitir 0 0', 'karar 0 2']) },
  { kart: 5162, beklenen: 'K3 say rota: Hammadde (EP-DNM-N) bu istasyonda başka emre ayrılı (N); N eksik. Ayırmayı yetkili kaldırır ya da bu emre hammadde teslim edilmeli.', senaryo: elleSenaryo({}, ['dagit 0 0', 'fazla 1 0', 'fazlaGeri 0 0']) },
  { kart: 5163, beklenen: 'K7 fazlaGeri: stok eski hâle dönmedi', senaryo: elleSenaryo({ rota: 'dalli', elle: 'kismi' }, ['fazlaHurda 0 0', 'fazlaGeri 0 0']) },
  { kart: 5164, beklenen: 'K3 say rework: Kol, üst emirde bölündüğü adımdan önceki adım bitmeden başlamaz.', senaryo: elleSenaryo({ rota: 'dalli' }, ['hepsiHatali 0 0', 'hatali 0 0', 'karar 0 0', 'say 0 0', 'karar 0 2']) },
  { kart: 5164, beklenen: 'K2 say rota: Bu adımda sayılan N, hedef N; N fazla (OP N).', senaryo: elleSenaryo({ rota: 'dalli' }, ['kol 1 0', 'say 0 0']) },
  { kart: 5165, beklenen: 'K5 son: fazla ara', senaryo: elleSenaryo({ adet: 3, elle: 'kismi' }, ['say 206 373', 'hurda 863 769', 'azalt 596 475', 'hurda 863 0'], 2208) },
  { kart: 5166, beklenen: 'K4 bitir tekrar: parçası kalmayan tekrar adımı kendiliğinden kapanmıyor', senaryo: elleSenaryo({}, ['hatali 0 0', 'karar 0 2', 'hurda 1 0']) },
  { kart: 5167, beklenen: 'K2 say rota: Malzeme eksik: EP-DNM-N (istek MI-N). İş başladı; malzeme istasyona gelmeden sayılırsa istasyonda eksiye düşer. ', senaryo: elleSenaryo({ aralik: 100, adet: 4, bir: '1.6666' }, ['dagit 498 333'], 405_809) },
  { kart: 5168, beklenen: 'K2 bitir rota: Emir eksi bakiyeyle bitti: OP N için OP N sayımında yok: N adet.', senaryo: elleSenaryo({ rota: 'derin', aralik: 100, adet: 4, fason: true }, ['hepsiHatali 164 454', 'hatali 419 569', 'say 646 287'], 890_016) },
];
describe('5154 stok durum üreteci: bilinen açık hatalar (gerçek PostgreSQL)', () => {
  const u = durumUreticiOrtami('stok_durum_uretici_acik');
  for (const [i, { kart, beklenen, senaryo }] of ACIK.entries()) test(`${kart} hâlâ açık (satır ${i + 1})`, async () => {
    const r = await u.kos(senaryo);
    const cikan = [...r.yumusak, ...(r.bulgu ? [r.bulgu] : [])].map(bulguMetni);
    assert.ok(cikan.includes(beklenen), `${kart} artık çıkmıyor: satırı durum-uretici.test.ts NOBET listesine taşıyın.\nbeklenen ${beklenen}\nçıkan ${JSON.stringify(cikan)}\n${r.iz.join('\n')}`);
  });
});
