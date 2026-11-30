import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { RfqAyrintisi, RfqBelgeTuru, RfqBelgeleriCevabi, RfqBelgesi, TeklifBelgeleriCevabi } from '#paylasilan/sozlesme/siparisler-rfq.ts';
import { Dugme, DurumKutusu, Girdi, Kart, Rozet, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { AZAMI_BAYT } from '../../ortak/veri/dosya-aktarimi.ts';
import { useForm, type AlanHatalari } from '../../ortak/veri/form.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import { rfqKlasoruneYukle } from './rfq-pdf-kaydet.ts';
import { useRfqYazar } from './yazma.ts';
import { YerindeForm } from './YerindeForm.tsx';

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

// 4001-1 a: etiket kartın içinde yerinde verilir.
function EtiketAlani({ rfqId, belge, kapat }: { rfqId: number; belge: RfqBelgesi; kapat: () => void }) {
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
    <YerindeForm baslik={`${belge.ad}: etiket`} form={form} vazgec={kapat}>
      <h3 className="tc-sp-rfq-alt-baslik">{`${belge.ad}: etiket`}</h3>
      <div className="tc-sp-rfq-satir">
        <Secim etiket="Tür" required secenekler={TUR_SECENEKLERI} {...form.alan('tur')} />
        <Girdi etiket="Müşteri revizyonu" autoComplete="off" maxLength={20} placeholder="Örnek: Rev C" {...form.alan('musteriRev')} />
      </div>
      <p className="tc-sp-ipucu">Etiket yalnız satış notudur; dosyanın kendisi Ortak Dosyalar'da değişmez.</p>
    </YerindeForm>
  );
}

interface EkleDegerleri { dosya: File | null; tur: string; musteriRev: string }

