// 4655 D4: depo emre bağlı ürünü sevkiyat planlamayı beklemeden bırakır (Tüm işlerdeki komut, taşıma seçilir). Fason gidişinin
// penceresi ayrıdır (FasonGonder); Depo işleri ve Üretim emri işleri ikisini de buradan açar.
import { useState, type ReactNode } from 'react';
import { Dugme, Pencere } from '../../ortak/arayuz/index.ts';
import { useFasonGonder, type FasonGonderimi } from './FasonGonder.tsx';
import { korumaliPost, useStokKomutu } from './ortak.tsx';

export interface UrunBirakma { anahtar: string; baslik: string }
export type BirakIstegi = { urun: UrunBirakma } | { fason: FasonGonderimi };

export function useSevkiyataBirak(): { ac: (b: BirakIstegi) => void; pencere: ReactNode } {
  const [birak, setBirak] = useState<UrunBirakma | null>(null);
  const fason = useFasonGonder();
  const k = useStokKomutu((g: { anahtar: string; tasima: 'biz' | 'firma' }) => korumaliPost('/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [g.anahtar], tasima: g.tasima }),
    'Sevkiyata bırakıldı.', () => setBirak(null));
  const secenek = (tasima: 'biz' | 'firma', simge: 'truck' | 'building', ad: string) => (
    <Dugme simge={simge} yukleniyor={k.komut.isPending && k.komut.variables?.tasima === tasima}
      onClick={() => { if (birak !== null) k.komut.mutate({ anahtar: birak.anahtar, tasima }); }}>{ad}</Dugme>
  );
  return {
    ac: (b) => { if ('fason' in b) fason.ac(b.fason); else setBirak(b.urun); },
    pencere: (
      <>
        {fason.pencere}
        {k.onayPenceresi}
        {birak && (
          <Pencere acik kapat={() => setBirak(null)} baslik="Sevkiyata bırak">
            <p className="tc-stok-bilgi">{birak.baslik}: sevkiyat planlamayı beklemeden bırakılır. Taşımayı seçin.</p>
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
