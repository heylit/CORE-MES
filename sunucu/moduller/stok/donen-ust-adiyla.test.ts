import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { donenKaliteOrtami, type DonenAdetler, type Hal } from './donen-kalite-ortak.test.ts';
import type { Kol } from './donen-parca-ortak.test.ts';
import type { Emir } from './sartli-fason-ortak.test.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';

// 5422: fasondan dönen parça son istasyona üst işin adıyla teslim edilip iş sonra bölünürse, partinin karar bekleyen sayımı ve kararı o parçaya işler.
const BOLUMLER = ['karar', 'pay', 'rastgele'] as const;

for (const bolum of BOLUMLER) describe(`stok: üst işin adıyla istasyonda duran dönen parça (gerçek PostgreSQL), ${bolum}`, { timeout: 240_000 }, () => {
  const ortam = donenKaliteOrtami(`stok_donen_ust_${String(BOLUMLER.indexOf(bolum))}`);
  const { o, denge, sonIstasyon, baslat, bolunmus, ayriTezgah, statu, yolla, hal, say, karar, teslim, donmus } = ortam;
  const hazirla = async (e: Emir, adetler: number[]): Promise<Kol[]> => {
    const kollar = await bolunmus(e, adetler);
    for (const k of kollar) { await ayriTezgah(k); await baslat(k); }
    return kollar;
  };
  const istasyonu = async (e: Emir): Promise<{ istasyonId: number }> => ({ istasyonId: (await sonIstasyon(e)).istasyon });
  const hareketler = async (e: Emir): Promise<number> => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [e.malzeme]))!.n;
  const oldu = async (e: Emir, beklenen: Hal, not?: string): Promise<void> => { assert.deepEqual(await hal(e), beklenen, not); await denge(); };

  if (bolum === 'karar') {
    const HALLER: readonly (readonly [DonenAdetler, Hal, Hal])[] = [
      // Dönüş; altısı karar beklerken istasyonda kalan; öteki dördünün onayıyla olduğu. Onay, şartlı dönmüş parçanın şartını kaldırmaz (5538).
      [{ serbest: 10 }, { 'istasyon serbest': 4 }, { 'istasyon serbest': 4 }], [{ sartli: 10 }, { 'istasyon sartli': 4 }, { 'istasyon sartli': 4 }],
      [{ serbest: 5, sartli: 5 }, { 'istasyon sartli': 4 }, { 'istasyon sartli': 4 }],
    ];
    for (const [adetler, kalan, onayli] of HALLER) {
      const ad = JSON.stringify(adetler);
      test(`U1: 6'lık partinin reddi altı parçayı kırmızıya alır, 4'lük partinin onayı dördünü geldiği kaliteyle bırakır: ${ad}`, async () => {
        const e = await donmus(adetler, 'istasyon');
        const [a, b] = await hazirla(e, [6, 4]) as [Kol, Kol];
        await say(a, 6, true); await oldu(e, { 'istasyon karar_bekliyor': 6, ...kalan });
        await karar(a, 'ret'); await oldu(e, { 'istasyon red': 6, ...kalan });
        await say(b, 4, true); await oldu(e, { 'istasyon red': 6, 'istasyon karar_bekliyor': 4 });
        await karar(b, 'onay'); await oldu(e, { 'istasyon red': 6, ...onayli });
      });
      test(`U2: azaltma yalnız partinin saydığını önceki kalitesine döndürür: ${ad}`, async () => {
        const e = await donmus(adetler, 'istasyon');
        const bas = await hal(e);
        const [a, b] = await hazirla(e, [6, 4]) as [Kol, Kol];
        await say(a, 6, true); await say(b, 4, true); await oldu(e, { 'istasyon karar_bekliyor': 10 });
        await say(a, -2, true); await say(a, -4, true); assert.equal((await hal(e))['istasyon karar_bekliyor'], 4);
        await say(b, -4, true); await oldu(e, bas);
      });
      test(`U3: karar beklemeyen sayım eskisi gibi hareket yazmaz; ardından öteki partinin bekleyeni yalnız kendi adedini tutar: ${ad}`, async () => {
        const e = await donmus(adetler, 'istasyon');
        const bas = await hal(e);
        const [a, b] = await hazirla(e, [6, 4]) as [Kol, Kol];
        const n = await hareketler(e);
        await say(a, 6); await oldu(e, bas); assert.equal(await hareketler(e), n);
        await say(b, 4, true); assert.equal((await hal(e))['istasyon karar_bekliyor'], 4);
        await say(b, -4, true); await say(a, -6); await oldu(e, bas);
      });
    }
    test('U4: fazla sayılan, önce duran parçadan; yalnız kalanı yeni giriştir', async () => {
      const e = await donmus({ serbest: 10 }, 'istasyon');
      const [a, b] = await hazirla(e, [6, 4]) as [Kol, Kol];
      await say(b, 4); await say(a, 8, true);
      const h = await hal(e);
      assert.equal(h['istasyon karar_bekliyor'], 8); assert.equal(h['istasyon serbest'], 4);
      await denge();
    });
    test('U5: iki kez bölünen iş', async () => {
      const e = await donmus({ sartli: 10 }, 'istasyon');
      const [a] = await bolunmus(e, [6, 4]) as [Kol, Kol];
      const [a1, a2] = await hazirla(a, [4, 2]) as [Kol, Kol];
      await say(a1, 4, true); await say(a2, 2, true); await oldu(e, { 'istasyon karar_bekliyor': 6, 'istasyon sartli': 4 });
      await karar(a1, 'ret'); await say(a2, -2, true); await oldu(e, { 'istasyon red': 4, 'istasyon sartli': 6 });
    });
    for (const kalite of ['serbest', 'sartli'] as const) test(`U6: son adımın kendi statüsü varken, ${kalite}`, async () => {
      const e = await donmus({ [kalite]: 10 }, 'istasyon');
      adimStatusuCozucusuKaydet(async (_db, g) => (g.opNo >= 30 ? statu.get(20)! : null));
      const [a, b] = await hazirla(e, [6, 4]) as [Kol, Kol];
      await say(a, 6, true); await oldu(e, { 'istasyon* karar_bekliyor': 6, [`istasyon ${kalite}`]: 4 });
      await karar(a, 'ret'); await say(b, 4, true); await say(b, -4, true); await oldu(e, { 'istasyon* red': 6, [`istasyon ${kalite}`]: 4 });
      adimStatusuCozucusuKaydet(async () => null);
    });
  }

  if (bolum === 'pay') {
    test('U7: bir bölümü istasyonda, bir bölümü mal kabulde: önce kabuldeki alınır, kalanı yerinde sayılır', async () => {
      const e = await donmus({ sartli: 10 }, 'kabul');
      await teslim(e, 'sartli', await istasyonu(e), 7);
      const [a, b] = await hazirla(e, [6, 4]) as [Kol, Kol];
      await say(a, 6, true); await oldu(e, { 'istasyon karar_bekliyor': 6, 'istasyon sartli': 4 });
      await say(b, 4, true); await say(a, -6, true); await say(b, -4, true); await oldu(e, { 'istasyon sartli': 7, 'kabul sartli': 3 });
    });
    test('U8: partinin kendi adıyla getirdiği önce, üst işinki sonra sayılır', async () => {
      const e = await donmus({ sartli: 10 }, 'kabul');
      await teslim(e, 'sartli', await istasyonu(e), 7);
      const [a, b] = await hazirla(e, [6, 4]) as [Kol, Kol];
      await teslim(a, 'sartli', await istasyonu(a), 3);
      await say(a, 6, true); await oldu(e, { 'istasyon karar_bekliyor': 6, 'istasyon sartli': 4 });
      await karar(a, 'ret'); await say(b, 4, true); await oldu(e, { 'istasyon red': 6, 'istasyon karar_bekliyor': 4 });
    });
    test('U9: kardeşin kendi adıyla getirdiğine dokunulmaz; yoldaki parça teslim alınınca bekletilmez', async () => {
      const e = await donmus({ serbest: 10 }, 'kabul');
      await teslim(e, 'serbest', await istasyonu(e), 4);
      const kabul = await ortam.kabulKonumu();
      const [a, b] = await hazirla(e, [6, 4]) as [Kol, Kol];
      await teslim(b, 'serbest', await istasyonu(b), 4);
      const al = await yolla(e, kabul, await istasyonu(e), 2);
      await say(a, 6, true);
      assert.equal((await hal(e))['istasyon karar_bekliyor'], 4);
      await say(b, 4, true); await oldu(e, { 'istasyon karar_bekliyor': 8, 'kabul serbest': 2 });
      await karar(b, 'ret'); await al();
      assert.equal((await hal(e))['istasyon red'], 4);
      await denge();
    });
    test('U10: iki partinin aynı anda girdiği bekleyen sayım aynı parçayı iki kez tutmaz', async () => {
      const e = await donmus({ sartli: 10 }, 'istasyon');
      const [a, b] = await hazirla(e, [6, 4]) as [Kol, Kol];
      await Promise.all([say(a, 6, true), say(b, 4, true)]); await oldu(e, { 'istasyon karar_bekliyor': 10 });
      await Promise.all([karar(a, 'ret'), karar(b, 'onay')]); await oldu(e, { 'istasyon red': 6, 'istasyon sartli': 4 });
    });
  }

  if (bolum === 'rastgele') {
    // Fazla sayılan adet partinin kendi lotuna yeni giriş olur, sonra sayılan üst işin lotundandır: iki lot da karar bekler, ikisi de geri döner.
    for (const kalite of ['serbest', 'sartli'] as const) for (const azalt of [[4], [2, 2], [1, 3], [3, 1]]) test(`U12: iki lottan bekleyen sayılınca azaltma ikisini de geri verir: ${kalite}, ${azalt.join(' ve ')}`, async () => {
      const e = await donmus({ [kalite]: 10 }, 'istasyon');
      const [a, b] = await hazirla(e, [6, 4]) as [Kol, Kol];
      await say(a, 10); await say(b, 2, true); await say(a, -2); await say(b, 2, true);
      for (const m of azalt) await say(b, -m, true);
      await oldu(e, { [`istasyon ${kalite}`]: 10 });
    });
    // Tohum sabittir: düşen sıra aynen yeniden koşar.
    const uretec = (t: number) => (n: number): number => { t = (t * 1103515245 + 12345) % 2147483648; return Math.floor((t / 2147483648) * n); };
    for (const tohum of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 2038]) test(`U11: iki partinin rastgele sayımı, azaltması ve kararı, tohum ${String(tohum)}`, async () => {
      const r = uretec(tohum * 6029);
      const sartli = 1 + r(9);
      const e = await donmus({ serbest: 10 - sartli, sartli }, 'kabul');
      const alinan = r(sartli + 1);
      if (alinan > 0) await teslim(e, 'sartli', await istasyonu(e), alinan);
      if (sartli < 10 && r(2) === 0) await teslim(e, 'serbest', await istasyonu(e), 10 - sartli);
      const bas = await hal(e);
      const kollar = (await hazirla(e, [6, 4])).map((k) => ({ k, bekleyen: 0, saglam: 0, kararli: 0 }));
      let ret = 0, onay = 0;
      const iz: string[] = [JSON.stringify(bas)];
      const denetle = async (): Promise<void> => {
        const h = await hal(e);
        const topla = (x: string): number => Object.entries(h).filter(([ad]) => ad.endsWith(x)).reduce((t, [, n]) => t + n, 0);
        const bekleyen = kollar.reduce((t, x) => t + x.bekleyen, 0);
        assert.deepEqual([topla('karar_bekliyor'), topla('red'), Object.values(h).reduce((t, n) => t + n, 0)], [bekleyen, ret, 10], iz.join(' '));
        if (bekleyen + ret + onay === 0) assert.equal(topla('sartli'), sartli, iz.join(' '));
        await denge();
      };
      const yap = async (x: (typeof kollar)[number], adet: number, b: boolean): Promise<void> => {
        if (adet === 0) return;
        iz.push(`${String(kollar.indexOf(x))}:${String(adet)}${b ? 'B' : ''}`);
        await say(x.k, adet, b);
        if (b) x.bekleyen += adet; else x.saglam += adet;
        await denetle();
      };
      for (let i = 0; i < 12; i += 1) {
        const x = kollar[r(2)]!, b = r(3) > 0, bos = x.k.adet - x.bekleyen - x.saglam - x.kararli;
        if (tohum % 2 === 0 && x.bekleyen > 0 && r(5) === 0) {
          const k = r(2) === 0 ? 'ret' : 'onay';
          iz.push(`${String(kollar.indexOf(x))}:${k}`);
          await karar(x.k, k);
          if (k === 'ret') ret += x.bekleyen; else onay += x.bekleyen;
          x.kararli += x.bekleyen; x.bekleyen = 0;
          await denetle();
        } else await yap(x, r(2) === 0 && bos > 0 ? 1 + r(bos) : -r((b ? x.bekleyen : x.saglam) + 1), b);
      }
      for (const x of kollar) { await yap(x, -x.bekleyen, true); if (ret + onay === 0) await yap(x, -x.saglam, false); }
      if (ret + onay === 0) assert.deepEqual(await hal(e), bas, iz.join(' '));
    });
  }
});
