import type { Db } from '#cekirdek/db.ts';
import { parcaninUgramadigiAdimlar } from '../../uretim-emirleri/disari.ts';
import { ayniAdim, binde, bindenMetin, islenmisParcaEngeli, parcaninCiktigiAdim, rotadaHemenSonrakiler, type IslenmisParcaIslemi, type TeslimRotaAdimi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { katildigiEmir } from './kol-emri.ts';
import { teslimRotasi } from './teslim-rotasi.ts';

// İşlem görmüş parçanın (adım statüsü taşıyan) emrin rotasında bitirdiği adımın hemen ardı, statü başına; dallı rotada birden çok. Parçanın
// uğramadığı adım ve yeri olmayan kontrol adımı (GKK; Kalite kararıyla kapanır) atlanır. Son adımdan çıkan parçada boş, statüsü rotada
// bulunmayan parçada null.
export async function islenmislerinSonrakileri(db: Db, uretimEmriId: number, statuIdler: readonly number[]): Promise<Map<number, TeslimRotaAdimi[] | null>> {
  const ugramaz = await parcaninUgramadigiAdimlar(db, [uretimEmriId]);
  const rota = (await teslimRotasi(db, uretimEmriId)).map((a) => (ugramaz.has(a.id) || a.kontrol === true ? { ...a, durum: 'iptal' } : a));
  return new Map(statuIdler.map((s) => {
    const cikti = parcaninCiktigiAdim(rota, s);
    return [s, cikti === null ? null : rotadaHemenSonrakiler(rota, cikti)];
  }));
}
// Yalnız ilk sıradaki adım; belli değilse ya da adımlar bittiyse null.
export async function islenmislerinSiradakisi(db: Db, uretimEmriId: number, statuIdler: readonly number[]): Promise<Map<number, TeslimRotaAdimi | null>> {
  return new Map([...await islenmislerinSonrakileri(db, uretimEmriId, statuIdler)].map(([s, a]) => [s, a?.[0] ?? null]));
}

// 5419: sepet satırı, elle taşıma ve elle çıkış statü taşımaz, yalnız işlenmemiş malzemeyi düşer. Yerde aynı lottan işlem görmüş parça varken
// eksik yazılırsa eldeki parça işlenmemiş malzeme olarak eksiye düşer ve gittiği yerde olmayan malzeme açılır. İşlenmemiş yetiyorsa ya da işlem
// görmüş yoksa null. İstasyondaki partisiz stokta ikisi hep yan yanadır ve teslimi yazılmamış hammaddenin eksisi olağandır; orada da null. islenmemis verilmezse yerdeki serbest bakiye okunur.
export async function islenmisParcaNedeni(
  db: Db, yer: { malzemeId: number; konumId: number; partiId: number | null }, g: { istenen: string; islenmemis?: string; uretimEmriId?: number | null; islem?: IslenmisParcaIslemi },
): Promise<string | null> {
  const satirlar = await sorgular.yerdekiStatuler(db, yer.malzemeId, yer.konumId, yer.partiId);
  const islenmemis = binde(g.islenmemis ?? satirlar.find((x) => x.statuId === null)?.miktar ?? '0');
  const statuler = satirlar.flatMap((x) => (x.statuId === null ? [] : [x.statuId]));
  if (statuler.length === 0 || islenmemis >= binde(g.istenen)) return null;
  if (yer.partiId === null && await sorgular.istasyonYeriMi(db, yer.konumId)) return null;
  if (g.islem === 'cikis') return islenmisParcaEngeli(islenmemis > 0n ? bindenMetin(islenmemis) : null, null, 'cikis');
  const emir = await katildigiEmir(db, g.uretimEmriId ?? (yer.partiId === null ? null : (await sorgular.partiBul(db, yer.partiId))?.uretimEmriId ?? null));
  const siradaki = emir === null ? null : ayniAdim([...(await islenmislerinSiradakisi(db, emir, statuler)).values()]);
  return islenmisParcaEngeli(islenmemis > 0n ? bindenMetin(islenmemis) : null, siradaki);
}
