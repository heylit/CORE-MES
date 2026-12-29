import type { MalzemeBelgeEkleGovdesi, MalzemeBelgeleriCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import type { GeometriModelListeCevabi } from '#paylasilan/sozlesme/geometri.ts';
import type { MalzemeAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import type {
  KatalogAyarlariCevabi, KatalogKartiKaydetCevabi, KatalogKartiKaydetGovdesi, KatalogKartlariCevabi, KatalogOnayaGonderCevabi, KatalogOnayaGonderGovdesi, KatalogSablonlariCevabi,
  LogoDurumuCevabi, LogoGecisCevabi, LogoGecisKartiCevabi, LogodanAlCevabi, LogodanAlGovdesi, OlcuBirimleriCevabi,
} from '#paylasilan/sozlesme/malzemeler.ts';
import type { Ornek, OrnekIstegi, OrnekKur } from '../../ortak/gosterim/ornek.ts';

// Malzeme açma gösterimlerinin örnek kataloğu: üç aktif kart, Logo'da bir kart. Kaydedilen kart katalogda ve onayda görünür.
type Satir = KatalogKartlariCevabi['satirlar'][number];
type Kayit = Record<string, unknown>;

const PLANLAMACI: Ornek['kisi'] = {
  id: 3, ad: 'Örnek Planlamacı', roller: ['planlama_proje'],
  islemler: ['malzemeler.yaz', 'belge-merkezi.yaz', 'belge-merkezi.yayinla', 'sayfa.malzemeler', 'sayfa.cizimler', 'sayfa.stok', 'sayfa.profil', 'sayfa.bildirim-merkezi'],
};
const ONAYLAYAN: Ornek['kisi'] = { ...PLANLAMACI, id: 2, ad: 'Örnek Müdür', roller: ['kalite_muduru'], islemler: [...PLANLAMACI.islemler, 'malzemeler.onayla'] };
const DAKIKA_MS = 60_000;
const an = (dakika = 0): string => new Date(Date.now() + dakika * DAKIKA_MS).toISOString();
const gonderen = { by: PLANLAMACI.id, byAd: PLANLAMACI.ad, t: Date.now() - 30 * DAKIKA_MS };

const kart = (id: string, tur: string, kod: string, ad: string, durum: string, ek: Kayit = {}): Kayit => ({
  id, tur, g: { ad }, bom: [], ops: [], fam: null, cls: null, grade: null, custom: { ad: '', kod: '', std: '', eq: '', p: {} }, stds: [], form: null, dims: {}, tol: '', opts: {}, ov: {}, extra: [],
  com: { kod, ad, std: '', ted: '', birim: 'adet', sertifika: [], not: '' }, kodManual: false, adManual: false, onay: { durum, ...(durum === 'onayda' ? { talep: gonderen } : {}) }, ...ek,
});
const CUBUK = { g: {}, fam: 'metal', cls: 'paslanmaz', grade: '1.4301', form: 'cubuk', dims: { d: 40, l: 3000 } };

// Logo'da duran, CORE'da olmayan kart.
const LOGO = { logoKayitNo: 910001, kod: 'ORN-LG-100', ad: 'ORN mil Logo' };
const LOGO_KIMLIGI = `logo-${String(LOGO.logoKayitNo)}`;

const AYAR: KatalogAyarlariCevabi = {
  surumler: { malzeme: null, operasyonlar: null, genel: null }, malzeme: null, operasyonlar: null, genel: null, dortGoz: true, rol: 'talep', ayarYazabilir: false,
  operasyonTipleri: [{ kod: 'TRN', ad: 'Torna (CNC)', grup: 'TLS', grupAdi: 'Talaşlı imalat', aktif: true }],
};

const SABIT: Readonly<Record<string, unknown>> = {
  '/malzeme-katalogu-sablonlari': { sablonlar: [], surumler: {}, kaldirabilir: [] } satisfies KatalogSablonlariCevabi,
  '/malzeme-birimleri': { birimler: ['adet', 'kg', 'm'].map((kod) => ({ kod, aktif: true })) } satisfies OlcuBirimleriCevabi,
  '/stok/malzeme-kart-bilgileri': { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 500 },
  '/bildirimler/ortada': { satirlar: [] },
};

// Eklenen dosyanın kendi özeti dönmez: boş örnek dosyadan küçük resim üretmeye kalkıp uyarı vermesin.
const OZET = '0'.repeat(64);

const katalog = (kisi: Ornek['kisi'], acilis: { ekler?: readonly Kayit[]; logoAcik?: boolean } = {}): Ornek => {
  let no = 0;
  const satir = (kayit: Kayit): Satir => {
    no += 1;
    return { kimlik: String(kayit['id']), no, kayit, surum: 1, iz: { acan: { ad: PLANLAMACI.ad, zaman: an(-30) }, duzenleyen: null }, onaylar: [] };
  };
  const satirlar: Satir[] = [
    kart('orn-flans', 'mamul', 'MM-ORN-00001', 'ORN kapak', 'aktif'),
    kart('orn-cubuk', 'hammadde', 'HM-PAS-00001', '1.4301 yuvarlak çubuk Ø40×3000 mm', 'aktif', CUBUK),
    kart('orn-eldiven', 'sarf', 'SF-ORN-00001', 'ORN iş eldiveni', 'aktif'),
    ...(acilis.ekler ?? []),
  ].map(satir);
  const bul = (kimlik: string) => satirlar.find((s) => s.kimlik === kimlik);
  const belgeler = new Map<number, MalzemeBelgeleriCevabi['belgeler']>();

  const yazilan = (kimlik: string, kayit: Kayit): Satir => {
    const eski = bul(kimlik);
    if (eski === undefined) {
      satirlar.push(satir({ ...kayit, id: kimlik }));
      return satirlar.at(-1)!;
    }
    eski.kayit = kayit;
    eski.surum += 1;
    return eski;
  };
  const kod = (s: Satir): string => String((s.kayit?.['com'] as Kayit | undefined)?.['kod'] ?? '');

  function onayaGonder(govde: KatalogOnayaGonderGovdesi): KatalogOnayaGonderCevabi {
    return {
      kartlar: govde.kartlar.map(({ kimlik }) => {
        const s = bul(kimlik);
        if (s !== undefined) yazilan(kimlik, { ...s.kayit, onay: { durum: 'onayda', talep: { ...gonderen, t: Date.now() } } });
        return { kimlik, stok_kodu: s === undefined ? null : kod(s), gonderildi: s !== undefined, neden: null };
      }),
    };
  }

  const belgeCevabi = (malzemeNo: number): MalzemeBelgeleriCevabi => {
    const g = satirlar.find((s) => s.no === malzemeNo)?.kayit?.['g'] as Kayit | undefined;
    return { belgeler: belgeler.get(malzemeNo) ?? [], oneriler: [], kucukResim: null, kartRevizyon: typeof g?.['rev'] === 'string' ? g['rev'] : null, kartResimNo: typeof g?.['resim'] === 'string' ? g['resim'] : null };
  };
  function belgeEkle(malzemeNo: number, b: MalzemeBelgeEkleGovdesi): MalzemeBelgeleriCevabi {
    const onceki = belgeler.get(malzemeNo) ?? [];
    const id = onceki.length + 1;
    belgeler.set(malzemeNo, [...onceki, {
      id, ad: b.ad, tur: b.tur, resimNo: b.resimNo ?? null, surum: 1, kapak: false,
      revizyonlar: [{
        id, sira: 1, harf: b.antetRev ?? 'A', durum: 'yayinda', ozet: OZET, dosyaAdi: b.dosyaAdi, dosyaTuru: b.tur === 'teknik-resim' ? 'pdf' : 'step', boyut: 200, not: null, yukleyenAd: kisi.ad, yuklendi: an(),
        yayinlayanAd: kisi.ad, yayinlandi: an(), onizlemeKareSayisi: 0, antetRev: b.antetRev ?? null, revKodu: b.antetRev ?? 'A',
      }],
    }]);
    return belgeCevabi(malzemeNo);
  }

  function logoGecisi(): LogoGecisCevabi {
    const alinan = bul(LOGO_KIMLIGI);
    const sayi = Number(alinan !== undefined);
    return {
      baglanti: true, okuma: { acik: false, suruyor: false, okunan: null, sonTamam: null },
      sayilar: { toplam: 1, stoklu: 0, yeni: 1 - sayi, bagsiz: 0, bagli: sayi, kodCakismasi: 0, kullanimDisi: 0, kullanilan: null, kararBekleyen: 1 - sayi },
      suzgec: 'stoklu', kullanim: false, canliArama: true, uyan: 1, logoyaGonderim: { acik: false, neden: null }, sayfa: 0, sonrakiSayfa: null,
      kartlar: [{
        ...LOGO, birimSeti: 'ADET', kartTuru: '12', aktif: true, stok: null, sonHareket: null, kullanimNedenleri: null, koduUyar: false, topluBaglanir: false, topluAlinir: false, farklar: [],
        logoyaGonder: { gonderilebilir: false, durum: null, hata: null }, durum: alinan === undefined ? 'yeni' : 'bagli', kararNedeni: alinan === undefined ? 'kod-eslenecek' : null,
        tmi: alinan === undefined ? null : { kimlik: LOGO_KIMLIGI, stokKodu: kod(alinan), ad: LOGO.ad, birim: 'adet', onayDurumu: 'taslak', surum: alinan.surum, logoKayitli: true },
      }],
    };
  }

  const stokKarti = (malzemeNo: number): MalzemeAyrintiCevabi | undefined => {
    const s = satirlar.find((x) => x.no === malzemeNo);
    return s === undefined ? undefined : {
      satir: {
        malzemeId: malzemeNo, ad: 'ORN mil', stokKodu: kod(s), tur: 'mamul', birim: 'adet', toplam: '0', serbest: '0', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'tanimsiz', konumSayisi: 0, konumlar: [],
        kategoriAdi: null, kartDurumu: 'onayda', varsayilanKonum: null, sonHareket: null,
      },
      bakiyeler: [], statuKirilimi: [], tanimliStatuler: [], rezerveler: [], bekleyenler: [], sonHareketler: [], ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null },
    };
  };

  function oku(yol: string, arama: URLSearchParams): unknown {
    const no = Number(/^\/(?:cizimler|stok)\/malzemeler\/(\d+)/.exec(yol)?.[1]);
    if (yol === '/malzeme-katalogu-kartlari') return { satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 200, an: an() } satisfies KatalogKartlariCevabi;
    if (yol === '/malzeme-katalogu-ayarlari') return { ...AYAR, rol: kisi.islemler.includes('malzemeler.onayla') ? 'yonetici' : 'talep' } satisfies KatalogAyarlariCevabi;
    if (yol.startsWith('/cizimler/malzemeler/')) return belgeCevabi(no);
    if (yol.startsWith('/stok/malzemeler/')) return stokKarti(no);
    if (yol === '/cizimler/kucuk-resimler') return { resimler: [] };
    if (yol === '/geometri/modeller') return { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 20 } satisfies GeometriModelListeCevabi;
    if (yol === '/logo/belge-durumlari') return { durumlar: [] };
    if (yol === '/stok/malzeme-miktarlari') {
      return { satirlar: (arama.get('idler') ?? '').split(',').map((x) => ({ malzemeId: Number(x), birim: 'adet', kullanilabilir: '0', statuler: [], elde: { toplam: '0', serbest: '0', ayrilan: '0', gruplar: [] } })) };
    }
    if (yol === '/logo-gecisi/malzeme-arama-durumu') return { acik: acilis.logoAcik === true, neden: acilis.logoAcik === true ? null : 'Logo araması kapalı' };
    if (yol === '/logo-gecisi/malzeme-ara') return { durum: 'tamam', ileti: null, kartlar: LOGO.kod.includes((arama.get('q') ?? '').toUpperCase()) ? [LOGO] : [] };
    if (yol === '/logo/hizmet-ara') return { durum: 'tamam', ileti: null, kartlar: [] };
    if (yol === '/malzeme-logo-gecisi') return logoGecisi();
    if (yol === '/malzeme-logo-durumu') return { kartlar: [], karsiliklar: [], kartTuruSecenekleri: [{ kod: '12', ad: 'Mamul' }], karsilikYazabilir: false } satisfies LogoDurumuCevabi;
    if (yol.startsWith('/malzeme-logo-gecisi/kart/')) return { logoyaGonderim: { acik: false, neden: null }, satir: null } satisfies LogoGecisKartiCevabi;
    return SABIT[yol];
  }

  function komut(yol: string, govde: unknown): unknown {
    const kimlik = /^\/malzeme-katalogu-kartlari\/([^/]+)\/kaydet$/.exec(yol)?.[1];
    if (kimlik !== undefined) {
      const s = yazilan(kimlik, (govde as KatalogKartiKaydetGovdesi).kayit);
      return { id: kimlik, stok_kodu: kod(s), surum: s.surum } satisfies KatalogKartiKaydetCevabi;
    }
    if (yol === '/malzeme-katalogu-kartlari/onaya-gonder') return onayaGonder(govde as KatalogOnayaGonderGovdesi);
    if (yol === '/dosyalar/eksikler') return { eksikler: (govde as { ozetler: string[] }).ozetler };
    if (/^\/dosyalar\/[^/]+\/parca$/.test(yol)) return { tamam: true };
    const belgeli = Number(/^\/cizimler\/malzemeler\/(\d+)\/belge-ekle$/.exec(yol)?.[1]);
    if (!Number.isNaN(belgeli)) return belgeEkle(belgeli, govde as MalzemeBelgeEkleGovdesi);
    if (yol === '/logo-gecisi/malzeme-ekle') return { eklenen: 1 };
    if (yol === `/malzeme-logo-kartlari/${String(LOGO.logoKayitNo)}/al`) {
      const { tur, birim } = govde as LogodanAlGovdesi;
      const s = yazilan(LOGO_KIMLIGI, logoTaslagi(tur, birim));
      return { id: LOGO_KIMLIGI, stok_kodu: kod(s), eslendi: true } satisfies LogodanAlCevabi;
    }
    return undefined;
  }

  return { kisi, cevapla: ({ yontem, yol, arama, govde }: OrnekIstegi) => (yontem === 'GET' ? oku(yol, arama) : komut(yol, govde)) };
};

// Logo'dan alınan taslakta yalnız ad, kod ve birim vardır.
const logoTaslagi = (tur: string, birim: string): Kayit => ({
  id: LOGO_KIMLIGI, tur, com: { ad: LOGO.ad, kod: 'MM-GEN-00001', birim, eskiKod: LOGO.kod }, onay: { durum: 'taslak' },
});

const BEKLEYEN = kart('orn-bekleyen', 'mamul', 'MM-ORM-00001', 'ORN mil', 'onayda', { g: { ad: 'ORN mil', resim: 'ORN-R-100', rev: 'B', musteri: 'ORN-M-7' } });

export const ornekler: Readonly<Record<string, OrnekKur>> = {
  'mamul-karti-acma': () => katalog(PLANLAMACI),
  'hammadde-karti-acma': () => katalog(PLANLAMACI),
  'toplu-malzeme-acma': () => katalog(PLANLAMACI),
  'logodan-alip-doldurma': (bolum) => katalog(PLANLAMACI, { logoAcik: true, ekler: bolum > 0 ? [logoTaslagi('mamul', 'adet')] : [] }),
  'malzeme-karti-onaylama': () => katalog(ONAYLAYAN, { ekler: [BEKLEYEN] }),
};
