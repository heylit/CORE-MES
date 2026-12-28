import type { Db, Veritabani } from '#cekirdek/db.ts';
import { cakisma, UygulamaHatasi } from '#cekirdek/hata.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { asimlar, dalBasiKalani, emirSayim, hedefAsimiReddiMi, KOMUT_ISLEMI, makineAdimKullanimi, makinelerdekiIsler, SMARTES_URETIMI } from '../uretim-emirleri/disari.ts';
import {
  artislar, DOGRUDAN_BEKLEMELERI, denemeBeklemesiMs, dogrudanKarari, OKUMA_ESKILIGI_ARALIK, sayimYazimiKipi,
} from './deneme-kurallar.ts';
import type { DogrudanBekleme, SayimYazimiKipi } from './deneme-kurallar.ts';
import { esleme } from './deneme-servis.ts';
import { LSV2_OKUMA_AYARI, OKUMA_AYARI } from './kurallar.ts';
import { aralikSaniye } from './servis.ts';
import * as s from './sorgular.ts';
import { farkDegisti, farkOku, tezgahReddi } from './terminal-hedef.ts';
import type { TerminalHedefi } from './terminal-hedef.ts';
import { sayilmayanProgramlar } from './sayilmayan.ts';

// Örnek makine terminali Doğrudan kip (4289 D3, ADR 0033 Ek 4): tezgâh sayacının yeni üretim artışı onay beklemeden, Üretim Terminali'nin
// sayım komutuyla (aynı kurallar, terminal kanalı) makinedeki işi açan kişi adına yazılır. Tezgâha hiçbir şey gönderilmez.
export const SAYIM_YAZIMI_AYARI = 'tezgah-baglantisi.sayim-yazimi';
export const kipOku = async (db: Db): Promise<SayimYazimiKipi> => sayimYazimiKipi(await sistemAyariOku(db, SAYIM_YAZIMI_AYARI));

export const DOGRUDAN_YAZIYOR = 'Doğrudan kip: sayım kendiliğinden yazılıyor. Onay yalnız büyük fark ya da aşım beklerken açılır.';
export const KIP_KAPALI = 'Sayım yazımı kapalı (Sistem Ayarları > Cihazlar ve e-posta > Tezgâh okuması).';

// Aşım reddedilmez, uyarı döner (uretim-emirleri 647 a); Doğrudan kipte uyarıyı gören olmadığı için yazı geri alınır (Risk s3). Aşım uyarı
// metninden değil sayım defterindeki aşım satırından tanınır.
class AsimVar extends Error {}

export interface DogrudanMakinesi { cihazAdi: string; makineId: number; cevrimdeParca: number; okumaEski: boolean }
export type MakineSonucu = 'yazildi' | 'bekledi' | 'yok' | 'atlandi';

const bekletme = (db: Db, makineId: number, bekleme: DogrudanBekleme | null, zaman: Date): Promise<void> =>
  s.imlecBeklet(db, makineId, { bekleme }, zaman);

