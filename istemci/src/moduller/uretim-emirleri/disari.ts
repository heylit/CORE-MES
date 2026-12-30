// Başka modül ekranlarının ithal edebildiği tek dosya.
import { anahtarlar } from './anahtarlar.ts';

// Okutulan emrin sıradaki fason adımına gidiş (kart #97); Malzeme · Teslim paneli Teslim et altında gösterir.
export { FasonaGonder } from './FasonaGonder.tsx';
// 5382: firması seçilmemiş fasonun gidişini yazan ekranlar firmayı aynı alanla sorar.
export { FasonFirmaAlani } from './FasonFirmaAlani.tsx';
export { fasonFirmaHatasi, type FasonFirmaSecimi } from './fason-satiri.ts';
// Emir ve iş emri durumunun tek sözlüğü (1389 a); sözlüğün kendisi sözleşmededir (projeler için döngüsüz).
export { CALISMA_DURUMU, EMIR_DURUMU, IS_EMRI_DURUMU, KAPANIS_SONUCU, emirDurumuGosterimi } from '#paylasilan/sozlesme/emir-durumu.ts';
// Hazırlık maddelerinin adı ve sahibi, iş emri hücresinin hâli (2057 a: emir ayrıntısı ve Üretim Terminali aynı listeyi okur).
export { MADDE as HAZIRLIK_MADDE_BILGISI, hucreHali as hazirlikHucreHali } from './hazirlik-bilgisi.ts';
// Adım Durumu (2893-3 b): statünün adı, tonu ve simgesi; Üretim Terminali emrin adımlarını sayfayla aynı sözlükle gösterir.
export { STATU as ADIM_STATUSU } from './adim-durumu.ts';
// Rota akışı (3136 a): emrin adımları yan yana, bu adım ve toplam gidişat; Üretim Terminali ve refakat kartı okutması aynı parçayı çizer.
export { RotaAkisi, type RotaAkisiAdimi } from './RotaAkisi.tsx';
// Liste ve emir ayrıntısı (3003 a): Reçete ve Rota açma penceresini ve emrin işlemlerini parametre olarak verip bu adreslerde çizer.
export { UretimEmirleri, type EmirAcmaYuvasi, type YeniEmirIstegi } from './UretimEmirleri.tsx';
export { EmirAyrintisi } from './EmirAyrintisi.tsx';
// Yeni emir ve emre bağlı işlerin (rework, telafi, ek adım) tek penceresine Reçete ve Rota kendi formlarını yuva olarak verir.
export { AltDugmeler, hataliAlanaGit, type IsAcmaYuvalari } from './is-acma/ortak.tsx';
export { parcaRevMetni } from './gorunum.ts';
// Alternatif kartla değişen bileşenin notu (3437); Reçete ve Rota emrin malzeme tablosunda aynı metni çizer.
export { IkameNotu } from './IkameNotu.tsx';
// Başka modülün köprüsünden emre yazılınca (iptal, plana al, bölme) liste ve ayrıntı bu önekle yeniden okunur; yoksa 30 sn eski kalır.
export const URETIM_EMIRLERI_ONBELLEGI = anahtarlar.hepsi;
export const BEKLEYEN_ISLER_ONBELLEGI = anahtarlar.bekleyenIsler;
// 3155: refakat kartı okutulunca emrin özeti (Malzeme · Teslim paneli okutma sonucu).
export { KartEmirOzeti, useEmirAdimlari, useEmirParcaAdi } from './KartEmirOzeti.tsx';
// Adım tablosu (3581): Reçete ve Rota emrin adım satırlarını (alt emir, ek adım, plan saati) verir, tabloyu bu modül çizer.
export type { AdimTablosuYuvasi, EklemeYuvasi, TabloSatiri } from './AdimTablosu.tsx';
export { MuayeneBelgeleri, useMuayeneBelgeleri } from './MuayeneBelgeleri.tsx';
// 5526: rotada tanımlı kaynağında muayenenin ayrıntısı, komutları ve karara bağlı belgeleri; pencereleri Kalite Merkezi çizer.
export { KararBelgeleri } from './KararBelgeleri.tsx';
export { EmrinMuayeneleri } from './EmrinMuayeneleri.tsx';
export { useKaynaktaMuayene, useMuayeneKomutu, useYapilanMuayeneler } from './kaynakta-muayene.ts';
// 3968 a: Üretim Terminali ayarı (Arkon Ayarlar) ve terminalin başlatmadan önceki talimat onayı.
export { TALIMAT_OKUNDU_MADDESI, TALIMAT_ONAYI_ACIKLAMASI, TALIMAT_ONAYI_ETIKETI, useTalimatOnayAyari } from './talimat-onayi.ts';
// 4213: Üretim Terminali başlatma ve bitirme kuralları (Arkon Ayarlar › Üretim çizer; terminal kartsız başlatma kipini okur).
export {
  EKSIK_BITIRME_AYARI, KISI_KARTI_AYARI, alismaKisiKartiYaz, kisiKartiUyarir, maddeEtkisi, terminalGecisYaz, useAlismaGecisleri, useMaddeEtkisiYaz, useOnAyar,
  HEDEF_ASIMI_AYARI, KARTSIZ_BASLATMA_AYARI, TALIMAT_EKSIGI_AYARI, MAKINE_AYRIMI_AYARI, EMIR_MAKINESI_DISI_AYARI, OTOMATIK_ISTEK_AYARI, FAZLA_SAYIM_STOGU_AYARI, ONCEKI_HATALI_AYARI, ONCEKI_TESLIM_AYARI, oncekiTeslimGecerMi, kartsizSorarakMi, terminalKipi, useTerminalKurallari, useTerminalKuraliYaz,
  type TerminalKipi,
} from './terminal-kurallari.ts';
export { bekletmeBaslatmayiKapatir, degisiklikBeklemesi } from './Bekletme.tsx';
// 4320 D3: emir açma formu seçilen parçanın uygulanmalı notlarını gösterir; işaretliler açılan emrin onayı olarak yazılır.
export { AcilisDersSeridi, useAcilisDersleri, type AcilisDersleri } from './DersSeridi.tsx';
// 4322 a: Kalite Merkezi hurda ve red kararından sonra telafi açılışına emir sayfasının penceresiyle gider (tek pencere, tek kural).
export { TELAFI_YETKISI, telafiAdresi } from './Telafi.tsx';
// 4320 D4: Üretim Terminali'nde iş emrinin OP'sine ait önceki üretim notları ve operatörün "Okudum" onayı.
export { EmirDersSeridi } from './DersSeridi.tsx';
// 4710: düzenleme pencerelerinde değişmeyen alan; adet penceresi de aynı parçayı çizer.
export { KilitliAlan } from './KilitliAlan.tsx';
// 5099: emir plana alınınca işlerin SmartES'e henüz gitmediğini söyler, tek tıkla gönderir.
export { useSmartesPlanBildirimi } from './SmartesIslemleri.tsx';
