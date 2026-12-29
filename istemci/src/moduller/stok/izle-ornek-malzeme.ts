import type {
  IslerCevabi, IstegeLotlarlaGonderGovdesi, KonumAyrintiCevabi, KonumlarCevabi, MalzemeIstegiCevabi, MalzemeOzetiCevabi, SayimCevabi, SayimFarki, SayimFarklariCevabi, SayimGovdesi, Teslim, TeslimCevabi,
  TeslimLotlariCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import type { AdimliEmirCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { Ornek, OrnekIstegi, OrnekKur } from '../../ortak/gosterim/ornek.ts';
import { an, isSatiri, KISI as DEPOCU, MALZEMELER, RAF, SABIT } from './izle-ornek-ortak.ts';

// Malzeme verme ve sayım gösteriminin örnek deposu: rafta 40 çubuk, tornanın 4 adetlik isteği. Gönderilen malzeme teslim alınana kadar
// rafın stoğunda durur, yolda sayılır; sayım farkı onaya gider, stok değişmez.
const KISI: Ornek['kisi'] = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'stok.sayim'] };
const CUBUK = MALZEMELER[0], STOK = 40, ISTENEN = 4, ISTEK = 1, EMIR = 501, DEPO = { id: 3, kod: 'ORN-DEP' };
const LOT = { id: 61, etiket: 'ORN-LOT-61 · ORN-TP-7' };
const TORNA = { id: 11, kod: 'ORN-TORNA', ad: 'Örnek Torna' }, FREZE = { id: 12, kod: 'ORN-FREZE', ad: 'Örnek Freze' };
const ondalik = (n: number): string => `${String(n)}.000`;