// 4001-6 a: dosya RFQ'nun içinden eklenir; tür ve müşteri revizyonu yüklerken seçilir. Dosya RFQ klasörüne kişinin Ortak Dosyalar
// hakkıyla yüklenir (aynı adlı dosya yeni sürüm olur), sonra etiketlenir. Yükleme olur da etiket düşerse dosya klasörde kalır ve söylenir.
function DosyaEkleAlani({ rfqId, kapat }: { rfqId: number; kapat: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const [ilerleme, ilerlemeYaz] = useState<number | null>(null);
  // Sunucu cevabı olmayan ret (hak yok, klasör yok, etiket düştü) genel iletiyle kaybolmasın diye ayrıca yazılır.
  const [ayrinti, ayrintiYaz] = useState<string | null>(null);
  const red = (ileti: string): never => { ayrintiYaz(ileti); throw new Error(ileti); };
  const form = useForm<EkleDegerleri, RfqBelgeleriCevabi>({
    ilk: { dosya: null, tur: 'cizim', musteriRev: '' },
    dogrula: (d): AlanHatalari => {
      const h: AlanHatalari = {};
      if (d.dosya === null) h['dosya'] = 'Dosya seçin.';
      else if (d.dosya.size > AZAMI_BAYT) h['dosya'] = 'Dosya en çok 200 MB olabilir.';
      if (d.musteriRev.trim().length > 20) h['musteriRev'] = 'En çok 20 karakter.';
      return h;
    },
    hataIletisi: 'Dosya eklenemedi.',
    kaydet: async (d) => {
      ayrintiYaz(null);
      if (d.dosya === null) return red('Dosya seçin.');
      const veri = new Uint8Array(await d.dosya.arrayBuffer());
      const yuklenen = await rfqKlasoruneYukle(rfqId, d.dosya.name, veri, ilerlemeYaz);
      if (yuklenen === 'yetki-yok') return red('RFQ klasörüne yazma hakkınız yok; Ortak Dosyalar yöneticisine başvurun.');
      if (yuklenen === 'klasor-yok') return red('RFQ klasörü bulunamadı.');
      try {
        return await api.post<RfqBelgeleriCevabi>(`/siparisler/rfq/${String(rfqId)}/belge-etiketle`, { dosyaId: yuklenen.id, tur: d.tur, musteriRev: d.musteriRev.trim() || null });
      } catch (h) {
        void istemci.invalidateQueries({ queryKey: anahtarlar.rfqBelgeleri(rfqId) });
        return red(`${yuklenen.ad} klasöre eklendi ama etiketlenemedi: ${hataIletisi(h, 'bilinmeyen hata').replace(/\.$/, '')}. Tablodan etiketleyin.`);
      }
    },
    basarili: (cevap) => {
      istemci.setQueryData(anahtarlar.rfqBelgeleri(rfqId), cevap);
      bildir('tamam', `${form.degerler.dosya?.name ?? 'Dosya'} eklendi.`);
      kapat();
    },
    hatada: () => ilerlemeYaz(null),
  });
  const hata = form.hata('dosya');
  return (
    <YerindeForm baslik="Dosya ekle" form={form} vazgec={kapat} kaydetMetni="Dosyayı ekle">
      <h3 className="tc-sp-rfq-alt-baslik">Dosya ekle</h3>
      <Girdi
        etiket="Dosya" type="file" required onChange={(o) => form.degistir({ dosya: o.target.files?.[0] ?? null })}
        ipucu="Aynı adla yükleme yeni sürüm olur." {...(hata === undefined ? {} : { hata })}
      />
      <div className="tc-sp-rfq-satir">
        <Secim etiket="Tür" required secenekler={TUR_SECENEKLERI} {...form.alan('tur')} />
        <Girdi etiket="Müşteri revizyonu" autoComplete="off" maxLength={20} placeholder="Örnek: Rev C" {...form.alan('musteriRev')} />
      </div>
      {ayrinti !== null && <p className="tc-sp-hata" role="alert">{ayrinti}</p>}
      {ilerleme !== null && form.gonderiliyor && <p className="tc-sp-ipucu" role="status">{`Yükleniyor: %${String(Math.round(ilerleme * 100))}`}</p>}
    </YerindeForm>
  );
}

export function RfqBelgeleriKarti({ rfq }: { rfq: RfqAyrintisi }) {
  const yazar = useRfqYazar();
  const [duzenleme, duzenlemeYaz] = useState<{ tur: 'etiket'; belge: RfqBelgesi } | { tur: 'ekle' } | null>(null);
  const q = useQuery({
    queryKey: anahtarlar.rfqBelgeleri(rfq.id),
    queryFn: () => api.get<RfqBelgeleriCevabi>(`/siparisler/rfq/${String(rfq.id)}/belgeler`),
  });
  const c = q.data;
  const degisen = c?.belgeler?.filter((b) => b.durum === 'degisti' || b.durum === 'yeni') ?? [];
  return (
    <Kart
      baslik="Belgeler"
      sag={yazar && rfq.durum !== 'iptal' && c?.belgeler != null && duzenleme === null && (
        <Dugme simge="upload" onClick={() => duzenlemeYaz({ tur: 'ekle' })}>Dosya ekle</Dugme>
      )}
    >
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
            sutunlar={sutunlar(yazar && rfq.durum !== 'iptal' && duzenleme === null ? (b) => duzenlemeYaz({ tur: 'etiket', belge: b }) : null, c.teklifSurumNo !== null)}
            satirlar={c.belgeler}
            satirAnahtari={(b) => b.dosyaId}
            bosMesaj="Henüz belge yok. Dosya ekle ile RFQ klasörüne yüklenir; aynı adla yükleme yeni sürümdür."
          />
          {duzenleme?.tur === 'etiket' && <EtiketAlani rfqId={rfq.id} belge={duzenleme.belge} kapat={() => duzenlemeYaz(null)} />}
          {duzenleme?.tur === 'ekle' && <DosyaEkleAlani rfqId={rfq.id} kapat={() => duzenlemeYaz(null)} />}
        </div>
      )}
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
