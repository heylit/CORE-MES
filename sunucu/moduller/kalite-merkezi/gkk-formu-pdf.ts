import type { Db } from '#cekirdek/db.ts';
import type { IkiliCevap } from '#cekirdek/uc.ts';
import { gkkFormuKagidi, type GkkFormGirdisi } from '#paylasilan/gkk-formu.ts';
import { gkkIskeleti, gkkSablonlari, varsayilanGkkSablonu } from '#paylasilan/gkk-sablonlari.ts';
import type { BelgeLogosu } from '#paylasilan/pdf/belge-pdf.ts';
import { formYaziTipleri } from '#paylasilan/pdf/yazi-tipleri-oku.ts';
import { satinAlmaFormPdf, type FormBandi } from '#paylasilan/satin-alma-form-pdf.ts';
import type { KmGirisCevabi, KmGirisKarari } from '#paylasilan/sozlesme/kalite-merkezi.ts';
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

const KARAR_ADI: Record<KmGirisKarari, string> = { kabul: 'Kabul', sartli_kabul: 'Şartlı kabul', red: 'Ret' };

export async function gkkFormuGirdisi(db: Db, c: KmGirisCevabi, bos: boolean): Promise<GkkFormGirdisi> {
  const { kayit: k, ayrinti: a } = c;
  const kontrol = bos ? null : a.kontrol;
  const sablonlar = gkkSablonlari(await sorgular.sablonKayitlari(db));
  const sablon = (kontrol ? sablonlar.find((s) => s.kod === kontrol.sablon.kod) : undefined) ?? varsayilanGkkSablonu(sablonlar, k.gkkTuru);
  const iskelet = sablon ? gkkIskeleti(sablon.dsl) : [];
  const birim = k.birim ?? '';
  const verildi = !bos && k.gkkZaman !== null;
  return {
    gkkNo: bos ? null : k.gkkNo, malKabulNo: k.malKabulNo, malKabulTarihi: k.zaman,
    sablon: kontrol?.sablon ?? { kod: sablon?.kod ?? '', rev: sablon?.rev ?? '', ad: sablon?.ad ?? '' },
    malzeme: { kod: k.malzemeKod ?? '', ad: k.malzemeAd ?? '', tur: a.kartTuru, miktar: `${k.miktar} ${birim}`.trim(), lot: k.partiEtiketi, tedarikci: k.tedarikciAdi, siparisNo: k.siparisNo },
    lot: { dokumNo: a.dokumNo, tedarikciPartiNo: a.tedarikciPartiNo, sertifikaNo: a.sertifikaNo, sertifikaVar: k.sertifikaVar, istenenSertifikalar: a.istenenSertifikalar },
    talep: a.talep ? { talepNo: a.talep.talepNo, talepEden: a.talep.talepEden, kalem: a.talep.kalemAd, ozellik: a.talep.kalemOzellik, aciklama: a.talep.kalemAciklama, kabulSiniri: a.talep.kabulSiniri } : null,
    kart: a.kart ?? [], olculer: a.olculer, islemler: a.islemler,
    bolumler: iskelet.map((b) => ({ baslik: b.baslik, maddeler: b.liste, alanlar: b.alanlar.map((x) => x.etiket) })),
    kontrol,
    olcu: sablon?.gkk.olcu ?? false, islem: sablon?.gkk.islem ?? false, seri: sablon?.gkk.seri ?? false,
    sonuc: verildi ? { kabul: k.kabulMiktar, hatali: k.hataliMiktar, birim, karar: k.karar === null ? null : k.iadeKarari?.ozet ?? KARAR_ADI[k.karar], ncrNo: k.ncrNo, not: k.not } : null,
    imza: verildi
      ? { gkkKisi: k.gkkKisiAd, gkkZaman: k.gkkZaman, kararKisi: k.kararKisiAd, kararZaman: k.kararZaman }
      : { gkkKisi: null, gkkZaman: null, kararKisi: null, kararZaman: null },
  };
}

// Dosya adında yalnız GKK no (yoksa mal kabul no) vardır: malzeme ve tedarikçi adı girmez (Test plan D4).
export const gkkFormuDosyaAdi = (k: { gkkNo: string | null; malKabulNo: string }, bos: boolean): string =>
  bos || k.gkkNo === null ? `GKK-bos-${k.malKabulNo}.pdf` : `${k.gkkNo}.pdf`;

export async function gkkFormuPdf(db: Db, c: KmGirisCevabi, bos: boolean): Promise<Buffer> {
  const kagit = gkkFormuKagidi(await gkkFormuGirdisi(db, c, bos), await formBandi(db, 'gkk-formu'), await formLogosu(db));
  return Buffer.from(await satinAlmaFormPdf(kagit, await formYaziTipleri()));
}

export async function gkkFormuDosyasi(db: Db, id: number, bosIstendi: boolean): Promise<IkiliCevap> {
  const c = await girisKaydiOku(db, id);
  const bos = bosIstendi || c.kayit.gkkNo === null;
  const pdf = await gkkFormuPdf(db, c, bos);
  return { tur: 'application/pdf', ad: gkkFormuDosyaAdi(c.kayit, bos), boyut: pdf.length, akis: async function* () { yield pdf; } };
}
