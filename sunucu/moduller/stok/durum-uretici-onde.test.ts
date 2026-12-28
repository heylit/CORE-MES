import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bulguMetni, durumUreticiOrtami, elleSenaryo, senaryoUret, type Senaryo } from './durum-uretici-ortak.test.ts';

// 5470: malzemesi ikinci (onde) ya da üçüncü (cift) operasyonda yazılı işler, rastgele sıralarla. Kapalı işlemler durum-uretici.test.ts'tekilerdir.
const kapali = ['kesir', 'dalKolu', 'darFazla'];
const NOBET: Senaryo[] = [
  ...[3004, 3024].map((t) => senaryoUret(t, { kapali, rota: 'onde' })), ...[101, 123].map((t) => senaryoUret(t, { kapali, rota: 'cift' })),
  // Elle verilenin hepsi işteyken malzemesiz operasyonda hatalı ayrılan parça hurda olur; iki ayrı hatalıdan sonra işin kalanı ileri gider.
  elleSenaryo({ rota: 'onde', adet: 4, elle: 'hepsi', bosta: 40 }, ['hatali 0 0', 'karar 0 4']),
  elleSenaryo({ rota: 'cift', adet: 4, elle: 'hepsi', bosta: 40 }, ['hatali 0 1', 'hatali 0 0', 'hepsiHatali 0 0', 'karar 1 4', 'karar 1 1', 'say 0 0', 'karar 0 1']),
];
describe('5470 stok durum üreteci: malzemesi başta olmayan iş (gerçek PostgreSQL)', () => {
  const u = durumUreticiOrtami('stok_durum_uretici_onde');
  for (const [i, s] of NOBET.entries()) test(`sıra ${i + 1}, ${s.kurulum.rota}, tohum ${s.tohum}`, async () => {
    const r = await u.kos(s), ek = `${JSON.stringify(s.kurulum)}\n${r.iz.join('\n')}`;
    assert.deepEqual([...r.yumusak, ...(r.bulgu ? [r.bulgu] : [])].map(bulguMetni), [], ek);
  });
});
