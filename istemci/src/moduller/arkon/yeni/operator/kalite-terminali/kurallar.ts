import { gelmeyenKaynaklar, type EkranKaynagi } from '../../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../../ortak/tasarim/simgeler.ts';
import { adimEksigi, ilkParcaGerekceIster, ilkParcaOlcuOzeti, ilkParcaPeriyodikBekliyor, PERIYODIK_BEKLER, type FormAdimi, type FormIcerigi, type FormKaydi, type GirisBekleyeni, type HataliBekleyeni, type IlkParcaBekleyeni } from '../../../../kalite-merkezi/disari.ts';

// 2196: kalite istasyonu terminalinin karar kuyruğu ve form adımları (saf kurallar). Kararın kuralı Kalite Merkezi sunucusundadır;
// buradaki yalnız ekranın düzenidir: hangi tür, hangi karar düğmeleri, hangisi gerekçe ister ve basılı tutulur.

export type KuyrukTuru = 'ilk' | 'hatali' | 'giris' | 'form';
export const KUYRUK_TURLERI: readonly { tur: KuyrukTuru; ad: string }[] = [
  { tur: 'ilk', ad: 'İlk parça' }, { tur: 'hatali', ad: 'Hatalı' }, { tur: 'giris', ad: 'Giriş' }, { tur: 'form', ad: 'Form onayı' },
];

export type KuyrukOgesi =
  | { tur: 'ilk'; anahtar: string; kayit: IlkParcaBekleyeni }
  | { tur: 'hatali'; anahtar: string; kayit: HataliBekleyeni }
  | { tur: 'giris'; anahtar: string; kayit: GirisBekleyeni }
  | { tur: 'form'; anahtar: string; kayit: FormKaydi };

export interface KuyrukGirdisi {
  ilkParca: readonly IlkParcaBekleyeni[];
  hatali: readonly HataliBekleyeni[];
  giris: readonly GirisBekleyeni[];
  formOnayi: readonly FormKaydi[];
  kaynaklar?: readonly EkranKaynagi<KuyrukTuru>[];
}

// Yalnız yeniden işlenen adedi kalan iade burada karar beklemez; yeniden kontrolü Kalite Merkezi'nde yazılır (4892).
const kararlikGirisler = (g: KuyrukGirdisi): readonly GirisBekleyeni[] => g.giris.filter((k) => !k.iadeKarari || Number(k.iadeKarari.bekleyen) > 0);

export function kuyrukOgeleri(g: KuyrukGirdisi, tur: KuyrukTuru): KuyrukOgesi[] {
  if (tur === 'ilk') return g.ilkParca.map((k) => ({ tur, anahtar: `${String(k.uretimEmriId)}:${String(k.isEmriId ?? '')}`, kayit: k }));
  if (tur === 'hatali') return g.hatali.map((k) => ({ tur, anahtar: String(k.id), kayit: k }));
  if (tur === 'giris') return kararlikGirisler(g).map((k) => ({ tur, anahtar: String(k.malKabulSatirId), kayit: k }));
  return g.formOnayi.map((k) => ({ tur, anahtar: k._id, kayit: k }));
}

// Listesi gelmeyen türün sayısı bilinmez (null).
export const kuyrukSayisi = (g: KuyrukGirdisi, tur: KuyrukTuru): number | null =>
  gelmeyenKaynaklar(g.kaynaklar ?? []).has(tur) ? null : tur === 'ilk' ? g.ilkParca.length : tur === 'hatali' ? g.hatali.length : tur === 'giris' ? kararlikGirisler(g).length : g.formOnayi.length;

export function kuyrukToplami(g: KuyrukGirdisi): number | null {
  const sayilar = KUYRUK_TURLERI.map((k) => kuyrukSayisi(g, k.tur));
  return sayilar.includes(null) ? null : sayilar.reduce<number>((t, n) => t + (n ?? 0), 0);
}

// Boş türde açılmasın: seçili tür boşsa sıradaki dolu tür.
export function acilacakTur(g: KuyrukGirdisi, secili: KuyrukTuru): KuyrukTuru {
  const dolu = (t: KuyrukTuru) => (kuyrukSayisi(g, t) ?? 0) > 0;
  if (dolu(secili)) return secili;
  return KUYRUK_TURLERI.find((k) => dolu(k.tur))?.tur ?? secili;
}

