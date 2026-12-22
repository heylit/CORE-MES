import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi, bulunamadi, dogrulama, gecersiz, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { korumaliSil, kullanimIletisi, kullanimYerleriniSay } from '#cekirdek/kullanim-yerleri.ts';
import type { KullanimYeri } from '#cekirdek/kullanim-yerleri.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import type { RolEkleCevabi, RolIslemleriCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import type { Ret } from '../kurallar.ts';
import { ILETILER as KISI_ILETILERI } from '../kurallar.ts';
import { rolIslemleriGetir } from '../servis.ts';
import { bayrakliRolleriKilitle, kisiBayrakliMi } from '../sorgular.ts';
import {
  ILETILER, acilisSayfasiGecerli, kopyalamaReddi, ozelRolReddi, rolAdiGecerli, rolAdiniDuzelt, rolKoduKoku, rolYonetmeReddi,
} from './kurallar.ts';
import { rolAdiVarMi, rolGuncelle, rolIslemleriniKopyala, rolSatiriBul, rolSatiriniSil, rolYaz } from './sorgular.ts';
import type { OzelRolSatiri } from './sorgular.ts';

type DenetimEki = (satirlar: readonly DenetimSecimi[]) => void;

// Rolü yabancı anahtarsız tutan yerler (dizi sütunu, ayar metni) silmeyi kendiliğinden durdurmaz; sahibi modül sayacını kablolamada verir.
export type RolKullanimSayaci = (db: Db, rol: { id: number; kod: string }) => Promise<number>;
const sayaclar = new Map<string, RolKullanimSayaci>();
export function rolKullanimiKaydet(yer: string, sayac: RolKullanimSayaci): void {
  sayaclar.set(yer, sayac);
}

const AD_KISITI = { rol_ozel_ad_tek: { ileti: ILETILER.adVar, alan: 'ad' } } as const;

function uygula(ret: Ret | null): void {
  if (ret !== null) throw ret.tur === 'yetki' ? yetkiYok(ret.ileti) : gecersiz(ret.ileti);
}

// Kilit hem bu komutları sıraya koyar hem adı denetleyen okumanın commit'e kadar geçerli kalmasını sağlar.
async function komutaBasla(db: Db, aktorId: number): Promise<void> {
  uygula(rolYonetmeReddi(await kisiBayrakliMi(db, aktorId)));
  await bayrakliRolleriKilitle(db);
}

async function adiHazirla(db: Db, ham: string, haricId: number | null): Promise<string> {
  const ad = rolAdiniDuzelt(ham);
  if (!rolAdiGecerli(ad)) throw dogrulama(ILETILER.adBos, 'ad');
  if (await rolAdiVarMi(db, ad, haricId)) throw new UygulamaHatasi('CAKISMA', ILETILER.adVar, { alan: 'ad' });
  return ad;
}

async function ozelRolBul(db: Db, rolId: number): Promise<OzelRolSatiri> {
  const rol = await rolSatiriBul(db, rolId);
  if (rol === null) throw bulunamadi(KISI_ILETILERI.rolBulunamadi);
  uygula(ozelRolReddi(rol));
  return rol;
}

function sayfayiDenetle(matris: RolIslemleriCevabi, rolId: number, sayfa: string | null): void {
  const islemler = matris.roller.find((r) => r.id === rolId)?.islemler ?? [];
  if (!acilisSayfasiGecerli(sayfa, islemler)) throw dogrulama(ILETILER.sayfaGorunmez, 'acilisSayfasi');
}

