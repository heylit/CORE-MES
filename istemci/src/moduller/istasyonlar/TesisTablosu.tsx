import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { SurumluIsMerkezi, SurumluIstasyon, SurumluMakine, TesisSablonuSonucu } from '#paylasilan/sozlesme/istasyonlar.ts';
import { Dugme, kisaParca, Secim, useBildirim, type TabloGrubu } from '../../ortak/arayuz/index.ts';
import type { TopluEylem } from '../../ortak/arayuz/Tablo.tsx';
import { AranabilirSecim } from './AranabilirSecim.tsx';
import { haritaAdresi } from './bagliSayfa.tsx';
import { IstasyonCokluEkle, MakineCokluEkle } from './CokluEkle.tsx';
import { MAKINE_DURUM_SECENEKLERI } from './etiketler.ts';
import { useExcelGirisi } from './ExcelGirisi.tsx';
import { IsMerkeziFormu } from './IsMerkeziFormu.tsx';
import { IstasyonFormu } from './IstasyonFormu.tsx';
import { useKapatmaOnayi } from './KapatmaOnayi.tsx';
import { MakineEklePenceresi } from './MakineEklePenceresi.tsx';
import { MakineFormu } from './MakineFormu.tsx';
import { ModulTablosu } from './ModulTablosu.tsx';
import { istasyonSecenekleri, saatMetni, yeniKod } from './tesis.ts';
import type { TesisYetkisi } from './tesisHucreleri.ts';
import { IstasyonKadrosu, TesisAciklamalari, TesisOzeti } from './TesisOzeti.tsx';
import {
  istasyonBasligi, merkezBasligi, suzgecSayisi, TESIS_SUZGECLERI, tesisSatirlari, tesisSuzgeci, type IstasyonSatiri, type MakineSatiri, type TesisSatiri,
} from './tesisSatirlari.ts';
import { agacSutunlari, MAKINE_SUTUNLARI } from './tesisSutunlari.tsx';
import { useTopluYaz, type TesisVerisi, type TesisYaz } from './tesisVerisi.ts';
import { TopluPencere } from './TopluPencere.tsx';
import { useTesisHucreleri } from './useTesisHucreleri.ts';

type Acik =
  | { tur: 'merkez'; kayit: SurumluIsMerkezi | null }
  | { tur: 'istasyon'; kayit: SurumluIstasyon | null; merkez?: SurumluIsMerkezi | undefined }
  | { tur: 'makine'; kayit: SurumluMakine }
  | { tur: 'yeni-makine' | 'coklu-makine'; istasyon: SurumluIstasyon | undefined }
  | { tur: 'coklu-istasyon'; merkezId: number | null };
type Toplu = { tur: 'istasyon-tasi'; satirlar: readonly IstasyonSatiri[] } | { tur: 'makine-tasi' | 'makine-durum'; satirlar: readonly MakineSatiri[] };

// EM-6 (kart 1842): istasyon etiketi Etiket Merkezi'nden basılır; kullanımdaki istasyonlar adresle gider. Stok konumu açılmamış
// istasyon orada "bulunamadı" sayılır ve basılmaz.
const ETIKET_SINIRI = 200;
const ISTASYONSUZ = 'yok';

const anahtari = (r: TesisSatiri) => r.k;
const istasyonlari = (l: readonly TesisSatiri[]): IstasyonSatiri[] => l.filter((r) => r.tur === 'istasyon');
const makineleri = (l: readonly TesisSatiri[]): MakineSatiri[] => l.filter((r): r is MakineSatiri => r.tur === 'makine');
const secilmez = (r: TesisSatiri): string | null => (r.tur === 'alt' ? 'Makineleri birlikte işlemek için "Makineler" süzgecini seçin.'
  : r.tur === 'bos' ? 'Bu iş merkezinde seçilecek istasyon yok.' : null);
const altlari = (r: TesisSatiri) => (r.altlar.length === 0 ? null : r.altlar);
const altMetni = (r: TesisSatiri) => (r.tur === 'alt' ? [r.makine.kod, r.makine.ad, r.makine.tur, r.makine.markaModel, r.makine.seriNo].filter(Boolean).join(' ') : '');
const kadro = (r: TesisSatiri): ReactNode => (r.tur === 'istasyon' && (r.kisiler?.length ?? 0) + (r.ekipler?.length ?? 0) > 0 ? <IstasyonKadrosu r={r} /> : null);
const ortak = <T,>(l: readonly T[]): T | undefined => (new Set(l).size === 1 ? l[0] : undefined);

