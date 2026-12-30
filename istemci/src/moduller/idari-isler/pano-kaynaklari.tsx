import { useQuery } from '@tanstack/react-query';
import type { BugunCevabi } from '#paylasilan/sozlesme/idari-isler.ts';
import type { GidisatOlcusu, IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import { useKaynakBildir } from '../../ortak/arayuz/pano-baglami.ts';
import type { AnaSayfaKaynagi } from '../../ortak/rota/ana-sayfa.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// Rol panosu kaynakları (kart 1585, 4594 D6). Bugün ekranının okuması ve sorgu anahtarı (kartlarla tek istek).
const useBugun = () => useQuery({ queryKey: anahtarlar.bugun, queryFn: () => api.get<BugunCevabi>('/idari-isler/bugun') });
const sayi = (n: number): string => n.toLocaleString('tr-TR');

// Süresi geçen kontrol önce; acil talep bugün, öteki açık talep ve yaklaşan kontrol, araç uyarısı haftalık.
export function idariKalemler(b: BugunCevabi): IsKalemi[] {
  const s = b.sayilar;
  const k: IsKalemi[] = [];
  if (s.gecenKontrol > 0) {
    k.push({ anahtar: 'gecen-kontrol', baslik: `${sayi(s.gecenKontrol)} periyodik kontrolün süresi geçti`, ayrinti: 'Ekipman ve tesis kontrolü', aciliyet: 'gecikmis',
      sonTarih: null, yol: '/idari-isler/periyodik', eylem: 'Planla', neden: 'Süresi geçen kontrol denetimde bulgu olur.', adet: s.gecenKontrol });
  }
  if (s.acilTalep > 0) {
    k.push({ anahtar: 'acil-talep', baslik: `${sayi(s.acilTalep)} acil tesis talebi açık`, ayrinti: null, aciliyet: 'bugun',
      sonTarih: null, yol: '/idari-isler/talepler', eylem: 'Talepleri aç', neden: null, adet: s.acilTalep });
  }
  const olagan = s.acikTalep - s.acilTalep;
  if (olagan > 0) {
    k.push({ anahtar: 'acik-talep', baslik: `${sayi(olagan)} tesis talebi açık`, ayrinti: null, aciliyet: 'hafta',
      sonTarih: null, yol: '/idari-isler/talepler', eylem: 'Talepleri aç', neden: null, adet: olagan });
  }
  if (s.yakinKontrol > 0) {
    k.push({ anahtar: 'yakin-kontrol', baslik: `${sayi(s.yakinKontrol)} periyodik kontrol yedi gün içinde`, ayrinti: null, aciliyet: 'hafta',
      sonTarih: null, yol: '/idari-isler/periyodik', eylem: 'Planla', neden: null, adet: s.yakinKontrol });
  }
  if (s.aracUyarisi > 0) {
    k.push({ anahtar: 'arac', baslik: `${sayi(s.aracUyarisi)} araçta muayene, sigorta ya da bakım zamanı`, ayrinti: null, aciliyet: 'hafta',
      sonTarih: null, yol: '/idari-isler/filo', eylem: 'Filoya bak', neden: null, adet: s.aracUyarisi });
  }
  return k;
}

export function idariOlculer(b: BugunCevabi): GidisatOlcusu[] {
  const s = b.sayilar;
  const olcu = (anahtar: string, ad: string, deger: number, birim: string): GidisatOlcusu =>
    ({ anahtar, ad, deger, birim, kiyas: null, plan: null, seri: [], dagilim: [] });
  return [
    olcu('acik-talep', 'Açık tesis talebi', s.acikTalep, 'talep'),
    olcu('bugun-kapanan', 'Bugün kapanan talep', s.bugunKapanan, 'talep'),
    olcu('kontrol', 'Geçen ya da yaklaşan kontrol', s.gecenKontrol + s.yakinKontrol, 'kontrol'),
  ];
}

function Isler() {
  const b = useBugun();
  useKaynakBildir(b.isError ? null : b.data === undefined ? undefined : idariKalemler(b.data));
  return null;
}
function Olcu() {
  const b = useBugun();
  useKaynakBildir(b.isError ? null : b.data === undefined ? undefined : idariOlculer(b.data));
  return null;
}

// Bugün ucunun yetkisiyle görünür (kartlarla aynı).
export const anaSayfaKaynaklari: AnaSayfaKaynagi[] = [
  { anahtar: 'idari-isler-is', tur: 'is', baslik: 'İdari işler', simge: 'wrench', sira: 350, islem: 'idari-isler.oku', yolunda: 'Açık tesis talebi ya da kontrol yok', masaustu: 'evet', kaynak: Isler },
  { anahtar: 'idari-isler-olcu', tur: 'gidisat', baslik: 'İdari işler', simge: 'wrench', sira: 350, islem: 'idari-isler.oku', kaynak: Olcu },
];
