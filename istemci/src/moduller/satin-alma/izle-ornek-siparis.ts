import type { OranOzeti } from '#paylasilan/sozlesme/finans.ts';
import type { FirmaAyrintiCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { TdListeCevabi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import type { AcilisCevabi, KdvSecenekleriCevabi, OnayButcesiCevabi, OnayliListeCevabi, OnTalepleriCevabi, SiparisTakibiCevabi, SiparisVerGovdesi, Talebim, TaleplerimCevabi, Talep, TalepYazimi } from '#paylasilan/sozlesme/satin-alma.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { Ornek, OrnekIstegi, OrnekKur } from '../../ortak/gosterim/ornek.ts';

// Talepten sipariş verme gösteriminin örnek atölyesi: teklif bekleyen bir talep, teklifi onaylanmış ikinci talep ve değerlendirmesi onaylı iki
// tedarikçi. Kaydedilen talep bellekte durur, liste ondan çizilir.
const KISI: Ornek['kisi'] = {
  id: 9, ad: 'Örnek Satınalmacı', roller: ['satin_alma'],
  islemler: ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.fiyat-oku', 'satin-alma.talep-ac', 'sayfa.satin-alma', 'sayfa.taleplerim', 'sayfa.profil', 'sayfa.bildirim-merkezi'],
};
const TALEP_EDEN = { id: 5, ad: 'Örnek Depocu' }, ONAYLAYAN = { id: 2, ad: 'Örnek Müdür' };
const GUN_MS = 86_400_000;
const an = (gun: number): string => new Date(Date.now() + gun * GUN_MS).toISOString();
const gunu = (gun: number): string => tesisGunu(Date.now() + gun * GUN_MS);
const kimlik = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const FIRMALAR = [{ id: 71, ad: 'ORN Takım', kod: 'ORN-TED-01' }, { id: 72, ad: 'ORN Kesici', kod: 'ORN-TED-02' }] as const;

interface Kalem { ad: string; kod: string; malzemeNo: number; miktar: string; birim: string }
const UC: Kalem = { ad: 'ORN kesici uç', kod: 'ORN-TKM-01', malzemeNo: 911, miktar: '10', birim: 'adet' };
const ELDIVEN: Kalem = { ad: 'ORN iş eldiveni', kod: 'ORN-SRF-02', malzemeNo: 912, miktar: '20', birim: 'çift' };

const hareket = (n: number, gun: number, kisi: { id: number; ad: string }, metin: string): Talep['hareketler'][number] => ({ id: kimlik(n), zaman: an(gun), kisiId: kisi.id, kisiAdi: kisi.ad, metin });
function talepKur(n: number, k: Kalem, ek: Partial<Talep>): Talep {
  const id = kimlik(n), kalemId = kimlik(n + 100);
  return {
    id, no: `ORN-ST-${String(n).padStart(3, '0')}`, baslik: k.ad, birim: null, talepEdenKisiId: TALEP_EDEN.id, talepEdenAdi: TALEP_EDEN.ad, acanKisiId: TALEP_EDEN.id, oncelik: 'normal', ihtiyacTarihi: null, notlar: '',
    durum: 'taslak', statu: 'satin_almada', iptalNedeni: '', uretimEmriId: null, uretimEmriNo: null, projeId: null, proje: null, kategori: null, agirliklar: null, sebep: 'elle', rfqNo: null, surum: 1,
    olusturma: an(-1), guncelleme: an(-1), logodanAlindi: false, teslimYontemi: null, siparisOnerisi: null,
    kalemler: [{ id: kalemId, katalogId: kimlik(n + 200), ad: k.ad, ozellik: '', miktar: k.miktar, birim: k.birim, kategori: '' }],
    teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], senaryolar: [], hareketler: [hareket(n + 300, -1, ONAYLAYAN, 'Talep onaylandı')], ...ek,
  };
}
const teklif = (n: number, firma: (typeof FIRMALAR)[number], kalemId: string, birimFiyat: string, terminGun: number): Talep['teklifler'][number] => ({
  id: kimlik(n), firmaId: firma.id, tedarikciAdi: firma.ad, teklifTarihi: gunu(0), gecerlilik: gunu(15), paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', baskaMasraf: '0',
  teslimSekli: 'Fabrikamıza teslim, nakliye dahil', nakliyeDahil: true, terminGun, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, kaynak: 'teklif',
  fiyatlar: [{ kalemId, birimFiyat }],
});
const istek = (kalemId: string): Talep['teklifIstekleri'] => FIRMALAR.map((f) => ({ firmaId: f.id, gonderim: null, sonTarih: gunu(3), kalemIdleri: [kalemId], yenidenGonderilecek: false }));

// Eldivenin teklifi onaylanmıştır: siparişe çevrilir.
function onayliTalep(): Talep {
  const kalemId = kimlik(102);
  const ucuz = teklif(411, FIRMALAR[1], kalemId, '45', 5);
  return talepKur(2, ELDIVEN, {
    durum: 'onayda', statu: 'teklif_onaylandi', rfqNo: 'ORN-RFQ-002', olusturma: an(-3), teklifIstekleri: istek(kalemId), teklifler: [teklif(410, FIRMALAR[0], kalemId, '52', 3), ucuz],
    karar: { mod: 'tek', teklifId: ucuz.id, bolunme: [], gerekce: '', kararVerenKisiId: KISI.id, kararVerenAdi: KISI.ad, kararTarihi: gunu(-1), ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    onaylar: [{ id: kimlik(420), zaman: an(0), kisiId: ONAYLAYAN.id, kisiAdi: ONAYLAYAN.ad, sonuc: 'onay', dortGozsuz: false, notlar: '' }],
  });
}

const STATU: Partial<Record<Talep['durum'], Talep['statu']>> = { teklif_isteniyor: 'teklifte', degerlendirme: 'teklifte', onayda: 'secim_onayinda', siparis_verildi: 'sipariste' };
// Kayıt gövdesine sunucunun bildikleri eklenir.
const kaydet = (eski: Talep, g: TalepYazimi): Talep => ({
  ...eski, ...g, statu: STATU[g.durum] ?? eski.statu, surum: eski.surum + 1, guncelleme: an(0), rfqNo: eski.rfqNo ?? (g.teklifIstekleri.length > 0 ? 'ORN-RFQ-001' : null),
  karar: g.karar === null ? null : { ...g.karar, kararVerenAdi: KISI.ad, siparisler: [] },
  hareketler: g.hareketler.map((h) => eski.hareketler.find((x) => x.id === h.id) ?? { ...h, zaman: an(0), kisiId: KISI.id, kisiAdi: KISI.ad }),
});
function siparisVer(eski: Talep, g: SiparisVerGovdesi): Talep {
  if (eski.karar === null) return eski;
  return {
    ...eski, durum: 'siparis_verildi', statu: 'sipariste', surum: eski.surum + 1, guncelleme: an(0),
    karar: { ...eski.karar, siparisler: g.siparisler.map((s) => ({
      id: 1, no: 'ORN-SIP-201', teklifId: s.teklifId, siparisNo: s.siparisNo ?? '', siparisTarihi: s.siparisTarihi, beklenenTeslim: s.beklenenTeslim, vadeBaslangici: s.vadeBaslangici ?? 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '',
      satirlar: g.paylar.map((p, i) => ({ id: i + 1, kalemId: p.kalemId, miktar: p.miktar, birim: ELDIVEN.birim, teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null, beklenenTeslim: s.beklenenTeslim, notlar: '' })),
      teslimDurumu: 'bekleniyor' as const, kalite: null, logo: null, degisiklikNo: 0, kdvOrani: null, genelKdvOrani: '20', degisiklikler: [],
    })) },
  };
}

const listede = (t: Talep, sayi: number): Talebim => ({
  id: t.id, no: t.no, baslik: t.baslik, durum: t.durum, statu: t.statu, ihtiyacTarihi: null, olusturma: t.olusturma, uretimEmriNo: null, proje: null, kaynak: 'elle', sebep: 'elle', surum: t.surum, sayi, duzenlenebilir: false, guncellenebilir: false,
  talepEdenAdi: t.talepEdenAdi, kategori: null, benim: false, oncelik: t.oncelik, aciklama: '', rfqNo: t.rfqNo ?? null, kararOnayli: t.durum === 'onayda' && t.onaylar.length > 0,
  teklifOzeti: t.teklifIstekleri.length === 0 ? null : { soruldu: t.teklifIstekleri.length, fiyatVeren: t.teklifler.length },
  siparisler: (t.karar?.siparisler ?? []).map((s) => ({ no: s.no, teslimDurumu: s.teslimDurumu })),
  kalemler: t.kalemler.map((k) => ({ ad: k.ad, miktar: k.miktar, birim: k.birim, kartBekliyor: false, uygulanan: null, fasonAdim: null })),
});

const acilis = (talepler: readonly Talep[]): AcilisCevabi => ({
  kullanici: { id: KISI.id, ad: KISI.ad, eposta: null }, talepler: [...talepler],
  tedarikciler: FIRMALAR.map((f) => ({
    firmaId: f.id, ad: f.ad, vergiNo: null, yetkili: null, telefon: null, eposta: null, sehir: null, cariKodu: f.kod, firmaAktif: true, firmaSurum: 1, durum: 'onayli' as const, kaliteDurumu: 'Onaylı' as const, puan: null, notlar: '',
    kategoriler: [], kartKategorileri: [], degerlendirmeler: [], surum: 1, olusturma: an(-90),
  })),
  firmaKartlari: [], siparisFasonlari: [],
  katalog: [UC, ELDIVEN].map((k, i) => ({ id: kimlik(201 + i), kod: k.kod, ad: k.ad, kategori: '', birim: k.birim, ozellik: '', notlar: '', takmaAdlari: [], malzemeNo: k.malzemeNo, surum: 1, olusturma: an(-90) })),
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 50, termin: 20, tedarikci: 20, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 2, fiyatUyariYuzdesi: '10.00', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: '1', aylikFaizYuzdesi: null, mevduatAylikFaizYuzdesi: null }], kategoriler: [], talepKategorileri: ['Malzeme', 'Hizmet'], kategoriKalemleri: [], birimler: [], departmanlar: [],
    onayLimitleri: [], dortGoz: false, onayKademesi: false, surum: 1,
  },
});

