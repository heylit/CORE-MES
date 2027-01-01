import { useState } from 'react';
import { EMIR_TURU_ADLARI, type ELLE_SECILEN_TURLER } from '#paylasilan/sozlesme/emir-turleri.ts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import type {
  KarsilamaYolu, SiparisAyrintisi, SiparisBirimi, SiparisBirimleriCevabi, SiparisEkleGovdesi, SiparisGuncelleGovdesi, SiparisRevizyonGovdesi, TeklifProjeSecenegi, TeklifProjeSecenekleriCevabi,
} from '#paylasilan/sozlesme/siparisler.ts';
import {
  CokSatir, Dugme, DurumKutusu, FormBolmesi, FormHucre, FormIzgara, FormKarti, GitBaglantisi, Girdi, HizliGirdi, KalemTablosu, KayitHatasi, KilitliDeger, OnayPenceresi, OzetliForm, Rozet, SayfaIciForm, Secim, YETKI_ADI, useBildirim,
  useLogoRozetleri,
} from '../../ortak/arayuz/index.ts';
import { useAyrilmaUyarisi } from '../../ortak/rota/ayrilma-uyarisi.tsx';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { FirmaKoduSecimi, kayitliKodIpucu, useFirmaKodlari } from '../../ortak/veri/firma-kodlari.tsx';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { useAdetOnayi } from './AdetEtkisiPenceresi.tsx';
import { anahtarlar } from './anahtarlar.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { BAGLI_METNI, BAGLI_ROZETI, BELIRSIZ_SAYI, KARSILAMA_YOLU_ADLARI, belirsizSayi, bosYap, bugun, girdiMetni, gunEkle, gunSayisi, paraBirimiSecenekleri, sayiGirdisi, sayiHatasi, sifirFiyat, tutarMetni } from './gorunum.ts';
import { iadeYerineGiden } from './iade.tsx';
import { useKalemKlavyesi, useSatirYamasi } from './kalem-klavye.ts';
import { YAPISTIRMA_IPUCU, fiyatHatasi, useKalemYapistirma } from './kalem-yapistir.ts';
import { KOD_BAGLANMADI, KalemKodu } from './KalemKodu.tsx';
import { KalemEki } from './KalemEki.tsx';
import { KartArama } from './KartArama.tsx';
import { TeslimTakvimi, ToplamRozeti, takvimAnahtari, takvimdeErkenGun, takvimKalemTermini, type TakvimDegeri } from './TeslimTakvimi.tsx';
import { KART_ONAY_BEKLIYOR, KART_ONAY_IPUCU, type SecilenKart } from './MalzemeSecici.tsx';
import { MusteriArama } from './MusteriArama.tsx';
import { kalemTutari, siparisOzeti } from './siparis-ozeti.ts';
import { useSiparisAkisi } from './SiparisAkisi.tsx';
import { siparisFormuOzeti } from './siparis-formu-ozeti.ts';
import { formPdfIletisi, kayitKlasorunePdfYukle } from './form-pdf-kaydet.ts';
import { siparisDosyaAdi, siparisPdf, siparisPdfIndir, type KagitVerisi } from './siparis-pdf.ts';
import { SayfaBasligi } from './SayfaBasligi.tsx';
import { OdemeSecici, useOdemeListeleri } from './OdemeSecici.tsx';
import { odemeHatasi, odemeMetni, odemeSecimi, vadeGunuOnerisi, type OdemeListeleri, type OdemeSecimi } from './odeme-kosulu.ts';
import { eskiyseYenile, useFiyatGorur, useKorumaliGonderim, useOnaylayabilir } from './yazma.ts';
import './siparisler.css';
import './siparis-formu.css';

// 3429-4 (3429-2 E b): kalem siparişte partilere bölünmez; onayda tek seri emir açılır, bölme üretim emrinde yapılır. Eski kayıtların
// partileri değişmeden geri gider (rotaId null: emir türünün rotası; elle seçilmiş eski rota korunur).
type EmirTuru = (typeof ELLE_SECILEN_TURLER)[number];
interface PartiDegeri { anahtar: number; emirTuru: EmirTuru; adet: string; rotaId: number | null }
let partiSayaci = 0;
const partiAnahtari = (): number => ++partiSayaci;

interface SatirDegeri {
  anahtar: number;
  // Var olan kalemin kimliği; yeni kalemde null. SIP-19: emre bağlı kalem (kilitli) bununla eşlenir, yalnız termini değişir.
  id: number | null;
  kilitli: boolean;
  kart: SecilenKart | null;
  // Kod kutusuna yazılıp henüz karta çözülmemiş kod; null: kutu kartın kodunu gösterir.
  kod: string | null;
  miktar: string;
  birimFiyat: string;
  // Boş: kalem siparişin terminini izler (sunucuya null gider); dolu: kaleme elle verilmiş termin.
  termin: string;
  aciklama: string;
  partiler: PartiDegeri[];
  // 4323 a: teslim takvimi; boşsa kalem tek terminlidir. Doluyken kalemin termini en geç takvim günüdür (elle girilmez).
  takvim: TakvimDegeri[];
  karsilama: KarsilamaYolu;
  // 3438 a: kart ailesinin yürürlükteki revizyonu değilse zorunlu neden.
  eskiRevizyonGerekcesi: string;
  // Seçim yürürlükteki revizyona yönlendiyse kullanıcının seçtiği eski kart; "Eski revizyonu kullan" onu geri getirir.
  eskiOneri: SecilenKart | null;
  // Kayıtlı sürümdeki kartı; sunucu siparişte zaten kayıtlı karta gerekçe sormaz, alan da zorunlu görünmez.
  kayitliKartNo: number | null;
  // 3996 a: seçilen sipariş birimi (miktar ve fiyat o birimde girilir); null: kartın birimi.
  siparisBirimiId: number | null;
  // 4612 a: kalemin projesi: '' siparişin projesi, 'yeni' kaleme ayrı yeni proje, ya da müşterinin bir projesinin numarası.
  proje: string;
}

interface Degerler {
  firma: SecilenFirma | null;
  musteriSiparisNo: string;
  siparisTarihi: string;
  termin: string;
  // 3244 b: terminin sipariş tarihinden gün karşılığı; hangisi yazılırsa öteki hesaplanır.
  terminGun: string;
  paraBirimi: string;
  kdvOrani: string;
  // Kayıtlı metin; 4341: seçiciye dokunulmadıysa aynen gider (Risk r3), dokunulduysa seçimden yazılır.
  odemeKosulu: string;
  odeme: OdemeSecimi;
  odemeDokunuldu: boolean;
  aciklama: string;
  cezaOraniGun: string;
  cezaTavaniOrani: string;
  odemeVadesiGun: string;
  satirlar: SatirDegeri[];
  // SIP-40 (3427-4 a): onaylı siparişin yeni sürümünde zorunlu; taslakta ve yeni siparişte gönderilmez.
  gerekce: string;
  // 4612 a: siparişin projesi: '' yeni proje açılır (kod otomatik), ya da müşterinin bir projesi. Ad boşsa müşteri sipariş no ya da sipariş no.
  proje: string;
  projeAdi: string;
}

let satirSayaci = 0;
const bosSatir = (): SatirDegeri => ({
  anahtar: ++satirSayaci, id: null, kilitli: false, kart: null, kod: null, miktar: '', birimFiyat: '', termin: '', aciklama: '', partiler: [], takvim: [], karsilama: 'uret',
  eskiRevizyonGerekcesi: '', eskiOneri: null, kayitliKartNo: null, siparisBirimiId: null, proje: '',
});

