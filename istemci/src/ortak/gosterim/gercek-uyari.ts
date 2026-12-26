import { useEffect, useState } from 'react';
import type { UyariYeri } from './tipler.ts';

// Gösterim sürerken alttaki gerçek ekran çalışır. Orada yeni bir uyarı belirirse (duruş, çağrı, bağlantı) yazısı döner; gösterim durur.
// Açılışta zaten duran uyarı yeni sayılmaz; geçip yeniden gelen uyarı yenidir. Uyarı ekrandan kalkınca yazısı da kalkar.
const HER_SAYFADA: UyariYeri = { secici: '[role="alert"]' };
const gorunur = (e: Element): boolean => { const k = e.getBoundingClientRect(); return k.width > 0 && k.height > 0; };
// Saniyede bir değişen süre yazıya girmez.
const SURE = /^(?:—|(?:\d+:)?\d{1,2}:\d{2})$/;

function yazisi(e: Element, yazi?: string): string {
  const kok = yazi === undefined ? e : e.querySelector(yazi) ?? e;
  const ad = kok.getAttribute('aria-label');
  if (ad !== null) return ad.trim();
  const parcalar: string[] = [];
  const topla = (d: Node): void => {
    if (d.nodeType === Node.TEXT_NODE) {
      const t = (d.textContent ?? '').replace(/\s+/g, ' ').replace(/^[ ·]+|[ ·]+$/g, '');
      if (t !== '' && !SURE.test(t)) parcalar.push(t);
    } else if (d.nodeType === Node.ELEMENT_NODE && (d as Element).getAttribute('aria-hidden') !== 'true') d.childNodes.forEach(topla);
  };
  topla(kok);
  return parcalar.join(yazi === undefined ? ' ' : ' · ');
}

interface Uyari { oge: Element; yazi: string }

export function useGercekUyari(yerler: readonly UyariYeri[], disinda: string): string | null {
  const [uyari, uyariYaz] = useState<string | null>(null);
  useEffect(() => {
    const topla = (): Uyari[] => {
      const bulunan = new Map<Element, string>();
      // Sayfanın kendi yeri önce gelir: yazının nereden okunacağını o bilir.
      for (const y of [...yerler, HER_SAYFADA]) {
        for (const e of document.querySelectorAll(y.secici)) {
          if (bulunan.has(e) || e.closest(disinda) !== null || !gorunur(e)) continue;
          const yazi = yazisi(e, y.yazi);
          if (yazi !== '') bulunan.set(e, yazi);
        }
      }
      return [...bulunan].map(([oge, yazi]) => ({ oge, yazi }));
    };
    // Ekran aynı uyarıyı yeniden çizebilir: öğe ya da yazı bir önceki bakışta varsa uyarı aynıdır.
    const ayni = (l: readonly Uyari[], u: Uyari): Uyari | undefined => l.find((x) => x.oge === u.oge) ?? l.find((x) => x.yazi === u.yazi);
    let onceki = topla();
    let yeniler: Uyari[] = [];
    const bak = () => {
      const simdi = topla();
      yeniler = [...yeniler.flatMap((u) => ayni(simdi, u) ?? []), ...simdi.filter((u) => ayni(onceki, u) === undefined)];
      onceki = simdi;
      uyariYaz(yeniler.at(-1)?.yazi ?? null);
    };
    const gozcu = new MutationObserver(bak);
    gozcu.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['role', 'data-durum', 'hidden'] });
    return () => { gozcu.disconnect(); };
  }, [yerler, disinda]);
  return uyari;
}
