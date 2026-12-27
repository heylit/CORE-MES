import { Fragment, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { agAraligiHatasi } from '#paylasilan/ag-araligi.ts';
import { tarihAraligiHatasi } from '#paylasilan/tarih-araligi.ts';
import { tesisGunBasi, tesisSaati } from '#paylasilan/tesis-zamani.ts';
import type { Ayar, AyarDegistirGovdesi, AyarlarCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { KisiSecenekleriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { AcKapa, Dugme, DurumKutusu, Girdi, Kart, MerkezBaglantisi, OnayPenceresi, Rozet, Secim, Sekmeler, Simge, useBildirim, type Sekme } from '../../ortak/arayuz/index.ts';
import { KarsilamaOnizleme } from '../../ortak/arayuz/Karsilama.tsx';
import { ayarEkranlari, gorunenAyarEkranlari, type AyarEkrani } from '../../ortak/rota/ayar-ekranlari.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { gorulenDeger } from './gorulen.ts';
import { KaydedilmemisKorumasi, useAyrilma, useKaydedilmemis } from './kaydedilmemis.tsx';
import { BaglantiHazirligi } from './BaglantiHazirligi.tsx';
import { PostaHesaplari } from './BelgeEpostasi.tsx';
import { EpostaAyarlari, type EpostaBolumu } from './EpostaAyarlari.tsx';
import { GORUNUM_ANAHTARLARI, GorunumAyarlari } from './GorunumAyarlari.tsx';
import { Guncelleme } from './Guncelleme.tsx';
import { NumaraKurallari } from './NumaraKurallari.tsx';
import { OrtakCihazlar } from './OrtakCihazlar.tsx';
import { SayfaAyarlari } from './SayfaAyarlari.tsx';
import { VeriTemizleme } from './VeriTemizleme.tsx';
import { EskiKayitlar } from './EskiKayitlar.tsx';
import { Yedekler } from './Yedekler.tsx';
import { FirmaKodlari } from './FirmaKodlari.tsx';
import { KurumLogosu, SurumBilgisi } from './KurumAyarlari.tsx';
import { Lsv2MakineListesi } from './Lsv2MakineListesi.tsx';
import { MesaiDisiKarti } from './MesaiDisiKarti.tsx';
import './ayarlar.css';

type SayiAyari = Extract<Ayar, { tur: 'sayi' }>;
type MetinAyari = Extract<Ayar, { tur: 'metin' }>;
type SecimAyari = Extract<Ayar, { tur: 'secim' }>;
type AyarDegeri = Ayar['deger'];

// Saklanan değer tanımın türüne uymuyorsa ayar değersiz gelir; satır bunu söyler, yeni değer kaydetmek onarır.
function GecersizIsareti({ ayar }: { ayar: Ayar }) {
  if (ayar.gecersiz !== true) return null;
  return <Rozet ton="uyari">Kayıtlı değer okunamıyor; yeni değer kaydedin.</Rozet>;
}

const sayiMetni = (deger: number | null): string => (deger === null ? '' : String(deger).replace('.', ','));

// Boş metin "boş" değerdir (null); virgül de nokta da ondalık ayırıcıdır. Sayı olmayan metin sunucuya gitmez.
export function sayiCoz(metin: string): { deger: number | null } | { hata: string } {
  const temiz = metin.trim().replace(',', '.');
  if (temiz === '') return { deger: null };
  if (!/^-?\d+(\.\d+)?$/.test(temiz)) return { hata: 'Sayı girin ya da boş bırakın.' };
  return { deger: Number(temiz) };
}

// Sunucunun sınırıyla aynı iletiler (paylasilan/sozlesme/ayarlar.ts): kişi hatayı kaydetmeden, kutunun altında görür.
export function sayiSiniri(ayar: Pick<SayiAyari, 'enAz' | 'enCok' | 'ondalik'>, deger: number | null): string | undefined {
  if (deger === null) return undefined;
  const yazi = (d: number) => d.toLocaleString('tr-TR', { maximumFractionDigits: ayar.ondalik });
  if (deger < ayar.enAz) return `En az ${yazi(ayar.enAz)} olabilir.`;
  if (deger > ayar.enCok) return `En çok ${yazi(ayar.enCok)} olabilir.`;
  if (Number(deger.toFixed(ayar.ondalik)) !== deger) return ayar.ondalik === 0 ? 'Tam sayı olmalı.' : `En çok ${String(ayar.ondalik)} ondalık basamak olabilir.`;
  return undefined;
}

// Sunucunun reddettiği değer: ileti, kutuda o değer durdukça altında kalır.
interface Red { deger: AyarDegeri; ileti: string }

function SayiSatiri({ ayar, mesgul, red, degistir }: { ayar: SayiAyari; mesgul: boolean; red: Red | null; degistir: (deger: number | null) => void }) {
  const [metin, setMetin] = useState(() => sayiMetni(ayar.deger));
  const [kayitli, setKayitli] = useState(ayar.deger);
  // Sunucu yeni değeri kabul edince kutu onu gösterir; yazılmakta olan metin başka değer gelmedikçe korunur.
  if (kayitli !== ayar.deger) { setKayitli(ayar.deger); setMetin(sayiMetni(ayar.deger)); }
  const cozum = sayiCoz(metin);
  const hata = 'hata' in cozum ? cozum.hata : sayiSiniri(ayar, cozum.deger);
  const degisti = 'deger' in cozum && hata === undefined && (cozum.deger !== ayar.deger || ayar.gecersiz === true);
  const reddedildi = red !== null && 'deger' in cozum && red.deger === cozum.deger ? red.ileti : undefined;
  useKaydedilmemis(ayar.baslik, 'hata' in cozum || cozum.deger !== ayar.deger);
  const gonder = (olay: FormEvent) => {
    olay.preventDefault();
    if ('deger' in cozum && degisti) degistir(cozum.deger);
  };
  return (
    <li className="tc-ayar">
      <div className="tc-ayar-metin">
        <p className="tc-ayar-baslik">{ayar.baslik}</p>
        <p className="tc-ayar-aciklama">{ayar.aciklama}</p>
        <GecersizIsareti ayar={ayar} />
      </div>
      <form className="tc-ayar-sayi" onSubmit={gonder}>
        <Girdi
          etiket={ayar.baslik}
          inputMode={ayar.ondalik === 0 ? 'numeric' : 'decimal'}
          value={metin}
          onChange={(olay) => setMetin(olay.target.value)}
          ipucu={`${sayiMetni(ayar.enAz)} ile ${sayiMetni(ayar.enCok)} arası; boş bırakılabilir.`}
          hata={hata ?? reddedildi}
          disabled={mesgul}
        />
        {/* Sayfada en çok bir birincil düğme kuralı (2155-9): sayı satırlarının Kaydet'i de metin satırları gibi çizgilidir. */}
        <Dugme type="submit" tur="ikincil" simge="check" disabled={mesgul || !degisti}>Kaydet</Dugme>
      </form>
    </li>
  );
}


// Sunucu baştaki ve sondaki boşluğu atar; kutu aynı ölçüyle karşılaştırır ki boşluk eklemek "değişti" sayılmasın.
function MetinSatiri({ ayar, mesgul, red, degistir }: { ayar: MetinAyari; mesgul: boolean; red: Red | null; degistir: (deger: string) => void }) {
  const [metin, setMetin] = useState(ayar.deger ?? '');
  const [kayitli, setKayitli] = useState(ayar.deger);
  if (kayitli !== ayar.deger) { setKayitli(ayar.deger); setMetin(ayar.deger ?? ''); }
  const temiz = metin.trim();
  // Boş olabilen metinde boş değer "girilmemiş" demektir; biçimli metin sunucuyla aynı kuralla denetlenir.
  const hata = temiz === '' ? (ayar.bosOlabilir === true ? undefined : 'Metin boş olamaz.')
    : (ayar.bicim === 'ag-araligi' ? agAraligiHatasi(temiz) ?? undefined
      : ayar.bicim === 'tarih-araligi' ? tarihAraligiHatasi(temiz) ?? undefined : undefined);
  const degisti = hata === undefined && (temiz !== ayar.deger || ayar.gecersiz === true);
  useKaydedilmemis(ayar.baslik, temiz !== (ayar.deger ?? ''));
  const gonder = (olay: FormEvent) => {
    olay.preventDefault();
    if (degisti) degistir(temiz);
  };
  return (
    <li className="tc-ayar">
      <div className="tc-ayar-metin">
        <p className="tc-ayar-baslik">{ayar.baslik}</p>
        <p className="tc-ayar-aciklama">{ayar.aciklama}</p>
        <GecersizIsareti ayar={ayar} />
      </div>
      <form className="tc-ayar-sayi" onSubmit={gonder}>
        <Girdi
          etiket={ayar.baslik}
          value={metin}
          maxLength={ayar.enUzun}
          onChange={(olay) => setMetin(olay.target.value)}
          ipucu={ayar.bicim === 'ag-araligi' ? 'Virgülle ayırın, örnek: 10.30.0.0/16. Boş bırakılabilir.'
            : ayar.bicim === 'tarih-araligi' ? 'gg.aa.yyyy - gg.aa.yyyy ya da tek gün. Boş bırakılabilir.' : `En çok ${String(ayar.enUzun)} karakter.`}
          hata={hata ?? (red?.deger === temiz ? red.ileti : undefined)}
          disabled={mesgul}
        />
        {/* Sayfada en çok bir birincil düğme kuralı (2155-9): metin satırlarının Kaydet'i çizgilidir. */}
        <Dugme type="submit" tur="ikincil" simge="check" disabled={mesgul || !degisti}>Kaydet</Dugme>
      </form>
    </li>
  );
}

// Kart 2232c: "gg.aa.yyyy ss:dd" tesis saatidir; an milisaniyeye çevrilir. Türkiye'de yaz saati yoktur, gün başına saat eklenir.
export function onizlemeAniCoz(metin: string): { ms: number } | { hata: string } {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2})[:.](\d{2})$/.exec(metin.trim());
  const hata = 'Gün ve saat "gg.aa.yyyy ss:dd" biçiminde olmalı, örneğin 29.10.2026 09:00.';
  if (m === null) return { hata };
  const [gun, ay, yil, saat, dakika] = m.slice(1).map(Number) as [number, number, number, number, number];
  const t = new Date(Date.UTC(yil, ay - 1, gun));
  if (t.getUTCDate() !== gun || t.getUTCMonth() !== ay - 1 || saat > 23 || dakika > 59) return { hata };
  return { ms: tesisGunBasi(t.toISOString().slice(0, 10)) + (saat * 60 + dakika) * 60_000 };
}

const simdikiAnYazisi = (): string => {
  const [tarih = '', saat = ''] = tesisSaati(Date.now()).split(' ');
  const [yil, ay, gun] = tarih.split('-');
  return `${gun ?? ''}.${ay ?? ''}.${yil ?? ''} ${saat}`;
};

// Karşılama ayarlarının altında: seçilen gün ve saatte karşılamanın nasıl görüneceğini yalnız açana gösterir; hiçbir şey yazılmaz.
function KarsilamaOnizleSatiri() {
  const ad = useOturum().data?.ad ?? '';
  const [metin, setMetin] = useState(simdikiAnYazisi);
  const [acik, setAcik] = useState<number | null>(null);
  const sonuc = onizlemeAniCoz(metin);
  const gonder = (olay: FormEvent) => {
    olay.preventDefault();
    if ('ms' in sonuc) setAcik(sonuc.ms);
  };
  return (
    <li className="tc-ayar">
      <div className="tc-ayar-metin">
        <p className="tc-ayar-baslik">Karşılamayı önizle</p>
        <p className="tc-ayar-aciklama">Seçilen gün ve saatte karşılamanın nasıl görüneceğini yalnız size açar; kimseye gösterilmez, hiçbir şey kaydedilmez. Kaydedilmiş ayarlarla çizilir.</p>
      </div>
      <form className="tc-ayar-sayi" onSubmit={gonder}>
        <Girdi
          etiket="Gün ve saat"
          value={metin}
          maxLength={20}
          onChange={(olay) => setMetin(olay.target.value)}
          ipucu="gg.aa.yyyy ss:dd, tesis saati."
          hata={'hata' in sonuc ? sonuc.hata : undefined}
        />
        <Dugme type="submit" tur="ikincil" simge="eye" disabled={'hata' in sonuc}>Önizle</Dugme>
      </form>
      {acik !== null && <KarsilamaOnizleme key={acik} ms={acik} ad={ad} kapat={() => setAcik(null)} />}
    </li>
  );
}

// Seçim listeden yapılır; seçilen değer hemen kaydedilir, sunucu kabul edene kadar kutu kilitlidir.
function SecimSatiri({ ayar, mesgul, degistir }: { ayar: SecimAyari; mesgul: boolean; degistir: (deger: string) => void }) {
  return (
    <li className="tc-ayar">
      <div className="tc-ayar-metin">
        <p className="tc-ayar-baslik">{ayar.baslik}</p>
        <p className="tc-ayar-aciklama">{ayar.aciklama}</p>
        <GecersizIsareti ayar={ayar} />
      </div>
      <div className="tc-ayar-sayi">
        <Secim
          etiket={ayar.baslik}
          value={ayar.deger ?? ''}
          secenekler={ayar.secenekler.map((s) => ({ deger: s.deger, baslik: s.etiket }))}
          bosSecenek={ayar.deger === null ? 'Seçin' : undefined}
          onChange={(olay) => { if (olay.target.value !== '') degistir(olay.target.value); }}
          disabled={mesgul}
        />
      </div>
    </li>
  );
}

// Değeri kişi numarası olan ayar: etkin kişilerden adıyla seçilir, seçilen hemen kaydedilir; "Seçilmedi" ayarı boşaltır. Kayıtlı kişi
// etkin değilse satır bunu söyler, yerine sessizce başka değer gösterilmez.
function KisiSatiri({ ayar, mesgul, degistir }: { ayar: SayiAyari; mesgul: boolean; degistir: (deger: number | null) => void }) {
  const kisiler = useQuery({ queryKey: anahtarlar.kisiSecenekleri, queryFn: () => api.get<KisiSecenekleriCevabi>('/kisi-secenekleri') });
  const secili = kisiler.data?.kisiler.find((k) => k.id === ayar.deger);
  const secilemez = kisiler.data !== undefined && ayar.deger !== null && secili?.aktif !== true;
  return (
    <li className="tc-ayar">
      <div className="tc-ayar-metin">
        <p className="tc-ayar-baslik">{ayar.baslik}</p>
        <p className="tc-ayar-aciklama">{ayar.aciklama}</p>
        <GecersizIsareti ayar={ayar} />
      </div>
      <div className="tc-ayar-sayi">
        <Secim
          etiket={ayar.baslik}
          value={ayar.deger === null ? '' : String(ayar.deger)}
          bosSecenek="Seçilmedi"
          secenekler={[
            ...(ayar.deger !== null && secili?.aktif !== true
              ? [{ deger: String(ayar.deger), baslik: secili !== undefined ? `${secili.ad} (pasif)` : kisiler.isPending ? 'Yükleniyor' : `Kişi no ${String(ayar.deger)}` }] : []),
            ...(kisiler.data?.kisiler ?? []).filter((k) => k.aktif).map((k) => ({ deger: String(k.id), baslik: k.ad })),
          ]}
          onChange={(olay) => { degistir(olay.target.value === '' ? null : Number(olay.target.value)); }}
          hata={kisiler.isError ? hataIletisi(kisiler.error, 'Kişiler alınamadı.') : secilemez ? 'Seçili kişi etkin değil; başka kişi seçin.' : undefined}
          disabled={mesgul || kisiler.data === undefined}
        />
      </div>
    </li>
  );
}

function SaltOkunurSatir({ ayar, ekran }: { ayar: Ayar; ekran: string }) {
  const deger = ayar.tur === 'secim' ? ayar.secenekler.find((s) => s.deger === ayar.deger)?.etiket ?? ayar.deger : ayar.deger;
  return (
    <li className="tc-ayar">
      <div className="tc-ayar-metin">
        <p className="tc-ayar-baslik">{ayar.baslik}</p>
        <p className="tc-ayar-aciklama">{ayar.aciklama} Değiştirmek için: {ekran}.</p>
        <GecersizIsareti ayar={ayar} />
      </div>
      <div className="tc-ayar-sayi"><span>{deger === null || deger === '' ? 'Boş' : String(deger)}</span></div>
    </li>
  );
}

function AyarSatiri({ ayar, mesgul, red, degistir }: { ayar: Ayar; mesgul: boolean; red: Red | null; degistir: (deger: AyarDegeri) => void }) {
  const aciklamaKimligi = useId();
  // Başka kayıtlarla birlikte değişen ayar (raf kodlama) burada yalnız okunur; değiştirdiği ekran adıyla gösterilir.
  if (ayar.degistirenEkran !== undefined) return <SaltOkunurSatir ayar={ayar} ekran={ayar.degistirenEkran} />;
  if (ayar.tur === 'sayi' && ayar.bicim === 'kisi') return <KisiSatiri ayar={ayar} mesgul={mesgul} degistir={degistir} />;
  if (ayar.tur === 'sayi') return <SayiSatiri ayar={ayar} mesgul={mesgul} red={red} degistir={degistir} />;
  // Numara kalıpları kendi sekmesinde, sayaçlarıyla birlikte çizilir (NumaraKurallari).
  if (ayar.tur === 'numara') return null;
  if (ayar.tur === 'metin' && ayar.bicim === 'lsv2-makineleri') return <Lsv2MakineListesi ayar={ayar} mesgul={mesgul} degistir={degistir} />;
  if (ayar.tur === 'metin') return <MetinSatiri ayar={ayar} mesgul={mesgul} red={red} degistir={degistir} />;
  if (ayar.tur === 'secim') return <SecimSatiri ayar={ayar} mesgul={mesgul} degistir={degistir} />;
  return (
    <li className="tc-ayar">
      <div className="tc-ayar-metin">
        <p className="tc-ayar-baslik">{ayar.baslik}</p>
        <p className="tc-ayar-aciklama" id={aciklamaKimligi}>{ayar.aciklama}</p>
        <GecersizIsareti ayar={ayar} />
      </div>
      {ayar.deger === null ? (
        // Anahtarın gösterecek konumu yok: iki değer de ayrı düğmeyle kaydedilir.
        <div className="tc-ayar-sayi">
          <Dugme simge="check" disabled={mesgul} onClick={() => degistir(true)}>Açık kaydet</Dugme>
          <Dugme simge="x" disabled={mesgul} onClick={() => degistir(false)}>Kapalı kaydet</Dugme>
        </div>
      ) : (
        <AcKapa etiket={ayar.baslik} aria-describedby={aciklamaKimligi} acik={ayar.deger} disabled={mesgul} degistir={degistir} />
      )}
    </li>
  );
}

export type AyarKategorisi = 'genel' | 'konum' | 'onay' | 'logo' | 'smartes' | 'pdks' | 'numara' | 'arkon' | 'gorunum' | 'eposta' | 'belge-eposta' | 'mesai' | 'yururluk';

// Numara kalıpları türünden, ötekiler anahtardan ayrılır: dört göz ayarları `dort-goz` ile biter (modül adının ardından `.` ya da konu adının ardından `-`), dış bağlantıların (Logo,
// SmartES) ayarları kendi adlarıyla başlar, PDKS kart okuyucu ayarı `nizamiye.pdks-` ile; hepsi Bağlantılar'da kendi alt sekmesine düşer. Arkon ayarları (üretim anomalisi eşikleri)
// Modül ayarları'nda Arkon'un ekranının başında açılır (kart #1193). Tanınmayan yeni ayar kaybolmasın diye Genel'e düşer.
export function ayarKategorisi({ anahtar, tur }: { anahtar: string; tur: Ayar['tur'] }): AyarKategorisi {
  if (tur === 'numara') return 'numara';
  // Hareket dili ve açılış kendi sekmesinde önizlemeli kartlarla seçilir (kullanıcı isteği 2026-10-14).
  if ((GORUNUM_ANAHTARLARI as readonly string[]).includes(anahtar)) return 'gorunum';
  if (anahtar.startsWith('sevkiyat.fabrika-')) return 'konum';
  if (anahtar.startsWith('logo.')) return 'logo';
  if (anahtar.startsWith('smartes.')) return 'smartes';
  if (anahtar.startsWith('nizamiye.pdks-')) return 'pdks';
  if (/[.-]dort-goz$/.test(anahtar)) return 'onay';
  // 4952: yedi satır tek kartta, Onay kuralları sekmesindedir.
  if (anahtar.startsWith('degisiklik-yonetimi.yururluk-')) return 'yururluk';
  if (anahtar.startsWith('arkon.')) return 'arkon';
  // E-posta gönderim ayarları E-posta sekmesinin Sunucu bölümündedir (3397).
  // Belge e-postası (4425) E-posta sekmesinin Belge e-postası bölümündedir.
  if (anahtar === 'bildirim.belge-epostasi') return 'belge-eposta';
  if (anahtar.startsWith('bildirim.eposta')) return 'eposta';
  // Mesai dışı kullanımın üç ayarı tek kartta birlikte kaydedilir (4119 dilim 4c); listede satır olarak çıkmaz.
  if (anahtar === 'guvenlik.engel-mesai-disi' || anahtar.startsWith('guvenlik.mesai-')) return 'mesai';
  return 'genel';
}

// Önizleme satırı karşılama ayarlarının sonuncusunun altına girer.
const KARSILAMA_SON_AYARI = 'kabuk.karsilama-kurban';

// Geri alınamayan sonucu olan ayar (e-posta gönderimini açmak kuyruğu hemen gönderir) önce onay penceresi açar: `onayMetni` null
// dönmezse değer pencere onaylanınca yazılır. `kaydedilince` ayarı okuyan başka ekranın verisini yeniler.
export interface AyarListesiEki {
  onayMetni?: (anahtar: string, deger: AyarDegeri) => string | null;
  kaydedilince?: () => void;
}

function AyarListesi({ baslik, kategori, bossaGizle = false, ikincil = false, ek = {}, not }: {
  baslik: string; kategori: AyarKategorisi; bossaGizle?: boolean; ikincil?: boolean; ek?: AyarListesiEki; not?: ReactNode;
}) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [bekleyen, setBekleyen] = useState<{ anahtar: string; deger: AyarDegeri; metin: string } | null>(null);
  const gidiyor = useRef(false);
  const liste = useQuery({ queryKey: anahtarlar.liste, queryFn: () => api.get<AyarlarCevabi>('/ayarlar') });

  // Anahtar sunucunun kabul ettiği değeri gösterir: cevap gelene kadar yerinde kalır. Ekranın gördüğü değer `beklenen` olarak
  // gider; başka yönetici arada değiştirdiyse sunucu 409 verir ve liste yenilenir.
  const degistir = useMutation({
    mutationFn: ({ anahtar, deger }: { anahtar: string; deger: AyarDegeri }) =>
      api.post<Ayar>(`/ayarlar/${encodeURIComponent(anahtar)}/degistir`, { deger, beklenen: gorulenDeger(istemci, anahtar) } satisfies AyarDegistirGovdesi),
    onSuccess: (guncel) => {
      istemci.setQueryData<AyarlarCevabi>(anahtarlar.liste, (onceki) =>
        onceki && { ayarlar: onceki.ayarlar.map((a) => (a.anahtar === guncel.anahtar ? guncel : a)) });
      // Başlıklar adı uzun süre önbellekte tutar; değiştiren kişi yenisini hemen görsün.
      if (guncel.anahtar === 'kabuk.kurum-adi') void istemci.invalidateQueries({ queryKey: ortakAnahtarlar.kurum });
      ek.kaydedilince?.();
      bildir('tamam', 'Ayar kaydedildi.');
    },
    onError: (hata) => {
      bildir('hata', hataIletisi(hata, 'Ayar kaydedilemedi.'));
      if (hata instanceof ApiHatasi && hata.durum === 409) void istemci.invalidateQueries({ queryKey: anahtarlar.liste });
    },
    onSettled: () => { gidiyor.current = false; },
  });
  // Art arda iki basış, düğme kilitlenmeden önce gelir: ikinci istek gönderilmez.
  const yaz = (istek: { anahtar: string; deger: AyarDegeri }) => {
    if (gidiyor.current) return;
    gidiyor.current = true;
    degistir.mutate(istek);
  };
  const red = (anahtar: string): Red | null => (degistir.isError && degistir.variables.anahtar === anahtar
    && !(degistir.error instanceof ApiHatasi && degistir.error.durum === 409)
    ? { deger: degistir.variables.deger, ileti: hataIletisi(degistir.error, 'Ayar kaydedilemedi.') } : null);

  const ayarlar = liste.data?.ayarlar.filter((a) => ayarKategorisi(a) === kategori);
  if (bossaGizle && (liste.isPending || ayarlar?.length === 0)) return null;
  // Aynı sekmede aynı listeyi okuyan ilk kart hatayı zaten gösterir.
  if (ikincil && liste.isError) return null;
  return (
    <Kart baslik={baslik} sag={ayarlar && <GecmisDugmesi kayitlar={ayarlar.map((a) => ({ tablo: 'ayar', anahtar: { anahtar: a.anahtar } }))} />}>
      {liste.isPending && <DurumKutusu durum="yukleniyor" />}
      {liste.isError && (
        <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Ayarlar alınamadı.')} yenile={() => { void liste.refetch(); }} />
      )}
      {ayarlar && not}
      {ayarlar && (
        <ul className="tc-ayarlar" aria-label={baslik}>
          {ayarlar.map((ayar) => (
            <Fragment key={ayar.anahtar}>
              <AyarSatiri
                ayar={ayar}
                mesgul={degistir.isPending}
                red={red(ayar.anahtar)}
                degistir={(deger) => {
                  const metin = ek.onayMetni?.(ayar.anahtar, deger) ?? null;
                  if (metin === null) yaz({ anahtar: ayar.anahtar, deger });
                  else setBekleyen({ anahtar: ayar.anahtar, deger, metin });
                }}
              />
              {ayar.anahtar === KARSILAMA_SON_AYARI && <KarsilamaOnizleSatiri />}
            </Fragment>
          ))}
        </ul>
      )}
      <OnayPenceresi
        acik={bekleyen !== null} baslik={ayarlar?.find((a) => a.anahtar === bekleyen?.anahtar)?.baslik ?? 'Ayar'} onayMetni="Onayla"
        onayla={() => { if (bekleyen !== null) yaz({ anahtar: bekleyen.anahtar, deger: bekleyen.deger }); setBekleyen(null); }}
        vazgec={() => { setBekleyen(null); }}
      >
        {bekleyen?.metin}
      </OnayPenceresi>
    </Kart>
  );
}

