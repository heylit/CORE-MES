import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { parcaStatusuMetni } from '#paylasilan/fason-parca-metni.ts';
import type {
  AcikSiparisSatiri, AcikSiparisSatirlariCevabi, AmbalajTuru, AraCevabi, DepoSevkSatiri, EmirTamamlamaCevabi, FasonAktarimGovdesi, FasonIsleriCevabi, GozOnerisiCevabi, KonumAyrintiCevabi, KonumlarCevabi, MalKabulCevabi, MalzemeOzetiCevabi, MalKabulGovdesi, RezerveFisiOzeti, MalKabullerCevabi, MalKabulOzeti, MalzemeAyrintiCevabi, MalzemeTuru,
} from '#paylasilan/sozlesme/stok.ts';
import {
  AcilirBolum, Bant, Dugme, DurumKutusu, eksikNotu, FormHucre, FormIzgara, FormKarti, Girdi, IsaretKutusu, OnayPenceresi, OzetliForm, Rozet, Secim, Sekmeler, Simge, Tablo, useBildirim, useTelefon, type FormOzetSatiri, type Sutun,
} from '../../ortak/arayuz/index.ts';
import { rotaKontrollu } from '#paylasilan/fason-kontrol.ts';
import type { Tasima } from '#paylasilan/sozlesme/sevkiyat.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { useGonderimKilidi } from '../../ortak/veri/korumali-komut.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { DosyaHatasi, dosyaYukle, KucukResimKutusu, useKucukResimler } from '../belge-merkezi/disari.ts';
import { AMBALAJ_KATALOGU, olcuBul, olcuMetni, sigma } from './ambalaj.ts';
import { AmbalajIkonu } from './AmbalajIkonu.tsx';
import { acikSiparisAra } from './acik-siparis-arama.ts';
import { useDepoSevk } from './depo-sevk.ts';
import { anahtarlar } from './anahtarlar.ts';
import { AMBALAJ_TURLERI, ELLE_MAL_KABUL_TURLERI, MAL_KABUL_TURU, birimliMiktar, miktarGirdisi, miktarMetni, partiAlinirMi, lotluMu, LOT_IPUCU, bugunGirdisi } from './gorunum.ts';
import { EtiketMerkeziDugmesi } from './Etiketler.tsx';
import { gecerliGetiren, getirenAlanlari, getirenOnerisi, type GetirenSecimi } from './getiren.ts';
import { KimGetirdi } from './KimGetirdi.tsx';
import { KiminMalzemesi, useKiminMalzemesi, type KiminSecimi } from './KiminMalzemesi.tsx';
import { BekleyenIrsaliyeler, IrsaliyeSecici, OkunanBilgilerKutusu, bekleyenSayfasi, irsaliyeEkleYaDaBeklet, useSayfaOkumalari, type IrsaliyeSayfasi } from './IrsaliyeBelgesi.tsx';
import { bekleyenDosyasi, bekleyeniSil, sayfalardanSakla, type BekleyenIrsaliye } from './irsaliye-kuyrugu.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { KabulAkisi, type AkisKalemi } from './KabulAkisi.tsx';
import { BirimKarsiligi, IkinciBirimGirdisi, KalanHucresi, SiparisMiktariGirdisi, ikinciBirim, birimFarkli, kalandanDus, onerilenMiktar, siparistenDusen, type SiparisDonusumu } from './birim-donusumu.tsx';
import { MalKabulYapilanlar } from './MalKabulYapilanlar.tsx';
import type { FasonIsi } from './TerminalFasonDonusu.tsx';
import { SiparisBagiBekleyenler, useSiparisBagiBekleyenSayisi } from './SiparisBagiBekleyenler.tsx';

type MalKabulSekmesi = 'kabul' | 'yapilanlar' | 'bekleyen';
import { KonumSecici, RAFA_DISI_KONUMLAR, konumEtiketi } from './KonumSecici.tsx';
import { useMalKabulTaslagi } from './MalKabulTaslagi.tsx';
import { IADE_ALANLARI_BOS, IadeKalemi, IadeMusterisiSecici, iadeEksigi, iadeGirdisi, type IadeAlanlari, type IadeMusterisi } from './MusteriIadesi.tsx';
import { AlanHatalari, alanHatalari, alanMetni, genelIleti, suruyorMu, useAlanHatalari, useAlanHatasi, type AlanHatasi, type Gonderim } from './alan-hatasi.ts';
import { SiparisFasonIsi, SiparisTuru, isOnaysiz, isUyarilari, kalemTuru, siparisTuru } from './SiparisFasonIsi.tsx';
import { kalemEksigi, kalemNedeni } from './kalem-eksigi.ts';
import { MalzemeSecici, useMalzemeOzeti } from './MalzemeSecici.tsx';
import { DonusSecimPenceresi, donusSecimiBilgisi } from './EmirsizFason.tsx';
import { hataMetni, KabulUyarilari, korumaliPost, SayfaBasi, useIslem, useStokKomutu } from './ortak.tsx';
import './stok.css';

// İade alanları (4892) eski taslakta yoktur.
interface Satir extends IadeAlanlari {
  anahtar: number; kart: string; miktar: string; konumId: string; tedarikciPartiNo: string; dokumNo: string; sertifikaNo: string;
  ambalajTur: '' | AmbalajTuru; ambalajOlcu: string; ozelL: string; ozelW: string; ozelH: string; ambalajSayisi: string; ambalajIci: string; elleMiktar: boolean;
  // Satın alma kabulünde seçilen sipariş satırı (boşsa bağsız); etiket ekranda gösterilir.
  siparisSatirId: string; siparisEtiketi: string;
  // 3332: seçilen sipariş satırının miktarı, birimi ve kartın dönüşümü (eski taslakta yok); miktarın öbür birimi bundan hesaplanır.
  siparisDonusumu?: SiparisDonusumu | null;
  // 3332-2 a: siparişe sipariş biriminde yazılacak miktar (tartılan kg ya da dönüşümsüz kartta elle); boşsa sunucu karttan çevirir.
  siparisMiktari?: string;
  // 2877: sipariş satırının parça revizyonu ve yürürlükteki revizyon ('' bilinmiyor); uyuşmazlık sunucudan gelir.
  siparisRevizyonu: string; yururlukRevizyonu: string; revizyonUyusmuyor: boolean;
  // Hizmet siparişi (K-080 c): fasondan malzeme döndüyse satırın kartı dönen malzemedir, giden fason kutusundan düşer;
  // dönmediyse satır hizmet kartıyla yalnız teslim verir.
  hizmetKarti: string; donus: 'fason' | 'hizmet'; gidenKart: string; fasonKonumId: string; gidenMiktar: string;
  // Kutuda giden kartın birden çok partisi varsa sunucu partiyi ister ('' seçilmedi, 'yok' partisiz bakiye).
  gidenParti: string;
  // Kutunun firmasındaki açık emrin fason işi: seçilince dönen kart rotadan gelir, giden iş parçasıdır ('' seçilmedi).
  fasonIsEmriId: string; fasonIsEtiketi: string;
  // 3708: rotadaki kontrol türüne göre dönüş yolu ('' işe bağlı değil); eski taslakta yok.
  donusYolu?: '' | 'gkk' | 'adet-hasar' | 'aktarim'; hasarAdet?: string; sonrakiFirma?: string;
  // 4298 (madde 9): yeni kontrol modelli emirde dönüş sonraki firmaya doğrudan sevk edilebilir ('' edilemez); eski taslakta yok.
  yeniKontrol?: boolean; dogrudanSevkFirmasi?: string; dogrudanSevk?: boolean;
  // 5526: firmadaki kaynağında muayenenin sayıları; retAdet, dönen adedin içindeki ret edilmiş parçadır. Eski taslakta yok.
  muayene?: FasonIsi['muayene'] | null; retAdet?: string;
  // Fason işi adresle gelince (2426) kutunun işleri yüklenince seçilecek iş ('' yok).
  bekleyenFasonIsi: string;
  // 3990: hizmet sipariş satırının fason iş emri ('' yok; eski taslakta yok). Doluysa iş kutu beklemeden emriyle okunur ve seçilir:
  // firmanın fason kutusu sevkiyat teslimiyle açılır, dönüş ise kutusuz yazılır.
  siparisFasonIsi?: string;
  // Parti sertifikası (#960): dosya seçilince yüklenir; mal kabul özetiyle belgeyi açıp partiye bağlar.
  sertifikaOzet: string; sertifikaAdi: string; sertifikaYukleniyor: boolean;
  // Sevkiyatın geliş kalemi (944, 957 a): kabul kalemi kapatır; kısmi kabulde kalem açık kalır ('' bağsız).
  sevkKalemiId: string; sevkEtiketi: string;
  // 4731: üretim emri olmayan fason gönderiminin dönüşü; giden parça ve firma konumu gidenKart, gidenParti, fasonKonumId'dedir. Eski taslakta yok.
  emirsizDonus?: boolean;
  // Düzeltmede bağ kaldırılmaz: parça firmaya dönmeden depoda sayılırdı, sunucu da reddeder.
  bagKilitli?: boolean;
  // 2099-3 b: lotun son kullanma tarihi (GGGG-AA-GG, '' girilmedi); kart SKT takipliyse sunucu zorunlu tutar.
  sonKullanma: string;
  // 4682 b: GKK'ya giden kalemin onaydan sonra konacağı raf ('' seçilmedi). Eski taslakta yok.
  hedefKonumId?: string;
  // 3712: hizmet siparişinin işlediği parça (satın almanın kalem bağı); dönen kart bununla eşleşmeli. farkliOnay: depocunun "farklı kartla kabul"
  // dediği dönen kartın kimliği; kart değişirse onay düşer. Eski taslakta yok.
  islenen?: IslenenParca | null; farkliOnay?: string;
  // Hizmet kartının adı; gönderilmemiş ya da emri iptal işte "Yine de kabul et" onayı (hangi siparişin hangi uyarısına); kartı olmayan sipariş
  // kaleminin kartı elle seçilir. Eski taslakta yok.
  hizmetAdi?: string; isOnayi?: string; kartElle?: boolean;
  // Elle seçilen kartlardan birimi ve sipariş birimiyle dönüşümü okunmuş olanı.
  donusumKarti?: string;
  // 5416: siparişte ya da sevkiyat kaleminde yazan getiren (yoksa null). Eski taslakta yok.
  getiren?: Tasima | null;
  // 4841: "Başka lot ekle" ile açıldı ve miktarına dokunulmadı; miktar siparişin kalanını izler. Eski taslakta yok.
  kalandanGelen?: boolean;
}
export interface IslenenParca { no: string; etiket: string; emir: string }
let sayac = 0;
const bosSatir = (): Satir => ({ anahtar: ++sayac, kart: '', miktar: '', konumId: '', tedarikciPartiNo: '', dokumNo: '', sertifikaNo: '', ambalajTur: '', ambalajOlcu: '', ozelL: '', ozelW: '', ozelH: '', ambalajSayisi: '', ambalajIci: '', elleMiktar: false, siparisSatirId: '', siparisEtiketi: '',
  siparisRevizyonu: '', yururlukRevizyonu: '', revizyonUyusmuyor: false,
  hizmetKarti: '', donus: 'fason', gidenKart: '', fasonKonumId: '', gidenMiktar: '', gidenParti: '', fasonIsEmriId: '', fasonIsEtiketi: '', bekleyenFasonIsi: '', donusYolu: '', hasarAdet: '',
  sertifikaOzet: '', sertifikaAdi: '', sertifikaYukleniyor: false, sevkKalemiId: '', sevkEtiketi: '', sonKullanma: '', hedefKonumId: '', ...IADE_ALANLARI_BOS });
// Hiç dokunulmamış satır (kart, miktar, sipariş ve hizmet boş); emirden dolumda yerini doldurulan satırlara bırakır.
const bosMu = (s: Satir): boolean => s.kart === '' && s.miktar === '' && s.siparisSatirId === '' && s.hizmetKarti === '' && s.sevkKalemiId === '';
// Seçicide kart numarası olmayan değer aranan metindir; listeden seçilmedikçe kart değildir.
const kartMi = (v: string): boolean => /^\d{1,9}$/.test(v) && Number(v) > 0;
export const malzemesizMi = (s: Satir): boolean => !kartMi(s.kart) && !(s.hizmetKarti !== '' && s.donus === 'hizmet');
const sayi = (v: string): number => Number(miktarGirdisi(v || '0'));

// Siparişe bağlı düz malzeme kalemi (hizmet, sevk değil).
const siparisMalzemesiMi = (s: Satir): boolean => s.siparisSatirId !== '' && s.hizmetKarti === '' && s.sevkKalemiId === '';

// Kartı olmayan sipariş kaleminde birim ve dönüşüm seçilen karttandır; okunmadan siparişin miktarı stok birimi sanılırdı.
export const birimiOkunmadiMi = (s: Satir): boolean => siparisMalzemesiMi(s) && s.kartElle === true && kartMi(s.kart) && !!s.siparisDonusumu && s.donusumKarti !== s.kart;
// Kişinin yazdığı miktar yalnız stok birimi değişince düşer; öneri yeni kartla yenilenir. Aynı siparişin öteki lotu kalanla kendisi dolar.
export function kartinBirimiyle(s: Satir, c: MalzemeOzetiCevabi, lotlu: boolean): Partial<Satir> {
  const d = s.siparisDonusumu!;
  const yeni: SiparisDonusumu = { ...d, stokBirimi: c.ozet.birim, donusum: c.donusum ?? null };
  const birimDegisti = (d.stokBirimi ?? d.birim).toLocaleLowerCase('tr-TR') !== (c.ozet.birim ?? d.birim).toLocaleLowerCase('tr-TR');
  const yenile = s.kalandanGelen !== true && (birimDegisti || s.miktar === onerilenMiktar(d));
  return { donusumKarti: s.kart, siparisDonusumu: yeni, ...(birimDegisti ? { siparisMiktari: '' } : {}), ...(yenile ? { miktar: lotlu ? '' : onerilenMiktar(yeni), elleMiktar: true } : {}) };
}

// 4841: bir sipariş satırının bu formdaki lotları (aynı satıra bağlı düz malzeme kalemleri), form sırasıyla.
const lotlari = (s: Satir, satirlar: readonly Satir[]): Satir[] => (siparisMalzemesiMi(s) ? satirlar.filter((x) => siparisMalzemesiMi(x) && x.siparisSatirId === s.siparisSatirId) : [s]);
// Kalem birden çok lottan biriyse sırası (1'den), tekse 0.
const lotSirasi = (s: Satir, satirlar: readonly Satir[]): number => { const l = lotlari(s, satirlar); return l.length > 1 ? l.findIndex((x) => x.anahtar === s.anahtar) + 1 : 0; };
// Kalemin göreceği kalan: siparişin kalanından öteki lotlar düşülür; daha sayılmamış lot düşülmez.
export function lotKalani(s: Satir, satirlar: readonly Satir[]): SiparisDonusumu | null {
  const d = s.siparisDonusumu ?? null;
  return d === null ? null : kalandanDus(d, lotlari(s, satirlar).filter((x) => x.anahtar !== s.anahtar).reduce((a, x) => a + (siparistenDusen(toplamHesapla(x), x.siparisMiktari ?? '', d) ?? 0), 0));
}
// Miktarına dokunulmamış yeni lot kalanla dolar ve öteki lotlar değiştikçe yenilenir; öteki lot sayılmadıysa ya da kalan yoksa boştur.
export function kalaniYenile(satirlar: Satir[]): Satir[] {
  return satirlar.map((s) => {
    const d = s.siparisDonusumu;
    if (s.kalandanGelen !== true || !d) return s;
    const sayilmadi = lotlari(s, satirlar).some((x) => x.anahtar !== s.anahtar && siparistenDusen(toplamHesapla(x), x.siparisMiktari ?? '', d) === null);
    const oneri = sayilmadi ? '' : onerilenMiktar(lotKalani(s, satirlar)!);
    return { ...s, miktar: oneri === '0' ? '' : oneri };
  });
}
// Lot, sertifika, tarih, tartılan miktar ve ambalaj sayısı her lotta ayrıdır; yeni kaleme taşınmaz.
export function baskaLotEkle(satirlar: readonly Satir[], anahtar: number): Satir[] {
  const kaynak = satirlar.find((x) => x.anahtar === anahtar);
  if (!kaynak) return [...satirlar];
  const yeni: Satir = {
    ...bosSatir(), kart: kaynak.kart, ...(kaynak.kartElle === true ? { kartElle: true, donusumKarti: kaynak.donusumKarti ?? '' } : {}), siparisSatirId: kaynak.siparisSatirId, siparisEtiketi: kaynak.siparisEtiketi, siparisDonusumu: kaynak.siparisDonusumu ?? null,
    siparisRevizyonu: kaynak.siparisRevizyonu, yururlukRevizyonu: kaynak.yururlukRevizyonu, revizyonUyusmuyor: kaynak.revizyonUyusmuyor, islenen: kaynak.islenen ?? null,
    elleMiktar: true, konumId: kaynak.konumId, hedefKonumId: kaynak.hedefKonumId ?? '',
    ambalajTur: kaynak.ambalajTur, ambalajOlcu: kaynak.ambalajOlcu, ambalajIci: kaynak.ambalajIci, ozelL: kaynak.ozelL, ozelW: kaynak.ozelW, ozelH: kaynak.ozelH, kalandanGelen: true,
  };
  // Kalan tek yeni lota önerilir: önceki dokunulmamış lot o anki sayısıyla kalır.
  return kalaniYenile(satirlar.flatMap((x) => {
    const y = x.siparisSatirId === kaynak.siparisSatirId && x.kalandanGelen === true ? { ...x, kalandanGelen: false } : x;
    return x.anahtar === anahtar ? [y, yeni] : [y];
  }));
}
// Bir kalemin değişikliği; miktarı kişi yazınca kalem artık kalanı izlemez. Kartsız sipariş kaleminin lotları aynı malzemedir: kart hepsinde
// birlikte değişir.
export function kalemDegistir(satirlar: readonly Satir[], anahtar: number, d: Partial<Satir>): Satir[] {
  const kaynak = satirlar.find((x) => x.anahtar === anahtar);
  const kardes = d.kartElle === true && kaynak ? new Set(lotlari(kaynak, satirlar).map((x) => x.anahtar)) : null;
  return kalaniYenile(satirlar.map((x) => (x.anahtar === anahtar ? { ...x, ...d, ...('miktar' in d ? { kalandanGelen: false } : {}) }
    : kardes?.has(x.anahtar) ? { ...x, kart: d.kart ?? x.kart, kartElle: true } : x)));
}

