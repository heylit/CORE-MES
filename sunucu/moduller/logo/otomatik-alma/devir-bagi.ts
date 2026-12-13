import { type Db, kayitNoktasi } from '#cekirdek/db.ts';
import type { LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import type { LogoBagliAcikKayit, LogoDevirBagi, LogoDevirEslemesi, LogoDevirSonucu } from '../../satin-alma/disari.ts';
import { BILINMEYEN_ZAMAN, devirBagAdayi, type DevirSatiri, tekSatirEslemesi } from '../logodan-alma-kurallari.ts';
import { OTOMATIK_ALMA_DENETIM_YOLU, OTOMATIK_ALMA_KAYNAGI } from './kurallar.ts';
import { donemBaslangici } from './sorgular.ts';

// 4431 D2 (kart a): yeni dönemde görünen fiş önceki dönemde bağlı açık CORE kaydının devriyse (logodan-alma-kurallari devirBagAdayi) bağ yeni
// döneme taşınır: kayıt numarası, damga ve satır numaraları sahibi modülde (kilit, yeniden okuma, hareket), ayna "bagli", denetimde eski ve yeni
// ile satır eşlemesi (geri alma elle). Yeni numaraya başka kayıt bağlıysa (tekil ihlal) bağlanmaz, fiş "bekliyor" kalır.
export type DevirBagiSonucu =
  | { tur: 'bagli'; coreId: number; coreNo: string }
  | { tur: 'cakisti'; coreNo: string }
  | null;
export const DEVIR_BAGI_ILETILERI = {
  hareket: (eski: string, eskiDonem: number | null, yeni: number, yeniDonem: number) =>
    `Logo devri: kayıt ${eski} dönem ${eskiDonem === null ? 'bilinmiyor' : String(eskiDonem)} -> kayıt ${String(yeni)} dönem ${String(yeniDonem)} (otomatik bağlandı).`,
  cakisti: (no: string) => `Önceki Logo döneminden devredilmiş: CORE'da ${no} ile eşleşti ama bu dönemin Logo kaydı CORE'da başka bir kayda bağlı; bağlanmadı, Logo'da ve CORE'da kontrol edin.`,
};

export async function devirBagla(
  db: Db, tur: LogoOtomatikAlmaTuru,
  fis: { logoKayitNo: number; no: string | null; satirlar: readonly DevirSatiri[]; ilkGorulme: Date }, yer: { firma: number; donem: number },
  adaylar: readonly LogoBagliAcikKayit[],
  bagla: (g: LogoDevirBagi, esle: LogoDevirEslemesi) => Promise<LogoDevirSonucu | null>,
): Promise<DevirBagiSonucu> {
  if (adaylar.length === 0) return null;
  const a = devirBagAdayi(fis, yer, await donemBaslangici(db, tur, yer),
    adaylar.map((x) => ({ ...x, bag: { firma: x.firma, donem: x.donem, zaman: x.zaman ?? BILINMEYEN_ZAMAN } })));
  if (a === null) return null;
  const k = a.aday;
  // Denetim için eski satır numaraları kilitten sonraki okumadan alınır.
  let eskiRefler = new Map<string, string | null>();
  const esle: LogoDevirEslemesi = (taze) => {
    eskiRefler = new Map(taze.satirlar.map((x) => [x.anahtar, x.ref]));
    return tekSatirEslemesi(fis.satirlar, taze.satirlar)?.map((e) => ({ satirId: Number(e.core), ref: e.logo })) ?? null;
  };
  const r = await kayitNoktasi(db, () => bagla({
    coreId: k.coreId, eskiKayitNo: k.kayitNo, yeniKayitNo: String(fis.logoKayitNo), yer, kisiId: null,
    metin: DEVIR_BAGI_ILETILERI.hareket(k.kayitNo, k.donem, fis.logoKayitNo, yer.donem),
  }, esle));
  if (!r.tamam) {
    if (r.kisit?.kisit?.endsWith('_logo_kayit_no_tek') === true) return { tur: 'cakisti', coreNo: k.no };
    throw r.hata;
  }
  if (r.deger === null) return null;
  await denetimYaz(db, {
    kisiId: null, yontem: 'POST', yol: OTOMATIK_ALMA_DENETIM_YOLU, modul: 'logo', yetki: 'satin-alma.yaz',
    parametre: { tur, logoKayitNo: fis.logoKayitNo, logoNo: fis.no },
    govde: {
      kaynak: OTOMATIK_ALMA_KAYNAGI, islem: 'devir-bagi', coreId: k.coreId, coreNo: k.no,
      eski: { kayitNo: k.kayitNo, firma: k.firma, donem: k.donem }, yeni: { kayitNo: String(fis.logoKayitNo), firma: yer.firma, donem: yer.donem },
      satirlar: [
        ...r.deger.esleme.map((x) => ({ satirId: x.satirId, eskiRef: eskiRefler.get(String(x.satirId)) ?? null, yeniRef: x.ref })),
        ...r.deger.bosalan.map((x) => ({ satirId: x.satirId, eskiRef: x.eskiRef, yeniRef: null })),
      ],
    },
  });
  return { tur: 'bagli', coreId: k.coreId, coreNo: k.no };
}
