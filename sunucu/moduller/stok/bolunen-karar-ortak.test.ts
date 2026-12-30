import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emirBaslat, emirSayim, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { DUZ, gecKararOrtami, ONCULLU } from './gec-karar-ortak.test.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5508: malzemesi ya da ilk operasyonu bölünmeden önce işlenmiş işin partisinde ayrılan hatalı parça karar alır; şartlı parça üründe şartlıdır.
// Bölünmeden verilen malzemenin partide "yetmiyor" görünmesi (5500) ayrı kuraldır: sayımın bıraktığı artı ve eksi satır burada ölçülmez,
// her hâlin toplamı ve ürünün kalitesi ölçülür. Veriler uydurmadır.
export type Karar = 'kabul' | 'sartli_kabul' | 'rework' | 'hurda';
export const KARARLAR: readonly Karar[] = ['kabul', 'sartli_kabul', 'rework', 'hurda'];
export type Bolme = 'dağıt' | 'ikiye böl';
export function bolunenKararOrtami(sema: string, lotlu: boolean) {
  const t = gecKararOrtami(sema, lotlu);
  // Partideki 5 parça ile kalan 4 parçayı ayırır. sira: ikiye bölmede kolun başladığı operasyon.
  const bol = async (x: Is, bolme: Bolme, sira: number): Promise<{ parti: number; oteki: number }> => {
    if (bolme === 'ikiye böl') return { parti: await t.kolAyir(x.id, sira, 5, 40), oteki: x.id };
    const [parti, oteki] = await t.dagit(x.id, [5, 4]);
    return { parti: parti!, oteki: oteki! };
  };
  const kararVer = (h: Ayrilan, karar: Karar | 'red', ek: { adet: number; beklenenAdet: number } | object = {}) =>
    t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.kayit, { karar, not: 'ORN not', ncrKimlik: null, ...ek }));
  // İşin parçaları: hâl (operasyon no, ham, ürün) ve kalite başına parça adedi.
  const parcalar = async (x: Is): Promise<Record<string, number>> => Object.fromEntries((await t.o().sahip.sorgu<{ k: string; m: number }>(
    `SELECT CASE WHEN b.malzeme_id <> $1 THEN 'ürün' ELSE COALESCE('OP' || right(s.kaynak_adim, 2), 'ham') END || ' ' || b.kalite_durumu AS k,
            (sum(b.miktar) / CASE WHEN b.malzeme_id = $1 THEN 5 ELSE 1 END)::float8 AS m
       FROM stok_bakiye b LEFT JOIN recete_rota_statu s ON s.id = b.statu_id
      WHERE b.malzeme_id IN ($1, (SELECT malzeme_no FROM uretim_emri WHERE id = $2)) GROUP BY b.malzeme_id, s.kaynak_adim, b.kalite_durumu HAVING sum(b.miktar) <> 0`,
    [x.ham, x.id])).map((r) => [r.k, r.m]));
  // İlk operasyon ana işte sayılır, iş dağıtılır, partinin ikinci operasyonunda hatalılar ayrılır.
  const dagitilmis = async (...hatalilar: number[]) => {
    const x = await t.isAc(DUZ, 'ret');
    await t.say(x.id, 10, 9);
    const p = await bol(x, 'dağıt', 2);
    return { x, ...p, h: await t.hataliylaBitir(p.parti, 5 - hatalilar.reduce((n, m) => n + m, 0), ...hatalilar) };
  };
  // İşin önünde duran her lotun kartı ayrı okutulur; lotun önceki operasyondan çıkmış bütün parçası sayılır (5500).
  const kartlarlaSay = async (x: Is, e: number, op: number): Promise<void> => {
    const lotlar = await t.o().sahip.sorgu<{ kart: number; adet: number }>(
      `SELECT p.refakat_partisi_id::int AS kart, (sum(b.miktar) / 5)::float8 AS adet FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN recete_rota_statu s ON s.id = b.statu_id
        WHERE b.malzeme_id = $1 AND s.kaynak_adim LIKE '%' || $2 AND b.miktar > 0 GROUP BY p.refakat_partisi_id ORDER BY 1`, [x.ham, String(op - 10)]);
    await t.makineVer(e);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), e));
    for (const [i, { kart, adet }] of lotlar.entries()) {
      const say = (n: number) => t.yolla((db) => emirSayim(db, t.kim('operator'), e, { tur: 'saglam', adet: n, refakatPartisiId: kart }));
      if (i > 0) { await say(adet); continue; }
      await say(1);
      await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay'));
      if (adet > 1) await say(adet - 1);
    }
    await t.bitir(e);
  };
  return { ...t, bol, kararVer, parcalar, dagitilmis, kartlarlaSay };
}

