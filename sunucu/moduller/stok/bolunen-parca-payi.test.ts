import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { adedinMiktari, binde, bindenMetin } from './kurallar.ts';
import { emirlerinParcaBirimleri, parcaBirimi } from './servis/uretim.ts';

// 5475: bir çubuktan 57 parça çıkan işte parça stokta 0,0175 adet durur. Bölünen işin partisi, kolu ve tekrar emri önceki adımın parçasını da
// parça olarak gösterir; azar azar gönderilip sayılan işte küsurat yüzünden sayım durmaz. Veriler uydurmadır (ORN-).
describe('bölünen işte parçanın payı ve azar azar gönderme (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = hataliElleOrtami('stok_bolunen_parca_payi');
  const { o, istek, kur, basla, bitir, sayimYaz, hatali, karar, dagit, kolAyir, baskaIstasyona, kanalSec, uyarilar, tx, yonetici } = t;
  const cubuk = (adet: number, birAdet = '0.0175') => kur({ adet, birAdet, stok: (Math.ceil(Number(birAdet) * adet * 1000 - 0.001) / 1000).toFixed(3), birim: 'adet' });
  const adimiSay = async (e: number, adet: number): Promise<void> => { await basla(e); if (adet > 1) await sayimYaz(e, adet - 1); await bitir(e); };
  // Bölünmeden önce biten ilk adımın parçası: hammaddenin en önce açılmış statüsü.
  const payi = async (e: number, malzemeId: number): Promise<number | undefined> => {
    const statuId = (await o().sahip.tek<{ s: number }>('SELECT min(statu_id)::int AS s FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL', [malzemeId]))!.s;
    return parcaBirimi({ malzemeId, statuId }, (await tx((db) => emirlerinParcaBirimleri(db, [e]))).get(e) ?? []);
  };

  test('A1, A2: partide ve partinin partisinde önceki adımın parçası kendi payıyla okunur', async () => {
    const k = await cubuk(20);
    await adimiSay(k.id, 20);
    const [a, b] = await dagit(k.id, [5, 15]);
    assert.deepEqual([await payi(a!, k.ham), await payi(b!, k.ham)], [0.0175, 0.0175]);
    const [c, d] = await dagit(b!, [6, 9]);
    assert.deepEqual([await payi(c!, k.ham), await payi(d!, k.ham)], [0.0175, 0.0175], 'pay iki üstteki emirden');
  });
  test('A1b, A6: katılacak kolda ve kolun tekrar emrinde de okunur', async () => {
    const k = await cubuk(20);
    await adimiSay(k.id, 20);
    const kol = await kolAyir(k.id, 2, 6);
    assert.equal(await payi(kol, k.ham), 0.0175);
    await basla(kol);
    await sayimYaz(kol, 2);
    const h = await hatali(kol, 2);
    await karar(h, 'rework');
    assert.equal(await payi(h.kol, k.ham), 0.0175);
  });
  test('A3: başka ürünün üst emrinden pay alınmaz', async () => {
    const [ust, alt] = [await cubuk(4), await cubuk(4)];
    await adimiSay(ust.id, 4);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [alt.id, ust.id]);
    const l = (await tx((db) => emirlerinParcaBirimleri(db, [alt.id]))).get(alt.id)!;
    const urun = (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [ust.id]))!.m;
    assert.equal(l.some((x) => x.malzemeId === urun), false);
  });

  // Dizi: 'A3' A istasyonuna 3 parça gönderir ve teslim alır, 'sA3' orada 3 parça sayar.
  const gonderVeSay = async (birAdet: string, adet: number, dizi: readonly string[]): Promise<string[]> => {
    const k = await cubuk(adet, birAdet);
    await adimiSay(k.id, adet);
    const yer = new Map<string, { ist: number; mak: number }>();
    for (const x of ['A', 'B']) {
      await baskaIstasyona(k.id);
      yer.set(x, (await o().sahip.tek<{ ist: number; mak: number }>('SELECT istasyon_id AS ist, makine_id AS mak FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [k.id]))!);
    }
    const lot = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3) RETURNING id::int AS id', [k.ham, yonetici(), `ORN-${randomUUID().slice(0, 8)}`]))!.id;
    const s = (await o().sahip.tek<{ konum: number; statu: number; miktar: string }>(
      `UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1), parti_id = $2
       WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 0 RETURNING konum_id::int AS konum, statu_id::int AS statu, miktar::text AS miktar`, [k.ham, lot]))!;
    let duran = binde(s.miktar), kalan = adet, basladi = false;
    for (const d of dizi) {
      const n = Number(d.replace(/\D/g, '')), { ist, mak } = yer.get(d.replace(/[s\d]/g, ''))!;
      if (d.startsWith('s')) {
        await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = $3 WHERE uretim_emri_id = $1 AND op_no = 20', [k.id, ist, mak]);
        await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [k.id, ist]);
        if (!basladi) await basla(k.id);
        if (n > (basladi ? 0 : 1)) await sayimYaz(k.id, basladi ? n : n - 1);
        basladi = true;
        continue;
      }
      const miktar = adedinMiktari(BigInt(n) * 1000n, { adet: BigInt(kalan) * 1000n, pay: duran, birAdet: Number(birAdet) });
      assert.ok(miktar > 0n, `${d}: ${String(kalan)} parça kaldı, miktar kalmadı`);
      const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: k.ham, miktar: bindenMetin(miktar), statuId: s.statu, partiId: lot, kaynak: { konumId: s.konum }, hedef: { istasyonId: ist }, uretimEmriId: k.id, kaynakKimligi: randomUUID() });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      const al = await istek('yonetici', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: bindenMetin(miktar) });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
      duran -= miktar;
      kalan -= n;
    }
    assert.deepEqual([kalan, duran], [0, 0n], 'gönderilecek parça ve miktar birlikte biter');
    const eksi = await o().sahip.sorgu('SELECT miktar::text AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [k.ham]);
    return [...eksi.map(() => 'eksi'), ...uyarilar.splice(0)];
  };
  const teker = (n: number, yer: string): string[] => Array.from({ length: n }, () => [`${yer}1`, `s${yer}1`]).flat();
  const SIRALAR: readonly (readonly [string, readonly string[]])[] = [
    ['tek istasyon, tek tek', teker(20, 'A')],
    ['A 1, B 1, önce B sayar', ['A1', 'B1', 'sB1', 'sA1', 'A18', 'sA18']],
    ['A 5, B 15, önce B', ['A5', 'B15', 'sB15', 'sA5']],
    ['A 3, B 17 tek tek, önce B', ['A3', ...teker(17, 'B'), 'sA3']],
  ];
  for (const kanal of ['ret', 'terminal'] as const) for (const birAdet of ['0.0175', '0.0033']) test(`B3, B6: ${birAdet}, ${kanal}: azar azar gönderilen parça sayılır, eksi ve uyarı yok`, async () => {
    kanalSec(kanal);
    for (const [ad, dizi] of SIRALAR) assert.deepEqual(await gonderVeSay(birAdet, 20, dizi), [], ad);
    kanalSec('ret');
  });
  test('B7: payı binde birden küçük parça öteki istasyondayken sayılamaz', async () => {
    await assert.rejects(gonderVeSay('0.0007', 20, ['A20', 'sB1']), /0\.001 eksik/);
  });
});
