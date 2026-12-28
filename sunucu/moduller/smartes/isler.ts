import { hataOzeti, isBekliyor, isTanimi } from '#cekirdek/zamanlayici.ts';
import type { IsBekliyor, IsTanimi } from '#cekirdek/zamanlayici.ts';
import type { Veritabani } from '#cekirdek/db.ts';
import type { AyarAnahtari } from '#paylasilan/ayarlar.ts';
import { okumaSikligiMi, turBaslasinMi, turBitti, yeniSiklikDurumu, type SiklikDurumu } from '#paylasilan/okuma-sikligi.ts';
import { GUNLUK_ILETI_EN_COK, GUNLUK_SAKLAMA_GUN, gunlukIletisi } from '#paylasilan/sozlesme/entegrasyon.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import * as s from './sorgular.ts';
import { ortamIstemcisi } from './baglanti.ts';
import { ACIK_IS_ARALIGI_MS, GONDERIM_TIKI_MS, IS_ARALIKLARI_MS, KALITE_AMBAR_KAYNAKLARI, gonderimZamaniMi, MAKINE_OKUMA_ARALIGI_MS, SIK_TAMAM_ARALIGI_MS, gunlukSatiri, isinAkisi, kapiSonucu } from './kurallar.ts';
import type { KaliteAmbarKaynagi, OkumaKaynagi } from './kurallar.ts';
import {
  BEKLEME_NEDENLERI, acikIsTuru, alimTuru, aynaTuru, ilerlemeTuru, makineTuru, yeniMakineBellegi, gonderimTuru, kaliteAmbarTuru, listeTuru, okumaTuru, tanimTuru, yeniBekleyenBellegi,
  yeniOkumaBellegi,
} from './servis.ts';
import { hesapTuru } from './servis.ts';
import type { GonderimSonucu, TurOrtami } from './servis.ts';
import { bagGuncellemeTuru } from './elle-esleme/guncelleme.ts';
import { bekletmeTuru } from './bekletme/tur.ts';
import { eskiAcikTuru } from './eski-acik/servis.ts';
import { kapatmaTuru } from './kapatma/tur.ts';
import { satirGuncellemeTuru } from './satir-guncelleme.ts';
import { yazilamayanBildirimTuru } from './yazilamayan-bildirimi.ts';

// İşler her zaman koşar; istek ancak "SmartES bağlantısı" ayarı açık ve TMIV2_SMARTES_ADRESI varken çıkar (karar 3b: okuma ve yazma birlikte).
// Kalite/ambar okuması ve tanım gönderimi ayrıca kendi anahtarlarıyla (varsayılan kapalı) açılır.
const ortam: TurOrtami = {
  istemci: ortamIstemcisi, saat: () => new Date(), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(), niyetler: new Set<string>(),
};

const makineBellegi = yeniMakineBellegi();

const bekliyorMu = (r: { tur: string }) =>
  r.tur === 'kapali' || r.tur === 'ortam-degiskeni-yok' || r.tur === 'akis-kapali' ? isBekliyor(BEKLEME_NEDENLERI[r.tur]) : undefined;

// 3445: akış günlüğü. Yazılamayan satır turu düşürmez; eski satırlar saatte bir silinir. Sık okunan akışın başarılı satırı seyreltilir.
let sonTemizlik = 0;
const sonTamam = new Map<string, number>();
export async function gunlugeYaz(vt: Pick<Veritabani, 'tx'>, k: s.GunlukKaydi, saat: () => Date = () => new Date()): Promise<void> {
  const simdi = saat();
  try {
    await vt.tx(async (db) => {
      await s.gunlukYaz(db, { ...k, ileti: gunlukIletisi(k.ileti, GUNLUK_ILETI_EN_COK) }, simdi);
      if (simdi.getTime() - sonTemizlik >= 3_600_000) {
        sonTemizlik = simdi.getTime();
        await s.gunlukTemizle(db, new Date(simdi.getTime() - GUNLUK_SAKLAMA_GUN * 24 * 3_600_000));
      }
    });
  } catch {
    // Günlük yazılamadıysa tur yine sayılır.
  }
}

// 3445: sıklık kapısı (süreç belleği), iş adına göre. İş dakikada bir döner; istek ancak sıklık dolunca ya da "Şimdi oku" ile çıkar.
const kapilar = new Map<string, SiklikDurumu>();
export const kapiDurumu = (isAdi: string): SiklikDurumu => kapilar.get(isAdi) ?? yeniSiklikDurumu();
export function simdiOkuIste(isAdlari: readonly string[]): void {
  for (const ad of isAdlari) kapilar.set(ad, { ...kapiDurumu(ad), istendi: true });
}
export function kapilariSifirla(): void {
  kapilar.clear();
  sonTamam.clear();
}

