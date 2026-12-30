import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useAnlik } from './anlik.ts';
import { ImlecIpucu, useImlecIzi } from './ImlecIpucu.tsx';
import { useParmaklaSurukle } from './dokunma.ts';
import { Link, useInRouterContext } from 'react-router-dom';
import { Dugme, GitBaglantisi, Rozet, Simge, Tablo, useIzgaraListesi, useTelefon, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { EmirYonu } from '../ayarlar/alanlar.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import type { TasimaGorunumu } from './iyimser.ts';
import type { Hareket } from './yazma-sirasi.ts';
import { isSatirlari } from './is-gorunumu.ts';
import { istasyonSiralari, istasyonSirasiniKaldir, istasyonaBirak, komsuIs, rotayaUyar, type BirakmaYeri } from './istasyon-sirasi.ts';
import { ATAMA_OKUNAMADI, PlanSirasiBakis, type AsamayaTasima, type BakisSurukleme, type IstasyonTasimasi, type SiraHedefi } from './PlanSirasiBakis.tsx';
import { SIRA_ASAMA_ADI, SIRA_BAKISLARI, SIRA_KIPLERI, TERCIH_ANAHTARI, islerEmreGore, tercihCoz, type PlanKisisi, type SiraBakisi, type SiraKipi, type SiraTercihi } from './plan-sirasi-bakis.ts';
import { EMIR_SAYFASI, uretimEmriKimligi, useHazirlik } from './hazirlik.ts';
import { kisaGecikme } from './gecikme-kuyrugu.ts';
import { malzemeKisaNotu, malzemeNotu, type EmirMalzemeleri } from './malzeme.ts';
import { SUREN_TASIMA, cikarilma, plansizAdi, sureYaz, type EmirDurumu, type KokpitEmri, type KokpitModeli } from './kurallar.ts';
import { kalanBoyYaz, useKalanBoy } from './kalan-boy.ts';
import { AdimNedeni } from './AdimNedeni.tsx';
import { kaynaksizYazisi, useAdimNedenleri } from './adim-nedenleri.ts';
import { KAYNAK_ADI, adimSatirlari, kaynakBaslangici, type AdimSatiri } from './plan-sirasi-adim.ts';
import {
  YON_YAZISI, basaAl, elleSira, emirBaslangici, elleSirayiKaldir, emirTasi, kartTasi, planYonuYazisi, satirYonu, secimEmirleri, secimKartlari, secimOzeti,
  ortadanKisalt, siraDegeri, birakYazisi, siraKomutu, siraSatirlari, siraliKartlar, takvimMetni, yonKomutlari, type EmirBilgisi, type SiraIstegi, type SiraSatiri, type TakvimIsareti,
} from './plan-sirasi.ts';
import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import type { TaslakYazici } from './taslak.ts';
import type { SiraKarti } from './yerlestirme.ts';
import { CIKARILAMAZ, CIKAR_NOTU } from './plandan-cikar.ts';
import { YayinIsaretleri } from './yayin.ts';
import './plan-sirasi.css';

// Taşımadan sonra sıra taslak durulup bu kadar beklenince bildirilir; izleme en çok IZ_SURESI_MS sürer (bayat planda dizme uzun sürer).
const IZ_BEKLEME_MS = 300;
const IZ_SURESI_MS = 60_000;
const SIRA_ANAHTARI = 'coremes.kokpit-plan-sirasi';

// Plan sırası listesi (4211, karar 1 A, 2 a): Kokpit'in Emirler görünümünde sipariş ve emir satırları. Her satır ayrı seçilir (seçim çubuğu:
// Yerleştir, Baştan kur, Yön, Sırada başa al); her satırın yönü görünür; sıra tutamakla sürüklenir, klavyede ve telefonda ↑ ↓ ya da sıra no ile
// değişir. Sıra kesindir (termin ve öncelik kuralının önüne geçer); hemen taslağa yazılır, sonucu alttaki şeritte yazar, Geri al ile döner.
export interface PlanSirasiOzellikleri {
  c: PlanlamaCalismasi;
  m: Pick<KokpitModeli, 'isler' | 'tezgahlar' | 'acik' | 'simdi'> & Partial<Pick<KokpitModeli, 'bas' | 'bugun' | 'durus' | 'emirler'>>;
  kartlar: readonly SiraKarti[];
  // 4361: emrin sütun bilgileri (tür, ana emir, malzeme, sipariş adedi, proje); yoksa yalnız plandaki ürün adı.
  bilgiler?: ReadonlyMap<string, EmirBilgisi>;
  // Emrin malzeme satırları: malzemesi eksik emrin durumunun yanında işaret çizilir.
  malzeme?: EmirMalzemeleri['satirlar'];
  // Süzgeç ya da arama açıkken liste daralır; sıra yalnız bütün listede değişir.
  // Kokpit süzgecinde ya da aramada görünen kartlar; süzgeç yoksa null. kartlar her zaman bütün planın kartlarıdır: sıra bütün listeye göre yazılır.
  gorunenKartlar?: ReadonlySet<string> | null;
  zaman: (t: number) => string;
  taslak: TaslakYazici | null;
  // Planı yazamayan kişide liste salt okunur: seçim ve sıra değişmez.
  yazabilir: boolean;
  mesgul: boolean;
  secim: ReadonlySet<string>;
  secimYaz: (s: ReadonlySet<string>) => void;
  // Seçili plansız emirleri verilen yönle yerleştirir; plan yoksa null.
  yerlestir: ((emirler: readonly string[], yon: 'ileri' | 'geri') => void) | null;
  // Baştan kur penceresini seçimle açar (kartlar: bütün kartı seçili olanlar, emirler: tek tek seçilenler); plan yoksa null.
  bastanKur: ((kartlar: readonly string[], emirler: readonly string[]) => void) | null;
  // 5388: seçili emirleri plandan çıkarır; emirler: çıkarılabilenler (başlamamış işi olan, içerideki). Plan yoksa null.
  cikar?: { emirler: ReadonlySet<string>; yap: (emirler: readonly string[]) => void } | null;
  bildir: (ileti: string) => void;
  // 4288: adımın kaynağını değiştirir (tahtadaki taşımanın aynısı: önizler, emri geç bırakıyorsa sorar, taslağa yazar); yazamayan kişide null.
  tasi?: ((isId: string, kaynak: string, baslangic: number) => void) | null;
  // 4288: Planda böl panelini verilen parça sayısıyla açar; yazamayan kişide null.
  bolAc?: ((isId: string, parca: number) => void) | null;
  // 4288: Planda böl paneli açıkken adımı ve seçilen parça sayısı; seçici paneldeki sayıyı "taslak" diye gösterir.
  bolAcik?: { isId: string; parca: number } | null;
  // 4568: tam sayfa (Kokpit Gantt'ı gizler, liste sayfayla kayar); verilmezse düğme yok.
  tam?: boolean;
  tamSec?: ((tam: boolean) => void) | null;
  // 4662: bakış ve kip Kokpit'in tek seçicisinden gelir; verilince listenin kendi başlığı, katlaması ve seçicisi çizilmez.
  bakis?: SiraBakisi;
  // 4766: Makine ve kişi bakışının kişileri; makine ataması okunamadıysa üstte yazar.
  kisiler?: readonly PlanKisisi[];
  atamaOkunamadi?: boolean;
  kip?: SiraKipi;
  // Okla bekletilen taşıma dışındaki görünüm: art arda basış tek komut olur ve ona göre kurulur; verilmezse c ve m.
  taban?: TasimaGorunumu & { c: PlanlamaCalismasi };
  // Taşımanın şeridi (sonuç, bekleme, ret); varsa alttaki şeridin yerine geçer.
  serit?: ReactNode;
  // Başkasının değişikliği seçim bekliyor: taşıma kapalıdır, nedenini şerit yazar.
  kapali?: boolean;
  okBasili?: () => boolean;
  // Arama ya da süzgeç hiç emir bırakmazsa yazının yanındaki düğme.
  suzgeciTemizle?: (() => void) | null;
  // Siparişler bakışında listelenmeyen siparişsiz emirlere geçiş (Emirler bakışı).
  emirlereGec?: (() => void) | null;
  // Canlıya al penceresinde basılan iş: satırı ya da kartı görünür yere gelir ve çerçevelenir. Her basış yeni nesnedir.
  gosterilen?: GosterilenIs | null;
}
export interface GosterilenIs { emir: string; no: string; isId: string | null }

const TON: Record<EmirDurumu, RozetTonu> = { gec: 'hata', risk: 'uyari', plansiz: 'uyari', iyi: 'tamam' };
const durumYazisi = (s: Pick<SiraSatiri, 'durum' | 'gecikme' | 'emirler'>): string => (s.durum === 'gec' ? (s.gecikme !== null && s.gecikme > 0 ? `${sureYaz(s.gecikme)} geç` : 'Geç')
  : s.durum === 'risk' ? 'Riskli' : s.durum === 'plansiz' ? plansizAdi(cikarilma(s.emirler)) : 'Zamanında');
// Hücrede yalnız en büyük birim ("4 gün geç"): rozet dar sütuna sığar; tam süre ipucunda ve CSV'de.
const kisaDurum = (s: Pick<SiraSatiri, 'durum' | 'gecikme' | 'emirler'>): string => (s.durum === 'gec' && s.gecikme !== null && s.gecikme > 0 ? kisaGecikme(s.gecikme) : durumYazisi(s));

const turAdi = (t: string | null): string => (t === null ? '' : (EMIR_TURU_ADLARI as Record<string, string>)[t] ?? t);

// Kendi kaydırılan listede (tablo, kanban sütunu) satır listenin ortasına gelir, sayfa yalnız liste ekranın dışındaysa oynar; telefonda
// liste sayfayla kaydığı için kartın başı yapışık satırın altına oturur.
function gorunurYap(el: HTMLElement, kok: HTMLElement | null): void {
  let kap = el.parentElement;
  while (kap !== null && kap !== kok && !(kap.scrollHeight > kap.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(kap).overflowY))) kap = kap.parentElement;
  if (kap === null || kap === kok) { el.scrollIntoView?.({ block: el.offsetHeight > window.innerHeight / 3 ? 'start' : 'nearest', inline: 'nearest' }); return; }
  const k = kap.getBoundingClientRect(), r = el.getBoundingClientRect();
  kap.scrollTop += r.top - k.top - (kap.clientHeight - r.height) / 2;
  const y = el.getBoundingClientRect();
  if (y.top < 0 || y.bottom > window.innerHeight) el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
}
type Tutulan = SiraHedefi;
// Emir satırının sürükleme hedefi: çok emirli kartın alt satırında emir dolu (kartının içinde yer değiştirir), öteki satırlarda null.
const hedefOf = (s: SiraSatiri): SiraHedefi => ({ anahtar: s.anahtar, kart: s.kart, emir: s.alt ? s.emirler[0]!.id : null, sira: s.sira });
const BAKIS_SIMGE: Readonly<Record<SiraBakisi, 'list' | 'box' | 'cpu' | 'layers'>> = { emir: 'list', siparis: 'box', istasyon: 'layers', kaynak: 'cpu' };
const KIP_SIMGE: Readonly<Record<SiraKipi, 'grid' | 'kanban'>> = { tablo: 'grid', kanban: 'kanban' };
type Birak = { anahtar: string; once: boolean };

