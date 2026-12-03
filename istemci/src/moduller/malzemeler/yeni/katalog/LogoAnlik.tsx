import { useState } from 'react';
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LogoAnlikDurumuCevabi, LogoKartAnlikCevabi } from '#paylasilan/sozlesme/logo-ek.ts';
import { Dugme, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';

// 4172-7: malzeme kartının "Logo'da" bölümünde birimler ve ambar başına stok, "Logo'dan şimdi oku" denince köprüden okunur (yalnız GET,
// CORE'a yazılmaz). Anahtar kapalıysa düğme yoktur. Okunan stok aynadaki tablonun yerine aynı biçimde gösterilir.

type Stok = NonNullable<LogoKartAnlikCevabi['stok']>;
const HATA = 'Logo\'ya şu an ulaşılamıyor; okunamadı. Biraz sonra yeniden deneyin, sorun sürerse sistem yöneticisine haber verin.';
const sayi = (m: string): string => Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 6 });

export function useAnlikAcik(): boolean {
  const d = useQuery({ queryKey: ['logo', 'malzeme-anlik-durum'], queryFn: () => api.get<LogoAnlikDurumuCevabi>('/logo/malzeme-anlik/durum'), staleTime: 60_000 });
  return d.data?.acik === true;
}

function Birimler({ birimler }: { birimler: LogoKartAnlikCevabi['birimler'] }) {
  const ana = birimler.find((b) => b.ana);
  if (birimler.length === 0) return <p className="tc-mk-soluk">Logo'da bu kartın birim seti satırı yok.</p>;
  return (
    <ul className="tc-mk-logo-birimler" aria-label="Logo birimleri">
      {birimler.map((b) => (
        <li key={b.kod}>
          <span className="tc-mk-kod">{b.kod}</span>
          {b.ad && <small className="tc-mk-soluk"> {b.ad}</small>}
          {b.ana ? <Rozet ton="bilgi" gorunum="cizgi">ana birim</Rozet>
            : ana && <small> · {sayi(b.carpan1)} {b.kod} = {sayi(b.carpan2)} {ana.kod}</small>}
        </li>
      ))}
    </ul>
  );
}

export function LogoAnlik({ kod, tablo, ayna }: { kod: string; tablo: (stok: Stok) => ReactNode; ayna: ReactNode }) {
  const [istendi, istendiYaz] = useState(false);
  const okunan = useQuery({
    queryKey: ['logo', 'kart-anlik', kod],
    enabled: istendi,
    queryFn: () => api.get<LogoKartAnlikCevabi>(`/logo/malzeme-karti/${encodeURIComponent(kod)}/anlik`),
    staleTime: Infinity,
    gcTime: 0,
  });
  const oku = (
    <Dugme simge="rotate" disabled={istendi && okunan.isFetching} onClick={() => { if (istendi) void okunan.refetch(); else istendiYaz(true); }}>
      Logo'dan şimdi oku
    </Dugme>
  );
  if (!istendi) {
    return (
      <>
        {ayna}
        <div className="tc-mk-logo-oku">
          {oku}
          <p className="tc-mk-logo-kaynak"><span>Birimler ve ambar stoğu Logo'dan anlık okunur</span></p>
        </div>
      </>
    );
  }
  if (okunan.isPending) return <>{ayna}<p className="tc-mk-soluk">Logo'dan okunuyor…</p></>;
  const d = okunan.data;
  if (okunan.isError || !d || d.durum !== 'tamam' || d.stok === null) {
    const ileti = okunan.isError ? hataIletisi(okunan.error, HATA) : d?.durum === 'hata' ? HATA : (d?.ileti ?? HATA);
    return (
      <>
        {ayna}
        <div className="tc-mk-uyari" data-ton="hata" role="alert">
          <Simge ad="alert" />
          <span>{ileti}{d?.durum === 'hata' && d.ileti && <small className="tc-mk-soluk"> {d.ileti}</small>}</span>
          <Dugme simge="rotate" onClick={() => { void okunan.refetch(); }}>Yeniden dene</Dugme>
        </div>
      </>
    );
  }
  return (
    <>
      {tablo(d.stok)}
      <h3>Birimler</h3>
      <Birimler birimler={d.birimler} />
      <div className="tc-mk-logo-oku">{oku}</div>
    </>
  );
}
