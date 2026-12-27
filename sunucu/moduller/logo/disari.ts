import { logoAyariOku } from './ayar.ts';
// Ters yöndeki bağ (293 a): stok logoyu ithal edemez; fişin Logo durumunu sunucu/kablolama.ts stoğa bu çözücüyle bağlar.
export { devreyeFisiDurumlari, devreyeFisiIstegindenVazgec, malzemeFisiLogoDurumlari } from './servis.ts';
// Ters yöndeki bağ (LOG-1 a): malzemeler logoyu ithal edemez; geçerli birim seti kodlarını sunucu/kablolama.ts bağlar.
export { gecerliBirimSetiKodlari } from './servis.ts';
// Ters yöndeki bağ (2089-2 a): malzemeler yeni stok kodu verirken Logo'da kullanılan kodları bununla atlar; sunucu/kablolama.ts bağlar.
export { logodaKullanilanMalzemeKodlari } from './servis.ts';
// 2116 (kararlar 2116-2 a, 2116-3 c): malzemeler "Logo'dan gelenler" listesini aynadan okur, Logo'dan alınan kartın kod eşlemesini yazar;
// stok Logo toplamını karşılaştırma ve açılış devri için okur. Hepsini sunucu/kablolama.ts bağlar; yetki denetlemezler.
// 4763: kart ya da firma hazır olunca onu bekleyen Logo belgeleri yeniden değerlendirilmek üzere işaretlenir.
export { firmaHazir, kartHazir } from './otomatik-alma/servis.ts';
// 4763 S2: sipariş listesindeki bekleyen Logo belgeleri ve siparişlerin Logo'da kalan satırları.
export { bekleyenBelgeler, siparisinLogodaKalanSatiri, siparislerinLogoEksikleri } from './otomatik-alma/bekleyen.ts';
export { logodakiMalzemeKartlari, logodakiMalzemeKodlari, logodakiMalzemeOzeti, logodakiStokToplamlari, malzemeEslemesiYaz, tmiStokKodlari } from './servis.ts';
// 4596: açılış sayımı Logo farkı (tek ambar). Yetki denetlemez; çağıran stok.sayim-onayla ister.
export { logoAmbarStokAynasi, type LogoAmbarStokAynasi } from './servis.ts';
export type { LogoAynaOzeti } from './servis.ts';
export type { CariOkumasi, LogoCariAynasi } from './servis.ts';
export { logodakiCariAynasi } from './servis.ts';
// 4764: müşteri aramasının CRM durumu; saklananı okur. sunucu/kablolama bağlar.
export { logodakiCariCrm } from './cari-crm/servis.ts';
export type { LogoCari, LogoMalzemeKarti, LogoStokSatiri } from './kurallar.ts';
// 2118: müşteri-tedarikçi Logo carisini arar ve tek cariyi okur (yalnız GET); sunucu/kablolama.ts bağlar.
export { logodaCariAra, logodanCariOku, logodanCrmKodlari } from './isler.ts';
export { logodaTmiActi, malzemeKartiIzleri } from './sorgular.ts';
// Güvenlik Merkezi ayar denetimi (2164) yalnız bağlantının açık olup olmadığını okur; adres ve anahtar modülden çıkmaz.
export function logoBaglantisiAcikMi(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return logoAyariOku(env) !== null;
}
// 3314: güncelleyici (araclar/logo-yardimcisi-guncelle.ts) yeni paketteki yardımcı kaynağının özetini aynı kuralla hesaplar.
export { pakettekiOzet } from './yardimci-surumu.ts';
// 4148: yardımcıyı yenileyen adımlar (araclar/logo-yardimci-acilis.ts, paket sonrası) sonucu sunucunun okuduğu biçimde yazar.
export { YENILEME_KAYDI, yenilemeKaydiSemasi, yenilemeKaydiYolu, type YenilemeKaydi } from './yardimci-yenileme.ts';
// 3315 madde 7: proje değişti olayı (sunucu/kablolama.ts bağlar); duran proje yeniden sıraya girer.
export { projeDegisti as logoProjesiDegisti } from './proje.ts';
// 4217 D2b (Risk 7): satın alma sipariş grubu kurulurken sipariş için Logo giden izi (niyet, deneme ya da kayıt) var mı; varsa gönderim
// başlamıştır, sipariş gruplanmaz. Bağı kablolama kurar (satın alma logo'yu ithal etmez).
export { logoGidenIzleri } from './servis.ts';
// 4463: malzeme seçicilerinin Logo araması (önbellek, kuyruk ve kişi sınırıyla); malzemeler kablolamayla çağırır, CORE durumunu kendisi kurar.
export { logodaMalzemeAra } from './isler.ts';
