import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { AdimMatrisiCevabi, HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { DurumKutusu, Girdi, IsaretKutusu, Simge } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { adimMaddesi, tekHucre, type Kalem, type MatrisEmri } from './adim-matrisi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { MADDE } from './hazirlik-bilgisi.ts';
import { BOS_LISTE_SUZGECI, adimEksikSayisi, adimGerekliler, gerekliMi, listeGruplari, listeSayimi, listeSutunlari, sayimMetni, type ListeSuzgeci } from './hazirlik-listesi.ts';
import './adim-matrisi.css';
import './hazirlik-listesi.css';

// 4292: Hazırlık listesi. Açık adımların hazırlık maddeleri tek tabloda (satır adım, sütun madde). Görme Adım Durumu yetkisiyle,
// yazma aynı uçlarla; ayrı yetki yoktur. Telefonda adım başına kart ve madde listesi.
const DAR = '(max-width: 767px)';
function useDar(): boolean {
  const oku = () => { try { return window.matchMedia(DAR).matches; } catch { return false; } };
  const [dar, darYaz] = useState(oku);
  useEffect(() => {
    try {
      const m = window.matchMedia(DAR);
      const d = () => { darYaz(m.matches); };
      m.addEventListener('change', d);
      return () => { m.removeEventListener('change', d); };
    } catch { return undefined; }
  }, []);
  return dar;
}

// Sağda gizli sütun varsa üstteki not söyler; gölge kenarı da gösterir.
function useTasma() {
  const kap = useRef<HTMLDivElement>(null);
  const [tasma, tasmaYaz] = useState(false);
  useEffect(() => {
    const e = kap.current;
    if (e === null) return undefined;
    const olc = () => { tasmaYaz(e.scrollWidth > e.clientWidth + 1); };
    olc();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const r = new ResizeObserver(olc);
    r.observe(e);
    return () => { r.disconnect(); };
  });
  return { kap, tasma };
}

export function HazirlikListesi() {
  const dar = useDar();
  const veri = useQuery({ queryKey: anahtarlar.adimMatrisi(false), queryFn: () => api.get<AdimMatrisiCevabi>('/adimli-emirler/adim-matrisi') });
  const [suz, suzYaz] = useState<ListeSuzgeci>(BOS_LISTE_SUZGECI);
  const emirler = useMemo(() => veri.data?.emirler ?? [], [veri.data]);
  const yazabilir = veri.data?.yazabilir === true;
  const gruplar = useMemo(() => listeGruplari(emirler, suz), [emirler, suz]);
  const sutunlar = useMemo(() => listeSutunlari(gruplar), [gruplar]);
  const sayim = listeSayimi(gruplar);
  const { kap, tasma } = useTasma();

  const hucre = (k: Kalem, madde: HazirlikMaddesi, kisa: boolean) => {
    const m = adimMaddesi(k.adim, madde);
    const yer = `${k.emir.emirNo}, OP ${String(k.adim.opNo)} ${k.adim.ad}: ${MADDE[madde].ad}`;
    if (m === null || !gerekliMi(m)) return <span className="tc-hl-gerekmez" role="img" aria-label={`${yer} gerekmez`}>–</span>;
    const g = tekHucre(m);
    return (
      <span className={`tc-am-hucre tc-am-tek tc-hl-dugme tc-am-ton-${g.ton}`} role="img" aria-label={`${yer} ${g.ad}${g.elle ? ', elle yazıldı' : ''}`}
        title={`${MADDE[madde].ad}: ${g.ad}${g.elle ? ' (elle)' : ''}`}>
        <Simge ad={g.simge} boyut="k" />
        {!kisa && <span className="tc-am-hucre-ad">{g.ad}</span>}
        {g.elle && <span className="tc-am-e tc-hl-e" aria-hidden="true">E</span>}
      </span>
    );
  };
  const emirBasligi = (e: MatrisEmri) => (
    <span className="tc-hl-emir">
      <Link to={`/uretim-emirleri/${String(e.emirId)}`}>{e.emirNo}</Link>
      <span>{e.urun.kod} {e.urun.ad}</span>
      {e.teslim !== null && <span className="tc-hl-teslim">Teslim {tarihMetni(e.teslim)}</span>}
    </span>
  );
  const durumMetni = (n: number) => (n === 0 ? <span className="tc-hl-tamam"><Simge ad="check" boyut="k" />Hazır</span> : <span className="tc-hl-eksik">{n} eksik</span>);

  const tablo = (
    <div className="tc-hl-kap" ref={kap}>
      <table className="tc-hl-tablo" aria-label="Hazırlık listesi">
        <thead>
          <tr>
            <th scope="col" className="tc-hl-adim-bas">Adım</th>
            <th scope="col" className="tc-hl-durum-bas">Durum</th>
            {sutunlar.map((m) => <th scope="col" key={m} title={MADDE[m].ad} className="tc-hl-madde-bas"><span>{MADDE[m].kisa}</span></th>)}
          </tr>
        </thead>
        {gruplar.map((g) => (
          <tbody key={g.emir.emirId}>
            <tr className="tc-hl-grup"><th scope="rowgroup" colSpan={sutunlar.length + 2}>{emirBasligi(g.emir)}</th></tr>
            {g.kalemler.map((k) => (
              <tr key={k.anahtar}>
                <th scope="row" className="tc-hl-adim"><b>OP {k.adim.opNo}</b> {k.adim.ad}<small className="tc-hl-adim-durum">{durumMetni(adimEksikSayisi(k.adim))}</small></th>
                <td className="tc-hl-durum">{durumMetni(adimEksikSayisi(k.adim))}</td>
                {sutunlar.map((m) => <td key={m} className="tc-hl-hucre">{hucre(k, m, true)}</td>)}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
  const kartlar = (
    <div className="tc-hl-kartlar">
      {gruplar.map((g) => (
        <section key={g.emir.emirId} className="tc-hl-kart-grup" aria-label={g.emir.emirNo}>
          <h3 className="tc-hl-kart-emir">{emirBasligi(g.emir)}</h3>
          {g.kalemler.map((k) => {
            const gerekliler = adimGerekliler(k.adim);
            return (
              <article key={k.anahtar} className="tc-hl-kart" aria-label={`OP ${String(k.adim.opNo)} ${k.adim.ad}`}>
                <header><b>OP {k.adim.opNo}</b> {k.adim.ad}{durumMetni(adimEksikSayisi(k.adim))}</header>
                {gerekliler.length === 0 ? <p className="tc-emir-not">Bu adımda madde yok</p> : (
                  <ul>{gerekliler.map((m) => <li key={m.madde}><span>{MADDE[m.madde].ad}</span>{hucre(k, m.madde, false)}</li>)}</ul>
                )}
              </article>
            );
          })}
        </section>
      ))}
    </div>
  );

  return (
    <div className="tc-hl-kok">
      <div className="tc-hl-arac">
        <Girdi etiket="Ara" type="search" placeholder="Emir no, ürün, OP" value={suz.arama} onChange={(o) => { suzYaz({ ...suz, arama: o.target.value }); }} />
        <IsaretKutusu etiket="Yalnız eksikli adımlar" checked={suz.yalnizEksik} onChange={(o) => { suzYaz({ ...suz, yalnizEksik: o.target.checked }); }} />
        <p className="tc-hl-sayac" role="status">{veri.isPending ? 'Yükleniyor' : sayimMetni(sayim)}</p>
      </div>
      <ul className="tc-am-lejant" aria-label="Simgeler">
        <li><Simge ad="check" boyut="k" />Hazır</li>
        <li><Simge ad="x" boyut="k" />Hazır değil</li>
        <li>– Gerekmez</li>
        <li><span className="tc-am-e" aria-hidden="true">E</span>Elle yazıldı</li>
        {!yazabilir && veri.data && <li><Simge ad="lock" boyut="k" />Yalnız okuyabilirsiniz</li>}
      </ul>
      {veri.data && !dar && gruplar.length > 0 && (
        <p className="tc-emir-not tc-hl-kayma">{sutunlar.length} madde sütunu{tasma ? '; tablo sağa kayar, adım sütunu yerinde kalır' : ''}</p>
      )}
      {veri.isPending && <DurumKutusu durum="yukleniyor" />}
      {veri.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Hazırlık listesi alınamadı.')} yenile={() => { void veri.refetch(); }} />}
      {veri.data && (gruplar.length === 0
        ? <DurumKutusu durum="bos" mesaj={suz.yalnizEksik || suz.arama.trim() !== '' ? 'Süzgece uyan adım yok.' : 'Açık adım yok.'} />
        : dar ? kartlar : tablo)}
    </div>
  );
}
