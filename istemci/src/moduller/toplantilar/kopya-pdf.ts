import { PDFDocument, degrees } from 'pdf-lib';
import type { Toplanti, ToplantiCizimi, ToplantiIsaretiKaydi, ToplantiRaptiye3B } from '#paylasilan/sozlesme/toplantilar.ts';
import { tesisSaati } from '#paylasilan/tesis-zamani.ts';
import { ISARET_TURU_ADI } from '../../ortak/cizim/isaret/isaret.ts';
import { isaretleriCiz } from '../../ortak/cizim/isaret/katman.ts';
import { gorunumOlcusu, pdfNoktasi, type SayfaKutusu } from '../../ortak/cizim/isaret/sayfa.ts';
import type { BelgeModeli } from '../../ortak/pdf/index.ts';

// 4129-5 (TOP-34): yapılmış toplantının işaretli çizim kopyası. PDF çizimde özgün sayfaların üstüne işaret katmanı resim olarak
// konur (ekrandaki çizimin aynısı; Türkçe yazı da resimde çizilir) ve sona not listesi eklenir. 3B modelde dosya kopyalanmaz
// (kurgu: büyük dosya Çizim Merkezi'nde kalır); kopya raptiye not listesidir.

export class KopyaHatasi extends Error {}

// Katman resmi görünüm noktasından 2 kat çizilir; çok büyük sayfada (A0 ve üstü) kenar bu sınırı geçmez.
const KATMAN_OLCEGI = 2;
const KATMAN_EN_BUYUK = 8000;

// Görünüm (sol üst başlangıçlı, dönmesi uygulanmış) resmin PDF sayfasındaki yeri: resmin sol alt köşesi ve görünümün x ekseninin
// PDF'teki açısı. pdf-lib resmi sol alt köşesi çevresinde saat yönünün tersine döndürür.
export function katmanYerlesimi(s: SayfaKutusu): { x: number; y: number; en: number; boy: number; donme: number } {
  const { en, boy } = gorunumOlcusu(s);
  const [x, y] = pdfNoktasi(s, 0, boy);
  const [x1, y1] = pdfNoktasi(s, 1, boy);
  const donme = Math.round((Math.atan2(y1 - y, x1 - x) * 180) / Math.PI);
  return { x, y, en, boy, donme: ((donme % 360) + 360) % 360 };
}

// PDF işaretlerinde raptiye sayfa başına numaralanır (ekrandaki not tablosunun ve katmanın sırası).
function isaretEtiketleri(liste: readonly ToplantiIsaretiKaydi[]): Map<number, string> {
  const sayac = new Map<number, number>(), ad = new Map<number, string>();
  for (const i of liste) {
    if (i.isaret.tur === 'raptiye') {
      const n = (sayac.get(i.sayfa) ?? 0) + 1;
      sayac.set(i.sayfa, n); ad.set(i.id, `${ISARET_TURU_ADI.raptiye} ${String(n)}`);
    } else ad.set(i.id, ISARET_TURU_ADI[i.isaret.tur]);
  }
  return ad;
}

const maddeMetni = (t: Pick<Toplanti, 'gundemMaddeleri'>, sira: number | null): string =>
  (sira === null ? 'Genel' : `${String(sira)}. ${t.gundemMaddeleri.find((g) => g.sira === sira)?.metin ?? ''}`.trim());

