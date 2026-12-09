import { useQuery } from '@tanstack/react-query';
import type { Ders, DersKategorisi, ParcaOgrenilenleriCevabi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { DurumKutusu, Kart, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';

// 4320 (B): emrin "Parça geçmişi" sekmesi. Aynı parçanın öğrenilen notları; not parçaya (malzeme kartına) bağlıdır, emre değil.
export const parcaOgrenilenleriAnahtari = (malzemeNo: number) => ['uretim-emirleri', 'parca-ogrenilenleri', malzemeNo] as const;
export const useParcaOgrenilenleri = (malzemeNo: number | null) => useQuery({
  queryKey: parcaOgrenilenleriAnahtari(malzemeNo ?? 0),
  queryFn: () => api.get<ParcaOgrenilenleriCevabi>(`/uretim-emirleri/parca-ogrenilenleri?malzemeNo=${String(malzemeNo)}`),
  enabled: malzemeNo !== null,
});

export const DERS_KATEGORI_ADI: Record<DersKategorisi, string> = {
  sure: 'Süre', fikstur: 'Fikstür / bağlama', takim: 'Takım', olcu: 'Ölçü / kalite', malzeme: 'Malzeme', fason: 'Fason', diger: 'Diğer',
};

const dersSutunlari: Sutun<Ders>[] = [
  { anahtar: 'kategori', baslik: 'Konu', hucre: (d) => `${DERS_KATEGORI_ADI[d.kategori]}${d.opNo === null ? '' : ` · OP ${String(d.opNo)}`}` },
  {
    anahtar: 'metin', baslik: 'Öğrenilen', kartta: true, kartTamSatir: true,
    hucre: (d) => <span>{d.metin}<br /><small>{[d.yazan, d.revizyonKodu === null ? null : `Rev ${d.revizyonKodu}'de yazıldı`, d.emirNo].filter((p) => p !== null).join(' · ')}</small></span>,
  },
  {
    anahtar: 'etki', baslik: 'Etki', kirilmaz: true, kartRozet: true,
    hucre: (d) => <Rozet ton={d.etki === 'uygulanmali' ? 'uyari' : 'bilgi'}>{d.etki === 'uygulanmali' ? 'Uygulanmalı' : 'Bilgi'}</Rozet>,
  },
];

export function ParcaGecmisi({ malzemeNo }: { malzemeNo: number | null }) {
  const ogrenilenler = useParcaOgrenilenleri(malzemeNo);
  if (malzemeNo === null) return <DurumKutusu durum="bos" mesaj="Bu emir bir malzeme kartına bağlı değil; parça geçmişi tutulmaz." />;
  return (
    <Kart baslik="Öğrenilenler" simge="file">
      {ogrenilenler.isPending && <DurumKutusu durum="yukleniyor" />}
      {ogrenilenler.isError && <DurumKutusu durum="hata" hata={ogrenilenler.error} yenile={() => { void ogrenilenler.refetch(); }} />}
      {ogrenilenler.data && (
        <Tablo etiket="Parçanın öğrenilenleri" sutunlar={dersSutunlari} satirlar={ogrenilenler.data.dersler} satirAnahtari={(d) => d.id}
          bosMesaj="Bu parça için henüz öğrenilen not yok." />
      )}
    </Kart>
  );
}
