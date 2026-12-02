import { z } from 'zod';

// Parça SOP'si (3957; 1 b, 2 a): parçanın yürürlükteki rotasının her operasyonu ve operatörün göreceği talimat. Talimat operasyonun
// kendi talimatıdır; yoksa operasyon tipinin emre gelen talimat şablonu (varsayılan SOP) emre kopyalanır (rota 3249 b). Proses yazmaz:
// talimat Reçete ve Rota'da da düzenlenir (3957-2), şablonlar Şartname ve talimatlar sayfasındadır.

const kimlik = z.coerce.number<number>().int().positive().max(2147483647);
export const parcaSopSorgusu = z.object({ malzemeNo: kimlik });

// varsayilan: talimat operasyon tipinin varsayılan şablonundan kopyalandı; baska-sablon: başka bir şablondan (parçaya özel seçim);
// elle: kökeni olmayan, parçaya elle yazılmış talimat; sablon: operasyonun talimatı yok, emre varsayılan şablon gelir;
// yok: ne talimat ne varsayılan şablon var, emre kontrol listesi gitmez.
export const SOP_KAYNAKLARI = ['varsayilan', 'baska-sablon', 'elle', 'sablon', 'yok'] as const;
export type SopKaynagi = (typeof SOP_KAYNAKLARI)[number];

const sablonOzeti = z.object({ id: z.number().int(), kod: z.string(), ad: z.string() });

export const sopAdimi = z.object({
  sira: z.number().int(),
  baslik: z.string(),
  metin: z.string().nullable(),
  // Adımın kontrolü (rota talimat adımının türü): yok, onay, olcum, foto, secim.
  kontrol: z.string(),
  zorunlu: z.boolean(),
  medyaSayisi: z.number().int().nonnegative(),
});

export const sopOperasyonu = z.object({
  opNo: z.number().int(),
  ad: z.string(),
  fason: z.boolean(),
  operasyonTipi: z.object({ id: z.number().int(), ad: z.string() }),
  kaynak: z.enum(SOP_KAYNAKLARI),
  // Operasyon tipinin emre gelen aktif şablonu; yoksa null.
  varsayilan: sablonOzeti.nullable(),
  // Operasyonun yayındaki son talimat sürümü; yoksa null. koken: kopyalandığı şablon ve şablon sürümü.
  talimat: z.object({ surum: z.number().int(), koken: z.object({ sablon: sablonOzeti, surum: z.number().int() }).nullable() }).nullable(),
  // Yayınlanmamış taslak sürümü; yoksa null.
  taslak: z.object({ surum: z.number().int() }).nullable(),
  // Operatörün göreceği adımlar: talimat varsa yayındaki sürümün, yoksa varsayılan şablonun; ikisi de yoksa boş.
  adimlar: z.array(sopAdimi),
});

export const parcaSopCevabi = z.object({
  malzeme: z.object({ no: z.number().int(), kod: z.string(), ad: z.string().nullable() }),
  // Yürürlükteki rota revizyonunun harfi; yürürlükte rota yoksa null ve operasyon listesi boştur.
  rota: z.object({ revizyon: z.string() }).nullable(),
  operasyonlar: z.array(sopOperasyonu),
});

export type SopAdimi = z.output<typeof sopAdimi>;
export type SopOperasyonu = z.output<typeof sopOperasyonu>;
export type ParcaSopCevabi = z.output<typeof parcaSopCevabi>;
