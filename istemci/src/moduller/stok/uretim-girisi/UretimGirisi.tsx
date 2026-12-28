import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { UretimGirisiCevabi, UretimGirisiEmri, UretimGirisiKaydi, UretimGirisiKayitlariCevabi, UretimGirisiOperasyonu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { TOPLAM_TURLERI, URETIM_GIRISI_ARAMA_SINIRI, URETIM_GIRISI_SORUN_ADLARI, type HucreTuru, type UretimGirisiSuzgeci } from '#paylasilan/sozlesme/uretim-girisi-sabitleri.ts';
import { Dugme, DurumKutusu, FiltreCipleri, Pencere, Rozet, Tablo, useTelefon, Yenile, type RozetTonu, type Sutun } from '../../../ortak/arayuz/index.ts';
import { sayiYaz } from '../../../ortak/arayuz/durum.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { zamanMetni } from '../../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from '../anahtarlar.ts';
import { AdetHucresi, KilitliAdet } from './AdetHucresi.tsx';
import { azalmaKilidi, bitirebilir, hucreAdi, hucreKilidi, kilitNedenleri } from './hucre.ts';
import { KontrolPenceresi } from './KontrolPenceresi.tsx';
import { bitirilecekler, degisiklikler, taslagaYaz, taslagiTazele, taslaktaBitir, taslaktanCikar, type Taslak } from './taslak.ts';
import './uretim-girisi.css';

// 4770 D1: her emir bir satır, altında operasyonları; operasyonda gelen, fasona giden, sağlam ya da dönen, hurda, kalan ve varsa tek sorun.
// Kişi doğru toplamı hücreye yazar; ekleme mi düzeltme mi olduğunu ve stokta ne değişeceğini sunucu bulur. Süzgeç, arama ve sayfa sunucudadır.
const CIPLER: readonly { deger: UretimGirisiSuzgeci; ad: string }[] = [
  { deger: 'hepsi', ad: 'Tümü' }, { deger: 'sorunlu', ad: 'Sorunlu' }, { deger: 'kalan', ad: 'Kalanı var' }, { deger: 'fason', ad: 'Fason' }, { deger: 'smartes', ad: 'SmartES' },
];
const DURUM: Readonly<Record<UretimGirisiOperasyonu['durum'], readonly [string, RozetTonu]>> = { bekliyor: ['Bekliyor', 'pasif'], calisiyor: ['Çalışıyor', 'bilgi'], tamam: ['Tamam', 'tamam'] };
const KAYIT_ADI: Readonly<Record<UretimGirisiKaydi['tur'], string>> = {
  saglam: 'Sağlam', hurda: 'Hurda', 'karar-bekliyor': 'Kalite kararı bekliyor', red: 'Reddedildi', hatali: 'Hatalı ayrıldı', giden: 'Fasona giden', donen: 'Fasondan dönen', 'donen-hurda': 'Hasarlı dönen',
};
const KAYNAK_ADI: Readonly<Record<NonNullable<UretimGirisiKaydi['kaynak']>, string>> = { terminal: 'Terminal', elle: 'Elle', smartes: 'SmartES', gecmis: 'Geçmiş giriş', telafi: 'SmartES telafisi', fason: 'Fason' };
const ARAMA_BEKLEME_MS = 300;

interface Satir { emir: UretimGirisiEmri; op: UretimGirisiOperasyonu | null }
// Emir satırında operasyona ait hücre boş kalır; çizgi "değer yok" demektir.
const BOS = <span />;
const YOK = <span className="ug-yok">—</span>;
const adet = (n: number | null): ReactNode => (n === null ? YOK : sayiYaz(n));
const firmada = (o: UretimGirisiOperasyonu): number => (o.fason ? Math.max(0, (o.giden ?? 0) - (o.saglam ?? 0) - (o.hurda ?? 0)) : 0);
const isaretli = (n: number): string => (n > 0 ? `+${sayiYaz(n)}` : sayiYaz(n));
const telafiMetni = (t: { saglam: number; hurda: number }): string => TOPLAM_TURLERI.filter((x) => t[x] !== 0).map((x) => `${isaretli(t[x])} ${hucreAdi(false, x)}`).join(', ');
const denetlenmeyen = (e: UretimGirisiEmri): number => (e.operasyonlar.length === 0 ? 1 : e.operasyonlar.filter((o) => o.denetlenmedi !== null).length);
const yerMetni = (o: UretimGirisiOperasyonu): string => [o.yer ?? (o.fason ? 'Firma seçilmedi' : 'İstasyon yok'), o.makine, o.smartes ? 'SmartES' : null].filter(Boolean).join(' · ');

export function UretimGirisi({ ara }: { ara: string }) {
  // Sorun yokken Sorunlu boş gelir; giriş yapılacak emirler görünsün diye liste süzgeçsiz açılır.
  const [suzgec, suzgecYaz] = useState<UretimGirisiSuzgeci>('hepsi');
  // Sayfanın üst aramasından gelen metin tablo aramasına yazılır; yazarken her harfte istek gitmez.
  const [arama, aramaYaz] = useState(ara);
  const [giden, gidenYaz] = useState(ara);
  const [sayfa, sayfaYaz] = useState(1);
  useEffect(() => { aramaYaz(ara); }, [ara]);
  useEffect(() => {
    const yeni = arama.trim().slice(0, URETIM_GIRISI_ARAMA_SINIRI);
    if (yeni === giden) return undefined;
    const z = setTimeout(() => { gidenYaz(yeni); sayfaYaz(1); }, ARAMA_BEKLEME_MS);
    return () => { clearTimeout(z); };
  }, [arama, giden]);
  // null: kişi henüz aç-kapa yapmadı, ilk emir açık gelir.
  const [acik, acikYaz] = useState<ReadonlySet<string> | null>(null);
  const [secili, seciliYaz] = useState<UretimGirisiOperasyonu | null>(null);
  const yetki = useYetki();
  const [yazilan, yazilanYaz] = useState<Taslak>({});
  const [kontrol, kontrolYaz] = useState(false);

  const sorgu = useQuery({
    queryKey: anahtarlar.liste('uretim-girisi', { suzgec, ara: giden, sayfa }),
    queryFn: () => api.get<UretimGirisiCevabi>(`/stok/uretim-girisi-tablosu?${new URLSearchParams({ suzgec, sayfa: String(sayfa), ...(giden === '' ? {} : { ara: giden }) }).toString()}`),
    placeholderData: keepPreviousData,
  });
  const yazar = yetki.var('uretim-emirleri.uretim-ekle');
  const acar = yetki.var('terminal.uret');
  const c = useMemo(() => (sorgu.data === undefined ? undefined : { ...sorgu.data, satirlar: sorgu.data.satirlar.map((e) => (yazar && !acar ? bitmisiKilitle(e) : e)) }), [sorgu.data, yazar, acar]);
  const taslak = useMemo(() => taslagiTazele(yazilan, c?.satirlar ?? []), [yazilan, c]);
  if (c === undefined) {
    return sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} mesaj="Üretim girişi alınamadı." yenile={() => { void sorgu.refetch(); }} /> : <DurumKutusu durum="yukleniyor" />;
  }
  const acikOlan = acik ?? new Set(c.satirlar.slice(0, 1).map((e) => String(e.emirId)));
  const acKapa = (k: string) => { const y = new Set(acikOlan); if (!y.delete(k)) y.add(k); acikYaz(y); };
  const denetlenmedi = c.denetlenmeyen > 0 ? `${sayiYaz(c.denetlenmeyen)} operasyon denetlenemedi` : null;
  const sayi = degisiklikler(taslak).length + bitirilecekler(taslak).length;
  const bos = giden !== '' ? 'Aramaya uyan emir yok.' : suzgec === 'sorunlu' ? ['Eksik ya da çelişkili üretim yok', denetlenmedi].filter(Boolean).join('; ') + '.' : suzgec === 'hepsi' ? 'Açık üretim emri yok.' : 'Bu süzgeçte emir yok.';

  return (
    <div className="ug">
      <Yenile sorgu={sorgu} ad="Üretim girişi" />
      {sorgu.isError && <DurumKutusu durum="hata" hata={sorgu.error} mesaj="Üretim girişi yenilenemedi." yenile={() => { void sorgu.refetch(); }} />}
      <Tablo<Satir> etiket="Üretim girişi" kip="kayit" sutunlar={SUTUNLAR({ acik: acikOlan, yetkiVar: yetki.var, taslak, yaz: yazar ? (emir, op, tur, yeni) => { yazilanYaz(taslagaYaz(taslak, emir, op, tur, yeni)); } : null,
        bitir: yazar ? (emir, op) => { yazilanYaz(taslaktaBitir(taslak, emir, op)); } : null })} satirlar={c.satirlar.map((emir) => ({ emir, op: null }))}
        satirAnahtari={(s) => (s.op === null ? String(s.emir.emirId) : `op${String(s.op.isEmriId)}`)}
        satirSec={(s) => { if (s.op === null) acKapa(String(s.emir.emirId)); else seciliYaz(s.op); }}
        altSatirlar={(s) => (s.op === null && s.emir.operasyonlar.length > 0 ? s.emir.operasyonlar.map((op) => ({ emir: s.emir, op })) : null)}
        acikSatir={{ acik: acikOlan, degistir: acKapa }}
        serit={(s) => ((s.op === null ? s.emir.sorunSayisi > 0 : s.op.sorun !== null && !s.op.sorun.bilgi) ? 'uyari' : null)}
        satirTuru={(s) => (s.op === null ? 'emir' : s.op.fason ? 'fason' : 'uretim')}
        bosMesaj={bos} mesgul={sorgu.isPlaceholderData}
        sayfalama={{ sayfa: c.sayfa, sayfaBoyu: c.sayfaBoyu, toplam: c.toplam, degistir: sayfaYaz, etiket: 'Üretim girişi sayfaları' }}
        arac={{
          sol: <>
            <FiltreCipleri etiket="Göster" secenekler={CIPLER.map((x) => ({ deger: x.deger, baslik: `${x.ad} (${sayiYaz(c.sayilar[x.deger])})` }))} secili={suzgec} sec={(z) => { suzgecYaz(z); sayfaYaz(1); }} />
            <span className="ug-sayac" role="status">{[`${sayiYaz(c.sorun)} sorun`, denetlenmedi].filter(Boolean).join(', ')}</span>
          </>,
          arama: { deger: arama, degistir: aramaYaz, etiket: 'Üretim girişinde ara', yerTutucu: 'Emir, parça, firma' },
        }} />
      {sayi > 0 && (
        <div className="ug-cubuk" role="region" aria-label="Kaydedilmemiş değişiklikler">
          <span><b>{sayi} değişiklik</b> kaydedilmedi</span>
          <span className="ug-cubuk-dugmeler">
            <Dugme simge="x" onClick={() => { yazilanYaz({}); }}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="check" onClick={() => { kontrolYaz(true); }}>Kontrol et</Dugme>
          </span>
        </div>
      )}
      {kontrol && sayi > 0 && (
        <KontrolPenceresi taslak={taslak} kapat={() => { kontrolYaz(false); }} cikar={(isEmriId, tur) => { yazilanYaz(taslaktanCikar(taslak, isEmriId, tur)); }}
          tazele={(e) => { yazilanYaz(taslagiTazele(taslak, e)); }} kaydedildi={() => { kontrolYaz(false); yazilanYaz({}); }} />
      )}
      {secili !== null && <KayitPenceresi secili={secili} kilitler={yazar ? kilitNedenleri(secili, yetki.var) : []} kapat={() => { seciliYaz(null); }} />}
    </div>
  );
}