export function PlanSirasi({ c, m, kartlar, bilgiler, malzeme, gorunenKartlar = null, zaman, taslak, yazabilir, mesgul, secim, secimYaz, yerlestir, bastanKur, suzgeciTemizle = null, cikar = null, bildir, tasi = null, bolAc = null, bolAcik = null, tam = false, tamSec = null, bakis, kip, kisiler, atamaOkunamadi = false, taban, serit = null, kapali = false, okBasili, emirlereGec = null, gosterilen = null }: PlanSirasiOzellikleri) {
  useImlecIzi();
  const elle = useMemo(() => elleSira(c), [c]);
  const telefon = useTelefon();
  const sk = useMemo(() => siraliKartlar(kartlar, m.isler, elle), [kartlar, m.isler, elle]);
  const satirlar = useMemo(() => siraSatirlari(sk, m.isler, bilgiler).filter((x) => gorunenKartlar === null || gorunenKartlar.has(x.kart)), [sk, m.isler, bilgiler, gorunenKartlar]);
  const tumSatirSayisi = useMemo(() => siraSatirlari(sk, m.isler).length, [sk, m.isler]);
  const emirSayisi = useMemo(() => new Set(satirlar.flatMap((x) => x.emirler.map((e) => e.id))).size, [satirlar]);
  const P = useMemo(() => sk.filter((s) => s.planli), [sk]);
  const [tutulan, setTutulan] = useState<Tutulan | null>(null);
  const [birak, birakSon, setBirak] = useAnlik<Birak>();
  const [menu, setMenu] = useState<'yerlestir' | 'yon' | null>(null);
  const [siraNo, setSiraNo] = useState<{ anahtar: string; kart: string; deger: string } | null>(null);
  const yaziyor = useRef(false);
  // 4233 D2: liste varsayılan katlıdır (Gantt'a yer kalır); kişinin son seçimi saklanır. Seçim sürerken açık kalır.
  const [acik0, setAcik0] = useState<boolean>(() => { try { return localStorage.getItem(SIRA_ANAHTARI) === 'acik'; } catch { return false; } });
  const acSec = (a: boolean): void => { setAcik0(a); try { localStorage.setItem(SIRA_ANAHTARI, a ? 'acik' : 'kapali'); } catch { /* saklanamazsa yalnız bu oturumda */ } };
  const siraKapali = !yazabilir || taslak === null || kapali || c.plan === null;
  // Sütun sıralaması açıkken sıra değişmez; aşağıda ızgaradan sonra eklenir (hücreler çizimde okur).
  let siraNedeni = c.plan === null ? 'Henüz plan yok; önce planı kurun.' : null;
  let tasinabilir = !siraKapali;
  const disaridan = bakis !== undefined && kip !== undefined;
  const acik = disaridan || acik0 || secim.size > 0 || tam;
  // 4568: bakış (Emirler, Siparişler, İstasyonlar) ve kip (Tablo, Kanban); bu tarayıcıda hatırlanır.
  const [tercih0, setTercih] = useState<SiraTercihi>(() => { try { return tercihCoz(localStorage.getItem(TERCIH_ANAHTARI)); } catch { return tercihCoz(null); } });
  const tercih: SiraTercihi = disaridan ? { bakis, kip } : tercih0;
  const tercihSec = (y: Partial<SiraTercihi>): void => { const t = { ...tercih0, ...y }; setTercih(t); try { localStorage.setItem(TERCIH_ANAHTARI, JSON.stringify(t)); } catch { /* yalnız bu oturumda */ } };
  const emirTablosu = tercih.bakis === 'emir' && tercih.kip === 'tablo';
  const isler = useMemo(() => (emirTablosu ? [] : isSatirlari({ ...m, bas: m.bas ?? 0 }, gorunenKartlar === null ? kartlar : kartlar.filter((k) => gorunenKartlar.has(k.kok)))), [emirTablosu, m, kartlar, gorunenKartlar]);
  const islerEmre = useMemo(() => islerEmreGore(isler), [isler]);
  // Tam sayfa Esc ile kapanır (açık menü ya da sıra no yazımı önce kapanır).
  useEffect(() => {
    if (!tam || !tamSec) return undefined;
    const tus = (ev: globalThis.KeyboardEvent): void => { if (ev.key === 'Escape' && !ev.defaultPrevented && menu === null && siraNo === null) tamSec(false); };
    window.addEventListener('keydown', tus);
    return () => { window.removeEventListener('keydown', tus); };
  }, [tam, tamSec, menu, siraNo]);

  // Okla ve telefondaki düğmelerle art arda taşıma tek komuttur: komut, bekleyen taşıma sayılmadan kurulur.
  const tIsler = taban?.m.isler ?? m.isler, tC = taban?.c ?? c;
  const skTaban = useMemo(() => (tIsler === m.isler && tC === c ? sk : siraliKartlar(kartlar, tIsler, elleSira(tC))), [tIsler, tC, m.isler, c, sk, kartlar]);
  const odakta = useRef<string | null>(null);
  const uygulaSira = (x: SiraIstegi | null, ad: string, emirler: readonly string[], kart?: string): void => {
    if (x === null || !tasinabilir) return;
    void taslak?.tasi({ komut: siraKomutu(x), ad, emirler, kart });
  };
  const bekletSira = (x: SiraIstegi | null, ad: string, emirler: readonly string[], anahtar: string): void => {
    if (!tasinabilir) return;
    odakta.current = anahtar;
    const l: Hareket[] = x === null ? [] : [{ komut: siraKomutu(x), ad, emirler, kart: anahtar }];
    taslak?.beklet(`sira:${anahtar}`, l, okBasili);
  };
  // Kart yeni yerine geçince tarayıcı odağı bırakır; ok tuşu aynı kartta sürsün.
  useLayoutEffect(() => {
    const k = odakta.current;
    if (k === null || (document.activeElement !== null && document.activeElement !== document.body)) return;
    const y = [...(kok.current?.querySelectorAll<HTMLElement>('[data-kanban-kart], tr[data-ps-satir], tr[data-satir]') ?? [])].find((x) => [x.dataset['kanbanKart'], x.dataset['psSatir'], x.dataset['satir']].includes(k));
    (y?.matches('tr') ? y.querySelector<HTMLElement>('.tc-pyq-ps-tut') : y)?.focus({ preventScroll: true });
  });
  const kartKonumu = (kart: string): number => P.findIndex((s) => s.k.kok === kart);
  const kartinPlanlilari = (kart: string): string[] => (P.find((s) => s.k.kok === kart)?.emirler ?? []).filter((e) => emirBaslangici(e, m.isler) !== null).map((e) => e.id);
  const emirKonumu = (kart: string, emir: string): number => kartinPlanlilari(kart).indexOf(emir);
  const kartAdi = (kart: string): string => { const s = P.find((y) => y.k.kok === kart); return s?.k.siparis?.no ?? s?.emirler[0]?.no ?? kart; };
  const kartEmirleri = (kart: string): string[] => (P.find((s) => s.k.kok === kart)?.emirler ?? []).map((e) => e.id);
  // okla: basılan satırın anahtarı (bekletilir); yoksa taşıma hemen yazılır.
  const kartaTasi = (kart: string, hedef: number, okla?: string): void => {
    if (okla === undefined) { uygulaSira(kartTasi(sk, m.isler, kart, hedef), kartAdi(kart), kartEmirleri(kart), kart); return; }
    const yerinde = skTaban !== sk && skTaban.filter((s) => s.planli).findIndex((s) => s.k.kok === kart) === hedef;
    bekletSira(yerinde ? null : kartTasi(skTaban, tIsler, kart, hedef), kartAdi(kart), kartEmirleri(kart), okla);
  };
  const emreTasi = (kart: string, emir: string, hedef: number, okla?: string): void => {
    const no = P.find((s) => s.k.kok === kart)?.emirler.find((e) => e.id === emir)?.no ?? emir;
    if (okla === undefined) uygulaSira(emirTasi(sk, m.isler, emir, hedef), no, [emir], kart); else bekletSira(emirTasi(skTaban, tIsler, emir, hedef), no, [emir], okla);
  };
  // 4361 b: emir satırı siparişinin içinde bir sıra kayar; siparişin ilk (son) emri yukarı (aşağı) giderse bütün sipariş bir sıra kayar.
  // Süzgeç açıkken adım görünen komşuya göredir: kişi neyin önüne geçtiğini görür, görünmeyenlerin kendi aralarındaki sırası değişmez.
  let gorunenSatirlar: readonly SiraSatiri[] = satirlar;
  const emirKomsusu = (h: SiraHedefi, adim: -1 | 1): number | null => {
    if (h.emir === null) return null;
    const l = gorunenSatirlar.filter((x) => x.kart === h.kart && x.sira !== null).map((x) => x.emirler[0]!.id), i = l.indexOf(h.emir), y = i < 0 ? undefined : l[i + adim];
    return y === undefined ? null : emirKonumu(h.kart, y);
  };
  const kartKomsusu = (h: SiraHedefi, adim: -1 | 1): number | null => {
    const l = [...new Set(gorunenSatirlar.filter((x) => x.sira !== null).map((x) => x.kart))], i = l.indexOf(h.kart), y = i < 0 ? undefined : l[i + adim];
    return y === undefined ? null : kartKonumu(y);
  };
  const kaydirH = (h: SiraHedefi, adim: -1 | 1): void => {
    if (h.sira === null) return;
    const e = emirKomsusu(h, adim);
    if (h.emir !== null && e !== null) { emreTasi(h.kart, h.emir, e, h.anahtar); return; }
    const k = kartKomsusu(h, adim);
    // Uçtaki kartta ok, yerini elle sıra olarak kesinleştirir; süzgeçliyken görünen uç gerçek uç olmayabilir, bir şey yapılmaz.
    if (k !== null) kartaTasi(h.kart, k, h.anahtar);
    else if (gorunenSatirlar.length === tumSatirSayisi) kartaTasi(h.kart, Math.max(0, Math.min(P.length - 1, kartKonumu(h.kart) + adim)), h.anahtar);
  };
  const kaydir = (s: SiraSatiri, adim: -1 | 1): void => { kaydirH(hedefOf(s), adim); };
  const tuslaH = (ev: KeyboardEvent, h: SiraHedefi): void => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    ev.preventDefault(); kaydirH(h, ev.key === 'ArrowUp' ? -1 : 1);
  };
  const tusla = (ev: KeyboardEvent, s: SiraSatiri): void => { tuslaH(ev, hedefOf(s)); };

  // Sürükle-bırak: kart satırı kartlar arasında, emir satırı yalnız kendi kartının emirleri arasında bırakılır.
  // 4361 b: sipariş satırı yok; emir satırı kendi siparişinin içinde yer değiştirir, başka siparişin satırına bırakılınca bütün siparişi taşır.
  // 4662 D2: aynı kural kanbanlarda ve sipariş tablosunda da geçer (hedef satırın kartı ve varsa emri).
  const uygunMu = (h: SiraHedefi): boolean => tutulan !== null && tutulan.sira !== null && h.sira !== null;
  const icinde = (t: Tutulan, h: SiraHedefi): boolean => t.emir !== null && h.emir !== null && h.kart === t.kart;
  const ustundeH = (h0: SiraHedefi, once: boolean, kardesler: readonly SiraHedefi[] = []): boolean => {
    if (!uygunMu(h0)) { setBirak(null); return false; }
    // Başka siparişin emirleri arasına girilmez: çizgi, tutulanın gerçekten geçeceği yerdedir (siparişin ilk emrinin üstü, son emrinin altı).
    const ayni = icinde(tutulan!, h0) || h0.kart === tutulan!.kart ? [] : kardesler.filter((x) => x.kart === h0.kart && x.sira !== null), h = (once ? ayni[0] : ayni.at(-1)) ?? h0;
    if (birakSon.current?.anahtar !== h.anahtar || birakSon.current.once !== once) setBirak({ anahtar: h.anahtar, once });
    return true;
  };
  const ustunde = (ev: DragEvent, s: SiraSatiri): void => {
    const r = ((ev.target as Element).closest?.('tr[data-satir]') ?? ev.currentTarget).getBoundingClientRect();
    if (ustundeH(hedefOf(s), ev.clientY < r.top + r.height / 2, gorunenSatirlar.map(hedefOf))) ev.preventDefault();
  };
  const birakildiH = (h: SiraHedefi): void => {
    const t = tutulan, b = birakSon.current;
    setTutulan(null); setBirak(null);
    if (t === null || b === null || !uygunMu(h)) return;
    if (!icinde(t, h)) {
      if (t.kart === h.kart) return;
      const i = kartKonumu(t.kart), k = kartKonumu(h.kart);
      if (i < 0 || k < 0) return;
      let j = b.once ? k : k + 1; if (i < j) j -= 1;
      kartaTasi(t.kart, j);
    } else if (t.emir !== null && h.emir !== null) {
      const i = emirKonumu(t.kart, t.emir), k = emirKonumu(h.kart, h.emir);
      if (i < 0 || k < 0) return;
      let j = b.once ? k : k + 1; if (i < j) j -= 1;
      emreTasi(t.kart, t.emir, j);
    }
  };
  const birakildi = (ev: DragEvent, s: SiraSatiri): void => { ev.preventDefault(); birakildiH(hedefOf(s)); };
  const [bakisHedefleri, setBakisHedefleri] = useState<ReadonlyMap<string, SiraHedefi>>(new Map());
  const birakIpucu = ((): string | null => {
    if (tutulan === null || birak === null) return null;
    const hs = satirlar.find((x) => x.anahtar === birak.anahtar);
    const hedef = hs ? hedefOf(hs) : bakisHedefleri.get(birak.anahtar);
    if (!hedef || hedef.anahtar === tutulan.anahtar) return null;
    const yer = (i: number, h: number): number => { const j = birak.once ? h : h + 1; return i < j ? j - 1 : j; };
    if (icinde(tutulan, hedef)) return `Siparişin içinde ${String(yer(emirKonumu(tutulan.kart, tutulan.emir!), emirKonumu(hedef.kart, hedef.emir!)) + 1)}. sıraya geçer`;
    return hedef.kart === tutulan.kart ? null : birakYazisi(sk, tutulan.kart, yer(kartKonumu(tutulan.kart), kartKonumu(hedef.kart)));
  })();
  // Kanban ve sipariş tablosu sürüklemeyi bu nesneyle yapar; sıra değişemezken null (tutamak çizilmez).
  const surukleme = (): BakisSurukleme | null => (tasinabilir ? {
    tutulan: tutulan?.anahtar ?? null, birak,
    hedefler: setBakisHedefleri,
    basla: (h) => { setTutulan(h); },
    bitir: () => { setTutulan(null); setBirak(null); },
    ustunde: ustundeH,
    disari: () => { setBirak(null); },
    birakildi: birakildiH,
    tus: tuslaH,
  } : null);

  const secKapa = (a: string): void => { const y = new Set(secim); if (y.has(a)) y.delete(a); else y.add(a); secimYaz(y); };
  const seciliEmirler = secimEmirleri(satirlar, secim);
  const seciliPlansiz = seciliEmirler.filter((e) => e.durum === 'plansiz');
  const seciliCikan = seciliEmirler.filter((e) => cikar?.emirler.has(e.id) === true).map((e) => e.id);
  const yonYaz = async (emirler: readonly { id: string; termin: number | null }[], yon: EmirYonu): Promise<void> => {
    if (taslak === null || yaziyor.current) return;
    const { komutlar, terminsiz } = yonKomutlari(c, emirler, yon);
    if (komutlar.length === 0) { bildir(terminsiz > 0 ? 'Termini olmayan emre Geri verilemez.' : 'Yön zaten bu.'); return; }
    yaziyor.current = true;
    let yazilan = 0;
    try {
      for (const [i, k] of komutlar.entries()) { if (!(await taslak.yaz(k, i === komutlar.length - 1))) break; yazilan++; }
    } finally { yaziyor.current = false; }
    if (yazilan > 0) bildir(`${String(yazilan)} emrin yönü ${YON_YAZISI[yon].toLocaleLowerCase('tr-TR')} oldu${terminsiz > 0 ? `; termini olmayan ${String(terminsiz)} emir ileri kaldı` : ''}. Geri al ile alınır.`);
  };
  // 4662 D3, 4818: İstasyonlar ile Makine ve kişi bakışında iş elle sıraya konur: saat kilitlenmez, hemen taslağa yazılır. Kuyruk plandaki
  // bütün işlerden kurulur; Kokpit süzgeci bu yüzden engel değildir. Taslak yokken ya da yazamayan kişide kapalı.
  const adimEmri = useMemo(() => new Map(kartlar.flatMap((k) => k.emirler.flatMap((e) => e.adimlar.map((a) => [a.id, { e, adaylar: a.adaylar }] as const)))), [kartlar]);
  const tumEmirler = useMemo(() => m.emirler ?? kartlar.flatMap((k) => k.emirler), [m.emirler, kartlar]);
  const elleSiralar = useMemo(() => istasyonSiralari(c), [c]);
  const kaynakKodu = (id: string): string => m.tezgahlar.find((t) => t.id === id)?.kod ?? id;
  const isYazisi = (isId: string): string => { const e = adimEmri.get(isId)?.e; return e ? `${e.no} ${String(e.adimlar.findIndex((a) => a.id === isId) + 1)}. adımı` : isId; };
  const istasyonaKoy = (isId: string, yer: BirakmaYeri, okla = false): void => {
    const x = istasyonaBirak(okla ? tIsler : m.isler, okla ? istasyonSiralari(tC) : elleSiralar, isId, yer);
    if (okla) {
      odakta.current = isId;
      taslak?.beklet(`is:${isId}`, x === null || x === 'sirada' ? [] : [{ komut: x.komut, ad: isYazisi(isId), yer, kart: isId }], okBasili);
      return;
    }
    if (x === null) return;
    if (x === 'sirada') { bildir('İş elle sırada zaten bu yerde; hazır olunca başlar.'); return; }
    void taslak?.tasi({ komut: x.komut, ad: isYazisi(isId), yer, kart: isId });
  };
  const istasyonTasima: IstasyonTasimasi | null = siraKapali ? null : {
    adaylar: (isId) => adimEmri.get(isId)?.adaylar ?? [],
    birak: istasyonaKoy,
    uyar: (isId, yer) => rotayaUyar(m.isler, tumEmirler, isId, yer),
    komsu: (isId, adim) => komsuIs(m.isler, isId, adim),
    makineyeTasi: (isId, tezgah) => {
      const a = adimEmri.get(isId), baslangic = a ? kaynakBaslangici(m, a.e, isId, tezgah) : null;
      if (baslangic !== null) istasyonaKoy(isId, { tezgah, komsu: null, baslangic });
    },
    kaldir: (tezgahlar) => {
      const x = istasyonSirasiniKaldir(m.isler, elleSiralar, tezgahlar);
      if (x === null) return;
      void taslak?.tasi({ komut: x.komut, ad: `${tezgahlar.map(kaynakKodu).join(', ')} elle sırası` });
    },
  };
  // Emir kanbanında Plansız ile Sırada arası: plansız emir ilk boş yere yerleşir, başlamamış emir plandan çıkar. Öteki aşamalar sahadan gelir.
  const asamaya: AsamayaTasima = {
    olmaz: (emir, nereden, nereye) => {
      if (nereden === 'plansiz' && nereye === 'sirada') return yerlestir ? null : 'Henüz plan yok; önce planı kurun.';
      // Çıkarılabilir kümesinde bir adımı başlamış emir de vardır (menü kalanını çıkarır); sürükleme yalnız Sırada'dan çıkarır.
      if (nereye === 'plansiz') return nereden === 'sirada' && cikar?.emirler.has(emir) ? null : 'İşi başlamış emir plandan çıkmaz.';
      if (nereye === 'sirada') return 'İşi başlamış emir Sırada\'ya dönmez.';
      return `${SIRA_ASAMA_ADI[nereye]} aşaması sahadan gelir; sürükleyerek geçilmez.`;
    },
    birak: (emir, nereye) => { if (nereye === 'sirada') yerlestir?.([emir], 'ileri'); else cikar?.yap([emir]); },
  };
  const kartSecimi = [...secimKartlari(satirlar, secim)];
  const bastanKurIstegi = (): void => {
    if (!bastanKur) return;
    const tamKartlar = satirlar.filter((s) => !s.alt && secim.has(s.anahtar)).map((s) => s.kart);
    const tam = new Set(tamKartlar);
    bastanKur(tamKartlar, satirlar.filter((s) => s.alt && secim.has(s.anahtar) && !tam.has(s.kart)).map((s) => s.emirler[0]!.id));
  };

  // 4288: liste ortak Tablo'dur. Sürükle-bırak satır olaylarıyla değil listenin kabıyla yakalanır (Tablo satıra olay vermez); satırın
  // durum, alt satır, seçim ve bırakma işaretleri Tablo'nun satırına (tr[data-satir]) yazılır.
  const liste = useRef<HTMLDivElement>(null);
  // 4662: tek seçicili Kokpit'te liste pencerenin kalanını doldurur; yalnız tablo gövdesi ya da kanban sütunu kayar, sayfa kaymaz.
  const kok = useRef<HTMLElement>(null);
  useParmaklaSurukle(kok);
  const bos = satirlar.length === 0;
  // Arama ya da süzgeç hiç emir bırakmasa da bölüm durur: nedenini ve temizleme düğmesini, taşımanın şeridini gösterir.
  const gizli = bos && gorunenKartlar === null && serit === null;
  useKalanBoy(kok, disaridan && !gizli);
  const yayinEmirleri = useContext(YayinIsaretleri);
  const satirHaritasi = useMemo(() => new Map(satirlar.map((x) => [x.anahtar, x])), [satirlar]);
  const satirOf = (ev: DragEvent): SiraSatiri | null => {
    const tr = (ev.target as Element).closest?.('tr[data-satir]');
    return tr ? satirHaritasi.get(tr.getAttribute('data-satir') ?? '') ?? null : null;
  };
  // Satır ve kart ortak tablonun ya da kanbanın kendi anahtarıyla bulunur; listede yoksa (süzgeç, seçili istasyon) nedeni yazılır.
  const gosterilenBul = (g: GosterilenIs): HTMLElement | null => {
    const kart = satirlar.find((x) => x.emirler.some((e) => e.id === g.emir))?.kart, isler0 = islerEmre.get(g.emir) ?? [];
    const adaylar = tercih.bakis === 'siparis' ? [`s:${kart ?? ''}`] : tercih.bakis === 'emir' ? [`e:${g.emir}`, `k:${kart ?? ''}`]
      : g.isId !== null ? [g.isId] : isler0.map((x) => x.anahtar);
    for (const k of adaylar) { const el = kok.current?.querySelector<HTMLElement>(`tr[data-satir="${CSS.escape(k)}"], [data-kart="${CSS.escape(k)}"]`); if (el) return el; }
    return null;
  };
  const gosterilenRef = useRef(gosterilenBul);
  gosterilenRef.current = gosterilenBul;
  useLayoutEffect(() => {
    const el = gosterilen === null ? null : gosterilenBul(gosterilen);
    for (const x of kok.current?.querySelectorAll('[data-gosterilen]') ?? []) if (x !== el) x.removeAttribute('data-gosterilen');
    el?.setAttribute('data-gosterilen', '');
  });
  // Aynı basışta pencere ince satıra iner ve bilgi kartı açılır, listenin boyu değişir: yerleşim oturunca kaydırılır.
  useEffect(() => {
    if (gosterilen === null) return undefined;
    const cerceve = requestAnimationFrame(() => {
      const el = gosterilenRef.current(gosterilen);
      const siparissiz = tercih.bakis === 'siparis' && satirlar.some((x) => x.siparis === null && x.emirler.some((e) => e.id === gosterilen.emir));
      if (el === null) bildir(siparissiz ? `${gosterilen.no} siparişe bağlı değil; Emirler görünümünde durur.` : `${gosterilen.no} bu listede görünmüyor; aramayı ve süzgeci temizleyin ya da Gantt'a geçin.`);
      else { if (disaridan) kalanBoyYaz(kok.current); gorunurYap(el, kok.current); }
    });
    return () => { cancelAnimationFrame(cerceve); };
  }, [gosterilen]);
  useLayoutEffect(() => {
    const kap = liste.current;
    if (!kap) return;
    for (const tr of kap.querySelectorAll<HTMLTableRowElement>(':scope > .tc-tablo-kap > table > tbody > tr[data-satir]')) {
      const x = satirHaritasi.get(tr.getAttribute('data-satir') ?? '');
      if (!x) continue;
      const ozellik: Record<string, string | undefined> = {
        'data-ps-satir': x.anahtar, 'data-d': x.durum, 'data-alt': x.alt ? '' : undefined, 'data-parti': x.alt && x.bilgi.anaEmir !== null ? '' : undefined,
        'data-ps-secili': secim.has(x.anahtar) ? '' : undefined,
        'data-yayin': yayinEmirleri !== null && x.emirler.some((e) => yayinEmirleri.has(e.id)) ? '' : undefined,
        'data-tutulan': tutulan?.anahtar === x.anahtar ? '' : undefined,
        'data-birak': birak?.anahtar === x.anahtar ? (birak.once ? 'once' : 'sonra') : undefined,
      };
      for (const [k, v] of Object.entries(ozellik)) { if (v === undefined) tr.removeAttribute(k); else tr.setAttribute(k, v); }
    }
  });
  const planYon = planYonuYazisi(c);
  const sutunlar0: Sutun<SiraSatiri>[] = [
    { anahtar: 'tut', baslik: '', csv: false, kartta: false, sabit: 'sol', hucre: (s) => {
      if (!(tasinabilir && s.sira !== null)) return <span aria-hidden="true" />;
      return (
        <button
          type="button" className="tc-pyq-ps-tut" draggable aria-label={`${s.no} sırasını değiştir (yukarı ve aşağı ok)`} title="Sürükleyin ya da ↑ ↓"
          onDragStart={(ev) => { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', s.anahtar); setTutulan(hedefOf(s)); }}
          onDragEnd={() => { setTutulan(null); setBirak(null); }}
          onKeyDown={(ev) => { tusla(ev, s); }}
        ><Simge ad="sort" boyut="k" /></button>
      );
    } },
    ...(yazabilir ? [{ anahtar: 'sec', baslik: '', csv: false as const, kartRozet: true, sabit: 'sol' as const, hucre: (s: SiraSatiri) => {
      return <label className="tc-pyq-ps-kutu-yer"><input type="checkbox" className="tc-pyq-ps-kutu" checked={secim.has(s.anahtar)} aria-label={`${s.no} seç`} onChange={() => { secKapa(s.anahtar); }} /></label>;
    } }] : []),
    // Planlamacının okuma sırası (4385 a): hangi iş, ne, kaç adet, ne zaman ve gecikiyor mu, nerede ya da kimde; bağlam (sipariş, proje) sonra; Yön çoğu emirde değişmez, en sonda.
    { anahtar: 'emir', sirala: true, baslik: 'Sıra ve emir', sabit: 'sol', csv: (s) => `${s.sira ?? '-'} ${s.no}`, hucre: (s) => (
      <span className="tc-pyq-ps-emir">
        <span className="tc-pyq-ps-no">{siraHucresi(s)}{s.elle && s.sira !== null && <span className="tc-pyq-ps-elle" title="Elle sırada: termin ve öncelikten önce gelir"><Simge ad="pin" boyut="k" /></span>}</span>
        <span className="tc-pyq-ps-ad"><b className="tc-pyq-mono" title={s.no}>{ortadanKisalt(s.no)}</b></span>
        {s.bilgi.takvim && <TakvimCipi t={s.bilgi.takvim} no={s.no} emirId={uretimEmriKimligi(s.emirler[0]!.id)} />}
      </span>
    ) },
    { anahtar: 'malzeme', sirala: true, baslik: 'Malzeme', kartta: true, kartTamSatir: true, csv: (s) => [s.bilgi.kod, s.bilgi.ad].filter(Boolean).join(' '), hucre: (s) => (s.bilgi.kod === null && s.bilgi.ad === null ? null : (
      <span className="tc-pyq-ps-ad" title={[s.bilgi.kod, s.bilgi.ad].filter(Boolean).join(' ')}>{s.bilgi.kod !== null && <b className="tc-pyq-mono">{s.bilgi.kod}</b>}{s.bilgi.ad !== null && <small>{s.bilgi.ad}</small>}</span>
    )) },
    { anahtar: 'adet', sirala: true, baslik: 'Adet', hizala: 'sag', kartta: true, csv: (s) => (s.adet === null ? '' : String(s.adet)), hucre: (s) => (s.adet === null ? null : s.adet.toLocaleString('tr-TR')) },
    { anahtar: 'termin', sirala: true, baslik: 'Termin', kirilmaz: true, kartta: true, csv: (s) => (s.termin === null ? '' : zaman(s.termin)), hucre: (s) => (s.termin === null ? 'yok' : zaman(s.termin)) },
    { anahtar: 'durum', sirala: true, baslik: 'Durum', csv: (s) => durumYazisi(s), hucre: (s) => {
      const satir = s.emirler.map((e) => malzeme?.[e.id]).find((x) => malzemeNotu(x) !== null);
      const not = malzemeNotu(satir);
      const kisa = malzemeKisaNotu(satir);
      return (
        <span className="tc-pyq-ps-durum">
          <span title={durumYazisi(s)}><Rozet ton={TON[s.durum]} gorunum="cizgi">{kisaDurum(s)}</Rozet></span>
          {not !== null && <span className="tc-pyq-ps-malzeme" role="img" aria-label={not} title={not}><Simge ad={kisa === 'termini yok' ? 'calendar' : 'box'} boyut="k" /><span>{kisa}</span></span>}
        </span>
      );
    } },
    { anahtar: 'bitis', sirala: true, baslik: 'Plan bitiş', kirilmaz: true, kartta: true, csv: (s) => (s.bitis === null ? '' : zaman(s.bitis)), hucre: (s) => (s.bitis === null ? '—' : zaman(s.bitis)) },
    { anahtar: 'kaynak', sirala: true, baslik: 'Makine / kişi', kartta: true, kartTamSatir: true,
      csv: (s) => { const a = siradakiAdim(s); return a === null ? '' : kaynakMetni(a); }, hucre: (s) => {
        const a = siradakiAdim(s);
        if (a === null) return null;
        return <KaynakSecici a={a} cok={s.emirler[0]!.adimlar.length > 1} sec={tasi ? (k) => { kaynakSec(m, s.emirler[0]!, a, k, kaynakTasi); } : null} kilitli={taslak === null || kapali} />;
      } },
    { anahtar: 'siparis', sirala: true, baslik: 'Sipariş', bossaGizle: true, kartta: true, csv: (s) => s.siparis?.no ?? '', hucre: (s) => (s.siparis === null || (s.siparis.no === null && s.siparis.musteri === null) ? null : (
      <span className="tc-pyq-ps-ad"><b className="tc-pyq-mono">{s.siparis.no ?? '—'}</b>{s.siparis.musteri !== null && <small title={s.siparis.musteri}>{s.siparis.musteri}</small>}</span>
    )) },
    { anahtar: 'proje', sirala: true, baslik: 'Proje', bossaGizle: true, kartta: true, csv: (s) => s.bilgi.proje?.kod ?? '', hucre: (s) => (s.bilgi.proje === null ? null : <span className="tc-pyq-mono" title={s.bilgi.proje.ad}>{s.bilgi.proje.kod}</span>) },
    { anahtar: 'sipAdet', sirala: true, baslik: 'Sipariş adedi', bossaGizle: true, hizala: 'sag', kartta: true, csv: (s) => s.bilgi.siparisAdedi ?? '', hucre: (s) => (s.bilgi.siparisAdedi === null ? null : Number(s.bilgi.siparisAdedi).toLocaleString('tr-TR')) },
    { anahtar: 'ana', sirala: true, baslik: 'Ana emir', bossaGizle: true, kartta: true, csv: (s) => s.bilgi.anaEmir ?? '', hucre: (s) => (s.bilgi.anaEmir === null ? null : <span className="tc-pyq-mono tc-pyq-ps-ana" title={`Partinin bağlı olduğu ana üretim emri: ${s.bilgi.anaEmir}`}>{ortadanKisalt(s.bilgi.anaEmir)}</span>) },
    { anahtar: 'tur', sirala: true, baslik: 'Tür', kartta: true, csv: (s) => turAdi(s.bilgi.tur), hucre: (s) => turAdi(s.bilgi.tur) },
    { anahtar: 'yon', sirala: true, baslik: 'Yön', kartta: true, csv: (s) => satirYonu(c, s.emirler), hucre: (s) => {
      const yon = satirYonu(c, s.emirler), terminVar = s.emirler.some((e) => e.termin !== null);
      return (
        <select className="tc-pyq-ps-yon" value={yon} aria-label={`${s.no} yönü`} disabled={!yazabilir || taslak === null || mesgul} data-ayri={yon !== 'plan' ? '' : undefined}
          onChange={(ev) => { const y = ev.target.value; if (y === 'plan' || y === 'ileri' || y === 'geri') void yonYaz(s.emirler, y); }}>
          {yon === 'karisik' && <option value="karisik" disabled>Karışık</option>}
          <option value="plan">{`Plan gibi (${planYon})`}</option>
          <option value="ileri">İleri</option>
          <option value="geri" disabled={!terminVar}>{terminVar ? 'Geri' : 'Geri (termin yok)'}</option>
        </select>
      );
    } },
    { anahtar: 'oklar', baslik: '', csv: false, sabit: 'sag', hucre: (s) => {
      if (!(tasinabilir && s.sira !== null)) return <span aria-hidden="true" />;
      const ucta = (adim: -1 | 1): boolean => emirKomsusu(hedefOf(s), adim) === null && kartKomsusu(hedefOf(s), adim) === null;
      const ilkMi = ucta(-1), sonMu = ucta(1);
      return (
        <span className="tc-pyq-ps-oklar">
          <button type="button" className="tc-pyq-simge-dugme" aria-label={`${s.no} bir sıra yukarı`} disabled={ilkMi} onClick={() => { kaydir(s, -1); }}><Simge ad="up" boyut="k" /></button>
          <button type="button" className="tc-pyq-simge-dugme" aria-label={`${s.no} bir sıra aşağı`} disabled={sonMu} onClick={() => { kaydir(s, 1); }}><Simge ad="down" boyut="k" /></button>
        </span>
      );
    } },
  ];
  // 4361 b: geniş ekranda Yön, Proje, Malzeme başta; telefonda kayıt kartının başlığı emir olsun diye emir sütunu öne alınır.
  const sutunlar = telefon ? [...sutunlar0.filter((x) => x.anahtar === 'tut' || x.anahtar === 'sec' || x.anahtar === 'emir'), ...sutunlar0.filter((x) => !['tut', 'sec', 'emir'].includes(x.anahtar))] : sutunlar0;
  // 4361 D3: ortak tablo ızgarası (sütun gizle, sırala, genişlik, sütun süzgeci, CSV). Süzgeç ve sıralama yaprak satırlara uygulanır;
  // sıralama açıkken elle sıra değişmez (satırlar plan sırasında durmaz).
  const izgara = useIzgaraListesi({
    anahtar: 'kokpit-plan-sirasi', sutunlar, satirlar, degerListesi: true,
    siraDegeri: { emir: siraDegeri, termin: (s) => s.termin, bitis: (s) => s.bitis, adet: (s) => s.adet, sipAdet: (s) => (s.bilgi.siparisAdedi === null ? null : Number(s.bilgi.siparisAdedi)) },
  });
  // 4361 b: sipariş kırılımı yok; liste emir ve parti satırlarıdır, sipariş bir sütundur.
  const gorunen = izgara.satirlar;
  gorunenSatirlar = emirTablosu ? gorunen : tercih.bakis === 'siparis' ? satirlar.filter((x) => x.siparis !== null) : satirlar;
  if (emirTablosu && izgara.siralama !== null) {
    tasinabilir = false;
    siraNedeni ??= 'Sütun sıralaması açıkken elle sıra değişmez; sıralamayı kaldırınca sürükleyebilirsiniz.';
  }
  // Sıra no hücresi: elle sıraya basınca yazılır (yalnız sipariş satırında).
  const siraHucresi = (s: SiraSatiri): ReactNode => {
    const surulur = tasinabilir && s.sira !== null;
    if (siraNo?.anahtar === s.anahtar) {
      return (
        <input
          type="number" min={1} max={P.length} value={siraNo.deger} aria-label={`${s.no} sıra no`} autoFocus
          onChange={(ev) => { setSiraNo({ anahtar: s.anahtar, kart: s.kart, deger: ev.target.value }); }}
          onBlur={() => { setSiraNo(null); }}
          onKeyDown={(ev) => {
            if (ev.key === 'Escape') setSiraNo(null);
            if (ev.key !== 'Enter') return;
            const n = Number(siraNo.deger); setSiraNo(null);
            if (Number.isInteger(n) && n >= 1) kartaTasi(s.kart, n - 1);
          }}
        />
      );
    }
    if (s.sira === null) return <span title="Plansız emir sıraya girmez; önce yerleştirin">—</span>;
    // 4361 b: sıra no siparişin sırasıdır (emir satırında noktadan önceki kısım); yazılınca bütün sipariş o sıraya geçer.
    if (surulur) return <button type="button" className="tc-pyq-ps-no-dugme" title="Siparişin sıra no'sunu yazın" aria-label={`${s.no} sıra no ${s.sira}; değiştir`} onClick={() => { setSiraNo({ anahtar: s.anahtar, kart: s.kart, deger: (s.sira ?? '').split('.')[0] ?? '' }); }}>{s.sira}</button>;
    return <span>{s.sira}</span>;
  };
  // Adımları açılan satır: tek emirli sipariş satırı ve çok emirli siparişin emir satırları.
  const emirOf = (s: SiraSatiri): KokpitEmri | null => (s.emirler.length === 1 && s.emirler[0]!.adimlar.length > 0 ? s.emirler[0]! : null);

  // 4361 D4: emir satırındaki Makine / kişi, emrin sıradaki (bitmemiş, fason olmayan) adımının kaynağıdır; öbür adımlar satır açılınca.
  const siradakiAdim = (s: SiraSatiri): AdimSatiri | null => {
    if (s.emirler.length !== 1) return null;
    return adimSatirlari(m, s.emirler[0]!, yazabilir).find((a) => a.durum !== 'bitti' && a.tur !== 'fason') ?? null;
  };

  // 4288 (Arayüz bicim 1): kaynak değişince emrin ilk adım saati, dolayısıyla sırası değişebilir; satır gözden kaçmasın diye yeni yeri
  // bildirilir, liste satıra kayar ve satır kısa süre vurgulanır. İzleme bildirimle ya da süresi dolunca biter.
  const izlenen = useRef<{ anahtar: string; sira: string | null; no: string; t: number } | null>(null);
  const kaynakTasi = (isId: string, kaynak: string, baslangic: number): void => {
    const x = satirlar.find((y) => emirOf(y)?.adimlar.some((a) => a.id === isId) === true);
    izlenen.current = x ? { anahtar: x.anahtar, sira: x.sira, no: x.no, t: Date.now() } : null;
    tasi?.(isId, kaynak, baslangic);
  };
  // Taslağa yazma ve ardından gelen dizme sırayı birkaç kez değiştirebilir: taslak durulunca (mesgul bitince) bir kez bildirilir.
  const harita = useRef(satirHaritasi);
  harita.current = satirHaritasi;
  const izSaati = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (izSaati.current !== null) clearTimeout(izSaati.current); }, []);
  useEffect(() => {
    if (izSaati.current !== null) { clearTimeout(izSaati.current); izSaati.current = null; }
    const z = izlenen.current;
    if (!z || mesgul) return;
    if (Date.now() - z.t > IZ_SURESI_MS) { izlenen.current = null; return; }
    if (satirHaritasi.get(z.anahtar)?.sira === z.sira) return;
    izSaati.current = setTimeout(() => {
      izSaati.current = null;
      const x = harita.current.get(z.anahtar);
      if (izlenen.current !== z || !x || x.sira === z.sira) return;
      izlenen.current = null;
      bildir(`${z.no} ${z.sira ?? '—'}. sıradan ${x.sira ?? '—'}. sıraya geçti.`);
      const kap = liste.current?.querySelector<HTMLElement>(':scope > .tc-tablo-kap') ?? null;
      const tr = [...(kap?.querySelectorAll<HTMLElement>('tr[data-ps-satir]') ?? [])].find((y) => y.getAttribute('data-ps-satir') === z.anahtar);
      if (!kap || !tr) return;
      // Satır, yapışkan başlığın hemen altına gelir; açık adım tablosu altında görünür kalır.
      kap.scrollTop += tr.getBoundingClientRect().top - kap.getBoundingClientRect().top - (kap.querySelector('thead')?.getBoundingClientRect().height ?? 0);
      tr.setAttribute('data-vurgu', '');
      setTimeout(() => { tr.removeAttribute('data-vurgu'); }, 2400);
    }, IZ_BEKLEME_MS);
  }, [satirHaritasi, mesgul, bildir]);

  // 4662: tablo kipinde ipucu ve "Elle sırayı kaldır" tablonun kendi araç satırına girer (ayrı başlık satırı kalmaz).
  const ipucuYazisi = <small>{tercih.bakis === 'kaynak' ? `${istasyonTasima ? (telefon ? 'İşi Taşı menüsüyle taşıyın.' : 'İşi sürükleyin ya da Taşı menüsünü kullanın; boş makineye ve kişiye de bırakılır. Verdiğiniz sıra kalır, saat plana göre kayar.') : 'Kuyruklar plan başlangıcına göre.'}${atamaOkunamadi ? ` ${ATAMA_OKUNAMADI}` : ''}` : tercih.bakis === 'istasyon' ? (istasyonTasima ? `${telefon ? 'İşi Taşı menüsüyle' : 'İşi sürükleyin (klavyede ↑ ↓) ya da Taşı menüsüyle'} taşıyın: verdiğiniz sıra kalır, saat plana göre kayar; başka makineye bırakınca makinesi de kalır. Başlamış, sabit ve fason iş taşınmaz.` : 'İstasyon kuyrukları plan başlangıcına göre.') : tercih.kip === 'kanban' ? `${tasinabilir ? (telefon ? 'Sırayı Tablo\'da ↑ ↓ ile değiştirin; aşama sahadan gelir.' : `Kartı sürükleyin (klavyede ↑ ↓).${tercih.bakis === 'emir' ? ' Plansız\'dan Sırada\'ya bırakınca plana girer, geri bırakınca plandan çıkar.' : ''} Üretim, fason ve bitiş sahadan gelir.`) : siraNedeni ?? (yazabilir ? 'Aşama sahadan gelir.' : 'Aşama sahadan gelir; sırayı yalnız planı yazabilen kişi değiştirir.')}${tercih.bakis === 'emir' && yazabilir ? ' Karta basınca emir seçilir.' : ''}` : siraNedeni ?? (yazabilir ? `${telefon ? '↑ ↓ ile taşıyın.' : tercih.bakis === 'siparis' ? 'Siparişi tutamakla sürükleyin ya da ↑ ↓.' : 'Tutamakla sürükleyin ya da ↑ ↓.'} Elle sıra termin ve öncelikten önce gelir; taslağa girer, Geri al ile döner.` : 'Planı yalnız yazabilen kişi değiştirir.')}</small>;
  const kaldirDugmesi = yazabilir && elle.length > 0 ? (
          <button type="button" className="tc-pyq-kucuk" disabled={!tasinabilir} onClick={() => { uygulaSira(elleSirayiKaldir(sk, m.isler), 'Elle sıra', []); }}>Elle sırayı kaldır</button>
  ) : null;
  const siparissizSayisi = tercih.bakis === 'siparis' ? satirlar.filter((x) => x.siparis === null).reduce((t, x) => t + x.emirler.length, 0) : 0;
  const secimAcik = secim.size > 0 && yazabilir;
  if (gizli) return null;
  return (
    <section className="tc-pyq-ps" ref={kok} aria-label="Plan sırası" data-ps-dolu={disaridan ? '' : undefined} data-ps-arac-ust={emirTablosu && disaridan ? '' : undefined} data-ps-tam={tam ? '' : undefined} data-ps-bakis={tercih.bakis} data-ps-kip={tercih.kip}>
      {!disaridan && <header className="tc-pyq-ps-ust">
        <h3>
          <button type="button" className="tc-pyq-ps-ac" aria-expanded={acik} aria-controls={acik ? 'tc-pyq-ps-icerik' : undefined} disabled={acik && !acik0} onClick={() => { acSec(!acik0); }}>
            <Simge ad="chev-right" boyut="k" /><Simge ad="list" boyut="k" />Plan sırası<small>{`${String(emirSayisi)} emir${elle.length > 0 ? ` · ${String(elle.length)} elle` : ''}`}</small>
          </button>
        </h3>
        {acik && (
          <span className="tc-pyq-ps-denetim">
            <span className="tc-pyq-seg tc-pyq-ps-bakis" role="group" aria-label="Plan sırası bakışı">
              {SIRA_BAKISLARI.map(([k, ad]) => (
                <button type="button" key={k} data-ps-bakis={k} aria-pressed={tercih.bakis === k} title={k === 'emir' ? 'Üretim emirleri' : undefined} onClick={() => { tercihSec({ bakis: k }); }}><Simge ad={BAKIS_SIMGE[k]} boyut="k" /><span>{ad}</span></button>
              ))}
            </span>
            <span className="tc-pyq-seg tc-pyq-ps-kip" role="group" aria-label="Plan sırası kipi">
              {SIRA_KIPLERI.map(([k, ad]) => (
                <button type="button" key={k} data-ps-kip={k} aria-pressed={tercih.kip === k} onClick={() => { tercihSec({ kip: k }); }}><Simge ad={KIP_SIMGE[k]} boyut="k" /><span>{ad}</span></button>
              ))}
            </span>
            {tamSec && (
              <button type="button" className="tc-pyq-kucuk tc-pyq-ps-tam" data-ps-tam="" aria-pressed={tam} title={tam ? 'Plan sırasını küçült (Esc)' : 'Plan sırasını tam sayfada aç'} onClick={() => { tamSec(!tam); }}>
                <Simge ad={tam ? 'fit' : 'expand'} boyut="k" /><span>{tam ? 'Küçült' : 'Tam sayfa'}</span>
              </button>
            )}
          </span>
        )}
      </header>}
      {acik && (<div className="tc-pyq-ps-icerik" id="tc-pyq-ps-icerik">
      {birakIpucu !== null && <ImlecIpucu>{birakIpucu}</ImlecIpucu>}
      {bos && (
        <p className="tc-pyq-ps-bos" role="status">Arama ya da süzgeçle eşleşen {tercih.bakis === 'siparis' ? 'sipariş' : 'emir'} yok.
          {suzgeciTemizle && <button type="button" className="tc-pyq-kucuk" onClick={suzgeciTemizle}><Simge ad="x" boyut="k" />Aramayı ve süzgeci temizle</button>}
        </p>
      )}
      {!emirTablosu && !bos && (
        <PlanSirasiBakis bakis={tercih.bakis} kip={tercih.kip} m={m} sk={sk} satirlar={satirlar} isler={isler} islerEmre={islerEmre} zaman={zaman}
          secim={secim} secKapa={yazabilir ? secKapa : null} malzeme={malzeme}
          siparisTasi={tasinabilir ? (kart, komsu) => { kartaTasi(kart, kartKonumu(komsu)); } : null} asamaya={asamaya} surukleme={surukleme()} istasyonTasima={istasyonTasima} elleSiralar={elleSiralar} kisiler={kisiler} bilgiler={bilgiler} />
      )}
      {emirTablosu && !bos && <div className="tc-pyq-ps-liste" ref={liste} onDragOver={(ev) => { const x = satirOf(ev); if (x) ustunde(ev, x); }} onDrop={(ev) => { const x = satirOf(ev); if (x) birakildi(ev, x); }}>
        <Tablo etiket="Plan sırası" kip="kayit" sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(s) => s.anahtar}
          siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
          arac={{ gorunum: izgara.gorunum, csv: { ad: 'kokpit-plan-sirasi', satirlar: gorunen } }}
          bosMesaj="Sütun süzgeciyle eşleşen emir yok" bosEylem={izgara.suzuluyor ? <Dugme simge="x" onClick={izgara.suzgeciTemizle}>Süzgeci temizle</Dugme> : undefined}
          ayrinti={(s) => (emirOf(s) === null ? null : <AdimTablosu e={emirOf(s)!} m={m} zaman={zaman} yazabilir={yazabilir} kilitli={taslak === null || kapali} tasi={tasi ? kaynakTasi : null} bolAc={bolAc} bolAcik={bolAcik} />)} />
      </div>}
      {/* Yeri sabit alt şerit: taşımanın sonucu, seçim ya da yol tarifi. Üstteki liste ve tahta bu şerit değişince kaymaz. */}
      {serit}
      {(serit === null || secimAcik) && <div className="tc-pyq-ps-serit" data-ps-serit={secimAcik ? 'secim' : 'bilgi'}>
        {secimAcik && (
          <div className="tc-pyq-ps-secim" role="toolbar" aria-label="Seçilenler">
            <b>{secimOzeti(satirlar, secim)}</b>
            <div className="tc-pyq-ps-secim-dugmeler">
            <span className="tc-pyq-ps-menu-yer">
              <button type="button" className="tc-pyq-kucuk" data-ps-yerlestir="" aria-expanded={menu === 'yerlestir'} disabled={!yerlestir || seciliPlansiz.length === 0 || mesgul}
                title={seciliPlansiz.length === 0 ? 'Seçimde planda yeri olmayan emir yok' : `${String(seciliPlansiz.length)} plansız emir yerleşir`} onClick={() => { setMenu(menu === 'yerlestir' ? null : 'yerlestir'); }}>
                <Simge ad="play" boyut="k" />Yerleştir<Simge ad="down" boyut="k" />
              </button>
              {menu === 'yerlestir' && yerlestir && (
                <span className="tc-pyq-ps-menu" role="menu" aria-label="Yerleştir">
                  <button type="button" role="menuitem" onClick={() => { setMenu(null); yerlestir(seciliPlansiz.map((e) => e.id), 'ileri'); }}>İleri<small>İlk boş saat</small></button>
                  <button type="button" role="menuitem" disabled={seciliPlansiz.every((e) => e.termin === null)} onClick={() => { setMenu(null); yerlestir(seciliPlansiz.map((e) => e.id), 'geri'); }}>
                    Geri<small>{seciliPlansiz.every((e) => e.termin === null) ? 'Termini yok' : 'Termine yetişecek en geç saat'}</small>
                  </button>
                </span>
              )}
            </span>
            <button type="button" className="tc-pyq-kucuk" data-ps-bastan="" disabled={!bastanKur || mesgul} onClick={bastanKurIstegi}><Simge ad="rotate" boyut="k" />Baştan kur</button>
            <span className="tc-pyq-ps-menu-yer">
              <button type="button" className="tc-pyq-kucuk" data-ps-yon="" aria-expanded={menu === 'yon'} disabled={taslak === null || mesgul} onClick={() => { setMenu(menu === 'yon' ? null : 'yon'); }}>Yön<Simge ad="down" boyut="k" /></button>
              {menu === 'yon' && (
                <span className="tc-pyq-ps-menu" role="menu" aria-label="Seçilenlerin yönü">
                  {(['plan', 'ileri', 'geri'] as const).map((y) => (
                    <button type="button" key={y} role="menuitem" disabled={y === 'geri' && seciliEmirler.every((e) => e.termin === null)} onClick={() => { setMenu(null); void yonYaz(seciliEmirler, y); }}>
                      {y === 'plan' ? `Plan gibi (${planYon})` : YON_YAZISI[y]}<small>{y === 'geri' ? 'Termine yetişecek en geç saat' : y === 'ileri' ? 'İlk boş saat' : 'Tüm planın yönü'}</small>
                    </button>
                  ))}
                </span>
              )}
            </span>
            <button type="button" className="tc-pyq-kucuk" data-ps-cikar="" disabled={!cikar || seciliCikan.length === 0 || mesgul} title={seciliCikan.length === 0 ? CIKARILAMAZ : CIKAR_NOTU}
              onClick={() => { setMenu(null); cikar?.yap(seciliCikan); secimYaz(new Set()); }}><Simge ad="minus" boyut="k" />Plandan çıkar</button>
            <button type="button" className="tc-pyq-kucuk" data-ps-basa="" disabled={!tasinabilir} title={siraNedeni ?? undefined}
              onClick={() => { uygulaSira(basaAl(sk, m.isler, new Set(kartSecimi)), kartSecimi.length === 1 ? kartAdi(kartSecimi[0]!) : `${String(kartSecimi.length)} sipariş`, kartSecimi.flatMap(kartEmirleri)); }}>Sırada başa al</button>
            <button type="button" className="tc-pyq-kucuk" onClick={() => { setMenu(null); secimYaz(new Set()); }}>Seçimi bırak</button>
            </div>
          </div>
        )}
        {!secimAcik && (
          <>
            {siraNedeni !== null ? <small data-ps-neden="">{siraNedeni}</small> : ipucuYazisi}
            {siparissizSayisi > 0 && (
              <span className="tc-pyq-ps-siparissiz">
                {`${String(siparissizSayisi)} siparişsiz emir burada görünmez.`}
                {emirlereGec && <button type="button" className="tc-pyq-kucuk" onClick={emirlereGec}>Emirler&apos;de aç</button>}
              </span>
            )}
            {kaldirDugmesi}
          </>
        )}
      </div>}
      </div>)}
    </section>
  );
}

