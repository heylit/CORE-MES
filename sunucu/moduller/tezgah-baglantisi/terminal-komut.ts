import type { Db } from '#cekirdek/db.ts';
import { kayitNoktasi } from '#cekirdek/db.ts';
import { cakisma, UygulamaHatasi } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { TerminalDurumCevabi, TerminalKomutCevabi } from '#paylasilan/sozlesme/tezgah-deneme.ts';
import { emirBitir, emirDevam, emirDurdur, emirSayim } from '../uretim-emirleri/disari.ts';
import { durusBasi } from './deneme-kurallar.ts';
import { beklemeMi, BEKLEME_METNI, DOGRUDAN_YAZIYOR, dogrudanMakineleri, KIP_KAPALI, kipOku, makineyiYaz, onayAcikMi, onayiIzle } from './sayim-yazimi.ts';
import { durumOrnekleri, imlecler, imlecYenidenDene } from './sorgular.ts';
import { farkDegisti, farkOku, hedefDegismedi, terminalHedefi, tezgahReddi } from './terminal-hedef.ts';
import type { TerminalHedefi } from './terminal-hedef.ts';

// Örnek makine terminali (4289): komut eşlenmiş makinedeki süren işe Üretim Terminali'nin komutlarıyla gider (aynı kurallar, kişi
// oturumdaki kişi, kapsam ve kural geçişleri atlanmaz). Tezgâha yazma yoktur (ADR 0033/0034).
export type TerminalKomutu = 'sayim-onayla' | 'fire' | 'durdur' | 'devam' | 'bitir';
export type TerminalGovdesi = { fark: number } | { adet: number; hurdaNedeniId: number } | { durusNedeniId: number } | null;

export { ESLENMEDI, IS_DEGISTI, SUREN_IS_YOK, farkDegisti, farkOku, hedefDegismedi, terminalHedefi, tezgahReddi } from './terminal-hedef.ts';
export type { TerminalHedefi } from './terminal-hedef.ts';
export const TEZGAH_CALISIYOR = 'Tezgâh çalışıyor; duruş bitti. Geçmiş duruşun nedeni elle girişle yazılır.';
export const FARK_YOK = 'Yazılacak fark yok.';

export const IS_DURDU = 'İş durdu; sayım için önce devam edin.';

// Ekranın okuduğu hâl: iş yoksa ya da eşleme yoksa iş null ve neden; durmuş işte fark yok. Doğrudan kipte makinenin bekleme nedeni (4289 D3).
export async function terminalDurumu(db: Db, cihazAdi: string, simdi = new Date()): Promise<TerminalDurumCevabi> {
  const kip = await kipOku(db);
  const bos = { kip, bekleme: null, beklemeMetni: null, hata: null, kaynakReddi: null };
  let h: TerminalHedefi;
  try {
    h = await terminalHedefi(db, cihazAdi);
  } catch (e) {
    if (e instanceof UygulamaHatasi && e.kod === 'CAKISMA') return { is: null, fark: null, tezgah: null, terminal: null, neden: e.message, ...bos };
    throw e;
  }
  const im = kip === 'dogrudan' ? (await imlecler(db, [h.makineId]))[0] ?? null : null;
  const bekleme = beklemeMi(im?.bekleme ?? null) ? im!.bekleme as keyof typeof BEKLEME_METNI : null;
  const ek = {
    kip, bekleme, beklemeMetni: bekleme === null ? null : BEKLEME_METNI[bekleme], hata: bekleme === 'hata' ? im?.hata ?? null : null,
    kaynakReddi: await tezgahReddi(db, h),
  };
  const is = { emirId: h.emirId, isEmriId: h.isEmriId, durdu: h.durdu };
  if (h.durdu) return { is, fark: null, tezgah: null, terminal: null, neden: IS_DURDU, ...ek };
  const f = await farkOku(db, h, simdi);
  return { is, fark: f.fark, tezgah: f.tezgah, terminal: f.terminal, neden: f.neden, ...ek };
}

