import { useMemo } from 'react';
import { Rozet, Simge, Tablo, useIzgaraListesi, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { HazirlikCipi } from './HazirlikPanosu.tsx';
import { isHazirligi, useHazirlik } from './hazirlik.ts';
import { sureYaz, type EmirDurumu, type KokpitModeli } from './kurallar.ts';
import { ASAMALAR, ASAMA_ADI, isSatirlari, tezgahSatirlari, type IsAsamasi, type IsSatiri, type KarmaSatiri, type KarmaTuru, type SeritTuru } from './is-gorunumu.ts';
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

const DURUM_TONU: Readonly<Record<EmirDurumu, RozetTonu | null>> = { gec: 'hata', risk: 'uyari', plansiz: 'pasif', iyi: null };
const DURUM_YAZI: Readonly<Record<EmirDurumu, string | null>> = { gec: 'Geç', risk: 'Riskli', plansiz: 'Plansız', iyi: null };
const ASAMA_SIMGE: Readonly<Record<IsAsamasi, 'clock' | 'list' | 'play' | 'truck' | 'check' | 'alert'>> = {
  plansiz: 'alert', sirada: 'list', yakin: 'clock', uretimde: 'play', fason: 'truck', bitti: 'check',
};
const SU_AN_TONU: Readonly<Record<SuAn, RozetTonu>> = { durus: 'hata', calisiyor: 'bilgi', bosta: 'pasif' };
// Şeritte en çok bu kadar kart; kalanı "+N iş daha" (çok tezgâh ve işte çizim hafif kalsın).
export const SERIT_KARTI = 40;
const MOD_ADI: Readonly<Record<SeritTuru, string>> = { kart: 'tablo ve kanban', zaman: 'tablo ve Gantt' };

export function KarmaGorunum(o: KarmaOzellikleri) {
  const ad = o.tur === 'tezgah' ? 'Tezgâhlar' : 'Siparişler';
  return (
    <section className="tc-pyq-bolum tc-pyq-km" aria-label={`${ad}: ${MOD_ADI[o.serit]}`} data-serit={o.serit}>
      {o.tur === 'tezgah' && o.serit === 'kart' ? <TezgahKarma o={o} /> : <Kabuk o={o} />}
    </section>
  );
}

// Henüz gelmeyen mod (Tablo · Gantt şeridi ve Siparişler sonraki dilimlerde): boş tablo ve yönlendirme.
function Kabuk({ o }: { o: KarmaOzellikleri }) {
  const sutunlar = useMemo((): Sutun<{ anahtar: string }>[] => [
    { anahtar: o.tur === 'tezgah' ? 'ad' : 'emir', baslik: o.tur === 'tezgah' ? 'Tezgâh' : 'Emir', sabit: 'sol', hucre: () => null, csv: false },
    { anahtar: 'isler', baslik: o.serit === 'zaman' ? 'Zaman çizelgesi' : 'Adımlar (rota sırasıyla)', kartTamSatir: true, csv: false, suzgecsiz: true, hucre: () => null },
  ], [o.tur, o.serit]);
  return (
    <div className="tc-pyq-km-tablo">
      <Tablo etiket={o.tur === 'tezgah' ? 'Tezgâhlar' : 'Emirler'} kip="kayit" sutunlar={sutunlar} satirlar={[]} satirAnahtari={(s) => s.anahtar}
        bosMesaj="Bu mod hazırlanıyor; şimdilik Gantt'ı kullanın." />
    </div>
  );
}

function TezgahKarma({ o }: { o: KarmaOzellikleri }) {
  const { m } = o;
  const isler = useMemo(() => isSatirlari(m, o.kartlar), [m, o.kartlar]);
  const satirlar = useMemo(() => tezgahSatirlari(m, isler), [m, isler]);
  const sutunlar = useMemo(() => tezgahSutunlari(o), [o]);
  const izgara = useIzgaraListesi({
    anahtar: `kokpit-karma-${o.tur}-${o.serit}`, sutunlar, satirlar, degerListesi: true,
    siraDegeri: { yuk: (s) => s.yuk ?? null, sayi: (s) => s.isler.length },
  });
  const say = useMemo(() => { const y = new Map<IsAsamasi, number>(); for (const s of isler) y.set(s.asama, (y.get(s.asama) ?? 0) + 1); return y; }, [isler]);
  const ust = (
    <div className="tc-pyq-ig-ust">
      <span className="tc-pyq-ig-ozet" aria-label="Aşamalar">
        {ASAMALAR.map((a) => <span key={a} data-asama={a}><Simge ad={ASAMA_SIMGE[a]} boyut="k" /><b>{say.get(a) ?? 0}</b>{ASAMA_ADI[a]}</span>)}
      </span>
    </div>
  );
  if (m.tezgahlar.length === 0 && isler.length === 0) return <p className="tc-pyq-ig-bos" role="status">Plan kurulmamış; önce planı kurun.</p>;
  return (
    <div className="tc-pyq-km-tablo">
      <Tablo etiket="Tezgâhlar" kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(s) => s.anahtar}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
        serit={(s) => (s.suan === 'durus' ? 'hata' : null)}
        arac={{ gorunum: izgara.gorunum, csv: { ad: 'kokpit-karma-tezgah', satirlar: izgara.satirlar }, sol: ust }}
        grup={{ yol: (s: KarmaSatiri) => (s.grup ? [s.grup] : []), baslik: (y: readonly string[]) => grupBasligi(satirlar.filter((x) => x.grup === y[0]), y[0] ?? '') }}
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
        <span className="tc-pyq-ig-kart-ust"><b className="tc-pyq-ig-no" title={s.emirNo}>{ortadanKisalt(s.emirNo, 16)}</b>{s.kilitli && <Simge ad="lock" boyut="k" />}</span>
        <span className="tc-pyq-ig-adim">{s.adimNo}. {s.adimAd}{s.pay && <small> · pay {s.pay}</small>}</span>
        <span className="tc-pyq-km-asama" data-asama={s.asama}><Simge ad={ASAMA_SIMGE[s.asama]} boyut="k" />{ASAMA_ADI[s.asama]}{ton && <Rozet ton={ton}>{DURUM_YAZI[s.emirDurumu]}</Rozet>}</span>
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
function tezgahSutunlari(o: KarmaOzellikleri): Sutun<KarmaSatiri>[] {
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
    { anahtar: 'isler', baslik: 'İşler (plan sırasıyla)', kartTamSatir: true, kartta: true, csv: false, suzgecsiz: true, hucre: (s) => <Serit s={s} o={o} /> },
  ];
}
