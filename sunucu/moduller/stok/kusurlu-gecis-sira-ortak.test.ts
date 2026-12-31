// 5612, 5668: kırmızı ve bekleyen parçanın sayım sırasına göre ürüne varışı; iki lot akışı ayrı dosyada koşar. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

const BOS = [0, 0, 0, 0];
type Kurulum = NonNullable<Parameters<ReturnType<typeof urunHesabiOrtami>['ac']>[0]>;
export function kusurluSiralari(akis: string, g: Kurulum, onek: string): void {
  describe(`5612 kusurlu geçişte sıra, ${akis} (gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
    const { ac, defter, elleYurut, halde, urunu } = urunHesabiOrtami(onek);
    const say = async (olaylar: string, g: Kurulum = {}) => {
      const e = await ac(g), { red, uyarilar } = await elleYurut(e, olaylar), haller: number[][] = [];
      for (const op of g.adimlar === 4 ? [10, 20, 30] : [10, 20]) haller.push(await halde(op));
      return { e, haller, red, urun: await urunu(e), uyarilar };
    };
    test(`K1-K4: ara operasyonda kırmızıya alınan, sayım sırası ne olursa olsun üründe kırmızıdır (${akis})`, async () => {
      for (const [olaylar, urun] of [
        ['10+7 E10r3 20+7 30+7', [4, 0, 3]],
        ['10+7 E10r3 30+7 20+7', [4, 0, 3]],
        ['10+7 E10r3 30+4 20+4 20+3 30+3', [4, 0, 3]],
        ['10+4 20+1 30+2 E10r3 10+3 20+6 30+5', [4, 0, 3]],
        ['10+7 20+5 30+6 10+3 20+5 E20r3 30+4', [7, 0, 3]],
        // Kapanıştan sonra fazla sağlam sayılır.
        ['10+7 E10r3 30+7 20+7 10+3 20+3 30+3', [7, 0, 3]],
        // Eksik kısmı sonra gelen ara operasyon: o an bilinmez, güvenli yön kırmızı üründür.
        ['10+10 20+7 E20r3 30+7 20+3 30+3', [7, 0, 3]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS], urun], olaylar);
      }
      await defter();
    });
    test(`5668: sayılmadan ilerletilen sağlam parça, yanındaki ret yüzünden kırmızı olmaz; sonradan gelen ret ona işlenir (${akis})`, async () => {
      for (const [olaylar, urun] of [
        ['10+4 E10r3 20+7 10+3 30+7', [4, 0, 3]],
        ['10+3 E10r1 20+6 10+4 30+6 20+1 30+1', [6, 0, 1]],
        ['10+2 E10r2 20+10 30+10 10+8', [8, 0, 2]],
        ['10+4 E10r3 20+7 30+7 10?3 10ret', [1, 0, 6]],
        ['10+4 E10r3 20+7 30+7 10?3', [1, 3, 3]],
        ['10+4 E10b3 20+7 10+3 30+7', [4, 3, 0]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS], urun], olaylar);
      }
      await defter();
    });
    test(`K7, K8: kararın reddettiği ikinci kez yazılmaz, elle kırmızı ona eklenir (${akis})`, async () => {
      for (const [olaylar, urun] of [
        ['30+7 10+4 10?3 10ret 20+7', [4, 0, 3]],
        ['10+7 20+3 10?2 30+9 10ret E10r2 20+6', [5, 0, 4]],
        ['10+6 E10r5 30+7 20+1 10+1 20+5 20?1 20ret', [2, 0, 5]],
        // Üründe bekleyip onaylanan, sonra geçen kırmızının yerine sayılmaz.
        ['10?3 10+1 30+5 30+2 E10r1 30+1 10onay 10+4 20+8', [7, 0, 1]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS], urun], olaylar);
      }
      await defter();
    });
    test(`bekleyen parça da serbest ürün olmaz; kırmızıyla birlikteyse kararı ikisini de doğru çözer (${akis})`, async () => {
      for (const [olaylar, urun] of [
        ['10+7 E10b3 30+7 20+7', [4, 3, 0]],
        ['30+7 10+4 10?3 20+7', [4, 3, 0]],
        ['30+7 10+4 10?3 20+7 10onay', [7, 0, 0]],
        ['30+7 10+4 10?3 20+7 10ret', [4, 0, 3]],
        ['10+4 10?3 E10r3 30+7 20+7', [1, 3, 3]],
        ['10+4 10?3 E10r3 30+7 20+7 10onay', [4, 0, 3]],
        ['10+4 10?3 E10r3 30+7 20+7 10ret', [1, 0, 6]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS], urun], olaylar);
      }
      await defter();
    });
    test(`hurdalı ve azaltılmış sayımda da çift kalmaz (${akis})`, async () => {
      for (const [olaylar, ara, urun] of [
        ['10?3 10ret 20+2 30+7 30-3 30-2 30h1 30+7 10+6 20+7', [-2, 0, 1, 0], [6, 0, 3]],
        ['10?3 10ret 20+2 30+7 30-3 30-2 30h1 30+7 10+6 20+7 10+1 20+1', BOS, [6, 0, 3]],
        // Son operasyon öncekinden bir fazla sayılmıştır: eksik gelene kadar dokunulmaz.
        ['10?4 20+2 10+7 10ret 30h1 30+4 20+6 30+2 20+3 30+5', [-3, 0, 2, 0], [8, 0, 3]],
        ['10?4 20+2 10+7 10ret 30h1 30+4 20+6 30+2 20+3 30+5 10+1 20+1', BOS, [8, 0, 3]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, ara], urun], olaylar);
      }
      await defter();
    });
    test(`K12: dört operasyonlu işte kırmızı ürüne kadar varır (${akis})`, async () => {
      for (const olaylar of ['10+7 E10r3 40+7 30+7 20+7', '10+7 E10r3 40+7 20+7 30+7', '10+7 E10r3 30+7 40+7 20+7', '10+7 20+7 E20r3 40+7 30+7', '10+5 30+4 40+1 30+3 40+4 E10r3 10+2 20+7 40+2']) {
        const s = await say(olaylar, { ...g, adimlar: 4 });
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS, BOS], [4, 0, 3]], olaylar);
      }
      await defter();
    });
    test(`K20: iki operasyonda karar varken aradaki hâlde olmayan parça görünmez (${akis})`, async () => {
      for (const [olaylar, urun] of [
        ['20?1 20ret 30+1 10?1 10ret', [0, 0, 1]], ['20?1 20ret 30+1 10?1 10onay', [0, 0, 1]], ['20?1 20ret 30+2 10?2 10ret 20+1', [0, 0, 2]], ['20?1 20ret 30+2 10?2 10onay 20+1', [1, 0, 1]],
        ['20?1 30+2 20ret 10?2 10ret 20+1', [0, 0, 2]], ['20?1 30+2 20ret 10?2 10onay 20+1', [1, 0, 1]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS], urun], olaylar);
      }
      await defter();
    });
    test(`K17: üründe yazılı kırmızı ikinci kez yazılmaz, parçası birkaç operasyon ilerlemiş geçiş çift bırakmaz (${akis})`, async () => {
      for (const [olaylar, op30, urun] of [
        ['10?3 40+3 10+2 10ret 30+2 20+5 40+2 30+3', BOS, [2, 0, 3]], ['10?3 40+2 10+2 10ret 40+2 30+2 20+5 40+1 30+3', BOS, [2, 0, 3]],
        ['10?2 30+2 40+2 20+2 10ret', BOS, [0, 0, 2]], ['10?2 30+2 40+2 20+2 10onay', BOS, [2, 0, 0]], ['10?2 30+2 40+2 20+2 10onay 40-2', [2, 0, 0, 0], [0, 0, 0]],
        ['10?2 30+2 40+2 20+2 10ret 10+3 20+3 30+3 40+3', BOS, [3, 0, 2]], ['30+2 10?1 10ret 10+1 40+2 20+2', BOS, [1, 0, 1]], ['30+2 10?1 10onay 10+1 40+2 20+2', BOS, [2, 0, 0]],
        ['10?1 30+2 10onay 10+1 40+2 20+2', BOS, [2, 0, 0]], ['10?3 40+1 30+5 10ret 30+1 40+4 20+6 40+1 10+3', BOS, [3, 0, 3]],
        ['10+4 10?3 20+3 40+2 E20r2 30+2 10ret 40+5 20+4 30+5', BOS, [2, 0, 5]], ['10+4 10?3 20+3 40+2 E20r2 30+2 30+2 20+3 10ret 20+1 40+5 30+3', BOS, [2, 0, 5]],
        ['10?3 30+3 10ret 20+3', [0, 0, 3, 0], [0, 0, 0]], ['10?2 40+4 40+4 30+5 10ret 10?3 40+2 10onay 10+5 30+5 20+10', BOS, [8, 0, 2]],
      ] as const) {
        const s = await say(olaylar, { ...g, adimlar: 4 });
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS, op30], urun], olaylar);
      }
      for (const [olaylar, urun] of [
        ['10?8 30+2 10onay 30-2 10?2 10-5 10ret 20+2 30+11 10+2 10+2 20+8 10?1 20+1 10onay 10?1 10ret', [8, 0, 3]],
        ['10+2 E10r2 10+4 30+5 20?3 30+1 30+1 20ret 10+1 20+4', [2, 0, 5]],
        ['10?2 10+1 30+2 30+3 E10r3 20+4 10+2 30+1 20+2 10+1 10onay', [5, 0, 1]],
      ] as const) assert.deepEqual((await say(olaylar, g)).urun, urun, olaylar);
      await defter();
    });
  });
}
