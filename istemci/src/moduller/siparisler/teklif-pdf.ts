import type { TeklifFormuAlanAnahtari, TeklifFormuDili, TeklifFormuIcerigi, TeklifFormuKurumu } from '#paylasilan/sozlesme/siparisler.ts';
import type { FormBlogu, KalemSatiri, KalemSutunu, Kutu, KutuOgesi, ToplamSatiri } from '#paylasilan/satin-alma-form-pdf.ts';
import type { BelgeLogosu, FormKagidi } from '../../ortak/pdf/index.ts';
import { FORM_SOZLERI, type FormVerisi, alanBasilir, alanDegeri, alanEtiketi, alanlariDoldur, formSayisi, formTarihi, gecerliliksizMetin, hitap } from './teklif-formu.ts';

export interface TeklifPdfGirdisi { dil: TeklifFormuDili; icerik: TeklifFormuIcerigi; kurum: TeklifFormuKurumu; veri: FormVerisi; logo: string | null }

const ONAY_ADLARI = new Set(['müşteri onayı', 'firma onayı', 'onay', 'hazırlayan', 'customer confirmation', 'company confirmation', 'customer approval', 'prepared by']);
const imzaAdi = (ad: string): string => (ONAY_ADLARI.has(ad.trim().toLocaleLowerCase('tr')) ? '' : ad.trim());

// Bütün metinler düz sırayla (test ve ekran okuyucu özeti için): bant, künye, bloklar, tablo, toplamlar.
export function kagitMetinleri(f: FormKagidi): string[] {
  const blok = (b: FormBlogu): string[] => (b.tur === 'kutular' ? b.kutular.flatMap((k) => [k.baslik, ...k.ogeler.flatMap(oge)]) : b.tur === 'paragraf' ? [b.parcalar.map((p) => p.metin).join('')] : [b.metin]);
  return [
    f.bant.gizlilik, f.baslik, f.bant.dokNo, f.bant.revTarihi, f.bant.revNo, ...f.kunye.flat(), ...f.giris.flatMap(blok),
    ...f.sutunlar.map((s) => s.baslik), ...f.satirlar.flatMap((r) => r.hucreler.flatMap((h) => (typeof h === 'string' ? [h] : [h.ad, h.kod ?? '', ...(h.ek ?? [])]))),
    ...f.toplamlar.flatMap((t) => [t.etiket, ...t.degerler]), ...f.alt.flatMap(blok), f.bant.uyari,
  ].filter((m) => m.trim() !== '');
}
function oge(o: KutuOgesi): string[] {
  switch (o.tur) {
    case 'ad': case 'satir': return [o.metin];
    case 'bilgi': case 'zaman': return o.satirlar.flat();
    case 'form': return o.satirlar.map((s) => s.etiket);
    case 'liste': return [...o.maddeler];
    case 'paragraf': return [o.parcalar.map((p) => p.metin).join('')];
    case 'cerceve': return o.etiket === undefined ? [] : [o.etiket];
    case 'bosluk': return [];
  }
}

// Kurum logosu veri adresidir (data:image/png|jpeg;base64); WebP ve bozuk değer PDF'e gömülemez, logo kutusu boş kalır (uydurulmaz).
export function logoVerisi(adres: string | null): BelgeLogosu | null {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(adres ?? '');
  if (!m) return null;
  try {
    const ikili = atob(m[2] ?? '');
    return { tur: m[1] === 'png' ? 'png' : 'jpg', veri: Uint8Array.from(ikili, (h) => h.charCodeAt(0)) };
  } catch {
    return null;
  }
}

// Sütun genişlikleri referans formdan (yüzde); gizlenen sütunun payı tanım sütununa geçer.
const GENISLIK = { no: 4, tanim: 43, miktar: 7, birim: 6, yerlilik: 7, fiyat: 11, kdv: 6, tutar: 12, teslim: 11 } as const;
type SutunAdi = keyof typeof GENISLIK;
type Hucre = KalemSatiri['hucreler'][number];

