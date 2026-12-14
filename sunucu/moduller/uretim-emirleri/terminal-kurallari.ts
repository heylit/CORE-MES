import type { Db } from '#cekirdek/db.ts';
import { islemVarMi, type Kullanici } from '#cekirdek/yetki.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import {
  type ALISMA_KISI_KARTI_EYLEMLERI, ALISMA_ON_AYARI, type AlismaGecisleriCevabi, ETKI_SIKILIGI, KILITLI_HAZIRLIK_ETKISI, TERMINAL_ETKI_KURULUMU,
  TERMINAL_KURALI_AYARLARI, type TerminalEtkiAyari, type TerminalEtkisi, type TerminalGecisGovdesi, type TerminalKuraliAyari, type TerminalKuraliSatiri,
  type TerminalKurallariCevabi, type TerminalMaddeSatiri, type TerminalOnAyari, hazirlikKurulumEtkisi,
} from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  GONDERME_KURULUM, GONDERME_MADDELERI, type GondermeAyari, type GondermeMaddesi, gondermeAyari, gondermeEtkisi,
} from '#paylasilan/sozlesme/gonderme-kurallari.ts';
import { kuralEtkisi } from './kural-gecisi.ts';
import {
  alismaGecisleriGetir, emirBul, hazirlikMaddeSatirlari, hazirlikMaddesiEtkiYaz, isEmriBul, kuralGecisiEkle, sonYediGunGecisSayisi,
} from './sorgular.ts';
import { ayarSonlari, modulAyariDegistir, sistemAyariOku, type AyarSonu } from '../ayarlar/disari.ts';
import { kisiAdlari, kisininRolleri } from '../kisiler/disari.ts';
import { EMIR_YOK, IS_EMRI_YOK, MADDE_DEGISTI, TERMINAL_KURALI_ISLEMI } from './kurallar.ts';

// 4213: Üretim Terminali başlatma ve bitirme kuralları. Değer ayarlar modülünün kaydıdır (sürüm koruması, değişiklik defteri orada);
// kapı bu modülündür. 4273 madde 4: yazma yalnız yönetici (rol verisine dokunmadan, Risk v); üretim müdürü işlemiyle yalnız görür.
// Sistem Ayarları bu ayarları salt okunur gösterir (degistirenEkran).
export const YALNIZ_YONETICI = 'Terminal kurallarını yalnız yönetici değiştirir.';
export const KILITLI_MADDE = 'Bu maddenin etkisi değişmez: her zaman durdurur.';
export const ETKI_SECENEGI_YOK = 'Bu kural için bu etki seçilemez.';
async function yoneticiMi(db: Db, k: Kullanici): Promise<boolean> {
  return (await kisininRolleri(db, k.id)).some((r) => r.yonetici);
}
const ETKI_AYARLARI = Object.keys(TERMINAL_ETKI_KURULUMU) as TerminalEtkiAyari[];
const gevsekMi = (deger: TerminalEtkisi, kurulum: TerminalEtkisi) => ETKI_SIKILIGI[deger] < ETKI_SIKILIGI[kurulum];
const etkiDegeri = (d: unknown): TerminalEtkisi => (d === 'sor' || d === 'gec' ? d : 'durdur');

async function satirlar(db: Db, sonlar: readonly AyarSonu[]): Promise<TerminalKuraliSatiri[]> {
  const adlar = await kisiAdlari(db, sonlar.flatMap((x) => (x.guncelleyenKisiId === null ? [] : [x.guncelleyenKisiId])));
  return sonlar.map((x) => ({ ayar: x.ayar, guncelleyen: x.guncelleyenKisiId === null ? null : adlar.get(x.guncelleyenKisiId) ?? null, zaman: x.zaman }));
}

async function maddeSatirlari(db: Db): Promise<TerminalMaddeSatiri[]> {
  return (await hazirlikMaddeSatirlari(db)).map((x) => ({
    kod: x.kod, ad: x.ad, kisa: x.kisa, sistem: x.sistem, acik: x.acik, etki: etkiDegeri(x.etki), kurulum: hazirlikKurulumEtkisi(x.kod),
    kilitli: KILITLI_HAZIRLIK_ETKISI.includes(x.kod), surum: x.surum,
  }));
}

