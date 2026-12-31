import { useState } from 'react';
import type { KmAqlAyari, KmBalonGrubu, KmNumuneKurali } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { Dugme, IsaretKutusu, Simge } from '../../../ortak/arayuz/index.ts';
import { AQL_DEGERLERI, aqlMetni, aqlPlani, SEVIYELER, SIKI, YUZDE_YUZ } from '../yeni/aql.ts';
import {
  nGerekir, olceniOku, olceniYaz, OLCENLER, olcuSecimi, olcuYaz, SABLONLAR, tekTekOlculer, VARSAYILAN_AQL, yeniKural, zamanYaz, ZAMANLAR, type Olcen, type SecilenOlcu, type Zaman,
} from './numune-plani.ts';

type ListeYazici = (f: (kurallar: readonly KmNumuneKurali[]) => KmNumuneKurali[]) => void;
interface SatirOzellikleri {
  k: KmNumuneKurali; sira: number; gruplar: readonly KmBalonGrubu[]; olculer: readonly SecilenOlcu[] | undefined; sabit: boolean; lot?: number | undefined;
  yaz: (k: KmNumuneKurali) => void; sil: () => void;
}

// `olculer` verilirse ölçüler tek tek de seçilir.
function OlcuKapsami({ k, sira, gruplar, olculer, yaz }: Pick<SatirOzellikleri, 'k' | 'sira' | 'gruplar' | 'olculer' | 'yaz'>) {
  const olcu = olcuSecimi(k.balonlar, gruplar);
  const ad = olculer === undefined ? 'balonlar' : 'ölçüler';
  return (
    <select className="km-np-secim" aria-label={`${String(sira)}. kural ölçüler`} value={olcu}
      onChange={(e) => { yaz({ ...k, balonlar: e.target.value === 'secili' ? tekTekOlculer(k.balonlar, olculer ?? []) : olcuYaz(e.target.value, k.balonlar, gruplar) }); }}>
      <option value="hepsi">{`Tüm ${ad}`}</option>
      <option value="kritik">{`Kritik ${ad}`}</option>
      {gruplar.map((g) => <option key={g.id} value={`g${String(g.id)}`} disabled={g.balonlar.length === 0}>{`Grup ${g.ad} (${String(g.balonlar.length)})`}</option>)}
      {olculer !== undefined ? <option value="secili">{olcu === 'secili' ? `Seçilen ${String(k.balonlar.length)} ölçü` : 'Ölçüleri tek tek seç'}</option>
        : olcu === 'secili' && Array.isArray(k.balonlar) ? <option value="secili">{`Balon ${k.balonlar.join(', ')}`}</option> : null}
    </select>
  );
}
function OlcuSecici({ k, sira, olculer, yaz }: Pick<SatirOzellikleri, 'k' | 'sira' | 'olculer' | 'yaz'>) {
  if (olculer === undefined || !Array.isArray(k.balonlar)) return null;
  const secili = k.balonlar, yok = secili.filter((no) => !olculer.some((o) => o.no === no));
  const isaretle = (no: number, ac: boolean) => { yaz({ ...k, balonlar: ac ? [...secili, no].sort((a, b) => a - b) : secili.filter((x) => x !== no) }); };
  return (
    <fieldset className="km-np-olculer">
      <legend>{`${String(sira)}. kuralın ölçüleri`}</legend>
      {olculer.map((o) => <IsaretKutusu key={o.no} etiket={`${String(o.no)} · ${o.metin}${o.kritik ? ' · kritik' : ''}`} checked={secili.includes(o.no)} onChange={(e) => { isaretle(o.no, e.target.checked); }} />)}
      {yok.map((no) => <IsaretKutusu key={no} etiket={`${String(no)} · resimde yok`} checked onChange={() => { isaretle(no, false); }} />)}
    </fieldset>
  );
}

