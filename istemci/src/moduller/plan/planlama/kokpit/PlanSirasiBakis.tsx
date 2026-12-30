import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Rozet, Simge, Tablo, useIzgaraListesi, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { useEmirKisa } from '../ortak/emir-no.ts';
import { useAnlik } from './anlik.ts';
import { ImlecIpucu } from './ImlecIpucu.tsx';
import { malzemeKisaNotu, malzemeNotu, type EmirMalzemeleri, type MalzemeSatiri } from './malzeme.ts';
import { kisaGecikme } from './gecikme-kuyrugu.ts';
import { cikarilma, plansizAdi, sureYaz, type Cikarilma, type EmirDurumu, type KokpitModeli } from './kurallar.ts';
import type { IsSatiri } from './is-gorunumu.ts';
import { elleSiradaMi, type BirakmaYeri, type IstasyonSiralari } from './istasyon-sirasi.ts';
import {
  PLANSIZ_ISTASYON, SIPARIS_ASAMALARI, SIPARIS_ASAMA_ADI, SIRA_ASAMALARI, SIRA_ASAMA_ADI, grupSayimi, istasyonlar, kaynaklar, satirAsamasi, siparisSatirlari, type Istasyon, type IstasyonIsi, type KaynakModeli, type PlanKisisi, type SiparisSatiri, type SiraAsamasi, type SiraBakisi,
} from './plan-sirasi-bakis.ts';
import { ortadanKisalt, type EmirBilgisi, type SiraliKart, type SiraSatiri } from './plan-sirasi.ts';
import { SU_AN_ADI, tarihSaat } from './tablo.ts';
import { YayinIsaretleri } from './yayin.ts';

// 4568: Plan sırasının Üretim emirleri · Kanban, Siparişler (Tablo, Kanban) ve İstasyonlar (Tablo, Kanban) bakışları. Üretim emirleri · Tablo
// PlanSirasi'nin kendi listesidir. Karta basmak emri seçer (seçim çubuğu aynı). Aşama sahadan ve plandan gelir.
// 4662 D2: Emirler ve Siparişler kanbanında kart aynı sütunda (Sırada, Üretimde, Fasonda) sürüklenince, sipariş tablosunda tutamakla
// sürüklenince sıra değişir; kural emir tablosununkidir (PlanSirasi). Sütunlar arasında yalnız emir Plansız ile Sırada arasında taşınır.
export interface BakisOzellikleri {
  bakis: SiraBakisi;
  kip: 'tablo' | 'kanban';
  m: KaynakModeli;
  // 4766: Makine ve kişi bakışının kişileri (çalışmanın personeli).
  kisiler?: readonly PlanKisisi[] | undefined;
  sk: readonly SiraliKart[];
  satirlar: readonly SiraSatiri[];
  isler: readonly IsSatiri[];
  islerEmre: ReadonlyMap<string, readonly IsSatiri[]>;
  zaman: (t: number) => string;
  // Seçim (emir satırının anahtarı); yazamayan kişide null.
  secim: ReadonlySet<string>;
  secKapa: ((anahtar: string) => void) | null;
  // Siparişi verilen siparişin yerine taşır; sıra değişemezse null (neden alttaki şeritte yazar).
  siparisTasi: ((kart: string, komsuKart: string) => void) | null;
  // Emirlerin malzeme durumu (emir kartındaki işaret, tablodakiyle aynı).
  malzeme?: EmirMalzemeleri['satirlar'] | undefined;
  // Emir kanbanında Plansız ile Sırada arasında taşıma; olmaz: bırakılamıyorsa nedeni.
  asamaya?: AsamayaTasima | null;
  // 4662 D2: sürükleyerek sıralama (PlanSirasi verir); sıra değişemezken null.
  surukleme?: BakisSurukleme | null;
  // 4662 D4: emrin sütun bilgileri (proje, malzeme); İstasyonlar tablosunun operasyon sütunları için.
  bilgiler?: ReadonlyMap<string, EmirBilgisi>;
  // 4662 D3, 4818: İstasyonlar ve Makine ve kişi bakışında işi elle sıraya koyma; yazamayan kişide ya da taslak yokken null.
  istasyonTasima?: IstasyonTasimasi | null;
  // 4818: elle sıra verilmiş tezgâhlar; işaret yazamayan kişide de görünür.
  elleSiralar?: IstasyonSiralari;
}

// Sürüklenen ya da üstüne bırakılan satır: kartı (sipariş kökü) ve çok emirli kartın içindeki emri.
export interface SiraHedefi { anahtar: string; kart: string; emir: string | null; sira: string | null }
export interface BakisSurukleme {
  tutulan: string | null;
  birak: { anahtar: string; once: boolean } | null;
  // Emir satırı olmayan hedefler (sipariş satırı) bırakma ipucu için bildirilir.
  hedefler: (h: ReadonlyMap<string, SiraHedefi>) => void;
  basla: (h: SiraHedefi) => void;
  bitir: () => void;
  // Hedef kabul edilirse true (bırakma yeri gösterilir). kardesler: aynı listede görünen kartlar; başka siparişin üstünde çizgi onun ilk
  // görünen kartının üstüne ya da son görünen kartının altına çizilir.
  ustunde: (h: SiraHedefi, once: boolean, kardesler?: readonly SiraHedefi[]) => boolean;
  birakildi: (h: SiraHedefi) => void;
  tus: (ev: KeyboardEvent, h: SiraHedefi) => void;
  // İmleç geçerli bir kartın üstünden ayrıldı: bırakma çizgisi ve ipucu kalkar.
  disari?: () => void;
}
export interface AsamayaTasima { olmaz: (emir: string, nereden: SiraAsamasi, nereye: SiraAsamasi) => string | null; birak: (emir: string, nereye: SiraAsamasi) => void }
// İstasyonda taşıma: işin tezgâhtaki yeri yazılır, saati kilitlenmez (4818; hemen taslağa yazılır, Geri al ile döner).
export interface IstasyonTasimasi {
  // Adımın yapılabileceği makineler ya da kişiler (tezgâh kimliği).
  adaylar: (isId: string) => readonly string[];
  // okla: ok tuşu; art arda basış tek taşımadır.
  birak: (isId: string, yer: BirakmaYeri, okla?: boolean) => void;
  // Yer rotaya uyuyor mu (aynı emrin öncülünün önüne bırakılmaz).
  uyar: (isId: string, yer: BirakmaYeri) => boolean;
  // Aynı makinede yer değiştirebilen öndeki (-1) ya da arkadaki (1) iş.
  komsu: (isId: string, adim: -1 | 1) => string | null;
  // Başka makineye: o makinede öncülden sonraki ilk boşluğun sırasına.
  makineyeTasi: (isId: string, tezgah: string) => void;
  // Verilen tezgâhların elle sırasını kaldırır.
  kaldir: (tezgahlar: readonly string[]) => void;
}
// Taşınabilen iş: planda yeri var, başlamamış ve bitmemiş, fason değil (aşama sirada ya da yakın), kilitsiz, bölünmemiş.
const tasinirMi = (x: IstasyonIsi): boolean => x.S !== null && x.C !== null && x.tezgah !== null && (x.asama === 'sirada' || x.asama === 'yakin') && !x.kilitli && x.pay === null;

// Sırası elle değişen sütunlar: plansız işin sırası yok, biten iş sıradan çıkmıştır.
const SIRALI_ASAMA: ReadonlySet<SiraAsamasi> = new Set(['sirada', 'uretimde', 'fason']);
const siparisHedefi = (s: SiparisSatiri): SiraHedefi => ({ anahtar: s.anahtar, kart: s.kart, emir: null, sira: s.sira });
const emirHedefi = (s: SiraSatiri): SiraHedefi => ({ anahtar: s.anahtar, kart: s.kart, emir: s.alt ? s.emirler[0]!.id : null, sira: s.sira });

