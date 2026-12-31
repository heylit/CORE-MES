import { useQuery } from '@tanstack/react-query';
import type { KapiCevabi } from '#paylasilan/sozlesme/nizamiye.ts';
import type { GidisatOlcusu, IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import { useKaynakBildir } from '../../ortak/arayuz/pano-baglami.ts';
import type { AnaSayfaKaynagi } from '../../ortak/rota/ana-sayfa.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

// Rol panosu kaynakları (kart 1585, 4594 D6). Kapı ekranıyla aynı okuma ve sorgu anahtarı; ziyaretçi adı panoya çıkmaz, yalnız sayı.
const useKapi = () => useQuery({ queryKey: anahtarlar.kapi, queryFn: () => api.get<KapiCevabi>('/nizamiye/kapi') });
const sayi = (n: number): string => n.toLocaleString('tr-TR');

export function kapiKalemi(k: KapiCevabi): IsKalemi[] {
  if (k.beklenen.length === 0) return [];
  return [{ anahtar: 'beklenen', baslik: `${sayi(k.beklenen.length)} ziyaretçi bekleniyor`, ayrinti: 'Bugün ve gecikmiş, giriş yapmamış', aciliyet: 'bugun',
    sonTarih: null, yol: '/nizamiye', eylem: 'Kapıya git', neden: null, adet: k.beklenen.length }];
}

export function kapiOlculeri(k: KapiCevabi): GidisatOlcusu[] {
  const olcu = (anahtar: string, ad: string, deger: number, birim: string): GidisatOlcusu =>
    ({ anahtar, ad, deger, birim, kiyas: null, plan: null, seri: [], dagilim: [] });
  return [
    olcu('beklenen', 'Beklenen ziyaretçi', k.beklenen.length, 'kişi'),
    olcu('iceride', 'İçerideki ziyaretçi', k.iceride.length, 'kişi'),
    olcu('bos-kart', 'Boş ziyaretçi kartı', k.bosKartlar.length, 'kart'),
  ];
}

function Kapi() {
  const k = useKapi();
  useKaynakBildir(k.isError ? null : k.data === undefined ? undefined : kapiKalemi(k.data));
  return null;
}
function Olcu() {
  const k = useKapi();
  useKaynakBildir(k.isError ? null : k.data === undefined ? undefined : kapiOlculeri(k.data));
  return null;
}

// Kapı ucunun yetkisiyle görünür (kartlarla aynı). Sıra sondadır: birçok kaynağı gören kişide önce üretim gelir, kapı sayıları en sonda.
export const anaSayfaKaynaklari: AnaSayfaKaynagi[] = [
  { anahtar: 'nizamiye-is', tur: 'is', baslik: 'Kapı', simge: 'user', sira: 900, islem: 'nizamiye.oku', yolunda: 'Beklenen ziyaretçi yok', masaustu: 'evet', kaynak: Kapi },
  { anahtar: 'nizamiye-olcu', tur: 'gidisat', baslik: 'Kapı', simge: 'user', sira: 900, islem: 'nizamiye.oku', kaynak: Olcu },
];
