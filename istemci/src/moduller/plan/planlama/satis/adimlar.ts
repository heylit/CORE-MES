import { planIsleri, type PlanIsi } from '../maliyet/kurallar.ts';
import type { Bitenler } from '../motor/kurallar.ts';
import { gecmisOku, oncekineGore, type BitisKaydi } from '../sevkiyat/kurallar.ts';
import { gunYaz } from '../siparis/kurallar.ts';
import { adimAdi, siparisRotasi, type PlanlamaCalismasi } from '../tipler.ts';
import { sureYaz, type EmirKaydi } from './kurallar.ts';

// İş emrinin adımları rota sırasıyla: yeri ve günü plandan. Alt parçaların adımları kendi adlarıyla önce gelir (kök onları bekler).
export interface AdimSatiri { id: string; ad: string; yer: string; zaman: string; hal: 'bitti' | 'suruyor' | 'sirada' | 'yok' }
export interface AdimGrubu { id: string; parca: string | null; adimlar: AdimSatiri[] }

export function emirAdimlari(c: PlanlamaCalismasi, biten: Bitenler, e: EmirKaydi, yer: (m: string) => string): AdimGrubu[] {
  const D = c.D; const plan = planIsleri(c); const sirali = [...e.isler.filter((id) => id !== e.id), ...e.isler.filter((id) => id === e.id)];
  return sirali.flatMap((job): AdimGrubu[] => {
    const s = D.siparisler.find((x) => x.id === job); const u = D.urunler.find((x) => x.id === s?.urun);
    if (s === undefined) return [];
    const rota = siparisRotasi(s, u); const isler = plan.filter((r) => r.job === job);
    const adimlar = rota.flatMap((a, i): AdimSatiri[] => {
      const id = `${job}.${a.k}`;
      // Üst emrin yaptığı adım bu emrin işi değildir.
      if (biten.kolDisi?.has(id) === true) return [];
      // Elle bölünen adımın payları "id~2" kimliğiyle gelir; tek satırda toplanır.
      const l = isler.filter((r) => r.id === id || r.id.startsWith(`${id}~`)); const ad = adimAdi(rota, i);
      const yerler = [...new Set(l.map((r: PlanIsi) => (r.fas ? `${yer(r.m)} (fason)` : yer(r.m))))].join(', ');
      const bitti = biten.adim.has(id) || biten.siparis.has(job) || (l.length > 0 && l.every((r) => r.done));
      if (bitti) return [{ id, ad, yer: yerler, zaman: 'bitti', hal: 'bitti' }];
      if (l.length === 0) return [{ id, ad, yer: '', zaman: 'planda yok', hal: 'yok' }];
      const bas = gunYaz(D, Math.min(...l.map((r) => r.S))), son = gunYaz(D, Math.max(...l.map((r) => r.C)));
      if (l.some((r) => r.act)) return [{ id, ad, yer: yerler, zaman: `sürüyor, ${son} biter`, hal: 'suruyor' }];
      return [{ id, ad, yer: yerler, zaman: bas === son ? bas : `${bas} – ${son}`, hal: 'sirada' }];
    });
    return adimlar.length === 0 ? [] : [{ id: job, parca: job === e.id ? null : u?.ad ?? s.urun, adimlar }];
  });
}

export const GECMIS_SINIRI = 5;
export interface GecmisSatiri { sira: number; t: number; yazi: string; fark: string | null; kaynak: string }
// Emrin plandaki bitiş gününün değişimleri, en yenisi üstte; ilk plan en altta. Tek kayıt varsa değişiklik yoktur.
export function bitisGecmisi(c: PlanlamaCalismasi, id: string): GecmisSatiri[] {
  const l: BitisKaydi[] = gecmisOku(c, id);
  if (l.length < 2) return [];
  return l.map((k, sira): GecmisSatiri => {
    const f = oncekineGore(l, sira);
    return { sira, t: k.t, yazi: gunYaz(c.D, k.C), fark: f === null ? null : f === 0 ? 'aynı gün' : `${sureYaz(Math.abs(f))} ${f > 0 ? 'geriye kaydı' : 'öne geldi'}`, kaynak: k.kaynak };
  }).reverse().slice(0, GECMIS_SINIRI);
}
