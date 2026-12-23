import { strict as assert } from 'node:assert';
import { describe, test } from 'node:test';
import { fazlaMetni, fazlaMiktari } from './fazla-miktari.ts';

const o = (ek: Partial<Parameters<typeof fazlaMetni>[0]> = {}) => ({ fazla: '1', bildirilen: 2, birim: 'adet', durum: 'acik' as const, ...ek });
describe('fazlanın tek sayısı (4827)', () => {
  test('adet siparişinde bildirilen aynı sayıya eklenir, başka birimde ayrı yazılır; yalnız bildirim de fazladır', () => {
    assert.deepEqual(fazlaMiktari(o()), { miktar: '3', birim: 'adet', ayrica: 0 });
    assert.deepEqual(fazlaMiktari(o({ birim: ' Adet' }))?.miktar, '3');
    assert.deepEqual(fazlaMiktari(o({ fazla: '0.1', birim: 'kg' })), { miktar: '0.1', birim: 'kg', ayrica: 2 });
    assert.deepEqual(fazlaMiktari(o({ fazla: null, birim: 'kg' })), { miktar: '2', birim: 'adet', ayrica: 0 });
    assert.equal(fazlaMiktari(o({ fazla: null, bildirilen: 0 })), null);
  });
  test('metin: kabul edilen ve karşılaştırılamayan ayrı söylenir', () => {
    assert.deepEqual([
      fazlaMetni(o({ bildirilen: 0, fazla: '1250.5', birim: 'kg' })), fazlaMetni(o({ birim: 'kg' })), fazlaMetni(o({ durum: 'kabul' })),
      fazlaMetni(o({ fazla: null, bildirilen: 0, durum: 'karsilastirilamadi' })),
    ], ['Fazla +1.250,5 kg', 'Fazla +1 kg, +2 adet bildirildi', 'Fazla +3 adet, kabul edildi', 'Fazla karşılaştırılamadı']);
  });
});
