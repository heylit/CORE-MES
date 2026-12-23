import type { HataliCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { useBildirim } from '../../../../ortak/arayuz/index.ts';
import { basilmadiMetni, useDogrudanBasim } from '../../../etiket-merkezi/disari.ts';

// 4694: hatalı ayrılınca teslim etiketiyle aynı yol: hatalı parçanın etiketi ve numarası değişen sağlamların malzeme kartı bu cihazın yazıcısına
// kendiliğinden gider; yazıcı ya da basma izni yoksa Basılacaklar'da bekler.
// Döner: basar ve terminal iletisine eklenecek metni verir (hangi lotun etiketi nerede); aynı yere giden iki etiket tek parçada söylenir.
// İletinin başında durur ve lotun hatalı mı sağlam mı olduğunu söyler: ileti dört satırda kesilir, operatör etiketi kasaya buna bakıp yapıştırır.
// 4891: terminal iletisi kaydı bekletmez, bu yüzden yalnız "gönderiliyor" der; basılıp basılmadığı yazıcının cevabıyla ayrı iletide söylenir.
export function useHataliEtiketi(): (c: HataliCevabi) => string {
  const hatali = useDogrudanBasim('hatali-parca', { sessiz: true });
  const kart = useDogrudanBasim('malzeme-karti', { sessiz: true });
  const { bildir } = useBildirim();
  return (c) => {
    const isler = [{ ad: c.karantinaLotu ? `${c.karantinaLotu.lotNo} hatalı` : 'hatalı parça', id: c.kayitId, basim: hatali }];
    if (c.saglamLotu) isler.push({ ad: `${c.saglamLotu.lotNo} sağlam`, id: c.saglamLotu.id, basim: kart });
    const yerler = new Map<string, string[]>();
    for (const { ad, basim } of isler) {
      const yer = basim.yazici !== null ? 'Etiket gönderiliyor' : `Etiket Basılacaklar'da (${basim.eksik === 'yetki' ? 'basma izni yok' : 'yazıcı seçili değil'})`;
      yerler.set(yer, [...(yerler.get(yer) ?? []), ad]);
    }
    const gidenler = isler.filter(({ basim }) => basim.yazici !== null);
    void Promise.all(gidenler.map(async ({ ad, id, basim }) => ({ ad, sonuc: await basim.gonder([id]) }))).then((sonuclar) => {
      const basilan = sonuclar.filter((s) => s.sonuc.durum === 'gitti').map((s) => s.ad);
      if (basilan.length > 0) bildir('tamam', `Etiket basıldı: ${basilan.join(', ')}`);
      for (const s of sonuclar) if (s.sonuc.durum !== 'gitti') bildir('hata', basilmadiMetni(`Etiket (${s.ad})`, s.sonuc));
    });
    return [...yerler].map(([yer, adlar]) => `${yer}: ${adlar.join(', ')}`).join(' · ');
  };
}