// Üç değerin anlamı satırlarda yinelenmesin diye kartın başında bir kez yazılır.
const YururlukNotu = () => (
  <ul className="tc-ayar-aciklama tc-ayar-kart-notu">
    <li><strong>Durdurur:</strong> yürürlüğe girmez, önce değişiklik emri ister.</li>
    <li><strong>Uyarır:</strong> sorar, sürdürülürse yürürlüğe girer; Kalite, Planlama, Üretim ve Tasarım onayı arkadan toplanır.</li>
    <li><strong>Geçer:</strong> sormadan yürürlüğe girer.</li>
    <li>Uyarır ve Geçer&apos;de kim, ne zaman, neyi değiştirdi kayda yazılır.</li>
  </ul>
);

// 3737 a: Logo ve SmartES sayfasının "Tüm ayarlar" maddesi. Sistem Ayarları > Bağlantılar'daki listenin aynısıdır: aynı uç, aynı
// eşzamanlılık denetimi (beklenen değer, 409); iki yerde açık kalan ekran birbirinin değerini ezmez.
export function BaglantiAyarlari({ sistem }: { sistem: 'logo' | 'smartes' }) {
  return sistem === 'logo' ? <AyarListesi baslik="Logo ayarları" kategori="logo" /> : <AyarListesi baslik="SmartES ayarları" kategori="smartes" />;
}

