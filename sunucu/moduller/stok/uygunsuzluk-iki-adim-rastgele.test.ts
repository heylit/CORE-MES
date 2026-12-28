import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { uygunsuzlukKarariOrtami } from './uygunsuzluk-karari-ortak.test.ts';

// 5383 T38, T40: iki adımlı işte sayım, azaltma, teslim, ilk parça kararı, uygunsuzluk açma ve kapatma rastgele sırayla. Beklenen denemenin kendi
// sayaçlarındandır. Tohumların çoğu, kodlarken bir hatayı bulan sıradır.
describe('İki adımlı işte uygunsuzluk, sayım ve karar rastgele sırayla (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { ac, adimaBasla, adimaSay, alindi, basla, baslayan, bekler, bitir, denge, dus, emirAc, gonder, ham, ilkParca, isEmriNo, lotun, o, say, sayim, sorulan, statu, tamir, yeniFreze, yer } = uygunsuzlukKarariOrtami('uygunsuzluk_iki_adim');

  const LOT = 40, EN_COK = 28;
  type Zar = (n: number) => number;
  // Yapılamayan olay boş döner, yerine başkası seçilir.
  type Olay = () => Promise<string | null>;
  interface Sira { e: Emir; olaylar: Record<string, Olay>; denetle: () => Promise<void>; onceki: () => number[]; duran: () => Promise<number[]> }
  const topla = (l: readonly number[]): number => l.reduce((t, m) => t + m, 0);
  // Miktarlar kalite başınadır: serbest, bekleyen, red.
  const hepsi = async (e: Emir): Promise<{ on: number[]; yirmi: number[]; malzeme: number[] }> => ({ on: await lotun(e.parti), yirmi: await lotun(e.parti, 20), malzeme: await ham(e.parti) });

  const yurut = async (ad: string, tohum: number, secilen: readonly string[], kur: (zar: Zar) => Promise<Sira>): Promise<void> => {
    let x = tohum * 7919;
    const zar: Zar = (n) => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return Math.floor((x / 2147483648) * n); };
    await yeniFreze();
    const { e, olaylar, denetle, onceki, duran } = await kur(zar);
    const acik: string[] = [], yapilan: string[] = [];
    const uygunsuzluk: Record<string, Olay> = {
      ac: async () => {
        const { on, yirmi, malzeme } = await hepsi(e), alinabilir = topla([on, yirmi, malzeme].map(([serbest, bekleyen]) => serbest! + bekleyen!));
        if (acik.length >= 2 || alinabilir === 0) return null;
        const kimlik = `orn-${ad}-${tohum}-${yapilan.length}`, adet = zar(2) === 0 ? undefined : 1 + zar(alinabilir);
        await ac(kimlik, e.parti, adet);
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
    let siradaki = '';
    const denetim = async (): Promise<void> => {
      assert.equal(topla(Object.values(await hepsi(e)).flat()), LOT, 'lotun toplamı');
      await denetle();
      await denge();
    };
    try {
      for (let kalan = 10 + zar(6), deneme = 0; kalan > 0 && deneme < 200; deneme += 1) {
        siradaki = secilen[zar(secilen.length)]!;
        const yapildi = await (olaylar[siradaki] ?? uygunsuzluk[siradaki])!();
        if (yapildi === null) continue;
        yapilan.push(yapildi);
        await denetim();
        kalan -= 1;
      }
      // Son uygunsuzluk lotu bütünüyle kapsar, sonra hepsi "Tamir" ile ve en çok adetle kapanır.
      siradaki = 'hepsi tamir';
      const son = `orn-${ad}-${tohum}-son`;
      await ac(son, e.parti);
      for (const kimlik of [...acik, son]) await tamir(kimlik);
      await denetim();
      assert.deepEqual(await duran(), onceki(), 'uygunsuzluktan önceki hâl');
    } catch (h) {
      throw new Error(`tohum ${tohum}: ${yapilan.join(', ')} (${siradaki}); beklenen ${JSON.stringify(onceki())}, duran ${JSON.stringify(await hepsi(e))}: ${h instanceof Error ? h.message : String(h)}`, { cause: h });
    }
  };

  // OP 10 bitmiş; OP 20 parçayı önceki istasyondan alıp sayar, sayısı azalan parça OP 20'nin yerinde kalır. Karar OP 20'nindir.
  const op20 = async (zar: Zar): Promise<Sira> => {
    const e = await emirAc(35, { oncekiIstasyondan: true });
    await basla(e.id); await say(e.id, EN_COK); await bitir(e.id); await basla(e.id);
    const is20 = await isEmriNo(e.id, 20);
    let saglam = 0, bekleyen = 0, ret = 0;
    const sayilan = (): number => saglam + bekleyen + ret;
    // Önceki istasyondaki kırmızı parça alınmaz.
    const alinir = async (n: number): Promise<boolean> => sayilan() + n <= 20 && n <= (await o().vt.tek<{ m: number }>(
      `SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE parti_id = $1 AND statu_id = $2 AND (kalite_durumu = 'serbest' OR konum_id <> $3)`, [e.parti, statu.get(10), e.ist.konum]))!.m;
    return {
      e, onceki: () => [saglam, bekleyen, ret, EN_COK - sayilan(), 0, 0, LOT - EN_COK, 0, 0],
      duran: async () => { const { on, yirmi, malzeme } = await hepsi(e); return [...yirmi, ...on, ...malzeme]; },
      olaylar: {
        say: async () => { const n = 1 + zar(4); if (!(await alinir(n))) return null; await say(e.id, n); saglam += n; return `say ${n}`; },
        bekler: async () => { const n = 1 + zar(4); if (!(await alinir(n))) return null; await bekler(e, n); bekleyen += n; return `bekler ${n}`; },
        azalt: async () => { if (saglam === 0) return null; const n = 1 + zar(saglam); await dus(e.id, n); saglam -= n; return `azalt ${n}`; },
        bekleyeniAzalt: async () => { if (bekleyen === 0) return null; const n = 1 + zar(bekleyen); await bekler(e, -n); bekleyen -= n; return `bekleyeni azalt ${n}`; },
        onay: async () => { if (bekleyen === 0) return null; await ilkParca(e, 'onay', is20); saglam += bekleyen; bekleyen = 0; return 'onay'; },
        ret: async () => { if (bekleyen === 0) return null; await ilkParca(e, 'ret', is20); ret += bekleyen; bekleyen = 0; return 'ret'; },
      },
      denetle: async () => {
        const { on, yirmi, malzeme } = await hepsi(e);
        assert.deepEqual(await sayim(e, 20), [saglam, bekleyen, 0, ret, 0], 'sayaç');
        assert.deepEqual([topla(yirmi), topla(on), topla(malzeme)], [sayilan(), EN_COK - sayilan(), LOT - EN_COK], 'adımlarda ve malzemede duran');
        assert.ok(yirmi[0]! <= saglam && yirmi[1]! <= bekleyen && yirmi[2]! >= ret, 'reddedilmiş ya da bekleyen parça serbest');
      },
    };
  };

  // İki adım birden sürüyor; OP 10'un parçası kararını beklerken de teslim edilip OP 20'de sayılır. Karar OP 10'undur, OP 20'ye geçmiş parçaya işlenmez.
  const ayniAnda = async (zar: Zar): Promise<Sira> => {
    const e = await baslayan(), is10 = await isEmriNo(e.id, 10);
    let saglam = 2, bekleyen = 0, ret = 0, yirmide = 0;
    const sayilan = (): number => saglam + bekleyen + ret;
    const duranlar = (konumId: number) => o().vt.sorgu<{ kaliteDurumu: 'serbest' | 'karar_bekliyor' | 'red'; miktar: number }>(
      'SELECT kalite_durumu AS "kaliteDurumu", sum(miktar)::float AS miktar FROM stok_bakiye WHERE parti_id = $1 AND statu_id = $2 AND konum_id = $3 AND miktar > 0 GROUP BY 1 ORDER BY 1', [e.parti, statu.get(10), konumId]);
    await adimaSay(e, 10, saglam);
    await alindi(await gonder(e, saglam), saglam);
    await adimaBasla(e, 20);
    return {
      e, onceki: () => [saglam, bekleyen, ret, LOT - sayilan(), 0, 0],
      duran: async () => { const { on, yirmi, malzeme } = await hepsi(e); return [...on.map((m, i) => m + yirmi[i]!), ...malzeme]; },
      olaylar: {
        say: async () => { const n = 1 + zar(3); if (sayilan() + n > EN_COK) return null; await adimaSay(e, 10, n); saglam += n; return `say ${n}`; },
        bekler: async () => { const n = 1 + zar(4); if (sayilan() + n > EN_COK) return null; await adimaSay(e, 10, n, true); bekleyen += n; return `bekler ${n}`; },
        teslim: async () => {
          const l = await duranlar(e.ist.konum);
          if (l.length === 0) return null;
          const { kaliteDurumu, miktar } = l[zar(l.length)]!, n = 1 + zar(miktar);
          await alindi(await gonder(e, n, { kaliteDurumu }), n);
          return `teslim ${n} ${kaliteDurumu}`;
        },
        say20: async () => { const m = topla((await duranlar(yer.freze.konum)).map((d) => d.miktar)); if (m === 0) return null; const n = 1 + zar(m); await adimaSay(e, 20, n); yirmide += n; return `OP 20 say ${n}`; },
        azalt20: async () => { if (yirmide < 2) return null; const n = 1 + zar(yirmide - 1); await adimaSay(e, 20, -n); yirmide -= n; return `OP 20 azalt ${n}`; },
        onay: async () => { if (bekleyen === 0) return null; await ilkParca(e, 'onay', is10); saglam += bekleyen; bekleyen = 0; return 'onay'; },
        ret: async () => { if (bekleyen === 0) return null; await ilkParca(e, 'ret', is10); ret += bekleyen; bekleyen = 0; return 'ret'; },
      },
      denetle: async () => {
        const { on, yirmi, malzeme } = await hepsi(e);
        assert.deepEqual([await sayim(e), await sayim(e, 20)], [[saglam, bekleyen, 0, ret, 0], [yirmide, 0, 0, 0, 0]], 'sayaç');
        assert.deepEqual([topla(yirmi), topla(on), topla(malzeme)], [yirmide, sayilan() - yirmide, LOT - sayilan()], 'adımlarda ve malzemede duran');
        assert.ok(on[0]! + yirmi[0]! <= saglam, 'reddedilmiş ya da bekleyen parça serbest');
      },
    };
  };

  for (const tohum of [1, 26, 29, 31, 51]) {
    test(`T38 OP 20 sıra ${tohum}: OP 20'de sayılan kadar serbest, bekleyen ve reddedilen, geri kalanı önceki hâlinde`, () =>
      yurut('op20', tohum, ['say', 'bekler', 'bekler', 'azalt', 'bekleyeniAzalt', 'onay', 'ret', 'ret', 'ac', 'ac', 'tamir', 'tamir'], op20));
  }
  for (const tohum of [1, 2, 136, 215, 222, 315]) {
    test(`T40 iki adım aynı anda, sıra ${tohum}: iki adımda duran, OP 10'un sağlam, bekleyen ve reddedilen sayısı kadardır`, () =>
      yurut('ikisi', tohum, ['say', 'bekler', 'bekler', 'teslim', 'teslim', 'teslim', 'say20', 'say20', 'say20', 'azalt20', 'onay', 'ret', 'ret', 'ac', 'ac', 'tamir', 'tamir'], ayniAnda));
  }
});
