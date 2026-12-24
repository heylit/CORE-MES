import type { Db } from '#cekirdek/db.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { bildirimKapat } from '../bildirim/disari.ts';
import { kademeBildirimleriniKapat } from './hazirlik-kademe.ts';
import { atamaBildir, atamaKapat, YONETIM_KISITLARI } from './servis.ts';
import * as sorgular from './sorgular.ts';

// 4967 PR-2: PFMEA aksiyonunun projesiz görevi. Yetki, sürüm ve hangi aksiyonun görev istediği kararı çağıran Proses'tedir; burada
// görev açılır, aksiyonla birlikte değişir ve kapanır. Görevi bitiren sorumlu aksiyonu kapatmaz: sonucu ve kanıtı PFMEA'yı yazan girer.
export interface PfmeaGoreviVerisi { malzemeNo: number; ad: string; aciklama: string; sorumluKisiId: number; planBaslangic: string; planBitis: string }
export interface PfmeaGorevDurumu { durum: string; sorumluKisiId: number | null }

export async function pfmeaGoreviAc(db: Db, kisiId: number, g: PfmeaGoreviVerisi): Promise<number> {
  const id = await kisitKorumali(YONETIM_KISITLARI, () => sorgular.pfmeaGorevEkle(db, g, kisiId));
  await atamaBildir(db, null, [{ sorumluKisiId: g.sorumluKisiId, yapanRolId: null }], kisiId, id);
  return id;
}

export async function pfmeaGoreviGuncelle(db: Db, kisiId: number, id: number, g: PfmeaGoreviVerisi): Promise<void> {
  const mevcut = await sorgular.gorevKilitli(db, id);
  if (mevcut === null) return;
  await kisitKorumali(YONETIM_KISITLARI, () => sorgular.pfmeaGorevYaz(db, id, g, kisiId));
  if (mevcut.sorumlu_kisi_id === g.sorumluKisiId) return;
  await atamaKapat(db, id);
  await atamaBildir(db, null, [{ sorumluKisiId: g.sorumluKisiId, yapanRolId: null }], kisiId, id);
}

export async function pfmeaGoreviKapat(db: Db, kisiId: number, id: number, sonuc: 'bitti' | 'iptal'): Promise<void> {
  const g = await sorgular.gorevKilitli(db, id);
  if (g === null || g.durum === 'bitti' || g.durum === 'iptal') return;
  if (sonuc === 'bitti') await sorgular.gorevBitir(db, id, 'bitti', kisiId, g.surum);
  else await sorgular.gorevIptal(db, id, kisiId, g.surum);
  await sorgular.gorevOlayiEkle(db, id, sonuc, kisiId, sonuc === 'iptal' ? 'PFMEA aksiyonu iptal edildi ya da kaldırıldı.' : null);
  await bildirimKapat(db, { tur: 'projeler.gorev-kontrol-bekliyor', kaynakKimlik: String(id) });
  await atamaKapat(db, id);
  await kademeBildirimleriniKapat(db, id);
}

export async function pfmeaGorevleri(db: Db, idler: readonly number[]): Promise<Map<number, PfmeaGorevDurumu>> {
  return new Map((await sorgular.gorevAtamalari(db, [...new Set(idler)])).map((g) => [g.id, { durum: g.durum, sorumluKisiId: g.sorumlu_kisi_id }]));
}
