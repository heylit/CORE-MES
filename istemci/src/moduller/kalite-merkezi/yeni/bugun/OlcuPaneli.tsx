import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { KmIsOlcusu } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import { CokSatir, DurumKutusu, Dugme, Pencere, Rozet } from '../../../../ortak/arayuz/index.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import type { KmOlcumGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { KaliteFormu } from '../../studyo/KaliteFormu.tsx';
import { olculenMetni, olculenTonu, olcuSiniri, type IsKarari, type KararDurumu } from './olcum-kurallari.ts';

const KAYNAK_ADI = { operator: 'operatör', kalite: 'kalite', cmm: 'CMM' } as const;

function OlcuListesi({ olculer, bosMesaj }: { olculer: readonly KmIsOlcusu[]; bosMesaj: string }) {
  if (olculer.length === 0) return <p className="tc-km1-panel-not">{bosMesaj}</p>;
  return (
    <ul className="tc-km1-olculer" aria-label="Ölçüler">
      {olculer.map((o) => (
        <li key={o.balonId} data-disi={o.son?.uygun === false ? '' : undefined}>
          <span className="tc-km1-balon"><span className="tc-gizli-etiket">Balon </span>{o.no}</span>
          <div className="tc-km1-gorev-metin">
            <span className="tc-km1-olcu-ad"><b>{o.nominal}</b>{o.kritik && <Rozet ton="uyari">Kritik</Rozet>}</span>
            <small>{olcuSiniri(o)}{o.son !== null && ` · ${o.son.kisi ?? '—'} (${KAYNAK_ADI[o.son.kaynak]}), ${tarihSaatMetni(o.son.zaman)}`}</small>
          </div>
          <Rozet ton={olculenTonu(o.son)}>{olculenMetni(o.son)}</Rozet>
        </li>
      ))}
    </ul>
  );
}

export interface OlcuPaneliOzellikleri {
  baslik: string;
  bilgi: ReactNode;
  olculer: readonly KmIsOlcusu[] | undefined;
  hata: unknown;
  yenile: () => void;
  bosMesaj: string;
  kararlar: KararDurumu;
  // Kararın üretime etkisi düğmelerin yanında yazar.
  etki: ReactNode;
  karar: (karar: IsKarari, gerekce: string) => void;
  yaziliyor: IsKarari | null;
  // Ölçü girişi ortak kalite formudur; yetkisi ya da parça bağı yoksa verilmez.
  olc: { malzemeNo: number; uretimEmriId: number; numuneId: number | undefined; yaz: (g: KmOlcumGovdesi) => Promise<unknown> } | null;
  kapat: () => void;
}

// 4877: bekleyen ölçüm ve ilk parça aynı panelde açılır: ölçülen değerler, eksik kalanlar ve karar tek yerdedir.
export function OlcuPaneli({ baslik, bilgi, olculer, hata, yenile, bosMesaj, kararlar, etki, karar, yaziliyor, olc, kapat }: OlcuPaneliOzellikleri) {
  const [gerekce, gerekceYaz] = useState('');
  const [eksik, eksikYaz] = useState(0);
  const [olcuyor, olcuyorYaz] = useState(false);
  const govde = useRef<HTMLDivElement>(null);
  const hazir = olculer !== undefined;
  // Alan dar ekranda düğmelerin altında kalır: gerekçesiz basışta görünür yere gelmezse düğme çalışmamış sanılır.
  useEffect(() => {
    if (eksik === 0) return;
    const alan = govde.current?.querySelector('textarea');
    alan?.focus({ preventScroll: true });
    alan?.closest('.tc-alan')?.scrollIntoView?.({ block: 'center' });
  }, [eksik]);
  const ver = (k: KararDurumu['dugmeler'][number]) => {
    if (k.gerekceIster && gerekce.trim() === '') { eksikYaz((n) => n + 1); return; }
    karar(k.karar, gerekce.trim());
  };
  // Eksik ölçüde öne çıkan iş ölçmektir; gerekçeli onay ancak ondan sonra gelir.
  const olcBirincil = olc !== null && olculer?.some((o) => o.son === null) === true;
  return (
    <>
      <Pencere
        acik tur="yan" baslik={baslik} kapat={() => { if (yaziliyor === null) kapat(); }}
        alt={hazir && (olc !== null || kararlar.dugmeler.length > 0) && (
          <>
            {olc !== null && <Dugme tur={olcBirincil ? 'birincil' : 'ikincil'} simge="ruler" disabled={yaziliyor !== null} onClick={() => { olcuyorYaz(true); }}>Ölç</Dugme>}
            {kararlar.dugmeler.map((k) => (
              <Dugme key={k.karar} tur={k.karar === 'ret' ? 'tehlike' : olcBirincil ? 'ikincil' : 'birincil'} yukleniyor={yaziliyor === k.karar} disabled={yaziliyor !== null}
                onClick={() => { ver(k); }}>{k.etiket}</Dugme>
            ))}
          </>
        )}
      >
        <div className="tc-km1-panel" ref={govde}>
          {bilgi}
          {hazir && kararlar.not !== null && <p className="tc-km1-panel-not" role="status">{kararlar.not}</p>}
          {hazir
            ? <OlcuListesi olculer={olculer} bosMesaj={bosMesaj} />
            : hata !== null && hata !== undefined ? <DurumKutusu durum="hata" hata={hata} yenile={yenile} /> : <DurumKutusu durum="yukleniyor" />}
          {hazir && kararlar.dugmeler.length > 0 && (
            <>
              <CokSatir etiket="Gerekçe" rows={2} maxLength={500} value={gerekce} {...(eksik > 0 ? { hata: 'Gerekçe yazın.' } : {})}
                ipucu={kararlar.dugmeler.every((k) => k.gerekceIster) ? 'Karar için zorunlu.' : 'Ret için zorunlu, onayda önerilir.'}
                onChange={(o) => { gerekceYaz(o.target.value); eksikYaz(0); }} />
              {etki}
            </>
          )}
        </div>
      </Pencere>
      {olc !== null && olcuyor && (
        <Pencere acik tur="tam" baslik={`Ölç · ${baslik}`} kapat={() => { olcuyorYaz(false); yenile(); }}>
          <div className="tc-km1-olc"><KaliteFormu malzemeNo={olc.malzemeNo} uretimEmriId={olc.uretimEmriId} numuneId={olc.numuneId} yaz={olc.yaz} yazabilir /></div>
        </Pencere>
      )}
    </>
  );
}