const DURUM_TONU: Readonly<Record<EmirDurumu, RozetTonu | null>> = { gec: 'hata', risk: 'uyari', plansiz: 'uyari', iyi: null };
const durumYazisi = (d: EmirDurumu, gecikme: number | null, cikma: Cikarilma | null = null): string => (d === 'gec' ? (gecikme !== null && gecikme > 0 ? `${sureYaz(gecikme)} geç` : 'Geç') : d === 'risk' ? 'Riskli' : d === 'plansiz' ? plansizAdi(cikma) : 'Zamanında');
const DurumRozeti = ({ d, gecikme, cikma = null, hep = false }: { d: EmirDurumu; gecikme: number | null; cikma?: Cikarilma | null; hep?: boolean }) => {
  const ton = DURUM_TONU[d] ?? (hep ? 'tamam' : null);
  // Rozette yalnız en büyük birim ("4 gün geç"); tam süre ipucunda ve CSV'de (Plan sırası Emirler tablosuyla aynı).
  const kisa = d === 'gec' && gecikme !== null && gecikme > 0 ? kisaGecikme(gecikme) : durumYazisi(d, gecikme, cikma);
  return ton ? <span title={durumYazisi(d, gecikme, cikma)}><Rozet ton={ton} gorunum="cizgi">{kisa}</Rozet></span> : null;
};
const siparisCikmasi = (s: Pick<SiparisSatiri, 'satirlar'>): Cikarilma | null => cikarilma(s.satirlar.flatMap((x) => x.emirler));
const ASAMA_SIMGE: Readonly<Record<SiraAsamasi, 'alert' | 'list' | 'play' | 'truck' | 'check'>> = { plansiz: 'alert', sirada: 'list', uretimde: 'play', fason: 'truck', bitti: 'check' };
const AsamaCipi = ({ a, ad = SIRA_ASAMA_ADI[a] }: { a: SiraAsamasi; ad?: string }) => <span className="tc-pyq-psb-asama" data-asama={a}><Simge ad={ASAMA_SIMGE[a]} boyut="k" />{ad}</span>;
// Siparişin rozetleri: gecikme emirlerinden, plansız emir sayısı ayrıca. Bütün emri kişi çıkardıysa nedeni yazar.
const plansizYazisi = (s: SiparisSatiri): string | null => (s.plansiz === 0 ? null : s.plansiz < s.emirSayisi ? `${String(s.plansiz)} plansız` : plansizAdi(siparisCikmasi(s)));
const SiparisRozetleri = ({ s, hep = false }: { s: SiparisSatiri; hep?: boolean }) => {
  const plansiz = plansizYazisi(s);
  return <>{(s.durum !== 'plansiz' || plansiz === null) && <DurumRozeti d={s.durum} gecikme={s.gecikme} hep={hep && plansiz === null} />}{plansiz !== null && <Rozet ton="uyari" gorunum="cizgi">{plansiz}</Rozet>}</>;
};
// Siparişin emirleri tek bakışta: emir başına bir nokta, biçimi ve rengi aşaması; geç emir kırmızı. Ekran okuyucu ve ipucu yazıyla okur.
// Çok emirli siparişte kalanı sayıyla yazar (geç varsa kırmızı): noktalar kartı ve tabloyu genişletmez.
const EN_COK_NOKTA = 8;
const EmirNoktalari = ({ s }: { s: SiparisSatiri }) => {
  const yazi = s.emirAsamalari.map((x) => `${ortadanKisalt(x.no)} ${SIRA_ASAMA_ADI[x.asama]}${x.gec ? ', geç' : ''}`).join('\n'), kalan = s.emirAsamalari.slice(EN_COK_NOKTA);
  return <span className="tc-pyq-psb-noktalar" role="img" aria-label={yazi} title={yazi}>{s.emirAsamalari.slice(0, EN_COK_NOKTA).map((x) => <i key={x.no} data-asama={x.asama} data-gec={x.gec ? '' : undefined} />)}{kalan.length > 0 && <b data-gec={kalan.some((x) => x.gec) ? '' : undefined}>{`+${String(kalan.length)}`}</b>}</span>;
};

export function PlanSirasiBakis(o: BakisOzellikleri) {
  if (o.bakis === 'siparis') return o.kip === 'tablo' ? <SiparisTablosu o={o} /> : <SiparisKanbani o={o} />;
  if (o.bakis === 'istasyon' || o.bakis === 'kaynak') return o.kip === 'tablo' ? <IstasyonTablosu o={o} /> : <IstasyonKanbani o={o} />;
  return <EmirKanbani o={o} />;
}

// Kanban: yana kayan sütunlar; sütun başlığında ad ve sayı, kartlar sırasıyla. Boş sütun da görünür (aşamalarda akış okunsun).
interface Sutunu { anahtar: string; ad: string; alt?: string | null; asama?: SiraAsamasi; kartlar: ReactNode[]; bilgi?: ReactNode; simge?: 'cpu' | 'user' | undefined; grup?: string | undefined }
// Kanban sürüklemesi: kart [data-kanban-kart] anahtarıyla bulunur; yalnız aynı sütundaki karta bırakılır.
// capraz: başka sütundaki karta da bırakılır (istasyonda makine değişir).
// sutuna: kartın üstüne değil sütunun boş yerine bırakma (4766; boş makineye ya da kişiye); kabul etmezse yer gösterilmez. yazi: o sütunda imlecin yanında yazan (ne olacağı ya da neden olmadığı).
interface KanbanTasima { s: BakisSurukleme; hedef: (anahtar: string) => SiraHedefi | null; capraz?: boolean; sutuna?: { kabul: (sutun: string) => boolean; birak: (sutun: string) => void; yazi?: (sutun: string) => string | null } }
interface KanbanGrubu { anahtar: string; ad: string; not: string }
function Kanban({ etiket, sutunlar, bos, tasima = null, gruplar = null }: { etiket: string; sutunlar: readonly Sutunu[]; bos: string; tasima?: KanbanTasima | null; gruplar?: readonly KanbanGrubu[] | null }) {
  const kaynakSutun = useRef<string | null>(null);
  const [uzerinde, setUzerinde] = useState<string | null>(null);
  const [yazi, setYazi] = useState<{ sutun: string; olur: boolean; metin: string } | null>(null);
  const yaziSec = (y: typeof yazi): void => { setYazi((e) => (e?.sutun === y?.sutun && e?.olur === y?.olur && e?.metin === y?.metin ? e : y)); };
  const sutunOf = (ev: DragEvent): string | null => (ev.target as Element).closest?.('[data-sutun]')?.getAttribute('data-sutun') ?? null;
  const kartOf = (ev: DragEvent): { h: SiraHedefi; el: Element } | null => {
    const el = (ev.target as Element).closest?.('[data-kanban-kart]');
    if (!el || !tasima) return null;
    if (!tasima.capraz && el.closest('[data-sutun]')?.getAttribute('data-sutun') !== kaynakSutun.current) return null;
    const h = tasima.hedef(el.getAttribute('data-kanban-kart') ?? '');
    return h ? { h, el } : null;
  };
  // Kaydırılmış sütunda başlığın arkasında ya da altta gizli duran karta bırakılmış sayılmaz; kişi görmediği yere bırakmaz.
  const gorunenKartlar = (sutunu: Element | null): Element[] => {
    const liste = sutunu?.querySelector('.tc-pyq-psb-kartlar')?.getBoundingClientRect(), tum = [...(sutunu?.querySelectorAll('[data-kanban-kart]') ?? [])];
    const gorunen = liste ? tum.filter((x) => { const r = x.getBoundingClientRect(); return r.bottom > liste.top && r.top < liste.bottom; }) : [];
    return gorunen.length > 0 ? gorunen : tum;
  };
  // Bırakma çizgisi kartların arasındadır; aralığa, başlığa ya da son kartın altına bırakılan kart o sütunun en yakın kartına bırakılmış sayılır.
  const yakinOf = (ev: DragEvent): { h: SiraHedefi; el: Element } | null => {
    if (!tasima || sutunOf(ev) !== kaynakSutun.current) return null;
    const uzaklik = (el: Element): number => { const r = el.getBoundingClientRect(); return Math.max(r.top - ev.clientY, ev.clientY - r.bottom, 0); };
    const el = gorunenKartlar((ev.target as Element).closest('[data-sutun]')).reduce<Element | null>((a, b) => (a === null || uzaklik(b) < uzaklik(a) ? b : a), null);
    const h = tasima.hedef(el?.getAttribute('data-kanban-kart') ?? '');
    return el && h ? { h, el } : null;
  };
  const olaylar = tasima ? {
    onDragStart: (ev: DragEvent) => {
      const el = (ev.target as Element).closest?.('[data-kanban-kart]');
      const h = el ? tasima.hedef(el.getAttribute('data-kanban-kart') ?? '') : null;
      if (!el || !h) return;
      kaynakSutun.current = el.closest('[data-sutun]')?.getAttribute('data-sutun') ?? null;
      ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', h.anahtar);
      tasima.s.basla(h);
    },
    onDragEnd: () => { kaynakSutun.current = null; setUzerinde(null); setYazi(null); tasima.s.bitir(); },
    onDragOver: (ev: DragEvent) => {
      const k = kartOf(ev) ?? yakinOf(ev);
      if (!k) {
        const y = sutunOf(ev), baska = y !== null && y !== kaynakSutun.current, ol = baska && tasima.sutuna?.kabul(y) === true;
        const metin = baska ? tasima.sutuna?.yazi?.(y) ?? null : null;
        if (ol) ev.preventDefault();
        tasima.s.disari?.(); setUzerinde(ol ? y : null); yaziSec(metin === null || y === null ? null : { sutun: y, olur: ol, metin });
        return;
      }
      setUzerinde(null); setYazi(null);
      const r = k.el.getBoundingClientRect();
      const kardesler = gorunenKartlar(k.el.closest('[data-sutun]')).flatMap((x) => tasima.hedef(x.getAttribute('data-kanban-kart') ?? '') ?? []);
      if (tasima.s.ustunde(k.h, ev.clientY < r.top + r.height / 2, kardesler)) ev.preventDefault();
    },
    onDrop: (ev: DragEvent) => { const k = kartOf(ev) ?? yakinOf(ev); setUzerinde(null); setYazi(null); if (!k) { const y = sutunOf(ev); if (y !== null && tasima.sutuna?.kabul(y)) { ev.preventDefault(); kaynakSutun.current = null; tasima.sutuna.birak(y); } return; } ev.preventDefault(); kaynakSutun.current = null; tasima.s.birakildi(k.h); },
  } : {};
  const sutun = (s: Sutunu) => (
    <section key={s.anahtar} className="tc-pyq-psb-sutun" role="listitem" aria-label={`${s.ad}: ${String(s.kartlar.length)}`} data-asama={s.asama} data-sutun={s.anahtar} data-uzerinde={uzerinde === s.anahtar ? '' : undefined}>
      <header><b>{s.asama && <Simge ad={ASAMA_SIMGE[s.asama]} boyut="k" />}{s.simge && <Simge ad={s.simge} boyut="k" />}{s.ad}</b><span className="tc-pyq-psb-sayi">{s.kartlar.length}</span>{s.alt && <small>{s.alt}</small>}{s.bilgi}</header>
      <div className="tc-pyq-psb-kartlar">{s.kartlar.length > 0 ? s.kartlar : <p className="tc-pyq-psb-bos">{bos}</p>}</div>
    </section>
  );
  const kutu = yazi && <ImlecIpucu olmaz={!yazi.olur}>{yazi.metin}</ImlecIpucu>;
  if (gruplar) return (
    <div className="tc-pyq-psb-kanban" data-gruplu="" {...olaylar}>
      {kutu}
      {gruplar.map((g) => (
        <section key={g.anahtar} className="tc-pyq-psb-grup" aria-label={g.ad}>
          <h3><span><b>{g.ad}</b><small>{g.not}</small></span></h3>
          <div role="list" aria-label={`${g.ad}: ${etiket}`}>{sutunlar.filter((s) => s.grup === g.anahtar).map(sutun)}</div>
        </section>
      ))}
    </div>
  );
  return (
    <>
      <div className="tc-pyq-psb-kanban" role="list" aria-label={etiket} {...olaylar}>{sutunlar.map(sutun)}</div>
      {kutu}
    </>
  );
}