// Ambalaj sayısı × ambalaj içi miktar = toplam (önizlemedeki hesap); toplam elle değiştirilirse hesap durur.
// İki lota bölünen sipariş kalemi tek kalemdir; kendiliğinden gelen boş kalem sayılmaz.
export function kalemSayisi(satirlar: readonly Satir[]): string {
  const dolu = satirlar.filter((s) => !bosMu(s)), kalem = new Set(dolu.map((s) => (siparisMalzemesiMi(s) ? `s${s.siparisSatirId}` : s.anahtar))).size;
  return `${String(kalem)} kalem${kalem === dolu.length ? '' : `, ${String(dolu.length)} lot`}`;
}

function toplamHesapla(s: Satir): string {
  if (s.elleMiktar || !s.ambalajSayisi || !s.ambalajIci) return s.miktar;
  const t = Math.round(sayi(s.ambalajSayisi) * sayi(s.ambalajIci) * 1000) / 1000;
  return t > 0 ? String(t).replace('.', ',') : s.miktar;
}

function AmbalajSecimi({ s, degistir }: { s: Satir; degistir: (d: Partial<Satir>) => void }) {
  const tur = s.ambalajTur;
  const hata = useAlanHatasi();
  return (
    <div className="tc-stok-tam">
      <span className="tc-stok-etiket-baslik">Ambalaj</span>
      <div className="tc-stok-ambalajlar" role="group" aria-label="Ambalaj tipi">
        <button type="button" className="tc-stok-ambalaj" aria-pressed={tur === ''} title="Dökme ya da tek parça" onClick={() => degistir({ ambalajTur: '', ambalajOlcu: '' })}><AmbalajIkonu tur="yok" /><strong>Ambalajsız</strong></button>
        {AMBALAJ_TURLERI.map((t) => (
          <button key={t} type="button" className="tc-stok-ambalaj" aria-pressed={tur === t} title={AMBALAJ_KATALOGU[t].aciklama} onClick={() => degistir({ ambalajTur: t, ambalajOlcu: AMBALAJ_KATALOGU[t].varsayilan })}>
            <AmbalajIkonu tur={t} /><strong>{AMBALAJ_KATALOGU[t].ad}</strong>
          </button>
        ))}
      </div>
      {tur !== '' && (
        <div className="tc-stok-iki">
          <Secim etiket="Ölçü" {...hata('ambalaj.olcu')} value={s.ambalajOlcu} onChange={(e) => degistir({ ambalajOlcu: e.target.value })}
            secenekler={[...AMBALAJ_KATALOGU[tur].olculer.map((o) => ({ deger: o.kod, baslik: `${o.ad} · ${olcuMetni(o)}` })), ...(AMBALAJ_KATALOGU[tur].ozel ? [{ deger: 'ozel', baslik: 'Özel ölçü' }] : [])]} />
          <Girdi etiket="Ambalaj sayısı" {...hata('ambalaj.adet')} inputMode="numeric" value={s.ambalajSayisi} onChange={(e) => degistir({ ambalajSayisi: e.target.value, elleMiktar: false })} />
          <Girdi etiket="Ambalaj başına miktar" inputMode="decimal" value={s.ambalajIci} onChange={(e) => degistir({ ambalajIci: e.target.value, elleMiktar: false })} ipucu="Toplam miktar kendiliğinden hesaplanır." />
          {s.ambalajOlcu === 'ozel' && <>
            <Girdi etiket="Uzunluk (cm)" {...hata('ambalaj.ozelOlcu.uzunlukCm')} inputMode="decimal" value={s.ozelL} onChange={(e) => degistir({ ozelL: e.target.value })} />
            <Girdi etiket="Genişlik (cm)" {...hata('ambalaj.ozelOlcu.genislikCm')} inputMode="decimal" value={s.ozelW} onChange={(e) => degistir({ ozelW: e.target.value })} />
            <Girdi etiket="Yükseklik (cm)" {...hata('ambalaj.ozelOlcu.yukseklikCm')} inputMode="decimal" value={s.ozelH} onChange={(e) => degistir({ ozelH: e.target.value })} />
          </>}
        </div>
      )}
    </div>
  );
}

// Sığma: seçilen raf gözünün iç ölçüsüne göre yan yana kaç ambalaj sığar (önizlemedeki bilgi).
function SigmaBilgisi({ s }: { s: Satir }) {
  const konumId = Number(s.konumId);
  const k = useQuery({ queryKey: anahtarlar.ayrinti('konum', konumId), queryFn: () => api.get<KonumAyrintiCevabi>(`/stok/konumlar/${konumId}`), enabled: konumId > 0 });
  if (!k.data?.raf || s.ambalajTur === '') return null;
  const o = s.ambalajOlcu === 'ozel' ? (sayi(s.ozelL) > 0 && sayi(s.ozelW) > 0 && sayi(s.ozelH) > 0 ? { L: sayi(s.ozelL), W: sayi(s.ozelW), H: sayi(s.ozelH) } : null) : olcuBul(s.ambalajTur, s.ambalajOlcu);
  if (!o) return null;
  const g = sigma(o, k.data.raf), istenen = Number(s.ambalajSayisi || '0');
  return (
    <p className={`tc-stok-tam tc-stok-bilgi ${g.sigar && (!istenen || istenen <= g.yanYana) ? '' : 'tc-stok-bilgi-uyari'}`}>
      {k.data.konum.kod} gözü iç ölçüsü {g.ic}; ambalaj {olcuMetni(o)}.{' '}
      {g.sigar ? `Yan yana ${g.yanYana} ambalaj sığar${istenen > g.yanYana ? `; ${istenen} ambalaj bu göze sığmaz, fazlası başka göze` : ''}.` : 'Bu ambalaj göze sığmaz.'}
    </p>
  );
}

// Fason işi seçilince dönen adet firmada kalanla önerilir; depocu sayınca değiştirir. Kalan yoksa öneri boştur. Hurda eski dönüşlerdendir.
// Firmada muayenesi olan işte kararı beklenen parça dönemez; öneri kabul ve ret edilenlerdir.
export function fasonOnerilenAdet(x: { gonderilen: number; donen: number; hurda: number; muayene?: FasonIsi['muayene'] }): string {
  const kalan = x.muayene ? x.muayene.kabul + x.muayene.ret : x.gonderilen - x.donen - x.hurda;
  return kalan > 0 ? String(kalan) : '';
}

// Satırı fason işine bağlayan alanlar: dönen kart rotadan, önerilen adet firmada kalandır; parti ve ambalaj işten dönüşte sorulmaz.
const fasonIsiAlanlari = (x: FasonIsi): Partial<Satir> => ({
  fasonIsEmriId: String(x.isEmriId), donusYolu: x.donusYolu, sonrakiFirma: x.sonrakiFirma ?? '', yeniKontrol: rotaKontrollu(x.kontrolModeli), dogrudanSevkFirmasi: x.dogrudanSevkFirmasi ?? '', dogrudanSevk: false, hasarAdet: '', muayene: x.muayene ?? null, retAdet: x.muayene?.ret ? String(x.muayene.ret) : '', konumId: '', kart: String(x.donenKart.malzemeId),
  miktar: fasonOnerilenAdet(x), elleMiktar: false, gidenKart: '', gidenMiktar: '', gidenParti: '', ambalajTur: '', tedarikciPartiNo: '', dokumNo: '', sertifikaNo: '', sertifikaOzet: '', sertifikaAdi: '',
  fasonIsEtiketi: `${x.donenKart.kod ?? `#${x.donenKart.malzemeId}`}${x.donenKart.ad ? ` · ${x.donenKart.ad}` : ''}${x.statulu ? ` (OP ${x.opNo} statüsünde)` : ''}`,
});

// 1205: fason dönüşü yalnız karantinaya girer; GKK kararına kadar karar bekliyor durur.
const karantinaSorgusu = { queryKey: anahtarlar.liste('karantina-konumlari', {}), queryFn: () => api.get<KonumlarCevabi>('/stok/konumlar?tur=karantina&sayfaBoyu=200') };
function KarantinaKonumu({ s, degistir }: { s: Satir; degistir: (d: Partial<Satir>) => void }) {
  const k = useQuery(karantinaSorgusu);
  const hata = useAlanHatasi();
  return (
    <Secim etiket="Karantina konumu" {...hata('konumId')} value={s.konumId} onChange={(e) => degistir({ konumId: e.target.value })} bosSecenek="İlk karantina konumu"
      ipucu="Parça GKK kararına kadar karantinada karar bekliyor durur."
      secenekler={(k.data?.satirlar ?? []).map((x) => ({ deger: String(x.id), baslik: `${x.kod}${x.ad ? ` · ${x.ad}` : ''}` }))} />
  );
}

// 3708: kaynağında muayeneli fasonda (sonraki adım fason değil) dönüş karantinasız girer; depocu yalnız adet ve hasarı sayar.
export const HASAR_FAZLA = 'Hasarlı adet kabul edilen adetten büyük olamaz.';
// Firmada muayenesi olan işte bütün parça hasarlı dönebilir; o zaman dönen adet sıfırdır.
export const hasarFazlaMi = (s: Pick<Satir, 'donusYolu' | 'hasarAdet' | 'miktar' | 'muayene'>): boolean =>
  s.donusYolu === 'adet-hasar' && !s.muayene && Number(s.hasarAdet ?? '0') > Number(s.miktar === '' ? '0' : s.miktar);
// Aktarım satırı mal kabule girmez; ana Kabul et onu normal girişe çevirip sunucudan ret alırdı, depocu aktarımı yaptığını sanırdı.
export const aktarimdaMi = (s: Pick<Satir, 'fasonIsEmriId' | 'donusYolu'>): boolean => !!s.fasonIsEmriId && s.donusYolu === 'aktarim';
// 3990: fason işine bağlı olmayan dönüş giden malzemeyi kutudan düşer; kutu seçilmezse sunucu ham "konumId" hatası verirdi.
export const fasonKutusuz = (s: Pick<Satir, 'hizmetKarti' | 'donus' | 'fasonIsEmriId' | 'fasonKonumId'>): boolean =>
  !!s.hizmetKarti && s.donus === 'fason' && !s.fasonIsEmriId && !s.fasonKonumId;
export const FASON_SIPARISSIZ = 'Satın alma siparişine bağlı değil; kabulden sonra "Sipariş bağı bekliyor" sekmesinden bağlanır.';
// Düzeltmede gelmeyen kalemin miktarı 0 yazılır; onun giden malzemesi sorulmaz.
const isesizDonus = (s: Satir): boolean => s.hizmetKarti !== '' && s.donus === 'fason' && s.fasonIsEmriId === '' && s.miktar.trim() !== '0';
// Fason işine bağlı olmayan dönüşün boş alanları; boş seçim sunucuya 0 gider, kişi ne eksik olduğunu göremezdi.
export const fasonNedenleri = (satirlar: readonly Satir[], partiSorulan: ReadonlySet<number>, isiSecilebilir: (s: Satir) => boolean = () => false): string[] => [
  // "Fason işi" alanı kutu seçilmeden yalnız siparişin gönderilmiş açık işinde görünür; ötekinde olmayan alan istenmez.
  kalemNedeni(satirlar, (s) => fasonKutusuz(s) && !isiSecilebilir(s), 'fasondan dönüşte fason kutusunu seçin.'),
  kalemNedeni(satirlar, (s) => fasonKutusuz(s) && isiSecilebilir(s), 'fasondan dönüşte fason işini ya da fason kutusunu seçin.'),
  kalemNedeni(satirlar, (s) => isesizDonus(s) && !kartMi(s.gidenKart), 'giden malzemeyi seçin.'),
  kalemNedeni(satirlar, (s) => isesizDonus(s) && s.gidenParti === '' && partiSorulan.has(s.anahtar), 'giden partiyi seçin.'),
].filter((x) => x !== null);
const kutuSorgusu = (kutu: number) => ({ queryKey: anahtarlar.ayrinti('konum', kutu), enabled: kutu > 0, queryFn: () => api.get<KonumAyrintiCevabi>(`/stok/konumlar/${kutu}`) });
// Kutuda giden kartın birden çok partisi olan kalemler: hangisinin düşeceği sorulur.
export function useGidenPartisiSorulan(satirlar: readonly Satir[]): ReadonlySet<number> {
  const isesiz = satirlar.filter((s) => isesizDonus(s) && Number(s.fasonKonumId) > 0 && kartMi(s.gidenKart));
  const kutular = [...new Set(isesiz.map((s) => Number(s.fasonKonumId)))];
  const okunan = useQueries({ queries: kutular.map(kutuSorgusu) });
  return new Set(isesiz.filter((s) => (okunan[kutular.indexOf(Number(s.fasonKonumId))]?.data?.bakiyeler ?? []).filter((b) => String(b.malzemeId) === s.gidenKart).length > 1).map((s) => s.anahtar));
}
export const AKTARIM_KABULDE_YOK = 'Aktarım satırı mal kabule girmez: satırdaki "Aktarımı kaydet" ile kaydedin, sonra satırı kaldırın.';
export const RET_FAZLA = 'Ret adedi dönen adetten büyük olamaz.';
export const retFazlaMi = (s: Pick<Satir, 'muayene' | 'retAdet' | 'miktar'>): boolean => !!s.muayene && Number(s.retAdet ?? '0') > Number(s.miktar === '' ? '0' : s.miktar);
export function muayeneOzeti(m: NonNullable<FasonIsi['muayene']>): string {
  return [`Firmada ${String(m.kabul)} kabul`, ...(m.ret > 0 ? [`${String(m.ret)} ret`] : [])].join(', ') + (m.bekleyen > 0 ? `; ${String(m.bekleyen)} parça muayene kararı bekliyor, karar yazılmadan dönemez.` : '.');
}
function MuayeneDonusu({ s, degistir }: { s: Satir; degistir: (d: Partial<Satir>) => void }) {
  const fazla = retFazlaMi(s);
  const hata = useAlanHatasi();
  return (
    <>
      {s.muayene && s.muayene.ret > 0 ? <Girdi etiket="Ret adedi" {...hata('fasonIsi.retAdet')} inputMode="numeric" value={s.retAdet ?? ''} onChange={(e) => degistir({ retAdet: e.target.value })} aria-invalid={fazla || undefined}
        ipucu={fazla ? RET_FAZLA : 'Dönen adedin içindeki muayenede ret edilen parça; karantinaya girer, uygunsuzluğu açıktır.'} /> : null}
      <Girdi etiket="Hasarlı adet" {...hata('fasonIsi.hasarAdet')} inputMode="numeric" value={s.hasarAdet ?? ''} onChange={(e) => degistir({ hasarAdet: e.target.value })}
        ipucu="Firmada ya da yolda bozulan, dönen adede yazılmayan parça; firmadan düşülür. Hepsi hasarlıysa dönen adede 0 yazın." />
    </>
  );
}
function HasarAdedi({ s, degistir }: { s: Satir; degistir: (d: Partial<Satir>) => void }) {
  const fazla = hasarFazlaMi(s);
  const hata = useAlanHatasi();
  return (
    <>
      <Girdi etiket="Hasarlı adet" {...hata('fasonIsi.hasarAdet')} inputMode="numeric" value={s.hasarAdet ?? ''} onChange={(e) => degistir({ hasarAdet: e.target.value })} aria-invalid={fazla || undefined}
        ipucu={fazla ? HASAR_FAZLA : s.yeniKontrol ? 'Parça karantinasız Kabul konumuna girer; hasarlı adet firmadan düşülür.' : 'Firmada kaynağında muayene yapıldı: parça karantinasız Kabul konumuna girer; hasarlı adet firmadan düşülür.'} />
    </>
  );
}

// 4298 (madde 9): parça firmadan sonraki firmaya gider; kayıtta TMI'ye girer ve aynı komutta sonraki firmaya çıkar (depoya gelmez).
function DogrudanSevk({ s, degistir }: { s: Satir; degistir: (d: Partial<Satir>) => void }) {
  return (
    <div className="tc-stok-tam">
      <IsaretKutusu etiket={`Doğrudan sonraki firmaya (${s.dogrudanSevkFirmasi ?? ''})`} checked={s.dogrudanSevk === true} onChange={(e) => degistir({ dogrudanSevk: e.target.checked })} />
      {s.dogrudanSevk && <p className="tc-stok-bilgi" role="status"><span>Parça depoya gelmez: kayıtta Kabul konumuna girer ve aynı anda <strong>{s.dogrudanSevkFirmasi}</strong> firmasına gönderilir.</span></p>}
    </div>
  );
}

