import type { Db } from '#cekirdek/db.ts';
import type { BekleyenAlisFaturalariCevabi, FaturaEslesmeCevabi, FATURA_ESLESME_DURUMLARI, FATURA_ESLESME_TURLERI } from '#paylasilan/sozlesme/logo.ts';
import { FATURA_ESLESME_DURUMLARI as DURUMLAR } from '#paylasilan/sozlesme/logo.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { logoEslesmeBelgeleri, numarasizAlisBelgeleri } from '../finans/disari.ts';
import { firmaLogoKodlari, logoCarisiOlanFirmalar } from '../musteri-tedarikci/disari.ts';
import { faturaCariBaslangicGunu } from './fatura-cari-sozlesmesi.ts';
import { bekleyenAlisFaturalari, faturaEslesmeleri, numarasizBelgeleriBul } from './kurallar.ts';
import * as s from './sorgular.ts';

export interface FaturaEslesmeIstegi {
  sayfa: number;
  sayfaBoyu?: number | undefined;
  gun: number;
  durum?: (typeof FATURA_ESLESME_DURUMLARI)[number] | undefined;
  tur?: (typeof FATURA_ESLESME_TURLERI)[number] | undefined;
  ara?: string | undefined;
}

// Satış gelir, alış gider; iade ters yönde yazılır (finans iadeHatasi): gelir + iade alış iadesi, gider + iade satış iadesi.
const faturaTuru = (x: { yon: 'gelir' | 'gider'; iade: boolean }): (typeof FATURA_ESLESME_TURLERI)[number] => {
  if (x.yon === 'gelir') return x.iade ? 'alis-iade' : 'satis';
  return x.iade ? 'satis-iade' : 'alis';
};

// 3675 D2: Logo fatura aynası ile finans faturalarının karşılaştırması. Yalnız okunur: ne Logo'ya ne de finans belgesine bir şey yazılır; eşleşme
// kaydedilmez, her istekte bellekte hesaplanır. Pencere, aynanın okuduğu başlangıçtan (son 12 ayın başı) önceye inmez: ayna dışındaki faturalar
// "Logo'da yok" diye yalancı fark vermesin. Yetki çağıranın ucundadır (finans rakamı: finans.oku).
async function eslesmeyiOku(db: Db, simdi: Date, gun: number) {
  const aynaBaslangici = faturaCariBaslangicGunu(simdi);
  const istenen = new Date(simdi.getTime() - gun * 86_400_000).toISOString().slice(0, 10);
  const baslangic = istenen > aynaBaslangici ? istenen : aynaBaslangici;
  const logo = await s.faturaAynaSatirlari(db, baslangic);
  const belgeler = await logoEslesmeBelgeleri(db, baslangic);
  const firmalar = await firmaLogoKodlari(db, belgeler.flatMap((b) => (b.firmaId === null ? [] : [b.firmaId])));
  const finans = belgeler.map((b) => ({
    belgeId: b.id, yon: b.yon, tur: b.tur, belgeNo: b.belgeNo, tarih: b.belgeTarihi, cariKodu: b.firmaId === null ? null : firmalar.get(b.firmaId)?.logoKodu ?? null,
    paraBirimi: b.paraBirimi, tutar: b.tutar, kdvTutari: b.kdvTutari, durum: b.durum,
  }));
  return { baslangic, belgeler, firmalar, finans, eslesmeler: faturaEslesmeleri(logo, finans) };
}
const okumaAcikMi = async (db: Db): Promise<boolean> =>
  (await sistemAyariOku(db, 'logo.baglanti')) === true && (await sistemAyariOku(db, 'logo.fatura-listesi-okumasi')) === true;

