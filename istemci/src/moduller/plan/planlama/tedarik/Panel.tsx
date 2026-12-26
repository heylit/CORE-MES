import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import { KOKPITTE_GOSTER_NOTU, kokpitteGoster } from '../kokpitte.ts';
import { fasonTutari, isTanimlari, planIsleri, takvimKur } from '../maliyet/kurallar.ts';
import { yazici } from '../maliyet/ortak.tsx';
import { fasonKararKaldirYaz } from '../maliyet/yazmalar.ts';
import { kovaBasi, tedarikTerminiSatirlari, tedarikciAdi, tlYaz } from '../malzeme/kurallar.ts';
import { gerekenGun, talepEdilebilir, type MalzemeListeSatiri } from '../malzeme/liste.ts';
import type { MalzemeDurumu } from '../malzeme/plan-kancasi.ts';
import { VERILEN_OKUNAMADI } from '../malzeme/kalan.ts';
import { TerminGirdisi } from '../malzeme/TedarikTermini.tsx';
import { gunlukTuketim } from '../malzeme/toplu-talep.ts';
import { Bilgi, Uyari } from '../ortak/sayfa/Sayfa.tsx';
import { FasonGunuFormu } from '../satis/FasonGunuFormu.tsx';
import { fasonGunYazisi, type FasonGunu } from '../satis/nedenler.ts';
import { gunYaz } from '../siparis/kurallar.ts';
import type { TedarikVerisi } from './kanca.ts';
import { fasonKararlari, miktarYaz, sonGelisGunu, type TedarikKaydi } from './kurallar.ts';

const ESIK = 1e-9;
const GUN = 24;

// Neden bu durumda: panelin tek cümlelik açıklaması.
export function malzemeNedeni(v: Pick<TedarikVerisi, 'D' | 'emirNo'>, m: MalzemeListeSatiri): string {
  const g = (t: number | null): string => (t === null ? '—' : gunYaz(v.D, t));
  const basla = (j: string | undefined, t: number | null): string => `${j === undefined ? 'İlk iş' : v.emirNo(j)} ${g(t)} başlıyor`;
  // Eksik malzemede söz edilen iş, stoğun yetmediği ilk iştir; ötekilerde malzemeyi ilk kullanan iş.
  const acik = m.alimlar.filter((r) => r.src === null).sort((a, b) => (a.gerekli ?? Infinity) - (b.gerekli ?? Infinity))[0];
  const eksik = `${basla(acik?.isler[0], acik?.gerekli ?? m.ilkIhtiyac)}, stok yetmiyor.`; const ilk = basla(m.isler[0], m.ilkIhtiyac);
  switch (m.durum) {
    case 'gecti': return `${eksik} Siparişi geciktirmemek için en geç ${g(m.enGecSiparis)} satın alınmalıydı.`;
    case 'verilmeli': return `${eksik} Siparişi geciktirmemek için en geç ${g(m.enGecSiparis)} satın alınmalı.`;
    case 'eksik': return m.alimlar.some((r) => r.src !== null && r.durum === 'geciktirir') ? `${ilk}. Verilen satın alma siparişi ${g(m.ilkGelis)} geliyor, iş bekler.` : `${eksik} Tedarik süresi tanımlı olmadığı için en geç satın alma günü hesaplanamıyor.`;
    case 'terminsiz': return `${ilk}. Tedarikçinin geliş günü girilmedi; plan malzemeyi o gün gelmiş sayıyor.`;
    case 'geliyor': return `${ilk}. Verilen satın alma siparişi ${g(m.ilkGelis)} geliyor ve işi karşılıyor.`;
    case 'stokta': return `${ilk}. Stok yetiyor.`;
  }
}

