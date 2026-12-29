import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { EmirCevabi, EmirKalemi, MarkalamaAdayi, ModelAdayi, NcAdayi, OgeAdaylariCevabi } from '#paylasilan/sozlesme/degisiklik-yonetimi.ts';
import { CEVAPLAR, OGE_TURU_ADLARI, type Cevap, type OgeTuru } from '#paylasilan/sozlesme/degisiklik-yonetimi-sabitleri.ts';
import { useAcilisKaydi } from '../../../ortak/veri/acilis-kaydi.ts';
import { api } from '../../../ortak/veri/api.ts';
import { KOK } from '../gosterim.tsx';
import { CokSatir, DurumKutusu, Dugme, Girdi, Kart, KayitHatasi, Rozet, Secim, useBildirim } from '../../../ortak/arayuz/index.ts';
import { useForm } from '../../../ortak/veri/form.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { yeniParcaNoOnizleme } from './emir-adimlari.ts';
import { useEmirKomutu } from './emir-veri.ts';

const CEVAP_SECENEKLERI = CEVAPLAR.map((c) => ({ deger: c, baslik: c === 'evet' ? 'Evet' : 'Hayır' }));
const malzemeMetni = (k: EmirKalemi) => k.malzeme.kod ?? `Malzeme ${k.malzeme.malzemeId}`;
// İç kimlik gösterilmez: adı bulunamayan revizyon öyle söylenir.
const etiket = (bag: EmirKalemi['eskiCizimRevizyonu']) => (bag === null ? null : bag.etiket ?? '(adı bulunamadı)');

// Prototipin ecoRevTab ve itemSheet'i. Yeni çizim ve rota revizyonu sahibi modülde açılır, burada bağlanır (1121 a).
export function RevizyonSekmesi({ emir }: { emir: EmirCevabi }) {
  if (emir.durum === 'acik') {
    return (
      <Kart baslik="Etkilenen kalemler" simge="layers">
        <ul className="dy-liste">
          {emir.kalemler.map((k) => (
            <li key={k.id}><span className="dy-kod">{malzemeMetni(k)}</span><YururluktekiRevizyonlar malzemeId={k.malzeme.malzemeId} /></li>
          ))}
        </ul>
        <p className="dy-not">Hazırlığı başlatınca yürürlükteki revizyonlar kaleme bağlanır. Taslak, yayınlanana kadar üretimi etkilemez.</p>
      </Kart>
    );
  }
  if (emir.kalemler.length === 0) return <DurumKutusu durum="bos" mesaj="Bu değişiklik emrinde kalem yok." />;
  return <div className="dy-kalemler">{emir.kalemler.map((k) => <KalemKarti key={k.id} emir={emir} kalem={k} />)}</div>;
}

// Hazırlık başlamadan öğe seçilmemiştir; yürürlükteki çizim ve rota sahiplerinden okunur.
function YururluktekiRevizyonlar({ malzemeId }: { malzemeId: number }) {
  const adaylar = useOgeAdaylari(malzemeId, true);
  if (adaylar.data === undefined) return null;
  const metin = (tur: OgeTuru) => adaylar.data.turler.find((t) => t.tur === tur)?.yururlukte?.etiket ?? 'yok';
  return <>: yürürlükteki teknik resim <span className="dy-kod">{metin('cizim')}</span>, rota <span className="dy-kod">{metin('rota')}</span></>;
}

interface KalemDegerleri {
  eskiYeniyeUyar: Cevap | null;
  yeniEskiyeUyar: Cevap | null;
  yeniParcaNo: string;
  yeniParcaAdi: string;
  ozet: string;
  // 3908: "Ne değişiyor": teknik resim ve rota için seçilen yeni revizyon kimliği ('' değişmiyor).
  yeniCizim: string;
  yeniRota: string;
  yeniPfmea: string;
  yeniKontrolPlani: string;
  // 3998: NC programı kimliğine göre seçilen onaylı sürüm ('' değişmiyor).
  nc: Readonly<Record<string, string>>;
  // 3998-5: 3B model belgesine göre seçilen yeni revizyon ('' değişmiyor; anahtar yoksa kalemde kayıtlı seçim).
  model: Readonly<Record<string, string>>;
  // 3998-6-2: markalama tanımı kimliğine göre seçilen sürüm ('' değişmiyor).
  markalama: Readonly<Record<string, string>>;
}

