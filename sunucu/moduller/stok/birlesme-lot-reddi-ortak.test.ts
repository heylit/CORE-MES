// Birleşme operasyonunda (OP 300) lot kararı, hatalı ayırma, bölme ve sayım dizileri. 9 adet; parça başına A 5, B 2 kg. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { emirBaslat, emirSayim, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { dalliHataliLotuOrtami } from './dalli-hatali-lotu-ortak.test.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import type { Is, Rota } from './malzemesiz-ilk-adim-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

export const BIRLESME: Rota = {
  ad: 'dallı', malzemesiz: [], adimlar: [{ op: 100, dal: 'A', ham: '5', oncul: [] }, { op: 200, dal: 'A', oncul: [100] }, { op: 250, dal: 'B', ikinci: '2', oncul: [] }, { op: 300, oncul: [200, 250] }, { op: 400, oncul: [300] }],
};
type Karar = 'red' | 'kabul' | 'sartli_kabul' | 'rework' | 'hurda';
const KARARLAR: Record<string, Karar> = { R: 'red', K: 'kabul', S: 'sartli_kabul', W: 'rework', H: 'hurda' };
export function birlesmeOrtami(sema: string, lotlu = true) {
  const t = dalliHataliLotuOrtami(sema, lotlu);
  // R ret, K lotun kabulü, H hatalı ayır, d sıradaki ayrılanın kararı (d.1k: yalnız 1'inin), T say, M böl, G kolu geri kat, E B'nin, F A'nın serbestinden o kadar parçalığını elle kırmızı yap; m başlıysa bölünen kolda.
  const kos = async (dizi: string, araya: (x: Is) => Promise<void> = () => Promise.resolve(), rota = BIRLESME): Promise<{ x: Is; uyarilar: string[] }> => {
    const x = await t.isAc(rota, 'ret');
    for (const op of [100, 200, 250]) await t.say(x.id, op, 9);
    const redler: string[] = [], ayrilanlar: number[] = [], baslayan = new Set<number>(), uyarilar: string[] = [];
    let kol = 0;
    for (const adim of dizi.split(' ')) {
      const emir = adim.startsWith('m') ? kol : x.id, p = adim.replace(/^m/, ''), n = Number(/\d+/.exec(p)?.[0] ?? 0);
      const satir = async (e: number) => (await t.o().sahip.tek<{ id: number; ist: number | null; sira: number; surum: number }>(
        `SELECT i.id::int AS id, i.istasyon_id::int AS ist, i.sira::int AS sira, u.surum FROM uretim_emirleri_is_emri i JOIN uretim_emri u ON u.id = i.uretim_emri_id
          WHERE u.id = $1 AND i.op_no = 300 ORDER BY i.sira DESC LIMIT 1`, [e]))!;
      // Kolun istasyonu başlayınca yazılır; parça ana işin istasyonunda durur.
      const is = await satir(emir), istasyonId = is.ist ?? (await satir(x.id)).ist!;
      const lot = { uretimEmriId: emir, isEmriId: is.id, istasyonId, kisiId: t.yonetici(), adet: String(n) };
      const basla = async (): Promise<void> => { if (!baslayan.has(emir)) { baslayan.add(emir); await t.makineVer(emir); await t.yolla((db) => emirBaslat(db, t.kim('operator'), emir, undefined, undefined, is.id)); } };
      if (p.startsWith('R')) { redler.push(`ORN-RET-${String(redler.length)}`); await t.tx((db) => istasyonLotKarari(db, { ...lot, karar: 'ret', lotNo: redler.at(-1)! })); }
      else if (p.startsWith('K')) await t.tx((db) => yenidenSunulanLotuKabulEt(db, { ...lot, lotNo: 'ORN-YENI', redler }));
      else if (p.startsWith('H')) { await basla(); ayrilanlar.push((await t.ayir(x, emir, n, 'lotsuz', 'A')).kayit); await araya(x); }
      else if (p.startsWith('d')) {
        const kayitId = ayrilanlar.shift()!, beklenenAdet = (await t.o().sahip.tek<{ a: number }>('SELECT adet AS a FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [kayitId]))!.a;
        const u = await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kayitId, { karar: KARARLAR[p[1]!]!, not: 'ORN not', ncrKimlik: null, beklenenAdet, ...(n === 0 ? {} : { adet: n }) }));
        if (u.kalan != null) ayrilanlar.unshift(u.kalan.kayitId);
        if (u.uyari != null) uyarilar.push(u.uyari);
      } else if (p.startsWith('E') || p.startsWith('F')) {
        const [malzemeId, birim] = p.startsWith('E') ? [x.ikinci, 2] : [x.ham, 5];
        const b = (await t.o().sahip.tek<{ konumId: number; partiId: number; statuId: number | null }>(
          "SELECT konum_id::int AS \"konumId\", parti_id::int AS \"partiId\", statu_id::int AS \"statuId\" FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'serbest' AND miktar >= $2 LIMIT 1", [malzemeId, n * birim]))!;
        await t.tx((db) => kaliteDegistir(db, t.yonetici(), { ...b, malzemeId, kaynak: 'serbest', hedef: 'red', miktar: BigInt(n * birim) * 1000n, uretimEmriId: null, aciklama: 'ORN' }));
      }
      else if (p === 'G') {
        const c = await t.istek('planlama', 'POST', `/adimli-emirler/${String(x.id)}/birlestir`, { kaynakEmirId: kol, surum: await t.surum(x.id), kaynakSurum: await t.surum(kol) });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
      }
      else if (p.startsWith('T')) { await basla(); await t.yolla((db) => emirSayim(db, t.kim('operator'), emir, { tur: 'saglam', adet: n }, { isEmriId: is.id, ilkParca: 'gerekmez' })); }
      else {
        const c = await t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(emir)}/bol`, { adimSira: is.sira, adet: n, surum: is.surum, birlesmeOpNo: 400 });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        kol = c.govde.altEmirId;
      }
    }
    return { x, uyarilar };
  };
  return { ...t, kos };
}
