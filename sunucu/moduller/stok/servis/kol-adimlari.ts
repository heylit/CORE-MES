import { type Db } from '#cekirdek/db.ts';
import { emirMalzemeIhtiyaci, emirNolari } from '../../uretim-emirleri/disari.ts';
import { binde, ihtiyacToplami } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { elleAdimPayiniGeriVer, elleHamPaylastir, ondenGecenPay } from './elle-payi.ts';
import { ayrilaniDevret } from './uretim.ts';

// 5022: "Ayrı ilerler" deyince ana işin kalan adımları kola kopyalanır; malzemeleri ana işte kalsaydı kol onu kullanamaz, terminalde stok eksiye
// inerdi. Yalnız eklenen adımların reçete girdisi geçer: önceki adımdan gelen parça ve hammaddenin payı bölmede geçmiştir. Paylaşım bölmedekiyle
// aynıdır: stoktan beklenen önce kola, kalanı elle verilenden. Katılma planı yeniden kurulunca aynı adımlar için geçen ve kullanılmamış olan döner.
export async function kolAdimlariDegistiYansit(
  db: Db, olay: { uretimEmriId: number; kolEmirId: number; opNolari: readonly number[]; geri: boolean; kisiId: number },
): Promise<void> {
  const { uretimEmriId: ust, kolEmirId: kol, kisiId } = olay;
  const ihtiyac = ihtiyacToplami(((await emirMalzemeIhtiyaci(db, kol)) ?? []).filter((m) => olay.opNolari.includes(m.opNo)).map((m) => ({ malzemeId: m.malzemeNo, brut: m.brut })));
  if (!olay.geri) for (const [m, n] of await ondenGecenPay(db, ust, kol, olay.opNolari)) ihtiyac.set(m, (ihtiyac.get(m) ?? 0n) - n);
  const malzemeler = [...ihtiyac].filter(([, n]) => n > 0n).map(([m]) => m).sort((a, b) => a - b);
  if (malzemeler.length === 0) return;
  const nolar = await emirNolari(db, [ust, kol]);
  const no = (id: number): string | number => nolar.get(id) ?? id;
  const gidis = `Ayrı ilerler: ${no(ust)} -> ${no(kol)}`, donus = `Yeniden katılacak: ${no(kol)} -> ${no(ust)}`;

  if (!olay.geri) {
    const stoktan = await elleHamPaylastir(db, { uretimEmriId: ust, bolunenler: [{ emirId: kol, adet: 1, ihtiyac }], kisiId, neden: gidis });
    for (const m of malzemeler) await sorgular.rezerveKilidi(db, m);
    for (const malzemeId of malzemeler) {
      await ayrilaniDevret(db, { malzemeId, statuId: null, miktar: stoktan.get(malzemeId)?.[0] ?? ihtiyac.get(malzemeId)!, kaynakId: ust, hedefId: kol, neden: gidis, kisiId });
    }
    return;
  }
  const donen = await elleAdimPayiniGeriVer(db, { uretimEmriId: kol, hedefEmirId: ust, ihtiyac, gidis, donus, kisiId });
  for (const m of malzemeler) await sorgular.rezerveKilidi(db, m);
  const gecen = new Map<number, bigint>((await sorgular.nedenliAyrilan(db, { uretimEmriId: kol, gidis, donus })).map((x) => [x.malzemeId, binde(x.miktar)]));
  for (const malzemeId of malzemeler) {
    const kalan = ihtiyac.get(malzemeId)! - (donen.get(malzemeId) ?? 0n), net = gecen.get(malzemeId) ?? 0n;
    const miktar = kalan < net ? kalan : net;
    if (miktar > 0n) await ayrilaniDevret(db, { malzemeId, statuId: null, miktar, kaynakId: kol, hedefId: ust, neden: donus, kisiId });
  }
}
