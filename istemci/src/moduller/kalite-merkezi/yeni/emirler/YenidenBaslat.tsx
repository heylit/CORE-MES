import { OnayPenceresi, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useLotuYenidenBaslat } from './emir-veri.ts';

// Kabulü durdurulan parçanın muayenesi buradan yeniden başlar; açık emir gerekmez.
export function YenidenBaslatPenceresi({ parcaNo, kapat }: { parcaNo: string; kapat: () => void }) {
  const { bildir } = useBildirim();
  const baslat = useLotuYenidenBaslat();
  const onayla = async () => {
    try {
      await baslat.mutateAsync(parcaNo);
      bildir('tamam', 'Sıkılaştırılmış muayeneyle yeniden başlatıldı');
    } catch (h) { bildir('hata', hataIletisi(h, 'Yeniden başlatılamadı.')); }
    kapat();
  };
  return (
    <OnayPenceresi acik baslik="Kabul muayenesini yeniden başlat" onayMetni="Yeniden başlat" yukleniyor={baslat.isPending} onayla={() => { void onayla(); }} vazgec={kapat}>
      <p>{parcaNo}: düzeltici faaliyet doğrulandıysa bu parça için kabul muayenesi <b>sıkılaştırılmış</b> olarak yeniden başlar.</p>
    </OnayPenceresi>
  );
}
