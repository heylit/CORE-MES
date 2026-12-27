import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TD_DURUM_ADLARI, TD_MUAFIYET_ADLARI } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
import type { TdAyrintiCevabi, TdBelgeCevabi, TdCevap, TdCevapGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-td-uclari.ts';
import { TD_SORULAR, tdPuanla, tdSonuc, type TdCevapDegeri, type TdSoru } from '#paylasilan/tedarikci-degerlendirme-sorulari.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { AcilirBolum } from '../../../../ortak/arayuz/AcilirBolum.tsx';
import { CokSatir, Girdi } from '../../../../ortak/arayuz/Alan.tsx';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { DurumKutusu } from '../../../../ortak/arayuz/DurumKutusu.tsx';
import { KayitHatasi } from '../../../../ortak/arayuz/KayitHatasi.tsx';
import { Pencere } from '../../../../ortak/arayuz/Pencere.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { SayfaBasligi } from '../../../../ortak/arayuz/SayfaBasligi.tsx';
import { SayiKarti } from '../../../../ortak/arayuz/SayiKarti.tsx';
import { Sekmeler } from '../../../../ortak/arayuz/Sekmeler.tsx';
import { Tablo } from '../../../../ortak/arayuz/Tablo.tsx';
import { useAcilisParcasi } from '../../../../ortak/veri/acilis-kaydi.ts';
import { api, eskiSurumHatasiMi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { dosyaYukle } from '../../../../ortak/veri/dosya-aktarimi.ts';
import { useOturum } from '../../../../ortak/veri/oturum.ts';
import { DurumEylemleri, MuafiyetTablosu } from './Muafiyet.tsx';
import { DurumRozeti, TD_LISTE_ANAHTARI, puanMetni, tarihMetni } from './ortak.tsx';

type Degerlendirme = NonNullable<TdAyrintiCevabi['degerlendirme']>;
type Cevap = Degerlendirme['cevaplar'][number];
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
// sunucu yeniden hesaplar. D3 onaya gönderme ve Kalite onayı, D4 muafiyet ve elle durum (Muafiyet.tsx).
export function SicilKarti({ firmaId, geri }: { firmaId: number; geri?: () => void }) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  const { data: kullanici } = useOturum();
  const [sekme, sekmeYaz] = useState<'ilk' | 'belge' | 'gecmis' | 'muaf' | 'durum'>('ilk');
  const [geriAcik, geriAcikYaz] = useState(false);
  const [gerekce, gerekceYaz] = useState('');
  const [degisen, degisenYaz] = useState<ReadonlyMap<string, Cevap>>(new Map());
  const q = useQuery({
    queryKey: tdAyrintiAnahtari(firmaId),
    queryFn: () => api.get<TdAyrintiCevabi>(`/kalite-merkezi/tedarikci-degerlendirmeleri/firma/${String(firmaId)}`),
  });
  const d = q.data?.degerlendirme ?? null;
  // Formu birkaç kişi birlikte doldurabilir: aynı soruyu başkası cevapladıysa üstüne yazılmaz, öteki sorular engel olmaz.
  const soruCevabi = (x: Degerlendirme | null, no: string) => [x?.id, x?.cevaplar.find((c) => c.soruNo === no)];
  const { kayit: okunan, yeni, al } = useAcilisParcasi(d, (x) => [...degisen.keys()].map((no) => soruCevabi(x, no)), degisen.size > 0);
  const [cevapHatasi, cevapHatasiYaz] = useState<string | null>(null);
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
        surum: okunan!.surum,
        cevaplar: [...degisen.values()].map(({ belgeAdi: _a, gerekce, ...c }): TdCevap => ({ ...c, gerekce: gerekce === null || gerekce.trim() === '' ? null : gerekce.trim() })),
      };
      return api.post(`/kalite-merkezi/tedarikci-degerlendirmeleri/${String(okunan!.id)}/cevaplar`, g);
    },
    onMutate: () => { cevapHatasiYaz(null); },
    onSuccess: () => { bildir('tamam', 'Cevaplar kaydedildi'); degisenYaz(new Map()); yenile(); },
    onError: (h) => { cevapHatasiYaz(hataIletisi(h, 'Cevaplar kaydedilemedi.')); if (eskiSurumHatasiMi(h)) yenile(); },
  });
  const asamaEylemi = (eylem: 'gonder' | 'onayla' | 'geri-gonder', govde: object) =>
    api.post(`/kalite-merkezi/tedarikci-degerlendirmeleri/${String(d!.id)}/${eylem}`, { surum: d!.surum, ...govde });
  const gonder = useMutation({
    mutationFn: () => asamaEylemi('gonder', {}),
    onSuccess: () => { bildir('tamam', 'Onaya gönderildi'); yenile(); },
    onError: (h) => { yenile(); bildir('hata', hataIletisi(h, 'Onaya gönderilemedi.')); },
  });
  const onayla = useMutation({
    mutationFn: () => asamaEylemi('onayla', {}),
    onSuccess: () => { bildir('tamam', 'Değerlendirme onaylandı'); yenile(); },
    onError: (h) => { yenile(); bildir('hata', hataIletisi(h, 'Onaylanamadı.')); },
  });
  const geriGonder = useMutation({
    mutationFn: () => asamaEylemi('geri-gonder', { gerekce: gerekce.trim() }),
    onSuccess: () => { bildir('tamam', 'Geri gönderildi'); geriAcikYaz(false); gerekceYaz(''); yenile(); },
    onError: (h) => { yenile(); bildir('hata', hataIletisi(h, 'Geri gönderilemedi.')); },
  });
  if (q.isError) return <DurumKutusu durum="hata" hata={q.error} yenile={() => void q.refetch()} />;
  if (!q.data) return <DurumKutusu durum="yukleniyor" />;
  const a = q.data;
  const yazar = kullanici?.islemler.includes('kalite-merkezi.tedarikci-degerlendir') ?? false;
  const acik = d !== null && (d.asama === 'taslak' || d.asama === 'geri_gonderildi');
  const yazabilir = yazar && acik;
  const onaylar = (kullanici?.islemler.includes('kalite-merkezi.tedarikci-onayla') ?? false) && d?.asama === 'onay_bekliyor';
  const DORT_GOZ = 'Değerlendirmeyi yapan ya da onaya gönderen onaylayamaz.';
  const tamamlanmamis = [...degisen.values()].filter((c) => {
    const s = TD_SORULAR.find((x) => x.no === c.soruNo);
    return s !== undefined && eksikYer(s, c) !== null;
  }).map((c) => c.soruNo);
  const sonuc = tdSonuc(p.puan, p.kaliteRiskli);
  const degistir = (c: Cevap) => { degisenYaz((m) => new Map(m).set(c.soruNo, c)); };
  return (
    <div className="td-sicil">
      {geri === undefined ? (
        <p className="td-alt">
          <DurumRozeti durum={a.durum} />
          {a.muafiyetTuru !== null && <span className="td-not">{TD_MUAFIYET_ADLARI[a.muafiyetTuru]}</span>}
        </p>
      ) : (
        <SayfaBasligi baslik={a.firma.ad} simge="truck" geri={{ etiket: 'Tedarikçi listesi', yap: geri }}
          alt={(
            <span className="td-alt">
              {a.firma.kod ?? '–'} <DurumRozeti durum={a.durum} />
              {a.muafiyetTuru !== null && <span className="td-not">{TD_MUAFIYET_ADLARI[a.muafiyetTuru]}</span>}
            </span>
          )} />
      )}
      <div className="td-gostergeler">
        <SayiKarti baslik="İlk puan" simge="check" metin={puanMetni(d === null ? null : p.puan)}
          altMetin={d === null ? 'değerlendirme yok' : p.eksik.length > 0 ? `${String(p.eksik.length)} soru boş` : 'hesaplandı'}
          ton={p.eksik.length > 0 ? 'uyari' : 'bilgi'} />
        <SayiKarti baslik="Anlık puan" simge="chart" metin={puanMetni(a.anlikPuan)} altMetin="siparişler" />
        <SayiKarti baslik="Sonraki tarih" simge="calendar" metin={tarihMetni(a.sonrakiDegerlendirme)} />
        <SayiKarti baslik="Sonuç" simge="flag" metin={sonuc === null ? '–' : TD_DURUM_ADLARI[sonuc]}
          altMetin={sonuc === 'sartli_onayli' ? 'onayda; DF 30 gün' : 'onayda'} ton={sonuc === 'uygun_degil' ? 'hata' : sonuc === 'sartli_onayli' ? 'uyari' : 'bilgi'} />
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
        {yazabilir && (
          <Dugme tur="ikincil" simge="next" disabled={p.eksik.length > 0 || degisen.size > 0} yukleniyor={gonder.isPending} onClick={() => gonder.mutate()}
            title={p.eksik.length > 0 ? `${String(p.eksik.length)} soru boş` : degisen.size > 0 ? 'Önce kaydedin' : undefined}>
            Onaya gönder
          </Dugme>
        )}
        {onaylar && d !== null && (
          <>
            <Dugme tur="birincil" simge="check" disabled={d.degerlendirenMi} title={d.degerlendirenMi ? DORT_GOZ : undefined} yukleniyor={onayla.isPending}
              onClick={() => onayla.mutate()}>Onayla</Dugme>
            <Dugme tur="ikincil" simge="back" disabled={d.degerlendirenMi} title={d.degerlendirenMi ? DORT_GOZ : undefined} onClick={() => { geriAcikYaz(true); }}>
              Geri gönder
            </Dugme>
          </>
        )}
        <DurumEylemleri a={a} yenile={yenile} />
        {d?.asama === 'geri_gonderildi' && d.aciklama !== null && <span className="td-not td-uyari">Geri gönderildi: {d.aciklama}</span>}
        {d !== null && <span className="td-not">{ASAMA_ADI[d.asama]}{d.degerlendirenler.length > 0 ? ` · değerlendiren: ${d.degerlendirenler.join(', ')}` : ''}</span>}
        {yazabilir && tamamlanmamis.length > 0 && <span className="td-not td-uyari">Tamamlanmamış: {tamamlanmamis.join(', ')}</span>}
        {yazabilir && tamamlanmamis.length === 0 && p.eksik.length > 0 && (
          <span className="td-not" aria-label="Boş sorular">Boş: {p.eksik.join(', ')}</span>
        )}
      </div>
      <KayitHatasi ileti={cevapHatasi} yazilanDurur yenile={yeni ? () => {
        al(yeni);
        degisenYaz((m) => new Map([...m].filter(([no]) => JSON.stringify(soruCevabi(yeni, no)) === JSON.stringify(soruCevabi(okunan, no)))));
        cevapHatasiYaz(null);
      } : undefined} />
      <Sekmeler etiket="Sicil kartı" kimlik="td" secili={sekme} sec={sekmeYaz}
        sekmeler={[
          { anahtar: 'ilk', baslik: 'İlk değerlendirme' }, { anahtar: 'belge', baslik: 'Belgeler' }, { anahtar: 'gecmis', baslik: 'Geçmiş', sayi: a.gecmis.length },
          { anahtar: 'muaf', baslik: 'Muafiyet', sayi: a.muafiyetler.length }, { anahtar: 'durum', baslik: 'Durum geçmişi', sayi: a.durumGecmisi.length },
        ]} />
      {d === null && (sekme === 'ilk' || sekme === 'belge') && <p className="td-not">Bu tedarikçinin ilk değerlendirmesi yok.</p>}
      {d !== null && sekme === 'ilk' && (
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
      {d !== null && sekme === 'belge' && (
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
      {sekme === 'muaf' && <MuafiyetTablosu a={a} yenile={yenile} />}
      {sekme === 'durum' && (
        <Tablo etiket="Durum geçmişi" satirlar={a.durumGecmisi} satirAnahtari={(g) => String(g.id)} bosMesaj="Durum değişikliği yok."
          sutunlar={[
            { anahtar: 'zaman', baslik: 'Tarih', kirilmaz: true, hucre: (g) => tarihMetni(g.zaman.slice(0, 10)) },
            { anahtar: 'onceki', baslik: 'Önceki', hucre: (g) => (g.oncekiDurum === null ? '–' : TD_DURUM_ADLARI[g.oncekiDurum]) },
            { anahtar: 'durum', baslik: 'Yeni durum', hucre: (g) => TD_DURUM_ADLARI[g.durum] },
            { anahtar: 'gerekce', baslik: 'Gerekçe', hucre: (g) => g.gerekce ?? '–' },
            { anahtar: 'kisi', baslik: 'Kişi', hucre: (g) => g.kisi ?? '–' },
          ]} />
      )}
      <Pencere acik={geriAcik} kapat={() => { geriAcikYaz(false); }} baslik="Geri gönder"
        alt={(
          <>
            <Dugme tur="ikincil" onClick={() => { geriAcikYaz(false); }}>Vazgeç</Dugme>
            <Dugme tur="birincil" simge="back" disabled={gerekce.trim() === ''} yukleniyor={geriGonder.isPending} onClick={() => geriGonder.mutate()}>Geri gönder</Dugme>
          </>
        )}>
        <CokSatir etiket="Gerekçe" required maxLength={1000} value={gerekce} onChange={(o) => { gerekceYaz(o.target.value); }} />
      </Pencere>
    </div>
  );
}
