// 5494: kalite, ürünü işin kararından önce ya da sonra elle çevirirse reddedilen parça serbest kalmaz, sağlam parça fazladan kırmızı olmaz. Adetler
// [serbest, bekleyen, red]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

const DUZENLER = ['düzgün', 'ters', 'elle'] as const;

describe('5494 ürünü kalitenin elle çevirdiği iş (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = urunHesabiOrtami('stok_urunhesabi_kalite'), { ac, denge, elleVer, sonuc, urunuCevir, urunYeri, yurut } = t;
  let no = 0;
  // On ürün sayılmış, dördü kararını bekler; işin sırası düzgün, bozuk ya da ham maddesi elle verilmiş.
  const onSayili = async (duzen: (typeof DUZENLER)[number]): Promise<Emir> => {
    const e = await ac();
    if (duzen === 'elle') await elleVer(e, 35);
    await yurut(e, duzen === 'ters' ? '20+1 10+6 10?4 20+9 30+10' : '10+6 10?4 20+10 30+10');
    return e;
  };

  test('K11: kalite bekleyen ürünü karardan önce elle sonuca bağlarsa, iş sırası düzgün eşiyle aynı sonuca varır', async () => {
    for (const [hedef, olaylar, urun] of [
      ['red', '10ret', [6, 0, 4]], ['red', '10+5 20+5 30+5 10ret', [11, 0, 4]], ['red', '10onay 10+5 10?2 20+7 30+7 10ret', [13, 0, 4]], ['red', '10ret 10+5 10?2 20+7 30+7 10ret', [11, 0, 6]], ['red', '10onay 20+3 30+3 10?2 10+1 10ret', [9, 0, 4]],
      ['serbest', '10+5 20+5 30+5', [13, 2, 0]], ['serbest', '10ret', [6, 0, 4]], ['serbest', '10onay 10+5 10?2 20+7 30+7', [15, 2, 0]],
    ] as const) for (const duzen of DUZENLER) {
      const e = await onSayili(duzen);
      await urunuCevir(e, hedef, 'karar_bekliyor', 2);
      assert.deepEqual(await sonuc(e, olaylar), urun, `${duzen} ${hedef} ${olaylar}`);
    }
    await denge();
  });
  test('K11: elle çevrilip geri dönen, reddin yerine geçmez', async () => {
    // Uygunsuzluktaki parçaya ret gelince program da önce onu geri çevirir.
    for (const duzen of DUZENLER) for (const yol of ['uygunsuzluk', 'uygunsuzluk silindi', 'geri çevrildi', 'serbestten kırmızıya'] as const) {
      const e = await onSayili(duzen), kimlik = `r-uh-${String(no += 1)}`;
      if (yol === 'geri çevrildi') { await urunuCevir(e, 'red', 'karar_bekliyor', 2); await urunuCevir(e, 'karar_bekliyor', 'red', 2); }
      else if (yol === 'serbestten kırmızıya') { await urunuCevir(e, 'serbest', 'karar_bekliyor', 2); await urunuCevir(e, 'red', 'serbest', 2); }
      else {
        await t.uygunsuzlukAc(kimlik, (await urunYeri(e)).partiId, 2);
        if (yol === 'uygunsuzluk silindi') await t.sil(kimlik);
      }
      assert.deepEqual(await sonuc(e, '10ret 10?2 10ret 10+2 20+4 30+4'), [8, 0, 6], `${duzen} ${yol}`);
    }
    // Reddedilmişken yeniden beklere alınan, yazılmış ret olmaktan çıkar.
    for (const duzen of DUZENLER) {
      const e = await onSayili(duzen);
      await yurut(e, '10ret');
      await urunuCevir(e, 'karar_bekliyor', 'red', 2);
      assert.deepEqual(await sonuc(e, '10ret 10?2 10ret 10+2 20+4 30+4'), [8, 0, 6], duzen);
    }
    // Kabul edilen, işin başka parçasıdır: ret dördünü de bulur. Geri dönen bekler, yeni bekleyenin yerini tutmaz. Baştan serbest olan, reddin yerine geçmez.
    for (const [yol, olaylar, urun] of [
      [['karar_bekliyor', 'red', 'serbest'], '10ret', [6, 0, 4]], [['karar_bekliyor', 'red', 'karar_bekliyor'], '10?2 20+2 30+2', [6, 6, 0]], [['serbest', 'red'], '10ret 20+3 30+3 10?2 10+1 10ret', [5, 0, 8]],
    ] as const) for (const duzen of DUZENLER) {
      const e = await onSayili(duzen);
      for (let i = 1; i < yol.length; i += 1) await urunuCevir(e, yol[i]!, yol[i - 1]!, 2);
      assert.deepEqual(await sonuc(e, olaylar), urun, `${duzen} ${yol.join(' ')}`);
    }
    await denge();
  });
  test('K11: elle kırmızıya alınan, daha önce reddedilmiş başka partinin yerine sayılmaz', async () => {
    for (const [baslar, urunler] of [
      [{ düzgün: '10+7 20?6 20ret 20?1 30+2', ters: '20?6 10+7 20ret 20?1 30+2', elle: '10+7 20?6 20ret 20?1 30+2' }, [['30+5', [0, 0, 7]], ['30+5 20onay', [0, 0, 7]], ['30+5 20ret', [0, 0, 7]]]],
      [{ düzgün: '10+6 10?4 20+4 10ret 10?2 20+8 30+7', ters: '20+1 10+6 10?4 20+3 10ret 10?2 20+8 30+7', elle: '10+6 10?4 20+4 10ret 10?2 20+8 30+7' }, [['30+5 10onay', [7, 0, 5]]]],
    ] as const) for (const [olaylar, urun] of urunler) for (const duzen of DUZENLER) {
      const e = await ac();
      if (duzen === 'elle') await elleVer(e, 20);
      await yurut(e, baslar[duzen]);
      await urunuCevir(e, 'red', 'karar_bekliyor', 1);
      assert.deepEqual(await sonuc(e, olaylar), urun, `${duzen} ${baslar[duzen]} ${olaylar}`);
    }
    await denge();
  });
});