// Sipariş penceresi firma kartını okur; ek adresi olmayan kartta adres seçimi çizilmez, anlatım aynı kalır.
const firmaKarti = (f: (typeof FIRMALAR)[number]): FirmaAyrintiCevabi => ({
  firma: {
    id: f.id, kod: f.kod, ad: f.ad, tur: 'tedarikci', fason: false, ulkeKodu: 'TR', vergiNo: null, vergiDairesi: null, paraBirimi: 'TRY', vadeGunu: null,
    adres: null, ilce: null, il: null, postaKodu: null, enlem: null, boylam: null, telefon: null, ePosta: null, aktif: true,
    logoCariKodu: null, logoKayitNo: null, logoGonderimDurumu: null, olusturma: '2026-01-05T08:00:00.000Z', guncelleme: null, surum: 1,
  },
  adresler: [],
});
const SABIT: Readonly<Record<string, unknown>> = {
  '/satin-alma-on-talepleri': { onTalepler: [], yoksayilanlar: [] } satisfies OnTalepleriCevabi,
  '/satin-alma-onay-butcesi': { asimiOnaylar: false, talepler: [] } satisfies OnayButcesiCevabi,
  '/satin-alma-onayli-liste': {
    kaliteBagli: true, firmalar: FIRMALAR.map((f) => ({ firmaId: f.id, ad: f.ad, satinAlmaTedarikcisi: true, kalite: null, sonYil: { siparis: 0, teslim: 0, zamanindaYuzde: null, yetersizVeri: true } })),
    kategoriler: [], malzemeKategorileri: [], projeMusterileri: [],
  } satisfies OnayliListeCevabi,
  '/satin-alma-kdv-secenekleri': { genel: '20', oranlar: ['0', '1', '10', '20'] } satisfies KdvSecenekleriCevabi,
  '/kalite-merkezi/tedarikci-degerlendirmeleri': {
    firmalar: FIRMALAR.map((f) => ({ id: f.id, kod: f.kod, ad: f.ad, durum: 'onayli' as const, kaynak: 'degerlendirme' as const, ilkPuan: 88, anlikPuan: null, sonrakiDegerlendirme: null, dfBitis: null, belgeBitis: null, uyarilar: [] })),
  } satisfies TdListeCevabi,
  '/satin-alma-menu-sayaclari': { 'dis-operasyonlar': null, talepler: null, onaylar: null, malzemeler: null, tedarikciler: null, raporlar: null, ayarlar: null },
  '/finans/oran-ozeti': { bugun: gunu(0), kurlar: [], faizler: [], sonGiris: null, gecmis: [] } satisfies OranOzeti,
  // Logo kapalı.
  '/logo/ayna': { durum: 'kapali', sonTur: null, acanKisi: null, durduNedeni: null, bugunAlinan: 0, alinamayanSayisi: 0, alinamayanlar: [], sonAlinanlar: [] },
  '/logo/ayna/satin-alma-talebi/bekleyenler': { belgeler: [], senkronOncesi: 0, eksikler: [] },
  '/logo/ayna/satin-alma-siparisi/bekleyenler': { belgeler: [], senkronOncesi: 0, eksikler: [] },
  ...Object.fromEntries(FIRMALAR.map((f) => [`/musteri-tedarikci/firmalar/${String(f.id)}`, firmaKarti(f)])),
  '/musteri-tedarikci/logo-cari/ara': { durum: 'kapali', ileti: null, cariler: [] },
  '/logo/belge-durumlari': { durumlar: [] },
  '/logo/satin-alma-siparisleri/ozet': { okuma: { irsaliye: false, fatura: false, sonOkuma: null }, siparisler: [] },
  '/stok/siparis-irsaliyeleri': { irsaliyeler: [] },
  '/profil/mini-pano': { kapali: [], acilistaOner: false, surum: 0 },
  '/bildirimler/ortada': { satirlar: [] },
};

