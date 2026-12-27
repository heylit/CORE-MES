import { useQuery } from '@tanstack/react-query';
import type { Vector3 } from 'three';
import type { MarkalamaModelleriCevabi, MarkalamaTanimi } from '#paylasilan/sozlesme/markalama.ts';
import { DurumKutusu, Secim } from '../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { Markalama3B, type SahneMarkasi } from './Markalama3B.tsx';
import { ikiliOku } from './veri.ts';

type ModelBagi = MarkalamaTanimi['model'];

const dosyaIletisi = (hata: unknown): string =>
  hata instanceof ApiHatasi && hata.durum === 404 ? 'Model bu arada eskidi ya da kaldırıldı; sayfayı yenileyin.' : hataIletisi(hata, 'Model dosyası okunamadı.');

// Model, malzemeye bağlı çizim belgesinin revizyonudur (Çizim Merkezi); tanım belge ve revizyon harfini kimlik olarak tutar,
// ekranda harf değil revizyon kodu görünür (2138-2).
export function ModelPaneli({ malzemeId, model, modelSec, markalar, secili, yerSec }: {
  malzemeId: number;
  model: ModelBagi;
  modelSec?: (m: ModelBagi) => void;
  markalar: readonly SahneMarkasi[];
  secili: number | null;
  yerSec?: (nokta: Vector3, normal: Vector3) => void;
}) {
  const modeller = useQuery({
    queryKey: anahtarlar.modeller(malzemeId),
    queryFn: () => api.get<MarkalamaModelleriCevabi>(`/markalama/malzemeler/${malzemeId}/modeller`),
    retry: false,
  });
  const secenekler = modeller.data?.modeller ?? [];
  const aktif = model === null ? undefined : secenekler.find((s) => s.belgeId === model.belgeId && s.harf === model.revizyon);
  const dosya = useQuery({
    queryKey: anahtarlar.modelDosyasi(malzemeId, aktif?.belgeId ?? 0, aktif?.revizyonId ?? 0),
    queryFn: ({ signal }) => ikiliOku(`/markalama/malzemeler/${malzemeId}/modeller/${aktif!.belgeId}/revizyonlar/${aktif!.revizyonId}/dosya`, signal),
    enabled: aktif !== undefined,
    staleTime: Infinity,
    retry: false,
  });

  if (modeller.isPending) return <DurumKutusu durum="yukleniyor" mesaj="Modeller okunuyor" />;
  if (modeller.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(modeller.error, 'Malzemenin modelleri okunamadı.')} />;

  return (
    <div className="tc-mrk-model-panel">
      {modelSec && (
        <Secim
          etiket="3B model"
          ipucu={secenekler.length > 0 ? 'Yer, seçilen revizyonun üstünde işaretlenir.' : modeller.data.taslakGorur
            ? 'Bu malzemeye bağlı model yok; Çizim Merkezi\'nden STEP ya da STL ekleyin.' : 'Size açık model yok; taslak model yayınlanınca burada görünür.'}
          secenekler={secenekler.map((s) => ({ deger: `${s.belgeId}:${s.harf}`, baslik: `${s.belgeAdi} · ${s.revKodu ? `Rev ${s.revKodu}` : 'Kodsuz revizyon'}${s.durum === 'taslak' ? ' (taslak)' : ''}` }))}
          bosSecenek="Model yok"
          value={model === null ? '' : `${model.belgeId}:${model.revizyon}`}
          onChange={(o) => {
            const s = secenekler.find((x) => `${x.belgeId}:${x.harf}` === o.target.value);
            modelSec(s ? { belgeId: s.belgeId, revizyon: s.harf } : null);
          }}
        />
      )}
      {model !== null && aktif === undefined && (
        <DurumKutusu durum="hata" mesaj={modeller.data.taslakGorur
          ? 'Tanımdaki model revizyonu artık yok ya da eskidi; yeni revizyonu seçip yerleri yeniden işaretleyin.'
          : 'Tanımdaki model size açık değil ya da eskidi; tanımı yapana sorun.'} />
      )}
      {model === null && !modelSec && <DurumKutusu durum="bos" mesaj="Bu tanıma model bağlanmamış." />}
      {aktif && dosya.isPending && <DurumKutusu durum="yukleniyor" mesaj="Model indiriliyor" />}
      {aktif && dosya.isError && <DurumKutusu durum="hata" mesaj={dosyaIletisi(dosya.error)} />}
      {aktif && dosya.data && (
        <Markalama3B veri={dosya.data} bicim={aktif.bicim} markalar={markalar} secili={secili} {...(yerSec ? { yerSec } : {})} />
      )}
    </div>
  );
}
