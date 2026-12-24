// SmartES işinin CORE emri olarak açılamama nedenleri; kod sunucunun alım kuralındandır (ALIM_EKSIKLERI). Kodda ":" sonrası sunucunun iletisidir.
export const ALIM_EKSIK_METINLERI: Readonly<Record<string, string>> = {
  'stok-yok': 'SmartES stok kodu çözülemedi',
  'kart-yok': 'Kart bağlı değil',
  'kart-ad': 'Kart adı SmartES’teki adla tutmuyor',
  'kart-farkli': 'Satırlar farklı kartlara düşüyor',
  'operasyon-kodu': 'Operasyon kodu okunamadı',
  'operasyon-tipi': 'Operasyon eşlemesi yok',
  'rota-yok': 'Kartın yürürlükte rotası yok',
  'rota-adimi': 'Rota adımı yok',
  adet: 'Adet yok',
  'core-acik-emir': 'Aynı parçanın CORE emri açık; çift sayım olmasın',
  'core-grubu': 'Grubun bir kısmı CORE’un gönderdiği emirden',
  'emir-acik': 'Grubun emri açık; yeni satır bekliyor',
  kisi: 'Senkronu açan kişi yok',
  acilamadi: 'Emir açılamadı',
  'bag-koptu': 'CORE emri silinmiş',
  'devir-yok': 'Önceki adımın açılış tabanı yok',
  taban: 'Açılış öncesi üretim yazılamadı',
  'parca-is-emri': 'İş emri rotanın yalnız bir kısmını taşıyor',
  'gecmis-sayim': 'Geçmiş sayım',
};
export function alimEksikMetni(eksik: string): string {
  const [kod = eksik, ...ek] = eksik.split(':');
  const metin = ALIM_EKSIK_METINLERI[kod] ?? kod;
  return ek.length === 0 ? metin : `${metin}: ${ek.join(':').trim()}`;
}