export async function terminalKurallari(db: Db, k: Kullanici): Promise<TerminalKurallariCevabi> {
  const ayarlar = await satirlar(db, await ayarSonlari(db, TERMINAL_KURALI_AYARLARI));
  const maddeler = await maddeSatirlari(db);
  const gevsek = ayarlar.filter((x) => x.ayar.anahtar in TERMINAL_ETKI_KURULUMU
    && gevsekMi(etkiDegeri(x.ayar.deger), TERMINAL_ETKI_KURULUMU[x.ayar.anahtar as TerminalEtkiAyari])).length
    + maddeler.filter((m) => m.acik && gevsekMi(m.etki, m.kurulum)).length;
  return {
    ayarlar, maddeler, yazabilir: islemVarMi(k, TERMINAL_KURALI_ISLEMI) && await yoneticiMi(db, k), gevsek, sonYediGunGecis: await sonYediGunGecisSayisi(db),
  };
}

async function yoneticiOlmali(db: Db, k: Kullanici): Promise<void> {
  if (!(await yoneticiMi(db, k))) throw yetkiYok(YALNIZ_YONETICI);
}

export async function terminalKuraliniDegistir(
  db: Db, k: Kullanici, anahtar: TerminalKuraliAyari, deger: boolean | string, beklenen: boolean | string,
): Promise<TerminalKuraliSatiri> {
  await yoneticiOlmali(db, k);
  await modulAyariDegistir(db, k.id, anahtar, deger as never, beklenen as never, {
    modul: 'uretim-emirleri', yol: '/uretim-emirleri/terminal-kurallari/:anahtar/degistir', yetki: TERMINAL_KURALI_ISLEMI,
  });
  const [satir] = await satirlar(db, await ayarSonlari(db, [anahtar]));
  return satir!;
}

// 4273 (FARK 4): hazırlık maddesinin etkisi. Çizim ve yayın kilitli (kısıt da tutar).
export async function maddeEtkisiniDegistir(db: Db, k: Kullanici, kod: string, etki: TerminalEtkisi, surum: number): Promise<TerminalMaddeSatiri> {
  await yoneticiOlmali(db, k);
  const mevcut = (await hazirlikMaddeSatirlari(db)).find((x) => x.kod === kod);
  if (mevcut === undefined) throw bulunamadi('Hazırlık maddesi bulunamadı.');
  if (KILITLI_HAZIRLIK_ETKISI.includes(kod) && etki !== 'durdur') throw dogrulama(KILITLI_MADDE, 'etki');
  if ((await hazirlikMaddesiEtkiYaz(db, kod, etki, surum, k.id)) === null) throw cakisma(MADDE_DEGISTI);
  return (await maddeSatirlari(db)).find((x) => x.kod === kod)!;
}

// 4273 (FARK 2): ön ayar. Alışma yalnız 4271'in yedi satırını Uyarır yapar; kurulum her satırı ve her açık maddeyi kurulum varsayılanına
// döndürür. Tek işlemde yazılır; denetim kaydı ucun kendisidir, değişen satırlar cevapta.
export async function onAyarUygula(db: Db, k: Kullanici, on: TerminalOnAyari): Promise<{ degisen: string[] }> {
  await yoneticiOlmali(db, k);
  const degisen: string[] = [];
  // 4471: kurulum gönderme satırlarını da varsayılana (Uyarır) döndürür; alışma ön ayarı onlara dokunmaz (kurulumda zaten Uyarır).
  const hedefler: [TerminalEtkiAyari | GondermeAyari, TerminalEtkisi][] = on === 'alisma'
    ? ALISMA_ON_AYARI.map((a) => [a, 'gec'])
    : [...ETKI_AYARLARI.map((a): [TerminalEtkiAyari, TerminalEtkisi] => [a, TERMINAL_ETKI_KURULUMU[a]]), ...GONDERME_MADDELERI.map((m): [GondermeAyari, TerminalEtkisi] => [gondermeAyari(m), GONDERME_KURULUM])];
  for (const [anahtar, hedef] of hedefler) {
    const simdiki = await sistemAyariOku(db, anahtar);
    if (simdiki === hedef) continue;
    await modulAyariDegistir(db, k.id, anahtar, hedef as never, simdiki as never, {
      modul: 'uretim-emirleri', yol: '/uretim-emirleri/terminal-kurallari/on-ayar', yetki: TERMINAL_KURALI_ISLEMI,
    });
    degisen.push(anahtar);
  }
  if (on === 'kurulum') {
    for (const m of await hazirlikMaddeSatirlari(db)) {
      const hedef = hazirlikKurulumEtkisi(m.kod);
      if (m.etki === hedef) continue;
      if ((await hazirlikMaddesiEtkiYaz(db, m.kod, hedef, m.surum, k.id)) === null) throw cakisma(MADDE_DEGISTI);
      degisen.push(m.kod);
    }
  }
  return { degisen };
}

