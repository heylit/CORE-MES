// 4886 D4b: mevzuat ve standart kaydının zod taşımayan sabitleri; istemci değer olarak buradan alır.
export const DIS_KAYNAK_TURLERI = ['kanun', 'yonetmelik', 'teblig', 'standart', 'musteri-sartnamesi'] as const;
export type DisKaynakTuru = (typeof DIS_KAYNAK_TURLERI)[number];
export const DIS_KAYNAK_TUR_ADLARI: Readonly<Record<DisKaynakTuru, string>> = {
  kanun: 'Kanun', yonetmelik: 'Yönetmelik', teblig: 'Tebliğ', standart: 'Standart', 'musteri-sartnamesi': 'Müşteri şartnamesi',
};
export const AZAMI_KONTROL_ARALIGI_AY = 120;

// Tarayıcının açacağı adresin kendisi sınanır: "java\nscript:" gibi yazımlar çözülünce ortaya çıkar. Kullanıcı adı taşıyan adres alınmaz.
export function guvenliBaglanti(metin: string): string | null {
  let adres: URL;
  try { adres = new URL(metin.trim()); } catch { return null; }
  return (adres.protocol === 'https:' || adres.protocol === 'http:') && adres.username === '' && adres.password === '' ? adres.href : null;
}
