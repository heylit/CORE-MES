import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { gecisleriOku } from '../../../ekran-testleri/benzetim/denetci/kurallar/k23-parca-gecisi.ts';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { donenlerinEksisiniKapat } from './servis/teslim.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

// 5744: OP 10 başka istasyondadır; parçası OP 20'nin istasyonuna yola çıkar, teslim alınmadan sayılır. yurut'un olaylarına ek: S3 OP 10'da duran sağlamın 3'ü
// şartlı kabul edilir (B3 beklere, R3 kırmızıya alınır), G4 serbestten, Gs4 şartlıdan (Gb, Gr) 4'ü yola çıkar, A sıradaki teslim alınır, A3 yalnız 3'ü alınır,
// b>s2 istasyonda bekleyen 2 parça şartlı kabul edilir (k serbest, s şartlı, b bekler, r kırmızı), X sıradaki teslim geri çekilir, M dakikalık iş koşar. Veriler uydurmadır (ORN-).
const KALITE = { s: 'sartli', b: 'karar_bekliyor', r: 'red' } as const;
type Kalite = 'serbest' | (typeof KALITE)[keyof typeof KALITE];

// describe içinde bir kez çağrılır.
export function sartliYoldaOrtami(onek: string) {
  const t = urunHesabiOrtami(onek);
  const cevir = async (e: Emir, op: number, kaynak: Kalite, hedef: Kalite, adet: number, yerde: 'ilk' | 'son'): Promise<void> => {
    const { id } = await t.kisi('yonetici');
    let kalan = adet;
    for (const y of await t.o().vt.sorgu<{ partiId: number; konumId: number; statuId: number; m: number }>(
      `SELECT b.parti_id::int AS "partiId", b.konum_id::int AS "konumId", b.statu_id::int AS "statuId", b.miktar::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.kalite_durumu = $3 AND b.miktar > 0 AND p.uretim_emri_id = $4 AND (b.konum_id = $5) = $6 ORDER BY b.miktar DESC`,
      [t.yer.hm, t.statu.get(op), kaynak, e.id, t.yer.freze.konum, yerde === 'son'])) {
      const m = Math.min(kalan, y.m);
      if (m <= 0) break;
      await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: y.partiId, hedef, aciklama: 'ORN karar', uretimEmriId: e.id, satirlar: [{ konumId: y.konumId, statuId: y.statuId, kaliteDurumu: kaynak, miktar: String(m) }] }));
      kalan -= m;
    }
    assert.equal(kalan, 0, `${kaynak} ${String(adet)} yok`);
  };
  const gonder = async (e: Emir, kalite: Kalite, adet: number): Promise<{ id: number; surum: number; miktar: string }> => {
    const y = await t.o().vt.tek<{ partiId: number; konumId: number; statuId: number }>(
      `SELECT b.parti_id::int AS "partiId", b.konum_id::int AS "konumId", b.statu_id::int AS "statuId" FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.kalite_durumu = $3 AND b.miktar >= $4 AND p.uretim_emri_id = $5 AND b.konum_id <> $6 LIMIT 1`, [t.yer.hm, t.statu.get(10), kalite, adet, e.id, t.yer.freze.konum]);
    assert.ok(y, `gönderilecek ${kalite} yok`);
    const { teslim } = await t.olur(t.istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: t.yer.hm, miktar: String(adet), statuId: y.statuId, partiId: y.partiId, kaynak: { konumId: y.konumId }, hedef: { istasyonId: t.yer.freze.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), kaliteDurumu: kalite,
    }));
    return { id: teslim.id, surum: teslim.surum, miktar: String(adet) };
  };
  const al = (g: { id: number; surum: number; miktar: string }, adet = g.miktar): Promise<TeslimCevabi> =>
    t.olur(t.istek<TeslimCevabi>('alan', 'POST', `/stok/teslimler/${String(g.id)}/teslim-al`, { surum: g.surum, alinan: adet }));
  const geriCek = (g: { id: number; surum: number }): Promise<unknown> => t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(g.id)}/iptal-et`, { surum: g.surum }));
  const dakikalik = donenlerinEksisiniKapat;
  // İşin parçası: "OP20 sartli 3", lotsuz satırda "OP20 lotsuz serbest -1"; ürün "ürün ...". Ham madde yazılmaz.
  const parcalar = async (e: Emir): Promise<string> => {
    const s = await t.o().vt.sorgu<{ statu: number | null; urun: boolean; lotsuz: boolean; q: string; m: number }>(
      `SELECT b.statu_id::int AS statu, b.malzeme_id <> $1 AS urun, b.parti_id IS NULL AS lotsuz, b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.miktar <> 0 AND (p.uretim_emri_id = $2 OR p.id IS NULL AND b.malzeme_id = $1) AND (b.malzeme_id <> $1 OR b.statu_id IS NOT NULL) GROUP BY 1, 2, 3, 4`, [t.yer.hm, e.id]);
    return s.map((x) => `${x.urun ? 'ürün' : `OP${String([...t.statu].find(([, id]) => id === x.statu)?.[0])}`} ${x.lotsuz ? 'lotsuz ' : ''}${x.q} ${String(x.m)}`).sort().join(', ');
  };
  const kos = async (olaylar: string, g: BasIsi = {}): Promise<{ e: Emir; son: string; iz: string[]; uyarilar: string[] }> => {
    const e = await t.ac({ lotlu: true, ayri: true, ...g }), yolda: { id: number; surum: number; miktar: string }[] = [], iz: string[] = [], uyarilar: string[] = [];
    for (const olay of olaylar.split(' ')) {
      const hal = /^([SBR])(\d+)$/.exec(olay), git = /^G([sbr]?)(\d+)$/.exec(olay), gel = /^A(\d*)$/.exec(olay), don = /^([kbsr])>([srk])(\d+)$/.exec(olay);
      if (hal !== null) await cevir(e, 10, 'serbest', KALITE[hal[1]!.toLowerCase() as 's' | 'b' | 'r'], Number(hal[2]), 'ilk');
      else if (git !== null) yolda.push(await gonder(e, git[1] === '' ? 'serbest' : KALITE[git[1] as 's' | 'b' | 'r'], Number(git[2])));
      else if (gel !== null) uyarilar.push((await al(yolda.shift()!, gel[1] === '' ? undefined : gel[1])).uyari ?? '');
      else if (olay === 'X') await geriCek(yolda.shift()!);
      else if (olay === 'M') await t.tx(dakikalik);
      else if (don !== null) await cevir(e, 10, don[1] === 'k' ? 'serbest' : KALITE[don[1] as 'b' | 's' | 'r'], don[2] === 'k' ? 'serbest' : KALITE[don[2] as 's' | 'r'], Number(don[3]), 'son');
      else uyarilar.push(...await t.yurut(e, olay));
      iz.push(`${olay}: ${await parcalar(e)}`);
    }
    return { e, son: await parcalar(e), iz, uyarilar: uyarilar.filter((u) => u !== '') };
  };
  // Kaliteyi iyileştiren ya da düşüren hareketin izinli akışta yazıldığı (denetçi kuralı K23).
  const gecisler = async (): Promise<void> => {
    const disi = (await gecisleriOku(t.o().sahip)).filter((g) => g.fazla > 0n);
    assert.deepEqual(disi.map((g) => [g.hareket.id, g.islem, ...g.kalite, ...g.yer]), []);
  };
  return { ...t, al, cevir, dakikalik, gecisler, geriCek, gonder, kos, parcalar };
}
