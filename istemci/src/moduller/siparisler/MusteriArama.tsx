import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { FirmaSecimCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { useFirmaLogoSecimi } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { sorguMetni } from '../../ortak/veri/liste-durumu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AramaKutusu } from './AramaKutusu.tsx';
import type { SecilenFirma } from './FirmaSecici.tsx';

const TUR_ADI: Readonly<Record<string, string>> = { musteri: 'Müşteri', ikisi: 'İki yönlü' };
const firmaMetni = (f: { kod: string | null; ad: string }): string => (f.kod ? `${f.kod} · ${f.ad}` : f.ad);
const LOGO_ONEKI = 'logo:';

interface Ozellikler {
  deger: SecilenFirma | null;
  degistir: (firma: SecilenFirma | null) => void;
  hata?: string;
  // 4424: liste sütun süzgecinde "Firma" etiketiyle, zorunsuz.
  etiket?: string;
  zorunlu?: boolean;
  // 4515: forma firma seçen aramada Logo carileri "Al" ile gelir; liste süzgecinde gelmez (süzgeç firma açmaz).
  logodanAl?: boolean;
}

// 3400-1: teklifte müşteri tek kutudan yazılıp listeden seçilir; firma kimlikle gider (adla eşleme yok). Yazmak seçimi bırakır.
export function MusteriArama({ deger, degistir, hata, etiket = 'Müşteri', zorunlu = true, logodanAl = true }: Ozellikler) {
  const [metin, metinYaz] = useState(deger?.ad ?? '');
  const [ara, araYaz] = useState('');
  useEffect(() => {
    const sayac = setTimeout(() => araYaz(deger !== null && metin === deger.ad ? '' : metin.trim()), 300);
    return () => clearTimeout(sayac);
  }, [metin, deger]);

  const firmalar = useQuery({
    queryKey: anahtarlar.firmaSecimi(ara),
    queryFn: () => api.get<FirmaSecimCevabi>(`/musteri-tedarikci/firmalar/secim${sorguMetni({ ara, tur: 'musteri' })}`),
  });
  const liste = firmalar.data?.firmalar ?? [];
  // 4515 madde 6: Logo'da da doğrudan aranır; CORE'da olmayan cari listenin altında "Logo · Al" ile gelir, seçilince firma formu Logo
  // bilgileriyle açılır, kayıtla firma seçili döner. Logo bağlı değilse ya da kişi firma yazamıyorsa CORE araması sürer, not yazılır.
  const logo = useFirmaLogoSecimi(logodanAl ? ara : '', {
    tur: 'musteri',
    alindiSonra: (f) => { const ad = firmaMetni(f); metinYaz(ad); degistir({ id: f.id, ad }); },
  });
  const coreNotu = firmalar.isError ? 'Müşteriler alınamadı.' : firmalar.isPending ? 'Aranıyor'
    : liste.length === 0 && logo.secenekler.length === 0 && !logo.araniyor ? (logodanAl && logo.ileti === null && ara.length >= 3 ? 'Eşleşen müşteri yok; Logo\'da da yok.' : 'Eşleşen müşteri yok.')
      : undefined;
  const notlar = [coreNotu, logo.ileti].filter((x): x is string => x !== undefined && x !== null);
  const not = notlar.length === 0 ? undefined : notlar.join(' ');

  // Seçili müşteriyle yazılmış ama seçilmemiş metin ayrı görünsün; kayıt anında değil, yazarken.
  const ipucu = deger !== null ? 'Seçili müşteri' : metin.trim() !== '' ? 'Listeden seçin; yazılan metin kaydedilmez.' : undefined;

  return (
    <>
    <AramaKutusu
      etiket={etiket}
      zorunlu={zorunlu}
      placeholder="Kod ya da ad yazın"
      metin={metin}
      yaz={(m) => { metinYaz(m); if (deger !== null) degistir(null); }}
      secenekler={[
        ...liste.map((f) => ({ anahtar: String(f.id), kod: f.kod, ad: f.ad, ek: TUR_ADI[f.tur] ?? '' })),
        ...logo.secenekler.map((c) => ({ anahtar: `${LOGO_ONEKI}${String(c.logoKayitNo)}`, kod: c.kod, ad: c.ad, ek: 'Logo · Al' })),
      ]}
      sec={(s) => {
        if (s.anahtar.startsWith(LOGO_ONEKI)) {
          const c = logo.secenekler.find((x) => `${LOGO_ONEKI}${String(x.logoKayitNo)}` === s.anahtar);
          if (c !== undefined) logo.al(c);
          return;
        }
        const f = liste.find((x) => String(x.id) === s.anahtar);
        if (f === undefined) return;
        const ad = firmaMetni(f);
        metinYaz(ad);
        degistir({ id: f.id, ad });
      }}
      {...(not === undefined ? {} : { not })}
      {...(hata === undefined ? {} : { hata })}
      {...(ipucu === undefined ? {} : { ipucu })}
    />
    {logo.pencere}
    </>
  );
}
