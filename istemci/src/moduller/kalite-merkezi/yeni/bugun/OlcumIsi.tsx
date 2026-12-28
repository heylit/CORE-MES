import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmOlcumIsi, KmOlcumIsiCevabi, KmOlcumIsleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import type { KmNumuneCevabi, KmNumuneKarariGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { BilgiListesi, Rozet, useBildirim } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { useOlcumYaz } from '../../studyo/veri.ts';
import { useTekYazim, type PanelAkisi } from '../is-akisi.tsx';
import { OlcuPaneli } from './OlcuPaneli.tsx';
import { numuneKararlari, olcuOzeti, type IsKarari } from './olcum-kurallari.ts';

export const OLCUM_ISLERI_ANAHTARI = ['kalite-merkezi', 'olcum-isleri'] as const;
const YOKLAMA_MS = 15_000;
const SONUC = { onay: 'Numune onaylandı', ret: 'Numune reddedildi, uygunsuzluk kaydı açıldı', sapma: 'Numune sapmayla onaylandı' } as const;

export const useOlcumIsleri = (aralik = YOKLAMA_MS) => useQuery({
  queryKey: OLCUM_ISLERI_ANAHTARI, queryFn: () => api.get<KmOlcumIsleriCevabi>('/kalite-merkezi/olcum-isleri'), refetchInterval: aralik,
});

export function OlcumIsiPaneli({ is: satir, yazabilir, onaylayabilir, kapat, bitti }: PanelAkisi & { is: KmOlcumIsi; yazabilir: boolean; onaylayabilir: boolean }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const olcumYaz = useOlcumYaz();
  const tek = useTekYazim();
  const ayrinti = useQuery({
    queryKey: [...OLCUM_ISLERI_ANAHTARI, satir.numuneId],
    queryFn: () => api.get<KmOlcumIsiCevabi>(`/kalite-merkezi/olcum-isleri/${String(satir.numuneId)}`), refetchInterval: YOKLAMA_MS, retry: false,
  });
  const yenile = () => istemci.invalidateQueries({ queryKey: OLCUM_ISLERI_ANAHTARI });
  // Yenilenemeyen iş (kararı başkası verdi) eski değerlerle karar istemez.
  const veri = ayrinti.isError ? undefined : ayrinti.data;
  const is = veri?.is ?? satir;
  const karar = useMutation({
    mutationFn: ({ secim, gerekce }: { secim: IsKarari; gerekce: string }) => tekrarKorumaliGonder((d) => api.post<KmNumuneCevabi>(
      `/kalite-merkezi/studyo/numuneler/${String(satir.numuneId)}/karar`,
      { karar: secim, sonOlcumId: veri?.sonOlcumId ?? null, ...(gerekce === '' ? {} : { not: gerekce }) } satisfies KmNumuneKarariGovdesi,
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) },
    )),
    onSuccess: (_c, { secim }) => bitti({ ileti: `${satir.emirNo} · Op ${String(satir.opNo)}: ${SONUC[secim]}` }),
    onSettled: tek.birak,
    onError: (h) => { bildir('hata', hataIletisi(h, 'Karar verilemedi.')); void yenile(); },
  });
  const ozet = olcuOzeti(is);
  return (
    <OlcuPaneli
      baslik={`${is.ilkParca ? 'İlk parça ölçümü' : 'Ölçüm'} · ${is.emirNo} · Op ${String(is.opNo)}`} kapat={kapat}
      bilgi={<BilgiListesi satirlar={[
        ['Parça', `${is.parcaNo} ${is.parcaAd}`.trim() || null],
        ['Neden', `${is.neden}${is.parcaSayisi === null ? '' : `, ${String(is.parcaSayisi)}. parça`}`],
        ['İsteyen', [is.isteyen, tarihSaatMetni(is.istendi)].filter(Boolean).join(', ')],
        ['Durum', <span key="d" className="tc-km1-olcu-ad"><Rozet ton={ozet.ton}>{ozet.metin}</Rozet>{is.emirBitti && <Rozet ton="uyari">Emir bitti</Rozet>}</span>],
      ]} />}
      olculer={veri?.olculer} hata={ayrinti.error} yenile={yenile} bosMesaj="Bu numunenin ölçüleri kontrol planından kaldırılmış."
      kararlar={numuneKararlari(is, onaylayabilir)} etki={<p className="tc-km1-panel-etki">Ret, uygunsuzluk kaydı açar.</p>}
      karar={(secim, gerekce) => { if (tek.al()) karar.mutate({ secim, gerekce }); }} yaziliyor={karar.isPending ? karar.variables.secim : null}
      olc={yazabilir && is.malzemeNo !== null ? { malzemeNo: is.malzemeNo, uretimEmriId: is.uretimEmriId, numuneId: is.numuneId, yaz: (g) => olcumYaz.mutateAsync(g) } : null}
    />
  );
}
