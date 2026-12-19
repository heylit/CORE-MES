import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AdimMatrisiCevabi, HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, DurumKutusu, Girdi, IsaretKutusu, Simge } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { adimMaddesi, emirKapali, gerekceIsteyenSayisi, tekHucre, type Kalem, type MaddeEylemi, type MatrisEmri } from './adim-matrisi.ts';
import { anahtarlar } from './anahtarlar.ts';
import { MADDE } from './hazirlik-bilgisi.ts';
import {
  BOS_LISTE_SUZGECI, adimEksikSayisi, adimGerekliler, gerekliMi, hucreAnahtari, hucreEylemi, listeGruplari, listeSayimi, listeSutunlari, operasyonGruplari, sayimMetni, type ListeGorunumu, type ListeSuzgeci, type TurBilgisi,
} from './hazirlik-listesi.ts';
import { useMaddeYazimi } from './madde-yazimi.ts';
import { MaddeSeridi, MaddeSonSeridi } from './TekMadde.tsx';
import './adim-matrisi.css';
import './hazirlik-listesi.css';

// 4292: Hazırlık listesi. Açık adımların hazırlık maddeleri tek tabloda (satır adım, sütun madde). Görme Adım Durumu yetkisiyle,
// yazma aynı uçlarla; ayrı yetki yoktur. Telefonda adım başına kart ve madde listesi. Hücreye dokunuş Adım Durumu Tek madde merceğiyle aynı uca
// ve kurala yazar (durduran maddede önce gerekçe, son yazım geri alınabilir).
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

