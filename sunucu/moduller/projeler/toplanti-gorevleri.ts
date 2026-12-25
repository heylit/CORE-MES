import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { bildirimKapat } from '../bildirim/disari.ts';
import { kademeBildirimleriniKapat } from './hazirlik-kademe.ts';
import { adimIlerlemesi, toplantidanAcilirMi, toplantidanBitirmeReddi } from './kurallar.ts';
import { atamaBildir, atamaKapat, kanitVeBelgeReddi, projeKilitle, YONETIM_KISITLARI } from './servis.ts';
import * as sorgular from './sorgular.ts';

// 3448: projeli toplantının aksiyonu bu projenin görevi olur; 3842-1 b: projesiz toplantınınki projesiz görev olur.
// Yetki ve aksiyon kuralı çağıran toplantılar ucundadır; proje varsa açık olmalıdır (görev ekleme kuralı).
// Aynı aksiyonun ikinci açık görevini tekil dizin reddeder.
export interface ToplantiGoreviVerisi { projeId: number | null; aksiyonId: number; ad: string; sorumluKisiId: number; planBaslangic: string; planBitis: string }
const KISITLAR = { ...YONETIM_KISITLARI, projeler_gorev_toplanti_aksiyon_tekil: 'Bu aksiyonun görevi zaten açık.' };

export async function toplantiAksiyonundanGorevAc(db: Db, kisiId: number, g: ToplantiGoreviVerisi): Promise<{ id: number; durum: string }> {
  if (g.projeId !== null) await projeKilitle(db, g.projeId, true);
  const id = await kisitKorumali(KISITLAR, () => sorgular.toplantiGorevEkle(db, g.projeId, g, kisiId));
  await atamaBildir(db, g.projeId, [{ sorumluKisiId: g.sorumluKisiId, yapanRolId: null }], kisiId, id);
  return { id, durum: 'yapilacak' };
}

// Aksiyon kimliğinden açık (iptal edilmemiş) görevi; görevi olmayan aksiyon haritada yoktur.
export async function toplantiAksiyonGorevleri(db: Db, aksiyonIdler: readonly number[]): Promise<Map<number, { id: number; durum: string; sorumluKisiId: number | null; toplantidanAcilir: boolean }>> {
  const tekil = [...new Set(aksiyonIdler)];
  if (tekil.length === 0) return new Map();
  return new Map((await sorgular.toplantiAksiyonGorevleri(db, tekil)).map((r) => [r.aksiyonId, { id: r.id, durum: r.durum, sorumluKisiId: r.sorumluKisiId, toplantidanAcilir: toplantidanAcilirMi(r) }]));
}

// Aksiyon yazmasından önce çağrılır: görev tarafı önce görevi, sonra aksiyonu kilitler; ters sıra karşılıklı beklemeye düşerdi.
const acilir = (g: sorgular.GorevSatiri): boolean => toplantidanAcilirMi({ projeId: g.proje_id, kontrolKisiId: g.kontrol_kisi_id, kontrolRolId: g.kontrol_rol_id });
export async function toplantiGoreviKilitle(db: Db, aksiyonId: number): Promise<{ durum: string; sorumluKisiId: number | null; toplantidanAcilir: boolean } | null> {
  const g = await sorgular.toplantiGoreviKilitli(db, aksiyonId);
  return g === null ? null : { durum: g.durum, sorumluKisiId: g.sorumlu_kisi_id, toplantidanAcilir: acilir(g) };
}

export const AKSIYON_IPTAL_GEREKCESI = 'Toplantıdaki aksiyon iptal edildi.';
// 4973: aksiyon toplantıda kapanınca açık görevi de kapanır. Yetki çağıran toplantılar ucundadır. Kapalı projenin görevi de kapanır:
// aksiyon kapanırken görev açık kalmasın.
export async function toplantiGoreviKapat(db: Db, kisiId: number, aksiyonId: number, sonuc: 'bitti' | 'iptal'): Promise<void> {
  const g = await sorgular.toplantiGoreviKilitli(db, aksiyonId);
  if (g === null || g.durum === 'bitti') return;
  if (sonuc === 'bitti') {
    const ret = toplantidanBitirmeReddi({ durum: g.durum, kontrolKisiId: g.kontrol_kisi_id, kontrolRolId: g.kontrol_rol_id }) ?? await kanitVeBelgeReddi(db, g);
    if (ret !== null) throw cakisma(ret);
    await sorgular.acikAdimlariIsaretle(db, g.id, kisiId);
    await sorgular.gorevBitir(db, g.id, 'bitti', kisiId, g.surum);
    await sorgular.gorevOlayiEkle(db, g.id, 'bitti', kisiId, null);
  } else {
    await sorgular.gorevIptal(db, g.id, kisiId, g.surum);
    await sorgular.gorevOlayiEkle(db, g.id, 'iptal', kisiId, AKSIYON_IPTAL_GEREKCESI);
    await bildirimKapat(db, { tur: 'projeler.gorev-kontrol-bekliyor', kaynakKimlik: String(g.id), karar: { sonuc: 'geri-cekildi', kisiId } });
  }
  await atamaKapat(db, g.id);
  await kademeBildirimleriniKapat(db, g.id);
}

export const AKSIYON_ACILDI_GEREKCESI = 'Toplantıdaki aksiyon yeniden açıldı.';
// Bitmiş projesiz görev, aksiyonu yeniden açılınca sürüyor olur ve sorumlusunun listesine döner; kişi haber alır.
export async function toplantiGoreviAc(db: Db, kisiId: number, aksiyonId: number): Promise<void> {
  const g = await sorgular.toplantiGoreviKilitli(db, aksiyonId);
  if (g === null || g.durum !== 'bitti' || !acilir(g)) return;
  await sorgular.bitinceIsaretlenenleriAc(db, g.id);
  const sayi = (await sorgular.adimSayilari(db, [g.id])).get(g.id) ?? { toplam: 0, yapilan: 0 };
  await sorgular.toplantiGoreviAc(db, g.id, kisiId, adimIlerlemesi(sayi.toplam, sayi.yapilan, 0));
  await sorgular.gorevOlayiEkle(db, g.id, 'geri', kisiId, AKSIYON_ACILDI_GEREKCESI);
  await atamaBildir(db, null, [{ sorumluKisiId: g.sorumlu_kisi_id, yapanRolId: null }], kisiId, g.id);
}
