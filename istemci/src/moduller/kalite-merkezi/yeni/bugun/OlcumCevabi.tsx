import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmCevapBekleyen, KmCevapBekleyenlerCevabi, KmOlcumCevabi, KmOlcumCevabiGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-cevabi.ts';
import { BilgiListesi, Dugme, Pencere, Rozet, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { SonIs, useAcilisKilidi, useTekYazim, type PanelAkisi } from '../is-akisi.tsx';
import { KAYNAK_ADI, olculenMetni, olcuSiniri } from './olcum-kurallari.ts';

export const OLCUM_CEVAPLARI_ANAHTARI = ['kalite-merkezi', 'olcum-cevaplari'] as const;
const YOKLAMA_MS = 15_000;
const SONUC: Record<KmOlcumCevabi, string> = { 'yanlis-yazim': 'değer düşürüldü, yeniden ölçülecek', dogru: 'değerin doğru olduğu yazıldı' };

export const useCevapBekleyenler = () => useQuery({
  queryKey: OLCUM_CEVAPLARI_ANAHTARI, queryFn: () => api.get<KmCevapBekleyenlerCevabi>('/kalite-merkezi/olcum-cevaplari'), refetchInterval: YOKLAMA_MS,
});

export const cevapBasligi = (o: Pick<KmCevapBekleyen, 'emirNo' | 'opNo'>): string => `${o.emirNo}${o.opNo === null ? '' : ` · Op ${String(o.opNo)}`}`;

export function useOlcumCevabi(bitince: (cevap: KmOlcumCevabi) => Promise<unknown>) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const tek = useTekYazim();
  const yaz = useMutation({
    mutationFn: ({ olcumId, cevap }: { olcumId: number; cevap: KmOlcumCevabi }) => tekrarKorumaliGonder((d) => api.post(
      `/kalite-merkezi/olcum-cevaplari/${String(olcumId)}`, { cevap } satisfies KmOlcumCevabiGovdesi,
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )),
    onSuccess: (_c, { cevap }) => bitince(cevap),
    onSettled: () => { tek.birak(); void istemci.invalidateQueries({ queryKey: OLCUM_CEVAPLARI_ANAHTARI }); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Cevap yazılamadı.')); },
  });
  return { gonder: (olcumId: number, cevap: KmOlcumCevabi) => { if (tek.al()) yaz.mutate({ olcumId, cevap }); }, giden: yaz.isPending ? yaz.variables.cevap : null };
}

// Panelden çıkılınca sorulmadan kalan sınır dışı ölçü listede bekler; cevabı burada verilir.
export function OlcumCevabiPaneli({ olcum: o, kapat, bitti }: PanelAkisi & { olcum: KmCevapBekleyen }) {
  const kilitli = useAcilisKilidi();
  const { gonder, giden } = useOlcumCevabi((cevap) => bitti({ ileti: `${cevapBasligi(o)}, balon ${String(o.balonNo)}: ${SONUC[cevap]}` }));
  const kapali = !o.cevaplayabilir || kilitli || giden !== null;
  return (
    <Pencere
      acik tur="yan" baslik={`Sınır dışı ölçü · ${cevapBasligi(o)}`} kapat={() => { if (giden === null) kapat(); }}
      alt={(
        <>
          <p className="tc-km1-panel-alt-metin" role="status">{o.emirKapandi ? 'Emir kapandı: değer artık düşürülemez.' : 'Yanlış yazım silinmez; hesaplara girmez ve ölçü yeniden ölçülür.'}</p>
          {!o.emirKapandi && <Dugme disabled={kapali} yukleniyor={giden === 'yanlis-yazim'} onClick={() => { gonder(o.olcumId, 'yanlis-yazim'); }}>Yanlış yazıldı</Dugme>}
          <Dugme tur="birincil" disabled={kapali} yukleniyor={giden === 'dogru'} onClick={() => { gonder(o.olcumId, 'dogru'); }}>Değer doğru</Dugme>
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
      </div>
    </Pencere>
  );
}
