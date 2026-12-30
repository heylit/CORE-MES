import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// 5622: şartlı kabul edilmiş parça, ilk parça kararını beklerken sayılıp sonra sayımı azaltılınca da şartlı döner. Lotun bütün parçaları OP 10'da
// şartlı kabul edilmiştir; sonraki operasyonlarda ve üründe hiçbir anda serbest parça görülmez. Veriler uydurmadır.
describe('bekleyen sayımı azaltılan şartlı parça şartlı kalır (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { katil, kolu, o, op10Bitmis, yanYana, yurut } = kolKarariOrtami('stok_sartli_geri');
  // Lotun parçası ve işin ürünü, kaliteyle; ara operasyonda parça adetledir.
  const duran = async (e: Emir): Promise<Record<string, number>> => {
    const l = await o().vt.sorgu<{ q: string; m: number }>(
      `SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE miktar <> 0 AND ((parti_id = $1 AND statu_id IS NOT NULL) OR parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $2)) GROUP BY 1`, [e.parti, e.id]);
    return Object.fromEntries(l.map((x) => [x.q, x.m]));
  };
  const olc = async (e: Emir, ne: string): Promise<void> => {
    const { karar_bekliyor: bekleyen = 0, sartli = 0, ...oteki } = await duran(e);
    assert.deepEqual([oteki, bekleyen + sartli], [{}, 20], ne);
  };
  const sirayla = async (e: Emir, kim: Readonly<Record<string, Emir>>, sira: string): Promise<void> => {
    const gecen: string[] = [];
    for (const adim of sira.split(' ')) {
      gecen.push(adim);
      await yurut(kim, adim);
      await olc(e, gecen.join(' '));
    }
  };
  for (const [ad, sira] of [
    ['ürün: bekleyeni onaylanmış, sağlamı azaltılmış işin yeni bekleyeni geri alınır', 'e20?+5 e30+5 e40+2 e20onay e40-1 e40?+1 e40?-1 e40+3'],
    ['ürün: iki kez onaylanmış işte', 'e20?+5 e30+5 e40?+2 e40onay e20onay e40-1 e40?+1 e40?-1 e40+3'],
    ['ara operasyon: önceki operasyonun kararı verilmiş bekleyen geri alınır', 'e20?+2 e30?+2 e20+2 e30+2 e20onay e30?-2 e30+2 e40+4'],
    ['ara operasyon: önce sağlamı, sonra bekleyeni azaltılır', 'e20?+2 e30?+2 e20+2 e30+2 e20onay e30-1 e30?-2 e30onay'],
    ['ara operasyon: onaydan sonra yeniden sayılan bekleyen', 'e20?+1 e20+2 e30?+1 e30onay e30?+2 e30?-1 e20onay e30onay'],
  ] as const) test(ad, async () => {
    const e = await op10Bitmis({ adimlar: 4, sartli: true });
    await yanYana(e, 20, 30, 40);
    await sirayla(e, { e }, sira);
  });
  test('kolun katıldığı işte: kolun kararı verilmiş bekleyen parçası da şartlı döner', async () => {
    const e = await op10Bitmis({ adimlar: 4, sartli: true }), k = await kolu(e, 8), kim = { e, k };
    await sirayla(e, kim, 'k20bas k20+5 k20?+3');
    await katil(k, 20);
    await sirayla(e, kim, 'e20bas e20+12 e20bit e30bas e30?+20 k20onay e30?-4 e30?-16 e30+20');
  });
  // Tohumu belli rastgele sıralar: üç operasyon yan yana sayılır, azaltılır, onaylanır.
  test('rastgele sıralarda serbest parça çıkmaz', async () => {
    let olculen = 0;
    for (let tohum = 1; tohum <= 25; tohum += 1) {
      let x = tohum * 7919;
      const r = (k: number): number => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return Math.floor((x / 2147483648) * k); };
      const e = await op10Bitmis({ adimlar: 4, sartli: true });
      await yanYana(e, 20, 30, 40);
      const adet = new Map([20, 30, 40].map((op) => [op, { saglam: 0, bekleyen: 0 }])), gecen: string[] = [];
      const toplam = (op: number): number => { const a = adet.get(op); return a === undefined ? (op === 10 ? 20 : 0) : a.saglam + a.bekleyen; };
      for (let i = 0; i < 16; i += 1) {
        const op = [20, 30, 40][r(3)]!, a = adet.get(op)!, gelen = toplam(op - 10) - toplam(op), ne = r(9), hal = r(2) === 0 ? 'bekleyen' : 'saglam';
        let adim: string;
        if (ne < 4 && gelen > 0) {
          const m = 1 + r(Math.min(4, gelen));
          a[hal] += m;
          adim = `e${String(op)}${hal === 'bekleyen' ? '?' : ''}+${String(m)}`;
        } else if (ne < 7) {
          const enCok = Math.min(a[hal], -(toplam(op + 10) - toplam(op)));
          if (enCok <= 0) continue;
          const m = 1 + r(Math.min(2, enCok));
          a[hal] -= m;
          adim = `e${String(op)}${hal === 'bekleyen' ? '?' : ''}-${String(m)}`;
        } else if (a.bekleyen > 0) {
          a.saglam += a.bekleyen;
          a.bekleyen = 0;
          adim = `e${String(op)}onay`;
        } else continue;
        gecen.push(adim);
        // Yalnız sayılıp yeri değişmiş parça geri alınamaz der; sıra orada biter.
        const red = await yurut({ e }, adim).then(() => null, (h: Error) => h.message);
        if (red !== null) { assert.match(red, /bu istasyondan ayrıldı/u, gecen.join(' ')); break; }
        await olc(e, `${String(tohum)}: ${gecen.join(' ')}`);
        olculen += 1;
      }
    }
    assert.ok(olculen > 100, String(olculen));
  });
});
