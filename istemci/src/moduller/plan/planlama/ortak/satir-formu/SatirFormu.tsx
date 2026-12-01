import { useState, type FormEvent, type ReactNode } from 'react';
import './satir-formu.css';

// Tablonun altındaki "ekle" formu, ortak form düzeniyle (4088): alan Girdi/Secim ile (etiket üstte, hata alanın altında), düğme kendi
// satırında sağda. Alanlar dar kartta alta kayar; sayfa genişliğine değil kartın genişliğine uyar, çünkü form yarım genişlikteki kartta da durur.
export function SatirFormu({ ad, gonder, dugme, children }: {
  ad: string;
  gonder: (olay: FormEvent<HTMLFormElement>) => void;
  dugme: ReactNode;
  children: ReactNode;
}) {
  return (
    <form className="tc-psf" noValidate aria-label={ad} onSubmit={gonder}>
      <div className="tc-psf-alanlar">{children}</div>
      <div className="tc-psf-eylem">{dugme}</div>
    </form>
  );
}

export type SatirHatalari = Record<string, string>;

// Alan adı (input name) -> ileti. Gönderimde hatalıysa ilk hatalı alana odaklanır; değişen alanın hatası silinir.
export function useSatirHatalari() {
  const [hatalar, hataYaz] = useState<SatirHatalari>({});
  const goster = (form: HTMLFormElement, yeni: SatirHatalari): boolean => {
    hataYaz(yeni);
    const ilk = Object.keys(yeni)[0];
    if (ilk === undefined) return true;
    const alan = form.elements.namedItem(ilk);
    if (alan instanceof HTMLElement) alan.focus();
    return false;
  };
  const temizle = (ad: string) => {
    hataYaz((h) => {
      if (!(ad in h)) return h;
      const kalan = { ...h };
      delete kalan[ad];
      return kalan;
    });
  };
  return { hatalar, goster, temizle };
}
