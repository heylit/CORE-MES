import type { Db } from '#cekirdek/db.ts';
import { dogrulama, gecersiz } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { TeklifProjeVerisi, TeklifProjeSecenegi } from '#paylasilan/sozlesme/siparisler.ts';
import { satisProjesiReddi, SIPARISTEKI_TEKLIF_PROJESI } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// 4612 a: teklifin başlık ve kalem projesi. Projeler bu modülü okur (sipariş bağı, teklif sonucu); bu modül onu ithal etseydi
// modüller döngüye girerdi. Karşılıklar kablolamada kaydedilir (ADR 0006). Açıcı kayıtsızken teklif projesiz kaydedilir
// (eski davranış); denetim kayıtsızken seçilen proje kabul edilmez.
export interface SatisProjesiBilgisi {
  id: number; kod: string; ad: string; firmaId: number | null; kategori: string; durum: string; arsiv: boolean;
}
export type SatisProjesiAcici = (db: Db, g: { firmaId: number; ad: string; kisiId: number }) => Promise<number>;
// kilitle: yazmada seçilen proje kayıt bitene kadar arşivlenemez (Risk D2 not 2); okumada kilitsiz.
export type SatisProjesiOkuyucu = (db: Db, idler: readonly number[], kilitle?: boolean) => Promise<ReadonlyMap<number, SatisProjesiBilgisi>>;
export type MusteriProjesiOkuyucu = (db: Db, firmaId: number) => Promise<readonly SatisProjesiBilgisi[]>;
export type SatisProjesiAdYazici = (db: Db, g: { projeId: number; ad: string; kisiId: number }) => Promise<void>;
export type SilinenTeklifArsivleyici = (db: Db, g: { projeIdler: readonly number[]; kisiId: number }) => Promise<void>;
// `birakilan`: bu akışın daha önce yazdığı (başlık ya da kalem) ve artık kullanılmayan projeler; bağları yalnız taslakta kalkar.
export type SiparisProjeBaglayici = (db: Db, g: { siparisId: number; projeIdler: readonly number[]; birakilan: readonly number[]; kisiId: number }) => Promise<void>;

let acici: SatisProjesiAcici | null = null;
let okuyucu: SatisProjesiOkuyucu | null = null;
let musteriOkuyucu: MusteriProjesiOkuyucu | null = null;
let adYazici: SatisProjesiAdYazici | null = null;
let arsivleyici: SilinenTeklifArsivleyici | null = null;
let siparisBaglayici: SiparisProjeBaglayici | null = null;
export function satisProjesiAciciKaydet(c: SatisProjesiAcici | null): void { acici = c; }
export function satisProjesiOkuyucuKaydet(c: SatisProjesiOkuyucu | null): void { okuyucu = c; }
export function musteriProjesiOkuyucuKaydet(c: MusteriProjesiOkuyucu | null): void { musteriOkuyucu = c; }
export function satisProjesiAdYaziciKaydet(c: SatisProjesiAdYazici | null): void { adYazici = c; }
export function silinenTeklifArsivleyiciKaydet(c: SilinenTeklifArsivleyici | null): void { arsivleyici = c; }
export function siparisProjeBaglayiciKaydet(c: SiparisProjeBaglayici | null): void { siparisBaglayici = c; }

// 4612 a: siparişin başlık ve kalem projeleri projede siparişe bağlanır (Projeler sayfası, emir denetimi ve maliyet bu bağdan okur).
export async function siparisProjeleriniBagla(
  db: Db, siparisId: number, projeIdler: readonly (number | null)[], kisiId: number, birakilan: readonly number[] = [],
): Promise<void> {
  if (siparisBaglayici === null) return;
  await siparisBaglayici(db, { siparisId, projeIdler: projeIdler.flatMap((p) => (p === null ? [] : [p])), birakilan, kisiId });
}

export const projeOzeti = (p: SatisProjesiBilgisi | undefined): { id: number; kod: string; ad: string } | null =>
  (p === undefined ? null : { id: p.id, kod: p.kod, ad: p.ad });

export async function projeBilgileri(db: Db, idler: readonly (number | null)[], kilitle = false): Promise<ReadonlyMap<number, SatisProjesiBilgisi>> {
  const tekil = [...new Set(idler.flatMap((i) => (i === null ? [] : [i])))];
  return okuyucu === null || tekil.length === 0 ? new Map() : okuyucu(db, tekil, kilitle);
}

export async function musteriProjeSecenekleri(db: Db, firmaId: number): Promise<TeklifProjeSecenegi[]> {
  return musteriOkuyucu === null ? [] : (await musteriOkuyucu(db, firmaId)).map((p) => ({ id: p.id, kod: p.kod, ad: p.ad }));
}

// Seçilen projeler (mevcutla aynı olanlar dışında) müşterinin açık müşteri projesi olmalı (Risk 4); ret alan adıyla döner.
export async function secilenProjeleriDenetle(
  db: Db, firmaId: number, secilenler: readonly { projeId: number; alan: string }[], mevcutlar: ReadonlySet<number>,
): Promise<void> {
  const yeni = secilenler.filter((s) => !mevcutlar.has(s.projeId));
  if (yeni.length === 0) return;
  const bilgi = await projeBilgileri(db, yeni.map((s) => s.projeId), true);
  for (const s of yeni) {
    const ret = satisProjesiReddi(okuyucu === null ? null : (bilgi.get(s.projeId) ?? null), firmaId);
    if (ret !== null) throw dogrulama(ret, s.alan);
  }
}

export async function satisProjesiAc(db: Db, g: { firmaId: number; ad: string; kisiId: number }): Promise<number | null> {
  return acici === null ? null : acici(db, g);
}

