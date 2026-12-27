import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// 5383 T38: ara adımın parçası lotla birlikte durur; sayılınca malzemeden parçaya, sayı azaltılınca geri malzemeye döner, uygunsuzluk ikisini de alır.
// Sayım, azaltma, ilk parça kararı, uygunsuzluk açma ve kapatma rastgele sırayla, aynı lottan sayan iki işte. Beklenen denemenin kendi sayaçlarındandır.
describe('Ara adımda uygunsuzluk, sayım azaltma ve karar rastgele sırayla (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { ac, basla, bekler, denge, dus, emirAc, ham, ilkParca, lotun, makineEkle, say, sayim, sorulan, tamir, yeniFreze } = uygunsuzlukKarariOrtami('uygunsuzluk_sayim');
  interface Is { e: Emir; saglam: number; bekleyen: number; ret: number }

  const LOT = 40;
  const yurut = async (tohum: number): Promise<void> => {
    let x = tohum * 7919;
    const zar = (n: number): number => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return Math.floor((x / 2147483648) * n); };
    await yeniFreze();
    const ilk = await emirAc(35);
    const isler: Is[] = [ilk, await emirAc(35, { parti: ilk.parti, ist: { ...ilk.ist, makine: await makineEkle(ilk.ist.id) } })].map((e) => ({ e, saglam: 0, bekleyen: 0, ret: 0 }));
    for (const { e } of isler) await basla(e.id);
    const acik: string[] = [], yapilan: string[] = [];
    const topla = (al: (i: Is) => number): number => isler.reduce((t, i) => t + al(i), 0);
    const adimda = (): number => topla((i) => i.saglam + i.bekleyen + i.ret);

    // Yapılamayan olay boş döner, yerine başkası seçilir.
    const olaylar: Record<string, (i: Is) => Promise<string | null>> = {
      say: async (i) => { const n = 1 + zar(4); if (adimda() + n > 28) return null; await say(i.e.id, n); i.saglam += n; return `say ${n}`; },
      bekler: async (i) => { const n = 1 + zar(4); if (adimda() + n > 28) return null; await bekler(i.e, n); i.bekleyen += n; return `bekler ${n}`; },
      azalt: async (i) => { if (i.saglam === 0) return null; const n = 1 + zar(i.saglam); await dus(i.e.id, n); i.saglam -= n; return `azalt ${n}`; },
      bekleyeniAzalt: async (i) => { if (i.bekleyen === 0) return null; const n = 1 + zar(i.bekleyen); await bekler(i.e, -n); i.bekleyen -= n; return `bekleyeni azalt ${n}`; },
      onay: async (i) => { if (i.bekleyen === 0) return null; await ilkParca(i.e, 'onay'); i.saglam += i.bekleyen; i.bekleyen = 0; return 'onay'; },
      ret: async (i) => { if (i.bekleyen === 0) return null; await ilkParca(i.e, 'ret'); i.ret += i.bekleyen; i.bekleyen = 0; return 'ret'; },
      ac: async () => {
        const [a, b] = [await lotun(ilk.parti), await ham(ilk.parti)], alinabilir = a[0]! + a[1]! + b[0]!;
        if (acik.length >= 2 || alinabilir === 0) return null;
        const kimlik = `orn-t38r-${tohum}-${yapilan.length}`, adet = zar(2) === 0 ? undefined : 1 + zar(alinabilir);
        await ac(kimlik, ilk.parti, adet);
        acik.push(kimlik);
        return `aç ${adet ?? 'tam'}`;
      },
      tamir: async () => {
        if (acik.length === 0) return null;
        const [kimlik] = acik.splice(zar(acik.length), 1), enCok = Number((await sorulan(kimlik!))[0]?.redMiktar ?? 0), adet = zar(3) === 0 ? zar(enCok + 1) : enCok;
        await tamir(kimlik!, adet);
        return `tamir ${adet}/${enCok}`;
      },
    };
    const denetle = async (): Promise<number[]> => {
      const [a, b] = [await lotun(ilk.parti), await ham(ilk.parti)];
      for (const i of isler) assert.deepEqual(await sayim(i.e), [i.saglam, i.bekleyen, 0, i.ret, 0], 'sayaç');
      assert.deepEqual([a[0]! + a[1]! + a[2]!, b[0]! + b[1]! + b[2]!], [adimda(), LOT - adimda()], 'adımda ve malzemede duran');
      assert.ok(a[0]! <= topla((i) => i.saglam), 'reddedilmiş ya da bekleyen parça serbest');
      assert.ok(a[1]! <= topla((i) => i.bekleyen), 'kararı verilmiş parça bekliyor');
      assert.ok(a[2]! >= topla((i) => i.ret), 'reddedilmiş parça kırmızıdan çıktı');
      assert.equal(b[1], 0, 'işlenmemiş malzeme karar bekliyor');
      await denge();
      return [...a, ...b];
    };
    try {
      for (let kalan = 9 + zar(6); kalan > 0;) {
        const ad = ['say', 'bekler', 'bekler', 'azalt', 'bekleyeniAzalt', 'onay', 'ret', 'ret', 'ac', 'ac', 'tamir', 'tamir'][zar(12)]!, sira = zar(2);
        yapilan.push(`(${ad})`);
        const sonuc = await olaylar[ad]!(isler[sira]!);
        yapilan.pop();
        if (sonuc === null) continue;
        yapilan.push(['ac', 'tamir'].includes(ad) ? sonuc : `${'AB'[sira]!} ${sonuc}`);
        await denetle();
        kalan -= 1;
      }
      // Son uygunsuzluk lotu bütünüyle kapsar, sonra hepsi "Tamir" ile ve en çok adetle kapanır.
      const son = `orn-t38r-${tohum}-son`;
      await ac(son, ilk.parti);
      yapilan.push('hepsi tamir');
      for (const kimlik of [...acik, son]) await tamir(kimlik);
      assert.deepEqual(await denetle(), [topla((i) => i.saglam), topla((i) => i.bekleyen), topla((i) => i.ret), LOT - adimda(), 0, 0], 'uygunsuzluktan önceki hâl');
    } catch (h) {
      const beklenen = isler.map((i) => [i.saglam, i.bekleyen, i.ret]);
      throw new Error(`tohum ${tohum}: ${yapilan.join(', ')}; beklenen ${JSON.stringify(beklenen)}, adımda ${JSON.stringify(await lotun(ilk.parti))}, malzemede ${JSON.stringify(await ham(ilk.parti))}: ${h instanceof Error ? h.message : String(h)}`, { cause: h });
    }
  };

  for (let tohum = 1; tohum <= 16; tohum += 1) test(`T38 sıra ${tohum}: sonunda adımda sayılan kadar serbest, bekleyen ve reddedilen, geri kalanı serbest malzeme`, () => yurut(tohum));
});
