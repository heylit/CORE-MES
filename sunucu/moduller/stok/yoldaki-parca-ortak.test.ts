import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, test } from 'node:test';
import { kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5298: önceki adımın parçası (5 kg) son adımın istasyonuna gönderilmiş, teslim alınmadan sayılıyor. Sıra yazımı: harf partidir (bölünmemiş işte A).
// Yer: "AG2" partinin adıyla iki parça yollar, "AD2" onları depoya götürür; "L" bekleyen teslimlerin hepsini, "L1" yalnız birincisinden bir parçayı
// alır (kalanı yeniden yollanır), "X" hepsini iptal eder. "S" eski istasyondan bir parçayı stoktan siler, "AS" ayrılanıyla birlikte; "F" depoya sahipsiz
// bir parça koyar. "?" o andaki yeri okur: parça eski istasyonda, yenisinde ve depoda kaç adettir (ara).
// Sayım: "Ab" adımı başlatıp bir sağlam sayar, "A!" bunun reddini bekler, "Ao" ilk parçayı onaylar; "+1", "-1" sağlam, "+1h" hurda sayımı, "h" hatalı ayırma,
// "H", "K", "R" ona hurda, kabul, rework kararı (rework kolu da sayılır), "|" bitiş, "=2" son adımı (OP 40) iki sağlamla bitirir. "~" ile bağlı işler
// aynı anda yapılır. "A/1" A'dan OP 40'ta katılacak bir adetlik kol ayırır (sıradaki harf olur).
const ROTALAR = {
  dallı: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [20, 25] }],
  öncüllü: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }],
  düz: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }],
} satisfies Record<string, readonly DalAdimi[]>;
export type YoldaRotasi = keyof typeof ROTALAR;
const AYAR_YAZ = "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.terminal-malzeme-yok', $1, $2)";
type Yer = readonly [eski: number, yeni: number, depo: number];
// dort: rotada OP 40 da vardır. kol: B, OP 30'da ayrılıp OP 40'ta katılan koldur; adedi budur.
export interface YoldaSirasi { ad: string; partiler: number[]; dort?: true; kol?: number; sira: string; ara?: readonly Yer[]; son?: Yer; uyari?: RegExp; yazilmaz?: 'makine' | 'durdur' }

