import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { yazmaDinle } from '../veri/api.ts';

type YaziAlani = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
interface Iz { ilk: string | null; son: string; girdi: number }

// Arama kutusu, işaret kutusu ve düğme yazılan bilgi değildir.
const SAYILMAYAN = new Set(['search', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'hidden', 'range', 'color']);
const yaziAlani = (hedef: EventTarget | null): YaziAlani | null =>
  hedef instanceof HTMLTextAreaElement || hedef instanceof HTMLSelectElement || (hedef instanceof HTMLInputElement && !SAYILMAYAN.has(hedef.type)) ? hedef : null;

// Kayıt yazmayan POST: önizleme ve denetim bitince yazılan hâlâ kaydedilmemiştir.
const KAYIT_DEGIL = /(on-?izleme?|onizle|denetle|kontrol|hesapla|dene)(\?|$)/;

// Operatör durdurulmaz (kart 5237): bu adreslerde açılan pencere yazı olsa da sormadan kapanır.
const SORUSUZ_YOLLAR = ['/uretim-terminali', '/arkon/operator', '/terminal'] as const;
const sorusuzYer = (): boolean => SORUSUZ_YOLLAR.some((y) => window.location.pathname === y || window.location.pathname.startsWith(`${y}/`));

// Pencerede yazılıp kaydedilmeyen bir şey var mı. Alanın değeri ilk hâliyle karşılaştırılır: yazıp geri silmek, okutunca boşalan kutu
// yazı sayılmaz. Ekrandan kalkan alanın (çok adımlı form) son yazılanı geçerlidir. Pencere açıkken biten kayıt izi siler; pencere
// hangi yazmanın kendi kaydı olduğunu bilmez: son girdiden sonra bir düğmeye, Enter'a basılmış ya da alandan çıkılmışsa ondandır.
export function useYaziIzi(kutu: RefObject<HTMLElement | null>, acik: boolean, etkin: boolean): { yazildi: boolean; bak: () => boolean } {
  const izler = useRef(new Map<YaziAlani, Iz>());
  const [yazildi, yazildiYaz] = useState(false);
  const bak = useCallback(() => {
    const kirli = !sorusuzYer() && [...izler.current].some(([alan, iz]) => iz.girdi > 0 && (alan.isConnected ? alan.value : iz.son) !== iz.ilk);
    yazildiYaz(kirli);
    return kirli;
  }, []);

  useEffect(() => {
    const el = kutu.current;
    if (!acik || !etkin || el === null) return undefined;
    const harita = izler.current;
    let sira = 0;
    let basildi = 0;
    const basla = (alan: YaziAlani | null) => {
      if (alan !== null && (harita.get(alan)?.girdi ?? 0) === 0) harita.set(alan, { ilk: alan.value, son: alan.value, girdi: 0 });
    };
    const odaklandi = (o: FocusEvent) => { basla(yaziAlani(o.target)); };
    // Yakalama evresi: denetimli alanın `defaultValue`'su bu anda hâlâ yazmadan önceki değerdir.
    const yazdi = (o: Event) => {
      const alan = yaziAlani(o.target);
      if (alan === null) return;
      sira += 1;
      const ilk = harita.get(alan)?.ilk ?? (alan instanceof HTMLSelectElement ? null : alan.defaultValue);
      harita.set(alan, { ilk, son: alan.value, girdi: sira });
      // Dosya seçilince yükleme ayrıca düğmeye basılmadan başlayabilir.
      if (alan.type === 'file') basildi = sira;
      bak();
    };
    const basti = () => { basildi = sira; };
    const tus = (o: KeyboardEvent) => {
      if (o.key === 'Enter') basti();
      const alan = yaziAlani(o.target);
      // Hücre içi düzenleme Escape ile bırakılınca alan kalkar; bırakılan yazı kaydedilmemiş sayılmaz.
      if (o.key === 'Escape' && alan !== null) setTimeout(() => { if (!alan.isConnected && harita.delete(alan)) bak(); }, 0);
    };
    const birak = yazmaDinle((yol) => {
      if (basildi < sira || KAYIT_DEGIL.test(yol)) return undefined;
      const giden = sira;
      return () => {
        for (const [alan, iz] of harita) {
          if (iz.girdi > giden) continue;
          if (alan.isConnected) harita.set(alan, { ilk: alan.value, son: alan.value, girdi: 0 }); else harita.delete(alan);
        }
        bak();
      };
    });
    if (document.activeElement !== null && el.contains(document.activeElement)) basla(yaziAlani(document.activeElement));
    el.addEventListener('focusin', odaklandi);
    el.addEventListener('focusout', basti);
    el.addEventListener('input', yazdi, true);
    el.addEventListener('click', basti, true);
    el.addEventListener('submit', basti, true);
    el.addEventListener('keydown', tus, true);
    return () => {
      birak();
      el.removeEventListener('focusin', odaklandi);
      el.removeEventListener('focusout', basti);
      el.removeEventListener('input', yazdi, true);
      el.removeEventListener('click', basti, true);
      el.removeEventListener('submit', basti, true);
      el.removeEventListener('keydown', tus, true);
      harita.clear();
      yazildiYaz(false);
    };
  }, [acik, etkin, kutu, bak]);

  // Ekran alanı kendisi boşaltmış olabilir (okutma, "Ekle"); çizimden sonra yeniden bakılır.
  useEffect(() => { if (izler.current.size > 0) bak(); });

  return { yazildi, bak };
}
