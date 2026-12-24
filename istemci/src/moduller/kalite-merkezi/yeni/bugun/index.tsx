import { useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { KmGirisBekleyenCevabi, KmHataliBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { parcaRevMetni } from '#paylasilan/sozlesme/emir-durumu.ts';
import type { KmFasonGkkSatiri, KmKaynaktaMuayeneSatiri } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { KmOlcumIsi } from '#paylasilan/sozlesme/kalite-merkezi-olcum-isleri.ts';
import { Dugme, Rozet, SayfaBasligi, Simge, Tablo, useIzgaraListesi, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { trd } from '../bicim.ts';
import { HATALI_ANAHTARI, makineMetni } from '../hatali/ortak.ts';
import { STUDYO_YOLU, type EkranOzellikleri, type KmSayaci } from '../sekmeler.ts';
import type { FormKaydi } from '../tipler.ts';
import { FasonKarari } from '../giris/FasonKarari.tsx';
import { KaynaktaMuayene } from '../giris/KaynaktaMuayene.tsx';
import { miktarMetni } from '../giris/ortak.ts';
import { FormOnayi } from './FormOnayi.tsx';
import { GIRIS_ANAHTARI } from './GirisKarari.tsx';
import { useIlkParcaKarari } from './IlkParcaKarari.tsx';
import { OlcumIsiPaneli, useOlcumIsleri } from './OlcumIsi.tsx';
import { beklemeMetni, gosterilenOlcumIsleri, olcuOzeti } from './olcum-kurallari.ts';
import { bugunGorevleri, bugunOzeti, type BugunOzeti, type Gorev, type GorevEylemi } from './gorevler.ts';
import { kategori, kategoriCipleri, TUMU, type KategoriAnahtari } from './kategoriler.ts';
import './bugun.css';

const YOKLAMA_MS = 15_000;

// Bölüm sayacı uygulamanın "Bugün" rozetidir: acil (öncelik 0-1) iş sayısı.
export const BugunSayaci: KmSayaci = (veri) => {
  const n = bugunGorevleri(veri, false).filter((g) => g.oncelik <= 1).length;
  return { n, kotu: n > 0 };
};

const tarihMetni = (): string => new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });

// 4591, 4644: Kalite işleri tek tabloda. Sunucudan gelen kararlar (ilk parça, bekleyen ölçüm, hatalı parça, GKK, fason dönüşü, kaynağında muayene) ve
// uygulama verisinden çıkan görevler (kalibrasyon, DÖF, form, belge ...) aynı satır biçimine iner ve kategoriyle işaretlenir; tablo
// çipleri kategoriye göre süzer. Her satırın kaynağı kendi ucunun yetkisiyle istenir (Risk notu). Satırın işlemi kendi penceresini açar.
interface BugunSatiri {
  anahtar: string;
  oncelik: number;
  kategori: KategoriAnahtari;
  altTur: string | null;
  baslik: string;
  ayrinti: string | null;
  uyari?: ReactNode;
  kayit: string | null;
  parca: string | null;
  lot: string | null;
  miktar: string | null;
  kisi: string | null;
  tarih: string | null;
  gun: number | null;
  gunEtiketi: string | null;
  islem: ReactNode;
}
const ONCELIK: Record<number, { ad: string; ton: RozetTonu }> = {
  0: { ad: 'Acil', ton: 'hata' }, 1: { ad: 'Bugün', ton: 'uyari' }, 2: { ad: 'Normal', ton: 'bilgi' }, 3: { ad: 'Normal', ton: 'bilgi' }, 4: { ad: 'Hazırlık', ton: 'bilgi' },
};
const KARAR_KATEGORILERI: ReadonlySet<KategoriAnahtari> = new Set(['ilk-parca', 'hatali', 'gkk', 'urun-karari']);
const oncelikOf = (o: number) => ONCELIK[o] ?? ONCELIK[4]!;
const bos = (v: string | null | undefined): string | null => (v === undefined || v === null || v.trim() === '' ? null : v);
const saat = (zaman: string): string => new Date(zaman).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const gunFarki = (zaman: string): number => Math.max(0, Math.floor((Date.now() - Date.parse(zaman)) / 86_400_000));

const SUTUNLAR: Sutun<BugunSatiri>[] = [
  { anahtar: 'oncelik', baslik: 'Öncelik', kirilmaz: true, sirala: true, kartRozet: true, csv: (s) => oncelikOf(s.oncelik).ad,
    hucre: (s) => <Rozet ton={oncelikOf(s.oncelik).ton}>{oncelikOf(s.oncelik).ad}</Rozet> },
  { anahtar: 'kategori', baslik: 'Kategori', sirala: true, kartta: true, csv: (s) => [kategori(s.kategori).ad, s.altTur].filter(Boolean).join(': '),
    suzgecMetni: (s) => kategori(s.kategori).ad,
    hucre: (s) => (
      <span className="tc-km1-kategori">
        <span><Simge ad={kategori(s.kategori).simge} boyut="k" />{kategori(s.kategori).ad}</span>
        {s.altTur && <small>{s.altTur}</small>}
      </span>
    ) },
  { anahtar: 'baslik', baslik: 'Konu', sirala: true, kartta: true, csv: (s) => s.baslik,
    hucre: (s) => <span className="tc-km1-konu"><b>{s.baslik}</b>{s.uyari}</span> },
  { anahtar: 'parca', baslik: 'Parça / malzeme', sirala: true, kartta: true, kes: true, hucre: (s) => s.parca },
  { anahtar: 'lot', baslik: 'Lot', mono: true, kirilmaz: true, sirala: true, hucre: (s) => s.lot },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, sirala: true, kartta: true, hucre: (s) => s.miktar },
  { anahtar: 'kisi', baslik: 'Kişi / sorumlu', sirala: true, kes: true, hucre: (s) => s.kisi },
  { anahtar: 'tarih', baslik: 'Tarih', kirilmaz: true, sirala: true, csv: (s) => s.tarih, hucre: (s) => s.tarih },
  { anahtar: 'gun', baslik: 'Bekleme / termin', kirilmaz: true, sirala: true, kartta: true, csv: (s) => s.gunEtiketi, hucre: (s) => s.gunEtiketi },
  { anahtar: 'ayrinti', baslik: 'Ayrıntı', kes: true, hucre: (s) => s.ayrinti },
];