function MalzemeAyrintisi({ m, d, v, o }: { m: MalzemeListeSatiri; d: MalzemeDurumu; v: TedarikVerisi; o: PlanlamaEkranOzellikleri }) {
  const { D, simdi, talepler } = v; const g = (t: number | null): string => (t === null ? '—' : gunYaz(D, t)); const q = (n: number): string => miktarYaz(d, n, m.kod); const farkliBirim = v.dusulemeyen.get(m.kod); const stok = d.stok(m.kod); const yolda = stok === null ? 0 : d.yolda(m.kod);
  const kart = d.k.malzemeler.find((x) => x.kod === m.kod); const fiyat = kart?.birimFiyat; const talep = talepler?.get(m.kod) ?? 0; const acik = m.alimlar.filter((r) => r.src !== null);
  const kartTedarikcisi = typeof kart?.tedarikci === 'string' && kart.tedarikci !== '' ? kart.tedarikci : null; const ted = m.tedarikci ?? kartTedarikcisi;
  const gunler = useMemo(() => {
    const bas = kovaBasi(d.taban, 'gun', simdi);
    return [...(gunlukTuketim({ satirlar: d.plan.satirlar.filter((s) => s.kod === m.kod), taban: d.taban, simdi, bas, bit: bas + 13 * GUN, stok: d.stok, talep: () => talep }).satirlar[0]?.gunler ?? [])].sort(([a], [b]) => a - b);
  }, [d, m.kod, simdi, talep]);
  // Plana girmemiş açık emirleri de sayan sunucu hesabı; eksikten büyükse yazar, yetki ya da uç yoksa satır çizilmez. Açık talebi düşmez.
  const mrp = useQuery({ queryKey: ['plan', 'mrp-ihtiyaci'], queryFn: () => api.get<MrpIhtiyaciCevabi>('/plan/mrp-ihtiyaci'), retry: false, staleTime: 60_000 });
  const net = mrp.data?.satirlar.find((r) => String(r.malzeme.id) === m.kod)?.net ?? null; const tum = net === null ? null : net - talep;
  const termin = talepEdilebilir(m.kod) ? tedarikTerminiSatirlari(D, m.alimlar)[0] ?? null : null;
  const terminYazisi = termin?.termin == null ? 'girilmemiş' : `${termin.termin.slice(8, 10)}.${termin.termin.slice(5, 7)}`;
  return (
    <>
      <p>{malzemeNedeni(v, m)}</p>
      <Bilgi l={[
        ['İlk gerektiği gün', g(m.ilkIhtiyac)], ...(m.eksik > ESIK ? [['Stoğun yetmediği gün', g(gerekenGun(m))] as const] : []),
        ...(m.enGecSiparis === null ? [] : [['En geç satın alma günü', g(m.enGecSiparis)] as const]),
        ['Eksik', m.eksik > ESIK ? q(Math.ceil(m.eksik)) : 'yok'], ...(talep > ESIK ? [['Açık talep', q(talep)] as const] : []), ...(farkliBirim === undefined ? [] : [['Birimi farklı açık talep', `${farkliBirim}, eksikten düşülmedi`] as const]), ['Yolda', m.gelen > ESIK ? q(m.gelen) : 'yok'], ['Stokta', stok === null ? 'bilinmiyor' : q(Math.max(0, stok - yolda))], ...(yolda > ESIK ? [['Kabulde ya da fasonda', q(yolda)] as const] : []),
        ['Tedarikçi', ted === null ? '—' : tedarikciAdi(D, ted)],
        ...(o.yetki.maliyetOku && m.eksik > ESIK ? [['Eksiğin tutarı', typeof fiyat === 'number' ? tlYaz(fiyat * Math.ceil(m.eksik)) : 'Fiyat eksik'] as const] : []),
        ...(tum === null || tum <= m.eksik + ESIK ? [] : [['Plana girmemiş işler ve emniyet stoğu dahil eksik', q(tum)] as const]),
        ...(termin !== null && !o.yetki.planYaz ? [['Tedarikçinin geliş günü', terminYazisi] as const] : []),
      ]} />
      {termin !== null && o.yetki.planYaz && (
        <label className="tc-ypt-termin"><span>Tedarikçinin geliş günü</span>
          <TerminGirdisi key={`${termin.kod}|${String(termin.surum ?? 0)}|${termin.termin ?? ''}`} x={termin} kod={d.kod(m.kod)} yenile={o.yenile} />
          <small>Satın Alma'daki günle aynı kayıttır; malzemenin bütün alımları için geçerlidir.</small>
        </label>
      )}
      {acik.length > 0 && (
        <details className="tc-ypt-bolum" open><summary>Verilen satın alma siparişleri ({acik.length})</summary>
          <ul>{acik.map((r) => <li key={String(r.src)}><b>{r.no ?? '—'}</b><span>{q(r.miktar)}</span><small>{[r.tedarikci === null ? '' : tedarikciAdi(D, r.tedarikci), r.etkin === null ? 'geliş günü yok' : `${g(r.etkin)} geliyor`].filter(Boolean).join(', ')}</small></li>)}</ul>
        </details>
      )}
      {gunler.length > 0 && (
        <details className="tc-ypt-bolum"><summary>Gün gün ihtiyaç</summary>
          <ul>{gunler.map(([t, h]) => <li key={t} data-ton={h.eksik > ESIK ? 'hata' : undefined}><b>{g(t)}</b><span>{q(h.tuketim)}</span>{h.eksik > ESIK && <small>{q(h.eksik)} eksik</small>}</li>)}</ul>
        </details>
      )}
    </>
  );
}

