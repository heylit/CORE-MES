import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TD_DURUM_ADLARI } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import type { TdAyrintiCevabi, TdBelgeCevabi, TdCevap, TdCevapGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { TD_SORULAR, tdPuanla, tdSonuc, type TdCevapDegeri, type TdSoru } from '#paylasilan/tedarikci-degerlendirme-sorulari.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { AcilirBolum } from '../../../../ortak/arayuz/AcilirBolum.tsx';
import { Girdi } from '../../../../ortak/arayuz/Alan.tsx';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { DurumKutusu } from '../../../../ortak/arayuz/DurumKutusu.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { SayfaBasligi } from '../../../../ortak/arayuz/SayfaBasligi.tsx';
import { SayiKarti } from '../../../../ortak/arayuz/SayiKarti.tsx';
import { Sekmeler } from '../../../../ortak/arayuz/Sekmeler.tsx';
import { Tablo } from '../../../../ortak/arayuz/Tablo.tsx';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { dosyaYukle } from '../../../../ortak/veri/dosya-aktarimi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { DurumRozeti, TD_LISTE_ANAHTARI, puanMetni, tarihMetni } from './ortak.tsx';

type Cevap = NonNullable<TdAyrintiCevabi['degerlendirme']>['cevaplar'][number];
export const tdAyrintiAnahtari = (firmaId: number) => ['kalite-merkezi', 'tedarikci-degerlendirmeleri', 'firma', firmaId] as const;
const ASAMA_ADI = { taslak: 'Taslak', onay_bekliyor: 'Onay bekliyor', onaylandi: 'Onaylandı', geri_gonderildi: 'Geri gönderildi' } as const;
const SECENEKLER: readonly [TdCevapDegeri, string][] = [['evet', 'Evet'], ['hayir', 'Hayır'], ['ud', 'U/D']];
const baslikSorulari = (no: number): TdSoru[] => TD_SORULAR.filter((s) => s.no.startsWith(`${String(no)}.`));

// Kaydedilmeden önce ekranda tamamlanması gereken cevap (sunucu aynı kuralı ayrıca uygular): U/D gerekçesiz, belge sorusunda Evet
// belgesiz ya da bitişsiz.
function eksikYer(s: TdSoru, c: Cevap): string | null {
  if (c.cevap === 'ud' && (c.gerekce ?? '').trim() === '') return 'U/D gerekçesi';
  if (s.belge === true && c.cevap === 'evet' && (c.belgeKimligi === null || c.gecerlilikBitis === null)) return 'belge ve bitiş';
  return null;
}

function SoruSatiri({ soru, c, yazabilir, degerlendirmeId, degistir }: {
  soru: TdSoru; c: Cevap | undefined; yazabilir: boolean; degerlendirmeId: number; degistir: (c: Cevap) => void;
}) {
  const { bildir } = useBildirim();
  const [yukleniyor, yukleniyorYaz] = useState(false);
  const sec = (cevap: TdCevapDegeri) => {
    const belgeli = soru.belge === true && cevap === 'evet';
    degistir({
      soruNo: soru.no, cevap, gerekce: cevap === 'ud' ? c?.gerekce ?? null : null,
      belgeKimligi: belgeli ? c?.belgeKimligi ?? null : null, gecerlilikBitis: belgeli ? c?.gecerlilikBitis ?? null : null, belgeAdi: belgeli ? c?.belgeAdi ?? null : null,
    });
  };
  const belgeYukle = async (dosya: File) => {
    if (c === undefined) return;
    yukleniyorYaz(true);
    try {
      const ozet = await dosyaYukle(new Uint8Array(await dosya.arrayBuffer()), () => undefined);
      const b = await api.post<TdBelgeCevabi>(`/kalite-merkezi/tedarikci-degerlendirmeleri/${String(degerlendirmeId)}/belgeler`, { ozet, ad: dosya.name });
      degistir({ ...c, belgeKimligi: b.ozet, belgeAdi: b.ad });
    } catch (h) {
      bildir('hata', hataIletisi(h, 'Belge yüklenemedi.'));
    } finally {
      yukleniyorYaz(false);
    }
  };
  const eksik = c === undefined ? null : eksikYer(soru, c);
  return (
    <li className="td-soru">
      <span className="td-no">{soru.no}</span>
      <span className="td-metin">
        {soru.metin}
        {soru.ters === true && <span className="td-not">Ters soru: Hayır puan alır</span>}
        {eksik !== null && <span className="td-not td-uyari">Eksik: {eksik}</span>}
      </span>
      <span className="td-cevap" role="radiogroup" aria-label={`${soru.no} cevabı`}>
        {SECENEKLER.filter(([d]) => !(d === 'ud' && soru.udOlmaz === true)).map(([d, ad]) => (
          <button key={d} type="button" role="radio" aria-checked={c?.cevap === d} disabled={!yazabilir}
            className={`td-cevap-dugme${c?.cevap === d ? ` td-cevap-${d}` : ''}`} onClick={() => { sec(d); }}>{ad}</button>
        ))}
      </span>
      {c?.cevap === 'ud' && (
        <div className="td-ek">
          <Girdi etiket="U/D gerekçesi" required maxLength={300} value={c.gerekce ?? ''} disabled={!yazabilir}
            onChange={(o) => { degistir({ ...c, gerekce: o.target.value === '' ? null : o.target.value }); }} />
        </div>
      )}
      {soru.belge === true && c?.cevap === 'evet' && (
        <div className="td-ek">
          {yazabilir && (
            <label className="td-dosya">
              <span>{c.belgeAdi ?? 'Belge seçilmedi'}</span>
              <input type="file" accept="application/pdf,image/png,image/jpeg" aria-label={`${soru.no} belgesi`} disabled={yukleniyor}
                onChange={(o) => { const f = o.target.files?.[0]; if (f) void belgeYukle(f); }} />
            </label>
          )}
          {!yazabilir && <span className="td-not">Belge: {c.belgeAdi ?? '–'}</span>}
          <Girdi etiket="Geçerlilik bitişi" type="date" required value={c.gecerlilikBitis ?? ''} disabled={!yazabilir}
            onChange={(o) => { degistir({ ...c, gecerlilikBitis: o.target.value === '' ? null : o.target.value }); }} />
        </div>
      )}
    </li>
  );
}

// 4513 D2: sicil kartı. Satın alma formu doldurur (Evet / Hayır / U/D); puan sunucuyla aynı hesapla anında görünür, kaydedince
// sunucu yeniden hesaplar. Onaya gönderme ve Kalite onayı sıradaki dilimdedir (D3).
export function SicilKarti({ firmaId, geri }: { firmaId: number; geri: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const { data: kullanici } = useOturum();
  const [sekme, sekmeYaz] = useState<'ilk' | 'belge' | 'gecmis'>('ilk');
  const [degisen, degisenYaz] = useState<ReadonlyMap<string, Cevap>>(new Map());
  const q = useQuery({
    queryKey: tdAyrintiAnahtari(firmaId),
    queryFn: () => api.get<TdAyrintiCevabi>(`/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firmaId)}`),
  });
  const d = q.data?.degerlendirme ?? null;
  const cevaplar = useMemo(() => {
    const m = new Map<string, Cevap>((d?.cevaplar ?? []).map((c) => [c.soruNo, c]));
    for (const [no, c] of degisen) m.set(no, c);
    return m;
  }, [d, degisen]);
  const p = useMemo(() => tdPuanla(cevaplar, tesisGunu(Date.now())), [cevaplar]);
  const yenile = () => {
    void istemci.invalidateQueries({ queryKey: tdAyrintiAnahtari(firmaId) });
    void istemci.invalidateQueries({ queryKey: TD_LISTE_ANAHTARI });
  };
  const ac = useMutation({
    mutationFn: () => api.post(`/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firmaId)}/ac`),
    onSuccess: () => { bildir('tamam', 'Değerlendirme başlatıldı'); yenile(); },
    onError: (h) => { yenile(); bildir('hata', hataIletisi(h, 'Değerlendirme başlatılamadı.')); },
  });
  const kaydet = useMutation({
    mutationFn: () => {
      const g: TdCevapGovdesi = {
        surum: d!.surum,
        cevaplar: [...degisen.values()].map(({ belgeAdi: _a, gerekce, ...c }): TdCevap => ({ ...c, gerekce: gerekce === null || gerekce.trim() === '' ? null : gerekce.trim() })),
      };
      return api.post(`/kalite-merkezi/tedarikci-degerlendirmeleri/${String(d!.id)}/cevaplar`, g);
    },
    onSuccess: () => { bildir('tamam', 'Cevaplar kaydedildi'); degisenYaz(new Map()); yenile(); },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Cevaplar kaydedilemedi.')); },
  });
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} yenile={() => void q.refetch()} />;
  if (!q.data) return <DurumKutusu durum="yukleniyor" />;
  const a = q.data;
  const yazar = kullanici?.islemler.includes('kalite-merkezi.tedarikci-degerlendir') ?? false;
  const acik = d !== null && (d.asama === 'taslak' || d.asama === 'geri_gonderildi');
  const yazabilir = yazar && acik;
  const tamamlanmamis = [...degisen.values()].filter((c) => {
    const s = TD_SORULAR.find((x) => x.no === c.soruNo);
    return s !== undefined && eksikYer(s, c) !== null;
  }).map((c) => c.soruNo);
  const sonuc = tdSonuc(p.puan, p.kaliteRiskli);
  const degistir = (c: Cevap) => { degisenYaz((m) => new Map(m).set(c.soruNo, c)); };
  return (
    <div className="td-sicil">
      <SayfaBasligi baslik={a.firma.ad} simge="truck" geri={{ etiket: 'Tedarikçi listesi', yap: geri }}
        alt={<span className="td-alt">{a.firma.kod ?? '–'} <DurumRozeti durum={a.durum} /></span>} />
      <div className="td-gostergeler">
        <SayiKarti baslik="İlk değerlendirme puanı" simge="check" metin={puanMetni(d === null ? null : p.puan)}
          altMetin={d === null ? 'değerlendirme yok' : p.eksik.length > 0 ? `${String(p.eksik.length)} soru boş` : 'yuvarlanmadan hesaplandı'}
          ton={p.eksik.length > 0 ? 'uyari' : 'bilgi'} />
        <SayiKarti baslik="Anlık puan" simge="chart" metin={puanMetni(a.anlikPuan)} altMetin="siparişlerden" />
        <SayiKarti baslik="Sonraki değerlendirme" simge="calendar" metin={tarihMetni(a.sonrakiDegerlendirme)} />
        <SayiKarti baslik="Sonuç (onayda)" simge="flag" metin={sonuc === null ? '–' : TD_DURUM_ADLARI[sonuc]}
          altMetin={sonuc === 'sartli_onayli' ? 'DF 30 gün' : undefined} ton={sonuc === 'uygun_degil' ? 'hata' : sonuc === 'sartli_onayli' ? 'uyari' : 'bilgi'} />
      </div>
      <div className="td-eylemler">
        {yazar && !acik && (
          <Dugme tur="birincil" simge="plus" yukleniyor={ac.isPending} onClick={() => ac.mutate()}>
            {d === null ? 'Değerlendirme başlat' : 'Yeniden değerlendir'}
          </Dugme>
        )}
        {yazabilir && (
          <Dugme tur="birincil" simge="check" disabled={degisen.size === 0 || tamamlanmamis.length > 0} yukleniyor={kaydet.isPending} onClick={() => kaydet.mutate()}>
            Kaydet
          </Dugme>
        )}
        {yazabilir && <Dugme tur="ikincil" simge="next" disabled title={p.eksik.length > 0 ? `${String(p.eksik.length)} soru boş` : undefined}>Onaya gönder</Dugme>}
        {d !== null && <span className="td-not">{ASAMA_ADI[d.asama]}{d.degerlendirenler.length > 0 ? ` · değerlendiren: ${d.degerlendirenler.join(', ')}` : ''}</span>}
        {yazabilir && tamamlanmamis.length > 0 && <span className="td-not td-uyari">Tamamlanmamış: {tamamlanmamis.join(', ')}</span>}
        {yazabilir && tamamlanmamis.length === 0 && p.eksik.length > 0 && (
          <span className="td-not" aria-label="Boş sorular">Boş: {p.eksik.join(', ')}</span>
        )}
      </div>
      {d === null ? <p className="td-not">Bu tedarikçinin ilk değerlendirmesi yok.</p> : (
        <>
          <Sekmeler etiket="Sicil kartı" kimlik="td" secili={sekme} sec={sekmeYaz}
            sekmeler={[{ anahtar: 'ilk', baslik: 'İlk değerlendirme' }, { anahtar: 'belge', baslik: 'Belgeler' }, { anahtar: 'gecmis', baslik: 'Geçmiş', sayi: a.gecmis.length }]} />
          {sekme === 'ilk' && (
            <div className="td-form">
              {p.basliklar.map((b) => (
                <AcilirBolum key={b.no} ilkAcik={b.no === 1}
                  baslik={`${String(b.no)}. ${b.ad} · ağırlık ${String(b.agirlik)} · oran ${b.oran === null ? '–' : puanMetni(b.oran)}${b.riskli ? ' · RİSKLİ' : ''}`}
                  sayi={b.bos > 0 ? b.bos : undefined}>
                  <ol className="td-sorular">
                    {baslikSorulari(b.no).map((s) => (
                      <SoruSatiri key={s.no} soru={s} c={cevaplar.get(s.no)} yazabilir={yazabilir} degerlendirmeId={d.id} degistir={degistir} />
                    ))}
                  </ol>
                </AcilirBolum>
              ))}
            </div>
          )}
          {sekme === 'belge' && (
            <ul className="td-belgeler">
              {TD_SORULAR.filter((s) => s.belge === true).map((s) => {
                const c = cevaplar.get(s.no);
                const kayitli = d.cevaplar.find((x) => x.soruNo === s.no)?.belgeKimligi ?? null;
                return (
                  <li key={s.no}>
                    <span className="td-no">{s.no}</span> {s.metin}{' '}
                    {kayitli !== null && c?.belgeKimligi === kayitli
                      ? <a href={`/api/kalite-merkezi/tedarikci-degerlendirmeleri/${String(d.id)}/belgeler/${kayitli}`}>{c.belgeAdi ?? 'Belge'}</a>
                      : <span className="td-not">belge yok</span>}
                    {' · bitiş '}{tarihMetni(c?.gecerlilikBitis ?? null)}
                  </li>
                );
              })}
            </ul>
          )}
          {sekme === 'gecmis' && (
            <Tablo etiket="Değerlendirme geçmişi" satirlar={a.gecmis} satirAnahtari={(g) => String(g.id)}
              sutunlar={[
                { anahtar: 'tarih', baslik: 'Başlangıç', kirilmaz: true, hucre: (g) => tarihMetni(g.olusturma.slice(0, 10)) },
                { anahtar: 'tur', baslik: 'Tür', hucre: (g) => (g.tur === 'ilk' ? 'İlk' : 'Yeniden') },
                { anahtar: 'asama', baslik: 'Aşama', hucre: (g) => ASAMA_ADI[g.asama] },
                { anahtar: 'puan', baslik: 'Puan', hizala: 'sag', mono: true, hucre: (g) => puanMetni(g.puan) },
                { anahtar: 'sonuc', baslik: 'Sonuç', hucre: (g) => (g.sonuc === null ? '–' : TD_DURUM_ADLARI[g.sonuc]) },
                { anahtar: 'olusturan', baslik: 'Başlatan', hucre: (g) => g.olusturan ?? '–' },
                { anahtar: 'onaylayan', baslik: 'Onaylayan', hucre: (g) => g.onaylayan ?? '–' },
              ]} />
          )}
        </>
      )}
    </div>
  );
}