// 3708: sonraki adım da fasonsa parça TMI'ye dönmez; ilk firmanın bildirdiği adet sonraki firmaya aktarılır (stok hareketi yok).
function FasonAktarimi({ isEmriId, sonrakiFirma }: { isEmriId: number; sonrakiFirma: string }) {
  const [saglam, setSaglam] = useState('');
  const [hurda, setHurda] = useState('0');
  const [onay, setOnay] = useState(false);
  const { komut, soruBekliyor, onayPenceresi } = useStokKomutu((g: Pick<FasonAktarimGovdesi, 'malzemeler'>) => korumaliPost<{ uyarilar?: string[] }>('/stok/fason-aktarimi', { isEmriId, saglamAdet: Number(saglam), hurdaAdet: Number(hurda || '0'), ...g }), 'Aktarım kaydedildi.', () => { setSaglam(''); setOnay(false); });
  const gecerli = saglam !== '' && Number.isInteger(Number(saglam)) && Number(saglam) >= 0;
  const hedef = sonrakiFirma || 'sonraki firma';
  // Alan dış mal kabul formunun içindedir: Enter formu göndermesin, aktarım onayını açsın.
  const enter = (e: KeyboardEvent<HTMLInputElement>): void => { if (e.key === 'Enter') { e.preventDefault(); if (gecerli) setOnay(true); } };
  return (
    <fieldset className="tc-stok-tam tc-stok-aktarim">
      <legend>Sonraki firmaya aktarım</legend>
      <p className="tc-stok-bilgi"><span>Sonraki firma: <strong>{hedef}</strong>. Parça firmadan doğrudan oraya gider; mal kabule girmez, stok hareketi yazılmaz.</span></p>
      <div className="tc-stok-iki">
        <Girdi etiket="Sağlam adet" inputMode="numeric" value={saglam} onChange={(e) => setSaglam(e.target.value)} onKeyDown={enter} required />
        <Girdi etiket="Hurda adet" inputMode="numeric" value={hurda} onChange={(e) => setHurda(e.target.value)} onKeyDown={enter} />
      </div>
      {!gecerli && <p className="tc-stok-bilgi" role="status">Sağlam adedi girin (0 ya da tam sayı); düğme o zaman açılır.</p>}
      <div className="tc-stok-sag">
        <Dugme tur="birincil" simge="check" onClick={() => setOnay(true)} disabled={!gecerli}>Aktarımı kaydet</Dugme>
      </div>
      <OnayPenceresi acik={onay && !soruBekliyor} baslik="Aktarımı kaydet" onayMetni="Kaydet" yukleniyor={komut.isPending} onayla={() => komut.mutate({})} vazgec={() => setOnay(false)}>
        <p>{saglam} sağlam, {hurda || '0'} hurda adet <strong>{hedef}</strong> firmasına aktarılacak. Kayıt geri alınmaz.</p>
      </OnayPenceresi>
      {onayPenceresi}
    </fieldset>
  );
}

function FasonDonusu({ s, degistir }: { s: Satir; degistir: (d: Partial<Satir>) => void }) {
  const kutular = useQuery({ queryKey: anahtarlar.liste('fason-kutulari', {}), queryFn: () => api.get<KonumlarCevabi>('/stok/konumlar?tur=fason&sayfaBoyu=200') });
  const kutu = Number(s.fasonKonumId);
  const kutuIci = useQuery(kutuSorgusu(kutu));
  const hata = useAlanHatasi();
  const partiler = (kutuIci.data?.bakiyeler ?? []).filter((b) => String(b.malzemeId) === s.gidenKart);
  const emirIsi = s.siparisFasonIsi ?? '';
  const isler = useQuery({
    queryKey: anahtarlar.liste('fason-isleri', kutu > 0 ? { kutu } : { isEmriId: emirIsi }), enabled: kutu > 0 || emirIsi !== '',
    queryFn: () => api.get<FasonIsleriCevabi>(kutu > 0 ? `/stok/fason-isleri?konumId=${kutu}` : `/stok/fason-isleri?isEmriId=${emirIsi}`),
  });
  const isSec = (v: string): void => {
    const x = (isler.data?.isler ?? []).find((i) => String(i.isEmriId) === v);
    if (!x) { degistir({ fasonIsEmriId: '', fasonIsEtiketi: '', donusYolu: '', sonrakiFirma: '', yeniKontrol: false, dogrudanSevkFirmasi: '', dogrudanSevk: false, hasarAdet: '', muayene: null, retAdet: '', kart: s.islenen?.no ?? '', ...(s.elleMiktar ? {} : { miktar: '' }) }); return; }
    degistir(fasonIsiAlanlari(x));
  };
  useEffect(() => {
    if (!s.bekleyenFasonIsi || !isler.data) return;
    const v = s.bekleyenFasonIsi;
    degistir({ bekleyenFasonIsi: '' });
    if (isler.data.isler.some((i) => String(i.isEmriId) === v)) isSec(v);
  }, [isler.data, s.bekleyenFasonIsi]);
  return (
    <>
      <div className="tc-stok-tam tc-stok-secenekler" role="group" aria-label="Hizmet dönüşü">
        <Dugme tur={s.donus === 'fason' ? 'birincil' : 'ikincil'} simge="box" aria-pressed={s.donus === 'fason'} onClick={() => degistir({ donus: 'fason', kart: s.islenen?.no ?? '', fasonIsEmriId: '', fasonIsEtiketi: '' })}>Fasondan malzeme döndü</Dugme>
        <Dugme tur={s.donus === 'hizmet' ? 'birincil' : 'ikincil'} simge="check" aria-pressed={s.donus === 'hizmet'} onClick={() => degistir({ donus: 'hizmet', kart: s.hizmetKarti, isOnayi: '' })}>Malzeme dönmedi (yalnız hizmet)</Dugme>
      </div>
      {s.donus === 'fason' ? (
        <>
          {!(emirIsi !== '' && s.fasonIsEmriId) && <Secim etiket="Fason kutusu" value={s.fasonKonumId} onChange={(e) => { degistir({ fasonKonumId: e.target.value, gidenParti: '' }); if (s.fasonIsEmriId) isSec(''); }} bosSecenek="Seçin" required={!s.fasonIsEmriId} {...hata('fason.konumId')}
            secenekler={(kutular.data?.satirlar ?? []).map((k) => ({ deger: String(k.id), baslik: `${k.kod}${k.ad ? ` · ${k.ad}` : ''}` }))} />}
          {(isler.data?.isler.length ?? 0) > 0 && (
            <Secim etiket="Fason işi" value={s.fasonIsEmriId} onChange={(e) => isSec(e.target.value)} bosSecenek="İşe bağlı değil" {...hata('fasonIsi')}
              ipucu="Emrin fason adımı: dönen parça rotadaki çıktıyla girer, kalan firmada eksik görünür."
              secenekler={isler.data!.isler.map((i) => ({ deger: String(i.isEmriId), baslik: `${i.emirNo} · OP ${i.opNo}${i.adim ? ` ${i.adim}` : ''} · giden ${i.gonderilen}, dönen ${i.donen}, hurda ${i.hurda}` }))} />
          )}
          {s.fasonIsEmriId ? <p className="tc-stok-tam tc-stok-bilgi">Dönen: <strong>{s.fasonIsEtiketi}</strong></p> : <>
          <MalzemeSecici etiket="Giden malzeme" zorunlu {...hata('fason.malzemeId')} deger={s.gidenKart} degistir={(gidenKart) => degistir({ gidenKart, gidenParti: '' })} />
          <Girdi etiket="Giden miktar" inputMode="decimal" value={s.gidenMiktar} onChange={(e) => degistir({ gidenMiktar: e.target.value })} ipucu="Boşsa dönen miktar kadar düşülür." {...hata('fason.miktar')} />
          {partiler.length > 1 && (
            <Secim etiket="Giden parti" value={s.gidenParti} onChange={(e) => degistir({ gidenParti: e.target.value })} bosSecenek="Seçin" required ipucu="Kutuda bu kartın birden çok partisi var." {...hata('fason.partiId')}
              secenekler={partiler.map((b) => ({ deger: b.partiId === null ? 'yok' : String(b.partiId), baslik: `${b.partiEtiketi ?? 'Parti bilinmiyor'} · ${miktarMetni(b.miktar)}` }))} />
          )}
          </>}
          {kutular.data && kutular.data.satirlar.length === 0 && !s.fasonIsEmriId && <p className="tc-stok-tam tc-stok-bilgi">Fason kutusu yok: Konumlar, Fason kutuları sekmesinden açın.</p>}
        </>
      ) : <p className="tc-stok-tam tc-stok-bilgi">Hizmet stoğa girmez; yalnız satın almaya teslim bilgisi gider.</p>}
    </>
  );
}

const SERTIFIKA_KABUL = '.pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp';

function SertifikaDosyasi({ s, degistir }: { s: Satir; degistir: (d: Partial<Satir>) => void }) {
  const [oran, setOran] = useState<number | null>(null);
  const [yuklemeHatasi, setHata] = useState<string | null>(null);
  const alanHatasi = useAlanHatasi();
  const hata = yuklemeHatasi ?? alanHatasi('sertifika').hata ?? null;
  const sec = async (dosya: File | null): Promise<void> => {
    setHata(null);
    degistir({ sertifikaOzet: '', sertifikaAdi: '' });
    if (!dosya) return;
    degistir({ sertifikaYukleniyor: true });
    setOran(0);
    try {
      const ozet = await dosyaYukle(new Uint8Array(await dosya.arrayBuffer()), setOran);
      degistir({ sertifikaOzet: ozet, sertifikaAdi: dosya.name.slice(-120), sertifikaYukleniyor: false });
    } catch (e) {
      setHata(e instanceof DosyaHatasi ? e.message : hataMetni(e));
      degistir({ sertifikaYukleniyor: false });
    } finally {
      setOran(null);
    }
  };
  const ipucu = oran !== null ? `Yükleniyor: %${Math.round(oran * 100)}` : s.sertifikaAdi ? `${s.sertifikaAdi} yüklendi; mal kabulde partiye bağlanır.` : null;
  // 4094: tarayıcının kendi dosya kutusu ("Choose File") yerine irsaliye belgesindeki gibi Türkçe düğme; etiket üstte, durum altta.
  const kimlik = useId();
  const dosya = useRef<HTMLInputElement>(null);
  return (
    <div className={`tc-alan${hata ? ' tc-alan-hatali' : ''}`}>
      <span className="tc-alan-etiket" id={`${kimlik}-e`}>Sertifika dosyası</span>
      <span className="tc-stok-mk-dosya">
        <Dugme tur="ikincil" simge="upload" disabled={oran !== null} aria-describedby={`${kimlik}-e`} title="PDF ya da görsel; en çok 200 MB. Çizim merkezinde sertifika olarak durur." onClick={() => dosya.current?.click()}>
          {s.sertifikaAdi ? 'Değiştir' : 'Dosya seç'}
        </Dugme>
      </span>
      <input ref={dosya} hidden type="file" accept={SERTIFIKA_KABUL} aria-label="Sertifika dosyası" aria-describedby={`${kimlik}-a`} disabled={oran !== null}
        onChange={(e) => { void sec(e.target.files?.[0] ?? null); e.target.value = ''; }} />
      {(hata ?? ipucu) && <p id={`${kimlik}-a`} className="tc-alan-alt" role={hata ? 'alert' : undefined}>{hata ?? ipucu}</p>}
    </div>
  );
}

// Kartın küçük resmi (2872): kare çizim merkezinin ortak ucundan okunur (688 a: oturum açan herkes okur). Resmi olmayan kartta
// yer tutucu çizilmez: mal kabulün satırları çoğu kartta boş ikonla kalabalıklaşmasın.
export function MalzemeResmi({ id, ad }: { id: number; ad: string }) {
  const resim = useKucukResimler('malzemeler', [id]).get(id);
  if (!resim) return null;
  return <div className="tc-stok-tam"><KucukResimKutusu resim={resim} ad={ad} boy="orta" /></div>;
}

const SIPARIS_REVIZYONSUZ = { siparisRevizyonu: '', yururlukRevizyonu: '', revizyonUyusmuyor: false } as const;

// 2877: parti sipariş satırının revizyonuyla açılır, resim ise kartın yürürlükteki revizyonunu gösterir. Eski revizyonla verilmiş
// sipariş dönerse depocu farkı satırda görür.
export function RevizyonUyarisi({ siparis, yururlukte }: { siparis: string; yururlukte: string }) {
  return (
    <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">
      Sipariş <strong>{siparis}</strong> revizyonuyla verildi; yürürlükteki revizyon <strong>{yururlukte}</strong>. Parçayı siparişteki revizyona göre kontrol edin; resim yürürlükteki revizyonu gösterebilir.
    </p>
  );
}

// 3712: dönen kart siparişteki işlenen parçadan farklıysa (fason dönüşü) kabul ikinci bir onay ister; eşleşmede ek adım yoktur.
export const farkliKart = (s: Satir): boolean => s.hizmetKarti !== '' && s.donus === 'fason' && !!s.islenen && s.kart !== '' && s.kart !== s.islenen.no;
export const farkliOnaysiz = (s: Satir): boolean => farkliKart(s) && s.farkliOnay !== s.kart;
// Çok satırlı formda depocu onayın hangi satırda eksik olduğunu görmeli; satır sırası formdaki sıradır.
export function onayBekleyenMetni(satirlar: readonly Satir[]): string | null {
  const sira = satirlar.flatMap((s, i) => (farkliOnaysiz(s) ? [`${String(i + 1)}.`] : []));
  if (sira.length === 0) return null;
  return satirlar.length === 1 ? 'Farklı kartla kabul için satırdaki onay bekleniyor.' : `Farklı kartla kabul için ${sira.join(', ')} satırdaki onay bekleniyor.`;
}

export function IslenenBlogu({ s }: { s: Satir }) {
  if (!s.islenen) return null;
  const bil = [s.siparisRevizyonu ? `Rev ${s.siparisRevizyonu}` : '', s.siparisDonusumu ? `Kalan ${birimliMiktar(s.siparisDonusumu.kalanMiktar, s.siparisDonusumu.birim)}` : '', s.islenen.emir ? `Emir ${s.islenen.emir}` : ''].filter(Boolean);
  return (
    <div className="tc-stok-tam tc-stok-islenen" data-islenen={s.islenen.no}>
      <span className="tc-stok-islenen-etk">İşlenen malzeme</span>
      <b>{s.islenen.etiket || `#${s.islenen.no}`}</b>
      {bil.length > 0 && <span className="tc-stok-islenen-bil">{bil.map((x) => <span key={x}>{x}</span>)}</span>}
    </div>
  );
}

// 3712: üç durum. Eşleşiyor (yeşil), farklı kart (amber, onay ister), malzeme dönmedi (gri; işlenen parça firmada görünür kalır).
// donen null: kutuya yazılıyor, kart henüz seçilmedi; farklı kart uyarısı ve onay düğmesi çıkmaz.
// gonderilmedi: işe parça gitmemişse dönen kart eşleşse de yeşil çıkmaz.
export function EslesmeDurumu({ s, degistir, donen, gonderilmedi = false }: { s: Satir; degistir: (d: Partial<Satir>) => void; donen: string | null; gonderilmedi?: boolean }) {
  if (!s.islenen || s.hizmetKarti === '') return null;
  if (s.donus === 'hizmet') {
    return <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-pasif" role="status"><span>Malzeme dönmedi: <strong>{s.islenen.etiket}</strong> firmada görünür kalır.</span></p>;
  }
  if (s.kart === '') return null;
  if (!farkliKart(s)) return gonderilmedi ? null : <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-iyi" role="status"><span>Dönen kart işlenen malzemeyle eşleşiyor.</span></p>;
  if (donen === null) return null;
  const onayli = s.farkliOnay === s.kart;
  return (
    <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">
      <span>Siparişteki işlenen malzeme <strong>{s.islenen.etiket}</strong>; dönen kart <strong>{donen}</strong>. {onayli ? 'Farklı kartla kabul onaylandı.' : 'Kabul için onay gerekir.'}</span>
      {onayli
        ? <Dugme tur="ikincil" onClick={() => degistir({ farkliOnay: '' })}>Onayı kaldır</Dugme>
        : <Dugme tur="ikincil" onClick={() => degistir({ farkliOnay: s.kart })}>Farklı kartla kabul et</Dugme>}
    </p>
  );
}

// 4477: kartı GKK isteyen stok satırı satın almada ve "diğer"de karantinaya girer; müşteri iadesi kartın ayarına bakmadan girer (4892).
// Depocu kaydetmeden önce görür.
export const gkkGiderMi = (belgeTuru: string | undefined, kartGkk: boolean | undefined, s: Pick<Satir, 'hizmetKarti' | 'fasonIsEmriId' | 'emirsizDonus'>): boolean =>
  (belgeTuru === 'iade' || (kartGkk === true && (belgeTuru === 'satin_alma' || belgeTuru === 'diger'))) && s.hizmetKarti === '' && s.fasonIsEmriId === '' && s.emirsizDonus !== true;

// 4579 ön izleme: B seçeneğinde ambalaj, parti ve sertifika kalemde açılır bölümdedir; dolu alan varsa açık gelir.
// Parti alanları kalemde tek sırada (geniş kapta beşi yan yana).
function PartiAlanlari({ s, tur, cokLotlu, degistir }: { s: Satir; tur: MalzemeTuru | null; cokLotlu: boolean; degistir: (d: Partial<Satir>) => void }) {
  const hata = useAlanHatasi();
  if (!partiAlinirMi(tur)) return null;
  return (
    <div className="tc-stok-tam tc-stok-mk-parti">
      <Girdi etiket="Tedarikçi parti no" {...hata('parti')} value={s.tedarikciPartiNo} onChange={(e) => degistir({ tedarikciPartiNo: e.target.value })} {...(cokLotlu && s.tedarikciPartiNo === '' ? { ipucu: 'Yazılmadı; lotlar yalnız otomatik lot no ile ayrılır.', title: LOT_IPUCU } : lotluMu(tur) ? { ipucu: 'Boşsa lot otomatik verilir.', title: LOT_IPUCU } : {})} />
      <Girdi etiket="Döküm no" {...hata('parti.dokumNo')} value={s.dokumNo} onChange={(e) => degistir({ dokumNo: e.target.value })} />
      <Girdi etiket="Sertifika no" {...hata('parti.sertifikaNo')} value={s.sertifikaNo} onChange={(e) => degistir({ sertifikaNo: e.target.value })} />
      <Girdi etiket="Son kullanma tarihi" {...hata('sonKullanma')} type="date" value={s.sonKullanma} onChange={(e) => degistir({ sonKullanma: e.target.value })} ipucu="SKT takipli kartta zorunlu." />
      <SertifikaDosyasi s={s} degistir={degistir} />
    </div>
  );
}

