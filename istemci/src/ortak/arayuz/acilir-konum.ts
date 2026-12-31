import { useLayoutEffect, useRef, type RefObject } from 'react';
import './acilir-konum.css';

export type AcilirYonu = 'asagi' | 'yukari';

// Açılır liste, kaydırılan ya da taşanı kesen bir kabın (tablo, kart) içinde konumlanınca kabın kenarında kesilir
// (kart 2094). Liste body'ye taşınır ve görüntüye göre sabit konumlanır; çapanın altında yer yetmiyor ve üstte daha çok
// yer varsa yukarı açılır. Yön açılışta bir kez seçilir: arama listeyi kısaltınca liste yer değiştirmez.
export function acilirYonu(altBosluk: number, ustBosluk: number, katmanBoyu: number): AcilirYonu {
  return altBosluk >= katmanBoyu || altBosluk >= ustBosluk ? 'asagi' : 'yukari';
}

const pikselDegiskeni = (el: Element, ad: string): number => Number.parseFloat(getComputedStyle(el).getPropertyValue(ad)) || 0;

// `beklenenBoy`: listesi sonradan yüklenen katmanın dolunca varacağı boy (--b-6 katı); yön yüklenmemiş kısa haline göre seçilirse dolan
// liste dar yerde kalırdı.
// Çapa açan düğmedir; katman `createPortal(..., document.body)` ile çizilen listedir ve `tc-acilir-katman` sınıfını taşır.
export function useAcilirKonum<C extends HTMLElement, K extends HTMLElement>(acik: boolean, beklenenBoy = 0): { capa: RefObject<C>; katman: RefObject<K> } {
  const capa = useRef<C>(null);
  const katman = useRef<K>(null);

  useLayoutEffect(() => {
    if (!acik) return undefined;
    let yon: AcilirYonu | null = null;
    const yerlestir = () => {
      const c = capa.current;
      const k = katman.current;
      if (!c || !k) return;
      const r = c.getBoundingClientRect();
      const pay = pikselDegiskeni(k, '--b-2');
      const ekranBoyu = window.innerHeight;
      const ekranEni = document.documentElement.clientWidth;
      // Liste alt düğmelere (Vazgeç, Kaydet) binmez: alttaki yer pencerenin düğme şeridinde ya da özetli formun alt çubuğunda biter (3978).
      // Yanda duran özet çapanın altında başlamaz, sayılmaz.
      const serit = c.closest('.tc-ozf')?.querySelector(':scope > .tc-ozf-ozet') ?? c.closest('.tc-pencere')?.querySelector(':scope > .tc-pencere-alt');
      const pencereAlti = serit?.getBoundingClientRect().top;
      const altSinir = pencereAlti !== undefined && pencereAlti > r.bottom ? Math.min(pencereAlti, ekranBoyu) : ekranBoyu;
      const alt = altSinir - r.bottom - pay * 2;
      const ust = r.top - pay * 2;
      yon ??= acilirYonu(alt, ust, Math.max(k.offsetHeight, pikselDegiskeni(k, '--b-6') * beklenenBoy));
      k.dataset.yon = yon;
      k.style.setProperty('--tc-acilir-x', `${String(Math.max(pay, Math.min(r.left, ekranEni - k.offsetWidth - pay)))}px`);
      k.style.setProperty('--tc-acilir-ust', `${String(r.bottom)}px`);
      k.style.setProperty('--tc-acilir-alt', `${String(ekranBoyu - r.top)}px`);
      // Kesirli boy, listenin sonuna kayan satırın kenarını keserdi.
      k.style.setProperty('--tc-acilir-sigar', `${String(Math.max(Math.floor(yon === 'asagi' ? alt : ust), 0))}px`);
    };
    yerlestir();
    window.addEventListener('resize', yerlestir);
    window.addEventListener('scroll', yerlestir, true);
    return () => {
      window.removeEventListener('resize', yerlestir);
      window.removeEventListener('scroll', yerlestir, true);
    };
  }, [acik, beklenenBoy]);

  return { capa, katman };
}
