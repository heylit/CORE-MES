import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { RfqAyrintisi, RfqBelgeTuru, RfqBelgeleriCevabi, RfqBelgesi, TeklifBelgeleriCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { Dugme, DurumKutusu, FormPenceresi, Girdi, Kart, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import { useRfqYazar } from './yazma.ts';

// 3829 dilim 4b (KURGU 8): belgeler Ortak Dosyalar'daki RFQ klasöründedir; burada satışın etiketi ve son teklif sürümüne göre durumu.
export const BELGE_TURU: Record<RfqBelgeTuru, string> = {
  cizim: 'Çizim (PDF)', step: '3B model (STEP)', sartname: 'Teknik şartname', anlasma: 'Anlaşma / NDA', diger: 'Diğer',
};
// Seçimdeki sıra bu nesnenin sırasıdır; Record eksik türü derlemede yakalar.
const TUR_SECENEKLERI = (Object.keys(BELGE_TURU) as RfqBelgeTuru[]).map((t) => ({ deger: t, baslik: BELGE_TURU[t] }));

function DurumRozeti({ b }: { b: RfqBelgesi }) {
  const r = b.durum === 'degisti' ? { ton: 'uyari' as const, metin: `Belge değişti (teklifte s${String(b.teklifteki)})` }
    : b.durum === 'yeni' ? { ton: 'bilgi' as const, metin: 'Teklif sürümünde yok' }
      : b.durum === 'ayni' ? { ton: 'tamam' as const, metin: 'Teklifteki sürüm' } : null;
  return r === null ? null : <span className="tc-sp-tek-satir"><Rozet ton={r.ton}>{r.metin}</Rozet></span>;
}

function sutunlar(etiketle: ((b: RfqBelgesi) => void) | null, karsilastirma: boolean): Sutun<RfqBelgesi>[] {
  return [
    {
      anahtar: 'ad', baslik: 'Belge',
      hucre: (b) => <span className="tc-sp-ad"><strong>{b.ad}</strong>{b.altYol.length > 0 && <span className="tc-sp-soluk">{b.altYol.join(' / ')}</span>}</span>,
      csv: (b) => [...b.altYol, b.ad].join(' / '),
    },
    { anahtar: 'tur', baslik: 'Tür', kirilmaz: true, hucre: (b) => (b.etiketli ? BELGE_TURU[b.tur] : <span className="tc-sp-soluk">Diğer</span>), csv: (b) => BELGE_TURU[b.tur] },
    { anahtar: 'rev', baslik: 'Müşteri rev.', kirilmaz: true, hucre: (b) => b.musteriRev ?? '—' },
    { anahtar: 'surum', baslik: 'Sürüm', kirilmaz: true, hucre: (b) => `s${String(b.surumSirasi)}` },
    {
      anahtar: 'yukleyen', baslik: 'Son yükleyen', kartTamSatir: true,
      hucre: (b) => <span className="tc-sp-ad"><span>{b.yukleyen ?? '—'}</span><span className="tc-sp-soluk tc-sp-tek-satir">{zamanMetni(b.zaman)}</span></span>,
      csv: (b) => `${b.yukleyen ?? ''} ${zamanMetni(b.zaman)}`,
    },
    ...(karsilastirma ? [{ anahtar: 'durum', baslik: 'Teklife göre', kartTamSatir: true, hucre: (b: RfqBelgesi) => <DurumRozeti b={b} /> }] : []),
    ...(etiketle === null ? [] : [{
      anahtar: 'islem', baslik: 'İşlem', kirilmaz: true,
      hucre: (b: RfqBelgesi) => <Dugme simge="edit" aria-label={`${b.ad} etiketle`} onClick={() => etiketle(b)}>Etiketle</Dugme>,
    }]),
  ];
}

function EtiketPenceresi({ rfqId, belge, kapat }: { rfqId: number; belge: RfqBelgesi; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const form = useForm<{ tur: string; musteriRev: string }, RfqBelgeleriCevabi>({
    ilk: { tur: belge.tur, musteriRev: belge.musteriRev ?? '' },
    dogrula: (d): AlanHatalari => (d.musteriRev.trim().length > 20 ? { musteriRev: 'En çok 20 karakter.' } : {}),
    hataIletisi: 'Belge etiketlenemedi.',
    kaydet: (d) => api.post<RfqBelgeleriCevabi>(`/siparisler/rfq/${String(rfqId)}/belge-etiketle`, { dosyaId: belge.dosyaId, tur: d.tur, musteriRev: d.musteriRev.trim() || null }),
    basarili: (cevap) => {
      istemci.setQueryData(anahtarlar.rfqBelgeleri(rfqId), cevap);
      bildir('tamam', `${belge.ad} etiketlendi.`);
      kapat();
    },
  });
  return (
    <FormPenceresi acik kapat={kapat} baslik={`${belge.ad}: etiket`} form={form} kaydetMetni="Kaydet">
      <Secim etiket="Tür" required secenekler={TUR_SECENEKLERI} {...form.alan('tur')} />
      <Girdi etiket="Müşteri revizyonu" autoComplete="off" maxLength={20} placeholder="Örnek: Rev C" {...form.alan('musteriRev')} />
      <p className="tc-sp-ipucu">Etiket yalnız satış notudur; dosyanın kendisi Ortak Dosyalar'da değişmez.</p>
    </FormPenceresi>
  );
}

export function RfqBelgeleriKarti({ rfq }: { rfq: RfqAyrintisi }) {
  const yazar = useRfqYazar();
  const [secili, seciliYaz] = useState<RfqBelgesi | null>(null);
  const q = useQuery({
    queryKey: anahtarlar.rfqBelgeleri(rfq.id),
    queryFn: () => api.get<RfqBelgeleriCevabi>(`/siparisler/rfq/${String(rfq.id)}/belgeler`),
  });
  const c = q.data;
  const degisen = c?.belgeler?.filter((b) => b.durum === 'degisti' || b.durum === 'yeni') ?? [];
  return (
    <Kart baslik="Belgeler">
      {q.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Belgeler alınamadı')} yenile={() => { void q.refetch(); }} />}
      {c === undefined && !q.isError && <DurumKutusu durum="yukleniyor" mesaj="Belgeler yükleniyor" />}
      {c !== undefined && c.belgeler === null && <p className="tc-sp-ipucu">Belgeler Ortak Dosyalar'daki RFQ klasörünü görenlere listelenir.</p>}
      {c !== undefined && c.belgeler !== null && (
        <div className="tc-sp-yigin">
          {degisen.length > 0 && c.teklifSurumNo !== null && (
            <p className="tc-sp-bildirim" role="status">
              {`Belge değişti: ${c.teklifNo ?? 'Teklif'} sürüm ${String(c.teklifSurumNo)} verildikten sonra ${String(degisen.length)} belge değişti ya da eklendi. Teklifi yeni revizyona göre gözden geçirin.`}
            </p>
          )}
          <Tablo
            etiket="RFQ belgeleri"
            sutunlar={sutunlar(yazar && rfq.durum !== 'iptal' ? seciliYaz : null, c.teklifSurumNo !== null)}
            satirlar={c.belgeler}
            satirAnahtari={(b) => b.dosyaId}
            bosMesaj="Henüz belge yok. Belgeler RFQ klasörüne yüklenir; aynı adla yükleme yeni sürümdür."
          />
        </div>
      )}
      {secili !== null && <EtiketPenceresi rfqId={rfq.id} belge={secili} kapat={() => seciliYaz(null)} />}
    </Kart>
  );
}

// Teklif ayrıntısında: son sürümün dayandığı belgeler ve sonradan değişenler. RFQ'suz teklifte ya da klasörü görmeyende hiç çizilmez.
export function TeklifBelgeleri({ teklifId }: { teklifId: number }) {
  const q = useQuery({
    queryKey: anahtarlar.teklifBelgeleri(teklifId),
    queryFn: () => api.get<TeklifBelgeleriCevabi>(`/siparisler/teklifler/${String(teklifId)}/belgeler`),
  });
  const son = q.data?.surumler?.at(-1);
  if (q.data === undefined || q.data.surumler === null || son === undefined) return null;
  const degisen = son.belgeler.filter((b) => b.degisti);
  const eklenen = q.data.sonradanEklenen ?? 0;
  const ozet = son.belgeler.map((b) => `${b.ad}${b.musteriRev === null ? '' : ` ${b.musteriRev}`} (s${String(b.dosyaSurumu)})`).join(', ');
  return (
    <div className="tc-sp-yigin tc-sp-teklif-belgeleri">
      <p className="tc-sp-ipucu">{`Sürüm ${String(son.surumNo)} dayandığı belgeler: ${ozet === '' ? 'belge yoktu' : ozet}`}</p>
      {(degisen.length > 0 || eklenen > 0) && (
        <p className="tc-sp-bildirim" role="status">
          {[
            degisen.length > 0 ? `Belge değişti: ${degisen.map((b) => `${b.ad} s${String(b.dosyaSurumu)} → s${String(b.guncelSurum)}`).join(', ')}` : null,
            eklenen > 0 ? `RFQ klasörüne sonradan ${String(eklenen)} belge eklendi` : null,
          ].filter((m) => m !== null).join('. ')}
        </p>
      )}
    </div>
  );
}