export async function kapiliTur<T extends { tur: string }>(
  vt: Veritabani, ad: string, tur: (zorla: boolean) => Promise<T>, saat: () => Date = () => new Date(),
): Promise<IsBekliyor | undefined> {
  const a = isinAkisi(ad);
  let d: SiklikDurumu | null = null;
  if (a?.siklikAyari !== undefined) {
    const anahtar = a.siklikAyari;
    const deger: unknown = await vt.tx((db) => sistemAyariOku(db, anahtar as AyarAnahtari));
    const acilan = turBaslasinMi(kapiDurumu(ad), typeof deger === 'string' && okumaSikligiMi(deger) ? deger : '15dk', saat());
    if (acilan === null) return undefined;
    d = acilan;
    kapilar.set(ad, d);
  }
  let r: T;
  try {
    r = await tur(d?.zorlaAni !== null && d?.zorlaAni !== undefined);
  } catch (e) {
    if (d) kapilar.set(ad, turBitti(d, { kayitGeldi: false }, 1, saat()));
    if (a) await gunlugeYaz(vt, { akis: a.anahtar, yon: a.yon, sonuc: 'hata', sayi: null, ileti: hataOzeti(e) }, saat);
    throw e;
  }
  if (d) kapilar.set(ad, turBitti(d, kapiSonucu(r), 1, saat()));
  const satir = a ? gunlukSatiri(a, r as Parameters<typeof gunlukSatiri>[1]) : null;
  if (a && satir !== null) {
    const simdi = saat().getTime();
    const sik = a.anahtar === 'makine' || a.anahtar === 'ilerleme';
    if (!(sik && satir.sonuc === 'tamam' && simdi - (sonTamam.get(ad) ?? 0) < SIK_TAMAM_ARALIGI_MS)) {
      if (sik && satir.sonuc === 'tamam') sonTamam.set(ad, simdi);
      await gunlugeYaz(vt, { akis: a.anahtar, yon: a.yon, ...satir }, saat);
    }
  }
  return bekliyorMu(r);
}

// Okumalar dakikada bir döner; sıklık kapısı istek zamanını seçer (varsayılanlar bugünkü aralıklardır). Gönderimler kendi aralığındadır.
const OKUMA_TIKI_MS = 60_000;
const kapili = (ad: string, aralikMs: number, tur: (vt: Veritabani, zorla: boolean) => Promise<{ tur: string }>): IsTanimi =>
  isTanimi({ ad, aralikMs, txDisi: (vt) => kapiliTur(vt, ad, (z) => tur(vt, z)) });

// 4531: üretim emirlerinde adım değişince (kablolamadaki olay bağı) gönderim beklemeden çalışır; 5 dk tur yedektir. Süreç belleği:
// yeniden açılışta ilk tik turu çalıştırır. Tur sürerken gelen işaret silinmez, bir sonraki tikte tur yeniden döner.
let gonderimTetigi: number | null = null;
let sonGonderim: number | null = null;
let tetikSaati: () => Date = () => new Date();
export function gonderimiTetikle(): void {
  gonderimTetigi = tetikSaati().getTime();
}
// Üretim emri olaylarının dinleyicisi (kablolama): olayın içeriği gerekmez, yalnız işaret; istek atmaz, transaction'a dokunmaz.
export const gonderimTetigiDinleyicisi = async (): Promise<void> => { gonderimiTetikle(); };
// 4651: SmartES ayarı değişince (proje gönderimi, süre gönderimi) bekleyen adımlar 5 dk yedek turu beklemez. Özeti değişen hatalı adım
// bekleme süresini de beklemez (gonderimEylemi).
export const ayarGonderimTetigi = async (_db: unknown, olay: { anahtar: string }): Promise<void> => {
  if (olay.anahtar.startsWith('smartes.')) gonderimiTetikle();
};
// Testler işareti ve saati sıfırlar (tik ile aynı saat).
export function gonderimTetiginiSifirla(saat: () => Date = () => new Date()): void {
  gonderimTetigi = null;
  sonGonderim = null;
  tetikSaati = saat;
}
// 4850: devralınmış emirlerin SmartES satırları aynı işte, gönderimden sonra güncellenir (kendi ayarı kapalıysa istek atmaz).
async function gonderimVeGuncelleme(vt: Veritabani, o: TurOrtami): ReturnType<typeof gonderimTuru> {
  await eskiAcikTuru(vt, o);
  // Pasife alma ve silme gönderimden önce: kişinin kapattığı işe aynı turda değişiklik gitmesin.
  const kapatma = await kapatmaTuru(vt, o);
  if (kapatma.tur === 'islendi' && kapatma.devam === true) gonderimiTetikle();
  // Bekletme de gönderimden önce: bekletmesi kalkan iş açılır, bu arada değişen küçük alanları aynı turda gider.
  const bekletme = await bekletmeTuru(vt, o);
  if (bekletme.tur === 'islendi' && bekletme.devam === true) gonderimiTetikle();
  const r = await gonderimTuru(vt, o);
  if (r.tur === 'islendi' && r.devam === true) gonderimiTetikle();
  // Elle eşlenen kayıtların adedi de aynı işte gider (5099).
  const sonrakiler = [kapatma, bekletme, await bagGuncellemeTuru(vt, o), await satirGuncellemeTuru(vt, o)];
  if (r.tur !== 'islendi') return r;
  return sonrakiler.reduce<Extract<GonderimSonucu, { tur: 'islendi' }>>((t, g) => (g.tur === 'islendi' ? { ...t, gonderilen: t.gonderilen + g.gonderilen, kapanan: t.kapanan + g.kapanan, hatali: t.hatali + g.hatali } : t), r);
}
export async function gonderimTiki(vt: Veritabani, saat: () => Date = () => new Date(), o: TurOrtami = ortam): Promise<IsBekliyor | undefined> {
  const simdi = saat().getTime();
  const tetik = gonderimTetigi;
  if (!gonderimZamaniMi(simdi, sonGonderim, tetik)) return undefined;
  sonGonderim = simdi;
  if (gonderimTetigi === tetik) gonderimTetigi = null;
  return kapiliTur(vt, 'smartes-is-emri-gonderimi', () => gonderimVeGuncelleme(vt, o), saat);
}

