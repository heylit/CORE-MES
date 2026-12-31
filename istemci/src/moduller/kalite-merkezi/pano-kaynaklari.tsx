import { useQuery } from '@tanstack/react-query';
import type { GidisatOlcusu, IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import type { KmGirisBekleyenCevabi, KmHataliBekleyenCevabi, KmIlkParcaBekleyenCevabi, KmOzetCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { satirIsMi } from '#paylasilan/kaynakta-muayene.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { useKaynakBildir } from '../../ortak/arayuz/pano-baglami.ts';
import type { AnaSayfaKaynagi } from '../../ortak/rota/ana-sayfa.ts';
import { api } from '../../ortak/veri/api.ts';

// Rol panosu kaynakları (kart 1585, 4594 D4). Bugün görünümünün uçları ve sorgu anahtarları (aynı istek, aynı önbellek); ekran
// zinciri ithal edilmez, anahtarlar buraya yazılır. Kararlar Kalite Merkezi'nin Bugün görünümünde verilir.
const ILK_PARCA = ['kalite-merkezi', 'ilk-parca', 'bekleyenler'] as const;
const HATALI = ['kalite-merkezi', 'hatali', 'bekleyenler'] as const;
const GIRIS = ['kalite-merkezi', 'giris', 'bekleyenler'] as const;
const useIlkParca = () => useQuery({ queryKey: ILK_PARCA, queryFn: () => api.get<KmIlkParcaBekleyenCevabi>('/kalite-merkezi/ilk-parca/bekleyenler') });
const useHatali = () => useQuery({ queryKey: HATALI, queryFn: () => api.get<KmHataliBekleyenCevabi>('/kalite-merkezi/hatali/bekleyenler') });
const useGiris = () => useQuery({ queryKey: GIRIS, queryFn: () => api.get<KmGirisBekleyenCevabi>('/kalite-merkezi/giris/bekleyenler') });
const useOzet = () => useQuery({ queryKey: ['kalite-merkezi', 'ozet'], queryFn: () => api.get<KmOzetCevabi>('/kalite-merkezi/ozet') });
const sayi = (n: number): string => n.toLocaleString('tr-TR');
const BUGUN = '/kalite-merkezi';

// Satır adım başınadır (744 a); kalem emir sayar, ayrıntı adet.
export function ilkParcaKalemi(c: KmIlkParcaBekleyenCevabi): IsKalemi[] {
  if (c.emirler.length === 0) return [];
  const emir = new Set(c.emirler.map((e) => e.uretimEmriId)).size;
  const adet = c.emirler.reduce((t, e) => t + e.kararBekleyenAdet, 0);
  return [{ anahtar: 'ilk-parca', baslik: `${sayi(emir)} emir ilk parça kararı bekliyor`, ayrinti: `${sayi(adet)} adet karar bekliyor`, aciliyet: 'bekliyor',
    sonTarih: null, yol: BUGUN, eylem: 'Karar ver', neden: 'Kararsız ilk parçada seri üretim başlamaz.', adet: emir }];
}

export function hataliKalemi(c: KmHataliBekleyenCevabi): IsKalemi[] {
  if (c.kayitlar.length === 0) return [];
  return [{ anahtar: 'hatali', baslik: `${sayi(c.kayitlar.length)} hatalı parça kararı bekliyor`, ayrinti: 'Terminalde ayrılan parça', aciliyet: 'bugun',
    sonTarih: null, yol: '/kalite-merkezi/hatali-parcalar', eylem: 'Karar ver', neden: null, adet: c.kayitlar.length }];
}

// Giriş kontrolü: satın alma lotu, fason dönüşü ve kaynağında muayene birlikte sayılır; tanımlı muayene yalnız işi gelince (5526).
const girisSayisi = (c: KmGirisBekleyenCevabi): number =>
  c.kayitlar.length + c.fason.length + c.kaynakta.length + (c.muayeneler ?? []).filter((m) => satirIsMi(m, tesisGunu(Date.now()))).length;
export function girisKalemi(c: KmGirisBekleyenCevabi): IsKalemi[] {
  const n = girisSayisi(c);
  if (n === 0) return [];
  return [{ anahtar: 'giris', baslik: `${sayi(n)} giriş kontrolü bekliyor`, ayrinti: 'Satın alma, fason dönüşü ve kaynağında muayene', aciliyet: 'bugun',
    sonTarih: null, yol: BUGUN, eylem: 'Kontrol et', neden: 'Kontrolsüz malzeme karantinada kalır.', adet: n }];
}

export function uygunsuzlukKalemi(o: KmOzetCevabi): IsKalemi[] {
  if (o.acikUygunsuzluk === 0) return [];
  return [{ anahtar: 'uygunsuzluk', baslik: `${sayi(o.acikUygunsuzluk)} uygunsuzluk açık`, ayrinti: 'Kapanmamış kayıt', aciliyet: 'hafta',
    sonTarih: null, yol: '/kalite-merkezi/uygunsuzluklar', eylem: 'Aç', neden: null, adet: o.acikUygunsuzluk }];
}

export const uygunsuzlukOlcusu = (o: KmOzetCevabi): GidisatOlcusu[] =>
  [{ anahtar: 'acik-uygunsuzluk', ad: 'Açık uygunsuzluk', deger: o.acikUygunsuzluk, birim: 'kayıt', kiyas: null, plan: null, seri: [], dagilim: [] }];

// Karar bekleyen toplamı üç listenin hepsi gelince yazılır; biri gelmezse değer bilinmez.
export function kararOlcusu(i: KmIlkParcaBekleyenCevabi, h: KmHataliBekleyenCevabi, g: KmGirisBekleyenCevabi): GidisatOlcusu[] {
  const toplam = i.emirler.length + h.kayitlar.length + girisSayisi(g);
  return [{ anahtar: 'karar-bekleyen', ad: 'Karar bekleyen', deger: toplam, birim: 'kayıt', kiyas: null, plan: null, seri: [], dagilim: [] }];
}

function IlkParca() {
  const c = useIlkParca();
  useKaynakBildir(c.isError ? null : c.data === undefined ? undefined : ilkParcaKalemi(c.data));
  return null;
}
function Hatali() {
  const c = useHatali();
  useKaynakBildir(c.isError ? null : c.data === undefined ? undefined : hataliKalemi(c.data));
  return null;
}
function Giris() {
  const c = useGiris();
  useKaynakBildir(c.isError ? null : c.data === undefined ? undefined : girisKalemi(c.data));
  return null;
}
function Uygunsuzluk() {
  const o = useOzet();
  useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : uygunsuzlukKalemi(o.data));
  return null;
}
function UygunsuzlukOlcusu() {
  const o = useOzet();
  useKaynakBildir(o.isError ? null : o.data === undefined ? undefined : uygunsuzlukOlcusu(o.data));
  return null;
}
function KararOlcusu() {
  const i = useIlkParca();
  const h = useHatali();
  const g = useGiris();
  const hata = i.isError || h.isError || g.isError;
  useKaynakBildir(hata ? null : i.data === undefined || h.data === undefined || g.data === undefined ? undefined : kararOlcusu(i.data, h.data, g.data));
  return null;
}

// İşlemler eski kartlarınki: karar listeleri karar ucunun yetkisiyle (325 a), uygunsuzluk uyarısı kaydı yazanla, özet okuyanla.
export const anaSayfaKaynaklari: AnaSayfaKaynagi[] = [
  { anahtar: 'kalite-merkezi-ilk-parca-is', tur: 'is', baslik: 'İlk parça', simge: 'check', sira: 320, islem: 'kalite-merkezi.onayla', yolunda: 'İlk parça kararı bekleyen emir yok', masaustu: 'evet', kaynak: IlkParca },
  { anahtar: 'kalite-merkezi-hatali-is', tur: 'is', baslik: 'Hatalı parça', simge: 'alert', sira: 325, islem: 'kalite-merkezi.onayla', yolunda: 'Hatalı parça kararı bekleyen yok', masaustu: 'evet', kaynak: Hatali },
  { anahtar: 'kalite-merkezi-giris-is', tur: 'is', baslik: 'Giriş kontrolü', simge: 'box', sira: 330, islem: 'kalite-merkezi.onayla', yolunda: 'Giriş kontrolü bekleyen yok', masaustu: 'evet', kaynak: Giris },
  { anahtar: 'kalite-merkezi-uygunsuzluk-is', tur: 'is', baslik: 'Uygunsuzluk', simge: 'alert', sira: 340, islem: 'kalite-merkezi.yaz', gerek: ['kalite-merkezi.oku'], yolunda: 'Açık uygunsuzluk yok', masaustu: 'evet', kaynak: Uygunsuzluk },
  { anahtar: 'kalite-merkezi-karar-olcu', tur: 'gidisat', baslik: 'Karar', simge: 'check', sira: 300, islem: 'kalite-merkezi.onayla', widget: { ad: 'Karar bekleyen', yol: '/kalite-merkezi' }, masaustu: 'evet', kaynak: KararOlcusu },
  { anahtar: 'kalite-merkezi-uygunsuzluk-olcu', tur: 'gidisat', baslik: 'Uygunsuzluk', simge: 'alert', sira: 310, islem: 'kalite-merkezi.oku', widget: { ad: 'Açık uygunsuzluk', yol: '/kalite-merkezi' }, masaustu: 'evet', kaynak: UygunsuzlukOlcusu },
];
