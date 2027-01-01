// 5841: hatalı ayrılıp kabul edilen parçanın ham maddesi karar bekliyorsa, ana iş onu sonraki ilk parça onayıyla serbest yapmaz. Ham maddeyi ayrılan iş
// almıştır. 9 parçalık iş; S: OP 10'da ayrılan, H: ham maddesi bekleyen parça. Veriler uydurmadır (ORN-).
// Olaylar: 20:+6 ilk parça sayımı, 20:3 sayım, 20:b-4 bekleyeni azaltma, 20:O onay, 20:R ret, D sıradaki kolun kararı (yazılmazsa dizinin başında verilir),
// M:K M:S M:R ham maddenin elde kalan bekleyenine kabul, şartlı kabul, ret.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { emirBaslat, emirBitir, hataliKarariVer, emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { DUZ, gecKararOrtami, ONCULLU } from './gec-karar-ortak.test.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';

export type Karar = Parameters<ReturnType<typeof gecKararOrtami>['karar']>[1];
export interface DonenDizi { S: readonly number[]; H: number; karar?: readonly Karar[]; rota?: Rota; olaylar: string }
const MALZEME = { K: 'serbest', S: 'sartli', R: 'red' } as const;

export function donenParcaOrtami(ad: string, lotlu: boolean) {
  const t = gecKararOrtami(ad, lotlu);
  const hamSatirlari = (x: Is, kalite: string): Promise<{ parti: number; konum: number; miktar: number }[]> => t.o().sahip.sorgu(
    'SELECT parti_id::int AS parti, konum_id::int AS konum, miktar::float8 AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL AND kalite_durumu = $2 AND miktar > 0 AND parti_id IS NOT NULL ORDER BY id DESC', [x.ham, kalite]);
  const hamaYaz = async (x: Is, kaynak: 'serbest' | 'karar_bekliyor', hedef: 'serbest' | 'sartli' | 'red' | 'karar_bekliyor', enCok = Infinity): Promise<void> => {
    let kalan = enCok;
    for (const s of await hamSatirlari(x, kaynak)) {
      const miktar = Math.min(kalan, s.miktar);
      if (miktar <= 0) break;
      await t.tx((db) => partiKaliteDurumuYap(db, t.yonetici(), { partiId: s.parti, hedef, aciklama: 'ORN karar', satirlar: [{ konumId: s.konum, statuId: null, kaliteDurumu: kaynak, miktar: String(miktar) }] }));
      kalan -= miktar;
    }
    if (enCok !== Infinity) assert.equal(kalan, 0, 'ham madde beklemeye alınamadı');
  };
  // Kapalı akışta ortamın koyduğu ham maddenin partisi yoktur, kalitesi değişmez; burada istasyona mal kabulle girer.
  const ac = async (rota: Rota, H: number): Promise<Is> => {
    const x = lotlu ? await t.isAc(rota, 'terminal') : await t.malzemesizAc(rota);
    if (!lotlu) {
      const c = await t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: x.ham, miktar: '45', konumId: x.konum }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    if (H > 0) await hamaYaz(x, 'serbest', 'karar_bekliyor', H * 5);
    return x;
  };
  // Kararın uyarısı döner.
  const olay = async (x: Is, o: string, acilan: Set<string>, emir = x.id): Promise<string> => {
    const [op, a] = o.split(':') as [string, string];
    if (op === 'M') { await hamaYaz(x, 'karar_bekliyor', MALZEME[a as keyof typeof MALZEME]); return ''; }
    const adim = (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [emir, Number(op)]))!.id;
    if (a === 'O' || a === 'R') return (await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), emir, a === 'O' ? 'onay' : 'ret', adim))).uyari ?? '';
    if (!acilan.has(`${String(emir)}|${op}`)) {
      acilan.add(`${String(emir)}|${op}`);
      await t.makineVer(emir);
      await t.tx((db) => emirBaslat(db, t.kim('operator'), emir, undefined, undefined, adim));
    }
    await t.tx((db) => emirSayim(db, t.kim('operator'), emir, { tur: 'saglam', adet: Number(a.replace('b', '')) }, { isEmriId: adim, ...(a.startsWith('b') ? { kararBekliyor: true } : {}), ilkParca: a.startsWith('+') ? 'gerekli' : 'gerekmez' }));
    return '';
  };
  // İşin parçası ve ürünü: serbest/şartlı/bekler/kırmızı; ham madde sayılmaz, hiçbir satır eksi değildir.
  const sonuc = async (x: Is): Promise<string> => {
    const l = await t.o().sahip.sorgu<{ k: string; m: number; eksi: boolean }>(
      `SELECT b.kalite_durumu AS k, sum(CASE WHEN b.malzeme_id = $1 THEN b.miktar / 5 ELSE b.miktar END)::float8 AS m, bool_or(b.miktar < 0) AS eksi FROM stok_bakiye b
        WHERE (b.malzeme_id = $1 AND b.statu_id IS NOT NULL) OR b.malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $2) GROUP BY 1`, [x.ham, x.id]);
    assert.ok(l.every((s) => !s.eksi), JSON.stringify(l));
    return ['serbest', 'sartli', 'karar_bekliyor', 'red'].map((k) => l.find((s) => s.k === k)?.m ?? 0).join('/');
  };
  const dizi = async (d: DonenDizi): Promise<{ x: Is; iz: string[] }> => {
    const x = await ac(d.rota ?? DUZ, d.H), ayrilan = d.S.reduce((n, s) => n + s, 0), iz: string[] = [], acilan = new Set<string>();
    const kollar = ayrilan === 0 ? [] : await t.hataliylaBitir(x.id, 9 - ayrilan, ...d.S);
    if (ayrilan === 0) await t.say(x.id, 10, 9);
    const bekleyen = kollar.map((h, i) => () => t.karar(h, d.karar?.[i] ?? 'sartli_kabul'));
    if (!d.olaylar.split(' ').includes('D')) for (const k of bekleyen.splice(0)) await k();
    for (const o of d.olaylar.split(' ')) {
      if (o === 'D') await bekleyen.shift()!(); else await olay(x, o, acilan);
      iz.push(`${o} ${await sonuc(x)}`);
    }
    return { x, iz };
  };
  return { ...t, ac, dizi, hamaYaz, olay, sonuc };
}

