import { useQuery } from '@tanstack/react-query';
import type { ButceBirimleriCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { Secim } from '../../../ortak/arayuz/index.ts';
import { api } from '../../../ortak/veri/api.ts';
import { kategoriKalemi } from './donustur.ts';
import { GIDER_KALEMLERI, kalemAdi } from './plan/yil-butcesi.ts';

const kalemSecenekleri = GIDER_KALEMLERI.map(([deger, baslik]) => ({ deger, baslik }));

// 4947 madde 22: giderin birimi ve yıllık bütçedeki kalemi; ikisi de isteğe bağlıdır. Kategorisi bütçeye girmeyen giderde çizilmez.
export function ButceAlanlari({ kategori, birim, kalem, degis, hata = () => undefined, pasif = false }: {
  kategori: string; birim: string; kalem: string; degis: (yama: { birim?: string; kalem?: string }) => void; hata?: (alan: 'birim' | 'kalem') => string | undefined; pasif?: boolean;
}) {
  const sorgu = useQuery({ queryKey: ['finans', 'butce-birimleri'], queryFn: () => api.get<ButceBirimleriCevabi>('/finans/butce-birimleri') });
  const kendiKalemi = kategoriKalemi(kategori);
  if (kendiKalemi === null) return null;
  const birimler = (sorgu.data?.birimler ?? []).map((b) => ({ deger: String(b.no), baslik: b.ad }));
  // Kayıtta duran birimin departmanı kapatılmışsa listede yoktur; seçili değer boş görünmesin.
  if (birim !== '' && !birimler.some((b) => b.deger === birim)) birimler.push({ deger: birim, baslik: sorgu.isPending ? 'Yükleniyor' : sorgu.isError ? `Departman ${birim}` : `Kapatılmış departman (${birim})` });
  return (
    <>
      <Secim
        etiket="Birim" value={birim} disabled={pasif} hata={hata('birim')} bosSecenek="Birim yok" secenekler={birimler} onChange={(e) => degis({ birim: e.target.value })}
        {...(sorgu.isError ? { ipucu: 'Birim listesi alınamadı.' } : {})}
      />
      <Secim
        etiket="Bütçe kalemi" value={kalem} disabled={pasif} hata={hata('kalem')} bosSecenek={`Kategoriden: ${kalemAdi(kendiKalemi).split(' (')[0]}`} secenekler={kalemSecenekleri}
        onChange={(e) => degis({ kalem: e.target.value })}
      />
    </>
  );
}
