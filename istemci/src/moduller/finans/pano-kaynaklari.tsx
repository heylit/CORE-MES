import { useQuery } from '@tanstack/react-query';
import type { FinansOzetiCevabi } from '#paylasilan/sozlesme/finans.ts';
import type { GidisatOlcusu, IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import { useKaynakBildir } from '../../ortak/arayuz/pano-baglami.ts';
import type { AnaSayfaKaynagi } from '../../ortak/rota/ana-sayfa.ts';
import { api } from '../../ortak/veri/api.ts';

// Rol panosu kaynakları (kart 1585, 4594 D5). Finans kartlarıyla aynı özet ucu ve sorgu anahtarı (tek istek).
const useOzet = () => useQuery({ queryKey: ['finans', 'ozet'], queryFn: () => api.get<FinansOzetiCevabi>('/finans/ozet') });
const sayi = (n: number): string => n.toLocaleString('tr-TR');
const tl = (tutar: string): string => `${Number(tutar).toLocaleString('tr-TR', { maximumFractionDigits: 0 })} TL`;

export function finansKalemleri(o: FinansOzetiCevabi): IsKalemi[] {
  const k: IsKalemi[] = [];
  if (o.gecikenTahsilat.sayi > 0) {
    k.push({ anahtar: 'geciken-tahsilat', baslik: `${sayi(o.gecikenTahsilat.sayi)} tahsilatın vadesi geçti`, ayrinti: `Toplam ${tl(o.gecikenTahsilat.tutarTl)}`,
      aciliyet: 'gecikmis', sonTarih: null, yol: '/finans/firmalar', eylem: 'Firmalara bak', neden: 'Geciken tahsilat nakdi daraltır.' });
  }
  if (o.yaklasanOdeme.sayi > 0) {
    k.push({ anahtar: 'yaklasan-odeme', baslik: `${sayi(o.yaklasanOdeme.sayi)} ödemenin vadesi 7 gün içinde`, ayrinti: `Toplam ${tl(o.yaklasanOdeme.tutarTl)}`,
      aciliyet: 'hafta', sonTarih: null, yol: '/finans/kayitlar', eylem: 'Listele', neden: null });
  }
  return k;
}

// Halkada tutar bin TL'ye yuvarlanır (halka içinde uzun sayı sığmaz); kuruşlu tutar finans sayfasındadır. Nakit kuru eksikse null.
const binTl = (t: string | null): number | null => (t === null ? null : Math.round(Number(t) / 1000));
export function finansOlculeri(o: FinansOzetiCevabi): GidisatOlcusu[] {
  const olcu = (anahtar: string, ad: string, deger: number | null, birim: string): GidisatOlcusu =>
    ({ anahtar, ad, deger, birim, kiyas: null, plan: null, seri: [], dagilim: [] });
  return [
    olcu('nakit', 'Nakit, kasa ve banka', binTl(o.nakitTl), 'bin TL'),
    olcu('alacak', 'Alacak', binTl(o.alacakTl), 'bin TL'),
    olcu('borc', 'Borç', binTl(o.borcTl), 'bin TL'),
    olcu('portfoy-cek', 'Portföydeki çek ve senet', o.portfoyCek.sayi, 'adet'),
  ];
}

function Isler() {
  const o = useOzet();
  useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : finansKalemleri(o.data));
  return null;
}
function Olcu() {
  const o = useOzet();
  useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : finansOlculeri(o.data));
  return null;
}

// Uç finans.oku ister; kartlarla aynı.
export const anaSayfaKaynaklari: AnaSayfaKaynagi[] = [
  { anahtar: 'finans-is', tur: 'is', baslik: 'Finans', simge: 'lira', sira: 500, islem: 'finans.oku', yolunda: 'Vadesi geçen tahsilat ya da yaklaşan ödeme yok', kaynak: Isler },
  { anahtar: 'finans-olcu', tur: 'gidisat', baslik: 'Finans', simge: 'lira', sira: 500, islem: 'finans.oku', kaynak: Olcu },
];
