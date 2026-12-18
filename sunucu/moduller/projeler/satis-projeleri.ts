import type { Db } from '#cekirdek/db.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { MUSTERI_KATEGORISI } from '#paylasilan/sozlesme/projeler.ts';
import type { ProjeDurumu, ProjeKategorisi } from '#paylasilan/sozlesme/projeler.ts';
import { projeyeBagliSatisBelgesiVarMi, siparisAyrintisi } from '../siparisler/disari.ts';
import { projeAcildiBildir, projeDegistiBildir } from './proje-olaylari.ts';
import { projeKoduVer } from './servis.ts';
import { bagliBitisiYansit, emreBagliSatirlarOku } from './siparis-baglari.ts';
import * as sorgular from './sorgular.ts';

// 4612 a: teklif ve sipariş kaydedilince müşteri projesi kendiliğinden açılır; kalem aynı müşterinin başka projesine bağlanabilir.
// Siparişler bu modülü ithal edemez (projeler siparişleri okur); bu işlevler kablolamada siparişlerin çözücüsüne bağlanır.
// Yetki çağıran ucundadır (siparisler.yaz): otomatik açılış projeler.yaz istemez (plan madde 7, 3272 emsali).

export interface SatisProjesi {
  id: number; kod: string; ad: string; firmaId: number | null; kategori: ProjeKategorisi; durum: ProjeDurumu; arsiv: boolean;
}

const cevir = (s: sorgular.SatisProjesiSatiri): SatisProjesi => ({
  id: s.id, kod: s.kod, ad: s.ad, firmaId: s.firma_id, kategori: s.kategori, durum: s.durum, arsiv: s.arsiv,
});

const KISITLAR = { projeler_proje_kod_tekil: { ileti: 'Proje kodu kullanılıyor; yeniden deneyin.', alan: 'projeId' } } as const;

// kod: Logo'dan alınan siparişin CORE'da olmayan proje kodu (4612 D4: Logo kodu korunur); biçimi ve tekliği çağıran denetler, tekil kısıt
// yarışı yakalar. Verilmezse YY-KISALTMA-SAYAC.
export async function satisProjesiAc(db: Db, g: { firmaId: number; ad: string; kisiId: number; kod?: string }): Promise<number> {
  const kod = g.kod ?? await projeKoduVer(db, MUSTERI_KATEGORISI, g.firmaId);
  const alan = {
    ad: g.ad.slice(0, 200), firmaId: g.firmaId, firmaKodu: null, baslangic: null, bitis: null, aciklama: null, butceTutari: null, butceParaBirimi: null,
    kategori: MUSTERI_KATEGORISI,
  };
  const id = await kisitKorumali(KISITLAR, () => sorgular.projeEkle(db, kod, alan, g.kisiId));
  await projeAcildiBildir(db, { projeId: id, kisiId: g.kisiId });
  return id;
}

export async function satisProjeleri(db: Db, idler: readonly number[], kilitle = false): Promise<Map<number, SatisProjesi>> {
  const tekil = [...new Set(idler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgular.satisProjeleriniGetir(db, tekil, kilitle)).map((s) => [s.id, cevir(s)]));
}

export async function musteriSatisProjeleri(db: Db, firmaId: number): Promise<SatisProjesi[]> {
  return (await sorgular.musteriProjeleriniGetir(db, firmaId)).map(cevir);
}

export async function satisProjesiAdiYaz(db: Db, g: { projeId: number; ad: string; kisiId: number }): Promise<void> {
  if ((await sorgular.projeAdiYaz(db, g.projeId, g.ad.slice(0, 200), g.kisiId)) !== null) await projeDegistiBildir(db, { projeId: g.projeId, kisiId: g.kisiId });
}

// Emir, satın alma talebi, stok ve masraf bağı başka modüllerdedir (onlar projeleri ithal eder); karşılık kablolamada kaydedilir.
// Kayıtsızken proje bağlı sayılır: arşiv kararı eksik bilgiyle verilmez.
export type ProjeBagCozucusu = (db: Db, projeId: number) => Promise<boolean>;
let bagCozucusu: ProjeBagCozucusu | null = null;
export function projeBagCozucusuKaydet(c: ProjeBagCozucusu | null): void { bagCozucusu = c; }

