import { useId, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  KontrolKosulu, Sablon, SablonDayanagi, SablonEkleGovdesi, SablonGuncelleGovdesi, SablonKalemi, SablonKalemiGovdesi, SablonListesiCevabi,
} from '#paylasilan/sozlesme/projeler.ts';
import { CokSatir, Dugme, DurumKutusu, Girdi, IsaretKutusu, Kart, Pencere, Rozet, Secim, Tablo, kayitIziSutunu, type Secenek, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { HazirlikAdimlari } from './HazirlikAdimlari.tsx';
import { SuzgecAlanlari, suzgecOzeti, useOperasyonTipleri } from './Suzgec.tsx';
import { anahtarlar } from './anahtarlar.ts';
import {
  AtamaSecimi, BOS_ROL_KISI, RolKisiSecimi, atamaCoz, kabulGunCoz, kabulGunHatasi, atamaDegeri, rolKisiBos, rolKisiCoz, rolKisiDegeri, useAtamaSecenekleri, useRolKisiSecenekleri,
} from './Atama.tsx';
import type { RolKisi, RolKisiAdlari } from './Atama.tsx';
import { SIKLIK_METNI, siklik, useHazirlikMaddeleri } from './hazirlik-maddeleri.ts';
import { HazirlikMaddeleri, MaddeFormu, sonrakiSira } from './HazirlikMaddeleri.tsx';
import { HAZIRLIK_METNI, SABLON_ISLEMI, atamaMetni } from './gosterim.ts';
import { bosIseNull, useIslemVar, useIstekKimligi } from './komut.ts';
import { APQP_SABLON_ADI, APQP_SABLONU, ORNEK_SABLON, ORNEK_SABLON_ADI, type OrnekSatir } from './ornek-sablon.ts';
import './projeler.css';

// 4205 D4: SOP ve PPAP sunumu APQP künyesinden; tarih yoksa proje bitişinden sayılır.
const DAYANAK_SECENEKLERI: Secenek[] = [
  { deger: 'baslangic', baslik: 'Proje başlangıcından' }, { deger: 'termin', baslik: 'Proje bitişinden (termin)' },
  { deger: 'sop', baslik: "APQP SOP'tan" }, { deger: 'ppap', baslik: 'APQP PPAP sunumundan' },
];
const DAYANAK_KISA: Readonly<Record<SablonDayanagi, string>> = { baslangic: 'Başlangıç', termin: 'Termin', sop: 'SOP', ppap: 'PPAP' };
const KOSUL_SECENEKLERI: Secenek[] = [{ deger: 'her-zaman', baslik: 'Her zaman' }, { deger: 'yeni-revize', baslik: 'Yalnız yeni ya da revize olunca' }];
// 3396 a: seçenekler sunucudaki madde listesidir (açık maddeler, özel dahil); liste okunamazsa kod adları. Dar ekranda kesilmesin diye
// seçenekte kısa ad; tam ad alanın ipucundadır.
function useHazirlikSecenekleri(secili: readonly string[]): Secenek[] {
  const l = useHazirlikMaddeleri().data?.maddeler;
  if (l === undefined) return Object.entries(HAZIRLIK_METNI).map(([m, ad]) => ({ deger: m, baslik: `${SIKLIK_METNI.emir} · ${ad}` }));
  return l.filter((m) => m.acik || secili.includes(m.kod))
    .map((m) => ({ deger: m.kod, baslik: `${SIKLIK_METNI[m.isEmriDuzeyi ? 'operasyon' : 'emir']} · ${m.kisa}${m.acik ? '' : ' (kapalı)'}` }));
}

const baslangicMetni = (k: Pick<SablonKalemi, 'dayanak' | 'gun'>): string =>
  `${DAYANAK_KISA[k.dayanak]} ${k.gun >= 0 ? '+' : '−'}${Math.abs(k.gun)} gün`;

// 3494-1 a: hazırlık tek yerden yönetilir. Görevler > Şablonlar ekranında şablonlar ve matris sütunları birliktedir; sütunu
// yöneten ama şablon yazamayan yalnız sütunları görür. Okuma ve yazma yetkileri değişmez, her bölüm kendi işlemini ister.
// 3494-2 a: operasyon başına işaretlenecek adımlar talimat şablonunda kalır; kartı rota okuyabilen görür.
export function GorevSablonlari() {
  const yazabilir = useIslemVar(SABLON_ISLEMI);
  const sutunYazar = useIslemVar('uretim-emirleri.hazirlik-ayar');
  if (!yazabilir && !sutunYazar) return <DurumKutusu durum="hata" mesaj="Şablonları yalnız şablon ya da sütun yazma yetkisi olan görür." />;
  return (
    <div className="tc-prj-icerik">
      {yazabilir && <SablonListesi />}
      <HazirlikMaddeleri />
      <HazirlikAdimlari />
    </div>
  );
}

// 3458-2 a: şablon Görevleri dağıt ekranında dağıtılır; değişen şablon açık projelerin görevlerini değiştirmez.
function SablonListesi() {
  const yazabilir = useIslemVar(SABLON_ISLEMI);
  const [form, formYaz] = useState<Sablon | 'yeni' | null>(null);
  const l = useQuery({ queryKey: anahtarlar.sablonlar, queryFn: () => api.get<SablonListesiCevabi>('/projeler/sablonlar/liste'), enabled: yazabilir });
  const sutunlar: Sutun<Sablon>[] = [
    { anahtar: 'ad', baslik: 'Şablon', hucre: (s) => s.ad },
    { anahtar: 'gorev', baslik: 'Proje başına', hizala: 'sag', mono: true, hucre: (s) => s.kalemler.filter((k) => k.hazirlikMaddesi === null).length },
    { anahtar: 'hazirlik', baslik: 'Emir ya da operasyon başına', hizala: 'sag', mono: true, hucre: (s) => s.kalemler.filter((k) => k.hazirlikMaddesi !== null).length },
    { anahtar: 'durum', baslik: 'Durum', hucre: (s) => (
      <span className="tc-prj-bag">
        {s.varsayilan && <Rozet ton="tamam">Varsayılan</Rozet>}
        {!s.etkin && <Rozet ton="pasif">Kapalı</Rozet>}
        <span className="tc-prj-soluk">Sürüm {s.surum}</span>
      </span>
    ), csv: (s) => (s.varsayilan ? 'Varsayılan' : s.etkin ? 'Etkin' : 'Kapalı') },
    kayitIziSutunu((s) => s.iz),
  ];
  return (
    <Kart
      baslik="Görev şablonları"
      simge="layers"
      sag={<Dugme tur="birincil" simge="plus" onClick={() => { formYaz('yeni'); }}>Şablon ekle</Dugme>}
    >
      <div className="tc-prj-icerik">
        {l.isError
          ? <DurumKutusu durum="hata" mesaj={hataIletisi(l.error, 'Şablonlar alınamadı')} yenile={() => { void l.refetch(); }} />
          : (
            <Tablo
              etiket="Görev şablonları"
              sutunlar={sutunlar}
              satirlar={l.data?.sablonlar ?? []}
              satirAnahtari={(s) => s.id}
              satirSec={(s) => { formYaz(s); }}
              yukleniyor={l.isPending}
              bosMesaj="Henüz görev şablonu yok"
            />
          )}
        <p className="tc-prj-soluk">
          Varsayılan şablon Görevleri dağıt ekranında önce seçili gelir. Şablon değişince açık projelerin görevleri değişmez. Emir ya da
          operasyon başına açılan görev aşağıdaki matris sütunlarından birine bağlıdır.
        </p>
      </div>
      {form !== null && <SablonFormu sablon={form === 'yeni' ? null : form} apqpSatirlari={l.data?.apqpSatirlari ?? []} kapat={() => { formYaz(null); }} />}
    </Kart>
  );
}

// Kalem formda yerel anahtarla tutulur: sıra değişince "önceki görev" bağı anahtardan yeniden sıra numarasına çevrilir.
interface KalemTaslagi {
  anahtar: number; ad: string; aciklama: string; asama: string; dayanak: SablonDayanagi; gun: string; sureGun: string;
  yapan: RolKisi; kontrol: RolKisi; yedek: string; onceki: number | null; hazirlik: string; kosul: KontrolKosulu;
  // 4205 D2: APQP takip satırı (teslimat anahtarı); boş: bağsız. Hazırlık maddesiyle birlikte seçilmez.
  apqp: string;
  // 3458 dilim 2: yapılacaklar her satırda bir adım; görev dağıtılınca adımlarıyla ve kanıt kuralıyla açılır.
  adimlar: string; kanitZorunlu: boolean;
  // 4141: kabul süresi (gün), metin; boş süre yok demektir.
  kabulGun: string;
  // 3611-1: boş = hepsi.
  emirTurleri: readonly string[]; operasyonTipleri: readonly number[];
  adlar: { yapan: RolKisiAdlari; kontrol: RolKisiAdlari; yedek: string | null };
}

const BOS_ADLAR: RolKisiAdlari = { rol: null, kisi: null };

function taslaklar(sablon: Sablon | null, yeniAnahtar: () => number): KalemTaslagi[] {
  const kalemler = sablon?.kalemler ?? [];
  const anahtarlar = kalemler.map(() => yeniAnahtar());
  return kalemler.map((k, i) => ({
    anahtar: anahtarlar[i] ?? 0, ad: k.ad, aciklama: k.aciklama ?? '', asama: k.asama ?? '', dayanak: k.dayanak, gun: String(k.gun), sureGun: String(k.sureGun),
    yapan: rolKisiDegeri(k.yapanKisiId, k.yapanRolId),
    kontrol: rolKisiDegeri(k.kontrolKisiId, k.kontrolRolId),
    yedek: atamaDegeri({ kisiId: k.yedekKontrolKisiId, rolId: k.yedekKontrolRolId }),
    onceki: k.oncekiSira === null ? null : anahtarlar[k.oncekiSira] ?? null,
    hazirlik: k.hazirlikMaddesi ?? '', apqp: k.apqpTeslimat ?? '', kosul: k.kontrolKosulu, adimlar: k.adimlar.join('\n'), kanitZorunlu: k.kanitZorunlu, kabulGun: k.kabulGun === null ? '' : String(k.kabulGun),
    emirTurleri: k.emirTurleri, operasyonTipleri: k.operasyonTipleri,
    adlar: {
      yapan: { rol: k.yapanRolAd, kisi: k.yapanKisiAd }, kontrol: { rol: k.kontrolRolAd, kisi: k.kontrolKisiAd },
      yedek: atamaMetni(k.yedekKontrolKisiAd, k.yedekKontrolRolAd),
    },
  }));
}

// Sözleşmedeki SABLON_ADIM_EN_COK ile aynı; istemci paylaşılanı yalnız tip olarak ithal eder, sunucu yine denetler.
const ADIM_EN_COK = 50;
const adimSatirlari = (metin: string): string[] => metin.split('\n').map((x) => x.trim()).filter((x) => x !== '');

function govdeKalemi(k: KalemTaslagi, sira: Map<number, number>, emirDuzeyi: boolean): SablonKalemiGovdesi {
  const y = rolKisiCoz(k.yapan);
  const c = rolKisiCoz(k.kontrol);
  const yd = rolKisiBos(k.kontrol) ? atamaCoz('') : atamaCoz(k.yedek);
  return {
    ad: k.ad.trim(), aciklama: bosIseNull(k.aciklama), asama: bosIseNull(k.asama), dayanak: k.dayanak, gun: Number(k.gun), sureGun: Number(k.sureGun),
    yapanKisiId: y.kisiId, yapanRolId: y.rolId, kontrolKisiId: c.kisiId, kontrolRolId: c.rolId, yedekKontrolKisiId: yd.kisiId, yedekKontrolRolId: yd.rolId,
    oncekiSira: k.onceki === null ? null : sira.get(k.onceki) ?? null,
    hazirlikMaddesi: k.hazirlik === '' ? null : k.hazirlik as SablonKalemiGovdesi['hazirlikMaddesi'],
    apqpTeslimat: k.hazirlik !== '' || k.apqp === '' ? null : k.apqp,
    kontrolKosulu: k.kosul, adimlar: adimSatirlari(k.adimlar), kanitZorunlu: k.kanitZorunlu, kabulGun: kabulGunCoz(k.yapan, k.kabulGun),
    // Madde seçilmemişse (proje başına görev) süzgeç anlamsızdır; boş gider.
    emirTurleri: k.hazirlik === '' ? [] : k.emirTurleri as SablonKalemiGovdesi['emirTurleri'],
    // Emir düzeyindeki maddede operasyon seçimi görünmez; gizli kalan seçim kaydedilmez.
    operasyonTipleri: k.hazirlik === '' || emirDuzeyi ? [] : [...k.operasyonTipleri],
  };
}

function SablonFormu({ sablon, apqpSatirlari, kapat }: { sablon: Sablon | null; apqpSatirlari: SablonListesiCevabi['apqpSatirlari']; kapat: () => void }) {
  const kimlik = useId();
  const istemci = useQueryClient();
  const istek = useIstekKimligi();
  const sayac = useRef(0);
  const yeniAnahtar = () => (sayac.current += 1);
  const [ad, adYaz] = useState(sablon?.ad ?? '');
  const [varsayilan, varsayilanYaz] = useState(sablon?.varsayilan ?? false);
  const [etkin, etkinYaz] = useState(sablon?.etkin ?? true);
  const [kalemler, kalemlerYaz] = useState<KalemTaslagi[]>(() => taslaklar(sablon, yeniAnahtar));
  const [hata, hataYaz] = useState<string | null>(null);
  const atamalar = useAtamaSecenekleri();
  const rolKisi = useRolKisiSecenekleri();
  const hazirlikSecenekleri = useHazirlikSecenekleri(kalemler.map((k) => k.hazirlik));
  // Uzun şablonda görev blokları katlanır; yeni eklenen açık gelir, var olan ve örnekten gelen kapalı.
  const [aciklar, acikYaz] = useState<ReadonlySet<number>>(new Set());
  const katla = (anahtar: number) => { acikYaz((a) => { const y = new Set(a); if (!y.delete(anahtar)) y.add(anahtar); return y; }); };

  const komut = useMutation({
    mutationFn: (govde: SablonEkleGovdesi) => (sablon === null
      ? api.post<SablonListesiCevabi>('/projeler/sablonlar', govde, { istekKimligi: istek.al() })
      : api.post<SablonListesiCevabi>(`/projeler/sablonlar/${sablon.id}/guncelle`, { ...govde, surum: sablon.surum } satisfies SablonGuncelleGovdesi)),
    onSuccess: async (cevap) => {
      istemci.setQueryData(anahtarlar.sablonlar, cevap);
      await istemci.invalidateQueries({ queryKey: anahtarlar.sablonSecenekleri });
      kapat();
    },
    onError: istek.hataSonrasi,
  });

  const degistir = (anahtar: number, d: Partial<KalemTaslagi>) => { kalemlerYaz((l) => l.map((k) => (k.anahtar === anahtar ? { ...k, ...d } : k))); };
  const tasi = (i: number, yon: -1 | 1) => {
    kalemlerYaz((l) => {
      const j = i + yon;
      const a = l[i];
      const b = l[j];
      if (a === undefined || b === undefined) return l;
      const yeni = [...l];
      yeni[i] = b;
      yeni[j] = a;
      return yeni;
    });
  };
  const kaldir = (anahtar: number) => {
    kalemlerYaz((l) => l.filter((k) => k.anahtar !== anahtar).map((k) => (k.onceki === anahtar ? { ...k, onceki: null } : k)));
  };
  const ekle = () => {
    const anahtar = yeniAnahtar();
    acikYaz((a) => new Set(a).add(anahtar));
    kalemlerYaz((l) => [...l, {
      anahtar, ad: '', aciklama: '', asama: '', dayanak: 'baslangic', gun: '0', sureGun: '1', yapan: BOS_ROL_KISI, kontrol: BOS_ROL_KISI, yedek: '',
      onceki: null, hazirlik: '', apqp: '', kosul: 'her-zaman', adimlar: '', kanitZorunlu: false, kabulGun: '', emirTurleri: [], operasyonTipleri: [], adlar: { yapan: BOS_ADLAR, kontrol: BOS_ADLAR, yedek: null },
    }]);
  };
  // Örnek yalnız boş yeni şablonu doldurur; açık olmayan madde proje başına satıra döner.
  const maddeSorgusu = useHazirlikMaddeleri();
  const maddeListesi = maddeSorgusu.data?.maddeler;
  // Yeni sütun şablon formundan da açılır (3494-1 a); sütun yazma yetkisi yoksa düğme görünmez, sunucu da reddeder.
  const [yeniSutun, yeniSutunYaz] = useState<KalemTaslagi | null>(null);
  // Özet: kişi varsa kişinin adı, yoksa "Rol: <ad>"; ikisi de boşsa "Yapan yok".
  const yapanAdi = (k: KalemTaslagi): string | null => {
    if (rolKisiBos(k.yapan)) return null;
    const kisi = k.yapan.kisi === '' ? null : rolKisi.kisiler.find((x) => String(x.id) === k.yapan.kisi)?.ad ?? k.adlar.yapan.kisi;
    const rol = k.yapan.rol === '' ? null : rolKisi.roller.find((x) => String(x.id) === k.yapan.rol)?.ad ?? k.adlar.yapan.rol;
    return atamaMetni(kisi, rol);
  };
  const siklikIpucu = (k: KalemTaslagi): string => {
    const m = maddeListesi?.find((x) => x.kod === k.hazirlik);
    if (k.hazirlik === '') return 'Projeyle bir kez açılır.';
    return `${m?.ad ?? k.hazirlik}: ${m?.isEmriDuzeyi === true ? 'her operasyon' : 'her üretim emri'} için ayrı görev açılır.`;
  };
  const tipAdlari = new Map((useOperasyonTipleri().data?.operasyonTipleri ?? []).map((t) => [t.id, t.ad]));
  const maddeIsEmriDuzeyi = (kod: string): boolean => maddeListesi?.find((x) => x.kod === kod)?.isEmriDuzeyi === true;
  const acikMaddeler = new Set((maddeListesi ?? []).filter((m) => m.acik).map((m) => m.kod));
  const ornekleDoldur = (satirlar: readonly OrnekSatir[], ornekAdi: string) => {
    const anahtarlar = satirlar.map(() => yeniAnahtar());
    if (ad.trim() === '') adYaz(ornekAdi);
    kalemlerYaz(satirlar.map((o, i) => ({
      anahtar: anahtarlar[i] ?? 0, ad: o.ad, aciklama: '', asama: o.asama, dayanak: o.dayanak, gun: String(o.gun), sureGun: String(o.sureGun),
      yapan: BOS_ROL_KISI, kontrol: BOS_ROL_KISI, yedek: '', onceki: o.onceki === null ? null : anahtarlar[o.onceki] ?? null,
      hazirlik: o.madde !== null && acikMaddeler.has(o.madde) ? o.madde : '', apqp: '', kosul: 'her-zaman', adimlar: o.adimlar.join('\n'),
      kanitZorunlu: o.kanitZorunlu, kabulGun: '', emirTurleri: [], operasyonTipleri: [], adlar: { yapan: BOS_ADLAR, kontrol: BOS_ADLAR, yedek: null },
    })));
  };
  const ilet = (o: FormEvent) => {
    o.preventDefault();
    const sira = new Map(kalemler.map((k, i) => [k.anahtar, i]));
    const geri = kalemler.findIndex((k, i) => k.onceki !== null && (sira.get(k.onceki) ?? i) >= i);
    if (geri >= 0) { hataYaz(`${geri + 1}. görev: önceki görev listede bu görevden önce olmalı.`); return; }
    const kabulHatali = kalemler.findIndex((k) => kabulGunHatasi(k.kabulGun) !== undefined && kabulGunCoz(k.yapan, '1') !== null);
    if (kabulHatali >= 0) { hataYaz(`${kabulHatali + 1}. görev: kabul süresi 1 ile 30 gün arasında olmalı.`); return; }
    hataYaz(null);
    komut.mutate({ ad: ad.trim(), varsayilan, etkin: varsayilan || etkin, kalemler: kalemler.map((k) => govdeKalemi(k, sira, maddeListesi?.find((m) => m.kod === k.hazirlik)?.isEmriDuzeyi === false)) });
  };

  return (
    <Pencere
      acik
      kapat={kapat}
      tur="yan"
      genis
      baslik={sablon === null ? 'Yeni görev şablonu' : `Şablon: ${sablon.ad}`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.isPending}>Vazgeç</Dugme>
          <Dugme tur="birincil" type="submit" form={kimlik} yukleniyor={komut.isPending}>Kaydet</Dugme>
        </>
      )}
    >
      <form id={kimlik} className="tc-form" onSubmit={ilet} noValidate>
        <div className="tc-form-tam">
          <Girdi etiket="Şablon adı" required value={ad} maxLength={120} onChange={(e) => { adYaz(e.target.value); }} />
        </div>
        <IsaretKutusu
          etiket="Varsayılan: Görevleri dağıt ekranında önce seçili gelir" checked={varsayilan}
          onChange={(e) => { varsayilanYaz(e.target.checked); }}
        />
        <IsaretKutusu etiket="Etkin (seçilebilir)" checked={varsayilan || etkin} disabled={varsayilan} onChange={(e) => { etkinYaz(e.target.checked); }} />
        {sablon === null && kalemler.length === 0 && (
          <div className="tc-form-tam tc-prj-dagit-serit" role="note">
            <span>
              Boş başlamak yerine bir örnekle başlayabilirsin: talaşlı imalat hazırlığı ({String(ORNEK_SABLON.length)} görev) ya da müşteri projesi için
              APQP ({String(APQP_SABLONU.length)} görev, 5 faz ve kapıları). Yapan ve kontrol edeni sen seçersin.
            </span>
            <span className="tc-prj-dagit-projeler">
              <Dugme simge="layers" disabled={maddeListesi === undefined} onClick={() => { ornekleDoldur(ORNEK_SABLON, ORNEK_SABLON_ADI); }}>Örnekle başla</Dugme>
              <Dugme simge="layers" disabled={maddeListesi === undefined} onClick={() => { ornekleDoldur(APQP_SABLONU, APQP_SABLON_ADI); }}>APQP örneğiyle başla</Dugme>
            </span>
          </div>
        )}
        {kalemler.map((k, i) => (
          <fieldset key={k.anahtar} className="tc-form-tam tc-prj-kalem">
            <legend>{`${String(i + 1)}. ${k.ad.trim() || 'Adsız görev'}`}</legend>
            <div className="tc-prj-bag">
              <Rozet ton={k.hazirlik === '' ? 'pasif' : 'bilgi'}>{SIKLIK_METNI[siklik(k.hazirlik, maddeListesi)]}</Rozet>
              {k.hazirlik !== '' && suzgecOzeti(k, tipAdlari, maddeIsEmriDuzeyi(k.hazirlik)).map((o) => <Rozet key={o} ton="bilgi">{o}</Rozet>)}
              {yapanAdi(k) === null ? <Rozet ton="uyari">Yapan yok</Rozet> : <span className="tc-prj-soluk">{yapanAdi(k)}</span>}
              {adimSatirlari(k.adimlar).length > 0 && <span className="tc-prj-soluk">{`${String(adimSatirlari(k.adimlar).length)} adım`}</span>}
              <Dugme simge={aciklar.has(k.anahtar) ? 'up' : 'edit'} aria-expanded={aciklar.has(k.anahtar)} onClick={() => { katla(k.anahtar); }}>
                {aciklar.has(k.anahtar) ? 'Kapat' : 'Düzenle'}
              </Dugme>
            </div>
            {aciklar.has(k.anahtar) && (<div className="tc-form">
              <Girdi etiket="Görev adı" required value={k.ad} maxLength={200} onChange={(e) => { degistir(k.anahtar, { ad: e.target.value }); }} />
              <Girdi etiket="Aşama" value={k.asama} maxLength={80} onChange={(e) => { degistir(k.anahtar, { asama: e.target.value }); }} />
              <Secim
                etiket="Başlangıç" value={k.dayanak} secenekler={DAYANAK_SECENEKLERI}
                onChange={(e) => { degistir(k.anahtar, { dayanak: e.target.value as SablonDayanagi }); }}
              />
              <Girdi
                etiket="Gün farkı" type="number" inputMode="numeric" min={-365} max={365} step={1} value={k.gun}
                ipucu={`Örnek: ${baslangicMetni({ dayanak: k.dayanak, gun: Number(k.gun) || 0 })}`}
                onChange={(e) => { degistir(k.anahtar, { gun: e.target.value }); }}
              />
              <Girdi
                etiket="Süre (gün)" type="number" inputMode="numeric" min={1} max={365} step={1} value={k.sureGun}
                onChange={(e) => { degistir(k.anahtar, { sureGun: e.target.value }); }}
              />
              <div className="tc-prj-alan-dugmeli">
                <Secim
                  etiket="Kaç kez açılsın (matris sütunu)" value={k.hazirlik} bosSecenek={SIKLIK_METNI.proje} secenekler={hazirlikSecenekleri} ipucu={siklikIpucu(k)}
                  onChange={(e) => { degistir(k.anahtar, { hazirlik: e.target.value }); }}
                />
                {maddeSorgusu.data?.yazabilir === true && (
                  <Dugme simge="plus" onClick={() => { yeniSutunYaz(k); }}>Yeni sütun</Dugme>
                )}
              </div>
              {k.hazirlik === '' && apqpSatirlari.length > 0 && (
                <Secim
                  etiket="APQP satırı" value={k.apqp} bosSecenek="Bağlı değil"
                  ipucu="Görev bu satırı doldurur: sorumlu, hedef, gerçekleşen ve kanıt görevden okunur."
                  secenekler={apqpSatirlari.map((a) => ({ deger: a.anahtar, baslik: `Faz ${String(a.faz)} · ${a.ad}` }))}
                  onChange={(e) => { degistir(k.anahtar, { apqp: e.target.value }); }}
                />
              )}
              {k.hazirlik !== '' && (
                <SuzgecAlanlari
                  deger={k} isEmriDuzeyi={maddeIsEmriDuzeyi(k.hazirlik)}
                  degisti={(d) => { degistir(k.anahtar, { emirTurleri: d.emirTurleri, operasyonTipleri: d.operasyonTipleri }); }}
                />
              )}
              <RolKisiSecimi
                tur="yapan" deger={k.yapan} adlar={k.adlar.yapan} veri={rolKisi}
                kabul={{ gun: k.kabulGun, degistir: (g) => { degistir(k.anahtar, { kabulGun: g }); } }}
                degistir={(d) => { degistir(k.anahtar, { yapan: d }); }}
              />
              <RolKisiSecimi tur="kontrol" deger={k.kontrol} adlar={k.adlar.kontrol} veri={rolKisi} degistir={(d) => { degistir(k.anahtar, { kontrol: d }); }} />
              {!rolKisiBos(k.kontrol) && (
                <AtamaSecimi
                  etiket="Yedek kontrol eden" deger={k.yedek} ad={k.adlar.yedek} secenekler={atamalar.secenekler} hata={atamalar.hata} bos="Yok"
                  degistir={(d) => { degistir(k.anahtar, { yedek: d }); }}
                />
              )}
              {!rolKisiBos(k.kontrol) && k.hazirlik !== '' && (
                <Secim
                  etiket="Kontrol ne zaman" value={k.kosul} secenekler={KOSUL_SECENEKLERI}
                  onChange={(e) => { degistir(k.anahtar, { kosul: e.target.value as KontrolKosulu }); }}
                />
              )}
              <Secim
                etiket="Önceki görev" value={k.onceki === null ? '' : String(k.onceki)} bosSecenek="Yok"
                secenekler={kalemler.slice(0, i).map((o, j) => ({ deger: String(o.anahtar), baslik: `${j + 1}. ${o.ad || 'Adsız görev'}` }))}
                onChange={(e) => { degistir(k.anahtar, { onceki: e.target.value === '' ? null : Number(e.target.value) }); }}
              />
              <div className="tc-form-tam">
                <CokSatir
                  etiket="Yapılacaklar" rows={Math.min(12, Math.max(3, adimSatirlari(k.adimlar).length + 1))} value={k.adimlar} placeholder="Her satıra bir adım"
                  ipucu={`${String(adimSatirlari(k.adimlar).length)}/${String(ADIM_EN_COK)} adım; ilerleme işaretlenen adımlardan hesaplanır.`}
                  hata={adimSatirlari(k.adimlar).length > ADIM_EN_COK ? `En çok ${String(ADIM_EN_COK)} adım.` : adimSatirlari(k.adimlar).some((x) => x.length > 200) ? 'Bir adım en çok 200 karakter.' : undefined}
                  onChange={(e) => { degistir(k.anahtar, { adimlar: e.target.value }); }}
                />
              </div>
              <IsaretKutusu etiket="Bitirmek için kanıt (fotoğraf ya da PDF) ister" checked={k.kanitZorunlu} onChange={(e) => { degistir(k.anahtar, { kanitZorunlu: e.target.checked }); }} />
            </div>)}
            <div className="tc-prj-gorunum">
              <Dugme simge="up" disabled={i === 0} onClick={() => { tasi(i, -1); }}>Yukarı</Dugme>
              <Dugme simge="down" disabled={i === kalemler.length - 1} onClick={() => { tasi(i, 1); }}>Aşağı</Dugme>
              <Dugme simge="trash" onClick={() => { kaldir(k.anahtar); }}>Kaldır</Dugme>
            </div>
          </fieldset>
        ))}
        <div className="tc-form-tam tc-prj-gorunum">
          <Dugme simge="plus" onClick={ekle}>Görev ekle</Dugme>
        </div>
        {yeniSutun !== null && (
          <MaddeFormu
            madde={null} sonraki={sonrakiSira(maddeListesi ?? [])} onAd={yeniSutun.ad.trim()}
            eklendi={(kod) => { degistir(yeniSutun.anahtar, { hazirlik: kod }); }}
            kapat={() => { yeniSutunYaz(null); }}
          />
        )}
        {(hata !== null || komut.isError) && (
          <p className="tc-form-tam tc-prj-hata" role="alert">{hata ?? hataIletisi(komut.error, 'Şablon kaydedilemedi')}</p>
        )}
      </form>
    </Pencere>
  );
}
