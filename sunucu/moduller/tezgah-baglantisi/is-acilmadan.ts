import type { Db, Veritabani } from '#cekirdek/db.ts';
import type { TezgahMakineUyarisi } from '#paylasilan/sozlesme/tezgah-baglantisi.ts';
import { bildirimGonder, bildirimKapat } from '../bildirim/disari.ts';
import { makinelerdekiIsler, makineSonKullanimi } from '../uretim-emirleri/disari.ts';
import { artislar, isAcilmadan } from './deneme-kurallar.ts';
import { beklemeMi, BEKLEME_METNI, dogrudanMakineleri, kipOku } from './sayim-yazimi.ts';
import { sayilmayanProgramlar } from './sayilmayan.ts';
import * as s from './sorgular.ts';

// 4289 D4: iş açılmadan çalışan tezgâh. Panoda ve terminalde uyarı, olay başına tek bildirim; tezgâha komut gitmez (madde 6).
export const IS_ACILMADAN_TURU = 'tezgah-baglantisi.is-acilmadan-calisiyor' as const;
// Baş, makinenin son kullanım bitişinden sonraki ilk üretim artışıdır; daha geriye bakılmaz (vardiya boyu iş açılmamış tezgâh).
const GERIYE_BAKIS_MS = 12 * 60 * 60_000;

export interface IsAcilmadanDurumu { cihazAdi: string; makineId: number; bas: string; anahtar: string }

// Eşlenmiş her tezgâhın uyarısı. Olay anahtarı cihaz + makinenin son kullanım bitişidir: işler arası boşluk başına tek olay.
export async function isAcilmadanDurumlari(db: Db, simdi: Date): Promise<{ uyarilar: IsAcilmadanDurumu[]; acikIsli: Set<string> }> {
  const makineler = await dogrudanMakineleri(db, simdi);
  const durumlar = new Map((await s.okumalar(db)).map((o) => [o.cihazAdi, o.durum]));
  const isler = await makinelerdekiIsler(db, makineler.map((m) => m.makineId));
  const uyarilar: IsAcilmadanDurumu[] = [];
  const acikIsli = new Set<string>();
  const sayilmayanlar = await sayilmayanProgramlar(db);
  for (const m of makineler) {
    if (isler.has(m.makineId)) {
      acikIsli.add(m.cihazAdi);
      continue;
    }
    const durum = durumlar.get(m.cihazAdi) ?? null;
    if (durum !== 'calisiyor' || m.okumaEski) continue;
    const son = await makineSonKullanimi(db, m.makineId);
    if (son !== null && son.bitis === null) continue;
    const bitis = son?.bitis ?? null;
    const bas = Math.max(bitis === null ? 0 : Date.parse(bitis) + 1, simdi.getTime() - GERIYE_BAKIS_MS);
    const satirlar = await s.sayacArtislari(db, [m.cihazAdi], new Date(bas), new Date(simdi.getTime() + 1));
    const u = isAcilmadan({
      durum, okumaTaze: true, acikIsVar: false, simdi: simdi.getTime(),
      artislar: artislar(satirlar.map((x) => ({ ...x, zaman: Date.parse(x.zaman) })), sayilmayanlar),
    });
    if (u === null) continue;
    uyarilar.push({ cihazAdi: m.cihazAdi, makineId: m.makineId, bas: new Date(u.bas).toISOString(), anahtar: `${m.cihazAdi}@${bitis ?? 'ilk'}` });
  }
  return { uyarilar, acikIsli };
}

// Pano ve terminal için makine başına uyarı satırı: iş açılmadan çalışıyor ve (Doğrudan kipte) sayım yazımının beklemesi.
export async function makineUyarilari(db: Db, simdi: Date): Promise<TezgahMakineUyarisi[]> {
  const { uyarilar } = await isAcilmadanDurumlari(db, simdi);
  const dogrudan = await kipOku(db) === 'dogrudan';
  const makineler = dogrudan ? await dogrudanMakineleri(db, simdi) : [];
  const beklemeler = new Map((dogrudan ? await s.imlecler(db, makineler.map((m) => m.makineId)) : []).map((i) => [i.makineId, i.bekleme]));
  const cihazlar = new Set([...uyarilar.map((u) => u.cihazAdi), ...makineler.filter((m) => beklemeMi(beklemeler.get(m.makineId) ?? null)).map((m) => m.cihazAdi)]);
  return [...cihazlar].sort().map((cihazAdi) => {
    const u = uyarilar.find((x) => x.cihazAdi === cihazAdi) ?? null;
    const m = makineler.find((x) => x.cihazAdi === cihazAdi);
    const b = m === undefined ? null : beklemeler.get(m.makineId) ?? null;
    const bekleme = beklemeMi(b) ? b as keyof typeof BEKLEME_METNI : null;
    return { cihazAdi, isAcilmadan: u === null ? null : { bas: u.bas }, bekleme, beklemeMetni: bekleme === null ? null : BEKLEME_METNI[bekleme] };
  });
}

// Bildirilen olaylar (cihaz -> anahtar). Bellek kaybolursa (sunucu yeniden açıldı) okunmamış bildirim tekil anahtarla çoğalmaz.
export type IsAcilmadanBellegi = Map<string, string>;
export const yeniIsAcilmadanBellegi = (): IsAcilmadanBellegi => new Map();

// Tur: yeni olayda tek bildirim; makinede iş açılınca o olayın bildirimi kapanır. Doğrudan kipine bağlı değildir.
// Bellek yalnız işlem kalıcılaşınca güncellenir: işlem geri dönerse olay sonraki turda yeniden denenir (Risk D4 n1).
export async function isAcilmadanTuru(vt: Veritabani, simdi: Date, bellek: IsAcilmadanBellegi): Promise<{ yeni: number; kapanan: number }> {
  const eklenen: [string, string][] = [];
  const silinen: string[] = [];
  await vt.tx(async (db) => {
    const { uyarilar, acikIsli } = await isAcilmadanDurumlari(db, simdi);
    for (const u of uyarilar) {
      if (bellek.get(u.cihazAdi) === u.anahtar) continue;
      await bildirimGonder(db, {
        tur: IS_ACILMADAN_TURU, kayitNo: u.cihazAdi, baslik: `İş açılmadan çalışıyor: ${u.cihazAdi}`,
        metin: 'Tezgâh üretim sayıyor ama makinede açık iş yok. İşi Üretim Terminali\'nden açın.',
        yol: `/tezgah-baglantisi/terminal?tezgah=${encodeURIComponent(u.cihazAdi)}`, kaynakKimlik: u.anahtar,
      });
      eklenen.push([u.cihazAdi, u.anahtar]);
    }
    for (const cihaz of acikIsli) {
      const anahtar = bellek.get(cihaz);
      if (anahtar === undefined) continue;
      await bildirimKapat(db, { tur: IS_ACILMADAN_TURU, kaynakKimlik: anahtar });
      silinen.push(cihaz);
    }
  });
  for (const [cihaz, anahtar] of eklenen) bellek.set(cihaz, anahtar);
  for (const cihaz of silinen) bellek.delete(cihaz);
  return { yeni: eklenen.length, kapanan: silinen.length };
}