// Modülün ayar ekranı burada da, kendi sayfasında da aynı bileşendir; değer kopyalanmaz, uçlar ve yazma yetkisi modülündür.
// Sistem ayarı modülün ekranının başında, Sistem Ayarları'nın kendi ucuyla okunur ve yazılır (ekran anahtarı -> kategori).
const MODUL_AYAR_LISTELERI: Readonly<Partial<Record<string, { kategori: AyarKategorisi; baslik: string }>>> = {
  arkon: { kategori: 'arkon', baslik: 'Üretim anomalisi' },
  'kart-okuyucu': { kategori: 'pdks', baslik: 'Kart okuyucu' },
};

function ModulAyarlari({ ekran }: { ekran: AyarEkrani }) {
  const baslikKimligi = useId();
  const liste = MODUL_AYAR_LISTELERI[ekran.anahtar];
  return (
    <section className="tc-ayar-modul" aria-labelledby={baslikKimligi} data-ayar-ekrani={ekran.anahtar}>
      <h2 className="tc-ayar-modul-baslik" id={baslikKimligi}>
        {ekran.simge && <Simge ad={ekran.simge} />}
        <span>{ekran.baslik}</span>
      </h2>
      {liste && <AyarListesi baslik={liste.baslik} kategori={liste.kategori} bossaGizle />}
      <ekran.ekran />
    </section>
  );
}

