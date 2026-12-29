import type { UretimAkisiSatiri, UretimAkisiSureTuru } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { sureDakika } from './uretim-akisi-kurallar.ts';

// 5425: akış satırının süresi. Bir adımın bütün olaylarından hesaplanır, okunan pencereden değil: başlangıcı pencerenin dışında kalan iş de
// tam ölçülür. Süren iş ve duruşta süre yoktur (sıfır yazılmaz). Operasyonun net süresi buradan toplanmaz: tek hesabı /akis/emirler/:id'dir.

export interface SureOlayiGirdisi {
  id: string;
  emirId: number;
  // İş emirsiz emirde boştur.
  isEmriId: number | null;
  olay: 'baslat' | 'bitir' | 'ayar' | 'duraklat' | 'durdur' | 'devam';
  kisiId: number;
  istasyonId: number;
  zaman: string;
  // Yalnız bitirmede: bitiş sonradan geri alındı.
  geriAlindi: boolean;
}
export interface SatirSuresi {
  tur: UretimAkisiSureTuru | null;
  // Çalışmada başlatmanın anı ve kaydı; öteki sürelerde boş.
  baslangic: string | null;
  baslatmaId: string | null;
  sureDk: number | null;
  // "Devam" yazılmadan kapanan duraklamanın süresi (bitirme ya da neden değişimi satırında).
  kapananDuraklamaDk: number | null;
}
const BOS: SatirSuresi = { tur: null, baslangic: null, baslatmaId: null, sureDk: null, kapananDuraklamaDk: null };

// Olaylar zaman sırasıyla gelir. netAyarMs: ayarın hazırlıkta duruş düşülmüş süresi (ortak hesap uretim-emirleri netHazirlikMs).
export type NetAyar = (isEmriId: number | null, bas: string, son: string) => number;
export function kayitSureleri(olaylar: readonly SureOlayiGirdisi[], netAyarMs: NetAyar): Map<string, SatirSuresi> {
  const adimlar = new Map<string, SureOlayiGirdisi[]>();
  for (const o of olaylar) {
    const anahtar = `${String(o.emirId)}:${String(o.isEmriId)}`;
    const adimin = adimlar.get(anahtar);
    if (adimin === undefined) adimlar.set(anahtar, [o]);
    else adimin.push(o);
  }
  const sonuc = new Map<string, SatirSuresi>();
  for (const adimin of adimlar.values()) adimSureleri(adimin, netAyarMs, sonuc);
  return sonuc;
}

