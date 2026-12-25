// Birleşik hücreli ızgara (kâğıttaki tablo) ve basılı satırlı tablo: ekran, sunucu ve PDF aynı yerleşimi buradan okur (zod yok).

export interface IzgaraHucresi { s: number; k: number; ss: number; ks: number; rol: 'baslik' | 'metin' | 'doldur' | 'bos'; metin: string | null }
export interface IzgaraBicimi { satir: number; sutun: number; hucreler: readonly IzgaraHucresi[] }

export const hucreAnahtari = (s: number, k: number): string => `${String(s)}-${String(k)}`;

// Taşan, üst üste binen ya da yazısız başlık hücresi; sorun yoksa null.
export function izgaraHatasi(i: IzgaraBicimi): string | null {
  const dolu = new Uint8Array(i.satir * i.sutun);
  for (const h of i.hucreler) {
    const yer = `${String(h.s + 1)}. satır ${String(h.k + 1)}. sütun`;
    if (h.s + h.ss > i.satir || h.k + h.ks > i.sutun) return `${yer}: hücre ızgaranın dışına taşıyor.`;
    if ((h.rol === 'baslik' || h.rol === 'metin') && (h.metin === null || h.metin.trim() === '')) return `${yer}: başlık ya da metin hücresi boş.`;
    for (let s = h.s; s < h.s + h.ss; s += 1) {
      for (let k = h.k; k < h.k + h.ks; k += 1) {
        const n = s * i.sutun + k;
        if (dolu[n] === 1) return `${yer}: hücre başka bir hücrenin üstüne biniyor.`;
        dolu[n] = 1;
      }
    }
  }
  return null;
}

// Satır satır bütün hücreler. Listede olmayan yer tek hücrelik doldurulan alandır: büyük çizelgede binlerce boş hücre yazılmaz.
export function izgaraSatirlari(i: IzgaraBicimi): IzgaraHucresi[][] {
  const kaplayan = new Map<number, IzgaraHucresi>();
  for (const h of i.hucreler) {
    for (let s = h.s; s < h.s + h.ss; s += 1) for (let k = h.k; k < h.k + h.ks; k += 1) kaplayan.set(s * i.sutun + k, h);
  }
  return Array.from({ length: i.satir }, (_, s) => {
    const satir: IzgaraHucresi[] = [];
    for (let k = 0; k < i.sutun; k += 1) {
      const h = kaplayan.get(s * i.sutun + k);
      if (h === undefined) satir.push({ s, k, ss: 1, ks: 1, rol: 'doldur', metin: null });
      else if (h.s === s && h.k === k) satir.push(h);
    }
    return satir;
  });
}

export function doldurulanHucreler(i: IzgaraBicimi): Set<string> {
  return new Set(izgaraSatirlari(i).flatMap((satir) => satir.filter((h) => h.rol === 'doldur').map((h) => hucreAnahtari(h.s, h.k))));
}

export function doldurulanSayisi(i: IzgaraBicimi): number {
  return i.hucreler.reduce((n, h) => n - h.ss * h.ks + (h.rol === 'doldur' ? 1 : 0), i.satir * i.sutun);
}

// Sütun payları: kaynakta genişlik yok, tek sütunluk hücrelerin yazısından çıkarılır. Boş sütun da yazılabilecek kadar yer alır.
const EN_AZ_PAY = 5;
const EN_COK_PAY = 24;
export function izgaraSutunPaylari(i: IzgaraBicimi): number[] {
  const pay = Array.from({ length: i.sutun }, () => EN_AZ_PAY);
  for (const h of i.hucreler) {
    if (h.metin === null) continue;
    const sozcuk = Math.max(...h.metin.split(/\s+/).map((m) => m.length));
    // Uzun yazı birkaç satıra bölünsün; tek sözcük bölünmesin.
    const gereken = Math.min(EN_COK_PAY, Math.max(sozcuk + 1, h.metin.length / 4)) / h.ks;
    for (let k = h.k; k < h.k + h.ks; k += 1) pay[k] = Math.max(pay[k] ?? 0, gereken);
  }
  return pay;
}