// "Yeniden dene" (4289 D3): bekleyen makinenin deneme beklemesi sıfırlanır ve yazım hemen denenir; sonuç ekranda bekleme olarak görünür.
export async function yenidenDene(db: Db, cihazAdi: string, simdi = new Date()): Promise<{ bekleme: string | null }> {
  const h = await terminalHedefi(db, cihazAdi);
  if (await kipOku(db) !== 'dogrudan') throw cakisma('Yeniden dene yalnız Doğrudan kipte.');
  await islemKilidiAl(db, 'tezgah-terminali', h.makineId);
  if (!(await imlecYenidenDene(db, h.makineId, simdi))) return { bekleme: null };
  const m = (await dogrudanMakineleri(db, simdi)).find((x) => x.makineId === h.makineId);
  if (m !== undefined) {
    const r = await kayitNoktasi(db, () => makineyiYaz(db, m, simdi, true));
    if (!r.tamam) return { bekleme: 'hata' };
  }
  return { bekleme: (await imlecler(db, [h.makineId]))[0]?.bekleme ?? null };
}

export async function terminalKomutu(
  db: Db, kullanici: Kullanici, cihazAdi: string, komut: TerminalKomutu, govde: TerminalGovdesi,
  denetimEki: (satirlar: readonly DenetimSecimi[]) => void, simdi = new Date(),
): Promise<TerminalKomutCevabi> {
  const h = await terminalHedefi(db, cihazAdi);
  // Risk d1/n2, 4623 A: terminalin sayamadığı çalışmada (kaynak ve sahip) ekranda kapalı düğme sunucuda da kapalıdır.
  const red = await tezgahReddi(db, h);
  if (red !== null) throw cakisma(red);
  if (h.durdu && komut !== 'devam') throw cakisma(IS_DURDU);
  // Aynı makineye iki örnek terminal komutu ve Doğrudan turu sırayla işlenir (iki eş zamanlı yazı aynı farkı iki kez yazmasın).
  await islemKilidiAl(db, 'tezgah-terminali', h.makineId);
  const kip = await kipOku(db);
  // Denetim eki en çok 8 alan: komut uç yolunda, emir adımdan bulunur.
  const iz: Record<string, string | number | boolean | null> = { kaynak: 'tezgah-terminali', cihaz: cihazAdi, isEmriId: h.isEmriId };
  if (komut === 'sayim-onayla' && govde !== null && 'fark' in govde) {
    if (kip === 'kapali') throw cakisma(KIP_KAPALI);
    // Risk d2: Doğrudan kipte onay yalnız insan kararı bekleyen makinede açıktır (büyük fark, aşım).
    if (kip === 'dogrudan' && !(await onayAcikMi(db, h.makineId))) throw cakisma(DOGRUDAN_YAZIYOR);
    const f = await farkOku(db, h, simdi);
    if (f.fark === null) throw cakisma(f.neden ?? FARK_YOK);
    if (f.fark !== govde.fark) throw cakisma(farkDegisti(f), { tezgah: f.tezgah, terminal: f.terminal, fark: f.fark });
    await emirSayim(db, kullanici, h.emirId, { tur: 'saglam', adet: govde.fark, makineId: h.makineId }, { isEmriId: h.isEmriId });
    // Emrin kilidi alındıktan sonra yeniden: araya giren yazı farkı değiştirdiyse yazı geri alınır.
    const sonra = await farkOku(db, h, simdi);
    if (sonra.fark !== 0) throw cakisma(farkDegisti(f));
    if (kip === 'dogrudan') await onayiIzle(db, h, kullanici.id, f, govde.fark, simdi);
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
    // Doğrudan kipte bitişten önce son artış yazılır (adım kapanınca yazılamazdı); yazılamazsa bitiş yine geçer, neden ekranda kalır.
    if (kip === 'dogrudan') {
      const m = (await dogrudanMakineleri(db, simdi)).find((x) => x.makineId === h.makineId);
      if (m !== undefined) await kayitNoktasi(db, () => makineyiYaz(db, m, simdi, true));
    }
    await emirBitir(db, kullanici, h.emirId, undefined, undefined, h.isEmriId);
  }
  if (komut !== 'bitir') await hedefDegismedi(db, h, komut === 'durdur');
  denetimEki([iz]);
  return { emirId: h.emirId, isEmriId: h.isEmriId };
}
