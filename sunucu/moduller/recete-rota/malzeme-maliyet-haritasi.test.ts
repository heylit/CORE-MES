import assert from 'node:assert/strict';
import { test } from 'node:test';
import { malzemeMaliyetHaritasi } from './kurallar.ts';

// 4675: Reçete ve Rota'nın malzeme maliyeti dilimi. Tutarlar uydurmadır.
test('4675: geçerli fiyat TL ve kaynağıyla; sürüm yalnız Finans kaydınındır; kuru olmayan dövizli kayıt kendi para birimiyle kalır', () => {
  const finans = new Map([
    [1, { birimMaliyet: '80.0000', paraBirimi: 'TRY', surum: 4 }],
    [2, { birimMaliyet: '2.0000', paraBirimi: 'EUR', surum: 3 }],
    [3, { birimMaliyet: '5.0000', paraBirimi: 'USD', surum: 7 }],
    [4, { birimMaliyet: '6.0000', paraBirimi: 'USD', surum: 5 }],
  ]);
  const sonuc = malzemeMaliyetHaritasi(finans, new Map([
    [1, { tryBirimFiyati: '80.0000', kaynak: 'finans' as const }],
    [2, { tryBirimFiyati: '101', kaynak: 'finans' as const }],
    [3, { tryBirimFiyati: null, kaynak: null }],
    // Kuru yok, yerine kg fiyatı geçti: yazmada Finans kaydının sürümü gerekir.
    [4, { tryBirimFiyati: '150', kaynak: 'satin-alma' as const }],
    [5, { tryBirimFiyati: '240', kaynak: 'satin-alma' as const }],
    [6, { tryBirimFiyati: null, kaynak: null }],
    // 4897: son alıştan gelen fiyat günüyle.
    [7, { tryBirimFiyati: '40', kaynak: 'son-alis' as const, alisGunu: '2026-10-05' }],
  ]));
  assert.deepEqual(sonuc, {
    1: { birimMaliyet: '80.0000', paraBirimi: 'TRY', surum: 4, kaynak: 'finans' },
    2: { birimMaliyet: '101', paraBirimi: 'TRY', surum: 3, kaynak: 'finans' },
    3: { birimMaliyet: '5.0000', paraBirimi: 'USD', surum: 7 },
    4: { birimMaliyet: '150', paraBirimi: 'TRY', surum: 5, kaynak: 'satin-alma' },
    5: { birimMaliyet: '240', paraBirimi: 'TRY', surum: null, kaynak: 'satin-alma' },
    7: { birimMaliyet: '40', paraBirimi: 'TRY', surum: null, kaynak: 'son-alis', alisGunu: '2026-10-05' },
  });
});
