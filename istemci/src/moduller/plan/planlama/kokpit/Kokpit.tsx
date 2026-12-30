import { useSearchParams } from 'react-router-dom';
import { Suspense, lazy, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Dugme, DurumKutusu, OnayPenceresi, Simge, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { calismaOku, planGuncel } from '../durum.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { TESIS_SAAT_DILIMI, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { zamanMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { isTasiOnizle, useOtomatikUygula } from '../motor/atolye/gonder.ts';
import { useBekleyenUygula } from '../motor/coz.ts';
import { useCanliPlan } from '../motor/fark.ts';
import { bitenler, derle, girdiKur, planOku, plandanBitenler, saatYaz } from '../motor/kurallar.ts';
import { useAn } from '../motor/saat.ts';
import { SeritYuvasi } from '../motor/ust/yuva.ts';
import { girdiSaati, girdidenSaat } from '../ic/veri/kurallar.ts';
import { EmirKisaSaglayici, emirKisaltici, useEmirNo } from '../ortak/emir-no.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { AdimSorunu } from './AdimSorunu.tsx';
import { ElleBol, type BolOnizlemeIstegi } from './ElleBol.tsx';
import { BolOnayi, BolSuzgeci } from './BolOnayi.tsx';
import { bolOnizlemesiKur } from './bol-onizleme.ts';
import { PayBirlestir } from './PayBirlestir.tsx';
import { Ayarlar } from './Ayarlar.tsx';
import { PersonelUyarisi } from './PersonelUyarisi.tsx';
import { KisiCakismasi } from './KisiCakismasi.tsx';
import { kisiCakismalari } from './kisi-cakismasi.ts';
import { useBitinceBildir } from './bitince-bildir.ts';
import { KAYNAK_KISITLARI, ayarTaslagi, emirYonu, kaynakAdi, kaynakSecimi, planYonu, secimAdi } from '../ayarlar/alanlar.ts';
import { TabloAraci, useTablo } from './Tablo.tsx';
import { siralaGecikme, siralaPlan } from './tablo.ts';
import { HUCRE_ROZET_EN, hucreKipi, YOGUN_OK_ACIKLAMASI, YOGUN_SATIR, gorunenSatirSayisi, KADEME_YAZISI, kademe, siparisGruplari, siparisOzeti, ufkaSigmaz, ufkaSigmayanSayisi, type SiparisGrubu } from './yogunluk.ts';
import { Kapasite } from './Kapasite.tsx';
import { OlcekSeridi } from '../../../../ortak/gantt/OlcekSeridi.tsx';
import { Engeller } from './Engeller.tsx';
import { engelOzeti, engeller } from './engeller.ts';
import { ufukGunu } from '../ufuk-olcegi.ts';
import { DegisiklikOzeti, Degisiklikler } from './Degisiklikler.tsx';
import { DunleKarsilastir, type DunleHayaleti } from './DunleKarsilastir.tsx';
import { useSatirEtkisi } from './satir-etkisi.ts';
import { bekleyenDegisiklikleri, degisiklikler, gelenEmirleri, gelenler, gerideEmirleri, gorunumdeBekleyenler, guncellemeEtkisi, type Degisiklik } from './degisiklikler.ts';
import { onayIstegiAl, onayIstegiVar } from './istek.ts';
import {
  SAAT_ENI, adimBeklemeleri, adimKimligi, agacNotlari, emirNotlari, sonDurumYazisi, ustBeklemeleri, kolNotlari, sigdirma, yakinOlcegi, adimEkleri, aramaUyar, firmaYazilari, kismiPlanli, modelKur, olcekKomsusu, sayim, sorunlular, suAndakiDurus, sureYaz, tasimaSaati, tasinabilir, fasonMu, uzakMi,
  type EmirDurumu, type KokpitEmri, type KokpitModeli, type KokpitOlcegi, type TurAdayi, isSuzgecleri, type IsSuzgeci,
} from './kurallar.ts';
import { Matris, darEkran, type MatrisDuzeni } from './Matris.tsx';
import { GenelBakis } from './GenelBakis.tsx';
import { ATAMA_OKUNAMADI, kuyruklar } from './PlanSirasiBakis.tsx';
import { usePlanKisileri } from './plan-kisileri.ts';
import { grupSayisi, KAYNAK_CSV_BASLIKLARI, kaynakCsv, kaynakGorunumu } from './plan-sirasi-bakis.ts';
import { csvIndir } from '../../../../ortak/veri/csv.ts';
import { isSatirlari } from './is-gorunumu.ts';
import { pencereDeposuKur } from './pencereDeposu.ts';
import { HucrePaneli } from './HucrePaneli.tsx';
import { ODAK_PAYI, Tahta, type CanliYer, type OkKipi } from './Tahta.tsx';
import { GuncellemeSonucu } from './GuncellemeSonucu.tsx';
import { guncellemeOzeti, islenecekYeniler, yeniEmirSonucu, yeniEmirleri } from './guncelleme-ozeti.ts';
import { Liste } from './Liste.tsx';
import { SiparisOzeti, satirBirincilIster } from './SiparisOzeti.tsx';
import { adimMalzemeAnlari, emirMalzemeleri } from './malzeme.ts';
import { planaAlOnizle } from './plana-al.ts';
import { dizmeIsleri, sonDegisiklikleriGeriAl, taslakOzeti, useTaslak, type TaslakYazici } from './taslak.ts';
import { SAATSIZ, TUM_PLAN_NOTU, calismayaUygula, hareketleriUygula, iyimserKatman, tumPlanDiziliyor } from './iyimser.ts';
import { SECIM_BEKLIYOR, TaslakSeridi, seritVarMi } from './TaslakSeridi.tsx';
import { tasimaSonucu, tasinanIsler, type TasimaSonucu } from './tasima-sonucu.ts';
import type { Hareket } from './yazma-sirasi.ts';
import { YayinIsaretleri, type YayinSatiri } from './yayin.ts';
import { useYayin } from './yayin-okuma.ts';
import { YayinKapisi, YayinSeridi } from './YayinSeridi.tsx';
import { AdimPanosu } from './AdimPanosu.tsx';
import { adimSayimlari } from './pano.ts';
import { gerideOzeti } from './plan-gercek.ts';
import { ADIM_NEDENLERI_ISLEMI, AdimNedenleriSaglayici, useAdimNedeniOkumasi } from './adim-nedenleri.ts';
import { HazirlikBaglami, hazirliksizOzeti, useHazirlikOzeti } from './hazirlik.ts';
import { DISARIDA_NOTU, cikarilabilirler, cikarilanSayisi, cikarmaIletisi, disaridaKalanlar } from './plandan-cikar.ts';
import { EmirAdimlari, SiraSeridi, type GeriOzeti, type PlanlaDurumu, type PlanlaIstegi, type YerlestirmeHedefi } from './Yerlestirme.tsx';
import { ilkKart, kartAnahtari, kokCozucu, siparisAramasi, siraKartlari } from './yerlestirme.ts';
import { Tur, type TurDurumu } from './Tur.tsx';
import { Yol } from './Yol.tsx';
import { eksikPlanlanacaklar, yenidenPlanlanacaklar } from './yol.ts';
import { BastanKur } from './BastanKur.tsx';
import { PlanSirasi, type GosterilenIs } from './PlanSirasi.tsx';
import { basaAl, elleSira, emirBilgileri, siraKomutu, siraliKartlar } from './plan-sirasi.ts';
import { BastanKurSonucu } from './BastanKurSonucu.tsx';
import { bastanOlcusu, ilkSecim, kilitIhlaliAyir, type BastanKurKapsami } from './bastan-kur.ts';
import { KilitIhlali } from './KilitIhlali.tsx';
import { isAdi, kilitKaydi, KilitKaydiSatiri } from './KilitKaydi.tsx';
import { useAyrilmaUyarisi } from '../../../../ortak/rota/ayrilma-uyarisi.tsx';
import { istasyonaBirak, istasyonSiralari, type BirakmaYeri } from './istasyon-sirasi.ts';
import { tasinanaKay, useSeritUstu } from './serit-yeri.ts';
import { ORTAK_SABIT, sirayaRet, siraSonucu } from './siraya-birakma.ts';
import { OrtakSabitSatiri } from './SiraSonucu.tsx';
import { dikeyGorunumeGetir } from './dikey-gorunum.ts';
import { Acilir, Sayi } from './Acilir.tsx';
import { BOLUM_ADI, DURUMLAR, DURUM_ADI, IS_SUZGECLERI, GOZLER, ONIZLEME_EN_AZ, ONIZLEME_PAYI, SIGDIRMA_ENI, TUR_ACIK, YON_ACIKLAMASI, YON_ADI, tahtasiz, tutuluyor, yazimda, type Goz, type LdGorunum } from './kokpit-sabitleri.ts';
import { BAKIS_NOTU, BAKISLAR, KIP_NOTU, KIPLER, gorunumOku, gorunumYaz, type KokpitBakisi, type KokpitGorunumu } from './kokpit-gorunum.ts';
import { useKokpitOlcegi } from './olcek.ts';
import { useHucrePaneli } from './hucre-paneli.ts';
import { useKokpitTercihleri } from './tercihler.ts';
import { YolIzi } from './YolIzi.tsx';
import { GerideRozeti, HazirlikRozeti } from './Rozetler.tsx';
import './kokpit.css';

// Motor menüde değildir (4246 a): okunur tahtası, haritası ve özeti buradan açılır.
const MOTOR_TAHTASI = 'Motor tahtası';
const MOTOR_TAHTASI_NOTU = 'Planın okunur tahtası, haritası ve özeti';

// Kokpit (kart 3151, 3282, 3297): planın tek yeri. Gövde yukarıdan aşağı akar (3297 a): 1 sipariş kartları sırasıyla (3297-5 a), 2 seçilen kartın emirleri
// ve operasyonları (seç-yerleştir), 3 tam genişlik tahta. Ayarlar tahtanın üstüne açılır; yanında yer tutmaz. Planlayanın kararları kişinin taslağına yazılır (3282 1d): taşıma, plana alma, ayar ve emrin
// yönü taslak komutudur, plan taslağın görünümünde yeniden dizilir, ortak çalışma canlıya alana ya da onaya gönderene kadar değişmez. Geri son değişikliği taslaktan
// alır. Planı etkileyen değişiklikler plan şeridindeki listededir (3317 a); Canlıya al (yetkisi olmayanda Onaya gönder) üst çubuğun altında canlıya
// alma şeridini açar (4838): onaya gönderme, müdür onayı ve canlıya alma yalnız buradadır (3282-4 a), kişinin taslağıyla birlikte tek düğmedir.

// 3B görünümü three'yi getirir; Planlama açılırken değil, 3B seçilince yüklenir.
const Kokpit3B = lazy(async () => ({ default: (await import('./Kokpit3B.tsx')).Kokpit3B }));
// 4402: Plan menüsünün üç fiili aynı kalıpla anlatılır: ne zaman kullanılır, neyi değiştirir, neyi korur (kullanıcının metni).
const GUNCELLE_NOTU = 'Yeni emir, adet, süre, rota ya da bitiş kaydı geldiğinde. Değişenler işlenir; tezgâh sırası korunur, saatler kayabilir; kilitli ve başlamış iş yerinde kalır.';
const PLANSIZ_NOTU = 'Yeri olmayan emirler boşluklara yerleşir; öteki işlerin sırası korunur, saatleri kayabilir.';
const BASTAN_NOTU = 'Kişi, tezgâh ya da öncelik değiştiğinde ya da sıra da yeniden kurulsun istendiğinde. Kapsamı ve kilitleri pencerede seçersiniz.';

export function Kokpit(o: PlanlamaEkranOzellikleri) {
  if (!o.calisma) return <div className="tc-pyq"><DurumKutusu durum="bos" mesaj="Henüz plan yok. Plan, Planlama motoru sayfasında kurulur." /></div>;
  return <Taslakli {...o} c={o.calisma} />;
}

// Taslak varken gösterilen çalışma taslağın görünümüdür; yoksa ortak çalışma. Yazamayan taslak açmaz.
function Taslakli(o: PlanlamaEkranOzellikleri & { c: PlanlamaCalismasi }) {
  const { bildir } = useBildirim();
  const yazabilir = o.yetki.planYaz && o.komut !== null;
  const tk = useTaslak(yazabilir, (ileti) => { bildir('hata', ileti); }, undefined, o.c);
  // Görünüm sunucunun kayıt biçimidir; ortak çalışma gibi okunur (eksik alan boş dizi ve varsayılan olur).
  const ham = tk.cevap?.taslak ? tk.cevap.calisma : null;
  const gorunum = useMemo(() => (ham === null ? null : calismaOku(ham)), [ham]) ?? o.c;
  return <Sayfa {...o} c={gorunum} taslak={yazabilir ? tk : null} />;
}

interface Onay { aday: TurAdayi; ileti: string; turda: boolean; baslik: string; dugme: string; yonGeri?: boolean }

const listedeSecimKalir = (): void => undefined;
const BOS_HAREKET: readonly Hareket[] = [];
// Taşınan iş yeni yerinde bu kadar süre çerçeveli kalır.
const TASINDI_MS = 5000;
// Okla taşıma çeyrek saate oturur: ilk yerine dönen iş yuvarlama kadar kaymış görünebilir.
const OK_YERINDE_SAAT = 0.126;

function Sayfa(o: PlanlamaEkranOzellikleri & { c: PlanlamaCalismasi; taslak: TaslakYazici | null }) {
  const { c, komut, yetki, sec: ortakSec, taslak } = o;
  const { bildir } = useBildirim();
  const emirKaynagi = o.depo.durum?.emirler ?? null;
  const emirNo = useEmirNo(o.depo.receteRotaKaydi, emirKaynagi);
  const p = useMemo(() => planOku(c), [c]);
  const an = useAn();
  const bugun = tesisGunu(an);
  const firma = useMemo(() => (emirKaynagi ? firmaYazilari(c, emirKaynagi, bugun) : null), [c, emirKaynagi, bugun]);
  // 3663: adım panosunun sayımı (süren adımın sağlam adedi); durum okunamadıysa yok, panoda yalnız plana göre ilerleme yazılır.
  const adimSayim = useMemo(() => (emirKaynagi ? adimSayimlari(c, emirKaynagi) : null), [c, emirKaynagi]);
  const biten = useMemo(() => (emirKaynagi ? bitenler(emirKaynagi, c.D) : plandanBitenler(c, p)), [c, p, emirKaynagi]);
  const cx = useMemo(() => derle(girdiKur(c, biten, an)), [c, biten, an]);
  const mSunucu = useMemo(() => modelKur(c, p, cx, emirNo), [c, p, cx, emirNo]);
  const cakismalar = useMemo(() => kisiCakismalari(c, p, cx), [c, p, cx]);
  // 3792: Planda böl > Etkisini gör: sunucunun bölünmüş planı tahtada taslak olarak görünür (plan değişmez); eski model karşılaştırma içindir.
  const [bolIstegi, setBolIstegi] = useState<BolOnizlemeIstegi | null>(null);
  const mOn = useMemo(() => {
    if (bolIstegi === null) return null;
    const cOn = { ...c, plan: { ...bolIstegi.plan, dataVer: typeof bolIstegi.plan['dataVer'] === 'number' ? bolIstegi.plan['dataVer'] : c.dataVer } } as PlanlamaCalismasi;
    const pOn = planOku(cOn);
    return pOn === null ? null : modelKur(cOn, pOn, cx, emirNo);
  }, [bolIstegi, c, cx, emirNo]);
  // 5518: saati daha hesaplanmamış taşımalar yeni yerinde çizilir. taban: okla bekletilen taşıma dışındakiler; ok komutu ona göre kurulur ki
  // dört basış tek taşımanın sonucunu yazsın.
  const hareketler = taslak?.sira.hareketler ?? BOS_HAREKET, bekletilen = taslak?.sira.bekletilen ?? BOS_HAREKET;
  const taban = useMemo(() => ({ ...hareketleriUygula(mOn ?? mSunucu, hareketler), c: calismayaUygula(c, hareketler) }), [mOn, mSunucu, c, hareketler]);
  const gorunen0 = useMemo(() => (bekletilen.length === 0 ? taban : { ...hareketleriUygula(mOn ?? mSunucu, [...hareketler, ...bekletilen]), c: calismayaUygula(taban.c, bekletilen) }), [taban, mOn, mSunucu, hareketler, bekletilen]);
  const { m, saatsiz, c: cSira } = gorunen0;
  const malzeme = useMemo(() => emirMalzemeleri(c, p, o.depo.acikSiparisler, cx.now), [c, p, o.depo.acikSiparisler, cx.now]);
  const malzemeAni = useMemo(() => adimMalzemeAnlari(malzeme, m.emirler), [malzeme, m.emirler]);
  const zaman = useCallback((t: number) => (saatsiz.has(t) ? SAATSIZ : saatYaz(c.D, t)), [c, saatsiz]);
  const bolOn = useMemo(() => (bolIstegi !== null && mOn !== null ? bolOnizlemesiKur(mSunucu, mOn, bolIstegi.isId, zaman) : null), [bolIstegi, mOn, mSunucu, zaman]);
  // Önizleme sürerken tahta salt okunurdur ve Canlıya al kapalıdır.
  const salt = bolOn !== null;
  // Telefonda önizleme "yalnız etkilenen tezgâhlar" süzgeciyle açılır; süzgeç yalnız tahtanın satırlarını daraltır.
  const [bolSuz, setBolSuz] = useState(darEkran);
  const mTahta = useMemo(() => (bolOn !== null && bolSuz && bolOn.tezgahlar.size < m.tezgahlar.length ? { ...m, tezgahlar: m.tezgahlar.filter((t) => bolOn.tezgahlar.has(t.id)) } : m), [m, bolOn, bolSuz]);
  const saatGirdisi = useMemo(() => ({ yaz: (t: number) => girdiSaati(c.D, t), oku: (v: string) => girdidenSaat(c.D, v) }), [c]);
  const emir = useMemo(() => new Map(m.emirler.map((e) => [e.id, e])), [m]);

  const [goz, setGoz] = useState<Goz>('T');
  const kok = useRef<HTMLDivElement | null>(null);
  const { olcek, setOlcek, odak, setOdak, saatEni, setSaatEni, olcekSec, inisSigdir, pencereGenislet, simdikiEn, yakinlas } = useKokpitOlcegi(m.bas, kok);
  // Telefonda gün gün tablo dardır; adım adım düzen açılır.
  const [duzen, setDuzen] = useState<MatrisDuzeni>(() => (darEkran() ? 'Y' : 'A'));
  const [ara, setAra] = useState('');
  const [suz, setSuz] = useState<Exclude<EmirDurumu, 'iyi'> | IsSuzgeci | null>(null);
  // Gantt dilim 1 (T1): "Ufka sığmayan" rozetine basınca yalnız ufku aşan emirler görünür.
  const [ufukSuz, setUfukSuz] = useState(false);
  // 4236 K1: plana göre geride süren işlerin emirleri süzgeci.
  const [gerideSuz, setGerideSuz] = useState(false);
  // 4236 K2: başlatmayı durduran hazırlığı eksik, yakında başlayacak işlerin emirleri süzgeci.
  const [hazirlikSuz, setHazirlikSuz] = useState(false);
  // Dilim 3 (E): kademe çubuğuna basınca inilen sipariş ve emir; yol izi buradan çizilir ve geri döner.
  const [eOdak, setEOdak] = useState<{ siparis: string | null; emir: string | null }>({ siparis: null, emir: null });
  const { dokunmatik, satirBoyu, satirBoyuSec, genelAcik, genelSec } = useKokpitTercihleri();
  // Genel bakış şeridinde tahtanın görünen aralığı ve şeritten istenen kaydırma.
  const [pencereDeposu] = useState(pencereDeposuKur);
  const [onceAcik, setOnceAcik] = useState(false);
  // 4236 K4: seçilen andaki onaylı planla karşılaştırma paneli; onaylı planı okuyabilene.
  const [dunAcik, setDunAcik] = useState(false);
  const [dunEski, setDunEski] = useState<DunleHayaleti | null>(null);
  const dunOkur = yetki.islemVar('plan.oku') || yetki.islemVar('plan.yaz');
  const [goster, setGoster] = useState<string | null>(null);
  const [tur, setTur] = useState<TurDurumu | null>(null);
  const [onay, setOnay] = useState<Onay | null>(null);
  const [oneri, setOneri] = useState<TurAdayi | null>(null);
  // Canlıya alma şeridi adrestedir (`?sayfa=onay`): bildirim bağlantısı ve Stüdyo'nun "Kokpit'te aç"ı onu açık getirir, geri düğmesi kapatır.
  const [sorgu, sorguYaz] = useSearchParams();
  const onayAcik = sorgu.get('sayfa') === 'onay';
  const setOnayAcik = useCallback((acik: boolean): void => {
    sorguYaz((q) => { const y = new URLSearchParams(q); if (acik) y.set('sayfa', 'onay'); else y.delete('sayfa'); return y; });
  }, [sorguYaz]);
  // Kokpit tek görünümdür: liste ortada düzeni (3414 b). Bölümlü eski düzen ekrandan açılmaz; yalnız adresle (`?duzen=klasik`) açılır.
  const klasik = sorgu.get('duzen') === 'klasik';
  const duzenSec = useCallback((k: boolean): void => {
    sorguYaz((q) => { const y = new URLSearchParams(q); if (k) y.set('duzen', 'klasik'); else y.delete('duzen'); return y; });
  }, [sorguYaz]);
  // 4568: Plan sırası tam sayfa (Gantt gizlenir, liste sayfayla kayar); adreste `?sira=tam`, geri tuşu ve yer imi çalışır.
  const siraTam = sorgu.get('sira') === 'tam';
  const siraTamSec = useCallback((t: boolean): void => {
    sorguYaz((q) => { const y = new URLSearchParams(q); if (t) y.set('sira', 'tam'); else y.delete('sira'); return y; });
  }, [sorguYaz]);
  // Tam sayfa Esc ile kapanır; açık menü, pencere ya da yazım alanı Esc'i önce kendisi alır.
  useEffect(() => {
    if (!siraTam) return undefined;
    const tus = (ev: globalThis.KeyboardEvent): void => { if (ev.key === 'Escape' && !ev.defaultPrevented && !yazimda() && document.querySelector('.tc-pyq-menu, [role="dialog"]') === null) siraTamSec(false); };
    window.addEventListener('keydown', tus);
    return () => { window.removeEventListener('keydown', tus); };
  }, [siraTam, siraTamSec]);
  const [butunTezgahlar, setButunTezgahlar] = useState(false);
  // 3493 b: liste düzeninin görünümü. Emirler: emir satırlı Gantt ağacı (açılır kapanır); Tezgâhlar: tezgâh tahtası; Siparişler: sipariş tablosu.
  // 4662: tek seçici (bakış x kip). Gantt kipinde bakış eski liste düzeni görünümüdür (İstasyonlar = Tezgâhlar tahtası).
  const [gorunum, setGorunum] = useState<KokpitGorunumu>(gorunumOku);
  const gorunumSec = (y: Partial<KokpitGorunumu>): void => { const g = { ...gorunum, ...y }; setGorunum(g); gorunumYaz(g); };
  const ldGorunum: LdGorunum = gorunum.bakis === 'emir' || gorunum.bakis === 'siparis' ? gorunum.bakis : 'tezgah';
  const planKisileri = usePlanKisileri(c, gorunum.bakis === 'kaynak');
  const [agacAcik, setAgacAcik] = useState<ReadonlySet<string>>(() => new Set());
  const agacAc = useCallback((id: string): void => { setAgacAcik((o) => { const y = new Set(o); if (y.has(id)) y.delete(id); else y.add(id); return y; }); }, []);
  const [siparisAcik, setSiparisAcik] = useState<ReadonlySet<string>>(() => new Set());
  const siparisAc = useCallback((kok: string): void => { setSiparisAcik((o) => { const y = new Set(o); if (!y.delete(kok)) y.add(kok); return y; }); }, []);
  const onayIstendi = useRef(onayIstegiVar());
  const [ayarAcik, setAyarAcik] = useState(false);
  // Duruş ve mesai bölümü (3282 2a-1, 2a-2): üst şeritteki düğmeyle açılır (ayrıntı sütunu boşken yer tutmaz: tahta dar kalmasın); açılınca seçim
  // kalkar, ayar paneli kapanır.
  const [kapasiteAcik, setKapasiteAcik] = useState(false);
  // Engeller paneli (3457-1 A): son planın engelleri; Ayarlar ve Duruş ve mesai ile aynı yerdedir, biri açılınca öteki kapanır.
  const [engelAcik, setEngelAcik] = useState(false);
  const [sorunTezgahi, setSorunTezgahi] = useState<{ tezgah: string; n: number } | null>(null);
  // Sorun bildirilen adım (3335-3b); paneli Ayarlar ve Duruş ve mesai ile aynı yerdedir, biri açılınca öteki kapanır.
  const [sorunAdimi, setSorunAdimi] = useState<string | null>(null);
  // Elle bölünen adım (3488 c); paneli öteki panellerle aynı yerdedir, onlar açıksa önce onlar görünür.
  const [bolAdimi, setBolAdimi] = useState<string | null>(null);
  // 4288: Plan sırasından seçilen parça sayısı; panel o sayıda eşit parçayla açılır.
  const [bolParca, setBolParca] = useState<number | null>(null);
  // 3751: telefonda pay kartından açılan birleştirme alt sayfasının payı.
  const [birlesPayi, setBirlesPayi] = useState<string | null>(null);
  // Üst şeritteki yön düğmesi paneli o yönle açar ve etkisini hesaplatır; geçerli yönün düğmesi paneli yön bölümüyle açar (ölü tıklama olmasın).
  const [ayarYon, setAyarYon] = useState<'ileri' | 'geri' | null>(null);
  // Ayarın etkisi Uygula ya da Vazgeç beklerken canlıya alma kapısı kapanır: ekranda tek birincil kalır.
  const [ayarEtkisi, setAyarEtkisi] = useState(false);
  // Sıra şeridinde seçili kart (kök emir); seçilmediyse yerleşmesi eksik ilk kart. Tahtadan ya da listeden emir seçilince kart onu izler.
  const [kart, setKart] = useState<string | null>(null);
  // 3330: kart açıkça seçilince tahtada vurgulanır; Esc, karta yeniden basma ve boş tahta alanı vurguyu kaldırır, kart bölümde kalır.
  const [vurgu, setVurgu] = useState(false);
  // Planı etkileyen değişiklikler (3317 a): plan şeridinin altında açılan liste; süzgeç seçili kartın satırlarını bırakır.
  const [degisiklikAcik, setDegisiklikAcik] = useState(false);
  const [degisiklikSuzgeci, setDegisiklikSuzgeci] = useState(false);
  const yuva = useContext(SeritYuvasi);
  // Seç-yerleştir: seçili adımın uygun tezgâhları ve boş yerleri (tahta işaretler).
  const [yerHedefi, setYerHedefi] = useState<YerlestirmeHedefi | null>(null);
  const [tasinacak, setTasinacak] = useState<string | null>(null);
  // Plan menüsünün "Seçili siparişi yerleştir" satırı (3335-2): seçili kartın sıradaki plansız emrine giden istek ve o emrin menüye bildirdiği durum.
  const [planla, setPlanla] = useState<PlanlaIstegi | null>(null);
  const [planlaDurumu, setPlanlaDurumu] = useState<PlanlaDurumu | null>(null);
  const [digerAcik, setDigerAcik] = useState(false);
  // 3600: Baştan kur penceresi; açılış kapsamı menüden gelir (Seçili siparişi baştan kur: o sipariş işaretli).
  // Son baştan kurun kalıcı Geri al satırı (Arayüz Y9): sonraki plan değişikliğine ya da Kapat'a dek durur; kısa ömürlü bildirim yetmez.
  const [sonBastanKur, setSonBastanKur] = useState<{ ileti: string; onceki: number; genis: boolean } | null>(null);
  // 5518: canlıda sabit olduğu için sıraya girmeyen iş.
  const [sabitRet, setSabitRet] = useState<string | null>(null);
  const [kilitIhlaliKapali, setKilitIhlaliKapali] = useState(false);
  const [bastanKur, setBastanKur] = useState<{ kapsam: BastanKurKapsami; secili: string[]; seciliEmir?: string[] } | null>(null);
  // 4211: plan sırası listesinde işaretlenen sipariş ve emir satırları ("k:<kart>", "e:<emir>"); seçim çubuğunun eylemleri bunlara gider.
  const [listeSecimi, setListeSecimi] = useState<ReadonlySet<string>>(() => new Set());
  // Görünüm ve ölçek seçenekleri bir düğmenin ardındadır (3414); tahta dışı bir görünüm seçiliyken açık durur.
  const [gorunumAcik, setGorunumAcik] = useState(false);
  useEffect(() => { onayIstegiAl(); if (onayIstendi.current) setOnayAcik(true); }, [setOnayAcik]);

  const yazabilir = yetki.planYaz && komut !== null && taslak !== null;
  const uyarYaz = useCallback((ileti: string) => { bildir('bilgi', ileti); }, [bildir]);
  const tOzet = taslakOzeti(taslak?.cevap?.taslak ?? null);
  const adimRef = useRef(tOzet.n);
  adimRef.current = tOzet.n;
  const taslakVar = (taslak?.cevap?.taslak ?? null) !== null;
  // Taslak varken (ya da henüz okunmadıysa) ortak çalışma kendiliğinden yeniden dizilmez: taslağın dizmesi bayatlar, kişi kendi planını
  // görürken ortak plan oynar. Sürüm verilmez ki dizme isteği düşmesin; taslak kalkınca çalışır.
  const ortakBekler = taslakVar || (taslak !== null && taslak.cevap === null);
  const ortak = ortakBekler ? { ...o, komut: null, depo: { ...o.depo, calismaSurumu: null } } : o;
  useOtomatikUygula(ortak, uyarYaz, uyarYaz);
  // 3532 (Risk R1, R2): "Planı güncelle" ortak çalışmaya yazar. Basılırken model saklanır; başarı gelince sonuç çubuğu o modelle bugünkünü
  // karşılaştırır (Önce/sonra değil). Hata gelirse saklanan atılır.
  // Sonuç, güncellemenin yazdığı çalışma ilk geldiğinde bir kez dondurulur (Risk 3532 K1): çubuk açıkken gelen başka yazım sayılara girmez.
  const guncelOnce = useRef<{ m: KokpitModeli; c: PlanlamaCalismasi; yeni: ReadonlySet<string> } | null>(null);
  const [guncelleme, setGuncelleme] = useState<{ once: KokpitModeli; c: PlanlamaCalismasi; yeni: ReadonlySet<string>; sonra: KokpitModeli | null } | null>(null);
  const guncelleUyar = useCallback((ileti: string) => { guncelOnce.current = null; uyarYaz(ileti); }, [uyarYaz]);
  const guncelleTamam = useCallback((ileti: string) => { const x = guncelOnce.current; guncelOnce.current = null; uyarYaz(ileti); if (x) setGuncelleme({ once: x.m, c: x.c, yeni: x.yeni, sonra: null }); }, [uyarYaz]);
  const bekleyenUygulayici = useBekleyenUygula(ortak, guncelleUyar, guncelleTamam);
  // Kişi kendi değişikliğine başlayınca (taslak) sonuç kapanır: Geri al artık başka adımı alırdı.
  useEffect(() => { if (taslakVar) setGuncelleme(null); }, [taslakVar]);
  const diziliyor = bekleyenUygulayici?.suruyor === true;
  const mesgul = diziliyor || taslak?.mesgul === true || taslak?.diziliyor === true;
  // Plan menüsündeki düğmelerin sonucu: dizme bitince bir kez bildirilir.
  const planlaIletisi = useBitinceBildir(mesgul, bildir);

  const secEmir = o.secim.siparis !== null && emir.has(o.secim.siparis) ? o.secim.siparis : null;
  const secIs = o.secim.adim !== null && m.isler[o.secim.adim] ? o.secim.adim : null;
  const sec = useCallback((job: string | null, isId: string | null) => { ortakSec({ siparis: job, adim: isId }); }, [ortakSec]);

  const say = useMemo(() => sayim(m.emirler), [m]);
  const ufukSonu = ufukGunu() * 24;
  const nedenler = useAdimNedeniOkumasi(m, c.D, o.depo.durum, yetki.islemVar(ADIM_NEDENLERI_ISLEMI));
  const nedenBaglami = useMemo(() => ({ nedenler, acabilir: yetki.islemVar }), [nedenler, yetki.islemVar]);
  const engelGruplari = useMemo(() => engeller(p, m, cx, ufukSonu, zaman, nedenler), [p, m, cx, ufukSonu, zaman, nedenler]);
  const engelOzet = useMemo(() => engelOzeti(p, engelGruplari), [p, engelGruplari]);
  const engelAc = (): void => { if (!engelAcik) sec(null, null); setAyarAcik(false); setAyarYon(null); setKapasiteAcik(false); setSorunTezgahi(null); setSorunAdimi(null); setEngelAcik(!engelAcik); };
  const plansizlar = useMemo(() => m.emirler.filter((e) => e.durum === 'plansiz' && e.cikarildi === undefined).map((e) => e.id), [m]);
  const cikarilanlar = useMemo(() => cikarilanSayisi(m.emirler), [m]);
  const geride = useMemo(() => gerideEmirleri(m), [m]);
  // Değişiklik çubuğu sayfanın açıldığı andaki sayılarla karşılaştırır.
  const ilk = useRef(say);
  // Sipariş bağı (3297-5 a): kartlar siparişe göre toplanır; arama sipariş no ve müşteriyle de bulur. Dilim okunamadıysa kart kök emirdir.
  const bag = o.depo.durum?.siparisBaglari ?? null;
  const kokBul = useMemo(() => kokCozucu(m.emirler), [m.emirler]);
  const kartlar = useMemo(() => siraKartlari(m, bag), [m, bag]);
  const emirBilgisi = useMemo(() => emirBilgileri(o.depo.durum, m.emirler), [o.depo.durum, m.emirler]);
  // 4233 D1: dar yerlerde emir ve sipariş no tek kısaltmayla; aynı kısaltmaya düşen iki numara ayrılana kadar uzar.
  const emirKisa = useMemo(() => emirKisaltici([...m.emirler.map((e) => e.no), ...kartlar.flatMap((k) => (k.siparis?.no ? [k.siparis.no] : []))]), [m.emirler, kartlar]);
  const odakKarti = eOdak.siparis === null ? null : kartlar.find((k) => k.kok === eOdak.siparis) ?? null;
  const odakKumesi = useMemo(() => (eOdak.emir !== null ? new Set([eOdak.emir]) : odakKarti ? new Set(odakKarti.emirler.map((e) => e.id)) : null), [eOdak.emir, odakKarti]);
  const sayimGeride = useMemo(() => gerideOzeti(m, adimSayim), [m, adimSayim]);
  const hazirlik = useHazirlikOzeti(m);
  const hazirliksiz = useMemo(() => hazirliksizOzeti(m, hazirlik), [m, hazirlik]);
  const hazirlikBaglami = useMemo(() => ({ harita: hazirlik, acabilir: yetki.islemVar }), [hazirlik, yetki.islemVar]);
  const isSuzgeci = useMemo(() => isSuzgecleri(m), [m]);
  const gorunen = useMemo(() => m.emirler.filter((e) => (odakKumesi === null || odakKumesi.has(e.id)) && (suz === null || (suz === 'bugun' || suz === 'uretimde' ? isSuzgeci[suz].has(e.id) : e.durum === suz)) && (!ufukSuz || ufkaSigmaz(e)) && (!gerideSuz || sayimGeride.emirler.has(e.id)) && (!hazirlikSuz || hazirliksiz.emirler.has(e.id)) && (aramaUyar(e, m, ara) || siparisAramasi(e.id, bag, ara))), [m, suz, isSuzgeci, ufukSuz, gerideSuz, sayimGeride, hazirlikSuz, hazirliksiz, ara, bag, odakKumesi]);
  const ufukDisiSay = useMemo(() => ufkaSigmayanSayisi(m.emirler), [m]);
  const gerideRozeti = sayimGeride.isler.length > 0 || gerideSuz ? (
    <GerideRozeti adet={sayimGeride.adet} isSayisi={sayimGeride.isler.length} basili={gerideSuz} kapali={tur !== null} degistir={() => { setGerideSuz(!gerideSuz); }} />
  ) : null;
  const hazirlikRozeti = hazirliksiz.isler.length > 0 || hazirlikSuz ? (
    <HazirlikRozeti isSayisi={hazirliksiz.isler.length} basili={hazirlikSuz} kapali={tur !== null} degistir={() => { setHazirlikSuz(!hazirlikSuz); }} />
  ) : null;
  const gorunenKume = useMemo(() => new Set(gorunen.map((e) => e.id)), [gorunen]);
  // 3533: Emirler gözünün tablosu. Sıralama yalnız görünümü değiştirir; plan sırasına ve önceliğe yazılmaz (Risk B2).
  const tablo = useTablo();
  // T2: tahta, tablo ve liste aynı sırada; Plan sırası ilk adımın başlangıcıdır (şelale), Termine göre gecikme eşitlikte bu sırayı izler.
  const emirSirali = useMemo(() => { const p0 = siralaPlan(gorunen, m.isler); return tablo.sira === 'gecikme' ? siralaGecikme(p0, m.isler) : p0; }, [tablo.sira, gorunen, m.isler]);
  const uyar = useCallback((job: string) => gorunenKume.has(job), [gorunenKume]);
  const siparisler = useMemo(() => siparisGruplari(kartlar, emirSirali), [kartlar, emirSirali]);

  // --- yazma ---
  // Önizlemeler ortak çalışmanın sürümüyle sunucuda hesaplanır; komut taslağa yazılır, plan taslağın görünümünde yeniden dizilir.
  const surum = o.depo.calismaSurumu;
  // yonGeri: teslimden geriye yerleştirme (3318). Emrin yönü zaten geriye değilse önce yön komutu yazılır; plana alma yazılamazsa yön geri alınır.
  const yaz = useCallback(async (a: TurAdayi, yonGeri = false): Promise<boolean> => {
    if (!taslak || !yazabilir) return false;
    if (a.planaAl === undefined) return taslak.tasi({ komut: { tur: 'tasi', isId: a.isId, tezgah: a.tezgah, baslangic: a.baslangic }, ad: isAdi(m, a.isId), kart: a.isId });
    const yonYaz = yonGeri && (emirYonu(c, a.planaAl) === 'plan' ? planYonu(c) : emirYonu(c, a.planaAl)) !== 'geri';
    if (yonYaz && !(await taslak.yaz({ tur: 'yon', emirId: a.planaAl, yon: 'geri' }, false))) return false;
    const k: TaslakKomutu = { tur: 'plana-al', emirId: a.planaAl, tezgah: a.tezgah, baslangic: a.baslangic, ...(a.adimlar && a.adimlar.length > 0 ? { adimlar: a.adimlar } : {}) };
    const tamam = await taslak.yaz(k);
    // Yön geri alınamazsa (araya başka değişiklik girdiyse) taslakta kalır; kişiye söylenir.
    if (!tamam && yonYaz && !(await taslak.geriAl(true, false))) bildir('hata', 'Emir yerleştirilemedi; yön değişikliği kaldı. Geri al ile alabilirsiniz.');
    if (tamam) bildir('bilgi', yonYaz ? 'Emir teslimden geriye yerleştirildi (iki değişiklik: yön ve yerleşim); Geri al ile alınır.' : 'Emir yerleştirildi; Geri al ile alınır.');
    return tamam;
  }, [taslak, yazabilir, bildir, c, m]);
  // Yeniden planlama isteği taslağa kendi satırıyla yazılır (Geri onu ve dizmesini birlikte alır); plan taslağın görünümünde yeniden dizilir.
  const yenidenPlanla = useCallback(async (isler: readonly string[], ileti: string, kilitKaldir = false, baslamisDiz = false): Promise<boolean> => {
    if (!taslak || !yazabilir || salt || isler.length === 0) return false;
    let disarida: string | null = null;
    // Sonuç dizme bitince söylenir: komut yazıldığında plan henüz yeniden dizilmemiştir (kişi düğmenin işe yaradığını bitişte görür).
    const tamam = await taslak.yaz({ tur: 'yeniden-planla', isler: [...isler], ...(kilitKaldir ? { kilitKaldir: true } : {}), ...(baslamisDiz ? { baslamisDiz: true } : {}) }, true, (r) => { disarida = disaridaKalanlar(r, m, isler); });
    if (tamam) planlaIletisi([ileti, disarida, 'Geri al ile alınır.'].filter((x) => x !== null).join(' '));
    return tamam;
  }, [taslak, yazabilir, salt, planlaIletisi, m]);
  // 5388: seçilen emirler plandan çıkar; canlıya alınana kadar atölye görmez.
  const plandanCikar = useCallback(async (emirler: readonly string[]): Promise<void> => {
    if (!taslak || !yazabilir || salt || emirler.length === 0) return;
    let ileti = '';
    if (await taslak.yaz({ tur: 'plandan-cikar', emirler: [...emirler] }, true, (r) => { ileti = cikarmaIletisi(c, r, m, hazirlik, emirler); })) bildir('bilgi', `${ileti} Geri al ile alınır.`);
  }, [taslak, yazabilir, salt, c, m, hazirlik, bildir]);
  const cikabilen = useMemo(() => cikarilabilirler(c, m), [c, m]);
  const cikar = c.plan === null || !yazabilir || salt ? null : { emirler: cikabilen, yap: (l: readonly string[]) => { void plandanCikar(l); } };
  const planlaIste = useCallback((t: PlanlaIstegi['tur']) => { setPlanla((p) => ({ n: (p?.n ?? 0) + 1, tur: t })); }, []);
  // 4211: seçilen plansız emirleri verilen yönle yerleştir. Yönü farklı emre önce yön komutu yazılır (dizmesiz), sonra yerleştirme isteği; Geri
  // yalnız terminli emre verilir. Yerleştirme yazılamazsa yön komutları taslakta kalır ve kişiye söylenir (Geri al ile alınır).
  const secilenleriYerlestir = useCallback(async (emirler: readonly string[], y: 'ileri' | 'geri'): Promise<void> => {
    if (!taslak || !yazabilir || salt) return;
    const l = emirler.map((id) => emir.get(id)).filter((e): e is KokpitEmri => e !== undefined && (y === 'ileri' || e.termin !== null));
    if (l.length === 0) { bildir('bilgi', 'Termini olmayan emir geriye yerleştirilemez.'); return; }
    const etkin = (id: string): 'ileri' | 'geri' => { const v = emirYonu(c, id); return v === 'plan' ? planYonu(c) : v; };
    for (const e of l) {
      if (etkin(e.id) === y) continue;
      if (!(await taslak.yaz({ tur: 'yon', emirId: e.id, yon: planYonu(c) === y ? 'plan' : y }, false))) return;
    }
    const atlanan = emirler.length - l.length;
    if (!(await yenidenPlanla(l.map((e) => e.id), `${String(l.length)} emir ${y === 'geri' ? 'teslimden geriye' : 'ileriye'} yerleştirildi${atlanan > 0 ? `; termini olmayan ${String(atlanan)} emir yerleşmedi` : ''}.`))) {
      bildir('hata', 'Emirler yerleştirilemedi; yazılan yön değişiklikleri taslakta kaldı. Geri al ile alabilirsiniz.');
    }
  }, [taslak, yazabilir, salt, emir, c, bildir, yenidenPlanla]);

  // Bırakılan iş hemen taslağa yazılır ve yeni yerinde çizilir; saati, emri geç bırakıp bırakmadığı ve reddi şeritte yazar.
  const onizOnbellek = useRef<{ anahtar: string; oz: NonNullable<Awaited<ReturnType<typeof isTasiOnizle>>>; surum: string; t: number } | null>(null);
  const surumAnahtariRef = useRef('');
  surumAnahtariRef.current = `${String(surum)}|${String(taslak?.cevap?.taslak?.surum ?? '')}`;
  // Başkasının değişikliği seçim beklerken yeni taşıma yazılmaz; neden şeritte durur.
  const tasimaKapali = useRef(false);
  const tasimaHareketi = useCallback((isId: string, tezgah: string, hedefS: number): Hareket | null => {
    const S = tasimaSaati(hedefS, m.simdi);
    // Sürüklerken imleç durunca alınan önizleme aynı yer içindir: ret beklenmeden söylenir, itilen işler de yeni yerinde çizilir.
    const o0 = onizOnbellek.current, oz = o0 !== null && o0.anahtar === `${isId}|${tezgah}|${String(S)}` && o0.surum === surumAnahtariRef.current && Date.now() - o0.t < 120_000 ? o0.oz : null;
    onizOnbellek.current = null;
    if (oz && !oz.gecerli) { bildir('hata', oz.ileti ?? 'Bu taşıma yapılamıyor.'); return null; }
    return { komut: { tur: 'tasi', isId, tezgah, baslangic: S }, ad: isAdi(m, isId), kart: isId, katman: oz === null ? null : iyimserKatman(oz.isler) };
  }, [m, bildir]);
  const tasiDene = useCallback((isId: string, tezgah: string, hedefS: number): void => {
    // 3488 a: yerleşmeyen adımın planda satırı yoktur; emri adımlarından bulunur, taşıma onu verilen yerde kilitler.
    if (!m.isler[isId] && !m.emirler.some((y) => y.adimlar.some((a) => a.id === isId))) return;
    if (!taslak || !yazabilir || tasimaKapali.current) return;
    const h = tasimaHareketi(isId, tezgah, hedefS);
    if (h) void taslak.tasi(h);
  }, [m, taslak, yazabilir, tasimaHareketi]);
  // 5518: işin üstüne bırakılan iş o makinenin sırasına girer; saat kilitlenmez.
  const istSiralari = useMemo(() => istasyonSiralari(cSira), [cSira]);
  const ortakKilitli = useMemo(() => new Set(taslak?.cevap?.ortakKilitli ?? []), [taslak?.cevap?.ortakKilitli]);
  const siralaDene = useCallback((isId: string, yer: BirakmaYeri): void => {
    const x = m.isler[isId];
    if (!x || !taslak || !yazabilir || yer.komsu === null) return;
    if (tasimaKapali.current) return;
    const r = istasyonaBirak(m.isler, istSiralari, isId, yer);
    if (r === null || r === 'sirada') return;
    setSabitRet(null);
    void taslak.tasi({ komut: r.komut, ad: isAdi(m, isId), yer, kart: isId });
  }, [m, taslak, yazabilir, istSiralari]);
  const sirala = useMemo(() => (yazabilir && !salt ? {
    ret: (isId: string, yer: BirakmaYeri) => sirayaRet(m.isler, m.emirler, ortakKilitli, isId, yer),
    degisir: (isId: string, yer: BirakmaYeri): boolean => {
      const r = istasyonaBirak(m.isler, istSiralari, isId, yer);
      if (r === 'sirada') bildir('bilgi', 'İş elle sırada zaten bu yerde; hazır olunca başlar.');
      return r !== null && r !== 'sirada';
    },
    yaz: siralaDene,
    reddedildi: (isId: string, neden: string) => { if (neden === ORTAK_SABIT) setSabitRet(isId); else bildir('hata', neden); },
  } : null), [yazabilir, salt, m, ortakKilitli, istSiralari, bildir, siralaDene]);
  useEffect(() => { setSabitRet(null); }, [tOzet.n]);
  const sabitle = (isId: string, coz: boolean): void => {
    const x = m.isler[isId];
    if (!taslak || !x) return;
    // Saat yuvarlanmaz: iş durduğu yerde sabitlenir, yeri oynamaz.
    void taslak.yaz(coz ? { tur: 'sabitleme-coz', isId, ...(ortakKilitli.has(isId) ? { ortak: true as const } : {}) } : { tur: 'tasi', isId, tezgah: x.m, baslangic: x.S })
      .then((tamam) => { if (tamam) bildir('bilgi', `${isAdi(m, isId)} ${coz ? 'sabitlemesi çözüldü' : 'bu saate sabitlendi'}; Geri al ile alınır.`); });
  };
  const onizle = useMemo(() => (yazabilir ? (isId: string, tezgah: string, S: number) => isTasiOnizle({ isId, tezgah, baslangic: S }).then((oz) => {
    onizOnbellek.current = oz === null ? null : { anahtar: `${isId}|${tezgah}|${String(S)}`, oz, surum: surumAnahtariRef.current, t: Date.now() };
    return oz;
  }) : null), [yazabilir]);
  const [okKipi, setOkKipi] = useState<OkKipi>('is');

  // Tepsiden tahtaya bırakılan plansız emir: önce sunucu önizlemesi (ilk adımın oturacağı yer ve emrin bitişi), sonra plana alma komutu.
  const planaAlDene = useCallback((emirId: string, tezgah: string, hedefS: number): void => {
    const e = emir.get(emirId), ilk = e?.adimlar[0];
    if (!e || !ilk || surum === null || tasimaKapali.current) return;
    const aday: TurAdayi = { isId: ilk.id, tezgah, baslangic: tasimaSaati(hedefS, m.simdi), planaAl: emirId };
    void planaAlOnizle({ emirId, tezgah, baslangic: aday.baslangic }, surum).then((oz) => {
      if (oz && !oz.gecerli) { bildir('hata', oz.ileti ?? 'Bu emir buraya alınamıyor.'); return; }
      if (oz?.bitis != null && e.termin !== null && oz.bitis > e.termin + 0.01) {
        setOnay({ aday, turda: false, baslik: 'Emir terminine yetişmiyor', dugme: 'Yine de planla', ileti: `${e.no} bu yerde terminden ${sureYaz(oz.bitis - e.termin)} sonra biter.` });
        return;
      }
      void yaz(aday);
    });
  }, [m, emir, surum, bildir, yaz]);

  const turKarar = useCallback((uygulandi: boolean) => {
    setTur((t) => (t && t.i < t.idler.length ? { ...t, i: t.i + 1, gecmis: [...t.gecmis, { i: t.i, uygulandi }], ileri: [] } : t));
  }, []);
  const hamleUygula = useMemo(() => (yazabilir && !salt ? (a: TurAdayi, gecBirakir: boolean, geriOzeti?: GeriOzeti): void => {
    const al = a.planaAl !== undefined;
    const e = emir.get(a.planaAl ?? m.isler[a.isId]?.job ?? '');
    // Teslimden geriye yerleştirme emrin yönünü de değiştirir: her zaman onay sorulur (3318, Arayüz ön bakışı).
    if (geriOzeti && e) {
      const tz = m.tezgahlar.find((t) => t.id === geriOzeti.tezgah)?.kod ?? geriOzeti.tezgah;
      setOnay({
        aday: a, turda: false, yonGeri: true, baslik: 'Teslimden geriye yerleştir', dugme: 'Yerleştir',
        ileti: `${e.no} termine yetişecek en geç yere alınır: ilk operasyon ${tz} tezgâhında ${zaman(geriOzeti.S)} başlar${geriOzeti.bitis !== null ? `, öngörüye göre emir ${zaman(geriOzeti.bitis)} biter` : ''}${e.termin !== null ? ` (termin ${zaman(e.termin)})` : ''}. Emrin yönü "Teslimden geriye" olur.`,
      });
      return;
    }
    if (gecBirakir && e) {
      setOnay({
        aday: a, turda: tur !== null, baslik: al ? 'Emir terminine yetişmiyor' : 'Bu taşıma emri geç bırakır', dugme: al ? 'Yine de planla' : 'Yine de taşı',
        ileti: al ? `${e.no} bu yerde terminden sonra biter.` : `${e.no} bu hamleyle terminden sonra biter.`,
      });
      return;
    }
    void yaz(a).then((tamam) => { if (tamam && tur) turKarar(true); });
  } : null), [yazabilir, salt, emir, m, tur, yaz, turKarar, zaman]);

  // --- geri ---
  // Geri taslağın son değişikliğini (ve ardından gelen dizmeyi) alır; plan yeniden dizilir. İleri (3365) geri alınanı taslağa yeniden yazar.
  // Sıraya girer: yazılmamış taşıma varsa o düşer, hesap sürerken de basılır.
  const adim = Math.max(0, tOzet.n + (taslak?.sira.gonderilmemis ?? 0) - (taslak?.sira.geriAliniyor ?? 0)), ileriAdim = taslak?.ileriAdim ?? 0;
  const geri = useCallback((): boolean => {
    if (!taslak || diziliyor || salt || adim === 0) return false;
    void taslak.geriAl();
    return true;
  }, [taslak, diziliyor, salt, adim]);
  const ileri = useCallback((): boolean => {
    if (!taslak || diziliyor || salt || ileriAdim === 0) return false;
    void taslak.ileriAl();
    return true;
  }, [taslak, diziliyor, salt, ileriAdim]);

  // --- önce / sonra ---
  // 3B'nin Yük ve gecikme ile Önce / sonra bakışları da onaylı planı okur (kart 3208 a).
  const canli = useCanliPlan(onceAcik || goz === 'B', c, p, o.depo.planSurumu?.planSurumu ?? null);
  const canliHata = canli.tur === 'hata' ? canli.ileti : null;
  useEffect(() => { if (canliHata !== null) { bildir('hata', canliHata); setOnceAcik(false); setKilitIhlaliKapali(false); } }, [canliHata, bildir]);
  const once = onceAcik && canli.tur === 'tamam' ? canli.canli : null;

  // --- ölçek ---
  // Sipariş çubuğu Hafta'da o siparişin emirlerine, emir çubuğu Gün'de o emrin adımlarına iner (E kademeleri).
  // Kademeye inerken aralık görünen saat alanına sığar (Arayüz Z1); odak yeni kademenin yol izine geçer (Z4).
  const odakIste = useRef<string | null>(null);
  useEffect(() => {
    const q = odakIste.current;
    if (!q) return;
    odakIste.current = null;
    (document.querySelector<HTMLElement>(q) ?? document.querySelector<HTMLElement>('[data-yol-izi] [aria-current]'))?.focus();
  });
  const kademeIn = useCallback((tur: 'siparis' | 'emir', id: string, S: number, C: number) => {
    odakIste.current = '[data-yol-izi] [aria-current]';
    if (tur === 'siparis') { setEOdak({ siparis: id, emir: null }); inisSigdir({ S, C }); return; }
    setEOdak((o) => ({ siparis: o.siparis ?? kartAnahtari(id, bag, kokBul), emir: id })); inisSigdir({ S, C }); sec(id, null);
  }, [inisSigdir, sec, bag, kokBul]);
  const odakEmri = eOdak.emir === null ? null : m.emirler.find((e) => e.id === eOdak.emir) ?? null;
  const spAdi = odakKarti ? odakKarti.siparis?.no ?? emirKisa(odakKarti.emirler[0]?.no ?? odakKarti.kok) : null;
  const eKademe = eOdak.emir !== null ? 'adim' as const : eOdak.siparis !== null ? 'emir' as const : null;
  const tumPlan = (): void => {
    const kok = eOdak.siparis;
    odakIste.current = kok ? `[data-kademe-id="${kok}"], [data-siparis="${kok}"]` : null;
    setEOdak({ siparis: null, emir: null }); olcekSec('A');
  };
  const sipariseDon = (): void => {
    const a = odakKarti ? siparisOzeti(odakKarti.emirler, m.isler).aralik : null;
    odakIste.current = eOdak.emir ? `[data-kademe-id="${eOdak.emir}"]` : null;
    setEOdak((o) => ({ ...o, emir: null }));
    if (a) inisSigdir(a); else olcekSec('H');
  };
  const odakVar = eOdak.siparis !== null || eOdak.emir !== null;
  const yolIzi = (
    <YolIzi
      odakVar={odakVar} siparisAdi={spAdi} emirAdi={odakEmri ? emirKisa(odakEmri.no) : null} emirde={eOdak.emir !== null}
      kademeYazisi={KADEME_YAZISI[eKademe ?? kademe(olcek)]} tumPlan={tumPlan} sipariseDon={sipariseDon}
    />
  );
  const { hucre, hucreAc, hucreKapat } = useHucrePaneli();
  const emirNumarasi = useMemo(() => new Map(m.emirler.map((e) => [e.id, e.no])), [m.emirler]);
  // Arayüz 3c Z4: hücre kipinde rakamın ve işaretlerin anlamı tek satır (dokunmatikte ipucu yok).
  const panelli = (tahta: ReactNode, g: string) => (
    <>
      {hucreKipi(g, olcek, uzakMi(olcek) ? SAAT_ENI[olcek] : saatEni ?? SAAT_ENI[olcek]) && (
        <p className="tc-pyq-genel-lejant tc-pyq-hucre-lejant" data-hucre-lejant="">
          <span>Hücre: günlük doluluk %</span>{24 * (uzakMi(olcek) ? SAAT_ENI[olcek] : saatEni ?? SAAT_ENI[olcek]) < HUCRE_ROZET_EN
            ? <span data-lej="gec-cizgi">kırmızı çizgi: termini kaçan iş var (sayı ipucunda)</span>
            : <span data-lej="gec">termini kaçan emrin iş sayısı</span>}<span data-lej="tarali">planlı duruş</span>
          <span>Hücreye basınca gün açılır; işi taşımak için Gün görünümüne geçin</span>
        </p>
      )}
      <div className="tc-pyq-panelli" data-panel-acik={hucre ? '' : undefined}>
      {tahta}
      {hucre && (
        <div className="tc-pyq-hpanel-yer">
        <HucrePaneli
          m={m} cx={cx} tezgah={hucre.tezgah} a={hucre.a} zaman={zaman} emirNo={(id) => emirNumarasi.get(id) ?? id} secIs={secIs}
          sec={sec} kapat={hucreKapat}
        />
        </div>
      )}
      </div>
    </>
  );
  // Sade düzende ölçek şeridi genel bakışın satırındadır (4132 d): ayrı satır açmaz, klasik düzende üst çubuktadır.
  const genelSerit = () => (
    <div className="tc-pyq-genel-kap" data-genel-kap="" data-acik={genelAcik ? '' : undefined}>
      <button type="button" className="tc-pyq-ok tc-pyq-genel-ac" aria-expanded={genelAcik} title={genelAcik ? 'Genel bakışı kapat' : 'Bütün planın genel bakışını aç'} onClick={() => { genelSec(!genelAcik); }}>
        <Simge ad="chev-right" boyut="k" />Genel bakış
      </button>
      {!klasik && (
        <OlcekSeridi
          sinif="tc-pyq-seg tc-pyq-olcek tc-pyq-genel-olcek" surguSinifi="tc-pyq-yakin" olcek={olcek} sec={olcekSec} saatEni={simdikiEn} yakinlas={yakinlas}
          sigdir={sigdir} bugun={() => { olcekSec(olcek, m.simdi); }}
        />
      )}
      {genelAcik && <GenelBakis m={m} cx={cx} ufukSonu={ufukSonu} zaman={zaman} depo={pencereDeposu} genislet={pencereGenislet} />}
    </div>
  );
  // Seçileni sığdır; işlev seçim ve kart okunduktan sonra kurulur (aşağıda), klavye buradan çağırır.
  const sigdirSon = useRef<() => void>(() => undefined);
  const gunAc = useCallback((g: number) => {
    if (g >= Math.round((m.son - m.bas) / 24)) { bildir('bilgi', 'Bu gün planın ötesinde; emirler plana alınınca tahtada görünür.'); return; }
    // Yıl'dan haftaya (Ay ölçeği), öteki ölçeklerden güne inilir.
    setGoz('T'); olcekSec(olcek === 'Y' ? 'A' : 'G', m.bas + g * 24 + (olcek === 'Y' ? 0 : 6));
  }, [m, olcek, olcekSec, bildir]);

  const suzgecleriTemizle = (): void => {
    setSuz(null); setUfukSuz(false); setGerideSuz(false); setHazirlikSuz(false); setEOdak({ siparis: null, emir: null }); setAra('');
  };

  // Boş çizelge nedenini yazar; arama ya da süzgeç boşalttıysa temizleme düğmesi yanındadır.
  const bosNotu = (ad: 'emir' | 'sipariş'): ReactNode => (gorunen.length < m.emirler.length ? (
    <p className="tc-pyq-ps-bos" role="status">{`Arama ya da süzgeçle eşleşen ${ad} yok.`}<button type="button" className="tc-pyq-kucuk" onClick={suzgecleriTemizle}><Simge ad="x" boyut="k" />Aramayı ve süzgeci temizle</button></p>
  ) : <p className="tc-pyq-ps-bos" role="status">{`Planda ${ad} yok.`}</p>);

  // --- sorun turu ---
  const turBaslat = (): void => {
    const idler = sorunlular(m.emirler).map((e) => e.id);
    if (!idler.length) { bildir('bilgi', 'Geç, riskli ya da plansız emir yok.'); return; }
    if (tahtasiz(goz)) setGoz('T');
    if (uzakMi(olcek)) olcekSec('3');
    suzgecleriTemizle(); setOnceAcik(false);
    setTur({ idler, i: 0, gecmis: [], ileri: [] });
  };
  const turBitti = tur !== null && tur.i >= tur.idler.length;
  const [oynuyor, setOynuyor] = useState(false);
  useEffect(() => { if (!tur || turBitti) setOynuyor(false); }, [tur === null, turBitti]);
  const oynatKarar = useCallback((a: TurAdayi | null): void => {
    if (!a) { turKarar(false); return; }
    void yaz(a).then((tamam) => { if (tamam) turKarar(true); else setOynuyor(false); });
  }, [yaz, turKarar]);
  const turEmri = tur && tur.i < tur.idler.length ? emir.get(tur.idler[tur.i] ?? '') ?? null : null;
  const turEmirId = turEmri?.id ?? null;
  // Oynarken plandan düşmüş emir adımı kendiliğinden atlanır (hamle listesi çizilmediği için karar oradan gelmez).
  useEffect(() => { if (oynuyor && tur && !turBitti && turEmirId === null && !mesgul) turKarar(false); }, [oynuyor, tur, turBitti, turEmirId, mesgul, turKarar]);
  useEffect(() => {
    if (turEmirId === null) return;
    const ilkIs = emir.get(turEmirId)?.adimlar.find((a) => m.isler[a.id])?.id ?? null;
    sec(turEmirId, null); setGoster(ilkIs);
    // Yalnız adım değişince: plan yenilenince seçim ve kaydırma yerinde kalır.
  }, [turEmirId]);
  const turOnceki = (): void => {
    const k = tur?.gecmis.at(-1);
    if (!tur || !k || (k.uygulandi && !geri())) return;
    setTur({ ...tur, i: k.i, gecmis: tur.gecmis.slice(0, -1), ileri: [...tur.ileri, k] });
  };
  const turSonraki = (): void => {
    const k = tur?.ileri.at(-1);
    if (!tur || !k || k.uygulandi) return;
    setTur({ ...tur, i: k.i + 1, gecmis: [...tur.gecmis, k], ileri: tur.ileri.slice(0, -1) });
  };
  // Turdan vazgeçmek turda yazılan değişiklikleri taslaktan sırayla geri alır.
  const turVazgec = (): void => {
    const n = tur?.gecmis.filter((k) => k.uygulandi).length ?? 0;
    setTur(null);
    if (n > 0 && taslak) void sonDegisiklikleriGeriAl(taslak, n);
  };
  const turBitir = (): void => { setTur(null); };

  // --- klavye ---
  const turTusu = useRef({ onceki: turOnceki, sonraki: turSonraki });
  useEffect(() => { turTusu.current = { onceki: turOnceki, sonraki: turSonraki }; });
  const sorunSec = useCallback((yon: 1 | -1) => {
    const l = emirSirali.filter((e) => e.durum !== 'iyi');
    if (!l.length) return;
    const i = l.findIndex((e) => e.id === secEmir), e = l[(i + yon + l.length) % l.length] ?? l[0];
    if (!e) return;
    sec(e.id, null); setGoster(e.adimlar.find((a) => m.isler[a.id])?.id ?? null);
  }, [emirSirali, secEmir, sec, m]);
  // Çoklu seçim (3365): Ctrl, Cmd ya da Shift ile tıklanan işler. İlk ek tıklamada o an seçili iş de kümeye girer; seçim kümenin dışına çıkınca
  // (düz tıklama, Esc, boş alan) küme boşalır. Küme birlikte kayar: her iş kendi taşımasıdır, sıraya girer, Geri her birini ayrı alır.
  const [coklu, setCoklu] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => { if (coklu.size > 0 && (secIs === null || !coklu.has(secIs))) setCoklu(new Set()); }, [secIs]);
  const cokluSec = useCallback((id: string) => {
    if (!m.isler[id]) return;
    const n = new Set(coklu.size === 0 && secIs !== null ? [secIs] : coklu);
    if (n.has(id)) n.delete(id); else n.add(id);
    const son = n.has(id) ? id : [...n].at(-1) ?? null;
    setCoklu(n);
    sec(son !== null ? m.isler[son]?.job ?? null : null, son);
  }, [coklu, secIs, m, sec]);
  // Ok tuşu pencerede dinlenir: tuş basılıyken bekletilen taşıma gönderilmez.
  const basiliOk = useRef(new Set<string>());
  const okBasili = useCallback(() => basiliOk.current.size > 0, []);
  useEffect(() => {
    const bas = (ev: KeyboardEvent): void => { if (ev.key.startsWith('Arrow')) basiliOk.current.add(ev.key); };
    const kaldir = (ev: KeyboardEvent): void => { basiliOk.current.delete(ev.key); };
    const birak = (): void => { basiliOk.current.clear(); };
    window.addEventListener('keydown', bas, true); window.addEventListener('keyup', kaldir, true); window.addEventListener('blur', birak);
    return () => { window.removeEventListener('keydown', bas, true); window.removeEventListener('keyup', kaldir, true); window.removeEventListener('blur', birak); };
  }, []);
  // Kümeyi dS saat kaydırır. Sağa kayarken en geç başlayan, sola kayarken en erken başlayan önce taşınır: işler birbirini itmesin.
  const grupKaydir = useCallback((dS: number, okla = false) => {
    const l = [...coklu].map((id) => m.isler[id]).filter((x) => x !== undefined);
    // Süren iş kümeyle kaymaz: taşımak onu durdurur, bu tek başına ve bilerek yapılır (3414-6 a).
    const kayar = (x: (typeof l)[number]) => tasinabilir(x) === null && !x.basladi;
    const engelli = l.filter((x) => !kayar(x));
    if (engelli.length > 0) bildir('bilgi', `${String(engelli.length)} iş kaymadı (süren, biten ya da fason); ötekiler kaydı. Süren işi tek başına taşıyın.`);
    const tasinan = l.filter(kayar);
    const sirali = tasinan.sort((a, b) => (dS > 0 ? b.S - a.S : a.S - b.S));
    if (!okla) { for (const x of sirali) tasiDene(x.id, x.m, x.S + dS); return; }
    if (!taslak || tasimaKapali.current) return;
    taslak.beklet(`grup:${sirali.map((x) => x.id).sort().join()}`, sirali.flatMap((x) => tasimaHareketi(x.id, x.m, x.S + dS) ?? []), okBasili);
  }, [coklu, m, bildir, tasiDene, taslak, tasimaHareketi, okBasili]);
  // Seçili iş ok tuşlarıyla kayar: ← → yarım saat (Shift ile dört saat), ↑ ↓ adımın öteki aday tezgâhı. Her basış bir taşımadır.
  const okla = useCallback((tus: string, buyuk: boolean): boolean => {
    const x = secIs ? m.isler[secIs] : undefined;
    if (!x || !yazabilir || tahtasiz(goz)) return false;
    if (coklu.size > 1) {
      if (tus === 'arrowleft' || tus === 'arrowright') { grupKaydir((tus === 'arrowleft' ? -1 : 1) * (buyuk ? 4 : 0.5), true); return true; }
      bildir('bilgi', 'Çoklu seçimde tezgâh değişmez; tek iş seçin.');
      return true;
    }
    const engel = tasinabilir(x) ?? (x.basladi ? 'Süren iş okla kaymaz; sürükleyip yeni yerine bırakın (iş durdurulur, kalanı taşınır)' : null);
    if (engel) { bildir('bilgi', engel); return true; }
    // Art arda basış tek taşımadır; yeni basış ekrandaki yerden sürer, iş ilk yerine dönerse hiçbir şey yazılmaz.
    const koy = (tezgah: string, S: number): void => {
      if (!taslak || tasimaKapali.current) return;
      const h = tasimaHareketi(x.id, tezgah, S), y = taban.m.isler[x.id];
      if (h?.komut.tur === 'tasi') taslak.beklet(`tasi:${x.id}`, y && y.m === tezgah && Math.abs(y.S - h.komut.baslangic) <= OK_YERINDE_SAAT ? [] : [h], okBasili);
    };
    if (tus === 'arrowleft' || tus === 'arrowright') { koy(x.m, x.S + (tus === 'arrowleft' ? -1 : 1) * (buyuk ? 4 : 0.5)); return true; }
    const l = (emir.get(x.job)?.adimlar.find((a) => a.id === x.id)?.adaylar ?? []).filter((t) => !fasonMu(t));
    const i = l.indexOf(x.m), t = l[(i + (tus === 'arrowdown' ? 1 : l.length - 1)) % l.length];
    if (i < 0 || !t || t === x.m) { bildir('bilgi', 'Bu adımın başka aday tezgâhı yok.'); return true; }
    koy(t, x.S);
    return true;
  }, [secIs, m, taban, taslak, yazabilir, goz, emir, bildir, tasimaHareketi, coklu, grupKaydir, okBasili]);
  useEffect(() => {
    const tus = (ev: KeyboardEvent): void => {
      if (yazimda() || ev.altKey || document.querySelector('[role="dialog"]')) return;
      const k = ev.key.toLowerCase();
      if (ev.ctrlKey || ev.metaKey) {
        // Turda geri ve ileri turun kendi adımlarıdır (← →).
        if (tur) return;
        if (k === 'z' && !ev.shiftKey) { ev.preventDefault(); geri(); }
        else if (k === 'y' || (k === 'z' && ev.shiftKey)) { ev.preventDefault(); ileri(); }
        return;
      }
      if (k === '+' || k === '=') { setOdak(null); setSaatEni(null); setOlcek((x) => olcekKomsusu(x, -1)); }
      else if (k === '-') { setOdak(null); setSaatEni(null); setOlcek((x) => olcekKomsusu(x, 1)); }
      else if (k === 'f' && !tur) sigdirSon.current();
      else if (k === 'b') setOnceAcik((x) => !x);
      else if (k === 'j') sorunSec(1);
      else if (k === 'k') sorunSec(-1);
      else if (k === 'arrowleft' && tur) turTusu.current.onceki();
      else if (k === 'arrowright' && tur) turTusu.current.sonraki();
      else if (k.startsWith('arrow') && !tur && !tutuluyor() && okla(k, ev.shiftKey)) ev.preventDefault();
      else if (k === 'escape' && !tur && secEmir) { sec(null, null); setVurgu(false); }
      else if (k === 'escape' && !tur && tasinacak !== null) setTasinacak(null);
      else if (k === 'escape' && !tur && vurgu) setVurgu(false);
    };
    document.addEventListener('keydown', tus);
    return () => { document.removeEventListener('keydown', tus); };
  }, [geri, ileri, sorunSec, tur, secEmir, sec, okla, tasinacak, vurgu]);

  // --- canlıya al ---
  const canliyaAlir = yetki.planCanliyaAl;
  // Veri değişiklikleri ortak çalışmanın bekleyenleridir (taslak görünümünün değil): toplu düğme onları uygular.
  const ortakCalisma = o.calisma;
  // Kayıtlı bekleyenler ve bu açılışta gelen, henüz yazılmamış başka sayfa satırı (salt okunur kişide hiç yazılmaz; sayfa üstündeki satırın
  // gösterdiğiyle aynı liste).
  const disSatir = yuva.dis ?? null;
  const ortakBekleyen = useMemo(() => bekleyenDegisiklikleri(ortakCalisma, disSatir), [ortakCalisma, disSatir]);
  // 4402: Planı güncelle basılmadan neyi işleyeceğini söyler (yeni emirler, saati yeniden hesaplanacak emirler, '*').
  const yeniKume = useMemo(() => yeniEmirleri(ortakCalisma?.plan ?? null, m.emirler), [ortakCalisma, m.emirler]);
  const guncelleOzeti = useMemo(() => (ortakBekleyen.length === 0 ? null : guncellemeOzeti(ortakBekleyen, yeniKume)), [ortakBekleyen, yeniKume]);
  const yayin = useYayin(o, taslak, onayAcik);
  const secimBekliyor = yayin.fark.cevap?.gonderme?.secim === true;
  tasimaKapali.current = secimBekliyor;
  const yayinKilidi = hareketler.length + bekletilen.length + (taslak?.sira.gonderilmemis ?? 0) > 0 ? 'Taşımanın saatleri hesaplanınca açılır.' : tur ? 'Tur bitince açılır.' : ayarEtkisi ? 'Önce ayarı planlayın ya da vazgeçin.' : salt ? 'Bölme uygulanınca ya da vazgeçilince açılır.' : null;
  const [yayinYaziliyor, setYayinYaziliyor] = useState(false);
  const [yayinEmirleri, setYayinEmirleri] = useState<ReadonlySet<string> | null>(null);
  const emirNoRef = useRef(m.emirler);
  emirNoRef.current = m.emirler;
  const yayinYak = useCallback((nolar: readonly string[] | null): void => {
    if (nolar === null) { setYayinEmirleri(null); return; }
    const k = new Set(nolar);
    setYayinEmirleri(new Set(emirNoRef.current.filter((e) => k.has(e.no)).map((e) => e.id)));
  }, []);
  const kapiYeri = useRef<HTMLSpanElement>(null);
  const yayinAcKapa = useCallback((acik: boolean): void => {
    setOnayAcik(acik);
    // Şerit kapanınca odak onu açan düğmeye döner.
    if (!acik) kapiYeri.current?.querySelector('button')?.focus();
  }, [setOnayAcik]);
  const yayinKapat = useCallback((): void => { yayinAcKapa(false); }, [yayinAcKapa]);
  // Satıra basınca Kokpit o işi seçer; plandan çıkan iş tahtada yoktur, emri seçilir.
  const [listeGosterilen, setListeGosterilen] = useState<GosterilenIs | null>(null);
  useEffect(() => { if (!onayAcik) setListeGosterilen(null); }, [onayAcik]);
  const yayinGoster = useCallback((x: YayinSatiri): void => {
    const e = m.emirler.find((y) => y.no === x.emirNo);
    if (e === undefined) { bildir('bilgi', `${x.emirNo} bu planda yok.`); return; }
    const adimlar = e.adimlar.map((y) => m.isler[y.id]).filter((y) => y !== undefined);
    const is = adimlar.find((y) => y.id === x.k || y.adim === x.k) ?? null;
    sec(e.id, is?.id ?? null);
    if (is !== null) setGoster(is.id);
    setListeGosterilen({ emir: e.id, no: e.no, isId: is?.id ?? null });
  }, [m, sec, bildir]);
  // Taslakta uygulanan satır listeden düşer (3317 a, 2. adım); toplu düğme ortak çalışmanın bekleyenlerini sayar.
  const bekleyenDegisiklikler = useMemo(() => gorunumdeBekleyenler(ortakBekleyen, c), [ortakBekleyen, c]);
  const satirEtkisi = useSatirEtkisi({ c, taslak: yazabilir ? taslak : null, liste: bekleyenDegisiklikler });
  const degisiklikListesi = useMemo(() => degisiklikler({
    m, zaman, an: (ms) => new Date(ms).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short', timeZone: TESIS_SAAT_DILIMI }),
    bekleyen: bekleyenDegisiklikler,
    olaylar: o.depo.planSurumu?.bayat?.olaylar ?? [],
  }), [m, zaman, bekleyenDegisiklikler, o.depo.planSurumu]);
  const degisiklikGoster = useCallback((d: Degisiklik) => {
    if (d.emirId === null) return;
    setDegisiklikAcik(false);
    // Plansız emir kartında yerleştirilir (2. bölüm); planlı emirde kartı seçilir ve iş tahtada gösterilir.
    if (emir.get(d.emirId)?.durum === 'plansiz') { sec(null, null); setKart(kartAnahtari(d.emirId, bag, kokBul)); return; }
    sec(d.emirId, null); setGoster(d.isId ?? emir.get(d.emirId)?.adimlar.find((a) => m.isler[a.id])?.id ?? null);
  }, [sec, emir, m, bag, kokBul]);

  // 3532: gelen değişikliklerin tahtadaki işaretleri; işarete ya da özetteki "M iş etkilendi"ye basınca o emirler yanar (kart seçiminin yerine).
  const gelen = useMemo(() => gelenler(m, degisiklikListesi), [m, degisiklikListesi]);
  const [gelenYanan, setGelenYanan] = useState<{ k: ReadonlySet<string>; tumu: boolean } | null>(null);
  const gelenYok = degisiklikListesi.length === 0;
  useEffect(() => { setGelenYanan(null); }, [secEmir, gelenYok]);
  const gelenTumu = useCallback(() => {
    if (gelenYanan?.tumu) { setGelenYanan(null); return; }
    const k = gelenEmirleri(m, gelen, null);
    if (k.size === 0) return;
    setGelenYanan({ k, tumu: true });
    const ilk = [...gelen.isler.keys()].map((id) => m.isler[id]).filter((x) => x !== undefined).sort((a, b) => a.S - b.S)[0];
    if (ilk) setGoster(ilk.id);
  }, [m, gelen, gelenYanan]);
  useEffect(() => { if (guncelleme && guncelleme.sonra === null && c !== guncelleme.c) setGuncelleme({ ...guncelleme, sonra: m }); }, [guncelleme, c, m]);
  const guncellemeSonucu = useMemo(() => (guncelleme?.sonra ? guncellemeEtkisi(guncelleme.once, guncelleme.sonra) : null), [guncelleme]);
  // Sonuç yalnız bu basışta işlenen yeni emirleri sayar; işlenmemiş eski plansız emir yerleşemedi sayılmaz.
  const yeniSonucu = useMemo(() => (guncelleme?.sonra ? yeniEmirSonucu(guncelleme.yeni, guncelleme.sonra) : null), [guncelleme]);
  // Hayalet yalnız bu güncellemenin kaydırdığı işlerde.
  const eskiYer = useMemo((): Record<string, CanliYer> | null => {
    if (!guncelleme || !guncellemeSonucu) return null;
    return Object.fromEntries(guncellemeSonucu.kayan.flatMap((k) => { const x = guncelleme.once.isler[k.isId]; return x ? [[x.id, { m: x.m, S: x.S, C: x.C }]] : []; }));
  }, [guncelleme, guncellemeSonucu]);
  // R3: Geri al ortak çalışmanın son adımını alır; son adım bu güncelleme değilse ya da kayıt başkasınca değiştiyse alınmaz.
  const guncellemeyiGeriAl = useCallback(() => {
    const son = komut?.geriAdimlari()[0]?.ne ?? '';
    if (!komut || !/bekleyen değişiklik uygulandı$/i.test(son)) { bildir('hata', 'Geri alınamadı; plan bu arada değişti.'); return; }
    if (!komut.geriAl()) { bildir('hata', 'Geri alınamadı; başka biri planı değiştirdi.'); return; }
    setGuncelleme(null);
  }, [komut, bildir]);
  const kilitIhlali = canliHata !== null && !kilitIhlaliKapali ? kilitIhlaliAyir(canliHata) : null;
  const ihlalEmri = kilitIhlali === null ? undefined : m.emirler.find((e) => e.no === kilitIhlali.emirNo);
  const bastanKurSonucu = sonBastanKur !== null && tOzet.n === sonBastanKur.onceki + 1 && !tur;
  // Taşımanın sonucu, saati hesaplanmadan önceki son modelle yenisinden bir kez okunur.
  const sonHal = taslak?.sira.son ?? null, tasimadanOnce = useRef<KokpitModeli | null>(null);
  if (hareketler.length > 0 && tasimadanOnce.current === null) tasimadanOnce.current = mSunucu;
  const [sonuc, setSonuc] = useState<{ no: number; s: TasimaSonucu } | null>(null);
  useEffect(() => {
    if (hareketler.length > 0) return;
    const once = tasimadanOnce.current;
    tasimadanOnce.current = null;
    if (sonHal?.tur === 'tamam' && once !== null) setSonuc({ no: sonHal.no, s: tasimaSonucu(once, mSunucu, sonHal.hareketler) });
  }, [sonHal, hareketler, mSunucu]);
  const tekHareket = sonHal?.tur === 'tamam' && sonHal.hareketler.length === 1 && sonuc?.no === sonHal.no && !tur ? sonHal.hareketler[0]! : null;
  const kayanKilit = tekHareket?.komut.tur === 'tasi' ? kilitKaydi(mSunucu, tekHareket.komut.isId, tekHareket.komut.baslangic) : null;
  const kayanEmir = kayanKilit === null ? undefined : m.emirler.find((e) => e.id === m.isler[kayanKilit.isId]?.job);
  const siraYeri = tekHareket?.komut.tur === 'istasyon-sira' && tekHareket.yer !== undefined && tekHareket.yer.komsu !== null
    ? siraSonucu(mSunucu, p, { isId: tekHareket.komut.isId, tezgah: tekHareket.yer.tezgah, komsu: tekHareket.yer.komsu, once: tekHareket.yer.once }, (id) => isAdi(m, id)) : null;
  const sabitEmri = sabitRet === null ? undefined : m.emirler.find((e) => e.id === m.isler[sabitRet]?.job);
  const sonucCubugu = (guncellemeSonucu && !tur && (
    <GuncellemeSonucu e={guncellemeSonucu} yeni={yeniSonucu} m={m} zaman={zaman} geriAl={komut ? guncellemeyiGeriAl : null} kapat={() => { setGuncelleme(null); }} />
  )) || (kilitIhlali !== null && canliHata !== null && !tur && (
    <KilitIhlali
      ileti={canliHata} emirNo={kilitIhlali.emirNo} kilitYetkisi={yetki.islemVar('plan.kilitle')} kapat={() => { setKilitIhlaliKapali(true); }}
      diz={ihlalEmri && yazabilir ? () => { setKilitIhlaliKapali(true); void yenidenPlanla([ihlalEmri.id], `${ihlalEmri.no}: kilit kaldırılıp yeniden dizildi.`, true); } : null}
    />
  )) || (bastanKurSonucu && sonBastanKur !== null && (
    <BastanKurSonucu ileti={sonBastanKur.ileti} olcu={bastanOlcusu(c['plan'])} geriAl={mesgul ? null : geri} kapat={() => { setSonBastanKur(null); }} />
  ));

  // Taşımanın şeridi tahtanın ve listenin altındadır: çıkınca yukarıdaki satırlar oynamaz.
  const seritGirdisi = { sira: taslak?.sira ?? null, sonuc: sonuc !== null && sonHal?.no === sonuc.no ? sonuc.s : null, uyarilar: tOzet.uyarilar, kapali: secimBekliyor && yazabilir ? SECIM_BEKLIYOR : null };
  const tasimaSeridi = tur ? null : sabitRet !== null && sabitEmri ? (
    <OrtakSabitSatiri
      isId={sabitRet} neden={ORTAK_SABIT} m={m} kapat={() => { setSabitRet(null); }}
      kaldir={yazabilir && yetki.islemVar('plan.kilitle') ? () => { setSabitRet(null); void yenidenPlanla([sabitEmri.id], `${sabitEmri.no}: sabitleme çözülüp yeniden dizildi.`, true); } : null}
    />
  ) : kayanKilit !== null ? (
    <KilitKaydiSatiri
      k={kayanKilit} m={m} zaman={zaman} tamam={() => { taslak?.sonKapat(); }}
      kilidiKaldir={kayanEmir && yazabilir && yetki.islemVar('plan.kilitle') ? () => { void yenidenPlanla([kayanEmir.id], `${kayanEmir.no}: sabitleme çözülüp yeniden dizildi.`, true); } : null}
      geriAl={() => { geri(); }}
    />
  ) : taslak && seritGirdisi.sira !== null && seritVarMi({ ...seritGirdisi, sira: seritGirdisi.sira }) ? (
    <TaslakSeridi
      {...seritGirdisi} sira={seritGirdisi.sira} m={m} zaman={zaman} yer={siraYeri} geriAl={adim > 0 && !salt ? () => { geri(); } : null}
      yenidenHesapla={() => { void taslak.diz(); }} yenile={taslak.yenile} kapat={taslak.sonKapat}
    />
  ) : null;
  useSeritUstu(kok, tasimaSeridi !== null);
  // Taşınan iş nereye oturduğu gözden kaçmasın diye bir süre çerçevelidir.
  useEffect(() => {
    if (sonHal?.tur !== 'tamam') return undefined;
    const idler = new Set([...tasinanIsler(sonHal.hareketler), ...sonHal.hareketler.flatMap((h) => h.kart ?? [])]);
    const l = [...(kok.current?.querySelectorAll<HTMLElement>('[data-is], [data-kart], tr[data-ps-satir], tr[data-satir]') ?? [])]
      .filter((x) => [x.dataset['is'], x.dataset['kart'], x.dataset['psSatir'], x.dataset['satir']].some((y) => y !== undefined && idler.has(y)));
    const kaldir = (): void => { for (const x of l) x.removeAttribute('data-tasindi'); };
    for (const x of l) x.setAttribute('data-tasindi', '');
    const cubuk = l.find((x) => x.dataset['is'] !== undefined && x.offsetParent !== null);
    if (idler.size === 1 && cubuk) tasinanaKay(cubuk);
    const t = setTimeout(kaldir, TASINDI_MS);
    return () => { clearTimeout(t); kaldir(); };
  }, [sonHal]);
  useAyrilmaUyarisi('Taşınan işler', (taslak?.sira.gonderilmemis ?? 0) > 0);

  const arizali = useMemo(() => m.tezgahlar.filter((t) => !t.fason && suAndakiDurus(m, t.id) !== null).length, [m]);
  const seciliKart = kartlar.find((k) => k.kok === kart) ?? kartlar.find((k) => k.kok === ilkKart(kartlar)) ?? null;
  useEffect(() => { if (secEmir !== null) { setKart(kartAnahtari(secEmir, bag, kokBul)); setVurgu(true); } }, [secEmir]);
  // 4246: başka sayfadan sipariş seçili gelinince (ya da seçim değişince) seçili emrin satırı görünüme gelir; görünüyorsa kaydırma olmaz.
  // Satır plan okunup çizilince vardır: her çizimde bakılır, seçim başına bir kez kaydırılır. Tahta ve liste ikisi de çizilebilir; görüneni seçilir.
  // Yalnız dikey: adım seçilince tahta çubuğa düzgün kayar, yatay kaydırma onu keserdi.
  const kaydirilan = useRef<string | null>(null);
  useEffect(() => {
    if (secEmir === null) { kaydirilan.current = null; return; }
    if (kaydirilan.current === secEmir) return;
    const el = [...(kok.current?.querySelectorAll<HTMLElement>('.tc-pyq-satir[data-satir], [data-liste-satir]') ?? [])]
      .find((x) => (x.dataset['satir'] ?? x.dataset['listeSatir']) === secEmir && (typeof x.checkVisibility === 'function' ? x.checkVisibility() : true));
    if (el === undefined) return;
    kaydirilan.current = secEmir;
    dikeyGorunumeGetir(el);
  });
  // 3330: kart açıkça seçildiyse (ilk kart kendiliğinden gösterilirken değil) tahtada o siparişin emirleri yanar, ötekiler solar. Hiçbir adımı
  // planda olmayan kartta tahta solmaz: yerleştirirken dolu yerler olduğu gibi görünür.
  const yanan = useMemo(() => { const k = !vurgu || kart === null ? undefined : kartlar.find((x) => x.kok === kart); return k && k.yerlesen > 0 ? new Set(k.emirler.map((e) => e.id)) : null; }, [vurgu, kart, kartlar]);
  const yananTahta = gelenYanan?.k ?? yanan ?? yayinEmirleri;
  // 4236 K4 D4: güncelleme ve bölme önizlemesi yokken "Dünle karşılaştır"ın seçilen andaki onaylı yerleri hayalettir.
  const dunHayalet = bolOn === null && eskiYer === null && dunAcik ? dunEski : null;
  const eskiYerGoster = bolOn === null ? eskiYer ?? dunHayalet?.yer ?? null : bolOn.kayanEski;
  const gelenOz = tur ? {} : { gelen, eskiYer: eskiYerGoster, eskiYerAdi: dunHayalet?.ad ?? null, eskiYerKisa: dunHayalet?.kisa ?? null, bolOnizleme: bolOn }, gelenListe = tur ? {} : { gelen, eskiYer: eskiYerGoster, eskiYerAdi: dunHayalet?.ad ?? null, eskiYerKisa: dunHayalet?.kisa ?? null };
  // Okların açıklaması tahtada ok olabilecekken görünür: seçili iş (Seçili iş) ya da seçili sipariş veya iş (Seçili sipariş).
  // T6: kalabalık tahtada "Oklar: seçili sipariş" yalnız seçili emri çizer; menü açıklaması bunu söyler (klasik tahta: Tezgâh ya da Sipariş gözü).
  const okYogun = gorunenSatirSayisi(goz === 'T' ? 'T' : 'S', m.tezgahlar.length, emirSirali, null) > YOGUN_SATIR;
  const okAcik = !tur && okKipi !== 'yok' && (okKipi === 'is' ? secIs !== null : yanan !== null || secIs !== null);
  // Seçileni sığdır (F): çoklu seçim, seçili iş, seçili sipariş ya da yanan kartın planlı işleri görünür genişliğe sığar.
  const sigdir = useCallback((): void => {
    const idler = coklu.size > 1 ? [...coklu] : secIs !== null ? [secIs]
      : Object.values(m.isler).filter((x) => (secEmir !== null ? x.job === secEmir : yanan?.has(x.job) ?? false)).map((x) => x.id);
    const l = idler.map((id) => m.isler[id]).filter((x) => x !== undefined);
    if (l.length === 0) { bildir('bilgi', 'Sığdırmak için bir iş ya da sipariş seçin.'); return; }
    // Görünen saat alanı: tahtanın genişliği eksi yapışık ad sütunu ve odağın sol payı.
    const k = document.querySelector<HTMLElement>('.tc-pyq-tahta'), ad = k?.querySelector<HTMLElement>('.tc-pyq-bas')?.offsetWidth ?? 0;
    const gorunen = (k?.clientWidth ?? 0) - ad - ODAK_PAYI;
    const r = sigdirma(Math.min(...l.map((x) => x.S)), Math.max(...l.map((x) => x.C)), gorunen > 0 ? gorunen : SIGDIRMA_ENI);
    if (tahtasiz(goz)) setGoz('T');
    setSaatEni(r.px); setOlcek(yakinOlcegi(r.px)); setOdak(r.odak);
  }, [coklu, secIs, secEmir, yanan, m, bildir, goz]);
  sigdirSon.current = sigdir;
  // 3792: önizleme açılınca paylar ve kayan iş görünüme gelir (telefonda ölçek küçülür, kapanınca eski ölçek döner); Esc önizlemeyi iptal eder.
  const bolOncesi = useRef<{ saatEni: number | null; olcek: KokpitOlcegi; odak: number | null; gorunum: KokpitGorunumu } | null>(null);
  const bolAcik = bolOn !== null;
  const bolIlk = bolOn?.isId ?? null, bolBas = bolOn?.aralik.bas ?? 0, bolSon = bolOn?.aralik.son ?? 0;
  const bolKayanlar = Object.keys(bolOn?.kayanEski ?? {}).join('|');
  useEffect(() => {
    if (!bolAcik) {
      const o = bolOncesi.current;
      if (o !== null) { bolOncesi.current = null; setSaatEni(o.saatEni); setOlcek(o.olcek); setOdak(o.odak); setGorunum(o.gorunum); }
      return;
    }
    bolOncesi.current ??= { saatEni, olcek, odak, gorunum };
    // Paylar tezgâh satırlarında görünür: Emirler ağacında adım satırı kapalı olabilir.
    setGorunum({ bakis: 'istasyon', kip: 'gantt' });
    setBolSuz(darEkran());
    // Ölçüm yerleşimden sonra yapılır (tahta telefonda ancak şimdi açılır, görünüm Tezgâhlar'a döner); sonra paylar ve kayan iş birlikte görünür.
    const kayanlar = bolKayanlar === '' ? [] : bolKayanlar.split('|');
    let iptal = false;
    const sigdir = (): void => {
      const k = document.querySelector<HTMLElement>('.tc-pyq-tahta'), ad = k?.querySelector<HTMLElement>('.tc-pyq-bas')?.offsetWidth ?? 0;
      const gorunen = Math.max((k?.clientWidth ?? 0) - ad - ONIZLEME_PAYI, ONIZLEME_EN_AZ);
      const r = sigdirma(bolBas, bolSon, gorunen);
      // Hafta ölçeği tahtayı hücre kipine çevirir; paylar çubuk olarak görünmeli.
      const o = yakinOlcegi(r.px);
      setSaatEni(r.px); setOlcek(o === 'H' ? '3' : o);
      // Tahtanın odak payı (ODAK_PAYI) paylara ayrılan yeri yemesin: sığdırılan aralık görünen alanın tamamını kullanır.
      setOdak(r.odak + ODAK_PAYI / r.px);
    };
    // Paylar ve kayan iş dikeyde de görünür: alttaki onay çubuğunun üstünde kalacak biçimde kaydırılır (kaydırma payı çubuk yüksekliğidir).
    const gorunumeGetir = (): void => {
      const k = document.querySelector<HTMLElement>('.tc-pyq-tahta');
      if (k === null) return;
      const hedefler = [...k.querySelectorAll<HTMLElement>('[data-taslak]'), ...kayanlar.flatMap((id) => [...k.querySelectorAll<HTMLElement>(`[data-is="${id.replace(/["\\]/g, '\\$&')}"]`)])];
      if (hedefler.length === 0) return;
      // Yalnız dikey kaydırılır (scrollIntoView sol sütunların altına yatay kaydırırdı): paylar ve kayan iş, kaydırıcının üstü ile onay çubuğu arasına sığar.
      let kab: HTMLElement | null = k.parentElement;
      while (kab !== null && !(kab.scrollHeight > kab.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(kab).overflowY))) kab = kab.parentElement;
      if (kab === null) return;
      const cubuk = document.querySelector<HTMLElement>('[data-bol-onayi]'), alt = cubuk ? cubuk.getBoundingClientRect().top : window.innerHeight, ust = kab.getBoundingClientRect().top;
      const bas = Math.min(...hedefler.map((h) => h.getBoundingClientRect().top)), son = Math.max(...hedefler.map((h) => h.getBoundingClientRect().bottom));
      const pay = 8;
      let dy = son + pay - alt;
      if (bas - dy < ust + pay) dy = bas - ust - pay;
      if (Math.abs(dy) > 1) kab.scrollBy({ top: dy });
    };
    const t1 = window.setTimeout(() => { if (!iptal) sigdir(); }, 60), t2 = window.setTimeout(() => { if (!iptal) sigdir(); }, 300), t3 = window.setTimeout(() => { if (!iptal) gorunumeGetir(); }, 600);
    return () => { iptal = true; window.clearTimeout(t1); window.clearTimeout(t2); window.clearTimeout(t3); };
  }, [bolAcik, bolIlk, bolBas, bolSon, bolKayanlar]);
  const bolVazgec = bolIstegi?.vazgec;
  useEffect(() => {
    if (bolVazgec === undefined || !bolAcik) return;
    const kapat = (ev: KeyboardEvent): void => {
      if (ev.key !== 'Escape' || document.querySelector('[role="dialog"], [role="alertdialog"]') !== null) return;
      ev.stopPropagation(); bolVazgec();
    };
    window.addEventListener('keydown', kapat);
    return () => { window.removeEventListener('keydown', kapat); };
  }, [bolVazgec, bolAcik]);
  // Önizleme kurulamadıysa (adım modelde yok) panel gizli kalmasın: bölme geri alınır, panel döner.
  useEffect(() => { if (bolIstegi !== null && !bolAcik) bolIstegi.vazgec(); }, [bolIstegi, bolAcik]);
  const [ozetAcik, setOzetAcik] = useState(false);
  const secimiKaldir = useCallback(() => { sec(null, null); setVurgu(false); setGelenYanan(null); }, [sec]);
  const kartSec = useCallback((k: string) => { setGelenYanan(null); if (k === kart && vurgu) secimiKaldir(); else { setKart(k); setVurgu(true); } }, [kart, vurgu, secimiKaldir]);
  // Liste düzeninde sorun paneli açık sipariş satırındaki adımdan açılır: satır kapanınca, başka sipariş açılınca ya da görünüm değişince
  // kapanır; açık kalırsa kayıt artık görünmeyen adıma girilir.
  const acikKart = vurgu ? kart : null;
  useEffect(() => { if (!klasik) setSorunAdimi(null); }, [klasik, acikKart, ldGorunum]);
  // Karta bağlı değişiklikler (saha olayı, geride kalan iş) kartta sayıyla görünür.
  const kartOlayi = useMemo(() => {
    const k = new Map<string, number>();
    for (const g of degisiklikListesi) if (g.emirId !== null) k.set(kartAnahtari(g.emirId, bag, kokBul), (k.get(kartAnahtari(g.emirId, bag, kokBul)) ?? 0) + 1);
    return k;
  }, [degisiklikListesi, bag, kokBul]);
  // Seç-yerleştir ile taşıma operasyon bölümünden başlar: tahtadan ya da Matristen seçilen iş bölümü büyütmez (bakılan yer kaymasın).
  // Başka iş ya da kart seçilince düşer.
  useEffect(() => { if (secIs !== null && secIs !== tasinacak) setTasinacak(null); }, [secIs]);
  useEffect(() => { setTasinacak(null); }, [seciliKart?.kok]);
  const adimAc = useCallback((emirId: string, isId: string) => {
    // Seçili operasyona yeniden basmak seçimi bırakır.
    if (tasinacak === isId) { setTasinacak(null); sec(null, null); return; }
    setTasinacak(isId); setGoster(isId); sec(emirId, isId);
  }, [sec, tasinacak, secIs]);
  const birak = useCallback(() => { setTasinacak(null); sec(null, null); }, [sec]);

  // Emir seçilince üstüne açılan paneller kapanır: seçilen emrin satırı görünür kalsın. Liste düzeninde panel kapanmaz: açık satırın
  // operasyonuna basmak yazılmakta olan ayarı düşürmesin.
  useEffect(() => { if (secEmir !== null && klasik) setAyarAcik(false); }, [secEmir]);
  const fark = (d: (typeof DURUMLAR)[number]): string => (say[d] === ilk.current[d] ? '' : ` (${say[d] > ilk.current[d] ? '+' : '−'}${String(Math.abs(say[d] - ilk.current[d]))})`);

  // Tezgâhta sorun bildir (3335 a): tezgâh adından Duruş ve mesai o tezgâhla açılır; aynı taslak komutu ve etki akışı.
  const sorunBildir = yazabilir && !tur
    ? (tezgah: string): void => { sec(null, null); setAyarAcik(false); setSorunAdimi(null); setSorunTezgahi((x) => ({ tezgah, n: (x?.n ?? 0) + 1 })); setEngelAcik(false); setKapasiteAcik(true); }
    : null;
  // Adıma sorun bildir (3335-3b): operasyon satırından açılır; seçim durur, satır görünür kalır.
  const adimSorunu = yazabilir && !tur
    ? (isId: string): void => { setAyarAcik(false); setAyarYon(null); setKapasiteAcik(false); setSorunTezgahi(null); setEngelAcik(false); setSorunAdimi(isId); }
    : null;
  // Elle böl (3488 c): yerleşmeyen adımın satırından açılır; öteki paneller kapanır.
  const elleBolAc = yazabilir && !tur && !salt
    ? (isId: string): void => { setAyarAcik(false); setAyarYon(null); setKapasiteAcik(false); setSorunTezgahi(null); setEngelAcik(false); setSorunAdimi(null); setBirlesPayi(null); setBolParca(null); setBolAdimi(isId); }
    : null;
  // 3751: pay birleştirme komutu (elle-bol ya da elle-bol-sil) taslağa yazılır, plan taslakta dizilir; Geri ile alınır, Canlıya al ile plana geçer.
  const birlestirYaz = useMemo(() => (yazabilir && !tur && !salt && taslak ? async (k: TaslakKomutu): Promise<boolean> => {
    const tamam = await taslak.yaz(k);
    if (tamam) bildir('bilgi', 'Paylar birleştirildi, taslağınıza yazıldı; Geri al ile alınır, plan "Canlıya al" ile değişir.');
    return tamam;
  } : null), [yazabilir, tur, salt, taslak, bildir]);
  const birlestirTahta = useMemo(() => (birlestirYaz ? (k: TaslakKomutu): void => { void birlestirYaz(k); } : null), [birlestirYaz]);
  const birlestirAc = birlestirYaz
    ? (payId: string): void => { setAyarAcik(false); setAyarYon(null); setKapasiteAcik(false); setSorunTezgahi(null); setEngelAcik(false); setSorunAdimi(null); setBolAdimi(null); setBirlesPayi(payId); }
    : null;
  // Kayıtlı elle bölmeler (adım kimliği -> parça sayısı): listede "Bölünmüş" işareti.
  const bolunmus = useMemo(() => Object.fromEntries(Object.entries((c as unknown as { elleBol?: Record<string, readonly unknown[]> }).elleBol ?? {}).map(([k, v]) => [k, v.length])), [c]);
  const adimEk = useMemo(() => adimEkleri(c), [c]);
  const adimBekle = useMemo(() => ustBeklemeleri(adimBeklemeleri(c, m.simdi), emirKaynagi, biten, m), [c, m, emirKaynagi, biten]);
  const kol = useMemo(() => kolNotlari(m, c.D, emirKaynagi), [c, m, emirKaynagi]);
  // 4293-2: Adım Durumu'nda yazılan son durum emrin notlarının ilk satırıdır; dilim okunamadıysa (yetki) yoktur.
  const sonDurumHam = o.depo.durum?.sonDurumlar ?? null;
  const sonDurum = useMemo(() => (sonDurumHam === null ? undefined : Object.fromEntries(Object.entries(sonDurumHam).flatMap(([id, s]) => (s.metin === null ? [] : [[id, sonDurumYazisi({
    metin: s.metin, kim: s.kisiAdi, zaman: zamanMetni(s.zaman),
  })]])))), [sonDurumHam]);
  const agacNotu = useCallback((e: KokpitEmri) => agacNotlari(m, e, { kol, adimBekle, adimEk, ...(sonDurum ? { sonDurum } : {}) }, zaman), [m, kol, adimBekle, adimEk, sonDurum, zaman]);
  const emirNotu = useCallback((e: KokpitEmri) => emirNotlari(m, e, kol, sonDurum), [m, kol, sonDurum]);
  const listeKartlari = useMemo(() => kartlar.filter((k) => k.emirler.some((e) => gorunenKume.has(e.id))), [kartlar, gorunenKume]);
  // Uyarı ve sıra bütün işlerden gelir; süzgecin dışında kalan iş tahtada soluktur.
  const kaynakOz = useMemo(() => (gorunum.bakis === 'kaynak' && gorunum.kip === 'gantt' ? kaynakGorunumu(kuyruklar('kaynak', m, isSatirlari(m, kartlar), planKisileri.kisiler)) : null), [gorunum, m, kartlar, planKisileri]);
  const gorunenKartlar = useMemo(() => (listeKartlari.length === kartlar.length ? null : new Set(listeKartlari.map((k) => k.kok))), [listeKartlari, kartlar]);
  // Sayfada tek birincil düğme (2155-9 a): taslakta değişiklik varken üst çubuktaki Canlıya al; yoksa açık satırın düğmesi. Araç çubuğundaki Canlıya al
  // ikincildir (3529): değişiklik yokken sayfayı tek bir sarı düğmeyle çağırmaz.
  const satirBirincil = !taslakVar && vurgu && satirBirincilIster(listeKartlari.find((k) => k.kok === kart));
  // Açık satırın adımına basınca iş seçilir ve tezgâhlarda görünüme gelir; seçili adıma yeniden basmak bırakır.
  const listeAdimSec = useCallback((emirId: string, isId: string): void => {
    if (secIs === isId) { sec(null, null); return; }
    // Siparişler Gantt'ında çubuğun satırı görünsün diye siparişi ve emri açılır.
    const ekle = (id: string) => (o: ReadonlySet<string>): ReadonlySet<string> => (o.has(id) ? o : new Set(o).add(id));
    setSiparisAcik(ekle(kartAnahtari(emirId, bag, kokBul))); setAgacAcik(ekle(emirId));
    sec(emirId, isId); setGoster(isId);
  }, [sec, secIs, bag, kokBul]);
  // Siparişler Gantt'ı: yalnız siparişler, sırası tablo ve kanbanla aynı (plan sırası; elle sıra önde) ya da gecikmeye göre.
  const siparisSatirlari = useMemo(() => {
    const gorunur = new Set(listeKartlari.map((k) => k.kok));
    const l0 = siraliKartlar(kartlar, m.isler, elleSira(c)).flatMap(({ k, emirler }): SiparisGrubu[] => {
      const l = emirler.filter((e) => gorunenKume.has(e.id));
      return k.siparis === null || !gorunur.has(k.kok) || l.length === 0 ? [] : [{ kok: k.kok, no: k.siparis.no ?? l[0]!.no, emirler: l, termin: k.termin }];
    });
    if (tablo.sira !== 'gecikme') return l0;
    // Gecikme sırasında siparişin yeri en çok geciken emrinin yeridir.
    const yer = new Map(siralaGecikme(l0.flatMap((g) => g.emirler), m.isler).map((e, i) => [e.id, i]));
    const enUst = (g: SiparisGrubu): number => Math.min(...g.emirler.map((e) => yer.get(e.id) ?? Infinity));
    return [...l0].sort((a, b) => enUst(a) - enUst(b));
  }, [kartlar, listeKartlari, m.isler, c, gorunenKume, tablo.sira]);
  const siparisEmirleri = useMemo(() => siparisSatirlari.flatMap((g) => g.emirler), [siparisSatirlari]);
  const siparissizEmir = gorunen.length - siparisEmirleri.length;
  // Emir çubuğu (Hafta ve üstü) adımlarını altında açar, tahta o emrin aralığına yakınlaşır.
  const siparisteIn = useCallback((_tur: 'siparis' | 'emir', id: string, S: number, C: number): void => {
    setAgacAcik((o) => (o.has(id) ? o : new Set(o).add(id))); inisSigdir({ S, C }); sec(id, null);
  }, [inisSigdir, sec]);
  // 5518: sipariş özeti Gantt'ın her sayfasında durur; siparişsiz emirde emrin kendisidir.
  const ozetKarti = !klasik && !tur && gorunum.kip === 'gantt' && goz === 'T' && vurgu ? kartlar.find((k) => k.kok === kart) ?? null : null;
  // Dar ekranda özet Siparişler dışında kapalı bir başlıktır: tahtayı örtmez, basınca açılır. Kişi açtıysa öteki siparişte de açık gelir.
  // Canlıya al açıkken Siparişler'de de kapalı gelir; pencerenin karar düğmelerini örtmez.
  const ozetYan = ldGorunum !== 'siparis' || onayAcik;
  // Siparişler dışında seçimi bırakmak özeti de kapatır (Siparişler'de özet siparişin seçimidir, iş bırakılınca durur).
  // Özetten en öne alma (5518): sıra komutu taslağa hemen yazılır, Geri al alır.
  const siradakiler = useMemo(() => (ozetKarti === null ? [] : siraliKartlar(kartlar, m.isler, elleSira(c))), [ozetKarti, kartlar, m.isler, c]);
  const enOne = ozetKarti === null || !taslak || !yazabilir || salt || c.plan === null || !siradakiler.some((s) => s.planli && s.k.kok === ozetKarti.kok) ? null : {
    zaten: basaAl(siradakiler, m.isler, new Set([ozetKarti.kok])) === null,
    yap: (): void => {
      const x = basaAl(siradakiler, m.isler, new Set([ozetKarti.kok]));
      if (x !== null) void taslak.yaz(siraKomutu(x)).then((tamam) => { if (tamam) bildir('bilgi', `${ozetKarti.siparis?.no ?? ozetKarti.emirler[0]?.no ?? ''} sırada en öne geçti; Geri al ile alınır.`); });
    },
  };
  const karttanOzet = ozetYan && !ozetAcik ? (): void => { setOzetAcik(true); } : null;
  const tahtadaSec = (job: string | null, isId: string | null): void => { if (job === null && ozetYan) secimiKaldir(); else sec(job, isId); };
  // Liste düzeninde boş tahta alanına basmak açık satırı kapatmaz; tezgâha sorun bildirme ayrıntılı Kokpit'tedir.
  const listeTahtasiYap = (tezgahTablosu: boolean) => (
    <>
      {sonucCubugu}
      {genelSerit()}
      {gorunen.length === 0 && m.emirler.length > 0 && bosNotu('emir')}
      {panelli(<Tahta
        hucreAc={tur ? null : hucreAc} hucreSecili={hucre} pencereDeposu={pencereDeposu} ufukSonu={ufukSonu} satirBoyu={satirBoyu} kumeAc={(S) => { olcekSec('G', S); }} adimSayim={adimSayim} m={mTahta} cx={cx} goz="T" olcek={olcek} emirler={gorunen} tablo={tezgahTablosu ? tablo : null} kaynak={tezgahTablosu ? kaynakOz : null} uyar={uyar} secEmir={secEmir} secIs={secIs} sec={tahtadaSec} ozetAc={karttanOzet} zaman={zaman}
        sirala={tur ? null : sirala} tasi={yazabilir && !tur && !salt ? tasiDene : null} planaAl={yazabilir && !tur && !salt ? planaAlDene : null} once={once} gunAc={gunAc} uyari={uyarYaz} goster={goster} odak={odak} oneri={tur ? oneri : null}
        yerlestirme={tur ? null : yerHedefi} yanan={tur ? null : yananTahta} secimiKaldir={gelenYanan ? () => { setGelenYanan(null); } : listedeSecimKalir}
        sorunBildir={null} bol={elleBolAc} birlestir={birlestirTahta} birlestirAc={birlestirAc} onizle={tur || salt ? null : onizle} okKipi={tur ? 'yok' : okKipi}
        coklu={coklu.size > 1 ? coklu : undefined} saatEni={saatEni} cokluSec={yazabilir && !tur && !salt ? cokluSec : null} grupKaydir={yazabilir && !tur && !salt ? grupKaydir : null} malzeme={malzeme} {...gelenOz}
      />, 'T')}
      <Liste adimSayim={adimSayim} m={m} cx={cx} goz="T" emirler={gorunen} secEmir={secEmir} secIs={secIs} zaman={zaman} sec={sec} yanan={tur ? null : yananTahta} sorunBildir={null} {...gelenListe} />
    </>
  );
  const listeTahtasi = listeTahtasiYap(false);
  // Engel yokken düğme çizilmez (3529): üst çubukta yer kaplamaz. Panel açıkken sayı sıfıra düşse de kapatılabilsin diye durur.
  const engelDugmesi = (engelOzet.toplam > 0 || engelAcik) && (
    <button type="button" className="tc-pyq-ok tc-pyq-engel-dugme" aria-pressed={engelAcik} data-engel-var={engelOzet.toplam > 0 ? '' : undefined}
      title="Son planda plana girmeyen adımlar ve uyarılar; nedeni ve ne yapılacağı" disabled={tur !== null} onClick={engelAc}>
      <Simge ad="alert" boyut="k" /><b>{engelOzet.toplam}</b><span>Engeller</span>
    </button>
  );
  const bakisSayisi: Readonly<Record<KokpitBakisi, number>> = { emir: m.emirler.length, siparis: kartlar.filter((k) => k.siparis !== null).length, istasyon: grupSayisi(m.tezgahlar), kaynak: m.tezgahlar.filter((t) => !fasonMu(t.id)).length };
  // Durum süzgeci satırda açıktır; seyrek "Dikkat" süzgeçleri Diğer menüsündedir: menü basılı süzgeç sayısını, yoksa dikkat isteyen bir şey olduğunu gösterir.
  const basiliDikkat = (gerideSuz ? 1 : 0) + (hazirlikSuz ? 1 : 0) + (ufukSuz ? 1 : 0);
  const dikkatVar = Boolean(gerideRozeti) || Boolean(hazirlikRozeti) || ufukDisiSay > 0 || Boolean(engelDugmesi);
  // Plan menüsü (3504 b): sade ve ayrıntılı Kokpit'te aynıdır. Üç fiil: Planı güncelle (sıra korunur), Baştan kur (sıra da değişir), Yerleştir
  // (yeri olmayan işe yer). İlk bakışta üç satır (3414); kısmi baştan kurma, seçili siparişi yerleştirme ve yön ayarı Diğer seçeneklerdedir.
  const planMenusu = (kapat: () => void): ReactNode => {
    const pd = seciliKart ? planlaDurumu : null;
    // Kısmen planlı emir de baştan kurulur (yerleştirilemez); eksik adımları böyle yerleşir.
    const planli = seciliKart ? yenidenPlanlanacaklar(m, seciliKart) : [];
    const kismiVar = seciliKart !== null && seciliKart.emirler.some((e) => kismiPlanli(m, e));
    // Baştan kurma kurulmuş planın üstünde çalışır; plan yokken satırlar pasiftir ve nedenini yazar.
    const planYok = c.plan === null, PLAN_YOK = 'Henüz plan yok; önce planı kurun';
    const guncelle = bekleyenUygulayici;
    return (
      <>
        <button type="button" role="menuitem" disabled={!guncelle || guncelle.suruyor} onClick={() => { kapat(); if (guncelle) { guncelOnce.current = { m, c, yeni: islenecekYeniler(ortakBekleyen, yeniKume) }; setGuncelleme(null); guncelle.uygula(); } }}>
          <span>{guncelle ? `Planı güncelle (${String(guncelle.say)})` : 'Planı güncelle'}<small>{GUNCELLE_NOTU}</small>
            <small data-guncelle-ozet="">{guncelle ? guncelleOzeti : taslakVar ? 'Değişiklikleriniz varken canlıya alma şeridinden güncellenir' : 'Plan güncel; işlenecek yeni kayıt yok'}</small></span>
        </button>
        <button type="button" role="menuitem" disabled={planYok || plansizlar.length === 0} onClick={() => { kapat(); void yenidenPlanla(plansizlar, `${String(plansizlar.length)} plansız emir yerleştirildi.`); }}>
          <span>Plansızları yerleştir ({plansizlar.length})<small>{plansizlar.length === 0 ? 'Yeri olmayan emir yok' : planYok ? PLAN_YOK : PLANSIZ_NOTU}</small></span>
        </button>
        {/* Düğmenin dışındadır: plansız emir yokken düğme pasif ve soluktur, not okunur kalır. */}
        {cikarilanlar > 0 && <small className="tc-pyq-menu-not" data-cikarilan-notu="">{DISARIDA_NOTU(cikarilanlar)}</small>}
        <button type="button" role="menuitem" disabled={planYok} onClick={() => { kapat(); setBastanKur(ilkSecim('tum', null)); }}>
          <span>Baştan kur…<small>{planYok ? PLAN_YOK : BASTAN_NOTU}</small></span>
        </button>
        <button type="button" role="menuitem" data-geride="" disabled={planYok || geride.emirler.length === 0} onClick={() => { kapat(); void yenidenPlanla(geride.emirler, `Geride kalan ${String(geride.emirler.length)} emir baştan kuruldu.`); }}>
          <span>Geride kalanları baştan kur ({geride.emirler.length})<small>{planYok ? PLAN_YOK : geride.emirler.length === 0 ? (geride.kilitli > 0 ? `Geride kalan ${String(geride.kilitli)} iş elle kilitli; kilidi kaldırmadan taşınmaz` : 'Geride kalan iş yok') : `Başlaması gereken saati geçmiş, başlamamış işler şimdiden sonraya dizilir; sonraki adımları da kayar.${geride.kilitli > 0 ? ` Elle kilitli ${String(geride.kilitli)} iş yerinde kalır.` : ''}`}</small></span>
        </button>
        {/* Seyrek kullanılanlar bir basışla açılır (3414, 4662): menü ilk bakışta dört iş gösterir. */}
        <button type="button" className="tc-pyq-menu-diger-dugme" aria-expanded={digerAcik} onClick={() => { setDigerAcik(!digerAcik); }}>
          <Simge ad={digerAcik ? 'down' : 'chev-right'} boyut="k" /><span>Seçili sipariş ve plan ayarları</span>
        </button>
        <div className="tc-pyq-menu-diger" data-kapali={digerAcik ? undefined : ''}>
          <button type="button" role="menuitem" disabled={planYok || planli.length === 0} onClick={() => { kapat(); setBastanKur(ilkSecim('secili', seciliKart)); }}>
            <span>Seçili siparişi baştan kur<small>{planYok ? PLAN_YOK : planli.length === 0 ? (seciliKart ? 'Seçili siparişin planda yeri yok; önce yerleştirin' : 'Önce sıradan bir sipariş seçin') : `Bu siparişin işleri yeniden dizilir; kilitleri pencerede seçersiniz, başlamış iş yerinde kalır.${plansizlar.length > 0 ? ` Plansız ${String(plansizlar.length)} emir de yerleşir.` : ''}`}</small></span>
          </button>
          <div className="tc-pyq-menu-secili" role="group" aria-label="Seçili siparişi yerleştir" data-pasif={pd ? undefined : ''}>
            <span>Seçili siparişi yerleştir<small>{pd ? `${pd.emirNo} · ${String(pd.adim)} adım · yönü seçin` : kismiVar ? 'Kısmen planda; eksik adımları "Seçili siparişi baştan kur" yerleştirir' : seciliKart ? 'Zaten planda; baştan kurun' : 'Önce sıradan bir sipariş seçin'}</small></span>
            <span className="tc-pyq-menu-yon">
              <button type="button" role="menuitem" disabled={!pd || !pd.ileriHazir} title="İlk boş saate yerleştirir" onClick={() => { kapat(); planlaIste('ileri'); }}>İleriye</button>
              <button type="button" role="menuitem" disabled={!pd || !pd.terminVar} title={pd && !pd.terminVar ? 'Emrin termini yok; geriye yerleştirilemez.' : 'Termine yetişecek en geç saate yerleştirir'} onClick={() => { kapat(); planlaIste('geri'); }}>Teslimden geriye</button>
            </span>
          </div>
          <button type="button" role="menuitem" disabled={!pd || !pd.isaretliHazir} onClick={() => { kapat(); planlaIste('isaretli'); }}>
            <span>İşaretli adımları yerleştir ({pd?.isaretli ?? 0})<small>{pd && pd.isaretli > 0 ? 'Tabloda tezgâh ya da saat seçtiğiniz adımlar; boş bıraktığınızı sistem doldurur' : 'İşaretli adım yok; tabloda tezgâh ya da saat seçin'}</small></span>
          </button>
          {/* Yön bir ayardır (eylem değil): seçili olan işaretli durur; değiştirmek Ayarlar'ı etkisiyle açar. */}
          <b className="tc-pyq-menu-baslik" role="presentation">Ayar · tüm planın yönü</b>
          {(['ileri', 'geri'] as const).map((y) => (
            <button type="button" key={y} role="menuitemradio" aria-checked={planYonu(c) === y} disabled={tur !== null}
              onClick={() => { kapat(); if (planYonu(c) === y) return; sec(null, null); setKapasiteAcik(false); setSorunAdimi(null); setAyarYon(y); setEngelAcik(false); setAyarAcik(true); }}>
              {planYonu(c) === y ? <Simge ad="check" boyut="k" /> : <i className="tc-pyq-menu-bosluk" aria-hidden="true" />}<span>{YON_ADI[y]}<small>{YON_ACIKLAMASI[y]}</small></span>
            </button>
          ))}
          <b className="tc-pyq-menu-baslik" role="presentation">Ayar · aparat, takım ve ölçü aleti</b>
          <button type="button" role="menuitem" disabled={tur !== null}
            onClick={() => { kapat(); sec(null, null); setKapasiteAcik(false); setSorunAdimi(null); setAyarYon(planYonu(c)); setEngelAcik(false); setAyarAcik(true); }}>
            <Simge ad="layers" boyut="k" /><span>Aparat, takım ve ölçü aleti kısıtı<small>{KAYNAK_KISITLARI.map((k) => `${kaynakAdi(k)}: ${secimAdi(kaynakSecimi(ayarTaslagi(c), k))}`).join(' · ')}</small></span>
          </button>
          <button type="button" role="menuitem" onClick={() => { kapat(); sec(null, null); setAyarAcik(false); setSorunTezgahi(null); setSorunAdimi(null); setEngelAcik(false); setKapasiteAcik(true); }}>
            <Simge ad="wrench" boyut="k" /><span>Duruş ve mesai<small>İstasyonların duruşları ve ek mesaisi</small></span>
          </button>
        </div>
      </>
    );
  };
  // Kapı iki düzende de aynıdır; şeridi açar ve kapatır.
  const kapi = (yazabilir || canliyaAlir) && (
    <span className="tc-pyq-gonder" ref={kapiYeri}>
      <YayinKapisi canliyaAlir={canliyaAlir} acik={onayAcik} kilit={yayinKilidi} fark={yayin.fark} taslak={taslak} bekleyen={ortakBekleyen.length} onayda={yayin.onayda} yaziliyor={yayinYaziliyor} bas={() => { yayinAcKapa(!onayAcik); }} />
    </span>
  );
  return (
    <EmirKisaSaglayici value={emirKisa}>
    <HazirlikBaglami.Provider value={hazirlikBaglami}>
    <AdimNedenleriSaglayici.Provider value={nedenBaglami}>
    <YayinIsaretleri.Provider value={onayAcik ? yayinEmirleri : null}>
    <div className="tc-pyq" data-bol-onizleme={salt ? '' : undefined} data-satir-boyu={satirBoyu} data-goz={goz} data-duzen={klasik ? 'klasik' : 'liste'} data-tam={siraTam ? '' : undefined} ref={kok}>
      {!klasik && (
        <div className="tc-pyq-ust tc-pyq-ust-sade">
          {tahtasiz(goz) && <button type="button" className="tc-pyq-ok" title="Sipariş listesine dön" onClick={() => { setGoz('T'); }}><Simge ad="chev-left" boyut="k" /><span>Listeye dön</span></button>}
          {!tahtasiz(goz) && (
            <span className="tc-pyq-kg" role="group" aria-label="Görünüm">
              <span className="tc-pyq-seg tc-pyq-kg-bakis" role="group" aria-label="Bakış">
                {BAKISLAR.map(([x, ad, simge]) => (
                  <button type="button" key={x} data-kg-bakis={x} aria-pressed={gorunum.bakis === x} title={`${BAKIS_NOTU[x]} (${String(bakisSayisi[x])})`} onClick={() => { gorunumSec({ bakis: x }); }}>
                    <Simge ad={simge} boyut="k" /><span>{ad}</span>
                  </button>
                ))}
              </span>
              <span className="tc-pyq-seg tc-pyq-kg-kip" role="group" aria-label="Kip">
                {KIPLER.map(([x, ad, simge]) => (
                  <button type="button" key={x} data-kg-kip={x} aria-pressed={gorunum.kip === x} title={`${ad}: ${KIP_NOTU[x]}`} onClick={() => { gorunumSec({ kip: x }); }}>
                    <Simge ad={simge} boyut="k" /><span>{ad}</span>
                  </button>
                ))}
              </span>
            </span>
          )}
          <span className="tc-pyq-ust-bosluk" aria-hidden="true" />
          {yazabilir && adim > 0 && <button type="button" className="tc-pyq-ok tc-pyq-geri-dugme" title="Geri al (Ctrl+Z): son değişikliğiniz" disabled={diziliyor || salt} onClick={() => { geri(); }}><Simge ad="back" boyut="k" /><span>Geri al</span><Sayi n={adim} /></button>}
          {yazabilir && ileriAdim > 0 && <button type="button" className="tc-pyq-ok tc-pyq-ileri-dugme" title="İleri al (Ctrl+Y): geri aldığınız değişiklik" aria-label="İleri al" disabled={diziliyor || salt} onClick={() => { ileri(); }}><Simge ad="forward" boyut="k" /></button>}
          {yazabilir && <Acilir ad="Plan" etiket="Plan" simge="play" sinif="tc-pyq-planla" disabled={mesgul || tur !== null}>{planMenusu}</Acilir>}
          {siraTam && <button type="button" className="tc-pyq-ok tc-pyq-kucult" title="Tam sayfadan çık (Esc)" onClick={() => { siraTamSec(false); }}><Simge ad="fit" boyut="k" /><span>Küçült</span></button>}
          {kapi}
          <span className="tc-pyq-ust-kir" aria-hidden="true" />
          <span className="tc-pyq-suzgec" role="group" aria-label="Durum süzgeci">
            {DURUMLAR.map((d) => (
              <button type="button" key={d} data-d={d} aria-pressed={suz === d} onClick={() => { setSuz(suz === d ? null : d); }}><b>{say[d]}</b>{DURUM_ADI[d]}</button>
            ))}
            {IS_SUZGECLERI.map(([k, ad, not]) => (
              <button type="button" key={k} data-d={k} aria-pressed={suz === k} title={not} onClick={() => { setSuz(suz === k ? null : k); }}><b>{isSuzgeci[k].size}</b>{ad}</button>
            ))}
          </span>
          {yetki.planYaz && <PersonelUyarisi c={c} taslak={yazabilir ? taslak : null} kilitli={mesgul || tur !== null || salt} bildir={bildir} satir />}
          {yetki.planYaz && <KisiCakismasi l={cakismalar} m={mSunucu} zaman={zaman} emirKisa={emirKisa} kilitli={tur !== null || salt} goster={(emirId, isId) => { sec(emirId, isId); setGoster(isId); }} />}
          <Acilir ad={<span className="tc-pyq-gizli-ad">Diğer</span>} etiket="Diğer görünümler ve süzgeçler" simge="more" sinif="tc-pyq-kg-diger" etkin={basiliDikkat > 0}
            ek={basiliDikkat > 0 ? <b className="tc-pyq-suz-say" data-suz-basili="">{basiliDikkat}</b> : dikkatVar ? <b className="tc-pyq-suz-say" data-d="gec" aria-label="Dikkat isteyen var">!</b> : null}>
            {(kapat) => (
              <>
                {IS_SUZGECLERI.map(([k, ad, not]) => (
                  <button type="button" key={k} role="menuitemcheckbox" className="tc-pyq-is-suz" aria-checked={suz === k} onClick={() => { kapat(); setSuz(suz === k ? null : k); }}><Simge ad={k === 'bugun' ? 'clock' : 'play'} boyut="k" /><span>{`${ad} · ${String(isSuzgeci[k].size)}`}<small>{not}</small></span></button>
                ))}
                {dikkatVar && <b className="tc-pyq-menu-baslik" role="presentation">Dikkat</b>}
                {gerideRozeti}
                {hazirlikRozeti}
                {ufukDisiSay > 0 && (
                  <button type="button" className="tc-pyq-ok tc-pyq-ufuk-rozet" aria-pressed={ufukSuz} aria-label={`${String(ufukDisiSay)} Ufka sığmayan emir`} data-ufuk-rozet="" disabled={tur !== null} title={`Planlama ufkundan sonra biten emirler (ufuk ${zaman(ufukSonu).slice(0, 5)}); basınca yalnız bunlar görünür`} onClick={() => { setUfukSuz(!ufukSuz); }}>
                    <Simge ad="clock" boyut="k" /><b>{ufukDisiSay}</b><span>Ufka sığmayan</span>
                  </button>
                )}
                {engelDugmesi}
                {!tahtasiz(goz) && (
                  <>
                  <b className="tc-pyq-menu-baslik" role="presentation">Diğer çizimler</b>
                  <button type="button" role="menuitem" onClick={() => { kapat(); setGoz('M'); }}><Simge ad="layers" boyut="k" /><span>Matris<small>İstasyon × gün yükü</small></span></button>
                  <button type="button" role="menuitem" onClick={() => { kapat(); setGoz('B'); }}><Simge ad="layers" boyut="k" /><span>3B<small>Yük yüzeyi</small></span></button>
                  <button type="button" role="menuitem" onClick={() => { kapat(); o.git('plan'); }}><Simge ad="gantt" boyut="k" /><span>{MOTOR_TAHTASI}<small>{MOTOR_TAHTASI_NOTU}</small></span></button>
                  <b className="tc-pyq-menu-baslik" role="presentation">Görünüm seçenekleri</b>
                  <button type="button" role="menuitemcheckbox" aria-checked={butunTezgahlar} onClick={() => { kapat(); setButunTezgahlar(!butunTezgahlar); }}><Simge ad="layers" boyut="k" /><span>Bütün istasyonları göster</span></button>
                  {kaynakOz !== null && <button type="button" role="menuitem" onClick={() => { kapat(); csvIndir('kokpit-makine-ve-kisi', KAYNAK_CSV_BASLIKLARI, kaynakCsv(kaynakOz)); }}><Simge ad="download" boyut="k" /><span>CSV indir<small>Makine ve kişilerin yükü ve iş sayısı</small></span></button>}
                  <button type="button" role="menuitemcheckbox" aria-checked={satirBoyu === 'siki'} disabled={dokunmatik} onClick={() => { kapat(); satirBoyuSec(satirBoyu === 'siki' ? 'rahat' : 'siki'); }}><Simge ad="layers" boyut="k" /><span>Sıkı satırlar<small>{dokunmatik ? 'Dokunmatik ekranda kapalı' : 'Daha çok satır; çubuk yazısı yanında ya da ipucunda'}</small></span></button>
                  <button type="button" role="menuitemcheckbox" aria-checked={onceAcik} onClick={() => { kapat(); setGoz('T'); setOnceAcik(!onceAcik); }}><Simge ad="layers" boyut="k" /><span>Önce / sonra<small>İstasyonlarda onaylı planla karşılaştır</small></span></button>
                  {dunOkur && <button type="button" role="menuitemcheckbox" aria-checked={dunAcik} onClick={() => { kapat(); setDunAcik(!dunAcik); }}><Simge ad="rotate" boyut="k" /><span>Dünle karşılaştır<small>Bütün planda dünden bu yana ne değişti</small></span></button>}
                    {!siraTam && <button type="button" role="menuitem" className="tc-pyq-tam-dugme" data-kg-tam="" onClick={() => { kapat(); siraTamSec(true); }}><Simge ad="expand" boyut="k" /><span>Tam sayfa<small>Menüler gizlenir; Esc ya da Küçült döner</small></span></button>}
                  </>
                )}
              </>
            )}
          </Acilir>
          <label className="tc-pyq-ara"><Simge ad="search" boyut="k" /><input type="search" value={ara} placeholder="Sipariş, emir, ürün, istasyon" aria-label="Ara" onChange={(ev) => { setAra(ev.target.value); }} /></label>
        </div>
      )}
      {klasik && (
      <div className="tc-pyq-ust">
        <button type="button" className="tc-pyq-ok tc-pyq-sade-don" title="Sade Kokpit'e dön" onClick={() => { duzenSec(false); }}><Simge ad="chev-left" boyut="k" /><span>Sade Kokpit</span></button>
        {yazabilir && (
          <Acilir ad="Plan" etiket="Plan" simge="play" sinif="tc-pyq-planla" disabled={mesgul || tur !== null}>{planMenusu}</Acilir>
        )}
        <span className="tc-pyq-suzgec" role="group" aria-label="Durum süzgeci">
          {DURUMLAR.map((d) => (
            <button type="button" key={d} data-d={d} aria-pressed={suz === d} onClick={() => { setSuz(suz === d ? null : d); }}><b>{say[d]}</b>{DURUM_ADI[d]}{fark(d)}</button>
          ))}
        </span>
        {gerideRozeti}
        {hazirlikRozeti}
          {ufukDisiSay > 0 && (
          <button type="button" className="tc-pyq-ok tc-pyq-ufuk-rozet" aria-pressed={ufukSuz} aria-label={`${String(ufukDisiSay)} Ufka sığmayan emir`} data-ufuk-rozet="" disabled={tur !== null} title={`Planlama ufkundan sonra biten emirler (ufuk ${zaman(ufukSonu).slice(0, 5)}); basınca yalnız bunlar görünür`} onClick={() => { setUfukSuz(!ufukSuz); }}>
            <Simge ad="clock" boyut="k" /><b>{ufukDisiSay}</b><span>Ufka sığmayan</span>
          </button>
        )}
        {arizali > 0 && (
          <button type="button" className="tc-pyq-ok tc-pyq-ariza" aria-pressed={kapasiteAcik} title="Şu anda arızada ya da bakımda olan tezgâhlar; Duruş ve mesai açılır" disabled={tur !== null}
            onClick={() => { if (!kapasiteAcik) sec(null, null); setAyarAcik(false); setSorunTezgahi(null); setSorunAdimi(null); setEngelAcik(false); setKapasiteAcik(!kapasiteAcik); }}>
            <Simge ad="wrench" boyut="k" /><b>{arizali}</b><span>Arıza</span>
          </button>
        )}
        {engelDugmesi}
        <label className="tc-pyq-ara"><Simge ad="search" boyut="k" /><input type="search" value={ara} placeholder="Emir, sipariş, ürün, tezgâh" aria-label="Ara" onChange={(ev) => { setAra(ev.target.value); }} /></label>
        <span className="tc-pyq-gorunum-satiri" id="tc-pyq-gorunum" data-kapali={gorunumAcik || goz !== 'T' ? undefined : ''}>
          <span className="tc-pyq-seg" role="group" aria-label="Görünüm">
            {GOZLER.map(([k, ad]) => <button type="button" key={k} data-goz={k} aria-pressed={goz === k} onClick={() => { setGoz(k); }}>{ad}</button>)}
          </span>
          <OlcekSeridi sinif="tc-pyq-seg tc-pyq-olcek" surguSinifi="tc-pyq-yakin" olcek={olcek} sec={olcekSec} saatEni={simdikiEn} yakinlas={yakinlas} sigdir={sigdir} />
        </span>
        <span className="tc-pyq-gi" role="group" aria-label="Geri ve İleri">
          <button type="button" className="tc-pyq-ok" title="Geri al (Ctrl+Z): son değişikliğiniz" disabled={!yazabilir || diziliyor || tur !== null || adim === 0} onClick={() => { geri(); }}><Simge ad="chev-left" boyut="k" /><span>Geri</span><Sayi n={adim} /></button>
          {/* İleri yalnız geri alınmış değişiklik varken görünür: araç satırı dar ekranda kalabalıklaşmasın. */}
          {ileriAdim > 0 && <button type="button" className="tc-pyq-ok" title="İleri (Ctrl+Y): geri alınan değişikliği yeniden yapar" disabled={!yazabilir || diziliyor || tur !== null} onClick={() => { ileri(); }}><span>İleri</span><Simge ad="chev-right" boyut="k" /><Sayi n={ileriAdim} /></button>}
        </span>
        {hareketler.length > 0 && tumPlanDiziliyor(dizmeIsleri(c)) && <span className="tc-pyq-sirada" role="status">{TUM_PLAN_NOTU}</span>}
        {coklu.size > 1 && <span className="tc-pyq-sirada" role="status">{coklu.size} iş seçili · birlikte kayar</span>}
        {TUR_ACIK && <Dugme simge="route" className="tc-pyq-tur-dugme" onClick={turBaslat} disabled={tur !== null}>Sorunları sırayla çöz</Dugme>}
        <button type="button" className="tc-pyq-ok tc-pyq-gorunum-dugme" aria-expanded={gorunumAcik || goz !== 'T'} aria-controls="tc-pyq-gorunum" title="Görünüm ve ölçek seçenekleri" disabled={goz !== 'T'} onClick={() => { setGorunumAcik(!gorunumAcik); }}>
          <Simge ad="layers" boyut="k" /><span>Görünüm</span>
        </button>
        <Acilir ad="Araçlar" etiket="Araçlar" simge="wrench" etkin={onceAcik || ayarAcik || kapasiteAcik}>
          {(kapat) => (
            <>
              <button type="button" role="menuitemcheckbox" aria-checked={onceAcik} title="Onaylı planla karşılaştır (B)" onClick={() => { kapat(); setOnceAcik(!onceAcik); }}><Simge ad="layers" boyut="k" /><span>Önce / sonra</span></button>
              {dunOkur && <button type="button" role="menuitemcheckbox" aria-checked={dunAcik} onClick={() => { kapat(); setDunAcik(!dunAcik); }}><Simge ad="rotate" boyut="k" /><span>Dünle karşılaştır</span></button>}
              {([['is', 'Oklar: seçili iş', 'Üstüne gelinen ya da seçili işin önceki ve sonraki adımı'], ['siparis', 'Oklar: seçili sipariş', 'Seçili siparişin bütün adımları'], ['yok', 'Oklar kapalı', 'Bağ oku çizilmez']] as const).map(([k, ad, aciklama]) => (
                <button type="button" key={k} role="menuitemradio" aria-checked={okKipi === k} onClick={() => { kapat(); setOkKipi(k); }}><Simge ad="route" boyut="k" /><span>{ad}<small>{k === 'siparis' && okYogun ? YOGUN_OK_ACIKLAMASI : aciklama}</small></span></button>
              ))}
              <button type="button" role="menuitemcheckbox" aria-checked={satirBoyu === 'siki'} disabled={dokunmatik} onClick={() => { kapat(); satirBoyuSec(satirBoyu === 'siki' ? 'rahat' : 'siki'); }}><Simge ad="layers" boyut="k" /><span>Sıkı satırlar<small>{dokunmatik ? 'Dokunmatik ekranda kapalı' : 'Daha çok satır; çubuk yazısı yanında ya da ipucunda'}</small></span></button>
              <button type="button" role="menuitemcheckbox" aria-checked={kapasiteAcik} title="Tezgâhın arıza, bakım ve ek mesaisi" disabled={tur !== null}
                onClick={() => { kapat(); if (!kapasiteAcik) sec(null, null); setAyarAcik(false); setSorunTezgahi(null); setSorunAdimi(null); setEngelAcik(false); setKapasiteAcik(!kapasiteAcik); }}><Simge ad="wrench" boyut="k" /><span>Duruş ve mesai</span></button>
              <button type="button" role="menuitem" title="Ayarlar ve raporlar sayfasını aç" disabled={tur !== null}
                onClick={() => { kapat(); o.git('ayarlar'); }}><Simge ad="gear" boyut="k" /><span>Ayarlar</span></button>
              <button type="button" role="menuitem" disabled={tur !== null} onClick={() => { kapat(); o.git('plan'); }}><Simge ad="gantt" boyut="k" /><span>{MOTOR_TAHTASI}<small>{MOTOR_TAHTASI_NOTU}</small></span></button>
            </>
          )}
        </Acilir>
        {kapi}
      </div>
      )}
      {klasik && yazabilir && !tur && (
        <Yol
          m={m} p={p} kart={seciliKart} vurgu={vurgu} zaman={zaman} pd={seciliKart ? planlaDurumu : null} plansiz={plansizlar.length} taslakVar={taslakVar} mesgul={mesgul}
          malzemeBekleyen={malzeme?.bekleyen} kolPartileri={kol.partiler} oner={(y) => { if (seciliKart) { setKart(seciliKart.kok); setVurgu(true); } planlaIste(y); }} hamle={hamleUygula} surum={surum}
          eksikPlanla={() => { if (seciliKart) void yenidenPlanla(eksikPlanlanacaklar(m, seciliKart), `${seciliKart.siparis?.no ?? seciliKart.emirler[0]?.no ?? ''}: eksik adımlar planlandı.`); }}
          hepsiniPlanla={() => { void yenidenPlanla(plansizlar, `${String(plansizlar.length)} plansız emre yer verildi.`); }}
          yenidenPlanla={() => { if (seciliKart) void yenidenPlanla(seciliKart.emirler.filter((e) => e.durum !== 'plansiz').map((e) => e.id), `${seciliKart.siparis?.no ?? seciliKart.emirler[0]?.no ?? ''} yeniden planlandı.`); }}
          onayaGec={() => { sec(null, null); setAyarAcik(false); setSorunAdimi(null); yayinAcKapa(true); }}
        />
      )}
      {salt && <p className="tc-pyq-degisim" role="status" data-onizleme=""><b>Önizleme: plan değişmedi</b><span>Canlıya al, bölme uygulanınca ya da vazgeçilince açılır.</span></p>}
      {onayAcik && (yazabilir || canliyaAlir) && (
        <YayinSeridi
          o={o} c={c} p={p} malzeme={malzeme.satirlar} taslak={taslak} fark={yayin.fark} sen={yayin.sen} senYaz={yayin.senYaz} kilit={yayinKilidi}
          ustteGuncelle={yetki.planYaz && ortakCalisma !== null && ortakCalisma.plan !== null && !planGuncel(ortakCalisma)} goster={yayinGoster} listede={() => { setListeGosterilen(null); setOzetAcik(false); }} yak={yayinYak} yaziliyorYaz={setYayinYaziliyor} kapat={yayinKapat}
        />
      )}
      {klasik && yetki.planYaz && <PersonelUyarisi c={c} taslak={yazabilir ? taslak : null} kilitli={mesgul || tur !== null || salt} bildir={bildir} />}
      {bolOn !== null && bolOn.tezgahlar.size < m.tezgahlar.length && <BolSuzgeci say={bolOn.tezgahlar.size} suz={bolSuz} sec={setBolSuz} />}
      {bolOn !== null && bolIstegi !== null && (
        <BolOnayi o={bolOn} bekle={taslak?.mesgul === true} duzenle={bolIstegi.vazgec} vazgec={bolIstegi.vazgec} uygula={bolIstegi.uygula} />
      )}
      {dunAcik && <DunleKarsilastir kapat={() => { setDunAcik(false); }} hayaletKoy={setDunEski} c={c} m={m} goster={(emirId, isId) => { sec(emirId, isId); setGoster(isId); }} />}
      {/* Kendi başlığında sonuç satırı olmayan görünümler (tablo, kanban, matris, 3B, tezgâh listesi) onu üstte gösterir. */}
      {!klasik && (goz === 'B' || goz === 'M' || gorunum.kip !== 'gantt') && sonucCubugu}
      {!klasik ? (
        <div className="tc-pyq-govde" data-ozet={ozetKarti !== null ? '' : undefined}>
        <div className="tc-pyq-ana">
          {goz === 'B' ? (
            <section className="tc-pyq-bolum tc-pyq-bolum-plan" aria-label="3B">
              <Suspense fallback={<DurumKutusu durum="yukleniyor" />}>
                <Kokpit3B
                  m={m} cx={cx} once={canli.tur === 'tamam' ? canli.canli : null} onceDurumu={canli.tur === 'tamam' ? 'tamam' : canli.tur === 'hata' ? 'hata' : 'okunuyor'}
                  emirler={gorunen} secEmir={secEmir} zaman={zaman} sec={sec} matriseGec={() => { setGoz('M'); }}
                />
              </Suspense>
            </section>
          ) : goz === 'M' ? (
            <section className="tc-pyq-bolum tc-pyq-bolum-plan" aria-label="Matris">
              <Matris m={m} cx={cx} duzen={duzen} duzenSec={setDuzen} emirler={gorunen} secEmir={secEmir} secIs={secIs} zaman={zaman} sec={sec} gecSuz={() => { setSuz('gec'); }} />
            </section>
          ) : gorunum.kip !== 'gantt' ? (
            <PlanSirasi
              c={cSira} m={m} taban={taban} kartlar={kartlar} gorunenKartlar={gorunenKartlar} bilgiler={emirBilgisi} malzeme={malzeme.satirlar} zaman={zaman}
              taslak={taslak} yazabilir={yazabilir && !tur && !salt} mesgul={mesgul} secim={listeSecimi} secimYaz={setListeSecimi} bildir={(i) => { bildir('bilgi', i); }}
              serit={tasimaSeridi} kapali={secimBekliyor} okBasili={okBasili} suzgeciTemizle={suzgecleriTemizle} emirlereGec={() => { gorunumSec({ bakis: 'emir' }); }} gosterilen={listeGosterilen}
              yerlestir={c.plan === null ? null : (l, y) => { void secilenleriYerlestir(l, y); }}
              bastanKur={c.plan === null ? null : (kartKokleri, emirIdleri) => { setBastanKur({ kapsam: 'secili', secili: [...kartKokleri], seciliEmir: [...emirIdleri] }); }}
              cikar={tur ? null : cikar}
              tasi={yazabilir && !tur && !salt ? tasiDene : null}
              bolAc={elleBolAc ? (isId, n) => { elleBolAc(isId); setBolParca(n); } : null}
              bolAcik={bolAdimi !== null && bolParca !== null ? { isId: bolAdimi, parca: bolParca } : null}
              kisiler={planKisileri.kisiler} atamaOkunamadi={planKisileri.atamaOkunamadi} bakis={gorunum.bakis} kip={gorunum.kip === 'kanban' ? 'kanban' : 'tablo'} tam={siraTam}
            />
          ) : gorunum.bakis === 'kaynak' ? (
            <section className="tc-pyq-bolum tc-pyq-bolum-plan tc-pyq-agac-bolum" aria-label="Makine ve kişi">
              {planKisileri.atamaOkunamadi && <p className="tc-pyq-ps-bos" role="status">{ATAMA_OKUNAMADI}</p>}
              {listeTahtasiYap(true)}
            </section>
          ) : ldGorunum === 'emir' ? (
            <section className="tc-pyq-bolum tc-pyq-bolum-plan tc-pyq-agac-bolum" aria-label="Emirler">
              {yerHedefi !== null ? listeTahtasi : (
              <>
              {sonucCubugu}
              <div className="tc-pyq-gantt-ust" data-gantt-ust="">
                <TabloAraci tablo={tablo} />
                {genelSerit()}
              </div>
              {(klasik || odakVar) && yolIzi}
              <Tahta
                siparisler={siparisler} kademeZorla={eKademe} kademeIn={tur ? null : kademeIn} pencereDeposu={pencereDeposu} ufukSonu={ufukSonu} satirBoyu={satirBoyu} kumeAc={(S) => { olcekSec('G', S); }} adimSayim={adimSayim} m={mTahta} cx={cx} goz="S" olcek={olcek} emirler={emirSirali} tablo={tablo} uyar={uyar} secEmir={secEmir} secIs={secIs} sec={tahtadaSec} ozetAc={karttanOzet} zaman={zaman}
                tasi={yazabilir && !tur && !salt ? tasiDene : null} planaAl={null} once={once} gunAc={gunAc} uyari={uyarYaz} goster={goster} odak={odak} oneri={tur ? oneri : null}
                yerlestirme={null} yanan={tur ? null : gelenYanan?.k ?? yayinEmirleri} sorunBildir={null} bol={elleBolAc} birlestir={birlestirTahta} birlestirAc={birlestirAc} onizle={tur || salt ? null : onizle} okKipi={tur ? 'yok' : okKipi}
                saatEni={saatEni} malzeme={malzeme} agac={{ acik: agacAcik, ac: agacAc, notlar: agacNotu }} {...gelenOz}
                {...(gelenYanan ? { secimiKaldir: () => { setGelenYanan(null); } } : {})}
              />
              {emirSirali.length === 0 && bosNotu('emir')}
              <Liste adimSayim={adimSayim} m={m} cx={cx} goz="S" emirler={emirSirali} sira={tablo.sira} secEmir={secEmir} secIs={secIs} zaman={zaman} sec={tahtadaSec} sorunBildir={null} emirNotu={emirNotu} yanan={tur ? null : gelenYanan?.k ?? yayinEmirleri} {...gelenListe} />
              </>
              )}
            </section>
          ) : ldGorunum === 'tezgah' ? (
            <section className="tc-pyq-bolum tc-pyq-bolum-plan tc-pyq-agac-bolum" aria-label="Tezgâhlar">{listeTahtasiYap(true)}</section>
          ) : (
            <section className="tc-pyq-bolum tc-pyq-bolum-plan tc-pyq-agac-bolum" aria-label="Siparişler">
              {yerHedefi !== null ? listeTahtasi : (
                <>
                  {sonucCubugu}
                  <div className="tc-pyq-gantt-ust" data-gantt-ust="">
                    <TabloAraci tablo={tablo} />
                    {genelSerit()}
                  </div>
                  {odakVar && yolIzi}
                  {siparisSatirlari.length === 0 ? bosNotu('sipariş') : (
                    <Tahta
                      siparisler={siparisSatirlari} siparisAgaci={{ acik: siparisAcik, ac: siparisAc, sec: kartSec, secili: vurgu ? kart : null }} kademeIn={tur ? null : siparisteIn}
                      pencereDeposu={pencereDeposu} ufukSonu={ufukSonu} satirBoyu={satirBoyu} kumeAc={(S) => { olcekSec('G', S); }} adimSayim={adimSayim} m={mTahta} cx={cx} goz="S" olcek={olcek} emirler={siparisEmirleri} tablo={tablo} uyar={uyar} secEmir={secEmir} secIs={secIs} sec={sec} zaman={zaman}
                      tasi={yazabilir && !tur && !salt ? tasiDene : null} planaAl={null} once={once} gunAc={gunAc} uyari={uyarYaz} goster={goster} odak={odak} oneri={tur ? oneri : null}
                      yerlestirme={null} yanan={tur ? null : gelenYanan?.k ?? yayinEmirleri} sorunBildir={null} bol={elleBolAc} birlestir={birlestirTahta} birlestirAc={birlestirAc} onizle={tur || salt ? null : onizle} okKipi={tur ? 'yok' : okKipi}
                      saatEni={saatEni} malzeme={malzeme} agac={{ acik: agacAcik, ac: agacAc, notlar: agacNotu }} {...gelenOz}
                    />
                  )}
                  <Liste adimSayim={adimSayim} m={m} cx={cx} goz="S" emirler={siparisEmirleri} secEmir={secEmir} secIs={secIs} zaman={zaman} sec={sec} sorunBildir={null} emirNotu={emirNotu} yanan={tur ? null : gelenYanan?.k ?? yayinEmirleri} {...gelenListe} />
                  {siparissizEmir > 0 && (
                    <p className="tc-pyq-ps-siparissiz">
                      {`${String(siparissizEmir)} siparişsiz emir burada görünmez.`}
                      <button type="button" className="tc-pyq-kucuk" onClick={() => { gorunumSec({ bakis: 'emir' }); }}>Emirler&apos;de aç</button>
                    </p>
                  )}
                  {butunTezgahlar && !vurgu && <section className="tc-pyq-bolum tc-pyq-bolum-plan" aria-label="Tezgâhlar"><h2>Tezgâhlar</h2>{listeTahtasi}</section>}
                </>
              )}
            </section>
          )}
          {(goz === 'B' || goz === 'M' || gorunum.kip === 'gantt') && tasimaSeridi}
        </div>
        {secIs !== null && !tur && m.isler[secIs] && emir.get(m.isler[secIs]!.job) && (
          <AdimPanosu kip="sayfa" key={adimKimligi(m.isler[secIs]!)} m={m} e={emir.get(m.isler[secIs]!.job)!} x={m.isler[secIs]!} zaman={zaman} sayim={adimSayim?.[secIs]} bolAc={elleBolAc} birlestirAc={birlestirAc} kapat={() => { sec(null, null); }} />
        )}
        {sorunAdimi !== null ? (
          <AdimSorunu key={sorunAdimi} c={c} m={m} isId={sorunAdimi} taslak={taslak} yazabilir={yazabilir} zaman={zaman} kapat={() => { setSorunAdimi(null); }}
            ustBekleme={adimBekle[sorunAdimi]?.ust !== undefined ? adimBekle[sorunAdimi] : null} ustAc={setSorunAdimi} />
        ) : ayarAcik && ayarYon !== null ? (
          <Ayarlar key={ayarYon} c={c} taslak={taslak} yazabilir={yazabilir} yon={ayarYon} etkiBekliyor={setAyarEtkisi} kapat={() => { setAyarAcik(false); setAyarYon(null); }} />
        ) : kapasiteAcik ? (
          <Kapasite c={c} m={m} taslak={taslak} yazabilir={yazabilir} zaman={zaman} istenen={sorunTezgahi} kapat={() => { setKapasiteAcik(false); setSorunTezgahi(null); }} />
        ) : engelAcik ? (
          <Engeller gruplar={engelGruplari} ozet={engelOzet} ufukSonu={zaman(ufukSonu)} kapat={() => { setEngelAcik(false); }}
            emirGoster={(e) => { setEngelAcik(false); sec(e, null); }} mesaiAc={() => { setEngelAcik(false); setKapasiteAcik(true); }} acabilir={yetki.islemVar} />
        ) : bolAdimi !== null ? (
          <ElleBol key={`${bolAdimi}|${String(bolParca)}`} c={c} m={m} isId={bolAdimi} parca={bolParca} taslak={taslak} yazabilir={yazabilir} kapat={() => { setBolAdimi(null); setBolParca(null); }} onizleme={setBolIstegi} />
        ) : birlesPayi !== null ? (
          <PayBirlestir key={birlesPayi} m={m} payId={birlesPayi} uygula={birlestirYaz} kapat={() => { setBirlesPayi(null); }} />
        ) : ozetKarti !== null ? (
          <SiparisOzeti
            m={m} p={p} kart={ozetKarti} kapat={secimiKaldir} yan={ozetYan ? { acik: ozetAcik, ac: setOzetAcik } : null} zaman={zaman} mesgul={mesgul} hamle={yazabilir && !salt ? hamleUygula : null} surum={surum} malzemeBekleyen={malzeme?.bekleyen} kolPartileri={kol.partiler} kol={kol} adimBekle={adimBekle} adimEk={adimEk} adimSorunu={adimSorunu}
            planla={yazabilir && !salt && c.plan !== null ? (k) => { void yenidenPlanla(k.emirler.filter((e) => e.durum === 'plansiz').map((e) => e.id), `${k.siparis?.no ?? k.emirler[0]?.no ?? ''} planlandı.`); } : null}
            cikar={tur ? null : cikar} enOne={enOne}
            yenidenPlanla={yazabilir && !salt && c.plan !== null ? (k) => { void yenidenPlanla(k.emirler.map((e) => e.id), `${k.siparis?.no ?? k.emirler[0]?.no ?? ''} yeniden planlandı.`); } : null}
            satirBirincil={satirBirincil} adimSec={listeAdimSec} seciliIs={secIs}
            sabitleme={yazabilir && !tur && !salt ? { ortak: ortakKilitli, ortakYetki: yetki.islemVar('plan.kilitle'), yap: sabitle } : null}
            tasi={yazabilir && !tur && !salt ? tasiDene : null} bol={elleBolAc} bolAcik={bolAdimi} bolunmus={bolunmus} malzemeAni={malzemeAni} hedef={setYerHedefi} secimiBirak={() => { sec(null, null); }}
          />
        ) : null}
        </div>
      ) : (
      <div className="tc-pyq-govde">
        <div className="tc-pyq-ana">
          <SiraSeridi
            kartlar={kartlar} secili={seciliKart?.kok ?? null} sec={kartSec} zaman={zaman} olay={kartOlayi} bagVar={bag !== null}
          />
          {seciliKart && (
            <EmirAdimlari
              firma={firma} plan={p} cx={cx}
              key={seciliKart.kok} m={m} kart={seciliKart} zaman={zaman} uygula={tur ? null : hamleUygula} surum={surum} adimAc={adimAc}
              hedef={setYerHedefi} taslakVar={taslakVar} yon={{ c, taslak, yazabilir: yazabilir && !salt }} vurgu={secIs} neden={tahtasiz(goz)}
              secIs={tasinacak} tasi={yazabilir && !tur && !salt ? tasiDene : null} birak={birak}
              saatGirdisi={saatGirdisi} planla={planla} planlaDurumu={setPlanlaDurumu} adimSorunu={adimSorunu} bol={elleBolAc} bolAcik={bolAdimi} bolunmus={bolunmus} adimEk={adimEk} adimBekle={adimBekle} kol={kol} malzeme={malzeme}
            />
          )}
          <section className="tc-pyq-bolum tc-pyq-bolum-plan" aria-label={BOLUM_ADI[goz]}>
            <h2><b className="tc-pyq-bolum-no">3</b>{BOLUM_ADI[goz]}</h2>
            {goz === 'B' ? (
              <Suspense fallback={<DurumKutusu durum="yukleniyor" />}>
                <Kokpit3B
                  m={m} cx={cx} once={canli.tur === 'tamam' ? canli.canli : null} onceDurumu={canli.tur === 'tamam' ? 'tamam' : canli.tur === 'hata' ? 'hata' : 'okunuyor'}
                  emirler={gorunen} secEmir={secEmir} zaman={zaman} sec={sec} matriseGec={() => { setGoz('M'); }}
                />
              </Suspense>
            ) : goz === 'M' ? (
              <Matris m={m} cx={cx} duzen={duzen} duzenSec={setDuzen} emirler={gorunen} secEmir={secEmir} secIs={secIs} zaman={zaman} sec={sec} gecSuz={() => { setSuz('gec'); }} />
            ) : (
              <>
                {sonucCubugu}
                {goz !== 'T' && yolIzi}
                {genelSerit()}
                {panelli(<Tahta
                  siparisler={siparisler} kademeZorla={eKademe} kademeIn={tur ? null : kademeIn} hucreAc={tur ? null : hucreAc} hucreSecili={hucre} pencereDeposu={pencereDeposu} ufukSonu={ufukSonu} satirBoyu={satirBoyu} kumeAc={(S) => { olcekSec('G', S); }} adimSayim={adimSayim} m={mTahta} cx={cx} goz={goz} olcek={olcek} emirler={emirSirali} uyar={uyar} secEmir={secEmir} secIs={secIs} sec={sec} zaman={zaman}
                  sirala={tur ? null : sirala} tasi={yazabilir && !tur && !salt ? tasiDene : null} planaAl={yazabilir && !tur && !salt ? planaAlDene : null} once={once} gunAc={gunAc} uyari={uyarYaz} goster={goster} odak={odak} oneri={tur ? oneri : null}
                  yerlestirme={tur ? null : yerHedefi} yanan={tur ? null : yananTahta} secimiKaldir={secimiKaldir}
                  sorunBildir={sorunBildir} bol={elleBolAc} birlestir={birlestirTahta} birlestirAc={birlestirAc} onizle={tur || salt ? null : onizle} okKipi={tur ? 'yok' : okKipi}
                  coklu={coklu.size > 1 ? coklu : undefined} saatEni={saatEni} cokluSec={yazabilir && !tur && !salt ? cokluSec : null} grupKaydir={yazabilir && !tur && !salt ? grupKaydir : null} malzeme={malzeme} {...gelenOz}
                />, goz)}
                <Liste adimSayim={adimSayim} m={m} cx={cx} goz={goz} emirler={emirSirali} secEmir={secEmir} secIs={secIs} zaman={zaman} sec={sec} yanan={tur ? null : yananTahta} sorunBildir={sorunBildir} {...gelenListe} />
                <ul className="tc-pyq-aciklama" aria-label="Renk açıklaması">
                  <li><i />Planlı iş</li><li><i data-t="gec" />Geç emrin işi</li><li><i data-t="ilk" />En erken boş yer (basın)</li><li><i data-t="bos" />Boş yer (basın)</li><li><i data-t="kapali" />Kapalı saat, duruş</li><li data-aciklama="malzeme"><i data-t="malzeme" />Malzeme bekleniyor</li>
                  {okAcik && <><li data-ok-aciklama=""><i data-t="ok-b" />Önceki adım bitince başlar</li><li data-ok-aciklama=""><i data-t="ok-o" />Örtüşmeli: önceki bitmeden başlayabilir</li></>}
                </ul>
              </>
            )}
          </section>
          {tasimaSeridi}
        </div>
        {tur ? (
          <Tur
            m={m} tur={tur} e={turEmri} zaman={zaman} uygula={hamleUygula} oneri={setOneri} surum={surum} mesgul={mesgul}
            oynat={oynuyor ? oynatKarar : null} oynatAc={yazabilir ? () => { setOynuyor(true); } : null} oynatDur={() => { setOynuyor(false); }}
            atla={() => { turKarar(false); }} onceki={turOnceki} sonraki={turSonraki} bitir={turBitir} vazgec={turVazgec}
          />
        ) : sorunAdimi !== null ? (
          <AdimSorunu key={sorunAdimi} c={c} m={m} isId={sorunAdimi} taslak={taslak} yazabilir={yazabilir} zaman={zaman} kapat={() => { setSorunAdimi(null); }}
            ustBekleme={adimBekle[sorunAdimi]?.ust !== undefined ? adimBekle[sorunAdimi] : null} ustAc={setSorunAdimi} />
        ) : ayarAcik && ayarYon !== null ? (
          <Ayarlar key={ayarYon} c={c} taslak={taslak} yazabilir={yazabilir} yon={ayarYon} etkiBekliyor={setAyarEtkisi} kapat={() => { setAyarAcik(false); setAyarYon(null); }} />
        ) : kapasiteAcik ? (
          <Kapasite c={c} m={m} taslak={taslak} yazabilir={yazabilir} zaman={zaman} istenen={sorunTezgahi} kapat={() => { setKapasiteAcik(false); setSorunTezgahi(null); }} />
        ) : engelAcik ? (
          <Engeller gruplar={engelGruplari} ozet={engelOzet} ufukSonu={zaman(ufukSonu)} kapat={() => { setEngelAcik(false); }}
            emirGoster={(e) => { setEngelAcik(false); sec(e, null); }} mesaiAc={() => { setEngelAcik(false); setKapasiteAcik(true); }} acabilir={yetki.islemVar} />
        ) : bolAdimi !== null ? (
          <ElleBol key={`${bolAdimi}|${String(bolParca)}`} c={c} m={m} isId={bolAdimi} parca={bolParca} taslak={taslak} yazabilir={yazabilir} kapat={() => { setBolAdimi(null); setBolParca(null); }} onizleme={setBolIstegi} />
        ) : birlesPayi !== null ? (
          <PayBirlestir key={birlesPayi} m={m} payId={birlesPayi} uygula={birlestirYaz} kapat={() => { setBirlesPayi(null); }} />
        ) : null}
      </div>
      )}
      {yuva.satir && createPortal(<DegisiklikOzeti l={degisiklikListesi} acik={degisiklikAcik} ac={setDegisiklikAcik} taslakBayat={tOzet.bayat} etkilenen={tur || tahtasiz(goz) ? null : { say: gelen.isler.size, yanik: gelenYanan?.tumu === true, yak: gelenTumu }} />, yuva.satir)}
      {yuva.alt && degisiklikAcik && degisiklikListesi.length > 0 && createPortal(
        <Degisiklikler
          l={degisiklikListesi} goster={degisiklikGoster} suzgec={degisiklikSuzgeci} suzgecKoy={setDegisiklikSuzgeci}
          kart={seciliKart ? { ad: seciliKart.siparis?.no ?? seciliKart.emirler[0]?.no ?? seciliKart.kok, emirler: new Set(seciliKart.emirler.map((e) => e.id)) } : null}
          toplu={yetki.planYaz && komut !== null && ortakBekleyen.length > 0 ? ortakBekleyen.length : null}
          etki={satirEtkisi} taslakta={ortakBekleyen.length - bekleyenDegisiklikler.length}
        />, yuva.alt)}
      {bastanKur !== null && (
        <BastanKur
          m={m} kartlar={kartlar} planYok={c.plan === null} kilitYetkisi={yetki.islemVar('plan.kilitle')}
          baslamisYetkisi={yetki.islemVar('plan.baslamis-diz')} gercek={(c['gercek'] ?? null) as Record<string, unknown> | null}
          ilkKapsam={bastanKur.kapsam} ilkSecili={bastanKur.secili} ilkSeciliEmir={bastanKur.seciliEmir}
          vazgec={() => { setBastanKur(null); }}
          onayla={(x) => {
            setBastanKur(null);
            const onceki = tOzet.n;
            void yenidenPlanla(x.isler, x.ileti, x.kilitKaldir, x.baslamisDiz).then((tamam) => { if (tamam) setSonBastanKur({ ileti: x.ileti, onceki, genis: x.baslamisDiz || x.kilitKaldir }); });
          }}
        />
      )}
      <OnayPenceresi
        acik={onay !== null} baslik={onay?.baslik ?? ''} onayMetni={onay?.dugme ?? ''}
        vazgec={() => { setOnay(null); }}
        onayla={() => { const x = onay; setOnay(null); if (x) void yaz(x.aday, x.yonGeri === true).then((tamam) => { if (tamam && x.turda) turKarar(true); }); }}
      >{onay?.ileti}</OnayPenceresi>
    </div>
    </YayinIsaretleri.Provider>
    </AdimNedenleriSaglayici.Provider>
    </HazirlikBaglami.Provider>
    </EmirKisaSaglayici>
  );
}