// Plan madde 6 (tur 2): proje kendiliğinden iptal olmaz; silinen teklifin projesi başka teklife, siparişe, emre, talebe, stok ya da masraf
// kaydına bağlı değilse arşive gider (silinmez, geri alınır). Karar satır kilidi altında verilir (Risk 4).
export async function silinenTeklifProjeleriniArsivle(db: Db, g: { projeIdler: readonly number[]; kisiId: number }): Promise<void> {
  for (const id of [...new Set(g.projeIdler)].sort((a, b) => a - b)) {
    const p = await sorgular.projeKilitleArsivIcin(db, id);
    if (p === null || p.arsiv || p.siparis_id !== null || p.siparis_bagi || p.ic_kayit) continue;
    if (await projeyeBagliSatisBelgesiVarMi(db, id)) continue;
    if (bagCozucusu === null || await bagCozucusu(db, id)) continue;
    await sorgular.projeArsivle(db, id, g.kisiId);
    await projeDegistiBildir(db, { projeId: id, kisiId: g.kisiId });
  }
}

// 4612 a (plan madde 9): siparişin projeleri başlığından ve kalemlerinden türer; her biri ara tabloda siparişe bağlanır (onaylı siparişte
// siparişsiz projenin ana siparişi olur, 4020 c sütunu). 4020 c'deki "sipariş tek aktif projede" ve "yalnız onaylı sipariş" kuralı bu yolda
// yoktur (kullanıcı kararı). Siparişin bir kalemi emre bağlıysa bağ kaldırılmaz (emir projesi esastır).
export async function satisSiparisiniBagla(
  db: Db, g: { siparisId: number; projeIdler: readonly number[]; birakilan: readonly number[]; kisiId: number },
): Promise<void> {
  const siparis = await siparisAyrintisi(db, g.siparisId);
  // Taslak siparişin bağı ana değildir: proje değişince bağ kalkar, bırakılan proje arşive gidebilir. Onayda ana olur (PRJ-07 ana değişmez).
  const onayli = siparis.durum === 'onayli';
  const bagli = await sorgular.siparisProjeleri(db, g.siparisId);
  const istenen = [...new Set(g.projeIdler)].sort((a, b) => a - b);
  for (const id of istenen) {
    if (bagli.some((p) => p.id === id)) {
      if (onayli && (await sorgular.projeAnaSiparisYaz(db, id, g.siparisId, g.kisiId)) !== null) await projeDegistiBildir(db, { projeId: id, kisiId: g.kisiId });
      continue;
    }
    if ((await sorgular.projeSiparisEkle(db, id, g.siparisId, g.kisiId, onayli)) === null) continue;
    const p = await sorgular.projeGetir(db, id);
    if (p !== null) await bagliBitisiYansit(db, id, p.siparis_idleri, g.kisiId);
    await projeDegistiBildir(db, { projeId: id, kisiId: g.kisiId });
  }
  // Risk D3 not 1: yalnız taslakta ve yalnız bu akışın yazdığı (siparişin önceki başlık ya da kalem projesi) bağ kalkar; Projeler'den
  // elle eklenen ya da göçten önceki ek bağ kalır. Ana bağ zaten kalkmaz (tetikleyici).
  if (siparis.durum !== 'taslak') return;
  const birakilan = bagli.filter((p) => g.birakilan.includes(p.id) && !istenen.includes(p.id) && p.siparis_id !== g.siparisId);
  if (birakilan.length === 0) return;
  if ((await emreBagliSatirlarOku(db, siparis.satirlar.map((k) => k.id))).size > 0) return;
  for (const p of birakilan) {
    if ((await sorgular.projeSiparisCikar(db, p.id, g.siparisId, g.kisiId)) === null) continue;
    await bagliBitisiYansit(db, p.id, p.siparis_idleri.filter((x) => x !== g.siparisId), g.kisiId);
    await projeDegistiBildir(db, { projeId: p.id, kisiId: g.kisiId });
  }
}