export interface ListeOzellikleri {
  gore?: ListeGorunumu;
  turler?: readonly TurBilgisi[];
  // Operasyona göre görünümde grup başlığındaki "Şablon" düğmesi; verilmezse düğme çıkmaz.
  sablonAc?: (operasyonTipiId: number | null) => void;
  // Görünüm seçici sayfanın araç çubuğunda durur (Hazırlık sayfası verir).
  arac?: ReactNode;
}
export function HazirlikListesi({ gore = 'emir', turler = [], sablonAc, arac }: ListeOzellikleri = {}) {
  const dar = useDar();
  const veri = useQuery({ queryKey: anahtarlar.adimMatrisi(false), queryFn: () => api.get<AdimMatrisiCevabi>('/adimli-emirler/adim-matrisi') });
  const [suz, suzYaz] = useState<ListeSuzgeci>(BOS_LISTE_SUZGECI);
  const emirler = useMemo(() => veri.data?.emirler ?? [], [veri.data]);
  const yazabilir = veri.data?.yazabilir === true;
  const gruplar = useMemo(() => listeGruplari(emirler, suz), [emirler, suz]);
  // 4627: aynı adımlar iki biçimde gruplanır; sütunlar ve sayım gruplamadan bağımsızdır.
  const gosterilen = useMemo(() => (gore === 'operasyon'
    ? operasyonGruplari(gruplar, turler).map((g) => ({ anahtar: `t${String(g.tur.operasyonTipiId)}`, tur: g.tur, emir: null, kalemler: g.kalemler }))
    : gruplar.map((g) => ({ anahtar: `e${String(g.emir.emirId)}`, tur: null, emir: g.emir, kalemler: g.kalemler }))), [gore, gruplar, turler]);
  const sutunlar = useMemo(() => listeSutunlari(gruplar), [gruplar]);
  const sayim = listeSayimi(gruplar);
  const { kap, tasma } = useTasma();
  const istemci = useQueryClient();
  const yenile = async () => {
    await Promise.all([
      istemci.invalidateQueries({ queryKey: ['uretim-emirleri', 'adim-matrisi'] }),
      istemci.invalidateQueries({ queryKey: ['uretim-emirleri', 'adim-durumu'] }),
    ]);
  };
  const yazim = useMaddeYazimi(yenile, () => undefined);
  const ac = (k: Kalem, madde: HazirlikMaddesi, eylem: MaddeEylemi) => {
    yazim.baslat([k], madde, eylem, true, gerekceIsteyenSayisi([k], madde, eylem) > 0);
  };
  const planKalemi = yazim.plan?.kalemler.length === 1 ? (yazim.plan.kalemler[0] ?? null) : null;
  // Gerekçe şeridi açıkken yazılacak hücre çerçevelenir ve görünür alana gelir (telefonda şerit listenin altını örter).
  const planHucresi = planKalemi === null || yazim.plan === null ? null : hucreAnahtari(planKalemi.anahtar, yazim.plan.madde);
  useEffect(() => {
    if (planHucresi === null) return;
    const el = document.querySelector<HTMLElement>(`[data-hl-k="${planHucresi}"]`);
    if (el === null) return;
    if (!dar) {
      // Masaüstünde şerit tablonun üstüne yapışır: hücre şerit, başlık ve bir satır payının altında kalsın.
      const serit = document.querySelector<HTMLElement>('.tc-hl-kok .tc-am-seritlar')?.offsetHeight ?? 0;
      const baslik = el.closest('table')?.querySelector<HTMLElement>('thead')?.offsetHeight ?? 0;
      el.style.setProperty('--tc-hl-pay', `${String(serit + baslik + el.offsetHeight)}px`);
    }
    el.scrollIntoView?.({ block: dar ? 'start' : 'nearest', inline: 'nearest' });
  }, [planHucresi, dar]);
  const kalemAdi = (anahtar: string): string => {
    for (const g of gruplar) for (const k of g.kalemler) if (k.anahtar === anahtar) return `${k.emir.emirNo} OP ${String(k.adim.opNo)}`;
    return anahtar;
  };

  const hucre = (k: Kalem, madde: HazirlikMaddesi, kisa: boolean) => {
    const m = adimMaddesi(k.adim, madde);
    const yer = `${k.emir.emirNo}, OP ${String(k.adim.opNo)} ${k.adim.ad}: ${MADDE[madde].ad}`;
    if (m === null || !gerekliMi(m)) return <span className="tc-hl-gerekmez" role="img" aria-label={`${yer} gerekmez`}>–</span>;
    const g = tekHucre(m);
    const eylem = emirKapali(k.emir) ? null : hucreEylemi(m);
    const dokunus = eylem === null ? 'dokunuş yok' : eylem === 'geri' ? 'dokununca elle değer kalkar' : eylem === 'hazir' ? 'dokununca onaylanır' : 'dokununca hazır değil olur';
    const anahtar = hucreAnahtari(k.anahtar, madde);
    const secili = anahtar === planHucresi;
    return (
      <button type="button" className={`tc-am-hucre tc-am-tek tc-hl-dugme tc-am-ton-${g.ton}${secili ? ' tc-am-secili' : ''}`} data-hl-k={anahtar}
        disabled={!yazabilir || eylem === null || yazim.mesgul} aria-pressed={secili} aria-label={`${yer} ${g.ad}${g.elle ? ', elle yazıldı' : ''} (${dokunus})`}
        title={`${MADDE[madde].ad}: ${g.ad}${g.elle ? ' (elle; dokununca kalkar)' : ''}`} onClick={() => { if (eylem !== null) ac(k, madde, eylem); }}>
        <Simge ad={g.simge} boyut="k" />
        {!kisa && <span className="tc-am-hucre-ad">{g.ad}</span>}
        {g.elle && <span className="tc-am-e tc-hl-e" aria-hidden="true">E</span>}
      </button>
    );
  };
  const emirBasligi = (e: MatrisEmri) => (
    <span className="tc-hl-emir">
      <Link to={`/uretim-emirleri/${String(e.emirId)}`}>{e.emirNo}</Link>
      <span>{e.urun.kod} {e.urun.ad}</span>
      {e.teslim !== null && <span className="tc-hl-teslim">Teslim {tarihMetni(e.teslim)}</span>}
    </span>
  );
  const turBasligi = (t: TurBilgisi, kalemler: readonly Kalem[]) => {
    const eksik = kalemler.filter((k) => adimEksikSayisi(k.adim) > 0).length;
    return (
      <span className="tc-hl-emir tc-hl-tur">
        <b>{t.ad}</b>
        <span>{kalemler.length} adım · {new Set(kalemler.map((k) => k.emir.emirId)).size} emir</span>
        {eksik > 0 ? <span className="tc-hl-eksik">{eksik} adımda eksik</span> : <span className="tc-hl-tamam"><Simge ad="check" boyut="k" />Hepsi hazır</span>}
        {sablonAc !== undefined && <Dugme simge="gear" className="tc-hl-sablon" onClick={() => { sablonAc(t.operasyonTipiId); }}>Şablon</Dugme>}
      </span>
    );
  };
  const grupBasligi = (g: (typeof gosterilen)[number]) => (g.emir !== null ? emirBasligi(g.emir) : g.tur !== null ? turBasligi(g.tur, g.kalemler) : null);
  // Operasyona göre görünümde satır adı emir noyu da taşır (grup başlığı türdür).
  const adimAdi = (k: Kalem) => (gore === 'operasyon'
    ? <><Link className="tc-hl-emir-no" to={`/uretim-emirleri/${String(k.emir.emirId)}`}>{k.emir.emirNo}</Link> <span className="tc-hl-op"><b>OP {k.adim.opNo}</b> {k.adim.ad}</span></>
    : <><b>OP {k.adim.opNo}</b> {k.adim.ad}</>);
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
        {gosterilen.map((g) => (
          <tbody key={g.anahtar}>
            <tr className="tc-hl-grup"><th scope="rowgroup" colSpan={sutunlar.length + 2}>{grupBasligi(g)}</th></tr>
            {g.kalemler.map((k) => (
              <tr key={k.anahtar}>
                <th scope="row" className="tc-hl-adim">{adimAdi(k)}<small className="tc-hl-adim-durum">{durumMetni(adimEksikSayisi(k.adim))}</small></th>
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
      {gosterilen.map((g) => (
        <section key={g.anahtar} className="tc-hl-kart-grup" aria-label={g.emir?.emirNo ?? g.tur?.ad}>
          <h3 className="tc-hl-kart-emir">{grupBasligi(g)}</h3>
          {g.kalemler.map((k) => {
            const gerekliler = adimGerekliler(k.adim);
            return (
              <article key={k.anahtar} className="tc-hl-kart" aria-label={`OP ${String(k.adim.opNo)} ${k.adim.ad}`}>
                <header>{adimAdi(k)}{durumMetni(adimEksikSayisi(k.adim))}</header>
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
        {arac}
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
      <div className="tc-am-seritlar">
        {yazim.plan !== null && planKalemi !== null && (
          <p className="tc-hl-hedef"><b>{planKalemi.emir.emirNo} · OP {planKalemi.adim.opNo} {planKalemi.adim.ad}</b> · {MADDE[yazim.plan.madde].ad}</p>
        )}
        {yazim.plan !== null && (
          <MaddeSeridi madde={yazim.plan.madde} secili={[]} plan={yazim.plan} mesgul={yazim.mesgul} baslat={() => undefined} temizle={() => undefined}
            planYaz={yazim.planYaz} uygula={yazim.uygula} />
        )}
        <MaddeSonSeridi son={yazim.son} hata={yazim.hata} mesgul={yazim.mesgul} kapat={() => { yazim.sonYaz(null); }} geriAl={() => { void yazim.geriAl(); }}
          yenidenDene={() => { void yenile(); }} adlandir={kalemAdi} />
      </div>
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