// Modül ekranları alt sekmelerle açılır: aynı anda yalnız seçilen modülün ekranı çizilir. 4604: ?modul= bağlantıdan gelen modülü açar
// ("Sistem Ayarları > Stok" bağlantısı Stok'a düşer).
function ModulSekmeleri({ ekranlar }: { ekranlar: readonly AyarEkrani[] }) {
  const [secili, setSecili] = useState<string | null>(useSearchParams()[0].get('modul'));
  const ayril = useAyrilma();
  const gecerli = ekranlar.find((e) => e.anahtar === secili) ?? ekranlar[0];
  if (!gecerli) return null;
  return (
    <div className="tc-ayar-bolum">
      {ekranlar.length > 1 && (
        <Sekmeler
          etiket="Modüller"
          sekmeler={ekranlar.map((e) => ({ anahtar: e.anahtar, baslik: e.baslik, simge: e.simge }))}
          secili={gecerli.anahtar}
          sec={(s) => { ayril(() => { setSecili(s); }); }}
        />
      )}
      <ModulAyarlari key={gecerli.anahtar} ekran={gecerli} />
    </div>
  );
}

type BaglantiSekmesi = 'hazirlik' | 'logo' | 'smartes';

const BAGLANTI_SEKMELERI: readonly Sekme<BaglantiSekmesi>[] = [
  { anahtar: 'hazirlik', baslik: 'Hazırlık ve akış', simge: 'gauge' },
  { anahtar: 'logo', baslik: 'Logo', simge: 'upload' },
  { anahtar: 'smartes', baslik: 'SmartES', simge: 'bolt' },
];

