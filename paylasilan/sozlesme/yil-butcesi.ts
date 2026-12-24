import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { BUTCE_GIDER_KALEMLERI, BUTCE_KALEMLERI, negatifOlmayanTutar } from './finans.ts';

// 4947 madde 22: yıllık bütçe, birim (İK departmanı) ve kalem başına aylık TL tutar. Birim boşsa "Şirket geneli".
export const YIL_BUTCESI_KALEMLERI = ['gelir', ...BUTCE_GIDER_KALEMLERI] as const;
export type YilButcesiKalemi = (typeof YIL_BUTCESI_KALEMLERI)[number];
export const YIL_BUTCESI_DURUMLARI = ['taslak', 'onayda', 'onayli', 'geri_alindi', 'vazgecildi'] as const;
export const YIL_BUTCESI_OLAYLARI = ['gonder', 'geri_cek', 'geri_gonder', 'onayla', 'onay_geri_al', 'vazgec'] as const;
// 'ilk' yılın bütçesidir; ötekiler onaylı bütçeyi başlangıç ayından itibaren değiştirir.
export const YIL_BUTCESI_TURLERI = ['ilk', 'revizyon', 'aktarim', 'ek_odenek'] as const;
export const ILK_BUTCE_YILI = 2027;
export const SON_BUTCE_YILI = 2100;

const numerik = z.string();
const birimNo = z.number().int().positive().nullable();
const ay = z.number().int().min(1).max(12);
const yil = z.number().int().min(ILK_BUTCE_YILI, `Bütçe yılı en erken ${ILK_BUTCE_YILI} olur.`).max(SON_BUTCE_YILI);

// Sürüm verilmezse açık (taslak ya da onayda) sürüm, yoksa geçerli olan gelir.
export const yilButcesiSorgusu = z.object({ yil: z.coerce.number().pipe(yil), surumNo: z.coerce.number().int().positive().optional() });
export const yilButcesiAcGovdesi = z.object({ yil });
export const yilButcesiDegisiklikGovdesi = z.object({ yil, tur: z.enum(['revizyon', 'aktarim', 'ek_odenek']), baslangicAyi: ay });
export const yilButcesiParametresi = z.object({ id: z.coerce.number().int().positive() });

// `tutar: null` hücreyi boşaltır; sıfır ile boş ayrıdır (sıfır "harcanmayacak", boş "girilmedi").
export const yilButcesiHucreleriGovdesi = z.object({
  ...beklenenSurum,
  birimNo,
  hucreler: z.array(z.object({ kalem: z.enum(YIL_BUTCESI_KALEMLERI), ay, tutar: negatifOlmayanTutar.nullable() }))
    .min(1).max(YIL_BUTCESI_KALEMLERI.length * 12)
    .refine((h) => new Set(h.map((x) => `${x.kalem}:${x.ay}`)).size === h.length, 'Aynı kalem ve ay bir kez gönderilir.'),
});
// Tutar kaynağın seçilen aylarından aynı ayların hedefine taşınır; gelir aktarılmaz.
const aktarmaTarafi = z.object({ birimNo, kalem: z.enum(BUTCE_GIDER_KALEMLERI) });
export const yilButcesiAktarGovdesi = z.object({
  ...beklenenSurum, kaynak: aktarmaTarafi, hedef: aktarmaTarafi, tutar: negatifOlmayanTutar.refine((t) => Number(t) > 0, 'Aktarılacak tutar sıfırdan büyük olmalı.'),
  aylar: z.array(ay).min(1, 'En az bir ay seçilir.').refine((a) => new Set(a).size === a.length, 'Aynı ay bir kez gönderilir.'),
}).refine((g) => g.kaynak.birimNo !== g.hedef.birimNo || g.kaynak.kalem !== g.hedef.kalem, { message: 'Kaynak ile hedef aynı olamaz.', path: ['hedef'] });
export const yilButcesiDurumGovdesi = z.object({ ...beklenenSurum });
// Gerekçe yalnız onaylı bütçeyi değiştiren sürümde istenir.
export const yilButcesiGonderGovdesi = z.object({ ...beklenenSurum, gerekce: z.string().trim().min(3, 'Gerekçe en az 3 karakter olmalı.').max(1000).nullable().default(null) });
export const yilButcesiOnaylaGovdesi = z.object({ ...beklenenSurum, not: z.string().trim().min(3, 'Not en az 3 karakter olmalı.').max(300).nullable() });
export const yilButcesiGeriGonderGovdesi = z.object({ ...beklenenSurum, neden: z.string().trim().min(3, 'Neden en az 3 karakter olmalı.').max(300) });

