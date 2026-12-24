import type { BelgeDenetimiEkleGovdesi, BelgeDenetimiSatiri } from '#paylasilan/sozlesme/belge-denetimleri.ts';
import type { DenetimBelgesi } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import type { RozetTonu } from '../../../../ortak/arayuz/index.ts';
import type { AlanHatalari } from '../../../../ortak/veri/form.ts';
import type { TakvimOlayi } from '../disa-aktar.ts';
import { TYPES_AS, TYPES_EY, TYPES_ISO } from '../icerik/iso9001.ts';
import { sonrakiDenetimOnerisi } from '../kurallar/denetim-takvimi.ts';
import { yeniDenetim } from '../normalize.ts';
import { gunEkle } from '../tarih.ts';

export const UC = '/denetim-hazirlik/belge-denetimleri';
export const BELGELER: readonly { deger: DenetimBelgesi; baslik: string }[] = [
  { deger: 'iso9001', baslik: 'ISO 9001' }, { deger: 'as9100', baslik: 'AS9100' }, { deger: 'iso27001', baslik: 'ISO 27001' }, { deger: 'eydep', baslik: 'EYDEP' },
];
export const belgeAdi = (b: DenetimBelgesi): string => BELGELER.find((x) => x.deger === b)?.baslik ?? b;
// EYDEP'in denetim adları belgenin adıyla başlar; ad iki kez yazılmaz.
export const kayitAdi = (d: { belge: DenetimBelgesi; tur: string }): string => (d.tur.startsWith(belgeAdi(d.belge)) ? d.tur : `${belgeAdi(d.belge)} · ${d.tur}`);
export const gunMetni = (iso: string): string => iso.split('-').reverse().join('.');
export const tarihAraligi = (d: { baslangic: string; bitis: string }): string => (d.bitis === d.baslangic ? gunMetni(d.baslangic) : `${gunMetni(d.baslangic)} - ${gunMetni(d.bitis)}`);

const BELGE_SONU_TURU = 'Belgelerin son teslim günü';
export const DUZELTME_TURU = 'Düzeltme planının son günü';
const SON_GUN_TURLERI = [DUZELTME_TURU, BELGE_SONU_TURU, 'Başvurunun son günü'];
// İç denetimin yeri İç denetim bölümüdür; burada önerilmez.
const icDenetimsiz = (l: readonly string[]): string[] => l.filter((t) => !t.startsWith('İç denetim'));
const TURLER: Readonly<Record<DenetimBelgesi, readonly string[]>> = {
  iso9001: icDenetimsiz(TYPES_ISO), as9100: icDenetimsiz(TYPES_AS), iso27001: icDenetimsiz(TYPES_ISO).filter((t) => !t.includes('geçiş')), eydep: TYPES_EY,
};
export const turOnerileri = (belge: DenetimBelgesi | '', sonGun: boolean): readonly string[] => (sonGun ? SON_GUN_TURLERI : belge === '' ? [] : TURLER[belge]);

export interface KayitFormu {
  belge: DenetimBelgesi | ''; cesit: 'denetim' | 'sonGun'; tur: string; baslangic: string; bitis: string; kurulus: string; aciklama: string; belgeSonu: string;
}
export const bosKayit: KayitFormu = { belge: '', cesit: 'denetim', tur: '', baslangic: '', bitis: '', kurulus: '', aciklama: '', belgeSonu: '' };
export const kayittanForm = (d: BelgeDenetimiSatiri): KayitFormu => ({
  belge: d.belge, cesit: d.sonGun ? 'sonGun' : 'denetim', tur: d.tur, baslangic: d.baslangic, bitis: d.bitis === d.baslangic ? '' : d.bitis,
  kurulus: d.kurulus ?? '', aciklama: d.aciklama ?? '', belgeSonu: '',
});

// EYDEP belgeleri değerlendirmeden en geç 15 gün önce teslim edilir; ön değerlendirmede teslim yoktur.
const BELGE_TESLIM_GUNU = 15;
export const belgeSonuGerekir = (f: KayitFormu): boolean => f.belge === 'eydep' && f.cesit === 'denetim' && f.tur !== TYPES_EY[0];
export const belgeSonuOner = (baslangic: string): string => (baslangic === '' ? '' : gunEkle(baslangic, -BELGE_TESLIM_GUNU));

