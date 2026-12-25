// Okuma sayfası olana ya da sayfasız `belge-merkezi.oku` verilene açıktır. Yaz belge açar, düzenler, taslak revizyon ekler ve siler,
// bağ kurar ve kaldırır; yayınla revizyonu geçerli yapar (yayınlanan dosya değişmez).
// Yönetim belgeleri (prosedür, talimat; 4886) ayrı işlemlerdedir: oku yayımlananı okur, yaz belge ve taslak sürüm hazırlar, yayimla sürümü yürürlüğe alır ve
// belgeyi yürürlükten kaldırır. Yayımlama rolün kendi satırını ister; yönetici bayrağı yetmez (servis denetler).
export const BELGE_MERKEZI_ISLEMLERI = ['belge-merkezi.oku', 'belge-merkezi.yaz', 'belge-merkezi.yayinla', 'belge-merkezi.yonetim-oku', 'belge-merkezi.yonetim-yaz', 'belge-merkezi.yonetim-yayimla'] as const;
