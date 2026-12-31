import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { BIRLESME, takilanOrtami, YERLER } from './takilan-malzeme-ortak.test.ts';

interface Teslim { id: number; surum: number; miktar: string }
describe('stok: takılan malzeme parçayla birlikte gider, kaliteye teslim (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = takilanOrtami('stok_takilan_kaliteye');
  const { kur, o } = t;
  const tamam = async <T>(c: Promise<{ durum: number; govde: T }>): Promise<T> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  const al = (l: Teslim): Promise<unknown> => tamam(t.istek('yonetici', 'POST', `/stok/teslimler/${l.id}/teslim-al`, { surum: l.surum, alinan: l.miktar }));
  const kaliteKur = async (): Promise<void> => {
    await o().sahip.sorgu("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) SELECT 'EPI-KLT', 'Deneme kalite', min(id), 'kalite' FROM is_merkezi HAVING NOT EXISTS (SELECT 1 FROM istasyon WHERE kod = 'EPI-KLT')");
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), 'EP-KRN', 'karantina' FROM stok_depo HAVING NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = 'EP-KRN')");
  };
  for (const y of YERLER) for (const yer of ['yolda', 'karantinada'] as const) for (const k of ['kabul', 'sartli_kabul', 'red', 'hurda'] as const) test(`${y.rota.ad} iş, kaliteye ${yer}: ${k}`, async () => {
    const x = await kur(y);
    await kaliteKur();
    const h = await t.ayir(x);
    const { teslimler } = await tamam(t.istek<{ teslimler: Teslim[] }>('operator', 'POST', `/stok/hatali-parcalar/${h.kayit}/kaliteye-teslim`, {}));
    assert.equal(teslimler.length, 2, 'parça ve takılan birlikte gider');
    await t.bitir(x.id);
    if (yer === 'karantinada') await al(teslimler[0]!);
    const { uyari } = await t.kararVer(h, k) as { uyari?: string | null };
    assert.doesNotMatch(uyari ?? '', /ayırt edilemedi/);
    const yolda = await o().sahip.sorgu<Teslim>("SELECT id::int AS id, surum, miktar::float8::text AS miktar FROM stok_teslim WHERE durum = 'yolda' AND kaynak_kimligi LIKE 'karar:' || $1::int || ':%'", [h.kayit]);
    // Son operasyonda sonraki istasyon yoktur.
    assert.equal(yolda.length, yer === 'karantinada' && y.rota !== BIRLESME && (k === 'kabul' || k === 'sartli_kabul') ? 1 : 0, uyari ?? '');
    for (const l of yolda) await al(l);
    const saglam = k === 'red' || k === 'hurda' ? 7 : 9;
    await t.kalaniSay(x.id, saglam);
    await t.halMi(x, k === 'sartli_kabul' ? { 'ürün serbest': 7, 'ürün sartli': 2 } : { 'ürün serbest': saglam, ...(k === 'red' ? { 'A red': 2, 'B red': 2 } : {}) });
  });
});