// 4601: siparişten gelen kalemin malzemesi yazı olarak durur: ad, stok kodu, sipariş no ve kalan tek bakışta; kaldır düğmesi yanında.
function SiparisliMalzeme({ s, kalan, lotSirasi, id, ad, kod }: { s: Satir; kalan: SiparisDonusumu | null; lotSirasi: number; id: number; ad: string | null; kod: string | null }) {
  const siparis = s.siparisEtiketi.split(' · ')[0] ?? '';
  const parcalar = s.siparisEtiketi.split(' · ');
  const baslik = ad ?? parcalar[parcalar.length - 1] ?? '';
  return (
    <div className="tc-stok-mk-malzeme" data-siparis-satiri={s.siparisSatirId}>
      {id > 0 && <MalzemeResmi id={id} ad={baslik} />}
      <div className="tc-stok-mk-malzeme-yazi">
        <div className="tc-stok-mk-tur"><strong>{baslik}</strong><SiparisTuru tur="malzeme" /></div>
        <span>{[kod, `Sipariş ${siparis}`, s.siparisRevizyonu ? `Rev ${s.siparisRevizyonu}` : null, lotSirasi > 0 ? `${String(lotSirasi)}. lot` : null].filter(Boolean).join(' · ')}
          {kalan && <> · Kalan <KalanHucresi x={kalan} /></>}</span>
      </div>
    </div>
  );
}

const ayrintiDolu = (s: Satir): boolean => s.ambalajTur !== '' || [s.tedarikciPartiNo, s.dokumNo, s.sertifikaNo, s.sonKullanma, s.sertifikaAdi].some((x) => x !== '');

// 4682: konum yazarak aranır; boşsa kalem mal kabul alanına girer. GKK'ya giden kalem önce yalnız karantinaya girer; aranan yer onun
// onaydan sonraki hedef rafıdır (isteğe bağlı, malzeme kendiliğinden taşınmaz). Kalem GKK'ya dönerse seçilen raf hedefe, GKK'dan
// çıkarsa hedef konuma geçer; GKK için seçilen karantina konumu düşer (GKK'sız mal karantinaya serbest girmez). Kart daha okunmadıysa
// (hazır değil) seçim yerinde kalır.
// Seçilen konum alanın altında da yazar: telefonda dar alan uzun kodun sonunu keser.
function KalemKonumu({ s, degistir, gkk, hazir, oneri }: { s: Satir; degistir: (d: Partial<Satir>) => void; gkk: boolean; hazir: boolean; oneri: { konumId: number; kod: string } | null }) {
  const alan = gkk ? 'hedefKonumId' : 'konumId';
  const hata = useAlanHatasi();
  const deger = s[alan] ?? '';
  const karantina = useQuery({ ...karantinaSorgusu, enabled: gkk });
  const karantinalar = karantina.data?.satirlar;
  const rafKaldi = gkk && s.konumId !== '' && karantinalar !== undefined && !karantinalar.some((k) => String(k.id) === s.konumId);
  const gkkydi = useRef(false);
  const id = Number(rafKaldi ? s.konumId : deger);
  const secili = useQuery({ queryKey: anahtarlar.ayrinti('konum', id), queryFn: () => api.get<KonumAyrintiCevabi>(`/stok/konumlar/${id}`), enabled: id > 0 });
  const kalanTur = secili.data?.konum.tur;
  useEffect(() => {
    if (gkk) gkkydi.current = true;
    // Yalnız rafa yerleştirmenin kabul ettiği yer hedefe geçer (istasyon, ara alan gibi yerler düşer); tür okunana kadar beklenir.
    if (rafKaldi && !secili.isPending) degistir({ konumId: '', hedefKonumId: s.hedefKonumId || (kalanTur && !RAFA_DISI_KONUMLAR.includes(kalanTur) ? s.konumId : '') });
    if (gkk || !hazir) return;
    if (s.hedefKonumId) degistir({ konumId: s.hedefKonumId, hedefKonumId: '' });
    else if (gkkydi.current && karantinalar?.some((k) => String(k.id) === s.konumId)) degistir({ konumId: '' });
    // Bundan sonra elle seçilen konuma dokunulmaz.
    gkkydi.current = false;
  }, [gkk, hazir, rafKaldi, secili.isPending]);
  const etiket = secili.data ? konumEtiketi(secili.data.konum) : oneri?.konumId === id ? oneri.kod : `Konum ${deger}`;
  const once = karantinalar?.length === 1 ? `Önce karantina (${karantinalar[0]!.kod}).` : 'Önce karantina.';
  const ipucu = id > 0 ? `Seçili: ${etiket}` : gkk ? 'İsteğe bağlı; onaydan sonra.' : 'Raf için kod ya da ad yazın.';
  return (
    <>
      {gkk && (karantinalar?.length ?? 0) > 1 && <KarantinaKonumu s={s} degistir={degistir} />}
      <KonumSecici etiket={gkk ? 'Hedef raf' : 'Konum'} {...hata(alan)} deger={id > 0 ? { id, etiket } : null} degistir={(k) => degistir({ [alan]: k === null ? '' : String(k.id) })}
        disarida={gkk ? RAFA_DISI_KONUMLAR : MAL_KABUL_DISI_KONUMLAR} yerTutucu={gkk ? 'Raf kodu' : 'Kabul alanı'} ipucu={gkk ? `${once} ${ipucu}` : ipucu} />
      {oneri && deger === '' && (
        <span className="tc-stok-mk-oneri">Öneri: <strong className="tc-stok-mono">{oneri.kod}</strong>
          <button type="button" className="tc-stok-bag" onClick={() => degistir({ [alan]: String(oneri.konumId) })}>Uygula</button></span>
      )}
    </>
  );
}

function SatirGirdisi({ s, no, degistir, sil, lotSirasi, kalan, odakla, baskaLot, belgeTuru, hataVar = false, iade, siparis, hatalar }: { s: Satir; no: number; degistir: (d: Partial<Satir>) => void; sil?: () => void; lotSirasi: number; kalan: SiparisDonusumu | null; odakla: boolean; baskaLot: (() => void) | undefined; belgeTuru?: string; hataVar?: boolean; iade: IadeBaglami; siparis: AcikSiparisSatiri | undefined; hatalar: readonly AlanHatasi[] }) {
  const alanlar = new Map(hatalar.flatMap((h) => (h.yol === null ? [] : [[h.yol, alanMetni(h)] as const])));
  const hata = (yol: string): { hata?: string } => { const h = alanlar.get(yol); return h === undefined ? {} : { hata: h }; };
  const o = useMalzemeOzeti(s.kart);
  // 4579 b: ambalaj, parti ve sertifika açılır bölümdedir; doluysa, kart SKT takipliyse (tarih zorunlu) ya da kabul reddedildiyse açık gelir.
  // Bir kez açılan kapanmaz: prop yeniden false olunca tarayıcının açık bölümü React'ça kapatılmasın.
  const [ayrintiAcik, setAyrintiAcik] = useState(false);
  const ayrintiGerekli = hataVar || lotSirasi > 0 || ayrintiDolu(s) || o.data?.ozet.sktTakipli === true;
  useEffect(() => { if (ayrintiGerekli) setAyrintiAcik(true); }, [ayrintiGerekli]);
  const id = o.data?.ozet.id ?? 0;
  const tur = o.data?.ozet.tur ?? null;
  const ayar = useQuery({ queryKey: anahtarlar.ayrinti('malzeme', id), queryFn: () => api.get<MalzemeAyrintiCevabi>(`/stok/malzemeler/${id}`), enabled: id > 0 });
  const oneri = useQuery({ queryKey: [...anahtarlar.hepsi, 'goz-onerisi', id], queryFn: () => api.get<GozOnerisiCevabi>(`/stok/malzemeler/${id}/goz-onerisi`), enabled: id > 0 });
  // Malzemenin kayıtlı ambalajı ve ambalaj içi miktarı hatırlanır (önizlemedeki "son kullanılan ölçü").
  const [hatirlandi, setHatirlandi] = useState(0);
  useEffect(() => {
    const a = ayar.data?.ayar; if (!a || hatirlandi === id) return;
    setHatirlandi(id);
    if (a.varsayilanAmbalaj && s.ambalajTur === '') {
      const ici = a.ambalajlar.find((x) => x.tur === a.varsayilanAmbalaj!.tur && x.olcu === a.varsayilanAmbalaj!.olcu)?.iciMiktar;
      degistir({ ambalajTur: a.varsayilanAmbalaj.tur, ambalajOlcu: a.varsayilanAmbalaj.olcu, ...(ici ? { ambalajIci: miktarMetni(ici).replace(/\./g, '') } : {}) });
    }
  }, [ayar.data, id]);
  // 4601: siparişe bağlı düz malzeme kalemi (hizmet, sevk değil) sade satırdır.
  const sade = siparisMalzemesiMi(s);
  // Yeni lotta yazılacak ilk şey lot numarasıdır; odak oraya gelir (alan, kartın türü okununca çizilir).
  const kutu = useRef<HTMLFieldSetElement>(null);
  const odaklandi = useRef(false);
  useEffect(() => {
    if (!odakla || odaklandi.current) return;
    const lot = kutu.current?.querySelector<HTMLInputElement>('.tc-stok-mk-parti input');
    if (lot) { odaklandi.current = true; lot.focus(); }
  });
  const kartsiz = sade && (s.kartElle === true || !kartMi(s.kart));
  const siparisBirimi = s.siparisDonusumu?.birim ?? '';
  const birimi = useQuery({ queryKey: [...anahtarlar.malzemeOzeti(Number(s.kart)), siparisBirimi], enabled: birimiOkunmadiMi(s), retry: false,
    queryFn: () => api.get<MalzemeOzetiCevabi>(`/stok/malzemeler/${s.kart}/ozet?siparisBirimi=${encodeURIComponent(siparisBirimi)}`) });
  useEffect(() => { if (birimi.data && birimiOkunmadiMi(s)) degistir(kartinBirimiyle(s, birimi.data, lotSirasi > 0)); }, [birimi.data, s.kart, s.donusumKarti]);
  const gkk = gkkGiderMi(belgeTuru, o.data?.ozet.gkk, s);
  const parcalar = s.siparisEtiketi.split(' · ');
  const hizmetAdi = s.hizmetKarti === '' ? null : s.hizmetAdi || (parcalar.length > 1 ? parcalar.at(-1)! : null);
  return (
    <AlanHatalari value={alanlar}>
    <fieldset ref={kutu} className={`tc-stok-satir${sade ? ' tc-stok-mk-sade' : ''}`}>
      <legend className={sade ? 'tc-gizli-etiket' : undefined}>{`Kalem ${String(no)}`}</legend>
      {/* 4601: siparişten gelen malzeme kalemi tek satırdır (malzeme siparişten gelir, aranmaz); hizmet, fason ve sevk kalemi başlıklı kalır. */}
      {!sade && (
      <div className="tc-stok-tam tc-stok-mk-kalem-bas">
        {id > 0 && <MalzemeResmi id={id} ad={o.data?.ozet.ad ?? o.data?.ozet.kod ?? ''} />}
        {s.siparisSatirId ? (
          <span className="tc-stok-mk-siparis"><Simge ad="file" boyut="k" /><span title={s.siparisEtiketi}>
              <span className="tc-stok-mk-tur"><SiparisTuru tur={kalemTuru(s)} />{hizmetAdi !== null && <strong>{hizmetAdi}</strong>}</span>
              <span>Sipariş satırı: <strong>{parcalar[0]}</strong>{s.siparisRevizyonu && <> · <strong>Rev {s.siparisRevizyonu}</strong></>}</span></span>
            <Dugme simge="x" aria-label="Bağı kaldır" title="Sipariş bağını kaldır" onClick={() => degistir({ getiren: null, siparisSatirId: '', siparisEtiketi: '', siparisDonusumu: null, siparisMiktari: '', ...SIPARIS_REVIZYONSUZ, hizmetKarti: '', hizmetAdi: '', islenen: null, farkliOnay: '', isOnayi: '', ...(s.hizmetKarti && !s.fasonIsEmriId ? { kart: '' } : {}) })} /></span>
        ) : <span />}
        {sil && <Dugme simge="trash" aria-label={`Kalem ${String(no)}: kaldır`} title="Kalemi kaldır" onClick={sil} />}
      </div>
      )}
      {s.siparisSatirId && s.revizyonUyusmuyor && <RevizyonUyarisi siparis={s.siparisRevizyonu} yururlukte={s.yururlukRevizyonu} />}
      {s.siparisSatirId && <IslenenBlogu s={s} />}
      <SiparisFasonIsi s={s} x={siparis} degistir={degistir} />
      <EslesmeDurumu s={s} degistir={degistir} gonderilmedi={isUyarilari(s, siparis).includes('gonderilmedi')} donen={o.data?.ozet ? [o.data.ozet.kod, o.data.ozet.ad].filter(Boolean).join(' · ') : null} />
      {s.sevkKalemiId && (
        <p className="tc-stok-tam tc-stok-bilgi">{s.emirsizDonus === true ? 'Fasondan dönen' : 'Sevkiyat kalemi'}: <strong>{s.sevkEtiketi}</strong>{' '}
          {s.bagKilitli !== true && <Dugme tur="ikincil" onClick={() => degistir({ getiren: null, sevkKalemiId: '', sevkEtiketi: '', ...(s.emirsizDonus === true ? { emirsizDonus: false, gidenKart: '', gidenParti: '', gidenMiktar: '', fasonKonumId: '' } : {}) })}>Bağı kaldır</Dugme>}</p>
      )}
      {s.hizmetKarti && <FasonDonusu s={s} degistir={degistir} />}
      {s.emirsizDonus === true && s.kart !== '' && s.kart !== s.gidenKart && (
        <EmirsizGidenMiktar s={s} degistir={degistir} donenBirim={o.data?.ozet.birim ?? null} />
      )}
      {s.hizmetKarti && s.donus === 'hizmet' ? (
        <Girdi etiket={`Teslim alınan miktar${o.data?.ozet.birim ? ` (${o.data.ozet.birim})` : ''}`} {...hata('miktar')} inputMode="decimal" value={s.miktar} onChange={(e) => degistir({ miktar: e.target.value, elleMiktar: true })} required />
) : s.fasonIsEmriId && s.donusYolu === 'aktarim' ? (
        <FasonAktarimi isEmriId={Number(s.fasonIsEmriId)} sonrakiFirma={s.sonrakiFirma ?? ''} />
      ) : s.fasonIsEmriId ? <>
      {!s.siparisSatirId && <>
        <p className="tc-stok-tam tc-stok-bilgi">Dönen: <strong>{s.fasonIsEtiketi}</strong></p>
        <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-pasif">{FASON_SIPARISSIZ}</p>
      </>}
      <Girdi etiket="Dönen adet" {...hata('miktar')} inputMode="numeric" value={s.miktar} onChange={(e) => degistir({ miktar: e.target.value, elleMiktar: true })} required ipucu={s.muayene ? muayeneOzeti(s.muayene) : s.donusYolu === 'adet-hasar' ? 'Öneri firmada kalandır; saydığını yaz.' : 'Öneri firmada kalandır; saydığını yaz. Sağlam ve hatalıyı GKK ayırır.'} />
      {s.muayene ? <MuayeneDonusu s={s} degistir={degistir} /> : s.donusYolu === 'adet-hasar' ? <HasarAdedi s={s} degistir={degistir} /> : <KarantinaKonumu s={s} degistir={degistir} />}
      {s.dogrudanSevkFirmasi ? <DogrudanSevk s={s} degistir={degistir} /> : null}
      </> : <>
      {kartsiz && (
        <div className="tc-stok-tam tc-stok-mk-kartsiz">
          <p className="tc-stok-bilgi"><span>Siparişte malzeme kartı yok: <strong>{parcalar.at(-1)}</strong>. Gelen malzemenin kartını seçin.</span></p>
          <MalzemeSecici etiket="Malzeme" zorunlu {...hata('malzemeId')} deger={s.kart} degistir={(kart) => degistir({ kart, kartElle: true })} />
          {birimi.isError && <DurumKutusu durum="hata" mesaj={hataMetni(birimi.error)} yenile={() => void birimi.refetch()} />}
        </div>
      )}
      <div className="tc-stok-tam tc-stok-mk-ana">
        {sade ? <SiparisliMalzeme s={s} kalan={kalan} lotSirasi={lotSirasi} id={id} ad={kartsiz ? null : o.data?.ozet.ad ?? null} kod={o.data?.ozet.kod ?? null} />
          : <MalzemeSecici etiket={s.hizmetKarti ? 'Dönen malzeme' : 'Malzeme'} {...hata('malzemeId')} deger={s.kart} degistir={(kart) => degistir({ kart })} />}
        <Girdi etiket={`Sayılan miktar${o.data?.ozet.birim ? ` (${o.data.ozet.birim})` : ''}`} {...hata('miktar')} inputMode="decimal" data-sayilan={s.anahtar} value={toplamHesapla(s)} required
          onChange={(e) => degistir({ miktar: e.target.value, elleMiktar: true, ...(s.siparisDonusumu && ikinciBirim(s.siparisDonusumu) !== null ? { siparisMiktari: '' } : {}) })}
          {...(s.ambalajTur !== '' ? { ipucu: 'Ambalajdan hesaplanır; değiştirilebilir.' } : {})} />
        <div className="tc-stok-mk-konum">
          <KalemKonumu s={s} degistir={degistir} gkk={gkk} hazir={o.data !== undefined} oneri={oneri.data?.oneri ?? null} />
        </div>
        {sade && sil && <span className="tc-stok-mk-sil"><Dugme simge="trash" aria-label={`Kalem ${String(no)}: kaldır`} title="Kalemi kaldır" onClick={sil} /></span>}
      </div>
      {belgeTuru === 'iade' && <IadeKalemi s={{ ...s, miktar: toplamHesapla(s) }} malzemeId={id} birim={o.data?.ozet.birim ?? null} {...iade} degistir={degistir} />}
      {s.siparisSatirId && s.siparisDonusumu && (ikinciBirim(s.siparisDonusumu) !== null || birimFarkli(s.siparisDonusumu)) && (
        <div className="tc-stok-tam tc-stok-iki">
          <IkinciBirimGirdisi d={s.siparisDonusumu} stokMiktar={toplamHesapla(s)} degistir={(miktar, siparisMiktari) => degistir({ miktar, elleMiktar: true, siparisMiktari })} />
          <SiparisMiktariGirdisi d={s.siparisDonusumu} deger={s.siparisMiktari ?? ''} degistir={(siparisMiktari) => degistir({ siparisMiktari })} {...hata('siparisMiktari')} />
        </div>
      )}
      {s.siparisSatirId && s.siparisDonusumu && <BirimKarsiligi d={kalan ?? s.siparisDonusumu} girilen={toplamHesapla(s)} />}
      <AcilirBolum className="tc-stok-tam tc-stok-mk-ayrinti" baslik={partiAlinirMi(tur) ? 'Ambalaj, parti ve sertifika' : 'Ambalaj'} simge="layers" ilkAcik={ayrintiAcik || ayrintiGerekli}>
        <AmbalajSecimi s={s} degistir={degistir} />
        <PartiAlanlari s={s} tur={tur} cokLotlu={lotSirasi > 0} degistir={degistir} />
      </AcilirBolum>
      {baskaLot && sade && s.siparisDonusumu && tur !== null && partiAlinirMi(tur) && <div className="tc-stok-tam"><Dugme tur="ikincil" simge="plus" aria-label={`Kalem ${String(no)}: başka lot ekle`} onClick={baskaLot}>Başka lot ekle</Dugme></div>}
      <SigmaBilgisi s={s} />
      {gkk && (
        <p className="tc-stok-tam tc-stok-bilgi" data-gkk-gider=""><Simge ad="clipboard-check" /> <span><strong>GKK'ya gider:</strong> karantinaya karar bekliyor girer; kararı Kalite Merkezi verir. Onaylanınca {s.hedefKonumId ? 'hedef rafa' : 'rafa'} yerleştirilir ya da doğrudan üretime verilir; kendiliğinden taşınmaz.</span></p>
      )}
      </>}
    </fieldset>
    </AlanHatalari>
  );
}

