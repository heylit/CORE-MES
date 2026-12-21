import { useMemo, type ReactNode } from 'react';
import { Rozet, Simge, Tablo, useIzgaraListesi, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { kisaGecikme } from './gecikme-kuyrugu.ts';
import { sureYaz, type EmirDurumu, type KokpitModeli } from './kurallar.ts';
import type { IsSatiri } from './is-gorunumu.ts';
import {
  SIRA_ASAMALARI, SIRA_ASAMA_ADI, istasyonlar, satirAsamasi, siparisSatirlari, type Istasyon, type IstasyonIsi, type SiparisSatiri, type SiraAsamasi, type SiraBakisi,
} from './plan-sirasi-bakis.ts';
import { ortadanKisalt, type SiraliKart, type SiraSatiri } from './plan-sirasi.ts';
import { tarihSaat } from './tablo.ts';

// 4568: Plan sırasının Üretim emirleri · Kanban, Siparişler (Tablo, Kanban) ve İstasyonlar (Tablo, Kanban) bakışları. Üretim emirleri · Tablo
// PlanSirasi'nin kendi listesidir. Sıra yalnız Siparişler · Tablo'da (↑ ↓, sıra no) ve emir tablosunda değişir; kanbanlar okur, karta basmak
// emri seçer (seçim çubuğu aynı). Aşama sahadan ve plandan gelir; sürükleyerek değişmez.
export interface BakisOzellikleri {
  bakis: SiraBakisi;
  kip: 'tablo' | 'kanban';
  m: Pick<KokpitModeli, 'tezgahlar'>;
  sk: readonly SiraliKart[];
  satirlar: readonly SiraSatiri[];
  isler: readonly IsSatiri[];
  islerEmre: ReadonlyMap<string, readonly IsSatiri[]>;
  zaman: (t: number) => string;
  // Seçim (emir satırının anahtarı); yazamayan kişide null.
  secim: ReadonlySet<string>;
  secKapa: ((anahtar: string) => void) | null;
  // Siparişi planlı siparişler arasında verilen yere taşır (0 başta); sıra değişemezse null (neden üstte yazar).
  siparisTasi: ((kart: string, hedef: number) => void) | null;
  planliSiparis: number;
  // 4662: tablonun araç satırının solu (ipucu, Elle sırayı kaldır).
  aracSol?: ReactNode;
}

const DURUM_TONU: Readonly<Record<EmirDurumu, RozetTonu | null>> = { gec: 'hata', risk: 'uyari', plansiz: 'uyari', iyi: null };
const durumYazisi = (d: EmirDurumu, gecikme: number | null): string => (d === 'gec' ? (gecikme !== null && gecikme > 0 ? `${sureYaz(gecikme)} geç` : 'Geç') : d === 'risk' ? 'Riskli' : d === 'plansiz' ? 'Plansız' : 'Zamanında');
const DurumRozeti = ({ d, gecikme, hep = false }: { d: EmirDurumu; gecikme: number | null; hep?: boolean }) => {
  const ton = DURUM_TONU[d] ?? (hep ? 'tamam' : null);
  // Rozette yalnız en büyük birim ("4 gün geç"); tam süre ipucunda ve CSV'de (Plan sırası Emirler tablosuyla aynı).
  const kisa = d === 'gec' && gecikme !== null && gecikme > 0 ? kisaGecikme(gecikme) : durumYazisi(d, gecikme);
  return ton ? <span title={durumYazisi(d, gecikme)}><Rozet ton={ton} gorunum="cizgi">{kisa}</Rozet></span> : null;
};
const ASAMA_SIMGE: Readonly<Record<SiraAsamasi, 'alert' | 'list' | 'play' | 'truck' | 'check'>> = { plansiz: 'alert', sirada: 'list', uretimde: 'play', fason: 'truck', bitti: 'check' };
const AsamaCipi = ({ a }: { a: SiraAsamasi }) => <span className="tc-pyq-psb-asama" data-asama={a}><Simge ad={ASAMA_SIMGE[a]} boyut="k" />{SIRA_ASAMA_ADI[a]}</span>;

export function PlanSirasiBakis(o: BakisOzellikleri) {
  if (o.bakis === 'siparis') return o.kip === 'tablo' ? <SiparisTablosu o={o} /> : <SiparisKanbani o={o} />;
  if (o.bakis === 'istasyon') return o.kip === 'tablo' ? <IstasyonTablosu o={o} /> : <IstasyonKanbani o={o} />;
  return <EmirKanbani o={o} />;
}

// Kanban: yana kayan sütunlar; sütun başlığında ad ve sayı, kartlar sırasıyla. Boş sütun da görünür (aşamalarda akış okunsun).
interface Sutunu { anahtar: string; ad: string; alt?: string | null; asama?: SiraAsamasi; kartlar: ReactNode[] }
function Kanban({ etiket, sutunlar, bos }: { etiket: string; sutunlar: readonly Sutunu[]; bos: string }) {
  return (
    <div className="tc-pyq-psb-kanban" role="list" aria-label={etiket}>
      {sutunlar.map((s) => (
        <section key={s.anahtar} className="tc-pyq-psb-sutun" role="listitem" aria-label={`${s.ad}: ${String(s.kartlar.length)}`} data-asama={s.asama}>
          <header><b>{s.asama && <Simge ad={ASAMA_SIMGE[s.asama]} boyut="k" />}{s.ad}</b><span className="tc-pyq-psb-sayi">{s.kartlar.length}</span>{s.alt && <small>{s.alt}</small>}</header>
          <div className="tc-pyq-psb-kartlar">{s.kartlar.length > 0 ? s.kartlar : <p className="tc-pyq-psb-bos">{bos}</p>}</div>
        </section>
      ))}
    </div>
  );
}

function Kart({ secili, sec, etiket, d, children }: { secili: boolean; sec: (() => void) | null; etiket: string; d: EmirDurumu; children: ReactNode }) {
  return sec ? (
    <button type="button" className="tc-pyq-psb-kart" data-d={d} data-secili={secili ? '' : undefined} aria-pressed={secili} aria-label={`${etiket}; ${secili ? 'seçimden çıkar' : 'seç'}`} onClick={sec}>{children}</button>
  ) : <article className="tc-pyq-psb-kart" data-d={d} aria-label={etiket}>{children}</article>;
}

function EmirKanbani({ o }: { o: BakisOzellikleri }) {
  const sutunlar = useMemo((): Sutunu[] => {
    const kova = new Map<SiraAsamasi, ReactNode[]>(SIRA_ASAMALARI.map((a) => [a, []]));
    for (const s of o.satirlar) {
      if (s.emirler.length !== 1) continue;
      const e = s.emirler[0]!;
      const a = satirAsamasi(s, o.islerEmre);
      const siradaki = (o.islerEmre.get(e.id) ?? []).find((x) => x.asama !== 'bitti');
      kova.get(a)!.push(
        <Kart key={s.anahtar} secili={o.secim.has(s.anahtar)} sec={o.secKapa ? () => { o.secKapa?.(s.anahtar); } : null} etiket={`${s.sira ?? '—'}. ${s.no}`} d={s.durum}>
          <span className="tc-pyq-psb-kart-ust"><b className="tc-pyq-psb-no">{s.sira ?? '—'}</b><b className="tc-pyq-mono" title={s.no}>{s.no}</b></span>
          {DURUM_TONU[s.durum] && <span className="tc-pyq-psb-satir"><DurumRozeti d={s.durum} gecikme={s.gecikme} /></span>}
          {(s.bilgi.kod !== null || s.bilgi.ad !== null) && <span className="tc-pyq-psb-satir"><b className="tc-pyq-mono">{s.bilgi.kod ?? ''}</b><small>{s.bilgi.ad ?? ''}</small></span>}
          <span className="tc-pyq-psb-satir"><small>{s.adet === null ? '' : `${s.adet.toLocaleString('tr-TR')} adet · `}Termin {s.termin === null ? 'yok' : o.zaman(s.termin)}</small></span>
          {siradaki && <span className="tc-pyq-psb-satir"><Simge ad="cpu" boyut="k" /><small>{`${String(siradaki.adimNo)}. ${siradaki.adimAd}${siradaki.tezgahAdi ? ` · ${siradaki.tezgahAdi.split(' · ')[0] ?? ''}` : ''}`}</small></span>}
        </Kart>,
      );
    }
    return SIRA_ASAMALARI.map((a) => ({ anahtar: a, ad: SIRA_ASAMA_ADI[a], asama: a, kartlar: kova.get(a)! }));
  }, [o]);
  return <Kanban etiket="Üretim emirleri kanbanı" sutunlar={sutunlar} bos="Emir yok" />;
}

function SiparisKanbani({ o }: { o: BakisOzellikleri }) {
  const satirlar = useMemo(() => siparisSatirlari(o.sk, o.satirlar, o.islerEmre), [o.sk, o.satirlar, o.islerEmre]);
  const sutunlar = SIRA_ASAMALARI.map((a): Sutunu => ({
    anahtar: a, ad: SIRA_ASAMA_ADI[a], asama: a,
    kartlar: satirlar.filter((s) => s.asama === a).map((s) => (
      <Kart key={s.anahtar} secili={false} sec={null} etiket={`${s.sira ?? '—'}. ${s.no}`} d={s.durum}>
        <span className="tc-pyq-psb-kart-ust"><b className="tc-pyq-psb-no">{s.sira ?? '—'}</b><b className="tc-pyq-mono" title={s.no}>{s.no}</b></span>
          {DURUM_TONU[s.durum] && <span className="tc-pyq-psb-satir"><DurumRozeti d={s.durum} gecikme={s.gecikme} /></span>}
        <span className="tc-pyq-psb-satir"><small>{s.siparissiz ? 'Siparişsiz emir' : s.musteri ?? ''}</small></span>
        <span className="tc-pyq-psb-satir"><small>{`${String(s.emirSayisi)} emir · ${s.adet.toLocaleString('tr-TR')} adet · Termin ${s.termin === null ? 'yok' : o.zaman(s.termin)}`}</small></span>
      </Kart>
    )),
  }));
  return <Kanban etiket="Siparişler kanbanı" sutunlar={sutunlar} bos="Sipariş yok" />;
}

function SiparisTablosu({ o }: { o: BakisOzellikleri }) {
  const satirlar = useMemo(() => siparisSatirlari(o.sk, o.satirlar, o.islerEmre), [o.sk, o.satirlar, o.islerEmre]);
  const planli = satirlar.filter((s) => s.sira !== null);
  const sutunlar: Sutun<SiparisSatiri>[] = [
    { anahtar: 'siparis', baslik: 'Sıra ve sipariş', sirala: true, csv: (s) => `${s.sira ?? '-'} ${s.no}`, hucre: (s) => (
      <span className="tc-pyq-ps-emir">
        <span className="tc-pyq-ps-no">{s.sira ?? '—'}{s.elle && s.sira !== null && <span className="tc-pyq-ps-elle" title="Elle sırada: termin ve öncelikten önce gelir"><Simge ad="pin" boyut="k" /></span>}</span>
        <span className="tc-pyq-ps-ad"><b className="tc-pyq-mono" title={s.no}>{ortadanKisalt(s.no)}</b><small>{s.siparissiz ? 'Siparişsiz emir' : s.musteri ?? ''}</small></span>
      </span>
    ) },
    { anahtar: 'emir', baslik: 'Emir', hizala: 'sag', sirala: true, kartta: true, csv: (s) => s.emirSayisi, hucre: (s) => String(s.emirSayisi) },
    { anahtar: 'adet', baslik: 'Adet', hizala: 'sag', sirala: true, kartta: true, csv: (s) => s.adet, hucre: (s) => s.adet.toLocaleString('tr-TR') },
    { anahtar: 'termin', baslik: 'Termin', sirala: true, kirilmaz: true, kartta: true, csv: (s) => (s.termin === null ? '' : o.zaman(s.termin)), hucre: (s) => (s.termin === null ? 'yok' : o.zaman(s.termin)) },
    { anahtar: 'durum', baslik: 'Durum', sirala: true, kartRozet: true, csv: (s) => durumYazisi(s.durum, s.gecikme), hucre: (s) => <DurumRozeti d={s.durum} gecikme={s.gecikme} hep /> },
    { anahtar: 'bitis', baslik: 'Plan bitiş', sirala: true, kirilmaz: true, kartta: true, csv: (s) => (s.bitis === null ? '' : o.zaman(s.bitis)), hucre: (s) => (s.bitis === null ? '—' : o.zaman(s.bitis)) },
    { anahtar: 'asama', baslik: 'Aşama', sirala: true, kartta: true, csv: (s) => SIRA_ASAMA_ADI[s.asama], hucre: (s) => <AsamaCipi a={s.asama} /> },
    { anahtar: 'oklar', baslik: '', csv: false, sabit: 'sag', hucre: (s) => {
      if (!o.siparisTasi || s.sira === null) return <span aria-hidden="true" />;
      const i = planli.indexOf(s);
      return (
        <span className="tc-pyq-ps-oklar">
          <button type="button" className="tc-pyq-simge-dugme" aria-label={`${s.no} bir sıra yukarı`} disabled={i <= 0} onClick={() => { o.siparisTasi?.(s.kart, i - 1); }}><Simge ad="up" boyut="k" /></button>
          <button type="button" className="tc-pyq-simge-dugme" aria-label={`${s.no} bir sıra aşağı`} disabled={i >= planli.length - 1} onClick={() => { o.siparisTasi?.(s.kart, i + 1); }}><Simge ad="down" boyut="k" /></button>
        </span>
      );
    } },
  ];
  const izgara = useIzgaraListesi({
    anahtar: 'kokpit-plan-sirasi-siparis', sutunlar, satirlar, degerListesi: true,
    siraDegeri: { siparis: (s) => (s.sira === null ? null : Number(s.sira)), emir: (s) => s.emirSayisi, adet: (s) => s.adet, termin: (s) => s.termin, bitis: (s) => s.bitis, asama: (s) => SIRA_ASAMALARI.indexOf(s.asama) },
  });
  return (
    <div className="tc-pyq-ps-liste tc-pyq-psb-tablo">
      <Tablo etiket="Plan sırası: siparişler" kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(s) => s.anahtar}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
        arac={{ gorunum: izgara.gorunum, csv: { ad: 'kokpit-plan-sirasi-siparis', satirlar: izgara.satirlar }, sol: o.aracSol }}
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

const isKarti = (x: IstasyonIsi, o: BakisOzellikleri, makineYaz: boolean) => (
  <Kart key={x.anahtar} secili={false} sec={null} etiket={`${x.kuyruk === null ? '' : `${String(x.kuyruk)}. `}${x.emirNo} ${String(x.adimNo)}. adım ${x.adimAd}`} d={x.emirDurumu}>
    <span className="tc-pyq-psb-kart-ust"><b className="tc-pyq-psb-no">{x.kuyruk ?? '—'}</b><b className="tc-pyq-mono" title={x.emirNo}>{x.emirNo}</b></span>
    {DURUM_TONU[x.emirDurumu] && <span className="tc-pyq-psb-satir"><DurumRozeti d={x.emirDurumu} gecikme={null} /></span>}
    <span className="tc-pyq-psb-satir"><small>{`${String(x.adimNo)}. ${x.adimAd}${x.pay ? ` · pay ${x.pay}` : ''}`}</small>{x.kilitli && <Simge ad="lock" boyut="k" />}</span>
    <span className="tc-pyq-psb-satir">
      {x.asama === 'uretimde' && <AsamaCipi a="uretimde" />}
      <small>{[makineYaz && x.tezgahAdi ? x.tezgahAdi.split(' · ')[0] : null, x.S === null ? null : tarihSaat(o.zaman, x.S), x.S !== null && x.C !== null ? sureYaz(x.C - x.S) : null].filter(Boolean).join(' · ')}</small>
    </span>
  </Kart>
);

function IstasyonKanbani({ o }: { o: BakisOzellikleri }) {
  const l = useMemo(() => istasyonlar(o.m, o.isler), [o.m, o.isler]);
  const sutunlar = l.map((s: Istasyon): Sutunu => ({ anahtar: s.anahtar, ad: s.ad, alt: s.alt, kartlar: s.isler.map((x) => isKarti(x, o, s.tezgahSayisi !== 1)) }));
  if (sutunlar.length === 0) return <p className="tc-pyq-psb-bos" role="status">Yapılacak iş yok.</p>;
  return <Kanban etiket="İstasyon kuyrukları" sutunlar={sutunlar} bos="İş yok" />;
}

function IstasyonTablosu({ o }: { o: BakisOzellikleri }) {
  const l = useMemo(() => istasyonlar(o.m, o.isler), [o.m, o.isler]);
  const satirlar = useMemo(() => l.flatMap((s) => s.isler), [l]);
  const adlar = useMemo(() => new Map(l.map((s) => [s.anahtar, s])), [l]);
  const sutunlar: Sutun<IstasyonIsi>[] = [
    { anahtar: 'kuyruk', baslik: 'Kuyruk', sirala: true, hizala: 'sag', csv: (x) => x.kuyruk ?? '', hucre: (x) => <b className="tc-pyq-mono">{x.kuyruk ?? '—'}</b> },
    { anahtar: 'emir', baslik: 'Emir', sirala: true, csv: (x) => x.emirNo, hucre: (x) => (
      <span className="tc-pyq-ps-ad"><b className="tc-pyq-mono" title={x.emirNo}>{ortadanKisalt(x.emirNo)}</b><small>{x.urun}</small></span>
    ) },
    { anahtar: 'adim', baslik: 'Adım', sirala: true, kartta: true, csv: (x) => `${String(x.adimNo)}. ${x.adimAd}`, hucre: (x) => `${String(x.adimNo)}. ${x.adimAd}${x.pay ? ` · pay ${x.pay}` : ''}` },
    { anahtar: 'makine', baslik: 'Makine / kişi', sirala: true, kartta: true, csv: (x) => x.tezgahAdi ?? '', hucre: (x) => x.tezgahAdi?.split(' · ')[0] ?? null },
    { anahtar: 'bas', baslik: 'Başlangıç', sirala: true, kirilmaz: true, kartta: true, csv: (x) => (x.S === null ? '' : o.zaman(x.S)), hucre: (x) => (x.S === null ? '—' : o.zaman(x.S)) },
    { anahtar: 'bit', baslik: 'Bitiş', sirala: true, kirilmaz: true, kartta: true, csv: (x) => (x.C === null ? '' : o.zaman(x.C)), hucre: (x) => (x.C === null ? '—' : o.zaman(x.C)) },
    { anahtar: 'durum', baslik: 'Durum', sirala: true, kartRozet: true, csv: (x) => durumYazisi(x.emirDurumu, null), hucre: (x) => (
      <span className="tc-pyq-psb-durum">{x.asama === 'uretimde' && <AsamaCipi a="uretimde" />}<DurumRozeti d={x.emirDurumu} gecikme={null} hep /></span>
    ) },
  ];
  const izgara = useIzgaraListesi({
    anahtar: 'kokpit-plan-sirasi-istasyon', sutunlar, satirlar, degerListesi: true,
    siraDegeri: { kuyruk: (x) => x.kuyruk, bas: (x) => x.S, bit: (x) => x.C },
  });
  if (satirlar.length === 0) return <p className="tc-pyq-psb-bos" role="status">Yapılacak iş yok.</p>;
  return (
    <div className="tc-pyq-ps-liste tc-pyq-psb-tablo">
      <Tablo etiket="Plan sırası: istasyonlar" kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(x) => x.anahtar}
        siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir} izgara={izgara.izgara}
        arac={{ gorunum: izgara.gorunum, csv: { ad: 'kokpit-plan-sirasi-istasyon', satirlar: izgara.satirlar }, sol: o.aracSol }}
        grup={{
          yol: (x) => [x.istasyon],
          baslik: (y) => { const s = adlar.get(y[0] ?? ''); return <span className="tc-pyq-ig-grup-bas"><b>{s?.ad ?? y[0]}</b>{s?.alt && <small>{s.alt}</small>}</span>; },
        }}
        bosMesaj="Sütun süzgeciyle eşleşen iş yok" />
    </div>
  );
}
