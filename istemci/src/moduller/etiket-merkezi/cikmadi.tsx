import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BaskiDusumNedeni, CikmadiCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { api } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

// 3598: basılmış sayılan baskı çıkmadıysa işaretlenir; kayıt Basılacaklar'a döner. Basma kararı basanındır (etiket-merkezi.bas).
// Aynı baskı için istek kimliği korunur: ağ yinelemesi ikinci satır açmaz.
export function useCikmadi(): { isaretle: (baskiId: number, neden: BaskiDusumNedeni) => Promise<CikmadiCevabi>; bekliyor: boolean } {
  const istemci = useQueryClient();
  const m = useMutation({
    mutationFn: ({ baskiId, neden }: { baskiId: number; neden: BaskiDusumNedeni }) =>
      api.post<CikmadiCevabi>(`/etiket-merkezi/baskilar/${String(baskiId)}/cikmadi`, { neden }, { istekKimligi: yeniIstekKimligi() }),
    onSettled: () => {
      void istemci.invalidateQueries({ queryKey: anahtarlar.baskilar });
      void istemci.invalidateQueries({ queryKey: anahtarlar.bekleyenler });
      void istemci.invalidateQueries({ queryKey: anahtarlar.secim });
    },
  });
  return { isaretle: (baskiId, neden) => m.mutateAsync({ baskiId, neden }), bekliyor: m.isPending };
}
