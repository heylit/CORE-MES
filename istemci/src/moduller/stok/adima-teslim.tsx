import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { DurumKutusu, Rozet, Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { miktarMetni } from './gorunum.ts';

// 4475 (kart a, 1A): depo malzemeyi emrin bir adımına teslim eder; adım kart listesinden seçilir, etiket o adımın OP'sini yazar.
export type Adim = { isEmriId: number; opNo: number; ad: string; istasyonId: number | null; istasyonAd: string | null; durum: 'bekliyor' | 'calisiyor' | 'tamam' };

const DURUM: Record<Adim['durum'], { etiket: string; ton: 'pasif' | 'bilgi' | 'tamam' }> = {
  bekliyor: { etiket: 'Bekliyor', ton: 'pasif' }, calisiyor: { etiket: 'Çalışıyor', ton: 'bilgi' }, tamam: { etiket: 'Bitti', ton: 'tamam' },
};

// Önerilen adım: bitmemiş ilk adım.
export const varsayilanAdim = (adimlar: readonly Adim[]): Adim | null => adimlar.find((a) => a.durum !== 'tamam') ?? null;
// 5000: kapanmış işin parçası rotadaki sonraki adımda beklenir; o adım bitmiş sayılır, bitmemiş ilk adım aranmaz.
export const onerilenAdim = (adimlar: readonly Adim[], sonrakiOpNo: number | null): Adim | null =>
  (sonrakiOpNo === null ? undefined : adimlar.find((a) => a.opNo === sonrakiOpNo)) ?? varsayilanAdim(adimlar);

export function useEmrinAdimlari(emirId: number | null) {
  return useQuery({
    queryKey: ['stok', 'adima-teslim', 'adimlar', emirId],
    enabled: emirId !== null,
    queryFn: async (): Promise<{ emirNo: string; adimlar: Adim[] }> => {
      const e = (await api.get<AdimliEmirCevabi>(`/adimli-emirler/${String(emirId)}`)).emir;
      // İptal edilmiş adıma teslim edilmez (sunucu da reddeder); listede görünmez.
      return { emirNo: e.emirNo, adimlar: e.isEmirleri.flatMap((i) => (i.durum === 'iptal' ? [] : [{ isEmriId: i.id, opNo: i.opNo, ad: i.ad, istasyonId: i.istasyon?.id ?? null, istasyonAd: i.istasyon?.ad ?? null, durum: i.durum }])) };
    },
  });
}

// Adım seçici: kart listesi; her adımda OP, ad, istasyon ve durum; önerilen adım işaretli.
export function AdimSecici({ emirId, deger, degistir, sonrakiOpNo = null }: { emirId: number; deger: number | null; degistir: (a: Adim) => void; sonrakiOpNo?: number | null }) {
  const q = useEmrinAdimlari(emirId);
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj="Emrin adımları alınamadı." />;
  const adimlar = q.data.adimlar;
  if (adimlar.length === 0) return <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="status">Emrin rotası yok; teslim yerini aşağıdan seçin.</p>;
  return <AdimListesi ad={`adim-${String(emirId)}`} adimlar={adimlar} deger={deger} degistir={degistir} oneri={onerilenAdim(adimlar, sonrakiOpNo)} />;
}

function AdimListesi({ ad, adimlar, deger, degistir, oneri = varsayilanAdim(adimlar) }: { ad: string; adimlar: readonly Adim[]; deger: number | null; degistir: (a: Adim) => void; oneri?: Adim | null }) {
  return (
    <fieldset className="tc-stok-adim-liste">
      <legend>Hangi adıma</legend>
      {adimlar.map((a) => (
        <label key={a.isEmriId} className={`tc-stok-adim-kart${a.isEmriId === deger ? ' tc-stok-adim-secili' : ''}`}>
          <input type="radio" name={ad} checked={a.isEmriId === deger} onChange={() => degistir(a)} />
          <b>OP {a.opNo}</b>
          <span>{a.ad}</span>
          <span className="tc-stok-not">{a.istasyonAd ?? 'İstasyon yok'}</span>
          <Rozet ton={DURUM[a.durum].ton}>{DURUM[a.durum].etiket}</Rozet>
          {a === oneri && <Rozet ton="bilgi">Önerilen</Rozet>}
        </label>
      ))}
    </fieldset>
  );
}

// 4475 D3: malzeme isteği emre ve istasyona bağlıdır; aday adımlar emrin o istasyondaki (iptal olmayan) adımlarıdır.
// Tek aday kendiliğinden seçilir, birden çoksa liste açılır ve bitmemiş ilk aday seçili gelir; aday yoksa adımsız gider.
export const istekAdimAdaylari = (adimlar: readonly Adim[], istasyonId: number | null): Adim[] => adimlar.filter((a) => istasyonId !== null && a.istasyonId === istasyonId);

export function useIstekAdimi(uretimEmriId: number | null, istasyonId: number | null) {
  const q = useEmrinAdimlari(uretimEmriId !== null && istasyonId !== null ? uretimEmriId : null);
  const adaylar = q.data ? istekAdimAdaylari(q.data.adimlar, istasyonId) : [];
  const [secilen, setSecilen] = useState<number | null>(null);
  const adim = adaylar.find((a) => a.isEmriId === secilen) ?? varsayilanAdim(adaylar) ?? adaylar[0] ?? null;
  return { adaylar, adim, sec: (a: Adim) => setSecilen(a.isEmriId) };
}
export type IstekAdimi = ReturnType<typeof useIstekAdimi>;

export function IstekAdimiSecimi({ t }: { t: IstekAdimi }) {
  if (t.adaylar.length === 0 || t.adim === null) return null;
  if (t.adaylar.length === 1) {
    return <p className="tc-stok-bilgi" role="status"><Simge ad="route" /> Adım: OP {t.adim.opNo} · {t.adim.ad}{t.adim.istasyonAd === null ? '' : ` · ${t.adim.istasyonAd}`}</p>;
  }
  return <AdimListesi ad="istek-adimi" adimlar={t.adaylar} deger={t.adim.isEmriId} degistir={t.sec} />;
}

// Basılacak malzeme etiketinin özeti: kişi göndermeden etikette ne yazacağını görür.
export function EtiketOzeti({ emirNo, adim, adet, malzeme, kaynak }: { emirNo: string | null; adim: Adim | null; adet: string; malzeme: string | null; kaynak: string }) {
  return (
    <div className="tc-stok-etiket-ozet" aria-label="Basılacak etiket">
      <span className="tc-stok-etiket-ozet-bas"><Simge ad="tag" /> MALZEME ETİKETİ</span>
      <b>{malzeme ?? 'Malzeme seçin'}</b>
      <span className="tc-stok-etiket-ozet-iki">
        <span><small>ÇIKTIĞI</small>{kaynak}</span>
        <span className="tc-stok-etiket-ozet-sonraki"><small>SONRAKİ →</small>{adim ? `OP ${String(adim.opNo)} · ${adim.istasyonAd ?? '—'}` : '—'}</span>
      </span>
      <span className="tc-stok-etiket-ozet-iki">
        <span><small>EMİR</small>{emirNo ?? '—'}</span>
        <span><small>ADET</small>{adet.trim() === '' ? '—' : miktarMetni(adet)}</span>
      </span>
    </div>
  );
}