// Her dış sistem kendi alt sekmesindedir: ayarları ve modülünün bağlantı ekranları birlikte. Hazırlık (adres, canlı deneme,
// akışlar) sistem ayrıntısını görene (yönetici) çıkar ve ilk sekmedir. Sabit sekmesi olmayan bağlantı ekranı (kart okuyucu gibi)
// kendi alt sekmesini açar; kimse göremiyorsa sekme çıkmaz.
function Baglantilar({ ekranlar, hazirlikGorur }: { ekranlar: readonly AyarEkrani[]; hazirlikGorur: boolean }) {
  const sabit = (anahtar: string) => BAGLANTI_SEKMELERI.some((s) => s.anahtar === anahtar);
  const sekmeler: readonly Sekme<string>[] = [
    ...BAGLANTI_SEKMELERI.filter((s) => s.anahtar !== 'hazirlik' || hazirlikGorur),
    ...ekranlar.filter((e) => !sabit(e.anahtar)).map((e) => ({ anahtar: e.anahtar, baslik: e.baslik, simge: e.simge })),
  ];
  const [secim, setSecili] = useState<string | null>(null);
  const ayril = useAyrilma();
  const secili = sekmeler.find((s) => s.anahtar === secim)?.anahtar ?? sekmeler[0]?.anahtar ?? 'logo';
  const sabitSecili = BAGLANTI_SEKMELERI.find((s) => s.anahtar === secili)?.anahtar ?? null;
  return (
    <>
      <Sekmeler etiket="Bağlantılar" sekmeler={sekmeler} secili={secili} sec={(s) => { ayril(() => { setSecili(s); }); }} />
      {sabitSecili === 'hazirlik' && <BaglantiHazirligi />}
      {sabitSecili === 'logo' && <><MerkezBaglantisi sistem="logo" /><AyarListesi baslik="Logo" kategori="logo" /></>}
      {sabitSecili === 'smartes' && <><MerkezBaglantisi sistem="smartes" /><AyarListesi baslik="SmartES" kategori="smartes" bossaGizle /></>}
      {ekranlar.filter((e) => e.anahtar === secili).map((e) => <ModulAyarlari key={e.anahtar} ekran={e} />)}
    </>
  );
}