// Bir makinenin Doğrudan yazımı, çağıranın işleminde. Kilit (Risk d2): onay komutuyla aynı makine kilidi; A ve F kilitten sonra okunur.
// zorla: deneme beklemesine bakılmaz (örnek terminalin Bitir'i).
export async function makineyiYaz(db: Db, m: DogrudanMakinesi, simdi: Date, zorla = false): Promise<MakineSonucu> {
  await islemKilidiAl(db, 'tezgah-terminali', m.makineId);
  const im = await s.imlecKilitle(db, m.makineId);
  if (im === null) return 'atlandi';
  if (!zorla && im.sonrakiDeneme !== null && Date.parse(im.sonrakiDeneme) > simdi.getTime()) return 'atlandi';
  const is = (await makinelerdekiIsler(db, [m.makineId])).get(m.makineId);
  if (is === undefined) {
    if (im.bekleme !== null) await bekletme(db, m.makineId, null, simdi);
    return 'yok';
  }
  const bekle = async (b: DogrudanBekleme): Promise<MakineSonucu> => {
    if (im.bekleme !== b || im.hata !== null) await bekletme(db, m.makineId, b, simdi);
    return 'bekledi';
  };
  if ((await tezgahReddi(db, { isEmriId: is.isEmriId, makineId: m.makineId })) !== null) return bekle('smartes');
  if (m.okumaEski) return bekle('okuma-yok');
  const ku = await makineAdimKullanimi(db, m.makineId, is.isEmriId);
  if (ku === null || ku.acikBaslama === null) return 'yok';
  const h: TerminalHedefi = { cihazAdi: m.cihazAdi, makineId: m.makineId, emirId: is.emirId, isEmriId: is.isEmriId, cevrimdeParca: m.cevrimdeParca, durdu: false };
  // Pencere (Risk s1): imleçten sonra, adımın bu makinedeki ilk kullanımından önce değil; açık uç (bas, şimdi].
  const bas = Math.max(Date.parse(im.imlec), Date.parse(ku.ilkBaslama) - 1);
  const satirlar = await s.sayacArtislari(db, [m.cihazAdi], new Date(bas + 1), new Date(simdi.getTime() + 1));
  const f = await farkOku(db, h, simdi);
  const k = dogrudanKarari({ artislar: artislar(satirlar.map((x) => ({ ...x, zaman: Date.parse(x.zaman) })), await sayilmayanProgramlar(db)), cevrimdeParca: f.cevrimdeParca, fark: f });
  if (k.tur === 'yok') {
    if (im.bekleme !== null) await bekletme(db, m.makineId, null, simdi);
    return 'yok';
  }
  if (k.tur === 'ilerlet') {
    await s.imlecIlerlet(db, m.makineId, is.isEmriId, new Date(k.bit), simdi);
    return 'yok';
  }
  if (k.tur === 'bekle') return bekle(k.bekleme);
  // Kişi (Risk d4): makinedeki işi açan; veritabanından yüklenir, pasif ya da terminal yetkisi olmayan kişiyle yazılmaz.
  const kullanici = ku.acikKisiId === null ? null : await kullaniciYukle(db, ku.acikKisiId);
  if (kullanici === null || !islemVarMi(kullanici, KOMUT_ISLEMI)) return bekle('kisi-yok');
  // İlk adımda ve dal başında aşım uyarısı yoktur (Risk 2. tur): emir adedini aşan yazı kendiliğinden yazılmaz, aşım bekler.
  const kalan = await dalBasiKalani(db, is.isEmriId);
  if (kalan !== null && k.adet > kalan) return bekle('asim');
  const asimOnce = (await asimlar(db, is.emirId, is.isEmriId)).asimlar.length;
  await emirSayim(db, kullanici, is.emirId, { tur: 'saglam', adet: k.adet, makineId: m.makineId }, { isEmriId: is.isEmriId });
  if ((await asimlar(db, is.emirId, is.isEmriId)).asimlar.length > asimOnce) throw new AsimVar();
  // Emrin kilidi alındıktan sonra yeniden (Risk d2): araya Üretim Terminali sayımı girip fark eksiye düştüyse yazı geri alınır.
  const sonra = await farkOku(db, h, simdi);
  if (sonra.fark === null || sonra.fark < 0) throw cakisma(farkDegisti(f));
  await s.sayimYazimiEkle(db, {
    makineId: m.makineId, cihazAdi: m.cihazAdi, isEmriId: is.isEmriId, uretimEmriId: is.emirId, kisiId: kullanici.id, kaynak: 'dogrudan',
    bas: new Date(bas), bit: new Date(k.bit), sayac: f.sayac, tezgahAdedi: f.tezgah ?? 0, terminalAdedi: f.terminal ?? 0, adet: k.adet, olusma: simdi,
  });
  await s.imlecIlerlet(db, m.makineId, is.isEmriId, new Date(k.bit), simdi);
  return 'yazildi';
}

// Doğrudan kipte operatörün onayı (madde 11): yazı onay komutunun işleminde yapılmıştır; pencere izi yazılır, imleç ilerler.
export async function onayiIzle(
  db: Db, h: TerminalHedefi, kisiId: number, f: { sayac: number | null; tezgah: number | null; terminal: number | null; baslangic: string },
  adet: number, simdi: Date,
): Promise<void> {
  const im = await s.imlecKilitle(db, h.makineId);
  if (im === null) return;
  const bas = Math.max(Date.parse(im.imlec), Date.parse(f.baslangic) - 1);
  const son = (await s.sayacArtislari(db, [h.cihazAdi], new Date(bas + 1), new Date(simdi.getTime() + 1))).at(-1);
  if (son === undefined) {
    await bekletme(db, h.makineId, null, simdi);
    return;
  }
  const bit = new Date(son.zaman);
  await s.sayimYazimiEkle(db, {
    makineId: h.makineId, cihazAdi: h.cihazAdi, isEmriId: h.isEmriId, uretimEmriId: h.emirId, kisiId, kaynak: 'onay',
    bas: new Date(bas), bit, sayac: f.sayac, tezgahAdedi: f.tezgah ?? 0, terminalAdedi: f.terminal ?? 0, adet, olusma: simdi,
  });
  await s.imlecIlerlet(db, h.makineId, h.isEmriId, bit, simdi);
}

// Doğrudan kipte operatörün onayı ancak bu beklemelerde açıktır.
export async function onayAcikMi(db: Db, makineId: number): Promise<boolean> {
  const im = await s.imlecKilitle(db, makineId);
  return im?.bekleme === 'buyuk-fark' || im?.bekleme === 'asim';
}

