import { useState } from 'react';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { KmAyirmaOnizlemesi, KmGorulenAyirma } from '#paylasilan/sozlesme/kalite-merkezi-ayirma.ts';
import type { KmCevapBekleyen, KmCevapBekleyenlerCevabi, KmOlcumCevabi, KmOlcumCevabiGovdesi, KmOlcumCevabiSonucu } from '#paylasilan/sozlesme/kalite-merkezi-olcum-cevabi.ts';
import { BilgiListesi, Dugme, DurumKutusu, Pencere, Rozet, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { SonIs, useAcilisKilidi, useIlkAnKilidi, useTekYazim, type Bitis, type PanelAkisi } from '../is-akisi.tsx';
import { AyirmaBilgisi } from './AyirmaBilgisi.tsx';
import { ayirmaOzeti } from './ayirma-metni.ts';
import { KAYNAK_ADI, olculenMetni, olcuSiniri } from './olcum-kurallari.ts';

export const OLCUM_CEVAPLARI_ANAHTARI = ['kalite-merkezi', 'olcum-cevaplari'] as const;
const YOKLAMA_MS = 15_000;

export const useCevapBekleyenler = (aralik = YOKLAMA_MS) => useQuery({
  queryKey: OLCUM_CEVAPLARI_ANAHTARI, queryFn: () => api.get<KmCevapBekleyenlerCevabi>('/kalite-merkezi/olcum-cevaplari'), refetchInterval: aralik,
});

export const cevapBasligi = (o: Pick<KmCevapBekleyen, 'emirNo' | 'opNo'>): string => `${o.emirNo}${o.opNo === null ? '' : ` · Op ${String(o.opNo)}`}`;

interface Cevap { olcumId: number; cevap: KmOlcumCevabi; gorulen?: KmGorulenAyirma }
// Ayırma hata verirse cevap yine yazılır; parça ayrıldı denmez.
export function cevapSonucu({ cevap, gorulen }: Pick<Cevap, 'cevap' | 'gorulen'>, ayrilan: number | null): Pick<Bitis, 'ileti' | 'ton'> {
  if (cevap === 'yanlis-yazim') return { ileti: 'değer düşürüldü, yeniden ölçülecek' };
  if (ayrilan !== null && ayrilan > 0) return { ileti: `${String(ayrilan)} parça kalite kararına ayrıldı` };
  return (gorulen?.ayrilacak ?? 0) > 0 ? { ileti: 'değerin doğru olduğu yazıldı ama parça ayrılamadı; iş listesinden yeniden ayrılır', ton: 'uyari' } : { ileti: 'değerin doğru olduğu yazıldı' };
}

export function useOlcumCevabi(bitince: (cevap: KmOlcumCevabi, sonuc: Pick<Bitis, 'ileti' | 'ton'>) => Promise<unknown>) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const tek = useTekYazim();
  const yaz = useMutation({
    mutationFn: ({ olcumId, cevap, gorulen }: Cevap) => tekrarKorumaliGonder((d) => api.post<KmOlcumCevabiSonucu>(
      `/kalite-merkezi/olcum-cevaplari/${String(olcumId)}`,
      { cevap, ...(gorulen === undefined ? {} : { gorulen: { ayrilacak: gorulen.ayrilacak, kalan: gorulen.kalan } }) } satisfies KmOlcumCevabiGovdesi,
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )),
    onSuccess: (c, g) => bitince(g.cevap, cevapSonucu(g, c.ayrilan)),
    // Ret çoğunlukla ayrılacak adedin bu arada değişmesindendir; ön izleme de yenilenir.
    onSettled: () => { tek.birak(); void istemci.invalidateQueries({ queryKey: OLCUM_CEVAPLARI_ANAHTARI }); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Cevap yazılamadı.')); },
  });
  return {
    gonder: (olcumId: number, cevap: KmOlcumCevabi, gorulen?: KmGorulenAyirma) => { if (tek.al()) yaz.mutate({ olcumId, cevap, ...(gorulen === undefined ? {} : { gorulen }) }); },
    giden: yaz.isPending ? yaz.variables.cevap : null,
  };
}

// "Değer doğru" yazılmadan önce kaç parçanın ayrılacağı görülür; vazgeçilirse cevap da yazılmaz.
export function useAyirmaOnizlemesi(olcumId: number) {
  const [acik, acikYaz] = useState(false);
  const sorgu = useQuery({
    queryKey: [...OLCUM_CEVAPLARI_ANAHTARI, olcumId, 'ayirma'], queryFn: () => api.get<KmAyirmaOnizlemesi>(`/kalite-merkezi/olcum-cevaplari/${String(olcumId)}/ayirma`),
    enabled: acik, staleTime: 0, gcTime: 0,
  });
  return { acik, sor: () => { acikYaz(true); }, vazgec: () => { acikYaz(false); }, sorgu };
}
export const onizlemeMetni = ({ data, isError }: Pick<UseQueryResult<KmAyirmaOnizlemesi>, 'data' | 'isError'>): string =>
  (data !== undefined ? ayirmaOzeti(data) : isError ? 'Ayrılacak parça okunamadı.' : 'Ayrılacak parça hesaplanıyor.');

export function OnizlemeGovdesi({ sorgu }: { sorgu: UseQueryResult<KmAyirmaOnizlemesi> }) {
  if (sorgu.data !== undefined) return <AyirmaBilgisi o={sorgu.data} />;
  return sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} /> : null;
}
export function OnizlemeDugmeleri({ sorgu, gidiyor, vazgec, onayla }: { sorgu: UseQueryResult<KmAyirmaOnizlemesi>; gidiyor: boolean; vazgec: () => void; onayla: (o: KmAyirmaOnizlemesi) => void }) {
  const kilitli = useIlkAnKilidi();
  const o = sorgu.data;
  return (
    <>
      <Dugme disabled={gidiyor} onClick={vazgec}>Vazgeç</Dugme>
      <Dugme tur="birincil" disabled={o === undefined || sorgu.isFetching || gidiyor || kilitli} yukleniyor={gidiyor} onClick={() => { if (o) onayla(o); }}>
        {o !== undefined && o.ayrilacak > 0 ? `${String(o.ayrilacak)} parçayı ayır` : 'Doğru olduğunu yaz'}
      </Dugme>
    </>
  );
}