export function notListesiModeli(
  t: Pick<Toplanti, 'baslik' | 'baslangic' | 'gundemMaddeleri'>, c: Pick<ToplantiCizimi, 'ad' | 'revKodu' | 'gundemSira' | 'dosyaTuru'>,
  isaretler: readonly ToplantiIsaretiKaydi[], raptiyeler3B: readonly ToplantiRaptiye3B[],
): BelgeModeli {
  const pdf = c.dosyaTuru === 'pdf';
  const bilgiler = [
    { etiket: 'Toplantı', deger: t.baslik },
    { etiket: 'Tarih', deger: tesisSaati(new Date(t.baslangic)) },
    { etiket: 'Gündem', deger: maddeMetni(t, c.gundemSira) },
    { etiket: 'Çizim', deger: `${c.ad}${c.revKodu === null ? '' : ` Rev ${c.revKodu}`}` },
  ];
  const ad = isaretEtiketleri(isaretler);
  const tablo = pdf
    ? {
      tur: 'tablo' as const,
      sutunlar: [{ baslik: 'İşaret', oran: 1.2 }, { baslik: 'Sayfa', oran: 0.6, hiza: 'sag' as const }, { baslik: 'Not', oran: 4 }, { baslik: 'Yazan', oran: 1.6 }],
      satirlar: isaretler.map((i) => [ad.get(i.id) ?? '', String(i.sayfa), i.not ?? '', i.yazan.ad]),
    }
    : {
      tur: 'tablo' as const,
      sutunlar: [{ baslik: 'İşaret', oran: 1.2 }, { baslik: 'Not', oran: 4 }, { baslik: 'Yazan', oran: 1.6 }],
      satirlar: raptiyeler3B.map((r, k) => [`3B raptiye ${String(k + 1)}`, r.not ?? '', r.yazan.ad]),
    };
  const bos = tablo.satirlar.length === 0;
  return {
    baslik: `${c.ad} işaret notları`,
    altBaslik: pdf ? 'Toplantıda konuşulan revizyon; işaretler önceki sayfalardadır.' : '3B model dosyası kopyalanmaz; model Çizim Merkezi\'nde açılır.',
    bilgiler,
    bolumler: [{ tur: 'baslik', metin: 'İşaret notları' }, bos ? { tur: 'paragraf', metin: 'Bu çizimde işaret yok.' } : tablo],
    altBilgi: 'Toplantı kapanışında sistemce yazıldı; değişmez.',
  };
}

async function katmanPng(s: SayfaKutusu, liste: readonly ToplantiIsaretiKaydi[]): Promise<Uint8Array> {
  const { en, boy } = gorunumOlcusu(s);
  const olcek = Math.min(KATMAN_OLCEGI, KATMAN_EN_BUYUK / Math.max(en, boy));
  const tuval = document.createElement('canvas');
  tuval.width = Math.max(1, Math.round(en * olcek)); tuval.height = Math.max(1, Math.round(boy * olcek));
  const c = tuval.getContext('2d');
  if (c === null) throw new KopyaHatasi('Tarayıcı işaret katmanını çizemedi.');
  isaretleriCiz(c, olcek, liste.map((i) => i.isaret), null);
  const blob = await new Promise<Blob | null>((cozul) => { tuval.toBlob(cozul, 'image/png'); });
  if (blob === null) throw new KopyaHatasi('Tarayıcı işaret katmanını çizemedi.');
  return new Uint8Array(await blob.arrayBuffer());
}

export async function isaretliPdf(kaynak: Uint8Array, isaretler: readonly ToplantiIsaretiKaydi[], notlar: Uint8Array): Promise<Uint8Array> {
  let belge: PDFDocument;
  try {
    belge = await PDFDocument.load(kaynak, { updateMetadata: false });
  } catch (e) {
    throw new KopyaHatasi(e instanceof Error && e.name === 'EncryptedPDFError' ? 'Şifreli PDF\'e işaret yazılamaz.' : 'Çizim PDF\'i okunamadı.');
  }
  for (const [k, sayfa] of belge.getPages().entries()) {
    const liste = isaretler.filter((i) => i.sayfa === k + 1);
    if (liste.length === 0) continue;
    const kutu = sayfa.getCropBox();
    const s: SayfaKutusu = { kutu: [kutu.x, kutu.y, kutu.x + kutu.width, kutu.y + kutu.height], donme: sayfa.getRotation().angle };
    const resim = await belge.embedPng(await katmanPng(s, liste));
    const y = katmanYerlesimi(s);
    sayfa.drawImage(resim, { x: y.x, y: y.y, width: y.en, height: y.boy, rotate: degrees(y.donme) });
  }
  const ek = await PDFDocument.load(notlar);
  for (const s of await belge.copyPages(ek, ek.getPageIndices())) belge.addPage(s);
  return belge.save({ useObjectStreams: false });
}