// Seçicide olan türler: revizyonu sahibi modülde ayrı kayıt olanlar. Öbür türler (NC, kontrol planı...) kalemde olduğu gibi kalır.
// PFMEA'nın yeni revizyonu Proses'in sıradaki yayın numarasıdır (3998-3); Proses bağlı değilse satır yoktur.
const SECILEN_TURLER = ['cizim', 'rota', 'pfmea', 'kontrol-plani'] as const satisfies readonly OgeTuru[];
type SecilenTur = (typeof SECILEN_TURLER)[number];
const ALAN: Readonly<Record<SecilenTur, 'yeniCizim' | 'yeniRota' | 'yeniPfmea' | 'yeniKontrolPlani'>> = {
  cizim: 'yeniCizim', rota: 'yeniRota', pfmea: 'yeniPfmea', 'kontrol-plani': 'yeniKontrolPlani',
};
// Sahibi bağlamadıysa (aday yok) satır yalnız kayıtlı öğe varsa görünür.
const BAGLANABILIR = new Set<SecilenTur>(['pfmea', 'kontrol-plani']);
const kalemYenisi = (kalem: EmirKalemi, tur: OgeTuru): string => String(kalem.ogeler.find((o) => o.tur === tur)?.yeni?.id ?? '');
const ncOgeleri = (kalem: EmirKalemi) => kalem.ogeler.filter((o) => o.tur === 'nc-programi' && o.yeni !== null && o.yeniSurum !== null);
const markalamaOgeleri = (kalem: EmirKalemi) => kalem.ogeler.filter((o) => o.tur === 'markalama-tanimi' && o.yeni !== null && o.yeniSurum !== null);
// Markalama tanımı (3998-6-2): düzenlerken parçanın bütün tanımları, kayıtlı halde yalnız kalemdekiler. Seçilebilen sürüm bugünkü sürüm
// (kilittekinden farklıysa ya da kilitte değilse) ve tanım kaydedilince alacağı sürümdür.
const markalamaSecimi = (d: KalemDegerleri, c: MarkalamaAdayi): string => d.markalama[String(c.tanimId)] ?? '';
function markalamaSatirlari(adaylar: readonly MarkalamaAdayi[], kalem: EmirKalemi, duzenlenir: boolean): MarkalamaAdayi[] {
  const kayitli = new Set(markalamaOgeleri(kalem).map((o) => o.yeni?.id));
  return adaylar.filter((c) => duzenlenir || kayitli.has(c.tanimId));
}
// Kalemde kayıtlı model öğesi, yeni revizyonu bu model belgesinin adaylarındandır.
const kayitliModel = (kalem: EmirKalemi, m: ModelAdayi) => kalem.ogeler.find((o) => o.tur === 'model-3b' && m.adaylar.some((a) => a.id === o.yeni?.id));
const modelSecimi = (d: KalemDegerleri, kalem: EmirKalemi, m: ModelAdayi): string =>
  d.model[String(m.belgeId)] ?? String(kayitliModel(kalem, m)?.yeni?.id ?? '');
const surumMetni = (s: number | null): string => (s === null ? 'sürüm bilinmiyor' : `s${s}`);

// NC programı aynı kimlikle sürümlenir (3998): satır, onaylı sürümü konfigürasyondakinden farklı (ya da konfigürasyonda olmayan) ya da
// onaya hazır (doğrulanmış; onayda alacağı sürüm ECO'yla önceden girer) programdır;
// kalemde kayıtlı NC öğesi de, program artık aday olmasa bile görünür.
function ncSatirlari(adaylar: readonly NcAdayi[], kalem: EmirKalemi): NcAdayi[] {
  const kayitli = new Set(ncOgeleri(kalem).map((o) => o.yeni?.id));
  return adaylar.filter((c) => kayitli.has(c.programId) || c.dogrulanan !== null || (c.onayli !== null && (!c.kilitteMi || c.kilitli !== c.onayli)));
}

