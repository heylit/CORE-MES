// 4016 (Soru Merkezi, 30.11): okuma ve doldurma bütün rollerde; şablonun rol listesi daraltır. Doldurulan formu yalnız ilgilisi
// ve şablonun açtığı roller okur (4893). Onay müdürlerde ve kalitede;
// kişi kendi hazırladığını onaylayamaz. Form hazırlama ve yayımlama müdürlerde ve kalitede, ayrı onay yok (4886). Bölüm adı ve
// kodu, numara öneki, yayımlanmış formu okuyanları genişletme ve Ortak Dosyalar'a ekleme yalnız yöneticide (hiçbir role verilmez).
export const FORMLAR_ISLEMLERI = ['formlar.oku', 'formlar.doldur', 'formlar.onayla', 'formlar.sablon-yaz', 'formlar.ayar-yaz'] as const;
