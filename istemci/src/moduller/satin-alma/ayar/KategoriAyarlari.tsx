import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { KategoriAyari, KategoriAyarlariCevabi, KategoriTuru, KategoriYazimi } from '#paylasilan/sozlesme/satin-alma-kategori.ts';
import type { AlimKalemi } from '#paylasilan/sozlesme/finans.ts';
import {
  Bant, CokSatir, Dugme, DurumKutusu, FormPenceresi, Girdi, IsaretKutusu, Kart, Rozet, Secim, Tablo, useBildirim, useHucreDuzeni,
  type DuzenSutunu, type Sutun,
} from '../../../ortak/arayuz/index.ts';
import { eskiSurumHatasiMi, hataIletisi } from '../../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../../ortak/veri/form.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../../ortak/veri/istek-kimligi.ts';
import { ALIM_KALEMI_ADI } from '../merkez/constants.ts';
import { anahtarlar, cagri, SURE } from '../talep/ortak.ts';
import './kategori-ayarlari.css';

const ANAHTAR = ['satin-alma', 'kategori-ayarlari'] as const;
const KALEMLER = (Object.keys(ALIM_KALEMI_ADI) as AlimKalemi[]).map((x) => ({ deger: x as string, baslik: ALIM_KALEMI_ADI[x] }));
const TUR_ADLARI: Readonly<Record<KategoriTuru, string>> = { malzeme: 'Malzeme', hizmet: 'Hizmet', ikisi: 'Malzeme ya da hizmet' };
const TURLER = (Object.keys(TUR_ADLARI) as KategoriTuru[]).map((x) => ({ deger: x as string, baslik: TUR_ADLARI[x] }));
const ONAYLAR = [{ deger: '1', baslik: 'İster' }, { deger: '0', baslik: 'İstemez' }];
const DEGISTI = 'Bu kategoriyi siz bakarken başkası değiştirdi; yeni değerler geldi, yeniden seçin.';

// Kuralı olmayan eski ad da satırdır: eski talebin bütçe kalemi yalnız burada seçilir.
interface Satir { k: string; ad: string; kural: KategoriAyari | null; butceKalemi: AlimKalemi | null }
const satirlari = (v: KategoriAyarlariCevabi): Satir[] => [
  ...v.kategoriler.map((x): Satir => ({ k: x.onKod, ad: x.ad, kural: x, butceKalemi: x.butceKalemi })),
  ...v.eskiAdlar.map((x): Satir => ({ k: `eski:${x.ad}`, ad: x.ad, kural: null, butceKalemi: x.butceKalemi })),
];
const yazimi = ({ onKod: _k, surum: _s, ...alanlar }: KategoriAyari): KategoriYazimi => alanlar;
const kimlik = (d: string): number | null => (d === '' ? null : Number(d));

function hucredenYazim(k: KategoriAyari, sutun: string, deger: string): KategoriYazimi {
  const y = yazimi(k);
  if (sutun === 'onay') return { ...y, planlamaOnayi: deger === '1' };
  if (sutun === 'kalem') return { ...y, butceKalemi: (deger || null) as AlimKalemi | null };
  if (sutun === 'yedek') return { ...y, yedekKisiId: kimlik(deger) };
  // Sorumlusu kalkan kategorinin yedeği de kalkar; yedek sorumlu yapılırsa yedek boşalır.
  const sorumlu = kimlik(deger);
  return { ...y, sorumluKisiId: sorumlu, yedekKisiId: sorumlu === null || sorumlu === y.yedekKisiId ? null : y.yedekKisiId };
}

