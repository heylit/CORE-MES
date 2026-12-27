import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { soruSemasi } from './denetim-sorulari.ts';
import { dosyaOzeti } from './dosya.ts';
import { kademeSemasi } from './denetim-plani.ts';

// İç denetimin yürütülmesi (4881 D2b): planlanır, başlar (yayındaki sorulara bağlanır), soru soru cevaplanır, biter ya da iptal edilir.

export const IC_DENETIM_DURUMLARI = ['planli', 'suruyor', 'bitti', 'iptal'] as const;
export const CEVAP_SONUCLARI = ['uygun', 'uygun_degil', 'gozlem', 'bakilmadi'] as const;
export const BULGU_SEVIYELERI = ['minor', 'major'] as const;
export const DOF_BAGI_DURUMLARI = ['acik', 'kapali', 'silinmis'] as const;
export const AZAMI_GORULEN = 2000;
export const AZAMI_NEDEN = 500;
export const AZAMI_CEVAP_FOTOGRAFI = 10;

const kimlik = z.coerce.number<number>().int().positive();
const gonderilen = z.number().int().positive();
export const icDenetimParametresi = z.object({ id: kimlik });
export const icDenetimFotografParametresi = z.object({ id: kimlik, soruId: kimlik, ozet: dosyaOzeti });

const planAlanlari = { departmanNo: gonderilen, listeId: gonderilen, denetciId: gonderilen, planTarihi: tarihSemasi };
export const icDenetimPlanlaGovdesi = z.object(planAlanlari);
export const icDenetimDuzenleGovdesi = z.object({ ...planAlanlari, ...beklenenSurum });
export const icDenetimSurumGovdesi = z.object(beklenenSurum);
export const icDenetimIptalGovdesi = z.object({ neden: z.string().trim().min(1, 'İptal nedenini yazın.').max(AZAMI_NEDEN), ...beklenenSurum });

const bosMetin = (azami: number) => z.string().trim().max(azami, `En çok ${String(azami)} karakter olur.`).nullable().transform((m) => (m === '' ? null : m));
// Sonuç hangi alanı istiyorsa o alan dolu gelir; istemediği alan boş gelir (veritabanı kısıtı iki yönlüdür).
export const cevapGovdesi = z.object({
  soruId: gonderilen,
  sonuc: z.enum(CEVAP_SONUCLARI),
  gorulen: bosMetin(AZAMI_GORULEN),
  bakilmamaNedeni: bosMetin(AZAMI_NEDEN),
  sorumluId: gonderilen.nullable(),
  takipTarihi: tarihSemasi.nullable(),
  seviye: z.enum(BULGU_SEVIYELERI).nullable(),
  // Bu cevabın okunduğu sürüm; henüz cevap yoksa 0.
  surum: z.number().int().min(0),
}).superRefine((g, c) => {
  const iste = (alan: string, kosul: boolean, message: string) => { if (kosul) c.addIssue({ code: 'custom', path: [alan], message }); };
  const bulgu = g.sonuc === 'uygun_degil';
  iste('gorulen', (bulgu || g.sonuc === 'gozlem') && g.gorulen === null, 'Ne görüldüğünü yazın.');
  iste('bakilmamaNedeni', g.sonuc === 'bakilmadi' && g.bakilmamaNedeni === null, 'Neden bakılmadığını yazın.');
  iste('bakilmamaNedeni', g.sonuc !== 'bakilmadi' && g.bakilmamaNedeni !== null, 'Bakılmama nedeni yalnız "Bakılmadı" sonucunda yazılır.');
  iste('sorumluId', bulgu && g.sorumluId === null, 'Sorumluyu seçin.');
  iste('takipTarihi', bulgu && g.takipTarihi === null, 'Takip tarihini girin.');
  iste('seviye', bulgu && g.seviye === null, 'Seviyeyi seçin.');
  iste('sonuc', !bulgu && (g.sorumluId !== null || g.takipTarihi !== null || g.seviye !== null), 'Sorumlu, tarih ve seviye yalnız "Uygun değil" sonucunda yazılır.');
});
export const fotografEkleGovdesi = z.object({ soruId: gonderilen, ozet: dosyaOzeti, ad: z.string().trim().min(1).max(120) });
export const fotografKaldirGovdesi = z.object({ soruId: gonderilen, ozet: dosyaOzeti });

