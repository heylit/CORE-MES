// Üretim Hazırlık (Arkon) sekmeleri (4487). Menü dört maddedir (sayfalar/arkon.ts); eski sayfalar Hazırlık, Üretim ve Raporlar'ın
// sekmesidir. Sayfa dosyası yalnız sayfa ve ikinci menü verdiği için (sayfalar.test.ts) sekme kuralları buradadır.

// Pano'yu (ve Raporlar'ı) gören Arkon rolleri; Pano'nun eski menü maddesinin kapısı.
export const ARKON_PANO_ROLLERI = ['arkon.hazirlik', 'arkon.kalite', 'arkon.amir', 'arkon.bakim', 'arkon.yonetici'] as const;

// Eski sayfaların TMI işlem kapısı; her sekme bu kapıyla ve kendi Arkon sayfa yetkisiyle görünür (istemci arkon/yeni/sayfalar.ts
// sekmeAcikMi). Sekmeli sayfanın menü maddesi sekmelerinin kapılarının birleşimidir; eşitliği ve rol matrisiyle uyumu sunucu arkon/kurallar.test.ts denetler.
export const ARKON_SEKME_KAPILARI = {
  'hazirlik-isler': { islem: 'arkon.hazirlik', veya: ['arkon.planlama', 'arkon.yonetici'] },
  // Onayı yalnız kalite ve yönetici verir (pkg.approve).
  kalite: { islem: 'arkon.kalite', veya: ['arkon.yonetici'] },
  pano: { islem: 'arkon.planlama', veya: ARKON_PANO_ROLLERI },
  // Kuyruk yetkisiyle gören, sıra yetkisi yoksa salt okunur görür (4082; istemci arkon/yeni/sayfalar.ts planKuyruguSaltMi).
  planlama: { islem: 'arkon.planlama', veya: ['arkon.hazirlik', 'arkon.amir', 'arkon.yonetici', 'sayfa.kuyruk'] },
  // Sunucudaki anomali uçları da bu dört işlemi ister (kart #1193, 2421-4 a).
  anomali: { islem: 'arkon.hazirlik', veya: ['arkon.planlama', 'arkon.amir', 'arkon.yonetici'] },
  bakim: { islem: 'arkon.bakim', veya: ['arkon.amir', 'arkon.yonetici'] },
  raporlar: { islem: 'arkon.planlama', veya: ARKON_PANO_ROLLERI },
  // TMI ekranıdır; Arkon sayfa yetkisi yoktur, yalnız bu işlemle görünür.
  aktarim: { islem: 'arkon.yansima-oku' },
} as const satisfies Readonly<Record<string, { islem: string; veya?: readonly string[] }>>;
export type ArkonSekmesi = keyof typeof ARKON_SEKME_KAPILARI;
// Sekmeli sayfa -> sekmeleri, sekme şeridindeki sırayla.
export const ARKON_SEKMELI_SAYFALAR = {
  hazirlik: ['hazirlik-isler', 'kalite'], uretim: ['pano', 'planlama', 'anomali', 'bakim'], raporlar: ['raporlar', 'aktarim'],
} as const satisfies Readonly<Record<string, readonly ArkonSekmesi[]>>;

