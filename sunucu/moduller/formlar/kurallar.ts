// Saf iş kuralları; veritabanı ve saat yok.
import { cokluAyir, sayiOku } from '#paylasilan/sozlesme/formlar-olcum.ts';
import { basiliSatirlarUyar, doldurulanHucreler, doldurulanSayisi } from '#paylasilan/sozlesme/formlar-izgara.ts';
import { kuralSorunu, kurallariUygula } from '#paylasilan/sozlesme/formlar-kural.ts';
import { BAGLI_TUR, type BagliKaynak } from '#paylasilan/sozlesme/formlar-sabitleri.ts';
import type { KayitBaglami, Oge, OgeCevabi, SablonIcerigi } from '#paylasilan/sozlesme/formlar.ts';

export const SABLON_YOK = 'Form şablonu bulunamadı.';
export const KAYIT_YOK = 'Form kaydı bulunamadı.';

// 4102-5: Ortak Dosyalar'daki dosya adı form numarası ve adıdır; revizyon adda yoktur, her revizyon aynı dosyanın yeni sürümüdür.
// Dosya sisteminde geçersiz karakterler tireye döner; ad Ortak Dosyalar sınırına (120) sığar.

export function ortakDosyaAdi(kod: string, ad: string): string {
  return `${`${kod} ${ad}`.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 115)}.pdf`;
}

export { olcumSonucu, puanOrtalamasi, sayiOku, satirSonuclari } from '#paylasilan/sozlesme/formlar-olcum.ts';
export type { OlcumSonucu } from '#paylasilan/sozlesme/formlar-olcum.ts';

const TARIH = /^\d{4}-\d{2}-\d{2}$/;
const SAAT = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface CevapHatasi { anahtar: string; mesaj: string }

const bosMu = (c: OgeCevabi | undefined) =>
  c === undefined || ('deger' in c && (c.deger === null || c.deger.trim() === '')) || ('bagli' in c && c.bagli === null);