export const siparisVerme: OrnekKur = (bolum) => {
  const kalemId = kimlik(101);
  const uc = talepKur(1, UC, bolum === 0 ? {} : { durum: 'teklif_isteniyor', statu: 'teklifte', rfqNo: 'ORN-RFQ-001', teklifIstekleri: istek(kalemId) });
  if (bolum > 1) {
    uc.teklifler = [teklif(400, FIRMALAR[0], kalemId, '120', 7), teklif(401, FIRMALAR[1], kalemId, '100', 10)];
    Object.assign(uc, { durum: 'onayda', statu: 'secim_onayinda', karar: { mod: 'tek', teklifId: kimlik(401), bolunme: [], gerekce: '', kararVerenKisiId: KISI.id, kararVerenAdi: KISI.ad, kararTarihi: gunu(0), ogrenilenler: '', sabitKurlar: [], siparisler: [] } } satisfies Partial<Talep>);
  }
  let talepler: Talep[] = [uc, onayliTalep()];

  function oku(yol: string): unknown {
    if (yol === '/satin-alma-acilis') return acilis(talepler);
    if (yol === '/satin-alma-taleplerim') return { talepler: talepler.map((t, i) => listede(t, talepler.length - i)), toplam: talepler.length } satisfies TaleplerimCevabi;
    if (yol.endsWith('/siparis-takibi')) return { siparisler: [] } satisfies SiparisTakibiCevabi;
    return SABIT[yol];
  }
  function yaz(yol: string, govde: unknown): unknown {
    const [, id, komut] = /^\/satin-alma-talepleri\/([^/]+)\/(kaydet|siparis-ver)$/.exec(yol) ?? [];
    const eski = talepler.find((t) => t.id === id);
    if (eski === undefined) return undefined;
    const yeni = komut === 'kaydet' ? kaydet(eski, govde as TalepYazimi) : siparisVer(eski, govde as SiparisVerGovdesi);
    talepler = talepler.map((t) => (t.id === id ? yeni : t));
    return yeni;
  }
  return { kisi: KISI, cevapla: ({ yontem, yol, govde }: OrnekIstegi) => (yontem === 'GET' ? oku(yol) : yaz(yol, govde)) };
};