// 4731: giden parça başka kartla döndü. Birimler farklıysa firmadan düşecek miktar tahmin edilmez, sorulur (sunucu da ister).
function EmirsizGidenMiktar({ s, degistir, donenBirim }: { s: Satir; degistir: (d: Partial<Satir>) => void; donenBirim: string | null }) {
  const birim = useMalzemeOzeti(s.gidenKart).data?.ozet.birim ?? null;
  const farkli = birim !== null && donenBirim !== null && birim !== donenBirim;
  return <Girdi etiket={`Giden miktar${birim === null ? '' : ` (${birim})`}`} {...useAlanHatasi()('fason.miktar')} inputMode="decimal" required={farkli} value={s.gidenMiktar} onChange={(e) => degistir({ gidenMiktar: e.target.value })}
    ipucu={farkli ? 'Dönen kartın birimi farklı; giden miktarı yazın.' : 'Boşsa dönen miktar kadar düşülür.'} />;
}

export function satirGovdesi(s: Satir): MalKabulGovdesi['satirlar'][number] {
  const sevk = s.sevkKalemiId ? { sevkKalemiId: Number(s.sevkKalemiId) } : {};
  // 3712: onay yalnız o dönen kart için verilmişse gider; sunucu farklı kartı onaysız reddeder.
  const farkli = farkliKart(s) && s.farkliOnay === s.kart ? { farkliKartOnayi: true } : {};
  return { ...satirGirdisi(s), ...sevk, ...farkli, ...iadeGirdisi(s) };
}
function satirGirdisi(s: Satir): MalKabulGovdesi['satirlar'][number] {
  if (s.hizmetKarti && s.donus === 'hizmet') return { malzemeId: Number(s.hizmetKarti), miktar: miktarGirdisi(s.miktar), siparisSatirId: Number(s.siparisSatirId) };
  if (s.fasonIsEmriId) {
    return { malzemeId: Number(s.kart), miktar: miktarGirdisi(s.miktar), ...(s.konumId ? { konumId: Number(s.konumId) } : {}), parti: null, ...(s.siparisSatirId ? { siparisSatirId: Number(s.siparisSatirId) } : {}), fasonIsi: { isEmriId: Number(s.fasonIsEmriId), ...(s.donusYolu === 'adet-hasar' && Number(s.hasarAdet) > 0 ? { hasarAdet: Number(s.hasarAdet) } : {}), ...(s.muayene && s.muayene.ret > 0 && s.retAdet !== '' ? { retAdet: Number(s.retAdet) } : {}), ...(s.dogrudanSevk && s.dogrudanSevkFirmasi ? { dogrudanSevk: true } : {}) }, ambalaj: null };
  }
  // Giden miktar yalnız başka kartla dönüşte sorulur; kart geri çevrilince alanda kalan eski değer gitmez.
  const fason = s.hizmetKarti || s.emirsizDonus === true ? { fason: { malzemeId: Number(s.gidenKart), konumId: Number(s.fasonKonumId), ...(s.gidenMiktar && !(s.emirsizDonus === true && s.kart === s.gidenKart) ? { miktar: miktarGirdisi(s.gidenMiktar) } : {}),
    ...(s.gidenParti ? { partiId: s.gidenParti === 'yok' ? null : Number(s.gidenParti) } : {}) } } : {};
  const parti = s.tedarikciPartiNo || s.dokumNo || s.sertifikaNo ? { tedarikciPartiNo: s.tedarikciPartiNo, dokumNo: s.dokumNo, sertifikaNo: s.sertifikaNo } : null;
  // 4731: giden parça aynı kartla dönünce lotu da aynıdır; kişi yeni parti bilgisi yazarsa yeni lot açılır.
  const kendiLotu = s.emirsizDonus === true && s.kart === s.gidenKart && !['', 'yok'].includes(s.gidenParti) && parti === null && !s.sertifikaOzet && !s.sonKullanma ? { partiId: Number(s.gidenParti) } : {};
  const ozel = s.ambalajOlcu === 'ozel' ? { uzunlukCm: miktarGirdisi(s.ozelL), genislikCm: miktarGirdisi(s.ozelW), yukseklikCm: miktarGirdisi(s.ozelH) } : null;
  return {
    malzemeId: Number(s.kart), miktar: miktarGirdisi(toplamHesapla(s)), ...(s.konumId ? { konumId: Number(s.konumId) } : {}), parti, ...kendiLotu,
    ...(s.siparisSatirId ? { siparisSatirId: Number(s.siparisSatirId), ...(s.siparisMiktari ? { siparisMiktari: miktarGirdisi(s.siparisMiktari) } : {}) } : {}), ...fason,
    ambalaj: s.ambalajTur ? { tur: s.ambalajTur, olcu: s.ambalajOlcu, ozelOlcu: ozel, adet: s.ambalajSayisi ? Number(s.ambalajSayisi) : null } : null,
    ...(s.sertifikaOzet ? { sertifika: { ozet: s.sertifikaOzet, dosyaAdi: s.sertifikaAdi } } : {}),
    ...(s.sonKullanma ? { sonKullanma: s.sonKullanma } : {}),
    ...(s.hedefKonumId ? { hedefKonumId: Number(s.hedefKonumId) } : {}),
  };
}

export function useKonumSecenekleri(disarida: readonly string[] = []) {
  const k = useQuery({ queryKey: anahtarlar.liste('konum-secimi', {}), queryFn: () => api.get<KonumlarCevabi>('/stok/konumlar?sayfaBoyu=200') });
  return (k.data?.satirlar ?? []).filter((x) => x.kod !== 'KABUL' && !disarida.includes(x.tur)).map((x) => ({ deger: String(x.id), baslik: `${x.kod}${x.ad ? ` · ${x.ad}` : ''}` }));
}
// Sunucunun mal kabulde reddettiği konum türleri (stok kurallar.ts MAL_KABUL_DISI_KONUMLAR): bu yerler kendi akışlarıyla dolar.
export const MAL_KABUL_DISI_KONUMLAR = ['uretim_cikisi', 'hurda', 'yolda', 'sevkiyat'] as const;

// Aynı irsaliye ikinci kez alınıyor olabilir: düzeltilmemiş belgelerden irsaliye no'su aynı olanlar (boşluk ve harf farkı sayılmaz).
export function ayniIrsaliyeliBelgeler(belgeler: readonly MalKabulOzeti[], irsaliye: string): MalKabulOzeti[] {
  const n = (x: string) => x.trim().toUpperCase();
  const aranan = n(irsaliye);
  if (aranan === '') return [];
  return belgeler.filter((b) => b.duzeltenId === null && b.irsaliyeNo !== null && n(b.irsaliyeNo) === aranan);
}
function AyniIrsaliye({ irsaliye }: { irsaliye: string }) {
  const q = useQuery({
    queryKey: anahtarlar.liste('ayni-irsaliye', { irsaliye }), enabled: irsaliye.trim() !== '',
    queryFn: () => api.get<MalKabullerCevabi>(`/stok/mal-kabuller?metin=${encodeURIComponent(irsaliye.trim())}&sayfaBoyu=20`),
  });
  const l = ayniIrsaliyeliBelgeler(q.data?.satirlar ?? [], irsaliye);
  if (l.length === 0) return null;
  return (
    <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">
      <span>Bu irsaliye no ile kabul var:</span>
      {l.map((b) => <Link key={b.id} to={`/stok/mal-kabul/${b.id}`} className="tc-stok-mono">{b.no}</Link>)}
      <span>Aynı irsaliye ikinci kez alınıyor olabilir; belgeyi açıp kontrol edin.</span>
    </p>
  );
}

// 4601: yeni kabulde kalemler siparişten gelir; satır listesi boş kalabilir, her kalem kaldırılabilir, "Kalem ekle" yalnız siparişsiz türde.
// iade: belgenin müşterisi ve düzeltilen belge; sevk listesi bunlarla okunur (yalnız iade türünde).
interface IadeBaglami { musteri: IadeMusterisi | null; duzeltilenId: number | null }
const siparisi = (s: Satir, siparisler: readonly AcikSiparisSatiri[] | undefined): AcikSiparisSatiri | undefined => (s.siparisSatirId === '' ? undefined : siparisler?.find((x) => String(x.id) === s.siparisSatirId));
const IADESIZ: IadeBaglami = { musteri: null, duzeltilenId: null };
export function SatirListesi({ satirlar, setSatirlar, belgeTuru, hataVar = false, ekle = true, bosOlabilir = false, iade = IADESIZ, siparisler, hatalar = [] }: { satirlar: Satir[]; setSatirlar: (f: (s: Satir[]) => Satir[]) => void; belgeTuru?: string; hataVar?: boolean; ekle?: boolean; bosOlabilir?: boolean; iade?: IadeBaglami; siparisler?: readonly AcikSiparisSatiri[] | undefined; hatalar?: readonly AlanHatasi[] }) {
  // Yeni lot siparişin son lotunun altına gelir; araya girip lotların sırasını kaydırmaz.
  const [yeniLot, yeniLotYaz] = useState<ReadonlySet<number>>(new Set());
  const baskaLot = (anahtar: number) => {
    const yeni = baskaLotEkle(satirlar, anahtar);
    yeniLotYaz(new Set(yeni.filter((x) => !satirlar.some((y) => y.anahtar === x.anahtar)).map((x) => x.anahtar)));
    setSatirlar(() => yeni);
  };
  return (
    <>
      {satirlar.map((s, i) => (
        <SatirGirdisi key={s.anahtar} s={s} no={i + 1} kalan={lotKalani(s, satirlar)} lotSirasi={lotSirasi(s, satirlar)} odakla={yeniLot.has(s.anahtar)} baskaLot={lotlari(s, satirlar).at(-1)?.anahtar === s.anahtar ? () => { baskaLot(s.anahtar); } : undefined} hataVar={hataVar} iade={iade} siparis={siparisi(s, siparisler)} hatalar={hatalar.filter((h) => suruyorMu(h, s))} {...(belgeTuru === undefined ? {} : { belgeTuru })}
          degistir={(d) => setSatirlar((l) => kalemDegistir(l, s.anahtar, d))}
          {...(satirlar.length > 1 || bosOlabilir ? { sil: () => setSatirlar((l) => kalaniYenile(l.filter((x) => x.anahtar !== s.anahtar))) } : {})} />
      ))}
      {ekle && <div><Dugme tur="ikincil" simge="plus" onClick={() => setSatirlar((l) => [...l, bosSatir()])}>Kalem ekle</Dugme></div>}
    </>
  );
}
export { bosSatir, type Satir };