// Onaya gönderirken bütün kurallar; taslak kaydederken yalnız biçim (tam = false).
// `ekSayilari`: öğe anahtarı -> kayda bağlı dosya sayısı; ek cevapla gelmez.
export function cevapHatalari(icerik: SablonIcerigi, cevaplar: Record<string, OgeCevabi>, tam: boolean, ekSayilari: ReadonlyMap<string, number> = new Map()): CevapHatasi[] {
  const hatalar: CevapHatasi[] = [];
  const ogeler = new Map<string, Oge>(icerik.ogeler.map((o) => [o.anahtar, o]));
  for (const anahtar of Object.keys(cevaplar)) {
    const oge = ogeler.get(anahtar);
    if (oge === undefined) { hatalar.push({ anahtar, mesaj: 'Şablonda olmayan öğe.' }); continue; }
    const c = cevaplar[anahtar] as OgeCevabi;
    if (!cevapTuruUyar(oge, c)) hatalar.push({ anahtar, mesaj: 'Cevap öğenin türüne uymuyor.' });
    else if (oge.tur === 'alan' && 'deger' in c && c.deger !== null) {
      if (oge.tip === 'sayi' && c.deger.trim() !== '' && sayiOku(c.deger) === null) hatalar.push({ anahtar, mesaj: `${oge.baslik}: sayı girin.` });
      if (oge.tip === 'secim' && c.deger !== '' && !oge.secenekler.includes(c.deger)) hatalar.push({ anahtar, mesaj: `${oge.baslik}: listede olmayan seçenek.` });
      if (oge.tip === 'coklu' && cokluAyir(c.deger).some((d) => !oge.secenekler.includes(d))) hatalar.push({ anahtar, mesaj: `${oge.baslik}: listede olmayan seçenek.` });
      if (oge.tip === 'evet-hayir' && c.deger !== '' && c.deger !== 'evet' && c.deger !== 'hayir') hatalar.push({ anahtar, mesaj: `${oge.baslik}: Evet ya da Hayır.` });
      if (oge.tip === 'tarih' && c.deger !== '' && !TARIH.test(c.deger)) hatalar.push({ anahtar, mesaj: `${oge.baslik}: tarih girin.` });
      if (oge.tip === 'saat' && c.deger !== '' && !SAAT.test(c.deger)) hatalar.push({ anahtar, mesaj: `${oge.baslik}: saat girin (SS:DD).` });
    } else if (oge.tur === 'kontrol-maddeleri' && 'maddeler' in c && c.maddeler.length > oge.maddeler.length) {
      hatalar.push({ anahtar, mesaj: 'Madde sayısı şablondan fazla.' });
    } else if (oge.tur === 'kontrol-maddeleri' && 'maddeler' in c && !oge.udVar && c.maddeler.some((m) => m.cevap === 'ud')) {
      hatalar.push({ anahtar, mesaj: `${oge.baslik}: bu listede UD seçilemez.` });
    } else if (oge.tur === 'puan-tablosu' && 'puanlar' in c && c.puanlar.some((p) => p !== null && (p < 1 || p > oge.olcek))) {
      hatalar.push({ anahtar, mesaj: `${oge.baslik}: puan 1-${oge.olcek} arası.` });
    } else if (oge.tur === 'tablo' && 'satirlar' in c && (c.satirlar.length > oge.satirEnCok || c.satirlar.some((s) => s.length !== oge.sutunlar.length))) {
      hatalar.push({ anahtar, mesaj: `${oge.baslik}: satır ya da sütun sayısı uymuyor.` });
    } else if (oge.tur === 'tablo' && 'satirlar' in c && !basiliSatirlarUyar(oge, c.satirlar)) {
      hatalar.push({ anahtar, mesaj: `${oge.baslik}: basılı satır değiştirilemez.` });
    } else if (oge.tur === 'ek' && 'ekler' in c && c.ekler.length > 0) {
      hatalar.push({ anahtar, mesaj: `${oge.baslik}: dosya cevapla yazılmaz.` });
    } else if (oge.tur === 'izgara' && 'hucreler' in c) {
      const acik = doldurulanHucreler(oge);
      if (Object.keys(c.hucreler).some((h) => !acik.has(h))) hatalar.push({ anahtar, mesaj: `${oge.baslik}: doldurulmayan hücreye yazılamaz.` });
    }
  }
  if (!tam) return hatalar;
  const { gizli } = kurallariUygula(icerik.ogeler, cevaplar);
  for (const oge of icerik.ogeler) {
    // Koşulla gizlenen öğe sorulmaz; hesaplanan alanı dolduran yazamaz.
    if (gizli.has(oge.anahtar) || (oge.tur === 'alan' && oge.hesap != null)) continue;
    const c = cevaplar[oge.anahtar];
    if ((oge.tur === 'alan' || oge.tur === 'bagli-alan') && oge.zorunlu && bosMu(c)) hatalar.push({ anahtar: oge.anahtar, mesaj: `${oge.baslik} zorunlu.` });
    if (oge.tur === 'ek' && oge.zorunlu === true && (ekSayilari.get(oge.anahtar) ?? 0) === 0) hatalar.push({ anahtar: oge.anahtar, mesaj: `${oge.baslik}: en az bir dosya ekleyin.` });
    if (oge.tur === 'kontrol-maddeleri') {
      const m = c !== undefined && 'maddeler' in c ? c.maddeler : [];
      oge.maddeler.forEach((madde, i) => {
        const cevap = m[i];
        if (cevap?.cevap == null) hatalar.push({ anahtar: oge.anahtar, mesaj: `"${madde}" cevaplanmadı.` });
        else if (cevap.cevap === 'uygun-degil' && cevap.aciklama === null) hatalar.push({ anahtar: oge.anahtar, mesaj: `"${madde}" uygun değil: açıklama zorunlu.` });
      });
    }
    if (oge.tur === 'puan-tablosu') {
      const p = c !== undefined && 'puanlar' in c ? c.puanlar : [];
      if (p.length !== oge.olcutler.length || p.some((x) => x === null)) hatalar.push({ anahtar: oge.anahtar, mesaj: `${oge.baslik}: bütün ölçütleri puanlayın.` });
    }
  }
  return hatalar;
}