// 4471: gönderirken eksik bilgi satırlarının etkisi. Yazılmamış satır tanımın kurulum değerini (Uyarır), okunamayan değer Durdurur verir.
export async function gondermeEtkileri(db: Db): Promise<Record<GondermeMaddesi, TerminalEtkisi>> {
  const e = {} as Record<GondermeMaddesi, TerminalEtkisi>;
  for (const m of GONDERME_MADDELERI) e[m] = gondermeEtkisi(await sistemAyariOku(db, gondermeAyari(m)));
  return e;
}

// B1 (karar 4): "Sorarak geç" kipinde kartsız başlatma yetkisi aranmaz; gerekçe yine zorunludur ve iz bırakır.
export async function kartsizBaslatmaSorarakMi(db: Db): Promise<boolean> {
  return (await sistemAyariOku(db, 'uretim-emirleri.terminal-kartsiz-baslatma')) === 'sor';
}

// 4271 (karar 07.12 madde 1), 4273: ortak cihazda kişi kartı denetimi istemcidedir; satır Uyarır iken kart okutulmadan geçen işlem buraya
// iz yazar. Satır Durdurur ise yazılmaz (409): terminal kartı ister.
export const ALISMA_KAPALI = 'Kişi kartı kuralı Durdurur; kişi kartınızı okutun.';
export async function alismaKisiKartiYaz(
  db: Db, kisiId: number, emirId: number, g: { isEmriId: number | null; eylem: (typeof ALISMA_KISI_KARTI_EYLEMLERI)[number] },
): Promise<{ yazildi: true }> {
  if ((await kuralEtkisi(db, 'kisi-karti')) !== 'gec') throw cakisma(ALISMA_KAPALI);
  if ((await emirBul(db, emirId)) === null) throw bulunamadi(EMIR_YOK);
  // İz başka emrin iş emrine düşmesin (Risk 3).
  if (g.isEmriId !== null && (await isEmriBul(db, g.isEmriId))?.uretimEmriId !== emirId) throw bulunamadi(IS_EMRI_YOK);
  await kuralGecisiEkle(db, {
    uretimEmriId: emirId, isEmriId: g.isEmriId, kisiId, kural: 'kisi-karti', kip: 'gec', eylem: g.eylem, gerekce: null,
    ayrinti: 'Ortak cihazda kişi kartı okutulmadan; kayıt oturumdaki kişiye yazıldı.', makineIdleri: [],
  });
  return { yazildi: true };
}

// 4273 madde 6 (FARK 3): terminalin sorduğu üç engel Gerekçeyle geç iken gerekçe ve iz buraya yazılır; satır başka etkideyse 409 (terminal
// kendi etkisini yeniden okur). Yazılamazsa terminal işi yapmaz (Risk w).
const ISTEMCI_AYARI = {
  'hedef-asimi': 'uretim-emirleri.terminal-hedef-asimi', 'eksik-bitirme': 'uretim-emirleri.terminal-eksik-bitirme',
  'talimat-eksigi': 'uretim-emirleri.terminal-talimat-eksigi',
} as const satisfies Record<TerminalGecisGovdesi['kural'], TerminalEtkiAyari>;
export const GEREKCE_ISTENMIYOR = 'Bu kural artık gerekçe istemiyor; terminal yenileniyor.';
export async function terminalGecisYaz(db: Db, kisiId: number, emirId: number, g: TerminalGecisGovdesi): Promise<{ yazildi: true }> {
  if (etkiDegeri(await sistemAyariOku(db, ISTEMCI_AYARI[g.kural])) !== 'sor') throw cakisma(GEREKCE_ISTENMIYOR);
  if ((await emirBul(db, emirId)) === null) throw bulunamadi(EMIR_YOK);
  if ((await isEmriBul(db, g.isEmriId))?.uretimEmriId !== emirId) throw bulunamadi(IS_EMRI_YOK);
  await kuralGecisiEkle(db, {
    uretimEmriId: emirId, isEmriId: g.isEmriId, kisiId, kural: g.kural, kip: 'sor', eylem: g.eylem, gerekce: g.gerekce.trim(),
    ayrinti: g.ayrinti.trim() === '' ? 'Terminalde gerekçeyle geçildi.' : g.ayrinti.slice(0, 1000), makineIdleri: [],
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
