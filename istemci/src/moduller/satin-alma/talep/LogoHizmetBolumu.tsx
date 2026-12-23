import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { LogoHizmetAramaCevabi } from '#paylasilan/sozlesme/logo.ts';
import { Dugme, Rozet } from '../../../ortak/arayuz/index.ts';
import { api, ApiHatasi, hataIletisi } from '../../../ortak/veri/api.ts';

// 4540 (3): hizmet kalemi aranırken Logo'daki alınan hizmet kartları da gösterilir; yalnız okur. CORE'da aynı kodlu hizmet kartı varsa
// o seçilir; yoksa kalem Logo adıyla yazılır ve kart bekler (hizmet kartı Logo'dan CORE'a alınmaz; "Yeni kart aç" yeni kartı Logo adı ve koduyla dolu açar).
export type LogoHizmetKarti = LogoHizmetAramaCevabi['kartlar'][number];
export const LOGO_HIZMET_ARAMA_EN_AZ = 3;
const BEKLEME_MS = 800;

export function LogoHizmetBolumu({ metin, coredakiniSec, adiylaYaz, kartIsteYolu }: {
  metin: string;
  coredakiniSec: (k: LogoHizmetKarti) => void;
  adiylaYaz: (ad: string) => void;
  kartIsteYolu: (k: LogoHizmetKarti) => string;
}) {
  const q = metin.trim();
  const [beklenen, beklenenYaz] = useState('');
  useEffect(() => {
    const z = setTimeout(() => beklenenYaz(q), BEKLEME_MS);
    return () => clearTimeout(z);
  }, [q]);
  const bul = useQuery({
    queryKey: ['satin-alma', 'logo-hizmet-ara', beklenen],
    enabled: beklenen === q && q.length >= LOGO_HIZMET_ARAMA_EN_AZ,
    retry: false,
    queryFn: () => api.get<LogoHizmetAramaCevabi>(`/logo/hizmet-ara?${new URLSearchParams({ q: beklenen }).toString()}`),
  });
  if (q.length < LOGO_HIZMET_ARAMA_EN_AZ) return null;
  // Logo kapalıysa, köprü tanımlı değilse ya da yetki yoksa bölüm çizilmez; CORE listesi aynen kalır.
  if (bul.data && (bul.data.durum === 'kapali' || bul.data.durum === 'ortam-degiskeni-yok')) return null;
  if (bul.error instanceof ApiHatasi && bul.error.durum === 403) return null;

  let govde;
  if (beklenen !== q || bul.isPending) {
    govde = <div className="sa-talep-logo-bas"><strong>Logo hizmet kartlarında aranıyor…</strong></div>;
  } else if (bul.isError || bul.data.durum !== 'tamam') {
    const ileti = bul.data ? bul.data.ileti ?? '' : hataIletisi(bul.error, "Logo'ya ulaşılamadı");
    govde = (
      <div className="sa-talep-logo-bas">
        <span className="sa-talep-not" role="alert">{bul.data?.durum === 'eski' ? ileti : `Logo'ya ulaşılamadı. ${ileti}`}</span>
        {bul.data?.durum !== 'eski' && <Dugme simge="rotate" onClick={() => { void bul.refetch(); }}>Tekrar dene</Dugme>}
      </div>
    );
  } else if (bul.data.kartlar.length === 0) {
    govde = <div className="sa-talep-logo-bas"><span className="sa-talep-not">"{q}" Logo hizmet kartlarında da yok.</span></div>;
  } else {
    govde = (
      <>
        <div className="sa-talep-logo-bas"><strong>Logo hizmet kartları</strong></div>
        <ul className="sa-talep-logo-liste">
          {bul.data.kartlar.map((k) => (
            <li key={k.logoKayitNo} className="sa-talep-logo-satir">
              <span className="sa-talep-logo-kimlik">
                <strong>{k.ad ?? k.kod}</strong>
                <small><span className="sa-talep-no">{k.kod}</span> · Hizmet</small>
              </span>
              <span className="sa-talep-logo-eylem">
                {k.coreda ? (
                  <>
                    <Rozet ton="tamam">CORE'da</Rozet>
                    <Dugme simge="check" aria-label={`${k.kod} seç`} onClick={() => coredakiniSec(k)}>Seç</Dugme>
                  </>
                ) : (
                  <>
                    <Dugme aria-label={`${k.kod} adıyla yaz`} onClick={() => adiylaYaz(k.ad ?? k.kod)}>Adıyla yaz</Dugme>
                    <a className="sa-talep-bag" href={kartIsteYolu(k)} target="_blank" rel="noopener">Yeni kart aç</a>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <section className="sa-talep-logo" aria-label="Logo hizmet kartları" aria-busy={bul.isFetching} onMouseDown={(o) => o.preventDefault()}>
      {govde}
    </section>
  );
}
