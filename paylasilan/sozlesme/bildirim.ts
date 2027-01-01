import { z } from 'zod';
import type { Islem } from '../islemler.ts';
import { listeCevapSemasi, listeSorguAlanlari, sayfaSorguAlanlari } from '../liste.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { kayitYoluMu } from '../sayfa-tanimi.ts';
import { zamanSemasi } from '../zaman.ts';
import { CAGRI_EKIPLERI } from './durus-nedenleri.ts';
import { KADEME_ADLARI, KADEME_KAYNAKLARI, KADEME_KAYNAK_ANAHTARLARI, type KademeKaynagi, type KademeKaynagiTanimi, type KademeTuruAdi, kademeTuru, kaynakKademeleri } from './kademe-sabitleri.ts';

// Bildirim merkezi: kişiye gelen kalıcı haberler (zil). Kişi her zaman oturumdan gelir: adres ve gövde başka kişiyi seçemez,
// başkasının bildirimi hiçbir uçtan dönmez. Olay türünü üreten modüldür; bu modül olayın anlamını bilmez, yalnız taşır.

export const BILDIRIM_ONEMLERI = ['bilgi', 'uyari', 'acil'] as const;
export type BildirimOnemi = (typeof BILDIRIM_ONEMLERI)[number];
// 2174-2 a: sınıf, önemden ayrı eksendir. Görev ve hatırlatma, kaynağın işi yapılınca bütün alıcılarda yapıldı olur
// (`bildirimKapat`); bilgi okununca biter.
export const BILDIRIM_SINIFLARI = ['gorev', 'hatirlatma', 'bilgi'] as const;
export type BildirimSinifi = (typeof BILDIRIM_SINIFLARI)[number];
export const BILDIRIM_KANALLARI = ['mesaj', 'eposta'] as const;
export type BildirimKanali = (typeof BILDIRIM_KANALLARI)[number];

export interface BildirimTuruTanimi {
  // Ekranda görünen ad.
  baslik: string;
  onem: BildirimOnemi;
  // Verilmezse bilgi. Görev yalnız kaynak modül işi yapılınca `bildirimKapat` çağırıyorsa verilir; çağırmayan türde görev
  // Görevlerim'de hiç kapanmadan kalırdı.
  sinif?: BildirimSinifi;
  // Kim alır: bu işlemlerden birini taşıyan etkin her kişi. Kayda bağlı kişi (talebi açan gibi) çağıran modülce ayrıca verilir.
  alanIslemler: readonly Islem[];
  // Bildirimin açtığı ekran: gönderilen yol bu yol ya da altıdır. Alıcı rollerin bu ekranı açabildiğini
  // `araclar/bildirim-yollari.test.ts` ölçer; alıcıyı işlem, ekranı sayfa işlemi seçtiği için ikisi ayrışabiliyordu.
  yol: `/${string}`;
  // E-posta tetikleyicisi ayarlanmadıysa geçen kanallar; uygulama kanalı hep açıktır.
  varsayilan: Record<BildirimKanali, boolean>;
  // Verilirse bildirim, Bildirim yönetimi ayarlanmadıkça "Okudum, anladım" denene dek kalır (3303-2 a).
  onayIstenir?: true;
  // 3619 b (kullanıcı kararı): olay kapalıyken görev sınıfı da Gelenler'e yazılmaz (Risk K1 istisnası). Yalnız bu bayrağı taşıyan tür;
  // öteki görev türleri kapalıyken yine Gelenler'e düşer.
  kapaliykenYazilmaz?: true;
  // 5046: onaya gönderenin beklediği cevap (onay, ret, geri gönderme). Olay kapalıyken de Gelenler'e düşer; e-posta, telefon ve ekran ortası
  // yalnız olay açıkken gider. Yalnız kayda bağlı (alan işlemi olmayan) bilgi türünde durur.
  onaySonucu?: true;
}

