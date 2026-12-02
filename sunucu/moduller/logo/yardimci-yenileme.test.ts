import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { yenilemeBakimi } from './kurallar.ts';
import { YENILEME_KAYDI, yenilemeKaydiOku } from './yardimci-yenileme.ts';

// 4148: ekran yardımcı yenilemesinin son sonucunu güncelleme klasöründeki kayıttan okur; yoksa ya da bozuksa null, sunucu bozulmaz.
test('yenileme kaydı okunur; kayıt yoksa, bozuksa ya da klasör tanımsızsa null', async () => {
  const d = mkdtempSync(join(tmpdir(), 'tmiv2-4148-kayit-'));
  try {
    const env = { TMIV2_GUNCELLEME_DIZINI: d };
    assert.equal(await yenilemeKaydiOku(env), null);
    assert.equal(await yenilemeKaydiOku({}), null);
    writeFileSync(join(d, YENILEME_KAYDI), '{bozuk');
    assert.equal(await yenilemeKaydiOku(env), null);
    const k = { zaman: '2026-12-02T08:00:00.000Z', sonuc: 'eskisine-donuldu', ileti: 'ORN neden', surum: 'abc1234', ozet: 'a'.repeat(64) };
    writeFileSync(join(d, YENILEME_KAYDI), JSON.stringify(k));
    assert.deepEqual(await yenilemeKaydiOku(env), { zaman: k.zaman, sonuc: k.sonuc, ileti: k.ileti, surum: k.surum });
    assert.deepEqual(yenilemeBakimi({ zaman: k.zaman, sonuc: 'eskisine-donuldu', ileti: k.ileti }), {
      baslik: 'Yardımcı yenileme', zaman: k.zaman, ton: 'uyari', durum: 'Eskisine dönüldü', ileti: k.ileti,
    });
    const tonlar = (['yenilendi', 'atlandi', 'eskisine-donuldu', 'hata'] as const).map((sonuc) => {
      const b = yenilemeBakimi({ zaman: k.zaman, sonuc, ileti: 'ORN' });
      return [b?.ton, b?.durum];
    });
    assert.deepEqual(tonlar, [['tamam', 'Yenilendi'], ['bilgi', 'Atlandı'], ['uyari', 'Eskisine dönüldü'], ['hata', 'Yenilenemedi']]);
    assert.equal(yenilemeBakimi(null), null);
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});
