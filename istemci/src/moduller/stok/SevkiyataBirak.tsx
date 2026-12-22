// 4655 D4, 4699: depo emre bağlı ürünü ya da fason gidişini sevkiyat planlamayı beklemeden bırakır (Tüm işlerdeki komut, taşıma seçilir).
// Depo işleri ve Üretim emri işleri aynı pencereyi açar.
import { useRef, useState, type ReactNode } from 'react';
import { isEmriNumarasi } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, Pencere } from '../../ortak/arayuz/index.ts';
import { korumaliPost, useIslem, useStokKomutu } from './ortak.tsx';

export interface BirakIstegi { anahtar: string; baslik: string; fason: boolean }
export const fasonBirakIstegi = (s: IsSatiri): BirakIstegi | null => (s.birak == null ? null : {
  anahtar: s.birak, fason: true,
  baslik: [s.emir && s.emir.opNo !== null ? isEmriNumarasi(s.emir.no, s.emir.opNo) : s.no, s.malzeme, s.miktar === null ? null : `${s.miktar.replace('.', ',')} ${s.birim ?? 'adet'}`, s.nereye].filter(Boolean).join(' · '),
});

// Fasonu firma alacaksa kalem hemen son çıkış listesine düşer: çıkış yetkisi olana o liste açılır (firmaAlinca).
export function useSevkiyataBirak(firmaAlinca: () => void): { ac: (b: BirakIstegi) => void; pencere: ReactNode } {
  const [birak, setBirak] = useState<BirakIstegi | null>(null);
  const cikisYapar = useIslem('stok.cikis');
  const firmaAlir = useRef(false);
  const k = useStokKomutu((g: { anahtar: string; tasima: 'biz' | 'firma' }) => korumaliPost('/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [g.anahtar], tasima: g.tasima }),
    'Sevkiyata bırakıldı.', () => { setBirak(null); if (firmaAlir.current && cikisYapar) firmaAlinca(); });
  const secenek = (tasima: 'biz' | 'firma', simge: 'truck' | 'building', ad: string) => (
    <Dugme simge={simge} yukleniyor={k.komut.isPending && k.komut.variables?.tasima === tasima} onClick={() => {
      if (birak === null) return;
      firmaAlir.current = birak.fason && tasima === 'firma';
      k.komut.mutate({ anahtar: birak.anahtar, tasima });
    }}>{ad}</Dugme>
  );
  return {
    ac: setBirak,
    pencere: (
      <>
        {k.onayPenceresi}
        {birak && (
          <Pencere acik kapat={() => setBirak(null)} baslik={birak.fason ? 'Fasona gönder' : 'Sevkiyata bırak'}>
            <p className="tc-stok-bilgi">{birak.baslik}{birak.fason
              ? '. Taşımayı seçin: firma alırsa hemen son çıkışa düşer, biz götürürsek sevkiyat aracını bekler.'
              : ': sevkiyat planlamayı beklemeden bırakılır. Taşımayı seçin.'}</p>
            <div className="tc-stok-eylem">
              {/* Taşımanın varsayılanı yok: iki seçenek eşit ağırlıkta (yanlış seçim sevkiyatı yanıltır). */}
              {secenek('biz', 'truck', 'Biz götürürüz')}
              {secenek('firma', 'building', 'Firma alır')}
            </div>
          </Pencere>
        )}
      </>
    ),
  };
}
