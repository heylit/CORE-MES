import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { KmIsOlcusu } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import { CokSatir, DurumKutusu, Dugme, OnayPenceresi, Pencere, Secim } from '../../../../ortak/arayuz/index.ts';
import type { KmOlcumGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { secilebilirAletler } from '../../../../ortak/cizim/cekirdek/olcum-aleti.ts';
import { useCizimOrtami } from '../../../../ortak/cizim/ortam.tsx';
import { aletKimligi } from '../cizim-ortami.tsx';
import { KaliteFormu } from '../../studyo/KaliteFormu.tsx';
import { OlcuSatirlari, useOlcuYazimi } from './OlcuSatirlari.tsx';
import { SonIs, useAcilisKilidi, useVeSiradaki } from '../is-akisi.tsx';
import type { IsKarari, KararDurumu } from './olcum-kurallari.ts';

export interface OlcuPaneliOzellikleri {
  baslik: string;
  bilgi: ReactNode;
  olculer: readonly KmIsOlcusu[] | undefined;
  hata: unknown;
  yenile: () => Promise<unknown>;
  bosMesaj: string;
  kararlar: KararDurumu;
  // Kararın üretime etkisi düğmelerin yanında yazar.
  etki: ReactNode;
  karar: (karar: IsKarari, gerekce: string) => void;
  yaziliyor: IsKarari | null;
  // Ölçü satırından ya da teknik resimden girilir; yetkisi ya da parça bağı yoksa verilmez.
  olc: { malzemeNo: number; uretimEmriId: number; numuneId: number | undefined; yaz: (g: KmOlcumGovdesi) => Promise<unknown> } | null;
  kapat: () => void;
}

// 4877: bekleyen ölçüm ve ilk parça aynı panelde açılır: ölçülen değerler, eksik kalanlar ve karar tek yerdedir.
export function OlcuPaneli({ baslik, bilgi, olculer, hata, yenile, bosMesaj, kararlar, etki, karar, yaziliyor, olc, kapat }: OlcuPaneliOzellikleri) {
  const kilitli = useAcilisKilidi();
  const veSiradaki = useVeSiradaki();
  const [gerekce, gerekceYaz] = useState('');
  const [eksik, eksikYaz] = useState(0);
  const [olcuyor, olcuyorYaz] = useState(false);
  const [cikis, cikisYaz] = useState(false);
  // Alet yalnız kayda geçer, seçilmesi zorunlu değildir; kalibrasyonu geçmiş ya da kullanım dışı alet listede yoktur.
  const { aletler } = useCizimOrtami();
  const secilebilir = secilebilirAletler(aletler, null, Date.now());
  const [aletSecimi, aletSecimiYaz] = useState('');
  const alet = secilebilir.find((a) => a.id === aletSecimi);
  const aletId = alet && aletKimligi(alet.id);
  const aletleYaz = (g: KmOlcumGovdesi): Promise<unknown> => olc!.yaz(aletId === undefined ? g : { ...g, olcumler: g.olcumler.map((x) => ({ ...x, aletId })) });
  const giris = useOlcuYazimi(olculer, olc && ((satir) => aletleYaz({ uretimEmriId: olc.uretimEmriId, ...(olc.numuneId === undefined ? {} : { numuneId: olc.numuneId }), olcumler: [satir] })), yenile);
  // Kayıt soru açıkken bittiyse soru unutulur; yoksa sonraki ölçü yazılırken kendiliğinden yeniden çıkar.
  const engelli = giris.engel !== null;
  useEffect(() => { if (!engelli) cikisYaz(false); }, [engelli]);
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
        acik tur="yan" baslik={baslik} kapat={() => { if (yaziliyor !== null) return; if (giris.engel === null) kapat(); else cikisYaz(true); }} yaziSorusu={false}
        alt={hazir && (olc !== null || kararlar.dugmeler.length > 0) && (
          <>
            {giris.engel !== null && kararlar.dugmeler.length > 0 && <p className="tc-km1-panel-engel" role="status">{giris.engel}</p>}
            {olc !== null && <Dugme tur={olcBirincil ? 'birincil' : 'ikincil'} simge="ruler" disabled={yaziliyor !== null} onClick={giris.baslat}>Ölç</Dugme>}
            {kararlar.dugmeler.map((k) => (
              <Dugme key={k.karar} tur={k.karar === 'ret' ? 'tehlike' : olcBirincil ? 'ikincil' : 'birincil'} yukleniyor={yaziliyor === k.karar} disabled={yaziliyor !== null || giris.engel !== null || kilitli}
                onClick={() => { ver(k); }}>{veSiradaki(k.etiket)}</Dugme>
            ))}
          </>
        )}
      >
        <div className="tc-km1-panel" ref={govde}>
          <SonIs yazildi={giris.engel !== null || gerekce.trim() !== ''} />
          {bilgi}
          {hazir && kararlar.not !== null && <p className="tc-km1-panel-not" role="status">{kararlar.not}</p>}
          {hazir
            ? (
              <>
                {olc !== null && olculer.length > 0 && secilebilir.length > 0 && (
                  <Secim etiket="Ölçü aleti" value={alet?.id ?? ''} onChange={(o) => { aletSecimiYaz(o.target.value); }} ipucu="Seçilen alet, bundan sonra girilen ölçülere yazılır."
                    secenekler={[{ deger: '', baslik: 'Seçilmedi' }, ...secilebilir.map((a) => ({ deger: a.id, baslik: [a.no, a.type].filter(Boolean).join(' · ') }))]} />
                )}
                <OlcuSatirlari olculer={olculer} bosMesaj={bosMesaj} y={giris} />
                {olc !== null && olculer.length > 0 && <span><Dugme simge="file" onClick={() => { olcuyorYaz(true); }}>Teknik resimde ölç</Dugme></span>}
              </>
            )
            : hata !== null && hata !== undefined ? <DurumKutusu durum="hata" hata={hata} yenile={() => { void yenile(); }} /> : <DurumKutusu durum="yukleniyor" />}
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
      {/* Kayıt bu arada bittiyse sorulacak bir şey kalmaz; soru kendiliğinden kalkar. */}
      <OnayPenceresi acik={cikis && giris.engel !== null} baslik="Ölçü kaydedilmedi" onayMetni="Kaydetmeden kapat" vazgecMetni="Geri dön" tehlikeli
        onayla={kapat} vazgec={() => { cikisYaz(false); }}><p>{giris.engel}</p><p>Kapatırsanız bu değer kaybolabilir.</p></OnayPenceresi>
      {olc !== null && olcuyor && (
        <Pencere acik tur="tam" baslik={`Ölç · ${baslik}${alet ? ` · Alet ${alet.no}` : ''}`} kapat={() => { olcuyorYaz(false); void yenile(); }}>
          <div className="tc-km1-olc"><KaliteFormu malzemeNo={olc.malzemeNo} uretimEmriId={olc.uretimEmriId} numuneId={olc.numuneId} yaz={aletleYaz} yazabilir /></div>
        </Pencere>
      )}
    </>
  );
}