const kisi = z.object({ id: z.number().int(), ad: z.string() });
const departman = z.object({ no: z.number().int(), ad: z.string() });
export const icDenetimSatiri = z.object({
  id: z.number().int(),
  no: z.string(),
  departman,
  liste: z.object({ id: z.number().int(), ad: z.string() }),
  denetci: kisi,
  planTarihi: tarihSemasi,
  durum: z.enum(IC_DENETIM_DURUMLARI),
  baslama: zamanSemasi.nullable(),
  bitis: zamanSemasi.nullable(),
  // Planlı denetimde soru sayısı bilinmez: soru sürümü başlarken bağlanır.
  soruSayisi: z.number().int().nullable(),
  cevapSayisi: z.number().int(),
  uygunDegil: z.number().int(),
  surum: surumSemasi,
});
export const icDenetimlerCevabi = z.object({
  bugun: tarihSemasi,
  denetimler: z.array(icDenetimSatiri),
  departmanlar: z.array(departman),
  // Yalnız kullanılan ve yayında sürümü olan listeler.
  listeler: z.array(z.object({ id: z.number().int(), ad: z.string(), departmanNo: z.number().int().nullable() })),
  // Denetim'e yazabilen etkin kişiler; departmanı bilinmeyen kişide null.
  denetciler: z.array(kisi.extend({ departmanNo: z.number().int().nullable(), kademe: kademeSemasi.nullable() })),
});
export const icDenetimCevabi = icDenetimSatiri.extend({
  bitiren: kisi.nullable(),
  iptal: z.object({ zaman: zamanSemasi, neden: z.string(), kisi }).nullable(),
  // Bu kişi denetime yazabilir mi; yazamıyorsa nedeni (kendi bölümü).
  yazmaEngeli: z.string().nullable(),
  sorular: z.array(soruSemasi.extend({
    id: z.number().int(),
    cevap: z.object({
      sonuc: z.enum(CEVAP_SONUCLARI),
      gorulen: z.string().nullable(),
      bakilmamaNedeni: z.string().nullable(),
      sorumlu: kisi.nullable(),
      takipTarihi: tarihSemasi.nullable(),
      seviye: z.enum(BULGU_SEVIYELERI).nullable(),
      // Bulgunun Kalite Merkezi'ndeki DÖF'ü; bu bağdan önce bitmiş denetimde ve biten kadar null. Kimlik yalnız Kalite kaydını görebilene gelir.
      dof: z.object({ durum: z.enum(DOF_BAGI_DURUMLARI), no: z.string().nullable(), kimlik: z.string().nullable() }).nullable(),
      cevaplayan: kisi,
      zaman: zamanSemasi,
      surum: surumSemasi,
      fotograflar: z.array(z.object({ ozet: dosyaOzeti, ad: z.string() })),
    }).nullable(),
  })),
});

export type IcDenetimDurumu = (typeof IC_DENETIM_DURUMLARI)[number];
export type CevapSonucu = (typeof CEVAP_SONUCLARI)[number];
export type BulguSeviyesi = (typeof BULGU_SEVIYELERI)[number];
export type IcDenetimSatiri = z.output<typeof icDenetimSatiri>;
export type IcDenetimlerCevabi = z.output<typeof icDenetimlerCevabi>;
export type IcDenetimCevabi = z.output<typeof icDenetimCevabi>;
export type IcDenetimSorusu = IcDenetimCevabi['sorular'][number];
export type IcDenetimPlanlaGovdesi = z.input<typeof icDenetimPlanlaGovdesi>;
export type IcDenetimDuzenleGovdesi = z.input<typeof icDenetimDuzenleGovdesi>;
export type IcDenetimIptalGovdesi = z.input<typeof icDenetimIptalGovdesi>;
export type CevapGovdesi = z.input<typeof cevapGovdesi>;
export type CevapKaydi = z.output<typeof cevapGovdesi>;
export type FotografEkleGovdesi = z.input<typeof fotografEkleGovdesi>;
export type FotografKaldirGovdesi = z.input<typeof fotografKaldirGovdesi>;
