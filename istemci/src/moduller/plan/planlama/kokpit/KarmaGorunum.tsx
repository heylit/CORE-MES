import { useMemo, useState } from 'react';
import { Rozet, Simge, Tablo, useIzgaraListesi, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { HazirlikCipi } from './HazirlikPanosu.tsx';
import { isHazirligi, useHazirlik } from './hazirlik.ts';
import { sureYaz, type EmirDurumu, type KokpitModeli } from './kurallar.ts';
import { ARALIKLAR, ARALIK_ANAHTARI, ASAMALAR, ASAMA_ADI, aralikCoz, cizgiler, emirSatirlari, isSatirlari, pencereBasi, penceredekiler, tezgahSatirlari, type IsAsamasi, type IsSatiri, type KarmaSatiri, type KarmaTuru, type SeritTuru } from './is-gorunumu.ts';
import { ortadanKisalt, type EmirBilgisi } from './plan-sirasi.ts';
import { SU_AN_ADI, tarihSaat, type SuAn } from './tablo.ts';
import type { SiraKarti } from './yerlestirme.ts';
import './is-gorunumu.css';

// 4395: Tezgâhlar ve Siparişler'in Tablo · Gantt ve Tablo · Kanban modu. Her satır ortak tablonun satırıdır (sıralanır, süzülür, sütun
// gizlenir); son sütun o satırın iş şerididir. Kartlar Kokpit araması ve süzgecinden geçmiş listedir (Gantt'la aynı).
export interface KarmaOzellikleri {
  tur: KarmaTuru;
  serit: SeritTuru;
  m: KokpitModeli;
  kartlar: readonly SiraKarti[];
  bilgiler?: ReadonlyMap<string, EmirBilgisi>;
  zaman: (t: number) => string;
  secIs: string | null;
  sec: (emir: string | null, isId: string | null) => void;
}
// Zaman şeridinin penceresi (plan saati) [başlangıç, bitiş); Tablo · Kanban'da kullanılmaz.
type Pencere = readonly [number, number];

const DURUM_TONU: Readonly<Record<EmirDurumu, RozetTonu | null>> = { gec: 'hata', risk: 'uyari', plansiz: 'pasif', iyi: null };
const DURUM_YAZI: Readonly<Record<EmirDurumu, string | null>> = { gec: 'Geç', risk: 'Riskli', plansiz: 'Plansız', iyi: null };
const ASAMA_SIMGE: Readonly<Record<IsAsamasi, 'clock' | 'list' | 'play' | 'truck' | 'check' | 'alert'>> = {
  plansiz: 'alert', sirada: 'list', yakin: 'clock', uretimde: 'play', fason: 'truck', bitti: 'check',
};
const SU_AN_TONU: Readonly<Record<SuAn, RozetTonu>> = { durus: 'hata', calisiyor: 'bilgi', bosta: 'pasif' };
// Şeritte en çok bu kadar kart; kalanı "+N iş daha" (çok tezgâh ve işte çizim hafif kalsın).
export const SERIT_KARTI = 40;
// Durum sütununda sıralama: önce geç, sonra riskli, plansız, zamanında.
const DURUM_SIRASI: Readonly<Record<EmirDurumu, number>> = { gec: 0, risk: 1, plansiz: 2, iyi: 3 };
const MOD_ADI: Readonly<Record<SeritTuru, string>> = { kart: 'tablo ve kanban', zaman: 'tablo ve Gantt' };

export function KarmaGorunum(o: KarmaOzellikleri) {
  const ad = o.tur === 'tezgah' ? 'Tezgâhlar' : 'Siparişler';
  return (
    <section className="tc-pyq-bolum tc-pyq-km" aria-label={`${ad}: ${MOD_ADI[o.serit]}`} data-serit={o.serit}>
      <TabloKarma o={o} />
    </section>
  );
}

function TabloKarma({ o }: { o: KarmaOzellikleri }) {
  const { m } = o;
  const [aralik, setAralik] = useState<number>(() => { try { return aralikCoz(localStorage.getItem(ARALIK_ANAHTARI)); } catch { return aralikCoz(null); } });
  const aralikSec = (h: number): void => { setAralik(h); setKayma(0); try { localStorage.setItem(ARALIK_ANAHTARI, String(h)); } catch { /* yalnız bu oturumda */ } };
  const [kayma, setKayma] = useState(0);
  const bas = pencereBasi(m.simdi, aralik, kayma);
  const pencere = useMemo((): Pencere => [bas, bas + aralik], [bas, aralik]);
  const isler = useMemo(() => isSatirlari(m, o.kartlar), [m, o.kartlar]);
  const satirlar = useMemo(() => (o.tur === 'tezgah' ? tezgahSatirlari(m, isler) : emirSatirlari(o.kartlar, isler)), [o.tur, o.kartlar, m, isler]);
  const sutunlar = useMemo(() => (o.tur === 'tezgah' ? tezgahSutunlari(o, pencere) : emirSutunlari(o, pencere)), [o, pencere]);
  const izgara = useIzgaraListesi({
    anahtar: `kokpit-karma-${o.tur}-${o.serit}`, sutunlar, satirlar, degerListesi: true,
    siraDegeri: { yuk: (s) => s.yuk ?? null, sayi: (s) => s.isler.length, termin: (s) => s.termin ?? null, durum: (s) => (s.durum ? DURUM_SIRASI[s.durum] : null) },
  });
  const say = useMemo(() => { const y = new Map<IsAsamasi, number>(); for (const s of isler) y.set(s.asama, (y.get(s.asama) ?? 0) + 1); return y; }, [isler]);
  const ust = (
    <div className="tc-pyq-ig-ust">
      <span className="tc-pyq-ig-ozet" aria-label="Aşamalar">
        {ASAMALAR.map((a) => <span key={a} data-asama={a}><Simge ad={ASAMA_SIMGE[a]} boyut="k" /><b>{say.get(a) ?? 0}</b>{ASAMA_ADI[a]}</span>)}
      </span>
      {o.serit === 'zaman' && (
        <span className="tc-pyq-km-aralik" role="group" aria-label="Zaman aralığı">
          {ARALIKLAR.map(([h, ad]) => <button type="button" key={h} aria-pressed={aralik === h} onClick={() => { aralikSec(h); }}>{ad}</button>)}
        </span>
      )}
      {o.serit === 'zaman' && (
        <span className="tc-pyq-km-aralik" role="group" aria-label="Zamanda git">
          <button type="button" aria-label="Önceki aralık" onClick={() => { setKayma(kayma - 1); }}><Simge ad="chev-left" boyut="k" /></button>
          <button type="button" aria-pressed={kayma === 0} onClick={() => { setKayma(0); }}>Bugün</button>
          <button type="button" aria-label="Sonraki aralık" onClick={() => { setKayma(kayma + 1); }}><Simge ad="chev-right" boyut="k" /></button>
        </span>
      )}
    </div>
  );
  if (m.tezgahlar.length === 0 && isler.length === 0) return <p className="tc-pyq-ig-bos" role="status">Plan kurulmamış; önce planı kurun.</p>;
  return (
    <div className="tc-pyq-km-tablo">
      <Tablo etiket={o.tur === 'tezgah' ? 'Tezgâhlar' : 'Emirler'} kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(s) => s.anahtar}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
        serit={(s) => (s.durum ? DURUM_TONU[s.durum] : s.suan === 'durus' ? 'hata' : null)}
        arac={{ gorunum: izgara.gorunum, csv: { ad: `kokpit-karma-${o.tur}`, satirlar: izgara.satirlar }, sol: ust }}
        grup={o.tur === 'siparis'
          ? { yol: (s: KarmaSatiri) => (s.siparis ? [s.siparis] : []), baslik: (y: readonly string[]) => siparisBasligi(satirlar.find((x) => x.siparis === y[0]), y[0] ?? '') }
          : { yol: (s: KarmaSatiri) => (s.grup ? [s.grup] : []), baslik: (y: readonly string[]) => grupBasligi(satirlar.filter((x) => x.grup === y[0]), y[0] ?? '') }}
        bosMesaj="Süzgeçle eşleşen satır yok" />
    </div>
  );
}