// Satın alma kabulünde açık sipariş satırları (4601): tek kutu sipariş no, malzeme adı ya da stok kodu, tedarikçi, emir ve projede arar;
// stok kodu ve kart adı katalogda aranır, o kartın satırları da gelir. Tablo kısa sütunludur (Sipariş, Malzeme, Tedarikçi, Kalan, Termin);
// emir ve proje yalnız aramadadır; sığmayınca kart olur, Ekle hep görünür. Eklenen satırın düğmesi "Eklendi" olur. Arama tek siparişe inerse "Siparişin tümünü ekle" çıkar.
// Kalem varken ve arama boşken liste kapanır: form kısa kalır. Arama kutusu formdadır: irsaliyeden okunan sipariş no buraya yazılır (3063).
const LISTE_SINIRI = 8;
function AcikSiparisler({ sec, ara, araYaz, ekliler, liste }: { sec: (l: AcikSiparisSatiri[]) => void; ara: string; araYaz: (s: string) => void; ekliler: ReadonlySet<string>; liste: boolean }) {
  const a = useQuery({ queryKey: anahtarlar.liste('acik-siparis-satirlari', {}), queryFn: () => api.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari') });
  const metin = ara.trim().length >= 2 ? ara.trim() : null;
  const k = useQuery({ queryKey: [...anahtarlar.hepsi, 'kart-ara', metin], queryFn: () => api.get<AraCevabi>(`/stok/ara?q=${encodeURIComponent(metin!)}`), enabled: metin !== null });
  const kartlar = new Set((metin === null ? [] : k.data?.sonuclar ?? []).flatMap((x) => (x.tur === 'malzeme' ? [x.malzemeId] : [])));
  const bulunan = acikSiparisAra(a.data?.satirlar ?? [], ara, kartlar);
  const ekli = (x: AcikSiparisSatiri): boolean => ekliler.has(String(x.id));
  const siparisler = new Set(bulunan.map((x) => x.siparisNo || x.talepNo));
  const eklenecek = bulunan.filter((x) => !ekli(x));
  const tumu = ara.trim() !== '' && siparisler.size === 1 && eklenecek.length > 1 ? eklenecek : null;
  const gorunen = ara.trim() === '' ? bulunan.slice(0, LISTE_SINIRI) : bulunan;
  const sutunlar: Sutun<AcikSiparisSatiri>[] = [
    { anahtar: 'siparis', baslik: 'Sipariş', mono: true, hucre: (x) => x.siparisNo || x.talepNo },
    { anahtar: 'kalem', kartta: true, baslik: 'Malzeme', hucre: (x) => (
      <span className="tc-stok-mk-sonuc">
        <span><span>{hizmetAdiMi(x) ?? x.kalemAdi}</span> <SiparisTuru tur={siparisTuru(x)} />{x.emirIptal === true && <> <Rozet ton="uyari">Emri iptal</Rozet></>}{x.parcaRevizyonu && <span>{` · Rev ${x.parcaRevizyonu}`}</span>}{x.revizyonUyusmuyor === true && <> <Rozet ton="uyari">{`Yürürlükte ${x.yururlukRevizyonu ?? ''}`}</Rozet></>}</span>
        {hizmetAdiMi(x) !== null && hizmetAdiMi(x) !== x.kalemAdi && <span className="tc-stok-mk-sonuc-alt">{x.kalemAdi}</span>}
        {x.uygulananMalzeme && <span className="tc-stok-mk-sonuc-alt">{[x.uygulananMalzeme.kod, x.uygulananMalzeme.ad].filter(Boolean).join(' · ')}</span>}
        {x.parcaHali && <span className="tc-stok-mk-sonuc-alt">{parcaStatusuMetni(x.parcaHali)}</span>}
      </span>
    ) },
    { anahtar: 'tedarikci', kartta: true, baslik: 'Tedarikçi', kes: true, hucre: (x) => x.tedarikciAdi },
    { anahtar: 'kalan', kartta: true, baslik: 'Kalan', hizala: 'sag', hucre: (x) => <KalanHucresi x={x} /> },
    { anahtar: 'termin', kartta: true, baslik: 'Termin', hucre: (x) => tarihMetni(x.beklenenTeslim) },
    { anahtar: 'sec', kartta: true, sabit: 'sag', baslik: '', hucre: (x) => (ekli(x) ? <Rozet ton="tamam">Eklendi</Rozet> : <Dugme tur="ikincil" simge="plus" onClick={() => sec([x])}>Ekle</Dugme>) },
  ];
  if (a.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(a.error)} yenile={() => void a.refetch()} />;
  return (
    <div className="tc-stok-mk-arama">
      <Girdi etiket="Sipariş ya da malzeme ara" type="search" value={ara} onChange={(e) => araYaz(e.target.value)} placeholder="Sipariş no, malzeme adı ya da stok kodu, tedarikçi" />
      {tumu && <div className="tc-stok-sag"><Dugme tur="birincil" simge="plus" onClick={() => sec(tumu)}>{`Siparişin tümünü ekle (${String(tumu.length)})`}</Dugme></div>}
      {(liste || ara.trim() !== '') && <>
        <Tablo etiket="Açık sipariş satırları" sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(x) => x.id} mesgul={a.isPending}
          bosMesaj={ara.trim() ? 'Aramaya uyan açık sipariş satırı yok.' : 'Teslim bekleyen sipariş yok.'} />
        {ara.trim() === '' && bulunan.length > LISTE_SINIRI && <p className="tc-stok-bilgi">{`${String(bulunan.length - LISTE_SINIRI)} açık satır daha; sipariş no ya da malzemeyle arayın.`}</p>}
      </>}
    </div>
  );
}
// Hizmet siparişinde satırın kartı varsayılan olarak dönen malzemedir (fason); "Malzeme dönmedi" hizmet kartını koyar.
// Kalem adı talebi açanın serbest metnidir; hizmet satırı hizmet kartının adıyla görünür.
const hizmetAdiMi = (x: AcikSiparisSatiri): string | null => (x.malzemeTur === 'hizmet' ? x.hizmetAdi || null : null);
// 3712: hizmet satırında işlenen parça; dönen kart varsayılan olarak odur.
const islenenParca = (x: AcikSiparisSatiri): IslenenParca | null => {
  const u = x.malzemeTur === 'hizmet' ? x.uygulananMalzeme : null;
  return u ? { no: String(u.no), etiket: [u.kod, u.ad].filter(Boolean).join(' · '), emir: x.emirNo ?? '' } : null;
};
export const siparistenSatir = (s: Satir, x: AcikSiparisSatiri): Satir => ({
  ...s, ...(x.malzemeTur === 'hizmet' ? { kart: islenenParca(x)?.no ?? '', hizmetKarti: String(x.malzemeId), donus: 'fason' as const } : { kart: x.malzemeId === null ? s.kart : String(x.malzemeId), hizmetKarti: '', ...(x.malzemeId === null ? { kartElle: true } : {}) }),
  ...(hizmetAdiMi(x) === null ? {} : { hizmetAdi: hizmetAdiMi(x)! }), islenen: islenenParca(x), farkliOnay: '', getiren: x.getiren ?? null,
  ...(x.malzemeTur === 'hizmet' && x.isEmriId != null ? { siparisFasonIsi: String(x.isEmriId), bekleyenFasonIsi: String(x.isEmriId) } : { siparisFasonIsi: '' }),
  miktar: onerilenMiktar(x), elleMiktar: true,
  siparisSatirId: String(x.id), siparisDonusumu: { miktar: x.miktar, kalanMiktar: x.kalanMiktar, birim: x.birim, stokBirimi: x.stokBirimi ?? null, donusum: x.donusum ?? null }, siparisEtiketi: [x.siparisNo || x.talepNo, x.tedarikciAdi, x.kalemAdi].filter(Boolean).join(' · '),
  siparisRevizyonu: x.parcaRevizyonu ?? '', yururlukRevizyonu: x.yururlukRevizyonu ?? '', revizyonUyusmuyor: x.revizyonUyusmuyor === true,
});

// Emrin eksikleri ("Eksikleri teslim al", kullanıcı kararı a): emir ekranı `?emir=<kimlik>` ile açar; eksik malzemeler satır olarak
// bir kez doldurulur, parti ve belge kuralları her mal kabulde olduğu gibi kalır. Hizmet bileşeni stoklanmaz, satır olmaz.
export const eksikSatirlari = (c: EmirTamamlamaCevabi): Satir[] => c.bilesenler
  .filter((b) => !b.hizmet && Number(b.eksik) > 0)
  .map((b) => ({ ...bosSatir(), kart: String(b.malzemeId), miktar: miktarMetni(b.eksik).replace(/\./g, ''), elleMiktar: true }));
// Depo sevk listesinden kabul (`?sevkKalemi=<kalem>`): kalemin malzemesi, kalan adedi ve alımda sipariş satırı bir kez doldurulur;
// sayılan miktar depoda düzeltilir.
export function sevkSatiri(k: DepoSevkSatiri): Satir {
  const kalan = k.adet === null ? '' : String(Math.max(0, Number(k.adet) - Number(k.kabulAdet ?? 0)));
  const etiket = [k.emirNo, k.opNo === null ? null : `OP ${k.opNo}`, k.malzemeAd, k.firmaAd].filter(Boolean).join(' · ');
  return {
    ...bosSatir(), kart: k.malzemeId === null ? '' : String(k.malzemeId), miktar: kalan === '' ? '' : miktarMetni(kalan).replace(/\./g, ''), elleMiktar: true,
    sevkKalemiId: String(k.kalemId), sevkEtiketi: etiket || `#${k.kalemId}`, getiren: k.tasima,
    ...(k.kaynak === 'alim' && k.siparisSatirId !== null ? { siparisSatirId: String(k.siparisSatirId), siparisEtiketi: etiket } : {}),
    ...(k.emirsizDonus ? { emirsizDonus: true, gidenKart: String(k.malzemeId), fasonKonumId: String(k.emirsizDonus.konumId), gidenParti: k.emirsizDonus.partiId === null ? 'yok' : String(k.emirsizDonus.partiId),
      ...(k.siparisSatirId === null ? {} : { siparisSatirId: String(k.siparisSatirId), siparisEtiketi: k.emirsizDonus.siparisNo ?? etiket }) } : {}),
  };
}
// 5588: malzeme alımı, beklediği sipariş satırlarıyla dolar; siparişsiz girilse aynı mal siparişten ikinci kez alınırdı. Satırlar kaleme bağlı kalır.
export function alimSatirlari(k: DepoSevkSatiri, acikSiparisler: readonly AcikSiparisSatiri[]): Satir[] {
  const { sevkKalemiId, sevkEtiketi, getiren } = sevkSatiri(k);
  return acikSiparisler.filter((x) => k.siparisSatirIdleri?.includes(x.id)).map((x) => ({ ...siparistenSatir(bosSatir(), x), sevkKalemiId, sevkEtiketi, getiren }));
}
// Fason dönüşü kalemi kendi fason işine bağlı gelir. İşin tek açık hizmet siparişi varsa satır ona da bağlanır; yoksa ya da birden çoksa
// depocu durmaz, dönüş siparişsiz yazılır. Adet kalemin kalanıdır, firmada kalanı geçmez.
export function fasonSevkSatiri(k: DepoSevkSatiri, is: FasonIsi, acikSiparisler: readonly AcikSiparisSatiri[]): Satir {
  const { sevkKalemiId, sevkEtiketi, getiren } = sevkSatiri(k);
  const firmada = fasonOnerilenAdet(is);
  return { ...fasonIsiSatiri(is, acikSiparisler, k.adet === null ? firmada : String(Math.max(0, Math.min(Number(firmada), Number(k.adet) - Number(k.kabulAdet ?? 0))))), sevkKalemiId, sevkEtiketi, getiren };
}
// 4746: sevkiyat kalemi olmayan dönüş, yalnız fason işiyle (Depo işleri "Fasondan dönecek" satırı).
export function fasonIsiSatiri(is: FasonIsi, acikSiparisler: readonly AcikSiparisSatiri[], kalan = fasonOnerilenAdet(is)): Satir {
  const siparisler = acikSiparisler.filter((x) => x.isEmriId === is.isEmriId && x.malzemeTur === 'hizmet');
  return {
    ...(siparisler.length === 1 ? siparistenSatir(bosSatir(), siparisler[0]!) : bosSatir()), ...fasonIsiAlanlari(is),
    miktar: kalan === '0' ? '' : kalan, bekleyenFasonIsi: '',
  };
}
function useFasonIsi(isEmriId: number | null) {
  const isler = useQuery({
    queryKey: anahtarlar.liste('fason-isleri', { isEmriId: String(isEmriId) }), enabled: isEmriId !== null,
    queryFn: () => api.get<FasonIsleriCevabi>(`/stok/fason-isleri?isEmriId=${String(isEmriId)}`),
  });
  const siparisler = useQuery({ queryKey: anahtarlar.liste('acik-siparis-satirlari', {}), enabled: isEmriId !== null, queryFn: () => api.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari') });
  return { isler, siparisler, is: isler.data?.isler.find((x) => x.isEmriId === isEmriId) };
}
// 4820: kendiliğinden dolan kaynak (sipariş satırı, sevk kalemi, fason işi, emir) forma bir kez girer. Bilgi formda durur: bu parçalar
// yalnız "Mal kabul" sekmesinde çizilir, sekme değişince silinir; kendi durumlarında dursa dönüşte aynı kalem ikinci kez eklenirdi.
interface Doldurma { dolduruldu: boolean; doldur: (satirlar: Satir[], tur?: 'satin_alma' | 'diger') => void }
const ayniKaynak = (x: Satir, y: Satir): boolean => (y.sevkKalemiId !== '' && x.sevkKalemiId !== '' ? x.sevkKalemiId === y.sevkKalemiId && (x.siparisSatirId === '' || y.siparisSatirId === '' || x.siparisSatirId === y.siparisSatirId)
  : (y.siparisSatirId !== '' && x.siparisSatirId === y.siparisSatirId) || (y.fasonIsEmriId !== '' && x.fasonIsEmriId === y.fasonIsEmriId));
// Kişi kalemi cevap gelmeden arayıp eklemiş olabilir: ikinci satır açılmaz, kişinin satırı sevk kalemine bağlanır.
export function doldurulanlariEkle(satirlar: readonly Satir[], yeni: readonly Satir[]): Satir[] {
  const l = satirlar.filter((x) => !bosMu(x));
  for (const y of yeni) {
    const i = l.findIndex((x) => ayniKaynak(x, y));
    if (i < 0) l.push(y);
    else if (y.sevkKalemiId !== '') l[i] = { ...l[i]!, sevkKalemiId: y.sevkKalemiId, sevkEtiketi: y.sevkEtiketi, ...(y.getiren == null ? {} : { getiren: y.getiren }) };
  }
  return l;
}
const FASON_ISI_KAPALI = 'Fason işi açık değil: adımı tamamlanmış ya da emri kapanmış olabilir.';
// `?fasonIsEmri=` tek başına: sevkiyat kalemi ve seçilmiş siparişi olmayan dönüş.
function FasonIsiKalemi({ isEmriId, dolduruldu, doldur }: { isEmriId: number } & Doldurma) {
  const { isler, siparisler, is } = useFasonIsi(isEmriId);
  useEffect(() => {
    if (!is || !siparisler.data || dolduruldu) return;
    doldur([fasonIsiSatiri(is, siparisler.data.satirlar)], 'satin_alma');
  }, [is, siparisler.data]);
  const hatali = [isler, siparisler].find((x) => x.isError);
  if (hatali && !dolduruldu) return <DurumKutusu durum="hata" mesaj={hataMetni(hatali.error)} yenile={() => void hatali.refetch()} />;
  if (dolduruldu || !isler.data || is) return null;
  return <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{FASON_ISI_KAPALI}</p>;
}
const SIPARIS_SATIRI_YOK = 'Sipariş satırı açık siparişlerde yok: kabul edilmiş ya da kapanmış olabilir.';
const useAcikSiparisler = (enabled: boolean) => useQuery({ queryKey: anahtarlar.liste('acik-siparis-satirlari', {}), enabled, queryFn: () => api.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari') });
// 5588: eski ekrandan siparişsiz gönderilen alım reddedilince sunucu kalemin sipariş satırlarını döner; form onlarla yeniden dolar.
const alimReddiMi = (hata: unknown): boolean => hata instanceof ApiHatasi && !!(hata.govde as { ayrinti?: { siparisSatirIdleri?: number[] } }).ayrinti?.siparisSatirIdleri?.length;
function alimReddi(hata: unknown, g: MalKabulGovdesi | undefined): { kalemId: string; idler: number[] } | null {
  if (!(hata instanceof ApiHatasi)) return null;
  const a = (hata.govde as { ayrinti?: { alan?: string; siparisSatirIdleri?: number[] } }).ayrinti;
  const sira = /^satirlar\.(\d+)\.sevkKalemiId$/.exec(a?.alan ?? ''), kalemId = sira === null ? undefined : g?.satirlar[Number(sira[1])]?.sevkKalemiId;
  return kalemId === undefined || !a?.siparisSatirIdleri?.length ? null : { kalemId: String(kalemId), idler: a.siparisSatirIdleri };
}
// Kişinin saydığı ve yazdığı korunur: malzemenin tek sipariş satırı varsa kaleme yalnız sipariş bağı eklenir. Kart birden çok satırdaysa ya da
// siparişte yoksa sayım kendiliğinden bölünmez: miktar boş gelir, sayılan adet formda söylenir.
export function alimiSipariseBagla(satirlar: readonly Satir[], kalemId: string, siparisler: readonly AcikSiparisSatiri[]): { satirlar: Satir[]; dagitilacak: string[] } {
  const dagitilacak: string[] = [];
  const yeni = satirlar.flatMap((s) => {
    if (s.sevkKalemiId !== kalemId) return [s];
    const kendi = siparisler.filter((x) => String(x.malzemeId) === s.kart), sayilan = toplamHesapla(s);
    const bag = (x: AcikSiparisSatiri, taban: Satir): Satir => ({ ...siparistenSatir(taban, x), miktar: '', elleMiktar: false, sevkKalemiId: kalemId, sevkEtiketi: s.sevkEtiketi, getiren: s.getiren ?? x.getiren ?? null });
    if (kendi.length === 1) return [{ ...bag(kendi[0]!, s), miktar: s.miktar, elleMiktar: s.elleMiktar }];
    if (sayilan !== '') dagitilacak.push(sayilan);
    return kendi.length === 0 ? siparisler.map((x) => bag(x, bosSatir())) : kendi.map((x) => bag(x, { ...s, anahtar: bosSatir().anahtar, ambalajSayisi: '', ambalajIci: '' }));
  });
  return { satirlar: yeni, dagitilacak };
}
function SiparistenDoldur({ idler, mesaj, doldur }: { idler: readonly number[]; mesaj: string; doldur: (l: AcikSiparisSatiri[]) => void }) {
  const acik = useAcikSiparisler(true);
  const l = acik.data?.satirlar.filter((x) => idler.includes(x.id)) ?? [], bos = l.length === 0;
  // Uzun formda gönderme düğmesi altta, bu kutu yukarıda kalır; görünür yere gelmezse kişi reddi görmez.
  const kutu = useRef<HTMLDivElement>(null);
  useEffect(() => { kutu.current?.scrollIntoView?.({ block: 'center' }); kutu.current?.querySelector('button')?.focus({ preventScroll: true }); }, [bos]);
  return (
    <div ref={kutu} role="alert" className="tc-stok-bilgi tc-stok-bilgi-uyari"><span>{mesaj}{bos && acik.data !== undefined && ` ${SIPARIS_SATIRI_YOK}`}</span>
      {!bos && <Dugme simge="clipboard-check" onClick={() => doldur(l)}>Sipariş satırlarını doldur</Dugme>}</div>
  );
}
function SevkKalemi({ kalemId, dolduruldu, doldur }: { kalemId: number } & Doldurma) {
  const l = useDepoSevk();
  const k = l.data?.find((x) => x.kalemId === kalemId && x.is === 'kabul');
  const isEmriId = k?.kaynak === 'fason-donus' ? k.isEmriId : null;
  const { isler, siparisler, is } = useFasonIsi(isEmriId);
  const alimda = (k?.siparisSatirIdleri ?? []).length > 0;
  const acik = useAcikSiparisler(alimda);
  useEffect(() => {
    if (!k || dolduruldu) return;
    if (alimda) {
      const l = acik.data === undefined ? [] : alimSatirlari(k, acik.data.satirlar);
      if (l.length > 0) doldur(l, 'satin_alma');
    } else if (isEmriId === null) {
      doldur([sevkSatiri(k)], (k.kaynak === 'alim' || k.emirsizDonus) && k.siparisSatirId !== null ? 'satin_alma' : 'diger');
    } else if (is && siparisler.data) {
      doldur([fasonSevkSatiri(k, is, siparisler.data.satirlar)], 'satin_alma');
    }
  }, [k, is, siparisler.data, acik.data]);
  const hatali = [l, isler, siparisler, acik].find((x) => x.isError);
  if (hatali && !dolduruldu) return <DurumKutusu durum="hata" mesaj={hataMetni(hatali.error)} yenile={() => void hatali.refetch()} />;
  if (dolduruldu || !l.data) return null;
  if (k && alimda && acik.data && alimSatirlari(k, acik.data.satirlar).length === 0) return <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{SIPARIS_SATIRI_YOK}</p>;
  if (k && (isEmriId === null || !isler.data || is)) return null;
  return <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{k ? FASON_ISI_KAPALI : 'Sevkiyat kalemi kabul beklemiyor: kabul edilmiş ya da tetiği geri alınmış olabilir.'}</p>;
}

// Fason işiyle açılan mal kabul adresi (2426, yer imi): `?fasonIsEmri=&siparisSatiri=&konum=`. Hizmet sipariş satırı, firmanın fason kutusu ve
// fason işi bir kez doldurulur; satır açık siparişlerde yoksa (kapanmış ya da başka depoda) depocu elle seçer.
export const fasonSiparisSatiri = (x: AcikSiparisSatiri, konumId: number | null, isEmriId: number): Satir => ({
  ...siparistenSatir(bosSatir(), x), miktar: '', elleMiktar: false,
  ...(konumId === null ? {} : { fasonKonumId: String(konumId) }), bekleyenFasonIsi: String(isEmriId),
});
function FasonSiparisi({ siparisSatirId, konumId, isEmriId, dolduruldu, doldur }: { siparisSatirId: number; konumId: number | null; isEmriId: number } & Doldurma) {
  const a = useQuery({ queryKey: anahtarlar.liste('acik-siparis-satirlari', {}), queryFn: () => api.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari') });
  const x = a.data?.satirlar.find((r) => r.id === siparisSatirId);
  useEffect(() => {
    if (!x || dolduruldu) return;
    doldur([fasonSiparisSatiri(x, konumId, isEmriId)], 'satin_alma');
  }, [x]);
  if (a.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(a.error)} yenile={() => void a.refetch()} />;
  if (!a.data || x || dolduruldu) return null;
  return <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Hizmet siparişi açık siparişlerde yok: kapanmış olabilir. Siparişi aşağıdan seçin.</p>;
}

function EmirEksikleri({ emirId, dolduruldu, doldur }: { emirId: number } & Doldurma) {
  const t = useQuery({ queryKey: anahtarlar.ayrinti('emir-tamamlama', emirId), queryFn: () => api.get<EmirTamamlamaCevabi>(`/stok/uretim-emirleri/${emirId}/tamamlama`) });
  useEffect(() => {
    if (!t.data || dolduruldu) return;
    doldur(eksikSatirlari(t.data));
  }, [t.data]);
  if (t.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(t.error)} yenile={() => void t.refetch()} />;
  if (!t.data) return null;
  const sayi = eksikSatirlari(t.data).length;
  return (
    <p className={`tc-stok-tam tc-stok-bilgi${sayi === 0 ? '' : ' tc-stok-bilgi-uyari'}`}>
      Emir <strong>{t.data.emir.emirNo}</strong>{' '}
      {sayi === 0 ? <Rozet ton="tamam">Eksik yok</Rozet> : <><Rozet ton="uyari">{sayi} eksik</Rozet><span>satırlara dolduruldu</span></>}
    </p>
  );
}

// 4470: Isler'den pencerede acilinca kendi basligi cizilmez.
// 4470: Isler satirindan gelen siparis satiri kaleme hazir dolar.
function SiparisSatiriDoldur({ id, dolduruldu, doldur }: { id: number } & Doldurma) {
  const a = useQuery({ queryKey: anahtarlar.liste('acik-siparis-satirlari', {}), queryFn: () => api.get<AcikSiparisSatirlariCevabi>('/stok/acik-siparis-satirlari') });
  const x = a.data?.satirlar.find((r) => r.id === id);
  useEffect(() => { if (x && !dolduruldu) doldur([siparistenSatir(bosSatir(), x)], 'satin_alma'); }, [x]);
  if (a.isError) return <DurumKutusu durum="hata" mesaj={hataMetni(a.error)} yenile={() => void a.refetch()} />;
  if (!a.data || x || dolduruldu) return null;
  return <p className="tc-stok-tam tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{SIPARIS_SATIRI_YOK}</p>;
}

// 4604 D4 (kart S3 a): mal kabul yalnız Fabrika Haritası'ndaki mal kabul alanına yazılır; alan yoksa sunucu kabulü durdurur. Depocu
// formu doldurmadan önce görür; haritayı düzenleyebilen kişiye harita bağlantısı da çıkar.
export const MAL_KABUL_ALANI_YOK = 'Mal kabul alanı tanımlanmamış; Fabrika Haritası\'nda mal kabul alanı çizin.';
function MalKabulAlaniUyarisi() {
  const haritaYazar = useIslem('atolye.salon-yaz');
  const k = useQuery({ queryKey: anahtarlar.liste('kabul-konumlari', {}), queryFn: () => api.get<KonumlarCevabi>('/stok/konumlar?tur=kabul&sayfaBoyu=200') });
  if (!k.data || k.data.satirlar.some((x) => x.aktif && x.yer !== null)) return null;
  return (
    <Bant ton="uyari" rol="alert" eylem={haritaYazar ? <Link className="tc-dugme tc-dugme-ikincil tc-dugme-normal" to="/atolye"><Simge ad="grid" />Fabrika Haritası</Link> : undefined}>
      {MAL_KABUL_ALANI_YOK}
    </Bant>
  );
}

export function MalKabul({ gomulu = false, siparisSatirId }: { gomulu?: boolean; siparisSatirId?: number } = {}) {
  const yazabilir = useIslem('stok.giris');
  const [tur, setTur] = useState<(typeof ELLE_MAL_KABUL_TURLERI)[number]>('satin_alma');
  // 4892: iadeyi gönderen müşteri; başka türe geçilince seçim durur ama gönderilmez.
  const [musteri, setMusteri] = useState<IadeMusterisi | null>(null);
  const [sahipSecimi, setSahipSecimi] = useState<KiminSecimi | undefined>(undefined);
  const [irsaliye, setIrsaliye] = useState('');
  // 5416: null, kişi dokunmadı; siparişte yazan değer işaretli görünür ve öyle yazılır.
  const [getirenSecimi, setGetirenSecimi] = useState<GetirenSecimi | null>(null);
  const [irsaliyeTarihi, setIrsaliyeTarihi] = useState('');
  // Uyarı yazarken değil, alandan çıkınca aranır.
  const [arananIrsaliye, setArananIrsaliye] = useState('');
  // 4601: satın alma kabulü boş başlar; kalemler sipariş aramasından eklenir. Siparişsiz türlerde boş bir kalemle başlanır.
  const [satirlar, setSatirlar] = useState<Satir[]>([]);
  useEffect(() => { if (tur !== 'satin_alma' && satirlar.length === 0) setSatirlar([bosSatir()]); }, [tur, satirlar.length]);
  const iadeEksik = tur === 'iade' ? iadeEksigi(musteri, satirlar.map((s) => ({ ...s, miktar: toplamHesapla(s) }))) : null;
  const kimin = useKiminMalzemesi({ tur, malzemeIdler: satirlar.map((s) => Number(s.kart)), secim: sahipSecimi });
  // İşin sayıları ve emrin iptali kalemde saklanmaz, açık siparişten okunur: eski taslak da bugünkü durumu görür.
  const hizmetSatirlari = satirlar.filter((s) => s.siparisSatirId !== '' && s.hizmetKarti !== '');
  const siparisler = useAcikSiparisler(hizmetSatirlari.length > 0);
  const siparisOkunuyor = siparisler.isLoading && hizmetSatirlari.some((s) => s.donus === 'fason' && s.fasonIsEmriId === '');
  const partiSorulan = useGidenPartisiSorulan(satirlar);
  const isiSecilebilir = (s: Satir): boolean => { const x = siparisi(s, siparisler.data?.satirlar); return (x?.fasonIsi?.gonderilen ?? 0) > 0 && x?.emirIptal !== true; };
  // "Kabul et"i kapatan her neden yazar: biri giderilince yalnız o düşer.
  const kabulNedenleri = [
    satirlar.some(aktarimdaMi) ? AKTARIM_KABULDE_YOK : null, ...fasonNedenleri(satirlar, partiSorulan, isiSecilebilir), siparisOkunuyor ? 'Sipariş bilgisi okunuyor.' : null, satirlar.some(birimiOkunmadiMi) ? 'Malzemenin birimi okunuyor.' : null,
    kalemNedeni(satirlar, (s) => isOnaysiz(s, siparisi(s, siparisler.data?.satirlar)), 'fason işinin uyarısını onaylayın.'), onayBekleyenMetni(satirlar), iadeEksik, kimin.eksik,
    satirlar.some(hasarFazlaMi) ? HASAR_FAZLA : null, satirlar.some(retFazlaMi) ? RET_FAZLA : null, satirlar.some((s) => s.sertifikaYukleniyor) ? 'Sertifika yükleniyor.' : null,
  ].filter((x) => x !== null);
  const [adres, setAdres] = useSearchParams();
  // 2890: iki sekme; seçim adreste durur. Teslim alamayan kişi formu görmez, doğrudan yapılanları görür.
  // 4560 D3: üçüncü sekme yalnız sipariş bağı bekleyen fason dönüşü varken (ya da sekme açıkken) görünür; sayı etikette.
  const bekleyenSayisi = useSiparisBagiBekleyenSayisi(yazabilir);
  const sekme: MalKabulSekmesi = yazabilir && adres.get('sekme') === 'bekleyen' ? 'bekleyen'
    : yazabilir && adres.get('sekme') !== 'yapilanlar' ? 'kabul' : 'yapilanlar';
  const sekmeSec = (s: MalKabulSekmesi) => setAdres((o) => { const y = new URLSearchParams(o); if (s === 'kabul') y.delete('sekme'); else y.set('sekme', s); return y; }, { replace: true });
  const emirId = Number(adres.get('emir'));
  const sevkKalemi = Number(adres.get('sevkKalemi'));
  const fasonIsEmri = Number(adres.get('fasonIsEmri'));
  const fasonSiparis = Number(adres.get('siparisSatiri'));
  const dolanlar = useRef(new Set<string>());
  const kaynaklar = { siparis: `siparis:${String(siparisSatirId)}`, sevk: `sevk:${String(sevkKalemi)}`, fason: `fason:${String(fasonIsEmri)}:${String(fasonSiparis)}`, emir: `emir:${String(emirId)}` };
  const doldurma = (kaynak: string): Doldurma => ({
    dolduruldu: dolanlar.current.has(kaynak),
    doldur: (yeni, yeniTur) => {
      if (dolanlar.current.has(kaynak)) return;
      dolanlar.current.add(kaynak);
      if (yeni.length === 0) return;
      taslak.dolduruluyor();
      if (yeniTur !== undefined) setTur(yeniTur);
      setSatirlar((m) => doldurulanlariEkle(m, yeni));
    },
  });
  const fasonKonum = Number(adres.get('konum'));
  // Teslim alınınca lot etiketleri Etiket Merkezi'nde önerilir (1288).
  const [etiket, setEtiket] = useState<{ id: number; no: string } | null>(null);
  const [uyarilar, setUyarilar] = useState<readonly string[]>([]);
  // 3063: irsaliye belgesi mal kabul kaydedildikten sonra eklenir; eklenemezse mal kabul yine kayıtlıdır, ayrıntıdan yeniden eklenir.
  const [irsaliyeSayfalari, setIrsaliyeSayfalari] = useState<IrsaliyeSayfasi[]>([]);
  const [irsaliyeHatasi, setIrsaliyeHatasi] = useState<string | null>(null);
  const [irsaliyeBekliyor, setIrsaliyeBekliyor] = useState<string | null>(null);
  // 3063 dilim 2: forma eklenen bekleyen irsaliyeler; mal kabulle gidince (ya da yeniden bekletilince) cihazdan silinir.
  const [eklenenBekleyenler, setEklenenBekleyenler] = useState<string[]>([]);
  const kisiId = useOturum().data?.id ?? null;
  const kok = useRef<HTMLElement>(null);
  const telefon = useTelefon();
  const [akis, akisYaz] = useState(false);
  // Tam ekran akış sonucu kendi gösterir; komutun bildirimi o sürede çıkmaz.
  const akisAcik = useRef(false);
  // Gönderilen satırlar: sayımda dışarıda bırakılan satır seçimden sonraki yeniden gönderime girmez, satır sırası kaymaz.
  const gonderilen = useRef<Gonderim>({ satirlar: [], anahtarlar: [] });
  const { bildir } = useBildirim();
  const okuma = useSayfaOkumalari(irsaliyeSayfalari);
  const [siparisAramasi, setSiparisAramasi] = useState('');
  // 4638: mal kabulün emre ayırması numaralı Rezerve fişidir; kayıttan sonra numara ve emirler belge satırının altında.
  const [rezerveFisi, setRezerveFisi] = useState<RezerveFisiOzeti | null>(null);
  const { komut, soruBekliyor, onayPenceresi } = useStokKomutu((g: MalKabulGovdesi) => korumaliPost<MalKabulCevabi>('/stok/mal-kabul', g).then(async (c) => {
    setEtiket({ id: c.belge.id, no: c.belge.no });
    setUyarilar(c.uyarilar ?? []);
    setRezerveFisi(c.rezerveFisi ?? null);
    setIrsaliyeHatasi(null);
    setIrsaliyeBekliyor(null);
    if (irsaliyeSayfalari.length > 0) {
      try {
        const sonuc = await irsaliyeEkleYaDaBeklet(kisiId, { id: c.belge.id, no: c.belge.no, irsaliyeNo: g.irsaliyeNo ?? '' }, irsaliyeSayfalari);
        if (sonuc === 'bekliyor') setIrsaliyeBekliyor(c.belge.no);
        for (const id of eklenenBekleyenler) await bekleyeniSil(id);
      } catch (e) {
        setIrsaliyeHatasi(e instanceof DosyaHatasi ? e.message : hataMetni(e));
      }
    }
    setEklenenBekleyenler([]);
    return c;
  }), 'Mal kabul kaydedildi.', () => { setSatirlar([]); setMusteri(null); setSahipSecimi(undefined); setGetirenSecimi(null); setIrsaliye(''); setIrsaliyeTarihi(''); setArananIrsaliye(''); setIrsaliyeSayfalari([]); setDenendi(false); taslak.temizle(); setDagitilacak([]); }, (hata) => {
    if (akisAcik.current || alimReddiMi(hata)) return true;
    const alanda = alanHatalari(hata, gonderilen.current);
    if (alanda.length > 0 && (kok.current?.querySelector('form') ?? null) === null) bildir('hata', genelIleti(alanda, gonderilen.current));
    return alanda.length > 0;
  },
  // Kayıt sürerken pencere kapandıysa ya da sekme değiştiyse sonuç ekranda değildir; uyarı bildirimle çıkar.
  () => (kok.current?.querySelector('form') ?? null) !== null);
  const taslak = useMalKabulTaslagi({ tur, irsaliye, irsaliyeTarihi, ...(tur === 'iade' ? { musteri } : {}), ...(tur !== 'diger' || sahipSecimi === undefined || sahipSecimi === 'baska' ? {} : { sahip: sahipSecimi }), ...(getirenSecimi === null ? {} : { getiren: getirenSecimi }), satirlar: satirlar.map((s) => ({ ...s, sertifikaYukleniyor: false })) }, irsaliye === '' && irsaliyeTarihi === '' && (tur !== 'iade' || musteri === null) && getirenSecimi === null && satirlar.every(bosMu), komut.isPending,
    // Taslaktan devam edilince satırlar taslağınkidir; sonradan gelen doldurma ona satır eklemez.
    (f) => { for (const k of Object.values(kaynaklar)) dolanlar.current.add(k); setTur(f.tur); setMusteri(f.musteri ?? null); setSahipSecimi(f.sahip); setGetirenSecimi(f.getiren ?? null); setIrsaliye(f.irsaliye); setIrsaliyeTarihi(f.irsaliyeTarihi ?? ''); setArananIrsaliye(f.irsaliye); setSatirlar(f.satirlar.map((s) => ({ ...s, isOnayi: '', anahtar: ++sayac }))); });
  // 4731: sunucu birden çok gönderim bulduysa sorulur; seçim satıra yazılıp aynı kabul yeniden gönderilir.
  const donusSecimi = donusSecimiBilgisi(komut.error);
  const alimHatasi = alimReddi(komut.error, komut.variables);
  const [dagitilacak, setDagitilacak] = useState<string[]>([]);
  // Doldurma düğmesi kaybolunca odak ilk bağlanan kalemin miktarına geçer; kişi sayısını orada doğrular.
  const sayimNotu = useRef<HTMLParagraphElement>(null), odaklanacak = useRef<number | null>(null);
  useEffect(() => {
    if (odaklanacak.current === null) return;
    kok.current?.querySelector<HTMLInputElement>(`[data-sayilan="${String(odaklanacak.current)}"]`)?.focus();
    sayimNotu.current?.scrollIntoView?.({ block: 'start' });
    odaklanacak.current = null;
  }, [satirlar]);
  const hatalar = useAlanHatalari(komut.isError && !soruBekliyor && !alimReddiMi(komut.error) ? komut.error : null, gonderilen, kok, akis && telefon);
  // Çift tık tek istek ve tek bildirim (STK-7).
  const kilitli = useGonderimKilidi();
  const oneri = getirenOnerisi(satirlar.map((s) => s.getiren));
  const govdeOlustur = (haric: readonly number[] = []): MalKabulGovdesi => ({ tur, irsaliyeNo: irsaliye, irsaliyeTarihi: irsaliyeTarihi === '' ? null : irsaliyeTarihi, taslakSil: taslak.silinsinMi(), ...(tur === 'iade' && musteri !== null ? { musteriFirmaId: musteri.id } : {}), ...kimin.govde,
    ...(tur === 'iade' ? {} : getirenAlanlari(gecerliGetiren(getirenSecimi, oneri))),
    satirlar: satirlar.filter((s) => !haric.includes(s.anahtar)).map((s) => satirGovdesi({ ...s, ...(tur === 'satin_alma' ? {} : { siparisSatirId: '', hizmetKarti: '' }), ...(tur === 'iade' ? {} : IADE_ALANLARI_BOS) })) });
  // 3676 dilim 2c: telefonda seçilmiş sipariş satırları kalem kalem sayılır. Akış aynı form durumunu ve aynı gönderimi kullanır; birimi
  // siparişten farklı (dönüşümlü), hizmet, fason ve sevk satırları ayrıntılı formda kalır.
  const akisaUygun = (s: Satir): boolean => tur === 'satin_alma' && s.siparisSatirId !== '' && s.hizmetKarti === '' && s.fasonIsEmriId === '' && s.sevkKalemiId === '' && kartMi(s.kart) && !birimiOkunmadiMi(s)
    && !!s.siparisDonusumu && !birimFarkli(s.siparisDonusumu);
  const akisKalemleri: AkisKalemi[] = satirlar.filter(akisaUygun).map((s) => {
    const parcalar = s.siparisEtiketi.split(' · ');
    const sira = lotSirasi(s, satirlar);
    return { anahtar: s.anahtar, ad: [parcalar[parcalar.length - 1] ?? s.siparisEtiketi, ...(sira > 0 ? [s.tedarikciPartiNo || `${String(sira)}. lot`] : [])].join(' · '), siparis: parcalar.slice(0, -1).join(' · '), birim: s.siparisDonusumu?.birim ?? '',
      beklenen: s.siparisDonusumu?.miktar ?? '0', kalan: lotKalani(s, satirlar)?.kalanMiktar ?? '0', miktar: s.miktar };
  });
  // Akış, sayılmayan fason ve hizmet kalemlerini de aynı belgeyle gönderir: formu durduran neden onu da durdurur.
  const akisEngeli = [...kabulNedenleri, kalemNedeni(satirlar, (s) => !akisaUygun(s) && malzemesizMi(s), 'malzemeyi seçin.'),
    kalemNedeni(satirlar, (s) => !akisaUygun(s) && toplamHesapla(s) === '', 'miktarı yazın.')].filter((x) => x !== null).join(' ');
  const akistaGorunmeyen = satirlar.flatMap((s, i) => (akisaUygun(s) ? [] : [[`${String(i + 1)}. kalem`, s.siparisEtiketi.split(' · ')[0]].filter(Boolean).join(' ')])).join(', ');
  akisAcik.current = akis && telefon;
  const akisSonucu = komut.isPending ? 'gonderiyor' : komut.isSuccess ? 'basarili' : komut.isError && !soruBekliyor ? 'hata' : 'bekliyor';
  // Belge no, etiket düğmesi ve irsaliye hatası formun başındadır; son kalemden gönderilince ekranın üstünde kalırdı.
  useLayoutEffect(() => {
    const ana = etiket === null ? null : kok.current?.querySelector('.tc-ozf-ana');
    if (!ana) return;
    ana.scrollTop = 0;
    kok.current?.scrollIntoView?.({ block: 'start' });
  }, [etiket]);
  const [denendi, setDenendi] = useState(false);
  // Kayıttan sonra boşalan form eksik göstermez; yeni kabule başlanınca gösterir.
  const eksikler: FormOzetSatiri[] = etiket !== null && satirlar.every(bosMu) ? [] : [
    ...(satirlar.length === 0 ? [{ ad: 'Kalem', deger: null, zorunlu: true }] : []),
    ...kalemEksigi(satirlar, malzemesizMi, 'Malzeme', 'malzemesi'),
    ...kalemEksigi(satirlar, (s) => toplamHesapla(s) === '', 'Miktar', 'miktarı'),
  ];
  // Zorunlu alanlar kalemin türüne göre değişir ve kendi parçalarında `required` taşır; hepsini tarayıcının denetimi bulur.
  const kabulEt = (): void => {
    const form = kok.current?.querySelector('form');
    const malzemesiz = satirlar.findIndex(malzemesizMi);
    const ilk = satirlar.length === 0 ? form?.querySelector<HTMLInputElement>('.tc-stok-mk-arama input')
      : malzemesiz >= 0 ? form?.querySelectorAll('.tc-stok-satir')[malzemesiz]?.querySelector<HTMLInputElement>(':is(.tc-stok-mk-ana, .tc-stok-mk-kartsiz) .tc-stok-secici-sarma input')
        : [...(form?.querySelectorAll<HTMLInputElement>('input, select, textarea') ?? [])].find((x) => !x.checkValidity());
    if (satirlar.length === 0 || malzemesiz >= 0 || ilk) {
      setDenendi(true);
      ilk?.closest('details')?.setAttribute('open', '');
      ilk?.focus();
      ilk?.reportValidity();
      return;
    }
    const g = govdeOlustur(); gonderilen.current = { satirlar, anahtarlar: satirlar.map((s) => s.anahtar) }; kilitli(() => komut.mutateAsync(g));
  };
  const kimGetirdi = <KimGetirdi oneri={oneri} secim={getirenSecimi} sec={setGetirenSecimi} kapali={komut.isPending} />;
  return (
    <section ref={kok} className="tc-stok tc-stok-mk-form" {...taslak.dokunma}>
      {!gomulu && <SayfaBasi baslik="Mal kabul" aciklama="Depo malı sayarak teslim alır; hammaddede parti o anda girilir. Fasondan dönen malzeme hizmet siparişiyle alınır. Logo irsaliyesiyle eşleme ayrıca yapılır." />}
      {yazabilir && <Sekmeler etiket="Mal kabul görünümü" secili={sekme} sec={sekmeSec}
        sekmeler={[{ anahtar: 'kabul', baslik: 'Mal kabul', simge: 'truck' }, { anahtar: 'yapilanlar', baslik: 'Mal kabulü yapılanlar', simge: 'list' },
          ...(bekleyenSayisi > 0 || sekme === 'bekleyen' ? [{ anahtar: 'bekleyen' as const, baslik: `Sipariş bağı bekliyor (${String(bekleyenSayisi)})`, simge: 'clipboard-check' as const }] : [])]} />}
      {sekme === 'bekleyen' && <div className="tc-stok-mk-sekme"><SiparisBagiBekleyenler /></div>}
      {sekme === 'kabul' && (
        <OzetliForm altta sayfada={!gomulu} suruyor={komut.isPending} kapali={kabulNedenleri.length > 0} kaydetAdi="Kabul et" gonder={kabulEt}
          ozet={{ baslik: 'Mal kabul', sonuc: kalemSayisi(satirlar), ...(kabulNedenleri.length > 0 ? { not: kabulNedenleri.join(' ') } : eksikNotu(eksikler, denendi)), satirlar: eksikler, ek: taslak.durumYazisi }}>
            {etiket && <p className="tc-stok-bilgi"><span>{etiket.no} kaydedildi.</span><EtiketMerkeziDugmesi tur="mal-kabul" idler={[etiket.id]}>Lot etiketlerini bas</EtiketMerkeziDugmesi></p>}
            {etiket && <KabulUyarilari uyarilar={uyarilar} />}
            {etiket && rezerveFisi && <RezerveFisiSatiri fis={rezerveFisi} />}
            {etiket && irsaliyeBekliyor && (
              <p className="tc-stok-bilgi" role="status"><span>İrsaliye bu cihazda bekliyor; bağlantı gelince {irsaliyeBekliyor} numaralı mal kabule eklenecek.</span></p>
            )}
            {etiket && irsaliyeHatasi && (
              <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">
                <span>İrsaliye belgesi eklenemedi: {irsaliyeHatasi}</span><Link to={`/stok/mal-kabul/${etiket.id}`}>Mal kabulden yeniden ekleyin</Link>
              </p>
            )}
          <MalKabulAlaniUyarisi />
          {taslak.kutu}
          <BekleyenIrsaliyeler eklenenler={eklenenBekleyenler} kilitli={komut.isPending} ekle={(k: BekleyenIrsaliye) => {
            setIrsaliyeSayfalari((l) => [...l, bekleyenSayfasi(bekleyenDosyasi(k), k.id)]);
            setEklenenBekleyenler((e) => [...e, k.id]);
            if (irsaliye === '' && k.irsaliyeNo !== '') { setIrsaliye(k.irsaliyeNo); setArananIrsaliye(k.irsaliyeNo); }
          }} />
            <FormKarti simge="file" baslik="İrsaliye">
            <FormIzgara>
              <FormHucre genislik="orta" git="tur"><Secim etiket="Tür" value={tur} onChange={(e) => setTur(e.target.value as typeof tur)} secenekler={ELLE_MAL_KABUL_TURLERI.map((t) => ({ deger: t, baslik: MAL_KABUL_TURU[t] }))} /></FormHucre>
              {tur === 'iade' && <FormHucre genislik="orta"><IadeMusterisiSecici deger={musteri} degistir={setMusteri} /></FormHucre>}
              <FormHucre genislik="orta"><Girdi etiket="İrsaliye no" value={irsaliye} onChange={(e) => setIrsaliye(e.target.value)} onBlur={() => setArananIrsaliye(irsaliye)} /></FormHucre>
              <FormHucre genislik="orta"><Girdi etiket="İrsaliye tarihi" type="date" value={irsaliyeTarihi} onChange={(e) => setIrsaliyeTarihi(e.target.value)}
                ipucu={irsaliyeTarihi > bugunGirdisi() ? 'Tarih bugünden sonra; kontrol edin.' : undefined} /></FormHucre>
            </FormIzgara>
            {tur !== 'iade' && kimGetirdi}
            <AyniIrsaliye irsaliye={arananIrsaliye} />
            <IrsaliyeSecici sade sayfalar={irsaliyeSayfalari} kilitli={komut.isPending}
              degistir={(l) => { setIrsaliyeSayfalari(l); setEklenenBekleyenler((e) => e.filter((id) => l.some((s) => s.bekleyenId === id))); }}
              sakla={kisiId === null ? undefined : async () => {
                await sayfalardanSakla(kisiId, irsaliyeSayfalari.map((s) => s.dosya), irsaliye);
                for (const id of eklenenBekleyenler) await bekleyeniSil(id);
                setEklenenBekleyenler([]);
                setIrsaliyeSayfalari([]);
              }} />
            <OkunanBilgilerKutusu bilgiler={okuma.bilgiler} irsaliyeNo={irsaliye} kilitli={komut.isPending}
              kullan={(no) => { setIrsaliye(no); setArananIrsaliye(no); }} irsaliyeTarihi={irsaliyeTarihi} tarihKullan={setIrsaliyeTarihi} siparisAra={tur === 'satin_alma' ? setSiparisAramasi : undefined} />
            </FormKarti>
            {/* 4601: sipariş ya da malzeme aranır, satır "Ekle" ile kaleme düşer; kalem varken liste yalnız aramada açılır. */}
            <FormKarti simge="box" baslik="Kalemler"
              eylem={telefon && akisKalemleri.length > 0 ? <Dugme simge="list" onClick={() => { komut.reset(); akisYaz(true); }}>Kalem kalem say ve kabul et</Dugme> : undefined}>
            {tur === 'satin_alma' && (
              <AcikSiparisler ara={siparisAramasi} araYaz={setSiparisAramasi} liste={satirlar.every(bosMu)} ekliler={new Set(satirlar.map((x) => x.siparisSatirId).filter(Boolean))}
                sec={(xs) => { setSatirlar((l) => [...l.filter((y) => !bosMu(y)), ...xs.map((x) => siparistenSatir(bosSatir(), x))]); setSiparisAramasi(''); }} />
            )}
            {Number.isInteger(sevkKalemi) && sevkKalemi > 0 && <SevkKalemi kalemId={sevkKalemi} {...doldurma(kaynaklar.sevk)} />}
            {Number.isInteger(fasonIsEmri) && fasonIsEmri > 0 && Number.isInteger(fasonSiparis) && fasonSiparis > 0 && (
              <FasonSiparisi siparisSatirId={fasonSiparis} konumId={Number.isInteger(fasonKonum) && fasonKonum > 0 ? fasonKonum : null} isEmriId={fasonIsEmri} {...doldurma(kaynaklar.fason)} />
            )}
            {Number.isInteger(fasonIsEmri) && fasonIsEmri > 0 && !(fasonSiparis > 0) && (
              <FasonIsiKalemi isEmriId={fasonIsEmri} {...doldurma(kaynaklar.fason)} />
            )}
            {Number.isInteger(emirId) && emirId > 0 && <EmirEksikleri emirId={emirId} {...doldurma(kaynaklar.emir)} />}
            {siparisSatirId !== undefined && <SiparisSatiriDoldur id={siparisSatirId} {...doldurma(kaynaklar.siparis)} />}
            {tur === 'satin_alma' && satirlar.length === 0 && <p className="tc-stok-bilgi tc-stok-bilgi-pasif">Siparişi ya da malzemeyi arayıp ekleyin; miktar kalanla dolar, saydığınızı yazın.</p>}
            {dagitilacak.length > 0 && <p ref={sayimNotu} className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{`Saydığınız miktar ${dagitilacak.join(' ve ')}; satırlara bölerek yazın.`}</p>}
            <SatirListesi satirlar={satirlar} setSatirlar={setSatirlar} belgeTuru={tur} hataVar={komut.isError && !soruBekliyor} ekle={tur !== 'satin_alma'} bosOlabilir={tur === 'satin_alma'} iade={{ musteri, duzeltilenId: null }} siparisler={siparisler.data?.satirlar} hatalar={hatalar} />
            {alimHatasi && (
              <SiparistenDoldur idler={alimHatasi.idler} mesaj={hataMetni(komut.error)} doldur={(xs) => {
                const b = alimiSipariseBagla(satirlar, alimHatasi.kalemId, xs);
                odaklanacak.current = b.satirlar.find((s) => s.sevkKalemiId === alimHatasi.kalemId)?.anahtar ?? null;
                setTur('satin_alma');
                setSatirlar(b.satirlar);
                setDagitilacak(b.dagitilacak);
                komut.reset();
              }} />
            )}
            <KiminMalzemesi kimin={kimin} secim={sahipSecimi} sec={setSahipSecimi} kapali={komut.isPending} />
            {/* Soru 104 a: sunucu siparişsiz satın alma satırını reddeder; uyarı göndermeden önce söyler. */}
            {tur === 'satin_alma' && satirlar.some((s) => !bosMu(s) && !s.siparisSatirId && !s.fasonIsEmriId) && (
              <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">Satın alma kabulünde her satır bir sipariş satırına bağlanır. Siparişi olmayan malı "Diğer" türüyle ve açıklamayla alın.</p>
            )}
            </FormKarti>
        </OzetliForm>
      )}
      {akis && telefon && (
        <KabulAkisi kalemler={akisKalemleri} miktarYaz={(anahtar, miktar) => setSatirlar((l) => kalemDegistir(l, anahtar, { miktar, elleMiktar: true }))}
          kimGetirdi={kimGetirdi} irsaliye={irsaliye} irsaliyeYaz={(no) => { setIrsaliye(no); setArananIrsaliye(no); }} sonuc={akisSonucu} engel={akisEngeli === '' ? null : [akisEngeli, ...(akistaGorunmeyen === '' ? [] : [`Bu sayımda görünmeyen: ${akistaGorunmeyen}.`])].join(' ')} hataMetni={hatalar.length > 0 ? genelIleti(hatalar, gonderilen.current) : komut.isError ? hataIletisi(komut.error, 'Bağlantıyı kontrol edip yeniden deneyin.') : null}
          gonder={(atlanan) => { const g = govdeOlustur(atlanan); gonderilen.current = { satirlar, anahtarlar: satirlar.map((s) => s.anahtar).filter((a) => !atlanan.includes(a)) }; kilitli(() => komut.mutateAsync(g).catch(() => undefined)); }}
          uyarilar={<KabulUyarilari uyarilar={uyarilar} />} etiketEylemi={etiket ? <EtiketMerkeziDugmesi tur="mal-kabul" idler={[etiket.id]}>Etiket bas</EtiketMerkeziDugmesi> : null}
          kapat={() => { akisYaz(false); komut.reset(); }} ayrintili={() => { akisYaz(false); komut.reset(); }} />
      )}
      {sekme === 'yapilanlar' && <div className="tc-stok-mk-sekme"><MalKabulYapilanlar /></div>}
      {donusSecimi && <DonusSecimPenceresi secim={donusSecimi} kapat={() => komut.reset()} sec={(k) => {
        const g = komut.variables!, anahtar = gonderilen.current.anahtarlar[donusSecimi.satirSirasi];
        const secilen = { sevkKalemiId: String(k.kalemId), sevkEtiketi: k.islem };
        setSatirlar((l) => l.map((s) => (s.anahtar === anahtar ? { ...s, ...secilen } : s)));
        kilitli(() => komut.mutateAsync({ ...g, satirlar: g.satirlar.map((s, i) => (i === donusSecimi.satirSirasi ? { ...s, sevkKalemiId: k.kalemId } : s)) }).catch(() => undefined));
      }} />}
      {onayPenceresi}
    </section>
  );
}

// 4638: Rezerve fişi; emir başına malzeme ve miktar. Fiş stok miktarını değiştirmez, Logo'ya gitmez.
function RezerveFisiSatiri({ fis }: { fis: RezerveFisiOzeti }) {
  return (
    <p className="tc-stok-bilgi tc-stok-rz-fisi" role="status">
      <Simge ad="lock" boyut="k" />
      <span>Rezerve fişi <strong>{fis.no}</strong>: {fis.satirlar.map((x) => `${x.emirNo ?? 'Emir'} · ${x.malzemeAd ?? ''} ${miktarMetni(x.miktar)}${x.birim ? ` ${x.birim}` : ''}`).join('; ')}</span>
    </p>
  );
}
