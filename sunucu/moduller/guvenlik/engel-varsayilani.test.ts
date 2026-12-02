import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GUVENLIK_AYARLARI } from '#paylasilan/ayarlar/guvenlik.ts';

test('otomatik engel kurallarının hepsi varsayılan yalnız kaydet; Engelle yalnız elle seçilir (02.12 kullanıcı kararı)', () => {
  const engelAyarlari = Object.entries(GUVENLIK_AYARLARI).filter(([anahtar]) => anahtar.startsWith('guvenlik.engel-'));
  assert.ok(engelAyarlari.length >= 4);
  assert.deepEqual(engelAyarlari.filter(([, t]) => t.varsayilan !== 'kaydet').map(([anahtar]) => anahtar), []);
});
