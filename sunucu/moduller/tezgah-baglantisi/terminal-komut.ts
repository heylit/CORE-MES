import type { Db } from '#cekirdek/db.ts';
import { kayitNoktasi } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, UygulamaHatasi } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { TerminalDurumCevabi, TerminalKomutCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { adimMakineSayimlari, emirBitir, emirDevam, emirDurdur, emirSayim, isEmriOzeti, makineIsAraliklari, makinelerdekiIsler } from '../uretim-emirleri/disari.ts';
import { artislar, durusBasi, terminalFarki } from './deneme-kurallar.ts';
import type { TerminalFarki } from './deneme-kurallar.ts';
import { esleme } from './deneme-servis.ts';
import { durumOrnekleri, sayacArtislari } from './sorgular.ts';

// Örnek makine terminali (4289): komut eşlenmiş makinedeki süren işe Üretim Terminali'nin komutlarıyla gider (aynı kurallar, kişi
// oturumdaki kişi, kapsam ve kural geçişleri atlanmaz). Tezgâha yazma yoktur (ADR 0033/0034).
export type TerminalKomutu = 'sayim-onayla' | 'fire' | 'durdur' | 'devam' | 'bitir';
export type TerminalGovdesi = { fark: number } | { adet: number; hurdaNedeniId: number } | { durusNedeniId: number } | null;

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
export const TEZGAH_CALISIYOR = 'Tezgâh çalışıyor; duruş bitti. Geçmiş duruşun nedeni elle girişle yazılır.';
export const farkDegisti = (f: TerminalFarki): string =>
  `Fark değişti, yeniden bakın (tezgâh ${String(f.tezgah ?? '-')}, terminal ${String(f.terminal ?? '-')}).`;
export const FARK_YOK = 'Yazılacak fark yok.';

// Durdurma makinenin kullanımını kapatır: açık kullanım yoksa makinedeki son kullanımın adımı bitmemişse hedef odur (durmuş; yalnız devam).
export async function terminalHedefi(db: Db, cihazAdi: string): Promise<TerminalHedefi> {
  const e = await esleme(db);
  const c = e.cihazlar.find((x) => x.cihazAdi === cihazAdi);
  if (c === undefined) throw bulunamadi('Tezgâh bulunamadı.');
  if (c.makineId === null) throw cakisma(ESLENMEDI);
  const is = (await makinelerdekiIsler(db, [c.makineId])).get(c.makineId);
  if (is !== undefined) return { cihazAdi, makineId: c.makineId, emirId: is.emirId, isEmriId: is.isEmriId, cevrimdeParca: c.cevrimdeParca, durdu: false };
  const son = ((await makineIsAraliklari(db, [c.makineId], new Date(0).toISOString(), new Date().toISOString())).get(c.makineId) ?? [])
    .filter((a) => a.isEmriId !== null).at(-1);
  const ozet = son?.isEmriId == null ? null : await isEmriOzeti(db, son.isEmriId);
  if (ozet?.durum === 'calisiyor') {
    return { cihazAdi, makineId: c.makineId, emirId: ozet.uretimEmriId, isEmriId: ozet.id, cevrimdeParca: c.cevrimdeParca, durdu: true };
  }
  throw cakisma(SUREN_IS_YOK);
}

// Fark (Risk t1-t2): adımın bu makinedeki ilk kullanımının başından bu yana (duruş ve devam kullanımı yeniden açar, fark sıfırlanmaz).
export async function farkOku(db: Db, h: TerminalHedefi, simdi: Date): Promise<TerminalFarki & { sayac: number | null }> {
  const araliklar = ((await makineIsAraliklari(db, [h.makineId], new Date(0).toISOString(), simdi.toISOString())).get(h.makineId) ?? [])
    .filter((a) => a.isEmriId === h.isEmriId);
  const acik = araliklar.find((a) => a.bitis === null);
  if (acik === undefined) throw cakisma(IS_DEGISTI);
  const baslangic = araliklar.reduce((en, a) => (Date.parse(a.baslangic) < Date.parse(en) ? a.baslangic : en), acik.baslangic);
  const satirlar = await sayacArtislari(db, [h.cihazAdi], new Date(baslangic), new Date(simdi.getTime() + 1));
  const sayimlar = await adimMakineSayimlari(db, h.isEmriId, baslangic);
  const f = terminalFarki({
    artislar: artislar(satirlar.map((s) => ({ ...s, zaman: Date.parse(s.zaman) }))), baslangic: Date.parse(baslangic),
    cevrimdeParca: acik.cevrimdeParca ?? h.cevrimdeParca, makineId: h.makineId, sayimlar, okumaVar: satirlar.length > 0,
  });
  return { ...f, sayac: satirlar.at(-1)?.deger ?? null };
}

// Yazmadan sonra, emir komutunun kilidi altında (Risk f2, t3): makinedeki açık iş aynı adım olmalı.
// Durdurma kullanımı kapatır: o komuttan sonra makinede açık iş olmaması beklenir, başka iş açılmış olmamalı.
export async function hedefDegismedi(db: Db, h: TerminalHedefi, kapanabilir: boolean): Promise<void> {
  const is = (await makinelerdekiIsler(db, [h.makineId])).get(h.makineId);
  if (is === undefined && kapanabilir) return;
  if (is?.isEmriId !== h.isEmriId || is.emirId !== h.emirId) throw cakisma(IS_DEGISTI);
}

export const IS_DURDU = 'İş durdu; sayım için önce devam edin.';

// Ekranın okuduğu hâl: iş yoksa ya da eşleme yoksa iş null ve neden; durmuş işte fark yok.
export async function terminalDurumu(db: Db, cihazAdi: string, simdi = new Date()): Promise<TerminalDurumCevabi> {
  let h: TerminalHedefi;
  try {
    h = await terminalHedefi(db, cihazAdi);
  } catch (e) {
    if (e instanceof UygulamaHatasi && e.kod === 'CAKISMA') return { is: null, fark: null, tezgah: null, terminal: null, neden: e.message };
    throw e;
  }
  const is = { emirId: h.emirId, isEmriId: h.isEmriId, durdu: h.durdu };
  if (h.durdu) return { is, fark: null, tezgah: null, terminal: null, neden: IS_DURDU };
  const f = await farkOku(db, h, simdi);
  return { is, fark: f.fark, tezgah: f.tezgah, terminal: f.terminal, neden: f.neden };
}

export async function terminalKomutu(
  db: Db, kullanici: Kullanici, cihazAdi: string, komut: TerminalKomutu, govde: TerminalGovdesi,
  denetimEki: (satirlar: readonly DenetimSecimi[]) => void, simdi = new Date(),
): Promise<TerminalKomutCevabi> {
  const h = await terminalHedefi(db, cihazAdi);
  if (h.durdu && komut !== 'devam') throw cakisma(IS_DURDU);
  // Aynı makineye iki örnek terminal komutu sırayla işlenir (iki eş zamanlı onay aynı farkı iki kez yazmasın).
  await islemKilidiAl(db, 'tezgah-terminali', h.makineId);
  // Denetim eki en çok 8 alan: komut uç yolunda, emir adımdan bulunur.
  const iz: Record<string, string | number | boolean | null> = { kaynak: 'tezgah-terminali', cihaz: cihazAdi, isEmriId: h.isEmriId };
  if (komut === 'sayim-onayla' && govde !== null && 'fark' in govde) {
    const f = await farkOku(db, h, simdi);
    if (f.fark === null) throw cakisma(f.neden ?? FARK_YOK);
    if (f.fark !== govde.fark) throw cakisma(farkDegisti(f), { tezgah: f.tezgah, terminal: f.terminal, fark: f.fark });
    await emirSayim(db, kullanici, h.emirId, { tur: 'saglam', adet: govde.fark, makineId: h.makineId }, { isEmriId: h.isEmriId });
    // Emrin kilidi alındıktan sonra yeniden: araya giren yazı farkı değiştirdiyse yazı geri alınır.
    const sonra = await farkOku(db, h, simdi);
    if (sonra.fark !== 0) throw cakisma(farkDegisti(f));
    Object.assign(iz, { sayac: f.sayac, tezgahAdedi: f.tezgah, terminalAdedi: f.terminal, adet: govde.fark });
  } else if (komut === 'fire' && govde !== null && 'hurdaNedeniId' in govde) {
    await emirSayim(db, kullanici, h.emirId, { tur: 'hurda', adet: govde.adet, hurdaNedeniId: govde.hurdaNedeniId, makineId: h.makineId }, { isEmriId: h.isEmriId });
    Object.assign(iz, { adet: govde.adet });
  } else if (komut === 'durdur' && govde !== null && 'durusNedeniId' in govde) {
    const ornekler = await durumOrnekleri(db, [cihazAdi], new Date(simdi.getTime() - 24 * 3_600_000), new Date(simdi.getTime() + 1));
    const bas = durusBasi(ornekler.map((o) => ({ zaman: Date.parse(o.zaman), durum: o.durum })));
    if (bas === null) throw cakisma(TEZGAH_CALISIYOR);
    const an = new Date(Math.min(bas, simdi.getTime())).toISOString();
    // Duruş başı emrin son olayından önceyse (an reddi) duruş şimdiki anla yazılır; başka ret aynen döner.
    const ilk = await kayitNoktasi(db, () => emirDurdur(db, kullanici, h.emirId, govde.durusNedeniId, an, h.isEmriId));
    if (!ilk.tamam) await emirDurdur(db, kullanici, h.emirId, govde.durusNedeniId, undefined, h.isEmriId);
    Object.assign(iz, { durusBasi: an, anKullanildi: ilk.tamam });
  } else if (komut === 'devam') {
    await emirDevam(db, kullanici, h.emirId, [h.makineId], undefined, h.isEmriId);
  } else if (komut === 'bitir') {
    await emirBitir(db, kullanici, h.emirId, undefined, undefined, h.isEmriId);
  }
  if (komut !== 'bitir') await hedefDegismedi(db, h, komut === 'durdur');
  denetimEki([iz]);
  return { emirId: h.emirId, isEmriId: h.isEmriId };
}
