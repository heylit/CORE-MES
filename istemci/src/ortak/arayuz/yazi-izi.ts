import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { yazmaDinle } from '../veri/api.ts';

type YaziAlani = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
interface Iz { ilk: string | null; son: string; girdi: number }

// Arama kutusu, işaret kutusu ve düğme yazılan bilgi değildir; süzgeç, sıralama ve kod okutma alanı bunu `data-yazi-degil` ile söyler.
const SAYILMAYAN = new Set(['search', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'hidden', 'range', 'color']);
const yaziAlani = (hedef: EventTarget | null): YaziAlani | null => {
  const alan = hedef instanceof HTMLTextAreaElement || hedef instanceof HTMLSelectElement || (hedef instanceof HTMLInputElement && !SAYILMAYAN.has(hedef.type)) ? hedef : null;
  return alan === null || alan.closest('[data-yazi-degil]') !== null ? null : alan;
};

// Operatör durdurulmaz (kart 5237): bu adreslerde açılan pencere yazı olsa da sormadan kapanır.
const SORUSUZ_YOLLAR = ['/uretim-terminali', '/arkon/operator', '/terminal'] as const;
const sorusuzYer = (): boolean => SORUSUZ_YOLLAR.some((y) => window.location.pathname === y || window.location.pathname.startsWith(`${y}/`));

// Kendini baştan çizen ekranda (satın alma ayarları) kalkan alanın yerine geçen: öznitelikleri aynı, yazılanı taşıyan yeni alan.
const kimligi = (a: Element): string => [...a.attributes].filter((o) => o.name !== 'value').map((o) => `${o.name}=${o.value}`).sort().join('\n');
const yerineGecen = (alan: YaziAlani, iz: Iz, el: HTMLElement, harita: ReadonlyMap<YaziAlani, Iz>): YaziAlani | undefined =>
  [...el.querySelectorAll<YaziAlani>(alan.tagName)].find((a) => (harita.get(a)?.girdi ?? 0) === 0 && a.value === iz.son && kimligi(a) === kimligi(alan));

// Sayfada basılan öğenin kaydettiği kutu: formun içindeyse form; düğmede yukarı doğru yazılı alan, alanda (Enter) düğme içeren ilk kutu.
const kayitKutusu = (basilan: Element, el: HTMLElement, yazilanlar: readonly YaziAlani[]): Element => {
  const alandan = yaziAlani(basilan) !== null;
  let kap: Element = basilan.closest('form') ?? basilan;
  while (kap !== el && kap.parentElement !== null && kap.tagName !== 'FORM' && !(alandan ? kap.querySelector('button') !== null : yazilanlar.some((a) => kap.contains(a)))) kap = kap.parentElement;
  return kap;
};

