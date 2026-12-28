import { useEffect, useState, type ReactNode } from 'react';
import { DurumKutusu, Pencere, Simge } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { sayi } from '../cekirdek/bicim.ts';
import { yerel } from '../cekirdek/yerel.ts';
import { DepoAdimlari, DepoTopluGiris } from './DepoParcalari.tsx';
import { DepoBandi, DepoSayaci } from './DepoEkrani.tsx';
import { depoEkraniDuzeni } from './depo-ekrani.ts';
import { BuyukTus, SeyrekTuslar, SikTuslar } from './IsEkrani.tsx';
import { useAltPayi } from './kancalar.ts';
import type { DurumDugmesi } from './kurallar.ts';
import type { SayimTusu } from './Parcalar.tsx';
import { YanPanel } from './YanPanel.tsx';

// Depo işleri (mal kabul, yükleme) ortak iş ekranının düzenindedir: durum bandı, büyük sayı, tek büyük tuş, yanında en çok iki sık tuş,
// altında seyrek olanlar; sıradaki işler ve ayrıntılar sağ panelde ya da sekmededir. Kayıt Stok'un ve Sevkiyat'ındır; terminal iş
// kaydına (sr) yazmaz. İşin durumu ve sayımı bu cihazdadır, kayıt "İşi bitir"de yazılır.

export type DepoDurumu = 'queued' | 'running' | 'paused' | 'stopped' | 'done';
// yan: eksik işaretlenen kalem sayısı; eksikler o kalemlerin anahtarlarıdır. Yalnız sayı taşıyan eski kayıt ilk okunuşta anahtara çevrilir.
export interface DepoSayimi { durum: DepoDurumu; since: number | null; sayilan: number; yan: number; eksikler?: readonly string[] }
export const BOS_SAYIM: DepoSayimi = { durum: 'queued', since: null, sayilan: 0, yan: 0 };

export interface DepoAlani { etiket: string; deger: string | null; mono?: boolean }
export interface DepoAdimi { t: string; d: string; r: boolean }
export interface DepoOlcusu { ad: string; deger: string }
export interface DepoIsi {
  anahtar: string; no: string; ad: string; tur: string;
  // Bantta emir numarasının yanındaki yazılar (firma, durak).
  kimlik: readonly string[];
  alanlar: readonly DepoAlani[];
  // Sayılabilecek en çok adet; bilinmiyorsa null.
  hedef: number | null;
  // Sayı sunucudaysa (yüklemede çıkışı yazılan kalem) o; değilse terminalin sayımı.
  sunucuSayisi: number | null;
  bitti?: boolean;
  // Kalem kalem yüklenen işte çıkışı bekleyenler, sırasıyla: eksik işareti bunlara bağlıdır.
  bekleyenler?: readonly string[];
  adimlar: readonly DepoAdimi[];
  kartSatiri?: string | null;
  // Terminalde sayılmayan iş (satın alma): sayaçta sayım yerine siparişin miktarları durur.
  miktar?: { ad: string; deger: string; birim: string; yanlar: readonly DepoOlcusu[] } | null;
  // Sayacın altındaki küçük satır; eksikler: bu cihazda eksik işaretlenen kalemler.
  olculer?: (eksikler: readonly string[]) => readonly DepoOlcusu[];
}
export interface DepoMetinleri {
  birim: string; olcu: string; calisiyor: string; sayac: string; arti: string; eksi?: string; yan?: string; yanArti?: string; basla: string; bos: string;
}
export interface DepoBaglami {
  is: DepoIsi; sayim: DepoSayimi; guncelle: (p: Partial<DepoSayimi>) => void;
  ac: (baslik: string, icerik: ReactNode) => void; kapat: () => void; bildir: (metin: string, ton?: 'iyi' | 'kotu') => void;
  // İş bitti; acikKalir: kayıt yazıldı ama iş listede sürer (kısmi kabul), sayım sıfırlanır ve iş sıraya döner.
  bitti: (acikKalir?: boolean) => void;
}
export interface DepoSekmesi { anahtar: string; baslik: string; simge: SimgeAdi; n?: number; icerik: ReactNode }
export interface DepoTusu { etiket: string; simge: SimgeAdi; tikla: (() => void) | null; alt?: string | null; ad?: string; neden?: string | null }