export function KategoriAyarlari() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const sorgu = useQuery({ queryKey: ANAHTAR, queryFn: () => cagri.get('/satin-alma-kategorileri', SURE) });
  const [hatalar, hatalarYaz] = useState<Readonly<Record<string, string>>>({});
  const [pencere, pencereYaz] = useState<{ no: number; kayit: KategoriAyari | null } | null>(null);
  // Yazmalar sırayla gider: art arda iki hücre aynı sürümle gitseydi ikincisi "başkası değiştirdi" diye dönerdi.
  const kuyruk = useRef<Promise<void>>(Promise.resolve());
  const islendi = (c: KategoriAyarlariCevabi) => {
    istemci.setQueryData(ANAHTAR, c);
    void istemci.invalidateQueries({ queryKey: anahtarlar.kategoriSecenekleri });
  };
  const hucreYaz = (k: string, sutun: string, deger: string) => {
    const yer = `${k}:${sutun}`;
    hatalarYaz((h) => Object.fromEntries(Object.entries(h).filter(([a]) => !a.startsWith(`${k}:`))));
    kuyruk.current = kuyruk.current.then(async () => {
      const s = satirlari(istemci.getQueryData<KategoriAyarlariCevabi>(ANAHTAR)!).find((x) => x.k === k);
      if (s === undefined) return;
      try {
        islendi(s.kural === null
          ? await cagri.post('/satin-alma-kategorileri/eski-ad', { govde: { ad: s.ad, butceKalemi: (deger || null) as AlimKalemi | null }, ...SURE })
          : await cagri.post('/satin-alma-kategorileri/:onKod/kaydet', { parametre: { onKod: k }, govde: { ...hucredenYazim(s.kural, sutun, deger), surum: s.kural.surum }, ...SURE }));
      } catch (h) {
        const eski = eskiSurumHatasiMi(h);
        hatalarYaz((o) => ({ ...o, [yer]: eski ? DEGISTI : hataIletisi(h, 'Kaydedilemedi; yeniden seçin.') }));
        if (eski) await istemci.invalidateQueries({ queryKey: ANAHTAR });
      }
    });
  };

  const v = sorgu.data;
  const satirlar = v === undefined ? [] : satirlari(v);
  const kisiler = (v?.kisiler ?? []).map((x) => ({ deger: String(x.id), baslik: x.ad }));
  const duzen: DuzenSutunu[] = [
    { anahtar: 'sorumlu', baslik: 'Sorumlu', tur: 'secim', acilir: true, secenekler: kisiler },
    { anahtar: 'yedek', baslik: 'Yedek', tur: 'secim', acilir: true, secenekler: kisiler },
    { anahtar: 'onay', baslik: '1. onay', tur: 'secim', acilir: true, secenekler: ONAYLAR },
    { anahtar: 'kalem', baslik: 'Bütçe kalemi', tur: 'secim', acilir: true, secenekler: KALEMLER },
  ];
  const h = useHucreDuzeni<Satir>({
    satirlar, sutunlar: duzen, satirAnahtari: (s) => s.k, yazabilir: true, etiket: (s) => s.ad, yaz: hucreYaz,
    oku: (s, sutun) => (sutun === 'kalem' ? s.butceKalemi ?? ''
      : s.kural === null ? '' : sutun === 'onay' ? (s.kural.planlamaOnayi ? '1' : '0')
      : String((sutun === 'sorumlu' ? s.kural.sorumluKisiId : s.kural.yedekKisiId) ?? '')),
    kapali: (s, sutun) => sutun !== 'kalem' && (s.kural === null || (sutun === 'yedek' && s.kural.sorumluKisiId === null)),
  });
  const rolAdi = new Map((v?.roller ?? []).map((r) => [r.id, r.ad]));
  const acanlar = (k: KategoriAyari) => k.rolIdleri.map((id) => rolAdi.get(id) ?? `Rol #${String(id)}`).join(', ');
  const hucre = (sutun: DuzenSutunu): Sutun<Satir> => ({
    anahtar: sutun.anahtar, baslik: sutun.baslik, sirala: false, kartta: true, hucre: (s) => {
      const icerik = h.hucre(s, sutun, { hata: hatalar[`${s.k}:${sutun.anahtar}`] });
      return sutun.anahtar === 'kalem' && s.butceKalemi === null ? <span className="sa-kat-eksik">{icerik}<Rozet ton="uyari" gorunum="cizgi">Seçilmedi</Rozet></span> : icerik;
    },
  });
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'ad', baslik: 'Kategori', sirala: false, hucre: (s) => (
      <span className="sa-kat-ad"><b>{s.ad}</b>{s.kural === null ? <Rozet ton="pasif">Eski ad</Rozet> : s.kural.kapali ? <Rozet ton="pasif">Kapalı</Rozet> : null}</span>
    ) },
    { anahtar: 'kod', baslik: 'Ön kod', mono: true, kirilmaz: true, sirala: false, kartta: true, hucre: (s) => s.kural?.onKod ?? null },
    // Burada seçilen sütunlar önde: dar ekranda yana kayan, pencereden değişen iki sütundur.
    ...duzen.map(hucre),
    { anahtar: 'acan', baslik: 'Kim açar', sirala: false, kartta: true,
      hucre: (s) => (s.kural === null ? 'Yeni talepte seçilmez' : acanlar(s.kural) || 'Yalnız satın alma ve onaylayanlar') },
    { anahtar: 'tur', baslik: 'Tür', sirala: false, kartta: true, hucre: (s) => (s.kural === null ? null : TUR_ADLARI[s.kural.tur]) },
    { anahtar: 'duzenle', baslik: '', eylem: true, sirala: false, csv: false, hucre: (s) => (s.kural === null ? null
      : <Dugme simge="edit" aria-label={`${s.ad} kategorisini düzenle`} title="Düzenle" onClick={() => { ac(s.kural); }} />) },
  ];
  const ac = (kayit: KategoriAyari | null) => { h.kapat(); pencereYaz((p) => ({ no: (p?.no ?? 0) + 1, kayit })); };

  return (
    <Kart baslik="Talep kategorileri" simge="list" sag={<Dugme simge="plus" disabled={v === undefined} onClick={() => { ac(null); }}>Yeni kategori</Dugme>}>
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && v === undefined && <DurumKutusu durum="hata" mesaj="Talep kategorileri alınamadı." yenile={() => { void sorgu.refetch(); }} />}
      {v !== undefined && (
        <div className="sa-kat">
          <p className="sa-kat-not">Onaydan geçen talebin görevi sorumluya gider; o izinliyse yedeğe, o da yoksa bütün satın almaya. Öteki satın almacılar da talebi
            işleyebilir. Hücrede seçilen değer hemen kaydedilir.{v.hepsiniAcanRoller.length > 0 && ` Her kategoriyi açanlar: ${v.hepsiniAcanRoller.join(', ')}.`}</p>
          {!v.onKodNumarada && <Bant ton="uyari">Ön kod kullanılmıyor: talep numarası kalıbı elle değiştirilmiş ve içinde {'{ONKOD}'} alanı yok. Sistem Ayarları &gt; Belge ve numaralar'dan eklenir.</Bant>}
          <div className="sa-kat-tablo">
            <Tablo<Satir> etiket="Talep kategorileri" kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.k} sabitSira
              bosMesaj="Kategori yok." />
          </div>
        </div>
      )}
      {v !== undefined && pencere !== null && (
        <KategoriPenceresi key={pencere.no} acilan={pencere.kayit} v={v} kapat={() => { pencereYaz(null); }}
          kaydedildi={(c, metin) => { islendi(c); hatalarYaz({}); pencereYaz(null); bildir('tamam', metin); }}
          yenile={async () => { await istemci.invalidateQueries({ queryKey: ANAHTAR }); return istemci.getQueryData<KategoriAyarlariCevabi>(ANAHTAR); }} />
      )}
    </Kart>
  );
}

