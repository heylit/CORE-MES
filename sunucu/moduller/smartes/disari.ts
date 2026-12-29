import type { Db } from '#cekirdek/db.ts';
import { smartesAyariOku } from './ayar.ts';
import { ONAY_ILETILERI, type SayimYazilamamaTuru } from './kurallar.ts';
import { sayimYazilamamaNedeni as yazilamamaNedeni } from './servis.ts';
import { yazilamayanSayimlar } from './sorgular.ts';

// SmartES hesapları (kart 3174): CORE'un makine OEE'sini kablolama bağlar (OEE modülü aynı kattadır).
export { coreOeeCozucusuKaydet, rotaAdimCozucusuKaydet, rotaSureCozucusuKaydet, smartesEmriAciciKaydet } from './servis.ts';
// 4531: adımı değiştiren üretim emri olayları gönderimi beklemeden tetikler (kablolama bağlar).
export { ayarGonderimTetigi, gonderimTetigiDinleyicisi } from './isler.ts';
// 4248 G4: Üretim akışının SmartES satırları (yazılmamış ya da duruş nedeni eşlenmeden yazılmış hareketler). Yetkiyi (sayfa.smartes)
// çağıranın ucu denetler.
export { uretimAkisiHareketleri, type SmartesAkisSatiri } from './uretim-akisi/sorgular.ts';
// 4277 D4: yazılamayan doğrudan sayım ve fire; neden türü kayıttaki iletiden (ham ileti akışa çıkmaz).
export { uretimAkisiSayimlari, type SmartesSayimAkisSatiri } from './uretim-akisi/sorgular.ts';
export { sayimYazilamamaNedeni } from './servis.ts';
// 4770: adımın CORE'a yazılmamış SmartES sayımları (yazılamayan, bekleyen, okunmakta olan geçmiş); Üretim girişi tablosu okur.
export { takiliSayimlar } from './takili-sayim.ts';
export type { TakiliSayim } from './takili-sayim-kurallar.ts';
// 4770 D4: SmartES'in saydığı adımda CORE'dan yazılan fark (telafi); Üretim girişi yazar ve okur. Yetki denetlemez.
export { telafiYaz } from './telafi.ts';
export { smartesFarklari } from './adim-farki.ts';
export { telafiKayitlari, telafiNetleri, type TelafiKaydi } from './sorgular/telafi/sorgular.ts';
// 4676: eşlenmemiş SmartES kullanıcısının ayardaki kişiyle yazılan kayıtları (Üretim akışının notu); yedek kişi ayarının denetimi.
export { yedekliHareketler, yedekliSayimlar, type YedekliHareket } from './uretim-akisi/sorgular.ts';
// 4874: aktarımın açılış anı ayar değişikliğiyle aynı işlemde yazılır (kablolama ayar olayına bağlar).
export { aktarimAcilisiniYaz, eslenmemisKisiDenetle } from './servis.ts';
export { smartesYedekKisiNotu } from './kurallar.ts';
// 4623 B: terminal başlatmasının "SmartES'te çalışıyor" uyarısı (kablolama.ts uretim-emirleri kancasına bağlar).
// 4851 D6: tezgâh şeridinin "SmartES bu tezgâhta başka iş gösteriyor" uyarısı.
export { acikIsMakineleri, makineninEmirsizIsi, terminaldekindenBaskaIs } from './servis.ts';
// 4760: devreye alırken depoya girilmeyecek denen bitmiş parça (kablolama stok kancasına bağlar).
export { girmeyenBitmisler } from './sorgular/devreye-alma/sorgular.ts';
// 4677: SmartES emrinin iptal ve arşiv kapısı (kablolama.ts uretim-emirleri çözücüsüne bağlar).
export { kapanisDurumu } from './emir-kapanisi.ts';
// 4623 B3: terminal şeridinin "SmartES'te başladı / kişi eşlemesi bekliyor / bilgi eski" satırı (arkon paketi).
export { adimSmartesCalismalari, type AdimSmartesCalismasi } from './servis.ts';
export type { SayimYazilamamaTuru } from './kurallar.ts';
export type { CoreOeeCozucusu } from './servis.ts';

// Güvenlik Merkezi ayar denetimi (2164) yalnız bağlantının açık olup olmadığını okur; adres modülden çıkmaz.
export function smartesBaglantisiAcikMi(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return smartesAyariOku(env) !== null;
}

// 5522: bugün yazılamamış sayımların adımı ve neden türü (kablolama stokun gece sayaçlarına bağlar); bağlantı kapalıysa null.
export async function yazilamayanSayimNedenleri(db: Db): Promise<{ isEmriId: number; neden: SayimYazilamamaTuru }[] | null> {
  if (!smartesBaglantisiAcikMi()) return null;
  return (await yazilamayanSayimlar(db, null)).map((x) => ({ isEmriId: x.isEmriId, neden: yazilamamaNedeni(x.bekleme, x.hata) }));
}

// Tezgah bağlantısı denemesi (3373) aynı kodlu makinenin son SmartES değerini yan yana gösterir; yalnız okur.
export { smartesCalisanMakineler, smartesMakineDegerleri } from './servis.ts';
// Tanı (4128): makinenin son ham okumaları (bellekte) ve sayaç örnekleri; yalnız okur.
export { smartesHamOrnekleri, smartesSayacOrnekleri } from './servis.ts';
export type { HamMakineOrnegi } from './kurallar.ts';
// 4219 D4: SmartES'in "kaynak değişti" reddi Üretim akışı listesinde sahip etiketine çevrilir (akış modülü neden metnini tanır).
export const KAYNAK_DEGISTI_ILETISI: string = ONAY_ILETILERI.kaynakDegisti;
