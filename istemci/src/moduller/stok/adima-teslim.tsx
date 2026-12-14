import { useQuery } from '@tanstack/react-query';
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
export function AdimSecici({ emirId, deger, degistir }: { emirId: number; deger: number | null; degistir: (a: Adim) => void }) {
  const q = useEmrinAdimlari(emirId);
  if (q.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj="Emrin adımları alınamadı." />;
  const adimlar = q.data.adimlar;
  if (adimlar.length === 0) return <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="status">Emrin rotası yok; teslim yerini aşağıdan seçin.</p>;
  const oneri = varsayilanAdim(adimlar);
  return (
    <fieldset className="tc-stok-adim-liste">
      <legend>Hangi adıma</legend>
      {adimlar.map((a) => (
        <label key={a.isEmriId} className={`tc-stok-adim-kart${a.isEmriId === deger ? ' tc-stok-adim-secili' : ''}`}>
          <input type="radio" name={`adim-${String(emirId)}`} checked={a.isEmriId === deger} onChange={() => degistir(a)} />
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