// 4457: satış teklifi formu referans form düzeninde (satın alma formlarıyla aynı çizici, `#paylasilan/satin-alma-form-pdf.ts`): üst bant
// (gizlilik, logo, başlık, doküman kontrolü, Sayfa n / N), künye, müşteri / teklifi veren ve ödeme / teslimat kutuları, giriş, kalemler, toplamlar,
// açıklama ve şartlar, üç imza, alt bilgi. Alan ayarıyla gizlenen ve boş kalan bölüm basılmaz. Saf: DOM, ağ ve saat yok.
export function teklifKagidi({ dil, icerik, kurum, veri, logo }: TeklifPdfGirdisi): FormKagidi {
  const z = FORM_SOZLERI[dil];
  const yerel = dil === 'en' ? 'en' : 'tr';
  const gizlilik = icerik.gizlilik?.trim() || z.gizlilik;
  const b = (k: TeklifFormuAlanAnahtari) => alanBasilir(icerik, k);
  const e = (k: TeklifFormuAlanAnahtari) => alanEtiketi(icerik, k, dil);
  const musteriAd = alanDegeri(icerik, 'musteriUnvan', veri.musteri.ad);
  const doldur = (m: string) => alanlariDoldur(veri.gecerlilik === null ? gecerliliksizMetin(m) : m, {
    musteri: musteriAd ?? '', yetkili: hitap(veri.ilgili, musteriAd, dil), teklifNo: veri.no, gecerlilik: formTarihi(veri.gecerlilik, dil),
    teslimGun: veri.teslimGun === null ? '—' : String(veri.teslimGun),
  });
  const giris = doldur(icerik.giris).trim();
  const alt = doldur(icerik.alt).trim();
  const iskontolu = veri.iskontoOrani !== null && Number(veri.iskontoOrani) > 0;
  const kodlu = b('sutunKod') && veri.satirlar.some((s) => s.kod !== null);
  const para = veri.paraBirimi;
  const t = veri.toplam;
  const termin = veri.terminTarihi === null ? null : formTarihi(veri.terminTarihi, dil);
  const teslimGun = veri.teslimGun === null ? null : `${String(veri.teslimGun)} ${z.gun}`;
  const satirTeslimi = b('kosulTermin') && termin !== null ? termin : b('kosulTeslim') ? teslimGun : null;
  const kdv = t === null ? null : formSayisi(t.kdvOrani, dil, 'miktar');

  const acikTeslim = satirTeslimi !== null;
  const acik: Record<SutunAdi, boolean> = {
    no: true, tanim: b('sutunAciklama') || kodlu, miktar: b('sutunMiktar'), birim: b('sutunBirim'),
    yerlilik: b('sutunYerlilik') && veri.satirlar.some((s) => s.yerlilik !== null), fiyat: b('sutunBirimFiyat'),
    kdv: kdv !== null, tutar: b('sutunTutar'), teslim: satirTeslimi !== null,
  };
  const adlar = (Object.keys(GENISLIK) as SutunAdi[]).filter((a) => acik[a]);
  const artan = 100 - adlar.reduce((x, a) => x + GENISLIK[a], 0);
  const genis: SutunAdi = acik.tanim ? 'tanim' : (adlar[1] ?? 'no');
  // Referans formdaki başlık; etiketlerden biri bu forma ayrıca yazılmışsa ikisi " / " ile basılır.
  const ozelBaslik = icerik.alanlar?.sutunAciklama?.etiket !== undefined || icerik.alanlar?.sutunKod?.etiket !== undefined;
  const tanimBasligi = b('sutunAciklama') && kodlu && !ozelBaslik ? z.malzemeTanimKodu
    : [b('sutunAciklama') ? e('sutunAciklama') : '', kodlu ? e('sutunKod') : ''].filter((x) => x !== '').join(' / ');
  const sutunTanimi: Record<SutunAdi, Omit<KalemSutunu, 'genislik'>> = {
    no: { baslik: 'No', hiza: 'orta' }, tanim: { baslik: tanimBasligi }, miktar: { baslik: e('sutunMiktar'), hiza: 'sag' },
    birim: { baslik: e('sutunBirim'), hiza: 'orta' }, yerlilik: { baslik: e('sutunYerlilik'), hiza: 'sag' }, fiyat: { baslik: e('sutunBirimFiyat'), hiza: 'sag' },
    kdv: { baslik: z.kdvOrani, hiza: 'orta' }, tutar: { baslik: e('sutunTutar'), hiza: 'sag' },
    teslim: { baslik: z.teslimTarihi, hiza: 'orta' },
  };
  const sutunlar: KalemSutunu[] = adlar.map((a) => ({ ...sutunTanimi[a], genislik: GENISLIK[a] + (a === genis ? artan : 0) }));
  const satirlar: KalemSatiri[] = veri.satirlar.map((s, i) => {
    // Müşteri kodu kart kodunun yerini almaz: kalem sonradan karta bağlanınca belge değişmesin diye her zaman altta yazılır.
    const ek = [...(s.musteriKodu ? [`${z.musteriKodu}: ${s.musteriKodu}`] : []), ...(s.aciklama ? [s.aciklama] : [])];
    const hucre: Record<SutunAdi, Hucre> = {
      no: String(i + 1),
      tanim: b('sutunAciklama') ? { ad: s.ad, ...(kodlu && s.kod !== null ? { kod: s.kod } : {}), ...(ek.length === 0 ? {} : { ek }) } : { ad: s.kod ?? '' },
      miktar: formSayisi(s.miktar, dil, 'miktar'), birim: (s.birim ?? '').toLocaleUpperCase(yerel),
      yerlilik: s.yerlilik === null ? '' : `%${formSayisi(s.yerlilik, dil, 'miktar')}`,
      fiyat: formSayisi(s.birimFiyat, dil, 'fiyat'), kdv: kdv ?? '',
      tutar: formSayisi(s.tutar, dil), teslim: satirTeslimi ?? '',
    };
    // İskonto birim fiyatın altında küçük yazılır (referans form); tutar iskontoludur.
    const isk = iskontolu && b('sutunIskontolu') && s.iskontoluFiyat !== null && s.iskontoluFiyat !== s.birimFiyat
      ? `${z.isk} %${formSayisi(veri.iskontoOrani, dil, 'miktar')}` : null;
    return {
      hucreler: adlar.map((a) => hucre[a]), kalin: [adlar.indexOf('tutar'), adlar.indexOf('teslim')].filter((x) => x >= 0),
      ...(isk === null ? {} : { altlar: adlar.map((a) => (a === 'fiyat' ? isk : null)) }),
    };
  });

  // Toplamlar tutar sütununa, para birimi sağındaki sütuna yazılır (referans formdaki gibi); tutar sütunu gizliyse son sütuna, para birimiyle.
  const tutarYeri = adlar.indexOf('tutar');
  const paraAyri = tutarYeri >= 0 && tutarYeri < adlar.length - 1;
  const etiketSutunu = tutarYeri >= 0 ? tutarYeri : adlar.length - 1;
  const deger = (d: string) => (paraAyri ? [d, para] : [`${d} ${para}`]);
  const toplamlar: ToplamSatiri[] = t === null ? [] : ([
    // Referans form: ara toplam iskontolu tutarların toplamıdır (KDV hariç). 4575 b: künyede sürüm ve KDV satırında oran kalır.
    ['toplamAra', formSayisi(t.kdvHaric, dil), e('toplamAra')],
    ['toplamKdv', formSayisi(t.kdvTutari, dil), `${e('toplamKdv')} (%${kdv ?? ''})`],
    ['toplamGenel', formSayisi(t.genelToplam, dil), e('toplamGenel')],
  ] as [TeklifFormuAlanAnahtari, string | null, string][]).flatMap(([k, d, etiket]) =>
    (d === null || !b(k) ? [] : [{ etiket, degerler: deger(d), ...(k === 'toplamGenel' ? { vurgu: true } : {}) }]));

  const bilgi = (l: [TeklifFormuAlanAnahtari, string | null][]): KutuOgesi[] => {
    const s = l.flatMap(([k, d]) => (d === null || d.trim() === '' || !b(k) ? [] : [[e(k), d] as const]));
    return s.length > 0 ? [{ tur: 'bilgi', satirlar: s }] : [];
  };
  const vd = b('musteriVergiDairesi') ? alanDegeri(icerik, 'musteriVergiDairesi', veri.musteri.vergiDairesi) : null;
  const vkn = b('musteriVergiNo') ? alanDegeri(icerik, 'musteriVergiNo', veri.musteri.vergiNo) : null;
  const musteriSatirlari = [
    b('musteriAdres') ? alanDegeri(icerik, 'musteriAdres', veri.musteri.adres) : null,
    [vd ? `${e('musteriVergiDairesi')}: ${vd}` : '', vkn ? `${e('musteriVergiNo')}: ${vkn}` : ''].filter(Boolean).join(' · '),
    b('musteriIlgili') && veri.ilgili.trim() !== '' ? `${e('musteriIlgili')}: ${veri.ilgili.trim()}` : null,
  ].filter((x): x is string => x !== null && x !== '');
  // İmza 1 metni (eski şablonlarda "Satış") birimdir; adın yerine kişinin altında ve teklifi veren kutusunda basılır.
  const hazirlayan = veri.hazirlayan?.trim() ?? '';
  const birim = imzaAdi(icerik.imza1) || z.satis;
  const kurumSatirlari = [kurum.adres, [kurum.telefon && `${z.tel} ${kurum.telefon}`, kurum.eposta].filter(Boolean).join(' · '), kurum.vergi].filter((x) => x !== '');
  const satir = (metin: string): KutuOgesi => ({ tur: 'satir', metin });
  const kutular = (l: Kutu[]): FormBlogu[] => (l.length > 0 ? [{ tur: 'kutular', kutular: l }] : []);
  const konu = icerik.alanlar?.teklifKonu?.deger?.trim() ?? '';
  const odeme = bilgi([['kosulOdeme', veri.odemeKosulu], ['teklifPara', para]]);
  // Teslim tarihi tabloda kalem başına yazılıyorsa kutu oraya gösterir; tablo sütunu yoksa teslim süresi yazılır. Geçerlilik künyededir.
  const teslimat: KutuOgesi[] = [{ tur: 'bilgi', satirlar: [
    ...(b('kosulTeslim') || b('kosulTermin') ? [[e('kosulTeslim'), acikTeslim ? z.kalemBazinda : (teslimGun ?? '—')] as const] : []),
    [z.musteriReferansi, veri.musteriReferansi?.trim() || '—'] as const,
    // Konu referans formda yok; yalnız bu forma ayrıca yazılmışsa basılır (tür gibi).
    ...(konu === '' || !b('teklifKonu') ? [] : [[e('teklifKonu'), konu] as const]),
  ] }];
  // Tür varsayılanı başlığı tekrarlar (referans formda yok); yalnız bu forma ayrıca yazılmışsa basılır.
  const tur = icerik.alanlar?.teklifTur?.deger?.trim() ?? '';
  const kunye = ([
    ['teklifNo', b('teklifSurum') ? `${veri.no} · ${e('teklifSurum')} ${String(veri.surumNo)}` : veri.no],
    ...(tur === '' ? [] : [['teklifTur', tur]]),
    ['teklifTarih', formTarihi(veri.tarih, dil)],
    ['teklifGecerlilik', formTarihi(veri.gecerlilik, dil)],
  ] as [TeklifFormuAlanAnahtari, string][]).flatMap(([k, d]) => (b(k) ? [[e(k), d] as const] : []));

  const imzaKutusu = (baslik: string, ad: string, alti: KutuOgesi[], cerceve: string): Kutu =>
    ({ baslik, ogeler: [{ tur: 'ad', metin: ad || ' ' }, ...alti, { tur: 'bosluk', yukseklik: 3.5 }, { tur: 'cerceve', yukseklik: 9, etiket: cerceve }] });
  const imzalar: Kutu[] = [
    ...(b('imzaFirma') ? [
      imzaKutusu(e('imzaFirma'), hazirlayan || '—', [{ tur: 'satir', metin: birim, soluk: true }], z.imza),
      imzaKutusu(z.onaylayan, veri.onaylayan ?? '—', [], z.imza),
    ] : []),
    ...(b('imzaMusteri') ? [imzaKutusu(e('imzaMusteri'), imzaAdi(icerik.imza2), [{ tur: 'satir', metin: z.adSoyadTarih, soluk: true }], z.kaseImza)] : []),
  ];
  const belge = icerik.belge;
  // Referans form: kurum ünvanı, altında birim ve teklifi hazırlayan; adres ve iletişim Sistem Ayarları › Formlar'da girildiyse.
  const veren: Kutu[] = [{ baslik: z.teklifiVeren, ogeler: [
    { tur: 'ad', metin: kurum.unvan.trim() || '—' }, satir([birim, hazirlayan].filter((x) => x !== '').join(' · ')), ...kurumSatirlari.map(satir),
  ] }];
  const musteriKutusu: Kutu[] = b('musteriUnvan') || musteriSatirlari.length > 0
    ? [{ baslik: z.musteri, ogeler: [{ tur: 'ad', metin: musteriAd ?? '—' }, ...musteriSatirlari.map(satir)] }] : [];
  return {
    belgeAdi: `${icerik.baslik} ${veri.no}`,
    baslik: icerik.baslik.toLocaleUpperCase(yerel),
    bant: {
      dokNo: belge?.no?.trim() || '—', revTarihi: belge?.revTarihi ?? '', revNo: belge?.revNo ?? '', gizlilik,
      uyari: icerik.uyari?.trim() || (kurum.unvan.trim() === ''
        ? z.altUyari.replaceAll('{KURUM}’nin', 'kurumun').replaceAll('{KURUM}', z.kurumuz) : z.altUyari.replaceAll('{KURUM}', kurum.unvan.trim())),
    },
    logo: logoVerisi(logo),
    kunye,
    giris: [
      ...(veri.onayBekler === true ? kutular([{ baslik: z.onayBekler, ogeler: [{ tur: 'ad', metin: z.onaysizVerilmez }] }]) : []),
      // Referans formda müşteri / teklifi veren satırı adres için bir satır boş yer bırakır.
      ...kutular([...musteriKutusu, ...veren].map((k) => ({ ...k, enAz: 20 }))),
      ...kutular([
        ...(odeme.length > 0 ? [{ baslik: z.odemeVeFiyat, ogeler: odeme }] : []),
        { baslik: z.teslimatVeReferans, ogeler: teslimat },
      ]),
      ...(giris === '' ? [] : [{ tur: 'paragraf' as const, parcalar: [{ metin: giris }] }]),
    ],
    sutunlar,
    satirlar,
    toplamEtiketSutunu: etiketSutunu,
    toplamlar,
    alt: [
      ...kutular([
        { baslik: z.aciklama, ogeler: alt === '' ? [{ tur: 'bosluk', yukseklik: 4 } as KutuOgesi] : [satir(alt)] },
        ...(icerik.sartlar.length > 0 ? [{ baslik: z.teklifSartlari, ogeler: [{ tur: 'liste', maddeler: icerik.sartlar, numarali: false } as KutuOgesi] }] : []),
      ]),
      ...kutular(imzalar),
    ],
    devamAlt: z.devam,
  };
}

// Her sürüm ayrı dosyadır; aynı sürüm yeniden basılınca Ortak Dosyalar'da o dosyanın yeni sürümü olur.
export const teklifDosyaAdi = (veri: Pick<FormVerisi, 'no' | 'surumNo'>): string => `Teklif ${veri.no} S${String(veri.surumNo)}`;

export async function teklifPdf(g: TeklifPdfGirdisi): Promise<Uint8Array> {
  const { formPdf } = await import('../../ortak/pdf/index.ts');
  return formPdf(teklifKagidi(g));
}