// Satıra basmak kayıt penceresini açar; bağlantıya basınca o açılmaz.
const YAZILAMAYAN_SAYFASI = '/smartes/onay-bekleyenler';
function SorunYazisi({ emirId, sorun, smartesGorur }: { emirId: number; sorun: NonNullable<UretimGirisiOperasyonu['sorun']>; smartesGorur: boolean }) {
  // Dokunmatikte ipucu okunmaz: telefonda nedenin tamamı yazılır.
  const telefon = useTelefon();
  const ad = `${URETIM_GIRISI_SORUN_ADLARI[sorun.tur]}.`;
  const hedef = !smartesGorur ? null : sorun.tur === 'smartes-yazilamadi' ? `${YAZILAMAYAN_SAYFASI}?emir=${String(emirId)}` : sorun.tur === 'smartes-bekliyor' ? YAZILAMAYAN_SAYFASI : null;
  return (
    <span data-bilgi={sorun.bilgi ? '' : undefined} title={telefon ? undefined : sorun.ayrinti ?? undefined}>
      {hedef === null ? <b>{ad}</b> : <Link to={hedef} onClick={(o) => { o.stopPropagation(); }}><b>{ad}</b></Link>} {telefon ? sorun.ayrinti ?? sorun.metin : sorun.metin}
    </span>
  );
}

