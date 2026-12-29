import type { RolParcasi } from './tur.ts';

// Kalite merkezi (`kalite-merkezi`): bu modülün sayfa ve işlemlerinden hangi rolün neyi aldığı. Yalnız kullanıcı kararıyla değişir.
export const KALITE_MERKEZI: RolParcasi = {
  // 4877: hatalı parça kurulunun imzaları; CAM ve satın alma imzayı Onaylar sayfasından verir, majörde son imza Müdür'dedir.
  cam: ['kalite-merkezi.kurul-cam'],
  // 4881: denetim bulgusunun düzeltici faaliyetini Genel Müdür ya da yardımcısı kapatır.
  genel_mudur: ['kalite-merkezi.denetim-dofu-kapat', 'kalite-merkezi.kurul-genel-mudur', 'kalite-merkezi.oku', 'kalite-merkezi.onayla', 'sayfa.kalite-merkezi'],
  genel_mudur_yardimcisi: ['kalite-merkezi.denetim-dofu-kapat', 'kalite-merkezi.oku', 'kalite-merkezi.onayla', 'sayfa.kalite-merkezi'],
  kalite: [
    'kalite-merkezi.kurul-kalite', 'kalite-merkezi.oku', 'kalite-merkezi.onayla', 'kalite-merkezi.tedarikci-gor', 'kalite-merkezi.tedarikci-onayla',
    'kalite-merkezi.yaz', 'sayfa.kalite-merkezi',
  ],
  mudur: ['kalite-merkezi.kurul-kalite-yonetim', 'kalite-merkezi.oku', 'kalite-merkezi.onayla', 'sayfa.kalite-merkezi'],
  // 4513 madde 5: görme satın alma, Kalite ve planlama; form satın almada; yeniden açma yalnız yönetici bayrağında (satırsız).
  planlama_proje: ['kalite-merkezi.tedarikci-gor'],
  proses_muhendisi: ['kalite-merkezi.oku', 'sayfa.kalite-merkezi'],
  satin_alma: ['kalite-merkezi.kurul-satin-alma', 'kalite-merkezi.tedarikci-degerlendir', 'kalite-merkezi.tedarikci-gor'],
  satin_alma_muduru: ['kalite-merkezi.kurul-satin-alma'],
  uretim_muduru: ['kalite-merkezi.kurul-uretim', 'kalite-merkezi.oku', 'sayfa.kalite-merkezi'],
};