interface Degerler {
  onKod: string; ad: string; aciklama: string; tur: string; rolIdleri: readonly number[]; sorumluKisiId: string; yedekKisiId: string; planlamaOnayi: boolean; butceKalemi: string; kapali: boolean;
}
const degerleri = (k: KategoriAyari | null): Degerler => ({
  onKod: k?.onKod ?? '', ad: k?.ad ?? '', aciklama: k?.aciklama ?? '', tur: k?.tur ?? '', rolIdleri: k?.rolIdleri ?? [], sorumluKisiId: String(k?.sorumluKisiId ?? ''),
  yedekKisiId: String(k?.yedekKisiId ?? ''), planlamaOnayi: k?.planlamaOnayi ?? true, butceKalemi: k?.butceKalemi ?? '', kapali: k?.kapali ?? false,
});

function KategoriPenceresi({ acilan, v, kapat, kaydedildi, yenile }: {
  acilan: KategoriAyari | null; v: KategoriAyarlariCevabi; kapat: () => void; kaydedildi: (c: KategoriAyarlariCevabi, metin: string) => void; yenile: () => Promise<KategoriAyarlariCevabi | undefined>;
}) {
  const [kayit, kayitYaz] = useState(acilan);
  const [istekKimligi] = useState(yeniIstekKimligi);
  const form = useForm<Degerler, KategoriAyarlariCevabi>({
    ilk: degerleri(acilan),
    dogrula: (d): AlanHatalari => ({
      ...(kayit === null && !/^[A-Z]{2,4}$/.test(d.onKod.trim()) ? { onKod: 'Ön kod 2 ile 4 büyük harf olmalı (A-Z).' } : {}),
      ...(d.ad.trim() === '' ? { ad: 'Kategori adı yazın.' } : {}),
      ...(d.tur === '' ? { tur: 'Talep türünü seçin.' } : {}),
    }),
    kaydet: (d) => {
      const govde: KategoriYazimi = {
        ad: d.ad.trim(), aciklama: d.aciklama.trim(), tur: d.tur as KategoriTuru, kapali: d.kapali, planlamaOnayi: d.planlamaOnayi, butceKalemi: (d.butceKalemi || null) as AlimKalemi | null,
        rolIdleri: [...d.rolIdleri], sorumluKisiId: kimlik(d.sorumluKisiId), yedekKisiId: kimlik(d.yedekKisiId),
      };
      return kayit === null
        ? tekrarKorumaliGonder((deneme) => cagri.post('/satin-alma-kategorileri/ekle', { govde: { ...govde, onKod: d.onKod.trim() }, ...deneme, ...SURE }), { ...SURE, istekKimligi })
        : cagri.post('/satin-alma-kategorileri/:onKod/kaydet', { parametre: { onKod: kayit.onKod }, govde: { ...govde, surum: kayit.surum }, ...SURE });
    },
    basarili: (c, d) => { kaydedildi(c, `${d.ad.trim()} kategorisi kaydedildi.`); },
    hataIletisi: 'Kategori kaydedilemedi; yeniden deneyin.',
  });
  const d = form.degerler;
  const kisiler = v.kisiler.map((x) => ({ deger: String(x.id), baslik: x.ad }));
  const yenidenAl = async () => {
    const yeni = (await yenile())?.kategoriler.find((x) => x.onKod === kayit?.onKod);
    if (yeni !== undefined) { kayitYaz(yeni); form.sifirla(degerleri(yeni)); }
  };
  return (
    <FormPenceresi acik kapat={kapat} form={form} baslik={kayit === null ? 'Yeni kategori' : `${kayit.onKod} · ${kayit.ad}`} kirli={JSON.stringify(d) !== JSON.stringify(degerleri(kayit))}
      yenile={() => { void yenidenAl(); }}>
      {kayit === null && <Girdi etiket="Ön kod" ipucu="Talep numarasının başı (URT-2026-001). Sonradan değiştirilemez." required maxLength={4} autoCapitalize="characters"
        {...form.alan('onKod')} onChange={(e) => { form.degistir({ onKod: e.target.value.toLocaleUpperCase('en') }); }} />}
      <Girdi etiket="Kategori adı" required maxLength={60} {...form.alan('ad')} {...(kayit === null ? {} : { ipucu: 'Ad değişirse eski talepler eski adla görünür; numara sırası, sorumlusu ve bütçe kalemi sürer.' })} />
      <CokSatir etiket="Açıklama" ipucu="Talep formunda seçilen kategorinin altında yazar." rows={2} maxLength={200} {...form.alan('aciklama')} />
      <Secim etiket="Talep türü" required bosSecenek="Seçin" secenekler={TURLER} {...form.alan('tur')} />
      <fieldset className="sa-kat-roller">
        <legend>Kim açar</legend>
        {v.hepsiniAcanRoller.length > 0 && <p className="sa-kat-not">{v.hepsiniAcanRoller.join(', ')} her kategoriyi açar.</p>}
        {v.roller.map((r) => (
          <IsaretKutusu key={r.id} etiket={r.ad} checked={d.rolIdleri.includes(r.id)}
            onChange={(e) => { form.degistir({ rolIdleri: e.target.checked ? [...d.rolIdleri, r.id] : d.rolIdleri.filter((x) => x !== r.id) }); }} />
        ))}
        {form.hata('rolIdleri') && <p className="sa-kat-hata" role="alert">{form.hata('rolIdleri')}</p>}
      </fieldset>
      <Secim etiket="Sorumlu" bosSecenek="Yok" secenekler={kisiler} {...form.alan('sorumluKisiId')} />
      <Secim etiket="Yedek" bosSecenek="Yok" ipucu="Sorumlu izinliyken görev yedeğe gider." secenekler={kisiler} {...form.alan('yedekKisiId')} />
      <Secim etiket="Bütçe kalemi" bosSecenek="Seçilmedi" secenekler={KALEMLER}
        ipucu="Yalnız genel gider alımında okunur; stoğa, emre, projeye ve fasona giden alım üretim maliyetidir." {...form.alan('butceKalemi')} />
      <IsaretKutusu etiket="1. onayı (Planlama Müdürü) ister" checked={d.planlamaOnayi} onChange={(e) => { form.degistir({ planlamaOnayi: e.target.checked }); }} />
      <IsaretKutusu etiket="Yeni talepte kapalı" checked={d.kapali} onChange={(e) => { form.degistir({ kapali: e.target.checked }); }} />
    </FormPenceresi>
  );
}