// İşin güncel sayımı: işaretli kalem yüklenmişse (başka cihazdan da olsa) işareti düşer.
export function isSayimi(x: DepoIsi, kayit: DepoSayimi | undefined): DepoSayimi {
  const s = kayit ?? BOS_SAYIM, durum = x.bitti ? 'done' : s.durum;
  if (x.bekleyenler === undefined) return { ...s, durum };
  const eksikler = s.eksikler === undefined ? x.bekleyenler.slice(0, s.yan) : s.eksikler.filter((a) => x.bekleyenler!.includes(a));
  return { ...s, durum, eksikler, yan: eksikler.length };
}
export const sayimEklenir = (sayilan: number, hedef: number | null, n = 1): boolean => n > 0 && (hedef === null || sayilan + n <= hedef);

function useDepoSayimlari(kip: string) {
  const anahtar = `depo:${kip}`;
  const [hepsi, hepsiYaz] = useState<Record<string, DepoSayimi>>(() => yerel.oku<Record<string, DepoSayimi>>(anahtar) ?? {});
  useEffect(() => { yerel.yaz(anahtar, Object.keys(hepsi).length ? hepsi : null); }, [anahtar, hepsi]);
  const guncelle = (is: string, p: Partial<DepoSayimi>) => hepsiYaz((h) => ({ ...h, [is]: { ...BOS_SAYIM, ...h[is], ...p } }));
  // Listeden düşen işin sayımı silinir; eksik işaretleri güncel kalemlere göre yazılır (yüklenip geri alınan kalem işaretli dönmesin).
  const esitle = (isler: readonly DepoIsi[]) => hepsiYaz((h) => {
    const yeni = Object.fromEntries(isler.flatMap((x) => {
      const s = h[x.anahtar];
      return s === undefined ? [] : [[x.anahtar, x.bekleyenler === undefined ? s : { ...isSayimi(x, s), durum: s.durum }]];
    })) as Record<string, DepoSayimi>;
    return JSON.stringify(yeni) === JSON.stringify(h) ? h : yeni;
  });
  return { hepsi, guncelle, esitle };
}
const DURUM: Record<DepoDurumu, { renk: 'sirada' | 'calisiyor' | 'ayar' | 'durdu'; simge: SimgeAdi; kelime: string }> = {
  queued: { renk: 'sirada', simge: 'clock', kelime: 'Başlamadı' }, running: { renk: 'calisiyor', simge: 'play', kelime: '' }, paused: { renk: 'ayar', simge: 'pause', kelime: 'Duraklatıldı' },
  stopped: { renk: 'durdu', simge: 'stop', kelime: 'Duruş' }, done: { renk: 'calisiyor', simge: 'check', kelime: 'Tamamlandı' },
};

