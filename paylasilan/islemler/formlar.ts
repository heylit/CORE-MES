// 4016 (Soru Merkezi, 30.11): okuma ve doldurma bütün rollerde; şablonun rol listesi daraltır. Doldurulan formu yalnız ilgilisi
// ve şablonun açtığı roller okur (4893). Onay müdürlerde ve kalitede;
// kişi kendi hazırladığını onaylayamaz. Şablon yazma yalnız yöneticide (hiçbir role verilmez).
export const FORMLAR_ISLEMLERI = ['formlar.oku', 'formlar.doldur', 'formlar.onayla', 'formlar.sablon-yaz'] as const;