// Formlar (3245 d): basılan belgelerin şablonları; her modülün form ekranı kendi alt sekmesinde açılır.
function Formlar({ ekranlar }: { ekranlar: readonly AyarEkrani[] }) {
  const sekmeler: readonly Sekme<string>[] = ekranlar.map((e) => ({ anahtar: e.anahtar, baslik: e.baslik, simge: e.simge }));
  const [secim, setSecili] = useState<string | null>(null);
  const ayril = useAyrilma();
  const secili = sekmeler.find((s) => s.anahtar === secim)?.anahtar ?? sekmeler[0]?.anahtar ?? null;
  return (
    <>
      {sekmeler.length > 1 && <Sekmeler etiket="Formlar" sekmeler={sekmeler} secili={secili ?? ''} sec={(s) => { ayril(() => { setSecili(s); }); }} />}
      {ekranlar.filter((e) => e.anahtar === secili).map((e) => <ModulAyarlari key={e.anahtar} ekran={e} />)}
    </>
  );
}

type SayfaSekmesi = 'genel' | 'gorunum' | 'sayfalar' | 'onay' | 'firma' | 'numara' | 'formlar' | 'baglanti' | 'eposta' | 'moduller' | 'guncelleme' | 'yedek' | 'temizlik' | 'eski-kayitlar' | 'cihazlar';