const kisiSemasi = z.object({ id: z.number().int(), ad: z.string().nullable() });
const surumBilgisi = { surumNo: z.number().int(), durum: z.enum(YIL_BUTCESI_DURUMLARI), tur: z.enum(YIL_BUTCESI_TURLERI), baslangicAyi: z.number().int().nullable() };
const hucreSemasi = z.object({ birimNo: z.number().int().nullable(), kalem: z.enum(YIL_BUTCESI_KALEMLERI), ay: z.number().int(), tutar: numerik });
export const yilButcesiSemasi = z.object({
  id: z.number().int(), yil: z.number().int(), ...surumBilgisi, surum: surumSemasi,
  hazirlayan: kisiSemasi, olusturma: zamanSemasi,
  // Son işlemler, yeniden eskiye; geri gönderme nedeni burada okunur.
  olaylar: z.array(z.object({ islem: z.enum(YIL_BUTCESI_OLAYLARI), kisi: kisiSemasi, zaman: zamanSemasi, neden: z.string().nullable() })),
  hucreler: z.array(hucreSemasi),
  // Yalnız onaylı bütçeyi değiştiren sürümde: üstüne açıldığı sürüm ve tutarları.
  onceki: z.object({ surumNo: z.number().int(), hucreler: z.array(hucreSemasi) }).nullable(),
});
export const yilButcesiCevabi = z.object({
  yil: z.number().int(),
  butce: yilButcesiSemasi.nullable(),
  // Yılın bütün sürümleri, yeniden eskiye; hesapların okuduğu sürüm `gecerliSurumNo`dur (onaylı sürüm yoksa boş).
  surumler: z.array(z.object(surumBilgisi)), gecerliSurumNo: z.number().int().nullable(),
  // Onaylı bütçenin değişebilen ilk ayı; yıl bittiyse boş.
  degisebilenIlkAy: z.number().int().nullable(),
  // Açık değişiklikte birim ve kalemin yıl içinde kullanılmış (gerçekleşen ve bağlanan) tutarı; öteki sürümlerde boştur.
  kullanilan: z.array(z.object({ birimNo: z.number().int().nullable(), kalem: z.enum(BUTCE_GIDER_KALEMLERI), tutar: numerik })),
  // İK'nın geçerli departmanları; bütçede tutarı olup listeden kalkan departman adı bilinmeden de satırda kalır.
  birimler: z.array(z.object({ no: z.number().int(), ad: z.string(), kapali: z.boolean() })),
  // Eski aylık bütçeden "Şirket geneli"nin boş hücrelerine yazılabilecek hücre sayısı.
  eskidenDolacak: z.number().int(),
});
// Geçerli bütçe: seçimi sunucu yapar, okuyan hiçbir ekran ya da hesap sürüm seçmez. Onaylı yılın her ayı yıl bütçesinden okunur (şirket
// toplamı; satırı olmayan kalem ve ay girilmemiştir); öteki aylar eski aylık bütçenin bugün geçerli tutarlarını kullanır.
export const gecerliButceCevabi = z.object({
  eski: z.array(z.object({ kategori: z.enum(BUTCE_KALEMLERI), tutar: numerik })),
  yillar: z.array(z.object({
    yil: z.number().int(), surumNo: z.number().int(), onay: zamanSemasi,
    satirlar: z.array(z.object({ kalem: z.enum(YIL_BUTCESI_KALEMLERI), ay: z.number().int(), tutar: numerik })),
  })),
  // Siparişinin satırları kendi kaleminden başka kaleme giden faturalar (TL kuruş). Boş kalem: satın alma kategorisi eşlenmemiş.
  kalemPaylari: z.array(z.object({ belgeId: z.number().int(), paylar: z.array(z.object({ kalem: z.enum(BUTCE_GIDER_KALEMLERI).nullable(), kurus: z.number().int() })) })),
});
export type GecerliButce = z.output<typeof gecerliButceCevabi>;
// Gider formlarının birim listesi: bütçeyi görmeyen de belgeye birim yazar, bu yüzden bütçe cevabından ayrıdır.
export const butceBirimleriCevabi = z.object({ birimler: z.array(z.object({ no: z.number().int(), ad: z.string() })) });
export type ButceBirimleriCevabi = z.output<typeof butceBirimleriCevabi>;
export const yilButcesiYazmaCevabi = z.object({ id: z.number().int(), surum: surumSemasi });
export type YilButcesiCevabi = z.output<typeof yilButcesiCevabi>;
export type YilButcesi = z.output<typeof yilButcesiSemasi>;
export type YilButcesiDurumu = (typeof YIL_BUTCESI_DURUMLARI)[number];
export type YilButcesiOlayi = (typeof YIL_BUTCESI_OLAYLARI)[number];
export type YilButcesiTuru = (typeof YIL_BUTCESI_TURLERI)[number];

