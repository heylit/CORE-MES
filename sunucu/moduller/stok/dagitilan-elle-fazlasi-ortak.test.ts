import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5274: malzemesi elle verilmiş ve partilere dağıtılmış işte hatalı parça ayrılır, fazla sağlam yazılıp geri alınır. Sıra yazımı: harf partidir;
// "+1" ve "-1" sağlam, "+1h" ve "-1h" hurda sayımı; "h" bir, "h2" iki parça hatalı ayırma; "H1", "K1", "R1" partinin birinci hatalısına hurda, kabul,
// rework, "H1:1" yalnız bir parçasına; "X1" o kaydın iptali, "T1" rework'ünün bitmesi; "V5" partiye elle 5 kg daha verme, "I" onu geri alma; "|" adımın bitişi; "~" ile
// bağlı iki iş aynı anda yapılır. "?" o anda partilerin son adıma gelen ayrılı parçasını okur (ayrilan), "Ab" partinin önceki adımını o anda yapıp bu adımı başlatır.
// "G2" partinin iki parçasını yeni istasyonuna gönderir, "L" gönderileni teslim alır.
const ROTALAR = {
  dallı: [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [20, 25] }],
  öncüllü: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20], ikinci: '2' }],
  düz: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30, ikinci: '2' }],
} satisfies Record<string, readonly DalAdimi[]>;
export type DagitimRotasi = keyof typeof ROTALAR;
// tasinan: son adımı başka istasyonda olan partiler (ayriIstasyon: hepsi); baskaIs: önceki istasyonda duran, başka işin aynı parçası (kg).
// elle verilmezse malzemenin hepsi sayımla düşer. onceki: partinin önceki adımda yaptığı (null: sıradaki "b"ye kadar yapmamıştır).
export interface DagitimSirasi { ad: string; elle?: string; partiler: number[]; sira: string; op?: 20 | 30; birim?: string; ham?: number; parca?: number[]; ayriIstasyon?: true; tasinan?: number[]; baskaIs?: number; onceki?: (number | null)[]; ayrilan?: number[][] }

const BIR_FAZLA = { elle: '5', partiler: [2, 2] };
export const SIRALAR: readonly DagitimSirasi[] = [
  { ...BIR_FAZLA, ad: 'fazla geri alınır, öteki parti sayar, sonra hurda', sira: 'Ah A+1 A-1 B+1 AH1 A| B|' },
  { ...BIR_FAZLA, ad: 'öteki parti önce saymıştır, sonra hurda', sira: 'B+1 Ah A+1 A-1 AH1 A| B|' },
  { ...BIR_FAZLA, ad: 'öteki partinin sayımı da geri alınıp yeniden yazılır', sira: 'Ah A+1 A-1 B+1 B-1 B+1 AH1 A| B|' },
  { ...BIR_FAZLA, ad: 'iki partide de hurda', sira: 'Ah A+1 A-1 B+1 AH1 B-1 B+1 B-1 Bh B+1 B-1 BH1 A| B|' },
  { ad: 'hurda elle verilenin kalanını kullanmışken fazla geri alınır', elle: '10', partiler: [3, 2], sira: 'Ah B+1 A+1 B-1 B+1 B-1 AH1 Bh A+1 B+1 BK1 A-1 B-1 A| B|' },
  { ad: 'iki partide üç hatalı, iki fazla', elle: '10', partiler: [3, 3], sira: 'Ah Bh Ah BH1 B+1 A+1 B+1 A-1 B-1 AH1 AK2 A| B|' },
  { ad: 'iki partide üç hatalı, üçü de kabul', elle: '10', partiler: [3, 3], sira: 'B+1 A+1 A+1 A-1 B-1 Ah Bh AK1 Bh A+1 A-1 B+1 BK1 B-1 BK2 A| B|' },
  { ad: 'fazla hurda sayımıdır', elle: '10', partiler: [3, 2], sira: 'Ah B+1 A+1 B-1 AH1 B+1 A+1h A-1h A| B|' },
  ...['5', '7'].map((elle) => ({ ad: `elle verilen ${elle} kg, ikisi de fazla sayar; hurda kararı kardeşin geri almasından önce`, elle, partiler: [2, 3], sira: 'A+1 A+1 B+2 B+1 A-1 A-1 Ah AH1 B-1 A| B|' })),
];