// Doldurulan hücrenin okunan adı: solundaki ve üstündeki en yakın yazı, sonra yeri.
export function hucreAdlari(i: IzgaraBicimi): Map<string, string> {
  const yazi = new Map<number, string>();
  for (const h of i.hucreler) {
    if (h.metin === null) continue;
    const kisa = h.metin.replace(/\s+/g, ' ').trim().slice(0, 80);
    for (let s = h.s; s < h.s + h.ss; s += 1) for (let k = h.k; k < h.k + h.ks; k += 1) yazi.set(s * i.sutun + k, kisa);
  }
  // Her sütunun üstünde son görülen yazı satır satır taşınır.
  const ustteki: (string | null)[] = Array.from({ length: i.sutun }, () => null);
  const adlar = new Map<string, string>();
  for (const [s, satir] of izgaraSatirlari(i).entries()) {
    let soldaki: string | null = null;
    let sonraki = 0;
    const solaBak = (k: number) => { for (; sonraki < k; sonraki += 1) soldaki = yazi.get(s * i.sutun + sonraki) ?? soldaki; };
    for (const h of satir) {
      solaBak(h.k);
      if (h.rol !== 'doldur') continue;
      adlar.set(hucreAnahtari(h.s, h.k), [soldaki, ustteki[h.k] ?? null, `${String(h.s + 1)}. satır ${String(h.k + 1)}. sütun`].filter((m) => m !== null).join(', '));
    }
    for (let k = 0; k < i.sutun; k += 1) ustteki[k] = yazi.get(s * i.sutun + k) ?? ustteki[k] ?? null;
  }
  return adlar;
}

// ---- Basılı satırlı tablo ----
export interface TabloBicimi { sutunlar: readonly unknown[]; satirEnCok: number; sabitSatirlar?: readonly (readonly string[])[] | undefined; bosSatir?: number | undefined }

// Doldurmaya açılan ilk satırlar: basılı satırlar, ardından kâğıttaki boş satırlar; ikisi de yoksa tek boş satır.
export function baslangicSatirlari(t: TabloBicimi): string[][] {
  const sabit = (t.sabitSatirlar ?? []).map((s) => [...s]);
  const bos = Math.min(t.bosSatir ?? 0, t.satirEnCok - sabit.length);
  const n = Math.max(bos, sabit.length === 0 ? 1 : 0);
  return [...sabit, ...Array.from({ length: n }, () => t.sutunlar.map(() => ''))];
}

export const basiliMi = (t: TabloBicimi, satir: number, sutun: number): boolean => (t.sabitSatirlar?.[satir]?.[sutun] ?? '') !== '';

// Basılı satır silinemez, yazısı değişemez; hiç doldurulmamış tablo (satırsız) geçerlidir.
export function basiliSatirlarUyar(t: TabloBicimi, satirlar: readonly (readonly string[])[]): boolean {
  if (satirlar.length === 0) return true;
  return (t.sabitSatirlar ?? []).every((s, i) => s.every((m, j) => m === '' || satirlar[i]?.[j] === m));
}

// Büyük ızgaralı içerik istek sınırına (1 MB) sığsın: sözleşmenin kendisi tamamladığı varsayılanlar gönderilmez.
export function kisaHucreler<T extends { ogeler: readonly { tur: string }[] }>(icerik: T): T {
  return {
    ...icerik,
    ogeler: icerik.ogeler.map((o) => (o.tur !== 'izgara' ? o : {
      ...o,
      hucreler: (o as unknown as IzgaraBicimi).hucreler.map((h) => ({
        s: h.s, k: h.k, rol: h.rol, ...(h.ss > 1 && { ss: h.ss }), ...(h.ks > 1 && { ks: h.ks }), ...(h.metin !== null && { metin: h.metin }),
      })),
    })),
  };
}