export function DepoTerminali({ kip, dar, yan: yanVar, metin, isler, yukleniyor, hata, yenile, arti, yanArti, bitir, kabulTusu, fazlasiSayilir, toplu, sekmeler, ekTus, rozet, ilkPanel, listeBasligi }: {
  kip: string; dar: boolean; yan: boolean; metin: DepoMetinleri; isler: readonly DepoIsi[] | null; yukleniyor: boolean; hata: string | null; yenile: () => void;
  // yanArti: eksik işaretlediği kalemin anahtarını verir.
  arti: (b: DepoBaglami) => void; yanArti?: (b: DepoBaglami) => string | null; bitir: (b: DepoBaglami) => void;
  // Sayımla değil pencereyle alınan işte büyük tuş (satın alma: Kabul et).
  kabulTusu?: (b: DepoBaglami) => DepoTusu | null; toplu?: boolean;
  fazlasiSayilir?: (is: DepoIsi) => boolean;
  sekmeler: (b: DepoBaglami) => DepoSekmesi[]; ekTus?: (b: DepoBaglami) => DepoTusu | null;
  rozet?: (is: DepoIsi) => { metin: string; simge: SimgeAdi } | null;
  ilkPanel: string; listeBasligi: string;
}) {
  const s = useDepoSayimlari(kip);
  const altOlc = useAltPayi();
  const [secili, seciliYaz] = useState<string | null>(null);
  const [pencere, pencereYaz] = useState<{ baslik: string; icerik: ReactNode } | null>(null);
  const [ileti, iletiYaz] = useState<{ metin: string; ton: 'iyi' | 'kotu'; is?: DepoIsi } | null>(null);
  const [panel, panelYaz] = useState(ilkPanel);
  const [acikPanel, acikPanelYaz] = useState<string | null>(null);
  const [gorunum, gorunumYaz] = useState('is');
  const [son, sonYaz] = useState<{ is: string; metin: string; eksik: string | null } | null>(null);
  const isImzasi = isler === null ? null : isler.map((x) => [x.anahtar, ...(x.bekleyenler ?? [])].join(',')).join('|');
  useEffect(() => { if (isler) s.esitle(isler); }, [isImzasi]);
  const liste = isler ?? [];
  const sayimi = (x: DepoIsi): DepoSayimi => isSayimi(x, s.hepsi[x.anahtar]);
  const acikMi = (x: DepoIsi) => sayimi(x).durum !== 'done';
  const secilen = liste.find((x) => x.anahtar === secili) ?? liste.find((x) => sayimi(x).durum === 'running') ?? liste.find(acikMi) ?? liste[0] ?? null;
  const bekliyor = yukleniyor || (isler === null && !hata);
  const is = bekliyor || hata ? null : secilen;
  const sec = (anahtar: string) => { iletiYaz(null); sonYaz(null); seciliYaz(anahtar); gorunumYaz('is'); acikPanelYaz(null); };
  const bagla = (x: DepoIsi): DepoBaglami => ({
    is: x, sayim: sayimi(x), guncelle: (p) => s.guncelle(x.anahtar, p),
    ac: (baslik, icerik) => { sonYaz(null); pencereYaz({ baslik, icerik }); }, kapat: () => pencereYaz(null),
    bildir: (m, ton = 'iyi') => iletiYaz({ metin: m, ton, is: x }),
    bitti: (acikKalir = false) => {
      pencereYaz(null); sonYaz(null);
      s.guncelle(x.anahtar, acikKalir ? BOS_SAYIM : { durum: 'done', since: Date.now() });
      if (acikKalir) return;
      const sira = liste.indexOf(x);
      const sonraki = liste.find((y, i) => i > sira && acikMi(y)) ?? liste.find((y) => y !== x && acikMi(y));
      if (sonraki) seciliYaz(sonraki.anahtar);
    },
  });
  const kart = (x: DepoIsi) => {
    const d = sayimi(x).durum, n = x.sunucuSayisi ?? sayimi(x).sayilan;
    return (
      <button key={x.anahtar} type="button" className="tc-sk" aria-pressed={x === is} onClick={() => sec(x.anahtar)}>
        <span className="tc-sk-ad"><b title={x.ad}>{x.ad}</b>{d === 'queued' ? null : <em data-ton={d === 'stopped' ? 'durdu' : d === 'paused' ? 'uyari' : 'iyi'}><Simge ad={DURUM[d].simge} boyut="k" />{d === 'running' ? metin.calisiyor : DURUM[d].kelime}</em>}</span>
        <span className="tc-sk-emir" title={[x.no, ...x.kimlik].join(' · ')}>{[x.no, ...x.kimlik].join(' · ')}</span>
        <span className="tc-sk-olgu">{x.tur ? <span className="tc-sk-op">{x.tur}</span> : null}{x.miktar ? <b>{x.miktar.deger} {x.miktar.birim}</b> : x.hedef === null ? null : <b>{sayi(n)} / {sayi(x.hedef)} {metin.olcu}</b>}</span>
        {x.kartSatiri ? <em>{x.kartSatiri}</em> : null}
      </button>
    );
  };
  const siraListesi = (
    <div className="tc-ay1-kuyruk"><div className="tc-ay1-kuyruk-liste" role="region" aria-label={listeBasligi}>
      <div className="tc-ay1-kuyruk-grup">
        {liste.map(kart)}{is === null && !bekliyor && !hata ? <p className="tc-ay1-soluk">{metin.bos}</p> : null}
      </div>
    </div></div>
  );
  const b = is === null ? null : bagla(is);
  const tumSekmeler: DepoSekmesi[] = [
    { anahtar: 'sira', baslik: 'Sıradaki', simge: 'list', n: liste.filter(acikMi).length, icerik: siraListesi },
    ...(b === null ? [] : [...sekmeler(b), { anahtar: 'bilgi', baslik: 'Bilgi', simge: 'file' as const, icerik: <>
      <dl className="tc-ay1-depo-bilgi">{b.is.alanlar.map((a) => <div key={a.etiket}><dt>{a.etiket}</dt><dd>{a.deger || '—'}</dd></div>)}</dl>
      <DepoAdimlari adimlar={b.is.adimlar} />
    </> }]),
  ];
  const sekmesi = (a: string) => tumSekmeler.find((t) => t.anahtar === a) ?? tumSekmeler[0]!;
  // Yan panelde "Yeniden dene" yoktur: solundaki kutuda zaten durur.
  const bolme = (a: string): ReactNode => (bekliyor ? <DurumKutusu durum="yukleniyor" /> : hata ? <DurumKutusu durum="hata" mesaj={hata} {...(dar || !yanVar ? { yenile } : {})} /> : sekmesi(a).icerik);
  const bilgiAc = () => { if (dar) gorunumYaz('bilgi'); else if (yanVar) panelYaz('bilgi'); else acikPanelYaz('bilgi'); };

  const sayim = b?.sayim ?? BOS_SAYIM, durum = sayim.durum;
  const sayilan = is?.sunucuSayisi ?? sayim.sayilan, yanSayi = sayim.yan;
  const kabul = b && kabulTusu ? kabulTusu(b) : null, ek = b && ekTus ? ekTus(b) : null;
  const calisiyor = durum === 'running';
  const sinir = is !== null && fazlasiSayilir?.(is) === true ? null : is?.hedef ?? null;
  const duzen = depoEkraniDuzeni({
    durum, basla: metin.basla, pencereli: kabul !== null, yan: metin.yanArti !== undefined, toplu: !!toplu, eksi: metin.eksi !== undefined,
    // Yüklemede depodan çıkacak kalemi olmayan durakta (hedef 0) sayılacak bir şey yoktur; fasonda 0, adedin bilinmediğidir.
    hedefDolu: is !== null && is.hedef !== null && (is.hedef > 0 || is.bekleyenler !== undefined) && sayilan + yanSayi >= is.hedef, fazla: sinir === null, sonraki: liste.some((x) => x !== is && acikMi(x)),
  });
  const bas = (f: () => void) => () => { iletiYaz(null); f(); };
  const iyi: SayimTusu | null = b === null ? null : kabul !== null
    ? { etiket: kabul.etiket, simge: kabul.simge, ton: 'iyi', kapali: kabul.tikla === null, bas: bas(() => kabul.tikla?.()) }
    : { etiket: metin.arti, simge: 'plus', ton: 'iyi', kapali: !calisiyor || !sayimEklenir(sayilan, sinir), bas: bas(() => { if (is!.sunucuSayisi === null) sonYaz({ is: is!.anahtar, metin: metin.arti, eksik: null }); arti(b); }) };
  const hurda: SayimTusu | null = b && metin.yanArti && yanArti ? { etiket: metin.yanArti, simge: 'alert', ton: 'hurda', kapali: !calisiyor, bas: bas(() => { const eksik = yanArti(b); if (eksik !== null) sonYaz({ is: is!.anahtar, metin: metin.yanArti!, eksik }); }) } : null;
  const eksi: SayimTusu[] = b && metin.eksi ? [{ etiket: metin.eksi, simge: 'minus', ton: 'duz', aria: `${metin.sayac} eksi bir`, kapali: sayim.sayilan <= 0, bas: bas(() => { sonYaz(null); b.guncelle({ sayilan: Math.max(0, sayim.sayilan - 1) }); }) }] : [];
  const topluTus: SayimTusu | null = b && toplu ? { etiket: 'Toplu giriş', simge: 'layers', ton: 'duz', kapali: !calisiyor, bas: bas(() => b.ac('Toplu giriş',
    <DepoTopluGiris metin={metin} kalan={sinir === null ? null : sinir - sayilan} kaydet={(n) => { b.guncelle({ sayilan: sayim.sayilan + n }); b.kapat(); }} />)) } : null;
  const eylem = (d: DurumDugmesi) => {
    iletiYaz(null);
    if (b === null) return;
    if (d.eylem === 'finish') { bitir(b); return; }
    if (d.eylem === 'next') { const y = liste.find((x) => x !== is && acikMi(x)); if (y) sec(y.anahtar); return; }
    sonYaz(null);
    b.guncelle({ durum: d.eylem === 'stop' ? 'stopped' : 'running', since: Date.now() });
  };
  const geriAl = b === null || son === null || son.is !== is!.anahtar || !calisiyor || (son.eksik === null ? sayim.sayilan <= 0 : !sayim.eksikler?.includes(son.eksik)) ? null
    : { metin: son.metin, yap: () => { iletiYaz(null); sonYaz(null); b.guncelle(son.eksik === null ? { sayilan: Math.max(0, sayim.sayilan - 1) } : { eksikler: (sayim.eksikler ?? []).filter((a) => a !== son.eksik) }); } };
  const neden = ek?.neden ?? null;
  // Kayıt yazılınca ekran sıradaki işe geçer: ileti orada, biten işin numarasıyla okunur.
  const iletiMetni = ileti === null ? null : ileti.is && ileti.is.anahtar !== is?.anahtar ? `${ileti.is.no} · ${ileti.metin}` : ileti.metin;
  const not = ileti && iletiMetni ? { metin: iletiMetni, uyari: ileti.ton === 'kotu' } : neden ? { metin: neden, uyari: false } : null;
  const hal = DURUM[durum];
  const bant = (
    <DepoBandi durum={is === null ? 'sirada' : hal.renk} simge={is === null ? 'clock' : hal.simge} kelime={bekliyor ? 'Yükleniyor' : hata ? 'Okunamadı' : is === null ? 'İş yok' : calisiyor ? metin.calisiyor : hal.kelime}
      since={is === null || durum === 'queued' ? null : sayim.since} ad={is?.ad ?? (bekliyor || hata ? '—' : metin.bos)} no={is?.no ?? null} tur={is?.tur ?? null} kimlik={is?.kimlik ?? []} rozet={is && rozet && !dar ? rozet(is) : null} ac={is === null ? null : bilgiAc} />
  );
  const sayac = is === null ? null : is.miktar
    ? <DepoSayaci etiket={is.miktar.ad} deger={is.miktar.deger} birim={is.miktar.birim} adetler={is.miktar.yanlar} oran={null} olculer={is.olculer?.(sayim.eksikler ?? []) ?? []} not={not} geriAl={null} />
    : <DepoSayaci etiket={metin.sayac} deger={sayi(sayilan)} olculer={is.olculer?.(sayim.eksikler ?? []) ?? []} not={not} geriAl={geriAl}
        adetler={[...(metin.yan ? [{ ad: metin.yan, deger: sayi(yanSayi), ...(yanSayi > 0 ? { uyari: true } : {}) }] : []), { ad: 'Kalan', deger: is.hedef === null ? '—' : sayi(Math.max(0, is.hedef - sayilan - yanSayi)) }, { ad: 'Toplam', deger: is.hedef === null ? '—' : sayi(is.hedef) }]}
        oran={is.hedef ? { iyi: Math.min(100, sayilan * 100 / is.hedef), yan: Math.min(100, yanSayi * 100 / is.hedef) } : null} />;
  const erken = (etiket: string) => iletiYaz({ metin: `${etiket} için 1,2 sn basılı tut`, ton: 'kotu' });
  const isAnahtari = is?.anahtar ?? '';
  const buyuk = is === null ? null : <BuyukTus duzen={duzen} isAnahtari={isAnahtari} iyi={iyi} eylem={eylem} erken={erken} bilgi={null} not={null} altYazi={null} />;
  const sik = is === null ? null : (
    <SikTuslar duzen={duzen} iyi={null} hurda={hurda} eylem={eylem} cagir={() => undefined}
      ek={ek === null ? null : <button key="ek" type="button" className="tc-ie-tus" disabled={ek.tikla === null} aria-label={ek.ad ?? ek.etiket} onClick={bas(() => ek.tikla?.())}><Simge ad={ek.simge} /><span>{ek.etiket}{ek.alt && !dar ? <small>{ek.alt}</small> : null}</span></button>} />
  );
  const seyrek = is === null ? null : <SeyrekTuslar duzen={duzen} isAnahtari={isAnahtari} isHali={durum} iyi={iyi} toplu={topluTus} eksiler={eksi} eylem={eylem} erken={erken} sayiYaz={null} />;
  const bosluk = is !== null ? null : <div className="tc-ay1-bolme">{bekliyor ? <DurumKutusu durum="yukleniyor" /> : hata ? <DurumKutusu durum="hata" mesaj={hata} yenile={yenile} /> : iletiMetni ? <p className="tc-ie-not" data-uyari={ileti?.ton === 'kotu' || undefined} role={ileti?.ton === 'kotu' ? 'alert' : 'status'}><Simge ad={ileti?.ton === 'kotu' ? 'alert' : 'flag'} boyut="k" /><span>{iletiMetni}</span></p> : null}</div>;
  const pencereOgesi = <Pencere acik={pencere !== null} kapat={() => pencereYaz(null)} baslik={pencere?.baslik ?? ''}>{pencere?.icerik}</Pencere>;

  if (dar) {
    const gor = gorunum === 'is' || tumSekmeler.some((t) => t.anahtar === gorunum) ? gorunum : 'is';
    return (
      <>
        <nav className="tc-ay1-alt-gezinme" data-ust="" aria-label="Terminal görünümleri">
          {[{ anahtar: 'is', baslik: 'İşim', simge: 'gauge' as SimgeAdi, n: 0 }, ...tumSekmeler].map((t) => (
            <button key={t.anahtar} type="button" aria-label={t.baslik} aria-current={gor === t.anahtar ? 'page' : undefined} onClick={() => gorunumYaz(t.anahtar)}>
              <span className="tc-ay1-alt-simge"><Simge ad={t.simge} />{t.n ? <em>{t.n}</em> : null}</span>{t.baslik}
            </button>
          ))}
        </nav>
        <div className="tc-ay1-gorunum">
          {gor === 'is' ? <div className="tc-ay1-uretim">{bant}{sayac}{seyrek}{bosluk}</div> : <div className="tc-ay1-bolme">{bolme(gor)}</div>}
        </div>
        {gor === 'is' && is !== null ? <div className="tc-ay1-alt" ref={altOlc}><div className="tc-ie-eylemler" role="group" aria-label="İş eylemleri">{sik}{buyuk}</div></div> : <div className="tc-ay1-alt" data-bos="" ref={altOlc} />}
        {pencereOgesi}
      </>
    );
  }
  const secilenPanel = sekmesi(panel);
  return (
    <>
      {bant}
      <nav className="tc-ay1-acilir-sekmeler tc-ay1-ritim" aria-label="İş ayrıntısı">
        {tumSekmeler.map((t) => (
          <button key={t.anahtar} type="button" {...(yanVar ? { 'aria-pressed': secilenPanel.anahtar === t.anahtar } : { 'aria-expanded': acikPanel === t.anahtar })} onClick={() => { if (yanVar) panelYaz(t.anahtar); else acikPanelYaz(t.anahtar); }}>
            <Simge ad={t.simge} /><span>{t.baslik}</span>{t.n ? <em>{t.n}</em> : null}
          </button>
        ))}
      </nav>
      <div className="tc-ay1-f" data-is-ekrani="">
        <section className="tc-ie" aria-label={metin.sayac}><div className="tc-ie-ic">
          <div className="tc-ie-sol">{sayac}{bosluk}</div>
          {is === null ? null : <div className="tc-ie-eylemler" data-depo="" role="group" aria-label="İş durumu">{buyuk}{sik}{seyrek}</div>}
        </div></section>
      </div>
      {yanVar ? <YanPanel baslik={secilenPanel.baslik} isAdi={is === null || secilenPanel.anahtar === 'sira' ? null : { no: is.no, op: is.ad }} buyut={null} kapat={null}>{bolme(secilenPanel.anahtar)}</YanPanel>
        : <Pencere acik={acikPanel !== null} kapat={() => acikPanelYaz(null)} baslik={acikPanel === null ? '' : sekmesi(acikPanel).baslik}>{acikPanel === null ? null : bolme(acikPanel)}</Pencere>}
      {pencereOgesi}
    </>
  );
}