// 2166-1 a: sonuç iletisi açılan ve atlananı sayar; atlanan kayıt değişmemiştir.
const sablonIletisi = (c: TesisSablonuSonucu): string => {
  const acilan = c.acilanMerkezler.length + c.acilanIstasyonlar.length;
  if (acilan === 0) return 'Şablondaki bütün kayıtlar zaten var; değişiklik yapılmadı.';
  const atlanan = c.atlananlar.length === 0 ? '' : ` ${String(c.atlananlar.length)} kayıt zaten vardı ya da pasif merkezdeydi, dokunulmadı.`;
  return `${String(c.acilanMerkezler.length)} iş merkezi ve ${String(c.acilanIstasyonlar.length)} istasyon açıldı.${atlanan}`;
};

// İş merkezi, istasyon ve makine tek tabloda (5359 b): merkez grup başlığı, istasyon satır, makine satırın altındaki satırdır. Makine
// süzgeçlerinde satır makinenin kendisidir; hücreler, yeni kayıt ve toplu işlem de ona göre değişir. Her düğme kendi eylemine bağlıdır (3165 a).
export function TesisTablosu({ v, y, yetki, sablonYazabilir, islemler }: {
  v: TesisVerisi; y: TesisYaz; yetki: TesisYetkisi; sablonYazabilir: boolean; islemler: readonly string[];
}) {
  const git = useNavigate();
  const { bildir } = useBildirim();
  const [adres, adresYaz] = useSearchParams();
  const suzgec = tesisSuzgeci(adres.get('suzgec'));
  const makinede = suzgec.makine;
  const [hedefIstasyon, hedefMakine] = [adres.get('istasyon'), adres.get('makine')];
  const [acik, acikYaz] = useState<Acik | null>(null);
  const [toplu, topluYaz] = useState<Toplu | null>(null);
  const [deger, degerYaz] = useState('');
  const [gruplu, grupluYaz] = useState(true);
  const [tutulan, tutulanYaz] = useState<ReadonlySet<string>>(new Set());
  const [sablonSonucu, sablonSonucuYaz] = useState<string | null>(null);
  const kapatma = useKapatmaOnayi();
  const t = useTopluYaz();
  const excel = useExcelGirisi({ tur: 'tesis', v });

  const satirlar = useMemo(() => tesisSatirlari(v), [v]);
  const haritaVar = islemler.includes('sayfa.atolye');
  const agac = useMemo(() => agacSutunlari({ islemler, haritaVar, istasyonYazar: yetki.istasyon }), [islemler, haritaVar, yetki.istasyon]);
  const merkezler = useMemo(() => new Map(v.merkezler.map((m) => [merkezBasligi(m), m])), [v.merkezler]);
  const { duzenle, iletiler } = useTesisHucreleri({ v, y, satirlar, yetki, makinede, kapatma });
  const durumlarOkundu = v.durumlar != null;
  const [ilk, ...oteki] = TESIS_SUZGECLERI;
  const cip = (s: typeof ilk) => ({ ...s, sayi: suzgecSayisi(s, satirlar, durumlarOkundu) });

  const ac = (a: Acik) => { t.temizle(); acikYaz(a); };
  const kapat = () => { t.temizle(); acikYaz(null); };
  const topluAc = (x: Toplu) => { t.temizle(); degerYaz(''); topluYaz(x); };
  const topluKapat = () => { t.temizle(); topluYaz(null); };
  // Yol, işlemin türüne göre burada sabitlenir: istek yoldayken süzgeç değişse de komut ve cevabı kendi kayıtlarınındır.
  const istasyonaGonder = (komut: 'toplu-tasi' | 'toplu-aktiflik', l: readonly IstasyonSatiri[], govde: Record<string, unknown>) => {
    t.gonder({ yol: `/istasyonlar/${komut}`, govde: { ...govde, kayitlar: l.map((r) => ({ id: r.istasyon.id, surum: r.istasyon.surum })) }, tamam: () => { topluYaz(null); } });
  };
  const makineyeGonder = (komut: 'toplu-tasi' | 'toplu-aktiflik' | 'toplu-durum', l: readonly MakineSatiri[], govde: Record<string, unknown>) => {
    const surum = (r: MakineSatiri) => (komut === 'toplu-durum' ? r.durum?.surum ?? 0 : r.makine.surum);
    t.gonder({ yol: `/makineler/${komut}`, govde: { ...govde, kayitlar: l.map((r) => ({ id: r.makine.id, surum: surum(r) })) }, tamam: () => { topluYaz(null); } });
  };
  const yerindeTut = (l: readonly TesisSatiri[]) => { tutulanYaz((o) => new Set([...o, ...l.map(anahtari)])); };

  const istasyonEylemleri: TopluEylem<TesisSatiri>[] = [
    { anahtar: 'tasi', baslik: 'İş merkezine taşı', simge: 'layers', yap: (l) => { topluAc({ tur: 'istasyon-tasi', satirlar: istasyonlari(l) }); } },
    { anahtar: 'pasif', baslik: 'Pasife al', simge: 'pause', yap: (l) => {
      const aktifler = istasyonlari(l).filter((r) => r.aktif);
      if (aktifler.length === 0) { bildir('bilgi', 'Seçilen istasyonlar zaten pasif.'); return; }
      kapatma.iste(aktifler.map((r) => r.istasyon), () => { yerindeTut(aktifler); istasyonaGonder('toplu-aktiflik', aktifler, { aktif: false }); });
    } },
    { anahtar: 'aktif', baslik: 'Aktif yap', simge: 'check', yap: (l) => { yerindeTut(l); istasyonaGonder('toplu-aktiflik', istasyonlari(l), { aktif: true }); } },
  ];
  const makineEylemleri: TopluEylem<TesisSatiri>[] = [
    { anahtar: 'tasi', baslik: 'İstasyona taşı', simge: 'route', yap: (l) => { topluAc({ tur: 'makine-tasi', satirlar: makineleri(l) }); } },
    ...(durumlarOkundu ? [{ anahtar: 'durum', baslik: 'Durum ver', simge: 'cpu' as const, yap: (l: readonly TesisSatiri[]) => { topluAc({ tur: 'makine-durum', satirlar: makineleri(l) }); } }] : []),
    { anahtar: 'pasif', baslik: 'Pasife al', simge: 'pause', yap: (l) => { yerindeTut(l); makineyeGonder('toplu-aktiflik', makineleri(l), { aktif: false }); } },
    { anahtar: 'aktif', baslik: 'Aktif yap', simge: 'check', yap: (l) => { yerindeTut(l); makineyeGonder('toplu-aktiflik', makineleri(l), { aktif: true }); } },
  ];

  const kisiSayisi = (merkezId: number): number | null => (v.istasyonKisileri == null || v.makineKisileri == null ? null
    : new Set(satirlar.flatMap((r) => (r.tur === 'istasyon' && r.merkezId === merkezId ? r.kisiler ?? [] : [])).filter((k) => !k.baslayacak).map((k) => k.kisiId)).size);
  const adet = (yol: readonly string[]) => {
    const n = satirlar.filter((r) => r.tur !== 'bos' && (suzgec.uyar(r) || tutulan.has(r.k)) && r.grup === yol[0]
      && (yol.length < 2 || (r.tur === 'makine' && r.istasyon !== null && istasyonBasligi(r.istasyon) === yol[1]))).length;
    return `${String(n)} ${makinede || !merkezler.has(yol[0] ?? '') ? 'makine' : 'istasyon'}`;
  };
  const merkezBilgisi = (m: SurumluIsMerkezi): string => {
    const hafta = v.takvim?.isMerkezleri.find((x) => x.id === m.id)?.haftalikDakika;
    const kisi = kisiSayisi(m.id);
    return [v.takvim === null ? 'vardiya alınamadı' : hafta === undefined ? null : `${saatMetni(hafta)} sa/hafta`, kisi === null ? 'kişi sayısı alınamadı' : `${String(kisi)} kişi`]
      .filter((x) => x !== null).join(' · ');
  };
  const grup: TabloGrubu<TesisSatiri> = {
    yol: (r) => (r.tur === 'makine' && r.istasyon !== null ? [r.grup, istasyonBasligi(r.istasyon)] : [r.grup]),
    baslik: (yol) => {
      const m = yol.length === 1 ? merkezler.get(yol[0] ?? '') : undefined;
      return <span title={m?.aciklama ?? undefined}>{yol.at(-1)}{m?.aktif === false && ' (pasif)'}<small className="tc-ist-grup-bilgi"> · {m && `${merkezBilgisi(m)} · `}{adet(yol)}</small></span>;
    },
    on: (yol, l) => {
      const m = merkezler.get(yol[0] ?? '');
      const ilkSatir = l[0];
      const istasyon = yol.length === 2 && ilkSatir?.tur === 'makine' ? ilkSatir.istasyon : null;
      if (istasyon ? !yetki.istasyon : !m || !yetki.merkez || yol.length === 2) return null;
      const ad = istasyon ? `${istasyon.kod} istasyonunu düzenle` : `${m?.kod ?? ''} iş merkezini düzenle`;
      return (
        <Dugme simge="edit" className="tc-ist-grup-duzenle" aria-label={ad} title={ad}
          onClick={() => { if (istasyon) ac({ tur: 'istasyon', kayit: istasyon }); else if (m) ac({ tur: 'merkez', kayit: m }); }} />
      );
    },
  };

  const satirSec = (r: TesisSatiri) => {
    if (r.tur === 'istasyon' && yetki.istasyon) ac({ tur: 'istasyon', kayit: r.istasyon });
    else if ((r.tur === 'alt' || r.tur === 'makine') && yetki.makine) ac({ tur: 'makine', kayit: r.makine });
    else if (r.tur === 'bos' && r.aktif && yetki.istasyon) ac({ tur: 'istasyon', kayit: null, merkez: v.merkezler.find((m) => m.id === r.merkezId) });
    else if (r.tur !== 'bos') bildir('bilgi', r.tur === 'istasyon' ? 'İstasyon düzenleme yetkiniz yok.' : 'Makine düzenleme yetkiniz yok.');
  };
  // Ekranda tek iş merkezi ya da tek istasyon kaldıysa yeni kayıt oraya açılır.
  const gorunenMerkez = (l: readonly TesisSatiri[]) => v.merkezler.find((m) => m.aktif && m.id === ortak(l.map((r) => r.merkezId)));
  const gorunenIstasyon = (l: readonly TesisSatiri[]) => ortak(l.map((r) => (r.tur === 'bos' ? null : r.istasyon))) ?? undefined;

  const etiketler = v.istasyonlar.filter((i) => i.aktif).slice(0, ETIKET_SINIRI);
  const secenek = (var_: boolean, anahtar: string, baslik: string, simge: 'plus' | 'layers' | 'grid' | 'printer', sec: () => void) => (var_ ? [{ anahtar, baslik, simge, sec }] : []);
  const sablonuUygula = () => {
    sablonSonucuYaz(null);
    y.gonder({ yol: '/tesis-sablonu/uygula', satir: 'sablon' }, { onSuccess: (c) => { sablonSonucuYaz(sablonIletisi(c as TesisSablonuSonucu)); } });
  };
  const pencereAcik = acik !== null || toplu !== null;
  const topluRet = t.ret !== null && !pencereAcik ? [{ anahtar: 'toplu', metin: `${t.ret.ileti} Hiçbir kayıt değişmedi.`, kapat: t.temizle }] : [];

  return (
    <>
      <TesisOzeti v={v} />
      <ModulTablosu<TesisSatiri>
        key={makinede ? 'makine' : 'agac'} ad="Tesis" anahtar={makinede ? 'istasyonlar-tesis-makine' : 'istasyonlar-tesis'} satirlar={satirlar}
        sutunlar={makinede ? MAKINE_SUTUNLARI : agac} satirAnahtari={anahtari} yerTutucu="İstasyon, makine, sorumlu, seri no"
        cipler={[cip(ilk), ...oteki.map(cip)]} cip={suzgec.deger} tutulan={tutulan} tutulaniBirak={() => { tutulanYaz(new Set()); }}
        cipDegistir={(d) => { adresYaz((p) => { p.delete('istasyon'); p.delete('makine'); if (d === '') p.delete('suzgec'); else p.set('suzgec', d); return p; }, { replace: true }); }}
        hedef={hedefIstasyon !== null ? `ist:${hedefIstasyon}` : hedefMakine !== null ? `mak:${hedefMakine}` : undefined} grup={gruplu ? grup : undefined}
        {...(makinede ? {} : { altSatirlar: altlari, altMetni, ayrinti: kadro })}
        iletiler={[...topluRet, ...iletiler]} secilmez={secilmez}
        eylemler={makinede ? (yetki.makine ? makineEylemleri : []) : yetki.istasyon ? istasyonEylemleri : []}
        satirSec={yetki.istasyon || yetki.makine ? satirSec : undefined}
        yeni={makinede
          ? (yetki.makine ? { metin: 'Makine', ac: (l) => { ac({ tur: 'yeni-makine', istasyon: gorunenIstasyon(l) }); } } : undefined)
          : yetki.istasyon ? { metin: 'İstasyon', ac: (l) => { ac({ tur: 'istasyon', kayit: null, merkez: gorunenMerkez(l) }); } } : undefined}
        duzenle={(makinede ? yetki.makineDurumu : yetki.istasyon || yetki.makineDurumu) ? duzenle : undefined}
        secenekler={(gorunen) => [
          { anahtar: 'grup', baslik: gruplu ? 'Gruplamayı kaldır' : 'İş merkezine göre grupla', simge: 'layers', sec: () => { grupluYaz(!gruplu); } },
          ...secenek(yetki.merkez, 'merkez', 'Yeni iş merkezi', 'plus', () => { ac({ tur: 'merkez', kayit: null }); }),
          ...secenek(yetki.istasyon && makinede, 'istasyon', 'Yeni istasyon', 'plus', () => { ac({ tur: 'istasyon', kayit: null, merkez: gorunenMerkez(gorunen) }); }),
          ...secenek(yetki.makine && !makinede, 'makine', 'Yeni makine', 'plus', () => { ac({ tur: 'yeni-makine', istasyon: gorunenIstasyon(gorunen) }); }),
          ...secenek(yetki.istasyon, 'coklu-istasyon', 'Çoklu istasyon ekle', 'layers', () => { ac({ tur: 'coklu-istasyon', merkezId: gorunenMerkez(gorunen)?.id ?? null }); }),
          ...secenek(yetki.makine, 'coklu-makine', 'Çoklu makine ekle', 'layers', () => { ac({ tur: 'coklu-makine', istasyon: gorunenIstasyon(gorunen) }); }),
          ...(yetki.istasyon || yetki.merkez || yetki.makine ? [excel.secenek] : []),
          ...secenek(yetki.istasyon && yetki.merkez && sablonYazabilir, 'sablon', 'Hazır şablonu uygula', 'layers', sablonuUygula),
          ...secenek(haritaVar, 'harita', 'Haritada göster', 'grid', () => { void git(haritaAdresi(gorunenIstasyon(gorunen)?.id)); }),
          ...secenek(islemler.includes('sayfa.etiket-merkezi') && etiketler.length > 0, 'etiket', `İstasyon etiketleri (${String(etiketler.length)})`, 'printer',
            () => { void git(`/etiket-merkezi?tur=istasyon&id=${etiketler.map((i) => i.id).join(',')}`); }),
        ]}
        bosMesaj={`İş merkezi yok.${yetki.merkez ? ' Tablo seçeneklerinden "Yeni iş merkezi" ile ekleyin ya da hazır şablonu uygulayın.' : ''}`}
        kisa={(r, s) => (r.tur === 'bos' ? { baslik: s('ad') } : {
          baslik: s('ad'), rozet: r.tur === 'istasyon' ? s('eksik') : s('calisma'), alt: [s('kod'), s('tur')],
          satirlar: r.tur === 'istasyon' ? [[s('calisma')], [s('sorumlu')]] : makinede && !gruplu ? [[s('istasyon')]] : [],
          // Gruplama açıkken istasyonun adı grup başlığındadır; kayıtta yinelenmez.
          not: r.tur === 'makine' && gruplu ? kisaParca(r.durum?.aciklama, 'not', 'istasyon', 'merkez') : s('not'),
        })}
      />
      {y.hatalar['sablon'] && <p className="tc-ist-hata" role="alert">{y.hatalar['sablon']}</p>}
      {sablonSonucu !== null && <p className="tc-ist-ipucu" role="status">{sablonSonucu}</p>}
      <TesisAciklamalari yazabilir={yetki.istasyon || yetki.makineDurumu} />

      {acik?.tur === 'merkez' && <IsMerkeziFormu key={acik.kayit?.id} kayit={acik.kayit} kodOnerisi={yeniKod('IM', v.merkezler.map((m) => m.kod))} kapat={kapat} />}
      {acik?.tur === 'istasyon' && (
        <IstasyonFormu key={acik.kayit?.id} kayit={acik.kayit} kapat={kapat}
          oneri={acik.merkez && { isMerkeziId: acik.merkez.id, kod: yeniKod(acik.merkez.kod, v.istasyonlar.map((i) => i.kod)) }} />
      )}
      {acik?.tur === 'makine' && <MakineFormu key={acik.kayit.id} kayit={acik.kayit} kapat={kapat} />}
      {acik?.tur === 'yeni-makine' && (
        <MakineEklePenceresi v={v} istasyon={acik.istasyon} mesgul={t.mesgul} ret={t.ret?.ileti ?? null} kapat={kapat}
          kaydet={(govde) => { t.gonder({ yol: '/makineler', govde, tamam: () => { acikYaz(null); } }); }} />
      )}
      {acik?.tur === 'coklu-makine' && (
        <MakineCokluEkle v={v} istasyon={acik.istasyon} mesgul={t.mesgul} ret={t.ret?.ileti ?? null} kapat={kapat}
          kaydet={(govde) => { t.gonder({ yol: '/makineler/coklu-ekle', govde, tamam: () => { acikYaz(null); } }); }} />
      )}
      {acik?.tur === 'coklu-istasyon' && (
        <IstasyonCokluEkle v={v} ilk={acik.merkezId} mesgul={t.mesgul} ret={t.ret?.ileti ?? null} kapat={kapat}
          kaydet={(govde) => { t.gonder({ yol: '/istasyonlar/coklu-ekle', govde, tamam: () => { acikYaz(null); } }); }} />
      )}
      {toplu && (
        <TopluPencere kapat={topluKapat} kapali={deger === ''} mesgul={t.mesgul} ret={t.ret?.ileti ?? null} onay={toplu.tur === 'makine-durum' ? 'Durumu uygula' : 'Taşı'}
          baslik={`${String(toplu.satirlar.length)} ${toplu.tur === 'istasyon-tasi' ? 'istasyonu taşı' : toplu.tur === 'makine-tasi' ? 'makineyi taşı' : 'makineye durum ver'}`}
          uygula={() => {
            if (toplu.tur === 'istasyon-tasi') istasyonaGonder('toplu-tasi', guncel(toplu.satirlar, satirlar), { isMerkeziId: Number(deger) });
            else if (toplu.tur === 'makine-tasi') makineyeGonder('toplu-tasi', guncel(toplu.satirlar, satirlar), { istasyonId: deger === ISTASYONSUZ ? null : Number(deger) });
            else makineyeGonder('toplu-durum', guncel(toplu.satirlar, satirlar), { durum: deger });
          }}>
          <p>{toplu.satirlar.map((r) => (r.tur === 'istasyon' ? r.istasyon.kod : r.makine.kod)).join(', ')}</p>
          {toplu.tur === 'istasyon-tasi' && (
            <AranabilirSecim etiket="Yeni iş merkezi" tur="merkez" deger={deger} yerTutucu="İş merkezi seçin" sec={degerYaz}
              secenekler={v.merkezler.filter((m) => m.aktif).map((m) => ({ deger: String(m.id), baslik: merkezBasligi(m) }))} />
          )}
          {toplu.tur === 'makine-tasi' && (
            <AranabilirSecim etiket="Yeni istasyon" tur="istasyon" deger={deger} yerTutucu="İstasyon seçin" sec={degerYaz}
              secenekler={[{ deger: ISTASYONSUZ, baslik: 'İstasyonsuz bırak' }, ...istasyonSecenekleri(v.merkezler, v.istasyonlar)]} />
          )}
          {toplu.tur === 'makine-durum' && (
            <Secim etiket="Çalışma durumu" bosSecenek="Seçiniz" value={deger} secenekler={MAKINE_DURUM_SECENEKLERI} onChange={(o) => { degerYaz(o.target.value); }} />
          )}
        </TopluPencere>
      )}
      {kapatma.pencere}{excel.pencere}
    </>
  );
}

// Eski sürüm reddinden sonra pencere açık kalır; yeniden denenince satırların güncel sürümü gider.
function guncel<T extends TesisSatiri>(secilen: readonly T[], satirlar: readonly TesisSatiri[]): T[] {
  const yeni = new Map(satirlar.map((r) => [r.k, r]));
  return secilen.flatMap((r) => { const g = yeni.get(r.k); return g === undefined ? [] : [g as T]; });
}