function Serit({ s, o }: { s: KarmaSatiri; o: KarmaOzellikleri }) {
  const gorunen = s.isler.slice(0, SERIT_KARTI);
  return (
    <div className="tc-pyq-km-serit" role="list" aria-label={`${s.baslik} işleri`}>
      {gorunen.length === 0 && <span className="tc-pyq-ig-bos">İş yok</span>}
      {gorunen.map((x) => (
        <div key={x.anahtar} role="listitem" className="tc-pyq-km-yer">
          <KucukKart s={x} o={o} />
        </div>
      ))}
      {s.isler.length > SERIT_KARTI && <span className="tc-pyq-ig-daha">+{s.isler.length - SERIT_KARTI} iş daha</span>}
    </div>
  );
}

function KucukKart({ s, o }: { s: IsSatiri; o: KarmaOzellikleri }) {
  const { harita } = useHazirlik();
  const x = o.m.isler[s.isId];
  const hz = x && s.asama === 'yakin' ? isHazirligi(harita, x) : null;
  const ton = DURUM_TONU[s.emirDurumu];
  return (
    <article className="tc-pyq-ig-kart tc-pyq-km-kart" data-asama={s.asama} data-d={s.emirDurumu} data-secili={o.secIs === s.isId ? '' : undefined}>
      <button type="button" className="tc-pyq-ig-kart-ac" aria-label={`${s.emirNo} ${String(s.adimNo)}. adım ${s.adimAd}`} onClick={() => { o.sec(s.job, s.isId); }}>
        {o.tur === 'tezgah' && <span className="tc-pyq-ig-kart-ust"><b className="tc-pyq-ig-no" title={s.emirNo}>{ortadanKisalt(s.emirNo, 16)}</b>{s.kilitli && <Simge ad="lock" boyut="k" />}</span>}
        <span className="tc-pyq-ig-adim">{s.adimNo}. {s.adimAd}{s.pay && <small> · pay {s.pay}</small>}{o.tur === 'siparis' && s.kilitli && <Simge ad="lock" boyut="k" />}</span>
        <span className="tc-pyq-km-asama" data-asama={s.asama}>
          <Simge ad={ASAMA_SIMGE[s.asama]} boyut="k" />{ASAMA_ADI[s.asama]}
          {o.tur === 'siparis' && s.tezgahAdi && <small> · {s.tezgahAdi.split(' · ')[0]}</small>}
          {o.tur === 'tezgah' && ton && <Rozet ton={ton}>{DURUM_YAZI[s.emirDurumu]}</Rozet>}
        </span>
        {s.S !== null && s.C !== null && <span className="tc-pyq-km-saat"><Simge ad="clock" boyut="k" />{tarihSaat(o.zaman, s.S)} · {sureYaz(s.C - s.S)}</span>}
      </button>
      {hz && <HazirlikCipi hz={hz} ac={null} kimlik={s.isId} />}
    </article>
  );
}