function cevapTuruUyar(oge: Oge, c: OgeCevabi): boolean {
  switch (oge.tur) {
    case 'alan': return 'deger' in c;
    case 'bagli-alan': return 'bagli' in c;
    case 'kontrol-maddeleri': return 'maddeler' in c;
    case 'puan-tablosu': return 'puanlar' in c;
    case 'tablo': return 'satirlar' in c;
    case 'faaliyet-tablosu': return 'faaliyetler' in c;
    case 'ek': return 'ekler' in c;
    case 'izgara': return 'hucreler' in c;
    case 'sabit-metin': case 'bolum-basligi': case 'imza-kutulari': return false;
  }
}

// Ek yalnız şablonun ek öğesine bağlanır ve öğenin "en çok" sayısını aşmaz.
export function ekReddi(icerik: SablonIcerigi, ogeAnahtari: string, bagliSayi: number): string | null {
  const oge = icerik.ogeler.find((o) => o.anahtar === ogeAnahtari);
  if (oge?.tur !== 'ek') return 'Bu alana dosya eklenmez.';
  return bagliSayi >= oge.enCok ? `${oge.baslik}: en çok ${String(oge.enCok)} dosya eklenir.` : null;
}

export type KayitDurumu = 'taslak' | 'onay-bekliyor' | 'geri-gonderildi' | 'onaylandi';

// Onaylanan kayıt kilitlidir; düzeltme yeni kayıttır.
// Kayda bağlı açılan formda kaynağı o kaydın türü olan bağlı alanlar o kayıtla dolu gelir (iş emrinden açılan formda "İş emri").
export function baglamCevaplari(icerik: SablonIcerigi, baglam: KayitBaglami | null): Record<string, OgeCevabi> {
  const sonuc: Record<string, OgeCevabi> = {};
  // Uygunsuzluğu seçen bağlı alan yoktur.
  if (baglam === null || baglam.tur === 'ncr') return sonuc;
  for (const o of icerik.ogeler) {
    if (o.tur === 'bagli-alan' && BAGLI_TUR[o.kaynak] === baglam.tur) sonuc[o.anahtar] = { bagli: { id: baglam.id, ad: baglam.ad } };
  }
  return sonuc;
}

export function yazmaReddi(durum: KayitDurumu, hazirlayanId: number, kisiId: number): string | null {
  if (durum === 'onaylandi') return 'Onaylanan form değiştirilemez; düzeltme için yeni kayıt açın.';
  if (durum === 'onay-bekliyor') return 'Onay bekleyen form değiştirilemez; önce geri gönderilmeli.';
  if (hazirlayanId !== kisiId) return 'Formu yalnız hazırlayan değiştirebilir.';
  return null;
}

// Rol listesi boşsa işlemi olan herkes; doluysa yalnız listedeki roller. Yönetici rolü bayraklıdır, listeye takılmaz.
const listedeMi = (kisiRolleri: readonly number[], liste: readonly number[], yonetici: boolean): boolean =>
  yonetici || liste.length === 0 || kisiRolleri.some((r) => liste.includes(r));

// Onay yalnız onay bekleyen formda; kişi kendi hazırladığını onaylayamaz ve geri gönderemez.
export function onayReddi(
  durum: KayitDurumu, hazirlayanId: number, kisiId: number, kisiRolleri: readonly number[], onaylayanRoller: readonly number[], yonetici = false,
): string | null {
  if (durum !== 'onay-bekliyor') return 'Form onay beklemiyor.';
  if (hazirlayanId === kisiId) return 'Kendi hazırladığınız formu onaylayamazsınız.';
  if (!listedeMi(kisiRolleri, onaylayanRoller, yonetici)) return 'Bu formu onaylama yetkiniz yok.';
  return null;
}

// Uç formlar.doldur işlemini ayrıca ister; liste yalnız daraltır, kendi başına yetki vermez.
export function dolduranRolReddi(kisiRolleri: readonly number[], dolduranRoller: readonly number[], yonetici = false): string | null {
  return listedeMi(kisiRolleri, dolduranRoller, yonetici) ? null : 'Bu formu doldurma yetkiniz yok.';
}

