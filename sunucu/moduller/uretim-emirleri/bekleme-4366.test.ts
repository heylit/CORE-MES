import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adimBeklemesiGun, beklemeKalaniSaat, fasonBeklemesi, motorFasonBeklemesi, muayeneBeklemesi } from './kurallar.ts';

// 4366 a: adımdan sonraki bekleme (kuruma, soğuma) ardıl adımın beklemesine eklenir; bitmiş adımda bitişinden bu yana geçen düşülür.
// Motor rota adımının beklemesini kendisi kurar: motora giden payda yalnız ek adımınki kalır (iki kez beklenmez). Saat sabit (simdi parametre).
describe('uretim-emirleri adımdan sonraki bekleme (4366 a; saf)', () => {
  const simdi = Date.parse('2026-12-09T12:00:00Z');
  const once = (saat: number) => new Date(simdi - saat * 3_600_000).toISOString();
  const ic = (sira: number, ek: { beklemeDk?: string | null; durum?: string; bitis?: string | null; tur?: string } = {}) =>
    ({ id: sira, sira, fasonFirmaId: null, terminGun: null, durum: 'bekliyor', tur: 'rota', ...ek });
  const saat = (gun: number) => Math.round(gun * 24 * 1e6) / 1e6;
  const fason = (sira: number, ek: { beklemeDk?: string | null } = {}) => ({ id: sira, sira, fasonFirmaId: 7, terminGun: 3, durum: 'bekliyor', tur: 'rota', ...ek });

  test('ardıl öncülün beklemesini bekler; beklemesiz rotada 0; ilk adım beklemez', () => {
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '360.0000' }), ic(2)], 2, undefined, simdi), 0.25);
    assert.equal(fasonBeklemesi([ic(1), ic(2)], 2, undefined, simdi), 0);
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '360' }), ic(2)], 1, undefined, simdi), 0);
  });

  test('fasondan önceki ve sonraki bekleme fason termine eklenir', () => {
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '720' }), fason(2, { beklemeDk: '1440' }), ic(3)], 3, undefined, simdi), 0.5 + 3 + 1);
  });

  test('bitmiş adımda geçen düşülür; süresi geçmişse 0; bitişi bilinmiyorsa beklemez; şimdi verilmezse tam', () => {
    assert.equal(saat(fasonBeklemesi([ic(1, { beklemeDk: '360', durum: 'tamam', bitis: once(2) }), ic(2)], 2, undefined, simdi)), 4);
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '360', durum: 'tamam', bitis: once(8) }), ic(2)], 2, undefined, simdi), 0);
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '360', durum: 'tamam', bitis: null }), ic(2)], 2, undefined, simdi), 0);
    assert.equal(fasonBeklemesi([ic(1, { beklemeDk: '360', durum: 'tamam', bitis: once(2) }), ic(2)], 2), 0.25);
  });

  test('motora giden pay: rota adımının beklemesi yok (motor kurar), ek adımınki var; muayene payında hiç yok', () => {
    assert.equal(motorFasonBeklemesi([ic(1, { beklemeDk: '360' }), ic(2)], 2, undefined, simdi), 0);
    assert.equal(motorFasonBeklemesi([ic(1, { beklemeDk: '720' }), fason(2), ic(3)], 3, undefined, simdi), 3, 'fason termini kalır');
    assert.equal(motorFasonBeklemesi([ic(1, { beklemeDk: '360', tur: 'ek' }), ic(2)], 2, undefined, simdi), 0.25);
    assert.equal(muayeneBeklemesi([ic(1, { beklemeDk: '360' }), ic(2)], 2, simdi), 0);
  });

  test('adimBeklemesiGun ve beklemeKalaniSaat: kalan saat yalnız bitmiş adımda; bitmemiş adımda tamamı gün olarak', () => {
    assert.equal(adimBeklemesiGun({ beklemeDk: '90', durum: 'calisiyor' }, simdi), 90 / 1440);
    assert.equal(adimBeklemesiGun({ beklemeDk: null, durum: 'bekliyor' }, simdi), 0);
    assert.equal(saat(beklemeKalaniSaat({ beklemeDk: '360', durum: 'tamam', bitis: once(2) }, simdi)! / 24), 4);
    assert.equal(beklemeKalaniSaat({ beklemeDk: '360', durum: 'tamam', bitis: once(6) }, simdi), null);
    assert.equal(beklemeKalaniSaat({ beklemeDk: '360', durum: 'calisiyor', bitis: null }, simdi), null);
    assert.equal(beklemeKalaniSaat({ beklemeDk: null, durum: 'tamam', bitis: once(1) }, simdi), null);
  });
});