// Pencerede yazılıp kaydedilmeyen bir şey var mı. Alanın değeri ilk hâliyle karşılaştırılır: yazıp geri silmek, okutunca boşalan kutu
// yazı sayılmaz. Ekrandan kalkan alanın (çok adımlı form) son yazılanı geçerlidir. Pencere açıkken biten kayıt izi siler; pencere
// hangi yazmanın kendi kaydı olduğunu bilmez: son girdiden sonra bir düğmeye, Enter'a basılmış ya da alandan çıkılmışsa ondandır.
// Seçilince yüklenen dosyayı bağlayan yazma yalnız dosya alanının kaydıdır; öteki alanlar düğmeye basılınca kaydedilir.
// `sayfada`: kutu pencere değil, yanında başka formlar duran bir sayfa parçasıdır. Dışında basılıp başlatılan kayıt izi silmez, içindeki
// kayıt yalnız kendi formunu siler; ekrandan kalkan alan (satır düzenlemede Vazgeç) yazılmış sayılmaz.
export function useYaziIzi(kutu: RefObject<HTMLElement | null>, acik: boolean, etkin: boolean, sayfada = false): { yazildi: boolean; bak: () => boolean } {
  const izler = useRef(new Map<YaziAlani, Iz>());
  const [yazildi, yazildiYaz] = useState(false);
  const bak = useCallback(() => {
    const el = kutu.current;
    if (sayfada && el !== null) {
      for (const [alan, iz] of [...izler.current]) {
        if (alan.isConnected) continue;
        izler.current.delete(alan);
        const yeni = iz.girdi > 0 ? yerineGecen(alan, iz, el, izler.current) : undefined;
        if (yeni !== undefined) izler.current.set(yeni, iz);
      }
    }
    const kirli = !sorusuzYer() && [...izler.current].some(([alan, iz]) => iz.girdi > 0 && (alan.isConnected ? alan.value : iz.son) !== iz.ilk);
    yazildiYaz(kirli);
    return kirli;
  }, [sayfada, kutu]);

  useEffect(() => {
    const el = kutu.current;
    if (!acik || !etkin || el === null) return undefined;
    const harita = izler.current;
    let sira = 0;
    let basildi = 0;
    let dosyaBekler = false;
    let basilan: Element | null = null;
    let icerde = false;
    // Kutunun açtığı pencerede (onay, gerekçe) basmak, kutuda başlamış işin sürmesidir.
    const yerineBak = ({ target }: Event) => {
      if (!(target instanceof Element)) return;
      if (el.contains(target)) { icerde = true; basilan = target; } else if (target.closest('[role="dialog"], [role="alertdialog"]') === null) icerde = false;
    };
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
      if (alan.type === 'file') { basildi = sira; dosyaBekler = true; }
      bak();
    };
    // Bırakılan dosya alana yazılmaz, `input` olayı gelmez.
    const birakti = (o: DragEvent) => { if ((o.dataTransfer?.files.length ?? 0) > 0) { basildi = sira; dosyaBekler = true; } };
    const cikti = () => { basildi = sira; };
    const basti = (o: Event) => {
      cikti();
      // Yükleme sürerken başka alana tıklamak ya da yazmak dosyayı bağlayan yazmayı formun kaydı yapmaz.
      if (o.type !== 'click' || (o.target instanceof Element && o.target.closest('button, a, [role="button"]') !== null)) dosyaBekler = false;
    };
    const tus = (o: KeyboardEvent) => {
      const alan = yaziAlani(o.target);
      if (o.key === 'Enter') { if (alan instanceof HTMLTextAreaElement && !o.ctrlKey && !o.metaKey) cikti(); else basti(o); }
      // Hücre içi düzenleme Escape ile bırakılınca alan kalkar; bırakılan yazı kaydedilmemiş sayılmaz.
      if (o.key === 'Escape' && alan !== null) setTimeout(() => { if (!alan.isConnected && harita.delete(alan)) bak(); }, 0);
    };
    const birak = yazmaDinle(() => {
      const yalnizDosya = dosyaBekler;
      if ((basildi < sira && !yalnizDosya) || (sayfada && !icerde)) return undefined;
      const giden = sira;
      if (sayfada) bak();
      const kap = sayfada && basilan !== null ? kayitKutusu(basilan, el, [...harita].filter(([, iz]) => iz.girdi > 0).map(([alan]) => alan)) : null;
      return () => {
        for (const [alan, iz] of harita) {
          if (iz.girdi > giden || (yalnizDosya && alan.type !== 'file') || (kap !== null && alan.isConnected && !kap.contains(alan))) continue;
          if (alan.isConnected) harita.set(alan, { ilk: alan.value, son: alan.value, girdi: 0 }); else harita.delete(alan);
        }
        bak();
      };
    });
    if (document.activeElement !== null && el.contains(document.activeElement)) basla(yaziAlani(document.activeElement));
    if (sayfada) for (const t of ['pointerdown', 'keydown', 'click'] as const) document.addEventListener(t, yerineBak, true);
    el.addEventListener('focusin', odaklandi);
    el.addEventListener('focusout', cikti);
    el.addEventListener('input', yazdi, true);
    el.addEventListener('drop', birakti, true);
    el.addEventListener('click', basti, true);
    el.addEventListener('submit', basti, true);
    el.addEventListener('keydown', tus, true);
    return () => {
      birak();
      for (const t of ['pointerdown', 'keydown', 'click'] as const) document.removeEventListener(t, yerineBak, true);
      el.removeEventListener('focusin', odaklandi);
      el.removeEventListener('focusout', cikti);
      el.removeEventListener('input', yazdi, true);
      el.removeEventListener('drop', birakti, true);
      el.removeEventListener('click', basti, true);
      el.removeEventListener('submit', basti, true);
      el.removeEventListener('keydown', tus, true);
      harita.clear();
      yazildiYaz(false);
    };
  }, [acik, etkin, sayfada, kutu, bak]);

  // Ekran alanı kendisi boşaltmış olabilir (okutma, "Ekle"); çizimden sonra yeniden bakılır.
  useEffect(() => { if (izler.current.size > 0) bak(); });

  return { yazildi, bak };
}
