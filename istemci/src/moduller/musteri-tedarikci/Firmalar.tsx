import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { FirmaKayitlariCevabi, LogoCariSatiri } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { Bant, Dugme, DurumKutusu, Kart, Tablo, useIzgaraListesi } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { FirmaAyrinti } from './FirmaAyrinti.tsx';
import { FirmaFormu } from './FirmaFormu.tsx';
import {
  FIRMA_SUZGECLERI, SUZGEC_ADI, adreseSuzgec, adreseUyar, adrestenSuzgec, firmaSuzucu, suzgecIliskisi, suzgecSayilari, suzgeceUyar, type FirmaSuzgeci,
} from './firma-suzgeci.ts';
import { useFirmaEkSutunlari, useFirmaUyarisi } from './firma-yuvasi.ts';
import { LogoAramaPenceresi, LogoBaglaPenceresi } from './LogoBaglaPenceresi.tsx';
import { crmSorulur, useLogoCrm, type CrmBilgisi } from './logo-crm.tsx';
import { firmaSutunlari, kisaFirma } from './sutunlar.tsx';
import { TUR_KISA, anahtar, useSiniflandirmaSecenekleri } from './siniflandirma.ts';
import { useYazabilir } from './yazma.ts';
import './musteri-tedarikci.css';

const SAYFA_BOYU = 50;
const ADRESE_YAZMA_MS = 300;
const ILK_SIRALAMA = { alan: 'ad', yon: 'artan' } as const;
const YENI_BASLIK: Record<FirmaSuzgeci, string> = { hepsi: 'Yeni firma', pasif: 'Yeni firma', musteri: 'Yeni müşteri', tedarikci: 'Yeni tedarikçi', fason: 'Yeni fason firma' };