const SEKMELER: readonly Sekme<SayfaSekmesi>[] = [
  { anahtar: 'genel', baslik: 'Genel', simge: 'gear' },
  { anahtar: 'gorunum', baslik: 'Görünüm ve hareket', simge: 'eye' },
  { anahtar: 'sayfalar', baslik: 'Sayfalar', simge: 'list' },
  { anahtar: 'onay', baslik: 'Onay kuralları', simge: 'eye' },
  { anahtar: 'firma', baslik: 'Firma kodları', simge: 'building' },
  { anahtar: 'numara', baslik: 'Numara kuralları', simge: 'tag' },
  { anahtar: 'formlar', baslik: 'Formlar', simge: 'file' },
  { anahtar: 'baglanti', baslik: 'Bağlantılar', simge: 'upload' },
  { anahtar: 'eposta', baslik: 'E-posta', simge: 'mail' },
  { anahtar: 'moduller', baslik: 'Modül ayarları', simge: 'grid' },
  { anahtar: 'guncelleme', baslik: 'Güncelleme', simge: 'download' },
  { anahtar: 'yedek', baslik: 'Yedekler', simge: 'box' },
  { anahtar: 'temizlik', baslik: 'Veri temizleme', simge: 'trash' },
  { anahtar: 'eski-kayitlar', baslik: 'Eski kayıtlar', simge: 'edit' },
  { anahtar: 'cihazlar', baslik: 'Ortak cihazlar', simge: 'laptop' },
];

// Bildirim Merkezi > Ayarlar > E-posta (3405-4 a): gönderim ayarları bu modülün ayar listesidir, ekran oradan açılır.
export function EpostaSayfasi({ bolum }: { bolum: EpostaBolumu }) {
  return (
    <div className="tc-ayar-sayfa">
      <KaydedilmemisKorumasi adreseBagli>
        <EpostaAyarlari bolum={bolum} gonderimAyarlari={(ek) => <AyarListesi baslik="Gönderim ayarları" kategori="eposta" ek={ek} />}
          belgeAyarlari={(ek) => <AyarListesi baslik="Belge e-postası" kategori="belge-eposta" ek={ek} />} />
      </KaydedilmemisKorumasi>
    </div>
  );
}

// Sayfanın görünürlüğü yine `sayfa.ayarlar`dır; modül sekmesi yalnız modülün ayar menü maddesini gören kişiye çıkar.
// Kategoriler yalnız düzendir: her bölüm eskisi gibi kendi ucunu okur ve yazar.
export function SistemAyarlari({ ekranlar = ayarEkranlari }: { ekranlar?: readonly AyarEkrani[] }) {
  return <KaydedilmemisKorumasi><AyarSayfasi ekranlar={ekranlar} /></KaydedilmemisKorumasi>;
}