function ilkDegerler(s: SiparisAyrintisi | null, l: OdemeListeleri): Degerler {
  const odeme = { odeme: odemeSecimi(s?.odemeKosulu ?? null, l), odemeDokunuldu: false };
  if (s === null) {
    return { firma: null, musteriSiparisNo: '', siparisTarihi: bugun(), termin: '', terminGun: '', paraBirimi: 'TRY', kdvOrani: '20', odemeKosulu: '', ...odeme, aciklama: '', cezaOraniGun: '', cezaTavaniOrani: '', odemeVadesiGun: '', satirlar: [bosSatir()], gerekce: '', proje: '', projeAdi: '' };
  }
  const baslikProjesi = s.proje?.id ?? null;
  return {
    firma: { id: s.firmaId, ad: s.firmaAd ?? `Firma ${s.firmaId}` },
    musteriSiparisNo: s.musteriSiparisNo ?? '',
    siparisTarihi: s.siparisTarihi,
    termin: s.termin ?? '',
    terminGun: s.termin === null ? '' : String(gunSayisi(s.siparisTarihi, s.termin) ?? ''),
    paraBirimi: s.paraBirimi,
    kdvOrani: girdiMetni(s.kdvOrani),
    odemeKosulu: s.odemeKosulu ?? '',
    ...odeme,
    aciklama: s.aciklama ?? '',
    cezaOraniGun: s.cezaOraniGun === null ? '' : girdiMetni(s.cezaOraniGun),
    cezaTavaniOrani: s.cezaTavaniOrani === null ? '' : girdiMetni(s.cezaTavaniOrani),
    odemeVadesiGun: s.odemeVadesiGun === null ? '' : String(s.odemeVadesiGun),
    satirlar: s.satirlar.map((m) => ({
      anahtar: ++satirSayaci,
      id: m.id,
      kilitli: m.emreBagli,
      kart: {
        no: m.malzemeNo, kod: m.malzemeKodu, ad: m.malzemeAdi ?? m.malzemeKodu ?? `Kart ${m.malzemeNo}`, birim: m.birim, aciklamalar: m.aciklamalar, yerlilikOrani: null, revizyon: m.revizyon,
        ...(m.kartUyarisi == null ? {} : { onayBekliyor: true, uyari: m.kartUyarisi }),
      },
      kod: null,
      // 3996 a: sipariş biriminde girilmiş kalem o birimle açılır.
      miktar: girdiMetni(m.siparisBirimi?.miktar ?? m.miktar),
      birimFiyat: m.siparisBirimi !== null ? (m.siparisBirimi.birimFiyat === null ? '' : girdiMetni(m.siparisBirimi.birimFiyat)) : m.birimFiyat === null ? '' : girdiMetni(m.birimFiyat),
      termin: m.termin === null || m.termin === s.termin ? '' : m.termin,
      aciklama: m.aciklama ?? '',
      // 4322: kalem partisi kısıtı telafiyi kabul etmez; okunan tür elle seçilen türlerdendir.
      partiler: m.partiler.map((p) => ({ anahtar: partiAnahtari(), emirTuru: p.emirTuru as EmirTuru, adet: girdiMetni(p.adet), rotaId: p.rotaId })),
      takvim: (m.teslimTakvimi ?? []).map((t) => ({ anahtar: takvimAnahtari(), id: t.id, adet: girdiMetni(t.adet), termin: t.termin })),
      karsilama: m.karsilama,
      eskiRevizyonGerekcesi: m.eskiRevizyonGerekcesi ?? '',
      eskiOneri: null,
      kayitliKartNo: m.malzemeNo,
      siparisBirimiId: m.siparisBirimi?.id ?? null,
      proje: m.proje === null || m.proje === undefined || m.proje.id === baslikProjesi ? '' : String(m.proje.id),
    })),
    gerekce: '',
    proje: baslikProjesi === null ? '' : String(baslikProjesi),
    projeAdi: '',
  };
}

// Biçim ve iş kuralı sunucuda denetlenir; burada yalnız boş bırakılan zorunlu alan ve belirsiz sayı yakalanır.
// Birim fiyat zorunlu değildir (201 a): fiyatsız kalem açılır, sipariş fiyatlar girilmeden onaylanamaz.
// Sunucu en az REVIZYON_GEREKCESI_EN_AZ (3) harf ister; istemci sözleşmeyi değerle ithal etmez (zod).
const GEREKCE_EN_AZ = 3;
const dogrula = (yeniSurum: boolean, katsayi: (s: SatirDegeri) => number = () => 1) => (d: Degerler): AlanHatalari => {
  const hata: AlanHatalari = {};
  if (yeniSurum && d.gerekce.trim().length < GEREKCE_EN_AZ) hata['gerekce'] = 'Neden değiştiğini yazın (en az 3 harf).';
  if (d.firma === null) hata['firma'] = 'Firma seçin.';
  if (d.siparisTarihi === '') hata['siparisTarihi'] = 'Sipariş tarihi zorunlu.';
  if (d.termin === '') hata['termin'] = 'Termin zorunlu.';
  if (d.paraBirimi.trim() === '') hata['paraBirimi'] = 'Para birimi zorunlu.';
  if (d.kdvOrani.trim() === '') hata['kdvOrani'] = 'KDV oranı zorunlu.';
  for (const alan of ['cezaOraniGun', 'cezaTavaniOrani'] as const) if (belirsizSayi(d[alan])) hata[alan] = BELIRSIZ_SAYI;
  if (d.odemeVadesiGun.trim() !== '' && !/^\d+$/.test(d.odemeVadesiGun.trim())) hata['odemeVadesiGun'] = 'Ödeme vadesi tam gün olmalı.';
  d.satirlar.forEach((s, i) => {
    // Kutuda başka kod yazarken eski kart gönderilmez.
    if (s.kod !== null && s.kod.trim() !== '') hata[`satirlar.${i}.kart`] = KOD_BAGLANMADI;
    else if (s.kart === null) hata[`satirlar.${i}.kart`] = 'Malzeme kartı seçin.';
    if (s.miktar.trim() === '') hata[`satirlar.${i}.miktar`] = 'Miktar zorunlu.';
    else { const h = sayiHatasi(s.miktar); if (h !== undefined) hata[`satirlar.${i}.miktar`] = h; }
    const fh = fiyatHatasi(s.birimFiyat, d.paraBirimi);
    if (fh !== undefined) hata[`satirlar.${i}.birimFiyat`] = fh;
    if (s.takvim.length > 0) {
      const alan = `satirlar.${i}.teslimTakvimi`;
      if (s.takvim.some((t) => t.adet.trim() === '' || t.termin === '')) hata[alan] = 'Her teslim satırına adet ve gün girin ya da satırı silin.';
      else if (s.takvim.some((t) => belirsizSayi(t.adet))) hata[alan] = BELIRSIZ_SAYI;
      else if (s.miktar.trim() !== '' && !belirsizSayi(s.miktar) && Math.round(binde(s.miktar) * katsayi(s)) !== s.takvim.reduce((t, x) => t + binde(x.adet), 0)) {
        hata[alan] = 'Teslim takviminin toplamı kalem miktarına eşit olmalı.';
      }
    }
    if (s.karsilama !== 'uret') return;
    if (s.partiler.some((p) => p.adet.trim() === '')) hata[`satirlar.${i}.partiler`] = 'Parti adedini girin ya da partiyi silin.';
    else if (s.partiler.some((p) => belirsizSayi(p.adet))) hata[`satirlar.${i}.partiler`] = BELIRSIZ_SAYI;
    else if (s.partiler.length > 0 && s.miktar.trim() !== '' && !belirsizSayi(s.miktar) && Math.round(binde(s.miktar) * katsayi(s)) !== s.partiler.reduce((t, p) => t + binde(p.adet), 0)) {
      hata[`satirlar.${i}.partiler`] = yeniSurum ? 'Parti adetlerinin toplamı kalem miktarına eşit olmalı.' : 'Miktar eski partilerle tutmuyor; "Partileri kaldır" ile kalemi tek seri emre çevirin.';
    }
  });
  return hata;
};

// 3429-3 F: onayda yalnız "Üret" kalemi emir açar; öteki yollar emir açmaz, partiler gönderilmez.
// Sunucu yalnız mamul ve yarı mamul kartında emir açar (UE-SA-02); türü bilinen öteki kartta "Üret" sunulmaz, varsayılan "Stoktan"dır.
// "Üret"te ipucu yazılmaz: üretim çeşidi bloğu emrin nasıl açılacağını söyler.
const URETILEN_TURLER: readonly string[] = ['mamul', 'yarimamul'];
const uretilmezKart = (k: SecilenKart | null): boolean => k?.tur !== undefined && !URETILEN_TURLER.includes(k.tur);
const KARSILAMA_SECENEKLERI = (Object.keys(KARSILAMA_YOLU_ADLARI) as KarsilamaYolu[]).map((y) => ({ deger: y, baslik: KARSILAMA_YOLU_ADLARI[y] }));
const karsilamaSecenekleri = (k: SecilenKart | null) => (uretilmezKart(k) ? KARSILAMA_SECENEKLERI.filter((o) => o.deger !== 'uret') : KARSILAMA_SECENEKLERI);
const KARSILAMA_IPUCU: Record<KarsilamaYolu, string | null> = {
  uret: null,
  stok: 'Emir açılmaz; onayda eldeki stok kadar depoya ayırma isteği açılır. Eksik kalan için istek açılmaz.',
  'satin-al': 'Emir açılmaz; onayda satın almanın ön talep listesine düşer, talebi satın alma açar.',
};

