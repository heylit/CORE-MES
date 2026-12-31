import { useState } from 'react';
import type { GrupSinirlariCevabi, KabulSiniri, KabulSiniriKaydetGovdesi, KapsamTuru, MuadilTuru, SinirNiteligi } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { Dugme, DurumKutusu, FormPenceresi, Girdi, OnayPenceresi, Rozet, Secim, Tablo, sayiCoz, useBildirim, type Secenek, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useAcilisKaydi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { useForm } from '../../../../ortak/veri/form.ts';
import { listede, sayiMetni, sinirHatalari, sinirOzeti, type SinirFormu } from './form-ozeti.ts';
import { sinirKaydet, useGrupSinirlari, useSinirKaldir, useTanimKaydi } from './veri.ts';

// 3463-1b: grup şablonu. Aile, sınıf ya da kalitenin kabul sınırı o kapsamdaki bütün kartlara geçer; kart yalnız farkını kendi bölümünde
// yazar. Dar kapsam geniş olanı ezer (kart < kalite < sınıf < aile). Ekran yalnız gösterir ve yazanda düzenler; denetim sunucudadır.
type GrupKapsami = Exclude<KapsamTuru, 'kart'>;
const KAPSAMLAR: readonly Secenek[] = [{ deger: 'aile', baslik: 'Aile' }, { deger: 'sinif', baslik: 'Sınıf' }, { deger: 'kalite', baslik: 'Kalite' }];
const KAPSAM_ADI: Record<GrupKapsami, string> = { aile: 'Aile', sinif: 'Sınıf', kalite: 'Kalite' };
type KapsamSecenegi = GrupSinirlariCevabi['kapsamlar'][number];
// Sözleşmedeki SINIR_NITELIKLERI ile aynı sıra (istemci paylaşılandan yalnız tip alır).
const LISTE_NITELIKLERI: readonly SinirNiteligi[] = ['kalite', 'durum', 'yuzey'];
const SINIR_NITELIKLERI: readonly SinirNiteligi[] = [...LISTE_NITELIKLERI, 'd', 's', 'a', 'b', 't', 'D', 'h', 'l'];
// Harf formdan forma değişir (OLCU_ETIKETLERI); grup sınırı birden çok forma geçebildiği için ad genel tutulur, harf yanında kalır.
const NITELIK_ADI: Record<string, string> = {
  kalite: 'Kalite', durum: 'Durum', yuzey: 'Yüzey', d: 'Çap (d, mm)', s: 'Anahtar ağzı (s, mm)', a: 'Genişlik ya da kol (a, mm)',
  b: 'Kalınlık ya da yükseklik (b, mm)', t: 'Kalınlık ya da et (t, mm)', D: 'Dış çap (D, mm)', h: 'Yükseklik (h, mm)', l: 'Boy (l, mm)',
};
export const nitelikAdi = (n: string): string => NITELIK_ADI[n] ?? `${n} (mm)`;
const NITELIKLER: readonly Secenek[] = SINIR_NITELIKLERI.map((n) => ({ deger: n, baslik: nitelikAdi(n) }));
const TUR_ACIK: Record<MuadilTuru, string> = { tam: 'tam muadil', ust: 'üst muadil', sartli: 'şartlı muadil' };
const TURLER: readonly Secenek[] = (['tam', 'ust', 'sartli'] as const).map((t) => ({ deger: t, baslik: TUR_ACIK[t] }));
const listeMi = (n: SinirNiteligi): boolean => LISTE_NITELIKLERI.includes(n);
const sayi = (v: number) => v.toLocaleString('tr-TR', { maximumFractionDigits: 3 });
const kartSayisi = (kapsamlar: readonly KapsamSecenegi[], turu: string, kapsam: string): number =>
  kapsamlar.find((k) => k.kapsamTuru === turu && k.kapsam === kapsam)?.kart ?? 0;

export function sinirMetni(s: Pick<KabulSiniri, 'degerler' | 'alt' | 'ust'>): string {
  if (s.degerler !== null) return s.degerler.map((d) => `${d.deger} (${TUR_ACIK[d.tur]})`).join(', ');
  return `${s.alt === null ? '…' : sayi(s.alt)} – ${s.ust === null ? '…' : sayi(s.ust)} mm`;
}

export function GrupSinirlari({ yaz }: { yaz: boolean }) {
  const sinirlar = useGrupSinirlari();
  const [acik, acikYaz] = useState<KabulSiniri | 'yeni' | null>(null);
  if (sinirlar.isPending) return <DurumKutusu durum="yukleniyor" />;
  if (sinirlar.isError) return <DurumKutusu durum="hata" yenile={() => { void sinirlar.refetch(); }} />;
  const sutunlar: Sutun<KabulSiniri>[] = [
    { anahtar: 'tur', baslik: 'Kapsam', hucre: (s) => <Rozet ton="pasif" gorunum="cizgi">{KAPSAM_ADI[s.kapsamTuru as GrupKapsami]}</Rozet> },
    { anahtar: 'kapsam', baslik: 'Uygulandığı yer', mono: true, hucre: (s) => s.kapsam },
    { anahtar: 'nitelik', baslik: 'Nitelik', hucre: (s) => nitelikAdi(s.nitelik) },
    { anahtar: 'sinir', baslik: 'Kabul sınırı', kes: true, hucre: sinirMetni },
  ];
  return (
    <section className="tc-alt-bolum" aria-label="Grup sınırları">
      <p className="tc-alt-not">
        Aile, sınıf ya da kalite için seçilen sınır o gruptaki bütün kartlara geçer ve o nitelikte kuralın yerine kullanılır. Kart kendi farkını
        kartın Alternatifler bölümünde yazar; dar kapsam geniş olanı ezer.
      </p>
      {yaz && <div className="tc-alt-eylem"><Dugme tur="birincil" simge="plus" onClick={() => acikYaz('yeni')}>Sınır ekle</Dugme></div>}
      <Tablo
        etiket="Grup sınırları" sutunlar={sutunlar} satirlar={sinirlar.data.siniri} satirAnahtari={(s) => s.id}
        satirSec={yaz ? (s) => acikYaz(s) : undefined} bosMesaj="Grup sınırı yok; kartlar kurallarla ve kendi sınırlarıyla hesaplanır."
      />
      {acik !== null && <GrupSiniriPenceresi kayit={acik === 'yeni' ? null : acik} siniri={sinirlar.data.siniri} kapsamlar={sinirlar.data.kapsamlar} kapat={() => acikYaz(null)} />}
    </section>
  );
}

const sinirFormu = (k: KabulSiniri | null): SinirFormu => ({
  kapsamTuru: k?.kapsamTuru ?? 'sinif', kapsam: k?.kapsam ?? '', nitelik: k?.nitelik ?? 'kalite', degerler: k?.degerler ?? [], yeni: '', alt: sayiMetni(k?.alt), ust: sayiMetni(k?.ust),
});

export function sinirGovdesi(d: SinirFormu, surum: number | undefined): KabulSiniriKaydetGovdesi {
  const liste = listeMi(d.nitelik);
  return {
    kapsamTuru: d.kapsamTuru as KapsamTuru, kapsam: d.kapsam.trim(), nitelik: d.nitelik, degerler: liste ? [...d.degerler] : null,
    alt: liste ? null : sayiCoz(d.alt), ust: liste ? null : sayiCoz(d.ust), ...(surum === undefined ? {} : { surum }),
  };
}

function GrupSiniriPenceresi({ kayit: acilan, siniri, kapsamlar, kapat }: {
  kayit: KabulSiniri | null; siniri: readonly KabulSiniri[]; kapsamlar: readonly KapsamSecenegi[]; kapat: () => void;
}) {
  const kaydet = useTanimKaydi();
  const kaldir = useSinirKaldir();
  const { bildir } = useBildirim();
  const { kayit, yeni: yeniKayit, al } = useAcilisKaydi(acilan === null ? null : siniri.find((s) => s.id === acilan.id) ?? acilan);
  const [silOnayi, silOnayiYaz] = useState(false);
  const form = useForm<SinirFormu>({
    ilk: sinirFormu(kayit),
    dogrula: (d) => sinirHatalari(d, listeMi(d.nitelik)),
    kaydet: (d) => kaydet(() => sinirKaydet(sinirGovdesi(d, kayit?.surum))),
    basarili: () => { bildir('tamam', 'Grup sınırı kaydedildi'); kapat(); },
    hataIletisi: 'Grup sınırı kaydedilemedi.',
    // Değer listesinin hatası ekleme kutusunda yazar; düzenlemede kapsam ve nitelik kutusu yoktur.
    alanEsle: (alan) => (alan.startsWith('degerler') ? 'yeni' : kayit !== null && ['kapsam', 'nitelik'].includes(alan) ? null : alan),
  });
  const d = form.degerler;
  const kapsamAdi = KAPSAM_ADI[d.kapsamTuru as GrupKapsami];
  const etkilenen = kartSayisi(kapsamlar, d.kapsamTuru, d.kapsam);
  const secenekler: readonly Secenek[] = [
    { deger: '', baslik: 'Seçin' },
    ...kapsamlar.filter((k) => k.kapsamTuru === d.kapsamTuru).map((k) => ({ deger: k.kapsam, baslik: `${k.kapsam} (${k.kart} kart)` })),
  ];
  const etkiMetni = `${kapsamAdi} ${d.kapsam}: ${etkilenen} hammadde kartı`;
  const liste = listeMi(d.nitelik);
  const eklenmis = listede(d);
  const ekle = () => {
    if (d.yeni.trim() === '' || eklenmis) return;
    form.degistir({ degerler: [...d.degerler, { deger: d.yeni.trim(), tur: d.degerler.length === 0 ? 'tam' : 'ust' }], yeni: '' });
  };
  const sil = () => {
    if (!kayit) return;
    kaldir.mutate({ id: kayit.id, surum: kayit.surum }, {
      onSuccess: () => { bildir('tamam', 'Grup sınırı kaldırıldı'); kapat(); },
      onError: (e) => { bildir('hata', hataIletisi(e, 'Grup sınırı kaldırılamadı')); silOnayiYaz(false); },
    });
  };
  return (
    <>
      <FormPenceresi acik kapat={kapat} form={form}
        baslik={kayit ? `${kapsamAdi} ${kayit.kapsam}: ${nitelikAdi(kayit.nitelik)} sınırı` : 'Grup sınırı ekle'}
        yenile={yeniKayit === null ? undefined : () => { al(yeniKayit); form.sifirla(sinirFormu(yeniKayit)); }}
        ozetli={{ simge: kayit ? 'edit' : 'plus', kisa: true, ...sinirOzeti(d, sinirHatalari(d, liste), liste) }}>
        <section className="tc-ozf-kart tc-alt-sinir" aria-label="Kabul sınırı">
          <div className="tc-ozf-alanlar">
            {kayit === null && (
              <>
                <div data-yarim=""><Secim etiket="Kapsam" secenekler={KAPSAMLAR} value={d.kapsamTuru} onChange={(e) => form.degistir({ kapsamTuru: e.target.value, kapsam: '' })} /></div>
                <div data-yarim="" data-git="kapsam"><Secim etiket="Uygulandığı yer" required secenekler={secenekler} {...form.alan('kapsam')} /></div>
                {/* Görünmeyen değer gitmez, yazılan sayı başka ölçüye taşınmaz. */}
                <div><Secim etiket="Nitelik" secenekler={NITELIKLER} value={d.nitelik} hata={form.hata('nitelik')} onChange={(e) => form.degistir({ nitelik: e.target.value as SinirNiteligi, degerler: [], yeni: '', alt: '', ust: '' })} /></div>
              </>
            )}
            {d.kapsam !== '' && (
              <div data-tam="" className="tc-alt-etki">
                <p className="tc-alt-not" role="status">
                  {etkilenen === 0 ? <Rozet ton="uyari">Bu kapsamda hammadde kartı yok</Rozet> : `${etkiMetni} etkilenir.`}
                </p>
                {kayit && <Dugme simge="trash" onClick={() => silOnayiYaz(true)}>Sınırı kaldır</Dugme>}
              </div>
            )}
            {liste ? (
              <>
                {d.degerler.length > 0 && (
                  <ul data-tam="" className="tc-kalt-liste">
                    {d.degerler.map((x, i) => (
                      <li key={x.deger} className="tc-kalt-satir">
                        <span className="mono">{x.deger}</span>
                        <Secim etiket="Tür" secenekler={TURLER} value={x.tur}
                          onChange={(e) => form.degistir({ degerler: d.degerler.map((y, j) => (j === i ? { ...y, tur: e.target.value as MuadilTuru } : y)) })} />
                        <Dugme simge="x" onClick={() => form.degistir({ degerler: d.degerler.filter((_, j) => j !== i) })} aria-label={`${x.deger} kaldır`} />
                      </li>
                    ))}
                  </ul>
                )}
                <div data-tam="" data-git="yeni" className="tc-kalt-bagla">
                  {/* Enter değeri listeye ekler; kutu boşken sıradaki alana geçer. */}
                  <Girdi etiket="İzinli değer ekle" maxLength={60} autoComplete="off" {...form.alan('yeni')} hata={form.hata('yeni') ?? (eklenmis ? 'Bu değer listede var.' : undefined)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.nativeEvent.isComposing && d.yeni.trim() !== '') { e.preventDefault(); ekle(); } }} />
                  <Dugme simge="plus" disabled={d.yeni.trim() === '' || eklenmis} onClick={ekle}>Ekle</Dugme>
                </div>
              </>
            ) : (
              <>
                <div data-yarim="" data-git="alt"><Girdi etiket="En az (mm)" inputMode="decimal" autoComplete="off" {...form.alan('alt')} /></div>
                <div data-yarim=""><Girdi etiket="En çok (mm)" inputMode="decimal" autoComplete="off" {...form.alan('ust')} /></div>
              </>
            )}
          </div>
        </section>
      </FormPenceresi>
      <OnayPenceresi
        acik={silOnayi} baslik="Grup sınırı kaldırılsın mı?" onayMetni="Sınırı kaldır" tehlikeli yukleniyor={kaldir.isPending}
        onayla={sil} vazgec={() => silOnayiYaz(false)}
      >
        <p>{etkiMetni} bu sınırı kaybeder; o nitelikte yeniden kurallar ve kartın kendi sınırı kullanılır.</p>
      </OnayPenceresi>
    </>
  );
}
