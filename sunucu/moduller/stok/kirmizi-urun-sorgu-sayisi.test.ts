import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// 5398 U28: pencerenin okuması ürün lotu başına sorgu atmaz. Aynı malzemeden 1 ve 7 iş ürün yapar.
describe('5398: kapanış penceresinin sorgu sayısı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = uygunsuzlukKarariOrtami('kirmizi_sorgu');
  const { ac, alindi, basla, emirAc, gonder, makineEkle, o, op10, say, sorulan, tamir, yeniFreze, yer } = t;
  const toplam = (): number => istekBoyutlari().filter((b) => b.yontem === 'GET' && (b.yol ?? '').endsWith('/karantina-partileri')).reduce((n, b) => n + b.toplamSorgu, 0);
  const olc = async (isSayisi: number): Promise<{ lot: number; sorgu: number }> => {
    await yeniFreze();
    const isler: Emir[] = [];
    for (let n = 0; n < isSayisi; n += 1) {
      const e = await emirAc(5, { adimlar: 2, ...(isler[0] === undefined ? {} : { ist: isler[0].ist, parti: isler[0].parti }) });
      await op10(e, 5);
      await alindi(await gonder(e, 5), 5);
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, await makineEkle(yer.freze.id)]);
      await basla(e.id);
      isler.push(e);
    }
    const kimlik = `orn-ks-${String(isSayisi)}`;
    await ac(kimlik, isler[0]!.parti);
    for (const e of isler) await say(e.id, 2);
    const once = toplam(), l = await sorulan(kimlik), sorgu = toplam() - once;
    await tamir(kimlik);
    return { lot: l.length, sorgu };
  };
  test('U28: 7 ürün lotu, 1 ürün lotundan çok sorgu istemez', async () => {
    const [bir, yedi] = [await olc(1), await olc(7)];
    assert.deepEqual([bir.lot, yedi.lot], [2, 8]);
    assert.ok(yedi.sorgu <= bir.sorgu, `${String(bir.sorgu)} sorgu yerine ${String(yedi.sorgu)}`);
  });
});
