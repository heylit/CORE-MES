// 4613 a: on bir sabit kategori; liste koddadır, ayardan eklenmez. PRJ müşteri işidir: kod öneki müşterinin kısaltmasıdır, öteki
// kategorilerde önek kategori kodudur. genel: yıl boyu tek "GEN" projesi açılabilen tekrar eden iç işler (26-IDR-GEN).
export const PROJE_KATEGORILERI = [
  { kod: 'PRJ', ad: 'Müşteri', aciklama: 'Müşteriye satılan, sözleşmeli ve faturalanan işler; teklif ve siparişten açılır.', genel: false },
  { kod: 'SAT', ad: 'Satış ve teklif', aciklama: 'Siparişe dönmemiş ihale, numune, fuar ve müşteri ziyareti.', genel: false },
  { kod: 'ARG', ad: 'Ar-Ge ve ürün geliştirme', aciklama: 'Müşterisi belli olmayan yeni ürün, prototip, hibe projesi.', genel: false },
  { kod: 'URT', ad: 'Üretim ve fabrika genel', aciklama: 'Siparişe yazılamayan sarf, kalibrasyon, hat kurulumu, bakım.', genel: true },
  { kod: 'GAR', ad: 'Garanti ve satış sonrası', aciklama: 'Teslim edilmiş işin garanti arızası, tamiri, yedek parçası.', genel: false },
  { kod: 'YAT', ad: 'Yatırım ve altyapı', aciklama: 'Makine alımı, tadilat, demirbaş, araç.', genel: false },
  { kod: 'IDR', ad: 'İdari işler ve ofis', aciklama: 'Kira, enerji, yemek, servis, güvenlik, temizlik, kırtasiye.', genel: true },
  { kod: 'MUH', ad: 'Muhasebe ve finans', aciklama: 'Vergi, SGK, banka, müşavirlik, denetim, sigorta.', genel: true },
  { kod: 'IKA', ad: 'İnsan kaynakları ve İSG', aciklama: 'İşe alım, eğitim, iş sağlığı ve güvenliği, etkinlik.', genel: true },
  { kod: 'BLG', ad: 'Bilgi işlem', aciklama: 'Lisans, sunucu, internet, donanım, teknik destek.', genel: true },
  { kod: 'DIG', ad: 'Diğer', aciklama: 'Yukarıdakilerin hiçbirine uymayan geçici iş.', genel: false },
] as const;
export const PROJE_KATEGORI_KODLARI = ['PRJ', 'SAT', 'ARG', 'URT', 'GAR', 'YAT', 'IDR', 'MUH', 'IKA', 'BLG', 'DIG'] as const;
export type ProjeKategorisi = (typeof PROJE_KATEGORI_KODLARI)[number];
export const MUSTERI_KATEGORISI: ProjeKategorisi = 'PRJ';
// Yıllık genel projenin kod eki; firma kısaltması olamaz (musteri-tedarikci kısaltma kuralı).
export const GENEL_PROJE_EKI = 'GEN';
export const kategoriAdi = (kod: string): string => PROJE_KATEGORILERI.find((k) => k.kod === kod)?.ad ?? kod;
export const genelOlurMu = (kod: string): boolean => PROJE_KATEGORILERI.some((k) => k.kod === kod && k.genel);
// Yıllık genel proje mi (26-URT-GEN): eki kalıpta sayacın yerinde durur, bu yüzden kodun ayrı bir parçasıdır.
export const genelProjeMi = (p: { kod: string; kategori: string }): boolean => genelOlurMu(p.kategori) && p.kod.split(/[._-]/).includes(GENEL_PROJE_EKI);
