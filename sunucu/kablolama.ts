import type { Bag } from './kablolama/bag.ts';
import { uretimEmirleriBaglari } from './kablolama/uretim-emirleri.ts';
import { sevkiyatBaglari } from './kablolama/sevkiyat.ts';
import { stokBaglari } from './kablolama/stok.ts';
import { atolyeBaglari } from './kablolama/atolye.ts';
import { istasyonlarBaglari } from './kablolama/istasyonlar.ts';
import { durusNedenleriBaglari } from './kablolama/durus-nedenleri.ts';
import { rotaBaglari } from './kablolama/rota.ts';
import { belgeMerkeziBaglari } from './kablolama/belge-merkezi.ts';
import { satinAlmaBaglari } from './kablolama/satin-alma.ts';
import { degisiklikYonetimiBaglari } from './kablolama/degisiklik-yonetimi.ts';
import { prosesBaglari } from './kablolama/proses.ts';
import { kaliteMerkeziBaglari } from './kablolama/kalite-merkezi.ts';
import { malzemelerBaglari } from './kablolama/malzemeler.ts';
import { geometriBaglari } from './kablolama/geometri.ts';
import { markalamaBaglari } from './kablolama/markalama.ts';
import { musteriTedarikciBaglari } from './kablolama/musteri-tedarikci.ts';
import { planBaglari } from './kablolama/plan.ts';
import { finansBaglari } from './kablolama/finans.ts';
import { siparislerBaglari } from './kablolama/siparisler.ts';
import { projelerBaglari } from './kablolama/projeler.ts';
import { bildirimBaglari } from './kablolama/bildirim.ts';
import { ikBaglari } from './kablolama/ik.ts';
import { takimhaneBaglari } from './kablolama/takimhane.ts';
import { etiketMerkeziBaglari } from './kablolama/etiket-merkezi.ts';
import { toplantilarBaglari } from './kablolama/toplantilar.ts';
import { ayarlarBaglari } from './kablolama/ayarlar.ts';
import { ortakDosyalarBaglari } from './kablolama/ortak-dosyalar.ts';
import { smartesBaglari } from './kablolama/smartes.ts';
import { cekirdekBaglari } from './kablolama/cekirdek.ts';
import { saglikBaglari } from './kablolama/saglik.ts';
import { tezgahBaglantisiBaglari } from './kablolama/tezgah-baglantisi.ts';
import { akisBaglari } from './kablolama/akis.ts';
import { oeeBaglari } from './kablolama/oee.ts';
import { kalibrasyonBaglari } from './kablolama/kalibrasyon.ts';
import { kisilerBaglari } from './kablolama/kisiler.ts';
import { nizamiyeBaglari } from './kablolama/nizamiye.ts';
import { denetimBaglari } from './kablolama/denetim.ts';
import { vardiyaBaglari } from './kablolama/vardiya.ts';
import { denetimHazirlikBaglari } from './kablolama/denetim-hazirlik.ts';
import { idariIslerBaglari } from './kablolama/idari-isler.ts';
import { malzemeIziBaglari } from './kablolama/malzeme-izi.ts';
import { oturumBaglari } from './kablolama/oturum.ts';

export { bag } from './kablolama/bag.ts';
export type { Bag } from './kablolama/bag.ts';
export { kalibrasyonKademeKayitlari, bakimKademeKayitlari, siparisTerminKademeKayitlari, siparisOnayKademeKayitlari, dofKademeKayitlari, hataliParcaKademeKayitlari, siparisTerminRiskiKademeKayitlari, fasonTeslimKademeKayitlari } from './kablolama/bildirim.ts';
export { URETIM_EMRI_KAYNAKLARI, SATIN_ALMA_KAYNAKLARI, uretimEmriSaglayicisi, satinAlmaSaglayicisi, ortakDosyalarMusteriProjeKaynagi } from './kablolama/ortak-dosyalar.ts';

// Ters yöndeki bütün bağlar burada (ADR 0006): haberi veren modül dinleyeni ithal edemez, dinleyen de kendini yükleme anında
// kaydetmez. Kayıt yükleme yan etkisiyle olsaydı, dinleyen modül yüklenmeden koşan süreç (iş, araç, test) olayı sessizce
// kaçırır, çözücüsü olmayan stok sayımı statüsüz yazardı. Sıra bugünkü yükleme sırasıdır (stok, sonra sevkiyat): aynı olayın
// dinleyicileri bu sırayla, komutla aynı işlemde koşar.
// Bağlar modül başına dosyadadır (sunucu/kablolama/<modül>.ts; modül, bağın kancasını tutan modüldür): iki iş farklı modülün
// bağını ekleyince aynı satırda çakışmaz. Aynı olayın dinleyicileri hep aynı dosyada, bu sırayla kurulur.
export function sunucununBaglari(): Bag[] {
  return [
    ...uretimEmirleriBaglari(),
    ...sevkiyatBaglari(),
    ...stokBaglari(),
    ...atolyeBaglari(),
    ...istasyonlarBaglari(),
    ...durusNedenleriBaglari(),
    ...rotaBaglari(),
    ...belgeMerkeziBaglari(),
    ...satinAlmaBaglari(),
    ...degisiklikYonetimiBaglari(),
    ...prosesBaglari(),
    ...kaliteMerkeziBaglari(),
    ...malzemelerBaglari(),
    ...geometriBaglari(),
    ...markalamaBaglari(),
    ...musteriTedarikciBaglari(),
    ...planBaglari(),
    ...finansBaglari(),
    ...siparislerBaglari(),
    ...projelerBaglari(),
    ...bildirimBaglari(),
    ...ikBaglari(),
    ...takimhaneBaglari(),
    ...etiketMerkeziBaglari(),
    ...toplantilarBaglari(),
    ...ayarlarBaglari(),
    ...ortakDosyalarBaglari(),
    ...smartesBaglari(),
    ...cekirdekBaglari(),
    ...saglikBaglari(),
    ...tezgahBaglantisiBaglari(),
    ...akisBaglari(),
    ...oeeBaglari(),
    ...kalibrasyonBaglari(),
    ...kisilerBaglari(),
    ...nizamiyeBaglari(),
    ...denetimBaglari(),
    ...vardiyaBaglari(),
    ...denetimHazirlikBaglari(),
    ...idariIslerBaglari(),
    ...malzemeIziBaglari(),
    ...oturumBaglari(),
  ];
}

let kuruldu = false;

// Bir bağ eksikse hiçbiri kurulmaz ve hata atılır: yarım kablolu süreç olayı sessizce kaçırırdı; çağıran (sunucu, örnek veri,
// test ön yüklemesi) açılmaz.
export function kablola(baglar: readonly Bag[] = sunucununBaglari()): void {
  const eksikler = baglar.filter((b) => b.eksik).map((b) => b.ad);
  if (eksikler.length > 0) throw new Error(`Modüller arası bağ eksik: ${eksikler.join(', ')}`);
  if (kuruldu) return;
  kuruldu = true;
  for (const b of baglar) b.kur();
}
