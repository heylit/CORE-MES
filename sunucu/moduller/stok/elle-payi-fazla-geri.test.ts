import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PAY, fazlaSayimOrtami, type Ad } from './elle-payi-fazla-ortak.test.ts';

// 5106: fazla sayım geri alınınca fazlanın eksisi kapanır, haklı üyeler payını tam sayar. Sayım türleri elle-payi-fazla-geri-tur.test.ts dosyasındadır.
for (const kanal of ['ret', 'terminal'] as const) describe(`5106 bölünmüş işte geri alınan fazla sayım, ${kanal} kanalı (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const { uyarilar, sayimYaz, aileKur, payiSay, fazlaSay, eksi } = fazlaSayimOrtami(kanal, 'stok_elle_payi_geri');

  test('L6: fazla sayım geri alınınca haklı üyeler tam sayar, eksi kalmaz', async () => {
    for (const [op, elle] of [[20, '45'], [20, '10'], [20, null], [10, '45']] as const) for (const fazla of ['kol', 'ust'] as const) {
      const a = await aileKur(elle, op);
      await payiSay(a, fazla);
      await fazlaSay(a[fazla]);
      if (kanal === 'terminal') { await sayimYaz(a[fazla], -1); uyarilar.splice(0); }
      for (const ad of (Object.keys(PAY) as Ad[]).filter((x) => x !== fazla)) await payiSay(a, ad);
      assert.equal(await eksi(a), 0, `OP ${op}, elle ${elle ?? 'yok'}, ${fazla}`);
    }
  });
});