// SIP-18 sunucuda da denetler; eski partili kalemde miktar değişince ekranda parti düzenleyicisi olmadığı için çıkış "Partileri kaldır"dır.
const binde = (v: string): number => Math.round(Number(sayiGirdisi(v)) * 1000);

// Tek partili ya da tek teslimli kalemde o satır kalemin bütünüdür: onaylı siparişte adet yazılınca birlikte değişir, ayrıca sorulmaz.
function tekSatirlar(s: SatirDegeri, miktar: string, katsayi: number): Partial<SatirDegeri> {
  if (miktar.trim() === '' || belirsizSayi(miktar)) return { miktar };
  const adet = String(Math.round(binde(miktar) * katsayi) / 1000).replace('.', ',');
  return {
    miktar,
    ...(s.partiler.length === 1 ? { partiler: s.partiler.map((p) => ({ ...p, adet })) } : {}),
    ...(s.takvim.length === 1 ? { takvim: s.takvim.map((t) => ({ ...t, adet })) } : {}),
  };
}

// Listenin bütününe verilen reddin kutusu yoktur; formun başında yazar.
const alanEsle = (alan: string): string | null => (alan === 'firmaId' ? 'firma' : alan === 'satirlar' ? null : alan.replace(/^(satirlar\.\d+)\.malzemeNo$/, '$1.kart'));

// Ceza ve vade fiyat görme yetkisinin parçasıdır (3401-2 a): göremeyen göndermez (null), sunucu kayıttakini korur.
const odemeKosuluMetni = (d: Degerler, l: OdemeListeleri): string | null => (d.odemeDokunuldu ? odemeMetni(d.odeme, l) : bosYap(d.odemeKosulu));

// 4612 a: seçenekler müşterinin açık projeleridir; kayıtlı seçim (listeden düşmüş olsa da) kaybolmaz.
function projeSecenekleri(liste: readonly TeklifProjeSecenegi[], kayitli: readonly (TeklifProjeSecenegi | null | undefined)[]) {
  const tum = [...liste];
  for (const p of kayitli) if (p != null && !tum.some((x) => x.id === p.id)) tum.push(p);
  return tum.map((p) => ({ deger: String(p.id), baslik: `${p.kod} · ${p.ad}` }));
}

// Onaylı siparişin yeni sürümü projeyi değiştirmez (sözleşmesinde yok); yalnız yeni sipariş ve taslak düzenleme gönderir.
function projeGovdesi(d: Degerler) {
  return {
    ...(d.proje === '' ? {} : { projeId: Number(d.proje) }),
    ...(d.projeAdi.trim() === '' ? {} : { projeAdi: d.projeAdi.trim() }),
  };
}
const kalemProjesi = (s: SatirDegeri) => (s.proje === 'yeni' ? { ayriProje: true } : s.proje === '' ? {} : { projeId: Number(s.proje) });

function govdeKur(d: Degerler, ticariSartGorur: boolean, l: OdemeListeleri, yeniSurum = false) {
  return {
    firmaId: d.firma?.id ?? 0,
    ...(yeniSurum ? {} : projeGovdesi(d)),
    musteriSiparisNo: bosYap(d.musteriSiparisNo),
    siparisTarihi: d.siparisTarihi,
    termin: d.termin,
    paraBirimi: d.paraBirimi.trim().toUpperCase(),
    kdvOrani: sayiGirdisi(d.kdvOrani),
    odemeKosulu: odemeKosuluMetni(d, l),
    aciklama: bosYap(d.aciklama),
    // Boş ceza alanı "ceza yok" demektir (177-179 a: tutar ya da ceza yoksa taban ağırlık); sıfır uydurulmaz.
    cezaOraniGun: !ticariSartGorur || d.cezaOraniGun.trim() === '' ? null : sayiGirdisi(d.cezaOraniGun),
    cezaTavaniOrani: !ticariSartGorur || d.cezaTavaniOrani.trim() === '' ? null : sayiGirdisi(d.cezaTavaniOrani),
    // Boş vade null gider; proje maliyeti onu eksik sayar, plan sırası vadeyi okumaz (205 a, E-9).
    odemeVadesiGun: !ticariSartGorur || d.odemeVadesiGun.trim() === '' ? null : Number(d.odemeVadesiGun.trim()),
    satirlar: d.satirlar.map((s) => ({
      ...(s.id === null ? {} : { id: s.id }),
      malzemeNo: s.kart?.no ?? 0,
      miktar: sayiGirdisi(s.miktar),
      // Fiyatı görmeyen boş gönderir; sunucu taslaktaki fiyatı korur.
      birimFiyat: s.birimFiyat.trim() === '' ? null : sayiGirdisi(s.birimFiyat),
      termin: s.takvim.length > 0 || s.termin === '' || s.termin === d.termin ? null : s.termin,
      aciklama: bosYap(s.aciklama),
      // Onaylı siparişin yeni sürümünde yalnız teslim adetleri değişir; takvimi olmayan kaleme takvim eklenmez.
      ...(!yeniSurum || s.takvim.length > 0 ? { teslimTakvimi: s.takvim.map((t) => ({ ...(t.id === null ? {} : { id: t.id }), adet: sayiGirdisi(t.adet), termin: t.termin })) } : {}),
      partiler: s.karsilama === 'uret' ? s.partiler.map((p) => ({ emirTuru: p.emirTuru, adet: sayiGirdisi(p.adet), rotaId: p.rotaId })) : [],
      karsilama: s.karsilama,
      ...(eskiRevizyonda(s.kart) ? { eskiRevizyonGerekcesi: bosYap(s.eskiRevizyonGerekcesi) } : {}),
      ...(s.siparisBirimiId === null ? {} : { siparisBirimiId: s.siparisBirimiId }),
      ...(yeniSurum ? {} : kalemProjesi(s)),
    })),
  } satisfies SiparisEkleGovdesi;
}

const eskiRevizyonda = (k: SecilenKart | null): boolean => k?.revizyon?.yururlukte === false;
const etiketli = (kod: string | null, etiket: string | null | undefined) => `${kod ?? ''}${etiket ? ` (${etiket})` : ''}`.trim();

// 3996 a: kalemde seçilebilen sipariş birimleri: temel birimi kartın birimi olan aktifler; kalemde kayıtlı olan pasifse de kalır.
const kucuk = (b: string | null | undefined): string => (b ?? '').trim().toLocaleLowerCase('tr');
const kartBirimleri = (birimler: readonly SiparisBirimi[], s: SatirDegeri): SiparisBirimi[] =>
  s.kart?.birim == null ? [] : birimler.filter((b) => kucuk(b.temelBirim) === kucuk(s.kart?.birim) && (b.aktif || b.id === s.siparisBirimiId));
const temelKarsilik = (miktar: string, katsayi: string): string | null => {
  if (miktar.trim() === '' || belirsizSayi(miktar)) return null;
  const n = Number(sayiGirdisi(miktar)) * Number(katsayi);
  return Number.isFinite(n) ? n.toLocaleString('tr-TR', { maximumFractionDigits: 3 }) : null;
};

const TERMINLER = ['15', '30', '45', '60'].map((g) => ({ deger: g, ad: g }));

interface FormOzellikleri {
  // null: yeni sipariş; dolu: taslak düzenleme ya da (yeniSurum) onaylı siparişin yeni sürümü.
  siparis: SiparisAyrintisi | null;
  yeniSurum?: boolean;
  odemeListeleri: OdemeListeleri;
  // 4423: verilirse yeni sipariş listenin sayfasında açılmıştır: başlıkta kapatma düğmesi, Vazgeç ve kapatma bunu çağırır.
  kapat?: () => void;
}

