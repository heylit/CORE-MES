import { useState } from 'react';
import type { IstasyonSepetiSatiri, TeslimCevabi, TeslimGonderGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { korumaliPost, useStokKomutu } from './ortak.tsx';
import { kaliteGovdesi } from './sepet-kalitesi.ts';
import { cevaptakiTeslimler, useTeslimEtiketi } from './teslim-etiketi.tsx';

// Okutulan kartın burada üretilen satırını tek dokunuşla gönderir; malzeme etiketi bu cihazda basılır, sonucu etiket iletisi söyler.
// İstek kimliği yalnız başarıdan sonra yenilenir: yeniden deneme ikinci teslim açmaz.
export function useKartGonder(uretimEmriId: number, sonra?: () => void) {
  const [kimlik, setKimlik] = useState(yeniIstekKimligi);
  const etiketle = useTeslimEtiketi();
  const { komut, onayPenceresi } = useStokKomutu((g: TeslimGonderGovdesi) => korumaliPost<TeslimCevabi>('/stok/teslimler/gonder', g).then((c) => { etiketle(cevaptakiTeslimler(c)); return c; }),
    null, () => { setKimlik(yeniIstekKimligi()); sonra?.(); });
  const gonder = (x: IstasyonSepetiSatiri, istasyonId: number, hedef: TeslimGonderGovdesi['hedef'], birak = false) => komut.mutate({
    malzemeId: x.malzemeId, miktar: x.miktar, partiId: x.partiId, statuId: x.statuId, kaynak: { istasyonId }, hedef, not: null, kaynakKimligi: kimlik, uretimEmriId, ...kaliteGovdesi(x), ...(birak ? { birak: true } : {}),
  });
  return { gonder, bekliyor: komut.isPending, onayPenceresi };
}