function useOgeAdaylari(malzemeId: number, acik: boolean) {
  return useQuery({
    queryKey: ['degisiklik-yonetimi', 'oge-adaylari', malzemeId] as const,
    queryFn: () => api.get<OgeAdaylariCevabi>(`${KOK}/oge-adaylari/${malzemeId}`),
    enabled: acik,
  });
}

const kalemDegerleri = (kalem: EmirKalemi): KalemDegerleri => ({
  eskiYeniyeUyar: kalem.eskiYeniyeUyar, yeniEskiyeUyar: kalem.yeniEskiyeUyar,
  yeniParcaNo: kalem.yeniParcaNo ?? '', yeniParcaAdi: kalem.yeniParcaAdi ?? '', ozet: kalem.ozet,
  yeniCizim: kalemYenisi(kalem, 'cizim'), yeniRota: kalemYenisi(kalem, 'rota'), yeniPfmea: kalemYenisi(kalem, 'pfmea'), yeniKontrolPlani: kalemYenisi(kalem, 'kontrol-plani'),
  nc: Object.fromEntries(ncOgeleri(kalem).map((o) => [String(o.yeni?.id), String(o.yeniSurum)])),
  model: {},
  markalama: Object.fromEntries(markalamaOgeleri(kalem).map((o) => [String(o.yeni?.id), String(o.yeniSurum)])),
});
interface KalemKaydi { kalem: EmirKalemi; surum: number }
// Sürüm emrindir; başka kalemin kaydı da onu artırır. Kart yalnız kendi kalemi değişince eskir.
const kalemIcerigi = (k: KalemKaydi) => JSON.stringify(k.kalem);

