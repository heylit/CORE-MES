import { z } from 'zod';
import { uc } from '#cekirdek/uc.ts';
import { denemeIsaretliKimlikler } from '../../ayarlar/disari.ts';
import { kayitAramaCevapSemasi, kayitAramaSorguSemasi } from '#paylasilan/ikinci-menu.ts';
import { KAYIT_ARAMA_EN_COK_SONUC } from '#paylasilan/sayfa-tanimi.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ISTASYON_ARAMASI, emirKayitAra } from './kaynak.ts';
import { emirAra } from './sorgular.ts';

// Ortak seçici biçimi (KayitSecici): emir no ve parça. Formu dolduran bağlı alanda emri yalnız bunlarla seçer (4016-3 b); emir
// ayrıntısı açılmaz. Operatörün istasyonla daralan araması Ctrl K'dadır; bu uç seçim içindir.
const SECIM_OKUMA = { biri: [...ADIMLI_OKUMA_ISLEMLERI, 'formlar.doldur'] } as const;
const SECIM_EN_COK = 20;
const emirSecimSorgusu = z.object({ q: z.string().trim().max(60).prefault('') });
const emirSecimCevabi = z.object({
  sonuclar: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string(), aktif: z.boolean(), ust: z.null() })),
  dahaVar: z.boolean(),
});

export const aramaUclari = [
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/secim-ara',
    yetki: SECIM_OKUMA,
    sorgu: emirSecimSorgusu,
    cevap: emirSecimCevabi,
    isle: async ({ db, sorgu }) => {
      // Deneme işaretli emir seçimde de çıkmaz (Ctrl K ile aynı, 3395 madde 2).
      const satirlar = await emirAra(db, sorgu.q, SECIM_EN_COK + 1, await denemeIsaretliKimlikler(db, 'uretim_emri'));
      return {
        sonuclar: satirlar.slice(0, SECIM_EN_COK).map((e) => ({
          id: e.id, kod: e.emirNo, ad: [e.parcaNo, e.parcaAd].filter((p) => p !== null && p.trim() !== '').join(' '),
          aktif: e.durum !== 'iptal' && e.durum !== 'bitti', ust: null,
        })),
        dahaVar: satirlar.length > SECIM_EN_COK,
      };
    },
  }),
  // Emir kaynağının eski ucu (kart #1221): genel arama artık çekirdekten (`kayitAramaKaynaklari`) sorar; uç, aynı aramayı doğrudan
  // isteyenler için kalır.
  uc({
    yontem: 'GET',
    yol: '/uretim-emirleri/ara',
    yetki: { biri: [...ADIMLI_OKUMA_ISLEMLERI, ISTASYON_ARAMASI] },
    sorgu: kayitAramaSorguSemasi,
    cevap: kayitAramaCevapSemasi,
    isle: async ({ db, sorgu, kullanici }) => ({ sonuclar: await emirKayitAra(db, kullanici, sorgu.q, KAYIT_ARAMA_EN_COK_SONUC) }),
  }),
];