function KuralSatiri({ k, sira, gruplar, olculer, zamanlar, yaz, sil }: Omit<SatirOzellikleri, 'sabit'> & { zamanlar: typeof ZAMANLAR }) {
  const yanlisKapi = k.kapi === true && k.ne !== 'ilk';
  return (
    <li className="km-np-kural" data-hata={yanlisKapi ? '' : undefined}>
      <div className="km-np-satir">
        <select className="km-np-secim" aria-label={`${String(sira)}. kural ne zaman`} value={k.ne} onChange={(e) => { yaz(zamanYaz(k, e.target.value as Zaman)); }}>
          {zamanlar.map((z) => <option key={z.ne} value={z.ne}>{z.ad}</option>)}
        </select>
        {nGerekir(k.ne) ? (
          <input className="km-np-n" type="number" inputMode="numeric" min={1} aria-label={k.ne === 'sure' ? 'Dakika' : 'Parça sayısı'} value={k.n ?? ''}
            onChange={(e) => { const n = Number.parseInt(e.target.value, 10); yaz({ ...k, n: Number.isNaN(n) ? 0 : n }); }} />
        ) : null}
        <button type="button" className="km-np-sil" aria-label={`${String(sira)}. kuralı sil`} onClick={sil}><Simge ad="trash" boyut="k" /></button>
      </div>
      <div className="km-np-satir km-np-kim">
        <select className="km-np-secim" aria-label={`${String(sira)}. kural kim ölçer`} value={olceniOku(k.kim)} onChange={(e) => { yaz({ ...k, kim: olceniYaz(e.target.value as Olcen) }); }}>
          {OLCENLER.map((o) => <option key={o.deger} value={o.deger}>{o.ad}</option>)}
        </select>
        <OlcuKapsami k={k} sira={sira} gruplar={gruplar} olculer={olculer} yaz={yaz} />
      </div>
      <OlcuSecici k={k} sira={sira} olculer={olculer} yaz={yaz} />
      {k.ne === 'ilk' || yanlisKapi ? (
        <IsaretKutusu etiket="Kalite kararına kadar sayım kilitli (kapı)" checked={k.kapi === true} onChange={(e) => { yaz({ ...k, kapi: e.target.checked }); }} />
      ) : null}
      {yanlisKapi ? <p className="km-np-uyari" role="alert"><Simge ad="alert" boyut="k" />Kapı yalnız ilk parça kuralında olur; kaydetmeden önce kaldırın.</p> : null}
    </li>
  );
}

// Kritik sınıfın yüzde yüzü ölçülür; öteki ölçülerde tablo numunesi lotu aşmaz.
const lotYazisi = (lot: number, normal: number | null, siki: number | null): string => {
  const n = Math.min(lot, normal ?? lot), s = Math.min(lot, siki ?? lot);
  return `${String(lot)} parçalık lotta ${n === lot ? 'her parça' : `${String(n)} parça`} ölçülür${s === n ? '' : `; sıkılaştırılmış muayenede ${s === lot ? 'her parça' : `${String(s)} parça`}`}.`;
};