export type KararTonu = 'iyi' | 'sart' | 'kotu' | 'mavi';
export interface KararSecenegi {
  deger: string;
  ad: string;
  alt: string;
  ton: KararTonu;
  simge: SimgeAdi;
  // Gerekçe adımı açılır (ciddiyet, kusur, not); şartlı kabulde not şarttır.
  gerekce: boolean;
  // Geri alınmaz: seçilir, sonra basılı tutulur.
  tehlikeli: boolean;
}

const S = (deger: string, ad: string, alt: string, ton: KararTonu, simge: SimgeAdi, gerekce = false, tehlikeli = false): KararSecenegi =>
  ({ deger, ad, alt, ton, simge, gerekce, tehlikeli });

// Seçenekler Kalite Merkezi > Bugün'deki listelerle aynıdır (ilk parça onay/red; hatalı 5 karar; giriş 3 karar; form onayı 2).
export function kararSecenekleri(o: KuyrukOgesi): readonly KararSecenegi[] {
  if (o.tur === 'ilk') {
    // 4901: periyodik ret kapısındaki parçayı ilk parça kararı kapatmaz.
    if (ilkParcaPeriyodikBekliyor(o.kayit)) return [];
    return [
      ilkParcaGerekceIster(o.kayit, 'onay') ? S('onay', 'Onay', 'Ölçü tam değil; gerekçe yazılır', 'sart', 'check', true) : S('onay', 'Onay', 'İlk parça uygun', 'iyi', 'check'),
      S('ret', 'Red', 'Karar bekleyen adet ret olur', 'kotu', 'x', true, true),
    ];
  }
  if (o.tur === 'hatali') {
    return [
      S('rework', 'Rework', 'Planlamaya önerilir', 'mavi', 'rotate', true), S('kabul', 'Olduğu gibi kabul', 'Ana partiye katılır', 'iyi', 'check', true),
      S('sartli_kabul', 'Şartlı kabul', 'Şart yazılır; stok şartlı', 'sart', 'alert', true, true), S('hurda', 'Hurda', 'Kolu kapatır', 'kotu', 'trash', true, true),
      S('red', 'Red (MRB sonra)', 'Karantinada kalır', 'kotu', 'x', true, true),
    ];
  }
  // Terminal bekleyenin tamamına tek karar yazar; bölünen karar ve irsaliye isteyen geri gönderme Kalite Merkezi'ndedir.
  if (o.tur === 'giris' && o.kayit.iade === true) {
    return [
      S('kabul', 'Kabul', 'Olduğu gibi; kabul alanına', 'iyi', 'check', true, true), S('sartli_kabul', 'Şartlı kabul', 'Şart yazılır; stok şartlı', 'sart', 'alert', true, true),
      S('yeniden_isle', 'Yeniden işle', 'Karantinada kalır; sonra yeniden kontrol', 'mavi', 'rotate', true), S('hurda', 'Hurda', 'Stoktan düşer', 'kotu', 'trash', true, true),
    ];
  }
  if (o.tur === 'giris') {
    return [
      S('kabul', 'Kabul', 'Olduğu gibi; kabul alanına', 'iyi', 'check', true), S('sartli_kabul', 'Şartlı kabul', 'Şart yazılır; stok şartlı', 'sart', 'alert', true, true),
      S('red', 'Red', 'Tedarikçiye iade; NCR açılır', 'kotu', 'truck', true, true),
    ];
  }
  return [S('onay', 'Onayla', 'Kayıt onaylanır', 'iyi', 'check'), S('iade', 'Düzeltme için iade et', 'Doldurana geri döner', 'sart', 'back')];
}

// Giriş kaydı GKK beklerken önce kabul ve hatalı miktarı yazılır; karar ondan sonra hatalı miktar için verilir.
export const gkkBekliyor = (o: KuyrukOgesi): boolean => o.tur === 'giris' && o.kayit.durum === 'gkk_bekliyor';

// Sunucu miktarı üç ondalıkla yollar ("5.000"); Türkçede beş bin okunmasın diye ekranda 5 yazılır.
const ekranMiktari = (m: string | null): string => (m === null ? '—' : Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 3 }));

export interface OgeOzeti { baslik: string; alt: string; kapsam?: string; satirlar: readonly { ad: string; deger: string; ton?: 'iyi' | 'kotu' | 'uyari' }[] }