const ELLESI_KULLANILMIS = 'Ah B+1 A+1 B-1 B+1 B-1 AH1 Bh A+1 B+1 BK1 A-1 B-1 A| B|';
export const MIKTAR_SIRALARI: readonly DagitimSirasi[] = [
  ...['5', '15', '25'].map((elle) => ({ ad: `elle verilen ${elle} kg`, elle, partiler: [3, 2], sira: ELLESI_KULLANILMIS })),
  { ad: 'ara adımda', elle: '10', partiler: [3, 2], sira: ELLESI_KULLANILMIS, op: 20 },
  { ...BIR_FAZLA, ad: 'ara adımda, öteki parti araya sayar', sira: 'Ah A+1 A-1 B+1 AH1 A| B|', op: 20 },
  { ad: 'fazla iki kez yazılıp iki kez geri alınır', elle: '10', partiler: [3, 2], sira: 'Ah B+1 A+1 B-1 B+1 B-1 AH1 Bh A+1 B+1 BK1 A-1 B-1 A+1 A-1 B+1 B-1 A| B|' },
  { ad: 'iki fazladan biri karardan önce, biri sonra geri alınır', elle: '10', partiler: [3, 2], sira: 'Ah B+1 A+1 A+2 A-1 AH1 A-1 A| B|' },
  { ad: 'iki fazladan biri geri alınmaz: yalnız onun parçası eksidedir', elle: '10', partiler: [3, 2], sira: 'Ah B+1 A+1 AH1 A+1 A+1 A-1 A| B|', parca: [-5] },
];
// 5300: iki partinin de kararı beklenen hatalısı varken biri fazla sayıp geri alır.
export const DALIN_ICI: readonly DagitimSirasi[] = ['H', 'K'].map((k) => ({
  ad: `dalın içindeki adımda iki partide hatalı, fazla geri alınır, kararlar ${k}`, partiler: [3, 2], sira: `Bh B+1 Ah A${k}1 A+1 B-1 B${k}1 A| B|`, op: 20,
}));
// Kırıntı (binde bir) da kalmaz: aynı sayım başka sırada başka yuvarlanır.
export const KESIR_SIRALARI: readonly DagitimSirasi[] = [
  { ad: 'parça 1,6666 kg', elle: '3', partiler: [3, 2], sira: ELLESI_KULLANILMIS, birim: '1.6666' },
  { ad: 'parça 0,3334 kg', elle: '0.5', partiler: [3, 2], sira: ELLESI_KULLANILMIS, birim: '0.3334' },
  { ad: 'karardan sonra fazla iki kez yazılıp geri alınır', elle: '2', partiler: [3, 3], sira: 'B+1 A+1 A+1 Bh BH1 B+1 B-1 A-1 Ah B+1 B-1 B+1 AH1 A+1 A-1 B-1 A| B|', birim: '1.6666' },
  { ad: "rework'ten sonra yeni hatalı ve fazla", elle: '0.667', partiler: [3, 2], sira: 'Ah AR1 AT1 B+1 Ah A+1 A+1 B+1 B-1 A-1 AH2 A-1 A| B|', birim: '0.3334' },
  { ad: "rework'ten sonra iki fazla, üç kez geri alınır", elle: '1.333', partiler: [3, 1], sira: 'Ah A+1 AR1 AT1 A+1 A-1 A+1 A+1 A-1 A+1 A-1 A-1 A| B|', birim: '1.6666' },
  { ad: 'elle verilen işin yarısı, fazla üç kez geri alınır', elle: '5.333', partiler: [1, 3], sira: 'Bh BR1 BT1 B+1 B+1 B+1 B-1 B+1 B-1 B-1 B+1 B-1 B+1 B+1 B-1 B-1 A| B|', birim: '1.6666' },
  { ad: 'öteki parti elle verilen payını hiç kullanmamıştır', elle: '1.089', partiler: [4, 3], sira: 'Bh A+1 Ah B+1 B+1 B-1 B+1 Ah AR2 AT2 AH1 B-1 B+1 BK1 B-1 A| B|', birim: '0.7777' },
];
export const KARAR_SIRALARI: readonly DagitimSirasi[] = [
  { ad: 'iki parçalı hatalı kaydın önce birine, sonra ötekine karar verilir', elle: '10', partiler: [4, 2], sira: 'Ah2 B+1 A+1 A+1 AH1:1 A-1 AK1 A+1 A-1 A| B|' },
  { ad: 'karar verilmeden hatalı kaydı iptal edilir', elle: '10', partiler: [3, 2], sira: 'A+1 Ah B+1 A+1 AX1 A+1 A-1 A| B|' },
  { ad: 'karardan sonra elle 5 kg daha verilir', elle: '10', partiler: [3, 2], sira: 'Ah B+1 A+1 A+1 AH1 AV5 A-1 A| B|', ham: 5 },
  { ad: 'karardan sonra verilen elle 5 kg geri alınır', elle: '10', partiler: [3, 2], sira: 'Ah B+1 A+1 A+1 AV5 AH1 AI A-1 A| B|' },
  { ad: 'üç parti, hatalı yalnız birinde', elle: '10', partiler: [3, 2, 1], sira: 'Ah B+1 A+1 AH1 A+1 A-1 A| B| C|' },
  { ad: "bir hatalı hurda, biri rework'e gider", elle: '10', partiler: [4, 2], sira: 'A+1 Ah Ah AH1 AR2 A+1 A-1 B+1 A| B|' },
  { ad: "rework'ü bitip işe katılmış parçadan sonra fazla geri alınır", elle: '10', partiler: [4, 2], sira: 'A+1 Ah Ah B+1 AH1 AR2 AT2 A+1 A-1 A| B|' },
  { ad: 'karar ile geri alma aynı anda', elle: '10', partiler: [3, 2], sira: 'Ah B+1 A+1 A+1 A-1~AH1 A| B|' },
  { ad: 'geri alma ile karar aynı anda', elle: '10', partiler: [3, 2], sira: 'Ah B+1 A+1 A+1 AH1~A-1 A| B|' },
  { ad: 'aynı partide iki karar aynı anda', elle: '10', partiler: [3, 2], sira: 'Ah Ah B+1 A+1 AH1~AK2 A-1 A| B|' },
  { ad: 'bir partide karar, ötekinde sayım aynı anda', elle: '10', partiler: [3, 2], sira: 'Ah A+1 A+1 A-1 AH1~B+1 A| B|' },
];

