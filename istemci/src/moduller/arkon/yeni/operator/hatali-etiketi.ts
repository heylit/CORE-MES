import type { HataliCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { useDogrudanBasim } from '../../../etiket-merkezi/disari.ts';

// 4694: hatalı ayrılınca teslim etiketiyle aynı yol: hatalı parçanın etiketi ve numarası değişen sağlamların malzeme kartı bu cihazın yazıcısına
// kendiliğinden gider; yazıcı ya da basma izni yoksa Basılacaklar'da bekler. Baskı düşerse kendi hata bildirimi çıkar, kayıt orada kalır.
// Döner: basar ve terminal iletisine eklenecek metni verir (hangi lotun etiketi nerede); aynı yere giden iki etiket tek parçada söylenir.
// İletinin başında durur ve lotun hatalı mı sağlam mı olduğunu söyler: ileti dört satırda kesilir, operatör etiketi kasaya buna bakıp yapıştırır.
export function useHataliEtiketi(): (c: HataliCevabi) => string {
  const hatali = useDogrudanBasim('hatali-parca', { sessiz: true });
  const kart = useDogrudanBasim('malzeme-karti', { sessiz: true });
  return (c) => {
    const isler = [{ ad: c.karantinaLotu ? `${c.karantinaLotu.lotNo} hatalı` : 'hatalı parça', id: c.kayitId, basim: hatali }];
    if (c.saglamLotu) isler.push({ ad: `${c.saglamLotu.lotNo} sağlam`, id: c.saglamLotu.id, basim: kart });
    const yerler = new Map<string, string[]>();
    for (const { ad, id, basim } of isler) {
      if (basim.yazici !== null) basim.bas([id]);
      const yer = basim.yazici !== null ? 'Etiket yazıcıda' : `Etiket Basılacaklar'da (${basim.eksik === 'yetki' ? 'basma izni yok' : 'yazıcı seçili değil'})`;
      yerler.set(yer, [...(yerler.get(yer) ?? []), ad]);
    }
    return [...yerler].map(([yer, adlar]) => `${yer}: ${adlar.join(', ')}`).join(' · ');
  };
}
