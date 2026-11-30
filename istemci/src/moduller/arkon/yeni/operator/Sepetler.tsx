import { useState } from 'react';
import { Pencere, Simge } from '../../../../ortak/arayuz/index.ts';
import { sayi as sayiYaz } from '../cekirdek/bicim.ts';
import { CikanSepet, IstasyonSepetleri, useIsMalzemeDurumu, useIstasyonSepetiSayilari } from '../../baglanti.ts';

// Terminalin iki sepeti (745, karar 758 a; 317 b'nin yerine): gelen önceki istasyonun ürettiğidir (teslim al, çekme), çıkan burada
// üretilendir (sonraki istasyona, itme). Çip iki sayıyı söyler, dokununca sepetler açılır.
export function Sepetler({ istasyon, emirId }: { istasyon: string; emirId: number | null }) {
  const { istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  const sayi = useIstasyonSepetiSayilari(istasyonId, emirId);
  const [acikEmir, setAcikEmir] = useState<number | null>(null);
  if (istasyonId === null) return null;
  return (
    <>
      {emirId !== null && sayi !== null && (
        <button type="button" className="tc-ay1-malzeme-cip" data-ton={sayi.gelen > 0 ? 'bilgi' : undefined} onClick={() => setAcikEmir(emirId)}>
          <Simge ad="layers" boyut="k" /><span>Sepet</span><b>Gelen {sayi.gelen} · Çıkan {sayi.cikan}</b>
        </button>
      )}
      {acikEmir !== null && (
        <Pencere acik kapat={() => setAcikEmir(null)} baslik="Sepetler" tur="yan">
          <IstasyonSepetleri istasyonId={istasyonId} uretimEmriId={acikEmir} />
        </Pencere>
      )}
    </>
  );
}

// 1337 a: adım bitince biten emrin çıkan sepeti "İş emri tamamlandı" özetinin içindedir ("Sonraki istasyona"); ayrı pencere açılmaz.
// Terminal bu arada sıradaki işe geçse de özet biten emrin parçasını gösterir.
export function BitenSepet({ istasyon, emirId }: { istasyon: string; emirId: number }) {
  const { istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  return istasyonId === null ? null : <CikanSepet istasyonId={istasyonId} uretimEmriId={emirId} />;
}

// 3742, 3986 a: sayacın iki yanında ikinci tüp. Solda "Gelecek" (önceki istasyondan alınabilecek adet), sağda "Teslim edilecek" (burada
// üretilmiş, sonraki istasyona verilebilecek adet). Tüpün kendisi düğmedir (Teslim al, Teslim et); ad her genişlikte görünür, dar düzende
// kısa adı yazar. Düğme sepet penceresini açar; komutlar sepet satırlarınındır, yeni komut yoktur. Okunamazsa tüp boş kalır, sıfır yazılmaz.
export const SEPET_TUPU = {
  gelen: { ad: 'Gelecek', kisa: 'Gelecek', eylem: 'Teslim al', eylemKisa: 'Al', simge: 'download' },
  cikan: { ad: 'Teslim edilecek', kisa: 'Teslim ed.', eylem: 'Teslim et', eylemKisa: 'Et', simge: 'upload' },
} as const;
export function SepetTupu({ istasyon, emirId, urunKodu, yon, hedef }: { istasyon: string; emirId: number | null; urunKodu: string | null; yon: 'gelen' | 'cikan'; hedef: number }) {
  const { istasyonId } = useIsMalzemeDurumu(istasyon, emirId);
  const s = useIstasyonSepetiSayilari(istasyonId, emirId, urunKodu);
  const [acik, setAcik] = useState(false);
  const adet = s === null ? null : yon === 'gelen' ? s.gelenAdet : s.cikanAdet;
  const t = SEPET_TUPU[yon];
  const p = adet === null || !(hedef > 0) ? 0 : Math.round(Math.min(1, adet / hedef) * 100);
  const adetYazi = adet === null ? '' : sayiYaz(adet);
  const ton = adet !== null && adet > 0 ? (yon === 'gelen' ? 'bilgi' : 'tamam') : undefined;
  const govde = (
    <>
      <span className="tc-ay1-gosterge-ad"><span className="tc-ay1-tup-uzun">{t.ad}</span><span className="tc-ay1-tup-kisa" aria-hidden="true">{t.kisa}</span></span>
      <span className="tc-ay1-gosterge-cubuk" aria-hidden="true">
        <svg viewBox="0 0 10 100" preserveAspectRatio="none"><rect className="tc-ay1-dolgu-dikey" x="0" y={100 - p} width="10" height={p} /><rect className="tc-ay1-dolgu-yatay" x="0" y="0" width={p / 10} height="100" /></svg>
      </span>
      <b className="tc-ay1-mono">{adetYazi}</b>
    </>
  );
  const acilir = istasyonId !== null && emirId !== null;
  return (
    <>
      {acilir ? (
        <button type="button" className="tc-ay1-gosterge tc-ay1-tup" data-yon={yon} data-ton={ton}
          aria-label={`${t.eylem}: ${t.ad.toLocaleLowerCase('tr-TR')} ${adetYazi} adet`} onClick={() => setAcik(true)}>
          {govde}
          <span className="tc-ay1-tup-eylem"><span className="tc-ay1-tup-uzun">{t.eylem}</span><span className="tc-ay1-tup-kisa">{t.eylemKisa}</span><Simge ad="chev-right" boyut="k" /></span>
        </button>
      ) : (
        <div className="tc-ay1-gosterge tc-ay1-tup" data-yon={yon} data-ton={ton} data-bos={adet === null ? '' : undefined} role="group" aria-label={`${t.ad} ${adetYazi} adet`}>{govde}</div>
      )}
      {acik && acilir ? (
        <Pencere acik kapat={() => setAcik(false)} baslik="Sepetler" tur="yan">
          <IstasyonSepetleri istasyonId={istasyonId} uretimEmriId={emirId} />
        </Pencere>
      ) : null}
    </>
  );
}