// SIP-40, SIP-79: onaylı siparişte müşteri, sipariş tarihi, para birimi, kalem, malzeme, parti türü ve teslim günleri değişmez; adet,
// fiyat, termin, açıklama ve ticari şartlar değişir, kayıt gerekçeyle yeni sürüm olur. Adet değişince önce emirlere etkisi sorulur.
function Form({ siparis, yeniSurum = false, odemeListeleri, kapat }: FormOzellikleri) {
  const gezin = useNavigate();
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ekle = useKorumaliGonderim();
  const fiyatGorur = useFiyatGorur();
  const ortakDosyalarVar = useYetki().var('sayfa.ortak-dosyalar');
  const [acilisSurumu] = useState(siparis?.surum ?? null);
  // 3399 a: firma kodu sipariş numarasını belirler; yalnız açılışta seçilir.
  const { varsayilan: varsayilanFirmaKodu, kodlar: firmaKodlari } = useFirmaKodlari();
  const [secilenFirmaKodu, firmaKoduYaz] = useState<string | null>(null);
  const firmaKodu = siparis === null ? (secilenFirmaKodu ?? varsayilanFirmaKodu) : siparis.firmaKodu;

  const birimSorgusu = useQuery({ queryKey: anahtarlar.siparisBirimleri, queryFn: () => api.get<SiparisBirimleriCevabi>('/siparisler/siparis-birimleri') });
  const birimler = birimSorgusu.data?.birimler ?? [];
  const birimBul = (id: number | null): SiparisBirimi | undefined => (id === null ? undefined : birimler.find((b) => b.id === id));
  const katsayi = (s: SatirDegeri): number => Number(birimBul(s.siparisBirimiId)?.katsayi ?? 1);

  const { sor, pencere: adetPenceresi } = useAdetOnayi();
  // Yalnız ipucu: alt sınırı sunucu denetler, okunamazsa form çalışmaya devam eder.
  const akis = useSiparisAkisi({ id: siparis?.id ?? 0, durum: yeniSurum && siparis !== null ? siparis.durum : 'taslak' });
  const sevkEdilen = new Map((akis.data?.kalemler ?? []).map((k) => [k.id, { yerine: iadeYerineGiden(k.iade), siparisin: k.sevkEdilen - iadeYerineGiden(k.iade) }]));

  const form = useForm<Degerler, SiparisAyrintisi | null>({
    ilk: ilkDegerler(siparis, odemeListeleri),
    dogrula: (d) => {
      const hata = dogrula(yeniSurum, katsayi)(d);
      const odeme = d.odemeDokunuldu ? odemeHatasi(d.odeme, odemeListeleri) : null;
      return odeme === null ? hata : { ...hata, odemeSure: odeme };
    },
    alanEsle,
    hataIletisi: 'Sipariş kaydedilemedi.',
    kaydet: (d) => {
      const govde = govdeKur(d, fiyatGorur, odemeListeleri, yeniSurum);
      if (siparis === null || acilisSurumu === null) return ekle<SiparisAyrintisi>('/siparisler/ekle', firmaKodu === null ? govde : { ...govde, firmaKodu });
      if (yeniSurum) {
        return sor((adetOnayi) => api.post<SiparisAyrintisi>(`/siparisler/${siparis.id}/yeni-surum`, {
          ...govde, surum: acilisSurumu, gerekce: d.gerekce.trim(), ...(adetOnayi === undefined ? {} : { adetOnayi }),
        } satisfies SiparisRevizyonGovdesi));
      }
      return api.post<SiparisAyrintisi>(`/siparisler/${siparis.id}/guncelle`, { ...govde, surum: acilisSurumu } satisfies SiparisGuncelleGovdesi);
    },
    basarili: (cevap) => {
      if (cevap === null) return;
      istemci.setQueryData(anahtarlar.siparis(cevap.id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.siparisListeleri });
      if (yeniSurum) {
        for (const queryKey of [anahtarlar.siparisSurumleri(cevap.id), anahtarlar.siparisAkisi(cevap.id), anahtarlar.siparisAcilisi(cevap.id)]) void istemci.invalidateQueries({ queryKey });
      }
      bildir('tamam', siparis === null ? 'Sipariş taslağı açıldı.' : yeniSurum ? 'Yeni sürüm kaydedildi.' : 'Sipariş güncellendi.');
      void gezin(`/siparisler/${cevap.id}`);
      // 4026: kayıttan sonra formun PDF'i siparişin klasörüne eklenir; fiyatı görmeyenin fiyatsız PDF'i klasördeki sürümün üstüne yazılmaz.
      if (fiyatGorur) {
        const veri = { ...kagit(), no: cevap.no, onaylayan: cevap.onaylayan ?? null };
        kayitKlasorunePdfYukle('siparis', cevap.id, siparisDosyaAdi(veri), () => siparisPdf(veri, cevap.id), ortakDosyalarVar).then(
          (s) => { const { ton, metin } = formPdfIletisi('Sipariş formunun', 'sipariş', s); bildir(ton, metin); },
          (h: unknown) => { bildir('hata', `Sipariş formunun PDF'i Ortak Dosyalar'a eklenemedi: ${hataIletisi(h, 'bilinmeyen hata')}`); },
        );
      }
    },
    hatada: (hata) => { if (siparis !== null) eskiyseYenile(istemci, anahtarlar.siparis(siparis.id), hata); },
  });
  const d = form.degerler;
  const [ilkDegerMetni] = useState(() => JSON.stringify(form.degerler));
  const [ilkMiktarlar] = useState(() => new Map(form.degerler.satirlar.map((s) => [s.id, s.miktar])));
  const [kapatmaSoruyor, kapatmaSoruyorYaz] = useState(false);
  // Logo'ya gitmiş siparişte yeni sürüm Logo'ya gitmez; kaydetmeden önce söylenir (sürüm geçmişinde de işaretlenir).
  const logo = useLogoRozetleri('satis-siparisi', siparis === null ? [] : [siparis.id], yeniSurum);
  const logoda = siparis !== null && logo.durum(siparis.id)?.durum === 'logoda';

  const firmaId = d.firma?.id ?? null;
  const projeListesi = useQuery({
    queryKey: anahtarlar.teklifProjeSecenekleri(firmaId ?? 0),
    queryFn: () => api.get<TeklifProjeSecenekleriCevabi>(`/siparisler/teklifler/proje-secenekleri?firmaId=${String(firmaId)}`),
    enabled: firmaId !== null && !yeniSurum,
  });
  // Firma değişirse önceki müşterinin projeleri seçilemez: başlık ve kalemler yeni projeye döner.
  const kayitliProjeler = firmaId !== null && firmaId === siparis?.firmaId ? [siparis.proje, ...siparis.satirlar.map((m) => m.proje)] : [];
  const projeler = projeSecenekleri(projeListesi.data?.projeler ?? [], kayitliProjeler);
  const firmaSec = (f: SecilenFirma | null) => form.degistir({
    firma: f, proje: f?.id === d.firma?.id ? d.proje : '', satirlar: f?.id === d.firma?.id ? d.satirlar : d.satirlar.map((s) => ({ ...s, proje: s.kilitli ? s.proje : '' })),
  });
  const satirDegistir = useSatirYamasi(d.satirlar, (satirlar) => form.degistir({ satirlar }));
  const kartSec = (i: number, s: SatirDegeri) => (kart: SecilenKart, eski?: SecilenKart) => {
    klavye.secildi(i);
    satirDegistir(i, { ...(uretilmezKart(kart) && s.karsilama === 'uret' ? { karsilama: 'stok', partiler: [] } : {}), kart, kod: null, eskiOneri: eski ?? null });
  };
  const bosMu = (i: number) => { const s = d.satirlar[i]; return s === undefined || (s.kart === null && (s.kod ?? '').trim() === '' && s.miktar.trim() === ''); };
  const klavye = useKalemKlavyesi({
    adet: d.satirlar.length, kalemEkle: yeniSurum ? null : () => form.degistir({ satirlar: [...d.satirlar, bosSatir()] }),
    bosMu,
  });
  const yapistir = useKalemYapistirma({
    satirlar: d.satirlar, yaz: (satirlar) => form.degistir({ satirlar }), bosMu, paraBirimi: d.paraBirimi, yerlesti: klavye.miktaraOdakla,
    kur: (k) => ({ ...bosSatir(), kod: k.kod === '' ? null : k.kod, miktar: k.miktar, birimFiyat: fiyatGorur ? k.fiyat : '' }),
  });
  const projeAdi = (deger: string) => (deger === 'yeni' ? 'Ayrı yeni proje' : projeler.find((p) => p.deger === deger)?.baslik ?? '—');
  const geri = siparis === null ? '/siparisler' : `/siparisler/${siparis.id}`;
  // Gün yazılınca tarih, tarih yazılınca gün hesaplanır; sipariş tarihi değişince tarih kalır, gün yeniden hesaplanır.
  const gunYaz = (metin: string) => {
    const gun = /^\d{1,4}$/.test(metin.trim()) ? Number(metin.trim()) : null;
    form.degistir({ terminGun: metin, ...(gun !== null && d.siparisTarihi !== '' ? { termin: gunEkle(d.siparisTarihi, gun) } : {}) });
  };
  const tarihYaz = (termin: string) => form.degistir({ termin, terminGun: String(gunSayisi(d.siparisTarihi, termin) ?? '') });
  const siparisTarihiYaz = (siparisTarihi: string) => form.degistir({ siparisTarihi, terminGun: String(gunSayisi(siparisTarihi, d.termin) ?? '') });
  const kayitliMiktar = (s: SatirDegeri): string | undefined => ilkMiktarlar.get(s.id);
  const ozet = siparisOzeti(d.satirlar, d.kdvOrani);
  const pb = d.paraBirimi.trim().toUpperCase();
  const odemeMetniSimdi = odemeKosuluMetni(d, odemeListeleri);
  const sozlesme = [
    d.cezaOraniGun.trim() === '' ? null : `ceza günde %${d.cezaOraniGun.trim()}`, d.odemeVadesiGun.trim() === '' ? null : `vade ${d.odemeVadesiGun.trim()} gün`,
    odemeMetniSimdi, d.aciklama.trim() === '' ? null : 'açıklama var',
  ].filter((x) => x !== null);
  // Telefonda boş bölüm formu uzatmasın; geniş ekranda açık durur, fazladan tıklama istemez.
  const [sozlesmeAcik, sozlesmeAcikYaz] = useState(() => typeof window.matchMedia !== 'function' || !window.matchMedia('(max-width: 767px)').matches);
  const [pdfHazirlaniyor, pdfHazirlaniyorYaz] = useState(false);
  const kagit = (): KagitVerisi => ({
    no: siparis?.no ?? null, firma: d.firma?.ad ?? null, musteriSiparisNo: d.musteriSiparisNo, siparisTarihi: d.siparisTarihi, termin: d.termin,
    paraBirimi: d.paraBirimi, kdvOrani: d.kdvOrani, odemeKosulu: odemeMetniSimdi ?? '', odemeVadesiGun: d.odemeVadesiGun, aciklama: d.aciklama, ozet, fiyatGorur,
    kalemler: d.satirlar.map((s) => ({
      kod: s.kart?.kod ?? null, ad: s.kart?.ad ?? 'Kart seçilmedi', miktar: s.miktar, birim: birimBul(s.siparisBirimiId)?.ad ?? s.kart?.birim ?? null, birimFiyat: s.birimFiyat,
      termin: takvimKalemTermini(s.takvim) ?? (s.termin === '' ? null : s.termin), aciklama: s.aciklama,
    })),
  });
  const pdfIndir = () => {
    pdfHazirlaniyorYaz(true);
    siparisPdfIndir(kagit(), siparis?.id ?? null)
      .catch((h: unknown) => { bildir('hata', `PDF hazırlanamadı: ${hataIletisi(h, 'bilinmeyen hata')}`); })
      .finally(() => { pdfHazirlaniyorYaz(false); });
  };

  const baslik = siparis === null ? 'Yeni satış siparişi' : yeniSurum ? `Yeni sürüm: ${siparis.no}` : `Düzenle: ${siparis.no}`;
  const aciklama = siparis === null
    ? 'Teklif süreci olmadan doğrudan sipariş taslağı açın; onaydan sonra değişiklik yeni sürümle yapılır.'
    : yeniSurum ? 'Adet, fiyat, termin, açıklama ve ticari şartlar değişir; adet değişirse kaydetmeden önce üretim emirlerine etkisi gösterilir. Eski hâl sürüm geçmişinde kalır.' : 'Yalnız taslak sipariş düzenlenir.';
  // Sayfa içi formda kapatma tek tıktır; yazılmış sipariş sorulmadan silinmesin.
  const degisti = JSON.stringify(form.degerler) !== ilkDegerMetni;
  useAyrilmaUyarisi(baslik, degisti);
  const kapatSor = () => { if (kapat === undefined) return; if (degisti) kapatmaSoruyorYaz(true); else kapat(); };
  const govde = (
      <OzetliForm
        sayfada
        ozet={siparisFormuOzeti({ d, hatalar: dogrula(yeniSurum, katsayi)(d), tutar: ozet, paraBirimi: pb, odeme: odemeMetniSimdi, fiyatGorur, yeniSurum, yeni: siparis === null })}
        gonder={() => { form.gonder(); }} vazgec={() => { if (kapat === undefined) void gezin(geri); else kapatSor(); }}
        suruyor={form.gonderiliyor} hataNo={form.hataNo} kaydetAdi={siparis === null ? 'Taslak aç' : yeniSurum ? 'Yeni sürümü kaydet' : 'Kaydet'}
        ekDugme={<Dugme simge="download" yukleniyor={pdfHazirlaniyor} onClick={pdfIndir}>PDF indir</Dugme>}
      >
        <div className="tc-sp-form tc-sp-form-yogun">
        {yeniSurum && logoda && (
          <p className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status"><strong>Sipariş Logo'da</strong> Kaydedince Logo'daki kaydı elle güncellemeniz gerekir.</p>
        )}
        <KayitHatasi ileti={form.genelHata === null ? null : form.eskiSurum ? 'Kayıt başkası tarafından değişti, yeniden yükleyin.' : form.genelHata} />
        <FormKarti simge="building" baslik="Sipariş bilgileri">
          <FormIzgara>
            <FormHucre genislik="yarim" git="musteri">
              {yeniSurum
                ? <Girdi etiket="Müşteri" value={d.firma?.ad ?? ''} disabled readOnly />
                : <MusteriArama deger={d.firma} degistir={firmaSec} {...(form.hata('firma') === undefined ? {} : { hata: form.hata('firma') })} />}
            </FormHucre>
            <FormHucre genislik={firmaKodlari.length === 0 ? 'orta' : 'kisa'} git="musteri-no"><Girdi etiket="Müşteri sipariş no" autoComplete="off" {...form.alan('musteriSiparisNo')} /></FormHucre>
            <FormHucre genislik="kisa" git="siparis-tarihi"><Girdi etiket="Sipariş tarihi" type="date" required={!yeniSurum} disabled={yeniSurum} {...form.alan('siparisTarihi')} onChange={(o) => siparisTarihiYaz(o.target.value)} /></FormHucre>
            {firmaKodlari.length > 0 && (
              <FormHucre genislik="kisa">
                <FirmaKoduSecimi deger={firmaKodu} degistir={firmaKoduYaz} kilitli={siparis !== null} {...(siparis === null ? {} : { ipucu: kayitliKodIpucu('Sipariş', siparis.no, siparis.firmaKodu) })} />
              </FormHucre>
            )}
            <FormHucre genislik="yarim"><HizliGirdi etiket="Termin süresi" birim="gün" deger={d.terminGun} yaz={gunYaz} hazir={TERMINLER} /></FormHucre>
            <FormHucre genislik="kisa" git="termin"><Girdi etiket="Termin" type="date" required {...form.alan('termin')} onChange={(o) => tarihYaz(o.target.value)} /></FormHucre>
            <FormHucre genislik="kisa" git="para-birimi"><Secim etiket="Para birimi" required={!yeniSurum} disabled={yeniSurum} secenekler={paraBirimiSecenekleri(d.paraBirimi)} {...form.alan('paraBirimi')} /></FormHucre>
            <FormHucre genislik="kisa" git="kdv"><Girdi etiket="KDV (%)" required inputMode="decimal" autoComplete="off" {...form.alan('kdvOrani')} /></FormHucre>
            {yeniSurum ? (
              <FormHucre genislik="yarim"><Girdi etiket="Proje" value={siparis?.proje == null ? '' : `${siparis.proje.kod} · ${siparis.proje.ad}`} disabled readOnly /></FormHucre>
            ) : (
              <>
                <FormHucre genislik="yarim">
                  <Secim
                    etiket="Proje" bosSecenek={siparis?.proje == null ? 'Yeni proje (kod otomatik)' : 'Yeni proje aç (kod otomatik)'}
                    secenekler={projeler} disabled={d.firma === null}
                    ipucu={d.firma === null ? 'Önce müşteri seçin.' : 'Teklif ve siparişi aynı projede tutulur.'}
                    {...form.alan('proje')}
                    {...(form.hata('projeId') === undefined ? {} : { hata: form.hata('projeId') })}
                  />
                </FormHucre>
                <FormHucre genislik="yarim"><Girdi etiket="Proje adı" autoComplete="off" placeholder={d.proje === '' ? 'Boşsa sipariş no yazılır' : 'Boşsa ad değişmez'} {...form.alan('projeAdi')} /></FormHucre>
              </>
            )}
          </FormIzgara>
        </FormKarti>
        <FormKarti simge="list" baslik="Kalemler" not={`${String(d.satirlar.length)} kalem`}>
          {/* Ctrl+Enter kaydeder, Shift+Enter öncekine döner; ikisi formun tuşudur. */}
          <div ref={klavye.kap} className="tc-spk" data-git="kalemler" onKeyDown={(o) => { if (!o.ctrlKey && !o.metaKey && !o.shiftKey) klavye.tusa(o); }}>
          <KalemTablosu
            etiket="Kalem"
            sutunlar={[
              { anahtar: 'kod', baslik: 'Malzeme kodu', genislik: 'orta', zorunlu: true },
              { anahtar: 'kart', baslik: 'Malzeme adı', genislik: 'genis' },
              { anahtar: 'aciklama', baslik: 'Açıklama', genislik: 'orta' },
              { anahtar: 'miktar', baslik: 'Miktar', genislik: 'orta', zorunlu: true },
              ...(fiyatGorur ? [{ anahtar: 'birimFiyat', baslik: 'Birim fiyat', genislik: 'kisa' as const }] : []),
              { anahtar: 'termin', baslik: 'Termin', genislik: 'orta' },
              { anahtar: 'karsilama', baslik: 'Karşılama', genislik: 'kisa' },
              ...(yeniSurum ? [] : [{ anahtar: 'proje', baslik: 'Proje', genislik: 'dar' as const }]),
              ...(fiyatGorur ? [{ anahtar: 'tutar', baslik: `Tutar (${pb})`, genislik: 'kisa' as const, hizala: 'sag' as const }] : []),
            ]}
            satirlar={d.satirlar}
            satirAnahtari={(s) => s.anahtar}
            {...(yeniSurum ? {} : { ekle: { metin: 'Kalem ekle', yap: klavye.ekle } })}
            sil={(i) => form.degistir({ satirlar: d.satirlar.filter((_, j) => j !== i) })}
            silinir={(s) => d.satirlar.length > 1 && !(yeniSurum || s.kilitli)}
            altNot={(s) => (
              <KalemEki
                sigmazsa={[['kart', s.kart?.ad ?? ''], ['aciklama', s.aciklama.trim() || (s.kart?.aciklamalar.join(' · ') ?? '')]]}
                notlar={yeniSurum ? [] : [
                  ...(s.proje === '' ? [] : [`Proje: ${projeAdi(s.proje)}`]),
                  ...(s.kilitli ? ['Üretim emrine bağlı; proje değişmez.'] : []),
                ]}
              />
            )}
            ayrintiOzeti={(s) => [
              s.takvim.length > 0 && 'teslim takvimi',
              s.partiler.length > 0 && 'partiler',
            ].filter(Boolean).join(', ') || null}
            ayrintiAcik={(s, i) => eskiRevizyonda(s.kart) || s.kart?.onayBekliyor === true || (s.eskiOneri !== null && !yeniSurum) || takvimdeErkenGun(d.siparisTarihi, s.takvim)
              || (yeniSurum && (s.takvim.length > 1 || s.partiler.length > 1) && s.miktar !== kayitliMiktar(s))
              || Object.keys(form.hatalar).some((a) => a.startsWith(`satirlar.${i}.teslimTakvimi.`))
              || ['teslimTakvimi', 'partiler', 'eskiRevizyonGerekcesi'].some((a) => form.hata(`satirlar.${i}.${a}`) !== undefined)}
            hucre={(s, i, sutun) => {
              const sabit = yeniSurum || s.kilitli;
              const yalnizTermin = s.kilitli && !yeniSurum;
              const cikan = s.id === null ? undefined : sevkEdilen.get(s.id);
              switch (sutun) {
                case 'kod': return sabit ? <Girdi etiket={`Kalem ${i + 1} malzeme kodu`} readOnly value={s.kart?.kod ?? '—'} title={s.kart?.kod ?? undefined} /> : (
                  <KalemKodu
                    etiket={`Kalem ${i + 1} malzeme kodu`} zorunlu yururluktekiniSec onayNotu={false} cokluYapistir={yapistir(i)} ilerle={() => klavye.miktaraGec(i)}
                    kart={s.kart} yazilan={s.kod} yaz={(kod) => satirDegistir(i, { kod })} sec={kartSec(i, s)}
                    {...(form.hata(`satirlar.${i}.kart`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.kart`) })}
                  />
                );
                case 'kart': return sabit
                  ? <Girdi etiket={`Kalem ${i + 1} malzeme adı`} readOnly value={s.kart?.ad ?? 'Kart seçilmedi'} title={s.kart?.ad} />
                  : <KartArama etiket={`Kalem ${i + 1} malzeme adı`} deger={s.kart} degistir={kartSec(i, s)} ilerle={() => klavye.miktaraGec(i)} />;
                case 'aciklama': return (
                  <Girdi
                    etiket={`Kalem ${i + 1} açıklama`} autoComplete="off" value={s.aciklama} disabled={yalnizTermin}
                    placeholder={s.kart?.aciklamalar.join(' · ')} title={s.aciklama.trim() !== '' ? s.aciklama : s.kart?.aciklamalar.join(' · ')}
                    onChange={(o) => satirDegistir(i, { aciklama: o.target.value })}
                    {...(form.hata(`satirlar.${i}.aciklama`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.aciklama`) })}
                  />
                );
                // 4612 a: emre bağlı kalemin projesi değişmez, yeni sürümde de değişmez.
                case 'proje': return (
                  <Secim
                    etiket={`Kalem ${i + 1} proje`} bosSecenek="Aynı" disabled={d.firma === null || s.kilitli}
                    title={s.proje === '' ? 'Siparişin projesi' : projeAdi(s.proje)}
                    secenekler={[{ deger: 'yeni', baslik: 'Ayrı yeni proje' }, ...projeler]}
                    value={s.proje}
                    onChange={(o) => satirDegistir(i, { proje: o.target.value })}
                    {...(form.hata(`satirlar.${i}.projeId`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.projeId`) })}
                  />
                );
                case 'miktar': return (
                  <div className="tc-spf-miktar">
                    <Girdi
                      etiket={`Kalem ${i + 1} miktar${birimBul(s.siparisBirimiId) === undefined ? '' : ` (${birimBul(s.siparisBirimiId)?.ad ?? ''})`}`}
                      required inputMode="decimal" autoComplete="off" value={s.miktar} disabled={yalnizTermin}
                      onChange={(o) => satirDegistir(i, yeniSurum ? tekSatirlar(s, o.target.value, katsayi(s)) : { miktar: o.target.value })}
                      {...(form.hata(`satirlar.${i}.miktar`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.miktar`) })}
                    />
                    {kartBirimleri(birimler, s).length === 0 ? (
                      <span className="tc-spf-birim">{s.kart?.birim ?? ''}</span>
                    ) : (
                      <span className="tc-spf-birim tc-spf-birim-secim">
                        <Secim
                          etiket={`Kalem ${i + 1} birim`}
                          value={s.siparisBirimiId === null ? '' : String(s.siparisBirimiId)}
                          disabled={sabit}
                          secenekler={[{ deger: '', baslik: s.kart?.birim ?? '' }, ...kartBirimleri(birimler, s).map((b) => ({ deger: String(b.id), baslik: b.ad }))]}
                          onChange={(o) => satirDegistir(i, { siparisBirimiId: o.target.value === '' ? null : Number(o.target.value) })}
                          {...(form.hata(`satirlar.${i}.siparisBirimiId`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.siparisBirimiId`) })}
                        />
                      </span>
                    )}
                    {cikan !== undefined && cikan.siparisin > 0 && <span className="tc-spf-karsilik">{`Sevk edilen ${cikan.siparisin.toLocaleString('tr-TR', { maximumFractionDigits: 3 })} ${s.kart?.birim ?? 'adet'}${cikan.yerine > 0 ? `, ayrıca iade yerine ${cikan.yerine.toLocaleString('tr-TR', { maximumFractionDigits: 3 })}` : ''}`}</span>}
                    {(() => {
                      const b = birimBul(s.siparisBirimiId);
                      const temel = b === undefined ? null : temelKarsilik(s.miktar, b.katsayi);
                      return b === undefined || temel === null ? null
                        : <span className="tc-spf-karsilik">{`${s.miktar.trim()} ${b.ad} = ${temel} ${b.temelBirim}`}</span>;
                    })()}
                  </div>
                );
                case 'birimFiyat': return (
                  <Girdi
                    etiket={`Kalem ${i + 1} birim fiyat`} inputMode="decimal" autoComplete="off"
                    {...(sifirFiyat(s.birimFiyat) ? { ipucu: 'Fiyat 0: kalem bedelsiz kaydedilir. Bedelsizse doğru; değilse fiyatı girin.' } : {})}
                    value={s.birimFiyat} disabled={yalnizTermin}
                    onChange={(o) => satirDegistir(i, { birimFiyat: o.target.value })}
                    {...(form.hata(`satirlar.${i}.birimFiyat`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.birimFiyat`) })}
                  />
                );
                case 'termin': return (
                  <Girdi
                    etiket={`Kalem ${i + 1} termin`} type="date"
                    value={takvimKalemTermini(s.takvim) ?? (s.termin === '' ? d.termin : s.termin)}
                    disabled={s.takvim.length > 0}
                    {...(s.takvim.length > 0 ? { ipucu: 'Teslim takviminden' } : s.termin === '' || s.termin === d.termin ? {} : { ipucu: 'Elle; ayrıntıdan siparişe bağlanır' })}
                    onChange={(o) => satirDegistir(i, { termin: o.target.value === d.termin ? '' : o.target.value })}
                    {...(form.hata(`satirlar.${i}.termin`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.termin`) })}
                  />
                );
                case 'karsilama': return (
                  <Secim
                    etiket={`Kalem ${i + 1} karşılama`} value={s.karsilama} disabled={sabit}
                    secenekler={karsilamaSecenekleri(s.kart)}
                    onChange={(o) => satirDegistir(i, { karsilama: o.target.value as KarsilamaYolu })}
                  />
                );
                case 'tutar': return <span className="tc-spf-tutar" aria-label={`Kalem ${i + 1} tutar`}>{tutarMetni(kalemTutari(s))}</span>;
                default: return null;
              }
            }}
            ayrinti={(s, i) => {
              const sabit = yeniSurum || s.kilitli;
              const gerekceZorunlu = s.kart !== null && !d.satirlar.some((k) => k.kayitliKartNo === s.kart?.no);
              const yalnizTermin = s.kilitli && !yeniSurum;
              const ipucu = KARSILAMA_IPUCU[s.karsilama];
              const hedef = s.miktar.trim() === '' || belirsizSayi(s.miktar) ? null : Math.round(binde(s.miktar) * katsayi(s)) / 1000;
              return (
                <div className="tc-spf-ayrinti">
                  <FormIzgara>
                    <FormHucre genislik="tam">
                      <span className="tc-sp-etiket">Termin ve karşılama</span>
                      <div className="tc-spf-notlar">
                        {s.takvim.length > 0
                          ? <Rozet ton="bilgi" gorunum="cizgi">Teslim takvimi</Rozet>
                          : s.termin === '' || s.termin === d.termin
                          ? <Rozet ton="pasif" gorunum="cizgi">Sipariş termini</Rozet>
                          : (
                            <span className="tc-sp-kalem-elle">
                              <Rozet ton="uyari" gorunum="cizgi">Elle</Rozet>
                              <Dugme simge="route" onClick={() => satirDegistir(i, { termin: '' })}>Siparişe bağla</Dugme>
                            </span>
                          )}
                        {s.kilitli && <Rozet ton="bilgi" gorunum="cizgi">{BAGLI_ROZETI[s.karsilama]}</Rozet>}
                        {yalnizTermin && <span className="tc-sp-parti-bos">{BAGLI_METNI[s.karsilama]}</span>}
                        {ipucu !== null && <span className="tc-sp-parti-bos">{ipucu}</span>}
                      </div>
                    </FormHucre>
                  </FormIzgara>
                  <TeslimTakvimi
                    kalem={i + 1}
                    takvim={s.takvim}
                    hedef={hedef}
                    birim={s.kart?.birim ?? null}
                    baslangicTermini={s.termin === '' ? d.termin : s.termin}
                    siparisTarihi={d.siparisTarihi}
                    kilitli={sabit}
                    yalnizAdet={yeniSurum}
                    uret={s.karsilama === 'uret'}
                    hata={form.hata(`satirlar.${i}.teslimTakvimi`)}
                    satirHatasi={(j) => form.hata(`satirlar.${i}.teslimTakvimi.${j}.adet`)}
                    degistir={(takvim) => satirDegistir(i, { takvim })}
                  />
                  {s.karsilama === 'uret' && (
                  <div className="tc-sp-kalem-cesit" aria-label={`Kalem ${i + 1} üretim çeşidi`}>
                    <span className="tc-sp-etiket" aria-hidden="true">Üretim çeşidi</span>
                    <span className="tc-sp-parti-cipleri">
                      {s.partiler.length === 0
                        ? <Rozet ton="bilgi" gorunum="cizgi">{`${s.miktar === '' ? '' : `${s.miktar} `}Seri`}</Rozet>
                        : s.partiler.map((p) => <Rozet key={p.anahtar} ton="bilgi" gorunum="cizgi">{`${p.adet} ${EMIR_TURU_ADLARI[p.emirTuru]}`}</Rozet>)}
                    </span>
                    {yeniSurum && s.partiler.length > 1 && (
                      <div className="tc-sp-parti-adetleri">
                        {s.partiler.map((p) => (
                          <Girdi
                            key={p.anahtar} etiket={`Kalem ${i + 1} ${EMIR_TURU_ADLARI[p.emirTuru]} adedi`} inputMode="decimal" autoComplete="off" value={p.adet}
                            onChange={(o) => satirDegistir(i, { partiler: s.partiler.map((x) => (x.anahtar === p.anahtar ? { ...x, adet: o.target.value } : x)) })}
                          />
                        ))}
                      </div>
                    )}
                    {yeniSurum && s.partiler.length > 1 && hedef !== null && <span><ToplamRozeti toplam={s.partiler.reduce((t, p) => t + (binde(p.adet) || 0), 0) / 1000} hedef={hedef} /></span>}
                    {!sabit && !(s.takvim.length > 0 && s.partiler.length === 0) && (
                      <span className="tc-sp-parti-bos">
                        {s.partiler.length === 0 ? 'Onayda tek emir açılır; FAI, numune gibi partiler üretim emrinde bölünür.' : `Eski kayıt: partiler değişmeden kalır; yeni bölme üretim emrinde yapılır.${s.partiler.some((p) => p.rotaId !== null) ? ' Elle seçilmiş rota korunur.' : ''}`}
                      </span>
                    )}
                    {!sabit && !yalnizTermin && s.partiler.length > 0 && (
                      <span>
                        <Dugme simge="trash" onClick={() => satirDegistir(i, { partiler: [] })}>Partileri kaldır</Dugme>
                      </span>
                    )}
                    {form.hata(`satirlar.${i}.partiler`) !== undefined && <span className="tc-sp-hata" role="alert">{form.hata(`satirlar.${i}.partiler`)}</span>}
                  </div>
                  )}
                  {/* 4515 (2 a): Logo'dan alınmış, onay bekleyen kart (kayıtlı kalemde sunucunun uyarısı: onay bekliyor ya da reddedildi). */}
                  {s.kart?.onayBekliyor === true && (
                    <p className="tc-sp-revizyon" role="status">
                      <Rozet ton="uyari" gorunum="cizgi">{s.kart.uyari ?? KART_ONAY_BEKLIYOR}</Rozet>
                      {s.kart.uyari === undefined && <span className="tc-sp-ipucu">{KART_ONAY_IPUCU}</span>}
                    </p>
                  )}
                  {!sabit && s.eskiOneri !== null && !eskiRevizyonda(s.kart) && (
                    <p className="tc-sp-revizyon" role="status">
                      <span>{`${etiketli(s.eskiOneri.kod, s.eskiOneri.revizyon?.etiket)} yürürlükte değil; yürürlükteki ${etiketli(s.kart?.kod ?? null, s.kart?.revizyon?.etiket)} seçildi.`}</span>
                      <Dugme simge="back" onClick={() => satirDegistir(i, { kart: s.eskiOneri, kod: null, eskiOneri: null })}>Eski revizyonu kullan</Dugme>
                    </p>
                  )}
                  {eskiRevizyonda(s.kart) && (
                    <div className="tc-sp-revizyon">
                      <Rozet ton="uyari" gorunum="cizgi">{`${s.kart?.revizyon?.etiket ?? 'Revizyon'} yürürlükte değil`}</Rozet>
                      <span className="tc-sp-ipucu">{`Yürürlükteki: ${etiketli(s.kart?.revizyon?.yururluktekiKodu ?? null, s.kart?.revizyon?.yururluktekiEtiketi)}`}</span>
                      {!sabit && (
                        <Girdi
                          etiket={`Kalem ${i + 1} eski revizyon gerekçesi`}
                          autoComplete="off"
                          required={gerekceZorunlu}
                          maxLength={300}
                          placeholder="Örnek: Müşteri bu revizyonu istedi"
                          value={s.eskiRevizyonGerekcesi}
                          onChange={(o) => satirDegistir(i, { eskiRevizyonGerekcesi: o.target.value })}
                          {...(form.hata(`satirlar.${i}.eskiRevizyonGerekcesi`) === undefined ? {} : { hata: form.hata(`satirlar.${i}.eskiRevizyonGerekcesi`) })}
                        />
                      )}
                      {sabit && s.eskiRevizyonGerekcesi !== '' && <span className="tc-sp-ipucu">{`Gerekçe: ${s.eskiRevizyonGerekcesi}`}</span>}
                    </div>
                  )}
                </div>
              );
            }}
          />
          {!yeniSurum && <p className="tc-spk-ipucu">{YAPISTIRMA_IPUCU}</p>}
          </div>
        </FormKarti>
        <FormBolmesi
          baslik="Sözleşme ve ödeme" ozet={sozlesme.length > 0 ? sozlesme.join(' · ') : 'ceza, vade, ödeme çeşidi, açıklama; boş bırakılabilir'} dolu={sozlesme.length > 0}
          acik={sozlesmeAcik} acikYaz={sozlesmeAcikYaz}
        >
          <div className="tc-spf-bolum" data-git="odeme">
          {/* 4423: kısa ticari alanlar tek satırda eşit genişlikte; dar ekranda ikişer, telefonda tek sütun. */}
          <FormIzgara esit>
            {fiyatGorur ? (
              <>
                <FormHucre genislik="kisa" git="ceza"><Girdi etiket="Gecikme cezası (%/gün)" inputMode="decimal" autoComplete="off" placeholder="Ceza yok" title="Boş: sözleşmede ceza yok." {...form.alan('cezaOraniGun')} /></FormHucre>
                <FormHucre genislik="kisa" git="ceza-tavani"><Girdi etiket="Ceza tavanı (%)" inputMode="decimal" autoComplete="off" {...form.alan('cezaTavaniOrani')} /></FormHucre>
                <FormHucre genislik="kisa" git="vade"><Girdi etiket="Ödeme vadesi (gün)" inputMode="numeric" autoComplete="off" title="Proje maliyeti finansmanı bu vadeden hesaplar; plan sırası henüz okumaz." {...(d.odemeDokunuldu && d.odemeVadesiGun !== '' && d.odemeVadesiGun === vadeGunuOnerisi(d.odeme, odemeListeleri) ? { ipucu: 'Ödeme çeşidinden dolduruldu, değiştirilebilir.' } : {})} {...form.alan('odemeVadesiGun')} /></FormHucre>
              </>
            ) : (
              <FormHucre genislik="yarim">
                <div className="tc-sp-yigin" role="group" aria-label="Ticari şartlar">
                  <span className="tc-sp-etiket">Gecikme cezası, ceza tavanı ve ödeme vadesi</span>
                  <KilitliDeger yetki={YETKI_ADI.siparisFiyati} />
                </div>
              </FormHucre>
            )}
            <OdemeSecici
              deger={d.odeme} listeler={odemeListeleri} sureHatasi={form.hata('odemeSure')}
              degistir={(p, cesitSecildi) => {
                const odeme = { ...d.odeme, ...p };
                // 4341 madde 5 (Risk r3): yalnız kullanıcı vadeli çeşit seçince; vade boşsa ya da bir önceki öneriyse doldurulur.
                const onceki = vadeGunuOnerisi(d.odeme, odemeListeleri);
                const oneri = fiyatGorur && cesitSecildi && (d.odemeVadesiGun.trim() === '' || d.odemeVadesiGun === onceki) ? vadeGunuOnerisi(odeme, odemeListeleri) : null;
                form.degistir({ odeme, odemeDokunuldu: true, ...(oneri === null ? {} : { odemeVadesiGun: oneri }) });
              }}
            />
          </FormIzgara>
          <CokSatir etiket="Açıklama" rows={1} {...form.alan('aciklama')} />
          </div>
        </FormBolmesi>
        {yeniSurum && (
          <FormKarti simge="edit" baslik="Değişiklik nedeni">
            <div data-git="neden"><CokSatir etiket="Neden değişti" required placeholder="Örnek: Müşteri termini iki hafta öne aldı" ipucu="Sürüm geçmişinde kim ve ne zamanla birlikte görünür." {...form.alan('gerekce')} /></div>
          </FormKarti>
        )}
        </div>
      </OzetliForm>
  );
  if (kapat !== undefined) {
    return (
      <>
        <SayfaIciForm baslik={baslik} alt={aciklama} kapat={kapatSor}>{govde}</SayfaIciForm>
        <OnayPenceresi
          acik={kapatmaSoruyor} baslik="Kaydedilmemiş değişiklikler" onayMetni="Kaydetmeden çık" tehlikeli
          onayla={() => { kapatmaSoruyorYaz(false); kapat(); }} vazgec={() => { kapatmaSoruyorYaz(false); }}
        >
          <p>Yaptığınız değişiklikler kaydedilmedi. Çıkarsanız silinir.</p>
        </OnayPenceresi>
      </>
    );
  }
  return (
    <section className="tc-sp tc-spf">
      <SayfaBasligi baslik={baslik} alt={aciklama} geriYol={geri} geriMetni={siparis === null ? 'Siparişlere dön' : 'Siparişe dön'} />
      {govde}
      {adetPenceresi}
    </section>
  );
}

// Düzenlemede kayıt önce okunur; form ilk değerlerini yalnız ilk çizimde alır.
export function SiparisFormu({ duzenle = false, yeniSurum = false, kapat }: { duzenle?: boolean; yeniSurum?: boolean; kapat?: () => void }) {
  const id = Number(useParams()['id']);
  const onaylayabilir = useOnaylayabilir();
  const siparis = useQuery({
    queryKey: anahtarlar.siparisDuzenle(id),
    queryFn: () => api.get<SiparisAyrintisi>(`/siparisler/${id}`),
    enabled: duzenle || yeniSurum,
    // Form açıldığı andaki güncel kayıttan kurulur ve sonradan yenilenip içindeki yazıyı kaybetmez.
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const odeme = useOdemeListeleri();
  if (odeme.listeler === undefined) {
    return odeme.isError
      ? <DurumKutusu durum="hata" mesaj={hataIletisi(odeme.error, 'Ödeme seçenekleri alınamadı')} yenile={() => { void odeme.refetch(); }} />
      : <DurumKutusu durum="yukleniyor" />;
  }
  if (!duzenle && !yeniSurum) return <Form siparis={null} odemeListeleri={odeme.listeler} {...(kapat === undefined ? {} : { kapat })} />;
  if (siparis.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (siparis.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(siparis.error, 'Sipariş alınamadı')} yenile={() => { void siparis.refetch(); }} />;
  if (yeniSurum) {
    if (siparis.data.durum !== 'onayli' || siparis.data.arsiv !== null) return <DurumKutusu durum="bos" mesaj="Yalnız onaylı sipariş yeni sürümle düzenlenir." />;
    return <Form siparis={siparis.data} yeniSurum odemeListeleri={odeme.listeler} />;
  }
  if (siparis.data.durum !== 'taslak') {
    return (
      <DurumKutusu durum="bos" mesaj="Yalnız taslak sipariş düzenlenir.">
        <div className="tc-sp-baglantilar">
          <GitBaglantisi to={`/siparisler/${String(id)}`}>Siparişe dön</GitBaglantisi>
          {siparis.data.durum === 'onayli' && siparis.data.arsiv === null && onaylayabilir && <GitBaglantisi to={`/siparisler/${String(id)}/yeni-surum`}>Yeni sürümle düzenle</GitBaglantisi>}
        </div>
      </DurumKutusu>
    );
  }
  return <Form siparis={siparis.data} odemeListeleri={odeme.listeler} />;
}
