import { useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import { Link } from 'react-router-dom';
import type { ApqpCevabi } from '#paylasilan/sozlesme/projeler-apqp.ts';
import type { ProjeYonetimiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import { Kart } from '../../ortak/arayuz/index.ts';
import { ayIsaretleri, haftaIsaretleri } from '../../ortak/gantt/eksen.ts';
import { okUcu, okYolu, type OkKutusu } from '../../ortak/gantt/ok-yolu.ts';
import { OlcekSeridi } from '../../ortak/gantt/OlcekSeridi.tsx';
import type { GanttOlcegi } from '../../ortak/gantt/olcek.ts';
import { FAZ_ADLARI, KARAR_METNI, SART_METNI } from './apqp-gorunum.ts';
import { ganttVerisi, gunEkle, type GanttCubugu, type GanttFazi, type GanttGorevi, type GanttKapisi, type GanttVerisi } from './apqp-gantt.ts';
import { gunFarki, tarihMetni } from './gosterim.ts';

// 4131 (B): ölçekli Gantt. Plan ince çizgi, gerçekleşen çubuk; plandan bugüne taşan gecikme taralı; "önceki görev" bağı ok, en çok
// geciken görevden başlayan zincir kırmızı. Ölçek şeridi, eksen ve ok ortak Gantt parçasındandır (4135). Salt okunur (3976 a):
// tarih görev formundan değişir, görev adı görevin sayfasını açar. Telefonda (dar) çizelge yerine faz kartlı liste.

type Olcek = Extract<GanttOlcegi, 'G' | 'H' | 'A'>;
const OLCEKLER: readonly Olcek[] = ['G', 'H', 'A'];
// Bir günün ekrandaki eni (px). Sığdır bu aralıkta kalır.
const GUN_ENI: Record<Olcek, number> = { G: 28, H: 9, A: 3.2 };
const EN_AZ = 2, EN_COK = 40;
// Eksen, görevlerin dışında birkaç gün pay bırakır: ilk ve son çubuk kenara yapışmaz.
const ON_PAY = 3, ARKA_PAY = 7;
// Yazı enleri (px): ay adı, bugün etiketinin yarısı ve hafta tarihi; bundan dar yerde yazı çakışır.
const AY_YAZISI = 72, BUGUN_YAZISI = 48, HAFTA_YAZISI = 44;
type Suzgec = 'tumu' | 'gec' | 'kritik';
const GOREV_YOLU = (id: number): string => `/proje-gorevlerim/${String(id)}`;

const kisa = (t: string) => `${t.slice(8, 10)}.${t.slice(5, 7)}`;
const enKucuk = (a: string, b: string): string => (a < b ? a : b);
const enBuyuk = (a: string, b: string): string => (a > b ? a : b);
const yakinOlcek = (en: number): Olcek => (en >= 18 ? 'G' : en >= 6 ? 'H' : 'A');

interface Eksen { bas: string; gun: number; en: number }
const x = (e: Eksen, t: string): number => (gunFarki(e.bas, t) ?? 0) * e.en;
// Konum ve en ref ile --sol ve --en (px) olarak yazılır: satır içi stil lint'te yasak.
const yerlestir = (e: Eksen, bas: string, bit: string = bas) => (el: HTMLElement | null) => {
  if (!el) return;
  el.style.setProperty('--sol', `${x(e, bas).toFixed(1)}px`);
  el.style.setProperty('--en', `${Math.max(e.en, x(e, bit) - x(e, bas) + e.en).toFixed(1)}px`);
};
// Etiketin ortası (px) verilir: yerleşim margin-left en/2 ve translateX(-50%) ile ortalar, --sol ortadan yarım gün geridedir.
const ortala = (e: Eksen, orta: number) => (el: HTMLElement | null) => { el?.style.setProperty('--sol', `${(orta - e.en / 2).toFixed(1)}px`); };
const doldur = (oran: number) => (el: HTMLElement | null) => { el?.style.setProperty('--oran', String(Math.min(1, Math.max(0, oran / 100)))); };
const yuzde = (oran: number) => (el: HTMLElement | null) => { el?.style.setProperty('--oran', String(Math.min(1, Math.max(0, oran)))); };

const gorevDurumu = (g: GanttGorevi): 'bitti' | 'gec' | 'surer' | 'bekler' => (g.bitti ? 'bitti' : g.gecikmeGun !== null ? 'gec' : g.baslamadi ? 'bekler' : 'surer');
const durumMetni = (g: GanttGorevi): string =>
  g.bitti ? 'Bitti' : g.gecikmeGun !== null ? `${String(g.gecikmeGun)} gün gecikti` : g.baslamadi ? 'Başlamadı' : `%${String(g.ilerleme)}`;
const gorunur = (g: GanttGorevi, s: Suzgec): boolean => (s === 'gec' ? g.gecikmeGun !== null : s === 'kritik' ? g.kritik : true);

// Etiketli kapı yalnız kapı görevinin satırında (karar ve şart son günleri); faz başlığında yalnız elmas.
// sartNoktasi: kapalı fazın başlığında şart günleri kaybolmasın diye yalnız noktalar (yazısız) çizilir.
function Kapi({ e, kapi, ad, etiketli = false, sartNoktasi = etiketli, kimlik }: {
  e: Eksen; kapi: GanttKapisi; ad: string; etiketli?: boolean; sartNoktasi?: boolean; kimlik?: number;
}) {
  const karar = kapi.karar === null ? 'Karar yok' : KARAR_METNI[kapi.karar];
  return (
    <>
      <span className="tc-apqp-g-kapi" data-karar={kapi.karar ?? 'yok'} data-cubuk={kimlik} ref={yerlestir(e, kapi.gun)} role="img"
        aria-label={`${ad}: ${karar}, ${tarihMetni(kapi.gun)}`} title={`${ad} · ${karar} · ${tarihMetni(kapi.gun)}`} />
      {etiketli && kapi.karar !== null && kapi.sartlar.length === 0 && (
        <span className="tc-apqp-g-not tc-prj-soluk" ref={yerlestir(e, kapi.gun)} aria-hidden>{`${karar} · ${kisa(kapi.gun)}`}</span>
      )}
      {sartNoktasi && kapi.sartlar.map((s, i) => (
        <span key={`${s.gun}-${String(i)}`} className="tc-apqp-g-sart" data-durum={s.durum} ref={yerlestir(e, s.gun)} role="img"
          aria-label={`Şart son günü ${tarihMetni(s.gun)}, ${SART_METNI[s.durum]}: ${s.metin}`} title={`${s.metin} · son gün ${tarihMetni(s.gun)} · ${SART_METNI[s.durum]}`} />
      ))}
      {/* Yakın şart günleri üst üste binmesin: tek not son şartın sağında, bütün günleri sırayla yazar. */}
      {etiketli && kapi.sartlar.length > 0 && (
        <span className="tc-apqp-g-not tc-prj-soluk" ref={yerlestir(e, kapi.sartlar.map((s) => s.gun).sort().at(-1) ?? kapi.gun)} aria-hidden>
          {`Şart ${[...new Set(kapi.sartlar.map((s) => s.gun))].sort().map(kisa).join(' · ')}`}
        </span>
      )}
    </>
  );
}

// 4205 D4: künyedeki SOP ve PPAP sunum günleri her satırda dikey çizgi, eksende etiket.
interface Isaret { ad: 'SOP' | 'PPAP'; gun: string }
function Zemin({ e, haftalar, bugun, isaretler }: { e: Eksen; haftalar: string[]; bugun: string; isaretler: readonly Isaret[] }) {
  return (
    <>
      {haftalar.map((h) => <span key={h} className="tc-apqp-g-izgara" ref={yerlestir(e, h)} aria-hidden />)}
      {isaretler.map((i) => <span key={i.ad} className="tc-apqp-g-sop" data-tur={i.ad} ref={yerlestir(e, i.gun)} aria-hidden />)}
      <span className="tc-apqp-g-bugun" ref={yerlestir(e, bugun)} aria-hidden />
    </>
  );
}

function GorevSatiri({ g, e, haftalar, bugun, isaretler }: { g: GanttGorevi; e: Eksen; haftalar: string[]; bugun: string; isaretler: readonly Isaret[] }) {
  const durum = gorevDurumu(g);
  // Geciken görevin gerçek çubuğu plan bitişinde durur; plan bitişinden bugüne kalan kısım taşmadır.
  const bit = g.gecikmeGun !== null && !g.baslamadi ? enBuyuk(g.cubuk.bas, enKucuk(g.plan.bit, bugun)) : g.cubuk.bit;
  const tasmaBas = gunEkle(g.plan.bit, 1);
  return (
    <div className="tc-apqp-g-satir" role="row" data-gec={g.gecikmeGun !== null ? '' : undefined}>
      <div className="tc-apqp-g-ad" role="rowheader" title={g.sorumlu === null ? g.ad : `${g.ad} · ${g.sorumlu}`}>
        <Link to={GOREV_YOLU(g.id)}>{g.ad}</Link>
        {g.sorumlu !== null && <small className="tc-prj-soluk">{g.sorumlu}</small>}
      </div>
      <div className="tc-apqp-g-zaman" role="cell">
        <Zemin e={e} haftalar={haftalar} bugun={bugun} isaretler={isaretler} />
        {g.kapi !== null
          ? <Kapi e={e} kapi={g.kapi} ad={g.ad} etiketli kimlik={g.id} />
          : (
            <>
              <span className="tc-apqp-g-plan" ref={yerlestir(e, g.plan.bas, g.plan.bit)} aria-hidden title={`Plan ${tarihMetni(g.plan.bas)} – ${tarihMetni(g.plan.bit)}`} />
              <span className="tc-apqp-g-cubuk" data-durum={durum} data-kritik={g.kritik ? '' : undefined} data-cubuk={g.id}
                ref={yerlestir(e, g.cubuk.bas, g.baslamadi ? g.plan.bit : bit)} role="img"
                aria-label={`${g.ad}: ${tarihMetni(g.cubuk.bas)} – ${tarihMetni(g.cubuk.bit)}, ${durumMetni(g)}${g.kritik ? ', kritik zincir' : ''}`}
                title={`${g.ad} · plan ${tarihMetni(g.plan.bas)} – ${tarihMetni(g.plan.bit)} · ${durumMetni(g)}`}>
                {durum !== 'bekler' && <i ref={doldur(g.ilerleme)} />}
              </span>
              {g.gecikmeGun !== null && tasmaBas <= bugun && (
                <span className="tc-apqp-g-tasma" ref={yerlestir(e, tasmaBas, bugun)} aria-hidden title={`Plan bitişinden bugüne ${String(g.gecikmeGun)} gün`} />
              )}
            </>
          )}
        {g.kapi === null && (g.gecikmeGun !== null || durum === 'surer') && (
          <span className={`tc-apqp-g-not ${g.gecikmeGun !== null ? 'tc-prj-gec' : 'tc-prj-soluk'}`}
            ref={yerlestir(e, g.gecikmeGun !== null ? enBuyuk(bugun, g.cubuk.bas) : g.cubuk.bit)}>
            {g.gecikmeGun !== null ? `+${String(g.gecikmeGun)} g gecikti` : `%${String(g.ilerleme)}`}
          </span>
        )}
      </div>
    </div>
  );
}

function FazBasligi({ f, acik, ac, e, haftalar, bugun, isaretler }: {
  f: GanttFazi; acik: boolean; ac: () => void; e: Eksen; haftalar: string[]; bugun: string; isaretler: readonly Isaret[];
}) {
  const kapiSatiriYok = !f.gorevler.some((g) => g.kapi !== null);
  return (
    <div className="tc-apqp-g-satir tc-apqp-g-faz" role="row" data-gec={f.geciken > 0 ? '' : undefined}>
      <div className="tc-apqp-g-ad" role="rowheader">
        <button type="button" className="tc-apqp-g-ac" aria-expanded={acik} onClick={ac}>
          <span aria-hidden>{acik ? '▾' : '▸'}</span><span title={f.ad}>{f.ad}</span>
        </button>
        {f.ilerleme !== null && (
          <small className="tc-prj-soluk">{`%${String(f.ilerleme)}`}{f.geciken > 0 && <b className="tc-prj-gec">{` · ${String(f.geciken)} geç`}</b>}</small>
        )}
      </div>
      <div className="tc-apqp-g-zaman" role="cell">
        <Zemin e={e} haftalar={haftalar} bugun={bugun} isaretler={isaretler} />
        {f.cubuk !== null && <span className="tc-apqp-g-ozet" ref={yerlestir(e, f.cubuk.bas, f.cubuk.bit)} aria-hidden />}
        {/* 4025 B1: fazda kapı görevi satırı yoksa (görevsiz ya da hepsi iptal) kapı ve şartlar başlıkta etiketiyle çizilir. */}
        {f.kapi !== null && (
          <Kapi e={e} kapi={f.kapi} ad={`Kapı ${String(f.faz)}`} etiketli={kapiSatiriYok} sartNoktasi={!acik || kapiSatiriYok} />
        )}
      </div>
    </div>
  );
}

// 4025 B3: çizelge boşsa neden söylenir; kullanıcı tarih girdiğini düşünüp boş ekran görmesin.
function bosIleti(v: GanttVerisi): string {
  const tarihYok = 'Kapı kararı ve şart tarihleri de yok.';
  if (v.gorevSayisi === 0) return `Bu projede görev yok. ${tarihYok}`;
  if (v.iptalSayisi === v.gorevSayisi) return `Bu projenin ${String(v.iptalSayisi)} görevi iptal. ${tarihYok}`;
  return 'Bu projede tarihli görev yok. Görevler dağıtılınca zaman çizelgesi burada görünür.';
}

const darMi = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 599px)').matches;
const telefonMu = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches;

export function ApqpGantt({ apqp, yonetim, bugun }: { apqp: ApqpCevabi; yonetim: ProjeYonetimiCevabi; bugun: string }) {
  const v = ganttVerisi(apqp, yonetim.gorevler, yonetim.kilometreTaslari, bugun);
  const isaretler: Isaret[] = [
    ...(apqp.apqp?.ppapSunumTarihi == null ? [] : [{ ad: 'PPAP' as const, gun: apqp.apqp.ppapSunumTarihi }]),
    ...(apqp.apqp?.sopTarihi == null ? [] : [{ ad: 'SOP' as const, gun: apqp.apqp.sopTarihi }]),
  ];
  const [kapali, kapaliYaz] = useState<ReadonlySet<string>>(() => new Set(telefonMu() ? v.fazlar.filter((f) => f.bitti).map((f) => f.ad) : []));
  const [olcek, olcekYaz] = useState<Olcek>('H');
  const [gunEni, gunEniYaz] = useState(GUN_ENI.H);
  const [suzgec, suzgecYaz] = useState<Suzgec>('tumu');
  const [dar] = useState(darMi);
  const [alan, alanYaz] = useState(0);
  const kaydirici = useRef<HTMLDivElement | null>(null);
  const ac = (ad: string) => { kapaliYaz((k) => { const y = new Set(k); if (y.has(ad)) y.delete(ad); else y.add(ad); return y; }); };
  const faz = FAZ_ADLARI[v.siradakiFaz - 1] ?? '';
  // Çizelge SOP ve PPAP gününü de kapsar: hedef gün görevlerin ötesindeyse çizgi eksende kalır.
  const aralik = v.aralik === null ? null : isaretler.reduce((a, i) => ({ bas: enKucuk(a.bas, i.gun), bit: enBuyuk(a.bit, i.gun) }), v.aralik);
  const e: Eksen | null = aralik === null ? null : (() => {
    const bas = gunEkle(aralik.bas, -ON_PAY), bit = gunEkle(aralik.bit, ARKA_PAY);
    // Kısa projede eksen sağa doğru görünür alanı doldurur; ölçek değişmez.
    return { bas, gun: Math.max((gunFarki(bas, bit) ?? 0) + 1, Math.ceil(alan / gunEni)), en: gunEni };
  })();
  useLayoutEffect(() => {
    const olc = () => {
      const el = kaydirici.current;
      if (!el) return;
      const adEn = el.querySelector<HTMLElement>('.tc-apqp-g-ad')?.offsetWidth ?? 0;
      const yeni = Math.max(0, el.clientWidth - adEn);
      alanYaz((eski) => (Math.abs(eski - yeni) < 1 ? eski : yeni));
    };
    olc();
    const el = kaydirici.current;
    if (el === null || typeof ResizeObserver === 'undefined') return;
    const izle = new ResizeObserver(olc);
    izle.observe(el);
    return () => { izle.disconnect(); };
  }, [dar]);
  const bugunGit = () => {
    const el = kaydirici.current;
    if (!el || e === null) return;
    const adEn = el.querySelector<HTMLElement>('.tc-apqp-g-ad')?.offsetWidth ?? 0;
    el.scrollLeft = Math.max(0, x(e, bugun) - (el.clientWidth - adEn) / 3);
  };
  const sigdir = () => {
    const el = kaydirici.current;
    if (!el || e === null) return;
    const adEn = el.querySelector<HTMLElement>('.tc-apqp-g-ad')?.offsetWidth ?? 0;
    const en = Math.min(EN_COK, Math.max(EN_AZ, (el.clientWidth - adEn) / e.gun));
    gunEniYaz(en); olcekYaz(yakinOlcek(en));
  };

  return (
    <Kart baslik="APQP zaman çizelgesi" simge="gantt">
      <dl className="tc-apqp-g-sayilar">
        <div><dt>Faz</dt><dd>{`${String(v.siradakiFaz)} / ${String(FAZ_ADLARI.length)} · ${faz}`}</dd></div>
        <div><dt>Plan bitiş</dt><dd><span>{tarihMetni(v.planBitis)}</span></dd></div>
        {isaretler.map((i) => <div key={i.ad}><dt>{i.ad === 'SOP' ? 'SOP' : 'PPAP sunumu'}</dt><dd><span>{tarihMetni(i.gun)}</span></dd></div>)}
        <div title="En büyük açık gecikme kadar kayar"><dt>Tahmini bitiş</dt>
          <dd className={v.enBuyukGecikme > 0 ? 'tc-prj-gec' : undefined}>{v.tahminiBitis === null ? '—' : <><span>{tarihMetni(v.tahminiBitis)}</span>{v.enBuyukGecikme > 0 && <> · <span>{`+${String(v.enBuyukGecikme)} g`}</span></>}</>}</dd></div>
        <div><dt>Geciken görev</dt><dd className={v.geciken > 0 ? 'tc-prj-gec' : undefined}>{String(v.geciken)}</dd></div>
      </dl>
      {aralik === null || e === null
        ? <p className="tc-prj-soluk">{bosIleti(v)}</p>
        : (
          <>
            <div className="tc-apqp-g-arac">
              {!dar && (
                <OlcekSeridi olcek={olcek} olcekler={OLCEKLER} sec={(o) => { const k = o as Olcek; olcekYaz(k); gunEniYaz(GUN_ENI[k]); }} bugun={bugunGit} sigdir={sigdir} />
              )}
              <span className="tc-gantt-olcek" role="group" aria-label="Süzgeç">
                {([['tumu', 'Tümü'], ['gec', `Geciken (${String(v.geciken)})`], ['kritik', `Kritik (${String(v.kritikSayisi)})`]] as const).map(([k, ad]) => (
                  <button type="button" key={k} aria-pressed={suzgec === k} disabled={k === 'kritik' && v.kritikSayisi === 0} onClick={() => { suzgecYaz(k); }}>{ad}</button>
                ))}
              </span>
            </div>
            {dar
              ? <GanttListesi v={v} bugun={bugun} kapali={kapali} ac={ac} suzgec={suzgec} />
              : <GanttGovdesi v={v.fazlar} e={e} bugun={bugun} isaretler={isaretler} kapali={kapali} ac={ac} suzgec={suzgec} kaydirici={kaydirici}
                  ilkIsaret={v.gorevSayisi === v.iptalSayisi ? ilkIsaret(v.fazlar) : null} />}
          </>
        )}
      {yonetim.gizliGorevVar && <p className="tc-prj-soluk">Görme yetkiniz olmayan görevler çizelgede yok.</p>}
      <ul className="tc-apqp-g-lejant" aria-label="Açıklama">
        <li><span className="tc-apqp-g-ornek" data-durum="bitti" />Bitti</li>
        <li><span className="tc-apqp-g-ornek" data-durum="surer" />Süren (dolu kısım ilerleme)</li>
        <li><span className="tc-apqp-g-ornek" data-durum="bekler" />Başlamadı</li>
        <li><span className="tc-apqp-g-ornek-plan" />Plan</li>
        <li><span className="tc-apqp-g-ornek-tasma" />Plandan taşan gecikme</li>
        {v.kritikSayisi > 0 && <li><span className="tc-apqp-g-ornek" data-durum="surer" data-kritik="" />Kritik zincir: en çok gecikenden etkilenenler</li>}
        <li><span className="tc-apqp-g-ornek-kapi" />Kapı: yeşil geç, sarı şartlı, kırmızı dur, boş karar yok</li>
        <li><span className="tc-apqp-g-ornek-sart" />Şart son günü: turuncu açık, yeşil tamam, kırmızı gecikti</li>
        <li><span className="tc-apqp-g-ornek-bugun" />Bugün</li>
        {isaretler.length > 0 && <li><span className="tc-apqp-g-ornek-sop" />SOP ve PPAP sunumu</li>}
      </ul>
    </Kart>
  );
}

// 4025: görevsiz çizelgede yalnız kapı ve şart işaretleri var; ilk açılışta en erkeni (çoğu kez geciken şart) görünmeli.
function ilkIsaret(fazlar: GanttFazi[]): string | null {
  return fazlar.flatMap((f) => (f.kapi === null ? [] : [f.kapi.gun, ...f.kapi.sartlar.map((s) => s.gun)])).sort()[0] ?? null;
}

interface Ok { d: string; uc: string; kritik: boolean }

// Eksen etiketinin yaklaşık yarı eni (px): yazı başına ~7 px, iki yanda dolgu. Ölçmeden yerleşir (çizimden önce bilinir).
const yariEn = (metin: string): number => metin.length * 3.6 + 8;
interface SopEtiketi { gun: string; metin: string; orta: number; yari: number }
// Yakın SOP ve PPAP etiketleri tek etikette, bugüne yakın olanlar bugün etiketinde yazılır; etiketler üst üste binmez.
function sopYerlesimi(isaretler: readonly Isaret[], e: Eksen, bugunOrta: number): { sopEtiketleri: SopEtiketi[]; bugunEki: string } {
  const sirali = [...isaretler].sort((a, b) => a.gun.localeCompare(b.gun));
  const gruplar: SopEtiketi[] = [];
  for (const i of sirali) {
    const metin = `${i.ad} ${kisa(i.gun)}`;
    const orta = x(e, i.gun) + e.en / 2;
    const son = gruplar.at(-1);
    if (son !== undefined && orta - yariEn(metin) < son.orta + son.yari + 4) {
      son.metin = `${son.metin} · ${metin}`;
      son.yari = yariEn(son.metin);
    } else {
      gruplar.push({ gun: i.gun, metin, orta, yari: yariEn(metin) });
    }
  }
  const bugune = gruplar.filter((g) => Math.abs(g.orta - bugunOrta) < g.yari + BUGUN_YAZISI + 4);
  return {
    sopEtiketleri: gruplar.filter((g) => !bugune.includes(g)),
    bugunEki: bugune.map((g) => ` · ${g.metin}`).join(''),
  };
}

function GanttGovdesi({ v, e, bugun, isaretler, kapali, ac, suzgec, kaydirici, ilkIsaret: erken }: {
  v: GanttFazi[]; e: Eksen; bugun: string; isaretler: readonly Isaret[]; kapali: ReadonlySet<string>; ac: (ad: string) => void; suzgec: Suzgec;
  kaydirici: MutableRefObject<HTMLDivElement | null>; ilkIsaret: string | null;
}) {
  // Eksenin başındaki yarım hafta (beş günden kısa) yazılmaz; yazısı bir sonraki pazartesininkiyle çakışır.
  const haftalar = haftaIsaretleri(e.bas, e.gun, e.en / 24).filter((h, i) => i > 0 || h.en >= 5 * e.en).map((h) => h.tarih);
  // Yarım ay ve bugün etiketinin altında kalan hafta yazısı gösterilmez (çizgisi kalır).
  const aylar = ayIsaretleri(e.bas, e.gun, e.en / 24).filter((a, i) => i > 0 || a.en >= AY_YAZISI);
  // Hafta yazısı yalnız haftalar arası yazıya yetiyorsa (Ay ölçeğinde yazılmaz) ve kutusu bugün etiketine değmiyorsa yazılır; çizgisi kalır.
  const bugunOrta = x(e, bugun) + e.en / 2;
  // 4205 D4: SOP/PPAP etiketleri bugün etiketinin satırında; birbirine yakınsa tek etikette birleşir, bugüne yakınsa bugün etiketine eklenir.
  const { sopEtiketleri, bugunEki } = sopYerlesimi(isaretler, e, bugunOrta);
  const bugunMetni = `Bugün ${kisa(bugun)}${bugunEki}`;
  const bugunYari = Math.max(BUGUN_YAZISI, yariEn(bugunMetni));
  // Arayüz tur 2: etiket eksenin içinde kalır; kenara yakın günde ortası içeri kayar (çizgi yerinde kalır).
  const toplam = e.gun * e.en;
  const icerde = (orta: number, yari: number): number => Math.min(Math.max(orta, yari), Math.max(yari, toplam - yari));
  const bugunEtiketi = icerde(bugunOrta, bugunYari);
  const sopIcerde = sopEtiketleri.map((t) => ({ ...t, orta: icerde(t.orta, t.yari) }));
  const bos = (sol: number, sag: number) => sag <= bugunEtiketi - bugunYari || sol >= bugunEtiketi + bugunYari;
  const haftaYazilari = 7 * e.en < HAFTA_YAZISI ? [] : haftalar.filter((h) => {
    const sol = x(e, h), sag = sol + HAFTA_YAZISI;
    return bos(sol, sag) && sopIcerde.every((t) => sag <= t.orta - t.yari || sol >= t.orta + t.yari);
  });
  const icerik = useRef<HTMLDivElement | null>(null);
  const [oklar, oklarYaz] = useState<readonly Ok[]>([]);
  const kayan = useRef(false);
  const gorevler = v.flatMap((f) => f.gorevler);
  // Oklar çizimden sonra çubukların gerçek yerinden kurulur (satır yüksekliği yazı boyuyla değişir).
  useLayoutEffect(() => {
    const kok = icerik.current;
    if (!kok) return;
    const ana = kok.getBoundingClientRect();
    const kutu = (id: number): OkKutusu | null => {
      const el = kok.querySelector<HTMLElement>(`[data-cubuk="${String(id)}"]`);
      const satir = el?.closest<HTMLElement>('[role="row"]');
      if (!el || !satir) return null;
      const r = el.getBoundingClientRect();
      return { x1: r.left - ana.left, x2: r.right - ana.left, y: r.top - ana.top + r.height / 2, h: r.height, satir: satir.offsetHeight };
    };
    const yeni: Ok[] = [];
    for (const g of gorevler) {
      if (g.onceki === null) continue;
      const a = kutu(g.onceki), b = kutu(g.id);
      if (a === null || b === null) continue;
      const onceki = gorevler.find((o) => o.id === g.onceki);
      yeni.push({ d: okYolu(a, b, 'b'), uc: okUcu(b), kritik: g.kritik && onceki?.kritik === true });
    }
    const anahtar = (l: readonly Ok[]) => l.map((o) => o.d).join('|');
    oklarYaz((eski) => (anahtar(eski) === anahtar(yeni) ? eski : yeni));
  });
  // Açılışta bugün görünen zaman alanının sol üçte birinde durur; görevsiz çizelgede en erken işaret görünür.
  useLayoutEffect(() => {
    const el = kaydirici.current;
    if (!el || kayan.current || el.scrollWidth <= el.clientWidth + 1) return;
    kayan.current = true;
    const adEn = el.querySelector<HTMLElement>('.tc-apqp-g-ad')?.offsetWidth ?? 0;
    let hedef = Math.max(0, x(e, bugun) - (el.clientWidth - adEn) / 3);
    if (erken !== null && erken < bugun) hedef = Math.min(hedef, Math.max(0, x(e, erken) - 16));
    el.scrollLeft = hedef;
  });
  const zEn = (el: HTMLDivElement | null) => { el?.style.setProperty('--zaman-en', `${String(Math.round(e.gun * e.en))}px`); };
  return (
    <div className="tc-apqp-g-kap">
      <div className="tc-apqp-g" ref={(el) => { kaydirici.current = el; }} role="table" aria-label="APQP zaman çizelgesi" tabIndex={0}>
        <div className="tc-apqp-g-ic" ref={(el) => { icerik.current = el; zEn(el); }}>
          <div className="tc-apqp-g-satir tc-apqp-g-eksen" role="row">
            <div className="tc-apqp-g-ad tc-prj-soluk" role="columnheader">Faz / görev · sorumlu</div>
            <div className="tc-apqp-g-zaman" role="columnheader">
              {aylar.map((a) => <span key={a.tarih} className="tc-apqp-g-ay" ref={yerlestir(e, a.tarih)}>{AY_ADI[Number(a.tarih.slice(5, 7)) - 1]} {a.tarih.slice(0, 4)}</span>)}
              {haftaYazilari.map((h) => <span key={h} className="tc-apqp-g-hafta" ref={yerlestir(e, h)}>{kisa(h)}</span>)}
              {sopIcerde.map((t) => <span key={t.metin} className="tc-apqp-g-sop-et" ref={ortala(e, t.orta)}>{t.metin}</span>)}
              <span className="tc-apqp-g-bugun-et" ref={ortala(e, bugunEtiketi)}>{bugunMetni}</span>
            </div>
          </div>
          {v.map((f) => {
            const gorunen = f.gorevler.filter((g) => gorunur(g, suzgec));
            if (suzgec !== 'tumu' && gorunen.length === 0) return null;
            const acik = suzgec !== 'tumu' || !kapali.has(f.ad);
            return (
              <div key={f.ad} role="rowgroup">
                <FazBasligi f={f} acik={acik} ac={() => { ac(f.ad); }} e={e} haftalar={haftalar} bugun={bugun} isaretler={isaretler} />
                {acik && gorunen.map((g) => <GorevSatiri key={g.id} g={g} e={e} haftalar={haftalar} bugun={bugun} isaretler={isaretler} />)}
                {acik && f.gorevler.length === 0 && (
                  <div className="tc-apqp-g-satir" role="row"><div className="tc-apqp-g-ad tc-prj-soluk" role="cell">Bu fazda görev yok</div><div className="tc-apqp-g-zaman" role="cell" /></div>
                )}
              </div>
            );
          })}
          <svg className="tc-apqp-g-oklar" aria-hidden>
            {oklar.map((o, i) => (
              <g key={String(i)} data-kritik={o.kritik ? '' : undefined}><path d={o.d} /><path d={o.uc} className="tc-apqp-g-ok-ucu" /></g>
            ))}
          </svg>
        </div>
      </div>
      <p className="tc-apqp-g-ipucu tc-prj-soluk">Çizelge yana kayar: ileri tarihler sağda. Görev adı görevin sayfasını açar.</p>
    </div>
  );
}

const AY_ADI = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'] as const;

// Telefonda çizelge yerine faz kartlı liste: görev, durum, plan tarihi, sorumlu ve projenin tamamına göre mini çubuk.
function GanttListesi({ v, bugun, kapali, ac, suzgec }: {
  v: GanttVerisi; bugun: string; kapali: ReadonlySet<string>; ac: (ad: string) => void; suzgec: Suzgec;
}) {
  const ar: GanttCubugu = v.aralik ?? { bas: bugun, bit: bugun };
  const toplam = (gunFarki(ar.bas, ar.bit) ?? 0) + 1;
  const oran = (t: string) => (gunFarki(ar.bas, t) ?? 0) / toplam;
  return (
    <div className="tc-apqp-gl" role="table" aria-label="APQP zaman çizelgesi">
      {v.fazlar.map((f) => {
        const gorunen = f.gorevler.filter((g) => gorunur(g, suzgec));
        if (suzgec !== 'tumu' && gorunen.length === 0) return null;
        const acik = suzgec !== 'tumu' || !kapali.has(f.ad);
        return (
          <div key={f.ad} className="tc-apqp-gl-faz" role="rowgroup">
            <div role="row" className="tc-apqp-gl-bas">
              <div role="rowheader">
                <button type="button" className="tc-apqp-g-ac" aria-expanded={acik} onClick={() => { ac(f.ad); }}>
                  <span aria-hidden>{acik ? '▾' : '▸'}</span><span title={f.ad}>{f.ad}</span>
                </button>
              </div>
              <div role="cell" className="tc-prj-soluk">{f.geciken > 0 ? <b className="tc-prj-gec">{`${String(f.geciken)} geç`}</b> : `${String(f.gorevler.length)} görev`}</div>
            </div>
            {acik && gorunen.map((g) => {
              const durum = gorevDurumu(g);
              return (
                <div key={g.id} role="row" className="tc-apqp-gl-gorev" data-gec={g.gecikmeGun !== null ? '' : undefined}>
                  <div role="rowheader"><Link to={GOREV_YOLU(g.id)}>{g.ad}</Link></div>
                  <div role="cell"><span className="tc-apqp-gl-rozet" data-durum={durum}>{durumMetni(g)}</span>{g.kritik && <span className="tc-apqp-gl-rozet" data-kritik="">Kritik</span>}</div>
                  <div role="cell" className="tc-apqp-gl-tarih tc-prj-soluk">
                    {`${tarihMetni(g.plan.bas)} – ${tarihMetni(g.plan.bit)}${g.sorumlu === null ? '' : ` · ${g.sorumlu}`}`}
                  </div>
                  <div role="cell" className="tc-apqp-gl-mini" aria-hidden>
                    <i data-durum={durum} ref={(el) => { yuzde(oran(g.plan.bas))(el); el?.style.setProperty('--boy', String(Math.max(0.015, oran(gunEkle(g.plan.bit, 1)) - oran(g.plan.bas)))); }} />
                    <b ref={yuzde(oran(bugun))} />
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
