export const anahtarlar = {
  gunPlani: (tarih: string) => ['sevkiyat', 'plan', tarih] as const,
  soforler: (tarih: string) => ['sevkiyat', 'soforler', tarih] as const,
  noktalar: ['sevkiyat', 'noktalar'] as const,
  araclar: ['sevkiyat', 'araclar'] as const,
  ozet: ['sevkiyat', 'ozet'] as const,
  bekleyenler: ['sevkiyat', 'bekleyenler'] as const,
  hafta: (baslangic: string) => ['sevkiyat', 'hafta', baslangic] as const,
  tumIsler: (baslangic: string, bitis: string) => ['sevkiyat', 'tum-isler', baslangic, bitis] as const,
  // 'tum-isler' köküyle başlar: kalemi değiştiren her komut iki okumayı birlikte yeniler.
  isler: (baslangic: string, bitis: string) => ['sevkiyat', 'tum-isler', 'tablo', baslangic, bitis] as const,
  urunSevkleri: (sorgu: string) => ['sevkiyat', 'urun-sevkleri', sorgu] as const,
  trafik: (tarih: string, dakika: number) => ['sevkiyat', 'trafik', tarih, dakika] as const,
  tekRota: (sorgu: string) => ['sevkiyat', 'tek-rota', sorgu] as const,
  arama: (metin: string) => ['sevkiyat', 'arama', metin] as const,
  firmalar: (metin: string) => ['sevkiyat', 'firmalar', metin] as const,
  logoIrsaliye: (idler: readonly number[]) => ['sevkiyat', 'logo-irsaliye', idler.join(',')] as const,
  // Kontrol listesinin bütün sorguları bu kökle başlar; kayıt ya da madde değişince birlikte yenilenir.
  kontrol: ['sevkiyat', 'kontrol'] as const,
  kontrolListesi: (gun: string) => ['sevkiyat', 'kontrol', 'liste', gun] as const,
  kontrolMaddeleri: ['sevkiyat', 'kontrol', 'maddeler'] as const,
  eksikListeler: ['sevkiyat', 'kontrol', 'eksikler'] as const,
  soforKimligi: (isId: number) => ['sevkiyat', 'sofor-kimligi', isId] as const,
};