const okumaIsi = (kaynak: OkumaKaynagi) => kapili(`smartes-okuma-${kaynak}`, OKUMA_TIKI_MS, (vt) => okumaTuru(vt, kaynak, ortam));

// Üç kaynak ayrı işlerde, aynı anahtar ve sıklıkla okunur; biri düşse ötekiler okunur.
const kaliteAmbarIsi = (kaynak: KaliteAmbarKaynagi) => kapili(`smartes-okuma-${kaynak}`, OKUMA_TIKI_MS, (vt) => kaliteAmbarTuru(vt, kaynak, ortam));

export const isler = [
  okumaIsi('is-emri-durumu'),
  // 4623 B: SmartES'te açık işler dakikada bir (aynı bağlantı anahtarı; ayrı sıklık ayarı yok).
  isTanimi({ ad: 'smartes-acik-is-okumasi', aralikMs: ACIK_IS_ARALIGI_MS, txDisi: async (vt) => bekliyorMu(await acikIsTuru(vt, ortam)) }),
  okumaIsi('durus'),
  okumaIsi('alarm'),
  isTanimi({ ad: 'smartes-is-emri-gonderimi', aralikMs: GONDERIM_TIKI_MS, txDisi: (vt) => gonderimTiki(vt) }),
  ...KALITE_AMBAR_KAYNAKLARI.map(kaliteAmbarIsi),
  // Canlı makine panosu kendi anahtarıyla (varsayılan kapalı); iş emri ilerlemesi aynı anahtarla. Sıklıkları ayrı ayardadır.
  kapili('smartes-makine-okumasi', MAKINE_OKUMA_ARALIGI_MS, (vt) => makineTuru(vt, ortam, makineBellegi)),
  kapili('smartes-ilerleme-okumasi', OKUMA_TIKI_MS, (vt) => ilerlemeTuru(vt, ortam)),
  // 4531: iş emri aynası (varsayılan kapalı); aralığı ve tam okuma zamanı kendi okuma durumunda.
  kapili('smartes-is-emri-aynasi', OKUMA_TIKI_MS, (vt) => aynaTuru(vt, ortam)),
  // 4531 D3: aynadaki bekleyen grupların CORE emri (aynı anahtar; ayna açılmadan iş yapmaz).
  kapili('smartes-is-emri-alimi', OKUMA_TIKI_MS, (vt) => alimTuru(vt, ortam)),
  // Tanım listeleri ve SmartES hesapları: iç aralıkları (günde bir, saatte bir) korunur; "Şimdi oku" onları beklemez.
  kapili('smartes-liste-okumasi', OKUMA_TIKI_MS, (vt, z) => listeTuru(vt, ortam, { zorla: z })),
  kapili('smartes-hesap-okumasi', OKUMA_TIKI_MS, (vt, z) => hesapTuru(vt, ortam, { zorla: z })),
  kapili('smartes-tanim-gonderimi', IS_ARALIKLARI_MS.tanim, (vt) => tanimTuru(vt, ortam)),
  // 4761: yalnız CORE'daki kuyruğu okur; bağlantı kapalıyken de yazılamayan sayım bildirilir ve kapanır.
  isTanimi({ ad: 'smartes-yazilamayan-bildirimi', aralikMs: 60_000, txDisi: async (vt, gunluk) => { await yazilamayanBildirimTuru(vt, new Date(), gunluk); } }),
];
