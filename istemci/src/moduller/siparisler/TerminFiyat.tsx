import { useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { Dugme, Girdi, Kart, useBildirim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { useForm, useHataOdagi, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import { girilenFiyat, kalemMiktarMetni, satisBirimiKisa } from './satis-birimi.ts';
import { BELIRSIZ_SAYI, belirsizSayi, fiyatMetni, kdvDegeri, kdvKutuMetni, miktarMetni, paraMetni, sayiGirdisi } from './gorunum.ts';
import { odemeSecimi, type OdemeListeleri } from './odeme-kosulu.ts';
import { bugun, teslimGunu } from './teslim-suresi.ts';
import { GonderimHatasi } from './GonderimHatasi.tsx';
import { KosulAlanlari, kosulAlaniEsle, kosulGovdesi, kosulHatalari, type KosulDegerleri } from './TeklifKosullari.tsx';
import { eskiyseYenile } from './yazma.ts';

interface Degerler extends KosulDegerleri {
  // Talep satırlarıyla aynı sırada; her satıra bir birim fiyat.
  fiyatlar: string[];
}

function teslimVeTermin(gun: number | null, termin: string | null): { teslimGun: string; terminTarihi: string } {
  const n = gun ?? teslimGunu(termin, bugun());
  return { teslimGun: n === null ? '' : String(n), terminTarihi: termin ?? '' };
}

// Önceki sürümün değerleri doldurulur (prototip: "Önceki sürümün değerleri dolduruldu").
function ilkDegerler(t: TeklifAyrintiCevabi, odemeListeleri: OdemeListeleri): Degerler {
  const son = t.surumler.at(-1);
  // 4341: satış birimli kalemde fiyat satış birimindedir (girilen hal).
  const fiyat = new Map((son?.fiyatlar ?? []).map((f) => [f.satirId, girilenFiyat(f)]));
  return {
    fiyatlar: t.satirlar.map((s) => { const f = fiyat.get(s.id); return f === undefined || f === null ? '' : miktarMetni(f).replace(/\./g, ''); }),
    iskontoOrani: son?.iskontoOrani ? miktarMetni(son.iskontoOrani) : '0',
    kdvOrani: (t.kdvSecenekleri.oranlar.length > 0 ? kdvDegeri : kdvKutuMetni)(son?.kdvOrani ?? t.kdvSecenekleri.genel),
    // 3326: önceki sürüm yoksa termin talepteki istenen tarihtir; süre ondan hesaplanır.
    ...teslimVeTermin(son?.teslimGun ?? null, son?.terminTarihi ?? t.istenenTarih),
    odeme: odemeSecimi(son?.odemeKosulu ?? null, odemeListeleri),
    gecerlilik: son?.gecerlilik ?? '',
    musteriNotu: son?.aciklama ?? '',
  };
}

type TalepSatiri = TeklifAyrintiCevabi['satirlar'][number];
// 4341: satış birimli kalemde miktar ve fiyat satış birimindedir; yanında kalemin birimindeki karşılık yazılır.
const girilenMiktar = (s: TalepSatiri): string => s.siparisBirimi?.miktar ?? s.miktar;
const fiyatEtiketi = (s: TalepSatiri, pb: string): string => `${s.tanim} birim fiyat (${pb}${s.siparisBirimi === null ? '' : ` / ${satisBirimiKisa(s.siparisBirimi.ad)}`})`;
const tutarMetni = (n: number | null, pb: string): string => (n === null || !Number.isFinite(n) ? '—' : paraMetni(n.toFixed(2), pb));

function dogrula(odemeListeleri: OdemeListeleri) {
  return (d: Degerler): AlanHatalari => {
    const hata: AlanHatalari = {};
    d.fiyatlar.forEach((f, i) => {
      if (f.trim() === '') hata[`fiyatlar.${i}.birimFiyat`] = 'Birim fiyat zorunlu.';
      else if (belirsizSayi(f)) hata[`fiyatlar.${i}.birimFiyat`] = BELIRSIZ_SAYI;
    });
    return { ...hata, ...kosulHatalari(d, odemeListeleri) };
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
  const pb = teklif.paraBirimi;
  const form = useForm<Degerler, TeklifAyrintiCevabi>({
    ilk: ilkDegerler(teklif, odemeListeleri),
    dogrula: dogrula(odemeListeleri),
    alanEsle: kosulAlaniEsle,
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
      bildir('tamam', cevap.durum === 'onay-bekliyor' ? `${no}; onay bekliyor.` : `${no}.`);
      verildi(cevap);
    },
    hatada: (hata) => eskiyseYenile(istemci, anahtarlar.teklif(teklif.id), hata),
  });
  const d = form.degerler;
  const kok = useRef<HTMLFormElement>(null);
  useHataOdagi(form.hataNo, kok);

  const fiyatlar = teklif.satirlar.map((s, i) => {
    const f = sayiGirdisi(d.fiyatlar[i] ?? '');
    return f === '' || Number.isNaN(Number(f)) ? null : Number(f) * Number(girilenMiktar(s));
  });
  const fiyatsiz = fiyatlar.filter((f) => f === null).length;
  const satis = fiyatsiz > 0 ? null : fiyatlar.reduce<number>((a, f) => a + (f ?? 0), 0);
  const iskonto = Number(sayiGirdisi(d.iskontoOrani) || '0');
  const net = satis === null ? null : satis * (1 - iskonto / 100);
  const kdv = d.kdvOrani.trim() === '' || belirsizSayi(d.kdvOrani) ? null : Number(sayiGirdisi(d.kdvOrani));
  const kdvDahil = net === null || kdv === null || !Number.isFinite(kdv) ? null : net * (1 + kdv / 100);
  // Fiyatsız kalem ya da kaydedilmemiş talep varken sürüm verilmez; neden alt çubukta yazar.
  const gecilmez = fiyatsiz > 0 ? `${String(fiyatsiz)} kalemin birim fiyatı yok; fiyat girilince teklif verilir.`
    : talepKirli ? 'Önce talebi kaydedin; sürüm kayıtlı kalemlere verilir.' : null;

  return (
    <form ref={kok} className="tc-sp-form tc-sp-form-yogun" onSubmit={form.gonder} noValidate aria-label="Fiyat ve koşullar">
      <section id="teklif-fiyat" className="tc-sp-bolum" aria-label="Fiyat ve termin">
        <Kart baslik="Fiyat ve koşullar">
          <p className="tc-sp-ipucu">{ilk ? 'Her kaleme birim fiyat girin.' : 'Önceki sürümün değerleri dolduruldu; değiştirip yeni sürüm olarak verin.'}</p>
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
                  ipucu={ilk ? undefined : `Önceki: ${fiyatMetni(girilenFiyat(teklif.surumler.at(-1)?.fiyatlar.find((f) => f.satirId === s.id)), pb)}`}
                  onChange={(o) => form.degistir({ fiyatlar: d.fiyatlar.map((f, j) => (j === i ? o.target.value : f)) })}
                  {...(form.hata(`fiyatlar.${i}.birimFiyat`) === undefined ? {} : { hata: form.hata(`fiyatlar.${i}.birimFiyat`) })}
                />
              </li>
            ))}
          </ol>
          <div id="teklif-kosullar" className="tc-sp-izgara tc-sp-kosullar" role="group" aria-label="Koşullar">
            <KosulAlanlari form={form} kdvOranlari={teklif.kdvSecenekleri.oranlar} istenenTarih={teklif.istenenTarih} odemeListeleri={odemeListeleri} />
          </div>
          {/* Dar ekranda çubuktan çıkan tutar ve iskontolu tutar burada da yazar. */}
          <dl className="tc-sp-tutar-ozet" aria-label="Tutar özeti">
            <div><dt>Teklif tutarı</dt><dd>{tutarMetni(satis, pb)}</dd></div>
            <div><dt>{`İskontolu (%${miktarMetni(sayiGirdisi(d.iskontoOrani) || '0')})`}</dt><dd>{tutarMetni(net, pb)}</dd></div>
          </dl>
        </Kart>
      </section>

      <div className="tc-sp-kademe-cubuk">
        <GonderimHatasi form={form} etiket={(yol) => { const i = /^fiyatlar\.(\d+)\./.exec(yol)?.[1]; return i === undefined ? null : (teklif.satirlar[Number(i)]?.tanim ?? null); }} />
        {gecilmez !== null && <p className="tc-sp-ipucu" role="status">{gecilmez}</p>}
        <div className="tc-sp-alt-cubuk">
          <dl className="tc-sp-cubuk-tutar" aria-label="Tutar">
            <div className="tc-sp-cubuk-ek"><dt>Teklif tutarı</dt><dd>{tutarMetni(satis, pb)}</dd></div>
            <div className="tc-sp-cubuk-ek"><dt>{`İskontolu (%${miktarMetni(sayiGirdisi(d.iskontoOrani) || '0')})`}</dt><dd>{tutarMetni(net, pb)}</dd></div>
            <div><dt>{kdv === null ? 'KDV dahil' : `KDV dahil (%${miktarMetni(String(kdv))})`}</dt><dd>{tutarMetni(kdvDahil, pb)}</dd></div>
          </dl>
          <Dugme tur="birincil" type="submit" simge="check" yukleniyor={form.gonderiliyor} disabled={gecilmez !== null}>{ilk ? 'Teklifi ver' : `Sürüm ${(teklif.sonSurumNo ?? 0) + 1} olarak ver`}</Dugme>
        </div>
      </div>
    </form>
  );
}