// Bitmiş operasyona ekleme onu yeniden açar; uç bunun için terminalde üretim yetkisi de ister. Yetkisi olmayan bunu yazdıktan sonra öğrenmesin.
// SmartES'in saydığı operasyon açılmaz, yetki istemez.
const BITMIS_KILIDI = 'Operasyon bitmiş; toplamını değiştirmek için terminalde üretim yetkisi gerekir.';
const bitmisiKilitle = (e: UretimGirisiEmri): UretimGirisiEmri => ({
  ...e, operasyonlar: e.operasyonlar.map((o) => (o.durum !== 'tamam' || o.smartes || o.kilit !== null ? o : { ...o, kilit: BITMIS_KILIDI, sorun: o.sorun === null ? null : { ...o.sorun, oneri: null } })),
});

// yaz ve bitir null: kişinin üretim ekleme yetkisi yoktur, sayılar düz yazıdır.
interface SutunBaglami { acik: ReadonlySet<string>; yetkiVar: ReturnType<typeof useYetki>['var']; taslak: Taslak; yaz: ((emir: UretimGirisiEmri, op: UretimGirisiOperasyonu, tur: HucreTuru, yeni: number | null) => void) | null;
  bitir: ((emir: UretimGirisiEmri, op: UretimGirisiOperasyonu) => void) | null }
