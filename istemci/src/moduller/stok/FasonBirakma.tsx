import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { FasonBirakmasi, FasonGeriCekGovdesi, IstasyonSepetiSatiri } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, OnayPenceresi } from '../../ortak/arayuz/index.ts';
import { yenidenDenenebilirMi, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { HaritadaGoster } from '../atolye/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FasonTasimaPenceresi, type FasonTasimaYeri } from './FasonTasima.tsx';
import { zamanMetni } from './gorunum.ts';
import { korumaliPost, useStokKomutu } from './ortak.tsx';
import type { FasonAdimi } from './sepet-kalitesi.ts';
import { alanlarMetni, alanMetni } from './sevkiyat-alani-metni.ts';

// 5415: fasona gidecek parça için operatörün iki yolu ve bıraktıkları. Sepet satırı, sade kart ve İşim aynı parçayı çizer; pencereyi açan
// ekran tutar, çünkü terminal pencere açıkken okutmayı durdurur.
export type FasonIslemi = { tur: 'bırak' | 'götür'; isEmriId: number; yer: FasonTasimaYeri } | { tur: 'geri-cek'; birakma: FasonBirakmasi };

// birakilabilir sunucudan yalnız burada açık bırakma varken gelir; yoksa parçanın hiçbiri bırakılmamıştır.
export function FasonBirakma({ istasyonId, x, f, kilitli, ac, kim = null }: {
  istasyonId: number; x: IstasyonSepetiSatiri; f: FasonAdimi; kilitli: boolean; ac: (i: FasonIslemi) => void; kim?: string | null;
}) {
  const birakmalar = f.birakmalar ?? [];
  const kalan = f.birakilabilir ?? null;
  const yer = { istasyonId, malzemeId: x.malzemeId, statuId: x.statuId };
  const etiket = (ad: string) => (kim === null ? {} : { 'aria-label': `${ad}: ${kim}` });
  return (
    <div className="tc-stok-fason">
      {birakmalar.map((b) => (
        <div key={b.id} className="tc-stok-fason-yeri" data-birakildi="">
          <span className="tc-stok-fason-metin">
            <strong>{birakmaMetni(b)}</strong>
            <small>{[b.kisiAd, zamanMetni(b.zaman), b.etiketler.length === 0 ? null : `Etiket ${b.etiketler.join(', ')}`].filter((m) => m !== null).join(' · ')}</small>
            {b.eksikNedeni !== null && <small className="tc-stok-bilgi-uyari">Depo {b.alinan} adet aldı, {b.adet} adet sizde: {b.eksikNedeni}</small>}
          </span>
          {b.geriCekilir && <Dugme tur="ikincil" simge="back" disabled={kilitli} {...etiket('Geri çek')} onClick={() => { ac({ tur: 'geri-cek', birakma: b }); }}>Geri çek</Dugme>}
        </div>
      ))}
      {kalan === 0 && birakmalar.length === 0 && <span className="tc-stok-not">Bırakıldı; depo teslim alacak.</span>}
      {kalan !== 0 && (
        <>
          {kalan !== null && <span className="tc-stok-not">Bırakılmadı: {kalan} adet</span>}
          <div className="tc-stok-fason-yeri">
            <Dugme tur="birincil" simge="download" disabled={kilitli} {...etiket('Çıkış alanına bırak')} onClick={() => { ac({ tur: 'bırak', isEmriId: f.isEmriId, yer }); }}>Çıkış alanına bırak</Dugme>
            <span className="tc-stok-not">İstasyonun çıkış alanına bırakın; depo alacak.</span>
            {f.cikisAlani && <HaritadaGoster yer={{ cikisIstasyonId: istasyonId }}>Çıkış alanını haritada göster</HaritadaGoster>}
          </div>
          {f.alanlar.length > 0 && (
            <div className="tc-stok-fason-yeri">
              <Dugme tur="ikincil" simge="pallet" disabled={kilitli} {...etiket('Sevkiyat alanına götür')} onClick={() => { ac({ tur: 'götür', isEmriId: f.isEmriId, yer }); }}>Sevkiyat alanına götür</Dugme>
              <span className="tc-stok-not">{alanlarMetni(f.alanlar)}</span>
              {f.alanlar.length === 1 && <HaritadaGoster yer={{ alanId: f.alanlar[0]!.alanId }} />}
            </div>
          )}
        </>
      )}
    </div>
  );
}
export const birakmaMetni = (b: Pick<FasonBirakmasi, 'adet' | 'hedef'>): string =>
  (b.hedef === null ? `${String(b.adet)} adet çıkış alanında, depo alacak` : `${String(b.adet)} adet sevkiyat alanına götürüldü (${alanMetni(b.hedef)}), depo teslim alacak`);

export function FasonBirakmaPenceresi({ islem, kapat }: { islem: FasonIslemi; kapat: () => void }) {
  return islem.tur === 'geri-cek' ? <GeriCek b={islem.birakma} kapat={kapat} /> : <FasonTasimaPenceresi soz={islem.tur} isEmriId={islem.isEmriId} yer={islem.yer} kapat={kapat} />;
}
function GeriCek({ b, kapat }: { b: FasonBirakmasi; kapat: () => void }) {
  const istemci = useQueryClient();
  const [kaynakKimligi] = useState(yeniIstekKimligi);
  const { komut } = useStokKomutu(
    (g: FasonGeriCekGovdesi) => korumaliPost(`/stok/fason-devirleri/${String(b.id)}/geri-cek`, g).catch((h: unknown) => {
      // Reddedilen geri çekmede ekrandaki adet eskidir; yeni adet satırdan okunur. Sonucu bilinmeyen istek aynı kimlikle yinelenir.
      if (!yenidenDenenebilirMi(h)) { void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }); kapat(); }
      throw h;
    }), 'Bırakma geri çekildi; parça sizde.', kapat);
  return (
    <OnayPenceresi acik baslik="Bırakmayı geri çek" onayMetni="Geri çek" yukleniyor={komut.isPending} vazgec={kapat} onayla={() => { komut.mutate({ gorulenKalan: b.adet, kaynakKimligi }); }}>
      <p><strong>{b.adet} adet</strong> deponun listesinden çıkar ve yeniden sizde görünür.{b.etiketler.length === 0 ? '' : ' Etiketi parçanın üstünde kalır; yeniden bırakınca ikinci etiket basılmaz.'}</p>
    </OnayPenceresi>
  );
}