// 4893: doldurulan formu dolduran, onaylayan, onaylayabilen ve yönetici okur; şablon başka rollere ya da herkese açabilir.
// Boş gören listesi kimseye açmaz (dolduran ve onaylayan listelerinin tersine): seçim unutulursa form kapalı kalır.
export interface FormOkuru { kisiId: number; roller: readonly number[]; yonetici: boolean; onaylar: boolean }
export interface SablonGorunurlugu { herkesGorur: boolean; gorenRoller: readonly number[]; onaylayanRoller: readonly number[] }
export function sablonKayitlariniOkur(o: FormOkuru, s: SablonGorunurlugu): boolean {
  return o.yonetici || s.herkesGorur || o.roller.some((r) => s.gorenRoller.includes(r)) || (o.onaylar && listedeMi(o.roller, s.onaylayanRoller, false));
}
export function kayitOkur(o: FormOkuru, s: SablonGorunurlugu, hazirlayanId: number, onaylayanId: number | null): boolean {
  return hazirlayanId === o.kisiId || onaylayanId === o.kisiId || sablonKayitlariniOkur(o, s);
}

// Yayımlanmış formda seçim eski kayıtlara da işler: okuyabilenlere biri katılıyorsa genişlemedir. "Kim onaylar" boşken onay yetkisi
// olan her rol okur, bu yüzden listeyi boşaltmak da genişletir. Onaylayandan görene taşınan rol de sayılır: onay yetkisi yoksa okumuyordu.
export function okuyanGenisler(eski: SablonGorunurlugu, yeni: SablonGorunurlugu): boolean {
  if (eski.herkesGorur) return false;
  if (yeni.herkesGorur || yeni.gorenRoller.some((r) => !eski.gorenRoller.includes(r))) return true;
  if (eski.onaylayanRoller.length === 0) return false;
  return yeni.onaylayanRoller.length === 0 || yeni.onaylayanRoller.some((r) => !eski.onaylayanRoller.includes(r) && !eski.gorenRoller.includes(r));
}

export const KISISEL_ONAYLAYAN = 'Kişisel bilgili formda "Kim onaylar" seçilir; boş kalırsa doldurulan formu onay yetkisi olan bütün roller okur.';

export const bosHucreSayisi = (icerik: SablonIcerigi): number => icerik.ogeler.reduce((n, o) => n + (o.tur === 'izgara' ? doldurulanSayisi(o) : 0), 0);

// Paketteki bölüm uygulamadakiyle birebir değilse ne yapıldığı söylenir; birebirse null.
export function bolumNotu(paket: { kod: string; ad: string }, bolum: { kod: string; ad: string }): string | null {
  return paket.kod === bolum.kod && paket.ad === bolum.ad ? null : `Var olan ${bolum.kod} ${bolum.ad} bölümüne alındı.`;
}

export function doldurmaReddi(
  sablonDurumu: 'taslak' | 'yayinda' | 'arsiv', kisiRolleri: readonly number[], dolduranRoller: readonly number[], yonetici = false,
): string | null {
  if (sablonDurumu !== 'yayinda') return 'Yalnız yayındaki şablon doldurulur.';
  return dolduranRolReddi(kisiRolleri, dolduranRoller, yonetici);
}

// Aynı anahtar iki öğede olamaz; ölçüm tablosunda nominal ve ölçülen birlikte bulunur.
export function sablonHatalari(icerik: SablonIcerigi): string[] {
  const hatalar: string[] = [];
  const gorulen = new Set<string>();
  for (const [sira, oge] of icerik.ogeler.entries()) {
    if (gorulen.has(oge.anahtar)) hatalar.push(`"${oge.anahtar}" anahtarı iki kez kullanılmış.`);
    gorulen.add(oge.anahtar);
    const kural = kuralSorunu(icerik.ogeler, sira);
    if (kural !== null) hatalar.push(`${oge.baslik}: ${kural}`);
    if (oge.tur === 'alan' && (oge.tip === 'secim' || oge.tip === 'coklu') && oge.secenekler.length === 0) hatalar.push(`${oge.baslik}: seçenek girin.`);
    if (oge.tur === 'tablo') {
      const turler = oge.sutunlar.map((s) => s.tur);
      const olcum = turler.includes('olculen') || turler.includes('nominal');
      if (olcum && !(turler.includes('olculen') && turler.includes('nominal') && (turler.includes('alt-tolerans') || turler.includes('ust-tolerans')))) {
        hatalar.push(`${oge.baslik}: ölçüm tablosunda nominal, ölçülen ve en az bir tolerans sütunu olmalı.`);
      }
    }
  }
  return hatalar;
}

