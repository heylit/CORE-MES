import type { Db } from '#cekirdek/db.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { gkkBosFormKagidi, gkkFormuKagidi } from '#paylasilan/gkk-formu.ts';
import { gkkSablonlari, varsayilanGkkSablonu } from '#paylasilan/gkk-sablonlari.ts';
import type { BelgeLogosu } from '#paylasilan/pdf/belge-pdf.ts';
import { formYaziTipleri } from '#paylasilan/pdf/yazi-tipleri-oku.ts';
import { satinAlmaFormPdf, type FormBandi, type IzgaraliKagit } from '#paylasilan/satin-alma-form-pdf.ts';
import type { KmGirisCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { kurumLogosuOku, sistemAyariOku } from '../ayarlar/disari.ts';
import { girisKaydiOku } from './servis.ts';
import * as sorgular from './sorgular.ts';

// 4588: GKK formu PDF'i. Kapanmış ya da GKK'sı verilmiş satırda kayıttaki form işaretli; bekleyen satırda (ya da ?bos=1) türün formu boş
// basılır. GET hiçbir şey yazmaz (Ortak Dosyalar'a yazım GKK ve karar komutlarındadır). Fiyat yoktur: girdi fiyatsız GKK cevabıdır.

const LOGO = /^data:image\/(png|jpeg);base64,(.+)$/;
export async function formLogosu(db: Db): Promise<BelgeLogosu | null> {
  const m = LOGO.exec((await kurumLogosuOku(db)).logo ?? '');
  return m ? { tur: m[1] === 'png' ? 'png' : 'jpg', veri: Buffer.from(m[2] ?? '', 'base64') } : null;
}
const metin = (v: unknown): string => (typeof v === 'string' ? v : '');
export async function formBandi(db: Db, form: 'gkk-formu' | 'hatali-formu' | 'olcum-raporu' | 'fai' | 'uygunluk'): Promise<FormBandi> {
  const oku = async (a: Parameters<typeof sistemAyariOku>[1]) => metin(await sistemAyariOku(db, a));
  return {
    dokNo: await oku(`kalite-merkezi.${form}-dok-no`), revNo: await oku(`kalite-merkezi.${form}-rev-no`), revTarihi: await oku(`kalite-merkezi.${form}-rev-tarihi`),
    gizlilik: await oku(`kalite-merkezi.${form}-gizlilik`), uyari: await oku(`kalite-merkezi.${form}-uyari`),
  };
}

// Dosya adında yalnız GKK no (yoksa mal kabul no) vardır: malzeme ve tedarikçi adı girmez (Test plan D4).
export const gkkFormuDosyaAdi = (k: { gkkNo: string | null; malKabulNo: string }, bos: boolean): string =>
  bos || k.gkkNo === null ? `GKK-bos-${k.malKabulNo}.pdf` : `${k.gkkNo}.pdf`;

const basilan = async (kagit: IzgaraliKagit): Promise<Buffer> => Buffer.from(await satinAlmaFormPdf(kagit, await formYaziTipleri()));
const dosya = (ad: string, pdf: Buffer): IkiliCevap => ({ tur: 'application/pdf', ad, boyut: pdf.length, akis: async function* () { yield pdf; } });
const sablonListesi = async (db: Db) => gkkSablonlari(await sorgular.sablonKayitlari(db));

export async function gkkFormuPdf(db: Db, c: KmGirisCevabi, bos: boolean): Promise<Buffer> {
  const sablon = bos ? varsayilanGkkSablonu(await sablonListesi(db), c.kayit.gkkTuru) : undefined;
  return basilan(gkkFormuKagidi(c, sablon, bos, await formBandi(db, 'gkk-formu'), await formLogosu(db)));
}

// 5677: türün kayıtsız boş formu. Bant ve logo ayardan gelir; hiçbir kayıt okunmaz.
export async function gkkBosFormDosyasi(db: Db, kod: string): Promise<IkiliCevap> {
  const sablon = (await sablonListesi(db)).find((s) => s.kod === kod);
  if (!sablon) throw bulunamadi('Bu kodla giriş kontrol formu yok.');
  return dosya(`${kod}-bos.pdf`, await basilan(gkkBosFormKagidi(sablon, await formBandi(db, 'gkk-formu'), await formLogosu(db))));
}

export async function gkkFormuDosyasi(db: Db, id: number, bosIstendi: boolean): Promise<IkiliCevap> {
  const c = await girisKaydiOku(db, id);
  const bos = bosIstendi || c.kayit.gkkNo === null;
  return dosya(gkkFormuDosyaAdi(c.kayit, bos), await gkkFormuPdf(db, c, bos));
}