const IKI = { partiler: [2, 2] };
const TEK = { partiler: [3] };
export const PARTI_SIRALARI: readonly YoldaSirasi[] = [
  { ...IKI, ad: 'iki parti de yoldaki parçayı sayar', sira: 'AG2 BG2 Ab A+1 A| ? Bb B+1 B| ? L', ara: [[4, -2, 0], [4, -4, 0]] },
  { ...IKI, ad: 'biri hurda sayımıdır', sira: 'AG2 BG2 Ab A+1h A| ? Bb B+1 B| L', ara: [[4, -2, 0]] },
  { ...IKI, ad: 'hatalıya hurda kararı', sira: 'AG2 BG2 Ab Ah AH A| ? Bb B+1 B| L', ara: [[4, -2, 0]] },
  { ...IKI, ad: 'hatalıya kabul kararı', sira: 'AG2 BG2 Ab Ah AK A| ? Bb B+1 B| L', ara: [[4, -2, 0]] },
  { ...IKI, ad: 'bir partide hurda, ötekinde kabul kararı', sira: 'AG2 BG2 Ab Ah AH A| Bb Bh BK B| ? L', ara: [[4, -4, 0]] },
  { ...IKI, ad: 'karar teslimden sonra', sira: 'AG2 BG2 Ab Ah A| Bb B+1 B| L AH' },
  { ...IKI, ad: 'yalnız bir partinin parçası yolda', sira: 'AG2 Ab A+1 A| ? Bb B+1 B| ? L', ara: [[2, 0, 0], [2, -2, 0]] },
  { ...IKI, ad: 'parçanın biri gelmiş, biri yolda', sira: 'AG1 L AG1 BG2 Ab A+1 A| ? L Bb B+1 B|', ara: [[3, -1, 0]] },
  { ...IKI, ad: 'teslim iki kerede alınır', sira: 'AG2 BG2 Ab A+1 A| L1 ? Bb B+1 B| L', ara: [[3, -1, 0]] },
  { ...IKI, ad: 'sayım azaltılır, teslimden sonra yeniden sayılır', sira: 'AG2 BG2 Ab A+1 A-1 ? L ? A+1 A| Bb B+1 B|', ara: [[4, -1, 0], [0, 3, 0]] },
  { ...IKI, ad: 'parça depoya alınmış, sonra istasyona gelir', sira: 'AD2 BG2 Ab A+1 A| ? Bb B+1 B| L AG2 L', ara: [[2, -2, 2]] },
  { ...IKI, ad: 'teslim iptal edilip yeniden gönderilir', sira: 'AG2 BG2 Ab A+1 A| X ? AG2 BG2 Bb B+1 B| L', ara: [[4, -2, 0]] },
  { ...IKI, ad: 'makineden gelen sayım yazılmaz, teslimden sonra sayılır', sira: 'AG2 BG2 A! ? L A+1 Ao A+1 A| Bb B+1 B|', ara: [[4, 0, 0]], yazilmaz: 'makine' },
  { ...IKI, ad: 'ayar Durdur ise sayım yazılmaz', sira: 'AG2 BG2 A! ? L A+1 Ao A+1 A| Bb B+1 B|', ara: [[4, 0, 0]], yazilmaz: 'durdur' },
  { ...IKI, ad: 'iki partinin sayımı aynı anda', sira: 'AG2 BG2 Ab Bb A+1~B+1 A| B| ? L', ara: [[4, -4, 0]] },
  { ...IKI, ad: 'sayım ile teslim aynı anda', sira: 'AG2 BG2 Ab Bb A+1~L B+1 A| B|' },
  { ...IKI, dort: true, ad: 'iki parti iki adımı da teslimden önce sayar', sira: 'AG2 BG2 Ab A+1 A| Bb B+1 B| ? A=2 B=2 L', ara: [[4, -4, 0]] },
];
export const TEK_IS_SIRALARI: readonly YoldaSirasi[] = [
  { ...TEK, ad: 'hatalıya hurda kararı', sira: 'AG3 Ab Ah AH A+1 A| ? L', ara: [[3, -3, 0]] },
  { ...TEK, ad: 'hatalıya kabul kararı', sira: 'AG3 Ab Ah AK A+1 A| ? L', ara: [[3, -3, 0]] },
  { ...TEK, ad: "hatalının rework'ü yeni istasyonda sayılır", sira: 'AG3 Ab Ah AR A+1 A| ? L', ara: [[3, -3, 0]] },
  { ...TEK, ad: 'karar ile teslim aynı anda', sira: 'AG3 Ab Ah A+1 A| AH~L' },
  { partiler: [4], dort: true, kol: 2, ad: "OP 30'da ayrılan kol sayıp OP 40'ta katılır", sira: 'AG2 BG2 Bb B+1 B| ? Ab A+1 A| ? L A=4', ara: [[4, -2, 0], [4, -4, 0]] },
];
// Stoktan silinmiş parça bugünkü gibi kabul edilir: sayım durmaz, eksiye yazılmaz, uyarı yalnız onun içindir.
const DUSULMEDI = /^OP 20 parçasının 5 kg kadarı .* stokta bulunamadı; düşülmedi\.$/;
export const SILINMIS_SIRALARI: readonly YoldaSirasi[] = [
  { ...IKI, ad: 'bir parça silinmiş, biri yolda', sira: 'BG2 AG1 S Ab A+1 A| ? Bb B+1 B| L', ara: [[3, -1, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'kendi parçası silinmiş, kardeşinki yolda', sira: 'BG2 AS Ab A+1 A| ? Bb B+1 B| L', ara: [[2, 0, 0]], uyari: DUSULMEDI },
  { ...IKI, ad: 'kendi parçası silinmiş, depoda sahipsiz parça var', sira: 'BG2 AS F Ab A+1 A| ? Bb B+1 B| L', ara: [[2, 0, 1]], son: [0, 0, 1], uyari: DUSULMEDI },
  { partiler: [3, 2], dort: true, ad: 'kolu katılmış partide sayım geri alınır', sira: 'AG2 BG2 AS L A/1 Cb C| Ab A+1 ? A-1 ? A+1 A| Bb B+1 B| A=3 B=2', ara: [[0, 2, 0], [0, 3, 0]], uyari: DUSULMEDI },
  { partiler: [3, 2], dort: true, ad: 'hurda kararı verilmiş partide sayım geri alınır', sira: 'AG2 BG2 AS L Ab Ah AH A+1 ? A-1 ? A+1 A| Bb B+1 B| A=2 B=2', ara: [[0, 2, 0], [0, 3, 0]], uyari: DUSULMEDI },
  { partiler: [3, 1], ad: 'biri silinmiş, ikisi yolda, depoda sahipsiz parça var', sira: 'BG1 AG2 AS F Ab A+2 A| ? Bb B| L', ara: [[3, -2, 1]], son: [0, 0, 1], uyari: DUSULMEDI },
];

// describe içinde bir kez çağrılır; her dosya kendi veritabanıyla koşar.
export function yoldakiParcaDenemeleri(ad: string, rota: YoldaRotasi, siralar: readonly YoldaSirasi[]): void {
  const t = hataliElleOrtami(ad);
  before(() => t.kanalSec('terminal'));
  const istasyonAc = async (): Promise<{ istasyon: number; konum: number }> => {
    const s = t.o().sahip, kod = `YP-${randomUUID().slice(0, 8).toUpperCase()}`;
    const merkez = (await s.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $1) RETURNING id', [kod]))!.id;
    const istasyon = (await s.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $1, $2, 'talasli') RETURNING id", [kod, merkez]))!.id;
    const konum = (await s.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT min(id), $1, 'istasyon', $2 FROM stok_depo RETURNING id", [kod, istasyon]))!.id;
    await s.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [istasyon]);
    return { istasyon, konum };
  };
  // Depoya geleni gönderen değil karşı taraf alır.
  const gonderildi = async (yol: string, govde: unknown, kim: 'yonetici' | 'operator' = 'yonetici'): Promise<{ id: number; surum: number }> => {
    const c = await t.istek<{ teslim: { id: number; surum: number } }>(kim, 'POST', yol, govde);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.teslim;
  };
  const kos = async ({ partiler, dort, kol, sira, yazilmaz }: YoldaSirasi) => {
    const adet = partiler.reduce((a, b) => a + b, 0);
    const adimlar: DalAdimi[] = [...ROTALAR[rota], ...(dort === true ? [{ op: 40, ...(rota === 'düz' ? {} : { oncul: [30] }) }] : [])];
    const k = await t.kur({ adimlar: adimlar.map((a) => ({ ...a })), adet, stok: String(5 * adet) });
    await t.say(k.id, adet, 0, 10); await t.say(k.id, adet, 0, 20);
    if (rota === 'dallı') await t.say(k.id, adet, 0, 25);
    const statu = (await t.o().sahip.tek<{ s: number }>('SELECT max(statu_id) AS s FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [k.ham]))!.s;
    const isler = partiler.length > 1 ? await t.dagit(k.id, partiler)
      : [k.id, ...(kol === undefined ? [] : [await t.kolAyir(k.id, ROTALAR[rota].length, kol, 40)])];
    const yeni = await istasyonAc();
    const depo = (await t.o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), $1, 'depo_zemini' FROM stok_depo RETURNING id", [`YP-R-${String(k.id)}`]))!.id;
    // Her işin makinesi ayrıdır: aynı istasyonda birlikte açık durabilirler.
    const yerlestir = async (e: number): Promise<void> => {
      const makine = (await t.o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $1, $2) RETURNING id', [`YP-M-${String(e)}`, yeni.istasyon]))!.id;
      await t.o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [e, makine, yeni.istasyon]);
      await t.o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [e, yeni.istasyon]);
    };
    for (const e of isler) await yerlestir(e);
    const yolda: { id: number; surum: number; emir: number; adet: number }[] = [], hatalilar = new Map<number, Ayrilan>(), depoda = new Set<number>(), ara: Yer[] = [];
    const yolla = async (emir: number, n: number, kaynak: number, hedef: { konumId: number } | { istasyonId: number }, kim?: 'operator') => ({
      ...await gonderildi('/stok/teslimler/gonder', {
        malzemeId: k.ham, miktar: String(5 * n), statuId: statu, partiId: null, kaynak: { konumId: kaynak }, hedef, uretimEmriId: emir, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
      }, kim), emir, adet: n,
    });
    const al = async (g: (typeof yolda)[number], n = g.adet): Promise<void> => {
      await gonderildi(`/stok/teslimler/${String(g.id)}/teslim-al`, { surum: g.surum, alinan: String(5 * n), ...(n < g.adet ? { neden: 'ORN eksik geldi' } : {}) });
    };
    const sil = () => t.o().sahip.sorgu(
      'UPDATE stok_bakiye SET miktar = miktar - 5 WHERE id = (SELECT max(id) FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND konum_id = $3 AND miktar > 0)', [k.ham, statu, k.konum]);
    const reddedilir = async (e: number): Promise<void> => {
      if (yazilmaz === 'makine') t.kanalSec('ret'); else await t.o().sahip.sorgu(AYAR_YAZ, ['"durdur"', t.yonetici()]);
      try { await assert.rejects(t.basla(e, 30), /^UygulamaHatasi: Önceki adımın parçası .* bu istasyonda yetmiyor; 5 eksik\./); }
      finally { t.kanalSec('terminal'); await t.o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'"); }
    };
    const yer = async (): Promise<Yer> => {
      const s = new Map((await t.o().sahip.sorgu<{ k: number; m: number }>('SELECT konum_id AS k, sum(miktar)::float8 / 5 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 GROUP BY 1', [k.ham, statu])).map((x) => [x.k, x.m]));
      return [s.get(k.konum) ?? 0, s.get(yeni.konum) ?? 0, s.get(depo) ?? 0];
    };
    const yap = async (adim: string): Promise<void> => {
      if (adim === '?') { ara.push(await yer()); return; }
      if (adim === 'L') { for (const g of yolda.splice(0)) await al(g); return; }
      if (adim === 'L1') { const g = yolda.shift()!; await al(g, 1); if (g.adet > 1) yolda.push(await yolla(g.emir, g.adet - 1, k.konum, { istasyonId: yeni.istasyon })); return; }
      if (adim === 'X') { for (const g of yolda.splice(0)) await gonderildi(`/stok/teslimler/${String(g.id)}/iptal-et`, { surum: g.surum }); return; }
      if (adim === 'S') { await sil(); return; }
      if (adim === 'F') {
        await t.o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', 5, now())", [k.ham, depo, statu]);
        return;
      }
      const e = isler['ABC'.indexOf(adim[0]!)]!, is = adim.slice(1);
      if (is.startsWith('/')) { const yeniKol = await t.kolAyir(e, ROTALAR[rota].length, Number(is.slice(1)), 40); isler.push(yeniKol); await yerlestir(yeniKol); }
      else if (is === 'b') await t.basla(e, 30);
      else if (is === '!') await reddedilir(e);
      else if (is === 'o') await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay'));
      else if (is === 'S') {
        await sil();
        await t.o().sahip.sorgu('UPDATE stok_rezerve SET miktar = miktar - 5 WHERE malzeme_id = $1 AND statu_id = $2 AND uretim_emri_id = $3', [k.ham, statu, e]);
      }
      else if (is === '|') await t.bitir(e);
      else if (is.startsWith('=')) await t.say(e, Number(is.slice(1)), 0, 40);
      else if (is.startsWith('G')) { yolda.push(await yolla(e, Number(is.slice(1)), depoda.delete(e) ? depo : k.konum, { istasyonId: yeni.istasyon })); }
      else if (is.startsWith('D')) { await al(await yolla(e, Number(is.slice(1)), k.konum, { konumId: depo }, 'operator')); depoda.add(e); }
      else if (is === 'h') hatalilar.set(e, await t.hatali(e, 1));
      else if (/^[HKR]$/.test(is)) {
        const h = hatalilar.get(e)!;
        await t.karar(h, is === 'H' ? 'hurda' : is === 'K' ? 'kabul' : 'rework');
        if (is === 'R') { await t.makineVer(h.kol); await yerlestir(h.kol); await t.kalaniSay(h.kol, 1); }
      } else await t.sayimYaz(e, Number.parseInt(is, 10), is.endsWith('h') ? 'hurda' : 'saglam');
    };
    t.uyarilar.splice(0);
    for (const adim of sira.split(' ')) await Promise.all(adim.split('~').map(yap));
    // Dallı rotada öteki dalın parçası gelmiştir: her sırada kendi parçasından düşer.
    const ikinci = await t.o().sahip.sorgu('SELECT konum_id, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar <> 0', [k.ikinci]);
    const ayrilan = (await t.o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 / 5 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id = $2', [k.ham, statu]))!.m;
    const sonraki = await t.o().sahip.sorgu('SELECT statu_id, miktar FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id <> $2 AND miktar <> 0', [k.ham, statu]);
    return { ara, son: await yer(), ayrilan, ikinci, sonraki, kabulUyarilari: [...new Set(t.uyarilar.splice(0).flatMap((u) => u.split(/(?<=\.) (?=OP |Önceki )/)).filter((u) => u.includes('düşülmedi')))] };
  };
  for (const s of siralar) test(`${rota}: ${s.ad}`, async () => {
    const { ara, son, ayrilan, ikinci, sonraki, kabulUyarilari } = await kos(s);
    if (s.ara !== undefined) assert.deepEqual(ara, s.ara, 'arada parçanın yeri (eski istasyon, yeni istasyon, depo)');
    assert.deepEqual(son, s.son ?? [0, 0, 0], 'sonunda parça ve eksi kalmaz');
    assert.equal(ayrilan, 0, 'işe ayrılı parça kalmaz');
    assert.deepEqual(ikinci, [], 'öteki dalın parçası kalmaz');
    assert.deepEqual(sonraki, [], 'öteki hâllerde parça ve eksi kalmaz');
    if (s.uyari === undefined) assert.deepEqual(kabulUyarilari, [], 'duran parça için "düşülmedi" denmez');
    else { assert.equal(kabulUyarilari.length, 1, JSON.stringify(kabulUyarilari)); assert.match(kabulUyarilari[0]!, s.uyari); }
  });
}
