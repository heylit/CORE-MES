import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';

// 4423: "Yeni ..." formu ayrı sayfa değildir; listenin sayfasında, listenin yerinde açılır (4423 a). Adres ?yeni=1 taşır: geri tuşu
// formu kapatır, eski adresler ve komutlar buraya yönlenir. Yazamayan için ?yeni=1 liste olarak kalır (düğmesi de yoktur).
export function useYeniForm(izinli: boolean): { acik: boolean; ac: () => void; kapat: () => void } {
  const [parametre, parametreYaz] = useSearchParams();
  return {
    acik: izinli && parametre.get('yeni') === '1',
    ac: () => { const p = new URLSearchParams(parametre); p.set('yeni', '1'); parametreYaz(p); },
    kapat: () => { const p = new URLSearchParams(parametre); p.delete('yeni'); parametreYaz(p, { replace: true }); },
  };
}

export function YeniFormDuzeni({ acik, form, liste }: { acik: boolean; form: () => ReactNode; liste: ReactNode }) {
  return <section className="tc-sp">{acik ? form() : liste}</section>;
}