const yuzde = (n: number): string => `%${String(Math.round(n * 100))}`;
// Gantt'taki tezgâh grubu başlığıyla aynı bilgi: boşta olan tezgâh sayısı, ortalama yük.
function grupBasligi(l: readonly KarmaSatiri[], ad: string) {
  const yukler = l.map((s) => s.yuk).filter((y): y is number => y != null);
  const bos = l.filter((s) => s.suan === 'bosta').length;
  return <span className="tc-pyq-ig-grup-bas"><b>{ad}</b><small>{bos} boşta{yukler.length > 0 ? ` · ort. yük ${yuzde(yukler.reduce((t, y) => t + y, 0) / yukler.length)}` : ''}</small></span>;
}
// Sipariş grubu başlığı: sipariş no ve müşteri (müşteriyi okuyamayana boş gelir).
function siparisBasligi(s: KarmaSatiri | undefined, no: string) {
  return <span className="tc-pyq-ig-grup-bas"><b>{no}</b>{s?.musteri && <small>{s.musteri}</small>}</span>;
}
function serit(o: KarmaOzellikleri, p: Pencere, kartBasligi: string): Sutun<KarmaSatiri> {
  return o.serit === 'zaman'
    ? { anahtar: 'isler', baslik: zamanBasligi(o, p), kartTamSatir: true, kartta: true, csv: false, suzgecsiz: true, hucre: (s) => <ZamanSeridi s={s} o={o} p={p} /> }
    : { anahtar: 'isler', baslik: kartBasligi, kartTamSatir: true, kartta: true, csv: false, suzgecsiz: true, hucre: (s) => <Serit s={s} o={o} /> };
}
function emirSutunlari(o: KarmaOzellikleri, p: Pencere): Sutun<KarmaSatiri>[] {
  const gun = (n: number | null | undefined): string | null => (n == null ? null : o.zaman(n).slice(0, 10));
  const durumYazi = (s: KarmaSatiri): string | null => (s.durum ? DURUM_YAZI[s.durum] ?? 'Zamanında' : null);
  const durumRozeti = (s: KarmaSatiri) => (s.durum && DURUM_TONU[s.durum] ? <Rozet ton={DURUM_TONU[s.durum]!}>{DURUM_YAZI[s.durum]}</Rozet> : <span>Zamanında</span>);
  return [
    {
      anahtar: 'emir', baslik: 'Emir', sabit: 'sol', sirala: true,
      hucre: (s) => (
        <span className="tc-pyq-ig-is">
          <b title={s.baslik}>{ortadanKisalt(s.baslik, 22)}</b>{s.alt && <small>{s.alt}</small>}
          <span className="tc-pyq-km-dar">{durumRozeti(s)}<small>{s.adet ?? '—'} adet · {s.biten ?? 0}/{s.toplam ?? 0} adım</small></span>
        </span>
      ),
      csv: (s) => s.baslik,
    },
    { anahtar: 'durum', baslik: 'Durum', sirala: true, kartRozet: true, hucre: (s) => <span className="tc-pyq-ig-is">{durumRozeti(s)}<small>{s.biten ?? 0}/{s.toplam ?? 0} adım bitti</small></span>, csv: durumYazi },
    { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', sirala: true, kartta: true, hucre: (s) => (s.adet == null ? null : String(s.adet)), csv: (s) => s.adet ?? null },
    {
      anahtar: 'termin', baslik: 'Termin', sirala: true, kirilmaz: true, kartta: true,
      hucre: (s) => <span className="tc-pyq-ig-is"><b>{gun(s.termin) ?? '—'}</b>{s.bitis != null && <small>Plan {gun(s.bitis)}</small>}</span>,
      csv: (s) => gun(s.termin),
    },
    serit(o, p, 'Adımlar (rota sırasıyla)'),
  ];
}
function tezgahSutunlari(o: KarmaOzellikleri, p: Pencere): Sutun<KarmaSatiri>[] {
  return [
    {
      anahtar: 'ad', baslik: 'Tezgâh', sabit: 'sol', sirala: true,
      hucre: (s) => <span className="tc-pyq-ig-is"><b>{s.baslik}</b>{s.alt && <small>{s.alt}</small>}<span className="tc-pyq-km-dar">{s.suan && <Rozet ton={SU_AN_TONU[s.suan]}>{SU_AN_ADI[s.suan]}</Rozet>}<small>{s.isler.length} iş</small></span></span>,
      csv: (s) => `${s.baslik}${s.alt ? ` ${s.alt}` : ''}`,
    },
    { anahtar: 'suan', baslik: 'Şu an', sirala: true, kartRozet: true, hucre: (s) => (s.suan ? <Rozet ton={SU_AN_TONU[s.suan]}>{SU_AN_ADI[s.suan]}</Rozet> : null), csv: (s) => (s.suan ? SU_AN_ADI[s.suan] : null) },
    {
      anahtar: 'yuk', baslik: '7 gün yük', hizala: 'sag', sirala: true, kartta: true,
      hucre: (s) => (s.yuk == null ? null : <span className="tc-pyq-km-yuk" data-dolu={s.yuk > 0.9 ? '' : undefined}><i ref={(el) => { el?.style.setProperty('--oran', String(Math.min(1, s.yuk ?? 0))); }} />{yuzde(s.yuk)}</span>),
      csv: (s) => (s.yuk == null ? null : yuzde(s.yuk)),
    },
    { anahtar: 'sayi', baslik: 'İş', hizala: 'sag', sirala: true, kartta: true, hucre: (s) => String(s.isler.length), csv: (s) => s.isler.length },
    serit(o, p, 'İşler (plan sırasıyla)'),
  ];
}

const gunAdi = (o: KarmaOzellikleri, t: number): string => o.zaman(t).slice(0, 5);
function zamanBasligi(o: KarmaOzellikleri, [a, b]: Pencere): string {
  return `Zaman çizelgesi (${gunAdi(o, a)} – ${gunAdi(o, b - 1)})`;
}
// Konum oranı (0-1) yalnız tasarım değişkeni olarak yazılır; satır içi stil yok.
const oran = (el: HTMLElement | null, ad: string, v: number): void => { el?.style.setProperty(ad, String(v)); };

// Zaman şeridi: satırın işleri pencere üzerinde çubuk; gün başı kalın ve tarihli, kırmızı çizgi şimdi. Pencere dışında kalan bitmemiş
// işler "‹ N" ve "N iş sonra ›" ile sayılır. Çubuğa basınca adım panosu açılır.
function ZamanSeridi({ s, o, p }: { s: KarmaSatiri; o: KarmaOzellikleri; p: Pencere }) {
  const [a, b] = p;
  const span = b - a;
  const { gorunen, once, sonra } = penceredekiler(s.isler, a, b);
  return (
    <div className="tc-pyq-km-zaman-kap">
      <div className="tc-pyq-km-zaman" role="list" aria-label={`${s.baslik} zaman çizelgesi`}>
        {cizgiler(a, b).map((t) => (
          <span key={t} className="tc-pyq-km-gun" data-gun={t % 24 === 0 ? '' : undefined} ref={(el) => { oran(el, '--x', (t - a) / span); }}>
            <small>{t % 24 === 0 ? gunAdi(o, t) : o.zaman(t).slice(-5, -3)}</small>
          </span>
        ))}
        {o.m.simdi >= a && o.m.simdi < b && <span className="tc-pyq-km-simdi" aria-hidden ref={(el) => { oran(el, '--x', (o.m.simdi - a) / span); }} />}
        {once > 0 && <span className="tc-pyq-km-tasan" data-yon="once" title={`Bu aralıktan önce ${String(once)} iş`}>‹ {once}</span>}
        {gorunen.map((x) => <Cubuk key={x.anahtar} x={x} o={o} a={a} span={span} />)}
        {gorunen.length === 0 && <span className="tc-pyq-ig-bos">{s.isler.length === 0 ? 'İş yok' : 'Bu aralıkta iş yok'}</span>}
        {sonra > 0 && <span className="tc-pyq-km-tasan" data-yon="sonra">{sonra} iş sonra ›</span>}
      </div>
    </div>
  );
}

function Cubuk({ x, o, a, span }: { x: IsSatiri; o: KarmaOzellikleri; a: number; span: number }) {
  const S = Math.max(a, x.S ?? a);
  const C = Math.min(a + span, x.C ?? a);
  const { harita } = useHazirlik();
  const ham = o.m.isler[x.isId];
  const eksik = ham !== undefined && x.asama === 'yakin' && isHazirligi(harita, ham) !== null;
  const ad = `${x.emirNo} ${String(x.adimNo)}. ${x.adimAd}${x.S !== null && x.C !== null ? ` · ${tarihSaat(o.zaman, x.S)} · ${sureYaz(x.C - x.S)}` : ''}`;
  return (
    <button type="button" role="listitem" className="tc-pyq-km-cubuk" data-asama={x.asama} data-d={x.emirDurumu} data-secili={o.secIs === x.isId ? '' : undefined} data-hz={eksik ? '' : undefined}
      title={eksik ? `${ad} · hazırlık eksik` : ad} aria-label={ad}
      ref={(el) => { oran(el, '--x', (S - a) / span); oran(el, '--w', Math.max(0, C - S) / span); }}
      onClick={() => { o.sec(x.job, x.isId); }}>
      {x.kilitli && <Simge ad="lock" boyut="k" />}
      <b>{o.tur === 'tezgah' ? ortadanKisalt(x.emirNo, 14) : `${String(x.adimNo)}. ${x.adimAd}`}</b>
      <small>{o.tur === 'tezgah' ? `${String(x.adimNo)}. ${x.adimAd}` : (x.tezgahAdi?.split(' · ')[0] ?? '')}</small>
    </button>
  );
}
