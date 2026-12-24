import { paketOperasyonu } from '#paylasilan/km-operasyon.ts';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Dugme, Ilerleme, Menu, Pencere, SabitEylem, Simge, useBildirim, type BildirimTonu, type MenuOgesi } from '../../../../ortak/arayuz/index.ts';
import { KAYIT_GITMEDI, KAYIT_REDDI_OLAYI } from '../../../../../../arkon/web/src/data/gonderim-hatasi.ts';
import { araOnayNedenleri, paketImzasi } from '../../../../../../arkon/web/src/data/ara-onay.ts';
import { MERKEZDEN_EKLENIR, merkezDosyasiniKoy } from '../../../../ortak/cizim/cekirdek/cizim-merkezi.ts';
import { herNParcaYap, olculeriSil } from '../../../../../../arkon/web/src/data/kontrol-plani.ts';
import { PAKET_GRUPLARI, paketGrubuOku, type GrupAdi, type PaketGrubu } from '../../../../../../arkon/web/src/data/paket-grup.ts';
import {
  SUZGEC_ALANLARI, paketleriSuz, suzgecOku, suzgecSayisi, suzgecSecenekleri, type PaketSuzgeci, type SuzgecAlani,
} from '../../../../../../arkon/web/src/data/paket-suzgec.ts';
import { KM_BAGSIZ_ILK_PARCA_UYARISI } from '../../../../../../arkon/web/src/data/numune.ts';
import { ilkParcaKalemleri } from '../operator/kurallar.ts';
import { paketiYerineKoy, sonOkumaSayaci } from './liste.ts';
import { kayitIlgili, seyrelt } from '../../../../../../arkon/web/src/data/log-tepki.ts';
import { SEKME_PARAMETRESI, sekmeParametresiOku, sonKisiSorgusu, sonKisiler as sonKisileriTopla, tablodanMi, type SonKisi } from './HazirlikOzeti.ts';
import type { LogEvent } from '../../../../../../arkon/shared/model.ts';
import { ISTASYONSUZ_GONDERIM, gonderimUyarisi, istasyonsuzMu, rotaEksigi, type GonderimUyarisi } from '../../../../../../arkon/web/src/data/tmi-plan.ts';
import { sablonUygula, tmiPaketiMi } from '../../../../../../arkon/web/src/data/yeni-paket.ts';
import { YOK, sayi } from '../cekirdek/bicim.ts';
import { IS_DURUMLARI } from '../cekirdek/sabitler.ts';
import { bip } from '../cekirdek/ses.ts';
import { istasyonBul, istasyonListesi, makineBul } from '../cekirdek/tesis.ts';
import { yerel } from '../cekirdek/yerel.ts';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { ResimNotu, TeknikResimKontrolu } from '../cizim/index.tsx';
import type { ArkonEkranOzellikleri } from '../sayfalar.ts';
import { useArkon, useArkonDurumu, useCakismaUyarisi, useIleti } from '../veri/baglam.ts';
import type { ArkonDeposu, Ileti } from '../veri/depo.ts';
import { baytiVar, dosyaBoyu, useCozulmus, useHazirVeri } from '../veri/dosyalar.ts';
import { Bolmeli, Cip } from './denetimler.tsx';
import { useGondermeEtkileri } from './gonderme-kurallari.ts';
import { IstasyonDuzenleyici, TurSecici } from './IstasyonDuzenleyici.tsx';
import { BaglantiDurumu } from '../ortak/BaglantiDurumu.tsx';
import { Kisayollar } from '../ortak/SaatSeridi.tsx';
import { IstasyonSecimi } from './IstasyonSecici.tsx';
import { KaliteMerkeziCizimleri } from './KaliteMerkeziCizimleri.tsx';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { cizimBekliyor, cizimliPaket, cizimsizMetni, gonderimIcinCizimle, malzemeCiziminiAl, tekSeferlikAlici } from './malzeme-cizimi.ts';
import { kmAlimEtiketi, kmBagi, kmDoldurulabilir, kmDosyaElle, type KmTopluSatiri, type KmYenileSatiri, kmIlkParcaAcik, kmPlanBagsiz, kmNumuneDurumu, kmNumuneKurallari, kmNumunePlani, kmOtomatikKarari, kmPlani, kmSahibi, otoKaynakYaz, otomatikKmNumunesi } from './km-cizim.ts';
import { KmPlanBilgisi } from './KmPlanBilgisi.tsx';
import { KmTopluPenceresi, type KmTopluSonucu } from './KmTopluPenceresi.tsx';
import { KmYenilePenceresi } from './KmYenilePenceresi.tsx';
import { secimiBirak } from '../uretim-panosu/donus.ts';
import type { KmNumunePlani } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import type { HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { HAZIRLIK_MADDE_BILGISI } from '../../../uretim-emirleri/disari.ts';
import { kmParcaOkunur, useStudyoParcasi } from '../../../kalite-merkezi/disari.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { KuralSekmesi } from './KuralSekmesi.tsx';
import { asilacakEksikler, durdurulanMaddeler, gonderilemezMetni, uyarilacakMaddeler, depoDoldurma,
  IS_TURLERI, isKurallari, SIKLIKLAR, TMI_KILIT, VARSAYILAN_AYARLAR, isTuru, numunePlani, numunePlaniYaz,
  olcumYontemi, kmBagsizUyarisiGerekir, paketDenetimi, planYokUyarisiGerekir, tmiIsEmri, yeniKimlik,
  beklemeEki, planDisiEki, geriCekilebilir, HAZIR_ANAHTAR_PARCASI, isleyiciDamgala, ortakKaydiKullanilir, takipSuzgeciOku, paketKartDurumu, sekmeHali, type SekmeHali, type TakipSuzgeci,
} from './kurallar.ts';
import { geriCekMetni, paketleriGeriCek } from './geri-cek.ts';
import { HazirlikListesi } from '../operator/HazirlikListesi.tsx';
import { EkHazirlikMaddeleri } from './EkHazirlikMaddeleri.tsx';
import { paketHazirligi, paketIsEmriId, useHazirlikOzeti } from './HazirlikTakibi.tsx';
import { TalimatVeAdimlar, talimatSayisi, useTalimatOkuma } from './TalimatSekmesi.tsx';
import { NumuneSekmesi } from './NumuneSekmesi.tsx';
import { EksiklePenceresi } from './EksiklePenceresi.tsx';
import type { EksikleGonderim } from '../../../../../../arkon/shared/model.ts';
import { GeriCekPenceresi } from './GeriCekPenceresi.tsx';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { TakipTablosu, satirHali } from './TakipTablosu.tsx';
import { BenzerPaketPenceresi, TopluBenzerPenceresi, TopluGonderPenceresi, topluDoldurmaPlani, type GonderimIlerlemesi, type TopluDoldurmaSatiri } from './TopluPencereler.tsx';
import {
  atlananMetni, benzerKopya, enIyiAday, gelecekler, gidecekMi, GONDER_PARAMETRESI, gonderimHali, icerikDolu, islerinDoldurulacaklari, islerinGonderilecekleri, ISLER_PARAMETRESI, isListesiOku,
  TOPLU_PARAMETRESI, topluGonderilebilir, topluIslemOku, varsayilanKopya,
  type KopyaAlani,
} from './toplu.ts';
import type { OpType, Pkg, PkgFile, PlanItem, Result, SampleRequest, Ton } from './tipler.ts';
import './hazirlik.css';

const SEKME_HALI: Readonly<Record<SekmeHali, { ad: string; simge: SimgeAdi }>> = {
  tamam: { ad: 'Tamam', simge: 'check' }, bos: { ad: 'Boş', simge: 'minus' }, eksik: { ad: 'Eksik', simge: 'alert' }, yok: { ad: 'Denetimi yok', simge: 'minus' },
};

// Çizim parçası (A5) ağırdır; yalnız Dokümanlar ve Kontrol planı sekmesi açılınca yüklenir.
const TeknikResim = lazy(async () => ({ default: (await import('../cizim/index.tsx')).TeknikResim }));
// Baytı gelmemiş dosya kaydı (yalnız ad ve boy) resimde açılamaz; görüntüleyici onu atlar, dosya yoksa "Doküman yok" görünür.
// Küçük dosya "0 KB" görünmesin: 1 KB altı bayt, 1 MB altı KB, üstü bir ondalıklı MB.
const boyutMetni = (bayt: number): string =>
  bayt < 1024 ? `${String(bayt)} B` : bayt < 1024 ** 2 ? `${String(Math.round(bayt / 1024))} KB` : `${(bayt / 1024 ** 2).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`;
const baytli = (l: readonly PkgFile[]): TeknikResimKontrolu['dosyalar'] => l.filter((f): f is TeknikResimKontrolu['dosyalar'][number] => baytiVar(f.bytes));
const MerkezSecici = lazy(async () => ({ default: (await import('../cizim/index.tsx')).MerkezSecici }));
// Dosya satırındaki merkez rozeti: kendi dosyasının merkezdeki durumunu sorar ("Yeni revizyon var" ve Güncelle, eski hazirlik.ts gibi).
const MerkezDurumu = lazy(async () => {
  const { MerkezRozeti, useMerkezUyarilari } = await import('../cizim/index.tsx');
  return {
    default: function MerkezDurumu({ f, mesgul, guncelle }: { f: PkgFile; mesgul: boolean; guncelle: (f: PkgFile) => void }) {
      const uyari = useMerkezUyarilari([f]);
      return <MerkezRozeti f={f} uyari={uyari} mesgul={mesgul} guncelle={(g) => guncelle(g as PkgFile)} />;
    },
  };
});

// Üretim Terminali Hazırlık (hazirlik.ts PrepApp). Paket TMI'de emir açılınca oluşur; burada resim, kontrol planı, adım, kural ve
// istasyon ayarı hazırlanır ve operatöre yayınlanır. Değişiklik yarım saniye sonra cihaza ve sunucuya yazılır (eskisi gibi).

type Sekme = 'info' | 'docs' | 'st' | 'samp' | 'steps' | 'rules' | 'pub';

// Ağ klasörü (store.ts Folder): A0'ın depo yüzünde yok, aynı nesneden tipli okunur (A0'a istek: yüze eklensin).
interface KlasorTutamaci { name: string }
interface KlasorErisimi {
  supported: boolean;
  handle(): Promise<KlasorTutamaci | null>;
  pick(): Promise<KlasorTutamaci>;
  ready(h: KlasorTutamaci | null, ask?: boolean): Promise<boolean>;
  write(h: KlasorTutamaci, p: Pkg): Promise<void>;
}
const klasorOf = (depo: ArkonDeposu): KlasorErisimi | null => (depo as unknown as { Folder?: KlasorErisimi }).Folder ?? null;

// Süzgeç bu sekme açıkken hatırlanır; yeni oturum bütün listeyle açılır (unutulmuş süzgeç paket gizlemesin).
const oturum = {
  oku(k: string): unknown { try { return JSON.parse(window.sessionStorage.getItem('arkon:' + k) || 'null'); } catch { return null; } },
  yaz(k: string, v: unknown): void { try { window.sessionStorage.setItem('arkon:' + k, JSON.stringify(v)); } catch { /* depolama kapalı */ } },
};

const tonBildirimi = (ton: Ton): BildirimTonu => (ton === 'stop' ? 'hata' : ton === 'run' ? 'tamam' : 'bilgi');
// 3B model ve PDF sayfası yayında bir kez işlenir, sonuç pakete konur (eski hazirlik.ts yayını; PDF 731): terminal geometri çekirdeğini
// yüklemez, sayfayı yeniden okumaz. Anahtar terminalin aradığıyla aynıdır (model.ts, pdf-hazir.ts). Okunamayan dosya atlanır.
// 4214 ortak çizim: aynı dosya ve ayarın kaydı başka bir paketin yayınında hazırlandıysa sunucudan alınır, yeniden işlenmez.
// Toplu gönderimde `bellek` iş boyunca hazırlanan kayıtları tutar: aynı dosyalı onlarca paket bir kez işlenir, sunucuya yeniden sorulmaz.
async function hazirVeri(depo: ArkonDeposu, n: Pkg, bellek?: Map<string, unknown>): Promise<Record<string, unknown>> {
  const [m, k, pd] = await Promise.all([
    import('../../../../ortak/cizim/model.ts'), import('../../../../ortak/cizim/kurallar.ts'), import('../../../../ortak/cizim/pdf-hazir.ts'),
  ]);
  const cfg = k.ayarDuzelt(n.readCfg), imza = k.ayarImzasi(cfg, k.MODEL_ANAHTARLARI), hazir: Record<string, unknown> = {};
  const pdfler = (await depo.coz(n.files.filter((x) => x.kind === 'pdf'))).filter((f) => baytiVar(f.bytes));
  const modeller = (await depo.coz(n.files.filter((x) => x.kind === 'model'))).filter((f) => baytiVar(f.bytes));
  // Görüntüleyici paketi ilk sayfadan açar.
  const pdfAnahtari = async (f: PkgFile) => pd.pdfKaydiAnahtari(await m.dosyaOzeti(f.bytes as Uint8Array), 1, cfg);
  const modelAnahtari = async (f: PkgFile) => (await m.dosyaOzeti(f.bytes as Uint8Array)) + imza;
  const anahtarlar = [...await Promise.all(pdfler.map(pdfAnahtari)), ...await Promise.all(modeller.map(modelAnahtari))];
  // Uç tek çağrıda en çok HAZIR_ANAHTAR_PARCASI anahtar alır; fazlası parça parça sorulur (yoksa 400 alır, hepsi işlenirdi).
  const ortak: Record<string, unknown> = {};
  for (const a of anahtarlar) if (bellek?.has(a)) ortak[a] = bellek.get(a);
  const sorulacak = anahtarlar.filter((a) => !(a in ortak));
  for (let i = 0; i < sorulacak.length; i += HAZIR_ANAHTAR_PARCASI) {
    Object.assign(ortak, await depo.Server.hazirVeriBul(sorulacak.slice(i, i + HAZIR_ANAHTAR_PARCASI)).catch(() => ({})));
  }
  for (const f of pdfler) {
    const a = await pdfAnahtari(f);
    if (ortakKaydiKullanilir(ortak[a], false)) hazir[a] = ortak[a];
    else for (const [ka, kayit] of Object.entries(await pd.pdfHazirla(f.bytes as Uint8Array, 1, cfg))) hazir[ka] = isleyiciDamgala(kayit);
  }
  for (const f of modeller) {
    const ana = n.primary === f.name, a = await modelAnahtari(f);
    if (ortakKaydiKullanilir(ortak[a], ana)) { hazir[a] = ortak[a]; continue; }
    try {
      const rec = await m.modelIsle(depo, f.bytes as Uint8Array, f.name, () => undefined, { need: ana ? 'draw' : '3d', cfg });
      hazir[a] = isleyiciDamgala({ kind: rec.kind, fa: rec.fa, V: rec.V, ...(ana && rec.D ? { D: rec.D } : {}) });
    } catch (e) { console.warn(e); }
  }
  if (bellek) for (const [a, kayit] of Object.entries(hazir)) bellek.set(a, kayit);
  return hazir;
}
const paketAdiKisa = (p: Pkg) => `${p.no} · ${p.op || 'Operasyon girilmedi'}`;

function indir(ad: string, veri: string, tur: string) {
  const url = URL.createObjectURL(new Blob([veri], { type: tur }));
  const a = document.createElement('a');
  a.href = url; a.download = ad; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
}

function Alan({ etiket, genis, children }: { etiket: string; genis?: 2 | 3; children: ReactNode }) {
  return <label className="tc-ay2-form-alan" data-genis={genis}><span className="tc-ay2-ust-yazi">{etiket}</span>{children}</label>;
}

// Eski PrepTop kısayolu: operatör ekranı. Çizim stüdyosu Ayarlar'dan açılır.
const HAZIRLIK_KISAYOLLARI = [
  { sayfa: 'operator', simge: 'gauge', metin: 'Operatör ekranı' },
] as const;

export function Hazirlik({ kimlik }: ArkonEkranOzellikleri) {
  const { depo, ayarlar, yetkiVar, tmiyeGit, onizle: onizlemeAc } = useArkon();
  const durum = useArkonDurumu();
  const { bildir } = useBildirim();
  const tesis = ayarlar.tesis;
  const gondermeEtkileri = useGondermeEtkileri();
  const duzenler = yetkiVar('pkg.edit');
  const yayinlar = yetkiVar('pkg.publish');
  const siler = yetkiVar('pkg.del');
  const soyle = useCallback((m: string, ton: Ton = 'hazard') => bildir(tonBildirimi(ton), m), [bildir]);
  useCakismaUyarisi(useCallback((m: string) => soyle(m, 'hold'), [soyle]));

  const [paketler, paketlerYaz] = useState<Pkg[]>([]);
  const [hazir, hazirYaz] = useState(false);
  const hz = useHazirlikOzeti(paketler);
  const [secili, seciliYaz] = useState<Pkg | null>(null);
  const [arama, aramaYaz] = useSearchParams();
  const [sekme, sekmeYaz] = useState<Sekme>(() => (kimlik ? sekmeParametresiOku(arama.get(SEKME_PARAMETRESI)) : null) ?? 'info');
  // Dar ekranda adım şeridi yatay kayar; seçili sekme görünür kalsın diye yalnız şerit kaydırılır (sayfa dikeyde oynamaz).
  const adimSeridi = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const ol = adimSeridi.current; const b = ol?.querySelector<HTMLElement>('[aria-current="step"]');
    if (ol && b && (b.offsetLeft < ol.scrollLeft || b.offsetLeft + b.offsetWidth > ol.scrollLeft + ol.clientWidth)) ol.scrollLeft = Math.max(0, b.offsetLeft - ol.offsetLeft);
  }, [sekme]);
  const [duzenAcik, duzenAcikYaz] = useState(false);
  // 4487: adresteki paket yoksa (silinmiş ya da kapsam dışı) tablonun üstünde söylenir; tablo açık kalır.
  const [bulunamadi, bulunamadiYaz] = useState<string | null>(null);
  const [ara, araYaz] = useState('');
  const [grup, grupYaz] = useState<PaketGrubu>(() => paketGrubuOku(yerel.oku('prepGrup')));
  const grupSec = (k: PaketGrubu) => { grupYaz(k); yerel.yaz('prepGrup', k); };
  const [suz, suzYaz] = useState<PaketSuzgeci>(() => suzgecOku(oturum.oku('prepSuzgec')));
  const suzKoy = (n: PaketSuzgeci) => { suzYaz(n); oturum.yaz('prepSuzgec', n); };
  const suzSec = (a: SuzgecAlani, d: string | undefined) => { const n = { ...suz }; if (d === undefined) delete n[a]; else n[a] = d; suzKoy(n); };
  // Süzgeç menüsündeki "Eksik madde" (3606-2; eski Matris görünümünün süzgeci). Oturumda hatırlanır, yeni oturum boş açılır.
  const [eksikMadde, eksikMaddeYaz] = useState<HazirlikMaddesi | ''>(() => { const m = oturum.oku('prepEksik'); return typeof m === 'string' && Object.hasOwn(HAZIRLIK_MADDE_BILGISI, m) ? m as HazirlikMaddesi : ''; });
  const eksikMaddeSec = (m: HazirlikMaddesi | '') => { eksikMaddeYaz(m); oturum.yaz('prepEksik', m); };
  // Dar ekranda ayrıntı listenin yerine açılır; seçimde başlığına kayılır (hareket azaltma tercihinde animasyonsuz),
  // kapanınca odak tıklanan satıra ya da çipe döner ve satır görünür kalır.
  const sonTik = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!duzenAcik) {
      if (sonTik.current?.isConnected) { sonTik.current.focus({ preventScroll: true }); sonTik.current.scrollIntoView?.({ block: 'nearest' }); }
      sonTik.current = null;
      return;
    }
    if (secili === null) return;
    const el = document.querySelector<HTMLElement>('.tc-ay2-duzen h1');
    if (!el) return;
    el.tabIndex = -1;
    // Çekmecede sayfa kaymaz; çekmece başa döner, "Tabloya dön" görünür kalır.
    const cekmece = window.matchMedia?.('(min-width: 1024px)').matches ? el.closest<HTMLElement>('.tc-ay2-duzen') : null;
    if (cekmece) cekmece.scrollTop = 0;
    else el.scrollIntoView?.({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    el.focus({ preventScroll: true });
  }, [duzenAcik, secili?.id]);
  // 4487 B düzeni (Soru Merkezi kararı 14.12): geniş ekranda (1024 ve üstü) tablo solda daralır, iş paketi sağda kalıcı paneldir; tablo
  // erişilir kalır (modal değil), tabloda başka satıra geçmek paneli yeniler. Dar ekranda panel listenin yerine açılır ("İşler" geri döner).
  const [takipSuz, takipSuzYaz] = useState<TakipSuzgeci>(() => takipSuzgeciOku(oturum.oku('prepTakip')));
  const takipSuzSec = (d: TakipSuzgeci) => { takipSuzYaz(d); oturum.yaz('prepTakip', d); };
  const [suzAcik, suzAcikYaz] = useState(() => yerel.oku('prepSuzAcik') === true);
  const suzAc = (v: boolean) => { suzAcikYaz(v); yerel.yaz('prepSuzAcik', v); };
  const [sonuclar, sonuclarYaz] = useState<Record<string, Result>>({});
  const [istekler, isteklerYaz] = useState<SampleRequest[]>([]);
  const [klasor, klasorYaz] = useState<KlasorTutamaci | null>(null);
  const [klasorAdi, klasorAdiYaz] = useState<string | null>(null);
  const [silOnay, silOnayYaz] = useState(false);
  const [gonderOnay, gonderOnayYaz] = useState<{ uyari: GonderimUyarisi | null; km: boolean; planYokOnayli: boolean } | null>(null);
  const [planYokSor, planYokSorYaz] = useState(false);
  const [eksikSor, eksikSorYaz] = useState<string[] | null>(null);
  // 4212: tek pakette verilen gerekçe, sonraki uyarı pencerelerinden geçerken paketiyle tutulur.
  const eksikGerekce = useRef<{ id: string; g: string } | null>(null);
  const [olcuSec, olcuSecYaz] = useState<number[]>([]);
  const [nSor, nSorYaz] = useState<number | null>(null);
  const [merkezSec, merkezSecYaz] = useState(false);
  const [kmToplu, kmTopluYaz] = useState<readonly Pkg[] | null>(null);
  const [kmYenile, kmYenileYaz] = useState<readonly Pkg[] | null>(null);
  const [merkezMesgul, merkezMesgulYaz] = useState(false);
  const [yayinda, yayindaYaz] = useState(false);
  const [geriSor, geriSorYaz] = useState<{ l: readonly Pkg[]; toplu: boolean } | null>(null);
  const [geriMesgul, geriMesgulYaz] = useState(false);
  const [gonderSor, gonderSorYaz] = useState<readonly Pkg[] | null>(null);
  const [gonderIlerleme, gonderIlerlemeYaz] = useState<GonderimIlerlemesi | null>(null);
  const gonderDur = useRef(false);
  const [benzerAcik, benzerAcikYaz] = useState(false);
  const [benzerPlan, benzerPlanYaz] = useState<readonly TopluDoldurmaSatiri[] | null>(null);
  const [benzerMesgul, benzerMesgulYaz] = useState(false);
  const [seritGizli, seritGizliYaz] = useState<ReadonlySet<string>>(() => new Set());
  const dosyaRef = useRef<HTMLInputElement | null>(null);
  const kayitZamani = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seciliRef = useRef<Pkg | null>(null);
  seciliRef.current = secili;
  const Folder = klasorOf(depo);

  // 4386: terminalde paketin son hareketini yazan kişi; durum kayıtları açılışta son 14 günden bir kez okunur (Pano'nun okuduğu tür).
  // Sonra her yeni kayıt bildiriminde (2 sn seyreltilir) yalnız son okumadan bu yana yazılanlar istenir ve haritaya eklenir: atölye
  // yoğunken açık her Hazırlık ekranı 14 günü yeniden okumasın. Okunamazsa kişi sütunu yalnız plan kişisini gösterir; liste beklemez.
  const [sonKisiler, sonKisilerYaz] = useState<ReadonlyMap<string, SonKisi>>(() => new Map());
  useEffect(() => {
    let canli = true;
    let sonOkuma: number | null = null;
    const oku = async () => {
      const simdi = Date.now();
      const tam = sonOkuma === null;
      try {
        const k = (await depo.Log.query('events', sonKisiSorgusu(sonOkuma, simdi))) as unknown as LogEvent[];
        if (!canli) return;
        sonOkuma = simdi;
        sonKisilerYaz((o) => sonKisileriTopla(k, tam ? new Map() : o));
      } catch { /* yetki ya da ağ: sonraki bildirimde yeniden denenir */ }
    };
    void oku();
    const s = seyrelt(() => { void oku(); }, 2000);
    const birak = depo.Log.on((t) => { if (kayitIlgili(t, null, ['events'], null)) s.tetikle(); });
    return () => { canli = false; birak(); s.birak(); };
  }, [depo]);
  const okuma = useRef(sonOkumaSayaci()).current;
  const yenile = useCallback(async (): Promise<Pkg[]> => {
    const k = okuma.baslat();
    const hepsi = ((await depo.DB.all('pkgs')) as Pkg[]).sort((a, b) => b.updatedAt - a.updatedAt);
    if (okuma.gecerli(k)) paketlerYaz(hepsi);
    const rs = (await depo.DB.all('results')) as Result[];
    if (okuma.gecerli(k)) sonuclarYaz(Object.fromEntries(rs.map((r) => [r.id, r])));
    const ist = (await depo.DB.all('requests').catch(() => [])) as SampleRequest[];
    if (okuma.gecerli(k)) isteklerYaz(ist);
    return hepsi;
  }, [depo, okuma]);
  // 4214 (KOK-NEDEN Dilim 2): gönderimden sonra liste yerinde güncellenir ve sonuç hemen söylenir; bütün paket, sonuç ve istek okuması
  // arka planda gelir (büyük listede gönderen ekran saniyelerce beklemesin). Okuma düşerse sonraki ileti ya da açılış yeniden okur.
  const yerindeGuncelle = (n: Pkg) => { paketlerYaz((l) => paketiYerineKoy(l, n)); void yenile().catch(() => [] as Pkg[]); };

  useEffect(() => {
    let canli = true;
    void (async () => {
      const hepsi = await yenile().catch(() => [] as Pkg[]);
      if (!canli) return;
      hazirYaz(true);
      const bulunan = kimlik ? hepsi.find((x) => x.id === kimlik) : undefined;
      if (kimlik && !bulunan) bulunamadiYaz(kimlik);
      const ilk = bulunan || hepsi[0];
      if (ilk) { seciliYaz(ilk); if (bulunan) duzenAcikYaz(true); }
      if (Folder) {
        const h = await Folder.handle().catch(() => null);
        if (h && canli) { klasorYaz(h); const ok = await Folder.ready(h).catch(() => false); klasorAdiYaz(h.name + (ok ? '' : ' (izin gerek)')); }
      }
    })();
    return () => { canli = false; };
  }, []); // açılışta bir kez okunur (eski PrepApp)

  // Bekleyen kayıt sayfa kapanırken yazılır: kullanıcının son yarım saniyedeki değişikliği düşmesin.
  useEffect(() => () => {
    if (kayitZamani.current && seciliRef.current) { clearTimeout(kayitZamani.current); void depo.DB.put('pkgs', seciliRef.current); }
  }, [depo]);

  useIleti(useCallback((m: Ileti) => {
    const ayni = (hepsi: Pkg[]) => { const n = hepsi.find((x) => x.id === m.id); if (n) seciliYaz((c) => (c && c.id === n.id ? n : c)); return n; };
    if (m.type === 'pkg-draft' || (m.type === '$merged' && m.store === 'pkgs')) void yenile().then(ayni);
    else if (m.type === 'result') void yenile().then(() => soyle('Operatörden ölçüm geldi · ' + String(m['no'] || ''), 'done'));
    else if (m.type === 'feedback') void yenile().then(() => { bip('call'); soyle('Operatörden resim notu · ' + String(m['no'] || ''), 'hazard'); });
    else if (m.type === 'progress') void yenile();
  }, [yenile, soyle]));

  useEffect(() => {
    const f = (e: Event) => soyle(KAYIT_GITMEDI + ' · ' + ((e as CustomEvent<{ msg?: string }>).detail?.msg || ''), 'stop');
    window.addEventListener(KAYIT_REDDI_OLAYI, f);
    return () => window.removeEventListener(KAYIT_REDDI_OLAYI, f);
  }, [soyle]);

  const p = secili;
  const yetkisiz = () => { bip('nok'); soyle('Yetkin yok', 'stop'); };

  // 4711, 4714: parametre paketler okununca bir kez işlenir ve adresten silinir; yenilemede pencere yeniden açılmaz.
  const gonderIstegi = arama.get(GONDER_PARAMETRESI), topluIstegi = arama.get(TOPLU_PARAMETRESI), isIstegi = arama.get(ISLER_PARAMETRESI);
  // Pencere başka sayfanın düğmesiyle açıldıysa vazgeçince ya da iş gidince o sayfaya dönülür; doğrudan açılan adreste dönülecek sayfa yoktur.
  const git = useNavigate(), { key: acilisAnahtari, state: acilisDurumu } = useLocation();
  const tabloyaDoner = !!kimlik && tablodanMi(acilisDurumu);
  const gonderenSayfaya = useRef(false);
  // Bütün seçilenler işlendiyse tablodaki seçim de kapanır; vazgeçilince seçim durur.
  const cagirana = (don: boolean, bitti = false) => {
    if (bitti) secimiBirak();
    if (don && gonderenSayfaya.current) void git(-1);
    gonderenSayfaya.current = false;
  };
  const gondermeyiKapat = (don: boolean, bitti = false) => { gonderSorYaz(null); cagirana(don, bitti); };
  useEffect(() => {
    if ((gonderIstegi === null && topluIstegi === null) || !hazir) return;
    aramaYaz((a) => { const y = new URLSearchParams(a); for (const k of [GONDER_PARAMETRESI, TOPLU_PARAMETRESI, ISLER_PARAMETRESI]) y.delete(k); return y; }, { replace: true });
    const islem = topluIslemOku(topluIstegi), isler = isListesiOku(gonderIstegi ?? isIstegi);
    if (isler === null || (gonderIstegi === null && islem === null)) { soyle('Bağlantıdaki iş listesi okunamadı; işleri Üretim tablosundan yeniden seçin', 'hold'); return; }
    if (gonderIstegi !== null ? !yayinlar : !duzenler) { soyle(gonderIstegi !== null ? 'Terminale gönderme yetkiniz yok' : 'Paketleri düzenleme yetkiniz yok', 'stop'); return; }
    gonderenSayfaya.current = acilisAnahtari !== 'default';
    const l = gonderIstegi !== null || islem === null ? islerinGonderilecekleri(paketler, sonuclar, isler) : islerinDoldurulacaklari(paketler, isler, islem);
    if (l.length === 0 && gonderIstegi !== null && isler.length === 1) { gonderenSayfaya.current = false; soyle('Bu işin gönderilecek paketi yok: gönderilmiş ya da bitmiş olabilir', 'hold'); return; }
    const atlanan = atlananMetni(paketler, sonuclar, isler, l, islem === 'km' ? 'dolu ya da Kalite Merkezi’ne bağlı' : islem === 'km-yenile' ? 'bağsız planı yok' : 'taslak değil');
    if (l.length === 0) { soyle(`${gonderIstegi !== null ? 'Gönderilecek' : 'Doldurulacak'} iş yok · ${atlanan}`, 'hold'); cagirana(true, true); return; }
    if (atlanan !== '') soyle(atlanan, 'hold');
    if (gonderIstegi !== null || islem === null) gonderSorYaz(l);
    else if (islem === 'benzer') benzerPlanYaz(topluDoldurmaPlani(l, paketler));
    else if (islem === 'km') kmTopluYaz(l); else kmYenileYaz(l);
  }, [gonderIstegi, topluIstegi, isIstegi, hazir, aramaYaz, acilisAnahtari, yayinlar, duzenler, paketler, sonuclar, soyle]);
  const yama = (ch: Partial<Pkg>) => {
    if (!duzenler) { yetkisiz(); return; }
    seciliYaz((o) => {
      if (!o) return o;
      const n: Pkg = { ...o, ...ch, updatedAt: Date.now(), dirty: true };
      if (kayitZamani.current) clearTimeout(kayitZamani.current);
      kayitZamani.current = setTimeout(() => { kayitZamani.current = null; void depo.DB.put('pkgs', n).then(yenile); }, 500);
      return n;
    });
  };
  const bekleyeniYaz = async () => {
    if (kayitZamani.current && seciliRef.current) { clearTimeout(kayitZamani.current); kayitZamani.current = null; await depo.DB.put('pkgs', seciliRef.current); }
  };
  const sec = async (x: Pkg, ilk: Sekme = 'info') => { await bekleyeniYaz(); seciliYaz(x); sekmeYaz(ilk); duzenAcikYaz(true); void yenile(); hz.yenile(); };
  const onizle = async () => { if (p) { await bekleyeniYaz(); yerel.yaz('pvStation', p.machine); onizlemeAc(p.id); } };

  // Silinen ölçü numune kurallarından da düşer (data/kontrol-plani.ts); geri al, silmeden önceki planı ve numune planını yazar.
  const olcuSil = (ids: number[]) => {
    if (!p || !ids.length) return;
    const geri = { plan: p.plan, samp: p.samp };
    const s = olculeriSil(p.plan, (p.samp || []) as unknown as Parameters<typeof olculeriSil>[1], ids);
    yama(p.samp && p.samp.length ? (s as Partial<Pkg>) : { plan: s.plan }); olcuSecYaz([]);
    const ad = ids.length === 1 ? (p.plan.find((b) => b.id === ids[0]) || { nom: 'Ölçü' }).nom || 'Ölçü' : ids.length + ' ölçü';
    bildir('hata', ad + ' kontrol planından silindi', { eylem: { etiket: 'Geri al', yap: () => yama(geri) } });
  };
  const herN = (id: number, n: number) => {
    if (!p) return;
    yama(numunePlaniYaz(p, herNParcaYap(numunePlani(p), id, n, yeniKimlik) as ReturnType<typeof numunePlani>) as Partial<Pkg>); nSorYaz(null);
    soyle((p.plan.find((b) => b.id === id) || { nom: '' }).nom + ' · her ' + Math.max(1, Math.floor(n)) + ' parçada bir kaliteye', 'run');
  };
  // A5 (kart #541): paket TMI'de emir açılınca oluşur; Arkon yerel paket açmaz.
  const yeni = () => { if (!duzenler) { yetkisiz(); return; } tmiyeGit('emir-ac'); };
  const sil = async () => {
    if (!p || !siler) return;
    await depo.DB.del('pkgs', p.id); depo.Bus.send({ type: 'pkg-removed', id: p.id });
    const hepsi = await yenile(); seciliYaz(hepsi[0] || null); soyle('Paket silindi', 'stop');
  };
  // 789, 795 a: Kalite Merkezi resmi belge merkezindeki dosyasıyla pakete gelir ve ana resim olur; plan onun balonlarıdır, her madde
  // Kalite Merkezi balon kimliğini taşır.
  // Plan adımın operasyonuna göre süzülür (balon grubu bağlıysa yalnız o grup, 3693). Kaynak satırı (otoKaynak) yayın geçmişine yazılmaz; `by` alan kişidir.
  // Kişi planı bilerek sıfırladı: bir daha kendiliğinden doldurulmaz.
  const kmElle = (x: Pkg) => otoKaynakYaz(x, 'plan', { kaynak: 'el', at: Date.now(), by: benAdi() });
  const kmdenAl = async (r: KmResim, otomatik = false) => {
    if (!p) return;
    if (!duzenler) { yetkisiz(); return; }
    merkezMesgulYaz(true);
    try {
      const f = await depo.Server.merkezdenAl(r.merkezBelgeId);
      // Elle eklenmiş dosyaya dokunulmaz: Kalite Merkezi resmi yanına eklenir, ana resim elle konan kalır.
      const elle = kmDosyaElle(p), k = elle ? { files: [...p.files.filter((x) => x.name !== f.name), f], primary: p.primary } : merkezDosyasiniKoy(p, f);
      const op = paketOperasyonu(p.tmi), plan = kmPlani(r, op);
      yama({
        files: k.files, primary: elle ? p.primary : f.name, plan, kmResim: { id: r.id, surum: r.surum }, partNo: p.partNo || r.ad,
        ...otoKaynakYaz(p, 'plan', { kaynak: 'km', etiket: (otomatik ? 'Kendiliğinden alındı · ' : 'Elle alındı · ') + kmAlimEtiketi(r, op), at: Date.now(), by: benAdi() }),
      });
      soyle('“' + r.ad + '” Kalite Merkezi’nden alındı · ' + plan.length + ' kontrol noktası', 'run');
    } catch (e) { soyle('Kalite Merkezi resmi alınamadı: ' + (e instanceof Error ? e.message : String(e)), 'stop'); }
    merkezMesgulYaz(false);
  };
  // Çizim Merkezi (kart #800): seçilen yayındaki dosya pakete kopyalanır; aynı belge varsa yerine geçer.
  const merkezdenAl = async (belgeId: number, guncelleme: boolean) => {
    if (!p) return;
    if (!duzenler) { yetkisiz(); return; }
    merkezMesgulYaz(true);
    try {
      const f = await depo.Server.merkezdenAl(belgeId), r = merkezDosyasiniKoy(p, f);
      yama({ files: r.files, primary: r.primary, plan: r.planSifirla ? [] : p.plan, ...(r.planSifirla ? { kmResim: null, ...kmElle(p) } : {}), partNo: p.partNo || f.name.replace(/\.[^.]+$/, '') });
      soyle(f.name + (guncelleme ? ' güncellendi' : ' Çizim Merkezi’nden eklendi'), 'run');
      merkezSecYaz(false);
    } catch (e) { soyle('Çizim Merkezi’nden alınamadı: ' + (e instanceof Error ? e.message : String(e)), 'stop'); }
    merkezMesgulYaz(false);
  };
  // 3687: Kalite Merkezi'nin hazırladığı kontrol planı taslak pakete kendiliğinden gelir. Çizim Merkezi'nden dosya alımı (aşağıda) bitmeden
  // beklenir: o alım planı sıfırlar, sonra bu çalışır. Okuma yetkisi olmayan rol için istek gönderilmez.
  const kmYetki = useYetki();
  const kmOkunur = !!p && kmSahibi(p) && kmYetki.hazir && kmParcaOkunur(kmYetki);
  const kmParca = useStudyoParcasi(kmOkunur && typeof p?.malzemeNo === 'number' ? p.malzemeNo : null);
  const kmOtomatik = useRef(new Set<string>());
  const kmKarari = kmParca.data ? kmOtomatikKarari(p ?? { malzemeNo: null, files: [], status: 'draft' }, kmParca.data.resimler) : null;
  const kmOkunamadi = kmParca.isError && !(kmParca.error instanceof ApiHatasi && kmParca.error.durum === 403);
  const kmYetkisiz = !!p && kmSahibi(p) && kmYetki.hazir && !kmParcaOkunur(kmYetki);
  const dosyaBekliyor = !!p && p.from === 'tmi' && p.files.length === 0 && !!p.malzemeCizimleri?.length;
  useEffect(() => {
    if (!p || !duzenler || !kmParca.data || dosyaBekliyor || merkezMesgul || kmOtomatik.current.has(p.id)) return;
    const karar = kmOtomatikKarari(p, kmParca.data.resimler);
    if (karar?.tur !== 'al') return;
    kmOtomatik.current.add(p.id);
    void kmdenAl(karar.resim, true);
  }, [p?.id, p?.status, p?.files.length, kmParca.data, duzenler, dosyaBekliyor, merkezMesgul]);
  // 3702: boş depo paketi rotadan dolar (kaynak hiç yazılmamış ve liste boşsa); doldurma kayda geçer. Kayıt gelene kadar liste yenilemesi
  // eski paketi geri getirirse koşul yeniden sağlanır ve doldurma tekrarlanır; kaynak yazılınca durur (döngü yok).
  useEffect(() => {
    if (!p || !duzenler) return;
    const d = depoDoldurma(p, Date.now(), benAdi());
    if (d !== null) yama(d);
  }, [p?.id, p?.st, p?.otoKaynak, p?.tmi, duzenler]);
  // 3689: numune planı Kalite Merkezi'ndedir; taslak pakete kendiliğinden gelir, yayındaki pakette "Güncelle" ile alınır. Terminal `samp`'ı okur.
  const kmNumuneAl = (plan: KmNumunePlani) => {
    if (!p) return;
    if (!duzenler) { yetkisiz(); return; }
    // 3689-2: ilk parça kuralı da plandan gelir (Kurallar sekmesinde salt okunur).
    const ilk = kmIlkParcaAcik(plan);
    yama({ ...(numunePlaniYaz(p, kmNumuneKurallari(plan)) as Partial<Pkg>), kmNumune: { surum: plan.surum }, ...(ilk === null ? {} : { rules: { ...isKurallari(p), q: { ...isKurallari(p).q, firstPiece: ilk } } }) });
    soyle('Numune planı Kalite Merkezi’nden alındı · ' + plan.kurallar.length + ' kural', 'run');
  };
  const kmNumuneOtomatik = useRef(new Set<string>());
  useEffect(() => {
    if (!p || !duzenler || !kmParca.data || dosyaBekliyor || merkezMesgul || kmNumuneOtomatik.current.has(p.id)) return;
    // Resim alımı planı yeniden yazar; numune çevirisi (ölçü sıklığı etiketleri) onun bitmesini bekler.
    if (kmOtomatikKarari(p, kmParca.data.resimler)?.tur === 'al') return;
    const plan = otomatikKmNumunesi(p, kmParca.data);
    if (plan === null) return;
    kmNumuneOtomatik.current.add(p.id);
    kmNumuneAl(plan);
  }, [p?.id, p?.status, p?.files.length, p && kmBagi(p)?.surum, kmParca.data, duzenler, dosyaBekliyor, merkezMesgul]);
  // Karar 732 a: dosyasız TMI taslağı açılınca malzemenin Çizimler'deki yayında PDF ve 3B modeli bir kez kendiliğinden pakete gelir.
  const otomatikAlinan = useRef(new Set<string>());
  useEffect(() => {
    if (!p || !duzenler || p.from !== 'tmi' || p.files.length > 0 || !p.malzemeCizimleri?.length || otomatikAlinan.current.has(p.id)) return;
    otomatikAlinan.current.add(p.id);
    const oneriler = p.malzemeCizimleri;
    void (async () => {
      merkezMesgulYaz(true);
      const { dosyalar, alinamayan } = await malzemeCiziminiAl({ ...p, malzemeCizimleri: oneriler }, (id) => depo.Server.merkezdenAl(id));
      merkezMesgulYaz(false);
      if (seciliRef.current?.id !== p.id) { otomatikAlinan.current.delete(p.id); return; }
      if (dosyalar.length) {
        const c = cizimliPaket(p, dosyalar);
        seciliYaz((o) => (o && o.id === p.id ? { ...o, malzemeCizimleri: undefined } : o));
        yama({ files: c.files, primary: c.primary, ...(kmBagi(p) === null ? { plan: [], kmResim: null } : {}), partNo: c.partNo });
      }
      if (alinamayan.length) soyle('Çizim Merkezi’nden alınamadı: ' + alinamayan.join(', '), 'stop');
      else if (dosyalar.length) soyle(String(dosyalar.length) + ' malzeme çizimi Çizim Merkezi’nden eklendi', 'run');
    })();
  }, [p?.id]); // paket başına bir kez; seçim değişince bakılır
  const dosyaKaldir = (tur: string) => {
    if (!p) return;
    const files = p.files.filter((x) => x.kind !== tur);
    const primary = files.some((x) => x.name === p.primary) ? p.primary : (files[0] && files[0].name) || null;
    yama({ files, primary, ...(primary !== p.primary ? { plan: [], kmResim: null, ...kmElle(p) } : {}) });
  };
  const klasorSec = async () => {
    if (!Folder || !Folder.supported) { soyle('Bu tarayıcı klasör erişimini desteklemiyor · paketi dosyaya indirip taşıyın', 'hold'); return; }
    try {
      // Bağlı klasörün düşen izni gönderirken istenir (yayinla); buradan her zaman yeni klasör seçilir.
      const h = await Folder.pick();
      klasorYaz(h); klasorAdiYaz(h.name); soyle('Paylaşım klasörü bağlandı: ' + h.name, 'run');
    } catch (e) { if ((e as Error).name !== 'AbortError') soyle('Klasör bağlanamadı: ' + (e as Error).message, 'stop'); }
  };
  const yayinla = async (planOnayli = false, planYokOnayli = false, kmOnayli = false) => {
    if (!p || !yayinlar) return;
    // 4526: öneri pakete gönderimden hemen önce de konur; denetim dosyalı paketle çalışır, alınamazsa paket gitmez.
    if (merkezMesgul) { soyle('Çizim Merkezi’nden dosya alınıyor · bitince yeniden gönderin', 'hold'); return; }
    let q = p;
    if (cizimBekliyor(p)) {
      merkezMesgulYaz(true);
      const c = await gonderimIcinCizimle(p, (id) => depo.Server.merkezdenAl(id)).finally(() => merkezMesgulYaz(false));
      if ('alinamayan' in c) { soyle('Çizim Merkezi’nden alınamadı: ' + c.alinamayan.join(', ') + ' · terminale gönderilmedi', 'stop'); return; }
      q = c.paket;
      seciliYaz((o) => (o && o.id === q.id ? { ...o, malzemeCizimleri: undefined } : o));
      yama({ files: q.files, primary: q.primary, plan: q.plan, ...(kmBagi(p) === null ? { kmResim: null } : {}), partNo: q.partNo });
    }
    const v = paketDenetimi(q, tesis, gondermeEtkileri);
    // Yalnız Gerekçeyle geç satırındaki eksikleri olan paket gerekçeyle terminale gider (4212, 4471).
    const asilacak = asilacakEksikler(v);
    const gerekce = asilacak !== null && eksikGerekce.current?.id === q.id ? eksikGerekce.current.g : null;
    if (asilacak !== null && gerekce === null) { eksikSorYaz(asilacak); return; }
    const eksikle: EksikleGonderim | null = asilacak !== null && gerekce !== null ? { m: asilacak, g: gerekce } : null;
    if (asilacak === null && v.some((x) => !x.ok && !x.soft)) {
      const durdurulan = durdurulanMaddeler(v);
      soyle(istasyonsuzMu(q) ? ISTASYONSUZ_GONDERIM : rotaEksigi(q) ? rotaEksigi(q) + ' · terminale gönderilemedi' : durdurulan ? gonderilemezMetni(durdurulan) : 'Eksikler var · terminale gönderilemedi', 'stop');
      return;
    }
    // 1307 b: kontrol planı olmayan talaşlı iş yalnız gönderen uyarıyı onaylayınca gider.
    const planYok = planYokUyarisiGerekir(q);
    if (planYok && !planYokOnayli) { planYokSorYaz(true); return; }
    if (kayitZamani.current) { clearTimeout(kayitZamani.current); kayitZamani.current = null; }
    // 3717: plan dışı ve Kalite Merkezi bağı uyarıları tek pencerede iki madde olarak sorulur.
    const uyari = planOnayli ? null : gonderimUyarisi(q);
    const km = kmBagsizUyarisiGerekir(q) && !kmOnayli;
    if (uyari || km) { gonderOnayYaz({ uyari, km, planYokOnayli }); return; }
    yayindaYaz(true);
    try { soyle(await yayinYaz(q, planYok, () => soyle('Resim ve 3B model operatör için hazırlanıyor…', 'done'), eksikle), eksikle ? 'hold' : 'run'); } finally { yayindaYaz(false); eksikGerekce.current = null; }
  };
  const benAdi = () => { const kisi = depo.Auth.current(); return (kisi && kisi.name) || ''; };
  // Tek paket ve toplu gönderim (3362-1) aynı yazmayı yapar; kapıları çağıran geçirir. Dönen metin sonuç bildirimidir.
  const yayinYaz = async (x: Pkg, planYok: boolean, hazirlaniyor: () => void, eksikle: EksikleGonderim | null = null, hazirBellek?: Map<string, unknown>): Promise<string> => {
    const ben = benAdi();
    const n: Pkg = { ...x, status: x.status === 'draft' ? 'published' : x.status, version: (x.version || 0) + 1, dirty: false, publishedAt: Date.now(), updatedAt: Date.now() };
    // Okuma ayarı pakete sabitlenir (eskisi gibi): terminal aynı ayarla açar, hazır verinin anahtarı tutar.
    n.readCfg = (await import('../../../../ortak/cizim/kurallar.ts')).ayarDuzelt(x.readCfg);
    if (n.files.some((f) => f.kind === 'model' || f.kind === 'pdf')) { hazirlaniyor(); n.derived = await hazirVeri(depo, n, hazirBellek); }
    // Ara onay (Terminal kural 1/5): sonraki değişiklik bu yayına göre bulunur.
    n.yayinImza = paketImzasi(n);
    // Kişi (`by`) ve onayın anı (`planYokAt`) yeni geçmiş satırında sunucuda damgalanır; `planYok` uyarının onaylandığını kayda geçirir (1307 b).
    const gecmis: NonNullable<Pkg['history']>[number] = Object.assign(
      { v: n.version, rev: n.rev, at: Date.now(), by: ben, st: n.machine }, planYok ? { planYok: true } : {},
      eksikle ? { eksikle } : {},
    );
    n.history = [...(x.history || []), gecmis].slice(-60);
    await depo.DB.put('pkgs', n); seciliYaz((c) => (c && c.id === n.id ? n : c)); yerindeGuncelle(n);
    depo.Bus.send({ type: 'pkg', id: n.id, no: n.no, rev: n.rev, version: n.version, machine: n.machine });
    let msg = n.no + ' · Rev ' + n.rev + (eksikle ? ' operatöre eksikle gönderildi' : ' operatöre gönderildi');
    if (klasor && Folder) {
      try { if (await Folder.ready(klasor, true)) { await Folder.write(klasor, await depo.coz(n)); msg += ' · klasöre yazıldı'; } } catch { msg += ' · klasöre yazılamadı'; }
    }
    return msg;
  };
  // Ara onay kararı içeriği değiştirmez: `updatedAt` ilerlemez. Kişi, an ve o ana kadarki numuneler sunucuda damgalanır.
  const yenidenKarar = async (on: boolean) => {
    if (!p || !yayinlar) return;
    const ao = araOnayNedenleri(p, istekler); if (!ao) return;
    if (kayitZamani.current) { clearTimeout(kayitZamani.current); kayitZamani.current = null; }
    const n: Pkg = { ...p, fpRe: { on, key: ao.anahtar, why: ao.nedenler[0]!.tur } };
    await depo.DB.put('pkgs', n); const hepsi = await yenile(); seciliYaz(hepsi.find((x) => x.id === n.id) || n);
    soyle(on ? 'Yeniden başlatmada ilk parça onayı istenecek' : 'Yeniden başlatmada ilk parça onayı istenmeyecek', on ? 'hold' : 'run');
  };
  // Tek paket (Yayınla sekmesi) ve takip tablosu (tek satır ya da seçilenler) aynı yazmayı yapar; yetkiyi sunucu da denetler.
  // Toplu çekme tek tek bugünkü yazmadır; sunucunun sonradan reddettiği kayıt KAYIT_REDDI_OLAYI ile ayrıca bildirilir.
  const geriCekListe = async (l: readonly Pkg[], toplu: boolean) => {
    if (!yayinlar) { yetkisiz(); return; }
    await bekleyeniYaz();
    const sonuc = await paketleriGeriCek(depo, l, toplu, (id) => (seciliRef.current?.id === id ? seciliRef.current : null));
    seciliYaz((c) => sonuc.cekilen.find((x) => x.id === c?.id) ?? c);
    await yenile();
    soyle(geriCekMetni(l.length, sonuc), sonuc.hata ? 'stop' : 'hold');
  };
  // 3362-1: seçilenler sırayla tek paketteki yazmayla gider. Her paket yazmadan hemen önce yeniden okunur; bu arada değişen, başlayan
  // ya da hâli değişen (yeni uyarı) paket atlanır. Uyarı onayı paket ve uyarı başınadır (Risk K1).
  // 4526: dosyasız paketin malzeme çizimi denetimden önce konur; aynı belge iş boyunca bir kez alınır, hazır veri bir kez işlenir.
  const topluGonder = async (l: readonly Pkg[], onaylar: ReadonlySet<string>, gerekceler: ReadonlyMap<string, string>) => {
    if (!yayinlar) { yetkisiz(); return; }
    await bekleyeniYaz();
    gonderDur.current = false;
    const al = tekSeferlikAlici((id) => depo.Server.merkezdenAl(id)), hazirBellek = new Map<string, unknown>();
    let terminal = 0, atlanan = 0, hata = 0;
    const cizimsiz: string[] = [];
    for (const [i, x] of l.entries()) {
      if (gonderDur.current) { atlanan += l.length - i; break; }
      const metin = paketAdiKisa(x);
      gonderIlerlemeYaz({ n: i, toplam: l.length, metin });
      const okunan = (await depo.DB.get('pkgs', x.id).catch(() => undefined)) as Pkg | undefined;
      const r = (await depo.DB.get('results', x.id).catch(() => undefined)) as Result | undefined;
      if (!okunan || okunan.updatedAt !== x.updatedAt || !topluGonderilebilir(okunan, r)) { atlanan++; continue; }
      if (cizimBekliyor(okunan)) gonderIlerlemeYaz({ n: i, toplam: l.length, metin: metin + ' · çizim Çizim Merkezi’nden alınıyor…' });
      const c = await gonderimIcinCizimle(okunan, al);
      if ('alinamayan' in c) { cizimsiz.push(metin); continue; }
      const taze = c.paket, h = gonderimHali(taze, tesis, gondermeEtkileri);
      if (!gidecekMi(taze.id, h, onaylar, gerekceler)) { atlanan++; continue; }
      try {
        const eksikle = h.tur === 'terminal' && h.eksik?.length ? { m: h.eksik, g: (gerekceler.get(taze.id) ?? '').trim() } : null;
        await yayinYaz(taze, h.tur === 'terminal' && h.uyarilar.some((u) => u.tur === 'planYok'), () => gonderIlerlemeYaz({ n: i, toplam: l.length, metin: metin + ' · resim ve 3B model operatör için hazırlanıyor…' }), eksikle, hazirBellek);
        terminal++;
      } catch { hata++; }
    }
    gonderIlerlemeYaz(null);
    // Gitmeyen iş varsa burada kalınır: paketi bu sayfada düzeltilir.
    gondermeyiKapat(terminal === l.length, terminal === l.length);
    const parca = [terminal ? `${String(terminal)} iş terminale gönderildi` : '',
      atlanan ? `${String(atlanan)} iş atlandı` : '', cizimsizMetni(cizimsiz), hata ? `${String(hata)} iş gönderilemedi, sayfayı yenileyip tekrar deneyin` : ''].filter(Boolean);
    soyle(parca.join(' · ') || 'Gönderilen iş yok', hata || cizimsiz.length ? 'stop' : terminal ? 'run' : 'hold');
  };
  // 3362-2: seçili pakete benzer paketin alanları; kaynak tam hâliyle (dosyalarıyla) okunur. Geri al yalnız taslakta anlamlıdır: paket gönderilmez.
  const benzerUygula = async (kaynakOzet: Pkg, alanlar: ReadonlySet<KopyaAlani>) => {
    if (!p || !duzenler) { yetkisiz(); return; }
    const kaynak = ((await depo.DB.get('pkgs', kaynakOzet.id).catch(() => undefined)) as Pkg | undefined) ?? kaynakOzet;
    const kopya = benzerKopya(p, kaynak, alanlar);
    const geri = Object.fromEntries(Object.keys(kopya).map((k) => [k, p[k]])) as Partial<Pkg>;
    yama(kopya);
    bildir('bilgi', `${gelecekler(kopya).join(', ')} ${kaynak.no} paketinden alındı`, { eylem: { etiket: 'Geri al', yap: () => yama(geri) } });
  };
  const topluDoldur = async (l: readonly TopluDoldurmaSatiri[]) => {
    if (!duzenler) { yetkisiz(); return; }
    await bekleyeniYaz();
    benzerMesgulYaz(true);
    let n = 0, atlanan = 0;
    try {
      for (const { hedef, kaynak: k } of l) {
        const taze = (await depo.DB.get('pkgs', hedef.id).catch(() => undefined)) as Pkg | undefined;
        const kaynak = k && ((await depo.DB.get('pkgs', k.id).catch(() => undefined)) as Pkg | undefined);
        if (!taze || !kaynak || taze.status !== 'draft' || icerikDolu(taze)) { atlanan++; continue; }
        const g: Pkg = { ...taze, ...benzerKopya(taze, kaynak, varsayilanKopya(taze, kaynak)), dirty: true, updatedAt: Date.now() };
        try { await depo.DB.put('pkgs', g); n++; seciliYaz((c) => (c && c.id === g.id ? g : c)); } catch { atlanan++; }
      }
      await yenile();
    } finally { benzerMesgulYaz(false); benzerPlanYaz(null); cagirana(n > 0 && atlanan === 0, atlanan === 0); }
    soyle(`${String(n)} taslak benzer paketten dolduruldu${atlanan ? ` · ${String(atlanan)} atlandı` : ''}`, n ? 'run' : 'hold');
  };
  // 3701: boş ve bağsız paketler Kalite Merkezi'nin tek balonlu resminden dolar; resim dosyası alınamayan paket hiç değişmez ve sonuçta söylenir.
  const kmTopluUygula = async (l: readonly KmTopluSatiri[]): Promise<KmTopluSonucu> => {
    if (!duzenler) { yetkisiz(); return { doldu: 0, hatalar: [] }; }
    await bekleyeniYaz();
    let doldu = 0;
    const hatalar: KmTopluSonucu['hatalar'] = [];
    for (const { hedef, resim } of l) {
      const ad = hedef.no + ' · ' + (hedef.op || 'Operasyon');
      try {
        const taze = (await depo.DB.get('pkgs', hedef.id).catch(() => undefined)) as Pkg | undefined;
        if (!taze || resim === null || !kmDoldurulabilir(taze)) { hatalar.push({ paket: ad, neden: 'paket bu arada değişti' }); continue; }
        const f = await depo.Server.merkezdenAl(resim.merkezBelgeId), k = merkezDosyasiniKoy(taze, f);
        const op = paketOperasyonu(taze.tmi);
        const g: Pkg = {
          ...taze, files: k.files, primary: f.name, plan: kmPlani(resim, op), kmResim: { id: resim.id, surum: resim.surum }, partNo: taze.partNo || resim.ad,
          ...otoKaynakYaz(taze, 'plan', { kaynak: 'km', etiket: 'Kendiliğinden alındı · ' + kmAlimEtiketi(resim, op), at: Date.now(), by: benAdi() }), dirty: true, updatedAt: Date.now(),
        };
        await depo.DB.put('pkgs', g); doldu++; seciliYaz((c) => (c && c.id === g.id ? g : c));
      } catch (e) { hatalar.push({ paket: ad, neden: e instanceof Error ? e.message : 'resim dosyası alınamadı' }); }
    }
    await yenile();
    if (hatalar.length === 0) secimiBirak();
    return { doldu, hatalar };
  };
  // 3795: bağsız planlı taslağın planı Kalite Merkezi'nin planıyla değişir; elle dosya varsa yerinde kalır, resim yanına eklenir (kmdenAl gibi).
  // Bağsız plana yazılmış numune kuralları ve bağı düşer; Kalite Merkezi numune planı taslağa kendiliğinden gelir (otomatikKmNumunesi).
  const kmYenileUygula = async (l: readonly KmYenileSatiri[]): Promise<KmTopluSonucu> => {
    if (!duzenler) { yetkisiz(); return { doldu: 0, hatalar: [] }; }
    await bekleyeniYaz();
    let doldu = 0;
    const hatalar: KmTopluSonucu['hatalar'] = [];
    for (const { hedef, resim } of l) {
      const ad = hedef.no + ' · ' + (hedef.op || 'Operasyon');
      try {
        const taze = (await depo.DB.get('pkgs', hedef.id).catch(() => undefined)) as Pkg | undefined;
        if (!taze || resim === null || taze.status !== 'draft' || !kmPlanBagsiz(taze)) { hatalar.push({ paket: ad, neden: 'paket bu arada değişti' }); continue; }
        const f = await depo.Server.merkezdenAl(resim.merkezBelgeId);
        const elle = kmDosyaElle(taze), k = elle ? { files: [...taze.files.filter((x) => x.name !== f.name), f], primary: taze.primary } : merkezDosyasiniKoy(taze, f);
        const op = paketOperasyonu(taze.tmi);
        const { kmNumune: _n, ...bagsiz } = taze as Pkg & { kmNumune?: unknown };
        const g: Pkg = {
          ...bagsiz, files: k.files, primary: elle ? taze.primary : f.name, plan: kmPlani(resim, op), samp: [], kmResim: { id: resim.id, surum: resim.surum }, partNo: taze.partNo || resim.ad,
          ...otoKaynakYaz(taze, 'plan', { kaynak: 'km', etiket: 'Yenilendi · ' + kmAlimEtiketi(resim, op), at: Date.now(), by: benAdi() }), dirty: true, updatedAt: Date.now(),
        };
        await depo.DB.put('pkgs', g); doldu++; seciliYaz((c) => (c && c.id === g.id ? g : c));
      } catch (e) { hatalar.push({ paket: ad, neden: e instanceof Error ? e.message : 'resim dosyası alınamadı' }); }
    }
    await yenile();
    if (hatalar.length === 0) secimiBirak();
    return { doldu, hatalar };
  };
  const geriCekOnayla = async (l: readonly Pkg[]) => {
    geriMesgulYaz(true);
    try { await geriCekListe(l, geriSor?.toplu ?? false); } finally { geriMesgulYaz(false); geriSorYaz(null); }
  };
  const notuCoz = async (id: string, cevap?: string) => {
    if (!p) return;
    const r = (await depo.DB.get('results', p.id)) as Result | undefined; if (!r) return;
    const reply = cevap || 'Hazırlık: incelendi ve düzeltildi';
    r.pins = (r.pins || []).map((x) => (x.id === id ? { ...x, status: 'done', reply } : x));
    await depo.DB.put('results', r); depo.Bus.send({ type: 'pin-resolved', id: p.id, reply }); await yenile();
    soyle('Not çözüldü · operatöre bildirildi', 'run');
  };
  const disaAktar = async () => {
    if (!p) return;
    try { indir(depo.Pkg.fileName(p), depo.Pkg.toFile(await depo.coz(p)), 'application/json'); } catch (e) { soyle('Dışa aktarılamadı: ' + (e as Error).message, 'stop'); }
  };
  const iceAl = async (f: File | undefined) => {
    if (!f) return;
    if (!duzenler) { yetkisiz(); return; }
    if (!tmiPaketiMi(secili)) { soyle('Önce bir CORE paketi seç: dosya ona şablon olarak uygulanır', 'hold'); return; }
    try {
      const n = sablonUygula(secili!, depo.Pkg.fromFile(await f.text()) as Record<string, unknown>, Date.now());
      await depo.DB.put('pkgs', n); await yenile(); seciliYaz(n); soyle('Dosya şablon olarak uygulandı: ' + n.no, 'run');
    } catch (e) { soyle('İçe aktarılamadı: ' + (e as Error).message, 'stop'); }
  };

  const grupAdi = useCallback<GrupAdi>((tur, kod) => (tur === 'istasyon' ? istasyonBul(tesis, kod).name : makineBul(tesis, kod)?.name) || undefined, [tesis]);
  const liste = useMemo(() => paketleriSuz(paketler, suz, ara), [paketler, suz, ara]);
  // 4387: tablo kendi verisi değişmedikçe çizilmez (paket panelinde yazmak büyük listede her tuşta saniyelerce kilitliyordu);
  // olay işlevleri kimliğini korur, her çağrıda son hâli okur.
  const sonTakipOlayi = { ac: sec, geriCekSor: geriSorYaz, benzerSor: (l: readonly Pkg[]) => benzerPlanYaz(topluDoldurmaPlani(l, paketler)), suzYaz: takipSuzSec, yeni };
  const takipOlayi = useRef(sonTakipOlayi);
  takipOlayi.current = sonTakipOlayi;
  const takipOlaylari = useMemo(() => ({
    ac: (x: Pkg, ilk?: 'steps' | 'pub', el?: HTMLElement) => { if (el) sonTik.current = el; void takipOlayi.current.ac(x, ilk); },
    geriCekSor: (l: readonly Pkg[], toplu: boolean) => takipOlayi.current.geriCekSor({ l, toplu }),
    benzerSor: (l: readonly Pkg[]) => takipOlayi.current.benzerSor(l),
    suzYaz: (d: TakipSuzgeci) => takipOlayi.current.suzYaz(d),
    yeni: () => takipOlayi.current.yeni(),
  }), []);
  const nSuzAlan = suzgecSayisi(suz) + (eksikMadde ? 1 : 0);
  const nSuz = nSuzAlan + (ara.trim() ? 1 : 0);
  const temizle = () => { suzKoy({}); araYaz(''); eksikMaddeSec(''); };

  const v = p ? paketDenetimi(p, tesis, gondermeEtkileri) : [];
  const asilacak = asilacakEksikler(v);
  const tur = p ? isTuru(p) : 'cnc';
  const talimat = useTalimatOkuma(p);
  const talimatN = talimatSayisi(talimat);
  const SEKMELER = ([
    { id: 'info', l: 'Özet' }, { id: 'steps', l: 'Talimat ve adımlar' }, { id: 'docs', l: 'Çizim ve kontrol planı' },
    p && tur !== 'cnc' ? { id: 'st', l: IS_TURLERI[tur].tab || IS_TURLERI[tur].l } : null,
    p && tur === 'cnc' ? { id: 'samp', l: 'Numune' } : null,
    { id: 'rules', l: 'Kurallar' }, { id: 'pub', l: 'Gönderim' },
  ] as const).filter((x): x is { id: Sekme; l: string } => x !== null);
  const res = p ? sonuclar[p.id] : undefined;
  // 4487: paket başlığındaki Diğer menüsü; yazma bugünkü pencerelerle aynı.
  const digerIslemler: MenuOgesi[] = p ? [
    ...(duzenler && p.status === 'draft' ? [{ anahtar: 'benzer', baslik: 'Benzer paketten al', simge: 'layers' as const, sec: () => benzerAcikYaz(true) }] : []),
    ...(duzenler ? [{ anahtar: 'dosya', baslik: 'Paket dosyası uygula', simge: 'upload' as const, sec: () => dosyaRef.current?.click() }] : []),
    // Yedek gönderim yolları (4965): terminal ya da ağ kesilince; asıl yol "Terminale gönder" düğmesidir.
    { anahtar: 'indir', baslik: 'Paketi dosyaya indir', simge: 'download' as const, sec: () => { void disaAktar(); } },
    ...(yayinlar ? [{ anahtar: 'klasor', baslik: klasor ? 'Ağ klasörünü değiştir' : 'Ağ klasörü bağla', simge: 'layers' as const, sec: () => { void klasorSec(); } }] : []),
    ...(yayinlar && geriCekilebilir(p) ? [{ anahtar: 'cek', baslik: 'Operatörden geri çek', simge: 'rotate' as const, sec: () => takipOlaylari.geriCekSor([p], false) }] : []),
    ...(siler ? [{ anahtar: 'sil', baslik: 'Paketi sil', simge: 'trash' as const, ton: 'tehlike' as const, sec: () => sekmeYaz('pub') }] : []),
  ] : [];
  const hzSecili = p ? paketHazirligi(hz.harita, p) : null;
  // Başlıktaki hazırlık listedeki sayının aynısıdır; adım işaretleri ayrı ölçüdür ve sayılmaz.
  const paketDurumu = p ? paketKartDurumu(p, res) : 'draft';
  const paketHali = p ? satirHali(hz.harita, { anahtar: p.id, paket: p, sonuc: res ?? null, durum: paketDurumu, opNo: null, sira: 0, ad: p.op, bitti: paketDurumu === 'done' }) : null;
  // Paket listesi dosyasız gelir (kart #731): seçili paketin dosyaları burada baytlanır; dosya eklenip çıkınca yeniden.
  const seciliHazir = useHazirVeri(depo, p);
  const dosyaAnahtari = p ? p.id + ':' + p.files.map((f) => f.name + '#' + dosyaBoyu(f)).join(',') + ':' + (seciliHazir?.anahtar ?? '') : '';
  const acikDosyalar = useCozulmus(depo, p && seciliHazir ? { files: p.files, derived: seciliHazir.derived } : null, dosyaAnahtari);
  const kontrol = useMemo((): TeknikResimKontrolu | null => (p && p.primary ? {
    anahtar: p.id + ':' + p.primary + ':' + p.files.length + (acikDosyalar ? '' : ':bekliyor'), dosyalar: acikDosyalar ? baytli(acikDosyalar.files) : [], anaResim: p.primary,
    hazirVeri: acikDosyalar?.derived ?? null, ayar: p.readCfg, balonlar: p.plan as TeknikResimKontrolu['balonlar'],
    balonlarYaz: (nb) => yama({ plan: nb.map((b) => ({ freq: 'İlk parça', crit: false, ...b }) as PlanItem) }),
    olcumler: {}, olcumlerYaz: () => undefined, saltOkunur: !duzenler || kmSahibi(p),
    notlar: (res?.pins || []) as unknown as ResimNotu[], notCoz: (id) => { void notuCoz(String(id)); },
  } : null), [p?.id, p?.primary, p?.files.length, p?.plan, p?.malzemeNo, res, duzenler, acikDosyalar]);
  // Ara onay yalnız bir kez çalışmış işte sorulur: ilk çalışmada ilk parça kapısı zaten vardır.
  const calisti = !!(res && res.state && res.state !== 'queued');
  const araOnay = p && ayarlar.kurallar.fpRestart !== false && calisti ? araOnayNedenleri(p, istekler) : null;
  const araOnaySor = araOnay && p && !(p.fpRe && p.fpRe.key === araOnay.anahtar) ? araOnay : null;
  const S = <K extends keyof Pkg>(k: K, val: Pkg[K]) => yama({ [k]: val } as Partial<Pkg>);
  const pdfF = p ? p.files.find((f) => f.kind === 'pdf') : undefined;
  const mdlF = p ? p.files.find((f) => f.kind === 'model') : undefined;
  const tmiKilit = !!p && tmiIsEmri(p);
  // 3362-2: boş taslakta öneri şeridi (aday varsa); "Gizle" yalnız bu oturumda.
  const seritAday = p && duzenler && p.status === 'draft' && !icerikDolu(p) && !seritGizli.has(p.id) ? enIyiAday(p, paketler)?.p ?? null : null;
  const kilitIpucu = tmiKilit ? TMI_KILIT : undefined;
  const istasyon = p ? istasyonBul(tesis, p.machine) : null;
  const sunucuda = durum.mode === 'server';
  // 789: TMI emrinin paketinde balon tanımı Kalite Merkezi'nindir; plan burada salt okunur.
  const kmPaket = !!p && kmSahibi(p);

  const turDegistir = (t: OpType) => {
    if (!p || !istasyon) return;
    const kalsin = tmiIsEmri(p) || istasyon.t === t;
    yama({
      opType: t, st: { ...VARSAYILAN_AYARLAR[t](), ...(isTuru(p) === t ? p.st : {}) },
      machine: kalsin ? p.machine : ((istasyonListesi(tesis).find((m) => m.t === t) || { id: p.machine }).id),
      mc: kalsin ? p.mc : '', op: kalsin ? p.op : IS_TURLERI[t].l,
    });
  };

  return (
    <div className="tc-ay2" data-duzen={duzenAcik ? '' : undefined}>
      {/* Üst bant kaldırıldı (kullanıcı 30.11): sayfanın adı kabuğun ikinci menüsünde seçili; tema profil menüsünde; ağ klasörü
         paketin Diğer menüsünde. Operatör ekranı kısayolu ve bağlantı durumu iş paketleri başlığında. */}
      <h2 className="tc-gizli-etiket">Üretim Terminali Hazırlık</h2>
      <div className="tc-ay2-govde">
        <aside className="tc-ay2-liste" aria-label="İş paketleri">
          <div className="tc-ay2-kb">
            <b>İş paketleri</b>
            <span className="tc-ay2-kb-arac"><BaglantiDurumu yalnizSorunda /><Kisayollar kisayollar={HAZIRLIK_KISAYOLLARI} /></span>
          </div>
          <div className="tc-ay2-arama">
            <div className="tc-ay2-arama-kutu">
              <Simge ad="search" />
              <input placeholder="Ara: iş emri, parça, istasyon…" aria-label="İş paketlerinde ara" value={ara} onChange={(e) => araYaz(e.target.value)} />
              {ara ? <button type="button" className="tc-ay2-arac" aria-label="Aramayı temizle" onClick={() => araYaz('')}><Simge ad="x" /></button> : null}
            </div>
            <button type="button" className="tc-ay2-arac" aria-expanded={suzAcik} aria-pressed={suzAcik} aria-label="Süzgeç ve gruplama" title="Süzgeç ve gruplama" onClick={() => suzAc(!suzAcik)}>
              <Simge ad="sort" />{nSuzAlan ? <em className="tc-ay2-rozet-sayi">{nSuzAlan}</em> : null}
            </button>
            {duzenler ? (
              <>
                <button type="button" className="tc-ay2-arac" data-birincil="" aria-label="Yeni paket" title="Yeni paket" onClick={yeni}><Simge ad="plus" /></button>
                <button type="button" className="tc-ay2-arac" aria-label="Paket dosyası uygula" title="Paket dosyasını seçili pakete şablon olarak uygula" onClick={() => dosyaRef.current?.click()}><Simge ad="upload" /></button>
              </>
            ) : null}
          </div>
          <input ref={dosyaRef} type="file" accept=".arkon,application/json" hidden onChange={(e) => { void iceAl(e.target.files?.[0]); e.target.value = ''; }} />
          {suzAcik ? (
            <div className="tc-ay2-suzgec">
              <div className="tc-ay2-suzgec-alanlar" role="group" aria-label="Süzgeç">
                {SUZGEC_ALANLARI.map(([a, l]) => {
                  const on = suz[a] !== undefined;
                  return (
                    <label key={a} className="tc-ay2-alan" data-acik={on ? '' : undefined}>
                      <span className="tc-ay2-ust-yazi">{l}</span>
                      <select value={on ? 'v:' + suz[a] : ''} onChange={(e) => suzSec(a, e.target.value ? e.target.value.slice(2) : undefined)}>
                        <option value="">Hepsi</option>
                        {suzgecSecenekleri(paketler, suz, a, grupAdi).map((o) => <option key={o.deger} value={'v:' + o.deger}>{o.etiket} ({o.sayi})</option>)}
                      </select>
                    </label>
                  );
                })}
              </div>
              <label className="tc-ay2-alan" data-acik={eksikMadde ? '' : undefined}>
                <span className="tc-ay2-ust-yazi">Eksik madde</span>
                <select value={eksikMadde} onChange={(e) => eksikMaddeSec(e.target.value as HazirlikMaddesi | '')}>
                  <option value="">Hepsi</option>
                  {(Object.keys(HAZIRLIK_MADDE_BILGISI) as HazirlikMaddesi[]).map((m) => <option key={m} value={m}>{HAZIRLIK_MADDE_BILGISI[m].ad}</option>)}
                </select>
              </label>
              <span className="tc-ay2-ust-yazi">Grupla</span>
              <Bolmeli etiket="İşleri grupla" deger={grup} secenekler={PAKET_GRUPLARI} degistir={grupSec} />
            </div>
          ) : null}
          {nSuz ? (
            <div className="tc-ay2-suzgec-serit">
              <span className="tc-ay2-ust-yazi">{liste.length + ' / ' + paketler.length + ' paket'}</span>
              <button type="button" className="tc-ay2-bag" onClick={temizle}><Simge ad="x" boyut="k" />Süzgeci temizle</button>
            </div>
          ) : null}
          {bulunamadi !== null ? (
            <p className="tc-ay2-bilgi tc-uh-bulunamadi" role="status">
              <Simge ad="alert" /><span>Paket bulunamadı ({bulunamadi}). Silinmiş, tamamlanıp kaldırılmış ya da sizin iş merkezinizin dışında olabilir.</span>
              <button type="button" className="tc-ay2-arac" aria-label="Kapat" onClick={() => bulunamadiYaz(null)}><Simge ad="x" /></button>
            </p>
          ) : null}
          <TakipTablosu
            paketler={liste} sonuclar={sonuclar} hazirlik={hz.harita} hazirlikOkundu={hz.zaman !== null} suz={takipSuz} suzYaz={takipOlaylari.suzYaz} eksikMadde={eksikMadde}
            grup={grup} grupAdi={grupAdi} yayinlar={yayinlar} tesis={tesis} sonKisiler={sonKisiler} seciliId={duzenAcik && p ? p.id : null} dar={duzenAcik && !!p}
            ac={takipOlaylari.ac} geriCekSor={takipOlaylari.geriCekSor}
            duzenler={duzenler} yeni={takipOlaylari.yeni} gonderSor={gonderSorYaz} benzerSor={takipOlaylari.benzerSor} kmDoldurSor={kmTopluYaz} kmYenileSor={kmYenileYaz}
          />
          {paketler.length && !liste.length ? (
            <div className="tc-ay2-soluk tc-ay2-bos-satir">Süzgece uyan paket yok.<button type="button" className="tc-ay2-bag" onClick={temizle}><Simge ad="x" boyut="k" />Süzgeci temizle</button></div>
          ) : null}
        </aside>
        {p ? (
          <section className="tc-ay2-duzen" aria-label="İş paketi">
            <button type="button" className="tc-ay2-geri" onClick={() => { if (tabloyaDoner) void bekleyeniYaz().then(() => git(-1)); else duzenAcikYaz(false); }}><Simge ad="back" />{tabloyaDoner ? 'Üretim tablosu' : 'İşler'}</button>
            <div className="tc-ay2-emir">
              <div>
                <span className="tc-ay2-ust-yazi">İş paketi · v{p.version || 0} {p.dirty ? '· kaydedildi (terminale gönderilmedi)' : '· terminalde'}</span>
                <h1>{p.no}<span className="tc-ay2-rev">Rev {p.rev}</span></h1>
                <p>{p.part || 'Parça adı girilmedi'} · {p.op} · {p.machine}</p>
              </div>
              <div className="tc-ay2-emir-sayilar">
                <div className="tc-uh-ilerleme" title="Tamamlanan / gereken hazırlık maddesi; listedeki sayıyla aynı">
                  <span className="tc-ay2-ust-yazi">Hazırlık</span>
                  <b>{paketHali?.hazir ?? '—'} / {paketHali?.toplam ?? '—'}</b>
                  {paketHali?.hazir != null && paketHali.toplam ? <Ilerleme deger={paketHali.hazir} en={paketHali.toplam} etiket="Hazırlık ilerlemesi" ton={paketHali.hazir < paketHali.toplam ? 'uyari' : 'tamam'} ince /> : null}
                </div>
                <div><span className="tc-ay2-ust-yazi">Hedef</span><b>{sayi(p.target || 0)}</b></div>
                <Dugme tur="ikincil" simge="eye" onClick={() => { void onizle(); }}>Operatör gözüyle</Dugme>
                <Menu etiket="Paket için diğer işlemler" ipucu="Diğer" ogeler={digerIslemler} />
                {/* Gönderim sekmesinde asıl düğme sekmenin içindedir; başlıktaki kısayol orada ikinci kez görünmez. */}
                {yayinlar && sekme !== 'pub' ? <SabitEylem etkin={duzenAcik}><Dugme tur="birincil" simge="next" onClick={() => sekmeYaz('pub')}>Terminale gönder</Dugme></SabitEylem> : null}
              </div>
            </div>
            <KmPlanBilgisi p={p} karar={kmKarari} okunamadi={kmOkunamadi} yetkisiz={kmYetkisiz} resimler={() => sekmeYaz('docs')} al={duzenler ? (r) => { void kmdenAl(r); } : undefined} />
            <ol ref={adimSeridi} className="tc-ay2-adimlar" aria-label="Hazırlık adımları">
              {SEKMELER.map((t) => {
                const hal = t.id === 'pub' ? null : sekmeHali(v, t.id);
                return (
                  <li key={t.id}>
                    <button type="button" aria-current={sekme === t.id ? 'step' : undefined} data-tamam={hal === 'tamam' ? '' : undefined} onClick={() => sekmeYaz(t.id)}>
                      {hal === null ? <Simge ad="next" boyut="k" /> : <span className="tc-ay2-adim-no" data-eksik={hal === 'eksik' ? '' : undefined} title={SEKME_HALI[hal].ad}><Simge ad={SEKME_HALI[hal].simge} boyut="k" /><span className="tc-gizli-etiket">{SEKME_HALI[hal].ad}</span></span>}{t.l}{t.id === 'steps' ? <em className="tc-ay2-rozet-ikili">{talimatN !== null ? `${String(talimatN)} talimat · ` : ''}{String(p.steps.length)} adım</em> : null}
                    </button>
                  </li>
                );
              })}
            </ol>
            <fieldset className="tc-ay2-sekme" disabled={!duzenler && sekme !== 'pub' && sekme !== 'steps'}>
              {!duzenler && sekme !== 'pub' && sekme !== 'steps' ? <p className="tc-ay2-bilgi"><Simge ad="lock" /><span>Paketi düzenleme yetkin yok; yalnız görüntülenir.</span></p> : null}
              {sekme === 'info' && seritAday ? (
                <div className="tc-ay2-benzer-serit" role="note">
                  <Simge ad="layers" />
                  <div>
                    <b>Bu paket boş. Benzer paket var:</b> {seritAday.partNo || seritAday.part} · Rev {seritAday.rev} · {seritAday.op}
                    <small>{gelecekler(benzerKopya(p, seritAday, varsayilanKopya(p, seritAday))).join(', ')}{seritAday.rev !== p.rev ? ' · revizyon farklı olduğu için resim ve kontrol planı alınmaz' : ''}</small>
                  </div>
                  <Dugme tur="birincil" simge="layers" onClick={() => benzerAcikYaz(true)}>Benzer paketten al</Dugme>
                  <Dugme tur="ikincil" onClick={() => seritGizliYaz((o) => new Set(o).add(p.id))}>Gizle</Dugme>
                </div>
              ) : null}
              {sekme === 'info' ? (
                <div className="tc-ay2-form">
                  <Alan etiket="Operasyon tipi · operatör ekranı buna göre şekillenir" genis={3}><TurSecici deger={tur} degistir={turDegistir} /></Alan>
                  {tmiKilit ? (
                    <Alan etiket="CORE iş emri" genis={3}>
                      <span className="tc-ay2-soluk">İş emri, operasyon, istasyon, adet, süreler, termin ve öncelik CORE planından gelir; burada resim, kontrol planı, adım ve kurallar hazırlanır.</span>
                    </Alan>
                  ) : null}
                  <Alan etiket="İş emri no"><input value={p.no} disabled={tmiKilit} title={kilitIpucu} onChange={(e) => S('no', e.target.value)} /></Alan>
                  <Alan etiket="Parça no"><input value={p.partNo} disabled={tmiKilit} title={kilitIpucu} onChange={(e) => S('partNo', e.target.value)} placeholder="FLN-120" /></Alan>
                  <Alan etiket="Revizyon"><input className="tc-ay2-kalin" value={p.rev} disabled={tmiKilit} title={kilitIpucu} onChange={(e) => S('rev', e.target.value.toUpperCase())} /></Alan>
                  <Alan etiket="Parça adı" genis={2}><input value={p.part} disabled={tmiKilit} title={kilitIpucu} onChange={(e) => S('part', e.target.value)} placeholder="örn. FLN-120 Flanş" /></Alan>
                  <Alan etiket="Malzeme"><input value={p.material} onChange={(e) => S('material', e.target.value)} placeholder="S355J2" /></Alan>
                  <Alan etiket="Operasyon" genis={2}><input value={p.op} disabled={tmiKilit} title={kilitIpucu} onChange={(e) => S('op', e.target.value)} /></Alan>
                  <Alan etiket="İstasyon">
                    {tmiKilit ? <input value={p.machine} disabled title={TMI_KILIT} /> : <IstasyonSecimi deger={p.machine} degistir={(m) => yama({ machine: m, mc: '' })} />}
                  </Alan>
                  <Alan etiket="Makine">
                    <select value={p.mc || ''} disabled={tmiKilit} title={kilitIpucu} onChange={(e) => S('mc', e.target.value)}>
                      <option value="">{istasyon && istasyon.mcs.length ? 'İstasyondaki makine (seçilmedi)' : 'İstasyonda makine yok'}</option>
                      {(istasyon ? istasyon.mcs : []).map((m) => <option key={m.id} value={m.id}>{m.id} · {m.name}</option>)}
                    </select>
                  </Alan>
                  <Alan etiket="Hedef adet"><input type="number" min="1" value={p.target} disabled={tmiKilit} title={kilitIpucu} onChange={(e) => S('target', +e.target.value)} /></Alan>
                  <Alan etiket="Çevrim süresi (sn)"><input type="number" min="1" value={p.cycle ?? ''} disabled={tmiKilit} title={kilitIpucu} onChange={(e) => S('cycle', +e.target.value)} /></Alan>
                  <Alan etiket="Hazırlık süresi (dk)">
                    <input type="number" min="0" value={p.setup ?? ''} disabled={tmiKilit} title={kilitIpucu} onChange={(e) => S('setup', e.target.value === '' ? null : +e.target.value)} />
                  </Alan>
                  <Alan etiket="Termin"><input value={p.due} disabled={tmiKilit} title={kilitIpucu} onChange={(e) => S('due', e.target.value)} placeholder="14:30 veya 05.10" /></Alan>
                  <Alan etiket="Öncelik" genis={2}>
                    <Bolmeli etiket="Öncelik" deger={p.priority} secenekler={[['normal', 'Normal'], ['urgent', 'Acil']]} kilitli={tmiKilit} ipucu={kilitIpucu} degistir={(k) => S('priority', k)} />
                  </Alan>
                  <Alan etiket="Operatöre not (iş açılınca ekranda görünür)" genis={3}>
                    <textarea rows={3} value={p.note} onChange={(e) => S('note', e.target.value)} placeholder="Dikkat edilecek noktalar, özel talimatlar…" />
                  </Alan>
                </div>
              ) : null}
              {sekme === 'steps' ? <TalimatVeAdimlar paket={p} d={talimat} duzenler={duzenler} yama={yama} /> : null}
              {sekme === 'docs' ? (
                <div className="tc-ay2-kurallar">
                  {/* 3688 d4 (seçenek A): pakette olan bir kartta, alınacak kaynaklar ötekinde; format rehberi katlı. */}
                  <section className="tc-ay2-kart tc-ay2-genis" aria-label="Paketteki dosyalar">
                    <div className="tc-ay2-kb"><div><b>Paketteki dosyalar</b><small>Operatörün gördüğü resim ve model</small></div></div>
                    {([['pdf', 'PDF', 'Teknik resim', pdfF], ['model', '3B', '3B model', mdlF]] as const).map(([k, kisa, ad, f]) => (
                      <div key={k} className="tc-ay2-dosya" role="group" aria-label={ad}>
                        <span className="tc-ay2-dosya-turu" data-tur={k}>{kisa}</span>
                        {f ? (
                          <>
                            <b>{f.name}</b><span>{boyutMetni(dosyaBoyu(f))}</span>{p.primary === f.name ? <span className="tc-ay2-ana-isaret">★ Ana resim</span> : null}
                            {sunucuda ? <Suspense fallback={null}><MerkezDurumu f={f} mesgul={merkezMesgul} guncelle={(g) => { void merkezdenAl(Number(g.merkez), true); }} /></Suspense> : null}
                            <button type="button" className="tc-ay2-arac" aria-label={ad + ' kaldır'} onClick={() => dosyaKaldir(k)}><Simge ad="trash" /></button>
                          </>
                        ) : <span className="tc-ay2-soluk">{MERKEZDEN_EKLENIR}</span>}
                      </div>
                    ))}
                    <div className="tc-ay2-ana-resim">
                      <span className="tc-ay2-ust-yazi">Operatör ekranında ana resim</span>
                      {p.files.length ? (
                        <Bolmeli
                          etiket="Ana resim" deger={p.primary || ''} secenekler={p.files.map((f) => [f.name, f.kind === 'pdf' ? 'PDF · ' + f.name : 'Modelden üret · ' + f.name] as const)}
                          degistir={(ad) => yama({ primary: ad, ...(ad !== p.primary ? { plan: [], kmResim: null, ...kmElle(p) } : {}) })}
                        />
                      ) : <span className="tc-ay2-soluk">Önce dosya ekle</span>}
                      {duzenler && p.files.length ? <p className="tc-ay2-soluk">Ana resmi değiştirirsen kontrol planı sıfırlanır (balonlar resme bağlıdır).</p> : null}
                    </div>
                  </section>
                  <section className="tc-ay2-kart tc-ay2-genis" aria-label="Kaynaktan ekle">
                    <div className="tc-ay2-kb">
                      <div><b>Kaynaktan ekle</b><small>Kalite Merkezi ve Çizim Merkezi · merkezde yeni revizyon yayınlanınca burada görünür</small></div>
                      {sunucuda ? <span className="tc-ay2-sag"><Dugme tur="ikincil" simge="plus" onClick={() => merkezSecYaz(true)}>Çizim Merkezi’nden ekle</Dugme></span> : null}
                    </div>
                    {kmPaket && typeof p.malzemeNo === 'number' ? (
                      <KaliteMerkeziCizimleri p={p} malzemeNo={p.malzemeNo} duzenler={duzenler} mesgul={merkezMesgul} al={(r) => { void kmdenAl(r); }} gomulu />
                    ) : null}
                    <details className="tc-ay2-rehber">
                      <summary>Hangi 3B format? STEP önerilir</summary>
                      <div className="tc-ay2-formatlar">
                        {([
                          ['STEP AP242 / AP214', 'Önerilen', 'Tam (B-rep) geometri. Çaplar, delikler, kademeler hassas okunur; teknik resim ve ölçüler üretilir. Tüm CAD\'ler verir.', 'run'],
                          ['IGES', 'Olur', 'Eski ama yaygın; yüzey tabanlı, bazen boşluklu. STEP yoksa kullan.', 'hold'],
                          ['STL', 'Sadece görüntü', 'Üçgen ağ; ölçüler yaklaşık. Görselleştirme için yeterli, ölçüm kaynağı olmamalı.', 'hold'],
                          ['SLDPRT, IPT, CATPart…', 'Desteklenmez', 'Üretici formatları kapalı; CAD\'den STEP olarak dışa aktar.', 'stop'],
                        ] as const).map(([a, b, c, t]) => <div key={a}><b>{a}</b><Cip ton={t}>{b}</Cip><p>{c}</p></div>)}
                      </div>
                    </details>
                  </section>
                  {merkezSec ? <Suspense fallback={null}><MerkezSecici sec={(b) => merkezdenAl(b.id, false)} kapat={() => merkezSecYaz(false)} malzeme={p.malzemeNo ?? null} /></Suspense> : null}
                </div>
              ) : null}
              {sekme === 'docs' ? (
                <div className="tc-ay2-plan">
                  {kontrol ? <div className="tc-ay2-plan-resim"><Suspense fallback={null}><TeknikResim kontrol={kontrol} /></Suspense></div> : (
                    <div className="tc-ay2-bos">
                      <Simge ad="upload" boyut="b" /><b>Önce bir teknik resim veya 3B model ekle</b>
                      <Dugme onClick={() => sekmeYaz('docs')}>Dokümanlar</Dugme>
                    </div>
                  )}
                  <section className="tc-ay2-kart" aria-label="Kontrol planı">
                    <div className="tc-ay2-kb">
                      <b>Kontrol planı</b><span className="tc-ay2-ust-yazi">{p.plan.length} nokta</span>
                      {olcuSec.length ? <span className="tc-ay2-sag"><Dugme tur="tehlike" simge="trash" onClick={() => olcuSil(olcuSec)}>Seçilenleri sil ({olcuSec.length})</Dugme></span> : null}
                    </div>
                    {res && (res.pins || []).length ? (
                      <div className="tc-ay2-notlar">
                        <span className="tc-ay2-ust-yazi">Operatör notları · {(res.pins || []).filter((x) => x.status !== 'done').length} açık</span>
                        {res.pins.map((x) => (
                          <div key={x.id} className="tc-ay2-not" data-durum={x.status === 'done' ? 'tamam' : undefined}>
                            <span className="tc-ay2-not-isaret">{x.status === 'done' ? '✓' : '!'}</span>
                            <div><b>{x.text}</b><small>{x.by} · {new Date(x.at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</small></div>
                            {x.status !== 'done' ? <Dugme tur="ikincil" onClick={() => { void notuCoz(x.id); }}>Çözüldü</Dugme> : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                    {p.plan.length ? (() => {
                      const nc = p.plan.filter((b) => olcumYontemi(b) === 'cmm').length;
                      const hepsiYontem = (mm: 'man' | 'cmm') => yama({ plan: p.plan.map((x) => ({ ...x, m: mm })) });
                      return (
                        <div className="tc-ay2-yontemler">
                          <span className="tc-ay2-lejant">
                            <span data-yontem="man"><i aria-hidden="true" /><b>{p.plan.length - nc}</b> elle</span>
                            <span data-yontem="cmm"><i aria-hidden="true" /><b>{nc}</b> CMM</span>
                          </span>
                          <span className="tc-ay2-soluk">Tümü:</span>
                          <Dugme tur="ikincil" disabled={kmPaket} onClick={() => hepsiYontem('man')}>Elle</Dugme>
                          <Dugme tur="ikincil" simge="cube" disabled={kmPaket} onClick={() => hepsiYontem('cmm')}>CMM</Dugme>
                        </div>
                      );
                    })() : kmPaket ? null : <p className="tc-ay2-soluk">Resimdeki önerileri onayla veya <b>◎</b> ile ölçünün yanına dokunarak nokta ekle.</p>}
                    {kmPaket ? <p className="tc-ay2-soluk">Balonlar Kalite Merkezi’nde düzenlenir; burada salt okunur. Resmi <b>Dokümanlar</b> sekmesinden Kalite Merkezi’nden al.</p> : null}
                    <div className="tc-ay2-olculer">
                      {p.plan.map((b) => {
                        const cmm = olcumYontemi(b) === 'cmm';
                        const satirYaz = (ch: Partial<PlanItem>) => yama({ plan: p.plan.map((x) => (x.id === b.id ? { ...x, ...ch } : x)) });
                        return (
                          <div key={b.id} className="tc-ay2-plan-satir">
                            <label className="tc-ay2-plan-sec" title="Toplu silmek için seç">
                              <input type="checkbox" disabled={kmPaket} checked={olcuSec.includes(b.id)} aria-label={b.nom + ' seç'} onChange={(e) => olcuSecYaz((l) => (e.target.checked ? [...l, b.id] : l.filter((x) => x !== b.id)))} />
                              <span className="tc-ay2-balon" data-cmm={cmm ? '' : undefined}>{b.id}</span>
                            </label>
                            <div><b className="tc-ay2-mono">{b.nom}</b><span>{b.tol} · {b.tool}</span></div>
                            <div className="tc-ay2-plan-ayar">
                              {nSor === b.id ? (
                                <form className="tc-ay2-satir" onSubmit={(e) => { e.preventDefault(); const n = +((e.currentTarget.elements.namedItem('n') as HTMLInputElement | null)?.value || 1) || 1; herN(b.id, n); }}>
                                  <span>Her</span><input name="n" type="number" min="1" defaultValue="10" autoFocus aria-label="Kaç parçada bir" className="tc-ay2-kisa" /><span>parçada</span>
                                  <Dugme type="submit">Tamam</Dugme>
                                  <button type="button" className="tc-ay2-arac" aria-label="Vazgeç" onClick={() => nSorYaz(null)}><Simge ad="x" /></button>
                                </form>
                              ) : p.samp && p.samp.length ? (
                                <select value="" aria-label={b.nom + ' sıklığı'} title="Numune planından gelir" onChange={(e) => { if (e.target.value === 'n') nSorYaz(b.id); else if (e.target.value === 'tab') sekmeYaz('samp'); }}>
                                  <option value="">{b.freq}</option>
                                  {tur === 'cnc' && !kmPaket ? <option value="n">Her N parçada bir…</option> : null}
                                  <option value="tab">{kmPaket ? 'Numune planını gör' : 'Numune sekmesinde düzenle'}</option>
                                </select>
                              ) : (
                                <select value={b.freq || 'İlk parça'} disabled={kmPaket} aria-label={b.nom + ' sıklığı'} onChange={(e) => { if (e.target.value === 'n') nSorYaz(b.id); else satirYaz({ freq: e.target.value }); }}>
                                  {SIKLIKLAR.map((f) => <option key={f}>{f}</option>)}
                                  {tur === 'cnc' ? <option value="n">Her N parçada bir…</option> : null}
                                </select>
                              )}
                              <button type="button" className="tc-ay2-yontem" disabled={kmPaket} data-yontem={cmm ? 'cmm' : 'man'} title="Ölçüm yöntemi: elle / CMM" onClick={() => satirYaz({ m: cmm ? 'man' : 'cmm' })}>
                                {cmm ? <><Simge ad="cube" boyut="k" />CMM</> : 'ELLE'}
                              </button>
                              <button type="button" className="tc-ay2-arac" disabled={kmPaket} title="Ölçülmeyecek: kontrol planından sil" aria-label={b.nom + ' sil'} onClick={() => olcuSil([b.id])}><Simge ad="trash" /></button>
                            </div>
                            <button type="button" className="tc-ay2-onay" disabled={kmPaket} aria-pressed={!!b.crit} title="Kritik karakteristik" onClick={() => satirYaz({ crit: !b.crit })}>KK</button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>
              ) : null}
              {sekme === 'st' ? <IstasyonDuzenleyici paket={p} yama={yama} /> : null}
              {sekme === 'rules' ? (() => {
                const kmPlan = kmParca.data ? kmNumunePlani(p, kmParca.data) : null;
                return <KuralSekmesi paket={p} yama={yama} sonuc={res ?? null} ilkParca={kmSahibi(p) ? { durum: kmOkunur && kmParca.data ? kmNumuneDurumu(p, kmPlan) : null, plan: kmPlan, duzenler, al: kmNumuneAl } : null} />;
              })() : null}
              {sekme === 'samp' ? (() => {
                const kmPlan = kmParca.data ? kmNumunePlani(p, kmParca.data) : null;
                return <NumuneSekmesi paket={p} yama={yama} km={kmSahibi(p) ? { durum: kmNumuneDurumu(p, kmPlan), plan: kmPlan, yukleniyor: kmOkunur && !kmParca.data, okunur: kmOkunur, duzenler, al: kmNumuneAl } : null} />;
              })() : null}
              {sekme === 'pub' ? (
                <div className="tc-ay2-yayin">
                  {hzSecili ? (
                    <div className="tc-ay2-kart">
                      <HazirlikListesi satirlar={hzSecili} baslik={p.no} zaman={hz.zaman} yenile={hz.yenile} cagir={null} />
                    </div>
                  ) : null}
                  {paketIsEmriId(p) !== null ? <EkHazirlikMaddeleri isEmriId={paketIsEmriId(p) ?? 0} degisti={hz.yenile} /> : null}
                  <section className="tc-ay2-kart" aria-label="Gönderim öncesi kontrol">
                    <span className="tc-ay2-ust-yazi">Gönderim öncesi kontrol</span>
                    {v.map((x, i) => (
                      <div key={i} className="tc-ay2-denetim" data-durum={x.ok ? 'tamam' : x.soft ? 'yumusak' : 'eksik'}>
                        <span>{x.ok ? <Simge ad="check" boyut="k" /> : '!'}</span>
                        <div><b>{x.l}</b><small>{x.d}</small></div>
                        {!x.ok ? <button type="button" className="tc-ay2-bag" onClick={() => sekmeYaz(x.k as Sekme)}>Düzelt</button> : null}
                      </div>
                    ))}
                    <div className="tc-ay2-gonder">
                      <div>
                        <span className="tc-ay2-ust-yazi">Hedef makine</span>
                        <b title={p.machine}>{(istasyon && istasyon.name) || p.machine}</b>
                        <small>
                          {p.status === 'draft' ? 'İlk gönderim' : 'Güncelleme · v' + ((p.version || 0) + 1)}
                          {planDisiEki(p)}
                          {beklemeEki(p)}
                        </small>
                      </div>
                      <Dugme boyut="ana" tur="ikincil" simge="eye" onClick={() => { void onizle(); }}>Önizle</Dugme>
                      {yayinlar && asilacak !== null && (p.dirty || p.status === 'draft') ? (
                        <Dugme boyut="ana" tur="ikincil" simge="alert" disabled={yayinda} onClick={() => { eksikGerekce.current = null; void yayinla(); }}>Eksikle gönder…</Dugme>
                      ) : null}
                      {yayinlar ? (
                        <Dugme
                          boyut="ana" simge="next" yukleniyor={yayinda}
                          disabled={v.some((x) => !x.ok && !x.soft) || (!p.dirty && p.status !== 'draft')}
                          onClick={() => { eksikGerekce.current = null; void yayinla(); }}
                        >
                          {p.status === 'draft' ? 'Terminale gönder' : p.dirty ? 'Güncellemeyi gönder' : 'Gönderildi'}
                        </Dugme>
                      ) : null}
                    </div>
                    <GonderimNotu v={v} />
                    {araOnaySor ? (
                      <div className="tc-ay2-denetim" data-durum="yumusak">
                        <span>!</span>
                        <div>
                          <b>Ara onay · {araOnaySor.nedenler.map((x) => x.etiket).join(' · ')}</b>
                          <small>Yeniden başlatmada ilk parça onayı istensin mi? İstenirse operatör kaliteden yeni onay almadan işi başlatamaz.</small>
                        </div>
                        {yayinlar ? (
                          <div className="tc-ay2-satir">
                            <Dugme tur="ikincil" simge="target" onClick={() => { void yenidenKarar(true); }}>İstensin</Dugme>
                            <Dugme tur="ikincil" simge="check" onClick={() => { void yenidenKarar(false); }}>İstenmesin</Dugme>
                          </div>
                        ) : null}
                      </div>
                    ) : p.fpRe ? (
                      <div className="tc-ay2-denetim" data-durum={p.fpRe.on ? 'yumusak' : 'tamam'}>
                        <span>{p.fpRe.on ? '!' : <Simge ad="check" boyut="k" />}</span>
                        <div>
                          <b>Yeniden ilk parça onayı {p.fpRe.on ? 'istendi' : 'istenmedi'}{p.fpRe.by ? ' · ' + p.fpRe.by : ''}{p.fpRe.at ? ' · ' + new Date(p.fpRe.at).toLocaleString('tr-TR') : ''}</b>
                          <small>Ara onay kararı · yeni bir değişiklikte yeniden sorulur</small>
                        </div>
                      </div>
                    ) : null}
                    {(p.history || []).length ? (
                      <details className="tc-ay2-gecmis">
                        <summary>Gönderim geçmişi · {(p.history || []).length}</summary>
                        {(p.history || []).slice().reverse().map((h, i) => (
                          <div key={i} className="tc-ay2-gecmis-satir">
                            <b>v{h.v}</b><span>Rev {h.rev}</span>
                            <span>{new Date(h.at).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                            <span>{h.by}{h.ap ? ' · onay ' + h.ap : ''}{planYokMetni(h)}{eksikleMetni(h)}</span><span>{h.st || ''}</span>
                          </div>
                        ))}
                      </details>
                    ) : null}
                  </section>
                  <section className="tc-ay2-kart" aria-label="İletim kanalları">
                    <span className="tc-ay2-ust-yazi">İletim kanalları</span>
                    <div className="tc-ay2-kanal">
                      <Simge ad="gauge" /><div><b>Bu bilgisayardaki operatör ekranları</b><small>Anında · {p.status !== 'draft' ? 'iletildi' : 'gönderilince'}</small></div>
                      <Cip ton="run">Hazır</Cip>
                    </div>
                    {klasor ? (
                      <div className="tc-ay2-kanal">
                        <Simge ad="layers" /><div><b>Ağ klasörü</b><small>{klasorAdi ?? klasor.name} · her gönderimde buraya da yazılır</small></div>
                      </div>
                    ) : null}
                    {p.status !== 'draft' && yayinlar ? <button type="button" className="tc-ay2-bag" data-ton="stop" onClick={() => geriSorYaz({ l: [p], toplu: false })}>Operatörden geri çek</button> : null}
                    {siler ? (
                      <button
                        type="button" className="tc-ay2-bag" data-ton="stop"
                        onClick={() => { if (silOnay) { silOnayYaz(false); void sil(); } else { silOnayYaz(true); setTimeout(() => silOnayYaz(false), 3000); } }}
                      >{silOnay ? 'Emin misin? Silmek için tekrar bas' : 'Paketi sil'}</button>
                    ) : null}
                  </section>
                  {res ? (
                    <section className="tc-ay2-kart" aria-label="Üretimden gelen">
                      <span className="tc-ay2-ust-yazi">Üretimden gelen</span>
                      <div className="tc-ay2-kanal">
                        <Simge ad="box" />
                        <div>
                          <b>{sayi(res.good || 0)} / {sayi(p.target)} iyi · {res.scrap || 0} hurda</b>
                          <small>Durum: {IS_DURUMLARI[res.state] ? IS_DURUMLARI[res.state].etiket : YOK} · {new Date(res.at).toLocaleTimeString('tr-TR')}</small>
                        </div>
                      </div>
                      <div className="tc-ay2-olculer tc-ay2-kisa-liste">
                        {p.plan.map((b) => {
                          const m = (res.meas || {})[b.id];
                          const d = m ? (m.ok ? 'tamam' : 'red') : undefined;
                          return (
                            <div key={b.id} className="tc-ay2-sonuc-satir">
                              <span className="tc-ay2-balon" data-durum={d}>{b.id}</span>
                              <div><b className="tc-ay2-mono">{b.nom}</b><span>{b.tol}</span></div>
                              <em data-durum={d}>{m ? m.v : YOK}</em>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ) : null}
                </div>
              ) : null}
            </fieldset>
          </section>
        ) : hazir ? (
          <section className="tc-ay2-duzen">
            <div className="tc-ay2-bos"><b>Paket yok</b>{duzenler ? <Dugme onClick={yeni}>Yeni paket</Dugme> : null}</div>
          </section>
        ) : null}
      </div>
      {gonderSor ? (
        <TopluGonderPenceresi
          paketler={gonderSor} tesis={tesis} etkiler={gondermeEtkileri} ilerleme={gonderIlerleme} kapat={() => gondermeyiKapat(true)}
          gonder={(l, o, g) => { void topluGonder(l, o, g); }} durdur={() => { gonderDur.current = true; }}
        />
      ) : null}
      <BenzerPaketPenceresi hedef={benzerAcik ? p : null} paketler={paketler} kapat={() => benzerAcikYaz(false)} uygula={(k, a) => { void benzerUygula(k, a); }} />
      <KmTopluPenceresi hedefler={kmToplu} kapat={() => { kmTopluYaz(null); cagirana(true); }} uygula={kmTopluUygula} />
      <KmYenilePenceresi hedefler={kmYenile} kapat={() => { kmYenileYaz(null); cagirana(true); }} uygula={kmYenileUygula} />
      <TopluBenzerPenceresi plan={benzerPlan} mesgul={benzerMesgul} kapat={() => { benzerPlanYaz(null); cagirana(true); }} uygula={(l) => { void topluDoldur(l); }} />
      <GeriCekPenceresi paketler={geriSor ? geriSor.l : null} sonuclar={sonuclar} mesgul={geriMesgul} kapat={() => geriSorYaz(null)} onayla={(l) => { void geriCekOnayla(l); }} />
      {gonderOnay && p ? (
        <PlanOnayPenceresi
          uyari={gonderOnay.uyari} km={gonderOnay.km} ilkParca={ilkParcaKalemleri({ pkg: p }).length > 0} kapat={() => gonderOnayYaz(null)}
          gonder={() => { gonderOnayYaz(null); void yayinla(true, gonderOnay.planYokOnayli, true); }}
          plana={() => { if (gonderOnay.uyari) tmiyeGit('plan'); else sekmeYaz('docs'); gonderOnayYaz(null); }}
        />
      ) : null}
      <EksiklePenceresi
        baslik={p ? p.no : ''} eksikler={p ? eksikSor : null} kapat={() => { eksikSorYaz(null); eksikGerekce.current = null; }}
        gonder={(g) => { if (!p) return; eksikGerekce.current = { id: p.id, g }; eksikSorYaz(null); void yayinla(); }}
      />
      {planYokSor && p ? (
        <KontrolPlaniYokPenceresi
          tur={isTuru(p)} kapat={() => planYokSorYaz(false)} gonder={() => { planYokSorYaz(false); void yayinla(false, true); }}
          plana={() => { planYokSorYaz(false); sekmeYaz('docs'); }}
        />
      ) : null}
    </div>
  );
}

// Onayın anı sunucunun damgasıdır (`planYokAt`); damga gelmemişse an yazılmaz.
function planYokMetni(h: object): string {
  const s = h as { planYok?: unknown; planYokAt?: unknown };
  if (s.planYok !== true) return '';
  const an = typeof s.planYokAt === 'number'
    ? ' ' + new Date(s.planYokAt).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  return ' · kontrol planı yok, uyarı onaylandı' + an;
}

// 4212: eksikle gönderim satırı: aşılan maddeler, gerekçe ve sunucunun damgaladığı an.
export function eksikleMetni(h: object): string {
  const s = h as { eksikle?: { m?: unknown; g?: unknown }; eksikleAt?: unknown };
  if (!s.eksikle) return '';
  const m = Array.isArray(s.eksikle.m) ? s.eksikle.m.filter((x): x is string => typeof x === 'string').join(', ') : '';
  const an = typeof s.eksikleAt === 'number'
    ? ' ' + new Date(s.eksikleAt).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  return ` · eksikle gönderildi${an}: ${m}${typeof s.eksikle.g === 'string' ? ` · gerekçe: ${s.eksikle.g}` : ''}`;
}

// 1307 b: kontrol planı olmayan talaşlı işi göndermeden önce uyarı; onay yayın geçmişine yazılır.
export function KontrolPlaniYokPenceresi({ tur = 'cnc', kapat, gonder, plana }: { tur?: OpType; kapat: () => void; gonder: () => void; plana: () => void }) {
  return (
    <Pencere
      acik kapat={kapat} baslik="Kontrol planı yok"
      alt={(
        <>
          <Dugme tur="ikincil" simge="target" onClick={plana}>Kontrol planına git</Dugme>
          <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
          <Dugme simge="next" onClick={gonder}>Uyarıyı onayla ve gönder</Dugme>
        </>
      )}
    >
      <span className="tc-ay2-ust-yazi">Terminale gönder</span>
      <p>Bu {tur === 'cnc' ? 'talaşlı işte' : `işte (${IS_TURLERI[tur].l.toLocaleLowerCase('tr')})`} kontrol noktası yok: operatör ölçü girmeden {tur === 'cnc' ? 'üretir' : 'çalışır'}, ilk parça ve numune ölçüsü istenmez.</p>
      <p>Gönderirsen uyarıyı onayladığın, adın ve zamanıyla gönderim geçmişine yazılır.</p>
    </Pencere>
  );
}

// Kart #1257: canlı planda olmayan işi operatöre gönderirken onay penceresi (neden, plana bağlantı, "Yine de gönder").
export function PlanOnayPenceresi({ uyari, km, ilkParca = false, kapat, gonder, plana }: { uyari: GonderimUyarisi | null; km: boolean; ilkParca?: boolean; kapat: () => void; gonder: () => void; plana: () => void }) {
  const baslik = uyari && km ? 'Gönderim uyarıları' : uyari ? uyari.neden : 'Kontrol planı Kalite Merkezi\'ne bağlı değil';
  return (
    <Pencere
      acik kapat={kapat} baslik={baslik}
      alt={(
        <>
          <Dugme simge={uyari ? 'gantt' : 'target'} onClick={plana}>{uyari ? 'Plana git' : 'Kontrol planına git'}</Dugme>
          <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
          <Dugme tur="ikincil" simge="next" onClick={gonder}>Yine de gönder</Dugme>
        </>
      )}
    >
      <span className="tc-ay2-ust-yazi">Terminale gönder</span>
      {uyari ? (
        <>
          {km ? <b>{uyari.neden}</b> : null}
          {uyari.taslakta ? <p>Plana git ve taslağı "Canlıya al" ile yayınla (plan canlıya alma yetkisi gerekir); iş o zaman canlı plana geçer.</p> : null}
          <p>{uyari.gorunmez ? 'Ayar açık: iş, plan canlıya alınana kadar Üretim Terminali\'nde görünmez ve başlatılamaz.' : 'İş operatöre düşer ve plansız başlatılabilir. Plan sırası ve süreleri bu işi içermez.'}</p>
        </>
      ) : null}
      {km ? (
        <>
          {uyari ? <b>Kontrol planı Kalite Merkezi'ne bağlı değil</b> : null}
          <p>Ölçüler Kalite Merkezi balonlarına bağlı değil: operatör numune gönderince numune Kalite Merkezi'ne açılmaz, kalitenin listesinde görünmez. Resmi planı Kalite Merkezi'nden alın.</p>
          {ilkParca ? <p>{KM_BAGSIZ_ILK_PARCA_UYARISI}</p> : null}
        </>
      ) : null}
    </Pencere>
  );
}

// 4471: gönder düğmesi kapalıyken neden ve Uyarır satırıyla gidecek eksikler düğmenin altında yazar (Üretim kuralları "Gönderirken").
function GonderimNotu({ v }: { v: ReturnType<typeof paketDenetimi> }) {
  const durdurulan = durdurulanMaddeler(v);
  const uyarilacak = uyarilacakMaddeler(v);
  if (durdurulan) return <p className="tc-ay2-gonder-not" data-ton="hata" role="status"><Simge ad="alert" boyut="k" />{gonderilemezMetni(durdurulan)} · Üretim kuralları&apos;nda bu satır Durdurur.</p>;
  if (uyarilacak.length > 0) return <p className="tc-ay2-gonder-not" data-ton="uyari" role="status"><Simge ad="alert" boyut="k" />Uyarıyla gider, eksik: {uyarilacak.join(', ')} · Hazırlık listesinde &quot;Uyarıyla gönderildi&quot; süzgecinde görünür.</p>;
  return null;
}
