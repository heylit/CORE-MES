import { useState, type ReactNode } from 'react';
import { CokSatir } from '../../ortak/arayuz/index.ts';
import { adresiAyir, type AyrilanAdres } from './adres-ayir.ts';

const KUTU_ADI: Record<keyof AyrilanAdres, string> = { adres: 'Adres', ilce: 'İlçe', il: 'İl', postaKodu: 'Posta kodu' };

/** Tek parça adres kutusu: yapıştırılan metni adres kutularına ayırır. Elle yazılan kutuyu ezmez, ezmediğini altında söyler. */
export function useAdresYapistir(d: AyrilanAdres, yaz: (parcalar: Partial<AyrilanAdres>) => void): { kutu: (autoFocus?: boolean) => ReactNode; elleYazildi: (alan: keyof AyrilanAdres, deger: string) => void } {
  const [metin, metinYaz] = useState('');
  // Metin boşalınca ya da tamamının yerine yenisi yapıştırılınca bütün kutular yenisinden dolar.
  const [elle, elleYaz] = useState<ReadonlySet<string>>(new Set());
  // Yeni metinden alınmayan kutular: eski sokak yeni ilçeyle sessizce kaydolmasın.
  const [korunan, korunanYaz] = useState<string[]>([]);
  const ayir = (m: string) => {
    metinYaz(m);
    korunanYaz([]);
    // Boşaltılan metin kutuları silmez; sıradaki metin hepsini yeniden doldurur.
    if (m.trim() === '') { elleYaz(new Set()); return; }
    const parcalar = Object.entries(adresiAyir(m)) as [keyof AyrilanAdres, string][];
    korunanYaz(parcalar.filter(([a, x]) => elle.has(a) && x !== '' && x !== d[a].trim()).map(([a]) => KUTU_ADI[a]));
    yaz(Object.fromEntries(parcalar.filter(([a]) => !elle.has(a))));
  };
  return {
    kutu: (autoFocus = false) => (
      <div className="tc-ozf-yapistir">
        <CokSatir
          etiket="Adresin tamamı" rows={2} autoFocus={autoFocus} data-enter-ilerler="" placeholder="E-postadan ya da belgeden yapıştırın" value={metin}
          ipucu={korunan.length === 0 ? undefined : `${korunan.join(', ')} elle yazıldı, metinden alınmadı.`}
          onPaste={(o) => { const k = o.currentTarget; if (k.value !== '' && k.selectionStart === 0 && k.selectionEnd === k.value.length) elleYaz(new Set()); }}
          onChange={(o) => { ayir(o.target.value); }}
        />
      </div>
    ),
    elleYazildi: (alan, deger) => { elleYaz((e) => new Set([...e].filter((x) => x !== alan).concat(deger.trim() === '' ? [] : alan))); },
  };
}
