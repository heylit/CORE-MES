import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Ayar, AyarDegistirGovdesi, AyarlarCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import type { AcilisTuru, Etki, GecisHizi, HareketSeviyesi } from '#paylasilan/sozlesme/ayarlar.ts';
import { AcKapa, AcilisOnizleme, Bant, Dugme, DurumKutusu, Kart, Rozet, Simge, useBildirim } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { usePerformans } from '../../ortak/veri/gorunum.ts';
import { useKurumLogosu } from '../../ortak/veri/kurum-logosu.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EtkiOnizleme } from './EtkiOnizleme.tsx';
import { gorulenDeger } from './gorulen.ts';
import { AYAR_YAZMA } from './useAyarKaydi.tsx';
import './gorunum.css';

// Etki anahtarları (kart 2086) aynı sekmede Etkileşim kartındadır; Genel'e düşmez.
// Sıra karttaki sıradır; sözleşmedeki her etki bir gruptadır (GorunumAyarlari.test.tsx).
const ETKI_GRUPLARI = [
  { ad: 'Pencere ve menü', etkiler: ['pencere-kayma', 'pencere-cekme', 'menu-gecis', 'sekme-cizgi', 'bildirim-kayma'] },
  { ad: 'Tablo ve grafik', etkiler: ['grafik-hareket', 'deger-balonu', 'tablo-iskelet', 'canli-vurgu', 'toplu-islem', 'yapiskan-baslik'] },
  { ad: 'Düğme ve form', etkiler: ['dalga', 'kaydedildi', 'hata-odagi', 'kopyala', 'kisayol-yardimi'] },
  { ad: 'Hız', etkiler: ['yukleme-cizgisi', 'takilma-korumasi'] },
] as const satisfies readonly { ad: string; etkiler: readonly Etki[] }[];
const ETKI_SIRASI = ETKI_GRUPLARI.flatMap((g): readonly (typeof ETKI_GRUPLARI)[number]['etkiler'][number][] => g.etkiler);
export const ETKI_ANAHTARLARI = ETKI_SIRASI.map((e) => `kabuk.etki-${e}` as const);
export const GORUNUM_ANAHTARLARI = ['kabuk.hareket', 'kabuk.gecis-hizi', 'kabuk.acilis', 'kabuk.acilis-suresi', ...ETKI_ANAHTARLARI] as const;

const HAREKETLER: readonly { deger: HareketSeviyesi; ad: string; aciklama: string }[] = [
  { deger: 'kapali', ad: 'Kapalı', aciklama: 'Hiç geçiş, animasyon ve bulanıklık yok; açılış gösterisi de oynamaz. Takılan cihaz için.' },
  { deger: 'sade', ad: 'Sade', aciklama: '120 ms solma. En hafif; zayıf cihaz ve yoğun ekran için.' },
  { deger: 'orta', ad: 'Orta', aciklama: '180 ms solma ve hafif kayma. Önerilen.' },
  { deger: 'cesur', ad: 'Cesur', aciklama: '240 ms, sayfa geçişinde sarı tarama çizgisi, yaylı paneller.' },
  { deger: 'ultra', ad: 'Ultra', aciklama: '300 ms 3B derinlik ve bulanıklık. Güçlü bilgisayar için.' },
];

const GECISLER: readonly { deger: GecisHizi; ad: string; aciklama: string }[] = [
  { deger: 'hizli', ad: 'Hızlı', aciklama: 'Süreler yüzde 40 kısa. Hızlı çalışan ekip için.' },
  { deger: 'normal', ad: 'Normal', aciklama: 'Hareket dilinin kendi süreleri. Önerilen.' },
  { deger: 'yavas', ad: 'Yavaş', aciklama: 'Süreler 1,8 kat uzun. Geçişi izlemek ve sunum için.' },
];

const SURE_EN_AZ = 0.5, SURE_EN_COK = 5, SURE_VARSAYILAN = 2;
const saniye = (s: number): string => `${s.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} sn`;

