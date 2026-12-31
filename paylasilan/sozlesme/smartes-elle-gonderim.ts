import { z } from 'zod';

// 5099: iş emrini SmartES'e kişi gönderir. Önizleme SmartES'e istek atmaz; gönder yalnız istek yazar, gönderim turu hemen ardından gönderir.
// yeni: SmartES'te açılacak; degisti: tezgâhtaki işi değiştiren alan farklı; kucuk-degisim: yalnız tarih, aday makine, öncelik gibi alanlar farklı;
// pasif: SmartES'te kapalı, gönderilirse yeniden açılır; sirada: istendi, gidiyor; gitmez: nedeni `neden` alanındadır.
export const SMARTES_GONDERIM_HALLERI = ['yeni', 'degisti', 'kucuk-degisim', 'guncel', 'pasif', 'sirada', 'gitmez'] as const;
export type SmartesGonderimHali = (typeof SMARTES_GONDERIM_HALLERI)[number];
export const SMARTES_GONDER_AZAMI = 1000;

export const smartesGonderimParametresi = z.object({ emirId: z.coerce.number().int().positive() });
export const smartesGonderimOnizlemesi = z.object({
  emirId: z.number().int(),
  emirNo: z.string(),
  baglantiAcik: z.boolean(),
  // false: gönderim otomatik; değişiklik kendiliğinden gider.
  elle: z.boolean(),
  // Emrin ürünü: alt parçası olmayan adımların grubu.
  urun: z.object({ kod: z.string().nullable(), ad: z.string().nullable() }),
  adimlar: z.array(z.object({
    isEmriId: z.number().int(),
    opNo: z.number().int(),
    ad: z.string(),
    hal: z.enum(SMARTES_GONDERIM_HALLERI),
    // SmartES'te kaydı yoksa null.
    smartesNo: z.string().nullable(),
    // Yeni işte gidecek ana değerler (eski null), gönderilmiş işte değişen alanlar.
    farklar: z.array(z.object({ alan: z.string(), eski: z.string().nullable(), yeni: z.string().nullable() })),
    neden: z.string().nullable(),
    // 5766: çok katmanlı emirde adımın alt parçası; emrin kendi ürününün adımında null. rotaOpNo: parçanın kendi rotasındaki OP; elle eklenen adımda null.
    parca: z.object({ dal: z.string(), kod: z.string().nullable(), ad: z.string().nullable(), rotaOpNo: z.number().int().nullable() }).nullable(),
    // Seçilen makine başta, adaylar sırayla; smartesKod null: SmartES karşılığı yok, o makine gitmez. Alan null: adım gönderilecek durumda değil.
    makineler: z.array(z.object({ ad: z.string(), secilen: z.boolean(), smartesKod: z.string().nullable() })).nullable(),
  })),
});
export type SmartesGonderimOnizlemesi = z.output<typeof smartesGonderimOnizlemesi>;

export const smartesGonderGovdesi = z.object({ isEmirleri: z.array(z.number().int().positive()).min(1).max(SMARTES_GONDER_AZAMI) }).strict();
export type SmartesGonderGovdesi = z.input<typeof smartesGonderGovdesi>;
// istenen: gönderilmek üzere sıraya giren adım; atlanan: gönderilemeyenler, nedeniyle.
export const smartesGonderCevabi = z.object({
  istenen: z.number().int(),
  atlanan: z.array(z.object({ isEmriId: z.number().int(), opNo: z.number().int(), emirNo: z.string(), neden: z.string() })),
});
export type SmartesGonderCevabi = z.output<typeof smartesGonderCevabi>;