// KS-12: kopya yalnız işlemleri, açılış sayfası seçimini ve görünümü alır; rolün başka ekranlardaki seçimleri (onay basamağı,
// bildirim alıcısı, klasör yetkisi) kopyalanmaz, sonra iki rol birbirinden bağımsızdır.
export async function rolAc(
  db: Db, aktorId: number, girdi: { ad: string; baslangicRolId: number | null; acilisSayfasi: string | null }, denetimEki: DenetimEki,
): Promise<RolEkleCevabi> {
  await komutaBasla(db, aktorId);
  const kaynak = girdi.baslangicRolId === null ? null : await rolSatiriBul(db, girdi.baslangicRolId);
  if (girdi.baslangicRolId !== null && kaynak === null) throw bulunamadi(ILETILER.baslangicYok);
  if (kaynak !== null) uygula(kopyalamaReddi(kaynak));
  const ad = await adiHazirla(db, girdi.ad, null);
  const rolId = await kisitKorumali(AD_KISITI, () => rolYaz(db, {
    ad, kodKoku: rolKoduKoku(ad), acilisSayfasi: girdi.acilisSayfasi, baslangicRolId: kaynak?.id ?? null,
  }));
  const islemSayisi = kaynak === null ? 0 : await rolIslemleriniKopyala(db, kaynak.id, rolId, ISLEMLER);
  const matris = await rolIslemleriGetir(db, true);
  sayfayiDenetle(matris, rolId, girdi.acilisSayfasi);
  // Kopya deftere işlem başına satır düşürür; tek satırlık özet kimin hangi rolden ne kadar yetki açtığını bir bakışta söyler.
  denetimEki([{ olay: 'Rol açıldı', rolId, ad, baslangicRolu: kaynak?.ad ?? null, islemSayisi }]);
  return { ...matris, rolId };
}

export async function rolDuzenle(
  db: Db, aktorId: number, rolId: number, girdi: { ad: string; acilisSayfasi: string | null; surum: number },
): Promise<RolIslemleriCevabi> {
  await komutaBasla(db, aktorId);
  const rol = await ozelRolBul(db, rolId);
  const ad = await adiHazirla(db, girdi.ad, rolId);
  // Değişmeyen sayfa denetlenmez: yetkisi sonradan alınmış sayfa yalnız adı düzeltmeyi engellemesin.
  if (girdi.acilisSayfasi !== rol.acilis_sayfasi) sayfayiDenetle(await rolIslemleriGetir(db, true), rolId, girdi.acilisSayfasi);
  await surumluGuncelle({
    guncelle: () => kisitKorumali(AD_KISITI, () => rolGuncelle(db, rolId, girdi.surum, ad, girdi.acilisSayfasi)),
    varMi: async () => (await rolSatiriBul(db, rolId)) !== null,
    bulunamadiIletisi: KISI_ILETILERI.rolBulunamadi,
  });
  return rolIslemleriGetir(db, true);
}

async function anahtarsizYerler(db: Db, rol: OzelRolSatiri): Promise<KullanimYeri[]> {
  const yerler: KullanimYeri[] = [];
  for (const [yer, sayac] of sayaclar) {
    const sayi = await sayac(db, { id: rol.id, kod: rol.kod });
    if (sayi > 0) yerler.push({ yer, sayi, enAz: false });
  }
  return yerler;
}

export async function rolKaldir(db: Db, aktorId: number, rolId: number, denetimEki: DenetimEki): Promise<RolIslemleriCevabi> {
  await komutaBasla(db, aktorId);
  const rol = await ozelRolBul(db, rolId);
  const anahtarsiz = await anahtarsizYerler(db, rol);
  if (anahtarsiz.length > 0) {
    const sayim = await kullanimYerleriniSay(db, 'rol', rolId);
    const hepsi = { yerler: [...sayim.yerler, ...anahtarsiz], eksik: sayim.eksik };
    throw new UygulamaHatasi('BAGIMLI_KAYIT', kullanimIletisi(ILETILER.kullanimda, hepsi, null), {
      ayrinti: { kullanimYerleri: hepsi.yerler, eksik: hepsi.eksik },
    });
  }
  if (!(await korumaliSil(db, { tablo: 'rol', id: rolId, ileti: ILETILER.kullanimda, sil: () => rolSatiriniSil(db, rolId) }))) {
    throw bulunamadi(KISI_ILETILERI.rolBulunamadi);
  }
  denetimEki([{ olay: 'Rol silindi', rolId, ad: rol.ad }]);
  return rolIslemleriGetir(db, true);
}
