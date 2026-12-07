import type { Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import {
  type ALISMA_KISI_KARTI_EYLEMLERI, type AlismaGecisleriCevabi,
  TERMINAL_KURALI_AYARLARI, type TerminalKuraliAyari, type TerminalKuraliSatiri, type TerminalKurallariCevabi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { alismaKipiAcik } from './kural-gecisi.ts';
import { alismaGecisleriGetir, emirBul, isEmriBul, kuralGecisiEkle } from './sorgular.ts';
import { ayarSonlari, modulAyariDegistir, sistemAyariOku, type AyarSonu } from '../ayarlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { EMIR_YOK, IS_EMRI_YOK, TERMINAL_KURALI_ISLEMI } from './kurallar.ts';

// 4213: Üretim Terminali başlatma ve bitirme kuralları. Değer ayarlar modülünün kaydıdır (sürüm koruması, değişiklik defteri orada);
// kapı bu modülündür (karar 3: yönetici ve üretim müdürü). Sistem Ayarları bu ayarları salt okunur gösterir (degistirenEkran).

async function satirlar(db: Db, sonlar: readonly AyarSonu[]): Promise<TerminalKuraliSatiri[]> {
  const adlar = await kisiAdlari(db, sonlar.flatMap((x) => (x.guncelleyenKisiId === null ? [] : [x.guncelleyenKisiId])));
  return sonlar.map((x) => ({ ayar: x.ayar, guncelleyen: x.guncelleyenKisiId === null ? null : adlar.get(x.guncelleyenKisiId) ?? null, zaman: x.zaman }));
}

export async function terminalKurallari(db: Db, k: Kullanici): Promise<TerminalKurallariCevabi> {
  return { ayarlar: await satirlar(db, await ayarSonlari(db, TERMINAL_KURALI_AYARLARI)), yazabilir: islemVarMi(k, TERMINAL_KURALI_ISLEMI) };
}

export async function terminalKuraliniDegistir(
  db: Db, k: Kullanici, anahtar: TerminalKuraliAyari, deger: boolean | string, beklenen: boolean | string,
): Promise<TerminalKuraliSatiri> {
  await modulAyariDegistir(db, k.id, anahtar, deger as never, beklenen as never, {
    modul: 'uretim-emirleri', yol: '/uretim-emirleri/terminal-kurallari/:anahtar/degistir', yetki: TERMINAL_KURALI_ISLEMI,
  });
  const [satir] = await satirlar(db, await ayarSonlari(db, [anahtar]));
  return satir!;
}

// B1 (karar 4): "Sorarak geç" kipinde kartsız başlatma yetkisi aranmaz; gerekçe yine zorunludur ve iz bırakır.
export async function kartsizBaslatmaSorarakMi(db: Db): Promise<boolean> {
  return (await sistemAyariOku(db, 'uretim-emirleri.terminal-kartsiz-baslatma')) === 'sor';
}

// 4271 (karar 07.12 madde 1): ortak cihazda kişi kartı denetimi istemcidedir; alışma kipinde kart okutulmadan geçen işlem buraya iz yazar.
// Kip kapalıysa yazılmaz (409): terminal kartı ister.
export const ALISMA_KAPALI = 'Alışma kipi kapalı; kişi kartınızı okutun.';
export async function alismaKisiKartiYaz(
  db: Db, kisiId: number, emirId: number, g: { isEmriId: number | null; eylem: (typeof ALISMA_KISI_KARTI_EYLEMLERI)[number] },
): Promise<{ yazildi: true }> {
  if (!(await alismaKipiAcik(db))) throw cakisma(ALISMA_KAPALI);
  if ((await emirBul(db, emirId)) === null) throw bulunamadi(EMIR_YOK);
  // İz başka emrin iş emrine düşmesin (Risk 3).
  if (g.isEmriId !== null && (await isEmriBul(db, g.isEmriId))?.uretimEmriId !== emirId) throw bulunamadi(IS_EMRI_YOK);
  await kuralGecisiEkle(db, {
    uretimEmriId: emirId, isEmriId: g.isEmriId, kisiId, kural: 'kisi-karti', kip: 'alisma', eylem: g.eylem, gerekce: null,
    ayrinti: 'Ortak cihazda kişi kartı okutulmadan; kayıt oturumdaki kişiye yazıldı.', makineIdleri: [],
  });
  return { yazildi: true };
}

const SAYFA = 100;
export async function alismaGecisleri(db: Db, onceki: number | null): Promise<AlismaGecisleriCevabi> {
  const satirlar = await alismaGecisleriGetir(db, onceki, SAYFA);
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((x) => x.kisiId))]);
  return {
    satirlar: satirlar.map(({ kisiId, ...x }) => ({ ...x, kisi: adlar.get(kisiId) ?? null })),
    onceki: satirlar.length === SAYFA ? satirlar[satirlar.length - 1]!.id : null,
  };
}
