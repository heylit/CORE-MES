import type { Db } from '#cekirdek/db.ts';
import type { UretimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import * as sorgular from '../sorgular.ts';
import { adlar, emirNoDe, emirNoHaritasi } from './ortak.ts';

// 4620 D1: Stok Merkezi > Üretim lotları listesi. Sayfalama D6'da (birleştirme ve süzgeçle); şimdilik en yeni lotlar sınırla.
export const URETIM_LOTLARI_SINIRI = 500;

export async function uretimLotlari(db: Db): Promise<UretimLotlariCevabi> {
  const satirlar = await sorgular.uretimLotlariListe(db, URETIM_LOTLARI_SINIRI + 1);
  const lotlar = satirlar.slice(0, URETIM_LOTLARI_SINIRI);
  const ad = await adlar(db, lotlar.map((l) => l.malzemeId));
  const nolar = await emirNoHaritasi(db, lotlar.map((l) => l.uretimEmriId));
  const akisAcik = await sistemAyariOku(db, 'stok.uretim-lotu-akisi');
  return {
    akisAcik,
    lotlar: lotlar.map((l) => ({ ...l, emirNo: emirNoDe(nolar, l.uretimEmriId), malzemeAd: ad.get(l.malzemeId) ?? null })),
    sinirda: satirlar.length > URETIM_LOTLARI_SINIRI,
  };
}