const ISTEK_CEVABI: MalzemeIstegiCevabi = {
  istek: {
    id: ISTEK, no: 'MI-000001', kaynakKimligi: 'ornek-istek-1', malzemeId: CUBUK.id, malzemeAd: CUBUK.ad, miktar: ondalik(ISTENEN), karsilanan: null, istasyonId: TORNA.id, istasyonAd: TORNA.ad,
    uretimEmriId: EMIR, aciklama: null, durum: 'acik', acilis: an(0), guncelleme: an(0), kisiAd: 'Örnek Operatör', kapatanKisiAd: null, surum: 1, toplamaId: null, toplamaNo: null, yoldaTeslim: null, yoldaKismi: null,
  },
};
const LOTLAR: TeslimLotlariCevabi = {
  veriYetersiz: false, yeterli: true, mevcut: String(STOK),
  lotlar: [{ bakiyeId: 71, konumId: RAF.konumId, konumKod: RAF.kod, partiId: LOT.id, partiEtiketi: LOT.etiket, miktar: String(STOK), ilkGiris: an(-3), sonKullanma: null, onerilen: String(ISTENEN) }],
};
const OZET: MalzemeOzetiCevabi = { ozet: { id: CUBUK.id, tur: 'hammadde', kod: CUBUK.kod, ad: CUBUK.ad, onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet', gkk: false, sktTakipli: false } };

type IsEmri = AdimliEmirCevabi['emir']['isEmirleri'][number];
const isEmri = (sira: number, ad: string, istasyon: typeof TORNA): IsEmri => ({
  id: EMIR + sira, opNo: sira * 10, sira, tip: { id: sira, ad, kod: `ORN-T${String(sira)}` }, ad, tur: 'rota', ekAciklama: null, fasonFirmasiz: false, kontrolDisi: false, fasonTuru: null, donusKontrolu: null,
  kontrolBeklemeGun: null, gkkKabulAdet: null, karantinaGkk: false, kaynak: { tur: 'makine', ...istasyon }, istasyon, ayarSuresiDk: '20.00', birimSureDk: '3.0000', terminGun: null, beklemeDk: null, beklemeBitisi: null,
  bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, durum: 'bekliyor', baslama: null, bitis: null, saglamAdet: null, bilesenler: [], adaylar: [], planlanan: null, fason: null, eksik: null, girenAsimi: null,
  uretimYeriDegisimi: null, kararBekliyor: 0, sayim: null, dal: null, kismiKatilimOpNo: null, eksikAltParcalar: [], smartesSahibi: false, smartesBagli: false, gecmisGiris: null,
});
const EMIR_CEVABI: AdimliEmirCevabi = {
  emir: {
    id: EMIR, emirNo: 'UE-ORN-501', urun: { id: 951, kod: 'ORN-MIL-20', ad: 'ORN mil' }, adet: 40, oncelik: 3, baslangic: null, teslim: null, durum: 'planli', arsiv: false,
    parti: { ustEmirId: null, bolunmeSira: null, altEmirIdleri: [], birlestigiEmirId: null, birlesmeOpNo: null }, kaynakRotaRevizyonId: null, parcaRevizyonu: null, emirTuru: 'seri', projeId: null, siparisSatiriId: null,
    smartesKaynakli: false, teslimBagli: false, siparisPartiId: null, siparisTakvimId: null, rotaBekliyor: false, ustKayit: false, partiOzeti: null, adimSayisi: 2, tamamAdim: 0, siradaki: null, aciklama: null, acilma: an(-1),
    surum: 1, isEmirleri: [isEmri(1, 'Tornalama', TORNA), isEmri(2, 'Frezeleme', FREZE)], eski: null, hataliDurdu: false, birlesmeBekleyen: [], parcaRevizyonuDurumu: { yeniRevizyon: null, secimGerekli: false },
    kontrolUyarilari: [], besleme: null, altParcaEmirleri: [], dagitilmamisTakvim: null, kilitler: { hepsi: null, teslim: null, oncelik: null, isEmirleri: [] },
  },
};
const KONUM: KonumAyrintiCevabi['konum'] = {
  id: RAF.konumId, kod: RAF.kod, tur: 'raf_gozu', ad: null, depoId: DEPO.id, depoKod: DEPO.kod, rafId: null, bolmeNo: 1, katNo: 1, sonSayim: null, aktif: true, satirSayisi: 1, haritaGozId: 1, haritaAlanId: null, surum: 1,
};
const KONUMLAR: KonumlarCevabi = { satirlar: [{ ...KONUM, yer: 'ORN-DEP A1', ilkMalzemeAd: CUBUK.ad, malzemeSayisi: 1 }], toplam: 1, sayfa: 1, sayfaBoyu: 200 };

export const malzemeVerme: OrnekKur = (bolum) => {
  let yolda = 0;
  const farklar: SayimFarki[] = [];

  function gonder(govde: IstegeLotlarlaGonderGovdesi): TeslimCevabi {
    yolda = govde.parcalar.reduce((t, p) => t + Number(p.miktar), 0);
    const teslim: Teslim = {
      id: 1, no: 'TS-000001', malzemeId: CUBUK.id, malzemeAd: CUBUK.ad, miktar: ondalik(yolda), partiId: LOT.id, statuId: null, kaliteDurumu: 'serbest',
      kaynak: { konumId: RAF.konumId, kod: RAF.kod, ad: null, istasyonId: null }, hedef: { konumId: 41, kod: TORNA.kod, ad: TORNA.ad, istasyonId: TORNA.id }, uretimEmriId: EMIR, istekId: ISTEK, aciklama: null, durum: 'yolda',
      alinan: null, redNedeni: null, gonderenAd: KISI.ad, kapatanAd: null, aliciAd: null, gonderim: an(0), kapanis: null, surum: 1,
    };
    return { teslim };
  }
  if (bolum > 0) gonder({ kaynakKimligi: 'ornek-teslim-1', parcalar: [{ konumId: RAF.konumId, partiId: LOT.id, miktar: String(ISTENEN), okutuldu: false }] });

  // Rafta sayılması beklenen: yola çıkan sayılmaz.
  function say(govde: SayimGovdesi): SayimCevabi {
    const sayilan = Number(govde.satirlar[0]?.sayilanMiktar), beklenen = STOK - yolda;
    if (sayilan === beklenen) return { hareketIdler: [], farkSayisi: 0, onayaGiden: 0 };
    farklar.splice(0, farklar.length, {
      id: 1, konumId: RAF.konumId, konumKod: RAF.kod, depoId: DEPO.id, malzemeId: CUBUK.id, malzemeAd: CUBUK.ad, partiId: LOT.id, partiEtiketi: LOT.etiket, sistemMiktar: ondalik(beklenen), sayilanMiktar: ondalik(sayilan),
      fark: String(sayilan - beklenen), guncelMiktar: ondalik(beklenen), sayanKisiId: KISI.id, sayanAd: KISI.ad, sayimZamani: an(0), durum: 'bekliyor', kararAd: null, kararZamani: null, kararNotu: null, hareketId: null, surum: 1,
      kaynak: 'sayim', neden: null, aciklama: null, dortGozsuz: false, acikEmirNo: null, baskaDurumda: false, statuId: null, kaliteDurumu: 'serbest', yalnizRet: false, ayiranlar: [],
      notlar: yolda > 0 ? [`Gözden ${String(yolda)} parça gönderildi, alınmadı.`] : [],
    });
    return { hareketIdler: [], farkSayisi: 0, onayaGiden: 1 };
  }

  const isler = (): IslerCevabi => {
    const satir = isSatiri(ISTEK, CUBUK, ondalik(ISTENEN), TORNA.ad), emir = { id: EMIR, no: EMIR_CEVABI.emir.emirNo, urun: EMIR_CEVABI.emir.urun?.ad ?? null, opNo: null };
    const yoldaki = { ...satir, anahtar: 'teslim:1', tur: 'teslim' as const, no: 'TS-000001', ozet: `${KISI.ad} gönderdi`, nereden: RAF.kod, aciklama: 'Okutulmadı', durum: 'Yolda', kimden: KISI.ad, eylemler: [{ anahtar: 'incele' as const, kayitId: 1 }] };
    return {
      satirlar: [{ ...(yolda > 0 ? yoldaki : satir), emir }],
      sayilar: { mal_kabul: 0, sevk: 0, transfer: 0, istek: yolda > 0 ? 0 : 1, teslim: yolda > 0 ? 1 : 0, fason: 0, sayim: farklar.length, uyari: 0, uretim: 0, fazla: 0 }, sinirAsan: [], okunamayanlar: [],
    };
  };
  const raf = (): KonumAyrintiCevabi => ({
    konum: KONUM, raf: null, haritaYeri: RAF.kod, zemin: null, pasif: null, sonHareketId: 1,
    bakiyeler: [{
      id: 71, malzemeId: CUBUK.id, malzemeAd: CUBUK.ad, konumId: RAF.konumId, konumKod: RAF.kod, partiId: LOT.id, partiEtiketi: LOT.etiket, miktar: ondalik(STOK), ilkGiris: an(-3), ambalaj: null, statuId: null,
      kaliteDurumu: 'serbest', zemin: null, sonKullanma: null, konumaGelis: an(-3), yolda: ondalik(yolda),
    }],
  });

  function oku(yol: string): unknown {
    switch (yol) {
      case '/stok/isler': return isler();
      case '/stok/menu-sayaclari': return { ...(SABIT[yol] as object), 'is-kutusu': 1 };
      case `/stok/malzeme-istekleri/${String(ISTEK)}`: return ISTEK_CEVABI;
      case `/stok/malzemeler/${String(CUBUK.id)}/teslim-lotlari`: return LOTLAR;
      case `/stok/malzemeler/${String(CUBUK.id)}/ozet`: return OZET;
      case `/adimli-emirler/${String(EMIR)}`: return EMIR_CEVABI;
      case `/stok/uretim-emirleri/${String(EMIR)}/refakat-partileri`: return { partiler: [] };
      case '/stok/konumlar': return KONUMLAR;
      case `/stok/konumlar/${String(RAF.konumId)}`: return raf();
      case '/stok/sayim-farklari': return { farklar, dortGoz: false, esikler: [{ depoId: DEPO.id, depoKod: DEPO.kod, depoAd: 'Örnek depo', esikYuzde: '0.00', surum: 1 }] } satisfies SayimFarklariCevabi;
      case '/stok/statuler': return { statuler: [] };
      default: return SABIT[yol];
    }
  }
  function yaz(yol: string, govde: unknown): unknown {
    if (yol === `/stok/malzeme-istekleri/${String(ISTEK)}/lotlarla-gonder`) return gonder(govde as IstegeLotlarlaGonderGovdesi);
    return yol === '/stok/sayim' ? say(govde as SayimGovdesi) : undefined;
  }

  return { kisi: KISI, cevapla: ({ yontem, yol, govde }: OrnekIstegi) => (yontem === 'GET' ? oku(yol) : yaz(yol, govde)) };
};