export async function dogrudanMakineleri(db: Db, simdi: Date): Promise<DogrudanMakinesi[]> {
  const e = await esleme(db);
  const okumalar = new Map((await s.okumalar(db)).map((o) => [o.cihazAdi, Date.parse(o.okundu)]));
  const sinirMs = OKUMA_ESKILIGI_ARALIK * Math.max(await aralikSaniye(db), 20) * 1000;
  return e.cihazlar.flatMap((c) => {
    if (c.makineId === null) return [];
    const okundu = okumalar.get(c.cihazAdi);
    return [{
      cihazAdi: c.cihazAdi, makineId: c.makineId, cevrimdeParca: c.cevrimdeParca,
      okumaEski: okundu === undefined || simdi.getTime() - okundu > sinirMs,
    }];
  });
}

export interface DogrudanTurSonucu { yazilan: number; bekleyen: number; hatali: number }

// Tur (Risk s2): her turda koşar. Kip Doğrudan değilse imleçler boşaltılır; okuma kapalıysa yazılmaz (d11). Geçişte imleç şimdidir (d8).
// Her makine kendi işleminde (Risk s5): bir makinenin reddi ötekini geri almaz; ret geri alındıktan sonra hatası ayrı işlemde yazılır.
export async function dogrudanTuru(vt: Veritabani, simdi: Date): Promise<DogrudanTurSonucu | null> {
  const makineler = await vt.tx(async (db) => {
    if (await kipOku(db) !== 'dogrudan') {
      if (await s.imlecVarMi(db)) await s.imlecleriBosalt(db);
      return null;
    }
    if (!(await sistemAyariOku(db, OKUMA_AYARI)) && !(await sistemAyariOku(db, LSV2_OKUMA_AYARI))) return null;
    const liste = await dogrudanMakineleri(db, simdi);
    await s.imlecIsaretle(db, liste.map((m) => m.makineId), simdi);
    return liste;
  });
  if (makineler === null) return null;
  const sonuc: DogrudanTurSonucu = { yazilan: 0, bekleyen: 0, hatali: 0 };
  for (const m of makineler) {
    try {
      const r = await vt.tx((db) => makineyiYaz(db, m, simdi));
      if (r === 'yazildi') sonuc.yazilan += 1;
      else if (r === 'bekledi') sonuc.bekleyen += 1;
    } catch (e) {
      // 4672 D5: "hedefi aşan sayım" Durdurur reddi de aşımdır (Sayımı onayla bekler).
      const bekleme: DogrudanBekleme = e instanceof AsimVar || (e instanceof UygulamaHatasi && hedefAsimiReddiMi(e.message)) ? 'asim'
        : e instanceof UygulamaHatasi && e.message === SMARTES_URETIMI ? 'smartes' : 'hata';
      await vt.tx(async (db) => {
        const im = await s.imlecKilitle(db, m.makineId);
        if (im === null) return;
        // Yazıp geri alınan her bekleme (aşım, SmartES reddi, hata) deneme beklemesi alır: her turda yeniden yazılıp geri alınmaz (Risk 2. tur a).
        const deneme = im.deneme + 1;
        await s.imlecBeklet(db, m.makineId, {
          bekleme,
          hata: bekleme === 'hata' ? kirp(e instanceof Error ? e.message : String(e)) : null,
          deneme,
          sonrakiDeneme: new Date(simdi.getTime() + denemeBeklemesiMs(deneme)),
        }, simdi);
      });
      if (bekleme === 'hata') sonuc.hatali += 1;
      else sonuc.bekleyen += 1;
    }
  }
  return sonuc;
}

const kirp = (m: string): string => (m.length > 500 ? `${m.slice(0, 499)}…` : m);

export const BEKLEME_METNI: Record<DogrudanBekleme, string> = {
  'buyuk-fark': 'Tek seferde çok büyük artış: çevrimde parça doğru mu? Doğruysa "Sayımı onayla" ile yazın.',
  asim: 'Adıma girenden fazla sayım: kendiliğinden yazılmadı. Doğruysa "Sayımı onayla" ile yazın.',
  'kisi-yok': 'İşi açan kişi pasif ya da terminal yetkisi yok; sayım yazılmadı.',
  smartes: 'Bu makine SmartES’ten sayılıyor; örnek terminal yazmaz.',
  'okuma-yok': 'Tezgâh okuması güncel değil; sayım bekliyor.',
  'sayac-sifirlandi': 'Sayaç geri gitti; artış ayrılamadı, sayımı Üretim Terminali’nden girin.',
  'baska-makine': 'Bu adıma başka makine de sayım yazdı; fark ayrılamıyor.',
  hata: 'CORE sayımı yazmadı; yeniden denenecek.',
};
// Ekran yalnız tanınan bekleme adını alır.
export const beklemeMi = (b: string | null): b is DogrudanBekleme => b !== null && (DOGRUDAN_BEKLEMELERI as readonly string[]).includes(b);
