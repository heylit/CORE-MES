import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import type { KarsilamaYolu } from '#paylasilan/sozlesme/siparisler.ts';
import { EMIR_ADEDI_EN_COK, type EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { takvimReddi } from '#paylasilan/teslim-takvimi.ts';
import { miktarReddi, partiReddi } from './kurallar.ts';

// 4895: onaylı siparişin yeni sürümünde kalem adedi. Miktarlar kartın birimindedir.
export interface AdetPartisi { id: number; emirTuru: EmirTuru; adet: string; rotaId: number | null }
export interface KayitliAdetKalemi {
  id: number; sira: number; malzemeNo: number; miktar: string; birim: string | null; karsilama: KarsilamaYolu; partiler: readonly AdetPartisi[];
  teslimTakvimi?: readonly { id: number; sira: number; adet: string; termin: string }[] | undefined; proje?: { id: number } | null | undefined;
}
export interface GirilenAdetKalemi {
  miktar: string; partiler?: readonly { emirTuru: EmirTuru; adet: string; rotaId?: number | null | undefined }[] | undefined;
  teslimTakvimi?: readonly { id?: number | undefined; adet: string; termin: string }[] | undefined;
}
export interface AdetTakvimi { id: number; sira: number; adet: string; termin: string }
export interface DegisenKalem {
  // Gövdedeki sıra; alan hatası bununla yazılır.
  i: number; satirId: number; sira: number; malzemeNo: number; birim: string | null; karsilama: KarsilamaYolu; projeId: number | null; eski: number; yeni: number;
  // Boş parti listesi tek seri partidir.
  partiler: { partiId: number | null; emirTuru: EmirTuru; eski: number; yeni: number; rotaId: number | null }[];
  // Teslim takvimi satırları; takvimsiz kalemde boş.
  takvim: { takvimId: number; sira: number; termin: string; eski: number; yeni: number }[];
}
type AlanReddi = { mesaj: string; alan: string };

export const PARTI_SABIT = 'Onaylı siparişte partiler eklenmez, silinmez; yalnız adetleri değişir.';
export const PARTI_ADEDI_GEREKLI = 'Kalem partili; hangi partinin değiştiğini parti adetleriyle yazın.';
export const ADET_COK_BUYUK = 'Adet en çok 1.000.000 olabilir.';
export const TAKVIM_SABIT = 'Onaylı siparişte teslim satırı eklenmez, silinmez, termini değişmez; yalnız adedi değişir.';
export const TAKVIM_ADEDI_GEREKLI = 'Kalem teslim takvimli; hangi teslimin değiştiğini satır adetleriyle yazın.';
export const TEKLIF_ADET_DEGISTIRMEZ = 'Teklif sürümü siparişin adedini değiştirmez.';

const sayi = (m: string): number => Number(m);

export function adetDegisimi(kayitli: readonly KayitliAdetKalemi[], girilen: readonly GirilenAdetKalemi[]): AlanReddi | { degisenler: DegisenKalem[]; partiler: AdetPartisi[][]; takvimler: AdetTakvimi[][] } {
  const degisenler: DegisenKalem[] = [];
  const partiler: AdetPartisi[][] = [];
  const takvimler: AdetTakvimi[][] = [];
  for (const [i, k] of kayitli.entries()) {
    const y = girilen[i] ?? k;
    const [eski, yeni] = [sayi(k.miktar), sayi(y.miktar)];
    let parti = k.partiler.map((p) => ({ ...p }));
    if (y.partiler !== undefined) {
      const ayni = y.partiler.length === parti.length && y.partiler.every((p, j) => p.emirTuru === parti[j]?.emirTuru && (p.rotaId ?? null) === parti[j]?.rotaId);
      if (!ayni) return { mesaj: PARTI_SABIT, alan: `satirlar.${i}.partiler` };
      parti = parti.map((p, j) => ({ ...p, adet: y.partiler?.[j]?.adet ?? p.adet }));
    } else if (yeni !== eski && parti.length > 1) return { mesaj: PARTI_ADEDI_GEREKLI, alan: `satirlar.${i}.partiler` };
    // Tek parti kalemin bütünüdür; adedi ayrıca yazdırılmaz.
    if (parti.length === 1 && (y.partiler === undefined || sayi(parti[0]!.adet) === eski)) parti = [{ ...parti[0]!, adet: y.miktar }];
    partiler.push(parti);
    const kayitliTakvim = k.teslimTakvimi ?? [];
    let takvim = kayitliTakvim.map((t) => ({ ...t }));
    if (y.teslimTakvimi !== undefined) {
      const ayni = y.teslimTakvimi.length === takvim.length && y.teslimTakvimi.every((t, j) => t.id === takvim[j]?.id && t.termin === takvim[j]?.termin);
      if (!ayni) return { mesaj: TAKVIM_SABIT, alan: `satirlar.${i}.teslimTakvimi` };
      takvim = takvim.map((t, j) => ({ ...t, adet: y.teslimTakvimi?.[j]?.adet ?? t.adet }));
    } else if (yeni !== eski && takvim.length > 1) return { mesaj: TAKVIM_ADEDI_GEREKLI, alan: `satirlar.${i}.teslimTakvimi` };
    if (takvim.length === 1 && (y.teslimTakvimi === undefined || sayi(takvim[0]!.adet) === eski)) takvim = [{ ...takvim[0]!, adet: y.miktar }];
    takvimler.push(takvim);
    if (yeni === eski && parti.every((p, j) => sayi(p.adet) === sayi(k.partiler[j]!.adet)) && takvim.every((t, j) => sayi(t.adet) === sayi(kayitliTakvim[j]!.adet))) continue;
    if (k.karsilama === 'uret' && yeni > EMIR_ADEDI_EN_COK) return { mesaj: ADET_COK_BUYUK, alan: `satirlar.${i}.miktar` };
    const ret = miktarReddi(k.birim, y.miktar);
    if (ret !== null) return { mesaj: ret, alan: `satirlar.${i}.miktar` };
    const partiRet = partiReddi(k.birim, y.miktar, parti);
    if (partiRet !== null) return { mesaj: partiRet, alan: `satirlar.${i}.partiler` };
    for (const [j, t] of takvim.entries()) {
      const satirRet = miktarReddi(k.birim, t.adet);
      if (satirRet !== null) return { mesaj: satirRet, alan: `satirlar.${i}.teslimTakvimi.${j}.adet` };
    }
    const takvimRet = takvimReddi(y.miktar, takvim, null);
    if (takvimRet !== null) return { mesaj: takvimRet, alan: `satirlar.${i}.teslimTakvimi` };
    degisenler.push({
      i, satirId: k.id, sira: k.sira, malzemeNo: k.malzemeNo, birim: k.birim, karsilama: k.karsilama, projeId: k.proje?.id ?? null, eski, yeni,
      partiler: parti.length === 0 ? [{ partiId: null, emirTuru: 'seri', eski, yeni, rotaId: null }]
        : parti.map((p, j) => ({ partiId: p.id, emirTuru: p.emirTuru, eski: sayi(k.partiler[j]!.adet), yeni: sayi(p.adet), rotaId: p.rotaId })),
      takvim: takvim.map((t, j) => ({ takvimId: t.id, sira: t.sira, termin: t.termin, eski: sayi(kayitliTakvim[j]!.adet), yeni: sayi(t.adet) })),
    });
  }
  return { degisenler, partiler, takvimler };
}

const yazi = (n: number): string => String(Math.round(n * 1000) / 1000).replace('.', ',');

// SIP-79: adet depodan çıkmış adedin altına inmez. Müşteri iadesi düşülmez; iade kendi yolundan işler.
export function sevkAltReddi(d: Pick<DegisenKalem, 'i' | 'yeni' | 'birim'>, cikan: number, satisBirimi: { ad: string; katsayi: string } | null): AlanReddi | null {
  if (d.yeni >= cikan) return null;
  const birim = d.birim ?? 'adet';
  // Satış birimli kalemde alt sınır da o birimdedir; yukarı yuvarlanır, yoksa söylenen sayı yine reddedilirdi.
  const enAz = satisBirimi === null ? yazi(cikan) : `${yazi(Math.ceil((cikan / Number(satisBirimi.katsayi)) * 1000 - 1e-6) / 1000)} ${satisBirimi.ad}`;
  return { mesaj: `En az ${enAz} olabilir: ${yazi(cikan)} ${birim} sevk edildi.`, alan: `satirlar.${d.i}.miktar` };
}

// Takvimli kalemde teslim satırı da kendi satırından çıkanın altına inmez; satıra bağlı olmayan çıkış yalnız kalem toplamında sayılır.
export function takvimSevkAltReddi(d: Pick<DegisenKalem, 'i' | 'takvim' | 'birim'>, cikan: ReadonlyMap<number, number>): AlanReddi | null {
  for (const [j, t] of d.takvim.entries()) {
    const c = cikan.get(t.takvimId) ?? 0;
    if (t.yeni < c) return { mesaj: `${t.sira}. teslim en az ${yazi(c)} olabilir: ${yazi(c)} ${d.birim ?? 'adet'} sevk edildi.`, alan: `satirlar.${d.i}.teslimTakvimi.${j}.adet` };
  }
  return null;
}

// Sorgudaki toplamla aynı yuvarlama (satır tutarı, sonra KDV; iki ondalık, yarım yukarı). Kuruş döner.
const olcekli = (m: string, hane: number): bigint => {
  const [tam = '0', kesir = ''] = m.trim().split('.');
  return BigInt(tam) * 10n ** BigInt(hane) + BigInt((kesir + '0'.repeat(hane)).slice(0, hane));
};
export function genelToplamKurus(kdvOrani: string, satirlar: readonly { miktar: string; birimFiyat: string | null }[]): bigint {
  const ara = satirlar.reduce((t, s) => t + (s.birimFiyat === null ? 0n : (olcekli(s.miktar, 3) * olcekli(s.birimFiyat, 4) * 2n + 100_000n) / 200_000n), 0n);
  return ara + (ara * olcekli(kdvOrani, 2) * 2n + 10_000n) / 20_000n;
}
export const FATURA_ALTI = 'Faturalanan tutarın altına inilemez; önce iade faturası kesin ya da faturayı iptal edin.';
export const BASKA_PARA_BIRIMI = 'Siparişin başka para biriminde faturası var; faturalanan tutarla karşılaştırılmadı.';
// Fatura satırları ayrı yuvarlandığı için kuruş farkı sınır sayılmaz.
const FATURA_PAYI = 10n;
export function faturaAltReddi(degisenler: readonly DegisenKalem[], yeniToplam: bigint, faturalanan: string): AlanReddi | null {
  const azalan = degisenler.find((d) => d.yeni < d.eski);
  if (azalan === undefined || faturalanan.startsWith('-') || yeniToplam + FATURA_PAYI >= olcekli(faturalanan, 2)) return null;
  return { mesaj: FATURA_ALTI, alan: `satirlar.${azalan.i}.miktar` };
}

// Sevke alınmış ama depodan çıkmamış adet yeni adedi aşınca: iş durdurulmaz, kişi sevkiyatta düzeltir.
export function acikSevkNotu(yeni: number, sayilan: number, cikan: number, isler: readonly { isId: number }[]): string | null {
  if (sayilan <= yeni || sayilan <= cikan) return null;
  const nolar = isler.length === 0 ? '' : ` (${isler.slice(0, 5).map((i) => `#${String(i.isId)}`).join(', ')}${isler.length > 5 ? ` ve ${String(isler.length - 5)} iş daha` : ''})`;
  return `Sevke alınan ${yazi(sayilan)} adet yeni adedi ${yazi(sayilan - yeni)} aşıyor${nolar}; sevkiyatta düzeltin.`;
}

// Stoktan karşılanan kalemin depo ayırması yeni kalana uyar. depoIptal: depo isteği kendi nedeniyle iptal etmiş, yenisi açılmaz.
export interface KalemAyirmasi { acik: number | null; depoIptal: boolean }
export function ayirmaNotu(yeni: number, eski: number, cikan: number, a: KalemAyirmasi, birim: string | null): string | null {
  const kalan = Math.max(0, yeni - cikan);
  const b = birim ?? 'adet';
  if (yeni < eski) return a.acik === null || a.acik <= kalan ? null : `Depodaki ayırma ${yazi(a.acik)} yerine ${yazi(kalan)} ${b} olur.`;
  if (yeni === eski) return null;
  return a.depoIptal ? 'Depo bu kalemin ayırmasını iptal etmişti; yeni istek açılmaz.' : `Depodan ${yazi(kalan)} ${b} istenir; stok yetmezse eldeki kadar ayrılır.`;
}
export const talepNotu = (nolar: readonly string[], azaldi: boolean): string | null =>
  nolar.length === 0 ? null : `Satın alma talebi ${nolar.join(', ')} eski adette kaldı; ${azaldi ? 'fazlasını satın alma düşürmeli' : 'farkı satın almadan isteyin'}.`;

export const takvimMetni = (takvim: readonly { sira: number; adet: string | number }[]): string => takvim.map((t) => `${t.sira}. teslim ${yazi(Number(t.adet))}`).join(', ');
export const partiMetni = (partiler: readonly { emirTuru: EmirTuru; adet: string | number }[]): string =>
  partiler.map((p) => `${yazi(Number(p.adet))} ${EMIR_TURU_ADLARI[p.emirTuru]}`).join(', ');
