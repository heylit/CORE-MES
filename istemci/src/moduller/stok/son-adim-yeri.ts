import type { IstasyonSepetiSatiri, SonAdimYeri, Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { OkutSecenegi } from './OkutSecici.tsx';
import { teslimeUygun } from './sepet-kalitesi.ts';
import { alanSecenegi } from './sevkiyat-alani-metni.ts';

// 5440: rotası biten parçanın bırakılacağı yerler. İşim, sepet satırı, kart ekranı ve Başka yere teslim et aynı listeyi buradan okur.
export const DEPO_RAFA_KOYSUN = 'Depo rafa koysun';
export const DEPODA_NOTU = "Parçalar depoda; rafa yerleştirme Depo işleri'nde.";
export const YER_YOK = "Bırakılacak yer tanımlı değil. Fabrika Haritası'nda sevkiyat alanı çizilince burada çıkar; şimdilik parça istasyonda kalır.";

export type SonAdimSatiri = Pick<IstasyonSepetiSatiri, 'sonraki' | 'sonrakiYok' | 'koken' | 'kaliteDurumu' | 'depoda'>;
// Yalnız burada bitmiş ürün: geri verilen hammadde, işi atanmamış ya da fasona gidecek parça bu listeyi görmez.
export const sonAdimMi = (x: SonAdimSatiri): boolean => x.sonraki === null && x.sonrakiYok === 'son-adim' && x.koken === 'uretim' && teslimeUygun(x);
// Depodaki parçanın gideceği tek başka yer sevkiyat alanıdır.
export const satirinYerleri = (kutu: Pick<TeslimKutusuCevabi, 'sonAdimYerleri'> | undefined, x: SonAdimSatiri): SonAdimYeri[] =>
  (sonAdimMi(x) ? kutu?.sonAdimYerleri ?? [] : []).filter((y) => x.depoda === undefined || y.tur === 'sevkiyat');

export const sonAdimYeriAdi = (y: Pick<SonAdimYeri, 'tur' | 'ad' | 'kod'>): string => (y.tur === 'raf' ? DEPO_RAFA_KOYSUN : y.ad ?? y.kod);
// Sevkiyat alanında ve depoya geçen parçada teslim alacak kişi beklenmez: bırakıldığı an oradadır.
export const birakilir = (y: Pick<SonAdimYeri, 'tur'> | undefined): boolean => y?.tur === 'sevkiyat' || y?.tur === 'raf';

export const konumDegeri = (y: Pick<SonAdimYeri, 'konumId'>): string => `k:${String(y.konumId)}`;
export const degerinYeri = (yerler: readonly SonAdimYeri[], deger: string): SonAdimYeri | undefined => yerler.find((y) => konumDegeri(y) === deger);
// Tek yer varsa seçilidir; birden çoksa kişi seçer.
export const tekYer = (yerler: readonly SonAdimYeri[]): string => (yerler.length === 1 ? konumDegeri(yerler[0]!) : '');

const GRUP: Record<SonAdimYeri['tur'], string> = { sevkiyat: 'Sevkiyat', raf: 'Depo', zemin: 'Depo', ara: 'Ara alan' };
export const sonAdimSecenekleri = (yerler: readonly SonAdimYeri[]): OkutSecenegi[] => yerler.map((y) => ({
  deger: konumDegeri(y), grup: GRUP[y.tur], baslik: sonAdimYeriAdi(y),
  alt: y.tur === 'raf' ? 'Parça depoya geçer; gözünü depocu seçer' : [y.kod === y.ad || y.ad === null ? null : y.kod, y.yer].filter(Boolean).join(' · ') || null,
}));
// Açılır listede tek satırlık ad.
export const yerSecenegi = (y: SonAdimYeri): string => (y.tur === 'raf' ? DEPO_RAFA_KOYSUN : alanSecenegi({ ad: y.ad ?? y.kod, kod: y.kod, yer: y.yer }));

// Yanlış yere bırakan, süre içinde kendi bıraktığını geri alır; parça oradan ayrıldıysa sunucu nedenini söyler.
export const birakmaGeriAlinir = (t: Pick<Teslim, 'durum' | 'okutarak' | 'itiraz' | 'itirazSonu' | 'kaynak' | 'hedef'>, simdi: number): boolean =>
  t.durum === 'teslim' && t.okutarak === true && !t.itiraz && !!t.itirazSonu && Date.parse(t.itirazSonu) > simdi && t.kaynak.istasyonId !== null && t.hedef.istasyonId === null;
