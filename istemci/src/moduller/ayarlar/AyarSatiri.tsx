import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { agAraligiHatasi } from '#paylasilan/ag-araligi.ts';
import { tarihAraligiHatasi } from '#paylasilan/tarih-araligi.ts';
import type { Ayar } from '#paylasilan/sozlesme/ayarlar.ts';
import type { KisiSecenekleriCevabi } from '#paylasilan/sozlesme/istasyonlar.ts';
import { AcKapa, Dugme, Girdi, OnayPenceresi, Rozet, Secim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { birim, bosAnlami, degerYazisi, degistirilmisMi, kisaAd, kurulumVarsayilaninda, ozetle, sayiYazisi, varsayilani, type AyarDegeri } from './ayar-yazisi.ts';
import { useKaydedilmemis, useKirliKapsam } from './kaydedilmemis.tsx';
import { Lsv2MakineListesi } from './Lsv2MakineListesi.tsx';
import type { AyarKaydi } from './useAyarKaydi.tsx';
import { YANINDA } from './yerlesim.ts';
import './ayar-duzeni.css';

type SayiAyari = Extract<Ayar, { tur: 'sayi' }>;
type MetinAyari = Extract<Ayar, { tur: 'metin' }>;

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

function metinHatasi(ayar: MetinAyari, temiz: string): string | undefined {
  if (temiz === '') return ayar.bosOlabilir === true ? undefined : 'Metin boş olamaz.';
  return (ayar.bicim === 'ag-araligi' ? agAraligiHatasi(temiz) : ayar.bicim === 'tarih-araligi' ? tarihAraligiHatasi(temiz) : null) ?? undefined;
}
const METIN_IPUCU: Readonly<Partial<Record<string, string>>> = {
  'ag-araligi': 'Virgülle ayırın, örnek: 10.30.0.0/16. Boş bırakılabilir.',
  'tarih-araligi': 'gg.aa.yyyy - gg.aa.yyyy ya da tek gün. Boş bırakılabilir.',
};

const kutuYazisi = (ayar: SayiAyari | MetinAyari): string => (ayar.tur === 'sayi' ? sayiYazisi(ayar.deger) : ayar.deger ?? '');

// Kaydet ve Vazgeç yalnız değer değişince, kutunun altında çıkar. Okunamayan kayıtta Kaydet hep durur: aynı değeri yazmak da onarır.
export function YaziKutusu({ ayar, kayit }: { ayar: SayiAyari | MetinAyari; kayit: AyarKaydi }) {
  const [metin, metinYaz] = useState(() => kutuYazisi(ayar));
  const [kayitli, kayitliYaz] = useState(ayar.deger);
  // Sunucu yeni değeri kabul edince kutu onu gösterir; yazılmakta olan metin başka değer gelmedikçe korunur.
  if (kayitli !== ayar.deger) { kayitliYaz(ayar.deger); metinYaz(kutuYazisi(ayar)); }
  const cozum = ayar.tur === 'sayi' ? sayiCoz(metin) : { deger: metin.trim() };
  const yeni = 'hata' in cozum ? undefined : cozum.deger;
  const hata = 'hata' in cozum ? cozum.hata : ayar.tur === 'sayi' ? sayiSiniri(ayar, cozum.deger as number | null) : metinHatasi(ayar, metin.trim());
  // Sunucu baştaki ve sondaki boşluğu atar; boşluk eklemek "değişti" sayılmaz.
  const kirli = yeni === undefined || yeni !== (ayar.tur === 'sayi' ? ayar.deger : ayar.deger ?? '');
  const gonderilir = yeni !== undefined && hata === undefined && (kirli || ayar.gecersiz === true);
  useKaydedilmemis(ayar.baslik, kirli);
  const red = kayit.red(ayar.anahtar);
  const form = useRef<HTMLFormElement>(null);
  // Kaydet basılınca kendisi de kalkar; klavyeyle çalışan kişi kutuda kalır.
  const odak = useRef(false);
  useEffect(() => {
    if (kayit.mesgul || !odak.current) return;
    odak.current = false;
    form.current?.querySelector('input')?.focus();
  }, [kayit.mesgul]);
  const gonder = (olay: FormEvent) => {
    olay.preventDefault();
    if (!gonderilir) return;
    odak.current = true;
    kayit.yaz(ayar.anahtar, yeni);
  };
  const b = birim(ayar);
  return (
    <form ref={form} className="tc-ayd-kutu" data-tur={ayar.tur} onSubmit={gonder}>
      <Girdi
        etiket={ayar.baslik} value={metin} placeholder="Boş" disabled={kayit.mesgul}
        inputMode={ayar.tur === 'metin' ? undefined : ayar.ondalik === 0 ? 'numeric' : 'decimal'}
        maxLength={ayar.tur === 'metin' ? ayar.enUzun : undefined}
        ipucu={ayar.tur === 'metin' ? METIN_IPUCU[ayar.bicim ?? ''] : undefined}
        hata={hata ?? (red !== null && red.deger === yeni ? red.ileti : undefined)}
        onChange={(olay) => { metinYaz(olay.target.value); }}
      />
      {b !== null && <span className="tc-ayd-birim">{b}</span>}
      {(kirli || ayar.gecersiz === true) && (
        <div className="tc-ayd-kaydet">
          {/* Sayfada en çok bir birincil düğme kuralı (2155-9): satırların Kaydet'i çizgilidir. */}
          <Dugme type="submit" tur="ikincil" simge="check" disabled={kayit.mesgul || !gonderilir}>Kaydet</Dugme>
          {kirli && <Dugme simge="x" disabled={kayit.mesgul} aria-label={`${ayar.baslik}: vazgeç`} onClick={() => { metinYaz(kutuYazisi(ayar)); form.current?.querySelector('input')?.focus(); }} />}
        </div>
      )}
    </form>
  );
}

// Değeri kişi numarası olan ayar: etkin kişilerden adıyla seçilir, seçilen hemen kaydedilir; "Seçilmedi" ayarı boşaltır. Kayıtlı kişi
// etkin değilse satır bunu söyler, yerine sessizce başka değer gösterilmez.
function KisiKutusu({ ayar, kayit }: { ayar: SayiAyari; kayit: AyarKaydi }) {
  const kisiler = useQuery({ queryKey: anahtarlar.kisiSecenekleri, queryFn: () => api.get<KisiSecenekleriCevabi>('/kisi-secenekleri') });
  const secili = kisiler.data?.kisiler.find((k) => k.id === ayar.deger);
  const secilemez = ayar.deger !== null && secili?.aktif !== true;
  return (
    <Secim
      etiket={ayar.baslik} value={ayar.deger === null ? '' : String(ayar.deger)} bosSecenek="Seçilmedi"
      secenekler={[
        ...(secilemez ? [{ deger: String(ayar.deger), baslik: secili !== undefined ? `${secili.ad} (pasif)` : kisiler.isPending ? 'Yükleniyor' : `Kişi no ${String(ayar.deger)}` }] : []),
        ...(kisiler.data?.kisiler ?? []).filter((k) => k.aktif).map((k) => ({ deger: String(k.id), baslik: k.ad })),
      ]}
      onChange={(olay) => { kayit.yaz(ayar.anahtar, olay.target.value === '' ? null : Number(olay.target.value)); }}
      hata={kisiler.isError ? hataIletisi(kisiler.error, 'Kişiler alınamadı.') : kisiler.data !== undefined && secilemez ? 'Seçili kişi etkin değil; başka kişi seçin.' : undefined}
      disabled={kayit.mesgul || kisiler.data === undefined}
    />
  );
}

function Kontrol({ ayar, kayit, aciklama, yaz }: { ayar: Ayar; kayit: AyarKaydi; aciklama?: string; yaz: AyarKaydi['yaz'] }) {
  if (ayar.degistirenEkran !== undefined) return <span className="tc-ayd-okunur">{degerYazisi(ayar)}</span>;
  if (ayar.tur === 'boolean') {
    // Okunamayan kayıtta anahtarın gösterecek konumu yok: iki değer de ayrı düğmeyle kaydedilir.
    if (ayar.deger === null) {
      return (
        <>
          <Dugme simge="check" disabled={kayit.mesgul} onClick={() => { yaz(ayar.anahtar, true); }}>Açık kaydet</Dugme>
          <Dugme simge="x" disabled={kayit.mesgul} onClick={() => { yaz(ayar.anahtar, false); }}>Kapalı kaydet</Dugme>
        </>
      );
    }
    return <AcKapa etiket={ayar.baslik} aria-describedby={aciklama} acik={ayar.deger} disabled={kayit.mesgul} degistir={(d) => { yaz(ayar.anahtar, d); }} />;
  }
  if (ayar.tur === 'secim') {
    return (
      <Secim
        etiket={ayar.baslik} value={ayar.deger ?? ''} disabled={kayit.mesgul} bosSecenek={ayar.deger === null ? 'Seçin' : undefined}
        secenekler={ayar.secenekler.map((s) => ({ deger: s.deger, baslik: s.etiket }))}
        onChange={(olay) => { if (olay.target.value !== '') yaz(ayar.anahtar, olay.target.value); }}
      />
    );
  }
  if (ayar.tur === 'numara') return <span className="tc-ayd-okunur">{degerYazisi(ayar)}</span>;
  if (ayar.tur === 'sayi' && ayar.bicim === 'kisi') return <KisiKutusu ayar={ayar} kayit={kayit} />;
  if (ayar.tur === 'metin' && ayar.bicim === 'lsv2-makineleri') return <Lsv2MakineListesi ayar={ayar} mesgul={kayit.mesgul} degistir={(d) => { yaz(ayar.anahtar, d); }} />;
  return <YaziKutusu ayar={ayar} kayit={kayit} />;
}

const EN_UZUN_DUGME = 34;
const kisalt = (metin: string): string => (metin.length > EN_UZUN_DUGME ? `${metin.slice(0, EN_UZUN_DUGME - 1)}…` : metin);

export interface AyarSatiriOzellikleri {
  anahtar: string;
  kayit: AyarKaydi;
  // Adresle gelinen satır: her gidişte yeni değer alır, satır görünür yere kayar ve işaretlenir.
  vurgu?: string | null;
  // Konunun ana anahtarı; kapanması bağlı ayarları gizleyeceği için orada yazılanı konu sorar.
  ana?: { ayril: (git: () => void) => void };
  // Ayar kendi ekranında değişiyorsa satır oraya götürür.
  ekraninaGit?: () => void;
  // Konunun dışında (arama, değiştirilenler) ad kısaltılmaz: konu başlığı yanında değildir.
  tamAd?: boolean;
}

export function AyarSatiri({ anahtar, kayit, vurgu = null, ana, ekraninaGit, tamAd = false }: AyarSatiriOzellikleri) {
  const [acik, acikYaz] = useState(false);
  const [donus, donusYaz] = useState(false);
  const satir = useRef<HTMLLIElement>(null);
  const yanKapsam = useKirliKapsam();
  const ayar = kayit.ayarlar.get(anahtar);
  const yan = kayit.ayarlar.get(YANINDA[anahtar] ?? '');
  const cizilir = ayar !== undefined;
  useEffect(() => { if (vurgu !== null && cizilir) satir.current?.scrollIntoView?.({ block: 'center' }); }, [vurgu, cizilir]);
  if (ayar === undefined) return null;
  const { kisa, dikkat, uzun } = ozetle(ayar.aciklama);
  const bos = ayar.deger === null || ayar.deger === '' ? bosAnlami(ayar.aciklama) : null;
  const varsayilan = varsayilani(ayar);
  const degisik = degistirilmisMi(ayar);
  const kurulumda = kurulumVarsayilaninda(ayar);
  const donulur = ekraninaGit === undefined && ayar.degistirenEkran === undefined && varsayilan !== undefined;
  // Kapalı okumanın sıklığı satırı kalabalıklaştırmaz; aranan ya da değiştirilmiş sıklık yine görünür.
  const yanCizilir = yan !== undefined && ekraninaGit === undefined && (ayar.deger === true || vurgu !== null || degistirilmisMi(yan));
  const aciklamaKimligi = `ayar-aciklama-${anahtar.replaceAll('.', '-')}`;
  // Kapanan anahtar bağlı kutuları kaldırır: anahtara basmak da varsayılana dönmek de orada yazılanı önce sorar.
  const ayril = ana?.ayril ?? (yanCizilir ? yanKapsam.ayril : undefined);
  const kapatirkenSor = (deger: AyarDegeri, git: () => void) => { if (deger === false && ayril !== undefined) ayril(git); else git(); };
  const yaz: AyarKaydi['yaz'] = (a, d) => { kapatirkenSor(d, () => { kayit.yaz(a, d); }); };
  return (
    <li
      ref={satir} className="tc-ayd-satir" data-ayar={anahtar} data-tur={ayar.tur === 'metin' && ayar.bicim === 'lsv2-makineleri' ? 'liste' : ayar.tur}
      data-ana={ana !== undefined || undefined} data-vurgu={vurgu !== null || undefined} data-genis={yanCizilir || ekraninaGit !== undefined || undefined}
    >
      <div className="tc-ayd-metin">
        <p className="tc-ayd-ad">{tamAd ? ayar.baslik : kisaAd(ayar)}</p>
        <p className="tc-ayd-aciklama" id={aciklamaKimligi}>
          {acik ? ayar.aciklama : kisa}
          {!acik && dikkat !== null && <b> {dikkat}</b>}
          {!acik && bos !== null && !kisa.includes(bos) && <b> {bos}</b>}
          {acik && ayar.tur === 'sayi' && ayar.bicim !== 'kisi' && ` ${sayiYazisi(ayar.enAz)} ile ${sayiYazisi(ayar.enCok)} arası; boş bırakılabilir.`}
          {acik && ayar.tur === 'metin' && ayar.bicim === undefined && ` En çok ${String(ayar.enUzun)} karakter.`}
          {uzun && ' '}
          {uzun && <button type="button" className="tc-ayd-baglanti" aria-expanded={acik} aria-label={`${ayar.baslik}: ayrıntı`} onClick={() => { acikYaz(!acik); }}>{acik ? 'Kısalt' : 'Ayrıntı'}</button>}
        </p>
        {ayar.gecersiz === true && <Rozet ton="uyari">Kayıtlı değer okunamıyor; yeni değer kaydedin.</Rozet>}
        {ayar.degistirenEkran !== undefined && ekraninaGit === undefined && <p className="tc-ayd-aciklama">Değiştirmek için: {ayar.degistirenEkran}.</p>}
        {degisik && varsayilan !== undefined && (
          <p className="tc-ayd-varsayilan">
            {kurulumda ? 'Kurulum varsayılanında, ilk hâli' : 'Değiştirilmiş, varsayılanı'}: {degerYazisi(ayar, varsayilan)}
            {donulur && ' '}
            {donulur && <button type="button" className="tc-ayd-baglanti" disabled={kayit.mesgul} aria-label={`${ayar.baslik}: ${kurulumda ? 'ilk hâline' : 'varsayılana'} dön`} onClick={() => { donusYaz(true); }}>{kurulumda ? 'İlk hâline dön' : 'Varsayılana dön'}</button>}
          </p>
        )}
      </div>
      <div className="tc-ayd-kontrol">
        {yanCizilir && yanKapsam.kapsa(<Kontrol ayar={yan} kayit={kayit} yaz={kayit.yaz} />)}
        {ekraninaGit !== undefined
          ? <Dugme simge="chev-right" aria-label={`${ayar.baslik}: ${degerYazisi(ayar)}, değiştirildiği yere git`} onClick={ekraninaGit}>{kisalt(degerYazisi(ayar))}</Dugme>
          : <Kontrol ayar={ayar} kayit={kayit} aciklama={aciklamaKimligi} yaz={yaz} />}
      </div>
      {donus && varsayilan !== undefined && (
        <OnayPenceresi
          acik baslik={kurulumda ? 'İlk hâline dönülsün mü?' : 'Varsayılana dönülsün mü?'} onayMetni={kurulumda ? 'İlk hâline dön' : 'Varsayılana dön'}
          onayla={() => {
            donusYaz(false);
            const satirlar = [...document.querySelectorAll<HTMLElement>('.tc-ayd-satir')];
            const sonraki = satirlar[satirlar.findIndex((s) => s === satir.current) + 1];
            kapatirkenSor(varsayilan, () => { kayit.geriDon(anahtar, varsayilan, sonraki?.dataset['ayar'] ?? null); });
          }}
          vazgec={() => { donusYaz(false); }}
        >
          <p>{ayar.baslik}</p>
          <p>Şimdiki değer: <b>{ayar.gecersiz === true ? 'okunamıyor' : degerYazisi(ayar)}</b></p>
          <p>Yazılacak değer: <b>{degerYazisi(ayar, varsayilan)}</b></p>
        </OnayPenceresi>
      )}
    </li>
  );
}