// 4288: açılan emrin adımları. Kaynak sütunu istasyon makineliyse makine, insanlıysa kişi seçicisidir; seçim tahtadaki taşımadır (o kaynakta
// öncülden sonraki ilk boşluk, adım orada kilitlenir; önizleme emri geç bırakıyorsa sorulur; taslağa girer, Geri al ile döner). Parça sütunu
// adımın kaç parçaya bölüneceğidir: seçilince Planda böl paneli o sayıda eşit parçayla açılır, etkisi orada görülür.
interface AdimTablosuOzellikleri {
  e: KokpitEmri;
  m: Pick<KokpitModeli, 'isler' | 'tezgahlar' | 'acik' | 'simdi'>;
  zaman: (t: number) => string;
  yazabilir: boolean;
  // Taslak yokken ya da komut sürerken seçiciler geçici kapalıdır (neden yazılmaz).
  kilitli: boolean;
  tasi: ((isId: string, kaynak: string, baslangic: number) => void) | null;
  bolAc: ((isId: string, parca: number) => void) | null;
  bolAcik: { isId: string; parca: number } | null;
}
const ADIM_DURUMU: Readonly<Record<AdimSatiri['durum'], [string, RozetTonu]>> = {
  plansiz: ['Plansız', 'uyari'], bekliyor: ['Planlı', 'bilgi'], basladi: ['Başladı', 'bilgi'], bitti: ['Bitti', 'tamam'],
};
function AdimTablosu({ e, m, zaman, yazabilir, kilitli, tasi, bolAc, bolAcik }: AdimTablosuOzellikleri) {
  const l = adimSatirlari(m, e, yazabilir);
  const sutunlar: Sutun<AdimSatiri>[] = [
    { anahtar: 'adim', baslik: 'Adım', hucre: (a) => <span className="tc-pyq-ps-adim"><b>{a.no}. {a.ad}</b>{a.istasyon && <small>{a.istasyon}</small>}</span> },
    { anahtar: 'kaynak', baslik: 'Makine / kişi', kartta: true, kartTamSatir: true, csv: kaynakMetni, hucre: (a) => (
      <KaynakSecici a={a} cok={false} sec={tasi ? (k) => { kaynakSec(m, e, a, k, tasi); } : null} kilitli={kilitli} />
    ) },
    { anahtar: 'parca', baslik: 'Parça', kartta: true, kartTamSatir: true, csv: (a) => a.parca, hucre: (a) => {
      if (a.tur === 'fason' || a.tur === 'yok') return null;
      const taslakta = bolAcik?.isId === a.id ? bolAcik.parca : null;
      return (
      <select className="tc-pyq-ps-parca" value={String(taslakta ?? a.parca)} data-taslak={taslakta !== null ? '' : undefined} aria-label={`${a.no}. adım kaç parça`} disabled={a.bolNedeni !== null || !bolAc || kilitli} title={a.bolNedeni ?? 'Adım bu kadar parçaya bölünür; her parça ayrı kaynakta'}
        onChange={(ev) => { bolAc?.(a.id, Number(ev.target.value)); }}>
        {Array.from({ length: Math.max(a.enCokParca, a.parca, taslakta ?? 1) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{`${n === 1 ? 'Bölünmez' : `${String(n)} parça`}${n === taslakta ? ' (taslak)' : ''}`}</option>)}
      </select>
      );
    } },
    { anahtar: 'plan', baslik: 'Plan', kirilmaz: true, kartta: true, csv: (a) => (a.S === null ? '' : `${zaman(a.S)} - ${zaman(a.C ?? a.S)}`), hucre: (a) => (a.S === null ? null : `${zaman(a.S)} – ${zaman(a.C ?? a.S)}`) },
    { anahtar: 'durum', baslik: 'Durum', csv: (a) => ADIM_DURUMU[a.durum][0], hucre: (a) => <Rozet ton={ADIM_DURUMU[a.durum][1]} gorunum="cizgi">{ADIM_DURUMU[a.durum][0]}</Rozet> },
  ];
  return (
    <div className="tc-pyq-ps-adimlar">
      <Tablo etiket={`${e.no} adımları`} sabitSira kip="kayit" sutunlar={sutunlar} satirlar={l} satirAnahtari={(a) => a.id} />
      <EmirBolmeBaglantilari e={e} />
    </div>
  );
}

// 4669 (karar a): emri bölmek ve bir adımın bir kısmını fasona ayırmak emrin sayfasındaki aynı işlemlerdir (tek kayıt, plan sonucu yeniden
// okur). Plan buradan o işlemlere gider; yetkisi olmayana bağlantı çizilmez. Kısmi fason: bölme ve fason birlikte ya da plan canlıya alma.
const PLAN_YAZMA = 'plan.canliya-al';
const BOL_ISLEMI = 'uretim-emirleri.bol-birlestir';
export function EmirBolmeBaglantilari({ e }: { e: Pick<KokpitEmri, 'id'> }) {
  const { acabilir } = useHazirlik();
  const yonlendirici = useInRouterContext();
  const emirId = uretimEmriKimligi(e.id);
  if (emirId === null || !yonlendirici || !acabilir(EMIR_SAYFASI.islem)) return null;
  const bol = acabilir(BOL_ISLEMI);
  const fason = acabilir('uretim-emirleri.duzenle') && (acabilir(PLAN_YAZMA) || (bol && acabilir('uretim-emirleri.fason')));
  if (!bol && !fason) return null;
  const yol = EMIR_SAYFASI.yol(emirId);
  return (
    <div className="tc-pyq-ps-bolme">
      {bol && <GitBaglantisi to={`${yol}?sekme=adimlar&islem=bol`}>Emri böl (parti ya da kol)</GitBaglantisi>}
      {fason && <GitBaglantisi to={`${yol}?sekme=adimlar`}>Bir adımın bir kısmını fasona ayır</GitBaglantisi>}
    </div>
  );
}

type AdimModeli = Pick<KokpitModeli, 'isler' | 'tezgahlar' | 'acik' | 'simdi'>;
const kaynakMetni = (a: AdimSatiri): string => (a.paylar.length ? a.paylar.map((p) => p.kaynak).join(' + ') : a.adaylar.find((y) => y.id === a.kaynak)?.ad ?? '');
function kaynakSec(m: AdimModeli, e: KokpitEmri, a: AdimSatiri, kaynak: string, tasi: (isId: string, kaynak: string, baslangic: number) => void): void {
  if (kaynak === a.kaynak) return;
  const S = kaynakBaslangici(m, e, a.id, kaynak);
  if (S !== null) tasi(a.id, kaynak, S);
}
// Adımın makine ya da kişi seçicisi (4288); emir satırında `cok` ise hangi adım olduğu yanında yazar (4361 D4).
function KaynakSecici({ a, cok, sec, kilitli }: { a: AdimSatiri; cok: boolean; sec: ((kaynak: string) => void) | null; kilitli: boolean }) {
  const { nedenler } = useAdimNedenleri();
  if (a.tur === 'yok') return <span className="tc-pyq-ps-kaynak-yazi">{kaynaksizYazisi(nedenler.get(a.id))}<AdimNedeni id={a.id} /></span>;
  if (a.tur === 'fason') return <span className="tc-pyq-ps-kaynak-yazi">{KAYNAK_ADI.fason}</span>;
  if (a.paylar.length > 0) return <span className="tc-pyq-ps-kaynak-yazi" title={a.kaynakNedeni ?? undefined}>{a.paylar.map((p) => `${p.adet === null ? '' : `${String(p.adet)} · `}${p.kaynak}`).join(' + ')}</span>;
  return (
    <label className="tc-pyq-ps-kaynak">
      <Simge ad={a.tur === 'kisi' ? 'user' : 'cpu'} boyut="k" />
      <select value={a.kaynak ?? ''} aria-label={`${a.no}. adım ${KAYNAK_ADI[a.tur].toLocaleLowerCase('tr-TR')}`} disabled={a.kaynakNedeni !== null || !sec || kilitli} title={a.kaynakNedeni ?? (cok ? `${String(a.no)}. adım: ${a.ad}` : undefined)}
        onChange={(ev) => { sec?.(ev.target.value); }}>
        {a.kaynak === null && <option value="" disabled>{`${KAYNAK_ADI[a.tur]} seçin`}</option>}
        {a.adaylar.map((y) => <option key={y.id} value={y.id}>{y.ad}</option>)}
      </select>
      {cok && <small className="tc-pyq-ps-kaynak-adim">{`${String(a.no)}. adım`}</small>}
      {a.durum === 'basladi' && a.kaynakNedeni === null && <small className="tc-pyq-ps-suren" data-suren-tasima="" title={SUREN_TASIMA}>{SUREN_TASIMA}</small>}
    </label>
  );
}

// 4371: takvimi dağıtılmamış emrin çipi. Emir sayfasını ve bölmeyi açabilen kişide emrin Bölme panelini açar; ötekinde yalnız işaret.
export function TakvimCipi({ t, no, emirId }: { t: TakvimIsareti; no: string; emirId: number | null }) {
  const { acabilir } = useHazirlik();
  const yonlendirici = useInRouterContext();
  const metin = takvimMetni(t);
  const ic = <><Simge ad="calendar" boyut="k" />Takvim dağıtılmadı</>;
  if (emirId !== null && yonlendirici && acabilir(EMIR_SAYFASI.islem) && acabilir(BOL_ISLEMI)) {
    return <Link className="tc-pyq-ps-takvim" data-takvim-isareti="" to={`${EMIR_SAYFASI.yol(emirId)}?sekme=adimlar&islem=bol`} title={`${metin}. Bölme'den dağıt`} aria-label={`${no}: ${metin}; Bölme'den dağıt`}>{ic}</Link>;
  }
  return <span className="tc-pyq-ps-takvim" data-takvim-isareti="" role="img" title={metin} aria-label={`${no}: ${metin}`}>{ic}</span>;
}
