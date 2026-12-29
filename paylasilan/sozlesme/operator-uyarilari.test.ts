import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AYAR_TANIMLARI, ayarAnahtariMi } from '../ayarlar.ts';
import { OPERATOR_UYARILARI, OPERATOR_UYARISI_KURULUMU, operatorUyariAyari } from './operator-uyarilari.ts';
import { TERMINAL_KURALI_AYARLARI } from './uretim-emirleri.ts';

// 4672: her uyarı açık/kapalı ayarıdır, Üretim kuralları kartında görünür ve kurulumu karardaki gibidir (bilgi kapalı, veri değiştiren açık).
test('4672: operatör uyarısı ayarı tanımlı, boolean, kurulumu sabitle aynı ve kural kartında', () => {
  for (const u of OPERATOR_UYARILARI) {
    const a = operatorUyariAyari(u);
    assert.ok(ayarAnahtariMi(a), a);
    const t = AYAR_TANIMLARI[a];
    assert.equal(t.tur, 'boolean', a);
    assert.equal(t.varsayilan, OPERATOR_UYARISI_KURULUMU[u], a);
    assert.ok((TERMINAL_KURALI_AYARLARI as readonly string[]).includes(a), a);
  }
  const tanimli = Object.keys(AYAR_TANIMLARI).filter((a) => a.startsWith('uretim-emirleri.uyari-'));
  assert.deepEqual(tanimli.sort(), OPERATOR_UYARILARI.map(operatorUyariAyari).sort(), 'listede olmayan uyarı ayarı yok');
  assert.deepEqual(OPERATOR_UYARILARI.filter((u) => OPERATOR_UYARISI_KURULUMU[u]), ['baslatma-malzeme-eksik', 'sira-disi-baslatma', 'eksi-bakiye', 'sayim-bekliyor', 'uygunsuz-malzeme']);
});
