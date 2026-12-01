// CNC Kurulum'un başka modüllere açtığı tek kapı (istemci). Takımhane kütüphaneyi buradan okur (3762): tek kütüphane, iki liste yok.
import { state } from './yeni/depo.ts';
import { allShelves } from './yeni/kutuphane/raf.ts';
import { invKey } from './yeni/secici.ts';
import type { Kalem } from './yeni/veri/tipler.ts';
import { createElement } from 'react';
import { KalemGorunumu } from './yeni/kutuphane/KalemGorunumu.tsx';
import { referansKatalogu as katalog, type ReferansTakim } from './yeni/veri/referans.ts';

export interface KutuphaneKalemi {
  // Stok kartının `cncKutuphaneKimligi` alanıyla eşleşen kimlik (lv_ öneki düşer, kurulumdaki stok anahtarıyla aynı).
  kimlik: string;
  ad: string;
  kod: string | null;
  // Hazır katalogdan (CNC Kurulum'un örnek kütüphanesi) gelen kalem; atölyenin eklediği kalemde false.
  ornek: boolean;
}
export interface KutuphaneRafi {
  anahtar: string;
  baslik: string;
  kalemler: KutuphaneKalemi[];
}

type OzelKalem = Partial<Kalem> & { id: string; name: string };

// Hazır katalog istemcidedir, atölyenin eklediği kalemler sunucudaki CNC kaydından gelir. Raf kuruluşu CNC ekranıyla aynı
// işlevden geçer; özel kalemler yalnız bu çağrı süresince yerleştirilir, açık CNC durumu değişmeden kalır.
function raflarla<T>(ozelKalemler: readonly OzelKalem[], f: (raflar: ReturnType<typeof allShelves>, ozel: ReadonlySet<string>) => T): T {
  const onceki = state.custom;
  state.custom = ozelKalemler.map((k) => ({ ...k, kind: k.kind ?? '' }));
  try {
    return f(allShelves(), new Set(ozelKalemler.map((k) => k.id)));
  } finally {
    state.custom = onceki;
  }
}

export function kutuphaneRaflari(ozelKalemler: readonly OzelKalem[]): KutuphaneRafi[] {
  return raflarla(ozelKalemler, (raflar, ozel) => {
    const gorulen = new Set<string>();
    return raflar.map((r) => ({
      anahtar: r.key,
      baslik: r.title,
      kalemler: r.items.flatMap((k) => {
        const kimlik = invKey(k);
        if (gorulen.has(kimlik)) return [];
        gorulen.add(kimlik);
        return [{ kimlik, ad: k.name, kod: k.code ?? null, ornek: !ozel.has(k.id) }];
      }),
    })).filter((r) => r.kalemler.length > 0);
  });
}

// Kütüphane kaleminin 3D modeli ya da 2B çizimi (CNC kütüphanesindeki önizlemenin aynısı). Kalem bulunamazsa hiçbir şey çizilmez.
export function KutuphaneKalemGorunumu({ kimlik, ozelKalemler }: { kimlik: string; ozelKalemler: readonly OzelKalem[] }) {
  const kalem = raflarla(ozelKalemler, (raflar) => {
    for (const r of raflar) for (const k of r.items) if (invKey(k) === kimlik) return k;
    return katalog().find((r) => r.kimlik === kimlik)?.kalem ?? null;
  });
  return kalem ? createElement(KalemGorunumu, { kalem }) : null;
}

// Takım referans kütüphanesi (4073): hazır katalogun kesici takımları ve normlara göre ölçü serileri; tek kaynak bu modüldür.
export type ReferansTakimi = Omit<ReferansTakim, 'kalem'>;
let referans: ReferansTakimi[] | null = null;
export function referansKatalogu(): readonly ReferansTakimi[] {
  referans ??= katalog().map(({ kalem: _k, ...r }) => r);
  return referans;
}
