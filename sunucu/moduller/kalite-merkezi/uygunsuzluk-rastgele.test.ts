import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TAMIR, uygunsuzlukOrtami } from './uygunsuzluk-ortak.test.ts';

// 5383 T22: sayım, ilk parça kararı, uygunsuzluk açma ve kapatma, sayım düzeltme ve fire rastgele sırayla. Beklenen denemenin kendi sayaçlarından
// gelir: uygunsuzluk hiç açılmasa stokta sağlam kadar serbest, karar bekleyen kadar bekleyen, reddedilen kadar kırmızı parça dururdu.
describe('Uygunsuzluk, sayım ve karar rastgele sırayla (gerçek PostgreSQL)', () => {
  const { ac, denk, emirAc, fire, kapanisi, kapat, karar, liste, parti, say, sayac, sorulan, stok, tamir, tx } = uygunsuzlukOrtami('uygunsuzluk_rastgele');
  interface Hal { serbest: number; bekleyen: number; red: number }
  interface Olay { olur: (s: Hal) => boolean; yap: (s: Hal) => Promise<string> }

  const yurut = async (tohum: number, izin: { fire: boolean; hurda: boolean }): Promise<void> => {
    let x = tohum * 7919;
    const zar = (n: number): number => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return Math.floor((x / 2147483648) * n); };
    const e = await emirAc();
    // alinan: açılışın kırmızıya çevirdiği; azalan: ondan reddedilmiş ya da sayımdan düşülmüş olabilecek en çok adet.
    const acik = new Map<string, { alinan: number; azalan: number }>();
    const yapilan: string[] = [];
    let saglam = 0, bekleyen = 0, ret = 0, cikan = 0;
    // Hurda kararıyla kapanmış uygunsuzlukta kalan parça: en az, en çok.
    let hurdaEnAz = 0, hurdaEnCok = 0;
    let onayli = false, hicAcilmadi = true;
    const hal = async (): Promise<Hal> => { const s = await stok(e); return { serbest: s.serbest ?? 0, bekleyen: s.karar_bekliyor ?? 0, red: s.red ?? 0 }; };
    const birAcik = (): string => [...acik.keys()][zar(acik.size)]!;
    // Reddedilen ya da sayımdan düşülen parça uygunsuzluktaki parça olabilir.
    const uygunsuzluktanDus = (adet: number): void => { for (const u of acik.values()) u.azalan += adet; hurdaEnAz = Math.max(0, hurdaEnAz - adet); };

    const olaylar: Record<string, Olay> = {
      say: {
        olur: () => saglam + bekleyen + ret < 24,
        yap: async () => {
          const adet = 1 + zar(4), bekler = !onayli || zar(2) === 0;
          await say(e, adet, bekler);
          if (bekler) bekleyen += adet; else saglam += adet;
          return `say ${adet}${bekler ? ' bekler' : ''}`;
        },
      },
      duzelt: {
        olur: () => bekleyen > 0 || (onayli && saglam > 0),
        yap: async () => {
          const bekler = bekleyen > 0 && (!onayli || saglam === 0 || zar(2) === 0);
          const adet = 1 + zar(Math.min(2, bekler ? bekleyen : saglam));
          await say(e, -adet, bekler);
          if (bekler) bekleyen -= adet; else saglam -= adet;
          uygunsuzluktanDus(adet);
          return `düzelt ${-adet}${bekler ? ' bekler' : ''}`;
        },
      },
      onay: { olur: () => bekleyen > 0, yap: async () => { await karar(e, 'onay'); saglam += bekleyen; bekleyen = 0; onayli = true; return 'onay'; } },
      ret: {
        olur: () => bekleyen > 0,
        yap: async () => { await karar(e, 'ret'); uygunsuzluktanDus(bekleyen); ret += bekleyen; bekleyen = 0; onayli = false; return 'ret'; },
      },
      ac: {
        olur: (s) => acik.size < 2 && s.serbest + s.bekleyen > 0,
        yap: async (s) => {
          const kimlik = `orn-t22-${tohum}-${yapilan.length}`, adet = zar(2) === 0 ? undefined : 1 + zar(s.serbest + s.bekleyen);
          await ac(kimlik, e, adet);
          acik.set(kimlik, { alinan: (await hal()).red - s.red, azalan: 0 });
          hicAcilmadi = false;
          return `aç ${kimlik} ${adet ?? 'tam'}`;
        },
      },
      tamir: {
        olur: () => acik.size > 0,
        yap: async () => {
          const kimlik = birAcik();
          const adetler = (await liste(kimlik)).map((l) => (zar(3) === 0 ? zar(Number(l.redMiktar) + 1) : Number(l.redMiktar)));
          await tamir(kimlik, adetler);
          acik.delete(kimlik);
          return `tamir ${kimlik} [${adetler.join()}]`;
        },
      },
      // Bırakılabilenden fazlası yazılınca kapanmaz, hiçbir şey değişmez.
      fazla: {
        olur: () => acik.size > 0,
        yap: async (s) => {
          const kimlik = birAcik();
          const enCok = Number((await liste(kimlik))[0]?.redMiktar ?? 0);
          await sorulan(tx(kapanisi(kimlik, TAMIR, [{ partiId: await parti(e), miktar: String(enCok + 1) }])));
          assert.deepEqual(await hal(), s, 'kapanmayan uygunsuzluk stoku değiştirdi');
          return `fazla ${kimlik} ${enCok + 1}`;
        },
      },
      hurda: {
        olur: () => izin.hurda && acik.size > 0,
        yap: async () => {
          const kimlik = birAcik(), { alinan, azalan } = acik.get(kimlik)!;
          await kapat(kimlik, 'Hurda');
          acik.delete(kimlik);
          hurdaEnAz += Math.max(0, alinan - azalan);
          hurdaEnCok += alinan;
          return `hurda ${kimlik}`;
        },
      },
      fire: { olur: (s) => izin.fire && s.red > 0, yap: async (s) => { const n = 1 + zar(Math.min(2, s.red)); await fire(e, n); cikan += n; return `fire ${n}`; } },
    };

    const denetle = async (): Promise<Hal> => {
      const s = await hal();
      assert.deepEqual(await sayac(e), [saglam, bekleyen, ret], 'sayaç');
      assert.equal(s.serbest + s.bekleyen + s.red, saglam + bekleyen + ret - cikan, 'toplam');
      assert.ok(s.serbest <= saglam, 'reddedilmiş ya da bekleyen parça serbest');
      assert.ok(s.bekleyen <= bekleyen, 'kararı verilmiş parça bekliyor');
      assert.ok(s.red >= ret + hurdaEnAz - cikan, 'reddedilmiş ya da hurda kararlı parça kırmızıdan çıktı');
      if (hicAcilmadi) assert.deepEqual(s, { serbest: saglam, bekleyen, red: ret - cikan }, 'uygunsuzluk açılmadı');
      await denk(e);
      return s;
    };
    const SECENEKLER = ['say', 'say', 'say', 'duzelt', 'onay', 'ret', 'ac', 'ac', 'ac', 'tamir', 'tamir', 'fazla', 'hurda', 'fire'];
    try {
      for (let kalan = 8 + zar(5); kalan > 0;) {
        const s = await hal(), ad = SECENEKLER[zar(SECENEKLER.length)]!;
        if (!olaylar[ad]!.olur(s)) continue;
        yapilan.push(`(${ad})`);
        yapilan[yapilan.length - 1] = await olaylar[ad]!.yap(s);
        await denetle();
        kalan -= 1;
      }
      // Son uygunsuzluk lotu bütünüyle kapsar, sonra hepsi "Tamir" ile ve en çok adetle kapanır: sağlam parça kırmızıda kalmaz.
      const son = `orn-t22-${tohum}-son`;
      await ac(son, e);
      hicAcilmadi = false;
      for (const kimlik of [...acik.keys(), son]) await tamir(kimlik);
      acik.clear();
      yapilan.push('hepsi tamir');
      const s = await denetle();
      assert.ok(s.red <= ret + hurdaEnCok, 'sağlam parça kırmızıda kaldı');
      if (cikan === 0 && hurdaEnCok === 0) assert.deepEqual(s, { serbest: saglam, bekleyen, red: ret }, 'uygunsuzluktan önceki hâl');
    } catch (h) {
      const sayilar = JSON.stringify({ saglam, bekleyen, ret, cikan, hurda: [hurdaEnAz, hurdaEnCok] });
      throw new Error(`tohum ${tohum}: ${yapilan.join(', ')}; beklenen ${sayilar}, stok ${JSON.stringify(await hal())}: ${h instanceof Error ? h.message : String(h)}`, { cause: h });
    }
  };

  for (const [ad, izin, ilk, son] of [
    ['T22 fire ve hurda kararı yokken sonunda stok sayaçlarla birebir aynıdır', { fire: false, hurda: false }, 1, 20],
    ['T22 fire varken', { fire: true, hurda: false }, 21, 30],
    ['T22 fire ve hurda kararı varken', { fire: true, hurda: true }, 31, 40],
  ] as const) {
    test(ad, async () => { for (let tohum = ilk; tohum <= son; tohum += 1) await yurut(tohum, izin); });
  }
});