function adimSureleri(olaylar: readonly SureOlayiGirdisi[], netAyarMs: NetAyar, sonuc: Map<string, SatirSuresi>): void {
  let baslatmalar: SureOlayiGirdisi[] = [];
  let duraklamalar: SureOlayiGirdisi[] = [];
  let ayar: SureOlayiGirdisi | null = null;
  // Aynı adımda iki istasyon çalışabilir: duraklama kendi istasyonunda kapanır. Kendi istasyonunda açık duraklama yoksa ve adımda tek
  // açık duraklama varsa odur (iş duraklarken başka istasyona alınmış).
  const duraklamayiKapat = (o: SureOlayiGirdisi): number | null => {
    const d = duraklamalar.find((x) => x.istasyonId === o.istasyonId) ?? (duraklamalar.length === 1 ? duraklamalar[0] : undefined);
    if (d === undefined) return null;
    duraklamalar = duraklamalar.filter((x) => x !== d);
    return sureDakika(d.zaman, o.zaman);
  };
  for (const o of olaylar) {
    switch (o.olay) {
      case 'ayar':
        // Başlatmadan önceki son ayar ölçülür (isEmriSureOzeti ile aynı).
        ayar = o;
        break;
      case 'baslat':
        // Başlatma duraklamayı kapatmaz: ortak süre hesabında duruşu yalnız "Devam" ya da işin bitişi kapatır.
        if (ayar !== null) {
          const net = netAyarMs(o.isEmriId, ayar.zaman, o.zaman);
          // Bütünü duruş olan hazırlık ölçüm değildir (isEmriSureOzeti ile aynı).
          if (net > 0 || ayar.zaman === o.zaman) sonuc.set(ayar.id, { ...BOS, tur: 'ayar', sureDk: Math.floor(net / 60_000) });
          ayar = null;
        }
        baslatmalar.push(o);
        break;
      case 'duraklat':
      case 'durdur':
        if (duraklamalar.some((x) => x.istasyonId === o.istasyonId)) sonuc.set(o.id, { ...BOS, kapananDuraklamaDk: duraklamayiKapat(o) });
        duraklamalar.push(o);
        break;
      case 'devam': {
        const dk = duraklamayiKapat(o);
        if (dk !== null) sonuc.set(o.id, { ...BOS, tur: 'duraklama', sureDk: dk });
        break;
      }
      case 'bitir': {
        // Önce kişinin kendi başlatması (aynı istasyondaki önde); yoksa adımın açık son başlatması: vardiya değişiminde biri başlatır, öteki
        // bitirir.
        const kendi = baslatmalar.filter((x) => x.kisiId === o.kisiId);
        const b = kendi.findLast((x) => x.istasyonId === o.istasyonId) ?? kendi.at(-1) ?? baslatmalar.at(-1);
        // Geri alınan bitiş duraklamayı ve başlatmayı kapatmış sayılmaz: yeniden biten iş aynı başlangıçtan ölçülür.
        const acikDuraklamalar = duraklamalar;
        const kapanan = duraklamayiKapat(o);
        sonuc.set(o.id, {
          tur: b === undefined ? null : 'calisma', baslangic: b?.zaman ?? null, baslatmaId: b?.id ?? null, sureDk: sureDakika(b?.zaman ?? null, o.zaman), kapananDuraklamaDk: kapanan,
        });
        if (o.geriAlindi) duraklamalar = acikDuraklamalar;
        else {
          duraklamalar = [];
          baslatmalar = baslatmalar.filter((x) => x !== b);
        }
        break;
      }
    }
  }
}

// Emrin bekletmesi: "Devam" satırında, açık kalan ilk bekletmeden beri geçen süre (bekletme sırasında yazılan yeni neden süreyi bölmez).
export function bekletmeSureleri(olaylar: readonly { id: string; emirId: number; olay: 'beklet' | 'devam'; zaman: string }[]): Map<string, SatirSuresi> {
  const acik = new Map<number, string>();
  const sonuc = new Map<string, SatirSuresi>();
  for (const o of olaylar) {
    const bas = acik.get(o.emirId);
    if (o.olay === 'beklet') {
      if (bas === undefined) acik.set(o.emirId, o.zaman);
      continue;
    }
    if (bas === undefined) continue;
    acik.delete(o.emirId);
    sonuc.set(o.id, { ...BOS, tur: 'bekletme', sureDk: sureDakika(bas, o.zaman) });
  }
  return sonuc;
}

export const sureYazisi = (dk: number): string => {
  const saat = Math.floor(dk / 60);
  const kalan = dk % 60;
  return saat === 0 ? `${String(kalan)} dk` : kalan === 0 ? `${String(saat)} sa` : `${String(saat)} sa ${String(kalan)} dk`;
};

export function sureyiYaz(satir: UretimAkisiSatiri, s: SatirSuresi | undefined): UretimAkisiSatiri {
  if (s === undefined) return satir;
  // Bir dakikadan kısa duraklama yazılmaz (bitişi geri alınan işin yeniden bitirilmesi anlık duraklama bırakır).
  const not = s.kapananDuraklamaDk === null || s.kapananDuraklamaDk === 0 ? null : `Duraklama ${sureYazisi(s.kapananDuraklamaDk)} sürdü`;
  return {
    ...satir,
    ...(s.tur === 'calisma' ? { baslangic: s.baslangic } : {}),
    ...(s.tur === null || s.sureDk === null ? {} : { sureDk: s.sureDk, sureTuru: s.tur }),
    neden: [satir.neden, not].filter((x): x is string => x !== null && x !== '').join(' · ') || null,
  };
}
