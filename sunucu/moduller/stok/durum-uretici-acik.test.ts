import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bulguMetni, durumUreticiOrtami, elleSenaryo, type Senaryo } from './durum-uretici-ortak.test.ts';

// Bilinen açık hatalar: her satır hatanın bugün hâlâ çıktığını ister. Hatayı düzelten iş bu testi düşürür; satır o zaman
// durum-uretici.test.ts'teki NOBET listesine taşınır (beklenen yumuşak liste boş) ve hata bir daha geri gelemez.
const ACIK: { kart: number; beklenen: string; senaryo: Senaryo }[] = [
  { kart: 5162, beklenen: 'K3 say rota: Hammadde (EP-DNM-N) bu istasyonda başka emre ayrılı (N); N eksik. Ayırmayı yetkili kaldırır ya da bu emre hammadde teslim edilmeli.', senaryo: elleSenaryo({}, ['dagit 0 0', 'fazla 1 0', 'fazlaGeri 0 0']) },
  { kart: 5163, beklenen: 'K7 fazlaGeri: stok eski hâle dönmedi', senaryo: elleSenaryo({ rota: 'dalli', elle: 'kismi' }, ['fazlaHurda 0 0', 'fazlaGeri 0 0']) },
  { kart: 5165, beklenen: 'K5 son: fazla ara', senaryo: elleSenaryo({ adet: 3, elle: 'kismi' }, ['say 206 373', 'hurda 863 769', 'azalt 596 475', 'hurda 863 0'], 2208) },
];
describe('5154 stok durum üreteci: bilinen açık hatalar (gerçek PostgreSQL)', () => {
  const u = durumUreticiOrtami('stok_durum_uretici_acik');
  for (const [i, { kart, beklenen, senaryo }] of ACIK.entries()) test(`${kart} hâlâ açık (satır ${i + 1})`, async () => {
    const r = await u.kos(senaryo);
    const cikan = [...r.yumusak, ...(r.bulgu ? [r.bulgu] : [])].map(bulguMetni);
    assert.ok(cikan.includes(beklenen), `${kart} artık çıkmıyor: satırı durum-uretici.test.ts NOBET listesine taşıyın.\nbeklenen ${beklenen}\nçıkan ${JSON.stringify(cikan)}\n${r.iz.join('\n')}`);
  });
});