function KalemKarti({ emir, kalem: canliKalem }: { emir: EmirCevabi; kalem: EmirKalemi }) {
  const { kayit, yeni, al } = useAcilisKaydi<KalemKaydi>({ kalem: canliKalem, surum: emir.surum }, { surumu: kalemIcerigi });
  const { kalem } = kayit;
  const yetki = useYetki();
  const { bildir } = useBildirim();
  const kaydet = useEmirKomutu(emir.id, 'kalemKaydet');
  const duzenlenir = emir.durum === 'revizyon_hazirlaniyor' && yetki.var('degisiklik-yonetimi.revizyon-hazirla');
  const tasarim = emir.sinif === 'D1' || emir.sinif === 'D2';
  const adaylar = useOgeAdaylari(kalem.malzeme.malzemeId, duzenlenir || kalem.ogeler.some((o) => o.tur === 'nc-programi' || o.tur === 'model-3b' || o.tur === 'markalama-tanimi'));
  const ncAdaylari = adaylar.data?.nc ?? null;
  const markalamaAdaylari = adaylar.data === undefined ? null : adaylar.data.markalama ?? [];
  const modelAdaylari = adaylar.data?.modeller ?? null;
  const turBilgisi = (t: SecilenTur) => adaylar.data?.turler.find((x) => x.tur === t) ?? null;
  // Kalemin öğe listesi bütünüyle yazılır: seçicideki iki tür seçimden, öbür türler kalemde olduğu gibi.
  // NC adayları geldiyse NC öğeleri NC satırlarından yazılır; gelmediyse kalemde olduğu gibi kalır.
  const seciciNc = (o: EmirKalemi['ogeler'][number]) => (o.tur === 'nc-programi' && ncAdaylari !== null) || (o.tur === 'model-3b' && modelAdaylari !== null)
    || (o.tur === 'markalama-tanimi' && markalamaAdaylari !== null);
  const ogeListesi = (d: KalemDegerleri) => [
    ...kalem.ogeler.filter((o) => !(SECILEN_TURLER as readonly OgeTuru[]).includes(o.tur) && !seciciNc(o))
      .map((o) => ({ tur: o.tur, eskiRevizyonId: o.eski?.id ?? null, yeniRevizyonId: o.yeni?.id ?? null, ...(o.yeniSurum === null ? {} : { yeniSurum: o.yeniSurum }) })),
    ...(ncAdaylari ?? []).flatMap((c) => {
      const v = d.nc[String(c.programId)] ?? '';
      return v === '' ? [] : [{ tur: 'nc-programi' as const, eskiRevizyonId: c.kilitteMi ? c.programId : null, yeniRevizyonId: c.programId, yeniSurum: Number(v) }];
    }),
    ...(markalamaAdaylari ?? []).flatMap((c) => {
      const v = markalamaSecimi(d, c);
      return v === '' ? [] : [{ tur: 'markalama-tanimi' as const, eskiRevizyonId: c.kilitteMi ? c.tanimId : null, yeniRevizyonId: c.tanimId, yeniSurum: Number(v) }];
    }),
    ...(modelAdaylari ?? []).flatMap((m) => {
      const v = modelSecimi(d, kalem, m);
      return v === '' ? [] : [{ tur: 'model-3b' as const, eskiRevizyonId: m.kilitli?.id ?? null, yeniRevizyonId: Number(v) }];
    }),
    ...SECILEN_TURLER.flatMap((t) => {
      const yeni = d[ALAN[t]] === '' ? null : Number(d[ALAN[t]]);
      const eski = kalem.ogeler.find((o) => o.tur === t)?.eski?.id ?? turBilgisi(t)?.yururlukte?.id ?? null;
      return yeni === null || yeni === eski ? [] : [{ tur: t, eskiRevizyonId: eski, yeniRevizyonId: yeni }];
    }),
  ];
  const form = useForm<KalemDegerleri>({
    ilk: kalemDegerleri(kalem),
    hataIletisi: 'Kalem kaydedilemedi.',
    kaydet: async (d) => {
      await kaydet.mutateAsync({
      kalemId: kalem.id, yeniCizimRevizyonuId: null, yeniRotaRevizyonuId: null, ogeler: ogeListesi(d),
      eskiYeniyeUyar: d.eskiYeniyeUyar, yeniEskiyeUyar: d.yeniEskiyeUyar, yeniParcaNo: d.yeniParcaNo, yeniParcaAdi: d.yeniParcaAdi, ozet: d.ozet,
      surum: yeni === null ? emir.surum : kayit.surum,
      });
      kendiYazimi.current = true;
    },
    basarili: (_cevap, d) => { yazilan.current = d; bildir('tamam', `${malzemeMetni(kalem)} kaydedildi.`); },
  });
  const d = form.degerler;
  // Kart kapanmaz, hep ekrandadır: dokunulmamış kart yenilenen kaydı izler, dokunulmuş kart açılışındaki sürümle kalır ve
  // Kaydet uyarı alır. Kendi kaydından sonra yeni hal benimsenir; bu sırada yazılmış alan silinmez.
  const yazilan = useRef(d);
  const kendiYazimi = useRef(false);
  const yenile = (k: KalemKaydi) => {
    const degerler = kalemDegerleri(k.kalem);
    al(k);
    form.sifirla(degerler);
    yazilan.current = degerler;
  };
  useEffect(() => {
    if (form.gonderiliyor) return;
    // İşaret yalnız bu kaydındır: kalemi değiştirmeyen kayıttan sonra açık kalsaydı başkasının yazdığı kendi yazdığımız sanılırdı.
    const kendi = kendiYazimi.current;
    kendiYazimi.current = false;
    if (yeni === null) return;
    if (yazilan.current === d) yenile(yeni);
    else if (kendi) al(yeni);
  });
  // Düzenlerken cevaplardan önizlenir; kayıtlı halde sunucunun hesabı gösterilir.
  const yeniNo = tasarim ? (duzenlenir ? yeniParcaNoOnizleme(d.eskiYeniyeUyar, d.yeniEskiyeUyar) : kalem.yeniParcaNoGerekir) : false;
  const sonra = tasarim
    ? yeniNo ? <><span className="dy-kod">{kalem.yeniParcaNo ?? (d.yeniParcaNo || 'Yeni parça no')}</span> rev <span className="dy-kod">A</span></>
      : <><span className="dy-kod">{malzemeMetni(kalem)}</span> rev <span className="dy-kod">{etiket(kalem.yeniCizimRevizyonu) ?? 'bağlanacak'}</span></>
    : <><span className="dy-kod">{malzemeMetni(kalem)}</span>{etiket(kalem.eskiCizimRevizyonu) && <> rev <span className="dy-kod">{etiket(kalem.eskiCizimRevizyonu)}</span></>}</>;
  const tur = !tasarim ? <Rozet>Rota revizyonu</Rozet> : yeniNo ? <Rozet ton="hata">Yeni parça numarası</Rozet> : <Rozet>Revizyon</Rozet>;
  const cevapSec = (alan: 'eskiYeniyeUyar' | 'yeniEskiyeUyar') => ({
    value: d[alan] ?? '', disabled: !duzenlenir, hata: form.hata(alan),
    onChange: (o: { target: { value: string } }) => form.degistir({ [alan]: o.target.value === '' ? null : (o.target.value as Cevap) }),
  });

  return (
    <Kart baslikEki={(
      <h2 className="dy-kalem-baslik">
        <span className="dy-kod">{malzemeMetni(kalem)}</span>
        {etiket(kalem.eskiCizimRevizyonu) && <> rev <span className="dy-kod">{etiket(kalem.eskiCizimRevizyonu)}</span></>}
        <span aria-hidden="true"> → </span>{sonra} {tur}
      </h2>
    )}>
      <form className="dy-kalem" aria-label={`${malzemeMetni(kalem)} kalemi`} noValidate onSubmit={form.gonder}>
        <KayitHatasi ileti={form.genelHata} yenile={form.eskiSurum && yeni !== null ? () => { yenile(yeni); } : undefined} />
        {tasarim && (
          <div className={`dy-not ${yeniNo ? 'dy-not-hata' : 'dy-not-tamam'} dy-karar-blogu`}>
            <div className="dy-alanlar">
              <Secim etiket="Eski parça, yeni ürün yapısında yerine takılabilir mi?" secenekler={CEVAP_SECENEKLERI} bosSecenek="Seçin" {...cevapSec('eskiYeniyeUyar')} />
              <Secim etiket="Yeni parça, eski ürün yapısında yerine takılabilir mi?" secenekler={CEVAP_SECENEKLERI} bosSecenek="Seçin" {...cevapSec('yeniEskiyeUyar')} />
              <div className="dy-kural">
                <b>{yeniNo === null ? 'Kural' : yeniNo ? 'Değiştirilemez: yeni parça numarası verilir.' : 'İki yönlü değiştirilebilir: revizyon yeterli.'}</b>
                <p className="dy-silik">
                  {yeniNo === null
                    ? 'İki yönde de takılabiliyorsa revizyon, aksi halde yeni parça numarası. Üst montajın dış arayüzü değişmiyorsa üst montaj yalnızca revizyon alır.'
                    : yeniNo ? `Eski numara (${malzemeMetni(kalem)}) yalnızca yedek parça olarak kalır; stok ve eski konfigürasyondaki ürünler bu numarayla izlenir.`
                      : 'Stokta ayrıştırma gerekmez.'}
                </p>
              </div>
            </div>
            {yeniNo && (
              <div className="dy-alanlar">
                <Girdi etiket="Yeni parça numarası" maxLength={60} disabled={!duzenlenir} {...form.alan('yeniParcaNo')} />
                <Girdi etiket="Ad" maxLength={160} disabled={!duzenlenir} {...form.alan('yeniParcaAdi')} />
              </div>
            )}
          </div>
        )}
        <CokSatir etiket="Değişiklik özeti" rows={2} maxLength={1000} disabled={!duzenlenir} {...form.alan('ozet')} />
        <h3 className="dy-ara-baslik">Ne değişiyor</h3>
        <div className="tc-tablo-kap">
          <table className="tc-tablo dy-fark" aria-label={`${malzemeMetni(kalem)} ne değişiyor`}>
            <thead><tr><th scope="col">Öğe</th><th scope="col">Yürürlükte</th><th scope="col">Yeni</th></tr></thead>
            <tbody>
              {SECILEN_TURLER.filter((t) => !BAGLANABILIR.has(t) || turBilgisi(t) !== null || kalem.ogeler.some((o) => o.tur === t)).map((t) => {
                const bilgi = turBilgisi(t);
                const kayitli = kalem.ogeler.find((o) => o.tur === t);
                const eskiMetni = bilgi?.yururlukte?.etiket ?? etiket(kayitli?.eski ?? null) ?? '—';
                const adaySecenekleri = (bilgi?.adaylar ?? []).filter((a) => a.id !== bilgi?.yururlukte?.id)
                  .map((a) => ({ deger: String(a.id), baslik: a.durum === null ? a.etiket : `${a.etiket} (${a.durum})` }));
                // Kayıtlı yeni revizyon aday listesinde yoksa (sahibi bağlı değil ya da liste değişti) seçenek olarak kalır; seçim boş görünmez.
                const kayitliYeni = kayitli?.yeni ?? null;
                const secenekler = kayitliYeni === null || adaySecenekleri.some((x) => x.deger === String(kayitliYeni.id)) ? adaySecenekleri
                  : [...adaySecenekleri, { deger: String(kayitliYeni.id), baslik: etiket(kayitliYeni) ?? '' }];
                return (
                  <tr key={t}>
                    <td>{OGE_TURU_ADLARI[t]}</td>
                    <td className="dy-eski" data-baslik="Yürürlükte">{eskiMetni}</td>
                    <td className="dy-yeni">
                      {duzenlenir ? (
                        <Secim
                          etiket={`Yeni ${OGE_TURU_ADLARI[t].toLocaleLowerCase('tr')} revizyonu`} secenekler={secenekler} bosSecenek="Değişmiyor"
                          value={d[ALAN[t]]} hata={form.hata('ogeler')} onChange={(o) => { form.degistir({ [ALAN[t]]: o.target.value }); }}
                        />
                      ) : (etiket(kayitli?.yeni ?? null) ?? 'Değişmiyor')}
                    </td>
                  </tr>
                );
              })}
              {(modelAdaylari ?? []).filter((m) => duzenlenir || kayitliModel(kalem, m) !== undefined).map((m) => {
                const kayitli = kayitliModel(kalem, m);
                const secenekler = m.adaylar.filter((a) => a.id !== m.kilitli?.id)
                  .map((a) => ({ deger: String(a.id), baslik: a.durum === null ? a.etiket : `${a.etiket} (${a.durum})` }));
                return (
                  <tr key={`model-${m.belgeId}`}>
                    <td>3B model {m.ad}</td>
                    <td className="dy-eski" data-baslik="Yürürlükte">{m.kilitli?.etiket ?? '—'}</td>
                    <td className="dy-yeni">
                      {duzenlenir ? (
                        <Secim
                          etiket={`${m.ad} yeni revizyonu`} bosSecenek="Değişmiyor" value={modelSecimi(d, kalem, m)} hata={form.hata('ogeler')}
                          secenekler={secenekler} onChange={(o) => { form.degistir({ model: { ...d.model, [String(m.belgeId)]: o.target.value } }); }}
                        />
                      ) : (m.adaylar.find((a) => a.id === kayitli?.yeni?.id)?.etiket ?? 'Değişmiyor')}
                    </td>
                  </tr>
                );
              })}
              {ncAdaylari !== null && ncSatirlari(ncAdaylari, kalem).map((c) => {
                const kayitli = ncOgeleri(kalem).find((o) => o.yeni?.id === c.programId);
                const secilebilir = [...new Set([c.onayli, c.dogrulanan, kayitli?.yeniSurum ?? null].filter((x): x is number => x !== null))];
                const secili = d.nc[String(c.programId)] ?? '';
                return (
                  <tr key={`nc-${c.programId}`}>
                    <td>{c.ad}</td>
                    <td className="dy-eski mono" data-baslik="Yürürlükte">{c.kilitteMi ? surumMetni(c.kilitli) : 'Konfigürasyonda yok'}</td>
                    <td className="dy-yeni">
                      {duzenlenir ? (
                        <Secim
                          etiket={`${c.ad} yeni sürümü`} bosSecenek="Değişmiyor" value={secili} hata={form.hata('ogeler')}
                          secenekler={secilebilir.map((x) => ({
                            deger: String(x), baslik: x === c.onayli ? `s${x} (onaylı)` : x === c.dogrulanan ? `s${x} (onayda)` : `s${x}`,
                          }))}
                          onChange={(o) => { form.degistir({ nc: { ...d.nc, [String(c.programId)]: o.target.value } }); }}
                        />
                      ) : (kayitli ? surumMetni(kayitli.yeniSurum) : 'Değişmiyor')}
                    </td>
                  </tr>
                );
              })}
              {markalamaAdaylari !== null && markalamaSatirlari(markalamaAdaylari, kalem, duzenlenir).map((c) => {
                const kayitli = markalamaOgeleri(kalem).find((o) => o.yeni?.id === c.tanimId);
                const secilebilir = [...new Set([c.kilitteMi && c.kilitli === c.guncel ? null : c.guncel, c.sonraki, kayitli?.yeniSurum ?? null]
                  .filter((x): x is number => x !== null))];
                return (
                  <tr key={`markalama-${c.tanimId}`}>
                    <td>{c.ad}</td>
                    <td className="dy-eski mono" data-baslik="Yürürlükte">{c.kilitteMi ? surumMetni(c.kilitli) : 'Konfigürasyonda yok'}</td>
                    <td className="dy-yeni">
                      {duzenlenir ? (
                        <Secim
                          etiket={`${c.ad} yeni sürümü`} bosSecenek="Değişmiyor" value={markalamaSecimi(d, c)} hata={form.hata('ogeler')}
                          secenekler={secilebilir.map((x) => ({
                            deger: String(x), baslik: x === c.guncel ? `s${x} (bugünkü)` : x === c.sonraki ? `s${x} (kaydedilince)` : `s${x}`,
                          }))}
                          onChange={(o) => { form.degistir({ markalama: { ...d.markalama, [String(c.tanimId)]: o.target.value } }); }}
                        />
                      ) : (kayitli ? surumMetni(kayitli.yeniSurum) : 'Değişmiyor')}
                    </td>
                  </tr>
                );
              })}
              {kalem.ogeler.filter((o) => !(SECILEN_TURLER as readonly OgeTuru[]).includes(o.tur) && !seciciNc(o)).map((o, i) => (
                <tr key={`${o.tur}-${i}`}><td>{OGE_TURU_ADLARI[o.tur]}</td><td className="dy-eski" data-baslik="Yürürlükte">{etiket(o.eski) ?? '—'}</td><td className="dy-yeni">{etiket(o.yeni) ?? '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        {duzenlenir && <p className="dy-not">Yeni revizyon sahibi sayfada (Belge Merkezi, rota) taslak olarak açılır, burada seçilir. Yayında konfigürasyona yazılır.</p>}
        {duzenlenir && (
          <div className="dy-satir-sonu">
            <Dugme tur="birincil" type="submit" simge="check" yukleniyor={form.gonderiliyor}>Kalemi kaydet</Dugme>
          </div>
        )}
      </form>
    </Kart>
  );
}