// Taşınır kart sürüklenir ve odaktayken ↑ ↓ ile bir sıra kayar; sırası olmayan (plansız) kart yalnız sürüklenir.
interface KartTasimasi { h: SiraHedefi; s: BakisSurukleme }
function Kart({ k, secili, sec, etiket, ipucu, d, tasi = null, children }: { k: string; secili: boolean; sec: (() => void) | null; etiket: string; ipucu: string; d: EmirDurumu; tasi?: KartTasimasi | null; children: ReactNode }) {
  const sirali = tasi !== null && tasi.h.sira !== null;
  const surukle = tasi ? {
    draggable: true, 'data-kanban-kart': tasi.h.anahtar,
    'data-tutulan': tasi.s.tutulan === tasi.h.anahtar ? '' : undefined,
    'data-birak': tasi.s.birak?.anahtar === tasi.h.anahtar ? (tasi.s.birak.once ? 'once' : 'sonra') : undefined,
    onKeyDown: (ev: KeyboardEvent) => { tasi.s.tus(ev, tasi.h); },
  } : {};
  const title = `${ipucu}${tasi ? `\n${sirali ? 'Sürükleyin ya da ↑ ↓' : 'Sırada sütununa sürükleyince plana girer'}` : ''}`;
  const yon = sirali ? '; sırası yukarı ve aşağı okla değişir' : '';
  // Parmakla sürükleme yalnız tutamaktan: kartın gövdesinden dokununca sütun kayar.
  const govde = tasi ? <><span className="tc-pyq-psb-govde">{children}</span><span className="tc-pyq-ps-tut tc-pyq-psb-tut" aria-hidden="true"><Simge ad="sort" boyut="k" /></span></> : children;
  return sec ? (
    <button type="button" className="tc-pyq-psb-kart" data-kart={k} data-d={d} data-secili={secili ? '' : undefined} aria-pressed={secili} aria-label={`${etiket}; ${secili ? 'seçimden çıkar' : 'seç'}${yon}`} title={title} onClick={sec} {...surukle}>{govde}</button>
  ) : <article className="tc-pyq-psb-kart" data-kart={k} data-d={d} aria-label={`${etiket}${yon}`} title={title} tabIndex={tasi ? 0 : undefined} {...surukle}>{govde}</article>;
}
// Kartın iki satırı: üstte sıra, kısa no, ad ve işaretler; altta tek satır bilgi. Geniş sütunda ikisi yan yana durur (plan-sirasi.css).
const KartUstu = ({ sira, no, ad, children }: { sira: string | number | null; no: string; ad: string | null; children?: ReactNode }) => (
  <span className="tc-pyq-psb-kart-ust"><b className="tc-pyq-psb-no">{sira ?? '—'}</b><b className="tc-pyq-mono">{no}</b><span className="tc-pyq-psb-ad">{ad}</span>{children}</span>
);
const birlestir = (l: readonly (string | null | false | undefined)[], ara = ' · '): string => l.filter(Boolean).join(ara);
// Saatsiz gün ("31.12 Per 23:59" -> "31.12 Per"); tam yazı ipucunda ve CSV'de.
const gunYazisi = (zaman: (t: number) => string, t: number): ReactNode => <span title={zaman(t)}>{zaman(t).replace(/ \d{2}:\d{2}$/, '')}</span>;
const terminKisa = (zaman: (t: number) => string, t: number | null): string => (t === null ? 'termin yok' : `termin ${zaman(t).slice(0, 5)}`);
const makineKodu = (x: Pick<IsSatiri, 'tezgahAdi'>): string | null => x.tezgahAdi?.split(' · ')[0] ?? null;
const MalzemeIsareti = ({ l }: { l: readonly MalzemeSatiri[] | undefined }) => {
  const not = malzemeNotu(l);
  return not === null ? null : <span className="tc-pyq-psb-isaret" role="img" aria-label={not} title={not}><Simge ad={malzemeKisaNotu(l) === 'termini yok' ? 'calendar' : 'box'} boyut="k" /></span>;
};