const HAM_IKINCIDE: Rota = { ad: 'ham maddesi ikinci operasyonda', malzemesiz: [10], adimlar: [{ op: 10 }, { op: 20, ham: '5' }, { op: 30 }] };
const IKI_ARDIL: Rota = { ad: 'iki ardıla giden dallı', malzemesiz: [], adimlar: [{ op: 10, oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 30, dal: 'B', oncul: [10] }, { op: 40, oncul: [20, 30] }] };
const UC = { S: [3], H: 3 }, SONUNDA = '6/0/3/0';
// Beklenen iki akışta aynıdır; farklıysa [açık, kapalı]: bekleyen ham maddeyi hangi kolun aldığı akışa göre değişir.
const DIZILER: readonly (readonly [DonenDizi, string | readonly [string, string], string?])[] = [
  [{ ...UC, olaylar: '20:+9 20:O' }, SONUNDA], [{ ...UC, olaylar: '20:+9 20:O', rota: ONCULLU }, SONUNDA], [{ ...UC, olaylar: '20:+9 20:O', karar: ['kabul'] }, SONUNDA],
  [{ S: [5], H: 3, olaylar: '20:+9 20:O' }, '4/2/3/0'], [{ S: [6], H: 3, olaylar: '20:+9 20:O' }, '3/3/3/0'], [{ S: [1], H: 3, olaylar: '20:+9 20:O' }, SONUNDA], [{ S: [], H: 3, olaylar: '20:+9 20:O' }, SONUNDA],
  [{ S: [3], H: 9, olaylar: '20:+9 20:O' }, '0/0/9/0'], [{ S: [3], H: 9, olaylar: '20:+1 20:O 20:+8 20:O' }, '0/0/9/0'],
  [{ S: [3], H: 0, olaylar: '20:+9 20:O' }, '6/3/0/0'], [{ S: [3], H: 0, olaylar: '20:+9 20:O', karar: ['kabul'] }, '9/0/0/0'],
  [{ ...UC, olaylar: '20:+9 20:R' }, '0/0/0/9'], [{ ...UC, olaylar: '20:+1 20:R 20:+8 20:O' }, '5/0/3/1'],
  [{ ...UC, olaylar: '20:9 30:9 40:+9 40:O' }, SONUNDA], [{ ...UC, olaylar: '20:+9 20:O 30:9 40:9' }, SONUNDA],
  [{ S: [3, 2], H: 3, karar: ['sartli_kabul', 'kabul'], olaylar: '20:+9 20:O' }, [SONUNDA, '4/2/3/0']], [{ S: [3, 2], H: 5, karar: ['kabul', 'sartli_kabul'], olaylar: '20:+9 20:O' }, '4/0/5/0'],
  [{ S: [3], H: 3, karar: ['hurda'], olaylar: '20:+6 20:O' }, '6/0/0/0'],
  // Karar ana işin sayımından ve onayından sonra gelir.
  [{ ...UC, olaylar: '20:+6 20:O D 20:3 30:+9 30:O' }, SONUNDA], [{ ...UC, olaylar: '20:+6 D 20:+3 20:O' }, SONUNDA],
  [{ ...UC, rota: HAM_IKINCIDE, olaylar: '20:+9 20:O' }, SONUNDA], [{ ...UC, rota: HAM_IKINCIDE, olaylar: '20:9 30:+9 30:O' }, SONUNDA], [{ S: [3], H: 9, rota: HAM_IKINCIDE, olaylar: '20:+9 20:O' }, '0/0/9/0'],
  // Yalnız bir bölümü ilk parça sayılınca fazlası bekler: hangi parçanın ham maddesinin beklediği bilinmez. Hiç parça ayrılmamış işte de böyledir.
  [{ ...UC, olaylar: '20:+9 20:b-4 20:O' }, '3/0/6/0', 'bilinen sınır'], [{ ...UC, olaylar: '20:+6 D 20:O 20:3' }, '3/0/6/0', 'bilinen sınır'], [{ S: [], H: 3, olaylar: '20:+6 20:O 20:3' }, '3/0/6/0', 'bilinen sınır'],
];

