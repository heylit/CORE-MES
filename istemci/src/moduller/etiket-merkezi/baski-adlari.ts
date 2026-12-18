import type { BaskilarCevabi, SablonlarCevabi } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import { olcuYazisi } from './ozel-olcu.ts';

type Baski = BaskilarCevabi['baskilar'][number];
type Sonuc = Baski['sonuc'];

export const SONUC_ADLARI: Record<Sonuc, string> = { gonderildi: 'Gönderildi', indirildi: 'İndirildi', yazdirildi: 'Yazdırma açıldı', hata: 'Hata' };
export const SONUC_TONLARI: Record<Sonuc, RozetTonu> = { gonderildi: 'tamam', indirildi: 'bilgi', yazdirildi: 'bilgi', hata: 'hata' };
// Defter şablonu anahtarla tutar; kullanıcı ölçüyü ve adı tanır. Kalkmış şablon anahtarıyla görünür.
export function sablonAdi(liste: SablonlarCevabi | undefined, anahtar: string): string {
  const s = liste?.sablonlar.find((x) => x.anahtar === anahtar);
  return s ? `${s.ad} · ${olcuYazisi(s)}` : anahtar;
}

// 3598: "Çıkmadı" işaretli baskı basılmış sayılmaz ve kayıt Basılacaklar'a döner; satırda sonuç yerine bu görünür.
export const dusumAdi = (b: Baski): string | null => (b.dusum === 'usb-hatasi' ? 'Çıkmadı (USB hatası)' : b.dusum === 'cikmadi' ? 'Çıkmadı' : null);
// Yeniden basma yalnız kaydı olan satırda anlamlıdır; nedeni satırda yazar (fare üstü, dokunma ve ekran okuyucu için görünür).
export function yenidenBasmaNedeni(b: Baski): string | null {
  if (b.kayitTuru !== null && b.kayitIdler.length > 0) return null;
  return b.kayitSayisi === 0 ? 'Deneme etiketi: yeniden basılamaz' : 'Eski kayıt (emir düzeyi): yeniden basılamaz';
}