// 4016-3 b: seçim yalnız şablondaki bağlı alan (kendi kaynağı) ya da faaliyet tablosu (sorumlu kişi) için yapılır.
export function secimKaynagi(icerik: SablonIcerigi, ogeAnahtari: string): BagliKaynak | null {
  const o = icerik.ogeler.find((x) => x.anahtar === ogeAnahtari);
  if (o?.tur === 'bagli-alan') return o.kaynak;
  if (o?.tur === 'faaliyet-tablosu') return 'kisi';
  return null;
}

// Kaynağın arama satırından kayıt kimliği ve kayda yazılan ad. Anahtar biçimi kaynağındır: istasyon araması makineyi
// ("makine-<id>"), ölçü aleti araması kalibrasyon formunu açan eylem satırını da verir; bunlar seçilmez.
const KIMLIK_DESENI: Record<BagliKaynak, RegExp> = {
  kisi: /^(\d+)$/, firma: /^(\d+)$/, malzeme: /^(\d+)$/, 'is-emri': /^(\d+)$/, istasyon: /^istasyon-(\d+)$/, 'olcu-aleti': /^alet-(\d+)$/,
};
// Firma kodu olan satırda açıklamanın ilk parçası firma adıdır; kodsuz satırda başlık zaten addır ve ilk parça türdür.
const FIRMA_TURU = new Set(['Müşteri', 'Tedarikçi', 'Müşteri ve tedarikçi']);
const BAGLI_AD_EN_UZUN = 200;
export function secimSatiri(kaynak: BagliKaynak, satir: { anahtar: string; baslik: string; aciklama: string | null }): { id: number; ad: string; aciklama: string | null } | null {
  const parca = KIMLIK_DESENI[kaynak].exec(satir.anahtar);
  const id = parca ? Number(parca[1]) : NaN;
  if (!Number.isSafeInteger(id)) return null;
  const ilk = satir.aciklama?.split(' · ')[0]?.trim() ?? '';
  // Ölçü aletinin başlığı yalnız numaradır; adı boş olabilir ve sertifikalı satırda açıklamada yoktur. Kimliği numara ve türdür
  // (kalibrasyon `AletKimligi`), tür açıklamanın ilk parçasıdır.
  const ek = (kaynak === 'firma' && !FIRMA_TURU.has(ilk)) || kaynak === 'olcu-aleti' ? (ilk === '' ? '' : ` ${ilk}`) : '';
  // Karar 4016-3 b yalnız kod ve adı açar: kaynağın açıklaması (sicil no, görev, yer, sertifika no) dolduranına gitmez.
  return { id, ad: `${satir.baslik}${ek}`.slice(0, BAGLI_AD_EN_UZUN), aciklama: null };
}

// 4102: yeni formun numarası <önek>.<bölüm kodu>.FR.<NNN>. Sıradaki no, aynı başlangıçlı numaraların en büyüğünün bir fazlasıdır;
// başka biçimdeki eski numaralar (3 a: korunurlar) sayılmaz. Boşluklar doldurulmaz: kaldırılan formun numarası yeniden verilmez.
export const NUMARA_HANESI = 3;
export function numaraBasi(onek: string | null, bolumKodu: string): string {
  return `${onek === null ? '' : `${onek}.`}${bolumKodu}.FR.`;
}
export function siradakiNumara(onek: string | null, bolumKodu: string, mevcut: readonly string[]): string {
  const bas = numaraBasi(onek, bolumKodu);
  let enBuyuk = 0;
  for (const kod of mevcut) {
    if (!kod.startsWith(bas)) continue;
    const kalan = kod.slice(bas.length);
    if (/^\d+$/.test(kalan)) enBuyuk = Math.max(enBuyuk, Number(kalan));
  }
  return `${bas}${String(enBuyuk + 1).padStart(NUMARA_HANESI, '0')}`;
}
export const KATEGORI_YOK = 'Form bölümü bulunamadı.';
