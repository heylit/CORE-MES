import { useEffect, useMemo, useRef, useState } from 'react';
import { SAYFALAR } from '#paylasilan/sayfalar.ts';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import type { SayfaKaynagi } from './hizli-isler.ts';

// Ctrl K'nın sayfa içi yerleri: tek sayfanın içindeki kayıt olmayan yerleri (bir ayar gibi) modül kendi arama kuralıyla bulur
// (istemci/src/moduller/<ad>/arama-kaynagi.ts). Kabuk toplar, sayfayı görmeyene sormaz ve çizer; yetkiye göre süzme kaynağındır.
export interface AramaYeri {
  // Kaynak içinde tekil.
  anahtar: string;
  baslik: string;
  // Sayfanın içindeki yer: "Kalite".
  ust: string | null;
  yol: `/${string}`;
  simge: SimgeAdi;
}
export type YerAra = (metin: string) => readonly AramaYeri[];

export interface AramaKaynagi {
  // Yerlerin sayfası: kişi bu sayfayı görüyorsa sorulur; adı sonucun yanında yazar.
  sayfa: `/${string}`;
  // `ilk` sunucuya gitmeden bulunanlardır; `tam` sunucudan gelen listeyle birlikte hepsi. `tam` düşerse `ilk` ile kalınır.
  hazirla: (islemler: readonly string[]) => { ilk: YerAra; tam: Promise<YerAra> | null };
}

// dosyalar: glob çıktısı (dosya yolu -> modül). Hata açılışta, dosyayı söyleyerek: yanlış bildirilen kaynak sessizce düşmesin.
export function aramaKaynaklariniTopla(dosyalar: Record<string, unknown>, sayfalar: SayfaKaynagi = SAYFALAR): AramaKaynagi[] {
  return Object.keys(dosyalar).sort().map((dosya) => {
    const { aramaKaynagi } = dosyalar[dosya] as { aramaKaynagi?: Partial<AramaKaynagi> };
    if (typeof aramaKaynagi?.hazirla !== 'function') throw new Error(`Modül arama kaynağı vermiyor (export const aramaKaynagi): ${dosya}`);
    if (!sayfalar.some((s) => s.yol === aramaKaynagi.sayfa)) throw new Error(`Arama kaynağının sayfası yok: ${String(aramaKaynagi.sayfa)} (${dosya})`);
    return aramaKaynagi as AramaKaynagi;
  });
}

// Kaynak ilk aramada bir kez hazırlanır; palet her açıldığında yeniden istenmez. Düşen istek sonraki açılışta yeniden denenir.
export function useAramaYerleri(kaynaklar: readonly AramaKaynagi[], metin: string, islemler: readonly string[]): readonly { kaynak: AramaKaynagi; yer: AramaYeri }[] {
  const [hazir, hazirYaz] = useState<ReadonlyMap<AramaKaynagi, YerAra>>(new Map());
  const istenen = useRef<{ yetki: string; kaynaklar: Set<AramaKaynagi> }>({ yetki: '', kaynaklar: new Set() });
  const araniyor = metin.trim() !== '';
  const yetki = islemler.join(' ');
  useEffect(() => {
    if (!araniyor) return;
    if (istenen.current.yetki !== yetki) istenen.current = { yetki, kaynaklar: new Set() };
    const buYetki = istenen.current;
    for (const k of kaynaklar) {
      if (buYetki.kaynaklar.has(k)) continue;
      buYetki.kaynaklar.add(k);
      const yaz = (yerAra: YerAra) => { if (istenen.current === buYetki) hazirYaz((o) => new Map(o).set(k, yerAra)); };
      const { ilk, tam } = k.hazirla(yetki.split(' '));
      yaz(ilk);
      tam?.then(yaz, () => { buYetki.kaynaklar.delete(k); });
    }
  }, [araniyor, kaynaklar, yetki]);
  return useMemo(
    () => (araniyor ? kaynaklar.flatMap((kaynak) => (hazir.get(kaynak)?.(metin) ?? []).map((yer) => ({ kaynak, yer }))) : []),
    [araniyor, kaynaklar, hazir, metin],
  );
}
