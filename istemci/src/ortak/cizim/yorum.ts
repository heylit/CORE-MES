import type { MetinOgesi } from './okuma.ts';

// PDF yorum katmanı (4346): resme sonradan yazılan serbest metin yorumları (FreeText; ölçü düzeltmesi, not) sayfa metin katmanında yoktur.
// Yorum metni yorum kutusunun içinden satır satır metin öğesi olur. Açılır not (Text) çizimin parçası değildir, okunmaz.
export interface PdfYorumu {
  subtype?: string; rect?: ArrayLike<number> | null; rotation?: number;
  contentsObj?: { str?: string } | null; defaultAppearanceData?: { fontSize?: number } | null;
}

// vt sayfa görünüşünün dönüşümüdür (PDF biriminden sayfa pikseline, y aşağı). Yalnız döndürülmemiş yorum: döndürülmüş yorumun görünüşü
// sayfaya çizilir, görüntüden okunur.
export function yorumOgeleri(yorumlar: readonly PdfYorumu[], vt: readonly number[]): MetinOgesi[] {
  const out: MetinOgesi[] = [], k = Math.hypot(vt[0]!, vt[1]!);
  const nokta = (x: number, y: number): [number, number] => [vt[0]! * x + vt[2]! * y + vt[4]!, vt[1]! * x + vt[3]! * y + vt[5]!];
  for (const y of yorumlar) {
    const r = y.rect, metin = y.contentsObj?.str;
    if (y.subtype !== 'FreeText' || !r || r.length < 4 || !metin?.trim() || (y.rotation ?? 0) % 360 !== 0) continue;
    const boy = y.defaultAppearanceData?.fontSize || 10, x0 = Math.min(r[0]!, r[2]!), ust = Math.max(r[1]!, r[3]!), alt = Math.min(r[1]!, r[3]!);
    // İlk taban çizgisi kutunun üstünden bir yazı boyu aşağıda, satır aralığı 1.2 yazı boyu (pdf.js görünüş üreticisi gibi).
    metin.split(/\r\n?|\n/).forEach((satir, i) => {
      const s = satir.trim(), taban = ust - boy * (1 + 1.2 * i);
      if (!s || taban < alt - boy * 0.5) return;
      const [x, yy] = nokta(x0 + 2, taban);
      out.push({ s, x, y: yy, h: boy * k, a: 0, w: s.length * boy * 0.55 * k, font: 'yorum' });
    });
  }
  return out;
}

// Sayfanın yorumları; okunamazsa (bozuk yorum sözlüğü) uyarı, yorumsuz devam.
export async function sayfaYorumlari(page: { getAnnotations(o: { intent: 'display' }): Promise<unknown[]> }, vt: readonly number[]): Promise<MetinOgesi[]> {
  try {
    return yorumOgeleri(await page.getAnnotations({ intent: 'display' }) as PdfYorumu[], vt);
  } catch (e) {
    console.warn('PDF yorumları okunamadı', e);
    return [];
  }
}

// Görüntüden okumada silinecek okunabilir yazılar: metin katmanı (karışık PDF'te, çöp değilse) ve yorum katmanı. Yorum görünüşü sayfaya
// çizilir; silinmezse OCR onu ikinci kez (ve belki yanlış) okur.
export function ocrMaskesi(P: { items: readonly MetinOgesi[]; yorumlar: readonly MetinOgesi[]; junk: boolean }, metin: boolean): MetinOgesi[] | null {
  const l = [...(metin && !P.junk ? P.items : []), ...P.yorumlar];
  return l.length ? l : null;
}