function Toplam({ emir, op, tur, b }: { emir: UretimGirisiEmri; op: UretimGirisiOperasyonu; tur: HucreTuru; b: SutunBaglami }) {
  if (b.yaz === null) return adet(op[tur]);
  if (tur === 'giden' && !op.fason) return adet(op.giden);
  const kilit = hucreKilidi(op, tur, b.yetkiVar);
  if (kilit !== null) return <KilitliAdet neden={kilit}>{adet(op[tur])}</KilitliAdet>;
  const yaz = b.yaz;
  return <AdetHucresi etiket={`${emir.emirNo} OP ${String(op.opNo)} ${hucreAdi(op.fason, tur)}`} deger={op[tur]} taslak={b.taslak[op.isEmriId]?.[tur]} azalmaz={azalmaKilidi(op, tur, b.yetkiVar)}
    yaz={(yeni) => { yaz(emir, op, tur, yeni); }} />;
}
const SUTUNLAR = (b: SutunBaglami): Sutun<Satir>[] => [
  { anahtar: 'is', baslik: 'Emir ve operasyon', sabit: 'sol', hucre: ({ emir, op }) => (op === null
    ? <span className="ug-is"><b>{emir.emirNo}</b><small>{[emir.parca, `${sayiYaz(emir.adet)} adet`, emir.smartes ? 'SmartES' : null, emir.kapanista ? 'kapanış bekliyor' : null].filter(Boolean).join(' · ')}</small></span>
    : <span className="ug-is ug-op"><b>OP {op.opNo} {op.ad}</b><small>{yerMetni(op)}</small></span>) },
  { anahtar: 'durum', baslik: 'Durum', hucre: ({ emir, op }) => {
    if (op === null) {
      if (emir.sorunSayisi > 0) return <Rozet ton="uyari">{emir.sorunSayisi} sorun</Rozet>;
      return denetlenmeyen(emir) > 0 ? <Rozet ton="pasif">Denetlenmedi</Rozet> : <Rozet ton="tamam" gorunum="cizgi">Sorun yok</Rozet>;
    }
    const [ad, ton] = DURUM[op.durum];
    return <span className="ug-durum"><Rozet ton={ton}>{op.fason && op.durum === 'calisiyor' ? 'Fasonda' : ad}</Rozet>{op.sorun !== null && <small data-bilgi={op.sorun.bilgi ? '' : undefined}>{URETIM_GIRISI_SORUN_ADLARI[op.sorun.tur]}</small>}{op.acikTelafi !== null && <small data-bilgi="">SmartES’e girilecek var</small>}{op.bitirilmedi && <small data-bilgi="">Bitirilmedi</small>}</span>;
  } },
  { anahtar: 'gelen', baslik: 'Gelen', hizala: 'sag', kartta: true, hucre: ({ op }) => (op === null ? BOS : adet(op.gelen)) },
  { anahtar: 'giden', baslik: 'Fasona giden', hizala: 'sag', kartta: true, hucre: ({ emir, op }) => (op === null ? BOS : <Toplam emir={emir} op={op} tur="giden" b={b} />) },
  { anahtar: 'saglam', baslik: 'Sağlam / dönen', hizala: 'sag', kartta: true, hucre: ({ emir, op }) => (op === null
    ? <span className="ug-sayi"><b>{adet(emir.biten)} / {sayiYaz(emir.adet)}</b><small>biten</small></span> : <Toplam emir={emir} op={op} tur="saglam" b={b} />) },
  { anahtar: 'hurda', baslik: 'Hurda', hizala: 'sag', kartta: true, hucre: ({ emir, op }) => (op === null ? BOS
    : <span className="ug-sayi"><Toplam emir={emir} op={op} tur="hurda" b={b} />{(op.ayrilan ?? 0) > 0 && <small>{sayiYaz(op.ayrilan!)} ayrılan</small>}</span>) },
  { anahtar: 'kalan', baslik: 'Kalan', hizala: 'sag', kartta: true, hucre: ({ op }) => (op === null ? BOS
    : <span className="ug-sayi"><b data-eksi={(op.kalan ?? 0) < 0 ? '' : undefined}>{adet(op.kalan)}</b>{firmada(op) > 0 && <small>{sayiYaz(firmada(op))} firmada</small>}</span>) },
  { anahtar: 'sorun', baslik: 'Sorun', kartTamSatir: true, kartta: true, hucre: ({ emir, op }) => {
    if (op !== null) {
      // Yazılan toplam kaydedilene dek sorun eski sayılara göredir.
      const taslak = b.taslak[op.isEmriId];
      if (taslak !== undefined) return <span className="ug-sorun"><small>{taslak.bitir === true ? 'Bitirilecek, henüz kaydedilmedi' : 'Yazdınız, henüz kaydedilmedi'}</small></span>;
      const oneri = op.sorun?.oneri ?? null;
      const yaz = b.yaz;
      return op.sorun === null && op.denetlenmedi === null && op.acikTelafi === null && op.katilacak === null && !op.bitirilmedi ? BOS : (
        <span className="ug-sorun">
          {op.sorun !== null && <SorunYazisi emirId={emir.emirId} sorun={op.sorun} smartesGorur={b.yetkiVar('sayfa.smartes')} />}
          {oneri !== null && yaz !== null && <Dugme simge="edit" onClick={(o) => { o.stopPropagation(); yaz(emir, op, 'saglam', oneri); }}>Sağlamı {sayiYaz(oneri)} yap</Dugme>}
          {op.katilacak !== null && <span data-bilgi="">{op.katilacak.metin}</span>}
          {op.bitirilmedi && <span data-bilgi="">Adedi tamam, bitirilmedi.</span>}
          {op.bitirilmedi && b.bitir !== null && bitirebilir(op.fason, b.yetkiVar) && <Dugme simge="check" aria-label={`${emir.emirNo} OP ${String(op.opNo)} bitir`} onClick={(o) => { o.stopPropagation(); b.bitir?.(emir, op); }}>Bitir</Dugme>}
          {op.acikTelafi !== null && <small>SmartES’e girilmesi beklenen: {telafiMetni(op.acikTelafi)}</small>}
          {op.denetlenmedi !== null && <small>Denetlenmedi: {op.denetlenmedi}</small>}
        </span>
      );
    }
    if (emir.operasyonlar.length === 0) return <span className="ug-sorun"><small>Denetlenmedi: operasyon yok</small></span>;
    const l = emir.operasyonlar.flatMap((o) => (o.sorun === null || o.sorun.bilgi ? [] : [`OP ${String(o.opNo)} ${URETIM_GIRISI_SORUN_ADLARI[o.sorun.tur].replace(/^(?!SmartES)./, (h) => h.toLocaleLowerCase('tr'))}`]));
    l.push(...emir.operasyonlar.flatMap((o) => (o.bitirilmedi ? [`OP ${String(o.opNo)} bitirilmedi`] : [])));
    return l.length === 0 || b.acik.has(String(emir.emirId)) ? BOS : <span className="ug-sorun"><small>{l.join(', ')}</small></span>;
  } },
];