function AyarSayfasi({ ekranlar }: { ekranlar: readonly AyarEkrani[] }) {
  const ayril = useAyrilma();
  const islemler = useOturum().data?.islemler ?? [];
  const gorunen = gorunenAyarEkranlari(ekranlar, islemler);
  const moduller = gorunen.filter((e) => e.bolum === undefined);
  // Modülün ekranını göremeyen kişi o modülün sistem ayarlarını Genel'de bulur: ayar kaybolmaz.
  const genelde = Object.entries(MODUL_AYAR_LISTELERI).filter(([anahtar]) => !gorunen.some((e) => e.anahtar === anahtar));
  const baglantiEkranlari = gorunen.filter((e) => e.bolum === 'baglanti');
  const formEkranlari = gorunen.filter((e) => e.bolum === 'form');
  // Güncelleme sekmesi yalnız paket yükleyebilene (bayraklı yönetici) çıkar.
  const guncelleyebilir = islemler.includes('ayarlar.guncelleme-yukle');
  // Yedekler sekmesi yalnız yedek alıp indirebilene (bayraklı yönetici) çıkar.
  const yedekleyebilir = islemler.includes('ayarlar.yedek-indir');
  // Veri temizleme sekmesi yalnız temizleyebilene (bayraklı yönetici, 3395 a) çıkar.
  const temizleyebilir = islemler.includes('ayarlar.veri-temizle');
  // Ortak cihaz sekmesi yalnız cihaz kaydedebilene (bayraklı yönetici) çıkar.
  const cihazKaydedebilir = islemler.includes('oturum.ortak-cihaz');
  // E-posta sekmesi yalnız e-postayı yönetebilene çıkar; göremeyen ayar yazarı gönderim ayarlarını Genel'de bulur.
  const epostaYonetir = islemler.includes('bildirim.eposta-yonet');
  const sekmeler = SEKMELER.filter((s) => (s.anahtar !== 'moduller' || moduller.length > 0) && (s.anahtar !== 'formlar' || formEkranlari.length > 0)
    && (s.anahtar !== 'guncelleme' || guncelleyebilir) && (s.anahtar !== 'yedek' || yedekleyebilir) && ((s.anahtar !== 'temizlik' && s.anahtar !== 'eski-kayitlar') || temizleyebilir)
    && (s.anahtar !== 'cihazlar' || cihazKaydedebilir) && (s.anahtar !== 'eposta' || epostaYonetir));
  // Başka ekranlardan `?sekme=onay` gibi bağlantıyla doğrudan sekmeye gelinir; geçersiz ad Genel'e düşer.
  const istenen = useSearchParams()[0].get('sekme');
  const [secili, setSecili] = useState<SayfaSekmesi>(SEKMELER.find((s) => s.anahtar === istenen)?.anahtar ?? 'genel');
  const gecerli = sekmeler.some((s) => s.anahtar === secili) ? secili : 'genel';
  return (
    <div className="tc-ayar-sayfa">
      <Sekmeler etiket="Ayar kategorileri" sekmeler={sekmeler} secili={gecerli} sec={(s) => { ayril(() => { setSecili(s); }); }} />
      <div className="tc-ayar-bolum" role="tabpanel" aria-label={sekmeler.find((s) => s.anahtar === gecerli)?.baslik}>
        {gecerli === 'genel' && (
          <>
            <KurumLogosu />
            <AyarListesi baslik="Firma konumu" kategori="konum" bossaGizle />
            <AyarListesi baslik="Genel ayarlar" kategori="genel" bossaGizle />
            <MesaiDisiKarti />
            {genelde.map(([anahtar, l]) => l && <AyarListesi key={anahtar} baslik={l.baslik} kategori={l.kategori} bossaGizle />)}
            {!epostaYonetir && <AyarListesi baslik="E-posta gönderimi" kategori="eposta" bossaGizle />}
            <SurumBilgisi />
          </>
        )}
        {gecerli === 'gorunum' && <GorunumAyarlari />}
        {gecerli === 'sayfalar' && <SayfaAyarlari />}
        {gecerli === 'onay' && (
          <>
            <AyarListesi baslik="Onay kuralları" kategori="onay" />
            <AyarListesi baslik="Değişiklik emri olmadan yürürlüğe giren revizyon" kategori="yururluk" bossaGizle ikincil not={<YururlukNotu />} />
          </>
        )}
        {gecerli === 'firma' && <FirmaKodlari yazar={islemler.includes('ayarlar.yaz')} />}
        {gecerli === 'numara' && (
          <>
            <p className="tc-ayar-aciklama">
              Firma kodu ({'{FIRMA}'}) Firma kodları sekmesinde tanımlanır; kalıpta varsa her firmanın sırası ayrıdır, firma kodu boş kayıt
              varsayılan kodu alır, {'{FIRMA}'} boş kalırsa yanındaki tire de düşer. Kalıbı değiştirmek yalnız yeni kayıtları etkiler.
            </p>
            <NumaraKurallari />
          </>
        )}
        {gecerli === 'formlar' && <Formlar ekranlar={formEkranlari} />}
        {gecerli === 'baglanti' && <Baglantilar ekranlar={baglantiEkranlari} hazirlikGorur={islemler.includes('saglik.ayrinti-oku')} />}
        {gecerli === 'eposta' && (
          <>
            <p className="tc-ayar-aciklama">
              E-posta ayarları Bildirim Merkezi&apos;ne taşındı: <Link to="/bildirim-merkezi/yonetim?sekme=eposta">Bildirim Merkezi &gt; Bildirim ayarları &gt; E-posta</Link>.
              Kademeli uyarı da aynı menüdedir. Kişilerin belge e-postası hesapları aşağıda da girilir.
            </p>
            <PostaHesaplari />
          </>
        )}
        {gecerli === 'moduller' && <ModulSekmeleri ekranlar={moduller} />}
        {gecerli === 'guncelleme' && <Guncelleme />}
        {gecerli === 'yedek' && <Yedekler />}
        {gecerli === 'temizlik' && <VeriTemizleme />}
        {gecerli === 'eski-kayitlar' && <EskiKayitlar />}
        {gecerli === 'cihazlar' && <OrtakCihazlar />}
      </div>
    </div>
  );
}
