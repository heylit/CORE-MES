import type { Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import {
  TERMINAL_KURALI_AYARLARI, type TerminalKuraliAyari, type TerminalKuraliSatiri, type TerminalKurallariCevabi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ayarSonlari, modulAyariDegistir, sistemAyariOku, type AyarSonu } from '../ayarlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { TERMINAL_KURALI_ISLEMI } from './kurallar.ts';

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
