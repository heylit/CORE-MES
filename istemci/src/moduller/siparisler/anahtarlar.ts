// Yazma sonrası liste önekiyle geçersiz kılınır; ayrıntı yazma cevabından yerine konur.
export const anahtarlar = {
  siparisListeleri: ['siparisler', 'siparis', 'liste'] as const,
  // Ana sayfa özeti sipariş listesi önekinin altındadır: sipariş yazınca o da yenilenir.
  ozet: ['siparisler', 'siparis', 'liste', 'ozet'] as const,
  siparisListe: (sorgu: object) => ['siparisler', 'siparis', 'liste', sorgu] as const,
  siparis: (id: number) => ['siparisler', 'siparis', 'ayrinti', id] as const,
  siparisDuzenle: (id: number) => ['siparisler', 'siparis', 'duzenle', id] as const,
  siparisSurumleri: (id: number) => ['siparisler', 'siparis', 'surumler', id] as const,
  // 3429-1: Akış modülünün cevabı (emir, sevk, fatura); sipariş yazınca ayrıntı önekiyle değil kendi anahtarıyla yenilenir.
  siparisAkisi: (id: number) => ['siparisler', 'siparis', 'akis', id] as const,
  // Sürümle: siparişin adedi ya da durumu değişince kalan ve gönderilebilirlik yeniden okunur.
  siparisIadeleri: (id: number, surum: number) => ['siparisler', 'siparis', 'iadeler', id, surum] as const,
  // 3429-3 G: Üretim Emirleri'nin cevabı (emir teslimi ile kalem termini farkı).
  terminOnerileri: (id: number) => ['siparisler', 'siparis', 'termin-onerileri', id] as const,
  siparisAsamalari: (idler: readonly number[]) => ['siparisler', 'siparis', 'liste', 'asama', idler] as const,
  // 3829: satış RFQ; yazınca liste önekiyle yenilenir, ayrıntı yazma cevabından konur.
  rfqListeleri: ['siparisler', 'rfq', 'liste'] as const,
  rfqListe: (sorgu: object) => ['siparisler', 'rfq', 'liste', sorgu] as const,
  rfq: (id: number) => ['siparisler', 'rfq', 'ayrinti', id] as const,
  rfqBelgeleri: (id: number) => ['siparisler', 'rfq', 'belgeler', id] as const,
  rfqToplantilari: (id: number) => ['siparisler', 'rfq', 'toplantilar', id] as const,
  // 3902: RFQ form şablonları; Sistem Ayarları > Formlar yazınca yerine konur.
  rfqFormSablonlari: ['siparisler', 'rfq', 'form-sablonlari'] as const,
  // 4324: teslim performansı; yalnız okuma, dönem ve firma ile ayrı önbelleklenir.
  teslimPerformansi: (sorgu: object) => ['siparisler', 'teslim-performansi', sorgu] as const,
  teklifBelgeleri: (id: number) => ['siparisler', 'teklif', 'belgeler', id] as const,
  teklifDuzenle: (id: number) => ['siparisler', 'teklif', 'duzenle', id] as const,
  teklifListeleri: ['siparisler', 'teklif', 'liste'] as const,
  teklifListe: (sorgu: object) => ['siparisler', 'teklif', 'liste', sorgu] as const,
  teklif: (id: number) => ['siparisler', 'teklif', 'ayrinti', id] as const,
  // 4612 a: müşterinin seçilebilir projeleri; teklif kaydı ve proje değişince yenilenir.
  teklifProjeleri: ['siparisler', 'teklif', 'proje-secenekleri'] as const,
  teklifProjeSecenekleri: (firmaId: number) => ['siparisler', 'teklif', 'proje-secenekleri', firmaId] as const,
  // 4935: sürüm formundaki onay sınırı yazısı.
  teklifOnaySiniri: ['siparisler', 'teklif', 'onay-siniri'] as const,
  // Deneme sunucuda koşar; geçerlilik ve istenen terminle ayrı önbelleklenir.
  teklifDenemesi: (id: number, sorgu: object) => ['siparisler', 'teklif', 'deneme', id, sorgu] as const,
  planTaslaklari: (id: number) => ['siparisler', 'teklif', 'plan-taslaklari', id] as const,
  adetDenemesi: (id: number, sorgu: object) => ['siparisler', 'teklif', 'adet', id, sorgu] as const,
  // Bütün tekliflerin satış taslakları; sürüm verilince ve termin onaylanınca yenilenir.
  atolyeTaslaklari: ['siparisler', 'teklif', 'atolye-taslaklari'] as const,
  // Projeler modülünün verisi; sipariş ayrıntısında yalnız okunur.
  // 3296-3 a: Reçete ve Rota'nın verisi; kalem partisinde rota seçmek için yalnız okunur.
  siparisProjeleri: (id: number) => ['siparisler', 'siparis', 'projeler', id] as const,
  // 3272: Üretim Emirleri'nin cevabı; onay penceresi ve "Proje ve emirler" kartı okur.
  siparisAcilisi: (id: number) => ['siparisler', 'siparis', 'acilis', id] as const,
  // Plan modülünün elle çarpanı (195 a); sipariş ayrıntısında okunur ve yazılır.
  siparisCarpani: (id: number) => ['siparisler', 'siparis', 'carpan', id] as const,
  // 3245 d: şablonlar ve antet; Sistem Ayarları > Formlar yazınca yenilenir. Form verisi sürüm ve KDV oranıyla önbelleklenir.
  teklifFormuAyari: ['siparisler', 'teklif-formu', 'ayar'] as const,
  siparisFormuAyari: ['siparisler', 'siparis-formu', 'ayar'] as const,
  siparisFormMetni: (id: number) => ['siparisler', 'siparis', 'form-metni', id] as const,
  teklifFormuVerisi: (id: number, sorgu: object) => ['siparisler', 'teklif', 'form', id, sorgu] as const,
  firmaSecimiHepsi: ['siparisler', 'firma-secimi'] as const,
  firmaSecimi: (ara: string, crm?: 'goster' | 'var') => ['siparisler', 'firma-secimi', ara, crm ?? null] as const,
  malzemeArama: (metin: string) => ['siparisler', 'malzeme-arama', metin] as const,
  birimSecenekleri: ['siparisler', 'birim-secenekleri'] as const,
  siparisBirimleri: ['siparisler', 'siparis-birimleri'] as const,
  odemeSecenekleri: ['siparisler', 'odeme-secenekleri'] as const,
};
