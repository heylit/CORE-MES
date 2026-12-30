import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { Girdi, KayitHatasi, OzetliForm, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import { yazilaniTasi, yenilenmeNotu, type FiyatDegerleri } from './fiyat-tasima.ts';
import { girilenFiyat, kalemMiktarMetni, satisBirimiKisa } from './satis-birimi.ts';
import { BELIRSIZ_SAYI, belirsizSayi, fiyatMetni, girdiMetni, sayiGirdisi } from './gorunum.ts';
import type { OdemeListeleri } from './odeme-kosulu.ts';
import { OzetliBolum } from './OzetliBolum.tsx';
import { KosulAlanlari, kosulAlaniEsle, kosulGovdesi, kosulHatalari } from './TeklifKosullari.tsx';
import { teklifOzeti } from './siparis-ozeti.ts';
import { surumFormuOzeti } from './teklif-formu-ozeti.ts';
import { fiyatGirdisi, oncekiSurum, sonSurumKosullari, surumOnayiBekler } from './surum-kosullari.ts';
import { ESKI_SURUM_ILETISI, eskiyseYenile } from './yazma.ts';

// `fiyatlar` talep satırlarıyla aynı sıradadır; her satıra bir birim fiyat.
type Degerler = FiyatDegerleri;

// Önceki sürümün değerleri doldurulur (prototip: "Önceki sürümün değerleri dolduruldu").
function ilkDegerler(t: TeklifAyrintiCevabi, odemeListeleri: OdemeListeleri): Degerler {
  const son = oncekiSurum(t);
  // 4341: satış birimli kalemde fiyat satış birimindedir (girilen hal).
  const fiyat = new Map((son?.fiyatlar ?? []).map((f) => [f.satirId, girilenFiyat(f)]));
  return {
    fiyatlar: t.satirlar.map((s) => fiyatGirdisi(fiyat.get(s.id))),
    ...sonSurumKosullari(t, odemeListeleri),
  };
}

type TalepSatiri = TeklifAyrintiCevabi['satirlar'][number];
// 4341: satış birimli kalemde miktar ve fiyat satış birimindedir; yanında kalemin birimindeki karşılık yazılır.
const girilenMiktar = (s: TalepSatiri): string => s.siparisBirimi?.miktar ?? s.miktar;
const fiyatEtiketi = (s: TalepSatiri, pb: string): string => `${s.tanim} birim fiyat (${pb}${s.siparisBirimi === null ? '' : ` / ${satisBirimiKisa(s.siparisBirimi.ad)}`})`;
// Kalem listesinin bütününe verilen reddin kutusu yoktur; genel hata olarak yazar.
const alanEsle = (alan: string): string | null => (alan.startsWith('fiyatlar') && !/^fiyatlar\.\d+\.birimFiyat$/.test(alan) ? null : kosulAlaniEsle(alan));

function dogrula(odemeListeleri: OdemeListeleri) {
  return (d: Degerler): AlanHatalari => {
    const hata: AlanHatalari = {};
    d.fiyatlar.forEach((f, i) => {
      if (f.trim() === '') hata[`fiyatlar.${i}.birimFiyat`] = 'Birim fiyat zorunlu.';
      else if (belirsizSayi(f)) hata[`fiyatlar.${i}.birimFiyat`] = BELIRSIZ_SAYI;
    });
    return { ...hata, ...kosulHatalari(d, d.fiyatlar, odemeListeleri) };
  };
}

interface Ozellikler {
  teklif: TeklifAyrintiCevabi;
  // Talepte kaydedilmemiş değişiklik var: sürüm kayıtlı talep üstüne verilir, düğme kilitlenir.
  talepKirli: boolean;
  // Sürüm verildi: sayfa sonucu (onay bekliyor ya da teklif formu) gösterir.
  verildi: (cevap: TeklifAyrintiCevabi) => void;
  odemeListeleri: OdemeListeleri;
}

// Var olan teklifin sürümü: her kaleme birim fiyat, koşullar ve tutar. 4457: "Planda dene" kalktı; termin ve fiyat elle girilir,
// sürüm planda yer tutmaz.
export function TerminFiyat({ teklif, talepKirli, verildi, odemeListeleri }: Ozellikler) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const ilk = teklif.surumler.length === 0;
  const onceki = oncekiSurum(teklif);
  const pb = teklif.paraBirimi;
  const form = useForm<Degerler, TeklifAyrintiCevabi>({
    ilk: ilkDegerler(teklif, odemeListeleri),
    dogrula: dogrula(odemeListeleri),
    alanEsle,
    hataIletisi: 'Sürüm verilemedi.',
    kaydet: (d) => api.post<TeklifAyrintiCevabi>(`/siparisler/teklifler/${teklif.id}/surum-ver`, {
      surum: teklif.surum,
      fiyatlar: teklif.satirlar.map((s, i) => ({ satirId: s.id, birimFiyat: sayiGirdisi(d.fiyatlar[i] ?? '') })),
      ...kosulGovdesi(d, odemeListeleri),
    }),
    basarili: (cevap) => {
      istemci.setQueryData(anahtarlar.teklif(cevap.id), cevap);
      void istemci.invalidateQueries({ queryKey: anahtarlar.teklifListeleri });
      void istemci.invalidateQueries({ queryKey: anahtarlar.planTaslaklari(cevap.id) });
      void istemci.invalidateQueries({ queryKey: anahtarlar.atolyeTaslaklari });
      const no = cevap.sonSurumNo === null ? 'Sürüm verildi' : `Sürüm ${cevap.sonSurumNo} verildi`;
      bildir('tamam', cevap.durum === 'onay-bekliyor' || surumOnayiBekler(cevap) ? `${no}; onay bekliyor.` : `${no}.`);
      verildi(cevap);
    },
    hatada: (hata) => eskiyseYenile(istemci, anahtarlar.teklif(teklif.id), hata),
  });
  // Kayıt form açıkken yenilenir (başkası sürüm verdi, talep kaydedildi): form yeniden kurulmaz, yazılan yeni kayda taşınır.
  // Boyanmadan önce: arada fiyat başka kalemin kutusunda görünürdü.
  const taban = useRef({ teklif, ilk: form.degerler });
  const [yenilenme, yenilenmeYaz] = useState<string | null>(null);
  // Alınmayan fiyat yalnız bu notta yazar; telefonda ekran dışında kalmasın.
  const yenilenmeNotuKutusu = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (yenilenme !== null) yenilenmeNotuKutusu.current?.scrollIntoView?.({ block: 'center' }); }, [yenilenme]);
  useLayoutEffect(() => {
    const eski = taban.current;
    if (eski.teklif.surum === teklif.surum) return;
    const yeni = { teklif, ilk: ilkDegerler(teklif, odemeListeleri) };
    const { degerler, tasinmayan } = yazilaniTasi(form.degerler, eski, yeni);
    taban.current = yeni;
    yenilenmeYaz(yenilenmeNotu(eski.teklif, teklif, tasinmayan, form.eskiSurum));
    form.sifirla(degerler);
  }, [teklif]);
  const d = form.degerler;

  const kalemler = teklif.satirlar.map((s, i) => ({ miktar: girdiMetni(girilenMiktar(s)), birimFiyat: d.fiyatlar[i] ?? '', katsayi: s.siparisBirimi?.katsayi }));
  // Belirsiz sayı ("10.500") fiyatsız sayılmaz: gönderim açık kalır, alanın kendi iletisi yazar.
  const fiyatsiz = d.fiyatlar.filter((f) => sayiGirdisi(f) === '' || Number.isNaN(Number(sayiGirdisi(f)))).length;
  const { toplam, iskontolu, kdvDahil } = teklifOzeti(kalemler, d.iskontoOrani, d.kdvOrani);
  // Fiyatsız kalem ya da kaydedilmemiş talep varken sürüm verilmez; neden özette yazar.
  const gecilmez = fiyatsiz > 0 ? `${String(fiyatsiz)} kalemin birim fiyatı yok; fiyat girilince teklif verilir.`
    : talepKirli ? 'Önce talebi kaydedin; sürüm kayıtlı kalemlere verilir.' : null;

  return (
    <OzetliForm
      sayfada ozet={surumFormuOzeti({ iskontoOrani: d.iskontoOrani, kdvOrani: d.kdvOrani, hatalar: kosulHatalari(d, d.fiyatlar, odemeListeleri), tutar: { toplam, iskontolu, kdvDahil }, paraBirimi: pb, gecilmez })}
      gonder={() => { form.gonder(); }} suruyor={form.gonderiliyor} kapali={gecilmez !== null} hataNo={form.hataNo}
      kaydetAdi={ilk ? 'Teklifi ver' : `Sürüm ${String((teklif.sonSurumNo ?? 0) + 1)} olarak ver`}
    >
      <div className="tc-sp-form tc-sp-form-yogun">
        <KayitHatasi ileti={form.eskiSurum ? ESKI_SURUM_ILETISI : form.genelHata} />
        {yenilenme !== null && <p ref={yenilenmeNotuKutusu} className="tc-sp-bildirim tc-sp-bildirim-uyari" role="status">{yenilenme}</p>}
        <OzetliBolum ozetli id="teklif-fiyat" simge="tag" baslik="Fiyat ve termin" {...(ilk ? {} : { not: 'Önceki sürümün değerleri dolduruldu; değiştirip yeni sürüm olarak verin.' })}>
          <ol className="tc-sp-kalemler">
            {teklif.satirlar.map((s, i) => (
              <li key={s.id} className="tc-sp-kalem" aria-label={`Kalem ${i + 1}`}>
                <div className="tc-sp-kalem-ust">
                  <strong>{s.tanim}</strong>
                  <span className="tc-sp-soluk">{kalemMiktarMetni(s)}</span>
                </div>
                <Girdi
                  etiket={fiyatEtiketi(s, pb)}
                  required
                  inputMode="decimal"
                  autoComplete="off"
                  value={d.fiyatlar[i] ?? ''}
                  ipucu={ilk ? undefined : `Önceki: ${fiyatMetni(girilenFiyat(onceki?.fiyatlar.find((f) => f.satirId === s.id)), pb)}`}
                  onChange={(o) => form.degistir({ fiyatlar: d.fiyatlar.map((f, j) => (j === i ? o.target.value : f)) })}
                  {...(form.hata(`fiyatlar.${i}.birimFiyat`) === undefined ? {} : { hata: form.hata(`fiyatlar.${i}.birimFiyat`) })}
                />
              </li>
            ))}
          </ol>
        </OzetliBolum>
        <OzetliBolum ozetli id="teklif-kosullar" simge="edit" baslik="Koşullar">
          <div className="tc-sp-izgara tc-sp-kosullar" data-git="kosullar">
            <KosulAlanlari form={form} kdvOranlari={teklif.kdvSecenekleri.oranlar} istenenTarih={teklif.istenenTarih} fiyatlar={d.fiyatlar} odemeListeleri={odemeListeleri} />
          </div>
        </OzetliBolum>
      </div>
    </OzetliForm>
  );
}
