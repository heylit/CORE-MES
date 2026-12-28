import type { GoturulenAyrintisi } from '#paylasilan/sozlesme/stok.ts';
import { OnayPenceresi } from '../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';

// 5415: işlem, sevkiyat alanına götürülmüş ama deponun teslim almadığı parçayı da azaltıyorsa sunucu yazmadan sorar. Metin sunucunundur.
export function goturulenSorusu(hata: unknown): string | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'ONAY_GEREKLI') return null;
  return (hata.govde as { ayrinti?: Partial<GoturulenAyrintisi> }).ayrinti?.goturulen === undefined ? null : hata.govde.mesaj;
}
export function GoturulenPenceresi({ soru, yukleniyor, onayla, vazgec }: { soru: string | null; yukleniyor: boolean; onayla: () => void; vazgec: () => void }) {
  return (
    <OnayPenceresi acik={soru !== null} baslik="Parça götürüldü, teslim alınmadı" onayMetni="Yine de yaz" tehlikeli yukleniyor={yukleniyor} onayla={onayla} vazgec={vazgec}>
      <p>{soru}</p>
    </OnayPenceresi>
  );
}