function FasonAyrintisi({ x, v, o }: { x: FasonGunu; v: TedarikVerisi; o: PlanlamaEkranOzellikleri }) {
  const { D, c } = v; const f = x.f; const g = (t: number | null): string => (t === null ? '—' : gunYaz(D, t)); const para = o.yetki.maliyetOku;
  const tutar = useMemo(() => {
    const is = para ? planIsleri(c).find((r) => r.id === f.id) : undefined;
    return is === undefined ? null : fasonTutari(D, is, isTanimlari(c, takvimKur(c)).get(f.id));
  }, [para, D, c, f]);
  const karar = fasonKararlari(D).find((k) => k.id === f.id); const { komut } = o;
  return (
    <>
      {komut !== null && <FasonGunuFormu key={`${f.id}:${String(f.T)}`} x={x} D={D} komut={komut} ad="" emirNo={v.emirNo(f.r.job)} />}
      <Bilgi l={[
        [x.gitti ? 'Gitti' : 'Gidiş', x.gitti ? 'parça fasonda' : g(f.r.S)], ['Gelmesi gereken gün', g(sonGelisGunu(f.ger))],
        ...(f.enGec === null ? [] : [['Siparişi geciktirmeden en geç', g(sonGelisGunu(f.enGec))] as const]), ['Planın varsaydığı geliş', g(f.r.C)],
        ...(komut === null ? [['Fasondan geliş günü', fasonGunYazisi(D, x)] as const] : []), ...(para ? [['Fason tutarı', tutar === null ? 'Fiyat eksik' : tlYaz(tutar)] as const] : []),
        ...(karar === undefined ? [] : [['Müdür kararı', `${karar.disarida ? 'fasona verilsin' : 'içeride yapılsın'}${karar.kim === '' ? '' : `, ${karar.kim}`}`] as const]),
      ]} />
      {karar !== undefined && komut !== null && <div className="tc-yp-eylemler"><Dugme onClick={() => { fasonKararKaldirYaz(yazici(komut), f.id); }}>Müdür kararını kaldır</Dugme></div>}
    </>
  );
}

export function TedarikPaneli({ x, v, o, talepAc, talepBekler }: { x: TedarikKaydi; v: TedarikVerisi; o: PlanlamaEkranOzellikleri; talepAc: ((l: readonly TedarikKaydi[]) => void) | null; talepBekler: boolean }) {
  return (
    <>
      <p className="tc-yps-durum" data-ton={x.ton}>{x.durum}</p>
      <p className="tc-yp-soluk">{x.alt}{x.alt === '' ? '' : '. '}{x.ayrinti}.</p>
      {x.m !== undefined && v.d?.k.kalan === null && <Uyari yenile={o.yenile}>{VERILEN_OKUNAMADI}</Uyari>}
      {x.eylem === 'talep' && talepAc !== null && <div className="tc-yp-eylemler"><Dugme tur="birincil" simge="plus" disabled={talepBekler} onClick={() => { talepAc([x]); }}>Satın alma talebi aç</Dugme></div>}
      {x.m !== undefined && v.d !== null && <MalzemeAyrintisi m={x.m} d={v.d} v={v} o={o} />}
      {x.f !== undefined && <FasonAyrintisi x={x.f} v={v} o={o} />}
      <details className="tc-ypt-bolum" open={x.isler.length < 6}><summary>Bekleyen iş emirleri ({x.isler.length})</summary>
        <ul>{x.isler.map((j) => <li key={j}><b>{v.emirNo(j)}</b><Dugme title={KOKPITTE_GOSTER_NOTU} aria-label={`${v.emirNo(j)} Kokpit'te aç`} onClick={() => { kokpitteGoster(o, j); }}>Kokpit'te aç</Dugme></li>)}</ul>
      </details>
    </>
  );
}