// Atölye modu düğmesi ve tercihi kabuktadır; Bugün'de özet şeridi gizlenir (uygulamadaki gibi).
export function Bugun({ veri, yetki, git, atolye }: EkranOzellikleri) {
  const gezin = useNavigate();
  const [onaylanan, onaylananYaz] = useState<FormKaydi | null>(null);
  const [fason, fasonYaz] = useState<KmFasonGkkSatiri | null>(null);
  const [muayene, muayeneYaz] = useState<KmKaynaktaMuayeneSatiri | null>(null);
  const [olcum, olcumAc] = useState<KmOlcumIsi | null>(null);
  const [kategoriSecimi, kategoriSecimiYaz] = useState<string>(TUMU);
  const gorevler = bugunGorevleri(veri, yetki.kapat, yetki.yaz);
  const ozet = bugunOzeti(veri);
  const ilk = useIlkParcaKarari(yetki.onayla, yetki.yaz);
  const olcumler = useOlcumIsleri();
  const hatali = useQuery({
    queryKey: HATALI_ANAHTARI, queryFn: () => api.get<KmHataliBekleyenCevabi>('/kalite-merkezi/hatali/bekleyenler'),
    refetchInterval: YOKLAMA_MS, enabled: yetki.onayla,
  });
  const giris = useQuery({
    queryKey: GIRIS_ANAHTARI, queryFn: () => api.get<KmGirisBekleyenCevabi>('/kalite-merkezi/giris/bekleyenler'),
    refetchInterval: YOKLAMA_MS, enabled: yetki.onayla,
  });

  const uygula = (e: GorevEylemi) => {
    if (e.tur === 'yol') void gezin(e.yol);
    else if (e.tur === 'formOnayi') onaylananYaz(e.kayit);
    else git(e.gorunum, e.gecis);
  };
  const gorevIslemi = (g: Gorev) => (
    <span className="tc-km1-gorev-eylem">
      <Dugme tur="ikincil" onClick={() => { uygula(g.eylem); }}>{g.eylemMetni}</Dugme>
    </span>
  );

  const satirlar: BugunSatiri[] = useMemo(() => [
    ...ilk.emirler.map((e): BugunSatiri => ({
      anahtar: `ilk:${ilk.anahtar(e)}`, oncelik: 1, kategori: 'ilk-parca', altTur: null, baslik: `${e.emirNo}${e.opNo === null ? '' : ` · Op ${String(e.opNo)}`}`,
      ayrinti: `Emir ${String(e.adet)} adet${e.parcaRevizyonu === undefined ? '' : ` · ${parcaRevMetni(e.parcaRevizyonu)}`}`, uyari: <>{ilk.olcuRozeti(e)}{ilk.resimUyarisi(e)}</>,
      kayit: e.emirNo, parca: `${e.parcaNo} ${e.parcaAd}`.trim(), lot: null, miktar: `${String(e.kararBekleyenAdet)} adet`, kisi: null, tarih: null, gun: null, gunEtiketi: null,
      islem: ilk.islem(e),
    })),
    // 4877: ölçüm bekleyen numune, onu ölçecek kişinin de işidir; satır okuma yetkisiyle gelir.
    ...gosterilenOlcumIsleri(olcumler.data?.isler ?? [], ilk.emirler).map((n): BugunSatiri => {
      const ozet = olcuOzeti(n);
      return {
        anahtar: `olcum:${String(n.numuneId)}`, oncelik: n.ilkParca || n.kritik ? 1 : 2, kategori: 'olcum', altTur: n.neden, baslik: `${n.emirNo} · Op ${String(n.opNo)}`,
        ayrinti: n.kritik ? 'Kritik ölçü var' : null, uyari: <><Rozet ton={ozet.ton}>{ozet.metin}</Rozet>{n.emirBitti && <Rozet ton="uyari">Emir bitti</Rozet>}</>,
        kayit: n.emirNo, parca: `${n.parcaNo} ${n.parcaAd}`.trim(), lot: null, miktar: n.parcaSayisi === null ? null : `${String(n.parcaSayisi)}. parça`, kisi: n.isteyen,
        tarih: saat(n.istendi), gun: gunFarki(n.istendi), gunEtiketi: beklemeMetni(n.istendi, Date.now()),
        islem: <span className="tc-km1-gorev-eylem"><Dugme tur="ikincil" onClick={() => { olcumAc(n); }}>{yetki.yaz && n.girilen < n.beklenen ? 'Ölç' : 'Aç'}</Dugme></span>,
      };
    }),
    ...(hatali.data?.kayitlar ?? []).map((k): BugunSatiri => ({
      anahtar: `hatali:${String(k.id)}`, oncelik: 1, kategori: 'hatali', altTur: null, baslik: `${k.uretimEmri.emirNo} · Op ${String(k.isEmri.opNo)}`,
      ayrinti: ['Kalitede, karar bekliyor', k.hurdaNedeni.ad, `Çıktığı makine ${makineMetni(k)}`, k.aciklama].filter(Boolean).join(' · '),
      kayit: k.uretimEmri.emirNo, parca: k.uretimEmri.parcaNo, lot: k.lot?.karantina ?? null, miktar: `${String(k.adet)} adet`, kisi: k.kisi.ad ?? `#${String(k.kisi.id)}`,
      tarih: saat(k.zaman), gun: gunFarki(k.zaman), gunEtiketi: null,
      islem: (
        <span className="tc-km1-gorev-eylem">
          <Dugme tur="ikincil" onClick={() => { git('hatali-parcalar', { ac: String(k.id) }); }}>Karar ver</Dugme>
        </span>
      ),
    })),
    ...(giris.data?.kayitlar ?? []).map((x): BugunSatiri => ({
      anahtar: `gkk:${String(x.malKabulSatirId)}`, oncelik: x.durum === 'karar_bekliyor' ? 1 : 2, kategori: 'gkk',
      altTur: x.durum === 'karar_bekliyor' ? 'Hatalı lot kararı' : 'Satın alma girişi',
      baslik: x.malKabulNo, uyari: x.sertifikaVar ? null : <Rozet ton="uyari">Sertifika yok</Rozet>,
      ayrinti: [x.tedarikciAdi, x.siparisNo, x.talepNo, x.durum === 'karar_bekliyor' ? `${miktarMetni(x.hataliMiktar)} hatalı` : null].filter(Boolean).join(' · ') || null,
      kayit: x.malKabulNo, parca: `${x.malzemeKod ?? `#${String(x.malzemeId)}`} ${x.malzemeAd ?? ''}`.trim(), lot: x.partiEtiketi, miktar: `${miktarMetni(x.miktar)} ${x.birim ?? ''}`.trim(),
      kisi: x.talepEden ?? null, tarih: trd(x.zaman), gun: gunFarki(x.zaman), gunEtiketi: `${String(gunFarki(x.zaman))} gün bekliyor`,
      islem: (
        <span className="tc-km1-gorev-eylem">
          <Dugme tur="ikincil" onClick={() => { git('giris-kontrolu', { ac: String(x.malKabulSatirId) }); }}>{x.durum === 'gkk_bekliyor' ? 'GKK yap' : 'Karar ver'}</Dugme>
        </span>
      ),
    })),
    ...(giris.data?.fason ?? []).map((f): BugunSatiri => ({
      anahtar: `fason:${String(f.fasonIsEmriId)}`, oncelik: 2, kategori: 'gkk', altTur: 'Fason dönüşü', baslik: `${f.emirNo} · Op ${String(f.opNo)}`,
      ayrinti: [f.firmaAdi, f.malKabulNo].filter(Boolean).join(' · ') || null,
      kayit: f.emirNo, parca: `${f.parcaNo} ${f.parcaAd}`.trim(), lot: null,
      miktar: f.bekleyenAdet === null ? `${miktarMetni(f.bekleyen)} ${f.birim ?? ''}`.trim() : `${String(f.bekleyenAdet)} adet`,
      kisi: null, tarih: trd(f.sonZaman), gun: gunFarki(f.sonZaman), gunEtiketi: `${String(gunFarki(f.sonZaman))} gün bekliyor`,
      islem: <span className="tc-km1-gorev-eylem"><Dugme tur="ikincil" onClick={() => { fasonYaz(f); }}>Karar ver</Dugme></span>,
    })),
    ...(giris.data?.kaynakta ?? []).map((m): BugunSatiri => ({
      anahtar: `kaynakta:${String(m.muayeneIsEmriId)}`, oncelik: 2, kategori: 'gkk', altTur: 'Kaynağında muayene', baslik: `${m.emirNo} · Op ${String(m.opNo)}`,
      ayrinti: [m.firmaAdi, m.eksik.length ? `${String(m.eksik.length)} belge eksik` : null].filter(Boolean).join(' · ') || null,
      kayit: m.emirNo, parca: `${m.parcaNo} ${m.parcaAd}`.trim(), lot: null, miktar: `${String(m.gonderilen)} adet`,
      kisi: null, tarih: trd(m.ilkGidis), gun: gunFarki(m.ilkGidis), gunEtiketi: `${String(gunFarki(m.ilkGidis))} gün bekliyor`,
      islem: <span className="tc-km1-gorev-eylem"><Dugme tur="ikincil" onClick={() => { muayeneYaz(m); }}>Muayene</Dugme></span>,
    })),
    ...gorevler.map((g, i): BugunSatiri => ({
      anahtar: `g:${g.grup}:${String(i)}`, oncelik: g.oncelik, kategori: g.kategori, altTur: g.altTur ?? null, baslik: g.baslik, ayrinti: bos(g.alt),
      kayit: bos(g.kayit), parca: bos(g.parca), lot: bos(g.lot), miktar: bos(g.miktar), kisi: bos(g.kisi), tarih: g.tarih ? trd(g.tarih) : null,
      gun: g.gun ?? null, gunEtiketi: g.gunEtiketi ?? null, islem: gorevIslemi(g),
    })),
  ].sort((a, b) => a.oncelik - b.oncelik), [ilk.emirler, olcumler.data, hatali.data, giris.data, gorevler]);

  // 4644 (kullanıcı 21.12, 4591 karar B'nin ayrı tablolarının yerine): bütün işler tek tabloda; kategori çipleri süzer, sıra öncelik.
  const sutunlar = useMemo(() => [...SUTUNLAR, { anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag' as const, csv: false as const, hucre: (s: BugunSatiri) => s.islem }], []);
  const cipler = kategoriCipleri(satirlar);
  // Özetteki "Kalite kararı bekleyen" tablonun karar satırlarını sayar (tek doğru sayı): ilk parça, hatalı parça, GKK, ürün kararı.
  const kararBekleyen = satirlar.filter((x) => KARAR_KATEGORILERI.has(x.kategori)).length;
  // Seçili kategorinin işi kalmayınca (son karar verildi) çip kaybolur; tablo Tümü'ne döner, boş süzgeçte kalmaz.
  const etkinKategori = cipler.some((c) => c.deger === kategoriSecimi) ? kategoriSecimi : TUMU;
  const suzulmus = useMemo(() => (etkinKategori === TUMU ? satirlar : satirlar.filter((x) => x.kategori === etkinKategori)), [satirlar, etkinKategori]);
  const izgara = useIzgaraListesi<BugunSatiri>({
    anahtar: 'km-kalite-isleri', sutunlar, satirlar: suzulmus, degerListesi: true,
    arama: { yerTutucu: 'Kayıt no, parça, lot, kişi, konu' },
  });

  const kisayollar: { anahtar: string; baslik: string; alt: string; simge: SimgeAdi; yap: () => void }[] = [
    { anahtar: 'olcum', baslik: 'Ölçüm yap', alt: 'Resim veya model üzerinde adım adım', simge: 'ruler', yap: () => { void gezin(STUDYO_YOLU); } },
    { anahtar: 'lot', baslik: 'Lot kabul', alt: 'AQL ile numune ve karar', simge: 'box', yap: () => { git('lot-kabul', { ac: 'yeni' }); } },
    // 3117: GKK onayı olan kişi giriş muayenesini mal kabul satırına bağlı GKK listesinden yapar; yalnız muayene yazan bugünkü boş formu açar.
    yetki.onayla
      ? { anahtar: 'giris', baslik: 'Giriş muayenesi', alt: 'GKK listesi: tedarikçiden gelen lotlar, müşteri iadeleri', simge: 'clipboard-check', yap: () => { git('giris-kontrolu'); } }
      : { anahtar: 'giris', baslik: 'Giriş muayenesi', alt: 'Tedarikçiden gelen parça', simge: 'check', yap: () => { git('muayeneler', { ac: 'yeni', on: { tur: 'Giriş' } }); } },
    { anahtar: 'ncr', baslik: 'Uygunsuzluk bildir', alt: 'NCR aç', simge: 'alert', yap: () => { git('uygunsuzluklar', { ac: 'yeni' }); } },
    { anahtar: 'yukle', baslik: 'Resim / model yükle', alt: 'PDF, görüntü veya STEP', simge: 'cube', yap: () => { void gezin(STUDYO_YOLU); } },
  ];

  return (
    <div className="tc-km1-bugun">
      <SayfaBasligi
        baslik="Kalite işleri" simge="bell"
        alt={`${tarihMetni()}${satirlar.length ? `, ${String(satirlar.length)} iş bekliyor` : ', bekleyen iş yok'}`}
      />
      {yetki.yaz && (
        <section className="tc-km1-kisayollar" aria-label="Hızlı işler">
          {kisayollar.map((k) => (
            <button key={k.anahtar} type="button" className="tc-km1-kisayol" onClick={k.yap}>
              <Simge ad={k.simge} />
              <b>{k.baslik}</b>
              <small>{k.alt}</small>
            </button>
          ))}
        </section>
      )}
      {!atolye && <OzetSeridi ozet={{ ...ozet, karantinada: kararBekleyen }} git={git} />}
      {satirlar.length === 0
        ? <p className="tc-km1-bos">Bekleyen iş yok: karar bekleyen ürün, GKK, kalibrasyon, geciken DÖF, yarım ölçüm ya da onay bekleyen form bulunmuyor.</p>
        : (
          <section className="tc-km1-grup" aria-label="Kalite işleri">
            <Tablo
              etiket="Kalite işleri" kip="kayit" sutunlar={sutunlar} satirlar={izgara.satirlar} satirAnahtari={(x) => x.anahtar}
              izgara={izgara.izgara} siralama={izgara.siralama} siralamaDegistir={izgara.siralamaDegistir}
              serit={(x) => (x.oncelik === 0 ? 'hata' : x.oncelik === 1 ? 'uyari' : null)}
              bosMesaj={izgara.suzuluyor ? 'Aramaya ya da süzgece uyan iş yok' : 'Bu kategoride iş yok'}
              arac={{
                ...(izgara.arama ? { arama: izgara.arama } : {}), gorunum: izgara.gorunum, csv: { ad: 'kalite-isleri' },
                suzgec: { etiket: 'Kategori', secenekler: cipler, secili: etkinKategori, sec: kategoriSecimiYaz },
              }}
            />
          </section>
        )}
      {ilk.pencere}
      {olcum && <OlcumIsiPaneli key={olcum.numuneId} is={olcum} yazabilir={yetki.yaz} onaylayabilir={yetki.onayla} kapat={() => { olcumAc(null); }} />}
      {fason && <FasonKarari satir={fason} kapat={() => { fasonYaz(null); }} />}
      {muayene && <KaynaktaMuayene satir={muayene} kapat={() => { muayeneYaz(null); }} />}
      {onaylanan && <FormOnayi kayit={onaylanan} rol={yetki.rol} kapat={() => { onaylananYaz(null); }} />}
    </div>
  );
}

function OzetSeridi({ ozet, git }: { ozet: BugunOzeti; git: EkranOzellikleri['git'] }) {
  const ogeler = [
    { anahtar: 'ncr', sayi: ozet.acikNcr, metin: 'Açık uygunsuzluk', ton: ozet.acikNcr ? 'uyari' : undefined, yap: () => { git('uygunsuzluklar'); } },
    { anahtar: 'karantina', sayi: ozet.karantinada, metin: 'Kalite kararı bekleyen', ton: ozet.karantinada ? 'hata' : undefined, yap: () => { git('gostergeler'); } },
    { anahtar: 'yarim', sayi: ozet.yarim, metin: 'Yarım ölçüm', ton: undefined, yap: () => { git('muayeneler'); } },
    { anahtar: 'cihaz', sayi: ozet.gecersizCihaz, metin: 'Geçersiz cihaz', ton: ozet.gecersizCihaz ? 'hata' : undefined, yap: () => { git('cihazlar'); } },
  ] as const;
  return (
    <section className="tc-km1-serit" aria-label="Özet">
      {ogeler.map((o) => (
        <button key={o.anahtar} type="button" className="tc-km1-serit-oge" onClick={o.yap}>
          <b data-ton={o.ton}>{o.sayi}</b>
          <span>{o.metin}</span>
        </button>
      ))}
    </section>
  );
}