// 4367: AQL lot kuralı. Seviye ve sınıf AQL'leri; örnek lotta normal ve sıkılaştırılmış numune (ISO 2859-1, uygulamanın tablosu).
// Kalite istasyonunun lot planı ve kararı bu kuraldan; sıkılık her hesapta lot geçmişinden yeniden bulunur.
function AqlKurali({ k, sira, gruplar, olculer, sabit, lot: verilenLot, yaz, sil }: SatirOzellikleri) {
  const a: KmAqlAyari = k.aql ?? VARSAYILAN_AQL;
  const [ornekLot, lotYaz] = useState(500);
  const lot = verilenLot ?? ornekLot;
  const sec = (alan: 'kr' | 'mj' | 'mn', etiket: string, yuzde: boolean) => (
    <label className="km-np-aql-alan"><span>{etiket}</span>
      <select className="km-np-secim" aria-label={`${String(sira)}. kural ${etiket} AQL`} value={a[alan]} onChange={(e) => { yaz({ ...k, aql: { ...a, [alan]: e.target.value as KmAqlAyari['kr'] } }); }}>
        {[...(yuzde ? [YUZDE_YUZ] : []), ...AQL_DEGERLERI].map((x) => <option key={x} value={x}>{aqlMetni(x)}</option>)}
      </select>
    </label>
  );
  const numune = (siddet: string): number | null => {
    const n = [a.mj, a.mn].map((x) => aqlPlani(lot, a.seviye, x, siddet)).filter((p) => p !== null && p.yuzde100 !== true).map((p) => p!.n);
    return n.length ? Math.max(...n) : lot >= 2 ? lot : null;
  };
  const nN = numune('Normal'), nS = numune(SIKI);
  return (
    <li className="km-np-kural km-np-aql">
      <div className="km-np-satir">
        {!sabit && <label className="km-np-aql-alan"><span>Kural</span>
          <select className="km-np-secim" aria-label={`${String(sira)}. kural ne zaman`} value={k.ne} onChange={(e) => { yaz(zamanYaz(k, e.target.value as Zaman)); }}>
            {ZAMANLAR.map((z) => <option key={z.ne} value={z.ne}>{z.ad}</option>)}
          </select>
        </label>}
        <label className="km-np-aql-alan"><span>Seviye</span>
          <select className="km-np-secim" aria-label={`${String(sira)}. kural muayene seviyesi`} value={a.seviye} onChange={(e) => { yaz({ ...k, aql: { ...a, seviye: e.target.value as KmAqlAyari['seviye'] } }); }}>
            {SEVIYELER.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
        {!sabit && <button type="button" className="km-np-sil km-np-aql-sil" aria-label={`${String(sira)}. kuralı sil`} onClick={sil}><Simge ad="trash" boyut="k" /></button>}
      </div>
      <div className="km-np-satir">{sec('kr', 'Kritik', true)}{sec('mj', 'Majör', false)}{sec('mn', 'Minör', false)}</div>
      {olculer !== undefined && <div className="km-np-satir"><label className="km-np-aql-alan"><span>Ölçüler</span><OlcuKapsami k={k} sira={sira} gruplar={gruplar} olculer={olculer} yaz={yaz} /></label></div>}
      <OlcuSecici k={k} sira={sira} olculer={olculer} yaz={yaz} />
      <div className="km-np-satir km-np-aql-ornek" role="status">
        {verilenLot === undefined && <label className="km-np-aql-alan"><span>Örnek lot</span>
          <input className="km-np-n" type="number" inputMode="numeric" min={2} aria-label="Örnek lot adedi" value={lot} onChange={(e) => { const n = Number.parseInt(e.target.value, 10); lotYaz(Number.isNaN(n) ? 0 : n); }} />
        </label>}
        <span>{verilenLot !== undefined ? lotYazisi(lot, nN, nS) : nN === null ? 'Lot en az 2 parça olmalı.' : `Normal ${String(nN)} numune · Sıkılaştırılmış ${String(nS ?? nN)} numune`}</span>
      </div>
      <p className="km-st-soluk km-np-aql-not"><Simge ad="help" boyut="k" /><span>Kalite istasyonu lot numunesini ve kabul sayısını bu kuraldan alır; kalite adımında plan süresi numune başına hesaplanır. Sıkılık lot geçmişinden gelir.</span></p>
    </li>
  );
}

// Kural satırları. `tur` adımın türüdür: kalite adımında yalnız lot kuralı, üretim adımında yalnız üretirken ölçme kuralları yazılır; verilmezse hepsi.
// `lot`: numunesi yazılacak gerçek lotun adedi; verilmezse örnek lot sorulur.
export function KuralListesi({ kurallar, gruplar, olculer, tur, lot, yaz }: {
  kurallar: readonly KmNumuneKurali[]; gruplar: readonly KmBalonGrubu[]; olculer?: readonly SecilenOlcu[]; tur?: 'uretim' | 'kalite'; lot?: number; yaz: ListeYazici;
}) {
  const gorunen = kurallar.filter((k) => tur === undefined || (k.ne === 'aql') === (tur === 'kalite'));
  const zamanlar = tur === undefined ? ZAMANLAR : ZAMANLAR.filter((z) => z.ne !== 'aql');
  return (
    <ol className="km-np-kurallar">
      {gorunen.map((k, i) => {
        const ortak = {
          k, sira: i + 1, gruplar, olculer, yaz: (y: KmNumuneKurali) => { yaz((t) => t.map((x) => (x.kimlik === k.kimlik ? y : x))); }, sil: () => { yaz((t) => t.filter((x) => x.kimlik !== k.kimlik)); },
        };
        return k.ne === 'aql' ? <AqlKurali key={k.kimlik} {...ortak} sabit={tur === 'kalite'} lot={lot} /> : <KuralSatiri key={k.kimlik} {...ortak} zamanlar={zamanlar} />;
      })}
    </ol>
  );
}
export function KuralAraclari({ yaz }: { yaz: ListeYazici }) {
  return (
    <div className="km-np-araclar">
      <Dugme tur="ikincil" simge="plus" onClick={() => { yaz((t) => [...t, yeniKural()]); }}>Kural ekle</Dugme>
      <select className="km-np-secim" aria-label="Şablon uygula" value="" onChange={(e) => { const s = SABLONLAR.find((x) => x.anahtar === e.target.value); if (s) yaz(() => s.kurallar()); }}>
        <option value="">Şablon…</option>
        {SABLONLAR.map((s) => <option key={s.anahtar} value={s.anahtar}>{s.ad}</option>)}
      </select>
    </div>
  );
}