// Panelden çıkılınca sorulmadan kalan sınır dışı ölçü listede bekler; cevabı burada verilir.
export function OlcumCevabiPaneli({ olcum: o, kapat, bitti }: PanelAkisi & { olcum: KmCevapBekleyen }) {
  const kilitli = useAcilisKilidi();
  const { gonder, giden } = useOlcumCevabi((_, { ileti, ...sonuc }) => bitti({ ileti: `${cevapBasligi(o)}, balon ${String(o.balonNo)}: ${ileti}`, ...sonuc }));
  const onizleme = useAyirmaOnizlemesi(o.olcumId);
  const kapali = !o.cevaplayabilir || kilitli || giden !== null;
  return (
    <Pencere
      acik tur="yan" baslik={`Sınır dışı ölçü · ${cevapBasligi(o)}`} kapat={() => { if (giden === null) kapat(); }}
      alt={onizleme.acik ? (
        <>
          <p className="tc-km1-panel-alt-metin" role="status">{onizlemeMetni(onizleme.sorgu)}</p>
          <OnizlemeDugmeleri sorgu={onizleme.sorgu} gidiyor={giden !== null} vazgec={onizleme.vazgec} onayla={(g) => { gonder(o.olcumId, 'dogru', g); }} />
        </>
      ) : (
        <>
          <p className="tc-km1-panel-alt-metin" role="status">{o.emirKapandi ? 'Emir kapandı: değer artık düşürülemez.' : 'Yanlış yazım silinmez; hesaplara girmez ve ölçü yeniden ölçülür.'}</p>
          {!o.emirKapandi && <Dugme disabled={kapali} yukleniyor={giden === 'yanlis-yazim'} onClick={() => { gonder(o.olcumId, 'yanlis-yazim'); }}>Yanlış yazıldı</Dugme>}
          <Dugme disabled={kapali} onClick={onizleme.sor}>Değer doğru</Dugme>
        </>
      )}
    >
      <div className="tc-km1-panel">
        <SonIs yazildi={false} />
        <BilgiListesi satirlar={[
          ['Parça', o.parcaNo],
          ['Ölçü', `Balon ${String(o.balonNo)}, ${o.nominal}`],
          ['Sınır', olcuSiniri(o)],
          ['Yazılan', <Rozet key="d" ton="hata">{olculenMetni(o)}</Rozet>],
          ['Ölçen', `${o.kisi ?? '—'} (${KAYNAK_ADI[o.kaynak]}), ${tarihSaatMetni(o.zaman)}`],
          ...(o.yanlisSayisi > 0 ? [['Daha önce', `Bu ölçüde ${String(o.yanlisSayisi)} kez yanlış yazıldı denildi`] as const] : []),
        ]} />
        {onizleme.acik && <OnizlemeGovdesi sorgu={onizleme.sorgu} />}
      </div>
    </Pencere>
  );
}