export const formHatalari = (f: KayitFormu): AlanHatalari => ({
  ...(f.belge === '' ? { belge: 'Belge seçin.' } : {}),
  ...(f.tur.trim() === '' ? { tur: f.cesit === 'sonGun' ? 'Teslim edilecek işi yazın.' : 'Denetimin adını yazın.' } : {}),
  ...(f.baslangic === '' ? { baslangic: 'Tarih girin.' } : {}),
  ...(f.cesit === 'denetim' && f.bitis !== '' && f.baslangic !== '' && f.bitis < f.baslangic ? { bitis: 'Bitiş tarihi başlangıçtan önce olamaz.' } : {}),
});
const bosNull = (m: string): string | null => (m.trim() === '' ? null : m.trim());
export const ortakAlanlar = (f: KayitFormu) => ({
  tur: f.tur.trim(), baslangic: f.baslangic, bitis: f.cesit === 'sonGun' || f.bitis === '' ? f.baslangic : f.bitis, kurulus: bosNull(f.kurulus), aciklama: bosNull(f.aciklama),
});
export const ekleGovdesi = (f: KayitFormu, belge: DenetimBelgesi, ustId: number | null): BelgeDenetimiEkleGovdesi => ({
  belge, sonGun: f.cesit === 'sonGun', ustId, ...ortakAlanlar(f), sonGunler: belgeSonuGerekir(f) && f.belgeSonu !== '' ? [{ tur: BELGE_SONU_TURU, tarih: f.belgeSonu }] : [],
});

const gunFarki = (once: string, sonra: string): number => Math.round((Date.parse(sonra) - Date.parse(once)) / 86_400_000);
export function durumRozeti(d: BelgeDenetimiSatiri, bugun: string): { metin: string; ton: RozetTonu } {
  if (d.durum === 'iptal') return { metin: 'İptal', ton: 'pasif' };
  if (d.durum === 'yapildi') return { metin: 'Yapıldı', ton: 'tamam' };
  if (d.bitis < bugun) return d.sonGun ? { metin: 'Son günü geçti', ton: 'hata' } : { metin: 'Sonuç girilmedi', ton: 'hata' };
  const kalan = gunFarki(bugun, d.baslangic);
  if (kalan <= 0) return { metin: d.sonGun ? 'Son gün bugün' : 'Denetim günü', ton: 'uyari' };
  return { metin: `${String(kalan)} gün kaldı`, ton: kalan <= 30 ? 'uyari' : 'bilgi' };
}

export function ayir(l: readonly BelgeDenetimiSatiri[]): { siradaki: BelgeDenetimiSatiri[]; kapanan: BelgeDenetimiSatiri[] } {
  const sirala = (a: BelgeDenetimiSatiri, b: BelgeDenetimiSatiri): number => a.baslangic.localeCompare(b.baslangic) || a.id - b.id;
  return { siradaki: l.filter((d) => d.durum === 'planli').sort(sirala), kapanan: l.filter((d) => d.durum !== 'planli').sort((a, b) => sirala(b, a)) };
}

// Yapılan denetimin ardından aynı belgede plan varsa öneri çıkmaz. ISO 27001'in gözetim düzeni ISO 9001 ile aynıdır.
export function sonrakiOneri(d: BelgeDenetimiSatiri, hepsi: readonly BelgeDenetimiSatiri[]): { form: KayitFormu; neden: string } | null {
  if (d.sonGun || d.durum !== 'yapildi' || hepsi.some((x) => !x.sonGun && x.belge === d.belge && x.id !== d.id && x.durum !== 'iptal' && x.baslangic > d.bitis)) return null;
  const o = sonrakiDenetimOnerisi(yeniDenetim({ prog: d.belge === 'iso27001' ? 'iso9001' : d.belge, type: d.tur, date: d.baslangic, end: d.bitis }));
  const form: KayitFormu = { ...bosKayit, belge: d.belge, tur: o.type, baslangic: o.date, kurulus: d.kurulus ?? '' };
  return { form: { ...form, belgeSonu: belgeSonuGerekir(form) ? belgeSonuOner(o.date) : '' }, neden: o.why };
}

export const takvimOlaylari = (l: readonly BelgeDenetimiSatiri[]): TakvimOlayi[] => l.filter((d) => d.durum === 'planli').map((d) => ({
  kimlik: `belge-${String(d.id)}`, baslik: kayitAdi(d), aciklama: [d.kurulus, d.aciklama].filter((x) => x !== null).join('\n'),
  baslangic: d.baslangic, bitis: d.bitis, sonGun: d.sonGun,
}));