// Dokunmatikte ipucu okunmadığı için hücrenin kilidi ve sorunun tam nedeni burada da yazar. Kayıtların toplamı satırdan iki yerde ayrılır:
// bitmiş operasyonda satır kapanış adedini gösterir; kola ayrılan hatalı parça kayıtlardadır, satırın "ayrılan"ında değildir.
function farkNotu(op: UretimGirisiOperasyonu, kayitlar: readonly UretimGirisiKaydi[], kilitler: readonly string[]): string[] {
  const toplam = (...turler: UretimGirisiKaydi['tur'][]): number => kayitlar.filter((k) => turler.includes(k.tur)).reduce((n, k) => n + k.adet, 0);
  const saglam = toplam('saglam');
  const ayrilan = toplam('karar-bekliyor', 'red', 'hatali');
  return [
    !op.fason && op.durum === 'tamam' && saglam !== (op.saglam ?? 0) ? `Kayıtların sağlam toplamı ${sayiYaz(saglam)}, tabloda ${sayiYaz(op.saglam ?? 0)} yazar: bitmiş operasyonda kapanış adedi geçerlidir.` : null,
    !op.fason && ayrilan > (op.ayrilan ?? 0) ? `Ayrılan ${sayiYaz(ayrilan)} parçanın ${sayiYaz(ayrilan - (op.ayrilan ?? 0))} adedi hatalı parça koluna geçti; tabloda bu operasyonda sayılmaz.` : null,
    op.sorun?.ayrinti ?? null,
    op.katilacak?.metin ?? null,
    ...kilitler,
  ].filter((x) => x !== null);
}

