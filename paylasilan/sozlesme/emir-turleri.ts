// zod taşımaz: istemci değer olarak ithal eder (eslint.config.js ZODSUZ).
// Emrin türü (kart #699): emrin ne için açıldığını söyleyen etikettir; iş emri adım türünden (IS_EMRI_TURLERI) ayrıdır, kural değiştirmez.
// 4322 a: "telafi" hurda ve red sonrası eksik adet için açılan emirdir; yalnız kendi açılış ucundan doğar, kaynak emre bağlıdır.
export const EMIR_TURLERI = ['seri', 'fai', 'numune', 'prototip', 'stok', 'rework', 'bakim_deneme', 'fason', 'telafi'] as const;
export const EMIR_TURU_ADLARI: Record<(typeof EMIR_TURLERI)[number], string> = {
  seri: 'Seri', fai: 'FAI', numune: 'Numune', prototip: 'Prototip', stok: 'Stoğa üretim', rework: 'Rework', bakim_deneme: 'Bakım ve deneme', fason: 'Fason',
  telafi: 'Telafi',
};
// 4322 a: elle seçilen türler (emir açma, tür değiştirme, bölme partisi, sipariş kalem partisi, rota türü, şablon süzgeci). Telafi bu
// listede yoktur: kalem partisi, rota türü ve tür değişimi kısıtları onu kabul etmez, telafi kaynağıyla birlikte açılır.
export const ELLE_SECILEN_TURLER = ['seri', 'fai', 'numune', 'prototip', 'stok', 'rework', 'bakim_deneme', 'fason'] as const satisfies readonly (typeof EMIR_TURLERI)[number][];
// 5453: "Rework" türündeki emir hammaddeyi ikinci kez düşer ve aynı parçayı ikinci kez ürün yazar; bu yüzden yeni kayda (emir, parti, rota,
// sipariş çeşidi) verilmez. Tür listeden silinmez: eski emir okunur, süzülür ve sürer.
export const YENI_KAYIT_TURLERI = ELLE_SECILEN_TURLER.filter((t) => t !== 'rework');
export const YENI_KAYIT_TUR_ADLARI = YENI_KAYIT_TURLERI.map((t) => [t, EMIR_TURU_ADLARI[t]] as const);
export const yeniKayitTuruMu = (tur: string): boolean => (YENI_KAYIT_TURLERI as readonly string[]).includes(tur);
export const REWORK_TURU_KAPALI = '"Rework" türünde yeni kayıt açılmaz; hammadde ikinci kez düşer. Rework, hatalı parçanın kendi üretim emrinden açılır.';
export const REWORK_CESIDI_KAPALI = 'Sipariş satırının üretim çeşidi "Rework"; bu türde yeni emir açılmaz. Satırın çeşidini değiştirin.';
// 3411 a: ürüne türüyle açılabilen rotalar; Seri'nin rotası ürünün Standart rotasıdır, ayrıca açılmaz. 4322: telafi kaynağın rotasını kullanır.
export const ROTA_ACILABILEN_TURLER = YENI_KAYIT_TURLERI.filter((t) => t !== 'seri');
// 3578: bölmede partiye elle seçilen rota ürünün yürürlükteki rotası değilse sunucunun 422 iletisi; istemci bunu Parti rotası alanının altında gösterir.
export const PARTI_ROTASI_GECERSIZ = 'Seçilen rota bu ürünün yürürlükteki rotası değil.';