// Rotalar ayrı dosyada koşar: hepsi bir arada yavaş makinede dosyanın süre sınırını aşıyor.
const HALLER = { düz: [[DUZ, 'dağıt'], [DUZ, 'ikiye böl']], öncüllü: [[ONCULLU, 'dağıt']] } as const;
export function bolunenKararDenemeleri(sema: string, lotlu: boolean, rota: keyof typeof HALLER): void {
  const t = bolunenKararOrtami(sema, lotlu);
  const { bol, parcalar } = t;
  const kur = async (r: Rota, bolme: Bolme, once: 'sayılmış' | 'verilmiş', kanal: 'ret' | 'terminal') => {
    const x = await t.isAc(r, 'ret');
    if (once === 'sayılmış') await t.say(x.id, 10, 9);
    const p = await bol(x, bolme, once === 'sayılmış' ? 2 : 1);
    t.kanalSec(kanal);
    return { x, ...p };
  };

  for (const [r, bolme] of HALLER[rota]) for (const k of KARARLAR) {
    test(`${r.ad} rota, ${bolme}, ilk operasyon bölünmeden sayılmış, terminal dışı: ${k} alır, parça kararın kalitesindedir`, async () => {
      const { x, parti } = await kur(r, bolme, 'sayılmış', 'ret');
      const [h] = await t.hataliylaBitir(parti, 4, 1);
      assert.deepEqual(await parcalar(x), lotlu ? { 'OP10 serbest': 4, 'OP10 karar_bekliyor': 1, 'OP20 serbest': 4 } : { 'OP10 serbest': 5, 'OP20 serbest': 4 });
      await t.karar(h!, k);
      const sonra = await parcalar(x);
      const toplam = Object.values(sonra).reduce((n, m) => n + m, 0);
      assert.equal(toplam, k === 'hurda' ? 8 : 9, JSON.stringify(sonra));
      assert.equal(sonra['OP10 karar_bekliyor'], undefined);
      if (lotlu) assert.equal(sonra['OP20 sartli'], k === 'sartli_kabul' ? 1 : undefined, JSON.stringify(sonra));
    });
    test(`${r.ad} rota, ${bolme}, malzeme bölünmeden verilmiş, terminal: ${k} alır, iş biter`, async () => {
      const { x, parti, oteki } = await kur(r, bolme, 'verilmiş', 'terminal');
      await t.say(parti, 10, 5);
      const [h] = await t.hataliylaBitir(parti, 4, 1);
      await t.karar(h!, k);
      if (k === 'rework') await t.kalaniSay(h!.kol, 1);
      await t.kalaniSay(parti, k === 'hurda' ? 4 : 5);
      // İkiye bölünen kol son operasyonda ana işe katılır.
      if (bolme === 'ikiye böl') for (const op of [10, 20, 30]) await t.say(oteki, op, 4);
      // Katılan partinin lotu ayrı kalır: son operasyonda iki kart okutulur.
      if (lotlu && bolme === 'ikiye böl') await t.kartlarlaSay(x, oteki, 40);
      else await t.kalaniSay(oteki, bolme === 'dağıt' ? 4 : k === 'hurda' ? 8 : 9);
      const son = await parcalar(x);
      const { 'ürün serbest': serbest = 0, 'ürün sartli': sartli = 0, ...artik } = son;
      assert.deepEqual(artik, {}, 'her hâlin toplamı sıfırdır');
      assert.equal(serbest + sartli, k === 'hurda' ? 8 : 9);
      if (k !== 'sartli_kabul') assert.equal(sartli, 0);
      else if (lotlu) assert.ok(bolme === 'dağıt' ? sartli === 1 : sartli >= 1, JSON.stringify(son));
    });
  }
}