const KIP_ADI = { gelecek: 'SmartES’e sonra girilecek', kalici: 'SmartES’e girilmeyecek' } as const;
function Telafiler({ telafiler }: { telafiler: UretimGirisiKayitlariCevabi['telafiler'] }) {
  return (
    <section className="ug-telafiler">
      <h3>SmartES’ten farklı yazılanlar</h3>
      <ul className="ug-kayitlar">
        {telafiler.map((t) => (
          <li key={t.id}>
            <span className="ug-kayit-adet">{isaretli(t.adet)}</span>
            <span className="ug-kayit-ne">
              <b>{KAYIT_ADI[t.tur]}, {KIP_ADI[t.kip]}{t.acik === t.adet ? '' : t.acik === 0 ? '; kapandı' : `; ${isaretli(t.acik)} ${t.kip === 'gelecek' ? 'hâlâ bekleniyor' : 'duruyor'}`}</b>
              <small>{[zamanMetni(t.zaman), t.kisi, t.neden].join(' · ')}</small>
              {t.kapanislar.map((k) => <small key={k.zaman}>{zamanMetni(k.zaman)}: {isaretli(k.adet)} {k.sayim === null ? 'toplam yeniden değiştirilince geri alındı' : `SmartES’in ${isaretli(k.sayim)} adetlik sayımıyla kapandı`}</small>)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function KayitPenceresi({ secili, kilitler, kapat }: { secili: UretimGirisiOperasyonu; kilitler: readonly string[]; kapat: () => void }) {
  const { isEmriId } = secili;
  const sorgu = useQuery({
    queryKey: anahtarlar.ayrinti('uretim-girisi-kayitlari', isEmriId),
    queryFn: () => api.get<UretimGirisiKayitlariCevabi>(`/stok/uretim-girisi-tablosu/${String(isEmriId)}/kayitlar`),
  });
  const c = sorgu.data;
  return (
    <Pencere acik kapat={kapat} baslik={c === undefined ? 'Operasyon kayıtları' : `${c.emirNo} OP ${String(c.opNo)} ${c.ad}: kayıtlar`} alt={<Dugme onClick={kapat}>Kapat</Dugme>}>
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && <DurumKutusu durum="hata" hata={sorgu.error} mesaj={hataIletisi(sorgu.error, 'Kayıtlar alınamadı.')} yenile={() => { void sorgu.refetch(); }} />}
      {c?.kayitlar.length === 0 && <DurumKutusu durum="bos" mesaj="Bu operasyonda henüz kayıt yok." />}
      {c !== undefined && c.kayitlar.length > 0 && (
        <ul className="ug-kayitlar">
          {c.kayitlar.map((k) => (
            <li key={k.anahtar}>
              <span className="ug-kayit-adet">{sayiYaz(k.adet)}</span>
              <span className="ug-kayit-ne"><b>{KAYIT_ADI[k.tur]}{k.duzeltme ? ' (düzeltme)' : ''}</b><small>{[zamanMetni(k.zaman), k.kaynak === null ? null : KAYNAK_ADI[k.kaynak], k.kisi, k.firmaNotu].filter(Boolean).join(' · ')}</small></span>
            </li>
          ))}
        </ul>
      )}
      {c !== undefined && c.telafiler.length > 0 && <Telafiler telafiler={c.telafiler} />}
      {c !== undefined && farkNotu(secili, c.kayitlar, kilitler).map((x) => <p key={x} className="ug-not">{x}</p>)}
    </Pencere>
  );
}