// Müşteri, tedarikçi ve fason firmalar tek listededir; hangisine bakıldığı süzgeçtir ve adreste durur (paylaşılan bağlantı, geri tuşu).
// Bütün firmalar bir kez okunur, arama ve süzme tarayıcıdadır: yazdıkça sonuç gelir.
export function Firmalar() {
  const [adres, adresYaz] = useSearchParams();
  const yazabilir = useYazabilir();
  const oturum = useOturum().data;
  const islemler = oturum?.islemler ?? [];
  const { suzgec, iliski, kategori, sektor } = adrestenSuzgec(adres);
  const [ara, araYaz] = useState(adres.get('ara') ?? '');
  const [secili, seciliYaz] = useState<number | null>(null);
  const [yeniAcilan, yeniAcilanYaz] = useState<number | null>(null);
  const [yeni, yeniYaz] = useState<{ ad: string; logodan?: LogoCariSatiri } | null>(null);
  const [baglanan, baglananYaz] = useState<number | null>(null);
  const [logoArama, logoAramaYaz] = useState<string | null>(null);

  const firmalar = useQuery({
    queryKey: anahtarlar.firmaListesi(),
    queryFn: () => api.get<FirmaKayitlariCevabi>('/musteri-tedarikci/firma-listesi'),
  });
  const hepsi = useMemo(() => firmalar.data?.firmalar ?? [], [firmalar.data]);
  const eksikListe = firmalar.data !== undefined && firmalar.data.toplam > hepsi.length;
  const sayilar = useMemo(() => suzgecSayilari(hepsi), [hepsi]);
  // Süzgeç dışında aramaya uyanlar: boş sonuçta firmanın nerede olduğu bunlardan yazılır.
  const uyanlar = useMemo(() => {
    const uyar = firmaSuzucu(ara);
    return hepsi.filter((f) => uyar(f) && adreseUyar(f, { kategori, sektor }));
  }, [hepsi, ara, kategori, sektor]);
  // Bağlantıdan gelen kategori ya da sektör yüzünden görünmeyenler; boş sonuçta firma kayıtsız sanılmasın.
  const baglantiyaTakilan = useMemo(() => (kategori === '' && sektor === '' ? 0 : hepsi.filter(firmaSuzucu(ara)).length), [hepsi, ara, kategori, sektor]);
  const satirlar = useMemo(() => uyanlar.filter((f) => suzgeceUyar(f, suzgec)), [uyanlar, suzgec]);

  const tedarikciler = useMemo(() => hepsi.filter((f) => f.tur !== 'musteri'), [hepsi]);
  const ek = useFirmaEkSutunlari(tedarikciler, islemler);
  const uyari = useFirmaUyarisi(islemler);
  const kaynak = { ek, uyari, bagla: yazabilir ? (f: { id: number }) => { baglananYaz(f.id); } : null };
  // Süzme ve sıralama CRM durumuna bakmaz; durum yalnız çizilecek sayfanın satırları için sonra sorulur.
  const l = useIzgaraListesi({
    anahtar: `musteri-tedarikci-firmalar-${suzgec}`, sutunlar: firmaSutunlari(suzgec, { ...kaynak, crm: () => null }), satirlar, degerListesi: true, ilkSiralama: ILK_SIRALAMA,
  });

  // Süzgeç, arama ya da sıralama değişince ilk sayfa; satır azalınca son dolu sayfa.
  const [sayfaNo, sayfaYaz] = useState(1);
  const durum = JSON.stringify([suzgec, ara, kategori, sektor, l.siralama, l.izgara.suzgec?.degerler, l.izgara.suzgec?.secim]);
  const [oncekiDurum, oncekiDurumYaz] = useState(durum);
  if (durum !== oncekiDurum) { oncekiDurumYaz(durum); sayfaYaz(1); }
  const sayfa = Math.min(sayfaNo, Math.max(1, Math.ceil(l.satirlar.length / SAYFA_BOYU)));
  const gorunen = l.satirlar.slice((sayfa - 1) * SAYFA_BOYU, sayfa * SAYFA_BOYU);
  const crm = useLogoCrm(gorunen.filter((f) => f.logoKayitNo !== null && crmSorulur(f)).map((f) => f.id));
  const sutunlar = firmaSutunlari(suzgec, { ...kaynak, crm: (id): CrmBilgisi | null => crm.durum(id) });

  // Yeni süzgecin sütunlarında olmayan sütun süzgeci ve sıralaması düşer: görünmeyen süzgeç satır saklamasın.
  useEffect(() => {
    const var_ = new Set(sutunlar.map((s) => s.anahtar));
    const sz = l.izgara.suzgec;
    for (const a of Object.keys(sz?.degerler ?? {})) if (!var_.has(a) && sz?.degerler[a] !== '') sz?.degistir(a, '');
    for (const a of Object.keys(sz?.secim ?? {})) if (!var_.has(a)) sz?.secimDegistir?.(a, null);
    if (l.siralama !== null && !var_.has(l.siralama.alan)) l.siralamaDegistir(ILK_SIRALAMA);
  }, [suzgec]);

  // Arama her harfte adrese yazılmaz; adres dışarıdan değişirse (bağlantı, geri tuşu) kutu ona uyar.
  const adresteki = adres.get('ara') ?? '';
  const [okunan, okunanYaz] = useState(adresteki);
  if (adresteki !== okunan) { okunanYaz(adresteki); if (adresteki !== ara.trim()) araYaz(adresteki); }
  useEffect(() => {
    const v = ara.trim();
    if (v === adresteki) return undefined;
    const s = setTimeout(() => {
      const y = new URLSearchParams(adres);
      if (v === '') y.delete('ara'); else y.set('ara', v);
      adresYaz(y, { replace: true });
    }, ADRESE_YAZMA_MS);
    return () => { clearTimeout(s); };
  }, [ara, adres]);

  // Ctrl K ve öteki sayfalar `yeni=1` (form) ya da `firma=<id>` (kart) ile gelir; istek bir kez karşılanır ve adresten düşer: geri ya da
  // yenileme formu yeniden açmaz. Yetki oturum gelince bilinir; o zamana kadar beklenir. `aktif=false` ile gelen tür, Pasif süzgecinde
  // İlişki sütununun süzgecine geçer.
  const oturumHazir = oturum !== undefined;
  useEffect(() => {
    const yeniIstegi = adres.get('yeni') === '1';
    if (!adres.has('yeni') && !adres.has('firma') && iliski === null) return;
    if (yeniIstegi && !oturumHazir) return;
    if (yeniIstegi && yazabilir) yeniYaz({ ad: '' });
    const firma = Number(adres.get('firma'));
    if (Number.isSafeInteger(firma) && firma > 0) seciliYaz(firma);
    if (iliski !== null) l.izgara.suzgec?.degistir('iliski', iliski);
    const kalan = iliski === null ? new URLSearchParams(adres) : adreseSuzgec(adres, 'pasif');
    kalan.delete('yeni');
    kalan.delete('firma');
    adresYaz(kalan, { replace: true });
  }, [adres, oturumHazir, yazabilir]);

  const sec = (s: FirmaSuzgeci) => { adresYaz(adreseSuzgec(adres, s), { replace: true }); };
  const adresSuzgeciKaldir = (...adlar: ('kategori' | 'sektor')[]) => { const y = new URLSearchParams(adres); for (const a of adlar) y.delete(a); adresYaz(y, { replace: true }); };
  const secenekler = useSiniflandirmaSecenekleri(kategori !== '' || sektor !== '').data;
  const kategoriKaydi = kategori === '' ? undefined : secenekler?.kategoriler.find((k) => anahtar(k.tur, k.kod) === kategori);
  const adresSuzgecleri = [
    ...(kategori === '' ? [] : [{ ad: 'kategori' as const, metin: `Kategori: ${kategoriKaydi ? `${TUR_KISA[kategoriKaydi.tur]} › ${kategoriKaydi.ad}` : kategori.split('|')[1] ?? kategori}` }]),
    ...(sektor === '' ? [] : [{ ad: 'sektor' as const, metin: `Sektör: ${secenekler?.sektorler.find((s) => s.kod === sektor)?.ad ?? sektor}` }]),
  ];

  const yer = l.satirlar.findIndex((f) => f.id === secili) + 1;
  const git = (yon: -1 | 1) => {
    const hedef = l.satirlar[yer - 1 + yon];
    if (!hedef) return;
    seciliYaz(hedef.id);
    sayfaYaz(Math.floor((yer - 1 + yon) / SAYFA_BOYU) + 1);
  };
  const kartAc = (id: number) => { yeniYaz(null); logoAramaYaz(null); seciliYaz(id); };
  const aranan = ara.trim();
  const disarida = (['hepsi', 'pasif'] as const).filter((s) => s !== suzgec).map((s) => ({ s, sayi: uyanlar.filter((f) => suzgeceUyar(f, s)).length })).filter((x) => x.sayi > 0);

  return (
    <section className="tc-mt">
      <Kart
        baslik="Firmalar"
        sag={(
          <span className="tc-mt-islemler">
            {yazabilir && <Dugme tur="birincil" simge="plus" onClick={() => { yeniYaz({ ad: '' }); }}>Yeni firma</Dugme>}
            <Dugme simge="rotate" aria-label="Yenile" onClick={() => { void firmalar.refetch(); }} yukleniyor={firmalar.isFetching} />
          </span>
        )}
      >
        {eksikListe && <Bant ton="uyari" rol="note">{`${String(hepsi.length)} / ${String(firmalar.data?.toplam)} firma gösteriliyor. Listede olmayan firmayı üstteki genel aramadan bulun.`}</Bant>}
        {adresSuzgecleri.length > 0 && (
          <div className="tc-mt-adres-suzgec" role="group" aria-label="Bağlantıdan gelen süzgeç">
            {adresSuzgecleri.map((x) => <Dugme key={x.ad} simge="x" aria-label={`${x.metin} süzgecini kaldır`} onClick={() => { adresSuzgeciKaldir(x.ad); }}>{x.metin}</Dugme>)}
          </div>
        )}
        {firmalar.isError ? (
          <DurumKutusu durum="hata" mesaj={hataIletisi(firmalar.error, 'Firmalar alınamadı')} yenile={() => { void firmalar.refetch(); }} />
        ) : (
          <Tablo
            etiket="Firmalar" kip="kayit" kisa={kisaFirma(uyari)} sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(f) => f.id} satirSec={(f) => { seciliYaz(f.id); }}
            yukleniyor={firmalar.isPending} siralama={l.siralama} siralamaDegistir={l.siralamaDegistir} izgara={l.izgara}
            sayfalama={{ sayfa, sayfaBoyu: SAYFA_BOYU, toplam: l.satirlar.length, degistir: sayfaYaz }}
            arac={{
              arama: { deger: ara, degistir: araYaz, etiket: 'Firmalarda ara', yerTutucu: 'Ad, kod, vergi no, telefon, il ya da yaptığı iş' },
              suzgec: {
                etiket: 'Firma türü', secili: suzgec, sec: (d) => { sec(FIRMA_SUZGECLERI.find((s) => s === d) ?? 'hepsi'); },
                secenekler: FIRMA_SUZGECLERI.map((s) => ({ deger: s, baslik: firmalar.data ? `${SUZGEC_ADI[s]} ${String(sayilar[s])}` : SUZGEC_ADI[s] })),
              },
              gorunum: l.gorunum,
              ...(yazabilir ? { secenekler: [{ anahtar: 'logo', baslik: 'Logo\'da ara', simge: 'search' as const, sec: () => { logoAramaYaz(aranan); } }] } : {}),
            }}
            bosMesaj={eksikListe && aranan !== '' ? 'Listenin tamamı yüklenmedi; bu firma gösterilmeyenler arasında olabilir. Üstteki genel aramadan bakın.'
              : aranan !== '' ? `"${aranan}" için ${SUZGEC_ADI[suzgec]} süzgecinde firma yok.` : hepsi.length === 0 ? 'Henüz firma yok.' : 'Bu süzgece uyan firma yok.'}
            bosEylem={(
              <span className="tc-mt-bos-eylem">
                {disarida.map((x) => <Dugme key={x.s} onClick={() => { l.suzgeciTemizle(); sec(x.s); }}>{`${SUZGEC_ADI[x.s]} içinde ${String(x.sayi)} sonuç`}</Dugme>)}
                {l.suzuluyor && <Dugme simge="x" onClick={l.suzgeciTemizle}>Sütun süzgeçlerini temizle</Dugme>}
                {disarida.length === 0 && baglantiyaTakilan > 0 && <Dugme simge="x" onClick={() => { adresSuzgeciKaldir('kategori', 'sektor'); }}>{`Bağlantı süzgeci olmadan ${String(baglantiyaTakilan)} sonuç`}</Dugme>}
                {yazabilir && aranan !== '' && baglantiyaTakilan === 0 && <Dugme simge="plus" onClick={() => { yeniYaz({ ad: aranan }); }}>Yeni firma olarak aç</Dugme>}
              </span>
            )}
          />
        )}
      </Kart>
      {secili !== null && (
        <FirmaAyrinti id={secili} yeniAcildi={secili === yeniAcilan} sira={{ yer, toplam: l.satirlar.length, git }} kapat={() => { yeniAcilanYaz(null); seciliYaz(null); }} />
      )}
      {yazabilir && baglanan !== null && <LogoBaglaPenceresi id={baglanan} kapat={() => baglananYaz(null)} />}
      {yazabilir && logoArama !== null && (
        <LogoAramaPenceresi metin={logoArama} kapat={() => logoAramaYaz(null)} formaAl={(c) => { logoAramaYaz(null); yeniYaz({ ad: '', logodan: c }); }} baglandi={(f) => { kartAc(f.id); }} />
      )}
      {yazabilir && yeni !== null && (
        <FirmaFormu
          artArda baslik={YENI_BASLIK[suzgec]} varsayilan={suzgecIliskisi(suzgec)} ilkAd={yeni.ad} logodan={yeni.logodan}
          kapat={() => { yeniYaz(null); }}
          kaydedildi={(f) => { yeniAcilanYaz(f.id); kartAc(f.id); }}
          varOlan={{ etiket: 'Kartı aç', yap: (f) => { kartAc(f.id); } }}
        />
      )}
    </section>
  );
}