// Birinci aşamanın dört olayı (221 a). Anahtar `<modül>.<olay>`; modül adı kaynak modüldür.
const ELLE_TANIMLI_TURLER = {
  // 3448: toplantı daveti, değişikliği ve iptali katılımcılara gider (kayda bağlı kişi, alan işlemi yok); yapan kendisi almaz.
  'toplantilar.davet': { baslik: 'Toplantıya davet edildin', onem: 'bilgi', alanIslemler: [], yol: '/profil/toplantilarim', varsayilan: { mesaj: false, eposta: true } },
  'toplantilar.degisti': { baslik: 'Toplantı değişti', onem: 'bilgi', alanIslemler: [], yol: '/profil/toplantilarim', varsayilan: { mesaj: false, eposta: true } },
  'toplantilar.iptal': { baslik: 'Toplantı iptal edildi', onem: 'uyari', alanIslemler: [], yol: '/profil/toplantilarim', varsayilan: { mesaj: false, eposta: true } },
  // 3842 a: aksiyon sorumlusuna görev (aksiyon bitince ya da iptal edilince kapanır), son tarihten bir gün önce ve gecikince hatırlatma;
  // tutanak kapanınca katılımcılara özet. Kayda bağlı kişi; yapan kendisi almaz.
  'toplantilar.aksiyon': { baslik: 'Toplantıda sana iş verildi', onem: 'bilgi', sinif: 'gorev', alanIslemler: [], yol: '/profil/toplantilarim', varsayilan: { mesaj: false, eposta: false } },
  'toplantilar.aksiyon-yaklasti': { baslik: 'Toplantı aksiyonunun son tarihi yarın', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: [], yol: '/profil/toplantilarim', varsayilan: { mesaj: false, eposta: false } },
  'toplantilar.aksiyon-gecikti': { baslik: 'Toplantı aksiyonu gecikti', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: [], yol: '/profil/toplantilarim', varsayilan: { mesaj: false, eposta: false } },
  'toplantilar.tutanak': { baslik: 'Toplantı tutanağı kapandı', onem: 'bilgi', alanIslemler: [], yol: '/profil/toplantilarim', varsayilan: { mesaj: false, eposta: false } },
  // 4507 (6.1): talep açılınca satın almaya görev; talep işleme alınınca (İşlemde) satın alma kendi transaction'ında kapatır. Açan kendisi almaz.
  // E-postada yalnız talep numarası (başlık ve kalem yok).
  'satin-alma.talep-acildi': {
    baslik: 'Yeni satın alma talebi', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false },
  },
  // 4509 (madde 9): teslimi tamamlanan sipariş satın almaya değerlendirme görevidir; değerlendirilince ya da artık beklemeyince kapanır.
  // Alıcı siparişin kararını veren satın almacı, o artık almıyorsa satın-alma.yaz taşıyanlar. E-postada yalnız sipariş no; kullanıcı "maili gider" dedi.
  'satin-alma.siparis-degerlendirme-bekliyor': {
    baslik: 'Sipariş değerlendirme bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/siparisler', varsayilan: { mesaj: true, eposta: true },
  },
  'satin-alma.talep-onay-bekliyor': {
    // 2432: karar verilince (onay, ret, iptal ya da onaydan çıkış) satın alma kendi transaction'ında kapatır.
    // 4665: talep onayı talebin sayfasını (/satin-alma/talepler), karar ve sipariş değişikliği onayı Onaylar'ı açar; kök ikisini kapsar.
    baslik: 'Satın alma talebi onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['satin-alma.onayla'], yol: '/satin-alma', varsayilan: { mesaj: false, eposta: true },
  },
  // Talebin 1. onayı; 2. onayın görevi bu verilince açılır.
  'satin-alma.planlama-onayi-bekliyor': {
    baslik: 'Satın alma talebi 1. onay (planlama) bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['satin-alma.planlama-onayi'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: true },
  },
  // 4686: kararı onaylanan talebin siparişi verilecek. Görevdir: sipariş verilince, öneri onaya düşünce ya da talep onaydan çıkınca kapanır.
  'satin-alma.siparis-bekliyor': {
    baslik: 'Onaylanan talep sipariş bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false },
  },
  // 4686: sipariş verildi; talebi açana ve talep edene gider (kayda bağlı kişi, alan işlemi yok).
  'satin-alma.siparis-verildi': {
    baslik: 'Satın alma talebin sipariş edildi', onem: 'bilgi', alanIslemler: [], yol: '/taleplerim', varsayilan: { mesaj: false, eposta: false },
  },
  // TMI A2: onay ve ret, talebi açana ve talep edene gider (kayda bağlı kişi, alan işlemi yok); onaylayan kendisi almaz.
  'satin-alma.talep-onaylandi': {
    baslik: 'Satın alma talebin onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/taleplerim', varsayilan: { mesaj: false, eposta: true },
  },
  'satin-alma.talep-reddedildi': {
    baslik: 'Satın alma talebin reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/taleplerim', varsayilan: { mesaj: false, eposta: true },
  },
  // 4321 a (D3): plan canlıya alınırken malzemenin gereken tarihi ayardaki eşik kadar (satin-alma.ihtiyac-kayma-gun) ileri ya da öne kayınca;
  // malzeme başına günde bir. Satın almacıya termin takibi; malzemenin açık talebini açana ve talep edene ayrı tür (yolu Taleplerim).
  'satin-alma.ihtiyac-kaydi': {
    baslik: 'Malzemenin ihtiyaç tarihi kaydı', onem: 'uyari', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/siparisler', varsayilan: { mesaj: false, eposta: false },
  },
  'satin-alma.talep-ihtiyaci-kaydi': {
    baslik: 'Talebindeki malzemenin ihtiyaç tarihi kaydı', onem: 'bilgi', alanIslemler: [], yol: '/taleplerim', varsayilan: { mesaj: false, eposta: false },
  },
  // 4898: talebe bağlı üretim emri iptal edildi, talep açık. Görevdir: satın alma talebi kapatır ya da sürdürür. Talep başına tek satır;
  // talep kapanınca, teslimi tamamlanınca ya da kalemin emri değişince kapanır.
  'satin-alma.emir-iptal': {
    baslik: 'Talebin üretim emri iptal edildi', onem: 'uyari', sinif: 'gorev', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false },
  },
  // 2432: satın alma hatırlatmaları. Satın almanın periyodik işi açar, koşul kalkınca kapatır (tek kayıt tek hatırlatma).
  'satin-alma.hatirlatma-ihtiyac-yaklasiyor': { baslik: 'Talebin ihtiyaç tarihi yaklaşıyor', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false } },
  // 4665: anahtar aynı (kişi tercihleri korunur); anlamı talep onayının süreyi aşması, alıcı onay yetkisi olanlar ve vekilleri.
  'satin-alma.hatirlatma-taslak-bekliyor': { baslik: 'Talep onayı bekliyor', onem: 'bilgi', sinif: 'hatirlatma', alanIslemler: ['satin-alma.onayla'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false } },
  'satin-alma.hatirlatma-planlama-onayi': { baslik: 'Talebin 1. onayı bekliyor', onem: 'bilgi', sinif: 'hatirlatma', alanIslemler: ['satin-alma.planlama-onayi'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false } },
  'satin-alma.hatirlatma-teklif-cevapsiz': { baslik: 'Teklif isteği cevapsız', onem: 'bilgi', sinif: 'hatirlatma', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false } },
  'satin-alma.hatirlatma-teklif-gecerlilik': { baslik: 'Teklifin geçerliliği bitiyor', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false } },
  'satin-alma.hatirlatma-degerlendirme-bekliyor': { baslik: 'Talep değerlendirmede bekliyor', onem: 'bilgi', sinif: 'hatirlatma', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false } },
  'satin-alma.hatirlatma-onay-bekliyor': { baslik: 'Talep onayda bekliyor', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['satin-alma.onayla'], yol: '/satin-alma/onaylar', varsayilan: { mesaj: false, eposta: false } },
  'satin-alma.hatirlatma-siparis-bekliyor': { baslik: 'Onaylanan talebe sipariş verilmedi', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false } },
  'satin-alma.hatirlatma-teslim-yaklasiyor': { baslik: 'Siparişin teslimi yaklaşıyor', onem: 'bilgi', sinif: 'hatirlatma', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false } },
  'satin-alma.hatirlatma-teslim-gecikti': { baslik: 'Siparişin teslimi gecikti', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: true } },
  'satin-alma.hatirlatma-teslim-gecikti-yonetici': { baslik: 'Siparişin teslimi gecikti (yönetici)', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['satin-alma.ayar'], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: true } },
  'satin-alma.hatirlatma-kg-fiyati-eskidi': { baslik: 'Kg fiyatı eskidi', onem: 'bilgi', sinif: 'hatirlatma', alanIslemler: ['satin-alma.yaz'], yol: '/satin-alma/kg-fiyatlari', varsayilan: { mesaj: false, eposta: false } },
  // 4966: yayınlama yetkisi olmayanın eklediği 3B model yayını bekler (3028 b). Görevdir: yayınlanınca, silinince ya da belge arşive alınınca kapanır.
  'belge-merkezi.model-yayin-bekliyor': {
    baslik: '3B model yayın bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['belge-merkezi.yayinla'], yol: '/cizimler', varsayilan: { mesaj: false, eposta: false },
  },
  'malzemeler.kart-onay-bekliyor': { baslik: 'Malzeme kartı onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['malzemeler.onayla'], yol: '/malzemeler', varsayilan: { mesaj: false, eposta: true } },
  // 4628 a: aktif karttaki değişiklik talebi onaycının görevidir (Onaylar); talep uygulanınca, reddedilince ya da geri çekilince kapanır.
  'malzemeler.degisiklik-talebi-bekliyor': {
    baslik: 'Malzeme kartı değişiklik talebi onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['malzemeler.onayla'], yol: '/malzemeler', varsayilan: { mesaj: false, eposta: true },
  },
  'malzemeler.kart-reddedildi': { baslik: 'Malzeme kartın reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/malzemeler', varsayilan: { mesaj: false, eposta: true } },
  // 3478: onay sonuçları işi başlatana gider (alıcı kayda bağlı); olay anahtarı varsayılan kapalıdır.
  'malzemeler.kart-onaylandi': { baslik: 'Malzeme kartın onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/malzemeler', varsayilan: { mesaj: false, eposta: true } },
  'siparisler.siparis-onaylandi': { baslik: 'Açtığın sipariş onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/siparisler', varsayilan: { mesaj: false, eposta: true } },
  'siparisler.siparis-iptal-edildi': { baslik: 'Açtığın sipariş iptal edildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/siparisler', varsayilan: { mesaj: false, eposta: true } },
  'siparisler.iskonto-onaylandi': { baslik: 'Teklif onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/siparisler/teklifler', varsayilan: { mesaj: false, eposta: true } },
  'siparisler.termin-onaylandi': { baslik: 'Teklif termini onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/siparisler/teklifler', varsayilan: { mesaj: false, eposta: true } },
  'ik.izin-onaylandi': { baslik: 'İzin talebin onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/ik-islemlerim/izinlerim', varsayilan: { mesaj: false, eposta: true } },
  'ik.izin-reddedildi': { baslik: 'İzin talebin reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/ik-islemlerim/izinlerim', varsayilan: { mesaj: false, eposta: true } },
  'ik.izin-degisti': { baslik: 'Bekleyen izin talebin değişti', onem: 'uyari', alanIslemler: [], yol: '/ik-islemlerim/izinlerim', varsayilan: { mesaj: false, eposta: true } },
  'siparisler.onay-bekliyor': {
    baslik: 'Sipariş onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['siparisler.onayla'], yol: '/siparisler', varsayilan: { mesaj: false, eposta: true },
  },
  // 4686: teklif müşteriye verilebilir hâle geldi (sürüm başına bir kez) ve teklif siparişe dönüştü; satışa haberdir, yapan almaz.
  'siparisler.teklif-verildi': {
    baslik: 'Satış teklifi verildi', onem: 'bilgi', alanIslemler: ['siparisler.yaz'], yol: '/siparisler/teklifler', varsayilan: { mesaj: false, eposta: false },
  },
  'siparisler.teklif-siparise-dondu': {
    baslik: 'Satış teklifi siparişe dönüştü', onem: 'bilgi', alanIslemler: ['siparisler.yaz'], yol: '/siparisler', varsayilan: { mesaj: false, eposta: false },
  },
  // 291 a, 4935: %10 üstü iskontolu ya da indirimli, tutar sınırını aşan teklif sürümü müdür onayını bekler.
  'siparisler.iskonto-onay-bekliyor': {
    baslik: 'Teklif onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['siparisler.iskonto-onayla'], yol: '/siparisler/teklifler', varsayilan: { mesaj: false, eposta: true },
  },
  // 63 b: istenen termini başka siparişi geciktiren satış taslağı termin onayını bekler; bildirim onay yetkilisine gider (871).
  'siparisler.termin-onay-bekliyor': {
    baslik: 'Teklif termin onayı bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['siparisler.termin-onayla'], yol: '/siparisler/teklifler', varsayilan: { mesaj: false, eposta: true },
  },
  'ik.izin-onay-bekliyor': {
    baslik: 'İzin talebi onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['ik.izin-onay'], yol: '/ik-islemlerim/onaylar', varsayilan: { mesaj: false, eposta: true },
  },
  // 4445: onaya giden kayıt onaylayabilenlere görevdir (karar, geri çekme ya da kaydın kapanmasıyla kapanır); sonuç gönderene gider
  // (kayda bağlı kişi, alan işlemi yok; karar veren kendisi almaz). Olay anahtarı varsayılan kapalı, e-postası açık.
  'plan.taslak-onay-bekliyor': {
    baslik: 'Plan taslağı onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['plan.canliya-al'], yol: '/plan', varsayilan: { mesaj: false, eposta: true },
  },
  'plan.taslak-onaylandi': { baslik: 'Plan taslağın canlıya alındı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/plan', varsayilan: { mesaj: false, eposta: true } },
  'plan.taslak-geri-gonderildi': { baslik: 'Plan taslağın geri gönderildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/plan', varsayilan: { mesaj: false, eposta: true } },
  'rota.revizyon-onay-bekliyor': {
    baslik: 'Rota revizyonu onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['rota.onayla'], yol: '/rota/operasyonlar', varsayilan: { mesaj: false, eposta: true },
  },
  'rota.revizyon-onaylandi': { baslik: 'Rota revizyonun onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/rota/operasyonlar', varsayilan: { mesaj: false, eposta: true } },
  'rota.revizyon-geri-gonderildi': { baslik: 'Rota revizyonun geri gönderildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/rota/operasyonlar', varsayilan: { mesaj: false, eposta: true } },
  'formlar.kayit-onay-bekliyor': {
    baslik: 'Form kaydı onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: [], yol: '/formlar/kayitlar', varsayilan: { mesaj: false, eposta: true },
  },
  'formlar.kayit-onaylandi': { baslik: 'Form kaydın onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/formlar/kayitlar', varsayilan: { mesaj: false, eposta: true } },
  'formlar.kayit-geri-gonderildi': { baslik: 'Form kaydın geri gönderildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/formlar/kayitlar', varsayilan: { mesaj: false, eposta: true } },
  // 4886 D4a: onaya giden prosedür ve talimat yayımlayabilene ve vekiline görevdir; karar ya da geri çekme kapatır, sonuç hazırlayana gider.
  'belge-merkezi.yonetim-onay-bekliyor': {
    baslik: 'Prosedür ya da talimat yayımlanmayı bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: [], yol: '/formlar/belge', varsayilan: { mesaj: false, eposta: true },
  },
  'belge-merkezi.yonetim-yayimlandi': { baslik: 'Hazırladığın belge yayımlandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/formlar/belge', varsayilan: { mesaj: false, eposta: true } },
  'belge-merkezi.yonetim-geri-cevrildi': { baslik: 'Hazırladığın belge geri çevrildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/formlar/belge', varsayilan: { mesaj: false, eposta: true } },
  // 5680: kâğıtta zaten yürürlükte olan prosedür ve talimatın onaysız alındığını yayımlayabilen günde tek bildirimle öğrenir.
  'belge-merkezi.yonetim-kagittan-alindi': { baslik: 'Belgeler kâğıttan alındı', onem: 'bilgi', alanIslemler: [], yol: '/formlar', varsayilan: { mesaj: false, eposta: false } },
  'finans.onay-bekliyor': {
    baslik: 'Finans işlemi onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['finans.onay'], yol: '/finans/onaylar', varsayilan: { mesaj: false, eposta: true },
  },
  'finans.onaylandi': { baslik: 'Finans onay talebin onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/finans/onaylar', varsayilan: { mesaj: false, eposta: true } },
  'finans.reddedildi': { baslik: 'Finans onay talebin reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/finans/onaylar', varsayilan: { mesaj: false, eposta: true } },
  'stok.sayim-farki-onay-bekliyor': {
    baslik: 'Sayım farkı onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['stok.sayim-onayla'], yol: '/stok/sayim-duzeltme', varsayilan: { mesaj: false, eposta: true },
  },
  'stok.sayim-farki-onaylandi': { baslik: 'Sayım farkın onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/stok/sayim-duzeltme', varsayilan: { mesaj: false, eposta: true } },
  'stok.sayim-farki-reddedildi': { baslik: 'Sayım farkın reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/stok/sayim-duzeltme', varsayilan: { mesaj: false, eposta: true } },
  // 4985: bitmiş işten artan parçayı bekleyen iş; iş ve operasyon başına tek, parça verilince ya da iş kapanınca kapanır.
  'stok.artan-onayi-istendi': {
    baslik: 'Artan parça için onay istendi', onem: 'uyari', sinif: 'gorev', alanIslemler: ['stok.artan-ver'], yol: '/stok/malzemeler', varsayilan: { mesaj: false, eposta: false },
  },
  // 4289 D4: eşlenmiş tezgâh üretim sayıyor ama makinede açık iş yok; olay başına tek, iş açılınca kapanır.
  'tezgah-baglantisi.is-acilmadan-calisiyor': {
    baslik: 'Tezgâh iş açılmadan çalışıyor', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['sayfa.tezgah-baglantisi'], yol: '/tezgah-baglantisi/terminal', varsayilan: { mesaj: false, eposta: false },
  },
  // 4761: SmartES sayımı 15 dakikadır CORE'a yazılamayan üretim emri; emir başına tek, yazılamayan kaydı kalmayınca kapanır.
  'smartes.sayim-yazilamadi': {
    baslik: 'SmartES sayımı yazılamadı', onem: 'uyari', sinif: 'gorev', alanIslemler: ['smartes.adet-onayla'], yol: '/smartes/onay-bekleyenler', varsayilan: { mesaj: false, eposta: false },
  },
  // 4770 D4: "SmartES'e girilmeyecek" denen adet SmartES'ten geldi ve gelen adedi aştığı için ikinci kez yazılmadı; her sayımda bir kez.
  'smartes.telafi-fazla': {
    baslik: 'SmartES girilmeyecek denen adedi saydı', onem: 'uyari', alanIslemler: ['smartes.adet-onayla'], yol: '/uretim-emirleri', varsayilan: { mesaj: false, eposta: false },
  },
  // 4915: SmartES, CORE'da bitmiş emrin ya da açık telafisi olan emrin biten adımında yeni satır açtı; satır başına bir kez.
  'smartes.adim-yeniden-acildi': {
    baslik: 'SmartES biten işi yeniden açtı', onem: 'uyari', alanIslemler: ['smartes.adet-onayla'], yol: '/uretim-emirleri', varsayilan: { mesaj: false, eposta: false },
  },
  'istasyonlar.makine-durdu': {
    baslik: 'Makine durdu', onem: 'acil', alanIslemler: ['arkon.bakim', 'arkon.amir'], yol: '/istasyonlar', varsayilan: { mesaj: false, eposta: false },
  },
  // Ömür %20'nin altına indiğinde ve bittiğinde tetiklenir; alıcı takımı değiştirebilenlerdir.
  'cnc-kurulum.takim-omru': {
    baslik: 'Takım ömrü doluyor', onem: 'uyari', alanIslemler: ['cnc-kurulum.takim-degistir'], yol: '/cnc-kurulum', varsayilan: { mesaj: false, eposta: false },
  },
  // 298 a: alıcı işlemden değil, çağrılan ekibin yönlendirmesindeki rollerden seçilir (Sistem Ayarları > Bildirim yönetimi).
  // Alıcı roller ortak bir ekran açamadığı için bildirim yolsuz gider; tür yolu yalnız kayıt içindir (alan işlemi yok).
  'arkon.ekip-cagrisi': {
    baslik: 'Ekip çağrısı', onem: 'acil', alanIslemler: [], yol: '/istasyonlar', varsayilan: { mesaj: false, eposta: false },
  },
  // Soru 96 b (telafi 2): başka istasyondan okutarak alınan malzeme kaynak istasyona atanmış kişilere bildirilir; alıcı işlemden değil
  // istasyon atamasından gelir (alan işlemi yok). Yolsuz gider: itiraz Malzeme · Teslim panelindedir, panel bir sayfa değildir.
  'stok.okutarak-alindi': {
    baslik: 'Malzeme okutarak alındı', onem: 'bilgi', alanIslemler: [], yol: '/stok', varsayilan: { mesaj: false, eposta: false },
  },
  'stok.birakildi': {
    baslik: 'Malzeme bırakıldı', onem: 'bilgi', alanIslemler: [], yol: '/stok', varsayilan: { mesaj: false, eposta: false },
  },
  // 5415: açık fason işi var ama haritada çizili sevkiyat alanı yok. Haritayı düzenleyebilenin iş görevidir; alan çizilince ya da açık
  // fason işi kalmayınca stok kapatır.
  'stok.sevkiyat-alani-cizili-degil': {
    baslik: 'Sevkiyat alanı haritada çizili değil', onem: 'uyari', sinif: 'gorev', alanIslemler: ['atolye.salon-yaz', 'atolye.fabrika-yaz'], yol: '/atolye', varsayilan: { mesaj: false, eposta: false },
  },
  'stok.teslim-suresi-doldu': {
    baslik: 'Teslimin yolda süresi doldu', onem: 'uyari', alanIslemler: [], yol: '/stok', varsayilan: { mesaj: false, eposta: false },
  },
  // 3619: teslimin iki ucu (varsayılan kapalı, 3478-2 a; alıcı kayda bağlı, alan işlemi yok; seçim yalnız ek alıcıdır, 3597 a). Yolda
  // görevdir: alacak taraf teslimi alabilenlerdir (hedef istasyona bugün atanmış, kapsamı tutan ve stok.istek taşıyan; hedef depoysa
  // stok.istek ve stok.transfer taşıyan, yönetici rolü hariç); alınınca, reddedilince, iptal olunca ya da süresi dolunca stok kapatır.
  // Alındı ve reddedildi gönderene gider; yapan kendisi almaz.
  'stok.teslim-yolda': {
    baslik: 'Teslim yolda', onem: 'bilgi', sinif: 'gorev', kapaliykenYazilmaz: true, alanIslemler: [], yol: '/stok', varsayilan: { mesaj: false, eposta: false },
  },
  'stok.teslim-alindi': {
    baslik: 'Teslim alındı', onem: 'bilgi', alanIslemler: [], yol: '/stok', varsayilan: { mesaj: false, eposta: false },
  },
  // 5046: onaya giden işin sonucu yalnız isteyene gider (kayda bağlı; alıcı seçimi yok). Ret nedeni bildirimin metnindedir, e-postaya girmez.
  'malzemeler.degisiklik-talebi-onaylandi': { baslik: 'Malzeme kartı değişiklik talebin onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/malzemeler', varsayilan: { mesaj: false, eposta: false } },
  'malzemeler.degisiklik-talebi-reddedildi': { baslik: 'Malzeme kartı değişiklik talebin reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/malzemeler', varsayilan: { mesaj: false, eposta: false } },
  'siparisler.siparis-onayi-geri-alindi': { baslik: 'Açtığın siparişin onayı geri alındı', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/siparisler', varsayilan: { mesaj: false, eposta: false } },
  // 5818: siparişten dönen parça için siparişi açanın kararı beklenir; bütün iadelerin kararı verilince ya da iade kalkınca siparişler kapatır.
  'siparisler.iade-karari-bekliyor': { baslik: 'Siparişten dönen parça karar bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: [], yol: '/siparisler', varsayilan: { mesaj: false, eposta: false } },
  'siparisler.iade-yerine-gonderim-dustu': { baslik: 'Dönen parça müşteriye geri gönderildi', onem: 'bilgi', alanIslemler: [], yol: '/siparisler', varsayilan: { mesaj: false, eposta: false } },
  'siparisler.teklif-reddedildi': { baslik: 'Verdiğin teklif reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/siparisler/teklifler', varsayilan: { mesaj: false, eposta: false } },
  'satin-alma.oneri-onaylandi': { baslik: 'Satın alma önerin onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false } },
  'satin-alma.oneri-reddedildi': { baslik: 'Satın alma önerin reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/satin-alma/talepler', varsayilan: { mesaj: false, eposta: false } },
  'stok.istek-reddedildi': { baslik: 'Malzeme isteğin karşılanmadı', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/stok', varsayilan: { mesaj: false, eposta: false } },
  'idari-isler.talep-reddedildi': { baslik: 'Tesis talebin reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/idari-isler/taleplerim', varsayilan: { mesaj: false, eposta: false } },
  'idari-isler.arac-talebi-onaylandi': { baslik: 'Araç talebin onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/idari-isler/arac-taleplerim', varsayilan: { mesaj: false, eposta: false } },
  'idari-isler.arac-talebi-reddedildi': { baslik: 'Araç talebin reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/idari-isler/arac-taleplerim', varsayilan: { mesaj: false, eposta: false } },
  'ortak-dosyalar.silme-onaylandi': { baslik: 'Kalıcı silme isteğin onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/ortak-dosyalar/arsiv', varsayilan: { mesaj: false, eposta: false } },
  'ortak-dosyalar.silme-reddedildi': { baslik: 'Kalıcı silme isteğin reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/ortak-dosyalar/arsiv', varsayilan: { mesaj: false, eposta: false } },
  'kalite-merkezi.degerlendirme-onaylandi': { baslik: 'Tedarikçi değerlendirmen onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/kalite-merkezi/tedarikciler', varsayilan: { mesaj: false, eposta: false } },
  'kalite-merkezi.degerlendirme-geri-gonderildi': { baslik: 'Tedarikçi değerlendirmen geri gönderildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/kalite-merkezi/tedarikciler', varsayilan: { mesaj: false, eposta: false } },
  'kalite-merkezi.muafiyet-onaylandi': { baslik: 'Muafiyet önerin onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/kalite-merkezi/tedarikciler', varsayilan: { mesaj: false, eposta: false } },
  'kalite-merkezi.muafiyet-reddedildi': { baslik: 'Muafiyet önerin reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/kalite-merkezi/tedarikciler', varsayilan: { mesaj: false, eposta: false } },
  'smartes.devreye-onaylandi': { baslik: 'Devreye alma isteğin onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/smartes/devreye-alma', varsayilan: { mesaj: false, eposta: false } },
  'smartes.devreye-reddedildi': { baslik: 'Devreye alma isteğin reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/smartes/devreye-alma', varsayilan: { mesaj: false, eposta: false } },
  'projeler.gorev-geri-gonderildi': { baslik: 'Proje görevin geri gönderildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/proje-gorevlerim', varsayilan: { mesaj: false, eposta: false } },
  'degisiklik-yonetimi.talep-onaylandi': { baslik: 'Değişiklik talebin onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false } },
  'degisiklik-yonetimi.talep-reddedildi': { baslik: 'Değişiklik talebin reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false } },
  'degisiklik-yonetimi.emir-yayinlandi': { baslik: 'Yayına gönderdiğin değişiklik emri yayınlandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false } },
  'degisiklik-yonetimi.emir-geri-gonderildi': { baslik: 'Yayına gönderdiğin değişiklik emri geri gönderildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false } },
  'stok.teslim-reddedildi': {
    baslik: 'Teslim reddedildi', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/stok', varsayilan: { mesaj: false, eposta: false },
  },
  // 3619: malzeme isteğini açan kişiye; hazırlanmaya başlayınca ve doğrudan teslimle kapanınca (yolda teslimle kapanan istek
  // "teslim yolda" ile duyurulur, ikinci kez söylenmez).
  'stok.istek-hazir': {
    baslik: 'Malzeme isteği hazırlanıyor', onem: 'bilgi', alanIslemler: [], yol: '/stok', varsayilan: { mesaj: false, eposta: false },
  },
  'stok.istek-teslim-edildi': {
    baslik: 'Malzeme isteği teslim edildi', onem: 'bilgi', alanIslemler: [], yol: '/stok', varsayilan: { mesaj: false, eposta: false },
  },
  // 4868: arabasındaki isteği başka depocu alınca eski sahibine.
  'stok.araba-devralindi': {
    baslik: 'Sepetindeki malzemeyi başkası aldı', onem: 'uyari', alanIslemler: [], yol: '/stok', varsayilan: { mesaj: false, eposta: false },
  },
  // 3596: gerçekleşen iş olayları (varsayılan kapalı, 3478-2 a). Mal kabul belge başına bir kez satın almaya; yapan kendisi almaz.
  'stok.mal-kabul-yapildi': {
    baslik: 'Mal kabul yapıldı', onem: 'bilgi', alanIslemler: ['satin-alma.yaz'], yol: '/stok', varsayilan: { mesaj: false, eposta: false },
  },
  // 3596: GKK isteyen lot karantinaya karar bekliyor girdi. Görevdir: giriş kontrolü verilince ya da mal kabul düzeltilince stok kapatır.
  'stok.gkk-bekliyor': {
    baslik: 'Mal kabul yapıldı, GKK bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['kalite-merkezi.onayla'], yol: '/kalite-merkezi/giris-kontrolu',
    varsayilan: { mesaj: false, eposta: false },
  },
  // 3809: fason dönüşü karantinaya karar bekliyor girdi. Görevdir: Kalite Merkezi adımın bütün adedini kararlayınca stok kapatır.
  'stok.fason-gkk-bekliyor': {
    baslik: 'Fason dönüşü GKK bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['kalite-merkezi.onayla'], yol: '/kalite-merkezi/giris-kontrolu',
    varsayilan: { mesaj: false, eposta: false },
  },
  // 4686: giriş kontrolünün sonucu. Hatalı lot anında, kabul belgenin son lotu bitince, kalite kararı verilince; talebi açan kişi kayıttan
  // eklenir, kontrolü yapan almaz.
  'kalite-merkezi.gkk-yapildi': {
    baslik: 'GKK yapıldı', onem: 'bilgi', alanIslemler: ['satin-alma.yaz', 'stok.transfer'], yol: '/stok', varsayilan: { mesaj: false, eposta: false },
  },
  // 4686: giriş kontrolünde hatalı miktar çıktı. Görevdir: kalite kararı verilince kapanır.
  'kalite-merkezi.gkk-karar-bekliyor': {
    baslik: 'GKK hatalı, kalite kararı bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['kalite-merkezi.onayla'], yol: '/kalite-merkezi/giris-kontrolu',
    varsayilan: { mesaj: false, eposta: false },
  },
  // 4877: majör ve kritik hatalı parçanın kararı kurul imzasında. Birim başına görev; alıcı birimin o an imzalayabilen yetkilileri, yoksa sistem
  // yöneticisidir (kayda bağlı). Birim imzalayınca o birimin; ret, geri çekme, uygulama ve emir iptalinde hepsinin görevi kapanır.
  'kalite-merkezi.kurul-imza-bekliyor': {
    baslik: 'Hatalı parça kararı imzanı bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: [], yol: '/onaylar', varsayilan: { mesaj: false, eposta: false },
  },
  // Karar uygulandıktan sonra kurul reddetti (Geç): onaylayan birim gerekçeyle kabul edince ya da bağlı DÖF kapanınca kapanır.
  'kalite-merkezi.kurul-ret-kabulu-bekliyor': {
    baslik: 'Uygulanmış kararı kurul reddetti, kabulün bekleniyor', onem: 'uyari', sinif: 'gorev', alanIslemler: [], yol: '/onaylar', varsayilan: { mesaj: false, eposta: false },
  },
  'kalite-merkezi.kurul-karari-onaylandi': { baslik: 'Hatalı parça kararını kurul onayladı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/kalite-merkezi/hatali-parcalar', varsayilan: { mesaj: false, eposta: false } },
  'kalite-merkezi.kurul-karari-reddedildi': { baslik: 'Hatalı parça kararını kurul reddetti', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/kalite-merkezi/hatali-parcalar', varsayilan: { mesaj: false, eposta: false } },
  // 4881 D3: denetimde "uygun değil" bulunan işin düzeltmesi sorumlusuna verildi (kayda bağlı). DÖF kapanınca, silinince ya da başka sorumluya geçince kapanır.
  'kalite-merkezi.dof-verildi': {
    baslik: 'Denetim bulgusunun düzeltmesi sana verildi', onem: 'uyari', sinif: 'gorev', alanIslemler: [], yol: '/kalite-merkezi/dof', varsayilan: { mesaj: false, eposta: false },
  },
  // Kalite sayfasını göremeyen sorumluya DÖF termini uyarısı; görenler kademeli uyarının kendi türünü alır.
  'kalite-merkezi.dof-termini': {
    baslik: 'Sana verilen düzeltmenin son günü', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: [], yol: '/kalite-merkezi/dof', varsayilan: { mesaj: false, eposta: false },
  },
  // Denetim bulgusunun DÖF'ü bütün alanlarıyla tamam: Genel Müdür ya da yardımcısı kapatır. Kapanınca, silinince ya da eksiği doğunca görev kalkar.
  'kalite-merkezi.dof-kapanis-bekliyor': {
    baslik: 'Denetim bulgusunun düzeltmesi kapanışını bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['kalite-merkezi.denetim-dofu-kapat'], yol: '/kalite-merkezi/dof', varsayilan: { mesaj: false, eposta: false },
  },
  // Hurda ya da red kararı imzadayken telafi emri açılmıştı, karar geri döndü: emir kalır, planlama bakar.
  'kalite-merkezi.telafili-karar-dondu': {
    baslik: 'Telafi emri açılan karar geri döndü', onem: 'uyari', alanIslemler: ['uretim-emirleri.emir-ac'], yol: '/uretim-emirleri', varsayilan: { mesaj: false, eposta: false },
  },
  // 4686: fason adımının karar bekleyen dönüşü kalmadı.
  'kalite-merkezi.fason-gkk-yapildi': {
    baslik: 'Fason dönüşünün GKK\'sı yapıldı', onem: 'bilgi', alanIslemler: ['satin-alma.yaz', 'uretim-emirleri.plana-al'], yol: '/stok/uretim-emri-isleri',
    varsayilan: { mesaj: false, eposta: false },
  },
  // 3596: adım bitti; alıcı sıradaki adımın istasyonuna bugün atanmış kişilerdir (kayda bağlı, alan işlemi yok) ve Bildirim yönetimi'nde
  // seçilen rol ve kişiler. Operatör zili Üretim Terminali'nde görür.
  'uretim-emirleri.adim-tamamlandi': {
    baslik: 'Önceki adım tamamlandı', onem: 'bilgi', alanIslemler: [], yol: '/uretim-terminali', varsayilan: { mesaj: false, eposta: false },
  },
  // 3771 a: kartı olmayan operatör yetkiliyi çağırdı; izin ya da ret verilince, istek iptal edilince bildirim kapanır. Ekip çağrısı gibi
  // her zaman gider (terminal cevabı bekler): anahtar listesinde yoktur.
  'uretim-emirleri.kartsiz-izin-istendi': {
    baslik: 'Kartsız başlatma izni istendi', onem: 'acil', sinif: 'gorev', alanIslemler: ['uretim-emirleri.kartsiz-baslat'], yol: '/adim-durumu',
    varsayilan: { mesaj: false, eposta: false },
  },
  // 5453: kalitenin rework kararı planlamanın önüne düştü; onaylanınca, geri verilince ya da geri çekilince kapanır.
  'uretim-emirleri.rework-onay-bekliyor': {
    baslik: 'Rework önerisi onay bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['uretim-emirleri.adim-yaz'], yol: '/uretim-emirleri', varsayilan: { mesaj: false, eposta: false },
  },
  // 5453: planlama öneriyi geri verdi ya da emir durdu; parça yeniden kalite kararını bekler.
  'uretim-emirleri.rework-onerisi-dondu': {
    baslik: 'Rework önerin geri döndü', onem: 'uyari', onaySonucu: true, alanIslemler: [], yol: '/kalite-merkezi/hatali-parcalar', varsayilan: { mesaj: false, eposta: false },
  },
  // 3809: kaynağında muayene seçili fason adımın parçası firmaya gitti. Görevdir: Kalite Merkezi muayeneyi onaylayınca kapanır.
  'uretim-emirleri.kaynakta-muayene-bekliyor': {
    baslik: 'Kaynağında muayene bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['kalite-merkezi.onayla'], yol: '/kalite-merkezi/giris-kontrolu',
    varsayilan: { mesaj: false, eposta: false },
  },
  // 4410: fason gidişi düzeltildi ama gidişin sevkiyat kalemi çıkmıştı; belgedeki adet eski kaldı, sevkiyat bakar.
  'uretim-emirleri.fason-gidis-duzeltildi': {
    baslik: 'Fason gidişi düzeltildi', onem: 'uyari', alanIslemler: ['sevkiyat.is-yaz'], yol: '/sevkiyat', varsayilan: { mesaj: false, eposta: false },
  },
  // 4935 (SVK-6 a): mal kontrol listesi doldurulmadan ya da eksik doldurularak gitti; kaliteye, aynı durağın ya da firmanın aldığı malın
  // tamamı için bir kez. Eksik sonradan tamamlanınca kapanır.
  'sevkiyat.kontrol-listesi-eksik': {
    baslik: 'Sevkiyat kontrol listesi eksik', onem: 'uyari', alanIslemler: ['kalite-merkezi.yaz'], yol: '/sevkiyat/tum-isler', varsayilan: { mesaj: false, eposta: false },
  },
  // 4686: üretim emri açıldı; planlamaya, emir başına bir kez. Açan kendisi almaz.
  'uretim-emirleri.emir-acildi': {
    baslik: 'Üretim emri açıldı', onem: 'bilgi', alanIslemler: ['uretim-emirleri.plana-al'], yol: '/uretim-emirleri', varsayilan: { mesaj: false, eposta: false },
  },
  // 4895: siparişin adedi değişti; emir büyüdü, küçüldü, açıldı, iptal oldu ya da fazlası kaldı. Sürüm başına tek haber; fiyat yazmaz.
  'uretim-emirleri.siparis-adedi-degisti': {
    baslik: 'Sipariş adedi değişti', onem: 'uyari', alanIslemler: ['uretim-emirleri.duzenle'], yol: '/uretim-emirleri', varsayilan: { mesaj: false, eposta: false },
  },
  'uretim-emirleri.emir-tamamlandi': {
    baslik: 'Üretim emri tamamlandı', onem: 'bilgi', alanIslemler: ['uretim-emirleri.plana-al'], yol: '/uretim-emirleri', varsayilan: { mesaj: false, eposta: false },
  },
  // 4318: yöneticiye haftalık rapor, Pazartesi 07:00 (tesis saati) geçen haftanın raporu; hafta başına tek bildirim. Alıcılar raporu
  // okuyabilenlerle süzülür (uç yetkisi; Risk h1).
  'uretim-emirleri.haftalik-rapor': {
    baslik: 'Haftalık üretim raporu', onem: 'bilgi', alanIslemler: ['arkon.yonetici'], yol: '/uretim-emirleri/haftalik-rapor', varsayilan: { mesaj: false, eposta: false },
  },
  // Kart 764 (769 a): üretim anomalisinin zaman olayları, iş emri ve tür başına bir kez; alıcı bugünkü işlemlerdir, Bildirim yönetimi'nden
  // role ya da kişiye yönlendirilebilir (760 c). Gerçekleşmiş halde açılan gecikme sayfada kalır, bildirilmez.
  'arkon.gec-giris': {
    baslik: 'İş üretime geç girdi', onem: 'uyari', alanIslemler: ['arkon.planlama', 'arkon.hazirlik'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  'arkon.gec-teslim': {
    baslik: 'İşin girdisi gecikti', onem: 'uyari', alanIslemler: ['arkon.hazirlik'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  'arkon.ardil-etkisi': {
    baslik: 'Gecikme sonraki işi aksatıyor', onem: 'uyari', alanIslemler: ['arkon.planlama'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  'arkon.teslim-riski': {
    baslik: 'Emrin teslim tarihi riskte', onem: 'acil', alanIslemler: ['arkon.planlama', 'arkon.yonetici'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: true },
  },
  'arkon.plan-sapmasi': {
    baslik: 'İş plandan saptı', onem: 'bilgi', alanIslemler: ['arkon.planlama'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  // 785 a: toplu giriş uyarısı terminalde değil, anomali sayfası ve bildirimdedir.
  'arkon.toplu-tutarsiz': {
    baslik: 'Toplu giriş süreye sığmıyor', onem: 'uyari', alanIslemler: ['arkon.hazirlik'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  // 2421 c: eksik iş olayları; olay ve konu başına bir kez. Hatırlatmadır: iş giderilip olay kapanınca bildirim de kapanır.
  'arkon.plan-gerisi': {
    baslik: 'İş plan gerisinde kaldı', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['arkon.planlama'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  'arkon.kayitsiz-gun': {
    baslik: 'İstasyonda gün boyu kayıt girilmedi', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['arkon.hazirlik', 'arkon.amir', 'arkon.yonetici'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  'arkon.yarim-is': {
    baslik: 'Başlamış iş yarım kaldı', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['arkon.hazirlik', 'arkon.amir'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  'arkon.plansiz-is': {
    baslik: 'Açık iş plana girmedi', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['arkon.planlama'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  'arkon.geciken-emir': {
    baslik: 'Emir teslim tarihini kaçırıyor', onem: 'acil', sinif: 'hatirlatma', alanIslemler: ['arkon.planlama', 'arkon.yonetici'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  'arkon.geride-onceki': {
    baslik: 'Önceki adımın sayımı geride', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['arkon.amir', 'arkon.hazirlik'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  'arkon.bayat-plan': {
    baslik: 'Plan bayat: canlıya alınmadı', onem: 'bilgi', sinif: 'hatirlatma', alanIslemler: ['arkon.planlama'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  // 2567: ölçümü planlamacı kabul eder; atlanan ölçümü de o görür. Operatör terminaldeki listede görür, bildirim almaz.
  'arkon.olcumsuz-is': {
    baslik: 'Biten işin süresi ölçülmedi', onem: 'bilgi', sinif: 'hatirlatma', alanIslemler: ['arkon.planlama'], yol: '/arkon/anomali', varsayilan: { mesaj: false, eposta: false },
  },
  // 1365 a: Güvenlik Merkezi'nin kritik alarmı yöneticilere uygulama içinde duyurulur; dışarı (e-posta) gitmez.
  'guvenlik.kritik-alarm': {
    baslik: 'Kritik güvenlik alarmı', onem: 'acil', alanIslemler: ['guvenlik.oku'], yol: '/sistem/guvenlik', varsayilan: { mesaj: false, eposta: false },
  },
  // 4119 kural 7: yüksek önemli alarm da güvenliği okuyanlara uygulama içinde duyurulur; olay günlüğüne yalnız kritik yazılır.
  'guvenlik.yuksek-alarm': {
    baslik: 'Yüksek önemli güvenlik alarmı', onem: 'uyari', alanIslemler: ['guvenlik.oku'], yol: '/sistem/guvenlik', varsayilan: { mesaj: false, eposta: false },
  },
  // 1663 (1618 a): ölçü eşiği aşılınca sistem durumunu okuyanlara uygulama içinde; e-posta yok (1061 a).
  'saglik.esik-uyarisi': {
    baslik: 'Sistem ölçüsü eşiği aştı', onem: 'uyari', alanIslemler: ['saglik.ayrinti-oku'], yol: '/sistem', varsayilan: { mesaj: false, eposta: false },
  },
  // 3668: sunucu düşüp yeniden açılınca sistem durumunu okuyanlara uygulama içinde; kayda (neden, süren istekler) bağlantı verir.
  'saglik.sunucu-kapandi': {
    baslik: 'Sunucu kapandı ve yeniden açıldı', onem: 'uyari', alanIslemler: ['saglik.ayrinti-oku'], yol: '/sistem', varsayilan: { mesaj: false, eposta: false },
  },
  // 2192: yeni şikayet, istek ve öneri merkezi okuyanlara gider; uygulama konulu kayıt ayrı türdür ki alıcısı Bildirim
  // yönetiminden ayrı seçilebilsin. Yanıt ve kapanış yalnız yazana gider (kayda bağlı kişi).
  'profil.geri-bildirim-geldi': {
    baslik: 'Yeni şikayet, istek ya da öneri', onem: 'bilgi', alanIslemler: ['profil.geri-bildirim-oku'], yol: '/geri-bildirim', varsayilan: { mesaj: false, eposta: false },
  },
  'profil.uygulama-geri-bildirimi-geldi': {
    baslik: 'Uygulama için yeni geri bildirim', onem: 'bilgi', alanIslemler: ['profil.geri-bildirim-oku'], yol: '/geri-bildirim', varsayilan: { mesaj: false, eposta: false },
  },
  'profil.geri-bildirime-yanit': {
    baslik: 'Geri bildirimine yanıt geldi', onem: 'bilgi', alanIslemler: [], yol: '/profil', varsayilan: { mesaj: false, eposta: false },
  },
  'profil.geri-bildirim-kapandi': {
    baslik: 'Geri bildirimin sonuçlandı', onem: 'bilgi', alanIslemler: [], yol: '/profil', varsayilan: { mesaj: false, eposta: false },
  },
  // 3269 a: görev kişiye ya da rolüne atanınca ve geri gönderilince; alıcı kayda bağlı kişilerdir. Metinde görev adı yoktur.
  // 3303: gönderim yalnız kayda bağlı kişilere gider (yalnızKisiler),
  // Bildirim yönetimi'ndeki alıcı seçimi yalnız daraltır, başka projelerin görevini yaymaz.
  'projeler.gorev-atandi': {
    baslik: 'Sana proje görevi var', onem: 'bilgi', alanIslemler: ['projeler.gorev-isle'], yol: '/proje-gorevlerim', varsayilan: { mesaj: false, eposta: false },
    onayIstenir: true,
  },
  // 3269 a: görev kontrole düşünce kontrol edene (kişi ya da roldeki kişiler); onay ya da geri gönderilince projeler kapatır.
  'projeler.gorev-kontrol-bekliyor': {
    baslik: 'Proje görevi kontrolünü bekliyor', onem: 'uyari', sinif: 'gorev', alanIslemler: ['projeler.gorev-kontrol'], yol: '/proje-gorevlerim', varsayilan: { mesaj: false, eposta: false },
  },
  // 3458-4 a: atanan kişi görevi gerekçeyle geri çevirince görevi yazana; alıcı kayda bağlıdır. Gerekçe görev sayfasındadır, gövdede yok.
  'projeler.gorev-geri-cevrildi': {
    baslik: 'Proje görevi geri çevrildi', onem: 'uyari', alanIslemler: ['projeler.gorev-yaz'], yol: '/proje-gorevlerim', varsayilan: { mesaj: false, eposta: false },
  },
  'projeler.gorev-onaylandi': { baslik: 'Proje görevin onaylandı', onem: 'bilgi', onaySonucu: true, alanIslemler: [], yol: '/proje-gorevlerim', varsayilan: { mesaj: false, eposta: true } },
  // 3396 a: hazırlık görevinin kademeleri (K2-K5) ve günlük özet. Alıcı kayda bağlıdır (yapan, kontrol eden, ayardaki rol); özet alıcı
  // ayarlıdır. Kademe yükselince projeler gönderir, görev bitince ya da kontrole düşünce kapatır. Gövde yalnız görev adı ve son gün (Risk K8).
  'projeler.hazirlik-hatirlatma': {
    baslik: 'Hazırlık görevinin son günü yaklaşıyor', onem: 'uyari', sinif: 'hatirlatma', alanIslemler: ['projeler.gorev-isle'], yol: '/proje-gorevlerim',
    varsayilan: { mesaj: false, eposta: true },
  },
  'projeler.hazirlik-gecikti': {
    baslik: 'Hazırlık görevin gecikti', onem: 'acil', sinif: 'gorev', alanIslemler: ['projeler.gorev-isle'], yol: '/proje-gorevlerim',
    varsayilan: { mesaj: false, eposta: true },
  },
  'projeler.hazirlik-yoneticiye': {
    baslik: 'Geciken hazırlık görevi yöneticiye bildirildi', onem: 'acil', sinif: 'gorev',
    alanIslemler: ['projeler.gorev-kontrol', 'projeler.hazirlik-dagit', 'projeler.oku'], yol: '/proje-gorevlerim', varsayilan: { mesaj: false, eposta: true },
  },
  'projeler.hazirlik-devret': {
    baslik: 'Geciken hazırlık görevini devret', onem: 'acil', sinif: 'gorev',
    alanIslemler: ['projeler.gorev-kontrol', 'projeler.hazirlik-dagit', 'projeler.oku'], yol: '/proje-gorevlerim', varsayilan: { mesaj: false, eposta: true },
  },
  'projeler.hazirlik-ozet': {
    baslik: 'Geciken hazırlık görevleri günlük özeti', onem: 'uyari', alanIslemler: ['projeler.hazirlik-dagit'], yol: '/projeler',
    varsayilan: { mesaj: false, eposta: true },
  },
  // 4952: kurula gelen talebin ve Uyarır ayarıyla emirsiz yürürlüğe giren revizyonun her birimine görev. Alıcı birimin o an imzalayabilen yetkilileri, yoksa sistem yöneticisidir (kayda bağlı);
  // birim imzalayınca, reddedilince, talep geri çekilince ya da revizyon emirle yayınlanınca değişiklik yönetimi kapatır.
  'degisiklik-yonetimi.kurul-kalite': {
    baslik: 'Değişiklik Kalite ve Süreç imzasını bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['degisiklik-yonetimi.ccb-kalite'], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false },
  },
  'degisiklik-yonetimi.kurul-planlama': {
    baslik: 'Değişiklik Proje ve Planlama imzasını bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['degisiklik-yonetimi.ccb-planlama'], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false },
  },
  'degisiklik-yonetimi.kurul-uretim': {
    baslik: 'Değişiklik Üretim imzasını bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['degisiklik-yonetimi.ccb-uretim'], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false },
  },
  'degisiklik-yonetimi.kurul-tasarim': {
    baslik: 'Değişiklik CAD/CAM imzasını bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['degisiklik-yonetimi.ccb-tasarim'], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false },
  },
  // 3856: yayınlanan ECN'nin her bölümüne görev; alıcı o bölümün teyit işlemini taşıyandır, yayınlayan almaz. Bölüm uyguladım deyince
  // ve ECO kapanınca değişiklik yönetimi kapatır. Bölüm başına ayrı tür: alıcıyı işlem seçer, bir bölümün işi ötekine düşmez.
  'degisiklik-yonetimi.ecn-uretim': {
    baslik: 'Değişiklik bildirimi Üretim teyidini bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['degisiklik-yonetimi.ecn-teyit-uretim'], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false },
  },
  'degisiklik-yonetimi.ecn-kalite': {
    baslik: 'Değişiklik bildirimi Kalite teyidini bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['degisiklik-yonetimi.ecn-teyit-kalite'], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false },
  },
  'degisiklik-yonetimi.ecn-takimhane': {
    baslik: 'Değişiklik bildirimi Takımhane teyidini bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['degisiklik-yonetimi.ecn-teyit-takimhane'], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false },
  },
  'degisiklik-yonetimi.ecn-satin-alma': {
    baslik: 'Değişiklik bildirimi Satın alma teyidini bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['degisiklik-yonetimi.ecn-teyit-satin-alma'], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false },
  },
  'degisiklik-yonetimi.ecn-depo': {
    baslik: 'Değişiklik bildirimi Depo teyidini bekliyor', onem: 'bilgi', sinif: 'gorev', alanIslemler: ['degisiklik-yonetimi.ecn-teyit-depo'], yol: '/degisiklik-yonetimi/degisiklikler', varsayilan: { mesaj: false, eposta: false },
  },
} as const satisfies Record<string, BildirimTuruTanimi>;

// 3405: kademeli uyarı türleri katalogdan türer (kaynak başına K2-K5). Alıcı kaynağın okuma işlemini taşıyandır (Risk K1); alıcı
// kayda bağlıdır, alıcı seçimine girmez. E-posta varsayılanı kaynağın ilk e-posta kademesidir; para taşıyan kaynakta kapalıdır
// (Risk K3). Hazırlık görevi 3396'nın elle tanımlı türlerini kullanır.
function kademeTurTanimi(kaynak: KademeKaynagi, k: 2 | 3 | 4 | 5): BildirimTuruTanimi {
  const t: KademeKaynagiTanimi = KADEME_KAYNAKLARI[kaynak];
  return {
    baslik: `${t.ad}: ${KADEME_ADLARI[k]}`, onem: k === 2 ? 'uyari' : 'acil', sinif: k === 2 ? 'hatirlatma' : 'gorev', alanIslemler: t.okumaIslemleri, yol: t.yol,
    varsayilan: { mesaj: false, eposta: t.para !== true && t.epostaKapali !== true && k >= t.varsayilan.epostaKademe },
  };
}
const KADEME_BILDIRIM_TURLERI = Object.fromEntries(KADEME_KAYNAK_ANAHTARLARI.filter((k) => k !== 'projeler.hazirlik')
  .flatMap((kaynak) => kaynakKademeleri(kaynak).map((k) => [kademeTuru(kaynak, k), kademeTurTanimi(kaynak, k)]))) as Record<KademeTuruAdi, BildirimTuruTanimi>;
export const KADEME_TURLERI = Object.keys(KADEME_BILDIRIM_TURLERI) as KademeTuruAdi[];

export const BILDIRIM_TURLERI = { ...ELLE_TANIMLI_TURLER, ...KADEME_BILDIRIM_TURLERI };

export type BildirimTuru = keyof typeof BILDIRIM_TURLERI;
export const BILDIRIM_TUR_ANAHTARLARI = Object.keys(BILDIRIM_TURLERI) as [BildirimTuru, ...BildirimTuru[]];
export const bildirimTuruMu = (deger: string): deger is BildirimTuru => Object.hasOwn(BILDIRIM_TURLERI, deger);
export const turSinifi = (tur: BildirimTuru): BildirimSinifi => (BILDIRIM_TURLERI[tur] as BildirimTuruTanimi).sinif ?? 'bilgi';

export const BILDIRIM_BASLIK_EN_COK = 200;
export const BILDIRIM_METIN_EN_COK = 1000;

// Elle bildirim (2147): yetkilinin hazırladığı haber. Tür ekranda rengi ve simgeyi seçer; önem eşlemesi sunucudadır
// (uyarı -> uyari, acil -> acil, duyuru ve bilgi -> bilgi). Alıcılar yayın anında çözülür; yayın düzenlenmez, geri çekilir.
export const YAYIN_TURLERI = ['uyari', 'duyuru', 'bilgi', 'acil'] as const;
export type YayinTuru = (typeof YAYIN_TURLERI)[number];
export const YAYIN_HEDEF_TURLERI = ['herkes', 'rol', 'istasyon', 'kisi'] as const;
export type YayinHedefTuru = (typeof YAYIN_HEDEF_TURLERI)[number];
// Seçilebilen simgeler ortak simge setinin adlarıdır; liste dışı ad reddedilir (ekran olmayan simgeyi çizemez).
export const YAYIN_SIMGELERI = [
  'bell', 'alert', 'fire', 'flag', 'wrench', 'helmet', 'calendar', 'cpu', 'users', 'gear', 'bolt', 'clipboard-check', 'truck', 'meal', 'drop', 'thermometer', 'lock',
] as const;
const KIMLIK = z.number().int().positive().max(2147483647);
export const bildirimParametresi = z.object({ id: z.coerce.number<number>().pipe(KIMLIK) });

export const bildirimSemasi = z.object({
  id: z.number().int(),
  tur: z.string(),
  onem: z.enum(BILDIRIM_ONEMLERI),
  baslik: z.string(),
  metin: z.string().nullable(),
  // Uygulama içi adres; bildirim yetki vermez, kaydı açan ekran kendi yetkisini sorar.
  yol: z.string().refine(kayitYoluMu).nullable(),
  kaynakModul: z.string(),
  tekrarSayisi: z.number().int(),
  olusturuldu: zamanSemasi,
  okundu: zamanSemasi.nullable(),
  arsivlendi: zamanSemasi.nullable(),
  // Onay isteyen satır "Okudum, anladım" denene dek arşive kaldırılamaz (2147).
  onayIstenir: z.boolean(),
  onaylandi: zamanSemasi.nullable(),
  sinif: z.enum(BILDIRIM_SINIFLARI),
  // Görev ve hatırlatmanın işi yapıldığı an; bilgide hep null.
  yapildi: zamanSemasi.nullable(),
  // Elle yayının künyesi; otomatik bildirimde null. Geri çekilen yayın merkezde üstü çizili kalır.
  yayin: z.object({
    id: z.number().int(),
    tur: z.enum(YAYIN_TURLERI),
    simge: z.enum(YAYIN_SIMGELERI),
    gonderen: z.string().nullable(),
    gorselVar: z.boolean(),
    geriCekildi: zamanSemasi.nullable(),
  }).nullable(),
});

// gelen: arşivlenmemiş hepsi; okunmamis; onay-bekleyen: onay isteyip onaylanmamış; onemli: uyarı ve acil; duyuru: duyuru türündeki
// elle yayın; bilgi: bilgi önemi; gorev ve hatirlatma: o sınıftan yapılmamışlar; yapildi: yapılmış görev ve hatırlatma (hepsi
// arşivlenmemiş); arsiv: kişinin kaldırdıkları.
export const BILDIRIM_LISTE_DURUMLARI = ['gelen', 'okunmamis', 'onay-bekleyen', 'onemli', 'duyuru', 'bilgi', 'gorev', 'hatirlatma', 'yapildi', 'arsiv'] as const;
export type BildirimListeDurumu = (typeof BILDIRIM_LISTE_DURUMLARI)[number];
export const bildirimListeSorgusu = z.object({
  ...sayfaSorguAlanlari,
  durum: z.enum(BILDIRIM_LISTE_DURUMLARI).prefault('gelen'),
});
export const bildirimListeCevabi = listeCevapSemasi(bildirimSemasi);

// Zil rozeti: okunmamış ve arşivlenmemiş sayı; acil olanı varsa rozet kırmızı.
export const bildirimSayacCevabi = z.object({ okunmamis: z.number().int().nonnegative(), acilVar: z.boolean() });

export const bildirimCevabi = bildirimSemasi;
export const tumunuOkunduCevabi = z.object({ isaretlenen: z.number().int().nonnegative() });

// Ekip çağrısı yönlendirmesi (298 a): ekip başına alıcı roller. Okuma ve yazma `ayarlar.yaz` ister.
export const CAGRI_EKIP_ADLARI = {
  bakim: 'Bakım', kalite: 'Kalite', malzeme: 'Malzeme', amir: 'Vardiya amiri', ayarci: 'Ayarcı',
} as const satisfies Record<(typeof CAGRI_EKIPLERI)[number], string>;
export const CAGRI_ROL_EN_COK = 20;

export const cagriYonlendirmeParametresi = z.object({ ekip: z.enum(CAGRI_EKIPLERI) });
export const cagriYonlendirmeSatiri = z.object({
  ekip: z.enum(CAGRI_EKIPLERI),
  rolIdleri: z.array(z.number().int()),
  surum: z.number().int(),
  degistiren: z.object({ id: z.number().int(), ad: z.string().nullable() }).nullable(),
  degistirildi: zamanSemasi,
});
export const cagriYonlendirmeCevabi = z.object({
  satirlar: z.array(cagriYonlendirmeSatiri),
  roller: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string() })),
});
// Oturumdaki kişinin rollerinden çıkan ekipler (Arkon çağrı bandı): yalnız oturum ister, başka kişiyi seçemez.
export const cagriEkiplerimCevabi = z.object({ ekipler: z.array(z.enum(CAGRI_EKIPLERI)) });
export const cagriYonlendirmeDegistirGovdesi = z.object({
  rolIdleri: z.array(KIMLIK).max(CAGRI_ROL_EN_COK, `En çok ${CAGRI_ROL_EN_COK} rol seçilir.`)
    .refine((l) => new Set(l).size === l.length, 'Aynı rol iki kez seçilemez.'),
  ...beklenenSurum,
}).strict();

// Bildirim alıcıları (760 c, 761 b): tür başına alıcı roller ve kişiler. Seçim yapılmış türde alıcı yalnız seçilenlerdir (yönetici
// dahil: seçilmediyse almaz); seçimsiz türde türün işlem kuralı geçer. Kayda bağlı kişi (talebi açan, istasyona atanmış) iki
// durumda da alır. Ekip çağrısı kendi yönlendirmesiyle seçildiği için bu ayarda yoktur. Okuma ve yazma `ayarlar.yaz` ister.
// Alıcısı kayda bağlı türlerde (proje görevinin atananı, kontrol edeni) seçim kişinin yerine geçemez: ya başka projelerin görevini
// yayar ya da atananı susturur (3303). Bu yüzden ya hiç seçilmez ya da yalnız ek alıcıdır (3597 a, aşağıda). Gösterimleri
// (ortada, onay istenir) Bildirim yönetimi'nde yine ayarlanır.
const KAYDA_BAGLI_TURLER: readonly string[] = [
  'arkon.ekip-cagrisi', 'projeler.gorev-atandi', 'projeler.gorev-kontrol-bekliyor', 'projeler.gorev-geri-cevrildi', 'projeler.gorev-onaylandi',
  'malzemeler.kart-onaylandi', 'siparisler.siparis-onaylandi', 'siparisler.siparis-iptal-edildi', 'siparisler.iskonto-onaylandi', 'siparisler.termin-onaylandi',
  'ik.izin-onaylandi', 'ik.izin-reddedildi', 'ik.izin-degisti', 'ik.izin-onay-bekliyor',
  'plan.taslak-onaylandi', 'plan.taslak-geri-gonderildi', 'rota.revizyon-onaylandi', 'rota.revizyon-geri-gonderildi', 'formlar.kayit-onay-bekliyor',
  'belge-merkezi.yonetim-onay-bekliyor', 'belge-merkezi.yonetim-yayimlandi', 'belge-merkezi.yonetim-geri-cevrildi', 'belge-merkezi.yonetim-kagittan-alindi',
  'formlar.kayit-onaylandi', 'formlar.kayit-geri-gonderildi', 'finans.onaylandi', 'finans.reddedildi', 'stok.sayim-farki-onaylandi', 'stok.sayim-farki-reddedildi',
  'stok.teslim-yolda', 'stok.teslim-alindi', 'stok.teslim-reddedildi', 'stok.istek-hazir', 'stok.istek-teslim-edildi', 'stok.araba-devralindi',
  'malzemeler.degisiklik-talebi-onaylandi', 'malzemeler.degisiklik-talebi-reddedildi', 'siparisler.siparis-onayi-geri-alindi', 'siparisler.teklif-reddedildi',
  'siparisler.iade-karari-bekliyor', 'siparisler.iade-yerine-gonderim-dustu',
  'satin-alma.oneri-onaylandi', 'satin-alma.oneri-reddedildi', 'stok.istek-reddedildi',
  'idari-isler.talep-reddedildi', 'idari-isler.arac-talebi-onaylandi', 'idari-isler.arac-talebi-reddedildi', 'ortak-dosyalar.silme-onaylandi',
  'ortak-dosyalar.silme-reddedildi', 'kalite-merkezi.degerlendirme-onaylandi', 'kalite-merkezi.degerlendirme-geri-gonderildi', 'kalite-merkezi.muafiyet-onaylandi',
  'kalite-merkezi.muafiyet-reddedildi', 'kalite-merkezi.kurul-imza-bekliyor', 'kalite-merkezi.kurul-ret-kabulu-bekliyor',
  'kalite-merkezi.kurul-karari-onaylandi', 'kalite-merkezi.kurul-karari-reddedildi', 'uretim-emirleri.rework-onerisi-dondu', 'kalite-merkezi.dof-verildi', 'kalite-merkezi.dof-termini', 'smartes.devreye-onaylandi', 'smartes.devreye-reddedildi', 'projeler.gorev-geri-gonderildi',
  'degisiklik-yonetimi.talep-onaylandi', 'degisiklik-yonetimi.talep-reddedildi', 'degisiklik-yonetimi.emir-yayinlandi', 'degisiklik-yonetimi.emir-geri-gonderildi',
  'degisiklik-yonetimi.kurul-kalite', 'degisiklik-yonetimi.kurul-planlama', 'degisiklik-yonetimi.kurul-uretim', 'degisiklik-yonetimi.kurul-tasarim',
  'projeler.hazirlik-hatirlatma', 'projeler.hazirlik-gecikti', 'projeler.hazirlik-yoneticiye', 'projeler.hazirlik-devret', ...KADEME_TURLERI,
];
// 3597 a: kayda bağlı türlerin çoğuna ek alıcı seçilir. Kayıttaki kişi (siparişi açan, görevi atanan) her durumda alır; seçim onun
// yerine geçmez, ona eklenir. Seçilen kişi yalnız kaydı görebiliyorsa, yani buradaki işlemi taşıyorsa alır: ek alıcı başka
// projelerin görevini ya da görmediği siparişi yaymaz (3303'teki kaygı). Ekip çağrısı kendi yönlendirmesiyle, kademe basamakları
// kaynağın ayarıyla seçildiği için bu listede yoktur.
export const EK_ALICI_GORME_ISLEMLERI = {
  'projeler.gorev-atandi': 'projeler.oku', 'projeler.gorev-kontrol-bekliyor': 'projeler.oku', 'projeler.gorev-geri-cevrildi': 'projeler.oku',
  'projeler.gorev-onaylandi': 'projeler.oku',
  'malzemeler.kart-onaylandi': 'sayfa.malzemeler',
  'siparisler.siparis-onaylandi': 'siparisler.oku', 'siparisler.siparis-iptal-edildi': 'siparisler.oku', 'siparisler.iskonto-onaylandi': 'siparisler.oku',
  'siparisler.termin-onaylandi': 'siparisler.oku',
  'ik.izin-onaylandi': 'ik.izin-oku', 'ik.izin-reddedildi': 'ik.izin-oku',
  // 3619: teslim ve istek kaydını teslim kutusu gösterir; kutuyu stok.istek açar.
  'stok.teslim-yolda': 'stok.istek', 'stok.teslim-alindi': 'stok.istek', 'stok.teslim-reddedildi': 'stok.istek', 'stok.istek-hazir': 'stok.istek',
  'stok.istek-teslim-edildi': 'stok.istek', 'stok.araba-devralindi': 'stok.istek',
  // 4445: onay sonucu; ek alıcı kaydın ekranını açabilen kişidir.
  'plan.taslak-onaylandi': 'plan.oku', 'plan.taslak-geri-gonderildi': 'plan.oku', 'rota.revizyon-onaylandi': 'sayfa.rota', 'rota.revizyon-geri-gonderildi': 'sayfa.rota',
  'formlar.kayit-onaylandi': 'sayfa.formlar', 'formlar.kayit-geri-gonderildi': 'sayfa.formlar', 'finans.onaylandi': 'finans.oku', 'finans.reddedildi': 'finans.oku',
  'stok.sayim-farki-onaylandi': 'stok.sayim', 'stok.sayim-farki-reddedildi': 'stok.sayim',
} as const satisfies Partial<Record<BildirimTuru, Islem>>;
export type EkAliciTuru = keyof typeof EK_ALICI_GORME_ISLEMLERI;
export const ekAliciTuruMu = (tur: string): tur is EkAliciTuru => Object.hasOwn(EK_ALICI_GORME_ISLEMLERI, tur);
export const ALICI_AYARLI_TURLER = BILDIRIM_TUR_ANAHTARLARI
  .filter((t) => !KAYDA_BAGLI_TURLER.includes(t) || ekAliciTuruMu(t)) as [BildirimTuru, ...BildirimTuru[]];
export const ALICI_ROL_EN_COK = 20;
export const ALICI_KISI_EN_COK = 50;

export const bildirimAliciParametresi = z.object({ tur: z.enum(ALICI_AYARLI_TURLER) });
export const bildirimAliciSatiri = z.object({
  tur: z.enum(ALICI_AYARLI_TURLER),
  baslik: z.string(),
  onem: z.enum(BILDIRIM_ONEMLERI),
  kaynakModul: z.string(),
  // Seçim yokken alıcıyı seçen işlemler; boşsa tür yalnız kayda bağlı kişiye gider.
  varsayilanIslemler: z.array(z.string()),
  // 3597 a: yerine, seçim varsayılanın yerine geçer (BIL-10); ek, kayıttaki kişi her durumda alır ve seçilenler ona eklenir,
  // seçilen yalnız `gormeIslemi`ni taşıyorsa alır.
  kip: z.enum(['yerine', 'ek']),
  gormeIslemi: z.string().nullable(),
  rolIdleri: z.array(z.number().int()),
  kisiIdleri: z.array(z.number().int()),
  // Tür hiç ayarlanmadıysa null; ilk yazım sürümsüz gelir.
  surum: z.number().int().nullable(),
  degistiren: z.object({ id: z.number().int(), ad: z.string().nullable() }).nullable(),
  degistirildi: zamanSemasi.nullable(),
});
export const bildirimAlicilariCevabi = z.object({
  satirlar: z.array(bildirimAliciSatiri),
  roller: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string() })),
  // Seçilebilir kişiler: etkin ve girişli (bildirim yalnız onlara yazılır).
  kisiler: z.array(z.object({ id: z.number().int(), ad: z.string() })),
});
const benzersizMi = (l: readonly number[]): boolean => new Set(l).size === l.length;
// İkisi de boş gelirse seçim kalkar, türün işlem kuralına dönülür. Sürüm: tür ayarlıysa okunan sürüm, değilse null.
export const bildirimAliciDegistirGovdesi = z.object({
  rolIdleri: z.array(KIMLIK).max(ALICI_ROL_EN_COK, `En çok ${ALICI_ROL_EN_COK} rol seçilir.`).refine(benzersizMi, 'Aynı rol iki kez seçilemez.'),
  kisiIdleri: z.array(KIMLIK).max(ALICI_KISI_EN_COK, `En çok ${ALICI_KISI_EN_COK} kişi seçilir.`).refine(benzersizMi, 'Aynı kişi iki kez seçilemez.'),
  surum: surumSemasi.nullable(),
}).strict();

// Otomatik bildirimin gösterimi (2147 Y4): tür başına "ekran ortasında" ve "onay iste". Ayarlanmamış türde varsayılan geçer (yalnız
// acil ortada, onay yok). Okuma ve yazma `ayarlar.yaz` ister; değer varsayılana dönünce ayar kalkar.
export const bildirimGosterimParametresi = z.object({ tur: z.enum(BILDIRIM_TUR_ANAHTARLARI) });
export const bildirimGosterimSatiri = z.object({
  tur: z.enum(BILDIRIM_TUR_ANAHTARLARI),
  baslik: z.string(),
  onem: z.enum(BILDIRIM_ONEMLERI),
  kaynakModul: z.string(),
  ortada: z.boolean(),
  onayIstenir: z.boolean(),
  // Tür ayarlanmadıysa null (varsayılan geçer).
  surum: z.number().int().nullable(),
  degistiren: z.object({ id: z.number().int(), ad: z.string().nullable() }).nullable(),
  degistirildi: zamanSemasi.nullable(),
});
export const bildirimGosterimleriCevabi = z.object({ satirlar: z.array(bildirimGosterimSatiri) });
export const bildirimGosterimDegistirGovdesi = z.object({
  ortada: z.boolean(),
  onayIstenir: z.boolean(),
  surum: surumSemasi.nullable(),
}).strict();

export const YAYIN_HEDEF_EN_COK = 100;
// Görsel dosya modülünün yerel deposundadır; dış servis yoktur.
export const YAYIN_GORSEL_TURLERI = ['png', 'jpeg', 'webp'] as const;
export const YAYIN_GORSEL_EN_COK_BAYT = 5 * 1024 * 1024;

const OZET = z.string().regex(/^[0-9a-f]{64}$/, 'Dosya özeti geçersiz.');
export const bildirimYayinlaGovdesi = z.object({
  tur: z.enum(YAYIN_TURLERI),
  simge: z.enum(YAYIN_SIMGELERI),
  baslik: z.string().trim().min(1, 'Başlık boş olamaz.').max(BILDIRIM_BASLIK_EN_COK),
  metin: z.string().trim().max(BILDIRIM_METIN_EN_COK).nullable(),
  gorsel: z.object({ ozet: OZET, ad: z.string().trim().min(1).max(255) }).strict().nullable(),
  hedef: z.object({
    tur: z.enum(YAYIN_HEDEF_TURLERI),
    // Herkese yayında boştur; öteki türlerde rol, istasyon ya da kişi kimlikleri.
    idler: z.array(KIMLIK).max(YAYIN_HEDEF_EN_COK, `En çok ${YAYIN_HEDEF_EN_COK} hedef seçilir.`)
      .refine((l) => new Set(l).size === l.length, 'Aynı hedef iki kez seçilemez.'),
  }).strict().refine((h) => (h.tur === 'herkes') === (h.idler.length === 0), 'Herkese yayında hedef seçilmez; öteki türlerde en az bir hedef seçilir.'),
  ortada: z.boolean(),
  onayIstenir: z.boolean(),
  // Boşsa hemen yayınlanır.
  yayinZamani: zamanSemasi.nullable(),
  bitis: zamanSemasi.nullable(),
}).strict();

export const bildirimYayinParametresi = z.object({ id: z.coerce.number<number>().pipe(KIMLIK) });
export const bildirimYayinListeSorgusu = z.object({ ...listeSorguAlanlari(['zaman']) });

const kisiKunyesi = z.object({ id: z.number().int(), ad: z.string().nullable() });
export const bildirimYayinSemasi = z.object({
  id: z.number().int(),
  tur: z.enum(YAYIN_TURLERI),
  simge: z.enum(YAYIN_SIMGELERI),
  baslik: z.string(),
  metin: z.string().nullable(),
  gorselVar: z.boolean(),
  yazan: kisiKunyesi,
  hedef: z.object({ tur: z.enum(YAYIN_HEDEF_TURLERI), idler: z.array(z.number().int()), adlar: z.array(z.string()) }),
  ortada: z.boolean(),
  onayIstenir: z.boolean(),
  yayinZamani: zamanSemasi,
  bitis: zamanSemasi.nullable(),
  // Alıcılara yazılmadıysa (ileri tarihli) null; sayılar da null.
  dagitildi: zamanSemasi.nullable(),
  aliciSayisi: z.number().int().nullable(),
  okuyanSayisi: z.number().int().nullable(),
  onaylayanSayisi: z.number().int().nullable(),
  olusturuldu: zamanSemasi,
  geriCekildi: zamanSemasi.nullable(),
  geriCeken: kisiKunyesi.nullable(),
});
export const bildirimYayinCevabi = bildirimYayinSemasi;
export const bildirimYayinListeCevabi = listeCevapSemasi(bildirimYayinSemasi);

export const bildirimYayinAlicisi = z.object({
  kisi: kisiKunyesi,
  okundu: zamanSemasi.nullable(),
  onaylandi: zamanSemasi.nullable(),
});
export const bildirimYayinAlicilariCevabi = z.object({ yayinId: z.number().int(), satirlar: z.array(bildirimYayinAlicisi) });

// Hazırla ekranının seçenekleri: roller, etkin istasyonlar, etkin ve girişli kişiler.
export const bildirimYayinHedefleriCevabi = z.object({
  roller: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string() })),
  istasyonlar: z.array(z.object({ id: z.number().int(), ad: z.string() })),
  kisiler: z.array(z.object({ id: z.number().int(), ad: z.string() })),
  // Herkese yayının bugünkü alıcı sayısı (etkin ve girişli kişiler).
  herkesSayisi: z.number().int().nonnegative(),
});

// Ekran ortası (2147-3 a): kişinin ortada bekleyen bildirimleri, eskiden yeniye. Onay isteyen "Okudum, anladım" denene dek,
// onaysız olan okunana dek gelir; geri çekilen ve bitişi geçen yayın gelmez.
export const ortadakiBildirimSemasi = z.object({
  id: z.number().int(),
  onem: z.enum(BILDIRIM_ONEMLERI),
  // Elle yayının türü; otomatik bildirimde null (ekran önemden çizer).
  yayinTuru: z.enum(YAYIN_TURLERI).nullable(),
  simge: z.enum(YAYIN_SIMGELERI).nullable(),
  baslik: z.string(),
  metin: z.string().nullable(),
  yol: z.string().refine(kayitYoluMu).nullable(),
  kaynakModul: z.string(),
  // Elle yayında yazanın adı; otomatikte null.
  gonderen: z.string().nullable(),
  yayinId: z.number().int().nullable(),
  gorselVar: z.boolean(),
  onayIstenir: z.boolean(),
  olusturuldu: zamanSemasi,
});
export const ortadakiBildirimlerCevabi = z.object({ satirlar: z.array(ortadakiBildirimSemasi) });
export const bildirimOnayCevabi = z.object({ id: z.number().int(), okundu: zamanSemasi, onaylandi: zamanSemasi });

// Web Push (ADR 0031): uygulama kapalıyken cihaza içeriksiz sinyal. Varsayılan olarak görev, hatırlatma ve acil sinyal üretir;
// bilgi üretmez. Yönetici türe göre açıp kapatabilir; kişi kendi cihazını açıp kapatır.
export const turPushVarsayilani = (tur: BildirimTuru): boolean => turSinifi(tur) !== 'bilgi' || BILDIRIM_TURLERI[tur].onem === 'acil';

// Push servisinin cihaza verdiği adres; yalnız izin listesindeki servis adresleri kabul edilir (sunucu denetler).
export const PUSH_UC_NOKTA_EN_UZUN = 2048;
export const bildirimPushDurumuCevabi = z.object({
  // Sunucuda Web Push açık mı (ortam değişkeni); kapalıysa abonelik düğmesi görünmez.
  acik: z.boolean(),
  // VAPID açık anahtarı (gizli değildir); tarayıcı aboneliği bu anahtarla açar. Kapalıyken null.
  acikAnahtar: z.string().nullable(),
  // Kişinin açık cihaz sayısı.
  cihazSayisi: z.number().int().nonnegative(),
});
export const bildirimPushAbonelikGovdesi = z.object({ ucNokta: z.string().min(1).max(PUSH_UC_NOKTA_EN_UZUN) }).strict();
export const bildirimPushTurSatiri = z.object({
  tur: z.enum(BILDIRIM_TUR_ANAHTARLARI),
  baslik: z.string(),
  onem: z.enum(BILDIRIM_ONEMLERI),
  kaynakModul: z.string(),
  acik: z.boolean(),
  varsayilan: z.boolean(),
});
export const bildirimPushTurleriCevabi = z.object({ satirlar: z.array(bildirimPushTurSatiri) });
export const bildirimPushTurDegistirGovdesi = z.object({ acik: z.boolean() }).strict();

// 3478 (3478-1 a, 3478-2 a): olay başına ana anahtar; satırı olmayan olay kapalıdır. Kademeli uyarının türleri kaynağın ayarına,
// ekip çağrısı kendi yönlendirmesine bağlıdır: anahtar listesinde yoktur ve her zaman gider. Kâğıttan almanın bilgisi atlanan onayın
// karşılığıdır, kapatılmaz (5680 a). Elle duyuru (yayın) bu yoldan geçmez.
export const HER_ZAMAN_GIDEN_TURLER: readonly string[] = ['arkon.ekip-cagrisi', 'uretim-emirleri.kartsiz-izin-istendi', 'belge-merkezi.yonetim-kagittan-alindi'];
export const KADEME_DENETIMLI_TURLER: readonly string[] = [
  ...new Set(KADEME_KAYNAK_ANAHTARLARI.flatMap((k) => kaynakKademeleri(k).map((n) => kademeTuru(k, n) as string))), 'projeler.hazirlik-ozet',
];
export const ANAHTARLI_TURLER = BILDIRIM_TUR_ANAHTARLARI.filter((t) => !HER_ZAMAN_GIDEN_TURLER.includes(t) && !KADEME_DENETIMLI_TURLER.includes(t)) as [BildirimTuru, ...BildirimTuru[]];
export const anahtarliTurMu = (tur: string): boolean => (ANAHTARLI_TURLER as readonly string[]).includes(tur);
export const OLAY_TOPLU_EN_COK = 200;

export const bildirimOlayParametresi = z.object({ tur: z.enum(ANAHTARLI_TURLER) });
export const bildirimOlayAcikSatiri = z.object({
  tur: z.enum(ANAHTARLI_TURLER),
  baslik: z.string(),
  onem: z.enum(BILDIRIM_ONEMLERI),
  kaynakModul: z.string(),
  acik: z.boolean(),
  // Satırı olmayan olayda null (kapalı); yazım bu sürümle gelir.
  surum: z.number().int().nullable(),
});
export const bildirimOncekiHali = z.object({
  // Kapanış anı (göç); kayıt yoksa null.
  alindi: zamanSemasi.nullable(),
  donuldu: zamanSemasi.nullable(),
});
export const bildirimOlayAciklariCevabi = z.object({ satirlar: z.array(bildirimOlayAcikSatiri), oncekiHal: bildirimOncekiHali });
export const bildirimOlayAcikDegistirGovdesi = z.object({ acik: z.boolean(), surum: z.number().int().min(1).nullable() }).strict();
export const bildirimOlayTopluGovdesi = z.object({
  turler: z.array(z.enum(ANAHTARLI_TURLER)).min(1).max(OLAY_TOPLU_EN_COK).refine((l) => new Set(l).size === l.length, 'Aynı olay iki kez seçilemez.'),
  acik: z.boolean(),
}).strict();
export const bildirimOncekiHaleDonGovdesi = z.object({}).strict();

export type BildirimOlayAcikSatiri = z.output<typeof bildirimOlayAcikSatiri>;
export type BildirimOlayAciklariCevabi = z.output<typeof bildirimOlayAciklariCevabi>;
export type BildirimOlayAcikDegistirGovdesi = z.input<typeof bildirimOlayAcikDegistirGovdesi>;
export type BildirimOlayTopluGovdesi = z.input<typeof bildirimOlayTopluGovdesi>;

export type Bildirim = z.output<typeof bildirimSemasi>;
export type BildirimListeSorgusu = z.input<typeof bildirimListeSorgusu>;
export type BildirimListeCevabi = z.output<typeof bildirimListeCevabi>;
export type BildirimSayacCevabi = z.output<typeof bildirimSayacCevabi>;
export type TumunuOkunduCevabi = z.output<typeof tumunuOkunduCevabi>;
export type CagriYonlendirmeSatiri = z.output<typeof cagriYonlendirmeSatiri>;
export type CagriYonlendirmeCevabi = z.output<typeof cagriYonlendirmeCevabi>;
export type CagriEkiplerimCevabi = z.output<typeof cagriEkiplerimCevabi>;
export type CagriYonlendirmeDegistirGovdesi = z.input<typeof cagriYonlendirmeDegistirGovdesi>;
export type BildirimAliciSatiri = z.output<typeof bildirimAliciSatiri>;
export type BildirimAlicilariCevabi = z.output<typeof bildirimAlicilariCevabi>;
export type BildirimAliciDegistirGovdesi = z.input<typeof bildirimAliciDegistirGovdesi>;
export type BildirimGosterimSatiri = z.output<typeof bildirimGosterimSatiri>;
export type BildirimGosterimleriCevabi = z.output<typeof bildirimGosterimleriCevabi>;
export type BildirimGosterimDegistirGovdesi = z.input<typeof bildirimGosterimDegistirGovdesi>;
export type YayinSimgesi = (typeof YAYIN_SIMGELERI)[number];
export type BildirimYayinlaGovdesi = z.input<typeof bildirimYayinlaGovdesi>;
export type BildirimYayinlaGirdisi = z.output<typeof bildirimYayinlaGovdesi>;
export type BildirimYayini = z.output<typeof bildirimYayinSemasi>;
export type BildirimYayinListeCevabi = z.output<typeof bildirimYayinListeCevabi>;
export type BildirimYayinAlicilariCevabi = z.output<typeof bildirimYayinAlicilariCevabi>;
export type BildirimYayinHedefleriCevabi = z.output<typeof bildirimYayinHedefleriCevabi>;
export type OrtadakiBildirim = z.output<typeof ortadakiBildirimSemasi>;
export type OrtadakiBildirimlerCevabi = z.output<typeof ortadakiBildirimlerCevabi>;
export type BildirimOnayCevabi = z.output<typeof bildirimOnayCevabi>;
export type BildirimPushDurumuCevabi = z.output<typeof bildirimPushDurumuCevabi>;
export type BildirimPushAbonelikGovdesi = z.input<typeof bildirimPushAbonelikGovdesi>;
export type BildirimPushTurSatiri = z.output<typeof bildirimPushTurSatiri>;
export type BildirimPushTurleriCevabi = z.output<typeof bildirimPushTurleriCevabi>;
export type BildirimPushTurDegistirGovdesi = z.input<typeof bildirimPushTurDegistirGovdesi>;
