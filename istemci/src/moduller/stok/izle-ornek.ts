import type { AcikSiparisSatiri, IslerCevabi, KonumAyrintiCevabi, KonumlarCevabi, MalKabulGovdesi, MalKabulOzeti, MalzemeAyrintiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { OrnekRet, type Ornek, type OrnekIstegi, type OrnekKur } from '../../ortak/gosterim/ornek.ts';

// Mal kabul gösteriminin örnek deposu: iki açık sipariş, boş bir raf. Kabul edilen miktar siparişin kalanından düşer.
const KISI: Ornek['kisi'] = {
  id: 9, ad: 'Örnek Depocu', roller: ['depo'],
  islemler: ['stok.giris', 'stok.cikis', 'stok.transfer', 'stok.istek', 'etiket-merkezi.oku', 'etiket-merkezi.bas', 'sayfa.stok', 'sayfa.etiket-merkezi', 'sayfa.malzemeler', 'sayfa.profil', 'sayfa.bildirim-merkezi'],
};
const GUN_MS = 86_400_000;
const an = (gun: number): string => new Date(Date.now() + gun * GUN_MS).toISOString();
const gunSonra = (gun: number): string => new Date(Date.now() + gun * GUN_MS).toLocaleDateString('sv-SE');

const CUBUK = 901, LEVHA = 902, ADET = 30, RAF = { konumId: 31, kod: 'ORN-A-01' };
const MALZEMELER = [
  { id: CUBUK, kod: 'ORN-CBK-50', ad: 'ORN çubuk Ø50' },
  { id: LEVHA, kod: 'ORN-LVH-10', ad: 'ORN levha 10 mm' },
] as const;
const SIPARISLER = [
  { id: 101, siparisNo: 'ORN-SIP-101', malzeme: MALZEMELER[0] },
  { id: 102, siparisNo: 'ORN-SIP-102', malzeme: MALZEMELER[1] },
] as const;

const isSatiri = (id: number, malzeme: (typeof MALZEMELER)[number], miktar: string, nereye: string): IslerCevabi['satirlar'][number] => ({
  anahtar: `istek:${String(id)}`, tur: 'istek', no: `MI-00000${String(id)}`, ozet: `${nereye} istiyor`, malzeme: malzeme.ad, miktar, birim: 'adet', nereden: 'Depo', nereye, aciklama: 'Vardiya için malzeme',
  durum: 'Açık', ton: 'bilgi', zaman: an(0), kimden: 'Örnek Operatör', eylemler: [{ anahtar: 'teslim-et', kayitId: id }], etiket: null, proje: null, emir: null, kalite: null, olcu: null, malzemeKod: malzeme.kod,
});
const isler = (acik: readonly AcikSiparisSatiri[]): IslerCevabi => ({
  satirlar: [
    ...acik.map((a): IslerCevabi['satirlar'][number] => ({
      anahtar: `siparis:${String(a.id)}`, tur: 'mal_kabul', no: a.siparisNo, ozet: 'Siparişin malı gelecek', malzeme: a.kalemAdi, miktar: a.kalanMiktar, birim: a.birim, nereden: a.tedarikciAdi, nereye: 'Depo',
      aciklama: `Beklenen teslim ${a.beklenenTeslim ?? ''}.`, durum: 'Bekliyor', ton: 'bilgi', zaman: an(0), kimden: 'Örnek Satınalmacı', eylemler: [{ anahtar: 'kabul-et', kayitId: a.id }], etiket: null, proje: null, emir: null,
      kalite: null, olcu: null, malzemeKod: MALZEMELER.find((m) => m.id === a.malzemeId)?.kod ?? null,
    })),
    isSatiri(1, MALZEMELER[0], '4.000', 'Örnek Torna'), isSatiri(2, MALZEMELER[1], '2.000', 'Örnek Freze'),
  ],
  sayilar: { mal_kabul: acik.length, sevk: 0, transfer: 0, istek: 2, teslim: 0, fason: 0, sayim: 0, uyari: 0, uretim: 0, fazla: 0 }, sinirAsan: [], okunamayanlar: [],
});
const KABUL_ALANI: KonumlarCevabi = {
  satirlar: [{ id: 1, kod: 'KABUL', tur: 'kabul', ad: 'Mal kabul alanı', depoId: 3, depoKod: 'ORN-DEP', rafId: null, bolmeNo: null, katNo: null, sonSayim: null, aktif: true, satirSayisi: 0, haritaGozId: null, haritaAlanId: 6, surum: 1, yer: 'ORN-DEP A1', ilkMalzemeAd: null, malzemeSayisi: 0 }],
  toplam: 1, sayfa: 1, sayfaBoyu: 200,
};
const RAF_AYRINTISI: KonumAyrintiCevabi = {
  konum: { id: RAF.konumId, kod: RAF.kod, tur: 'raf_gozu', ad: null, depoId: 3, depoKod: 'ORN-DEP', rafId: null, bolmeNo: 1, katNo: 1, sonSayim: null, aktif: true, satirSayisi: 0, haritaGozId: 1, haritaAlanId: null, surum: 1 },
  raf: null, bakiyeler: [], haritaYeri: RAF.kod, zemin: null, pasif: null, sonHareketId: 0,
};
const SABIT: Readonly<Record<string, unknown>> = {
  '/stok/sepet': { satirlar: [] },
  '/stok/harita-ozeti': { bolum: 1, goz: 12, alan: 1, eslenmemis: 0, deposuzYer: 0, bagsizKonumlar: [], bolumler: [{ salonId: 1, kod: 'ORN-DEP', gozSayisi: 12, depoKod: 'ORN-DEP' }] },
  '/stok/is-kutusu': { kabuldeBekleyen: 0, eksiBakiye: 0, kritik: 0, sayimBekleyen: 0, logoFarki: 0, logoHatasi: 0, fasondaEksik: 0, fasonEksikGonderimi: 0, teslimBekleyenIstek: 2, depoyaGelenTeslim: 0, defterFarki: null },
  '/stok/menu-sayaclari': { 'is-kutusu': 4, 'uretim-emri-isleri': null, malzemeler: null, depo: null, 'uretim-lotlari': null },
  '/stok/teslim-kutusu/sayac': { gelen: 0 },
  '/stok/fason-siparis-bekleyenler': { satirlar: [] },
  '/stok/konumlar': KABUL_ALANI,
  [`/stok/konumlar/${String(RAF.konumId)}`]: RAF_AYRINTISI,
  '/stok/mal-kabuller': { satirlar: [], toplam: 0, sayfa: 1, sayfaBoyu: 20 },
  '/cizimler/kucuk-resimler': { resimler: [] },
  '/satin-alma-menu-sayaclari': { 'dis-operasyonlar': null, talepler: null, onaylar: null, malzemeler: null, tedarikciler: null, raporlar: null, ayarlar: null },
  '/profil/mini-pano': { kapali: [], acilistaOner: false, surum: 0 },
  '/bildirimler/ortada': { satirlar: [] },
};

const malKabul: OrnekKur = () => {
  const alinan = new Map<number, number>();
  let taslak: { govde: unknown; surum: number; guncellendi: string } | null = null;
  let belgeNo = 0;

  const acikSatirlar = (): AcikSiparisSatiri[] => SIPARISLER.map((s) => ({
    id: s.id, siparisNo: s.siparisNo, talepNo: `ORN-TLP-${String(s.id)}`, tedarikciAdi: 'Örnek Tedarikçi', malzemeId: s.malzeme.id, malzemeTur: 'hammadde' as const, kalemAdi: s.malzeme.ad,
    miktar: `${String(ADET)}.000`, kalanMiktar: `${String(Math.max(0, ADET - (alinan.get(s.id) ?? 0)))}.000`, birim: 'adet', beklenenTeslim: gunSonra(0), stokBirimi: 'adet',
    donusum: { siparisKatsayisi: '1', kgBasina: null, parcaKg: null }, uretimEmriId: null, emirNo: null, projeId: null, projeAdi: null, isEmriId: null, parcaRevizyonu: null, yururlukRevizyonu: null, revizyonUyusmuyor: null, uygulananMalzeme: null,
  })).filter((s) => Number(s.kalanMiktar) > 0);

  const kartAyrintisi = (m: (typeof MALZEMELER)[number]): MalzemeAyrintiCevabi => ({
    satir: {
      malzemeId: m.id, ad: m.ad, stokKodu: m.kod, tur: 'hammadde', birim: 'adet', toplam: '0', serbest: '0', statude: '0', rezerve: '0', kritikSeviye: null, durum: 'tanimsiz', konumSayisi: 0, konumlar: [],
      kategoriAdi: null, kartDurumu: 'aktif', varsayilanKonum: null, sonHareket: null,
    },
    bakiyeler: [], statuKirilimi: [], tanimliStatuler: [], rezerveler: [], bekleyenler: [], ayar: { kritikSeviye: null, varsayilanAmbalaj: null, varsayilanKonum: null, ambalajlar: [], surum: null }, sonHareketler: [],
  });

  function kabulEt(govde: MalKabulGovdesi): unknown {
    const kalem = govde.satirlar[0];
    const siparis = SIPARISLER.find((s) => s.id === kalem?.siparisSatirId);
    if (kalem === undefined || siparis === undefined) return undefined;
    const miktar = Number(kalem.miktar), onceki = alinan.get(siparis.id) ?? 0, fazla = onceki + miktar - ADET;
    if (fazla > 0 && govde.asimOnayi === undefined) {
      return new OrnekRet(409, {
        kod: 'ONAY_GEREKLI', mesaj: 'Kabul siparişi aşıyor.',
        ayrinti: { kabulAsimi: [{ siparisSatirId: siparis.id, siparisNo: siparis.siparisNo, kalemAdi: siparis.malzeme.ad, birim: 'adet', siparis: String(ADET), onceki: String(onceki), simdiki: String(miktar), fazla: String(fazla), tekrar: false }] },
      });
    }
    alinan.set(siparis.id, onceki + miktar);
    taslak = null;
    belgeNo += 1;
    const belge: MalKabulOzeti = {
      id: belgeNo, no: `ORN-MK-${String(belgeNo)}`, tur: 'satin_alma', irsaliyeNo: govde.irsaliyeNo ?? null, irsaliyeTarihi: null, zaman: an(0), kisiAd: KISI.ad, satirSayisi: 1, farkSayisi: 0,
      duzeltilenId: null, duzeltenId: null,
    };
    return { belge, hareketIdler: [belgeNo], rezerveFisi: null };
  }

  function oku(yol: string, arama: URLSearchParams): unknown {
    if (yol === '/stok/ara') {
      const q = (arama.get('q') ?? '').toLocaleLowerCase('tr');
      return { sonuclar: MALZEMELER.filter((m) => `${m.ad} ${m.kod}`.toLocaleLowerCase('tr').includes(q)).map((m) => ({ tur: 'malzeme', malzemeId: m.id, ad: m.ad, kod: m.kod, toplam: '0' })) };
    }
    if (yol === '/stok/isler') return isler(acikSatirlar());
    if (yol === '/stok/acik-siparis-satirlari') return { satirlar: acikSatirlar() };
    if (yol === '/stok/mal-kabul-taslagi') return { taslak };
    const kart = /^\/stok\/malzemeler\/(\d+)(?:\/(ozet|goz-onerisi))?$/.exec(yol);
    const m = MALZEMELER.find((x) => x.id === Number(kart?.[1]));
    if (m !== undefined) {
      if (kart?.[2] === undefined) return kartAyrintisi(m);
      return kart?.[2] === 'ozet' ? { ozet: { id: m.id, tur: 'hammadde', kod: m.kod, ad: m.ad, onayDurumu: 'aktif', kullanilabilir: true, birim: 'adet', gkk: false, sktTakipli: false } } : { oneri: RAF };
    }
    return SABIT[yol];
  }

  function yaz(yol: string, govde: unknown): unknown {
    if (yol === '/stok/mal-kabul') return kabulEt(govde as MalKabulGovdesi);
    if (yol === '/stok/mal-kabul-taslagi/kaydet') {
      taslak = { govde: (govde as { govde: unknown }).govde, surum: (taslak?.surum ?? 0) + 1, guncellendi: an(0) };
      return { surum: taslak.surum, guncellendi: taslak.guncellendi };
    }
    return undefined;
  }

  return { kisi: KISI, cevapla: ({ yontem, yol, arama, govde }: OrnekIstegi) => (yontem === 'GET' ? oku(yol, arama) : yaz(yol, govde)) };
};

export const ornekler: Readonly<Record<string, OrnekKur>> = { 'mal-kabul': malKabul };
