import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { AltParcaDugumu } from '#paylasilan/alt-parca-karari.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { DAL_CARPANI_AZAMI, altParcaOranlari, dalCarpaniUygunMu } from '../kurallar.ts';
import * as s from '../sorgular.ts';
import { revizyonGetir } from './okuma.ts';
import { patlatmaKur } from './ortak.ts';

// 5666: siparişten açılacak emrin alt parçaları. Ağaç emrin türünün rotalarıyla, emir açılışıyla (patlat) aynı kuralla açılır; kayıt yazmaz.
// oran: kök 1 adet için tüketen adımın bu parçadan istediği miktar (fire dahil; emrin malzeme ihtiyacıyla aynı hesap).
// dugum null: parçanın yazılmış ama yürürlüğe girmemiş rotası var; emre giremez.
export interface AltParcaAgaci { ileti: string | null; dugumler: AltParcaDugumu[] }

export const ALT_ROTA_YURURLUKTE_DEGIL = 'rotası yürürlükte değil';
export const altCarpanEngeli = (carpan: number): string =>
  `ürün başına adedi (${String(carpan).replace('.', ',')}) 1 ile ${String(DAL_CARPANI_AZAMI)} arasında tam sayı değil`;

export async function altParcaAgaci(db: Db, revizyonId: number, emirTuru: EmirTuru): Promise<AltParcaAgaci> {
  const kok = await s.revizyonOku(db, revizyonId);
  if (kok === null) throw bulunamadi('Rota revizyonu bulunamadı.');
  const p = await patlatmaKur(db, revizyonId, kok.malzemeId, emirTuru);
  if ('ileti' in p) return { ileti: p.ileti, dugumler: [] };
  const bas = [...new Map(p.satirlar.map((x) => [x.dugum, x])).values()];
  const icerikler = await s.iceriklerOku(db, bas.map((d) => d.revizyonId));
  const girenler = [...new Set([...icerikler.values()].flatMap((i) => i.bilesenler.map((b) => b.malzemeId)))];
  const acilan = new Set(bas.map((d) => d.malzemeId));
  const bekleyen = new Set(await s.rotasiYururlukteOlmayanlar(db, girenler.filter((m) => !acilan.has(m))));
  if (bas.length === 1 && bekleyen.size === 0) return { ileti: null, dugumler: [] };
  const rotalar = new Map<string, NonNullable<Awaited<ReturnType<typeof revizyonGetir>>>>();
  for (const d of bas) {
    const rota = await revizyonGetir(db, d.revizyonId);
    if (rota === null) throw bulunamadi('Alt parçanın rotası bulunamadı.');
    rotalar.set(d.dugum, rota);
  }
  const adimlar = new Map([...rotalar].map(([d, r]) => [d, r.adimlar.map((a) => ({
    sira: a.sira, opNo: a.opNo, firePayiYuzde: Number(a.firePayiYuzde), bagimlilik: a.bagimlilik, onculler: a.onculler, adetCarpani: a.adetCarpani,
    bilesenler: a.bilesenler.map((b) => ({ malzemeId: b.malzemeId, miktar: Number(b.miktar), fireYuzde: Number(b.fireYuzde) })),
  }))]));
  const dugumler = altParcaOranlari(p.satirlar, adimlar).flatMap((x): AltParcaDugumu[] => {
    if (x.altDugum === null) {
      return bekleyen.has(x.malzemeId) ? [{ dugum: null, ustDugum: x.dugum, katman: x.katman + 1, malzemeNo: x.malzemeId, oran: x.oran, engel: ALT_ROTA_YURURLUKTE_DEGIL }] : [];
    }
    const d = bas.find((b) => b.dugum === x.altDugum)!;
    const bozuk = adimlar.get(x.altDugum)!.map((a) => d.birimCarpani * (a.adetCarpani ?? 1)).find((c) => !dalCarpaniUygunMu(c));
    return [{ dugum: x.altDugum, ustDugum: x.dugum, katman: d.katman, malzemeNo: x.malzemeId, oran: x.oran, engel: bozuk === undefined ? null : altCarpanEngeli(bozuk) }];
  });
  return { ileti: null, dugumler };
}
