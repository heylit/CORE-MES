import { describe, test } from 'node:test';
import { yenidenAyrilanOrtami } from './hatali-parca-yeniden-ortak.test.ts';

// Rework gören kol hatali-parca-yeniden-rework.test.ts'tedir: tek dosyada sekiz dakikayı aşıyordu.
const ELLE = [null, '10', '45'] as const;

describe('5091 kolunda yeniden hatalı ayrılan parça (gerçek PostgreSQL)', () => {
  const { t, hazirla, kararVer, bitirVeBak, kolundaYenidenAyrilir } = yenidenAyrilanOrtami('stok_hatali_yeniden');
  const { basla, bitir, hataliylaBitir, say, sayimYaz } = t;

  kolundaYenidenAyrilir('kabul');

  test('5091 kabul edilen parçanın kolu üstten geride kaldı, malzemenin bir kısmı elle: kol durmadan ilerler', async () => {
    for (const elle of ELLE) for (const ustSayildi of [true, false]) {
      const k = await hazirla(elle, 0);
      const h = (await hataliylaBitir(k.id, 1, 8))[0]!;
      if (ustSayildi) await say(k.id, 1); else { await basla(k.id); await sayimYaz(k.id, 0).catch(() => undefined); await bitir(k.id); }
      await kararVer(h.kayit, 'kabul');
      await bitirVeBak(k);
    }
  });
});