// describe içinde bir kez çağrılır; her dosya kendi veritabanıyla koşar.
export function dagitimFazlasiDenemeleri(ad: string, rota: DagitimRotasi, siralar: readonly DagitimSirasi[] = SIRALAR) {
  const t = hataliElleOrtami(ad);
  before(() => t.kanalSec('terminal'));
  const say = async (e: number, n: number, op: number): Promise<void> => { await t.basla(e, op); if (n > 1) await t.sayimYaz(e, n - 1); await t.bitir(e); };
  const yaz = async (yol: string, kim: 'yonetici' | 'operator' = 'yonetici'): Promise<void> => { const c = await t.istek(kim, 'POST', yol, {}); assert.equal(c.durum, 200, JSON.stringify(c.govde)); };
  const kos = async ({ elle, partiler, sira, op = 30, birim = '5', onceki = partiler, ayriIstasyon, tasinan, baskaIs = 0 }: DagitimSirasi): Promise<{ ham: number; parca: number[]; ayrilan: number; ayrilanlar: number[][] }> => {
    const adet = partiler.reduce((a, b) => a + b, 0);
    const adimlar: DalAdimi[] = ROTALAR[rota].map((a) => ('ham' in a ? { ...a, ham: birim } : { ...a }));
    // Hammaddenin 10 kg'ı işe fazladır: sonunda yalnız o kalır.
    const k = await t.kur({ adimlar, adet, stok: String(Number(birim) * adet + 10) });
    if (elle !== undefined) await t.verildi(k, elle);
    await t.say(k.id, adet, 0, 10);
    const isler = await t.dagit(k.id, partiler);
    const kalan = [...partiler], hatalilar: (Ayrilan & { adet: number })[][] = partiler.map(() => []), reworkler: Ayrilan[] = [], ekVerilen: number[] = [];
    if (op === 30) for (const [i, e] of isler.entries()) if (typeof onceki[i] === 'number') await say(e, onceki[i], 20);
    if (rota === 'dallı' && op === 30) for (const [i, e] of isler.entries()) await say(e, partiler[i]!, 25);
    for (const [i, e] of isler.entries()) if (ayriIstasyon === true || tasinan?.includes(i) === true) await t.baskaIstasyona(e);
    const parcaninHali = async (): Promise<number> => (await t.o().sahip.tek<{ id: number }>('SELECT max(statu_id) AS id FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [k.ham]))!.id;
    if (baskaIs > 0) await t.o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + $3 WHERE malzeme_id = $1 AND statu_id = $2 AND konum_id = $4', [k.ham, await parcaninHali(), baskaIs, k.konum]);
    const yoldakiler: { id: number; surum: number; miktar: string }[] = [];
    const teslimEt = async (yol: string, govde: object): Promise<{ teslim: { id: number; surum: number } }> => {
      const c = await t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', `/stok/teslimler/${yol}`, govde);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde;
    };
    const gonder = async (e: number, adet: number): Promise<void> => {
      const { ist } = (await t.o().sahip.tek<{ ist: number }>('SELECT istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!;
      const miktar = String(Number(birim) * adet);
      const { teslim } = await teslimEt('gonder', { malzemeId: k.ham, miktar, statuId: await parcaninHali(), partiId: null, kaynak: { konumId: k.konum }, hedef: { istasyonId: ist }, uretimEmriId: e, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
      yoldakiler.push({ ...teslim, miktar });
    };
    const ayrilanlar: number[][] = [], parcaAyrilani = async (e: number): Promise<number> => (await t.o().sahip.tek<{ m: number }>(
      'SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id = (SELECT max(hedef_statu_id) FROM stok_hareketi WHERE malzeme_id = $1) AND uretim_emri_id = $2', [k.ham, e]))!.m;
    for (const [i, e] of isler.entries()) if (onceki[i] !== null) await t.basla(e, op);
    const yap = async (adim: string): Promise<void> => {
      if (adim === '?') { ayrilanlar.push(await Promise.all(isler.map(parcaAyrilani))); return; }
      const i = 'ABC'.indexOf(adim[0]!), e = isler[i]!, is = adim.slice(1);
      const h = hatalilar[i]![Number(is[1]) - 1];
      if (is === '|') await t.bitir(e);
      else if (is === 'b') { await say(e, partiler[i]!, 20); await t.basla(e, op); }
      else if (is === 'h' || is === 'h2') { const n = is === 'h' ? 1 : 2; hatalilar[i]!.push({ ...await t.hatali(e, n), adet: n }); }
      else if (is.startsWith('G')) await gonder(e, Number(is.slice(1)));
      else if (is === 'L') { const y = yoldakiler.shift()!; await teslimEt(`${String(y.id)}/teslim-al`, { surum: y.surum, alinan: y.miktar }); }
      else if (is.startsWith('V')) ekVerilen.push(await t.verildi(k, is.slice(1), e));
      else if (is === 'I') await yaz(`/stok/hareketler/${String(ekVerilen.pop()!)}/geri-al`);
      else if (h !== undefined && is.startsWith('X')) await yaz(`/uretim-emirleri/${String(e)}/hatali-kayitlari/${String(h.kayit)}/iptal`, 'operator');
      else if (h !== undefined && is.startsWith('T')) { await t.kalaniSay(h.kol, 1); reworkler.splice(reworkler.indexOf(h), 1); }
      else if (h !== undefined && /^[HKR]/.test(is)) {
        const karar = is.startsWith('H') ? 'hurda' : is.startsWith('K') ? 'kabul' : 'rework', adet = Number(is.split(':')[1] ?? h.adet);
        if (karar === 'hurda') kalan[i]! -= adet;
        if (karar === 'rework') reworkler.push(h);
        await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.kayit, { karar, not: 'ORN not', ncrKimlik: null, adet, beklenenAdet: h.adet }));
        h.adet -= adet;
      } else await t.sayimYaz(e, Number.parseInt(is, 10), is.endsWith('h') ? 'hurda' : 'saglam');
    };
    for (const adim of sira.split(' ')) await Promise.all(adim.split('~').map(yap));
    for (const h of reworkler) await t.kalaniSay(h.kol, 1);
    if (op === 20) for (const [i, e] of isler.entries()) {
      if (rota === 'dallı') await say(e, partiler[i]!, 25);
      await say(e, kalan[i]!, 30);
    }
    const ham = (await t.stok(k.ham))['null'] ?? 0;
    // Yer yer: toplamı sıfır olan artı ve eksi de görünür.
    const oteki = await t.o().sahip.sorgu<{ m: number }>('SELECT sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL GROUP BY konum_id, statu_id ORDER BY 1', [k.ham]);
    const ayrilan = (await t.o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NOT NULL', [k.ham]))!.m;
    return { ham, ayrilanlar, parca: oteki.map(({ m }) => Math.round(m * 1000) / 1000).filter((m) => m !== 0), ayrilan };
  };
  for (const s of siralar) test(`${rota}: ${s.ad}`, async () => {
    const { ham, parca, ayrilan, ayrilanlar } = await kos(s), beklenen = s.ham ?? 10;
    if (s.ayrilan !== undefined) assert.deepEqual(ayrilanlar, s.ayrilan, 'partilerin ayrılı parçası');
    assert.deepEqual(parca, s.parca ?? [], 'parça kalmaz, eksi satır yoktur');
    assert.ok(Math.abs(ham - beklenen) <= 0.002, `hammadde ${String(ham)}, beklenen ${String(beklenen)}`);
    assert.equal(ayrilan, 0, 'işe ayrılı parça kalmaz');
  });
}
