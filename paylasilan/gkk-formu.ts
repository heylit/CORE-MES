import type { BelgeLogosu } from './pdf/belge-pdf.ts';
import type { FormBandi, FormBlogu, FormKagidi, KalemSatiri, Kutu, KutuOgesi } from './satin-alma-form-pdf.ts';
import { belgeTarihi } from './satin-alma-belgeleri.ts';
import type { KmGkkKontrolu } from './sozlesme/kalite-merkezi.ts';

// 4588: ortak Giriş Kalite Kontrol Formu. Satın alma formlarıyla aynı kâğıt (bant, künye, kutular, madde tablosu); kontrol maddeleri
// malzemenin türüne göre Formlar'daki GKK şablonundan (4588 madde 1). Boş form bekleyen GKK'da elle doldurulur; kapanmış GKK'da kayıttaki
// form işaretli basılır. Fiyat ve tedarikçi tercihi girmez. Saf: DOM, ağ ve saat yok.

export const GKK_FORMU_BASLIGI = 'GİRİŞ KALİTE KONTROL FORMU';
export const GKK_NO_BOS = 'Kaydedince verilir';

export interface GkkFormBolumu { baslik: string; maddeler: readonly string[]; alanlar: readonly string[] }
export interface GkkFormGirdisi {
  gkkNo: string | null;
  malKabulNo: string;
  malKabulTarihi: string;
  sablon: { kod: string; rev: string; ad: string };
  malzeme: { kod: string; ad: string; tur: string | null; miktar: string; lot: string | null; tedarikci: string | null; siparisNo: string | null };
  lot: { dokumNo: string | null; tedarikciPartiNo: string | null; sertifikaNo: string | null; sertifikaVar: boolean; istenenSertifikalar: readonly string[] };
  talep: { talepNo: string; talepEden: string | null; kalem: string; ozellik: string | null; aciklama: string | null; kabulSiniri: string | null } | null;
  kart: readonly { ad: string; deger: string }[];
  // 4645: boş formda ölçüm satırları kartın ölçüleridir (ad, istenen); işlemler kartın operasyonları.
  olculer: readonly { ad: string; deger: string }[];
  islemler: readonly string[];
  // Boş formda şablonun bölümleri; dolu formda kayıttaki kontrol (sonuç ve alan değerleriyle).
  bolumler: readonly GkkFormBolumu[];
  kontrol: KmGkkKontrolu | null;
  olcu: boolean; islem: boolean; seri: boolean;
  sonuc: { kabul: string | null; hatali: string | null; birim: string; karar: string | null; ncrNo: string | null; not: string | null } | null;
  imza: { gkkKisi: string | null; gkkZaman: string | null; kararKisi: string | null; kararZaman: string | null };
}

const X = 'X';
const bilgi = (satirlar: readonly (readonly [string, string | null])[]): KutuOgesi =>
  ({ tur: 'bilgi', satirlar: satirlar.flatMap(([a, d]) => (d === null || d.trim() === '' ? [] : [[a, d] as const])) });
const zaman = (z: string | null): string => (z === null ? '' : belgeTarihi(z));

