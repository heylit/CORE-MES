import type { OnRotaSecenekleriCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { secenekEsle, yapistirmaEsle, type DuzenSutunu } from '../../ortak/arayuz/index.ts';
import { bosTaslak, kritiklikCoz, opBagi, sayiCoz, sonrakiNo, type MaddeAlani, type MaddeTaslagi } from './on-rota-madde.ts';
import { opSutunlari, sonrakiOpNo, yapistirilanOp, type OpSutunu } from './on-rota-tablo.ts';
import type { OpSatiri } from './on-rota-taslak.ts';

// Ön rota tek tablo (4313 B): operasyon ve madde satırlarının ortak sütunları. Bir sütun satır türüne göre operasyonun ya da
// maddenin alanıdır; eşi olmayan hücre o satırda sorulmaz.
export type Ortak = 'no' | 'opBag' | 'kritiklik' | 'tip' | 'tanim' | 'yer' | 'sinif' | 'disTur' | 'istasyon' | 'makineler' | 'islem' | 'adet' | 'stok'
  | 'aparat' | 'takim' | 'takimNotu' | 'olcum' | 'standart' | 'ayar' | 'birim' | 'notlar' | 'talimat';
export const OP_ALANI: Partial<Record<Ortak, OpSutunu>> = {
  no: 'opNo', tip: 'tip', tanim: 'tanim', yer: 'yer', sinif: 'sinif', disTur: 'disTur', istasyon: 'istasyon', makineler: 'makineler', aparat: 'aparat',
  takim: 'takim', takimNotu: 'takimNotu', olcum: 'olcum', standart: 'standart', ayar: 'ayarDk', birim: 'birimDk',
};
export const MADDE_ALANI: Partial<Record<Ortak, MaddeAlani>> = {
  no: 'maddeNo', opBag: 'operasyon', kritiklik: 'kritiklik', tip: 'tur', tanim: 'aciklama', yer: 'islemTuru', istasyon: 'tezgah', islem: 'islem', adet: 'adet',
  stok: 'stokOlculeri', standart: 'standart', ayar: 'ayarDk', birim: 'islemDk', notlar: 'notlar', talimat: 'talimat',
};
export const TEK_TABLO_SUTUNLARI: readonly { anahtar: Ortak; baslik: string; sayi?: true; uzun?: true; esAdlar?: readonly string[] }[] = [
  { anahtar: 'no', baslik: 'No', sayi: true, esAdlar: ['Sıra', 'Op no'] },
  { anahtar: 'opBag', baslik: 'OP', esAdlar: ['Operasyon'] },
  { anahtar: 'kritiklik', baslik: 'Kritiklik' },
  { anahtar: 'tip', baslik: 'Tip / tür', esAdlar: ['Tip', 'Tür', 'Operasyon tipi', 'Tip kodu'] },
  { anahtar: 'tanim', baslik: 'Tanım / açıklama', uzun: true, esAdlar: ['Tanım', 'Açıklama'] },
  { anahtar: 'yer', baslik: 'Yer / işlem türü', esAdlar: ['Yer', 'İşlem türü', 'İşlem tür', 'İç / dış'] },
  { anahtar: 'disTur', baslik: 'Dış işlem türü', esAdlar: ['Dış tür'] },
  { anahtar: 'sinif', baslik: 'Tezgâh sınıfı', esAdlar: ['Sınıf'] },
  { anahtar: 'istasyon', baslik: 'İstasyon / tezgâh', esAdlar: ['İstasyon', 'Tezgâh'] },
  { anahtar: 'makineler', baslik: 'Makineler' },
  { anahtar: 'islem', baslik: 'İşlem' },
  { anahtar: 'adet', baslik: 'Adet', sayi: true },
  { anahtar: 'stok', baslik: 'Stok ölçüleri', esAdlar: ['Stok ölçü', 'Stok'] },
  { anahtar: 'aparat', baslik: 'Aparat' },
  { anahtar: 'takim', baslik: 'Takım' },
  { anahtar: 'takimNotu', baslik: 'Takım notu' },
  { anahtar: 'olcum', baslik: 'Ölçüm aleti', esAdlar: ['Ölçüm', 'Alet'] },
  { anahtar: 'standart', baslik: 'Standart' },
  { anahtar: 'ayar', baslik: 'Ayar (dk)', sayi: true, esAdlar: ['Ayar', 'Ayar süresi'] },
  { anahtar: 'birim', baslik: 'Birim (dk/ad)', sayi: true, esAdlar: ['Birim', 'Birim süre', 'Süre', 'İşlem (dk/ad)', 'İşlem dk'] },
  { anahtar: 'notlar', baslik: 'Notlar', uzun: true, esAdlar: ['Not'] },
  { anahtar: 'talimat', baslik: 'Talimat', uzun: true },
];

// Excel'de satırın türü: "Satır türü" sütunu (indirilen dosyada vardır) ya da ayrı "Madde" sütunu. Maddenin "Tür"ü (Malzeme, Ölçü)
// satır türü değildir.
export const SATIR_TURU_BASLIGI = 'Satır türü';
const YAPISTIRMA_SUTUNLARI: readonly DuzenSutunu[] = [
  { anahtar: 'satir', baslik: SATIR_TURU_BASLIGI, esAdlar: ['Satır'] },
  { anahtar: 'maddeNo', baslik: 'Madde', esAdlar: ['Madde no'] },
  ...TEK_TABLO_SUTUNLARI.filter((x) => x.anahtar !== 'makineler').map((x) => ({ anahtar: x.anahtar, baslik: x.baslik, ...(x.esAdlar ? { esAdlar: x.esAdlar } : {}) })),
];
// Yalnız maddede olan alanlar: satır türü yazılmamışsa bunlardan biri doluysa satır maddedir.
const MADDEYE_OZGU: readonly string[] = ['kritiklik', 'islem', 'adet', 'stok', 'notlar', 'talimat'];

type Secenekler = Pick<OnRotaSecenekleriCevabi, 'operasyonTipleri' | 'istasyonlar' | 'makineler'>;
export type YapistirilanSatir = { tur: 'op'; o: OpSatiri; neden: string | null } | { tur: 'madde'; t: MaddeTaslagi; neden: string | null };
export interface TekTabloYapistirmasi { baslikli: boolean; sutunSayisi: number; satirlar: YapistirilanSatir[]; tekrarlanan: string[] }

function satirTuru(r: Record<string, string>, maddeSutunuVar: boolean): 'op' | 'madde' | null {
  const t = (r.satir ?? '').toLocaleLowerCase('tr').trim();
  if (t !== '') return t.startsWith('op') ? 'op' : t.startsWith('madde') ? 'madde' : null;
  if (maddeSutunuVar) return (r.maddeNo ?? '') !== '' ? 'madde' : 'op';
  return MADDEYE_OZGU.some((a) => (r[a] ?? '') !== '') ? 'madde' : 'op';
}

// Yapıştırılan satırlar: operasyon satırı operasyon tablosunun kuralıyla (tip kod ya da adla), madde satırı madde kuralıyla
// (kritiklik sayı ya da adla). Listede olmayan tip ve tanınmayan satır türü satırın nedenidir; öteki hatalar ekranın hata kuralından.
export function tekTabloYapistir(metin: string, d: { ops: readonly OpSatiri[]; maddeler: readonly MaddeTaslagi[]; s: Secenekler; yeniAnahtar: () => string }): TekTabloYapistirmasi {
  const e = yapistirmaEsle(metin, YAPISTIRMA_SUTUNLARI);
  const maddeSutunuVar = e.baslikli && e.sutunlar.includes('maddeNo');
  const opSut = opSutunlari(d.s);
  let opSira = 0;
  let maddeNo = sonrakiNo(d.maddeler);
  const satirlar = e.satirlar.filter((r) => Object.values(r).some((v) => v !== '')).map((r): YapistirilanSatir => {
    const tur = satirTuru(r, maddeSutunuVar);
    if (tur === 'op' || tur === null) {
      const ham: Record<string, string> = {};
      let neden: string | null = tur === null ? `Satır türü tanınmadı: ${r.satir ?? ''} (Operasyon ya da Madde).` : null;
      for (const [ortak, alan] of Object.entries(OP_ALANI)) {
        const v = ortak === 'no' ? (r.no || r.opBag || '') : (r[ortak] ?? '');
        if (v === '' || alan === 'makineler') continue;
        const sut = opSut.find((x) => x.anahtar === alan);
        const deger = sut?.tur === 'secim' ? secenekEsle(v, sut.secenekler ?? []) : v;
        if (deger === null) { neden ??= `${sut?.baslik ?? alan} listede yok: ${v}`; continue; }
        ham[alan] = deger;
      }
      const o = yapistirilanOp(ham, sonrakiOpNo(d.ops, opSira), d.s);
      if (ham.opNo === undefined) opSira += 1;
      return { tur: 'op', o, neden };
    }
    const no = r.maddeNo || r.no || '';
    const t = bosTaslak(d.yeniAnahtar(), 0);
    for (const [ortak, alan] of Object.entries(MADDE_ALANI)) {
      if (ortak === 'no') continue;
      const v = r[ortak] ?? '';
      if (alan === 'kritiklik') t.kritiklik = kritiklikCoz(v);
      else if (alan === 'operasyon') t.operasyon = v === '' ? '' : opBagi(v);
      else if (alan === 'tezgah') t.tezgah = secenekEsle(v, d.s.istasyonlar.map((x) => ({ deger: x.kod, baslik: x.ad }))) ?? v;
      else t[alan] = v;
    }
    if (no === '' || no === '0') { t.maddeNo = String(Math.min(maddeNo, 9999)); maddeNo += 1; } else t.maddeNo = no;
    return { tur: 'madde', t, neden: null };
  });
  return { baslikli: e.baslikli, sutunSayisi: e.sutunlar.length, satirlar, tekrarlanan: e.tekrarlanan };
}

// Excel'e indir: satır türü önde, sonra tablonun sütunları; sayı sayı olarak, seçmeli hücre ekrandaki adıyla (geri yapıştırılabilir).
export function excelSatiri(tur: 'op' | 'madde', oku: (sutun: Ortak) => string | null): (string | number | null)[] {
  return [tur === 'op' ? 'Operasyon' : 'Madde', ...TEK_TABLO_SUTUNLARI.map((x) => {
    const v = oku(x.anahtar);
    if (v === null || v.trim() === '') return null;
    if (!x.sayi) return v;
    const n = sayiCoz(v);
    return n === null || Number.isNaN(n) ? v : n;
  })];
}
