import type { AramaSonucu, YerlesimCevabi } from '#paylasilan/sozlesme/atolye.ts';
import type { IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// Haritada iş, işlenen ürün ve makine araması. İstasyonu olmayan iş de adıyla çıkar: "iş nerede" sorusunun cevabı "yok" olmaz.
// Yer, sunucu aramasının sonucuyla aynı biçimdedir: seçim aynı yoldan yapılır (başka bölümdeyse o bölüm açılır).
// nesne verilirse seçilecek harita nesnesi odur (istasyonun ilk makinesi değil, aranan makine).
export type IsYeri = AramaSonucu & { nesne?: string };
export interface IsAramaSonucu {
  anahtar: string;
  tur: 'emir' | 'makine';
  etiket: string;
  ayrinti: string;
  alt: string;
  // null: iş fasonda, istasyonu belli değil ya da istasyon hiçbir bölüme yerleşmemiş.
  yer: IsYeri | null;
}
// fazla: sınırı aşıp gösterilmeyen sonuç sayısı.
export interface IsAramaCevabi { sonuclar: IsAramaSonucu[]; fazla: number }

export const EN_AZ_HARF = 2;
const AZAMI = 8;

// Türkçe harf ve büyük/küçük harf ayrımı aramayı bozmaz ("MIL", "mil" ve "MİL" birbirini bulur).
const katla = (m: string): string => m.toLocaleLowerCase('tr').replace(/ı/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').trim();

function derece(sorgu: string, metinler: readonly string[]): number | null {
  const d = metinler.map(katla).flatMap((m) => (m === sorgu ? [0] : m.startsWith(sorgu) ? [1] : m.includes(sorgu) ? [2] : []));
  return d.length === 0 ? null : Math.min(...d);
}

type EmirYeri = { id: number; ad: string; hal: 'uretimde' | 'sirada' } | { id: null; ad: 'Taslak' | 'Fasonda ya da kalitede' | 'İstasyonu belli değil' };

// Çalışan adımı olan emir o adımların yerindedir (akışlı emir aynı anda birkaç yerde olabilir); istasyonsuz çalışan adım fasondadır ya da
// fason dönüşünün giriş kalitesindedir (liste ikisini ayırmaz).
// Çalışan adımı yoksa iş sıradaki istasyonunu bekler; emir başlamış olsa da orada üretilmiyordur. Yalnız adımsız (iş emirsiz) emir
// başlayınca kendi istasyonunda üretilir.
function emrinYerleri(e: IzlemeEmri): EmirYeri[] {
  if (e.durum === 'taslak') return [{ id: null, ad: 'Taslak' }];
  const suren = (e.acikAdimlar ?? []).filter((a) => a.durum === 'calisiyor');
  if (suren.length > 0) {
    const tekil = new Map(suren.map((a) => [a.istasyon?.id ?? null, a.istasyon]));
    return [...tekil.values()].map((i) => (i ? { id: i.id, ad: i.ad, hal: 'uretimde' } : { id: null, ad: 'Fasonda ya da kalitede' }));
  }
  if (e.istasyon === null) return [{ id: null, ad: 'İstasyonu belli değil' }];
  return [{ id: e.istasyon.id, ad: e.istasyon.ad, hal: e.durum === 'basladi' && (e.malzemeNo ?? null) === null ? 'uretimde' : 'sirada' }];
}

function istasyonYeri(bolumler: readonly YerlesimCevabi[], istasyonId: number): AramaSonucu | null {
  for (const b of bolumler) {
    const y = b.istasyonYerleri.find((i) => i.istasyonId === istasyonId);
    const m = b.makineYerleri.find((x) => x.istasyon?.id === istasyonId);
    const nokta = y ?? m;
    if (!nokta) continue;
    return {
      tur: 'istasyon', kimlik: istasyonId, etiket: y?.kod ?? m?.istasyon?.kod ?? '', ayrinti: y?.ad ?? m?.istasyon?.ad ?? '',
      salon: { id: b.salon.id, kod: b.salon.kod, ad: b.salon.ad }, hucre: nokta.hucre, x: nokta.x, z: nokta.z,
    };
  }
  return null;
}

const altMetin = (yer: AramaSonucu | null): string => (yer ? `${yer.salon.kod} · ${yer.hucre}` : 'haritada yeri yok');

export function isAra(metin: string, emirler: readonly IzlemeEmri[], bolumler: readonly YerlesimCevabi[]): IsAramaCevabi {
  const sorgu = katla(metin);
  if (sorgu.length < EN_AZ_HARF) return { sonuclar: [], fazla: 0 };
  const adaylar: { sira: number; tur: number; sonuc: IsAramaSonucu }[] = [];
  const makineler = new Map<number, { kod: string; ad: string; istasyonAd: string | null; yer: IsYeri | null }>();
  for (const b of bolumler) {
    for (const m of b.makineYerleri) {
      if (!m.aktif) continue;
      const yer: IsYeri = {
        tur: 'istasyon', kimlik: m.istasyon?.id ?? m.makineId, etiket: m.kod, ayrinti: m.ad, salon: { id: b.salon.id, kod: b.salon.kod, ad: b.salon.ad },
        hucre: m.hucre, x: m.x, z: m.z, nesne: `makine:${m.makineId}`,
      };
      makineler.set(m.makineId, { kod: m.kod, ad: m.ad, istasyonAd: m.istasyon?.ad ?? null, yer });
    }
    for (const i of b.istasyonYerleri) {
      for (const m of i.makineler) {
        if (!makineler.has(m.id)) makineler.set(m.id, { kod: m.kod, ad: m.ad, istasyonAd: i.ad, yer: istasyonYeri([b], i.istasyonId) });
      }
    }
  }
  for (const [id, m] of makineler) {
    const d = derece(sorgu, [m.kod, m.ad]);
    if (d !== null) adaylar.push({ sira: d, tur: 2, sonuc: { anahtar: `makine:${id}`, tur: 'makine', etiket: m.kod, ayrinti: `${m.ad}${m.istasyonAd ? ` · ${m.istasyonAd}` : ''}`, alt: altMetin(m.yer), yer: m.yer } });
  }
  for (const e of emirler) {
    if (e.durum === 'bitti' || e.durum === 'iptal' || e.ustKayit) continue;
    const d = derece(sorgu, [e.emirNo, e.parcaNo, e.parcaAd]);
    if (d === null) continue;
    for (const i of emrinYerleri(e)) {
      const yer = i.id === null ? null : istasyonYeri(bolumler, i.id);
      const alt = i.id === null ? 'Haritada gösterilemez' : `${i.hal === 'uretimde' ? 'Üretimde' : 'Sırada'} · ${altMetin(yer)}`;
      adaylar.push({
        sira: d, tur: i.id !== null && i.hal === 'uretimde' ? 0 : 1,
        sonuc: { anahtar: `emir:${e.id}:${i.id ?? 'yok'}`, tur: 'emir', etiket: e.emirNo, ayrinti: `${e.parcaAd} · ${i.ad}`, alt, yer },
      });
    }
  }
  adaylar.sort((a, b) => a.sira - b.sira || a.tur - b.tur || a.sonuc.etiket.localeCompare(b.sonuc.etiket, 'tr', { numeric: true }));
  return { sonuclar: adaylar.slice(0, AZAMI).map((a) => a.sonuc), fazla: Math.max(0, adaylar.length - AZAMI) };
}