// Aylık gerçekleşme raporu. Birim: 'hepsi' bütün birimler, 'genel' birimi yazılmamış gider ve "Şirket geneli" bütçesi, sayı departman.
export const butceRaporuSorgusu = z.object({
  yil: z.coerce.number().pipe(yil), ay: z.coerce.number().pipe(ay),
  // Gelmezse okuyanın kapsamının başı: hepsini görende bütün birimler, birim müdüründe ilk birimi.
  birim: z.union([z.literal('hepsi'), z.literal('genel').transform(() => null), z.coerce.number().int().positive()]).optional(),
});
// Notun kapsamı raporun birim seçimidir; tutarlar yazıldığı andaki birikimli bütçe ve gerçekleşendir.
const raporBirimi = z.union([z.literal('hepsi'), z.number().int()]).nullable();
export const sapmaNotuSemasi = z.object({
  ay: z.number().int(), neden: z.string(), onlem: z.string().nullable(), butce: numerik, gerceklesen: numerik, kisi: kisiSemasi, zaman: zamanSemasi,
  // Notun ayı raporunkiyle aynı olup tutarı sonradan değiştiyse.
  eskiTutar: z.boolean(),
});
const donem = { butce: numerik.nullable(), gerceklesen: numerik, sapma: numerik.nullable() };
export const butceRaporuSatiri = z.object({
  // Boş kalem: satın alma kategorisinin bütçe kalemi eşlenmemiş gider.
  kalem: z.enum(YIL_BUTCESI_KALEMLERI).nullable(),
  ay: z.object(donem), birikimli: z.object({ ...donem, oran: z.number().nullable(), sinirAsildi: z.boolean() }),
  baglanan: numerik, yillikButce: numerik.nullable(), tahmin: numerik, butcesizAy: z.number().int(),
  sapmaNotu: sapmaNotuSemasi.nullable(),
});
export type SapmaNotu = z.output<typeof sapmaNotuSemasi>;
export const sapmaNotuGovdesi = z.object({
  yil, ay, birim: z.union([z.literal('hepsi'), z.number().int().positive()]).nullable(), kalem: z.enum(YIL_BUTCESI_KALEMLERI),
  neden: z.string().trim().min(3, 'Neden en az 3 karakter olmalı.').max(500), onlem: z.string().trim().min(3, 'Önlem en az 3 karakter olmalı.').max(500).nullable(),
});
export const sapmaNotuYazmaCevabi = z.object({ id: z.number().int() });
// Birim müdürü yalnız yöneticisi olduğu departmanları, personel hariç görür; `tam` bütün birimleri görendir.
export const butceRaporuKapsamiCevabi = z.object({ tam: z.boolean(), birimler: z.array(z.object({ no: z.number().int(), ad: z.string() })) });
export type ButceRaporuKapsami = z.output<typeof butceRaporuKapsamiCevabi>;
// Notta sayılan fatura ve sipariş satırları; her nottan en çok `NOT_KAYDI_SINIRI` satır, tutarı büyük olan önce.
export const NOT_KAYDI_SINIRI = 200;
export const RAPOR_NOTLARI = ['siparistenDagitilan', 'siparisiBagsiz', 'faturasiEksik', 'faturasiBaglanmamis', 'sonrakiYil', 'hesaplanamayan'] as const;
const notKaydi = z.object({ not: z.enum(RAPOR_NOTLARI), no: z.string().nullable(), firma: z.string().nullable(), tarih: tarihSemasi.nullable(), tutar: numerik.nullable() });
const adetliTutar = z.object({ adet: z.number().int(), tutar: numerik });
export const butceRaporuCevabi = z.object({
  yil: z.number().int(), ay: z.number().int(), birim: raporBirimi, personelHaric: z.boolean(), notYazar: z.boolean(),
  birimler: z.array(z.object({ no: z.number().int(), ad: z.string() })),
  // Boş: yılın onaylı bütçesi yok, rapor çizilmez.
  kaynak: z.object({ surumNo: z.number().int(), onay: zamanSemasi }).nullable(),
  satirlar: z.array(butceRaporuSatiri), giderToplami: butceRaporuSatiri.nullable(),
  notlar: z.object({ siparistenDagitilan: z.number().int(), siparisiBagsiz: adetliTutar, faturasiBaglanmamis: adetliTutar, faturasiEksik: adetliTutar, sonrakiYil: adetliTutar, hesaplanamayan: z.number().int(), yaklasik: z.number().int(), eslenmemisBirim: z.number().int() }).nullable(),
  // Yalnız bütün birimleri görene gelir; birim müdüründe boştur.
  notKayitlari: z.array(notKaydi),
  // Sınırı aşan, bu ay için nedeni yazılmamış satırlar; bütün birimler görünümünde birimlerinki de.
  nedenBekleyen: z.array(z.object({ birim: raporBirimi, kalem: z.enum(YIL_BUTCESI_KALEMLERI) })),
});
export type ButceRaporuCevabi = z.output<typeof butceRaporuCevabi>;
