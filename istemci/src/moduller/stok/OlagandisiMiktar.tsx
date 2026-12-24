import type { MiktarOnayi, OlagandisiMiktar } from '#paylasilan/sozlesme/stok.ts';
import { AsimOnayi } from '../../ortak/arayuz/index.ts';
import { ApiHatasi } from '../../ortak/veri/api.ts';

// 4927: siparişsiz satırın miktarı malzemenin eski kabullerinin çok üstündeyse sunucu ONAY_GEREKLI ile durdurur ve iki sayıyı söyler.
export function olagandisiMiktarBilgisi(hata: unknown): readonly OlagandisiMiktar[] | null {
  if (!(hata instanceof ApiHatasi) || hata.govde.kod !== 'ONAY_GEREKLI') return null;
  const l = (hata.govde as { ayrinti?: { olagandisiMiktar?: unknown } | null }).ayrinti?.olagandisiMiktar;
  return Array.isArray(l) && l.length > 0 ? (l as OlagandisiMiktar[]) : null;
}

export function OlagandisiMiktarPenceresi({ satirlar, yukleniyor, onayla, vazgec }: {
  satirlar: readonly OlagandisiMiktar[] | null; yukleniyor: boolean; onayla: (onay: MiktarOnayi[]) => void; vazgec: () => void;
}) {
  const l = satirlar ?? [];
  return (
    <AsimOnayi acik={satirlar !== null} baslik="Miktar alışılmıştan çok büyük"
      aciklama="Bu mal kabul henüz kaydedilmedi. Fazladan yazılmış bir sıfır ya da miktar yerine yazılmış belge numarası olabilir. Miktar doğruysa kaydedin, değilse düzeltin."
      sutunlar={{ onceki: 'Bugüne dek en büyük kabul', simdiki: 'Yazılan miktar' }}
      satirlar={l.map((x) => ({ anahtar: String(x.malzemeId), ad: x.ad, onceki: x.enBuyuk, simdiki: x.miktar, fazla: null, birim: x.birim }))}
      onayMetni="Yine de kaydet" vazgecMetni="Düzelt" yukleniyor={yukleniyor}
      onayla={() => { onayla(l.map((x) => ({ malzemeId: x.malzemeId, miktar: x.miktar }))); }} vazgec={vazgec} />
  );
}