function EmirKanbani({ o }: { o: BakisOzellikleri }) {
  const kisa = useEmirKisa();
  const asamalar = useMemo(() => new Map(o.satirlar.filter((s) => s.emirler.length === 1).map((s) => [s.anahtar, { s, a: satirAsamasi(s, o.islerEmre) }])), [o.satirlar, o.islerEmre]);
  const sutunlar = useMemo((): Sutunu[] => {
    const kova = new Map<SiraAsamasi, ReactNode[]>(SIRA_ASAMALARI.map((a) => [a, []]));
    for (const { s, a } of asamalar.values()) {
      const e = s.emirler[0]!;
      const siradaki = (o.islerEmre.get(e.id) ?? []).find((x) => x.asama !== 'bitti');
      const tasi = o.surukleme && ((s.sira !== null && SIRALI_ASAMA.has(a)) || (a === 'plansiz' && o.asamaya)) ? { h: emirHedefi(s), s: o.surukleme } : null;
      const adet = s.adet === null ? null : `${s.adet.toLocaleString('tr-TR')} adet`, makine = siradaki ? makineKodu(siradaki) : null;
      // Süren işte başlangıç geçmiştir; yalnız makinesi yazar.
      const bas = siradaki && siradaki.S !== null && siradaki.asama !== 'uretimde' ? tarihSaat(o.zaman, siradaki.S) : null;
      kova.get(a)!.push(
        <Kart key={s.anahtar} k={s.anahtar} secili={o.secim.has(s.anahtar)} sec={o.secKapa ? () => { o.secKapa?.(s.anahtar); } : null} etiket={`${s.sira ?? '—'}. ${s.no}`} d={s.durum} tasi={tasi}
          ipucu={birlestir([s.no, birlestir([s.bilgi.kod, s.bilgi.ad], ' '), siradaki ? birlestir([`${String(siradaki.adimNo)}. ${siradaki.adimAd}`, makine]) : null, `Termin ${s.termin === null ? 'yok' : o.zaman(s.termin)}`], '\n')}>
          <KartUstu sira={s.sira} no={kisa(s.no)} ad={s.bilgi.ad ?? s.bilgi.kod}>
            <MalzemeIsareti l={o.malzeme?.[e.id]} />
            <DurumRozeti d={s.durum} gecikme={s.gecikme} cikma={cikarilma(s.emirler)} />
          </KartUstu>
          <small className="tc-pyq-psb-alt">{birlestir([birlestir([bas, makine], ' '), terminKisa(o.zaman, s.termin), adet])}</small>
        </Kart>,
      );
    }
    return SIRA_ASAMALARI.map((a) => ({ anahtar: a, ad: SIRA_ASAMA_ADI[a], asama: a, kartlar: kova.get(a)! }));
  }, [o, asamalar, kisa]);
  const hedefler = useMemo(() => new Map(o.satirlar.map((s) => [s.anahtar, emirHedefi(s)])), [o.satirlar]);
  const g = o.asamaya ?? null, tutulan = asamalar.get(o.surukleme?.tutulan ?? '');
  // Bırakma anında tutulan kart hâlâ bellidir (dragend sonra gelir).
  const olmaz = (y: string): string | null => (g && tutulan ? g.olmaz(tutulan.s.emirler[0]!.id, tutulan.a, y as SiraAsamasi) : null);
  const tasima: KanbanTasima | null = o.surukleme ? {
    s: o.surukleme, hedef: (k: string) => hedefler.get(k) ?? null,
    ...(g ? { sutuna: {
      kabul: (y: string) => tutulan !== undefined && olmaz(y) === null,
      birak: (y: string) => { if (tutulan) g.birak(tutulan.s.emirler[0]!.id, y as SiraAsamasi); o.surukleme?.bitir(); },
      yazi: (y: string) => (tutulan ? olmaz(y) ?? (y === 'sirada' ? 'Plana girer, ilk boş yere yerleşir' : 'Plandan çıkar, Plansız\'a geçer') : null),
    } } : {}),
  } : null;
  return <Kanban etiket="Üretim emirleri kanbanı" sutunlar={sutunlar} bos="Emir yok" tasima={tasima} />;
}

// Sipariş satırlarının hedefleri sürükleme ipucu için PlanSirasi'ye bildirilir.
function useSiparisHedefleri(satirlar: readonly SiparisSatiri[], yaz: BakisSurukleme['hedefler'] | undefined): ReadonlyMap<string, SiraHedefi> {
  const hedefler = useMemo(() => new Map(satirlar.map((s) => [s.anahtar, siparisHedefi(s)])), [satirlar]);
  useEffect(() => { yaz?.(hedefler); }, [hedefler, yaz]);
  return hedefler;
}

// Yalnız siparişler; siparişsiz emirler Emirler bakışındadır (sayısı alttaki şeritte). Süzgeçte görünmeyen sipariş listeden düşer; sıra no'su
// bütün plandaki yeridir, bu yüzden arada sayı atlayabilir.
const useSiparisler = (o: BakisOzellikleri): SiparisSatiri[] => useMemo(() => siparisSatirlari(o.sk, o.satirlar, o.islerEmre).filter((s) => !s.siparissiz && s.satirlar.length > 0), [o.sk, o.satirlar, o.islerEmre]);

function SiparisKanbani({ o }: { o: BakisOzellikleri }) {
  const kisa = useEmirKisa();
  const satirlar = useSiparisler(o);
  const hedefler = useSiparisHedefleri(satirlar, o.surukleme?.hedefler);
  const sutunlar = SIPARIS_ASAMALARI.map((a): Sutunu => ({
    anahtar: a, ad: SIPARIS_ASAMA_ADI[a], asama: a,
    kartlar: satirlar.filter((s) => s.asama === a).map((s) => (
      <Kart key={s.anahtar} k={s.anahtar} secili={false} sec={null} etiket={`${s.sira ?? '—'}. ${s.no}`} d={s.durum}
        ipucu={birlestir([s.no, s.musteri, `Termin ${s.termin === null ? 'yok' : o.zaman(s.termin)}`, s.bitis !== null && `Biter ${o.zaman(s.bitis)}`, `${s.adet.toLocaleString('tr-TR')} adet`], '\n')}
        tasi={o.surukleme && s.sira !== null && SIRALI_ASAMA.has(a) ? { h: siparisHedefi(s), s: o.surukleme } : null}>
        <KartUstu sira={s.sira} no={kisa(s.no)} ad={s.musteri}>
          <SiparisRozetleri s={s} />
        </KartUstu>
        <small className="tc-pyq-psb-alt"><EmirNoktalari s={s} />{birlestir([`${String(s.emirSayisi)} emir`, terminKisa(o.zaman, s.termin), s.bitis !== null && `biter ${o.zaman(s.bitis).slice(0, 5)}`, `${s.adet.toLocaleString('tr-TR')} adet`])}</small>
      </Kart>
    )),
  }));
  const tasima: KanbanTasima | null = o.surukleme ? {
    s: o.surukleme, hedef: (k) => hedefler.get(k) ?? null,
    // Siparişin aşaması emirlerinden gelir: başka sütuna bırakılmaz, imlecin yanında nedeni yazar.
    sutuna: { kabul: () => false, birak: () => undefined, yazi: (a) => `${SIPARIS_ASAMA_ADI[a as keyof typeof SIPARIS_ASAMA_ADI]} aşaması sahadan gelir; sürükleyerek geçilmez.` },
  } : null;
  return <Kanban etiket="Siparişler kanbanı" sutunlar={sutunlar} bos="Sipariş yok" tasima={tasima} />;
}

