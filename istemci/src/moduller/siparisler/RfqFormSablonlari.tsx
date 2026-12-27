import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { FormSablonlariCevabi, FormSorusu, RfqFormTuru, SoruTipi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
import { DurumKutusu, Dugme, Girdi, Kart, KayitHatasi, Secim, Sekmeler, useBildirim } from '../../ortak/arayuz/index.ts';
import { useAcilisParcasi } from '../../ortak/veri/acilis-kaydi.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import { RFQ_FORMU, RFQ_FORM_TIPLERI, RFQ_FORM_TURLERI, SORU_TIPI_ADI, bolumBasligi } from './rfq-gorunum.ts';
import { useRfqFormSablonlari } from './RfqFormlari.tsx';
import { eskiyseYenile } from './yazma.ts';
import './rfq.css';

// 3902: Sistem Ayarları > Formlar > RFQ formları. Yalnız yönetici düzenler (madde 3 a; ekran ve uç ayarlar.yaz). Bölümler sabittir,
// sorular, kriterler ve ağırlıklar düzenlenir (madde 4 a). Kaydedilen şablon yeni doldurulan formlara gelir; doldurulmuş form kendi
// sorularıyla kalır.

let sayac = 0;
// Anahtar cevabı soruya bağlar; yeni soruya tekil ve değişmeyen bir anahtar verilir.
const yeniAnahtar = (): string => `s${Date.now().toString(36)}-${String((sayac += 1))}`;

function bosSoru(tur: RfqFormTuru): FormSorusu {
  const tip = RFQ_FORM_TIPLERI[tur][0] ?? 'metin';
  return { anahtar: yeniAnahtar(), metin: '', ipucu: null, tip, secenekler: [], agirlik: tip === 'puan' ? 1 : null };
}

const secenekMetni = (s: readonly string[]): string => s.join(', ');
const secenekOku = (m: string): string[] => m.split(',').map((x) => x.trim()).filter((x) => x !== '');

type RfqSablonu = FormSablonlariCevabi['sablonlar'][number];

function SablonDuzenleyici({ sablon }: { sablon: RfqSablonu }) {
  const { tur } = sablon;
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [yazilan, taslakYaz] = useState<RfqSablonu['icerik'] | null>(null);
  const { kayit: { icerik, surum, guncelleyen, guncelleme }, yeni, al } = useAcilisParcasi(sablon, (s) => s.icerik, yazilan !== null);
  const taslak = yazilan ?? icerik;
  const [hata, hataYaz] = useState<string | null>(null);
  const kaydet = useMutation({
    mutationFn: () => api.post<FormSablonlariCevabi>(`/siparisler/rfq-form-sablonlari/${tur}/kaydet`, {
      icerik: { ...taslak, bolumler: taslak.bolumler.map((b) => ({ ...b, sorular: b.sorular.map((q) => ({ ...q, ipucu: q.ipucu?.trim() || null })) })) },
      surum,
    }),
    onSuccess: (cevap) => { istemci.setQueryData(anahtarlar.rfqFormSablonlari, cevap); taslakYaz(null); hataYaz(null); bildir('tamam', `${RFQ_FORMU[tur].baslik} şablonu kaydedildi.`); },
    onError: (h) => {
      hataYaz(hataIletisi(h, 'Şablon kaydedilemedi.'));
      eskiyseYenile(istemci, anahtarlar.rfqFormSablonlari, h);
    },
  });
  const sorulariYaz = (bi: number, sorular: FormSorusu[]) => taslakYaz({ ...taslak, bolumler: taslak.bolumler.map((b, i) => (i === bi ? { ...b, sorular } : b)) });
  const soruYaz = (bi: number, si: number, yama: Partial<FormSorusu>) =>
    sorulariYaz(bi, (taslak.bolumler[bi]?.sorular ?? []).map((q, j) => (j === si ? { ...q, ...yama } : q)));
  const tasi = (bi: number, si: number, yon: -1 | 1) => {
    const liste = [...(taslak.bolumler[bi]?.sorular ?? [])];
    const hedef = si + yon;
    const a = liste[si];
    const b = liste[hedef];
    if (a === undefined || b === undefined) return;
    liste[si] = b;
    liste[hedef] = a;
    sorulariYaz(bi, liste);
  };
  const degisti = JSON.stringify(taslak) !== JSON.stringify(icerik);
  const tipler = RFQ_FORM_TIPLERI[tur];

  return (
    <div className="tc-sp-yigin">
      <p className="tc-sp-ipucu">
        {`${RFQ_FORMU[tur].ipucu}. Bölümler sabittir. Değişiklik yeni doldurulan formlara gelir; doldurulmuş form kendi sorularıyla kalır.`}
      </p>
      {tur === 'go-no-go' && (
        <Girdi
          etiket="Öneri eşiği (1-5)" inputMode="decimal" autoComplete="off" value={taslak.esik ?? ''}
          ipucu="Ağırlıklı puan bu değere ulaşırsa öneri GO; öneri bağlamaz."
          onChange={(o) => taslakYaz({ ...taslak, esik: o.target.value.trim() === '' ? null : o.target.value })}
        />
      )}
      {taslak.bolumler.map((b, bi) => (
        <fieldset key={b.anahtar} className="tc-sp-rfq-grup tc-sp-rfq-sablon-bolum">
          <legend>{bolumBasligi(tur, b.anahtar)}</legend>
          {b.sorular.length === 0 && <p className="tc-sp-soluk">Bu bölümde soru yok.</p>}
          <ol className="tc-sp-rfq-sablon-liste">
            {b.sorular.map((q, si) => {
              const ad = `${bolumBasligi(tur, b.anahtar)} ${String(si + 1)}`;
              return (
                <li key={q.anahtar} className="tc-sp-rfq-sablon-soru" aria-label={ad}>
                  <div className="tc-sp-rfq-sablon-alanlar">
                    <Girdi etiket="Soru" aria-label={`${ad}: soru`} required maxLength={200} autoComplete="off" value={q.metin} onChange={(o) => soruYaz(bi, si, { metin: o.target.value })} />
                    <Girdi etiket="İpucu" aria-label={`${ad}: ipucu`} maxLength={200} autoComplete="off" value={q.ipucu ?? ''} onChange={(o) => soruYaz(bi, si, { ipucu: o.target.value })} />
                    {tipler.length > 1 && (
                      <Secim
                        etiket="Tip" aria-label={`${ad}: tip`} secenekler={tipler.map((t) => ({ deger: t, baslik: SORU_TIPI_ADI[t] }))} value={q.tip}
                        onChange={(o) => { const tip = o.target.value as SoruTipi; soruYaz(bi, si, { tip, secenekler: tip === 'secim' ? q.secenekler : [] }); }}
                      />
                    )}
                    {q.tip === 'secim' && (
                      <Girdi
                        key={secenekMetni(q.secenekler)} etiket="Seçenekler" aria-label={`${ad}: seçenekler`} ipucu="Virgülle ayırın; en az iki." autoComplete="off" defaultValue={secenekMetni(q.secenekler)}
                        onBlur={(o) => { if (o.target.value !== o.target.defaultValue) soruYaz(bi, si, { secenekler: secenekOku(o.target.value) }); }}
                      />
                    )}
                    {q.tip === 'puan' && (
                      <Secim
                        etiket="Ağırlık" aria-label={`${ad}: ağırlık`} secenekler={Array.from({ length: 10 }, (_, i) => ({ deger: String(i + 1), baslik: String(i + 1) }))}
                        value={String(q.agirlik ?? 1)} onChange={(o) => soruYaz(bi, si, { agirlik: Number(o.target.value) })}
                      />
                    )}
                  </div>
                  <span className="tc-sp-islemler">
                    <Dugme simge="up" aria-label={`${ad} yukarı`} disabled={si === 0} onClick={() => tasi(bi, si, -1)} />
                    <Dugme simge="down" aria-label={`${ad} aşağı`} disabled={si === b.sorular.length - 1} onClick={() => tasi(bi, si, 1)} />
                    <Dugme simge="trash" aria-label={`${ad} sil`} onClick={() => sorulariYaz(bi, b.sorular.filter((_, j) => j !== si))} />
                  </span>
                </li>
              );
            })}
          </ol>
          <span>
            <Dugme simge="plus" onClick={() => sorulariYaz(bi, [...b.sorular, bosSoru(tur)])}>{tur === 'go-no-go' ? 'Kriter ekle' : 'Soru ekle'}</Dugme>
          </span>
        </fieldset>
      ))}
      <KayitHatasi ileti={hata} yazilanDurur={degisti} yenile={yeni ? () => { al(yeni); taslakYaz(null); hataYaz(null); } : undefined} />
      <div className="tc-sp-islemler tc-sp-rfq-genel">
        <span className="tc-sp-soluk">{guncelleme === null ? 'Hazır şablon' : `Son değiştiren ${guncelleyen ?? '—'} · ${zamanMetni(guncelleme)}`}</span>
        <Dugme disabled={!degisti || kaydet.isPending} onClick={() => { taslakYaz(null); hataYaz(null); }}>Değişiklikleri geri al</Dugme>
        <Dugme tur="birincil" simge="check" disabled={!degisti} yukleniyor={kaydet.isPending} onClick={() => kaydet.mutate()}>Şablonu kaydet</Dugme>
      </div>
    </div>
  );
}

export function RfqFormSablonlari() {
  const q = useRfqFormSablonlari();
  const [tur, turYaz] = useState<RfqFormTuru>('rfq');
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'RFQ form şablonları alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (q.data === undefined) return <DurumKutusu durum="yukleniyor" mesaj="RFQ form şablonları yükleniyor" />;
  const s = q.data.sablonlar.find((x) => x.tur === tur);
  return (
    <Kart>
      <div className="tc-sp-yigin">
        <Sekmeler
          etiket="RFQ form türleri" secili={tur} sec={turYaz}
          sekmeler={RFQ_FORM_TURLERI.map((t) => ({ anahtar: t, baslik: RFQ_FORMU[t].baslik, simge: t === 'go-no-go' ? 'flag' : t === 'on-teknik' ? 'wrench' : 'file' }))}
        />
        {s === undefined
          ? <DurumKutusu durum="bos" mesaj="Bu formun şablonu yok." />
          : <SablonDuzenleyici key={tur} sablon={s} />}
      </div>
    </Kart>
  );
}
