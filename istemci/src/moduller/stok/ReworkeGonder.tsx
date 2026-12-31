import type { HataliGonderCevabi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme } from '../../ortak/arayuz/index.ts';
import type { ReworkParcasi } from '../../ortak/arayuz/rework-gonder-yuvasi.tsx';
import { miktarMetni } from './gorunum.ts';
import { gonderMetni } from '../kalite-merkezi/disari.ts';
import type { KontrolIsi } from './kontrol-kurallar.ts';
import { useKontrol } from './kontrol.tsx';
import { korumaliPost } from './ortak.tsx';

export const reworkIsi = (p: ReworkParcasi): Omit<KontrolIsi, 'yaz'> & { yaz: () => Promise<void> } => ({
  anahtar: `h${String(p.id)}`, ad: p.ad, bolunmez: p.ad, is: p.emirNo, miktar: `${miktarMetni(String(p.adet))} adet`, nereden: p.sonraki?.yer ?? 'Kalite', nereye: p.sonraki?.hedef ?? 'Rework', not: 'Hatalı parça', uyari: true,
  yaz: async () => { await korumaliPost<HataliGonderCevabi>(`/stok/hatali-parcalar/${String(p.id)}/reworke-gonder`, {}); },
});

// 5349: rework istasyonu belli olan parçayı bulunduğu listeden yollar.
export function ReworkeGonder({ parca, gonderildi }: { parca: ReworkParcasi; gonderildi: () => void }) {
  const kontrol = useKontrol({ baslik: 'Gönderiyor musunuz?', dugme: 'Gönder', isler: [reworkIsi(parca)], bitti: (yazilan) => { if (yazilan > 0) gonderildi(); } });
  const metin = gonderMetni(parca.sonraki?.hedef ?? null);
  // Satır da dokunulur: düğmenin ve kutunun dokunuşu satırı açmaz.
  return (
    <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} role="presentation">
      <Dugme tur="birincil" simge="truck" disabled={kontrol.suruyor || kontrol.yenileniyor} aria-label={`${parca.ad}: ${metin}`} onClick={() => kontrol.sor([reworkIsi(parca)])}>{metin}</Dugme>
      {kontrol.pencere}
    </span>
  );
}
