// Ortak Dosyalar klasör, dosya ve klasör yetkisini başka modüle açmaz (ADR 0030): bunlar yalnız bu modülün uçlarından ve kişinin düzeyiyle
// okuyan seçici işlevlerinden (seçici eki) okunur.
// Kayda bağlı klasörler (kart 3288, ADR 0030 eki): kaynak modüllerin olay dinleyicileri ve mevcut kayıt kaynağı sunucu/kablolama.ts'te
// bunlarla bağlanır. Windows paylaşımı bağlayıcısı ayrı kart ve ADR'dir.
export { kayitEsitle, kayitKaynagiKaydet, kayitKlasoruAc, kayitKlasoruAdiniGuncelle, kayitKlasoruArsivle } from './kayit-klasorleri.ts';
export type { KayitKaynagi, KlasorSonucu } from './kayit-klasorleri.ts';
// 4102-5 b (ADR 0030 eki): Formlar yayınladığı PDF'i "Form şablonları" altındaki bölüm klasörüne ekler; yetki Formlar'ın ucundadır.
export { formBolumuAdiniEsitle, formBolumuKlasoru, formBolumuneDosyaEkle } from './kayit-klasorleri.ts';
export type { FormBolumu } from './kayit-klasorleri.ts';
export { toplantiKlasoruAdiniEsitle, toplantiKlasorunaDosyaEkle } from './kayit-klasorleri.ts';
export type { ToplantiKlasoru } from './kayit-klasorleri.ts';
export type { FirmaBilgisi, KayitZinciri, ProjeBilgisi, RfqBilgisi, SiparisBilgisi } from './kurallar.ts';
export { planSaati } from './kurallar.ts';
// Hazır listeler (kart 3390): sağlayıcılar kablolama.ts'te kaynakların `disari.ts`'inden kurulur.
export { aramaUyar, hazirSaglayiciKaydet } from './hazir-listeler.ts';
export type { HazirKayitSonucu, HazirSaglayici } from './hazir-listeler.ts';
// Kart 3443: müşteri ve proje adları ile seçici listesi, kalıcı silmenin dört göz ayarı; ikisi de kablolama.ts'te bağlanır.
export { musteriProjeKaynagiKaydet } from './musteri-proje.ts';
export type { MusteriProjeKaynagi } from './musteri-proje.ts';
export { silmeDortGozOkuyucuKaydet, silmeSonucuDinleyiciKaydet } from './kalici-silme.ts';
export type { SilmeSonucu } from './kalici-silme.ts';
// 3468-1: aynı dosya uyarısı; kablolama Çizim Merkezi ile iki yönde bağlar.
export { ayniDosyaKaynagiKaydet, klasordekiYerler } from './ayni-dosya.ts';
export type { AyniDosyaKaynagi } from './ayni-dosya.ts';
// 3571 (ADR 0030 seçici eki): başka modülün seçicisi kişinin kendi düzeyiyle okur; yetki açılmaz, görünmeyen null döner.
export { kisininGorebildigiDosya, kisininKayitKlasoruDosyalari, kisininKlasorDosyalari, kisininSecebildigiKlasorler } from './secici.ts';
export type { KayitKlasoruDosyasi, SecilebilirDosya, SecilebilirKlasor, SecilenOrtakDosya } from './secici.ts';
// 4179 a: dosya alanının kayıt bağı genel aramanın modül kaynaklarıyla doğrulanır; kaynaklar kablolama.ts'te bağlanır.
export { kayitBagiKaynaklariKaydet } from './belge-turleri.ts';
// 4517 a (ADR 0030 eki): satın alma, ürettiği Teklif Talep Formu ve Sipariş Emri PDF'ini ve teklife eklenen proformayı talebin
// "Satın alma" klasörüne yazdırır; yetki satın almanın ucundadır. Hata satın alma kaydını durdurmaz (ara nokta, açılamayan satırı).
export { satinAlmaDosyasiGuncelMi, satinAlmaKaydiYazilamadi, satinAlmaTalebiArsivle, satinAlmaTalebineDosyaEkle } from './kayit-klasorleri.ts';
export type { SatinAlmaDosyasi, SatinAlmaTalebi } from './kayit-klasorleri.ts';
// 4589 b (ADR 0030 eki): kalite, GKK formu PDF'ini "Giriş kontrolü (GKK) > yyyy-aa" klasörüne yazdırır; yetki kalitenin ucundadır.
// Yeniden dene PDF'i kaliteden yeniden ürettirir (üretici kablolama.ts'te bağlanır).
export { gkkDosyaEkle, gkkKaydiYazilamadi, gkkUreticiKaydet } from './kayit-klasorleri.ts';
export type { GkkBelgesi, GkkUretici } from './kayit-klasorleri.ts';
// 4612 a: silinen teklifin projesine dosya yüklenmişse proje arşive gitmez (kablolama/projeler.ts).
export { projeyeBagliDosyaVarMi } from './sorgular.ts';