function SiparisTablosu({ o }: { o: BakisOzellikleri }) {
  const satirlar = useSiparisler(o);
  const hedefler = useSiparisHedefleri(satirlar, o.surukleme?.hedefler);
  // Tabloda görünen planlı siparişler; ↑ ↓ görünen komşuya göredir (aşağıda ızgaradan sonra yazılır).
  let planli: readonly SiparisSatiri[] = [];
  const kaydir = (s: SiparisSatiri, adim: -1 | 1): boolean => { const k = planli[planli.indexOf(s) + adim]; if (k) o.siparisTasi?.(s.kart, k.kart); return k !== undefined; };
  // Sütun sıralaması açıkken sıra değişmez (emir tablosundaki kural); aşağıda ızgaradan sonra kapanır.
  let sk = o.surukleme ?? null;
  const sutunlar: Sutun<SiparisSatiri>[] = [
    { anahtar: 'tut', baslik: '', csv: false, kartta: false, hucre: (s) => {
      if (!sk || s.sira === null) return <span aria-hidden="true" />;
      const t = sk;
      return (
        <button type="button" className="tc-pyq-ps-tut" draggable aria-label={`${s.no} sırasını değiştir (yukarı ve aşağı ok)`} title="Sürükleyin ya da ↑ ↓"
          onDragStart={(ev) => { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', s.anahtar); t.basla(siparisHedefi(s)); }}
          onDragEnd={() => { t.bitir(); }}
          onKeyDown={(ev) => {
            if (!izgara.suzuluyor) { t.tus(ev, siparisHedefi(s)); return; }
            if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') { ev.preventDefault(); kaydir(s, ev.key === 'ArrowUp' ? -1 : 1); }
          }}
        ><Simge ad="sort" boyut="k" /></button>
      );
    } },
    { anahtar: 'siparis', baslik: 'Sıra ve sipariş', sirala: true, csv: (s) => `${s.sira ?? '-'} ${s.no}`, hucre: (s) => (
      <span className="tc-pyq-ps-emir tc-pyq-psb-sip">
        <span className="tc-pyq-ps-no">{s.sira ?? '—'}{s.elle && s.sira !== null && <span className="tc-pyq-ps-elle" title="Elle sırada: termin ve öncelikten önce gelir"><Simge ad="pin" boyut="k" /></span>}</span>
        <span className="tc-pyq-ps-ad"><b className="tc-pyq-mono" title={s.no}>{ortadanKisalt(s.no)}</b><small title={s.musteri ?? undefined}>{s.musteri ?? ''}</small></span>
      </span>
    ) },
    // Gecikme her genişlikte kaydırmadan görünsün diye Durum siparişin yanındadır.
    { anahtar: 'durum', baslik: 'Durum', sirala: true, kartRozet: true, csv: (s) => birlestir([(s.durum !== 'plansiz' || s.plansiz === 0) && durumYazisi(s.durum, s.gecikme), plansizYazisi(s)]), hucre: (s) => <span className="tc-pyq-psb-durum"><SiparisRozetleri s={s} hep /></span> },
    { anahtar: 'emir', baslik: 'Emir', hizala: 'sag', sirala: true, kartta: true, csv: (s) => s.emirSayisi, hucre: (s) => <span className="tc-pyq-psb-emir-say"><EmirNoktalari s={s} />{s.emirSayisi}</span> },
    { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', sirala: true, kartta: true, csv: (s) => s.adet, hucre: (s) => s.adet.toLocaleString('tr-TR') },
    { anahtar: 'termin', baslik: 'Termin', sirala: true, kirilmaz: true, kartta: true, csv: (s) => (s.termin === null ? '' : o.zaman(s.termin)), hucre: (s) => (s.termin === null ? 'yok' : gunYazisi(o.zaman, s.termin)) },
    { anahtar: 'bitis', baslik: 'Plan bitiş', sirala: true, kirilmaz: true, kartta: true, csv: (s) => (s.bitis === null ? '' : o.zaman(s.bitis)), hucre: (s) => (s.bitis === null ? '—' : gunYazisi(o.zaman, s.bitis)) },
    { anahtar: 'asama', baslik: 'Aşama', sirala: true, kartta: true, csv: (s) => SIPARIS_ASAMA_ADI[s.asama], hucre: (s) => <AsamaCipi a={s.asama} ad={SIPARIS_ASAMA_ADI[s.asama]} /> },
    { anahtar: 'oklar', baslik: '', csv: false, sabit: 'sag', hucre: (s) => {
      if (!sk || !o.siparisTasi || s.sira === null) return <span aria-hidden="true" />;
      const i = planli.indexOf(s);
      return (
        <span className="tc-pyq-ps-oklar">
          <button type="button" className="tc-pyq-simge-dugme" aria-label={`${s.no} bir sıra yukarı`} disabled={i <= 0} onClick={() => { kaydir(s, -1); }}><Simge ad="up" boyut="k" /></button>
          <button type="button" className="tc-pyq-simge-dugme" aria-label={`${s.no} bir sıra aşağı`} disabled={i >= planli.length - 1} onClick={() => { kaydir(s, 1); }}><Simge ad="down" boyut="k" /></button>
        </span>
      );
    } },
  ];
  const izgara = useIzgaraListesi({
    anahtar: 'kokpit-plan-sirasi-siparis', sutunlar, satirlar, degerListesi: true,
    siraDegeri: { siparis: (s) => (s.sira === null ? null : Number(s.sira)), emir: (s) => s.emirSayisi, adet: (s) => s.adet, termin: (s) => s.termin, bitis: (s) => s.bitis, asama: (s) => SIPARIS_ASAMALARI.indexOf(s.asama) },
  });
  if (izgara.siralama !== null) sk = null;
  planli = izgara.satirlar.filter((s) => s.sira !== null);
  // Tablo satıra olay vermez: sürükleme kabın olaylarıyla yakalanır, bırakma işareti satıra (tr[data-satir]) yazılır (emir tablosu gibi).
  const kap = useRef<HTMLDivElement>(null);
  const satirOf = (ev: DragEvent): { h: SiraHedefi; tr: Element } | null => {
    const tr = (ev.target as Element).closest?.('tr[data-satir]');
    const h = tr ? hedefler.get(tr.getAttribute('data-satir') ?? '') : undefined;
    return tr && h ? { h, tr } : null;
  };
  const tutulan = o.surukleme?.tutulan ?? null, birak = o.surukleme?.birak ?? null;
  const yayinEmirleri = useContext(YayinIsaretleri);
  const yayinSatirlari = new Set(yayinEmirleri === null ? [] : izgara.satirlar.filter((s) => s.satirlar.some((x) => x.emirler.some((e) => yayinEmirleri.has(e.id)))).map((s) => s.anahtar));
  useLayoutEffect(() => {
    for (const tr of kap.current?.querySelectorAll<HTMLTableRowElement>(':scope > .tc-tablo-kap > table > tbody > tr[data-satir]') ?? []) {
      const a = tr.getAttribute('data-satir');
      const ozellik: Record<string, string | undefined> = {
        'data-tutulan': a !== null && tutulan === a ? '' : undefined,
        'data-birak': a !== null && birak?.anahtar === a ? (birak.once ? 'once' : 'sonra') : undefined,
        'data-yayin': a !== null && yayinSatirlari.has(a) ? '' : undefined,
      };
      for (const [k, v] of Object.entries(ozellik)) { if (v === undefined) tr.removeAttribute(k); else tr.setAttribute(k, v); }
    }
  });
  const t = sk;
  return (
    <div className="tc-pyq-ps-liste tc-pyq-psb-tablo" ref={kap}
      onDragOver={t ? (ev) => { const x = satirOf(ev); if (!x) return; const r = x.tr.getBoundingClientRect(); if (t.ustunde(x.h, ev.clientY < r.top + r.height / 2)) ev.preventDefault(); } : undefined}
      onDrop={t ? (ev) => { const x = satirOf(ev); if (!x) return; ev.preventDefault(); t.birakildi(x.h); } : undefined}>
      <Tablo etiket="Plan sırası: siparişler" kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(s) => s.anahtar}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
        arac={{ gorunum: izgara.gorunum, csv: { ad: 'kokpit-plan-sirasi-siparis', satirlar: izgara.satirlar } }}
        bosMesaj="Sipariş yok"
        ayrinti={(s) => (s.satirlar.length === 0 ? null : (
          <ul className="tc-pyq-psb-emirler" aria-label={`${s.no} emirleri`}>
            {s.satirlar.map((x) => (
              <li key={x.anahtar}><b className="tc-pyq-mono">{x.sira ?? '—'}</b><b className="tc-pyq-mono" title={x.no}>{ortadanKisalt(x.no)}</b><small>{[x.bilgi.kod, x.bilgi.ad].filter(Boolean).join(' ')}</small><small>{x.adet === null ? '' : `${x.adet.toLocaleString('tr-TR')} adet`}</small><DurumRozeti d={x.durum} gecikme={x.gecikme} /></li>
            ))}
          </ul>
        ))} />
    </div>
  );
}

// 4662 D3, 4818: istasyon sürüklemesi. İş, üstüne bırakıldığı işin önüne ya da arkasına elle sıraya girer; o iş başka makinedeyse makinesi de
// değişir. Adımın adayı olmayan makineye ve rotayı bozan yere bırakma yeri gösterilmez. ↑ ↓ aynı makinede bir iş öne ya da arkaya alır.
interface IstasyonSuruklemesi { s: BakisSurukleme; ipucu: ReactNode; sutuna: NonNullable<KanbanTasima['sutuna']>; hedef: (anahtar: string) => SiraHedefi | null; tasinir: (x: IstasyonIsi) => boolean; secenekler: (x: IstasyonIsi) => TasiSecenegi[] }
interface TasiSecenegi { deger: string; ad: string; yap: () => void }
const istasyonHedefi = (x: IstasyonIsi): SiraHedefi => ({ anahtar: x.anahtar, kart: x.isId, emir: null, sira: x.kuyruk === null ? null : String(x.kuyruk) });
function useIstasyonSuruklemesi(l: readonly Istasyon[], t: IstasyonTasimasi | null | undefined, adlar: ReadonlyMap<string, string>): IstasyonSuruklemesi | null {
  const [tutulan, setTutulan] = useState<string | null>(null);
  const [birak, birakSon, setBirak] = useAnlik<{ anahtar: string; once: boolean }>();
  const isler = useMemo(() => new Map(l.flatMap((s) => s.isler).map((x) => [x.anahtar, x])), [l]);
  const kisa = useEmirKisa();
  if (!t) return null;
  const komsuYeri = (x: IstasyonIsi, adim: -1 | 1): BirakmaYeri | null => {
    const k = x.tezgah === null ? null : t.komsu(x.isId, adim);
    if (k === null || x.tezgah === null) return null;
    const yer = { tezgah: x.tezgah, komsu: k, once: adim < 0 };
    return t.uyar(x.isId, yer) ? yer : null;
  };
  const kaydir = (x: IstasyonIsi, adim: -1 | 1): void => { const yer = komsuYeri(x, adim); if (yer) t.birak(x.isId, yer, true); };
  const birakmaYeri = (x: IstasyonIsi, y: IstasyonIsi, once: boolean): BirakmaYeri | null => {
    if (x.anahtar === y.anahtar || y.tezgah === null || y.S === null || !t.adaylar(x.isId).includes(y.tezgah)) return null;
    const yer = { tezgah: y.tezgah, komsu: y.isId, once };
    return t.uyar(x.isId, yer) ? yer : null;
  };
  const s: BakisSurukleme = {
    tutulan, birak, hedefler: () => undefined,
    basla: (h) => { setTutulan(h.anahtar); },
    bitir: () => { setTutulan(null); setBirak(null); },
    ustunde: (h, once) => {
      const x = tutulan === null ? undefined : isler.get(tutulan), y = isler.get(h.anahtar);
      if (!x || !y || birakmaYeri(x, y, once) === null) { if (birakSon.current !== null) setBirak(null); return false; }
      if (birakSon.current?.anahtar !== h.anahtar || birakSon.current.once !== once) setBirak({ anahtar: h.anahtar, once });
      return true;
    },
    disari: () => { setBirak(null); },
    birakildi: (h) => {
      const x = tutulan === null ? undefined : isler.get(tutulan), y = isler.get(h.anahtar), b = birakSon.current;
      setTutulan(null); setBirak(null);
      const yer = x && y && b?.anahtar === h.anahtar ? birakmaYeri(x, y, b.once) : null;
      if (x && yer) t.birak(x.isId, yer);
    },
    tus: (ev, h) => {
      if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
      const x = isler.get(h.anahtar);
      if (!x) return;
      ev.preventDefault(); kaydir(x, ev.key === 'ArrowUp' ? -1 : 1);
    },
  };
  // Boş yere bırakma: sütunun makinesi ya da kişisi adımın adayıysa oradaki ilk boşluğa.
  const sutunTezgahi = (k: string): string | null => {
    const x = tutulan === null ? undefined : isler.get(tutulan);
    if (!x) return null;
    const y = l.find((z) => z.anahtar === k)?.kaynak?.tezgah ?? null;
    return y !== null && y !== x.tezgah && t.adaylar(x.isId).includes(y) ? y : null;
  };
  const ustundeki = birak === null ? undefined : isler.get(birak.anahtar);
  return {
    ipucu: ustundeki?.tezgah && birak ? <ImlecIpucu>{`${adlar.get(ustundeki.tezgah) ?? ustundeki.tezgah}: ${kisa(ustundeki.emirNo)} işinin ${birak.once ? 'önüne' : 'arkasına'} girer`}</ImlecIpucu> : null,
    sutuna: {
      kabul: (k) => sutunTezgahi(k) !== null,
      yazi: (k) => { const y = sutunTezgahi(k); return tutulan === null || l.find((z) => z.anahtar === k)?.kaynak?.tur === 'plansiz' ? null : y === null ? 'Bu adım burada yapılamıyor' : `${adlar.get(y) ?? y}: ilk boş yere girer`; },
      birak: (k) => { const x = tutulan === null ? undefined : isler.get(tutulan), y = sutunTezgahi(k); setTutulan(null); setBirak(null); if (x && y !== null) t.makineyeTasi(x.isId, y); },
    },
    s, hedef: (k) => { const x = isler.get(k); return x ? istasyonHedefi(x) : null; }, tasinir: tasinirMi,
    secenekler: (x) => [
      ...(komsuYeri(x, -1) ? [{ deger: 'once', ad: 'Öne al', yap: () => { kaydir(x, -1); } }] : []),
      ...(komsuYeri(x, 1) ? [{ deger: 'sonra', ad: 'Arkaya al', yap: () => { kaydir(x, 1); } }] : []),
      ...t.adaylar(x.isId).filter((m) => m !== x.tezgah).map((m) => ({ deger: `m:${m}`, ad: m.startsWith('kisi-') ? `${adlar.get(m) ?? m} yapsın` : `${adlar.get(m) ?? m} makinesine`, yap: () => { t.makineyeTasi(x.isId, m); } })),
    ],
  };
}

// Taşı menüsü (telefonda sürükleme yerine; geniş ekranda da klavyeyle): öne, arkaya, başka makineye.
function TasiMenusu({ x, ss }: { x: IstasyonIsi; ss: IstasyonSuruklemesi }) {
  const l = ss.secenekler(x);
  if (l.length === 0) return null;
  return (
    <select className="tc-pyq-psb-tasi" value="" aria-label={`${x.emirNo} ${String(x.adimNo)}. adımı taşı`}
      onClick={(ev) => { ev.stopPropagation(); }} onKeyDown={(ev) => { ev.stopPropagation(); }}
      onChange={(ev) => { l.find((y) => y.deger === ev.target.value)?.yap(); }}>
      <option value="" disabled>Taşı</option>
      {l.map((y) => <option key={y.deger} value={y.deger}>{y.ad}</option>)}
    </select>
  );
}

const ELLE_NOTU = 'Elle sırada: plan yeniden kurulsa da yeri kalır, saati plana göre kayar';
const ElleIsareti = () => <span title={ELLE_NOTU}><Rozet ton="bilgi" gorunum="cizgi">Elle sırada</Rozet></span>;
const elleMi = (o: BakisOzellikleri, x: IstasyonIsi): boolean => o.elleSiralar !== undefined && elleSiradaMi(o.elleSiralar, x);
const ElleKaldir = ({ o, s }: { o: BakisOzellikleri; s: Istasyon }) => {
  const l = [...new Set(s.isler.flatMap((x) => (elleMi(o, x) && x.tezgah !== null ? [x.tezgah] : [])))], t = o.istasyonTasima;
  return l.length === 0 || !t ? null : <button type="button" className="tc-pyq-kucuk" aria-label={`${s.ad}: elle sırayı kaldır`} onClick={() => { t.kaldir(l); }}>Elle sırayı kaldır</button>;
};
// Kilitli iş taşınmaz; nedeni ve çözümü taşıma yerinde yazar.
const kilitNotuVar = (x: IstasyonIsi): boolean => x.kilitli && (x.asama === 'sirada' || x.asama === 'yakin') && x.pay === null;
const KILIT_NOTU = 'Sabit; taşımak için özette "Sabitlemeyi çöz"';
const KilitNotu = () => <small className="tc-pyq-psb-kilit">{KILIT_NOTU}</small>;

const isKarti = (x: IstasyonIsi, o: BakisOzellikleri, makineYaz: boolean, ss: IstasyonSuruklemesi | null, kisa: (no: string) => string) => {
  const tasi = ss && ss.tasinir(x) ? { h: istasyonHedefi(x), s: ss.s } : null;
  const adim = `${String(x.adimNo)}. ${x.adimAd}${x.pay ? ` · pay ${x.pay}` : ''}`;
  return (
    <Kart key={x.anahtar} k={x.anahtar} secili={false} sec={null} etiket={`${x.kuyruk === null ? '' : `${String(x.kuyruk)}. `}${x.emirNo} ${String(x.adimNo)}. adım ${x.adimAd}`} d={x.emirDurumu} tasi={tasi} ipucu={birlestir([x.emirNo, x.urun, adim, ss && kilitNotuVar(x) && KILIT_NOTU], '\n')}>
      <KartUstu sira={x.kuyruk} no={kisa(x.emirNo)} ad={adim}>
        {elleMi(o, x) && <span className="tc-pyq-psb-isaret" role="img" aria-label="Elle sırada" title={ELLE_NOTU}><Simge ad="pin" boyut="k" /></span>}
        {x.kilitli && <Simge ad="lock" boyut="k" />}
        <DurumRozeti d={x.emirDurumu} gecikme={null} cikma={x.cikarildi ?? null} />
      </KartUstu>
      <span className="tc-pyq-psb-alt">
        {x.asama === 'uretimde' && <AsamaCipi a="uretimde" />}
        <small>{birlestir([makineYaz && makineKodu(x), x.S !== null && tarihSaat(o.zaman, x.S), x.S !== null && x.C !== null && sureYaz(x.C - x.S)])}</small>
      </span>
      {x.uyari && <span className="tc-pyq-psb-satir tc-pyq-psb-uyari"><Simge ad="alert" boyut="k" /><small>{x.uyari}</small></span>}
      {tasi && ss && <span className="tc-pyq-psb-satir tc-pyq-psb-tasi-yer"><TasiMenusu x={x} ss={ss} /></span>}
      {ss && kilitNotuVar(x) && <span className="tc-pyq-psb-satir tc-pyq-psb-tasi-yer"><KilitNotu /></span>}
    </Kart>
  );
};

const tezgahAdlari = (m: Pick<KokpitModeli, 'tezgahlar'>): Map<string, string> => new Map(m.tezgahlar.map((t) => [t.id, t.kod]));

export const ATAMA_OKUNAMADI = 'Makineye kimin baktığı okunamadı.';
export const kuyruklar = (bakis: SiraBakisi, m: KaynakModeli, isler: readonly IsSatiri[], k: readonly PlanKisisi[]): Istasyon[] => (bakis === 'kaynak' ? kaynaklar(m, isler, k) : istasyonlar(m, isler));
const yuzde = (n: number): string => `%${String(Math.round(n * 100))}`;
const KuyrukBilgisi = ({ s }: { s: Istasyon }) => { const k = s.kaynak; return !k || k.tur === 'plansiz' ? null : (
  <span className="tc-pyq-psb-bilgi">
    {k.suan !== null && <Rozet ton={k.suan === 'durus' ? 'hata' : k.suan === 'calisiyor' ? 'bilgi' : 'pasif'} gorunum="cizgi">{SU_AN_ADI[k.suan]}</Rozet>}
    {k.yuk !== null && <span className="tc-pyq-psb-yuk" data-dolu={k.yuk > 0.9 ? '' : undefined} title={`Önümüzdeki 7 günün açık saatine göre doluluk${k.yukToplam ? '; bütün istasyonlarındaki işleri' : ''}`}><i ref={(el) => { el?.style.setProperty('--oran', String(Math.min(1, k.yuk ?? 0))); }} />{`yük ${yuzde(k.yuk)}${k.yukToplam ? ' toplam' : ''} · 7 gün`}</span>}
    {k.not !== null && <small title={k.tur === 'makine' ? 'Makineye bakan' : undefined}>{k.tur === 'makine' && <Simge ad="user" boyut="k" />}{k.not}</small>}
  </span>
); };

const grupListesi = (l: readonly Istasyon[]): KanbanGrubu[] => [...new Map(l.map((s) => [s.kaynak?.grup ?? '', s.kaynak?.grupAdi ?? ''])).entries()].map(([anahtar, ad]) => ({ anahtar, ad, not: grupSayimi(l.filter((s) => s.kaynak?.grup === anahtar)) }));

function IstasyonKanbani({ o }: { o: BakisOzellikleri }) {
  const kisa = useEmirKisa();
  const l = useMemo(() => kuyruklar(o.bakis, o.m, o.isler, o.kisiler ?? []), [o.bakis, o.m, o.isler, o.kisiler]);
  const adlar = useMemo(() => tezgahAdlari(o.m), [o.m]);
  const ss = useIstasyonSuruklemesi(l, o.istasyonTasima, adlar);
  const sutunlar = l.map((s: Istasyon): Sutunu => ({ anahtar: s.anahtar, ad: s.ad, alt: s.alt, simge: s.kaynak?.tur === 'makine' ? 'cpu' : s.kaynak?.tur === 'kisi' ? 'user' : undefined, grup: s.kaynak?.grup, bilgi: <><KuyrukBilgisi s={s} /><ElleKaldir o={o} s={s} /></>, kartlar: s.isler.map((x) => isKarti(x, o, o.bakis === 'istasyon' && s.tezgahSayisi !== 1, ss, kisa)) }));
  if (sutunlar.length === 0) return <p className="tc-pyq-psb-bos" role="status">Yapılacak iş yok.</p>;
  return <>{ss?.ipucu}<Kanban etiket={o.bakis === 'kaynak' ? 'Makine ve kişi kuyrukları' : 'İstasyon kuyrukları'} sutunlar={sutunlar} bos="İş yok" gruplar={o.bakis === 'kaynak' ? grupListesi(l) : null} tasima={ss ? { s: ss.s, hedef: ss.hedef, capraz: true, ...(o.bakis === 'istasyon' ? {} : { sutuna: ss.sutuna }) } : null} /></>;
}

function IstasyonTablosu({ o }: { o: BakisOzellikleri }) {
  const l = useMemo(() => kuyruklar(o.bakis, o.m, o.isler, o.kisiler ?? []), [o.bakis, o.m, o.isler, o.kisiler]);
  const satirlar = useMemo(() => l.flatMap((s) => s.isler), [l]);
  const adlar = useMemo(() => new Map(l.map((s) => [s.anahtar, s])), [l]);
  const makineAdlari = useMemo(() => tezgahAdlari(o.m), [o.m]);
  const bilgi = (x: IstasyonIsi): EmirBilgisi | undefined => o.bilgiler?.get(x.job);
  // Fason işte firma (tezgâh adı), öteki işte istasyonun adı.
  const merkez = (x: IstasyonIsi): string => (x.fason ? x.tezgahAdi?.split(' · ')[0] ?? 'Fason' : (o.bakis === 'istasyon' ? adlar.get(x.istasyon)?.ad : o.m.tezgahlar.find((t) => t.id === x.tezgah)?.grupAdi) ?? '');
  const ss0 = useIstasyonSuruklemesi(l, o.istasyonTasima, makineAdlari);
  // Sütun süzgeci ya da sıralaması açıkken taşıma kapalı (kuyruk görünümü bozuk); aşağıda ızgaradan sonra kapanır.
  let ss = ss0;
  const sutunlar: Sutun<IstasyonIsi>[] = [
    { anahtar: 'tut', baslik: '', csv: false, kartta: false, hucre: (x) => {
      if (!ss?.tasinir(x)) return <span aria-hidden="true" />;
      const t = ss.s, h = istasyonHedefi(x);
      return (
        <button type="button" className="tc-pyq-ps-tut" draggable aria-label={`${x.emirNo} ${String(x.adimNo)}. adımı taşı (yukarı ve aşağı ok)`} title="Sürükleyin ya da ↑ ↓"
          onDragStart={(ev) => { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', x.anahtar); t.basla(h); }}
          onDragEnd={() => { t.bitir(); }} onKeyDown={(ev) => { t.tus(ev, h); }}
        ><Simge ad="sort" boyut="k" /></button>
      );
    } },
    // Taşı tutamağın yanında: geniş tabloda da ilk ekranda görünür.
    { anahtar: 'tasi', baslik: '', csv: false, kartta: true, hucre: (x) => (ss?.tasinir(x) ? <TasiMenusu x={x} ss={ss} /> : ss && kilitNotuVar(x) ? <KilitNotu /> : <span aria-hidden="true" />) },
    // 4662 D4 (kullanıcının örnek tablosu): operasyon başına satır; Kokpit verisinde olan sütunlar. Boş sütun (sipariş, proje) gizlenir.
    { anahtar: 'kuyruk', baslik: 'Kuyruk', sirala: true, hizala: 'sag', csv: (x) => x.kuyruk ?? '', hucre: (x) => <b className="tc-pyq-mono">{x.kuyruk ?? '—'}</b> },
    { anahtar: 'elle', baslik: 'Sıra', bossaGizle: true, kartRozet: true, csv: (x) => (elleMi(o, x) ? 'Elle' : ''), hucre: (x) => (elleMi(o, x) ? <ElleIsareti /> : null) },
    { anahtar: 'siparis', baslik: 'Sipariş', sirala: true, bossaGizle: true, kartta: true, csv: (x) => x.siparisNo ?? '', hucre: (x) => (x.siparisNo === null ? null : (
      <span className="tc-pyq-ps-ad"><b className="tc-pyq-mono">{x.siparisNo}</b>{x.musteri !== null && <small>{x.musteri}</small>}</span>
    )) },
    { anahtar: 'proje', baslik: 'Proje', sirala: true, bossaGizle: true, kartta: true, csv: (x) => bilgi(x)?.proje?.kod ?? '', hucre: (x) => { const p = bilgi(x)?.proje; return p ? <span className="tc-pyq-mono" title={p.ad}>{p.kod}</span> : null; } },
    { anahtar: 'stok', baslik: 'Stok kodu', sirala: true, kartta: true, csv: (x) => bilgi(x)?.kod ?? '', hucre: (x) => {
      const b = bilgi(x);
      return b && (b.kod !== null || b.ad !== null) ? <span className="tc-pyq-ps-ad">{b.kod !== null && <b className="tc-pyq-mono">{b.kod}</b>}{b.ad !== null && <small>{b.ad}</small>}</span> : <small>{x.urun}</small>;
    } },
    { anahtar: 'op', baslik: 'Op.', sirala: true, hizala: 'sag', kartta: true, csv: (x) => x.adimNo, hucre: (x) => <span className="tc-pyq-mono">{x.adimNo}</span> },
    { anahtar: 'adim', baslik: 'Operasyon', sirala: true, kartta: true, csv: (x) => x.adimAd, hucre: (x) => `${x.adimAd}${x.pay ? ` · pay ${x.pay}` : ''}` },
    { anahtar: 'emir', baslik: 'Üretim emri', sirala: true, kartta: true, csv: (x) => x.emirNo, hucre: (x) => <b className="tc-pyq-mono" title={x.emirNo}>{ortadanKisalt(x.emirNo)}</b> },
    { anahtar: 'adet', baslik: 'Adet', sirala: true, hizala: 'sag', kartta: true, csv: (x) => x.adet, hucre: (x) => x.adet.toLocaleString('tr-TR') },
    { anahtar: 'tip', baslik: 'İşlem tipi', sirala: true, kartta: true, csv: (x) => (x.fason ? 'Fason' : 'Dahili'), hucre: (x) => (x.fason ? 'Fason' : 'Dahili') },
    { anahtar: 'merkez', baslik: 'İş merkezi / Firma', sirala: true, kartta: true, csv: (x) => merkez(x), hucre: (x) => merkez(x) },
    { anahtar: 'makine', baslik: 'Makine / kişi', sirala: true, kartta: true, csv: (x) => x.tezgahAdi ?? '', hucre: (x) => (x.fason ? null : x.tezgahAdi?.split(' · ')[0] ?? null) },
    { anahtar: 'sure', baslik: 'İşlem süresi', sirala: true, hizala: 'sag', kirilmaz: true, kartta: true, csv: (x) => (x.S === null || x.C === null ? '' : sureYaz(x.C - x.S)), hucre: (x) => (x.S === null || x.C === null ? '—' : sureYaz(x.C - x.S)) },
    { anahtar: 'termin', baslik: 'Termin', sirala: true, kirilmaz: true, kartta: true, csv: (x) => (x.termin === null ? '' : o.zaman(x.termin)), hucre: (x) => (x.termin === null ? 'yok' : o.zaman(x.termin)) },
    { anahtar: 'bas', baslik: 'Başlangıç', sirala: true, kirilmaz: true, kartta: true, csv: (x) => (x.S === null ? '' : o.zaman(x.S)), hucre: (x) => (x.S === null ? '—' : o.zaman(x.S)) },
    { anahtar: 'bit', baslik: 'Bitiş', sirala: true, kirilmaz: true, kartta: true, csv: (x) => (x.C === null ? '' : o.zaman(x.C)), hucre: (x) => {
      if (x.C === null) return '—';
      // Bitiş emrin termininden sonraysa gecikme yanında (adım termine yetişmiyor).
      const gec = x.termin !== null && x.C > x.termin ? x.C - x.termin : null;
      return <span className="tc-pyq-psb-bitis">{o.zaman(x.C)}{gec !== null && <span title={`Terminden ${sureYaz(gec)} sonra`}><Rozet ton="hata" gorunum="cizgi">{kisaGecikme(gec)}</Rozet></span>}</span>;
    } },
    { anahtar: 'durum', baslik: 'Durum', sirala: true, kartRozet: true, csv: (x) => durumYazisi(x.emirDurumu, null, x.cikarildi ?? null), hucre: (x) => (
      <span className="tc-pyq-psb-durum">{x.uyari && <span title={x.uyari}><Rozet ton="uyari" gorunum="cizgi">{x.uyari}</Rozet></span>}{x.asama === 'uretimde' && <AsamaCipi a="uretimde" />}<DurumRozeti d={x.emirDurumu} gecikme={null} cikma={x.cikarildi ?? null} hep /></span>
    ) },
  ];
  const izgara = useIzgaraListesi({
    anahtar: `kokpit-plan-sirasi-${o.bakis}`, sutunlar, satirlar, degerListesi: true,
    siraDegeri: { kuyruk: (x) => x.kuyruk, op: (x) => x.adimNo, adet: (x) => x.adet, sure: (x) => (x.S === null || x.C === null ? null : x.C - x.S), termin: (x) => x.termin, bas: (x) => x.S, bit: (x) => x.C },
  });
  if (izgara.suzuluyor || izgara.siralama !== null) ss = null;
  const kap = useRef<HTMLDivElement>(null);
  const tutulan = ss0?.s.tutulan ?? null, birak = ss0?.s.birak ?? null;
  const yayinEmirleri = useContext(YayinIsaretleri);
  const yayinSatirlari = new Set(yayinEmirleri === null ? [] : izgara.satirlar.filter((x) => yayinEmirleri.has(x.job)).map((x) => x.anahtar));
  useLayoutEffect(() => {
    for (const tr of kap.current?.querySelectorAll<HTMLTableRowElement>('tr[data-satir]') ?? []) {
      const a = tr.getAttribute('data-satir');
      const ozellik: Record<string, string | undefined> = {
        'data-tutulan': a !== null && tutulan === a ? '' : undefined,
        'data-birak': a !== null && birak?.anahtar === a ? (birak.once ? 'once' : 'sonra') : undefined,
        'data-yayin': a !== null && yayinSatirlari.has(a) ? '' : undefined,
      };
      for (const [k, v] of Object.entries(ozellik)) { if (v === undefined) tr.removeAttribute(k); else tr.setAttribute(k, v); }
    }
  });
  if (satirlar.length === 0) return <p className="tc-pyq-psb-bos" role="status">Yapılacak iş yok.</p>;
  const t = ss;
  const satirOf = (ev: DragEvent): { h: SiraHedefi; tr: Element } | null => {
    const tr = (ev.target as Element).closest?.('tr[data-satir]');
    const h = tr && t ? t.hedef(tr.getAttribute('data-satir') ?? '') : null;
    return tr && h ? { h, tr } : null;
  };
  return (
    <div className="tc-pyq-ps-liste tc-pyq-psb-tablo" ref={kap}
      onDragOver={t ? (ev) => { const x = satirOf(ev); if (!x) return; const r = x.tr.getBoundingClientRect(); if (t.s.ustunde(x.h, ev.clientY < r.top + r.height / 2)) ev.preventDefault(); } : undefined}
      onDrop={t ? (ev) => { const x = satirOf(ev); if (!x) return; ev.preventDefault(); t.s.birakildi(x.h); } : undefined}>
      {t?.ipucu}
      <Tablo etiket={`Plan sırası: ${o.bakis === 'kaynak' ? 'makine ve kişi' : 'istasyonlar'}`} kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(x) => x.anahtar}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
        arac={{ gorunum: izgara.gorunum, csv: { ad: `kokpit-plan-sirasi-${o.bakis}`, satirlar: izgara.satirlar } }}
        grup={{
          yol: (x) => { const k = adlar.get(x.istasyon)?.kaynak; return k && k.tur !== 'plansiz' ? [k.grup, x.istasyon] : [x.istasyon]; },
          baslik: (y) => {
            if (o.bakis === 'kaynak' && y.length === 1 && y[0] !== PLANSIZ_ISTASYON) { const g = l.filter((x) => x.kaynak?.grup === y[0]); return <span className="tc-pyq-ig-grup-bas"><b>{g[0]?.kaynak?.grupAdi}</b><small>{grupSayimi(g, false)}</small></span>; }
            const s = adlar.get(y.at(-1) ?? '');
            return <span className="tc-pyq-ig-grup-bas"><b>{s?.kaynak && s.kaynak.tur !== 'plansiz' && <Simge ad={s.kaynak.tur === 'makine' ? 'cpu' : 'user'} boyut="k" />}{s?.ad ?? y[0]}</b>{s?.alt && <small>{s.alt}</small>}{s && <KuyrukBilgisi s={s} />}{s && <ElleKaldir o={o} s={s} />}</span>;
          },
        }}
        bosMesaj="Sütun süzgeciyle eşleşen iş yok" />
    </div>
  );
}