const ACILISLAR: readonly { deger: AcilisTuru; ad: string; aciklama: string; simge: SimgeAdi }[] = [
  { deger: 'yok', ad: 'Kapalı', aciklama: 'Girişten sonra gösteri yok.', simge: 'x' },
  { deger: 'tezgah', ad: 'Tezgah kalkışı', aciklama: 'Logo satır satır talaşla işlenir, kontur ince takımla geçilir.', simge: 'tool' },
  { deger: 'talas', ad: 'Talaş montajı', aciklama: 'Talaşlar dört yandan girdap gibi gelip logoyu kurar.', simge: 'layers' },
  { deger: 'lazer', ad: 'Lazer kesim', aciklama: 'Işın konturu keser, sac düşer, logo soğur.', simge: 'bolt' },
  { deger: 'cmm', ad: 'Ölçüm (CMM)', aciklama: 'Prob noktaları ölçer, ölçüler çizilir, KABUL damgası basılır.', simge: 'target' },
  { deger: 'dokum', ad: 'Döküm', aciklama: 'Erimiş metal kalıbı doldurur, soğuyarak logo olur.', simge: 'sun' },
  { deger: '3b', ad: '3B ekstrüzyon', aciklama: 'Logo derinlikle döner, öne gelip parlar.', simge: 'cube' },
  { deger: 'rastgele', ad: 'Rastgele', aciklama: 'Her gösteride altısından biri.', simge: 'rotate' },
];

// Küçük sayfa taslağı: kart kendi seviyesini taşır (data-hareket), tasarım değişkenleri yalnız bu kutuda o seviyeye geçer.
// Anahtar değişince taslak yeniden kurulur ve giriş hareketi baştan oynar.
function HareketOnizleme({ seviye, hiz, tur }: { seviye: HareketSeviyesi; hiz: GecisHizi; tur: number }) {
  return (
    <div className="tc-gorunum-onizleme" data-hareket={seviye} data-gecis-hizi={hiz} aria-hidden="true" key={tur}>
      <span className="tc-gorunum-tarama" />
      <span className="tc-gorunum-baslik" />
      <span className="tc-gorunum-satir" />
      <span className="tc-gorunum-satir" />
      <span className="tc-gorunum-satir" />
    </div>
  );
}

const hareketAzaltilmis = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

type EtkiAyari = Extract<Ayar, { tur: 'boolean' }>;