export function ogeOzeti(o: KuyrukOgesi): OgeOzeti {
  if (o.tur === 'ilk') {
    const k = o.kayit;
    const periyodik = ilkParcaPeriyodikBekliyor(k);
    const olcu = periyodik ? { metin: PERIYODIK_BEKLER, ton: 'uyari' as const } : ilkParcaOlcuOzeti(k);
    return {
      baslik: `${k.emirNo}${k.opNo === null ? '' : ` · OP${String(k.opNo)}`} · ilk parça`, alt: `${k.parcaNo} · ${k.parcaAd}`,
      satirlar: [{ ad: 'Emir', deger: `${String(k.adet)} adet` }, { ad: 'Karar bekleyen', deger: `${String(k.kararBekleyenAdet)} adet`, ton: 'uyari' },
        ...(olcu === null ? [] : [{ ad: periyodik ? 'Durum' : 'İlk parça', deger: olcu.metin, ton: olcu.ton }]), ...(k.olcu?.olcen && !periyodik ? [{ ad: 'Ölçen', deger: k.olcu.olcen }] : [])],
    };
  }
  if (o.tur === 'hatali') {
    const k = o.kayit;
    const neden = k.oneri?.durum === 'geri_verildi' ? k.oneri.kapanis?.neden : null;
    return {
      ...(neden === null || neden === undefined ? {} : { kapsam: `Planlama rework önerisini geri verdi: ${neden}` }),
      baslik: `${k.uretimEmri.emirNo} · OP${String(k.isEmri.opNo)} · ${String(k.adet)} hatalı`, alt: `${k.uretimEmri.parcaNo} · ${k.kisi.ad ?? ''}${k.aciklama ? ` · ${k.aciklama}` : ''}`,
      satirlar: [{ ad: 'Hatalı', deger: String(k.adet), ton: 'kotu' }, { ad: 'Neden', deger: k.hurdaNedeni.ad, ton: 'kotu' }, { ad: 'Ana emir', deger: k.hedefEmir.emirNo }],
    };
  }
  if (o.tur === 'giris') {
    const k = o.kayit;
    const kapsam = k.iadeKarari
      ? `Karar ${ekranMiktari(k.iadeKarari.bekleyen)} ${k.birim ?? 'adet'} hatalının tamamına yazılır. Bölmek ya da müşteriye geri göndermek için Kalite Merkezi, Giriş kontrolü.` : undefined;
    return {
      ...(kapsam === undefined ? {} : { kapsam }), baslik: `${k.malKabulNo} · ${k.malzemeKod ?? ''}`, alt: [k.iade === true ? 'Müşteri iadesi' : k.tedarikciAdi, k.malzemeAd, k.partiEtiketi].filter(Boolean).join(' · '),
      satirlar: [
        { ad: 'Gelen', deger: `${ekranMiktari(k.miktar)}${k.birim ? ` ${k.birim}` : ''}` },
        { ad: 'Kabul', deger: ekranMiktari(k.kabulMiktar), ton: 'iyi' }, { ad: 'Hatalı', deger: ekranMiktari(k.hataliMiktar), ton: 'kotu' },
        ...(k.iadeKarari ? [{ ad: 'Karar bekleyen', deger: ekranMiktari(k.iadeKarari.bekleyen), ton: 'uyari' as const }] : []),
        { ad: 'Sertifika', deger: k.sertifikaVar ? 'Var' : 'Yok', ...(k.sertifikaVar ? {} : { ton: 'uyari' as const }) },
      ],
    };
  }
  const k = o.kayit as FormKaydi & { sonuc?: string };
  return {
    baslik: `${k.kod ?? ''} ${k.ad ?? ''}`.trim(), alt: [k.dolduran, k.tarih].filter(Boolean).join(' · '),
    satirlar: [{ ad: 'Sonuç', deger: k.sonuc ?? '—', ...(k.sonuc && /uygunsuz|değil/i.test(k.sonuc) ? { ton: 'kotu' as const } : {}) }],
  };
}

/* ---------------- ondalık tuş girişi ---------------- */

// Eldivenle tuşla girilen sayı metni: yalnız rakam ve tek virgül, en çok 12 karakter. Değer Kalite Merkezi'ne metin olarak gider.
export function tusaBas(metin: string, tus: string): string {
  if (tus === 'sil') return metin.slice(0, -1);
  if (tus === 'temizle') return '';
  if (metin.length >= 12) return metin;
  if (tus === ',') return metin.includes(',') ? metin : `${metin || '0'},`;
  if (tus === '-') return metin.startsWith('-') ? metin.slice(1) : `-${metin}`;
  return /^\d$/.test(tus) ? `${metin === '0' ? '' : metin}${tus}` : metin;
}