// 4947 LOG-3 a: finansa girilmemiş alış faturaları, aynanın bütün penceresinden (son 12 ay): ekranın dönem seçimi borç kaydını saklamaz. Hiçbir şey
// yazılmaz; okuma kapalıyken eski kopyadan kayıt istenmez.
const BEKLEYEN_GUN = 365;
export async function bekleyenAlisListesi(db: Db, simdi: Date): Promise<BekleyenAlisFaturalariCevabi> {
  if (!await okumaAcikMi(db)) return { satirlar: [], okumaAcik: false };
  const { baslangic, eslesmeler } = await eslesmeyiOku(db, simdi, BEKLEYEN_GUN);
  const bekleyen = bekleyenAlisFaturalari(eslesmeler);
  if (bekleyen.length === 0) return { satirlar: [], okumaAcik: true };
  const firmalar = await logoCarisiOlanFirmalar(db, bekleyen.flatMap((x) => (x.cariKodu === null ? [] : [x.cariKodu])));
  const numarasizlar = await numarasizAlisBelgeleri(db, baslangic);
  const satirlar = bekleyen.map((x) => {
    const firma = x.cariKodu === null ? undefined : firmalar.get(x.cariKodu.trim().toUpperCase());
    const { tarih, net, kdv, toplam, paraBirimi } = x.logo;
    return { faturaNo: x.faturaNo, tarih, cariKodu: x.cariKodu, firmaId: firma?.id ?? null, firmaAdi: firma?.ad ?? null, net, kdv, toplam, paraBirimi };
  });
  const numarasiz = numarasizBelgeleriBul(satirlar, numarasizlar);
  return { satirlar: satirlar.map((s, i) => ({ ...s, numarasizBelgeId: numarasiz[i] ?? null })), okumaAcik: true };
}

export async function faturaEslesmeListesi(db: Db, simdi: Date, q: FaturaEslesmeIstegi): Promise<FaturaEslesmeCevabi> {
  const { baslangic, belgeler, firmalar, finans, eslesmeler } = await eslesmeyiOku(db, simdi, q.gun);
  const baglanamayan = finans.filter((f) => f.cariKodu === null && f.durum !== 'iptal').length;
  const belgeFirmasi = new Map(belgeler.flatMap((b) => {
    const ad = b.firmaId === null ? undefined : firmalar.get(b.firmaId)?.ad;
    return ad === undefined ? [] : [[b.id, ad] as const];
  }));
  const adlar = new Map(belgeler.flatMap((b) => {
    const k = b.firmaId === null ? undefined : firmalar.get(b.firmaId);
    return k?.logoKodu ? [[k.logoKodu.toLocaleUpperCase('tr'), k.ad] as const] : [];
  }));
  // Cari kodu olmayan firmanın belgesinde Logo kodu yoktur: firma adı finans belgesinden gelir.
  const tumu = eslesmeler.map((x) => ({
    ...x, firmaAdi: (x.cariKodu === null ? null : adlar.get(x.cariKodu.toLocaleUpperCase('tr'))) ?? (x.finans === null ? null : belgeFirmasi.get(x.finans.belgeId)) ?? null,
  }));
  // Tür ve arama sayıları da daraltır (sayaçlar listenin neyi gösterebileceğini söyler); durum yalnız listeyi daraltır.
  const aranan = q.ara?.toLocaleLowerCase('tr') ?? '';
  const hepsi = tumu.filter((x) => (q.tur === undefined || faturaTuru(x) === q.tur)
    && (aranan === '' || [x.faturaNo, x.cariKodu ?? '', x.firmaAdi ?? ''].some((m) => m.toLocaleLowerCase('tr').includes(aranan))));
  const secilen = q.durum === undefined ? hepsi : hepsi.filter((x) => x.durum === q.durum);
  const boy = Math.min(q.sayfaBoyu ?? 50, 200);
  const sayfa = Math.max(1, Math.min(q.sayfa, Math.ceil(secilen.length / boy) || 1));
  return {
    satirlar: secilen.slice((sayfa - 1) * boy, sayfa * boy),
    toplam: secilen.length,
    sayfa,
    sayfaBoyu: boy,
    durumlar: DURUMLAR.map((d) => ({ durum: d, sayi: hepsi.filter((x) => x.durum === d).length })),
    baglanamayan,
    baslangic,
    okuma: { acik: await okumaAcikMi(db), sonOkuma: (await s.faturaCariOzeti(db)).son },
  };
}