export async function satisProjesiAdiYaz(db: Db, projeId: number, ad: string, kisiId: number): Promise<void> {
  if (adYazici !== null) await adYazici(db, { projeId, ad, kisiId });
}

// Önceden bağlı olup artık başlıkta da kalemlerde de olmayan projeler.
export function birakilanProjeler(onceki: readonly (number | null)[], yeni: readonly (number | null)[]): number[] {
  const kalan = new Set(yeni);
  return [...new Set(onceki)].flatMap((p) => (p === null || kalan.has(p) ? [] : [p]));
}

export async function silinenTeklifProjeleri(db: Db, projeIdler: readonly number[], kisiId: number): Promise<void> {
  if (arsivleyici !== null && projeIdler.length > 0) await arsivleyici(db, { projeIdler, kisiId });
}

// Kalemin projesi: ayrı proje istenmişse yeni açılır, seçilmişse o, yoksa başlığın projesi.
export async function kalemProjeleri(
  db: Db, g: { firmaId: number; baslik: string; baslikProjesi: number | null; kisiId: number },
  satirlar: readonly { projeId: number | null; ayriProje: boolean; tanim: string }[],
): Promise<(number | null)[]> {
  const sonuc: (number | null)[] = [];
  for (const s of satirlar) {
    if (s.ayriProje) sonuc.push(await satisProjesiAc(db, { firmaId: g.firmaId, ad: `${g.baslik} · ${s.tanim}`, kisiId: g.kisiId }));
    else sonuc.push(s.projeId ?? g.baslikProjesi);
  }
  return sonuc;
}

// Teklif ve siparişte ortak: başlık projesi seçilmediyse müşteri projesi açılır (adı verilmediyse belge adı); kalem başlığın projesine,
// seçilen projeye ya da kendi yeni projesine bağlanır. Seçilen (kayıtta olmayan) proje aynı müşterinin açık müşteri projesidir (Risk 4).
export interface ProjeSecimi { projeId?: number | null | undefined; projeAdi?: string | null | undefined }
export interface KalemProjeSecimi { projeId?: number | null | undefined; ayriProje?: boolean | undefined; tanim: string }
export async function satisProjeleriniKur(
  db: Db, kisiId: number, g: ProjeSecimi & { firmaId: number; belgeAdi: string; satirlar: readonly KalemProjeSecimi[] },
  mevcut: { baslikProjesi: number | null; kalemler: ReadonlySet<number> },
): Promise<{ baslik: number | null; kalemler: (number | null)[] }> {
  const secilen = g.projeId ?? null;
  const satirlar = g.satirlar.map((s) => ({ projeId: s.projeId ?? null, ayriProje: s.ayriProje ?? false, tanim: s.tanim }));
  await secilenProjeleriDenetle(db, g.firmaId, [
    ...(secilen === null ? [] : [{ projeId: secilen, alan: 'projeId' }]),
    ...satirlar.flatMap((s, i) => (s.projeId === null || s.ayriProje ? [] : [{ projeId: s.projeId, alan: `satirlar.${String(i)}.projeId` }])),
  ], new Set([...(mevcut.baslikProjesi === null ? [] : [mevcut.baslikProjesi]), ...mevcut.kalemler]));
  const projeAdi = g.projeAdi ?? null;
  const baslik = secilen ?? mevcut.baslikProjesi ?? await satisProjesiAc(db, { firmaId: g.firmaId, ad: projeAdi ?? g.belgeAdi, kisiId });
  if (projeAdi !== null && baslik !== null && baslik === mevcut.baslikProjesi) await satisProjesiAdiYaz(db, baslik, projeAdi, kisiId);
  const kalemler = await kalemProjeleri(db, { firmaId: g.firmaId, baslik: g.belgeAdi, baslikProjesi: baslik, kisiId }, satirlar);
  return { baslik, kalemler };
}

// Teklifin başlık ve kalem projesi sonradan değişir (siparişe dönene kadar; sonra siparişin kalemlerinden değişir, D3).
export async function teklifProjesiDegistir(
  db: Db, kullanici: Kullanici, id: number, mevcut: sorgular.KilitliTeklif, g: TeklifProjeVerisi,
): Promise<void> {
  if (mevcut.durum === 'siparis') throw gecersiz(SIPARISTEKI_TEKLIF_PROJESI);
  const kalemler = await sorgular.talepSatirlari(db, id);
  const mevcutlar = new Set([mevcut.proje_id, ...kalemler.map((k) => k.proje_id)].flatMap((p) => (p === null ? [] : [p])));
  const bilinen = new Set(kalemler.map((k) => k.id));
  g.satirlar.forEach((s, i) => { if (!bilinen.has(s.satirId)) throw dogrulama('Teklif satırı bulunamadı.', `satirlar.${String(i)}.satirId`); });
  await secilenProjeleriDenetle(db, mevcut.firma_id, [
    { projeId: g.projeId, alan: 'projeId' }, ...g.satirlar.map((s, i) => ({ projeId: s.projeId, alan: `satirlar.${String(i)}.projeId` })),
  ], mevcutlar);
  await sorgular.teklifProjeYaz(db, id, g.projeId);
  await sorgular.kalemProjeleriniYaz(db, id, g.satirlar.map((s) => ({ satirId: s.satirId, projeId: s.projeId })));
  if (g.projeAdi !== null) await satisProjesiAdiYaz(db, g.projeId, g.projeAdi, kullanici.id);
  const kalanKalem = new Map(g.satirlar.map((s) => [s.satirId, s.projeId]));
  const yeni = [g.projeId, ...kalemler.map((k) => kalanKalem.get(k.id) ?? k.proje_id)];
  await silinenTeklifProjeleri(db, birakilanProjeler([mevcut.proje_id, ...kalemler.map((k) => k.proje_id)], yeni), kullanici.id);
}
