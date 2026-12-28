import { z } from 'zod';

// 5455: hizmete (fasona) giden parçanın hâli. Kart adı parçanın hangi operasyondan çıktığını söylemez: ham malzemesiyle izlenen parça rota
// boyunca hammadde kartıyla durur. Hâl iş emrinin rotasından ve gidiş, dönüş kayıtlarından okunur; iş emri olmayan hizmette bilinmez.
export const FASON_PARCA_DURUMLARI = ['gidecek', 'firmada', 'dondu', 'hurda'] as const;
export const fasonParcaHaliSemasi = z.object({
  // Hizmetin kendisi: parçayı dışarıda işleyen adım.
  adim: z.object({ opNo: z.number().int(), ad: z.string() }),
  // Parçayı bu adıma veren operasyonlar (birleştirmede dal başına bir tane). Boş: parça bu emirde operasyon görmeden gider.
  gectigi: z.array(z.object({ opNo: z.number().int(), ad: z.string() })),
  // Giden parça bu operasyonlardan çıkmış mı; önceki operasyon sürerken henüz çıkmamıştır.
  cikti: z.boolean(),
  // Partilere bölünmüş emirde gidiş partilerin adımına yazılır; durum buradan söylenemez (null).
  durum: z.enum(FASON_PARCA_DURUMLARI).nullable(),
  // Firmada duran adet; firmada değilse null.
  adet: z.number().int().nullable(),
});
export type FasonParcaHali = z.output<typeof fasonParcaHaliSemasi>;
