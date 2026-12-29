import { createPortal } from 'react-dom';
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as FareOlayi, type PointerEvent as ImlecOlayi, type ReactNode, type KeyboardEvent as TusOlayi } from 'react';
import type { TaslakKomutu } from '#paylasilan/sozlesme/planlama.ts';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { hizaCizgileri, hizaNoktalari, hizalaYakala, type HizaCizgisi, type Yakalanan } from './hiza.ts';
import { komsuCubuklar, odakCizilir, odakCubugu, odakHizasi, odakOkuMu } from './odak-hiza.ts';
import { bolunemezNedeni } from './ElleBol.tsx';
import { AdimPanosu } from './AdimPanosu.tsx';
import { tahminCumlesi, tasimaTahmini, type AdimSayimi } from './pano.ts';
import { useEmirKisa } from '../ortak/emir-no.ts';
import { KisaNo } from './KisaNo.tsx';
import { gecikmeKuyrugu } from './gecikme-kuyrugu.ts';
import './gantt-d1.css';
import './gantt-d3.css';
import './gantt-k1.css';
import { isPlanGercegi, planGercekYazisi } from './plan-gercek.ts';
import { isHazirligi, rozetYazisi, useHazirlik } from './hazirlik.ts';
import './gantt-k2.css';
import './gantt-k3.css';
import './gantt-odak.css';
import type { Derleme } from '../motor/kurallar.ts';
import type { IsTasiOnizlemesi } from '../motor/atolye/gonder.ts';
import {
  acilisAni,
  BIRLES_BOS, SAAT_ENI, YAKIN_EN_AZ, adimBaglari, adimKimligi, bagAdimda, bugunBasi, adimPaylari, agacAdimBasligi, aralikYuku, durumYazisi, DURDURMA_BEKLIYOR, durusAdi, durusYazisi, ekMesaiYazisi, okUcu, okYolu, payAdi, payBirlesmesi, payIlerlemeYazisi, payNedeni, payYazisi, payYonleri, planliDurusYazisi, satirKimligi, suAndakiDurus, sureYaz, tasimaSaati, tasinabilir, uzakMi, yukSinifi, yukYuzdesi,
  type AdimBagi, type KokpitEmri, type KokpitIsi, type KokpitModeli, type KokpitOlcegi, type TurAdayi,
} from './kurallar.ts';
import {
  baslikAdi, baslikKimligi,
  bitenAdim, emirAraligi, etiketAlani, etiketYeri, gorunenSatirSayisi, kademe, KUME_BOSLUK, KUME_DAR, kumeYazisi, darOrtusu, okKumesi, okunurGenislik, siparisCubukYazisi, siparisOzeti, tekSeritYerlesim, istasyonBasligi, istasyonGruplari, type IstasyonSatiri, ufukCizgisi, ufukYazisi,
  type EtiketYeri, type Kademe, type SatirBoyu, type SiparisGrubu, type SiparisOzeti,
  HUCRE_ROZET_EN, hucreAdi, hucreKipi, tezgahGunleri,
} from './yogunluk.ts';
import { BASLIK_ADI, GELEN_SIMGESI, type Degisiklik, type Gelenler } from './degisiklikler.ts';
import { MalzemeSeridi, malzemeCubuklari } from './MalzemeCubugu.tsx';
import type { EmirMalzemeleri } from './malzeme.ts';
import type { YerlestirmeHedefi } from './Yerlestirme.tsx';
import type { PencereDeposu } from './pencereDeposu.ts';
import { ADIM_OLCULEN, Ayrac, Bos, FarkRozeti, Halka, olcuAdaylari, sutunlariOlc, type TabloDurumu } from './Tablo.tsx';
import {
  ADIM_DURUMU_ADI, KAYNAK_SUTUNLARI, SUTUN_ADI, SU_AN_ADI, TEZGAH_SUTUNLARI, adimDurumu, aralikYazisi, bitisYazisi, bolmeEni, farkOlustur, ilerleme, olcumBirlestir, olcuSablonu, sablon, suAn, sutunToplamEni, tarihSaat, tezgahToplamEni,
  type AdimDurumu, type SutunKimligi, type SutunOlcumu,
} from './tablo.ts';
import { sonrakiYukSirasi, yukeGore, type KaynakGorunumu, type YukSirasi } from './plan-sirasi-bakis.ts';

// Kokpit tahtası: tezgâh ya da emir başına bir satır, satırda saat eksenli işler. İş bir düğmedir; yeri CSS değişkeniyle verilir
// (satır içi stil yok), bu yüzden plan değişince işler yeni yerine akarak gider. Taşıma (3365): fareyle basılıp sürüklenir, bırakılan yer sonuçtur;
// klavyede Space (ya da çift tık) işi tutar, tıklanan yere bırakır. Esc vazgeçer. Sürüklerken imleç durunca sunucu önizlemesi (is-tasi-onizlemesi)
// itilecek işleri işaretler; bırakılan yeri yine sunucu denetler. Dokunmatikte basılı tutup sürüklemek sayfayı kaydırır; orada Space/çift dokunuş kalır.
// Kısa iş (3365 a): okunmayacak kadar dar iş okunur genişlikte çizilir, gerçek süresi dolu kısımdır; çakışan kutular satırda alt alta iner.
// Ay ve Yıl'da satırlar yük hücrelerine döner; hücre o güne iner.

export type TahtaGozu = 'T' | 'S';
import { MakasSimgesi } from './BolOnayi.tsx';
import { isAdi } from './KilitKaydi.tsx';
import type { BirakmaYeri } from './istasyon-sirasi.ts';
import { dokunmaIptali, kenarDongusu } from './dokunma.ts';
import { sabitinArdi, sirayaGirer, ustundekiIs } from './siraya-birakma.ts';
import { kisitYazisi, tezgahKisitlari, type KisitYazisi, type TezgahKisiti } from './kisit.ts';
import { gunIsaretleri, saatAdimi as eksenSaatAdimi, saatIsaretleri } from '../../../../ortak/gantt/eksen.ts';
import { bolOkYolu, type BolOnizlemesi } from './bol-onizleme.ts';
export interface CanliYer { m: string; S: number; C: number }
export interface TahtaOzellikleri {
  m: KokpitModeli; cx: Derleme; goz: TahtaGozu; olcek: KokpitOlcegi;
  // Süzgeçten geçen emirler (sipariş gözünün satırları ve tepsi).
  emirler: readonly KokpitEmri[];
  uyar: (job: string) => boolean;
  secEmir: string | null; secIs: string | null;
  sec: (job: string | null, isId: string | null) => void;
  zaman: (t: number) => string;
  // Yazamayan kişide null: tutma kapalıdır.
  tasi: ((isId: string, tezgah: string, S: number) => void) | null;
  // 5518: tezgâh satırlı Gantt'ta işin üstüne bırakılan iş o işin önüne ya da ardına sıraya girer. ret: bırakılmadan önce bilinen neden;
  // degisir: bırakma bir şey değiştirir mi; reddedildi: neden yazılırken kişiye çare de gösterilsin. Verilmezse iş hep saate sabitlenir.
  sirala?: SiralamaKolu | null;
  // Tepsiden tutulan plansız emrin bırakıldığı yer (ilk adımın tezgâhı ve saati); yazamayan kişide null.
  planaAl: ((emirId: string, tezgah: string, S: number) => void) | null;
  // Önce / sonra açıkken işlerin onaylı plandaki yerleri; iş orada çizilir, üstünde taslakta ne kadar kaydığı yazar.
  once: Record<string, CanliYer> | null;
  gunAc: (gun: number) => void;
  uyari: (ileti: string) => void;
  // Görünüme getirilecek iş (matristen, turdan, ayrıntıdan).
  goster: string | null;
  // Ölçek değişince görünüme gelecek saat (yük hücresinden güne inişte); null şimdidir.
  odak: number | null;
  // Turun öne çıkan hamlesi: işin gideceği yer kesik çerçeveyle gösterilir ve görünüme getirilir.
  oneri: TurAdayi | null;
  // Seç-yerleştir (3297): seçili adımı yapabilen tezgâh satırları öne çıkar, boş yerler basılabilir çerçevedir; yalnız Tezgâh gözünde.
  yerlestirme?: YerlestirmeHedefi | null;
  // 3330: seçili kartın (siparişin) emirleri. Verilince o emirlerin işleri parlak, ötekiler soluktur ve adımlar arasına bağ oku çizilir.
  yanan?: ReadonlySet<string> | null;
  // Boş tahta alanına tıklanınca seçim kalkar.
  secimiKaldir?: () => void;
  // Tezgâhta sorun bildir (3335 a): tezgâh adına basınca o tezgâhın arıza ve bakım formu açılır; yalnız Tezgâh gözünde, fason satırında yok.
  sorunBildir?: ((tezgah: string) => void) | null;
  // Planda böl (3661): işin menüsünde; yazamayan kişide ve turda null.
  bol?: ((isId: string) => void) | null;
  // 3751: bölünmüş adımın iki payını (ya da hepsini) birleştiren komut taslağa yazılır; yazamayan kişide ve turda null. Emirler görünümünde pay
  // kardeşinin üstüne bırakılır, iki görünümde de sağ tık menüsünde "Şununla birleştir" vardır; bırakınca ya da seçince onay çubuğu açılır.
  birlestir?: ((k: TaslakKomutu) => void) | null;
  // 3808: kenar panosundaki "Birleştir" pay birleştirme sayfasını açar (Kokpit'te); verilmezse düğme yok.
  birlestirAc?: ((payId: string) => void) | null;
  // Sürüklerken taşımanın etkisi (3365); yazamayan kişide ya da önizleme yokken null.
  onizle?: ((isId: string, tezgah: string, S: number) => Promise<IsTasiOnizlemesi | null>) | null;
  // Bağ okları (3365): is = üstüne gelinen ya da seçili işin önceki ve sonraki adımı; siparis = seçili siparişin (yoksa işin emrinin) bütün bağları.
  okKipi?: OkKipi;
  // Çoklu seçim (3365): Ctrl, Cmd ya da Shift ile tıklanan işler. Seçilenlerden biri sürüklenince hepsi aynı süre kayar (tezgâhları kalır).
  coklu?: ReadonlySet<string>;
  cokluSec?: ((isId: string) => void) | null;
  grupKaydir?: ((dS: number) => void) | null;
  // Sürekli yakınlaştırma (3365): verilirse saat eni ölçeğin sabit eni yerine budur (yalnız Gün, 3 gün, Hafta).
  saatEni?: number | null;
  // Emirlerin malzemesi (3369): verilince gelişi beklenen malzeme tahtanın üstünde "Malzeme" satırında çubuk olur.
  malzeme?: EmirMalzemeleri | null;
  // 3493 b: emir satırlı Gantt ağacı (yalnız Sipariş gözünde). Verilince plansız emirler de satırdır (tepsi yok); emir adına basınca
  // satır açılır, adımları alt satır olur: emrin satırında özet çubuğu kalır, adımın çubuğu kendi satırındadır.
  // notlar: açık emrin adım satırlarının üstündeki not satırının yazıları (kurallar.ts agacNotlari); boşsa satır çizilmez.
  agac?: { acik: ReadonlySet<string>; ac: (emirId: string) => void; notlar?: (e: KokpitEmri) => readonly string[] } | null;
  // 3532: gelen değişiklikler. Çubukta işaret yoktur (4344); değişiklik çubuğun adına yazılır. Emre bağlanamayan saha olayı tezgâh satırının
  // başında işarettir, basınca tek cümlelik balon açılır.
  gelen?: Gelenler | null;
  // "Planı güncelle"den hemen önceki iş yerleri (3532, Risk R2): verilince iş yeni yerinde çizilir, eski yeri kesik hayalettir, çubukta kayma yazar.
  eskiYer?: Readonly<Record<string, CanliYer>> | null;
  // 4236 K4: hayaletin başlığı; "Dünle karşılaştır" seçilen andaki onaylı yeri verir. Verilmezse güncellemeden önceki yer.
  eskiYerAdi?: string | null;
  // Hayaletin çubuktaki kısa yazısı ("dünkü yer"); verilmezse "eski".
  eskiYerKisa?: string | null;
  // 3792: Planda böl önizlemesi: bölmenin payları taslak çubuğu, bölünen adımın eski yeri satırın alt şeridinde taramalı "eski yer" olur.
  bolOnizleme?: BolOnizlemesi | null;
  // 3533: sol bölme sütunlu tablodur (Emirler gözünde agac ile, Tezgâhlar gözünde tek başına). Verilmezse bugünkü iki satırlık yazı.
  tablo?: TabloDurumu | null;
  // 5518: Makine ve kişi (Tezgâh gözünde). Verilince satırlar bu sırayla makineler ve kişilerdir, işi olmayan da açıktır; kişi satırında vardiyası ve
  // bütün istasyonlarının yükü, çakışan işinde uyarısı yazar.
  kaynak?: KaynakGorunumu | null;
  // Dar ekranda özet kapalıysa seçili işin kartındaki düğme açar.
  ozetAc?: (() => void) | null;
  // Gantt dilim 1 (T1): motorun ufkunun sonu (saat). Tahtanın içindeyse kesik çizgi ve "Plan ufku" yazısı, ötesi taralı.
  ufukSonu?: number | null;
  // Dilim 2 (T3): Hafta ve üstünde dar yan yana işler "N iş" kümesidir; basınca o aralık Gün ölçeğinde açılır. Verilmezse küme basılmaz.
  kumeAc?: ((S: number, C: number) => void) | null;
  // T4: Sıkı satırda çubuk içine yazı yazılmaz (yeri varsa yanında, yoksa ipucunda).
  satirBoyu?: SatirBoyu;
  // Dilim 3 (E, 3553 a): verilince Sipariş gözünde satır ve çubuk ölçeğe bağlı kademededir: Yıl ve Ay'da sipariş, Hafta'da emir, Gün ve 3 gün'de adım.
  // Çubuğa basınca kademeIn o sipariş ya da emre iner (Kokpit ölçeği ve süzgeci değiştirir).
  siparisler?: readonly SiparisGrubu[] | null;
  // 5518: Siparişler'in Gantt'ı. Verilince (siparisler ve agac ile) satır sipariştir; açılınca emirleri, emir açılınca adımları altında durur.
  // sec: sipariş çubuğuna ya da satırına basmak özeti açar. Ay ve Yıl'da da emir satırına kadar iner (ölçek kademesi değişmez).
  siparisAgaci?: { acik: ReadonlySet<string>; ac: (kok: string) => void; sec: (kok: string) => void; secili: string | null } | null;
  // Kademeye inilince (yol izi odağı) kademe ölçekten değil odaktan gelir: sipariş odağında emir, emir odağında adım (Arayüz Z1).
  kademeZorla?: Kademe | null;
  // Dilim 3b (F): görünen aralık genel bakış şeridine bildirilir; şerit pencereyi sürükleyince tahta o saate kayar (n her istekte artar).
  pencereDeposu?: PencereDeposu | null;
  kademeIn?: ((tur: 'siparis' | 'emir', id: string, S: number, C: number) => void) | null;
  // Dilim 3c (G): Tezgâh gözünde Ay ve Hafta'da satır tezgâh x gün doluluk hücresidir; basınca o gün yan panelde açılır (el: odağın döneceği hücre).
  hucreAc?: ((tezgah: string, a: number, el: HTMLElement) => void) | null;
  hucreSecili?: { tezgah: string; a: number } | null;
  // 3663: adımların sağlam adedi (sunucu durum okumasından); verilmezse panoda ilerleme plana göre yazılır.
  adimSayim?: Readonly<Record<string, AdimSayimi>> | null;
}
export type OkKipi = 'is' | 'siparis' | 'yok';
// Odaklanan saat görünümün sol kenarından bu kadar içeride durur (px).
export const ODAK_PAYI = 80;
interface Ok extends AdimBagi { yol: string; uc: string }

