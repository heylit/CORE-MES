import type { IsMalzemeleriCevabi, IsMalzemesiIsteGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { birimliMiktar } from './gorunum.ts';
import { isteMiktari } from './is-malzeme-durumu.ts';
import { isMetni, type KontrolIsi } from './kontrol-kurallar.ts';
import { korumaliPost } from './ortak.tsx';

type IsSatiri = IsMalzemeleriCevabi['isler'][number];
type IsMalzemesi = IsSatiri['malzemeler'][number];
export const isteYolla = (g: IsMalzemesiIsteGovdesi) => korumaliPost<IsMalzemeleriCevabi>('/stok/teslim-kutusu/is-malzemeleri/iste', g);
export const isKalemi = (is: IsSatiri, m: IsMalzemesi) => ({ ad: m.ad ?? m.kod ?? `Malzeme #${m.malzemeId}`, is: isMetni(is) });
// Depo malzemeyi hangi raftan vereceğini kendi seçer; istek bulunduğu yeri yalnız not olarak taşır.
export const depodanIsteIsi = (istasyonId: number, buradaki: string, is: IsSatiri, m: IsMalzemesi, yolla: (g: IsMalzemesiIsteGovdesi) => Promise<unknown> = isteYolla): KontrolIsi => {
  const miktar = isteMiktari(m);
  return {
    ...isKalemi(is, m), anahtar: `i${is.uretimEmriId}-${is.opNo}-${m.malzemeId}`, miktar: birimliMiktar(miktar, m.birim), nereden: 'Depo', nereye: buradaki,
    yaz: (kaynakKimligi) => yolla({
      istasyonId, uretimEmriId: is.uretimEmriId, opNo: is.opNo, malzemeId: m.malzemeId, kaynakKonumId: m.yerler.find((y) => y.istasyonId === null)?.konumId ?? null, buEmrin: null, beklenenMiktar: miktar, kaynakKimligi,
    }),
  };
};