// Ekranda virgül, sunucuya nokta (en çok üç ondalık; stok miktar biçimi).
export const miktarMetni = (m: string): string => m.replace(',', '.');
const binde = (m: string): number => Math.round(Number(miktarMetni(m)) * 1000);

// GKK lotun karar bekleyen bütününe verilir: kabul ve hatalı toplamı gelen miktara eşittir (Kalite Merkezi kuralı; sunucu da denetler).
export function gkkEksigi(gelen: string, kabul: string, hatali: string): string | null {
  if (kabul === '' || hatali === '') return 'Kabul ve hatalı miktarını girin.';
  if (!/^\d+(,\d{1,3})?$/.test(kabul) || !/^\d+(,\d{1,3})?$/.test(hatali)) return 'Miktar en çok üç ondalıklı sayı olur.';
  if (binde(kabul) + binde(hatali) !== binde(gelen)) return `Kabul ve hatalı toplamı gelen miktara eşit olmalı: ${gelen.replace('.', ',')}.`;
  return null;
}

/* ---------------- form taslağı ---------------- */

const sozluk = (v: unknown): Record<string, string> =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, d]) => typeof d === 'string')) as Record<string, string> : {};

// Taslak kayıttan terminal içeriği: Kalite Merkezi'nde başlanan taslak da terminalde sürer (anahtarlar aynı).
export function taslakIcerigi(k: FormKaydi): FormIcerigi {
  const t = k.tablo && typeof k.tablo === 'object' ? (k.tablo as Record<string, unknown>) : {};
  return {
    veri: k.veri && typeof k.veri === 'object' ? { ...k.veri } : {},
    liste: sozluk(k.liste),
    listeNot: sozluk(k.listeNot),
    tablo: Object.fromEntries(Object.entries(t).filter(([, v]) => Array.isArray(v)).map(([a, v]) => [a, (v as unknown[]).map(sozluk)])),
  };
}

/* ---------------- form akışı (4060-3) ---------------- */

export interface FormBolumu { bolum: number; baslik: string; adimlar: readonly FormAdimi[] }

// Akışta adımlar şablonun bölümleriyle gruplanır; yan listedeki her satır bir bölümdür.
export function formBolumleri(adimlar: readonly FormAdimi[]): FormBolumu[] {
  const gruplar: FormBolumu[] = [];
  for (const a of adimlar) {
    const son = gruplar[gruplar.length - 1];
    if (son && son.bolum === a.bolum) (son.adimlar as FormAdimi[]).push(a);
    else gruplar.push({ bolum: a.bolum, baslik: a.baslik, adimlar: [a] });
  }
  return gruplar;
}

// Zorunlu alan denetimi tek tek kiptekiyle aynıdır (adimEksigi); akışta "Özete geç" ilk eksik adıma kadar kapalıdır.
export interface AkisEksigi { bolumSira: number; adim: FormAdimi; metin: string }
export function akisEksikleri(bolumler: readonly FormBolumu[], ic: FormIcerigi): AkisEksigi[] {
  return bolumler.flatMap((b, bolumSira) => b.adimlar.flatMap((adim) => {
    const metin = adimEksigi(adim, ic);
    return metin ? [{ bolumSira, adim, metin }] : [];
  }));
}

// Açılan tuş takımını görünür kılmak için kabın ek kaydırması (px; artı aşağı, eksi yukarı). Alttaki yapışık çubuk tuşları örtüyorsa
// örttüğü kadar ve çubuğun iç boşluğu (pay) kadar kayar, ama üst satır kabın görünür üst kenarının üstüne çıkmaz. Tuş takımı kaba
// sığmıyorsa üst satırlar öndedir: üstü kesikse geri kaydırılır.
export function tusKaydirmasi(tusUst: number, tusAlt: number, cubukUst: number, pay: number, kapUst: number): number {
  const ustBosluk = tusUst - kapUst;
  if (ustBosluk < 0) return Math.floor(ustBosluk);
  return Math.max(0, Math.min(Math.ceil(tusAlt - cubukUst + pay), Math.floor(ustBosluk)));
}