export const donenParcaDenemeleri = (lotlu: boolean): void => { describe(`dönen parçanın ham maddesi bekliyor, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = donenParcaOrtami(`donen_parca_${lotlu ? 'l' : 'k'}`, lotlu);
  for (const [d, beklenen, not] of DIZILER) test(`${(d.rota ?? DUZ).ad}, S${d.S.join('+')} H${String(d.H)} ${(d.karar ?? ['sartli_kabul']).join('+')}: ${d.olaylar}${not === undefined ? '' : `, ${not}`}`, async () => {
    const { x, iz } = await t.dizi(d);
    assert.equal(await t.sonuc(x), typeof beklenen === 'string' ? beklenen : beklenen[lotlu ? 0 : 1], iz.join(' | '));
  });
}); };

// Yeniden işlenen, kısmen dönen ya da bölünen iş ve ürün olduktan sonraki karar.
export const donenParcaYollari = (lotlu: boolean): void => { describe(`dönen parçanın ham maddesi bekliyor, öteki yollar, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = donenParcaOrtami(`donen_yol_${lotlu ? 'l' : 'k'}`, lotlu);
  const olaylar = async (x: Is, l: string, emir = x.id, acilan = new Set<string>()): Promise<void> => { for (const o of l.split(' ')) await t.olay(x, o, acilan, emir); };
  const adimi = async (x: Is, op: number): Promise<number> => (await t.o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.id, op]))!.id;
  before(async () => { await t.o().sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-HN', 'ORN neden', 995)"); });
  for (const [H, beklenen] of [[3, SONUNDA], [9, '0/0/9/0'], [0, '9/0/0/0']] as const) {
    test(`yeniden işlenip dönen parça, H${String(H)}`, async () => {
      const x = await t.ac(DUZ, H), [a] = await t.hataliylaBitir(x.id, 6, 3);
      await t.karar(a!, 'rework');
      await t.kalaniSay(a!.kol, 3);
      await olaylar(x, '20:+9 20:O');
      assert.equal(await t.sonuc(x), beklenen);
    });
    test(`OP 20 sayıldıktan sonra dönen kol, içinden yeniden ayrılan parçasıyla, H${String(H)}`, async () => {
      const x = await t.ac(DUZ, H), [a] = await t.hataliylaBitir(x.id, 6, 3);
      await t.say(x.id, 20, 6);
      await t.karar(a!, 'kabul');
      const [b] = await t.hataliylaBitir(a!.kol, 2, 1);
      await t.karar(b!, 'kabul');
      await olaylar(x, '30:+9 30:O');
      assert.equal(await t.sonuc(x), beklenen);
    });
    test(`dönen parçası olan iş bölünüp yeniden birleşir, girdisi bir kez sayılır, H${String(H)}`, async () => {
      const x = await t.ac(DUZ, H), [a] = await t.hataliylaBitir(x.id, 6, 3);
      await t.karar(a!, 'kabul');
      const k = await t.kolAyir(x.id, 2, 4, 30);
      await t.say(k, undefined, 4);
      await t.say(x.id, undefined, 5);
      await olaylar(x, '30:+9 30:O');
      assert.equal(await t.sonuc(x), beklenen);
    });
  }
  test('kolun bir parçası hurda, ikisi döner: hurdanın ham maddesi sayılmaz', async () => {
    const x = await t.ac(DUZ, 3), [a] = await t.hataliylaBitir(x.id, 6, 3);
    for (const [karar, adet] of [['hurda', 1], ['kabul', 2]] as const) await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), a!.kayit, { karar, not: 'ORN not', ncrKimlik: null, adet, beklenenAdet: karar === 'hurda' ? 3 : 2 }));
    await olaylar(x, '20:+8 20:O');
    assert.equal(await t.sonuc(x), '6/0/2/0');
  });
  // Kol ham maddeyi OP 20'de almıştır, katılan parçadan çoğuna yeter: bekleyen, katılan kadardır.
  for (const [red, op10, beklenen] of [[0, 'O', SONUNDA], [1, 'O', '6/0/2/0'], [1, 'R', '0/0/2/6']] as const) {
    test(`OP 10 kararını beklerken OP 20'de ayrılıp dönen parça, ${String(red)} kırmızı, sonra OP 10 ${op10}`, async () => {
      const x = await t.ac(HAM_IKINCIDE, 3), acilan = new Set<string>();
      await olaylar(x, '10:+9 20:6', x.id, acilan);
      const h = await t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(x.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 3, isEmriId: await adimi(x, 20), sayilmayanNedeni: 'ORN önceki operasyonun kararı' });
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      for (const [karar, adet, beklenenAdet] of [...(red === 0 ? [] : [['red', red, 3]] as const), ['kabul', 3 - red, 3 - red]] as const) {
        await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar, not: 'ORN not', ncrKimlik: null, adet, beklenenAdet }));
      }
      await olaylar(x, `10:${op10}`, x.id, acilan);
      assert.equal(await t.sonuc(x), beklenen);
    });
  }
  // Ürün olduktan sonra ham lotun kararı ona işlemez; ürünün lotuna açılan uygunsuzluk işler. Ayırmadaki şart bu yolda kaybolur (sınır).
  for (const [d, acik] of [['20:+9 20:O', '6/0/0/3'], ['20:+9 20:b-4 20:O 20:4', '3/0/0/6']] as const) for (const [mrb, beklenen] of [['Olduğu gibi kullan (müşteri onaylı)', '9/0/0/0'], ['Hurda', acik]] as const) {
    test(`${d}, ürün olduktan sonra uygunsuzluk: ${mrb}`, async () => {
      const { x } = await t.dizi({ ...UC, olaylar: `${d} 30:9 40:9` }), kimlik = `orn-dp-${String(x.id)}`, yol = `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`;
      const { lot, miktar } = (await t.o().sahip.tek<{ lot: string; miktar: number }>("SELECT p.lot_no AS lot, sum(b.miktar)::float8 AS miktar FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1 AND b.kalite_durumu = 'karar_bekliyor' AND b.miktar > 0 GROUP BY 1", [x.id]))!;
      // Lotta serbest parça da vardır: açarken hangilerinin etkilendiği sorulur, yalnız bekleyenler seçilir.
      const yaz = (ek: object) => t.istek<{ ayrinti?: { etkilenenParcalar: { satirlar: { anahtar: string; hal: string; enCok: string }[] } } }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde: { no: kimlik.toUpperCase(), durum: 'Açık', lot, emir: '', miktar: String(miktar) }, surum: null, ...ek });
      const olur = async (c: Promise<{ durum: number; govde: unknown }>): Promise<void> => { const s = await c; assert.equal(s.durum, 200, JSON.stringify(s.govde)); };
      const satirlar = (await yaz({})).govde.ayrinti!.etkilenenParcalar.satirlar;
      await olur(yaz({ etkilenenParcalar: satirlar.map((r) => ({ anahtar: r.anahtar, miktar: r.hal === 'karar_bekliyor' ? r.enCok : '0' })) }));
      assert.equal(await t.sonuc(x), acik);
      const b = (await t.o().sahip.tek<{ govde: object; surum: number }>("SELECT govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!;
      const g = { govde: { ...b.govde, durum: 'Kapalı', mrb, mrbGerekce: 'ORN' }, surum: b.surum };
      const c = await t.istek<{ ayrinti?: { karantinaPartileri: { partiId: number; redMiktar: string }[] } }>('yonetici', 'POST', yol, g);
      if (c.durum !== 200) await olur(t.istek('yonetici', 'POST', yol, { ...g, serbestMiktarlar: c.govde.ayrinti!.karantinaPartileri.map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })) }));
      assert.equal(await t.sonuc(x), beklenen);
    });
  }
  test('bölünmüş işin kolundan ayrılıp dönen parça', async () => {
    const x = await t.ac(DUZ, 3), k = await t.kolAyir(x.id, 1, 4, 30), [a] = await t.hataliylaBitir(k, 1, 3);
    await t.karar(a!, 'kabul');
    await t.say(x.id, undefined, 5);
    await olaylar(x, '20:+4 20:O', k);
    await t.tx((db) => emirBitir(db, t.kim('operator'), k));
    await olaylar(x, '20:+5 20:O');
    assert.equal(await t.sonuc(x), SONUNDA);
  });
  test('dallı rotada iki operasyonun da önceki parçası olan dönen parça bir kez sayılır', async () => {
    const { x } = await t.dizi({ ...UC, rota: IKI_ARDIL, olaylar: '20:+9 20:O 30:+9 30:O 40:+9 40:O' });
    assert.equal(await t.sonuc(x), SONUNDA);
  });
}); };
