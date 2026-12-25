import type { TeklifAyrintiCevabi, TeklifSurumuCevabi as Surum } from '#paylasilan/sozlesme/siparisler.ts';
import { Kart, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { fiyatMetni, kalanGun, miktarMetni, paraMetni, tarihMetni } from './gorunum.ts';
import { KalemAdi } from './KalemAdi.tsx';
import { girilenFiyat, kalemMiktarMetni, satisBirimiKisa, satisIskontolu } from './satis-birimi.ts';

const birimli = (metin: string, s: { siparisBirimi: { ad: string } | null }): string => (s.siparisBirimi === null || metin === '—' ? metin : `${metin} / ${satisBirimiKisa(s.siparisBirimi.ad)}`);
import { surumKalemleri } from './surum-kosullari.ts';
import { useFiyatGorur } from './yazma.ts';

type Satir = TeklifAyrintiCevabi['satirlar'][number];

// Sürümün fiyat sütunları (4457: teklif sayfasında talep kalemleriyle tek tabloda). Fiyatı görmeyene boş liste.
export function surumFiyatSutunlari(teklif: TeklifAyrintiCevabi, surum: Surum, fiyatGorur: boolean): Sutun<Satir>[] {
  if (!fiyatGorur) return [];
  const para = teklif.paraBirimi;
  const fiyat = new Map(surum.fiyatlar.map((f) => [f.satirId, f]));
  const iskontolu = Number(surum.iskontoOrani) > 0;
  return [
    // 4341: satış birimli kalemde fiyat satış birimindedir.
    { anahtar: 'fiyat', baslik: 'Birim fiyat', hizala: 'sag', kirilmaz: true, hucre: (s) => birimli(fiyatMetni(girilenFiyat(fiyat.get(s.id)), para), s) },
    ...(iskontolu ? [{ anahtar: 'iskontolu', baslik: 'İskontolu fiyat', hizala: 'sag' as const, kirilmaz: true, hucre: (s: Satir) => birimli(fiyatMetni(satisIskontolu(fiyat.get(s.id)?.iskontoluFiyat ?? null, s), para), s) }] : []),
    { anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag', kirilmaz: true, hucre: (s) => paraMetni(fiyat.get(s.id)?.tutar, para) },
  ];
}

export function SurumToplamlari({ teklif, surum }: { teklif: TeklifAyrintiCevabi; surum: Surum }) {
  const para = teklif.paraBirimi;
  return (
    <dl className="tc-sp-toplamlar">
      {Number(surum.iskontoOrani) > 0 && <div><dt>İskonto</dt><dd>{`%${miktarMetni(surum.iskontoOrani)}`}</dd></div>}
      {surum.kdvOrani === null
        ? <>
          <div className="tc-sp-genel"><dt>Toplam (KDV hariç)</dt><dd>{paraMetni(surum.toplam, para)}</dd></div>
          <div className="tc-sp-soluk"><dt>KDV oranı girilmemiş (eski sürüm)</dt><dd /></div>
        </>
        : <>
          <div><dt>Toplam (KDV hariç)</dt><dd>{paraMetni(surum.toplam, para)}</dd></div>
          <div><dt>{`KDV (%${miktarMetni(surum.kdvOrani)})`}</dt><dd>{paraMetni(surum.kdvTutari, para)}</dd></div>
          <div className="tc-sp-genel"><dt>Genel toplam (KDV dahil)</dt><dd>{paraMetni(surum.genelToplam, para)}</dd></div>
        </>}
    </dl>
  );
}

// Sürümün koşulları; fiyatı görmeyen KDV oranını burada görür.
// Teklif sayfasında geçerlilik başlıktaki bilgidedir (`gecerlilikYok`).
export function SurumKosullari({ surum, fiyatGorur, gecerlilikYok = false }: { surum: Surum; fiyatGorur: boolean; gecerlilikYok?: boolean }) {
  const kalan = surum.gecerlilik === null ? null : kalanGun(surum.gecerlilik);
  return (
    <dl className="tc-sp-ozellikler">
      {!fiyatGorur && <div className="tc-sp-ozellik"><dt>KDV oranı</dt><dd>{surum.kdvOrani === null ? '—' : `%${miktarMetni(surum.kdvOrani)}`}</dd></div>}
      <div className="tc-sp-ozellik"><dt>Teslim süresi</dt><dd>{surum.teslimGun === null ? '—' : `${surum.teslimGun} gün`}</dd></div>
      {surum.terminTarihi !== null && <div className="tc-sp-ozellik"><dt>Termin</dt><dd>{tarihMetni(surum.terminTarihi)}</dd></div>}
      <div className="tc-sp-ozellik"><dt>Ödeme koşulu</dt><dd>{surum.odemeKosulu ?? '—'}</dd></div>
      {!gecerlilikYok && <div className="tc-sp-ozellik">
        <dt>Geçerlilik</dt>
        <dd>
          {tarihMetni(surum.gecerlilik)}
          {kalan && <span className={kalan.gecikti ? 'tc-sp-gecikme' : 'tc-sp-soluk'}>{kalan.gecikti ? ' · süresi doldu' : ` · ${kalan.metin}`}</span>}
        </dd>
      </div>}
      <div className="tc-sp-ozellik"><dt>Not</dt><dd>{surum.aciklama ?? '—'}</dd></div>
    </dl>
  );
}

// Teklif föyü (prototipte `quoteSheet`): bir sürümün kalem fiyatları, toplamı ve koşulları. Tutarlar sunucudan gelir, burada hesaplanmaz.
export function TeklifSurumu({ teklif, surum, kabul }: { teklif: TeklifAyrintiCevabi; surum: Surum; kabul: boolean }) {
  const fiyatGorur = useFiyatGorur();
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'tanim', baslik: 'Kalem', hucre: (s) => <KalemAdi s={s} /> },
    { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, hucre: (s) => kalemMiktarMetni(s) },
    ...surumFiyatSutunlari(teklif, surum, fiyatGorur),
  ];
  return (
    <Kart
      baslik={`Sürüm ${surum.surumNo}`}
      baslikEki={kabul ? <Rozet ton="tamam">Kabul edilen</Rozet> : undefined}
      sag={<span className="tc-sp-soluk">{`Teklif ${teklif.no}`}</span>}
    >
      <Tablo etiket={fiyatGorur ? `Sürüm ${surum.surumNo} fiyatları` : `Sürüm ${surum.surumNo} kalemleri`} sutunlar={sutunlar} satirlar={surumKalemleri(teklif, surum)} satirAnahtari={(s) => s.id} bosMesaj="Satır yok." />
      {fiyatGorur && <SurumToplamlari teklif={teklif} surum={surum} />}
      <SurumKosullari surum={surum} fiyatGorur={fiyatGorur} />
    </Kart>
  );
}