const yerYaz = (el: HTMLElement | null, x: number, w?: number): void => {
  if (!el) return;
  el.style.setProperty('--x', `${String(Math.round(x * 10) / 10)}px`);
  if (w !== undefined) el.style.setProperty('--w', `${String(Math.max(6, Math.round(w * 10) / 10))}px`);
};
// T5 (4233 D1): yazının çubuktaki alanı; yazı termin çizgisinin sağındaysa o kadar içeriden başlar, kodun başı alanın sonunda kesilir.
const etiketAlaniYaz = (el: HTMLElement | null, alan: { sol: number; en: number }): void => {
  if (!el) return;
  el.style.setProperty('--etiket-sol', `${String(Math.round(alan.sol))}px`);
  el.style.setProperty('--etiket-en', `${String(Math.max(0, Math.round(alan.en)))}px`);
};
// Tırnaklı öznitelik seçicisinde yalnız tırnak ve ters bölü kaçırılır (jsdom'da CSS.escape yoktur).
const tirnakIci = (s: string): string => s.replace(/["\\]/g, '\\$&');
const FIS = 'fis:';
// Ay ve Yıl'da 1 saat 1,5 px'ten dar: elle taşıma saatler kaydırır, taşıma yalnız yakın ölçekte (Risk Y1).
const YAKINLASIN = 'Taşımak için yakınlaşın';
// Sürükleme bu kadar px kıpırdayınca başlar; altında basış tıktır.
const SURUKLE_ESIGI = 4;
// 3570: boyamadan önce ölçülen satır sayısı (ilk ekran ve biraz fazlası) ve boşta ölçülen parça.
// İmleç bu kadar ms durunca sürüklenen yerin etkisi sorulur.
const ETKI_BEKLE = 150;
// Bu genişlikten (px) dar iş okunur genişlikte çizilir; satır en çok bu kadar şeride açılır.
const PAY_DAR_EN = 96;
const KISA_IS = 40, OKUNUR_EN = 64, EN_COK_SERIT = 4, HUCRE_SAYI_EN = 28;
// 4344: Gantt alanı bu kadar (px) genişse adım kartı tek satırlık şerittir; darsa bugünkü üç satırlık kart.
const SERIT_EN_AZ = 560;
const hucreEtkin = (g: { yuzde: number | null; isSay: number }): boolean => g.yuzde !== null || g.isSay > 0;
// Önizlemede yeni bitişi emrin terminini aşan işler; yalnız henüz gecikmemiş emirde (emrin bitişi terminde ya da önce). Emir başına bir kez,
// termine göre sıralı. Zaten geç emrin işi kayınca yeniden "gecikir" denmez.
export function gecikenler(isler: readonly { isId: string; C: number }[], eski: Readonly<Record<string, KokpitIsi>>, emir: ReadonlyMap<string, KokpitEmri>): Etki['geciken'] {
  const ids = new Set<string>(), em = new Map<string, number>();
  for (const y of isler) {
    const x = eski[y.isId], e = x ? emir.get(x.job) : undefined;
    if (!x || !e || e.termin === null || y.C <= e.termin + 1e-6 || (e.bitis !== null && e.bitis > e.termin + 1e-6)) continue;
    ids.add(y.isId); em.set(e.no, e.termin);
  }
  return { isler: ids, emirler: [...em].map(([no, termin]) => ({ no, termin })).sort((a, b) => a.termin - b.termin) };
}
// Bırakılan taşımanın onay cümlesinin başı: hangi iş, hangi tezgâh, hangi saat ve eski yerine göre ne kadar erken ya da geç.
export function onayCumlesi(is: string, tezgah: string, saat: string, fark: number): string {
  return `${is} · ${tezgah}, ${saat} (${Math.abs(fark) < 0.01 ? 'aynı saat' : `${sureYaz(fark)} ${fark < 0 ? 'erken' : 'geç'}`})`;
}
// Sürüklerken ipucu satırına eklenen neden cümlesi: kaç iş (hangi tezgâhta olursa olsun) kayar ya da çekilir, hangi emir termini kaçırır.
// Termin bugünse yalnız saat, değilse gün ve saat yazılır; ikiden çok geciken emir "+N emir daha gecikir" diye toplanır.
export function etkiCumlesi(e: Pick<Etki, 'kayan' | 'geciken'> | null, zaman: (t: number) => string, simdi: number): string {
  if (!e) return '';
  const kayan = Object.values(e.kayan), it = kayan.filter((d) => d > 0).length, cek = kayan.length - it;
  const parca = [it > 0 ? `${String(it)} iş arkaya kayar` : '', cek > 0 ? `${String(cek)} iş öne çekilir` : ''].filter(Boolean);
  const gun = (t: number): string => zaman(t).slice(0, 5);
  const saat = (t: number): string => (gun(t) === gun(simdi) ? zaman(t).slice(-5) : zaman(t).slice(6));
  const g = e.geciken.emirler;
  if (g.length > 0) parca.push(g.slice(0, 2).map((x) => `${x.no} termini ${saat(x.termin)}, gecikir`).join('; ') + (g.length > 2 ? `; +${String(g.length - 2)} emir daha gecikir` : ''));
  return parca.length ? ` · ${parca.join(' · ')}` : '';
}
// 3808: çubuk ipucu fare üzerinde 300 ms sonra çıkar; klavye odağında hemen.
const IPUCU_BEKLE = 300;
const klavyeOdagi = (el: HTMLElement): boolean => { try { return el.matches(':focus-visible'); } catch { return true; } };
const yazimda = (): boolean => /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');

// fis: tepsiden tutulan plansız emir; id o emrin ilk adımıdır (planda yeri yoktur).
interface Tasinan { id: string; tut: number; fis?: string; suruk?: boolean }
// Plansız emrin süresi plana alınmadan bilinmez; bırakma çerçevesi bu genişlikte çizilir.
const FIS_SAATI = 2;
// sira: imleç başka işin üstünde; iş saate sabitlenmez, o işin yanına sıraya girer (sabit: hedef önüne geçilmeyen iş).
interface Hedef { satir: string; S: number; gecerli: boolean; sira?: { komsu: string; once: boolean; sabit?: true; ret: string | null } }
export interface SiralamaKolu {
  ret: (isId: string, yer: BirakmaYeri) => string | null;
  degisir: (isId: string, yer: BirakmaYeri) => boolean;
  yaz: (isId: string, yer: BirakmaYeri) => void;
  reddedildi: (isId: string, neden: string) => void;
}
const BOS_KUME: ReadonlySet<string> = new Set();
// kayan: itilen ya da çekilen işin kayma süresi; yeni: o işin önizlemedeki yeri (iş oraya akar); geciken: yeni bitişi emrin terminini ilk kez aşan
// işler ve emir numaraları (3531).
interface Etki { anahtar: string; gecerli: boolean; ileti: string | null; oturan: { S: number; C: number } | null; kayan: Record<string, number>; yeni: Record<string, { S: number; C: number }>; geciken: { isler: ReadonlySet<string>; emirler: readonly { no: string; termin: number }[] } }

// Tablodaki emir no: yer varsa tam, daralınca ön ek, sonra ara parçalar gider; ayırt eden parçalar kalır (KisaNo). Tam no ipucundadır.
function EmirNo({ no }: { no: string }): ReactNode {
  return <b className="tc-pyq-emir-no"><KisaNo no={no} tam /></b>;
}
export function Tahta(o: TahtaOzellikleri) {
  const emirKuyrugu = useEmirKisa();
  const { harita: hazirlik } = useHazirlik();
  const { m, cx, goz, olcek, emirler, uyar, secEmir, secIs, sec, zaman, tasi, planaAl, once, gunAc, uyari, goster, odak, oneri } = o;
  const yerlestirme = o.goz === 'T' ? o.yerlestirme ?? null : null;
  const yanan = o.yanan ?? null, secimiKaldir = o.secimiKaldir, onizle = o.onizle ?? null, okKipi = o.okKipi ?? 'is';
  const bol = o.bol ?? null;
  const kaynak = goz === 'T' ? o.kaynak ?? null : null;
  const sirala = goz === 'T' && tasi ? o.sirala ?? null : null;
  const [yukSirasi, setYukSirasi] = useState<YukSirasi>(null);
  const birlestir = o.birlestir ?? null;
  const sorunBildir = goz === 'T' ? o.sorunBildir ?? null : null;
  const gelen = o.gelen ?? null, eskiYer = once ? null : o.eskiYer ?? null, bolOn = once ? null : o.bolOnizleme ?? null;
  // 3533: tablo kipi. Emirler gözünde (agac) emir sütunları, Tezgâhlar gözünde tezgâh sütunları; Ay ve Yıl ölçeğinde bugünkü satır başı kalır.
  const tablo = o.tablo ?? null;
  const sipAgac = goz !== 'T' && o.siparisler && o.agac ? o.siparisAgaci ?? null : null;
  const kad = goz !== 'T' && o.siparisler ? sipAgac ? (kademe(olcek) === 'adim' ? 'adim' : 'emir') : o.kademeZorla ?? kademe(olcek) : 'adim';
  // Yük hücreleri yalnız Tezgâh gözünün (ya da kademesiz tahtanın) Yıl ölçeğinde.
  const isi = olcek === 'Y' && kad === 'adim';
  const tabloKipi = tablo !== null && !isi && (goz === 'T' || (o.agac ?? null) !== null);
  const tabloKimligi = useId();
  // aria-owns yalnız o an çizilmiş satırları sayar (çizilmeyen kimliğe işaret etmez); her çizimden sonra DOM'dan kurulur.
  const tabloSahibi = useRef<HTMLDivElement>(null);
  const kolonlar: readonly { id: string; ad: string; en: number; sayi: boolean }[] = tablo === null ? [] : goz === 'T' ? (kaynak === null ? TEZGAH_SUTUNLARI : KAYNAK_SUTUNLARI) : tablo.sutunlar.map((x) => SUTUN_ADI[x]);
  // 3570: sütunlar içeriğin ölçülen enine göre açılır (yazı boyu büyükse kesilmesin); ölçüm yokken (ilk kare, test ortamı) sabit ağırlıklar.
  // Ölçü durumda değil: değişince yalnız tahtanın CSS değişkeni yazılır, satırlar yeniden çizilmez (800 emirde tam çizim pahalı).
  const olcum = useRef<SutunOlcumu | null>(null);
  const olcuDuzeni = tabloKipi ? olcuSablonu(kolonlar, olcum.current) : null;
  const sutunSablonu = tabloKipi ? olcuDuzeni?.sablon ?? sablon(kolonlar) : '';
  const dogalEn = olcuDuzeni?.dogal ?? (tablo === null ? 0 : goz === 'T' ? tezgahToplamEni() : sutunToplamEni(tablo.sutunlar));
  const bolmeGenisligi = tabloKipi && tablo ? bolmeEni(dogalEn, tablo.en, olcuDuzeni?.enAz) : '';
  // Açık balon: işaretin işi ve tahta içindeki yeri (px).
  const [balon, setBalon] = useState<{ id: string; x: number; y: number; alt: number; satir?: true } | null>(null);
  const fasonlar = useMemo(() => new Set(m.tezgahlar.filter((t) => t.fason).map((t) => t.id)), [m.tezgahlar]);
  const coklu = o.coklu ?? BOS_KUME, cokluSec = o.cokluSec ?? null, grupKaydir = o.grupKaydir ?? null;
  const px = !uzakMi(olcek) && o.saatEni != null ? o.saatEni : SAAT_ENI[olcek];
  // Uzak: saatte 1,5 px ya da daha dar (Ay, Yıl ya da kademeye inerken sığdırılan dar saat eni). Uzakta taşıma yoktur, gün yazısı haftalıktır.
  const uzak = uzakMi(olcek) || px < YAKIN_EN_AZ;
  const en = (m.son - m.bas) * px;
  const ufuk = ufukCizgisi(m, o.ufukSonu);
  const ufukDisi = ufuk === null ? null : <span className="tc-pyq-ufuk-disi" aria-hidden="true" ref={(el) => { yerYaz(el, (ufuk - m.bas) * px, (m.son - ufuk) * px); }} />;
  const ufukCizgi = ufuk === null ? null : <div className="tc-pyq-ufuk" aria-hidden="true" ref={(el) => { yerYaz(el, (ufuk - m.bas) * px); }} />;
  const kap = useRef<HTMLDivElement | null>(null);
  const [tasinan, setTasinan] = useState<Tasinan | null>(null);
  const [hedef, setHedef] = useState<Hedef | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; tut: number; fis?: boolean } | null>(null);
  // 3751: tutulan pay ve üstüne gelinen kardeşi (Emirler görünümü); bırakınca birlesOnay açılır, Uygula taslağa yazar, Vazgeç ya da Esc bırakır.
  const [birles, setBirles] = useState<{ kaynak: string; hedef: string | null; suruk?: true } | null>(null);
  const [birlesOnay, setBirlesOnay] = useState<{ kaynak: string; hedef: string } | null>(null);
  // Bırakmanın hemen ardından gelen tıklama hedef payı seçmesin.
  const birlesBirakti = useRef(false);
  const imlecteki = useRef<string | null>(null);
  const ic = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const sahip = tabloSahibi.current, kok = ic.current;
    if (!sahip || !kok) return;
    const onek = `${tabloKimligi}-`;
    const idler = [...kok.querySelectorAll<HTMLElement>('[role="row"][id]')].map((x) => x.id).filter((x) => x.startsWith(onek)).join(' ');
    if (sahip.getAttribute('aria-owns') !== idler) sahip.setAttribute('aria-owns', idler);
  });
  const [oklar, setOklar] = useState<Ok[]>([]);
  const [bolOklari, setBolOklari] = useState<{ ad: string; tur: 'pay' | 'kayan'; yol: string; uc: string }[]>([]);
  const [ustteki, setUstteki] = useState<string | null>(null);
  // 3681: tabloda payları açılmış bölünmüş adımlar.
  const [acikPay, setAcikPay] = useState<ReadonlySet<string>>(new Set());
  // 4233 D3: boş tezgâhları açılmış istasyon grupları.
  const [bosAcik, setBosAcik] = useState<ReadonlySet<string>>(new Set());
  // Son tıklanan pay: seçili adımın paylarından yalnız bu dolu çerçeve alır, kardeşleri kesik çerçeve alır (3681).
  const [tiklananPay, setTiklananPay] = useState<string | null>(null);
  const [etki, setEtki] = useState<Etki | null>(null);
  // 3808: kişinin kapattığı küçük kart (hangi adım); başka adım seçilince ya da çubuğa yeniden basılınca açılır. Seçim kapanmayla bırakılmaz.
  const [panoKapali, setPanoKapali] = useState<string | null>(null);
  // 3808: "Ayrıntı" ile açılan sağ kenar panosu (bugünkü tam içerik); seçim değişince adıma uyar, seçim bırakılınca kapanır.
  const [kenar, setKenar] = useState(false);
  useEffect(() => { if (secIs === null) { setPanoKapali(null); setKenar(false); } }, [secIs]);
  // 3808: çubuk ipucu (fare ya da klavye odağı); dokunmatikte yoktur, kart açıkken çıkmaz.
  const [ipucu, setIpucu] = useState<{ yazi: string; sol: number; ust: number; alt: number } | null>(null);
  const ipucuZamani = useRef(0), klavyeAcildi = useRef(false);
  useEffect(() => () => { window.clearTimeout(ipucuZamani.current); }, []);
  const ipucuGit = (): void => { window.clearTimeout(ipucuZamani.current); setIpucu((i) => (i === null ? i : null)); };
  const ipucuGoster = (el: HTMLElement, yazi: string, bekle: number): void => {
    window.clearTimeout(ipucuZamani.current);
    if (typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches) return;
    const ac = (): void => { const r = el.getBoundingClientRect(); setIpucu({ yazi, sol: r.left, ust: r.top, alt: r.bottom }); };
    if (bekle <= 0) ac(); else ipucuZamani.current = window.setTimeout(ac, bekle);
  };
  // 3531 b: bırakılan iş hemen taşınmaz; hayalet, itilen işler ve neden cümlesi yerinde durur, Uygula yazar, Vazgeç (ya da Esc) bırakır.
  const [onay, setOnay] = useState(false);
  // Fareyle basılan iş: kıpırdayınca sürükleme başlar; sürükleyerek tutulanı bırakmak imleci kaldırmaktır.
  const basilan = useRef<{ id: string; x: number; y: number; tut: number } | null>(null);
  const surukleniyor = useRef(false);
  // 3602: sürüklerken çizilen hiza çizgileri ve son yakalanan referans (histerezis için); yalnız çıkan saati etkiler.
  const [hiza, setHiza] = useState<HizaCizgisi[]>([]);
  const yakalanan = useRef<{ satir: string; y: Yakalanan } | null>(null);
  // Bağlar saatli ölçekte çizilir; onaylı plan gösterilirken (önce / sonra) çizilmez. Varsayılan yalnız odaktaki işin (üstüne gelinen, yoksa
  // seçili) bir önceki ve bir sonraki adımıdır (3365): bütün siparişin okları birden örgü olur.
  const odakIs = tasinan ? null : ustteki ?? secIs;
  const gorunenSatir = gorunenSatirSayisi(goz, m.tezgahlar.length, emirler, goz !== 'T' ? o.agac?.acik ?? null : null);
  const baglar = useMemo((): AdimBagi[] => {
    if (once || uzak || okKipi === 'yok' || kad !== 'adim') return [];
    const x = odakIs ? m.isler[odakIs] : undefined;
    if (okKipi === 'is') {
      const e = x ? m.emirler.find((y) => y.id === x.job) : undefined;
      return e && x ? adimBaglari([e], m.isler).filter((b) => bagAdimda(b, m.isler, adimKimligi(x))) : [];
    }
    const kume = okKumesi(yanan, x?.job ?? null, secEmir, gorunenSatir);
    return kume ? adimBaglari(m.emirler.filter((e) => kume.has(e.id)), m.isler) : [];
  }, [yanan, once, olcek, m, okKipi, odakIs, secEmir, gorunenSatir, kad]);
  // 4344: odaktaki adımın (üstüne gelinen ya da seçili) başlangıç ve bitiş hizası ve eksendeki tarihleri; önceki ve sonraki adımın çubukları.
  // Saatli ölçekte ve adım kademesinde; önce / sonra, bölme önizlemesi ve taşıma sırasında çizilmez.
  const odakId = odakCubugu(m.isler, ustteki, secIs, tiklananPay, tasinan !== null || birles !== null);
  const odakHiza = odakCizilir({ once: once !== null, uzak, yukHucresi: isi, bolmeOnizlemesi: bolOn !== null, kademe: kad }) ? odakHizasi(odakId === null ? undefined : m.isler[odakId], zaman) : null;
  const komsu = useMemo(() => komsuCubuklar(baglar, m.isler, odakHiza ? odakId : null), [baglar, m.isler, odakHiza, odakId]);
  // Kısa işin çizim genişliği ve şeridi; satırın şerit sayısı. Fason satırı (sınırsız kapasite) şeride açılmaz.
  // sag: aynı şeritte sağdaki işe (yoksa tahtanın sonuna) kadar boş yer; eksiyse sağdaki iş çubuğun üstüne biner (yazı alanı, T5).
  const yerlesim = useMemo(() => {
    const is = new Map<string, { en: number; serit: number; sag: number }>(), satir = new Map<string, number>();
    // T3: kümedeki işin kimliği küme kimliğine (ilk işin kimliği) gider; kümenin yeri ve şeridi kumeler'dedir.
    const kumeOf = new Map<string, string>(), kumeler = new Map<string, { idler: string[]; S: number; C: number; en: number; serit: number; sag: number }>();
    const alanEni = (m.son - m.bas) * px, okunur = okunurGenislik(olcek), acikAgac = goz !== 'T' ? o.agac?.acik ?? null : null;
    if (isi) return { is, satir, kumeOf, kumeler };
    const gruplar = new Map<string, KokpitIsi[]>();
    for (const x of Object.values(m.isler)) { const k = goz === 'T' ? satirKimligi(x) : x.job; gruplar.set(k, [...(gruplar.get(k) ?? []), x]); }
    for (const [k, l] of gruplar) {
      const yer = (x: KokpitIsi) => once?.[x.id] ?? x;
      const girdi = l.map((x) => { const { S, C } = yer(x); return { id: x.id, sol: (S - m.bas) * px, en: (C - S) * px }; });
      // Açık ağaç emrinin adımları kendi satırındadır: kümelenmez, kısa adım okunur genişliğe açılır.
      if (acikAgac?.has(k)) {
        for (const x of girdi) { const en = okunur && x.en < KISA_IS ? OKUNUR_EN : x.en; is.set(x.id, { en, serit: 0, sag: alanEni - (x.sol + en) }); }
        satir.set(k, 1);
        continue;
      }
      // 4233 D3: tek şerit (3365 a değişti). Gün ve 3 gün'de kısa iş yer varsa okunur genişliğe açılır; yer yoksa 3 gün'de kısa komşularla
      // "N iş" kümesi olur (basınca o saatte Gün açılır), Gün'de gerçek eninde kalır (en yakın ölçekte iş tek tek seçilip taşınır).
      // Hafta ve üstünde dar komşular "N iş" kümesidir.
      const y = tekSeritYerlesim(girdi, okunur
        ? { kisa: KISA_IS, genis: OKUNUR_EN, bosluk: KUME_BOSLUK, alanEni, seritAc: !(goz === 'T' && fasonlar.has(k)), enCokSerit: EN_COK_SERIT, kume: olcek !== 'G' }
        : { kisa: KUME_DAR, genis: 0, bosluk: KUME_BOSLUK, alanEni, seritAc: !(goz === 'T' && fasonlar.has(k)), enCokSerit: EN_COK_SERIT, kume: true });
      for (const b of y.birimler) {
        const id = b.idler[0] ?? '';
        if (b.idler.length > 1) {
          for (const z of b.idler) kumeOf.set(z, id);
          kumeler.set(id, { idler: b.idler, S: m.bas + b.sol / px, C: m.bas + (b.sol + b.en) / px, en: b.en, serit: b.serit, sag: b.sag });
        } else is.set(id, { en: b.en, serit: b.serit, sag: b.sag });
      }
      satir.set(k, y.serit);
    }
    return { is, satir, kumeOf, kumeler };
  }, [m, goz, olcek, px, once, fasonlar, o.agac?.acik, isi]);
  // Yatay yer modelden (iş yeni yerine akarken ok hedefte durur), satırın yeri ekrandan okunur.
  useLayoutEffect(() => {
    const kok = ic.current;
    if (!kok || baglar.length === 0) { setOklar((l) => (l.length ? [] : l)); return undefined; }
    const ciz = (): void => {
      const satirlar = new Map([...kok.querySelectorAll<HTMLElement>('[data-satir]')].map((el) => [el.dataset.satir ?? '', el]));
      const kutu = (id: string) => {
        // Ağaçta açık emrin işi adım satırındadır: satır işin kutusundan bulunur.
        const x = m.isler[id], satir = kok.querySelector<HTMLElement>(`[data-is="${tirnakIci(id)}"]`)?.closest<HTMLElement>('[data-satir]') ?? (x ? satirlar.get(goz === 'T' ? satirKimligi(x) : x.job) : undefined);
        if (!x || !satir) return null;
        const sol = satir.querySelector<HTMLElement>('.tc-pyq-alan')?.offsetLeft ?? 0;
        // Düşey yer işin kutusundan okunur (kutu yalnız yatayda akar); kutu yoksa satırın ortası.
        const k = satir.querySelector<HTMLElement>(`[data-is="${id}"]`)?.getBoundingClientRect(), ust = kok.getBoundingClientRect().top;
        return { x1: sol + (x.S - m.bas) * px, x2: sol + (x.S - m.bas) * px + (yerlesim.is.get(id)?.en ?? (x.C - x.S) * px), y: k ? k.top - ust + k.height / 2 : satir.offsetTop + satir.offsetHeight / 2, h: k?.height ?? satir.offsetHeight, satir: satir.offsetHeight };
      };
      // Ok, aradaki satırlarda başka işin üstünden dikey geçmesin diye tahtadaki bütün işlerin yerini bilir.
      const engeller = Object.keys(m.isler).flatMap((id) => { const g = kutu(id); return g ? [g] : []; });
      setOklar(baglar.flatMap((b) => { const a = kutu(b.kimden), c = kutu(b.kime); return a && c ? [{ ...b, yol: okYolu(a, c, b.tur, engeller), uc: okUcu(c) }] : []; }));
    };
    ciz();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const izleyen = new ResizeObserver(ciz);
    izleyen.observe(kok);
    return () => { izleyen.disconnect(); };
  }, [baglar, m, goz, px, yerlesim]);
  // 3792: önizleme okları (eski yerden payların ve kayan işin yeni yerine); kutular ekrandan okunur, çubuklar satırlarda ölçülür.
  useLayoutEffect(() => {
    const kok = ic.current;
    if (!kok || !bolOn) { setBolOklari((l) => (l.length ? [] : l)); return undefined; }
    const ciz = (): void => {
      const ust = kok.getBoundingClientRect();
      const kutu = (el: Element) => { const r = el.getBoundingClientRect(); return { x1: r.left - ust.left, x2: r.right - ust.left, y1: r.top - ust.top, y2: r.bottom - ust.top }; };
      const l: { ad: string; tur: 'pay' | 'kayan'; yol: string; uc: string }[] = [];
      const paylar = [...kok.querySelectorAll<HTMLElement>('[data-is][data-taslak]')];
      // Her pay kendi eski payından (aynı kimlik), yoksa bölünen adımın ilk eski yerinden çıkar.
      for (const p of paylar) {
        const id = p.dataset.is ?? '', y = bolOn.eski.find((e) => e.id === id) ?? bolOn.eski[0];
        const kaynak = y ? kok.querySelector(`[data-bol-eski="${tirnakIci(y.id)}"]`) : null;
        if (y && kaynak) l.push({ ad: `${y.id}>${id}`, tur: 'pay', ...bolOkYolu(kutu(kaynak), kutu(p)) });
      }
      for (const id of Object.keys(bolOn.kayanEski)) {
        const kaynak = kok.querySelector(`[data-eski-is="${tirnakIci(id)}"]`), hedef = kok.querySelector(`[data-is="${tirnakIci(id)}"]`);
        if (kaynak && hedef) l.push({ ad: `${id}>${id}`, tur: 'kayan', ...bolOkYolu(kutu(kaynak), kutu(hedef)) });
      }
      setBolOklari(l);
    };
    ciz();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const izleyen = new ResizeObserver(ciz);
    izleyen.observe(kok);
    return () => { izleyen.disconnect(); };
  }, [bolOn, m, goz, px, yerlesim, eskiYer]);
  const emir = useMemo(() => new Map(m.emirler.map((e) => [e.id, e])), [m]);
  const adaylar = useCallback((x: KokpitIsi): string[] => emir.get(x.job)?.adimlar.find((a) => a.id === adimKimligi(x))?.adaylar ?? [], [emir]);
  // Bölme eni ve sütun şablonu tahtanın değişkenidir: bütün satırlar ve başlık aynı ızgarayı okur (satır içi stil yok).
  useLayoutEffect(() => {
    const k = kap.current;
    if (!k) return;
    if (sutunSablonu) { k.style.setProperty('--sutunlar', sutunSablonu); k.style.setProperty('--bas-en', bolmeGenisligi); }
    else { k.style.removeProperty('--sutunlar'); k.style.removeProperty('--bas-en'); }
  });
  // Yalnız daha önce ölçülmemiş emir ve sipariş satırları ölçülür (sütun kümesi, kademe, satır boyu, yazı tipi ya da plan değişince hepsi
  // yeniden), boyamadan önce; her sütunda yazısı en uzun görünen birkaç satır düzenle ölçülür (olcuAdaylari). Açılan emrin adım satırları yalnız
  // Süre ve Durum sütununda ölçülür (3660; kendi sütunlarına sığmayan adım adı eskisi gibi "…" ile kısalır); arama, sıralama, seçim ve kaydırma ölçmez. Enler yalnız büyür;
  // değişince sütun şablonu doğrudan tahtanın değişkenine yazılır (satırlar yeniden çizilmez). Siparişler'de açılan emirler ölçülmez: uzun
  // emir numarası sipariş açılınca tabloyu genişletip Gantt'ı daraltırdı; numara satırda kısalır.
  const olcuAnahtari = tabloKipi ? `${kolonlar.map((x) => x.id).join(',')}|${kad}|${o.satirBoyu ?? ''}` : '';
  const olculen = useRef<{ anahtar: string; m: unknown; satirlar: Set<string> } | null>(null);
  const duzenYaz = useRef<() => void>(() => undefined);
  duzenYaz.current = () => {
    const k = kap.current, d = tabloKipi && tablo ? olcuSablonu(kolonlar, olcum.current) : null;
    if (!k || !d || !tablo) return;
    k.style.setProperty('--sutunlar', d.sablon); k.style.setProperty('--bas-en', bolmeEni(d.dogal, tablo.en, d.enAz));
    if (tablo.en === null) k.querySelector('.tc-pyq-eksen [role="separator"]')?.setAttribute('aria-valuenow', String(Math.round(d.dogal)));
  };
  const olcCalis = useRef<(yaziDegisti: boolean) => void>(() => undefined);
  olcCalis.current = (yaziDegisti) => {
    const k = kap.current;
    if (!k || !olcuAnahtari) return;
    const once = olculen.current;
    const yeniAnahtar = yaziDegisti || once === null || once.anahtar !== olcuAnahtari || once.m !== m;
    const kayit = yeniAnahtar ? { anahtar: olcuAnahtari, m, satirlar: new Set<string>() } : once;
    olculen.current = kayit;
    const yeniSatirlar = (sec: string): HTMLElement[] => [...k.querySelectorAll<HTMLElement>(sec)].filter((x) => !kayit.satirlar.has(x.dataset['satir'] ?? ''));
    const yeni = yeniSatirlar('.tc-pyq-satir[data-satir]:not([data-agac-adim], [data-agac-ara], [data-agac-not], [data-grup], [data-sip-alt])'), yeniAdim = yeniSatirlar('.tc-pyq-satir[data-satir][data-agac-adim]');
    const baslik = yeniAnahtar ? [...k.querySelectorAll<HTMLElement>('.tc-pyq-satir.tc-pyq-eksen')] : [];
    if (yeni.length === 0 && yeniAdim.length === 0 && baslik.length === 0) return;
    // Tahta baştan dizilecekse (ilk açılış, sütun kümesi, kademe ya da satır boyu değişince) satırlar ölçüm süresince gizlenir:
    // ölçüm yalnız kopyaları dizer, satırlar yeni şablonla bir kez dizilir (iki kez değil). Odak satırlardaysa gizlenmez (odak düşmesin).
    const ic = k.querySelector<HTMLElement>(':scope > .tc-pyq-ic');
    const gizle = (once === null || once.anahtar !== olcuAnahtari) && ic !== null && !ic.contains(document.activeElement);
    // Yeni tahtada kaydırma sıfırdır; okumak satırları gizlemeden önce dizdirirdi.
    const ust = gizle && once !== null ? k.scrollTop : 0, sol = gizle && once !== null ? k.scrollLeft : 0;
    if (gizle) k.setAttribute('data-olcum', '');
    try {
      const y = sutunlariOlc(k, [...baslik, ...olcuAdaylari(yeni), ...olcuAdaylari(yeniAdim, 3, ADIM_OLCULEN)]);
      for (const x of [...yeni, ...yeniAdim]) kayit.satirlar.add(x.dataset['satir'] ?? '');
      if (!y) return;
      const onceki = yeniAnahtar ? null : olcum.current, z = onceki ? olcumBirlestir(onceki, y) : y;
      if (olcum.current && JSON.stringify(olcum.current) === JSON.stringify(z)) return;
      olcum.current = z;
      duzenYaz.current();
    } finally {
      if (gizle) { k.removeAttribute('data-olcum'); if (ust || sol) { k.scrollTop = ust; k.scrollLeft = sol; } }
    }
  };
  useLayoutEffect(() => { olcCalis.current(false); }, [olcuAnahtari, m, emirler, o.siparisler, o.agac?.acik, o.siparisAgaci?.acik]);
  // Yazı tipi geç yüklenirse ölçü yeniden alınır (tahta yeniden çizilmez; yalnız en değişirse şablon yazılır).
  useEffect(() => {
    const f = typeof document === 'undefined' ? undefined : document.fonts as FontFaceSet | undefined;
    if (!f || typeof f.addEventListener !== 'function') return undefined;
    // Tarayıcı yeni yazıyla bir kez dizdikten sonra ölçülür (ölçüm ayrıca dizdirmesin).
    let kare: number | null = null, sure: number | null = null;
    const birak = (): void => {
      if (kare !== null) window.cancelAnimationFrame(kare);
      if (sure !== null) window.clearTimeout(sure);
      kare = null; sure = null;
    };
    const yuklendi = (): void => {
      birak();
      kare = window.requestAnimationFrame(() => { kare = null; sure = window.setTimeout(() => { sure = null; olcCalis.current(true); }, 0); });
    };
    f.addEventListener('loadingdone', yuklendi);
    return () => { birak(); f.removeEventListener('loadingdone', yuklendi); };
  }, []);

  // Onay açıkken bırakılan taşıma bekler: başka işi tutmak onu sessizce başka işe çevirmesin.
  const tut = useCallback((id: string, tutma = 0): void => {
    const x = m.isler[id];
    if (onay || birlesOnay || !x || !tasi) return;
    if (uzak) { uyari(YAKINLASIN); return; }
    const neden = tasinabilir(x);
    // 3751: Emirler görünümünde açık adımın payları bitişik satırlardadır; pay tutulunca kardeşine bırakılıp birleşir.
    const birlesir = goz !== 'T' && birlestir !== null && x.pay !== undefined && adimPaylari(m, adimKimligi(x)).length > 1;
    if (neden) {
      if (birlesir) { setMenu(null); setBirles({ kaynak: id, hedef: null }); return; }
      uyari(neden); return;
    }
    setMenu(null); setTasinan({ id, tut: tutma }); setHedef({ satir: goz === 'T' ? satirKimligi(x) : x.job, S: x.S, gecerli: true });
    // Rotada paralel bölmenin 1. payı taşınır da: kardeşine bırakılırsa birleşir, başka yere bırakılırsa taşınır.
    if (birlesir) setBirles({ kaynak: id, hedef: null });
  }, [onay, birlesOnay, m, tasi, goz, uyari, olcek, birlestir]);
  const fisAdaylari = useCallback((emirId: string): string[] => (emir.get(emirId)?.adimlar[0]?.adaylar ?? []).filter((t) => !t.startsWith('@')), [emir]);
  const tutFis = useCallback((emirId: string): void => {
    const e = emir.get(emirId), ilk = e?.adimlar[0];
    if (onay || !e || !ilk || !planaAl) return;
    if (goz !== 'T') { uyari('Planlamak için Tezgâh görünümüne geçin'); return; }
    if (uzak) { uyari('Planlamak için yakınlaşın'); return; }
    if (e.adimlar.some((a) => m.isler[a.id])) { uyari('Bu emrin bir adımı planda; öteki adımları planlanınca yerleşir'); return; }
    if (!fisAdaylari(emirId).length) { uyari('Bu emrin ilk adımı tezgâhta yapılmıyor'); return; }
    setMenu(null); setTasinan({ id: ilk.id, tut: 0, fis: emirId }); setHedef(null);
  }, [onay, emir, m, planaAl, goz, uyari, fisAdaylari, olcek]);
  // vazgecer: sürükleyerek tutulan iş geçersiz yere bırakılınca tutma biter (yapışarak tutmada iş elde kalır, kişi başka yere tıklar).
  const birlesAc = useCallback((kaynak: string, hedef: string, birakarak = false): void => {
    surukleniyor.current = false;
    if (birakarak) { birlesBirakti.current = true; setTimeout(() => { birlesBirakti.current = false; }, 0); }
    setBirles(null); setTasinan(null); setHedef(null); setMenu(null); setBirlesOnay({ kaynak, hedef });
  }, []);
  const birak = useCallback((vazgecer = false): void => {
    if (onay || birlesOnay) return;
    if (birles) {
      if (birles.hedef !== null) { birlesAc(birles.kaynak, birles.hedef, vazgecer); return; }
      if (!tasinan) { uyari(BIRLES_BOS); if (vazgecer) setBirles(null); return; }
      setBirles(null);
    }
    const birakma = (ileti: string): void => { uyari(ileti); if (vazgecer) { setTasinan(null); setHedef(null); } };
    if (tasinan && uzak) { birakma('Bırakmak için yakınlaşın'); return; }
    if (tasinan?.fis !== undefined) {
      if (!hedef) { birakma('Emri bir tezgâh satırına bırakın'); return; }
      if (!hedef.gecerli) { birakma('Bu emrin ilk adımı bu tezgâhta yapılamaz'); return; }
      const emirId = tasinan.fis;
      setTasinan(null); setHedef(null);
      planaAl?.(emirId, hedef.satir, hedef.S);
      return;
    }
    const x = tasinan ? m.isler[tasinan.id] : undefined;
    if (!x || !hedef || !tasi) { setTasinan(null); setHedef(null); return; }
    if (!hedef.gecerli) { birakma('Bu adım bu tezgâhta yapılamaz'); return; }
    if (hedef.sira && sirala) {
      if (hedef.sira.ret !== null) { setTasinan(null); setHedef(null); sirala.reddedildi(x.id, hedef.sira.ret); return; }
      if (sirala.degisir(x.id, { tezgah: hedef.satir, ...hedef.sira })) setOnay(true); else { setTasinan(null); setHedef(null); }
      return;
    }
    const tezgah = goz === 'T' ? hedef.satir : x.m;
    setTasinan(null); setHedef(null);
    // Çoklu seçimin bir işi bırakılınca hepsi aynı süre kayar; tezgâh değişmez (her iş kendi satırında kalır).
    if (grupKaydir && coklu.size > 1 && coklu.has(x.id)) { if (Math.abs(hedef.S - x.S) > 0.01) grupKaydir(hedef.S - x.S); return; }
    if (tezgah === x.m && Math.abs(hedef.S - x.S) <= 0.01) return;
    // Tek iş: önizleme durur, kişi Uygula ya da Vazgeç der (3531 b).
    setTasinan(tasinan); setHedef(hedef); setOnay(true);
  }, [onay, birlesOnay, birles, birlesAc, tasinan, hedef, m, tasi, planaAl, goz, uyari, grupKaydir, coklu, olcek, sirala]);
  const vazgec = useCallback((): void => { surukleniyor.current = false; setOnay(false); setTasinan(null); setHedef(null); }, []);
  // Onay açıkken iş plandan düşerse ya da taşıma yetkisi kalkarsa çubuk çizilemez; tahta kilitli kalmasın diye taşıma bırakılır.
  useEffect(() => {
    if (!onay || !tasinan) return;
    if (!m.isler[tasinan.id]) { vazgec(); uyari('İş planda yok; taşıma iptal edildi'); } else if (!tasi) { vazgec(); uyari('Taşıma şu an yapılamıyor; iptal edildi'); }
  }, [onay, tasinan, m, tasi, vazgec, uyari]);
  const uygula = useCallback((): void => {
    const x = tasinan ? m.isler[tasinan.id] : undefined;
    if (x && hedef?.sira && sirala) sirala.yaz(x.id, { tezgah: hedef.satir, komsu: hedef.sira.komsu, once: hedef.sira.once });
    else if (x && hedef && tasi) tasi(x.id, goz === 'T' ? hedef.satir : x.m, hedef.S);
    setOnay(false); setTasinan(null); setHedef(null);
  }, [tasinan, hedef, m, tasi, goz, sirala]);

  // 3751: imlecin altındaki kardeş pay: payın çubuğu ya da sol listedeki pay satırının tamamı (dar payda büyük hedef).
  const birlesHedefi = (el: Element | null, kaynak: string): string | null => {
    const k = m.isler[kaynak];
    if (!k || !el) return null;
    const id = el.closest<HTMLElement>('[data-is]')?.dataset['is'] ?? el.closest<HTMLElement>('[data-pay-satir]')?.dataset['paySatir'];
    const y = id === undefined ? undefined : m.isler[id];
    return y?.pay && y.id !== kaynak && adimKimligi(y) === adimKimligi(k) ? y.id : null;
  };
  // Tutulan iş imleci izler: satır imlecin altındaki satırdır, saat imlecin yeri eksi tutulan noktadır (çeyrek saate oturur).
  // 5518: parmakla sürükleme. Dokunmada olayın hedefi hep basılan çubuktur; altındaki satır noktadan bulunur.
  const parmak = useRef<{ kimlik: number; x: number; y: number; dinleme: () => void } | null>(null);
  const parmakKaldir = (): void => { parmak.current?.dinleme(); parmak.current = null; };
  const parmakBas = (ev: ImlecOlayi<HTMLElement>): void => {
    parmakKaldir();
    parmak.current = { kimlik: ev.pointerId, x: ev.clientX, y: ev.clientY, dinleme: dokunmaIptali(ev.pointerId, () => { parmakKaldir(); basilan.current = null; surukleniyor.current = false; setTasinan(null); setHedef(null); setBirles(null); }) };
  };
  const izle = (olay: Pick<ImlecOlayi<HTMLDivElement>, 'clientX' | 'clientY' | 'altKey' | 'target'>): void => {
    if (parmak.current) { parmak.current.x = olay.clientX; parmak.current.y = olay.clientY; }
    const ev = parmak.current ? { clientX: olay.clientX, clientY: olay.clientY, altKey: false, target: document.elementFromPoint(olay.clientX, olay.clientY) ?? olay.target } : olay;
    const b = basilan.current;
    if (!tasinan && b) {
      if (Math.hypot(ev.clientX - b.x, ev.clientY - b.y) < SURUKLE_ESIGI) return;
      basilan.current = null; surukleniyor.current = true;
      if (b.id.startsWith(FIS)) tutFis(b.id.slice(FIS.length)); else tut(b.id, b.tut);
      setTasinan((t) => (t ? { ...t, suruk: true } : t));
      setBirles((t) => (t ? { ...t, suruk: true } : t));
      return;
    }
    if (birles && !birlesOnay) {
      const h = birlesHedefi(ev.target as Element, birles.kaynak);
      if (h !== birles.hedef) setBirles({ ...birles, hedef: h });
      if (!tasinan || h !== null) return;
    }
    if (!tasinan || onay) return;
    const x = m.isler[tasinan.id];
    const satir = (ev.target as Element).closest<HTMLElement>('[data-satir]');
    const alan = satir?.querySelector<HTMLElement>('.tc-pyq-alan');
    if (tasinan.fis !== undefined) {
      if (!satir || !alan) { setHedef(null); return; }
      const t = satir.dataset.satir ?? '';
      setHedef({ satir: t, S: tasimaSaati(m.bas + (ev.clientX - alan.getBoundingClientRect().left) / px, m.simdi), gecerli: fisAdaylari(tasinan.fis).includes(t) });
      return;
    }
    if (!x || !satir || !alan) return;
    const kimlik = satir.dataset.satir ?? '';
    const ham = m.bas + (ev.clientX - alan.getBoundingClientRect().left) / px - tasinan.tut;
    // Açılmış payların satırı `pay:` önekli kimlik taşır (1. payın kimliği adımınkiyle aynı; satır anahtarı tekil kalsın).
    const kendiSatiri = kimlik === `${x.job}>${x.id}` || kimlik === `${x.job}>pay:${x.id}`;
    const gecerli = goz === 'T' ? adaylar(x).includes(kimlik) : kimlik === x.job || kendiSatiri;
    const hedefSatir = goz === 'T' || kendiSatiri ? kimlik : x.job;
    // 5518: imleç başka işin üstündeyse iş sıraya girer. Alt basılıyken ve çoklu seçimde bırakılan saat geçerlidir.
    const imlecS = ham + tasinan.tut;
    if (sirala && gecerli && !ev.altKey && !once && sirayaGirer(x) && !(coklu.size > 1 && coklu.has(x.id))) {
      const u = ustundekiIs(m.isler, kimlik, x.id, imlecS, px);
      if (u) {
        const yer = sabitinArdi(m.isler, x.id, u), h = m.isler[yer.komsu]!;
        yakalanan.current = null; setHiza((l) => (l.length === 0 ? l : []));
        setHedef({ satir: kimlik, S: yer.once ? h.S : h.C, gecerli, sira: { ...yer, ret: sirala.ret(x.id, { tezgah: kimlik, komsu: yer.komsu, once: yer.once }) } });
        return;
      }
    }
    // 3602: Alt basılıyken ya da onaylı plan gösterilirken yakalama ve çizgi yok. Yakalama yalnız ham saati değiştirir; geçerlilik ve komut aynı.
    let S = tasimaSaati(ham, m.simdi);
    if (ev.altKey || once) { yakalanan.current = null; setHiza((h) => (h.length === 0 ? h : [])); } else {
      const noktalar = hizaNoktalari(m, x.id, hedefSatir, goz === 'T', coklu.size > 1 && coklu.has(x.id) ? coklu : undefined);
      const onceki = yakalanan.current?.satir === hedefSatir ? yakalanan.current.y : null;
      const r = hizalaYakala(ham, x.C - x.S, noktalar, px, onceki);
      yakalanan.current = r.yakalanan ? { satir: hedefSatir, y: r.yakalanan } : null;
      S = tasimaSaati(r.S, m.simdi);
      const c = hizaCizgileri(S, x.C - x.S, noktalar, px);
      const anahtar = (l: HizaCizgisi[]): string => l.map((q) => `${q.kenar}${String(q.saat)}${q.hizali ? '!' : ''}`).join('|');
      setHiza((h) => (anahtar(h) === anahtar(c) ? h : c));
    }
    setHedef({ satir: hedefSatir, S, gecerli });
  };

  useEffect(() => { if (!tasinan) { yakalanan.current = null; setHiza((h) => (h.length === 0 ? h : [])); } }, [tasinan]);
  const birakSon = useRef(birak), izleSon = useRef(izle);
  useEffect(() => { birakSon.current = birak; izleSon.current = izle; });
  // Parmak kenarda durunca tahta kayar; hedef altından geçen satıra göre yenilenir.
  const parmaklaSuruyor = tasinan?.suruk === true && !onay && parmak.current !== null;
  useEffect(() => {
    if (!parmaklaSuruyor) return undefined;
    const yer = () => ({ x: parmak.current?.x ?? -1, y: parmak.current?.y ?? -1 });
    return kenarDongusu(yer, () => { const p = yer(); if (kap.current) izleSon.current({ clientX: p.x, clientY: p.y, altKey: false, target: kap.current }); });
  }, [parmaklaSuruyor]);
  useEffect(() => () => { parmak.current?.dinleme(); }, []);
  useEffect(() => {
    const kaldir = (): void => {
      const p = parmak.current;
      parmak.current?.dinleme(); parmak.current = null;
      basilan.current = null;
      if (!surukleniyor.current) return;
      surukleniyor.current = false;
      // Parmak tahtanın dışında kalktıysa taşınmaz.
      if (p !== null && !kap.current?.contains(document.elementFromPoint(p.x, p.y))) { setTasinan(null); setHedef(null); setBirles(null); return; }
      birakSon.current(true);
    };
    document.addEventListener('pointerup', kaldir);
    return () => { document.removeEventListener('pointerup', kaldir); };
  }, []);

  // Sürüklenen işin etkisi: imleç durunca sunucuya sorulur; cevap geldiğinde yer değiştiyse atılır.
  const tasinanId = tasinan && tasinan.fis === undefined ? tasinan.id : null;
  const etkiAnahtari = tasinanId && hedef?.gecerli && !hedef.sira && onizle ? `${tasinanId}|${hedef.satir}|${String(hedef.S)}` : null;
  const etkiSon = useRef<string | null>(null);
  useEffect(() => {
    etkiSon.current = etkiAnahtari;
    if (!etkiAnahtari || !onizle || !tasinanId || !hedef) { setEtki(null); return undefined; }
    const x = m.isler[tasinanId];
    if (!x) return undefined;
    const tezgah = goz === 'T' ? hedef.satir : x.m, S = hedef.S, anahtar = etkiAnahtari;
    const t = setTimeout(() => {
      void onizle(tasinanId, tezgah, S).then((oz) => {
        if (etkiSon.current !== anahtar || !oz) return;
        const kayan: Record<string, number> = {}, yeni: Record<string, { S: number; C: number }> = {};
        for (const y of oz.isler) if (y.tur !== 'tasinan' && y.tezgah === y.eskiTezgah && Math.abs(y.S - y.eskiS) > 0.01) { kayan[y.isId] = y.S - y.eskiS; yeni[y.isId] = { S: y.S, C: y.C }; }
        const kendi = oz.gecerli ? oz.isler.find((y) => y.tur === 'tasinan' && y.isId === tasinanId) : undefined;
        setEtki({ anahtar, gecerli: oz.gecerli, ileti: oz.ileti, oturan: kendi ? { S: kendi.S, C: kendi.C } : null, kayan, yeni, geciken: gecikenler(oz.isler, m.isler, emir) });
      });
    }, ETKI_BEKLE);
    return () => { clearTimeout(t); };
  }, [etkiAnahtari]);
  const etkiNe = etki && etki.anahtar === etkiAnahtari ? etki : null;
  // Öncül, duruş ya da vardiya yüzünden iş bırakılan saate değil sonrasına oturabilir: yazılan saat sunucunun yerleştireceği saattir. Toplu
  // kaydırmada önizleme tek işindir, orada imlecin saati kalır.
  const oturan = tasinanId && !(coklu.size > 1 && coklu.has(tasinanId)) ? etkiNe?.oturan ?? null : null;
  const yazilanS = hedef ? oturan?.S ?? hedef.S : 0;

  useEffect(() => {
    const tus = (ev: KeyboardEvent): void => {
      if (ev.key === 'Escape' && balon && !tasinan && !menu) { ev.stopPropagation(); setBalon(null); return; }
      if (ev.key === 'Escape' && (tasinan || menu || birles || birlesOnay)) { ev.stopPropagation(); surukleniyor.current = false; setOnay(false); setTasinan(null); setHedef(null); setMenu(null); setBirles(null); setBirlesOnay(null); return; }
      if (onay || birlesOnay) return;
      if (yazimda() || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key !== ' ' || uzak) return;
      if (tasinan) { ev.preventDefault(); birak(); return; }
      // Odak başka bir düğmedeyken Space o düğmenindir; imleç bir işin üstündeyse iş tutulur.
      const odakDugme = /^(BUTTON|A|SUMMARY)$/.test(document.activeElement?.tagName ?? '') && !document.activeElement?.closest('.tc-pyq-is, .tc-pyq-fis');
      const id = imlecteki.current ?? (odakDugme ? null : secIs);
      if (id?.startsWith(FIS)) { ev.preventDefault(); tutFis(id.slice(FIS.length)); return; }
      if (id && m.isler[id]) { ev.preventDefault(); tut(id); return; }
      // Seçili plansız emir de Space ile tutulur.
      if (!id && !odakDugme && planaAl && secEmir && emir.get(secEmir)?.durum === 'plansiz') { ev.preventDefault(); tutFis(secEmir); }
    };
    document.addEventListener('keydown', tus, true);
    return () => { document.removeEventListener('keydown', tus, true); };
  }, [tasinan, menu, onay, balon, tut, tutFis, birak, secIs, secEmir, emir, planaAl, m, olcek, birles, birlesOnay]);

  // Balon dışına basınca kapanır (tahtanın dışı da; içerideki basış tahtanın tık yakalayıcısındadır).
  useEffect(() => {
    if (!balon) return undefined;
    const bas = (ev: PointerEvent): void => { if (!(ev.target as Element | null)?.closest?.('.tc-pyq-tahta')) setBalon(null); };
    document.addEventListener('pointerdown', bas, true);
    return () => { document.removeEventListener('pointerdown', bas, true); };
  }, [balon]);
  useEffect(() => { if (balon && !balon.satir && !m.isler[balon.id]) setBalon(null); }, [balon, m]);
  const balonAc = (id: string, el: HTMLElement, satir?: true): void => {
    if (balon?.id === id) { setBalon(null); return; }
    const k = ic.current?.getBoundingClientRect(), b = el.getBoundingClientRect();
    setBalon({ id, x: b.left + b.width / 2 - (k?.left ?? 0), y: b.top - (k?.top ?? 0), alt: b.bottom - (k?.top ?? 0), ...(satir ? { satir } : {}) });
  };
  // Balon işarete ortalanır, ama tahtanın görünen genişliğinden taşmaz (768'de sağ kenardaki işaret): sol kenar görünen alana sıkıştırılır, ok
  // işaretin altında kalır. Üstte yer yoksa (ilk satır; yapışık saat ekseni dahil) balon işaretin altında açılır, ok yukarı bakar.
  const balonYerlestir = (el: HTMLElement, x: number, ust: number, alt: number): void => {
    const k = kap.current, pay = 8;
    if (k) el.style.setProperty('--balon-en', `${String(Math.max(0, k.clientWidth - 2 * pay))}px`);
    const en = el.offsetWidth;
    const sol0 = k ? k.scrollLeft + pay : -Infinity, sag0 = k ? k.scrollLeft + k.clientWidth - pay : Infinity;
    const sol = Math.max(sol0, Math.min(x - en / 2, sag0 - en));
    el.style.setProperty('--x', `${String(Math.round(sol))}px`);
    const eksen = k?.querySelector<HTMLElement>('.tc-pyq-eksen')?.offsetHeight ?? 0;
    const asagi = k !== null && ust - el.offsetHeight - pay < k.scrollTop + eksen;
    el.toggleAttribute('data-asagi', asagi);
    el.style.setProperty('--y', `${String(Math.round(asagi ? alt : ust))}px`);
    el.style.setProperty('--ok', `${String(Math.round(Math.max(pay, Math.min(en - pay, x - sol))))}px`);
  };
  // 3808: seçili adımın kartı çubuğun satırının altında (yer yoksa üstünde) durur; satırı hiç örtmez, altındaki en çok 2 satırla kesişir. Ekranda sabittir (gövdeye taşınır:
  // tahtanın kaydırma alanı onu kırpmaz) ve sol tablonun üstüne binmez. Çubuk görünür zaman alanının dışındaysa kart gizlenir (satıra basınca tahta çubuğa kayar).
  // Görünen dikey aralık: ekran ile tahtayı saran tüm kaydırma kaplarının kesişimi (üst sayfa, sekme şeridini ve sarı üst çubuğu örtmesin).
  const gorunenDikey = (k: HTMLElement): { ust: number; alt: number } => {
    let ust = 0, alt = document.documentElement.clientHeight;
    for (let a = k.parentElement; a && a !== document.body; a = a.parentElement) {
      const oy = getComputedStyle(a).overflowY;
      if (oy === 'auto' || oy === 'scroll' || oy === 'hidden') { const r = a.getBoundingClientRect(); ust = Math.max(ust, r.top); alt = Math.min(alt, r.bottom); }
    }
    return { ust, alt };
  };
  const kartYerlestir = (el: HTMLElement, isId: string): void => {
    const k = kap.current, cubuk = k?.querySelector<HTMLElement>(`[data-is="${tirnakIci(isId)}"]`);
    if (!k || !cubuk) { el.hidden = true; return; }
    el.hidden = false;
    // Liste sütununun sağı: çubuğun kendi satırındaki yapışkan sütundan ölçülür (başlıktaki ilk sütun tablo kipinde 0 genişlik verebilir).
    const bh = cubuk.closest('.tc-pyq-satir')?.querySelector<HTMLElement>(':scope > .tc-pyq-bas') ?? k.querySelector<HTMLElement>('.tc-pyq-bas');
    const kr = k.getBoundingClientRect(), pay = 8, listeSag = Math.max(bh?.getBoundingClientRect().right ?? 0, kr.left + (bh?.offsetWidth ?? 0), 0);
    const ekranEn = document.documentElement.clientWidth, gd = gorunenDikey(k), ekranBoy = gd.alt;
    const c = cubuk.getBoundingClientRect(), gl = Math.max(c.left, listeSag), gr = Math.min(c.right, kr.right, ekranEn), gt = Math.max(c.top, kr.top, gd.ust), gb = Math.min(c.bottom, kr.bottom, ekranBoy);
    if (gr - gl < pay || gb - gt < pay) { el.hidden = true; return; }
    const satir = (cubuk.closest('.tc-pyq-satir') ?? cubuk).getBoundingClientRect();
    const sag = Math.min(kr.right, ekranEn) - pay, sol = listeSag + pay;
    // 4344: kart Gantt alanının görünen enine yayılan ince şerittir (geniş alanda tek satır); çubuğun yanına değil tahtanın görünen alt
    // kenarına oturur, seçili satır oradaysa saat ekseninin hemen altına. Seçili çubuğu, oklarını ve hiza çizgilerinin tarihlerini örtmez.
    const seritEn = sag - sol;
    el.toggleAttribute('data-serit', seritEn >= SERIT_EN_AZ);
    if (seritEn >= SERIT_EN_AZ) el.style.setProperty('--kart-en', `${String(Math.round(seritEn))}px`); else el.style.removeProperty('--kart-en');
    const en = el.offsetWidth, boy = el.offsetHeight;
    // Gantt alanı karta dar ise (768) kart ekranın içinde kalır ve tablonun sağ kenarına biner.
    const solX = sag - en >= sol ? sol : Math.max(pay, ekranEn - pay - en);
    const eksen = k.querySelector<HTMLElement>('.tc-pyq-eksen')?.offsetHeight ?? 0;
    const ust = Math.max(kr.top, gd.ust) + eksen + pay, alt = Math.min(kr.bottom, ekranBoy) - pay;
    // Tahta kısaysa (az satır) kart satırın altında ekranın içinde kalır; eksenin üstüne çıkmaz (tarihleri örtmez).
    const altKenar = alt - boy, ekranAlt = ekranBoy - pay;
    const y = satir.bottom + pay <= altKenar ? altKenar : satir.top - pay >= ust + boy ? ust : satir.bottom + 2 + boy <= ekranAlt ? satir.bottom + 2 : Math.max(ust, Math.min(satir.bottom + 2, ekranAlt - boy));
    el.style.setProperty('--x', `${String(Math.round(solX))}px`);
    el.style.setProperty('--y', `${String(Math.round(y))}px`);
  };
  // 3681: bölünmüş adımın özet satırının çubuğu yoktur; basınca paylar açılır ve tahta ilk payın çubuğuna kayar (kanca sırası için erken tanımlıdır).
  const cubugaKaydir = (isId: string): boolean => {
    const cubuk = kap.current?.querySelector<HTMLElement>(`[data-is="${tirnakIci(isId)}"]`);
    if (!cubuk) return false;
    if (typeof cubuk.scrollIntoView === 'function') cubuk.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    // Çubuk sol bölmenin (sticky tablo) hemen sağına yaklaşır: pano sağına sığar, tablonun altında kalmaz.
    const k = kap.current, ik = ic.current?.getBoundingClientRect();
    if (k && ik && typeof k.scrollTo === 'function') {
      const bas = k.querySelector<HTMLElement>('.tc-pyq-bas')?.offsetWidth ?? 0, b = cubuk.getBoundingClientRect();
      k.scrollTo({ left: Math.max(0, b.left - ik.left - bas - 24), behavior: 'smooth' });
    }
    return true;
  };
  const kaydirBekleyen = useRef<string | null>(null);
  useEffect(() => { const id = kaydirBekleyen.current; if (id !== null && cubugaKaydir(id)) kaydirBekleyen.current = null; });
  const panoOge = useRef<{ el: HTMLElement; id: string } | null>(null), panoYeni = useRef(kartYerlestir);
  panoYeni.current = kartYerlestir;
  useEffect(() => {
    const k = kap.current;
    if (!k || secIs === null) return undefined;
    let kare = 0, bosta = 0;
    const yeni = (): void => {
      cancelAnimationFrame(kare); clearTimeout(bosta);
      kare = requestAnimationFrame(() => { if (panoOge.current) panoYeni.current(panoOge.current.el, panoOge.current.id); });
      bosta = window.setTimeout(() => { if (panoOge.current) panoYeni.current(panoOge.current.el, panoOge.current.id); }, 150);
    };
    k.addEventListener('scroll', yeni, { passive: true });
    window.addEventListener('scroll', yeni, { capture: true, passive: true });
    window.addEventListener('resize', yeni);
    return () => { cancelAnimationFrame(kare); clearTimeout(bosta); k.removeEventListener('scroll', yeni); window.removeEventListener('scroll', yeni, { capture: true }); window.removeEventListener('resize', yeni); };
  }, [secIs]);
  const gelenYazisi = (l: readonly Degisiklik[]): string => l.map((d) => `${BASLIK_ADI[d.baslik]}: ${d.ne}`).join(' · ');

  const hucreli = hucreKipi(goz, olcek, px) && !isi;
  const hucreGunleri = useMemo(() => {
    if (!hucreli) return null;
    const gec = new Set(m.emirler.filter((e) => e.durum === 'gec').map((e) => e.id));
    return new Map(m.tezgahlar.filter((t) => !t.fason).map((t) => [t.id, tezgahGunleri(cx, m, t.id, gec)]));
  }, [hucreli, cx, m]);
  // 3808: küçük kart ve kenar panosu. Seçili adım sürüklenmiyorsa ve menü, birleştirme ya da hücre kipi açık değilse gösterilir.
  // Bölme önizlemesi (salt okunur, 3792) sürerken kart açılmaz: onay çubuğu ve taslak çubuklar tahtanın işidir.
  const panoIs = secIs !== null && !tasinan && !menu && !birles && !birlesOnay && !hucreli && !bolOn ? m.isler[secIs] : undefined;
  const panoEmir = panoIs ? emir.get(panoIs.job) : undefined;
  const kartAcik = panoIs !== undefined && panoEmir !== undefined && panoKapali !== panoIs.id && !kenar;
  // Sürükleme (ya da pay birleştirme) başlayınca kart kapanır; bırakınca yeniden açılmaz.
  useEffect(() => { if ((tasinan || birles) && secIs !== null) setPanoKapali(secIs); }, [tasinan, birles, secIs]);
  // Tek kapatma kuralı: Esc ve boş tık yalnız kartı (ya da kenarı) kapatır, seçim kalır; kart yokken ikinci Esc seçimi bırakır. Odak başka bir kontroldeyse (açılır menü,
  // alan) ya da başka bir panel/pencere açıksa Esc onlarındır.
  useEffect(() => {
    const tus = (ev: KeyboardEvent): void => {
      if (ev.key !== 'Escape' || secIs === null || tasinan || menu || birles || birlesOnay || balon || onay || yazimda()) return;
      const odak = document.activeElement;
      if (odak && odak !== document.body && !odak.closest('.tc-pyq-tahta, .tc-pyq-pano, .tc-pyq-ozet-pano, [data-adim-satiri]')) return;
      if (kartAcik || kenar) {
        ev.stopPropagation();
        const kartta = odak !== null && odak.closest('.tc-pyq-pano') !== null;
        setKenar(false); setPanoKapali(secIs);
        if (kartta) kap.current?.querySelector<HTMLElement>(`[data-is="${tirnakIci(secIs)}"]`)?.focus({ preventScroll: true });
        return;
      }
      if (document.querySelector('.tc-pyq-ayrinti:not(.tc-pyq-ozet-pano), [role="dialog"], [role="alertdialog"]')) return;
      ev.stopPropagation(); sec(null, null); secimiKaldir?.();
    };
    document.addEventListener('keydown', tus, true);
    return () => { document.removeEventListener('keydown', tus, true); };
  }, [secIs, tasinan, menu, birles, birlesOnay, balon, onay, sec, secimiKaldir, kartAcik, kenar]);
  useEffect(() => {
    if (!kartAcik || secIs === null) return undefined;
    const bas = (ev: PointerEvent): void => { if (!(ev.target as Element | null)?.closest?.('.tc-pyq-pano, .tc-pyq-is, .tc-pyq-menu')) setPanoKapali(secIs); };
    document.addEventListener('pointerdown', bas, true);
    return () => { document.removeEventListener('pointerdown', bas, true); };
  }, [kartAcik, secIs]);
  useEffect(() => {
    if (ipucu === null) return undefined;
    window.addEventListener('scroll', ipucuGit, { capture: true, passive: true });
    return () => { window.removeEventListener('scroll', ipucuGit, { capture: true }); };
  }, [ipucu === null]);
  // İpucu çubuğun üstünde (yer yoksa altında) tek satırdır; ekranın içinde kalır.
  const ipucuYerlestir = (el: HTMLElement, i: { sol: number; ust: number; alt: number }): void => {
    const pay = 8, en = el.offsetWidth, boy = el.offsetHeight, ekranEn = document.documentElement.clientWidth;
    el.style.setProperty('--x', `${String(Math.round(Math.max(pay, Math.min(i.sol, ekranEn - en - pay))))}px`);
    el.style.setProperty('--y', `${String(Math.round(i.ust - boy - 4 >= pay ? i.ust - boy - 4 : i.alt + 4))}px`);
  };
  const hucreSecili = o.hucreSecili ?? null, hucreAc = o.hucreAc ?? null;
  // Arayüz 3c Z3: hücre ağı tek Tab durağıdır (gezici tabIndex); oklar gün ve tezgâh arasında, Home/End satırın başı ve sonu.
  const [hucreOdak, setHucreOdak] = useState<string | null>(null);
  const hucreDurak = (sira: readonly string[]): string | null => {
    const gecerli = (k: string | null): k is string => {
      if (k === null) return false;
      const [id, g] = k.split('|');
      const x = hucreGunleri?.get(id ?? '')?.[Number(g)];
      return sira.includes(id ?? '') && x !== undefined && hucreEtkin(x);
    };
    if (gecerli(hucreOdak)) return hucreOdak;
    const sec = hucreSecili ? `${hucreSecili.tezgah}|${String(Math.round((hucreSecili.a - m.bas) / 24))}` : null;
    if (gecerli(sec)) return sec;
    for (const id of sira) { const i = (hucreGunleri?.get(id) ?? []).findIndex(hucreEtkin); if (i >= 0) return `${id}|${String(i)}`; }
    return null;
  };
  const hucreGez = (ev: TusOlayi<HTMLButtonElement>, sira: readonly string[], id: string, gun: number) => {
    const gunler = (t: string) => hucreGunleri?.get(t) ?? [];
    const yakin = (t: string, h: number): number => {
      const l = gunler(t); let en = -1;
      l.forEach((x, i) => { if (hucreEtkin(x) && (en < 0 || Math.abs(i - h) < Math.abs(en - h))) en = i; });
      return en;
    };
    const ara = (t: string, bas: number, adim: number): number => { const l = gunler(t); for (let i = bas; i >= 0 && i < l.length; i += adim) if (hucreEtkin(l[i]!)) return i; return -1; };
    let hedef: [string, number] | null = null;
    const r = sira.indexOf(id);
    if (ev.key === 'ArrowRight') { const i = ara(id, gun + 1, 1); if (i >= 0) hedef = [id, i]; }
    else if (ev.key === 'ArrowLeft') { const i = ara(id, gun - 1, -1); if (i >= 0) hedef = [id, i]; }
    else if (ev.key === 'Home') { const i = ara(id, 0, 1); if (i >= 0) hedef = [id, i]; }
    else if (ev.key === 'End') { const i = ara(id, gunler(id).length - 1, -1); if (i >= 0) hedef = [id, i]; }
    else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const adim = ev.key === 'ArrowDown' ? 1 : -1;
      for (let j = r + adim; j >= 0 && j < sira.length; j += adim) { const t = sira[j]!, i = yakin(t, gun); if (i >= 0) { hedef = [t, i]; break; } }
    } else return;
    ev.preventDefault(); ev.stopPropagation();
    if (!hedef) return;
    const k = `${hedef[0]}|${String(hedef[1])}`;
    setHucreOdak(k);
    const kok = ev.currentTarget.closest('.tc-pyq-tahta') ?? document;
    [...kok.querySelectorAll<HTMLElement>('[data-hucre]')].find((el) => el.dataset.hucre === k)?.focus();
  };
  const gunHucreleri = (r: { kimlik: string; bas: string }, sira: readonly string[], durak: string | null) => (hucreGunleri?.get(r.kimlik) ?? []).map((g) => {
    const ad = hucreAdi(r.bas, zaman(g.a).slice(0, 5), g), secili = hucreSecili?.tezgah === r.kimlik && hucreSecili.a === g.a;
    const dar = 24 * px < HUCRE_SAYI_EN, ince = 24 * px < HUCRE_ROZET_EN, k = `${r.kimlik}|${String(g.gun)}`;
    return (
      <button
        type="button" key={g.gun} className="tc-pyq-hucre tc-pyq-gunhucre" data-hucre={k} data-yuk={yukSinifi(g)} title={ad} aria-label={ad}
        data-durus={g.duruslar.length === 0 ? undefined : g.duruslar.some((d) => !d.ariza) ? 'plan' : 'ariza'} data-secili={secili ? '' : undefined}
        aria-expanded={hucreAc ? secili : undefined} aria-controls={hucreAc && secili ? 'tc-pyq-hpanel' : undefined} disabled={!hucreEtkin(g)} tabIndex={k === durak ? 0 : -1}
        ref={(el) => { yerYaz(el, (g.a - m.bas) * px + 1, 24 * px - 2); }} onClick={(ev) => { setHucreOdak(k); hucreAc?.(r.kimlik, g.a, ev.currentTarget); }}
        onFocus={() => { if (hucreOdak !== k) setHucreOdak(k); }} onKeyDown={(ev) => { hucreGez(ev, sira, r.kimlik, g.gun); }}
      >
        <i ref={(el) => { el?.style.setProperty('--oran', String(Math.min(1, (g.yuzde ?? 0) / 100))); }} />
        {!dar && g.yuzde !== null && <span className="tc-pyq-gunhucre-sayi" aria-hidden="true">{g.yuzde}</span>}
        {g.gec > 0 && <small className="tc-pyq-gunhucre-gec" data-ince={ince ? '' : undefined} aria-hidden="true">{ince ? null : g.gec}</small>}
      </button>
    );
  });
  // Görünen aralık: kaydırma sol kenarı bas saatidir (yapışık ad sütunu hariç; açılıştaki kaydırmayla aynı hesap).
  const pencereDeposu = o.pencereDeposu ?? null;
  const bildirSira = useRef(0);
  // Çubuk yazısı görünür alanın solunda kalmasın: kaydırılan miktar tahtaya yazılır, CSS çubuğun gizli başı kadar yazıyı içeri alır.
  const kaydirildi = useCallback((): void => {
    const k = kap.current; if (!k) return;
    k.style.setProperty('--tahta-sol', `${String(Math.round(k.scrollLeft))}px`);
  }, []);
  const pencereyiBildir = useCallback((): void => {
    const k = kap.current; if (!k || !pencereDeposu) return;
    cancelAnimationFrame(bildirSira.current);
    bildirSira.current = requestAnimationFrame(() => {
      const ad = k.querySelector<HTMLElement>('.tc-pyq-bas')?.offsetWidth ?? 0, S = m.bas + k.scrollLeft / px;
      pencereDeposu.yaz(S, S + Math.max(0, k.clientWidth - ad) / px);
    });
  }, [pencereDeposu, m.bas, px]);
  useEffect(() => {
    pencereyiBildir();
    const k = kap.current;
    if (!k || !pencereDeposu) return undefined;
    // Şerit tahtayı doğrudan kaydırır (durum yok, Kokpit yeniden çizilmez); kaydırma olayı pencereyi geri bildirir.
    pencereDeposu.kaydiriciKur((S) => {
      const left = Math.max(0, (S - m.bas) * px);
      if (typeof k.scrollTo === 'function') k.scrollTo({ left }); else k.scrollLeft = left;
    });
    const izleyen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => { pencereyiBildir(); });
    izleyen?.observe(k);
    return () => { izleyen?.disconnect(); cancelAnimationFrame(bildirSira.current); pencereDeposu.kaydiriciKur(null); };
  }, [pencereyiBildir, pencereDeposu, olcek, m.bas, px]);
  // Açılışta şimdi görünür; istenen iş görünüme gelir.
  useEffect(() => {
    const k = kap.current; if (!k || typeof k.scrollTo !== 'function') return;
    // 4233 D2: şimdi kapalı saatteyse ilk açık vardiyanın başı; ilk vardiya şimdiyle aynı ekranın sol yarısına sığıyorsa (ya da en bilinmiyorsa) şimdi.
    // Pay tek kuraldır: hedefin ODAK_PAYI piksel solu; tahta planın başından önceye kaymaz.
    const acilis = acilisAni(m.acik, m.simdi), hedef = odak ?? ((acilis - m.simdi) * px < (k.clientWidth || Infinity) / 2 ? m.simdi : acilis);
    k.scrollTo({ left: Math.max(0, (hedef - m.bas) * px - ODAK_PAYI) });
    // Ölçek değişince şimdiye (ya da istenen güne) dönülür; plan yenilenince kaydırma korunur.
  }, [px, odak]);
  useEffect(() => {
    const el = goster ? kap.current?.querySelector<HTMLElement>(`[data-is="${CSS.escape(goster)}"]`) : null;
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [goster, goz, olcek]);
  const oneriAnahtari = oneri ? `${oneri.isId}|${oneri.tezgah}|${String(oneri.baslangic)}` : null;
  useEffect(() => {
    const el = oneriAnahtari ? kap.current?.querySelector<HTMLElement>('[data-oneri]') : null;
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [oneriAnahtari, goz, olcek]);

  const bosYerAnahtari = yerlestirme ? JSON.stringify(yerlestirme.yerler) : null;
  useEffect(() => {
    const el = bosYerAnahtari ? kap.current?.querySelector<HTMLElement>('[data-bos-yer][data-ilk]') : null;
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [bosYerAnahtari, olcek]);

  // Hook erken dönüşten (Yıl ölçeği) önce durur; sonra olursa ölçek değişince sayfa çöker.
  // Kümeye basınca küme düğmesi kalkar; odak aralığın ilk işine geçer (klavye kullanıcısı sayfa başına düşmesin).
  const kumedenOdak = useRef<string | null>(null);
  useEffect(() => {
    const id = kumedenOdak.current;
    if (!id) return;
    const el = kap.current?.querySelector<HTMLButtonElement>(`[data-is="${tirnakIci(id)}"]`);
    if (el) { kumedenOdak.current = null; el.focus({ preventScroll: true }); }
  });
  // Tezgâhın kapalı saatleri (açık pencerelerin tümleyeni) taralı çizilir; penceresi bilinmeyen tezgâh ve fason satırı çizilmez.
  const kapali = useMemo(() => {
    const k = new Map<string, [number, number][]>();
    if (goz !== 'T' || uzak) return k;
    for (const t of m.tezgahlar) {
      const acik = m.acik[t.id];
      if (t.fason || !acik || acik.length === 0) continue;
      const l: [number, number][] = []; let son = m.bas;
      for (const [a, b] of acik) { if (b <= m.bas) continue; if (a >= m.son) break; if (a > son + 0.01) l.push([son, Math.min(a, m.son)]); son = Math.max(son, b); }
      if (son < m.son - 0.01) l.push([son, m.son]);
      k.set(t.id, l);
    }
    return k;
  }, [m, goz, olcek]);
  // Tezgâh adının altındaki çubuk: önümüzdeki yedi günün yükü (plan saati / açık saat).
  const yuk = useMemo(() => {
    const k = new Map<string, { oran: number; yuzde: number; sinif: string | undefined; yazi: string }>();
    if (goz !== 'T' || olcek === 'Y') return k;
    const isler = Object.values(m.isler);
    for (const t of m.tezgahlar) {
      if (t.fason) continue;
      // Kişinin vardiyası tektir: yükü bütün istasyonlarındaki işleridir.
      const y = [t.id, ...(kaynak?.satirlar.get(t.id)?.otekiler ?? [])].map((id) => aralikYuku(cx, isler, id, bugunBasi(m), bugunBasi(m) + 7 * 24)).reduce((a, b) => ({ acik: a.acik, plan: a.plan + b.plan })), yuzde = yukYuzdesi(y);
      if (yuzde !== null) k.set(t.id, { oran: Math.min(1, yuzde / 100), yuzde, sinif: yukSinifi(y), yazi: ` · 7 günde %${String(yuzde)} dolu${kaynak?.satirlar.get(t.id)?.otekiler.length ? ' (bütün istasyonları)' : ''}` });
    }
    return k;
  }, [m, cx, goz, olcek, kaynak]);
  const gunSayisi = Math.round((m.son - m.bas) / 24);
  const saatAdimi = eksenSaatAdimi(uzak, px);
  const gunler = Array.from({ length: gunSayisi }, (_, g) => g);
  // Şimdi etiketinin örttüğü saat yazısı gizlenir: yarısı görünen saat ("Şimdi 07:002") yanlış okunur (4140). Etiketin eni yazı boyuyla
  // değişir, bu yüzden çizimden sonra ölçülür.
  const eksenKap = useRef<HTMLDivElement>(null);
  // 4344: odak tarihleri eksenin alt sırasındadır: başlangıç çizginin solunda, bitiş sağında. Görünen alana sığmayan yazı çizginin öbür
  // yanına geçer; çizgi görünen alanın dışındaysa yazı kenarda durur ve yönünü gösterir (data-tasma). Sonra örtülen saat yazıları gizlenir.
  const eksenEtiketleri = useCallback((): void => {
    const k = eksenKap.current, t = kap.current;
    if (!k || !t) return;
    const alan = k.querySelector<HTMLElement>(':scope > .tc-pyq-alan')?.getBoundingClientRect();
    if (alan) {
      const sol = Math.max(k.querySelector<HTMLElement>(':scope > .tc-pyq-bas')?.getBoundingClientRect().right ?? 0, t.getBoundingClientRect().left);
      const sag = t.getBoundingClientRect().left + t.clientWidth;
      const odakEtleri = [...k.querySelectorAll<HTMLElement>('.tc-pyq-odak-et')];
      const yerlestir = (): boolean => {
        const yer = odakEtleri.map((et) => {
          const cizgi = alan.left + Number(et.dataset.cizgi ?? 0), bas = et.dataset.kenar === 'bas';
          // Ok yazının enini değiştirir: önce çizginin görünen alanda olup olmadığı yazılır, sonra ölçülür.
          const tasma = bas && cizgi < sol ? 'sol' : !bas && cizgi > sag ? 'sag' : null;
          if (tasma) et.dataset.tasma = tasma; else delete et.dataset.tasma;
          const en = et.offsetWidth;
          let x = bas ? cizgi - en : cizgi;
          if (bas && x < sol) x = Math.max(sol, cizgi);
          if (!bas && x + en > sag) x = Math.min(sag - en, cizgi - en);
          return { et, x, en };
        });
        // İki yazı üst üste binerse bitiş başlangıcın sağına, sığmazsa başlangıç bitişin soluna kayar; o da olmazsa sığmadı.
        const [b, c] = yer;
        let sigdi = true;
        if (b && c && b.x + b.en > c.x && c.x + c.en > b.x) {
          if (b.x + b.en + 2 + c.en <= sag) c.x = b.x + b.en + 2; else if (c.x - 2 - b.en >= sol) b.x = c.x - 2 - b.en; else sigdi = false;
        }
        for (const y of yer) y.et.style.setProperty('--x', `${String(Math.round(y.x - alan.left))}px`);
        return sigdi;
      };
      // Dar alanda (768'de kısa Gantt) tarihler kısalır: gün yazısı düşer, saat kalır.
      for (const et of odakEtleri) delete et.dataset.kisa;
      if (!yerlestir()) { for (const et of odakEtleri) et.dataset.kisa = ''; yerlestir(); }
    }
    const odakKutulari = [...k.querySelectorAll('.tc-pyq-odak-et')].map((et) => et.getBoundingClientRect());
    const simdiEt = k.querySelector<HTMLElement>('.tc-pyq-simdi-et');
    if (simdiEt) {
      simdiEt.removeAttribute('data-ortulu');
      const r = simdiEt.getBoundingClientRect();
      simdiEt.toggleAttribute('data-ortulu', odakKutulari.some((e) => r.right + 4 > e.left && r.left - 4 < e.right && r.bottom > e.top && r.top < e.bottom));
    }
    const etler = [...(simdiEt && !simdiEt.hasAttribute('data-ortulu') ? [simdiEt.getBoundingClientRect()] : []), ...odakKutulari];
    for (const s of k.querySelectorAll<HTMLElement>('.tc-pyq-saat')) {
      const b = s.getBoundingClientRect();
      s.toggleAttribute('data-ortulu', etler.some((e) => b.right > e.left && b.left < e.right));
    }
  }, []);
  useLayoutEffect(eksenEtiketleri, [px, m.bas, m.simdi, gunSayisi, uzak, odakHiza?.S, odakHiza?.C, eksenEtiketleri]);
  // 4151: Emirler ve Tezgâhlar tahtası kendi içinde değil sayfayla kayar (3493 b); eksenin yapışıklığı yalnız tahtanın kendi kaydırmasını
  // görür. Sayfa kayınca eksen, kaydıran kabın üst kenarında kalacak kadar aşağı itilir; tahtanın sonunda durur.
  // Dinleyici bir kez kurulur (kaydırma olayı yakalama evresinde, hangi kap kayarsa kaysın); tahta ve eksen her ölçümde yeniden okunur, çünkü
  // görünüm değişince (Ay, Yıl) başka öğeler çizilir. Her çizimden sonra bir ölçüm istenir: yerleşim değişmiş olabilir.
  const eksenIste = useRef<() => void>(() => undefined);
  useEffect(() => {
    let istek = 0;
    const yaz = () => {
      istek = 0;
      const k = kap.current, e = eksenKap.current;
      if (!k || !e) return;
      if (k.scrollHeight > k.clientHeight + 1) { e.style.removeProperty('--eksen-kay'); e.removeAttribute('data-kayik'); return; }
      let kabi: HTMLElement | null = k.parentElement;
      while (kabi && !/(auto|scroll)/.test(getComputedStyle(kabi).overflowY)) kabi = kabi.parentElement;
      const ust = kabi ? kabi.getBoundingClientRect().top + kabi.clientTop : 0, t = k.getBoundingClientRect();
      const kay = Math.max(0, Math.min(ust - t.top - k.clientTop, k.clientHeight - e.offsetHeight));
      if (kay > 0) e.style.setProperty('--eksen-kay', `${String(kay)}px`); else e.style.removeProperty('--eksen-kay');
      e.toggleAttribute('data-kayik', kay > 0);
    };
    const iste = () => { if (!istek) istek = requestAnimationFrame(yaz); };
    eksenIste.current = iste;
    yaz();
    window.addEventListener('scroll', iste, { capture: true, passive: true });
    window.addEventListener('resize', iste);
    return () => { eksenIste.current = () => undefined; window.removeEventListener('scroll', iste, { capture: true }); window.removeEventListener('resize', iste); if (istek) cancelAnimationFrame(istek); };
  }, []);
  useEffect(() => { eksenIste.current(); });
  const eksen = (
    <div className="tc-pyq-satir tc-pyq-eksen" data-saatli={saatAdimi > 0 ? '' : undefined} ref={eksenKap}>
      {tabloKipi && tablo
        ? (
          <div className="tc-pyq-bas" data-tablo="">
            <div className="tc-pyq-tablo-satir" role="row" id={`${tabloKimligi}-b`}>
              {kolonlar.map((k) => <div key={k.id} className="tc-pyq-h" role="columnheader" data-sutun={k.id} data-sayi={k.sayi ? '' : undefined} aria-sort={kaynak !== null && k.id === 'yuk' ? (yukSirasi === 'cok' ? 'descending' : yukSirasi === 'az' ? 'ascending' : 'none') : undefined}>{kaynak !== null && k.id === 'yuk'
                ? <button type="button" className="tc-pyq-h-sirala" data-yon={yukSirasi ?? undefined} title="Önümüzdeki 7 günün yüküne göre sırala; istasyonların sırası değişmez" onClick={() => { setYukSirasi(sonrakiYukSirasi(yukSirasi)); }}>{k.ad}{yukSirasi !== null && <Simge ad={yukSirasi === 'cok' ? 'down' : 'up'} boyut="k" />}</button>
                : (sipAgac || kad === 'siparis') && k.id === 'emir' ? 'Sipariş' : kad === 'siparis' && k.id === 'urun' ? 'Emirler' : kad === 'siparis' && k.id === 'fark' ? 'En kötü fark' : k.ad}</div>)}
            </div>
            <Ayrac tablo={tablo} erisilir deger={Math.round(tablo.en ?? dogalEn)} />
          </div>
        )
        : <div className="tc-pyq-bas">{goz === 'T' || isi ? 'Tezgâh' : sipAgac || kad === 'siparis' ? 'Sipariş' : 'Emir'}</div>}
      <div className="tc-pyq-alan" role={tabloKipi ? 'presentation' : undefined}>
        {gunIsaretleri(gunSayisi, uzak, px).map(({ gun: g, sol, en }) => (
          <button
            type="button" key={g} className="tc-pyq-gun" ref={(el) => { yerYaz(el, sol, en); }}
            title="Bu güne yakınlaş" onDoubleClick={() => { gunAc(g); }} onClick={() => { if (uzak) gunAc(g); }}
          ><span>{zaman(m.bas + g * 24).slice(0, olcek === 'G' || olcek === '3' ? 9 : 5)}</span></button>
        ))}
        {saatIsaretleri(gunSayisi, uzak, px).map(({ gun: g, saat: h, sol }) => (
          <span className="tc-pyq-saat" key={`${String(g)}.${String(h)}`} ref={(el) => { yerYaz(el, sol); }}>{String(h).padStart(2, '0')}</span>
        ))}
        <span className="tc-pyq-simdi-et" ref={(el) => { yerYaz(el, (m.simdi - m.bas) * px); }}>Şimdi {zaman(m.simdi).slice(-5)}</span>
        {odakHiza && (
          <>
            <span className="tc-pyq-odak-bant" aria-hidden="true" ref={(el) => { yerYaz(el, (odakHiza.S - m.bas) * px, (odakHiza.C - odakHiza.S) * px); }} />
            {(['bas', 'bit'] as const).map((k) => {
              const y = odakHiza[k], gun = y.length > 5 ? y.slice(0, -5) : '';
              return <span className="tc-pyq-odak-et" key={k} data-kenar={k} data-odak-et={k} data-cizgi={((k === 'bas' ? odakHiza.S : odakHiza.C) - m.bas) * px} aria-label={y}>{gun && <small>{gun}</small>}{y.slice(-5)}</span>;
            })}
          </>
        )}
        {ufuk !== null && <span className="tc-pyq-ufuk-et" data-ufuk="" ref={(el) => { yerYaz(el, (ufuk - m.bas) * px); }}>{ufukYazisi(zaman, ufuk)}</span>}
      </div>
    </div>
  );

  // T7: Ay'da satırlar emir ve tezgâh satırıdır, işler gün boyu ince çubuklar; yük hücreleri yalnız Yıl'da kalır.
  // 4236 K3: sürüklenen işin tezgâh satırlarındaki neden (Tezgâh gözü); sürükleme başında bir kez, iş ve plan değişince yeniden.
  const kisitlar = useMemo(() => {
    const x = tasinan ? m.isler[tasinan.id] : undefined;
    if (goz !== 'T' || !x || tasinan?.fis !== undefined) return null;
    const l = tezgahKisitlari(m, cx, emir.get(x.job), x, m.tezgahlar.map((t) => t.id));
    const kod = new Map(m.tezgahlar.map((t) => [t.id, t.kod]));
    const y = new Map<string, TezgahKisiti & KisitYazisi>();
    for (const [t, k] of l) y.set(t, { ...k, ...kisitYazisi(k, zaman, (id) => kod.get(id) ?? id, (j) => { const e = emir.get(j); return e ? emirKuyrugu(e.no) : j; }) });
    return y;
    // Sürükleme sürerken yalnız iş, plan ve göz değişince yeniden hesaplanır.
  }, [goz, tasinan?.id, tasinan?.fis, m, cx, emir, zaman, emirKuyrugu]);
  if (isi) {
    const adim = 7, isler = Object.values(m.isler);
    const hucreler = gunler.filter((g) => g % adim === 0);
    return (
      <div className="tc-pyq-tahta" data-olcek={olcek} ref={kap} onScroll={() => { kaydirildi(); pencereyiBildir(); eksenEtiketleri(); }}>
        <div className="tc-pyq-ic" ref={(el) => { el?.style.setProperty('--en', `${String(en)}px`); }}>
          {eksen}
          {m.tezgahlar.map((t) => (
            <div className="tc-pyq-satir" key={t.id} data-satir={t.id}>
              <div className="tc-pyq-bas"><b>{t.kod}</b><small>{t.ad}</small></div>
              <div className="tc-pyq-alan">
                {ufukDisi}
                {t.fason ? <span className="tc-pyq-not">fason · dış atölye, kapasite izlenmez</span> : hucreler.map((g) => {
                  const y = aralikYuku(cx, isler, t.id, m.bas + g * 24, m.bas + (g + adim) * 24), yuzde = yukYuzdesi(y);
                  const a = m.bas + g * 24, b = a + adim * 24;
                  const gelenSay = gelen ? isler.filter((x) => x.m === t.id && x.S < b && x.C > a && gelen.isler.has(x.id)).length : 0;
                  const ad = `${t.kod} · ${zaman(m.bas + g * 24).slice(0, 9)}${adim > 1 ? ' haftası' : ''} · ${yuzde === null ? 'kapalı' : `%${String(yuzde)} dolu (${String(Math.round(y.plan))} / ${String(Math.round(y.acik))} sa)`}${gelenSay > 0 ? ` · ${String(gelenSay)} işe değişiklik geldi` : ''}`;
                  return (
                    <button
                      type="button" key={g} className="tc-pyq-hucre" data-yuk={yukSinifi(y)} disabled={yuzde === null} title={ad} aria-label={ad}
                      ref={(el) => { yerYaz(el, g * 24 * px + 1, adim * 24 * px - 2); }} onClick={() => { gunAc(g); }}
                    ><i ref={(el) => { el?.style.setProperty('--oran', String(Math.min(1, yuzde === null ? 0 : yuzde / 100))); }} />{gelenSay > 0 && <small className="tc-pyq-hucre-gelen" data-hucre-gelen="">{gelenSay}</small>}</button>
                  );
                })}
              </div>
            </div>
          ))}
          {ufukCizgi}
        </div>
      </div>
    );
  }

  const tezgahKodu = new Map(m.tezgahlar.map((t) => [t.id, t.kod]));
  // emirKaydi: emir ve adım satırının emri; adimSira: adım satırının rotadaki sırası; ara: açık emrin adım sütun başlığı (3533).
  type Satir = { kimlik: string; bas: string; alt: string; isler: KokpitIsi[]; durum?: string; tam?: string; termin?: number | null; durus?: string; agacEmir?: string; acik?: boolean; adim?: true; ozet?: [number, number]; notlar?: readonly string[]; emirKaydi?: KokpitEmri; adimSira?: number; paylar?: readonly KokpitIsi[]; payAlt?: true; ara?: true; grup?: Extract<IstasyonSatiri, { tur: 'baslik' }>; siparis?: SiparisGrubu; spOzet?: SiparisOzeti; emirCubugu?: true; sipAlt?: true };
  const emirSatiriYap = (e: KokpitEmri): Satir => ({ kimlik: e.id, bas: `${emirKuyrugu(e.no)} · ${e.urun}`, alt: `${String(e.adet)} adet · ${durumYazisi(e)}`, tam: e.no, termin: e.termin, isler: e.adimlar.flatMap((a) => adimPaylari(m, a.id)), durum: e.durum, emirKaydi: e });
  const siparisSatiriYap = (g: SiparisGrubu): Satir => {
    const oz = siparisOzeti(g.emirler, m.isler);
    return { kimlik: `sp:${g.kok}`, bas: g.no, alt: siparisCubukYazisi(g.emirler.length, oz), tam: g.no, termin: g.termin, isler: [], durum: oz.durum, siparis: g, spOzet: oz };
  };
  const agac = goz !== 'T' ? o.agac ?? null : null;
  const satirlar0: Satir[] = goz === 'T'
    ? (() => {
      const tezgahlar = kaynak === null ? m.tezgahlar : yukeGore(kaynak, yukSirasi).flatMap((id) => m.tezgahlar.find((t) => t.id === id) ?? []);
      const l = tezgahlar.map((t): Satir => ({ kimlik: t.id, bas: kaynak?.satirlar.get(t.id)?.ad ?? t.kod, alt: kaynak?.satirlar.get(t.id)?.alt ?? t.ad, ...(suAndakiDurus(m, t.id) ? { durus: durusYazisi(suAndakiDurus(m, t.id)!, zaman) } : {}), isler: Object.values(m.isler).filter((x) => satirKimligi(x) === t.id) }));
      const satir = new Map(l.map((r) => [r.kimlik, r]));
      return istasyonGruplari(tezgahlar.map((t) => ({ id: t.id, grup: t.grupAdi ?? null, fason: t.fason, bos: kaynak === null && (satir.get(t.id)?.isler.length ?? 0) === 0 })), bosAcik).map((x): Satir => {
        if (x.tur === 'tezgah') return satir.get(x.id)!;
        const y = x.idler.flatMap((id) => (yuk.has(id) ? [yuk.get(id)!.yuzde] : []));
        return { kimlik: baslikKimligi(x.ad), bas: x.ad, alt: istasyonBasligi(kaynak === null ? x : { ...x, kisi: x.idler.filter((id) => kaynak.satirlar.get(id)?.kisi).length }, y.length ? Math.round(y.reduce((a, b) => a + b, 0) / y.length) : null), isler: [], grup: x };
      });
    })()
    : sipAgac ? (o.siparisler ?? []).flatMap((g): Satir[] => {
      const acik = sipAgac.acik.has(g.kok);
      return [{ ...siparisSatiriYap(g), acik }, ...(acik ? g.emirler.map((e): Satir => ({ ...emirSatiriYap(e), sipAlt: true })) : [])];
    })
    : kad === 'siparis' ? (o.siparisler ?? []).map(siparisSatiriYap)
    : emirler.filter((e) => agac !== null || e.durum !== 'plansiz').map(emirSatiriYap);
  // Ağaçta açık emrin çubukları adım satırlarına iner; emrin satırında ilk başlangıçtan son bitişe özet çubuğu kalır.
  const satirlar: Satir[] = agac === null ? (kad === 'emir' ? satirlar0.map((r) => ({ ...r, emirCubugu: true as const })) : satirlar0) : satirlar0.flatMap((r): Satir[] => {
    const e = emir.get(r.kimlik);
    if (!e) return [r];
    const acik = agac.acik.has(e.id);
    const ana: Satir = { ...r, agacEmir: e.id, acik, ...(kad === 'emir' && !acik ? { emirCubugu: true as const } : {}) };
    if (!acik) return [ana];
    const yer = r.isler.map((x) => once?.[x.id] ?? x);
    const ozet: [number, number] | undefined = yer.length > 0 ? [Math.min(...yer.map((x) => x.S)), Math.max(...yer.map((x) => x.C))] : undefined;
    const notlar = agac.notlar?.(e) ?? [];
    return [{ ...ana, isler: [], ...(ozet ? { ozet } : {}) }, ...(notlar.length ? [{ kimlik: `${e.id}>not`, bas: '', alt: '', isler: [], notlar }] : []), ...(tabloKipi ? [{ kimlik: `${e.id}>ust`, bas: '', alt: '', isler: [], ara: true as const, emirKaydi: e }] : []), ...e.adimlar.flatMap((a, i): Satir[] => {
      const x = m.isler[a.id], l = adimPaylari(m, a.id), bolunmus = l.length > 1;
      // Bölünmüş adım tek satırdır (ilk başlangıç, son bitiş, toplam adet); payları açınca her pay kendi satırında çizilir (3681 A).
      const ana: Satir = { kimlik: `${e.id}>${a.id}`, bas: agacAdimBasligi(i, a), alt: x ? `${bolunmus ? `${String(l.length)} pay` : x.fason ? 'Fason' : tezgahKodu.get(x.m) ?? x.m} · ${zaman(Math.min(...l.map((y) => y.S))).slice(6)}` : 'planda yeri yok', isler: x ? l : [], adim: true, emirKaydi: e, adimSira: i, ...(bolunmus ? { paylar: l, ozet: [Math.min(...l.map((y) => y.S)), Math.max(...l.map((y) => y.C))] as [number, number] } : {}), ...(r.durum ? { durum: r.durum } : {}) };
      return bolunmus && acikPay.has(a.id) ? [ana, ...l.map((y): Satir => ({ kimlik: `${e.id}>pay:${y.id}`, bas: `Pay ${payYazisi(y, true) ?? ''}`, alt: tezgahKodu.get(y.m) ?? y.m, isler: [y], adim: true, payAlt: true, emirKaydi: e, adimSira: i, ...(r.durum ? { durum: r.durum } : {}) }))] : [ana];
    })];
  });
  const hucreSirasi = hucreGunleri ? satirlar.filter((r) => hucreGunleri.has(r.kimlik)).map((r) => r.kimlik) : [];
  const hucreDurakAnahtari = hucreGunleri ? hucreDurak(hucreSirasi) : null;
  // Tek çubuklu satır (sipariş ve emir kademesi, adım, özet, ara başlık, gün hücreleri) adımların şerit sayısıyla uzamaz.
  const tekSeritli = (r: Satir): boolean => Boolean(r.adim || r.ozet || r.ara || r.grup || r.siparis || r.emirCubugu || hucreGunleri?.has(r.kimlik));
  const plansiz = agac !== null ? [] : emirler.filter((e) => e.durum === 'plansiz');
  const cubuklar = once ? [] : malzemeCubuklari(o.malzeme, { simdi: m.simdi, bas: m.bas, emirler }, zaman);
  const tasinanIs = tasinan ? m.isler[tasinan.id] : undefined;
  const siraYazisi = (s: NonNullable<Hedef['sira']>, tezgah: string): string => `${tezgahKodu.get(tezgah) ?? tezgah}, ${s.sabit ? 'yeri sabit ' : ''}${isAdi(m, s.komsu)} ${s.once ? 'önüne' : 'ardına'} istenir; yeri ve saati dizilince belli olur`;
  // Sıraya giremeyen iş (pay, süren) dolu yerde de bırakıldığı saate sabitlenir; kutu bunu söyler.
  const saateSabit = tasinanIs !== undefined && sirala !== null && hedef !== null && !hedef.sira && !sirayaGirer(tasinanIs) && ustundekiIs(m.isler, hedef.satir, tasinanIs.id, hedef.S, px) !== null;
  const oneriIsi = oneri ? m.isler[oneri.isId] : undefined;
  const kisitEtiketi = (t: string): ReactNode => {
    const k = kisitlar?.get(t);
    if (!k) return null;
    return (
      <span className="tc-pyq-kisit" data-kisit={k.tur} data-kisit-tezgah={t} title={k.uzun} aria-label={k.uzun}>
        <Simge ad={k.tur === 'degil' ? 'x' : k.tur === 'uyari' ? 'alert' : 'check'} boyut="k" />
        <span className="tc-pyq-kisit-tam" aria-hidden="true">{k.kisa}</span><span className="tc-pyq-kisit-dar" aria-hidden="true">{k.dar}</span>
      </span>
    );
  };
  const hedefKisiti = hedef && hedef.gecerli && etkiNe?.gecerli !== false ? kisitlar?.get(hedef.satir) ?? null : null;
  const adaySatirlari = goz !== 'T' ? null : tasinan?.fis !== undefined ? new Set(fisAdaylari(tasinan.fis)) : tasinanIs ? new Set(adaylar(tasinanIs)) : yerlestirme ? new Set(yerlestirme.tezgahlar) : null;
  const secili = secEmir ? emir.get(secEmir) : undefined;

  const birlesKaynagi = birles ? m.isler[birles.kaynak] : undefined;
  const birlesAdaylari = new Set(birlesKaynagi ? adimPaylari(m, adimKimligi(birlesKaynagi)).filter((y) => y.id !== birlesKaynagi.id).map((y) => y.id) : []);
  const birlesSonucu = birles?.hedef ? payBirlesmesi(m, birles.kaynak, birles.hedef) : null;
  const birlesOnayi = birlesOnay ? payBirlesmesi(m, birlesOnay.kaynak, birlesOnay.hedef) : null;
  const birlesUygula = (): void => { if (birlesOnayi?.komut && birlestir) birlestir(birlesOnayi.komut); setBirlesOnay(null); };
  const aktifPay = tiklananPay !== null && secIs !== null && tiklananPay.split('~')[0] === secIs ? tiklananPay : secIs;
  const isDugmesi = (x: KokpitIsi, tek = false, termin: number | null = null, ortu = 0) => {
    const e = emir.get(x.job), canli = once?.[x.id];
    const S = canli ? canli.S : x.S, C = canli ? canli.C : x.C;
    const kayma = canli ? x.S - canli.S : 0;
    const neden = tasinabilir(x);
    const cizim = yerlesim.is.get(x.id), gercek = (C - S) * px, kisa = cizim !== undefined && cizim.en > gercek + 0.5;
    // Sürüklenen işin etkisiyle itilen ya da çekilen iş (3365): çerçevesi kesik, kayma süresi yazılır.
    const itilen = tasinan?.id !== x.id ? etkiNe?.kayan[x.id] : undefined;
    // 3531: itilen iş önizlemedeki yerine akar (geçiş CSS'te); bırakınca ya da vazgeçince plandaki yerine döner.
    const cizS = itilen !== undefined ? etkiNe?.yeni[x.id]?.S ?? S : S;
    const gecikir = etkiNe?.geciken.isler.has(x.id) === true;
    // 3532: güncellemeden önceki yerine göre kayma (iş yeni yerindedir; eski yeri satırda hayalettir).
    const eski = eskiYer?.[x.id], gKayma = eski ? x.S - eski.S : 0, gKaydi = eski !== undefined && (Math.abs(gKayma) > 0.01 || eski.m !== x.m);
    const gelenler = gelen?.isler.get(x.id);
    // T5: çubuk yazısının yeri.
    const kod = goz === 'T' ? emirKuyrugu(e?.no ?? x.job) : tezgahKodu.get(x.m) ?? x.m;
    // 4236 K1: süren işte sayılan adet ve plana göre fark; dolgu sayımdan, sayım yoksa eskisi gibi zamandan.
    const pg = isPlanGercegi(m, x, o.adimSayim?.[adimKimligi(x)]);
    const ekTasima = itilen !== undefined ? `${gecikir ? 'gecikir · ' : ''}${itilen > 0 ? '+' : '−'}${sureYaz(itilen)}` : gKaydi ? (Math.abs(gKayma) > 0.01 ? `${gKayma > 0 ? '+' : '−'}${sureYaz(gKayma)}` : 'yeni tezgâh') : canli && Math.abs(kayma) > 0.25 ? `${kayma > 0 ? '+' : '−'}${sureYaz(kayma)}` : kisa ? sureYaz(C - S) : x.pay ? `${x.ad} · ${payYazisi(x, (cizim?.en ?? gercek) < PAY_DAR_EN) ?? ''}${(cizim?.en ?? gercek) >= PAY_DAR_EN && payIlerlemeYazisi(x) ? ` · sayılan ${payIlerlemeYazisi(x) ?? ''}` : ''}` : goz === 'T' ? e?.urun ?? x.ad : x.ad;
    // Süren işin yazısı ürün yerine sayım; bu hızla plandan geç bitecekse tahmini saat.
    const ek = pg && !x.pay && itilen === undefined && !gKaydi && !(canli && Math.abs(kayma) > 0.25) ? `${String(pg.sayilan)}/${String(pg.adet)}${pg.gecBiter && pg.tahmin !== null ? ` · bu hızla ${zaman(pg.tahmin).slice(-5)}` : ''}` : ekTasima;
    const cizEn = Math.max(6, cizim?.en ?? gercek), sag = tek ? en - ((cizS - m.bas) * px + cizEn) : cizim?.sag ?? 0;
    // 4344: çubuğun üstünde işaret yok (hazırlık rozeti, gelen değişiklik; kalabalık Gantt'ı karıştırıyordu, kullanıcı 09.12). Hazırlık ve
    // gelen değişiklik çubuğun adında (ipucu, ekran okuyucu) ve kartta; değişen emirleri "iş etkilendi" şeridi yakar.
    const secili = secIs === adimKimligi(x) && (x.pay === undefined || aktifPay === x.id);
    const alan0 = etiketAlani(cizEn, sag, termin === null ? null : (termin - cizS) * px, kod);
    // 4383: soldaki dar çubuğun örttüğü baş yazı alanından düşer.
    const alan = ortu > alan0.sol ? { sol: ortu, en: Math.max(0, alan0.en - (ortu - alan0.sol)) } : alan0;
    const etiket: EtiketYeri = etiketYeri(o.satirBoyu === 'siki' ? 0 : alan.en, kod, ek);
    const hzBilgi = isHazirligi(hazirlik, x), hzYazi = hzBilgi ? ` · Hazırlık: ${rozetYazisi(hzBilgi)}` : '';
    const kisiUyarisi = kaynak?.uyarilar.get(x.id);
    const pgYazi = pg ? ` · ${planGercekYazisi(pg)}${pg.tahmin !== null ? ` · bu hızla bitiş ${zaman(pg.tahmin)}` : ''}` : '';
    const ad = `${e?.no ?? x.job} · ${x.ad} · ${x.fason ? 'Fason' : tezgahKodu.get(x.m) ?? x.m} · ${zaman(x.S)} – ${bitisYazisi(zaman, x.S, x.C)}${e ? ` · ${durumYazisi(e)}` : ''}${x.basladi && !x.bitti && tasi ? ' · sürüyor, taşınırsa durdurulur' : ''}${x.durdurmaBekliyor ? ` · ${DURDURMA_BEKLIYOR}` : ''}${x.pay ? ` · pay ${payYazisi(x) ?? ''}${payIlerlemeYazisi(x) ? ` · sayılan ${payIlerlemeYazisi(x) ?? ''}` : ''} · ${payNedeni(x) ?? ''}` : ''}${pgYazi}${hzYazi}${gelenler?.length ? ` · ${gelenYazisi(gelenler)}` : ''}${kisiUyarisi ? ` · ${kisiUyarisi}` : ''}`;
    return (
      <Fragment key={x.id}>
      <button
        type="button" className="tc-pyq-is" data-is={x.id} data-d={e?.durum ?? 'iyi'} aria-label={ad}
        aria-pressed={secili} data-pay={x.pay ? String(x.pay.no) : undefined} data-pay-kardes={x.pay && secIs === adimKimligi(x) && aktifPay !== x.id ? '' : undefined} data-suruyor={x.basladi ? '' : undefined} data-emir-secili={secEmir === x.job ? '' : undefined} data-yanan={yanan?.has(x.job) ? '' : undefined} data-sonuk={uyar(x.job) && (!yanan || yanan.has(x.job)) ? undefined : ''}
        data-sabit={neden && !x.pay ? '' : undefined} data-durdurma-bekliyor={x.durdurmaBekliyor ? '' : undefined} data-tasinan={tasinan?.id === x.id || birles?.kaynak === x.id ? '' : undefined} data-birles-aday={birlesAdaylari.has(x.id) ? '' : undefined} data-birles-hedef={birles?.hedef === x.id || birlesOnay?.hedef === x.id ? '' : undefined} data-kaydi={(canli && Math.abs(kayma) > 0.25) || itilen !== undefined || gKaydi ? '' : undefined}
        data-taslak={bolOn?.taslak.has(x.id) ? '' : undefined}
        data-kisa={kisa ? '' : undefined} data-dar={cizEn < KISA_IS ? (ortu > 0 ? 'alt' : 'ust') : undefined} data-gecikir={gecikir ? '' : undefined} data-etiket={etiket} data-etiket-sol={alan.sol > 0 ? '' : undefined}
        data-hazirlik={hzBilgi?.tur} data-kisi-uyari={kisiUyarisi ? '' : undefined}
        data-odak={odakHiza?.id === x.id ? '' : undefined} data-komsu={komsu.get(x.id)}
        ref={(el) => {
          yerYaz(el, (cizS - m.bas) * px, cizim?.en ?? gercek);
          el?.style.setProperty('--serit', String(tek ? 0 : cizim?.serit ?? 0));
          etiketAlaniYaz(el, alan);
          if (kisa) el?.style.setProperty('--gercek', `${String(Math.max(2, Math.round(gercek)))}px`);
        }}
        onPointerDown={(ev) => {
          // Parmakta önce seçilir, seçili çubuk sürüklenir: seçili olmayandan dokununca sayfa kayar.
          if (ev.button > 0 || !tasi || tasinan || uzak || (ev.pointerType === 'touch' && !secili)) return;
          if (ev.pointerType === 'touch') parmakBas(ev);
          basilan.current = { id: x.id, x: ev.clientX, y: ev.clientY, tut: (ev.clientX - ev.currentTarget.getBoundingClientRect().left) / px };
        }}
        data-coklu={coklu.has(x.id) ? '' : undefined}
        onClick={(ev) => {
          if (tasinan || birles) return;
          if (cokluSec && (ev.ctrlKey || ev.metaKey || ev.shiftKey)) { cokluSec(adimKimligi(x)); return; }
          setTiklananPay(x.id);
          ipucuGit();
          // Çubuğa yeniden basmak kartı yeniden açar, seçimi bırakmaz; klavyeyle (Enter) açılan kartın odağı kartın içine geçer.
          setPanoKapali(null);
          klavyeAcildi.current = ev.detail === 0 && !kenar;
          sec(x.job, adimKimligi(x));
        }}
        onDoubleClick={(ev) => { ev.preventDefault(); tut(x.id, (ev.clientX - ev.currentTarget.getBoundingClientRect().left) / px); }}
        onContextMenu={(ev: FareOlayi<HTMLButtonElement>) => {
          if (parmak.current) { ev.preventDefault(); return; }
          if (!tasi || tasinan) return;
          ev.preventDefault();
          if (uzak) { uyari(YAKINLASIN); return; }
          const k = kap.current?.getBoundingClientRect();
          setMenu({ id: x.id, x: ev.clientX - (k?.left ?? 0) + (kap.current?.scrollLeft ?? 0), y: ev.clientY - (k?.top ?? 0) + (kap.current?.scrollTop ?? 0), tut: (ev.clientX - ev.currentTarget.getBoundingClientRect().left) / px });
        }}
        onPointerEnter={(ev) => { imlecteki.current = x.id; setUstteki(x.id); if (ev.pointerType !== 'touch' && !tasinan && !birles) ipucuGoster(ev.currentTarget, ad, IPUCU_BEKLE); }}
        onPointerLeave={() => { if (imlecteki.current === x.id) imlecteki.current = null; setUstteki((u) => (u === x.id ? null : u)); ipucuGit(); }}
        onFocus={(ev) => { if (!tasinan && !birles && klavyeOdagi(ev.currentTarget)) ipucuGoster(ev.currentTarget, ad, 0); }}
        onBlur={ipucuGit}
      >
        {x.kilitli && <Simge ad="lock" boyut="k" />}
        {x.pay && <span className="tc-pyq-pay-simge" data-pay-simge="">{bolOn?.taslak.has(x.id) ? <MakasSimgesi /> : <Simge ad="layers" boyut="k" />}</span>}
        <b aria-hidden="true">{goz === 'T' ? <KisaNo no={e?.no ?? x.job} /> : kod}</b>
        <span>{ek}</span>
        {bolOn?.taslak.has(x.id) && <small className="tc-pyq-taslak-rozet" data-taslak-rozet="">taslak</small>}
        {pg && <u className="tc-pyq-plan-isaret" data-plan-gercek={pg.durum} aria-hidden="true" ref={(el) => { el?.style.setProperty('--plan', String(pg.beklenen / pg.adet)); }} />}
        {(x.basladi || x.pay?.sayilan !== undefined) && <i className="tc-pyq-ilerleme" data-pay-ilerleme={x.pay?.sayilan !== undefined ? '' : undefined} data-plan-gercek={pg?.durum} ref={(el) => { el?.style.setProperty('--oran', String(pg ? pg.oran : Math.min(1, Math.max(0, x.pay?.sayilan !== undefined ? x.pay.sayilan / Math.max(1, x.pay.adet) : (m.simdi - S) / Math.max(0.01, C - S))))); }} />}
      </button>
      {pg?.gecBiter && pg.tahmin !== null && (
        <span
          className="tc-pyq-tahmin" data-tahmin={x.id} aria-hidden="true" title={`Bu hızla bitiş ${zaman(pg.tahmin)} (planda ${zaman(C)})`}
          ref={(el) => { yerYaz(el, (cizS - m.bas) * px + cizEn, Math.max(0, (pg.tahmin! - C) * px)); el?.style.setProperty('--serit', String(tek ? 0 : cizim?.serit ?? 0)); }}
        />
      )}
      </Fragment>
    );
  };
  // Dilim 3 (E): sipariş ya da emir kademesinin tek çubuğu. Sipariş: ilk başlangıçtan son bitişe, en kötü emir rengi, içinde emir ve durum sayısı.
  // Emir: adımlarının birleşik aralığı, biten adım dolgusu ve "biten/toplam adım". Basınca bir alt kademeye o aralıkla iner.
  const kademeCubugu = (r: Satir) => {
    const g = r.siparis, e = r.emirKaydi;
    const aralik = g ? r.spOzet?.aralik ?? null : e ? emirAraligi(e, m.isler) : null;
    if (!aralik) return r.siparis ? (sipAgac
      // Çubuğu olmayan siparişin özeti (Planla oradadır) buradan, klavyeyle de açılır.
      ? <button type="button" className="tc-pyq-agac-bos" data-agac-bos aria-label={`Sipariş ${r.siparis.no}: planda yeri yok, özetini aç`} aria-pressed={sipAgac.secili === r.siparis.kok} onClick={() => { sipAgac.sec(r.siparis!.kok); }}>planda yeri yok</button>
      : <span className="tc-pyq-agac-bos" data-agac-bos>planda yeri yok</span>) : null;
    const sayim = bitenAdim(g ? g.emirler : e ? [e] : [], m.isler);
    // 4233 D1: tek kısaltma kuralı; sipariş numarası da tablodaki gibi kuyruğuyla yazılır, tamamı ipucundadır.
    const kod = emirKuyrugu(g ? g.no : e?.no ?? r.kimlik), ek = g ? r.alt : sayim ? `${String(sayim.biten)}/${String(sayim.toplam)} adım` : '';
    const x = (aralik.S - m.bas) * px, w = Math.max(6, (aralik.C - aralik.S) * px);
    const alan = etiketAlani(w, en - (x + w), r.termin == null ? null : (r.termin - aralik.S) * px, kod);
    const etiket = etiketYeri(o.satirBoyu === 'siki' ? 0 : alan.en, kod, ek);
    const tur = g ? 'siparis' as const : 'emir' as const, id = g ? g.kok : e?.id ?? r.kimlik;
    const ad = `${g ? `Sipariş ${g.no}` : e?.no ?? ''} · ${zaman(aralik.S)} – ${zaman(aralik.C)} · ${g ? r.alt : e ? durumYazisi(e) : ''}${sayim ? ` · ${String(sayim.biten)}/${String(sayim.toplam)} adım bitti` : ''}${g && sipAgac ? ' · basınca özeti açılır' : o.kademeIn ? ` · basınca ${g ? 'emirlerine' : 'adımlarına'} iner` : ''}`;
    return (
      <Fragment key={`kademe-${id}`}>
        <button
          type="button" className="tc-pyq-is tc-pyq-kademe" data-kademe={tur} data-kademe-id={id} data-d={r.durum ?? 'iyi'} data-etiket={etiket} data-etiket-sol={alan.sol > 0 ? '' : undefined} title={ad} aria-label={ad}
          data-secili={(g ? sipAgac?.secili : secEmir) === id ? '' : undefined} aria-current={(g ? sipAgac?.secili : secEmir) === id ? true : undefined} data-sonuk={g ? (g.emirler.some((y) => uyar(y.id)) ? undefined : '') : uyar(id) ? undefined : ''}
          ref={(el) => { yerYaz(el, x, w); el?.style.setProperty('--serit', '0'); etiketAlaniYaz(el, alan); }}
          onClick={() => { if (tasinan) return; if (g && sipAgac) sipAgac.sec(g.kok); else o.kademeIn?.(tur, id, aralik.S, aralik.C); }}
        >
          <b><KisaNo no={g ? g.no : e?.no ?? r.kimlik} /></b><span>{ek}</span>
          {sayim && sayim.biten > 0 && <i className="tc-pyq-ilerleme" ref={(el) => { el?.style.setProperty('--oran', String(sayim.biten / sayim.toplam)); }} />}
        </button>
      </Fragment>
    );
  };
  const siparisHucresi = (r: Satir, id: SutunKimligi): ReactNode => {
    const g = r.siparis, oz = r.spOzet;
    if (!g || !oz) return null;
    switch (id) {
      case 'emir': return sipAgac
        ? <button type="button" className="tc-pyq-agac-ac" data-siparis={g.kok} aria-expanded={r.acik} aria-label={`Sipariş ${g.no}: ${r.acik ? 'emirlerini gizle' : 'emirlerini aç'}`} title={`Sipariş ${g.no} · ${r.alt} · ${r.acik ? 'emirleri gizle' : 'emirleri göster'}`} onClick={() => { sipAgac.ac(g.kok); }}><Simge ad="chev-right" boyut="k" /><b><KisaNo no={g.no} /></b></button>
        : o.kademeIn && oz.aralik
        ? <button type="button" className="tc-pyq-agac-ac" data-siparis={g.kok} aria-label={`Sipariş ${g.no}: emirlerine in`} title={`Sipariş ${g.no} · ${r.alt} · emirlerine iner`} onClick={() => { if (oz.aralik) o.kademeIn?.('siparis', g.kok, oz.aralik.S, oz.aralik.C); }}><Simge ad="zin" boyut="k" /><b><KisaNo no={g.no} /></b></button>
        : <b title={g.no}><KisaNo no={g.no} /></b>;
      case 'urun': return <span title={r.alt}>{r.alt}</span>;
      case 'adet': { const t = g.emirler.reduce((a, e) => a + e.adet, 0); return <span className="tc-pyq-h-veri" title="Emirlerin toplam adedi">{t}</span>; }
      case 'termin': return g.termin === null ? <Bos ad="Termin yok" /> : <span className="tc-pyq-h-veri" title={`En erken termin ${zaman(g.termin)}`}>{tarihSaat(zaman, g.termin)}</span>;
      case 'bitis': return oz.bitis === null ? <Bos ad="Plan bitişi yok" /> : <span className="tc-pyq-h-veri" title={`Son plan bitişi ${zaman(oz.bitis)}`}>{tarihSaat(zaman, oz.bitis)}</span>;
      case 'fark': return <FarkRozeti f={farkOlustur({ gecikme: oz.gecikme })} ipucu="En çok gecikecek emrin farkı" kisa />;
      case 'ilerleme': { const s = bitenAdim(g.emirler, m.isler); return s ? <Halka i={{ biten: s.biten, toplam: s.toplam, oran: s.biten / s.toplam, tam: s.biten === s.toplam }} /> : null; }
    }
  };
  // T3: "N iş" kümesi. Rengi en kötü emir durumu; seçili ya da yanan iş içindeyse öyle görünür. Basınca o aralık Gün ölçeğinde açılır (taşıma orada).
  const DURUM_AGIRLIGI: Readonly<Record<string, number>> = { gec: 3, risk: 2, plansiz: 1, iyi: 0 };
  const kumeDugmesi = (id: string, termin: number | null = null) => {
    const k = yerlesim.kumeler.get(id);
    if (!k) return null;
    const l = k.idler.map((y) => m.isler[y]).filter((x) => x !== undefined);
    const d = l.map((x) => emir.get(x.job)?.durum ?? 'iyi').reduce((a, b) => ((DURUM_AGIRLIGI[b] ?? 0) > (DURUM_AGIRLIGI[a] ?? 0) ? b : a), 'iyi');
    const yazi = kumeYazisi(k.idler.length), alan = etiketAlani(Math.max(6, k.en), k.sag, termin === null ? null : (termin - k.S) * px, yazi);
    const etiket = etiketYeri(o.satirBoyu === 'siki' ? 0 : alan.en, yazi, '');
    const kisiUyarilari = [...new Set(k.idler.flatMap((y) => kaynak?.uyarilar.get(y) ?? []))];
    const ad = `${yazi} · ${zaman(k.S)} – ${zaman(k.C)} · ${[...new Set(l.map((x) => emirKuyrugu(emir.get(x.job)?.no ?? x.job)))].join(', ')}${kisiUyarilari.map((y) => ` · ${y}`).join('')}${o.kumeAc ? ' · basınca yakınlaşır' : ''}`;
    return (
      <Fragment key={`kume-${id}`}>
        <button
          type="button" className="tc-pyq-is tc-pyq-kume" data-kume={id} data-d={d} data-kisi-uyari={kisiUyarilari.length > 0 ? '' : undefined} data-etiket={etiket} data-etiket-sol={alan.sol > 0 ? '' : undefined} title={ad} aria-label={ad}
          data-secili={secIs !== null && k.idler.includes(secIs) ? '' : undefined} aria-current={secIs !== null && k.idler.includes(secIs) ? true : undefined} data-yanan={yanan && l.some((x) => yanan.has(x.job)) ? '' : undefined}
          data-sonuk={l.some((x) => uyar(x.job) && (!yanan || yanan.has(x.job))) ? undefined : ''}
          ref={(el) => { yerYaz(el, (k.S - m.bas) * px, k.en); el?.style.setProperty('--serit', String(k.serit)); etiketAlaniYaz(el, alan); }}
          onClick={() => { if (!tasinan && o.kumeAc) { kumedenOdak.current = k.idler[0] ?? null; o.kumeAc(k.S, k.C); } }}
        ><b>{yazi}</b></button>
      </Fragment>
    );
  };
  // 3533: tablo hücreleri. Veri yoksa "—" yazılır, sıfır uydurulmaz. Satıra basmak emri seçer (yanan, oklar) ve çubuğunu görünüme getirir.
  const tumIsler = Object.values(m.isler);
  const satirSec = (e: KokpitEmri): void => {
    if (tasinan || onay) return;
    sec(secEmir === e.id ? null : e.id, null);
    if (secEmir === e.id) return;
    const ilk = e.adimlar.map((a) => m.isler[a.id]).find((x) => x !== undefined);
    const cubuk = ilk ? kap.current?.querySelector<HTMLElement>(`[data-is="${tirnakIci(ilk.id)}"], [data-ozet="${tirnakIci(e.id)}"]`) : null;
    if (cubuk && typeof cubuk.scrollIntoView === 'function') cubuk.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  };
  const emirHucresi = (e: KokpitEmri, r: Satir, id: SutunKimligi): ReactNode => {
    switch (id) {
      case 'emir': return (
        <button
          type="button" className="tc-pyq-agac-ac" data-agac={e.id} aria-expanded={r.acik} aria-label={`${e.no} ${r.acik ? 'adımlarını gizle' : 'adımlarını aç'}`}
          title={`${e.no} · ${durumYazisi(e)} · ${r.acik ? 'adımları gizle' : 'adımları göster'}`} onClick={() => { agac?.ac(e.id); }}
        ><Simge ad="chev-right" boyut="k" /><EmirNo no={e.no} /></button>
      );
      case 'urun': return <span title={e.urun}>{e.urun}</span>;
      case 'adet': return <span className="tc-pyq-h-veri">{String(e.adet)}</span>;
      case 'termin': return e.termin === null ? <Bos ad="Termin yok" /> : <span className="tc-pyq-h-veri" title={`Termin ${zaman(e.termin)}`}>{tarihSaat(zaman, e.termin)}</span>;
      case 'bitis': return e.bitis === null ? <Bos ad="Plan bitişi yok" /> : <span className="tc-pyq-h-veri" title={`Plan bitişi ${zaman(e.bitis)}`}>{tarihSaat(zaman, e.bitis)}</span>;
      case 'fark': return <FarkRozeti f={farkOlustur(e)} ipucu={e.bitis !== null && e.termin !== null ? `${durumYazisi(e)} · plan bitişi ${zaman(e.bitis)} · termin ${zaman(e.termin)}` : durumYazisi(e)} kisa />;
      case 'ilerleme': { const i = ilerleme(e, m.isler); return i ? <Halka i={i} /> : null; }
    }
  };
  const adimHucresi = (r: Satir, id: SutunKimligi): ReactNode => {
    const e = r.emirKaydi, a = e && r.adimSira !== undefined ? e.adimlar[r.adimSira] : undefined, x = r.isler[0];
    if (!e || !a || r.adimSira === undefined) return null;
    // 3681: bölünmüş adımın satırı ilk başlangıcı, son bitişi ve toplam adedi yazar; pay satırı tek payı.
    const l = r.paylar ?? r.isler, S0 = l.length ? Math.min(...l.map((y) => y.S)) : 0, C0 = l.length ? Math.max(...l.map((y) => y.C)) : 0;
    switch (id) {
      case 'emir':
        if (r.payAlt && x) return <b title={`${agacAdimBasligi(r.adimSira, a)} · pay ${payYazisi(x) ?? ''} · ${payNedeni(x) ?? ''}`}><Simge ad="layers" boyut="k" /> {r.bas}</b>;
        return (
          <>
            {r.paylar && <button type="button" className="tc-pyq-pay-ac" data-pay-ac={a.id} aria-expanded={acikPay.has(a.id)} aria-label={`${agacAdimBasligi(r.adimSira, a)}: payları ${acikPay.has(a.id) ? 'gizle' : 'göster'}`} onClick={() => { setAcikPay((o) => { const y = new Set(o); if (!y.delete(a.id)) y.add(a.id); return y; }); }}><Simge ad="chev-right" boyut="k" /></button>}
            <b title={agacAdimBasligi(r.adimSira, a)}>{agacAdimBasligi(r.adimSira, a)}</b>
          </>
        );
      case 'urun': return x ? <span className="tc-pyq-h-veri">{r.paylar ? [...new Set(r.paylar.map((y) => tezgahKodu.get(y.m) ?? y.m))].join(' + ') : x.fason ? 'Fason' : tezgahKodu.get(x.m) ?? x.m}</span> : <Bos ad="Planda yeri yok" />;
      case 'termin': return x ? <span className="tc-pyq-h-veri" title={zaman(S0)}>{tarihSaat(zaman, S0)}</span> : null;
      case 'bitis': return x ? <span className="tc-pyq-h-veri">{sureYaz(C0 - S0)}</span> : null;
      case 'ilerleme': { const d: AdimDurumu | null = adimDurumu(x); return <span className="tc-pyq-durum" data-durum={d ?? 'yok'}><i aria-hidden="true" />{d ? ADIM_DURUMU_ADI[d] : 'Planda yok'}</span>; }
      case 'adet': {
        if (r.payAlt) return x?.pay ? <span className="tc-pyq-h-veri" data-pay-adet=""><b>{x.pay.adet} adet</b>{x.pay.sayilan !== undefined ? <small title={`sayılan ${payIlerlemeYazisi(x) ?? ''}`}>{`sayılan ${String(x.pay.sayilan)}`}</small> : null}</span> : null;
        if (!r.paylar) return null;
        const top = r.paylar.reduce((t, y) => t + (y.pay?.adet ?? 0), 0), say = r.paylar.map((y) => y.pay?.sayilan);
        return <span className="tc-pyq-h-veri" data-pay-adet=""><b>{top} adet</b>{say.some((q) => q !== undefined) ? <small>{`sayılan ${String(say.reduce<number>((t, q) => t + (q ?? 0), 0))}`}</small> : null}</span>;
      }
      case 'fark': return null;
    }
  };
  // 3681: seçili adımın payı başka satırdaysa satır başlığı "N pay aşağıda / yukarıda" yazar (tezgâh görünümü).
  const payNotu = (r: Satir): ReactNode => {
    if (goz !== 'T' || secIs === null) return null;
    const y = payYonleri(m, secIs, satirlar.map((q) => q.kimlik), r.kimlik);
    const yon = [y.yukari > 0 ? `${String(y.yukari)} pay yukarıda` : '', y.asagi > 0 ? `${String(y.asagi)} pay aşağıda` : ''].filter((q) => q !== '').join(' · ');
    if (yon === '' || !adimPaylari(m, secIs).some((q) => satirKimligi(q) === r.kimlik)) return null;
    const hedefler = y.satirlar.map((k) => tezgahKodu.get(k) ?? k).join(', ');
    return (
      <button type="button" className="tc-pyq-pay-not" data-pay-not={r.kimlik} title={`${yon}: ${hedefler}; basınca o satıra gider`} aria-label={`${yon}: ${hedefler}`}
        onClick={() => { const k = y.satirlar[0]; const el = k === undefined ? null : kap.current?.querySelector<HTMLElement>(`[data-satir="${tirnakIci(k)}"]`); if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }}
      >{yon} · {hedefler}</button>
    );
  };
  const tezgahHucresi = (r: Satir, id: string): ReactNode => {
    const fason = fasonlar.has(r.kimlik);
    switch (id) {
      case 'tezgah': {
        // 4233 D1: Ad ve Şu an sütunu yok; kodun altında durum noktası ve kısa durum yazısı, tezgâh adı ve duruş nedeni ipucunda.
        // Kişinin boşta olduğu bilinmez (makine başında olabilir): yalnız süren işi yazılır, yoksa vardiyası.
        const ks = kaynak?.satirlar.get(r.kimlik), dHam = fason ? null : suAn(tumIsler, r.kimlik, r.durus !== undefined), d = ks?.kisi && dHam !== 'calisiyor' ? null : dHam;
        const durum = ks?.kisi && d === null ? '' : fason ? 'Dış atölye' : d === 'durus' ? `${SU_AN_ADI.durus}: ${r.durus ?? ''}` : SU_AN_ADI[d!];
        // 4236 K1: çalışan tezgâhta süren işin sayımı ve plana göre farkı.
        const suren = d === 'calisiyor' ? tumIsler.find((x) => x.m === r.kimlik && x.basladi && x.bitti !== true) : undefined;
        const pg = suren ? isPlanGercegi(m, suren, o.adimSayim?.[adimKimligi(suren)]) : null;
        const kunye = [r.bas, r.alt, durum, ks?.not, pg ? planGercekYazisi(pg) : null].filter(Boolean).join(' · ');
        return (
        <>
          <span className="tc-pyq-tezgah-kunye">
            {sorunBildir && !fason
              ? <button type="button" className="tc-pyq-sorun" data-sorun-bildir={r.kimlik} aria-label={`${r.bas} için sorun bildir`} title={`${kunye} · sorun bildir: arıza ya da bakım`} onClick={() => { sorunBildir(r.kimlik); }}><b>{r.bas}<Simge ad="wrench" boyut="k" /></b></button>
              : <b title={kunye}>{r.bas}</b>}
            {kisitlar?.has(r.kimlik) ? kisitEtiketi(r.kimlik) : <span className="tc-pyq-durum tc-pyq-durum-nokta" data-durum={d ?? 'yok'} title={kunye}><i aria-hidden="true" />{pg
              ? <><span className="tc-gizli-etiket">{`${SU_AN_ADI[d!]}: `}</span><b className="tc-pyq-pg-sayi">{`${String(pg.sayilan)}/${String(pg.adet)}`}</b><small className="tc-pyq-pg-rozet" data-plan-gercek={pg.durum} data-pg-tezgah={r.kimlik}>{pg.durum === 'geride' ? `${String(pg.fark)} geride` : pg.durum === 'onde' ? `${String(-pg.fark)} önde` : 'planında'}</small></>
              : fason ? 'Dış atölye' : d === null ? r.alt : SU_AN_ADI[d]}</span>}
          </span>
          {gelen?.satirlar.get(r.kimlik) && (
            <button
              type="button" className="tc-pyq-gelen tc-pyq-gelen-satir" data-gelen-satir={r.kimlik} data-tur="saha" aria-expanded={balon?.id === r.kimlik}
              aria-label={`${r.bas}: ${gelenYazisi(gelen.satirlar.get(r.kimlik)!)}`} onClick={(ev) => { if (!tasinan) balonAc(r.kimlik, ev.currentTarget, true); }}
            ><Simge ad={GELEN_SIMGESI.saha} boyut="k" /></button>
          )}
          {m.mesai?.[r.kimlik]?.length ? <i className="tc-pyq-mesai-isaret" title={ekMesaiYazisi(m.mesai[r.kimlik]!, zaman)}>+ ek mesai</i> : null}
          {payNotu(r)}
        </>
        );
      }
      case 'ad': return r.alt ? <span title={r.alt}>{r.alt}</span> : null;
      // Yük: önümüzdeki yedi günde planlı saat / açık saat; açık saati olmayan (kapalı) tezgâhta ve fasonda hesaplanamaz.
      case 'yuk': { const y = yuk.get(r.kimlik); return y ? <span className="tc-pyq-yuk" title={`Önümüzdeki 7 günde planlı saat / açık saat${y.yazi}`}><i data-yuk={y.sinif} ref={(el) => { el?.style.setProperty('--oran', String(y.oran)); }} /><b>{`%${String(y.yuzde)}`}</b></span> : <Bos ad="Yük hesaplanamıyor" />; }
      case 'suan': {
        if (fason) return <span className="tc-pyq-durum" data-durum="yok">Dış atölye</span>;
        const d = suAn(tumIsler, r.kimlik, r.durus !== undefined);
        return <span className="tc-pyq-durum" data-durum={d} title={d === 'durus' ? r.durus : d === 'calisiyor' ? 'Plan kaydında şu an süren iş var' : 'Plan kaydında şu an süren iş yok'}><i aria-hidden="true" />{SU_AN_ADI[d]}</span>;
      }
      default: return null;
    }
  };
  // 3663 D1: açık emrin adım satırına basınca adım seçilir ve çubuğu görünüme gelir; seçili adıma yeniden basmak bırakır. Planda yeri olmayan adımın çubuğu yoktur, satır basılmaz.
  const adimSatiriSec = (r: Satir): void => {
    const x = r.isler[0], e = r.emirKaydi;
    if (tasinan || onay || !x || !e) return;
    if (secIs === adimKimligi(x)) { sec(null, null); return; }
    sec(e.id, adimKimligi(x));
    const a = r.adimSira !== undefined ? e.adimlar[r.adimSira] : undefined;
    if (r.paylar && a && !acikPay.has(a.id)) { kaydirBekleyen.current = x.id; setAcikPay((o) => new Set(o).add(a.id)); return; }
    cubugaKaydir(x.id);
  };
  const satirNo = new Map(satirlar.map((r, i) => [r.kimlik, i]));
  // 4233 D3: istasyon başlığı; boş tezgâhı varsa basınca açılır ya da katlanır. Tablo kipinde tek hücre bütün sütunları kaplar.
  const grupBasligi = (r: Satir): ReactNode => {
    const g = r.grup!;
    const ic = g.bos > 0
      ? <button type="button" className="tc-pyq-grup-ac" aria-expanded={g.acik} aria-label={`${g.ad} · ${r.alt} · ${String(g.bos)} boş tezgâhı ${g.acik ? 'gizle' : 'göster'}`} title={`${g.ad} · ${r.alt} · ${String(g.bos)} boş tezgâhı ${g.acik ? 'gizle' : 'göster'}`} onClick={() => { setBosAcik((o) => { const y = new Set(o); if (y.has(g.ad)) y.delete(g.ad); else y.add(g.ad); return y; }); }}><Simge ad="chev-right" boyut="k" /><b>{g.ad}</b><small>{r.alt}</small></button>
      : <span className="tc-pyq-grup-ac" title={`${g.ad} · ${r.alt}`}><b>{g.ad}</b><small>{r.alt}</small></span>;
    return tabloKipi
      ? <div className="tc-pyq-tablo-satir tc-pyq-grup-satir" role="row" id={satirNo.has(r.kimlik) ? `${tabloKimligi}-${String(satirNo.get(r.kimlik))}` : undefined}><div className="tc-pyq-h" role="cell" aria-colspan={kolonlar.length}>{ic}</div></div>
      : ic;
  };
  const tabloSatiri = (r: Satir): ReactNode => {
    if (!tablo) return null;
    const emirSatiri = goz === 'S' && r.emirKaydi !== undefined && !r.adim && !r.ara && !r.notlar, sipSatiri = sipAgac !== null && r.siparis !== undefined;
    const adimSatiri = goz === 'S' && r.adim === true && r.emirKaydi !== undefined && r.isler.length > 0 && !r.ara && !r.notlar;
    const adimSecili = adimSatiri && secIs === adimKimligi(r.isler[0]!);
    return (
      <>
        <div
          className="tc-pyq-tablo-satir" role="row" id={satirNo.has(r.kimlik) ? `${tabloKimligi}-${String(satirNo.get(r.kimlik))}` : undefined} data-secilebilir={emirSatiri || adimSatiri || sipSatiri ? '' : undefined} data-adim-satiri={adimSatiri ? r.isler[0]!.id : undefined}
          aria-selected={adimSatiri ? adimSecili : undefined} tabIndex={adimSatiri ? 0 : undefined} title={adimSatiri ? 'Adımı Gantt\'ta göster' : undefined}
          onClick={sipSatiri ? (ev) => { if (!tasinan && !(ev.target as Element).closest('button')) sipAgac.sec(r.siparis!.kok); } : emirSatiri ? (ev) => { if (!(ev.target as Element).closest('button')) satirSec(r.emirKaydi!); } : adimSatiri ? (ev) => { if (!(ev.target as Element).closest('button')) adimSatiriSec(r); } : undefined}
          onKeyDown={adimSatiri ? (ev) => { if (ev.target === ev.currentTarget && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); adimSatiriSec(r); } } : undefined}
        >
          {r.notlar ? null : kolonlar.map((k) => (
            <div key={k.id} className="tc-pyq-h" role={r.ara ? 'columnheader' : 'cell'} data-sutun={k.id} data-sayi={k.sayi ? '' : undefined}>
              {r.ara ? SUTUN_ADI[k.id as SutunKimligi].adimAdi : goz === 'T' ? tezgahHucresi(r, k.id) : r.siparis ? siparisHucresi(r, k.id as SutunKimligi) : r.adim ? adimHucresi(r, k.id as SutunKimligi) : r.emirKaydi ? emirHucresi(r.emirKaydi, r, k.id as SutunKimligi) : null}
            </div>
          ))}
        </div>
        <Ayrac tablo={tablo} />
      </>
    );
  };
  // Güncellemeyle kayan işin eski yeri (3532): kesik hayalet, emrin kuyruğu ve "eski"; çubuğunun üstüne gelinince ya da seçilince vurgulanır.
  const hayaletler = (r: { kimlik: string; isler: readonly KokpitIsi[] }) => {
    if (!eskiYer) return null;
    const l = goz === 'T' ? Object.values(m.isler).filter((x) => { const y = eskiYer[x.id]; return y !== undefined && satirKimligi({ ...x, m: y.m }) === r.kimlik; }) : r.isler;
    return l.flatMap((x) => {
      const y = eskiYer[x.id];
      if (!y || (Math.abs(x.S - y.S) <= 0.01 && y.m === x.m)) return [];
      const no = emirKuyrugu(emir.get(x.job)?.no ?? x.job);
      return [(
        <span
          className="tc-pyq-hayalet tc-pyq-eski" key={`eski-${x.id}`} data-eski-is={x.id} data-vurgu={ustteki === x.id || secIs === x.id ? '' : undefined}
          title={`${no} · ${o.eskiYerAdi ?? 'güncellemeden önceki yeri'} ${zaman(y.S)}`} ref={(el) => { yerYaz(el, (y.S - m.bas) * px, Math.max((y.C - y.S) * px, OKUNUR_EN)); }}
        >{o.eskiYerKisa ? `${no} · ${o.eskiYerKisa}` : `${no} eski`}</span>
      )];
    });
  };

  // 3792: bölünen adımın eski yeri; bölmeden önceki tezgâhının satırında, çubukların altındaki ince şeritte. Renge ek olarak yazı ve taramayla ayrılır.
  const bolEskileri = (r: { kimlik: string; isler: readonly KokpitIsi[] }) => {
    if (!bolOn) return null;
    const kok = m.isler[bolOn.isId];
    return bolOn.eski.flatMap((y) => {
      if (goz === 'T' ? !kok || satirKimligi({ ...kok, m: y.m }) !== r.kimlik : !r.isler.some((x) => adimKimligi(x) === bolOn.isId)) return [];
      const ayrinti = ` · ${tezgahKodu.get(y.m) ?? y.m} ${aralikYazisi(zaman, y.S, y.C)}`, yazi = `eski yer${ayrinti}`;
      return [<span className="tc-pyq-hayalet tc-pyq-eski tc-pyq-eski-alt" key={`bol-eski-${y.id}`} data-bol-eski={y.id} title={yazi} ref={(el) => { yerYaz(el, (y.S - m.bas) * px, Math.max((y.C - y.S) * px, OKUNUR_EN)); }}>eski yer<span className="tc-pyq-eski-ayrinti">{ayrinti}</span></span>];
    });
  };

  return (
    <div
      className="tc-pyq-tahta" data-olcek={olcek} data-tasima={tasinan ? '' : undefined} data-birlesme={birles ? '' : undefined} ref={kap} onScroll={() => { kaydirildi(); pencereyiBildir(); eksenEtiketleri(); }}
      onPointerMove={izle} onClickCapture={(ev) => {
        if (birlesBirakti.current) { birlesBirakti.current = false; ev.preventDefault(); ev.stopPropagation(); return; }
        // Klavyeyle (Space, çift tık) tutulan pay tıklanan kardeşe bırakılır.
        if (birles && !birlesOnay) { ev.preventDefault(); ev.stopPropagation(); const h = birlesHedefi(ev.target as Element, birles.kaynak); if (h !== null) birlesAc(birles.kaynak, h); else birak(); return; }
        if (balon && !(ev.target as Element).closest('.tc-pyq-balon, .tc-pyq-gelen')) setBalon(null); if (tasinan && !onay) { ev.preventDefault(); ev.stopPropagation(); birak(); } else if (menu && !(ev.target as Element).closest('.tc-pyq-menu')) setMenu(null); }}
    >
      <div className="tc-pyq-ic" ref={(el) => { ic.current = el; el?.style.setProperty('--en', `${String(en)}px`); el?.style.setProperty('--gun', `${String(24 * px)}px`); }}>
        {/* Tablo rolü satırlara aria-owns ile bağlı ayrı öğededir: Gantt düğmeleri ve sütun ayracı aynı satırlarda durur, role=table içinde
            satır ya da hücre olmayan çocuk olarak sayılırdı (axe aria-required-children). */}
        {tabloKipi && <div className="tc-pyq-tablo-sahip" role="table" aria-label={goz === 'T' ? 'Tezgâhlar' : sipAgac ? 'Siparişler' : 'Emirler'} ref={tabloSahibi} />}
        {eksen}
        {plansiz.length > 0 && (
          <div className="tc-pyq-satir tc-pyq-tepsi">
            <div className="tc-pyq-bas"><b>Yerleştirilecek</b><small title={planaAl && goz === 'T' ? 'Sürükleyip tezgâha bırakın' : undefined}>{plansiz.length} emir{planaAl && goz === 'T' ? ' · sürükleyip tezgâha bırakın' : ''}</small></div>
            <div className="tc-pyq-alan tc-pyq-fisler" role={tabloKipi ? 'presentation' : undefined}><div>
              {plansiz.map((e) => (
                <button
                  type="button" key={e.id} className="tc-pyq-fis" data-fis={e.id} title={`${e.no} · ${e.urun} · ${e.termin === null ? 'termin yok' : `termin ${zaman(e.termin)}`}`} aria-pressed={secEmir === e.id} data-tasinan={tasinan?.fis === e.id ? '' : undefined}
                  onClick={() => { if (!tasinan) sec(e.id, null); }} onDoubleClick={(ev) => { ev.preventDefault(); tutFis(e.id); }}
                  onPointerDown={(ev) => { if (ev.button > 0 || !planaAl || tasinan || goz !== 'T' || uzak || (ev.pointerType === 'touch' && secEmir !== e.id)) return; if (ev.pointerType === 'touch') parmakBas(ev); basilan.current = { id: FIS + e.id, x: ev.clientX, y: ev.clientY, tut: 0 }; }}
                  onContextMenu={(ev: FareOlayi<HTMLButtonElement>) => {
                    if (parmak.current) { ev.preventDefault(); return; }
                    if (!planaAl || tasinan || goz !== 'T') return;
                    ev.preventDefault();
                    const k = kap.current?.getBoundingClientRect();
                    setMenu({ id: e.id, fis: true, tut: 0, x: ev.clientX - (k?.left ?? 0) + (kap.current?.scrollLeft ?? 0), y: ev.clientY - (k?.top ?? 0) + (kap.current?.scrollTop ?? 0) });
                  }}
                  onPointerEnter={() => { imlecteki.current = FIS + e.id; }} onPointerLeave={() => { if (imlecteki.current === FIS + e.id) imlecteki.current = null; }}
                >
                  <b>{emirKuyrugu(e.no)}</b><span>{e.urun}</span><small>{e.termin === null ? 'termin yok' : `termin ${zaman(e.termin).slice(6)}`}</small>
                </button>
              ))}
            </div></div>
          </div>
        )}
        <MalzemeSeridi cubuklar={cubuklar} bas={m.bas} px={px} zaman={zaman} secEmir={secEmir} sec={(e) => { if (!tasinan) sec(e, null); }} yanan={yanan} uyar={uyar} />
        {satirlar.map((r) => (
          <div
            className="tc-pyq-satir" key={r.kimlik} data-satir={r.kimlik} data-d={r.durum} data-seritli={!tekSeritli(r) && (yerlesim.satir.get(r.kimlik) ?? 1) > 1 ? '' : undefined}
            data-pay-satir={r.payAlt ? r.isler[0]?.id : undefined} data-birles-aday={r.payAlt && birlesAdaylari.has(r.isler[0]?.id ?? '') ? '' : undefined} data-birles-hedef={r.payAlt && r.isler[0] !== undefined && (birles?.hedef ?? birlesOnay?.hedef) === r.isler[0].id ? '' : undefined}
            data-agac-adim={r.adim ? '' : undefined} data-agac-not={r.notlar ? '' : undefined} data-agac-ara={r.ara ? '' : undefined} data-grup={r.grup ? r.grup.ad : undefined}
            data-secili={tabloKipi && goz === 'S' && (r.siparis ? sipAgac?.secili === r.siparis.kok : r.emirKaydi !== undefined && !r.adim && !r.ara && !r.notlar && secEmir === r.kimlik) ? '' : undefined}
            data-sip-alt={sipAgac && !r.siparis ? '' : undefined}
            ref={(el) => { el?.style.setProperty('--seritler', String(tekSeritli(r) ? 1 : yerlesim.satir.get(r.kimlik) ?? 1)); }}
            data-aday={adaySatirlari ? (adaySatirlari.has(r.kimlik) ? 'evet' : 'hayir') : undefined} data-kisit={kisitlar?.get(r.kimlik)?.tur}
          >
            <div className="tc-pyq-bas" data-tablo={tabloKipi ? '' : undefined} data-durus={r.durus ? '' : undefined} title={tabloKipi || r.notlar ? undefined : `${r.tam ?? r.bas} · ${r.durus ?? r.alt}${yuk.get(r.kimlik)?.yazi ?? ''}`}>
              {r.grup ? grupBasligi(r) : tabloKipi ? tabloSatiri(r) : (
              <>
              {r.agacEmir !== undefined && agac
                ? <button type="button" className="tc-pyq-agac-ac" data-agac={r.agacEmir} aria-expanded={r.acik} title={`${r.tam ?? r.bas} · ${r.acik ? 'adımları gizle' : 'adımları göster'}`} onClick={() => { agac.ac(r.agacEmir!); }}><Simge ad="chev-right" boyut="k" /><b>{r.bas}</b><small>{r.alt}</small></button>
                : sorunBildir && !fasonlar.has(r.kimlik)
                ? <button type="button" className="tc-pyq-sorun" data-sorun-bildir={r.kimlik} aria-label={`${r.bas} için sorun bildir`} title={`${r.bas} · sorun bildir: arıza ya da bakım`} onClick={() => { sorunBildir(r.kimlik); }}><b>{r.bas}<Simge ad="wrench" boyut="k" /></b><small>{kisitEtiketi(r.kimlik) ?? r.durus ?? r.alt}</small></button>
                : <><b>{r.bas}</b><small>{kisitEtiketi(r.kimlik) ?? r.durus ?? r.alt}</small></>}
              {goz === 'T' && gelen?.satirlar.get(r.kimlik) && (
                <button
                  type="button" className="tc-pyq-gelen tc-pyq-gelen-satir" data-gelen-satir={r.kimlik} data-tur="saha" aria-expanded={balon?.id === r.kimlik}
                  aria-label={`${r.bas}: ${gelenYazisi(gelen.satirlar.get(r.kimlik)!)}`} onClick={(ev) => { if (!tasinan) balonAc(r.kimlik, ev.currentTarget, true); }}
                ><Simge ad={GELEN_SIMGESI.saha} boyut="k" /></button>
              )}
              {payNotu(r)}
              {goz === 'T' && m.mesai?.[r.kimlik]?.length ? <i className="tc-pyq-mesai-isaret" title={ekMesaiYazisi(m.mesai[r.kimlik]!, zaman)}>+ ek mesai</i> : null}
              {yuk.has(r.kimlik) && <i className="tc-pyq-yukcubuk" data-yuk={yuk.get(r.kimlik)!.sinif} ref={(el) => { el?.style.setProperty('--oran', String(yuk.get(r.kimlik)!.oran)); }} />}
              </>
              )}
            </div>
            <div className="tc-pyq-alan" role={tabloKipi ? 'presentation' : undefined} onClick={(ev) => { if (!(ev.target as Element).closest('button') && !tasinan && yanan) secimiKaldir?.(); }}>
              {ufukDisi}
              {(kapali.get(r.kimlik) ?? []).map(([a, b]) => <span className="tc-pyq-kapali" key={a} ref={(el) => { yerYaz(el, (a - m.bas) * px, (b - a) * px); }} />)}
              {goz === 'T' && (m.durus[r.kimlik] ?? []).map((d) => <span className="tc-pyq-durus" key={`${String(d.a)}-${String(d.b)}`} data-plan={d.ariza ? undefined : d.neden} title={d.ariza ? durusYazisi(d, zaman) : planliDurusYazisi(d, zaman)} ref={(el) => { yerYaz(el, (Math.max(d.a, m.bas) - m.bas) * px, (Math.min(d.b, m.son) - Math.max(d.a, m.bas)) * px); }}>{d.neden === 'ek' ? <b>{durusAdi(d.neden, d.baslik)}</b> : null}</span>)}
              {r.termin !== undefined && r.termin !== null && <span className="tc-pyq-satir-termin" data-d={r.durum} title={`Termin ${zaman(r.termin)}`} ref={(el) => { yerYaz(el, (r.termin! - m.bas) * px); }} />}
              {(() => {
                // 4233 D1: geç emirde (ve siparişte) terminden plan bitişine kuyruk; ne kadar geç olduğu çubukta okunur.
                const k = r.adim ? null : gecikmeKuyrugu(r.termin ?? null, r.siparis ? r.spOzet?.aralik?.C ?? null : r.emirKaydi?.bitis ?? null);
                return k && <span className="tc-pyq-gecikme" data-gecikme={r.kimlik} title={`Termin ${zaman(k.bas)} · plan bitişi ${zaman(k.son)} · ${k.rozet.slice(1)} geç`} ref={(el) => { yerYaz(el, (k.bas - m.bas) * px, (k.son - k.bas) * px); }}><b>{k.rozet}</b></span>;
              })()}
              {r.ozet && <span className="tc-pyq-ozet-cubuk" data-ozet={r.agacEmir} title={`${r.tam ?? r.bas} · adımlar ${zaman(r.ozet[0])} – ${zaman(r.ozet[1])}`} ref={(el) => { yerYaz(el, (r.ozet![0] - m.bas) * px, (r.ozet![1] - r.ozet![0]) * px); }} />}
              {r.agacEmir !== undefined && !r.ozet && r.isler.length === 0 && <span className="tc-pyq-agac-bos" data-agac-bos>planda yeri yok</span>}
              {r.notlar?.map((y) => <p className="tc-pyq-not" key={y}>{y}</p>)}
              {hayaletler(r)}
              {bolEskileri(r)}
              {(r.siparis || r.emirCubugu) && kademeCubugu(r)}
              {hucreGunleri?.has(r.kimlik) && gunHucreleri(r, hucreSirasi, hucreDurakAnahtari)}
              {!r.siparis && !r.emirCubugu && !hucreGunleri?.has(r.kimlik) && !(r.paylar !== undefined && !r.payAlt) && (() => {
                const ortu = darOrtusu(r.isler.filter((x) => r.adim || !yerlesim.kumeOf.has(x.id)).map((x) => {
                  const y = once?.[x.id] ?? x, c = yerlesim.is.get(x.id);
                  return { id: x.id, sol: (y.S - m.bas) * px, en: Math.max(6, c?.en ?? (y.C - y.S) * px), serit: r.adim ? 0 : c?.serit ?? 0 };
                }), KISA_IS);
                return r.isler.map((x) => {
                  const k = r.adim ? undefined : yerlesim.kumeOf.get(x.id);
                  if (k === undefined) return isDugmesi(x, r.adim, r.termin ?? null, ortu.get(x.id));
                  return k === x.id ? kumeDugmesi(k, r.termin ?? null) : null;
                });
              })()}
              {oneriIsi && oneri && !tasinanIs && (goz === 'T' ? oneri.tezgah : oneriIsi.job) === r.kimlik && (
                <span className="tc-pyq-hayalet" data-oneri="" ref={(el) => { yerYaz(el, (oneri.baslangic - m.bas) * px, (oneriIsi.C - oneriIsi.S) * px); }}>
                  {goz === 'T' ? '' : `${m.tezgahlar.find((t) => t.id === oneri.tezgah)?.kod ?? ''} · `}{zaman(oneri.baslangic).slice(6)} · −{sureYaz(oneriIsi.S - oneri.baslangic)}
                </span>
              )}
              {oneri?.planaAl !== undefined && !tasinan && goz === 'T' && oneri.tezgah === r.kimlik && (
                <span className="tc-pyq-hayalet" data-oneri="" ref={(el) => { yerYaz(el, (oneri.baslangic - m.bas) * px, FIS_SAATI * px); }}>{zaman(oneri.baslangic).slice(6)} · planla</span>
              )}
              {!tasinan && yerlestirme?.yerler.filter((b) => b.tezgah === r.kimlik).map((b) => {
                const ad = `${r.bas} · ${zaman(b.S).slice(6)} → ${bitisYazisi(zaman, b.S, b.C)} · ${b.enErken ? 'en erken biten yer' : 'boş yer'} · ${yerlestirme.fiil === 'tasi' ? 'taşı' : 'yerleştir'}`;
                return (
                  <button
                    type="button" key={`bos-${b.adimId}`} className="tc-pyq-hayalet tc-pyq-bosyer" data-bos-yer={b.tezgah} data-ilk={b.enErken ? '' : undefined} title={ad} aria-label={ad}
                    ref={(el) => { yerYaz(el, (b.S - m.bas) * px, (b.C - b.S) * px); }} onClick={() => { yerlestirme.yerlestir(b.tezgah); }}
                  >{b.enErken ? 'En erken' : yerlestirme.fiil === 'tasi' ? 'Taşı' : 'Buraya'} · {zaman(b.S).slice(-5)}</button>
                );
              })}
              {tasinan?.fis !== undefined && hedef?.satir === r.kimlik && (
                <span className="tc-pyq-hayalet" data-gecersiz={hedef.gecerli ? undefined : ''} ref={(el) => { yerYaz(el, (hedef.S - m.bas) * px, FIS_SAATI * px); }}>
                  {hedef.gecerli ? `${zaman(hedef.S).slice(6)} · planla` : <><span>buraya olmaz</span><small className="tc-pyq-hayalet-neden">Bu adımı yapmaz</small></>}
                </span>
              )}
              {tasinanIs && hedef?.satir === r.kimlik && (
                hedef.sira ? (
                  <span className="tc-pyq-hayalet" data-sira={hedef.sira.once ? 'once' : 'sonra'} data-gecersiz={hedef.sira.ret === null ? undefined : ''} ref={(el) => { yerYaz(el, (hedef.S - m.bas) * px, OKUNUR_EN); }}>
                    <span>{hedef.sira.ret === null ? hedef.sira.once ? 'önüne' : 'ardına' : 'olmaz'}</span>
                  </span>
                ) : <span className="tc-pyq-hayalet" data-gecersiz={hedef.gecerli && etkiNe?.gecerli !== false ? undefined : ''} title={!hedef.gecerli ? `Buraya olmaz: ${baslikAdi(r.kimlik) === null ? 'bu adımı yapmaz' : 'istasyon başlığı'}` : etkiNe?.gecerli === false ? etkiNe.ileti ?? undefined : undefined} ref={(el) => { yerYaz(el, (hedef.S - m.bas) * px, Math.max((tasinanIs.C - tasinanIs.S) * px, OKUNUR_EN)); }}>
                  <span>{!hedef.gecerli || etkiNe?.gecerli === false ? 'buraya olmaz' : `${zaman(yazilanS).slice(6)} · ${Math.abs(yazilanS - tasinanIs.S) < 0.01 ? 'yerinde' : `${yazilanS > tasinanIs.S ? '+' : '−'}${sureYaz(yazilanS - tasinanIs.S)}`}${etkiNe && Object.keys(etkiNe.kayan).length > 0 ? ` · ${String(Object.keys(etkiNe.kayan).length)} iş kayar` : ''}`}</span>
                  {!hedef.gecerli ? <small className="tc-pyq-hayalet-neden">Bu adımı yapmaz</small> : etkiNe?.gecerli === false && etkiNe.ileti ? <small className="tc-pyq-hayalet-neden">{etkiNe.ileti}</small> : null}
                </span>
              )}
            </div>
          </div>
        ))}
        {oklar.length > 0 && (
          <svg className="tc-pyq-oklar" aria-hidden="true">
            {oklar.map((k) => (
              <g key={`${k.kimden}>${k.kime}`} data-ok={`${k.kimden}>${k.kime}`} data-tur={k.tur} data-ters={k.ters ? '' : undefined} data-odak={odakHiza && odakOkuMu(k, m.isler, odakId) ? '' : undefined}><path d={k.yol} /><path className="tc-pyq-ok-ucu" d={k.uc} /></g>
            ))}
          </svg>
        )}
        {bolOklari.length > 0 && (
          <svg className="tc-pyq-oklar" aria-hidden="true">
            {bolOklari.map((k) => (
              <g key={k.ad} data-tur="o" data-bol-ok={k.ad} data-bol-ok-tur={k.tur}><path d={k.yol} /><path className="tc-pyq-ok-ucu" d={k.uc} /></g>
            ))}
          </svg>
        )}
        <div className="tc-pyq-simdi" ref={(el) => { yerYaz(el, (m.simdi - m.bas) * px); }} />
        {odakHiza && (['bas', 'bit'] as const).map((k) => (
          <div className="tc-pyq-odak-hiza" key={k} data-kenar={k} data-odak-hiza={k} aria-hidden="true" ref={(el) => { yerYaz(el, ((k === 'bas' ? odakHiza.S : odakHiza.C) - m.bas) * px); }} />
        ))}
        {tasinanIs && tasinan?.fis === undefined && hiza.map((c) => (
          <div className="tc-pyq-hiza" key={c.kenar} data-kenar={c.kenar} data-hizali={c.hizali ? '' : undefined} aria-hidden="true" ref={(el) => { yerYaz(el, (c.saat - m.bas) * px); }}>
            <span>{c.ad} · {zaman(c.saat).slice(-5)}{c.hizali ? ' · hizalı' : ''}</span>
          </div>
        ))}
        {ufukCizgi}
        {secili && secili.termin !== null && goz === 'T' && (
          <div className="tc-pyq-termin" ref={(el) => { yerYaz(el, (secili.termin! - m.bas) * px); }}><span>Termin {secili.no} · {zaman(secili.termin).slice(6)}</span></div>
        )}
        {balon && (() => {
          const l = (balon.satir ? gelen?.satirlar.get(balon.id) : gelen?.isler.get(balon.id)) ?? [];
          return l.length > 0 && (
            <div className="tc-pyq-balon" role="status" data-balon={balon.id} ref={(el) => { if (el) balonYerlestir(el, balon.x, balon.y, balon.alt); }}>
              {l.map((d) => <p key={d.anahtar} data-tur={d.baslik}><Simge ad={GELEN_SIMGESI[d.baslik]} boyut="k" /><span><b>{BASLIK_ADI[d.baslik]}:</b> {d.ne}{d.alt ? <small>{d.alt}</small> : null}</span></p>)}
            </div>
          );
        })()}
        {(() => {
          if (!panoIs || !panoEmir) return null;
          const x = panoIs, e = panoEmir, ortak = { m, e, x, zaman, sayim: o.adimSayim?.[x.id] };
          const bolAc = bol ? (id: string): void => { setPanoKapali(x.id); setKenar(false); bol(id); } : null;
          if (kenar) {
            const birlestirAc = o.birlestirAc ?? null;
            return createPortal(<AdimPanosu key="kenar" kip="kenar" {...ortak} bolAc={bolAc} birlestirAc={birlestirAc ? (id) => { setPanoKapali(x.id); setKenar(false); birlestirAc(id); } : null} kapat={() => { setKenar(false); setPanoKapali(x.id); }} />, document.body);
          }
          if (panoKapali === x.id) return null;
          return createPortal(<AdimPanosu key="kart" kip="kart" {...ortak} bolAc={bolAc} kapat={() => { setPanoKapali(x.id); }} ayrintiAc={() => { setKenar(true); }} ozetAc={o.ozetAc ?? undefined} yerlestir={(el) => { if (el) { panoOge.current = { el, id: x.id }; kartYerlestir(el, x.id); if (klavyeAcildi.current) { klavyeAcildi.current = false; el.focus({ preventScroll: true }); } } else panoOge.current = null; }} />, document.body);
        })()}
        {ipucu && !kartAcik && !tasinan && !menu && createPortal(<div className="tc-pyq-bar-ipucu" role="tooltip" ref={(el) => { if (el) ipucuYerlestir(el, ipucu); }}>{ipucu.yazi}</div>, document.body)}
        {menu && (
          <div className="tc-pyq-menu" role="menu" aria-label={emir.get(menu.fis ? menu.id : m.isler[menu.id]?.job ?? '')?.no ?? 'İş'} ref={(el) => { if (!el) return; const k = kap.current; if (k) { el.style.setProperty('--menu-en', `${String(k.clientWidth)}px`); el.style.setProperty('--menu-boy', `${String(k.clientHeight)}px`); } const alt = k ? k.scrollTop + k.clientHeight : Infinity; const y = menu.y + el.offsetHeight > alt && k ? Math.max(k.scrollTop, menu.y - el.offsetHeight) : menu.y; const sag = k ? k.scrollLeft + k.clientWidth : Infinity; const x = menu.x + el.offsetWidth > sag && k ? Math.max(k.scrollLeft, menu.x - el.offsetWidth) : menu.x; el.style.setProperty('--x', `${String(x)}px`); el.style.setProperty('--y', `${String(y)}px`); if (k) { const r = el.getBoundingClientRect(), t = k.getBoundingClientRect(), sinirX = t.left + k.clientLeft + k.clientWidth, sinirY = t.top + k.clientTop + k.clientHeight; const dx = Math.min(0, sinirX - r.right), dy = Math.min(0, sinirY - r.bottom); if (dx < 0 || dy < 0) { el.style.setProperty('--x', `${String(Math.max(k.scrollLeft, x + dx))}px`); el.style.setProperty('--y', `${String(Math.max(k.scrollTop, y + dy))}px`); } } el.querySelector('button')?.focus({ preventScroll: true }); }}>
            <button type="button" role="menuitem" onClick={() => { const x = m.isler[menu.id]; setMenu(null); if (menu.fis) sec(menu.id, null); else if (x) { sec(x.job, adimKimligi(x)); setKenar(true); } }}><Simge ad="list" boyut="k" /><span>Ayrıntı</span></button>
            {bol && !menu.fis && m.isler[menu.id] && (() => {
              const adimId = adimKimligi(m.isler[menu.id]!), bx = m.isler[adimId] ?? m.isler[menu.id]!;
              const neden = bolunemezNedeni(bx, emir.get(bx.job)?.adet ?? 0);
              return (
                <>
                  <button type="button" role="menuitem" data-bol-ac={menu.id} disabled={neden !== null} onClick={() => { const id = adimKimligi(m.isler[menu.id]!); setMenu(null); bol(id); }}><Simge ad="layers" boyut="k" /><span>{bx.pay ? 'Bölmeyi yönet' : 'Planda böl'}</span></button>
                  {neden !== null && <small data-bol-neden={menu.id}>{neden}</small>}
                </>
              );
            })()}
            {birlestir && !menu.fis && m.isler[menu.id]?.pay && (() => {
              const x = m.isler[menu.id]!, kardesler = adimPaylari(m, adimKimligi(x)).filter((y) => y.id !== x.id);
              if (kardesler.length === 0) return null;
              const hepsi = kardesler.length > 1 ? payBirlesmesi(m, x.id, 'hepsi') : null;
              return (
                <div role="group" aria-label="Şununla birleştir" className="tc-pyq-menu-grup" data-birles-menu={x.id}>
                  <small aria-hidden="true">Şununla birleştir</small>
                  {kardesler.map((y) => {
                    const r = payBirlesmesi(m, x.id, y.id);
                    return <button type="button" role="menuitem" key={y.id} data-birles-ile={y.id} disabled={r.hata !== null} onClick={() => { birlesAc(x.id, y.id); }}><Simge ad="fit" boyut="k" /><span>{payAdi(m, y)}<small>{r.hata ?? `birleşince ${String(r.adet)} adet`}</small></span></button>;
                  })}
                  {hepsi && <button type="button" role="menuitem" data-birles-hepsi={x.id} disabled={hepsi.hata !== null} onClick={() => { birlesAc(x.id, 'hepsi'); }}><Simge ad="fit" boyut="k" /><span>Bütün payları birleştir<small>{hepsi.hata ?? 'tek pay kalır, bölme kalkar'}</small></span></button>}
                </div>
              );
            })()}
          </div>
        )}
      </div>
      {onay && tasinanIs && hedef && (
        <>
        <div className="tc-pyq-alt-bosluk" aria-hidden="true" />
        {createPortal(
        <div className="tc-pyq-ipucu tc-pyq-tasima-onayi tc-pyq-alt-panel" role="group" aria-label="Taşımayı onayla">
          {tasinanIs.pay && <b className="tc-pyq-onay-tur" data-onay-tur="tasi">Taşı</b>}
          <span role="status">{hedef.sira ? `${emirKuyrugu(emir.get(tasinanIs.job)?.no ?? tasinanIs.job)} · ${siraYazisi(hedef.sira, hedef.satir)}` : `${onayCumlesi(
            emirKuyrugu(emir.get(tasinanIs.job)?.no ?? tasinanIs.job),
            goz !== 'T' || hedef.satir === satirKimligi(tasinanIs) ? (tasinanIs.fason ? 'Fason' : tezgahKodu.get(tasinanIs.m) ?? tasinanIs.m) : tezgahKodu.get(hedef.satir) ?? hedef.satir,
            zaman(yazilanS).slice(6), yazilanS - tasinanIs.S,
          )}${etkiNe?.gecerli !== false ? etkiCumlesi(etkiNe, zaman, m.simdi) : ''}`}</span>
          <Dugme onClick={vazgec}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={etkiNe?.gecerli === false} onClick={uygula} autoFocus>Uygula</Dugme>
        </div>,
        document.body,
        )}
        </>
      )}
      {tasinan && !onay && tasinan.fis === undefined && hedef && !birles?.hedef && (() => {
        const x = m.isler[tasinan.id], e = x ? emir.get(x.job) : undefined;
        if (!x || !e) return null;
        const tezgah = goz === 'T' ? hedef.satir : x.m;
        const tahmin = tasimaTahmini(m, e, x, tezgah, hedef.S, zaman);
        const sunucu = etkiNe !== null && etkiNe.gecerli;
        const etki = sunucu ? etkiCumlesi(etkiNe, zaman, m.simdi).replace(/^ · /, '') : tahminCumlesi(tahmin);
        const neden = !hedef.gecerli ? (baslikAdi(tezgah) === null ? 'Bu tezgâh adımın uygun tezgâhı değil.' : 'Burası istasyonun başlığı; altındaki tezgâhın satırına bırakın.') : hedef.sira ? hedef.sira.ret : etkiNe?.gecerli === false ? etkiNe.ileti ?? 'Sunucu bu yere bırakmayı kabul etmez.' : null;
        return createPortal(<AdimPanosu kip="surukle" m={m} e={e} x={x} zaman={zaman} sayim={o.adimSayim?.[x.id]} hedef={{ tezgah, S: yazilanS, tahmin: oturan ? { ...tahmin, yeniS: oturan.S, yeniC: oturan.C } : tahmin, etki, dogrulandi: sunucu, neden, ...(hedef.sira ? { sira: siraYazisi(hedef.sira, tezgah) } : saateSabit ? { saate: true as const } : {}) }} />, document.body);
      })()}
      {birlesOnay && birlesOnayi && (
        <>
        <div className="tc-pyq-alt-bosluk" aria-hidden="true" />
        {createPortal(
        <div className="tc-pyq-ipucu tc-pyq-tasima-onayi tc-pyq-alt-panel" role="group" aria-label="Birleştirmeyi onayla" data-birles-onayi="">
          <b className="tc-pyq-onay-tur" data-onay-tur="birlestir">Birleştir</b>
          <span role="status">{birlesOnayi.hata ?? `${birlesOnayi.cumle} · Uygula taslağınıza yazar, plan "Canlıya al" ile değişir`}</span>
          <Dugme onClick={() => { setBirlesOnay(null); }}>Vazgeç</Dugme>
          <Dugme tur="birincil" simge="check" disabled={birlesOnayi.komut === null} onClick={birlesUygula} autoFocus>Uygula</Dugme>
        </div>,
        document.body,
        )}
        </>
      )}
      {birles && !birlesOnay && (!tasinan || birles.hedef !== null) && (
        <p className="tc-pyq-ipucu" role="status" data-birles-ipucu="">
          {birlesSonucu ? `Birleştir: ${birlesSonucu.hata ?? birlesSonucu.cumle} · bırakın` : `${BIRLES_BOS} · ${birles.suruk ? 'boş yere bırakmak taşımaz' : 'kardeş paya tıklayın'}`} · Esc vazgeçer
        </p>
      )}
      {tasinan && !onay && !(birles && birles.hedef !== null) && <p className="tc-pyq-ipucu" role="status">{birles ? 'Kardeş payın üstüne bırakın: birleşir · başka yere ' : ''}{tasinan.suruk ? (birles ? 'bırakın: iş taşınır' : hedef?.sira ? 'Bırakın: iş sıraya girer' : 'Bırakın: iş taşınır') : (birles ? 'bırakmak için tıklayın ya da Space' : 'Bırakmak için tıklayın ya da Space')}{grupKaydir && coklu.size > 1 && coklu.has(tasinan.id) ? ` · seçili ${String(coklu.size)} iş aynı süre kayar` : ''}{etkiNe?.gecerli === false && etkiNe.ileti ? ` · ${etkiNe.ileti}` : ''}{etkiNe?.gecerli !== false ? etkiCumlesi(etkiNe, zaman, m.simdi) : ''}{hedefKisiti ? <span data-kisit-ipucu={hedef!.satir}>{` · ${m.tezgahlar.find((t) => t.id === hedef!.satir)?.kod ?? hedef!.satir}: ${hedefKisiti.uzun}`}</span> : null}{hiza.filter((c) => c.hizali).map((c) => ` · Hizalı: ${c.ad} ${zaman(c.saat).slice(-5)}`).join('')} · Esc vazgeçer</p>}
      {once && <p className="tc-pyq-ipucu" role="status">Onaylı plan gösteriliyor · işlerin üzerinde sizin değişikliğinizle ne kadar kaydığı yazar</p>}
    </div>
  );
}
