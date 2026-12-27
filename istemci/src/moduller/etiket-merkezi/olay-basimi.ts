import type { KayitTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { useBasim, type BasimCevabi } from './basim.tsx';
import { kayitYazicisi, olcuYazicilari, tasarimAnahtari, turOlcusu, type OlcuYazicisi } from './cihaz-yazicisi.ts';
import { kayitSablonTuru } from './kayit-secimi.ts';

// 5346: olay ekranı etiketi bu cihazda yazıcı seçili olmasa da basar: tek dokunuşluk yazıcı varsa ona, yoksa tarayıcının yazdırma
// penceresine. `sayfalar` ekrana konur (yazdırma penceresinin bastığı kâğıt odur). sor: az önce basıldıysa basmaz, durum 'sor' döner.
export function useOlaydanBasim(kayitTuru: KayitTuru): { tarayicidan: boolean; basiyor: boolean; bas: (id: number, sor: boolean) => Promise<BasimCevabi>; sayfalar: ReturnType<typeof useBasim>['sayfalar'] } {
  const { bas, basiyor, sayfalar } = useBasim();
  const dogrudan = kayitYazicisi(kayitTuru);
  const tur = kayitSablonTuru(kayitTuru);
  const olcu = turOlcusu(tur);
  const takili = olcuYazicilari()[olcu]?.olcu;
  const yazici: OlcuYazicisi = dogrudan ? { baglanti: 'ag', ...dogrudan } : { yaziciId: null, yaziciAd: 'Bu bilgisayar', baglanti: 'tarayici', ...(takili ? { olcu: takili } : {}) };
  const sablonAnahtar = dogrudan?.sablonAnahtar ?? tasarimAnahtari(tur, olcu)!;
  return { tarayicidan: dogrudan === null, basiyor, sayfalar, bas: (id, sor) => bas({ sablonAnahtar, adet: 1, yazici, kayit: { tur: kayitTuru, idler: [id] } }, sor) };
}