export function gkkFormuKagidi(g: GkkFormGirdisi, bant: FormBandi, logo: BelgeLogosu | null): FormKagidi {
  const dolu = g.kontrol !== null;
  const bolumler: { baslik: string; maddeler: readonly { metin: string; sonuc: MaddeSonucu | null }[]; alanlar: readonly { etiket: string; deger: string }[] }[] = dolu
    ? g.kontrol!.bolumler.map((b) => ({ baslik: b.baslik, maddeler: b.maddeler, alanlar: b.alanlar }))
    : g.bolumler.map((b) => ({ baslik: b.baslik, maddeler: b.maddeler.map((metin) => ({ metin, sonuc: null })), alanlar: b.alanlar.map((etiket) => ({ etiket, deger: '' })) }));
  // 4645: ekrandaki sıra tek tabloda: kontrol listesi, ölçümler, işlemler. Ölçüm satırında İstenen ve Ölçülen dolar (sınır İstenen'in
  // altında); kontrol maddesinde bu iki hücre boş kalır. Boş formda ölçüm satırları kartın ölçüleri ve elle yazılacak üç boş satırdır.
  let sira = 0;
  const no = (): string => { sira += 1; return String(sira); };
  const isaret = (s: MaddeSonucu | null | undefined): string[] => [s === 'uygun' ? X : '', s === 'uygun_degil' ? X : '', s === 'bakilmadi' ? X : ''];
  const grup = (ad: string): KalemSatiri => ({ hucreler: ['', { ad }, '', '', '', '', ''] });
  const k = g.kontrol;
  const maddeSatirlari: KalemSatiri[] = bolumler.flatMap((b) => [
    ...(b.baslik.trim() === '' ? [] : [grup(b.baslik)]),
    ...b.maddeler.map((m): KalemSatiri => ({ hucreler: [no(), m.metin, '', '', ...isaret(m.sonuc)] })),
  ]);
  const sinir = (alt: string | null | undefined, ust: string | null | undefined): string | null =>
    (alt || ust ? `sınır ${alt || '—'} / ${ust || '—'}` : null);
  const olcumSatirlari: KalemSatiri[] = dolu
    ? k!.olcumler.map((o) => ({ hucreler: [no(), o.ad, o.istenen ?? '', o.olculen ?? '', ...isaret(o.sonuc)], altlar: [null, null, sinir(o.alt, o.ust), null, null, null, null] }))
    : [...g.olculer.map((o): KalemSatiri => ({ hucreler: [no(), o.ad, o.deger, '', '', '', ''] })), ...[1, 2, 3].map((): KalemSatiri => ({ hucreler: [no(), '', '', '', '', '', ''] }))];
  const islemSatirlari: KalemSatiri[] = dolu
    ? k!.islemler.map((i) => ({ hucreler: [no(), i.ad, '', '', ...isaret(i.sonuc)] }))
    : g.islem ? g.islemler.map((ad): KalemSatiri => ({ hucreler: [no(), ad, '', '', '', '', ''] })) : [];
  const satirlar: KalemSatiri[] = [
    ...(maddeSatirlari.length > 0 ? [grup('KONTROL LİSTESİ'), ...maddeSatirlari] : []),
    ...(olcumSatirlari.length > 0 ? [grup('ÖLÇÜMLER'), ...olcumSatirlari] : []),
    ...(islemSatirlari.length > 0 ? [grup('İŞLEMLER'), ...islemSatirlari] : []),
  ];
  const alanKutulari: Kutu[] = bolumler.filter((b) => b.alanlar.length > 0).map((b) => ({
    baslik: b.baslik || 'Kayıt',
    ogeler: dolu ? [bilgi(b.alanlar.map((a) => [a.etiket, a.deger || '—'] as const))] : [{ tur: 'form', satirlar: b.alanlar.map((a) => ({ etiket: a.etiket })) }],
  }));
  const ekKutular: Kutu[] = [
    ...(g.seri ? [{ baslik: 'Seri numaraları', ogeler: k && k.seriler.length > 0
      ? [{ tur: 'liste', maddeler: k.seriler.map((s) => `${s.no}${s.hatali ? ' (hatalı)' : ''}`), numarali: false } as const]
      : [{ tur: 'cerceve', yukseklik: 14 } as const] }] : []),
  ];
  const s = g.sonuc;
  const alt: FormBlogu[] = [
    ...(alanKutulari.length + ekKutular.length > 0 ? [{ tur: 'kutular', kutular: [...alanKutulari, ...ekKutular] } as const] : []),
    { tur: 'kutular', kutular: [
      { baslik: 'Sonuç', ogeler: s === null
        ? [{ tur: 'form', satirlar: [{ etiket: 'Kabul miktarı' }, { etiket: 'Hatalı miktar' }, { etiket: 'Karar', para: ['Kabul', 'Kısmi kabul', 'Şartlı kabul', 'Ret'] }, { etiket: 'NCR no' }] }]
        : [bilgi([['Kabul', s.kabul === null ? null : `${s.kabul} ${s.birim}`], ['Hatalı', s.hatali === null ? null : `${s.hatali} ${s.birim}`],
          ['Karar', s.karar], ['NCR no', s.ncrNo], ['Not', s.not]])] },
      { baslik: 'Onay', ogeler: [
        dolu
          ? bilgi([['GKK yapan', g.imza.gkkKisi], ['Tarih', zaman(g.imza.gkkZaman)], ['Kararı veren', g.imza.kararKisi], ['Karar tarihi', zaman(g.imza.kararZaman)]])
          : { tur: 'form', satirlar: [{ etiket: 'GKK yapan' }, { etiket: 'Tarih' }] },
        { tur: 'bosluk', yukseklik: 1 }, { tur: 'cerceve', yukseklik: 9, etiket: 'İmza' },
      ] },
    ] },
  ];
  const m = g.malzeme;
  return {
    belgeAdi: `${GKK_FORMU_BASLIGI} ${g.gkkNo ?? g.malKabulNo}`,
    baslik: GKK_FORMU_BASLIGI,
    bant, logo,
    kunye: [['GKK no', g.gkkNo ?? GKK_NO_BOS], ['Mal kabul', `${g.malKabulNo} · ${belgeTarihi(g.malKabulTarihi)}`], ['Form', `${g.sablon.kod} rev ${g.sablon.rev}`]],
    giris: [
      { tur: 'kutular', kutular: [
        { baslik: 'Malzeme', ogeler: [{ tur: 'ad', metin: `${m.kod} ${m.ad}`.trim() },
          bilgi([['Tür', m.tur], ['Miktar', m.miktar], ['Tedarikçi', m.tedarikci ?? 'Siparişsiz giriş'], ['Sipariş', m.siparisNo]])] },
        { baslik: 'Lot ve belgeler', ogeler: [bilgi([['Lot', m.lot], ['Döküm no', g.lot.dokumNo], ['Tedarikçi parti no', g.lot.tedarikciPartiNo],
          ['Sertifika', g.lot.sertifikaVar ? (g.lot.sertifikaNo ?? 'Var') : 'Yok'], ['İstenen sertifika', g.lot.istenenSertifikalar.join(', ') || null]])] },
      ] },
      { tur: 'kutular', kutular: [
        g.talep === null
          ? { baslik: 'Talep', ogeler: [{ tur: 'satir', metin: 'Siparişsiz giriş: talep bağı yok.', soluk: true }] }
          : { baslik: 'Talep ve kabul sınırı', ogeler: [bilgi([['Talep', g.talep.talepNo], ['Talep eden', g.talep.talepEden], ['Kalem', g.talep.kalem],
            ['Özellik', g.talep.ozellik], ['Açıklama', g.talep.aciklama], ['Kabul sınırı', g.talep.kabulSiniri ?? 'Kartın sınırı (daraltma yok)']])] },
        { baslik: 'Malzeme kartı', ogeler: [bilgi(g.kart.filter((x) => x.ad !== 'Kod' && x.ad !== 'Ad').map((x) => [x.ad, x.deger] as const))] },
      ] },
    ],
    sutunlar: [
      { baslik: 'No', genislik: 5, hiza: 'orta' }, { baslik: `Kontrol maddesi / karakteristik (${g.sablon.kod} ${g.sablon.ad})`.trim(), genislik: 38 },
      { baslik: 'İstenen', genislik: 14 }, { baslik: 'Ölçülen', genislik: 13, hiza: 'orta', dolacak: !dolu },
      { baslik: 'Uygun', genislik: 10, hiza: 'orta', dolacak: !dolu }, { baslik: 'Uygun değil', genislik: 10, hiza: 'orta', dolacak: !dolu },
      { baslik: 'Bakılmadı', genislik: 10, hiza: 'orta', dolacak: !dolu },
    ],
    satirlar,
    toplamEtiketSutunu: 2,
    toplamlar: [],
    ...(dolu ? {} : { tabloAlti: 'Her satır için tek sonucu işaretleyiniz; ölçümlerde ölçülen değeri yazınız.' }),
    alt,
    devamAlt: 'Sonuç ve onay sonraki sayfada',
  };
}

type MaddeSonucu = KmGkkKontrolu['islemler'][number]['sonuc'];