// Her satırda etkinin küçük sahnesi vardır; satırın üstüne gelince ya da Dene ile oynar. Anahtar kapalıyken de oynar: ayarı değil etkiyi anlatır.
function EtkiListesi({ ayarlar, bekliyor, durgun, degistir }: {
  ayarlar: readonly EtkiAyari[]; bekliyor: boolean; durgun: string | null; degistir: (anahtar: string, acik: boolean) => void;
}) {
  const [turlar, turlariYaz] = useState<Partial<Record<Etki, number>>>({});
  const [denenen, denenenYaz] = useState<Etki | null>(null);
  const oynat = (etki: Etki) => { turlariYaz((t) => ({ ...t, [etki]: (t[etki] ?? 0) + 1 })); };
  return (
    <div className="tc-etki-liste">
      {ETKI_GRUPLARI.map((g) => (
        <section key={g.ad}>
          <h3 className="tc-etki-grup">{g.ad}</h3>
          <ul className="tc-ayarlar" aria-label={g.ad}>
            {g.etkiler.map((etki) => {
              const a = ayarlar.find((x) => x.anahtar === `kabuk.etki-${etki}`);
              if (a === undefined) return null;
              const acik = a.deger ?? true;
              return (
                <li key={etki} className="tc-etki-satir" data-kapali={acik ? undefined : ''} onMouseEnter={() => { oynat(etki); }}>
                  <EtkiOnizleme etki={etki} tur={turlar[etki] ?? 0} />
                  <div className="tc-ayar-metin">
                    <p className="tc-ayar-baslik">{a.baslik}</p>
                    <p className="tc-ayar-aciklama">{a.aciklama}</p>
                  </div>
                  <Dugme simge="play" aria-label={`Dene: ${a.baslik}`} onClick={() => { denenenYaz(etki); oynat(etki); }}>Dene</Dugme>
                  <AcKapa etiket={a.baslik} acik={acik} disabled={bekliyor} degistir={(yeni) => { degistir(a.anahtar, yeni); }} />
                  {durgun !== null && denenen === etki && <p className="tc-etki-neden" role="status">{durgun}</p>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

// Hareket dili ve açılış gösterisi kartlarla seçilir; seçim hemen kaydedilir ve kabuğa yansır. Yetki Sistem Ayarları'nınkidir.
export function GorunumAyarlari() {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [performans] = usePerformans();
  const logo = useKurumLogosu();
  const liste = useQuery({ queryKey: anahtarlar.liste, queryFn: () => api.get<AyarlarCevabi>('/ayarlar') });
  const [oynat, oynatYaz] = useState<Record<string, number>>({});
  const [onizlenen, onizlenenYaz] = useState<AcilisTuru | null>(null);
  const onizlemeBitti = useCallback(() => { onizlenenYaz(null); }, []);

  const degistir = useMutation({
    mutationKey: AYAR_YAZMA,
    mutationFn: ({ anahtar, deger }: { anahtar: string; deger: string | number | boolean }) =>
      api.post<Ayar>(`/ayarlar/${encodeURIComponent(anahtar)}/degistir`, { deger, beklenen: gorulenDeger(istemci, anahtar) } satisfies AyarDegistirGovdesi),
    onSuccess: (guncel) => {
      istemci.setQueryData<AyarlarCevabi>(anahtarlar.liste, (onceki) =>
        onceki && { ayarlar: onceki.ayarlar.map((a) => (a.anahtar === guncel.anahtar ? guncel : a)) });
      void istemci.invalidateQueries({ queryKey: ortakAnahtarlar.gorunum });
      bildir('tamam', 'Görünüm kaydedildi.');
    },
    onError: (hata) => {
      bildir('hata', hataIletisi(hata, 'Görünüm kaydedilemedi.'));
      if (hata instanceof ApiHatasi && hata.durum === 409) void istemci.invalidateQueries({ queryKey: anahtarlar.liste });
    },
  });

  const deger = (anahtar: string): string | null => {
    const ayar = liste.data?.ayarlar.find((a) => a.anahtar === anahtar);
    return ayar?.tur === 'secim' ? ayar.deger : null;
  };
  const hareket = deger('kabuk.hareket');
  const acilis = deger('kabuk.acilis');
  const hiz = (deger('kabuk.gecis-hizi') ?? 'normal') as GecisHizi;
  const sureAyari = liste.data?.ayarlar.find((a) => a.anahtar === 'kabuk.acilis-suresi');
  const kayitliSure = sureAyari?.tur === 'sayi' && sureAyari.deger !== null ? sureAyari.deger : SURE_VARSAYILAN;
  // Kaydırıcı sürüklenirken yerel değer gösterilir; bırakınca bir kez kaydedilir.
  const [surukle, surukleYaz] = useState<number | null>(null);
  const sure = surukle ?? kayitliSure;
  const sureKaydet = () => {
    if (surukle !== null && surukle !== kayitliSure) degistir.mutate({ anahtar: 'kabuk.acilis-suresi', deger: surukle });
    surukleYaz(null);
  };
  const sec = (anahtar: string, yeni: string) => { if (deger(anahtar) !== yeni) degistir.mutate({ anahtar, deger: yeni }); };
  const etkiAyarlari = ETKI_ANAHTARLARI.map((anahtar) => liste.data?.ayarlar.find((a) => a.anahtar === anahtar))
    .filter((a): a is EtkiAyari => a?.tur === 'boolean');
  const yenidenOynat = (seviye: string) => { oynatYaz((o) => ({ ...o, [seviye]: (o[seviye] ?? 0) + 1 })); };

  const durgun = hareketAzaltilmis()
    ? `Bu cihazda animasyonlar kapalı: hareketler ve önizlemeler burada oynamaz.${navigator.userAgent.includes('Windows') ? ' Açmak için Windows Ayarları > Erişilebilirlik > Görsel efektler > Animasyon efektleri.' : ' Cihazın ayarlarından açılır.'}`
    : null;
  const uyari = durgun ?? (performans ? 'Bu cihazda performans modu açık: seçim kaydedilir, ama bu cihazda hareket sade kalır ve açılış oynamaz. Önizlemeler yine çalışır.' : null);

  if (liste.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (liste.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Ayarlar alınamadı.')} yenile={() => { void liste.refetch(); }} />;
  return (
    <>
      {uyari !== null && <Bant ton="bilgi">{uyari}</Bant>}
      <Kart baslik="Hareket dili">
        <p className="tc-ayar-aciklama">Sayfa geçişleri, paneller ve listelerin ne kadar hareketli olduğu. Karta dokununca seçilir ve herkese uygulanır.</p>
        <div className="tc-gorunum-kartlar" role="radiogroup" aria-label="Hareket dili">
          {HAREKETLER.map((h) => (
            <div key={h.deger} className="tc-gorunum-kart" data-secili={hareket === h.deger ? '' : undefined}>
              <button
                type="button"
                role="radio"
                aria-checked={hareket === h.deger}
                className="tc-gorunum-sec"
                disabled={degistir.isPending}
                onClick={() => { sec('kabuk.hareket', h.deger); yenidenOynat(h.deger); }}
                onMouseEnter={() => { yenidenOynat(h.deger); }}
              >
                <HareketOnizleme seviye={h.deger} hiz={hiz} tur={oynat[h.deger] ?? 0} />
                <span className="tc-gorunum-ad">
                  {h.ad}
                  {hareket === h.deger && <Rozet ton="tamam">Seçili</Rozet>}
                </span>
                <span className="tc-gorunum-aciklama">{h.aciklama}</span>
              </button>
              <Dugme simge="play" onClick={() => { yenidenOynat(h.deger); }}>Önizle</Dugme>
            </div>
          ))}
        </div>
      </Kart>
      <Kart baslik="Geçiş hızı">
        <p className="tc-ayar-aciklama">Seçili hareket dilinin hızı. Önizleme o dili bu hızla oynatır.</p>
        <div className="tc-gorunum-kartlar" role="radiogroup" aria-label="Geçiş hızı">
          {GECISLER.map((g) => (
            <div key={g.deger} className="tc-gorunum-kart" data-secili={hiz === g.deger ? '' : undefined}>
              <button
                type="button"
                role="radio"
                aria-checked={hiz === g.deger}
                className="tc-gorunum-sec"
                disabled={degistir.isPending}
                onClick={() => { sec('kabuk.gecis-hizi', g.deger); yenidenOynat(`hiz-${g.deger}`); }}
                onMouseEnter={() => { yenidenOynat(`hiz-${g.deger}`); }}
              >
                <HareketOnizleme seviye={(hareket ?? 'orta') as HareketSeviyesi} hiz={g.deger} tur={oynat[`hiz-${g.deger}`] ?? 0} />
                <span className="tc-gorunum-ad">
                  {g.ad}
                  {hiz === g.deger && <Rozet ton="tamam">Seçili</Rozet>}
                </span>
                <span className="tc-gorunum-aciklama">{g.aciklama}</span>
              </button>
              <Dugme simge="play" onClick={() => { yenidenOynat(`hiz-${g.deger}`); }}>Önizle</Dugme>
            </div>
          ))}
        </div>
      </Kart>
      {etkiAyarlari.length > 0 && (
        <Kart baslik="Etkileşim">
          <p className="tc-ayar-aciklama">Etkiler herkese uygulanır; biri kapatılınca o etki her ekranda kalkar. Hareket dili Kapalı ise animasyonlu olanlar ekranlarda oynamaz{durgun === null ? '; Dene yine oynatır.' : '.'}</p>
          {durgun !== null && <Bant ton="bilgi">{durgun}</Bant>}
          <EtkiListesi ayarlar={etkiAyarlari} bekliyor={degistir.isPending} durgun={durgun} degistir={(anahtar, acik) => { degistir.mutate({ anahtar, deger: acik }); }} />
        </Kart>
      )}
      <Kart baslik="Açılış gösterisi">
        <p className="tc-ayar-aciklama">Her girişte ve her çıkışta kurum logosuyla bir kez oynar; girişi ve çıkışı bekletmez, dokununca geçilir. Logo yoksa uygulama adı işlenir.</p>
        <label className="tc-gorunum-sure">
          <span className="tc-gorunum-ad">Süre: {saniye(sure)}</span>
          <input
            type="range"
            min={SURE_EN_AZ}
            max={SURE_EN_COK}
            step={0.1}
            value={sure}
            disabled={degistir.isPending}
            aria-valuetext={saniye(sure)}
            onChange={(e) => { surukleYaz(Number(e.target.value)); }}
            onPointerUp={sureKaydet}
            onKeyUp={sureKaydet}
            onBlur={sureKaydet}
          />
          <span className="tc-gorunum-aciklama">{saniye(SURE_EN_AZ)} ile {saniye(SURE_EN_COK)} arası. Gösteri bu süreye sığacak kadar hızlanır ya da yavaşlar; "Önizle" bu süreyle oynatır.</span>
        </label>
        <div className="tc-gorunum-kartlar" role="radiogroup" aria-label="Açılış gösterisi">
          {ACILISLAR.map((a) => (
            <div key={a.deger} className="tc-gorunum-kart" data-secili={acilis === a.deger ? '' : undefined}>
              <button
                type="button"
                role="radio"
                aria-checked={acilis === a.deger}
                className="tc-gorunum-sec"
                disabled={degistir.isPending}
                onClick={() => { sec('kabuk.acilis', a.deger); }}
              >
                <span className="tc-gorunum-simge"><Simge ad={a.simge} /></span>
                <span className="tc-gorunum-ad">
                  {a.ad}
                  {acilis === a.deger && <Rozet ton="tamam">Seçili</Rozet>}
                </span>
                <span className="tc-gorunum-aciklama">{a.aciklama}</span>
              </button>
              {a.deger !== 'yok' && <Dugme simge="play" onClick={() => { onizlenenYaz(a.deger); }}>Önizle</Dugme>}
            </div>
          ))}
        </div>
      </Kart>
      {onizlenen !== null && !logo.isPending && <AcilisOnizleme tur={onizlenen} sure={sure} logo={logo.data?.logo ?? null} bitti={onizlemeBitti} />}
    </>
  );
}
