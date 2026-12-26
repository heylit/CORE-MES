import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as TepkiTusu, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { BILDIRIM_CEKMECESI_AC } from '../../../bildirim/disari.ts';
import {
  Dugme, KodOkuyucu, Orb, OzetKatmani, Pencere, Rozet, Sekmeler, Simge, TusTakimi, useBildirim, useYerindeBildirimler, type BildirimKaydi, type BildirimTonu,
} from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { KabukUstYuvasi } from '../../../../ortak/arayuz/Kabuk.tsx';
import { CAGRI_GERIYE_MS, acikCagrilar, cagriyiKur, type CagriSatiri } from '../../../../../../arkon/web/src/data/acik-cagri.ts';
import { baslatmaUyarisi, uyariliBaslatmaIletisi } from '../../../../../../arkon/web/src/data/baslatma-uyarisi.ts';
import {
  baslatmaGeriAlma, baslatmaGeriUygula, durumEsitle, durumEsitleme, durumGeriAlma, durumIletisi, durumunIsiMi, geriAlinacakIs, sayimGeriAlma, sayimGeriUygula, sayimKapaliNedeni, smartesCalismaMetni, smartesCalismasi, smartesBaskaIsMetni, smartesEmirsizMetni, smartesMakineleri, smartesSayimi, smartesUretimi, SMARTES_BASLATTI_ILETISI, SMARTES_SAYIM_ILETISI, SMARTES_URETIM_ILETISI,
  KUYRUK_BITTI_OLAYI, SAYIM_YENIDEN_YAZILDI_OLAYI, type DurumEsitleme, type SayimGeriAlma,
  KAYIT_SONUCU_OLAYI, kayitSonucu,
} from '../../../../../../arkon/web/src/data/biten-is.ts';
import { CAKISMA_ILETISI, CAKISMA_OLAYI } from '../../../../../../arkon/web/src/data/cakisma.ts';
import { eskiCizim, eskiCizimGorevi, type MerkezDosyasi } from '../../../../ortak/cizim/cekirdek/cizim-merkezi.ts';
import { hazirlikUyarisi } from '../../../../../../arkon/web/src/data/cnc-hazirlik.ts';
import { BOS_SURE, durumBaslangici, durumKaydiGerekir, sunucuSuresiniAl, sureBaslangiciOku, type SureBaslangici } from '../../../../../../arkon/web/src/data/durum-kaydi.ts';
import { nedenAdi as nedenAdiYaz } from '../../../../../../arkon/web/src/data/durus-nedeni.ts';
import { IS_DEGISIMI_KODU } from '#paylasilan/sozlesme/durus-nedenleri-sabitleri.ts';
import { EMIR_SEC_OLAYI, emirSeciminiAl, emirSirasi, isSeciminiAl, kartSeciminiAl, type EmirSecimiPenceresi } from '../../../../../../arkon/web/src/data/emir-secimi.ts';
import { ILETI_GITMEDI } from '../../../../../../arkon/web/src/data/gonderim-hatasi.ts';
import {
  ILK_PARCA_ONCE_SAY_ILETISI, ilkParcaKarari, ilkParcaSayimReddi, kaliteMerkeziNumuneYamasi, kararBekleyenSayisi, yenidenIlkParcaAcik, yenidenIlkParcaTabani,
} from '../../../../../../arkon/web/src/data/ilk-parca.ts';
import { gecisteDuraklatilacaklar, oneAlinanSuruyor, siraAnahtari, yeniOneAlinan } from '../../../../../../arkon/web/src/data/is-gecisi.ts';
import { ilkAcilis, secilebilirIstasyonlar } from '../../../../../../arkon/web/src/data/istasyon-sec.ts';
import { elleNumuneOlculeri } from '../../../../../../arkon/web/src/data/kontrol-plani.ts';
import { saatMetni } from '../../../../../../arkon/web/src/data/buyuk-ekran.ts';
import {
  AYRIM_YENILEME_MS, ayrimAciklamasi, calisilanMakineler, kayittakiMakineler, kilitsizSecim, makineAyrimi, makineSecimiGorunur, seciliMakineler, secimOzeti,
  type MakineAyrimlari,
} from '../../../../../../arkon/web/src/data/makine-secimi.ts';
import { gonderimMetni, kmBagsizPlan, numuneKartiKarari, retGerekcesiMetni, sonNumuneDurumu, yeniNumuneYamasi, type NumuneGonderimi } from '../../../../../../arkon/web/src/data/numune.ts';
import { useNumuneYolu } from './numune-yolu.ts';
import {
  KART_YENILEME_MS, girdiAdaylari, kartDoldu, kartEmirleri, isEmriIsi, kartOkutmaKarari, refakatIsi, sayimKartAlani, baslatmaKartAlani, type KartSecimNedeni, type RefakatKarti,
} from '../../../../../../arkon/web/src/data/refakat-karti.ts';
import { sayilmayanMetni } from '#paylasilan/sozlesme/kural-gecisi-sabitleri.ts';
import type { AdimPaylariCevabi, BitisiGeriAlCevabi, HataliCevabi, HataliGovdesi, HataliIptalAdayiCevabi, HataliIptalCevabi, HataliLotSecimi, HataliSayilmayanSorusu, TerminalKuraliAyari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kodTuru } from '#paylasilan/kod-sozlugu.ts';
import { tmiEmirId } from '../../../../../../arkon/web/src/data/tmi-adim.ts';
import { girenAsimiMetni, useGirenSiniri, type GirenAsimi } from './giren-siniri.ts';
import { hataliAdet } from '../../../../../../arkon/web/src/data/hatali-adet.ts';
import { topluGirisBuyukMu } from '../../../../../../arkon/web/src/data/toplu-giris.ts';
import { AgHatasi, api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../../../ortak/veri/istek-kimligi.ts';
import { operatoreAcik } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { durusNedeni, planliNedenMi } from '../cekirdek/ayarlar.ts';
import { GUN_ADLARI, iki, sayi } from '../cekirdek/bicim.ts';
import { CAGRI_EKIPLERI, YETKI_ADLARI } from '../cekirdek/sabitler.ts';
import { AnlikDurum, durumOzeti } from './DurumGostergesi.tsx';
import { IsKimligi } from './IsKimligi.tsx';
import { rotaKisaMetni } from './emir-rotalari.ts';
import { BildirimSekmesi } from './BildirimSekmesi.tsx';
import { Bildirdiklerim, useBildirdiklerim } from './Bildirdiklerim.tsx';
import { hazirlikSatirlari, terminalGosterir, useHazirlik, type HazirlikSatiri } from './HazirlikListesi.tsx';
import { ONIZLEME_SEKME_OLAYI } from './onizleme-olay.ts';
import { useOperatorHazirligi } from './operator-hazirligi.ts';
import { TalimatListesi, acikGrup, degerIster, useTalimatlar, zorunluEksikler } from './Talimatlar.tsx';
import { acikSinirDisiOlculer, ayrilanParcaninOlculeri, gorevKimligi, simdiGorevleri, tekilGorevler } from './simdi.ts';
import { ondalikYazi } from '../../../../ortak/cizim/kurallar.ts';
import { bip } from '../cekirdek/ses.ts';
import { acilanIstasyon, cihazinIstasyonu, geciciIstasyonuSil, geciciIstasyonuYaz } from '../cekirdek/gecici-istasyon.ts';
import { istasyonBul, istasyonListesi, makineBul, tabletIstasyonu } from '../cekirdek/tesis.ts';
import type { Perm } from '../cekirdek/tipler.ts';
import { isMerkezinde } from '../cekirdek/yetki.ts';
import { anlikVardiya, durusPencereleri, siradakiDurus, suankiDurus } from '../cekirdek/vardiya.ts';
import { yerel } from '../cekirdek/yerel.ts';
import { BaglantiDurumu } from '../ortak/BaglantiDurumu.tsx';
import type { CizimTaslagi, NotTaslagi } from '../../../../ortak/cizim/TeknikResim.tsx';
import type { ResimNotu, TeknikResimKontrolu } from '../cizim/index.tsx';
import type { ArkonEkranOzellikleri } from '../sayfalar.ts';
import { useArkon, useSimdi } from '../veri/baglam.ts';
import type { Ileti } from '../veri/depo.ts';
import {
  IS_TURLERI, IstasyonSecici, SEVIYELER, TakimKarti, UyariPenceresi, isKurallari, istasyonAyari, istasyonPaneli, isTuru,
  OLCENLER, numuneEtiketi, numuneOlculeri, numunePlani, sinirYakin, type IstasyonKaydi, type PanelArayuzu, type Uyari,
} from '../hazirlik/index.tsx';
import { YerelAdimlar } from './Adimlar.tsx';
import { OlcuListesi } from './OlcuListesi.tsx';
import { Analiz } from './Analiz.tsx';
import { useDarEkran, useMerkezUyarilari, useSikNedenler, useTerminalVardiyasi, useVardiyaKaydi, useYanPanelSigar } from './kancalar.ts';
import { eylemiGeriAl, gitmemisKayitVar, useEsCihaz, useKayittanSonra, uzakHal } from './es-cihaz.ts';
import { analizIstegi, ozetimIstegi, uzakModIstegi } from './hesap-istekleri.ts';
import { vardiyaOzetiAcicisiKaydet } from './vardiya-ozeti-istegi.ts';
import { BAGLANTISIZ_TESLIM, etiketinYerelKarti, KART_DEGIL_ILETISI, KART_YOK_ILETISI, TESLIM_YETKISIZ_ILETISI, terminalOkutmasi, URETIM_ETIKETI_KAYITSIZ, uretimEtiketiKarti, useElOkuyucu } from './el-okuyucu.ts';
import { kartNumarasiGibi } from '../../../../ortak/veri/kart-degistir.ts';
import { siraNedenleri } from './sira-nedeni.ts';
import { beklenenAdimMetni, bekleyenIsMetni, ekrandakiBekleyen, siradakiIs, useSiraTakibi } from './siradaki-is.ts';
import {
  DURUM_ILETISI, DURUM_SIMGESI, EYLEM_DURUMU, URETIM_EYLEMLERI, baslangicUyarilari, bosIs, durusOnerileri, eksikTakimTabanlari, hazirlikMetni,
  bagsizNumuneBildirimi, numuneGonderildiBildirimi, numuneYoluGorevi, NUMUNE_KART_TESLIMI_OLAYI, ilkParcaKalemleri, ilkParcaKapisi, uzakKendiligindenAcilir, isSekmeleri, acilirSekmeAdi, vardiyaKalaniMetni, kararOzeti, olcumuGeriAl, kontrolTakvimi, numuneAraligi, etkinIsSirasi, bekleyenHaller, bekleyenSayimlar, gitmemisSayimVar, kuyrukSonrasiOkunur, bittiIsaretiniKaldir, paketleriBirlestir, simgeSec, bekletmeGorevi, bekletmeNotu, BEKLEMEDE_KAPALI,
  sonucBelgesi, takimUyarilari, tonAdi, uyariAnahtari, vardiyaHesabi, vardiyaOzeti, zamaniGelenUyarilar, hurdaUyarisi, bitisOzeti, bitirmeEksigi, sayilmamisAdet, sayimKaydiKimligi, sayimsizBitirme, fazlaMetni, FAZLA_ARTI, HEDEF_DOLDU_BITIR, PARCA_YOK_BITIR, hedefiSifirMi, hedefDoluMu, tmiIlkParcaGerekli,
  type EkranSekmesi, type IsAdimi,
  hataliNedenleri, hataliUstSiniri, hedefteDuranHatali, sekmeKarari,
  acilisIsSirasi, acilistaKisininIsi, ekrandakiBiteniTut, emirdeSeciliMakineler, isBasladiMi, basladiIletisi, BASLADI_ILETI_SURESI_MS, paketIletisiYenilemeIster, kayitIletisiYenilemeIster, KAYIT_ILETISI_BEKLEME_MS, GIZLI_SAAT_MS, sahaDevriIletisi,
  bildirimAdedi, bildirimGorevi, gecerliIletiler, numuneBildirimi, pencereBildirimleri, rozetYazisi, tekilIletiler, yuzenBildirimVarMi,
  cubukDugmeleri, GERI_AL_TUS_MS, devirBasligi, devirNotuAnahtari, ESKI_DEVIR_NOTU, gosterilecekDevir, sunucuIsEmriId, tmiOpNo, vardiyaBasiKayittan, vardiyaHedefiSatiri, sabitDugmeler, DEVAM_ET, eksikBittiMi, geriAlmaAni, tmiIsEmriId, simdiTekrariMi, tekTusDuzeni, tonDurumu, telefonSekmeleri, gorunumSekmesi, BOS_ISTASYON,
  cagriIletisiHaliYaz, type DevirNotu, type HizliYanit,
} from './kurallar.ts';
import {
  CagriDugmesi, etiketSayisi, DurumDugmeleri, EtkinKart, GorevKarti, IsEtiketleri, Konfeti, numuneBildirimleri, PlanBandi,
  DevamTusu, GeriAlIletisi, HedefDolduTuslari, SayimTuslari, TopluGiris, type CevrimOlcer, type IsYeriBilgisi, type SayimTusu, type TerminalUyarisi,
} from './Parcalar.tsx';
import {
  IstasyonEylemi, IstasyonKarti,
} from './Cark.tsx';
import { AdimSeridi, GeriBasligi, IssizMalzeme } from './IsimDuzeni.tsx';
import { SiraOnizleme, YazilanIs } from './SiraOnizleme.tsx';
import { YanPanel } from './YanPanel.tsx';
import { durusOnerisi, durusSorulur, tezgahCagrisiAcilir, eylemGorunur, iyiDusReddi, sayimAdi, sayimArtiEtiketi, sayimArtiIletisi, sayimEksiAria, sayimEksiEtiketi, sayimEksiIletisi, type EylemKimligi } from './eylemler.ts';
import { DurumSuresi } from './DurumSuresi.tsx';
import {
  CagriPenceresi, CagriTakibi, DurusPenceresi, GecisPenceresi, HataliPenceresi, HurdaPenceresi, NumunePenceresi, SonrakiHazirlik, VardiyaPenceresi, hataliIptalYeri, hataliIstegi, hataliLotSecimi, hataliSayilmayanSorusu,
  type HataliGirdisi,
} from './Pencereler.tsx';
import { KaliteGorunumu } from './KaliteGorunumu.tsx';
import type { KaliteSayimi } from './KaliteSayimi.tsx';
import { DepoIsi, DepoSekmeleri, type DepoSekmesi } from './DepoIsleri.tsx';
import { Ozetim, ozetimGorunur } from './Ozetim.tsx';
import { TekTus } from './TekTus.tsx';
import { useIslerim } from './BenimIslerim.tsx';
import { isimDurumu, type IslerimSatiri } from '../../../../../../arkon/web/src/data/islerim.ts';
import type { MakineGorunumu } from './is-gruplari.ts';
import { IsListesi, type ListeSuzgeci } from './IsListesi.tsx';
import { IsAyrintisi, type AyrintiSekmesi } from './IsAyrintisi.tsx';
import { cihaziBagla, cihazKimligi, eskiMakineBaginiSil } from './cihaz-bagi.ts';
import { acilmamaIletisi, acilmayanIs, type ArananIs } from './acilmayan-is.ts';
import { BaslayacakMakine } from './BaslayacakMakine.tsx';
import { baslatEtiketi, bulunmaEki, planDegistiIletisi } from './baslayacak-makine.ts';
import { GUVENCE_EYLEMLERI, KartIstePenceresi, useKisiGuvencesi, type GuvenceEylemi } from './KisiGuvencesi.tsx';
import { MakineSecimi, type SecilecekMakine } from './MakineSecimi.tsx';
import { YerSecimi } from './YerSecimi.tsx';
import { kabulAdimiMi, kabulHesabi } from '../hazirlik/kabul-adimi.ts';
import { kabulNotuMetni, KabulYazma } from './KabulYazma.tsx';
import { useTerminalBildirimYeri } from './terminal-bildirimleri.tsx';
import { YuzenBildirimler } from './YuzenBildirimler.tsx';
import { BekleyenPenceresi, bekleyenBildirimi, bekleyenSayilari, kayitDurumu, kesinlesmeOzeti, kuyruktakiSayim, useBekleyenIslemler, type Bekleyen, type CozumYolu } from './BekleyenIslemler.tsx';
import { MalzemeCipi } from './MalzemeCipi.tsx';
import {
  alismaKisiKartiYaz, EKSIK_BITIRME_AYARI, HAZIRLIK_MADDE_BILGISI, HEDEF_ASIMI_AYARI, kisiKartiUyarir, MAKINE_AYRIMI_AYARI, maddeEtkisi, TALIMAT_EKSIGI_AYARI,
  EmirDersSeridi, TALIMAT_OKUNDU_MADDESI, kartsizSorarakMi, terminalKipi, useTerminalKurallari, bekletmeBaslatmayiKapatir,
} from '../../../uretim-emirleri/disari.ts';
import { GerekceliOnay } from './GerekceliOnay.tsx';
import { TalimatTamSayfa } from './TalimatTamSayfa.tsx';
import { EmrinAdimlari, adimCizgisiKimligi, useEmrinAdimlari } from './EmrinAdimlari.tsx';
import { lotEslesmesi } from './lot-eslesmesi.ts';
import { okutulanKoduCoz, useIsGirdileri, useTerminalIstasyonu, useIsim, useTerminalKartOkutmasi, type MalzemeEylemi, type TeslimSonucu } from '../../../stok/disari.ts';
import { useHataliEtiketi } from './hatali-etiketi.ts';
import { KartSecimi } from './KartSecimi.tsx';
import { baslatmaKarari, belirsizKartlar, buradakiKartlar, gorunmezBaslar, KARTSIZ_BASLATMA_ISLEMI, KartlaBaslat } from './KartlaBaslat.tsx';
import { BitenSepet, Sepetler, type MalzemeYonu } from './Sepetler.tsx';
import { MalzemeGorunumu } from './MalzemeGorunumu.tsx';
import { IsAkisi, IsAkisiYeri } from './IsAkisi.tsx';
import type { AkisAdimKimligi } from './is-akisi.ts';
import { UzakMod } from './UzakMod.tsx';
import { baytiVar, hazirPdfGoruntusu, useCozulmus, useHazirVeri } from '../veri/dosyalar.ts';
import { TezgahSeridi, ikiliOku, useTerminalStokunuYenile, type SmartesBaska, type SmartesEmirsiz, baslatmaMalzemesiMetni, useBaslatmaMalzemesi } from '../../baglanti.ts';
import { SayiPaneli } from './SayiPaneli.tsx';
import { useEkranGorunur } from '../../../../ortak/rota/kalici.tsx';
import type { Cagri, CagriIletisiHali, DurumParcasi, Gorev, GorevEylemi, Is, KontrolTakvimi, Meas, OlcuIzi, Pkg, Result, SampleRequest, Ton } from './tipler.ts';
import './operator.css';

// 4703: teslim etiketiyle açılan işin kartı bilinmiyorsa id boştur; işin kartı o zaman değişmez.
interface OkutulanKart { id: number | null; etiket: string }

// Teknik resim (A5) ve ölçü aleti seçimi (A4) ağırdır; resim sekmesi açılınca yüklenir.
const TeknikResim = lazy(async () => ({ default: (await import('../cizim/index.tsx')).TeknikResim }));
const AletSecici = lazy(async () => {
  const { AletSecimi } = await import('../kalite/index.tsx');
  return { default: function AletSecici({ aletler, tool }: { aletler: Parameters<typeof AletSecimi>[0]['aletler']; tool: string | undefined }) { return <AletSecimi aletler={aletler} tool={tool} />; } };
});
// Baytı gelmemiş dosya kaydı resimde açılamaz; görüntüleyici onu atlar.
const baytli = (l: readonly NonNullable<Is['pkg']>['files'][number][]): TeknikResimKontrolu['dosyalar'] =>
  l.filter((f): f is TeknikResimKontrolu['dosyalar'][number] => baytiVar(f.bytes));

// Üretim Terminali (operator.ts App) ve "Operatör gözüyle" önizleme. Davranış eski ekranın aynısıdır; farklar DEVIR'dedir.
// Açılışta kayıt yazılmaz: sonuç ve durum kaydı yalnız operatörün ya da makinenin değiştirdiği işte gider. Önizlemede yazma düğmesi yoktur.

type Pencereler = 'hazirlik' | 'station' | 'numune' | 'scrap' | 'reason' | 'num' | 'call' | 'calltrack' | 'prepnext' | 'shift' | 'ozetim' | 'done' | 'gecis' | 'toplu' | 'isler' | 'bitir' | 'kartsec' | 'yer' | 'yerbagla' | 'kartbaslat' | 'kartiste' | 'makinesor' | 'kabul' | 'talimattam' | 'ayrinti' | 'hedefasimi' | 'sayilmayan';
// 'bild': telefonda Bildirimler sekmesi (4294); geniş ekranda iş ayrıntısının içindedir. 'malz' ve 'gonder': çalışan işin malzemesi ve biten parçası.
type Gorunum = EkranSekmesi['id'] | 'bild' | 'malz' | 'gonder';
interface UyariGosterimi { list: Uyari[]; title?: string; then?: () => void }
interface Okutma { baslik: string; ipucu?: string; okundu: (kod: string) => void }
type Devir = NonNullable<ReturnType<typeof gosterilecekDevir>>;
// islem: iletinin sözü yeni bir işlemdir; önceki işlemin Geri al'ı bundan sonra geçmez. Tamam (run) ve Geri al'lı ileti zaten işlemdir.
interface Ek { undo?: () => void; action?: { l: string; fn: () => void }; sure?: number; islem?: true; kisa?: string; telefonda?: string }

const BOS_TAKVIM: KontrolTakvimi = { due: [], next: null, who: {}, why: {} };
const NUMUNE_SESI_MS = 60_000;
// Hedefi aşan ve gerekçe bekleyen sağlam girişi.
// `kimlik`: lot kararının adedi (4718); gerekçeden sonra yazılınca da karar kaydının kimliğiyle gider.
type TopluGirdi = { saglam: number; hurda: number; neden: string | null; kimlik?: string };
type AsimGirisi = { tur: 'arti' } | { tur: 'toplu'; g: TopluGirdi } | { tur: 'sayi'; v: number } | { tur: 'hatali'; g: HataliGirdisi };
const SAGLAM_BEKLIYOR = new Error('Sağlam gönderilmeyi bekliyor, hatalı yazılmadı · sayım gidince Hatalı ile ayırın');
interface Asim { giris: AsimGirisi; hedef: boolean; giren: GirenAsimi | null }
// Bu türlerin istasyonu insanlıdır; sunucu makine istemez.
const MAKINESIZ_TURLER: ReadonlySet<ReturnType<typeof isTuru>> = new Set(['montaj', 'kalite', 'depo'] as const);
const YAZAN: ReadonlySet<GorevEylemi> = new Set<GorevEylemi>(['start', 'resume', 'restart', 'pause', 'setup', 'stop', 'finish', 'tool', 'sample', 'next', 'call', 'yeniden-ac', 'ayir', 'madde']);

export function Operator(_o: ArkonEkranOzellikleri) { return <IstasyonluEkran onizleme={null} />; }
export function Onizleme({ kimlik }: ArkonEkranOzellikleri) { return <IstasyonluEkran onizleme={kimlik ?? ''} />; }
// 3614: önizleme penceresinde yan yana çizilen operasyon çerçevesi; istasyon cihazda hatırlanan değil çerçevenin kendisidir.
export function OnizlemeCercevesi({ kimlik, istasyon }: { kimlik: string; istasyon: string }) { return <IstasyonluEkran onizleme={kimlik} onizlemeIstasyonu={istasyon} />; }

// İstasyon değişince ekran baştan kurulur (eski ekran sayfayı yeniden yüklüyordu).
function IstasyonluEkran({ onizleme, onizlemeIstasyonu = null }: { onizleme: string | null; onizlemeIstasyonu?: string | null }) {
  const [surum, surumYaz] = useState(0);
  return <OperatorEkrani key={surum} onizleme={onizleme} onizlemeIstasyonu={onizlemeIstasyonu} yenidenKur={() => surumYaz((s) => s + 1)} />;
}

// 4485, 4696: sayfanın iletisi yüzen bildirim penceresinde; en yenisi önde, Geri al ve kapat karttadır (terminal-bildirimleri.tsx).
const ILETI_TONU: Readonly<Record<BildirimTonu, TerminalUyarisi['ton']>> = { tamam: 'calisiyor', bilgi: 'sirada', uyari: 'ayar', hata: 'durdu' };
const ILETI_SIMGESI: Readonly<Record<BildirimTonu, SimgeAdi>> = { tamam: 'check', bilgi: 'bell', uyari: 'alert', hata: 'alert' };
export const anlikIleti = ({ kayit: k, nolar }: { kayit: BildirimKaydi; nolar: readonly number[] }, kaldir: (no: number) => void): TerminalUyarisi => ({
  anahtar: `ileti:${String(k.no)}`, simge: ILETI_SIMGESI[k.ton], metin: k.mesaj, ton: ILETI_TONU[k.ton], kapat: () => { for (const no of nolar) kaldir(no); },
  ...(k.eylem ? { eylem: k.eylem } : {}),
});

function OperatorEkrani({ onizleme, onizlemeIstasyonu, yenidenKur }: { onizleme: string | null; onizlemeIstasyonu: string | null; yenidenKur: () => void }) {
  const { depo, kisi, ayarlar, yetkiVar, tmiRetiniUstlen } = useArkon();
  // 1339 a, 1354 a (kart #1358): Telefon profilinde sunucu çizim dosyası vermez; dosya indirilmez, resim yerine ölçü listesi açılır.
  const telefon = useOturum().data?.cihazProfili === 'telefon';
  const { bildir, kaldir } = useBildirim();
  const yerindeIletiler = useYerindeBildirimler();
  const [bildirimYuvasi, bildirimYuvasiYaz] = useState<HTMLElement | null>(null);
  const terminalde = useTerminalBildirimYeri();
  const dar = useDarEkran();
  const pv = onizleme !== null;
  const tesis = ayarlar.tesis;
  const POLICY = ayarlar.kurallar;
  const ME = kisi?.name ?? '';
  // 2001 b: istasyonu belli olmayan kişide boştur; üst şerit "İstasyon seçilmedi" yazar, seçici açılır. Önizleme ilk istasyonla açılır.
  const MACHINE = pv ? (onizlemeIstasyonu || yerel.oku<string>('pvStation') || tabletIstasyonu(tesis, yerel.oku<string>('station'), kisi) || (istasyonListesi(tesis)[0]?.id ?? '')) : acilanIstasyon(tesis, kisi, yetkiVar('prod.station'));
  const kayitliIstasyon = pv ? MACHINE : cihazinIstasyonu(tesis, kisi, yetkiVar('prod.station'));
  const geciciMi = MACHINE !== kayitliIstasyon;
  const ist = istasyonBul(tesis, MACHINE);
  useEffect(eskiMakineBaginiSil, []);
  const uretir = !pv && yetkiVar('prod.run');
  const istasyonTableti = () => !!yerel.oku<string>('station') && yetkiVar('prod.run');
  const oturum = useOturum().data;
  // Kart girişi yalnız ortak (istasyon profilli) cihazda açıktır; kişisel cihazda kart istenmez, oturum zaten kişinindir.
  const guvence = useKisiGuvencesi(!pv && istasyonTableti() && depo.status().kip === 'ortak');
  const [kartIste, kartIsteYaz] = useState<{ eylem: GuvenceEylemi; devam: () => void } | null>(null);
  const makineBekleyen = useRef<{ is: string; t?: Gorev | undefined; warned?: boolean | undefined; hazir?: boolean | undefined; ekUyari?: string | null | undefined; kilitli?: string | undefined } | null>(null);
  const ozetVar = !pv && ozetimGorunur(kisi);
  const nedenAdiOku = useCallback((k: string) => durusNedeni(ayarlar, k)?.l ?? null, [ayarlar]);
  const planliMi = useCallback((k: string | null | undefined) => planliNedenMi(ayarlar, k), [ayarlar]);

  // Dar düzenin görünümü: dört sekme ya da İşim'in içinden açılan görünüm (gorunumSekmesi). Terminal işle açılır (618).
  const [mv, mvYaz] = useState<Gorunum>('prod');
  const gorunumRef = useRef<HTMLDivElement>(null);
  // Her görünüm başından açılır; önceki görünümün kaydırması taşınmaz. Yazılacak kutu görünür kalır.
  useLayoutEffect(() => {
    const kok = gorunumRef.current;
    for (let e: HTMLElement | null = kok; e !== null; e = e.parentElement) if (e.scrollTop > 0) e.scrollTop = 0;
    if (kok?.contains(document.activeElement)) document.activeElement?.scrollIntoView?.({ block: 'nearest' });
  }, [mv]);
  // Liste ile ekrandaki işin sırası tek durumdadır: ayrı yazılsalar yeni sırayla çizilen ekran bir an başka işi gösterir, o anki basış ona yazılır.
  const [siraHali, siraHaliYaz] = useState<{ isler: Is[]; ai: number }>({ isler: [], ai: 0 });
  const { isler: islerHam, ai } = siraHali;
  const islerYaz = useCallback((f: (l: Is[]) => Is[]) => siraHaliYaz((k) => { const l = f(k.isler); return l === k.isler ? k : { ...k, isler: l }; }), []);
  // Sıra basıştan sonra değişmiş olabilir; işe her zaman anahtarıyla yazılır ve geçilir.
  const iseYaz = (is: Is, f: (x: Is) => Partial<Is>) => { const a = siraAnahtari(is); islerYaz((l) => l.map((x) => (siraAnahtari(x) === a ? { ...x, ...f(x) } : x))); };
  const [dahaAcik, dahaAcikYaz] = useState(false);
  // Telefon alt bölgesi (eylem çubuğu, şimdiki iş çubuğu, sekmeler) yazı boyu ve satır sayısıyla değişir; içerik onun üstünde bitsin diye payı ölçülür.
  const altGozcu = useRef<ResizeObserver | null>(null);
  const altOlc = useCallback((alt: HTMLDivElement | null) => {
    altGozcu.current?.disconnect();
    altGozcu.current = null;
    const kok = alt?.closest<HTMLElement>('.tc-ay1-dar');
    if (!alt || !kok || typeof ResizeObserver === 'undefined') return;
    const uygula = () => {
      const pay = Math.max(0, kok.getBoundingClientRect().bottom - alt.getBoundingClientRect().top);
      kok.style.setProperty('--tc-ay1-alt-pay', `${String(Math.round(pay))}px`);
    };
    uygula();
    altGozcu.current = new ResizeObserver(uygula);
    altGozcu.current.observe(alt);
    altGozcu.current.observe(kok);
  }, []);
  // 4272: operatör hazırlığı sunucudadır; işler x/y'siyle okunur (yazma yine islerYaz ile ham listeye gider).
  const [hzIleti, hzIletiYaz] = useState<string | null>(null);
  const ohz = useOperatorHazirligi(islerHam, useCallback((m: string) => { hzIletiYaz(m); sayRef.current(m, 'alert', 'hold'); }, []));
  const isler = useMemo(() => islerHam.map((x) => {
    const h = ohz.hali(x);
    return { ...x, hazirlik: h === null ? undefined : { x: h.x, y: h.y } };
  }), [islerHam, ohz.hali]);
  // Liste ilk dolduğunda ekrandaki iş çizimden önce seçilir: kuyruğun ilk işi bir an bile etkin iş olmaz, onun adına kayıt yazılmaz.
  const [ilkIsSecildi, ilkIsSecildiYaz] = useState(pv);
  // Çok makineli istasyonda cihazın kendi işi yoksa kişinin işi sunucudan sorulur (acilistaKisininIsi).
  const [acilisSorulur, acilisSorulurYaz] = useState(false);
  if (!ilkIsSecildi && islerHam.length > 0) {
    ilkIsSecildiYaz(true);
    const son = yerel.oku<{ no?: string; anahtar?: string }>(`lastState:${MACHINE}`);
    const sonIs = son?.anahtar ?? son?.no ?? null;
    const sira = acilisIsSirasi(islerHam, siraAnahtari, sonIs, ist.mcs.length > 1);
    siraHaliYaz((k) => ({ ...k, ai: sira }));
    acilisSorulurYaz(yetkiVar('prod.run') && ist.mcs.length > 1 && siraAnahtari(islerHam[sira]!) !== sonIs);
  }
  // Operatör ekrana dokunduysa ya da iş başladıysa geç gelen cevap ekrandaki işi değiştirmez: sonraki adet başka işe yazılırdı.
  useEffect(() => {
    if (!acilisSorulur) return undefined;
    const birak = () => acilisSorulurYaz(false);
    window.addEventListener('pointerdown', birak, true);
    window.addEventListener('keydown', birak, true);
    return () => { window.removeEventListener('pointerdown', birak, true); window.removeEventListener('keydown', birak, true); };
  }, [acilisSorulur]);
  // Ekrandaki işi operatör mü seçti, açılışta ya da iş listeden düşünce kuyruğun başı mı geldi.
  const kendiligindenAcildi = useRef(true);
  const islerRef = useRef(isler);
  islerRef.current = isler;
  // İşin son bildirilen durum değişikliğinden önceki hâli: CORE değişikliği reddederse iş buna döner.
  const halOncesi = useRef(new Map<string, string>());
  const o: Is = isler[ai] || isler[0] || bosIs(ist);
  // 790: çarkta bakılan iş (önizleme). Yalnız ekranı gösterir; sayaç, eylem ve kayıt ekrandaki işe (o) yazılır.
  const [bakilan, bakilanYaz] = useState<string | null>(null);
  // Liste yenilenince sıra ya da ekrandaki iş kendiliğinden değişebilir; operatörün açtığı önizleme yalnız iş ekrana gelince, operatör işe geçince (isGec) ya da istasyon değişince kapanır.
  useEffect(() => { bakilanYaz(null); }, [MACHINE]);
  const bi = bakilan === null ? -1 : isler.findIndex((x) => siraAnahtari(x) === bakilan);
  const b: Is | null = bi >= 0 && bi !== ai ? isler[bi]! : null;
  const bakYaz = (i: number) => { const x = isler[i]; bakilanYaz(!x || i === ai ? null : siraAnahtari(x)); };
  // 4693: seçim iş başınadır ve tektir; öteki işin makinesi bu işin başlatmasına gitmez, işe dönünce seçimi durur.
  const ekrandakiAnahtar = siraAnahtari(o);
  useEffect(() => { bakilanYaz((v) => (v === ekrandakiAnahtar ? null : v)); }, [ekrandakiAnahtar]);
  const [secimler, secimlerYaz] = useState<Readonly<Record<string, readonly string[]>>>({});
  const acikSecim = secimler[ekrandakiAnahtar];
  const mcSel: readonly string[] = acikSecim ?? [];
  // Seçim bırakılınca iş planın makinesine döner.
  const mcSelYaz = (secim: readonly string[]) => secimlerYaz(({ [ekrandakiAnahtar]: _, ...h }) => (secim.length ? { ...h, [ekrandakiAnahtar]: secim } : h));
  // İşin makinesi: bu cihazda seçilen, yoksa sunucunun bildirdiği çalışılan, yoksa planınki. Plan makinesi en sondadır: iş başka
  // makinede sürerken ekran ve çağrı planın makinesini söylemesin.
  const isMakinesi = (x: Is): string | null => seciliMakineler(secimler[siraAnahtari(x)] ?? [], ist.mcs)[0]
    ?? calisilanMakineler(x.pkg)[0] ?? ((x.pkg && x.pkg.mc) || (ist.mcs.length === 1 ? ist.mcs[0]!.id : null));
  const curMc = () => isMakinesi(o);
  // Bu durumda geçen sürenin başlangıcı; null: bilinmiyor ("—"). Başlangıç hangi işin hangi durumu için okunduysa onunla saklanır:
  // etkin iş ya da durumu başka yoldan (liste yenilenmesi, başka cihaz) değişince eski işin süresi yeni işte görünmez.
  // yerel: başlangıç bu cihazdaki durum değişikliğidir; sunucudan gelen daha eski saat onu ezmez (4479 D1).
  const [sinceKaydi, sinceKaydiYaz] = useState<SureBaslangici>(() => {
    const l = yerel.oku<{ no?: string; anahtar?: string; state?: string; at?: number | null }>(`lastState:${MACHINE}`);
    return l && typeof l.at === 'number' && typeof l.state === 'string' ? { anahtar: l.anahtar ?? l.no ?? '', durum: l.state, at: l.at, yerel: true } : BOS_SURE;
  });
  const since = sureBaslangiciOku(sinceKaydi, siraAnahtari(o), o.state);
  const [tab, tabYaz] = useState<Gorunum>('draw');
  useEffect(() => {
    if (!pv) return undefined;
    const f = (e: Event) => {
      const id = (e as CustomEvent<string>).detail as Gorunum;
      if (dar) mvYaz(id); else tabYaz(id);
    };
    window.addEventListener(ONIZLEME_SEKME_OLAYI, f);
    return () => window.removeEventListener(ONIZLEME_SEKME_OLAYI, f);
  }, [pv, dar]);
  const [depoSekme, depoSekmeYaz] = useState<DepoSekmesi>('toplama');
  // İstenen ölçü işinindir: başka işin aynı numaralı ölçüsünü açmaz.
  const [odakIstegi, odakIstegiYaz] = useState<{ id: number; n: number; is: string } | null>(null);
  const odak = odakIstegi?.is === ekrandakiAnahtar ? odakIstegi : null;
  const odakYaz = (i: { id: number; n: number }) => odakIstegiYaz({ ...i, is: ekrandakiAnahtar });
  const [odakKipi, odakKipiYaz] = useState(false);
  const [ov, ovYaz] = useState<Pencereler | null>(null);
  const [segs, segsYaz] = useState<DurumParcasi[]>([]);
  const [away, awayYaz] = useState(false);
  // Birim başına en çok bir açık çağrı; en yenisi önde. Takip penceresi seçilen çağrınındır.
  const [cagrilar, cagrilarYaz] = useState<readonly Cagri[]>([]);
  const [takip, takipYaz] = useState<number | null>(null);
  const call = cagrilar.find((c) => c.t0 === takip) ?? null;
  const cagriYaz = useCallback((t0: unknown, f: (c: Cagri) => Cagri) => cagrilarYaz((l) => l.map((c) => (c.t0 === t0 ? f(c) : c))), []);
  const [callLog, callLogYaz] = useState<{ k: string; ms: number }[]>([]);
  const [handover, handoverYaz] = useState<Devir | null>(null);
  const [snooze, snoozeYaz] = useState<Record<string, number>>({});
  const [warnShow, warnShowYaz] = useState<UyariGosterimi | null>(null);
  const [scan, scanYaz] = useState<Okutma | null>(null);
  // 1337 a: özetin çıkan sepeti biten emrindir; terminal sıradaki işe geçse de değişmez.
  const [bitenEmir, bitenEmirYaz] = useState<number | null>(null);
  const shiftRef = useRef({ good: 0, scrap: 0, mOk: 0, mNok: 0 });
  // 4637: genişte teknik resim, 3B ve talimatlar sağ kenardaki sekmeden büyük pencerede açılır; null kapalı.
  const [gorevlerAcik, gorevlerAcikYaz] = useState(false);
  const [acilirSekme, acilirSekmeYaz] = useState<string | null>(null);
  // Şeritten başlamamış işe dönülünce İşi Başlat kısa süre çerçevelenir: başlatan yalnız o düğmedir.
  const [baslaIsigi, baslaIsigiYaz] = useState(0);
  useEffect(() => {
    if (baslaIsigi === 0) return undefined;
    const t = setTimeout(() => { baslaIsigiYaz(0); }, BASLA_ISIGI_MS);
    return () => { clearTimeout(t); };
  }, [baslaIsigi]);
  // Genişte iş ayrıntısı kapalı bir yan penceredir: yalnız sekmeyi seçmek ekranda bir şey değiştirmez, pencere de açılır.
  // Genişte sağda açık duran panel. Açık mı kapalı mı olduğu cihazda saklanır; seçilen görünüm işinindir, başka işe geçince işin ilk görünümü gelir.
  const yanSigar = useYanPanelSigar() && !pv && ist.t !== 'kalite' && !(ist.t === 'depo' && depoSekme !== 'toplama');
  const [yanAcik, yanAcikDurumu] = useState(() => yerel.oku<boolean>('yanPanel') !== false);
  const yanAcikYaz = (v: boolean) => { yanAcikDurumu(v); yerel.yaz('yanPanel', v); };
  const yanda = !dar && yanSigar && yanAcik;
  const [yanSecim, yanSecimYaz] = useState<{ is: string | null; id: Gorunum } | null>(null);
  // İş listesi gelmeden basılan görünüm (is: null) gelen ilk işe bağlanır; yavaş ağda operatörün basışı düşmez.
  if (ilkIsSecildi && yanSecim?.is === null) yanSecimYaz({ ...yanSecim, is: ekrandakiAnahtar });
  const yanSecilen = yanSecim && (yanSecim.is ?? ekrandakiAnahtar) === ekrandakiAnahtar ? yanSecim.id : null;
  const yanSec = (id: Gorunum) => { acilirSekmeYaz(null); yanSecimYaz({ is: ilkIsSecildi ? ekrandakiAnahtar : null, id }); };
  const yanIlk: Gorunum = istasyonPaneli(isTuru(o.pkg), o.pkg) ? 'st' : o.pkg?.files?.length || o.pkg?.plan.length ? 'draw' : 'queue';
  const yanGorunum = yanSecilen ?? yanIlk;
  // Resim ve ölçü girişi tek yerdedir: panel açıkken yalnız panelde, pencere açıkken yalnız pencerede.
  const ayrintiyiAc = (id: Gorunum) => { if (malzemeGorunumuMu(id)) isim.tazele(); if (dar) { mvYaz(id); return; } if (yanda) { yanSec(id); return; } if (!malzemeGorunumuMu(id)) tabYaz(id); acilirSekmeYaz(id); };
  const malzemeAc = (yon: MalzemeYonu) => { if (ov === 'ayrinti') ovYaz(null); ayrintiyiAc(yon === 'gelen' ? 'malz' : 'gonder'); };
  // Ekran dönünce bakılan görünüm öteki düzende de açık kalır.
  const oncekiDar = useRef(dar);
  useEffect(() => {
    if (oncekiDar.current === dar) return;
    oncekiDar.current = dar;
    if (dar) { if (acilirSekme !== null || yanSecilen !== null) mvYaz((acilirSekme as Gorunum | null) ?? yanSecilen!); acilirSekmeYaz(null); }
    else if (yanda) { if (mv !== 'prod' && YAN_GORUNUMLER.has(mv)) yanSec(mv); }
    else if (malzemeGorunumuMu(mv)) acilirSekmeYaz(mv);
    else if (mv === 'draw' || mv === 'tl' || mv === 'st') { tabYaz(mv); acilirSekmeYaz(mv); }
  }, [dar]);
  // Yarım ölçü, not ve toplu giriş: işe, ölçüye ve kişiye bağlıdır. Sekme, ekran yönü ve bakılan iş değişince durur; başka işe ya da başka
  // kişinin adına yazılmaz.
  const taslaklar = useRef(new Map<string, unknown>());
  const taslakAnahtari = `${kisi?.id ?? ''}|${ekrandakiAnahtar}`;
  useEffect(() => { taslaklar.current.clear(); }, [kisi?.id]);
  const taslakOku = <T,>(alan: string): T | null => (taslaklar.current.get(`${taslakAnahtari}|${alan}`) as T | undefined) ?? null;
  const taslakYaz = (alan: string, v: unknown) => { const k = `${taslakAnahtari}|${alan}`; if (v === null || v === '') taslaklar.current.delete(k); else taslaklar.current.set(k, v); };
  const cizimTaslagi: CizimTaslagi | undefined = pv ? undefined : {
    anahtar: taslakAnahtari,
    olcu: (id) => ({ oku: () => taslakOku<string>(`olcu:${String(id)}`) ?? '', yaz: (v) => { if (v !== '' && odak?.id !== id) odakYaz({ id, n: Date.now() }); taslakYaz(`olcu:${String(id)}`, v); } }),
    notOku: () => taslakOku<NotTaslagi>('not'), notYaz: (n) => taslakYaz('not', n),
  };
  const scrapLog = useRef<number[]>([]);
  const lastAct = useRef(Date.now());
  // Kalıcı ekran gizliyken (başka sayfaya geçildi) saat seyrek işler ve yoklamalar durur; görününce hemen tazelenir.
  const gorunur = useEkranGorunur();
  const simdi = useSimdi(gorunur ? 1000 : GIZLI_SAAT_MS);
  const SL = useVardiyaKaydi(MACHINE, pv);
  const ortam = useMemo(() => ({ planliMi, durusPencereleri: (f: number, t: number) => durusPencereleri(MACHINE, f, t, ayarlar.planliDuruslar, tesis) }), [planliMi, MACHINE, ayarlar.planliDuruslar, tesis]);
  const ceyrek = Math.floor(simdi / 15000);
  // eslint olmayan bağımlılık: hesap 15 saniyede bir tazelenir (eski ekran gibi).
  const SC = useMemo(() => vardiyaHesabi(SL, Date.now(), ortam), [SL, ortam, ceyrek]);
  const shiftNow = Math.min(480, 312 + (simdi - (since ?? simdi)) / 60000);
  const vardiya = anlikVardiya(simdi, ayarlar.vardiyalar, ayarlar.tatiller);
  const tmiAdimi = sunucuIsEmriId(o.pkg);
  const sikNedenler = useSikNedenler(MACHINE, !pv && depo.status().mode === 'server');
  const vardiyaSayilari = useTerminalVardiyasi(MACHINE, pv || vardiya.tanimsiz || depo.status().mode !== 'server' ? null : vardiya.s, tmiAdimi, SL);
  const vardiyaBasiRef = useRef(vardiya.s);
  vardiyaBasiRef.current = vardiya.s;

  /* bildirimler: tek bildirim düzeninde en son bildirimin "Geri al"ı geçerlidir (eskisi gibi yeni ileti eskisinin yerini alır) */
  const sonBildirim = useRef(0);
  // Geri alınabilir son işlemin bildirimi iyimserdir (TMI cevabından önce verilir): TMI işlemi reddederse kaldırılır.
  const sonIyimser = useRef<number | null>(null);
  // sonIyimser'in bildirim sırası: arkasından başka bildirim gelmediyse reddedilen son işlemin bildirimidir.
  const sonIyimserSirasi = useRef(0);
  // 4637 F2 a: geri alınabilir son işlemin iletisi genişte tuş sütununda da 5 sn durur (parmak tuştan ayrılmadan Geri al); sonraki ileti
  // ya da süre kaldırır. Geri al'ın kuralı bildirimdekiyle aynıdır (yalnız son işlem).
  const [tusGeriAl, tusGeriAlYaz] = useState<{ no: number; metin: string; yap: () => void } | null>(null);
  useEffect(() => {
    if (!tusGeriAl) return undefined;
    const t = window.setTimeout(() => tusGeriAlYaz((g) => (g?.no === tusGeriAl.no ? null : g)), GERI_AL_TUS_MS);
    return () => window.clearTimeout(t);
  }, [tusGeriAl]);
  // Geri al yapıldığı işe ve istasyona bağlıdır: ekrandaki iş değişince iletisi de kalkar, başka işin sayısı geri alınmaz. İşi değiştiren
  // işlemin kendi iletisi aynı çizimde gelir ve yeni işe bağlanır.
  const sonGeriAl = useRef<{ ileti: number; yeni: boolean } | null>(null);
  const geriAlYeri = `${ekrandakiAnahtar}|${MACHINE}`;
  const oncekiGeriAlYeri = useRef(geriAlYeri);
  useEffect(() => {
    const g = sonGeriAl.current;
    if (oncekiGeriAlYeri.current !== geriAlYeri && g !== null && !g.yeni) { kaldir(g.ileti); tusGeriAlYaz(null); sonGeriAl.current = null; }
    else if (g !== null) g.yeni = false;
    oncekiGeriAlYeri.current = geriAlYeri;
  });
  // Telefonda kartta kısası yazar; tamamı Bildirim görünümündedir.
  const kisaIletiler = useRef(new Map<string, string>());
  // Yalnız telefon genişliğinde kısalan ileti; dik tablette tamamı sığar.
  const telefonIletileri = useRef(new Map<string, string>());
  // Sonuç iletisi yalnız yüzer: aynı karar Bildirdiklerim'de yazar ve rozette orada sayılır, tabloda ikinci kez sayılmaz.
  const sonucIletileri = useRef(new Set<string>());
  const say = useCallback((m: string, _simge: SimgeAdi = 'check', ton: Ton = 'run', ek?: Ek): number => {
    if (ek?.kisa !== undefined) kisaIletiler.current.set(m, ek.kisa);
    if (ek?.telefonda !== undefined) telefonIletileri.current.set(m, ek.telefonda);
    // Uyarı ve bilgi işlem değildir: arkasından gelince Geri al yerinde kalır.
    if (ek?.undo || ek?.islem || ton === 'run') { sonBildirim.current++; tusGeriAlYaz(null); }
    const no = sonBildirim.current;
    const tur: BildirimTonu = ek?.undo ? (ton === 'run' ? 'tamam' : 'bilgi') : ton === 'stop' ? 'hata' : ton === 'run' ? 'tamam' : 'bilgi';
    if (ek?.undo) {
      const geri = ek.undo;
      sonIyimserSirasi.current = no;
      const yap = () => { tusGeriAlYaz(null); if (no === sonBildirim.current) geri(); else bildir('bilgi', 'Bu işlem artık geri alınamaz; sonraki işlem kaydedildi.'); };
      tusGeriAlYaz({ no, metin: m, yap });
      sonIyimser.current = bildir(tur, m, { eylem: { etiket: 'Geri al', yap } });
      sonGeriAl.current = { ileti: sonIyimser.current, yeni: true };
      return sonIyimser.current;
    }
    if (ek?.action) {
      const a = ek.action;
      return bildir(tur, m, { eylem: { etiket: a.l, yap: a.fn } });
    }
    return ek?.sure !== undefined ? bildir(tur, m, { sure: ek.sure }) : bildir(tur, m);
  }, [bildir]);
  const sayRef = useRef(say);
  sayRef.current = say;
  // TMI reddi ekranın kendi iletisiyle söylenir, köprünün aynı ret için verdiği genel bildirim kalkar. Reddedilen durum değişikliğinde
  // iyimser "kaydedildi" bildirimi de kalkar (sayımda kalkmaz: art arda sayımlarda son bildirim reddedilen sayımın olmayabilir).
  // Bağlantı yokken bekleyen işlemin reddi ayrı bildirim olmaz: "Karar bekliyor" olarak listede ve kesinleşme özetinde söylenir.
  // 3764: art arda reddedilen sayımlar (ör. istasyonda hammadde yok) her basışta "+1" ve hata bildirimi üst üste yığıyordu; hata kendiliğinden
  // kapanmadığı için ekranı örtüyordu. Reddedilen sayımın "+1" bildirimi, arkasından başka bildirim gelmediyse kalkar; aynı ret metni
  // ekranda tek bildirim olarak kalır (yenisi eskisinin yerine geçer).
  const sonRet = useRef<{ ileti: string; no: number } | null>(null);
  const retSoyleRef = useRef<(ileti: string, msg: string | undefined, iyimserKalksin: boolean, bekledi: boolean) => void>(() => undefined);
  retSoyleRef.current = (ileti, msg, iyimserKalksin, bekledi) => {
    const sonIyimserinRetti = sonIyimser.current !== null && sonIyimserSirasi.current === sonBildirim.current;
    if ((iyimserKalksin || sonIyimserinRetti) && sonIyimser.current !== null) { kaldir(sonIyimser.current); sonIyimser.current = null; tusGeriAlYaz(null); }
    if (msg) tmiRetiniUstlen(msg);
    if (bekledi) return;
    if (sonRet.current?.ileti === ileti) kaldir(sonRet.current.no);
    sonRet.current = { ileti, no: say(ileti, 'alert', 'stop') };
  };
  useEffect(() => {
    const f = (e: Event) => sayRef.current((e as CustomEvent<{ msg?: string }>).detail?.msg || CAKISMA_ILETISI, 'alert', 'hold');
    window.addEventListener(CAKISMA_OLAYI, f);
    return () => window.removeEventListener(CAKISMA_OLAYI, f);
  }, []);

  // İlk açılış: bu tablet hangi istasyonda? Kayıtlı değilse ve kişinin istasyonu yoksa sorulur.
  useEffect(() => {
    if (pv || geciciMi || !istasyonListesi(tesis).length) return;
    const k = MACHINE === '' && yetkiVar('prod.run') ? 'sor' : ilkAcilis(yerel.oku<string>('station'), kisi?.st, MACHINE, yetkiVar('prod.run'));
    if (k === 'kaydet') yerel.yaz('station', MACHINE);
    // 4807: bağlı istasyonda yetkisi olmayan kişi kendi istasyonunda açılır ama cihazın bağını değiştirmez; bağ sonraki kişi içindir.
    // Bağlama yetkisi olan kişi ilk açılışta cihazın istasyonunu kaydeder.
    else if (k === 'sor') ovYaz(yetkiVar('prod.station') ? 'yerbagla' : 'station');
  }, []); // eslint olmayan bağımlılık: yalnız ilk açılışta

  /* 393 d: seçici açıkken emrin makine ayrımları sunucudan okunur; okunamazsa null ve seçici bugünkü gibidir (son söz başlatmada) */
  const [ayrim, ayrimYaz] = useState<MakineAyrimlari | null>(null);
  // 4213-2: makine ayrımı kipi Durdur değilse ayrılmış makine kilitlenmez ve seçimden düşmez; sunucu kipe göre gerekçe sorar ya da geçer.
  const { data: terminalKurallari, refetch: kurallariYenile } = useTerminalKurallari();
  const ayrimKilidi = terminalKipi(terminalKurallari, MAKINE_AYRIMI_AYARI) === 'durdur' ? ayrim : null;
  // 4213-3: terminalin kendi sorduğu engeller (B2 hedef aşımı, B7 eksik bitirme, B8 talimat). Okunamazsa 4213 öncesi davranış.
  const hedefKipi = terminalKipi(terminalKurallari, HEDEF_ASIMI_AYARI, 'durdur');
  const eksikBitirmeKipi = terminalKipi(terminalKurallari, EKSIK_BITIRME_AYARI, 'sor');
  const talimatKipi = terminalKipi(terminalKurallari, TALIMAT_EKSIGI_AYARI, 'sor');
  // 4273 madde 6: gerekçe yalnız ayar okunup Gerekçeyle geç ise istenir; okunamayan ayarda bugünkü onay düğmesi kalır (sunucu Gerekçeyle geç
  // olmayan satıra gerekçe yazmaz, yazılamayan gerekçe işi durdururdu).
  const gerekceIster = (a: TerminalKuraliAyari) => terminalKurallari?.ayarlar.some((x) => x.ayar.anahtar === a && x.ayar.deger === 'sor') === true;
  // 4271, 4273: kişi kartı satırı Uyarır iken ortak cihazda kart istenmez; iz CORE'a yazılınca işlem sürer (kural 'kisi-karti'). İz
  // yazılamazsa ya da işin CORE emri yoksa kart bugünkü gibi istenir: kayıt izsiz olarak oturumdaki kişiye yazılmasın.
  const alismaAcik = !pv && kisiKartiUyarir(terminalKurallari);
  const alismaGecisi = useRef<GuvenceEylemi | null>(null);
  const alismaYaziliyor = useRef(false);
  const kisiKartiGerekir = (e: GuvenceEylemi): boolean => {
    if (alismaGecisi.current === e) return false;
    return guvence.gerekir(e);
  };
  const kisiKartiIste = (e: GuvenceEylemi, devam: () => void): void => {
    const kartla = () => { kartIsteYaz({ eylem: e, devam }); ovYaz('kartiste'); };
    const emir = tmiEmirId(o.pkg);
    if (!alismaAcik || emir === null) { kartla(); return; }
    // Basılı tutulan Bitir iki kez tetikleyebilir: iz yazılırken gelen ikinci dokunuş yok sayılır.
    if (alismaYaziliyor.current) return;
    alismaYaziliyor.current = true;
    alismaKisiKartiYaz(emir, tmiIsEmriId(o.pkg), ALISMA_GUVENCE_EYLEMI[e]).then(() => {
      alismaYaziliyor.current = false;
      alismaGecisi.current = e;
      try { devam(); } finally { alismaGecisi.current = null; }
    }, () => { alismaYaziliyor.current = false; say('Geçiş izi CORE\'a yazılamadı · kişi kartını okutun', 'alert', 'hold'); kartla(); });
  };
  // "Sorarak geç"te hedef aşımı iş başına bir kez sorulur.
  const hedefAsimiOnayi = useRef<string | null>(null);
  const [asim, asimYaz] = useState<Asim>({ giris: { tur: 'arti' }, hedef: true, giren: null });
  const girenAsimiOnayi = useRef<string | null>(null);
  const asimGerekcesi = useRef<{ anahtar: string; metin: string } | null>(null);
  const ayrimEmri = tmiEmirId(o.pkg);
  const seciciAcik = !pv && !o.empty && yetkiVar('prod.run') && ist.mcs.length >= 2 && o.state !== 'running';
  useEffect(() => {
    ayrimYaz(null);
    if (!seciciAcik || ayrimEmri === null || !gorunur) return;
    let bitti = false;
    const oku = () => depo.Server.makineAyrimlari(ayrimEmri).then((c) => { if (!bitti) ayrimYaz(c || null); }, () => { if (!bitti) ayrimYaz(null); });
    void oku();
    const t = setInterval(() => { void oku(); }, AYRIM_YENILEME_MS);
    return () => { bitti = true; clearInterval(t); };
  }, [ayrimEmri, seciciAcik, MACHINE, depo, gorunur]);

  /* paketler */
  const pkgsRef = useRef<Record<string, Pkg>>({});
  const sonuclarRef = useRef<Record<string, Result>>({});
  const live = useRef<{ o?: Is; isler?: readonly Is[]; cagrilar?: readonly Cagri[]; sendSample?: (g: NumuneGonderimi) => Promise<void>; startCall?: (c: (typeof CAGRI_EKIPLERI)[number], note?: string) => void; mcData?: (m: Ileti) => void }>({});
  const kuyruktanAcilan = useRef(new Set<string>());
  const [listeOkundu, listeOkunduYaz] = useState(false);
  const paketIletisiniSoyle = (msg: Ileti) => {
    if (msg.type === 'pkg' && msg['machine'] === MACHINE && !operatoreAcik(pkgsRef.current[String(msg['id'])] as Parameters<typeof operatoreAcik>[0])) return;
    if (msg.type === 'pkg') {
      bip('call');
      if (msg['machine'] === MACHINE) say(`${Number(msg['version']) > 1 ? 'Paket güncellendi: ' : 'Yeni iş paketi: '}${String(msg['no'])} · Rev ${String(msg['rev'])}`, 'layers', 'hazard');
      else say(`${String(msg['machine'])} için iş terminale gönderildi · bu makine değil`, 'layers', 'idle');
    }
    if (msg.type === 'pin-resolved') say(`Hazırlık notunu yanıtladı: ${String(msg['reply'] || 'çözüldü')}`, 'check', 'run');
  };
  // Art arda okumaların cevabı ters sırada gelebilir: sonra başlamış okuma ekrana yazıldıysa öncekinin eski listesi yazılmaz. Ağ kesilince
  // okunan cihaz kopyası yeni sayılmaz: sunucunun geç gelen cevabını düşürmez, okuması sürerken yazılan sunucu listesinin de üstüne yazılmaz.
  const okumaNo = useRef({ baslayan: 0, yazilan: 0 });
  const loadPkgs = async (msg?: Ileti) => {
    const no = ++okumaNo.current.baslayan, baslarkenYazilan = okumaNo.current.yazilan;
    // Kuyruk paketlerden önce okunur: kayıt iki okuma arasında giderse CORE'un sayısında ya da burada görünür, ikisinden de düşmez.
    const once = pv ? [] : await depo.Log.bekleyenler();
    const bekleyen = bekleyenSayimlar(once);
    const haller = bekleyenHaller(once);
    const pk = (await depo.DB.all('pkgs')) as Pkg[];
    const rs = Object.fromEntries(((await depo.DB.all('results')) as Result[]).map((r) => [r.id, r]));
    const kuyruk = pv ? [] : await depo.Log.bekleyenler();
    const gitmemis = new Set(pk.flatMap((p) => (gitmemisKayitVar(kuyruk, p.id) ? [p.id] : [])));
    const rq = pv ? [] : ((await depo.DB.all('requests').catch(() => [])) as SampleRequest[]);
    const kopya = depo.DB.aynadanMi(pk);
    if (kopya ? okumaNo.current.yazilan !== baslarkenYazilan : no < okumaNo.current.yazilan) { if (msg) paketIletisiniSoyle(msg); return; }
    if (!kopya) okumaNo.current.yazilan = no;
    pkgsRef.current = Object.fromEntries(pk.map((p) => [p.id, p]));
    for (const p of pk) if (kuyrukSonrasiOkunur(p, bekleyen)) kuyruktanAcilan.current.add(p.id);
    sonuclarRef.current = rs;
    // Kalitede bekleyen numune ve son ret yenilemede de görünür; ekranda canlı numune durumu varsa ona dokunulmaz.
    const numuneli = (l: Is[]) => l.map((x) => {
      if (!x.pkg || x.pendingReq || x.lastDecision) return x;
      const d = sonNumuneDurumu(rq, x.pkg.id, x.pkg.plan);
      return d ? ({ ...x, ...d } as Is) : x;
    });
    // Kalite Merkezi'nin ilk parça kararı kalitede bekleyen ilk parça numunesini terminalde kapatır (Arkon numune kaydı açık kalsa da).
    const kmKararli = (l: Is[]) => l.map((x) => {
      const y = x.pkg ? kaliteMerkeziNumuneYamasi(x, x.pkg, ilkParcaKalemleri(x).map((b) => b.id)) : null;
      return y ? ({ ...x, ...y } as Is) : x;
    });
    // Sayacı olmayan takımlar işin şimdiki sayısının ömre göre tabanıyla başlar (kayda değişiklik olarak yazılmaz).
    const takimli = (l: Is[]) => l.map((x) => { if (!x.pkg || pv) return x; const t = eksikTakimTabanlari(x, isKurallari(x.pkg).prod.tools); return t ? { ...x, toolsAt: t } : x; });
    siraHaliYaz(({ isler: prev, ai: onceki }) => {
      const etkin = prev[onceki];
      const etkinAnahtar = etkin ? siraAnahtari(etkin) : null;
      const okunan = takimli(kmKararli(numuneli(paketleriBirlestir(prev, pk, rs, MACHINE, onizleme, vardiyaBasiRef.current, gitmemis, bekleyen, haller))));
      const nx = pv ? okunan : ekrandakiBiteniTut(okunan, etkin, rs, vardiyaBasiRef.current);
      const idx = pv ? 0 : etkinIsSirasi(nx, siraAnahtari, etkinAnahtar, onceki);
      if (etkinAnahtar !== null && !nx.some((x) => siraAnahtari(x) === etkinAnahtar)) kendiligindenAcildi.current = true;
      // 4695: bitişi CORE'da geri alınan ekrandaki iş açılır; duraklama kaydını sunucu yazdı, buradan ikincisi gitmez.
      if (etkin && etkin.state === 'done' && nx[idx]?.state === 'paused' && siraAnahtari(nx[idx]) === etkinAnahtar) autoRef.current.state = true;
      return { isler: nx, ai: idx };
    });
    listeOkunduYaz(true);
    if (msg) paketIletisiniSoyle(msg);
  };
  const loadRef = useRef(loadPkgs);
  loadRef.current = loadPkgs;
  // 4059 a: vardiya değişince önceki vardiyada biten işler listeden kalkar; liste yeni vardiya başıyla yeniden kurulur.
  const yuklenenVardiya = useRef(vardiya.s);
  useEffect(() => {
    if (yuklenenVardiya.current === vardiya.s) return;
    yuklenenVardiya.current = vardiya.s;
    void loadRef.current().catch(() => undefined);
  }, [vardiya.s]);
  // Bu istasyonun işlerinin dosyaları arka planda cihaza iner (karar 726 a): açık iş önce, sonra kuyruk. Öteki istasyonların paketi
  // indirilmez: cihaz sınırı aşılınca silinip yeniden inmesin.
  const indirmeAnahtari = ai + '|' + isler.map((x) => (x.pkg ? x.pkg.id + ':' + x.pkg.version : '')).join(',');
  useEffect(() => {
    if (pv || telefon) return;
    depo.dosyalariIndir([isler[ai], ...isler.filter((_, i) => i !== ai)].flatMap((x) => (x && x.pkg ? [x.pkg] : [])));
  }, [indirmeAnahtari, telefon]);

  useEffect(() => {
    void (async () => {
      await loadRef.current().catch(() => undefined);
      if (!pv) {
        const [kendi, eski] = await Promise.all([devirNotuAnahtari(MACHINE), ESKI_DEVIR_NOTU].map((k) => depo.DB.get('kv', k).catch(() => null) as Promise<DevirNotu | null>));
        handoverYaz(gosterilecekDevir(kendi, eski, Date.now()));
      }
    })();
    if (pv) return;
    let kayitBekleyen: ReturnType<typeof setTimeout> | null = null;
    const birak = depo.Bus.on((m) => {
      if (kayitBekleyen === null && kayitIletisiYenilemeIster(m, MACHINE, pkgsRef.current)) {
        kayitBekleyen = setTimeout(() => { kayitBekleyen = null; void loadRef.current().catch(() => undefined); }, KAYIT_ILETISI_BEKLEME_MS);
      }
      if (m.type === 'pkg' && !paketIletisiYenilemeIster(m['machine'], m['id'], MACHINE, pkgsRef.current)) {
        bip('call');
        say(`${String(m['machine'])} için iş terminale gönderildi · bu makine değil`, 'layers', 'idle');
      } else if (m.type === 'pkg' || m.type === 'pkg-removed' || m.type === 'pin-resolved') void loadRef.current(m);
      if (m.type === 'pkg-order' && m['machine'] === MACHINE) void loadRef.current();
      if (m.type === '$merged' && (m.store === 'results' || m.store === 'pkgs')) void loadRef.current();
      // 4695: burada bitmiş görünen işin sonucu CORE'da değişti (bitiş başka terminalden ya da emir sayfasından geri alındı).
      if (m.type === '$db' && m.store === 'results' && islerRef.current.some((x) => x.state === 'done' && x.pkg?.id === m['id'])) void loadRef.current();
      if (m.type === 'mc' && m['st'] === MACHINE) live.current.mcData?.(m);
      if (m.type === 'call-ack' && m['machine'] === MACHINE) {
        bip('call');
        cagriYaz(m['t0'], (x) => ({ ...x, stage: Math.max(x.stage, 1), who: String(m['who']), times: [...x.times, Date.now()], msgs: [...x.msgs, { from: 'them', text: `${String(m['who'])} çağrıyı aldı · geliyor`, at: Date.now() }] }));
      }
      if (m.type === 'sample-result' && m['machine'] === MACHINE) void onSampleRef.current(m);
      const ds = durumIletisi(m, MACHINE);
      if (ds) onTmiDurumRef.current(ds);
    });
    return () => { birak(); if (kayitBekleyen !== null) clearTimeout(kayitBekleyen); };
  }, []); // eslint olmayan bağımlılık: abonelik ekran ömrünce bir kez kurulur

  // Makine devralındı: TMI'deki hâl gelir, ekran ona eşitlenir; eşitleme yeni durum kaydı yazmaz.
  const onTmiDurum = (ds: DurumEsitleme) => {
    const a = live.current.o;
    if (a && durumunIsiMi(a, ds) && a.state !== ds.state) {
      autoRef.current.state = true;
      // 4649 3a: devredilen iş CORE'da "Başka cihaza devredildi" nedeniyle durur (neden pasifse eski duraklatma gelir).
      if (a.state === 'running' && (ds.state === 'stopped' || ds.state === 'paused')) say(`Makine başka cihaza devredildi · iş ${ds.state === 'stopped' ? 'durduruldu' : 'duraklatıldı'}`, 'alert', 'hazard', { islem: true });
    }
    islerYaz((l) => durumEsitle(l, ds));
  };
  const onTmiDurumRef = useRef(onTmiDurum);
  onTmiDurumRef.current = onTmiDurum;

  const onSampleResult = async (m: Ileti) => {
    const rq = await depo.DB.get('requests', String(m['reqId'])) as SampleRequest | null;
    if (!rq) return;
    const paket = Object.values(pkgsRef.current).find((p) => p.id === rq.pkgId);
    const plan = paket?.plan || [];
    const { kotuMetni, olcumler } = kararOzeti(rq, plan);
    islerYaz((l) => l.map((x) => (x.pkg && x.pkg.id === rq.pkgId
      ? { ...x, meas: { ...x.meas, ...olcumler }, pendingReq: null, pendingItems: null, lastDecision: { status: rq.status, bad: kotuMetni, note: rq.note ?? '', at: Date.now() } }
      : x)));
    const QR = isKurallari(paket).q;
    const L = live.current;
    if (rq.status === 'rejected') {
      bip('nok');
      // 564 7 a: kalite reddi makineyi durdurmaz; durdurmak operatörün kararıdır (eski 'stop' kuralı uyarı olur).
      if (QR.nok === 'call') {
        const k = CAGRI_EKIPLERI.find((c) => c.k === 'kalite');
        if (k) L.startCall?.(k);
        say(`Kalite RED · kalite çağrıldı · ${kotuMetni}`, 'x', 'stop', { islem: true });
      } else say(`Kalite RED · ${kotuMetni}`, 'x', 'stop', { islem: true, action: { l: 'Durdur', fn: () => ovYaz('reason') } });
    } else {
      bip('ok');
      say(rq.status === 'deviation' ? 'Sapma izni ile onaylandı' : `Kalite onayladı · ${rq.items.length} ölçü uygun`, 'check', 'run');
      const kenar = rq.items.map((id) => ({ b: plan.find((q) => q.id === id), r: rq.results[id] }))
        .filter((x) => x.b && x.r && x.r.ok && sinirYakin(x.b, x.r.v, QR.band));
      if (kenar.length) {
        setTimeout(() => say(`Sınıra yakın: ${kenar.map((x) => `${x.b!.nom} = ${String(x.r!.v)} (%${sinirYakin(x.b, x.r!.v, QR.band)})`).join(', ')} · takımı kontrol et`, 'alert', 'hazard'), 3000);
      }
    }
  };
  const onSampleRef = useRef(onSampleResult);
  onSampleRef.current = onSampleResult;

  /* sonuç kaydı: işin tabletteki son durumu paket başına yazılır; ilk görülen hali (açılış, yenileme) yazılmaz */
  // Bekleyen kayıt ekrandan çıkınca hemen gider: sonradan açılan önizleme sayfası onu reddetmesin, kayıt da kaybolmasın.
  const bekleyenKayit = useRef(new Map<string, { t: ReturnType<typeof setTimeout>; yap: () => void }>());
  const saveT = useRef((anahtar: string, yap: () => void, ms: number) => {
    const b = bekleyenKayit.current;
    const once = b.get(anahtar);
    if (once) clearTimeout(once.t);
    b.set(anahtar, { t: setTimeout(() => { b.delete(anahtar); yap(); }, ms), yap });
  });
  // 3894: sekme kapanırken ya da arka plana geçerken de gider; bekleyen kayıt sayfayla birlikte kaybolmasın.
  useEffect(() => {
    const bosalt = () => {
      const b = bekleyenKayit.current;
      for (const x of b.values()) { clearTimeout(x.t); x.yap(); }
      b.clear();
    };
    const gizlenince = () => { if (document.visibilityState === 'hidden') bosalt(); };
    window.addEventListener('pagehide', bosalt);
    document.addEventListener('visibilitychange', gizlenince);
    return () => { window.removeEventListener('pagehide', bosalt); document.removeEventListener('visibilitychange', gizlenince); bosalt(); };
  }, []);
  const yazilanSonuc = useRef(new Set<string>());
  const kayitIzi = useRef(new Map<string, string>());
  const izOf = (x: Is) => JSON.stringify([x.state, x.good, x.scrap, x.acks || {}, x.toolsAt || {}, x.sr || {}, x.kart ?? null]);
  // İz, ölçümle aynı anda yazılabilir ve ikisi de kendi sonuç belgesini kurar; izler burada durur ki sonraki yazım öncekini düşürmesin.
  const olcuIzleri = useRef(new Map<string, Record<string, OlcuIzi>>());
  const saveResult = (x: Is | undefined, ping?: string) => {
    if (pv || !x || !x.pkg || !istasyonTableti()) return;
    kayitIzi.current.set(x.pkg.id, izOf(x));
    const pkg = x.pkg;
    const izli: Is = { ...x, olcuIzleri: { ...x.olcuIzleri, ...olcuIzleri.current.get(pkg.id) } };
    saveT.current(pkg.id, () => {
      yazilanSonuc.current.add(pkg.id);
      void depo.DB.put('results', sonucBelgesi(izli)).then(() => depo.Bus.send({ type: ping || 'progress', id: pkg.id, no: x.no }))
        .finally(() => { yazilanSonuc.current.delete(pkg.id); });
    }, ping ? 50 : 1500);
  };
  // Bekleyen sonuç yazımını hemen gönderir ve bitmesini bekler; sunucu yanıt vermezse 5 saniyede bırakır.
  const sonucuBosalt = async (id: string): Promise<void> => {
    const b = bekleyenKayit.current.get(id);
    if (b) { clearTimeout(b.t); bekleyenKayit.current.delete(id); b.yap(); }
    for (let i = 0; i < 100 && yazilanSonuc.current.has(id); i++) await new Promise((r) => { setTimeout(r, 50); });
  };
  // Az önce girilen sağlam ekran durumundan bir sonraki çizimde kayda geçer; kuyruktan da çıkana kadar beklenir.
  const topluSaglamGitsin = async (id: string): Promise<void> => {
    await new Promise((r) => { setTimeout(r, 0); });
    await sonucuBosalt(id);
    for (let i = 0; i < 100 && depo.status().pending > 0; i++) await new Promise((r) => { setTimeout(r, 50); });
    if (depo.status().pending > 0) throw SAGLAM_BEKLIYOR;
  };
  const sonucYazRef = useRef(saveResult);
  sonucYazRef.current = saveResult;
  useEffect(() => {
    if (!o.pkg) return;
    const iz = izOf(o);
    const onceki = kayitIzi.current.get(o.pkg.id);
    if (onceki === undefined) { kayitIzi.current.set(o.pkg.id, iz); return; }
    if (onceki !== iz) saveResult(o);
  }, [o.good, o.scrap, o.state, o.acks, o.toolsAt, o.sr, o.kart, o.pkg]);

  /* iş değiştirme (684): çalışan iş yalnız operatör "durdur" derse durur (4649 2a: CORE'da "İş değişimi" nedenli duruş) ve olayı yeni
     işin olaylarından önce gönderilir; "devam" derse istasyonda birden çok iş açık kalır. */
  const ekranaAl = (i: number) => { const a = siraAnahtari(isler[i]!); siraHaliYaz((k) => { const y = k.isler.findIndex((x) => siraAnahtari(x) === a); return y < 0 || y === k.ai ? k : { ...k, ai: y }; }); };
  const isGec = (i: number, duraklatilsin = false) => {
    const duraklat = duraklatilsin ? gecisteDuraklatilacaklar(isler, i) : [];
    for (const j of duraklat) {
      const x = isler[j]!;
      const eski: Is = { ...x, state: 'stopped' };
      if (!pv && istasyonTableti()) {
        void depo.Log.add('events', { machine: MACHINE, wc: ist.wc || null, mc: isMakinesi(x) ?? curMc(), orderNo: x.no, pkgId: x.pkg ? x.pkg.id : null, state: 'stopped', reason: IS_DEGISIMI_KODU, planned: planliMi(IS_DEGISIMI_KODU) });
      }
      halOncesi.current.set(siraAnahtari(x), x.state);
      saveResult(eski, 'result');
    }
    for (const j of duraklat) iseYaz(isler[j]!, () => ({ state: 'stopped' }));
    ekranaAl(i); bakilanYaz(null);
  };

  // Pencere açıkken liste yenilenebilir: geçilecek iş anahtarıyla tutulur.
  const [gecis, gecisYaz] = useState<{ is: string; no: string; sonra?: () => void } | null>(null);
  const gecisSirasi = gecis === null ? -1 : isler.findIndex((x) => siraAnahtari(x) === gecis.is);
  // Başka işe geçiş: başka çalışan iş varsa sorulur (684), yoksa doğrudan geçilir.
  const isGecIste = (i: number, sonra?: () => void) => {
    kendiligindenAcildi.current = false;
    acilisSorulurYaz(false);
    if (i === ai) { sonra?.(); return; }
    if (!pv && gecisteDuraklatilacaklar(isler, i).length) { gecisYaz({ is: siraAnahtari(isler[i]!), no: isler[i]!.no, ...(sonra ? { sonra } : {}) }); ovYaz('gecis'); return; }
    isGec(i); mvYaz('prod'); sinceKaydiYaz(BOS_SURE); sonra?.();
  };
  const gecisiBitir = (duraklatilsin: boolean) => {
    const g = gecis;
    ovYaz(null); gecisYaz(null);
    if (!g) return;
    if (gecisSirasi < 0) { bip('nok'); say('Seçtiğin iş artık listede değil', 'alert', 'hold'); return; }
    isGec(gecisSirasi, duraklatilsin); mvYaz('prod'); sinceKaydiYaz(BOS_SURE); g.sonra?.();
  };

  // İstasyon ve makine üst çubuktaki kutulardan seçilir. İstasyon listesi seçicininkidir (yetkili istasyonlar).
  const yerIstasyonlari = secilebilirIstasyonlar(istasyonListesi(tesis).filter((m) => isMerkezinde(kisi, m.wc)), yetkiVar('prod.station'), kisi && kisi.sts);
  // Geçiş kişinindir: cihazın kayıtlı istasyonu değişmez, sonraki kişi onunla başlar.
  const istasyonaGec = (id: string) => {
    if (pv || !kisi) yerel.yaz('pvStation', id);
    else if (id === kayitliIstasyon) geciciIstasyonuSil();
    else geciciIstasyonuYaz(kisi, id);
    yenidenKur();
  };

  // Ctrl K'den gelen emir listede varsa seçilir; çalışan başka iş varsa seçim yapılmaz ve operatöre söylenir.
  // Malzeme Teslim'in "İş emrini aç"ı kartla gelir: emrin bu istasyondaki bitmemiş işi o kartla açılır; işi yoksa sıradaki adım söylenir.
  const emirIstegi = useRef<number | null>(null);
  const kartIstegi = useRef<number | null>(null);
  // 4704: iş emriyle gelen istek (`?is=`) yalnız o adımı açar; kartlı gelirse iş o kartla açılır.
  const isIstegi = useRef<number | null>(null);
  const paketVar = () => Object.keys(pkgsRef.current).length > 0;
  // Geçişte ekran baştan kurulur; istenen iş yeni istasyonda aynı istekle açılır.
  const oIstasyondaAc = (aranan: ArananIs, istasyon: string, kart: number | null = null) => {
    const w = window as unknown as EmirSecimiPenceresi;
    if ('isEmriId' in aranan) w.__tmiIsSec = aranan.isEmriId; else w.__tmiEmirSec = aranan.emirId;
    if (kart !== null) w.__tmiKartSec = kart;
    istasyonaGec(istasyon);
  };
  const acilmama = (aranan: ArananIs, kart: number | null): { metin: string; ek: Ek | undefined } => {
    const n = acilmayanIs(aranan, { istasyon: MACHINE, isler, paketler: Object.values(pkgsRef.current), sonuclar: sonuclarRef.current });
    const gidilir = n.neden === 'baska-istasyon' && yerIstasyonlari.some((x) => x.id === n.istasyon) ? n.istasyon : null;
    return {
      metin: acilmamaIletisi(n, (kod) => istasyonBul(tesis, kod).name),
      ek: gidilir === null ? undefined : { telefonda: `Bu iş ${gidilir}'${bulunmaEki(gidilir)}`, action: { l: 'Oraya geç', fn: () => oIstasyondaAc(aranan, gidilir, kart) } },
    };
  };
  const acilmadi = (aranan: ArananIs, kart: number | null, ton: Ton = 'stop') => { const n = acilmama(aranan, kart); say(n.metin, 'alert', ton, n.ek); };
  const emirSec = () => {
    const id = emirIstegi.current;
    const isEmriId = isIstegi.current;
    if ((id === null && isEmriId === null) || pv) return;
    const kart = kartIstegi.current;
    if (isEmriId !== null) {
      const r = isEmriIsi(isEmriId, isler, Object.values(pkgsRef.current));
      if (r.tur !== 'ac' && !paketVar()) return;
      emirIstegi.current = null;
      kartIstegi.current = null;
      isIstegi.current = null;
      if (r.tur !== 'ac') { bip('nok'); acilmadi({ isEmriId }, kart); return; }
      if (kart !== null) { kartlaAcilanIs(r.sira, kart); return; }
      isGecIste(r.sira, () => { mvYaz('prod'); });
      return;
    }
    if (id === null) return;
    if (kart !== null) {
      const r = refakatIsi(id, isler, Object.values(pkgsRef.current));
      if (r.tur !== 'ac' && !paketVar()) return;
      emirIstegi.current = null;
      kartIstegi.current = null;
      if (r.tur !== 'ac') { bip('nok'); acilmadi({ emirId: id }, kart); return; }
      kartlaAcilanIs(r.sira, kart);
      return;
    }
    const i = emirSirasi(isler, id);
    if (i < 0) { if (paketVar()) { emirIstegi.current = null; bip('nok'); acilmadi({ emirId: id }, null); } return; }
    emirIstegi.current = null;
    if (i === ai) return;
    isGecIste(i);
  };
  // 3744: başlamış iş yeniden açılmış gibi söylenmez; başka kart okutulduysa sayımın kartı değişir ve bu açıkça söylenir.
  const kartlaAcilanIs = (sira: number, kart: number) => {
    const hedef = isler[sira]!;
    const basladi = isBasladiMi(hedef.state);
    isGecIste(sira, () => {
      mvYaz('prod');
      iseYaz(hedef, () => ({ kart, kartSistemden: false, fresh: false }));
      say(basladi ? basladiIletisi(hedef.no, kartAdi(hedef.kart), kartAdi(kart)) : `İş emri açıldı: ${hedef.no} · malzeme kartıyla`, 'check', 'run', basladi ? { sure: BASLADI_ILETI_SURESI_MS } : undefined);
    });
  };
  const emirSecRef = useRef(emirSec);
  emirSecRef.current = emirSec;
  useEffect(() => {
    const al = () => {
      const w = window as unknown as EmirSecimiPenceresi;
      const id = emirSeciminiAl(w);
      const kart = kartSeciminiAl(w);
      const isEmriId = isSeciminiAl(w);
      if (id !== null || isEmriId !== null) { emirIstegi.current = id; kartIstegi.current = kart; isIstegi.current = isEmriId; emirSecRef.current(); }
    };
    al();
    window.addEventListener(EMIR_SEC_OLAYI, al);
    return () => window.removeEventListener(EMIR_SEC_OLAYI, al);
  }, []);
  useEffect(() => { emirSecRef.current(); }, [isler]);
  // Etkin iş ya da durumu değişince süre işin sunucudaki son durum kaydından (sunucu saati) okunur; önizleme de okur. Paketi olmayan iş
  // emir numarasıyla aranır. Kayıt bugünkü durumu tutmuyorsa elde olan kalır: bu cihazdaki durum değişikliği ya da "bilinmiyor".
  const pkgId = o.pkg ? o.pkg.id : null;
  const etkinAnahtar = siraAnahtari(o);
  useEffect(() => {
    if (o.empty || (!pkgId && !o.no)) return;
    let bitti = false;
    const durum = o.state;
    const anahtar = etkinAnahtar;
    depo.Log.query('events', { ...(pkgId ? { pkg: pkgId } : { order: o.no }), limit: 200 }).then((k) => {
      const at = durumBaslangici(k, durum, { pkgId, orderNo: o.no });
      if (!bitti && at !== null) sinceKaydiYaz((onceki) => sunucuSuresiniAl(onceki, { anahtar, durum, at }));
    }, () => undefined);
    return () => { bitti = true; };
  }, [etkinAnahtar, o.state, pkgId, depo]);

  /* refakat kartları: bitmemiş işlerin kartları okunur; okunamazsa liste olduğu gibi kalır, iş kartsız da açılır */
  const [kartlar, kartlarYaz] = useState<RefakatKarti[]>([]);
  const kartAdi = (id: number | null | undefined, etiket?: string): { id: number; etiket: string | null } | null =>
    (id == null ? null : { id, etiket: etiket ?? kartlar.find((x) => x.id === id)?.etiket ?? null });
  const kartlariOku = useRef<() => Promise<void>>(() => Promise.resolve());
  const kartAnahtari = pv ? '' : kartEmirleri(isler.map((x) => ({ state: x.state, emirId: tmiEmirId(x.pkg) }))).join(',');
  useEffect(() => {
    if (!kartAnahtari) { kartlarYaz([]); return; }
    if (!gorunur) return;
    let bitti = false;
    const oku = () => depo.Server.refakatKartlari(MACHINE, kartAnahtari.split(',').map(Number)).then((l) => { if (!bitti) kartlarYaz(l); }, () => undefined);
    kartlariOku.current = oku;
    void oku();
    const t = setInterval(() => { void oku(); }, KART_YENILEME_MS);
    return () => { bitti = true; kartlariOku.current = () => Promise.resolve(); clearInterval(t); };
  }, [kartAnahtari, MACHINE, depo, gorunur]);
  // "Aç": iş o kartla açılır (başlatılmaz); aynı işte başka kart seçilirse iş o kartla sürer.
  // 4703: kartı bulunamayan teslim etiketi (id null) işi açar, işin kartını değiştirmez.
  const kartlaAc = (i: number, k: OkutulanKart, onEk = '') => {
    const hedef = isler[i]!;
    const basladi = isBasladiMi(hedef.state);
    isGecIste(i, () => {
      iseYaz(hedef, () => ({ ...(k.id === null ? {} : { kart: k.id, kartSistemden: false }), fresh: false }));
      mvYaz('prod');
      say(`${onEk}${basladi ? basladiIletisi(hedef.no, kartAdi(hedef.kart), k.id === null ? null : kartAdi(k.id, k.etiket)) : `İş emri açıldı: ${hedef.no} · ${k.etiket}`}`, 'check', 'run', basladi ? { sure: BASLADI_ILETI_SURESI_MS } : undefined);
    });
  };
  // 1337 a: el okuyucuyla okutulan refakat kartı işi o kartla açar, başlatmaz (1062). Özet açıksa kapanır; başka pencere açıkken dinlenmez.
  // Kişi kartı terminalin değildir: istasyonda kişiyi kabuk değiştirir (1898 a).
  // 1908 a: lot ya da malzeme etiketi çalışan işin rota girdisiyle karşılaştırılır; yalnız gösterilir, kayıt yazılmaz. Girdisi
  // bilinmeyen iş (rota girdisiz, yetkisiz ya da ağ yok) bugünkü gibi panele yönlendirir.
  const { girdiler, istasyonId: girdiIstasyonu } = useIsGirdileri(pv ? null : MACHINE, tmiEmirId(o.pkg), tmiOpNo(o.pkg));
  // 4876: Başlat'ın söyleyeceği eksik, basmadan önce; okuma istek açmaz.
  const baslamadi = o.state === 'queued' || o.state === 'setup';
  const baslatmaMalzeme = useBaslatmaMalzemesi(pv || !baslamadi ? null : MACHINE, tmiEmirId(o.pkg));
  // 4653: terminal açıkken Okut paneli bulunduğum istasyonu bu istasyondan alır (konum sorulmaz).
  useTerminalIstasyonu(pv ? null : MACHINE || null);
  const etiketOkutuldu = (kod: string) => {
    if (!girdiler || girdiler.length === 0 || girdiIstasyonu === null) { bip('nok'); say(KART_DEGIL_ILETISI, 'alert', 'hold'); return; }
    okutulanKoduCoz(kod).then(
      (c) => { const e = lotEslesmesi(girdiler, c, girdiIstasyonu); bip(e.ton === 'run' ? 'ok' : 'nok'); say(e.metin, e.ton === 'run' ? 'check' : 'alert', e.ton); },
      () => { bip('nok'); say('Etiket çözülemedi; bağlantıyı denetle', 'alert', 'stop'); },
    );
  };
  // 2928 a: okutulan kart önce karta bağlı, bu istasyona yoldaki teslimleri alır; iş yalnız belirsizlik yoksa açılır, belirsizse operatör
  // seçer. Teslimlerden biri alınamazsa iş açılmaz, alınamayanlar söylenir (alınanlar alınmış kalır). 2933 a: kartın emrinin burada işi
  // yoksa parçayı rota girdisi olarak kullanan işler önerilir; o iş kartsız açılır (kart alt parçanın emrinindir, montajın sayımına yazılmaz).
  // Stok okuması yoksa ya da çözüm alınamazsa bugünkü gibi yalnız bu istasyonun kartları tanınır.
  // Atölye N1: kapasite kaynağı terminal verisinde yok; istasyonda bitmemiş montaj işi varsa istasyon insanlı sayılır.
  const kartOkutma = useTerminalKartOkutmasi(pv ? null : MACHINE);
  // Yoldaki teslim alınınca kart listesi dakikası beklenmeden okunur: işin kartı ekranda hemen görünür.
  const oncekiGelenler = useRef(kartOkutma.gelenler);
  useEffect(() => {
    if (oncekiGelenler.current !== null && oncekiGelenler.current !== kartOkutma.gelenler) void kartlariOku.current();
    oncekiGelenler.current = kartOkutma.gelenler;
  }, [kartOkutma.gelenler]);
  // 4404 D5: başlatma penceresinde malzeme etiketi CORE işinde, stok yetkisiyle karta çevrilir (sunucu denetler); çevrimdışı ya da CORE dışı işte yok.
  const etiketCagri = kartCagrisi(o.pkg);
  const etiketCozucu = kartOkutma.yetkili && etiketCagri !== null && etiketCagri.isEmriId !== null
    ? (kod: string) => kartOkutma.teslimdenKart(kod, etiketCagri.emirId, etiketCagri.isEmriId!).catch((h: unknown) => {
      const t = terminalOkutmasi(kod);
      const k = h instanceof AgHatasi && t.tur === 'teslim' ? etiketinYerelKarti(t, kartlar.filter((x) => x.uretimEmriId === etiketCagri.emirId)) : null;
      if (k === null) throw h;
      return k.id;
    }) : null;
  // Adaylar iş anahtarıyla tutulur: pencere açıkken iş listesi yeniden okunup sırası değişse de aynı işler gösterilir.
  const [kartSecim, kartSecimYaz] = useState<{ kart: OkutulanKart; alinan: string | null; neden: KartSecimNedeni; adaylar: string[] } | null>(null);
  const isSirasi = (emirId: number, opNo: number): number => isler.findIndex((x) => {
    const tmi = (x.pkg as { tmi?: { emirId?: unknown; opNo?: unknown } } | undefined)?.tmi;
    return x.state !== 'done' && !!x.pkg && ((tmi?.emirId === emirId && tmi?.opNo === opNo) || x.pkg.id === `tmi-ue-${emirId}`);
  });
  // alinan: kartla alınan miktar birimiyle ("40 adet"); teslim alınmadıysa null.
  const kartKarari = (kart: OkutulanKart, emirId: number, alinan: string | null, buradakiMalzemeler: readonly number[]) => {
    const girdiler = (kartOkutma.isGirdileri ?? []).flatMap((x) => {
      const sira = isSirasi(x.uretimEmriId, x.opNo);
      return sira < 0 ? [] : [{ sira, malzemeIdler: x.malzemeIdler }];
    });
    const insanli = isler.some((x) => x.state !== 'done' && isTuru(x.pkg) === 'montaj');
    const r = kartOkutmaKarari(emirId, isler, Object.values(pkgsRef.current), { acikSira: ai, insanli, girdiAdaylari: girdiAdaylari(buradakiMalzemeler, girdiler) });
    const alindi = alinan !== null ? `${alinan} alındı · ` : '';
    if (r.tur === 'ac') { bip('ok'); if (ov === 'done') ovYaz(null); kartlaAc(r.sira, kart, alindi); return; }
    if (r.tur === 'sec') { bip('ok'); kartSecimYaz({ kart, alinan, neden: r.neden, adaylar: r.adaylar.map((i) => siraAnahtari(isler[i]!)) }); ovYaz('kartsec'); return; }
    if (alinan !== null) {
      bip('ok');
      const n = r.tur === 'yalniz-teslim' ? acilmama({ emirId }, kart.id) : { metin: insanli ? 'montaj işi bulunamadı' : 'bu emrin burada işi yok', ek: undefined };
      say(`${kart.etiket}: ${alinan} alındı · ${n.metin}`, 'check', 'hold', n.ek);
      return;
    }
    bip('nok');
    if (r.tur === 'yok') { say(KART_YOK_ILETISI, 'alert', 'stop'); return; }
    acilmadi({ emirId }, kart.id);
  };
  const kartKarariRef = useRef(kartKarari);
  kartKarariRef.current = kartKarari;
  const kartSecildi = (i: number) => {
    const k = kartSecim;
    ovYaz(null); kartSecimYaz(null);
    if (!k) return;
    if (k.neden !== 'montaj-girdisi') { kartlaAc(i, k.kart, k.alinan !== null ? `${k.alinan} alındı · ` : ''); return; }
    isGecIste(i, () => { mvYaz('prod'); say(`Montaj işi açıldı: ${isler[i]!.no}${k.alinan !== null ? ` · ${k.kart.etiket} ${k.alinan} alındı` : ''}`, 'check', 'run'); });
  };
  // 4870 T4: okutma kendiliğinden teslim almaz; bu istasyona yolda malzeme varsa stoğun onay kutusu açılır. İş, kutuda alınan malzemeyle açılır.
  // Alınamayan varsa ya da kutu kişi, istasyon değişince kapandıysa iş açılmaz; alınan alınmış kalır.
  const teslimBitti = (c: TeslimSonucu) => {
    if (c.alinanTeslimIdler.length > 0) window.dispatchEvent(new CustomEvent(NUMUNE_KART_TESLIMI_OLAYI, { detail: { teslimIdler: c.alinanTeslimIdler } }));
    const { id, etiket, uretimEmriId } = c.kart;
    if (!c.tamam) {
      bip('nok');
      say(`${etiket}: ${c.alinanMiktar ?? ''} alındı${c.hatalar.length > 0 ? `, ${String(c.hatalar.length)} teslim alınamadı` : ''}; iş açılmadı. ${c.hatalar.join(' · ')}`.trim(), 'alert', 'stop');
      return;
    }
    if (uretimEmriId === null) { bip('ok'); say(`${etiket}: ${c.alinanMiktar ?? ''} alındı; emirsiz malzeme, iş açılmadı.`, 'check', 'hold'); return; }
    kartKarariRef.current({ id, etiket }, uretimEmriId, c.alinanMiktar, c.buradakiMalzemeler);
  };
  const isim = useIsim({ istasyonKodu: pv ? null : MACHINE, uretimEmriId: tmiEmirId(o.pkg), opNo: tmiOpNo(o.pkg), bitti: teslimBitti });
  // `yerelde`: stok bu kodu kart olarak tanımadı ya da bağlantı yok; terminalin elindeki kart. Bağlantı yokken teslim alınmadığı da söylenir.
  const stokaOkut = (kod: string, yerelde: (baglantisiz: boolean) => void) => {
    const olmadi = (m: string) => { bip('nok'); say(m, 'alert', 'stop'); };
    isim.okut(kod).then((c) => {
      switch (c.hal) {
        case 'kutu': bip(c.ton === 'tamam' ? 'ok' : 'nok'); return;
        case 'baglanti-yok': yerelde(true); return;
        case 'benim-degil': yerelde(false); return;
        case 'yetki-yok': olmadi(TESLIM_YETKISIZ_ILETISI); return;
        case 'once-malzeme': olmadi(c.ileti); return;
        // Malzeme alınmadı ama iş kapalı değildir. Kişinin yapacağı başta yazar: telefonda uzun iletinin sonu kesilir.
        case 'okunamadi': olmadi(c.sunucu ? `Malzeme alınmadı; iş Sıradaki'den açılabilir. ${c.ileti}` : c.ileti); return;
        case 'yolda-yok': {
          const emirId = c.is?.kart.uretimEmriId ?? null;
          if (c.is === null || emirId === null) { olmadi(c.ileti ?? KART_YOK_ILETISI); return; }
          kartKarariRef.current({ id: c.is.kart.id, etiket: c.is.kart.etiket }, emirId, null, c.is.buradakiMalzemeler);
        }
      }
    }, () => { olmadi('Etiket çözülemedi; yeniden okut.'); });
  };
  const kartOkutuldu = (kod: string): boolean => {
    const t = terminalOkutmasi(kod);
    if (t.tur !== 'kart' && kartNumarasiGibi(kod)) return false;
    awayYaz(false);
    // Onay kutusu açıkken her etiket kutunundur: listeye ekler, yer etiketiyle onaylar ya da nedenini kutuda yazar.
    if (isim.acik) { stokaOkut(kod, () => { bip('nok'); say('Bağlantı yok, etiket işlenmedi; yeniden okut.', 'alert', 'hold'); }); return true; }
    if (t.tur === 'etiket') { etiketOkutuldu(t.kod); return true; }
    if (t.tur === 'uretim') {
      const k = uretimEtiketiKarti(t, kartlar);
      if (k === null) { bip('nok'); say(URETIM_ETIKETI_KAYITSIZ, 'alert', 'stop'); return true; }
      kartKarariRef.current(k, k.uretimEmriId, null, []);
      return true;
    }
    // Yer etiketi ve komut kartı tek başına iş görmez; stok önce malzemenin okutulacağını söyler.
    const onaylik = ['konum', 'komut'].includes(kodTuru(kod).tur);
    if (kartOkutma.yetkili && (t.tur === 'teslim' || onaylik)) {
      stokaOkut(kod, (baglantisiz) => {
        const k = baglantisiz && t.tur === 'teslim' ? etiketinYerelKarti(t, kartlar) : null;
        if (k !== null) { kartKarariRef.current({ id: k.id, etiket: `${k.etiket} · ${BAGLANTISIZ_TESLIM}` }, k.uretimEmriId, null, []); return; }
        bip('nok');
        say(baglantisiz ? 'Etiket çözülemedi; bağlantıyı denetle' : `Kod tanınmadı: ${kod}`, 'alert', 'stop');
      });
      return true;
    }
    if (t.tur !== 'kart') { bip('nok'); say(t.tur === 'teslim' ? TESLIM_YETKISIZ_ILETISI : KART_DEGIL_ILETISI, 'alert', 'hold'); return true; }
    const yerel = kartlar.find((x) => x.id === t.kartId);
    const yerelde = (baglantisiz: boolean) => {
      if (!yerel) { bip('nok'); say(KART_YOK_ILETISI, 'alert', 'stop'); return; }
      kartKarariRef.current(baglantisiz ? { id: yerel.id, etiket: `${yerel.etiket} · ${BAGLANTISIZ_TESLIM}` } : yerel, yerel.uretimEmriId, null, []);
    };
    if (!kartOkutma.yetkili) { yerelde(false); return true; }
    stokaOkut(`RP:${t.kartId}`, yerelde);
    return true;
  };
  // Okutmayı kendisi alan ya da numuneyi gönderen pencerede okutma onundur. Öteki pencerede kutu üstüne açılmaz, okutma sessiz de kalmaz.
  const anaEkran = ov === null || ov === 'done';
  const pencereOkutmasi = (kod: string): boolean => {
    if (terminalOkutmasi(kod).tur === 'baska') return false;
    bip('nok');
    say('Etiket işlenmedi: önce açık pencereyi kapat, sonra yeniden okut.', 'alert', 'hold');
    return true;
  };
  useElOkuyucu(!pv && (isim.acik || (scan === null && anaEkran)), kartOkutuldu);
  useElOkuyucu(!pv && !isim.acik && (scan !== null || (!anaEkran && ov !== 'numune' && ov !== 'kartbaslat')), pencereOkutmasi);
  // 3155: el okuyucusu olmayan istasyonda kart kamerayla okutulur; okutma el okuyucuyla aynı yoldan geçer (2928 a).
  // El okuyucuda yok sayılan kod (personel kartı gibi) burada sessiz kalmaz: operatör düğmeye basıp bir şey okutmuştur.
  const kartiKameraylaOkut = () => scanYaz({ baslik: 'Malzeme kartını okut', ipucu: 'Kartın ya da etiketin karekodunu çerçeveye tutun', okundu: (k) => { if (!kartOkutuldu(k)) { bip('nok'); say(KART_DEGIL_ILETISI, 'alert', 'hold'); } } });
  // 3718 a: Numune penceresi açıkken okutulan refakat kartı numuneyi gönderir (el okuyucu ya da kamera); kart bu işin emrine ait olmalı.
  // 4706: parçanın kâğıdı malzeme etiketiyse de olur; emri karekodunda yazar, yazmıyorsa (ya da kart bu istasyonun listesinde yoksa) sunucu bulur.
  const numuneKartiyla = (kart: { etiket: string; uretimEmriId: number } | null) => {
    const k = numuneKartiKarari(kart, tmiEmirId(o.pkg));
    if ('ret' in k) { bip('nok'); say(k.ret, 'alert', 'stop'); return; }
    ovYaz(null);
    void sendSample({ yol: 'okutma', kart: k.kart });
  };
  const numuneKartiylaRef = useRef(numuneKartiyla);
  numuneKartiylaRef.current = numuneKartiyla;
  const numuneKartiOkutuldu = (kod: string): boolean => {
    const t = terminalOkutmasi(kod);
    if (t.tur !== 'kart' && t.tur !== 'teslim' && t.tur !== 'uretim') { if (kartNumarasiGibi(kod)) return false; bip('nok'); say(KART_DEGIL_ILETISI, 'alert', 'hold'); return true; }
    const yerel = t.tur === 'kart' ? kartlar.find((x) => x.id === t.kartId) ?? null
      : t.emirId === null ? null : { etiket: t.lotNo ?? 'Malzeme etiketi', uretimEmriId: t.emirId };
    if (yerel !== null || !kartOkutma.yetkili) { numuneKartiyla(yerel); return true; }
    kartOkutma.etiketinEmri(t.tur === 'kart' ? `RP:${t.kartId}` : t.kod).then((k) => numuneKartiylaRef.current(k), () => { bip('nok'); say('Etiket çözülemedi; bağlantıyı denetle', 'alert', 'stop'); });
    return true;
  };
  useElOkuyucu(!pv && !isim.acik && scan === null && ov === 'numune' && !!o.pkg && !o.pendingReq, numuneKartiOkutuldu);
  const numuneKartiniKameraylaOkut = () => scanYaz({ baslik: 'Numune için malzeme kartını okut', ipucu: 'Bu işin kartının karekodunu çerçeveye tutun', okundu: (k) => { numuneKartiOkutuldu(k); } });

  /* iş kuralları ve istasyon türü (hazırlıktan) */
  const RL = useMemo(() => isKurallari(o.pkg), [o.pkg]);
  const opT = isTuru(o.pkg);
  const OT = IS_TURLERI[opT];
  const Panel = istasyonPaneli(opT, o.pkg);
  const oncekiIs = useRef<{ bos: boolean } | null>(null);
  useEffect(() => {
    const karar = sekmeKarari(oncekiIs.current);
    oncekiIs.current = { bos: o.empty === true };
    // İş yer tutucudan ilk gerçek işe geçerken kullanıcı sekme seçtiyse (varsayılan 'draw' dışı) ona dokunulmaz; varsayılandaysa işin panelli sekmesine geçer.
    if (karar === 'koru') { tabYaz((t) => (t === 'draw' ? (Panel ? 'st' : 'draw') : t)); return; }
    tabYaz(Panel ? 'st' : 'draw');
  }, [o.no]);
  const stUpd = (f: (x: Is) => Partial<Is>) => iseYaz(o, f);
  const stApi: PanelArayuzu = {
    is: o, paket: (o.pkg || {}) as Pkg, ayar: istasyonAyari(o.pkg), kayit: (o.sr || {}) as IstasyonKaydi,
    yap: (etiket, simge, ton, f) => undoable(etiket, simge, ton, () => stUpd(f)), sessiz: (f) => stUpd(f),
    soyle: (m, ton) => say(m, 'alert', ton), okut: (x) => scanYaz(x),
  };
  // 3703: mal kabul modundaki depo adımı: Bitir doğrudan bitirmez, "Kabulü yaz" penceresini açar (kayıt Stok'undur).
  const kabulAdimi = !pv && kabulAdimiMi(opT, stApi.ayar);
  const kabulBitirme = useRef(false);
  const kabulYazilan = (stApi.kayit.kabulYazilan ?? 0);

  /* uyarılar */
  const ackWarns = (list: readonly Uyari[]) => {
    const at = Date.now();
    iseYaz(o, (x) => {
      const a = { ...x.acks };
      list.forEach((w) => { a[w.id] = { at, by: ME, cnt: x.good, k: uyariAnahtari(w, x), v: x.pkg && x.pkg.version }; });
      return { acks: a };
    });
  };
  const bes = Math.floor(simdi / 5000);
  useEffect(() => {
    if (pv || warnShow || ov) return;
    // Süre bilinmiyorsa süreye bağlı uyarı gelmez (geçen süre sıfır sayılır), sayıya ve vardiyaya bağlı olanlar gelir.
    const due = zamaniGelenUyarilar(RL.warns, o, Date.now(), since ?? Date.now(), vardiya.s);
    if (!due.length) return;
    const loud = due.filter((w) => w.ack || w.lvl === 'crit');
    const quiet = due.filter((w) => !(w.ack || w.lvl === 'crit'));
    if (quiet.length) { ackWarns(quiet); bip('due'); say(quiet[0]!.t, SEVIYELER[quiet[0]!.lvl].simge, SEVIYELER[quiet[0]!.lvl].ton); }
    if (loud.length) { awayYaz(false); bip('call'); warnShowYaz({ list: loud }); }
  }, [bes, o.good, o.state, o.toolEvt, !!warnShow, !!ov, o.no]);
  /* takım ömrü uyarıları */
  const toolSeen = useRef(new Set<string>());
  useEffect(() => {
    for (const u of takimUyarilari(o, RL.prod.tools)) {
      if (toolSeen.current.has(u.anahtar)) continue;
      toolSeen.current.add(u.anahtar);
      say(u.metin, 'tool', 'hazard');
    }
  }, [o.good, RL]);
  const changeTool = (t: { id: string; name: string }) => undoable(`${t.name} değiştirildi · sayaç sıfırlandı`, 'tool', 'run', () => patch({ toolsAt: { ...o.toolsAt, [t.id]: o.good }, toolEvt: Date.now() }));
  /* uzun duruş */
  const pauseSeen = useRef(0);
  const on = Math.floor(simdi / 10000);
  useEffect(() => {
    if (pv || since === null || !RL.prod.maxPauseMin || !(o.state === 'paused' || o.state === 'stopped')) return;
    if (Date.now() - since >= RL.prod.maxPauseMin * 60000 && pauseSeen.current !== since) {
      pauseSeen.current = since;
      bip('nok');
      say(`${o.state === 'paused' ? 'Duraklatma ' : 'Duruş '}${RL.prod.maxPauseMin} dk’yı geçti`, 'clock', 'stop', { action: { l: 'Amiri çağır', fn: () => startCall(CAGRI_EKIPLERI.find((c) => c.k === 'amir')!) } });
    }
  }, [on, o.state]);

  /* kontrol takvimi */
  const D = useMemo(() => (opT === 'cnc' ? kontrolTakvimi(o, Date.now(), anlikVardiya(Date.now(), ayarlar.vardiyalar, ayarlar.tatiller).s) : BOS_TAKVIM), [o, bes, opT, ayarlar.vardiyalar, ayarlar.tatiller]);
  const dueKey = D.due.map((b) => b.id).join(',');
  const prevDue = useRef('');
  const numuneSatirda = useRef(false);
  useEffect(() => {
    const once = new Set(prevDue.current.split(',').filter(Boolean));
    prevDue.current = dueKey;
    const taze = D.due.filter((b) => !once.has(String(b.id)));
    const tazeQ = taze.filter((b) => D.who[b.id] !== 'op');
    const tazeO = taze.filter((b) => D.who[b.id] === 'op');
    if (taze.length && o.pkg && !(o.lastDecision && o.lastDecision.status === 'rejected' && !tazeO.length)) {
      // Ret kartı ekrandayken kalite ölçüsü için ayrıca uyarı verilmez: RED iletisi ve kart operatöre düzeltip göndermesini zaten söyler.
      const b = tazeQ[0] || tazeO[0]!;
      // Ekrandaki görünüm değişmez: ölçüyü Şimdi satırı, şimdiki iş çubuğu ve sekmenin rozeti söyler. Yazılmakta olan ölçü de yerinde kalır.
      awayYaz(false);
      if (dar ? mv !== 'draw' : acilirSekme !== 'draw' && !(yanda && yanGorunum === 'draw')) { if (acilirSekme === null) tabYaz('draw'); odakYaz({ id: b.id, n: Date.now() }); }
      bip('due');
      // Şimdi satırı aynı ölçüyü yazıyorsa ayrıca ileti çıkmaz.
      if (!numuneSatirda.current) say(tazeQ.length ? `Numune zamanı · ${b.nom} (${D.why[b.id] || ''}) · kaliteye gönder` : `Ölçüm sırası sende · ${b.nom} (${D.why[b.id] || ''})`,
        tazeQ.length ? 'target' : 'ruler', b.crit ? 'stop' : tazeQ.length ? 'hazard' : 'run');
    }
  }, [dueKey]);
  // 2124-1 b: numuneyi yalnız operatör gönderir; unutulmasın diye kalite numunesi gönderilene kadar ses dakikada bir yinelenir.
  // Ret kartı ekrandayken yinelenmez: RED iletisi operatöre düzeltip göndermesini zaten söyler.
  const numuneSesi = useRef(0);
  useEffect(() => {
    const bekliyor = !pv && !!o.pkg && !o.pendingReq && o.lastDecision?.status !== 'rejected' && D.due.some((b) => D.who[b.id] !== 'op');
    if (!bekliyor) { numuneSesi.current = 0; return; }
    const an = Date.now();
    if (numuneSesi.current === 0) numuneSesi.current = an;
    else if (an - numuneSesi.current >= NUMUNE_SESI_MS) { numuneSesi.current = an; bip('due'); }
  }, [bes, dueKey, o.pendingReq]);
  const { takip: siraTakibi, guncel: siraGuncel } = useSiraTakibi(!pv && MACHINE && isler.some((x) => x.state === 'queued' && tmiIsEmriId(x.pkg) !== null) ? MACHINE : null, `${siraAnahtari(o)}:${o.state}`);
  const siradaki = siradakiIs(isler, ai, siraTakibi);
  const nextOrder = isler[siradaki.sira];
  const bekleyenAdim = ekrandakiBekleyen(isler, ai, siraTakibi);
  // Liste yenilenince, vardiya değişince ya da terminal yeniden açılınca biten iş listeden düşer ve kuyruğun başı ekrana gelir; o iş önceki adımını bekliyorsa sırası gelmiş iş açılır.
  // Operatörün listeden ya da kartla açtığı iş değiştirilmez.
  useEffect(() => {
    if (!siraGuncel || !kendiligindenAcildi.current || ov !== null) return;
    kendiligindenAcildi.current = false;
    if (bekleyenAdim !== null && o.state === 'queued' && siradaki.sira >= 0) ekranaAl(siradaki.sira);
  }, [siraTakibi, siraGuncel, ov, ai]);
  const siraRef = useRef<string[]>([]);
  const [ondeNo, ondeNoYaz] = useState<string | null>(null);
  const siraDamgasi = isler.map((x) => `${siraAnahtari(x)}:${x.state}`).join(',');
  useEffect(() => {
    if (pv) return;
    const yeni = yeniOneAlinan(siraRef.current, isler);
    siraRef.current = isler.map(siraAnahtari);
    ondeNoYaz((n) => yeni ?? (n && oneAlinanSuruyor(n, isler) ? n : null));
  }, [siraDamgasi]);
  useEffect(() => {
    const onde = ondeNo ? isler.find((x) => siraAnahtari(x) === ondeNo) : null;
    if (onde) say(`Sıradaki iş öne alındı: ${[onde.no, onde.op].filter(Boolean).join(' · ')} · geçince çalışan iş duraklatılır`, 'alert', 'hazard');
  }, [ondeNo]);

  // İlk parça kapısı (129, 131 b, denetim #12): Kalite Merkezi onaylayana dek ilk parçadan sonraki sağlam parça karar bekler; yeniden ilk
  // parça açıkken ikinci sağlam sayılmaz. Yeniden ilk parçanın tabanı hazırlık kararının damgasıdır.
  const yenidenAcik = !!o.pkg && POLICY.fpRestart !== false && ilkParcaKalemleri(o).length > 0 && yenidenIlkParcaAcik(o.pkg);
  const ilkKarari = ilkParcaKarari(o.pkg);
  const ilkAcik = !!o.pkg && !pv && ilkParcaKalemleri(o).length > 0 && ilkKarari !== 'onay';
  // Kontrol planı boşken de TMI adımın ilk parça kararını isteyebilir: sağlam sayım orada karar bekler, terminal bunu söyler.
  const tmiKapi = !!o.pkg && !pv && !ilkAcik && tmiIlkParcaGerekli(o.pkg) && ilkKarari !== 'onay';
  const kapiAcik = ilkAcik || tmiKapi;
  const ilkSayilan = o.good - (o.baseGood ?? 0) - (kapiAcik ? 0 : yenidenIlkParcaTabani(o.pkg));
  const ilk = {
    acik: ilkAcik || (!pv && yenidenAcik), yeniden: !ilkAcik && !pv && yenidenAcik, sayilan: ilkSayilan,
    kararBekleyen: kararBekleyenSayisi(kapiAcik, ilkSayilan, kapiAcik && ilkKarari === 'ret'), tmi: tmiKapi,
  };
  // 19.1: paketin merkez çizimi eskiyse başlatma görevi uyarıya döner.
  const mUyari = useMerkezUyarilari((o.pkg ? o.pkg.files : null) as MerkezDosyasi[] | null);
  const cizimEski = eskiCizim((o.pkg && o.pkg.files) as MerkezDosyasi[] | undefined, mUyari);

  /* teknik resim (operator.ts ctl): salt okunur; operatör yalnız kendisine düşen ölçüyü girer, ölçü aleti zorunlu (önizlemede değil) */
  const opIds = useMemo(() => {
    if (!o.pkg) return [];
    const ids = new Set(D.due.filter((b) => D.who[b.id] === 'op').map((b) => b.id));
    for (const r of numunePlani(o.pkg)) if ((r.who || ['q']).every((w) => w === 'op')) for (const b of numuneOlculeri(o.pkg, r)) ids.add(b.id);
    return Array.from(ids);
  }, [o.pkg, dueKey]);
  // Eski ekranda olduğu gibi tek bildirim: görüntüleyicinin ölçüm iletisi "Geri al" ile birlikte verilir.
  const olcumGeri = useRef<(() => void) | null>(null);
  // Teknik resim bu işlevleri saklar: işin o anki hâli basışta okunur, yoksa belgeye eski sayı yazılır. İş değişmişse de kendi işine yazar.
  const guncelIs = (): Is => live.current.isler?.find((x) => siraAnahtari(x) === siraAnahtari(o)) ?? o;
  const isiDegistir = (p: Partial<Is>, ping: string) => {
    islerYaz((l) => l.map((x) => (siraAnahtari(x) === siraAnahtari(o) ? { ...x, ...p } : x)));
    saveResult({ ...guncelIs(), ...p }, ping);
  };
  const olcuIziEkle = (id: number, v: number | string, neden: OlcuIzi['neden']) => {
    const pkg = o.pkg;
    if (!pkg || pv) return;
    const iz: OlcuIzi = { olcu: id, ad: pkg.plan.find((p) => p.id === id)?.nom ?? '', v, neden, surum: pkg.version, by: ME, at: Date.now() };
    olcuIzleri.current.set(pkg.id, { ...olcuIzleri.current.get(pkg.id), [`iz-${iz.at.toString(36)}-${Math.random().toString(36).slice(2, 9)}`]: iz });
  };
  const olcuIzleriOku = (): Record<string, OlcuIzi> => ({ ...o.olcuIzleri, ...(o.pkg ? olcuIzleri.current.get(o.pkg.id) : null) });
  // Ayrılan parçanın sınır dışı ölçüleri kapanır; aynı parça ikinci ölçüsü için yeniden ayrılmasın. Sunucunun düşürdüğü iyi sayısı daha
  // okunmadıysa belge yazılmaz: ekrandaki eski sayı onu geri getirirdi, iz okumadan sonra gider.
  const parcaAyrildi = (olcuId: number | null, yaz: boolean): boolean => {
    const l = ayrilanParcaninOlculeri(acikSinirDisiOlculer({ ...guncelIs(), olcuIzleri: olcuIzleriOku() }), olcuId);
    if (l.length === 0) return false;
    for (const x of l) olcuIziEkle(x.id, x.v, 'ayrildi');
    if (yaz) sonucYazRef.current(guncelIs(), 'result');
    return true;
  };
  const olcuDuzeltildi = (id: number, ilk: number | string) => { olcuIziEkle(id, ilk, 'yanlis-yazim'); saveResult(guncelIs(), 'result'); };
  const olcumYaz = (m: Record<number, Meas>) => {
    const pkg = o.pkg;
    if (!pkg) return;
    const nm: Record<string, Meas> = { ...m };
    const guncel = guncelIs();
    for (const k of Object.keys(nm)) {
      const x = nm[k];
      if (!x || x.cnt != null) continue;
      nm[k] = { ...x, cnt: guncel.good, who: 'op', by: ME };
      shiftRef.current[x.ok ? 'mOk' : 'mNok']++;
      const b = pkg.plan.find((p) => String(p.id) === k);
      if (!pv && b) {
        const kayit = { v: x.v, ok: x.ok, cnt: guncel.good }, wc = ist.wc || null;
        void import('../kalite/index.tsx').then(({ olcumKaydi }) => depo.Log.add('meas', olcumKaydi(pkg, b, kayit, wc, { src: 'op', orderNo: o.no, machine: MACHINE })));
      }
    }
    const once = guncel.meas || {};
    const yaz = (meas: Record<string, Meas>) => { isiDegistir({ meas }, 'result'); };
    // Listeyi sıfırlamak da kaydedilmiş ölçüyü geri almaktır.
    for (const [k, x] of Object.entries(once)) if (!(k in nm)) olcuIziEkle(Number(k), x.v, 'geri-alindi');
    yaz(nm);
    olcumGeri.current = () => {
      const { olcumler, geriAlinan } = olcumuGeriAl(guncelIs().meas ?? {}, once, nm);
      for (const k of geriAlinan) olcuIziEkle(Number(k), nm[k]!.v, 'geri-alindi');
      yaz(olcumler);
      say('Ölçüm geri alındı', 'rotate', 'idle', { islem: true });
      // Açık Hatalı penceresi geri alınan ölçüyü anmaz.
      if (geriAlinan.some((k) => Number(k) === ayrilanOlcu.current)) { ayrilanOlcu.current = null; hataliOlcuYaz(null); }
    };
  };
  const olcumBildir = (mesaj: string, uygun: boolean) => {
    const geri = olcumGeri.current;
    olcumGeri.current = null;
    say(mesaj, 'ruler', uygun ? 'run' : 'stop', geri ? { undo: geri } : undefined);
  };
  const notBirak = (n: { x: number; y: number; text: string }) => {
    const pin = { id: 'p' + Date.now(), by: ME + ' · ' + MACHINE, at: Date.now(), status: 'open' as const, ...n };
    isiDegistir({ pins: [...(guncelIs().pins || []), pin] }, 'feedback');
    say('Not hazırlığa gönderildi', 'flag', 'hazard');
  };
  const aletler = ayarlar.olcuAletleri;
  // Paket listesi dosyasız gelir (kart #731): açık işin dosyaları ve hazır verisi burada baytlanır; gelene kadar resim boş açılır.
  const pkgAnahtari = o.pkg ? o.pkg.id + ':' + o.pkg.version : '';
  // 4732: ileti kaçtıysa (cihaz çevrimdışıydı) liste önceki adımın hurdasından önceki hedefi taşır; iş açılınca okunan paket başka hedef diyorsa liste yenilenir.
  const acikHazir = useHazirVeri(depo, o.pkg && !telefon ? o.pkg : null, (b) => {
    const p = b as Pkg | null;
    if (!pv && p && pkgsRef.current[p.id] && pkgsRef.current[p.id]!.target !== p.target) void loadRef.current().catch(() => undefined);
  });
  const acikDosyalar = useCozulmus(depo, o.pkg && acikHazir ? { files: o.pkg.files, derived: acikHazir.derived } : null, pkgAnahtari + ':' + (acikHazir?.anahtar ?? ''));
  // ADR 0032: terminal sayfa görüntüsünü sunucudan hazır alır; yoksa kendisi çizer.
  const hazirGoruntu = useCallback((pdf: Uint8Array, sayfa: number, imza: string) => hazirPdfGoruntusu(depo, ikiliOku, pdf, sayfa, imza), [depo]);
  // Sınır dışı ölçülen parça: ölçüm kaydedilir, Hatalı penceresi ölçünün değeriyle açılır; pencere kapatılırsa ölçüm kalır, sayı değişmez.
  const olculeniAyirRef = useRef<(metin: string, id: number) => void>(() => undefined);
  const olculeniAyir = useCallback((metin: string, id: number) => { olculeniAyirRef.current(metin, id); }, []);
  const parcaAyrilir = !pv && tmiEmirId(o.pkg) !== null && depo.status().mode === 'server' && eylemGorunur('hatali', opT, yetkiVar, pv);
  const resimKontrolu = useMemo((): TeknikResimKontrolu => (o.pkg ? {
    anahtar: pkgAnahtari + (acikDosyalar ? '' : ':bekliyor'), dosyalar: acikDosyalar ? baytli(acikDosyalar.files) : [], anaResim: o.pkg.primary,
    hazirVeri: acikDosyalar?.derived ?? null, ayar: o.pkg.readCfg,
    balonlar: o.pkg.plan as TeknikResimKontrolu['balonlar'], balonlarYaz: () => undefined, saltOkunur: true, eskiCizim: cizimEski, olcumYok: true,
    aletZorunlu: !pv, aletSecimi: (tool) => <Suspense fallback={null}><AletSecici aletler={aletler} tool={tool} /></Suspense>,
    operatorOlcer: opIds, odakKipi: odakKipiYaz, olcumler: (o.meas || {}) as unknown as TeknikResimKontrolu['olcumler'],
    retGerekcesi: retGerekcesiMetni(o.lastDecision), odak, siradaki: D.due.map((b) => b.id), notlar: (o.pins || []) as unknown as ResimNotu[],
    olcumlerYaz: (m) => olcumYaz(m as unknown as Record<number, Meas>), olcumBildir, notBirak: pv ? undefined : notBirak, hazirGoruntu, modeldenResimYok: true,
    parcayiAyir: parcaAyrilir ? olculeniAyir : undefined, olcuDuzeltildi, taslak: cizimTaslagi,
  } : {
    anahtar: 'bos:' + o.no, dosyalar: [], anaResim: null, balonlar: [], balonlarYaz: () => undefined, olcumler: {}, olcumlerYaz: () => undefined, saltOkunur: true,
  }), [o.pkg?.id, o.pkg?.version, acikDosyalar, o.meas, o.lastDecision, o.pins, o.no, odak, dueKey, RL, opIds.join(','), cizimEski, aletler, parcaAyrilir, taslakAnahtari]);
  // 790: önizlenen işin resmi salt okunurdur; ölçüm, not ve odak ekrandaki işindir.
  const bakPkgAnahtari = b && b.pkg ? b.pkg.id + ':' + b.pkg.version : '';
  const bakHazir = useHazirVeri(depo, b && b.pkg && !telefon ? b.pkg : null);
  const bakDosyalar = useCozulmus(depo, b && b.pkg && bakHazir ? { files: b.pkg.files, derived: bakHazir.derived } : null, bakPkgAnahtari + ':' + (bakHazir?.anahtar ?? ''));
  const onizResimKontrolu = useMemo((): TeknikResimKontrolu | null => (!b ? null : b.pkg ? {
    anahtar: 'oniz:' + bakPkgAnahtari + (bakDosyalar ? '' : ':bekliyor'), dosyalar: bakDosyalar ? baytli(bakDosyalar.files) : [], anaResim: b.pkg.primary,
    hazirVeri: bakDosyalar?.derived ?? null, ayar: b.pkg.readCfg, balonlar: b.pkg.plan as TeknikResimKontrolu['balonlar'], balonlarYaz: () => undefined,
    saltOkunur: true, olcumYok: true, olcumler: {}, olcumlerYaz: () => undefined, modeldenResimYok: true,
  } : {
    anahtar: 'oniz-bos:' + b.no, dosyalar: [], anaResim: null, balonlar: [], balonlarYaz: () => undefined, olcumler: {}, olcumlerYaz: () => undefined, saltOkunur: true,
  }), [b && siraAnahtari(b), bakPkgAnahtari, bakDosyalar]);
  const { v: emrinAdimlari, hata: emrinAdimHatasi } = useEmrinAdimlari(pv ? null : tmiEmirId(o.pkg), o.state);
  // 3050 a: beklemedeki emirde başlatan görev ve düğmeler kapalıdır; çalışan adım sürer.
  const bekletme = emrinAdimlari?.bekletme ?? null;
  const bekletmeKilitli = bekletmeBaslatmayiKapatir(terminalKurallari, bekletme);
  const bekletmeNedeni = bekletmeNotu(o.state, bekletme, bekletmeKilitli);
  // 3338-4 a: operatör talimatları; zorunlu eksik "Başlamadan önce" maddesi Başlat'ta, "Bitince" maddesi Bitir'de sorulur.
  const tl = useTalimatlar(tmiEmirId(o.pkg), pv);
  const tlListe = tl.liste ?? [];
  const tlEksik = { once: zorunluEksikler(tlListe, 'once'), son: zorunluEksikler(tlListe, 'son') };
  // Satırdan işaretlenen madde reddedilirse neden orada yazar; Talimatlar açık değilken görünmezdi.
  const satirdanMadde = useRef(false);
  useEffect(() => {
    if (tl.hata !== null && satirdanMadde.current) { bip('nok'); say(tl.hata, 'alert', 'stop'); satirdanMadde.current = false; }
  }, [tl.hata]);
  const [talimatSoru, talimatSoruYaz] = useState<{ eylem: 'start' | 'finish'; eksik: { id: number; ad: string }[] } | null>(null);
  // "Yine de" seçilen iş ve eylem bir kez daha sorulmaz.
  const talimatGecildi = useRef<string | null>(null);
  const numuneYolu = useNumuneYolu(depo, pv ? null : o.pendingReq);

  /* çevrim ölçümü: son parçadan bu yana geçen çalışma süresi (duraklamalar sayılmaz); çizimden önce eşitlenir */
  const cycRef = useRef({ acc: 0, since: null as number | null, good: null as number | null, scrap: null as number | null, no: null as string | null, state: null as string | null, last: 0, n: 0 });
  {
    const c = cycRef.current;
    const t = Date.now();
    if (c.no !== siraAnahtari(o)) Object.assign(c, { no: siraAnahtari(o), good: o.good, scrap: o.scrap, state: o.state, acc: 0, since: o.state === 'running' ? t : null, last: 0, n: c.n + 1 });
    else {
      if (c.state !== o.state) {
        if (o.state === 'running') { if (!c.since) c.since = t; } else if (c.since) { c.acc += t - c.since; c.since = null; }
        c.state = o.state;
      }
      if (o.good > (c.good ?? 0) || o.scrap > (c.scrap ?? 0)) {
        const el = c.acc + (c.since ? t - c.since : 0);
        if (el > 500) c.last = el;
        Object.assign(c, { acc: 0, since: o.state === 'running' ? t : null, n: c.n + 1 });
      }
      c.good = o.good; c.scrap = o.scrap;
    }
  }
  const cevrim = useMemo((): CevrimOlcer => ({
    gecen: () => { const c = cycRef.current; return c.acc + (c.since ? Date.now() - c.since : 0); },
    son: () => cycRef.current.last,
    sayac: () => cycRef.current.n,
  }), []);

  /* üretim kayıtları: durum değişimi ve sayımlar (OEE, vardiya özeti); her kaynaktan gelen değişiklik yakalanır */
  const autoCallT = useRef<ReturnType<typeof setTimeout>>();
  const rotaKaydirT = useRef<ReturnType<typeof setTimeout>>();
  // 4398 D2: tezgâh duruşu için son amir çağrısının anahtarı (tezgâh + duruş başı); aynı duruşta ikinci çağrı açılmaz.
  const tezgahCagrisi = useRef<string | null>(null);
  const autoRef = useRef({ state: false, cnt: false });
  const scrapWhy = useRef<string | null>(null);
  const [hataliGidiyor, hataliGidiyorYaz] = useState(false);
  const [hataliEk, hataliEkYaz] = useState({ anahtar: '', adet: 0 });
  const [hataliAday, hataliAdayYaz] = useState<{ anahtar: string; c: HataliIptalAdayiCevabi | null }>({ anahtar: '', c: null });
  const topluRef = useRef(false);
  // 4718: lot kararıyla yazılan adedin kayıt kimliği; sunucu aynı kimlikli ikinci kaydı eler.
  const sayimKimligi = useRef<{ cid: string; iyi: number } | null>(null);
  const lastNoteRef = useRef<string | null>(null);
  const prevCnt = useRef<{ no: string; good: number; scrap: number } | null>(null);
  const gorulenIs = useRef(new Set<string>());
  useEffect(() => {
    if (pv || o.empty || !istasyonTableti()) return;
    const k = `lastState:${MACHINE}`;
    const anahtar = siraAnahtari(o);
    const kayitli = yerel.oku<{ no: string; anahtar?: string; state: string; at: number }>(k);
    const l = kayitli ? { ...kayitli, no: kayitli.anahtar ?? kayitli.no } : null;
    // Açılışta ve yenilemede ilk görülen işin durumu kayda gitmez: durum bu tablette değişmedi.
    const ilkGorus = !gorulenIs.current.has(anahtar);
    gorulenIs.current.add(anahtar);
    if (l && l.no === anahtar && l.state === o.state) return;
    // İlk görüşte durum bu cihazda değişmedi: başlangıç anı bilinmez, kayda uydurulmaz.
    // Bu cihazda başlatılan işin ekranda yazan makinesi saklanır: sunucu başka makineye yazdıysa söylenir. Operatörün seçtiği makineyi
    // sunucu olduğu gibi yazar, karşılaştırılmaz. O an bilinen girişler eski başlatmanındır; yeni giriş gelene dek fark sayılmaz.
    // Girişi henüz okunmamış, daha önce çalışmış işte eski ile yeni ayrılamaz; karşılaştırılmaz.
    const girisBilinir = ekrandakiGirisler().length > 0 || calisilanMakineler(o.pkg).length === 0;
    const mc = !ilkGorus && !autoRef.current.state && o.state === 'running' && !mcSel.length && girisBilinir ? curMc() : null;
    yerel.yaz(k, { no: o.no, anahtar, state: o.state, at: ilkGorus ? null : Date.now(), ...(mc === null ? {} : { mc, eskiGirisler: ekrandakiGirisler().map((s) => s.giris) }) });
    if (ilkGorus) { autoRef.current.state = false; lastNoteRef.current = null; return; }
    const why = o.state === 'stopped' ? lastNoteRef.current : null;
    if (!autoRef.current.state && durumKaydiGerekir(l, { no: anahtar, state: o.state })) {
      if (l) halOncesi.current.set(anahtar, l.state);
      void depo.Log.add('events', {
        machine: MACHINE, wc: ist.wc || null, mc: curMc(), mcs: kayittakiMakineler(kilitsizSecim(mcSel, ayrimKilidi), ist.mcs, o.state),
        orderNo: o.no, pkgId: o.pkg ? o.pkg.id : null, state: o.state, reason: why, planned: why ? planliMi(why) : null,
        ...(o.state === 'running' ? baslatmaKartAlani(o) : {}),
      });
    }
    autoRef.current.state = false;
    lastNoteRef.current = null;
    schedAutoCall(why);
  }, [o.state, siraAnahtari(o)]);
  // Nedeni bir ekibe bağlıysa (ör. mekanik arıza → bakım) belirlenen süre sonra kendiliğinden çağrılır.
  const schedAutoCall = (why: string | null) => {
    clearTimeout(autoCallT.current);
    const r = why ? durusNedeni(ayarlar, why) : null;
    if (r && r.team && POLICY.autoCall) {
      const c0 = CAGRI_EKIPLERI.find((c) => c.k === r.team);
      if (c0) {
        autoCallT.current = setTimeout(() => {
          const L = live.current;
          if (L.o && L.o.state === 'stopped' && !L.cagrilar?.length) L.startCall?.(c0, `Otomatik · ${r.l}`);
        }, (r.after || 0) * 60e3 + 400);
      }
    }
  };
  // Zaten durmuş makineye (ör. makine verisiyle durdu) neden girilince.
  const noteStop = (code: string) => {
    halOncesi.current.set(siraAnahtari(o), 'stopped');
    void depo.Log.add('events', { machine: MACHINE, wc: ist.wc || null, mc: curMc(), orderNo: o.no, pkgId: o.pkg ? o.pkg.id : null, state: 'stopped', reason: code, planned: planliMi(code) });
    segsYaz((sg) => (sg.length ? sg.map((x, i) => (i === sg.length - 1 ? { ...x, n: code } : x)) : sg));
    schedAutoCall(code);
    say(`Duruş nedeni kaydedildi · ${nedenAdiOku(code) || code}`, 'stop', 'stop', { action: { l: 'Değiştir', fn: () => ovYaz('reason') }, islem: true });
  };
  useEffect(() => () => { clearTimeout(autoCallT.current); clearTimeout(rotaKaydirT.current); }, []);
  useEffect(() => {
    // Toplu girişin parça süresi yoktur: son çevrim süresi topluya yazılırsa birim süre ortalaması bozulur.
    const toplu = topluRef.current;
    topluRef.current = false;
    const kimlik = sayimKaydiKimligi(sayimKimligi.current, o.good);
    sayimKimligi.current = null;
    if (pv || o.empty || !istasyonTableti()) return;
    const p = prevCnt.current;
    prevCnt.current = { no: siraAnahtari(o), good: o.good, scrap: o.scrap };
    if (!p || p.no !== siraAnahtari(o)) return;
    const base = {
      machine: MACHINE, wc: ist.wc || null, mc: curMc(), orderNo: o.no, pkgId: o.pkg ? o.pkg.id : null, planMs: o.cycle > 0 ? Math.round(o.cycle * 1000) : null,
      state: o.state, ...sayimKartAlani(o.kart),
    };
    const cyc = cycRef.current.last ? Math.round(cycRef.current.last) : null;
    // 784 a: toplu giriş işaretlenir; sunucu adedin son girişten beri geçen net süreye sığıp sığmadığını denetler (yalnız anomali sayfası).
    const isaret = toplu ? { toplu: true } : {};
    if (autoRef.current.cnt) { autoRef.current.cnt = false; return; } // makine verisinden gelen sayım sunucuda zaten kayıtlı
    if (o.good !== p.good) void depo.Log.add('counts', { kind: 'good', delta: o.good - p.good, cycleMs: o.good > p.good && !toplu ? cyc : null, ...isaret, ...base, ...kimlik }, p.good);
    if (o.scrap !== p.scrap) {
      void depo.Log.add('counts', { kind: 'scrap', delta: o.scrap - p.scrap, cycleMs: o.scrap > p.scrap && !toplu ? cyc : null, reason: o.scrap > p.scrap ? scrapWhy.current : null, ...isaret, ...base }, p.scrap);
      scrapWhy.current = null;
    }
  }, [o.good, o.scrap, siraAnahtari(o)]); // o.no yetmez: aynı emrin iki operasyonu aynı numarayı taşır, sayaçları eşitken geçiş görülmez
  /* sunucu sayımı ya da başlatmayı reddetti: sayı ya da durum geri döner, ret metni gösterilir; geri alma yeni kayıt yazmaz */
  useEffect(() => {
    const f = (e: Event) => {
      const detay = (e as CustomEvent<{ msg?: string; bekledi?: boolean }>).detail;
      const bekledi = detay?.bekledi === true;
      const olay = durumGeriAlma(detay);
      const hedef = olay ? islerRef.current.find((x) => geriAlinacakIs(x, { ...olay, alan: 'good', fark: 0 })) : undefined;
      // Reddedilen bitirmede iş bitmedi: "tamamlandı" ekranı kapanır. Operatör sıradaki işe geçmişse sonuç belgesi de eski hâline yazılır;
      // yoksa öteki terminaller işi bitmiş görür.
      const bitmedi = (state: string): string | null => {
        if (olay?.state !== 'done' || state === 'done') return null;
        const a = live.current.o;
        if (hedef && (!a || siraAnahtari(a) !== siraAnahtari(hedef))) { sonucYazRef.current({ ...hedef, state: state as Is['state'] }, 'result'); return `İş bitmedi · ${hedef.no} · `; }
        ovYaz((v) => (v === 'done' ? null : v));
        bitenEmirYaz(null);
        return 'İş bitmedi · ';
      };
      // TMI işin hâlini bildirdiyse ekran ona eşitlenir (tek kaynak TMI). Yoksa başlatma geri alınır.
      const es = durumEsitleme(detay);
      if (es) {
        const a = live.current.o;
        if (a && a.state !== es.state && geriAlinacakIs(a, { ...es, pkgId: es.pkgId ?? null, alan: 'good', fark: 0 })) autoRef.current.state = true;
        islerYaz((l) => durumEsitle(l, es));
        void kurallariYenile();
        bip('nok'); retSoyleRef.current(`${bitmedi(es.state) ?? 'CORE kabul etmedi · '}${detay?.msg || ''}`, detay?.msg, true, bekledi);
        return;
      }
      const b = baslatmaGeriAlma(detay);
      if (b) {
        // Başlatma yazılmadı: iş geri döner; geri dönüş yeni durum kaydı yazmaz (TMI'de değişen bir şey yok).
        const a = live.current.o;
        if (a && a.state === 'running' && geriAlinacakIs(a, { ...b, alan: 'good', fark: 0 })) autoRef.current.state = true;
        islerYaz((l) => baslatmaGeriUygula(l, b));
        // 4697 D2: ayar terminal açıkken Durdur'a çekildiyse sonraki Başlat pencereyi açsın.
        void kurallariYenile();
        bip('nok'); retSoyleRef.current(`İş başlamadı · ${detay?.msg || 'CORE kabul etmedi'}`, detay?.msg, true, bekledi);
        return;
      }
      if (olay) {
        const once = (hedef && halOncesi.current.get(siraAnahtari(hedef))) ?? 'paused';
        if (hedef?.state === olay.state && once !== olay.state) {
          if (live.current.o && siraAnahtari(live.current.o) === siraAnahtari(hedef)) autoRef.current.state = true;
          islerYaz((l) => durumEsitle(l, { orderNo: olay.orderNo, pkgId: olay.pkgId, state: once }));
        }
        bip('nok'); retSoyleRef.current(`${bitmedi(once) ?? 'CORE kabul etmedi · '}${detay?.msg || ''}`, detay?.msg, true, bekledi);
        return;
      }
      const g = sayimGeriAlma(detay);
      if (!g) return;
      sayimiEkranaUygula(g);
      bip('nok'); retSoyleRef.current(`Sayım işlenmedi, sayı geri alındı · ${detay?.msg || ''}`, detay?.msg, false, bekledi);
    };
    window.addEventListener('arkon-rejected', f);
    return () => window.removeEventListener('arkon-rejected', f);
  }, []);
  // Ekrandaki adede sunucunun kararını uygular; açık işin sayacı bu yüzden değişirse yeni sayım kaydı yazılmaz.
  function sayimiEkranaUygula(g: SayimGeriAlma): void {
    const a = live.current.o;
    if (a && geriAlinacakIs(a, g) && Math.max(0, a[g.alan] + g.fark) !== a[g.alan]) autoRef.current.cnt = true;
    islerYaz((l) => sayimGeriUygula(l, g));
  }
  // Öteki cihazın saydığı adet ve değiştirdiği durum: sunucuda zaten kayıtlıdır, bu ekrandan yeni kayıt ve sonuç yazımı doğurmaz.
  const [, esCihazCizimi] = useState(0);
  const hamIslerRef = useRef(islerHam);
  hamIslerRef.current = islerHam;
  // Sayılmış parçası ayrılan ve yeni sayısı okunmayı bekleyen işler.
  const ayrilanIz = useRef(new Set<string>());
  const isiOkut = useEsCihaz({
    depo, istasyon: MACHINE, kapali: pv,
    etkin: () => live.current.o?.pkg?.id ?? null,
    paketler: () => hamIslerRef.current.flatMap((x) => (x.pkg ? [x.pkg.id] : [])),
    kuyruktanAcilanlar: () => { const l = [...kuyruktanAcilan.current]; kuyruktanAcilan.current.clear(); return l; },
    iz: (id) => {
      const x = hamIslerRef.current.find((y) => y.pkg?.id === id);
      return !x || bekleyenKayit.current.has(id) || yazilanSonuc.current.has(id) ? null : izOf(x);
    },
    uygula: (id, r, p, iz) => {
      // Önce bekleyen çizim ve onun kayıt effect'leri biter: aşağıdaki bayraklar yalnız bu değişikliğin effect'ine rastlasın.
      flushSync(() => { esCihazCizimi((n) => n + 1); });
      const x = hamIslerRef.current.find((y) => y.pkg?.id === id);
      if (!x) return true;
      if (bekleyenKayit.current.has(id) || yazilanSonuc.current.has(id) || izOf(x) !== iz) return false;
      const y = uzakHal(x, r, p);
      kayitIzi.current.set(id, izOf(y));
      autoRef.current = { state: y.state !== x.state, cnt: true };
      flushSync(() => { islerYaz((l) => l.map((z) => (z.pkg?.id === id ? uzakHal(z, r, p) : z))); });
      autoRef.current = { state: false, cnt: false };
      if (ayrilanIz.current.delete(id)) sonucYazRef.current(hamIslerRef.current.find((z) => z.pkg?.id === id), 'result');
      return true;
    },
  });
  const stokuYenile = useTerminalStokunuYenile();
  useKayittanSonra(depo, MACHINE, pv, stokuYenile);
  // Yeniden denenen sayım kesinleşti (3167 b): ret anında geri alınan adet ekrana döner.
  useEffect(() => {
    const f = (e: Event) => {
      const g = sayimGeriAlma((e as CustomEvent).detail);
      if (g) sayimiEkranaUygula({ ...g, fark: -g.fark });
    };
    window.addEventListener(SAYIM_YENIDEN_YAZILDI_OLAYI, f);
    return () => window.removeEventListener(SAYIM_YENIDEN_YAZILDI_OLAYI, f);
  }, []);
  // Bağlantı yokken bekleyen işlemler (3158 a): sayaç üstünde çip, pencerede liste; kuyruk boşalınca tek özet bildirimi.
  const bekleyen = useBekleyenIslemler();
  const [bkAcik, bkAcikYaz] = useState(false);
  useEffect(() => {
    const f = (e: Event) => {
      const d = (e as CustomEvent<{ kesin?: number; karar?: number }>).detail;
      const ozet = { kesin: d?.kesin ?? 0, karar: d?.karar ?? 0 };
      const m = kesinlesmeOzeti(ozet);
      if (m === null) return;
      if (ozet.karar > 0) sayRef.current(m, 'alert', 'stop', { action: { l: 'Aç', fn: () => bkAcikYaz(true) } });
      else sayRef.current(m, 'check', 'run');
    };
    window.addEventListener(KUYRUK_BITTI_OLAYI, f);
    return () => window.removeEventListener(KUYRUK_BITTI_OLAYI, f);
  }, []);
  const bekleyenCoz = async (k: Bekleyen, y: CozumYolu, adet?: number): Promise<void> => {
    if (k.durum === 'reddedildi') {
      if (y === 'yeniden' && !(await bekleyen.reddedileniDene(k))) say('Şimdi denenemedi; bağlantı gelince yeniden deneyin.', 'alert', 'hold');
      return;
    }
    const tamam = await depo.Log.kararCoz(k.anahtar, y);
    if (!tamam && y === 'yeniden') say('Şimdi denenemedi; bağlantı gelince yeniden deneyin.', 'alert', 'hold');
    if (tamam && y === 'duzelt' && adet !== undefined && adet > 0) {
      // Düzeltilmiş adet yeni sayım kaydıdır: eski kaydın yeri, işi ve kartı korunur, kimliği ve zamanı yenidir.
      const g = sayimGeriAlma({ kind: 'counts', row: k.satir });
      if (g) {
        const fark = (g.fark < 0 ? 1 : -1) * adet;
        const { cid: _cid, at: _at, userId: _kisi, userName: _ad, ...yer } = k.satir;
        sayimiEkranaUygula({ ...g, fark });
        void depo.Log.add('counts', { ...yer, delta: fark, cycleMs: null });
      }
    }
    bekleyen.yenile();
  };
  useEffect(() => {
    const f = (e: Event) => sayRef.current(`${ILETI_GITMEDI} · ${(e as CustomEvent<{ msg?: string }>).detail?.msg || ''}`, 'alert', 'hold');
    window.addEventListener('arkon-ileti-gitmedi', f);
    return () => window.removeEventListener('arkon-ileti-gitmedi', f);
  }, []);
  const dakika = Math.floor(shiftNow);
  useEffect(() => { segsYaz((s) => { const L = s[s.length - 1]; if (!L) return s; return s.map((x, i) => (i === s.length - 1 ? { ...x, t: Math.max(x.t, shiftNow) } : x)); }); }, [dakika]);
  /* uzak mod: 45 sn dokunulmazsa; 2031 a: kendiliğinden yalnız operatörde ve üretim istasyonunda açılır, elle düğme her yerde kalır */
  const kendiligindenUzak = uzakKendiligindenAcilir({ onizleme: pv, rol: kisi?.role, istasyonTuru: ist.t });
  useEffect(() => {
    const f = () => { lastAct.current = Date.now(); };
    window.addEventListener('pointerdown', f, true);
    window.addEventListener('keydown', f, true);
    return () => { window.removeEventListener('pointerdown', f, true); window.removeEventListener('keydown', f, true); };
  }, []);
  // Terminal kalıcı rotadır: başka sayfadayken gizli kurulu kalır, uzak mod ise gövdeye açılır. Uzak mod yalnız terminal görünürken
  // açılır; gizlenince kapanır, dönüşte 45 sn yeniden sayılır.
  useEffect(() => { lastAct.current = Date.now(); if (!gorunur) awayYaz(false); }, [gorunur]);
  useEffect(() => (pv || !gorunur ? undefined : vardiyaOzetiAcicisiKaydet(() => ovYaz('shift'))), [pv, gorunur]);
  // Dar düzende bu üçünün üst şeritte yeri yoktur; Hesap menüsünden açılır.
  useEffect(() => {
    if (pv || !gorunur || !dar) return undefined;
    const birak = [analizIstegi.kaydet(() => mvYaz('ana')), uzakModIstegi.kaydet(() => awayYaz(true)), ...(ozetVar ? [ozetimIstegi.kaydet(() => mvYaz('ozet'))] : [])];
    return () => { birak.forEach((f) => f()); };
  }, [pv, gorunur, dar, ozetVar]);
  useEffect(() => { if (gorunur && kendiligindenUzak && !away && !ov && !isim.acik && !odakKipi && Date.now() - lastAct.current > 45000) awayYaz(true); }, [simdi]);

  const patch = (p: Partial<Is>) => iseYaz(o, () => p);
  const undoable = (label: string, icon: SimgeAdi, ton: Ton, f: () => void) => {
    const s = { isler: islerHam, sinceKaydi, segs };
    let sonra: readonly Is[] = islerHam;
    f();
    islerYaz((l) => { sonra = l; return l; });
    say(label, icon, ton, { undo: () => { islerYaz((l) => eylemiGeriAl(l, s.isler, sonra, siraAnahtari)); sinceKaydiYaz(s.sinceKaydi); segsYaz(s.segs); say('Geri alındı', 'rotate', 'idle', { islem: true }); } });
  };
  const go = (st: Is['state'], note?: string | null) => {
    lastNoteRef.current = note || null;
    patch({ state: st, ...(st === 'running' && !o.startedAt ? { startedAt: Date.now() } : null) });
    sinceKaydiYaz({ anahtar: siraAnahtari(o), durum: st, at: Date.now(), yerel: true });
    segsYaz((s) => { const t = s.length ? s[s.length - 1]!.t : 0; return [...s, { f: t, t: t + 0.5, s: st === 'done' || st === 'queued' ? 'paused' : st, n: note }]; });
  };
  const retZamani = useRef(0);
  const ok = (k: Perm) => {
    if (pv) return false;
    if (yetkiVar(k)) return true;
    if (Date.now() - retZamani.current > 1500) { retZamani.current = Date.now(); bip('nok'); say(`Yetkin yok: ${YETKI_ADLARI[k] || k}`, 'lock', 'stop'); }
    return false;
  };
  // 3760: SmartES'ten üretilen makine seçilemez; iş SmartES'ten üretiliyorsa (iş, ya da seçili makine) hareket ve sayım düğmeleri kapalıdır,
  // nedeni düğmelerle aynı yerde yazar. Sunucu da reddeder (uretim-emirleri SMARTES_URETIMI).
  const smartesMk = smartesMakineleri(o);
  const seciliSmartesDisi = kilitsizSecim(seciliMakineler(mcSel, ist.mcs), ayrimKilidi).filter((m) => !smartesMk.includes(m));
  // Karışık istasyonda çalışan işin makinesi SmartES'teyse sunucu komutu reddeder; ileti oradan gelir.
  const smartesIs = smartesUretimi(o);
  // 4623 B3: Terminal + SmartES'te işin SmartES çalışması (başladı, kişi eşlemesi bekliyor, bilgi eski) bildirimlerde yazar.
  const smartesCalisma = smartesCalismasi(o);
  const smartesIletisi = smartesCalisma?.basladi === true ? SMARTES_BASLATTI_ILETISI : SMARTES_URETIM_ILETISI;
  const smartesCalismaYazisi = smartesCalisma === null ? null : smartesCalismaMetni(smartesCalisma, (an) => saatMetni(Date.parse(an)));
  // 4623 B4b: tezgâh şeridi okumasındaki emirsiz SmartES işi (iş seçili olmasa da) bildirimlerde.
  const [smartesEmirsiz, smartesEmirsizYaz] = useState<SmartesEmirsiz | null>(null);
  const [smartesBaska, smartesBaskaYaz] = useState<SmartesBaska | null>(null);
  // Terminal işi çalışırken SmartES başka iş gösteriyorsa yalnız o yazar: emirsiz iş de aynı satırda numarasıyla görünür.
  const emirsizBildirimi: TerminalUyarisi[] = smartesBaska !== null ? [{
    anahtar: 'smartes-baska', simge: 'alert', metin: smartesBaskaIsMetni(smartesBaska), ton: 'ayar', acilir: true,
  }] : smartesEmirsiz === null ? [] : [{
    anahtar: 'smartes-emirsiz', simge: 'laptop', metin: smartesEmirsizMetni(smartesEmirsiz, (an) => saatMetni(Date.parse(an))), ton: 'ayar',
  }];
  const kapaliNedeni = sayimKapaliNedeni(o);
  const kapali = kapaliNedeni !== null;
  const iyiKapaliNedeni = sayimKapaliNedeni(o, 'good');
  const iyiKapali = iyiKapaliNedeni !== null;
  const iyiArtiNedeni = (n: number) => iyiKapaliNedeni ?? ilkParcaSayimReddi(ilk.yeniden, ilk.sayilan, n);
  const iyiArtiKapali = iyiArtiNedeni(1) !== null;
  const sayimOk = (k: Perm, neden: string | null = kapaliNedeni) => { if (neden !== null) { bip('nok'); say(neden, 'alert', 'idle'); return false; } return ok(k); };
  const iyiSayimOk = (k: Perm) => sayimOk(k, iyiKapaliNedeni);
  // 1034: TMI işinde hurdayı operatör yazmaz; "Hatalı" parçayı kaliteye ayırır (kol ya da emre ek adım TMI'de açılır), sayaç değişmez.
  const hataliTmi = !pv && tmiEmirId(o.pkg) !== null && depo.status().mode === 'server';
  // 1188: hatalı parça adımda üretimdir; sayısı sunucunun adım toplamıdır. Gönderilen, paket yenilenene kadar üstüne eklenir; sunucu
  // toplamı değişince (ya da iş değişince) ek düşer. Toplam bilinmiyorsa sayı yoktur (null), ek de uydurulmaz.
  const sunucuHatali = hataliAdet(o.pkg);
  const hataliAnahtari = `${siraAnahtari(o)}|${String(sunucuHatali)}`;
  const gonderilenHatali = hataliEk.anahtar === hataliAnahtari ? hataliEk.adet : 0;
  const hataliSayisi = !hataliTmi ? undefined : sunucuHatali === null ? null : sunucuHatali + gonderilenHatali;
  const hedefteHatali = !hataliTmi ? undefined : hedefteDuranHatali(o.pkg, { sunucu: sunucuHatali, gonderilen: gonderilenHatali });
  // 4637 D6b (Hatalı −1, 20.12 a): operatörün son hatalı kaydı kalite karar vermeden geri alınır. Aday sunucudan okunur (sayfa yenilense de
  // doğru); hatalı gönderilince ya da geri alınınca yeniden okunur. Koşul sunucunundur, tuş yalnız onu gösterir.
  const iptalYeri = hataliTmi ? hataliIptalYeri(o.pkg) : null;
  const adayAnahtari = iptalYeri === null ? '' : `${String(iptalYeri.emirId)}|${String(iptalYeri.isEmriId)}|${hataliAnahtari}|${String(hataliEk.adet)}`;
  useEffect(() => {
    if (iptalYeri === null) return undefined;
    let bitti = false;
    api.get<HataliIptalAdayiCevabi>(`/uretim-emirleri/${String(iptalYeri.emirId)}/hatali-kayitlari/iptal-adayi?isEmriId=${String(iptalYeri.isEmriId)}`)
      .then((c) => { if (!bitti) hataliAdayYaz({ anahtar: adayAnahtari, c }); }, () => { if (!bitti) hataliAdayYaz({ anahtar: adayAnahtari, c: null }); });
    return () => { bitti = true; };
  }, [adayAnahtari]);
  const hataliAdayi = adayAnahtari !== '' && hataliAday.anahtar === adayAnahtari ? hataliAday.c : null;
  // 4695 D5: adıma girenden fazla sayım (sağlam ve hatalı birlikte). SmartES sayımlı işte sayı terminalden girilmez.
  const girenSiniri = useGirenSiniri({
    emirId: tmiEmirId(o.pkg), isEmriId: tmiIsEmriId(o.pkg), anahtar: siraAnahtari(o), iyi: o.good, hatali: hataliSayisi ?? null, bekleyen: () => depo.status().pending,
    etkin: hataliTmi && uretir && !kabulAdimi && opT !== 'depo' && !smartesIs && !smartesSayimi(o) && o.state !== 'done' && o.state !== 'queued',
  });
  const asimEki = (g: AsimGirisi): { iyi: number; hatali: number } => (g.tur === 'arti' ? { iyi: 1, hatali: 0 } : g.tur === 'toplu' ? { iyi: g.g.saglam, hatali: hataliTmi && girenSiniri.hammadde() ? g.g.hurda : 0 }
    : g.tur === 'sayi' ? { iyi: g.v - o.good, hatali: 0 } : { iyi: 0, hatali: girenSiniri.hammadde() ? g.g.adet : 0 });
  // 4213-3 B2, 4695 b: "Gerekçeyle geç"te hedefi aşan sağlam gerekçe ister. Tek tek sayımda iş başına bir kez; toplu giriş ve sayı
  // düzeltme her seferinde sorar (adet büyük olabilir). Gireni aşan sayım Durdurur'da da gerekçeyle geçer: hammadde kaydı eksik olabilir,
  // üretim durmaz. Giren daha artabilirken (önceki adım sürüyor) iş başına bir kez sorulur.
  const asimBul = (giris: AsimGirisi): Asim | null => {
    if (hedefKipi === 'gec') return null;
    const ek = asimEki(giris);
    const hedef = hedefKipi === 'sor' && (o.target > 0 || hedefiSifirMi(o)) && ek.iyi > 0 && o.good + ek.iyi > o.target && !(giris.tur === 'arti' && hedefAsimiOnayi.current === siraAnahtari(o));
    const g = girenSiniri.asim(ek);
    const giren = g !== null && !g.kesin && girenAsimiOnayi.current === siraAnahtari(o) ? null : g;
    return hedef || giren !== null ? { giris, hedef, giren } : null;
  };
  const asimAc = (a: Asim) => { asimYaz(a); ovYaz('hedefasimi'); };
  // Uyarır'da soru yok; aynı bilgi girişin kendi iletisinde yazar.
  const girenUyarisi = (g: AsimGirisi): string | null => { const a = hedefKipi === 'gec' ? girenSiniri.asim(asimEki(g)) : null; return a === null ? null : girenAsimiMetni(a); };
  // Bekleyen giriş veri olarak durur, gerekçeden sonra güncel sayıyla yazılır.
  const asimiSurdur = (g: AsimGirisi) => {
    if (g.tur === 'toplu') topluKaydet(g.g, true);
    else if (g.tur === 'sayi') sayiyiYaz(g.v);
    else if (g.tur === 'hatali') hataliGonder(g.g, true);
    else iyiArti();
  };
  const asimKarari = useRef<(g: AsimGirisi) => void>(() => undefined);
  asimKarari.current = (g) => { const a = asimBul(g); if (a === null) { ovYaz(null); asimiSurdur(g); } else asimAc(a); };
  const asimSor = (giris: AsimGirisi): boolean => {
    const a = asimBul(giris);
    if (a === null) return false;
    // Önceki adım arada saymış olabilir: yalnız giren aşılıyorsa sormadan önce sınır bir kez tazelenir.
    if (!a.hedef && girenSiniri.eski()) void girenSiniri.tazele().then(() => { asimKarari.current(giris); });
    else asimAc(a);
    return true;
  };
  const topluKaydet = (g: TopluGirdi, gerekceli = false) => {
    if (!sayimOk('prod.run', g.saglam > 0 ? iyiArtiNedeni(g.saglam) ?? kapaliNedeni : kapaliNedeni)) return false;
    if (!gerekceli && asimSor({ tur: 'toplu', g })) return false;
    if (hataliTmi && g.hurda > 0 && g.neden) {
      if (g.saglam > 0) doToplu({ saglam: g.saglam, hurda: 0, neden: null });
      ayrilanOlcu.current = null;
      topluSaglam.current = g.saglam;
      hataliGonder({ kod: g.neden, adet: g.hurda, aciklama: null }, true);
      return true;
    }
    doToplu(g);
    sayimKimligi.current = g.kimlik === undefined ? null : { cid: g.kimlik, iyi: o.good + g.saglam };
    return true;
  };
  const hazirlikta = useRef(false);
  // 3337-2 a: kart sorusundan dönen başlatma (iş durumu henüz kartı göstermeden) yeniden sorulmasın.
  const kartGecti = useRef<string | null>(null);
  const kartBekleyen = useRef<{ t: Gorev | undefined; warned: boolean } | null>(null);
  // 3968 a: "Talimat okundu" açık ve bu iş emrinde okunmamışsa Başlat önce talimatı tam sayfa açar. Değer render'da hazırlık satırlarından
  // yazılır; onaydan dönen başlatma aynı işte yeniden sorulmaz (sunucu başlatmada yine denetler).
  const talimatOkunmadi = useRef(false);
  const talimatOnaylandi = useRef<string | null>(null);
  const talimatBekleyen = useRef<{ t: Gorev | undefined; warned: boolean } | null>(null);
  // Sapma kartı a: atlanan maddeler CORE'da adımın geçmişine yazılır. Yazılamazsa iş yine yapılır, operatöre söylenir.
  const talimatAtla = (eylem: 'start' | 'finish', eksik: readonly { id: number }[]) => {
    talimatGecildi.current = `${siraAnahtari(o)}:${eylem}`;
    const emir = tmiEmirId(o.pkg);
    if (emir === null) return;
    depo.Server.tmiTalimatAtlama(emir, eylem === 'start' ? 'baslat' : 'bitir', eksik.map((x) => x.id))
      .catch(() => say('Eksik talimat kaydı CORE\'a yazılamadı · sorumluya bildirin', 'alert', 'hold'));
  };
  const act = (a: GorevEylemi, t?: Gorev, warned?: boolean, hazir?: boolean, ekUyari?: string | null) => {
    acilisSorulurYaz(false);
    if (URETIM_EYLEMLERI.includes(a) && (o.empty || !ok('prod.run'))) return;
    if (URETIM_EYLEMLERI.includes(a) && smartesIs) { bip('nok'); say(smartesIletisi, 'alert', 'hold'); return; }
    // 3392 a madde 7: ortak cihazda bitir her seferinde, başlat/sürdür/duruş 20 dk dokunulmadıysa kart ister.
    if (GUVENCE_EYLEMLERI.has(a) && !(a === 'finish' && kabulBitirme.current) && kisiKartiGerekir(a as GuvenceEylemi)) { kisiKartiIste(a as GuvenceEylemi, () => actRef.current(a, t, warned, hazir, ekUyari)); return; }
    if (bekletmeKilitli && BEKLEMEDE_KAPALI.has(a)) { say(`Emir beklemede · ${bekletme}`, 'pause', 'hold'); return; }
    if (a === 'tool') { const tl = RL.prod.tools.find((x) => x.id === (t && t.toolId)); if (tl) changeTool(tl); return; }
    if (a === 'warns') { warnShowYaz({ list: RL.warns.filter((w) => w.t), title: 'Bu işin uyarıları' }); return; }
    if (a === 'stop') { ovYaz('reason'); return; }
    if (a === 'drawing') { ayrintiyiAc('draw'); return; }
    if (a === 'st') { ayrintiyiAc('st'); return; }
    // Ölçü yalnız ekrandaki işe yazılır; başka işe bakılıyorsa ona dönülür, yoksa panelde bakılan işin salt okunur ölçüleri kalır.
    if (a === 'measure') { bakilanYaz(null); ayrintiyiAc('draw'); if (t && t.id !== undefined) odakYaz({ id: t.id, n: Date.now() }); return; }
    if (a === 'ayir') {
      const x = acikSinirDisi.find((y) => y.id === t?.id);
      if (x) hataliAc(`${x.ad}: ${ondalikYazi(x.v)}${x.sinir ? ` (${ondalikYazi(x.sinir)})` : ''}`, x.id);
      return;
    }
    // Görev onay kutusunu yerinde açar; eylemi olmayan (istenmiş, yolda) malzemeyi gösterir.
    if (a === 'malzeme') { if (t?.toolId === undefined) malzemeAc('gelen'); else isim.yap(t.toolId as MalzemeEylemi); return; }
    if (a === 'talimat') { talimatlaraGit(); return; }
    if (a === 'madde' && t) {
      const id = Number(t.toolId);
      satirdanMadde.current = true;
      tl.isaretle(id, true);
      say(`${t.t} · yapıldı`, 'check', 'run', { undo: () => { satirdanMadde.current = true; tl.geriAl(id); } });
      return;
    }
    if (a === 'call') { ovYaz('call'); return; }
    if (a === 'prepnext') { ovYaz('prepnext'); return; }
    if (a === 'ack') { patch({ lastDecision: { ...o.lastDecision!, ack: true } }); return; }
    if (a === 'sample') { ovYaz('numune'); return; } // hatırlatmadan Kaliteye numune penceresi (kart #1083)
    if (a === 'start' && !pv) {
      // Seçilen makine sonradan başka işe ayrıldıysa ya da SmartES'e geçtiyse seçim düşer; iş sessizce planın makinesine yazılmaz.
      if (kilitliSecim !== null) bip('nok');
      if (kilitliSecim !== null && !makineSecilebilir) { say(`${kilitliSecim.id}: ${kilitliSecim.neden}`, 'lock', 'stop'); return; }
      if (kilitliSecim !== null || makineSorulur) { makineBekleyen.current = { is: siraAnahtari(o), t, warned, hazir, ekUyari, kilitli: kilitliSecim?.id }; ovYaz('makinesor'); return; }
    }
    if (a === 'start' && !pv && talimatOkunmadi.current && talimatOnaylandi.current !== siraAnahtari(o)) {
      talimatBekleyen.current = { t, warned: warned ?? false };
      ovYaz('talimattam');
      return;
    }
    if ((a === 'start' || a === 'finish') && !pv && !(a === 'finish' && kabulBitirme.current) && talimatGecildi.current !== `${siraAnahtari(o)}:${a}`) {
      const eksik = (a === 'start' ? tlEksik.once : tlEksik.son).map((x) => ({ id: x.id, ad: x.ad }));
      if (eksik.length && talimatKipi === 'gec') { talimatAtla(a, eksik); say(`${String(eksik.length)} zorunlu talimat maddesi işaretlenmedi · geçmişe yazıldı`, 'alert', 'hazard'); }
      else if (eksik.length) { talimatSoruYaz({ eylem: a, eksik }); return; }
    }
    if (a === 'finish' && kabulAdimi && !kabulBitirme.current) { ovYaz('kabul'); return; }
    kabulBitirme.current = false;
    if (a === 'finish' && !warned && bitirmeEksigi(o, hedefteHatali) > 0) {
      if (eksikBitirmeKipi === 'durdur') { bip('nok'); say(`Hedefe ulaşılmadı · ${sayi(bitirmeEksigi(o, hedefteHatali))} adet eksik · ayar gereği bitirilemez`, 'alert', 'hold'); return; }
      if (eksikBitirmeKipi === 'sor' || sayimsizBitirme(kaliteIstasyonu, o.good, hataliSayisi)) { ovYaz('bitir'); return; }
      say(`Hedefe ulaşılmadan bitirildi · ${sayi(bitirmeEksigi(o, hedefteHatali))} adet eksik`, 'alert', 'hazard');
    }
    if (a === 'finish') { sonBildirim.current++; bitenEmirYaz(tmiEmirId(o.pkg)); go('done'); ovYaz('done'); return; } // açık "Geri al" bitmiş işi yeniden açmasın
    if (a === 'yeniden-ac') { yenidenAc(); return; }
    if (a === 'next') {
      const n = siradaki.sira;
      ovYaz(null);
      if (n >= 0) {
        isGecIste(n, () => {
          iseYaz(isler[n]!, () => ({ fresh: false }));
          say(`Yüklendi: ${isler[n]!.no}${hazirlikMetni(isler[n]!) === null ? '' : ` · hazırlık ${hazirlikMetni(isler[n]!)!}`}`, 'next', 'hazard', { islem: true });
        });
      } else if (siradaki.bekleyen ?? bekleyenAdim) say(bekleyenIsMetni((siradaki.bekleyen ?? bekleyenAdim)!), 'clock', 'hold');
      else say('Kuyrukta iş kalmadı', 'check');
      return;
    }
    const m = EYLEM_DURUMU[a];
    if (!m) return;
    // Başlat ilk parça onayını beklemez (129, 130 a): ilk parça Başlat'tan sonra üretilip sayılır ve kaliteye gider.
    if ((a === 'start' || a === 'resume' || a === 'restart') && ilk.acik) {
      say(`Dikkat: ilk parçayı say ve kaliteye gönder · ${ilk.yeniden ? 'karar gelene kadar sonraki sağlam parçalar sayılmaz' : 'Kalite Merkezi kararı gelene kadar sağlam parçalar karar bekler'}`, 'alert', 'hold');
    }
    if ((a === 'start' || a === 'setup') && !warned && !pv) {
      const sw = baslangicUyarilari(RL.warns, o);
      if (sw.length) { warnShowYaz({ list: sw, title: 'Başlamadan önce oku', then: () => act(a, t, true) }); return; }
    }
    // Üretim Terminali gibi: TMI emrinde başlatmadan önce girdiler istasyonda mı sorulur; eksikse istek açılır ve iş uyarıyla başlar
    // (karar 110 b). Sorulamazsa (ağ yok) başlatma gider, son sözü TMI'nin başlat denetimi söyler.
    const tmiEmir = tmiEmirId(o.pkg);
    // 4706: malzeme istasyondaysa okutma istenmez; pencere yalnız kişinin seçmesi ya da okutması gerekince açılır (baslatmaKarari).
    const kartSorulur = a === 'start' && !hazir && !pv && tmiEmir !== null && o.kart == null && !o.kartsizGerekce && o.kartsizIzinId == null && kartGecti.current !== siraAnahtari(o);
    const kartaGore = (burada: readonly RefakatKarti[]): boolean => {
      const karar = baslatmaKarari(burada, gorunmezBaslar(o.pkg, terminalKurallari));
      if (karar.tur === 'gec') return false;
      kartBekleyen.current = { t, warned: true };
      if (karar.tur === 'kart') kartlaBaslatRef.current({ kart: karar.kartId, sistemden: true }); else ovYaz('kartbaslat');
      return true;
    };
    const burada = buradakiKartlar(kartlar, tmiEmir);
    const sunucuda = depo.status().mode === 'server';
    if (kartSorulur && (burada.length > 0 || !sunucuda) && kartaGore(burada)) return;
    if (a === 'start' && !hazir && !pv && tmiEmir !== null && sunucuda) {
      if (hazirlikta.current) return;
      hazirlikta.current = true;
      const anahtar = siraAnahtari(o);
      const ayniIs = () => !!live.current.o && siraAnahtari(live.current.o) === anahtar;
      const devam = (uyari: string | null) => { if (ayniIs()) actRef.current(a, t, true, true, uyari); };
      const hazirligiSor = () => depo.Server.uretimHazirligi(tmiEmir, MACHINE)
        .then((c) => { const uyari = baslatmaUyarisi(c); if (uyari) bip('nok'); devam(uyari); }, () => devam(null))
        .finally(() => { hazirlikta.current = false; });
      if (!kartSorulur || burada.length > 0) { void hazirligiSor(); return; }
      // Kart listesi dakikada bir yenilenir: malzeme az önce (burada ya da başka cihazda) teslim alındıysa pencere sorulmaz, iş onun
      // kaydıyla başlar. Liste okunamazsa malzeme görünmüyor sayılır.
      const sor = (taze: readonly RefakatKarti[]) => {
        hazirlikta.current = false;
        if (!ayniIs() || kartaGore(taze)) return undefined;
        hazirlikta.current = true;
        return hazirligiSor();
      };
      void depo.Server.refakatKartlari(MACHINE, [tmiEmir]).then((l) => {
        kartlarYaz((eski) => [...eski.filter((k) => k.uretimEmriId !== tmiEmir), ...l]);
        return sor(buradakiKartlar(l, tmiEmir));
      }, () => sor([]));
      return;
    }
    const ileti = DURUM_ILETISI[a] ?? '';
    undoable(ekUyari ? uyariliBaslatmaIletisi(ileti, ekUyari) : ileti, ekUyari ? 'alert' : DURUM_SIMGESI[a] || 'play', ekUyari ? 'hold' : m === 'running' ? 'run' : m === 'paused' ? 'hold' : 'hazard', () => go(m));
  };
  // 3703: Stok kaydı yazıldı. Yazılan adet işin kaydında birikir; hedefe varıldıysa iş biter, eksik adette açık kalır (sayaç sıfırlanmaz).
  const kabulYazildi = (adet: number, ileti: string) => {
    ovYaz(null);
    if (adet <= 0) { say(ileti, 'check'); return; }
    const toplam = kabulYazilan + adet;
    stApi.sessiz((x) => ({ sr: { ...(x.sr || {}), kabulYazilan: toplam } }));
    say(ileti, 'check');
    if (kabulHesabi(o.good, kabulYazilan, o.target).durum === 'tam') {
      // Bayrak yalnız bu çağrı için geçerli: act erken dönse de (beklemede, yetki yok) sonraki elle Bitir yine pencereyi açsın.
      kabulBitirme.current = true;
      try { actRef.current('finish', undefined, true); } finally { kabulBitirme.current = false; }
    }
  };
  const actRef = useRef(act);
  actRef.current = act;
  // 4213 karar 4: Çalışma kurallarında kartsız başlatma "Sorarak geç" ise operatör de gerekçeyle başlatır (son söz sunucunun).
  const kartsizSorarak = kartsizSorarakMi(terminalKurallari);
  const kartsizYetkisi = (useOturum().data?.islemler ?? []).includes(KARTSIZ_BASLATMA_ISLEMI);
  const kartBaslatYetkili = kartsizSorarak || kartsizYetkisi;
  const kartlaBaslat = (alan: { kart: number; sistemden?: true } | { kartsizGerekce: string } | { kartsizIzinId: number }) => {
    const bekleyen = kartBekleyen.current;
    kartBekleyen.current = null;
    ovYaz(null);
    kartGecti.current = siraAnahtari(o);
    iseYaz(o, () => ('kart' in alan ? { kart: alan.kart, kartSistemden: alan.sistemden === true, kartsizGerekce: null, kartsizIzinId: null } : 'kartsizIzinId' in alan ? { kartsizIzinId: alan.kartsizIzinId, kartsizGerekce: null } : { kartsizGerekce: alan.kartsizGerekce, kartsizIzinId: null }));
    actRef.current('start', bekleyen?.t, bekleyen?.warned ?? true);
  };
  const kartlaBaslatRef = useRef(kartlaBaslat);
  kartlaBaslatRef.current = kartlaBaslat;
  const sendSample = async (gonderim: NumuneGonderimi) => {
    if (!o.pkg) { say('Bu iş için kontrol planı yok', 'alert', 'hold'); return; }
    let items = D.due.filter((b) => D.who[b.id] !== 'op');
    // Numune stoktan teslim edilir (115 a): ilk parça önce sağlam sayılmış olmalı, hazırlıkta yapılan parça stokta yoktur (129).
    if (ilk.acik && (o.state !== 'running' || ilk.sayilan < 1) && items.some((b) => ilkParcaKapisi(o).some((f) => f.id === b.id))) {
      say(o.state === 'running' ? ILK_PARCA_ONCE_SAY_ILETISI : 'İlk parça Başlat\'tan sonra üretilir · önce başlat', 'alert', 'hold');
      return;
    }
    // Zamanı gelen ölçü yokken operatör yine de numune gönderebilir (şüphe, takım değişimi): planın bütün ölçüleri gider.
    const elle = !items.length;
    if (elle && o.pendingReq) { say('Önceki numune kalitede · sonuç bekleniyor', 'clock', 'idle'); return; }
    if (elle) items = elleNumuneOlculeri(o.pkg.plan || []);
    if (!items.length) { say('Kontrol planında ölçü yok', 'check'); return; }
    if (pv) { say('Önizlemede gönderilmez', 'eye', 'idle'); return; }
    const reason = elle ? 'Operatör isteği' : Array.from(new Set(items.map((b) => D.why[b.id] || b.freq || 'İlk parça'))).join(' + ');
    const req: SampleRequest = {
      id: `rq${Date.now()}`, pkgId: o.pkg.id, no: o.no, part: o.part, rev: o.pkg.rev, ...(typeof o.pkg.rotaRev === 'string' ? { rotaRev: o.pkg.rotaRev } : {}), machine: MACHINE, by: ME, at: Date.now(), reason,
      items: items.map((b) => b.id), crit: items.some((b) => b.crit), cnt: o.good, status: 'waiting', results: {},
    };
    // 3718 a: gönderim yolu (okutulan kart ya da kartsız gerekçe) isteğe yazılır; elle etiket istenmez.
    (req as SampleRequest & { gonderim?: NumuneGonderimi }).gonderim = gonderim;
    await depo.DB.put('requests', req);
    depo.Bus.send({ type: 'sample', reqId: req.id, no: o.no, machine: MACHINE, reason });
    patch(yeniNumuneYamasi(req));
    bip('call');
    if (kmBagsizPlan(o.pkg.plan)) { say(bagsizNumuneBildirimi(items.length, gonderimMetni(gonderim), ilkParcaKalemleri(o).some((k) => items.some((b) => b.id === k.id))), 'alert', 'hold', { islem: true }); return; }
    say(numuneGonderildiBildirimi(items.length, gonderimMetni(gonderim)), 'truck', 'hold', { islem: true });
  };
  // Lot sorusu ve onu doğuran giriş: gerekçe ya da toplu girişten gelen hatalıda pencere kapalıdır, soru girilenle açılır.
  const [hataliLotSorusu, hataliLotSorusuYaz] = useState<{ lotlar: HataliLotSecimi['lotlar']; g: HataliGirdisi } | null>(null);
  // 4988: önceki operasyonda sayılmamış parça; nedeni yalnız sunucu sorunca istenir.
  const [sayilmayanSorusu, sayilmayanSorusuYaz] = useState<{ soru: HataliSayilmayanSorusu; g: HataliGirdisi; anahtar: string } | null>(null);
  // Toplu girişte hatalıdan önce yazılan sağlam: hatalı vazgeçilirse kaldığı söylenir.
  const topluSaglam = useRef(0);
  const ekrandakiIs = useRef('');
  ekrandakiIs.current = siraAnahtari(o);
  const hataliVazgec = () => {
    const saglam = topluSaglam.current;
    topluSaglam.current = 0;
    ayrilanOlcu.current = null;
    ovYaz(null);
    hataliLotSorusuYaz(null);
    sayilmayanSorusuYaz(null);
    if (saglam > 0) say(`${sayi(saglam)} sağlam yazıldı, hatalı yazılmadı`, 'alert', 'hold', { islem: true });
  };
  // Hurda yalnız nedenle yazılır (116 a).
  const [hataliOlcu, hataliOlcuYaz] = useState<string | null>(null);
  const ayrilanOlcu = useRef<number | null>(null);
  const addScrap = () => { hataliAc(null); };
  const hataliAc = (olcu: string | null, id: number | null = null) => {
    topluSaglam.current = 0;
    hataliLotSorusuYaz(null);
    hataliOlcuYaz(olcu);
    ayrilanOlcu.current = id;
    if (!sayimOk('prod.run')) return;
    if (kisiKartiGerekir('scrap')) { kisiKartiIste('scrap', () => ovYaz('scrap')); return; }
    ovYaz('scrap');
  };
  olculeniAyirRef.current = hataliAc;
  // Gönderilmeyi bekleyen sayım varken CORE'un sayısı ekrandakinden geridedir; düşme o kayıtlardan sonra istenir.
  const sayilmisEngeli = (): string | null => (!yetkiVar('prod.fix') ? 'Sayım düzeltme yetkin yok'
    : depo.status().pending > 0 || !depo.status().online ? 'Bekleyen sayım gidince açılır' : null);
  const sayilmisParca = hataliTmi && !pv ? { iyi: o.good, engel: sayilmisEngeli() } : null;
  // Hatalı kaydı tekrar korumalıdır: cevabı kaybolan gönderim aynı kimlikle yinelenir, ikinci kol açılmaz. Ret metni TMI'nindir.
  const hataliEtiketi = useHataliEtiketi();
  const hataliGonder = (g: HataliGirdisi, gerekceli = false) => {
    const istek = hataliIstegi(o.pkg, g);
    // Lot cevabı aynı girişin devamıdır: gerekçesi alınmış adet yeniden sorulmaz, artırılan adet sorulur.
    const soruldu = gerekceli || (g.lotId !== undefined && hataliLotSorusu !== null && g.adet <= hataliLotSorusu.g.adet);
    if (istek === null || hataliGidiyor || (!soruldu && g.saglamdan !== true && asimSor({ tur: 'hatali', g }))) return;
    const engel = g.saglamdan === true ? sayilmisEngeli() : null;
    if (engel !== null) { bip('nok'); say(engel, 'alert', 'hold'); return; }
    const fazla = g.saglamdan === true ? null : girenUyarisi({ tur: 'hatali', g });
    hataliGidiyorYaz(true);
    // 4694: lot belli değilse sunucu adayları döner, pencere açık kalır ve sorar.
    const govde: HataliGovdesi = { ...istek.govde, ...(g.lotId === undefined ? { lotSorulur: true } : { refakatPartisiId: g.lotId }) };
    const paketId = o.pkg!.id, olcuId = ayrilanOlcu.current;
    const topluda = topluSaglam.current > 0;
    // Sunucu sonuç belgesini de değiştirir; bu cihazın bekleyen yazımı önce gider ki sayı eski belgeyle geri gelmesin.
    // Toplu girişin sağlamı da önce gider: sunucu hatalının payını o sayımla hesaplar.
    void (g.saglamdan === true ? sonucuBosalt(paketId) : topluda ? topluSaglamGitsin(paketId) : Promise.resolve()).then(() => tekrarKorumaliGonder((d) => api.post<HataliCevabi>(`/uretim-emirleri/${String(istek.emirId)}/hatali`, govde, {
      istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}),
    })))
      .then((c) => {
        ovYaz(null);
        hataliLotSorusuYaz(null);
        sayilmayanSorusuYaz(null);
        topluSaglam.current = 0;
        bip('call');
        hataliEkYaz((e) => ({ anahtar: hataliAnahtari, adet: (e.anahtar === hataliAnahtari ? e.adet : 0) + g.adet }));
        hataliSonrasiOku();
        const kapandi = parcaAyrildi(olcuId, g.saglamdan !== true);
        ayrilanOlcu.current = null;
        if (g.saglamdan === true) { if (kapandi) ayrilanIz.current.add(paketId); isiOkut(paketId); }
        const yer = c.kolAcildi ? ` · kol ${c.hedefEmir.emirNo}` : ' · adımlar emre eklendi';
        say(`${g.saglamdan === true ? `${sayi(g.adet)} adet iyi sayısından düştü, kaliteye ayrıldı · ${hataliEtiketi(c)}` : `${hataliEtiketi(c)} · ${sayi(g.adet)} adet kaliteye ayrıldı`}${c.uyari ? ` · ${c.uyari}` : ''}${yer}${fazla === null ? '' : ` · ${fazla}`} · karar kalitede`, 'alert', 'hold',
          { action: { l: 'Kaliteyi çağır', fn: () => startCall(CAGRI_EKIPLERI.find((x) => x.k === 'kalite')!) }, islem: true, kisa: [`${sayi(g.adet)} adet kaliteye ayrıldı`, c.uyari, fazla].filter(Boolean).join(' · ') });
      }, (h: unknown) => {
        const lotlar = hataliLotSecimi(h);
        if (lotlar !== null && ekrandakiIs.current === siraAnahtari(o)) { hataliLotSorusuYaz({ lotlar, g }); ovYaz('scrap'); bip('call'); return; }
        const soru = hataliSayilmayanSorusu(h);
        if (soru !== null && ekrandakiIs.current === siraAnahtari(o)) { sayilmayanSorusuYaz({ soru, g, anahtar: siraAnahtari(o) }); ovYaz('sayilmayan'); bip('call'); return; }
        const kalan = topluSaglam.current > 0 ? `${sayi(topluSaglam.current)} sağlam yazıldı, hatalı yazılmadı · ` : '';
        topluSaglam.current = 0;
        if (h === SAGLAM_BEKLIYOR) { bip('nok'); say(SAGLAM_BEKLIYOR.message, 'alert', 'hold', { islem: true }); return; }
        bip('nok'); say(`${kalan}CORE kabul etmedi · ${hataIletisi(h, 'Hatalı kaydedilemedi.')}`, 'alert', 'stop');
      })
      .finally(() => { hataliGidiyorYaz(false); });
  };
  // Hatalı kaydı lotun numarasını, kartını ve kalan adedini sunucuda değiştirir; sayım kuyruğundan geçmediği için sepet ve kartlar burada
  // yeniden okunur (4751).
  const hataliSonrasiOku = () => { vardiyaSayilari.oku(); stokuYenile(); void kartlariOku.current(); };
  const hataliGeriAl = () => {
    const k = hataliAdayi?.kayit;
    if (iptalYeri === null || !k || hataliGidiyor || !ok('prod.fix')) return;
    hataliGidiyorYaz(true);
    void tekrarKorumaliGonder((d) => api.post<HataliIptalCevabi>(`/uretim-emirleri/${String(iptalYeri.emirId)}/hatali-kayitlari/${String(k.id)}/iptal`, undefined, {
      istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}),
    }))
      .then((c) => {
        hataliEkYaz((e) => ({ anahtar: hataliAnahtari, adet: (e.anahtar === hataliAnahtari ? e.adet : 0) - k.adet }));
        hataliSonrasiOku();
        const lot = c.karantinaLotu ? ` · lot ${c.karantinaLotu.lotNo} iptal` : '';
        say(`Hatalı −1 · ${sayi(k.adet)} adet geri alındı · sayılmadı durumunda, sağlamsa İyi +1 ile sayın · ${k.hurdaNedeni.ad}${lot}`, 'minus', 'idle', { islem: true });
      }, (h: unknown) => { bip('nok'); say(`CORE kabul etmedi · ${hataIletisi(h, 'Hatalı kaydı geri alınamadı.')}`, 'alert', 'stop'); })
      .finally(() => { hataliGidiyorYaz(false); });
  };
  // 4695: eksik adetle bitirilmiş iş. Bitişi CORE geri alır (iş duraklamış döner), sonra terminalin kendi "Devam" yolu yürür: kişi, makine
  // ve kural denetimleri aynıdır.
  const [yenidenAciliyor, yenidenAciliyorYaz] = useState(false);
  const [devamIstegi, devamIstegiYaz] = useState<string | null>(null);
  const yenidenAc = () => {
    const emirId = tmiEmirId(o.pkg), isEmriId = tmiIsEmriId(o.pkg);
    if (emirId === null || isEmriId === null || yenidenAciliyor) return;
    // Bitiş kaydı kuyruktaysa CORE işi hâlâ çalışıyor bilir; önce o gider.
    if (depo.status().pending > 0) { bip('nok'); say('Bitiş kaydı CORE’a henüz gitmedi · bağlantı gelince yeniden deneyin', 'alert', 'hold'); return; }
    const anahtar = siraAnahtari(o), pkgId = o.pkg!.id;
    yenidenAciliyorYaz(true);
    void tekrarKorumaliGonder((d) => api.post<BitisiGeriAlCevabi>(`/adimli-emirler/${String(emirId)}/is-emirleri/${String(isEmriId)}/bitisi-geri-al`, undefined, {
      istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}),
    }))
      // Sonuç belgesini CORE değiştirdi: yeni hâli tazelenmezse terminalin sıradaki yazımı "başka cihazda değişti" çakışması verir.
      .then(async (c) => ({ c, belge: await depo.DB.get('results', pkgId).catch(() => undefined) as Result | undefined }))
      .then(({ c, belge }) => {
        ovYaz((v) => (v === 'done' ? null : v));
        bitenEmirYaz(null);
        if (live.current.o && siraAnahtari(live.current.o) === anahtar && live.current.o.state === 'done') autoRef.current.state = true;
        islerYaz((l) => l.map((x) => (siraAnahtari(x) === anahtar && x.state === 'done' ? { ...x, state: 'paused', pkg: bittiIsaretiniKaldir(x.pkg), ...(belge ? { geriAlma: geriAlmaAni(belge) } : null) } : x)));
        devamIstegiYaz(anahtar);
        if (c.uyari) say(c.uyari, 'alert', 'hold');
      }, (h: unknown) => { bip('nok'); say(`CORE kabul etmedi · ${hataIletisi(h, 'İş yeniden açılamadı.')}`, 'alert', 'stop'); })
      .finally(() => { yenidenAciliyorYaz(false); });
  };
  useEffect(() => {
    if (devamIstegi === null) return;
    devamIstegiYaz(null);
    if (siraAnahtari(o) === devamIstegi && o.state === 'paused') actRef.current('resume');
  }, [devamIstegi]);
  const doScrap = (why: string) => {
    scrapWhy.current = why || null;
    scrapLog.current = [...scrapLog.current, o.good].slice(-5);
    shiftRef.current.scrap++;
    const u = hurdaUyarisi(o, RL.prod, scrapLog.current);
    undoable(`Hurda kaydedildi · toplam ${o.scrap + 1}`, 'trash', 'stop', () => patch({ scrap: o.scrap + 1 }));
    if (u && u.tur === 'oran') {
      setTimeout(() => { bip('nok'); say(`Hurda oranı %${u.oran.toFixed(1)} · limit %${RL.prod.scrapPct}`, 'alert', 'stop', { action: { l: 'Amiri çağır', fn: () => startCall(CAGRI_EKIPLERI.find((c) => c.k === 'amir')!) } }); }, 400);
    } else if (u && u.tur === 'artis') {
      setTimeout(() => say(`Hurda artıyor: son 20 parçada ${u.adet} hurda`, 'alert', 'stop', { action: { l: 'Kaliteyi çağır', fn: () => startCall(CAGRI_EKIPLERI.find((c) => c.k === 'kalite')!) } }), 400);
    }
  };
  const doToplu = (g: { saglam: number; hurda: number; neden: string | null }) => {
    shiftRef.current.good += g.saglam;
    shiftRef.current.scrap += g.hurda;
    scrapWhy.current = g.hurda > 0 ? g.neden : null;
    topluRef.current = true;
    undoable(`Toplu giriş · ${sayi(g.saglam)} sağlam${g.hurda ? ` · ${sayi(g.hurda)} hurda` : ''}`, 'check', 'run', () => patch({ good: o.good + g.saglam, scrap: o.scrap + g.hurda }));
  };
  /* duruş nedeni önerileri */
  const reasonSuggest = () => {
    const t = Date.now();
    const dw = suankiDurus(MACHINE, t, ayarlar.planliDuruslar, tesis);
    const molada = (anlikVardiya(t, ayarlar.vardiyalar, ayarlar.tatiller).breaks || []).some((b) => t >= b.s - 10 * 60e3 && t <= b.e);
    const son = segs.slice().reverse().find((s) => s.s === 'stopped' && s.n);
    return durusOnerileri({ o, D, takimlar: RL.prod.tools, planliDurus: dw ? dw.d : null, molada, sonDurusNedeni: son?.n ?? null, siradaki: nextOrder });
  };

  /* çağrı */
  // 15.4: bu istasyonun açık çağrısı kayıttan geri gelir (ekranda yeni çağrı açılmışsa ona dokunulmaz).
  useEffect(() => {
    if (pv) return;
    let canli = true;
    depo.Log.query('calls', { machine: MACHINE, from: Date.now() - CAGRI_GERIYE_MS }).then((rows) => {
      if (!canli) return;
      const acik = acikCagrilar((rows || []) as CagriSatiri[], MACHINE, Date.now()).flatMap((a) => {
        const ekip = CAGRI_EKIPLERI.find((c) => c.k === a.ekip);
        return ekip ? [cagriyiKur(ekip, a) as unknown as Cagri] : [];
      });
      cagrilarYaz((l) => [...l, ...acik.filter((a) => !l.some((c) => c.k === a.k))]);
    }).catch(() => undefined);
    return () => { canli = false; };
  }, []);
  const cagirAc = () => ovYaz('call');
  const cagriAc = (c: Cagri) => { takipYaz(c.t0); ovYaz('calltrack'); };
  const startCall = (c: (typeof CAGRI_EKIPLERI)[number], note?: string) => {
    // Aynı birim ikinci kez çağrılmaz; süren çağrısı açılır.
    const suren = cagrilar.find((x) => x.k === c.k);
    if (suren) { cagriAc(suren); return; }
    bip('call');
    const t0 = Date.now();
    const sonSeg = segs[segs.length - 1];
    const why = note || (o.state === 'stopped' && yerel.oku(`lastState:${MACHINE}`) && sonSeg?.n ? nedenAdiOku(sonSeg.n) : null) || null;
    cagrilarYaz((l) => [{ ...c, t0, stage: 0, who: null, note: why, times: [t0], msgs: [{ from: 'sys', text: `${c.l} ekibine iletildi${why ? ` · ${why}` : ''}`, at: t0 }] }, ...l]);
    if (!pv) {
      depo.Bus.send({ type: 'call', k: c.k, l: c.l, machine: MACHINE, wc: ist.wc || null, mc: curMc(), by: ME, t0, note: why, orderNo: o.no });
      void depo.Log.add('calls', { machine: MACHINE, wc: ist.wc || null, mc: curMc(), callId: String(t0), team: c.k, phase: 'open', note: why });
    }
  };
  // Hızlı yanıt operatörün iletisidir; karşı tarafın yanıtı yalnız çağrıyı alan ekrandan gelir. Hâli sunucunun sonucuyla değişir.
  const cagriIletisiYolla = (x: Cagri, m: { cid: string; text: string; sessiz?: boolean }) => {
    const hal = (h: CagriIletisiHali) => cagriYaz(x.t0, (c) => cagriIletisiHaliYaz(c, m.cid, h) ?? c);
    hal('gidiyor');
    if (pv) return;
    void (async () => {
      // Çağrının açılışı kuyruktaysa ileti onu geçmesin: sunucu açılışı olmayan çağrıya iletiyi reddeder.
      if (depo.status().pending) await depo.Server.flush().catch(() => undefined);
      await depo.Log.add('calls', { cid: m.cid, machine: MACHINE, wc: ist.wc || null, mc: curMc(), callId: String(x.t0), team: x.k, phase: 'msg', note: m.text, ...(m.sessiz ? { sessiz: true } : {}) });
      if ((await depo.Log.bekleyenler()).some((b) => b.satir['cid'] === m.cid)) hal('kuyrukta');
    })();
  };
  const replyCall = (q: HizliYanit) => {
    if (!call) return;
    if (q.close) { endCall(call, q.t); return; }
    const m = { cid: yeniIstekKimligi(), text: q.t, ...(q.sessiz ? { sessiz: true } : {}) };
    cagriYaz(call.t0, (x) => ({ ...x, msgs: [...x.msgs, { from: 'me', at: Date.now(), hal: 'gidiyor', ...m }] }));
    cagriIletisiYolla(call, m);
  };
  useEffect(() => {
    const f = (e: Event) => {
      const s = kayitSonucu((e as CustomEvent).detail);
      if (s) cagrilarYaz((l) => l.map((x) => cagriIletisiHaliYaz(x, s.cid, s.sonuc === 'kesin' ? 'gitti' : 'gitmedi', s.neden) ?? x));
    };
    window.addEventListener(KAYIT_SONUCU_OLAYI, f);
    return () => window.removeEventListener(KAYIT_SONUCU_OLAYI, f);
  }, []);
  const endCall = (x: Cagri, not?: string) => {
    cagrilarYaz((l) => l.filter((c) => c.t0 !== x.t0));
    callLogYaz((l) => [...l, { k: x.k, ms: (x.times[2] || Date.now()) - x.t0 }]);
    if (!pv) {
      void depo.Log.add('calls', { machine: MACHINE, wc: ist.wc || null, callId: String(x.t0), team: x.k, phase: 'done', ...(not ? { note: not } : {}) });
      depo.Bus.send({ type: 'call-done', machine: MACHINE, t0: x.t0, k: x.k });
    }
    ovYaz((o2) => (o2 === 'calltrack' ? null : o2));
    say('Çağrı kapatıldı', 'check', 'run');
  };
  live.current = {
    sendSample, startCall, o, isler, cagrilar,
    // Makine veri toplayıcısından (sunucu) gelen sayım ve durum: sunucuda src 'auto' olarak zaten kaydedildi.
    mcData: (m) => {
      const delta = Number(m['delta']) || 0;
      // 684: istasyonda birden çok iş açıkken başka makinenin sayımı ekrandaki işe yazılmaz; o makinedeki açık işin satırı güncellenir.
      const mc = m['mc'] == null ? null : String(m['mc']);
      const ekrandakiMc = curMc();
      if (mc && ekrandakiMc && mc !== String(ekrandakiMc)) {
        if (m['kind'] === 'count' && delta) {
          islerYaz((l) => l.map((x) => (!x.empty && x.state !== 'done' && x.pkg && isMakinesi(x) === mc
            ? (m['ck'] === 'scrap' ? { ...x, scrap: x.scrap + delta } : { ...x, good: x.good + delta }) : x)));
        }
        return;
      }
      if (o.empty || o.state === 'done') return;
      if (m['kind'] === 'count' && delta) {
        autoRef.current.cnt = true;
        if (m['ck'] === 'scrap') patch({ scrap: o.scrap + delta });
        else if (delta < 0 || iyiArtiNedeni(delta) === null) { shiftRef.current.good += delta; patch({ good: o.good + delta }); }
      }
      const st = m['state'] as Is['state'] | undefined;
      if (m['kind'] === 'state' && st && st !== o.state) {
        autoRef.current.state = true;
        go(st, null);
        if (st === 'stopped') { ovYaz('reason'); say('Makine durdu · nedeni seç', 'stop', 'stop', { islem: true }); } else if (st === 'running') say('Makine çalışıyor (makine verisi)', 'play', 'run');
      }
    },
  };
  /* çağrı yükseltme: belirlenen sürede kimse üstlenmezse vardiya amirine */
  useEffect(() => {
    if (pv || !(POLICY.callEsc > 0)) return;
    const sureler = cagrilar.filter((c) => c.stage === 0 && !c.esc).map((c) => setTimeout(() => {
      cagriYaz(c.t0, (x) => ({ ...x, esc: true, msgs: [...x.msgs, { from: 'sys', text: `${POLICY.callEsc} dk yanıt yok · vardiya amirine yükseltildi`, at: Date.now() }] }));
      depo.Bus.send({ type: 'call', esc: true, k: c.k, l: c.l, machine: MACHINE, wc: ist.wc || null, by: ME, t0: c.t0, note: c.note, orderNo: o.no });
      void depo.Log.add('calls', { machine: MACHINE, wc: ist.wc || null, callId: String(c.t0), team: c.k, phase: 'esc' });
      bip('call');
      say(`${c.l} çağrısına ${POLICY.callEsc} dk yanıt yok · amire yükseltildi`, 'bell', 'stop');
    }, Math.max(500, c.t0 + POLICY.callEsc * 60e3 - Date.now())));
    return () => { sureler.forEach((t) => clearTimeout(t)); };
  }, [cagrilar.map((c) => `${String(c.t0)}:${String(c.stage)}:${c.esc ? '1' : '0'}`).join(',')]);

  /* vardiya özeti */
  const shiftStats = () => vardiyaOzeti(vardiyaHesabi(SL, Date.now(), ortam), {
    kisi: ME, istasyon: MACHINE, cevrim: o.cycle, olcumUygun: shiftRef.current.mOk, olcumRed: shiftRef.current.mNok,
    cagriSureleri: callLog.map((x) => x.ms), cagriAcik: cagrilar.length > 0, nedenAdi: (k) => nedenAdiYaz(k, nedenAdiOku),
    // 1190: TMI işindeyken ya da vardiyada hatalı girildiyse kutu "hatalı" der; TMI dışı istasyonda hurda kalır.
    ...(hataliTmi || (vardiyaSayilari.hatali ?? 0) > 0 ? { hatali: vardiyaSayilari.hatali } : {}),
  });
  const onHazirlikTalimati = useTalimatlar(ov === 'prepnext' && nextOrder ? tmiEmirId(nextOrder.pkg) : null, pv);
  const isSec = (i: number, sonra?: () => void) => isGecIste(i, () => { iseYaz(isler[i]!, () => ({ fresh: false })); sonra?.(); });
  const ertele = (g: Gorev) => { if (!g.key) return; snoozeYaz((s) => ({ ...s, [g.key!]: Date.now() + 600000 })); say('10 dakika sonra tekrar hatırlatılacak', 'clock', 'idle'); };
  const izinli = (a: GorevEylemi) => !YAZAN.has(a) || (uretir && (a !== 'call' || !pv));
  const planliGec = uretir ? (code: string) => undoable(`Planlı duruş · ${nedenAdiOku(code) || ''}`, 'stop', 'done', () => go('stopped', code)) : null;
  const pdSimdi = suankiDurus(MACHINE, simdi, ayarlar.planliDuruslar, tesis);
  const pdSonra = pdSimdi ? null : siradakiDurus(MACHINE, simdi, ayarlar.planliDuruslar, tesis, 30 * 60e3);

  const hz = useHazirlik(pv ? null : tmiEmirId(o.pkg), o.state);
  /* ekran parçaları */
  const uyarili = RL.warns.some((w) => w.t);
  const panelSimgesi = OT.simge;
  // 3338-4 a: planlamanın hazırlık tablosu terminalde çizilmez (Adım Durumu ve Hazırlık Takibi'nde durur); yalnız işi durduran eksik
  // maddeler sayacın üstünde tek uyarı satırıdır. Başlatmayı sunucu reddeder (2079-1 b).
  const hzSatirlari = hz.v && !pv ? hazirlikSatirlari(hz.v, tmiIsEmriId(o.pkg)) : null;
  // 4273: uyaran madde Uyarır dışındaki etkide başlatma kapısındadır.
  // Etki işin hazırlık cevabındandır (Hazırlık listesi de onu okur, 4960); yoksa terminal kuralları.
  const etkiOku = (x: HazirlikSatiri) => x.etki ?? maddeEtkisi(terminalKurallari, x.madde, x.uyarir ? 'gec' : 'durdur');
  const durduranlar = hzSatirlari ? hzSatirlari.filter((x) => x.hal === 'eksik' && etkiOku(x) !== 'gec') : [];
  // Kodda durduran madde Uyarır'a alınmışsa eksiği yine görünür (4213-2 Direkt geç satırı); kodda uyaran madde satır açmaz.
  const gevsetilenler = hzSatirlari ? hzSatirlari.filter((x) => x.hal === 'eksik' && etkiOku(x) === 'gec' && terminalGosterir(x.madde, 'gec')) : [];
  talimatOkunmadi.current = durduranlar.some((x) => x.madde === TALIMAT_OKUNDU_MADDESI);
  const talimatOnayla = async () => {
    const emir = tmiEmirId(o.pkg);
    const isEmri = tmiIsEmriId(o.pkg);
    if (emir === null || isEmri === null) throw new Error('Bu işin CORE emri yok; onay yazılamaz.');
    try { await depo.Server.tmiTalimatOkundu(emir, isEmri); } catch (h) { throw new Error(hataIletisi(h, 'Onay yazılamadı; yeniden deneyin.')); }
    const bekleyen = talimatBekleyen.current;
    talimatBekleyen.current = null;
    talimatOnaylandi.current = siraAnahtari(o);
    ovYaz(null);
    hz.yenile();
    say('Talimat onaylandı', 'check');
    actRef.current('start', bekleyen?.t, bekleyen?.warned ?? false);
  };
  const tamSayfaAc = () => { talimatBekleyen.current = null; ovYaz('talimattam'); };
  const talimatlaraGit = () => { ovYaz(null); ayrintiyiAc('tl'); };
  // 4320 D4: önceki üretimden notlar talimatların üstünde; önizlemede (salt okunur terminal) okunmaz.
  const dersEmri = pv ? null : tmiEmirId(o.pkg);
  const dersIsEmri = pv ? null : tmiIsEmriId(o.pkg);
  const talimatlar = b
    ? <YerelAdimlar key={'oniz:' + siraAnahtari(b)} adimlar={b.pkg && b.pkg.steps} />
    : (
      <>
        <Dugme className="tc-ay1-tl-tamsayfa" simge="expand" onClick={tamSayfaAc}>Tam sayfa</Dugme>
        {dersEmri !== null && dersIsEmri !== null && <EmirDersSeridi key={`ders:${String(dersIsEmri)}`} emirId={dersEmri} isEmriId={dersIsEmri} />}
        <TalimatListesi key={siraAnahtari(o)} t={tl} durum={o.state} kapali={!uretir} adimlar={o.pkg && o.pkg.steps} isEmriId={tmiIsEmriId(o.pkg)} onizleme={pv} />
      </>
    );
  const tlSayisi = zorunluEksikler(tlListe, acikGrup(o.state)).length;
  const sekmeler = isSekmeleri(o, !!Panel, OT.tab || OT.short, panelSimgesi, D, telefon, isler.filter((x) => !x.empty && x.state !== 'done').length);
  sekmeler.splice(Math.max(0, sekmeler.findIndex((x) => x.id === 'steps')), 0, { id: 'tl', l: tlSayisi ? `Talimatlar · ${String(tlSayisi)} eksik` : 'Talimatlar', simge: 'flag' });
  // 600 a: kalite istasyonunda sayaç, toplu giriş, numune şeridi ve takım kartı yerine gelen numunelerin ve lotun Kabul/Red'i.
  const kaliteIstasyonu = ist.t === 'kalite';
  // 3388 a: depo istasyonunda stok işleri sekmesi; seçilen iş üretim görünümünün yerine bütün alanı alır.
  const depoSekmeleri = ist.t === 'depo' && !pv ? <DepoSekmeleri secili={depoSekme} sec={depoSekmeYaz} kabulModu={kabulAdimi} /> : null;
  const depoIsi = depoSekmeleri && depoSekme !== 'toplama' ? <DepoIsi sekme={depoSekme} dar={dar} /> : null;
  const yuzenVar = yuzenBildirimVarMi({ onizleme: pv, depo: depoIsi !== null, uzak: away && gorunur });
  useEffect(() => { terminalde(yuzenVar); }, [yuzenVar, terminalde]);
  const takimKarti = kaliteIstasyonu ? null : <TakimKarti takimlar={RL.prod.tools} is={o} degisti={changeTool} kilitli={!uretir} />;
  const analiz = <Analiz c={SC} simdi={simdi} duruslar={durusPencereleri(MACHINE, SC.sh.s, SC.sh.e, ayarlar.planliDuruslar, tesis)} nedenAdiOku={nedenAdiOku} planliMi={planliMi} />;
  // Dar düzende resmi olmayan işin ölçüleri listelenir, ikisi de yoksa nedeni yazar. Resmin hangi işin olduğu üstünde durur.
  const resimIsi = b ?? o;
  const resimYok = (dar || (yanda && acilirSekme === null)) && !resimIsi.pkg?.files?.length;
  const olculerVar = !!resimIsi.pkg?.plan.length;
  const olculer = b
    ? <OlcuListesi plan={b.pkg ? b.pkg.plan : []} operatorOlcer={b.pkg ? b.pkg.plan.map((x) => x.id) : []} siradaki={[]} olcumler={{}} aletler={aletler} odak={null} saltOkunur yaz={() => undefined} bildir={olcumBildir} />
    : <OlcuListesi plan={o.pkg ? o.pkg.plan : []} operatorOlcer={opIds} siradaki={D.due.map((x) => x.id)} olcumler={o.meas || {}} aletler={aletler} odak={odak} not={telefon ? undefined : null}
      saltOkunur={pv} yaz={olcumYaz} bildir={olcumBildir} parcayiAyir={parcaAyrilir ? olculeniAyir : undefined} duzeltildi={olcuDuzeltildi} taslak={cizimTaslagi} />;
  const resim = (
    <>
      {dar && !resimIsi.empty ? <p className="tc-ay1-resim-isi"><b className="tc-ay1-mono">{resimIsi.no}</b><span>{resimIsi.op}</span></p> : null}
      {!olculerVar && ((dar && telefon) || resimYok)
        ? <p className="tc-ay1-bos-not" role="status"><Simge ad="ruler" /><b>{resimIsi.empty ? BOS_ISTASYON.t : 'Bu işin resmi ve ölçü planı yok'}</b>{resimIsi.empty ? <span>{BOS_ISTASYON.d}</span> : null}</p>
        : telefon || resimYok ? olculer
          : <div className="tc-ay1-resim"><Suspense fallback={null}><TeknikResim kontrol={onizResimKontrolu ?? resimKontrolu} besliCubuk ucBoyutElle={yanda && acilirSekme === null} /></Suspense></div>}
    </>
  );
  const panel = Panel ? <Panel key={siraAnahtari(o)} api={stApi} kurallar={RL} /> : null;
  // 3338-2 a: Adımlar yalnız rota adımlarıdır (statü ve yüzde); talimatlar kendi sekmesindedir.
  const adimlar = b
    ? <p className="tc-ay1-soluk">Rota adımları ekrandaki iş için gösterilir.</p>
    : pv || tmiEmirId(o.pkg) === null ? <p className="tc-ay1-soluk">Bu işin rota adımı yok.</p>
      : <EmrinAdimlari v={emrinAdimlari} hata={emrinAdimHatasi} isEmriId={tmiIsEmriId(o.pkg)} malzeme={{ emirId: tmiEmirId(o.pkg)!, urunKodu: o.pkg?.partNo || null, emirNo: o.no ?? null }} />;
  // 3126: rota şeridine dokununca Adımlar görünümü açılır ve liste ekrandaki işin adımına gelir.
  // 4240 D3: genişte rota satırı ve şeridi İş ayrıntısı penceresini Rota sekmesinde açar (i: rotası gösterilecek iş; yoksa ekrandaki).
  // Dar düzende Adımlar görünümü kalır.
  const rotaAc = (i?: number) => {
    if (yanda && i === undefined) { yanSec('steps'); return; }
    if (!dar) { rotaIsiYaz(i ?? ai); ayrintiSekmesiYaz('rota'); ovYaz('ayrinti'); return; }
    mvYaz('steps');
    const id = tmiIsEmriId(o.pkg);
    clearTimeout(rotaKaydirT.current);
    if (id !== null) rotaKaydirT.current = setTimeout(() => document.getElementById(adimCizgisiKimligi(id))?.scrollIntoView?.({ block: 'nearest' }), 0);
  };
  const onizBandi = b ? (
    <div className="tc-ay1-onizleme-bandi" role="status">
      <Simge ad="eye" boyut="k" /><span>Önizleme · {b.no} · teknik resim ve adımlar salt okunur</span>
      <Dugme onClick={() => bakilanYaz(null)}>Ekrandakine dön</Dugme>
    </div>
  ) : null;
  const sahaDevri = o.empty ? null : sahaDevriIletisi(o.pkg, { makine: seciliSmartesDisi[0] ?? calisilanMakineler(o.pkg)[0] ?? null, kisiId: kisi?.id ?? null });
  const bantlar = (
    <>
      {!o.empty ? <PlanBandi simdiki={pdSimdi} siradaki={pdSonra} simdi={simdi} nedenAdi={nedenAdiOku} durduruldu={o.state === 'stopped'} gec={planliGec} /> : null}
      {handover ? (
        <div className="tc-ay1-bant" data-durum="ayar">
          <Simge ad="alert" />
          <div><span className="tc-ay1-ust-yazi">{devirBasligi(handover)}{dar ? '' : ` · ${handover.by}`}</span><b>{handover.note}</b></div>
          <button type="button" className="tc-ay1-kapat" onClick={() => handoverYaz(null)} aria-label="Kapat"><Simge ad="x" boyut="k" /></button>
        </div>
      ) : null}
    </>
  );
  // 3126 Ek 2: sayacın üstünde tek uyarı (öncelik: emir beklemede, hazırlık, planlı duruş, not, vardiya notu, dolan kart); kalanı Bilgiler penceresinde.
  const planliDurus = o.empty ? null : pdSimdi || pdSonra;
  const etkinKart = o.kart ? kartlar.find((x) => x.id === o.kart) ?? null : null;
  const hedefDolu = hedefDoluMu(o);
  // "Şimdi" satırı işin bekleyen bütün görevlerini bilir: ilkini yazar, kalanı "+N" ile açılır (simdi.ts).
  const durdurulanMalzeme = [...durduranlar, ...gevsetilenler].some((x) => x.madde === 'malzeme');
  const eksikMalzeme = durdurulanMalzeme || baslatmaMalzeme.durum.hal !== 'eksik' ? null : baslatmaMalzeme.durum;
  const acikSinirDisi = kaliteIstasyonu || !o.pkg ? [] : acikSinirDisiOlculer({ ...o, olcuIzleri: olcuIzleriOku() });
  // Değer isteyen madde satırdan işaretlenemez, Talimatlar'da açılır.
  const [degerliMadde, dokunusluMadde] = [tlEksik.once.filter((x) => degerIster(x)), tlEksik.once.filter((x) => !degerIster(x))];
  const hamGorevler = simdiGorevleri(o, D, nextOrder, ilk, simdi, {
    sinirDisi: acikSinirDisi.map((x) => ({ id: x.id, ad: x.ad, deger: ondalikYazi(x.v), an: x.at })), ayrilir: parcaAyrilir,
    malzeme: eksikMalzeme === null ? null : { metin: baslatmaMalzemesiMetni(eksikMalzeme)! },
    malzemeIsleri: pv || isim.siradaki.hal !== 'var' ? null : isim.siradaki.isler, malzemeYetkisi: isim.siradaki.hal !== 'yetki-yok',
    talimat: uretir ? degerliMadde.length : 0, maddeler: uretir ? dokunusluMadde.map((x) => ({ id: String(x.id), ad: x.ad })) : [],
    hedefDolu, ertelendi: (k) => (snooze[k] ?? 0) > simdi,
  });
  const gorevler = tekilGorevler(hamGorevler.map((ham) => {
    const g = ham.tur === 'bitti' && !nextOrder && siradaki.bekleyen ? { ...ham, t: 'Sıradaki iş bekliyor', d: bekleyenIsMetni(siradaki.bekleyen), btn: null } : ham;
    const b = bekletmeGorevi(numuneYoluGorevi(g, numuneYolu), bekletmeKilitli ? bekletme : null)!;
    const e = eskiCizimGorevi(b, cizimEski);
    return e && e !== b ? { ...(e as unknown as Gorev), tone: tonAdi((e as { tone: string }).tone), icon: simgeSec((e as { icon: string }).icon) } : b;
  }));
  const task: Gorev | null = gorevler[0] ?? null;
  const numuneGorevi = (g: Gorev | null) => g?.act === 'measure' || g?.act === 'sample';
  const numuneSirada = gorevler.some(numuneGorevi);
  numuneSatirda.current = numuneGorevi(task) && !(kaliteIstasyonu && !pv) && !document.querySelector('body > .tc-perde');
  const uyarilar: TerminalUyarisi[] = [];
  if (bekletme && !gorevler.some((g) => g.key === 'beklet')) uyarilar.push({ anahtar: 'beklet', simge: 'clock', metin: `Emir beklemede · ${bekletme}`, ton: 'durakli' });
  if (bekleyenAdim !== null) uyarilar.push({ anahtar: 'sira', simge: 'clock', metin: `Önceki adım bitmedi · ${beklenenAdimMetni(bekleyenAdim)}`, ton: 'durakli' });
  // 4213-2, 4273: eksik maddelerin hiçbiri Durdurur değilse iş başlar (Gerekçeyle geç'te gerekçe sorulur); satır uyarı olur.
  const gecilebilir = durduranlar.every((x) => etkiOku(x) !== 'durdur');
  const adlar = (l: typeof durduranlar) => l.map((x) => HAZIRLIK_MADDE_BILGISI[x.madde].ad).join(', ');
  if (durduranlar.length > 0 && gecilebilir) uyarilar.push({ anahtar: 'hz', simge: 'alert', metin: `Eksik: ${adlar([...durduranlar, ...gevsetilenler])} · başlatırken gerekçe sorulur`, ton: 'durakli' });
  else if (durduranlar.length === 0 && gevsetilenler.length > 0) uyarilar.push({ anahtar: 'hz', simge: 'alert', metin: `Eksik: ${adlar(gevsetilenler)} · başlatma engellenmez`, ton: 'durakli' });
  else if (durduranlar.length > 0) uyarilar.push({ anahtar: 'hz', simge: 'x', metin: `Başlatılamaz · eksik: ${durduranlar.map((x) => HAZIRLIK_MADDE_BILGISI[x.madde].ad).join(', ')}`, ton: 'durdu' });
  const numuneMetni = numuneBildirimi(o);
  // 4051: bilgi görevi Şimdi yuvasında çizilmez, burada görünür; numune görevi numune bildiriminin yerine geçer (aynı bilgiyi iki kez yazmaz).
  for (const g of gorevler.filter(bildirimGorevi)) uyarilar.push({ anahtar: `gorev:${g.key ?? ''}`, simge: g.icon, metin: g.d ? `${g.t} · ${g.d}` : g.t, ton: g.key === 'pend' ? 'sirada' : 'ayar' });
  if (numuneMetni && !gorevler.some((g) => g.key === 'pend')) uyarilar.push({ anahtar: 'numune', simge: 'target', metin: numuneMetni, ton: 'sirada' });
  if (hazirlikUyarisi(o.pkg)) uyarilar.push({ anahtar: 'hazirlik', simge: 'alert', metin: hazirlikUyarisi(o.pkg)!, ton: 'ayar' });
  if (sahaDevri) uyarilar.push({ anahtar: 'saha', simge: 'user', metin: sahaDevri, ton: 'durakli' });
  if (planliDurus) {
    const ad = planliDurus.d.title || nedenAdiOku(planliDurus.d.reason) || 'Planlı duruş';
    uyarilar.push({ anahtar: 'plan', simge: 'clock', metin: pdSimdi ? `Şu an planlı duruş · ${ad}` : `Yaklaşan planlı duruş · ${ad}`, ton: pdSimdi ? 'durdu' : 'sirada' });
  }
  if (o.pkg && o.pkg.note) uyarilar.push({ anahtar: 'not', simge: 'alert', metin: o.pkg.note, ton: 'ayar' });
  if (handover) uyarilar.push({ anahtar: 'devir', simge: 'alert', metin: `${devirBasligi(handover)} · ${handover.note}`, ton: 'ayar' });
  if (etkinKart && kartDoldu(etkinKart)) uyarilar.push({ anahtar: 'kart', simge: 'tag', metin: `Malzeme kartı ${etkinKart.etiket} doldu · sıradaki kartı açın`, ton: 'durdu' });
  const bilgiSayisi = uyarilar.length + (o.kart ? 1 : 0) + etiketSayisi(o);
  // 4240 D5: Bilgiler penceresi İş ayrıntısı'nın Bildirimler sekmesidir; bütün açılışlar (yüzen bildirim, rıhtımdaki Bildirim, bilgi çipi,
  // durum şeridi, telefondaki iş satırı) oraya gelir.
  const bilgiAc = () => { if (yanda) { yanSec('bild'); return; } ayrintiSekmesiYaz('bildirim'); ovYaz('ayrinti'); };
  // 790: iki makineden azsa seçim yok, çalışan işte değişmez, ayrılmış makine kilitli.
  const makineler = ist.mcs.length >= 2 ? ist.mcs : [];
  const seciliMak = seciliSmartesDisi;
  const atananMak = (ayrim && ayrim.planMakinesi) || (o.pkg && o.pkg.mc);
  // 3126: üst şeritte çalışılan makine her zaman yazar: seçilen, yoksa son çalışılan, yoksa plan ataması, tek makinede o makine.
  // Makinesiz istasyonda kalem yok. 4693 öncesinde iki makinede açılmış işte ikisi de yazar.
  const calisilanlar = seciliMak.length ? [] : calisilanMakineler(o.pkg);
  const makineKilidi = (id: string): string | null => {
    const a = makineAyrimi(ayrimKilidi, id);
    return a ? ayrimAciklamasi(a, saatMetni) : smartesMk.includes(id) ? 'Bu makinede üretim SmartES’ten gelir; terminalden seçilemez.' : null;
  };
  // Seçildikten sonra kilitlenen makine ekranda yazmaya devam eder: planın makinesi yazsa operatör onun kilitlendiğini sanırdı.
  const kilitliSecim = o.state === 'running' ? null : seciliMakineler(acikSecim ?? [], ist.mcs).flatMap((id) => { const neden = makineKilidi(id); return neden === null ? [] : [{ id, neden }]; })[0] ?? null;
  const yerdekiMakine = kilitliSecim?.id ?? seciliMak[0] ?? calisilanlar[0] ?? (atananMak || (ist.mcs.length === 1 ? ist.mcs[0]!.id : null));
  // Adet yazılan pencerede işin kendisi yazar: yandaki tezgâhın işine yazıldığı kaydetmeden görülsün.
  const sayimYeri = [o.no, o.op, yerdekiMakine].filter(Boolean).join(' · ');
  const makineAdi = yerdekiMakine ? (makineBul(tesis, yerdekiMakine)?.name || '') : '';
  // Kutuda yer yoksa ad yazılmaz, uzun kod üç noktayla biter: ikisinin tamamı ipucundadır.
  const makineIpucu = [[yerdekiMakine, ...calisilanlar.slice(1)].filter(Boolean).join(', '), makineAdi].filter(Boolean).join(' · ');
  const makineIcerigi = (
    <>
      <span className="tc-ay1-ust-yazi"><Simge ad={yerdekiMakine ? 'cpu' : 'alert'} boyut="k" /><span className="tc-ay1-yer-etiket">Makine</span></span>
      <b title={makineIpucu || undefined}>{yerdekiMakine ? <span className="tc-ay1-yer-kod">{[yerdekiMakine, ...calisilanlar.slice(1)].join(', ')}</span> : <><span data-uzun="">Makine seçilmedi</span><span data-kisa="">Seçilmedi</span></>}{makineAdi && calisilanlar.length < 2 ? <small> · {makineAdi}</small> : null}</b>
    </>
  );
  // 3338-6 a: iki ya da daha çok makineli istasyonda kutu makine seçimini açar; kural makine seçicininkidir.
  const makineKalemi = !ist.mcs.length && !yerdekiMakine ? null : makineler.length
    ? <button type="button" className="tc-ay1-yer" data-uyari={yerdekiMakine ? undefined : ''} title="Makine · dokununca seçilir" onClick={() => ovYaz('yer')}>{makineIcerigi}</button>
    : <span className="tc-ay1-yer" data-uyari={yerdekiMakine ? undefined : ''} title="Makine">{makineIcerigi}</span>;
  const makEngel = pv ? 'Önizlemede makine seçilmez' : o.empty ? 'Açık iş yok' : !yetkiVar('prod.run') ? 'Bu rol makine seçemez'
    : makineSecimiGorunur(makineler, o.state) ? null : 'Çalışan işte makine değişmez; başka makine için önce durdur';
  const emirdekiler = emirdeSeciliMakineler(o.pkg);
  const makineSecilebilir = makineler.some((m) => makineKilidi(m.id) === null);
  // Makinesi belli olmayan iş çok makineli istasyonda sorulmadan başlamaz. İnsanlı işte ve seçilecek makine kalmayınca karar sunucunundur.
  const makineSorulur = uretir && !yerdekiMakine && !MAKINESIZ_TURLER.has(isTuru(o.pkg)) && makineSecilebilir;
  const baslamamis = uretir && !o.empty && !smartesIs && !bekletmeKilitli && (o.state === 'queued' || o.state === 'setup');
  const baslayacakYazar = baslamamis && (!!yerdekiMakine || makineSorulur);
  const secilecekMakine = (m: (typeof makineler)[number]): SecilecekMakine => {
    const kilit = makineKilidi(m.id);
    return { id: m.id, ad: m.name, secili: seciliMak.includes(m.id), plan: m.id === atananMak, emirDisi: emirdekiler !== null && !emirdekiler.includes(m.id), kilit };
  };
  // Emirde seçilenler önde durur; ötekiler seçilebilir, başlatırken kurala göre gerekçe sorulur.
  const secilecekMakineler = makineler.map(secilecekMakine).sort((a, b) => Number(a.emirDisi) - Number(b.emirDisi));
  const sayiyiYaz = (v: number) => undoable(`Sayaç güncellendi · ${sayi(v)}`, 'check', 'run', () => patch({ good: v }));
  const iyiArti = () => { const fazla = girenUyarisi({ tur: 'arti' }); shiftRef.current.good++; undoable(kabulAdimi ? `Kabul +1 · ${sayi(o.good + 1)}` : `${sayimArtiIletisi(opT, sayi(o.good + 1))}${fazla === null ? '' : ` · ${fazla}`}`, 'plus', fazla === null ? 'run' : 'hazard', () => patch({ good: o.good + 1 })); };
  const parcaYok = hedefiSifirMi(o);
  const doluBitir = parcaYok ? PARCA_YOK_BITIR : HEDEF_DOLDU_BITIR;
  // 4695: iş sürerken hedef dolunca İyi +1'in yerine "Hedef doldu, işi bitir" gelir. Kural izin veriyorsa fazla sayım küçük tuşta kalır,
  // Durdurur'da çizilmez. SmartES sayımlı işte sayı terminalden girilmez, kabul adımının bitişi
  // kendi penceresindedir, depoda adet hedefi toplama listesidir; onlarda düzen değişmez.
  const bitirmeyeYonlendir = o.state === 'running' && uretir && hedefDolu && !kabulAdimi && opT !== 'depo' && !smartesIs && !smartesSayimi(o) && eylemGorunur('durum', opT, yetkiVar, pv);
  const asimSonrasi = o.good + asimEki(asim.giris).iyi;
  const tuslar: SayimTusu[] = [];
  // 1046 a: geniş düzende sayım tuşları üstte iki büyük tuş, düzeltme (−1) tuşları altlarında tek kısa sıra; sıra bu dizinin sırasıdır.
  const eylemVar = (e: EylemKimligi) => eylemGorunur(e, opT, yetkiVar, pv);
  if (eylemVar('sayim-arti')) tuslar.push({ etiket: bitirmeyeYonlendir ? FAZLA_ARTI : kabulAdimi ? 'Kabul +1' : sayimArtiEtiketi(opT), simge: 'plus', ton: 'iyi', kapali: iyiArtiKapali || (hedefKipi === 'durdur' && hedefDolu), bas: () => { if (!sayimOk('prod.run', iyiArtiNedeni(1))) return; if (asimSor({ tur: 'arti' })) return; iyiArti(); } });
  if (eylemVar('hatali')) tuslar.push(hataliTmi ? { etiket: 'Hatalı', simge: 'trash', ton: 'hurda', kapali: kapali || hataliGidiyor, bas: addScrap } : { etiket: 'Hurda +1', simge: 'trash', ton: 'hurda', kapali, bas: addScrap });
  if (eylemVar('sayim-eksi')) tuslar.push({ etiket: kabulAdimi ? 'Kabul −1' : sayimEksiEtiketi(opT), simge: 'minus', ton: 'duz', aria: sayimEksiAria(opT), kapali: iyiKapali || o.good <= 0, bas: () => { if (iyiSayimOk('prod.fix')) undoable(kabulAdimi ? `Kabul −1 · ${sayi(o.good - 1)}` : sayimEksiIletisi(opT, sayi(o.good - 1)), 'minus', 'idle', () => patch({ good: o.good - 1 })); } });
  // 4637 D2: TMI Hatalı işte hatalı sayısı TMI'nindir; yerel "Hurda −1" onu düşürmez, aynı sayıya iki ad olmasın diye çizilmez.
  // 4637 D6b: orada "Hatalı −1" son hatalı kaydını geri alır; kalite karar verdiyse, süre geçtiyse ya da kolda iş başladıysa kapalıdır.
  if (eylemVar('sayim-eksi') && hataliTmi) {
    const k = hataliAdayi?.kayit ?? null;
    const acik = k !== null && hataliAdayi?.engel === null && (hataliAdayi.bitis === null || Date.parse(hataliAdayi.bitis) > simdi);
    const neden = k === null ? 'geri alınacak hatalı kaydı yok' : acik ? k.hurdaNedeni.ad : 'kaliteden düzeltilir';
    tuslar.push({
      etiket: 'Hatalı −1', simge: 'minus', ton: 'hurda', aria: `Hatalı eksi bir, ${neden}`, kapali: kapali || hataliGidiyor || !acik,
      ...(k === null ? {} : { alt: acik ? k.hurdaNedeni.ad : 'Kaliteden düzeltilir' }), bas: hataliGeriAl,
    });
  }
  if (eylemVar('sayim-eksi') && !hataliTmi) tuslar.push({ etiket: 'Hurda −1', simge: 'minus', ton: 'hurda', aria: 'Hurda eksi bir', kapali: kapali || o.scrap <= 0, bas: () => { if (sayimOk('prod.fix')) undoable(`Hurda −1 · toplam ${sayi(o.scrap - 1)}`, 'minus', 'idle', () => patch({ scrap: o.scrap - 1 })); } });
  // 702: toplu giriş ekranda yer kaplamasın diye tuştan açılan pencerededir.
  if (eylemVar('toplu')) tuslar.push({ etiket: 'Toplu giriş', simge: 'layers', ton: 'duz', kapali, bas: () => ovYaz('toplu') });
  const sonDurus = segs.slice().reverse().find((x) => x.s === 'stopped' && x.n);
  const oz = durumOzeti(o, bekletme, o.state === 'stopped' && sonDurus?.n ? nedenAdiOku(sonDurus.n) ?? sonDurus.n : null);
  const bkPencere = <BekleyenPenceresi acik={bkAcik} kapat={() => bkAcikYaz(false)} liste={bekleyen.liste} kopuk={bekleyen.kopuk} coz={bekleyenCoz} />;
  const bkSayi = bekleyenSayilari(bekleyen.liste);
  // 4052 a, 4564 a: sayı paneli; altında iki tüp (Giren, Çıkan), boş işte ve önizlemede çizilmez.
  // 4637 (08:28Z): vardiya hedefi iş bu vardiyada başlayınca kalan vardiyadan ve çevrimden hesaplanır (ortak uretimHedefi); başlangıç ve
  // o andaki iyi sayı kayıttan okunur: her cihazda ve yenilemeden sonra aynıdır.
  const hedefSetup = (o.pkg as { setup?: unknown } | undefined)?.setup;
  const kayitOkundu = SL.ok && SL.sh.s === vardiya.s;
  const kayittakiBas = kayitOkundu ? vardiyaBasiKayittan(SL, { no: o.no, pkgId: o.pkg?.id ?? null, good: o.good }, vardiya.s) : null;
  const sunucuBasi = vardiyaSayilari.is;
  const vardiyaBasi = tmiAdimi === null || sunucuBasi === null ? kayittakiBas : sunucuBasi === undefined ? null : { at: Date.parse(sunucuBasi.baslama), good: sunucuBasi.iyi };
  const vHedef = pv ? null : vardiyaHedefiSatiri({
    vardiya, is: { ...o, setup: typeof hedefSetup === 'number' ? hedefSetup : null },
    baslangic: vardiyaBasi, an: simdi, since, kayitOkundu: kayitOkundu && (tmiAdimi === null || sunucuBasi === null),
  });
  const fazlaTusu = bitirmeyeYonlendir && hedefKipi !== 'durdur' ? tuslar.find((t) => t.simge === 'plus') ?? null : null;
  // Telefonda fazla sayım tuşu alttaki tek tuş çubuğundadır; Düzelt'te tekrarlanmaz.
  const duzeltTuslari: SayimTusu[] = [...(fazlaTusu && !dar ? [{ ...fazlaTusu, ton: 'duz' as const }] : []), ...tuslar.filter((t) => t.simge === 'minus' || t.simge === 'layers')];
  // 4637 D5c (F2), 4698: telefonda Düzelt (İyi −1, Toplu giriş) sayım kartının altında, ince tüplerin ardında; alttaki eylem çubuğunun arkasında kalmaz.
  const darDuzelt = dar && uretir && !o.empty && duzeltTuslari.length ? <SayimTuslari tuslar={duzeltTuslari} etiket="Düzelt" /> : null;
  // İş yokken telefonda sayılacak bir şey yoktur; uydurma 0 ve kapalı düzeltme tuşları çizilmez.
  const sayiPaneli = dar && o.empty ? null : (
      <SayiPaneli is={o} ust={vHedef === null ? null : (
        <p className="tc-ay1-vardiya-hedefi" role="status" data-geride={vHedef.geride ? '' : undefined}>
          <Simge ad="flag" boyut="k" /><span>{vHedef.metin}</span>
        </p>
      )} etiket={kabulAdimi ? 'Kabul' : OT.cnt} birim={kabulAdimi ? 'adet' : OT.unit} cevrim={cevrim} {...(hataliSayisi === undefined ? {} : { hatali: hataliSayisi })} duzelt={eylemVar('sayim-duzelt') ? () => { if (iyiSayimOk('prod.fix')) ovYaz('num'); } : null} />
  );
  // Telefonda sayı paneli iş kartının içindedir; Geri al Düzelt satırının yerine çizilir, akışta yer tutmaz (işin üstünü örtmez).
  const sayiAlani = (
    <div className="tc-sp-alan">
      {dar ? null : sayiPaneli}
      {darDuzelt ? <div className="tc-ay1-duzelt-yuva">{tusGeriAl ? <GeriAlIletisi metin={tusGeriAl.metin} yap={tusGeriAl.yap} /> : null}{darDuzelt}</div> : null}
    </div>
  );
  // 4637 F2: genişte sağ sütun: üstte sayım tuşları (İyi +1 en büyük, Hatalı ikinci), altında "Düzelt" grubu (−1 tuşları ve Toplu
  // giriş, +1'lerden ayrı), en altta durum düğmeleri. Tuş sırası ve izinleri `tuslar` dizisinindir.
  const anaTuslar = tuslar.filter((t) => t.simge === 'plus' || t.simge === 'trash');
  // 4637 F2 a: duraklamış ya da durmuş işte sayım tuşlarının yerinde büyük "Devam et" (durumun ana düğmesiyle aynı eylem, aynı izinler).
  const devamDugmesi = !uretir || smartesIs || !eylemVar('durum') || (o.state !== 'paused' && o.state !== 'stopped') ? null
    : sabitDugmeler(o.state, bekletmeKilitli).find((d) => d.eylem === 'resume' || d.eylem === 'restart') ?? null;
  // 4695: eksik adetle bitirilmiş işte de aynı yerde "Devam et"; alttaki "Sıradaki İş" değişmez.
  const eksikBitti = uretir && !smartesIs && eylemVar('durum') && !kabulAdimi && eksikBittiMi(o, hedefteHatali);
  const devamTusu = eksikBitti ? <DevamTusu etiket={DEVAM_ET} simge="play" kapali={bekletmeKilitli || yenidenAciliyor} bas={() => act('yeniden-ac')} /> : devamDugmesi === null ? null : (
    <DevamTusu etiket={devamDugmesi.eylem === 'resume' ? 'Devam et' : 'Yeniden başlat'} simge={devamDugmesi.eylem === 'resume' ? 'play' : 'rotate'}
      kapali={!!o.empty || !!devamDugmesi.kapali} bas={() => act(devamDugmesi.eylem)} />
  );
  const sayac = (
    <>
    <div className="tc-ay1-sayac">
      {sayiAlani}
      {/* 693: telefonda İyi +1 ve Hurda +1 alttaki eylem çubuğunda; düzeltme tuşları sayım kartındadır (darDuzelt). */}
      {dar && uretir ? null : <SayimTuslari tuslar={tuslar} />}
    </div>
    {/* 4152, 4485: kabul notu, bekleyen işlem çipi ve SmartES iletisi bildirimlerdedir. */}
    </>
  );
  const toplu = eylemVar('toplu') ? (
    <TopluGiris key={taslakAnahtari} taslak={{ oku: () => taslakOku('toplu'), yaz: (t) => taslakYaz('toplu', t) }} kalan={hedefKipi !== 'durdur' || (o.target <= 0 && !parcaYok) ? null : o.target - o.good} oneri={o.target > 0 ? o.target - o.good : null} kapali={kapali} nedenler={hataliTmi ? hataliNedenleri(ayarlar.hurdaNedenleri, o.pkg) : ayarlar.hurdaNedenleri} hurdaEtiketi={hataliTmi ? 'Hatalı' : 'Hurda'}
      uyari={(g) => {
        const fazla = hedefKipi === 'gec' && g.saglam > 0 ? fazlaMetni(o.good + g.saglam, o.target, o.target > 0 || parcaYok) : null;
        const giren = girenUyarisi({ tur: 'toplu', g: { ...g, neden: null } });
        if (fazla !== null || giren !== null) return [fazla, giren, 'Doğruysa yeniden kaydedin.'].filter((m) => m !== null).join(' ');
        return topluGirisBuyukMu(g, { hedef: o.target, sayilan: o.good + o.scrap }) ? `Büyük giriş: ${sayi(g.saglam + g.hurda)} adet${o.target > 0 ? `, işin hedefi ${sayi(o.target)}` : ''}. Doğruysa yeniden kaydedin.` : null;
      }}
      kaydet={(g) => { const tamam = topluKaydet(g); if (tamam) ovYaz(null); return tamam; }} />
  ) : null;
  const kaliteSayimi: KaliteSayimi = {
    iyi: o.good, kalan: sayilmamisAdet(o, hedefteHatali), hatali: hataliSayisi === undefined ? o.scrap : hataliSayisi,
    hataliAdi: hataliTmi ? 'Hatalı' : 'Hurda', ayrilan: (hataliSayisi ?? 0) + o.scrap, ayrilanYolda: gonderilenHatali > 0, kapali: iyiKapaliNedeni,
    yaz: !eylemVar('toplu') ? null : (adet, kimlik) => topluKaydet({ saglam: adet, hurda: 0, neden: null, ...(kimlik === undefined ? {} : { kimlik }) }),
    hataliAyir: !eylemVar('hatali') || kapali || hataliGidiyor ? null : addScrap,
    duzelt: !eylemVar('sayim-duzelt') || iyiKapali || o.good === 0 ? null : () => { if (iyiSayimOk('prod.fix')) ovYaz('num'); },
  };
  const kaliteGorunumu = kaliteIstasyonu && !pv ? (
    <KaliteGorunumu sayim={kaliteSayimi} istasyon={MACHINE} is={o} izinli={yetkiVar('q.decide')} olcebilir={yetkiVar('q.meas')} okut={pv ? null : kartiKameraylaOkut} soyle={(m, t) => say(m, t === 'ok' ? 'check' : 'alert', t === 'ok' ? 'run' : 'stop')} />
  ) : null;
  // 4637 D5 Arayüz: genişte büyük Devam et tuş sütunundayken Şimdi yuvası aynı düğmeyi tekrarlamaz; yalnız durumu yazar.
  const gorevYap = (a: GorevEylemi, g: Gorev) => { if (a !== 'madde') gorevlerAcikYaz(false); act(a, g); };
  // Hedef dolunca Bitir büyük tuştadır, satır yalnız durumu yazar.
  const dugmesiz = (g: Gorev, mobil: boolean): Gorev => ((!mobil && devamDugmesi !== null && g.act === devamDugmesi.eylem) || (bitirmeyeYonlendir && g.act === 'finish') ? { ...g, act: null, btn: null } : g);
  // Bekleyişler bildirimdedir; satırda ve "+N" listesinde yapılacak görevler durur.
  const satirGorevleri = (mobil: boolean) => {
    // Şerit varken malzeme işi yalnız şerittedir; aynı iş iki yerde çıkmaz.
    const l = gorevler.filter((g) => !g.quiet && !(akisVar && g.act === 'malzeme') && !(smartesIs && typeof g.act === 'string' && URETIM_EYLEMLERI.includes(g.act)));
    if (akisVar) return l.filter((g) => g.act !== 'start');
    // Başlat zaten büyük tuştur; telefonda satırda yalnız başka yapılacak yoksa yazar.
    return mobil && l.length === 1 ? l : l.filter((g) => !(o.state === 'queued' && g.act === 'start'));
  };
  // İş akışı: şerit yalnız görünüm değiştirir ya da onay penceresini açar. Emrin olmadığı işte, kalite istasyonunda ve önizleme kipinde yoktur.
  const akisVar = !o.empty && !pv && depoIsi === null && kaliteGorunumu === null && tmiEmirId(o.pkg) !== null;
  const acikGorunum = dar ? mv : yanda ? yanSecilen : acilirSekme;
  const acikAdim: AkisAdimKimligi | null = acikGorunum === 'malz' ? 'al' : acikGorunum === 'gonder' ? 'et' : acikGorunum === 'tl' && b === null ? 'hazirlik' : null;
  // Okunamayan talimat boş listeyle gelir; kaydedilemeyen işaretin hatası listeyi boşaltmaz.
  const talimatOkunamadi = depo.status().mode !== 'server' || (tl.hata !== null && tlListe.length === 0);
  const uretimAcik = uretir && !smartesIs && !bekletmeKilitli;
  const akisBas = (id: AkisAdimKimligi) => {
    if (id === 'al') {
      // Alınacak tek teslim varsa doğrudan onayı sorulur; birden çoksa hangisi olduğu Malzeme'de seçilir.
      const alinacak = isim.siradaki.hal === 'var' ? isim.siradaki.isler.filter((x) => x.eylem === 'al' || x.eylem === 'cek') : [];
      if (alinacak.length === 1 && alinacak[0]!.n === 1) isim.yap(alinacak[0]!.eylem); else ayrintiyiAc('malz');
      return;
    }
    if (id === 'et') { ayrintiyiAc('gonder'); return; }
    // Şerit ekrandaki işindir: başka işin önizlemesi açık kalırsa onun talimatı okunur ya da başlatılacak iş karışır.
    bakilanYaz(null);
    if (id === 'hazirlik') { ayrintiyiAc('tl'); return; }
    acilirSekmeYaz(null);
    if (dar) mvYaz('prod'); else yanSecimYaz(null);
    if (uretimAcik && (o.state === 'queued' || o.state === 'setup')) baslaIsigiYaz(Date.now());
  };
  const akisSeridi = !akisVar ? (listeOkundu || pv || depoIsi !== null || !MACHINE || kaliteIstasyonu ? null : <IsAkisiYeri />) : (
    <IsAkisi istasyon={MACHINE} emirId={tmiEmirId(o.pkg)} opNo={tmiOpNo(o.pkg)} urunKodu={o.pkg?.partNo || null} isNo={o.no} durum={o.state} iyi={o.good} hedef={o.target} uretimAcik={uretimAcik}
      hazirlik={talimatOkunamadi ? { hal: 'okunamadi' } : tl.liste === null ? { hal: 'okunuyor' } : { hal: 'okundu', eksik: tlEksik.once.length + (hedefDolu ? tlEksik.son.length : 0) }}
      acik={acikAdim} bas={akisBas} />
  );
  // 566: numune planı paketten (Hazırlık), ilerleme terminalin ölçümleri, kontrol takvimi ve kalitedeki numuneden.
  const seritGirdisi = o.pkg ? {
      kurallar: numunePlani(o.pkg).map((r) => ({
        id: r.id, etiket: numuneEtiketi(r), olcen: (r.who && r.who.length ? r.who : ['q' as const]).map((w) => OLCENLER[w].l).join('→'),
        ilk: r.when === 'first', olculer: numuneOlculeri(o.pkg!, r).map((b) => b.id), aralik: numuneAraligi(r, o, simdi),
      })),
      meas: o.meas || {}, bekleyen: o.pendingReq ? o.pendingItems || [] : [], zamani: D.due.map((b) => b.id),
      siradaki: D.next ? { olcu: D.next.b.id, v: D.next.v, u: D.next.u } : null, ilkKarar: ilkKarari,
    } : null;
  // 1999 a: genişte Resim sağ sütunun sekmesidir; alttaki tekrarı çizilmez.
  // 3338-4 a, 4485: başlamamış işte zorunlu "Başlamadan önce" eksiği bildirimlerde yazar; dokununca Talimatlar açılır.
  const tlNotu = !pv && uretir && (o.state === 'queued' || o.state === 'setup') && tlEksik.once.length > 0;
  const smartesSeridi = smartesIs && !o.empty;
  const erkenBirakti = (e: string) => { say(`${e} için 1,2 sn basılı tut`, 'alert', 'hold'); };
  const durumDugmeleri = (mobil: boolean) => (eylemVar('durum') ? (<>
    {/* 4160: darda üç yuva da (Bitir dahil) alttaki sabit çubuktadır; kaydırılan sayfada düğme grubu yalnız çubuk yokken çizilir. */}
    {mobil && uretir && !kaliteGorunumu ? null : (
      <DurumDugmeleri durum={o.state} pasif={!!o.empty || smartesIs} beklemede={bekletmeKilitli} erken={erkenBirakti} eylem={(d) => act(d.eylem)} />
    )}
    {mobil || !baslayacakYazar ? null : <BaslayacakMakine makine={yerdekiMakine} kilitli={kilitliSecim !== null} />}
    {mobil || !bekletmeNedeni ? null : <p className="tc-ay1-bekletme-notu" role="status"><Simge ad="pause" boyut="k" /><span>{bekletmeNedeni}</span></p>}
  </>) : !pv ? <p className="tc-ay1-soluk tc-ay1-izin">Bu rol üretim kaydı yapamaz</p> : null);
  // 702: Şimdi kartı ve numune şeridi tek şeritte (şerit görevin başlığının altında); ikisi de yoksa şerit çizilmez.
  // 1999 a: genişte sıradaki işin "İşi başlat" görevi alttaki ana düğmenin tekrarıdır; çizilmez.
  // 4399: tezgâha bağlı makinede Şimdi satırının altında tezgâh şeridi; eşlenmemiş makinede ve önizlemede çizilmez.
  // 4399: tezgâhın saydığı fark terminalin toplu sağlam girişiyle yazılır (sayaç, izin, ilk parça kuralı ve geri al terminalindir).
  // Kuyrukta bekleyen sayım farktan düşer, yerel sayı geri alınınca düğme döner (Risk k1: bağlantı kopukken çift sayım yok).
  // Terminal fazla saymışsa yetkili "N düş" ile sayım düzeltmesi yazar; operatör "Amir düzeltir" görür.
  // Makine verisiyle durmuş, nedeni girilmemiş iş (son duruş diliminde neden yok): şeritteki Onayla nedeni bu duruşa yazar (noteStop).
  const sonDilim = segs.length ? segs[segs.length - 1] : undefined;
  const nedensizDurdu = o.state === 'stopped' && sonDilim?.s === 'stopped' && !sonDilim.n;
  const tezgahSeridi = pv ? null : (
    <TezgahSeridi makineKodu={seciliMakineler(mcSel, ist.mcs)[0] ?? curMc()} isEmriId={tmiIsEmriId(o.pkg)} emirsizBildir={smartesEmirsizYaz} baskaBildir={smartesBaskaYaz}
      bekleyenAdet={kuyruktakiSayim(bekleyen.kuyruk, o.pkg?.id ?? null)} yerelAdet={o.good + o.scrap}
      iyiYaz={(adet) => topluKaydet({ saglam: adet, hurda: 0, neden: null })}
      iyiDus={(adet) => {
        // N düş (4396 "N düş" kartı a): terminalin İyi −1 düzeltmesinin N katı; izin prod.fix, geri al terminalin. Kabul adımında yok.
        const ret = iyiDusReddi({ kabulAdimi, iyi: o.good, adet });
        if (ret !== null) { bip('nok'); say(ret, 'alert', 'idle'); return false; }
        if (!iyiSayimOk('prod.fix')) return false;
        undoable(`${sayimAdi(opT)} −${String(adet)} · ${sayi(o.good - adet)}`, 'minus', 'idle', () => patch({ good: o.good - adet }));
        return true;
      }}
      duzeltebilir={yetkiVar('prod.fix')}
      durusSorusu={{
        // 4398: tezgâh durunca neden şeritte sorulur. SmartES'ten üretilen işte sorulmaz (duruş CORE'a SmartES'ten yazılır, Risk k1).
        sorulur: durusSorulur({ uretir, smartesIs, durum: o.state, nedensizDurdu }),
        oneri: (alarmli) => {
          const kod = durusOnerisi(reasonSuggest(), alarmli);
          return kod === null ? null : { kod, ad: nedenAdiOku(kod) || kod };
        },
        onayla: (kod, ad) => {
          if (!ok('prod.run')) return false;
          if (o.state === 'stopped') noteStop(kod);
          else undoable(`Duruş kaydedildi · ${ad}`, 'stop', 'stop', () => go('stopped', kod));
          return true;
        },
        degistir: () => ovYaz('reason'),
        // D2: terminal durmuşken tezgâh çalışıyorsa Sürdür, terminalin Yeniden Başlat yoludur (izin, kişi kartı, ilk parça uyarısı onun).
        ...(o.state === 'stopped' && uretir && !smartesIs ? { surdur: () => { act('restart'); } } : null),
        // D2: soru 15 dk cevapsız kalırsa istasyon tabletinden bir kez vardiya amiri çağrılır; kurum otomatik çağrıyı kapattıysa,
        // açık çağrı varsa ya da bu duruş için çağrı açıldıysa (yenilemeden sonra da) açılmaz.
        cagir: (anahtar, dk) => {
          const acilmislar = [tezgahCagrisi.current, yerel.oku<string>(`tezgahCagrisi:${MACHINE}`)];
          if (!tezgahCagrisiAcilir({ onizleme: pv, otomatik: POLICY.autoCall, acikCagri: cagrilar.length > 0, tablet: istasyonTableti(), anahtar, acilmislar })) return;
          const amir = CAGRI_EKIPLERI.find((c) => c.k === 'amir');
          if (!amir) return;
          tezgahCagrisi.current = anahtar;
          yerel.yaz(`tezgahCagrisi:${MACHINE}`, anahtar);
          startCall(amir, `Otomatik · Tezgâh ${String(dk)} dk duruyor, neden girilmedi`);
        },
      }} />
  );
  // Şimdi yalnız yapılacak bir şey varken çizilir; "üretim sürüyor" kartın durumunda zaten yazar.
  const simdiSeridi = (mobil: boolean) => {
    // 4152, 4485: numune planı genişte de darda da bildirimlerdedir (genisBildirimler); Şimdi yuvası yalnız görevi taşır.
    // 3760: SmartES'ten üretilen işte başlat, bitir gibi görevler terminalden yapılamaz; Şimdi yuvasında düğme olarak çıkmaz.
    const l = satirGorevleri(mobil);
    if (l.length === 0) return null;
    return (
      <div className="tc-ay1-simdi">
        <GorevKarti gorev={dugmesiz(l[0]!, mobil)} izinli={izinli} ertele={ertele} eylem={gorevYap} kalan={l.length - 1} kalaniAc={() => gorevlerAcikYaz(true)} />
      </div>
    );
  };
  // 4152: genişte sayacın çevresindeki bütün uyarılar (bekleyen işlemler, talimat eksiği, numune planı, SmartES, kabul notu)
  // yüzen bildirimlerde ve Bilgiler penceresindedir; sol sütun uyarı gelip gidince uzamaz, kaymaz.
  const kabulNotu = kabulAdimi ? kabulNotuMetni(o.good, kabulYazilan, o.target) : null;
  const anlik = gecerliIletiler(tekilIletiler(yerindeIletiler.kayitlar).map((g) => anlikIleti(g, yerindeIletiler.kaldir)));
  const genisBildirimler: TerminalUyarisi[] = o.empty ? [...anlik, ...emirsizBildirimi, ...uyarilar] : [
    ...emirsizBildirimi,
    ...anlik,
    ...[bekleyenBildirimi(bekleyen.liste, bekleyen.kopuk, () => bkAcikYaz(true))].filter((x): x is TerminalUyarisi => x !== null),
    ...uyarilar,
    ...(tlNotu && !gorevler.some((g) => g.act === 'madde' || g.act === 'talimat') ? [{ anahtar: 'talimat', simge: 'alert' as const, metin: `${String(tlEksik.once.length)} zorunlu madde eksik`, ton: 'ayar' as const, ac: talimatlaraGit }] : []),
    ...(seritGirdisi && !kaliteGorunumu && !o.pendingReq ? numuneBildirimleri(seritGirdisi).map((u) => (numuneSirada && u.ton === 'ayar' ? { ...u, satirda: true } : u)) : []),
    ...(smartesSeridi ? [{ anahtar: 'smartes', simge: 'laptop' as const, metin: smartesCalismaYazisi ?? SMARTES_URETIM_ILETISI, ton: 'sirada' as const, acilir: true }]
      : smartesCalismaYazisi !== null ? [{ anahtar: 'smartes', simge: 'laptop' as const, metin: smartesCalismaYazisi, ton: 'ayar' as const }]
      : smartesSayimi(o) ? [{ anahtar: 'smartes', simge: 'laptop' as const, metin: SMARTES_SAYIM_ILETISI, ton: 'sirada' as const, acilir: true }] : []),
    ...(kabulNotu ? [{ anahtar: 'kabul', simge: kabulNotu.uyari ? 'alert' as const : 'check' as const, metin: kabulNotu.metin, ton: kabulNotu.uyari ? 'ayar' as const : 'sirada' as const, acilir: true }] : []),
  ];
  // 4240 D5: Bildirimler sekmesinin tablosu (kural pencereBildirimleri'nde).
  // 4696: telefonda bekleyen kayıt üst çubuktaki makine kutusunda yazar ve listededir; ayrıca yüzmez.
  const darBildirimler = genisBildirimler.filter((u) => u.anahtar !== 'bekleyen').map((u) => ({ ...u, metin: kisaIletiler.current.get(u.metin) ?? u.metin }));
  // 4870: iletinin her görünümde tek yeri üst çubuktur; iş adı, sayı ve iş düğmeleri örtülmez. Geri al Düzelt'in yerindedir; telefonun öteki
  // görünümlerinde şimdiki iş çubuğunun üstündedir, kalite görünümünde yüzen karttadır.
  const geriAlTusta = dar && mv !== 'prod' ? !o.empty : !kaliteGorunumu && (!dar || darDuzelt !== null);
  const yuzen = !yuzenVar ? null : (
    <YuzenBildirimler liste={(dar ? darBildirimler : genisBildirimler).map((u) => ({ ...u, telefonMetni: telefonIletileri.current.get(u.metin) }))} is={o.empty ? '' : siraAnahtari(o)} ac={bilgiAc} yuva={bildirimYuvasi}
      geriAlTusta={geriAlTusta} gizli={dar && mv === 'bild'} />
  );
  const bildirimSatirlari = pencereBildirimleri(genisBildirimler.filter((u) => !sonucIletileri.current.has(u.metin)),
    bekletme ? { anahtar: 'beklet', simge: 'pause', metin: `Emir beklemede · ${bekletme}`, ton: 'durakli' } : null);
  const bildirdiklerim = useBildirdiklerim({
    istasyon: MACHINE, emirId: tmiEmirId(o.pkg), isEmriId: tmiIsEmriId(o.pkg), vardiyaBasi: vardiya.s, hataliSayisi: o.scrap + (hataliSayisi ?? 0), kapali: pv,
    duyur: (ileti) => { sonucIletileri.current.add(ileti); say(ileti, 'bell', 'idle'); },
  });
  const bildirimSayisi = bildirimAdedi(bildirimSatirlari) + bildirdiklerim.yeni.length;
  // İşler düğmesinin sayısı telefonda, tablette ve genişte aynıdır: istasyonun bitmemiş işleri; tek iş varken yazmaz.
  const acikIsler = isler.filter((x) => !x.empty && x.state !== 'done').length;
  const isRozeti = acikIsler > 1 ? acikIsler : 0;
  const bildirimEki = (
    <>
      {bantlar}
      <EtkinKart is={o} kartlar={kartlar} />
      <IsEtiketleri is={o} />
      {pv ? null : (
        <span className="tc-ay1-cip-satiri">
          <MalzemeCipi istasyon={MACHINE} emirId={tmiEmirId(o.pkg)} ac={() => malzemeAc('gelen')} />
          <PayCipi emirId={tmiEmirId(o.pkg)} isEmriId={tmiIsEmriId(o.pkg)} />
          <Sepetler istasyon={MACHINE} emirId={tmiEmirId(o.pkg)} ac={malzemeAc} />
        </span>
      )}
      {pv ? null : <Bildirdiklerim hal={bildirdiklerim} />}
    </>
  );
  // 3338-6 a: üstte istasyonun işleri (kayan şerit), altında ekrandaki işin satırı, altında rota. Çark yok; karta dokunmak yalnız
  // bakar, geçiş "Bu işe geç" ile ve bugünkü geçiş sorusuyla olur. Geçiş işi başlatmaz.
  const siradakiAnahtar = nextOrder ? siraAnahtari(nextOrder) : undefined;
  // 3392 a madde 6: kişinin çalışan bütün işleri üst çubuktaki düğmeden açılır; bu istasyondaki işe dokununca geçilir (geçiş soruyu
  // bugünkü gibi sorar).
  const islerimOku = useMemo(() => (pv ? null : () => depo.Server.islerim()), [pv, depo]);
  const islerimListesi = useIslerim(islerimOku, `${MACHINE}:${o.state}:${siraAnahtari(o)}`);
  const ekrandakiTmi = tmiEmirId(o.pkg);
  const islerimOrtami = { istasyon: MACHINE, ekrandaki: ekrandakiTmi === null ? null : { emirId: ekrandakiTmi, isEmriId: tmiIsEmriId(o.pkg) }, gecilebilir: pv ? [] : yerIstasyonlari.map((x) => x.id) };
  const ekrandakiGirisler = () => islerimListesi.filter((s) => isimDurumu(s, islerimOrtami) === 'ekranda');
  // 3550 D: Benim işlerim ayrı pencere değil, tek iş listesinin süzgecidir; düğme listeyi o süzgeçle açar (geniş: İşler sekmesi, telefon: İşler görünümü).
  const [suzgec, suzgecYaz] = useState<ListeSuzgeci>('istasyon');
  const [mkSuzgec, mkSuzgecYaz] = useState<string | null>(null);
  const makineGorunumu: MakineGorunumu = { makineler: makineler.map((m) => ({ id: m.id, ad: m.name })), suzgec: mkSuzgec, suzgecYaz: mkSuzgecYaz };
  const [ayrintiSekmesi, ayrintiSekmesiYaz] = useState<AyrintiSekmesi>('isler');
  const [rotaIsi, rotaIsiYaz] = useState(0);
  const islerimGec = (sat: { emirId: number; isEmriId: number | null; istasyon: string }) => {
    const aranan: ArananIs = sat.isEmriId === null ? { emirId: sat.emirId } : { isEmriId: sat.isEmriId };
    if (sat.istasyon !== MACHINE && islerimOrtami.gecilebilir.includes(sat.istasyon)) { ovYaz(null); oIstasyondaAc(aranan, sat.istasyon); return; }
    const i = isler.findIndex((x) => tmiEmirId(x.pkg) === sat.emirId && (sat.isEmriId === null || tmiIsEmriId(x.pkg) === sat.isEmriId));
    if (i >= 0) isGecIste(i, () => { suzgecYaz('istasyon'); mvYaz('prod'); }); else acilmadi(aranan, null, 'hold');
  };
  // Cihazın istasyonunu yalnız istasyon yönetimi olan kaydeder (önizleme bugünkü gibi).
  const istasyonBaglar = !pv && yetkiVar('prod.station');
  const istasyonSecilir = yerIstasyonlari.length >= 2;
  const yerSecilir = istasyonSecilir || makineler.length > 0;
  // İstasyon kutusu bağlama yetkisi olanda doğrudan bağlamaya gider; makine kutusu ve şeridi herkeste işin makinesini seçer (4693).
  const istasyonKutusu = () => ovYaz(istasyonBaglar ? 'yerbagla' : 'yer');
  // Her iş kartında işin yeri: makine, ve istasyon yalnız bu istasyondan farklıysa. Ekrandaki işte çalışılan makine, öteki işlerde emrin makinesi.
  const isYeri = (i: number): IsYeriBilgisi => {
    const x = isler[i];
    const mc = x ? isMakinesi(x) : curMc();
    return { istasyon: (x?.pkg && x.pkg.machine) || MACHINE, makine: mc || null, makineAd: mc ? makineBul(tesis, mc)?.name || null : null };
  };
  // 4240: satır başlıkları İş ayrıntısı penceresini kendi sekmesinde açar. Sıradaki işler -> İşler ("Bu istasyon" süzgeciyle, D1),
  // Proje bilgileri -> Aktif iş (D2).
  const isleriAc = () => { suzgecYaz('istasyon'); if (yanda) { yanSec('queue'); return; } ayrintiSekmesiYaz('isler'); ovYaz('ayrinti'); };
  const aktifAc = () => { ayrintiSekmesiYaz('aktif'); ovYaz('ayrinti'); };
  const adimSirasi = (() => {
    const id = tmiIsEmriId(o.pkg);
    const k = id === null || !emrinAdimlari ? -1 : emrinAdimlari.adimlar.findIndex((a) => a.isEmriId === id);
    return k < 0 || !emrinAdimlari ? null : { sira: k + 1, toplam: emrinAdimlari.adimlar.length };
  })();
  useEffect(() => {
    if (!acilisSorulur || ov !== null) return undefined;
    let canli = true;
    const uygula = (l: readonly IslerimSatiri[]) => {
      if (!canli) return;
      acilisSorulurYaz(false);
      const x = acilistaKisininIsi(isler, l, MACHINE);
      if (x === 'liste') isleriAc();
      else if (x !== null && x !== ai) { kendiligindenAcildi.current = false; ekranaAl(x); }
    };
    depo.Server.islerim().then(uygula, () => uygula([]));
    return () => { canli = false; };
  }, [acilisSorulur, ov]);
  // Seçim yapılmadan başlatılan işi sunucu o andaki plana yazar; plan ekrandan sonra değiştiyse ya da kayıt çevrimdışı beklediyse makine
  // ekranda yazandan farklı olabilir.
  useEffect(() => {
    if (pv || o.state !== 'running') return;
    const k = `lastState:${MACHINE}`;
    const l = yerel.oku<{ anahtar?: string; state?: string; mc?: string; eskiGirisler?: string[] }>(k);
    if (!l?.mc || l.state !== 'running' || l.anahtar !== siraAnahtari(o)) return;
    const yazilan = ekrandakiGirisler().filter((s) => s.mc !== null && !(l.eskiGirisler ?? []).includes(s.giris)).map((s) => s.mc!);
    if (yazilan.length === 0 || yazilan.includes(l.mc)) return;
    yerel.yaz(k, { ...l, mc: yazilan[0]! });
    say(planDegistiIletisi(yazilan[0]!), 'alert', 'hazard');
    void loadRef.current().catch(() => undefined);
  }, [islerimListesi, o.state, ekrandakiAnahtar]);
  // Cihazın istasyonu cihazda saklanır, izi sunucuya yazılır. İz yazılamazsa kayıt yine geçerlidir (ağ yokken kurulan tablet); kişiye söylenir.
  const yeriBagla = (istasyon: string) => {
    ovYaz(null);
    geciciIstasyonuSil();
    cihaziBagla(istasyon);
    api.post('/arkon/cihaz-bagi', { cihaz: cihazKimligi(), istasyon, makine: null }).then(
      () => undefined,
      (h: unknown) => { say(`İstasyon bu cihaza kaydedildi; kaydı sunucuya yazılamadı · ${hataIletisi(h, 'bağlantı yok')}`, 'alert', 'hold'); },
    );
    yenidenKur();
  };
  const yerPenceresi = istasyonBaglar && (ov === 'yerbagla' || (ov === 'yer' && (!makineler.length || o.empty))) ? (
    <YerSecimi istasyonlar={yerIstasyonlari.map((m) => ({ id: m.id, ad: m.name, merkez: m.wcName, makineSayisi: m.mcs.length }))}
      istasyon={kayitliIstasyon} kapat={() => ovYaz(null)} bagla={yeriBagla} />
  ) : ov === 'yer' ? (
    <Pencere acik kapat={() => ovYaz(null)} baslik={istasyonBaglar ? 'İşin makinesi' : 'İstasyon ve makine'}
      {...(istasyonBaglar ? { alt: <Dugme simge="pin" onClick={() => ovYaz('yerbagla')}>Cihazın istasyonu</Dugme> } : {})}>
      <div className="tc-ay1-yer-secimi">
        {makineler.length ? (
          <MakineSecimi makineler={secilecekMakineler} engel={makEngel} ozet={secimOzeti(seciliMak, calisilanlar.length ? null : atananMak, calisilanlar)}
            sec={(id) => mcSelYaz([id])} birak={acikSecim === undefined ? null : () => mcSelYaz([])} />
        ) : null}
        {istasyonSecilir && !istasyonBaglar ? (
          <section aria-label="İstasyonlar">
            <h3>İstasyonlar</h3>
            {pv ? null : <p className="tc-ay1-soluk">Geçiş yalnız senin içindir; bu cihazın istasyonu {kayitliIstasyon || 'seçilmemiş'} olarak kalır. Çalışan işin durmaz.</p>}
            {yerIstasyonlari.map((m) => (
              <div key={m.id} className="tc-ay1-yer-satiri">
                <IstasyonKarti istasyon={{ id: m.id, ad: m.name, merkez: m.wcName, bu: m.id === MACHINE }} />
                <IstasyonEylemi bu={m.id === MACHINE} gec={() => { ovYaz(null); istasyonaGec(m.id); }} />
              </div>
            ))}
          </section>
        ) : null}
      </div>
    </Pencere>
  ) : null;
  const makineSorusunuKapat = () => { makineBekleyen.current = null; ovYaz(null); };
  // Vazgeç seçimi de geri alır; yoksa sonraki Başlat sormadan o makinede başlardı.
  const makineSorusundanVazgec = () => {
    const is = makineBekleyen.current?.is;
    if (is !== undefined) secimlerYaz(({ [is]: _, ...h }) => h);
    makineSorusunuKapat();
  };
  const secilenMakinedeBaslat = () => {
    const b = makineBekleyen.current;
    makineSorusunuKapat();
    if (b === null) return;
    // Soru açıkken liste yenilenip ekrana başka iş gelmiş olabilir: yalnız sorulan iş başlar.
    if (b.is !== siraAnahtari(o)) { bip('nok'); say('Ekrandaki iş değişti; başlatılmadı', 'alert', 'hold'); return; }
    actRef.current('start', b.t, b.warned, b.hazir, b.ekUyari);
  };
  const nedenler = useMemo(() => siraNedenleri(isler, Date.now()), [isler, dakika]);
  const isListesi = (sec: (i: number) => void, kartla: ((i: number, k: RefakatKarti) => void) | null) => (
    <IsListesi suzgec={suzgec} suzgecYaz={suzgecYaz} benim={{ liste: islerimListesi, ortam: islerimOrtami, gec: islerimGec }}
      istasyonIsleri={{ isler, aktif: ai, siradaki: nextOrder ? siraAnahtari(nextOrder) : undefined, onde: ondeNo, kartlar, yer: isYeri, nedenler, kartla, sec, makineler: makineGorunumu }} />
  );
  const kuyruk = isListesi((i) => { bakYaz(i); if (dar) mvYaz('prod'); }, pv ? null : kartlaAc);
  const uyariCipi = (dur: boolean) => (uyarili ? (
    <button type="button" className="tc-ay1-uyari-cip" onClick={(e) => { if (dur) e.stopPropagation(); act('warns'); }} aria-label="Bu işin uyarıları" title="Bu işin uyarıları">
      <Simge ad="bell" boyut="k" />{RL.warns.filter((w) => w.t).length}
    </button>
  ) : null);
  const vardiyaMetni = vardiya.tanimsiz ? 'Vardiya tanımsız' : `Vardiya ${vardiya.name}`;
  const vardiyaKalan = vardiyaKalaniMetni(vardiya, simdi);
  const hesapNotu = [vardiyaMetni, vardiyaKalan ? `bitişe ${vardiyaKalan}` : null].filter(Boolean).join(' · ');
  const vardiyaKisa = vardiya.tanimsiz || vardiya.name === '—' ? vardiyaMetni : vardiya.name;

  const pencereler = (
    <>
      {ov === 'kartiste' && kartIste ? (
        <KartIstePenceresi eylem={kartIste.eylem} kisiId={oturum?.id ?? null} kisiAdi={oturum?.ad ?? ME}
          kapat={() => { kartIsteYaz(null); ovYaz(null); }}
          devam={() => { const k = kartIste; guvence.onaylandi(); kartIsteYaz(null); ovYaz(null); k.devam(); }} />
      ) : null}
      {ov === 'makinesor' ? (
        <Pencere acik kapat={makineSorusundanVazgec} baslik="Hangi makinede başlayacak?"
          alt={<>
            <Dugme simge="x" onClick={makineSorusundanVazgec}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="play" disabled={!seciliMak[0]} onClick={secilenMakinedeBaslat}>{seciliMak[0] ? baslatEtiketi(seciliMak[0]) : 'Makine seç'}</Dugme>
          </>}>
          <div className="tc-ay1-yer-secimi">
            <MakineSecimi basliksiz makineler={secilecekMakineler} engel={null} ozet={makineBekleyen.current?.kilitli === undefined ? `${o.no} için makine belli değil; birini seç.` : `${o.no}, ${makineBekleyen.current.kilitli}'${bulunmaEki(makineBekleyen.current.kilitli)} başlatılamaz; başka makine seç.`} sec={(id) => mcSelYaz([id])} birak={null} />
          </div>
        </Pencere>
      ) : null}
      {ov === 'kabul' && kabulAdimi ? (
        <Pencere acik kapat={() => ovYaz(null)} baslik="Kabulü yaz">
          <KabulYazma emirNo={o.no} fasonDonusu={o.pkg?.tmi?.fasonDonusu} sayilan={o.good} yazilan={kabulYazilan} hedef={o.target} gitmemis={gitmemisSayimVar(bekleyen.kuyruk, o.pkg?.id ?? null)}
            vazgec={() => ovYaz(null)} yazildi={kabulYazildi} />
        </Pencere>
      ) : null}
      {ov === 'toplu' && toplu ? <Pencere acik kapat={() => ovYaz(null)} baslik="Toplu giriş"><p className="tc-ay1-soluk tc-ay1-sayim-yeri">{sayimYeri}</p>{toplu}</Pencere> : null}
      {ov === 'talimattam' ? (
        <TalimatTamSayfa baslik={`Talimat · ${o.no}`} alt={o.pkg?.part || null}
          onay={talimatBekleyen.current ? { onayla: talimatOnayla } : null} kapat={() => { talimatBekleyen.current = null; ovYaz(null); }}>
          <TalimatListesi key={'tam:' + siraAnahtari(o)} t={tl} durum={o.state} kapali={!uretir} adimlar={o.pkg && o.pkg.steps} isEmriId={tmiIsEmriId(o.pkg)} onizleme={pv} hepsiAcik />
        </TalimatTamSayfa>
      ) : null}
      {ov === 'ayrinti' ? (
        <IsAyrintisi istasyon={MACHINE || '—'} isler={isler} ekranda={ai} siradaki={siradakiAnahtar} yer={isYeri} makineler={makineGorunumu} rota={{ emirId: tmiEmirId(o.pkg), v: emrinAdimlari }}
          gec={(i) => isSec(i)} kapat={() => ovYaz(null)} onizleme={pv}
          benim={{ liste: islerimListesi, ortam: islerimOrtami, gec: islerimGec, suzgec, suzgecYaz }}
          sekme={ayrintiSekmesi} sekmeYaz={ayrintiSekmesiYaz} neden={(i) => nedenler.get(isler[i]!)?.uzun ?? null}
          aktif={{
            bilgi: {
              is: o, durum: <AnlikDurum oz={oz} since={since} uyari={false} sureYoksaYazma />, adim: adimSirasi, yer: isYeri(ai), operator: ME || null,
              hatali: hataliSayisi, sonCevrim: cevrim.son(), ilk, since, simdi: Date.now(),
            },
            resim: () => { if (yanda) ovYaz(null); ayrintiyiAc('draw'); }, talimat: tamSayfaAc,
          }}
          rotaIsi={{ secili: rotaIsi < isler.length ? rotaIsi : ai, sec: rotaIsiYaz, ekranHatasi: emrinAdimHatasi, malzeme: !pv }}
          bildirim={{ satirlar: bildirimSatirlari, ek: bildirimEki, ekSayisi: bilgiSayisi - uyarilar.length + (planliDurus || handover ? 1 : 0) }} />
      ) : null}
      {gorevlerAcik && satirGorevleri(dar).length > 1 ? (
        <Pencere acik kapat={() => gorevlerAcikYaz(false)} baslik={`Yapılacaklar (${String(satirGorevleri(dar).length)})`}>
          <div className="tc-ay1-yapilacak">
            {satirGorevleri(dar).map((g) => <GorevKarti key={gorevKimligi(g)} gorev={dugmesiz(g, dar)} izinli={izinli} ertele={ertele} eylem={gorevYap} />)}
          </div>
        </Pencere>
      ) : null}
      {ov === 'isler' ? (
        <Pencere acik kapat={() => ovYaz(null)} baslik="İş emirleri">
          {isListesi((i) => { ovYaz(null); bakYaz(i); }, pv ? null : (i, k) => { ovYaz(null); kartlaAc(i, k); })}
        </Pencere>
      ) : null}
      {scan ? (
        <Pencere acik kapat={() => scanYaz(null)} baslik={scan.baslik}>
          <KodOkuyucu kendiliginden dokunmatikteOdakYok {...(scan.ipucu ? { ipucu: scan.ipucu } : {})} okundu={(c) => { const f = scan.okundu; scanYaz(null); bip('ok'); f(c); }} />
        </Pencere>
      ) : null}
      {ov === 'station' ? <IstasyonSecici simdiki={MACHINE} kapat={() => ovYaz(null)} sec={(id) => { yerel.yaz(pv ? 'pvStation' : 'station', id); yenidenKur(); }} /> : null}
      {warnShow ? <UyariPenceresi liste={warnShow.list} {...(warnShow.title ? { baslik: warnShow.title } : {})} okudum={() => { const w = warnShow; ackWarns(w.list); warnShowYaz(null); bip('ok'); if (w.then) setTimeout(w.then, 50); }} /> : null}
      {ov === 'numune' ? <NumunePenceresi istasyon={MACHINE} numune={{ hazir: !!o.pkg, bekliyor: !!o.pendingReq, gonder: (g) => { void sendSample(g); }, okut: pv ? null : numuneKartiniKameraylaOkut }} kapat={() => ovYaz(null)} /> : null}
      {ov === 'scrap' && hataliTmi ? <HataliPenceresi nedenler={hataliNedenleri(ayarlar.hurdaNedenleri, o.pkg)} sayim={sikNedenler?.hatali ?? null} enCok={hataliUstSiniri(o, hedefteHatali)} yukleniyor={hataliGidiyor} lotlar={hataliLotSorusu?.lotlar ?? null} ilk={hataliLotSorusu?.g} sayilmis={sayilmisParca} olcu={hataliOlcu} kapat={hataliVazgec} kaydet={hataliGonder} /> : null}
      {ov === 'scrap' && !hataliTmi ? <HurdaPenceresi nedenler={ayarlar.hurdaNedenleri} kapat={() => ovYaz(null)} sec={(code) => { ovYaz(null); doScrap(code); }} /> : null}
      {ov === 'reason' ? (
        <DurusPenceresi istasyon={MACHINE} nedenler={ayarlar.durusNedenleri} sayim={sikNedenler?.durus ?? null} oneriler={reasonSuggest()} otomatikCagri={POLICY.autoCall} kapat={() => ovYaz(null)}
          kaydet={(r) => { ovYaz(null); if (o.state === 'stopped') noteStop(r.code); else undoable(`Duruş kaydedildi · ${r.l}`, 'stop', 'stop', () => go('stopped', r.code)); }} />
      ) : null}
      <TusTakimi acik={ov === 'num'} baslik="İyi parça sayısını düzelt" birim={`${sayimYeri} · adet`} ilkDeger={o.good} {...(hedefKipi !== 'durdur' || (o.target <= 0 && !parcaYok) ? {} : { enCok: o.target })} enCokHane={6}
        buyukDegisim={(v) => (hedefKipi === 'gec' && v > o.good && (fazlaMetni(v, o.target, o.target > 0 || parcaYok) ?? girenUyarisi({ tur: 'sayi', v })) !== null ? `${(fazlaMetni(v, o.target, o.target > 0 || parcaYok) ?? girenUyarisi({ tur: 'sayi', v }))!} Doğruysa yeniden onayla` : Math.abs(v - o.good) > Math.max(20, o.good * 0.1) ? `Büyük değişiklik: ${sayi(o.good)} → ${sayi(v)} · doğruysa yeniden onayla` : null)}
        kapat={() => ovYaz(null)}
        onayla={(v) => { if (v > o.good && !sayimOk('prod.fix', iyiArtiNedeni(v - o.good))) return; if (v > o.good && asimSor({ tur: 'sayi', v })) return; ovYaz(null); sayiyiYaz(v); }} />
      {ov === 'kartbaslat' ? (
        <KartlaBaslat is={o.no} dinle={scan === null} kartlar={kartlar.filter((k) => k.uretimEmriId === tmiEmirId(o.pkg))} yetkili={kartBaslatYetkili}
          buradakiler={belirsizKartlar(buradakiKartlar(kartlar, tmiEmirId(o.pkg)))}
          kartla={(kart) => kartlaBaslat({ kart })} kartsiz={(kartsizGerekce) => kartlaBaslat({ kartsizGerekce })}
          cagri={kartCagrisi(o.pkg)} izinle={(kartsizIzinId) => kartlaBaslat({ kartsizIzinId })} {...(etiketCozucu === null ? {} : { teslimden: etiketCozucu })}
          kamera={() => scanYaz({ baslik: 'Malzeme kartını okut', ipucu: 'Malzeme kartının ya da etiketinin karekodunu çerçeveye tutun', okundu: (k) => {
            const t = terminalOkutmasi(k);
            if (t.tur === 'kart') { kartlaBaslat({ kart: t.kartId }); return; }
            if (t.tur === 'uretim') {
              const k = uretimEtiketiKarti(t, kartlar.filter((x) => x.uretimEmriId === tmiEmirId(o.pkg)));
              if (k !== null) { kartlaBaslat({ kart: k.id }); return; }
              bip('nok'); say(URETIM_ETIKETI_KAYITSIZ, 'alert', 'hold'); return;
            }
            if (t.tur === 'teslim' && etiketCozucu !== null) {
              etiketCozucu(t.kod).then((kart) => kartlaBaslat({ kart }), (h: unknown) => { bip('nok'); say(h instanceof Error ? h.message : String(h), 'alert', 'hold'); });
              return;
            }
            bip('nok'); say(KART_DEGIL_ILETISI, 'alert', 'hold');
          } })}
          kapat={() => { kartBekleyen.current = null; ovYaz(null); }} />
      ) : null}
      {isim.pencere}
      {ov === 'kartsec' && kartSecim ? (
        <KartSecimi kart={kartSecim.kart.etiket} alinan={kartSecim.alinan} neden={kartSecim.neden} adaylar={kartSecim.adaylar.map((k) => isler.findIndex((x) => x.state !== 'done' && siraAnahtari(x) === k)).filter((i) => i >= 0)} isler={isler}
          sec={kartSecildi} kapat={() => { ovYaz(null); kartSecimYaz(null); }} />
      ) : null}
      {ov === 'gecis' && gecis ? (
        <GecisPenceresi calisanlar={gecisteDuraklatilacaklar(isler, gecisSirasi).map((j) => isler[j]!.no)} hedef={gecis.no}
          kapat={() => { ovYaz(null); gecisYaz(null); }} devam={() => gecisiBitir(false)} durdur={() => gecisiBitir(true)} />
      ) : null}
      {ov === 'call' ? <CagriPenceresi kapat={() => ovYaz(null)} cagir={(c) => { ovYaz(null); startCall(c); }} acik={cagrilar} takip={cagriAc} /> : null}
      {ov === 'calltrack' && call ? <CagriTakibi cagri={call} kapat={() => ovYaz(null)} yanitla={replyCall} yeniden={(m) => { if (m.cid) cagriIletisiYolla(call, { cid: m.cid, text: m.text, ...(m.sessiz ? { sessiz: true } : {}) }); }} bitir={() => endCall(call)} baska={() => ovYaz('call')} /> : null}
      {ov === 'prepnext' && nextOrder ? (
        <SonrakiHazirlik is={nextOrder} hazirlik={ohz.hali(nextOrder)} bagli={pv || depo.status().online} ileti={hzIleti} talimatlar={onHazirlikTalimati.liste}
          kapat={() => { ovYaz(null); hzIletiYaz(null); }} degistir={(m) => { hzIletiYaz(null); ohz.degistir(nextOrder, m); }} />
      ) : null}
      {ov === 'shift' ? (
        <VardiyaPenceresi ozet={shiftStats()} vardiyaEtiketi={vardiya.label} kapat={() => ovYaz(null)}
          devret={(not) => {
            ovYaz(null);
            if (!not || pv) { say('Vardiya devredildi', 'check', 'run'); return; }
            depo.DB.put('kv', { note: not, by: `${ME} · ${vardiyaMetni}`, at: Date.now() }, devirNotuAnahtari(MACHINE))
              .then(() => { say('Vardiya devredildi · not sonraki vardiyaya iletildi', 'check', 'run'); },
                (h: unknown) => { bip('nok'); say(`Devir notu kaydedilemedi · ${hataIletisi(h, 'Yeniden deneyin.')}`, 'alert', 'stop'); });
          }} />
      ) : null}
      {talimatSoru && talimatKipi === 'durdur' ? (
        <Pencere acik kapat={() => talimatSoruYaz(null)} baslik={`${String(talimatSoru.eksik.length)} zorunlu madde eksik`} alt={<>
          <Dugme tur="ikincil" onClick={() => { talimatSoruYaz(null); talimatlaraGit(); }}>Talimatlara dön</Dugme>
        </>}>
          <p>{talimatSoru.eylem === 'start' ? 'Başlamadan önce' : 'Bitince'} yapılacak zorunlu maddeler işaretlenmedi:</p>
          <ul className="tc-ay1-tl-eksik">{talimatSoru.eksik.map((x) => <li key={x.id}>{x.ad}</li>)}</ul>
          <p>{`Maddeler işaretlenmeden iş ${talimatSoru.eylem === 'start' ? 'başlamaz' : 'bitmez'} (Ayarlar › Üretim Terminali).`}</p>
        </Pencere>
      ) : talimatSoru ? (
        <GerekceliOnay baslik={`${String(talimatSoru.eksik.length)} zorunlu madde eksik`} kapat={() => talimatSoruYaz(null)}
          onayEtiketi={talimatSoru.eylem === 'start' ? 'Başlat' : 'Bitir'} simge={talimatSoru.eylem === 'start' ? 'play' : 'flag'}
          ikincil={<Dugme tur="ikincil" onClick={() => { talimatSoruYaz(null); talimatlaraGit(); }}>Talimatlara dön</Dugme>}
          gecis={!gerekceIster(TALIMAT_EKSIGI_AYARI) ? undefined : { emirId: tmiEmirId(o.pkg), isEmriId: tmiIsEmriId(o.pkg), kural: 'talimat-eksigi', eylem: talimatSoru.eylem === 'start' ? 'baslat' : 'bitir', ayrinti: talimatSoru.eksik.map((x) => x.ad).join(', ') }}
          devam={() => {
            const s = talimatSoru;
            talimatSoruYaz(null);
            talimatAtla(s.eylem, s.eksik);
            act(s.eylem);
          }}>
          <p>{talimatSoru.eylem === 'start' ? 'Başlamadan önce' : 'Bitince'} yapılacak zorunlu maddeler işaretlenmedi:</p>
          <ul className="tc-ay1-tl-eksik">{talimatSoru.eksik.map((x) => <li key={x.id}>{x.ad}</li>)}</ul>
          <p>Geçerseniz eksik maddeler adımın geçmişine yazılır.</p>
        </GerekceliOnay>
      ) : null}
      {ov === 'hedefasimi' ? (
        <GerekceliOnay baslik={asim.hedef ? 'Hedef adede ulaşıldı' : 'Adıma girenden fazla'} kapat={() => ovYaz(null)} onayEtiketi={asim.giris.tur === 'hatali' ? 'Ayır' : 'Say'} simge={asim.giris.tur === 'hatali' ? 'alert' : 'plus'}
          // Hedef henüz dolmadıysa (toplu giriş, sayı düzeltme) bitirmek kalanı kaybettirir; kalan yazılır. Yalnız giren aşılıyorsa Vazgeç kalır.
          ikincil={!asim.hedef ? undefined : hedefDolu ? <Dugme tur="ikincil" simge="flag" onClick={() => { ovYaz(null); act('finish'); }}>İşi bitir</Dugme>
            : <Dugme tur="ikincil" simge="check" onClick={() => {
              ovYaz(null);
              if (asim.giris.tur === 'toplu') topluKaydet({ ...asim.giris.g, saglam: o.target - o.good });
              else if (!asimSor({ tur: 'sayi', v: o.target })) sayiyiYaz(o.target);
            }}>{`Kalan ${sayi(o.target - o.good)} adedi yaz`}</Dugme>}
          ilkGerekce={asimGerekcesi.current?.anahtar === siraAnahtari(o) ? asimGerekcesi.current.metin : undefined}
          gecis={!gerekceIster(HEDEF_ASIMI_AYARI) && (asim.giren === null || terminalKurallari === undefined) ? undefined : {
            emirId: tmiEmirId(o.pkg), isEmriId: tmiIsEmriId(o.pkg), kural: 'hedef-asimi', eylem: 'sayim', girenAsimi: asim.giren !== null,
            ayrinti: [asim.hedef ? `${sayi(o.good)} / ${sayi(o.target)} adet sayıldı; bu girişle ${sayi(asimSonrasi - o.target)} fazla.` : null, asim.giren === null ? null : girenAsimiMetni(asim.giren)].filter((m) => m !== null).join(' '),
          }}
          devam={(gerekce) => {
            ovYaz(null);
            const anahtar = siraAnahtari(o);
            if (gerekce !== '') asimGerekcesi.current = { anahtar, metin: gerekce };
            if (asim.giren !== null) girenAsimiOnayi.current = anahtar;
            if (asim.hedef && asim.giris.tur === 'arti') hedefAsimiOnayi.current = anahtar;
            asimiSurdur(asim.giris);
          }}>
          {asim.hedef ? <>
            <p>{`${sayi(o.good)} / ${sayi(o.target)} adet sayıldı.`}</p>
            <p>{`Bu girişle ${sayi(asimSonrasi - o.target)} adet fazla olur ve sağlam sayıma girer.`}</p>
          </> : null}
          {asim.giren === null ? null : <p>{girenAsimiMetni(asim.giren)}{asim.giren.kesin ? '' : ' Giren daha artabilir.'}</p>}
        </GerekceliOnay>
      ) : null}
      {ov === 'sayilmayan' && sayilmayanSorusu !== null && sayilmayanSorusu.anahtar === siraAnahtari(o) ? (
        <GerekceliOnay baslik="Önceki operasyonda sayılmadı" kapat={hataliVazgec} onayEtiketi="Ayır" simge="alert"
          komutYazar="Neden hatalı kaydına yazılır; kalite kararını verirken görür."
          ilkGerekce={asimGerekcesi.current?.anahtar === sayilmayanSorusu.anahtar ? asimGerekcesi.current.metin : undefined}
          devam={(neden) => {
            ovYaz(null);
            asimGerekcesi.current = { anahtar: sayilmayanSorusu.anahtar, metin: neden };
            hataliGonder({ ...sayilmayanSorusu.g, sayilmayanNedeni: neden }, true);
          }}>
          <div className="tc-ay1-soru">
            <p><b>{sayilmayanMetni(sayilmayanSorusu.soru)}.</b></p>
            <p>{`${sayi(sayilmayanSorusu.g.adet)} hatalı parçayı ayırmak için nedenini yazın.`}</p>
          </div>
        </GerekceliOnay>
      ) : null}
      {ov === 'bitir' ? (
        <GerekceliOnay baslik="Hedefe ulaşılmadı" kapat={() => ovYaz(null)} onayEtiketi="Bitir" simge="flag"
          gecis={!gerekceIster(EKSIK_BITIRME_AYARI) ? undefined : { emirId: tmiEmirId(o.pkg), isEmriId: tmiIsEmriId(o.pkg), kural: 'eksik-bitirme', eylem: 'bitir', ayrinti: `${sayi(o.good)} / ${sayi(o.target || 0)} adet · ${sayi(bitirmeEksigi(o, hedefteHatali))} adet eksik.` }}
          devam={() => { ovYaz(null); act('finish', undefined, true); }}>
          {/* 4637 F2 a: Bitir özeti (iyi, hatalı, eksik) eksik bitirmede; eksiksiz işte basılı tutma onaydır, özet bitince çıkar. */}
          <dl className="tc-ay1-bitir-ozet">
            <div><dt>İyi</dt><dd className="tc-ay1-mono">{sayi(o.good)}</dd></div>
            <div data-tur="hurda"><dt>{hataliTmi ? 'Hatalı' : 'Hurda'}</dt><dd className="tc-ay1-mono">{hataliSayisi === null ? '—' : sayi(hataliSayisi ?? o.scrap)}</dd></div>
            <div data-tur="eksik"><dt>Eksik</dt><dd className="tc-ay1-mono">{sayi(bitirmeEksigi(o, hedefteHatali))}</dd></div>
          </dl>
          <p>{`${sayi(o.good)} / ${sayi(o.target || 0)} adet · ${sayi(bitirmeEksigi(o, hedefteHatali))} adet eksik.`} Bitirilen adımın eksiği sonraki adımda eksik adet olarak görünür.</p>
        </GerekceliOnay>
      ) : null}
      {yerPenceresi}
      {ov === 'ozetim' ? <Pencere acik kapat={() => ovYaz(null)} baslik="Özetim" tur="tam"><Ozetim /></Pencere> : null}
      {ov === 'done' && !parcaYok && bitirmeEksigi(o, hedefteHatali) === 0 ? <Konfeti /> : null}
      <OzetKatmani acik={ov === 'done'} ustYazi={`${o.no} · CORE'a bildirildi`} baslik="İş emri tamamlandı" kapat={() => ovYaz(null)}
        satirlar={bitisOzeti(o, hataliSayisi, sayi, ilk.kararBekleyen ?? 0, bitirmeEksigi(o, hedefteHatali))}
        {...(!pv && (bitenEmir !== null || eksikBitti) ? { ek: <>
          {eksikBitti ? <Dugme tur="ikincil" boyut="ana" simge="play" disabled={bekletmeKilitli || yenidenAciliyor} onClick={() => act('yeniden-ac')}>{`${DEVAM_ET} · ${sayi(bitirmeEksigi(o, hedefteHatali))} adet eksik`}</Dugme> : null}
          {bitenEmir === null ? null : <BitenSepet istasyon={MACHINE} emirId={bitenEmir} />}
        </> } : {})}
        {...(uretir ? { birincil: { metin: 'Sıradaki işe geç', simge: 'next' as SimgeAdi, tikla: () => act('next') } } : {})} />
      {away && gorunur ? <UzakMod is={o} gorev={task} D={D} since={since} istasyon={MACHINE} {...(hataliSayisi === undefined ? {} : { hatali: hataliSayisi })} uyan={() => { lastAct.current = Date.now(); awayYaz(false); }} /> : null}
    </>
  );

  // Malzeme çalışan işindir; sıradaki bir işe bakılırken de değişmez. "Diğer" seçili işin olmayanları sayısıyla gösterir.
  const malzemeGorunumu = (id: 'malz' | 'gonder') => (
    <MalzemeGorunumu isim={isim} once={id === 'gonder' ? 'et' : 'al'} istasyon={MACHINE} emirId={o.empty ? null : tmiEmirId(o.pkg)} opNo={tmiOpNo(o.pkg)} urunKodu={o.pkg?.partNo || null} hedef={o.target} />
  );

  if (dar) {
    // 4870: dört sekme (telefonSekmeleri). Talimat, rota, tür paneli, Özetim ve Analiz İşim'in içindedir; oradan geri dönülür.
    const altGorunumAdi: Partial<Record<Gorunum, string>> = { tl: 'Talimat ve hazırlık', steps: 'Rota', ana: 'Analiz', ...(pv ? {} : MALZEME_BASLIKLARI), ...(Panel ? { st: OT.tab || OT.short } : {}), ...(ozetVar ? { ozet: 'Özetim' } : {}) };
    const gor: Gorunum = mv === 'prod' || mv === 'draw' || mv === 'queue' || mv === 'bild' || altGorunumAdi[mv] ? mv : 'prod';
    const sekmeSec = (id: Gorunum) => { if (id !== 'queue') suzgecYaz('istasyon'); mvYaz(id); };
    const MV = telefonSekmeleri({ olcu: D.due.length, isler: isRozeti, bildirim: bildirimSayisi });
    // Şeritten açılan görünümde adım işaretlidir; sekme ayrıca yanmaz.
    const seciliSekme = akisVar && acikAdim !== null ? null : gorunumSekmesi(gor);
    const sekmeTusu = (e: TepkiTusu<HTMLElement>) => {
      const yon = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      const dugmeler = [...e.currentTarget.querySelectorAll('button')];
      const i = dugmeler.indexOf(document.activeElement as HTMLButtonElement);
      if (yon === 0 || i < 0) return;
      e.preventDefault();
      const sonraki = (i + yon + MV.length) % MV.length;
      dugmeler[sonraki]?.focus();
      sekmeSec(MV[sonraki]!.id);
    };
    // Sekmeler başlığın altında sabittir; elin altındaki en alt sıra iş akışınındır.
    const gezinme = (
      <nav className="tc-ay1-alt-gezinme" data-ust={pv ? undefined : ''} aria-label="Terminal görünümleri" onKeyDown={sekmeTusu}>
        {MV.map((t) => (
          <button key={t.id} type="button" aria-current={seciliSekme === t.id ? 'page' : undefined} aria-label={t.ad} title={t.l} onClick={() => sekmeSec(t.id)}>
            <span className="tc-ay1-alt-simge"><Simge ad={t.simge} />{t.n ? <em>{rozetYazisi(t.n)}</em> : null}</span>{t.l}
          </button>
        ))}
      </nav>
    );
    const adimGirdisi = {
      durum: o.state, hazirlikEksigi: tl.liste === null ? null : tlEksik.once.length, ilk: ilk.acik || ilk.tmi ? 'bekliyor' as const : ilkKarari === 'onay' ? 'tamam' as const : 'yok' as const,
      olcu: D.due.length, planli: !!o.pkg?.plan.length, eylem: gorevler[0]?.act ?? null, gonderSirada: gorevler[0]?.act === 'malzeme' && gorevler[0].toolId === 'gonder',
    };
    const adimiAc = (id: IsAdimi['id']) => { if (id === 'malzeme') ayrintiyiAc('malz'); else if (id === 'gonder') ayrintiyiAc('gonder'); else if (id === 'hazirlik') mvYaz('tl'); else if (id === 'uretim') mvYaz(Panel ? 'st' : 'steps'); else mvYaz('draw'); };
    // 4294 (M11): şimdiki iş çubuğu her zaman ekrandaki (aktif) işi gösterir; ana düğme durumuna göre Başlat, Devam ya da (4649 a) Durdur;
    // +1 yalnız iş sürerken ve sayım yetkisinde (SmartES sayımlı işte yok). Bitir burada yoktur (yanlış dokunuşla bitmesin; tam ekranda basılı tut).
    // Öteki görünümlerde Şimdi satırının yerini çubuk tutar: en öncelikli görevin adı, ardından kalanın sayısı.
    const cubukGorevleri = satirGorevleri(true);
    const ilkGorev = akisVar ? cubukGorevleri[0] : task;
    const simdikiIs = (() => {
      const dl = cubukDugmeleri(o.state, bekletmeKilitli).filter((d) => !d.tut);
      const ana = ['resume', 'start', 'stop'].map((e) => dl.find((d) => d.eylem === e)).find((d) => d !== undefined) ?? null;
      const iyi = o.state === 'running' && uretir && !smartesIs && !smartesSayimi(o) ? tuslar.find((t) => t.ton === 'iyi') ?? null : null;
      const oran = o.target ? Math.min(100, Math.round(o.good * 100 / o.target)) : 0;
      return (
        <div className="tc-ay1-mini" role="group" aria-label="Şimdiki iş">
          <button type="button" className="tc-ay1-mini-is" onClick={() => mvYaz('prod')} aria-label="Şimdiki işi aç">
            <span className="tc-ay1-mini-durum" aria-hidden="true"><Simge ad="up" /></span>
            <span className="tc-ay1-mini-yazi"><b title={o.pkg?.op ?? o.no}>{o.pkg?.op ?? o.no}</b><small>{sayi(o.good)} / {sayi(o.target || 0)} · {oz.kelime}</small>
              {cubukGorevleri[0] ? <span className="tc-ay1-mini-gorev" role="status" title={cubukGorevleri[0].t}><span>{cubukGorevleri[0].t}</span>{cubukGorevleri.length > 1 ? <em>+{cubukGorevleri.length - 1}</em> : null}</span> : null}</span>
          </button>
          {iyi && bitirmeyeYonlendir ? <button type="button" className="tc-ay1-mini-dugme" data-tur="iyi" onClick={() => mvYaz('prod')} aria-label={parcaYok ? 'Parça kalmadı, bitirmek için işi aç' : 'Hedef doldu, bitirmek için işi aç'}><Simge ad="flag" /><span>{parcaYok ? 'Parça yok' : 'Doldu'}</span></button>
            : iyi ? <button type="button" className="tc-ay1-mini-dugme" data-tur="iyi" disabled={iyi.kapali} onClick={iyi.bas} aria-label="İyi +1"><Simge ad="plus" /><span>+1</span></button> : null}
          {ana && uretir ? <button type="button" className="tc-ay1-mini-dugme" data-ana="" disabled={smartesIs || !!ana.kapali} onClick={() => act(ana.eylem)} aria-label={ana.etiket}><Simge ad={ana.simge} /></button> : null}
          <svg className="tc-ay1-mini-cubuk" viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true"><rect width={oran} height="1" /></svg>
        </div>
      );
    })();
    // 4294 (M14): tam ekran işte tek tuş; düzen (hangi düğme nerede, hangisi çizilmez) kurallar.ts tekTusDuzeni'nde.
    const iyiTusu = tuslar.find((t) => t.ton === 'iyi') ?? null;
    const hurdaTusu = tuslar.find((t) => t.simge === 'trash') ?? null;
    const tekTus = tekTusDuzeni(o.state, { beklemede: bekletmeKilitli, hedefDolu, hedefKipi, iyiVar: iyiTusu !== null, hurdaVar: hurdaTusu !== null, smartesSayim: smartesSayimi(o), eksikBitti, parcaYok, hedefsiz: !(o.target > 0) && !parcaYok, cagri: true });
    const cubuk = gor === 'prod' && uretir && !kaliteGorunumu ? (
      <TekTus pasif={!!o.empty || smartesIs} iyi={iyiTusu} hurda={hurdaTusu} eylem={(d) => act(d.eylem)} erken={erkenBirakti}
        bilgi={smartesIs ? 'Üretim SmartES’ten' : smartesSayimi(o) ? 'Sayım SmartES’ten' : undefined} not={bekletmeNedeni} {...(baslayacakYazar ? { makine: yerdekiMakine, makineKilitli: kilitliSecim !== null } : {})} duzen={tekTus} cagir={cagirAc} />
    ) : null;
    const cubuktaCagri = cubuk !== null && !o.empty && !smartesIs;
    // Çağır üst çubuktayken ileti alttaki alanın üstündedir: yardım çağırmayı, geri düğmesini ve ölçü kutusunu örtmez, görünüm onun üstünde biter.
    const iletiAltta = !cubuktaCagri && !depoIsi && !pv;
    const erkenBitir = cubuktaCagri ? tekTus.diger : null;
    // Bitmiş işte alttaki düğme işi değiştirir ("Sıradaki İş"), yazmaz; eksik bitmişte Devam et yalnız tam ekrandadır.
    const yazanDugmeVar = uretir && !smartesIs && !o.empty && (gor === 'prod' ? cubuk !== null && (o.state !== 'done' || eksikBitti) : o.state !== 'done');
    return (
      <div className="tc-ay1 tc-ay1-dar" data-durum={IS_DURUM_RENGI(o.state)} data-dokunmatik="" data-cubuk={cubuk || depoIsi ? '' : undefined} data-basla-isigi={baslaIsigi ? '' : undefined} data-uygulama="">
        {(() => { const ust = (<header className="tc-ay1-mobil-ust">
          {(() => {
            const baslik = `${[yerdekiMakine, makineAdi, MACHINE].filter(Boolean).join(' · ') || 'İstasyon seçilmedi'}${yerSecilir ? ' · dokununca seçilir' : ''}`;
            const kayit = kayitDurumu(bkSayi, bekleyen.kopuk);
            const icerik = (
              <>
                <Simge ad={yerdekiMakine ? 'cpu' : 'alert'} boyut="k" />
                <span className="tc-ay1-istasyon-yazi">
                  <b>{!MACHINE ? 'İstasyon seçilmedi' : [yerdekiMakine, ...calisilanlar.slice(1)].filter(Boolean).join(', ') || (makineler.length ? 'Makine seçilmedi' : MACHINE)}</b>
                  {kayit !== null ? <small data-bekler="">{kayit}</small> : MACHINE && (yerdekiMakine || makineler.length) ? <small>{MACHINE}</small> : null}
                </span>
              </>
            );
            // Telefonda makine şeridi ve kişi satırı yoktur: makine burada yazar, dokununca işin makinesi ve istasyon seçilir. Kopukluk ve
            // kayıt riski operatörden saklanmasın diye istasyonun yerine yazılır; kayıtların listesi bildirimlerden açılır.
            return yerSecilir
              ? <button type="button" className="tc-ay1-istasyon" title={baslik} aria-label={[!MACHINE ? 'İstasyon seçilmedi' : yerdekiMakine ? `Makine ${yerdekiMakine}, değiştir` : 'Makine seçilmedi, değiştir', kayit].filter(Boolean).join(' · ')} data-uyari={yerdekiMakine ? undefined : ''} onClick={() => ovYaz('yer')}>{icerik}</button>
              : <span className="tc-ay1-istasyon" title={baslik}>{icerik}</span>;
          })()}
          {pv ? null : <CagriDugmesi cagrilar={cagrilar} cagir={cagrilar.length > 0 || !cubuktaCagri ? cagirAc : null} ac={cagriAc} />}
          {/* Kabuğa kuyruğu bildiren rozet takılı kalır; durumu makine kutusu yazar. */}
          <span hidden><BaglantiDurumu /></span>
        </header>);
          // 4294 (M1): terminal şeridi kabuğun üst çubuğunda (tek çubuk; geniş ekranda 2052-1 a ile aynı); ön izlemede çerçevenin içinde kalır.
          return pv ? ust : <KabukUstYuvasi altMenusuz hesapNotu={hesapNotu}><div className="tc-ay1 tc-ay1-dar tc-ay1-kabukta" data-uygulama="" data-durum={IS_DURUM_RENGI(o.state)}>{ust}{iletiAltta ? null : <div className="tc-ay1-yuzen-yuva" ref={bildirimYuvasiYaz} />}</div></KabukUstYuvasi>; })()}
        {yuzen}
        {depoSekmeleri}
        {depoIsi || pv ? null : gezinme}
        {depoIsi ?? <div className="tc-ay1-gorunum" ref={gorunumRef}>
          {altGorunumAdi[gor] ? <GeriBasligi ad={altGorunumAdi[gor]!} is={b && malzemeGorunumuMu(gor) ? o.no : null} geri={() => mvYaz('prod')} /> : null}
          {gor === 'ozet' ? <Ozetim /> : null}
          {gor === 'prod' ? (
            <div className="tc-ay1-uretim">
              {/* 4294 (sürüm 3 a; 3338-6 a yerine): işler İşler sekmesinde; üstte işin satırı, altında tek satır rota, durum ve işin çipleri tek satır,
                  sayaç, tüpler, düzeltme ve Toplu giriş ilk ekranda. */}
              {b ? <SiraOnizleme is={b} don={() => bakilanYaz(null)} gec={() => isSec(bi)} sayac={`${String(bi + 1)}/${String(isler.length)}`} /> : null}
              <IsKimligi telefon is={o} oz={oz} since={since} ac={aktifAc} adim={adimSirasi} rota={{ metin: null, ac: () => rotaAc() }}
                sag={uyariCipi(false)}>
                {kaliteGorunumu ? null : sayiPaneli}
              </IsKimligi>
              {/* 685, 702: sayaç ilk ekrandadır; üstünde yalnız tek satırlık Şimdi ve numune şeridi. Bekleyen işte Şimdi'deki "İşi başlat" tekrarı yok (çubukta var). */}
              {(o.state === 'queued' && ilkGorev?.act === 'start') || (cubuk !== null && simdiTekrariMi(tekTus, ilkGorev?.act)) ? null : simdiSeridi(true)}
              {o.empty && !pv ? <IssizMalzeme bekleyen={isim.digerSayisi} ac={() => malzemeAc('gelen')} /> : null}
              {o.empty || pv || akisVar ? null : <AdimSeridi istasyon={MACHINE} emirId={tmiEmirId(o.pkg)} urunKodu={o.pkg?.partNo || null} girdi={adimGirdisi} ac={adimiAc} />}
              {/* Türün kendi paneline telefonda buradan gidilir. */}
              {akisVar && Panel ? <div className="tc-ay1-ust-dugmeler"><Dugme simge={panelSimgesi} onClick={() => ayrintiyiAc('st')}>{OT.tab || OT.short}</Dugme></div> : null}
              {kaliteGorunumu ?? sayac}
              {erkenBitir ? (
                <div className="tc-ay1-diger" role="group" aria-label="Diğer"><span className="tc-ay1-ust-yazi">Diğer</span>
                  <Orb simge={erkenBitir.simge} etiket={erkenBitir.etiket} ton={tonDurumu(erkenBitir.ton)} disabled={!!erkenBitir.kapali} basiliTutMs={1200} tetikle={() => act(erkenBitir.eylem)} erkenBirakinca={() => erkenBirakti(erkenBitir.etiket)} />
                </div>
              ) : null}
              {tezgahSeridi}
              {durumDugmeleri(true)}
            </div>
          ) : null}
          {gor === 'st' && panel ? <div className="tc-ay1-bolme">{panel}</div> : null}
          {gor === 'draw' ? <>{onizBandi}{resim}</> : null}
          {gor === 'queue' && !pv ? <div className="tc-ay1-ust-dugmeler"><Dugme simge="file" onClick={kartiKameraylaOkut} title={KART_OKUT_IPUCU}>Malzeme kartı okut</Dugme></div> : null}
          {gor === 'queue' ? kuyruk : null}
          {gor === 'queue' && isler.length === 0 ? <p className="tc-ay1-bos-not" role="status"><Simge ad="list" /><b>Bu istasyonda iş yok</b><span>Yeni iş gelince burada görünür; Benim işlerim sekmesinden size atanmış işlere bakabilirsiniz.</span></p> : null}
          {gor === 'tl' ? <>{onizBandi}{talimatlar}</> : null}
          {gor === 'steps' ? <>{onizBandi}{adimlar}</> : null}
          {gor === 'ana' ? <div className="tc-ay1-bolme">{takimKarti}{analiz}</div> : null}
          {malzemeGorunumuMu(gor) ? malzemeGorunumu(gor) : null}
          {gor === 'bild' ? <div className="tc-ay1-bolme">{pv ? null : <div className="tc-ay1-ust-dugmeler"><Dugme simge="bell" onClick={() => window.dispatchEvent(new Event(BILDIRIM_CEKMECESI_AC))}>Sistem bildirimleri</Dugme></div>}<BildirimSekmesi bilgi={{ satirlar: bildirimSatirlari, ek: bildirimEki, ekSayisi: bilgiSayisi - uyarilar.length + (planliDurus || handover ? 1 : 0) }} kapat={() => mvYaz('prod')} /></div> : null}
        </div>}
        {/* 3388 a: depo işi kendi eylem çubuğunu ve görünümlerini çizer (DepoTerminali). */}
        {depoIsi ? null : <div className="tc-ay1-alt" ref={altOlc}>
          {iletiAltta ? <div className="tc-ay1-yuzen-yuva" ref={bildirimYuvasiYaz} /> : null}
          {b && (yazanDugmeVar || akisVar) ? <YazilanIs is={o} yazar={yazanDugmeVar} /> : null}
          {cubuk}
          {gor !== 'prod' && gor !== 'bild' && !o.empty && tusGeriAl ? <GeriAlIletisi metin={tusGeriAl.metin} yap={tusGeriAl.yap} /> : null}
          {gor !== 'prod' && !o.empty ? simdikiIs : null}
          {akisSeridi}
          {pv ? gezinme : null}
        </div>}
        {pencereler}
        {bkPencere}
      </div>
    );
  }

  // 3883 madde 1: genişte Analiz, Adımlar ve İşler sekmesi yok (işler ve rota üst paneldedir; adımlar rotadan pencerede açılır).
  const genisSekmeler = sekmeler.filter((s) => s.id !== 'steps' && s.id !== 'isler' && s.id !== 'ana');
  const gecerliSekme = genisSekmeler.some((s) => s.id === tab) ? tab : genisSekmeler[0]!.id;
  // 2052-1 a: terminal şeridi kabuğun üst çubuğundadır (prototip v5); önizlemede cihaz çerçevesinin içinde kalır.
  const ustSerit = (serit: ReactNode) => (pv ? serit : (
    <KabukUstYuvasi hesapNotu={hesapNotu}><div className="tc-ay1 tc-ay1-kabukta" data-durum={IS_DURUM_RENGI(o.state)}>{serit}<div className="tc-ay1-yuzen-yuva" ref={bildirimYuvasiYaz} /></div></KabukUstYuvasi>
  ));
  const yanCizilir = yanda && !depoIsi && acilirSekme === null;
  const yanBasliklari: Partial<Record<Gorunum, string>> = { draw: 'Resim ve ölçü', tl: 'Talimatlar', st: genisSekmeler.find((s) => s.id === 'st')?.l ?? 'İş ayrıntısı', queue: 'Sıradaki', steps: 'Rota', bild: 'Bildirim', ...MALZEME_BASLIKLARI };
  const malzemePenceresi = acilirSekme === 'malz' || acilirSekme === 'gonder' ? acilirSekme : null;
  const yanIsi = yanGorunum === 'draw' && b ? b : o;
  const yanPaneli = yanCizilir ? (
    <YanPanel baslik={yanBasliklari[yanGorunum] ?? 'İş ayrıntısı'} isAdi={o.empty || yanGorunum === 'queue' || yanGorunum === 'bild' ? null : { no: yanIsi.no, op: yanIsi.op }}
      buyut={yanGorunum === 'draw' || yanGorunum === 'tl' || yanGorunum === 'st' ? () => { tabYaz(yanGorunum); acilirSekmeYaz(yanGorunum); } : null} kapat={() => yanAcikYaz(false)}>
      {b && yanGorunum === 'queue' ? <SiraOnizleme is={b} don={() => bakilanYaz(null)} gec={() => isSec(bi)} sayac={`${String(bi + 1)}/${String(isler.length)}`} /> : null}
      {yanGorunum === 'draw' || yanGorunum === 'steps' || yanGorunum === 'tl' ? onizBandi : null}
      {yanGorunum === 'draw' ? resim : null}
      {yanGorunum === 'tl' ? talimatlar : null}
      {yanGorunum === 'st' ? panel : null}
      {yanGorunum === 'steps' ? adimlar : null}
      {yanGorunum === 'queue' ? kuyruk : null}
      {malzemeGorunumuMu(yanGorunum) ? malzemeGorunumu(yanGorunum) : null}
      {yanGorunum === 'bild' ? <BildirimSekmesi bilgi={{ satirlar: bildirimSatirlari, ek: bildirimEki, ekSayisi: bilgiSayisi - uyarilar.length + (planliDurus || handover ? 1 : 0) }} kapat={() => yanSecimYaz(null)} /> : null}
    </YanPanel>
  ) : null;
  // Rıhtım düğmesi panel açıkken panelin görünümünü seçer, kapalıyken pencereyi açar.
  const ritimHali = (id: Gorunum) => (yanCizilir ? { 'aria-pressed': yanGorunum === id && !(akisVar && acikAdim !== null) } : {});
  // Bilgi sekmeleri işin üstündedir. Malzeme ve Talimatlar iş akışından açılır; akış yokken tek yolları sekmedir.
  const gezinme = (
      <nav className="tc-ay1-acilir-sekmeler tc-ay1-ritim" aria-label="Açılır sekmeler">
        {genisSekmeler.filter((s) => !akisVar || s.id !== 'tl').map((s) => (
          <button key={s.id} type="button" {...(yanCizilir ? ritimHali(s.id) : { 'aria-expanded': acilirSekme === s.id })} onClick={() => ayrintiyiAc(s.id)}>
            <Simge ad={s.simge} /><span>{acilirSekmeAdi(s)}</span>{s.n ? <em>{s.n}</em> : null}
          </button>
        ))}
        {pv || kaliteIstasyonu || akisVar ? null : <button type="button" {...(yanCizilir ? { 'aria-pressed': malzemeGorunumuMu(yanGorunum) } : {})} onClick={() => malzemeAc('gelen')}><Simge ad="layers" /><span>Malzeme</span></button>}
        <button type="button" {...ritimHali('queue')} onClick={isleriAc}><Simge ad="list" /><span>Sıradaki</span>{isRozeti ? <em>{isRozeti}</em> : null}</button>
        {o.empty ? null : <button type="button" {...ritimHali('steps')} onClick={() => rotaAc()}><Simge ad="route" /><span>Rota</span></button>}
        <button type="button" className="tc-ay1-daha-dugme" onClick={() => dahaAcikYaz(true)}><Simge ad="grid" /><span>Daha</span></button>
        <button type="button" {...ritimHali('bild')} onClick={bilgiAc}><Simge ad="bell" /><span>Bildirim</span>{bildirimSayisi ? <em data-durum={genisBildirimler.some((u) => u.ton === 'durdu') ? 'durdu' : undefined}>{rozetYazisi(bildirimSayisi)}</em> : null}</button>
        {yanSigar && !yanAcik ? <button type="button" className="tc-ay1-yan-ac" onClick={() => yanAcikYaz(true)}><Simge ad="back" /><span>Paneli aç</span></button> : null}
      </nav>
  );
  const saat = new Date(simdi);
  const AYLAR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  return (
    <div className="tc-ay1 tc-ay1-genis" data-yan={yanCizilir ? '' : undefined} data-ust-sekme={pv || depoIsi ? undefined : ''} data-basla-isigi={baslaIsigi ? '' : undefined} data-durum={IS_DURUM_RENGI(o.state)} data-dokunmatik="">
      {ustSerit(
      <header className="tc-ay1-ust">
        {((icerik: ReactNode) => (istasyonSecilir
          ? <button type="button" className="tc-ay1-yer" data-uyari={MACHINE ? undefined : ''} title="İstasyon · dokununca değişir" onClick={istasyonKutusu}>{icerik}</button>
          : <span className="tc-ay1-yer" data-uyari={MACHINE ? undefined : ''} title="İstasyon">{icerik}</span>))(<>
          <span className="tc-ay1-ust-yazi"><Simge ad="pin" boyut="k" /><span className="tc-ay1-yer-etiket">İstasyon</span></span>
          {MACHINE ? <b title={[ist.id, ist.name].filter(Boolean).join(' · ')}><span className="tc-ay1-yer-kod">{ist.id}</span>{ist.name ? <small> · {ist.name}</small> : null}</b> : <b>İstasyon seçilmedi</b>}
        </>)}
        {makineKalemi}
        <span className="tc-ay1-yer tc-ay1-kisi-kalem" title={`Operatör · ${oturum?.ad ?? ME}`}><span className="tc-ay1-ust-yazi"><Simge ad="user" boyut="k" /><span className="tc-ay1-yer-etiket">Operatör</span></span><b>{oturum?.ad ?? ME}</b></span>
        <DurumSuresi durum={o.state} since={since} />
        {pv ? <Rozet ton="uyari">Önizleme · kayıt yapılmaz</Rozet> : null}
        <span className="tc-ay1-bosluk" />
        {pv ? null : <CagriDugmesi cagrilar={cagrilar} cagir={cagirAc} ac={cagriAc} />}
        {ozetVar ? <button type="button" className="tc-ay1-simge-dugme" onClick={() => ovYaz('ozetim')} title="Özetim" aria-label="Özetim"><Simge ad="user" /></button> : null}
        <button type="button" className="tc-ay1-simge-dugme" onClick={() => awayYaz(true)} title="Uzak mod" aria-label="Uzak mod"><Simge ad="expand" /></button>
        {/* 3883 madde 8, 9: kart el okuyucuyla ya da başlatma penceresindeki "Kamerayla okut" ile okunur; çağrı düğmesi üst çubukta yok. */}
        {/* 2052-1 a (prototip v5): bağlantı durumu saatin altında; vardiya satırı yer varsa yanında. */}
        <span className="tc-ay1-saat tc-ay1-saat-buyuk" role="timer" title={hesapNotu} aria-label={`Saat ${iki(saat.getHours())}:${iki(saat.getMinutes())} · ${vardiyaMetni}`}><b>{iki(saat.getHours())}:{iki(saat.getMinutes())}</b><span className="tc-ay1-saat-alt"><small><span className="tc-ay1-saat-tarih">{GUN_ADLARI[saat.getDay()]} {saat.getDate()} {AYLAR[saat.getMonth()]} · </span><span className="tc-ay1-saat-uzun">Vardiya </span>{vardiyaKisa}{vardiyaKalan ? <> · <span className="tc-ay1-saat-uzun">bitişe </span>{vardiyaKalan}</> : null}</small><BaglantiDurumu /></span></span>
      </header>,
      )}
      {depoSekmeleri}
      {depoIsi ?? <>
      {pv ? null : gezinme}
      <IsKimligi is={o} oz={oz} since={since} ac={aktifAc} sira={{ n: acikIsler, ac: isleriAc }}
        rota={{ metin: rotaKisaMetni(emrinAdimlari, tmiIsEmriId(o.pkg)), ac: () => rotaAc() }} />
      {/* 4637 F (kart a 20.12): solda bilgi (Şimdi, tezgâh, sayı), sağda tuş sütunu; ayrıntılar üstteki sekmelerden, malzeme ve talimat alttaki iş akışından açılır.
          Kalite istasyonunda kalite görünümü sol alanın tamamıdır, sayım tuşu yoktur. */}
      <div className="tc-ay1-f" data-kalite={kaliteGorunumu ? '' : undefined}>
        <section className="tc-ay1-sahne tc-ay1-f-sol" aria-label="Üretim">
          {simdiSeridi(false)}
          {kaliteGorunumu ?? sayiAlani}
          {tezgahSeridi}
        </section>
        <section className="tc-ay1-f-sag" aria-label="Tuşlar">
          {kaliteGorunumu ? null : devamTusu ?? (bitirmeyeYonlendir
            ? <HedefDolduTuslari etiket={doluBitir} kapali={!!o.empty} bitir={() => act('finish')} erken={() => erkenBirakti(doluBitir)} tuslar={anaTuslar.filter((t) => t.simge !== 'plus')} />
            : <SayimTuslari tuslar={anaTuslar} />)}
          {/* 4696: Geri al Düzelt başlığının yerine çizilir, akışta yer tutmaz; art arda sayarken tuşlar yerinden oynamaz. */}
          {kaliteGorunumu ? null : (
            <div className="tc-ay1-duzelt-yuva">
              {tusGeriAl ? <GeriAlIletisi metin={tusGeriAl.metin} yap={tusGeriAl.yap} /> : null}
              {duzeltTuslari.length ? <SayimTuslari tuslar={duzeltTuslari} etiket="Düzelt" /> : null}
            </div>
          )}
          {durumDugmeleri(false)}
        </section>
        {yuzen}
      </div>
      {akisSeridi}
      {pv ? gezinme : null}
      {yanPaneli}
      {malzemePenceresi === null ? null : (
        <Pencere acik kapat={() => acilirSekmeYaz(null)} tur="yan" baslik={o.empty ? MALZEME_BASLIKLARI[malzemePenceresi] : `${MALZEME_BASLIKLARI[malzemePenceresi]} · ${o.no}`}>{malzemeGorunumu(malzemePenceresi)}</Pencere>
      )}
      <Pencere acik={acilirSekme !== null && malzemePenceresi === null} kapat={() => acilirSekmeYaz(null)} tur="yan" genis baslik={o.empty ? 'İş ayrıntısı' : `${o.no} · ${o.op}`}>
        <div className="tc-ay1-acilir-govde">
          <Sekmeler etiket="İş ayrıntısı" secili={gecerliSekme} sec={(a) => { tabYaz(a); acilirSekmeYaz(a); }}
            sekmeler={genisSekmeler.map((s) => ({ anahtar: s.id, baslik: s.n ? `${acilirSekmeAdi(s)} (${String(s.n)})` : acilirSekmeAdi(s), simge: s.simge }))} />
          {gecerliSekme === 'draw' || gecerliSekme === 'steps' || gecerliSekme === 'tl' ? onizBandi : null}
          <div className="tc-ay1-bolme" role="tabpanel" tabIndex={0} aria-label="İş ayrıntısı içeriği">
            {gecerliSekme === 'st' ? panel : null}
            {gecerliSekme === 'tl' ? talimatlar : null}
            {gecerliSekme === 'draw' ? resim : null}
          </div>
        </div>
      </Pencere>
      {/* Dik tablette Özetim ve Uzak mod üst çubuğa sığmaz; ikisi buradadır. */}
      {dahaAcik ? (
        <Pencere acik kapat={() => dahaAcikYaz(false)} baslik="Diğer görünümler">
          <div className="tc-ay1-daha">
            {ozetVar ? <button type="button" onClick={() => { dahaAcikYaz(false); ovYaz('ozetim'); }}><Simge ad="user" /><span>Özetim</span></button> : null}
            <button type="button" onClick={() => { dahaAcikYaz(false); awayYaz(true); }}><Simge ad="expand" /><span>Uzak mod</span></button>
          </div>
        </Pencere>
      ) : null}
      </>}
      {pencereler}
      {bkPencere}
    </div>
  );
}

const YAN_GORUNUMLER: ReadonlySet<Gorunum> = new Set(['draw', 'tl', 'st', 'queue', 'steps', 'bild', 'malz', 'gonder']);
const MALZEME_BASLIKLARI = { malz: 'Malzeme', gonder: 'Malzeme' } as const;
const BASLA_ISIGI_MS = 1600;
const malzemeGorunumuMu = (g: Gorunum): g is 'malz' | 'gonder' => g === 'malz' || g === 'gonder';
const KART_OKUT_IPUCU = 'İş kartı okut: malzeme kartının karekodunu kamerayla okutup işi açar';

const IS_DURUM_RENGI = (s: string) => ({ queued: 'sirada', setup: 'ayar', running: 'calisiyor', paused: 'durakli', stopped: 'durdu', done: 'bitti' } as const)[s as 'queued'] ?? 'sirada';



// 1979 (2003 c): planda bölünmüş adımın payları terminalde. Kişinin kendi payı önde, "Payın N, saydığın M" (aşan "+K fazla"); öteki
// paylar adlarıyla. Makine payında sayılan bilinmiyorsa (sayım makine tutana dek) yalnız adet. Bölünmemiş adımda çip çıkmaz.
// 3771 a: yetkili çağrısı işin CORE emri ve adımı içindir; CORE dışı işte çağrı yok.
const ALISMA_GUVENCE_EYLEMI: Record<GuvenceEylemi, 'baslat' | 'devam' | 'bitir' | 'durus' | 'hurda'> = {
  start: 'baslat', resume: 'devam', restart: 'devam', stop: 'durus', finish: 'bitir', scrap: 'hurda',
};
const kartCagrisi = (p: Parameters<typeof tmiEmirId>[0]): { emirId: number; isEmriId: number | null } | null => {
  const emirId = tmiEmirId(p);
  return emirId === null ? null : { emirId, isEmriId: tmiIsEmriId(p) };
};
export function PayCipi({ emirId, isEmriId }: { emirId: number | null; isEmriId: number | null }) {
  const benim = useOturum().data?.id ?? null;
  const [paylar, paylarYaz] = useState<AdimPaylariCevabi['paylar']>([]);
  useEffect(() => {
    paylarYaz([]);
    if (emirId === null || isEmriId === null) return;
    let canli = true;
    api.get<AdimPaylariCevabi>(`/adimli-emirler/${String(emirId)}/is-emirleri/${String(isEmriId)}/paylar`)
      .then((c) => { if (canli) paylarYaz(c.paylar); })
      .catch(() => undefined);
    return () => { canli = false; };
  }, [emirId, isEmriId]);
  if (paylar.length === 0) return null;
  const kendi = paylar.find((p) => p.kisi !== null && p.kisi.id === benim) ?? null;
  const oteki = paylar.filter((p) => p !== kendi).map((p) => `${(p.kisi ?? p.makine)?.ad ?? ''} ${p.sayilan === null ? String(p.adet) : `${String(p.sayilan)}/${String(p.adet)}`}`);
  return (
    <div className="tc-ay1-malzeme-cip" role="status" aria-label="Plandaki paylar">
      <Simge ad="users" boyut="k" />
      {kendi ? <b>{`Payın ${String(kendi.adet)}, saydığın ${String(kendi.sayilan ?? 0)}${(kendi.fazla ?? 0) > 0 ? ` (+${String(kendi.fazla)} fazla)` : ''}`}</b> : <span>Paylar</span>}
      {oteki.length > 0 ? <span>{oteki.join(' · ')}</span> : null}
    </div>
  );
}

