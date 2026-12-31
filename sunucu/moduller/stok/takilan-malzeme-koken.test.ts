import { describe, test } from 'node:test';
import { takilanOrtami, YERLER } from './takilan-malzeme-ortak.test.ts';

// Takılan malzeme kararda kendi geldiği lota ya da partiye döner; ana parçanın lotuna yazılmaz.
describe('stok: takılan malzemenin kökeni (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = takilanOrtami('stok_takilan_koken');
  const { kur, sayilan } = t;
  for (const son of ['kabul', 'red'] as const) for (const y of YERLER) {
    for (const yer of ['rework adımında', 'tekrar operasyonunda'] as const) test(`${y.rota.ad} iş, ${yer} yine hatalı: ${son}`, async () => {
      const x = await kur(y), h = await t.ayir(x);
      await t.bitir(x.id);
      await t.kararVer(h, 'rework');
      if (yer === 'tekrar operasyonunda') await t.say(h.kol, undefined, 2);
      const h2 = await t.hataliylaKolsuz(h.kol, 2);
      await t.halMi(x, { ...sayilan(y, 7), 'A karar_bekliyor': 2, 'B karar_bekliyor': 2 });
      await t.kararVer(h2, son);
      if (son === 'red') await t.halMi(x, { ...sayilan(y, 7), 'A red': 2, 'B red': 2 });
      if (son === 'kabul') { if (h2.kol !== h.kol) await t.kalaniSay(h2.kol, 2); await t.kalaniSay(h.kol, 2); }
      await t.kalaniSay(x.id, son === 'kabul' ? 9 : 7);
      await t.halMi(x, son === 'kabul' ? { 'ürün serbest': 9 } : { 'ürün serbest': 7, ...(son === 'red' ? { 'A red': 2, 'B red': 2 } : {}) });
    });
  }
});
