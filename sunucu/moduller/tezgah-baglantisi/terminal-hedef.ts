import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import { adimMakineSayimlari, isEmriOzeti, makineAdimKullanimi, makinelerdekiIsler, makineSonKullanimi } from '../uretim-emirleri/disari.ts';
import { smartesMakineDegerleri } from '../smartes/disari.ts';
import { artislar, terminalFarki } from './deneme-kurallar.ts';
import type { TerminalFarki } from './deneme-kurallar.ts';
import { esleme } from './deneme-servis.ts';
import { sayacArtislari } from './sorgular.ts';
import { sayilmayanProgramlar } from './sayilmayan.ts';

// Örnek makine terminalinin hedefi (4289): eşlenmiş makinedeki süren iş ve sayaç farkı. Komutlar (terminal-komut.ts) ve Doğrudan
// kipin turu (sayim-yazimi.ts) aynı hedefi ve aynı farkı okur.
export interface TerminalHedefi {
  cihazAdi: string;
  makineId: number;
  emirId: number;
  isEmriId: number;
  cevrimdeParca: number;
  // Makinede açık kullanım yok, adım durmuş (yalnız devam hedefi).
  durdu: boolean;
}

export const ESLENMEDI = 'Tezgâh bir makineyle eşlenmedi; önce Eşleme sekmesinden makine seçin.';
export const SUREN_IS_YOK = 'Bu makinede terminalde açılmış iş yok; işi Üretim Terminali\'nden başlatın.';
export const IS_DEGISTI = 'Makinedeki iş bu arada değişti; ekranı yenileyip yeniden bakın.';
export const SMARTES_MAKINESI = 'Bu makine SmartES’ten sayılıyor; örnek terminal yazmaz.';
export const farkDegisti = (f: TerminalFarki): string =>
  `Fark değişti, yeniden bakın (tezgâh ${String(f.tezgah ?? '-')}, terminal ${String(f.terminal ?? '-')}).`;

// Durdurma makinenin kullanımını kapatır: açık kullanım yoksa makinedeki son adımlı kullanımın adımı bitmemişse hedef odur (durmuş; yalnız devam).
export async function terminalHedefi(db: Db, cihazAdi: string): Promise<TerminalHedefi> {
  const e = await esleme(db);
  const c = e.cihazlar.find((x) => x.cihazAdi === cihazAdi);
  if (c === undefined) throw bulunamadi('Tezgâh bulunamadı.');
  if (c.makineId === null) throw cakisma(ESLENMEDI);
  const is = (await makinelerdekiIsler(db, [c.makineId])).get(c.makineId);
  if (is !== undefined) return { cihazAdi, makineId: c.makineId, emirId: is.emirId, isEmriId: is.isEmriId, cevrimdeParca: c.cevrimdeParca, durdu: false };
  const son = await makineSonKullanimi(db, c.makineId);
  const ozet = son?.isEmriId == null ? null : await isEmriOzeti(db, son.isEmriId);
  if (ozet?.durum === 'calisiyor') {
    return { cihazAdi, makineId: c.makineId, emirId: ozet.uretimEmriId, isEmriId: ozet.id, cevrimdeParca: c.cevrimdeParca, durdu: true };
  }
  throw cakisma(SUREN_IS_YOK);
}

// Fark (Risk t1-t2): adımın bu makinedeki ilk kullanımının başından bu yana (duruş ve devam kullanımı yeniden açar, fark sıfırlanmaz).
// Pencere makinenin bu adımdaki kullanımlarıdır (Risk d10: eski kullanımlar okunmaz).
export async function farkOku(db: Db, h: TerminalHedefi, simdi: Date): Promise<TerminalFarki & { sayac: number | null; baslangic: string; cevrimdeParca: number }> {
  const k = await makineAdimKullanimi(db, h.makineId, h.isEmriId);
  if (k === null || k.acikBaslama === null) throw cakisma(IS_DEGISTI);
  const satirlar = await sayacArtislari(db, [h.cihazAdi], new Date(k.ilkBaslama), new Date(simdi.getTime() + 1));
  const sayimlar = await adimMakineSayimlari(db, h.isEmriId, k.ilkBaslama);
  const cevrimdeParca = k.cevrimdeParca ?? h.cevrimdeParca;
  const f = terminalFarki({
    artislar: artislar(satirlar.map((s) => ({ ...s, zaman: Date.parse(s.zaman) })), await sayilmayanProgramlar(db)), baslangic: Date.parse(k.ilkBaslama),
    cevrimdeParca, makineId: h.makineId, sayimlar, okumaVar: satirlar.length > 0,
  });
  return { ...f, sayac: satirlar.at(-1)?.deger ?? null, baslangic: k.ilkBaslama, cevrimdeParca };
}

// Yazmadan sonra, emir komutunun kilidi altında (Risk f2, t3): makinedeki açık iş aynı adım olmalı.
// Durdurma kullanımı kapatır: o komuttan sonra makinede açık iş olmaması beklenir, başka iş açılmış olmamalı.
export async function hedefDegismedi(db: Db, h: TerminalHedefi, kapanabilir: boolean): Promise<void> {
  const is = (await makinelerdekiIsler(db, [h.makineId])).get(h.makineId);
  if (is === undefined && kapanabilir) return;
  if (is?.isEmriId !== h.isEmriId || is.emirId !== h.emirId) throw cakisma(IS_DEGISTI);
}

// Risk d1/n2: istemcideki durum.smartes ile aynı kural (cihaz adı SmartES makine koduyla aynı, harf büyüklüğüne bakılmaz).
export async function smartesKodlari(db: Db): Promise<Set<string>> {
  return new Set((await smartesMakineDegerleri(db)).map((m) => m.makineKodu.toLowerCase()));
}
